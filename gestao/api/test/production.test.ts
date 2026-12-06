import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import { prisma } from '../src/db.js';
import { syncAll } from '../src/modules/production/service.js';
import { app, balance, key, loc, loginAs, makeProduct, resetDb } from './helpers.js';
import { conferDelivery, fake, startFake, stopFake } from './fake-oficio.js';

type S = Awaited<ReturnType<typeof loginAs>>;
let s: S;
let A: number, B: number;

const entrada = (productId: number, quantity: number, locationId = A) =>
    s.post('/api/stock/movements').send({ productId, locationId, type: 'ENTRADA', quantity, reason: 'Estoque inicial', idempotencyKey: key() });

/** Produto acabado (conjunto) com ficha: 2,5 m de tecido (5% de perda) + 1 boné por peça. */
const setup = async () => {
    const tecido = await makeProduct({ name: 'Tecido sarja', unitCode: 'M' });
    const bone = await makeProduct({ name: 'Boné árabe' });
    const conjunto = await makeProduct({ name: 'Conjunto agrícola' });
    await prisma.product.updateMany({ where: { id: { in: [tecido.id, bone.id] } }, data: { kind: 'MATERIA_PRIMA' } });
    const r = await s.put(`/api/production/boms/${conjunto.id}`).send({ laborCost: 12, items: [{ materialId: tecido.id, quantity: 2.5, lossPercent: 5 }, { materialId: bone.id, quantity: 1 }] });
    expect(r.status).toBe(200);
    return { tecido, bone, conjunto };
};
const createOp = (productId: number, quantity: number, consumptionMode = 'NO_ENVIO') =>
    s.post('/api/production/orders').send({ productId, quantity, materialLocationId: A, finishedLocationId: B, consumptionMode });
const reserved = async (productId: number, locationId = A) => Number((await prisma.stockBalance.findUnique({ where: { productId_locationId: { productId, locationId } } }))?.reserved ?? 0);

beforeAll(startFake);
afterAll(stopFake);

describe('ficha técnica e ordem de produção', () => {
    beforeEach(async () => { await resetDb(); fake.orders.clear(); s = await loginAs('GERENTE'); A = (await loc('A')).id; B = (await loc('B')).id; });

    it('calcula materiais com perda, reserva e protege a reserva contra saídas avulsas', async () => {
        const { tecido, bone, conjunto } = await setup();
        await entrada(tecido.id, 500); await entrada(bone.id, 200);
        const prev = await s.post('/api/production/orders/preview').send({ productId: conjunto.id, quantity: 100, materialLocationId: A });
        expect(prev.body.sufficient).toBe(true);
        expect(prev.body.items.find((i: { material: { id: number } }) => i.material.id === tecido.id).required).toBe(262.5); // 100 × 2,5 × 1,05
        const op = await createOp(conjunto.id, 100);
        expect(op.status).toBe(201);
        expect(await reserved(tecido.id)).toBe(262.5);
        expect(await reserved(bone.id)).toBe(100);
        // só 237,5 m estão livres: uma saída de 300 m é recusada
        const saida = await s.post('/api/stock/movements').send({ productId: tecido.id, locationId: A, type: 'SAIDA', quantity: 300, reason: 'Venda', idempotencyKey: key() });
        expect(saida.status).toBe(409);
        expect(saida.body.code).toBe('SALDO_RESERVADO');
    });

    it('material insuficiente: reserva parcial, alerta e bloqueio do envio até completar', async () => {
        const { tecido, bone, conjunto } = await setup();
        await entrada(tecido.id, 100); await entrada(bone.id, 200);
        const op = await createOp(conjunto.id, 100);
        const id = op.body.id;
        expect(await reserved(tecido.id)).toBe(100);
        const alerts = await s.get('/api/dashboard/alerts');
        expect(alerts.body.some((a: { type: string }) => a.type === 'MATERIAL_INSUFICIENTE')).toBe(true);
        expect((await s.post(`/api/production/orders/${id}/start`).send({ mode: 'manual' })).status).toBe(409);
        await entrada(tecido.id, 200);
        const r = await s.post(`/api/production/orders/${id}/reserve`).send({});
        expect(r.body.complete).toBe(true);
        expect((await s.post(`/api/production/orders/${id}/start`).send({ mode: 'manual' })).status).toBe(200);
    });

    it('produto sem ficha técnica não gera ordem', async () => {
        const p = await makeProduct();
        expect((await createOp(p.id, 10)).status).toBe(400);
    });
});

