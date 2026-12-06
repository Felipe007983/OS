import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowDownRight, ArrowLeftRight, ArrowUpRight, ClipboardEdit, History, Plus, Undo2 } from 'lucide-react';
import { api, fmtDateTime, fmtMoney, fmtQty, newKey, qs, type Location, type Movement, type MovementType, type Page, type Product, type SupplierRow } from '../api';
import { Async, Empty, Field, Modal, PageHead, Pager, ProductPicker, SearchInput } from '../ui';
import { useDebounced, useFetch } from '../hooks';
import { useSession } from '../session';

const TYPES: { value: MovementType; label: string; dir: 1 | -1; help: string }[] = [
    { value: 'ENTRADA', label: 'Entrada de mercadoria', dir: 1, help: 'Compra, recebimento de fornecedor' },
    { value: 'SAIDA', label: 'Saída de mercadoria', dir: -1, help: 'Venda, entrega a cliente' },
    { value: 'DEVOLUCAO', label: 'Devolução', dir: 1, help: 'Produto que voltou ao estoque' },
    { value: 'PERDA', label: 'Perda / desperdício', dir: -1, help: 'Avaria, defeito, vencimento, extravio' },
    { value: 'CONSUMO_PRODUCAO', label: 'Consumo na produção', dir: -1, help: 'Material enviado para produção (informe a OS)' },
    { value: 'PRODUCAO_ACABADO', label: 'Produto acabado', dir: 1, help: 'Peças prontas recebidas da produção (informe a OS)' },
];
const ALL_TYPES: { value: MovementType; label: string }[] = [
    ...TYPES.map(t => ({ value: t.value, label: t.label })),
    { value: 'AJUSTE_INVENTARIO', label: 'Ajuste de inventário' },
    { value: 'TRANSFERENCIA_SAIDA', label: 'Transferência (saída)' },
    { value: 'TRANSFERENCIA_ENTRADA', label: 'Transferência (entrada)' },
    { value: 'ESTORNO', label: 'Estorno' },
];
const REVERSIBLE: MovementType[] = ['ENTRADA', 'SAIDA', 'DEVOLUCAO', 'PERDA', 'CONSUMO_PRODUCAO', 'PRODUCAO_ACABADO'];

