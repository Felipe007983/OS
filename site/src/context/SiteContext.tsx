import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { products as fallbackProducts, type Product } from '../data/products';
import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS, buildWaLink, type CategoryInfo, type SiteSettings } from '../config/site';
import { apiUrl } from '../lib/api';

interface SiteData {
    settings: SiteSettings;
    categories: CategoryInfo[];
    /** Somente produtos visíveis no site */
    products: Product[];
    waLink: (text?: string) => string;
    categoryInfo: (key: string) => CategoryInfo | undefined;
    /** Recarrega do servidor (usado depois de salvar no painel) */
    reload: () => Promise<void>;
}

const Ctx = createContext<SiteData | null>(null);

/**
 * Dados do site. Começa com o catálogo embutido no código e, assim que o servidor responde,
 * passa a usar o que foi cadastrado no painel /admin.
 */
export const SiteProvider = ({ children }: { children: ReactNode }) => {
    const [settings, setSettings] = useState<SiteSettings>(DEFAULT_SETTINGS);
    const [categories, setCategories] = useState<CategoryInfo[]>(DEFAULT_CATEGORIES);
    const [products, setProducts] = useState<Product[]>(fallbackProducts);

    const reload = useCallback(async () => {
        try {
            const r = await fetch(apiUrl('/api/public/catalog'), { cache: 'no-store' });
            if (!r.ok) return;
            const d = await r.json();
            setSettings({ ...DEFAULT_SETTINGS, ...d.settings });
            setCategories(d.categories);
            setProducts(d.products);
        } catch {
            /* servidor fora do ar: mantém o catálogo embutido */
        }
    }, []);

    // carga inicial: o setState acontece só depois da resposta do servidor
    // eslint-disable-next-line react-hooks/set-state-in-effect
    useEffect(() => { reload(); }, [reload]);

    const value = useMemo<SiteData>(() => ({
        settings,
        categories,
        products: products.filter(p => p.isVisible !== false),
        waLink: (text?: string) => buildWaLink(settings.whatsapp, text),
        categoryInfo: (key: string) => categories.find(c => c.key === key),
        reload,
    }), [settings, categories, products, reload]);

    return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export const useSite = () => {
    const c = useContext(Ctx);
    if (!c) throw new Error('useSite precisa estar dentro de SiteProvider');
    return c;
};
