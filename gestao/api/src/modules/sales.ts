import { Router, type Request } from 'express';
import { z } from 'zod';
import { Prisma, SalesOrderStatus } from '@prisma/client';
import { Dec, num, prisma, type Tx } from '../db.js';
import { AppError, conflict, notFound, parse } from '../http/errors.js';
import { requirePermission } from '../auth/session.js';
import { audit } from '../audit.js';
import { applyMovement, releaseReserve, reserveUpTo, reverse } from './stock/service.js';
import { customerOut } from './customers.js';

/**
 * Pedidos de venda (fase 6.1). Fluxo: RASCUNHO → APROVADO (reserva o estoque) → FATURADO (baixa o estoque e gera as parcelas).
 * O pedido nasce na gestão, a partir de um orçamento do site ou do zero. O site público continua sem compra.
 * Quando a NF-e existir, o faturamento só concluirá com a nota autorizada (docs/02-fiscal-e-cobranca.md).
 */
export const salesRouter = Router();

export const orderNumber = (id: number) => `PV-${String(id).padStart(5, '0')}`;
const TZ = 'America/Sao_Paulo';
const STATUS_LABEL: Record<SalesOrderStatus, string> = { RASCUNHO: 'Rascunho', APROVADO: 'Aprovado', FATURADO: 'Faturado', CANCELADO: 'Cancelado' };

const decimal = (places: number, msg: string) => z.union([z.string(), z.number()]).transform((v, ctx) => {
    try {
        const d = new Dec(String(v).replace(',', '.'));
        if (!d.isFinite() || d.isNegative() || d.decimalPlaces() > places) throw new Error();
        return d;
    } catch {
        ctx.addIssue({ code: 'custom', message: msg });
        return z.NEVER;
    }
});
const money = decimal(2, 'Valor inválido');

const orderBody = z.object({
    customerId: z.number().int(),
    locationId: z.number().int(),
    quoteId: z.number().int().nullable().optional(),
    installmentDays: z.array(z.number().int().min(0).max(3650)).min(1).max(24).default([0])
        .refine(a => a.every((d, i) => i === 0 || d > a[i - 1]), 'Prazos das parcelas em ordem crescente'),
    discount: money.default('0'), freight: money.default('0'),
    notes: z.string().trim().max(2000).default(''), internalNotes: z.string().trim().max(2000).default(''),
    items: z.array(z.object({
        productId: z.number().int(),
        quantity: decimal(3, 'Quantidade inválida'),
        unitPrice: money,
        discount: money.default('0'),
    })).min(1, 'Inclua ao menos um item').max(200),
});

const include = {
    customer: true,
    location: { select: { id: true, name: true } },
    createdBy: { select: { name: true } },
    items: { orderBy: { sortOrder: 'asc' as const } },
    installments: { orderBy: { number: 'asc' as const } },
    quote: { select: { id: true, name: true, company: true, createdAt: true } },
};
type Full = Prisma.SalesOrderGetPayload<{ include: typeof include }>;

const out = (o: Full) => ({
    id: o.id, number: orderNumber(o.id), status: o.status, statusLabel: STATUS_LABEL[o.status],
    customer: customerOut(o.customer), location: o.location, quote: o.quote, createdBy: o.createdBy?.name ?? null,
    installmentDays: o.installmentDays, discount: num(o.discount), freight: num(o.freight), itemsTotal: num(o.itemsTotal), total: num(o.total),
    notes: o.notes, internalNotes: o.internalNotes,
    createdAt: o.createdAt, approvedAt: o.approvedAt, invoicedAt: o.invoicedAt, canceledAt: o.canceledAt, cancelReason: o.cancelReason,
    items: o.items.map(i => ({ id: i.id, productId: i.productId, sku: i.sku, description: i.description, unitCode: i.unitCode, quantity: num(i.quantity), unitPrice: num(i.unitPrice), discount: num(i.discount), total: num(i.total), reserved: num(i.reserved) })),
    installments: o.installments.map(p => ({ number: p.number, dueDate: p.dueDate.toISOString().slice(0, 10), amount: num(p.amount) })),
});

const load = async (id: number) => {
    const o = await prisma.salesOrder.findUnique({ where: { id }, include });
    if (!o) throw notFound('Pedido');
    return out(o);
};

