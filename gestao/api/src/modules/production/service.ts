/**
 * Ordens de produção: estoque e produção como um só fluxo.
 *
 *  criar OP ─► calcula materiais pela ficha técnica ─► reserva o que houver livre
 *  enviar   ─► (opcional) cria/vincula a OS no sistema de produção
 *              NO_ENVIO: baixa todo o material reservado agora (CONSUMO_PRODUCAO)
 *  andamento ─► peças aprovadas na conferência entram como PRODUCAO_ACABADO
 *              NA_ENTREGA: baixa o material proporcional às peças aprovadas
 *  concluir ─► libera reservas que sobraram
 *
 * Toda baixa/entrada passa pelo serviço de estoque com chave de idempotência
 * (ex.: "oficio:entrega:<id do item da remessa>"), então sincronizar duas vezes,
 * receber o mesmo aviso duas vezes ou clicar duas vezes NUNCA duplica estoque.
 */
import { Prisma, type ConsumptionMode } from '@prisma/client';
import { Dec, num, prisma, type Tx } from '../../db.js';
import { AppError, conflict, notFound } from '../../http/errors.js';
import { logger } from '../../logger.js';
import { applyMovement, releaseReserve, reserveUpTo } from '../stock/service.js';
import { oficio, OFICIO_STATUS_LABEL, type OficioOrder } from '../../integrations/oficio.js';

const ref = (id: number) => `OP-${id}`;

/** Quantidade de material para `qty` peças, respeitando unidades que não aceitam fração. */
const materialFor = (perUnit: Prisma.Decimal, qty: Prisma.Decimal, fractional: boolean) => {
    const v = perUnit.times(qty);
    return fractional ? v.toDecimalPlaces(3, Prisma.Decimal.ROUND_UP) : v.ceil();
};

/** Necessidade de materiais (com a perda prevista da ficha técnica) e disponibilidade no local. */
export const requirements = async (productId: number, qty: Prisma.Decimal, locationId: number) => {
    const bom = await prisma.bom.findUnique({ where: { productId }, include: { items: { include: { material: { include: { unit: true } } } } } });
    if (!bom || !bom.items.length) throw new AppError(400, 'Este produto não tem ficha técnica. Cadastre os materiais antes de criar a ordem.', 'SEM_FICHA');
    const balances = await prisma.stockBalance.findMany({ where: { locationId, productId: { in: bom.items.map(i => i.materialId) } } });
    const free = new Map(balances.map(b => [b.productId, new Dec(b.quantity).minus(b.reserved)]));
    let materialCost = new Dec(0);
    const items = bom.items.map(i => {
        const perUnit = new Dec(i.quantity).times(new Dec(1).plus(new Dec(i.lossPercent).dividedBy(100)));
        const required = materialFor(perUnit, qty, i.material.unit.fractional);
        const available = free.get(i.materialId) ?? new Dec(0);
        materialCost = materialCost.plus(perUnit.times(i.material.cost));
        return { material: i.material, perUnit, required, available, shortage: Prisma.Decimal.max(required.minus(available), 0) };
    });
    return { bom, items, materialUnitCost: materialCost, estimatedUnitCost: materialCost.plus(bom.laborCost) };
};

export const addEvent = (tx: Tx, orderId: number, type: string, message: string, userId: string | null, dedupeKey?: string | null, data?: unknown) =>
    dedupeKey
        ? tx.productionEvent.upsert({ where: { dedupeKey }, create: { orderId, type, message, userId, dedupeKey, data: data as Prisma.InputJsonValue }, update: {} })
        : tx.productionEvent.create({ data: { orderId, type, message, userId, data: data as Prisma.InputJsonValue } });

