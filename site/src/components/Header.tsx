import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ChevronDown, Menu, X, ClipboardList, ArrowRight } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useSite } from '../context/SiteContext';
import { BrandLogo, WhatsIcon } from './Brand';
import { pad, telHref } from '../lib/format';

/** Cabeçalho: marca, navegação com o índice de linhas de produto, orçamento e contato. */
export const Header = () => {
    const { settings, categories, products, waLink } = useSite();
    const { cartCount } = useCart();
    const { pathname, search } = useLocation();
    const [menuOpen, setMenuOpen] = useState(false);
    const [productsOpen, setProductsOpen] = useState(false);
    const [scrolled, setScrolled] = useState(false);
    const dropRef = useRef<HTMLDivElement>(null);

    const lines = categories.filter(c => products.some(p => p.category === c.key));

    useEffect(() => {
        setMenuOpen(false);
        setProductsOpen(false);
    }, [pathname, search]);

    useEffect(() => {
        const onScroll = () => setScrolled(window.scrollY > 8);
        onScroll();
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => window.removeEventListener('scroll', onScroll);
    }, []);

    useEffect(() => {
        document.body.style.overflow = menuOpen ? 'hidden' : '';
        return () => { document.body.style.overflow = ''; };
    }, [menuOpen]);

    useEffect(() => {
        if (!productsOpen) return;
        const onDown = (e: MouseEvent) => { if (dropRef.current && !dropRef.current.contains(e.target as Node)) setProductsOpen(false); };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setProductsOpen(false); };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
    }, [productsOpen]);

    return (
        <header className={`site-header${scrolled ? ' is-scrolled' : ''}${menuOpen ? ' is-open' : ''}`}>
            <a href="#conteudo" className="skip-link">Ir para o conteúdo</a>
            <div className="wrap header-bar">
                <Link to="/" className="brand" aria-label="Alliança Safety, página inicial">
                    <BrandLogo />
                </Link>

                <nav className="main-nav" aria-label="Principal">
                    <div className="nav-drop" ref={dropRef}>
                        <button
                            className={`nav-link${pathname.startsWith('/produtos') ? ' active' : ''}`}
                            aria-expanded={productsOpen}
                            aria-controls="menu-produtos"
                            onClick={() => setProductsOpen(o => !o)}
                        >
                            Produtos <ChevronDown size={15} aria-hidden="true" />
                        </button>
                        {productsOpen && (
                            <div className="drop-panel" id="menu-produtos">
                                <div className="drop-intro">
                                    <p className="eyebrow">Catálogo</p>
                                    <p className="drop-title">{products.length} produtos em {lines.length} linhas</p>
                                    <Link to="/produtos" className="link-arrow">Ver catálogo completo <ArrowRight size={15} /></Link>
                                </div>
                                <ol className="drop-list">
                                    {lines.map((c, i) => (
                                        <li key={c.key}>
                                            <Link to={`/produtos?linha=${encodeURIComponent(c.key)}`}>
                                                <span className="mono">{pad(i + 1)}</span>
                                                <span>{c.label}</span>
                                            </Link>
                                        </li>
                                    ))}
                                </ol>
                            </div>
                        )}
                    </div>
                    <NavLink to="/empresa" className="nav-link">Empresa</NavLink>
                    <NavLink to="/contato" className="nav-link">Contato</NavLink>
                </nav>

                <div className="header-actions">
                    {settings.phoneDisplay && settings.whatsapp && (
                        <a href={telHref(settings.whatsapp)} className="header-phone mono">{settings.phoneDisplay}</a>
                    )}
                    <Link to="/orcamento" className="quote-link" aria-label={`Orçamento, ${cartCount} ${cartCount === 1 ? 'item' : 'itens'}`}>
                        <ClipboardList size={18} aria-hidden="true" />
                        <span className="quote-label">Orçamento</span>
                        <span className={`quote-count mono${cartCount ? ' has' : ''}`}>{pad(cartCount)}</span>
                    </Link>
                    <button
                        className="menu-btn"
                        onClick={() => setMenuOpen(o => !o)}
                        aria-expanded={menuOpen}
                        aria-controls="menu-movel"
                        aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
                    >
                        {menuOpen ? <X size={22} /> : <Menu size={22} />}
                    </button>
                </div>
            </div>

            <div className="mobile-sheet" id="menu-movel" hidden={!menuOpen}>
                <div className="wrap">
                    <nav aria-label="Menu" className="sheet-nav">
                        <Link to="/produtos">Produtos</Link>
                        <Link to="/empresa">Empresa</Link>
                        <Link to="/contato">Contato</Link>
                        <Link to="/orcamento">Orçamento {cartCount > 0 && <span className="mono">({pad(cartCount)})</span>}</Link>
                    </nav>
                    <p className="eyebrow sheet-label">Linhas de produto</p>
                    <ol className="sheet-lines">
                        {lines.map((c, i) => (
                            <li key={c.key}>
                                <Link to={`/produtos?linha=${encodeURIComponent(c.key)}`}><span className="mono">{pad(i + 1)}</span> {c.label}</Link>
                            </li>
                        ))}
                    </ol>
                    {settings.whatsapp && (
                        <a href={waLink()} target="_blank" rel="noreferrer" className="btn btn-primary btn-block">
                            <WhatsIcon /> Falar no WhatsApp
                        </a>
                    )}
                </div>
            </div>
        </header>
    );
};