/** Trava o pedido para a operação (evita aprovar e faturar ao mesmo tempo, ou faturar duas vezes). */
const lockOrder = async (tx: Tx, id: number) => {
    const [row] = await tx.$queryRaw<{ status: SalesOrderStatus }[]>`SELECT status FROM sales_orders WHERE id = ${id} FOR UPDATE`;
    if (!row) throw notFound('Pedido');
    return tx.salesOrder.findUniqueOrThrow({ where: { id }, include: { items: { orderBy: { sortOrder: 'asc' } }, customer: true } });
};

/** Monta itens e totais a partir do corpo, com os dados do produto copiados no momento da venda. */
const build = async (b: z.infer<typeof orderBody>) => {
    const customer = await prisma.customer.findUnique({ where: { id: b.customerId } });
    if (!customer) throw notFound('Cliente');
    if (!customer.active) throw new AppError(400, 'Cliente inativo', 'CLIENTE_INATIVO');
    const location = await prisma.location.findUnique({ where: { id: b.locationId } });
    if (!location?.active) throw new AppError(400, 'Escolha um local de estoque ativo', 'LOCAL');
    const ids = [...new Set(b.items.map(i => i.productId))];
    if (ids.length !== b.items.length) throw new AppError(400, 'O mesmo produto aparece duas vezes. Some as quantidades numa linha só.', 'ITEM_REPETIDO');
    const products = new Map((await prisma.product.findMany({ where: { id: { in: ids } }, include: { unit: true } })).map(p => [p.id, p]));
    let itemsTotal = new Dec(0);
    const items = b.items.map((i, idx) => {
        const p = products.get(i.productId);
        if (!p) throw notFound('Produto');
        if (!p.active) throw new AppError(400, `${p.name} está inativo`, 'PRODUTO_INATIVO');
        if (!i.quantity.isPositive()) throw new AppError(400, `Quantidade de ${p.name} precisa ser maior que zero`, 'QTD');
        if (!p.unit.fractional && !i.quantity.isInteger()) throw new AppError(400, `${p.name}: a unidade ${p.unitCode} não aceita fração`, 'FRACAO');
        const gross = i.quantity.times(i.unitPrice).toDecimalPlaces(2);
        if (i.discount.greaterThan(gross)) throw new AppError(400, `Desconto de ${p.name} maior que o valor do item`, 'DESCONTO');
        const total = gross.minus(i.discount);
        itemsTotal = itemsTotal.plus(total);
        return { productId: p.id, sku: p.sku, description: p.name, unitCode: p.unitCode, quantity: i.quantity, unitPrice: i.unitPrice, discount: i.discount, total, sortOrder: idx };
    });
    if (b.discount.greaterThan(itemsTotal)) throw new AppError(400, 'Desconto do pedido maior que o total dos itens', 'DESCONTO');
    const total = itemsTotal.minus(b.discount).plus(b.freight);
    return { items, itemsTotal, total };
};

const checkQuote = async (quoteId: number | null | undefined, orderId?: number) => {
    if (!quoteId) return;
    const q = await prisma.quote.findUnique({ where: { id: quoteId }, include: { order: { select: { id: true } } } });
    if (!q) throw notFound('Orçamento');
    if (q.order && q.order.id !== orderId) throw conflict(`Esse orçamento já virou o pedido ${orderNumber(q.order.id)}`, 'ORCAMENTO_USADO');
};

// ---------------------------------------------------------------- Consulta

