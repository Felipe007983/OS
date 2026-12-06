import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Plus, Users2, FilePlus2 } from 'lucide-react';
import { api, ApiError, fmtDate, fmtDoc, fmtMoney, IE_LABEL, orderNo, qs, SALES_STATUS, type Customer, type CustomerDetail, type CustomerRow, type IeIndicator } from '../api';
import { Async, Empty, Field, PageHead, SearchInput } from '../ui';
import { useDebounced, useFetch } from '../hooks';
import { useSession } from '../session';

export const CustomersPage = () => {
    const { can } = useSession();
    const nav = useNavigate();
    const [search, setSearch] = useState('');
    const [active, setActive] = useState('true');
    const term = useDebounced(search);
    const q = useFetch<CustomerRow[]>(`/api/customers${qs({ search: term, active })}`);
    return (
        <>
            <PageHead title="Clientes" subtitle="Quem compra da Alliança: dados para pedido, nota fiscal e cobrança"
                actions={can('sales.manage') && <Link to="/comercial/clientes/novo" className="abtn primary"><Plus size={16} /> Novo cliente</Link>} />
            <div className="card">
                <div className="filters">
                    <SearchInput value={search} onChange={setSearch} placeholder="Nome, CNPJ/CPF ou cidade" />
                    <select className="aselect" value={active} onChange={e => setActive(e.target.value)} aria-label="Situação"><option value="true">Ativos</option><option value="false">Inativos</option><option value="all">Todos</option></select>
                </div>
                <Async q={q} empty={d => d.length === 0 && <Empty icon={<Users2 size={22} />} title="Nenhum cliente" text={term ? 'Nada encontrado.' : 'Cadastre os clientes para lançar pedidos de venda. Um orçamento do site também pode virar cliente e pedido.'} />}>{list => (
                    <div className="tbl-wrap"><table className="tbl">
                        <thead><tr><th>Cliente</th><th>CNPJ / CPF</th><th>Cidade</th><th>Contato</th><th className="num">Pedidos faturados</th><th>Última compra</th><th className="num">Total comprado</th></tr></thead>
                        <tbody>{list.map(c => (
                            <tr key={c.id} className={`clickable${c.active ? '' : ' inactive'}`} onClick={() => nav(`/comercial/clientes/${c.id}`)}>
                                <td><Link to={`/comercial/clientes/${c.id}`} className="name" onClick={e => e.stopPropagation()}>{c.tradeName || c.name}</Link>{c.tradeName && <small>{c.name}</small>}</td>
                                <td className="nowrap mono small">{fmtDoc(c.document) || <span className="pill warn">sem documento</span>}</td>
                                <td>{[c.city, c.state].filter(Boolean).join(' / ') || '—'}</td>
                                <td>{c.contactName || c.phone || c.email || '—'}{c.contactName && (c.phone || c.email) && <small>{c.phone || c.email}</small>}</td>
                                <td className="num">{c.orders || '—'}</td>
                                <td className="nowrap">{c.lastPurchaseAt ? fmtDate(c.lastPurchaseAt) : '—'}</td>
                                <td className="num">{c.purchased ? fmtMoney(c.purchased) : '—'}</td>
                            </tr>
                        ))}</tbody>
                    </table></div>
                )}</Async>
            </div>
        </>
    );
};

export const CustomerDetailPage = () => {
    const { id } = useParams();
    const isNew = !id || id === 'novo';
    const nav = useNavigate();
    const q = useFetch<CustomerDetail>(isNew ? null : `/api/customers/${id}`);
    return (
        <>
            <Link to="/comercial/clientes" className="back"><ArrowLeft size={15} /> Clientes</Link>
            {isNew
                ? <CustomerForm onSaved={c => nav(`/comercial/clientes/${c.id}`, { replace: true })} />
                : <Async q={q}>{c => <CustomerView key={JSON.stringify(c)} c={c} reload={q.reload} />}</Async>}
        </>
    );
};

const EMPTY = { type: 'PJ' as 'PJ' | 'PF', document: '', name: '', tradeName: '', ieIndicator: 'CONTRIBUINTE' as IeIndicator, ie: '', email: '', phone: '', contactName: '', zip: '', street: '', number: '', complement: '', district: '', city: '', state: '', cityCode: '', notes: '', active: true };

