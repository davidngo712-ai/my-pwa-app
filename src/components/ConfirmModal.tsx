import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { CenterDialog, PillButton } from './ui';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  message,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  danger = false,
  onConfirm,
  onCancel,
}) => {
  return (
    <CenterDialog open={open} onClose={onCancel} zIndexClass="z-[100]">
      <div className="flex items-start gap-3.5">
        {danger && (
          <div className="shrink-0 w-11 h-11 rounded-full bg-[var(--surface-2)] text-[var(--danger)] flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" strokeWidth={1.75} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="font-display font-light text-xl text-[var(--text)] leading-snug">
            {title}
          </h3>
          <p className="mt-2 text-sm text-[var(--text-muted)] leading-relaxed">
            {message}
          </p>
        </div>
      </div>

      <div className="mt-6 flex items-center gap-3">
        <PillButton
          variant="secondary"
          className="flex-1"
          onClick={onCancel}
        >
          {cancelLabel}
        </PillButton>
        <PillButton
          variant={danger ? 'danger' : 'primary'}
          className="flex-1"
          onClick={onConfirm}
        >
          {confirmLabel}
        </PillButton>
      </div>
    </CenterDialog>
  );
};
