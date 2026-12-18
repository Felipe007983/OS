import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { useSite } from '../context/SiteContext';
import { ProductTile } from '../components/ProductTile';
import { PageIntro } from '../components/PageIntro';
import { WhatsIcon } from '../components/Brand';
import { plural } from '../lib/format';
import { useTitle } from '../lib/useTitle';

const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const CatalogPage = () => {
    const { products, categories, categoryInfo, waLink, settings } = useSite();
    const [params, setParams] = useSearchParams();
    const urlQ = params.get('busca') ?? '';
    const [q, setQ] = useState(urlQ);
    // Busca feita no cabeçalho com o catálogo já aberto: acompanha o novo termo
    const [lastUrlQ, setLastUrlQ] = useState(urlQ);
    if (urlQ !== lastUrlQ) { setLastUrlQ(urlQ); setQ(urlQ); }
    // "cat" é o parâmetro do site anterior: links antigos continuam funcionando
    const selected = params.get('linha') ?? params.get('cat') ?? 'all';
    const info = selected !== 'all' ? categoryInfo(selected) : undefined;
    useTitle(info ? info.label : 'Catálogo');

    const lines = categories.filter(c => products.some(p => p.category === c.key));
    const extra = Array.from(new Set(products.map(p => p.category))).filter(k => k && !categoryInfo(k));

    const filtered = useMemo(() => {
        const term = normalize(q.trim());
        return products
            .filter(p => selected === 'all' || p.category === selected)
            .filter(p => !term || normalize(`${p.name} ${p.category} ${p.description} ${p.ca ?? ''} ${p.code ?? ''}`).includes(term));
    }, [products, selected, q]);

    const setLine = (key: string) => setParams(key === 'all' ? {} : { linha: key }, { replace: true });

    const lineButton = (k: string, label: string, n: number) => (
        <button key={k} className={`filter-item${selected === k ? ' on' : ''}`} onClick={() => setLine(k)} aria-pressed={selected === k}>
            <span className="filter-label">{label}</span>
            <span className="filter-n mono">{n}</span>
        </button>
    );

    return (
        <>
            <PageIntro crumbs={info ? [{ to: '/produtos', label: 'Catálogo' }, { label: info.label }] : [{ label: 'Catálogo' }]} title={info ? info.label : 'Catálogo de produtos'}>
                <p className="lead">{info ? info.description : 'EPIs, uniformes e itens de apoio ao campo. Adicione os produtos ao orçamento e envie a lista para o comercial.'}</p>
            </PageIntro>

            <section className="catalog">
                <div className="wrap catalog-grid">
                    <aside className="catalog-filters" aria-label="Linhas de produto">
                        <p className="eyebrow">Linhas</p>
                        <div className="filter-list" role="group">
                            {lineButton('all', 'Todos os produtos', products.length)}
                            {lines.map(c => lineButton(c.key, c.label, products.filter(p => p.category === c.key).length))}
                            {extra.map(k => lineButton(k, k, products.filter(p => p.category === k).length))}
                        </div>
                    </aside>

                    <div className="catalog-main">
                        <div className="catalog-toolbar">
                            <label className="search-field">
                                <Search size={18} aria-hidden="true" />
                                <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por nome, CA ou código" aria-label="Buscar produto" type="search" />
                                {q && <button onClick={() => setQ('')} aria-label="Limpar busca"><X size={16} /></button>}
                            </label>
                            <p className="catalog-count mono" aria-live="polite">{plural(filtered.length, 'produto', 'produtos')}</p>
                        </div>

                        {filtered.length > 0 ? (
                            <div className="tile-grid tile-grid-3">
                                {filtered.map(p => <ProductTile key={p.id} product={p} />)}
                            </div>
                        ) : (
                            <div className="empty-state">
                                <p className="h-lg">Nenhum produto encontrado.</p>
                                <p className="muted">Trabalhamos com outros modelos e tamanhos além do catálogo. Pergunte ao comercial.</p>
                                {settings.whatsapp && (
                                    <a href={waLink(`Olá! Procuro: ${q || 'um EPI específico'}`)} target="_blank" rel="noreferrer" className="btn btn-primary"><WhatsIcon /> Perguntar no WhatsApp</a>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </section>
        </>
    );
};
