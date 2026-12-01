import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  AI_LANGUAGES,
  AIProfile,
  AIProvider,
  AppSettings,
  MediaItem,
  QUALITY_LABELS,
  QualityOption,
  TakeItem,
} from '../types';
import {
  AI_PROVIDER_INFO,
  fetchAvailableModels,
  maskApiKey,
  testAIConnection,
} from '../services/aiTranscribe';
import { exportBackupZip, importBackupZip } from '../services/backupService';
import { getStorageStats } from '../services/storage';
import { formatBytes, generateId } from '../utils/vietnamese';
import { ConfirmModal } from '../components/ConfirmModal';
import { PWAInstallButton } from '../components/PWAInstallButton';
import {
  BottomSheet,
  CircleButton,
  OptionPickerSheet,
  PageHeader,
  PillButton,
  PillChip,
  PillInput,
  PillRow,
  PillSwitch,
  SurfaceCard,
} from '../components/ui';

interface SettingsScreenProps {
  settings: AppSettings;
  mediaList: MediaItem[];
  allTakes: TakeItem[];
  onUpdateSettings: (partial: Partial<Omit<AppSettings, 'id'>>) => Promise<void>;
  onOpenMedia: (mediaId: string) => void;
  onDataRestored: () => Promise<void>;
}

const QUALITY_OPTIONS: { value: QualityOption; label: string }[] = (
  ['360p', '480p', '720p', '1080p', 'original', 'audio'] as QualityOption[]
).map((q) => ({ value: q, label: QUALITY_LABELS[q] }));

