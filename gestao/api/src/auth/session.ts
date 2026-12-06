import crypto from 'node:crypto';
import type { Request, Response, RequestHandler } from 'express';
import { parse as parseCookie, serialize } from 'cookie';
import type { Role } from '@prisma/client';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError } from '../http/errors.js';
import { can, type Permission } from './permissions.js';

export const COOKIE = config.isProd ? '__Host-as_session' : 'as_session';
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export interface SessionUser { id: string; name: string; email: string; role: Role; mustChangePassword: boolean; sessionId: string }

declare module 'express-serve-static-core' {
    interface Request { user?: SessionUser }
}

const setCookie = (res: Response, value: string, maxAgeSec: number) => {
    res.append('Set-Cookie', serialize(COOKIE, value, {
        httpOnly: true, secure: config.isProd, sameSite: 'strict', path: '/', maxAge: maxAgeSec,
    }));
};

/** Cria a sessão no banco (só o hash do token fica salvo) e envia o cookie. */
export const startSession = async (req: Request, res: Response, userId: string) => {
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + config.SESSION_MAX_HOURS * 3600e3);
    await prisma.session.create({
        data: { tokenHash: sha256(token), userId, expiresAt, ip: req.ip ?? null, userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300) },
    });
    setCookie(res, token, config.SESSION_MAX_HOURS * 3600);
};

export const endSession = async (req: Request, res: Response) => {
    const token = parseCookie(req.headers.cookie ?? '')[COOKIE];
    if (token) await prisma.session.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
    setCookie(res, '', 0);
};

export const revokeUserSessions = (userId: string, exceptSessionId?: string) =>
    prisma.session.updateMany({ where: { userId, revokedAt: null, ...(exceptSessionId ? { NOT: { id: exceptSessionId } } : {}) }, data: { revokedAt: new Date() } });

/** Carrega o usuário da sessão; expira por inatividade e por tempo máximo. */
export const loadSession: RequestHandler = async (req, res, next) => {
    const token = parseCookie(req.headers.cookie ?? '')[COOKIE];
    if (!token) return next();
    const s = await prisma.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
    const now = Date.now();
    const idleLimit = config.SESSION_IDLE_MINUTES * 60e3;
    if (!s || s.revokedAt || s.expiresAt.getTime() < now || now - s.lastSeenAt.getTime() > idleLimit || s.user.status !== 'ATIVO') {
        if (s && !s.revokedAt) await prisma.session.update({ where: { id: s.id }, data: { revokedAt: new Date() } });
        setCookie(res, '', 0);
        return next();
    }
    if (now - s.lastSeenAt.getTime() > 60e3) await prisma.session.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } });
    req.user = { id: s.user.id, name: s.user.name, email: s.user.email, role: s.user.role, mustChangePassword: s.user.mustChangePassword, sessionId: s.id };
    next();
};

export const requireAuth: RequestHandler = (req, _res, next) => {
    if (!req.user) return next(new AppError(401, 'Faça login para continuar', 'NAO_AUTENTICADO'));
    next();
};

/** Exige login e a permissão informada. Usuário com troca de senha pendente só acessa a troca. */
export const requirePermission = (...perms: Permission[]): RequestHandler => (req, _res, next) => {
    if (!req.user) return next(new AppError(401, 'Faça login para continuar', 'NAO_AUTENTICADO'));
    if (req.user.mustChangePassword) return next(new AppError(403, 'Troque sua senha antes de continuar', 'TROCAR_SENHA'));
    if (!perms.every(p => can(req.user!.role, p))) return next(new AppError(403, 'Seu perfil não tem permissão para esta ação', 'SEM_PERMISSAO'));
    next();
};