/** Formulário de cliente. Usado na página e, em versão compacta, dentro do pedido de venda. */
export const CustomerForm = ({ initial, prefill, onSaved, onCancel, compact }: { initial?: Customer; prefill?: Partial<typeof EMPTY>; onSaved: (c: Customer) => void; onCancel?: () => void; compact?: boolean }) => {
    const { run } = useSession();
    const [f, setF] = useState(() => initial ? { ...EMPTY, ...initial, document: fmtDoc(initial.document) } : { ...EMPTY, ...prefill });
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF(x => ({ ...x, [k]: v })); setErrors(e => ({ ...e, [k]: '' })); };
    const pj = f.type === 'PJ';
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setBusy(true);
        try {
            const r = initial ? await api.put<Customer>(`/api/customers/${initial.id}`, f) : await api.post<Customer>('/api/customers', f);
            await run(async () => r, initial ? 'Cliente atualizado' : 'Cliente cadastrado');
            onSaved(r);
        } catch (x) {
            if (x instanceof ApiError && x.details && typeof x.details === 'object' && !Array.isArray(x.details)) {
                setErrors(Object.fromEntries(Object.entries(x.details as Record<string, string[] | undefined>).map(([k, v]) => [k, v?.[0] ?? ''])));
            }
            await run(() => Promise.reject(x));
        } finally { setBusy(false); }
    };
    const input = (k: keyof typeof EMPTY, label: string, props: Record<string, unknown> = {}, hint?: string) => (
        <Field label={label} hint={hint} htmlFor={`c-${k}`} error={errors[k]}><input id={`c-${k}`} className="ainput" value={String(f[k] ?? '')} onChange={e => set(k, e.target.value as never)} {...props} /></Field>
    );
    const buttons = <>{onCancel && <button type="button" className="abtn" onClick={onCancel}>Cancelar</button>}<button className="abtn primary" disabled={busy || f.name.trim().length < 2}>{busy ? 'Salvando...' : 'Salvar cliente'}</button></>;
    const company = (
        <section className={compact ? '' : 'card card-pad'}>
            {!compact && <h2>Identificação</h2>}
            <div className="seg" role="radiogroup" aria-label="Tipo de cliente" style={{ marginBottom: 12 }}>
                {(['PJ', 'PF'] as const).map(t => <button type="button" key={t} role="radio" aria-checked={f.type === t} className={f.type === t ? 'on' : ''} onClick={() => { set('type', t); if (t === 'PF') { set('ieIndicator', 'NAO_CONTRIBUINTE'); set('ie', ''); } }}>{t === 'PJ' ? 'Empresa (CNPJ)' : 'Pessoa física (CPF)'}</button>)}
            </div>
            {input('name', pj ? 'Razão social *' : 'Nome completo *', { required: true })}
            <div className="arow">{pj && input('tradeName', 'Nome fantasia')}{input('document', pj ? 'CNPJ' : 'CPF', { inputMode: 'numeric', placeholder: pj ? '00.000.000/0000-00' : '000.000.000-00' }, 'obrigatório para faturar')}</div>
            <div className="arow">
                <Field label="Situação no ICMS" htmlFor="c-ieind"><select id="c-ieind" className="aselect" value={f.ieIndicator} onChange={e => { set('ieIndicator', e.target.value as IeIndicator); if (e.target.value !== 'CONTRIBUINTE') set('ie', ''); }}>
                    {(Object.keys(IE_LABEL) as IeIndicator[]).map(k => <option key={k} value={k}>{IE_LABEL[k]}</option>)}
                </select></Field>
                {f.ieIndicator === 'CONTRIBUINTE' && input('ie', 'Inscrição estadual')}
            </div>
            <div className="arow">{input('contactName', 'Contato')}{input('phone', 'Telefone')}</div>
            {input('email', 'E-mail', { type: 'email' }, 'recebe nota e boleto')}
            {!compact && <Field label="Observações" htmlFor="c-notes"><textarea id="c-notes" className="atext" rows={3} value={f.notes} onChange={e => set('notes', e.target.value)} /></Field>}
            {initial && <label className="check"><input type="checkbox" checked={f.active} onChange={e => set('active', e.target.checked)} /> Cliente ativo</label>}
        </section>
    );
    const address = (
        <section className={compact ? '' : 'card card-pad'}>
            <h2 style={compact ? { fontSize: '.95rem', margin: '14px 0 8px' } : undefined}>Endereço</h2>
            <div className="arow">{input('zip', 'CEP', { inputMode: 'numeric' })}{input('state', 'UF', { maxLength: 2 })}{input('city', 'Cidade')}</div>
            <div className="arow">{input('street', 'Rua')}{input('number', 'Número')}</div>
            <div className="arow">{input('district', 'Bairro')}{input('complement', 'Complemento')}</div>
            {!compact && input('cityCode', 'Código IBGE do município', { inputMode: 'numeric', maxLength: 7 }, 'usado na nota fiscal')}
        </section>
    );
    if (compact) return <form id="customer-form" onSubmit={submit}>{company}{address}<div className="modal-actions-inline">{buttons}</div></form>;
    return (
        <form onSubmit={submit}>
            <PageHead title={initial ? `Editar ${initial.tradeName || initial.name}` : 'Novo cliente'} actions={buttons} />
            <div className="grid-2">{company}{address}</div>
        </form>
    );
};

