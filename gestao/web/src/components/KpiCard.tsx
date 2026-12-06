import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '../lib/utils';

interface KpiCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  color?: 'green' | 'blue' | 'amber' | 'red' | 'purple' | 'indigo' | 'slate';
  to?: string;
  highlight?: boolean;
}

const colorMap = {
  green: 'bg-green-50 text-green-600 ring-green-100',
  blue: 'bg-blue-50 text-blue-600 ring-blue-100',
  amber: 'bg-amber-50 text-amber-600 ring-amber-100',
  red: 'bg-red-50 text-red-600 ring-red-100',
  purple: 'bg-purple-50 text-purple-600 ring-purple-100',
  indigo: 'bg-indigo-50 text-indigo-600 ring-indigo-100',
  slate: 'bg-slate-100 text-slate-600 ring-slate-200',
};

export function KpiCard({ title, value, subtitle, icon: Icon, color = 'green', to, highlight }: KpiCardProps) {
  const content = (
    <>
      <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1', colorMap[color])}>
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-semibold uppercase tracking-wide text-slate-400">{title}</p>
        <p className={cn('mt-1 truncate text-2xl font-bold', highlight ? 'text-red-600' : 'text-slate-900')}>{value}</p>
        {subtitle && <p className="mt-0.5 truncate text-xs text-slate-400">{subtitle}</p>}
      </div>
      {to && <ChevronRight className="h-4 w-4 shrink-0 self-center text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-500" />}
    </>
  );

  if (to) {
    return (
      <Link to={to} className="card group flex items-start gap-4 transition hover:border-brand-200 hover:shadow-lift">
        {content}
      </Link>
    );
  }

  return <div className="card flex items-start gap-4">{content}</div>;
}
