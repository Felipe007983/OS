import { useAuth } from '../context/AuthContext';
import { NoAccess } from './NoAccess';

/** Telas de operação das OS (criar, editar): só administrador. */
export function AdminRoute({ children }: { children: React.ReactNode }) {
  const { isAdmin } = useAuth();
  if (!isAdmin) return <NoAccess />;
  return <>{children}</>;
}

/** Telas de consulta da equipe (costureiras, peças): administrador ou consulta. */
export function StaffRoute({ children }: { children: React.ReactNode }) {
  const { isStaff } = useAuth();
  if (!isStaff) return <NoAccess />;
  return <>{children}</>;
}
