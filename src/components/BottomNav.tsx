import React from 'react';
import { Library, Plus, Settings } from 'lucide-react';
import { CircleButton } from './ui';

interface BottomNavProps {
  activeTab: 'library' | 'settings';
  onNavigateLibrary: () => void;
  onNavigateSettings: () => void;
  onAddMedia: () => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onNavigateLibrary,
  onNavigateSettings,
  onAddMedia,
}) => {
  return (
    <nav
      aria-label="Điều hướng chính"
      className="pointer-events-none fixed bottom-0 left-0 right-0 z-40"
    >
      <div className="bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/85 to-transparent pt-10 pb-5 pb-safe px-5">
        <div className="pointer-events-auto max-w-xs mx-auto flex items-center justify-center gap-5">
          <CircleButton
            size="md"
            variant={activeTab === 'library' ? 'accent' : 'surface'}
            onClick={onNavigateLibrary}
            aria-label="Thư viện"
            aria-current={activeTab === 'library' ? 'page' : undefined}
          >
            <Library className="w-5 h-5" strokeWidth={1.75} />
          </CircleButton>

          <CircleButton
            size="lg"
            variant="surface"
            onClick={onAddMedia}
            aria-label="Thêm video"
            className="w-[60px] h-[60px] min-w-[60px] min-h-[60px]"
          >
            <Plus className="w-6 h-6" strokeWidth={1.85} />
          </CircleButton>

          <CircleButton
            size="md"
            variant={activeTab === 'settings' ? 'accent' : 'surface'}
            onClick={onNavigateSettings}
            aria-label="Cài đặt"
            aria-current={activeTab === 'settings' ? 'page' : undefined}
          >
            <Settings className="w-5 h-5" strokeWidth={1.75} />
          </CircleButton>
        </div>
      </div>
    </nav>
  );
};
