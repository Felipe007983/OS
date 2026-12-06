import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { ProductArt } from '@product-art/ProductArt';
import { MODELS } from '@product-art/models';
import { useSite } from '../context/SiteContext';
import { ProductTile } from '../components/ProductTile';
import { WhatsIcon } from '../components/Brand';
import { pad, plural, telHref } from '../lib/format';
import { useTitle } from '../lib/useTitle';

const STEPS = [
    { t: 'Monte a lista', d: 'Escolha os produtos no catálogo e informe as quantidades. Se preferir, mande a lista direto pelo WhatsApp.' },
    { t: 'Envie para o comercial', d: 'A lista chega pronta, com nome, quantidade e número de CA de cada item.' },
    { t: 'Receba a proposta', d: 'Respondemos com preço, disponibilidade e prazo de entrega para o seu pedido.' },
];

const PRINCIPLES = [
    { t: 'Atenção ao cliente', d: 'Entender a necessidade de cada fazenda e empresa antes de indicar o produto.' },
    { t: 'Prazos cumpridos', d: 'Compromisso com o que foi combinado com clientes e fornecedores.' },
    { t: 'Ética', d: 'Negociação transparente e atendimento direto.' },
    { t: 'Qualidade', d: 'Cuidado com os produtos e melhoria contínua do que oferecemos.' },
];

