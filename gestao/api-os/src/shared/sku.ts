import { prisma } from '../config/database.js';

const STOP_WORDS = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'COM', 'EM', 'PARA', 'A', 'O']);

/** Remove acentos e caracteres especiais, devolvendo palavras em maiúsculas. */
function words(text?: string | null) {
  return (text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOP_WORDS.has(w));
}

function prefixFrom(name: string, category?: string | null) {
  const nameWords = words(name);
  const catWords = words(category);
  const part1 = (catWords[0] || nameWords[0] || 'PRD').slice(0, 3).padEnd(3, 'X');
  const part2 = (catWords.length ? nameWords[0] : nameWords[1]) || '';
  return part2 ? `${part1}-${part2.slice(0, 3).padEnd(3, 'X')}` : part1;
}

/**
 * Gera um SKU único na empresa no formato CAT-NOM-0001
 * (3 letras da categoria + 3 letras do nome + sequência).
 */
export async function generateSku(companyId: string, name: string, category?: string | null) {
  const prefix = prefixFrom(name, category);
  const existing = await prisma.product.findMany({
    where: { companyId, sku: { startsWith: `${prefix}-`, mode: 'insensitive' } },
    select: { sku: true },
  });

  let max = 0;
  for (const { sku } of existing) {
    const match = sku?.toUpperCase().match(new RegExp(`^${prefix}-(\\d+)$`));
    if (match) max = Math.max(max, parseInt(match[1], 10));
  }

  return `${prefix}-${String(max + 1).padStart(4, '0')}`;
}
