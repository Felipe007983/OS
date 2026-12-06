/**
 * API de integração com a Plataforma Alliança Safety (estoque e ordens de produção).
 *
 * Autenticação por chave de serviço (cabeçalho X-Api-Key = INTEGRATION_API_KEY), sem login de usuário.
 * Tudo fica restrito à empresa INTEGRATION_COMPANY_ID. Nenhum dado de pagamento ou de pessoa
 * (CPF, PIX, endereço) é exposto: só o necessário para acompanhar a produção.
 *
 *   GET  /api/integration/ping                    teste da chave
 *   GET  /api/integration/third-parties           costureiras/facções ativas
 *   GET  /api/integration/products                catálogo (para vincular por SKU)
 *   GET  /api/integration/changes?since=ISO       OS alteradas desde a data (sincronização incremental)
 *   GET  /api/integration/service-orders/:id      OS completa (itens, apontamentos, remessas, histórico)
 *   POST /api/integration/service-orders          cria OS a partir de uma ordem de produção da plataforma (idempotente por externalRef)
 */
import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { INTEGRATION } from '../../shared/integration-config.js';
import { OS_STATUS } from '../../shared/stateMachine.js';
import { ensurePaymentForOrder } from '../../shared/payment.service.js';
import { logAudit } from '../../middlewares/audit.service.js';
import { firstZodError } from '../../shared/zod.js';

export const integrationRouter = Router();

const sha = (s: string) => crypto.createHash('sha256').update(s).digest();

/** Confere a chave em tempo constante. Sem chave configurada, a integração fica desligada. */
const requireApiKey = (req: Request, res: Response, next: NextFunction): void => {
  if (!INTEGRATION.enabled) {
    res.status(503).json({ error: 'Integração desativada (defina INTEGRATION_API_KEY e INTEGRATION_COMPANY_ID)' });
    return;
  }
  const given = String(req.headers['x-api-key'] ?? '');
  if (!given || !crypto.timingSafeEqual(sha(given), sha(INTEGRATION.apiKey))) {
    res.status(401).json({ error: 'Chave de integração inválida' });
    return;
  }
  next();
};

integrationRouter.use(requireApiKey);

const companyId = () => INTEGRATION.companyId;

integrationRouter.get('/ping', async (_req, res) => {
  const company = await prisma.company.findUnique({ where: { id: companyId() }, select: { id: true, name: true, tradeName: true } });
  if (!company) { res.status(500).json({ error: 'INTEGRATION_COMPANY_ID não corresponde a nenhuma empresa' }); return; }
  res.json({ ok: true, company });
});

integrationRouter.get('/third-parties', async (_req, res) => {
  const list = await prisma.thirdParty.findMany({
    where: { companyId: companyId(), status: 'ATIVO' },
    select: { id: true, name: true, city: true, state: true },
    orderBy: { name: 'asc' },
  });
  res.json(list);
});

integrationRouter.get('/products', async (_req, res) => {
  const list = await prisma.product.findMany({
    where: { companyId: companyId(), active: true },
    select: { id: true, name: true, sku: true, category: true, defaultUnitPrice: true },
    orderBy: { name: 'asc' },
  });
  res.json(list);
});

/** OS que mudaram desde `since` (a própria OS, itens, remessas ou apontamentos). */
integrationRouter.get('/changes', async (req, res) => {
  const since = new Date(String(req.query.since ?? 0));
  if (Number.isNaN(since.getTime())) { res.status(400).json({ error: 'Parâmetro since inválido' }); return; }
  const now = new Date();
  const orders = await prisma.serviceOrder.findMany({
    where: {
      companyId: companyId(),
      OR: [
        { updatedAt: { gt: since } },
        { items: { some: { updatedAt: { gt: since } } } },
        { deliveries: { some: { updatedAt: { gt: since } } } },
        { statusHistory: { some: { createdAt: { gt: since } } } },
      ],
    },
    select: { id: true, orderNumber: true, status: true, updatedAt: true },
    orderBy: { updatedAt: 'asc' },
    take: 500,
  });
  res.json({ until: now.toISOString(), orders });
});

