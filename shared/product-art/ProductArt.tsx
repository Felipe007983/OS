import { useId } from 'react';
import { MODELS, renderModel, type ArtOpts } from './models';

export interface ArtSource { art?: string; color?: string; artOpts?: ArtOpts; artParts?: string[]; name?: string }

/** Ilustração do produto (montado, ou parcialmente explodido com `explode`). */
export const ProductArt = ({ product, className, explode = 0 }: { product: ArtSource; className?: string; explode?: number }) => {
    const uid = useId().replace(/:/g, '');
    const model = MODELS[product.art ?? 'conjunto'] ?? MODELS.conjunto;
    return (
        <svg viewBox="-10 -10 220 220" className={className} role="img" aria-label={product.name ?? 'Produto'}>
            {renderModel(model, product.color ?? '#2347C4', explode, { ...product.artOpts, uid }, product.artParts)}
        </svg>
    );
};
