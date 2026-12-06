import { Router, type Response } from 'express';
import { z } from 'zod';
import { MovementType, Prisma, ProductKind, ProductionStatus } from '@prisma/client';
import { Dec, num, prisma } from '../db.js';
import { AppError, parse } from '../http/errors.js';
import { requirePermission } from '../auth/session.js';
import { audit } from '../audit.js';
import { MOVEMENT_LABELS } from './stock/service.js';
import { stockTotals } from './products.js';

/**
 * Relatórios gerenciais. Todos devolvem { title, columns, rows, totals } em JSON
 * ou um CSV pronto para o Excel (format=csv): separador ";", vírgula decimal, UTF-8 com BOM.
 */
export const reportsRouter = Router();

type ColType = 'text' | 'number' | 'money' | 'date' | 'datetime';
interface Col { key: string; label: string; type: ColType }
type Row = Record<string, string | number | null>;

const MAX_ROWS = 20000;
const KIND: Record<string, string> = { ACABADO: 'Produto acabado', MATERIA_PRIMA: 'Matéria-prima', INSUMO: 'Insumo', REVENDA: 'Revenda' };
const OP_STATUS: Record<string, string> = { PLANEJADA: 'Aguardando início', EM_PRODUCAO: 'Em produção', CONCLUIDA: 'Concluída', CANCELADA: 'Cancelada' };

const period = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional(), format: z.enum(['json', 'csv']).default('json') }).transform(p => {
    const to = p.to ? new Date(p.to.getTime() + 86400e3) : new Date(Date.now() + 1000);
    const from = p.from ?? new Date(to.getTime() - 31 * 86400e3);
    if (from > to) throw new AppError(400, 'A data inicial é maior que a final', 'PERIODO');
    if (to.getTime() - from.getTime() > 3 * 366 * 86400e3) throw new AppError(400, 'Período máximo de 3 anos', 'PERIODO');
    return { from, to, format: p.format };
});

