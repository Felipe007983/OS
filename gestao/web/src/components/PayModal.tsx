import { useEffect, useMemo, useState } from 'react';
import { CheckCircle, PackageCheck } from 'lucide-react';
import api from '../lib/api';
import { Modal } from './Modal';
import { Alert, Field, LoadingState } from './ui';
import { PaymentHistory } from './PaymentHistory';
import { formatCurrency, formatOrderNumber, getErrorMessage } from '../lib/utils';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from '../lib/constants';
import type { PaymentDetail } from '../types';

interface PayModalProps {
  open: boolean;
  onClose: () => void;
  onPaid: (fullyPaid: boolean) => void;
  payment: {
    id: string;
    calculatedAmount: number;
    paidAmount: number;
    remainingAmount: number;
  } | null;
  orderNumber?: number;
  seamstressName?: string;
  pixKey?: string | null;
  pixType?: string | null;
  initialMode?: 'full' | 'partial';
}

const round2 = (v: number) => Math.round(v * 100) / 100;

export function PayModal({ open, onClose, onPaid, payment, orderNumber, seamstressName, pixKey, pixType, initialMode = 'full' }: PayModalProps) {
  const [detail, setDetail] = useState<PaymentDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [amount, setAmount] = useState(0);
  const [amountTouched, setAmountTouched] = useState(false);
  const [pieces, setPieces] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<string>('PIX');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !payment) return;
    setAmount(initialMode === 'full' ? payment.remainingAmount : round2(payment.remainingAmount / 2));
    setAmountTouched(false);
    setPieces({});
    setMethod('PIX');
    setNotes('');
    setError('');
    setDetail(null);
    setLoadingDetail(true);
    api.get(`/payments/${payment.id}`)
      .then((res) => setDetail(res.data))
      .catch(() => setDetail(null))
      .finally(() => setLoadingDetail(false));
  }, [open, payment, initialMode]);

  const os = detail?.serviceOrder;
  const items = useMemo(() => os?.items || [], [os]);
  // Valor por peça: preço do item ou rateio do preço fechado
  const pieceValue = (unitPrice: number) =>
    os?.pricingModel === 'FIXED_PRICE' && os.totalPieces > 0 ? os.totalAmount / os.totalPieces : unitPrice;

  const piecesTotal = Object.values(pieces).reduce((s, q) => s + (q || 0), 0);
  const suggested = round2(items.reduce((s, it) => s + (pieces[it.id] || 0) * pieceValue(it.unitPrice), 0));

  // Ao informar peças, sugere o valor correspondente (enquanto o valor não for editado à mão)
  useEffect(() => {
    if (!payment || amountTouched || piecesTotal === 0) return;
    setAmount(Math.min(suggested, payment.remainingAmount));
  }, [suggested, piecesTotal, amountTouched, payment]);

  if (!payment) return null;

  const isFull = round2(amount) >= round2(payment.remainingAmount);
  const overPieces = items.some((it) => (pieces[it.id] || 0) > it.quantityRequested - it.quantityPaid);
  const invalid = amount <= 0 || round2(amount) > round2(payment.remainingAmount) || overPieces;

  const fillDelivered = () => {
    const next: Record<string, number> = {};
    items.forEach((it) => {
      const base = it.quantityApproved > 0 ? it.quantityApproved : it.quantityDelivered;
      next[it.id] = Math.max(0, base - it.quantityPaid);
    });
    setPieces(next);
    setAmountTouched(false);
  };

  const handlePay = async () => {
    setSaving(true);
    setError('');
    try {
      await api.post(`/payments/${payment.id}/pay`, {
        amountToPay: round2(amount),
        paymentMethod: method,
        notes: notes || null,
        items: Object.entries(pieces)
          .filter(([, q]) => q > 0)
          .map(([serviceOrderItemId, quantity]) => ({ serviceOrderItemId, quantity })),
      });
      onPaid(isFull);
    } catch (err) {
      setError(getErrorMessage(err, 'Erro ao registrar pagamento'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Registrar pagamento"
      size="lg"
      description={orderNumber ? `OS ${formatOrderNumber(orderNumber)}${seamstressName ? ` · ${seamstressName}` : ''}` : undefined}
      footer={
        <>
          <button onClick={onClose} className="btn-secondary">Cancelar</button>
          <button onClick={handlePay} disabled={saving || invalid} className="btn-primary">
            <CheckCircle className="h-4 w-4" />
            {saving ? 'Salvando...' : isFull ? 'Confirmar quitação' : 'Registrar pagamento parcial'}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {error && <Alert onClose={() => setError('')}>{error}</Alert>}

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[10px] font-semibold uppercase text-slate-400">Calculado</p>
            <p className="mt-0.5 text-sm font-bold">{formatCurrency(payment.calculatedAmount)}</p>
          </div>
          <div className="rounded-xl bg-green-50 p-3">
            <p className="text-[10px] font-semibold uppercase text-green-600">Pago</p>
            <p className="mt-0.5 text-sm font-bold text-green-700">{formatCurrency(payment.paidAmount)}</p>
          </div>
          <div className="rounded-xl bg-amber-50 p-3">
            <p className="text-[10px] font-semibold uppercase text-amber-600">Restante</p>
            <p className="mt-0.5 text-sm font-bold text-amber-700">{formatCurrency(payment.remainingAmount)}</p>
          </div>
        </div>

        {pixKey && (
          <div className="rounded-xl border border-dashed border-brand-200 bg-brand-50/50 px-4 py-3 text-sm">
            <span className="text-slate-500">Chave PIX{pixType ? ` (${pixType})` : ''}: </span>
            <strong className="break-all text-slate-800">{pixKey}</strong>
          </div>
        )}

        {/* Peças referentes ao pagamento */}
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-800"><PackageCheck className="h-4 w-4 text-brand-500" /> Peças entregues neste pagamento</p>
              <p className="text-xs text-slate-500">Informe quantas peças de cada produto este pagamento cobre (opcional).</p>
            </div>
            {items.length > 0 && (
              <button type="button" onClick={fillDelivered} className="btn-ghost btn-sm">Preencher com entregues</button>
            )}
          </div>

          {loadingDetail ? (
            <LoadingState className="py-6" label="Carregando itens..." />
          ) : items.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">Não foi possível carregar os itens da OS.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[520px] text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">Produto</th>
                    <th className="px-2 py-2 text-center font-semibold">Pedido</th>
                    <th className="px-2 py-2 text-center font-semibold">Entregue</th>
                    <th className="px-2 py-2 text-center font-semibold">Já pago</th>
                    <th className="px-3 py-2 text-center font-semibold">Pagar agora</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((it) => {
                    const available = it.quantityRequested - it.quantityPaid;
                    const value = pieces[it.id] ?? 0;
                    const over = value > available;
                    return (
                      <tr key={it.id}>
                        <td className="px-3 py-2">
                          <p className="font-medium text-slate-800">{it.productName}</p>
                          <p className="text-[11px] text-slate-400">{formatCurrency(pieceValue(it.unitPrice))}/peça</p>
                        </td>
                        <td className="px-2 py-2 text-center">{it.quantityRequested}</td>
                        <td className="px-2 py-2 text-center font-semibold text-purple-600">{it.quantityDelivered}</td>
                        <td className="px-2 py-2 text-center font-semibold text-green-600">{it.quantityPaid}</td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min={0}
                            max={available}
                            disabled={available <= 0}
                            value={value || ''}
                            placeholder="0"
                            onChange={(e) => {
                              setPieces({ ...pieces, [it.id]: Math.max(0, parseInt(e.target.value) || 0) });
                              setAmountTouched(false);
                            }}
                            className={`input-field w-20 py-1.5 text-center ${over ? 'border-red-400 ring-2 ring-red-100' : ''}`}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {overPieces && <p className="mt-1 text-xs text-red-600">Quantidade maior que as peças ainda não pagas.</p>}
          {piecesTotal > 0 && (
            <p className="mt-2 text-xs text-slate-500">
              {piecesTotal} peça{piecesTotal === 1 ? '' : 's'} · valor correspondente <strong>{formatCurrency(suggested)}</strong>
              {suggested > payment.remainingAmount && ' (limitado ao restante)'}
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Valor a pagar (R$)" required>
            <input
              type="number"
              step="0.01"
              min="0.01"
              max={payment.remainingAmount}
              value={amount}
              onChange={(e) => { setAmount(parseFloat(e.target.value) || 0); setAmountTouched(true); }}
              className="input-field text-lg font-semibold"
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => { setAmount(payment.remainingAmount); setAmountTouched(true); }} className="rounded-full border border-slate-200 px-3 py-1 text-xs font-medium text-slate-600 hover:border-brand-300 hover:text-brand-700">Valor total</button>
              <button type="button" onClick={() => { setAmount(round2(payment.remainingAmount / 2)); setAmountTouched(true); }} className="rounded-full border border-slate-200 px-3 py-1 text-xs font-medium text-slate-600 hover:border-brand-300 hover:text-brand-700">Metade</button>
            </div>
            {round2(amount) > round2(payment.remainingAmount) && (
              <p className="mt-1 text-xs text-red-600">O valor não pode ser maior que o restante.</p>
            )}
          </Field>

          <Field label="Forma de pagamento">
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethod(m)}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${method === m ? 'border-brand-500 bg-brand-50 text-brand-700 ring-2 ring-brand-500/20' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}
                >
                  {PAYMENT_METHOD_LABELS[m] || m}
                </button>
              ))}
            </div>
          </Field>
        </div>

        <Field label="Observações">
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="input-field" rows={2} placeholder="Ex.: comprovante enviado no WhatsApp" />
        </Field>

        {detail?.records && detail.records.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-semibold text-slate-700">Pagamentos anteriores</p>
            <PaymentHistory records={detail.records} />
          </div>
        )}
      </div>
    </Modal>
  );
}
