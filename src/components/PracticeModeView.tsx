import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Headphones,
  Mic,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Subtitles,
  Trash2,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MediaItem, TakeItem, TranscriptLine } from '../types';
import {
  computePeaksFromAudioBuffer,
  decodeAudioBuffer,
  decodeBlobToPeaks,
} from '../services/audioWaveform';
import { loadBlob, takeBlobKey } from '../services/storage';
import { formatTimeWithTenths, generateId } from '../utils/vietnamese';
import { AudioArtwork } from './AudioArtwork';
import { ConfirmModal } from './ConfirmModal';
import { SeekBack5sIcon, SeekForward5sIcon } from './SeekIcons';
import { CircleButton, PillButton, SurfaceCard } from './ui';

function readThemeVar(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return val || fallback;
}

const MIN_TAKE_DURATION_MS = 200; // Độ dài tối thiểu sau khi cắt: 0,2 giây
const LONG_PRESS_MOVE_MS = 400; // Nhấn giữ 0,4 giây để di chuyển đoạn

interface NormalizedTake {
  startMs: number;
  durationMs: number;
  originalDurationMs: number;
  trimStartMs: number;
  trimEndMs: number;
}

function normalizeTake(take: TakeItem, buffer?: AudioBuffer): NormalizedTake {
  const bufDurMs = buffer ? Math.round(buffer.duration * 1000) : take.durationMs;
  const originalDurationMs = Math.max(
    MIN_TAKE_DURATION_MS,
    take.originalDurationMs ?? bufDurMs
  );
  const trimStartMs = Math.max(
    0,
    Math.min(originalDurationMs - MIN_TAKE_DURATION_MS, take.trimStartMs ?? 0)
  );
  const defaultTrimEnd = Math.min(originalDurationMs, take.durationMs);
  const trimEndMs =
    take.trimEndMs !== undefined
      ? Math.max(
          trimStartMs + MIN_TAKE_DURATION_MS,
          Math.min(originalDurationMs, take.trimEndMs)
        )
      : Math.max(trimStartMs + MIN_TAKE_DURATION_MS, defaultTrimEnd);
  const durationMs = Math.max(MIN_TAKE_DURATION_MS, trimEndMs - trimStartMs);

  return {
    startMs: take.startMs,
    durationMs,
    originalDurationMs,
    trimStartMs,
    trimEndMs,
  };
}

interface PracticeModeViewProps {
  media: MediaItem;
  mediaUrl: string;
  mediaBlob: Blob | null;
  mediaRef: React.RefObject<HTMLVideoElement | null>;
  lines: TranscriptLine[];
  takes: TakeItem[];
  currentTimeMs: number;
  durationMs: number;
  isPlaying: boolean;
  playbackRate: number;
  showHeadphoneTip: boolean;
  seekByLineMode?: boolean;
  onDismissHeadphoneTip: () => void;
  onSeekTo: (ms: number) => void;
  onSeekByDirection: (dir: -1 | 1) => void;
  onTogglePlay: () => void;
  onSaveTake: (take: TakeItem, blob: Blob) => Promise<void>;
  onUpdateTake: (take: TakeItem) => Promise<void>;
  onDeleteTake: (takeId: string) => Promise<void>;
  onExit: () => void;
}

type GestureMode =
  | 'idle'
  | 'scrub'
  | 'pending-take'
  | 'move-take'
  | 'trim-left'
  | 'trim-right';