describe('integração com o sistema de produção (baixa no envio)', () => {
    beforeEach(async () => { await resetDb(); fake.orders.clear(); fake.created.length = 0; s = await loginAs('GERENTE'); A = (await loc('A')).id; B = (await loc('B')).id; });

    it('envia criando a OS, baixa o material uma vez e dá entrada só das peças aprovadas, sem duplicar', async () => {
        const { tecido, bone, conjunto } = await setup();
        await entrada(tecido.id, 500); await entrada(bone.id, 200);
        const id = (await createOp(conjunto.id, 50)).body.id;
        const start = { mode: 'create', thirdPartyId: '11111111-1111-4111-8111-111111111111', dueDate: '2026-12-20', unitPrice: 9.5, requiresAcceptance: true };
        expect((await s.post(`/api/production/orders/${id}/start`).send(start)).status).toBe(200);
        expect((await s.post(`/api/production/orders/${id}/start`).send(start)).status).toBe(409);
        expect(fake.created).toHaveLength(1);
        expect(await balance(tecido.id, A)).toBe(500 - 131.25); // 50 × 2,5 × 1,05
        expect(await reserved(tecido.id)).toBe(0);

        const extId = (await prisma.productionOrder.findUniqueOrThrow({ where: { id } })).externalOrderId!;
        conferDelivery(extId, 30, 2);
        await s.post(`/api/production/orders/${id}/sync`).send({});
        await s.post(`/api/production/orders/${id}/sync`).send({});
        await syncAll();
        expect(await balance(conjunto.id, B)).toBe(30);
        expect(await prisma.stockMovement.count({ where: { productId: conjunto.id, type: 'PRODUCAO_ACABADO' } })).toBe(1);

        conferDelivery(extId, 20, 0, true);
        await syncAll();
        const op = await s.get(`/api/production/orders/${id}`);
        expect(op.body.status).toBe('CONCLUIDA');
        expect(op.body.progress).toMatchObject({ approved: 50, rejected: 2 });
        expect(await balance(conjunto.id, B)).toBe(50);
        expect(op.body.events.some((e: { type: string }) => e.type === 'REJEITADAS')).toBe(true);
        expect(op.body.costs.realUnit).toBeGreaterThan(0);
    });

    it('vincula uma OS existente pelo número', async () => {
        const { tecido, bone, conjunto } = await setup();
        await entrada(tecido.id, 500); await entrada(bone.id, 200);
        // OS criada "direto no sistema de produção"
        const pre = await s.post(`/api/production/orders/${(await createOp(conjunto.id, 10)).body.id}/start`).send({ mode: 'create', thirdPartyId: '11111111-1111-4111-8111-111111111111', dueDate: '2026-12-20', unitPrice: 9, requiresAcceptance: false });
        expect(pre.status).toBe(200);
        const number = [...fake.orders.values()][0].orderNumber;
        const id2 = (await createOp(conjunto.id, 10)).body.id;
        const r = await s.post(`/api/production/orders/${id2}/start`).send({ mode: 'link', orderNumber: number });
        expect(r.status).toBe(409); // a mesma OS não pode alimentar duas ordens
    });

    it('devolução e perda de material enviado', async () => {
        const { tecido, bone, conjunto } = await setup();
        await entrada(tecido.id, 500); await entrada(bone.id, 200);
        const id = (await createOp(conjunto.id, 10)).body.id;
        await s.post(`/api/production/orders/${id}/start`).send({ mode: 'manual' });
        const before = await balance(tecido.id, A);
        expect((await s.post(`/api/production/orders/${id}/material-return`).send({ materialId: tecido.id, quantity: 3, reason: 'Sobra de corte', idempotencyKey: key() })).status).toBe(201);
        expect(await balance(tecido.id, A)).toBe(before + 3);
        expect((await s.post(`/api/production/orders/${id}/material-loss`).send({ materialId: tecido.id, quantity: 999, reason: 'Teste', idempotencyKey: key() })).status).toBe(400);
        expect((await s.post(`/api/production/orders/${id}/material-loss`).send({ materialId: tecido.id, quantity: 2, reason: 'Corte errado', idempotencyKey: key() })).status).toBe(201);
        const op = await s.get(`/api/production/orders/${id}`);
        expect(op.body.materials.find((m: { material: { id: number } }) => m.material.id === tecido.id)).toMatchObject({ returned: 3, lost: 2 });
    });
});

