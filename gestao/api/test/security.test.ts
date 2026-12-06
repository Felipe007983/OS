import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Role } from '@prisma/client';
import { ROLE_PERMISSIONS, type Permission } from '../src/auth/permissions.js';
import { prisma } from '../src/db.js';
import { app, loginAs, makeProduct, makeUser, ORIGIN, PASSWORD, resetDb } from './helpers.js';

/**
 * Testes de segurança da fase 7: cabeçalhos, vazamento de erro, injeção, travessia de diretório,
 * limites, sessão e a matriz completa de permissões (toda rota × todo perfil).
 */

type M = 'get' | 'post' | 'put' | 'patch' | 'delete';
const X = 999999; // id que não existe: a rota responde 404/400 depois de checar a permissão

/** Todas as rotas protegidas da API e a permissão exigida (espelha os requirePermission dos módulos). */
const ROUTES: [M, string, Permission][] = [
    ['get', '/api/users', 'users.manage'], ['post', '/api/users', 'users.manage'], ['put', `/api/users/00000000-0000-0000-0000-000000000000`, 'users.manage'], ['post', `/api/users/00000000-0000-0000-0000-000000000000/reset-password`, 'users.manage'],
    ['get', '/api/products', 'products.view'], ['get', `/api/products/${X}`, 'products.view'], ['post', '/api/products', 'products.manage'], ['put', `/api/products/${X}`, 'products.manage'], ['patch', `/api/products/${X}`, 'products.manage'], ['delete', `/api/products/${X}`, 'products.manage'],
    ['get', '/api/catalog/categories', 'products.view'], ['get', '/api/catalog/units', 'products.view'], ['get', '/api/catalog/locations', 'stock.view'],
    ['post', '/api/catalog/categories', 'catalog.manage'], ['put', `/api/catalog/categories/${X}`, 'catalog.manage'], ['delete', `/api/catalog/categories/${X}`, 'catalog.manage'],
    ['post', '/api/catalog/units', 'catalog.manage'], ['put', '/api/catalog/units/ZZ', 'catalog.manage'], ['post', '/api/catalog/locations', 'catalog.manage'], ['put', `/api/catalog/locations/${X}`, 'catalog.manage'],
    ['get', '/api/stock/balances', 'stock.view'], ['get', '/api/stock/movements', 'stock.view'], ['get', '/api/stock/movement-types', 'stock.view'],
    ['post', '/api/stock/movements', 'stock.move'], ['post', '/api/stock/transfers', 'stock.move'], ['post', '/api/stock/adjustments', 'stock.adjust'], ['post', `/api/stock/movements/${X}/reverse`, 'stock.adjust'],
    ['get', '/api/inventory', 'stock.view'], ['get', `/api/inventory/${X}`, 'stock.view'], ['post', '/api/inventory', 'stock.adjust'], ['put', `/api/inventory/${X}/items`, 'stock.adjust'], ['post', `/api/inventory/${X}/close`, 'stock.adjust'], ['post', `/api/inventory/${X}/cancel`, 'stock.adjust'],
    ['get', '/api/dashboard/summary', 'dashboard.view'], ['get', '/api/dashboard/alerts', 'stock.view'],
    ['get', '/api/site/settings', 'site.manage'], ['put', '/api/site/settings', 'site.manage'], ['get', '/api/site/quotes', 'quotes.view'], ['patch', `/api/site/quotes/${X}`, 'quotes.manage'], ['post', '/api/site/uploads', 'products.manage'], ['get', '/api/site/audit', 'audit.view'],
    ['get', `/api/production/boms/${X}`, 'production.view'], ['put', `/api/production/boms/${X}`, 'production.manage'], ['get', '/api/production/orders', 'production.view'], ['get', `/api/production/orders/${X}`, 'production.view'],
    ['post', '/api/production/orders/preview', 'production.view'], ['post', '/api/production/orders', 'production.manage'],
    ...(['start', 'progress', 'complete', 'cancel', 'reserve', 'material-loss', 'material-return'] as const).map(a => ['post', `/api/production/orders/${X}/${a}`, 'production.manage'] as [M, string, Permission]),
    ['post', `/api/production/orders/${X}/sync`, 'production.view'], ['get', '/api/production/integration/third-parties', 'production.manage'],
    ['get', '/api/suppliers', 'suppliers.view'], ['get', `/api/suppliers/${X}`, 'suppliers.view'], ['get', `/api/suppliers/by-product/${X}`, 'suppliers.view'], ['post', '/api/suppliers', 'suppliers.manage'], ['put', `/api/suppliers/${X}`, 'suppliers.manage'], ['put', `/api/suppliers/${X}/products`, 'suppliers.manage'], ['delete', `/api/suppliers/${X}/products/${X}`, 'suppliers.manage'],
    ['get', '/api/reports/stock', 'stock.view'], ['get', '/api/reports/movements', 'stock.view'], ['get', '/api/reports/consumption', 'stock.view'], ['get', '/api/reports/losses', 'stock.view'], ['get', '/api/reports/production', 'production.view'], ['get', '/api/reports/suppliers', 'suppliers.view'],
    ['get', '/api/customers', 'sales.view'], ['get', `/api/customers/${X}`, 'sales.view'], ['post', '/api/customers', 'sales.manage'], ['put', `/api/customers/${X}`, 'sales.manage'],
    ['get', '/api/sales/orders', 'sales.view'], ['get', `/api/sales/orders/${X}`, 'sales.view'], ['get', `/api/sales/from-quote/${X}`, 'sales.manage'], ['post', '/api/sales/orders', 'sales.manage'], ['put', `/api/sales/orders/${X}`, 'sales.manage'],
    ...(['approve', 'reopen', 'invoice', 'cancel'] as const).map(a => ['post', `/api/sales/orders/${X}/${a}`, 'sales.manage'] as [M, string, Permission]),
];
const ROLES: Role[] = ['ADMIN', 'GERENTE', 'ESTOQUISTA', 'PRODUCAO', 'FINANCEIRO', 'CONSULTA'];
const anon = (m: M, url: string) => request(app)[m](url).set('Origin', ORIGIN).set('X-Requested-With', 'fetch');

