import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(value: number | null | undefined) {
  return (value ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatDate(date: string | Date | null | undefined) {
  if (!date) return '—';
  return new Date(date).toLocaleDateString('pt-BR');
}

export function formatDateTime(date: string | Date | null | undefined) {
  if (!date) return '—';
  return new Date(date).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function formatOrderNumber(num: number) {
  return `#${String(num).padStart(6, '0')}`;
}

/**
 * Converte "AAAA-MM-DD" (input type=date) em ISO ao meio-dia local.
 * Evita que o prazo apareça um dia antes por causa do fuso (UTC-3).
 */
export function toApiDate(dateInput: string) {
  return new Date(`${dateInput}T12:00:00`).toISOString();
}

/** Data local no formato "AAAA-MM-DD" para inputs type=date. */
export function toInputDate(date: Date | string) {
  const d = new Date(date);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Dias até a data (negativo = atrasado). */
export function daysUntil(date: string | Date) {
  const target = new Date(date);
  const now = new Date();
  target.setHours(0, 0, 0, 0);
  now.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - now.getTime()) / 86_400_000);
}

export function dueLabel(date: string | Date) {
  const d = daysUntil(date);
  if (d < 0) return `${Math.abs(d)} dia${d === -1 ? '' : 's'} de atraso`;
  if (d === 0) return 'Vence hoje';
  if (d === 1) return 'Vence amanhã';
  return `Em ${d} dias`;
}

/** Extrai a mensagem de erro retornada pela API. */
export function getErrorMessage(err: unknown, fallback = 'Ocorreu um erro inesperado') {
  const anyErr = err as { response?: { data?: { error?: string } }; message?: string };
  if (anyErr?.response?.data?.error) return anyErr.response.data.error;
  if (anyErr?.message === 'Network Error') return 'Sem conexão com o servidor. Verifique sua internet.';
  return fallback;
}

export function initials(name?: string | null) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function percent(value: number, total: number) {
  return total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
}