const orderInclude = {
  thirdParty: { select: { id: true, name: true } },
  items: {
    include: {
      product: { select: { sku: true } },
      productionRecords: { select: { quantity: true, createdAt: true, recordedByUser: { select: { name: true } } }, orderBy: { createdAt: 'asc' as const } },
    },
    orderBy: { createdAt: 'asc' as const },
  },
  deliveries: { include: { items: true }, orderBy: { deliveryNumber: 'asc' as const } },
  statusHistory: { orderBy: { createdAt: 'asc' as const } },
};

type FullOrder = NonNullable<Awaited<ReturnType<typeof loadOrder>>>;
const loadOrder = (id: string) => prisma.serviceOrder.findFirst({ where: { id, companyId: companyId() }, include: orderInclude });

const orderOut = (o: FullOrder) => ({
  id: o.id, orderNumber: o.orderNumber, status: o.status,
  thirdParty: o.thirdParty, dueDate: o.dueDate, sentAt: o.sentAt, acceptedAt: o.acceptedAt,
  createdAt: o.createdAt, updatedAt: o.updatedAt, notes: o.notes,
  items: o.items.map((i) => ({
    id: i.id, productId: i.productId, sku: i.product?.sku ?? null, productName: i.productName,
    quantityRequested: i.quantityRequested, quantityProduced: i.quantityProduced, quantityDelivered: i.quantityDelivered,
    quantityApproved: i.quantityApproved, quantityRejected: i.quantityRejected, unitPrice: i.unitPrice,
    productionRecords: i.productionRecords.map((r) => ({ quantity: r.quantity, createdAt: r.createdAt, recordedBy: r.recordedByUser?.name ?? null })),
  })),
  deliveries: o.deliveries.map((d) => ({
    id: d.id, deliveryNumber: d.deliveryNumber, status: d.status, deliveryDate: d.deliveryDate,
    conferencedAt: d.conferencedAt, conferencedBy: d.conferencedBy,
    items: d.items.map((di) => ({
      id: di.id, serviceOrderItemId: di.serviceOrderItemId, quantityDelivered: di.quantityDelivered,
      quantityApproved: di.quantityApproved, quantityRejected: di.quantityRejected, rejectionReason: di.rejectionReason,
    })),
  })),
  statusHistory: o.statusHistory.map((h) => ({ fromStatus: h.fromStatus, toStatus: h.toStatus, reason: h.reason, changedBy: h.changedBy, createdAt: h.createdAt })),
});

integrationRouter.get('/service-orders/:id', async (req, res) => {
  const o = await loadOrder(String(req.params.id));
  if (!o) { res.status(404).json({ error: 'OS não encontrada' }); return; }
  res.json(orderOut(o));
});

/** Busca uma OS pelo número (para vincular uma OS já existente a uma ordem de produção). */
integrationRouter.get('/service-orders', async (req, res) => {
  const n = Number(req.query.number);
  if (!Number.isInteger(n) || n <= 0) { res.status(400).json({ error: 'Informe o número da OS' }); return; }
  const found = await prisma.serviceOrder.findFirst({ where: { companyId: companyId(), orderNumber: n }, select: { id: true } });
  if (!found) { res.status(404).json({ error: `OS ${String(n).padStart(6, '0')} não encontrada` }); return; }
  res.json(orderOut((await loadOrder(found.id))!));
});

const createSchema = z.object({
  externalRef: z.string().trim().min(1).max(40),
  thirdPartyId: z.string().uuid('Selecione a costureira'),
  dueDate: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), 'Prazo inválido'),
  requiresAcceptance: z.boolean().default(true),
  notes: z.string().trim().max(2000).optional().nullable(),
  items: z.array(z.object({
    sku: z.string().trim().max(60).optional().nullable(),
    productName: z.string().trim().min(1).max(200),
    quantity: z.coerce.number().int().positive(),
    unitPrice: z.coerce.number().min(0),
  })).min(1).max(50),
});

