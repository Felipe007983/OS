import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, loginAs, makeUser, ORIGIN, PASSWORD, resetDb } from './helpers.js';
import { prisma } from '../src/db.js';

const post = (url: string) => request(app).post(url).set('Origin', ORIGIN).set('X-Requested-With', 'fetch');

describe('autenticação e sessão', () => {
    beforeAll(resetDb);

    it('recusa senha errada sem revelar se o e-mail existe', async () => {
        const u = await makeUser('CONSULTA');
        const a = await post('/api/auth/login').send({ email: u.email, password: 'errada-123456' });
        const b = await post('/api/auth/login').send({ email: 'naoexiste@teste.local', password: 'errada-123456' });
        expect(a.status).toBe(401);
        expect(b.status).toBe(401);
        expect(a.body.error).toBe(b.body.error);
    });

    it('bloqueia a conta após 8 tentativas erradas', async () => {
        const u = await makeUser('CONSULTA');
        for (let i = 0; i < 8; i++) await post('/api/auth/login').send({ email: u.email, password: 'errada-123456' });
        const r = await post('/api/auth/login').send({ email: u.email, password: PASSWORD });
        expect(r.status).toBe(423);
    });

    it('login cria cookie HttpOnly e SameSite=Strict; senha não é guardada em texto', async () => {
        const u = await makeUser('GERENTE');
        const r = await post('/api/auth/login').send({ email: u.email, password: PASSWORD });
        expect(r.status).toBe(200);
        const cookie = String(r.headers['set-cookie']);
        expect(cookie).toMatch(/HttpOnly/i);
        expect(cookie).toMatch(/SameSite=Strict/i);
        const stored = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
        expect(stored.passwordHash.startsWith('scrypt$')).toBe(true);
        const sessions = await prisma.session.findMany({ where: { userId: u.id } });
        expect(sessions[0].tokenHash).toHaveLength(64);
    });

    it('rota protegida sem login → 401', async () => {
        const r = await request(app).get('/api/products');
        expect(r.status).toBe(401);
    });

    it('logout revoga a sessão no servidor', async () => {
        const s = await loginAs('GERENTE');
        expect((await s.get('/api/auth/me')).status).toBe(200);
        await s.post('/api/auth/logout');
        expect((await s.get('/api/auth/me')).status).toBe(401);
    });

    it('usuário com troca de senha pendente só acessa a troca', async () => {
        const u = await makeUser('ADMIN', { mustChangePassword: true });
        const agent = request.agent(app);
        await agent.post('/api/auth/login').set('Origin', ORIGIN).set('X-Requested-With', 'fetch').send({ email: u.email, password: PASSWORD });
        expect((await agent.get('/api/products')).status).toBe(403);
        const fraca = await agent.post('/api/auth/change-password').set('Origin', ORIGIN).set('X-Requested-With', 'fetch').send({ currentPassword: PASSWORD, newPassword: 'curta' });
        expect(fraca.status).toBe(400);
        const ok = await agent.post('/api/auth/change-password').set('Origin', ORIGIN).set('X-Requested-With', 'fetch').send({ currentPassword: PASSWORD, newPassword: 'NovaSenhaForte2026' });
        expect(ok.status).toBe(200);
        expect((await agent.get('/api/products')).status).toBe(200);
    });
});

describe('CSRF e origem', () => {
    beforeAll(resetDb);

    it('escrita sem o cabeçalho X-Requested-With → 403', async () => {
        const s = await loginAs('ADMIN');
        const r = await s.agent.post('/api/catalog/locations').set('Origin', ORIGIN).send({ code: 'X', name: 'Local X' });
        expect(r.status).toBe(403);
    });

    it('escrita vinda de outra origem → 403', async () => {
        const s = await loginAs('ADMIN');
        const r = await s.agent.post('/api/catalog/locations').set('Origin', 'https://site-malicioso.example').set('X-Requested-With', 'fetch').send({ code: 'X', name: 'Local X' });
        expect(r.status).toBe(403);
    });

    it('CORS não libera outras origens', async () => {
        const r = await request(app).get('/api/public/catalog').set('Origin', 'https://outro.example');
        expect(r.headers['access-control-allow-origin']).toBeUndefined();
    });
});

describe('permissões por perfil (validadas no backend)', () => {
    beforeAll(resetDb);

    it('Consulta não movimenta estoque nem cadastra produto', async () => {
        const s = await loginAs('CONSULTA');
        expect((await s.get('/api/products')).status).toBe(200);
        expect((await s.post('/api/stock/movements').send({})).status).toBe(403);
        expect((await s.post('/api/products').send({})).status).toBe(403);
    });

    it('Estoquista movimenta mas não altera cadastro nem usuários', async () => {
        const s = await loginAs('ESTOQUISTA');
        expect((await s.post('/api/products').send({})).status).toBe(403);
        expect((await s.get('/api/users')).status).toBe(403);
    });

    it('Gerente não gerencia usuários; Administrador sim', async () => {
        expect((await (await loginAs('GERENTE')).get('/api/users')).status).toBe(403);
        expect((await (await loginAs('ADMIN')).get('/api/users')).status).toBe(200);
    });

    it('não é possível desativar o último administrador', async () => {
        await resetDb(); // sem administradores prévios
        const admin = await loginAs('ADMIN');
        const outro = await makeUser('GERENTE');
        // promove outro a admin e tenta rebaixar a si mesmo
        expect((await admin.put(`/api/users/${admin.user.id}`).send({ name: 'x y', email: admin.user.email, role: 'GERENTE', status: 'ATIVO' })).status).toBe(400);
        const r = await admin.put(`/api/users/${outro.id}`).send({ name: outro.name, email: outro.email, role: 'GERENTE', status: 'INATIVO' });
        expect(r.status).toBe(200);
    });
});
