import { Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ExternalLink, KeyRound, LogOut, Menu, Plus, Search, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { sectionForPath, visibleNav, type Access } from '../app/navigation';
import { Logo } from './Logo';
import { Modal } from './Modal';
import { MobileBottomNav } from './MobileBottomNav';
import { ChangePasswordForm } from './ChangePasswordForm';
import { LoadingState } from './ui';
import { cn, initials } from '../lib/utils';

const SITE_URL = import.meta.env.VITE_SITE_URL || '';

export function useAccess(): Access {
  const { can, me, isStaff, isAdmin, isSeamstress } = useAuth();
  return useMemo(
    () => ({ can, platform: !!me && !me.mustChangePassword, osStaff: isStaff, osAdmin: isAdmin, seamstress: isSeamstress }),
    [can, me, isStaff, isAdmin, isSeamstress]
  );
}

/** Estrutura comum do Sistema de Gestão: menu por módulo, barra superior e área de conteúdo. */
export function Layout() {
  const { displayName, roleLabel, logout, me, isAdmin, modules } = useAuth();
  const toast = useToast();
  const access = useAccess();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const userRef = useRef<HTMLDivElement>(null);

  const sections = visibleNav(access);
  const current = sectionForPath(location.pathname, access);

  useEffect(() => {
    setMenuOpen(false);
    setUserOpen(false);
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  useEffect(() => {
    if (!userOpen) return;
    const close = (e: MouseEvent) => {
      if (userRef.current && !userRef.current.contains(e.target as Node)) setUserOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [userOpen]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const search = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get('q') || '').trim();
    if (q) navigate(`/estoque/produtos?busca=${encodeURIComponent(q)}`);
  };

  return (
    <div className="flex min-h-screen bg-[#F4F5F8]">
      {menuOpen && <div className="modal-backdrop fixed inset-0 z-40 bg-[#0E1024]/50 lg:hidden" onClick={() => setMenuOpen(false)} />}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex h-dvh w-[272px] shrink-0 flex-col bg-ink-900 text-ink-200 transition-transform duration-200 print:hidden',
          'lg:sticky lg:top-0 lg:z-auto lg:w-[248px] lg:translate-x-0',
          menuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        )}
        aria-label="Menu do Sistema de Gestão"
      >
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-white/[0.07] px-5">
          <Logo size="xs" />
          <div className="min-w-0 leading-tight">
            <p className="truncate text-[13px] font-semibold text-white">Alliança Safety</p>
            <p className="text-[11px] text-ink-300">Sistema de Gestão</p>
          </div>
          <button className="ml-auto rounded-md p-1.5 text-ink-300 hover:bg-white/10 lg:hidden" onClick={() => setMenuOpen(false)} aria-label="Fechar menu">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="min-h-0 flex-1 space-y-6 overflow-y-auto px-3 py-5">
          {sections.map((section) => (
            <div key={section.id}>
              <p className="mb-1.5 px-3 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-ink-400">{section.title}</p>
              <div className="space-y-px">
                {section.items.map((item) => (
                  <NavLink
                    key={`${section.id}-${item.label}`}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cn(
                        'relative flex items-center gap-2.5 rounded-md px-3 py-[7px] text-[13.5px] font-medium transition-colors',
                        isActive ? 'bg-white/[0.08] text-white' : 'text-ink-200 hover:bg-white/[0.05] hover:text-white'
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span className="absolute inset-y-2 left-0 w-[3px] rounded-r bg-signal" />}
                        <item.icon className={cn('h-4 w-4 shrink-0', isActive ? 'text-signal' : 'text-ink-400')} strokeWidth={1.8} />
                        <span className="truncate">{item.label}</span>
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-white/[0.07] p-3">
          <div className="flex items-center gap-3 px-2 py-1.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-semibold text-white">
              {initials(displayName)}
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[13px] font-semibold text-white">{displayName}</p>
              <p className="truncate text-[11px] text-ink-300">{roleLabel}</p>
            </div>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur print:hidden lg:px-8">
          <button className="-ml-1 rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Abrir menu">
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">{current?.section.title ?? 'Sistema de Gestão'}</p>
            <p className="truncate text-sm font-semibold text-slate-900">{current?.item.label ?? ''}</p>
          </div>

          {modules.estoque && (
            <form onSubmit={search} role="search" className="ml-6 hidden max-w-sm flex-1 md:block">
              <label className="relative block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  name="q"
                  className="h-9 w-full rounded-md border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-ink-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-ink-500/10"
                  placeholder="Buscar produto por nome, SKU, CA ou código"
                  aria-label="Buscar produto no estoque"
                />
              </label>
            </form>
          )}

          <div className="ml-auto flex items-center gap-2">
            {isAdmin && (
              <Link to="/ordens-servico/ordens/nova" className="hidden h-9 items-center gap-1.5 rounded-md bg-ink-800 px-3 text-sm font-semibold text-white transition hover:bg-ink-700 sm:inline-flex">
                <Plus className="h-4 w-4" /> Nova OS
              </Link>
            )}
            <div className="relative" ref={userRef}>
              <button
                onClick={() => setUserOpen((v) => !v)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-ink-800 text-xs font-semibold text-white ring-offset-2 transition hover:ring-2 hover:ring-ink-300"
                aria-haspopup="menu"
                aria-expanded={userOpen}
                aria-label="Menu do usuário"
              >
                {initials(displayName)}
              </button>
              {userOpen && (
                <div role="menu" className="absolute right-0 mt-2 w-64 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                  <div className="border-b border-slate-100 px-4 py-3">
                    <p className="truncate text-sm font-semibold text-slate-900">{displayName}</p>
                    <p className="truncate text-xs text-slate-500">{me?.email ?? roleLabel}</p>
                  </div>
                  {me && (
                    <button role="menuitem" onClick={() => { setUserOpen(false); setPwOpen(true); }} className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50">
                      <KeyRound className="h-4 w-4 text-slate-400" /> Trocar senha
                    </button>
                  )}
                  {SITE_URL && (
                    <a role="menuitem" href={SITE_URL} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                      <ExternalLink className="h-4 w-4 text-slate-400" /> Ver o site institucional
                    </a>
                  )}
                  <button role="menuitem" onClick={handleLogout} className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-red-600 hover:bg-red-50">
                    <LogOut className="h-4 w-4" /> Sair
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main key={location.pathname} className="page-enter flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-12 lg:pt-7">
          <Suspense fallback={<LoadingState />}>
            <Outlet />
          </Suspense>
        </main>

        <MobileBottomNav onOpenMenu={() => setMenuOpen(true)} />
      </div>

      <Modal open={pwOpen} onClose={() => setPwOpen(false)} title="Trocar senha" size="sm">
        <ChangePasswordForm
          onDone={() => {
            setPwOpen(false);
            toast.success('Senha alterada. As outras sessões foram encerradas.');
          }}
        />
      </Modal>
    </div>
  );
}
