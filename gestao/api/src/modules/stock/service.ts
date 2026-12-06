import crypto from 'node:crypto';
import { MovementType, Prisma } from '@prisma/client';
import { Dec, prisma, type Tx } from '../../db.js';
import { AppError, conflict, notFound } from '../../http/errors.js';

/**
 * ÚNICO ponto do sistema que altera saldo de estoque.
 *
 * Garantias:
 *  - trava a linha do saldo (SELECT … FOR UPDATE) → sem corrida entre movimentações simultâneas;
 *  - grava a movimentação (imutável) e o novo saldo na MESMA transação;
 *  - idempotência: a mesma `idempotencyKey` nunca gera duas movimentações;
 *  - o banco confere a conta (antes + quantidade = depois), proíbe saldo negativo
 *    e rejeita qualquer mudança de saldo que não venha de uma movimentação.
 */

export const INBOUND: MovementType[] = ['ENTRADA', 'DEVOLUCAO', 'PRODUCAO_ACABADO', 'TRANSFERENCIA_ENTRADA'];
export const OUTBOUND: MovementType[] = ['SAIDA', 'PERDA', 'CONSUMO_PRODUCAO', 'TRANSFERENCIA_SAIDA'];

export const MOVEMENT_LABELS: Record<MovementType, string> = {
    ENTRADA: 'Entrada', SAIDA: 'Saída', CONSUMO_PRODUCAO: 'Consumo na produção', PRODUCAO_ACABADO: 'Produto acabado',
    DEVOLUCAO: 'Devolução', PERDA: 'Perda', AJUSTE_INVENTARIO: 'Ajuste de inventário',
    TRANSFERENCIA_SAIDA: 'Transferência (saída)', TRANSFERENCIA_ENTRADA: 'Transferência (entrada)', ESTORNO: 'Estorno',
};

export interface MovementInput {
    productId: number;
    locationId: number;
    type: MovementType;
    /** Quantidade COM sinal (+ entra, − sai) */
    quantity: Prisma.Decimal;
    reason: string;
    documentRef?: string | null;
    unitCost?: Prisma.Decimal | null;
    userId: string | null;
    idempotencyKey?: string | null;
    transferId?: string | null;
    inventoryCountId?: number | null;
    reversalOfId?: bigint | null;
    supplierId?: number | null;
}

const checkUnit = async (tx: Tx, productId: number, qty: Prisma.Decimal) => {
    const p = await tx.product.findUnique({ where: { id: productId }, include: { unit: true } });
    if (!p) throw notFound('Produto');
    if (!p.unit.fractional && !qty.isInteger()) throw new AppError(400, `A unidade ${p.unit.code} não aceita quantidade fracionada`, 'FRACAO');
    return p;
};

/** Aplica UMA movimentação dentro de uma transação já aberta. */
export const applyMovement = async (tx: Tx, m: MovementInput) => {
    if (m.quantity.isZero()) throw new AppError(400, 'A quantidade precisa ser diferente de zero', 'QTD_ZERO');
    if (INBOUND.includes(m.type) && m.quantity.isNegative()) throw new AppError(400, 'Esse tipo de movimentação só pode somar', 'SINAL');
    if (OUTBOUND.includes(m.type) && m.quantity.isPositive()) throw new AppError(400, 'Esse tipo de movimentação só pode subtrair', 'SINAL');
    await checkUnit(tx, m.productId, m.quantity);
    const loc = await tx.location.findUnique({ where: { id: m.locationId } });
    if (!loc) throw notFound('Local');
    if (!loc.active && m.quantity.isPositive()) throw new AppError(400, 'Local inativo não recebe estoque', 'LOCAL_INATIVO');

    // Garante a linha de saldo e trava
    await tx.$executeRaw`INSERT INTO stock_balances (product_id, location_id, quantity, reserved, updated_at)
                         VALUES (${m.productId}, ${m.locationId}, 0, 0, now()) ON CONFLICT DO NOTHING`;
    const [row] = await tx.$queryRaw<{ quantity: Prisma.Decimal; reserved: Prisma.Decimal }[]>`
        SELECT quantity, reserved FROM stock_balances WHERE product_id = ${m.productId} AND location_id = ${m.locationId} FOR UPDATE`;
    const before = new Dec(row.quantity);
    const after = before.plus(m.quantity);
    if (after.isNegative()) {
        throw new AppError(409, `Saldo insuficiente em ${loc.name}: disponível ${before.toString()}, solicitado ${m.quantity.abs().toString()}`, 'SALDO_INSUFICIENTE');
    }
    if (after.lessThan(row.reserved)) {
        throw new AppError(409, `Parte do saldo está reservada para produção ou pedidos de venda (${new Dec(row.reserved).toString()}). Libere a reserva antes.`, 'SALDO_RESERVADO');
    }

    const movement = await tx.stockMovement.create({
        data: {
            productId: m.productId, locationId: m.locationId, type: m.type, quantity: m.quantity,
            balanceBefore: before, balanceAfter: after, unitCost: m.unitCost ?? null,
            reason: m.reason.trim(), documentRef: m.documentRef?.trim() || null, userId: m.userId,
            idempotencyKey: m.idempotencyKey ?? null, transferId: m.transferId ?? null,
            inventoryCountId: m.inventoryCountId ?? null, reversalOfId: m.reversalOfId ?? null, supplierId: m.supplierId ?? null,
        },
    });
    await tx.$executeRaw`UPDATE stock_balances SET quantity = ${after}, updated_at = now()
                         WHERE product_id = ${m.productId} AND location_id = ${m.locationId}`;
    return movement;
};

