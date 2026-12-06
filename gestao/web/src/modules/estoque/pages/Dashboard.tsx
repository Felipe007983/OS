import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, BellRing, Factory, Plus } from 'lucide-react';
import { fmtDateTime, fmtMoney, fmtQty, type Alert } from '../api';
import { Async, Empty, PageHead } from '../ui';
import { useFetch } from '../hooks';
import { useSession } from '../session';

interface Summary {
    products: { total: number; available: number; low: number; out: number; excess: number };
    stockValue: number;
    alerts: Alert[]; alertCount: number; quotesNew: number; openCounts: number;
    daily: { day: string; in: number; out: number }[];
    topMoved: { productId: number; name: string; sku: string; moved: number }[];
    recent: { id: string; type: string; typeLabel: string; product: { name: string; sku: string; unitCode: string }; location: string; user: string; quantity: number; createdAt: string }[];
    periodDays: number;
    production: { planned: number; inProgress: number; completedInPeriod: number; daily: { day: string; qty: number }[]; topProduced: { productId: number; name: string; qty: number }[]; consumption: { productId: number; name: string; unitCode: string; qty: number; value: number }[] } | null;
}

const PERIODS = [7, 30, 90];

export const Dashboard = () => {
    const { can } = useSession();
    const [days, setDays] = useState(30);
    const q = useFetch<Summary>(`/api/dashboard/summary?days=${days}`);

    return (
        <>
            <PageHead
                title="Painel"
                subtitle="Situação do estoque e da operação"
                actions={<>
                    <div className="seg" role="group" aria-label="Período">
                        {PERIODS.map(d => <button key={d} className={d === days ? 'on' : ''} onClick={() => setDays(d)}>{d} dias</button>)}
                    </div>
                    {can('stock.move') && <Link to="/estoque/movimentacoes?nova=1" className="abtn primary"><Plus size={16} /> Movimentar estoque</Link>}
                </>}
            />
            <Async q={q}>{d => (
                <>
                    <div className="kpis">
                        <Kpi label="Produtos ativos" value={d.products.total.toLocaleString('pt-BR')} foot={`${d.products.available} com saldo`} to="/estoque/produtos" />
                        <Kpi label="Valor do estoque" value={fmtMoney(d.stockValue)} foot="pelo custo cadastrado" />
                        <Kpi label="Estoque baixo" value={String(d.products.low)} tone={d.products.low ? 'warn' : undefined} foot="no mínimo ou abaixo" to="/estoque/produtos?status=BAIXO" />
                        <Kpi label="Sem estoque" value={String(d.products.out)} tone={d.products.out ? 'bad' : undefined} foot="produtos zerados" to="/estoque/produtos?status=SEM_ESTOQUE" />
                        <Kpi label="Orçamentos novos" value={String(d.quotesNew)} tone={d.quotesNew ? 'info' : undefined} foot="enviados pelo site" to="/comercial/orcamentos" />
                    </div>

                    {d.production && can('production.view') && <ProductionBlock p={d.production} days={d.periodDays} />}

                    <div className="dash-grid">
                        <section className="card">
                            <div className="card-head"><h2>Entradas e saídas</h2><span className="muted-sm">últimos {d.periodDays} dias</span></div>
                            <div className="card-pad"><FlowChart data={d.daily} days={d.periodDays} /></div>
                        </section>

                        <section className="card">
                            <div className="card-head"><h2>Alertas</h2>{d.alertCount > 0 && <Link to="/estoque/alertas" className="abtn sm">Ver {d.alertCount}</Link>}</div>
                            {d.alerts.length === 0
                                ? <Empty icon={<BellRing size={22} />} title="Nenhum alerta" text="Defina o estoque mínimo dos produtos para receber avisos de reposição." />
                                : <ul className="alert-list">{d.alerts.slice(0, 6).map((a, i) => (
                                    <li key={i}><span className={`dot ${a.severity}`} /><div><Link to={`/estoque/produtos/${a.productId}`}>{a.name}</Link><small>{a.message}</small></div></li>
                                ))}</ul>}
                        </section>

                        <section className="card">
                            <div className="card-head"><h2>Mais movimentados</h2><span className="muted-sm">{d.periodDays} dias</span></div>
                            {d.topMoved.length === 0 ? <Empty title="Sem movimentações no período" /> : (
                                <ul className="rank">{d.topMoved.map(t => {
                                    const max = d.topMoved[0].moved || 1;
                                    return <li key={t.productId}><Link to={`/estoque/produtos/${t.productId}`}>{t.name}</Link><div className="bar"><span style={{ width: `${(t.moved / max) * 100}%` }} /></div><b>{fmtQty(t.moved)}</b></li>;
                                })}</ul>
                            )}
                        </section>

                        <section className="card">
                            <div className="card-head"><h2>Últimas movimentações</h2><Link to="/estoque/movimentacoes" className="abtn sm">Histórico</Link></div>
                            {d.recent.length === 0 ? <Empty title="Nenhuma movimentação ainda" text="Lance a primeira entrada ou faça um inventário para registrar o saldo atual." /> : (
                                <ul className="recent">{d.recent.map(m => (
                                    <li key={m.id}>
                                        <span className={`qty ${m.quantity > 0 ? 'in' : 'out'}`}>{m.quantity > 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{fmtQty(Math.abs(m.quantity))}</span>
                                        <div><b>{m.product.name}</b><small>{m.typeLabel} · {m.location} · {m.user} · {fmtDateTime(m.createdAt)}</small></div>
                                    </li>
                                ))}</ul>
                            )}
                        </section>
                    </div>
                </>
            )}</Async>
        </>
    );
};

const Kpi = ({ label, value, foot, tone, to }: { label: string; value: string; foot?: string; tone?: 'warn' | 'bad' | 'info'; to?: string }) => {
    const body = <><small>{label}</small><b>{value}</b>{foot && <span>{foot}</span>}</>;
    return to ? <Link to={to} className={`card kpi${tone ? ` ${tone}` : ''}`}>{body}</Link> : <div className={`card kpi${tone ? ` ${tone}` : ''}`}>{body}</div>;
};

/** Barras de entradas (verde) e saídas (cinza-azulado) por dia. */
const FlowChart = ({ data, days }: { data: Summary['daily']; days: number }) => {
    const [now] = useState(() => Date.now());
    const byDay = new Map(data.map(d => [d.day.slice(0, 10), d]));
    const series = Array.from({ length: days }, (_, i) => {
        const dt = new Date(now - (days - 1 - i) * 86400e3);
        const k = dt.toISOString().slice(0, 10);
        return { k, label: dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), in: byDay.get(k)?.in ?? 0, out: byDay.get(k)?.out ?? 0 };
    });
    const max = Math.max(1, ...series.map(s => Math.max(s.in, s.out)));
    const totalIn = series.reduce((a, s) => a + s.in, 0), totalOut = series.reduce((a, s) => a + s.out, 0);
    if (!totalIn && !totalOut) return <Empty title="Nenhuma movimentação no período" />;
    const W = 640, H = 180, bw = W / days;
    return (
        <div>
            <div className="legend"><span><i className="in" /> Entradas {fmtQty(totalIn)}</span><span><i className="out" /> Saídas {fmtQty(totalOut)}</span></div>
            <svg viewBox={`0 0 ${W} ${H + 18}`} className="flow" role="img" aria-label={`Entradas ${totalIn} e saídas ${totalOut} no período`}>
                {[0.25, 0.5, 0.75, 1].map(f => <line key={f} x1={0} x2={W} y1={H - H * f} y2={H - H * f} className="grid" />)}
                {series.map((s, i) => {
                    const hIn = (s.in / max) * (H - 4), hOut = (s.out / max) * (H - 4);
                    const x = i * bw, w = Math.max(1, bw / 2 - 1.5);
                    return (
                        <g key={s.k}>
                            <title>{`${s.label}: +${s.in} / -${s.out}`}</title>
                            <rect x={x + 1} y={H - hIn} width={w} height={hIn} className="in" rx={1.5} />
                            <rect x={x + 1 + w + 1} y={H - hOut} width={w} height={hOut} className="out" rx={1.5} />
                            {(i % Math.ceil(days / 8) === 0) && <text x={x + bw / 2} y={H + 14} textAnchor="middle">{s.label}</text>}
                        </g>
                    );
                })}
            </svg>
        </div>
    );
};

