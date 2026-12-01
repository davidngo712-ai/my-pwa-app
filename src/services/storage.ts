import {
  AIProfile,
  AppSettings,
  DEFAULT_SETTINGS,
  Folder,
  MediaItem,
  Speaker,
  TakeItem,
  TranscriptLine,
  UNCATEGORIZED_FOLDER_ID,
  UNCATEGORIZED_FOLDER_NAME,
} from '../types';
import { roundMsToTenths } from '../utils/vietnamese';

export function normalizeTranscriptLine(line: TranscriptLine): TranscriptLine {
  const startMs = roundMsToTenths(line.startMs);
  const endMs = Math.max(startMs + 100, roundMsToTenths(line.endMs));
  return {
    ...line,
    startMs,
    endMs,
  };
}

export function migrateAppSettings(
  raw: Partial<AppSettings> | undefined | null
): AppSettings {
  const merged: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...(raw || {}),
    id: 'app_settings',
  };

  let profiles: AIProfile[] = Array.isArray(raw?.aiProfiles)
    ? raw!.aiProfiles
        .filter(
          (p): p is AIProfile =>
            Boolean(p) &&
            typeof p.id === 'string' &&
            (p.provider === 'groq' || p.provider === 'gemini')
        )
        .map((p) => ({
          ...p,
          name: p.name?.trim() || (p.provider === 'groq' ? 'Groq' : 'Gemini'),
          apiKey: (p.apiKey || '').trim(),
          selectedModel: (p.selectedModel || '').trim(),
          availableModels: Array.isArray(p.availableModels)
            ? p.availableModels.filter((m) => typeof m === 'string')
            : undefined,
          createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
        }))
    : [];

  // Chuyển đổi cấu hình cũ (aiEndpoint / aiApiKey / aiModel) sang cấu hình mới nếu có key
  const legacyKey = (raw?.aiApiKey || '').trim();
  if (profiles.length === 0 && legacyKey) {
    const legacyEndpoint = (raw?.aiEndpoint || '').toLowerCase();
    const legacyModel = (raw?.aiModel || '').trim();
    const isGemini =
      legacyEndpoint.includes('generativelanguage') ||
      legacyEndpoint.includes('gemini') ||
      legacyKey.startsWith('AIza') ||
      legacyModel.toLowerCase().includes('gemini');
    const provider = isGemini ? 'gemini' : 'groq';
    const migratedId = 'migrated_default';
    profiles = [
      {
        id: migratedId,
        name: provider === 'groq' ? 'Groq (đã chuyển)' : 'Gemini (đã chuyển)',
        provider,
        apiKey: legacyKey,
        selectedModel:
          legacyModel && legacyModel !== 'whisper-1'
            ? legacyModel
            : provider === 'groq'
            ? 'whisper-large-v3-turbo'
            : '',
        createdAt: Date.now(),
      },
    ];
    merged.defaultAIProfileId = migratedId;
  }

  merged.aiProfiles = profiles;

  if (
    merged.defaultAIProfileId &&
    !profiles.some((p) => p.id === merged.defaultAIProfileId)
  ) {
    merged.defaultAIProfileId = profiles[0]?.id ?? null;
  } else if (!merged.defaultAIProfileId && profiles.length > 0) {
    merged.defaultAIProfileId = profiles[0].id;
  }

  if (
    merged.lastUsedAIProfileId &&
    !profiles.some((p) => p.id === merged.lastUsedAIProfileId)
  ) {
    merged.lastUsedAIProfileId = null;
    merged.lastUsedAIModel = null;
  }

  return merged;
}

const DB_NAME = 'ngu-dieu-db';
const DB_VERSION = 1;
const SHARE_DB_NAME = 'ngu-dieu-share-db';