export const HomePage = () => {
    useTitle();
    const { products, settings, waLink, categories } = useSite();
    const lines = categories.filter(c => products.some(p => p.category === c.key));
    const featured = settings.featuredIds.map(id => products.find(p => p.id === id)).filter(p => !!p);
    const hero = products.find(p => p.id === settings.heroProductId) ?? products.find(p => p.art);
    const coverOf = (key: string) => products.find(p => p.category === key && p.art);
    const countOf = (key: string) => products.filter(p => p.category === key).length;

    // Produto que demonstra a ficha "peça por peça" (o primeiro com mais peças ilustradas)
    const demo = [...products].filter(p => p.art && p.id !== hero?.id)
        .sort((a, b) => (MODELS[b.art!]?.parts.length ?? 0) - (MODELS[a.art!]?.parts.length ?? 0))[0];
    const demoParts = demo ? (MODELS[demo.art!]?.parts ?? []).filter(p => !demo.artParts || demo.artParts.includes(p.id)) : [];

    return (
        <>
            {/* ---------------------------------------------------------------- Abertura */}
            <section className="hero">
                <div className="wrap hero-grid">
                    <div className="hero-copy">
                        <p className="eyebrow">{[settings.heroLabel, settings.city].filter(Boolean).join(' · ')}</p>
                        <h1 className="display">
                            {settings.heroTitle} {settings.heroHighlight && <span className="mark">{settings.heroHighlight}</span>}
                        </h1>
                        <p className="lead">{settings.heroSubtitle}</p>
                        <div className="hero-actions btn-stack-sm">
                            <Link to="/produtos" className="btn btn-primary">Ver catálogo <ArrowRight size={18} /></Link>
                            {settings.whatsapp && (
                                <a href={waLink()} target="_blank" rel="noreferrer" className="btn btn-line"><WhatsIcon /> Pedir orçamento</a>
                            )}
                        </div>
                    </div>

                    {hero && (
                        <figure className="sheet">
                            <div className="sheet-head mono">
                                <span>Ficha do produto</span>
                                {hero.ca ? <span>CA {hero.ca}</span> : <span>{pad(hero.id)}</span>}
                            </div>
                            <Link to={`/produtos/${hero.id}`} className="sheet-stage" aria-label={`Ver ${hero.name}`}>
                                <ProductArt product={hero} className="sheet-art" />
                            </Link>
                            <figcaption className="sheet-body">
                                <p className="sheet-name">{hero.name}</p>
                                {hero.specs && hero.specs.length > 0 && (
                                    <dl className="sheet-specs">
                                        {hero.specs.slice(0, 3).map(s => (
                                            <div key={s.label}><dt className="mono">{s.label}</dt><dd>{s.value}</dd></div>
                                        ))}
                                    </dl>
                                )}
                                <Link to={`/produtos/${hero.id}`} className="link-arrow">Ver ficha completa <ArrowRight size={15} /></Link>
                            </figcaption>
                        </figure>
                    )}
                </div>

                <div className="wrap">
                    <ol className="hero-facts">
                        <li><span className="mono">01</span><p>Fichas com número de CA, composição e tamanhos de cada produto.</p></li>
                        <li><span className="mono">02</span><p>Atendimento a fazendas, usinas, empresas e produtores rurais.</p></li>
                        <li><span className="mono">03</span><p>Orçamento por quantidade, com preço e prazo confirmados pelo comercial.</p></li>
                    </ol>
                </div>
            </section>

            {/* ---------------------------------------------------------------- Índice das linhas */}
            <section className="section" aria-labelledby="linhas-titulo">
                <div className="wrap">
                    <header className="sec-head">
                        <div>
                            <p className="eyebrow">Linhas de produto</p>
                            <h2 id="linhas-titulo" className="h-xl">Proteção da cabeça aos pés, para cada frente de trabalho.</h2>
                        </div>
                        <div className="sec-head-aside">
                            <p>{plural(products.length, 'produto', 'produtos')} organizados em {plural(lines.length, 'linha', 'linhas')}. Escolha a linha para ver modelos, CA e especificações.</p>
                            <Link to="/produtos" className="link-arrow">Abrir o catálogo <ArrowRight size={15} /></Link>
                        </div>
                    </header>

                    <ol className="line-index">
                        {lines.map((c, i) => {
                            const cover = coverOf(c.key);
                            return (
                                <li key={c.key}>
                                    <Link to={`/produtos?linha=${encodeURIComponent(c.key)}`} className="line-row">
                                        <span className="line-num mono">{pad(i + 1)}</span>
                                        <span className="line-name">{c.label}</span>
                                        <span className="line-desc">{c.description}</span>
                                        <span className="line-count mono">{plural(countOf(c.key), 'item', 'itens')}</span>
                                        <span className="line-thumb" aria-hidden="true">{cover && <ProductArt product={cover} />}</span>
                                        <ArrowUpRight className="line-go" size={20} aria-hidden="true" />
                                    </Link>
                                </li>
                            );
                        })}
                    </ol>
                </div>
            </section>

            {/* ---------------------------------------------------------------- Peça por peça (faixa escura) */}
            {demo && (
                <section className="section on-dark parts-band" aria-labelledby="pecas-titulo">
                    <div className="wrap parts-grid">
                        <div className="parts-art">
                            <ProductArt product={demo} explode={0.85} />
                            <span className="parts-caption mono">{demo.name}</span>
                        </div>
                        <div className="parts-copy">
                            <p className="eyebrow">Ficha visual</p>
                            <h2 id="pecas-titulo" className="h-xl">Veja cada peça antes de pedir.</h2>
                            <p className="lead">Na página de cada produto, a ilustração se separa em partes. Você confere a função de cada uma e o material, e na aba ao lado vê as fotos reais.</p>
                            <ol className="parts-list">
                                {demoParts.slice(0, 4).map((part, i) => (
                                    <li key={part.id}>
                                        <span className="mono">{pad(i + 1)}</span>
                                        <div><b>{part.label}</b><p>{demo.partNotes?.[part.id] ?? part.desc}</p></div>
                                    </li>
                                ))}
                            </ol>
                            <Link to={`/produtos/${demo.id}`} className="btn btn-signal">Abrir a ficha visual <ArrowRight size={18} /></Link>
                        </div>
                    </div>
                </section>
            )}

            {/* ---------------------------------------------------------------- Destaques */}
            {featured.length > 0 && (
                <section className="section" aria-labelledby="destaques-titulo">
                    <div className="wrap">
                        <header className="sec-head">
                            <div>
                                <p className="eyebrow">Mais pedidos</p>
                                <h2 id="destaques-titulo" className="h-xl">Os itens que mais saem para o campo.</h2>
                            </div>
                            <div className="sec-head-aside">
                                <p>Adicione ao orçamento direto da lista e envie tudo de uma vez.</p>
                            </div>
                        </header>
                        <div className="tile-grid">
                            {featured.map(p => <ProductTile key={p.id} product={p} />)}
                        </div>
                    </div>
                </section>
            )}

            {/* ---------------------------------------------------------------- Como comprar */}
            <section className="section process-band" aria-labelledby="processo-titulo">
                <div className="wrap">
                    <div className="process-head">
                        <p className="eyebrow">Como comprar</p>
                        <h2 id="processo-titulo" className="h-lg">A compra é por orçamento, porque o preço depende da quantidade.</h2>
                    </div>
                    <ol className="process">
                        {STEPS.map((s, i) => (
                            <li key={s.t}>
                                <span className="process-n">{pad(i + 1)}</span>
                                <h3>{s.t}</h3>
                                <p>{s.d}</p>
                            </li>
                        ))}
                    </ol>
                </div>
            </section>

            {/* ---------------------------------------------------------------- A empresa */}
            <section className="section" aria-labelledby="empresa-titulo">
                <div className="wrap about-split">
                    <div>
                        <p className="eyebrow">A empresa</p>
                        <blockquote className="statement" id="empresa-titulo">
                            Aliança é um acordo de segurança entre a empresa, o cliente e quem usa o equipamento.
                        </blockquote>
                    </div>
                    <div className="about-body">
                        <p>A {settings.companyName} fornece EPIs{settings.city ? ` a partir de ${settings.city}` : ''}. Atendemos principalmente o setor agrícola, com conjuntos para aplicação de defensivos, bonés árabes, uniformes, perneiras, luvas e respiradores.</p>
                        <dl className="principles">
                            {PRINCIPLES.map(p => <div key={p.t}><dt>{p.t}</dt><dd>{p.d}</dd></div>)}
                        </dl>
                        <Link to="/empresa" className="link-arrow">Conheça a empresa <ArrowRight size={15} /></Link>
                    </div>
                </div>
            </section>

            {/* ---------------------------------------------------------------- Contato */}
            <section className="contact-band" aria-labelledby="contato-titulo">
                <div className="wrap contact-band-grid">
                    <div>
                        <h2 id="contato-titulo" className="h-xl">Precisa equipar sua equipe?</h2>
                        <p className="lead">Envie os itens e as quantidades. Respondemos com preço e prazo.</p>
                    </div>
                    <div className="contact-card">
                        <dl>
                            {settings.contactName && <div><dt className="mono">Comercial</dt><dd>{settings.contactName}</dd></div>}
                            {settings.phoneDisplay && settings.whatsapp && <div><dt className="mono">Telefone</dt><dd><a href={telHref(settings.whatsapp)}>{settings.phoneDisplay}</a></dd></div>}
                            {settings.city && <div><dt className="mono">Cidade</dt><dd>{settings.city}</dd></div>}
                        </dl>
                        <div className="contact-actions btn-stack-sm">
                            {settings.whatsapp && <a href={waLink()} target="_blank" rel="noreferrer" className="btn btn-primary"><WhatsIcon /> Chamar no WhatsApp</a>}
                            <Link to="/contato" className="btn btn-line">Formulário de contato</Link>
                        </div>
                    </div>
                </div>
            </section>
        </>
    );
};
