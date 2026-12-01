import React, { useEffect, useMemo, useState } from 'react';
import { Film, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import {
  DEFAULT_FILTER_STATE,
  FilterState,
  Folder,
  MediaItem,
  Speaker,
  TranscriptLine,
} from '../types';
import { loadBlob, thumbBlobKey } from '../services/storage';
import {
  extractTranscriptSnippet,
  formatDuration,
  formatSpeakersSummary,
  getHighlightSegments,
  normalizeVi,
} from '../utils/vietnamese';
import { AudioArtwork } from '../components/AudioArtwork';
import { FilterModal } from '../components/FilterModal';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { CircleButton, PageHeader, PillButton, PillInput } from '../components/ui';

interface HighlightTextProps {
  text: string;
  query: string;
}

const HighlightText: React.FC<HighlightTextProps> = ({ text, query }) => {
  const segments = useMemo(
    () => getHighlightSegments(text, query),
    [text, query]
  );
  return (
    <>
      {segments.map((seg, i) =>
        seg.highlight ? (
          <mark
            key={i}
            className="bg-[var(--accent)] text-[var(--on-accent)] rounded-full px-1.5 py-0.5 font-semibold"
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={i}>{seg.text}</React.Fragment>
        )
      )}
    </>
  );
};

interface MediaThumbnailProps {
  media: MediaItem;
}

const MediaThumbnail: React.FC<MediaThumbnailProps> = ({ media }) => {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    if (media.type === 'video' && media.hasThumbnail) {
      loadBlob(thumbBlobKey(media.id)).then((blob) => {
        if (!cancelled && blob) {
          url = URL.createObjectURL(blob);
          setThumbUrl(url);
        }
      });
    } else {
      setThumbUrl(null);
    }
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [media.id, media.type, media.hasThumbnail]);

  return (
    <div className="relative aspect-video w-full rounded-[var(--radius-media)] overflow-hidden bg-[var(--surface-2)]">
      {media.type === 'audio' ? (
        <AudioArtwork />
      ) : thumbUrl ? (
        <img
          src={thumbUrl}
          alt={media.title}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full bg-[var(--surface-2)] flex items-center justify-center text-xs text-[var(--text-muted)]">
          Video
        </div>
      )}

      <span className="absolute bottom-2 right-2 rounded-full bg-[var(--thumb-badge-bg)] backdrop-blur-sm px-2.5 py-0.5 font-mono-num text-[11px] font-semibold text-[var(--text)]">
        {formatDuration(media.durationMs)}
      </span>
    </div>
  );
};

interface LibraryScreenProps {
  mediaList: MediaItem[];
  folders: Folder[];
  speakers: Speaker[];
  allLines: TranscriptLine[];
  onOpenMedia: (mediaId: string, initialSeekMs?: number) => void;
  onAddMedia: () => void;
}

