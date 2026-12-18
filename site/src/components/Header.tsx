import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Menu, X, ClipboardList, Search, Phone, LayoutGrid } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useSite } from '../context/SiteContext';
import { BrandLogo, WhatsIcon } from './Brand';
import { pad, telHref } from '../lib/format';

/** Cabeçalho em três faixas: aviso e contato, marca com busca e orçamento, barra das linhas de produto. */
export const Header = () => {
    const { settings, categories, products, waLink } = useSite();
    const { cartCount } = useCart();
    const { pathname, search } = useLocation();
    const navigate = useNavigate();
    const [menuOpen, setMenuOpen] = useState(false);
    const [term, setTerm] = useState('');
    const [scrolled, setScrolled] = useState(false);
    const [sheetTop, setSheetTop] = useState(0);
    const headerRef = useRef<HTMLElement>(null);
    const activeLine = pathname === '/produtos' ? new URLSearchParams(search).get('linha') : null;

    const lines = categories.filter(c => products.some(p => p.category === c.key));

    useEffect(() => { setMenuOpen(false); }, [pathname, search]);

    useEffect(() => {
        const onScroll = () => setScrolled(window.scrollY > 40);
        onScroll();
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => window.removeEventListener('scroll', onScroll);
    }, []);

    useEffect(() => {
        document.body.style.overflow = menuOpen ? 'hidden' : '';
        return () => { document.body.style.overflow = ''; };
    }, [menuOpen]);

    const submit = (e: FormEvent) => {
        e.preventDefault();
        const t = term.trim();
        navigate(t ? `/produtos?busca=${encodeURIComponent(t)}` : '/produtos');
    };

    return (
        <header ref={headerRef} className={`site-header${scrolled ? ' is-scrolled' : ''}${menuOpen ? ' is-open' : ''}`}>
            <a href="#conteudo" className="skip-link">Ir para o conteúdo</a>
            <div className="topbar">
                <div className="wrap topbar-in">
                    <p className="topbar-msg"><b>Direto da fábrica</b> · EPI agrícola com CA para fazendas, usinas e revendas{settings.city ? ` · ${settings.city}` : ''}</p>
                    <div className="topbar-links">
                        <Link to="/empresa">Quem somos</Link>
                        <Link to="/contato">Fale conosco</Link>
                        {settings.whatsapp && (
                            <a href={waLink()} target="_blank" rel="noreferrer" className="topbar-wa"><WhatsIcon size={14} /> WhatsApp</a>
                        )}
                    </div>
                </div>
            </div>

            <div className="wrap header-bar">
                <button
                    className="menu-btn"
                    onClick={() => {
                        setSheetTop(headerRef.current?.getBoundingClientRect().bottom ?? 0);
                        setMenuOpen(o => !o);
                    }}
                    aria-expanded={menuOpen}
                    aria-controls="menu-movel"
                    aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
                >
                    {menuOpen ? <X size={24} /> : <Menu size={24} />}
                </button>

                <Link to="/" className="brand" aria-label="Alliança Safety, página inicial">
                    <BrandLogo />
                </Link>

                <form className="header-search" role="search" onSubmit={submit}>
                    <Search size={20} aria-hidden="true" />
                    <input
                        type="search"
                        value={term}
                        onChange={e => setTerm(e.target.value)}
                        placeholder="Busque por produto, CA ou código"
                        aria-label="Buscar produto"
                    />
                    <button type="submit" className="btn btn-signal">Buscar</button>
                </form>

                <div className="header-actions">
                    {settings.phoneDisplay && settings.whatsapp && (
                        <a href={telHref(settings.whatsapp)} className="header-help">
                            <Phone size={22} aria-hidden="true" />
                            <span><small>Atendimento</small><b>{settings.phoneDisplay}</b></span>
                        </a>
                    )}
                    <Link to="/orcamento" className="quote-link" aria-label={`Orçamento, ${cartCount} ${cartCount === 1 ? 'item' : 'itens'}`}>
                        <span className="quote-ico">
                            <ClipboardList size={24} aria-hidden="true" />
                            <span className={`quote-count${cartCount ? ' has' : ''}`}>{cartCount}</span>
                        </span>
                        <span className="quote-label"><small>Meu</small><b>Orçamento</b></span>
                    </Link>
                </div>
            </div>

            <nav className="catbar" aria-label="Linhas de produto">
                <div className="wrap catbar-in">
                    <NavLink to="/produtos" end className={() => `catbar-all${pathname === '/produtos' && !activeLine ? ' active' : ''}`}>
                        <LayoutGrid size={16} aria-hidden="true" /> Todos
                    </NavLink>
                    {lines.map(c => (
                        <Link key={c.key} to={`/produtos?linha=${encodeURIComponent(c.key)}`} className={activeLine === c.key ? 'active' : ''}>{c.label}</Link>
                    ))}
                </div>
            </nav>

            <div className="mobile-sheet" id="menu-movel" hidden={!menuOpen} style={{ top: sheetTop }}>
                <div className="wrap">
                    <p className="sheet-label">Linhas de produto</p>
                    <ul className="sheet-lines">
                        <li><Link to="/produtos">Todos os produtos <span>{products.length}</span></Link></li>
                        {lines.map(c => (
                            <li key={c.key}>
                                <Link to={`/produtos?linha=${encodeURIComponent(c.key)}`}>{c.label} <span>{products.filter(p => p.category === c.key).length}</span></Link>
                            </li>
                        ))}
                    </ul>
                    <nav aria-label="Menu" className="sheet-nav">
                        <Link to="/orcamento">Meu orçamento {cartCount > 0 && <span>({pad(cartCount)})</span>}</Link>
                        <Link to="/empresa">Quem somos</Link>
                        <Link to="/contato">Fale conosco</Link>
                    </nav>
                    {settings.whatsapp && (
                        <a href={waLink()} target="_blank" rel="noreferrer" className="btn btn-wa btn-block">
                            <WhatsIcon /> Falar no WhatsApp
                        </a>
                    )}
                </div>
            </div>
        </header>
    );
};
