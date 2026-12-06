import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Plus } from 'lucide-react';
import { ProductVisual } from '@product-art/ProductVisual';
import type { Product } from '../data/products';
import { useCart } from '../context/CartContext';
import { useSite } from '../context/SiteContext';
import { brl } from '../lib/format';

/** Produto em grade: ilustração, linha, CA e ação de orçamento. */
export const ProductTile = ({ product }: { product: Product }) => {
    const { addToCart } = useCart();
    const { categoryInfo } = useSite();
    const [added, setAdded] = useState(false);
    const line = categoryInfo(product.category);
    const hasDiscount = !!product.previousPrice && product.previousPrice > product.price;

    const add = () => {
        addToCart(product, 1);
        setAdded(true);
        window.setTimeout(() => setAdded(false), 1800);
    };

    return (
        <article className="tile">
            <Link to={`/produtos/${product.id}`} className="tile-media" tabIndex={-1} aria-hidden="true">
                <ProductVisual product={product} />
                {product.badge && <span className="tile-badge mono">{product.badge}</span>}
            </Link>
            <div className="tile-body">
                <p className="tile-meta mono">
                    <span>{line?.short ?? product.category}</span>
                    {product.ca && <span>CA {product.ca}</span>}
                </p>
                <h3 className="tile-name"><Link to={`/produtos/${product.id}`}>{product.name}</Link></h3>
                <div className="tile-foot">
                    <p className="tile-price">
                        {hasDiscount && <s className="muted">R$ {brl(product.previousPrice!)}</s>}
                        {product.price > 0 ? <b>R$ {brl(product.price)}</b> : <span>Preço sob consulta</span>}
                    </p>
                    <button className={`tile-add${added ? ' is-added' : ''}`} onClick={add} aria-label={`Adicionar ${product.name} ao orçamento`}>
                        {added ? <Check size={16} /> : <Plus size={16} />}
                        <span>{added ? 'Adicionado' : 'Orçamento'}</span>
                    </button>
                </div>
            </div>
        </article>
    );
};
