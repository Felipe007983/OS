import type { LucideIcon } from 'lucide-react';
import { AlertCircle, CheckCircle2, Info, X, Inbox } from 'lucide-react';
import { cn } from '../lib/utils';

export function Spinner({ className }: { className?: string }) {
  return (
    <div
      role="status"
      aria-label="Carregando"
      className={cn('h-8 w-8 animate-spin rounded-full border-[3px] border-brand-200 border-t-brand-600', className)}
    />
  );
}

export function LoadingState({ label = 'Carregando...', className }: { label?: string; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 py-16 text-sm text-slate-400', className)}>
      <Spinner />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('card flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-500">
        <Icon className="h-6 w-6" />
      </div>
      <p className="font-semibold text-slate-700">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-400">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

const alertStyles = {
  error: { box: 'border-red-200 bg-red-50 text-red-700', icon: AlertCircle },
  success: { box: 'border-green-200 bg-green-50 text-green-700', icon: CheckCircle2 },
  info: { box: 'border-brand-200 bg-brand-50 text-brand-700', icon: Info },
  warning: { box: 'border-amber-200 bg-amber-50 text-amber-800', icon: AlertCircle },
};

export function Alert({
  type = 'error',
  children,
  onClose,
  className,
}: {
  type?: keyof typeof alertStyles;
  children: React.ReactNode;
  onClose?: () => void;
  className?: string;
}) {
  const { box, icon: Icon } = alertStyles[type];
  return (
    <div role="alert" className={cn('flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm', box, className)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
      {onClose && (
        <button type="button" onClick={onClose} className="-m-1 rounded p-1 opacity-60 hover:opacity-100" aria-label="Fechar">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function ProgressBar({
  value,
  color = 'bg-brand-500',
  className,
}: {
  value: number;
  color?: string;
  className?: string;
}) {
  return (
    <div className={cn('h-2 overflow-hidden rounded-full bg-slate-100', className)}>
      <div className={cn('h-full rounded-full transition-all duration-500', color)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Field({
  label,
  required,
  hint,
  children,
  className,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('block', className)}>
      <span className="mb-1.5 block text-sm font-medium text-slate-700">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
    </div>
  );
}

export function ActiveBadge({ active, labels = ['Ativo', 'Inativo'] }: { active: boolean; labels?: [string, string] }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold',
        active ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-500'
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', active ? 'bg-green-500' : 'bg-slate-400')} />
      {active ? labels[0] : labels[1]}
    </span>
  );
}
