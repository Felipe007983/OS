import {
  AlertTriangle,
  ArrowLeftRight,
  ClipboardCheck,
  ClipboardList,
  Contact,
  DollarSign,
  Factory,
  FileBarChart,
  Globe,
  Inbox,
  LayoutDashboard,
  Package,
  Ruler,
  ScrollText,
  Shirt,
  ShoppingBag,
  Tags,
  Truck,
  UserCog,
  Users,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Rota exata (não marca como ativa nas sub-rotas) */
  end?: boolean;
  /** Regra de acesso; o item some do menu quando falsa */
  show: (a: Access) => boolean;
}

export interface NavSection {
  id: 'estoque' | 'ordens-servico' | 'comercial' | 'cadastros' | 'administracao';
  title: string;
  items: NavItem[];
}

export interface Access {
  can: (perm: string) => boolean;
  platform: boolean;
  osStaff: boolean;
  osAdmin: boolean;
  seamstress: boolean;
}

const p = (perm: string) => (a: Access) => a.platform && a.can(perm);

/**
 * Menu do Sistema de Gestão. Cada módulo é uma seção; novos recursos entram aqui
 * e em src/modules/<módulo>/routes.tsx, sem criar outra aplicação.
 */
export const NAV: NavSection[] = [
  {
    id: 'estoque',
    title: 'Estoque',
    items: [
      { to: '/estoque', label: 'Painel do estoque', icon: LayoutDashboard, end: true, show: p('dashboard.view') },
      { to: '/estoque/produtos', label: 'Produtos e materiais', icon: Package, show: p('products.view') },
      { to: '/estoque/movimentacoes', label: 'Movimentações', icon: ArrowLeftRight, show: p('stock.view') },
      { to: '/estoque/inventario', label: 'Inventário', icon: ClipboardCheck, show: p('stock.view') },
      { to: '/estoque/alertas', label: 'Alertas', icon: AlertTriangle, show: p('stock.view') },
      { to: '/estoque/producao', label: 'Ordens de produção', icon: Factory, show: p('production.view') },
      { to: '/estoque/relatorios', label: 'Relatórios', icon: FileBarChart, show: p('dashboard.view') },
    ],
  },
  {
    id: 'ordens-servico',
    title: 'Ordens de serviço',
    items: [
      { to: '/ordens-servico', label: 'Painel das OS', icon: LayoutDashboard, end: true, show: (a) => a.osStaff },
      { to: '/ordens-servico', label: 'Meu painel', icon: LayoutDashboard, end: true, show: (a) => a.seamstress },
      { to: '/ordens-servico/ordens', label: 'Ordens de serviço', icon: ClipboardList, show: (a) => a.osStaff },
      { to: '/ordens-servico/ordens', label: 'Minhas ordens', icon: ClipboardList, show: (a) => a.seamstress },
      { to: '/ordens-servico/pagamentos', label: 'Pagamentos', icon: DollarSign, show: (a) => a.osStaff },
      { to: '/ordens-servico/pagamentos', label: 'Meus pagamentos', icon: DollarSign, show: (a) => a.seamstress },
      { to: '/ordens-servico/costureiras', label: 'Costureiras', icon: Users, show: (a) => a.osStaff },
      { to: '/ordens-servico/produtos', label: 'Peças e preços de costura', icon: Shirt, show: (a) => a.osStaff },
    ],
  },
  {
    id: 'comercial',
    title: 'Comercial',
    items: [
      { to: '/comercial/vendas', label: 'Pedidos de venda', icon: ShoppingBag, show: p('sales.view') },
      { to: '/comercial/clientes', label: 'Clientes', icon: Contact, show: p('sales.view') },
      { to: '/comercial/orcamentos', label: 'Orçamentos do site', icon: Inbox, show: p('quotes.view') },
    ],
  },
  {
    id: 'cadastros',
    title: 'Cadastros',
    items: [
      { to: '/estoque/fornecedores', label: 'Fornecedores', icon: Truck, show: p('suppliers.view') },
      { to: '/estoque/categorias', label: 'Categorias', icon: Tags, show: p('catalog.manage') },
      { to: '/estoque/unidades', label: 'Unidades', icon: Ruler, show: p('catalog.manage') },
      { to: '/estoque/locais', label: 'Locais de estoque', icon: Warehouse, show: p('catalog.manage') },
    ],
  },
  {
    id: 'administracao',
    title: 'Administração',
    items: [
      { to: '/administracao/usuarios', label: 'Usuários da equipe', icon: UserCog, show: p('users.manage') },
      { to: '/ordens-servico/usuarios', label: 'Acessos das costureiras', icon: Users, show: (a) => a.osAdmin },
      { to: '/administracao/auditoria', label: 'Auditoria', icon: ScrollText, show: p('audit.view') },
      { to: '/ordens-servico/auditoria', label: 'Auditoria das OS', icon: ScrollText, show: (a) => a.osAdmin },
      { to: '/administracao/site', label: 'Site institucional', icon: Globe, show: p('site.manage') },
    ],
  },
];

export const visibleNav = (a: Access) =>
  NAV.map((s) => ({ ...s, items: s.items.filter((i) => i.show(a)) })).filter((s) => s.items.length > 0);

/** Primeira tela que o usuário pode abrir (destino de "/"). */
export const homePath = (a: Access) => visibleNav(a)[0]?.items[0]?.to ?? '/sem-acesso';

/** Título do módulo atual, exibido na barra superior. */
export const sectionForPath = (path: string, a: Access) => {
  const sections = visibleNav(a);
  let best: { section: NavSection; item: NavItem } | null = null;
  for (const section of sections) {
    for (const item of section.items) {
      const match = item.end ? path === item.to : path === item.to || path.startsWith(`${item.to}/`);
      if (match && (!best || item.to.length > best.item.to.length)) best = { section, item };
    }
  }
  return best;
};
