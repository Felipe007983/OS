import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Package, Plus } from 'lucide-react';
import { api, fmtMoney, fmtQty, KIND_LABELS, qs, STATUS_LABEL, STATUS_PILL, type Category, type Product, type ProductKind, type StockStatus } from '../api';
import { Async, Empty, PageHead, SearchInput } from '../ui';
import { useDebounced, useFetch } from '../hooks';
import { useSession } from '../session';
import { ProductVisual } from '@product-art/ProductVisual';
import { toVisual } from '../visual';

export const ProductsPage = () => {
    const { can, run } = useSession();
    const [params, setParams] = useSearchParams();
    const [search, setSearch] = useState(params.get('busca') ?? '');
    const term = useDebounced(search);
    const status = (params.get('status') ?? '') as StockStatus | '';
    const categoryId = params.get('categoria') ?? '';
    const kind = (params.get('tipo') ?? '') as ProductKind | '';
    const active = params.get('ativos') ?? 'true';
    const set = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }); };

    const cats = useFetch<Category[]>('/api/catalog/categories');
    const q = useFetch<Product[]>(`/api/products${qs({ search: term, stockStatus: status, categoryId, kind, active })}`);

    const toggle = async (p: Product, field: 'siteVisible' | 'active') => {
        const r = await run(() => api.patch<Product>(`/api/products/${p.id}`, { [field]: !p[field] }), field === 'siteVisible' ? (p.siteVisible ? 'Produto oculto do site' : 'Produto visível no site') : (p.active ? 'Produto inativado' : 'Produto ativado'));
        if (r) q.setData(d => d?.map(x => (x.id === r.id ? r : x)) ?? d);
    };

    return (
        <>
            <PageHead
                title="Produtos"
                subtitle="Cadastro, saldo e situação de cada item"
                actions={can('products.manage') && <Link to="/estoque/produtos/novo" className="abtn primary"><Plus size={16} /> Novo produto</Link>}
            />
            <div className="card">
                <div className="filters">
                    <SearchInput value={search} onChange={setSearch} placeholder="Nome, SKU, CA ou código de barras" />
                    <select className="aselect" value={categoryId} onChange={e => set('categoria', e.target.value)} aria-label="Categoria">
                        <option value="">Todas as categorias</option>
                        {cats.data?.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                    </select>
                    <select className="aselect" value={kind} onChange={e => set('tipo', e.target.value)} aria-label="Tipo">
                        <option value="">Todos os tipos</option>
                        {Object.entries(KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                    <select className="aselect" value={status} onChange={e => set('status', e.target.value)} aria-label="Situação do estoque">
                        <option value="">Qualquer saldo</option>
                        {Object.entries(STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                    <select className="aselect" value={active} onChange={e => set('ativos', e.target.value === 'true' ? '' : e.target.value)} aria-label="Ativos">
                        <option value="true">Ativos</option>
                        <option value="false">Inativos</option>
                        <option value="all">Ativos e inativos</option>
                    </select>
                </div>
                <Async q={q} empty={d => d.length === 0 && (
                    <Empty icon={<Package size={22} />} title="Nenhum produto encontrado" text={search || status || categoryId || kind ? 'Ajuste a busca ou os filtros.' : 'Cadastre o primeiro produto.'} />
                )}>{list => (
                    <div className="tbl-wrap">
                        <table className="tbl">
                            <thead><tr>
                                <th style={{ width: 52 }}></th><th>Produto</th><th>Categoria</th>
                                <th className="num">Saldo</th><th className="num">Mínimo</th><th>Situação</th>
                                <th className="num">Custo</th><th className="num">Preço</th>
                                {can('products.manage') && <><th>No site</th><th>Ativo</th></>}
                            </tr></thead>
                            <tbody>{list.map(p => (
                                <tr key={p.id} className={p.active ? '' : 'inactive'}>
                                    <td><div className="thumb"><ProductVisual product={toVisual(p)} size="sm" /></div></td>
                                    <td><Link to={`/estoque/produtos/${p.id}`} className="name">{p.name}</Link><small>{[p.sku, p.ca && `CA ${p.ca}`, KIND_LABELS[p.kind]].filter(Boolean).join(' · ')}</small></td>
                                    <td>{p.category?.label ?? '—'}</td>
                                    <td className="num"><b>{fmtQty(p.stock.quantity)}</b> <span className="unit">{p.unitCode}</span>{p.stock.reserved > 0 && <small>{fmtQty(p.stock.reserved)} reservado</small>}</td>
                                    <td className="num">{p.minStock ? fmtQty(p.minStock) : '—'}</td>
                                    <td><span className={`pill ${STATUS_PILL[p.stock.status]}`}>{STATUS_LABEL[p.stock.status]}</span></td>
                                    <td className="num">{p.cost ? fmtMoney(p.cost) : '—'}</td>
                                    <td className="num">{p.price ? fmtMoney(p.price) : <span className="muted-sm">sob consulta</span>}</td>
                                    {can('products.manage') && <>
                                        <td><button className={`switch${p.siteVisible ? ' on' : ''}`} role="switch" aria-checked={p.siteVisible} aria-label={`Mostrar ${p.name} no site`} onClick={() => toggle(p, 'siteVisible')} /></td>
                                        <td><button className={`switch${p.active ? ' on' : ''}`} role="switch" aria-checked={p.active} aria-label={`${p.name} ativo`} onClick={() => toggle(p, 'active')} /></td>
                                    </>}
                                </tr>
                            ))}</tbody>
                        </table>
                    </div>
                )}</Async>
            </div>
        </>
    );
};
