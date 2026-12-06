import { useState } from 'react';
import { api, ApiError, type Product } from '../api';
import { Async, PageHead } from '../ui';
import { useFetch } from '../hooks';
import { useSession } from '../session';
import type { SiteSettings } from '../site-types';

export const SettingsPage = () => {
    const q = useFetch<SiteSettings>('/api/site/settings');
    const products = useFetch<Product[]>('/api/products?active=true');
    return <Async q={q}>{s => <Form key="f" initial={s} products={(products.data ?? []).filter(p => p.siteVisible)} />}</Async>;
};

const Form = ({ initial, products }: { initial: SiteSettings; products: Product[] }) => {
    const { run } = useSession();
    const [s, setS] = useState<SiteSettings>(initial);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const set = <K extends keyof SiteSettings>(k: K, v: SiteSettings[K]) => { setS(x => ({ ...x, [k]: v })); setErrors(e => ({ ...e, [k]: '' })); };
    const toggleFeatured = (id: number) => set('featuredIds', s.featuredIds.includes(id) ? s.featuredIds.filter(x => x !== id) : [...s.featuredIds, id].slice(0, 8));
    const dirty = JSON.stringify(s) !== JSON.stringify(initial);

    const save = async () => {
        setBusy(true);
        try {
            await api.put('/api/site/settings', s);
            await run(async () => true, 'Configurações do site salvas');
        } catch (x) {
            if (x instanceof ApiError && x.details) setErrors(Object.fromEntries(Object.entries(x.details as Record<string, string[]>).map(([k, v]) => [k, v?.[0] ?? ''])));
            await run(() => Promise.reject(x));
        } finally { setBusy(false); }
    };

    const field = (k: keyof SiteSettings, label: string, hint?: string, long = false) => (
        <div className={`afield${errors[k] ? ' has-error' : ''}`}>
            <label htmlFor={k}>{label} {hint && <span className="hint">{hint}</span>}</label>
            {long
                ? <textarea id={k} className="atext" rows={3} value={String(s[k] ?? '')} onChange={e => set(k, e.target.value as never)} />
                : <input id={k} className="ainput" value={String(s[k] ?? '')} onChange={e => set(k, e.target.value as never)} />}
            {errors[k] && <span className="field-error">{errors[k]}</span>}
        </div>
    );

    return (
        <>
            <PageHead title="Configurações do site" subtitle="Contato e textos exibidos no site público"
                actions={<button className="abtn primary" onClick={save} disabled={busy || !dirty}>{busy ? 'Salvando...' : 'Salvar'}</button>} />
            <div className="grid-2">
                <section className="card card-pad">
                    <h2>Contato</h2>
                    {field('companyName', 'Nome da empresa')}
                    {field('phoneDisplay', 'Telefone exibido', 'como aparece no site')}
                    {field('whatsapp', 'WhatsApp', 'só números, com 55 e DDD')}
                    {field('contactName', 'Nome do atendente')}
                    {field('city', 'Cidade')}
                    {field('instagram', 'Instagram', 'endereço completo, ou vazio para esconder')}
                </section>
                <section className="card card-pad">
                    <h2>Topo da página inicial</h2>
                    {field('heroLabel', 'Linha pequena acima do título')}
                    <div className="arow">
                        {field('heroTitle', 'Título')}
                        {field('heroHighlight', 'Final destacado', 'em amarelo')}
                    </div>
                    {field('heroSubtitle', 'Texto de apoio', undefined, true)}
                    <div className="afield"><label htmlFor="hp">Produto em destaque no topo</label>
                        <select id="hp" className="aselect" value={s.heroProductId} onChange={e => set('heroProductId', Number(e.target.value))}>
                            {products.filter(p => p.art).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                    </div>
                </section>
            </div>
            <section className="card card-pad" style={{ marginTop: 16 }}>
                <h2>Produtos mais pedidos <span className="muted-sm">({s.featuredIds.length} de até 8, na ordem em que foram marcados)</span></h2>
                <div className="parts-list">
                    {products.map(p => <label key={p.id} className="check" style={{ minWidth: 260 }}><input type="checkbox" checked={s.featuredIds.includes(p.id)} onChange={() => toggleFeatured(p.id)} /> {p.name}</label>)}
                </div>
            </section>
            <section className="card card-pad" style={{ marginTop: 16 }}>
                <h2>Estoque no site</h2>
                <label className="check"><input type="checkbox" checked={s.showStock} onChange={e => set('showStock', e.target.checked)} /> Mostrar na página do produto se o item está disponível ou sob encomenda</label>
            </section>
        </>
    );
};
