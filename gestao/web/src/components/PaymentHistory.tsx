import { Receipt } from 'lucide-react';
import { formatCurrency, formatDateTime } from '../lib/utils';
import { PAYMENT_METHOD_LABELS } from '../lib/constants';
import type { PaymentRecord } from '../types';

interface RecordItem {
  productName: string;
  quantity: number;
}

function parseItems(json?: string | null): RecordItem[] {
  if (!json) return [];
  try {
    return JSON.parse(json);
  } catch {
    return [];
  }
}

/** Lista de baixas/parcelas registradas no pagamento. */
export function PaymentHistory({ records }: { records: PaymentRecord[] }) {
  if (records.length === 0) return null;
  return (
    <ul className="space-y-2">
      {records.map((r) => {
        const items = parseItems(r.itemsJson);
        return (
          <li key={r.id} className="rounded-xl border border-slate-200 bg-white p-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-green-50 text-green-600"><Receipt className="h-3.5 w-3.5" /></div>
                <div>
                  <p className="text-sm font-bold text-slate-900">{formatCurrency(r.amount)}</p>
                  <p className="text-slate-400">{formatDateTime(r.paidAt)} · {PAYMENT_METHOD_LABELS[r.paymentMethod] || r.paymentMethod}</p>
                </div>
              </div>
              {r.piecesPaid > 0 && (
                <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 font-semibold text-brand-700">{r.piecesPaid} peça{r.piecesPaid === 1 ? '' : 's'}</span>
              )}
            </div>
            {items.length > 0 && (
              <p className="mt-2 text-slate-500">{items.map((i) => `${i.quantity}× ${i.productName}`).join(' · ')}</p>
            )}
            {r.notes && <p className="mt-1 text-slate-500">Obs: {r.notes}</p>}
            {r.createdBy && <p className="mt-1 text-slate-400">Registrado por {r.createdBy}</p>}
          </li>
        );
      })}
    </ul>
  );
}
