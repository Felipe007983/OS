import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Ban, CheckCircle2, FilePlus2, Pencil, Printer, ReceiptText, RotateCcw, ShoppingBag, Trash2, Undo2, UserPlus } from 'lucide-react';
import { api, fmtDate, fmtDateTime, fmtDoc, fmtMoney, fmtQty, IE_LABEL, qs, SALES_STATUS, type Customer, type CustomerRow, type Location, type Page, type Product, type QuoteDraft, type SalesOrder, type SalesOrderItem, type SalesOrderRow, type SalesStatus } from '../api';
import { Async, Confirm, Empty, Field, Modal, PageHead, Pager, ProductPicker, SearchInput } from '../ui';
import { useDebounced, useFetch } from '../hooks';
import { useSession } from '../session';
import { CustomerForm } from './Customers';

// ---------------------------------------------------------------- Lista

export const SalesOrdersPage = () => {
    const { can } = useSession();
    const nav = useNavigate();
    const [status, setStatus] = useState<SalesStatus | ''>('');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const term = useDebounced(search);
    const q = useFetch<Page<SalesOrderRow> & { summary: Partial<Record<SalesStatus, { count: number; total: number }>> }>(`/api/sales/orders${qs({ status, search: term, page })}`);
    const sum = q.data?.summary;
    return (
        <>
            <PageHead title="Pedidos de venda" subtitle="Do orçamento ao faturamento: aprovar reserva o estoque, faturar dá a baixa e gera as parcelas"
                actions={can('sales.manage') && <Link to="/comercial/vendas/novo" className="abtn primary"><FilePlus2 size={16} /> Novo pedido</Link>} />
            <div className="kpis">
                {(['RASCUNHO', 'APROVADO', 'FATURADO', 'CANCELADO'] as SalesStatus[]).map(s => (
                    <button key={s} className={`card kpi kpi-btn${status === s ? ' on' : ''}`} onClick={() => { setStatus(status === s ? '' : s); setPage(1); }} aria-pressed={status === s}>
                        <small>{SALES_STATUS[s].label}</small><b>{sum?.[s]?.count ?? 0}</b><span>{fmtMoney(sum?.[s]?.total ?? 0)}</span>
                    </button>
                ))}
            </div>
            <div className="card">
                <div className="filters">
                    <SearchInput value={search} onChange={v => { setSearch(v); setPage(1); }} placeholder="Nº do pedido, cliente ou produto" />
                    {status && <button className="abtn sm" onClick={() => setStatus('')}>Mostrar todos</button>}
                </div>
                <Async q={q} empty={d => d.items.length === 0 && <Empty icon={<ShoppingBag size={22} />} title="Nenhum pedido" text={term || status ? 'Nada com esses filtros.' : 'Crie um pedido do zero ou a partir de um orçamento recebido pelo site (Site › Orçamentos).'} />}>{d => (
                    <>
                        <div className="tbl-wrap"><table className="tbl">
                            <thead><tr><th>Pedido</th><th>Cliente</th><th>Situação</th><th className="num">Itens</th><th className="num">Total</th><th>Data</th></tr></thead>
                            <tbody>{d.items.map(o => (
                                <tr key={o.id} className="clickable" onClick={() => nav(`/comercial/vendas/${o.id}`)}>
                                    <td className="nowrap"><Link to={`/comercial/vendas/${o.id}`} className="name" onClick={e => e.stopPropagation()}>{o.number}</Link>{o.quoteId && <small>orçamento #{o.quoteId}</small>}</td>
                                    <td>{o.customer.tradeName || o.customer.name}<small>{[o.customer.city, o.customer.state].filter(Boolean).join(' / ')}</small></td>
                                    <td><span className={`pill ${SALES_STATUS[o.status].pill}`}>{o.statusLabel}</span></td>
                                    <td className="num">{o.itemCount}</td>
                                    <td className="num">{fmtMoney(o.total)}</td>
                                    <td className="nowrap">{fmtDate(o.invoicedAt ?? o.createdAt)}{o.invoicedAt && <small>faturado</small>}</td>
                                </tr>
                            ))}</tbody>
                        </table></div>
                        <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
                    </>
                )}</Async>
            </div>
        </>
    );
};

// ---------------------------------------------------------------- Pedido

export const SalesOrderDetail = () => {
    const { id } = useParams();
    const isNew = !id || id === 'novo';
    const q = useFetch<SalesOrder>(isNew ? null : `/api/sales/orders/${id}`);
    return (
        <>
            <Link to="/comercial/vendas" className="back no-print"><ArrowLeft size={15} /> Pedidos de venda</Link>
            {isNew ? <NewOrder /> : <Async q={q}>{o => <OrderView key={o.id} o={o} reload={q.reload} />}</Async>}
        </>
    );
};

const NewOrder = () => {
    const [params] = useSearchParams();
    const quoteId = params.get('orcamento');
    const customerId = params.get('cliente');
    const draft = useFetch<QuoteDraft>(quoteId ? `/api/sales/from-quote/${quoteId}` : null);
    const cust = useFetch<Customer>(customerId ? `/api/customers/${customerId}` : null);
    if (quoteId) return <Async q={draft}>{d => <OrderEditor draft={d} />}</Async>;
    if (customerId) return <Async q={cust}>{c => <OrderEditor customer={c} />}</Async>;
    return <OrderEditor />;
};

const TERMS: { label: string; days: number[] }[] = [
    { label: 'À vista', days: [0] }, { label: '28 dias', days: [28] }, { label: '30 dias', days: [30] },
    { label: '30/60', days: [30, 60] }, { label: '30/60/90', days: [30, 60, 90] }, { label: '28/56/84', days: [28, 56, 84] },
];
const termLabel = (days: number[]) => TERMS.find(t => t.days.join() === days.join())?.label ?? days.map(d => d === 0 ? 'à vista' : `${d}`).join('/') + (days.some(d => d > 0) ? ' dias' : '');
const toNumPlain = (v: string | number) => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
type Line = { productId: number; sku: string; description: string; unitCode: string; quantity: string; unitPrice: string; discount: string; available?: number };
const lineTotal = (l: Line) => Math.max(0, Math.round((toNumPlain(l.quantity) * toNumPlain(l.unitPrice) - toNumPlain(l.discount)) * 100) / 100);
const fromItem = (i: SalesOrderItem): Line => ({ productId: i.productId, sku: i.sku, description: i.description, unitCode: i.unitCode, quantity: String(i.quantity).replace('.', ','), unitPrice: i.unitPrice.toFixed(2).replace('.', ','), discount: i.discount ? i.discount.toFixed(2).replace('.', ',') : '', available: i.available });

/** Editor do pedido (novo ou rascunho). */
const OrderEditor = ({ order, draft, customer: initialCustomer, onSaved, onCancel }: { order?: SalesOrder; draft?: QuoteDraft; customer?: Customer; onSaved?: () => void; onCancel?: () => void }) => {
    const { run } = useSession();
    const nav = useNavigate();
    const locs = useFetch<Location[]>('/api/catalog/locations');
    const [customer, setCustomer] = useState<Customer | null>(order?.customer ?? initialCustomer ?? (draft?.suggestions.length === 1 ? draft.suggestions[0] : null));
    const [newCustomer, setNewCustomer] = useState(false);
    const [lines, setLines] = useState<Line[]>(() => (order?.items ?? draft?.items ?? []).map(fromItem));
    const [locationId, setLocationId] = useState<number | null>(order?.location.id ?? null);
    const [days, setDays] = useState<number[]>(order?.installmentDays ?? [0]);
    const [customDays, setCustomDays] = useState(() => TERMS.some(t => t.days.join() === (order?.installmentDays ?? [0]).join()) ? '' : (order?.installmentDays ?? []).join('/'));
    const [discount, setDiscount] = useState(order?.discount ? order.discount.toFixed(2).replace('.', ',') : '');
    const [freight, setFreight] = useState(order?.freight ? order.freight.toFixed(2).replace('.', ',') : '');
    const [notes, setNotes] = useState(order?.notes ?? draft?.quote.notes ?? '');
    const [internalNotes, setInternalNotes] = useState(order?.internalNotes ?? '');
    const [picking, setPicking] = useState<Product | null>(null);
    const [busy, setBusy] = useState(false);
    const loc = locationId ?? locs.data?.find(l => l.active)?.id ?? null;

    const addProduct = (p: Product | null) => {
        if (!p) return;
        setPicking(null);
        if (lines.some(l => l.productId === p.id)) return;
        setLines(ls => [...ls, { productId: p.id, sku: p.sku, description: p.name, unitCode: p.unitCode, quantity: '1', unitPrice: p.price.toFixed(2).replace('.', ','), discount: '', available: p.stock.available }]);
    };
    const setLine = (i: number, k: keyof Line, v: string) => setLines(ls => ls.map((l, j) => j === i ? { ...l, [k]: v } : l));
    const itemsTotal = lines.reduce((a, l) => a + lineTotal(l), 0);
    const total = Math.max(0, itemsTotal - toNumPlain(discount) + toNumPlain(freight));
    const customOk = customDays === '' || /^\d{1,4}(\s*\/\s*\d{1,4})*$/.test(customDays.trim());
    const effectiveDays = customDays.trim() && customOk ? customDays.split('/').map(d => Number(d.trim())) : days;
    const invalid = !customer || !loc || lines.length === 0 || lines.some(l => !(toNumPlain(l.quantity) > 0)) || !customOk;

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (invalid) return;
        setBusy(true);
        const body = {
            customerId: customer!.id, locationId: loc, quoteId: order?.quote?.id ?? draft?.quote.id ?? null, installmentDays: effectiveDays,
            discount: toNumPlain(discount || '0'), freight: toNumPlain(freight || '0'), notes, internalNotes,
            items: lines.map(l => ({ productId: l.productId, quantity: l.quantity.replace(',', '.'), unitPrice: l.unitPrice.replace(',', '.'), discount: (l.discount || '0').replace(',', '.') })),
        };
        const r = await run(() => order ? api.put<SalesOrder>(`/api/sales/orders/${order.id}`, body) : api.post<SalesOrder>('/api/sales/orders', body), order ? 'Pedido salvo' : 'Pedido criado');
        setBusy(false);
        if (!r) return;
        if (order) onSaved?.(); else nav(`/comercial/vendas/${r.id}`, { replace: true });
    };

    return (
        <>
            <form id="order-form" onSubmit={submit}>
                <PageHead title={order ? `Editar ${order.number}` : 'Novo pedido de venda'}
                    subtitle={draft ? <>A partir do orçamento #{draft.quote.id} de {draft.quote.name || draft.quote.company || 'cliente do site'} · {fmtDateTime(draft.quote.createdAt)}</> : order ? 'Rascunho: nada foi reservado nem baixado ainda' : 'O pedido fica em rascunho até ser aprovado'}
                    actions={<>{onCancel && <button type="button" className="abtn" onClick={onCancel}>Cancelar</button>}<button className="abtn primary" disabled={invalid || busy}>{busy ? 'Salvando...' : 'Salvar rascunho'}</button></>} />
                {draft && draft.missing.length > 0 && <p className="note warn-note">Fora do pedido (produto removido ou inativo): {draft.missing.join(', ')}.</p>}
                <div className="edit-grid">
                    <div style={{ display: 'grid', gap: 16 }}>
                        <section className="card card-pad">
                            <div className="card-title-row"><h2>Cliente</h2>{!customer && <button type="button" className="abtn sm" onClick={() => setNewCustomer(true)}><UserPlus size={14} /> Cadastrar cliente</button>}</div>
                            {customer ? (
                                <div className="picked">
                                    <div><b>{customer.tradeName || customer.name}</b><small>{fmtDoc(customer.document) || 'sem CNPJ/CPF (obrigatório para faturar)'} · {[customer.city, customer.state].filter(Boolean).join(' / ') || 'sem endereço'}</small></div>
                                    <button type="button" className="abtn sm" onClick={() => setCustomer(null)}>Trocar</button>
                                </div>
                            ) : (
                                <>
                                    {draft && draft.suggestions.length > 0 && <div className="suggest">Parecidos com “{draft.quote.company || draft.quote.name}”: {draft.suggestions.map(s => <button type="button" key={s.id} className="abtn sm" onClick={() => setCustomer(s)}>{s.tradeName || s.name}</button>)}</div>}
                                    <CustomerPicker onPick={setCustomer} />
                                </>
                            )}
                        </section>
                        <section className="card">
                            <div className="card-head"><h2>Itens</h2><span className="muted-sm">{lines.length} {lines.length === 1 ? 'item' : 'itens'}</span></div>
                            {lines.length > 0 && (
                                <div className="tbl-wrap"><table className="tbl order-lines">
                                    <thead><tr><th>Produto</th><th className="num">Qtd.</th><th className="num">Preço unit.</th><th className="num">Desconto</th><th className="num">Total</th><th></th></tr></thead>
                                    <tbody>{lines.map((l, i) => {
                                        const short = l.available !== undefined && toNumPlain(l.quantity) > l.available;
                                        return (
                                            <tr key={l.productId}>
                                                <td><b>{l.description}</b><small>{l.sku}{l.available !== undefined && <> · disponível {fmtQty(l.available, l.unitCode)}</>}</small>{short && <small className="bad-text">quantidade maior que o disponível</small>}</td>
                                                <td className="num"><input className="ainput num-in" inputMode="decimal" value={l.quantity} onChange={e => setLine(i, 'quantity', e.target.value)} aria-label={`Quantidade de ${l.description}`} /></td>
                                                <td className="num"><input className="ainput num-in" inputMode="decimal" value={l.unitPrice} onChange={e => setLine(i, 'unitPrice', e.target.value)} aria-label={`Preço de ${l.description}`} /></td>
                                                <td className="num"><input className="ainput num-in" inputMode="decimal" value={l.discount} placeholder="0,00" onChange={e => setLine(i, 'discount', e.target.value)} aria-label={`Desconto de ${l.description}`} /></td>
                                                <td className="num nowrap"><b>{fmtMoney(lineTotal(l))}</b></td>
                                                <td><button type="button" className="abtn icon sm danger" aria-label={`Remover ${l.description}`} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}><Trash2 size={14} /></button></td>
                                            </tr>
                                        );
                                    })}</tbody>
                                </table></div>
                            )}
                            <div className="card-pad add-line"><Field label="Adicionar produto"><ProductPicker value={picking} onChange={addProduct} /></Field></div>
                        </section>
                        <section className="card card-pad">
                            <h2>Observações</h2>
                            <div className="arow">
                                <Field label="Para o cliente" hint="sai na impressão do pedido" htmlFor="o-notes"><textarea id="o-notes" className="atext" rows={3} value={notes} onChange={e => setNotes(e.target.value)} /></Field>
                                <Field label="Internas" hint="só a equipe vê" htmlFor="o-int"><textarea id="o-int" className="atext" rows={3} value={internalNotes} onChange={e => setInternalNotes(e.target.value)} /></Field>
                            </div>
                        </section>
                    </div>
                    <aside className="edit-side">
                        <section className="card card-pad">
                            <h2>Condições</h2>
                            <Field label="Sai do local" htmlFor="o-loc"><select id="o-loc" className="aselect" value={loc ?? ''} onChange={e => setLocationId(Number(e.target.value))}>{locs.data?.filter(l => l.active).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
                            <Field label="Pagamento">
                                <div className="seg">{TERMS.map(t => <button type="button" key={t.label} className={!customDays && days.join() === t.days.join() ? 'on' : ''} onClick={() => { setDays(t.days); setCustomDays(''); }}>{t.label}</button>)}</div>
                            </Field>
                            <Field label="Outros prazos" hint="dias, separados por /" htmlFor="o-days" error={customOk ? undefined : 'Use números separados por /, ex.: 15/45'}><input id="o-days" className="ainput" placeholder="Ex.: 15/45/75" value={customDays} onChange={e => setCustomDays(e.target.value)} /></Field>
                            <div className="arow">
                                <Field label="Desconto (R$)" htmlFor="o-disc"><input id="o-disc" className="ainput" inputMode="decimal" placeholder="0,00" value={discount} onChange={e => setDiscount(e.target.value)} /></Field>
                                <Field label="Frete (R$)" htmlFor="o-fr"><input id="o-fr" className="ainput" inputMode="decimal" placeholder="0,00" value={freight} onChange={e => setFreight(e.target.value)} /></Field>
                            </div>
                        </section>
                        <section className="card card-pad totals">
                            <div><span>Itens</span><b>{fmtMoney(itemsTotal)}</b></div>
                            {toNumPlain(discount) > 0 && <div><span>Desconto</span><b>− {fmtMoney(toNumPlain(discount))}</b></div>}
                            {toNumPlain(freight) > 0 && <div><span>Frete</span><b>{fmtMoney(toNumPlain(freight))}</b></div>}
                            <div className="grand"><span>Total</span><b>{fmtMoney(total)}</b></div>
                            <small>{termLabel(effectiveDays)}{effectiveDays.length > 1 && ` · ${effectiveDays.length}× de ${fmtMoney(total / effectiveDays.length)}`}</small>
                        </section>
                    </aside>
                </div>
            </form>
            {newCustomer && (
                <Modal title="Cadastrar cliente" onClose={() => setNewCustomer(false)} wide>
                    <CustomerForm compact prefill={draft ? { name: draft.quote.company || draft.quote.name, city: draft.quote.city, contactName: draft.quote.company ? draft.quote.name : '' } : undefined}
                        onCancel={() => setNewCustomer(false)} onSaved={c => { setCustomer(c); setNewCustomer(false); }} />
                </Modal>
            )}
        </>
    );
};

const CustomerPicker = ({ onPick }: { onPick: (c: Customer) => void }) => {
    const [term, setTerm] = useState('');
    const [open, setOpen] = useState(false);
    const [items, setItems] = useState<CustomerRow[]>([]);
    const t = useDebounced(term, 200);
    useEffect(() => {
        if (!open) return;
        let alive = true;
        api.get<CustomerRow[]>(`/api/customers${qs({ search: t })}`).then(r => { if (alive) setItems(r.slice(0, 30)); }).catch(() => { });
        return () => { alive = false; };
    }, [t, open]);
    return (
        <div className="combo" onFocus={() => setOpen(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }}>
            <SearchInput value={term} onChange={v => { setTerm(v); setOpen(true); }} placeholder="Buscar cliente por nome, CNPJ/CPF ou cidade" />
            {open && (
                <div className="combo-list" role="listbox">
                    {items.length === 0 && <div className="combo-empty">Nenhum cliente encontrado</div>}
                    {items.map(c => (
                        <button type="button" key={c.id} role="option" aria-selected={false} onClick={() => { onPick(c); setOpen(false); }}>
                            <b>{c.tradeName || c.name}</b><small>{fmtDoc(c.document) || 'sem documento'} · {[c.city, c.state].filter(Boolean).join(' / ')}</small>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

/** Pedido salvo: rascunho abre o editor; os demais mostram o pedido e as ações da situação. */
const OrderView = ({ o, reload }: { o: SalesOrder; reload: () => void }) => {
    const { can, run } = useSession();
    const manage = can('sales.manage');
    const [editing, setEditing] = useState(false);
    const [confirm, setConfirm] = useState<'invoice' | 'reopen' | 'cancel' | null>(null);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [short, setShort] = useState<{ sku: string; description: string; missing: number }[] | null>(null);
    if (editing) return <OrderEditor order={o} onSaved={() => { setEditing(false); reload(); }} onCancel={() => setEditing(false)} />;

    const act = async (fn: () => Promise<unknown>, ok: string) => {
        setBusy(true);
        const r = await run(fn, ok);
        setBusy(false);
        setConfirm(null);
        if (r !== undefined) reload();
        return r;
    };
    const approve = async () => {
        const r = await act(() => api.post<{ short: typeof short }>(`/api/sales/orders/${o.id}/approve`), o.status === 'APROVADO' ? 'Reserva atualizada' : 'Pedido aprovado e estoque reservado') as { short: { sku: string; description: string; missing: number }[] } | undefined;
        if (r) setShort(r.short.length ? r.short : null);
    };
    const missingReserve = o.status === 'APROVADO' && o.items.some(i => i.reserved < i.quantity);
    const noDoc = !o.customer.document;
    const c = o.customer;

    return (
        <>
            <PageHead title={`Pedido ${o.number}`}
                subtitle={<><span className={`pill ${SALES_STATUS[o.status].pill}`}>{o.statusLabel}</span> {c.tradeName || c.name} · criado em {fmtDateTime(o.createdAt)}{o.createdBy && ` por ${o.createdBy}`}</>}
                actions={<div className="no-print toolbar">
                    <button className="abtn" onClick={() => window.print()}><Printer size={15} /> Imprimir</button>
                    {manage && o.status === 'RASCUNHO' && <>
                        <button className="abtn" onClick={() => setEditing(true)}><Pencil size={15} /> Editar</button>
                        <button className="abtn" disabled={busy} onClick={approve}><CheckCircle2 size={15} /> Aprovar e reservar</button>
                    </>}
                    {manage && o.status === 'APROVADO' && <>
                        <button className="abtn" disabled={busy} onClick={() => setConfirm('reopen')}><Undo2 size={15} /> Voltar para rascunho</button>
                        {missingReserve && <button className="abtn" disabled={busy} onClick={approve}><RotateCcw size={15} /> Completar reserva</button>}
                    </>}
                    {manage && (o.status === 'RASCUNHO' || o.status === 'APROVADO') && <button className="abtn primary" disabled={busy || noDoc} title={noDoc ? 'Cadastre o CNPJ/CPF do cliente' : undefined} onClick={() => setConfirm('invoice')}><ReceiptText size={15} /> Faturar</button>}
                    {manage && o.status !== 'CANCELADO' && <button className="abtn danger" disabled={busy} onClick={() => { setReason(''); setConfirm('cancel'); }}><Ban size={15} /> {o.status === 'FATURADO' ? 'Cancelar venda' : 'Cancelar'}</button>}
                </div>} />

            {noDoc && o.status !== 'FATURADO' && o.status !== 'CANCELADO' && <p className="note warn-note no-print">O cliente está sem CNPJ/CPF. <Link to={`/comercial/clientes/${c.id}`}>Complete o cadastro</Link> para poder faturar.</p>}
            {short && <p className="note warn-note no-print">Estoque insuficiente para reservar tudo: {short.map(s => `${s.description} (faltam ${s.missing.toLocaleString('pt-BR')})`).join(', ')}. O pedido está aprovado; dá para faturar quando o saldo chegar.</p>}
            {o.status === 'CANCELADO' && <p className="note">Cancelado em {fmtDateTime(o.canceledAt!)}: {o.cancelReason}{o.invoicedAt && ' · as saídas de estoque foram estornadas.'}</p>}

            <div className="edit-grid">
                <div style={{ display: 'grid', gap: 16 }}>
                    <section className="card">
                        <div className="card-head"><h2>Itens</h2><span className="muted-sm">sai de {o.location.name}</span></div>
                        <div className="tbl-wrap"><table className="tbl">
                            <thead><tr><th>Produto</th><th className="num">Qtd.</th><th className="num">Preço unit.</th><th className="num">Desconto</th><th className="num">Total</th>{(o.status === 'RASCUNHO' || o.status === 'APROVADO') && <th className="num no-print">Estoque</th>}</tr></thead>
                            <tbody>{o.items.map(i => (
                                <tr key={i.id}>
                                    <td><b>{i.description}</b><small>{i.sku}</small></td>
                                    <td className="num nowrap">{fmtQty(i.quantity, i.unitCode)}</td>
                                    <td className="num">{fmtMoney(i.unitPrice)}</td>
                                    <td className="num">{i.discount ? fmtMoney(i.discount) : '—'}</td>
                                    <td className="num"><b>{fmtMoney(i.total)}</b></td>
                                    {o.status === 'RASCUNHO' && <td className="num no-print">{i.available >= i.quantity ? <span className="pill ok">disponível</span> : <span className="pill warn">{fmtQty(Math.max(0, i.available), i.unitCode)} disp.</span>}</td>}
                                    {o.status === 'APROVADO' && <td className="num no-print">{i.reserved >= i.quantity ? <span className="pill ok">reservado</span> : <span className="pill warn">{fmtQty(i.reserved)} de {fmtQty(i.quantity)}</span>}</td>}
                                </tr>
                            ))}</tbody>
                        </table></div>
                    </section>
                    {(o.notes || o.internalNotes) && (
                        <section className="card card-pad">
                            <h2>Observações</h2>
                            {o.notes && <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{o.notes}</p>}
                            {o.internalNotes && <p className="note no-print">Interna: {o.internalNotes}</p>}
                        </section>
                    )}
                </div>
                <aside className="edit-side">
                    <section className="card card-pad">
                        <h2>Cliente</h2>
                        <p style={{ margin: 0 }}><Link to={`/comercial/clientes/${c.id}`} className="name">{c.tradeName || c.name}</Link></p>
                        <dl className="kv small-kv">
                            {c.tradeName && <><dt>Razão</dt><dd>{c.name}</dd></>}
                            <dt>{c.type === 'PJ' ? 'CNPJ' : 'CPF'}</dt><dd>{fmtDoc(c.document) || '—'}</dd>
                            <dt>ICMS</dt><dd>{IE_LABEL[c.ieIndicator]}{c.ie && ` · ${c.ie}`}</dd>
                            <dt>Cidade</dt><dd>{[c.city, c.state].filter(Boolean).join(' / ') || '—'}</dd>
                            {(c.phone || c.email) && <><dt>Contato</dt><dd>{[c.contactName, c.phone, c.email].filter(Boolean).join(' · ')}</dd></>}
                        </dl>
                    </section>
                    <section className="card card-pad totals">
                        <div><span>Itens</span><b>{fmtMoney(o.itemsTotal)}</b></div>
                        {o.discount > 0 && <div><span>Desconto</span><b>− {fmtMoney(o.discount)}</b></div>}
                        {o.freight > 0 && <div><span>Frete</span><b>{fmtMoney(o.freight)}</b></div>}
                        <div className="grand"><span>Total</span><b>{fmtMoney(o.total)}</b></div>
                        <small>Pagamento: {termLabel(o.installmentDays)}</small>
                    </section>
                    {o.installments.length > 0 && (
                        <section className="card">
                            <div className="card-head"><h2>Parcelas</h2><span className="muted-sm">{o.status === 'CANCELADO' ? 'canceladas com o pedido' : 'a receber'}</span></div>
                            <table className={`tbl${o.status === 'CANCELADO' ? ' struck' : ''}`}><tbody>{o.installments.map(p => (
                                <tr key={p.number}><td>{p.number}/{o.installments.length}</td><td className="nowrap">{fmtDate(p.dueDate + 'T12:00')}</td><td className="num"><b>{fmtMoney(p.amount)}</b></td></tr>
                            ))}</tbody></table>
                        </section>
                    )}
                    <section className="card card-pad no-print">
                        <h2>Histórico</h2>
                        <ul className="timeline-mini">
                            <li>Criado em {fmtDateTime(o.createdAt)}{o.quote && <> a partir do <Link to="/comercial/orcamentos">orçamento #{o.quote.id}</Link></>}</li>
                            {o.approvedAt && <li>Aprovado em {fmtDateTime(o.approvedAt)}</li>}
                            {o.invoicedAt && <li>Faturado em {fmtDateTime(o.invoicedAt)} · <Link to={`/estoque/movimentacoes?busca=${o.number}`}>ver saídas</Link></li>}
                            {o.canceledAt && <li>Cancelado em {fmtDateTime(o.canceledAt)}</li>}
                        </ul>
                    </section>
                </aside>
            </div>

            {confirm === 'invoice' && <Confirm title={`Faturar ${o.number}?`} confirmLabel="Faturar" busy={busy} onClose={() => setConfirm(null)}
                onConfirm={() => act(() => api.post(`/api/sales/orders/${o.id}/invoice`), 'Pedido faturado')}
                text={<>Dá baixa de {o.items.length} {o.items.length === 1 ? 'item' : 'itens'} no estoque de {o.location.name} e gera {o.installmentDays.length === 1 ? 'a parcela' : `${o.installmentDays.length} parcelas`} de {fmtMoney(o.total)}. Se faltar saldo em algum item, nada é baixado. Depois de faturado, o pedido só pode ser cancelado (com estorno do estoque).</>} />}
            {confirm === 'reopen' && <Confirm title="Voltar para rascunho?" confirmLabel="Voltar para rascunho" busy={busy} onClose={() => setConfirm(null)}
                onConfirm={() => act(() => api.post(`/api/sales/orders/${o.id}/reopen`), 'Pedido voltou para rascunho')}
                text="A reserva de estoque deste pedido é liberada e ele pode ser editado." />}
            {confirm === 'cancel' && (
                <Modal title={o.status === 'FATURADO' ? `Cancelar a venda ${o.number}?` : `Cancelar ${o.number}?`} onClose={() => setConfirm(null)}
                    footer={<><button className="abtn" onClick={() => setConfirm(null)}>Voltar</button><button className="abtn danger" disabled={busy || reason.trim().length < 3} onClick={() => act(() => api.post(`/api/sales/orders/${o.id}/cancel`, { reason }), 'Pedido cancelado')}>Cancelar pedido</button></>}>
                    <p style={{ marginTop: 0 }}>{o.status === 'FATURADO' ? 'As saídas de estoque são estornadas (o saldo volta) e as parcelas deixam de valer. O pedido fica no histórico como cancelado.' : 'A reserva de estoque é liberada. Não dá para desfazer.'}</p>
                    <Field label="Motivo *" htmlFor="c-reason"><input id="c-reason" className="ainput" autoFocus value={reason} onChange={e => setReason(e.target.value)} /></Field>
                </Modal>
            )}
        </>
    );
};

