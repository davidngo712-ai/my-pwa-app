import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { TranscriptLine } from '../types';
import { resolveTranscriptOverlap } from '../utils/transcriptOverlap';
import {
  formatTimeWithTenths,
  generateId,
  parseTimestampToMs,
  roundMsToTenths,
} from '../utils/vietnamese';
import { ConfirmModal } from './ConfirmModal';
import { SeekBack5sIcon, SeekForward5sIcon } from './SeekIcons';
import {
  CircleButton,
  PageHeader,
  PillButton,
  PillTextarea,
} from './ui';

interface QuickTextTranscriptModalProps {
  open: boolean;
  mediaId: string;
  existingLines: TranscriptLine[];
  durationMs: number;
  currentTimeMs: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onSeekBy: (deltaMs: number) => void;
  onApply: (lines: TranscriptLine[]) => Promise<void>;
  onClose: () => void;
}

const START_TAG_RE = /^\s*\[S(\d{1,2}:\d{2}(?::\d{2})?\.\d+)\]\s*/i;
const END_TAG_RE = /\s*\[E(\d{1,2}:\d{2}(?::\d{2})?\.\d+)\]\s*$/i;

interface ParsedTextLine {
  startMs: number | null;
  endMs: number | null;
  body: string;
}

function parseLineTags(rawLine: string): ParsedTextLine {
  let working = rawLine;
  let startMs: number | null = null;
  let endMs: number | null = null;

  const startMatch = working.match(START_TAG_RE);
  if (startMatch) {
    startMs = parseTimestampToMs(startMatch[1]);
    working = working.slice(startMatch[0].length);
  }

  const endMatch = working.match(END_TAG_RE);
  if (endMatch) {
    endMs = parseTimestampToMs(endMatch[1]);
    working = working.slice(0, working.length - endMatch[0].length);
  }

  return {
    startMs,
    endMs,
    body: working.trim(),
  };
}

function formatTaggedLine(
  startMs: number | null,
  body: string,
  endMs: number | null,
  forceHours = false
): string {
  const parts: string[] = [];
  if (startMs !== null) {
    parts.push(`[S${formatTimeWithTenths(startMs, forceHours)}]`);
  }
  if (body) {
    parts.push(body);
  }
  if (endMs !== null) {
    parts.push(`[E${formatTimeWithTenths(endMs, forceHours)}]`);
  }
  return parts.join(' ');
}

interface PendingDeletionConfirm {
  nextRawText: string;
  nextCursorPos: number;
  summaryMessage: string;
  deletedLabels: string[];
  prevRawText: string;
  prevCursorPos: number;
}

export const QuickTextTranscriptModal: React.FC<
  QuickTextTranscriptModalProps
