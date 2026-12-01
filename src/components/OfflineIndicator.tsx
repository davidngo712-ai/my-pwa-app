import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed top-3 right-4 z-50 flex items-center gap-2 rounded-full bg-[var(--surface-2)] px-3.5 py-2 text-xs font-medium text-[var(--text-muted)]">
      <WifiOff className="w-3.5 h-3.5 text-[var(--text)]" strokeWidth={1.75} />
      <span>Ngoại tuyến</span>
    </div>
  );
};
