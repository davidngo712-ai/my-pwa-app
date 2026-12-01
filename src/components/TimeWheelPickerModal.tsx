import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { formatTimeWithTenths, roundMsToTenths } from '../utils/vietnamese';
import { BottomSheet, PillButton } from './ui';

interface WheelColumnProps {
  label: string;
  values: number[];
  selected: number;
  padDigits: number;
  onChange: (val: number) => void;
}

const ITEM_HEIGHT = 44;

const WheelColumn: React.FC<WheelColumnProps> = ({
  label,
  values,
  selected,
  padDigits,
  onChange,
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  const wheelTimerRef = useRef<number | null>(null);
  const snapAnimTimerRef = useRef<number | null>(null);
  const [liveIdx, setLiveIdx] = useState<number | null>(null);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startY: number;
    startScrollTop: number;
    lastY: number;
    lastTime: number;
    velocity: number; // px per ms
    didDrag: boolean;
  }>({
    active: false,
    pointerId: null,
    startY: 0,
    startScrollTop: 0,
    lastY: 0,
    lastTime: 0,
    velocity: 0,
    didDrag: false,
  });

  const selectedIndex = Math.max(0, values.indexOf(selected));
  const maxScrollTop = Math.max(0, (values.length - 1) * ITEM_HEIGHT);

  const clampScroll = useCallback(
    (top: number) => Math.max(0, Math.min(maxScrollTop, top)),
    [maxScrollTop]
  );

  useEffect(() => {
    if (dragRef.current.active) return;
    const el = listRef.current;
    if (!el) return;
    const targetTop = selectedIndex * ITEM_HEIGHT;
    if (Math.abs(el.scrollTop - targetTop) > 2) {
      el.scrollTo({ top: targetTop, behavior: 'auto' });
    }
    setLiveIdx(null);
  }, [selectedIndex]);

  useEffect(() => {
    return () => {
      if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
      if (snapAnimTimerRef.current) window.clearTimeout(snapAnimTimerRef.current);
    };
  }, []);

  const commitIndex = useCallback(
    (rawIdx: number, smooth = true) => {
      const clampedIdx = Math.max(0, Math.min(values.length - 1, rawIdx));
      const el = listRef.current;
      if (el) {
        el.scrollTo({
          top: clampedIdx * ITEM_HEIGHT,
          behavior: smooth ? 'smooth' : 'auto',
        });
      }
      setLiveIdx(null);
      if (values[clampedIdx] !== selected) {
        onChange(values[clampedIdx]);
      }
    },
    [values, selected, onChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = listRef.current;
    if (!el) return;
    if (wheelTimerRef.current) {
      window.clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = null;
    }
    if (snapAnimTimerRef.current) {
      window.clearTimeout(snapAnimTimerRef.current);
      snapAnimTimerRef.current = null;
    }

    el.setPointerCapture(e.pointerId);
    const now = performance.now();
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startY: e.clientY,
      startScrollTop: el.scrollTop,
      lastY: e.clientY,
      lastTime: now,
      velocity: 0,
      didDrag: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    const el = listRef.current;
    if (!d.active || d.pointerId !== e.pointerId || !el) return;

    const totalDy = e.clientY - d.startY;
    if (Math.abs(totalDy) > 4) {
      d.didDrag = true;
    }

    const now = performance.now();
    const dt = Math.max(1, now - d.lastTime);
    const stepDy = d.lastY - e.clientY;
    d.velocity = 0.6 * (stepDy / dt) + 0.4 * d.velocity;
    d.lastY = e.clientY;
    d.lastTime = now;

    const nextTop = clampScroll(d.startScrollTop - totalDy);
    el.scrollTop = nextTop;

    const nearest = Math.max(
      0,
      Math.min(values.length - 1, Math.round(nextTop / ITEM_HEIGHT))
    );
    setLiveIdx(nearest);
    if (values[nearest] !== selected) {
      onChange(values[nearest]);
    }
  };

  const finishPointerDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    cancelled = false
  ) => {
    const d = dragRef.current;
    const el = listRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    d.active = false;
    d.pointerId = null;

    if (el && el.hasPointerCapture(e.pointerId)) {
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    if (!el) return;

    if (!d.didDrag && !cancelled) {
      // Nhấn chọn trực tiếp vào số trên bánh xe
      const rect = el.getBoundingClientRect();
      const relY = e.clientY - rect.top;
      const centerOffset = relY - rect.height / 2;
      const itemOffset = Math.round(centerOffset / ITEM_HEIGHT);
      const currentTopIdx = Math.round(el.scrollTop / ITEM_HEIGHT);
      commitIndex(currentTopIdx + itemOffset, true);
      return;
    }

    // Quán tính nhẹ theo tốc độ vuốt rồi khớp vào ô gần nhất
    const momentum = Math.max(-320, Math.min(320, d.velocity * 140));
    const projectedTop = clampScroll(el.scrollTop + momentum);
    const targetIdx = Math.round(projectedTop / ITEM_HEIGHT);
    commitIndex(targetIdx, true);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = clampScroll(el.scrollTop + e.deltaY);
    const nearest = Math.max(
      0,
      Math.min(values.length - 1, Math.round(el.scrollTop / ITEM_HEIGHT))
    );
    setLiveIdx(nearest);
    if (values[nearest] !== selected) {
      onChange(values[nearest]);
    }
    if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = window.setTimeout(() => {
      commitIndex(Math.round(el.scrollTop / ITEM_HEIGHT), true);
    }, 100);
  };

  const activeIdx = liveIdx ?? selectedIndex;

  return (
    <div className="flex-1 flex flex-col items-center">
      <span className="text-xs font-medium text-[var(--text-muted)] mb-2">
        {label}
      </span>

      <div className="relative w-full h-[220px] overflow-hidden rounded-[var(--radius-media)] bg-[var(--surface-2)]">
        <div className="pointer-events-none absolute left-2 right-2 top-[88px] h-[44px] rounded-full bg-[var(--accent-soft)]" />
        <div
          ref={listRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishPointerDrag(e, false)}
          onPointerCancel={(e) => finishPointerDrag(e, true)}
          onWheel={handleWheel}
          className="h-full overflow-hidden py-[88px] touch-none select-none cursor-grab active:cursor-grabbing"
          style={{ scrollbarWidth: 'none' }}
        >
          {values.map((v, idx) => {
            const isActive = idx === activeIdx;
            return (
              <div
                key={v}
                className={`w-full h-[44px] flex items-center justify-center font-mono-num text-lg transition-colors pointer-events-none ${
                  isActive
                    ? 'text-[var(--text)] font-bold'
                    : 'text-[var(--text-muted)]/60 font-medium'
                }`}
              >
                {String(v).padStart(padDigits, '0')}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface TimeWheelPickerModalProps {
  open: boolean;
  title: string;
  valueMs: number;
  maxDurationMs: number;
  precision?: 'tenths';
  mode?: 'start' | 'end';
  rangeStartMs?: number;
  rangeEndMs?: number;
  currentTimeMs?: number;
  isPreviewing?: boolean;
  onPreviewSegment?: (startMs: number, endMs: number) => void;
  onStopPreview?: () => void;
  onConfirm: (ms: number) => void;
  onCancel: () => void;
}

export const TimeWheelPickerModal: React.FC<TimeWheelPickerModalProps> = ({
  open,
  title,
  valueMs,
  maxDurationMs,
  mode,
  rangeStartMs = 0,
  rangeEndMs = 0,
  currentTimeMs = 0,
  isPreviewing = false,
  onPreviewSegment,
  onStopPreview,
  onConfirm,
  onCancel,
}) => {
  const showHours = maxDurationMs >= 3600000;
  const maxHours = Math.floor(maxDurationMs / 3600000);

  const [hours, setHours] = useState(0);
  const [minutes, setMinutes] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [tenths, setTenths] = useState(0);
  const [activePreviewEndMs, setActivePreviewEndMs] = useState<number | null>(
    null
  );

  useEffect(() => {
    if (!open) {
      setActivePreviewEndMs(null);
      return;
    }
    const clamped = roundMsToTenths(
      Math.max(0, Math.min(maxDurationMs || valueMs, valueMs))
    );
    const h = showHours ? Math.floor(clamped / 3600000) : 0;
    const remAfterH = showHours ? clamped % 3600000 : clamped;
    const m = Math.floor(remAfterH / 60000);
    const s = Math.floor((remAfterH % 60000) / 1000);
    const t = Math.floor((remAfterH % 1000) / 100);

    setHours(h);
    setMinutes(m);
    setSeconds(s);
    setTenths(t);
  }, [open, valueMs, maxDurationMs, showHours]);

  useEffect(() => {
    if (!isPreviewing) {
      setActivePreviewEndMs(null);
    }
  }, [isPreviewing]);

  const hourValues = Array.from({ length: maxHours + 1 }, (_, i) => i);
  const maxMins = showHours
    ? 59
    : Math.max(59, Math.floor((maxDurationMs || 3599000) / 60000));
  const minuteValues = Array.from(
    { length: Math.min(maxMins + 1, 120) },
    (_, i) => i
  );
  const secondValues = Array.from({ length: 60 }, (_, i) => i);
  const tenthValues = Array.from({ length: 10 }, (_, i) => i);

  const currentWheelMs = useMemo(() => {
    let total =
      hours * 3600000 + minutes * 60000 + seconds * 1000 + tenths * 100;
    if (maxDurationMs > 0) {
      total = Math.min(total, roundMsToTenths(maxDurationMs));
    }
    return roundMsToTenths(total);
  }, [hours, minutes, seconds, tenths, maxDurationMs]);

  const effectiveStartMs =
    mode === 'start' ? currentWheelMs : roundMsToTenths(rangeStartMs);
  const effectiveEndMs =
    mode === 'end' ? currentWheelMs : roundMsToTenths(rangeEndMs);
  const hasInvalidPreviewRange =
    Boolean(mode) && effectiveEndMs <= effectiveStartMs;
  const canPreview =
    Boolean(onPreviewSegment && onStopPreview) && !hasInvalidPreviewRange;

  const handleCancel = () => {
    onStopPreview?.();
    onCancel();
  };

  const handleSave = () => {
    onStopPreview?.();
    onConfirm(currentWheelMs);
  };

  const handleTogglePreview = () => {
    if (!onPreviewSegment || !onStopPreview) return;
    if (isPreviewing) {
      onStopPreview();
      return;
    }
    if (!canPreview) return;
    setActivePreviewEndMs(effectiveEndMs);
    onPreviewSegment(effectiveStartMs, effectiveEndMs);
  };

  const displayEndMs = activePreviewEndMs ?? effectiveEndMs;

  return (
    <BottomSheet
      open={open}
      onClose={handleCancel}
      title={title}
      zIndexClass="z-[110]"
      footer={
        <div className="flex items-center gap-3">
          {onPreviewSegment && onStopPreview ? (
            <PillButton
              variant="secondary"
              className="flex-1"
              disabled={!isPreviewing && !canPreview}
              onClick={handleTogglePreview}
            >
              {isPreviewing ? (
                <>
                  <Square className="w-4 h-4 fill-current" />
                  Dừng
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  Nghe thử
                </>
              )}
            </PillButton>
          ) : (
            <PillButton
              variant="secondary"
              className="flex-1"
              onClick={handleCancel}
            >
              Hủy
            </PillButton>
          )}
          <PillButton
            variant="primary"
            className="flex-1"
            onClick={handleSave}
          >
            Xong
          </PillButton>
        </div>
      }
    >
      <div className="py-1">
        <div className="flex items-center gap-2">
          {showHours && (
            <WheelColumn
              label="Giờ"
              values={hourValues}
              selected={hours}
              padDigits={2}
              onChange={setHours}
            />
          )}
          <WheelColumn
            label="Phút"
            values={minuteValues}
            selected={minutes}
            padDigits={2}
            onChange={setMinutes}
          />
          <WheelColumn
            label="Giây"
            values={secondValues}
            selected={seconds}
            padDigits={2}
            onChange={setSeconds}
          />
          <WheelColumn
            label="1/10 giây"
            values={tenthValues}
            selected={tenths}
            padDigits={1}
            onChange={setTenths}
          />
        </div>

        <div className="mt-3 min-h-[28px] flex items-center justify-center">
          {isPreviewing ? (
            <span className="rounded-full bg-[var(--surface-2)] px-3.5 py-1 font-mono-num text-xs font-semibold text-[var(--text)]">
              {formatTimeWithTenths(currentTimeMs, showHours)} /{' '}
              {formatTimeWithTenths(displayEndMs, showHours)}
            </span>
          ) : hasInvalidPreviewRange ? (
            <span className="text-xs text-[var(--danger)] text-center">
              Thời gian kết thúc phải lớn hơn thời gian bắt đầu.
            </span>
          ) : null}
        </div>
      </div>
    </BottomSheet>
  );
};
