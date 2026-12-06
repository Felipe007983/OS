import { lazy, type ReactNode } from 'react';
import { Outlet, Route } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { NoAccess } from '../../components/NoAccess';
import './estoque.css';

const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const ProductsPage = lazy(() => import('./pages/Products').then((m) => ({ default: m.ProductsPage })));
const ProductEdit = lazy(() => import('./pages/ProductEdit').then((m) => ({ default: m.ProductEdit })));
const MovementsPage = lazy(() => import('./pages/Movements').then((m) => ({ default: m.MovementsPage })));
const InventoryPage = lazy(() => import('./pages/Inventory').then((m) => ({ default: m.InventoryPage })));
const InventoryDetail = lazy(() => import('./pages/Inventory').then((m) => ({ default: m.InventoryDetail })));
const AlertsPage = lazy(() => import('./pages/Alerts').then((m) => ({ default: m.AlertsPage })));
const CategoriesPage = lazy(() => import('./pages/Registries').then((m) => ({ default: m.CategoriesPage })));
const UnitsPage = lazy(() => import('./pages/Registries').then((m) => ({ default: m.UnitsPage })));
const LocationsPage = lazy(() => import('./pages/Registries').then((m) => ({ default: m.LocationsPage })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const QuotesPage = lazy(() => import('./pages/Quotes').then((m) => ({ default: m.QuotesPage })));
const UsersPage = lazy(() => import('./pages/Users').then((m) => ({ default: m.UsersPage })));
const AuditPage = lazy(() => import('./pages/Audit').then((m) => ({ default: m.AuditPage })));
const ProductionPage = lazy(() => import('./pages/Production').then((m) => ({ default: m.ProductionPage })));
const ProductionDetail = lazy(() => import('./pages/ProductionDetail').then((m) => ({ default: m.ProductionDetail })));
const SuppliersPage = lazy(() => import('./pages/Suppliers').then((m) => ({ default: m.SuppliersPage })));
const SupplierDetail = lazy(() => import('./pages/Suppliers').then((m) => ({ default: m.SupplierDetail })));
const ReportsPage = lazy(() => import('./pages/Reports').then((m) => ({ default: m.ReportsPage })));
const CustomersPage = lazy(() => import('./pages/Customers').then((m) => ({ default: m.CustomersPage })));
const CustomerDetailPage = lazy(() => import('./pages/Customers').then((m) => ({ default: m.CustomerDetailPage })));
const SalesOrdersPage = lazy(() => import('./pages/SalesOrders').then((m) => ({ default: m.SalesOrdersPage })));
const SalesOrderDetail = lazy(() => import('./pages/SalesOrders').then((m) => ({ default: m.SalesOrderDetail })));

/** Área das telas da plataforma: aplica o estilo do módulo (.mod-estoque). */
export function PlatformScope() {
  const { me } = useAuth();
  if (!me) return <NoAccess />;
  return (
    <div className="mod-estoque">
      <Outlet />
    </div>
  );
}

/** Mostra a tela só para quem tem a permissão (a API confere de novo em cada rota). */
function Can({ perm, children }: { perm: string; children: ReactNode }) {
  const { can } = useAuth();
  return can(perm) ? <>{children}</> : <NoAccess />;
}

const guard = (perm: string, el: ReactNode) => <Can perm={perm}>{el}</Can>;

/** Módulo de Estoque: /estoque */
export const estoqueRoutes = () => (
  <Route path="estoque" element={<PlatformScope />}>
    <Route index element={guard('dashboard.view', <Dashboard />)} />
    <Route path="produtos" element={guard('products.view', <ProductsPage />)} />
    <Route path="produtos/novo" element={guard('products.manage', <ProductEdit />)} />
    <Route path="produtos/:id" element={guard('products.view', <ProductEdit />)} />
    <Route path="movimentacoes" element={guard('stock.view', <MovementsPage />)} />
    <Route path="inventario" element={guard('stock.view', <InventoryPage />)} />
    <Route path="inventario/:id" element={guard('stock.view', <InventoryDetail />)} />
    <Route path="alertas" element={guard('stock.view', <AlertsPage />)} />
    <Route path="producao" element={guard('production.view', <ProductionPage />)} />
    <Route path="producao/:id" element={guard('production.view', <ProductionDetail />)} />
    <Route path="relatorios" element={guard('dashboard.view', <ReportsPage />)} />
    <Route path="fornecedores" element={guard('suppliers.view', <SuppliersPage />)} />
    <Route path="fornecedores/novo" element={guard('suppliers.manage', <SupplierDetail />)} />
    <Route path="fornecedores/:id" element={guard('suppliers.view', <SupplierDetail />)} />
    <Route path="categorias" element={guard('catalog.manage', <CategoriesPage />)} />
    <Route path="unidades" element={guard('catalog.manage', <UnitsPage />)} />
    <Route path="locais" element={guard('catalog.manage', <LocationsPage />)} />
  </Route>
);

/** Comercial: pedidos de venda, clientes e orçamentos recebidos pelo site */
export const comercialRoutes = () => (
  <Route path="comercial" element={<PlatformScope />}>
    <Route path="vendas" element={guard('sales.view', <SalesOrdersPage />)} />
    <Route path="vendas/novo" element={guard('sales.manage', <SalesOrderDetail />)} />
    <Route path="vendas/:id" element={guard('sales.view', <SalesOrderDetail />)} />
    <Route path="clientes" element={guard('sales.view', <CustomersPage />)} />
    <Route path="clientes/novo" element={guard('sales.manage', <CustomerDetailPage />)} />
    <Route path="clientes/:id" element={guard('sales.view', <CustomerDetailPage />)} />
    <Route path="orcamentos" element={guard('quotes.view', <QuotesPage />)} />
  </Route>
);

/** Administração: usuários da equipe, auditoria e conteúdo do site institucional */
export const administracaoRoutes = () => (
  <Route path="administracao" element={<PlatformScope />}>
    <Route path="usuarios" element={guard('users.manage', <UsersPage />)} />
    <Route path="auditoria" element={guard('audit.view', <AuditPage />)} />
    <Route path="site" element={guard('site.manage', <SettingsPage />)} />
  </Route>
);
