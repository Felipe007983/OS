import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Factory, Plus, RefreshCw, XCircle } from 'lucide-react';
import { api, fmtDate, fmtDateTime, fmtMoney, fmtQty, MODE_LABEL, OP_STATUS, qs, type ConsumptionMode, type IntegrationStatus, type Location, type OpSummary, type Product, type ProductionStatus } from '../api';
import { Async, Empty, Field, Modal, PageHead, ProductPicker, SearchInput } from '../ui';
import { useDebounced, useFetch } from '../hooks';
import { useSession } from '../session';

export const ProductionPage = () => {
    const { can } = useSession();
    const [status, setStatus] = useState<ProductionStatus | ''>('');
    const [search, setSearch] = useState('');
    const term = useDebounced(search);
    const q = useFetch<{ counts: Partial<Record<ProductionStatus, number>>; items: OpSummary[] }>(`/api/production/orders${qs({ status, search: term })}`);
    const [creating, setCreating] = useState(false);
    const nav = useNavigate();
    const c = q.data?.counts ?? {};

    return (
        <>
            <PageHead title="Ordens de produção" subtitle="Planejamento, materiais e acompanhamento da costura"
                actions={can('production.manage') && <button className="abtn primary" onClick={() => setCreating(true)}><Plus size={16} /> Nova ordem</button>} />
            <IntegrationCard />
            <div className="kpis four">
                {(['PLANEJADA', 'EM_PRODUCAO', 'CONCLUIDA', 'CANCELADA'] as ProductionStatus[]).map(s => (
                    <button key={s} className={`card kpi as-btn${status === s ? ' selected' : ''}`} onClick={() => setStatus(status === s ? '' : s)}>
                        <small>{OP_STATUS[s].label}</small><b>{c[s] ?? 0}</b>
                    </button>
                ))}
            </div>
            <div className="card">
                <div className="filters">
                    <SearchInput value={search} onChange={setSearch} placeholder="Produto, costureira, nº da OP ou da OS" />
                    {status && <button className="chip-filter" onClick={() => setStatus('')}>{OP_STATUS[status].label} ✕</button>}
                </div>
                <Async q={q} empty={d => d.items.length === 0 && <Empty icon={<Factory size={22} />} title="Nenhuma ordem de produção" text={status || term ? 'Nada encontrado com esses filtros.' : 'Cadastre a ficha técnica do produto (aba "Ficha técnica" no cadastro) e crie a primeira ordem.'} />}>{d => (
                    <div className="tbl-wrap"><table className="tbl">
                        <thead><tr><th>Ordem</th><th>Produto</th><th className="num">Planejado</th><th style={{ minWidth: 150 }}>Aprovado</th><th>Situação</th><th>Sistema de produção</th><th>Prazo</th></tr></thead>
                        <tbody>{d.items.map(o => (
                            <tr key={o.id} className="clickable" onClick={() => nav(`/estoque/producao/${o.id}`)}>
                                <td><Link to={`/estoque/producao/${o.id}`} className="name" onClick={e => e.stopPropagation()}>{o.code}</Link><small>{fmtDate(o.createdAt)}</small></td>
                                <td><b>{o.product.name}</b><small>{o.product.sku}</small></td>
                                <td className="num">{fmtQty(o.quantityPlanned)} <span className="unit">{o.product.unitCode}</span></td>
                                <td><Progress value={o.progress.approved} max={o.quantityPlanned} /></td>
                                <td>
                                    <span className={`pill ${OP_STATUS[o.status].pill}`}>{OP_STATUS[o.status].label}</span>
                                    {o.materialShortage && <span className="pill bad" style={{ marginLeft: 4 }}>falta material</span>}
                                </td>
                                <td>{o.external ? <><b>OS {String(o.external.number).padStart(6, '0')}</b><small>{o.external.statusLabel}{o.responsible && ` · ${o.responsible}`}</small></> : o.status === 'PLANEJADA' ? '—' : <small>acompanhamento manual</small>}</td>
                                <td className="nowrap">{o.dueDate ? fmtDate(o.dueDate) : '—'}</td>
                            </tr>
                        ))}</tbody>
                    </table></div>
                )}</Async>
            </div>
            {creating && <NewOrderModal onClose={() => setCreating(false)} onDone={id => nav(`/estoque/producao/${id}`)} />}
        </>
    );
};

