import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { ENV } from '../config/env.js';
import { prisma } from '../config/database.js';
import { fetchPlatformMe, hasPlatformSession, resolveSsoUser } from '../shared/platform-session.js';

export interface AuthenticatedUser {
  id: string;
  companyId: string;
  /** CONSULTA: usuário da plataforma com permissão só de visualização (login único) */
  role: 'ADMIN' | 'COSTUREIRA' | 'CONSULTA';
  name: string;
  email: string;
  thirdPartyId?: string | null;
  /** 'platform' = sessão do login único (cookie); 'token' = JWT local (costureiras) */
  via?: 'platform' | 'token';
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

/**
 * Valida o JWT e recarrega o usuário do banco a cada requisição.
 * Assim, mudanças de perfil, vínculo com costureira ou inativação
 * passam a valer imediatamente (sem depender de novo login).
 */
export const authenticateToken = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

  if (!token) {
    if (hasPlatformSession(req.headers.cookie)) {
      await authenticatePlatformSession(req, res, next);
      return;
    }
    res.status(401).json({ error: 'Token de autenticação não fornecido' });
    return;
  }

  let decoded: AuthenticatedUser;
  try {
    decoded = jwt.verify(token, ENV.JWT_SECRET) as AuthenticatedUser;
  } catch {
    res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      include: { thirdParty: { select: { id: true } } },
    });

    if (!user || user.status !== 'ATIVO') {
      res.status(401).json({ error: 'Usuário inativo ou removido. Faça login novamente.' });
      return;
    }

    req.user = {
      id: user.id,
      companyId: user.companyId,
      role: user.role as 'ADMIN' | 'COSTUREIRA',
      name: user.name,
      email: user.email,
      thirdPartyId: user.thirdParty?.id || null,
      via: 'token',
    };
    next();
  } catch (err) {
    next(err);
  }
};

const allowedOrigins = (): string[] =>
  [process.env.APP_BASE_URL || '', ...(process.env.CORS_ORIGINS || '').split(',')]
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean)
    .map((o) => { try { return new URL(o).origin; } catch { return o; } });

/** Sessão do login único (cookie da plataforma). Escritas exigem cabeçalho próprio e origem conhecida (CSRF). */
async function authenticatePlatformSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.headers.origin;
    if (req.headers['x-requested-with'] !== 'fetch' || (origin && !allowedOrigins().includes(origin))) {
      res.status(403).json({ error: 'Requisição inválida' });
      return;
    }
  }
  try {
    const me = await fetchPlatformMe(req.headers.cookie);
    if (!me) {
      res.status(401).json({ error: 'Sessão expirada. Faça login novamente.' });
      return;
    }
    const result = await resolveSsoUser(me);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    req.user = { ...result.user, thirdPartyId: null, via: 'platform' };
    next();
  } catch (err) {
    console.error('[LOGIN ÚNICO] plataforma indisponível', err);
    res.status(503).json({ error: 'Serviço de autenticação indisponível. Tente novamente em instantes.' });
  }
}

/**
 * Administrador opera; CONSULTA (login único, só visualização) passa apenas em leituras.
 */
export const requireAdmin = (req: Request, res: Response, next: NextFunction): void => {
  const readOnly = req.method === 'GET' || req.method === 'HEAD';
  if (req.user?.role === 'CONSULTA' && readOnly) {
    next();
    return;
  }
  if (!req.user || req.user.role !== 'ADMIN') {
    res.status(403).json({ error: 'Acesso restrito ao perfil de Administrador' });
    return;
  }
  next();
};

/** Somente administrador, inclusive em leituras (usuários e auditoria). */
export const requireAdminStrict = (req: Request, res: Response, next: NextFunction): void => {
  if (!req.user || req.user.role !== 'ADMIN') {
    res.status(403).json({ error: 'Acesso restrito ao perfil de Administrador' });
    return;
  }
  next();
};
