import { lazy } from 'react';
import { Outlet, Route } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { AdminRoute, StaffRoute } from '../../components/AdminRoute';
import { NoAccess } from '../../components/NoAccess';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ServiceOrdersPage = lazy(() => import('./pages/ServiceOrdersPage').then((m) => ({ default: m.ServiceOrdersPage })));
const ServiceOrderFormPage = lazy(() => import('./pages/ServiceOrderFormPage').then((m) => ({ default: m.ServiceOrderFormPage })));
const ServiceOrderDetailPage = lazy(() => import('./pages/ServiceOrderDetailPage').then((m) => ({ default: m.ServiceOrderDetailPage })));
const PaymentsPage = lazy(() => import('./pages/PaymentsPage').then((m) => ({ default: m.PaymentsPage })));
const ThirdPartiesPage = lazy(() => import('./pages/ThirdPartiesPage').then((m) => ({ default: m.ThirdPartiesPage })));
const ProductsPage = lazy(() => import('./pages/ProductsPage').then((m) => ({ default: m.ProductsPage })));
const AuditPage = lazy(() => import('./pages/AuditPage').then((m) => ({ default: m.AuditPage })));
const UsersPage = lazy(() => import('./pages/UsersPage').then((m) => ({ default: m.UsersPage })));

function OsScope() {
  const { user } = useAuth();
  if (!user) return <NoAccess text="Seu perfil não tem acesso às ordens de serviço." />;
  return <Outlet />;
}

/** Módulo de Ordens de Serviço: /ordens-servico */
export const ordensServicoRoutes = () => (
  <Route path="ordens-servico" element={<OsScope />}>
    <Route index element={<DashboardPage />} />
    <Route path="ordens" element={<ServiceOrdersPage />} />
    <Route path="ordens/nova" element={<AdminRoute><ServiceOrderFormPage /></AdminRoute>} />
    <Route path="ordens/:id" element={<ServiceOrderDetailPage />} />
    <Route path="ordens/:id/editar" element={<AdminRoute><ServiceOrderFormPage /></AdminRoute>} />
    <Route path="pagamentos" element={<PaymentsPage />} />
    <Route path="costureiras" element={<StaffRoute><ThirdPartiesPage /></StaffRoute>} />
    <Route path="produtos" element={<StaffRoute><ProductsPage /></StaffRoute>} />
    <Route path="usuarios" element={<AdminRoute><UsersPage /></AdminRoute>} />
    <Route path="auditoria" element={<AdminRoute><AuditPage /></AdminRoute>} />
  </Route>
);
