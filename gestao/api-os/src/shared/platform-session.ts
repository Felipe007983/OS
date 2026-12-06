import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '../config/database.js';

/**
 * Login único do Sistema de Gestão.
 *
 * A equipe interna entra pela API da plataforma (estoque), que guarda a sessão num cookie HttpOnly.
 * Estoque e OS ficam no mesmo endereço (app.dominio.com.br), então o navegador manda o mesmo cookie
 * para as duas APIs. Esta API confere o cookie na plataforma (GET /api/auth/me) e usa as permissões de lá:
 *   production.manage → ADMIN   (opera as ordens de serviço)
 *   production.view   → CONSULTA (só visualiza)
 * As costureiras continuam entrando com o login próprio desta API (JWT).
 */

export interface PlatformMe {
  id: string;
  name: string;
  email: string;
  roleLabel?: string;
  mustChangePassword: boolean;
  permissions: string[];
}

const PLATFORM_AUTH_URL = (process.env.PLATFORM_AUTH_URL || '').replace(/\/$/, '');
const COOKIE_NAMES = ['__Host-as_session', 'as_session'];
const CACHE_MS = 15_000;
const cache = new Map<string, { me: PlatformMe | null; until: number }>();

export const platformSsoEnabled = () => !!PLATFORM_AUTH_URL;

const readSessionCookie = (cookieHeader?: string): { name: string; value: string } | null => {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (COOKIE_NAMES.includes(name)) {
      const value = decodeURIComponent(part.slice(i + 1).trim());
      if (value) return { name, value };
    }
  }
  return null;
};

export const hasPlatformSession = (cookieHeader?: string) => platformSsoEnabled() && !!readSessionCookie(cookieHeader);

/** Consulta a sessão na plataforma. null = sessão inexistente ou expirada. Lança erro se a plataforma estiver fora do ar. */
export const fetchPlatformMe = async (cookieHeader?: string): Promise<PlatformMe | null> => {
  const cookie = readSessionCookie(cookieHeader);
  if (!cookie || !PLATFORM_AUTH_URL) return null;
  const key = crypto.createHash('sha256').update(cookie.value).digest('hex');
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.until > now) return hit.me;

  const r = await fetch(`${PLATFORM_AUTH_URL}/auth/me`, {
    headers: { Cookie: `${cookie.name}=${encodeURIComponent(cookie.value)}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  let me: PlatformMe | null = null;
  if (r.ok) me = (await r.json()) as PlatformMe;
  else if (r.status !== 401) throw new Error(`Plataforma respondeu ${r.status} em /auth/me`);

  cache.set(key, { me, until: now + CACHE_MS });
  if (cache.size > 5000) for (const [k, v] of cache) if (v.until <= now) cache.delete(k);
  return me;
};

/** Empresa em que os usuários da plataforma operam as OS. */
const ssoCompanyId = () => process.env.SSO_COMPANY_ID || process.env.INTEGRATION_COMPANY_ID || '';

export type SsoResult =
  | { ok: true; user: { id: string; companyId: string; role: 'ADMIN' | 'CONSULTA'; name: string; email: string } }
  | { ok: false; status: number; error: string };

/** Encontra (ou cria na primeira vez) o usuário local que representa o usuário da plataforma. */
export const resolveSsoUser = async (me: PlatformMe): Promise<SsoResult> => {
  if (me.mustChangePassword) return { ok: false, status: 403, error: 'Troque sua senha antes de continuar' };
  const perms = new Set(me.permissions || []);
  if (!perms.has('production.view') && !perms.has('production.manage')) {
    return { ok: false, status: 403, error: 'Seu perfil não tem acesso às ordens de serviço' };
  }
  const role: 'ADMIN' | 'CONSULTA' = perms.has('production.manage') ? 'ADMIN' : 'CONSULTA';
  const email = me.email.trim().toLowerCase();

  let companyId = ssoCompanyId();
  if (!companyId) {
    const companies = await prisma.company.findMany({ select: { id: true }, take: 2 });
    if (companies.length !== 1) return { ok: false, status: 500, error: 'Defina SSO_COMPANY_ID na API de OS' };
    companyId = companies[0].id;
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    if (existing.companyId !== companyId || existing.role === 'COSTUREIRA') {
      return { ok: false, status: 409, error: 'Este e-mail já é usado por outro acesso na OS. Fale com o administrador.' };
    }
    if (existing.status !== 'ATIVO') return { ok: false, status: 403, error: 'Seu acesso às ordens de serviço está desativado' };
    if (existing.role !== role || existing.name !== me.name) {
      await prisma.user.update({ where: { id: existing.id }, data: { role, name: me.name, lastLoginAt: new Date() } });
    }
    return { ok: true, user: { id: existing.id, companyId, role, name: me.name, email } };
  }

  // Senha aleatória: este usuário entra só pelo login único, nunca pelo login local
  const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
  const created = await prisma.user.create({
    data: { companyId, name: me.name, email, passwordHash, role, status: 'ATIVO', lastLoginAt: new Date() },
  });
  return { ok: true, user: { id: created.id, companyId, role, name: created.name, email } };
};
