import React, { useState } from 'react';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { Folder, Speaker, UNCATEGORIZED_FOLDER_ID } from '../types';
import { generateId } from '../utils/vietnamese';
import { ConfirmModal } from './ConfirmModal';
import {
  BottomSheet,
  CircleButton,
  PillButton,
  PillInput,
} from './ui';

interface FolderModalProps {
  open: boolean;
  folders: Folder[];
  selectedFolderId: string;
  onSelect: (folderId: string) => void;
  onSaveFolder: (folder: Folder) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onClose: () => void;
}

export const FolderPickerModal: React.FC<FolderModalProps> = ({
  open,
  folders,
  selectedFolderId,
  onSelect,
  onSaveFolder,
  onDeleteFolder,
  onClose,
}) => {
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [deletingFolder, setDeletingFolder] = useState<Folder | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const folder: Folder = {
      id: generateId('fld'),
      name: trimmed,
      createdAt: Date.now(),
    };
    await onSaveFolder(folder);
    setNewName('');
    onSelect(folder.id);
  };

  const handleSaveRename = async (folder: Folder) => {
    const trimmed = editingName.trim();
    if (trimmed) {
      await onSaveFolder({ ...folder, name: trimmed });
    }
    setEditingId(null);
  };

  return (
    <>
      <BottomSheet open={open} onClose={onClose} title="Chọn thư mục">
        <form onSubmit={handleAdd} className="flex items-center gap-2.5 mb-4">
          <PillInput
            type="text"
            surface="surface2"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Tên thư mục mới..."
            className="flex-1"
          />
          <PillButton
            type="submit"
            variant="primary"
            disabled={!newName.trim()}
            className="shrink-0"
          >
            <Plus className="w-4 h-4" strokeWidth={2} />
            Thêm
          </PillButton>
        </form>

        <div className="space-y-2.5 pb-1">
          {folders.map((folder) => {
            const isDefault = folder.id === UNCATEGORIZED_FOLDER_ID;
            const isSelected = folder.id === selectedFolderId;
            const isEditing = editingId === folder.id;

            return (
              <div
                key={folder.id}
                className={`flex items-center gap-2 rounded-full px-3 py-1.5 min-h-[56px] transition-colors ${
                  isSelected && !isEditing
                    ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                    : 'bg-[var(--surface-2)] text-[var(--text)]'
                }`}
              >
                {isEditing ? (
                  <div className="flex-1 flex items-center gap-2">
                    <PillInput
                      type="text"
                      autoFocus
                      surface="surface"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveRename(folder);
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      className="flex-1 min-h-[44px]"
                    />
                    <CircleButton
                      variant="accent"
                      size="sm"
                      onClick={() => handleSaveRename(folder)}
                      aria-label="Lưu tên"
                    >
                      <Check className="w-4 h-4" strokeWidth={2.25} />
                    </CircleButton>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(folder.id);
                        onClose();
                      }}
                      className="flex-1 min-h-[44px] px-2 flex items-center justify-between text-left min-w-0"
                    >
                      <span
                        className={`text-sm truncate ${
                          isSelected ? 'font-semibold' : 'font-medium'
                        }`}
                      >
                        {folder.name}
                      </span>
                      {isSelected && (
                        <Check
                          className="w-4 h-4 shrink-0 ml-2"
                          strokeWidth={2.25}
                        />
                      )}
                    </button>
                    {!isDefault && (
                      <div className="flex items-center gap-1 shrink-0">
                        <CircleButton
                          variant={isSelected ? 'surface' : 'surface2'}
                          size="sm"
                          onClick={() => {
                            setEditingId(folder.id);
                            setEditingName(folder.name);
                          }}
                          aria-label="Đổi tên thư mục"
                        >
                          <Pencil className="w-4 h-4" strokeWidth={1.75} />
                        </CircleButton>
                        <CircleButton
                          variant="danger"
                          size="sm"
                          onClick={() => setDeletingFolder(folder)}
                          aria-label="Xóa thư mục"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                        </CircleButton>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </BottomSheet>

      <ConfirmModal
        open={!!deletingFolder}
        danger
        title="Xóa thư mục?"
        message={`Thư mục "${deletingFolder?.name}" sẽ bị xóa. Toàn bộ video trong thư mục này sẽ được chuyển về "Chưa phân loại".`}
        confirmLabel="Xóa thư mục"
        onCancel={() => setDeletingFolder(null)}
        onConfirm={async () => {
          if (deletingFolder) {
            await onDeleteFolder(deletingFolder.id);
            if (selectedFolderId === deletingFolder.id) {
              onSelect(UNCATEGORIZED_FOLDER_ID);
            }
          }
          setDeletingFolder(null);
        }}
      />
    </>
  );
};

interface SpeakerPickerModalProps {
  open: boolean;
  speakers: Speaker[];
  selectedSpeakerIds: string[];
  onChange: (speakerIds: string[]) => void;
  onSaveSpeaker: (speaker: Speaker) => Promise<void>;
  onDeleteSpeaker: (speakerId: string) => Promise<void>;
  onClose: () => void;
}

export const SpeakerPickerModal: React.FC<SpeakerPickerModalProps> = ({
  open,
  speakers,
  selectedSpeakerIds,
  onChange,
  onSaveSpeaker,
  onDeleteSpeaker,
  onClose,
}) => {
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [deletingSpeaker, setDeletingSpeaker] = useState<Speaker | null>(null);

  const toggle = (id: string) => {
    if (selectedSpeakerIds.includes(id)) {
      onChange(selectedSpeakerIds.filter((x) => x !== id));
    } else {
      onChange([...selectedSpeakerIds, id]);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const sp: Speaker = {
      id: generateId('spk'),
      name: trimmed,
      createdAt: Date.now(),
    };
    await onSaveSpeaker(sp);
    setNewName('');
    onChange([...selectedSpeakerIds, sp.id]);
  };

  const handleSaveRename = async (sp: Speaker) => {
    const trimmed = editingName.trim();
    if (trimmed) {
      await onSaveSpeaker({ ...sp, name: trimmed });
    }
    setEditingId(null);
  };

  return (
    <>
      <BottomSheet
        open={open}
        onClose={onClose}
        title="Chọn người nói"
        footer={
          <PillButton variant="primary" fullWidth onClick={onClose}>
            Xong
          </PillButton>
        }
      >
        <form onSubmit={handleAdd} className="flex items-center gap-2.5 mb-4">
          <PillInput
            type="text"
            surface="surface2"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Tên người nói mới..."
            className="flex-1"
          />
          <PillButton
            type="submit"
            variant="primary"
            disabled={!newName.trim()}
            className="shrink-0"
          >
            <Plus className="w-4 h-4" strokeWidth={2} />
            Thêm
          </PillButton>
        </form>

        {speakers.length === 0 ? (
          <div className="py-10 text-center text-sm text-[var(--text-muted)]">
            Chưa có người nói nào. Nhập tên ở trên để thêm mới.
          </div>
        ) : (
          <div className="space-y-2.5 pb-1">
            {speakers.map((sp) => {
              const isSelected = selectedSpeakerIds.includes(sp.id);
              const isEditing = editingId === sp.id;

              return (
                <div
                  key={sp.id}
                  className={`flex items-center gap-2 rounded-full px-3 py-1.5 min-h-[56px] transition-colors ${
                    isSelected && !isEditing
                      ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                      : 'bg-[var(--surface-2)] text-[var(--text)]'
                  }`}
                >
                  {isEditing ? (
                    <div className="flex-1 flex items-center gap-2">
                      <PillInput
                        type="text"
                        autoFocus
                        surface="surface"
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveRename(sp);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        className="flex-1 min-h-[44px]"
                      />
                      <CircleButton
                        variant="accent"
                        size="sm"
                        onClick={() => handleSaveRename(sp)}
                        aria-label="Lưu tên"
                      >
                        <Check className="w-4 h-4" strokeWidth={2.25} />
                      </CircleButton>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => toggle(sp.id)}
                        className="flex-1 min-h-[44px] px-1.5 flex items-center gap-3 text-left min-w-0"
                      >
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'bg-[var(--on-accent)] text-[var(--accent)]'
                              : 'bg-[var(--surface-3)]'
                          }`}
                        >
                          {isSelected && (
                            <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                          )}
                        </span>
                        <span
                          className={`text-sm truncate ${
                            isSelected ? 'font-semibold' : 'font-medium'
                          }`}
                        >
                          {sp.name}
                        </span>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <CircleButton
                          variant={isSelected ? 'surface' : 'surface2'}
                          size="sm"
                          onClick={() => {
                            setEditingId(sp.id);
                            setEditingName(sp.name);
                          }}
                          aria-label="Đổi tên người nói"
                        >
                          <Pencil className="w-4 h-4" strokeWidth={1.75} />
                        </CircleButton>
                        <CircleButton
                          variant="danger"
                          size="sm"
                          onClick={() => setDeletingSpeaker(sp)}
                          aria-label="Xóa người nói"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                        </CircleButton>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </BottomSheet>

      <ConfirmModal
        open={!!deletingSpeaker}
        danger
        title="Xóa người nói?"
        message={`Người nói "${deletingSpeaker?.name}" sẽ bị xóa và tự động gỡ khỏi tất cả video đang gắn tên này.`}
        confirmLabel="Xóa người nói"
        onCancel={() => setDeletingSpeaker(null)}
        onConfirm={async () => {
          if (deletingSpeaker) {
            await onDeleteSpeaker(deletingSpeaker.id);
            onChange(
              selectedSpeakerIds.filter((id) => id !== deletingSpeaker.id)
            );
          }
          setDeletingSpeaker(null);
        }}
      />
    </>
  );
};
