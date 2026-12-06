import { Router } from 'express';
import { z } from 'zod';
import { Dec, num, prisma } from '../db.js';
import { AppError, conflict, notFound, parse } from '../http/errors.js';
import { requirePermission } from '../auth/session.js';
import { audit } from '../audit.js';
import { adjustTo } from './stock/service.js';

/**
 * Inventário (contagem física) por local:
 *  1. abrir: registra o saldo esperado de cada produto do local;
 *  2. contar: informar as quantidades contadas (pode salvar aos poucos);
 *  3. fechar: gera um AJUSTE_INVENTARIO para cada diferença, numa única transação.
 */
export const inventoryRouter = Router();

const countOut = async (id: number) => {
    const c = await prisma.inventoryCount.findUnique({
        where: { id },
        include: { location: true, items: { include: { product: { select: { id: true, sku: true, name: true, unitCode: true } } }, orderBy: { product: { name: 'asc' } } } },
    });
    if (!c) throw notFound('Inventário');
    const users = await prisma.user.findMany({ where: { id: { in: [c.createdBy, c.closedBy].filter(Boolean) as string[] } }, select: { id: true, name: true } });
    const name = (id: string | null) => users.find(u => u.id === id)?.name ?? null;
    const items = c.items.map(i => ({
        product: i.product, expected: num(i.expected), counted: num(i.counted),
        difference: i.counted === null ? null : num(new Dec(i.counted).minus(i.expected)),
    }));
    return {
        id: c.id, status: c.status, notes: c.notes, location: { id: c.location.id, name: c.location.name },
        createdBy: name(c.createdBy), closedBy: name(c.closedBy), createdAt: c.createdAt, closedAt: c.closedAt,
        totals: { items: items.length, counted: items.filter(i => i.counted !== null).length, divergent: items.filter(i => i.difference !== null && i.difference !== 0).length },
        items,
    };
};

inventoryRouter.get('/', requirePermission('stock.view'), async (_req, res) => {
    const counts = await prisma.inventoryCount.findMany({ orderBy: { id: 'desc' }, take: 100, include: { location: true, _count: { select: { items: true } } } });
    res.json(counts.map(c => ({ id: c.id, status: c.status, location: { id: c.location.id, name: c.location.name }, items: c._count.items, notes: c.notes, createdAt: c.createdAt, closedAt: c.closedAt })));
});

inventoryRouter.get('/:id', requirePermission('stock.view'), async (req, res) => {
    res.json(await countOut(parse(z.coerce.number().int(), req.params.id)));
});

inventoryRouter.post('/', requirePermission('stock.adjust'), async (req, res) => {
    const b = parse(z.object({ locationId: z.number().int(), notes: z.string().trim().max(500).default(''), productIds: z.array(z.number().int()).max(5000).optional() }), req.body);
    const loc = await prisma.location.findUnique({ where: { id: b.locationId } });
    if (!loc || !loc.active) throw notFound('Local');
    const open = await prisma.inventoryCount.findFirst({ where: { locationId: b.locationId, status: 'ABERTO' } });
    if (open) throw conflict(`Já existe um inventário aberto neste local (#${open.id})`, 'INVENTARIO_ABERTO');

    const id = await prisma.$transaction(async tx => {
        // produtos do local: quem tem saldo lá + quem tem o local como padrão (+ os escolhidos)
        const balances = await tx.stockBalance.findMany({ where: { locationId: b.locationId } });
        const defaults = await tx.product.findMany({ where: { defaultLocationId: b.locationId, active: true }, select: { id: true } });
        const ids = new Set([...balances.filter(x => !new Dec(x.quantity).isZero()).map(x => x.productId), ...defaults.map(p => p.id), ...(b.productIds ?? [])]);
        if (!ids.size) throw new AppError(400, 'Nenhum produto neste local. Escolha os produtos a contar.', 'SEM_ITENS');
        const qtyOf = new Map(balances.map(x => [x.productId, new Dec(x.quantity)]));
        const c = await tx.inventoryCount.create({
            data: {
                locationId: b.locationId, notes: b.notes, createdBy: req.user!.id,
                items: { create: [...ids].map(productId => ({ productId, expected: qtyOf.get(productId) ?? new Dec(0) })) },
            },
        });
        await audit(tx, req, 'ABRIU_INVENTARIO', 'InventoryCount', c.id, null, { locationId: b.locationId, items: ids.size });
        return c.id;
    });
    res.status(201).json(await countOut(id));
});