const ProductionBlock = ({ p, days }: { p: NonNullable<Summary['production']>; days: number }) => {
    const total = p.daily.reduce((a, d) => a + d.qty, 0);
    const max = Math.max(1, ...p.daily.map(d => d.qty));
    return (
        <section className="card prod-block">
            <div className="card-head"><h2><Factory size={16} style={{ verticalAlign: -2, marginRight: 6 }} />Produção</h2><Link to="/estoque/producao" className="abtn sm">Ordens de produção</Link></div>
            <div className="prod-grid">
                <div className="prod-kpis">
                    <Link to="/estoque/producao" className="mini"><small>Aguardando início</small><b>{p.planned}</b></Link>
                    <Link to="/estoque/producao" className="mini"><small>Em produção</small><b>{p.inProgress}</b></Link>
                    <div className="mini"><small>Concluídas ({days} dias)</small><b>{p.completedInPeriod}</b></div>
                    <div className="mini"><small>Peças aprovadas ({days} dias)</small><b>{fmtQty(total)}</b></div>
                </div>
                <div>
                    <h3 className="sub">Produção por dia</h3>
                    {p.daily.length === 0 ? <p className="muted-sm">Nenhuma peça aprovada no período.</p> : (
                        <div className="spark">{p.daily.map(d => <span key={d.day} title={`${new Date(d.day).toLocaleDateString('pt-BR')}: ${d.qty}`} style={{ height: `${(d.qty / max) * 100}%` }} />)}</div>
                    )}
                </div>
                <div>
                    <h3 className="sub">Mais fabricados</h3>
                    {p.topProduced.length === 0 ? <p className="muted-sm">—</p> : <ul className="mini-list">{p.topProduced.map(t => <li key={t.productId}><Link to={`/estoque/produtos/${t.productId}`}>{t.name}</Link><b>{fmtQty(t.qty)}</b></li>)}</ul>}
                </div>
                <div>
                    <h3 className="sub">Consumo de matéria-prima</h3>
                    {p.consumption.length === 0 ? <p className="muted-sm">—</p> : <ul className="mini-list">{p.consumption.map(c => <li key={c.productId}><Link to={`/estoque/produtos/${c.productId}`}>{c.name}</Link><b>{fmtQty(c.qty, c.unitCode)}</b><small>{fmtMoney(c.value)}</small></li>)}</ul>}
                </div>
            </div>
        </section>
    );
};
