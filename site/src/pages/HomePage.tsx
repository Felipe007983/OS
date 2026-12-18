import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, Check, ClipboardList, Factory, Minus, PackageCheck, Plus, Users } from 'lucide-react';
import { useSite } from '../context/SiteContext';
import { useCart } from '../context/CartContext';
import { ProductTile } from '../components/ProductTile';
import { ProductPhoto } from '../components/ProductPhoto';
import { WhatsIcon } from '../components/Brand';
import { plural, telHref } from '../lib/format';
import { coverPhoto } from '../lib/photos';
import { useTitle } from '../lib/useTitle';
import type { Product } from '../data/products';

/** Kits por atividade: produtos que cada trabalhador da frente costuma usar. */
const KITS = [
    { key: 'costal', label: 'Aplicação costal', text: 'Para quem prepara a calda e aplica com bomba costal.', ids: [1, 11, 22, 18] },
    { key: 'trator', label: 'Tratorizado e avião', text: 'Operador de pulverizador, piloto agrícola e equipe de pista.', ids: [4, 2, 16, 23] },
    { key: 'rocada', label: 'Roçada e lida com gado', text: 'Roçada, cerca, curral e manejo, onde tem cobra, espinho e ferramenta de corte.', ids: [19, 18, 20, 13] },
    { key: 'colheita', label: 'Colheita e usina', text: 'Turno de colheita, corte de cana e operação de máquina.', ids: [5, 7, 8, 14] },
    { key: 'apicultura', label: 'Apicultura', text: 'Manejo de colmeias e coleta de mel.', ids: [6, 18] },
];

const BENEFITS = [
    { icon: Factory, t: 'Direto da fábrica', d: 'Compra em quantidade sem intermediário' },
    { icon: BadgeCheck, t: 'EPI com CA', d: 'Número do CA informado em cada ficha' },
    { icon: PackageCheck, t: 'Pronta entrega', d: 'Itens de linha com estoque para envio' },
    { icon: WhatsIcon, t: 'Orçamento no WhatsApp', d: 'Resposta com preço e prazo de entrega' },
];

const NR31 = [
    'EPI fornecido ao trabalhador sem custo, adequado ao risco da função',
    'Vestimenta de aplicação trocada conforme a vida útil do tecido',
    'Instalação sanitária nas frentes de trabalho',
    'Equipamento com Certificado de Aprovação (CA) válido',
];

const STEPS = [
    { t: 'Monte a lista', d: 'Escolha os produtos ou um kit pronto e informe as quantidades. Se preferir, mande a lista direto pelo WhatsApp.' },
    { t: 'Envie para o comercial', d: 'A lista chega pronta, com nome, quantidade e número de CA de cada item.' },
    { t: 'Receba a proposta', d: 'Respondemos com preço, disponibilidade e prazo de entrega para o seu pedido.' },
];

