import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { AppError, parse } from '../http/errors.js';
import { loginLimiter } from '../http/security.js';
import { DUMMY_HASH, hashPassword, passwordProblem, verifyPassword } from '../auth/password.js';
import { endSession, requireAuth, revokeUserSessions, startSession } from '../auth/session.js';
import { ROLE_LABELS, ROLE_PERMISSIONS } from '../auth/permissions.js';
import { audit } from '../audit.js';

export const authRouter = Router();

const MAX_FAILS = 8;
const LOCK_MINUTES = 15;

authRouter.post('/login', loginLimiter, async (req, res) => {
    const { email, password } = parse(z.object({ email: z.string().trim().toLowerCase().email('E-mail inválido'), password: z.string().min(1).max(200) }), req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    const fail = () => new AppError(401, 'E-mail ou senha incorretos', 'LOGIN');

    if (!user || user.status !== 'ATIVO') throw fail();
    if (user.lockedUntil && user.lockedUntil > new Date()) {
        throw new AppError(423, 'Conta bloqueada temporariamente por tentativas erradas. Aguarde alguns minutos.', 'BLOQUEADO');
    }
    if (!ok) {
        const fails = user.failedLogins + 1;
        await prisma.user.update({
            where: { id: user.id },
            data: { failedLogins: fails >= MAX_FAILS ? 0 : fails, lockedUntil: fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60e3) : null },
        });
        await audit(prisma, req, 'LOGIN_FALHOU', 'User', user.id);
        throw fail();
    }
    await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
    await startSession(req, res, user.id);
    await audit(prisma, { ip: req.ip, user: { id: user.id } }, 'LOGIN', 'User', user.id);
    res.json({ ok: true });
});

authRouter.post('/logout', async (req, res) => {
    if (req.user) await audit(prisma, req, 'LOGOUT', 'User', req.user.id);
    await endSession(req, res);
    res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => {
    const u = req.user!;
    res.json({
        id: u.id, name: u.name, email: u.email, role: u.role, roleLabel: ROLE_LABELS[u.role],
        mustChangePassword: u.mustChangePassword, permissions: ROLE_PERMISSIONS[u.role],
    });
});

authRouter.post('/change-password', requireAuth, async (req, res) => {
    const { currentPassword, newPassword } = parse(z.object({ currentPassword: z.string().min(1), newPassword: z.string() }), req.body);
    const problem = passwordProblem(newPassword);
    if (problem) throw new AppError(400, problem, 'SENHA_FRACA');
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (!(await verifyPassword(currentPassword, user.passwordHash))) throw new AppError(400, 'Senha atual incorreta', 'SENHA_ATUAL');
    if (await verifyPassword(newPassword, user.passwordHash)) throw new AppError(400, 'A nova senha precisa ser diferente da atual', 'SENHA_IGUAL');
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false } });
    await revokeUserSessions(user.id, req.user!.sessionId);
    await audit(prisma, req, 'TROCOU_SENHA', 'User', user.id);
    res.json({ ok: true });
});