salesRouter.get('/orders', requirePermission('sales.view'), async (req, res) => {
    const q = parse(z.object({
        status: z.nativeEnum(SalesOrderStatus).optional(), customerId: z.coerce.number().int().optional(),
        search: z.string().trim().max(80).optional(),
        page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(50),
    }), req.query);
    const n = q.search?.match(/^(?:pv-?)?0*(\d{1,9})$/i)?.[1];
    const where: Prisma.SalesOrderWhereInput = {
        status: q.status, customerId: q.customerId,
        ...(q.search ? { OR: [...(n ? [{ id: Number(n) }] : []), { customer: { name: { contains: q.search, mode: 'insensitive' } } }, { customer: { tradeName: { contains: q.search, mode: 'insensitive' } } }, { items: { some: { description: { contains: q.search, mode: 'insensitive' } } } }] } : {}),
    };
    const [total, rows, sums] = await Promise.all([
        prisma.salesOrder.count({ where }),
        prisma.salesOrder.findMany({ where, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { customer: { select: { id: true, name: true, tradeName: true, city: true, state: true } }, _count: { select: { items: true } } } }),
        prisma.salesOrder.groupBy({ by: ['status'], _count: true, _sum: { total: true } }),
    ]);
    res.json({
        total, page: q.page, pageSize: q.pageSize,
        summary: Object.fromEntries(sums.map(s => [s.status, { count: s._count, total: num(s._sum.total) }])),
        items: rows.map(o => ({ id: o.id, number: orderNumber(o.id), status: o.status, statusLabel: STATUS_LABEL[o.status], customer: o.customer, itemCount: o._count.items, total: num(o.total), createdAt: o.createdAt, invoicedAt: o.invoicedAt, quoteId: o.quoteId })),
    });
});

salesRouter.get('/orders/:id', requirePermission('sales.view'), async (req, res) => {
    const o = await load(parse(z.coerce.number().int(), req.params.id));
    // disponibilidade atual de cada item no local do pedido (para avisar antes de aprovar/faturar)
    const bal = await prisma.stockBalance.findMany({ where: { locationId: o.location.id, productId: { in: o.items.map(i => i.productId) } } });
    const free = new Map(bal.map(b => [b.productId, num(new Dec(b.quantity).minus(b.reserved))]));
    res.json({ ...o, items: o.items.map(i => ({ ...i, available: free.get(i.productId) ?? 0 })) });
});

/** Rascunho de pedido a partir de um orçamento do site: produtos, quantidades e preço de tabela. */
salesRouter.get('/from-quote/:quoteId', requirePermission('sales.manage'), async (req, res) => {
    const quoteId = parse(z.coerce.number().int(), req.params.quoteId);
    const q = await prisma.quote.findUnique({ where: { id: quoteId }, include: { order: { select: { id: true } } } });
    if (!q) throw notFound('Orçamento');
    if (q.order) throw conflict(`Esse orçamento já virou o pedido ${orderNumber(q.order.id)}`, 'ORCAMENTO_USADO');
    const lines = z.array(z.object({ id: z.coerce.number(), name: z.string(), qty: z.coerce.number() })).catch([]).parse(q.items);
    const products = new Map((await prisma.product.findMany({ where: { id: { in: lines.map(l => l.id) } } })).map(p => [p.id, p]));
    const items = [], missing = [];
    for (const l of lines) {
        const p = products.get(l.id);
        if (p?.active) items.push({ productId: p.id, sku: p.sku, description: p.name, unitCode: p.unitCode, quantity: l.qty, unitPrice: num(p.price) });
        else missing.push(l.name);
    }
    // sugestão de cliente pelo nome da empresa ou da pessoa
    const term = (q.company || q.name).trim();
    const suggestions = term.length >= 3 ? await prisma.customer.findMany({ where: { active: true, OR: [{ name: { contains: term, mode: 'insensitive' } }, { tradeName: { contains: term, mode: 'insensitive' } }] }, take: 5 }) : [];
    res.json({ quote: { id: q.id, name: q.name, company: q.company, city: q.city, notes: q.notes, createdAt: q.createdAt }, items, missing, suggestions: suggestions.map(customerOut) });
});

// ---------------------------------------------------------------- Rascunho

salesRouter.post('/orders', requirePermission('sales.manage'), async (req, res) => {
    const b = parse(orderBody, req.body);
    await checkQuote(b.quoteId);
    const { items, itemsTotal, total } = await build(b);
    const id = await prisma.$transaction(async tx => {
        const o = await tx.salesOrder.create({
            data: {
                customerId: b.customerId, locationId: b.locationId, quoteId: b.quoteId ?? null, installmentDays: b.installmentDays,
                discount: b.discount, freight: b.freight, itemsTotal, total, notes: b.notes, internalNotes: b.internalNotes,
                createdById: req.user!.id, items: { create: items },
            },
        });
        if (b.quoteId) await tx.quote.update({ where: { id: b.quoteId }, data: { status: 'EM_ANDAMENTO' } });
        await audit(tx, req, 'CRIOU', 'SalesOrder', o.id, null, { customerId: o.customerId, total: o.total, items: items.length, quoteId: o.quoteId });
        return o.id;
    });
    res.status(201).json(await load(id));
});

