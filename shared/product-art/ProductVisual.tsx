import { ProductArt, type ArtSource } from './ProductArt';

export interface VisualProduct extends ArtSource {
    /** Foto principal. Sem ilustração (art), a foto é usada. */
    image?: string;
}

const isPlaceholder = (url?: string) => !url || url.includes('placehold.co');

/** Ilustração do produto num "palco". Produtos sem ilustração usam a foto. */
export const ProductVisual = ({ product, size = 'md' }: { product: VisualProduct; size?: 'sm' | 'md' | 'lg' }) => (
    <div className={`pv pv-${size}`}>
        {product.art || isPlaceholder(product.image)
            ? <ProductArt product={product} className="pv-art" />
            : <img src={product.image} alt={product.name ?? ''} className="pv-img" loading="lazy" />}
    </div>
);
