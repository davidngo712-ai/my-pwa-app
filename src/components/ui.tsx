import React, { useEffect } from 'react';
import { ArrowLeft, Check, ChevronRight, X } from 'lucide-react';

/* ---------- CircleButton & BackButton ---------- */

type CircleVariant =
  | 'surface'
  | 'surface2'
  | 'accent'
  | 'danger'
  | 'danger-active';

type CircleSize = 'sm' | 'md' | 'lg' | 'xl';

const CIRCLE_SIZE_CLASS: Record<CircleSize, string> = {
  sm: 'w-11 h-11 min-w-[44px] min-h-[44px]',
  md: 'w-12 h-12 min-w-[48px] min-h-[48px]',
  lg: 'w-14 h-14 min-w-[56px] min-h-[56px]',
  xl: 'w-[72px] h-[72px] min-w-[72px] min-h-[72px]',
};

const CIRCLE_VARIANT_CLASS: Record<CircleVariant, string> = {
  surface: 'bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)]',
  surface2:
    'bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--surface-3)]',
  accent:
    'bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)]',
  danger: 'bg-[var(--surface-2)] text-[var(--danger)] hover:bg-[var(--surface-3)]',
  'danger-active': 'bg-[var(--danger)] text-[var(--on-danger)]',
};

interface CircleButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: CircleVariant;
  size?: CircleSize;
}

