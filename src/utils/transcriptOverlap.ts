import { roundMsToTenths } from './vietnamese';

export interface TimeIntervalItem {
  id: string;
  orderIndex: number; // 1-based index for display (e.g. Câu 1, Câu 2)
  text: string;
  startMs: number;
  endMs: number;
}

export interface TrimmedLineChange {
  id: string;
  orderIndex: number;
  text: string;
  oldStartMs: number;
  oldEndMs: number;
  newStartMs: number;
  newEndMs: number;
  kind: 'trim-start' | 'trim-end' | 'inside-keep-prefix';
}

export interface DeletedLineChange {
  id: string;
  orderIndex: number;
  text: string;
  startMs: number;
  endMs: number;
}

export interface OverlapResolution {
  trimmed: TrimmedLineChange[];
  deleted: DeletedLineChange[];
  summaryMessage: string;
}

/**
 * Xử lý chồng thời gian theo đúng quy tắc B3:
 * - Câu đang sửa [editedStartMs, editedEndMs] được ưu tiên.
 * - Chồng một phần đầu/cuối câu khác -> cắt phần bị chồng để hai câu nối tiếp nhau.
 * - Câu đang sửa che phủ toàn bộ câu khác -> đánh dấu vào `deleted` để hỏi xác nhận xóa.
 * - Câu đang sửa nằm gọn bên trong câu khác -> câu bao ngoài chỉ giữ phần trước (bỏ phần sau).
 */
export function resolveTranscriptOverlap(params: {
  editedId?: string | null;
  editedStartMs: number;
  editedEndMs: number;
  otherLines: TimeIntervalItem[];
}): OverlapResolution {
  const sE = roundMsToTenths(params.editedStartMs);
  const eE = roundMsToTenths(params.editedEndMs);

  const trimmed: TrimmedLineChange[] = [];
  const deleted: DeletedLineChange[] = [];

  for (const other of params.otherLines) {
    if (params.editedId && other.id === params.editedId) continue;

    const sO = roundMsToTenths(other.startMs);
    const eO = roundMsToTenths(other.endMs);
    if (eO <= sO) continue;

    // Không chồng nhau nếu tiếp xúc đầu/cuối hoặc tách rời
    if (!(sE < eO && eE > sO)) continue;

    // 1. Câu đang sửa che phủ toàn bộ câu khác: sE <= sO && eE >= eO
    if (sE <= sO && eE >= eO) {
      deleted.push({
        id: other.id,
        orderIndex: other.orderIndex,
        text: other.text,
        startMs: sO,
        endMs: eO,
      });
      continue;
    }

    // 2. Câu đang sửa nằm gọn bên trong câu khác: sO < sE && eE < eO
    // Quy tắc: Câu bao ngoài chỉ giữ lại phần trước câu đang sửa, phần sau bị bỏ
    if (sO < sE && eE < eO) {
      trimmed.push({
        id: other.id,
        orderIndex: other.orderIndex,
        text: other.text,
        oldStartMs: sO,
        oldEndMs: eO,
        newStartMs: sO,
        newEndMs: sE,
        kind: 'inside-keep-prefix',
      });
      continue;
    }

    // 3. Chồng phần đầu câu khác: sE <= sO && eE < eO
    if (sE <= sO && eE < eO) {
      trimmed.push({
        id: other.id,
        orderIndex: other.orderIndex,
        text: other.text,
        oldStartMs: sO,
        oldEndMs: eO,
        newStartMs: eE,
        newEndMs: eO,
        kind: 'trim-start',
      });
      continue;
    }

    // 4. Chồng phần cuối câu khác: sO < sE && eE >= eO
    if (sO < sE && eE >= eO) {
      trimmed.push({
        id: other.id,
        orderIndex: other.orderIndex,
        text: other.text,
        oldStartMs: sO,
        oldEndMs: eO,
        newStartMs: sO,
        newEndMs: sE,
        kind: 'trim-end',
      });
    }
  }

  const parts: string[] = [];
  if (trimmed.length > 0) {
    const labels = trimmed.map((t) => `câu ${t.orderIndex}`);
    parts.push(`Đã cắt gọn ${labels.join(', ')}`);
  }
  if (deleted.length > 0) {
    const labels = deleted.map((d) => `câu ${d.orderIndex}`);
    parts.push(`Đã xóa ${labels.join(', ')}`);
  }

  return {
    trimmed,
    deleted,
    summaryMessage: parts.join(' và '),
  };
}
