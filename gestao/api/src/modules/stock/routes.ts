import { Router } from 'express';
import { z } from 'zod';
import { MovementType, Prisma } from '@prisma/client';
import { Dec, num, prisma } from '../../db.js';
import { AppError, parse } from '../../http/errors.js';
import { requirePermission } from '../../auth/session.js';
import { audit } from '../../audit.js';
import { recordSupply } from '../suppliers.js';
import { adjustTo, applyMovement, INBOUND, MOVEMENT_LABELS, reverse, runIdempotent, transfer } from './service.js';

export const stockRouter = Router();

const qty = z.union([z.string(), z.number()]).transform((v, ctx) => {
    try {
        const d = new Dec(String(v).replace(',', '.'));
        if (!d.isFinite() || d.decimalPlaces() > 3) throw new Error();
        return d;
    } catch {
        ctx.addIssue({ code: 'custom', message: 'Quantidade inválida' });
        return z.NEVER;
    }
});
const idemKey = z.string().uuid('Chave de idempotência inválida');
const reason = z.string().trim().min(3, 'Informe o motivo').max(500);
const doc = z.string().trim().max(120).optional().nullable();

export const movementOut = (m: Prisma.StockMovementGetPayload<{ include: { product: { select: { id: true; sku: true; name: true; unitCode: true } }; location: { select: { id: true; name: true } }; user: { select: { name: true } }; supplier: { select: { id: true; legalName: true; tradeName: true } } } }>) => ({
    id: m.id.toString(), type: m.type, typeLabel: MOVEMENT_LABELS[m.type],
    product: m.product, location: m.location, user: m.user?.name ?? 'Sistema',
    quantity: num(m.quantity), balanceBefore: num(m.balanceBefore), balanceAfter: num(m.balanceAfter),
    unitCost: num(m.unitCost), reason: m.reason, documentRef: m.documentRef, transferId: m.transferId,
    inventoryCountId: m.inventoryCountId, reversalOfId: m.reversalOfId?.toString() ?? null, createdAt: m.createdAt,
    supplier: m.supplier ? { id: m.supplier.id, name: m.supplier.tradeName || m.supplier.legalName } : null,
});
const movementInclude = {
    product: { select: { id: true, sku: true, name: true, unitCode: true } },
    location: { select: { id: true, name: true } },
    user: { select: { name: true } },
    supplier: { select: { id: true, legalName: true, tradeName: true } },
} as const;

// ---------- Saldos

stockRouter.get('/balances', requirePermission('stock.view'), async (req, res) => {
    const q = parse(z.object({ locationId: z.coerce.number().int().optional(), productId: z.coerce.number().int().optional() }), req.query);
    const rows = await prisma.stockBalance.findMany({
        where: { locationId: q.locationId, productId: q.productId, OR: [{ quantity: { not: 0 } }, { reserved: { not: 0 } }] },
        include: { product: { select: { id: true, sku: true, name: true, unitCode: true, minStock: true } }, location: { select: { id: true, name: true } } },
        orderBy: [{ product: { name: 'asc' } }, { location: { name: 'asc' } }],
    });
    res.json(rows.map(r => ({
        product: { ...r.product, minStock: num(r.product.minStock) }, location: r.location,
        quantity: num(r.quantity), reserved: num(r.reserved), available: num(new Dec(r.quantity).minus(r.reserved)), updatedAt: r.updatedAt,
    })));
});

// ---------- Histórico

