import { Router } from 'express';
import { z } from 'zod';
import { Prisma, ProductKind } from '@prisma/client';
import { Dec, num, prisma } from '../db.js';
import { AppError, notFound, parse } from '../http/errors.js';
import { requirePermission } from '../auth/session.js';
import { audit } from '../audit.js';

export const productsRouter = Router();

/** Totais de estoque por produto (soma de todos os locais). */
export const stockTotals = async (productIds?: number[]) => {
    const rows = await prisma.stockBalance.groupBy({
        by: ['productId'], _sum: { quantity: true, reserved: true },
        where: productIds ? { productId: { in: productIds } } : undefined,
    });
    return new Map(rows.map(r => [r.productId, { quantity: new Dec(r._sum.quantity ?? 0), reserved: new Dec(r._sum.reserved ?? 0) }]));
};

type ProductRow = Prisma.ProductGetPayload<{ include: { category: true; defaultLocation: true } }>;

export const productOut = (p: ProductRow, t?: { quantity: Prisma.Decimal; reserved: Prisma.Decimal }) => {
    const qtyTotal = t?.quantity ?? new Dec(0);
    const reserved = t?.reserved ?? new Dec(0);
    const min = new Dec(p.minStock);
    const status = qtyTotal.isZero() ? 'SEM_ESTOQUE' : min.greaterThan(0) && qtyTotal.lessThanOrEqualTo(min) ? 'BAIXO' : p.maxStock && qtyTotal.greaterThan(p.maxStock) ? 'EXCESSO' : 'OK';
    return {
        id: p.id, sku: p.sku, refCode: p.refCode, name: p.name, description: p.description, kind: p.kind,
        categoryId: p.categoryId, category: p.category ? { id: p.category.id, key: p.category.key, label: p.category.label } : null,
        unitCode: p.unitCode, cost: num(p.cost), price: num(p.price), previousPrice: num(p.previousPrice),
        minStock: num(p.minStock), maxStock: num(p.maxStock),
        defaultLocationId: p.defaultLocationId, defaultLocation: p.defaultLocation ? { id: p.defaultLocation.id, name: p.defaultLocation.name } : null,
        barcode: p.barcode, active: p.active,
        siteVisible: p.siteVisible, badge: p.badge, ca: p.ca, photos: p.photos, specs: p.specs, art: p.art,
        ncm: p.ncm, cest: p.cest, origin: p.origin,
        stock: { quantity: num(qtyTotal), reserved: num(reserved), available: num(qtyTotal.minus(reserved)), value: num(qtyTotal.times(p.cost)), status },
        createdAt: p.createdAt, updatedAt: p.updatedAt,
    };
};

const include = { category: true, defaultLocation: true } as const;

productsRouter.get('/', requirePermission('products.view'), async (req, res) => {
    const q = parse(z.object({
        search: z.string().trim().max(80).optional(),
        categoryId: z.coerce.number().int().optional(),
        kind: z.nativeEnum(ProductKind).optional(),
        active: z.enum(['true', 'false', 'all']).default('true'),
        stockStatus: z.enum(['SEM_ESTOQUE', 'BAIXO', 'EXCESSO', 'OK']).optional(),
    }), req.query);
    const products = await prisma.product.findMany({
        where: {
            categoryId: q.categoryId, kind: q.kind,
            active: q.active === 'all' ? undefined : q.active === 'true',
            ...(q.search ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { sku: { contains: q.search, mode: 'insensitive' } }, { barcode: q.search }, { ca: { contains: q.search } }, { refCode: { contains: q.search, mode: 'insensitive' } }] } : {}),
        },
        include, orderBy: { name: 'asc' },
    });
    const totals = await stockTotals(products.map(p => p.id));
    let out = products.map(p => productOut(p, totals.get(p.id)));
    if (q.stockStatus) out = out.filter(p => p.stock.status === q.stockStatus);
    res.json(out);
});

productsRouter.get('/:id', requirePermission('products.view'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const p = await prisma.product.findUnique({ where: { id }, include });
    if (!p) throw notFound('Produto');
    const [totals, balances] = await Promise.all([
        stockTotals([id]),
        prisma.stockBalance.findMany({ where: { productId: id }, include: { location: true }, orderBy: { location: { name: 'asc' } } }),
    ]);
    res.json({
        ...productOut(p, totals.get(id)),
        balances: balances.map(b => ({ location: { id: b.location.id, name: b.location.name }, quantity: num(b.quantity), reserved: num(b.reserved) })),
    });
});

const money = z.coerce.number().min(0, 'Valor não pode ser negativo').max(1e9);
const optMoney = z.union([money, z.null()]).optional();
const artSchema = z.object({
    art: z.string().max(30),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    artOpts: z.object({ accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), light: z.boolean().optional(), mesh: z.boolean().optional(), slot: z.boolean().optional() }).partial().optional(),
    artParts: z.array(z.string().max(30)).max(20).optional(),
    partNotes: z.record(z.string().max(30), z.string().max(600)).optional(),
}).nullable().optional();