/** Marca no campo de observações que identifica a origem da OS (e evita duplicar em reenvios). */
const marker = (ref: string) => `[Plataforma ${ref}]`;

integrationRouter.post('/service-orders', async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: firstZodError(parsed.error) }); return; }
  const b = parsed.data;
  const cid = companyId();

  // Idempotência: a mesma ordem de produção nunca gera duas OS
  const existing = await prisma.serviceOrder.findFirst({ where: { companyId: cid, notes: { contains: marker(b.externalRef) } }, select: { id: true } });
  if (existing) { res.status(200).json({ replayed: true, order: orderOut((await loadOrder(existing.id))!) }); return; }

  const [thirdParty, creator] = await Promise.all([
    prisma.thirdParty.findFirst({ where: { id: b.thirdPartyId, companyId: cid, status: 'ATIVO' } }),
    prisma.user.findFirst({ where: { companyId: cid, email: INTEGRATION.userEmail, role: 'ADMIN', status: 'ATIVO' } }),
  ]);
  if (!thirdParty) { res.status(400).json({ error: 'Costureira não encontrada ou inativa' }); return; }
  if (!creator) { res.status(500).json({ error: 'INTEGRATION_USER_EMAIL precisa ser um administrador ativo da empresa' }); return; }

  const skus = b.items.map((i) => i.sku).filter(Boolean) as string[];
  const products = skus.length ? await prisma.product.findMany({ where: { companyId: cid, sku: { in: skus, mode: 'insensitive' } }, select: { id: true, sku: true } }) : [];
  const bySku = new Map(products.map((p) => [p.sku!.toUpperCase(), p.id]));

  const items = b.items.map((i) => ({
    productId: i.sku ? bySku.get(i.sku.toUpperCase()) ?? null : null,
    productName: i.productName,
    quantityRequested: i.quantity,
    unitPrice: i.unitPrice,
    totalPrice: i.quantity * i.unitPrice,
  }));
  const totalPieces = items.reduce((a, i) => a + i.quantityRequested, 0);
  const totalAmount = items.reduce((a, i) => a + i.totalPrice, 0);
  const notes = [marker(b.externalRef), b.notes].filter(Boolean).join(' ');

  const order = await prisma.$transaction(async (tx) => {
    const last = await tx.serviceOrder.findFirst({ where: { companyId: cid }, orderBy: { orderNumber: 'desc' }, select: { orderNumber: true } });
    const created = await tx.serviceOrder.create({
      data: {
        companyId: cid, orderNumber: (last?.orderNumber ?? 0) + 1, thirdPartyId: b.thirdPartyId, createdByUserId: creator.id,
        pricingModel: 'UNIT_PRICE', totalPieces, totalAmount, dueDate: new Date(b.dueDate),
        status: b.requiresAcceptance ? OS_STATUS.RASCUNHO : OS_STATUS.ACEITA,
        requiresAcceptance: b.requiresAcceptance,
        ...(b.requiresAcceptance ? {} : { acceptedAt: new Date(), acceptanceType: 'DISPENSADO' }),
        notes, items: { create: items },
      },
    });
    await tx.orderStatusHistory.create({
      data: {
        serviceOrderId: created.id, fromStatus: 'NOVA', toStatus: created.status, changedBy: 'Plataforma',
        reason: `Criada a partir da ordem de produção ${b.externalRef}${b.requiresAcceptance ? ' (aguarda envio para aceite)' : ' e liberada para produção'}`,
      },
    });
    return created;
  });

  await ensurePaymentForOrder(order.id);
  await logAudit({ companyId: cid, userId: creator.id, action: 'CREATE', entity: 'ServiceOrder', entityId: order.id, newValues: { origem: 'Plataforma', externalRef: b.externalRef, orderNumber: order.orderNumber } });
  res.status(201).json({ replayed: false, order: orderOut((await loadOrder(order.id))!) });
});