const STORES = {
  MEDIA: 'media',
  FOLDERS: 'folders',
  SPEAKERS: 'speakers',
  LINES: 'lines',
  TAKES: 'takes',
  SETTINGS: 'settings',
  BLOBS: 'blobs',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;
let opfsSupported: boolean | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.MEDIA)) {
        db.createObjectStore(STORES.MEDIA, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.FOLDERS)) {
        db.createObjectStore(STORES.FOLDERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.SPEAKERS)) {
        db.createObjectStore(STORES.SPEAKERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.LINES)) {
        const lineStore = db.createObjectStore(STORES.LINES, { keyPath: 'id' });
        lineStore.createIndex('by_mediaId', 'mediaId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.TAKES)) {
        const takeStore = db.createObjectStore(STORES.TAKES, { keyPath: 'id' });
        takeStore.createIndex('by_mediaId', 'mediaId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        db.createObjectStore(STORES.SETTINGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.BLOBS)) {
        db.createObjectStore(STORES.BLOBS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function checkOpfsAvailable(): Promise<boolean> {
  if (opfsSupported !== null) return opfsSupported;
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.getDirectory === 'function'
    ) {
      const root = await navigator.storage.getDirectory();
      const testHandle = await root.getFileHandle('__opfs_probe__', {
        create: true,
      });
      if (typeof testHandle.createWritable === 'function') {
        await root.removeEntry('__opfs_probe__').catch(() => {});
        opfsSupported = true;
        return true;
      }
      await root.removeEntry('__opfs_probe__').catch(() => {});
    }
  } catch {
    // Fallback to IndexedDB Blob store
  }
  opfsSupported = false;
  return false;
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbTxDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function initStorage(): Promise<void> {
  // Yêu cầu lưu trữ bền vững để trình duyệt không tự xóa
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      await navigator.storage.persist();
    }
  } catch {
    // Không chặn nếu trình duyệt không hỗ trợ
  }

  const db = await openDatabase();
  const tx = db.transaction([STORES.FOLDERS, STORES.SETTINGS], 'readwrite');
  const folderStore = tx.objectStore(STORES.FOLDERS);
  const existingDefault = await idbReq(folderStore.get(UNCATEGORIZED_FOLDER_ID));
  if (!existingDefault) {
    const defaultFolder: Folder = {
      id: UNCATEGORIZED_FOLDER_ID,
      name: UNCATEGORIZED_FOLDER_NAME,
      createdAt: 0,
    };
    folderStore.put(defaultFolder);
  }

  const settingsStore = tx.objectStore(STORES.SETTINGS);
  const existingSettings = await idbReq<AppSettings | undefined>(
    settingsStore.get('app_settings')
  );
  if (!existingSettings) {
    settingsStore.put(DEFAULT_SETTINGS);
  } else {
    settingsStore.put(migrateAppSettings(existingSettings));
  }
  await idbTxDone(tx);
  await checkOpfsAvailable();
}

// ---------- BLOB STORAGE (OPFS with IDB Fallback) ----------

export function mediaBlobKey(mediaId: string): string {
  return `media_${mediaId}`;
}

export function thumbBlobKey(mediaId: string): string {
  return `thumb_${mediaId}`;
}

export function takeBlobKey(takeId: string): string {
  return `take_${takeId}`;
}

export async function saveBlob(key: string, blob: Blob): Promise<void> {
  const useOpfs = await checkOpfsAvailable();
  if (useOpfs) {
    try {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(key, { create: true });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return;
    } catch {
      // Fallback sang IndexedDB nếu OPFS lỗi ghi
    }
  }
  const db = await openDatabase();
  const tx = db.transaction(STORES.BLOBS, 'readwrite');
  tx.objectStore(STORES.BLOBS).put(blob, key);
  await idbTxDone(tx);
}

export async function loadBlob(key: string): Promise<Blob | null> {
  const useOpfs = await checkOpfsAvailable();
  if (useOpfs) {
    try {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(key);
      const file = await handle.getFile();
      return file;
    } catch {
      // Kiểm tra thêm trong IDB phòng trường hợp fallback trước đó
    }
  }
  const db = await openDatabase();
  const tx = db.transaction(STORES.BLOBS, 'readonly');
  const blob = await idbReq<Blob | undefined>(tx.objectStore(STORES.BLOBS).get(key));
  return blob || null;
}

export async function deleteBlob(key: string): Promise<void> {
  const useOpfs = await checkOpfsAvailable();
  if (useOpfs) {
    try {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(key);
    } catch {
      // Ignore if not found
    }
  }
  const db = await openDatabase();
  const tx = db.transaction(STORES.BLOBS, 'readwrite');
  tx.objectStore(STORES.BLOBS).delete(key);
  await idbTxDone(tx);
}

// ---------- SETTINGS ----------

export async function getSettings(): Promise<AppSettings> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.SETTINGS, 'readonly');
  const res = await idbReq<AppSettings | undefined>(
    tx.objectStore(STORES.SETTINGS).get('app_settings')
  );
  return migrateAppSettings(res);
}

export async function saveSettings(
  partial: Partial<Omit<AppSettings, 'id'>>
): Promise<AppSettings> {
  const current = await getSettings();
  const updated = migrateAppSettings({ ...current, ...partial, id: 'app_settings' });
  const db = await openDatabase();
  const tx = db.transaction(STORES.SETTINGS, 'readwrite');
  tx.objectStore(STORES.SETTINGS).put(updated);
  await idbTxDone(tx);
  return updated;
}

// ---------- FOLDERS ----------

