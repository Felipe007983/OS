import { Router } from 'express';
import { z } from 'zod';
import fs from 'node:fs';
import crypto from 'node:crypto';
import multer from 'multer';
import { Prisma, QuoteStatus } from '@prisma/client';
import { num, prisma } from '../db.js';
import { config } from '../config.js';
import { AppError, notFound, parse } from '../http/errors.js';
import { publicWriteLimiter } from '../http/security.js';
import { requirePermission } from '../auth/session.js';
import { audit } from '../audit.js';
import { stockTotals } from './products.js';

/** Configurações padrão do site (mesmas chaves do frontend: src/config/site.ts). */
export const DEFAULT_SITE_SETTINGS = {
    companyName: 'Alliança Safety', phoneDisplay: '', whatsapp: '', contactName: '', city: '', instagram: '',
    heroLabel: '', heroTitle: '', heroHighlight: '', heroSubtitle: '', heroProductId: 0, featuredIds: [] as number[], showStock: false,
};
const settingsSchema = z.object({
    companyName: z.string().trim().min(2).max(80),
    phoneDisplay: z.string().trim().max(30),
    whatsapp: z.string().trim().transform(v => v.replace(/\D/g, '')).pipe(z.string().regex(/^\d{12,13}$/, 'WhatsApp: use 55 + DDD + número')),
    contactName: z.string().trim().max(60),
    city: z.string().trim().max(80),
    instagram: z.string().trim().max(200).refine(v => !v || /^https:\/\/(www\.)?instagram\.com\//.test(v), 'Use o endereço completo do Instagram (https://instagram.com/...)'),
    heroLabel: z.string().trim().max(80),
    heroTitle: z.string().trim().max(140),
    heroHighlight: z.string().trim().max(60),
    heroSubtitle: z.string().trim().max(400),
    heroProductId: z.number().int().min(0),
    featuredIds: z.array(z.number().int()).max(8),
    showStock: z.boolean(),
});
export type SiteSettings = z.infer<typeof settingsSchema>;

export const getSettings = async (): Promise<SiteSettings> => {
    const row = await prisma.siteSetting.findUnique({ where: { key: 'site' } });
    return { ...DEFAULT_SITE_SETTINGS, ...(row?.value as object ?? {}) } as SiteSettings;
};

// ===================== Público (sem login) =====================

export const publicRouter = Router();

/** Tudo que o site precisa, no formato que o frontend já usa. Só produtos ativos e visíveis. */
publicRouter.get('/catalog', async (_req, res) => {
    const [settings, categories, products] = await Promise.all([
        getSettings(),
        prisma.category.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }] }),
        prisma.product.findMany({ where: { active: true, siteVisible: true }, include: { category: true }, orderBy: { id: 'asc' } }),
    ]);
    const totals = settings.showStock ? await stockTotals(products.map(p => p.id)) : null;
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json({
        settings,
        categories: categories.map(c => ({ key: c.key, label: c.label, short: c.short, description: c.description })),
        products: products.map(p => {
            const art = (p.art ?? {}) as { art?: string; color?: string; artOpts?: object; artParts?: string[]; partNotes?: Record<string, string> };
            const photos = (p.photos ?? []) as string[];
            const t = totals?.get(p.id);
            return {
                id: p.id, name: p.name, category: p.category?.key ?? '', description: p.description,
                price: num(p.price), previousPrice: num(p.previousPrice) ?? undefined,
                image: art.art ? '' : photos[0] ?? '', photos, specs: p.specs, badge: p.badge ?? undefined, ca: p.ca ?? undefined, code: p.refCode ?? undefined,
                art: art.art, color: art.color, artOpts: art.artOpts, artParts: art.artParts, partNotes: art.partNotes,
                rating: 5, isVisible: true,
                ...(t ? { stock: num(t.quantity.minus(t.reserved)) } : {}),
            };
        }),
    });
});

const quoteBody = z.object({
    nome: z.string().trim().max(100).default(''),
    empresa: z.string().trim().max(120).default(''),
    cidade: z.string().trim().max(80).default(''),
    obs: z.string().trim().max(1000).default(''),
    items: z.array(z.object({ id: z.coerce.number().int(), name: z.string().trim().min(1).max(160), qty: z.coerce.number().int().min(1).max(1_000_000) })).min(1, 'Orçamento vazio').max(100),
});

