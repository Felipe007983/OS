import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Plus, Star, Trash2, Truck } from 'lucide-react';
import { api, ApiError, fmtCnpj, fmtDate, fmtDateTime, fmtMoney, fmtQty, qs, type Product, type Supplier, type SupplierContact, type SupplierRow } from '../api';
import { Async, Confirm, Empty, Field, Modal, PageHead, ProductPicker, SearchInput } from '../ui';
import { useDebounced, useFetch } from '../hooks';
import { useSession } from '../session';

export const SuppliersPage = () => {
    const { can } = useSession();
    const nav = useNavigate();
    const [search, setSearch] = useState('');
    const [active, setActive] = useState('true');
    const term = useDebounced(search);
    const q = useFetch<SupplierRow[]>(`/api/suppliers${qs({ search: term, active })}`);
    return (
        <>
            <PageHead title="Fornecedores" subtitle="Cadastro, produtos fornecidos, preços praticados e histórico de entregas"
                actions={can('suppliers.manage') && <Link to="/estoque/fornecedores/novo" className="abtn primary"><Plus size={16} /> Novo fornecedor</Link>} />
            <div className="card">
                <div className="filters">
                    <SearchInput value={search} onChange={setSearch} placeholder="Nome, CNPJ ou cidade" />
                    <select className="aselect" value={active} onChange={e => setActive(e.target.value)} aria-label="Situação"><option value="true">Ativos</option><option value="false">Inativos</option><option value="all">Todos</option></select>
                </div>
                <Async q={q} empty={d => d.length === 0 && <Empty icon={<Truck size={22} />} title="Nenhum fornecedor" text={term ? 'Nada encontrado.' : 'Cadastre os fornecedores de tecido, aviamentos e produtos de revenda. Ao lançar uma entrada com fornecedor, o histórico e o preço praticado são registrados sozinhos.'} />}>{list => (
                    <div className="tbl-wrap"><table className="tbl">
                        <thead><tr><th>Fornecedor</th><th>CNPJ</th><th>Cidade</th><th>Contato</th><th className="num">Produtos</th><th>Última entrega</th><th className="num">Compras (12 meses)</th></tr></thead>
                        <tbody>{list.map(s => (
                            <tr key={s.id} className={`clickable${s.active ? '' : ' inactive'}`} onClick={() => nav(`/estoque/fornecedores/${s.id}`)}>
                                <td><Link to={`/estoque/fornecedores/${s.id}`} className="name" onClick={e => e.stopPropagation()}>{s.tradeName || s.legalName}</Link>{s.tradeName && <small>{s.legalName}</small>}</td>
                                <td className="nowrap mono small">{fmtCnpj(s.cnpj) || '—'}</td>
                                <td>{[s.city, s.state].filter(Boolean).join(' / ') || '—'}</td>
                                <td>{s.phone || s.email || '—'}</td>
                                <td className="num">{s.productCount}</td>
                                <td className="nowrap">{s.lastSupplyAt ? fmtDate(s.lastSupplyAt) : '—'}</td>
                                <td className="num">{s.purchased12m ? fmtMoney(s.purchased12m) : '—'}</td>
                            </tr>
                        ))}</tbody>
                    </table></div>
                )}</Async>
            </div>
        </>
    );
};

export const SupplierDetail = () => {
    const { id } = useParams();
    const isNew = !id || id === 'novo';
    const q = useFetch<Supplier>(isNew ? null : `/api/suppliers/${id}`);
    return (
        <>
            <Link to="/estoque/fornecedores" className="back"><ArrowLeft size={15} /> Fornecedores</Link>
            {isNew ? <SupplierForm /> : <Async q={q}>{s => <SupplierView key={JSON.stringify(s)} s={s} reload={q.reload} />}</Async>}
        </>
    );
};

const EMPTY = { cnpj: '', legalName: '', tradeName: '', email: '', phone: '', website: '', street: '', number: '', district: '', city: '', state: '', zip: '', paymentTerms: '', notes: '', active: true, contacts: [] as SupplierContact[] };

