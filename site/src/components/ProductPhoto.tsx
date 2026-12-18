import type { Product } from '../data/products';
import { coverPhoto } from '../lib/photos';

/** Foto real do produto num quadro de proporção fixa. Sem foto, mostra a marca em marca-d'água. */
export const ProductPhoto = ({ product, src, className = '', eager = false }: { product: Pick<Product, 'name' | 'photos' | 'image'>; src?: string; className?: string; eager?: boolean }) => {
    const url = src ?? coverPhoto(product);
    return (
        <div className={`ph ${className}`}>
            {url
                ? <img src={url} alt={product.name} loading={eager ? 'eager' : 'lazy'} decoding="async" />
                : <span className="ph-empty"><img src="/logo-mark.png" alt="" /></span>}
        </div>
    );
};
