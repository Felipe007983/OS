import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, FilePlus2, Inbox } from 'lucide-react';
import { api, fmtDateTime, orderNo, qs, type Quote, type QuoteStatus } from '../api';
import { Async, Empty, PageHead } from '../ui';
import { useFetch } from '../hooks';
import { useSession } from '../session';
import { useToast } from '../../../context/ToastContext';

const STATUS: Record<QuoteStatus, { label: string; pill: string }> = {
    NOVO: { label: 'Novo', pill: 'new' }, EM_ANDAMENTO: { label: 'Em andamento', pill: 'warn' }, RESPONDIDO: { label: 'Respondido', pill: 'ok' }, ARQUIVADO: { label: 'Arquivado', pill: '' },
};

export const QuotesPage = () => {
    const { can, run } = useSession();
    const { addToast } = useToast();
    const [filter, setFilter] = useState<QuoteStatus | ''>('');
    const q = useFetch<Quote[]>(`/api/site/quotes${qs({ status: filter })}`);

    const setStatus = async (quote: Quote, status: QuoteStatus) => {
        const r = await run(() => api.patch<Quote>(`/api/site/quotes/${quote.id}`, { status }));
        if (r) q.setData(d => (filter && r.status !== filter) || (!filter && r.status === 'ARQUIVADO') ? d?.filter(x => x.id !== r.id) ?? d : d?.map(x => (x.id === r.id ? r : x)) ?? d);
    };
    const copy = (x: Quote) => {
        const txt = [`Orçamento #${x.id} · ${fmtDateTime(x.createdAt)}`, [x.name, x.company, x.city].filter(Boolean).join(' / '), '', ...x.items.map(i => `${i.qty} un. ${i.name}`), x.notes ? `\nObs.: ${x.notes}` : ''].join('\n');
        navigator.clipboard?.writeText(txt).then(() => addToast('Lista copiada', 'success')).catch(() => addToast('Não foi possível copiar', 'error'));
    };

    return (
        <>
            <PageHead title="Orçamentos" subtitle="Pedidos enviados pela página de orçamento do site. A conversa continua no WhatsApp."
                actions={<select className="aselect" value={filter} onChange={e => setFilter(e.target.value as QuoteStatus | '')} aria-label="Situação">
                    <option value="">Abertos (sem arquivados)</option>
                    {(Object.keys(STATUS) as QuoteStatus[]).map(s => <option key={s} value={s}>{STATUS[s].label}</option>)}
                </select>} />
            <div className="card">
                <Async q={q} empty={d => d.length === 0 && <Empty icon={<Inbox size={22} />} title="Nenhum orçamento aqui" text="Quando um cliente enviar a lista pelo site, ela aparece nesta tela." />}>{list => (
                    <>{list.map(x => (
                        <div key={x.id} className="qcard">
                            <div>
                                <div className="qhead"><b>#{x.id} · {x.name || 'Sem nome'}</b><span className={`pill ${STATUS[x.status].pill}`}>{STATUS[x.status].label}</span></div>
                                <div className="meta">{fmtDateTime(x.createdAt)}{x.company && ` · ${x.company}`}{x.city && ` · ${x.city}`}</div>
                                <ul>{x.items.map((i, k) => <li key={k}>{i.qty} un. {i.name}</li>)}</ul>
                                {x.notes && <div className="obs">{x.notes}</div>}
                            </div>
                            <div className="toolbar" style={{ alignItems: 'flex-start' }}>
                                {can('quotes.manage') && <select className="aselect" style={{ width: 160 }} value={x.status} onChange={e => setStatus(x, e.target.value as QuoteStatus)} aria-label={`Situação do orçamento ${x.id}`}>
                                    {(Object.keys(STATUS) as QuoteStatus[]).map(s => <option key={s} value={s}>{STATUS[s].label}</option>)}
                                </select>}
                                <button className="abtn icon" title="Copiar lista" aria-label="Copiar lista" onClick={() => copy(x)}><Copy size={15} /></button>
                                {x.order ? <Link to={`/comercial/vendas/${x.order.id}`} className="abtn">Pedido {orderNo(x.order.id)}</Link>
                                    : can('sales.manage') && x.status !== 'ARQUIVADO' && <Link to={`/comercial/vendas/novo?orcamento=${x.id}`} className="abtn primary"><FilePlus2 size={15} /> Criar pedido</Link>}
                            </div>
                        </div>
                    ))}</>
                )}</Async>
            </div>
        </>
    );
};