export const Progress = ({ value, max }: { value: number; max: number }) => {
    const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
    return <div className="progress" title={`${fmtQty(value)} de ${fmtQty(max)}`}><div className="progress-bar"><span style={{ width: `${pct}%` }} /></div><small>{fmtQty(value)} / {fmtQty(max)}</small></div>;
};

const IntegrationCard = () => {
    const { run } = useSession();
    const q = useFetch<IntegrationStatus>('/api/production/integration');
    const [busy, setBusy] = useState(false);
    if (!q.data) return null;
    const s = q.data;
    const sync = async () => { setBusy(true); await run(() => api.post('/api/production/integration/sync'), 'Sincronização concluída'); setBusy(false); q.reload(); };
    if (!s.configured) return (
        <div className="integration off"><XCircle size={18} /><div><b>Sistema de produção não conectado</b><span>As ordens funcionam com lançamentos manuais. Para acompanhar a costura automaticamente, configure OFICIO_API_URL e OFICIO_API_KEY na API.</span></div></div>
    );
    return (
        <div className={`integration ${s.connection.ok && !s.sync?.lastError ? 'on' : 'warn'}`}>
            {s.connection.ok && !s.sync?.lastError ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
            <div>
                <b>{s.connection.ok ? `Conectado ao sistema de produção (${s.connection.company})` : 'Sistema de produção sem resposta'}</b>
                <span>
                    {s.sync?.lastRunAt ? `Última sincronização ${fmtDateTime(s.sync.lastRunAt)}` : 'Ainda não sincronizado'}
                    {s.sync?.lastError && ` · erro: ${s.sync.lastError}`}
                    {` · avisos recebidos nas últimas 24 h: ${s.webhooksLast24h}`}
                    {!s.connection.ok && s.connection.error && ` · ${s.connection.error}`}
                </span>
            </div>
            <button className="abtn sm" onClick={sync} disabled={busy || !s.connection.ok}><RefreshCw size={14} className={busy ? 'spin' : ''} /> Sincronizar agora</button>
        </div>
    );
};

interface Preview { items: { material: { id: number; sku: string; name: string; unitCode: string }; perUnit: number; required: number; available: number; shortage: number }[]; estimatedUnitCost: number; laborCost: number; sufficient: boolean }

const NewOrderModal = ({ onClose, onDone }: { onClose: () => void; onDone: (id: number) => void }) => {
    const { run } = useSession();
    const locs = useFetch<Location[]>('/api/catalog/locations');
    const active = locs.data?.filter(l => l.active) ?? [];
    const [product, setProduct] = useState<Product | null>(null);
    const [qty, setQty] = useState('');
    const [matLoc, setMatLoc] = useState<number | null>(null);
    const [finLoc, setFinLoc] = useState<number | null>(null);
    const [mode, setMode] = useState<ConsumptionMode>('NO_ENVIO');
    const [due, setDue] = useState('');
    const [notes, setNotes] = useState('');
    const [busy, setBusy] = useState(false);
    const [preview, setPreview] = useState<{ key: string; data: Preview | null; error: string } | null>(null);
    const materialLocation = matLoc ?? active[0]?.id ?? null;
    const finishedLocation = finLoc ?? product?.defaultLocationId ?? active[0]?.id ?? null;
    const n = Number(qty.replace(',', '.'));
    const pkey = product && n > 0 && materialLocation ? `${product.id}:${n}:${materialLocation}` : null;
    const dk = useDebounced(pkey, 300);

    useEffect(() => {
        if (!dk || !product || !materialLocation) return;
        let alive = true;
        api.post<Preview>('/api/production/orders/preview', { productId: product.id, quantity: n, materialLocationId: materialLocation })
            .then(d => { if (alive) setPreview({ key: dk, data: d, error: '' }); })
            .catch(e => { if (alive) setPreview({ key: dk, data: null, error: e.message }); });
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dk]);
    const pv = preview && preview.key === pkey ? preview : null;

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setBusy(true);
        const r = await run(() => api.post<{ id: number }>('/api/production/orders', { productId: product!.id, quantity: qty, materialLocationId: materialLocation, finishedLocationId: finishedLocation, consumptionMode: mode, dueDate: due || null, notes }), 'Ordem de produção criada');
        setBusy(false);
        if (r) onDone(r.id);
    };

    return (
        <Modal title="Nova ordem de produção" subtitle="Os materiais são calculados pela ficha técnica e reservados na hora" onClose={onClose} wide
            footer={<><button className="abtn" onClick={onClose}>Cancelar</button><button className="abtn primary" form="op-form" disabled={busy || !product || !(n > 0) || !pv?.data}>{busy ? 'Criando...' : pv?.data && !pv.data.sufficient ? 'Criar com reserva parcial' : 'Criar e reservar materiais'}</button></>}>
            <form id="op-form" onSubmit={submit}>
                <Field label="Produto a fabricar"><ProductPicker value={product} onChange={setProduct} /></Field>
                <div className="arow">
                    <Field label={`Quantidade${product ? ` (${product.unitCode})` : ''}`} htmlFor="opq"><input id="opq" className="ainput" inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} /></Field>
                    <Field label="Retirar materiais de" htmlFor="opml"><select id="opml" className="aselect" value={materialLocation ?? ''} onChange={e => setMatLoc(Number(e.target.value))}>{active.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
                    <Field label="Guardar produto pronto em" htmlFor="opfl"><select id="opfl" className="aselect" value={finishedLocation ?? ''} onChange={e => setFinLoc(Number(e.target.value))}>{active.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
                    <Field label="Prazo" hint="opcional" htmlFor="opd"><input id="opd" type="date" className="ainput" value={due} onChange={e => setDue(e.target.value)} /></Field>
                </div>
                <Field label="Quando o material sai do estoque">
                    <div className="role-grid">
                        {(['NO_ENVIO', 'NA_ENTREGA'] as ConsumptionMode[]).map(m => (
                            <label key={m} className={`role-opt${mode === m ? ' on' : ''}`}>
                                <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />
                                <b>{MODE_LABEL[m]}</b>
                                <small>{m === 'NO_ENVIO' ? 'Todo o material é baixado quando a ordem vai para a costureira.' : 'O material fica reservado e é baixado proporcionalmente às peças aprovadas.'}</small>
                            </label>
                        ))}
                    </div>
                </Field>
                <Field label="Observações" htmlFor="opn"><input id="opn" className="ainput" value={notes} onChange={e => setNotes(e.target.value)} /></Field>

                {pv?.error && <div className="preview-bal bad">{pv.error}</div>}
                {pv?.data && (
                    <div className="card" style={{ marginTop: 4 }}>
                        <div className="card-head"><h2>Materiais necessários</h2><span className={`pill ${pv.data.sufficient ? 'ok' : 'bad'}`}>{pv.data.sufficient ? 'Estoque suficiente' : 'Falta material'}</span></div>
                        <div className="tbl-wrap"><table className="tbl">
                            <thead><tr><th>Material</th><th className="num">Por peça</th><th className="num">Necessário</th><th className="num">Disponível</th><th className="num">Falta</th></tr></thead>
                            <tbody>{pv.data.items.map(i => (
                                <tr key={i.material.id}>
                                    <td><b>{i.material.name}</b><small>{i.material.sku}</small></td>
                                    <td className="num">{fmtQty(i.perUnit)} {i.material.unitCode}</td>
                                    <td className="num"><b>{fmtQty(i.required)}</b></td>
                                    <td className="num">{fmtQty(i.available)}</td>
                                    <td className={`num ${i.shortage ? 'neg' : ''}`}>{i.shortage ? fmtQty(i.shortage) : '—'}</td>
                                </tr>
                            ))}</tbody>
                        </table></div>
                        <div className="card-pad muted-sm">Custo estimado por peça: <b>{fmtMoney(pv.data.estimatedUnitCost)}</b> (materiais + mão de obra de {fmtMoney(pv.data.laborCost)}){!pv.data.sufficient && ' · A ordem é criada com o que houver; complete a reserva depois de dar entrada no material.'}</div>
                    </div>
                )}
            </form>
        </Modal>
    );
};
