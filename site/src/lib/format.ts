export const brl = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Texto de preço: valor em R$ ou "Sob consulta" quando price = 0. */
export const priceText = (v: number) => (v > 0 ? `R$ ${brl(v)}` : 'Sob consulta');
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Número com dois dígitos para os índices (01, 02...). */
export const pad = (n: number) => String(n).padStart(2, '0');
/** Telefone em formato de link tel: */
export const telHref = (digits: string) => `tel:+${digits.replace(/\D/g, '')}`;