stockRouter.get('/movements', requirePermission('stock.view'), async (req, res) => {
    const q = parse(z.object({
        productId: z.coerce.number().int().optional(),
        locationId: z.coerce.number().int().optional(),
        type: z.nativeEnum(MovementType).optional(),
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
        search: z.string().trim().max(80).optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(200).default(50),
    }), req.query);
    const to = q.to ? new Date(q.to.getTime() + 86400e3) : undefined;
    const where: Prisma.StockMovementWhereInput = {
        productId: q.productId, locationId: q.locationId, type: q.type,
        createdAt: { gte: q.from, lt: to },
        ...(q.search ? { OR: [{ reason: { contains: q.search, mode: 'insensitive' } }, { documentRef: { contains: q.search, mode: 'insensitive' } }, { product: { name: { contains: q.search, mode: 'insensitive' } } }, { product: { sku: { contains: q.search, mode: 'insensitive' } } }] } : {}),
    };
    const [total, rows] = await Promise.all([
        prisma.stockMovement.count({ where }),
        prisma.stockMovement.findMany({ where, include: movementInclude, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    res.json({ total, page: q.page, pageSize: q.pageSize, items: rows.map(movementOut) });
});

stockRouter.get('/movement-types', requirePermission('stock.view'), (_req, res) => {
    res.json(Object.entries(MOVEMENT_LABELS).map(([value, label]) => ({ value, label, direction: INBOUND.includes(value as MovementType) ? 'in' : value === 'AJUSTE_INVENTARIO' || value === 'ESTORNO' ? 'both' : 'out' })));
});

// ---------- Lançamentos

const MANUAL_TYPES = ['ENTRADA', 'SAIDA', 'DEVOLUCAO', 'PERDA', 'CONSUMO_PRODUCAO', 'PRODUCAO_ACABADO'] as const;

stockRouter.post('/movements', requirePermission('stock.move'), async (req, res) => {
    const b = parse(z.object({
        productId: z.number().int(), locationId: z.number().int(),
        type: z.enum(MANUAL_TYPES), quantity: qty, reason, documentRef: doc,
        unitCost: qty.optional().nullable(), idempotencyKey: idemKey,
        supplierId: z.number().int().optional().nullable(),
    }), req.body);
    if (b.supplierId && b.type !== 'ENTRADA') throw new AppError(400, 'Fornecedor só se informa em entradas de mercadoria', 'FORNECEDOR');
    if (!b.quantity.isPositive()) throw new AppError(400, 'Informe uma quantidade maior que zero', 'QTD');
    if ((b.type === 'CONSUMO_PRODUCAO' || b.type === 'PRODUCAO_ACABADO') && !b.documentRef) {
        throw new AppError(400, 'Informe o documento de referência (número da OS ou da ordem de produção)', 'DOCUMENTO');
    }
    const signed = INBOUND.includes(b.type) ? b.quantity : b.quantity.negated();
    const r = await runIdempotent(b.idempotencyKey, [b.idempotencyKey], async tx => {
        const m = await applyMovement(tx, { ...b, quantity: signed, userId: req.user!.id });
        if (b.supplierId) await recordSupply(tx, b.supplierId, b.productId, b.unitCost);
        await audit(tx, req, 'MOVIMENTOU_ESTOQUE', 'StockMovement', m.id, null, { type: m.type, productId: m.productId, locationId: m.locationId, quantity: m.quantity });
        return [m];
    });
    const ids = r.replayed ? r.movements.map(m => m.id) : r.result.map(m => m.id);
    const rows = await prisma.stockMovement.findMany({ where: { id: { in: ids } }, include: movementInclude });
    res.status(r.replayed ? 200 : 201).json({ replayed: r.replayed, movements: rows.map(movementOut) });
});

stockRouter.post('/transfers', requirePermission('stock.move'), async (req, res) => {
    const b = parse(z.object({
        productId: z.number().int(), fromLocationId: z.number().int(), toLocationId: z.number().int(),
        quantity: qty, reason, documentRef: doc, idempotencyKey: idemKey,
    }), req.body);
    const r = await runIdempotent(b.idempotencyKey, [`${b.idempotencyKey}:saida`, `${b.idempotencyKey}:entrada`], async tx => {
        const ms = await transfer(tx, { ...b, userId: req.user!.id });
        await audit(tx, req, 'TRANSFERIU_ESTOQUE', 'StockMovement', ms[0].transferId, null, { productId: b.productId, from: b.fromLocationId, to: b.toLocationId, quantity: b.quantity });
        return ms;
    });
    const ids = r.replayed ? r.movements.map(m => m.id) : r.result.map(m => m.id);
    const rows = await prisma.stockMovement.findMany({ where: { id: { in: ids } }, include: movementInclude });
    res.status(r.replayed ? 200 : 201).json({ replayed: r.replayed, movements: rows.map(movementOut) });
});

stockRouter.post('/adjustments', requirePermission('stock.adjust'), async (req, res) => {
    const b = parse(z.object({ productId: z.number().int(), locationId: z.number().int(), newQuantity: qty, reason, idempotencyKey: idemKey }), req.body);
    const r = await runIdempotent(b.idempotencyKey, [b.idempotencyKey], async tx => {
        const m = await adjustTo(tx, { productId: b.productId, locationId: b.locationId, target: b.newQuantity, reason: b.reason, userId: req.user!.id, idempotencyKey: b.idempotencyKey });
        if (!m) throw new AppError(400, 'O saldo já é exatamente esse. Nada foi alterado.', 'SEM_DIFERENCA');
        await audit(tx, req, 'AJUSTOU_ESTOQUE', 'StockMovement', m.id, { balance: m.balanceBefore }, { balance: m.balanceAfter });
        return [m];
    });
    const ids = r.replayed ? r.movements.map(m => m.id) : r.result.map(m => m.id);
    const rows = await prisma.stockMovement.findMany({ where: { id: { in: ids } }, include: movementInclude });
    res.status(r.replayed ? 200 : 201).json({ replayed: r.replayed, movements: rows.map(movementOut) });
});

stockRouter.post('/movements/:id/reverse', requirePermission('stock.adjust'), async (req, res) => {
    const { reason: why } = parse(z.object({ reason }), req.body);
    const id = BigInt(parse(z.string().regex(/^\d+$/, 'Movimentação inválida'), req.params.id));
    const m = await prisma.$transaction(async tx => {
        const rev = await reverse(tx, id, why, req.user!.id);
        await audit(tx, req, 'ESTORNOU_MOVIMENTACAO', 'StockMovement', id, null, { reversal: rev.id });
        return rev;
    });
    const row = await prisma.stockMovement.findUniqueOrThrow({ where: { id: m.id }, include: movementInclude });
    res.status(201).json(movementOut(row));
});
