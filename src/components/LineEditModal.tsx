import React, { useEffect, useMemo, useState } from 'react';
import { Play, Square, Trash2 } from 'lucide-react';
import { TranscriptLine } from '../types';
import {
  OverlapResolution,
  resolveTranscriptOverlap,
} from '../utils/transcriptOverlap';
import { formatTimeWithTenths, roundMsToTenths } from '../utils/vietnamese';
import { ConfirmModal } from './ConfirmModal';
import { TimeWheelPickerModal } from './TimeWheelPickerModal';
import {
  BottomSheet,
  CircleButton,
  PillButton,
  PillTextarea,
} from './ui';

interface LineEditModalProps {
  open: boolean;
  line: TranscriptLine | null;
  initialStartMs: number;
  maxDurationMs: number;
  otherLines: TranscriptLine[];
  currentTimeMs: number;
  onPreviewSegment: (startMs: number, endMs: number) => void;
  onStopPreview: () => void;
  isPreviewing: boolean;
  onSave: (data: {
    text: string;
    startMs: number;
    endMs: number;
    overlap: OverlapResolution;
  }) => void;
  onDelete?: () => void;
  onClose: () => void;
}

export const LineEditModal: React.FC<LineEditModalProps> = ({
  open,
  line,
  initialStartMs,
  maxDurationMs,
  otherLines,
  currentTimeMs,
  onPreviewSegment,
  onStopPreview,
  isPreviewing,
  onSave,
  onDelete,
  onClose,
}) => {
  const [text, setText] = useState('');
  const [startMs, setStartMs] = useState(0);
  const [endMs, setEndMs] = useState(2000);
  const [pickingField, setPickingField] = useState<'start' | 'end' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pendingOverlapConfirm, setPendingOverlapConfirm] =
    useState<OverlapResolution | null>(null);

  useEffect(() => {
    if (!open) return;
    setPendingOverlapConfirm(null);
    if (line) {
      const s = roundMsToTenths(line.startMs);
      const e = Math.max(s + 100, roundMsToTenths(line.endMs));
      setText(line.text);
      setStartMs(s);
      setEndMs(e);
    } else {
      const s = roundMsToTenths(initialStartMs);
      const maxRounded =
        maxDurationMs > 0 ? roundMsToTenths(maxDurationMs) : s + 3000;
      const e = Math.min(maxRounded, s + 3000);
      setText('');
      setStartMs(s);
      setEndMs(Math.max(s + 300, e));
    }
  }, [open, line, initialStartMs, maxDurationMs]);

  const isInvalidTime = endMs <= startMs;

  const overlapPreview = useMemo(() => {
    if (isInvalidTime) {
      return { trimmed: [], deleted: [], summaryMessage: '' } as OverlapResolution;
    }
    return resolveTranscriptOverlap({
      editedId: line?.id ?? null,
      editedStartMs: startMs,
      editedEndMs: endMs,
      otherLines: otherLines.map((l, idx) => ({
        id: l.id,
        orderIndex: idx + 1,
        text: l.text,
        startMs: l.startMs,
        endMs: l.endMs,
      })),
    });
  }, [isInvalidTime, line, startMs, endMs, otherLines]);

  const hasOverlap =
    overlapPreview.trimmed.length > 0 || overlapPreview.deleted.length > 0;

  const handleClose = () => {
    onStopPreview();
    onClose();
  };

  const commitSave = (overlap: OverlapResolution) => {
    onStopPreview();
    onSave({
      text: text.trim(),
      startMs: roundMsToTenths(startMs),
      endMs: roundMsToTenths(endMs),
      overlap,
    });
  };

  const handleSave = () => {
    if (!text.trim() || isInvalidTime) return;
    if (overlapPreview.deleted.length > 0) {
      setPendingOverlapConfirm(overlapPreview);
      return;
    }
    commitSave(overlapPreview);
  };

  return (
    <>
      <BottomSheet
        open={open}
        onClose={handleClose}
        title={line ? 'Chỉnh sửa câu' : 'Thêm câu mới'}
        headerRight={
          line && onDelete ? (
            <CircleButton
              variant="danger"
              size="sm"
              onClick={() => setConfirmDelete(true)}
              aria-label="Xóa câu"
            >
              <Trash2 className="w-4 h-4" strokeWidth={1.75} />
            </CircleButton>
          ) : undefined
        }
        footer={
          <div className="flex items-center gap-3">
            <PillButton
              variant="secondary"
              className="flex-1"
              onClick={handleClose}
            >
              Hủy
            </PillButton>
            <PillButton
              variant="primary"
              className="flex-1"
              disabled={!text.trim() || isInvalidTime}
              onClick={handleSave}
            >
              Lưu
            </PillButton>
          </div>
        }
      >
        <div className="space-y-4 pb-1">
          <PillTextarea
            surface="surface2"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            placeholder="Nhập nội dung câu..."
          />

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                onStopPreview();
                setPickingField('start');
              }}
              className="min-h-[60px] rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] px-5 py-2.5 text-left interactive-press"
            >
              <div className="text-[11px] text-[var(--text-muted)]">Bắt đầu</div>
              <div className="font-mono-num text-sm font-semibold text-[var(--text)] mt-0.5">
                {formatTimeWithTenths(startMs, maxDurationMs >= 3600000)}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                onStopPreview();
                setPickingField('end');
              }}
              className="min-h-[60px] rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] px-5 py-2.5 text-left interactive-press"
            >
              <div className="text-[11px] text-[var(--text-muted)]">Kết thúc</div>
              <div className="font-mono-num text-sm font-semibold text-[var(--text)] mt-0.5">
                {formatTimeWithTenths(endMs, maxDurationMs >= 3600000)}
              </div>
            </button>
          </div>

          {isInvalidTime && (
            <p className="text-xs text-[var(--danger)] px-2">
              Thời gian kết thúc phải lớn hơn thời gian bắt đầu.
            </p>
          )}
          {!isInvalidTime && hasOverlap && (
            <p className="text-xs text-[var(--text-muted)] px-2 leading-relaxed">
              {overlapPreview.deleted.length > 0
                ? `Cảnh báo: Khoảng thời gian này che phủ toàn bộ ${overlapPreview.deleted
                    .map((d) => `câu ${d.orderIndex}`)
                    .join(', ')} (sẽ hỏi xác nhận xóa khi lưu).`
                : `Khi lưu, hệ thống sẽ tự cắt gọn phần chồng của ${overlapPreview.trimmed
                    .map((t) => `câu ${t.orderIndex}`)
                    .join(', ')}.`}
            </p>
          )}

          <PillButton
            variant="secondary"
            fullWidth
            disabled={isInvalidTime}
            onClick={() => {
              if (isPreviewing) {
                onStopPreview();
              } else {
                onPreviewSegment(startMs, endMs);
              }
            }}
          >
            {isPreviewing ? (
              <>
                <Square className="w-4 h-4 fill-current" />
                Dừng kiểm tra
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" />
                Kiểm tra đoạn này
              </>
            )}
          </PillButton>
        </div>
      </BottomSheet>

      <TimeWheelPickerModal
        open={pickingField !== null}
        title={
          pickingField === 'start'
            ? 'Chọn thời gian bắt đầu'
            : 'Chọn thời gian kết thúc'
        }
        valueMs={pickingField === 'start' ? startMs : endMs}
        maxDurationMs={maxDurationMs}
        precision="tenths"
        mode={pickingField ?? undefined}
        rangeStartMs={startMs}
        rangeEndMs={endMs}
        currentTimeMs={currentTimeMs}
        isPreviewing={isPreviewing}
        onPreviewSegment={onPreviewSegment}
        onStopPreview={onStopPreview}
        onCancel={() => setPickingField(null)}
        onConfirm={(ms) => {
          if (pickingField === 'start') {
            setStartMs(ms);
          } else {
            setEndMs(ms);
          }
          setPickingField(null);
        }}
      />

      <ConfirmModal
        open={confirmDelete}
        danger
        title="Xóa câu transcript?"
        message="Câu này sẽ bị xóa khỏi danh sách transcript."
        confirmLabel="Xóa câu"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          onStopPreview();
          onDelete?.();
        }}
      />

      <ConfirmModal
        open={pendingOverlapConfirm !== null}
        danger
        title="Xác nhận xóa câu bị che phủ?"
        message={
          pendingOverlapConfirm
            ? `Khoảng thời gian mới che phủ toàn bộ ${pendingOverlapConfirm.deleted
                .map((d) => `câu ${d.orderIndex} ("${d.text}")`)
                .join(', ')}. Lưu thay đổi sẽ xóa ${
                pendingOverlapConfirm.deleted.length > 1 ? 'các câu' : 'câu'
              } này.`
            : ''
        }
        confirmLabel="Xóa và lưu"
        onCancel={() => setPendingOverlapConfirm(null)}
        onConfirm={() => {
          const resolved = pendingOverlapConfirm;
          setPendingOverlapConfirm(null);
          if (resolved) commitSave(resolved);
        }}
      />
    </>
  );
};
