import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { ProductPhoto } from '../components/ProductPhoto';
import { coverPhoto } from '../lib/photos';
import { useSite } from '../context/SiteContext';
import { PageIntro } from '../components/PageIntro';
import { WhatsIcon } from '../components/Brand';
import { pad } from '../lib/format';
import { useTitle } from '../lib/useTitle';

const VALUES = [
    { t: 'Missão', d: 'Fornecer os melhores EPIs para a defesa da saúde humana e garantir que as pessoas possam prevenir riscos e trabalhar em segurança.' },
    { t: 'Foco', d: 'A segurança e a satisfação dos clientes, com atenção às necessidades de cada um.' },
    { t: 'Prazos', d: 'Cumprir o que foi combinado com clientes e fornecedores, com agilidade no atendimento.' },
    { t: 'Ética', d: 'Operar de forma ética e transparente em cada negociação.' },
    { t: 'Equipe', d: 'Trabalho em equipe e melhoria contínua da qualidade dos produtos.' },
    { t: 'Meio ambiente', d: 'Responsabilidade com o meio ambiente no dia a dia da empresa.' },
];

export const AboutPage = () => {
    useTitle('Empresa');
    const { settings, waLink, categories, products } = useSite();
    const lines = categories.filter(c => products.some(p => p.category === c.key));
    const figures = [4, 1, 6, 19].map(id => products.find(p => p.id === id)).filter(p => p && coverPhoto(p)).slice(0, 3) as typeof products;

    return (
        <>
            <PageIntro crumbs={[{ label: 'Empresa' }]} title={<>Um acordo de segurança no trabalho.</>}>
                <p className="lead">
                    {settings.companyName}: fornecedor de equipamentos de proteção individual{settings.city ? ` em ${settings.city}` : ''}.
                </p>
            </PageIntro>

            <section className="section about-story">
                <div className="wrap story-grid">
                    <div className="story-text">
                        <p className="story-lede">A Alliança Safety nasceu da ideia de aliança: um pacto, um acordo de segurança e prevenção no trabalho.</p>
                        <p>Uma aliança é a união de pessoas ou empresas em torno de um objetivo comum, e o nosso é que cada trabalhador termine o dia com saúde.</p>
                        <p>Atendemos principalmente o setor agrícola, com conjuntos para aplicação de defensivos, bonés árabes, uniformes, perneiras, luvas e respiradores, além de itens de apoio às frentes de trabalho, como barracas sanitárias.</p>
                    </div>
                    <div className="story-figures" aria-hidden="true">
                        {figures.map(p => <ProductPhoto key={p.id} product={p} className="story-figure" />)}
                    </div>
                </div>
            </section>

            <section className="section values-band" aria-labelledby="valores-titulo">
                <div className="wrap">
                    <header className="sec-head">
                        <div>
                            <p className="eyebrow">No que acreditamos</p>
                            <h2 id="valores-titulo" className="h-xl">Seis compromissos que orientam o trabalho.</h2>
                        </div>
                    </header>
                    <ol className="values">
                        {VALUES.map((v, i) => (
                            <li key={v.t}>
                                <span className="mono">{pad(i + 1)}</span>
                                <h3>{v.t}</h3>
                                <p>{v.d}</p>
                            </li>
                        ))}
                    </ol>
                </div>
            </section>

            <section className="section" aria-labelledby="atuacao-titulo">
                <div className="wrap reach">
                    <div>
                        <p className="eyebrow">O que fornecemos</p>
                        <h2 id="atuacao-titulo" className="h-lg">{lines.length} linhas de produto para o campo e para a indústria.</h2>
                    </div>
                    <ul className="reach-list">
                        {lines.map(c => (
                            <li key={c.key}><Link to={`/produtos?linha=${encodeURIComponent(c.key)}`}><span>{c.label}</span><ArrowRight size={16} /></Link></li>
                        ))}
                    </ul>
                </div>
            </section>

            <section className="contact-band on-dark">
                <div className="wrap contact-band-grid">
                    <h2 className="h-xl">Vamos conversar sobre a sua operação.</h2>
                    <div className="contact-actions btn-stack-sm">
                        <Link to="/produtos" className="btn btn-signal">Ver catálogo <ArrowRight size={18} /></Link>
                        {settings.whatsapp && <a href={waLink()} target="_blank" rel="noreferrer" className="btn btn-line"><WhatsIcon /> Falar no WhatsApp</a>}
                    </div>
                </div>
            </section>
        </>
    );
};