describe('baixa conforme a entrega (manual)', () => {
    beforeEach(async () => { await resetDb(); s = await loginAs('PRODUCAO'); A = (await loc('A')).id; B = (await loc('B')).id; });

    it('consome material proporcional às peças aprovadas, sem duplicar, e libera o resto ao concluir', async () => {
        const g = await loginAs('GERENTE');
        const prev = s; s = g;
        const { tecido, bone, conjunto } = await setup();
        await entrada(tecido.id, 500); await entrada(bone.id, 200);
        s = prev;
        const id = (await createOp(conjunto.id, 40, 'NA_ENTREGA')).body.id;
        await s.post(`/api/production/orders/${id}/start`).send({ mode: 'manual' });
        expect(await balance(bone.id, A)).toBe(200); // nada baixado no envio
        const k = key();
        expect((await s.post(`/api/production/orders/${id}/progress`).send({ approved: 10, idempotencyKey: k })).status).toBe(201);
        expect((await s.post(`/api/production/orders/${id}/progress`).send({ approved: 10, idempotencyKey: k })).status).toBe(200);
        expect(await balance(conjunto.id, B)).toBe(10);
        expect(await balance(bone.id, A)).toBe(190);
        expect(await balance(tecido.id, A)).toBe(500 - 26.25); // 10 × 2,5 × 1,05
        expect(await reserved(bone.id)).toBe(30);
        await s.post(`/api/production/orders/${id}/complete`).send({});
        expect(await reserved(bone.id)).toBe(0);
        expect(await reserved(tecido.id)).toBe(0);
    });
});

describe('cancelamento, permissões e aviso (webhook)', () => {
    beforeEach(async () => { await resetDb(); fake.orders.clear(); s = await loginAs('GERENTE'); A = (await loc('A')).id; B = (await loc('B')).id; });

    it('cancelar libera as reservas', async () => {
        const { tecido, bone, conjunto } = await setup();
        await entrada(tecido.id, 500); await entrada(bone.id, 200);
        const id = (await createOp(conjunto.id, 20)).body.id;
        expect(await reserved(bone.id)).toBe(20);
        expect((await s.post(`/api/production/orders/${id}/cancel`).send({ reason: 'Pedido do cliente cancelado' })).status).toBe(200);
        expect(await reserved(bone.id)).toBe(0);
    });

    it('Estoquista vê mas não cria ordem; Consulta não altera ficha técnica', async () => {
        const { conjunto } = await setup();
        const est = await loginAs('ESTOQUISTA');
        expect((await est.get('/api/production/orders')).status).toBe(200);
        expect((await est.post('/api/production/orders').send({ productId: conjunto.id, quantity: 1, materialLocationId: A, finishedLocationId: B })).status).toBe(403);
        const con = await loginAs('CONSULTA');
        expect((await con.put(`/api/production/boms/${conjunto.id}`).send({ items: [] })).status).toBe(403);
    });

    it('aviso sem assinatura válida é recusado; aviso repetido é ignorado', async () => {
        const secret = process.env.OFICIO_WEBHOOK_SECRET!;
        const body = JSON.stringify({ event: 'production.changed', eventId: crypto.randomUUID() });
        const ts = String(Math.floor(Date.now() / 1000));
        const sig = crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
        const send = (signature: string) => request(app).post('/api/public/webhooks/oficio').set('Content-Type', 'application/json').set('X-Oficio-Timestamp', ts).set('X-Oficio-Signature', `sha256=${signature}`).send(body);
        expect((await send('0'.repeat(64))).status).toBe(401);
        expect((await send(sig)).status).toBe(202);
        const again = await send(sig);
        expect(again.status).toBe(200);
        expect(again.body.duplicate).toBe(true);
        const old = String(Math.floor(Date.now() / 1000) - 3600);
        const oldSig = crypto.createHmac('sha256', secret).update(`${old}.${body}`).digest('hex');
        expect((await request(app).post('/api/public/webhooks/oficio').set('Content-Type', 'application/json').set('X-Oficio-Timestamp', old).set('X-Oficio-Signature', `sha256=${oldSig}`).send(body)).status).toBe(401);
    });
});
