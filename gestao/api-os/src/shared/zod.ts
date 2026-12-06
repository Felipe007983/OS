import { z } from 'zod';

/** Converte string vazia em `undefined` (evita falha de `.min()` em campos opcionais). */
export function emptyToUndefined(val: unknown): unknown {
  if (val === '' || val === null || val === undefined) return undefined;
  if (typeof val === 'string' && val.trim() === '') return undefined;
  return val;
}

/** Converte string vazia em `null` (permite limpar campos opcionais). */
export function emptyToNull(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === 'string' && val.trim() === '') return null;
  return typeof val === 'string' ? val.trim() : val;
}

export function optionalString(min: number, message: string) {
  return z.preprocess(emptyToUndefined, z.string().min(min, message).optional());
}

/** Texto opcional: "" vira null, valores são aparados. */
export const nullableText = () => z.preprocess(emptyToNull, z.string().nullable().optional());

/** E-mail opcional: "" vira null. */
export const nullableEmail = () =>
  z.preprocess(emptyToNull, z.string().email('E-mail inválido').nullable().optional());

/** Primeira mensagem de erro do Zod. */
export function firstZodError(error: z.ZodError): string {
  return error.errors[0]?.message || 'Dados inválidos';
}
