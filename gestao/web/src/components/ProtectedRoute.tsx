import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Spinner } from './ui';

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { me, user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F5F8]">
        <Spinner />
      </div>
    );
  }

  // Sem sessão, ou com troca de senha pendente (a tela de login mostra a troca)
  if ((!me && !user) || me?.mustChangePassword) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }

  return <>{children}</>;
}