const AI_LANGUAGE_OPTIONS = AI_LANGUAGES.map((l) => ({
  value: l.code,
  label: l.label,
}));

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  settings,
  mediaList,
  allTakes,
  onUpdateSettings,
  onOpenMedia,
  onDataRestored,
}) => {
  const [storageStats, setStorageStats] = useState({
    usedBytes: 0,
    quotaBytes: 0,
    percentUsed: 0,
  });

  const [showQualitySheet, setShowQualitySheet] = useState(false);
  const [showLanguageSheet, setShowLanguageSheet] = useState(false);

  // AI Profile Editor Sheet state
  const [profileSheetOpen, setProfileSheetOpen] = useState(false);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formProvider, setFormProvider] = useState<AIProvider>('groq');
  const [formApiKey, setFormApiKey] = useState('');
  const [formShowKey, setFormShowKey] = useState(false);
  const [formModel, setFormModel] = useState('');
  const [formModels, setFormModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [showModelPicker, setShowModelPicker] = useState(false);

  const [testingAI, setTestingAI] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [profilePendingDelete, setProfilePendingDelete] =
    useState<AIProfile | null>(null);

  const modelFetchAbortRef = useRef<AbortController | null>(null);
  const lastFetchedSigRef = useRef<string>('');

  // Backup state
  const [includeMediaInBackup, setIncludeMediaInBackup] = useState(true);
  const [backupBusyMsg, setBackupBusyMsg] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    getStorageStats().then(setStorageStats);
  }, [mediaList, allTakes]);

  const totalOriginalTakesBytes = useMemo(
    () => allTakes.reduce((sum, t) => sum + (t.sizeBytes || 0), 0),
    [allTakes]
  );

  const topHeavyMedia = useMemo(() => {
    const takeBytesByMedia = new Map<string, number>();
    for (const t of allTakes) {
      takeBytesByMedia.set(
        t.mediaId,
        (takeBytesByMedia.get(t.mediaId) || 0) + (t.sizeBytes || 0)
      );
    }
    return [...mediaList]
      .map((m) => ({
        media: m,
        totalBytes: m.sizeBytes + (takeBytesByMedia.get(m.id) || 0),
      }))
      .sort((a, b) => b.totalBytes - a.totalBytes)
      .slice(0, 10);
  }, [mediaList, allTakes]);

  const loadModelsForForm = async (
    provider: AIProvider,
    key: string,
    preferredModel = ''
  ) => {
    const trimmedKey = key.trim();
    if (!trimmedKey) {
      setFormModels([]);
      setModelsError(null);
      return;
    }

    modelFetchAbortRef.current?.abort();
    const controller = new AbortController();
    modelFetchAbortRef.current = controller;

    setLoadingModels(true);
    setModelsError(null);
    try {
      const list = await fetchAvailableModels(
        provider,
        trimmedKey,
        controller.signal
      );
      if (controller.signal.aborted) return;
      setFormModels(list);
      lastFetchedSigRef.current = `${provider}:${trimmedKey}`;
      setFormModel((prev) => {
        const candidate = preferredModel || prev;
        return list.includes(candidate) ? candidate : list[0] || '';
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setFormModels([]);
      setModelsError(
        err instanceof Error ? err.message : 'Không thể tải danh sách model.'
      );
    } finally {
      if (modelFetchAbortRef.current === controller) {
        setLoadingModels(false);
      }
    }
  };

  // Tự động tải danh sách model khi người dùng nhập key hoặc đổi nhà cung cấp
  useEffect(() => {
    if (!profileSheetOpen) return;
    const trimmed = formApiKey.trim();
    if (trimmed.length < 16) {
      setFormModels([]);
      setModelsError(null);
      return;
    }
    const sig = `${formProvider}:${trimmed}`;
    if (sig === lastFetchedSigRef.current && formModels.length > 0) {
      return;
    }

    const timer = window.setTimeout(() => {
      loadModelsForForm(formProvider, trimmed);
    }, 450);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileSheetOpen, formProvider, formApiKey]);

  const openAddProfile = () => {
    modelFetchAbortRef.current?.abort();
    lastFetchedSigRef.current = '';
    setEditingProfileId(null);
    setFormName('');
    setFormProvider('groq');
    setFormApiKey('');
    setFormShowKey(false);
    setFormModel('');
    setFormModels([]);
    setModelsError(null);
    setAiTestResult(null);
    setProfileSheetOpen(true);
  };

  const openEditProfile = (profile: AIProfile) => {
    modelFetchAbortRef.current?.abort();
    lastFetchedSigRef.current = '';
    setEditingProfileId(profile.id);
    setFormName(profile.name);
    setFormProvider(profile.provider);
    setFormApiKey(profile.apiKey);
    setFormShowKey(false);
    setFormModel(profile.selectedModel);
    setFormModels(profile.availableModels || []);
    setModelsError(null);
    setAiTestResult(null);
    setProfileSheetOpen(true);
    if (profile.apiKey.trim()) {
      loadModelsForForm(profile.provider, profile.apiKey, profile.selectedModel);
    }
  };

  const handleSaveProfile = async () => {
    const trimmedKey = formApiKey.trim();
    if (!trimmedKey || !formModel.trim()) return;

    const sameProviderCount = settings.aiProfiles.filter(
      (p) => p.provider === formProvider && p.id !== editingProfileId
    ).length;
    const defaultLabel =
      sameProviderCount > 0
        ? `${AI_PROVIDER_INFO[formProvider].label} #${sameProviderCount + 1}`
        : AI_PROVIDER_INFO[formProvider].label;

    const finalName = formName.trim() || defaultLabel;

    let nextProfiles: AIProfile[];
    let nextDefaultId = settings.defaultAIProfileId;

    if (editingProfileId) {
      nextProfiles = settings.aiProfiles.map((p) =>
        p.id === editingProfileId
          ? {
              ...p,
              name: finalName,
              provider: formProvider,
              apiKey: trimmedKey,
              selectedModel: formModel.trim(),
              availableModels: formModels.length > 0 ? formModels : p.availableModels,
            }
          : p
      );
    } else {
      const newProfile: AIProfile = {
        id: generateId('ai'),
        name: finalName,
        provider: formProvider,
        apiKey: trimmedKey,
        selectedModel: formModel.trim(),
        availableModels: formModels.length > 0 ? formModels : undefined,
        createdAt: Date.now(),
      };
      nextProfiles = [...settings.aiProfiles, newProfile];
      if (!nextDefaultId) {
        nextDefaultId = newProfile.id;
      }
    }

    await onUpdateSettings({
      aiProfiles: nextProfiles,
      defaultAIProfileId: nextDefaultId,
    });
    setProfileSheetOpen(false);
  };

  const handleDeleteProfile = async (profile: AIProfile) => {
    const nextProfiles = settings.aiProfiles.filter((p) => p.id !== profile.id);
    const nextDefault =
      settings.defaultAIProfileId === profile.id
        ? nextProfiles[0]?.id ?? null
        : settings.defaultAIProfileId;
    const nextLastProfile =
      settings.lastUsedAIProfileId === profile.id
        ? null
        : settings.lastUsedAIProfileId;
    const nextLastModel =
      settings.lastUsedAIProfileId === profile.id
        ? null
        : settings.lastUsedAIModel;

    await onUpdateSettings({
      aiProfiles: nextProfiles,
      defaultAIProfileId: nextDefault,
      lastUsedAIProfileId: nextLastProfile,
      lastUsedAIModel: nextLastModel,
    });
  };

  const handleSetDefaultProfile = async (profileId: string) => {
    await onUpdateSettings({ defaultAIProfileId: profileId });
  };

  const handleTestAI = async () => {
    setTestingAI(true);
    setAiTestResult(null);
    try {
      const res = await testAIConnection({
        provider: formProvider,
        apiKey: formApiKey,
        model: formModel,
        language: settings.aiLanguage,
      });
      setAiTestResult(res);
    } finally {
      setTestingAI(false);
    }
  };

  const handleExportBackup = async () => {
    setBackupNotice(null);
    setBackupBusyMsg('Đang tạo bản sao lưu...');
    try {
      const blob = await exportBackupZip(
        includeMediaInBackup,
        setBackupBusyMsg
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `luyen-ngu-dieu-backup-${dateStr}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupNotice({
        ok: true,
        message: 'Đã xuất tệp sao lưu thành công.',
      });
    } catch (err) {
      setBackupNotice({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Không thể xuất sao lưu.',
      });
    } finally {
      setBackupBusyMsg(null);
    }
  };

  const handleImportBackup = async (file: File) => {
    setBackupNotice(null);
    setBackupBusyMsg('Đang khôi phục dữ liệu...');
    try {
      const res = await importBackupZip(file, setBackupBusyMsg);
      await onDataRestored();
      setBackupNotice({
        ok: true,
        message: `Đã khôi phục ${res.importedMedia} mục và ${res.importedTakes} đoạn ghi âm.`,
      });
    } catch (err) {
      setBackupNotice({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Tệp sao lưu không hợp lệ.',
      });
    } finally {
      setBackupBusyMsg(null);
    }
  };

  const selectedLanguageLabel =
    AI_LANGUAGES.find((l) => l.code === settings.aiLanguage)?.label ||
    settings.aiLanguage;

  const modelPickerOptions = formModels.map((m) => ({
    value: m,
    label: m,
  }));

  return (
    <div className="min-h-screen bg-[var(--bg)] pb-32 pt-safe">
      <div className="max-w-xl mx-auto px-5 pt-6 space-y-5">
        <PageHeader
          title="Cài đặt"
          subtitle="Bộ nhớ, AI chép lời & sao lưu"
        />

        <PWAInstallButton variant="card" />

        {/* Thẻ Bộ nhớ nổi bật */}
        <SurfaceCard variant="accent" large className="space-y-5">
          <div>
            <p className="text-xs font-medium text-[var(--on-accent-muted)]">
              Bộ nhớ cục bộ
            </p>
            <div className="mt-1 flex items-baseline gap-2.5 flex-wrap">
              <span className="font-display font-bold text-[var(--text-stat)] tracking-[-0.03em] tabular-nums leading-none">
                {formatBytes(storageStats.usedBytes)}
              </span>
              {storageStats.quotaBytes > 0 && (
                <span className="text-xs font-medium text-[var(--on-accent-muted)] font-mono-num">
                  / {formatBytes(storageStats.quotaBytes)}
                </span>
              )}
            </div>
          </div>

          <div className="w-full h-3 rounded-full bg-[var(--on-accent-track)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--on-accent)] transition-all duration-300"
              style={{
                width: `${Math.min(
                  100,
                  Math.max(
                    storageStats.usedBytes > 0 ? 4 : 0,
                    storageStats.percentUsed
                  )
                )}%`,
              }}
            />
          </div>

          <div className="grid grid-cols-3 gap-3 pt-1">
            <div>
              <div className="font-display font-bold text-2xl tracking-[-0.03em] tabular-nums leading-none">
                {mediaList.length}
              </div>
              <div className="mt-1 text-xs text-[var(--on-accent-muted)]">
                Tệp media
              </div>
            </div>
            <div>
              <div className="font-display font-bold text-2xl tracking-[-0.03em] tabular-nums leading-none">
                {allTakes.length}
              </div>
              <div className="mt-1 text-xs text-[var(--on-accent-muted)]">
                Bản ghi ({formatBytes(totalOriginalTakesBytes)})
              </div>
            </div>
            <div>
              <div className="font-display font-bold text-2xl tracking-[-0.03em] tabular-nums leading-none">
                {Math.round(storageStats.percentUsed)}%
              </div>
              <div className="mt-1 text-xs text-[var(--on-accent-muted)]">
                Đã dùng
              </div>
            </div>
          </div>
        </SurfaceCard>

        <PillRow
          title="Chất lượng lưu mặc định"
          subtitle={QUALITY_LABELS[settings.defaultQuality]}
          onClick={() => setShowQualitySheet(true)}
        />

        {topHeavyMedia.length > 0 && (
          <section className="space-y-2.5 pt-1">
            <h2 className="text-xs font-medium text-[var(--text-muted)] px-2">
              Chiếm nhiều dung lượng nhất
            </h2>
            {topHeavyMedia.map(({ media, totalBytes }) => (
              <PillRow
                key={media.id}
                title={media.title}
                value={formatBytes(totalBytes)}
                onClick={() => onOpenMedia(media.id)}
              />
            ))}
          </section>
        )}

        {/* AI chép lời transcript (Đa cấu hình Groq & Gemini) */}
        <SurfaceCard className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Sparkles
                className="w-5 h-5 text-[var(--text)]"
                strokeWidth={1.75}
              />
              <h2 className="text-base font-semibold text-[var(--text)]">
                AI chép lời transcript
              </h2>
            </div>

            <CircleButton
              size="sm"
              variant="surface2"
              onClick={openAddProfile}
              aria-label="Thêm cấu hình AI"
              title="Thêm cấu hình AI"
            >
              <Plus className="w-4 h-4" strokeWidth={2} />
            </CircleButton>
          </div>

          {settings.aiProfiles.length === 0 ? (
            <div className="rounded-[var(--radius-media)] bg-[var(--surface-2)] p-4 text-center space-y-3">
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Chưa có cấu hình AI nào. Hỗ trợ Groq và Gemini — chỉ cần chọn nhà
                cung cấp và nhập API key.
              </p>
              <PillButton variant="primary" fullWidth onClick={openAddProfile}>
                <Plus className="w-4 h-4" strokeWidth={2} />
                Thêm cấu hình AI
              </PillButton>
            </div>
          ) : (
            <div className="space-y-2.5">
              {settings.aiProfiles.map((profile) => {
                const isDefault = profile.id === settings.defaultAIProfileId;
                return (
                  <div
                    key={profile.id}
                    className="rounded-[var(--radius-media)] bg-[var(--surface-2)] p-4 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[var(--text)] truncate">
                          {profile.name}
                        </span>
                        <span className="rounded-full bg-[var(--surface-3)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text)]">
                          {AI_PROVIDER_INFO[profile.provider].label}
                        </span>
                        {isDefault && (
                          <span className="rounded-full bg-[var(--accent)] text-[var(--on-accent)] px-2.5 py-0.5 text-[11px] font-semibold">
                            Mặc định
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-[var(--text-muted)] truncate font-mono-num">
                        {profile.selectedModel || 'Chưa chọn model'} ·{' '}
                        {maskApiKey(profile.apiKey)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!isDefault && (
                        <CircleButton
                          size="sm"
                          variant="surface"
                          onClick={() => handleSetDefaultProfile(profile.id)}
                          aria-label="Đặt làm mặc định"
                          title="Đặt làm mặc định"
                        >
                          <Star className="w-4 h-4" strokeWidth={1.75} />
                        </CircleButton>
                      )}
                      <CircleButton
                        size="sm"
                        variant="surface"
                        onClick={() => openEditProfile(profile)}
                        aria-label="Sửa cấu hình"
                        title="Sửa cấu hình"
                      >
                        <Pencil className="w-4 h-4" strokeWidth={1.75} />
                      </CircleButton>
                      <CircleButton
                        size="sm"
                        variant="danger"
                        onClick={() => setProfilePendingDelete(profile)}
                        aria-label="Xóa cấu hình"
                        title="Xóa cấu hình"
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                      </CircleButton>
                    </div>
                  </div>
                );
              })}

              <PillButton
                variant="secondary"
                fullWidth
                onClick={openAddProfile}
              >
                <Plus className="w-4 h-4" strokeWidth={1.75} />
                Thêm cấu hình khác
              </PillButton>
            </div>
          )}

          <PillRow
            title="Ngôn ngữ giọng nói"
            subtitle={selectedLanguageLabel}
            surface="surface2"
            onClick={() => setShowLanguageSheet(true)}
          />

          <p className="text-xs text-[var(--text-muted)] leading-relaxed px-1">
            Khóa API được lưu cục bộ trên máy của bạn và chỉ gửi trực tiếp tới
            nhà cung cấp đã chọn khi chép lời.
          </p>
        </SurfaceCard>

        {/* Sao lưu & Khôi phục */}
        <SurfaceCard className="space-y-4">
          <h2 className="text-base font-semibold text-[var(--text)]">
            Sao lưu &amp; Khôi phục
          </h2>
          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            Dữ liệu được lưu trên trình duyệt thiết bị này. Hãy xuất tệp sao lưu
            định kỳ để tránh mất dữ liệu khi đổi máy hoặc xóa dữ liệu Chrome.
          </p>

          <div className="flex items-center justify-between gap-3 py-1">
            <span className="text-sm font-medium text-[var(--text)]">
              Kèm file video/âm thanh khi xuất
            </span>
            <PillSwitch
              checked={includeMediaInBackup}
              onChange={() => setIncludeMediaInBackup((v) => !v)}
              ariaLabel="Kèm file video hoặc âm thanh khi xuất"
            />
          </div>

          <input
            ref={importInputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportBackup(f);
              e.target.value = '';
            }}
          />

          <div className="grid grid-cols-2 gap-3">
            <PillButton
              variant="secondary"
              disabled={!!backupBusyMsg}
              onClick={handleExportBackup}
            >
              <Download className="w-4 h-4" strokeWidth={1.75} />
              Xuất sao lưu
            </PillButton>

            <PillButton
              variant="secondary"
              disabled={!!backupBusyMsg}
              onClick={() => importInputRef.current?.click()}
            >
              <Upload className="w-4 h-4" strokeWidth={1.75} />
              Nhập sao lưu
            </PillButton>
          </div>

          {backupBusyMsg && (
            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
              <span>{backupBusyMsg}</span>
            </div>
          )}

          {backupNotice && (
            <div
              className={`rounded-[var(--radius-media)] p-4 text-xs bg-[var(--surface-2)] ${
                backupNotice.ok ? 'text-[var(--text)]' : 'text-[var(--danger)]'
              }`}
            >
              {backupNotice.message}
            </div>
          )}
        </SurfaceCard>
      </div>

      {/* Sheet Thêm / Sửa cấu hình AI */}
      <BottomSheet
        open={profileSheetOpen}
        onClose={() => {
          modelFetchAbortRef.current?.abort();
          setProfileSheetOpen(false);
        }}
        title={editingProfileId ? 'Sửa cấu hình AI' : 'Thêm cấu hình AI'}
        footer={
          <div className="flex items-center gap-3">
            <PillButton
              variant="secondary"
              className="flex-1"
              onClick={() => {
                modelFetchAbortRef.current?.abort();
                setProfileSheetOpen(false);
              }}
            >
              Hủy
            </PillButton>
            <PillButton
              variant="primary"
              className="flex-1"
              disabled={!formApiKey.trim() || !formModel.trim()}
              onClick={handleSaveProfile}
            >
              Lưu cấu hình
            </PillButton>
          </div>
        }
      >
        <div className="space-y-4 pb-1">
          <div>
            <label className="block text-xs font-medium text-[var(--text-muted)] mb-1.5 px-1">
              Tên gợi nhớ
            </label>
            <PillInput
              type="text"
              surface="surface2"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder={`Ví dụ: ${AI_PROVIDER_INFO[formProvider].label} cá nhân`}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-muted)] mb-1.5 px-1">
              Nhà cung cấp
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              {(['groq', 'gemini'] as AIProvider[]).map((prov) => (
                <PillChip
                  key={prov}
                  active={formProvider === prov}
                  onClick={() => {
                    if (prov === formProvider) return;
                    setFormProvider(prov);
                    setFormModels([]);
                    setFormModel('');
                    setModelsError(null);
                    setAiTestResult(null);
                    lastFetchedSigRef.current = '';
                  }}
                  className={
                    formProvider === prov
                      ? ''
                      : 'bg-[var(--surface-2)] hover:bg-[var(--surface-3)]'
                  }
                >
                  {AI_PROVIDER_INFO[prov].label}
                </PillChip>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between px-1 mb-1.5">
              <label className="text-xs font-medium text-[var(--text-muted)]">
                API Key
              </label>
              <span className="text-[11px] text-[var(--text-muted)]">
                {AI_PROVIDER_INFO[formProvider].keyHint}
              </span>
            </div>
            <div className="relative flex items-center">
              <PillInput
                type={formShowKey ? 'text' : 'password'}
                surface="surface2"
                value={formApiKey}
                onChange={(e) => {
                  setFormApiKey(e.target.value);
                  setAiTestResult(null);
                }}
                placeholder={AI_PROVIDER_INFO[formProvider].keyPlaceholder}
                className="pr-12"
              />
              <CircleButton
                size="sm"
                variant="surface2"
                onClick={() => setFormShowKey((v) => !v)}
                className="absolute right-0.5"
                aria-label={formShowKey ? 'Ẩn API key' : 'Hiện API key'}
              >
                {formShowKey ? (
                  <EyeOff className="w-4 h-4" strokeWidth={1.75} />
                ) : (
                  <Eye className="w-4 h-4" strokeWidth={1.75} />
                )}
              </CircleButton>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <label className="text-xs font-medium text-[var(--text-muted)]">
                Model chép lời
              </label>
              {formApiKey.trim().length > 0 && (
                <button
                  type="button"
                  disabled={loadingModels}
                  onClick={() => loadModelsForForm(formProvider, formApiKey)}
                  className="text-xs font-medium text-[var(--text)] flex items-center gap-1 hover:opacity-80 disabled:opacity-40"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      loadingModels ? 'animate-spin' : ''
                    }`}
                  />
                  Tải lại
                </button>
              )}
            </div>

            <PillRow
              title={
                loadingModels
                  ? 'Đang tải danh sách model...'
                  : formModel || 'Chọn model khả dụng'
              }
              subtitle={
                formModels.length > 0
                  ? `${formModels.length} model hỗ trợ chép lời`
                  : 'Nhập API key để tự động tải danh sách model'
              }
              surface="surface2"
              onClick={
                formModels.length > 0 && !loadingModels
                  ? () => setShowModelPicker(true)
                  : undefined
              }
            />

            {modelsError && (
              <p className="text-xs text-[var(--danger)] px-1 leading-relaxed">
                {modelsError}
              </p>
            )}
          </div>

          <PillButton
            variant="secondary"
            fullWidth
            disabled={testingAI || loadingModels || !formApiKey.trim() || !formModel.trim()}
            onClick={handleTestAI}
          >
            {testingAI && <Loader2 className="w-4 h-4 animate-spin" />}
            Kiểm tra kết nối (chép lời thử)
          </PillButton>

          {aiTestResult && (
            <div
              className={`rounded-[var(--radius-media)] p-4 text-xs flex items-start gap-2.5 bg-[var(--surface-2)] ${
                aiTestResult.ok ? 'text-[var(--text)]' : 'text-[var(--danger)]'
              }`}
            >
              {aiTestResult.ok ? (
                <CheckCircle2
                  className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5"
                  strokeWidth={1.75}
                />
              ) : (
                <XCircle
                  className="w-4 h-4 text-[var(--danger)] shrink-0 mt-0.5"
                  strokeWidth={1.75}
                />
              )}
              <span className="leading-relaxed">{aiTestResult.message}</span>
            </div>
          )}
        </div>
      </BottomSheet>

      <OptionPickerSheet
        open={showModelPicker}
        title={`Chọn model ${AI_PROVIDER_INFO[formProvider].label}`}
        options={modelPickerOptions}
        selectedValue={formModel}
        onSelect={(val) => {
          setFormModel(val);
          setAiTestResult(null);
        }}
        onClose={() => setShowModelPicker(false)}
      />

      <OptionPickerSheet
        open={showQualitySheet}
        title="Chất lượng mặc định"
        options={QUALITY_OPTIONS}
        selectedValue={settings.defaultQuality}
        onSelect={(val) => onUpdateSettings({ defaultQuality: val })}
        onClose={() => setShowQualitySheet(false)}
      />

      <OptionPickerSheet
        open={showLanguageSheet}
        title="Ngôn ngữ giọng nói"
        options={AI_LANGUAGE_OPTIONS}
        selectedValue={settings.aiLanguage}
        onSelect={(val) => onUpdateSettings({ aiLanguage: val })}
        onClose={() => setShowLanguageSheet(false)}
      />

      <ConfirmModal
        open={profilePendingDelete !== null}
        danger
        title="Xóa cấu hình AI?"
        message={
          profilePendingDelete
            ? `Cấu hình "${profilePendingDelete.name}" (${
                AI_PROVIDER_INFO[profilePendingDelete.provider].label
              }) sẽ bị xóa khỏi thiết bị.`
            : ''
        }
        confirmLabel="Xóa cấu hình"
        onCancel={() => setProfilePendingDelete(null)}
        onConfirm={async () => {
          if (profilePendingDelete) {
            await handleDeleteProfile(profilePendingDelete);
          }
          setProfilePendingDelete(null);
        }}
      />
    </div>
  );
};
