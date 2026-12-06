import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { Dec, num, prisma, type Tx } from '../db.js';
import { AppError, notFound, parse } from '../http/errors.js';
import { requirePermission } from '../auth/session.js';
import { audit } from '../audit.js';

/**
 * Fornecedores: cadastro, contatos, produtos fornecidos (preço praticado e prazo)
 * e histórico de fornecimento, montado a partir das ENTRADAS de estoque ligadas ao fornecedor.
 * Pedidos de compra ficam para uma fase futura; nada de compra no site público.
 */
export const suppliersRouter = Router();

/** CNPJ com dígitos verificadores válidos (só números, 14 dígitos). */
export const validCnpj = (raw: string) => {
    const c = raw.replace(/\D/g, '');
    if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false;
    const calc = (len: number) => {
        const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
        const sum = w.reduce((a, wi, i) => a + Number(c[i]) * wi, 0);
        const r = sum % 11;
        return r < 2 ? 0 : 11 - r;
    };
    return calc(12) === Number(c[12]) && calc(13) === Number(c[13]);
};

const text = (max: number) => z.string().trim().max(max).default('');
const supplierBody = z.object({
    cnpj: z.string().trim().transform(v => v.replace(/\D/g, '')).refine(v => v === '' || validCnpj(v), 'CNPJ inválido').transform(v => v || null).nullable().optional(),
    legalName: z.string().trim().min(2, 'Informe a razão social').max(160),
    tradeName: text(120), email: z.string().trim().max(160).refine(v => v === '' || z.string().email().safeParse(v).success, 'E-mail inválido').default(''),
    phone: text(30), website: text(200),
    street: text(160), number: text(20), district: text(80), city: text(80),
    state: z.string().trim().toUpperCase().refine(v => v === '' || /^[A-Z]{2}$/.test(v), 'UF com 2 letras').default(''),
    zip: z.string().trim().transform(v => v.replace(/\D/g, '')).refine(v => v === '' || v.length === 8, 'CEP com 8 dígitos').default(''),
    paymentTerms: text(120), notes: text(2000), active: z.boolean().default(true),
    contacts: z.array(z.object({ name: z.string().trim().min(2, 'Nome do contato').max(100), role: text(60), email: text(160), phone: text(30) })).max(30).default([]),
});

const supplierOut = (s: Prisma.SupplierGetPayload<{ include: { contacts: true } }>) => ({
    id: s.id, cnpj: s.cnpj, legalName: s.legalName, tradeName: s.tradeName, email: s.email, phone: s.phone, website: s.website,
    street: s.street, number: s.number, district: s.district, city: s.city, state: s.state, zip: s.zip,
    paymentTerms: s.paymentTerms, notes: s.notes, active: s.active, createdAt: s.createdAt, updatedAt: s.updatedAt,
    contacts: s.contacts.map(c => ({ name: c.name, role: c.role, email: c.email, phone: c.phone })),
});

