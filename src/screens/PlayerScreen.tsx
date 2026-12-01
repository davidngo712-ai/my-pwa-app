import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Info,
  List,
  Loader2,
  Mic,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import {
  AI_LANGUAGES,
  AIProfile,
  AppSettings,
  Folder,
  MediaItem,
  PLAYBACK_SPEEDS,
  Speaker,
  TakeItem,
  TranscriptLine,
  VideoFrameSize,
} from '../types';
import {
  AI_PROVIDER_INFO,
  fetchAvailableModels,
  maskApiKey,
  transcribeMediaWithAI,
} from '../services/aiTranscribe';
import { convertVideoToAudio } from '../services/ffmpegService';
import {
  deleteLine,
  deleteMedia,
  deleteTake,
  getLinesByMediaId,
  getTakesByMediaId,
  loadBlob,
  mediaBlobKey,
  replaceLinesForMedia,
  saveBlob,
  saveMedia,
  saveTake,
  thumbBlobKey,
  updateTakeMetadata,
} from '../services/storage';
import { formatTimeWithTenths, generateId } from '../utils/vietnamese';
import { AudioArtwork } from '../components/AudioArtwork';
import { ConfirmModal } from '../components/ConfirmModal';
import { LineEditModal } from '../components/LineEditModal';
import { MediaInfoModal } from '../components/MediaInfoModal';
import { PracticeModeView } from '../components/PracticeModeView';
import { QuickTextTranscriptModal } from '../components/QuickTextTranscriptModal';
import { SeekBack5sIcon, SeekForward5sIcon } from '../components/SeekIcons';
import {
  BackButton,
  BottomSheet,
  CenterDialog,
  CircleButton,
  OptionPickerSheet,
  PillButton,
  PillChip,
  PillRow,
  SurfaceCard,
} from '../components/ui';

interface PlayerScreenProps {
  media: MediaItem;
  initialSeekMs?: number;
  settings: AppSettings;
  folders: Folder[];
  speakers: Speaker[];
  onUpdateSettings: (partial: Partial<Omit<AppSettings, 'id'>>) => Promise<void>;
  onSaveFolder: (f: Folder) => Promise<void>;
  onDeleteFolder: (id: string) => Promise<void>;
  onSaveSpeaker: (s: Speaker) => Promise<void>;
  onDeleteSpeaker: (id: string) => Promise<void>;
  onMediaUpdated: (updated: MediaItem) => void;
  onMediaDeleted: (mediaId: string) => void;
  onLinesChanged: () => void;
  onGoToSettings: () => void;
  onBack: () => void;
}

const FRAME_HEIGHT_CLASS: Record<VideoFrameSize, string> = {
  small: 'h-[170px]',
  medium: 'h-[235px]',
  large: 'h-[320px]',
};

const SPEED_OPTIONS = PLAYBACK_SPEEDS.map((spd) => ({
  value: String(spd),
  label: `${spd}x`,
  subtitle: spd === 1 ? 'Tốc độ chuẩn' : undefined,
}));

function findLineIndexAtTime(lines: TranscriptLine[], ms: number): number {
  for (let i = 0; i < lines.length; i++) {
    if (ms >= lines[i].startMs && ms < lines[i].endMs) {
      return i;
    }
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    if (ms >= lines[i].startMs && ms <= lines[i].endMs) {
      return i;
    }
  }
  return -1;
}

