import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { CenterDialog, PillButton, PillChip } from './ui';

export const PWAInstallButton: React.FC<{ variant?: 'compact' | 'card' }> = ({
  variant = 'compact',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    if (variant === 'card') {
      return (
        <PillButton
          variant="primary"
          fullWidth
          trailingArrow
          subtitle="Dùng mượt mà và mở nhanh ngoại tuyến"
          onClick={install}
        >
          Cài ứng dụng lên màn hình chính
        </PillButton>
      );
    }
    return (
      <PillChip onClick={install}>
        <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
        <span>Cài app</span>
      </PillChip>
    );
  }

  if (isIOS) {
    return (
      <>
        {variant === 'card' ? (
          <PillButton
            variant="surface"
            fullWidth
            trailingArrow
            subtitle="Hướng dẫn thêm vào màn hình chính iOS"
            onClick={() => setShowIOSGuide(true)}
          >
            Cài ứng dụng lên màn hình chính
          </PillButton>
        ) : (
          <PillChip onClick={() => setShowIOSGuide(true)}>
            <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Cài app</span>
          </PillChip>
        )}

        <CenterDialog open={showIOSGuide} onClose={() => setShowIOSGuide(false)}>
          <h3 className="font-display font-light text-[var(--text-sheet-title)] text-[var(--text)] leading-tight">
            Cài lên màn hình chính
          </h3>
          <p className="mt-3 text-sm text-[var(--text-muted)] leading-relaxed">
            1. Nhấn nút <strong className="text-[var(--text)]">Chia sẻ</strong> trên
            thanh công cụ trình duyệt.
            <br />
            2. Cuộn xuống và chọn{' '}
            <strong className="text-[var(--text)]">Thêm vào MH chính</strong>.
          </p>
          <div className="mt-6">
            <PillButton
              variant="primary"
              fullWidth
              onClick={() => setShowIOSGuide(false)}
            >
              Đã hiểu
            </PillButton>
          </div>
        </CenterDialog>
      </>
    );
  }

  return null;
};
