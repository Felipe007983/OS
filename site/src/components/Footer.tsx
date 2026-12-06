import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { useSite } from '../context/SiteContext';
import { BrandLogo, WhatsIcon } from './Brand';
import { telHref } from '../lib/format';

/** Endereço do Sistema de Gestão (link discreto para a equipe). Vazio = link oculto. */
const APP_URL = import.meta.env.VITE_APP_URL || '';

export const Footer = () => {
    const { settings, categories, products, waLink } = useSite();
    const lines = categories.filter(c => products.some(p => p.category === c.key));
    const year = new Date().getFullYear();

    return (
        <footer className="site-footer on-dark">
            <div className="wrap">
                <div className="footer-top">
                    <div className="footer-brand">
                        <BrandLogo className="footer-logo" />
                        <p>
                            Equipamentos de proteção individual e uniformes para o trabalho no campo e na indústria.
                            {settings.city ? ` Atendimento a partir de ${settings.city}.` : ''}
                        </p>
                    </div>
                    <div className="footer-cta">
                        <p className="footer-cta-title">Precisa de um orçamento?</p>
                        <div className="footer-cta-actions">
                            <Link to="/orcamento" className="btn btn-signal">Montar orçamento</Link>
                            {settings.whatsapp && (
                                <a href={waLink()} target="_blank" rel="noreferrer" className="btn btn-line"><WhatsIcon /> WhatsApp</a>
                            )}
                        </div>
                    </div>
                </div>

                <div className="footer-cols">
                    <div>
                        <p className="footer-head">Linhas de produto</p>
                        <ul>
                            {lines.map(c => (
                                <li key={c.key}><Link to={`/produtos?linha=${encodeURIComponent(c.key)}`}>{c.label}</Link></li>
                            ))}
                        </ul>
                    </div>
                    <div>
                        <p className="footer-head">Empresa</p>
                        <ul>
                            <li><Link to="/empresa">Quem somos</Link></li>
                            <li><Link to="/produtos">Catálogo</Link></li>
                            <li><Link to="/orcamento">Orçamento</Link></li>
                            <li><Link to="/contato">Contato</Link></li>
                        </ul>
                    </div>
                    <div>
                        <p className="footer-head">Atendimento</p>
                        <ul className="footer-contact">
                            {settings.contactName && <li><span className="mono">Comercial</span>{settings.contactName}</li>}
                            {settings.phoneDisplay && settings.whatsapp && (
                                <li><span className="mono">Telefone</span><a href={telHref(settings.whatsapp)}>{settings.phoneDisplay}</a></li>
                            )}
                            {settings.whatsapp && (
                                <li><span className="mono">WhatsApp</span><a href={waLink()} target="_blank" rel="noreferrer">Abrir conversa <ArrowUpRight size={14} /></a></li>
                            )}
                            {settings.city && <li><span className="mono">Cidade</span>{settings.city}</li>}
                            {settings.instagram && (
                                <li><span className="mono">Instagram</span><a href={settings.instagram} target="_blank" rel="noreferrer">Perfil <ArrowUpRight size={14} /></a></li>
                            )}
                        </ul>
                    </div>
                </div>

                <div className="footer-bottom">
                    <p>© {year} {settings.companyName}. Todos os direitos reservados.</p>
                    <p className="footer-note">Preços sob consulta. Os produtos são vendidos por orçamento, conforme quantidade e prazo.</p>
                    {APP_URL && <a href={APP_URL} className="footer-app" rel="nofollow">Área da equipe</a>}
                </div>
            </div>
        </footer>
    );
};