export async function getAllFolders(): Promise<Folder[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.FOLDERS, 'readonly');
  const list = await idbReq<Folder[]>(tx.objectStore(STORES.FOLDERS).getAll());
  return list.sort((a, b) => {
    if (a.id === UNCATEGORIZED_FOLDER_ID) return -1;
    if (b.id === UNCATEGORIZED_FOLDER_ID) return 1;
    return a.createdAt - b.createdAt;
  });
}

export async function saveFolder(folder: Folder): Promise<void> {
  if (folder.id === UNCATEGORIZED_FOLDER_ID) {
    folder.name = UNCATEGORIZED_FOLDER_NAME;
  }
  const db = await openDatabase();
  const tx = db.transaction(STORES.FOLDERS, 'readwrite');
  tx.objectStore(STORES.FOLDERS).put(folder);
  await idbTxDone(tx);
}

export async function deleteFolder(folderId: string): Promise<void> {
  if (folderId === UNCATEGORIZED_FOLDER_ID) return;
  const db = await openDatabase();
  const tx = db.transaction([STORES.FOLDERS, STORES.MEDIA], 'readwrite');
  const mediaStore = tx.objectStore(STORES.MEDIA);
  const allMedia = await idbReq<MediaItem[]>(mediaStore.getAll());
  for (const item of allMedia) {
    if (item.folderId === folderId) {
      mediaStore.put({ ...item, folderId: UNCATEGORIZED_FOLDER_ID });
    }
  }
  tx.objectStore(STORES.FOLDERS).delete(folderId);
  await idbTxDone(tx);
}

// ---------- SPEAKERS ----------

export async function getAllSpeakers(): Promise<Speaker[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.SPEAKERS, 'readonly');
  const list = await idbReq<Speaker[]>(tx.objectStore(STORES.SPEAKERS).getAll());
  return list.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveSpeaker(speaker: Speaker): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.SPEAKERS, 'readwrite');
  tx.objectStore(STORES.SPEAKERS).put(speaker);
  await idbTxDone(tx);
}

export async function deleteSpeaker(speakerId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction([STORES.SPEAKERS, STORES.MEDIA], 'readwrite');
  const mediaStore = tx.objectStore(STORES.MEDIA);
  const allMedia = await idbReq<MediaItem[]>(mediaStore.getAll());
  for (const item of allMedia) {
    if (item.speakerIds.includes(speakerId)) {
      mediaStore.put({
        ...item,
        speakerIds: item.speakerIds.filter((id) => id !== speakerId),
      });
    }
  }
  tx.objectStore(STORES.SPEAKERS).delete(speakerId);
  await idbTxDone(tx);
}

// ---------- MEDIA ----------

export async function getAllMedia(): Promise<MediaItem[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.MEDIA, 'readonly');
  const list = await idbReq<MediaItem[]>(tx.objectStore(STORES.MEDIA).getAll());
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getMediaById(id: string): Promise<MediaItem | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.MEDIA, 'readonly');
  const item = await idbReq<MediaItem | undefined>(
    tx.objectStore(STORES.MEDIA).get(id)
  );
  return item || null;
}

export async function saveMedia(item: MediaItem): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.MEDIA, 'readwrite');
  tx.objectStore(STORES.MEDIA).put(item);
  await idbTxDone(tx);
}

export async function deleteMedia(mediaId: string): Promise<void> {
  const [lines, takes] = await Promise.all([
    getLinesByMediaId(mediaId),
    getTakesByMediaId(mediaId),
  ]);

  const db = await openDatabase();
  const tx = db.transaction(
    [STORES.MEDIA, STORES.LINES, STORES.TAKES],
    'readwrite'
  );
  tx.objectStore(STORES.MEDIA).delete(mediaId);
  const lineStore = tx.objectStore(STORES.LINES);
  for (const l of lines) {
    lineStore.delete(l.id);
  }
  const takeStore = tx.objectStore(STORES.TAKES);
  for (const t of takes) {
    takeStore.delete(t.id);
  }
  await idbTxDone(tx);

  await Promise.all([
    deleteBlob(mediaBlobKey(mediaId)),
    deleteBlob(thumbBlobKey(mediaId)),
    ...takes.map((t) => deleteBlob(takeBlobKey(t.id))),
  ]);
}

// ---------- TRANSCRIPT LINES ----------

export async function getAllLines(): Promise<TranscriptLine[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.LINES, 'readonly');
  const list = await idbReq<TranscriptLine[]>(
    tx.objectStore(STORES.LINES).getAll()
  );
  return list.map(normalizeTranscriptLine);
}

