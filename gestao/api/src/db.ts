import { Prisma, PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient({ log: ['error'] });

export type Tx = Prisma.TransactionClient;
export const Dec = Prisma.Decimal;
export type Dec = Prisma.Decimal;

/** Converte Decimal/BigInt para número/texto na saída JSON. */
export const num = (v: Prisma.Decimal | number | null | undefined) => (v === null || v === undefined ? null : Number(v));
