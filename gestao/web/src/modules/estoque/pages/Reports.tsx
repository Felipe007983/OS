import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Printer, FileBarChart } from 'lucide-react';
import { fmtDate, fmtDateTime, fmtMoney, qs, type Category, type Location, type ReportData, type SupplierRow } from '../api';
import { Async, Empty, PageHead } from '../ui';
import { useFetch } from '../hooks';
import { useSession } from '../session';

type Key = 'stock' | 'movements' | 'production' | 'consumption' | 'losses' | 'suppliers';
const REPORTS: { key: Key; label: string; text: string; perm: string; period: boolean }[] = [
    { key: 'stock', label: 'Posição de estoque', text: 'Saldo, reservado, disponível e valor de cada produto', perm: 'stock.view', period: false },
    { key: 'movements', label: 'Movimentações', text: 'Tudo que entrou e saiu no período, com quem lançou', perm: 'stock.view', period: true },
    { key: 'consumption', label: 'Consumo de material', text: 'Quanto de cada material foi consumido na produção', perm: 'stock.view', period: true },
    { key: 'losses', label: 'Perdas', text: 'Perdas e ajustes negativos, com motivo e custo', perm: 'stock.view', period: true },
    { key: 'production', label: 'Produção', text: 'Ordens de produção: previsto, entregue e prazo', perm: 'production.view', period: true },
    { key: 'suppliers', label: 'Compras por fornecedor', text: 'Entradas por fornecedor: itens, quantidade e valor', perm: 'suppliers.view', period: true },
];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const cell = (v: string | number | null | undefined, type: string) => {
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v === 'number') return type === 'money' ? fmtMoney(v) : v.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
    if (type === 'date') return fmtDate(v);
    if (type === 'datetime') return fmtDateTime(v);
    return v;
};

