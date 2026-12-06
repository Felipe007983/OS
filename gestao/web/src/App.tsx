import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Layout, useAccess } from './components/Layout';
import { NoAccess } from './components/NoAccess';
import { homePath } from './app/navigation';
import { LoginPage } from './pages/LoginPage';
import { AcceptancePublicPage } from './modules/ordens-servico/pages/AcceptancePublicPage';
import { SignOrderPage } from './modules/ordens-servico/pages/SignOrderPage';
import { ordensServicoRoutes } from './modules/ordens-servico/routes';
import { administracaoRoutes, comercialRoutes, estoqueRoutes } from './modules/estoque/routes';

/** "/" abre o primeiro módulo que o usuário pode usar. */
function Home() {
  const to = homePath(useAccess());
  return to === '/sem-acesso' ? <NoAccess /> : <Navigate to={to} replace />;
}

/** Endereços antigos do sistema de OS (links salvos e favoritos continuam funcionando). */
function LegacyOrder({ suffix = '' }: { suffix?: string }) {
  const { id } = useParams();
  return <Navigate to={`/ordens-servico/ordens/${id}${suffix}`} replace />;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            {/* Páginas públicas enviadas às costureiras por WhatsApp */}
            <Route path="/aceite/:token" element={<AcceptancePublicPage />} />
            <Route path="/assinar/:token" element={<SignOrderPage />} />

            <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
              <Route index element={<Home />} />
              {estoqueRoutes()}
              {ordensServicoRoutes()}
              {comercialRoutes()}
              {administracaoRoutes()}

              <Route path="/ordens" element={<Navigate to="/ordens-servico/ordens" replace />} />
              <Route path="/ordens/nova" element={<Navigate to="/ordens-servico/ordens/nova" replace />} />
              <Route path="/ordens/:id" element={<LegacyOrder />} />
              <Route path="/ordens/:id/editar" element={<LegacyOrder suffix="/editar" />} />
              <Route path="/pagamentos" element={<Navigate to="/ordens-servico/pagamentos" replace />} />
              <Route path="/costureiras" element={<Navigate to="/ordens-servico/costureiras" replace />} />
              <Route path="/produtos" element={<Navigate to="/ordens-servico/produtos" replace />} />
              <Route path="/usuarios" element={<Navigate to="/ordens-servico/usuarios" replace />} />
              <Route path="/auditoria" element={<Navigate to="/ordens-servico/auditoria" replace />} />
              <Route path="/admin/*" element={<Navigate to="/estoque" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
