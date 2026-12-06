import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, CheckCircle, Wallet, Clock, CircleDollarSign, ChevronRight } from 'lucide-react';
import api from '../../../lib/api';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { PageHeader } from '../../../components/PageHeader';
import { StatusBadge } from '../../../components/StatusBadge';
import { Modal } from '../../../components/Modal';
import { PaymentPanel } from '../../../components/PaymentPanel';
import { PayModal } from '../../../components/PayModal';
import { PaymentHistory } from '../../../components/PaymentHistory';
import { Alert, EmptyState, LoadingState, ProgressBar } from '../../../components/ui';
import { formatCurrency, formatDate, formatOrderNumber, getErrorMessage, percent } from '../../../lib/utils';
import type { Payment, PaymentDetail, ThirdParty } from '../../../types';

export function PaymentsPage() {
  const { isAdmin, isStaff } = useAuth();
  const toast = useToast();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [thirdParties, setThirdParties] = useState<ThirdParty[]>([]);
  const [statusFilter, setStatusFilter] = useState('TODOS');
  const [thirdPartyFilter, setThirdPartyFilter] = useState('TODAS');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detailOpen, setDetailOpen] = useState(false);
  const [paymentDetail, setPaymentDetail] = useState<PaymentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [payTarget, setPayTarget] = useState<{ payment: Payment; mode: 'full' | 'partial' } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    return api.get('/payments', { params: { status: statusFilter, thirdPartyId: thirdPartyFilter } })
      .then((res) => setPayments(res.data))
      .catch((err) => setError(getErrorMessage(err, 'Erro ao carregar pagamentos')))
      .finally(() => setLoading(false));
  }, [statusFilter, thirdPartyFilter]);

  useEffect(() => {
    if (isStaff) api.get('/third-parties').then((res) => setThirdParties(res.data)).catch(() => {});
  }, [isStaff]);

  useEffect(() => { load(); }, [load]);

  const loadDetail = async (paymentId: string) => {
    setDetailLoading(true);
    try {
      const res = await api.get(`/payments/${paymentId}`);
      setPaymentDetail(res.data);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Erro ao carregar detalhes'));
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const openDetail = (p: Payment) => {
    setPaymentDetail(null);
    setDetailOpen(true);
    loadDetail(p.id);
  };

  const active = payments.filter((p) => p.status !== 'CANCELADO');
  const totalPending = active.reduce((s, p) => s + p.remainingAmount, 0);
  const totalPaid = active.reduce((s, p) => s + p.paidAmount, 0);
  const totalCalculated = active.reduce((s, p) => s + p.calculatedAmount, 0);
  const openCount = active.filter((p) => p.status !== 'PAGO').length;

  return (
    <div className="page-container">
      <PageHeader
        title={isStaff ? 'Pagamentos' : 'Meus Pagamentos'}
        subtitle={isStaff ? 'Valide os serviços realizados e registre as baixas' : 'Acompanhe o que você já recebeu e o que tem a receber'}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="card flex items-center gap-4">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-100"><Clock className="h-5 w-5" /></div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{isStaff ? 'A pagar' : 'A receber'}</p>
            <p className="text-2xl font-bold text-amber-600">{formatCurrency(totalPending)}</p>
            <p className="text-xs text-slate-400">{openCount} em aberto</p>
          </div>
        </div>
        <div className="card flex items-center gap-4">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-green-50 text-green-600 ring-1 ring-green-100"><CheckCircle className="h-5 w-5" /></div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{isStaff ? 'Pago' : 'Recebido'}</p>
            <p className="text-2xl font-bold text-green-600">{formatCurrency(totalPaid)}</p>
          </div>
        </div>
        <div className="card">
          <div className="flex items-center gap-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100"><CircleDollarSign className="h-5 w-5" /></div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Total calculado</p>
              <p className="text-2xl font-bold text-slate-900">{formatCurrency(totalCalculated)}</p>
            </div>
          </div>
          <ProgressBar value={percent(totalPaid, totalCalculated)} color="bg-green-500" className="mt-3" />
        </div>
      </div>

      <div className="filter-bar">
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input-field w-full sm:w-60">
          <option value="TODOS">Todos (exceto cancelados)</option>
          <option value="PENDENTE">Pendente</option>
          <option value="PARCIAL">Pago parcial</option>
          <option value="PAGO">Pago</option>
          <option value="CANCELADO">Cancelado</option>
        </select>
        {isStaff && (
          <select value={thirdPartyFilter} onChange={(e) => setThirdPartyFilter(e.target.value)} className="input-field w-full sm:w-56">
            <option value="TODAS">Todas costureiras</option>
            {thirdParties.map((tp) => <option key={tp.id} value={tp.id}>{tp.name}</option>)}
          </select>
        )}
      </div>

      {error && <Alert className="mb-4">{error}</Alert>}

      {loading ? (
        <LoadingState label="Carregando pagamentos..." />
      ) : payments.length === 0 ? (
        <EmptyState icon={Wallet} title="Nenhum pagamento encontrado" description="Os pagamentos são gerados automaticamente ao criar uma OS." />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:hidden">
            {payments.map((p) => (
              <button key={p.id} type="button" onClick={() => openDetail(p)} className="mobile-card w-full text-left">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-brand-700">{formatOrderNumber(p.serviceOrder.orderNumber)}</p>
                    {isStaff && <p className="truncate text-sm text-slate-500">{p.thirdParty.name}</p>}
                  </div>
                  <StatusBadge status={p.status} type="payment" />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                  <div><p className="text-slate-400">Calculado</p><p className="font-semibold">{formatCurrency(p.calculatedAmount)}</p></div>
                  <div><p className="text-slate-400">Pago</p><p className="font-semibold text-green-600">{formatCurrency(p.paidAmount)}</p></div>
                  <div><p className="text-slate-400">Restante</p><p className="font-semibold text-amber-600">{formatCurrency(p.remainingAmount)}</p></div>
                </div>
                <ProgressBar value={percent(p.paidAmount, p.calculatedAmount)} color={p.status === 'PAGO' ? 'bg-green-500' : 'bg-amber-500'} className="mt-3 h-1.5" />
              </button>
            ))}
          </div>

          <div className="card hidden overflow-hidden p-0 xl:block">
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="text-left">OS</th>
                    {isStaff && <th className="text-left">Costureira</th>}
                    <th className="text-left">Status OS</th>
                    <th className="text-right">Calculado</th>
                    <th className="text-right">Pago</th>
                    <th className="text-right">Restante</th>
                    <th className="text-left">Pagamento</th>
                    <th className="text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id} className="cursor-pointer" onClick={() => openDetail(p)}>
                      <td>
                        <span className="font-semibold text-brand-700">{formatOrderNumber(p.serviceOrder.orderNumber)}</span>
                        {p.paidAt && <p className="text-[11px] text-slate-400">Último pgto. {formatDate(p.paidAt)}</p>}
                      </td>
                      {isStaff && <td className="text-slate-600">{p.thirdParty.name}</td>}
                      <td><StatusBadge status={p.serviceOrder.status} /></td>
                      <td className="text-right">{formatCurrency(p.calculatedAmount)}</td>
                      <td className="text-right font-medium text-green-600">{formatCurrency(p.paidAmount)}</td>
                      <td className="text-right font-semibold text-amber-600">{formatCurrency(p.remainingAmount)}</td>
                      <td><StatusBadge status={p.status} type="payment" /></td>
                      <td className="text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          {isAdmin && p.status !== 'PAGO' && p.status !== 'CANCELADO' && (
                            <button onClick={() => setPayTarget({ payment: p, mode: 'full' })} className="btn-ghost btn-sm">Dar baixa</button>
                          )}
                          <button onClick={() => openDetail(p)} className="icon-btn" aria-label="Ver detalhes"><ChevronRight className="h-4 w-4" /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <Modal open={detailOpen} onClose={() => setDetailOpen(false)} title="Validar pagamento e serviços" size="xl">
        {detailLoading || !paymentDetail ? (
          <LoadingState />
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4">
              <div>
                <p className="text-lg font-bold">{formatOrderNumber(paymentDetail.serviceOrder.orderNumber)}</p>
                <p className="text-sm text-slate-500">{paymentDetail.thirdParty.name}</p>
                {isStaff && paymentDetail.thirdParty.pixKey && (
                  <p className="mt-1 text-xs text-slate-500">PIX{paymentDetail.thirdParty.pixType ? ` (${paymentDetail.thirdParty.pixType})` : ''}: <strong className="text-slate-700">{paymentDetail.thirdParty.pixKey}</strong></p>
                )}
              </div>
              <StatusBadge status={paymentDetail.serviceOrder.status} />
            </div>

            <PaymentPanel
              payment={paymentDetail}
              showActions={isAdmin}
              onMarkPaid={() => setPayTarget({ payment: paymentDetail, mode: 'full' })}
              onMarkPartial={() => setPayTarget({ payment: paymentDetail, mode: 'partial' })}
            />

            <div>
              <h4 className="mb-3 text-sm font-semibold text-slate-700">Serviços realizados — conferência</h4>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="data-table min-w-[560px]">
                  <thead>
                    <tr>
                      <th className="text-left">Produto</th>
                      <th className="text-center">Solic.</th>
                      <th className="text-center">Produz.</th>
                      <th className="text-center">Entreg.</th>
                      <th className="text-center">Aprov.</th>
                      <th className="text-center">Rejeit.</th>
                      <th className="text-center">Pagas</th>
                      <th className="text-right">Valor aprovado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentDetail.serviceOrder.items.map((it) => (
                      <tr key={it.id}>
                        <td className="font-medium">{it.productName}</td>
                        <td className="text-center">{it.quantityRequested}</td>
                        <td className="text-center text-indigo-600">{it.quantityProduced}</td>
                        <td className="text-center text-purple-600">{it.quantityDelivered}</td>
                        <td className="text-center font-semibold text-green-600">{it.quantityApproved}</td>
                        <td className="text-center text-red-600">{it.quantityRejected}</td>
                        <td className="text-center font-semibold text-emerald-600">{it.quantityPaid}</td>
                        <td className="text-right">{formatCurrency(it.quantityApproved * it.unitPrice)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-slate-200 bg-slate-50">
                    <tr>
                      <td colSpan={7} className="px-4 py-2.5 text-right text-sm font-semibold text-slate-600">Total conferido</td>
                      <td className="px-4 py-2.5 text-right text-sm font-bold text-slate-900">
                        {formatCurrency(paymentDetail.serviceOrder.items.reduce((s, it) => s + it.quantityApproved * it.unitPrice, 0))}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {paymentDetail.records && paymentDetail.records.length > 0 && (
              <div>
                <h4 className="mb-3 text-sm font-semibold text-slate-700">Histórico de pagamentos</h4>
                <PaymentHistory records={paymentDetail.records} />
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
              <Link to={`/ordens-servico/ordens/${paymentDetail.serviceOrder.id}`} className="btn-secondary" onClick={() => setDetailOpen(false)}>
                <ExternalLink className="h-4 w-4" /> Ver OS completa
              </Link>
              {isAdmin && !['PAGO', 'CANCELADO'].includes(paymentDetail.status) && (
                <button onClick={() => setPayTarget({ payment: paymentDetail, mode: 'full' })} className="btn-primary">
                  <CheckCircle className="h-4 w-4" /> Dar baixa
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <PayModal
        open={payTarget !== null}
        initialMode={payTarget?.mode}
        onClose={() => setPayTarget(null)}
        payment={payTarget?.payment || null}
        orderNumber={payTarget?.payment.serviceOrder.orderNumber}
        seamstressName={payTarget?.payment.thirdParty.name}
        pixKey={payTarget?.payment.thirdParty.pixKey}
        pixType={payTarget?.payment.thirdParty.pixType}
        onPaid={(full) => {
          const paidId = payTarget?.payment.id;
          setPayTarget(null);
          toast.success(full ? 'Pagamento quitado!' : 'Pagamento parcial registrado');
          load();
          if (detailOpen && paidId) loadDetail(paidId);
        }}
      />
    </div>
  );
}
