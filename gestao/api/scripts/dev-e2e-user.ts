/**
 * Só para desenvolvimento: cria (ou reativa) um gerente de teste para verificar o Sistema de Gestão
 * no navegador. Lê DEV_E2E_EMAIL e DEV_E2E_PASSWORD do .env local. Recusa rodar em produção.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/auth/password.js';

if (process.env.NODE_ENV === 'production') throw new Error('Somente para desenvolvimento');
const email = (process.env.DEV_E2E_EMAIL || '').toLowerCase();
const password = process.env.DEV_E2E_PASSWORD || '';
if (!email || password.length < 12) throw new Error('Defina DEV_E2E_EMAIL e DEV_E2E_PASSWORD (12+) no .env');

const prisma = new PrismaClient();
const passwordHash = await hashPassword(password);
await prisma.user.upsert({
    where: { email },
    create: { email, name: 'Gerente de Teste', role: 'GERENTE', passwordHash, mustChangePassword: false },
    update: { passwordHash, mustChangePassword: false, status: 'ATIVO', failedLogins: 0, lockedUntil: null },
});
console.log(`Usuário de teste pronto: ${email}`);
await prisma.$disconnect();