salesRouter.put('/orders/:id', requirePermission('sales.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const b = parse(orderBody, req.body);
    await checkQuote(b.quoteId, id);
    const { items, itemsTotal, total } = await build(b);
    await prisma.$transaction(async tx => {
        const o = await lockOrder(tx, id);
        if (o.status !== 'RASCUNHO') throw conflict(o.status === 'APROVADO' ? 'Volte o pedido para rascunho para editar (a reserva é liberada)' : `Pedido ${STATUS_LABEL[o.status].toLowerCase()} não pode ser editado`, 'NAO_EDITAVEL');
        await tx.salesOrderItem.deleteMany({ where: { orderId: id } });
        await tx.salesOrder.update({
            where: { id },
            data: {
                customerId: b.customerId, locationId: b.locationId, quoteId: b.quoteId ?? null, installmentDays: b.installmentDays,
                discount: b.discount, freight: b.freight, itemsTotal, total, notes: b.notes, internalNotes: b.internalNotes, items: { create: items },
            },
        });
        await audit(tx, req, 'ALTEROU', 'SalesOrder', id, { total: o.total, items: o.items.length }, { total, items: items.length });
    });
    res.json(await load(id));
});

// ---------------------------------------------------------------- Aprovação (reserva)

const reserveAll = async (tx: Tx, o: Awaited<ReturnType<typeof lockOrder>>) => {
    const short: { sku: string; description: string; missing: number }[] = [];
    for (const it of o.items) {
        const missing = new Dec(it.quantity).minus(it.reserved);
        if (!missing.isPositive()) continue;
        const got = await reserveUpTo(tx, it.productId, o.locationId, missing);
        if (got.isPositive()) await tx.salesOrderItem.update({ where: { id: it.id }, data: { reserved: { increment: got } } });
        if (got.lessThan(missing)) short.push({ sku: it.sku, description: it.description, missing: num(missing.minus(got))! });
    }
    return short;
};

const releaseAll = async (tx: Tx, o: Awaited<ReturnType<typeof lockOrder>>) => {
    for (const it of o.items) {
        if (!new Dec(it.reserved).isPositive()) continue;
        await releaseReserve(tx, it.productId, o.locationId, new Dec(it.reserved));
        await tx.salesOrderItem.update({ where: { id: it.id }, data: { reserved: 0 } });
    }
};

/** Aprova e reserva o estoque. Chamado de novo num pedido aprovado, tenta completar a reserva. */
salesRouter.post('/orders/:id/approve', requirePermission('sales.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const short = await prisma.$transaction(async tx => {
        const o = await lockOrder(tx, id);
        if (o.status !== 'RASCUNHO' && o.status !== 'APROVADO') throw conflict(`Pedido ${STATUS_LABEL[o.status].toLowerCase()}`, 'STATUS');
        if (!o.customer.active) throw new AppError(400, 'Cliente inativo', 'CLIENTE_INATIVO');
        const s = await reserveAll(tx, o);
        if (o.status === 'RASCUNHO') {
            await tx.salesOrder.update({ where: { id }, data: { status: 'APROVADO', approvedAt: new Date() } });
            await audit(tx, req, 'APROVOU_PEDIDO', 'SalesOrder', id, null, { short: s });
        }
        return s;
    }, { timeout: 15000 });
    res.json({ order: await load(id), short });
});

salesRouter.post('/orders/:id/reopen', requirePermission('sales.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    await prisma.$transaction(async tx => {
        const o = await lockOrder(tx, id);
        if (o.status !== 'APROVADO') throw conflict('Só pedidos aprovados voltam para rascunho', 'STATUS');
        await releaseAll(tx, o);
        await tx.salesOrder.update({ where: { id }, data: { status: 'RASCUNHO', approvedAt: null } });
        await audit(tx, req, 'REABRIU_PEDIDO', 'SalesOrder', id, { status: 'APROVADO' }, { status: 'RASCUNHO' });
    });
    res.json(await load(id));
});

// ---------------------------------------------------------------- Faturamento

