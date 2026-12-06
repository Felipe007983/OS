import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/** Abertura das páginas internas: trilha, título e texto de apoio. */
export const PageIntro = ({ crumbs, title, children, aside }: { crumbs: { to?: string; label: string }[]; title: ReactNode; children?: ReactNode; aside?: ReactNode }) => (
    <section className="page-intro">
        <div className="wrap">
            <nav className="crumbs mono" aria-label="Você está em">
                <Link to="/">Início</Link>
                {crumbs.map(c => (
                    <span key={c.label}>
                        <span aria-hidden="true">/</span>
                        {c.to ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
                    </span>
                ))}
            </nav>
            <div className="page-intro-grid">
                <h1 className="h-xl">{title}</h1>
                {(children || aside) && <div className="page-intro-aside">{children}{aside}</div>}
            </div>
        </div>
    </section>
);
