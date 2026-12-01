import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import {
  DEFAULT_FILTER_STATE,
  FilterState,
  Folder,
  Speaker,
} from '../types';
import { BottomSheet, PillButton, PillRow } from './ui';

interface FilterModalProps {
  open: boolean;
  value: FilterState;
  folders: Folder[];
  speakers: Speaker[];
  onApply: (next: FilterState) => void;
  onClose: () => void;
}

type SubView = 'main' | 'folder' | 'speakers' | 'sort' | 'type';

export const FilterModal: React.FC<FilterModalProps> = ({
  open,
  value,
  folders,
  speakers,
  onApply,
  onClose,
}) => {
  const [draft, setDraft] = useState<FilterState>(value);
  const [subView, setSubView] = useState<SubView>('main');

  useEffect(() => {
    if (open) {
      setDraft(value);
      setSubView('main');
    }
  }, [open, value]);

  const folderLabel =
    draft.folderId === 'all'
      ? 'Tất cả'
      : folders.find((f) => f.id === draft.folderId)?.name || 'Tất cả';

  const speakerLabel = (() => {
    if (draft.speakerIds.length === 0) return 'Tất cả';
    const first =
      speakers.find((s) => s.id === draft.speakerIds[0])?.name || 'Người nói';
    if (draft.speakerIds.length === 1) return first;
    return `${first} +${draft.speakerIds.length - 1}`;
  })();

  const sortLabel = draft.sortOrder === 'newest' ? 'Mới nhất' : 'Cũ nhất';
  const typeLabel =
    draft.mediaType === 'all'
      ? 'Tất cả'
      : draft.mediaType === 'video'
      ? 'Video'
      : 'Âm thanh';

  const toggleSpeaker = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      speakerIds: prev.speakerIds.includes(id)
        ? prev.speakerIds.filter((x) => x !== id)
        : [...prev.speakerIds, id],
    }));
  };

  const title =
    subView === 'main'
      ? 'Bộ lọc'
      : subView === 'folder'
      ? 'Chọn thư mục'
      : subView === 'speakers'
      ? 'Chọn người nói'
      : subView === 'sort'
      ? 'Sắp xếp theo'
      : 'Loại tệp';

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={title}
      onBack={subView === 'main' ? undefined : () => setSubView('main')}
      footer={
        subView === 'main' ? (
          <div className="flex items-center gap-3">
            <PillButton
              variant="secondary"
              className="flex-1"
              onClick={() => setDraft(DEFAULT_FILTER_STATE)}
            >
              Đặt lại
            </PillButton>
            <PillButton
              variant="primary"
              className="flex-1"
              onClick={() => {
                onApply(draft);
                onClose();
              }}
            >
              Áp dụng
            </PillButton>
          </div>
        ) : subView === 'speakers' ? (
          <PillButton
            variant="primary"
            fullWidth
            onClick={() => setSubView('main')}
          >
            Xong
          </PillButton>
        ) : undefined
      }
    >
      {subView === 'main' && (
        <div className="space-y-2.5">
          <PillRow
            title="Thư mục"
            value={folderLabel}
            surface="surface2"
            onClick={() => setSubView('folder')}
          />
          <PillRow
            title="Người nói"
            value={speakerLabel}
            surface="surface2"
            onClick={() => setSubView('speakers')}
          />
          <PillRow
            title="Sắp xếp"
            value={sortLabel}
            surface="surface2"
            onClick={() => setSubView('sort')}
          />
          <PillRow
            title="Loại"
            value={typeLabel}
            surface="surface2"
            onClick={() => setSubView('type')}
          />
        </div>
      )}

      {subView === 'folder' && (
        <div className="space-y-2.5">
          <PillRow
            title="Tất cả"
            active={draft.folderId === 'all'}
            surface="surface2"
            showArrow={false}
            trailing={
              draft.folderId === 'all' ? (
                <Check className="w-4 h-4" strokeWidth={2.25} />
              ) : undefined
            }
            onClick={() => {
              setDraft((d) => ({ ...d, folderId: 'all' }));
              setSubView('main');
            }}
          />
          {folders.map((f) => {
            const active = draft.folderId === f.id;
            return (
              <PillRow
                key={f.id}
                title={f.name}
                active={active}
                surface="surface2"
                showArrow={false}
                trailing={
                  active ? (
                    <Check className="w-4 h-4" strokeWidth={2.25} />
                  ) : undefined
                }
                onClick={() => {
                  setDraft((d) => ({ ...d, folderId: f.id }));
                  setSubView('main');
                }}
              />
            );
          })}
        </div>
      )}

      {subView === 'speakers' && (
        <div className="space-y-2.5">
          <PillRow
            title="Tất cả"
            active={draft.speakerIds.length === 0}
            surface="surface2"
            showArrow={false}
            trailing={
              draft.speakerIds.length === 0 ? (
                <Check className="w-4 h-4" strokeWidth={2.25} />
              ) : undefined
            }
            onClick={() => setDraft((d) => ({ ...d, speakerIds: [] }))}
          />
          {speakers.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--text-muted)]">
              Chưa có người nói nào.
            </p>
          ) : (
            speakers.map((s) => {
              const active = draft.speakerIds.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggleSpeaker(s.id)}
                  className={`w-full min-h-[54px] px-5 rounded-full flex items-center gap-3 text-sm font-medium interactive-press ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--on-accent)] font-semibold'
                      : 'bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--surface-3)]'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      active
                        ? 'bg-[var(--on-accent)] text-[var(--accent)]'
                        : 'bg-[var(--surface-3)]'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                  </span>
                  <span className="truncate">{s.name}</span>
                </button>
              );
            })
          )}
        </div>
      )}

      {subView === 'sort' && (
        <div className="space-y-2.5">
          {(['newest', 'oldest'] as const).map((ord) => {
            const active = draft.sortOrder === ord;
            return (
              <PillRow
                key={ord}
                title={ord === 'newest' ? 'Mới nhất' : 'Cũ nhất'}
                active={active}
                surface="surface2"
                showArrow={false}
                trailing={
                  active ? (
                    <Check className="w-4 h-4" strokeWidth={2.25} />
                  ) : undefined
                }
                onClick={() => {
                  setDraft((d) => ({ ...d, sortOrder: ord }));
                  setSubView('main');
                }}
              />
            );
          })}
        </div>
      )}

      {subView === 'type' && (
        <div className="space-y-2.5">
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'video', label: 'Video' },
              { id: 'audio', label: 'Âm thanh' },
            ] as const
          ).map((item) => {
            const active = draft.mediaType === item.id;
            return (
              <PillRow
                key={item.id}
                title={item.label}
                active={active}
                surface="surface2"
                showArrow={false}
                trailing={
                  active ? (
                    <Check className="w-4 h-4" strokeWidth={2.25} />
                  ) : undefined
                }
                onClick={() => {
                  setDraft((d) => ({ ...d, mediaType: item.id }));
                  setSubView('main');
                }}
              />
            );
          })}
        </div>
      )}
    </BottomSheet>
  );
};
