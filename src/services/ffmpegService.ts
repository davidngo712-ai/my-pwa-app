import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { QualityOption } from '../types';

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadPromise: Promise<FFmpeg> | null = null;

async function getFFmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegInstance.loaded) {
    return ffmpegInstance;
  }
  if (ffmpegLoadPromise) {
    return ffmpegLoadPromise;
  }

  ffmpegLoadPromise = (async () => {
    const ffmpeg = new FFmpeg();
    const coreURL = await toBlobURL(
      '/ffmpeg/ffmpeg-core.js',
      'text/javascript'
    );
    const wasmURL = await toBlobURL(
      '/ffmpeg/ffmpeg-core.wasm',
      'application/wasm'
    );
    await ffmpeg.load({ coreURL, wasmURL });
    ffmpegInstance = ffmpeg;
    return ffmpeg;
  })();

  try {
    return await ffmpegLoadPromise;
  } catch (err) {
    ffmpegLoadPromise = null;
    ffmpegInstance = null;
    throw err;
  }
}

export function terminateFFmpeg(): void {
  if (ffmpegInstance) {
    try {
      ffmpegInstance.terminate();
    } catch {
      // ignore
    }
  }
  ffmpegInstance = null;
  ffmpegLoadPromise = null;
}

async function acquireWakeLock(): Promise<WakeLockSentinel | null> {
  try {
    if (
      typeof navigator !== 'undefined' &&
      'wakeLock' in navigator &&
      navigator.wakeLock
    ) {
      return await navigator.wakeLock.request('screen');
    }
  } catch {
    // Wake lock optional
  }
  return null;
}

function getExtFromFile(file: Blob, fallback = 'mp4'): string {
  if (file instanceof File && file.name.includes('.')) {
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext && /^[a-z0-9]+$/.test(ext)) return ext;
  }
  if (file.type.includes('webm')) return 'webm';
  if (file.type.includes('quicktime') || file.type.includes('mov')) return 'mov';
  if (file.type.includes('matroska') || file.type.includes('mkv')) return 'mkv';
  if (file.type.includes('mpeg') || file.type.includes('mp3')) return 'mp3';
  if (file.type.includes('wav')) return 'wav';
  if (file.type.includes('ogg')) return 'ogg';
  if (file.type.includes('m4a') || file.type.includes('aac')) return 'm4a';
  if (file.type.includes('mp4')) return 'mp4';
  return fallback;
}

function secStr(ms: number): string {
  return (Math.max(0, ms) / 1000).toFixed(3);
}

const QUALITY_HEIGHT: Record<string, number> = {
  '360p': 360,
  '480p': 480,
  '720p': 720,
  '1080p': 1080,
};

export interface ProcessMediaParams {
  file: File;
  isAudioFile: boolean;
  startMs: number;
  endMs: number;
  totalDurationMs: number;
  originalHeight: number;
  quality: QualityOption;
  onProgress?: (percent: number, stageLabel: string) => void;
  signal?: AbortSignal;
}

export interface ProcessMediaResult {
  blob: Blob;
  mimeType: string;
  ext: string;
  type: 'video' | 'audio';
  durationMs: number;
}

