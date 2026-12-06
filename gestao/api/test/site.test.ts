import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/db.js';
import { app, loginAs, makeProduct, resetDb } from './helpers.js';

describe('site público', () => {
    beforeAll(async () => {
        await resetDb();
        await prisma.siteSetting.create({ data: { key: 'site', value: { companyName: 'Alliança Safety', whatsapp: '5534992406890', showStock: false } } });
    });

    it('catálogo traz só produtos ativos e visíveis, sem custo nem saldo', async () => {
        const visivel = await makeProduct({ name: 'Visível' });
        await prisma.product.update({ where: { id: visivel.id }, data: { siteVisible: true } });
        await makeProduct({ name: 'Oculto' });
        const r = await request(app).get('/api/public/catalog');
        expect(r.status).toBe(200);
        expect(r.body.products.map((p: { name: string }) => p.name)).toEqual(['Visível']);
        expect(r.body.products[0].cost).toBeUndefined();
        expect(r.body.products[0].stock).toBeUndefined();
    });

    it('registra pedido de orçamento sem login e valida o conteúdo', async () => {
        const ok = await request(app).post('/api/public/quotes').send({ nome: 'Cliente', items: [{ id: 1, name: 'Luva', qty: 10 }] });
        expect(ok.status).toBe(201);
        const vazio = await request(app).post('/api/public/quotes').send({ items: [] });
        expect(vazio.status).toBe(400);
        expect(await prisma.quote.count()).toBe(1);
    });

    it('texto com HTML é guardado como texto (o painel exibe escapado)', async () => {
        await request(app).post('/api/public/quotes').send({ nome: '<script>alert(1)</script>', items: [{ id: 1, name: 'X', qty: 1 }] });
        const q = await prisma.quote.findFirstOrThrow({ orderBy: { id: 'desc' } });
        expect(q.name).toBe('<script>alert(1)</script>');
    });

    it('upload recusa arquivo que não é imagem, mesmo com tipo de imagem', async () => {
        const s = await loginAs('GERENTE');
        const r = await s.post('/api/site/uploads').attach('file', Buffer.from('não sou imagem'), { filename: 'x.jpg', contentType: 'image/jpeg' });
        expect(r.status).toBe(400);
    });
});