const CustomerView = ({ c, reload }: { c: CustomerDetail; reload: () => void }) => {
    const { can } = useSession();
    const [editing, setEditing] = useState(false);
    if (editing) return <CustomerForm initial={c} onSaved={() => { setEditing(false); reload(); }} onCancel={() => setEditing(false)} />;
    const invoiced = c.orders.filter(o => o.status === 'FATURADO');
    const total = invoiced.reduce((a, o) => a + o.total, 0);
    const address = [[c.street, c.number].filter(Boolean).join(', '), c.complement, c.district, [c.city, c.state].filter(Boolean).join(' / '), c.zip && `CEP ${c.zip.replace(/^(\d{5})(\d{3})$/, '$1-$2')}`].filter(Boolean).join(' · ');
    return (
        <>
            <PageHead title={c.tradeName || c.name} subtitle={<>{c.tradeName && <>{c.name} · </>}{fmtDoc(c.document) || 'sem CNPJ/CPF'}{!c.active && <span className="pill">Inativo</span>}</>}
                actions={<>
                    {can('sales.manage') && <button className="abtn" onClick={() => setEditing(true)}><Pencil size={15} /> Editar</button>}
                    {can('sales.manage') && c.active && <Link to={`/comercial/vendas/novo?cliente=${c.id}`} className="abtn primary"><FilePlus2 size={15} /> Novo pedido</Link>}
                </>} />
            <div className="kpis three">
                <div className="card kpi"><small>Pedidos faturados</small><b>{invoiced.length}</b>{invoiced[0]?.invoicedAt && <span>último em {fmtDate(invoiced[0].invoicedAt)}</span>}</div>
                <div className="card kpi"><small>Total comprado</small><b>{fmtMoney(total)}</b></div>
                <div className="card kpi"><small>Em aberto</small><b>{c.orders.filter(o => o.status === 'RASCUNHO' || o.status === 'APROVADO').length}</b><span>rascunhos e aprovados</span></div>
            </div>
            <div className="grid-2">
                <section className="card">
                    <div className="card-head"><h2>Pedidos</h2></div>
                    {c.orders.length === 0 ? <div className="empty-row">Nenhum pedido ainda.</div> : (
                        <table className="tbl"><tbody>{c.orders.map(o => (
                            <tr key={o.id}>
                                <td><Link to={`/comercial/vendas/${o.id}`} className="name">{orderNo(o.id)}</Link><small>{fmtDate(o.invoicedAt ?? o.createdAt)}</small></td>
                                <td><span className={`pill ${SALES_STATUS[o.status].pill}`}>{SALES_STATUS[o.status].label}</span></td>
                                <td className="num">{fmtMoney(o.total)}</td>
                            </tr>
                        ))}</tbody></table>
                    )}
                </section>
                <section className="card card-pad">
                    <h2>Dados</h2>
                    <dl className="kv">
                        <dt>ICMS</dt><dd>{IE_LABEL[c.ieIndicator]}{c.ie && ` · IE ${c.ie}`}</dd>
                        <dt>Contato</dt><dd>{c.contactName || '—'}</dd>
                        <dt>Telefone</dt><dd>{c.phone || '—'}</dd>
                        <dt>E-mail</dt><dd>{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : '—'}</dd>
                        <dt>Endereço</dt><dd style={{ fontWeight: 400 }}>{address || '—'}</dd>
                        {c.cityCode && <><dt>IBGE</dt><dd>{c.cityCode}</dd></>}
                        {c.notes && <><dt>Observações</dt><dd style={{ fontWeight: 400, whiteSpace: 'pre-wrap' }}>{c.notes}</dd></>}
                    </dl>
                </section>
            </div>
        </>
    );
};
