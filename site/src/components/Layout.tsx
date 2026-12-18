import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Header } from './Header';
import { Footer } from './Footer';
import { WhatsIcon } from './Brand';
import { useSite } from '../context/SiteContext';

export const Layout = () => {
    const { pathname } = useLocation();
    const { settings, waLink } = useSite();
    useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
    return (
        <div className="site">
            <Header />
            <main id="conteudo" tabIndex={-1}>
                <Outlet />
            </main>
            <Footer />
            {settings.whatsapp && (
                <a href={waLink()} target="_blank" rel="noreferrer" className="wa-float" aria-label="Falar no WhatsApp">
                    <WhatsIcon size={30} />
                    <span>Fale com a gente</span>
                </a>
            )}
        </div>
    );
};