/** Registro do pedido de orçamento enviado pelo site (o atendimento continua no WhatsApp). */
publicRouter.post('/quotes', publicWriteLimiter, async (req, res) => {
    const b = parse(quoteBody, req.body);
    await prisma.quote.create({ data: { name: b.nome, company: b.empresa, city: b.cidade, notes: b.obs, items: b.items, ip: req.ip ?? null } });
    res.status(201).json({ ok: true });
});

// ===================== Gestão do site =====================

export const siteAdminRouter = Router();

siteAdminRouter.get('/settings', requirePermission('site.manage'), async (_req, res) => {
    res.json(await getSettings());
});

siteAdminRouter.put('/settings', requirePermission('site.manage'), async (req, res) => {
    const b = parse(settingsSchema, req.body);
    const before = await getSettings();
    await prisma.$transaction(async tx => {
        await tx.siteSetting.upsert({ where: { key: 'site' }, create: { key: 'site', value: b }, update: { value: b } });
        await audit(tx, req, 'ALTEROU', 'SiteSettings', 'site', before, b);
    });
    res.json(b);
});

siteAdminRouter.get('/quotes', requirePermission('quotes.view'), async (req, res) => {
    const q = parse(z.object({ status: z.nativeEnum(QuoteStatus).optional() }), req.query);
    const quotes = await prisma.quote.findMany({ where: q.status ? { status: q.status } : { status: { not: 'ARQUIVADO' } }, orderBy: { id: 'desc' }, take: 500, include: { order: { select: { id: true, status: true } } } });
    res.json(quotes.map(({ ip: _ip, order, ...rest }) => ({ ...rest, order })));
});

siteAdminRouter.patch('/quotes/:id', requirePermission('quotes.manage'), async (req, res) => {
    const id = parse(z.coerce.number().int(), req.params.id);
    const { status } = parse(z.object({ status: z.nativeEnum(QuoteStatus) }), req.body);
    const before = await prisma.quote.findUnique({ where: { id } });
    if (!before) throw notFound('Orçamento');
    const q = await prisma.$transaction(async tx => {
        const updated = await tx.quote.update({ where: { id }, data: { status } });
        await audit(tx, req, 'ALTEROU_STATUS', 'Quote', id, { status: before.status }, { status });
        return updated;
    });
    const { ip: _ip, ...rest } = q;
    res.json(rest);
});

// ---------- Fotos

fs.mkdirSync(config.uploadDir, { recursive: true });
const MIME: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const upload = multer({
    storage: multer.diskStorage({
        destination: config.uploadDir,
        filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${MIME[file.mimetype]}`),
    }),
    limits: { fileSize: 8 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => cb(null, file.mimetype in MIME),
});

/** Confere a assinatura real do arquivo (não confia só no tipo enviado pelo navegador). */
const looksLikeImage = (path: string) => {
    const h = Buffer.alloc(12);
    const fd = fs.openSync(path, 'r'); fs.readSync(fd, h, 0, 12, 0); fs.closeSync(fd);
    return (h[0] === 0xff && h[1] === 0xd8) || h.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) || (h.toString('ascii', 0, 4) === 'RIFF' && h.toString('ascii', 8, 12) === 'WEBP');
};

siteAdminRouter.post('/uploads', requirePermission('products.manage'), upload.single('file'), async (req, res) => {
    if (!req.file) throw new AppError(400, 'Envie uma imagem JPG, PNG ou WEBP de até 8 MB', 'ARQUIVO');
    if (!looksLikeImage(req.file.path)) {
        fs.rmSync(req.file.path, { force: true });
        throw new AppError(400, 'O arquivo não é uma imagem válida', 'ARQUIVO');
    }
    await audit(prisma, req, 'ENVIOU_FOTO', 'Upload', req.file.filename);
    res.status(201).json({ url: `/uploads/${req.file.filename}` });
});

// ---------- Auditoria

siteAdminRouter.get('/audit', requirePermission('audit.view'), async (req, res) => {
    const q = parse(z.object({
        entity: z.string().max(40).optional(), userId: z.string().uuid().optional(),
        page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(50),
    }), req.query);
    const where: Prisma.AuditLogWhereInput = { entity: q.entity, userId: q.userId };
    const [total, rows] = await Promise.all([
        prisma.auditLog.count({ where }),
        prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { user: { select: { name: true } } } }),
    ]);
    res.json({ total, page: q.page, pageSize: q.pageSize, items: rows.map(r => ({ id: r.id.toString(), user: r.user?.name ?? 'Sistema', action: r.action, entity: r.entity, entityId: r.entityId, before: r.before, after: r.after, ip: r.ip, createdAt: r.createdAt })) });
});

