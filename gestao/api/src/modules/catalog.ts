import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { AppError, notFound, parse } from '../http/errors.js';
import { requirePermission } from '../auth/session.js';
import { audit } from '../audit.js';

/** Categorias, unidades de medida e locais de armazenagem. */
export const catalogRouter = Router();

// ---------- Categorias

catalogRouter.get('/categories', requirePermission('products.view'), async (_req, res) => {
    const cats = await prisma.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }], include: { _count: { select: { products: true } } } });
    res.json(cats.map(({ _count, ...c }) => ({ ...c, productCount: _count.products })));
});

const categoryBody = z.object({
    label: z.string().trim().min(2, 'Informe o nome').max(80),
    short: z.string().trim().max(40).default(''),
    description: z.string().trim().max(400).default(''),
    sortOrder: z.number().int().min(0).max(9999).default(0),
    active: z.boolean().default(true),
});

catalogRouter.post('/categories', requirePermission('catalog.manage'), async (req, res) => {
    const b = parse(categoryBody, req.body);
    const c = await prisma.$transaction(async tx => {
        const created = await tx.category.create({ data: { ...b, key: b.label, short: b.short || b.label } });
        await audit(tx, req, 'CRIOU', 'Category', created.id, null, created);
        return created;
    });
    res.status(201).json(c);
});

catalogRouter.put('/categories/:id', requirePermission('catalog.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const b = parse(categoryBody, req.body);
    const before = await prisma.category.findUnique({ where: { id } });
    if (!before) throw notFound('Categoria');
    // a "key" é o identificador usado no site (links e filtros): não muda ao renomear
    const c = await prisma.$transaction(async tx => {
        const updated = await tx.category.update({ where: { id }, data: { ...b, short: b.short || b.label } });
        await audit(tx, req, 'ALTEROU', 'Category', id, before, updated);
        return updated;
    });
    res.json(c);
});

catalogRouter.delete('/categories/:id', requirePermission('catalog.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const before = await prisma.category.findUnique({ where: { id }, include: { _count: { select: { products: true } } } });
    if (!before) throw notFound('Categoria');
    if (before._count.products > 0) throw new AppError(409, 'Mova ou inative os produtos desta categoria antes de excluir', 'EM_USO');
    await prisma.$transaction(async tx => {
        await tx.category.delete({ where: { id } });
        await audit(tx, req, 'EXCLUIU', 'Category', id, before, null);
    });
    res.json({ ok: true });
});

// ---------- Unidades

catalogRouter.get('/units', requirePermission('products.view'), async (_req, res) => {
    res.json(await prisma.unit.findMany({ orderBy: { code: 'asc' }, include: { _count: { select: { products: true } } } }).then(u => u.map(({ _count, ...x }) => ({ ...x, productCount: _count.products }))));
});

const unitBody = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,10}$/, 'Código com até 10 letras ou números'), name: z.string().trim().min(2).max(40), fractional: z.boolean().default(false) });

catalogRouter.post('/units', requirePermission('catalog.manage'), async (req, res) => {
    const b = parse(unitBody, req.body);
    const u = await prisma.$transaction(async tx => {
        const created = await tx.unit.create({ data: b });
        await audit(tx, req, 'CRIOU', 'Unit', created.code, null, created);
        return created;
    });
    res.status(201).json(u);
});

catalogRouter.put('/units/:code', requirePermission('catalog.manage'), async (req, res) => {
    const code = parse(z.string().max(10), req.params.code);
    const b = parse(unitBody.omit({ code: true }), req.body);
    const before = await prisma.unit.findUnique({ where: { code } });
    if (!before) throw notFound('Unidade');
    if (before.fractional && !b.fractional) {
        const frac = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM stock_balances sb JOIN products p ON p.id = sb.product_id WHERE p.unit_code = ${code} AND sb.quantity <> trunc(sb.quantity)`;
        if (Number(frac[0].n) > 0) throw new AppError(409, 'Há saldos fracionados nesta unidade. Ajuste-os antes de proibir frações.', 'FRACIONADO');
    }
    const u = await prisma.$transaction(async tx => {
        const updated = await tx.unit.update({ where: { code }, data: b });
        await audit(tx, req, 'ALTEROU', 'Unit', code, before, updated);
        return updated;
    });
    res.json(u);
});

// ---------- Locais

catalogRouter.get('/locations', requirePermission('stock.view'), async (_req, res) => {
    res.json(await prisma.location.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }] }));
});

const locationBody = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,20}$/, 'Código com até 20 letras, números, hífen ou sublinhado'), name: z.string().trim().min(2).max(80), active: z.boolean().default(true) });

catalogRouter.post('/locations', requirePermission('catalog.manage'), async (req, res) => {
    const b = parse(locationBody, req.body);
    const l = await prisma.$transaction(async tx => {
        const created = await tx.location.create({ data: b });
        await audit(tx, req, 'CRIOU', 'Location', created.id, null, created);
        return created;
    });
    res.status(201).json(l);
});

catalogRouter.put('/locations/:id', requirePermission('catalog.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const b = parse(locationBody, req.body);
    const before = await prisma.location.findUnique({ where: { id } });
    if (!before) throw notFound('Local');
    if (before.active && !b.active) {
        const withStock = await prisma.stockBalance.count({ where: { locationId: id, quantity: { gt: 0 } } });
        if (withStock) throw new AppError(409, 'Este local ainda tem estoque. Transfira os itens antes de inativar.', 'TEM_ESTOQUE');
    }
    const l = await prisma.$transaction(async tx => {
        const updated = await tx.location.update({ where: { id }, data: b });
        await audit(tx, req, 'ALTEROU', 'Location', id, before, updated);
        return updated;
    });
    res.json(l);
});
