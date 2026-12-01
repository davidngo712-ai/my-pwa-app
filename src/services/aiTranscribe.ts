import { AI_LANGUAGES, AIProfile, AIProvider, TranscriptLine } from '../types';
import { generateId, roundMsToTenths } from '../utils/vietnamese';
import { extractAudioChunksForAI } from './ffmpegService';

export const AI_PROVIDER_INFO: Record<
  AIProvider,
  {
    label: string;
    baseUrl: string;
    keyPlaceholder: string;
    keyHint: string;
  }
> = {
  groq: {
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyPlaceholder: 'gsk_...',
    keyHint: 'Lấy key tại console.groq.com',
  },
  gemini: {
    label: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyPlaceholder: 'AIza...',
    keyHint: 'Lấy key tại aistudio.google.com',
  },
};

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return 'Chưa có key';
  if (trimmed.length <= 10) {
    return `••••${trimmed.slice(-4)}`;
  }
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`;
}

function mapProviderError(
  provider: AIProvider,
  err: unknown,
  status?: number,
  bodyText?: string
): string {
  if (err instanceof DOMException && err.name === 'AbortError') {
    return 'Đã hủy thao tác.';
  }

  const lowerBody = (bodyText || '').toLowerCase();
  const providerName = AI_PROVIDER_INFO[provider].label;

  let extractedMessage = '';
  if (bodyText) {
    try {
      const parsed = JSON.parse(bodyText) as {
        error?: { message?: string; status?: string };
        message?: string;
      };
      extractedMessage =
        parsed?.error?.message || parsed?.message || '';
      if (extractedMessage.trim().startsWith('{')) {
        try {
          const inner = JSON.parse(extractedMessage) as {
            error?: { message?: string };
            message?: string;
          };
          extractedMessage =
            inner?.error?.message || inner?.message || extractedMessage;
        } catch {
          // keep extractedMessage
        }
      }
    } catch {
      extractedMessage = bodyText.slice(0, 160);
    }
  }
  const lowerMsg = (extractedMessage || lowerBody).toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    lowerMsg.includes('api_key_invalid') ||
    lowerMsg.includes('api key not valid') ||
    lowerMsg.includes('invalid api key') ||
    lowerMsg.includes('incorrect api key')
  ) {
    return `API key ${providerName} không đúng hoặc không có quyền truy cập. Vui lòng kiểm tra lại key.`;
  }

  if (status === 429 || lowerMsg.includes('resource_exhausted') || lowerMsg.includes('rate limit') || lowerMsg.includes('quota')) {
    return `Tài khoản ${providerName} đã hết hạn mức hoặc bị giới hạn tốc độ (lỗi 429).`;
  }

  if (
    status === 404 ||
    lowerMsg.includes('model_not_found') ||
    lowerMsg.includes('is not found') ||
    lowerMsg.includes('does not exist')
  ) {
    return `Model đã chọn không tồn tại hoặc không hỗ trợ chép lời trên ${providerName}. Hãy chọn model khác.`;
  }

  if (status === 400) {
    if (
      lowerMsg.includes('not supported') ||
      lowerMsg.includes('unsupported') ||
      lowerMsg.includes('modality') ||
      lowerMsg.includes('audio')
    ) {
      return `Model này không hỗ trợ chép lời âm thanh (${extractedMessage || 'lỗi 400'}). Hãy chọn model khác.`;
    }
    return `Yêu cầu tới ${providerName} không hợp lệ (lỗi 400)${extractedMessage ? `: ${extractedMessage}` : ''}`;
  }

  if (status && status >= 500) {
    return `Máy chủ ${providerName} đang gặp sự cố (${status}). Vui lòng thử lại sau.`;
  }

  if (status && status >= 400) {
    return `${providerName} trả về lỗi (${status})${extractedMessage ? `: ${extractedMessage}` : ''}`;
  }

  const msg = err instanceof Error ? err.message : String(err || '');
  if (
    msg.includes('Failed to fetch') ||
    msg.includes('NetworkError') ||
    msg.includes('Load failed')
  ) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return 'Không có kết nối mạng. Tính năng AI cần Internet.';
    }
    return `Lỗi mạng: Không thể kết nối tới ${providerName}. Vui lòng kiểm tra Internet.`;
  }

  return msg || `Đã xảy ra lỗi không xác định khi gọi ${providerName}.`;
}

interface GeminiModelLike {
  name?: string;
  displayName?: string;
  description?: string;
  supportedActions?: string[];
  supportedGenerationMethods?: string[];
}

function isAudioInputGeminiModel(m: GeminiModelLike): boolean {
  if (!m.name) return false;
  const methods = m.supportedActions || m.supportedGenerationMethods || [];
  if (!methods.includes('generateContent')) return false;

  const id = m.name.replace(/^models\//, '').toLowerCase();
  if (!id.startsWith('gemini-')) return false;

  if (
    id === 'gemini-pro' ||
    id.startsWith('gemini-pro-') ||
    id.startsWith('gemini-1.0-') ||
    id.startsWith('gemini-ultra') ||
    id.startsWith('gemini-2.0-pro')
  ) {
    return false;
  }

  const excludedFragments = [
    'embedding',
    'imagen',
    'veo',
    'lyria',
    'omni',
    'genie',
    'nano-banana',
    '-tts',
    'tts-',
    '-image',
    'image-generation',
    'aqa',
    '-live',
    'live-',
    'native-audio',
    'robotics',
    'computer-use',
    'deep-research',
    'customtools',
    'decision',
    'thinking',
  ];
  if (excludedFragments.some((frag) => id.includes(frag))) return false;

  const desc = `${m.displayName || ''} ${m.description || ''}`.toLowerCase();
  if (
    desc.includes('text-to-speech') ||
    desc.includes('image generation') ||
    desc.includes('text-only') ||
    desc.includes('embedding')
  ) {
    return false;
  }

  return true;
}

function sortGeminiModels(models: string[]): string[] {
  const unique = Array.from(new Set(models));
  unique.sort((a, b) => {
    const score = (id: string) => {
      const l = id.toLowerCase();
      if (l.includes('transcribe')) return 0;
      if (
        (l.includes('flash') && !l.includes('lite')) ||
        l.includes('hydrogen')
      ) {
        return 1;
      }
      if (l.includes('flash-lite')) return 2;
      if (l.includes('argon')) return 3;
      if (l.includes('pro') || l.includes('neon') || l.includes('carbon')) {
        return 4;
      }
      return 5;
    };
    const diff = score(a) - score(b);
    return diff !== 0 ? diff : b.localeCompare(a);
  });
  return unique;
}

/**
 * Tự tải danh sách model dùng được cho việc chép lời từ nhà cung cấp.
 */
export async function fetchAvailableModels(
  provider: AIProvider,
  apiKey: string,
  signal?: AbortSignal
): Promise<string[]> {
  const key = apiKey.trim();
  if (!key) {
    throw new Error('Vui lòng nhập API key trước.');
  }

  const base = AI_PROVIDER_INFO[provider].baseUrl;

  if (provider === 'groq') {
    let res: Response;
    try {
      res = await fetch(`${base}/models`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${key}`,
        },
        signal,
      });
    } catch (err) {
      throw new Error(mapProviderError('groq', err));
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(mapProviderError('groq', null, res.status, text));
    }

    const json = (await res.json()) as {
      data?: Array<{ id?: string; active?: boolean }>;
    };
    const models = (json.data || [])
      .filter((m) => m.active !== false && typeof m.id === 'string')
      .map((m) => m.id!)
      .filter((id) => {
        const lower = id.toLowerCase();
        return (
          lower.includes('whisper') ||
          lower.includes('asr') ||
          lower.includes('transcribe')
        );
      });

    const unique = Array.from(new Set(models));
    unique.sort((a, b) => {
      const score = (id: string) => {
        const l = id.toLowerCase();
        if (l === 'whisper-large-v3-turbo') return 0;
        if (l === 'whisper-large-v3') return 1;
        if (l.includes('turbo')) return 2;
        return 3;
      };
      const diff = score(a) - score(b);
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    if (unique.length === 0) {
      throw new Error('Không tìm thấy model chép lời nào khả dụng trên tài khoản Groq này.');
    }
    return unique;
  }

  // Gemini: ưu tiên gọi qua backend /api/gemini/models (tránh proxy trình duyệt trong AI Studio)
  let usedDirectFallback = false;
  try {
    const apiRes = await fetch('/api/gemini/models', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-gemini-api-key': key,
      },
      body: JSON.stringify({ apiKey: key }),
      signal,
    });

    const contentType = apiRes.headers.get('content-type') || '';
    if (
      apiRes.status === 404 ||
      apiRes.status === 405 ||
      !contentType.includes('application/json')
    ) {
      usedDirectFallback = true;
    } else if (!apiRes.ok) {
      const text = await apiRes.text().catch(() => '');
      throw new Error(mapProviderError('gemini', null, apiRes.status, text));
    } else {
      const json = (await apiRes.json()) as { models?: string[] };
      const unique = Array.isArray(json.models) ? json.models : [];
      if (unique.length === 0) {
        throw new Error(
          'Không tìm thấy model Gemini hỗ trợ đầu vào âm thanh nào khả dụng cho API key này.'
        );
      }
      return unique;
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(mapProviderError('gemini', err));
    }
    if (!usedDirectFallback) {
      throw err instanceof Error
        ? err
        : new Error(mapProviderError('gemini', err));
    }
  }

  // Fallback cho môi trường tĩnh (GitHub Pages / Cloudflare Pages không có server.ts)
  let res: Response;
  try {
    res = await fetch(`${base}/models?pageSize=100`, {
      method: 'GET',
      headers: {
        'x-goog-api-key': key,
      },
      signal,
    });
  } catch (err) {
    throw new Error(mapProviderError('gemini', err));
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(mapProviderError('gemini', null, res.status, text));
  }

  const json = (await res.json()) as {
    models?: GeminiModelLike[];
  };

  const models = (json.models || [])
    .filter(isAudioInputGeminiModel)
    .map((m) => m.name!.replace(/^models\//, ''));

  const unique = sortGeminiModels(models);

  if (unique.length === 0) {
    throw new Error(
      'Không tìm thấy model Gemini hỗ trợ đầu vào âm thanh nào khả dụng cho API key này.'
    );
  }
  return unique;
}

/**
 * Tạo đoạn âm thanh WAV ngắn (0.6 giây, 16kHz mono) để kiểm tra kết nối theo đúng quy trình chép lời thật.
 */
function createTinyTestWavBlob(): Blob {
  const sampleRate = 16000;
  const durationSec = 0.6;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  // Âm lượng rất nhỏ (im lặng sạch) để tránh hallucination khi test
  for (let i = 0; i < numSamples; i++) {
    view.setInt16(44 + i * 2, 0, true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

async function blobToBase64(blob: Blob): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

interface RawSegment {
  startSec: number;
  endSec: number;
  text: string;
}

function parseGeminiTranscriptOutput(
  rawOut: string,
  isConnectionTest = false
): RawSegment[] {
  const trimmed = rawOut.trim();
  if (!trimmed) {
    return [];
  }

  const cleaned = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  let parsed: unknown = null;
  let parsedOk = false;

  try {
    parsed = JSON.parse(cleaned);
    parsedOk = true;
  } catch {
    const arrayMatch = cleaned.match(/\[[\s\S]*\]/);
    if (arrayMatch) {
      try {
        parsed = JSON.parse(arrayMatch[0]);
        parsedOk = true;
      } catch {
        parsedOk = false;
      }
    }
  }

  if (parsedOk && parsed && !Array.isArray(parsed) && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.segments)) {
      parsed = obj.segments;
    } else if (Array.isArray(obj.lines)) {
      parsed = obj.lines;
    } else if (Array.isArray(obj.transcript)) {
      parsed = obj.transcript;
    }
  }

  if (parsedOk && Array.isArray(parsed)) {
    return parsed
      .map((item) => {
        const obj = item as Record<string, unknown>;
        return {
          startSec: Number(obj.startSec ?? obj.start ?? 0),
          endSec: Number(obj.endSec ?? obj.end ?? 0),
          text: String(obj.text ?? '').trim(),
        };
      })
      .filter(
        (s) =>
          s.text.length > 0 &&
          Number.isFinite(s.startSec) &&
          Number.isFinite(s.endSec)
      );
  }

  if (isConnectionTest) {
    return [];
  }

  // Fallback nếu model trả văn bản thuần (ví dụ model chuyên chép lời không hỗ trợ schema JSON)
  const plainLines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (plainLines.length > 0) {
    return plainLines.map((line) => ({
      startSec: 0,
      endSec: 0,
      text: line,
    }));
  }

  throw new Error(
    'Model Gemini trả về định dạng không hợp lệ khi chép lời. Hãy thử model khác.'
  );
}

async function transcribeSingleChunk(params: {
  provider: AIProvider;
  apiKey: string;
  model: string;
  language: string;
  audioBlob: Blob;
  filename: string;
  mimeType: string;
  isConnectionTest?: boolean;
  signal?: AbortSignal;
}): Promise<RawSegment[]> {
  const {
    provider,
    apiKey,
    model,
    language,
    audioBlob,
    filename,
    mimeType,
    isConnectionTest = false,
    signal,
  } = params;

  const key = apiKey.trim();
  const base = AI_PROVIDER_INFO[provider].baseUrl;

  if (provider === 'groq') {
    const formData = new FormData();
    formData.append('file', audioBlob, filename);
    formData.append('model', model);
    formData.append('response_format', 'verbose_json');
    if (language && language !== 'auto') {
      formData.append('language', language);
    }

    let res: Response;
    try {
      res = await fetch(`${base}/audio/transcriptions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
        },
        body: formData,
        signal,
      });
    } catch (err) {
      throw new Error(mapProviderError('groq', err));
    }

    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      throw new Error(mapProviderError('groq', null, res.status, bodyText));
    }

    const json = (await res.json()) as {
      text?: string;
      segments?: Array<{ start?: number; end?: number; text?: string }>;
    };

    if (Array.isArray(json.segments) && json.segments.length > 0) {
      return json.segments
        .map((seg) => ({
          startSec: Number(seg.start || 0),
          endSec: Number(seg.end || 0),
          text: (seg.text || '').trim(),
        }))
        .filter((s) => s.text.length > 0);
    }

    if (typeof json.text === 'string' && json.text.trim()) {
      return [{ startSec: 0, endSec: 0, text: json.text.trim() }];
    }

    return [];
  }

  // Gemini: gọi qua backend /api/gemini/transcribe
  const base64Audio = await blobToBase64(audioBlob);
  const langLabel =
    language && language !== 'auto'
      ? AI_LANGUAGES.find((l) => l.code === language)?.label || language
      : null;

  const prompt = [
    'Transcribe all spoken speech in this audio clip accurately into natural sentences or subtitle segments.',
    langLabel
      ? `The primary spoken language is ${langLabel}. Transcribe in that language.`
      : 'Transcribe in the original spoken language.',
    'For each segment, provide startSec and endSec in seconds relative to the beginning of this audio clip (with 0.1s precision), and the spoken text.',
    'Do not invent or hallucinate text for silence. If there is no clear speech, return an empty JSON array [].',
  ].join(' ');

  let useDirectFallback = false;
  try {
    const apiRes = await fetch('/api/gemini/transcribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-gemini-api-key': key,
      },
      body: JSON.stringify({
        apiKey: key,
        model,
        mimeType,
        base64Audio,
        prompt,
      }),
      signal,
    });

    const contentType = apiRes.headers.get('content-type') || '';
    if (
      apiRes.status === 404 ||
      apiRes.status === 405 ||
      !contentType.includes('application/json')
    ) {
      useDirectFallback = true;
    } else if (!apiRes.ok) {
      const bodyText = await apiRes.text().catch(() => '');
      throw new Error(mapProviderError('gemini', null, apiRes.status, bodyText));
    } else {
      const data = (await apiRes.json()) as { text?: string };
      return parseGeminiTranscriptOutput(data.text || '', isConnectionTest);
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(mapProviderError('gemini', err));
    }
    if (!useDirectFallback) {
      throw err instanceof Error
        ? err
        : new Error(mapProviderError('gemini', err));
    }
  }

  // Fallback trực tiếp cho môi trường tĩnh không có server.ts
  let res: Response;
  try {
    res = await fetch(
      `${base}/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: base64Audio,
                  },
                },
                { text: prompt },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  startSec: { type: 'NUMBER' },
                  endSec: { type: 'NUMBER' },
                  text: { type: 'STRING' },
                },
                required: ['startSec', 'endSec', 'text'],
              },
            },
          },
        }),
        signal,
      }
    );
  } catch (err) {
    throw new Error(mapProviderError('gemini', err));
  }

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(mapProviderError('gemini', null, res.status, bodyText));
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      finishReason?: string;
    }>;
  };

  const rawOut =
    json.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || '')
      .join('')
      .trim() || '';

  return parseGeminiTranscriptOutput(rawOut, isConnectionTest);
}

