import { useEffect, useState } from 'react';
import { api } from './api';

/** Busca dados da API com estados de carregando e erro. `deps` refaz a busca. */
export const useFetch = <T,>(url: string | null, deps: unknown[] = []) => {
    const [data, setData] = useState<T | null>(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const [tick, setTick] = useState(0);
    useEffect(() => {
        if (!url) return;
        let alive = true;
        setLoading(true);
        api.get<T>(url)
            .then(d => { if (alive) { setData(d); setError(''); } })
            .catch(e => { if (alive) setError(e.message); })
            .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [url, tick, ...deps]);
    return { data, error, loading, reload: () => setTick(t => t + 1), setData };
};

/** Atraso na digitação antes de buscar. */
export const useDebounced = <T,>(value: T, ms = 300) => {
    const [v, setV] = useState(value);
    useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
    return v;
};

