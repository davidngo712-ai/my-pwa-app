export function computePeaksFromAudioBuffer(
  audioBuffer: AudioBuffer,
  numBuckets: number
): Float32Array {
  const channelData = audioBuffer.getChannelData(0);
  const length = channelData.length;
  const peaks = new Float32Array(numBuckets);
  if (length === 0 || numBuckets === 0) return peaks;

  const blockSize = Math.max(1, Math.floor(length / numBuckets));
  let maxPeak = 0.001;

  for (let i = 0; i < numBuckets; i++) {
    const start = i * blockSize;
    const end = Math.min(length, start + blockSize);
    let peak = 0;
    const step = Math.max(1, Math.floor((end - start) / 64));
    for (let j = start; j < end; j += step) {
      const val = Math.abs(channelData[j]);
      if (val > peak) peak = val;
    }
    peaks[i] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }

  // Chuẩn hóa về [0..1]
  for (let i = 0; i < numBuckets; i++) {
    peaks[i] = Math.min(1, peaks[i] / maxPeak);
  }
  return peaks;
}

export async function decodeAudioBuffer(blob: Blob): Promise<AudioBuffer> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    return await ctx.decodeAudioData(arrayBuffer);
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function decodeBlobToPeaks(
  blob: Blob,
  numBuckets = 400
): Promise<{ peaks: Float32Array; durationMs: number }> {
  const buffer = await decodeAudioBuffer(blob);
  const peaks = computePeaksFromAudioBuffer(buffer, numBuckets);
  return {
    peaks,
    durationMs: Math.round(buffer.duration * 1000),
  };
}