export const HomePage = () => {
    useTitle();
    const { products, settings, waLink, categories, categoryInfo } = useSite();
    const { addToCart } = useCart();
    const byId = (id: number) => products.find(p => p.id === id);
    const lines = categories.filter(c => products.some(p => p.category === c.key));
    const featured = settings.featuredIds.map(byId).filter((p): p is Product => !!p);
    const countOf = (key: string) => products.filter(p => p.category === key).length;
    const lineCover = (key: string) => products.find(p => p.category === key && coverPhoto(p));

    // Banners: produto em destaque, foto de equipe em campo e a barraca sanitária
    const heroProduct = byId(settings.heroProductId) ?? products[0];
    const team = byId(4) ?? heroProduct;
    const tent = products.find(p => p.category === 'Campo' && coverPhoto(p));

    // Vitrine por abas
    const [shelf, setShelf] = useState(lines[0]?.key ?? '');
    const shelfItems = products.filter(p => p.category === shelf).slice(0, 4);

    // Montador de kit
    const kits = useMemo(() => KITS.map(k => ({ ...k, items: k.ids.map(byId).filter((p): p is Product => !!p) })).filter(k => k.items.length > 0),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [products]);
    const [kitKey, setKitKey] = useState(KITS[0].key);
    const kit = kits.find(k => k.key === kitKey) ?? kits[0];
    const [off, setOff] = useState<number[]>([]);
    const [people, setPeople] = useState(10);
    const [kitAdded, setKitAdded] = useState(false);
    const chosen = kit ? kit.items.filter(p => !off.includes(p.id)) : [];
    const pickKit = (key: string) => { setKitKey(key); setOff([]); setKitAdded(false); };
    const toggle = (id: number) => { setKitAdded(false); setOff(o => (o.includes(id) ? o.filter(x => x !== id) : [...o, id])); };
    const addKit = () => { chosen.forEach(p => addToCart(p, people)); setKitAdded(true); };

    return (
        <>
            {/* ---------------------------------------------------------------- Banners */}
            <section className="banners" aria-label="Destaques">
                <div className="wrap banners-grid">
                    <div className="banner-main">
                        <div className="banner-copy">
                            <p className="eyebrow">{settings.heroLabel}</p>
                            <h1 className="display">
                                {settings.heroTitle} {settings.heroHighlight && <span className="mark">{settings.heroHighlight}</span>}
                            </h1>
                            <p className="lead">{settings.heroSubtitle}</p>
                            <div className="hero-actions btn-stack-sm">
                                <Link to="/produtos" className="btn btn-signal">Ver catálogo <ArrowRight size={18} /></Link>
                                {settings.whatsapp && (
                                    <a href={waLink()} target="_blank" rel="noreferrer" className="btn btn-wa"><WhatsIcon /> Orçamento no WhatsApp</a>
                                )}
                            </div>
                        </div>
                        {team && (
                            <Link to={`/produtos/${team.id}`} className="banner-photo" aria-label={`Ver ${team.name}`}>
                                <ProductPhoto product={team} eager />
                                <span className="banner-caption">{team.name}</span>
                            </Link>
                        )}
                    </div>

                    <div className="banner-side">
                        {heroProduct && (
                            <Link to={`/produtos/${heroProduct.id}`} className="banner-card is-yellow">
                                <span className="banner-card-text">
                                    <small>{heroProduct.ca ? `CA ${heroProduct.ca}` : 'Mais vendido'}</small>
                                    <b>{heroProduct.name}</b>
                                    <span className="banner-card-go">Ver produto <ArrowRight size={16} /></span>
                                </span>
                                <ProductPhoto product={heroProduct} eager />
                            </Link>
                        )}
                        {tent && (
                            <Link to={`/produtos/${tent.id}`} className="banner-card is-blue">
                                <span className="banner-card-text">
                                    <small>NR-31 · Frente de trabalho</small>
                                    <b>{tent.name}</b>
                                    <span className="banner-card-go">Ver produto <ArrowRight size={16} /></span>
                                </span>
                                <ProductPhoto product={tent} eager />
                            </Link>
                        )}
                    </div>
                </div>
            </section>

            {/* ---------------------------------------------------------------- Benefícios */}
            <section className="benefits" aria-label="Vantagens">
                <ul className="wrap benefits-list">
                    {BENEFITS.map(b => {
                        const Icon = b.icon;
                        return (
                            <li key={b.t}>
                                <span className="benefit-ico" aria-hidden="true"><Icon size={26} /></span>
                                <span><b>{b.t}</b><small>{b.d}</small></span>
                            </li>
                        );
                    })}
                </ul>
            </section>

            {/* ---------------------------------------------------------------- Linhas */}
            <section className="section-sm" aria-labelledby="linhas-titulo">
                <div className="wrap">
                    <header className="row-head">
                        <h2 id="linhas-titulo" className="h-lg">Compre por linha</h2>
                        <Link to="/produtos" className="link-arrow">Ver todos os {products.length} produtos <ArrowRight size={15} /></Link>
                    </header>
                    <ul className="line-strip">
                        {lines.map(c => {
                            const cover = lineCover(c.key);
                            return (
                                <li key={c.key}>
                                    <Link to={`/produtos?linha=${encodeURIComponent(c.key)}`}>
                                        {cover ? <ProductPhoto product={cover} className="line-ph" /> : <span className="ph line-ph" />}
                                        <b>{c.label}</b>
                                        <small>{plural(countOf(c.key), 'item', 'itens')}</small>
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            </section>

            {/* ---------------------------------------------------------------- Vitrine por abas */}
            <section className="section-sm shelf-sec" aria-labelledby="vitrine-titulo">
                <div className="wrap">
                    <header className="row-head">
                        <h2 id="vitrine-titulo" className="h-lg">Encontre a proteção que você precisa</h2>
                        <Link to={`/produtos?linha=${encodeURIComponent(shelf)}`} className="link-arrow">Ver toda a linha <ArrowRight size={15} /></Link>
                    </header>
                    <div className="tabs" role="tablist" aria-label="Linhas de produto">
                        {lines.map(c => (
                            <button key={c.key} role="tab" aria-selected={shelf === c.key} className={shelf === c.key ? 'on' : ''} onClick={() => setShelf(c.key)}>
                                {c.short}
                            </button>
                        ))}
                    </div>
                    <div className="tile-grid" role="tabpanel">
                        {shelfItems.map(p => <ProductTile key={p.id} product={p} />)}
                    </div>
                </div>
            </section>

            {/* ---------------------------------------------------------------- Kit por atividade */}
            {kit && (
                <section className="section kit-sec on-dark" aria-labelledby="kit-titulo">
                    <div className="wrap">
                        <header className="sec-head">
                            <div>
                                <p className="eyebrow">Kit por atividade</p>
                                <h2 id="kit-titulo" className="h-xl">Monte o kit da <span className="mark">sua equipe</span></h2>
                            </div>
                            <div className="sec-head-aside">
                                <p>Escolha a atividade, tire o que já tem, informe quantas pessoas e mande tudo para o orçamento de uma vez.</p>
                            </div>
                        </header>

                        <div className="kit">
                            <div className="kit-tabs" role="tablist" aria-label="Atividade">
                                {kits.map(k => (
                                    <button key={k.key} role="tab" aria-selected={k.key === kit.key} className={k.key === kit.key ? 'on' : ''} onClick={() => pickKit(k.key)}>
                                        {k.label}
                                    </button>
                                ))}
                            </div>

                            <div className="kit-body" role="tabpanel">
                                <p className="kit-text">{kit.text}</p>
                                <ul className="kit-items">
                                    {kit.items.map(p => {
                                        const on = !off.includes(p.id);
                                        return (
                                            <li key={p.id} className={on ? 'on' : ''}>
                                                <label>
                                                    <input type="checkbox" checked={on} onChange={() => toggle(p.id)} />
                                                    <span className="kit-check" aria-hidden="true"><Check size={16} strokeWidth={3} /></span>
                                                    <ProductPhoto product={p} className="kit-ph" />
                                                    <span className="kit-name">
                                                        <small>{[categoryInfo(p.category)?.short, p.ca && `CA ${p.ca}`].filter(Boolean).join(' · ')}</small>
                                                        <b>{p.name}</b>
                                                    </span>
                                                </label>
                                            </li>
                                        );
                                    })}
                                </ul>

                                <div className="kit-foot">
                                    <div className="kit-people">
                                        <span><Users size={18} aria-hidden="true" /> Pessoas na equipe</span>
                                        <div className="qty">
                                            <button type="button" onClick={() => setPeople(n => Math.max(1, n - 1))} disabled={people <= 1} aria-label="Menos"><Minus size={16} /></button>
                                            <input type="number" min={1} value={people} onChange={e => setPeople(Math.max(1, Number(e.target.value) || 1))} aria-label="Pessoas na equipe" />
                                            <button type="button" onClick={() => setPeople(n => n + 1)} aria-label="Mais"><Plus size={16} /></button>
                                        </div>
                                    </div>
                                    {kitAdded ? (
                                        <Link to="/orcamento" className="btn btn-signal"><Check size={18} /> Kit no orçamento · Revisar e enviar</Link>
                                    ) : (
                                        <button className="btn btn-signal" onClick={addKit} disabled={chosen.length === 0}>
                                            <ClipboardList size={18} /> Adicionar {plural(chosen.length, 'item', 'itens')} × {people} ao orçamento
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
            )}

            {/* ---------------------------------------------------------------- Mais pedidos */}
            {featured.length > 0 && (
                <section className="section-sm" aria-labelledby="destaques-titulo">
                    <div className="wrap">
                        <header className="row-head">
                            <h2 id="destaques-titulo" className="h-lg">Os mais pedidos no campo</h2>
                            <Link to="/produtos" className="link-arrow">Ver catálogo <ArrowRight size={15} /></Link>
                        </header>
                        <div className="tile-grid">
                            {featured.map(p => <ProductTile key={p.id} product={p} />)}
                        </div>
                    </div>
                </section>
            )}

            {/* ---------------------------------------------------------------- NR-31 */}
            <section className="nr31" aria-labelledby="nr31-titulo">
                <div className="wrap nr31-grid">
                    <div className="nr31-copy">
                        <p className="nr31-tag">Norma Regulamentadora 31</p>
                        <h2 id="nr31-titulo" className="h-xl">Sua fazenda em dia com a NR-31</h2>
                        <p className="nr31-lead">A NR-31 é a norma de segurança do trabalho rural. Ela cobra do empregador, entre outras coisas:</p>
                        <ul className="nr31-list">
                            {NR31.map(t => <li key={t}><Check size={20} strokeWidth={3} aria-hidden="true" />{t}</li>)}
                        </ul>
                        <div className="btn-stack-sm nr31-actions">
                            {settings.whatsapp && (
                                <a href={waLink('Olá! Quero ajuda para montar os EPIs da minha equipe conforme a NR-31.')} target="_blank" rel="noreferrer" className="btn btn-primary">
                                    <WhatsIcon /> Falar com o comercial
                                </a>
                            )}
                            <Link to="/produtos?linha=Campo" className="btn btn-line">Barracas sanitárias</Link>
                        </div>
                    </div>
                    {tent && <ProductPhoto product={tent} className="nr31-photo" />}
                </div>
            </section>

            {/* ---------------------------------------------------------------- Como comprar */}
            <section className="section buy-sec" aria-labelledby="processo-titulo">
                <div className="wrap">
                    <header className="sec-head">
                        <div>
                            <p className="eyebrow">Como comprar</p>
                            <h2 id="processo-titulo" className="h-xl">Compra por orçamento, sem enrolação</h2>
                        </div>
                        <div className="sec-head-aside">
                            <p>O preço depende da quantidade. Por isso a gente responde cada pedido com o valor fechado para a sua equipe.</p>
                        </div>
                    </header>
                    <ol className="steps">
                        {STEPS.map((s, i) => (
                            <li key={s.t}>
                                <span className="step-n" aria-hidden="true">{i + 1}</span>
                                <h3>{s.t}</h3>
                                <p>{s.d}</p>
                            </li>
                        ))}
                    </ol>
                </div>
            </section>

            {/* ---------------------------------------------------------------- Contato */}
            <section className="contact-band on-dark" aria-labelledby="contato-titulo">
                <div className="wrap contact-band-grid">
                    <div>
                        <p className="eyebrow">Fale com o comercial</p>
                        <h2 id="contato-titulo" className="h-xl">Precisa equipar <span className="mark">sua equipe?</span></h2>
                        <p className="lead">Mande os itens e as quantidades. Respondemos com preço e prazo de entrega.</p>
                    </div>
                    <div className="contact-card">
                        <dl>
                            {settings.contactName && <div><dt>Comercial</dt><dd>{settings.contactName}</dd></div>}
                            {settings.phoneDisplay && settings.whatsapp && <div><dt>Telefone</dt><dd><a href={telHref(settings.whatsapp)}>{settings.phoneDisplay}</a></dd></div>}
                            {settings.city && <div><dt>Cidade</dt><dd>{settings.city}</dd></div>}
                        </dl>
                        <div className="contact-actions btn-stack-sm">
                            {settings.whatsapp && <a href={waLink()} target="_blank" rel="noreferrer" className="btn btn-wa"><WhatsIcon /> Chamar no WhatsApp</a>}
                            <Link to="/orcamento" className="btn btn-line">Montar orçamento</Link>
                        </div>
                    </div>
                </div>
            </section>
        </>
    );
};
