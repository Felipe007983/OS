import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { balance, key, loc, loginAs, makeProduct, resetDb } from './helpers.js';

type S = Awaited<ReturnType<typeof loginAs>>;
let s: S;
let A: number, B: number;

const move = (productId: number, type: string, quantity: number | string, extra: object = {}) =>
    s.post('/api/stock/movements').send({ productId, locationId: A, type, quantity, reason: 'Teste automatizado', idempotencyKey: key(), ...extra });

describe('movimentações de estoque', () => {
    beforeAll(async () => {
        await resetDb();
        s = await loginAs('ESTOQUISTA');
        A = (await loc('A')).id;
        B = (await loc('B')).id;
    });

    it('entrada soma e registra saldo anterior/posterior e usuário', async () => {
        const p = await makeProduct();
        const r = await move(p.id, 'ENTRADA', 10, { documentRef: 'NF 123' });
        expect(r.status).toBe(201);
        const m = r.body.movements[0];
        expect([m.balanceBefore, m.quantity, m.balanceAfter]).toEqual([0, 10, 10]);
        expect(m.user).toBe(s.user.name);
        expect(m.documentRef).toBe('NF 123');
        expect(await balance(p.id, A)).toBe(10);
    });

    it('saída maior que o saldo é recusada e nada muda', async () => {
        const p = await makeProduct();
        await move(p.id, 'ENTRADA', 5);
        const r = await move(p.id, 'SAIDA', 6);
        expect(r.status).toBe(409);
        expect(r.body.code).toBe('SALDO_INSUFICIENTE');
        expect(await balance(p.id, A)).toBe(5);
        expect(await prisma.stockMovement.count({ where: { productId: p.id } })).toBe(1);
    });

    it('mesma chave de idempotência não duplica a baixa', async () => {
        const p = await makeProduct();
        await move(p.id, 'ENTRADA', 10);
        const k = key();
        const r1 = await move(p.id, 'SAIDA', 3, { idempotencyKey: k });
        const r2 = await move(p.id, 'SAIDA', 3, { idempotencyKey: k });
        expect(r1.status).toBe(201);
        expect(r2.status).toBe(200);
        expect(r2.body.replayed).toBe(true);
        expect(r2.body.movements[0].id).toBe(r1.body.movements[0].id);
        expect(await balance(p.id, A)).toBe(7);
    });

    it('envios simultâneos com a mesma chave geram uma única movimentação', async () => {
        const p = await makeProduct();
        await move(p.id, 'ENTRADA', 10);
        const k = key();
        const rs = await Promise.all(Array.from({ length: 6 }, () => move(p.id, 'SAIDA', 2, { idempotencyKey: k })));
        expect(rs.every(r => r.status === 201 || r.status === 200)).toBe(true);
        expect(await balance(p.id, A)).toBe(8);
        expect(await prisma.stockMovement.count({ where: { productId: p.id, type: 'SAIDA' } })).toBe(1);
    });

    it('concorrência: 20 saídas simultâneas de 1 com saldo 10 → exatamente 10 passam e o saldo zera', async () => {
        const p = await makeProduct();
        await move(p.id, 'ENTRADA', 10);
        const rs = await Promise.all(Array.from({ length: 20 }, () => move(p.id, 'SAIDA', 1)));
        expect(rs.filter(r => r.status === 201)).toHaveLength(10);
        expect(rs.filter(r => r.status === 409)).toHaveLength(10);
        expect(await balance(p.id, A)).toBe(0);
        // a soma das movimentações confere com o saldo
        const sum = await prisma.stockMovement.aggregate({ where: { productId: p.id, locationId: A }, _sum: { quantity: true } });
        expect(Number(sum._sum.quantity)).toBe(0);
    });

    it('unidade inteira não aceita fração; unidade em metros aceita', async () => {
        const un = await makeProduct();
        expect((await move(un.id, 'ENTRADA', '1.5')).status).toBe(400);
        const m = await makeProduct({ unitCode: 'M' });
        expect((await move(m.id, 'ENTRADA', '12.75')).status).toBe(201);
        expect(await balance(m.id, A)).toBe(12.75);
    });

    it('consumo na produção exige documento de referência', async () => {
        const p = await makeProduct();
        await move(p.id, 'ENTRADA', 5);
        expect((await move(p.id, 'CONSUMO_PRODUCAO', 1)).status).toBe(400);
        expect((await move(p.id, 'CONSUMO_PRODUCAO', 1, { documentRef: 'OS 153' })).status).toBe(201);
    });

    it('transferência tira de um local e põe no outro, ligadas pelo mesmo id', async () => {
        const p = await makeProduct();
        await move(p.id, 'ENTRADA', 10);
        const r = await s.post('/api/stock/transfers').send({ productId: p.id, fromLocationId: A, toLocationId: B, quantity: 4, reason: 'Reorganização', idempotencyKey: key() });
        expect(r.status).toBe(201);
        expect(r.body.movements).toHaveLength(2);
        expect(r.body.movements[0].transferId).toBe(r.body.movements[1].transferId);
        expect(await balance(p.id, A)).toBe(6);
        expect(await balance(p.id, B)).toBe(4);
    });

    it('estorno desfaz uma vez só', async () => {
        const p = await makeProduct();
        const e = await move(p.id, 'ENTRADA', 8);
        const id = e.body.movements[0].id;
        const r1 = await s.post(`/api/stock/movements/${id}/reverse`).send({ reason: 'Lançado errado' });
        expect(r1.status).toBe(201);
        expect(r1.body.type).toBe('ESTORNO');
        expect(await balance(p.id, A)).toBe(0);
        const r2 = await s.post(`/api/stock/movements/${id}/reverse`).send({ reason: 'De novo' });
        expect(r2.status).toBe(409);
    });

    it('ajuste leva o saldo ao valor informado e registra a diferença', async () => {
        const p = await makeProduct();
        await move(p.id, 'ENTRADA', 10);
        const r = await s.post('/api/stock/adjustments').send({ productId: p.id, locationId: A, newQuantity: 7, reason: 'Conferência', idempotencyKey: key() });
        expect(r.status).toBe(201);
        expect(r.body.movements[0].quantity).toBe(-3);
        expect(await balance(p.id, A)).toBe(7);
    });
});

