import { GoogleGenAI, Type } from '@google/genai';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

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

  // Loại bỏ các model cũ/chuyên biệt không hỗ trợ nhận đầu vào âm thanh qua generateContent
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

function getApiErrorStatus(err: unknown): number {
  if (err && typeof err === 'object' && 'status' in err) {
    const st = Number((err as { status?: unknown }).status);
    if (Number.isFinite(st) && st >= 400 && st < 600) {
      return st;
    }
  }
  return 500;
}

function getApiErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    const msg = err.message.trim();
    if (msg.startsWith('{')) {
      try {
        const parsed = JSON.parse(msg) as {
          error?: { message?: string };
          message?: string;
        };
        if (parsed?.error?.message) return parsed.error.message;
        if (parsed?.message) return parsed.message;
      } catch {
        // keep original message
      }
    }
    return msg;
  }
  return String(err || 'Lỗi máy chủ Gemini.');
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '45mb' }));

  app.post('/api/gemini/models', async (req, res) => {
    const headerKey = req.header('x-gemini-api-key') || '';
    const bodyKey =
      typeof req.body?.apiKey === 'string' ? req.body.apiKey : '';
    const apiKey = (headerKey || bodyKey).trim();

    if (!apiKey) {
      res.status(400).json({
        error: { message: 'Thiếu API key Gemini.' },
      });
      return;
    }

    try {
      const ai = createGeminiClient(apiKey);
      const pager = await ai.models.list({ config: { pageSize: 100 } });
      const collected: string[] = [];
      let pages = 0;

      for await (const m of pager) {
        if (isAudioInputGeminiModel(m)) {
          collected.push(m.name!.replace(/^models\//, ''));
        }
        pages++;
        if (pages >= 500) break;
      }

      const sorted = sortGeminiModels(collected);
      res.json({ models: sorted });
    } catch (err) {
      const status = getApiErrorStatus(err);
      const message = getApiErrorMessage(err);
      res.status(status).json({ error: { message } });
    }
  });

  app.post('/api/gemini/transcribe', async (req, res) => {
    const headerKey = req.header('x-gemini-api-key') || '';
    const bodyKey =
      typeof req.body?.apiKey === 'string' ? req.body.apiKey : '';
    const apiKey = (headerKey || bodyKey).trim();

    const model =
      typeof req.body?.model === 'string' ? req.body.model.trim() : '';
    const mimeType =
      typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : '';
    const base64Audio =
      typeof req.body?.base64Audio === 'string' ? req.body.base64Audio : '';
    const prompt =
      typeof req.body?.prompt === 'string' ? req.body.prompt : '';

    if (!apiKey || !model || !base64Audio || !mimeType.startsWith('audio/')) {
      res.status(400).json({
        error: { message: 'Thiếu thông tin âm thanh, model hoặc API key Gemini.' },
      });
      return;
    }

    const ai = createGeminiClient(apiKey);
    const contents = {
      parts: [
        {
          inlineData: {
            mimeType,
            data: base64Audio,
          },
        },
        { text: prompt },
      ],
    };

    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                startSec: { type: Type.NUMBER },
                endSec: { type: Type.NUMBER },
                text: { type: Type.STRING },
              },
              required: ['startSec', 'endSec', 'text'],
            },
          },
        },
      });
      res.json({ text: response.text ?? '' });
      return;
    } catch (err) {
      const status = getApiErrorStatus(err);
      const message = getApiErrorMessage(err);
      const lower = message.toLowerCase();

      // Một số model chép lời chuyên dụng không nhận responseSchema/JSON mode -> thử lại với prompt thuần
      const isSchemaRejection =
        status === 400 &&
        (lower.includes('responseschema') ||
          lower.includes('response_schema') ||
          lower.includes('responsemimetype') ||
          lower.includes('response_mime_type') ||
          lower.includes('json mode') ||
          lower.includes('structured output'));

      if (isSchemaRejection) {
        try {
          const fallbackPrompt = `${prompt} Return ONLY a valid JSON array of objects with keys "startSec" (number), "endSec" (number), and "text" (string).`;
          const fallbackRes = await ai.models.generateContent({
            model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: base64Audio,
                  },
                },
                { text: fallbackPrompt },
              ],
            },
          });
          res.json({ text: fallbackRes.text ?? '' });
          return;
        } catch (fallbackErr) {
          res.status(getApiErrorStatus(fallbackErr)).json({
            error: { message: getApiErrorMessage(fallbackErr) },
          });
          return;
        }
      }

      res.status(status).json({ error: { message } });
    }
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr:
          process.env.DISABLE_HMR === 'true'
            ? false
            : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
