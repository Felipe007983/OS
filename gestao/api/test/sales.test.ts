import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { Prisma } from '@prisma/client';
import { validCpf } from '../src/modules/customers.js';
import { splitInstallments } from '../src/modules/sales.js';
import { balance, key, loc, loginAs, makeProduct, resetDb } from './helpers.js';

type S = Awaited<ReturnType<typeof loginAs>>;
let s: S;
let A: number;

const CNPJ = '11.222.333/0001-81';
const customer = (over: object = {}) => s.post('/api/customers').send({ type: 'PJ', document: CNPJ, name: 'Fazenda Exemplo Ltda', ie: '0012345670001', city: 'Uberlândia', state: 'MG', ...over });
const stockIn = (productId: number, q: number) => s.post('/api/stock/movements').send({ productId, locationId: A, type: 'ENTRADA', quantity: q, reason: 'Inicial', idempotencyKey: key() });
const order = (customerId: number, items: object[], over: object = {}) => s.post('/api/sales/orders').send({ customerId, locationId: A, items, ...over });
const reserved = async (productId: number) => Number((await prisma.stockBalance.findUnique({ where: { productId_locationId: { productId, locationId: A } } }))?.reserved ?? 0);

describe('clientes', () => {
    beforeEach(async () => { await resetDb(); s = await loginAs('GERENTE'); A = (await loc('A')).id; });

    it('valida CPF', () => {
        expect(validCpf('529.982.247-25')).toBe(true);
        expect(validCpf('529.982.247-24')).toBe(false);
        expect(validCpf('111.111.111-11')).toBe(false);
    });

    it('cadastra PJ e PF, recusa documento inválido, repetido ou contribuinte sem IE', async () => {
        const r = await customer();
        expect(r.status).toBe(201);
        expect(r.body.document).toBe('11222333000181');
        expect((await customer()).status).toBe(409);
        expect((await customer({ document: '11.222.333/0001-82' })).status).toBe(400);
        expect((await customer({ document: '', ie: '' })).status).toBe(400);
        const pf = await customer({ type: 'PF', document: '529.982.247-25', name: 'João Produtor', ieIndicator: 'NAO_CONTRIBUINTE', ie: '' });
        expect(pf.status).toBe(201);
    });
});