suppliersRouter.get('/', requirePermission('suppliers.view'), async (req, res) => {
    const q = parse(z.object({ search: z.string().trim().max(80).optional(), active: z.enum(['true', 'false', 'all']).default('true'), productId: z.coerce.number().int().optional() }), req.query);
    const digits = q.search?.replace(/\D/g, '');
    const rows = await prisma.supplier.findMany({
        where: {
            active: q.active === 'all' ? undefined : q.active === 'true',
            ...(q.productId ? { products: { some: { productId: q.productId } } } : {}),
            ...(q.search ? { OR: [{ legalName: { contains: q.search, mode: 'insensitive' } }, { tradeName: { contains: q.search, mode: 'insensitive' } }, { city: { contains: q.search, mode: 'insensitive' } }, ...(digits && digits.length >= 3 ? [{ cnpj: { contains: digits } }] : [])] } : {}),
        },
        include: { _count: { select: { products: true } } },
        orderBy: [{ active: 'desc' }, { tradeName: 'asc' }, { legalName: 'asc' }],
    });
    // última entrada e total comprado nos últimos 12 meses
    const since = new Date(Date.now() - 365 * 86400e3);
    const stats = await prisma.$queryRaw<{ supplier_id: number; last_at: Date; total: Prisma.Decimal }[]>`
        SELECT supplier_id, max(created_at) AS last_at, COALESCE(SUM(quantity * COALESCE(unit_cost, 0)) FILTER (WHERE created_at >= ${since}), 0) AS total
          FROM stock_movements WHERE supplier_id IS NOT NULL AND type = 'ENTRADA' GROUP BY supplier_id`;
    const byId = new Map(stats.map(s => [s.supplier_id, s]));
    res.json(rows.map(s => ({
        id: s.id, cnpj: s.cnpj, legalName: s.legalName, tradeName: s.tradeName, city: s.city, state: s.state, phone: s.phone, email: s.email, active: s.active,
        productCount: s._count.products, lastSupplyAt: byId.get(s.id)?.last_at ?? null, purchased12m: num(byId.get(s.id)?.total ?? 0),
    })));
});

suppliersRouter.get('/:id', requirePermission('suppliers.view'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const s = await prisma.supplier.findUnique({ where: { id }, include: { contacts: { orderBy: { id: 'asc' } }, products: { include: { product: { select: { id: true, sku: true, name: true, unitCode: true, cost: true } } }, orderBy: { product: { name: 'asc' } } } } });
    if (!s) throw notFound('Fornecedor');
    const history = await prisma.stockMovement.findMany({
        where: { supplierId: id, type: 'ENTRADA' }, orderBy: { id: 'desc' }, take: 200,
        include: { product: { select: { id: true, sku: true, name: true, unitCode: true } }, location: { select: { name: true } }, user: { select: { name: true } }, reversedBy: { select: { id: true } } },
    });
    res.json({
        ...supplierOut(s),
        products: s.products.map(p => ({
            product: { ...p.product, cost: num(p.product.cost) }, supplierSku: p.supplierSku, lastPrice: num(p.lastPrice), lastPurchaseAt: p.lastPurchaseAt,
            leadTimeDays: p.leadTimeDays, minOrderQty: num(p.minOrderQty), preferred: p.preferred, notes: p.notes,
        })),
        history: history.map(m => ({
            id: m.id.toString(), product: m.product, location: m.location.name, user: m.user?.name ?? 'Sistema', quantity: num(m.quantity), unitCost: num(m.unitCost),
            total: m.unitCost ? num(new Dec(m.quantity).times(m.unitCost)) : null, documentRef: m.documentRef, reversed: !!m.reversedBy, createdAt: m.createdAt,
        })),
    });
});

suppliersRouter.post('/', requirePermission('suppliers.manage'), async (req, res) => {
    const { contacts, ...b } = parse(supplierBody, req.body);
    const s = await prisma.$transaction(async tx => {
        const created = await tx.supplier.create({ data: { ...b, cnpj: b.cnpj ?? null, contacts: { create: contacts } }, include: { contacts: true } });
        await audit(tx, req, 'CRIOU', 'Supplier', created.id, null, created);
        return created;
    });
    res.status(201).json(supplierOut(s));
});

suppliersRouter.put('/:id', requirePermission('suppliers.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const { contacts, ...b } = parse(supplierBody, req.body);
    const before = await prisma.supplier.findUnique({ where: { id }, include: { contacts: true } });
    if (!before) throw notFound('Fornecedor');
    const s = await prisma.$transaction(async tx => {
        await tx.supplierContact.deleteMany({ where: { supplierId: id } });
        const updated = await tx.supplier.update({ where: { id }, data: { ...b, cnpj: b.cnpj ?? null, contacts: { create: contacts } }, include: { contacts: true } });
        await audit(tx, req, 'ALTEROU', 'Supplier', id, before, updated);
        return updated;
    });
    res.json(supplierOut(s));
});

