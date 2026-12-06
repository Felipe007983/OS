import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users, ClipboardList, Clock, AlertTriangle, Factory, CheckCircle,
  DollarSign, Package, TrendingUp, Wallet, CalendarClock, ArrowRight, Plus, Unlink,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from 'recharts';
import api from '../../../lib/api';
import { useAuth } from '../../../context/AuthContext';
import { PageHeader } from '../../../components/PageHeader';
import { KpiCard } from '../../../components/KpiCard';
import { StatusBadge } from '../../../components/StatusBadge';
import { Alert, EmptyState, LoadingState, ProgressBar } from '../../../components/ui';
import { cn, dueLabel, formatCurrency, formatDate, formatOrderNumber, getErrorMessage, percent } from '../../../lib/utils';
import { OS_STATUS_LABELS } from '../../../lib/constants';
import type { AdminDashboard, DashboardOrder, SeamstressDashboard } from '../../../types';

const STATUS_CHART_COLORS: Record<string, string> = {
  RASCUNHO: '#94a3b8',
  AGUARDANDO_ACEITE: '#f59e0b',
  ACEITA: '#3b82f6',
  RECUSADA: '#ef4444',
  EM_PRODUCAO: '#6366f1',
  PARCIALMENTE_ENTREGUE: '#a855f7',
  CONFERENCIA: '#f97316',
  FINALIZADA: '#22c55e',
  CANCELADA: '#cbd5e1',
};

