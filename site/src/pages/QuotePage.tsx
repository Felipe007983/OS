import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Plus, Trash2 } from 'lucide-react';
import { ProductPhoto } from '../components/ProductPhoto';
import { useCart } from '../context/CartContext';
import { useSite } from '../context/SiteContext';
import { PageIntro } from '../components/PageIntro';
import { QtyInput } from '../components/QtyInput';
import { WhatsIcon } from '../components/Brand';
import { pad, plural } from '../lib/format';
import { useTitle } from '../lib/useTitle';
import { API_CROSS_ORIGIN, apiUrl } from '../lib/api';

/**
 * Orçamento: o site não vende nem cobra. A lista é registrada no Sistema de Gestão
 * (Comercial → Orçamentos do site) e enviada pelo WhatsApp para o comercial.
 */
export const QuotePage = () => {
    useTitle('Orçamento');
    const { waLink, settings, categoryInfo } = useSite();
    const { items, removeFromCart, updateQuantity } = useCart();
    const [nome, setNome] = useState('');
    const [empresa, setEmpresa] = useState('');
    const [cidade, setCidade] = useState('');
    const [obs, setObs] = useState('');

    const units = items.reduce((a, i) => a + i.quantity, 0);

    // Registra o pedido na gestão. Não bloqueia a abertura do WhatsApp.
    const logQuote = () => {
        const body = JSON.stringify({ nome, empresa, cidade, obs, items: items.map(i => ({ id: i.id, name: i.name, qty: i.quantity })) });
        try {
            const url = apiUrl('/api/public/quotes');
            // sendBeacon não faz a verificação de CORS de um JSON: com a gestão em outro endereço, usa fetch
            if (API_CROSS_ORIGIN || !navigator.sendBeacon?.(url, new Blob([body], { type: 'application/json' }))) {
                fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => { });
            }
        } catch { /* sem servidor: segue só pelo WhatsApp */ }
    };

    const intro = [nome && `Meu nome é ${nome}`, empresa && `empresa/fazenda ${empresa}`, cidade && `em ${cidade}`].filter(Boolean).join(', ');
    const message = [
        'Olá! Gostaria de um orçamento dos itens abaixo:',
        ...(intro ? [intro + '.'] : []),
        '',
        ...items.map(i => `- ${i.quantity} un. ${i.name}${i.ca ? ` (CA ${i.ca})` : ''}`),
        ...(obs ? ['', `Observações: ${obs}`] : []),
    ].join('\n');

    return (
        <>
            <PageIntro crumbs={[{ label: 'Orçamento' }]} title="Seu orçamento">
                <p className="lead">Revise os itens e envie a lista. O comercial responde com preço, disponibilidade e prazo.</p>
            </PageIntro>

            <section className="quote">
                <div className="wrap">
                    {items.length === 0 ? (
                        <div className="empty-state">
                            <p className="h-lg">Nenhum item no orçamento.</p>
                            <p className="muted">Adicione produtos pelo catálogo para montar a sua lista.</p>
                            <Link to="/produtos" className="btn btn-primary">Ver catálogo <ArrowRight size={18} /></Link>
                        </div>
                    ) : (
                        <div className="quote-grid">
                            <div>
                                <div className="quote-table" role="table" aria-label="Itens do orçamento">
                                    <div className="quote-row quote-row-head mono" role="row">
                                        <span role="columnheader">Item</span>
                                        <span role="columnheader">Quantidade</span>
                                        <span role="columnheader"><span className="sr-only">Remover</span></span>
                                    </div>
                                    {items.map((item, i) => (
                                        <div key={item.id} className="quote-row" role="row">
                                            <div className="quote-item" role="cell">
                                                <span className="quote-n mono">{pad(i + 1)}</span>
                                                <div className="quote-thumb"><ProductPhoto product={item} /></div>
                                                <div className="quote-name">
                                                    <Link to={`/produtos/${item.id}`}>{item.name}</Link>
                                                    <small className="mono">{[categoryInfo(item.category)?.short ?? item.category, item.ca && `CA ${item.ca}`].filter(Boolean).join(' · ')}</small>
                                                </div>
                                            </div>
                                            <div role="cell"><QtyInput value={item.quantity} onChange={n => updateQuantity(item.id, n)} size="sm" label={`Quantidade de ${item.name}`} /></div>
                                            <div role="cell">
                                                <button className="icon-btn" onClick={() => removeFromCart(item.id)} aria-label={`Remover ${item.name}`}><Trash2 size={17} /></button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <div className="quote-foot">
                                    <p className="mono">{plural(items.length, 'produto', 'produtos')} · {plural(units, 'unidade', 'unidades')}</p>
                                    <Link to="/produtos" className="link-arrow"><Plus size={15} /> Adicionar mais produtos</Link>
                                </div>
                            </div>

                            <aside className="form-panel" aria-labelledby="enviar-titulo">
                                <h2 id="enviar-titulo" className="h-lg">Enviar pedido</h2>
                                <div className="field">
                                    <label htmlFor="q-nome">Seu nome</label>
                                    <input id="q-nome" value={nome} onChange={e => setNome(e.target.value)} autoComplete="name" />
                                </div>
                                <div className="field-row">
                                    <div className="field">
                                        <label htmlFor="q-emp">Empresa ou fazenda</label>
                                        <input id="q-emp" value={empresa} onChange={e => setEmpresa(e.target.value)} autoComplete="organization" />
                                    </div>
                                    <div className="field">
                                        <label htmlFor="q-cid">Cidade</label>
                                        <input id="q-cid" value={cidade} onChange={e => setCidade(e.target.value)} autoComplete="address-level2" />
                                    </div>
                                </div>
                                <div className="field">
                                    <label htmlFor="q-obs">Observações</label>
                                    <textarea id="q-obs" rows={3} value={obs} onChange={e => setObs(e.target.value)} placeholder="Tamanhos, cores, prazo de entrega" />
                                </div>
                                <div className="field">
                                    <span className="field-label">Mensagem que será enviada</span>
                                    <pre className="message-preview">{message}</pre>
                                </div>
                                {settings.whatsapp ? (
                                    <a href={waLink(message)} target="_blank" rel="noreferrer" className="btn btn-primary btn-block" onClick={logQuote}>
                                        <WhatsIcon /> Enviar pelo WhatsApp
                                    </a>
                                ) : (
                                    <p className="muted">O WhatsApp do comercial ainda não foi configurado.</p>
                                )}
                                <p className="form-note">Ao enviar, a lista também fica registrada para o nosso comercial.</p>
                            </aside>
                        </div>
                    )}
                </div>
            </section>
        </>
    );
};
