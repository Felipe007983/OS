import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Check, ClipboardList, Image as ImageIcon, Layers } from 'lucide-react';
import { ProductVisual } from '@product-art/ProductVisual';
import { useCart } from '../context/CartContext';
import { useSite } from '../context/SiteContext';
import { PartViewer } from '../components/PartViewer';
import { ProductTile } from '../components/ProductTile';
import { PageIntro } from '../components/PageIntro';
import { QtyInput } from '../components/QtyInput';
import { WhatsIcon } from '../components/Brand';
import { priceText, telHref } from '../lib/format';
import { useTitle } from '../lib/useTitle';
import { NotFoundPage } from './NotFoundPage';

export const ProductPage = () => {
    const { id } = useParams<{ id: string }>();
    const { products, settings, waLink, categoryInfo } = useSite();
    const product = products.find(p => p.id === Number(id));
    const { addToCart, items } = useCart();
    const [qty, setQty] = useState(10);
    const [view, setView] = useState<'parts' | 'photos'>('parts');
    const [photo, setPhoto] = useState(0);
    const [added, setAdded] = useState(false);
    useTitle(product?.name);

    if (!product) return <NotFoundPage />;

    const photos = product.photos ?? (product.image ? [product.image] : []);
    const related = products.filter(p => p.category === product.category && p.id !== product.id).slice(0, 4);
    const line = categoryInfo(product.category);
    const inQuote = items.find(i => i.id === product.id);
    const showParts = !!product.art && (view === 'parts' || photos.length === 0);
    const msg = `Olá! Quero um orçamento de ${qty} un. de: ${product.name}${product.ca ? ` (CA ${product.ca})` : ''}.`;

    return (
        <>
            <PageIntro
                crumbs={[
                    { to: '/produtos', label: 'Catálogo' },
                    { to: `/produtos?linha=${encodeURIComponent(product.category)}`, label: line?.label ?? product.category },
                    { label: product.name },
                ]}
                title={product.name}
            >
                <p className="product-tags mono">
                    {product.ca && <span className="tag tag-ca">CA {product.ca}</span>}
                    {product.code && <span className="tag">Cód. {product.code}</span>}
                    {product.badge && <span className="tag">{product.badge}</span>}
                    <span className="tag">{line?.short ?? product.category}</span>
                </p>
            </PageIntro>

            <section className="product">
                <div className="wrap product-grid">
                    <div className="product-media">
                        {product.art && photos.length > 0 && (
                            <div className="seg" role="tablist" aria-label="Visualização">
                                <button role="tab" aria-selected={showParts} className={showParts ? 'on' : ''} onClick={() => setView('parts')}><Layers size={16} /> Peças do produto</button>
                                <button role="tab" aria-selected={!showParts} className={!showParts ? 'on' : ''} onClick={() => setView('photos')}><ImageIcon size={16} /> Fotos reais ({photos.length})</button>
                            </div>
                        )}
                        {showParts ? (
                            <PartViewer key={product.id} product={product} />
                        ) : photos.length > 0 ? (
                            <div className="photos">
                                <a href={photos[photo]} target="_blank" rel="noreferrer" className="photo-main">
                                    <img src={photos[photo]} alt={`${product.name}, foto ${photo + 1}`} />
                                </a>
                                {photos.length > 1 && (
                                    <div className="photo-thumbs">
                                        {photos.map((p, i) => (
                                            <button key={p} className={i === photo ? 'on' : ''} onClick={() => setPhoto(i)} aria-label={`Foto ${i + 1}`}><img src={p} alt="" /></button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="photo-main"><ProductVisual product={product} size="lg" /></div>
                        )}
                    </div>

                    <div className="product-info">
                        <p className="product-desc">{product.description}</p>

                        <div className="product-price">
                            <p className="product-price-value">{priceText(product.price)}</p>
                            <p className="muted">{product.price === 0 ? 'O preço depende da quantidade. Informe quantas unidades precisa.' : 'Valor de referência por unidade.'}</p>
                            {settings.showStock && product.stock !== undefined && (
                                <p className={`stock mono${product.stock > 0 ? ' in' : ''}`}>{product.stock > 0 ? 'Disponível em estoque' : 'Sob encomenda'}</p>
                            )}
                        </div>

                        <div className="buy">
                            <QtyInput value={qty} onChange={setQty} />
                            <button className="btn btn-primary" onClick={() => { addToCart(product, qty); setAdded(true); }}>
                                {added ? <><Check size={18} /> Adicionado</> : <><ClipboardList size={18} /> Adicionar ao orçamento</>}
                            </button>
                        </div>
                        {(added || inQuote) && (
                            <Link to="/orcamento" className="quote-note">
                                <span>{inQuote ? `${inQuote.quantity} un. no seu orçamento` : 'Item no seu orçamento'}</span>
                                <span className="link-arrow">Revisar e enviar <ArrowRight size={15} /></span>
                            </Link>
                        )}
                        {settings.whatsapp && (
                            <a href={waLink(msg)} target="_blank" rel="noreferrer" className="btn btn-line btn-block"><WhatsIcon /> Pedir só este item pelo WhatsApp</a>
                        )}

                        {product.specs && product.specs.length > 0 && (
                            <div className="specs">
                                <p className="eyebrow">Especificações</p>
                                <dl>
                                    {product.specs.map(s => <div key={s.label}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}
                                    {product.ca && <div><dt>Certificado de Aprovação</dt><dd className="mono">CA {product.ca}</dd></div>}
                                </dl>
                            </div>
                        )}

                        <p className="product-help">
                            <b>Dúvidas sobre tamanho, cor ou quantidade?</b>{' '}
                            {settings.contactName ? `Fale com ${settings.contactName}` : 'Fale com o comercial'}
                            {settings.whatsapp && <> pelo <a href={waLink(`Olá! Tenho uma dúvida sobre: ${product.name}`)} target="_blank" rel="noreferrer">WhatsApp</a></>}
                            {settings.phoneDisplay && settings.whatsapp && <> ou pelo telefone <a href={telHref(settings.whatsapp)}>{settings.phoneDisplay}</a></>}.
                        </p>
                    </div>
                </div>
            </section>

            {related.length > 0 && (
                <section className="section related">
                    <div className="wrap">
                        <header className="sec-head">
                            <div>
                                <p className="eyebrow">Mesma linha</p>
                                <h2 className="h-lg">Outros produtos de {line?.label ?? product.category}</h2>
                            </div>
                        </header>
                        <div className="tile-grid">
                            {related.map(p => <ProductTile key={p.id} product={p} />)}
                        </div>
                    </div>
                </section>
            )}
        </>
    );
};