/** Cadastro do produto. NÃO há campo de saldo: estoque só muda por movimentação. */
const productBody = z.object({
    sku: z.string().trim().toUpperCase().min(2, 'Informe o SKU').max(40).regex(/^[A-Z0-9._-]+$/, 'Use só letras, números, ponto, hífen ou sublinhado'),
    refCode: z.string().trim().max(40).optional().nullable(),
    name: z.string().trim().min(2, 'Informe o nome').max(160),
    description: z.string().trim().max(4000).default(''),
    kind: z.nativeEnum(ProductKind).default('ACABADO'),
    categoryId: z.number().int().nullable().optional(),
    unitCode: z.string().trim().toUpperCase().min(1).max(10),
    cost: money.default(0), price: money.default(0), previousPrice: optMoney,
    minStock: z.coerce.number().min(0).default(0), maxStock: z.union([z.coerce.number().min(0), z.null()]).optional(),
    defaultLocationId: z.number().int().nullable().optional(),
    barcode: z.string().trim().max(40).optional().nullable().transform(v => v || null),
    active: z.boolean().default(true),
    siteVisible: z.boolean().default(false),
    badge: z.string().trim().max(40).optional().nullable().transform(v => v || null),
    ca: z.string().trim().max(20).optional().nullable().transform(v => v || null),
    photos: z.array(z.string().trim().max(400).regex(/^(\/|https:\/\/)/, 'Endereço de imagem inválido')).max(12).default([]),
    specs: z.array(z.object({ label: z.string().trim().min(1).max(60), value: z.string().trim().min(1).max(400) })).max(30).default([]),
    art: artSchema,
    ncm: z.string().trim().regex(/^\d{8}$/, 'NCM tem 8 dígitos').optional().nullable().or(z.literal('').transform(() => null)),
    cest: z.string().trim().regex(/^\d{7}$/, 'CEST tem 7 dígitos').optional().nullable().or(z.literal('').transform(() => null)),
    origin: z.string().trim().regex(/^[0-8]$/, 'Origem é um dígito de 0 a 8').optional().nullable().or(z.literal('').transform(() => null)),
}).strict().refine(b => b.maxStock === null || b.maxStock === undefined || b.maxStock >= b.minStock, { message: 'O estoque máximo precisa ser maior ou igual ao mínimo', path: ['maxStock'] });

const toData = (b: z.infer<typeof productBody>) => ({
    ...b,
    art: b.art === undefined ? undefined : b.art === null ? Prisma.DbNull : b.art,
    refCode: b.refCode || null,
});

productsRouter.post('/', requirePermission('products.manage'), async (req, res) => {
    const body = parse(productBody, req.body);
    const p = await prisma.$transaction(async tx => {
        const created = await tx.product.create({ data: toData(body), include });
        await audit(tx, req, 'CRIOU', 'Product', created.id, null, body);
        return created;
    });
    res.status(201).json(productOut(p));
});

productsRouter.put('/:id', requirePermission('products.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    if (req.body && typeof req.body === 'object' && ('stock' in req.body || 'quantity' in req.body)) {
        throw new AppError(400, 'O saldo não é alterado pelo cadastro. Use uma movimentação de estoque.', 'SALDO_NO_CADASTRO');
    }
    const body = parse(productBody, req.body);
    const before = await prisma.product.findUnique({ where: { id } });
    if (!before) throw notFound('Produto');
    const p = await prisma.$transaction(async tx => {
        const updated = await tx.product.update({ where: { id }, data: toData(body), include });
        await audit(tx, req, 'ALTEROU', 'Product', id, before, body);
        return updated;
    });
    const totals = await stockTotals([id]);
    res.json(productOut(p, totals.get(id)));
});

/** Ativar/inativar e mostrar/ocultar no site, sem reenviar o cadastro todo. */
productsRouter.patch('/:id', requirePermission('products.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const b = parse(z.object({ active: z.boolean().optional(), siteVisible: z.boolean().optional() }).strict(), req.body);
    const before = await prisma.product.findUnique({ where: { id } });
    if (!before) throw notFound('Produto');
    const p = await prisma.$transaction(async tx => {
        const updated = await tx.product.update({ where: { id }, data: b, include });
        await audit(tx, req, 'ALTEROU', 'Product', id, { active: before.active, siteVisible: before.siteVisible }, b);
        return updated;
    });
    const totals = await stockTotals([id]);
    res.json(productOut(p, totals.get(id)));
});

/** Produtos com histórico não são excluídos (preserva a rastreabilidade): são inativados. */
productsRouter.delete('/:id', requirePermission('products.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const before = await prisma.product.findUnique({ where: { id } });
    if (!before) throw notFound('Produto');
    const used = await prisma.stockMovement.count({ where: { productId: id } });
    if (used > 0) throw new AppError(409, 'Este produto tem movimentações de estoque e não pode ser excluído. Inative-o.', 'TEM_HISTORICO');
    await prisma.$transaction(async tx => {
        await tx.stockBalance.deleteMany({ where: { productId: id } });
        await tx.inventoryCountItem.deleteMany({ where: { productId: id } });
        await tx.product.delete({ where: { id } });
        await audit(tx, req, 'EXCLUIU', 'Product', id, before, null);
    });
    res.json({ ok: true });
});
