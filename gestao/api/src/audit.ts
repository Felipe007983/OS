import type { Request } from 'express';

import type { Prisma } from '@prisma/client';
import { prisma, type Tx } from './db.js';

const clean = (v: unknown): Prisma.InputJsonValue | undefined => {
    if (v === undefined || v === null) return undefined;
    return JSON.parse(JSON.stringify(v, (k, val) => {
        if (k === 'passwordHash' || k === 'tokenHash') return undefined;
        return typeof val === 'bigint' ? val.toString() : val;
    }));
};

/** Registra uma ação na trilha de auditoria (imutável no banco). Use o mesmo `tx` da operação. */
export const audit = (
    db: Tx | typeof prisma,
    req: Pick<Request, 'ip'> & { user?: { id: string } } | null,
    action: string,
    entity: string,
    entityId: string | number | bigint | null,
    before?: unknown,
    after?: unknown,
) => db.auditLog.create({
    data: {
        userId: req?.user?.id ?? null,
        action, entity,
        entityId: entityId === null ? null : String(entityId),
        before: clean(before), after: clean(after),
        ip: req?.ip ?? null,
    },
});
