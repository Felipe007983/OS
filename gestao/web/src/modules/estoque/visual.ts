import type { Product } from './api';
import type { VisualProduct } from '@product-art/ProductVisual';

/** Converte o produto do estoque para a ilustração compartilhada (miniatura). */
export const toVisual = (p: Product): VisualProduct => ({
    name: p.name, image: p.art ? '' : p.photos[0] ?? '',
    art: p.art?.art, color: p.art?.color, artOpts: p.art?.artOpts, artParts: p.art?.artParts,
});
