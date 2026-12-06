import { NavLink, useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { visibleNav } from '../app/navigation';
import { useAccess } from './Layout';
import { cn } from '../lib/utils';

interface MobileBottomNavProps {
  onOpenMenu: () => void;
}

const SHORT: Record<string, string> = {
  'Painel do estoque': 'Painel',
  'Produtos e materiais': 'Produtos',
  Movimentações: 'Movimentar',
  'Painel das OS': 'Painel',
  'Meu painel': 'Início',
  'Ordens de serviço': 'Ordens',
  'Minhas ordens': 'Ordens',
  'Meus pagamentos': 'Pagamentos',
  'Pedidos de venda': 'Vendas',
  'Orçamentos do site': 'Orçamentos',
};

/** Atalhos do módulo atual no celular (o menu completo abre pelo botão "Menu"). */
export function MobileBottomNav({ onOpenMenu }: MobileBottomNavProps) {
  const access = useAccess();
  const { pathname } = useLocation();
  const sections = visibleNav(access);
  const current =
    sections.find((s) => s.items.some((i) => pathname === i.to || pathname.startsWith(`${i.to}/`))) ?? sections[0];
  const items = (current?.items ?? []).slice(0, 4);

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 pb-safe backdrop-blur print:hidden lg:hidden" aria-label="Atalhos do módulo">
      <div className="mx-auto flex max-w-lg items-stretch justify-around">
        {items.map((item) => (
          <NavLink
            key={item.to + item.label}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'relative flex min-h-[58px] flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-[10.5px] font-semibold transition',
                isActive ? 'text-ink-800' : 'text-slate-400'
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive && <span className="absolute top-0 h-[3px] w-8 rounded-b bg-signal" />}
                <item.icon className="h-5 w-5" strokeWidth={1.8} />
                <span className="max-w-full truncate">{SHORT[item.label] ?? item.label}</span>
              </>
            )}
          </NavLink>
        ))}
        <button
          type="button"
          onClick={onOpenMenu}
          className="flex min-h-[58px] flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-[10.5px] font-semibold text-slate-400 active:text-ink-800"
        >
          <Menu className="h-5 w-5" strokeWidth={1.8} />
          Menu
        </button>
      </div>
    </nav>
  );
}
