import React, { useEffect, useState } from 'react';
import { AudioLines, Trash2 } from 'lucide-react';
import { Folder, MediaItem, Speaker, TakeItem } from '../types';
import {
  formatBytes,
  formatDuration,
  formatSpeakersSummary,
} from '../utils/vietnamese';
import { ConfirmModal } from './ConfirmModal';
import { FolderPickerModal, SpeakerPickerModal } from './FolderSpeakerModal';
import {
  BottomSheet,
  PillButton,
  PillInput,
  PillRow,
  PillTextarea,
} from './ui';

interface MediaInfoModalProps {
  open: boolean;
  media: MediaItem;
  folders: Folder[];
  speakers: Speaker[];
  takes: TakeItem[];
  onSaveFolder: (f: Folder) => Promise<void>;
  onDeleteFolder: (id: string) => Promise<void>;
  onSaveSpeaker: (s: Speaker) => Promise<void>;
  onDeleteSpeaker: (id: string) => Promise<void>;
  onUpdateMedia: (updated: MediaItem) => Promise<void>;
  onConvertToAudio: () => Promise<void>;
  onDeleteMedia: () => Promise<void>;
  onClose: () => void;
}

export const MediaInfoModal: React.FC<MediaInfoModalProps> = ({
  open,
  media,
  folders,
  speakers,
  takes,
  onSaveFolder,
  onDeleteFolder,
  onSaveSpeaker,
  onDeleteSpeaker,
  onUpdateMedia,
  onConvertToAudio,
  onDeleteMedia,
  onClose,
}) => {
  const [title, setTitle] = useState(media.title);
  const [folderId, setFolderId] = useState(media.folderId);
  const [speakerIds, setSpeakerIds] = useState<string[]>(media.speakerIds);
  const [note, setNote] = useState(media.note);
  const [showFolders, setShowFolders] = useState(false);
  const [showSpeakers, setShowSpeakers] = useState(false);
  const [confirmConvert, setConfirmConvert] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [converting, setConverting] = useState(false);

  useEffect(() => {
    if (open) {
      setTitle(media.title);
      setFolderId(media.folderId);
      setSpeakerIds(media.speakerIds);
      setNote(media.note);
    }
  }, [open, media]);

  const totalTakesBytes = takes.reduce((acc, t) => acc + (t.sizeBytes || 0), 0);
  const totalBytes = media.sizeBytes + totalTakesBytes;

  const folderName =
    folders.find((f) => f.id === folderId)?.name || 'Chưa phân loại';
  const speakerNames = speakerIds
    .map((id) => speakers.find((s) => s.id === id)?.name)
    .filter((n): n is string => Boolean(n));

  const handleSave = async () => {
    const cleanTitle = title.trim() || media.title;
    await onUpdateMedia({
      ...media,
      title: cleanTitle,
      folderId,
      speakerIds,
      note: note.trim(),
    });
    onClose();
  };

  return (
    <>
      <BottomSheet
        open={open}
        onClose={onClose}
        title="Thông tin"
        footer={
          <PillButton variant="primary" fullWidth onClick={handleSave}>
            Lưu thay đổi
          </PillButton>
        }
      >
        <div className="space-y-3 pb-1">
          <div>
            <label className="block text-xs font-medium text-[var(--text-muted)] mb-2 px-2">
              Tên {media.type === 'video' ? 'video' : 'âm thanh'}
            </label>
            <PillInput
              type="text"
              surface="surface2"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <PillRow
            title="Phân loại"
            value={folderName}
            surface="surface2"
            onClick={() => setShowFolders(true)}
          />

          <PillRow
            title="Người nói"
            value={
              speakerNames.length > 0
                ? formatSpeakersSummary(speakerNames)
                : 'Chưa chọn'
            }
            surface="surface2"
            onClick={() => setShowSpeakers(true)}
          />

          <div>
            <label className="block text-xs font-medium text-[var(--text-muted)] mb-2 px-2">
              Ghi chú
            </label>
            <PillTextarea
              surface="surface2"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Thêm ghi chú..."
            />
          </div>

          <PillRow
            title="Thời lượng"
            surface="surface2"
            showArrow={false}
            trailing={
              <span className="font-mono-num text-sm font-semibold text-[var(--text)]">
                {formatDuration(media.durationMs)}
              </span>
            }
          />

          <PillRow
            title="Tổng dung lượng"
            subtitle={`Gồm ${takes.length} bản ghi gốc`}
            surface="surface2"
            showArrow={false}
            trailing={
              <span className="font-mono-num text-sm font-semibold text-[var(--text)]">
                {formatBytes(totalBytes)}
              </span>
            }
          />

          <div className="pt-2 space-y-2.5">
            {media.type === 'video' && (
              <PillButton
                variant="secondary"
                fullWidth
                disabled={converting}
                onClick={() => setConfirmConvert(true)}
              >
                <AudioLines className="w-4 h-4" strokeWidth={1.75} />
                {converting
                  ? 'Đang chuyển sang âm thanh...'
                  : 'Chuyển sang âm thanh'}
              </PillButton>
            )}

            <PillButton
              variant="danger"
              fullWidth
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="w-4 h-4" strokeWidth={1.75} />
              Xóa {media.type === 'video' ? 'video' : 'âm thanh'}
            </PillButton>
          </div>
        </div>
      </BottomSheet>

      <FolderPickerModal
        open={showFolders}
        folders={folders}
        selectedFolderId={folderId}
        onSelect={setFolderId}
        onSaveFolder={onSaveFolder}
        onDeleteFolder={onDeleteFolder}
        onClose={() => setShowFolders(false)}
      />

      <SpeakerPickerModal
        open={showSpeakers}
        speakers={speakers}
        selectedSpeakerIds={speakerIds}
        onChange={setSpeakerIds}
        onSaveSpeaker={onSaveSpeaker}
        onDeleteSpeaker={onDeleteSpeaker}
        onClose={() => setShowSpeakers(false)}
      />

      <ConfirmModal
        open={confirmConvert}
        danger
        title="Chuyển sang âm thanh?"
        message={`Phần hình ảnh của video (${formatBytes(
          media.sizeBytes
        )}) sẽ bị xóa vĩnh viễn để giảm dung lượng, chỉ giữ lại âm thanh. Transcript và các bản ghi âm vẫn được giữ nguyên. Không thể hoàn tác.`}
        confirmLabel="Chuyển ngay"
        onCancel={() => setConfirmConvert(false)}
        onConfirm={async () => {
          setConfirmConvert(false);
          setConverting(true);
          try {
            await onConvertToAudio();
          } finally {
            setConverting(false);
          }
        }}
      />

      <ConfirmModal
        open={confirmDelete}
        danger
        title={`Xóa ${media.type === 'video' ? 'video' : 'âm thanh'}?`}
        message={`"${media.title}", toàn bộ transcript và ${takes.length} bản ghi âm giọng nói sẽ bị xóa vĩnh viễn khỏi thiết bị.`}
        confirmLabel="Xóa vĩnh viễn"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setConfirmDelete(false);
          await onDeleteMedia();
        }}
      />
    </>
  );
};
