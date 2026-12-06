import { Router, type Request } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { ConsumptionMode, Prisma, ProductionStatus } from '@prisma/client';
import { Dec, num, prisma } from '../../db.js';
import { config } from '../../config.js';
import { AppError, notFound, parse } from '../../http/errors.js';
import { publicWriteLimiter } from '../../http/security.js';
import { requirePermission } from '../../auth/session.js';
import { audit } from '../../audit.js';
import { logger } from '../../logger.js';
import { oficio, OFICIO_STATUS_LABEL } from '../../integrations/oficio.js';
import { cancelOrder, completeOrder, createOrder, manualProgress, materialLoss, materialReturn, orderCosts, requirements, reserveMissing, startOrder, syncAll, syncOrder } from './service.js';

export const productionRouter = Router();

const dec = z.union([z.string(), z.number()]).transform((v, ctx) => {
    try { const d = new Dec(String(v).replace(',', '.')); if (!d.isFinite() || d.isNegative() || d.decimalPlaces() > 4) throw 0; return d; }
    catch { ctx.addIssue({ code: 'custom', message: 'Número inválido' }); return z.NEVER; }
});
const idParam = (req: Request) => parse(z.coerce.number().int().positive(), req.params.id);
const key = z.string().uuid();

// ---------------------------------------------------------------- Ficha técnica

productionRouter.get('/boms/:productId', requirePermission('production.view'), async (req, res) => {
    const productId = parse(z.coerce.number().int(), req.params.productId);
    const bom = await prisma.bom.findUnique({ where: { productId }, include: { items: { include: { material: { select: { id: true, sku: true, name: true, unitCode: true, cost: true } } } } } });
    if (!bom) { res.json({ productId, laborCost: 0, notes: '', items: [], unitCost: 0 }); return; }
    const items = bom.items.map(i => {
        const perUnit = new Dec(i.quantity).times(new Dec(1).plus(new Dec(i.lossPercent).dividedBy(100)));
        return { material: { ...i.material, cost: num(i.material.cost) }, quantity: num(i.quantity), lossPercent: num(i.lossPercent), cost: num(perUnit.times(i.material.cost)) };
    });
    const materialCost = items.reduce((a, i) => a + (i.cost ?? 0), 0);
    res.json({ productId, laborCost: num(bom.laborCost), notes: bom.notes, items, materialCost, unitCost: materialCost + Number(bom.laborCost), updatedAt: bom.updatedAt });
});

productionRouter.put('/boms/:productId', requirePermission('production.manage'), async (req, res) => {
    const productId = parse(z.coerce.number().int(), req.params.productId);
    const b = parse(z.object({
        laborCost: dec.default('0'),
        notes: z.string().trim().max(1000).default(''),
        items: z.array(z.object({ materialId: z.number().int(), quantity: dec, lossPercent: dec.default('0') })).max(100),
    }), req.body);
    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) throw notFound('Produto');
    if (b.items.some(i => i.materialId === productId)) throw new AppError(400, 'Um produto não pode ser material dele mesmo', 'CICLO');
    if (new Set(b.items.map(i => i.materialId)).size !== b.items.length) throw new AppError(400, 'Material repetido na ficha técnica', 'REPETIDO');
    if (b.items.some(i => !i.quantity.isPositive())) throw new AppError(400, 'Quantidade por unidade precisa ser maior que zero', 'QTD');
    if (b.items.some(i => i.lossPercent.greaterThanOrEqualTo(100))) throw new AppError(400, 'Perda prevista precisa ser menor que 100%', 'PERDA');
    const before = await prisma.bom.findUnique({ where: { productId }, include: { items: true } });
    await prisma.$transaction(async tx => {
        const bom = await tx.bom.upsert({ where: { productId }, create: { productId, laborCost: b.laborCost, notes: b.notes }, update: { laborCost: b.laborCost, notes: b.notes } });
        await tx.bomItem.deleteMany({ where: { bomId: bom.id } });
        if (b.items.length) await tx.bomItem.createMany({ data: b.items.map(i => ({ bomId: bom.id, materialId: i.materialId, quantity: i.quantity, lossPercent: i.lossPercent })) });
        await audit(tx, req, before ? 'ALTEROU' : 'CRIOU', 'Bom', productId, before, b);
    });
    res.json({ ok: true });
});