/** Salva quantidades contadas (parcial ou total). */
inventoryRouter.put('/:id/items', requirePermission('stock.adjust'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const b = parse(z.object({ items: z.array(z.object({ productId: z.number().int(), counted: z.union([z.coerce.number().min(0), z.null()]) })).min(1).max(5000) }), req.body);
    const c = await prisma.inventoryCount.findUnique({ where: { id } });
    if (!c) throw notFound('Inventário');
    if (c.status !== 'ABERTO') throw conflict('Este inventário já foi encerrado', 'ENCERRADO');
    await prisma.$transaction(async tx => {
        for (const it of b.items) {
            await tx.inventoryCountItem.upsert({
                where: { countId_productId: { countId: id, productId: it.productId } },
                update: { counted: it.counted },
                create: { countId: id, productId: it.productId, expected: (await tx.stockBalance.findUnique({ where: { productId_locationId: { productId: it.productId, locationId: c.locationId } } }))?.quantity ?? 0, counted: it.counted },
            });
        }
    });
    res.json(await countOut(id));
});

inventoryRouter.post('/:id/close', requirePermission('stock.adjust'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const { applyUncounted } = parse(z.object({ applyUncounted: z.boolean().default(false) }), req.body ?? {});
    await prisma.$transaction(async tx => {
        // trava o inventário para que dois fechamentos simultâneos não gerem ajustes em dobro
        const [c] = await tx.$queryRaw<{ id: number; status: string; location_id: number }[]>`SELECT id, status, location_id FROM inventory_counts WHERE id = ${id} FOR UPDATE`;
        if (!c) throw notFound('Inventário');
        if (c.status !== 'ABERTO') throw conflict('Este inventário já foi encerrado', 'ENCERRADO');
        const items = await tx.inventoryCountItem.findMany({ where: { countId: id } });
        const pending = items.filter(i => i.counted === null);
        if (pending.length && !applyUncounted) throw new AppError(400, `${pending.length} produto(s) ainda sem contagem. Conte todos ou confirme que os não contados ficam como estão.`, 'CONTAGEM_INCOMPLETA');
        let adjusted = 0;
        for (const it of items) {
            if (it.counted === null) continue;
            const m = await adjustTo(tx, {
                productId: it.productId, locationId: c.location_id, target: new Dec(it.counted),
                reason: `Inventário #${id}`, userId: req.user!.id, inventoryCountId: id, idempotencyKey: `inventario:${id}:${it.productId}`,
            });
            if (m) adjusted++;
        }
        await tx.inventoryCount.update({ where: { id }, data: { status: 'FECHADO', closedBy: req.user!.id, closedAt: new Date() } });
        await audit(tx, req, 'FECHOU_INVENTARIO', 'InventoryCount', id, null, { adjusted, counted: items.length - pending.length });
    }, { timeout: 60000 });
    res.json(await countOut(id));
});

inventoryRouter.post('/:id/cancel', requirePermission('stock.adjust'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const c = await prisma.inventoryCount.findUnique({ where: { id } });
    if (!c) throw notFound('Inventário');
    if (c.status !== 'ABERTO') throw conflict('Este inventário já foi encerrado', 'ENCERRADO');
    await prisma.$transaction(async tx => {
        await tx.inventoryCount.update({ where: { id }, data: { status: 'CANCELADO', closedBy: req.user!.id, closedAt: new Date() } });
        await audit(tx, req, 'CANCELOU_INVENTARIO', 'InventoryCount', id);
    });
    res.json(await countOut(id));
});