function UpcomingList({ orders, showSeamstress }: { orders: DashboardOrder[]; showSeamstress?: boolean }) {
  if (orders.length === 0) {
    return <p className="py-10 text-center text-sm text-slate-400">Nenhuma OS em aberto 🎉</p>;
  }
  return (
    <ul className="divide-y divide-slate-100">
      {orders.map((o) => (
        <li key={o.id}>
          <Link to={`/ordens-servico/ordens/${o.id}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-slate-50">
            <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', o.isDelayed ? 'bg-red-50 text-red-600' : 'bg-brand-50 text-brand-600')}>
              {o.isDelayed ? <AlertTriangle className="h-4 w-4" /> : <CalendarClock className="h-4 w-4" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">{formatOrderNumber(o.orderNumber)}</span>
                <StatusBadge status={o.status} />
              </div>
              <p className="truncate text-xs text-slate-500">
                {showSeamstress && o.thirdPartyName ? `${o.thirdPartyName} · ` : ''}{o.totalPieces} peças · {formatCurrency(o.totalAmount)}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-xs font-medium text-slate-700">{formatDate(o.dueDate)}</p>
              <p className={cn('text-[11px]', o.isDelayed ? 'font-semibold text-red-600' : 'text-slate-400')}>{dueLabel(o.dueDate)}</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function DashboardPage() {
  const { isAdmin, user } = useAuth();
  const [data, setData] = useState<AdminDashboard | SeamstressDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/reports/dashboard')
      .then((res) => setData(res.data))
      .catch((err) => setError(getErrorMessage(err, 'Não foi possível carregar o painel')))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label="Carregando painel..." />;
  if (error) return <Alert>{error}</Alert>;
  if (!data) return null;

  if (data.role === 'COSTUREIRA') {
    const { cards } = data;
    if (data.notLinked) {
      return (
        <div className="page-container">
          <PageHeader title="Meu Painel" />
          <EmptyState
            icon={Unlink}
            title="Seu usuário ainda não está vinculado a uma costureira"
            description="Peça ao administrador para vincular seu acesso ao seu cadastro de costureira."
          />
        </div>
      );
    }
    const productionPct = percent(cards.totalProduced, cards.totalPieces);
    const deliveryPct = percent(cards.totalDelivered, cards.totalPieces);
    return (
      <div className="page-container">
        <PageHeader title="Meu Painel" subtitle="Acompanhe suas ordens de serviço, produção e recebimentos" />

        {cards.awaitingAcceptance > 0 && (
          <Link to="/ordens-servico/ordens" className="mb-6 flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900 transition hover:bg-amber-100">
            <Clock className="h-5 w-5 shrink-0" />
            <p className="flex-1 text-sm">
              Você tem <strong>{cards.awaitingAcceptance} OS aguardando seu aceite</strong>.
            </p>
            <ArrowRight className="h-4 w-4" />
          </Link>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard title="Aguardando aceite" value={cards.awaitingAcceptance} icon={Clock} color="amber" to="/ordens-servico/ordens" />
          <KpiCard title="Em produção" value={cards.inProduction + cards.accepted} icon={Factory} color="indigo" to="/ordens-servico/ordens" />
          <KpiCard title="Atrasadas" value={cards.delayed} icon={AlertTriangle} color="red" highlight={cards.delayed > 0} to="/ordens-servico/ordens" />
          <KpiCard title="Finalizadas" value={cards.completed} icon={CheckCircle} color="green" />
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <div className="card min-w-0 lg:col-span-2">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-semibold text-slate-900">Próximos prazos</h3>
              <Link to="/ordens-servico/ordens" className="btn-ghost btn-sm">Ver todas <ArrowRight className="h-3.5 w-3.5" /></Link>
            </div>
            <UpcomingList orders={data.recentOrders || []} />
          </div>

          <div className="space-y-4">
            <div className="card">
              <h3 className="mb-4 font-semibold text-slate-900">Minha produção</h3>
              <div className="space-y-4 text-sm">
                <div>
                  <div className="mb-1.5 flex justify-between"><span className="text-slate-500">Produzidas</span><span className="font-semibold">{cards.totalProduced} / {cards.totalPieces}</span></div>
                  <ProgressBar value={productionPct} color="bg-indigo-500" />
                </div>
                <div>
                  <div className="mb-1.5 flex justify-between"><span className="text-slate-500">Entregues</span><span className="font-semibold">{cards.totalDelivered} / {cards.totalPieces}</span></div>
                  <ProgressBar value={deliveryPct} color="bg-purple-500" />
                </div>
              </div>
            </div>
            <div className="card bg-gradient-to-br from-brand-600 to-brand-800 text-white">
              <div className="flex items-center gap-2 text-brand-100"><Wallet className="h-4 w-4" /><span className="text-xs font-semibold uppercase tracking-wide">A receber</span></div>
              <p className="mt-2 text-3xl font-bold">{formatCurrency(cards.totalToReceive)}</p>
              <p className="mt-1 text-sm text-brand-200">Já recebido: {formatCurrency(cards.totalReceived)}</p>
              <Link to="/ordens-servico/pagamentos" className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-accent-yellow hover:underline">
                Ver pagamentos <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const { kpis, charts } = data;
  const statusChart = charts.ordersByStatus
    .map((s) => ({ key: s.status, name: OS_STATUS_LABELS[s.status] || s.status, value: s.count }))
    .sort((a, b) => b.value - a.value);
  const paidPct = percent(kpis.totalPaid, kpis.totalToPay);

  return (
    <div className="page-container">
      <PageHeader
        title="Dashboard"
        subtitle={`Visão geral da operação${user?.company.tradeName ? ` · ${user.company.tradeName}` : ''}`}
        action={isAdmin ? <Link to="/ordens-servico/ordens/nova" className="btn-primary"><Plus className="h-4 w-4" /> Nova OS</Link> : undefined}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard title="OS abertas" value={kpis.openOrders} subtitle={`${kpis.awaitingAcceptance} aguardando aceite`} icon={ClipboardList} color="blue" to="/ordens-servico/ordens" />
        <KpiCard title="Em produção" value={kpis.inProductionOrders} subtitle={`${kpis.piecesInProduction} peças pendentes`} icon={Factory} color="indigo" to="/ordens-servico/ordens" />
        <KpiCard title="Atrasadas" value={kpis.delayedOrders} subtitle="Prazo vencido" icon={AlertTriangle} color="red" highlight={kpis.delayedOrders > 0} to="/ordens-servico/ordens" />
        <KpiCard title="Pendente pagamento" value={formatCurrency(kpis.totalPending)} subtitle={`${formatCurrency(kpis.totalPaid)} já pago`} icon={DollarSign} color="amber" to="/ordens-servico/pagamentos" />
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard title="Costureiras ativas" value={kpis.activeSeamstresses} icon={Users} color="green" to="/ordens-servico/costureiras" />
        <KpiCard title="Em conferência" value={kpis.deliveredOrders} subtitle="Entregas a conferir/parciais" icon={Package} color="purple" />
        <KpiCard title="Finalizadas" value={kpis.finishedOrders} icon={CheckCircle} color="green" />
        <KpiCard title="Peças entregues" value={kpis.piecesDelivered.toLocaleString('pt-BR')} subtitle={`de ${kpis.totalPiecesGlobal.toLocaleString('pt-BR')} contratadas`} icon={TrendingUp} color="slate" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="card min-w-0 lg:col-span-2">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">Próximos prazos</h3>
            <Link to="/ordens-servico/ordens" className="btn-ghost btn-sm">Ver todas <ArrowRight className="h-3.5 w-3.5" /></Link>
          </div>
          <UpcomingList orders={data.upcomingOrders || []} showSeamstress />
        </div>

        <div className="card">
          <h3 className="font-semibold text-slate-900">Financeiro</h3>
          <p className="mt-1 text-xs text-slate-400">Total calculado sobre peças aprovadas</p>
          <p className="mt-4 text-3xl font-bold text-slate-900">{formatCurrency(kpis.totalToPay)}</p>
          <div className="mt-4">
            <div className="mb-1.5 flex justify-between text-xs"><span className="text-slate-500">Pago</span><span className="font-semibold">{paidPct}%</span></div>
            <ProgressBar value={paidPct} color="bg-green-500" />
          </div>
          <dl className="mt-5 space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-slate-500">Pago</dt><dd className="font-semibold text-green-600">{formatCurrency(kpis.totalPaid)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Pendente</dt><dd className="font-semibold text-amber-600">{formatCurrency(kpis.totalPending)}</dd></div>
          </dl>
          <Link to="/ordens-servico/pagamentos" className="btn-secondary mt-5 w-full">Gerenciar pagamentos</Link>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h3 className="mb-4 font-semibold text-slate-900">Produção por costureira</h3>
          {charts.seamstressProduction.some((s) => s.pieces > 0) ? (
            <div className="h-[260px] sm:h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.seamstressProduction} margin={{ left: -16, right: 8, top: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eef2f8" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} interval={0} angle={-15} textAnchor="end" height={50} tickFormatter={(v: string) => (v.length > 14 ? `${v.slice(0, 13)}…` : v)} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                  <Tooltip cursor={{ fill: '#eef2f8' }} contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0' }} />
                  <Bar dataKey="pieces" fill="#3a5289" radius={[6, 6, 0, 0]} name="Peças produzidas" maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-16 text-center text-sm text-slate-400">Nenhum apontamento de produção ainda</p>
          )}
        </div>

        <div className="card">
          <h3 className="mb-4 font-semibold text-slate-900">OS por status</h3>
          {statusChart.length > 0 ? (
            <div className="h-[260px] sm:h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={statusChart} dataKey="value" nameKey="name" cx="50%" cy="45%" innerRadius={55} outerRadius={90} paddingAngle={2}>
                    {statusChart.map((s) => (
                      <Cell key={s.key} fill={STATUS_CHART_COLORS[s.key] || '#64748b'} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0' }} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-16 text-center text-sm text-slate-400">Nenhuma ordem cadastrada</p>
          )}
        </div>
      </div>
    </div>
  );
}