// ---------------------------------------------------------------- Ordens

const opInclude = { product: { select: { id: true, sku: true, name: true, unitCode: true } }, materialLocation: { select: { id: true, name: true } }, finishedLocation: { select: { id: true, name: true } }, creator: { select: { name: true } } } as const;
type OpRow = Prisma.ProductionOrderGetPayload<{ include: typeof opInclude }>;

const opOut = (o: OpRow) => ({
    id: o.id, code: `OP-${o.id}`, status: o.status, consumptionMode: o.consumptionMode,
    product: o.product, quantityPlanned: num(o.quantityPlanned),
    progress: { produced: num(o.qtyProduced), delivered: num(o.qtyDelivered), approved: num(o.qtyApproved), rejected: num(o.qtyRejected) },
    materialLocation: o.materialLocation, finishedLocation: o.finishedLocation,
    dueDate: o.dueDate, notes: o.notes, createdBy: o.creator?.name ?? null, createdAt: o.createdAt, startedAt: o.startedAt, finishedAt: o.finishedAt,
    external: o.externalOrderId ? { id: o.externalOrderId, number: o.externalOrderNumber, status: o.externalStatus, statusLabel: o.externalStatus ? OFICIO_STATUS_LABEL[o.externalStatus] ?? o.externalStatus : null, lastSyncAt: o.lastSyncAt } : null,
    responsible: o.responsible,
    estimatedUnitCost: num(o.estimatedUnitCost), laborUnitCost: num(o.laborUnitCost),
});

productionRouter.get('/orders', requirePermission('production.view'), async (req, res) => {
    const q = parse(z.object({ status: z.nativeEnum(ProductionStatus).optional(), search: z.string().trim().max(80).optional() }), req.query);
    const rows = await prisma.productionOrder.findMany({
        where: {
            status: q.status,
            ...(q.search ? { OR: [{ product: { name: { contains: q.search, mode: 'insensitive' } } }, { product: { sku: { contains: q.search, mode: 'insensitive' } } }, { responsible: { contains: q.search, mode: 'insensitive' } }, ...(/^\d+$/.test(q.search) ? [{ id: Number(q.search) }, { externalOrderNumber: Number(q.search) }] : [])] } : {}),
        },
        include: { ...opInclude, materials: { select: { required: true, reserved: true } } },
        orderBy: { id: 'desc' }, take: 300,
    });
    const counts = await prisma.productionOrder.groupBy({ by: ['status'], _count: true });
    res.json({
        counts: Object.fromEntries(counts.map(c => [c.status, c._count])),
        items: rows.map(o => ({ ...opOut(o), materialShortage: o.status === 'PLANEJADA' && o.materials.some(m => new Dec(m.reserved).lessThan(m.required)) })),
    });
});

productionRouter.get('/orders/:id', requirePermission('production.view'), async (req, res) => {
    const id = idParam(req);
    const o = await prisma.productionOrder.findUnique({
        where: { id },
        include: { ...opInclude, materials: { include: { material: { select: { id: true, sku: true, name: true, unitCode: true } } }, orderBy: { material: { name: 'asc' } } }, events: { orderBy: { createdAt: 'asc' }, include: { user: { select: { name: true } } } } },
    });
    if (!o) throw notFound('Ordem de produção');
    res.json({
        ...opOut(o),
        materials: o.materials.map(m => ({
            material: m.material, perUnit: num(m.perUnit), required: num(m.required), reserved: num(m.reserved), consumed: num(m.consumed), lost: num(m.lost), returned: num(m.returned), unitCost: num(m.unitCost),
            outstanding: num(new Dec(m.consumed).minus(m.lost).minus(m.returned)),
        })),
        events: o.events.map(e => ({ id: e.id.toString(), type: e.type, message: e.message, user: e.user?.name ?? null, createdAt: e.createdAt, at: (e.data as { at?: string } | null)?.at ?? null })),
        costs: orderCosts(o),
    });
});