export const ReportsPage = () => {
    const { can } = useSession();
    const [params, setParams] = useSearchParams();
    const available = REPORTS.filter(r => can(r.perm));
    const current = available.find(r => r.key === params.get('r')) ?? available[0];
    const [from, setFrom] = useState(() => params.get('from') ?? iso(new Date(Date.now() - 30 * 86400e3)));
    const [to, setTo] = useState(() => params.get('to') ?? iso(new Date()));
    const [categoryId, setCategoryId] = useState('');
    const [locationId, setLocationId] = useState('');
    const [kind, setKind] = useState('');
    const [type, setType] = useState('');
    const [status, setStatus] = useState('');
    const [supplierId, setSupplierId] = useState(params.get('supplierId') ?? '');
    const [onlyWithStock, setOnlyWithStock] = useState(true);
    const cats = useFetch<Category[]>(current?.key === 'stock' && can('products.view') ? '/api/catalog/categories' : null);
    const locs = useFetch<Location[]>(current && current.key !== 'production' && current.key !== 'suppliers' && can('stock.view') ? '/api/catalog/locations' : null);
    const types = useFetch<{ value: string; label: string }[]>(current?.key === 'movements' ? '/api/stock/movement-types' : null);
    const sups = useFetch<SupplierRow[]>(current && (current.key === 'movements' || current.key === 'suppliers') && can('suppliers.view') ? '/api/suppliers?active=all' : null);

    const filters: Record<string, string | undefined> = !current ? {} : current.key === 'stock'
        ? { categoryId, kind, locationId, onlyWithStock: String(onlyWithStock) }
        : { from, to, ...(current.key === 'movements' ? { type, locationId, supplierId } : {}), ...(current.key === 'production' ? { status } : {}), ...(current.key === 'suppliers' ? { supplierId } : {}), ...(current.key === 'losses' || current.key === 'consumption' ? { locationId } : {}) };
    const url = current ? `/api/reports/${current.key}${qs(filters)}` : null;
    const q = useFetch<ReportData>(url);
    if (!current || !url) return <><PageHead title="Relatórios" /><Empty title="Sem relatórios disponíveis" text="Seu perfil não tem acesso a nenhum relatório." /></>;
    const choose = (k: Key) => { const p = new URLSearchParams(); p.set('r', k); setParams(p, { replace: true }); };

    return (
        <>
            <PageHead title="Relatórios" subtitle="Veja na tela, imprima ou exporte para o Excel"
                actions={<>
                    <button className="abtn" onClick={() => window.print()} disabled={!q.data?.rows.length}><Printer size={15} /> Imprimir</button>
                    <a className={`abtn primary${q.data?.rows.length ? '' : ' disabled'}`} href={`${url}${url.includes('?') ? '&' : '?'}format=csv`} download aria-disabled={!q.data?.rows.length}><Download size={15} /> Exportar CSV</a>
                </>} />
            <div className="report-picker no-print" role="tablist" aria-label="Relatório">
                {available.map(r => (
                    <button key={r.key} role="tab" aria-selected={r.key === current.key} className={r.key === current.key ? 'on' : ''} onClick={() => choose(r.key)}>
                        <b>{r.label}</b><span>{r.text}</span>
                    </button>
                ))}
            </div>
            <div className="card">
                <div className="filters no-print">
                    {current.period && <>
                        <label className="inline-field">De <input type="date" className="ainput" value={from} max={to} onChange={e => setFrom(e.target.value)} /></label>
                        <label className="inline-field">Até <input type="date" className="ainput" value={to} min={from} onChange={e => setTo(e.target.value)} /></label>
                    </>}
                    {current.key === 'stock' && <>
                        {cats.data && <select className="aselect" value={categoryId} onChange={e => setCategoryId(e.target.value)} aria-label="Categoria"><option value="">Todas as categorias</option>{cats.data.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select>}
                        <select className="aselect" value={kind} onChange={e => setKind(e.target.value)} aria-label="Tipo de produto"><option value="">Todos os tipos</option><option value="ACABADO">Produto acabado</option><option value="MATERIA_PRIMA">Matéria-prima</option><option value="INSUMO">Insumo</option><option value="REVENDA">Revenda</option></select>
                        <label className="check"><input type="checkbox" checked={onlyWithStock} onChange={e => setOnlyWithStock(e.target.checked)} /> Só com saldo</label>
                    </>}
                    {current.key === 'movements' && types.data && <select className="aselect" value={type} onChange={e => setType(e.target.value)} aria-label="Tipo de movimentação"><option value="">Todos os tipos</option>{types.data.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</select>}
                    {['stock', 'movements', 'consumption', 'losses'].includes(current.key) && locs.data && <select className="aselect" value={locationId} onChange={e => setLocationId(e.target.value)} aria-label="Local"><option value="">Todos os locais</option>{locs.data.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select>}
                    {(current.key === 'movements' || current.key === 'suppliers') && sups.data && <select className="aselect" value={supplierId} onChange={e => setSupplierId(e.target.value)} aria-label="Fornecedor"><option value="">Todos os fornecedores</option>{sups.data.map(s => <option key={s.id} value={s.id}>{s.tradeName || s.legalName}</option>)}</select>}
                    {current.key === 'production' && <select className="aselect" value={status} onChange={e => setStatus(e.target.value)} aria-label="Situação"><option value="">Todas as situações</option><option value="PLANEJADA">Aguardando início</option><option value="EM_PRODUCAO">Em produção</option><option value="CONCLUIDA">Concluída</option><option value="CANCELADA">Cancelada</option></select>}
                </div>
                <Async q={q} empty={d => d.rows.length === 0 && <Empty icon={<FileBarChart size={22} />} title="Nada no período" text="Nenhum registro com esses filtros." />}>{d => (
                    <>
                        <div className="report-head"><h2>{d.title}</h2><span>{d.count} {d.count === 1 ? 'linha' : 'linhas'}{current.period && ` · ${fmtDate(from + 'T12:00')} a ${fmtDate(to + 'T12:00')}`}</span></div>
                        <div className="tbl-wrap"><table className="tbl report">
                            <thead><tr>{d.columns.map(c => <th key={c.key} className={c.type === 'number' || c.type === 'money' ? 'num' : ''}>{c.label}</th>)}</tr></thead>
                            <tbody>{d.rows.map((r, i) => <tr key={i}>{d.columns.map(c => <td key={c.key} className={c.type === 'number' || c.type === 'money' ? 'num' : c.type === 'datetime' || c.type === 'date' ? 'nowrap' : ''}>{cell(r[c.key], c.type)}</td>)}</tr>)}</tbody>
                            {d.totals && <tfoot><tr>{d.columns.map(c => <td key={c.key} className={c.type === 'number' || c.type === 'money' ? 'num' : ''}>{cell(d.totals![c.key], c.type) === '—' ? '' : cell(d.totals![c.key], c.type)}</td>)}</tr></tfoot>}
                        </table></div>
                    </>
                )}</Async>
            </div>
        </>
    );
};
