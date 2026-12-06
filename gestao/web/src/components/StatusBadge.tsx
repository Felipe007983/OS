import {
  DELIVERY_STATUS_COLORS,
  DELIVERY_STATUS_LABELS,
  OS_STATUS_COLORS,
  OS_STATUS_LABELS,
  PAYMENT_STATUS_COLORS,
  PAYMENT_STATUS_LABELS,
} from '../lib/constants';
import { cn } from '../lib/utils';

interface StatusBadgeProps {
  status: string;
  type?: 'order' | 'payment' | 'delivery';
  label?: string;
  className?: string;
}

const maps = {
  order: [OS_STATUS_LABELS, OS_STATUS_COLORS],
  payment: [PAYMENT_STATUS_LABELS, PAYMENT_STATUS_COLORS],
  delivery: [DELIVERY_STATUS_LABELS, DELIVERY_STATUS_COLORS],
} as const;

export function StatusBadge({ status, type = 'order', label, className }: StatusBadgeProps) {
  const [labels, colors] = maps[type];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold',
        colors[status] || 'bg-slate-100 text-slate-700',
        className
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {label || labels[status] || status}
    </span>
  );
}