const createBody = z.object({
    productId: z.number().int(), quantity: dec,
    materialLocationId: z.number().int(), finishedLocationId: z.number().int(),
    consumptionMode: z.nativeEnum(ConsumptionMode).default('NO_ENVIO'),
    dueDate: z.coerce.date().optional().nullable(), notes: z.string().trim().max(1000).default(''),
    laborUnitCost: dec.optional().nullable(),
});

/** Prévia: materiais necessários e disponibilidade, sem gravar nada. */
productionRouter.post('/orders/preview', requirePermission('production.view'), async (req, res) => {
    const b = parse(createBody.pick({ productId: true, quantity: true, materialLocationId: true }), req.body);
    if (!b.quantity.isPositive()) throw new AppError(400, 'Informe a quantidade', 'QTD');
    const r = await requirements(b.productId, b.quantity, b.materialLocationId);
    res.json({
        items: r.items.map(i => ({ material: { id: i.material.id, sku: i.material.sku, name: i.material.name, unitCode: i.material.unitCode }, perUnit: num(i.perUnit), required: num(i.required), available: num(i.available), shortage: num(i.shortage) })),
        estimatedUnitCost: num(r.estimatedUnitCost), laborCost: num(r.bom.laborCost),
        sufficient: r.items.every(i => i.shortage.isZero()),
    });
});

productionRouter.post('/orders', requirePermission('production.manage'), async (req, res) => {
    const b = parse(createBody, req.body);
    if (!b.quantity.isPositive()) throw new AppError(400, 'Informe a quantidade a produzir', 'QTD');
    const op = await createOrder({ ...b, quantity: b.quantity }, req.user!.id);
    await audit(prisma, req, 'CRIOU', 'ProductionOrder', op.id, null, { productId: b.productId, quantity: b.quantity });
    res.status(201).json({ id: op.id });
});

productionRouter.post('/orders/:id/reserve', requirePermission('production.manage'), async (req, res) => {
    const id = idParam(req);
    const still = await reserveMissing(id, req.user!.id);
    res.json({ complete: still === 0 });
});

productionRouter.post('/orders/:id/start', requirePermission('production.manage'), async (req, res) => {
    const id = idParam(req);
    const b = parse(z.discriminatedUnion('mode', [
        z.object({ mode: z.literal('manual') }),
        z.object({ mode: z.literal('link'), orderNumber: z.coerce.number().int().positive() }),
        z.object({ mode: z.literal('create'), thirdPartyId: z.string().uuid('Escolha a costureira'), dueDate: z.string().min(8, 'Informe o prazo'), unitPrice: z.coerce.number().min(0), requiresAcceptance: z.boolean().default(true), notes: z.string().trim().max(1000).optional().nullable() }),
    ]), req.body);
    await startOrder(id, b, req.user!.id);
    await audit(prisma, req, 'INICIOU_PRODUCAO', 'ProductionOrder', id, null, b);
    res.json({ ok: true });
});

productionRouter.post('/orders/:id/sync', requirePermission('production.view'), async (req, res) => {
    res.json(await syncOrder(idParam(req)));
});

productionRouter.post('/orders/:id/progress', requirePermission('production.manage'), async (req, res) => {
    const id = idParam(req);
    const b = parse(z.object({ approved: dec.default('0'), rejected: dec.default('0'), note: z.string().trim().max(300).default(''), idempotencyKey: key }), req.body);
    const r = await manualProgress(id, b, req.user!.id);
    res.status(r.replayed ? 200 : 201).json(r);
});

const materialBody = z.object({ materialId: z.number().int(), quantity: dec, reason: z.string().trim().min(3, 'Informe o motivo').max(300), idempotencyKey: key });

productionRouter.post('/orders/:id/material-loss', requirePermission('production.manage'), async (req, res) => {
    const b = parse(materialBody, req.body);
    if (!b.quantity.isPositive()) throw new AppError(400, 'Informe a quantidade', 'QTD');
    await materialLoss(idParam(req), b, req.user!.id);
    res.status(201).json({ ok: true });
});

productionRouter.post('/orders/:id/material-return', requirePermission('production.manage'), async (req, res) => {
    const b = parse(materialBody, req.body);
    if (!b.quantity.isPositive()) throw new AppError(400, 'Informe a quantidade', 'QTD');
    await materialReturn(idParam(req), b, req.user!.id);
    res.status(201).json({ ok: true });
});