describe('pedidos de venda', () => {
    beforeEach(async () => { await resetDb(); s = await loginAs('GERENTE'); A = (await loc('A')).id; });

    it('rascunho calcula totais com desconto e frete', async () => {
        const c = (await customer()).body;
        const p = await makeProduct();
        const r = await order(c.id, [{ productId: p.id, quantity: 3, unitPrice: '25.50', discount: '1.50' }], { discount: '5', freight: '20', installmentDays: [30, 60] });
        expect(r.status).toBe(201);
        expect(r.body).toMatchObject({ number: 'PV-00001', status: 'RASCUNHO', itemsTotal: 75, total: 90 });
        expect(r.body.items[0]).toMatchObject({ sku: p.sku, total: 75 });
    });

    it('recusa desconto maior que o item, produto repetido e parcelas fora de ordem', async () => {
        const c = (await customer()).body;
        const p = await makeProduct();
        expect((await order(c.id, [{ productId: p.id, quantity: 1, unitPrice: 10, discount: 11 }])).status).toBe(400);
        expect((await order(c.id, [{ productId: p.id, quantity: 1, unitPrice: 10 }, { productId: p.id, quantity: 2, unitPrice: 10 }])).status).toBe(400);
        expect((await order(c.id, [{ productId: p.id, quantity: 1, unitPrice: 10 }], { installmentDays: [60, 30] })).status).toBe(400);
    });

    it('fluxo completo: aprovar reserva, faturar baixa o estoque e gera parcelas; refaturar não baixa de novo', async () => {
        const c = (await customer()).body;
        const p = await makeProduct();
        await stockIn(p.id, 10);
        const o = (await order(c.id, [{ productId: p.id, quantity: 4, unitPrice: 25 }], { installmentDays: [30, 60, 90] })).body;

        const ap = await s.post(`/api/sales/orders/${o.id}/approve`);
        expect(ap.status).toBe(200);
        expect(ap.body.short).toEqual([]);
        expect(ap.body.order.status).toBe('APROVADO');
        expect(await reserved(p.id)).toBe(4);

        const inv = await s.post(`/api/sales/orders/${o.id}/invoice`);
        expect(inv.status).toBe(201);
        expect(inv.body.order.status).toBe('FATURADO');
        expect(await balance(p.id, A)).toBe(6);
        expect(await reserved(p.id)).toBe(0);
        expect(inv.body.order.installments.map((i: { amount: number }) => i.amount)).toEqual([33.33, 33.33, 33.34]);

        const again = await s.post(`/api/sales/orders/${o.id}/invoice`);
        expect(again.status).toBe(200);
        expect(again.body.replayed).toBe(true);
        expect(await balance(p.id, A)).toBe(6);
        const moves = await prisma.stockMovement.findMany({ where: { documentRef: 'PV-00001' } });
        expect(moves).toHaveLength(1);
        expect(Number(moves[0].quantity)).toBe(-4);
    });

    it('faturamentos simultâneos do mesmo pedido baixam uma vez só', async () => {
        const c = (await customer()).body;
        const p = await makeProduct();
        await stockIn(p.id, 10);
        const o = (await order(c.id, [{ productId: p.id, quantity: 3, unitPrice: 25 }])).body;
        const rs = await Promise.all([1, 2, 3].map(() => s.post(`/api/sales/orders/${o.id}/invoice`)));
        expect(rs.filter(r => r.status === 201)).toHaveLength(1);
        expect(rs.every(r => r.status === 201 || r.status === 200)).toBe(true);
        expect(await balance(p.id, A)).toBe(7);
    });

    it('sem saldo: aprova avisando o que falta, e o faturamento não baixa nada', async () => {
        const c = (await customer()).body;
        const p1 = await makeProduct({ name: 'Tem' });
        const p2 = await makeProduct({ name: 'Falta' });
        await stockIn(p1.id, 10);
        await stockIn(p2.id, 1);
        const o = (await order(c.id, [{ productId: p1.id, quantity: 2, unitPrice: 25 }, { productId: p2.id, quantity: 5, unitPrice: 25 }])).body;
        const ap = await s.post(`/api/sales/orders/${o.id}/approve`);
        expect(ap.body.short).toEqual([expect.objectContaining({ description: 'Falta', missing: 4 })]);
        const inv = await s.post(`/api/sales/orders/${o.id}/invoice`);
        expect(inv.status).toBe(409);
        expect(await balance(p1.id, A)).toBe(10);
        expect(await reserved(p1.id)).toBe(2); // a reserva continua de pé
        expect((await prisma.salesOrder.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('APROVADO');
    });

    it('reserva do pedido protege o saldo contra outras saídas', async () => {
        const c = (await customer()).body;
        const p = await makeProduct();
        await stockIn(p.id, 5);
        const o = (await order(c.id, [{ productId: p.id, quantity: 4, unitPrice: 25 }])).body;
        await s.post(`/api/sales/orders/${o.id}/approve`);
        const out = await s.post('/api/stock/movements').send({ productId: p.id, locationId: A, type: 'SAIDA', quantity: 2, reason: 'Outra saída', idempotencyKey: key() });
        expect(out.status).toBe(409);
        expect(out.body.code).toBe('SALDO_RESERVADO');
    });

    it('cliente sem CNPJ/CPF não fatura', async () => {
        const c = (await customer({ document: '' })).body;
        const p = await makeProduct();
        await stockIn(p.id, 5);
        const o = (await order(c.id, [{ productId: p.id, quantity: 1, unitPrice: 25 }])).body;
        expect((await s.post(`/api/sales/orders/${o.id}/invoice`)).body.code).toBe('CLIENTE_SEM_DOCUMENTO');
    });

    it('editar só em rascunho; voltar para rascunho libera a reserva', async () => {
        const c = (await customer()).body;
        const p = await makeProduct();
        await stockIn(p.id, 5);
        const o = (await order(c.id, [{ productId: p.id, quantity: 2, unitPrice: 25 }])).body;
        await s.post(`/api/sales/orders/${o.id}/approve`);
        const body = { customerId: c.id, locationId: A, items: [{ productId: p.id, quantity: 3, unitPrice: 25 }] };
        expect((await s.put(`/api/sales/orders/${o.id}`).send(body)).status).toBe(409);
        await s.post(`/api/sales/orders/${o.id}/reopen`);
        expect(await reserved(p.id)).toBe(0);
        const ed = await s.put(`/api/sales/orders/${o.id}`).send(body);
        expect(ed.status).toBe(200);
        expect(ed.body.total).toBe(75);
    });

    it('cancelar faturado estorna as saídas e trava o pedido', async () => {
        const c = (await customer()).body;
        const p = await makeProduct();
        await stockIn(p.id, 5);
        const o = (await order(c.id, [{ productId: p.id, quantity: 2, unitPrice: 25 }])).body;
        await s.post(`/api/sales/orders/${o.id}/invoice`);
        expect(await balance(p.id, A)).toBe(3);
        const cn = await s.post(`/api/sales/orders/${o.id}/cancel`).send({ reason: 'Cliente desistiu' });
        expect(cn.status).toBe(200);
        expect(cn.body.status).toBe('CANCELADO');
        expect(await balance(p.id, A)).toBe(5);
        expect((await s.post(`/api/sales/orders/${o.id}/cancel`).send({ reason: 'De novo' })).status).toBe(409);
        expect((await s.post(`/api/sales/orders/${o.id}/approve`)).status).toBe(409);
    });

    it('o banco impede mexer em pedido faturado, nas parcelas e apagar pedido', async () => {
        const c = (await customer()).body;
        const p = await makeProduct();
        await stockIn(p.id, 5);
        const o = (await order(c.id, [{ productId: p.id, quantity: 1, unitPrice: 25 }])).body;
        await s.post(`/api/sales/orders/${o.id}/invoice`);
        await expect(prisma.salesOrder.update({ where: { id: o.id }, data: { total: 1 } })).rejects.toThrow();
        await expect(prisma.salesOrderItem.updateMany({ where: { orderId: o.id }, data: { quantity: 9 } })).rejects.toThrow();
        await expect(prisma.salesOrderInstallment.deleteMany({ where: { orderId: o.id } })).rejects.toThrow();
        await expect(prisma.salesOrder.delete({ where: { id: o.id } })).rejects.toThrow();
    });

    it('pedido a partir de orçamento do site: preço de tabela, orçamento em andamento e não reaproveitável', async () => {
        const c = (await customer()).body;
        const p = await makeProduct({ name: 'Conjunto agrícola' });
        const q = await prisma.quote.create({ data: { name: 'Carlos', company: 'Fazenda Exemplo', items: [{ id: p.id, name: p.name, qty: 7 }, { id: 99999, name: 'Produto removido', qty: 1 }] } });
        const d = await s.get(`/api/sales/from-quote/${q.id}`);
        expect(d.body.items).toEqual([expect.objectContaining({ productId: p.id, quantity: 7, unitPrice: 25 })]);
        expect(d.body.missing).toEqual(['Produto removido']);
        expect(d.body.suggestions[0].id).toBe(c.id);
        const o = await order(c.id, d.body.items.map((i: { productId: number; quantity: number; unitPrice: number }) => ({ productId: i.productId, quantity: i.quantity, unitPrice: i.unitPrice })), { quoteId: q.id });
        expect(o.status).toBe(201);
        expect((await prisma.quote.findUniqueOrThrow({ where: { id: q.id } })).status).toBe('EM_ANDAMENTO');
        expect((await s.get(`/api/sales/from-quote/${q.id}`)).status).toBe(409);
    });

    it('perfis: Financeiro fatura, Estoquista e Consulta só veem, Produção não vê', async () => {
        const c = (await customer()).body;
        const p = await makeProduct();
        const o = (await order(c.id, [{ productId: p.id, quantity: 1, unitPrice: 25 }])).body;
        const fin = await loginAs('FINANCEIRO');
        expect((await fin.post(`/api/sales/orders/${o.id}/approve`)).status).toBe(200);
        const est = await loginAs('ESTOQUISTA');
        expect((await est.get(`/api/sales/orders/${o.id}`)).status).toBe(200);
        expect((await est.post(`/api/sales/orders/${o.id}/cancel`).send({ reason: 'teste' })).status).toBe(403);
        const con = await loginAs('CONSULTA');
        expect((await con.post('/api/customers').send({ name: 'X Ltda' })).status).toBe(403);
        const pr = await loginAs('PRODUCAO');
        expect((await pr.get('/api/sales/orders')).status).toBe(403);
    });
});

describe('parcelas', () => {
    it('divide sem perder centavos e vence em dias corridos do Brasil', () => {
        const base = new Date('2026-11-25T02:30:00Z'); // ainda dia 24 em Brasília
        const p = splitInstallments(new Prisma.Decimal('100'), [0, 30, 60], base);
        expect(p.map(x => x.amount.toString())).toEqual(['33.33', '33.33', '33.34']);
        expect(p.map(x => x.dueDate.toISOString().slice(0, 10))).toEqual(['2026-11-24', '2026-12-24', '2027-01-23']);
    });
});