/**
 * Kiểm tra kết nối bằng cách gửi một đoạn âm thanh mẫu ngắn qua đúng quy trình chép lời thật.
 */
export async function testAIConnection(params: {
  provider: AIProvider;
  apiKey: string;
  model: string;
  language?: string;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; message: string }> {
  const { provider, apiKey, model, language = 'auto', signal } = params;

  if (!apiKey.trim()) {
    return { ok: false, message: 'Vui lòng nhập API key.' };
  }
  if (!model.trim()) {
    return {
      ok: false,
      message: 'Vui lòng chọn một model chép lời trước khi kiểm tra.',
    };
  }

  try {
    const sampleWav = createTinyTestWavBlob();
    await transcribeSingleChunk({
      provider,
      apiKey,
      model: model.trim(),
      language,
      audioBlob: sampleWav,
      filename: 'test_sample.wav',
      mimeType: 'audio/wav',
      isConnectionTest: true,
      signal,
    });
    return {
      ok: true,
      message: `Kiểm tra thành công! ${AI_PROVIDER_INFO[provider].label} (${model.trim()}) đã chép lời thử ổn định.`,
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? err.message
          : 'Không thể kiểm tra kết nối tới nhà cung cấp AI.',
    };
  }
}

export async function transcribeMediaWithAI(params: {
  mediaId: string;
  mediaBlob: Blob;
  durationMs: number;
  profile: AIProfile;
  model: string;
  language: string;
  onStatus?: (msg: string) => void;
  signal?: AbortSignal;
}): Promise<TranscriptLine[]> {
  const {
    mediaId,
    mediaBlob,
    durationMs,
    profile,
    model,
    language,
    onStatus,
    signal,
  } = params;

  const apiKey = profile.apiKey.trim();
  const targetModel = (model || profile.selectedModel).trim();
  if (!apiKey || !targetModel) {
    throw new Error('Cấu hình AI chưa đầy đủ API key hoặc model.');
  }

  const chunkMaxMs =
    profile.provider === 'gemini' ? 5 * 60 * 1000 : 15 * 60 * 1000;

  const chunks = await extractAudioChunksForAI({
    blob: mediaBlob,
    durationMs,
    chunkMaxMs,
    onStatus,
    signal,
  });

  const allLines: TranscriptLine[] = [];

  for (let i = 0; i < chunks.length; i++) {
    if (signal?.aborted) {
      throw new DOMException('Đã hủy', 'AbortError');
    }
    const chunk = chunks[i];
    onStatus?.(
      chunks.length > 1
        ? `Đang gửi ${AI_PROVIDER_INFO[profile.provider].label} xử lý đoạn ${i + 1}/${chunks.length}...`
        : `Đang gửi âm thanh cho ${AI_PROVIDER_INFO[profile.provider].label}...`
    );

    const segments = await transcribeSingleChunk({
      provider: profile.provider,
      apiKey,
      model: targetModel,
      language,
      audioBlob: chunk.blob,
      filename: chunk.filename,
      mimeType: chunk.mimeType,
      signal,
    });

    const chunkEndMs =
      i === chunks.length - 1
        ? roundMsToTenths(durationMs)
        : roundMsToTenths((i + 1) * chunkMaxMs);

    for (const seg of segments) {
      const startMs = roundMsToTenths(chunk.offsetMs + seg.startSec * 1000);
      const rawEnd =
        seg.endSec > seg.startSec
          ? roundMsToTenths(chunk.offsetMs + seg.endSec * 1000)
          : Math.max(startMs + 1000, chunkEndMs);
      const endMs = Math.max(
        startMs + 300,
        durationMs > 0 ? Math.min(roundMsToTenths(durationMs), rawEnd) : rawEnd
      );
      allLines.push({
        id: generateId('line'),
        mediaId,
        text: seg.text,
        startMs,
        endMs: Math.max(startMs + 100, endMs),
      });
    }
  }

  allLines.sort((a, b) => a.startMs - b.startMs);
  return allLines;
}
