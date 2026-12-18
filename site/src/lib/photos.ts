import type { Product } from '../data/products';
import { mediaUrl } from './api';

/**
 * Fotos reais recortadas a partir das artes de anúncio (public/products), sem texto,
 * logotipo ou telefone por cima. Ficam em public/fotos com o mesmo nome, em .jpg.
 */
const CLEAN = new Set([
    '1000321381-768x1024',
    '1000349938-768x1024',
    '1000352596',
    '1000352598-909x1024',
    '1000354553-709x1024',
    '1000354554-709x1024',
    '1000362797-768x1024',
    '1000369061-576x1024',
    '1000371340-768x1024',
    '1000371342-768x1024',
    '1000371344-768x1024',
    '1000371346-768x1024',
    '1000373997-768x1024',
    '1000373998-1',
    '1000381716',
    '1000381722-709x1024',
    '1000381731',
    '1000381732',
    '1000381733-920x1024',
    '1000381734',
    '1000381738',
    '1000381739',
    '1000381740-1',
    '1000381741',
    '1000381742',
    '1000381743',
    'IMG-20230920-WA0181',
    'IMG-20250502-WA00691-768x1024',
    'IMG_20250417_010643_326-576x1024',
]);

/** Troca a arte de anúncio pela versão recortada, quando existe. Outros endereços passam direto. */
export const cleanPhoto = (url: string) => {
    const m = url.match(/\/products\/([^/?#]+)\.(jpe?g|png|webp)$/i);
    return m && CLEAN.has(m[1]) ? `/fotos/${m[1]}.jpg` : mediaUrl(url);
};

const isPlaceholder = (url?: string) => !url || url.includes('placehold.co');

/** Todas as fotos do produto, já recortadas. */
export const photosOf = (p: Pick<Product, 'photos' | 'image'>) =>
    (p.photos?.length ? p.photos : isPlaceholder(p.image) ? [] : [p.image]).map(cleanPhoto);

/** Foto principal do produto (ou undefined se não houver). */
export const coverPhoto = (p: Pick<Product, 'photos' | 'image'>) => photosOf(p)[0];
