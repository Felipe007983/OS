import { Router } from 'express';
import { z } from 'zod';
import { Dec, num, prisma } from '../db.js';
import { parse } from '../http/errors.js';
import { requirePermission } from '../auth/session.js';
import { stockTotals } from './products.js';
import { MOVEMENT_LABELS } from './stock/service.js';

export const dashboardRouter = Router();

/**
 * Alertas calculados a partir dos dados reais (sem valores simulados):
 * estoque baixo, sem estoque, excesso e divergências do último inventário de cada local.
 * "Matéria-prima insuficiente para produção" entra com o módulo de produção (fase 4).
 */
export const computeAlerts = async () => {
    const products = await prisma.product.findMany({ where: { active: true }, select: { id: true, sku: true, name: true, unitCode: true, minStock: true, maxStock: true, kind: true } });
    const totals = await stockTotals();
    // produtos que já tiveram estoque: zerar vira alerta mesmo sem mínimo configurado
    const stocked = new Set((await prisma.stockMovement.findMany({ distinct: ['productId'], select: { productId: true } })).map(m => m.productId));
    const alerts: { type: 'SEM_ESTOQUE' | 'BAIXO' | 'EXCESSO' | 'DIVERGENCIA' | 'MATERIAL_INSUFICIENTE'; severity: 'alta' | 'media' | 'baixa'; productId: number; sku: string; name: string; message: string; quantity: number | null; reference: number | null }[] = [];
    for (const p of products) {
        const q = totals.get(p.id)?.quantity ?? new Dec(0);
        const min = new Dec(p.minStock);
        const base = { productId: p.id, sku: p.sku, name: p.name, quantity: num(q) };
        if (q.isZero() && (min.greaterThan(0) || stocked.has(p.id))) alerts.push({ ...base, type: 'SEM_ESTOQUE', severity: 'alta', message: 'Sem estoque', reference: num(min) });
        else if (min.greaterThan(0) && q.lessThanOrEqualTo(min)) alerts.push({ ...base, type: 'BAIXO', severity: 'media', message: `Abaixo do mínimo (${min.toString()} ${p.unitCode})`, reference: num(min) });
        else if (p.maxStock && q.greaterThan(p.maxStock)) alerts.push({ ...base, type: 'EXCESSO', severity: 'baixa', message: `Acima do máximo (${new Dec(p.maxStock).toString()} ${p.unitCode})`, reference: num(p.maxStock) });
    }
    // divergências do último inventário fechado de cada local (últimos 30 dias)
    const since = new Date(Date.now() - 30 * 86400e3);
    const lastCounts = await prisma.inventoryCount.findMany({ where: { status: 'FECHADO', closedAt: { gte: since } }, orderBy: { closedAt: 'desc' }, distinct: ['locationId'], include: { location: true, items: { include: { product: true } } } });
    for (const c of lastCounts) {
        for (const i of c.items) {
            if (i.counted === null) continue;
            const diff = new Dec(i.counted).minus(i.expected);
            if (!diff.isZero()) alerts.push({ type: 'DIVERGENCIA', severity: 'media', productId: i.productId, sku: i.product.sku, name: i.product.name, quantity: num(i.counted), reference: num(i.expected), message: `Inventário #${c.id} (${c.location.name}): ${diff.isPositive() ? '+' : ''}${diff.toString()} em relação ao sistema` });
        }
    }
    // ordens planejadas com material reservado só em parte
    const shortOps = await prisma.productionOrder.findMany({ where: { status: 'PLANEJADA' }, include: { product: true, materials: { include: { material: true } } } });
    for (const op of shortOps) {
        for (const m of op.materials) {
            const missing = new Dec(m.required).minus(m.reserved);
            if (missing.isPositive()) alerts.push({ type: 'MATERIAL_INSUFICIENTE', severity: 'alta', productId: m.materialId, sku: m.material.sku, name: m.material.name, quantity: num(m.reserved), reference: num(m.required), message: `Faltam ${missing.toString()} ${m.material.unitCode} para a OP-${op.id} (${op.product.name})` });
        }
    }
    const order = { alta: 0, media: 1, baixa: 2 };
    return alerts.sort((a, b) => order[a.severity] - order[b.severity] || a.name.localeCompare(b.name));
};

dashboardRouter.get('/alerts', requirePermission('stock.view'), async (_req, res) => {
    res.json(await computeAlerts());
});

