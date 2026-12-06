import { CalendarClock, Package, Wallet, FileText, CheckCircle, XCircle, Ban } from 'lucide-react';
import { formatCurrency, formatDate } from '../lib/utils';
import type { PublicAcceptanceData } from '../types';

export function PublicOrderSummary({ data }: { data: PublicAcceptanceData }) {
  const { order } = data;
  return (
    <>
      <div className="text-center">
        <p className="text-sm font-medium text-slate-500">{order.companyName}</p>
        <h2 className="mt-1 text-3xl font-bold text-slate-900">{order.formattedNumber}</h2>
        <p className="mt-1 text-sm text-slate-500">Para: <strong className="text-slate-700">{order.seamstressName}</strong></p>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="flex items-center gap-1 text-xs text-slate-500"><Package className="h-3.5 w-3.5" /> Peças</p>
          <p className="mt-1 text-xl font-bold">{order.totalPieces}</p>
        </div>
        <div className="rounded-xl bg-brand-50 p-3">
          <p className="flex items-center gap-1 text-xs text-brand-600"><Wallet className="h-3.5 w-3.5" /> Valor total</p>
          <p className="mt-1 text-xl font-bold text-brand-700">{formatCurrency(order.totalAmount)}</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="flex items-center gap-1 text-xs text-slate-500"><CalendarClock className="h-3.5 w-3.5" /> Prazo</p>
          <p className="mt-1 font-bold">{formatDate(order.dueDate)}</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="flex items-center gap-1 text-xs text-slate-500"><FileText className="h-3.5 w-3.5" /> Versão</p>
          <p className="mt-1 font-bold">v{order.version} · {order.pricingModel === 'FIXED_PRICE' ? 'Preço fechado' : 'Por peça'}</p>
        </div>
      </div>

      {order.notes && (
        <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Observações:</strong> {order.notes}
        </div>
      )}

      <div className="mt-6">
        <h3 className="mb-3 text-sm font-semibold text-slate-700">Itens da ordem</h3>
        <div className="space-y-2">
          {order.items.map((item, i) => (
            <div key={i} className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 p-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium">{item.productName}</p>
                {item.description && <p className="text-xs text-slate-500">{item.description}</p>}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs text-slate-500">{item.quantity} un × {formatCurrency(item.unitPrice)}</p>
                <p className="font-semibold">{formatCurrency(item.totalPrice)}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

export function PublicStatusBox({ status }: { status: 'accepted' | 'rejected' | 'cancelled' | 'closed' }) {
  const map = {
    accepted: { icon: CheckCircle, cls: 'bg-green-50 text-green-800', iconCls: 'text-green-600', title: 'Ordem de Serviço aceita', text: 'O aceite foi registrado com sucesso. Bom trabalho!' },
    rejected: { icon: XCircle, cls: 'bg-red-50 text-red-800', iconCls: 'text-red-600', title: 'Ordem de Serviço recusada', text: 'A recusa foi registrada e a empresa será notificada.' },
    cancelled: { icon: Ban, cls: 'bg-slate-100 text-slate-700', iconCls: 'text-slate-500', title: 'Ordem de Serviço cancelada', text: 'Esta OS foi cancelada pela empresa.' },
    closed: { icon: Ban, cls: 'bg-slate-100 text-slate-700', iconCls: 'text-slate-500', title: 'OS indisponível para resposta', text: 'Esta OS não está mais aguardando aceite.' },
  }[status];
  const Icon = map.icon;
  return (
    <div className={`mt-6 rounded-xl p-5 text-center ${map.cls}`}>
      <Icon className={`mx-auto h-10 w-10 ${map.iconCls}`} />
      <p className="mt-2 font-semibold">{map.title}</p>
      <p className="text-sm opacity-80">{map.text}</p>
    </div>
  );
}

export function resolvePublicStatus(data: PublicAcceptanceData): 'accepted' | 'rejected' | 'cancelled' | 'closed' | null {
  if (data.alreadyAccepted) return 'accepted';
  if (data.currentStatus === 'RECUSADA') return 'rejected';
  if (data.currentStatus === 'CANCELADA') return 'cancelled';
  if (data.canRespond === false) return 'closed';
  return null;
}