export const CircleButton: React.FC<CircleButtonProps> = ({
  variant = 'surface',
  size = 'sm',
  className = '',
  type = 'button',
  children,
  ...rest
}) => {
  return (
    <button
      type={type}
      className={`rounded-full flex items-center justify-center shrink-0 interactive-press disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${CIRCLE_SIZE_CLASS[size]} ${CIRCLE_VARIANT_CLASS[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};

interface BackButtonProps {
  onClick: () => void;
  ariaLabel?: string;
  variant?: CircleVariant;
}

export const BackButton: React.FC<BackButtonProps> = ({
  onClick,
  ariaLabel = 'Quay lại',
  variant = 'surface',
}) => (
  <CircleButton variant={variant} size="sm" onClick={onClick} aria-label={ariaLabel}>
    <ArrowLeft className="w-5 h-5" strokeWidth={1.75} />
  </CircleButton>
);

/* ---------- PageHeader ---------- */

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightSlot?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  onBack,
  rightSlot,
}) => {
  return (
    <header className="mb-6">
      {(onBack || rightSlot) && (
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>{onBack && <BackButton onClick={onBack} />}</div>
          <div>{rightSlot}</div>
        </div>
      )}
      <h1 className="font-display font-light text-[var(--text-display)] leading-[1.08] tracking-[-0.02em] text-[var(--text)] [text-wrap:balance]">
        {title}
      </h1>
      {subtitle && (
        <p className="mt-1.5 text-sm font-medium text-[var(--text-muted)]">
          {subtitle}
        </p>
      )}
    </header>
  );
};

/* ---------- PillButton ---------- */

type PillButtonVariant = 'primary' | 'secondary' | 'surface' | 'danger';

const PILL_BTN_VARIANT: Record<PillButtonVariant, string> = {
  primary:
    'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] font-semibold',
  secondary:
    'bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[var(--text)] font-medium',
  surface:
    'bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--text)] font-medium',
  danger:
    'bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[var(--danger)] font-semibold',
};

interface PillButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: PillButtonVariant;
  subtitle?: string;
  trailingArrow?: boolean;
  fullWidth?: boolean;
}

export const PillButton = React.forwardRef<HTMLButtonElement, PillButtonProps>(
  (
    {
      variant = 'primary',
      subtitle,
      trailingArrow = false,
      fullWidth = false,
      className = '',
      type = 'button',
      children,
      ...rest
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        className={`rounded-full min-h-[48px] px-5 py-2.5 flex items-center ${
          trailingArrow ? 'justify-between' : 'justify-center'
        } gap-2.5 text-sm interactive-press disabled:opacity-40 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
          fullWidth ? 'w-full' : ''
        } ${PILL_BTN_VARIANT[variant]} ${className}`}
        {...rest}
      >
        {subtitle ? (
          <span className="flex flex-col items-start text-left min-w-0">
            <span className="truncate leading-tight">{children}</span>
            <span
              className={`text-xs font-normal mt-0.5 truncate ${
                variant === 'primary'
                  ? 'text-[var(--on-accent-muted)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              {subtitle}
            </span>
          </span>
        ) : (
          <span className="flex items-center justify-center gap-2 min-w-0">
            {children}
          </span>
        )}
        {trailingArrow && (
          <span
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
              variant === 'primary'
                ? 'bg-[var(--on-accent)] text-[var(--accent)]'
                : 'bg-[var(--surface-3)] text-[var(--text)]'
            }`}
          >
            <ChevronRight className="w-4 h-4" strokeWidth={2} />
          </span>
        )}
      </button>
    );
  }
);
PillButton.displayName = 'PillButton';

/* ---------- PillChip ---------- */

interface PillChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
}

export const PillChip: React.FC<PillChipProps> = ({
  active = false,
  className = '',
  type = 'button',
  children,
  ...rest
}) => (
  <button
    type={type}
    className={`rounded-full min-h-[44px] px-4 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap interactive-press disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
      active
        ? 'bg-[var(--accent)] text-[var(--on-accent)]'
        : 'bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)]'
    } ${className}`}
    {...rest}
  >
    {children}
  </button>
);

/* ---------- SurfaceCard ---------- */

type CardVariant = 'surface' | 'surface2' | 'accent';

const CARD_VARIANT: Record<CardVariant, string> = {
  surface: 'bg-[var(--surface)] text-[var(--text)]',
  surface2: 'bg-[var(--surface-2)] text-[var(--text)]',
  accent: 'bg-[var(--accent)] text-[var(--on-accent)]',
};

interface SurfaceCardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  large?: boolean;
}

export const SurfaceCard: React.FC<SurfaceCardProps> = ({
  variant = 'surface',
  large = false,
  className = '',
  children,
  ...rest
}) => (
  <div
    className={`${
      large
        ? 'rounded-[var(--radius-card-lg)] p-6'
        : 'rounded-[var(--radius-card)] p-[var(--space-card-pad)]'
    } ${CARD_VARIANT[variant]} ${className}`}
    {...rest}
  >
    {children}
  </div>
);

/* ---------- PillRow ---------- */

interface PillRowProps {
  title: string;
  subtitle?: string;
  value?: string;
  onClick?: () => void;
  active?: boolean;
  surface?: 'surface' | 'surface2';
  trailing?: React.ReactNode;
  showArrow?: boolean;
  className?: string;
}

export const PillRow: React.FC<PillRowProps> = ({
  title,
  subtitle,
  value,
  onClick,
  active = false,
  surface = 'surface',
  trailing,
  showArrow = true,
  className = '',
}) => {
  const baseColor = active
    ? 'bg-[var(--accent)] text-[var(--on-accent)]'
    : surface === 'surface'
    ? 'bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--text)]'
    : 'bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[var(--text)]';

  const mutedColor = active
    ? 'text-[var(--on-accent-muted)]'
    : 'text-[var(--text-muted)]';

  const content = (
    <>
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-sm font-medium truncate">{title}</span>
        {subtitle && (
          <span className={`block text-xs mt-0.5 truncate ${mutedColor}`}>
            {subtitle}
          </span>
        )}
      </span>
      <span className="flex items-center gap-2 shrink-0 max-w-[55%]">
        {value && (
          <span className={`text-sm truncate ${mutedColor}`}>{value}</span>
        )}
        {trailing}
        {showArrow && !trailing && (
          <ChevronRight className={`w-4 h-4 shrink-0 ${mutedColor}`} strokeWidth={1.75} />
        )}
      </span>
    </>
  );

  if (!onClick) {
    return (
      <div
        className={`w-full rounded-full min-h-[58px] px-5 py-3 flex items-center justify-between gap-3 ${baseColor} ${className}`}
      >
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full rounded-full min-h-[58px] px-5 py-3 flex items-center justify-between gap-3 interactive-press focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${baseColor} ${className}`}
    >
      {content}
    </button>
  );
};

/* ---------- PillInput & PillTextarea ---------- */

interface PillInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  surface?: 'surface' | 'surface2';
}

export const PillInput = React.forwardRef<HTMLInputElement, PillInputProps>(
  ({ surface = 'surface', className = '', ...rest }, ref) => (
    <input
      ref={ref}
      className={`w-full min-h-[48px] rounded-full px-5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] transition-colors ${
        surface === 'surface' ? 'bg-[var(--surface)]' : 'bg-[var(--surface-2)]'
      } ${className}`}
      {...rest}
    />
  )
);
PillInput.displayName = 'PillInput';

interface PillTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  surface?: 'surface' | 'surface2';
}

export const PillTextarea = React.forwardRef<
  HTMLTextAreaElement,
  PillTextareaProps