beforeAll(resetDb);

describe('matriz de permissões (validada no backend)', () => {
    it('cobre todas as permissões que existem', () => {
        const used = new Set(ROUTES.map(r => r[2]));
        const defined = new Set(Object.values(ROLE_PERMISSIONS).flat());
        // finance.* ainda não tem rotas (NF-e e boletos aguardam a contabilidade e o financeiro)
        for (const p of defined) if (!p.startsWith('finance.')) expect(used, `sem rota testada para ${p}`).toContain(p);
    });

    it('sem login, toda rota protegida responde 401', async () => {
        for (const [m, url] of ROUTES) {
            const r = await anon(m, url).send({});
            expect(r.status, `${m.toUpperCase()} ${url}`).toBe(401);
        }
    });

    for (const role of ROLES) {
        it(`${role}: 403 exatamente onde falta permissão`, async () => {
            const s = await loginAs(role);
            const perms = ROLE_PERMISSIONS[role];
            const wrong: string[] = [];
            for (const [m, url, perm] of ROUTES) {
                const call = m === 'get' ? s.get(url) : s[m === 'delete' ? 'del' : m](url).send({});
                const r = await call;
                const allowed = perms.includes(perm);
                if (allowed ? r.status === 403 : r.status !== 403) wrong.push(`${m.toUpperCase()} ${url} (${perm}) → ${r.status}`);
                // 502 = sistema de produção indisponível (o servidor falso não roda neste arquivo): resposta correta
                if (r.status >= 500 && !(r.status === 502 && url.includes('/integration'))) wrong.push(`${m.toUpperCase()} ${url} → erro ${r.status}`);
            }
            expect(wrong).toEqual([]);
        }, 60000);
    }
});

