import { useCallback } from 'react';
import { ApiError, type Me } from './api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

interface Session {
    me: Me;
    can: (perm: string) => boolean;
    /** Executa uma ação, mostra o aviso de sucesso ou o erro legível, e devolve o resultado (ou undefined se falhar). */
    run: <T>(action: () => Promise<T>, ok?: string) => Promise<T | undefined>;
    logout: () => Promise<void>;
    refreshMe: () => Promise<void>;
}

/** Sessão do módulo de estoque: a mesma do login único do Sistema de Gestão. */
export const useSession = (): Session => {
    const { me, can, logout, refresh } = useAuth();
    const toast = useToast();

    const run = useCallback(async <T,>(action: () => Promise<T>, ok?: string) => {
        try {
            const r = await action();
            if (ok) toast.success(ok);
            return r;
        } catch (e) {
            if (e instanceof ApiError && e.status === 401) { await logout(); return; }
            toast.error(e instanceof Error ? e.message : 'Não foi possível concluir');
        }
    }, [toast, logout]);

    if (!me) throw new Error('Módulo de estoque sem sessão da plataforma');
    return { me, can, run, logout, refreshMe: refresh };
};
