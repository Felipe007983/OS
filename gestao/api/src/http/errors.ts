import type { ErrorRequestHandler, RequestHandler } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError, type ZodTypeAny, type z } from 'zod';
import { logger } from '../logger.js';

/** Erro esperado, com mensagem pronta para o usuário. */
export class AppError extends Error {
    constructor(public status: number, message: string, public code = 'ERRO', public details?: unknown) { super(message); }
}
export const notFound = (what = 'Registro') => new AppError(404, `${what} não encontrado`, 'NAO_ENCONTRADO');
export const conflict = (msg: string, code = 'CONFLITO') => new AppError(409, msg, code);

/** Valida e converte o corpo/consulta. Erros viram 400 com a primeira mensagem legível. */
export const parse = <S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> => {
    const r = schema.safeParse(data);
    if (!r.success) throw r.error;
    return r.data;
};

const zodMessage = (e: ZodError) => {
    const i = e.issues[0];
    const field = i.path.join('.');
    return field ? `${field}: ${i.message}` : i.message;
};

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(new AppError(404, 'Rota não encontrada', 'ROTA'));

/** Tratamento padronizado: { error, code, details? }. Nunca expõe stack ou SQL ao cliente. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
    void _next;
    if (err instanceof ZodError) {
        res.status(400).json({ error: zodMessage(err), code: 'VALIDACAO', details: err.flatten().fieldErrors });
        return;
    }
    if (err instanceof AppError) {
        res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
        return;
    }
    if (err?.type === 'entity.parse.failed') { res.status(400).json({ error: 'JSON inválido', code: 'JSON' }); return; }
    if (err?.type === 'entity.too.large') { res.status(413).json({ error: 'Conteúdo grande demais', code: 'TAMANHO' }); return; }
    if (err?.code === 'LIMIT_FILE_SIZE') { res.status(413).json({ error: 'Arquivo maior que o permitido', code: 'TAMANHO' }); return; }
    // Erros 4xx do próprio Express (arquivo estático com caminho malicioso, método inválido etc.): status certo, sem detalhe
    const httpStatus = Number(err?.status ?? err?.statusCode);
    if (httpStatus >= 400 && httpStatus < 500) {
        const msg: Record<number, string> = { 403: 'Acesso negado', 404: 'Não encontrado', 405: 'Método não permitido' };
        res.status(httpStatus).json({ error: msg[httpStatus] ?? 'Requisição inválida', code: 'HTTP' });
        return;
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
        if (err.code === 'P2002') { res.status(409).json({ error: 'Já existe um registro com esse valor', code: 'DUPLICADO', details: err.meta?.target }); return; }
        if (err.code === 'P2025') { res.status(404).json({ error: 'Registro não encontrado', code: 'NAO_ENCONTRADO' }); return; }
        if (err.code === 'P2003') { res.status(409).json({ error: 'Registro em uso por outros dados', code: 'EM_USO' }); return; }
    }
    // Regras do banco (gatilhos/CHECK): mensagem genérica, detalhe só no log
    const pgMsg = String(err?.message ?? '');
    if (/stock_balances_quantity_nonneg|stock_movements_after_nonneg/.test(pgMsg)) { res.status(409).json({ error: 'Saldo insuficiente', code: 'SALDO_INSUFICIENTE' }); return; }
    if (/Registro imutável/.test(pgMsg)) { res.status(409).json({ error: 'Movimentações e auditoria não podem ser alteradas. Use um estorno.', code: 'IMUTAVEL' }); return; }
    const rule = pgMsg.match(/(Pedido cancelado não pode ser alterado|Pedido faturado não pode ser alterado, só cancelado|Pedidos não são apagados; use o cancelamento|Itens de pedido \w+ não podem ser alterados|Parcelas faturadas não podem ser alteradas nem apagadas)/);
    if (rule) { res.status(409).json({ error: rule[1], code: 'REGRA_DO_BANCO' }); return; }
    logger.error({ err, path: req.path, method: req.method }, 'erro não tratado');
    res.status(500).json({ error: 'Erro interno. Tente de novo em instantes.', code: 'INTERNO' });
};