productionRouter.post('/orders/:id/complete', requirePermission('production.manage'), async (req, res) => {
    const id = idParam(req);
    await completeOrder(id, req.user!.id);
    await audit(prisma, req, 'CONCLUIU_PRODUCAO', 'ProductionOrder', id);
    res.json({ ok: true });
});

productionRouter.post('/orders/:id/cancel', requirePermission('production.manage'), async (req, res) => {
    const id = idParam(req);
    const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Informe o motivo').max(300) }), req.body);
    await cancelOrder(id, reason, req.user!.id);
    await audit(prisma, req, 'CANCELOU_PRODUCAO', 'ProductionOrder', id, null, { reason });
    res.json({ ok: true });
});

// ---------------------------------------------------------------- Integração

productionRouter.get('/integration', requirePermission('production.view'), async (_req, res) => {
    const state = await prisma.integrationState.findUnique({ where: { key: 'oficio.cursor' } });
    let connection: { ok: boolean; company?: string; error?: string } = { ok: false };
    if (config.oficioEnabled) {
        try { const p = await oficio.ping(); connection = { ok: true, company: p.company.tradeName || p.company.name }; }
        catch (e) { connection = { ok: false, error: e instanceof Error ? e.message : 'erro' }; }
    }
    const webhooks = await prisma.webhookEvent.count({ where: { source: 'oficio', receivedAt: { gte: new Date(Date.now() - 86400e3) } } });
    res.json({ configured: config.oficioEnabled, webhookConfigured: !!config.OFICIO_WEBHOOK_SECRET, connection, sync: state?.value ?? null, webhooksLast24h: webhooks, intervalSec: config.OFICIO_SYNC_INTERVAL_SEC });
});

productionRouter.get('/integration/third-parties', requirePermission('production.manage'), async (_req, res) => {
    res.json(await oficio.thirdParties());
});

productionRouter.post('/integration/sync', requirePermission('production.view'), async (_req, res) => {
    res.json(await syncAll());
});

// ---------------------------------------------------------------- Aviso do sistema de produção (webhook)

export const webhookRouter = Router();

/**
 * O sistema de produção avisa que algo mudou. O aviso é assinado (HMAC-SHA256 com OFICIO_WEBHOOK_SECRET)
 * e não carrega dados: a plataforma busca as mudanças pela API. Avisos repetidos são ignorados.
 */
webhookRouter.post('/oficio', publicWriteLimiter, async (req, res) => {
    if (!config.OFICIO_WEBHOOK_SECRET) throw new AppError(503, 'Webhook não configurado', 'WEBHOOK_OFF');
    const raw = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from('');
    const ts = String(req.headers['x-oficio-timestamp'] ?? '');
    const sig = String(req.headers['x-oficio-signature'] ?? '').replace(/^sha256=/, '');
    const age = Math.abs(Date.now() / 1000 - Number(ts));
    const expected = crypto.createHmac('sha256', config.OFICIO_WEBHOOK_SECRET).update(`${ts}.${raw.toString('utf8')}`).digest('hex');
    if (!ts || !(age < 300) || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
        throw new AppError(401, 'Assinatura inválida', 'ASSINATURA');
    }
    const { eventId } = parse(z.object({ eventId: z.string().min(8).max(80), event: z.string().max(60) }), req.body);
    try {
        await prisma.webhookEvent.create({ data: { source: 'oficio', eventId } });
    } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') { res.json({ ok: true, duplicate: true }); return; }
        throw e;
    }
    res.status(202).json({ ok: true });
    // processa depois de responder (o sistema de produção não fica esperando)
    syncAll()
        .then(() => prisma.webhookEvent.updateMany({ where: { source: 'oficio', eventId }, data: { processedAt: new Date() } }))
        .catch(err => {
            logger.error({ err }, 'falha ao processar aviso do sistema de produção');
            return prisma.webhookEvent.updateMany({ where: { source: 'oficio', eventId }, data: { error: String(err?.message ?? err).slice(0, 500) } });
        });
});
