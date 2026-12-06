import type { Role } from '@prisma/client';

/**
 * Permissões por perfil. A API verifica toda rota com requirePermission();
 * o painel usa a mesma lista (GET /api/auth/me) apenas para esconder o que não se pode usar.
 */
export const PERMISSIONS = [
    'dashboard.view',
    'products.view', 'products.manage',
    'stock.view', 'stock.move', 'stock.adjust',
    'catalog.manage',
    'site.manage', 'quotes.view', 'quotes.manage',
    'production.view', 'production.manage',
    'suppliers.view', 'suppliers.manage',
    'sales.view', 'sales.manage',
    'finance.view', 'finance.manage',
    'users.manage',
    'audit.view',
] as const;
export type Permission = typeof PERMISSIONS[number];

const ALL = [...PERMISSIONS];
const VIEW_BASE: Permission[] = ['dashboard.view', 'products.view', 'stock.view'];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
    ADMIN: ALL,
    GERENTE: ALL.filter(p => p !== 'users.manage' && p !== 'finance.manage'),
    ESTOQUISTA: [...VIEW_BASE, 'stock.move', 'stock.adjust', 'production.view', 'suppliers.view', 'sales.view'],
    PRODUCAO: [...VIEW_BASE, 'production.view', 'production.manage'],
    FINANCEIRO: [...VIEW_BASE, 'quotes.view', 'suppliers.view', 'sales.view', 'sales.manage', 'finance.view', 'finance.manage'],
    CONSULTA: [...VIEW_BASE, 'production.view', 'quotes.view', 'suppliers.view', 'sales.view'],
};

export const ROLE_LABELS: Record<Role, string> = {
    ADMIN: 'Administrador', GERENTE: 'Gerente', ESTOQUISTA: 'Estoquista', PRODUCAO: 'Produção', FINANCEIRO: 'Financeiro', CONSULTA: 'Consulta',
};

export const can = (role: Role, perm: Permission) => ROLE_PERMISSIONS[role].includes(perm);
