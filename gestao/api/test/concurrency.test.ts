import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { balance, key, loc, loginAs, makeProduct, resetDb } from './helpers.js';

/**
 * Concorrência (fase 7): várias operações ao mesmo tempo sobre o mesmo saldo.
 * Depois de cada cenário, o razão precisa fechar: saldo = soma das movimentações, sem negativo,
 * reservado nunca maior que o saldo.
 */

type S = Awaited<ReturnType<typeof loginAs>>;
let s: S;
let A: number, B: number;

const entrada = (productId: number, quantity: number, locationId = A) =>
    s.post('/api/stock/movements').send({ productId, locationId, type: 'ENTRADA', quantity, reason: 'Inicial', idempotencyKey: key() });

/** Confere o razão inteiro: cada saldo bate com a soma das movimentações e respeita as reservas. */
const ledgerOk = async () => {
    const rows = await prisma.$queryRaw<{ product_id: number; location_id: number; quantity: string; reserved: string; moved: string | null }[]>`
        SELECT b.product_id, b.location_id, b.quantity::text, b.reserved::text,
               (SELECT SUM(m.quantity)::text FROM stock_movements m WHERE m.product_id = b.product_id AND m.location_id = b.location_id) AS moved
          FROM stock_balances b`;
    for (const r of rows) {
        expect(Number(r.quantity), `saldo ${r.product_id}@${r.location_id}`).toBe(Number(r.moved ?? 0));
        expect(Number(r.quantity)).toBeGreaterThanOrEqual(0);
        expect(Number(r.reserved)).toBeGreaterThanOrEqual(0);
        expect(Number(r.reserved)).toBeLessThanOrEqual(Number(r.quantity));
    }
    // cada movimentação encadeia: antes + quantidade = depois (CHECK no banco, conferido aqui também)
    const broken = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM stock_movements WHERE balance_before + quantity <> balance_after`;
    expect(Number(broken[0].n)).toBe(0);
};

beforeEach(async () => { await resetDb(); s = await loginAs('GERENTE'); A = (await loc('A')).id; B = (await loc('B')).id; });

describe('concorrência no estoque', () => {
    it('transferências em sentidos opostos ao mesmo tempo não travam (deadlock) e não somem com estoque', async () => {
        const p = await makeProduct();
        await entrada(p.id, 50, A);
        await entrada(p.id, 50, B);
        const go = (from: number, to: number) => s.post('/api/stock/transfers').send({ productId: p.id, fromLocationId: from, toLocationId: to, quantity: 1, reason: 'Teste', idempotencyKey: key() });
        const rs = await Promise.all(Array.from({ length: 30 }, (_, i) => (i % 2 ? go(A, B) : go(B, A))));
        expect(rs.every(r => r.status === 201)).toBe(true);
        expect((await balance(p.id, A)) + (await balance(p.id, B))).toBe(100);
        await ledgerOk();
    }, 60000);

    it('entradas, saídas e ajustes misturados: razão fecha e nada fica negativo', async () => {
        const p = await makeProduct();
        await entrada(p.id, 20);
        const ops = Array.from({ length: 40 }, (_, i) => i % 3 === 0
            ? entrada(p.id, 2)
            : s.post('/api/stock/movements').send({ productId: p.id, locationId: A, type: i % 3 === 1 ? 'SAIDA' : 'PERDA', quantity: 3, reason: 'Teste', idempotencyKey: key() }));
        const rs = await Promise.all(ops);
        expect(rs.every(r => [201, 409].includes(r.status))).toBe(true);
        await ledgerOk();
    }, 60000);

    it('dois pedidos disputando o mesmo saldo: a soma reservada nunca passa do estoque', async () => {
        const c = (await s.post('/api/customers').send({ type: 'PJ', document: '11.222.333/0001-81', name: 'Cliente Ltda', ie: '123' })).body;
        const p = await makeProduct();
        await entrada(p.id, 10);
        const orders = await Promise.all(Array.from({ length: 5 }, () => s.post('/api/sales/orders').send({ customerId: c.id, locationId: A, items: [{ productId: p.id, quantity: 4, unitPrice: 10 }] })));
        await Promise.all(orders.map(o => s.post(`/api/sales/orders/${o.body.id}/approve`)));
        const items = await prisma.salesOrderItem.findMany({ where: { productId: p.id } });
        expect(items.reduce((a, i) => a + Number(i.reserved), 0)).toBe(10);
        // faturar todos ao mesmo tempo: só sai o que existe, nenhum pedido sai pela metade
        const inv = await Promise.all(orders.map(o => s.post(`/api/sales/orders/${o.body.id}/invoice`)));
        const ok = inv.filter(r => r.status === 201).length;
        expect(ok).toBe(2); // 2 × 4 = 8 de 10
        expect(await balance(p.id, A)).toBe(2);
        const invoiced = await prisma.salesOrder.count({ where: { status: 'FATURADO' } });
        expect(invoiced).toBe(2);
        await ledgerOk();
    }, 60000);

    it('reserva de produção e venda ao mesmo tempo sobre o mesmo material', async () => {
        const tecido = await makeProduct({ name: 'Tecido', unitCode: 'M' });
        const conjunto = await makeProduct({ name: 'Conjunto' });
        await prisma.product.update({ where: { id: tecido.id }, data: { kind: 'MATERIA_PRIMA' } });
        await s.put(`/api/production/boms/${conjunto.id}`).send({ items: [{ materialId: tecido.id, quantity: 2 }] });
        await entrada(tecido.id, 10);
        const c = (await s.post('/api/customers').send({ type: 'PJ', document: '11.222.333/0001-81', name: 'Cliente Ltda', ie: '123' })).body;
        const sale = (await s.post('/api/sales/orders').send({ customerId: c.id, locationId: A, items: [{ productId: tecido.id, quantity: 6, unitPrice: 10 }] })).body;
        const [op] = await Promise.all([
            s.post('/api/production/orders').send({ productId: conjunto.id, quantity: 3, materialLocationId: A, finishedLocationId: B }), // precisa de 6 m
            s.post(`/api/sales/orders/${sale.id}/approve`), // pede 6 m
        ]);
        expect(op.status).toBe(201);
        const b = await prisma.stockBalance.findUniqueOrThrow({ where: { productId_locationId: { productId: tecido.id, locationId: A } } });
        expect(Number(b.reserved)).toBe(10); // 6 para um, 4 para o outro, nunca 12
        await ledgerOk();
    }, 60000);
});