export async function convertVideoToAudio(params: {
  blob: Blob;
  startMs?: number;
  endMs?: number;
  durationMs: number;
  onProgress?: (percent: number, stageLabel: string) => void;
  signal?: AbortSignal;
}): Promise<{ blob: Blob; mimeType: string; ext: string; durationMs: number }> {
  const { blob, startMs, endMs, durationMs, onProgress, signal } = params;
  const wakeLock = await acquireWakeLock();
  onProgress?.(5, 'Đang nạp bộ xử lý âm thanh...');

  const ffmpeg = await getFFmpeg();
  if (signal?.aborted) {
    terminateFFmpeg();
    throw new DOMException('Đã hủy xử lý', 'AbortError');
  }

  const inExt = getExtFromFile(blob, 'mp4');
  const inName = `in_${Date.now()}.${inExt}`;
  const outName = `out_${Date.now()}.m4a`;

  const progressHandler = ({ progress }: { progress: number }) => {
    const pct = Math.min(99, Math.max(8, Math.round(progress * 100)));
    onProgress?.(pct, 'Đang trích xuất âm thanh...');
  };
  ffmpeg.on('progress', progressHandler);

  const onAbort = () => {
    terminateFFmpeg();
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    await ffmpeg.writeFile(inName, await fetchFile(blob));

    const args: string[] = [];
    const hasTrim =
      startMs !== undefined &&
      endMs !== undefined &&
      (startMs > 100 || endMs < durationMs - 100);

    if (hasTrim && startMs !== undefined && endMs !== undefined) {
      args.push('-ss', secStr(startMs), '-to', secStr(endMs));
    }
    args.push(
      '-i',
      inName,
      '-vn',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      outName
    );

    const exitCode = await ffmpeg.exec(args);
    if (signal?.aborted) {
      throw new DOMException('Đã hủy xử lý', 'AbortError');
    }
    if (exitCode !== 0) {
      throw new Error('Không thể trích xuất âm thanh từ tệp này.');
    }

    const data = await ffmpeg.readFile(outName);
    const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array();
    const outBlob = new Blob([bytes], { type: 'audio/mp4' });
    const outDur =
      hasTrim && startMs !== undefined && endMs !== undefined
        ? Math.max(500, endMs - startMs)
        : durationMs;

    onProgress?.(100, 'Hoàn tất');
    return { blob: outBlob, mimeType: 'audio/mp4', ext: 'm4a', durationMs: outDur };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    try {
      ffmpeg.off('progress', progressHandler);
      await ffmpeg.deleteFile(inName).catch(() => {});
      await ffmpeg.deleteFile(outName).catch(() => {});
    } catch {
      // ignore if terminated
    }
    await wakeLock?.release().catch(() => {});
  }
}