describe('cabeçalhos e respostas', () => {
    it('cabeçalhos de segurança em toda resposta da API', async () => {
        const r = await request(app).get('/api/health');
        const csp = r.headers['content-security-policy'];
        expect(csp).toContain("default-src 'self'");
        expect(csp).toContain("frame-ancestors 'none'");
        expect(csp).toContain("object-src 'none'");
        expect(r.headers['x-content-type-options']).toBe('nosniff');
        expect(r.headers['referrer-policy']).toBe('no-referrer');
        expect(r.headers['x-powered-by']).toBeUndefined();
    });

    it('erros não expõem stack, SQL nem nomes internos', async () => {
        const s = await loginAs('ADMIN');
        const bad = await s.post('/api/stock/movements').set('Content-Type', 'application/json').send('{"productId": 1,');
        expect(bad.status).toBe(400);
        expect(bad.body).toEqual({ error: 'JSON inválido', code: 'JSON' });
        const r = await s.get('/api/products/abc');
        expect(r.status).toBe(400);
        const text = JSON.stringify(r.body) + JSON.stringify(bad.body);
        expect(text).not.toMatch(/prisma|postgres|SELECT|at \w+ \(|node_modules|\.ts:\d+/i);
    });

    it('respostas são JSON (texto do usuário nunca vira HTML executável)', async () => {
        const r = await anon('post', '/api/public/quotes').send({ nome: '<img src=x onerror=alert(1)>', items: [{ id: 1, name: '<script>alert(1)</script>', qty: 1 }] });
        expect(r.status).toBe(201);
        const s = await loginAs('GERENTE');
        const q = await s.get('/api/site/quotes');
        expect(q.headers['content-type']).toMatch(/application\/json/);
        expect(q.body[0].name).toBe('<img src=x onerror=alert(1)>'); // guardado como texto; o React exibe escapado
    });

    it('corpo maior que 1 MB é recusado', async () => {
        const s = await loginAs('ADMIN');
        const r = await s.post('/api/customers').send({ name: 'x'.repeat(1_200_000) });
        expect(r.status).toBe(413);
    });

    it('rota inexistente responde 404 em JSON', async () => {
        const r = await request(app).get('/api/nao-existe');
        expect(r.status).toBe(404);
        expect(r.body.code).toBe('ROTA');
    });
});

describe('injeção e travessia', () => {
    it('SQL injection em buscas e filtros não executa nada', async () => {
        await makeProduct({ name: 'Luva segura' });
        const s = await loginAs('ADMIN');
        const payloads = ["' OR 1=1 --", "'; DROP TABLE products; --", '%\' UNION SELECT password_hash FROM users --', '\\', '%_%'];
        for (const p of payloads) {
            for (const url of ['/api/products', '/api/customers', '/api/suppliers', '/api/stock/movements', '/api/sales/orders']) {
                const r = await s.get(`${url}?search=${encodeURIComponent(p)}`);
                expect(r.status, `${url} ${p}`).toBe(200);
                expect(JSON.stringify(r.body)).not.toMatch(/scrypt|password/i);
            }
            expect((await s.get(`/api/reports/movements?from=${encodeURIComponent(p)}`)).status).toBe(400);
            expect((await s.get(`/api/products/${encodeURIComponent(p)}`)).status).toBe(400);
        }
        expect(await prisma.product.count()).toBe(1); // tabela intacta
        const names = (await s.get(`/api/products?search=${encodeURIComponent("' OR 1=1 --")}`)).body;
        expect(names).toEqual([]); // o texto é procurado literalmente, não vira condição
    });

    it('uploads não servem arquivos fora da pasta', async () => {
        for (const p of ['/uploads/../.env', '/uploads/..%2f.env', '/uploads/..%2f..%2fpackage.json', '/uploads/%2e%2e/.env']) {
            const r = await request(app).get(p);
            expect([400, 403, 404], p).toContain(r.status);
            expect(r.text).not.toMatch(/DATABASE_URL|"dependencies"/);
        }
    });

    it('não dá para virar administrador pelo próprio perfil nem por campo extra', async () => {
        const s = await loginAs('GERENTE');
        expect((await s.put(`/api/users/${s.user.id}`).send({ role: 'ADMIN' })).status).toBe(403);
        const p = await s.post('/api/products').send({ sku: 'MASS-1', name: 'Produto', unitCode: 'UN', stock: 999, quantity: 999, id: 5 });
        if (p.status === 201) {
            expect(p.body.id).not.toBe(5);
            expect(p.body.stock.quantity).toBe(0);
        }
        expect(await prisma.stockMovement.count({ where: { product: { sku: 'MASS-1' } } })).toBe(0);
    });
});

describe('sessão', () => {
    it('trocar a senha derruba as outras sessões do usuário, mas não a atual', async () => {
        const u = await makeUser('ESTOQUISTA');
        const login = async () => {
            const a = request.agent(app);
            await a.post('/api/auth/login').set('Origin', ORIGIN).set('X-Requested-With', 'fetch').send({ email: u.email, password: PASSWORD });
            return a;
        };
        const pc = await login();
        const phone = await login();
        expect((await phone.get('/api/auth/me')).status).toBe(200);
        const ch = await pc.post('/api/auth/change-password').set('Origin', ORIGIN).set('X-Requested-With', 'fetch').send({ currentPassword: PASSWORD, newPassword: 'NovaSenhaForte2026' });
        expect(ch.status).toBe(200);
        expect((await pc.get('/api/auth/me')).status).toBe(200);
        expect((await phone.get('/api/auth/me')).status).toBe(401);
    });

    it('usuário desativado perde o acesso na hora', async () => {
        const admin = await loginAs('ADMIN');
        const s = await loginAs('CONSULTA');
        expect((await s.get('/api/products')).status).toBe(200);
        await admin.put(`/api/users/${s.user.id}`).send({ name: s.user.name, email: s.user.email, role: 'CONSULTA', status: 'INATIVO' });
        expect((await s.get('/api/products')).status).toBe(401);
    });

    it('cookie de sessão adulterado é recusado', async () => {
        const r = await request(app).get('/api/auth/me').set('Cookie', 'allianca_sid=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
        expect(r.status).toBe(401);
    });
});

describe('limite de tentativas', () => {
    beforeAll(() => { process.env.TEST_RATE_LIMIT = '1'; });
    afterAll(() => { delete process.env.TEST_RATE_LIMIT; });

    it('login: depois de 20 tentativas em 15 minutos, responde 429', async () => {
        const statuses: number[] = [];
        for (let i = 0; i < 22; i++) {
            const r = await anon('post', '/api/auth/login').send({ email: `ninguem${i}@teste.local`, password: 'qualquer-coisa-1' });
            statuses.push(r.status);
        }
        expect(statuses.slice(0, 20).every(s => s === 401)).toBe(true);
        expect(statuses.slice(20)).toEqual([429, 429]);
    });

    it('orçamento público: no máximo 30 envios por hora', async () => {
        const statuses: number[] = [];
        for (let i = 0; i < 32; i++) statuses.push((await anon('post', '/api/public/quotes').send({ nome: `T${i}`, items: [{ id: 1, name: 'x', qty: 1 }] })).status);
        expect(statuses.filter(s => s === 201)).toHaveLength(30);
        expect(statuses.slice(-2)).toEqual([429, 429]);
    });
});
