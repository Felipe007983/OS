import { Router } from 'express';
import { z } from 'zod';
import { Prisma, type Customer } from '@prisma/client';
import { num, prisma } from '../db.js';
import { notFound, parse } from '../http/errors.js';
import { requirePermission } from '../auth/session.js';
import { audit } from '../audit.js';
import { validCnpj } from './suppliers.js';

/** Clientes: base para pedidos de venda e, no futuro, para a NF-e e os boletos. */
export const customersRouter = Router();

/** CPF com dígitos verificadores válidos. */
export const validCpf = (raw: string) => {
    const c = raw.replace(/\D/g, '');
    if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
    const dv = (len: number) => {
        const sum = [...c.slice(0, len)].reduce((a, d, i) => a + Number(d) * (len + 1 - i), 0);
        const r = (sum * 10) % 11;
        return r === 10 ? 0 : r;
    };
    return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
};

const text = (max: number) => z.string().trim().max(max).default('');
const body = z.object({
    type: z.enum(['PJ', 'PF']).default('PJ'),
    document: z.string().trim().transform(v => v.replace(/\D/g, '')).default(''),
    name: z.string().trim().min(2, 'Informe a razão social ou o nome').max(160),
    tradeName: text(120),
    ieIndicator: z.enum(['CONTRIBUINTE', 'ISENTO', 'NAO_CONTRIBUINTE']).default('CONTRIBUINTE'),
    ie: z.string().trim().max(20).transform(v => v.toUpperCase()).default(''),
    email: z.string().trim().max(160).refine(v => v === '' || z.string().email().safeParse(v).success, 'E-mail inválido').default(''),
    phone: text(30), contactName: text(100),
    zip: z.string().trim().transform(v => v.replace(/\D/g, '')).refine(v => v === '' || v.length === 8, 'CEP com 8 dígitos').default(''),
    street: text(160), number: text(20), complement: text(80), district: text(80), city: text(80),
    state: z.string().trim().toUpperCase().refine(v => v === '' || /^[A-Z]{2}$/.test(v), 'UF com 2 letras').default(''),
    cityCode: z.string().trim().refine(v => v === '' || /^\d{7}$/.test(v), 'Código IBGE com 7 dígitos').default(''),
    notes: text(2000), active: z.boolean().default(true),
}).superRefine((b, ctx) => {
    if (b.document) {
        const ok = b.type === 'PJ' ? validCnpj(b.document) : validCpf(b.document);
        if (!ok) ctx.addIssue({ code: 'custom', path: ['document'], message: b.type === 'PJ' ? 'CNPJ inválido' : 'CPF inválido' });
    }
    if (b.ieIndicator === 'CONTRIBUINTE' && b.type === 'PJ' && b.ie === '') ctx.addIssue({ code: 'custom', path: ['ie'], message: 'Informe a inscrição estadual ou marque como isento / não contribuinte' });
    if (b.ieIndicator !== 'CONTRIBUINTE' && b.ie !== '' && b.ie !== 'ISENTO') ctx.addIssue({ code: 'custom', path: ['ie'], message: 'Inscrição estadual só para contribuinte' });
});

export const customerOut = (c: Customer) => ({
    id: c.id, type: c.type, document: c.document, name: c.name, tradeName: c.tradeName, ieIndicator: c.ieIndicator, ie: c.ie,
    email: c.email, phone: c.phone, contactName: c.contactName, zip: c.zip, street: c.street, number: c.number, complement: c.complement,
    district: c.district, city: c.city, state: c.state, cityCode: c.cityCode, notes: c.notes, active: c.active, createdAt: c.createdAt,
});

const data = (b: z.infer<typeof body>) => ({ ...b, document: b.document || null, ie: b.ieIndicator === 'CONTRIBUINTE' ? b.ie : '' });

customersRouter.get('/', requirePermission('sales.view'), async (req, res) => {
    const q = parse(z.object({ search: z.string().trim().max(80).optional(), active: z.enum(['true', 'false', 'all']).default('true') }), req.query);
    const digits = q.search?.replace(/\D/g, '');
    const rows = await prisma.customer.findMany({
        where: {
            active: q.active === 'all' ? undefined : q.active === 'true',
            ...(q.search ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { tradeName: { contains: q.search, mode: 'insensitive' } }, { city: { contains: q.search, mode: 'insensitive' } }, ...(digits && digits.length >= 3 ? [{ document: { contains: digits } }] : [])] } : {}),
        },
        orderBy: [{ active: 'desc' }, { name: 'asc' }], take: 500,
    });
    const stats = rows.length ? await prisma.salesOrder.groupBy({ by: ['customerId'], where: { customerId: { in: rows.map(r => r.id) }, status: 'FATURADO' }, _sum: { total: true }, _max: { invoicedAt: true }, _count: true }) : [];
    const byId = new Map(stats.map(s => [s.customerId, s]));
    res.json(rows.map(c => ({ ...customerOut(c), orders: byId.get(c.id)?._count ?? 0, purchased: num(byId.get(c.id)?._sum.total ?? 0), lastPurchaseAt: byId.get(c.id)?._max.invoicedAt ?? null })));
});

customersRouter.get('/:id', requirePermission('sales.view'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const c = await prisma.customer.findUnique({ where: { id } });
    if (!c) throw notFound('Cliente');
    const orders = await prisma.salesOrder.findMany({ where: { customerId: id }, orderBy: { id: 'desc' }, take: 100, select: { id: true, status: true, total: true, createdAt: true, invoicedAt: true } });
    res.json({ ...customerOut(c), orders: orders.map(o => ({ ...o, total: num(o.total) })) });
});

customersRouter.post('/', requirePermission('sales.manage'), async (req, res) => {
    const b = parse(body, req.body);
    const c = await prisma.$transaction(async tx => {
        const created = await tx.customer.create({ data: data(b) });
        await audit(tx, req, 'CRIOU', 'Customer', created.id, null, created);
        return created;
    });
    res.status(201).json(customerOut(c));
});

customersRouter.put('/:id', requirePermission('sales.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const b = parse(body, req.body);
    const before = await prisma.customer.findUnique({ where: { id } });
    if (!before) throw notFound('Cliente');
    const c = await prisma.$transaction(async tx => {
        const updated = await tx.customer.update({ where: { id }, data: data(b) as Prisma.CustomerUpdateInput });
        await audit(tx, req, 'ALTEROU', 'Customer', id, before, updated);
        return updated;
    });
    res.json(customerOut(c));
});
