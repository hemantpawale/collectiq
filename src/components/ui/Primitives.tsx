import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/store/useUIStore';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', type = 'button', ...props }, ref) => {
    const variants = {
      primary:
        'bg-primary text-primary-foreground hover:bg-primary-hover shadow-sm disabled:opacity-50',
      secondary:
        'border border-border bg-bg-surface text-text hover:bg-bg disabled:opacity-50',
      outline:
        'border border-border bg-bg-surface text-text hover:bg-bg disabled:opacity-50',
      ghost: 'text-text-secondary hover:bg-bg-muted hover:text-text disabled:opacity-50',
      danger: 'bg-danger text-white hover:opacity-90 disabled:opacity-50',
    };
    const sizes = {
      sm: 'min-h-[36px] px-3 text-xs rounded-lg',
      md: 'min-h-[44px] px-4 text-sm rounded-control',
      lg: 'min-h-[48px] px-5 text-base rounded-control',
    };
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center justify-center gap-2 font-medium transition-all duration-150 active:scale-[0.99] disabled:pointer-events-none',
          variants[variant],
          sizes[size],
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(
          'rounded-card border border-border bg-bg-surface shadow-soft transition-colors',
          className,
        )}
        {...props}
      >
        {children}
      </div>
    );
  },
);
Card.displayName = 'Card';

export function Badge({
  children,
  variant = 'neutral',
  className,
  showIcon = true,
}: {
  children: React.ReactNode;
  variant?: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary';
  className?: string;
  showIcon?: boolean;
}) {
  const styles = {
    neutral: 'bg-bg-muted text-text-secondary border-border',
    success: 'bg-success-soft text-success-fg border-success/25',
    warning: 'bg-warning-soft text-warning-fg border-warning/25',
    danger: 'bg-danger-soft text-danger-fg border-danger/25',
    info: 'bg-info-soft text-info-fg border-info/25',
    primary: 'bg-primary-soft text-primary border-primary/25',
  };

  const StatusIcon =
    variant === 'success'
      ? CheckCircle2
      : variant === 'warning'
        ? AlertTriangle
        : variant === 'danger'
          ? XCircle
          : variant === 'info'
            ? Info
            : null;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium',
        styles[variant],
        className,
      )}
    >
      {showIcon && StatusIcon && <StatusIcon className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {children}
    </span>
  );
}

interface FloatingInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hasValue?: boolean;
}

export const FloatingInput = React.forwardRef<HTMLInputElement, FloatingInputProps>(
  ({ label, error, id, className, hasValue, ...props }, ref) => {
    const inputId = id || label.toLowerCase().replace(/\s+/g, '-');
    return (
      <div className="w-full">
        <div className="relative">
          <input
            ref={ref}
            id={inputId}
            placeholder=" "
            aria-invalid={Boolean(error)}
            className={cn(
              'peer block min-h-[48px] w-full rounded-control border bg-bg-surface px-3.5 pb-1.5 pt-5 text-sm text-text transition-colors focus:border-primary focus:outline-none disabled:opacity-50',
              error ? 'border-danger' : 'border-border',
              className,
            )}
            {...props}
          />
          <label
            htmlFor={inputId}
            className={cn(
              'pointer-events-none absolute left-3.5 top-2 text-[11px] font-medium text-text-muted transition-all peer-focus:top-2 peer-focus:text-[11px] peer-focus:text-primary peer-[:-webkit-autofill]:top-2 peer-[:-webkit-autofill]:text-[11px]',
              hasValue
                ? 'top-2 text-[11px]'
                : 'peer-placeholder-shown:top-3.5 peer-placeholder-shown:text-sm',
            )}
          >
            {label}
          </label>
        </div>
        {error && (
          <p className="mt-1 text-xs text-danger-fg" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  },
);
FloatingInput.displayName = 'FloatingInput';

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-bg-muted', className)} />;
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-card border border-dashed border-border bg-bg-surface/50 px-6 py-12 text-center">
      <Info className="mb-3 h-10 w-10 text-text-muted" />
      <h3 className="text-base font-semibold text-text">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-text-muted">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-card border border-danger/30 bg-danger-soft px-6 py-10 text-center"
    >
      <AlertTriangle className="mb-3 h-9 w-9 text-danger-fg" />
      <h3 className="text-base font-semibold text-text">Unable to load data</h3>
      <p className="mt-1 max-w-md text-sm text-text-secondary">{message}</p>
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--backdrop)] p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
    >
      <Card className="w-full max-w-md p-6 shadow-elevated">
        <h2 id="confirm-title" className="text-lg font-semibold text-text">
          {title}
        </h2>
        <p className="mt-2 text-sm text-text-secondary">{description}</p>
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  fullScreen = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  fullScreen?: boolean;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className={
        fullScreen
          ? 'fixed inset-0 z-50 flex flex-col bg-bg-surface'
          : 'fixed inset-0 z-50 flex justify-end bg-[var(--backdrop)] backdrop-blur-xs'
      }
    >
      {!fullScreen && <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={
          fullScreen
            ? 'relative z-10 flex h-full w-full flex-col bg-bg'
            : 'relative z-10 flex h-full w-full max-w-lg flex-col border-l border-border bg-bg-surface shadow-elevated'
        }
      >
        <div className="flex items-center justify-between border-b border-border bg-bg-surface px-6 py-4">
          <h2 className="text-base font-semibold text-text">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="flex h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-text-muted hover:bg-bg-muted hover:text-text"
          >
            <X className="h-4 w-4" />
            {fullScreen && <span>Close (Esc)</span>}
          </button>
        </div>
        <div className={fullScreen ? 'flex-1 overflow-y-auto p-6' : 'flex-1 overflow-y-auto p-5'}>
          {children}
        </div>
      </aside>
    </div>
  );
}

export function BottomSheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-[var(--backdrop)] backdrop-blur-xs">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-10 max-h-[85vh] w-full overflow-y-auto rounded-t-2xl border-t border-border bg-bg-surface p-5 shadow-elevated"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-text">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sheet"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-text-muted hover:bg-bg-muted"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ToastContainer() {
  const { toasts, removeToast } = useUIStore();
  if (!toasts.length) return null;
  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[60] flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
    >
      {toasts.map((t) => {
        const Icon =
          t.variant === 'success'
            ? CheckCircle2
            : t.variant === 'error'
              ? XCircle
              : t.variant === 'warning'
                ? AlertTriangle
                : Info;
        return (
          <div
            key={t.id}
            className="flex items-start gap-3 rounded-card border border-border bg-bg-surface p-3.5 shadow-elevated"
          >
            <Icon
              className={cn(
                'mt-0.5 h-5 w-5 shrink-0',
                t.variant === 'success' && 'text-success-fg',
                t.variant === 'error' && 'text-danger-fg',
                t.variant === 'warning' && 'text-warning-fg',
                (!t.variant || t.variant === 'default') && 'text-primary',
              )}
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-text">{t.title}</p>
              {t.description && <p className="mt-0.5 text-xs text-text-muted">{t.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => removeToast(t.id)}
              aria-label="Dismiss notification"
              className="text-text-muted hover:text-text"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