>(({ surface = 'surface', className = '', ...rest }, ref) => (
  <textarea
    ref={ref}
    className={`w-full rounded-[var(--radius-card)] p-5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] resize-none transition-colors ${
      surface === 'surface' ? 'bg-[var(--surface)]' : 'bg-[var(--surface-2)]'
    } ${className}`}
    {...rest}
  />
));
PillTextarea.displayName = 'PillTextarea';

/* ---------- PillSwitch ---------- */

interface PillSwitchProps {
  checked: boolean;
  onChange: () => void;
  ariaLabel?: string;
}

export const PillSwitch: React.FC<PillSwitchProps> = ({
  checked,
  onChange,
  ariaLabel,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={onChange}
    className={`w-13 h-8 rounded-full p-1 transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
      checked ? 'bg-[var(--accent)]' : 'bg-[var(--surface-2)]'
    }`}
  >
    <span
      className={`block w-6 h-6 rounded-full transition-transform duration-200 ${
        checked
          ? 'translate-x-5 bg-[var(--on-accent)]'
          : 'translate-x-0 bg-[var(--text-muted)]'
      }`}
    />
  </button>
);

/* ---------- SheetHandle & BottomSheet ---------- */

export const SheetHandle: React.FC = () => (
  <div className="pt-3 pb-2 flex justify-center shrink-0">
    <div className="w-10 h-1 rounded-full bg-[var(--handle-bg)]" />
  </div>
);

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  onBack?: () => void;
  headerRight?: React.ReactNode;
  footer?: React.ReactNode;
  zIndexClass?: string;
  children: React.ReactNode;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  open,
  onClose,
  title,
  onBack,
  headerRight,
  footer,
  zIndexClass = 'z-50',
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-end sm:items-center justify-center bg-[var(--scrim)] backdrop-blur-sm sm:p-4`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-[var(--radius-sheet)] sm:rounded-[var(--radius-sheet)] bg-[var(--surface)] px-5 pb-5 pb-safe max-h-[86vh] flex flex-col animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <SheetHandle />

        {(title || onBack || headerRight) && (
          <div className="flex items-center justify-between gap-3 pt-1 pb-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              {onBack && <BackButton onClick={onBack} variant="surface2" />}
              {title && (
                <h3 className="font-display font-light text-[var(--text-sheet-title)] leading-tight tracking-[-0.015em] text-[var(--text)] truncate">
                  {title}
                </h3>
              )}
            </div>
            {headerRight ?? (
              <CircleButton
                variant="surface2"
                size="sm"
                onClick={onClose}
                aria-label="Đóng"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </CircleButton>
            )}
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">{children}</div>

        {footer && <div className="pt-4 shrink-0">{footer}</div>}
      </div>
    </div>
  );
};

/* ---------- CenterDialog ---------- */

interface CenterDialogProps {
  open: boolean;
  onClose?: () => void;
  zIndexClass?: string;
  children: React.ReactNode;
}

export const CenterDialog: React.FC<CenterDialogProps> = ({
  open,
  onClose,
  zIndexClass = 'z-[100]',
  children,
}) => {
  if (!open) return null;
  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center bg-[var(--scrim)] backdrop-blur-sm p-5`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-[var(--radius-card-lg)] bg-[var(--surface)] p-6 animate-dialog-in"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
};

/* ---------- OptionPickerSheet (replaces raw <select>) ---------- */

export interface PickerOption<T extends string> {
  value: T;
  label: string;
  subtitle?: string;
}

interface OptionPickerSheetProps<T extends string> {
  open: boolean;
  title: string;
  options: PickerOption<T>[];
  selectedValue: T;
  onSelect: (value: T) => void;
  onClose: () => void;
  zIndexClass?: string;
}

export function OptionPickerSheet<T extends string>({
  open,
  title,
  options,
  selectedValue,
  onSelect,
  onClose,
  zIndexClass = 'z-[70]',
}: OptionPickerSheetProps<T>) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={title}
      zIndexClass={zIndexClass}
    >
      <div className="space-y-2.5 pb-1">
        {options.map((opt) => {
          const isSelected = opt.value === selectedValue;
          return (
            <PillRow
              key={opt.value}
              title={opt.label}
              subtitle={opt.subtitle}
              active={isSelected}
              surface="surface2"
              showArrow={false}
              trailing={
                isSelected ? (
                  <Check className="w-4 h-4 shrink-0" strokeWidth={2.25} />
                ) : undefined
              }
              onClick={() => {
                onSelect(opt.value);
                onClose();
              }}
            />
          );
        })}
      </div>
    </BottomSheet>
  );
}