/** Evita que um texto vire fórmula ao abrir no Excel (=, +, -, @). */
const safe = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
const csvCell = (v: string | number | null, type: ColType) => {
    if (v === null || v === undefined) return '';
    let s: string;
    if (typeof v === 'number') s = type === 'money' ? v.toFixed(2).replace('.', ',') : String(v).replace('.', ',');
    else if (type === 'date' || type === 'datetime') s = new Date(v).toLocaleString('pt-BR', type === 'date' ? { dateStyle: 'short', timeZone: 'America/Sao_Paulo' } : { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
    else s = safe(v);
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const send = async (res: Response, req: Parameters<typeof audit>[1], name: string, title: string, format: 'json' | 'csv', columns: Col[], rows: Row[], totals?: Row) => {
    if (rows.length > MAX_ROWS) throw new AppError(400, `Mais de ${MAX_ROWS} linhas. Reduza o período ou use filtros.`, 'MUITAS_LINHAS');
    if (format === 'csv') {
        await audit(prisma, req, 'EXPORTOU_RELATORIO', 'Report', name, null, { rows: rows.length });
        const lines = [columns.map(c => csvCell(c.label, 'text')).join(';'), ...rows.map(r => columns.map(c => csvCell(r[c.key] ?? null, c.type)).join(';'))];
        if (totals) lines.push(columns.map(c => csvCell(totals[c.key] ?? null, c.type)).join(';'));
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`);
        res.send('﻿' + lines.join('\r\n'));
        return;
    }
    res.json({ title, columns, rows, totals: totals ?? null, count: rows.length });
};

// ---------------------------------------------------------------- Posição de estoque

reportsRouter.get('/stock', requirePermission('stock.view'), async (req, res) => {
    const q = parse(z.object({ categoryId: z.coerce.number().int().optional(), kind: z.nativeEnum(ProductKind).optional(), locationId: z.coerce.number().int().optional(), onlyWithStock: z.enum(['true', 'false']).default('false'), format: z.enum(['json', 'csv']).default('json') }), req.query);
    const products = await prisma.product.findMany({ where: { active: true, categoryId: q.categoryId, kind: q.kind }, include: { category: true }, orderBy: { name: 'asc' } });
    let totals = await stockTotals(products.map(p => p.id));
    if (q.locationId) {
        const b = await prisma.stockBalance.findMany({ where: { locationId: q.locationId, productId: { in: products.map(p => p.id) } } });
        totals = new Map(b.map(x => [x.productId, { quantity: new Dec(x.quantity), reserved: new Dec(x.reserved) }]));
    }
    let value = new Dec(0);
    const rows: Row[] = [];
    for (const p of products) {
        const t = totals.get(p.id) ?? { quantity: new Dec(0), reserved: new Dec(0) };
        if (q.onlyWithStock === 'true' && t.quantity.isZero()) continue;
        const v = t.quantity.times(p.cost);
        value = value.plus(v);
        const min = new Dec(p.minStock);
        rows.push({
            sku: p.sku, name: p.name, category: p.category?.label ?? '', kind: KIND[p.kind], unit: p.unitCode,
            quantity: num(t.quantity), reserved: num(t.reserved), available: num(t.quantity.minus(t.reserved)),
            minStock: num(min), cost: num(p.cost), value: num(v),
            status: t.quantity.isZero() ? 'Sem estoque' : min.greaterThan(0) && t.quantity.lessThanOrEqualTo(min) ? 'Baixo' : p.maxStock && t.quantity.greaterThan(p.maxStock) ? 'Excesso' : 'Normal',
        });
    }
    await send(res, req, 'posicao-estoque', 'Posição de estoque', q.format, [
        { key: 'sku', label: 'SKU', type: 'text' }, { key: 'name', label: 'Produto', type: 'text' }, { key: 'category', label: 'Categoria', type: 'text' }, { key: 'kind', label: 'Tipo', type: 'text' },
        { key: 'unit', label: 'Unid.', type: 'text' }, { key: 'quantity', label: 'Saldo', type: 'number' }, { key: 'reserved', label: 'Reservado', type: 'number' }, { key: 'available', label: 'Disponível', type: 'number' },
        { key: 'minStock', label: 'Mínimo', type: 'number' }, { key: 'cost', label: 'Custo unit.', type: 'money' }, { key: 'value', label: 'Valor em estoque', type: 'money' }, { key: 'status', label: 'Situação', type: 'text' },
    ], rows, { name: `${rows.length} produto(s)`, value: num(value) });
});

// ---------------------------------------------------------------- Movimentações

reportsRouter.get('/movements', requirePermission('stock.view'), async (req, res) => {
    const p = parse(period, req.query);
    const q = parse(z.object({ type: z.nativeEnum(MovementType).optional(), productId: z.coerce.number().int().optional(), locationId: z.coerce.number().int().optional(), supplierId: z.coerce.number().int().optional() }), req.query);
    const rows = await prisma.stockMovement.findMany({
        where: { createdAt: { gte: p.from, lt: p.to }, type: q.type, productId: q.productId, locationId: q.locationId, supplierId: q.supplierId },
        include: { product: { select: { sku: true, name: true, unitCode: true } }, location: { select: { name: true } }, user: { select: { name: true } }, supplier: { select: { legalName: true, tradeName: true } } },
        orderBy: { id: 'asc' }, take: MAX_ROWS + 1,
    });
    await send(res, req, 'movimentacoes', 'Movimentações de estoque', p.format, [
        { key: 'createdAt', label: 'Data', type: 'datetime' }, { key: 'id', label: 'Nº', type: 'text' }, { key: 'type', label: 'Tipo', type: 'text' }, { key: 'sku', label: 'SKU', type: 'text' },
        { key: 'product', label: 'Produto', type: 'text' }, { key: 'location', label: 'Local', type: 'text' }, { key: 'quantity', label: 'Quantidade', type: 'number' }, { key: 'unit', label: 'Unid.', type: 'text' },
        { key: 'before', label: 'Saldo antes', type: 'number' }, { key: 'after', label: 'Saldo depois', type: 'number' }, { key: 'unitCost', label: 'Custo unit.', type: 'money' },
        { key: 'supplier', label: 'Fornecedor', type: 'text' }, { key: 'document', label: 'Documento', type: 'text' }, { key: 'reason', label: 'Motivo', type: 'text' }, { key: 'user', label: 'Usuário', type: 'text' },
    ], rows.map(m => ({
        createdAt: m.createdAt.toISOString(), id: m.id.toString(), type: MOVEMENT_LABELS[m.type], sku: m.product.sku, product: m.product.name, location: m.location.name,
        quantity: num(m.quantity), unit: m.product.unitCode, before: num(m.balanceBefore), after: num(m.balanceAfter), unitCost: num(m.unitCost),
        supplier: m.supplier ? m.supplier.tradeName || m.supplier.legalName : '', document: m.documentRef ?? '', reason: m.reason, user: m.user?.name ?? 'Sistema',
    })));
});

// ---------------------------------------------------------------- Produção

reportsRouter.get('/production', requirePermission('production.view'), async (req, res) => {
    const p = parse(period, req.query);
    const q = parse(z.object({ status: z.nativeEnum(ProductionStatus).optional() }), req.query);
    const ops = await prisma.productionOrder.findMany({
        where: { status: q.status, OR: [{ createdAt: { gte: p.from, lt: p.to } }, { finishedAt: { gte: p.from, lt: p.to } }, { status: 'EM_PRODUCAO' }] },
        include: { product: { select: { sku: true, name: true, unitCode: true } }, materials: true }, orderBy: { id: 'asc' },
    });
    let planned = new Dec(0), approved = new Dec(0), rejected = new Dec(0), matTotal = new Dec(0), lossValue = new Dec(0);
    const rows = ops.map(o => {
        const mat = o.materials.reduce((a, m) => a.plus(new Dec(m.consumed).minus(m.returned).times(m.unitCost)), new Dec(0));
        const lost = o.materials.reduce((a, m) => a.plus(new Dec(m.lost).times(m.unitCost)), new Dec(0));
        const ap = new Dec(o.qtyApproved);
        const labor = ap.times(o.laborUnitCost);
        planned = planned.plus(o.quantityPlanned); approved = approved.plus(ap); rejected = rejected.plus(o.qtyRejected); matTotal = matTotal.plus(mat); lossValue = lossValue.plus(lost);
        const days = o.startedAt && o.finishedAt ? Math.round((o.finishedAt.getTime() - o.startedAt.getTime()) / 86400e3) : null;
        return {
            op: `OP-${o.id}`, os: o.externalOrderNumber ? String(o.externalOrderNumber).padStart(6, '0') : '', sku: o.product.sku, product: o.product.name, status: OP_STATUS[o.status],
            responsible: o.responsible ?? '', createdAt: o.createdAt.toISOString(), finishedAt: o.finishedAt?.toISOString() ?? null, days,
            planned: num(o.quantityPlanned), approved: num(ap), rejected: num(o.qtyRejected),
            efficiency: new Dec(o.quantityPlanned).isPositive() ? Math.round(ap.dividedBy(o.quantityPlanned).times(1000).toNumber()) / 10 : null,
            materials: num(mat), losses: num(lost), estimatedUnit: num(o.estimatedUnitCost),
            realUnit: ap.isPositive() ? num(mat.plus(labor).dividedBy(ap).toDecimalPlaces(2)) : null,
        };
    });
    await send(res, req, 'producao', 'Produção', p.format, [
        { key: 'op', label: 'Ordem', type: 'text' }, { key: 'os', label: 'OS', type: 'text' }, { key: 'product', label: 'Produto', type: 'text' }, { key: 'status', label: 'Situação', type: 'text' },
        { key: 'responsible', label: 'Costureira', type: 'text' }, { key: 'createdAt', label: 'Criada em', type: 'date' }, { key: 'finishedAt', label: 'Concluída em', type: 'date' }, { key: 'days', label: 'Dias de produção', type: 'number' },
        { key: 'planned', label: 'Planejado', type: 'number' }, { key: 'approved', label: 'Aprovado', type: 'number' }, { key: 'rejected', label: 'Rejeitado', type: 'number' }, { key: 'efficiency', label: '% concluído', type: 'number' },
        { key: 'materials', label: 'Material consumido', type: 'money' }, { key: 'losses', label: 'Perdas de material', type: 'money' }, { key: 'estimatedUnit', label: 'Custo estimado/peça', type: 'money' }, { key: 'realUnit', label: 'Custo real/peça', type: 'money' },
    ], rows, { op: `${rows.length} ordem(ns)`, planned: num(planned), approved: num(approved), rejected: num(rejected), materials: num(matTotal), losses: num(lossValue) });
});

// ---------------------------------------------------------------- Consumo de matéria-prima

reportsRouter.get('/consumption', requirePermission('stock.view'), async (req, res) => {
    const p = parse(period, req.query);
    const rows = await prisma.$queryRaw<{ sku: string; name: string; unit_code: string; qty: Prisma.Decimal; value: Prisma.Decimal; orders: bigint }[]>`
        SELECT p.sku, p.name, p.unit_code, -SUM(m.quantity) AS qty, -SUM(m.quantity * COALESCE(m.unit_cost, p.cost)) AS value, COUNT(DISTINCT m.document_ref) AS orders
          FROM stock_movements m JOIN products p ON p.id = m.product_id
         WHERE m.type = 'CONSUMO_PRODUCAO' AND m.created_at >= ${p.from} AND m.created_at < ${p.to}
         GROUP BY p.sku, p.name, p.unit_code ORDER BY value DESC`;
    const total = rows.reduce((a, r) => a.plus(r.value), new Dec(0));
    await send(res, req, 'consumo-materia-prima', 'Consumo de matéria-prima', p.format, [
        { key: 'sku', label: 'SKU', type: 'text' }, { key: 'name', label: 'Material', type: 'text' }, { key: 'qty', label: 'Quantidade', type: 'number' }, { key: 'unit', label: 'Unid.', type: 'text' },
        { key: 'value', label: 'Valor', type: 'money' }, { key: 'orders', label: 'Ordens / documentos', type: 'number' },
    ], rows.map(r => ({ sku: r.sku, name: r.name, qty: num(r.qty), unit: r.unit_code, value: num(r.value), orders: Number(r.orders) })), { name: `${rows.length} material(is)`, value: num(total) });
});

// ---------------------------------------------------------------- Perdas

reportsRouter.get('/losses', requirePermission('stock.view'), async (req, res) => {
    const p = parse(period, req.query);
    const [stockLosses, prodLosses] = await Promise.all([
        prisma.stockMovement.findMany({ where: { type: 'PERDA', createdAt: { gte: p.from, lt: p.to } }, include: { product: true, user: { select: { name: true } }, location: { select: { name: true } } }, orderBy: { id: 'asc' } }),
        // perdas registradas na produção com material já baixado no envio (não geram movimentação)
        prisma.productionEvent.findMany({ where: { type: 'PERDA', createdAt: { gte: p.from, lt: p.to }, order: { consumptionMode: 'NO_ENVIO' } }, include: { order: true, user: { select: { name: true } } }, orderBy: { id: 'asc' } }),
    ]);
    const rows: Row[] = stockLosses.map(m => {
        const cost = m.unitCost ?? m.product.cost;
        return { date: m.createdAt.toISOString(), origin: m.documentRef?.startsWith('OP-') ? `Produção (${m.documentRef})` : 'Estoque', sku: m.product.sku, product: m.product.name, quantity: num(new Dec(m.quantity).abs()), unit: m.product.unitCode, value: num(new Dec(m.quantity).abs().times(cost)), reason: m.reason, user: m.user?.name ?? 'Sistema', location: m.location.name };
    });
    for (const e of prodLosses) rows.push({ date: e.createdAt.toISOString(), origin: `Produção (OP-${e.orderId}, material já enviado)`, sku: '', product: '', quantity: null, unit: '', value: null, reason: e.message, user: e.user?.name ?? 'Sistema', location: '' });
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const total = rows.reduce((a, r) => a + (typeof r.value === 'number' ? r.value : 0), 0);
    await send(res, req, 'perdas', 'Perdas e desperdícios', p.format, [
        { key: 'date', label: 'Data', type: 'datetime' }, { key: 'origin', label: 'Origem', type: 'text' }, { key: 'product', label: 'Produto', type: 'text' }, { key: 'quantity', label: 'Quantidade', type: 'number' },
        { key: 'unit', label: 'Unid.', type: 'text' }, { key: 'value', label: 'Valor', type: 'money' }, { key: 'reason', label: 'Motivo', type: 'text' }, { key: 'location', label: 'Local', type: 'text' }, { key: 'user', label: 'Usuário', type: 'text' },
    ], rows, { origin: `${rows.length} registro(s)`, value: Math.round(total * 100) / 100 });
});

// ---------------------------------------------------------------- Compras por fornecedor

reportsRouter.get('/suppliers', requirePermission('suppliers.view'), async (req, res) => {
    const p = parse(period, req.query);
    const rows = await prisma.$queryRaw<{ id: number; name: string; cnpj: string | null; entries: bigint; products: bigint; value: Prisma.Decimal; last_at: Date }[]>`
        SELECT s.id, COALESCE(NULLIF(s.trade_name, ''), s.legal_name) AS name, s.cnpj, COUNT(*) AS entries, COUNT(DISTINCT m.product_id) AS products,
               COALESCE(SUM(m.quantity * COALESCE(m.unit_cost, 0)), 0) AS value, MAX(m.created_at) AS last_at
          FROM stock_movements m JOIN suppliers s ON s.id = m.supplier_id
         WHERE m.type = 'ENTRADA' AND m.created_at >= ${p.from} AND m.created_at < ${p.to}
         GROUP BY s.id ORDER BY value DESC`;
    const total = rows.reduce((a, r) => a.plus(r.value), new Dec(0));
    await send(res, req, 'compras-fornecedores', 'Entradas por fornecedor', p.format, [
        { key: 'name', label: 'Fornecedor', type: 'text' }, { key: 'cnpj', label: 'CNPJ', type: 'text' }, { key: 'entries', label: 'Entradas', type: 'number' },
        { key: 'products', label: 'Produtos', type: 'number' }, { key: 'value', label: 'Valor', type: 'money' }, { key: 'lastAt', label: 'Última entrada', type: 'date' },
    ], rows.map(r => ({ name: r.name, cnpj: r.cnpj ? r.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : '', entries: Number(r.entries), products: Number(r.products), value: num(r.value), lastAt: r.last_at.toISOString() })), { name: `${rows.length} fornecedor(es)`, value: num(total) });
});
