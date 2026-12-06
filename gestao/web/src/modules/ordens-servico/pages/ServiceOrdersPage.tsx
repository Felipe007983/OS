import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Search, AlertTriangle, Package, Truck, Wallet, ClipboardList, X, CalendarClock } from 'lucide-react';
import api from '../../../lib/api';
import { useAuth } from '../../../context/AuthContext';
import { PageHeader } from '../../../components/PageHeader';
import { StatusBadge } from '../../../components/StatusBadge';
import { SituationBadge } from '../../../components/SituationBadge';
import { Alert, EmptyState, LoadingState, ProgressBar } from '../../../components/ui';
import { useDebounce } from '../../../lib/hooks';
import { cn, dueLabel, formatCurrency, formatDate, getErrorMessage, percent } from '../../../lib/utils';
import { OS_STATUS_LABELS, orderStatusLabel } from '../../../lib/constants';
import type { ServiceOrderListItem, ThirdParty } from '../../../types';

const SITUATION_FILTERS = [
  { value: 'TODOS', label: 'Todas situações' },
  { value: 'PENDENTE', label: 'Pendente pagamento', param: 'paymentStatus' },
  { value: 'PARCIAL', label: 'Pago parcial', param: 'paymentStatus' },
  { value: 'PAGO', label: 'Pago', param: 'paymentStatus' },
  { value: 'ENTREGUE_PARCIAL_PAGO_PARCIAL', label: 'Entregue parcial · pago parcial', param: 'situation' },
  { value: 'ENTREGUE_PARCIAL_PENDENTE', label: 'Entregue parcial · pendente', param: 'situation' },
  { value: 'ENTREGUE_E_PAGO', label: 'Entregue e pago', param: 'situation' },
  { value: 'ENTREGUE_PENDENTE', label: 'Entregue · pendente', param: 'situation' },
];

const STATUS_OPTIONS = ['RASCUNHO', 'AGUARDANDO_ACEITE', 'ACEITA', 'RECUSADA', 'EM_PRODUCAO', 'PARCIALMENTE_ENTREGUE', 'CONFERENCIA', 'FINALIZADA', 'CANCELADA'];

