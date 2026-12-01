export type MediaType = 'video' | 'audio';

export type QualityOption =
  | '360p'
  | '480p'
  | '720p'
  | '1080p'
  | 'original'
  | 'audio';

export type VideoFrameSize = 'small' | 'medium' | 'large';

export type AIProvider = 'groq' | 'gemini';

export interface AIProfile {
  id: string;
  name: string;
  provider: AIProvider;
  apiKey: string;
  selectedModel: string;
  availableModels?: string[];
  createdAt: number;
}

export interface MediaItem {
  id: string;
  type: MediaType;
  title: string;
  folderId: string;
  speakerIds: string[];
  note: string;
  durationMs: number;
  sizeBytes: number;
  savedQuality: QualityOption;
  createdAt: number;
  hasThumbnail: boolean;
  fileMimeType: string;
  fileExt: string;
}

export interface Folder {
  id: string;
  name: string;
  createdAt: number;
}

export interface Speaker {
  id: string;
  name: string;
  createdAt: number;
}

export interface TranscriptLine {
  id: string;
  mediaId: string;
  text: string;
  startMs: number;
  endMs: number;
}

export interface TakeItem {
  id: string;
  mediaId: string;
  startMs: number;
  durationMs: number;
  originalDurationMs?: number;
  trimStartMs?: number;
  trimEndMs?: number;
  fileMimeType: string;
  sizeBytes: number;
  createdAt: number;
}

export interface AppSettings {
  id: 'app_settings';
  defaultQuality: QualityOption;
  videoFrameSize: VideoFrameSize;
  aiProfiles: AIProfile[];
  defaultAIProfileId: string | null;
  lastUsedAIProfileId: string | null;
  lastUsedAIModel: string | null;
  aiLanguage: string;
  headphoneTipShown: boolean;
  // Các trường cũ giữ tùy chọn để tương thích ngược khi chuyển đổi dữ liệu
  aiEndpoint?: string;
  aiApiKey?: string;
  aiModel?: string;
}

export interface FilterState {
  folderId: string; // 'all' or folder.id
  speakerIds: string[]; // empty = all
  sortOrder: 'newest' | 'oldest';
  mediaType: 'all' | 'video' | 'audio';
}

export const UNCATEGORIZED_FOLDER_ID = 'uncategorized';
export const UNCATEGORIZED_FOLDER_NAME = 'Chưa phân loại';

export const DEFAULT_FILTER_STATE: FilterState = {
  folderId: 'all',
  speakerIds: [],
  sortOrder: 'newest',
  mediaType: 'all',
};

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'app_settings',
  defaultQuality: '480p',
  videoFrameSize: 'medium',
  aiProfiles: [],
  defaultAIProfileId: null,
  lastUsedAIProfileId: null,
  lastUsedAIModel: null,
  aiLanguage: 'auto',
  headphoneTipShown: false,
};

export const QUALITY_LABELS: Record<QualityOption, string> = {
  '360p': '360p (Nhẹ nhất)',
  '480p': '480p (Cân bằng)',
  '720p': '720p (Rõ nét)',
  '1080p': '1080p (HD)',
  original: 'Chất lượng gốc',
  audio: 'Chỉ lưu âm thanh',
};

export const PLAYBACK_SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export const AI_LANGUAGES = [
  { code: 'auto', label: 'Tự động nhận diện' },
  { code: 'en', label: 'Tiếng Anh (English)' },
  { code: 'vi', label: 'Tiếng Việt' },
  { code: 'ja', label: 'Tiếng Nhật (日本語)' },
  { code: 'ko', label: 'Tiếng Hàn (한국어)' },
  { code: 'zh', label: 'Tiếng Trung (中文)' },
  { code: 'fr', label: 'Tiếng Pháp (Français)' },
  { code: 'de', label: 'Tiếng Đức (Deutsch)' },
  { code: 'es', label: 'Tiếng Tây Ban Nha (Español)' },
];
