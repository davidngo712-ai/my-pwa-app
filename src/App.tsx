import { useCallback, useEffect, useState } from 'react';
import {
  AppSettings,
  DEFAULT_SETTINGS,
  Folder,
  MediaItem,
  Speaker,
  TakeItem,
  TranscriptLine,
} from './types';
import {
  deleteFolder,
  deleteSpeaker,
  getAllFolders,
  getAllLines,
  getAllMedia,
  getAllSpeakers,
  getAllTakes,
  getSettings,
  initStorage,
  popPendingSharedFile,
  saveFolder,
  saveSettings,
  saveSpeaker,
} from './services/storage';
import { BottomNav } from './components/BottomNav';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LibraryScreen } from './screens/LibraryScreen';
import { PlayerScreen } from './screens/PlayerScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { UploadScreen } from './screens/UploadScreen';

type ActiveScreen =
  | { name: 'library' }
  | { name: 'settings' }
  | { name: 'upload' }
  | { name: 'player'; mediaId: string; initialSeekMs?: number };

export default function App() {
  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState<ActiveScreen>({ name: 'library' });

  const [mediaList, setMediaList] = useState<MediaItem[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [speakers, setSpeakers] = useState<Speaker[]>([]);
  const [allLines, setAllLines] = useState<TranscriptLine[]>([]);
  const [allTakes, setAllTakes] = useState<TakeItem[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const [pendingSharedFile, setPendingSharedFile] = useState<{
    file: File;
    title: string;
  } | null>(null);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);

  const loadAllData = useCallback(async () => {
    const [m, f, s, l, t, cfg] = await Promise.all([
      getAllMedia(),
      getAllFolders(),
      getAllSpeakers(),
      getAllLines(),
      getAllTakes(),
      getSettings(),
    ]);
    setMediaList(m);
    setFolders(f);
    setSpeakers(s);
    setAllLines(l);
    setAllTakes(t);
    setSettings(cfg);
  }, []);

  useEffect(() => {
    (async () => {
      await initStorage();
      await loadAllData();
      const shared = await popPendingSharedFile();
      if (shared) {
        setPendingSharedFile(shared);
        setScreen({ name: 'upload' });
        if (window.location.search.includes('shared=')) {
          window.history.replaceState({}, '', '/');
        }
      }
      setReady(true);
    })();
  }, [loadAllData]);

  const handleSaveFolder = async (folder: Folder) => {
    await saveFolder(folder);
    setFolders(await getAllFolders());
  };

  const handleDeleteFolder = async (folderId: string) => {
    await deleteFolder(folderId);
    await loadAllData();
  };

  const handleSaveSpeaker = async (speaker: Speaker) => {
    await saveSpeaker(speaker);
    setSpeakers(await getAllSpeakers());
  };

  const handleDeleteSpeaker = async (speakerId: string) => {
    await deleteSpeaker(speakerId);
    await loadAllData();
  };

  const handleUpdateSettings = async (
    partial: Partial<Omit<AppSettings, 'id'>>
  ) => {
    const updated = await saveSettings(partial);
    setSettings(updated);
  };

  if (!ready) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center text-sm text-[var(--text-muted)]">
        Đang tải dữ liệu...
      </div>
    );
  }

  const activePlayerMedia =
    screen.name === 'player'
      ? mediaList.find((m) => m.id === screen.mediaId) || null
      : null;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <OfflineIndicator />

      {noticeBanner && (
        <div className="fixed top-3 left-4 right-4 z-[90] max-w-md mx-auto rounded-[var(--radius-card)] bg-[var(--surface-2)] p-4 flex items-center gap-3">
          <p className="text-xs text-[var(--text)] leading-relaxed flex-1 pl-1">
            {noticeBanner}
          </p>
          <button
            type="button"
            onClick={() => setNoticeBanner(null)}
            className="min-h-[44px] px-4 rounded-full bg-[var(--accent)] text-[var(--on-accent)] text-xs font-semibold shrink-0 interactive-press"
          >
            Đóng
          </button>
        </div>
      )}

      {screen.name === 'library' && (
        <LibraryScreen
          mediaList={mediaList}
          folders={folders}
          speakers={speakers}
          allLines={allLines}
          onOpenMedia={(mediaId, initialSeekMs) =>
            setScreen({ name: 'player', mediaId, initialSeekMs })
          }
          onAddMedia={() => setScreen({ name: 'upload' })}
        />
      )}

      {screen.name === 'settings' && (
        <SettingsScreen
          settings={settings}
          mediaList={mediaList}
          allTakes={allTakes}
          onUpdateSettings={handleUpdateSettings}
          onOpenMedia={(mediaId) => setScreen({ name: 'player', mediaId })}
          onDataRestored={loadAllData}
        />
      )}

      {screen.name === 'upload' && (
        <UploadScreen
          settings={settings}
          folders={folders}
          speakers={speakers}
          initialSharedFile={pendingSharedFile}
          onConsumeSharedFile={() => setPendingSharedFile(null)}
          onSaveFolder={handleSaveFolder}
          onDeleteFolder={handleDeleteFolder}
          onSaveSpeaker={handleSaveSpeaker}
          onDeleteSpeaker={handleDeleteSpeaker}
          onComplete={async (savedMedia, notice) => {
            await loadAllData();
            if (notice) setNoticeBanner(notice);
            setScreen({ name: 'player', mediaId: savedMedia.id });
          }}
          onCancel={() => setScreen({ name: 'library' })}
        />
      )}

      {screen.name === 'player' && activePlayerMedia && (
        <PlayerScreen
          media={activePlayerMedia}
          initialSeekMs={screen.initialSeekMs}
          settings={settings}
          folders={folders}
          speakers={speakers}
          onUpdateSettings={handleUpdateSettings}
          onSaveFolder={handleSaveFolder}
          onDeleteFolder={handleDeleteFolder}
          onSaveSpeaker={handleSaveSpeaker}
          onDeleteSpeaker={handleDeleteSpeaker}
          onMediaUpdated={(updated) => {
            setMediaList((prev) =>
              prev.map((m) => (m.id === updated.id ? updated : m))
            );
          }}
          onMediaDeleted={async () => {
            await loadAllData();
            setScreen({ name: 'library' });
          }}
          onLinesChanged={async () => {
            setAllLines(await getAllLines());
            setAllTakes(await getAllTakes());
          }}
          onGoToSettings={() => setScreen({ name: 'settings' })}
          onBack={async () => {
            await loadAllData();
            setScreen({ name: 'library' });
          }}
        />
      )}

      {(screen.name === 'library' || screen.name === 'settings') && (
        <BottomNav
          activeTab={screen.name}
          onNavigateLibrary={() => setScreen({ name: 'library' })}
          onNavigateSettings={() => setScreen({ name: 'settings' })}
          onAddMedia={() => setScreen({ name: 'upload' })}
        />
      )}
    </div>
  );
}
