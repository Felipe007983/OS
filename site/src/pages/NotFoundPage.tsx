import { Link } from 'react-router-dom';
import { useTitle } from '../lib/useTitle';

export const NotFoundPage = () => {
    useTitle('Página não encontrada');
    return (
        <section className="section not-found">
            <div className="wrap">
                <p className="eyebrow">Erro 404</p>
                <h1 className="h-xl">Esta página não existe ou mudou de endereço.</h1>
                <p className="lead">Veja o catálogo ou volte para o início.</p>
                <div className="hero-actions btn-stack-sm">
                    <Link to="/produtos" className="btn btn-primary">Ver catálogo</Link>
                    <Link to="/" className="btn btn-line">Página inicial</Link>
                </div>
            </div>
        </section>
    );
};