export async function getLinesByMediaId(
  mediaId: string
): Promise<TranscriptLine[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.LINES, 'readonly');
  const index = tx.objectStore(STORES.LINES).index('by_mediaId');
  const list = await idbReq<TranscriptLine[]>(index.getAll(mediaId));
  return list
    .map(normalizeTranscriptLine)
    .sort((a, b) => a.startMs - b.startMs);
}

export async function saveLine(line: TranscriptLine): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.LINES, 'readwrite');
  tx.objectStore(STORES.LINES).put(normalizeTranscriptLine(line));
  await idbTxDone(tx);
}

export async function replaceLinesForMedia(
  mediaId: string,
  newLines: TranscriptLine[]
): Promise<void> {
  const existing = await getLinesByMediaId(mediaId);
  const db = await openDatabase();
  const tx = db.transaction(STORES.LINES, 'readwrite');
  const store = tx.objectStore(STORES.LINES);
  for (const old of existing) {
    store.delete(old.id);
  }
  for (const line of newLines) {
    store.put(normalizeTranscriptLine(line));
  }
  await idbTxDone(tx);
}

export async function deleteLine(lineId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.LINES, 'readwrite');
  tx.objectStore(STORES.LINES).delete(lineId);
  await idbTxDone(tx);
}

// ---------- RECORDING TAKES ----------

export async function getAllTakes(): Promise<TakeItem[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.TAKES, 'readonly');
  return idbReq<TakeItem[]>(tx.objectStore(STORES.TAKES).getAll());
}

export async function getTakesByMediaId(mediaId: string): Promise<TakeItem[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.TAKES, 'readonly');
  const index = tx.objectStore(STORES.TAKES).index('by_mediaId');
  const list = await idbReq<TakeItem[]>(index.getAll(mediaId));
  return list.sort((a, b) => a.startMs - b.startMs);
}

export async function saveTake(take: TakeItem, audioBlob: Blob): Promise<void> {
  await saveBlob(takeBlobKey(take.id), audioBlob);
  const db = await openDatabase();
  const tx = db.transaction(STORES.TAKES, 'readwrite');
  tx.objectStore(STORES.TAKES).put(take);
  await idbTxDone(tx);
}

export async function updateTakeMetadata(take: TakeItem): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.TAKES, 'readwrite');
  tx.objectStore(STORES.TAKES).put(take);
  await idbTxDone(tx);
}

export async function deleteTake(takeId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.TAKES, 'readwrite');
  tx.objectStore(STORES.TAKES).delete(takeId);
  await idbTxDone(tx);
  await deleteBlob(takeBlobKey(takeId));
}

// ---------- STORAGE ESTIMATE & CLEAR ----------

export async function getStorageStats(): Promise<{
  usedBytes: number;
  quotaBytes: number;
  percentUsed: number;
}> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.estimate === 'function'
  ) {
    try {
      const est = await navigator.storage.estimate();
      const used = est.usage || 0;
      const quota = est.quota || 0;
      const pct = quota > 0 ? Math.min(100, (used / quota) * 100) : 0;
      return { usedBytes: used, quotaBytes: quota, percentUsed: pct };
    } catch {
      // ignore
    }
  }
  return { usedBytes: 0, quotaBytes: 0, percentUsed: 0 };
}

export async function hasEnoughStorageSpace(
  requiredBytes: number
): Promise<{ ok: boolean; availableBytes: number }> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.estimate === 'function'
  ) {
    try {
      const est = await navigator.storage.estimate();
      if (est.quota && est.usage !== undefined) {
        const available = est.quota - est.usage;
        // Giữ dư tối thiểu 20MB an toàn
        return {
          ok: available > requiredBytes + 20 * 1024 * 1024,
          availableBytes: available,
        };
      }
    } catch {
      // ignore
    }
  }
  return { ok: true, availableBytes: Infinity };
}

// ---------- WEB SHARE TARGET PENDING FILE ----------

export async function popPendingSharedFile(): Promise<{
  file: File;
  title: string;
} | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(SHARE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('shared')) {
          req.result.createObjectStore('shared');
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('shared', 'readwrite');
        const store = tx.objectStore('shared');
        const getReq = store.get('pending');
        getReq.onsuccess = () => {
          const val = getReq.result as
            | { file?: Blob; title?: string; receivedAt?: number }
            | undefined;
          if (val && val.file) {
            store.delete('pending');
            const f =
              val.file instanceof File
                ? val.file
                : new File([val.file], val.title || 'video-chia-se.mp4', {
                    type: val.file.type || 'video/mp4',
                  });
            resolve({ file: f, title: val.title || '' });
          } else {
            resolve(null);
          }
          db.close();
        };
        getReq.onerror = () => {
          db.close();
          resolve(null);
        };
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