export const PracticeModeView: React.FC<PracticeModeViewProps> = ({
  media,
  mediaUrl,
  mediaBlob,
  mediaRef,
  lines,
  takes,
  currentTimeMs,
  durationMs,
  isPlaying,
  playbackRate,
  showHeadphoneTip,
  seekByLineMode = false,
  onDismissHeadphoneTip,
  onSeekTo,
  onSeekByDirection,
  onTogglePlay,
  onSaveTake,
  onUpdateTake,
  onDeleteTake,
  onExit,
}) => {
  const [showTranscript, setShowTranscript] = useState(true);
  const [enableOriginal, setEnableOriginal] = useState(true);
  const [enableUser, setEnableUser] = useState(true);
  const [originalVol, setOriginalVol] = useState(0.9);
  const [userVol, setUserVol] = useState(1.0);
  const [pxPerSec, setPxPerSec] = useState(64);

  const [origPeaks, setOrigPeaks] = useState<Float32Array | null>(null);
  const [takeBuffers, setTakeBuffers] = useState<Map<string, AudioBuffer>>(
    () => new Map()
  );
  const [takePeaksMap, setTakePeaksMap] = useState<Map<string, Float32Array>>(
    () => new Map()
  );

  // Selection / Trim / Move state
  const [selectedTakeId, setSelectedTakeId] = useState<string | null>(null);
  const [draftTake, setDraftTake] = useState<TakeItem | null>(null);
  const [activeEditMode, setActiveEditMode] = useState<
    'none' | 'move' | 'trim-left' | 'trim-right'
  >('none');
  const [isOverDeleteZone, setIsOverDeleteZone] = useState(false);
  const [takePendingDelete, setTakePendingDelete] = useState<TakeItem | null>(
    null
  );

  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordStartMs, setRecordStartMs] = useState(0);
  const [livePeaks, setLivePeaks] = useState<number[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [micDeniedMsg, setMicDeniedMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timelineContainerRef = useRef<HTMLDivElement>(null);
  const deleteZoneRef = useRef<HTMLButtonElement>(null);

  // Web Audio playback refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const userGainRef = useRef<GainNode | null>(null);
  const activeSourceRef = useRef<{
    takeId: string;
    node: AudioBufferSourceNode;
    timelineStartMs: number;
    wallStartMs: number;
    rate: number;
    takeStartMs: number;
    trimStartMs: number;
    trimEndMs: number;
  } | null>(null);

  // Recording refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<BlobPart[]>([]);
  const recordStartTimeRef = useRef<number>(0);
  const recordStartTimelineMsRef = useRef<number>(0);
  const recordStopLimitMsRef = useRef<number | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const recAudioCtxRef = useRef<AudioContext | null>(null);
  const pointerDownActiveRef = useRef(false);

  // Gesture refs
  const draftTakeRef = useRef<TakeItem | null>(null);
  const isOverDeleteZoneRef = useRef(false);
  const isTouchGestureRef = useRef(false);
  const gestureRef = useRef<{
    mode: GestureMode;
    startX: number;
    startY: number;
    startSeekMs: number;
    moved: boolean;
    pinchStartDist: number | null;
    pinchStartZoom: number;
    longPressTimer: number | null;
    targetTake: TakeItem | null;
    origNorm: NormalizedTake | null;
    prevEndMs: number;
    nextStartMs: number;
  }>({
    mode: 'idle',
    startX: 0,
    startY: 0,
    startSeekMs: 0,
    moved: false,
    pinchStartDist: null,
    pinchStartZoom: 64,
    longPressTimer: null,
    targetTake: null,
    origNorm: null,
    prevEndMs: 0,
    nextStartMs: Infinity,
  });

  const effectiveTakes = useMemo(() => {
    if (!draftTake) return takes;
    return takes.map((t) => (t.id === draftTake.id ? draftTake : t));
  }, [takes, draftTake]);

  const selectedTake = useMemo(
    () => effectiveTakes.find((t) => t.id === selectedTakeId) || null,
    [effectiveTakes, selectedTakeId]
  );

  // Clear selection if selected take disappears
  useEffect(() => {
    if (selectedTakeId && !takes.some((t) => t.id === selectedTakeId)) {
      setSelectedTakeId(null);
    }
  }, [takes, selectedTakeId]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  // Khôi phục đúng vị trí thời gian khi chuyển vào chế độ luyện giọng
  const initialPracticeTimeRef = useRef(currentTimeMs);
  useEffect(() => {
    const vid = mediaRef.current;
    if (!vid) return;
    const syncPos = () => {
      if (initialPracticeTimeRef.current > 0) {
        vid.currentTime = initialPracticeTimeRef.current / 1000;
      }
    };
    if (vid.readyState >= 1) syncPos();
    else vid.addEventListener('loadedmetadata', syncPos, { once: true });
  }, [mediaRef]);

  // Giải mã sóng âm gốc
  useEffect(() => {
    let cancelled = false;
    if (!mediaBlob) return;
    const buckets = Math.max(
      240,
      Math.min(2400, Math.round((durationMs / 1000) * 18))
    );
    decodeBlobToPeaks(mediaBlob, buckets)
      .then((res) => {
        if (!cancelled) setOrigPeaks(res.peaks);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mediaBlob, durationMs]);

  // Giải mã AudioBuffer + peaks cho toàn bộ file ghi âm gốc của từng đoạn
  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (const t of takes) {
        if (takeBuffers.has(t.id) && takePeaksMap.has(t.id)) continue;
        const blob = await loadBlob(takeBlobKey(t.id));
        if (!blob || cancelled) continue;
        try {
          const buf = await decodeAudioBuffer(blob);
          const buckets = Math.max(40, Math.round(buf.duration * 42));
          const peaks = computePeaksFromAudioBuffer(buf, buckets);
          if (!cancelled) {
            setTakeBuffers((prev) => new Map(prev).set(t.id, buf));
            setTakePeaksMap((prev) => new Map(prev).set(t.id, peaks));
          }
        } catch {
          // ignore
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [takes, takeBuffers, takePeaksMap]);

  // Đồng bộ âm lượng & tắt/bật âm gốc trên video element
  useEffect(() => {
    const vid = mediaRef.current;
    if (!vid) return;
    if (isRecording) {
      vid.muted = true;
      return;
    }
    vid.muted = !enableOriginal || originalVol === 0;
    vid.volume = originalVol;
  }, [mediaRef, enableOriginal, originalVol, isRecording]);

  // Khôi phục unmuted khi thoát Practice Mode
  useEffect(() => {
    const vid = mediaRef.current;
    return () => {
      if (vid) {
        vid.muted = false;
        vid.volume = 1;
      }
      if (activeSourceRef.current) {
        try {
          activeSourceRef.current.node.stop();
        } catch {
          // ignore
        }
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [mediaRef]);

  // Cập nhật GainNode âm lượng giọng mình
  useEffect(() => {
    if (userGainRef.current) {
      userGainRef.current.gain.value = enableUser ? userVol : 0;
    }
  }, [enableUser, userVol]);

  const stopUserAudioPlayback = useCallback(() => {
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.node.stop();
        activeSourceRef.current.node.disconnect();
      } catch {
        // ignore
      }
      activeSourceRef.current = null;
    }
  }, []);

  // Đồng bộ phát đoạn ghi âm của người dùng theo đồng hồ video (chỉ phát đúng phần [trimStartMs, trimEndMs])
  useEffect(() => {
    if (!isPlaying || isRecording || !enableUser || userVol === 0) {
      stopUserAudioPlayback();
      return;
    }

    const activeTake = takes.find(
      (t) =>
        currentTimeMs >= t.startMs &&
        currentTimeMs < t.startMs + t.durationMs - 30
    );

    if (!activeTake) {
      stopUserAudioPlayback();
      return;
    }

    const buffer = takeBuffers.get(activeTake.id);
    if (!buffer) return;

    const norm = normalizeTake(activeTake, buffer);

    if (activeSourceRef.current?.takeId === activeTake.id) {
      const running = activeSourceRef.current;
      const expectedTimelineMs =
        running.timelineStartMs +
        (performance.now() - running.wallStartMs) * running.rate;
      const metadataUnchanged =
        running.takeStartMs === activeTake.startMs &&
        running.trimStartMs === norm.trimStartMs &&
        running.trimEndMs === norm.trimEndMs;
      if (metadataUnchanged && Math.abs(expectedTimelineMs - currentTimeMs) < 220) {
        return;
      }
    }

    stopUserAudioPlayback();

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    if (!userGainRef.current) {
      userGainRef.current = ctx.createGain();
      userGainRef.current.connect(ctx.destination);
    }
    userGainRef.current.gain.value = enableUser ? userVol : 0;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = playbackRate;
    source.connect(userGainRef.current);

    const trimStartSec = norm.trimStartMs / 1000;
    const trimEndSec = Math.min(buffer.duration, norm.trimEndMs / 1000);
    const posInClipSec = Math.max(0, (currentTimeMs - activeTake.startMs) / 1000);
    const offsetSec = trimStartSec + posInClipSec;
    const remainingSec = Math.max(0, trimEndSec - offsetSec);

    if (remainingSec > 0.03) {
      source.start(0, offsetSec, remainingSec);
      activeSourceRef.current = {
        takeId: activeTake.id,
        node: source,
        timelineStartMs: currentTimeMs,
        wallStartMs: performance.now(),
        rate: playbackRate,
        takeStartMs: activeTake.startMs,
        trimStartMs: norm.trimStartMs,
        trimEndMs: norm.trimEndMs,
      };
      source.onended = () => {
        if (activeSourceRef.current?.node === source) {
          activeSourceRef.current = null;
        }
      };
    }
  }, [
    isPlaying,
    isRecording,
    enableUser,
    userVol,
    takes,
    currentTimeMs,
    takeBuffers,
    playbackRate,
    stopUserAudioPlayback,
  ]);

  useEffect(() => {
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.node.playbackRate.value = playbackRate;
      } catch {
        // ignore
      }
    }
  }, [playbackRate]);

  // Tự động dừng ghi âm nếu chạm tới đầu đoạn ghi âm khác phía sau
  useEffect(() => {
    if (!isRecording || recordStopLimitMsRef.current === null) return;
    if (currentTimeMs >= recordStopLimitMsRef.current - 30) {
      stopRecording();
    }
  });

  // Vẽ Dual-Track Waveform Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = timelineContainerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width === 0 || height === 0) return;

    if (
      canvas.width !== Math.round(width * dpr) ||
      canvas.height !== Math.round(height * dpr)
    ) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const centerX = width / 2;
    const rowHeight = height / 2;
    const topCenterY = rowHeight * 0.5;
    const bottomCenterY = rowHeight * 1.5;

    const row1Color = readThemeVar('--wave-row-1', '#1A1A1A');
    const row2Color = readThemeVar('--wave-row-2', '#212121');
    const dividerColor = readThemeVar('--wave-divider', 'rgba(255,255,255,0.06)');
    const tickColor = readThemeVar('--wave-tick', 'rgba(245,245,245,0.30)');
    const outRangeColor = readThemeVar('--wave-out-of-range', 'rgba(0,0,0,0.45)');
    const origColor = readThemeVar('--wave-orig', 'rgba(245,245,245,0.62)');
    const origMutedColor = readThemeVar('--wave-orig-muted', 'rgba(245,245,245,0.18)');
    const userBlockColor = readThemeVar('--wave-user-block', 'rgba(255,255,255,0.08)');
    const userBlockSelColor = readThemeVar('--wave-user-block-selected', 'rgba(255,255,255,0.16)');
    const userStrokeColor = readThemeVar('--wave-user-stroke', 'rgba(255,255,255,0.22)');
    const userWaveColor = readThemeVar('--wave-user', '#FFFFFF');
    const userWaveDimColor = readThemeVar('--wave-user-dim', 'rgba(245,245,245,0.80)');
    const userWaveMutedColor = readThemeVar('--wave-user-muted', 'rgba(245,245,245,0.24)');
    const accentColor = readThemeVar('--accent', '#FFFFFF');
    const onAccentColor = readThemeVar('--on-accent', '#0D0D0D');
    const dangerColor = readThemeVar('--danger', '#F87171');
    const dangerSoftColor = readThemeVar('--danger-soft', 'rgba(248,113,113,0.16)');
    const pillBgColor = readThemeVar('--wave-pill-bg', 'rgba(13,13,13,0.92)');
    const monoFont = readThemeVar('--font-mono', 'monospace');

    // Nền chia 2 hàng theo cấp độ xám tối giản
    ctx.fillStyle = row1Color;
    ctx.fillRect(0, 0, width, rowHeight);
    ctx.fillStyle = row2Color;
    ctx.fillRect(0, rowHeight, width, rowHeight);

    // Đường ngăn mềm giữa 2 hàng
    ctx.strokeStyle = dividerColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, rowHeight);
    ctx.lineTo(width, rowHeight);
    ctx.stroke();

    const msToX = (ms: number) =>
      centerX + ((ms - currentTimeMs) / 1000) * pxPerSec;

    // Vạch thời gian
    const visibleStartMs = Math.max(
      0,
      currentTimeMs - (centerX / pxPerSec) * 1000
    );
    const visibleEndMs = Math.min(
      Math.max(durationMs, currentTimeMs + 5000),
      currentTimeMs + (centerX / pxPerSec) * 1000
    );
    const stepMs = pxPerSec >= 90 ? 1000 : pxPerSec >= 45 ? 2000 : 5000;
    const firstTick = Math.floor(visibleStartMs / stepMs) * stepMs;

    ctx.fillStyle = tickColor;
    ctx.font = `10px ${monoFont}`;
    for (let t = firstTick; t <= visibleEndMs; t += stepMs) {
      if (t < 0) continue;
      const x = msToX(t);
      ctx.fillRect(x, 0, 1, 6);
      ctx.fillText(formatTimeWithTenths(t).slice(0, 5), x + 3, 12);
    }

    // Vùng ngoài phạm vi video [0..durationMs]
    const mediaStartX = msToX(0);
    const mediaEndX = msToX(durationMs);
    if (mediaStartX > 0) {
      ctx.fillStyle = outRangeColor;
      ctx.fillRect(0, 0, mediaStartX, height);
    }
    if (mediaEndX < width) {
      ctx.fillStyle = outRangeColor;
      ctx.fillRect(mediaEndX, 0, width - mediaEndX, height);
    }

    // Hàng 1: Sóng âm gốc (xám sáng)
    if (origPeaks && origPeaks.length > 0 && durationMs > 0) {
      const barStep = 4;
      const maxBarH = rowHeight * 0.62;
      ctx.fillStyle = enableOriginal ? origColor : origMutedColor;

      for (
        let x = Math.max(0, Math.floor(mediaStartX));
        x < Math.min(width, Math.ceil(mediaEndX));
        x += barStep
      ) {
        const msAtX = currentTimeMs + ((x - centerX) / pxPerSec) * 1000;
        const ratio = Math.max(0, Math.min(1, msAtX / durationMs));
        const idx = Math.min(
          origPeaks.length - 1,
          Math.floor(ratio * origPeaks.length)
        );
        const amp = origPeaks[idx];
        const barH = Math.max(3, amp * maxBarH);
        ctx.beginPath();
        ctx.roundRect(x, topCenterY - barH / 2, 2.5, barH, 1.25);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = origMutedColor;
      ctx.fillRect(
        Math.max(0, mediaStartX),
        topCenterY - 1,
        Math.min(width, mediaEndX) - Math.max(0, mediaStartX),
        2
      );
    }

    // Hàng 2: Các đoạn ghi âm của người dùng
    for (const take of effectiveTakes) {
      const buf = takeBuffers.get(take.id);
      const norm = normalizeTake(take, buf);
      const x1 = msToX(norm.startMs);
      const x2 = msToX(norm.startMs + norm.durationMs);
      if (x2 < -24 || x1 > width + 24) continue;

      const isSelected = take.id === selectedTakeId;
      const isMoving = activeEditMode === 'move' && draftTake?.id === take.id;
      const isTrimming =
        (activeEditMode === 'trim-left' || activeEditMode === 'trim-right') &&
        draftTake?.id === take.id;

      const blockW = Math.max(4, x2 - x1);
      const topY = isMoving ? rowHeight + 4 : rowHeight + 7;
      const boxH = rowHeight - 14;

      ctx.save();
      if (isMoving) {
        ctx.shadowColor = outRangeColor;
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 4;
      }

      if (isMoving && isOverDeleteZone) {
        ctx.fillStyle = dangerSoftColor;
        ctx.strokeStyle = dangerColor;
        ctx.lineWidth = 2;
      } else if (isSelected || isMoving || isTrimming) {
        ctx.fillStyle = userBlockSelColor;
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 2;
      } else {
        ctx.fillStyle = userBlockColor;
        ctx.strokeStyle = userStrokeColor;
        ctx.lineWidth = 1;
      }

      ctx.beginPath();
      ctx.roundRect(x1, topY, blockW, boxH, 14);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Vẽ sóng âm cắt theo đúng [trimStartMs, trimEndMs] từ file gốc
      const peaks = takePeaksMap.get(take.id);
      const maxBarH = boxH * 0.64;
      const waveCenterY = topY + boxH / 2;
      ctx.fillStyle =
        isMoving && isOverDeleteZone
          ? dangerColor
          : enableUser
          ? isSelected
            ? userWaveColor
            : userWaveDimColor
          : userWaveMutedColor;

      if (peaks && peaks.length > 0) {
        for (
          let x = Math.max(0, Math.floor(x1 + 4));
          x < Math.min(width, Math.ceil(x2 - 4));
          x += 4
        ) {
          const localRatio = (x - x1) / Math.max(1, x2 - x1);
          const audioMs =
            norm.trimStartMs + localRatio * (norm.trimEndMs - norm.trimStartMs);
          const origRatio = Math.max(
            0,
            Math.min(1, audioMs / norm.originalDurationMs)
          );
          const idx = Math.min(
            peaks.length - 1,
            Math.floor(origRatio * peaks.length)
          );
          const barH = Math.max(3, peaks[idx] * maxBarH);
          ctx.beginPath();
          ctx.roundRect(x, waveCenterY - barH / 2, 2.5, barH, 1.25);
          ctx.fill();
        }
      }

      // Hai tay nắm bo tròn khi đoạn được chọn
      if (isSelected && !(isMoving && isOverDeleteZone)) {
        const handleW = 12;
        const handleH = boxH + 4;
        const handleY = topY - 2;

        // Tay nắm trái
        ctx.fillStyle = accentColor;
        ctx.beginPath();
        ctx.roundRect(x1 - handleW / 2, handleY, handleW, handleH, 6);
        ctx.fill();

        ctx.fillStyle = onAccentColor;
        ctx.beginPath();
        ctx.roundRect(x1 - 1, handleY + handleH / 2 - 8, 2, 16, 1);
        ctx.fill();

        // Tay nắm phải
        ctx.fillStyle = accentColor;
        ctx.beginPath();
        ctx.roundRect(x2 - handleW / 2, handleY, handleW, handleH, 6);
        ctx.fill();

        ctx.fillStyle = onAccentColor;
        ctx.beginPath();
        ctx.roundRect(x2 - 1, handleY + handleH / 2 - 8, 2, 16, 1);
        ctx.fill();
      }

      // Nhãn thời gian viên thuốc khi đang di chuyển hoặc cắt
      if (isMoving || isTrimming) {
        const labelText = isMoving
          ? formatTimeWithTenths(norm.startMs)
          : `${formatTimeWithTenths(norm.startMs)} · ${(
              norm.durationMs / 1000
            ).toFixed(1)}s`;
        ctx.font = `600 10px ${monoFont}`;
        const textW = ctx.measureText(labelText).width;
        const pillW = textW + 16;
        const pillH = 20;
        const rawPillX = (x1 + x2) / 2 - pillW / 2;
        const pillX = Math.max(4, Math.min(width - pillW - 4, rawPillX));
        const pillY = Math.max(rowHeight - pillH - 2, topY - pillH - 4);

        ctx.fillStyle = pillBgColor;
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 10);
        ctx.fill();

        ctx.fillStyle = accentColor;
        ctx.fillText(labelText, pillX + 8, pillY + 13.5);
      }
    }

    // Hàng 2 (trực tiếp): Sóng âm đang ghi
    if (isRecording && livePeaks.length > 0) {
      const recStartX = msToX(recordStartMs);
      const recEndX = Math.max(recStartX + 4, centerX);
      ctx.fillStyle = dangerSoftColor;
      ctx.strokeStyle = dangerColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(
        recStartX,
        rowHeight + 7,
        recEndX - recStartX,
        rowHeight - 14,
        14
      );
      ctx.fill();
      ctx.stroke();

      const maxBarH = rowHeight * 0.56;
      ctx.fillStyle = dangerColor;
      const stepPx = Math.max(3.5, (recEndX - recStartX) / livePeaks.length);
      for (let i = 0; i < livePeaks.length; i++) {
        const bx = recStartX + i * stepPx;
        if (bx < 0 || bx > width) continue;
        const barH = Math.max(4, livePeaks[i] * maxBarH);
        ctx.beginPath();
        ctx.roundRect(bx, bottomCenterY - barH / 2, 2.5, barH, 1.25);
        ctx.fill();
      }
    }

    // Vạch playhead trắng cố định ở giữa
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    ctx.moveTo(centerX, 0);
    ctx.lineTo(centerX, height);
    ctx.stroke();

    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(centerX, 6, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }, [
    currentTimeMs,
    durationMs,
    pxPerSec,
    origPeaks,
    effectiveTakes,
    takeBuffers,
    takePeaksMap,
    enableOriginal,
    enableUser,
    isRecording,
    recordStartMs,
    livePeaks,
    selectedTakeId,
    activeEditMode,
    draftTake,
    isOverDeleteZone,
  ]);

  // Khởi tạo ghi âm khi nhấn giữ
  const startRecording = async () => {
    if (isRecording) return;
    setSelectedTakeId(null);
    pointerDownActiveRef.current = true;

    const overlapping = takes.find(
      (t) =>
        currentTimeMs >= t.startMs && currentTimeMs < t.startMs + t.durationMs
    );
    if (overlapping) {
      pointerDownActiveRef.current = false;
      showToast('Hãy xóa hoặc cắt gọn đoạn ghi cũ trước');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!pointerDownActiveRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }

      micStreamRef.current = stream;
      setMicDeniedMsg(null);

      const nextTake = [...takes]
        .filter((t) => t.startMs > currentTimeMs)
        .sort((a, b) => a.startMs - b.startMs)[0];
      recordStopLimitMsRef.current = nextTake ? nextTake.startMs : null;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';

      const recorder = new MediaRecorder(stream, { mimeType });
      recordChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordChunksRef.current.push(ev.data);
        }
      };

      const startTimelineMs = Math.max(0, Math.round(currentTimeMs));
      recordStartTimelineMsRef.current = startTimelineMs;
      recordStartTimeRef.current = performance.now();
      setRecordStartMs(startTimelineMs);
      setLivePeaks([]);

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const recCtx = new AudioCtx();
      recAudioCtxRef.current = recCtx;
      const src = recCtx.createMediaStreamSource(stream);
      const analyser = recCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      let lastSampleAt = 0;
      const sampleLoop = (now: number) => {
        if (!pointerDownActiveRef.current) return;
        if (now - lastSampleAt >= 45) {
          lastSampleAt = now;
          analyser.getByteTimeDomainData(freqData);
          let peak = 0;
          for (let i = 0; i < freqData.length; i++) {
            const v = Math.abs(freqData[i] - 128) / 128;
            if (v > peak) peak = v;
          }
          setLivePeaks((prev) => [...prev.slice(-220), Math.min(1, peak * 2.2)]);
        }
        analyserRafRef.current = requestAnimationFrame(sampleLoop);
      };

      recorder.onstop = async () => {
        const elapsedMs = Math.round(
          performance.now() - recordStartTimeRef.current
        );
        stream.getTracks().forEach((tr) => tr.stop());
        micStreamRef.current = null;
        if (analyserRafRef.current) cancelAnimationFrame(analyserRafRef.current);
        recAudioCtxRef.current?.close().catch(() => {});
        recAudioCtxRef.current = null;

        if (elapsedMs < 300 || recordChunksRef.current.length === 0) {
          setLivePeaks([]);
          return;
        }

        const blob = new Blob(recordChunksRef.current, { type: mimeType });
        let originalDur = elapsedMs;
        try {
          const decoded = await decodeAudioBuffer(blob);
          originalDur = Math.max(300, Math.round(decoded.duration * 1000));
        } catch {
          // fallback elapsedMs
        }

        let playableDur = originalDur;
        if (recordStopLimitMsRef.current !== null) {
          const maxAllowed =
            recordStopLimitMsRef.current - recordStartTimelineMsRef.current;
          if (maxAllowed > 0) playableDur = Math.min(playableDur, maxAllowed);
        }

        const take: TakeItem = {
          id: generateId('take'),
          mediaId: media.id,
          startMs: recordStartTimelineMsRef.current,
          durationMs: playableDur,
          originalDurationMs: originalDur,
          trimStartMs: 0,
          trimEndMs: playableDur,
          fileMimeType: mimeType,
          sizeBytes: blob.size,
          createdAt: Date.now(),
        };
        await onSaveTake(take, blob);
        setLivePeaks([]);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(100);
      setIsRecording(true);
      analyserRafRef.current = requestAnimationFrame(sampleLoop);

      const vid = mediaRef.current;
      if (vid) {
        vid.muted = true;
        vid.play().catch(() => {});
      }
    } catch {
      pointerDownActiveRef.current = false;
      setMicDeniedMsg(
        'Không thể truy cập micro. Hãy vào Cài đặt trang web trên trình duyệt Chrome (biểu tượng ổ khóa cạnh địa chỉ) và bật quyền Micro.'
      );
    }
  };

  const stopRecording = () => {
    pointerDownActiveRef.current = false;
    setIsRecording(false);
    const vid = mediaRef.current;
    if (vid && !vid.paused) {
      vid.pause();
    }
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      mediaRecorderRef.current.stop();
    }
  };

  // --- Timeline Hit-Testing & Unified Gesture Logic ---

  const clearLongPressTimer = () => {
    if (gestureRef.current.longPressTimer !== null) {
      window.clearTimeout(gestureRef.current.longPressTimer);
      gestureRef.current.longPressTimer = null;
    }
  };

  const getNeighborBounds = useCallback(
    (take: TakeItem, norm: NormalizedTake) => {
      const others = takes
        .filter((t) => t.id !== take.id)
        .sort((a, b) => a.startMs - b.startMs);
      const origStart = take.startMs;
      const origEnd = take.startMs + norm.durationMs;

      const prevTake =
        others.filter((t) => t.startMs + t.durationMs <= origStart + 2).pop() ||
        null;
      const prevEndMs = prevTake ? prevTake.startMs + prevTake.durationMs : 0;

      const nextTake =
        others.find((t) => t.startMs >= origEnd - 2) || null;
      const nextStartMs = nextTake
        ? nextTake.startMs
        : durationMs > 0
        ? durationMs
        : Infinity;

      return { prevEndMs, nextStartMs };
    },
    [takes, durationMs]
  );

  const checkOverDeleteZone = (clientX: number, clientY: number): boolean => {
    const btn = deleteZoneRef.current;
    if (!btn) return false;
    const rect = btn.getBoundingClientRect();
    const pad = 12;
    return (
      clientX >= rect.left - pad &&
      clientX <= rect.right + pad &&
      clientY >= rect.top - pad &&
      clientY <= rect.bottom + pad
    );
  };

  const beginSingleGesture = useCallback(
    (clientX: number, clientY: number) => {
      clearLongPressTimer();
      const container = timelineContainerRef.current;
      if (!container || isRecording) return;

      const rect = container.getBoundingClientRect();
      const relX = clientX - rect.left;
      const relY = clientY - rect.top;
      const centerX = rect.width / 2;
      const rowHeight = rect.height / 2;
      const tappedMs = currentTimeMs + ((relX - centerX) / pxPerSec) * 1000;

      const g = gestureRef.current;
      g.startX = clientX;
      g.startY = clientY;
      g.startSeekMs = currentTimeMs;
      g.moved = false;
      g.pinchStartDist = null;
      g.targetTake = null;
      g.origNorm = null;

      // 1. Kiểm tra có chạm vào 2 tay nắm của đoạn đang chọn không
      if (selectedTakeId && relY >= rowHeight - 6) {
        const sel = takes.find((t) => t.id === selectedTakeId);
        if (sel) {
          const norm = normalizeTake(sel, takeBuffers.get(sel.id));
          const x1 = centerX + ((norm.startMs - currentTimeMs) / 1000) * pxPerSec;
          const x2 =
            centerX +
            ((norm.startMs + norm.durationMs - currentTimeMs) / 1000) * pxPerSec;
          const midX = (x1 + x2) / 2;

          const hitLeft =
            relX >= x1 - 20 && relX <= Math.min(x1 + 14, midX);
          const hitRight =
            relX >= Math.max(x2 - 14, midX) && relX <= x2 + 20;

          if (hitLeft || hitRight) {
            const { prevEndMs, nextStartMs } = getNeighborBounds(sel, norm);
            g.mode = hitLeft ? 'trim-left' : 'trim-right';
            g.targetTake = sel;
            g.origNorm = norm;
            g.prevEndMs = prevEndMs;
            g.nextStartMs = nextStartMs;
            draftTakeRef.current = { ...sel, ...norm };
            setDraftTake(draftTakeRef.current);
            setActiveEditMode(hitLeft ? 'trim-left' : 'trim-right');
            return;
          }
        }
      }

      // 2. Kiểm tra có chạm vào một đoạn ghi âm ở hàng dưới không
      if (relY >= rowHeight) {
        const hitTake = takes.find(
          (t) => tappedMs >= t.startMs && tappedMs <= t.startMs + t.durationMs
        );
        if (hitTake) {
          const norm = normalizeTake(hitTake, takeBuffers.get(hitTake.id));
          const { prevEndMs, nextStartMs } = getNeighborBounds(hitTake, norm);
          g.mode = 'pending-take';
          g.targetTake = hitTake;
          g.origNorm = norm;
          g.prevEndMs = prevEndMs;
          g.nextStartMs = nextStartMs;

          // Sau 0.4 giây nhấn giữ không trượt -> kích hoạt chế độ di chuyển đoạn
          g.longPressTimer = window.setTimeout(() => {
            if (gestureRef.current.mode !== 'pending-take') return;
            gestureRef.current.mode = 'move-take';
            setSelectedTakeId(hitTake.id);
            const initialDraft: TakeItem = { ...hitTake, ...norm };
            draftTakeRef.current = initialDraft;
            setDraftTake(initialDraft);
            setActiveEditMode('move');
            if (typeof navigator !== 'undefined' && navigator.vibrate) {
              navigator.vibrate(15);
            }
          }, LONG_PRESS_MOVE_MS);
          return;
        }
      }

      // 3. Chạm vùng trống -> sẵn sàng tua timeline (hoặc bỏ chọn khi thả tay)
      g.mode = 'scrub';
    },
    [
      isRecording,
      currentTimeMs,
      pxPerSec,
      selectedTakeId,
      takes,
      takeBuffers,
      getNeighborBounds,
    ]
  );

  const moveSingleGesture = useCallback(
    (clientX: number, clientY: number) => {
      const g = gestureRef.current;
      if (g.mode === 'idle' || isRecording) return;

      const deltaX = clientX - g.startX;
      const deltaY = clientY - g.startY;
      if (Math.hypot(deltaX, deltaY) > 7) {
        g.moved = true;
      }

      // Nếu đang chờ nhấn giữ mà người dùng kéo sớm -> chuyển thành cuộn/tua timeline
      if (g.mode === 'pending-take') {
        if (Math.hypot(deltaX, deltaY) > 8) {
          clearLongPressTimer();
          g.mode = 'scrub';
          g.targetTake = null;
        } else {
          return;
        }
      }

      if (g.mode === 'scrub') {
        const deltaMs = -(deltaX / pxPerSec) * 1000;
        const nextMs = Math.max(
          0,
          Math.min(durationMs, g.startSeekMs + deltaMs)
        );
        onSeekTo(nextMs);
        return;
      }

      if (!g.targetTake || !g.origNorm) return;
      const deltaMs = (deltaX / pxPerSec) * 1000;
      const norm = g.origNorm;

      if (g.mode === 'move-take') {
        const minStart = Math.max(0, g.prevEndMs);
        const videoEndLimit =
          durationMs > 0
            ? Math.max(0, durationMs - norm.durationMs)
            : Infinity;
        const maxStart = Math.max(
          minStart,
          Math.min(videoEndLimit, g.nextStartMs - norm.durationMs)
        );
        const clampedStart = Math.round(
          Math.max(minStart, Math.min(maxStart, norm.startMs + deltaMs))
        );

        const nextDraft: TakeItem = {
          ...g.targetTake,
          startMs: clampedStart,
          durationMs: norm.durationMs,
          originalDurationMs: norm.originalDurationMs,
          trimStartMs: norm.trimStartMs,
          trimEndMs: norm.trimEndMs,
        };
        draftTakeRef.current = nextDraft;
        setDraftTake(nextDraft);

        const overDel = checkOverDeleteZone(clientX, clientY);
        isOverDeleteZoneRef.current = overDel;
        setIsOverDeleteZone(overDel);
        return;
      }

      if (g.mode === 'trim-left') {
        const anchorEndMs = norm.startMs + norm.durationMs;
        const minTimelineStart = Math.max(0, g.prevEndMs);
        const maxAllowedDur = anchorEndMs - minTimelineStart;
        const minTrimStart = Math.max(0, norm.trimEndMs - maxAllowedDur);
        const maxTrimStart = norm.trimEndMs - MIN_TAKE_DURATION_MS;
        const newTrimStart = Math.round(
          Math.max(
            minTrimStart,
            Math.min(maxTrimStart, norm.trimStartMs + deltaMs)
          )
        );
        const newDur = norm.trimEndMs - newTrimStart;
        const newStart = anchorEndMs - newDur;

        const nextDraft: TakeItem = {
          ...g.targetTake,
          startMs: newStart,
          durationMs: newDur,
          originalDurationMs: norm.originalDurationMs,
          trimStartMs: newTrimStart,
          trimEndMs: norm.trimEndMs,
        };
        draftTakeRef.current = nextDraft;
        setDraftTake(nextDraft);
        return;
      }

      if (g.mode === 'trim-right') {
        const minTrimEnd = norm.trimStartMs + MIN_TAKE_DURATION_MS;
        const maxTimelineEnd =
          durationMs > 0 ? Math.min(durationMs, g.nextStartMs) : g.nextStartMs;
        const maxDurBySpace = Math.max(
          MIN_TAKE_DURATION_MS,
          maxTimelineEnd - norm.startMs
        );
        const maxTrimEnd = Math.min(
          norm.originalDurationMs,
          norm.trimStartMs + maxDurBySpace
        );
        const newTrimEnd = Math.round(
          Math.max(minTrimEnd, Math.min(maxTrimEnd, norm.trimEndMs + deltaMs))
        );
        const newDur = newTrimEnd - norm.trimStartMs;

        const nextDraft: TakeItem = {
          ...g.targetTake,
          startMs: norm.startMs,
          durationMs: newDur,
          originalDurationMs: norm.originalDurationMs,
          trimStartMs: norm.trimStartMs,
          trimEndMs: newTrimEnd,
        };
        draftTakeRef.current = nextDraft;
        setDraftTake(nextDraft);
      }
    },
    [isRecording, pxPerSec, durationMs, onSeekTo]
  );

  const endSingleGesture = useCallback(async () => {
    clearLongPressTimer();
    const g = gestureRef.current;
    const mode = g.mode;
    const moved = g.moved;
    const targetTake = g.targetTake;

    g.mode = 'idle';
    g.targetTake = null;
    g.origNorm = null;

    if (mode === 'pending-take') {
      // Chạm nhanh vào đoạn -> chọn đoạn (không xóa!)
      if (!moved && targetTake) {
        setSelectedTakeId(targetTake.id);
      }
      return;
    }

    if (mode === 'scrub') {
      // Bấm ra ngoài đoạn -> bỏ chọn
      if (!moved) {
        setSelectedTakeId(null);
      }
      return;
    }

    if (mode === 'move-take' || mode === 'trim-left' || mode === 'trim-right') {
      const finalDraft = draftTakeRef.current;
      const droppedOnDelete =
        mode === 'move-take' && isOverDeleteZoneRef.current;

      draftTakeRef.current = null;
      isOverDeleteZoneRef.current = false;
      setDraftTake(null);
      setActiveEditMode('none');
      setIsOverDeleteZone(false);

      if (droppedOnDelete && targetTake) {
        setTakePendingDelete(targetTake);
        return;
      }

      if (finalDraft) {
        await onUpdateTake(finalDraft);
      }
    }
  }, [onUpdateTake]);

  // Touch handlers (hỗ trợ pinch 2 ngón + touch đơn)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    isTouchGestureRef.current = true;
    if (isRecording) return;
    if (e.touches.length === 2) {
      clearLongPressTimer();
      gestureRef.current.mode = 'idle';
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      gestureRef.current.pinchStartDist = Math.hypot(dx, dy);
      gestureRef.current.pinchStartZoom = pxPerSec;
      return;
    }
    if (e.touches.length === 1) {
      beginSingleGesture(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isRecording) return;
    if (e.touches.length === 2 && gestureRef.current.pinchStartDist) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const scale = dist / gestureRef.current.pinchStartDist;
      setPxPerSec(
        Math.max(
          24,
          Math.min(220, Math.round(gestureRef.current.pinchStartZoom * scale))
        )
      );
      return;
    }
    if (e.touches.length === 1) {
      moveSingleGesture(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 0) {
      gestureRef.current.pinchStartDist = null;
      void endSingleGesture();
      window.setTimeout(() => {
        isTouchGestureRef.current = false;
      }, 300);
    }
  };

  // Mouse handlers (gắn lên window khi đang kéo để có thể kéo đoạn lên nút Xóa)
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isTouchGestureRef.current || isRecording || e.button !== 0) return;
    beginSingleGesture(e.clientX, e.clientY);

    const onWindowMove = (ev: MouseEvent) => {
      moveSingleGesture(ev.clientX, ev.clientY);
    };
    const onWindowUp = () => {
      window.removeEventListener('mousemove', onWindowMove);
      window.removeEventListener('mouseup', onWindowUp);
      void endSingleGesture();
    };
    window.addEventListener('mousemove', onWindowMove);
    window.addEventListener('mouseup', onWindowUp);
  };

  const activeLine = lines.find(
    (l) => currentTimeMs >= l.startMs && currentTimeMs <= l.endMs
  );

  const selectedNorm = selectedTake
    ? normalizeTake(selectedTake, takeBuffers.get(selectedTake.id))
    : null;

  return (
    <div
      className="fixed inset-0 z-40 bg-[var(--bg)] flex flex-col pt-safe pb-safe"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setSelectedTakeId(null);
        }
      }}
    >
      {/* 1. Hàng trên cùng */}
      <div className="h-16 px-4 flex items-center justify-between shrink-0">
        <CircleButton
          variant="accent"
          size="sm"
          onClick={onExit}
          aria-label="Thoát chế độ luyện giọng"
        >
          <Mic className="w-5 h-5" strokeWidth={1.75} />
        </CircleButton>

        <span className="rounded-full bg-[var(--surface)] px-4 py-2 font-mono-num text-xs font-semibold text-[var(--text-muted)]">
          {formatTimeWithTenths(currentTimeMs)} /{' '}
          {formatTimeWithTenths(durationMs)}
        </span>

        <CircleButton
          variant={showTranscript ? 'accent' : 'surface'}
          size="sm"
          onClick={() => setShowTranscript((v) => !v)}
          aria-label="Bật tắt transcript"
        >
          <Subtitles className="w-5 h-5" strokeWidth={1.75} />
        </CircleButton>
      </div>

      {/* 2. Video nhỏ gọn */}
      <div
        className="px-4 shrink-0 flex justify-center"
        onClick={() => setSelectedTakeId(null)}
      >
        <div className="w-full max-w-[260px] h-[126px] rounded-[var(--radius-media)] overflow-hidden bg-[var(--media-bg)]">
          {media.type === 'video' ? (
            <video
              ref={mediaRef}
              src={mediaUrl || undefined}
              playsInline
              className="w-full h-full object-contain pointer-events-none"
            />
          ) : (
            <>
              <video
                ref={mediaRef}
                src={mediaUrl || undefined}
                playsInline
                className="hidden"
              />
              <AudioArtwork compact />
            </>
          )}
        </div>
      </div>

      {/* 3. Ô transcript tối giản căn giữa */}
      {showTranscript && (
        <div
          className="px-5 py-2.5 min-h-[52px] flex items-center justify-center shrink-0"
          onClick={() => setSelectedTakeId(null)}
        >
          <p className="text-center text-sm sm:text-base font-medium text-[var(--text)] leading-snug line-clamp-2 max-w-lg">
            {activeLine
              ? activeLine.text
              : lines.length > 0
              ? '...'
              : 'Chưa có transcript'}
          </p>
        </div>
      )}

      {/* Nhắc đeo tai nghe lần đầu */}
      {showHeadphoneTip && (
        <SurfaceCard className="mx-4 mb-2 !py-2.5 !px-4 flex items-center gap-3 shrink-0 rounded-full">
          <Headphones
            className="w-4 h-4 text-[var(--text)] shrink-0"
            strokeWidth={1.75}
          />
          <p className="text-xs text-[var(--text-muted)] flex-1">
            Khuyên dùng tai nghe để micro không thu lại tiếng loa.
          </p>
          <CircleButton
            variant="surface2"
            size="sm"
            onClick={onDismissHeadphoneTip}
            aria-label="Đóng nhắc nhở"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </CircleButton>
        </SurfaceCard>
      )}

      {micDeniedMsg && (
        <SurfaceCard className="mx-4 mb-2 !py-3 !px-4 text-xs text-[var(--danger)] shrink-0">
          {micDeniedMsg}
        </SurfaceCard>
      )}

      {/* 4. Vùng luyện giọng */}
      <div className="flex-1 min-h-0 px-4 flex flex-col justify-center gap-3 max-w-2xl mx-auto w-full">
        {/* Thanh zoom + gợi ý thao tác */}
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-[11px] text-[var(--text-muted)] truncate">
            Vuốt để tua · Chạm đoạn để cắt · Giữ 0,4s để dời
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <CircleButton
              variant="surface"
              size="sm"
              onClick={() => setPxPerSec((z) => Math.max(24, z - 16))}
              aria-label="Thu nhỏ timeline"
            >
              <ZoomOut className="w-4 h-4" strokeWidth={1.75} />
            </CircleButton>
            <CircleButton
              variant="surface"
              size="sm"
              onClick={() => setPxPerSec((z) => Math.min(220, z + 16))}
              aria-label="Phóng to timeline"
            >
              <ZoomIn className="w-4 h-4" strokeWidth={1.75} />
            </CircleButton>
          </div>
        </div>

        {/* Khối 2 hàng sóng âm trong thẻ bo lớn */}
        <SurfaceCard className="!p-0 flex items-stretch overflow-hidden h-[176px]">
          <div className="w-[126px] shrink-0 flex flex-col bg-[var(--surface)]">
            {/* Hàng trên: Âm thanh gốc */}
            <div className="flex-1 px-3.5 py-2 flex flex-col justify-center gap-1.5">
              <button
                type="button"
                onClick={() => setEnableOriginal((v) => !v)}
                className="flex items-center gap-2 text-left min-h-[36px]"
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    enableOriginal
                      ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                      : 'bg-[var(--surface-2)]'
                  }`}
                >
                  {enableOriginal && (
                    <Check className="w-3 h-3" strokeWidth={2.75} />
                  )}
                </span>
                <span className="text-xs font-semibold text-[var(--text)] truncate">
                  Bản gốc
                </span>
              </button>
              <div className="flex items-center gap-1.5">
                <Volume2
                  className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0"
                  strokeWidth={1.75}
                />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={originalVol}
                  onChange={(e) => setOriginalVol(parseFloat(e.target.value))}
                  className="accent-slider w-full"
                  aria-label="Âm lượng bản gốc"
                />
              </div>
            </div>

            {/* Hàng dưới: Giọng mình */}
            <div className="flex-1 px-3.5 py-2 flex flex-col justify-center gap-1.5 bg-[var(--surface-2)]/40">
              <button
                type="button"
                onClick={() => setEnableUser((v) => !v)}
                className="flex items-center gap-2 text-left min-h-[36px]"
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    enableUser
                      ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                      : 'bg-[var(--surface-2)]'
                  }`}
                >
                  {enableUser && (
                    <Check className="w-3 h-3" strokeWidth={2.75} />
                  )}
                </span>
                <span className="text-xs font-semibold text-[var(--text)] truncate">
                  Giọng tôi
                </span>
              </button>
              <div className="flex items-center gap-1.5">
                <Volume2
                  className="w-3.5 h-3.5 text-[var(--text)] shrink-0"
                  strokeWidth={1.75}
                />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={userVol}
                  onChange={(e) => setUserVol(parseFloat(e.target.value))}
                  className="accent-slider w-full"
                  aria-label="Âm lượng giọng mình"
                />
              </div>
            </div>
          </div>

          {/* Timeline sóng âm 2 hàng */}
          <div
            ref={timelineContainerRef}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            onMouseDown={handleMouseDown}
            className="flex-1 relative select-none touch-none cursor-grab active:cursor-grabbing"
          >
            <canvas ref={canvasRef} className="w-full h-full block" />
          </div>
        </SurfaceCard>

        {/* Thanh thông báo hoặc nút xóa nhỏ khi chọn / đang di chuyển đoạn */}
        <div className="min-h-[44px] flex items-center justify-center">
          {toastMsg ? (
            <span className="rounded-full bg-[var(--surface-2)] px-4 py-1.5 text-xs font-medium text-[var(--danger)]">
              {toastMsg}
            </span>
          ) : selectedTake && selectedNorm ? (
            <div className="flex items-center gap-2.5">
              <span className="rounded-full bg-[var(--surface)] px-3.5 py-2 font-mono-num text-xs text-[var(--text-muted)]">
                {formatTimeWithTenths(selectedNorm.startMs)} ·{' '}
                {(selectedNorm.durationMs / 1000).toFixed(1)}s
              </span>
              <PillButton
                variant="danger"
                onClick={() => setTakePendingDelete(selectedTake)}
                className={`min-h-[44px] ${isOverDeleteZone ? 'scale-105' : ''}`}
                ref={deleteZoneRef}
              >
                <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                {isOverDeleteZone ? 'Thả để xóa' : 'Xóa'}
              </PillButton>
            </div>
          ) : null}
        </div>

        {/* Nút ghi âm tròn LỚN ở giữa */}
        <div className="flex flex-col items-center justify-center gap-2">
          <CircleButton
            size="xl"
            variant={isRecording ? 'danger-active' : 'surface2'}
            onPointerDown={(e) => {
              e.preventDefault();
              startRecording();
            }}
            onPointerUp={stopRecording}
            onPointerCancel={stopRecording}
            onContextMenu={(e) => e.preventDefault()}
            aria-label={isRecording ? 'Đang ghi âm, thả để lưu' : 'Nhấn giữ để ghi âm'}
            className={`select-none touch-none ${
              isRecording ? 'animate-record-pulse' : ''
            }`}
          >
            <Mic className="w-7 h-7" strokeWidth={1.75} />
          </CircleButton>
          <span
            className={`text-xs font-medium ${
              isRecording ? 'text-[var(--danger)]' : 'text-[var(--text-muted)]'
            }`}
          >
            {isRecording ? 'Đang ghi âm · thả ra để lưu' : 'Nhấn giữ để nói'}
          </span>
        </div>
      </div>

      {/* 5. Ba nút tua/phát tròn rời ở đáy */}
      <div className="py-4 px-6 flex items-center justify-center gap-6 shrink-0">
        <CircleButton
          size="md"
          variant="surface"
          disabled={isRecording}
          onClick={() => onSeekByDirection(-1)}
          aria-label={seekByLineMode ? 'Câu trước' : 'Tua lùi 5 giây'}
        >
          {seekByLineMode ? (
            <SkipBack className="w-5 h-5" strokeWidth={1.75} />
          ) : (
            <SeekBack5sIcon className="w-6 h-6" />
          )}
        </CircleButton>

        <CircleButton
          size="lg"
          variant="accent"
          disabled={isRecording}
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
          className="w-16 h-16 min-w-[64px] min-h-[64px]"
        >
          {isPlaying ? (
            <Pause className="w-6 h-6 fill-current" />
          ) : (
            <Play className="w-6 h-6 fill-current ml-0.5" />
          )}
        </CircleButton>

        <CircleButton
          size="md"
          variant="surface"
          disabled={isRecording}
          onClick={() => onSeekByDirection(1)}
          aria-label={seekByLineMode ? 'Câu tiếp theo' : 'Tua tới 5 giây'}
        >
          {seekByLineMode ? (
            <SkipForward className="w-5 h-5" strokeWidth={1.75} />
          ) : (
            <SeekForward5sIcon className="w-6 h-6" />
          )}
        </CircleButton>
      </div>

      <ConfirmModal
        open={!!takePendingDelete}
        danger
        title="Xóa đoạn ghi âm?"
        message={`Đoạn ghi âm tại mốc ${
          takePendingDelete
            ? formatTimeWithTenths(takePendingDelete.startMs)
            : ''
        } sẽ bị xóa vĩnh viễn.`}
        confirmLabel="Xóa đoạn ghi"
        onCancel={() => setTakePendingDelete(null)}
        onConfirm={async () => {
          if (takePendingDelete) {
            await onDeleteTake(takePendingDelete.id);
            if (selectedTakeId === takePendingDelete.id) {
              setSelectedTakeId(null);
            }
          }
          setTakePendingDelete(null);
        }}
      />
    </div>
  );
};