export async function processMediaUpload(
  params: ProcessMediaParams
): Promise<ProcessMediaResult> {
  const {
    file,
    isAudioFile,
    startMs,
    endMs,
    totalDurationMs,
    originalHeight,
    quality,
    onProgress,
    signal,
  } = params;

  const isTrimmed = startMs > 100 || endMs < totalDurationMs - 100;
  const targetDurationMs = Math.max(300, endMs - startMs);

  // Nếu là file âm thanh hoặc chất lượng gốc + không cắt -> sao chép thẳng
  if (!isTrimmed && (isAudioFile || quality === 'original')) {
    onProgress?.(100, 'Đang lưu tệp gốc...');
    return {
      blob: file,
      mimeType: file.type || (isAudioFile ? 'audio/mpeg' : 'video/mp4'),
      ext: getExtFromFile(file, isAudioFile ? 'mp3' : 'mp4'),
      type: isAudioFile ? 'audio' : 'video',
      durationMs: totalDurationMs,
    };
  }

  // Nếu chọn Chỉ lưu âm thanh
  if (!isAudioFile && quality === 'audio') {
    const res = await convertVideoToAudio({
      blob: file,
      startMs,
      endMs,
      durationMs: totalDurationMs,
      onProgress,
      signal,
    });
    return {
      blob: res.blob,
      mimeType: res.mimeType,
      ext: res.ext,
      type: 'audio',
      durationMs: res.durationMs,
    };
  }

  const wakeLock = await acquireWakeLock();
  onProgress?.(5, 'Đang nạp bộ xử lý video...');
  const ffmpeg = await getFFmpeg();

  if (signal?.aborted) {
    terminateFFmpeg();
    throw new DOMException('Đã hủy xử lý', 'AbortError');
  }

  const inExt = getExtFromFile(file, isAudioFile ? 'mp3' : 'mp4');
  const inName = `in_${Date.now()}.${inExt}`;
  const outExt = isAudioFile ? 'm4a' : 'mp4';
  const outName = `out_${Date.now()}.${outExt}`;

  const progressHandler = ({ progress }: { progress: number }) => {
    const pct = Math.min(99, Math.max(8, Math.round(progress * 100)));
    onProgress?.(
      pct,
      quality === 'original'
        ? 'Đang cắt đoạn...'
        : `Đang nén video (${quality})...`
    );
  };
  ffmpeg.on('progress', progressHandler);

  const onAbort = () => {
    terminateFFmpeg();
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    await ffmpeg.writeFile(inName, await fetchFile(file));

    if (isAudioFile) {
      // Cắt file âm thanh
      const args = [
        '-ss',
        secStr(startMs),
        '-to',
        secStr(endMs),
        '-i',
        inName,
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
        outName,
      ];
      const code = await ffmpeg.exec(args);
      if (code !== 0) throw new Error('Không thể cắt tệp âm thanh.');
      const data = await ffmpeg.readFile(outName);
      const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array();
      return {
        blob: new Blob([bytes], { type: 'audio/mp4' }),
        mimeType: 'audio/mp4',
        ext: 'm4a',
        type: 'audio',
        durationMs: targetDurationMs,
      };
    }

    if (quality === 'original') {
      // Ưu tiên cắt không mã hóa lại (stream copy)
      onProgress?.(20, 'Đang cắt nhanh giữ chất lượng gốc...');
      const copyArgs = [
        '-ss',
        secStr(startMs),
        '-to',
        secStr(endMs),
        '-i',
        inName,
        '-c',
        'copy',
        '-avoid_negative_ts',
        'make_zero',
        outName,
      ];
      let code = await ffmpeg.exec(copyArgs);
      let valid = false;
      if (code === 0) {
        try {
          const testRead = await ffmpeg.readFile(outName);
          if (testRead instanceof Uint8Array && testRead.byteLength > 2048) {
            valid = true;
          }
        } catch {
          valid = false;
        }
      }

      if (!valid) {
        // Fallback nếu container không hỗ trợ stream copy
        onProgress?.(25, 'Đang cắt đoạn tương thích...');
        const fallbackArgs = [
          '-ss',
          secStr(startMs),
          '-to',
          secStr(endMs),
          '-i',
          inName,
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          '23',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-movflags',
          '+faststart',
          outName,
        ];
        code = await ffmpeg.exec(fallbackArgs);
        if (code !== 0) {
          throw new Error('Không thể cắt video này.');
        }
      }

      const data = await ffmpeg.readFile(outName);
      const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array();
      return {
        blob: new Blob([bytes], { type: 'video/mp4' }),
        mimeType: 'video/mp4',
        ext: 'mp4',
        type: 'video',
        durationMs: targetDurationMs,
      };
    }

    // Nén ở mức 360p..1080p (không phóng to nếu gốc thấp hơn)
    const targetH = QUALITY_HEIGHT[quality] || 480;
    const finalH =
      originalHeight > 0 ? Math.min(targetH, originalHeight) : targetH;
    // Đảm bảo chia hết cho 2
    const evenH = finalH % 2 === 0 ? finalH : finalH - 1;

    const encodeArgs: string[] = [];
    if (isTrimmed) {
      encodeArgs.push('-ss', secStr(startMs), '-to', secStr(endMs));
    }
    encodeArgs.push(
      '-i',
      inName,
      '-vf',
      `scale=-2:${evenH}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-crf',
      '26',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      outName
    );

    const code = await ffmpeg.exec(encodeArgs);
    if (signal?.aborted) {
      throw new DOMException('Đã hủy xử lý', 'AbortError');
    }
    if (code !== 0) {
      throw new Error('Không thể nén video. Vui lòng thử chọn Chất lượng gốc.');
    }

    const data = await ffmpeg.readFile(outName);
    const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array();
    onProgress?.(100, 'Hoàn tất');
    return {
      blob: new Blob([bytes], { type: 'video/mp4' }),
      mimeType: 'video/mp4',
      ext: 'mp4',
      type: 'video',
      durationMs: targetDurationMs,
    };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    try {
      ffmpeg.off('progress', progressHandler);
      await ffmpeg.deleteFile(inName).catch(() => {});
      await ffmpeg.deleteFile(outName).catch(() => {});
    } catch {
      // ignore
    }
    await wakeLock?.release().catch(() => {});
  }
}

/**
 * Tạo thumbnail ở giây thứ 1 của video bằng <video> + <canvas> (nhanh, ít tốn RAM)
 */
export async function generateVideoThumbnail(
  blob: Blob,
  seekSeconds = 1
): Promise<Blob | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    const cleanup = () => {
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
      video.load();
    };

    const timeout = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, 8000);

    video.onloadedmetadata = () => {
      const target = Math.min(
        seekSeconds,
        Math.max(0.1, (video.duration || 2) * 0.5)
      );
      video.currentTime = target;
    };

    video.onseeked = () => {
      window.clearTimeout(timeout);
      try {
        const vw = video.videoWidth || 480;
        const vh = video.videoHeight || 270;
        const maxW = 480;
        const scale = Math.min(1, maxW / vw);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(vw * scale);
        canvas.height = Math.round(vh * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          resolve(null);
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (thumbBlob) => {
            cleanup();
            resolve(thumbBlob);
          },
          'image/jpeg',
          0.82
        );
      } catch {
        cleanup();
        resolve(null);
      }
    };

    video.onerror = () => {
      window.clearTimeout(timeout);
      cleanup();
      resolve(null);
    };
  });
}

/**
 * Trích âm thanh mono 16kHz nén nhẹ cho API AI chép lời (giới hạn < 24MB mỗi đoạn)
 */
export async function extractAudioChunksForAI(params: {
  blob: Blob;
  durationMs: number;
  chunkMaxMs?: number;
  onStatus?: (msg: string) => void;
  signal?: AbortSignal;
}): Promise<
  Array<{ blob: Blob; offsetMs: number; filename: string; mimeType: string }>
> {
  const {
    blob,
    durationMs,
    chunkMaxMs = 15 * 60 * 1000,
    onStatus,
    signal,
  } = params;
  onStatus?.('Đang chuẩn bị âm thanh gửi AI...');

  const ffmpeg = await getFFmpeg();
  if (signal?.aborted) {
    terminateFFmpeg();
    throw new DOMException('Đã hủy', 'AbortError');
  }

  const inExt = getExtFromFile(blob, 'mp4');
  const inName = `ai_in_${Date.now()}.${inExt}`;
  const totalChunks = Math.max(1, Math.ceil(durationMs / chunkMaxMs));
  const results: Array<{
    blob: Blob;
    offsetMs: number;
    filename: string;
    mimeType: string;
  }> = [];

  const onAbort = () => terminateFFmpeg();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    await ffmpeg.writeFile(inName, await fetchFile(blob));

    for (let i = 0; i < totalChunks; i++) {
      if (signal?.aborted) {
        throw new DOMException('Đã hủy', 'AbortError');
      }
      const startMs = i * chunkMaxMs;
      const endMs = Math.min(durationMs, (i + 1) * chunkMaxMs);
      const outName = `ai_chunk_${i}_${Date.now()}.mp3`;

      onStatus?.(
        totalChunks > 1
          ? `Đang nén đoạn âm thanh ${i + 1}/${totalChunks}...`
          : 'Đang nén âm thanh (mono 16kHz)...'
      );

      const args: string[] = [];
      if (totalChunks > 1) {
        args.push('-ss', secStr(startMs), '-to', secStr(endMs));
      }
      args.push(
        '-i',
        inName,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '48k',
        outName
      );

      let code = await ffmpeg.exec(args);
      let mime = 'audio/mpeg';
      let ext = 'mp3';

      // Fallback sang ogg/opus nếu libmp3lame không khả dụng
      if (code !== 0) {
        const altOut = `ai_chunk_${i}_${Date.now()}.ogg`;
        const altArgs: string[] = [];
        if (totalChunks > 1) {
          altArgs.push('-ss', secStr(startMs), '-to', secStr(endMs));
        }
        altArgs.push(
          '-i',
          inName,
          '-vn',
          '-ac',
          '1',
          '-ar',
          '16000',
          '-c:a',
          'libopus',
          '-b:a',
          '32k',
          altOut
        );
        code = await ffmpeg.exec(altArgs);
        if (code !== 0) {
          throw new Error('Không thể nén âm thanh để gửi tới AI.');
        }
        const data = await ffmpeg.readFile(altOut);
        await ffmpeg.deleteFile(altOut).catch(() => {});
        const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array();
        mime = 'audio/ogg';
        ext = 'ogg';
        results.push({
          blob: new Blob([bytes], { type: mime }),
          offsetMs: startMs,
          filename: `audio_${i}.${ext}`,
          mimeType: mime,
        });
        continue;
      }

      const data = await ffmpeg.readFile(outName);
      await ffmpeg.deleteFile(outName).catch(() => {});
      const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array();
      results.push({
        blob: new Blob([bytes], { type: mime }),
        offsetMs: startMs,
        filename: `audio_${i}.${ext}`,
        mimeType: mime,
      });
    }

    return results;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    try {
      await ffmpeg.deleteFile(inName).catch(() => {});
    } catch {
      // ignore
    }
  }
}