export function ServiceOrdersPage() {
  const { isAdmin, isStaff } = useAuth();
  const [orders, setOrders] = useState<ServiceOrderListItem[]>([]);
  const [thirdParties, setThirdParties] = useState<ThirdParty[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('TODOS');
  const [situationFilter, setSituationFilter] = useState('TODOS');
  const [searchParams] = useSearchParams();
  const [thirdPartyFilter, setThirdPartyFilter] = useState(searchParams.get('costureira') || 'TODAS');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const debouncedSearch = useDebounce(search);

  useEffect(() => {
    if (isStaff) api.get('/third-parties').then((res) => setThirdParties(res.data)).catch(() => {});
  }, [isStaff]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const filter = SITUATION_FILTERS.find((f) => f.value === situationFilter);
    const params: Record<string, string> = { search: debouncedSearch, status: statusFilter, thirdPartyId: thirdPartyFilter };
    if (filter && filter.value !== 'TODOS') {
      if (filter.param === 'paymentStatus') params.paymentStatus = filter.value;
      if (filter.param === 'situation') params.situation = filter.value;
    }
    api.get('/service-orders', { params })
      .then((res) => { if (!cancelled) setOrders(res.data); })
      .catch((err) => { if (!cancelled) setError(getErrorMessage(err, 'Erro ao carregar ordens')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [debouncedSearch, statusFilter, situationFilter, thirdPartyFilter]);

  const hasFilters = search || statusFilter !== 'TODOS' || situationFilter !== 'TODOS' || thirdPartyFilter !== 'TODAS';
  const clearFilters = () => {
    setSearch('');
    setStatusFilter('TODOS');
    setSituationFilter('TODOS');
    setThirdPartyFilter('TODAS');
  };

  const stats = [
    { label: 'Total', value: orders.length, cls: '' },
    { label: 'Aguardando aceite', value: orders.filter((o) => ['RASCUNHO', 'AGUARDANDO_ACEITE'].includes(o.status)).length, cls: 'stat-pill-amber' },
    { label: 'Em andamento', value: orders.filter((o) => ['ACEITA', 'EM_PRODUCAO', 'PARCIALMENTE_ENTREGUE', 'CONFERENCIA'].includes(o.status)).length, cls: 'stat-pill-blue' },
    { label: 'Atrasadas', value: orders.filter((o) => o.isDelayed).length, cls: 'border-l-4 border-l-red-400' },
    { label: 'Pagamento pendente', value: orders.filter((o) => o.payment && ['PENDENTE', 'PARCIAL'].includes(o.payment.status)).length, cls: 'border-l-4 border-l-indigo-400' },
    { label: 'Entregue e pago', value: orders.filter((o) => o.situationLabel === 'ENTREGUE_E_PAGO').length, cls: 'stat-pill-emerald' },
  ];

  return (
    <div className="page-container">
      <PageHeader
        title={isStaff ? 'Ordens de Serviço' : 'Minhas Ordens'}
        subtitle="Acompanhe produção, entregas e pagamentos em um só lugar"
        action={isAdmin ? <Link to="/ordens-servico/ordens/nova" className="btn-primary"><Plus className="h-4 w-4" /> Nova OS</Link> : undefined}
      />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {stats.map((s) => (
          <div key={s.label} className={cn('stat-pill', s.cls)}>
            <span className="stat-pill-label">{s.label}</span>
            <span className="stat-pill-value">{s.value}</span>
          </div>
        ))}
      </div>

      <div className="filter-bar">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nº, costureira, produto..." className="input-field pl-9" />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input-field w-full sm:w-48">
          <option value="TODOS">Todos os status</option>
          {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{OS_STATUS_LABELS[s]}</option>)}
          <option value="ATRASADA">⚠ Atrasadas</option>
        </select>
        <select value={situationFilter} onChange={(e) => setSituationFilter(e.target.value)} className="input-field w-full sm:w-52">
          {SITUATION_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </select>
        {isStaff && (
          <select value={thirdPartyFilter} onChange={(e) => setThirdPartyFilter(e.target.value)} className="input-field w-full sm:w-48">
            <option value="TODAS">Todas costureiras</option>
            {thirdParties.map((tp) => <option key={tp.id} value={tp.id}>{tp.name}</option>)}
          </select>
        )}
        {hasFilters && (
          <button onClick={clearFilters} className="btn-ghost btn-sm"><X className="h-3.5 w-3.5" /> Limpar</button>
        )}
      </div>

      {error && <Alert className="mb-4">{error}</Alert>}

      {loading ? (
        <LoadingState label="Carregando ordens..." />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={hasFilters ? 'Nenhuma OS encontrada com esses filtros' : 'Nenhuma ordem de serviço ainda'}
          description={hasFilters ? 'Tente ajustar ou limpar os filtros.' : isStaff ? 'Crie a primeira OS e envie para a costureira por WhatsApp.' : 'Quando a empresa enviar uma OS para você, ela aparecerá aqui.'}
          action={hasFilters ? <button onClick={clearFilters} className="btn-secondary">Limpar filtros</button> : isAdmin ? <Link to="/ordens-servico/ordens/nova" className="btn-primary"><Plus className="h-4 w-4" /> Nova OS</Link> : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {orders.map((os) => {
            const payPct = os.payment ? percent(os.payment.paidAmount, os.payment.calculatedAmount) : 0;
            const finished = ['FINALIZADA', 'CANCELADA'].includes(os.status);
            return (
              <Link key={os.id} to={`/ordens-servico/ordens/${os.id}`} className={cn('os-card group', os.status === 'CANCELADA' && 'opacity-70')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-bold text-slate-900 transition group-hover:text-brand-700">{os.formattedNumber}</span>
                      <StatusBadge status={os.status} label={orderStatusLabel(os.status, os.requiresAcceptance)} />
                    </div>
                    <p className="mt-1 truncate text-sm text-slate-500">{os.thirdParty.name}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-lg font-bold text-slate-900">{formatCurrency(os.totalAmount)}</p>
                    <p className="text-xs text-slate-400">{os.totalPieces} peças</p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {os.situationLabel && os.status !== 'CANCELADA' && <SituationBadge situation={os.situationLabel} />}
                  <span className={cn('inline-flex items-center gap-1 text-xs', os.isDelayed ? 'font-semibold text-red-600' : 'text-slate-500')}>
                    {os.isDelayed ? <AlertTriangle className="h-3.5 w-3.5" /> : <CalendarClock className="h-3.5 w-3.5" />}
                    Prazo {formatDate(os.dueDate)}{!finished && ` · ${dueLabel(os.dueDate)}`}
                  </span>
                </div>

                <div className="mt-4 space-y-2">
                  <div className="flex items-center gap-2">
                    <Package className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                    <span className="w-16 text-[11px] text-slate-500">Produção</span>
                    <ProgressBar value={os.metrics.progressProduction} color="bg-indigo-500" className="h-1.5 flex-1" />
                    <span className="w-9 text-right text-[11px] font-semibold text-slate-600">{os.metrics.progressProduction}%</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Truck className="h-3.5 w-3.5 shrink-0 text-purple-500" />
                    <span className="w-16 text-[11px] text-slate-500">Entrega</span>
                    <ProgressBar value={os.metrics.progressDelivery} color="bg-purple-500" className="h-1.5 flex-1" />
                    <span className="w-9 text-right text-[11px] font-semibold text-slate-600">{os.metrics.progressDelivery}%</span>
                  </div>
                  {os.payment && os.payment.status !== 'CANCELADO' && (
                    <div className="flex items-center gap-2">
                      <Wallet className="h-3.5 w-3.5 shrink-0 text-green-500" />
                      <span className="w-16 text-[11px] text-slate-500">Pagamento</span>
                      <ProgressBar value={payPct} color={os.payment.status === 'PAGO' ? 'bg-green-500' : 'bg-amber-500'} className="h-1.5 flex-1" />
                      <span className="w-9 text-right text-[11px] font-semibold text-slate-600">{payPct}%</span>
                    </div>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
