export function generateId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Chuẩn hóa chuỗi tiếng Việt: bỏ dấu, chuyển đ -> d, chữ thường
 */
export function normalizeVi(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd');
}

/**
 * Tìm vị trí khớp trong chuỗi gốc dựa trên chuỗi đã bỏ dấu.
 * Trả về danh sách các đoạn { text, highlight } để render an toàn trong React.
 */
export function getHighlightSegments(
  original: string,
  query: string
): Array<{ text: string; highlight: boolean }> {
  const trimmed = query.trim();
  if (!trimmed) return [{ text: original, highlight: false }];

  const normQuery = normalizeVi(trimmed);
  if (!normQuery) return [{ text: original, highlight: false }];

  // Map từng ký tự gốc sang chuỗi chuẩn hóa để giữ đúng chỉ số
  const charMap: number[] = [];
  let normOriginal = '';
  for (let i = 0; i < original.length; i++) {
    const ch = original[i];
    const normCh = normalizeVi(ch);
    for (let k = 0; k < normCh.length; k++) {
      normOriginal += normCh[k];
      charMap.push(i);
    }
  }

  const segments: Array<{ text: string; highlight: boolean }> = [];
  let searchFrom = 0;
  let lastOrigIdx = 0;

  while (searchFrom < normOriginal.length) {
    const matchIdx = normOriginal.indexOf(normQuery, searchFrom);
    if (matchIdx === -1) break;

    const origStart = charMap[matchIdx];
    const origEnd = charMap[matchIdx + normQuery.length - 1] + 1;

    if (origStart > lastOrigIdx) {
      segments.push({
        text: original.slice(lastOrigIdx, origStart),
        highlight: false,
      });
    }
    segments.push({
      text: original.slice(origStart, origEnd),
      highlight: true,
    });
    lastOrigIdx = origEnd;
    searchFrom = matchIdx + normQuery.length;
  }

  if (lastOrigIdx < original.length) {
    segments.push({
      text: original.slice(lastOrigIdx),
      highlight: false,
    });
  }

  return segments.length > 0 ? segments : [{ text: original, highlight: false }];
}

export function extractTranscriptSnippet(
  text: string,
  query: string,
  maxRadius = 26
): string {
  const normText = normalizeVi(text);
  const normQuery = normalizeVi(query.trim());
  const idx = normText.indexOf(normQuery);
  if (idx === -1) return text;

  const start = Math.max(0, idx - maxRadius);
  const end = Math.min(text.length, idx + normQuery.length + maxRadius);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < text.length ? '...' : '';
  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Làm tròn mili giây về độ chính xác 0.1 giây (bội số của 100ms).
 * Ví dụ: 1050ms -> 1100ms (01.1s).
 */
export function roundMsToTenths(ms: number): number {
  if (!Number.isFinite(ms)) return 0;
  return Math.max(0, Math.round(ms / 100) * 100);
}

export function formatTimeWithTenths(ms: number, forceHours = false): string {
  const rounded = roundMsToTenths(ms);
  const hours = Math.floor(rounded / 3600000);
  const mins = Math.floor((rounded % 3600000) / 60000);
  const secs = Math.floor((rounded % 60000) / 1000);
  const tenths = Math.floor((rounded % 1000) / 100);
  if (hours > 0 || forceHours) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

/**
 * Chuyển chuỗi thời gian `mm:ss.d` hoặc `hh:mm:ss.d` (hỗ trợ cả .ddd cũ) sang mili giây (làm tròn 0.1s).
 */
export function parseTimestampToMs(raw: string): number | null {
  const trimmed = raw.trim();
  const parts = trimmed.split(':');
  if (parts.length !== 2 && parts.length !== 3) return null;

  let hours = 0;
  let mins = 0;
  let secPart = '';

  if (parts.length === 2) {
    mins = Number(parts[0]);
    secPart = parts[1];
  } else {
    hours = Number(parts[0]);
    mins = Number(parts[1]);
    secPart = parts[2];
  }

  const secs = Number(secPart);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(mins) ||
    !Number.isFinite(secs) ||
    hours < 0 ||
    mins < 0 ||
    secs < 0
  ) {
    return null;
  }

  const totalMs = (hours * 3600 + mins * 60 + secs) * 1000;
  return roundMsToTenths(totalMs);
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatSpeakersSummary(speakerNames: string[]): string {
  if (speakerNames.length === 0) return '';
  if (speakerNames.length <= 2) return speakerNames.join(', ');
  return `${speakerNames[0]}, ${speakerNames[1]} +${speakerNames.length - 2}`;
}