const isIdemConflict = (e: unknown) =>
    e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && String(e.meta?.target ?? '').includes('idempotency_key');

/**
 * Executa uma operação de estoque em transação própria, com idempotência:
 * se a chave já foi usada, devolve as movimentações originais sem repetir nada.
 */
export const runIdempotent = async <T>(key: string | null | undefined, keys: string[], op: (tx: Tx) => Promise<T>) => {
    if (key) {
        const existing = await prisma.stockMovement.findMany({ where: { idempotencyKey: { in: keys } }, orderBy: { id: 'asc' } });
        if (existing.length) return { replayed: true as const, movements: existing };
    }
    try {
        const result = await prisma.$transaction(op, { timeout: 15000 });
        return { replayed: false as const, result };
    } catch (e) {
        if (key && isIdemConflict(e)) {
            const existing = await prisma.stockMovement.findMany({ where: { idempotencyKey: { in: keys } }, orderBy: { id: 'asc' } });
            return { replayed: true as const, movements: existing };
        }
        throw e;
    }
};

/** Transferência entre locais: saída e entrada ligadas pelo mesmo transferId, na mesma transação. */
export const transfer = async (tx: Tx, a: { productId: number; fromLocationId: number; toLocationId: number; quantity: Prisma.Decimal; reason: string; documentRef?: string | null; userId: string | null; idempotencyKey?: string | null }) => {
    if (a.fromLocationId === a.toLocationId) throw new AppError(400, 'Escolha locais diferentes', 'MESMO_LOCAL');
    if (!a.quantity.isPositive()) throw new AppError(400, 'Quantidade precisa ser maior que zero', 'QTD');
    const transferId = crypto.randomUUID();
    // Trava sempre na mesma ordem (menor local primeiro) para evitar deadlock entre transferências opostas
    const legs = [
        { locationId: a.fromLocationId, type: 'TRANSFERENCIA_SAIDA' as const, quantity: a.quantity.negated(), key: a.idempotencyKey ? `${a.idempotencyKey}:saida` : null },
        { locationId: a.toLocationId, type: 'TRANSFERENCIA_ENTRADA' as const, quantity: a.quantity, key: a.idempotencyKey ? `${a.idempotencyKey}:entrada` : null },
    ].sort((x, y) => x.locationId - y.locationId);
    const out = [];
    for (const leg of legs) {
        out.push(await applyMovement(tx, {
            productId: a.productId, locationId: leg.locationId, type: leg.type, quantity: leg.quantity,
            reason: a.reason, documentRef: a.documentRef, userId: a.userId, idempotencyKey: leg.key, transferId,
        }));
    }
    return out;
};

