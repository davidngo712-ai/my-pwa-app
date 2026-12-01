import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  FileAudio,
  FileVideo,
  FolderOpen,
  Play,
  RefreshCw,
  Square,
} from 'lucide-react';
import {
  AppSettings,
  Folder,
  MediaItem,
  QUALITY_LABELS,
  QualityOption,
  Speaker,
  UNCATEGORIZED_FOLDER_ID,
} from '../types';
import {
  generateVideoThumbnail,
  processMediaUpload,
} from '../services/ffmpegService';
import {
  hasEnoughStorageSpace,
  mediaBlobKey,
  saveBlob,
  saveMedia,
  thumbBlobKey,
} from '../services/storage';
import {
  formatBytes,
  formatSpeakersSummary,
  formatTimeWithTenths,
  generateId,
  roundMsToTenths,
} from '../utils/vietnamese';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  FolderPickerModal,
  SpeakerPickerModal,
} from '../components/FolderSpeakerModal';
import { TimeWheelPickerModal } from '../components/TimeWheelPickerModal';
import {
  CenterDialog,
  OptionPickerSheet,
  PageHeader,
  PillButton,
  PillChip,
  PillInput,
  PillRow,
  PillSwitch,
  PillTextarea,
  SurfaceCard,
} from '../components/ui';

interface UploadScreenProps {
  settings: AppSettings;
  folders: Folder[];
  speakers: Speaker[];
  initialSharedFile?: { file: File; title: string } | null;
  onConsumeSharedFile?: () => void;
  onSaveFolder: (f: Folder) => Promise<void>;
  onDeleteFolder: (id: string) => Promise<void>;
  onSaveSpeaker: (s: Speaker) => Promise<void>;
  onDeleteSpeaker: (id: string) => Promise<void>;
  onComplete: (savedMedia: MediaItem, noticeMsg?: string) => void;
  onCancel: () => void;
}

const QUALITY_OPTIONS: { value: QualityOption; label: string }[] = (
  ['360p', '480p', '720p', '1080p', 'original', 'audio'] as QualityOption[]
).map((q) => ({ value: q, label: QUALITY_LABELS[q] }));

const ONE_GB = 1024 * 1024 * 1024;