> = ({
  open,
  mediaId,
  existingLines,
  durationMs,
  currentTimeMs,
  isPlaying,
  onTogglePlay,
  onSeekBy,
  onApply,
  onClose,
}) => {
  const [rawText, setRawText] = useState('');
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [hintMsg, setHintMsg] = useState<string | null>(null);
  const [undoState, setUndoState] = useState<{
    message: string;
    prevRawText: string;
    prevCursorPos: number;
  } | null>(null);
  const [pendingDeletion, setPendingDeletion] =
    useState<PendingDeletionConfirm | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const hintTimerRef = useRef<number | null>(null);
  const forceHours = durationMs >= 3600000;

  useEffect(() => {
    if (open) {
      if (existingLines.length > 0) {
        setRawText(
          existingLines
            .map((l) =>
              formatTaggedLine(l.startMs, l.text, l.endMs, durationMs >= 3600000)
            )
            .join('\n')
        );
      } else {
        setRawText('');
      }
      setConfirmReplace(false);
      setConfirmDeleteAll(false);
      setHintMsg(null);
      setUndoState(null);
      setPendingDeletion(null);
    }
  }, [open, existingLines, durationMs]);

  useEffect(() => {
    return () => {
      if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    };
  }, []);

  if (!open) return null;

  const showHint = (msg: string) => {
    setHintMsg(msg);
    if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => {
      setHintMsg(null);
    }, 2800);
  };

  const restoreFocusAndCursor = (pos: number) => {
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const clamped = Math.max(0, Math.min(el.value.length, pos));
      el.setSelectionRange(clamped, clamped);
    });
  };

  const handleStampTime = () => {
    const el = textareaRef.current;
    const pos = el ? el.selectionStart : 0;
    const textVal = rawText;

    const lineStart = pos === 0 ? 0 : textVal.lastIndexOf('\n', pos - 1) + 1;
    const nextNewline = textVal.indexOf('\n', pos);
    const lineEnd = nextNewline === -1 ? textVal.length : nextNewline;

    const lineText = textVal.slice(lineStart, lineEnd);
    const offsetInLine = pos - lineStart;

    const beforeCursor = lineText.slice(0, offsetInLine);
    const afterCursor = lineText.slice(offsetInLine);

    const isAtStart =
      offsetInLine === 0 ||
      (beforeCursor.trim() === '' && afterCursor.trim() !== '');
    const isAtEnd =
      offsetInLine === lineText.length ||
      (offsetInLine > 0 && afterCursor.trim() === '' && beforeCursor.trim() !== '');

    if (!isAtStart && !isAtEnd) {
      showHint('Đưa con trỏ về đầu hoặc cuối dòng');
      restoreFocusAndCursor(pos);
      return;
    }

    const mode: 'start' | 'end' = isAtStart ? 'start' : 'end';
    const stampMs = roundMsToTenths(currentTimeMs);

    const allLines = textVal.split('\n');
    const lineIdx = textVal.slice(0, lineStart).split('\n').length - 1;
    const parsedList = allLines.map(parseLineTags);
    const currentParsed = parsedList[lineIdx];

    let nextStart = currentParsed.startMs;
    let nextEnd = currentParsed.endMs;

    if (mode === 'start') {
      nextStart = stampMs;
      if (nextEnd !== null && nextStart >= nextEnd) {
        // Nếu người dùng đánh dấu lại đầu dòng vượt quá thẻ [E] cũ -> bỏ thẻ [E] cũ để tránh nghịch lý
        nextEnd = null;
      }
    } else {
      if (nextStart !== null && stampMs <= nextStart) {
        showHint('Thời gian kết thúc phải lớn hơn thời gian bắt đầu');
        restoreFocusAndCursor(pos);
        return;
      }
      nextEnd = stampMs;
    }

    // Cập nhật dòng hiện tại
    const updatedList = parsedList.map((p, idx) =>
      idx === lineIdx ? { ...p, startMs: nextStart, endMs: nextEnd } : { ...p }
    );

    const deletedIndices = new Set<number>();
    const trimmedNotes: string[] = [];
    const deletedLabels: string[] = [];

    // Áp dụng quy tắc chồng thời gian B3 trực tiếp lên các dòng trong ô văn bản
    if (nextStart !== null && nextEnd !== null && nextEnd > nextStart) {
      const otherIntervals = updatedList
        .map((p, idx) => ({ p, idx }))
        .filter(
          ({ p, idx }) =>
            idx !== lineIdx &&
            p.startMs !== null &&
            p.endMs !== null &&
            p.endMs > p.startMs
        )
        .map(({ p, idx }) => ({
          id: String(idx),
          orderIndex: idx + 1,
          text: p.body || `Dòng ${idx + 1}`,
          startMs: p.startMs!,
          endMs: p.endMs!,
        }));

      const resolution = resolveTranscriptOverlap({
        editedId: String(lineIdx),
        editedStartMs: nextStart,
        editedEndMs: nextEnd,
        otherLines: otherIntervals,
      });

      for (const tr of resolution.trimmed) {
        const idx = Number(tr.id);
        updatedList[idx].startMs = tr.newStartMs;
        updatedList[idx].endMs = tr.newEndMs;
        trimmedNotes.push(`dòng ${idx + 1}`);
      }

      for (const del of resolution.deleted) {
        const idx = Number(del.id);
        deletedIndices.add(idx);
        deletedLabels.push(
          `dòng ${idx + 1}${del.text ? ` ("${del.text}")` : ''}`
        );
      }

      // Xử lý thêm các dòng mới chỉ có 1 thẻ [S] hoặc [E] bị rơi vào khoảng [nextStart, nextEnd]
      for (let idx = 0; idx < updatedList.length; idx++) {
        if (idx === lineIdx || deletedIndices.has(idx)) continue;
        const p = updatedList[idx];
        if (p.startMs !== null && p.endMs === null) {
          if (p.startMs >= nextStart && p.startMs < nextEnd) {
            p.startMs = nextEnd;
            trimmedNotes.push(`dòng ${idx + 1}`);
          }
        } else if (p.startMs === null && p.endMs !== null) {
          if (p.endMs > nextStart && p.endMs <= nextEnd) {
            p.endMs = nextStart;
            trimmedNotes.push(`dòng ${idx + 1}`);
          }
        }
      }
    } else {
      // Mới chỉ có 1 đầu mút [S] hoặc [E]: nếu rơi vào giữa một dòng đã có đủ [S..E] thì cắt bớt dòng kia
      for (let idx = 0; idx < updatedList.length; idx++) {
        if (idx === lineIdx) continue;
        const p = updatedList[idx];
        if (p.startMs !== null && p.endMs !== null && p.endMs > p.startMs) {
          if (mode === 'start' && stampMs > p.startMs && stampMs < p.endMs) {
            p.endMs = stampMs;
            trimmedNotes.push(`dòng ${idx + 1}`);
          } else if (mode === 'end' && stampMs > p.startMs && stampMs < p.endMs) {
            p.startMs = stampMs;
            trimmedNotes.push(`dòng ${idx + 1}`);
          }
        }
      }
    }

    // Dựng lại văn bản mới & tính vị trí con trỏ giữ nguyên ở đầu/cuối dòng để bấm lại sẽ ghi đè
    const rebuiltLines: string[] = [];
    let newCursorPos = 0;
    let charOffset = 0;

    for (let idx = 0; idx < updatedList.length; idx++) {
      if (deletedIndices.has(idx)) continue;
      const p = updatedList[idx];
      const formatted = formatTaggedLine(p.startMs, p.body, p.endMs, forceHours);
      if (idx === lineIdx) {
        newCursorPos =
          mode === 'start' ? charOffset : charOffset + formatted.length;
      }
      rebuiltLines.push(formatted);
      charOffset += formatted.length + 1;
    }

    const nextRawText = rebuiltLines.join('\n');

    const summaryParts: string[] = [];
    if (trimmedNotes.length > 0) {
      summaryParts.push(`Đã cắt gọn ${Array.from(new Set(trimmedNotes)).join(', ')}`);
    }
    if (deletedIndices.size > 0) {
      summaryParts.push(
        `Đã xóa ${Array.from(deletedIndices)
          .map((i) => `dòng ${i + 1}`)
          .join(', ')}`
      );
    }
    const summaryMessage = summaryParts.join(' và ');

    if (deletedIndices.size > 0) {
      setPendingDeletion({
        nextRawText,
        nextCursorPos: newCursorPos,
        summaryMessage,
        deletedLabels,
        prevRawText: textVal,
        prevCursorPos: pos,
      });
      return;
    }

    setRawText(nextRawText);
    if (summaryMessage) {
      setUndoState({
        message: summaryMessage,
        prevRawText: textVal,
        prevCursorPos: pos,
      });
    }
    restoreFocusAndCursor(newCursorPos);
  };

  const buildTranscriptLines = (): TranscriptLine[] => {
    const rawLines = rawText.split('\n');
    const entries: Array<{
      text: string;
      startMs: number | null;
      endMs: number | null;
    }> = [];

    for (const line of rawLines) {
      const parsed = parseLineTags(line);
      if (!parsed.body) continue;
      entries.push({
        text: parsed.body,
        startMs: parsed.startMs,
        endMs: parsed.endMs,
      });
    }

    if (entries.length === 0) return [];

    const totalDur = Math.max(
      roundMsToTenths(durationMs),
      entries.length * 1000
    );

    const starts: Array<number | null> = entries.map((e) => e.startMs);
    if (starts[0] === null) starts[0] = 0;

    let prevMarked = starts[0]!;
    for (let i = 1; i < starts.length; i++) {
      if (starts[i] !== null) {
        if (starts[i]! <= prevMarked) {
          starts[i] = Math.min(totalDur - 200, prevMarked + 300);
        }
        prevMarked = starts[i]!;
      }
    }

    let i = 0;
    while (i < starts.length) {
      if (starts[i] !== null) {
        i++;
        continue;
      }
      const prevAnchorIdx = i - 1;
      const startAnchorMs = starts[prevAnchorIdx]!;
      let nextAnchorIdx = i;
      while (nextAnchorIdx < starts.length && starts[nextAnchorIdx] === null) {
        nextAnchorIdx++;
      }
      const endAnchorMs =
        nextAnchorIdx < starts.length ? starts[nextAnchorIdx]! : totalDur;

      let totalChars = 0;
      for (let k = prevAnchorIdx; k < nextAnchorIdx; k++) {
        totalChars += Math.max(1, entries[k].text.length);
      }
      const spanMs = Math.max(300, endAnchorMs - startAnchorMs);
      let accChars = Math.max(1, entries[prevAnchorIdx].text.length);
      for (let k = i; k < nextAnchorIdx; k++) {
        starts[k] = roundMsToTenths(
          startAnchorMs + (accChars / totalChars) * spanMs
        );
        accChars += Math.max(1, entries[k].text.length);
      }
      i = nextAnchorIdx;
    }

    const built = entries.map((entry, idx) => {
      const s = roundMsToTenths(starts[idx] ?? 0);
      const fallbackEnd =
        idx < entries.length - 1
          ? Math.max(s + 200, roundMsToTenths(starts[idx + 1] ?? totalDur))
          : Math.max(s + 300, totalDur);
      const e =
        entry.endMs !== null && entry.endMs > s
          ? roundMsToTenths(entry.endMs)
          : fallbackEnd;
      return {
        id: generateId('line'),
        mediaId,
        text: entry.text,
        startMs: s,
        endMs: Math.max(s + 100, e),
      };
    });

    built.sort((a, b) => a.startMs - b.startMs);
    return built;
  };

  const handleApplyClick = async () => {
    const built = buildTranscriptLines();
    if (built.length === 0) {
      if (existingLines.length > 0) {
        setConfirmDeleteAll(true);
        return;
      }
      onClose();
      return;
    }
    if (existingLines.length > 0) {
      setConfirmReplace(true);
      return;
    }
    await onApply(built);
    onClose();
  };

  const taggedCount = rawText
    .split('\n')
    .filter((l) => {
      const p = parseLineTags(l);
      return p.startMs !== null || p.endMs !== null;
    }).length;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-[var(--bg)] flex flex-col pt-safe pb-safe">
        <div className="px-5 pt-4 max-w-xl mx-auto w-full shrink-0">
          <PageHeader
            title="Nhập nhanh văn bản"
            subtitle={`${formatTimeWithTenths(currentTimeMs)} · ${taggedCount} dòng có mốc`}
            onBack={onClose}
          />
        </div>

        <div className="flex-1 px-5 pb-3 min-h-0 flex flex-col max-w-xl mx-auto w-full gap-2.5">
          {hintMsg && (
            <div className="rounded-full bg-[var(--surface-2)] px-4 py-2 text-xs font-medium text-[var(--text)] text-center animate-dialog-in shrink-0">
              {hintMsg}
            </div>
          )}

          {undoState && (
            <div className="rounded-[24px] bg-[var(--surface-2)] px-4 py-2.5 flex items-center justify-between gap-3 shrink-0 animate-dialog-in">
              <span className="text-xs text-[var(--text)] leading-snug">
                {undoState.message}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const { prevRawText, prevCursorPos } = undoState;
                    setRawText(prevRawText);
                    setUndoState(null);
                    restoreFocusAndCursor(prevCursorPos);
                  }}
                  className="min-h-[34px] px-3.5 rounded-full bg-[var(--accent)] text-[var(--on-accent)] text-xs font-semibold flex items-center gap-1 interactive-press"
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={2} />
                  Hoàn tác
                </button>
              </div>
            </div>
          )}

          <PillTextarea
            ref={textareaRef}
            surface="surface"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={
              'Định dạng: [S00:01.2] Dòng transcript [E00:05.5]\n\nĐặt con trỏ ở đầu dòng hoặc cuối dòng rồi nhấn biểu tượng gắn thẻ để chèn/ghi đè thời gian hiện tại của video.'
            }
            className="flex-1 text-[15px] leading-relaxed font-mono-num"
          />
        </div>

        <div className="px-5 pb-5 pt-2 shrink-0 max-w-xl mx-auto w-full">
          <div className="flex items-center gap-2.5">
            <CircleButton
              variant="surface"
              size="sm"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSeekBy(-5000)}
              aria-label="Tua trước 5 giây"
            >
              <SeekBack5sIcon className="w-5 h-5" />
            </CircleButton>

            <CircleButton
              variant="surface"
              size="md"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Tạm dừng' : 'Nghe tiếp'}
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : (
                <Play className="w-5 h-5 fill-current ml-0.5" />
              )}
            </CircleButton>

            <CircleButton
              variant="surface"
              size="sm"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSeekBy(5000)}
              aria-label="Tua qua 5 giây"
            >
              <SeekForward5sIcon className="w-5 h-5" />
            </CircleButton>

            <CircleButton
              variant="surface2"
              size="md"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleStampTime}
              aria-label="Chèn mốc thời gian vào đầu hoặc cuối dòng"
              title="Chèn hoặc ghi đè thẻ [S...] / [E...]"
            >
              <BookmarkPlus className="w-5 h-5" strokeWidth={1.75} />
            </CircleButton>

            <PillButton
              variant="primary"
              className="flex-1"
              onClick={handleApplyClick}
            >
              <Check className="w-4 h-4" strokeWidth={2.25} />
              Áp dụng
            </PillButton>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={confirmReplace}
        danger
        title="Thay thế transcript hiện tại?"
        message="Video này đã có transcript. Áp dụng văn bản mới sẽ thay thế toàn bộ các câu hiện có."
        confirmLabel="Thay thế"
        onCancel={() => setConfirmReplace(false)}
        onConfirm={async () => {
          setConfirmReplace(false);
          const built = buildTranscriptLines();
          await onApply(built);
          onClose();
        }}
      />

      <ConfirmModal
        open={confirmDeleteAll}
        danger
        title="Xóa toàn bộ transcript?"
        message={`Ô văn bản đang trống. Áp dụng sẽ xóa tất cả ${existingLines.length} câu transcript hiện có.`}
        confirmLabel="Xóa tất cả"
        onCancel={() => setConfirmDeleteAll(false)}
        onConfirm={async () => {
          setConfirmDeleteAll(false);
          await onApply([]);
          onClose();
        }}
      />

      <ConfirmModal
        open={pendingDeletion !== null}
        danger
        title="Xác nhận xóa dòng bị che phủ?"
        message={
          pendingDeletion
            ? `Mốc thời gian mới che phủ toàn bộ ${pendingDeletion.deletedLabels.join(
                ', '
              )}. Bạn có muốn xóa ${
                pendingDeletion.deletedLabels.length > 1 ? 'các dòng' : 'dòng'
              } này khỏi văn bản không?`
            : ''
        }
        confirmLabel="Xóa dòng bị che"
        onCancel={() => {
          if (pendingDeletion) {
            restoreFocusAndCursor(pendingDeletion.prevCursorPos);
          }
          setPendingDeletion(null);
        }}
        onConfirm={() => {
          if (!pendingDeletion) return;
          const {
            nextRawText,
            nextCursorPos,
            summaryMessage,
            prevRawText,
            prevCursorPos,
          } = pendingDeletion;
          setPendingDeletion(null);
          setRawText(nextRawText);
          setUndoState({
            message: summaryMessage,
            prevRawText,
            prevCursorPos,
          });
          restoreFocusAndCursor(nextCursorPos);
        }}
      />
    </>
  );
};