dashboardRouter.get('/summary', requirePermission('dashboard.view'), async (req, res) => {
    const { days } = parse(z.object({ days: z.coerce.number().int().min(7).max(365).default(30) }), req.query);
    const since = new Date(Date.now() - days * 86400e3);
    const [products, totals, alerts, recent, daily, top, quotesNew, openCounts] = await Promise.all([
        prisma.product.findMany({ where: { active: true }, select: { id: true, cost: true } }),
        stockTotals(),
        computeAlerts(),
        prisma.stockMovement.findMany({ orderBy: { id: 'desc' }, take: 8, include: { product: { select: { name: true, sku: true, unitCode: true } }, location: { select: { name: true } }, user: { select: { name: true } } } }),
        prisma.$queryRaw<{ day: Date; entradas: Dec; saidas: Dec }[]>`
            SELECT date_trunc('day', created_at) AS day,
                   COALESCE(SUM(quantity) FILTER (WHERE quantity > 0 AND type NOT IN ('TRANSFERENCIA_ENTRADA')), 0) AS entradas,
                   COALESCE(-SUM(quantity) FILTER (WHERE quantity < 0 AND type NOT IN ('TRANSFERENCIA_SAIDA')), 0) AS saidas
              FROM stock_movements WHERE created_at >= ${since} GROUP BY 1 ORDER BY 1`,
        prisma.$queryRaw<{ product_id: number; name: string; sku: string; moved: Dec }[]>`
            SELECT m.product_id, p.name, p.sku, SUM(abs(m.quantity)) AS moved
              FROM stock_movements m JOIN products p ON p.id = m.product_id
             WHERE m.created_at >= ${since} AND m.type NOT IN ('TRANSFERENCIA_SAIDA','TRANSFERENCIA_ENTRADA')
             GROUP BY 1, 2, 3 ORDER BY moved DESC LIMIT 5`,
        prisma.quote.count({ where: { status: 'NOVO' } }),
        prisma.inventoryCount.count({ where: { status: 'ABERTO' } }),
    ]);
    const [opCounts, opDone, producedDaily, topProduced, consumption] = await Promise.all([
        prisma.productionOrder.groupBy({ by: ['status'], _count: true }),
        prisma.productionOrder.count({ where: { status: 'CONCLUIDA', finishedAt: { gte: since } } }),
        prisma.$queryRaw<{ day: Date; qty: Dec }[]>`
            SELECT date_trunc('day', created_at) AS day, SUM(quantity) AS qty FROM stock_movements
             WHERE type = 'PRODUCAO_ACABADO' AND created_at >= ${since} GROUP BY 1 ORDER BY 1`,
        prisma.$queryRaw<{ product_id: number; name: string; qty: Dec }[]>`
            SELECT m.product_id, p.name, SUM(m.quantity) AS qty FROM stock_movements m JOIN products p ON p.id = m.product_id
             WHERE m.type = 'PRODUCAO_ACABADO' AND m.created_at >= ${since} GROUP BY 1, 2 ORDER BY qty DESC LIMIT 5`,
        prisma.$queryRaw<{ product_id: number; name: string; unit_code: string; qty: Dec; value: Dec }[]>`
            SELECT m.product_id, p.name, p.unit_code, -SUM(m.quantity) AS qty, -SUM(m.quantity * COALESCE(m.unit_cost, p.cost)) AS value
              FROM stock_movements m JOIN products p ON p.id = m.product_id
             WHERE m.type = 'CONSUMO_PRODUCAO' AND m.created_at >= ${since} GROUP BY 1, 2, 3 ORDER BY value DESC LIMIT 5`,
    ]);
    const opc = Object.fromEntries(opCounts.map(c => [c.status, c._count]));
    let value = new Dec(0), available = 0;
    for (const p of products) {
        const q = totals.get(p.id)?.quantity ?? new Dec(0);
        value = value.plus(q.times(p.cost));
        if (q.greaterThan(0)) available++;
    }
    // "sem estoque" = todo produto ativo com saldo zero (mesma regra da lista de produtos)
    res.json({
        products: { total: products.length, available, low: alerts.filter(a => a.type === 'BAIXO').length, out: products.length - available, excess: alerts.filter(a => a.type === 'EXCESSO').length },
        stockValue: num(value),
        alerts: alerts.slice(0, 10), alertCount: alerts.length,
        quotesNew, openCounts,
        production: {
            planned: opc.PLANEJADA ?? 0, inProgress: opc.EM_PRODUCAO ?? 0, completedInPeriod: opDone,
            daily: producedDaily.map(d => ({ day: d.day, qty: num(d.qty) })),
            topProduced: topProduced.map(t => ({ productId: t.product_id, name: t.name, qty: num(t.qty) })),
            consumption: consumption.map(c => ({ productId: c.product_id, name: c.name, unitCode: c.unit_code, qty: num(c.qty), value: num(c.value) })),
        },
        daily: daily.map(d => ({ day: d.day, in: num(d.entradas), out: num(d.saidas) })),
        topMoved: top.map(t => ({ productId: t.product_id, name: t.name, sku: t.sku, moved: num(t.moved) })),
        recent: recent.map(m => ({ id: m.id.toString(), type: m.type, typeLabel: MOVEMENT_LABELS[m.type], product: m.product, location: m.location.name, user: m.user?.name ?? 'Sistema', quantity: num(m.quantity), createdAt: m.createdAt })),
        periodDays: days,
    });
});
