import React from 'react';
import { AudioLines } from 'lucide-react';

export const AudioArtwork: React.FC<{ compact?: boolean }> = ({
  compact = false,
}) => {
  return (
    <div className="w-full h-full bg-[var(--surface-2)] flex flex-col items-center justify-center relative overflow-hidden">
      <div className="flex items-center gap-1.5">
        <span className="w-1.5 h-4 rounded-full bg-[var(--text)]/30" />
        <span className="w-1.5 h-8 rounded-full bg-[var(--text)]/65" />
        <span className="w-1.5 h-11 rounded-full bg-[var(--text)]" />
        <span className="w-1.5 h-7 rounded-full bg-[var(--text)]/65" />
        <span className="w-1.5 h-3.5 rounded-full bg-[var(--text)]/30" />
      </div>
      {!compact && (
        <div className="mt-2.5 flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
          <AudioLines className="w-3.5 h-3.5 text-[var(--text)]" strokeWidth={1.75} />
          <span>Âm thanh</span>
        </div>
      )}
    </div>
  );
};