export const UploadScreen: React.FC<UploadScreenProps> = ({
  settings,
  folders,
  speakers,
  initialSharedFile,
  onConsumeSharedFile,
  onSaveFolder,
  onDeleteFolder,
  onSaveSpeaker,
  onDeleteSpeaker,
  onComplete,
  onCancel,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileHandle, setFileHandle] = useState<FileSystemFileHandle | null>(
    null
  );
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [isAudioFile, setIsAudioFile] = useState(false);
  const [totalDurationMs, setTotalDurationMs] = useState(0);
  const [originalHeight, setOriginalHeight] = useState(0);

  const [startMs, setStartMs] = useState(0);
  const [endMs, setEndMs] = useState(0);
  const [isPreviewingRange, setIsPreviewingRange] = useState(false);
  const [previewCurrentMs, setPreviewCurrentMs] = useState(0);
  const [previewEndLimitMs, setPreviewEndLimitMs] = useState<number | null>(
    null
  );

  const [title, setTitle] = useState('');
  const [folderId, setFolderId] = useState(UNCATEGORIZED_FOLDER_ID);
  const [speakerIds, setSpeakerIds] = useState<string[]>([]);
  const [quality, setQuality] = useState<QualityOption>(settings.defaultQuality);
  const [note, setNote] = useState('');
  const [deleteOriginalAfter, setDeleteOriginalAfter] = useState(false);

  const [pickingTimeField, setPickingTimeField] = useState<
    'start' | 'end' | null
  >(null);
  const [showFolderModal, setShowFolderModal] = useState(false);
  const [showSpeakerModal, setShowSpeakerModal] = useState(false);
  const [showQualitySheet, setShowQualitySheet] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmLargeFile, setConfirmLargeFile] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressStage, setProgressStage] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const previewAudioRef = useRef<HTMLAudioElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const loadSelectedFile = (
    file: File,
    handle: FileSystemFileHandle | null = null,
    suggestedTitle?: string
  ) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(file);
    const isAud =
      file.type.startsWith('audio/') ||
      /\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(file.name);

    setSelectedFile(file);
    setFileHandle(handle);
    setPreviewUrl(url);
    setIsAudioFile(isAud);
    setTotalDurationMs(0);
    setStartMs(0);
    setEndMs(0);
    setOriginalHeight(0);
    setErrorMsg(null);

    const baseName = file.name.replace(/\.[^/.]+$/, '');
    setTitle((suggestedTitle || baseName || 'Video mới').trim());
  };

  useEffect(() => {
    if (initialSharedFile) {
      loadSelectedFile(
        initialSharedFile.file,
        null,
        initialSharedFile.title || undefined
      );
      onConsumeSharedFile?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSharedFile]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleChooseFile = async () => {
    setErrorMsg(null);
    const win = window as unknown as {
      showOpenFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle[]>;
    };
    if (typeof win.showOpenFilePicker === 'function') {
      try {
        const [handle] = await win.showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: 'Video và Âm thanh',
              accept: {
                'video/*': ['.mp4', '.mov', '.webm', '.mkv', '.avi'],
                'audio/*': ['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.opus'],
              },
            },
          ],
        });
        const file = await handle.getFile();
        loadSelectedFile(file, handle);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    fileInputRef.current?.click();
  };

  const handleMetadataLoaded = (
    el: HTMLVideoElement | HTMLAudioElement | null
  ) => {
    if (!el) return;
    const durMs = Math.round((el.duration || 0) * 1000);
    setTotalDurationMs(durMs);
    setStartMs(0);
    setEndMs(durMs);
    if (el instanceof HTMLVideoElement) {
      setOriginalHeight(el.videoHeight || 0);
    }
  };

  const getActivePreviewElement = ():
    | HTMLVideoElement
    | HTMLAudioElement
    | null => {
    return isAudioFile ? previewAudioRef.current : previewVideoRef.current;
  };

  const handleCaptureCurrentTime = (field: 'start' | 'end') => {
    const el = getActivePreviewElement();
    if (!el) return;
    const ms = roundMsToTenths((el.currentTime || 0) * 1000);
    if (field === 'start') {
      setStartMs(Math.min(ms, Math.max(0, endMs - 100)));
    } else {
      setEndMs(Math.max(ms, Math.min(totalDurationMs, startMs + 100)));
    }
  };

  const stopPreviewSegment = () => {
    const el = getActivePreviewElement();
    if (el && !el.paused) {
      el.pause();
    }
    setIsPreviewingRange(false);
    setPreviewEndLimitMs(null);
  };

  const startPreviewSegment = (sMs: number, eMs: number) => {
    const el = getActivePreviewElement();
    if (!el) return;
    el.currentTime = sMs / 1000;
    setPreviewCurrentMs(sMs);
    setPreviewEndLimitMs(eMs);
    setIsPreviewingRange(true);
    el.play().catch(() => {
      setIsPreviewingRange(false);
      setPreviewEndLimitMs(null);
    });
  };

  const handleTogglePreviewRange = () => {
    if (isPreviewingRange) {
      stopPreviewSegment();
    } else {
      startPreviewSegment(startMs, endMs);
    }
  };

  useEffect(() => {
    if (!isPreviewingRange) return;
    let rafId: number | null = null;
    const tick = () => {
      const el = getActivePreviewElement();
      if (el) {
        const ms = Math.round(el.currentTime * 1000);
        setPreviewCurrentMs(ms);
        const limit = previewEndLimitMs ?? endMs;
        if (ms >= limit) {
          el.pause();
          setIsPreviewingRange(false);
          setPreviewEndLimitMs(null);
          return;
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPreviewingRange, previewEndLimitMs, endMs, isAudioFile]);

  const handlePreviewTimeUpdate = () => {
    if (!isPreviewingRange) return;
    const el = getActivePreviewElement();
    if (!el) return;
    const ms = Math.round(el.currentTime * 1000);
    setPreviewCurrentMs(ms);
    const limit = previewEndLimitMs ?? endMs;
    if (ms >= limit) {
      el.pause();
      setIsPreviewingRange(false);
      setPreviewEndLimitMs(null);
    }
  };

  const isDirty =
    Boolean(selectedFile) || title.trim() !== '' || note.trim() !== '';

  const handleBackPress = () => {
    if (isProcessing) return;
    if (isDirty) {
      setConfirmDiscard(true);
    } else {
      onCancel();
    }
  };

  const isInvalidRange =
    totalDurationMs > 0 && (endMs <= startMs || endMs > totalDurationMs);

  const canSubmit =
    Boolean(selectedFile) &&
    Boolean(title.trim()) &&
    totalDurationMs > 0 &&
    !isInvalidRange &&
    !isProcessing;

  const startProcessing = async () => {
    if (!selectedFile) return;
    setErrorMsg(null);

    const spaceCheck = await hasEnoughStorageSpace(selectedFile.size);
    if (!spaceCheck.ok) {
      setErrorMsg(
        `Dung lượng trống trên thiết bị không đủ (còn khoảng ${formatBytes(
          Math.max(0, spaceCheck.availableBytes)
        )}). Hãy giải phóng bộ nhớ hoặc xóa bớt video cũ.`
      );
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsProcessing(true);
    setProgressPct(2);
    setProgressStage('Đang chuẩn bị...');

    try {
      const processed = await processMediaUpload({
        file: selectedFile,
        isAudioFile,
        startMs,
        endMs,
        totalDurationMs,
        originalHeight,
        quality: isAudioFile ? 'original' : quality,
        onProgress: (pct, label) => {
          setProgressPct(pct);
          setProgressStage(label);
        },
        signal: controller.signal,
      });

      const spaceAfter = await hasEnoughStorageSpace(processed.blob.size);
      if (!spaceAfter.ok) {
        throw new Error(
          'Bộ nhớ thiết bị đã đầy, không đủ chỗ để lưu tệp sau khi xử lý.'
        );
      }

      setProgressStage('Đang tạo ảnh xem trước...');
      const mediaId = generateId('med');
      let hasThumb = false;
      if (processed.type === 'video') {
        const thumb = await generateVideoThumbnail(processed.blob, 1);
        if (thumb) {
          await saveBlob(thumbBlobKey(mediaId), thumb);
          hasThumb = true;
        }
      }

      setProgressStage('Đang lưu vào thư viện...');
      await saveBlob(mediaBlobKey(mediaId), processed.blob);

      const newMedia: MediaItem = {
        id: mediaId,
        type: processed.type,
        title: title.trim(),
        folderId,
        speakerIds,
        note: note.trim(),
        durationMs: processed.durationMs,
        sizeBytes: processed.blob.size,
        savedQuality: isAudioFile ? 'original' : quality,
        createdAt: Date.now(),
        hasThumbnail: hasThumb,
        fileMimeType: processed.mimeType,
        fileExt: processed.ext,
      };
      await saveMedia(newMedia);

      let noticeMsg: string | undefined;
      if (deleteOriginalAfter) {
        let deleted = false;
        const handleAny = fileHandle as unknown as {
          remove?: () => Promise<void>;
        } | null;
        if (handleAny && typeof handleAny.remove === 'function') {
          try {
            await handleAny.remove();
            deleted = true;
          } catch {
            deleted = false;
          }
        }
        if (!deleted) {
          noticeMsg =
            'Đã thêm vào thư viện! Trình duyệt không cấp quyền xóa tệp gốc trên máy, bạn hãy tự xóa tệp gốc trong Thư viện ảnh/Tệp để tiết kiệm dung lượng.';
        } else {
          noticeMsg = 'Đã thêm vào thư viện và xóa tệp gốc.';
        }
      }

      onComplete(newMedia, noticeMsg);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg('Đã hủy thêm video.');
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Có lỗi xảy ra khi xử lý tệp. Vui lòng thử lại.'
        );
      }
    } finally {
      setIsProcessing(false);
      abortControllerRef.current = null;
    }
  };

  const handleSubmit = () => {
    if (!canSubmit || !selectedFile) return;
    if (
      selectedFile.size > ONE_GB &&
      !isAudioFile &&
      quality !== 'original'
    ) {
      setConfirmLargeFile(true);
      return;
    }
    startProcessing();
  };

  const folderName =
    folders.find((f) => f.id === folderId)?.name || 'Chưa phân loại';
  const speakerNames = speakerIds
    .map((id) => speakers.find((s) => s.id === id)?.name)
    .filter((n): n is string => Boolean(n));

  const forceHours = totalDurationMs >= 3600000;

  return (
    <div className="min-h-screen bg-[var(--bg)] pb-32 pt-safe">
      <div className="max-w-lg mx-auto px-5 pt-5">
        <PageHeader
          title="Tải video lên"
          subtitle="Thêm đoạn video hoặc âm thanh vào thư viện"
          onBack={handleBackPress}
        />

        <div className="space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) loadSelectedFile(f, null);
              e.target.value = '';
            }}
          />

          {!selectedFile ? (
            <button
              type="button"
              onClick={handleChooseFile}
              className="w-full py-12 px-6 rounded-[var(--radius-card)] bg-[var(--surface)] hover:bg-[var(--surface-2)] flex flex-col items-center justify-center text-center interactive-press"
            >
              <div className="w-16 h-16 rounded-full bg-[var(--surface-2)] text-[var(--text)] flex items-center justify-center mb-4">
                <FolderOpen className="w-7 h-7" strokeWidth={1.5} />
              </div>
              <span className="text-base font-semibold text-[var(--text)]">
                Chọn video hoặc âm thanh
              </span>
              <span className="mt-1.5 text-xs text-[var(--text-muted)]">
                MP4, MOV, WebM, MP3, M4A, WAV...
              </span>
            </button>
          ) : (
            <SurfaceCard className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {isAudioFile ? (
                    <FileAudio
                      className="w-4 h-4 text-[var(--text)] shrink-0"
                      strokeWidth={1.75}
                    />
                  ) : (
                    <FileVideo
                      className="w-4 h-4 text-[var(--text)] shrink-0"
                      strokeWidth={1.75}
                    />
                  )}
                  <span className="text-xs font-medium text-[var(--text-muted)] truncate">
                    {selectedFile.name} ({formatBytes(selectedFile.size)})
                  </span>
                </div>
                <PillChip
                  onClick={handleChooseFile}
                  className="bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
                >
                  <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Đổi tệp
                </PillChip>
              </div>

              {isAudioFile ? (
                <audio
                  ref={previewAudioRef}
                  src={previewUrl || undefined}
                  controls
                  onLoadedMetadata={(e) => handleMetadataLoaded(e.currentTarget)}
                  onTimeUpdate={handlePreviewTimeUpdate}
                  onPause={() => {
                    setIsPreviewingRange(false);
                    setPreviewEndLimitMs(null);
                  }}
                  onEnded={() => {
                    setIsPreviewingRange(false);
                    setPreviewEndLimitMs(null);
                  }}
                  className="w-full"
                />
              ) : (
                <video
                  ref={previewVideoRef}
                  src={previewUrl || undefined}
                  controls
                  playsInline
                  onLoadedMetadata={(e) => handleMetadataLoaded(e.currentTarget)}
                  onTimeUpdate={handlePreviewTimeUpdate}
                  onPause={() => {
                    setIsPreviewingRange(false);
                    setPreviewEndLimitMs(null);
                  }}
                  onEnded={() => {
                    setIsPreviewingRange(false);
                    setPreviewEndLimitMs(null);
                  }}
                  className="w-full max-h-[210px] rounded-[var(--radius-media)] bg-[var(--media-bg)]"
                />
              )}
            </SurfaceCard>
          )}

          {selectedFile && totalDurationMs > 0 && (
            <SurfaceCard className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-[var(--text)]">
                  Phạm vi lưu
                </span>
                <PillChip
                  disabled={isInvalidRange}
                  active={isPreviewingRange}
                  onClick={handleTogglePreviewRange}
                  className={
                    isPreviewingRange
                      ? ''
                      : 'bg-[var(--surface-2)] hover:bg-[var(--surface-3)]'
                  }
                >
                  {isPreviewingRange ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current" />
                      Dừng nghe
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Nghe thử
                    </>
                  )}
                </PillChip>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      stopPreviewSegment();
                      setPickingTimeField('start');
                    }}
                    className="w-full min-h-[58px] rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] px-5 py-2.5 text-left interactive-press"
                  >
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Bắt đầu
                    </div>
                    <div className="font-mono-num text-sm font-bold text-[var(--text)] mt-0.5">
                      {formatTimeWithTenths(startMs, forceHours)}
                    </div>
                  </button>
                  <PillChip
                    onClick={() => handleCaptureCurrentTime('start')}
                    className="w-full bg-[var(--surface-2)]/80 hover:bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    <Clock className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Lấy lúc đang phát
                  </PillChip>
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      stopPreviewSegment();
                      setPickingTimeField('end');
                    }}
                    className="w-full min-h-[58px] rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] px-5 py-2.5 text-left interactive-press"
                  >
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Kết thúc
                    </div>
                    <div className="font-mono-num text-sm font-bold text-[var(--text)] mt-0.5">
                      {formatTimeWithTenths(endMs, forceHours)}
                    </div>
                  </button>
                  <PillChip
                    onClick={() => handleCaptureCurrentTime('end')}
                    className="w-full bg-[var(--surface-2)]/80 hover:bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    <Clock className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Lấy lúc đang phát
                  </PillChip>
                </div>
              </div>

              {isInvalidRange && (
                <p className="text-xs text-[var(--danger)]">
                  Thời gian kết thúc phải lớn hơn bắt đầu và không vượt quá{' '}
                  {formatTimeWithTenths(totalDurationMs, forceHours)}.
                </p>
              )}

              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Mỗi lần thêm chỉ cắt một đoạn. Nếu muốn cắt nhiều đoạn từ một
                video dài, hãy thêm từng lần.
              </p>
            </SurfaceCard>
          )}

          <div>
            <label className="block text-xs font-medium text-[var(--text-muted)] mb-2 px-2">
              Tên {isAudioFile ? 'âm thanh' : 'video'} *
            </label>
            <PillInput
              type="text"
              surface="surface"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Nhập tên..."
            />
          </div>

          <div className="space-y-3">
            <PillRow
              title="Phân loại"
              subtitle={folderName}
              onClick={() => setShowFolderModal(true)}
            />

            <PillRow
              title="Người nói"
              subtitle={
                speakerNames.length > 0
                  ? formatSpeakersSummary(speakerNames)
                  : 'Chưa chọn người nói'
              }
              onClick={() => setShowSpeakerModal(true)}
            />

            {!isAudioFile && (
              <div>
                <PillRow
                  title="Chất lượng lưu trữ"
                  subtitle={QUALITY_LABELS[quality]}
                  onClick={() => setShowQualitySheet(true)}
                />
                {originalHeight > 0 && (
                  <p className="mt-2 px-2 text-xs text-[var(--text-muted)]">
                    Video gốc cao {originalHeight}p. Nếu chọn mức cao hơn, ứng
                    dụng sẽ giữ nguyên độ phân giải gốc.
                  </p>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-muted)] mb-2 px-2">
              Ghi chú (tùy chọn)
            </label>
            <PillTextarea
              surface="surface"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Ví dụ: Đoạn nhấn giọng lên cuối câu..."
            />
          </div>

          <SurfaceCard className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-[var(--text)]">
                Xóa video gốc sau khi thêm thành công
              </span>
              <PillSwitch
                checked={deleteOriginalAfter}
                onChange={() => setDeleteOriginalAfter((v) => !v)}
                ariaLabel="Xóa video gốc sau khi thêm thành công"
              />
            </div>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Ứng dụng web chỉ xóa được tệp gốc nếu trình duyệt cấp quyền ghi.
              Nếu không xóa được tự động, ứng dụng sẽ nhắc bạn tự xóa.
            </p>
          </SurfaceCard>

          {errorMsg && (
            <SurfaceCard className="text-xs text-[var(--danger)] leading-relaxed">
              {errorMsg}
            </SurfaceCard>
          )}
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 z-30 bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/92 to-transparent pt-8 pb-5 pb-safe px-5">
        <div className="max-w-lg mx-auto">
          <PillButton
            variant="primary"
            fullWidth
            trailingArrow
            disabled={!canSubmit}
            onClick={handleSubmit}
            className="min-h-[54px]"
          >
            Thêm vào Thư viện
          </PillButton>
        </div>
      </div>

      <CenterDialog open={isProcessing} zIndexClass="z-[120]">
        <div className="text-center">
          <h3 className="font-display font-light text-xl text-[var(--text)]">
            Đang xử lý tệp
          </h3>
          <p className="mt-1.5 text-xs text-[var(--text-muted)]">
            {progressStage}
          </p>

          <div className="mt-5 w-full h-2.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="mt-2 font-mono-num text-xs font-semibold text-[var(--text)]">
            {progressPct}%
          </div>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            Vui lòng giữ màn hình sáng và không đóng ứng dụng.
          </p>

          <div className="mt-5">
            <PillButton
              variant="secondary"
              fullWidth
              onClick={() => abortControllerRef.current?.abort()}
            >
              Hủy
            </PillButton>
          </div>
        </div>
      </CenterDialog>

      <TimeWheelPickerModal
        open={pickingTimeField !== null}
        title={
          pickingTimeField === 'start'
            ? 'Chọn thời gian bắt đầu'
            : 'Chọn thời gian kết thúc'
        }
        valueMs={pickingTimeField === 'start' ? startMs : endMs}
        maxDurationMs={totalDurationMs}
        precision="tenths"
        mode={pickingTimeField ?? undefined}
        rangeStartMs={startMs}
        rangeEndMs={endMs}
        currentTimeMs={previewCurrentMs}
        isPreviewing={isPreviewingRange}
        onPreviewSegment={startPreviewSegment}
        onStopPreview={stopPreviewSegment}
        onCancel={() => setPickingTimeField(null)}
        onConfirm={(ms) => {
          if (pickingTimeField === 'start') {
            setStartMs(ms);
          } else {
            setEndMs(ms);
          }
          setPickingTimeField(null);
        }}
      />

      <OptionPickerSheet
        open={showQualitySheet}
        title="Chất lượng lưu trữ"
        options={QUALITY_OPTIONS}
        selectedValue={quality}
        onSelect={setQuality}
        onClose={() => setShowQualitySheet(false)}
      />

      <FolderPickerModal
        open={showFolderModal}
        folders={folders}
        selectedFolderId={folderId}
        onSelect={setFolderId}
        onSaveFolder={onSaveFolder}
        onDeleteFolder={onDeleteFolder}
        onClose={() => setShowFolderModal(false)}
      />

      <SpeakerPickerModal
        open={showSpeakerModal}
        speakers={speakers}
        selectedSpeakerIds={speakerIds}
        onChange={setSpeakerIds}
        onSaveSpeaker={onSaveSpeaker}
        onDeleteSpeaker={onDeleteSpeaker}
        onClose={() => setShowSpeakerModal(false)}
      />

      <ConfirmModal
        open={confirmDiscard}
        danger
        title="Bỏ thông tin đã nhập?"
        message="Video chưa được lưu vào thư viện. Bạn có chắc muốn quay lại?"
        confirmLabel="Bỏ và quay lại"
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={onCancel}
      />

      <ConfirmModal
        open={confirmLargeFile}
        title="Tệp dung lượng lớn (> 1 GB)"
        message="Nén tệp lớn trên điện thoại có thể tốn nhiều bộ nhớ và thời gian. Bạn có thể chọn 'Chất lượng gốc' hoặc cắt đoạn ngắn hơn, hoặc tiếp tục nén."
        confirmLabel="Tiếp tục nén"
        cancelLabel="Để tôi chỉnh lại"
        onCancel={() => setConfirmLargeFile(false)}
        onConfirm={() => {
          setConfirmLargeFile(false);
          startProcessing();
        }}
      />
    </div>
  );
};
