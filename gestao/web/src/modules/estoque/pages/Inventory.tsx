import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ClipboardCheck, Plus } from 'lucide-react';
import { api, fmtDateTime, fmtQty, type CountDetail, type CountSummary, type Location } from '../api';
import { Async, Confirm, Empty, Field, Modal, PageHead, SearchInput } from '../ui';
import { useFetch } from '../hooks';
import { useSession } from '../session';

const STATUS: Record<CountSummary['status'], { label: string; pill: string }> = {
    ABERTO: { label: 'Em contagem', pill: 'warn' }, FECHADO: { label: 'Fechado', pill: 'ok' }, CANCELADO: { label: 'Cancelado', pill: '' },
};

export const InventoryPage = () => {
    const { can, run } = useSession();
    const nav = useNavigate();
    const q = useFetch<CountSummary[]>('/api/inventory');
    const locs = useFetch<Location[]>('/api/catalog/locations');
    const [open, setOpen] = useState(false);
    const [locationId, setLocationId] = useState<number | null>(null);
    const [notes, setNotes] = useState('');
    const [busy, setBusy] = useState(false);

    const start = async (e: FormEvent) => {
        e.preventDefault();
        setBusy(true);
        const r = await run(() => api.post<CountDetail>('/api/inventory', { locationId: locationId ?? locs.data?.find(l => l.active)?.id, notes }), 'Inventário aberto');
        setBusy(false);
        if (r) nav(`/estoque/inventario/${r.id}`);
    };

    return (
        <>
            <PageHead title="Inventário" subtitle="Contagem física por local. Ao fechar, as diferenças viram ajustes registrados."
                actions={can('stock.adjust') && <button className="abtn primary" onClick={() => setOpen(true)}><Plus size={16} /> Novo inventário</button>} />
            <div className="card">
                <Async q={q} empty={d => d.length === 0 && <Empty icon={<ClipboardCheck size={22} />} title="Nenhum inventário ainda" text="Faça o primeiro inventário para registrar o saldo real de cada local." />}>{list => (
                    <div className="tbl-wrap"><table className="tbl">
                        <thead><tr><th>#</th><th>Local</th><th>Situação</th><th className="num">Itens</th><th>Aberto em</th><th>Fechado em</th><th>Observação</th></tr></thead>
                        <tbody>{list.map(c => (
                            <tr key={c.id}>
                                <td><Link to={`/estoque/inventario/${c.id}`} className="name">#{c.id}</Link></td>
                                <td>{c.location.name}</td>
                                <td><span className={`pill ${STATUS[c.status].pill}`}>{STATUS[c.status].label}</span></td>
                                <td className="num">{c.items}</td>
                                <td className="nowrap">{fmtDateTime(c.createdAt)}</td>
                                <td className="nowrap">{c.closedAt ? fmtDateTime(c.closedAt) : '—'}</td>
                                <td>{c.notes || '—'}</td>
                            </tr>
                        ))}</tbody>
                    </table></div>
                )}</Async>
            </div>
            {open && (
                <Modal title="Novo inventário" subtitle="Lista todos os produtos com saldo no local e os que têm esse local como padrão" onClose={() => setOpen(false)}
                    footer={<><button className="abtn" onClick={() => setOpen(false)}>Cancelar</button><button className="abtn primary" form="inv-form" disabled={busy}>{busy ? 'Abrindo...' : 'Abrir contagem'}</button></>}>
                    <form id="inv-form" onSubmit={start}>
                        <Field label="Local" htmlFor="iloc"><select id="iloc" className="aselect" value={locationId ?? ''} onChange={e => setLocationId(Number(e.target.value))}>{locs.data?.filter(l => l.active).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
                        <Field label="Observação" hint="opcional" htmlFor="inotes"><input id="inotes" className="ainput" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Ex.: Inventário de fechamento de novembro" /></Field>
                        <p className="note">Durante a contagem, evite movimentar os produtos deste local. Ao fechar, o saldo de cada produto contado passa a ser a quantidade contada.</p>
                    </form>
                </Modal>
            )}
        </>
    );
};

export const InventoryDetail = () => {
    const { id } = useParams();
    const q = useFetch<CountDetail>(`/api/inventory/${id}`);
    return (
        <>
            <Link to="/estoque/inventario" className="back"><ArrowLeft size={15} /> Inventários</Link>
            <Async q={q}>{c => <CountSheet key={`${c.id}-${c.status}`} count={c} onChange={q.setData} />}</Async>
        </>
    );
};

const CountSheet = ({ count, onChange }: { count: CountDetail; onChange: (c: CountDetail) => void }) => {
    const { can, run } = useSession();
    const editable = count.status === 'ABERTO' && can('stock.adjust');
    const [values, setValues] = useState<Record<number, string>>(() => Object.fromEntries(count.items.map(i => [i.product.id, i.counted === null ? '' : String(i.counted)])));
    const [filter, setFilter] = useState('');
    const [onlyPending, setOnlyPending] = useState(false);
    const [confirm, setConfirm] = useState<'close' | 'cancel' | null>(null);
    const [busy, setBusy] = useState(false);

    const dirty = count.items.some(i => (values[i.product.id] ?? '') !== (i.counted === null ? '' : String(i.counted)));
    const pending = count.items.filter(i => (values[i.product.id] ?? '') === '').length;
    const rows = count.items.filter(i => (!filter || `${i.product.name} ${i.product.sku}`.toLowerCase().includes(filter.toLowerCase())) && (!onlyPending || (values[i.product.id] ?? '') === ''));

    const save = async () => {
        setBusy(true);
        const items = count.items.map(i => ({ productId: i.product.id, counted: values[i.product.id] === '' ? null : Number(values[i.product.id].replace(',', '.')) }));
        const r = await run(() => api.put<CountDetail>(`/api/inventory/${count.id}/items`, { items }), 'Contagem salva');
        setBusy(false);
        if (r) onChange(r);
        return r;
    };
    const close = async () => {
        setBusy(true);
        if (dirty && !(await save())) { setBusy(false); return; }
        const r = await run(() => api.post<CountDetail>(`/api/inventory/${count.id}/close`, { applyUncounted: true }), 'Inventário fechado e saldos ajustados');
        setBusy(false); setConfirm(null);
        if (r) onChange(r);
    };
    const cancel = async () => {
        const r = await run(() => api.post<CountDetail>(`/api/inventory/${count.id}/cancel`), 'Inventário cancelado');
        setConfirm(null);
        if (r) onChange(r);
    };

    const diffOf = (i: CountDetail['items'][number]) => {
        const v = values[i.product.id];
        if (v === '' || v === undefined) return null;
        return Number(v.replace(',', '.')) - i.expected;
    };
    const divergent = count.items.filter(i => { const d = diffOf(i); return d !== null && d !== 0; }).length;

    return (
        <>
            <PageHead
                title={`Inventário #${count.id} · ${count.location.name}`}
                subtitle={<><span className={`pill ${STATUS[count.status].pill}`}>{STATUS[count.status].label}</span> · aberto por {count.createdBy ?? '—'} em {fmtDateTime(count.createdAt)}{count.closedAt && ` · encerrado por ${count.closedBy ?? '—'} em ${fmtDateTime(count.closedAt)}`}</>}
                actions={editable && <>
                    <button className="abtn" onClick={() => setConfirm('cancel')}>Cancelar inventário</button>
                    <button className="abtn" onClick={save} disabled={!dirty || busy}>Salvar contagem</button>
                    <button className="abtn primary" onClick={() => setConfirm('close')} disabled={busy}>Fechar e ajustar saldos</button>
                </>}
            />
            <div className="kpis three">
                <div className="card kpi"><small>Itens</small><b>{count.items.length}</b></div>
                <div className={`card kpi${pending ? ' warn' : ''}`}><small>Sem contagem</small><b>{pending}</b></div>
                <div className={`card kpi${divergent ? ' bad' : ''}`}><small>Com diferença</small><b>{divergent}</b></div>
            </div>
            <div className="card">
                <div className="filters">
                    <SearchInput value={filter} onChange={setFilter} placeholder="Filtrar produto" />
                    <label className="check"><input type="checkbox" checked={onlyPending} onChange={e => setOnlyPending(e.target.checked)} /> Só os não contados</label>
                </div>
                <div className="tbl-wrap"><table className="tbl">
                    <thead><tr><th>Produto</th><th className="num">No sistema</th><th className="num" style={{ width: 160 }}>Contado</th><th className="num">Diferença</th></tr></thead>
                    <tbody>{rows.map(i => {
                        const d = diffOf(i);
                        return (
                            <tr key={i.product.id}>
                                <td><b>{i.product.name}</b><small>{i.product.sku}</small></td>
                                <td className="num">{fmtQty(i.expected)} <span className="unit">{i.product.unitCode}</span></td>
                                <td className="num">{editable
                                    ? <input className="ainput num-in" inputMode="decimal" value={values[i.product.id] ?? ''} onChange={e => setValues(v => ({ ...v, [i.product.id]: e.target.value }))} aria-label={`Quantidade contada de ${i.product.name}`} />
                                    : fmtQty(i.counted)}</td>
                                <td className={`num ${d ? (d > 0 ? 'pos' : 'neg') : ''}`}>{d === null ? '—' : `${d > 0 ? '+' : ''}${fmtQty(d)}`}</td>
                            </tr>
                        );
                    })}</tbody>
                </table></div>
            </div>
            {confirm === 'close' && (
                <Confirm title="Fechar inventário?" confirmLabel="Fechar e ajustar" busy={busy} onConfirm={close} onClose={() => setConfirm(null)}
                    text={<>Os saldos de <b>{count.items.length - pending}</b> produto(s) contado(s) passam a ser as quantidades informadas{divergent ? <>, gerando <b>{divergent}</b> ajuste(s)</> : ''}.{pending > 0 && <> Os <b>{pending}</b> não contados ficam como estão.</>} Depois de fechado, o inventário não pode ser alterado.</>} />
            )}
            {confirm === 'cancel' && <Confirm title="Cancelar inventário?" danger confirmLabel="Cancelar inventário" onConfirm={cancel} onClose={() => setConfirm(null)} text="Nenhum saldo será alterado. A contagem feita até aqui fica registrada como cancelada." />}
        </>
    );
};
