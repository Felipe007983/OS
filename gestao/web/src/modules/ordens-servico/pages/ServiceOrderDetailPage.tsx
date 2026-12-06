import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft, MessageCircle, CheckCircle, XCircle, Factory, Truck, ClipboardCheck, AlertTriangle,
  Copy, PenLine, Link2, Pencil, Flag, Phone, ShieldCheck, History, Package, Check, FileDown, Eye, Receipt, Zap,
} from 'lucide-react';
import api from '../../../lib/api';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { StatusBadge } from '../../../components/StatusBadge';
import { SituationBadge } from '../../../components/SituationBadge';
import { PaymentPanel } from '../../../components/PaymentPanel';
import { PayModal } from '../../../components/PayModal';
import { Modal } from '../../../components/Modal';
import { ProductThumb, TechSheetLinks, useOpenAttachment } from '../../../components/ProductMedia';
import { PaymentHistory } from '../../../components/PaymentHistory';
import { openProtectedFile } from '../../../lib/files';
import { Alert, Field, LoadingState, EmptyState, ProgressBar } from '../../../components/ui';
import { cn, dueLabel, formatCurrency, formatDate, formatDateTime, formatOrderNumber, getErrorMessage, percent } from '../../../lib/utils';
import { orderStatusLabel } from '../../../lib/constants';
import { computeSituationLabel } from '../../../lib/situation';
import type { ServiceOrderDetail, ServiceOrderItem } from '../../../types';

type ConferenceRow = { approved: number; rejected: number; reason: string };
type ConfirmAction = { kind: 'cancel' | 'finalize'; title: string; message: string } | null;

const ACTIVE_STATUSES = ['ACEITA', 'EM_PRODUCAO', 'PARCIALMENTE_ENTREGUE', 'CONFERENCIA'];

const pendingProduction = (it: ServiceOrderItem) => Math.max(0, it.quantityRequested + it.quantityRejected - it.quantityProduced);
const pendingDelivery = (it: ServiceOrderItem) => Math.max(0, it.quantityRequested - it.quantityDelivered + it.quantityRejected);

