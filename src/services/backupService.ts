import JSZip from 'jszip';
import {
  AppSettings,
  Folder,
  MediaItem,
  Speaker,
  TakeItem,
  TranscriptLine,
} from '../types';
import {
  getAllFolders,
  getAllLines,
  getAllMedia,
  getAllSpeakers,
  getAllTakes,
  getSettings,
  loadBlob,
  mediaBlobKey,
  saveBlob,
  saveFolder,
  saveLine,
  saveMedia,
  saveSettings,
  saveSpeaker,
  saveTake,
  thumbBlobKey,
  takeBlobKey,
} from './storage';

interface BackupPayload {
  version: 1;
  exportedAt: number;
  includesMediaFiles: boolean;
  folders: Folder[];
  speakers: Speaker[];
  media: MediaItem[];
  lines: TranscriptLine[];
  takes: TakeItem[];
  settings: Partial<AppSettings>;
}

export async function exportBackupZip(
  includeMediaFiles: boolean,
  onProgress?: (msg: string) => void
): Promise<Blob> {
  onProgress?.('Đang thu thập dữ liệu...');
  const [folders, speakers, media, lines, takes, settings] = await Promise.all([
    getAllFolders(),
    getAllSpeakers(),
    getAllMedia(),
    getAllLines(),
    getAllTakes(),
    getSettings(),
  ]);

  const zip = new JSZip();
  const payload: BackupPayload = {
    version: 1,
    exportedAt: Date.now(),
    includesMediaFiles: includeMediaFiles,
    folders,
    speakers,
    media,
    lines,
    takes,
    settings: {
      defaultQuality: settings.defaultQuality,
      videoFrameSize: settings.videoFrameSize,
      aiLanguage: settings.aiLanguage,
      defaultAIProfileId: settings.defaultAIProfileId,
      lastUsedAIProfileId: settings.lastUsedAIProfileId,
      lastUsedAIModel: settings.lastUsedAIModel,
    },
  };

  zip.file('backup.json', JSON.stringify(payload, null, 2));

  // Luôn đính kèm bản ghi âm giọng người dùng
  const takesFolder = zip.folder('takes');
  for (let i = 0; i < takes.length; i++) {
    const t = takes[i];
    onProgress?.(`Đang nén bản ghi âm (${i + 1}/${takes.length})...`);
    const blob = await loadBlob(takeBlobKey(t.id));
    if (blob && takesFolder) {
      takesFolder.file(t.id, blob);
    }
  }

  // Đính kèm thumbnail và video/âm thanh gốc nếu người dùng chọn
  if (includeMediaFiles) {
    const mediaFolder = zip.folder('media');
    const thumbFolder = zip.folder('thumbnails');
    for (let i = 0; i < media.length; i++) {
      const m = media[i];
      onProgress?.(`Đang nén video/âm thanh (${i + 1}/${media.length})...`);
      const mBlob = await loadBlob(mediaBlobKey(m.id));
      if (mBlob && mediaFolder) {
        mediaFolder.file(m.id, mBlob);
      }
      if (m.hasThumbnail && thumbFolder) {
        const thBlob = await loadBlob(thumbBlobKey(m.id));
        if (thBlob) thumbFolder.file(m.id, thBlob);
      }
    }
  }

  onProgress?.('Đang đóng gói tệp sao lưu (.zip)...');
  return zip.generateAsync({ type: 'blob' });
}

export async function importBackupZip(
  file: File,
  onProgress?: (msg: string) => void
): Promise<{ importedMedia: number; importedTakes: number }> {
  onProgress?.('Đang đọc tệp sao lưu...');
  const zip = await JSZip.loadAsync(file);
  const jsonFile = zip.file('backup.json');
  if (!jsonFile) {
    throw new Error('Tệp sao lưu không hợp lệ (thiếu backup.json).');
  }

  const rawText = await jsonFile.async('string');
  const data = JSON.parse(rawText) as BackupPayload;
  if (!data || data.version !== 1) {
    throw new Error('Phiên bản sao lưu không được hỗ trợ.');
  }

  onProgress?.('Đang khôi phục thư mục và người nói...');
  for (const folder of data.folders || []) {
    await saveFolder(folder);
  }
  for (const speaker of data.speakers || []) {
    await saveSpeaker(speaker);
  }
  if (data.settings) {
    const {
      defaultQuality,
      videoFrameSize,
      aiLanguage,
      defaultAIProfileId,
      lastUsedAIProfileId,
      lastUsedAIModel,
    } = data.settings;
    await saveSettings({
      ...(defaultQuality ? { defaultQuality } : {}),
      ...(videoFrameSize ? { videoFrameSize } : {}),
      ...(aiLanguage ? { aiLanguage } : {}),
      ...(defaultAIProfileId !== undefined ? { defaultAIProfileId } : {}),
      ...(lastUsedAIProfileId !== undefined ? { lastUsedAIProfileId } : {}),
      ...(lastUsedAIModel !== undefined ? { lastUsedAIModel } : {}),
    });
  }

  let importedMedia = 0;
  for (let i = 0; i < (data.media || []).length; i++) {
    const m = data.media[i];
    onProgress?.(`Đang khôi phục mục (${i + 1}/${data.media.length})...`);
    const mEntry = zip.file(`media/${m.id}`);
    if (mEntry) {
      const blob = await mEntry.async('blob');
      await saveBlob(mediaBlobKey(m.id), blob);
      const thEntry = zip.file(`thumbnails/${m.id}`);
      if (thEntry) {
        const thBlob = await thEntry.async('blob');
        await saveBlob(thumbBlobKey(m.id), thBlob);
      }
      await saveMedia(m);
      importedMedia++;
    } else {
      // Kiểm tra xem media đã có sẵn trên máy chưa; nếu có thì cập nhật metadata
      const existingBlob = await loadBlob(mediaBlobKey(m.id));
      if (existingBlob) {
        await saveMedia(m);
        importedMedia++;
      }
    }
  }

  for (const line of data.lines || []) {
    await saveLine(line);
  }

  let importedTakes = 0;
  for (const take of data.takes || []) {
    const tEntry = zip.file(`takes/${take.id}`);
    if (tEntry) {
      const blob = await tEntry.async('blob');
      await saveTake(take, blob);
      importedTakes++;
    }
  }

  return { importedMedia, importedTakes };
}