export const PlayerScreen: React.FC<PlayerScreenProps> = ({
  media,
  initialSeekMs,
  settings,
  folders,
  speakers,
  onUpdateSettings,
  onSaveFolder,
  onDeleteFolder,
  onSaveSpeaker,
  onDeleteSpeaker,
  onMediaUpdated,
  onMediaDeleted,
  onLinesChanged,
  onGoToSettings,
  onBack,
}) => {
  const [mediaBlob, setMediaBlob] = useState<Blob | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string>('');
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [takes, setTakes] = useState<TakeItem[]>([]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [durationMs, setDurationMs] = useState(media.durationMs);
  const [playbackRate, setPlaybackRate] = useState(1);

  const [editMode, setEditMode] = useState(false);
  const [fullTranscriptMode, setFullTranscriptMode] = useState(false);
  const [seekByLineMode, setSeekByLineMode] = useState(false);
  const [practiceMode, setPracticeMode] = useState(false);

  // Modals
  const [editingLine, setEditingLine] = useState<{
    open: boolean;
    line: TranscriptLine | null;
    initStartMs: number;
  }>({ open: false, line: null, initStartMs: 0 });
  const [showQuickText, setShowQuickText] = useState(false);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [showSpeedSheet, setShowSpeedSheet] = useState(false);

  // B3 Undo banner sau khi tự cắt / xóa câu chồng thời gian
  const [undoBanner, setUndoBanner] = useState<{
    message: string;
    previousLines: TranscriptLine[];
  } | null>(null);

  // Long press 3s frame size editor
  const [holdProgress, setHoldProgress] = useState(0);
  const [showFrameSizeBar, setShowFrameSizeBar] = useState(false);
  const holdTimerRef = useRef<number | null>(null);
  const holdStartAtRef = useRef<number>(0);

  // AI Transcription state (D5)
  const [aiLoadingMsg, setAiLoadingMsg] = useState<string | null>(null);
  const [aiErrorMsg, setAiErrorMsg] = useState<string | null>(null);
  const [showNeedAIConfig, setShowNeedAIConfig] = useState(false);
  const [showAIExtractSheet, setShowAIExtractSheet] = useState(false);
  const [extractProfileId, setExtractProfileId] = useState<string>('');
  const [extractModel, setExtractModel] = useState<string>('');
  const [extractModels, setExtractModels] = useState<string[]>([]);
  const [loadingExtractModels, setLoadingExtractModels] = useState(false);
  const [extractModelsError, setExtractModelsError] = useState<string | null>(
    null
  );
  const [showProfilePicker, setShowProfilePicker] = useState(false);
  const [showModelPicker, setShowModelPicker] = useState(false);
  const aiAbortRef = useRef<AbortController | null>(null);

  // Preview segment in LineEditModal
  const [previewEndMs, setPreviewEndMs] = useState<number | null>(null);

  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const latestTimeMsRef = useRef<number>(0);
  const seekAutoPlayTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const lineRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const appliedInitialSeekRef = useRef(false);

  useEffect(() => {
    let url = '';
    let cancelled = false;
    (async () => {
      const [blob, loadedLines, loadedTakes] = await Promise.all([
        loadBlob(mediaBlobKey(media.id)),
        getLinesByMediaId(media.id),
        getTakesByMediaId(media.id),
      ]);
      if (cancelled) return;
      if (blob) {
        url = URL.createObjectURL(blob);
        setMediaBlob(blob);
        setMediaUrl(url);
      }
      setLines(loadedLines);
      setTakes(loadedTakes);
      if (loadedLines.length === 0) {
        setSeekByLineMode(false);
      }
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [media.id, media.type, media.sizeBytes]);

  useEffect(() => {
    return () => {
      if (seekAutoPlayTimerRef.current) {
        window.clearTimeout(seekAutoPlayTimerRef.current);
      }
      if (undoTimerRef.current) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (
      initialSeekMs !== undefined &&
      !appliedInitialSeekRef.current &&
      mediaUrl &&
      mediaRef.current
    ) {
      const el = mediaRef.current;
      const applySeek = () => {
        if (appliedInitialSeekRef.current) return;
        appliedInitialSeekRef.current = true;
        el.currentTime = initialSeekMs / 1000;
        latestTimeMsRef.current = initialSeekMs;
        setCurrentTimeMs(initialSeekMs);
        setFullTranscriptMode(true);
      };
      if (el.readyState >= 1) {
        applySeek();
      } else {
        el.addEventListener('loadedmetadata', applySeek, { once: true });
      }
    }
  }, [initialSeekMs, mediaUrl]);

  useEffect(() => {
    const el = mediaRef.current as
      | (HTMLVideoElement & {
          preservesPitch?: boolean;
          mozPreservesPitch?: boolean;
          webkitPreservesPitch?: boolean;
        })
      | null;
    if (!el) return;
    el.playbackRate = playbackRate;
    el.preservesPitch = true;
    el.mozPreservesPitch = true;
    el.webkitPreservesPitch = true;
  }, [playbackRate, mediaUrl, practiceMode]);

  useEffect(() => {
    if (!practiceMode && mediaRef.current && currentTimeMs > 0) {
      const el = mediaRef.current;
      const syncBack = () => {
        if (Math.abs(el.currentTime * 1000 - currentTimeMs) > 250) {
          el.currentTime = currentTimeMs / 1000;
        }
      };
      if (el.readyState >= 1) syncBack();
      else el.addEventListener('loadedmetadata', syncBack, { once: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practiceMode]);

  useEffect(() => {
    let rafId: number | null = null;
    const tick = () => {
      const el = mediaRef.current;
      if (el) {
        const ms = Math.round(el.currentTime * 1000);
        latestTimeMsRef.current = ms;
        setCurrentTimeMs(ms);
        if (previewEndMs !== null && ms >= previewEndMs) {
          el.pause();
          setPreviewEndMs(null);
        }
      }
      if (isPlaying) {
        rafId = requestAnimationFrame(tick);
      }
    };
    if (isPlaying) {
      rafId = requestAnimationFrame(tick);
    }
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [isPlaying, previewEndMs]);

  const activeLineIndex = useMemo(
    () => findLineIndexAtTime(lines, currentTimeMs),
    [lines, currentTimeMs]
  );
  const activeLine = activeLineIndex !== -1 ? lines[activeLineIndex] : undefined;

  useEffect(() => {
    if (!fullTranscriptMode || !activeLine) return;
    const node = lineRefs.current.get(activeLine.id);
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLine?.id, fullTranscriptMode]);

  const clearSeekAutoPlayTimer = useCallback(() => {
    if (seekAutoPlayTimerRef.current !== null) {
      window.clearTimeout(seekAutoPlayTimerRef.current);
      seekAutoPlayTimerRef.current = null;
    }
  }, []);

  const seekTo = useCallback(
    (ms: number) => {
      const clamped = Math.max(0, Math.min(durationMs || ms, ms));
      latestTimeMsRef.current = clamped;
      if (mediaRef.current) {
        mediaRef.current.currentTime = clamped / 1000;
      }
      setCurrentTimeMs(clamped);
    },
    [durationMs]
  );

  const togglePlay = useCallback(() => {
    clearSeekAutoPlayTimer();
    const el = mediaRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [clearSeekAutoPlayTimer]);

  const seekByDirection = useCallback(
    (dir: -1 | 1) => {
      const isLineMode = seekByLineMode && lines.length > 0;
      const baseMs = latestTimeMsRef.current;

      let targetMs = baseMs;
      if (!isLineMode) {
        targetMs = baseMs + dir * 5000;
      } else {
        const curIdx = findLineIndexAtTime(lines, baseMs);

        if (dir === 1) {
          if (curIdx !== -1) {
            targetMs =
              curIdx + 1 < lines.length
                ? lines[curIdx + 1].startMs
                : durationMs;
          } else {
            const nextLine = lines.find((l) => l.startMs > baseMs);
            targetMs = nextLine ? nextLine.startMs : durationMs;
          }
        } else {
          // Tua lùi theo câu (A2):
          // - Trong một câu: về đầu câu trước đó (câu 1 -> về đầu câu 1).
          // - Trong khoảng trống giữa hai câu: về đầu câu gần nhất phía trước.
          if (curIdx !== -1) {
            const prevIdx = Math.max(0, curIdx - 1);
            targetMs = lines[prevIdx].startMs;
          } else {
            let nearestPrevIdx = -1;
            for (let i = lines.length - 1; i >= 0; i--) {
              if (lines[i].startMs <= baseMs) {
                nearestPrevIdx = i;
                break;
              }
            }
            targetMs =
              nearestPrevIdx !== -1 ? lines[nearestPrevIdx].startMs : 0;
          }
        }
      }

      // 1. Nhảy đến vị trí mới ngay lập tức để thấy khung hình và thời gian mới
      clearSeekAutoPlayTimer();
      seekTo(targetMs);

      // 2. Sau đó dừng video và đặt bộ đếm 0.3 giây (đặt lại mỗi lần nhấn)
      const el = mediaRef.current;
      if (el && !el.paused) {
        el.pause();
      }

      // 3. Hết 0.3 giây, tự phát
      seekAutoPlayTimerRef.current = window.setTimeout(() => {
        seekAutoPlayTimerRef.current = null;
        mediaRef.current?.play().catch(() => {});
      }, 300);
    },
    [seekByLineMode, lines, durationMs, seekTo, clearSeekAutoPlayTimer]
  );

  const startLongPress = () => {
    cancelLongPress();
    holdStartAtRef.current = performance.now();
    holdTimerRef.current = window.setInterval(() => {
      const elapsed = performance.now() - holdStartAtRef.current;
      if (elapsed >= 400) {
        setHoldProgress(Math.min(1, (elapsed - 400) / 2600));
      }
      if (elapsed >= 3000) {
        cancelLongPress();
        setShowFrameSizeBar(true);
      }
    }, 50);
  };

  const cancelLongPress = () => {
    if (holdTimerRef.current) {
      clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHoldProgress(0);
  };

  const refreshLines = async () => {
    const updated = await getLinesByMediaId(media.id);
    setLines(updated);
    onLinesChanged();
  };

  const showUndoToast = (message: string, previousLines: TranscriptLine[]) => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setUndoBanner({ message, previousLines });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoBanner(null);
      undoTimerRef.current = null;
    }, 10000);
  };

  const handleUndoOverlap = async () => {
    if (!undoBanner) return;
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const prev = undoBanner.previousLines;
    setUndoBanner(null);
    await replaceLinesForMedia(media.id, prev);
    await refreshLines();
  };

  // D5: Tải danh sách model cho cấu hình đang chọn trong màn hình xem video
  const loadExtractModels = async (profile: AIProfile, forceFetch = false) => {
    setExtractModelsError(null);
    if (
      !forceFetch &&
      profile.availableModels &&
      profile.availableModels.length > 0
    ) {
      setExtractModels(profile.availableModels);
      return;
    }

    setLoadingExtractModels(true);
    try {
      const list = await fetchAvailableModels(profile.provider, profile.apiKey);
      setExtractModels(list);
      setExtractModel((prev) => (list.includes(prev) ? prev : list[0] || ''));
      // Lưu cache danh sách model vào cấu hình
      const updatedProfiles = settings.aiProfiles.map((p) =>
        p.id === profile.id ? { ...p, availableModels: list } : p
      );
      await onUpdateSettings({ aiProfiles: updatedProfiles });
    } catch (err) {
      setExtractModels(
        profile.selectedModel ? [profile.selectedModel] : []
      );
      setExtractModelsError(
        err instanceof Error ? err.message : 'Không thể tải danh sách model.'
      );
    } finally {
      setLoadingExtractModels(false);
    }
  };

  const handleClickAIExtract = () => {
    if (settings.aiProfiles.length === 0) {
      setShowNeedAIConfig(true);
      return;
    }

    const preferredProfile =
      settings.aiProfiles.find((p) => p.id === settings.lastUsedAIProfileId) ||
      settings.aiProfiles.find((p) => p.id === settings.defaultAIProfileId) ||
      settings.aiProfiles[0];

    const preferredModel =
      preferredProfile.id === settings.lastUsedAIProfileId &&
      settings.lastUsedAIModel
        ? settings.lastUsedAIModel
        : preferredProfile.selectedModel;

    setExtractProfileId(preferredProfile.id);
    setExtractModel(preferredModel);
    setExtractModels(
      preferredProfile.availableModels ||
        (preferredModel ? [preferredModel] : [])
    );
    setExtractModelsError(null);
    setShowAIExtractSheet(true);
    if (
      !preferredProfile.availableModels ||
      preferredProfile.availableModels.length === 0
    ) {
      loadExtractModels(preferredProfile, true);
    }
  };

  const selectedExtractProfile = useMemo(
    () =>
      settings.aiProfiles.find((p) => p.id === extractProfileId) ||
      settings.aiProfiles[0] ||
      null,
    [settings.aiProfiles, extractProfileId]
  );

  const runAITranscription = async (
    profile: AIProfile,
    model: string
  ) => {
    if (!mediaBlob) return;
    setShowAIExtractSheet(false);
    setAiErrorMsg(null);

    // Nhớ lựa chọn cấu hình & model gần nhất cho lần sau
    await onUpdateSettings({
      lastUsedAIProfileId: profile.id,
      lastUsedAIModel: model,
    });

    const controller = new AbortController();
    aiAbortRef.current = controller;
    setAiLoadingMsg('Đang chuẩn bị âm thanh...');

    try {
      const generated = await transcribeMediaWithAI({
        mediaId: media.id,
        mediaBlob,
        durationMs,
        profile,
        model,
        language: settings.aiLanguage,
        onStatus: setAiLoadingMsg,
        signal: controller.signal,
      });
      await replaceLinesForMedia(media.id, generated);
      await refreshLines();
      setAiLoadingMsg(null);
    } catch (err) {
      setAiLoadingMsg(null);
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setAiErrorMsg(
        err instanceof Error ? err.message : 'Lỗi trích xuất transcript bằng AI.'
      );
    } finally {
      aiAbortRef.current = null;
    }
  };

  const handleConvertToAudio = async () => {
    if (!mediaBlob) return;
    const res = await convertVideoToAudio({
      blob: mediaBlob,
      durationMs,
    });
    await saveBlob(mediaBlobKey(media.id), res.blob);
    await saveBlob(thumbBlobKey(media.id), new Blob()).catch(() => {});
    const updated: MediaItem = {
      ...media,
      type: 'audio',
      savedQuality: 'audio',
      sizeBytes: res.blob.size,
      durationMs: res.durationMs,
      hasThumbnail: false,
      fileMimeType: res.mimeType,
      fileExt: res.ext,
    };
    await saveMedia(updated);
    onMediaUpdated(updated);
    setShowInfoModal(false);
  };

  const isLineSeekActive = seekByLineMode && lines.length > 0;

  if (practiceMode) {
    return (
      <PracticeModeView
        media={media}
        mediaUrl={mediaUrl}
        mediaBlob={mediaBlob}
        mediaRef={mediaRef}
        lines={lines}
        takes={takes}
        currentTimeMs={currentTimeMs}
        durationMs={durationMs}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        showHeadphoneTip={!settings.headphoneTipShown}
        seekByLineMode={isLineSeekActive}
        onDismissHeadphoneTip={() =>
          onUpdateSettings({ headphoneTipShown: true })
        }
        onSeekTo={seekTo}
        onSeekByDirection={seekByDirection}
        onTogglePlay={togglePlay}
        onSaveTake={async (take, blob) => {
          await saveTake(take, blob);
          const refreshed = await getTakesByMediaId(media.id);
          setTakes(refreshed);
          onLinesChanged();
        }}
        onUpdateTake={async (updatedTake) => {
          await updateTakeMetadata(updatedTake);
          const refreshed = await getTakesByMediaId(media.id);
          setTakes(refreshed);
          onLinesChanged();
        }}
        onDeleteTake={async (takeId) => {
          await deleteTake(takeId);
          const refreshed = await getTakesByMediaId(media.id);
          setTakes(refreshed);
          onLinesChanged();
        }}
        onExit={() => setPracticeMode(false)}
      />
    );
  }

  const languageLabel =
    AI_LANGUAGES.find((l) => l.code === settings.aiLanguage)?.label ||
    settings.aiLanguage;

  return (
    <div className="fixed inset-0 z-30 bg-[var(--bg)] flex flex-col pt-safe pb-safe">
      {/* Hàng icon tròn trên cùng */}
      <header className="h-16 px-4 flex items-center justify-between gap-2 shrink-0">
        <BackButton onClick={onBack} />

        <div className="flex items-center gap-1.5">
          <CircleButton
            size="sm"
            variant={editMode ? 'accent' : 'surface'}
            onClick={() => setEditMode((v) => !v)}
            aria-label="Chỉnh sửa transcript"
            title="Chỉnh sửa transcript"
          >
            <Pencil className="w-4 h-4" strokeWidth={1.75} />
          </CircleButton>

          <CircleButton
            size="sm"
            variant={fullTranscriptMode ? 'accent' : 'surface'}
            onClick={() => setFullTranscriptMode((v) => !v)}
            aria-label="Chế độ xem toàn bộ transcript"
            title="Xem toàn bộ / Từng câu"
          >
            <List className="w-4 h-4" strokeWidth={1.75} />
          </CircleButton>

          <CircleButton
            size="sm"
            variant={playbackRate !== 1 ? 'accent' : 'surface'}
            onClick={() => setShowSpeedSheet(true)}
            aria-label="Tốc độ phát"
            title="Tốc độ phát"
            className="font-mono-num text-[11px] font-semibold"
          >
            {playbackRate}x
          </CircleButton>

          <CircleButton
            size="sm"
            variant={isLineSeekActive ? 'accent' : 'surface'}
            disabled={lines.length === 0}
            onClick={() => setSeekByLineMode((v) => !v)}
            aria-label="Đổi chế độ tua"
            title={
              lines.length === 0
                ? 'Khóa ở ±5s khi chưa có transcript'
                : 'Đổi chế độ tua ±5s hoặc theo câu'
            }
            className="text-[11px] font-semibold"
          >
            {isLineSeekActive ? 'Câu' : '±5s'}
          </CircleButton>

          <CircleButton
            size="sm"
            variant="surface"
            onClick={() => setPracticeMode(true)}
            aria-label="Chế độ luyện giọng"
            title="Luyện giọng"
          >
            <Mic className="w-4 h-4" strokeWidth={1.75} />
          </CircleButton>

          <CircleButton
            size="sm"
            variant="surface"
            onClick={() => setShowInfoModal(true)}
            aria-label="Thông tin video"
            title="Thông tin video"
          >
            <Info className="w-4 h-4" strokeWidth={1.75} />
          </CircleButton>
        </div>
      </header>

      {/* Khung video bo lớn */}
      <div className="px-4 pt-1 shrink-0">
        <div
          onPointerDown={startLongPress}
          onPointerUp={cancelLongPress}
          onPointerCancel={cancelLongPress}
          onPointerLeave={cancelLongPress}
          onContextMenu={(e) => e.preventDefault()}
          className={`relative w-full max-w-xl mx-auto ${
            FRAME_HEIGHT_CLASS[settings.videoFrameSize]
          } rounded-[var(--radius-card)] overflow-hidden bg-[var(--media-bg)] select-none`}
        >
          {media.type === 'video' ? (
            <video
              ref={mediaRef}
              src={mediaUrl || undefined}
              playsInline
              onLoadedMetadata={(e) =>
                setDurationMs(
                  Math.round((e.currentTarget.duration || 0) * 1000) ||
                    media.durationMs
                )
              }
              onPlay={() => setIsPlaying(true)}
              onPause={() => {
                setIsPlaying(false);
                setPreviewEndMs(null);
              }}
              onEnded={() => {
                setIsPlaying(false);
                setPreviewEndMs(null);
              }}
              onTimeUpdate={(e) => {
                const ms = Math.round(e.currentTarget.currentTime * 1000);
                if (Math.abs(ms - latestTimeMsRef.current) > 5) {
                  latestTimeMsRef.current = ms;
                  setCurrentTimeMs(ms);
                }
              }}
              className="w-full h-full object-contain pointer-events-none"
            />
          ) : (
            <>
              <video
                ref={mediaRef}
                src={mediaUrl || undefined}
                playsInline
                onLoadedMetadata={(e) =>
                  setDurationMs(
                    Math.round((e.currentTarget.duration || 0) * 1000) ||
                      media.durationMs
                  )
                }
                onPlay={() => setIsPlaying(true)}
                onPause={() => {
                  setIsPlaying(false);
                  setPreviewEndMs(null);
                }}
                onEnded={() => {
                  setIsPlaying(false);
                  setPreviewEndMs(null);
                }}
                onTimeUpdate={(e) => {
                  const ms = Math.round(e.currentTarget.currentTime * 1000);
                  if (Math.abs(ms - latestTimeMsRef.current) > 5) {
                    latestTimeMsRef.current = ms;
                    setCurrentTimeMs(ms);
                  }
                }}
                className="hidden"
              />
              <AudioArtwork />
            </>
          )}

          <div className="pointer-events-none absolute bottom-3 right-3 rounded-full bg-[var(--thumb-badge-bg)] backdrop-blur-sm px-3 py-1 font-mono-num text-[11px] font-semibold text-[var(--text)]">
            {formatTimeWithTenths(currentTimeMs)} /{' '}
            {formatTimeWithTenths(durationMs)}
          </div>

          {holdProgress > 0 && (
            <div className="pointer-events-none absolute inset-0 bg-[var(--scrim)] flex flex-col items-center justify-center">
              <div className="w-36 h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--accent)]"
                  style={{ width: `${Math.round(holdProgress * 100)}%` }}
                />
              </div>
              <span className="mt-2.5 text-xs font-medium text-[var(--text)]">
                Giữ để chỉnh cỡ khung...
              </span>
            </div>
          )}

          {showFrameSizeBar && (
            <div
              className="absolute inset-0 bg-[var(--scrim)] backdrop-blur-sm flex flex-col items-center justify-center p-4 gap-3.5"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <span className="font-display font-light text-lg text-[var(--text)]">
                Chọn cỡ khung hình
              </span>
              <div className="flex items-center gap-2">
                {(
                  [
                    { id: 'small', label: 'Nhỏ' },
                    { id: 'medium', label: 'Vừa' },
                    { id: 'large', label: 'Lớn' },
                  ] as const
                ).map((opt) => (
                  <PillChip
                    key={opt.id}
                    active={settings.videoFrameSize === opt.id}
                    onClick={() => onUpdateSettings({ videoFrameSize: opt.id })}
                  >
                    {opt.label}
                  </PillChip>
                ))}
              </div>
              <PillButton
                variant="primary"
                onClick={() => setShowFrameSizeBar(false)}
              >
                Xong
              </PillButton>
            </div>
          )}
        </div>
      </div>

      {/* Ba chip chỉnh sửa: CHỈ hiện khi bật chế độ chỉnh sửa */}
      {editMode && (
        <div className="px-4 pt-3 pb-1 flex items-center justify-center gap-2 shrink-0 max-w-xl mx-auto w-full">
          <PillChip
            className="flex-1"
            onClick={() =>
              setEditingLine({
                open: true,
                line: null,
                initStartMs: currentTimeMs,
              })
            }
          >
            <Plus className="w-4 h-4" strokeWidth={1.75} />
            Thêm dòng
          </PillChip>

          <PillChip className="flex-1" onClick={() => setShowQuickText(true)}>
            <Type className="w-4 h-4" strokeWidth={1.75} />
            Văn bản
          </PillChip>

          <PillChip className="flex-1" onClick={handleClickAIExtract}>
            <Sparkles className="w-4 h-4" strokeWidth={1.75} />
            Trích xuất AI
          </PillChip>
        </div>
      )}

      {/* Vùng transcript */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-3 pb-28 max-w-xl mx-auto w-full">
        {aiErrorMsg && (
          <SurfaceCard className="mb-3 !py-3 !px-4 text-xs text-[var(--danger)] flex items-center justify-between gap-3">
            <span className="leading-relaxed">{aiErrorMsg}</span>
            <PillChip
              onClick={() => setAiErrorMsg(null)}
              className="bg-[var(--surface-2)] shrink-0"
            >
              Đóng
            </PillChip>
          </SurfaceCard>
        )}

        {lines.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <p className="font-display font-light text-xl text-[var(--text-muted)]">
              Chưa có transcript
            </p>
            <p className="mt-1.5 text-xs text-[var(--text-muted)]/80 max-w-xs leading-relaxed">
              {editMode
                ? 'Chọn "Thêm dòng", "Văn bản" hoặc "Trích xuất AI" ở trên để tạo lời thoại.'
                : 'Bấm biểu tượng cây bút ở góc trên để thêm hoặc sửa transcript.'}
            </p>
          </div>
        ) : fullTranscriptMode ? (
          <div className="space-y-2.5 pb-4">
            {lines.map((line) => {
              const isActive = activeLine?.id === line.id;
              return (
                <div
                  key={line.id}
                  ref={(el) => {
                    if (el) lineRefs.current.set(line.id, el);
                    else lineRefs.current.delete(line.id);
                  }}
                  className={`rounded-[28px] px-5 py-3.5 flex items-center gap-3 transition-colors duration-200 ${
                    isActive
                      ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                      : 'bg-[var(--surface)] text-[var(--text-muted)]'
                  }`}
                >
                  {editMode && (
                    <span
                      className={`font-mono-num text-[11px] font-semibold shrink-0 ${
                        isActive
                          ? 'text-[var(--on-accent-muted)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {formatTimeWithTenths(line.startMs)}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      clearSeekAutoPlayTimer();
                      seekTo(line.startMs);
                      if (mediaRef.current?.paused) {
                        mediaRef.current.play().catch(() => {});
                      }
                    }}
                    className={`flex-1 min-h-[36px] text-left text-sm leading-relaxed ${
                      isActive
                        ? 'text-[var(--on-accent)] font-semibold'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {line.text}
                  </button>

                  {editMode && (
                    <CircleButton
                      size="sm"
                      variant={isActive ? 'surface' : 'surface2'}
                      onClick={() =>
                        setEditingLine({
                          open: true,
                          line,
                          initStartMs: line.startMs,
                        })
                      }
                      aria-label="Sửa câu"
                    >
                      <Pencil className="w-4 h-4" strokeWidth={1.75} />
                    </CircleButton>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="h-full flex items-center justify-center px-2">
            {activeLine ? (
              <div className="w-full rounded-[32px] bg-[var(--accent)] text-[var(--on-accent)] px-6 py-5 flex items-center gap-3">
                {editMode && (
                  <span className="font-mono-num text-xs font-semibold text-[var(--on-accent-muted)] shrink-0">
                    {formatTimeWithTenths(activeLine.startMs)}
                  </span>
                )}
                <p className="flex-1 text-center text-base font-semibold leading-relaxed">
                  {activeLine.text}
                </p>
                {editMode && (
                  <CircleButton
                    size="sm"
                    variant="surface"
                    onClick={() =>
                      setEditingLine({
                        open: true,
                        line: activeLine,
                        initStartMs: activeLine.startMs,
                      })
                    }
                    aria-label="Sửa câu đang nói"
                  >
                    <Pencil className="w-4 h-4" strokeWidth={1.75} />
                  </CircleButton>
                )}
              </div>
            ) : (
              <span className="rounded-full bg-[var(--surface)] px-5 py-2.5 text-sm text-[var(--text-muted)]">
                ...
              </span>
            )}
          </div>
        )}
      </div>

      {/* Thông báo ngắn kèm nút Hoàn tác sau khi tự cắt / xóa câu chồng thời gian (B3) */}
      {undoBanner && (
        <div className="fixed bottom-24 left-4 right-4 z-30 max-w-md mx-auto animate-dialog-in">
          <div className="rounded-full bg-[var(--surface-2)] border border-[var(--surface-3)] px-4 py-2 flex items-center justify-between gap-2.5 shadow-lg">
            <span className="text-xs text-[var(--text)] truncate pl-1">
              {undoBanner.message}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleUndoOverlap}
                className="min-h-[34px] px-3.5 rounded-full bg-[var(--accent)] text-[var(--on-accent)] text-xs font-semibold flex items-center gap-1 interactive-press"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={2} />
                Hoàn tác
              </button>
              <button
                type="button"
                onClick={() => setUndoBanner(null)}
                aria-label="Đóng thông báo"
                className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ba nút tua/phát tròn rời ở đáy với gradient mờ dần phía sau */}
      <div className="pointer-events-none fixed bottom-0 left-0 right-0 z-20">
        <div className="bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/85 to-transparent pt-8 pb-5 pb-safe px-6">
          <div className="pointer-events-auto flex items-center justify-center gap-6">
            <CircleButton
              size="md"
              variant="surface"
              onClick={() => seekByDirection(-1)}
              aria-label={isLineSeekActive ? 'Câu trước' : 'Tua lùi 5 giây'}
            >
              {isLineSeekActive ? (
                <SkipBack className="w-5 h-5" strokeWidth={1.75} />
              ) : (
                <SeekBack5sIcon className="w-6 h-6" />
              )}
            </CircleButton>

            <CircleButton
              size="lg"
              variant="accent"
              onClick={togglePlay}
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
              onClick={() => seekByDirection(1)}
              aria-label={isLineSeekActive ? 'Câu tiếp theo' : 'Tua tới 5 giây'}
            >
              {isLineSeekActive ? (
                <SkipForward className="w-5 h-5" strokeWidth={1.75} />
              ) : (
                <SeekForward5sIcon className="w-6 h-6" />
              )}
            </CircleButton>
          </div>
        </div>
      </div>

      {/* Sheet chọn cấu hình & model khi trích xuất AI (D5) */}
      <BottomSheet
        open={showAIExtractSheet}
        onClose={() => setShowAIExtractSheet(false)}
        title="Trích xuất transcript AI"
        footer={
          <div className="flex items-center gap-3">
            <PillButton
              variant="secondary"
              className="flex-1"
              onClick={() => setShowAIExtractSheet(false)}
            >
              Hủy
            </PillButton>
            <PillButton
              variant="primary"
              className="flex-1"
              disabled={!selectedExtractProfile || !extractModel.trim() || loadingExtractModels}
              onClick={() => {
                if (selectedExtractProfile && extractModel.trim()) {
                  runAITranscription(selectedExtractProfile, extractModel.trim());
                }
              }}
            >
              <Sparkles className="w-4 h-4" strokeWidth={1.75} />
              {lines.length > 0 ? 'Thay thế & trích xuất' : 'Bắt đầu trích xuất'}
            </PillButton>
          </div>
        }
      >
        <div className="space-y-4 pb-1">
          {selectedExtractProfile && (
            <>
              <div>
                <label className="block text-xs font-medium text-[var(--text-muted)] mb-1.5 px-1">
                  Cấu hình sử dụng
                </label>
                <PillRow
                  title={selectedExtractProfile.name}
                  subtitle={`${
                    AI_PROVIDER_INFO[selectedExtractProfile.provider].label
                  } · ${maskApiKey(selectedExtractProfile.apiKey)}`}
                  surface="surface2"
                  onClick={() => setShowProfilePicker(true)}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between px-1">
                  <label className="text-xs font-medium text-[var(--text-muted)]">
                    Model chép lời
                  </label>
                  <button
                    type="button"
                    disabled={loadingExtractModels}
                    onClick={() =>
                      loadExtractModels(selectedExtractProfile, true)
                    }
                    className="text-xs font-medium text-[var(--text)] flex items-center gap-1 hover:opacity-80 disabled:opacity-40"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        loadingExtractModels ? 'animate-spin' : ''
                      }`}
                    />
                    Cập nhật model
                  </button>
                </div>

                <PillRow
                  title={
                    loadingExtractModels
                      ? 'Đang tải danh sách model...'
                      : extractModel || 'Chọn model'
                  }
                  subtitle={
                    extractModels.length > 0
                      ? `${extractModels.length} model khả dụng`
                      : undefined
                  }
                  surface="surface2"
                  onClick={
                    extractModels.length > 0 && !loadingExtractModels
                      ? () => setShowModelPicker(true)
                      : undefined
                  }
                />

                {extractModelsError && (
                  <p className="text-xs text-[var(--danger)] px-1 leading-relaxed">
                    {extractModelsError}
                  </p>
                )}
              </div>
            </>
          )}

          <p className="text-xs text-[var(--text-muted)] px-1 leading-relaxed">
            Ngôn ngữ giọng nói: <strong className="text-[var(--text)]">{languageLabel}</strong> (thay đổi trong Cài đặt).
          </p>

          {lines.length > 0 && (
            <div className="rounded-[var(--radius-media)] bg-[var(--surface-2)] p-3.5 text-xs text-[var(--danger)] leading-relaxed">
              Video này đã có transcript ({lines.length} câu). Trích xuất AI sẽ
              thay thế toàn bộ các câu hiện có.
            </div>
          )}
        </div>
      </BottomSheet>

      <OptionPickerSheet
        open={showProfilePicker}
        title="Chọn cấu hình AI"
        options={settings.aiProfiles.map((p) => ({
          value: p.id,
          label: p.name,
          subtitle: `${AI_PROVIDER_INFO[p.provider].label} · ${
            p.selectedModel || maskApiKey(p.apiKey)
          }`,
        }))}
        selectedValue={extractProfileId}
        onSelect={(profileId) => {
          const chosen = settings.aiProfiles.find((p) => p.id === profileId);
          if (!chosen) return;
          setExtractProfileId(chosen.id);
          setExtractModel(chosen.selectedModel);
          setExtractModels(
            chosen.availableModels ||
              (chosen.selectedModel ? [chosen.selectedModel] : [])
          );
          setExtractModelsError(null);
          if (!chosen.availableModels || chosen.availableModels.length === 0) {
            loadExtractModels(chosen, true);
          }
        }}
        onClose={() => setShowProfilePicker(false)}
      />

      <OptionPickerSheet
        open={showModelPicker}
        title="Chọn model chép lời"
        options={extractModels.map((m) => ({ value: m, label: m }))}
        selectedValue={extractModel}
        onSelect={(val) => setExtractModel(val)}
        onClose={() => setShowModelPicker(false)}
      />

      {/* Modal đang xử lý trích xuất AI */}
      <CenterDialog open={Boolean(aiLoadingMsg)} zIndexClass="z-[100]">
        <div className="text-center">
          <Loader2 className="w-9 h-9 text-[var(--accent)] animate-spin mx-auto mb-3" />
          <h3 className="font-display font-light text-xl text-[var(--text)]">
            Đang trích xuất AI
          </h3>
          <p className="mt-1.5 text-xs text-[var(--text-muted)]">
            {aiLoadingMsg}
          </p>
          <div className="mt-6">
            <PillButton
              variant="secondary"
              fullWidth
              onClick={() => aiAbortRef.current?.abort()}
            >
              Hủy
            </PillButton>
          </div>
        </div>
      </CenterDialog>

      <OptionPickerSheet
        open={showSpeedSheet}
        title="Tốc độ phát"
        options={SPEED_OPTIONS}
        selectedValue={String(playbackRate)}
        onSelect={(val) => setPlaybackRate(parseFloat(val))}
        onClose={() => setShowSpeedSheet(false)}
      />

      <LineEditModal
        open={editingLine.open}
        line={editingLine.line}
        initialStartMs={editingLine.initStartMs}
        maxDurationMs={durationMs}
        otherLines={lines}
        currentTimeMs={currentTimeMs}
        isPreviewing={previewEndMs !== null}
        onPreviewSegment={(sMs, eMs) => {
          clearSeekAutoPlayTimer();
          seekTo(sMs);
          setPreviewEndMs(eMs);
          mediaRef.current?.play().catch(() => setPreviewEndMs(null));
        }}
        onStopPreview={() => {
          setPreviewEndMs(null);
          mediaRef.current?.pause();
        }}
        onSave={async ({ text, startMs, endMs, overlap }) => {
          const previousLines = [...lines];
          const deletedIds = new Set(overlap.deleted.map((d) => d.id));
          const trimmedMap = new Map(
            overlap.trimmed.map((t) => [t.id, t])
          );

          const toSave: TranscriptLine = editingLine.line
            ? { ...editingLine.line, text, startMs, endMs }
            : { id: generateId('line'), mediaId: media.id, text, startMs, endMs };

          const nextLines: TranscriptLine[] = [];
          for (const existing of lines) {
            if (editingLine.line && existing.id === editingLine.line.id) {
              continue;
            }
            if (deletedIds.has(existing.id)) {
              continue;
            }
            const trimmed = trimmedMap.get(existing.id);
            if (trimmed) {
              nextLines.push({
                ...existing,
                startMs: trimmed.newStartMs,
                endMs: trimmed.newEndMs,
              });
            } else {
              nextLines.push(existing);
            }
          }
          nextLines.push(toSave);
          nextLines.sort((a, b) => a.startMs - b.startMs);

          await replaceLinesForMedia(media.id, nextLines);
          await refreshLines();
          setEditingLine({ open: false, line: null, initStartMs: 0 });

          if (overlap.summaryMessage) {
            showUndoToast(overlap.summaryMessage, previousLines);
          }
        }}
        onDelete={
          editingLine.line
            ? async () => {
                await deleteLine(editingLine.line!.id);
                await refreshLines();
                setEditingLine({ open: false, line: null, initStartMs: 0 });
              }
            : undefined
        }
        onClose={() =>
          setEditingLine({ open: false, line: null, initStartMs: 0 })
        }
      />

      <QuickTextTranscriptModal
        open={showQuickText}
        mediaId={media.id}
        existingLines={lines}
        durationMs={durationMs}
        currentTimeMs={currentTimeMs}
        isPlaying={isPlaying}
        onTogglePlay={togglePlay}
        onSeekBy={(delta) => seekTo(latestTimeMsRef.current + delta)}
        onApply={async (newLines) => {
          const previousLines = [...lines];
          await replaceLinesForMedia(media.id, newLines);
          await refreshLines();
          if (newLines.length === 0 && previousLines.length > 0) {
            showUndoToast(
              `Đã xóa toàn bộ ${previousLines.length} câu transcript`,
              previousLines
            );
          }
        }}
        onClose={() => setShowQuickText(false)}
      />

      <MediaInfoModal
        open={showInfoModal}
        media={media}
        folders={folders}
        speakers={speakers}
        takes={takes}
        onSaveFolder={onSaveFolder}
        onDeleteFolder={onDeleteFolder}
        onSaveSpeaker={onSaveSpeaker}
        onDeleteSpeaker={onDeleteSpeaker}
        onUpdateMedia={async (updated) => {
          await saveMedia(updated);
          onMediaUpdated(updated);
        }}
        onConvertToAudio={handleConvertToAudio}
        onDeleteMedia={async () => {
          await deleteMedia(media.id);
          onMediaDeleted(media.id);
        }}
        onClose={() => setShowInfoModal(false)}
      />

      <ConfirmModal
        open={showNeedAIConfig}
        title="Chưa cấu hình AI chép lời"
        message="Bạn cần thêm ít nhất một cấu hình Groq hoặc Gemini trong Cài đặt trước khi sử dụng tính năng trích xuất AI."
        confirmLabel="Đi tới Cài đặt"
        onCancel={() => setShowNeedAIConfig(false)}
        onConfirm={() => {
          setShowNeedAIConfig(false);
          onGoToSettings();
        }}
      />
    </div>
  );
};