export function ServiceOrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { isAdmin, isStaff, isSeamstress } = useAuth();
  const toast = useToast();
  const [order, setOrder] = useState<ServiceOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [modalError, setModalError] = useState('');

  const [productionModal, setProductionModal] = useState(false);
  const [productionItemId, setProductionItemId] = useState('');
  const [productionQty, setProductionQty] = useState(1);
  const [productionNotes, setProductionNotes] = useState('');

  const [deliveryModal, setDeliveryModal] = useState(false);
  const [deliveryItems, setDeliveryItems] = useState<Record<string, number>>({});
  const [deliveryNotes, setDeliveryNotes] = useState('');

  const [conferenceModal, setConferenceModal] = useState(false);
  const [conferenceDeliveryId, setConferenceDeliveryId] = useState('');
  const [conferenceItems, setConferenceItems] = useState<Record<string, ConferenceRow>>({});

  const [rejectModal, setRejectModal] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const [confirm, setConfirm] = useState<ConfirmAction>(null);
  const [confirmReason, setConfirmReason] = useState('');

  const [payModal, setPayModal] = useState<'full' | 'partial' | null>(null);
  const [pdfModal, setPdfModal] = useState(false);
  const [pdfPrices, setPdfPrices] = useState(true);
  const [pdfLoading, setPdfLoading] = useState(false);
  const openAttachment = useOpenAttachment();
  const [links, setLinks] = useState<{ signUrl: string; publicUrl: string; whatsappUrl?: string } | null>(null);

  const load = useCallback((silent = false) => {
    if (!silent) setLoading(true);
    return api.get(`/service-orders/${id}`)
      .then((res) => { setOrder(res.data); setLoadError(''); })
      .catch((err) => setLoadError(getErrorMessage(err, 'Erro ao carregar OS')))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => { load(); }, [load]);

  // Links ativos já gerados anteriormente
  useEffect(() => {
    if (order?.activeToken && order.status === 'AGUARDANDO_ACEITE') {
      const origin = window.location.origin;
      setLinks((prev) => prev ?? { signUrl: `${origin}/assinar/${order.activeToken}`, publicUrl: `${origin}/aceite/${order.activeToken}` });
    } else if (order && order.status !== 'AGUARDANDO_ACEITE') {
      setLinks(null);
    }
  }, [order]);

  const run = async (fn: () => Promise<unknown>, successMsg: string, onDone?: () => void) => {
    setActionLoading(true);
    setModalError('');
    try {
      await fn();
      toast.success(successMsg);
      onDone?.();
      await load(true);
    } catch (err) {
      const msg = getErrorMessage(err);
      setModalError(msg);
      // Com modal aberto o erro já aparece dentro dele
      const modalOpen = productionModal || deliveryModal || conferenceModal || rejectModal || confirm !== null;
      if (!modalOpen) toast.error(msg);
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) return <LoadingState label="Carregando OS..." />;
  if (!order) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="OS não encontrada"
        description={loadError || 'Ela pode ter sido removida ou você não tem acesso.'}
        action={<Link to="/ordens-servico/ordens" className="btn-secondary">Voltar para ordens</Link>}
      />
    );
  }

  const activePayment = order.payments?.find((p) => p.status !== 'CANCELADO') || order.payments?.[0];
  const totalApproved = order.items.reduce((s, it) => s + it.quantityApproved, 0);
  const totalDelivered = order.items.reduce((s, it) => s + it.quantityDelivered, 0);
  const totalProduced = order.items.reduce((s, it) => s + it.quantityProduced, 0);
  const situationLabel = activePayment && order.status !== 'CANCELADA'
    ? computeSituationLabel(order.status, order.totalPieces, totalApproved, totalDelivered, activePayment.status)
    : undefined;

  const isActive = ACTIVE_STATUSES.includes(order.status);
  const isClosed = ['FINALIZADA', 'CANCELADA'].includes(order.status);
  const canRespond = isSeamstress && order.requiresAcceptance && order.status === 'AGUARDANDO_ACEITE';
  const canProduce = isActive && order.items.some((it) => pendingProduction(it) > 0);
  const canDeliver = isActive && order.items.some((it) => pendingDelivery(it) > 0);
  const canSendLink = isAdmin && order.requiresAcceptance && ['RASCUNHO', 'RECUSADA', 'AGUARDANDO_ACEITE'].includes(order.status);
  const canSendSummary = isAdmin && !order.requiresAcceptance && !isClosed;
  const totalPaidPieces = order.items.reduce((s, it) => s + (it.quantityPaid || 0), 0);
  const paymentRecords = activePayment?.records || [];
  const canFinalize = isAdmin && ['EM_PRODUCAO', 'PARCIALMENTE_ENTREGUE', 'CONFERENCIA'].includes(order.status)
    && !order.deliveries.some((d) => d.status === 'AGUARDANDO_CONFERENCIA');
  const pendingConference = order.deliveries.filter((d) => d.status === 'AGUARDANDO_CONFERENCIA').length;

  const progressProduction = percent(totalProduced, order.totalPieces);
  const progressDelivery = percent(totalDelivered, order.totalPieces);
  const progressApproved = percent(totalApproved, order.totalPieces);
  const progressPayment = activePayment ? percent(activePayment.paidAmount, activePayment.calculatedAmount) : 0;

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Link copiado!');
    } catch {
      toast.error('Não foi possível copiar. Selecione o link e copie manualmente.');
    }
  };

  const handleGenerateLink = async (openWhatsapp: boolean) => {
    // Abre a aba antes da requisição para não ser bloqueada como pop-up
    const win = openWhatsapp ? window.open('', '_blank') : null;
    setActionLoading(true);
    try {
      const res = await api.post(`/acceptance/generate-link/${order.id}`);
      setLinks({ signUrl: res.data.signUrl, publicUrl: res.data.publicUrl, whatsappUrl: res.data.whatsappUrl });
      if (win) win.location.href = res.data.whatsappUrl;
      toast.success(openWhatsapp ? 'Link gerado e WhatsApp aberto' : 'Novos links de aceite gerados');
      await load(true);
    } catch (err) {
      win?.close();
      toast.error(getErrorMessage(err, 'Erro ao gerar link'));
    } finally {
      setActionLoading(false);
    }
  };

  const openProduction = () => {
    const first = order.items.find((it) => pendingProduction(it) > 0);
    setProductionItemId(first?.id || '');
    setProductionQty(first ? pendingProduction(first) : 1);
    setProductionNotes('');
    setModalError('');
    setProductionModal(true);
  };

  const openDelivery = () => {
    const initial: Record<string, number> = {};
    order.items.forEach((it) => {
      const pending = pendingDelivery(it);
      if (pending > 0) initial[it.id] = Math.min(pending, Math.max(0, it.quantityProduced - (it.quantityDelivered - it.quantityRejected)));
    });
    setDeliveryItems(initial);
    setDeliveryNotes('');
    setModalError('');
    setDeliveryModal(true);
  };

  const openConference = (deliveryId: string) => {
    const delivery = order.deliveries.find((d) => d.id === deliveryId);
    if (!delivery) return;
    const initial: Record<string, ConferenceRow> = {};
    delivery.items.forEach((it) => { initial[it.id] = { approved: it.quantityDelivered, rejected: 0, reason: '' }; });
    setConferenceDeliveryId(deliveryId);
    setConferenceItems(initial);
    setModalError('');
    setConferenceModal(true);
  };

  const handlePdf = async (download: boolean) => {
    setPdfLoading(true);
    try {
      const name = `OS-${String(order.orderNumber).padStart(6, '0')}${pdfPrices ? '' : '-sem-valores'}.pdf`;
      await openProtectedFile(`/service-orders/${order.id}/pdf?precos=${pdfPrices ? 1 : 0}`, name, download);
      setPdfModal(false);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Erro ao gerar PDF'));
    } finally {
      setPdfLoading(false);
    }
  };

  const sendSummary = () => {
    const lines = [
      `Olá, ${order.thirdParty.name}!`,
      `Segue a Ordem de Serviço ${formatOrderNumber(order.orderNumber)}:`,
      '',
      ...order.items.map((it) => `• ${it.quantityRequested}× ${it.productName}${it.description ? ` (${it.description})` : ''}`),
      '',
      `Total: ${order.totalPieces} peças`,
      `Valor: ${formatCurrency(order.totalAmount)}`,
      `Prazo de entrega: ${formatDate(order.dueDate)}`,
      ...(order.notes ? ['', `Obs.: ${order.notes}`] : []),
    ];
    const digits = order.thirdParty.whatsapp.replace(/\D/g, '');
    const phone = digits.startsWith('55') && digits.length > 11 ? digits : `55${digits}`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`, '_blank');
  };

  const conferenceDelivery = order.deliveries.find((d) => d.id === conferenceDeliveryId);
  const selectedProductionItem = order.items.find((it) => it.id === productionItemId);
  const deliveryTotal = Object.values(deliveryItems).reduce((s, q) => s + (q || 0), 0);

  return (
    <div className="page-container">
      <Link to="/ordens-servico/ordens" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" /> Voltar para ordens
      </Link>

      {canRespond && (
        <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center">
          <AlertTriangle className="hidden h-5 w-5 shrink-0 text-amber-600 sm:block" />
          <p className="flex-1 text-sm text-amber-900">
            Esta OS está <strong>aguardando seu aceite</strong>. Confira itens, valores e prazo antes de responder.
          </p>
          <div className="flex gap-2">
            <button onClick={() => { setRejectReason(''); setModalError(''); setRejectModal(true); }} disabled={actionLoading} className="btn-secondary btn-sm flex-1"><XCircle className="h-4 w-4" /> Recusar</button>
            <button onClick={() => run(() => api.post(`/acceptance/auth/${order.id}/accept`), 'Ordem de serviço aceita!')} disabled={actionLoading} className="btn-primary btn-sm flex-1"><CheckCircle className="h-4 w-4" /> Aceitar OS</button>
          </div>
        </div>
      )}

      {isAdmin && pendingConference > 0 && (
        <Alert type="warning" className="mb-4">
          {pendingConference === 1 ? 'Há 1 remessa' : `Há ${pendingConference} remessas`} aguardando conferência.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
          {/* Cabeçalho */}
          <div className="card overflow-hidden p-0">
            <div className="relative overflow-hidden bg-gradient-to-br from-brand-600 via-brand-700 to-brand-800 px-5 py-6 text-white sm:px-6">
              <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white/5" />
              <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-widest text-brand-200">Ordem de Serviço</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <h1 className="text-3xl font-bold">{formatOrderNumber(order.orderNumber)}</h1>
                    {order.isDelayed && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-500 px-2.5 py-0.5 text-xs font-bold">
                        <AlertTriangle className="h-3 w-3" /> Atrasada
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-brand-100">Versão {order.version} · Criada em {formatDate(order.createdAt)}</p>
                </div>
                <div className="sm:text-right">
                  <p className="text-3xl font-bold">{formatCurrency(order.totalAmount)}</p>
                  <p className="text-sm text-brand-100">{order.totalPieces} peças · {order.pricingModel === 'FIXED_PRICE' ? 'Preço fechado' : 'Por peça'}</p>
                </div>
              </div>
              <div className="relative mt-4 flex flex-wrap gap-2">
                <StatusBadge status={order.status} label={orderStatusLabel(order.status, order.requiresAcceptance)} className="bg-white text-brand-800" />
                {!order.requiresAcceptance && <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold"><Zap className="h-3 w-3" /> Sem aceite</span>}
                {situationLabel && <SituationBadge situation={situationLabel} />}
              </div>
            </div>

            <div className="grid gap-3 p-4 sm:grid-cols-3 sm:p-5">
              <div className="info-tile">
                <p className="info-tile-label">Costureira</p>
                <p className="info-tile-value truncate">{order.thirdParty.name}</p>
              </div>
              <div className={cn('info-tile', order.isDelayed && 'bg-red-50')}>
                <p className="info-tile-label">Prazo de entrega</p>
                <p className={cn('info-tile-value', order.isDelayed && 'text-red-700')}>
                  {formatDate(order.dueDate)}
                  {!isClosed && <span className="ml-1.5 text-xs font-medium text-slate-500">({dueLabel(order.dueDate)})</span>}
                </p>
              </div>
              <div className="info-tile">
                <p className="info-tile-label">Criada por</p>
                <p className="info-tile-value truncate">{order.createdByUser.name}</p>
              </div>
            </div>

            {order.notes && (
              <div className="mx-4 mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:mx-5">
                <strong>Observações:</strong> {order.notes}
              </div>
            )}

            {(
              <div className="flex flex-wrap gap-2 border-t border-slate-100 px-4 py-4 sm:px-5">
                <button onClick={() => setPdfModal(true)} className="btn-secondary btn-sm"><FileDown className="h-4 w-4" /> PDF da OS</button>
                {canSendSummary && (
                  <button onClick={sendSummary} className="btn-primary btn-sm bg-green-600 hover:bg-green-700"><MessageCircle className="h-4 w-4" /> Enviar por WhatsApp</button>
                )}
                {canSendLink && (
                  <>
                    <button onClick={() => handleGenerateLink(true)} disabled={actionLoading} className="btn-primary btn-sm bg-green-600 hover:bg-green-700">
                      <MessageCircle className="h-4 w-4" /> Enviar por WhatsApp
                    </button>
                    <button onClick={() => handleGenerateLink(false)} disabled={actionLoading} className="btn-secondary btn-sm">
                      <Link2 className="h-4 w-4" /> {order.activeToken ? 'Gerar novo link' : 'Gerar links'}
                    </button>
                  </>
                )}
                {canProduce && <button onClick={openProduction} className="btn-secondary btn-sm"><Factory className="h-4 w-4" /> Apontar produção</button>}
                {canDeliver && <button onClick={openDelivery} className="btn-secondary btn-sm"><Truck className="h-4 w-4" /> Registrar entrega</button>}
                {isAdmin && !isClosed && (
                  <Link to={`/ordens-servico/ordens/${order.id}/editar`} className="btn-secondary btn-sm"><Pencil className="h-4 w-4" /> Editar</Link>
                )}
                {canFinalize && (
                  <button
                    onClick={() => { setConfirmReason(''); setConfirm({ kind: 'finalize', title: 'Finalizar OS', message: `Finalizar a OS com ${totalApproved} de ${order.totalPieces} peças aprovadas? O pagamento será calculado sobre as peças aprovadas.` }); }}
                    className="btn-secondary btn-sm"
                  >
                    <Flag className="h-4 w-4" /> Finalizar
                  </button>
                )}
                {isAdmin && !isClosed && (
                  <button
                    onClick={() => { setConfirmReason(''); setConfirm({ kind: 'cancel', title: 'Cancelar OS', message: 'A OS será cancelada, os links de aceite serão invalidados e pagamentos sem baixa serão cancelados. Esta ação não pode ser desfeita.' }); }}
                    disabled={actionLoading}
                    className="btn-sm inline-flex items-center gap-2 rounded-lg px-3 font-semibold text-red-600 transition hover:bg-red-50 sm:ml-auto"
                  >
                    <XCircle className="h-4 w-4" /> Cancelar OS
                  </button>
                )}
              </div>
            )}

            {isAdmin && links && order.status === 'AGUARDANDO_ACEITE' && (
              <div className="space-y-2 border-t border-slate-100 bg-slate-50/60 px-4 py-4 sm:px-5">
                <p className="section-title text-xs">Links para a costureira</p>
                {[
                  { label: 'Assinar com login', icon: PenLine, url: links.signUrl },
                  { label: 'Aceite direto (sem login)', icon: Link2, url: links.publicUrl },
                ].map((l) => (
                  <div key={l.label} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
                    <l.icon className="h-4 w-4 shrink-0 text-brand-600" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-700">{l.label}</p>
                      <p className="truncate text-xs text-slate-400">{l.url}</p>
                    </div>
                    <button onClick={() => copy(l.url)} className="icon-btn" aria-label={`Copiar ${l.label}`}><Copy className="h-4 w-4" /></button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Itens */}
          <div className="card overflow-hidden p-0">
            <div className="card-header">
              <h3 className="flex items-center gap-2 font-semibold text-slate-900"><Package className="h-4 w-4 text-brand-500" /> Itens da OS</h3>
              <span className="text-xs text-slate-400">{order.items.length} {order.items.length === 1 ? 'item' : 'itens'}</span>
            </div>

            <div className="divide-y divide-slate-100 lg:hidden">
              {order.items.map((it) => (
                <div key={it.id} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 gap-3">
                      <ProductThumb productId={it.product?.id} attachments={it.product?.attachments} className="h-12 w-12" onClick={() => { const img = it.product?.attachments.find((a) => a.kind === 'IMAGE'); if (img && it.product) openAttachment(it.product.id, img); }} />
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">{it.productName}</p>
                        {it.description && <p className="text-xs text-slate-500">{it.description}</p>}
                        <TechSheetLinks productId={it.product?.id} attachments={it.product?.attachments} />
                      </div>
                    </div>
                    <p className="shrink-0 font-semibold">{formatCurrency(it.totalPrice)}</p>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{it.quantityRequested} un × {formatCurrency(it.unitPrice)}</p>
                  <div className="mt-3 grid grid-cols-5 gap-1 text-center text-[11px]">
                    <div className="rounded-lg bg-indigo-50 py-1.5"><p className="font-bold text-indigo-700">{it.quantityProduced}</p><p className="text-indigo-500">Prod.</p></div>
                    <div className="rounded-lg bg-purple-50 py-1.5"><p className="font-bold text-purple-700">{it.quantityDelivered}</p><p className="text-purple-500">Entr.</p></div>
                    <div className="rounded-lg bg-green-50 py-1.5"><p className="font-bold text-green-700">{it.quantityApproved}</p><p className="text-green-600">Aprov.</p></div>
                    <div className="rounded-lg bg-red-50 py-1.5"><p className="font-bold text-red-700">{it.quantityRejected}</p><p className="text-red-500">Rej.</p></div>
                    <div className="rounded-lg bg-emerald-50 py-1.5"><p className="font-bold text-emerald-700">{it.quantityPaid}</p><p className="text-emerald-600">Pagas</p></div>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden overflow-x-auto lg:block">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="text-left">Produto</th>
                    <th className="text-center">Solic.</th>
                    <th className="text-center">Produz.</th>
                    <th className="text-center">Entreg.</th>
                    <th className="text-center">Aprov.</th>
                    <th className="text-center">Rejeit.</th>
                    <th className="text-center">Pagas</th>
                    <th className="text-right">Unit.</th>
                    <th className="text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((it) => (
                    <tr key={it.id}>
                      <td className="min-w-[240px]">
                        <div className="flex gap-3">
                          <ProductThumb productId={it.product?.id} attachments={it.product?.attachments} className="h-11 w-11" onClick={() => { const img = it.product?.attachments.find((a) => a.kind === 'IMAGE'); if (img && it.product) openAttachment(it.product.id, img); }} />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900">{it.productName}</p>
                            {it.product?.sku && <p className="font-mono text-[10px] text-slate-400">{it.product.sku}</p>}
                            {it.description && <p className="text-xs text-slate-400">{it.description}</p>}
                            {it.rejectionReason && <p className="text-xs text-red-500">Rejeição: {it.rejectionReason}</p>}
                            <TechSheetLinks productId={it.product?.id} attachments={it.product?.attachments} />
                          </div>
                        </div>
                      </td>
                      <td className="text-center font-medium">{it.quantityRequested}</td>
                      <td className="text-center font-semibold text-indigo-600">{it.quantityProduced}</td>
                      <td className="text-center font-semibold text-purple-600">{it.quantityDelivered}</td>
                      <td className="text-center font-semibold text-green-600">{it.quantityApproved}</td>
                      <td className="text-center font-semibold text-red-600">{it.quantityRejected}</td>
                      <td className="text-center font-semibold text-emerald-600">{it.quantityPaid}</td>
                      <td className="text-right text-slate-500">{formatCurrency(it.unitPrice)}</td>
                      <td className="text-right font-semibold">{formatCurrency(it.totalPrice)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-slate-200 bg-slate-50/80 text-sm">
                  <tr>
                    <td className="px-4 py-3 font-semibold">Total</td>
                    <td className="px-4 py-3 text-center font-semibold">{order.totalPieces}</td>
                    <td className="px-4 py-3 text-center font-semibold text-indigo-600">{totalProduced}</td>
                    <td className="px-4 py-3 text-center font-semibold text-purple-600">{totalDelivered}</td>
                    <td className="px-4 py-3 text-center font-semibold text-green-600">{totalApproved}</td>
                    <td className="px-4 py-3 text-center font-semibold text-red-600">{order.items.reduce((s, it) => s + it.quantityRejected, 0)}</td>
                    <td className="px-4 py-3 text-center font-semibold text-emerald-600">{totalPaidPieces}</td>
                    <td />
                    <td className="px-4 py-3 text-right font-bold">{formatCurrency(order.totalAmount)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Entregas */}
          {order.deliveries.length > 0 && (
            <div className="card">
              <h3 className="mb-4 flex items-center gap-2 font-semibold text-slate-900"><Truck className="h-4 w-4 text-brand-500" /> Remessas de entrega</h3>
              <div className="space-y-3">
                {order.deliveries.map((d) => (
                  <div key={d.id} className={cn('rounded-xl border p-4', d.status === 'AGUARDANDO_CONFERENCIA' ? 'border-amber-200 bg-amber-50/40' : 'border-slate-200 bg-slate-50/40')}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-slate-900">Remessa #{d.deliveryNumber}</span>
                        <span className="ml-2 text-xs text-slate-500">{formatDateTime(d.deliveryDate)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={d.status} type="delivery" />
                        {isAdmin && d.status === 'AGUARDANDO_CONFERENCIA' && (
                          <button onClick={() => openConference(d.id)} className="btn-primary btn-sm"><ClipboardCheck className="h-4 w-4" /> Conferir</button>
                        )}
                      </div>
                    </div>
                    <ul className="mt-3 space-y-1 text-sm text-slate-600">
                      {d.items.map((it) => (
                        <li key={it.id} className="flex flex-wrap items-center justify-between gap-x-3">
                          <span>{it.serviceOrderItem?.productName}</span>
                          <span className="text-xs">
                            <strong>{it.quantityDelivered}</strong> entregues
                            {d.status !== 'AGUARDANDO_CONFERENCIA' && (
                              <> · <span className="text-green-600">{it.quantityApproved} aprov.</span> · <span className="text-red-600">{it.quantityRejected} rej.</span></>
                            )}
                          </span>
                          {it.rejectionReason && <span className="w-full text-xs text-red-500">Motivo: {it.rejectionReason}</span>}
                        </li>
                      ))}
                    </ul>
                    {(d.notes || d.conferencedBy) && (
                      <p className="mt-2 text-xs text-slate-400">
                        {d.notes && <>Obs: {d.notes}</>}
                        {d.notes && d.conferencedBy && ' · '}
                        {d.conferencedBy && <>Conferido por {d.conferencedBy} em {formatDateTime(d.conferencedAt)}</>}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Histórico */}
          {order.statusHistory.length > 0 && (
            <div className="card">
              <h3 className="mb-4 flex items-center gap-2 font-semibold text-slate-900"><History className="h-4 w-4 text-brand-500" /> Histórico</h3>
              <ol className="relative space-y-4 border-l-2 border-slate-100 pl-5">
                {order.statusHistory.map((h, i) => (
                  <li key={h.id} className="relative">
                    <span className={cn('absolute -left-[27px] top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full ring-4 ring-white', i === 0 ? 'bg-brand-600' : 'bg-slate-300')} />
                    <p className="text-sm font-medium text-slate-800">
                      {h.fromStatus === 'NOVA' ? 'Nova' : orderStatusLabel(h.fromStatus, order.requiresAcceptance)} → {orderStatusLabel(h.toStatus, order.requiresAcceptance)}
                    </p>
                    <p className="text-xs text-slate-400">{h.changedBy} · {formatDateTime(h.createdAt)}</p>
                    {h.reason && <p className="mt-0.5 text-xs text-slate-500">{h.reason}</p>}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>

        {/* Lateral */}
        <div className="min-w-0 space-y-4">
          {activePayment && (
            <PaymentPanel
              payment={activePayment}
              situationLabel={situationLabel}
              compact
              showActions={isAdmin && order.status !== 'CANCELADA'}
              onMarkPaid={() => setPayModal('full')}
              onMarkPartial={() => setPayModal('partial')}
            />
          )}

          <div className="card">
            <h4 className="mb-4 text-sm font-semibold text-slate-700">Progresso</h4>
            <div className="space-y-3.5">
              {[
                { label: 'Produção', pct: progressProduction, detail: `${totalProduced}/${order.totalPieces}`, color: 'bg-indigo-500' },
                { label: 'Entrega', pct: progressDelivery, detail: `${totalDelivered}/${order.totalPieces}`, color: 'bg-purple-500' },
                { label: 'Aprovação', pct: progressApproved, detail: `${totalApproved}/${order.totalPieces}`, color: 'bg-green-500' },
                { label: 'Peças pagas', pct: percent(totalPaidPieces, order.totalPieces), detail: `${totalPaidPieces}/${order.totalPieces}`, color: 'bg-emerald-400' },
                { label: 'Pagamento (valor)', pct: progressPayment, detail: `${progressPayment}%`, color: 'bg-emerald-600' },
              ].map((bar) => (
                <div key={bar.label}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-slate-500">{bar.label}</span>
                    <span className="font-semibold text-slate-700">{bar.detail}</span>
                  </div>
                  <ProgressBar value={bar.pct} color={bar.color} />
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <h4 className="mb-3 text-sm font-semibold text-slate-700">Costureira</h4>
            <p className="font-semibold text-slate-900">{order.thirdParty.name}</p>
            {order.thirdParty.city && <p className="text-sm text-slate-500">{order.thirdParty.city}{order.thirdParty.state ? ` - ${order.thirdParty.state}` : ''}</p>}
            <div className="mt-3 space-y-2 text-sm">
              {order.thirdParty.whatsapp && (
                <a href={`https://wa.me/55${order.thirdParty.whatsapp.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-green-700 hover:underline">
                  <Phone className="h-4 w-4" /> {order.thirdParty.whatsapp}
                </a>
              )}
              {isStaff && order.thirdParty.pixKey && (
                <p className="text-slate-600"><span className="text-slate-400">PIX{order.thirdParty.pixType ? ` (${order.thirdParty.pixType})` : ''}:</span> <span className="break-all font-medium">{order.thirdParty.pixKey}</span></p>
              )}
            </div>
          </div>

          {paymentRecords.length > 0 && (
            <div className="card">
              <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-700"><Receipt className="h-4 w-4 text-green-600" /> Histórico de pagamentos</h4>
              <PaymentHistory records={paymentRecords} />
            </div>
          )}

          {order.acceptanceRecords.length > 0 && (
            <div className="card">
              <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-700"><ShieldCheck className="h-4 w-4 text-green-600" /> Evidências de aceite</h4>
              <ul className="space-y-3">
                {order.acceptanceRecords.map((r) => (
                  <li key={r.id} className="rounded-xl bg-slate-50 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn('inline-flex items-center gap-1 font-bold', r.action === 'ACEITO' ? 'text-green-700' : 'text-red-700')}>
                        {r.action === 'ACEITO' ? <Check className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                        {r.action === 'ACEITO' ? 'Aceita' : 'Recusada'} · v{r.version}
                      </span>
                      <span className="text-slate-400">{formatDateTime(r.timestamp)}</span>
                    </div>
                    {r.rejectionReason && <p className="mt-1 text-red-600">Motivo: {r.rejectionReason}</p>}
                    {isStaff && r.ipAddress && <p className="mt-1 text-slate-400">IP: {r.ipAddress}</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* PDF */}
      <Modal
        open={pdfModal}
        onClose={() => setPdfModal(false)}
        title={`PDF da OS ${formatOrderNumber(order.orderNumber)}`}
        description="Documento com dados da empresa, do prestador e dos itens"
        size="sm"
        footer={
          <>
            <button onClick={() => handlePdf(true)} disabled={pdfLoading} className="btn-secondary"><FileDown className="h-4 w-4" /> Baixar</button>
            <button onClick={() => handlePdf(false)} disabled={pdfLoading} className="btn-primary"><Eye className="h-4 w-4" /> {pdfLoading ? 'Gerando...' : 'Visualizar'}</button>
          </>
        }
      >
        <div className="space-y-2">
          {[
            { value: true, title: 'Com valores', text: 'Preço unitário, totais, valores pagos e dados de PIX.' },
            { value: false, title: 'Sem valores', text: 'Somente itens e quantidades — ideal para enviar à produção.' },
          ].map((opt) => (
            <label key={opt.title} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition', pdfPrices === opt.value ? 'border-brand-400 bg-brand-50/60 ring-2 ring-brand-500/10' : 'border-slate-200 hover:border-slate-300')}>
              <input type="radio" name="pdf-prices" checked={pdfPrices === opt.value} onChange={() => setPdfPrices(opt.value)} className="mt-1 h-4 w-4 text-brand-600" />
              <span>
                <span className="block text-sm font-semibold text-slate-800">{opt.title}</span>
                <span className="block text-xs text-slate-500">{opt.text}</span>
              </span>
            </label>
          ))}
        </div>
      </Modal>

      {/* Pagamento */}
      <PayModal
        open={payModal !== null}
        initialMode={payModal || 'full'}
        onClose={() => setPayModal(null)}
        payment={activePayment || null}
        orderNumber={order.orderNumber}
        seamstressName={order.thirdParty.name}
        pixKey={order.thirdParty.pixKey}
        pixType={order.thirdParty.pixType}
        onPaid={(full) => {
          setPayModal(null);
          toast.success(full ? 'Pagamento quitado!' : 'Pagamento parcial registrado');
          load(true);
        }}
      />

      {/* Produção */}
      <Modal
        open={productionModal}
        onClose={() => setProductionModal(false)}
        title="Apontar produção"
        description="Informe quantas peças foram produzidas"
        footer={
          <>
            <button onClick={() => setProductionModal(false)} className="btn-secondary">Cancelar</button>
            <button
              onClick={() => run(
                () => api.post('/production', { serviceOrderItemId: productionItemId, quantity: productionQty, notes: productionNotes || null }),
                'Produção registrada!',
                () => setProductionModal(false)
              )}
              disabled={actionLoading || !productionItemId || productionQty < 1}
              className="btn-primary"
            >
              {actionLoading ? 'Salvando...' : 'Registrar'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {modalError && <Alert onClose={() => setModalError('')}>{modalError}</Alert>}
          <Field label="Item">
            <select value={productionItemId} onChange={(e) => { setProductionItemId(e.target.value); const it = order.items.find((i) => i.id === e.target.value); if (it) setProductionQty(Math.max(1, pendingProduction(it))); }} className="input-field">
              {order.items.map((it) => (
                <option key={it.id} value={it.id} disabled={pendingProduction(it) === 0}>
                  {it.productName} — faltam {pendingProduction(it)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Quantidade produzida" hint={selectedProductionItem ? `Máximo: ${pendingProduction(selectedProductionItem)}` : undefined}>
            <input type="number" min="1" max={selectedProductionItem ? pendingProduction(selectedProductionItem) : undefined} value={productionQty || ''} onChange={(e) => setProductionQty(parseInt(e.target.value) || 0)} className="input-field" />
          </Field>
          <Field label="Observações">
            <textarea value={productionNotes} onChange={(e) => setProductionNotes(e.target.value)} className="input-field" rows={2} />
          </Field>
        </div>
      </Modal>

      {/* Entrega */}
      <Modal
        open={deliveryModal}
        onClose={() => setDeliveryModal(false)}
        title="Registrar entrega"
        description="Informe as quantidades enviadas nesta remessa"
        size="lg"
        footer={
          <>
            <button onClick={() => setDeliveryModal(false)} className="btn-secondary">Cancelar</button>
            <button
              onClick={() => {
                const items = Object.entries(deliveryItems).filter(([, qty]) => qty > 0).map(([serviceOrderItemId, quantityDelivered]) => ({ serviceOrderItemId, quantityDelivered }));
                if (items.length === 0) { setModalError('Informe ao menos um item com quantidade'); return; }
                run(() => api.post('/deliveries', { serviceOrderId: order.id, notes: deliveryNotes || null, items }), 'Entrega registrada! Aguardando conferência.', () => setDeliveryModal(false));
              }}
              disabled={actionLoading || deliveryTotal === 0}
              className="btn-primary"
            >
              {actionLoading ? 'Salvando...' : `Registrar ${deliveryTotal} peça${deliveryTotal === 1 ? '' : 's'}`}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {modalError && <Alert onClose={() => setModalError('')}>{modalError}</Alert>}
          {order.items.filter((it) => pendingDelivery(it) > 0).map((it) => {
            const pending = pendingDelivery(it);
            return (
              <div key={it.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{it.productName}</p>
                  <p className="text-xs text-slate-500">Pendente: {pending} · Produzido: {it.quantityProduced}</p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max={pending}
                    value={deliveryItems[it.id] ?? 0}
                    onChange={(e) => setDeliveryItems({ ...deliveryItems, [it.id]: Math.min(pending, Math.max(0, parseInt(e.target.value) || 0)) })}
                    className="input-field w-24 text-center"
                  />
                  <button type="button" onClick={() => setDeliveryItems({ ...deliveryItems, [it.id]: pending })} className="btn-ghost btn-sm">Tudo</button>
                </div>
              </div>
            );
          })}
          <Field label="Observações">
            <textarea value={deliveryNotes} onChange={(e) => setDeliveryNotes(e.target.value)} className="input-field" rows={2} placeholder="Ex.: entregue na portaria" />
          </Field>
        </div>
      </Modal>

      {/* Conferência */}
      <Modal
        open={conferenceModal}
        onClose={() => setConferenceModal(false)}
        title={`Conferência da remessa #${conferenceDelivery?.deliveryNumber ?? ''}`}
        description="Informe as peças aprovadas e rejeitadas. Peças não contabilizadas voltam como pendentes."
        size="lg"
        footer={
          <>
            <button onClick={() => setConferenceModal(false)} className="btn-secondary">Cancelar</button>
            <button
              onClick={() => {
                const items = Object.entries(conferenceItems).map(([deliveryItemId, d]) => ({
                  deliveryItemId, quantityApproved: d.approved, quantityRejected: d.rejected, rejectionReason: d.reason || null,
                }));
                run(() => api.post(`/deliveries/${conferenceDeliveryId}/conference`, { items, finalizeOrderIfComplete: true }), 'Conferência registrada!', () => setConferenceModal(false));
              }}
              disabled={actionLoading}
              className="btn-primary"
            >
              {actionLoading ? 'Salvando...' : 'Confirmar conferência'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {modalError && <Alert onClose={() => setModalError('')}>{modalError}</Alert>}
          {Object.entries(conferenceItems).map(([deliveryItemId, data]) => {
            const item = conferenceDelivery?.items.find((i) => i.id === deliveryItemId);
            const delivered = item?.quantityDelivered ?? 0;
            const over = data.approved + data.rejected > delivered;
            const set = (patch: Partial<ConferenceRow>) => setConferenceItems({ ...conferenceItems, [deliveryItemId]: { ...data, ...patch } });
            return (
              <div key={deliveryItemId} className={cn('rounded-xl border p-4', over ? 'border-red-300 bg-red-50/40' : 'border-slate-200')}>
                <p className="mb-3 text-sm font-medium">{item?.serviceOrderItem?.productName} <span className="text-slate-400">— entregue: {delivered}</span></p>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Aprovadas">
                    <input type="number" min="0" max={delivered} value={data.approved} onChange={(e) => set({ approved: Math.max(0, parseInt(e.target.value) || 0) })} className="input-field" />
                  </Field>
                  <Field label="Rejeitadas">
                    <input type="number" min="0" max={delivered} value={data.rejected} onChange={(e) => { const rejected = Math.max(0, parseInt(e.target.value) || 0); set({ rejected, approved: Math.max(0, Math.min(data.approved, delivered - rejected)) }); }} className="input-field" />
                  </Field>
                </div>
                {data.rejected > 0 && (
                  <input value={data.reason} onChange={(e) => set({ reason: e.target.value })} className="input-field mt-3" placeholder="Motivo da rejeição (obrigatório)" />
                )}
                {over && <p className="mt-2 text-xs text-red-600">Aprovadas + rejeitadas não pode passar de {delivered}.</p>}
              </div>
            );
          })}
        </div>
      </Modal>

      {/* Recusa (costureira) */}
      <Modal
        open={rejectModal}
        onClose={() => setRejectModal(false)}
        title="Recusar ordem de serviço"
        size="sm"
        footer={
          <>
            <button onClick={() => setRejectModal(false)} className="btn-secondary">Voltar</button>
            <button
              onClick={() => run(() => api.post(`/acceptance/auth/${order.id}/reject`, { reason: rejectReason }), 'Recusa registrada', () => setRejectModal(false))}
              disabled={actionLoading || rejectReason.trim().length < 3}
              className="btn-danger"
            >
              {actionLoading ? 'Enviando...' : 'Confirmar recusa'}
            </button>
          </>
        }
      >
        {modalError && <Alert className="mb-3" onClose={() => setModalError('')}>{modalError}</Alert>}
        <Field label="Motivo da recusa" required>
          <textarea value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} className="input-field" rows={3} placeholder="Ex.: prazo muito curto, valor abaixo do combinado..." autoFocus />
        </Field>
      </Modal>

      {/* Confirmação (cancelar/finalizar) */}
      <Modal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm?.title || ''}
        size="sm"
        footer={
          <>
            <button onClick={() => setConfirm(null)} className="btn-secondary">Voltar</button>
            <button
              onClick={() => {
                if (!confirm) return;
                const nextStatus = confirm.kind === 'cancel' ? 'CANCELADA' : 'FINALIZADA';
                const reason = confirmReason || (confirm.kind === 'cancel' ? 'Cancelada pelo administrador' : 'Finalizada pelo administrador');
                run(() => api.patch(`/service-orders/${order.id}/status`, { nextStatus, reason }), confirm.kind === 'cancel' ? 'OS cancelada' : 'OS finalizada', () => setConfirm(null));
              }}
              disabled={actionLoading}
              className={confirm?.kind === 'cancel' ? 'btn-danger' : 'btn-primary'}
            >
              {actionLoading ? 'Salvando...' : confirm?.kind === 'cancel' ? 'Cancelar OS' : 'Finalizar OS'}
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-600">{confirm?.message}</p>
        <Field label="Motivo (opcional)" className="mt-4">
          <input value={confirmReason} onChange={(e) => setConfirmReason(e.target.value)} className="input-field" />
        </Field>
      </Modal>
    </div>
  );
}