/** Trava a OP durante a operação (evita que sincronização e clique simultâneos se cruzem). */
const lockOrder = async (tx: Tx, id: number) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7001, ${id}::int)`;
    const op = await tx.productionOrder.findUnique({ where: { id }, include: { product: { include: { unit: true } }, materials: { include: { material: { include: { unit: true } } } } } });
    if (!op) throw notFound('Ordem de produção');
    return op;
};

// ---------------------------------------------------------------- Criar e reservar

export const createOrder = async (input: { productId: number; quantity: Prisma.Decimal; materialLocationId: number; finishedLocationId: number; consumptionMode: ConsumptionMode; dueDate?: Date | null; notes?: string; laborUnitCost?: Prisma.Decimal | null }, userId: string) => {
    const product = await prisma.product.findUnique({ where: { id: input.productId }, include: { unit: true } });
    if (!product || !product.active) throw notFound('Produto');
    if (!product.unit.fractional && !input.quantity.isInteger()) throw new AppError(400, `A unidade ${product.unitCode} não aceita fração`, 'FRACAO');
    const req = await requirements(input.productId, input.quantity, input.materialLocationId);
    const labor = input.laborUnitCost ?? new Dec(req.bom.laborCost);
    return prisma.$transaction(async tx => {
        const op = await tx.productionOrder.create({
            data: {
                productId: input.productId, quantityPlanned: input.quantity, consumptionMode: input.consumptionMode,
                materialLocationId: input.materialLocationId, finishedLocationId: input.finishedLocationId,
                dueDate: input.dueDate ?? null, notes: input.notes ?? '', createdBy: userId,
                laborUnitCost: labor, estimatedUnitCost: req.materialUnitCost.plus(labor),
            },
        });
        let short = 0;
        for (const it of req.items) {
            const got = await reserveUpTo(tx, it.material.id, input.materialLocationId, it.required);
            if (got.lessThan(it.required)) short++;
            await tx.productionOrderMaterial.create({ data: { orderId: op.id, materialId: it.material.id, perUnit: it.perUnit, required: it.required, reserved: got, unitCost: it.material.cost } });
        }
        await addEvent(tx, op.id, 'CRIADA', `Ordem criada: ${input.quantity.toString()} ${product.unitCode} de ${product.name}`, userId);
        await addEvent(tx, op.id, short ? 'MATERIAL_INSUFICIENTE' : 'MATERIAIS_RESERVADOS',
            short ? `Material insuficiente: ${short} item(ns) reservados só em parte. Dê entrada no material e clique em "Reservar".` : 'Todos os materiais foram reservados', userId);
        return op;
    }, { timeout: 30000 });
};

/** Tenta completar a reserva dos materiais que faltavam. */
export const reserveMissing = (id: number, userId: string) => prisma.$transaction(async tx => {
    const op = await lockOrder(tx, id);
    if (op.status !== 'PLANEJADA') throw conflict('Só é possível reservar em ordens planejadas');
    let still = 0;
    for (const m of op.materials) {
        const missing = new Dec(m.required).minus(m.reserved);
        if (!missing.isPositive()) continue;
        const got = await reserveUpTo(tx, m.materialId, op.materialLocationId, missing);
        if (got.isPositive()) await tx.productionOrderMaterial.update({ where: { orderId_materialId: { orderId: id, materialId: m.materialId } }, data: { reserved: { increment: got } } });
        if (got.lessThan(missing)) still++;
    }
    await addEvent(tx, id, still ? 'MATERIAL_INSUFICIENTE' : 'MATERIAIS_RESERVADOS', still ? `Ainda falta material em ${still} item(ns)` : 'Todos os materiais foram reservados', userId);
    return still;
});

// ---------------------------------------------------------------- Enviar para produção

export type StartInput =
    | { mode: 'manual' }
    | { mode: 'link'; orderNumber: number }
    | { mode: 'create'; thirdPartyId: string; dueDate: string; unitPrice: number; requiresAcceptance: boolean; notes?: string | null };

export const startOrder = async (id: number, input: StartInput, userId: string) => {
    const pre = await prisma.productionOrder.findUnique({ where: { id }, include: { product: true, materials: true } });
    if (!pre) throw notFound('Ordem de produção');
    if (pre.status !== 'PLANEJADA') throw conflict('Esta ordem já foi enviada para produção');
    if (pre.materials.some(m => new Dec(m.reserved).lessThan(m.required))) throw new AppError(409, 'Há materiais sem reserva completa. Dê entrada no material e reserve antes de enviar.', 'MATERIAL_INSUFICIENTE');

    // Chamada externa FORA da transação; a OS é idempotente pelo externalRef (OP-n)
    let ext: OficioOrder | null = null;
    if (input.mode === 'create') {
        const r = await oficio.createOrder({
            externalRef: ref(id), thirdPartyId: input.thirdPartyId, dueDate: input.dueDate, requiresAcceptance: input.requiresAcceptance, notes: input.notes,
            items: [{ sku: pre.product.sku, productName: pre.product.name, quantity: Number(pre.quantityPlanned), unitPrice: input.unitPrice }],
        });
        ext = r.order;
    } else if (input.mode === 'link') {
        ext = await oficio.orderByNumber(input.orderNumber);
        if (!matchItems(ext, pre.product.sku, pre.product.name).length) throw new AppError(400, `A OS ${pad(ext.orderNumber)} não tem item de ${pre.product.name}`, 'OS_SEM_PRODUTO');
        const other = await prisma.productionOrder.findFirst({ where: { externalOrderId: ext.id, NOT: { id } } });
        if (other) throw conflict(`A OS ${pad(ext.orderNumber)} já está vinculada à ${ref(other.id)}`);
    }

    await prisma.$transaction(async tx => {
        const op = await lockOrder(tx, id);
        if (op.status !== 'PLANEJADA') throw conflict('Esta ordem já foi enviada para produção');
        if (op.consumptionMode === 'NO_ENVIO') {
            for (const m of op.materials) {
                const qty = new Dec(m.reserved);
                if (!qty.isPositive()) continue;
                await releaseReserve(tx, m.materialId, op.materialLocationId, qty);
                await applyMovement(tx, {
                    productId: m.materialId, locationId: op.materialLocationId, type: 'CONSUMO_PRODUCAO', quantity: qty.negated(),
                    reason: `Material enviado para produção (${ref(id)})`, documentRef: ref(id), unitCost: new Dec(m.unitCost), userId,
                    idempotencyKey: `op:${id}:envio:${m.materialId}`,
                });
                await tx.productionOrderMaterial.update({ where: { orderId_materialId: { orderId: id, materialId: m.materialId } }, data: { reserved: 0, consumed: { increment: qty } } });
            }
        }
        await tx.productionOrder.update({
            where: { id },
            data: {
                status: 'EM_PRODUCAO', startedAt: new Date(),
                ...(ext ? { externalOrderId: ext.id, externalOrderNumber: ext.orderNumber, externalStatus: ext.status, responsible: ext.thirdParty.name, laborUnitCost: input.mode === 'create' ? input.unitPrice : op.laborUnitCost } : {}),
            },
        });
        await addEvent(tx, id, 'ENVIADA', ext
            ? `Enviada para produção na OS ${pad(ext.orderNumber)} (${ext.thirdParty.name})`
            : 'Produção iniciada (acompanhamento manual)', userId);
        if (op.consumptionMode === 'NO_ENVIO') await addEvent(tx, id, 'CONSUMO', 'Materiais baixados do estoque no envio', userId);
    }, { timeout: 30000 });
    if (ext) await syncOrder(id).catch(e => logger.warn({ err: e, op: id }, 'primeira sincronização falhou'));
};

const pad = (n: number) => String(n).padStart(6, '0');
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const matchItems = (o: OficioOrder, sku: string, name: string) => {
    const bySku = o.items.filter(i => i.sku && i.sku.toUpperCase() === sku.toUpperCase());
    if (bySku.length) return bySku;
    const byName = o.items.filter(i => norm(i.productName) === norm(name));
    if (byName.length) return byName;
    return o.items.length === 1 ? o.items : [];
};

// ---------------------------------------------------------------- Andamento (peças aprovadas → estoque)

/** Entrada de produto acabado + (no modo NA_ENTREGA) baixa proporcional de material. Idempotente por `key`. */
const receiveFinished = async (tx: Tx, op: Awaited<ReturnType<typeof lockOrder>>, qty: Prisma.Decimal, key: string, note: string, userId: string | null) => {
    if (!qty.isPositive()) return false;
    const done = await tx.stockMovement.findUnique({ where: { idempotencyKey: key } });
    if (done) return false;
    await applyMovement(tx, {
        productId: op.productId, locationId: op.finishedLocationId, type: 'PRODUCAO_ACABADO', quantity: qty,
        reason: `Produto acabado (${ref(op.id)}): ${note}`, documentRef: op.externalOrderNumber ? `${ref(op.id)} / OS ${pad(op.externalOrderNumber)}` : ref(op.id),
        unitCost: op.estimatedUnitCost, userId, idempotencyKey: key,
    });
    if (op.consumptionMode === 'NA_ENTREGA') {
        const approvedAfter = new Dec(op.qtyApproved).plus(qty);
        for (const m of op.materials) {
            const target = Prisma.Decimal.min(materialFor(new Dec(m.perUnit), approvedAfter, m.material.unit.fractional), m.required);
            const delta = target.minus(m.consumed);
            if (!delta.isPositive()) continue;
            const fromReserve = Prisma.Decimal.min(delta, m.reserved);
            await releaseReserve(tx, m.materialId, op.materialLocationId, fromReserve);
            await applyMovement(tx, {
                productId: m.materialId, locationId: op.materialLocationId, type: 'CONSUMO_PRODUCAO', quantity: delta.negated(),
                reason: `Consumo proporcional às peças aprovadas (${ref(op.id)})`, documentRef: ref(op.id), unitCost: new Dec(m.unitCost), userId,
                idempotencyKey: `${key}:mat:${m.materialId}`,
            });
            await tx.productionOrderMaterial.update({ where: { orderId_materialId: { orderId: op.id, materialId: m.materialId } }, data: { consumed: { increment: delta }, reserved: { decrement: fromReserve } } });
            m.consumed = new Dec(m.consumed).plus(delta);
            m.reserved = new Dec(m.reserved).minus(fromReserve);
        }
    }
    op.qtyApproved = new Dec(op.qtyApproved).plus(qty);
    return true;
};

/** Fecha a ordem: libera as reservas que sobraram. */
const finish = async (tx: Tx, op: Awaited<ReturnType<typeof lockOrder>>, why: string, userId: string | null) => {
    for (const m of op.materials) {
        const left = new Dec(m.reserved);
        if (left.isPositive()) {
            await releaseReserve(tx, m.materialId, op.materialLocationId, left);
            await tx.productionOrderMaterial.update({ where: { orderId_materialId: { orderId: op.id, materialId: m.materialId } }, data: { reserved: 0 } });
        }
    }
    await tx.productionOrder.update({ where: { id: op.id }, data: { status: 'CONCLUIDA', finishedAt: new Date() } });
    await addEvent(tx, op.id, 'CONCLUIDA', why, userId, `op:${op.id}:concluida`);
};

/** Traz o andamento da OS vinculada e aplica no estoque (pode rodar quantas vezes quiser). */
export const syncOrder = async (id: number) => {
    const pre = await prisma.productionOrder.findUnique({ where: { id } });
    if (!pre?.externalOrderId || pre.status === 'CANCELADA') return { applied: 0 };
    const ext = await oficio.order(pre.externalOrderId);
    let applied = 0;
    await prisma.$transaction(async tx => {
        const op = await lockOrder(tx, id);
        if (op.status === 'CANCELADA') return;
        const items = matchItems(ext, op.product.sku, op.product.name);
        const itemIds = new Set(items.map(i => i.id));
        const sum = (f: keyof Pick<typeof items[number], 'quantityProduced' | 'quantityDelivered' | 'quantityApproved' | 'quantityRejected'>) => items.reduce((a, i) => a + i[f], 0);

        // Etapas (histórico de status da OS)
        for (const h of ext.statusHistory) {
            await addEvent(tx, id, 'ETAPA', `OS ${pad(ext.orderNumber)}: ${OFICIO_STATUS_LABEL[h.toStatus] ?? h.toStatus}${h.reason ? ` · ${h.reason}` : ''}`, null, `oficio:${ext.id}:status:${h.toStatus}:${h.createdAt}`, { changedBy: h.changedBy, at: h.createdAt });
        }
        // Apontamentos de produção
        for (const it of items) for (const r of it.productionRecords) {
            await addEvent(tx, id, 'APONTAMENTO', `${r.recordedBy ?? 'Costureira'} apontou ${r.quantity} peça(s) produzida(s)`, null, `oficio:${it.id}:apont:${r.createdAt}:${r.quantity}`, { at: r.createdAt });
        }
        // Remessas conferidas: aprovadas entram no estoque, uma única vez por item de remessa
        for (const d of ext.deliveries) {
            if (!d.conferencedAt) continue;
            for (const di of d.items) {
                if (!itemIds.has(di.serviceOrderItemId)) continue;
                if (await receiveFinished(tx, op, new Dec(di.quantityApproved), `oficio:entrega:${di.id}`, `remessa ${d.deliveryNumber} da OS ${pad(ext.orderNumber)}`, null)) {
                    applied++;
                    await addEvent(tx, id, 'ENTRADA_ACABADO', `${di.quantityApproved} peça(s) aprovada(s) na remessa ${d.deliveryNumber} entraram no estoque`, null, `oficio:entrega:${di.id}:evento`);
                }
                if (di.quantityRejected > 0) {
                    await addEvent(tx, id, 'REJEITADAS', `${di.quantityRejected} peça(s) rejeitada(s) na remessa ${d.deliveryNumber}${di.rejectionReason ? `: ${di.rejectionReason}` : ''} (voltam para a costureira refazer)`, null, `oficio:entrega:${di.id}:rejeitadas`);
                }
            }
        }
        await tx.productionOrder.update({
            where: { id },
            data: {
                externalStatus: ext.status, responsible: ext.thirdParty.name, lastSyncAt: new Date(),
                qtyProduced: sum('quantityProduced'), qtyDelivered: sum('quantityDelivered'), qtyApproved: sum('quantityApproved'), qtyRejected: sum('quantityRejected'),
                ...(items[0] ? { laborUnitCost: items[0].unitPrice } : {}),
            },
        });
        if (ext.status === 'FINALIZADA' && op.status !== 'CONCLUIDA') await finish(tx, op, `OS ${pad(ext.orderNumber)} finalizada no sistema de produção`, null);
        if (ext.status === 'CANCELADA') await addEvent(tx, id, 'ALERTA', `A OS ${pad(ext.orderNumber)} foi cancelada no sistema de produção. Decida se cancela esta ordem e registre a devolução do material.`, null, `oficio:${ext.id}:cancelada`);
    }, { timeout: 30000 });
    return { applied };
};

// ---------------------------------------------------------------- Lançamentos manuais e ajustes

/** Produção acompanhada manualmente (sem vínculo com o sistema de produção). */
export const manualProgress = (id: number, b: { approved: Prisma.Decimal; rejected: Prisma.Decimal; note: string; idempotencyKey: string }, userId: string) => prisma.$transaction(async tx => {
    const op = await lockOrder(tx, id);
    if (await tx.productionEvent.findUnique({ where: { dedupeKey: `op:${id}:manual:${b.idempotencyKey}:evento` } })) return { replayed: true };
    if (op.status !== 'EM_PRODUCAO') throw conflict('Lançamentos só em ordens em produção');
    if (op.externalOrderId) throw conflict('Esta ordem é acompanhada pelo sistema de produção. Use "Sincronizar".');
    if (!op.product.unit.fractional && !b.approved.isInteger()) throw new AppError(400, `A unidade ${op.product.unitCode} não aceita fração`, 'FRACAO');
    if (!b.approved.isPositive() && !b.rejected.isPositive()) throw new AppError(400, 'Informe a quantidade aprovada ou rejeitada', 'QTD');
    await receiveFinished(tx, op, b.approved, `op:${id}:manual:${b.idempotencyKey}`, b.note || 'lançamento manual', userId);
    await tx.productionOrder.update({
        where: { id },
        data: { qtyApproved: { increment: b.approved }, qtyDelivered: { increment: b.approved.plus(b.rejected) }, qtyProduced: { increment: b.approved.plus(b.rejected) }, qtyRejected: { increment: b.rejected } },
    });
    await addEvent(tx, id, 'ENTRADA_ACABADO', `${b.approved.toString()} aprovada(s)${b.rejected.isPositive() ? `, ${b.rejected.toString()} rejeitada(s)` : ''}${b.note ? ` · ${b.note}` : ''}`, userId, `op:${id}:manual:${b.idempotencyKey}:evento`);
    return { replayed: false };
});

/**
 * Perda de material na produção (corte errado, defeito do tecido...).
 * NA_ENTREGA: o material ainda está no estoque (reservado) → sai como PERDA.
 * NO_ENVIO: o material já foi baixado no envio → registra a perda para o custo real e o relatório, sem mexer no saldo.
 */
export const materialLoss = (id: number, b: { materialId: number; quantity: Prisma.Decimal; reason: string; idempotencyKey: string }, userId: string) => prisma.$transaction(async tx => {
    const op = await lockOrder(tx, id);
    if (op.status !== 'EM_PRODUCAO' && op.status !== 'PLANEJADA') throw conflict('Ordem encerrada');
    const m = op.materials.find(x => x.materialId === b.materialId);
    if (!m) throw notFound('Material da ordem');
    if (op.consumptionMode === 'NA_ENTREGA' || op.status === 'PLANEJADA') {
        const fromReserve = Prisma.Decimal.min(b.quantity, m.reserved);
        await releaseReserve(tx, m.materialId, op.materialLocationId, fromReserve);
        await applyMovement(tx, {
            productId: m.materialId, locationId: op.materialLocationId, type: 'PERDA', quantity: b.quantity.negated(),
            reason: `Perda na produção (${ref(id)}): ${b.reason}`, documentRef: ref(id), unitCost: new Dec(m.unitCost), userId, idempotencyKey: `op:${id}:perda:${b.idempotencyKey}`,
        });
        await tx.productionOrderMaterial.update({ where: { orderId_materialId: { orderId: id, materialId: m.materialId } }, data: { lost: { increment: b.quantity }, reserved: { decrement: fromReserve } } });
    } else {
        if (b.quantity.greaterThan(new Dec(m.consumed).minus(m.lost).minus(m.returned))) throw new AppError(400, 'A perda é maior que o material enviado para esta ordem', 'PERDA_MAIOR');
        await tx.productionOrderMaterial.update({ where: { orderId_materialId: { orderId: id, materialId: m.materialId } }, data: { lost: { increment: b.quantity } } });
    }
    await addEvent(tx, id, 'PERDA', `Perda de ${b.quantity.toString()} ${m.material.unitCode} de ${m.material.name}: ${b.reason}`, userId, `op:${id}:perda:${b.idempotencyKey}`);
});

/** Material que voltou da produção sem uso (só faz sentido quando já foi baixado no envio). */
export const materialReturn = (id: number, b: { materialId: number; quantity: Prisma.Decimal; reason: string; idempotencyKey: string }, userId: string) => prisma.$transaction(async tx => {
    const op = await lockOrder(tx, id);
    const m = op.materials.find(x => x.materialId === b.materialId);
    if (!m) throw notFound('Material da ordem');
    const outstanding = new Dec(m.consumed).minus(m.lost).minus(m.returned);
    if (b.quantity.greaterThan(outstanding)) throw new AppError(400, `Só ${outstanding.toString()} ${m.material.unitCode} deste material estão fora do estoque por esta ordem`, 'DEVOLUCAO_MAIOR');
    await applyMovement(tx, {
        productId: m.materialId, locationId: op.materialLocationId, type: 'DEVOLUCAO', quantity: b.quantity,
        reason: `Material devolvido pela produção (${ref(id)}): ${b.reason}`, documentRef: ref(id), unitCost: new Dec(m.unitCost), userId, idempotencyKey: `op:${id}:devolucao:${b.idempotencyKey}`,
    });
    await tx.productionOrderMaterial.update({ where: { orderId_materialId: { orderId: id, materialId: m.materialId } }, data: { returned: { increment: b.quantity } } });
    await addEvent(tx, id, 'DEVOLUCAO', `Devolução de ${b.quantity.toString()} ${m.material.unitCode} de ${m.material.name}: ${b.reason}`, userId, `op:${id}:devolucao:${b.idempotencyKey}`);
});

export const completeOrder = (id: number, userId: string) => prisma.$transaction(async tx => {
    const op = await lockOrder(tx, id);
    if (op.status !== 'EM_PRODUCAO') throw conflict('Só ordens em produção podem ser concluídas');
    await finish(tx, op, `Concluída manualmente com ${new Dec(op.qtyApproved).toString()} peça(s) aprovada(s)`, userId);
});

export const cancelOrder = (id: number, reason: string, userId: string) => prisma.$transaction(async tx => {
    const op = await lockOrder(tx, id);
    if (op.status === 'CONCLUIDA' || op.status === 'CANCELADA') throw conflict('Ordem já encerrada');
    for (const m of op.materials) {
        if (new Dec(m.reserved).isPositive()) {
            await releaseReserve(tx, m.materialId, op.materialLocationId, new Dec(m.reserved));
            await tx.productionOrderMaterial.update({ where: { orderId_materialId: { orderId: id, materialId: m.materialId } }, data: { reserved: 0 } });
        }
    }
    await tx.productionOrder.update({ where: { id }, data: { status: 'CANCELADA', finishedAt: new Date() } });
    const out = op.materials.filter(m => new Dec(m.consumed).minus(m.lost).minus(m.returned).isPositive());
    await addEvent(tx, id, 'CANCELADA', `Cancelada: ${reason}${out.length ? '. Há material enviado para a produção: registre a devolução ou a perda.' : ''}`, userId);
});

// ---------------------------------------------------------------- Sincronização geral

let running: Promise<unknown> | null = null;

/**
 * Busca no sistema de produção tudo o que mudou desde a última sincronização e aplica nas OPs vinculadas.
 * Usado pelo worker (a cada N segundos) e pelo aviso (webhook). Só uma execução por vez
 * (trava do banco, vale entre processos).
 */
export const syncAll = async () => {
    if (running) return running;
    running = (async () => {
        // "aluguel" de 10 min no banco: vale entre processos (API e worker) e se solta sozinho se o processo cair
        const got = await prisma.$queryRaw<{ key: string }[]>`
            INSERT INTO integration_state (key, value, updated_at) VALUES ('oficio.lock', jsonb_build_object('until', now() + interval '10 minutes'), now())
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
            WHERE (integration_state.value->>'until')::timestamptz < now()
            RETURNING key`;
        if (!got.length) return { skipped: true };
        try {
            const state = await prisma.integrationState.findUnique({ where: { key: 'oficio.cursor' } });
            const since = (state?.value as { since?: string } | null)?.since ?? new Date(0).toISOString();
            const ch = await oficio.changes(since);
            const linked = await prisma.productionOrder.findMany({
                where: { status: { in: ['EM_PRODUCAO', 'CONCLUIDA'] }, OR: [{ externalOrderId: { in: ch.orders.map(o => o.id) } }, { status: 'EM_PRODUCAO', externalOrderId: { not: null }, lastSyncAt: null }] },
                select: { id: true },
            });
            let applied = 0, errors = 0;
            for (const op of linked) {
                try { applied += (await syncOrder(op.id)).applied; }
                catch (e) { errors++; logger.error({ err: e, op: op.id }, 'falha ao sincronizar ordem de produção'); }
            }
            // só avança o cursor se não houve erro (o que falhou é tentado de novo na próxima vez)
            const value = { since: errors ? since : ch.until, lastRunAt: new Date().toISOString(), lastError: errors ? `${errors} ordem(ns) com erro` : null, orders: linked.length, applied };
            await prisma.integrationState.upsert({ where: { key: 'oficio.cursor' }, create: { key: 'oficio.cursor', value }, update: { value } });
            return value;
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            const prev = await prisma.integrationState.findUnique({ where: { key: 'oficio.cursor' } });
            const value = { ...(prev?.value as object ?? {}), lastRunAt: new Date().toISOString(), lastError: msg };
            await prisma.integrationState.upsert({ where: { key: 'oficio.cursor' }, create: { key: 'oficio.cursor', value }, update: { value } });
            throw e;
        } finally {
            await prisma.$executeRaw`UPDATE integration_state SET value = jsonb_build_object('until', now() - interval '1 second'), updated_at = now() WHERE key = 'oficio.lock'`;
        }
    })().finally(() => { running = null; });
    return running;
};

/** Custos estimado e real da ordem. */
export const orderCosts = (op: { qtyApproved: Prisma.Decimal; estimatedUnitCost: Prisma.Decimal; laborUnitCost: Prisma.Decimal; materials: { consumed: Prisma.Decimal; returned: Prisma.Decimal; unitCost: Prisma.Decimal }[] }) => {
    const materials = op.materials.reduce((a, m) => a.plus(new Dec(m.consumed).minus(m.returned).times(m.unitCost)), new Dec(0));
    const approved = new Dec(op.qtyApproved);
    const labor = approved.times(op.laborUnitCost);
    return {
        estimatedUnit: num(op.estimatedUnitCost),
        materialsTotal: num(materials), laborTotal: num(labor),
        realUnit: approved.isPositive() ? num(materials.plus(labor).dividedBy(approved).toDecimalPlaces(4)) : null,
    };
};