/** Data local (Brasil) + n dias, como data sem hora. */
const dueDate = (base: Date, days: number) => {
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(base);
    const d = new Date(`${local}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d;
};

/** Divide o total em parcelas iguais; a diferença de centavos vai para a última. */
export const splitInstallments = (total: Prisma.Decimal, days: number[], base: Date) => {
    const n = days.length;
    const each = total.dividedBy(n).toDecimalPlaces(2, Dec.ROUND_DOWN);
    return days.map((d, i) => ({ number: i + 1, dueDate: dueDate(base, d), amount: i === n - 1 ? total.minus(each.times(n - 1)) : each }))
        .filter(p => p.amount.isPositive());
};

/**
 * Fatura: baixa o estoque de todos os itens e gera as parcelas, tudo numa transação.
 * Se faltar saldo em qualquer item, nada acontece. Repetir o pedido de faturamento não baixa de novo.
 */
salesRouter.post('/orders/:id/invoice', requirePermission('sales.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const replay = await prisma.$transaction(async tx => {
        const o = await lockOrder(tx, id);
        if (o.status === 'FATURADO') return true; // clique duplo ou reenvio: já está feito
        if (o.status === 'CANCELADO') throw conflict('Pedido cancelado', 'STATUS');
        if (!o.customer.active) throw new AppError(400, 'Cliente inativo', 'CLIENTE_INATIVO');
        if (!o.customer.document) throw new AppError(400, 'Cadastre o CNPJ ou CPF do cliente antes de faturar', 'CLIENTE_SEM_DOCUMENTO');
        const ref = orderNumber(id);
        const who = o.customer.tradeName || o.customer.name;
        for (const it of o.items) {
            const product = await tx.product.findUniqueOrThrow({ where: { id: it.productId } });
            if (new Dec(it.reserved).isPositive()) {
                await releaseReserve(tx, it.productId, o.locationId, new Dec(it.reserved));
                await tx.salesOrderItem.update({ where: { id: it.id }, data: { reserved: 0 } });
            }
            await applyMovement(tx, {
                productId: it.productId, locationId: o.locationId, type: 'SAIDA', quantity: new Dec(it.quantity).negated(),
                reason: `Venda ${ref} · ${who}`, documentRef: ref, unitCost: new Dec(product.cost).isZero() ? null : product.cost, userId: req.user!.id,
                idempotencyKey: `venda:${id}:${it.id}`,
            });
        }
        const now = new Date();
        const parts = splitInstallments(new Dec(o.total), o.installmentDays, now);
        if (parts.length) await tx.salesOrderInstallment.createMany({ data: parts.map(p => ({ orderId: id, ...p })) });
        await tx.salesOrder.update({ where: { id }, data: { status: 'FATURADO', invoicedAt: now, approvedAt: o.approvedAt ?? now } });
        await audit(tx, req, 'FATUROU_PEDIDO', 'SalesOrder', id, { status: o.status }, { status: 'FATURADO', total: o.total, installments: parts.length });
        return false;
    }, { timeout: 20000 });
    res.status(replay ? 200 : 201).json({ replayed: replay, order: await load(id) });
});

// ---------------------------------------------------------------- Cancelamento

/** Cancela. Rascunho/aprovado: libera a reserva. Faturado: estorna as saídas (o estoque volta) e mantém o histórico. */
salesRouter.post('/orders/:id/cancel', requirePermission('sales.manage'), async (req: Request, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Informe o motivo').max(500) }), req.body);
    await prisma.$transaction(async tx => {
        const o = await lockOrder(tx, id);
        if (o.status === 'CANCELADO') throw conflict('Pedido já cancelado', 'STATUS');
        if (o.status === 'FATURADO') {
            const moves = await tx.stockMovement.findMany({ where: { idempotencyKey: { in: o.items.map(i => `venda:${id}:${i.id}`) } }, include: { reversedBy: true } });
            for (const m of moves) if (!m.reversedBy) await reverse(tx, m.id, `cancelamento do pedido ${orderNumber(id)}: ${reason}`, req.user!.id);
        } else {
            await releaseAll(tx, o);
        }
        await tx.salesOrder.update({ where: { id }, data: { status: 'CANCELADO', canceledAt: new Date(), cancelReason: reason } });
        await audit(tx, req, 'CANCELOU_PEDIDO', 'SalesOrder', id, { status: o.status }, { status: 'CANCELADO', reason });
    }, { timeout: 20000 });
    res.json(await load(id));
});