export const LibraryScreen: React.FC<LibraryScreenProps> = ({
  mediaList,
  folders,
  speakers,
  allLines,
  onOpenMedia,
  onAddMedia,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<FilterState>(DEFAULT_FILTER_STATE);
  const [showFilterModal, setShowFilterModal] = useState(false);

  const isFilterActive =
    filter.folderId !== DEFAULT_FILTER_STATE.folderId ||
    filter.speakerIds.length > 0 ||
    filter.sortOrder !== DEFAULT_FILTER_STATE.sortOrder ||
    filter.mediaType !== DEFAULT_FILTER_STATE.mediaType;

  const speakerMap = useMemo(() => {
    const map = new Map<string, string>();
    speakers.forEach((s) => map.set(s.id, s.name));
    return map;
  }, [speakers]);

  const linesByMedia = useMemo(() => {
    const map = new Map<string, TranscriptLine[]>();
    for (const line of allLines) {
      const list = map.get(line.mediaId);
      if (list) list.push(line);
      else map.set(line.mediaId, [line]);
    }
    return map;
  }, [allLines]);

  const results = useMemo(() => {
    const normQuery = normalizeVi(searchQuery.trim());

    const filtered = mediaList.filter((item) => {
      if (filter.folderId !== 'all' && item.folderId !== filter.folderId) {
        return false;
      }
      if (
        filter.speakerIds.length > 0 &&
        !filter.speakerIds.some((id) => item.speakerIds.includes(id))
      ) {
        return false;
      }
      if (filter.mediaType !== 'all' && item.type !== filter.mediaType) {
        return false;
      }
      return true;
    });

    const enriched = filtered
      .map((item) => {
        const itemSpeakerNames = item.speakerIds
          .map((id) => speakerMap.get(id))
          .filter((n): n is string => Boolean(n));

        if (!normQuery) {
          return {
            item,
            speakerNames: itemSpeakerNames,
            matchedLine: null as TranscriptLine | null,
          };
        }

        const titleMatch = normalizeVi(item.title).includes(normQuery);
        const speakerMatch = itemSpeakerNames.some((n) =>
          normalizeVi(n).includes(normQuery)
        );
        const mediaLines = linesByMedia.get(item.id) || [];
        const matchedLine =
          mediaLines.find((l) => normalizeVi(l.text).includes(normQuery)) ||
          null;

        if (!titleMatch && !speakerMatch && !matchedLine) {
          return null;
        }
        return { item, speakerNames: itemSpeakerNames, matchedLine };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    enriched.sort((a, b) =>
      filter.sortOrder === 'newest'
        ? b.item.createdAt - a.item.createdAt
        : a.item.createdAt - b.item.createdAt
    );

    return enriched;
  }, [mediaList, filter, searchQuery, speakerMap, linesByMedia]);

  return (
    <div className="min-h-screen bg-[var(--bg)] pb-32 pt-safe">
      <div className="max-w-5xl mx-auto px-5 pt-6">
        <PageHeader
          title="Luyện Ngữ Điệu"
          subtitle={
            mediaList.length > 0
              ? `${mediaList.length} bài luyện tập`
              : 'Kho video & âm thanh shadowing'
          }
          rightSlot={<PWAInstallButton variant="compact" />}
        />

        <div className="flex items-center gap-3 mb-6">
          <div className="flex-1 relative flex items-center">
            <Search
              className="w-4 h-4 text-[var(--text-muted)] absolute left-4.5 pointer-events-none"
              strokeWidth={1.75}
            />
            <PillInput
              type="text"
              surface="surface"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên, người nói, transcript..."
              className="pl-11 pr-11"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-1 min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)]"
                aria-label="Xóa tìm kiếm"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            )}
          </div>

          <CircleButton
            size="md"
            variant={isFilterActive ? 'accent' : 'surface'}
            onClick={() => setShowFilterModal(true)}
            aria-label="Mở bộ lọc"
          >
            <SlidersHorizontal className="w-5 h-5" strokeWidth={1.75} />
          </CircleButton>
        </div>

        {mediaList.length === 0 ? (
          <div className="mt-16 flex flex-col items-center text-center px-6">
            <div className="w-20 h-20 rounded-full bg-[var(--surface)] flex items-center justify-center text-[var(--text-muted)] mb-5">
              <Film className="w-10 h-10" strokeWidth={1.25} />
            </div>
            <p className="font-display font-light text-2xl text-[var(--text)]">
              Chưa có video nào
            </p>
            <p className="mt-2 text-sm text-[var(--text-muted)] max-w-xs leading-relaxed">
              Thêm video hoặc đoạn âm thanh mẫu từ thiết bị để bắt đầu luyện
              ngữ điệu.
            </p>
            <PillButton
              variant="primary"
              className="mt-7"
              onClick={onAddMedia}
            >
              <Plus className="w-4 h-4" strokeWidth={2.25} />
              Thêm video đầu tiên
            </PillButton>
          </div>
        ) : results.length === 0 ? (
          <div className="mt-20 flex flex-col items-center text-center px-6">
            <Search
              className="w-10 h-10 text-[var(--text-muted)] mb-4"
              strokeWidth={1.25}
            />
            <p className="font-display font-light text-xl text-[var(--text)]">
              Không tìm thấy kết quả
            </p>
            <p className="mt-1.5 text-sm text-[var(--text-muted)]">
              Thử đổi từ khóa khác hoặc đặt lại bộ lọc.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
            {results.map(({ item, speakerNames, matchedLine }) => {
              const speakerSummary = formatSpeakersSummary(speakerNames);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    onOpenMedia(
                      item.id,
                      matchedLine ? matchedLine.startMs : undefined
                    )
                  }
                  className="text-left rounded-[var(--radius-card)] bg-[var(--surface)] hover:bg-[var(--surface-2)] p-3 flex flex-col interactive-press focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                >
                  <MediaThumbnail media={item} />

                  <div className="mt-3 px-1.5 pb-1 flex-1 flex flex-col">
                    <h2 className="text-sm font-semibold text-[var(--text)] leading-snug line-clamp-2">
                      <HighlightText text={item.title} query={searchQuery} />
                    </h2>

                    {speakerSummary && (
                      <p className="mt-1 text-xs text-[var(--text-muted)] truncate">
                        <HighlightText
                          text={speakerSummary}
                          query={searchQuery}
                        />
                      </p>
                    )}

                    {matchedLine && searchQuery.trim() && (
                      <p className="mt-2 text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
                        <HighlightText
                          text={extractTranscriptSnippet(
                            matchedLine.text,
                            searchQuery
                          )}
                          query={searchQuery}
                        />
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <FilterModal
        open={showFilterModal}
        value={filter}
        folders={folders}
        speakers={speakers}
        onApply={setFilter}
        onClose={() => setShowFilterModal(false)}
      />
    </div>
  );
};
