import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import api from '../lib/api';
import { api as platform, ApiError, type Me } from '../modules/estoque/api';
import type { User } from '../types';

/**
 * Login único do Sistema de Gestão.
 *
 * - Equipe interna: entra pela API da plataforma (cookie HttpOnly). As permissões dela definem os módulos:
 *   Estoque, Comercial, Administração e Ordens de Serviço (production.view / production.manage).
 *   A API de OS reconhece o mesmo cookie e devolve o usuário correspondente (ADMIN ou CONSULTA).
 * - Costureiras e acessos locais da OS: login próprio da API de OS (token JWT), só com o módulo de OS.
 */

export interface Modules {
  estoque: boolean;
  comercial: boolean;
  os: boolean;
  administracao: boolean;
}

interface AuthContextType {
  loading: boolean;
  /** Usuário da plataforma (equipe interna). null para costureiras. */
  me: Me | null;
  /** Usuário no módulo de OS (equipe ou costureira). null se não tiver acesso às OS. */
  user: User | null;
  can: (perm: string) => boolean;
  modules: Modules;
  displayName: string;
  roleLabel: string;
  /** Opera as OS (cria, edita, confere, paga) */
  isAdmin: boolean;
  /** Vê todas as OS (administrador ou consulta) */
  isStaff: boolean;
  isSeamstress: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

const clearLocalToken = () => {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
};

const COMERCIAL_PERMS = ['sales.view', 'quotes.view'];
const ADMIN_PERMS = ['users.manage', 'audit.view', 'site.manage'];

async function loadOsUser(): Promise<User | null> {
  try {
    const res = await api.get<User>('/auth/me');
    return res.data;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    // 1. Sessão do login único (equipe)
    let platformMe: Me | null = null;
    try {
      platformMe = await platform.get<Me>('/api/auth/me');
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) {
        // plataforma fora do ar: segue para o acesso local, se houver
      }
    }
    if (platformMe) {
      clearLocalToken();
      setMe(platformMe);
      const canOs = !platformMe.mustChangePassword &&
        (platformMe.permissions.includes('production.view') || platformMe.permissions.includes('production.manage'));
      setUser(canOs ? await loadOsUser() : null);
      return;
    }

    // 2. Acesso local da OS (costureiras)
    setMe(null);
    if (localStorage.getItem('token')) {
      try {
        const res = await api.get<User>('/auth/me');
        setUser(res.data);
        localStorage.setItem('user', JSON.stringify(res.data));
      } catch (err: unknown) {
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 401) {
          clearLocalToken();
          setUser(null);
        } else {
          // Falha de rede: mantém o usuário salvo
          const saved = localStorage.getItem('user');
          setUser(saved ? (JSON.parse(saved) as User) : null);
        }
      }
    } else {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    load().finally(() => setLoading(false));
  }, [load]);

  const login = useCallback(async (email: string, password: string) => {
    try {
      await platform.post('/api/auth/login', { email, password });
      clearLocalToken();
      await load();
      return;
    } catch (e) {
      // Bloqueio ou limite de tentativas na plataforma: mostra a mensagem dela
      if (e instanceof ApiError && e.status !== 401 && e.status !== 0 && e.status < 500) throw e;
    }
    try {
      const res = await api.post('/auth/login', { email, password });
      localStorage.setItem('token', res.data.token);
      localStorage.setItem('user', JSON.stringify(res.data.user));
      setMe(null);
      setUser(res.data.user);
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 401 || status === 400) throw new Error('E-mail ou senha incorretos');
      if (status === 429) throw new Error('Muitas tentativas de login. Aguarde 15 minutos.');
      throw new Error('Não foi possível entrar agora. Verifique a conexão e tente de novo.');
    }
  }, [load]);

  const logout = useCallback(async () => {
    if (me) await platform.post('/api/auth/logout').catch(() => undefined);
    clearLocalToken();
    setMe(null);
    setUser(null);
  }, [me]);

  const refresh = useCallback(async () => {
    await load();
  }, [load]);

  const value = useMemo<AuthContextType>(() => {
    const perms = new Set(me?.permissions ?? []);
    const can = (p: string) => perms.has(p);
    const isAdmin = user?.role === 'ADMIN';
    const isStaff = isAdmin || user?.role === 'CONSULTA';
    const ready = !!me && !me.mustChangePassword;
    return {
      loading,
      me,
      user,
      can,
      modules: {
        estoque: ready && (can('stock.view') || can('products.view')),
        comercial: ready && COMERCIAL_PERMS.some(can),
        os: !!user,
        administracao: ready && ADMIN_PERMS.some(can),
      },
      displayName: me?.name ?? user?.name ?? '',
      roleLabel: me?.roleLabel ?? (user?.role === 'COSTUREIRA' ? 'Costureira' : user?.role === 'ADMIN' ? 'Administrador' : ''),
      isAdmin,
      isStaff,
      isSeamstress: user?.role === 'COSTUREIRA',
      login,
      logout,
      refresh,
    };
  }, [loading, me, user, login, logout, refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