// ---------- Produtos fornecidos

const linkBody = z.object({
    productId: z.number().int(), supplierSku: text(60),
    lastPrice: z.union([z.coerce.number().min(0), z.null()]).optional(),
    leadTimeDays: z.union([z.coerce.number().int().min(0).max(365), z.null()]).optional(),
    minOrderQty: z.union([z.coerce.number().positive(), z.null()]).optional(),
    preferred: z.boolean().default(false), notes: text(500),
});

suppliersRouter.put('/:id/products', requirePermission('suppliers.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const b = parse(linkBody, req.body);
    if (!(await prisma.supplier.findUnique({ where: { id } }))) throw notFound('Fornecedor');
    if (!(await prisma.product.findUnique({ where: { id: b.productId } }))) throw notFound('Produto');
    await prisma.$transaction(async tx => {
        const data = { supplierSku: b.supplierSku, lastPrice: b.lastPrice ?? null, leadTimeDays: b.leadTimeDays ?? null, minOrderQty: b.minOrderQty ?? null, preferred: b.preferred, notes: b.notes };
        await tx.supplierProduct.upsert({ where: { supplierId_productId: { supplierId: id, productId: b.productId } }, create: { supplierId: id, productId: b.productId, ...data }, update: data });
        // só um fornecedor preferencial por produto
        if (b.preferred) await tx.supplierProduct.updateMany({ where: { productId: b.productId, NOT: { supplierId: id } }, data: { preferred: false } });
        await audit(tx, req, 'VINCULOU_PRODUTO', 'Supplier', id, null, b);
    });
    res.json({ ok: true });
});

suppliersRouter.delete('/:id/products/:productId', requirePermission('suppliers.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const productId = parse(z.coerce.number().int(), req.params.productId);
    await prisma.$transaction(async tx => {
        const r = await tx.supplierProduct.deleteMany({ where: { supplierId: id, productId } });
        if (!r.count) throw new AppError(404, 'Vínculo não encontrado', 'NAO_ENCONTRADO');
        await audit(tx, req, 'DESVINCULOU_PRODUTO', 'Supplier', id, { productId }, null);
    });
    res.json({ ok: true });
});

/** Fornecedores de um produto (aba Estoque do cadastro do produto). */
suppliersRouter.get('/by-product/:productId', requirePermission('suppliers.view'), async (req, res) => {
    const productId = parse(z.coerce.number().int(), req.params.productId);
    const links = await prisma.supplierProduct.findMany({ where: { productId }, include: { supplier: { select: { id: true, legalName: true, tradeName: true, active: true, phone: true } } }, orderBy: [{ preferred: 'desc' }, { lastPurchaseAt: 'desc' }] });
    res.json(links.map(l => ({ supplier: l.supplier, supplierSku: l.supplierSku, lastPrice: num(l.lastPrice), lastPurchaseAt: l.lastPurchaseAt, leadTimeDays: l.leadTimeDays, preferred: l.preferred })));
});

/**
 * Chamado na ENTRADA de estoque com fornecedor: registra o vínculo produto↔fornecedor
 * e atualiza o último preço praticado (mesma transação da movimentação).
 */
export const recordSupply = async (tx: Tx, supplierId: number, productId: number, unitCost: Prisma.Decimal | null | undefined) => {
    const s = await tx.supplier.findUnique({ where: { id: supplierId } });
    if (!s) throw notFound('Fornecedor');
    if (!s.active) throw new AppError(400, 'Fornecedor inativo', 'FORNECEDOR_INATIVO');
    const now = new Date();
    await tx.supplierProduct.upsert({
        where: { supplierId_productId: { supplierId, productId } },
        create: { supplierId, productId, lastPurchaseAt: now, lastPrice: unitCost ?? null },
        update: { lastPurchaseAt: now, ...(unitCost ? { lastPrice: unitCost } : {}) },
    });
};