export const MovementsPage = () => {
    const { can } = useSession();
    const [params, setParams] = useSearchParams();
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState(() => params.get('busca') ?? '');
    const term = useDebounced(search);
    const filters = { productId: params.get('produto') ?? '', type: params.get('tipo') ?? '', locationId: params.get('local') ?? '', from: params.get('de') ?? '', to: params.get('ate') ?? '' };
    const set = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); n.delete('nova'); setParams(n, { replace: true }); setPage(1); };
    const [modal, setModal] = useState<'mov' | 'transfer' | 'adjust' | null>(params.get('nova') ? 'mov' : null);
    const [reversing, setReversing] = useState<Movement | null>(null);

    const locs = useFetch<Location[]>('/api/catalog/locations');
    const q = useFetch<Page<Movement>>(`/api/stock/movements${qs({ ...filters, search: term, page, pageSize: 50 })}`);
    const productName = useFetch<Product>(filters.productId ? `/api/products/${filters.productId}` : null);
    const done = () => { setModal(null); setReversing(null); q.reload(); };

    return (
        <>
            <PageHead
                title="Movimentações"
                subtitle="Todas as entradas e saídas, com saldo anterior e posterior"
                actions={can('stock.move') && <>
                    {can('stock.adjust') && <button className="abtn" onClick={() => setModal('adjust')}><ClipboardEdit size={15} /> Ajustar saldo</button>}
                    <button className="abtn" onClick={() => setModal('transfer')}><ArrowLeftRight size={15} /> Transferir</button>
                    <button className="abtn primary" onClick={() => setModal('mov')}><Plus size={16} /> Nova movimentação</button>
                </>}
            />
            <div className="card">
                <div className="filters">
                    <SearchInput value={search} onChange={v => { setSearch(v); setPage(1); }} placeholder="Produto, motivo ou documento" />
                    <select className="aselect" value={filters.type} onChange={e => set('tipo', e.target.value)} aria-label="Tipo"><option value="">Todos os tipos</option>{ALL_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
                    <select className="aselect" value={filters.locationId} onChange={e => set('local', e.target.value)} aria-label="Local"><option value="">Todos os locais</option>{locs.data?.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                    <input type="date" className="ainput" value={filters.from} onChange={e => set('de', e.target.value)} aria-label="De" />
                    <input type="date" className="ainput" value={filters.to} onChange={e => set('ate', e.target.value)} aria-label="Até" />
                    {filters.productId && <button className="chip-filter" onClick={() => set('produto', '')}>{productName.data?.name ?? 'Produto'} ✕</button>}
                </div>
                <Async q={q} empty={d => d.total === 0 && <Empty icon={<History size={22} />} title="Nenhuma movimentação" text={Object.values(filters).some(Boolean) || term ? 'Nada encontrado com esses filtros.' : 'Lance a primeira entrada para começar o histórico.'} />}>{d => (
                    <>
                        <div className="tbl-wrap">
                            <table className="tbl">
                                <thead><tr><th>Data</th><th>Produto</th><th>Tipo</th><th>Local</th><th className="num">Qtd.</th><th className="num">Saldo</th><th>Motivo / documento</th><th>Usuário</th><th></th></tr></thead>
                                <tbody>{d.items.map(m => (
                                    <tr key={m.id}>
                                        <td className="nowrap">{fmtDateTime(m.createdAt)}</td>
                                        <td><b>{m.product.name}</b><small>{m.product.sku}</small></td>
                                        <td><span className="type-tag">{m.typeLabel}</span>{m.reversalOfId && <small>estorno de #{m.reversalOfId}</small>}</td>
                                        <td>{m.location.name}</td>
                                        <td className={`num qtycell ${m.quantity > 0 ? 'in' : 'out'}`}>{m.quantity > 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{fmtQty(Math.abs(m.quantity))} <span className="unit">{m.product.unitCode}</span></td>
                                        <td className="num nowrap">{fmtQty(m.balanceBefore)} → <b>{fmtQty(m.balanceAfter)}</b></td>
                                        <td className="reason">{m.reason}{m.documentRef && <small>Doc.: {m.documentRef}</small>}{m.unitCost !== null && <small>Custo unit.: {fmtMoney(m.unitCost)}</small>}{m.supplier && <small>Fornecedor: {m.supplier.name}</small>}</td>
                                        <td>{m.user}</td>
                                        <td>{can('stock.adjust') && REVERSIBLE.includes(m.type) && <button className="abtn icon sm" title="Estornar" aria-label={`Estornar movimentação ${m.id}`} onClick={() => setReversing(m)}><Undo2 size={14} /></button>}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </div>
                        <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
                    </>
                )}</Async>
            </div>

            {modal === 'mov' && <MovementModal onClose={() => setModal(null)} onDone={done} />}
            {modal === 'transfer' && <TransferModal locations={locs.data ?? []} onClose={() => setModal(null)} onDone={done} />}
            {modal === 'adjust' && <AdjustModal locations={locs.data ?? []} onClose={() => setModal(null)} onDone={done} />}
            {reversing && <ReverseModal movement={reversing} onClose={() => setReversing(null)} onDone={done} />}
        </>
    );
};

const useLocations = () => useFetch<Location[]>('/api/catalog/locations');
const parseQty = (s: string) => Number(s.replace(',', '.'));

/** Saldo do produto num local (para mostrar o "antes → depois" antes de confirmar). */
const useBalance = (product: Product | null, locationId: number | null) => {
    const k = product && locationId ? `${product.id}:${locationId}` : null;
    const [bal, setBal] = useState<{ k: string; v: number } | null>(null);
    useEffect(() => {
        if (!product || !locationId || !k) return;
        let alive = true;
        api.get<Product>(`/api/products/${product.id}`).then(p => { if (alive) setBal({ k, v: p.balances?.find(b => b.location.id === locationId)?.quantity ?? 0 }); }).catch(() => { });
        return () => { alive = false; };
    }, [product, locationId, k]);
    return bal && bal.k === k ? bal.v : null;
};

export const MovementModal = ({ initialProduct, onClose, onDone }: { initialProduct?: Product; onClose: () => void; onDone: () => void }) => {
    const { run, can } = useSession();
    const locs = useLocations();
    const sups = useFetch<SupplierRow[]>(can('suppliers.view') ? '/api/suppliers' : null);
    const [supplierId, setSupplierId] = useState('');
    const [product, setProduct] = useState<Product | null>(initialProduct ?? null);
    const [type, setType] = useState<MovementType>('ENTRADA');
    const [pickedLocation, setLocationId] = useState<number | null>(null);
    const [qty, setQty] = useState('');
    const [unitCost, setUnitCost] = useState('');
    const [doc, setDoc] = useState('');
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [key] = useState(newKey);
    const locationId = pickedLocation ?? product?.defaultLocationId ?? locs.data?.find(l => l.active)?.id ?? null;

    const t = TYPES.find(x => x.value === type)!;
    const bal = useBalance(product, locationId);
    const n = parseQty(qty);
    const after = bal !== null && n > 0 ? bal + t.dir * n : null;
    const needsDoc = type === 'CONSUMO_PRODUCAO' || type === 'PRODUCAO_ACABADO';
    const invalid = !product || !locationId || !(n > 0) || reason.trim().length < 3 || (needsDoc && !doc.trim()) || (after !== null && after < 0);

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (invalid) return;
        setBusy(true);
        const r = await run(() => api.post('/api/stock/movements', {
            productId: product!.id, locationId, type, quantity: qty, reason, documentRef: doc || null,
            unitCost: type === 'ENTRADA' && unitCost ? unitCost : null, idempotencyKey: key,
            supplierId: type === 'ENTRADA' && supplierId ? Number(supplierId) : null,
        }), 'Movimentação registrada');
        setBusy(false);
        if (r) onDone();
    };

    return (
        <Modal title="Nova movimentação" subtitle="O saldo é atualizado na hora e a operação fica registrada no histórico" onClose={onClose} wide
            footer={<><button className="abtn" onClick={onClose}>Cancelar</button><button className="abtn primary" form="mov-form" disabled={invalid || busy}>{busy ? 'Registrando...' : 'Registrar'}</button></>}>
            <form id="mov-form" onSubmit={submit}>
                <Field label="Tipo">
                    <div className="type-grid">{TYPES.map(x => (
                        <button type="button" key={x.value} className={x.value === type ? 'on' : ''} onClick={() => setType(x.value)}>
                            <b>{x.dir > 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />} {x.label}</b><small>{x.help}</small>
                        </button>
                    ))}</div>
                </Field>
                <Field label="Produto"><ProductPicker value={product} onChange={setProduct} /></Field>
                <div className="arow">
                    <Field label="Local" htmlFor="mloc"><select id="mloc" className="aselect" value={locationId ?? ''} onChange={e => setLocationId(Number(e.target.value))}>{locs.data?.filter(l => l.active).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
                    <Field label={`Quantidade${product ? ` (${product.unitCode})` : ''}`} htmlFor="mqty"><input id="mqty" className="ainput" inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} placeholder="0" /></Field>
                    {type === 'ENTRADA' && <Field label="Custo unitário (R$)" hint="opcional" htmlFor="mcost"><input id="mcost" className="ainput" inputMode="decimal" value={unitCost} onChange={e => setUnitCost(e.target.value)} /></Field>}
                </div>
                <div className="arow">
                    {type === 'ENTRADA' && sups.data && sups.data.length > 0 && (
                        <Field label="Fornecedor" hint="opcional; registra preço e histórico" htmlFor="msup">
                            <select id="msup" className="aselect" value={supplierId} onChange={e => setSupplierId(e.target.value)}>
                                <option value="">Sem fornecedor</option>
                                {sups.data.map(x => <option key={x.id} value={x.id}>{x.tradeName || x.legalName}</option>)}
                            </select>
                        </Field>
                    )}
                    <Field label={needsDoc ? 'Documento *' : 'Documento de referência'} hint={needsDoc ? 'número da OS ou ordem de produção' : 'NF, pedido, OS'} htmlFor="mdoc"><input id="mdoc" className="ainput" value={doc} onChange={e => setDoc(e.target.value)} /></Field>
                </div>
                <Field label="Motivo *" htmlFor="mreason"><input id="mreason" className="ainput" value={reason} onChange={e => setReason(e.target.value)} placeholder="Ex.: Recebimento do fornecedor, entrega ao cliente X" /></Field>
                {bal !== null && (
                    <div className={`preview-bal${after !== null && after < 0 ? ' bad' : ''}`}>
                        Saldo em {locs.data?.find(l => l.id === locationId)?.name}: <b>{fmtQty(bal)}</b>
                        {after !== null && <> → <b>{fmtQty(after)}</b> {product?.unitCode}</>}
                        {after !== null && after < 0 && <span> · saldo insuficiente</span>}
                    </div>
                )}
            </form>
        </Modal>
    );
};

const TransferModal = ({ locations, onClose, onDone }: { locations: Location[]; onClose: () => void; onDone: () => void }) => {
    const { run } = useSession();
    const active = locations.filter(l => l.active);
    const [product, setProduct] = useState<Product | null>(null);
    const [from, setFrom] = useState<number | null>(active[0]?.id ?? null);
    const [to, setTo] = useState<number | null>(active[1]?.id ?? null);
    const [qty, setQty] = useState('');
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [key] = useState(newKey);
    const bal = useBalance(product, from);
    const n = parseQty(qty);
    const invalid = !product || !from || !to || from === to || !(n > 0) || reason.trim().length < 3 || (bal !== null && n > bal);
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (invalid) return;
        setBusy(true);
        const r = await run(() => api.post('/api/stock/transfers', { productId: product!.id, fromLocationId: from, toLocationId: to, quantity: qty, reason, idempotencyKey: key }), 'Transferência registrada');
        setBusy(false);
        if (r) onDone();
    };
    return (
        <Modal title="Transferir entre locais" onClose={onClose}
            footer={<><button className="abtn" onClick={onClose}>Cancelar</button><button className="abtn primary" form="tr-form" disabled={invalid || busy}>{busy ? 'Transferindo...' : 'Transferir'}</button></>}>
            <form id="tr-form" onSubmit={submit}>
                {active.length < 2 && <p className="note">Cadastre pelo menos dois locais de estoque para transferir.</p>}
                <Field label="Produto"><ProductPicker value={product} onChange={setProduct} /></Field>
                <div className="arow">
                    <Field label="De" htmlFor="tfrom"><select id="tfrom" className="aselect" value={from ?? ''} onChange={e => setFrom(Number(e.target.value))}>{active.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
                    <Field label="Para" htmlFor="tto" error={from === to ? 'Escolha outro local' : undefined}><select id="tto" className="aselect" value={to ?? ''} onChange={e => setTo(Number(e.target.value))}>{active.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
                    <Field label="Quantidade" htmlFor="tqty" error={bal !== null && n > bal ? `Disponível: ${fmtQty(bal)}` : undefined}><input id="tqty" className="ainput" inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} /></Field>
                </div>
                <Field label="Motivo *" htmlFor="treason"><input id="treason" className="ainput" value={reason} onChange={e => setReason(e.target.value)} placeholder="Ex.: Reposição da loja" /></Field>
                {bal !== null && <div className="preview-bal">Disponível na origem: <b>{fmtQty(bal)}</b> {product?.unitCode}</div>}
            </form>
        </Modal>
    );
};

const AdjustModal = ({ locations, onClose, onDone }: { locations: Location[]; onClose: () => void; onDone: () => void }) => {
    const { run } = useSession();
    const [product, setProduct] = useState<Product | null>(null);
    const [locationId, setLocationId] = useState<number | null>(locations.find(l => l.active)?.id ?? null);
    const [qty, setQty] = useState('');
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [key] = useState(newKey);
    const bal = useBalance(product, locationId);
    const n = parseQty(qty);
    const invalid = !product || !locationId || qty === '' || !(n >= 0) || reason.trim().length < 3 || n === bal;
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (invalid) return;
        setBusy(true);
        const r = await run(() => api.post('/api/stock/adjustments', { productId: product!.id, locationId, newQuantity: qty, reason, idempotencyKey: key }), 'Saldo ajustado');
        setBusy(false);
        if (r) onDone();
    };
    return (
        <Modal title="Ajustar saldo" subtitle="Use quando a contagem física não bate com o sistema. A diferença fica registrada." onClose={onClose}
            footer={<><button className="abtn" onClick={onClose}>Cancelar</button><button className="abtn primary" form="adj-form" disabled={invalid || busy}>{busy ? 'Ajustando...' : 'Ajustar'}</button></>}>
            <form id="adj-form" onSubmit={submit}>
                <Field label="Produto"><ProductPicker value={product} onChange={setProduct} /></Field>
                <div className="arow">
                    <Field label="Local" htmlFor="aloc"><select id="aloc" className="aselect" value={locationId ?? ''} onChange={e => setLocationId(Number(e.target.value))}>{locations.filter(l => l.active).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
                    <Field label="Quantidade contada" htmlFor="aqty"><input id="aqty" className="ainput" inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} /></Field>
                </div>
                <Field label="Motivo *" htmlFor="areason"><input id="areason" className="ainput" value={reason} onChange={e => setReason(e.target.value)} placeholder="Ex.: Contagem de fim de mês" /></Field>
                {bal !== null && <div className="preview-bal">Sistema: <b>{fmtQty(bal)}</b>{qty !== '' && n >= 0 && <> → contado <b>{fmtQty(n)}</b> · diferença <b>{n - bal > 0 ? '+' : ''}{fmtQty(n - bal)}</b></>}</div>}
            </form>
        </Modal>
    );
};

const ReverseModal = ({ movement, onClose, onDone }: { movement: Movement; onClose: () => void; onDone: () => void }) => {
    const { run } = useSession();
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setBusy(true);
        const r = await run(() => api.post(`/api/stock/movements/${movement.id}/reverse`, { reason }), 'Movimentação estornada');
        setBusy(false);
        if (r) onDone();
    };
    return (
        <Modal title={`Estornar movimentação #${movement.id}`} onClose={onClose}
            footer={<><button className="abtn" onClick={onClose}>Cancelar</button><button className="abtn danger-solid" form="rev-form" disabled={reason.trim().length < 3 || busy}>{busy ? 'Estornando...' : 'Estornar'}</button></>}>
            <form id="rev-form" onSubmit={submit}>
                <p className="confirm-text">Será lançada uma movimentação inversa de <b>{fmtQty(-movement.quantity)} {movement.product.unitCode}</b> de <b>{movement.product.name}</b> em {movement.location.name}. A movimentação original continua no histórico.</p>
                <Field label="Motivo do estorno *" htmlFor="rreason"><input id="rreason" className="ainput" value={reason} onChange={e => setReason(e.target.value)} placeholder="Ex.: Lançado no produto errado" /></Field>
            </form>
        </Modal>
    );
};