describe('regras garantidas pelo banco', () => {
    beforeEach(async () => { await resetDb(); s = await loginAs('GERENTE'); A = (await loc('A')).id; });

    it('movimentação não pode ser alterada nem apagada', async () => {
        const p = await makeProduct();
        await move(p.id, 'ENTRADA', 3);
        const m = await prisma.stockMovement.findFirstOrThrow({ where: { productId: p.id } });
        await expect(prisma.stockMovement.update({ where: { id: m.id }, data: { reason: 'alterado' } })).rejects.toThrow(/imutável/);
        await expect(prisma.stockMovement.delete({ where: { id: m.id } })).rejects.toThrow(/imutável/);
    });

    it('saldo não muda sem movimentação, nem direto no banco', async () => {
        const p = await makeProduct();
        await move(p.id, 'ENTRADA', 3);
        await expect(prisma.$executeRaw`UPDATE stock_balances SET quantity = 999 WHERE product_id = ${p.id}`).rejects.toThrow(/só pode mudar por movimentação/);
        expect(await balance(p.id, A)).toBe(3);
    });

    it('cadastro do produto não aceita saldo', async () => {
        const p = await makeProduct();
        const r = await s.put(`/api/products/${p.id}`).send({ sku: p.sku, name: p.name, unitCode: 'UN', stock: 50 });
        expect(r.status).toBe(400);
        expect(r.body.code).toBe('SALDO_NO_CADASTRO');
    });

    it('produto com histórico não é excluído (só inativado)', async () => {
        const p = await makeProduct();
        await move(p.id, 'ENTRADA', 1);
        expect((await s.del(`/api/products/${p.id}`)).status).toBe(409);
    });

    it('toda movimentação gera registro de auditoria', async () => {
        const p = await makeProduct();
        const r = await move(p.id, 'ENTRADA', 2);
        const logs = await prisma.auditLog.findMany({ where: { entity: 'StockMovement', entityId: r.body.movements[0].id } });
        expect(logs).toHaveLength(1);
        expect(logs[0].userId).toBe(s.user.id);
    });
});

describe('inventário', () => {
    beforeAll(async () => { await resetDb(); s = await loginAs('ESTOQUISTA'); A = (await loc('A')).id; });

    it('abre, conta, fecha gerando ajustes e não fecha duas vezes', async () => {
        const p1 = await makeProduct({ name: 'Luva' });
        const p2 = await makeProduct({ name: 'Boné' });
        await move(p1.id, 'ENTRADA', 10);
        await move(p2.id, 'ENTRADA', 5);
        const open = await s.post('/api/inventory').send({ locationId: A });
        expect(open.status).toBe(201);
        expect(open.body.items).toHaveLength(2);
        expect((await s.post('/api/inventory').send({ locationId: A })).status).toBe(409);

        const id = open.body.id;
        await s.put(`/api/inventory/${id}/items`).send({ items: [{ productId: p1.id, counted: 8 }, { productId: p2.id, counted: 5 }] });
        const closes = await Promise.all([s.post(`/api/inventory/${id}/close`).send({}), s.post(`/api/inventory/${id}/close`).send({})]);
        expect(closes.map(c => c.status).sort()).toEqual([200, 409]);
        expect(await balance(p1.id, A)).toBe(8);
        expect(await balance(p2.id, A)).toBe(5);
        expect(await prisma.stockMovement.count({ where: { inventoryCountId: id } })).toBe(1);

        const alerts = await s.get('/api/dashboard/alerts');
        expect(alerts.body.some((a: { type: string; productId: number }) => a.type === 'DIVERGENCIA' && a.productId === p1.id)).toBe(true);
    });
});