/** Estorno: movimentação inversa ligada à original. Cada movimentação só pode ser estornada uma vez. */
export const reverse = async (tx: Tx, movementId: bigint, reason: string, userId: string | null) => {
    const orig = await tx.stockMovement.findUnique({ where: { id: movementId }, include: { reversedBy: true } });
    if (!orig) throw notFound('Movimentação');
    if (orig.reversedBy) throw conflict('Essa movimentação já foi estornada', 'JA_ESTORNADA');
    if (orig.type === 'ESTORNO') throw conflict('Não é possível estornar um estorno', 'ESTORNO_DE_ESTORNO');
    if (orig.transferId) throw conflict('Transferências são desfeitas com uma nova transferência no sentido contrário', 'TRANSFERENCIA');
    if (orig.type === 'AJUSTE_INVENTARIO') throw conflict('Ajustes de inventário são corrigidos com um novo ajuste', 'AJUSTE');
    return applyMovement(tx, {
        productId: orig.productId, locationId: orig.locationId, type: 'ESTORNO', quantity: new Dec(orig.quantity).negated(),
        reason: `Estorno da movimentação #${orig.id}: ${reason}`, documentRef: orig.documentRef, userId, reversalOfId: orig.id,
    });
};

/** Ajuste para um saldo exato (inventário pontual). Devolve null se não houver diferença. */
export const adjustTo = async (tx: Tx, a: { productId: number; locationId: number; target: Prisma.Decimal; reason: string; userId: string | null; inventoryCountId?: number | null; idempotencyKey?: string | null }) => {
    if (a.target.isNegative()) throw new AppError(400, 'O saldo não pode ser negativo', 'NEGATIVO');
    await tx.$executeRaw`INSERT INTO stock_balances (product_id, location_id, quantity, reserved, updated_at)
                         VALUES (${a.productId}, ${a.locationId}, 0, 0, now()) ON CONFLICT DO NOTHING`;
    const [row] = await tx.$queryRaw<{ quantity: Prisma.Decimal }[]>`
        SELECT quantity FROM stock_balances WHERE product_id = ${a.productId} AND location_id = ${a.locationId} FOR UPDATE`;
    const delta = a.target.minus(new Dec(row.quantity));
    if (delta.isZero()) return null;
    return applyMovement(tx, {
        productId: a.productId, locationId: a.locationId, type: 'AJUSTE_INVENTARIO', quantity: delta,
        reason: a.reason, userId: a.userId, inventoryCountId: a.inventoryCountId ?? null, idempotencyKey: a.idempotencyKey ?? null,
    });
};

// ---------------------------------------------------------------- Reservas (produção)

const lockBalance = async (tx: Tx, productId: number, locationId: number) => {
    await tx.$executeRaw`INSERT INTO stock_balances (product_id, location_id, quantity, reserved, updated_at)
                         VALUES (${productId}, ${locationId}, 0, 0, now()) ON CONFLICT DO NOTHING`;
    const [row] = await tx.$queryRaw<{ quantity: Prisma.Decimal; reserved: Prisma.Decimal }[]>`
        SELECT quantity, reserved FROM stock_balances WHERE product_id = ${productId} AND location_id = ${locationId} FOR UPDATE`;
    return { quantity: new Dec(row.quantity), reserved: new Dec(row.reserved) };
};

/** Reserva até `wanted` do saldo livre. Devolve quanto conseguiu reservar. */
export const reserveUpTo = async (tx: Tx, productId: number, locationId: number, wanted: Prisma.Decimal) => {
    if (!wanted.isPositive()) return new Dec(0);
    const b = await lockBalance(tx, productId, locationId);
    const free = Prisma.Decimal.max(b.quantity.minus(b.reserved), 0);
    const got = Prisma.Decimal.min(free, wanted);
    if (got.isPositive()) {
        await tx.$executeRaw`UPDATE stock_balances SET reserved = reserved + ${got}, updated_at = now() WHERE product_id = ${productId} AND location_id = ${locationId}`;
    }
    return got;
};

/** Libera reserva (nunca abaixo de zero). */
export const releaseReserve = async (tx: Tx, productId: number, locationId: number, qty: Prisma.Decimal) => {
    if (!qty.isPositive()) return;
    const b = await lockBalance(tx, productId, locationId);
    const r = Prisma.Decimal.min(b.reserved, qty);
    await tx.$executeRaw`UPDATE stock_balances SET reserved = reserved - ${r}, updated_at = now() WHERE product_id = ${productId} AND location_id = ${locationId}`;
};

/** Saldo livre (quantidade − reservado) de um produto num local. */
export const freeBalance = async (tx: Tx | typeof prisma, productId: number, locationId: number) => {
    const b = await tx.stockBalance.findUnique({ where: { productId_locationId: { productId, locationId } } });
    return b ? new Dec(b.quantity).minus(b.reserved) : new Dec(0);
};