const SupplierForm = ({ initial, onSaved, onCancel }: { initial?: Supplier; onSaved?: () => void; onCancel?: () => void }) => {
    const { run } = useSession();
    const nav = useNavigate();
    const [f, setF] = useState(() => initial ? { ...EMPTY, ...initial, cnpj: fmtCnpj(initial.cnpj) } : EMPTY);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF(x => ({ ...x, [k]: v })); setErrors(e => ({ ...e, [k]: '' })); };
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setBusy(true);
        const body = { ...f, contacts: f.contacts.filter(c => c.name.trim()) };
        try {
            const r = initial ? await api.put<Supplier>(`/api/suppliers/${initial.id}`, body) : await api.post<Supplier>('/api/suppliers', body);
            await run(async () => r, initial ? 'Fornecedor atualizado' : 'Fornecedor cadastrado');
            if (initial) onSaved?.(); else nav(`/estoque/fornecedores/${r.id}`, { replace: true });
        } catch (x) {
            if (x instanceof ApiError && x.details && typeof x.details === 'object' && !Array.isArray(x.details)) {
                setErrors(Object.fromEntries(Object.entries(x.details as Record<string, string[] | undefined>).map(([k, v]) => [k, v?.[0] ?? ''])));
            }
            await run(() => Promise.reject(x));
        } finally { setBusy(false); }
    };
    const input = (k: keyof typeof EMPTY, label: string, props: Record<string, unknown> = {}) => (
        <Field label={label} htmlFor={`s-${k}`} error={errors[k]}><input id={`s-${k}`} className="ainput" value={String(f[k] ?? '')} onChange={e => set(k, e.target.value as never)} {...props} /></Field>
    );
    return (
        <form onSubmit={submit}>
            <PageHead title={initial ? `Editar ${initial.tradeName || initial.legalName}` : 'Novo fornecedor'}
                actions={<>{onCancel && <button type="button" className="abtn" onClick={onCancel}>Cancelar</button>}<button className="abtn primary" disabled={busy || f.legalName.trim().length < 2}>{busy ? 'Salvando...' : 'Salvar'}</button></>} />
            <div className="grid-2">
                <section className="card card-pad">
                    <h2>Empresa</h2>
                    {input('legalName', 'Razão social *', { required: true })}
                    <div className="arow">{input('tradeName', 'Nome fantasia')}{input('cnpj', 'CNPJ', { inputMode: 'numeric', placeholder: '00.000.000/0000-00' })}</div>
                    <div className="arow">{input('phone', 'Telefone')}{input('email', 'E-mail', { type: 'email' })}</div>
                    {input('website', 'Site')}
                    {input('paymentTerms', 'Condições de pagamento', { placeholder: 'Ex.: 30/60 dias, boleto' })}
                    <Field label="Observações" htmlFor="s-notes"><textarea id="s-notes" className="atext" rows={3} value={f.notes} onChange={e => set('notes', e.target.value)} /></Field>
                    {initial && <label className="check"><input type="checkbox" checked={f.active} onChange={e => set('active', e.target.checked)} /> Fornecedor ativo</label>}
                </section>
                <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
                    <section className="card card-pad">
                        <h2>Endereço</h2>
                        <div className="arow">{input('zip', 'CEP', { inputMode: 'numeric' })}{input('state', 'UF', { maxLength: 2 })}{input('city', 'Cidade')}</div>
                        <div className="arow">{input('street', 'Rua')}{input('number', 'Número')}</div>
                        {input('district', 'Bairro')}
                    </section>
                    <section className="card card-pad">
                        <h2>Contatos</h2>
                        {f.contacts.map((c, i) => (
                            <div key={i} className="contact-row">
                                <input className="ainput" placeholder="Nome" value={c.name} onChange={e => set('contacts', f.contacts.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} aria-label="Nome do contato" />
                                <input className="ainput" placeholder="Cargo" value={c.role} onChange={e => set('contacts', f.contacts.map((x, j) => j === i ? { ...x, role: e.target.value } : x))} aria-label="Cargo" />
                                <input className="ainput" placeholder="Telefone" value={c.phone} onChange={e => set('contacts', f.contacts.map((x, j) => j === i ? { ...x, phone: e.target.value } : x))} aria-label="Telefone do contato" />
                                <input className="ainput" placeholder="E-mail" value={c.email} onChange={e => set('contacts', f.contacts.map((x, j) => j === i ? { ...x, email: e.target.value } : x))} aria-label="E-mail do contato" />
                                <button type="button" className="abtn icon danger" aria-label="Remover contato" onClick={() => set('contacts', f.contacts.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
                            </div>
                        ))}
                        <button type="button" className="abtn sm" onClick={() => set('contacts', [...f.contacts, { name: '', role: '', email: '', phone: '' }])}><Plus size={14} /> Adicionar contato</button>
                    </section>
                </div>
            </div>
        </form>
    );
};

const SupplierView = ({ s, reload }: { s: Supplier; reload: () => void }) => {
    const { can, run } = useSession();
    const manage = can('suppliers.manage');
    const [editing, setEditing] = useState(false);
    const [tab, setTab] = useState<'produtos' | 'historico' | 'dados'>('produtos');
    const [linking, setLinking] = useState<Supplier['products'][number] | 'new' | null>(null);
    const [unlinking, setUnlinking] = useState<Supplier['products'][number] | null>(null);
    if (editing) return <SupplierForm initial={s} onSaved={() => { setEditing(false); reload(); }} onCancel={() => setEditing(false)} />;
    const total = s.history.filter(h => !h.reversed).reduce((a, h) => a + (h.total ?? 0), 0);
    const address = [[s.street, s.number].filter(Boolean).join(', '), s.district, [s.city, s.state].filter(Boolean).join(' / '), s.zip && `CEP ${s.zip.replace(/^(\d{5})(\d{3})$/, '$1-$2')}`].filter(Boolean).join(' · ');
    return (
        <>
            <PageHead title={s.tradeName || s.legalName} subtitle={<>{s.tradeName && <>{s.legalName} · </>}{fmtCnpj(s.cnpj) || 'sem CNPJ'}{!s.active && <span className="pill">Inativo</span>}</>}
                actions={manage && <button className="abtn" onClick={() => setEditing(true)}><Pencil size={15} /> Editar</button>} />
            <div className="kpis three">
                <div className="card kpi"><small>Produtos fornecidos</small><b>{s.products.length}</b></div>
                <div className="card kpi"><small>Entregas registradas</small><b>{s.history.length}</b>{s.history[0] && <span>última em {fmtDate(s.history[0].createdAt)}</span>}</div>
                <div className="card kpi"><small>Total recebido</small><b>{fmtMoney(total)}</b><span>pelo custo das entradas</span></div>
            </div>
            <div className="tabs" role="tablist">
                {([['produtos', 'Produtos fornecidos'], ['historico', 'Histórico de entregas'], ['dados', 'Dados e contatos']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
            </div>

            {tab === 'produtos' && (
                <section className="card">
                    <div className="card-head"><h2>Produtos fornecidos</h2>{manage && <button className="abtn sm primary" onClick={() => setLinking('new')}><Plus size={14} /> Vincular produto</button>}</div>
                    {s.products.length === 0 ? <Empty title="Nenhum produto vinculado" text="Os produtos aparecem aqui ao lançar uma entrada com este fornecedor, ou vinculando manualmente." /> : (
                        <div className="tbl-wrap"><table className="tbl">
                            <thead><tr><th>Produto</th><th>Código no fornecedor</th><th className="num">Último preço</th><th>Última compra</th><th className="num">Prazo</th><th className="num">Pedido mínimo</th><th></th></tr></thead>
                            <tbody>{s.products.map(p => (
                                <tr key={p.product.id}>
                                    <td><Link to={`/estoque/produtos/${p.product.id}`} className="name">{p.product.name}</Link>{p.preferred && <span className="pill new" style={{ marginLeft: 6 }}><Star size={11} /> preferencial</span>}<small>{p.product.sku}</small></td>
                                    <td className="mono small">{p.supplierSku || '—'}</td>
                                    <td className="num">{p.lastPrice !== null ? `${fmtMoney(p.lastPrice)}/${p.product.unitCode}` : '—'}</td>
                                    <td className="nowrap">{p.lastPurchaseAt ? fmtDate(p.lastPurchaseAt) : '—'}</td>
                                    <td className="num">{p.leadTimeDays !== null ? `${p.leadTimeDays} dia(s)` : '—'}</td>
                                    <td className="num">{p.minOrderQty !== null ? fmtQty(p.minOrderQty, p.product.unitCode) : '—'}</td>
                                    <td>{manage && <div className="row-actions">
                                        <button className="abtn icon sm" aria-label={`Editar vínculo de ${p.product.name}`} onClick={() => setLinking(p)}><Pencil size={14} /></button>
                                        <button className="abtn icon sm danger" aria-label={`Desvincular ${p.product.name}`} onClick={() => setUnlinking(p)}><Trash2 size={14} /></button>
                                    </div>}</td>
                                </tr>
                            ))}</tbody>
                        </table></div>
                    )}
                </section>
            )}

            {tab === 'historico' && (
                <section className="card">
                    <div className="card-head"><h2>Histórico de entregas</h2><Link to={`/estoque/relatorios?r=movements&supplierId=${s.id}`} className="abtn sm">Relatório completo</Link></div>
                    {s.history.length === 0 ? <Empty title="Nenhuma entrega registrada" text="Ao lançar uma entrada de mercadoria, escolha este fornecedor para registrar a entrega e o preço." /> : (
                        <div className="tbl-wrap"><table className="tbl">
                            <thead><tr><th>Data</th><th>Produto</th><th className="num">Quantidade</th><th className="num">Custo unit.</th><th className="num">Total</th><th>Documento</th><th>Local</th><th>Lançado por</th></tr></thead>
                            <tbody>{s.history.map(h => (
                                <tr key={h.id} className={h.reversed ? 'inactive' : ''}>
                                    <td className="nowrap">{fmtDateTime(h.createdAt)}{h.reversed && <small>estornada</small>}</td>
                                    <td><Link to={`/estoque/produtos/${h.product.id}`} className="name">{h.product.name}</Link><small>{h.product.sku}</small></td>
                                    <td className="num">{fmtQty(h.quantity, h.product.unitCode)}</td>
                                    <td className="num">{h.unitCost !== null ? fmtMoney(h.unitCost) : '—'}</td>
                                    <td className="num">{h.total !== null ? fmtMoney(h.total) : '—'}</td>
                                    <td>{h.documentRef ?? '—'}</td><td>{h.location}</td><td>{h.user}</td>
                                </tr>
                            ))}</tbody>
                        </table></div>
                    )}
                </section>
            )}

            {tab === 'dados' && (
                <div className="grid-2">
                    <section className="card card-pad">
                        <h2>Dados</h2>
                        <dl className="kv">
                            <dt>Telefone</dt><dd>{s.phone || '—'}</dd>
                            <dt>E-mail</dt><dd>{s.email ? <a href={`mailto:${s.email}`}>{s.email}</a> : '—'}</dd>
                            <dt>Site</dt><dd>{s.website || '—'}</dd>
                            <dt>Endereço</dt><dd style={{ fontWeight: 400 }}>{address || '—'}</dd>
                            <dt>Pagamento</dt><dd>{s.paymentTerms || '—'}</dd>
                            {s.notes && <><dt>Observações</dt><dd style={{ fontWeight: 400, whiteSpace: 'pre-wrap' }}>{s.notes}</dd></>}
                        </dl>
                    </section>
                    <section className="card card-pad">
                        <h2>Contatos</h2>
                        {s.contacts.length === 0 ? <p className="muted-sm">Nenhum contato cadastrado.</p> : <ul className="contact-list">{s.contacts.map((c, i) => <li key={i}><b>{c.name}</b>{c.role && <span> · {c.role}</span>}<small>{[c.phone, c.email].filter(Boolean).join(' · ')}</small></li>)}</ul>}
                    </section>
                </div>
            )}

            {linking && <LinkModal supplier={s} link={linking === 'new' ? null : linking} onClose={() => setLinking(null)} onDone={() => { setLinking(null); reload(); }} />}
            {unlinking && <Confirm title="Desvincular produto?" danger confirmLabel="Desvincular" onClose={() => setUnlinking(null)}
                onConfirm={async () => { const r = await run(() => api.del(`/api/suppliers/${s.id}/products/${unlinking.product.id}`), 'Produto desvinculado'); setUnlinking(null); if (r) reload(); }}
                text={<>O histórico de entregas continua registrado. Só o vínculo (preço, prazo, código) é removido.</>} />}
        </>
    );
};

const LinkModal = ({ supplier, link, onClose, onDone }: { supplier: Supplier; link: Supplier['products'][number] | null; onClose: () => void; onDone: () => void }) => {
    const { run } = useSession();
    const [product, setProduct] = useState<Product | null>(null);
    const [f, setF] = useState({ supplierSku: link?.supplierSku ?? '', lastPrice: link?.lastPrice?.toString() ?? '', leadTimeDays: link?.leadTimeDays?.toString() ?? '', minOrderQty: link?.minOrderQty?.toString() ?? '', preferred: link?.preferred ?? false, notes: link?.notes ?? '' });
    const productId = link?.product.id ?? product?.id;
    const num = (v: string) => v.trim() === '' ? null : Number(v.replace(',', '.'));
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        const r = await run(() => api.put(`/api/suppliers/${supplier.id}/products`, { productId, supplierSku: f.supplierSku, lastPrice: num(f.lastPrice), leadTimeDays: num(f.leadTimeDays), minOrderQty: num(f.minOrderQty), preferred: f.preferred, notes: f.notes }), 'Vínculo salvo');
        if (r) onDone();
    };
    return (
        <Modal title={link ? `${link.product.name}` : 'Vincular produto'} subtitle={supplier.tradeName || supplier.legalName} onClose={onClose}
            footer={<><button className="abtn" onClick={onClose}>Cancelar</button><button className="abtn primary" form="link-form" disabled={!productId}>Salvar</button></>}>
            <form id="link-form" onSubmit={submit}>
                {!link && <Field label="Produto"><ProductPicker value={product} onChange={setProduct} /></Field>}
                <div className="arow">
                    <Field label="Código no fornecedor" htmlFor="l-sku"><input id="l-sku" className="ainput" value={f.supplierSku} onChange={e => setF({ ...f, supplierSku: e.target.value })} /></Field>
                    <Field label="Preço praticado (R$)" hint="atualiza nas entradas" htmlFor="l-price"><input id="l-price" className="ainput" inputMode="decimal" value={f.lastPrice} onChange={e => setF({ ...f, lastPrice: e.target.value })} /></Field>
                </div>
                <div className="arow">
                    <Field label="Prazo de entrega (dias)" htmlFor="l-lead"><input id="l-lead" className="ainput" inputMode="numeric" value={f.leadTimeDays} onChange={e => setF({ ...f, leadTimeDays: e.target.value.replace(/\D/g, '') })} /></Field>
                    <Field label="Pedido mínimo" htmlFor="l-min"><input id="l-min" className="ainput" inputMode="decimal" value={f.minOrderQty} onChange={e => setF({ ...f, minOrderQty: e.target.value })} /></Field>
                </div>
                <label className="check"><input type="checkbox" checked={f.preferred} onChange={e => setF({ ...f, preferred: e.target.checked })} /> Fornecedor preferencial deste produto</label>
            </form>
        </Modal>
    );
};
