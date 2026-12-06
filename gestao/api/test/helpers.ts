import crypto from 'node:crypto';
import request from 'supertest';
import type { Role } from '@prisma/client';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { hashPassword } from '../src/auth/password.js';

export const app = createApp();
export const ORIGIN = 'http://localhost:5179';
export const PASSWORD = 'SenhaDeTeste123';

/** Apaga todos os dados (TRUNCATE não dispara os gatilhos de imutabilidade, que são por linha). */
export const resetDb = async () => {
    await prisma.$executeRawUnsafe(`TRUNCATE sales_order_installments, sales_order_items, sales_orders, customers, supplier_products, supplier_contacts, suppliers, production_events, production_order_materials, production_orders, bom_items, boms, integration_state, webhook_events, stock_movements, stock_balances, inventory_count_items, inventory_counts, products, categories, units, locations, audit_logs, sessions, users, quotes, site_settings RESTART IDENTITY CASCADE`);
    await prisma.unit.createMany({ data: [{ code: 'UN', name: 'Unidade' }, { code: 'M', name: 'Metro', fractional: true }] });
    await prisma.location.createMany({ data: [{ code: 'A', name: 'Depósito A' }, { code: 'B', name: 'Depósito B' }] });
    await prisma.category.create({ data: { key: 'Agrícola', label: 'Vestimentas Agrícolas', short: 'EPI agrícola' } });
};

let passwordHash: string | null = null;
export const makeUser = async (role: Role, extra: { mustChangePassword?: boolean } = {}) => {
    passwordHash ??= await hashPassword(PASSWORD);
    return prisma.user.create({ data: { name: `Teste ${role}`, email: `${role.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}@teste.local`, role, passwordHash, ...extra } });
};

/** Agente HTTP já autenticado (cookie de sessão) com os cabeçalhos exigidos pela proteção CSRF. */
export const loginAs = async (role: Role) => {
    const user = await makeUser(role);
    const agent = request.agent(app);
    const r = await agent.post('/api/auth/login').set('Origin', ORIGIN).set('X-Requested-With', 'fetch').send({ email: user.email, password: PASSWORD });
    if (r.status !== 200) throw new Error(`login falhou: ${r.status} ${JSON.stringify(r.body)}`);
    const wrap = (m: 'post' | 'put' | 'patch' | 'delete') => (url: string) => agent[m](url).set('Origin', ORIGIN).set('X-Requested-With', 'fetch');
    return { user, agent, get: (url: string) => agent.get(url), post: wrap('post'), put: wrap('put'), patch: wrap('patch'), del: wrap('delete') };
};

export const makeProduct = (over: Partial<{ sku: string; name: string; unitCode: string; minStock: number; maxStock: number }> = {}) =>
    prisma.product.create({ data: { sku: over.sku ?? `T-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, name: over.name ?? 'Produto teste', unitCode: over.unitCode ?? 'UN', minStock: over.minStock ?? 0, maxStock: over.maxStock, cost: 10, price: 25 } });

export const loc = (code: 'A' | 'B') => prisma.location.findUniqueOrThrow({ where: { code } });
export const key = () => crypto.randomUUID();
export const balance = async (productId: number, locationId: number) =>
    Number((await prisma.stockBalance.findUnique({ where: { productId_locationId: { productId, locationId } } }))?.quantity ?? 0);
