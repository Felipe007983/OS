import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { validCnpj } from '../src/modules/suppliers.js';
import { key, loc, loginAs, makeProduct, resetDb } from './helpers.js';

type S = Awaited<ReturnType<typeof loginAs>>;
let s: S;
let A: number;
const CNPJ = '11.222.333/0001-81'; // válido (exemplo de documentação)

const supplier = (over: object = {}) => s.post('/api/suppliers').send({ legalName: 'Tecelagem Exemplo Ltda', tradeName: 'Tecelagem Exemplo', cnpj: CNPJ, city: 'Uberlândia', state: 'mg', contacts: [{ name: 'Carla', role: 'Vendas', phone: '34 99999-0000' }], ...over });

describe('fornecedores', () => {
    beforeEach(async () => { await resetDb(); s = await loginAs('GERENTE'); A = (await loc('A')).id; });

    it('valida CNPJ pelos dígitos verificadores', () => {
        expect(validCnpj('11.222.333/0001-81')).toBe(true);
        expect(validCnpj('11.222.333/0001-82')).toBe(false);
        expect(validCnpj('11111111111111')).toBe(false);
    });

    it('cadastra com contatos, normaliza UF e recusa CNPJ inválido ou repetido', async () => {
        const r = await supplier();
        expect(r.status).toBe(201);
        expect(r.body.cnpj).toBe('11222333000181');
        expect(r.body.state).toBe('MG');
        expect(r.body.contacts).toHaveLength(1);
        expect((await supplier({ cnpj: '11.222.333/0001-82' })).status).toBe(400);
        expect((await supplier()).status).toBe(409);
    });

    it('entrada com fornecedor vincula o produto, guarda o último preço e entra no histórico', async () => {
        const sup = (await supplier()).body;
        const p = await makeProduct({ name: 'Tecido brim' });
        const entrada = (q: number, cost: number) => s.post('/api/stock/movements').send({ productId: p.id, locationId: A, type: 'ENTRADA', quantity: q, unitCost: cost, supplierId: sup.id, documentRef: 'NF 55', reason: 'Compra', idempotencyKey: key() });
        expect((await entrada(100, 12.5)).status).toBe(201);
        expect((await entrada(50, 13)).status).toBe(201);
        const d = await s.get(`/api/suppliers/${sup.id}`);
        expect(d.body.products[0]).toMatchObject({ lastPrice: 13 });
        expect(d.body.history).toHaveLength(2);
        expect(d.body.history[0].total).toBe(650);
        const byProduct = await s.get(`/api/suppliers/by-product/${p.id}`);
        expect(byProduct.body[0].supplier.id).toBe(sup.id);
    });

    it('fornecedor só em entrada; fornecedor inativo não recebe entrada', async () => {
        const sup = (await supplier()).body;
        const p = await makeProduct();
        await s.post('/api/stock/movements').send({ productId: p.id, locationId: A, type: 'ENTRADA', quantity: 10, reason: 'Inicial', idempotencyKey: key() });
        expect((await s.post('/api/stock/movements').send({ productId: p.id, locationId: A, type: 'SAIDA', quantity: 1, supplierId: sup.id, reason: 'Venda', idempotencyKey: key() })).status).toBe(400);
        await s.put(`/api/suppliers/${sup.id}`).send({ legalName: sup.legalName, active: false });
        expect((await s.post('/api/stock/movements').send({ productId: p.id, locationId: A, type: 'ENTRADA', quantity: 1, supplierId: sup.id, reason: 'Compra', idempotencyKey: key() })).status).toBe(400);
    });

    it('só um fornecedor preferencial por produto', async () => {
        const a = (await supplier()).body;
        const b = (await supplier({ legalName: 'Outra Ltda', cnpj: '' })).body;
        const p = await makeProduct();
        await s.put(`/api/suppliers/${a.id}/products`).send({ productId: p.id, preferred: true, leadTimeDays: 7 });
        await s.put(`/api/suppliers/${b.id}/products`).send({ productId: p.id, preferred: true, leadTimeDays: 3 });
        const links = await prisma.supplierProduct.findMany({ where: { productId: p.id, preferred: true } });
        expect(links.map(l => l.supplierId)).toEqual([b.id]);
    });

    it('Consulta vê, mas não altera; Produção não vê fornecedores', async () => {
        await supplier();
        const c = await loginAs('CONSULTA');
        expect((await c.get('/api/suppliers')).status).toBe(200);
        expect((await c.post('/api/suppliers').send({ legalName: 'X Ltda' })).status).toBe(403);
        const pr = await loginAs('PRODUCAO');
        expect((await pr.get('/api/suppliers')).status).toBe(403);
    });
});

