import { Router } from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';
import { Role, UserStatus } from '@prisma/client';
import { prisma } from '../db.js';
import { AppError, notFound, parse } from '../http/errors.js';
import { hashPassword } from '../auth/password.js';
import { requirePermission, revokeUserSessions } from '../auth/session.js';
import { ROLE_LABELS } from '../auth/permissions.js';
import { audit } from '../audit.js';

export const usersRouter = Router();
usersRouter.use(requirePermission('users.manage'));

const publicUser = (u: { id: string; name: string; email: string; role: Role; status: UserStatus; lastLoginAt: Date | null; createdAt: Date; mustChangePassword: boolean; lockedUntil: Date | null }) => ({
    id: u.id, name: u.name, email: u.email, role: u.role, roleLabel: ROLE_LABELS[u.role], status: u.status,
    lastLoginAt: u.lastLoginAt, createdAt: u.createdAt, mustChangePassword: u.mustChangePassword,
    locked: !!u.lockedUntil && u.lockedUntil > new Date(),
});

/** Senha temporária legível, entregue uma única vez ao administrador. */
const tempPassword = () => {
    const words = crypto.randomBytes(9).toString('base64url').replace(/[-_]/g, 'x');
    return `${words.slice(0, 4)}-${words.slice(4, 8)}-${crypto.randomInt(10, 99)}`;
};

usersRouter.get('/', async (_req, res) => {
    const users = await prisma.user.findMany({ orderBy: [{ status: 'asc' }, { name: 'asc' }] });
    res.json(users.map(publicUser));
});

const userBody = z.object({
    name: z.string().trim().min(2, 'Informe o nome').max(120),
    email: z.string().trim().toLowerCase().email('E-mail inválido'),
    role: z.nativeEnum(Role),
});

usersRouter.post('/', async (req, res) => {
    const body = parse(userBody, req.body);
    const password = tempPassword();
    const user = await prisma.$transaction(async tx => {
        const u = await tx.user.create({ data: { ...body, passwordHash: await hashPassword(password), mustChangePassword: true } });
        await audit(tx, req, 'CRIOU', 'User', u.id, null, publicUser(u));
        return u;
    });
    res.status(201).json({ user: publicUser(user), temporaryPassword: password });
});

usersRouter.put('/:id', async (req, res) => {
    const body = parse(userBody.extend({ status: z.nativeEnum(UserStatus) }), req.body);
    const id = parse(z.string().uuid('Usuário inválido'), req.params.id);
    const before = await prisma.user.findUnique({ where: { id } });
    if (!before) throw notFound('Usuário');
    if (id === req.user!.id && (body.role !== 'ADMIN' || body.status !== 'ATIVO')) {
        throw new AppError(400, 'Você não pode remover o próprio acesso de administrador', 'PROPRIO_ACESSO');
    }
    if (before.role === 'ADMIN' && (body.role !== 'ADMIN' || body.status !== 'ATIVO')) {
        const admins = await prisma.user.count({ where: { role: 'ADMIN', status: 'ATIVO', NOT: { id } } });
        if (admins === 0) throw new AppError(400, 'É preciso ter pelo menos um administrador ativo', 'ULTIMO_ADMIN');
    }
    const user = await prisma.$transaction(async tx => {
        const u = await tx.user.update({ where: { id }, data: body });
        await audit(tx, req, 'ALTEROU', 'User', id, publicUser(before), publicUser(u));
        return u;
    });
    if (body.status !== 'ATIVO' || body.role !== before.role) await revokeUserSessions(id);
    res.json(publicUser(user));
});

usersRouter.post('/:id/reset-password', async (req, res) => {
    const id = parse(z.string().uuid('Usuário inválido'), req.params.id);
    const before = await prisma.user.findUnique({ where: { id } });
    if (!before) throw notFound('Usuário');
    const password = tempPassword();
    await prisma.$transaction(async tx => {
        await tx.user.update({ where: { id }, data: { passwordHash: await hashPassword(password), mustChangePassword: true, failedLogins: 0, lockedUntil: null } });
        await audit(tx, req, 'REDEFINIU_SENHA', 'User', id);
    });
    await revokeUserSessions(id);
    res.json({ temporaryPassword: password });
});