describe('relatórios', () => {
    beforeEach(async () => { await resetDb(); s = await loginAs('GERENTE'); A = (await loc('A')).id; });

    it('posição de estoque com valor e totais', async () => {
        const p = await makeProduct({ name: 'Luva' }); // custo 10
        await s.post('/api/stock/movements').send({ productId: p.id, locationId: A, type: 'ENTRADA', quantity: 7, reason: 'Inicial', idempotencyKey: key() });
        const r = await s.get('/api/reports/stock?onlyWithStock=true');
        expect(r.status).toBe(200);
        expect(r.body.rows).toHaveLength(1);
        expect(r.body.rows[0]).toMatchObject({ quantity: 7, value: 70, status: 'Normal' });
        expect(r.body.totals.value).toBe(70);
    });

    it('CSV para Excel: BOM, ponto e vírgula, vírgula decimal e proteção contra fórmula', async () => {
        const p = await makeProduct({ name: '=HYPERLINK("http://x")' });
        await s.post('/api/stock/movements').send({ productId: p.id, locationId: A, type: 'ENTRADA', quantity: '2.5', unitCost: '1.25', reason: '@SUM(A1)', idempotencyKey: key() }).catch(() => { });
        await prisma.unit.update({ where: { code: 'UN' }, data: { fractional: true } });
        await s.post('/api/stock/movements').send({ productId: p.id, locationId: A, type: 'ENTRADA', quantity: '2.5', unitCost: '1.25', reason: '@SUM(A1)', idempotencyKey: key() });
        const r = await s.get('/api/reports/movements?format=csv');
        expect(r.status).toBe(200);
        expect(r.headers['content-type']).toMatch(/text\/csv/);
        expect(r.headers['content-disposition']).toMatch(/attachment; filename="movimentacoes-/);
        const text = r.text;
        expect(text.charCodeAt(0)).toBe(0xfeff);
        expect(text).toContain('Data;Nº;Tipo;SKU;Produto');
        expect(text).toContain(';2,5;');
        expect(text).toContain(`"'=HYPERLINK(""http://x"")"`);
        expect(text).toContain(";'@SUM(A1);");
        expect(await prisma.auditLog.count({ where: { action: 'EXPORTOU_RELATORIO' } })).toBe(1);
    });

    it('período padrão inclui o que acabou de entrar (sessão do banco em UTC)', async () => {
        const [tz] = await prisma.$queryRaw<{ TimeZone: string }[]>`SHOW timezone`;
        expect(tz.TimeZone).toBe('UTC');
        const sup = (await s.post('/api/suppliers').send({ legalName: 'Fornecedor Agora Ltda' })).body;
        const p = await makeProduct();
        await s.post('/api/stock/movements').send({ productId: p.id, locationId: A, type: 'ENTRADA', quantity: 3, unitCost: 2, supplierId: sup.id, reason: 'Compra', idempotencyKey: key() });
        const r = await s.get('/api/reports/suppliers');
        expect(r.body.rows).toHaveLength(1);
        expect(r.body.totals.value).toBe(6);
        const list = await s.get('/api/suppliers');
        expect(list.body[0].purchased12m).toBe(6);
    });

    it('período inválido é recusado', async () => {
        expect((await s.get('/api/reports/movements?from=2026-05-10&to=2026-05-01')).status).toBe(400);
    });

    it('relatórios respeitam o perfil', async () => {
        const pr = await loginAs('PRODUCAO');
        expect((await pr.get('/api/reports/production')).status).toBe(200);
        expect((await pr.get('/api/reports/suppliers')).status).toBe(403);
    });
});
