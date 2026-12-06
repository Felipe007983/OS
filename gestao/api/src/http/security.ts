import type { RequestHandler } from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { AppError } from './errors.js';

/** Cabeçalhos de segurança. A CSP permite só o próprio domínio, fontes do Google e o WhatsApp para links. */
export const securityHeaders = helmet({
    contentSecurityPolicy: {
        useDefaults: true,
        directives: {
            'default-src': ["'self'"],
            'img-src': ["'self'", 'data:', 'blob:'],
            'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            'font-src': ["'self'", 'https://fonts.gstatic.com'],
            'connect-src': ["'self'"],
            'frame-ancestors': ["'none'"],
            'form-action': ["'self'"],
        },
    },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    hsts: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
});

/**
 * CORS restritivo: só a origem configurada (APP_ORIGIN). Sem credenciais para outras origens.
 * O site e a API ficam no mesmo domínio em produção, então isso só importa em desenvolvimento.
 */
const isPublicPath = (path: string) => path.startsWith('/public/');
/** Origens aceitas: o Sistema de Gestão em tudo; o site institucional só nas rotas públicas. */
const originAllowed = (origin: string, path: string) =>
    origin === config.APP_ORIGIN || (!!config.SITE_ORIGIN && origin === config.SITE_ORIGIN && isPublicPath(path));

export const cors: RequestHandler = (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && originAllowed(origin, req.path)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
        if (req.method === 'OPTIONS') {
            res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-Requested-With,Idempotency-Key');
            res.status(204).end();
            return;
        }
    }
    next();
};

/**
 * Proteção CSRF para escritas: cookie SameSite=Strict + Origin igual ao do site
 * + cabeçalho X-Requested-With (formulários de outros sites não conseguem enviá-lo).
 */
export const csrf: RequestHandler = (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (origin && !originAllowed(origin, req.path)) return next(new AppError(403, 'Origem não permitida', 'CSRF'));
    if (req.headers['x-requested-with'] !== 'fetch' && !isPublicPath(req.path)) return next(new AppError(403, 'Requisição inválida', 'CSRF'));
    next();
};

const limiter = (windowMin: number, max: number, message: string) => rateLimit({
    windowMs: windowMin * 60e3, limit: max, standardHeaders: 'draft-7', legacyHeaders: false,
    // desligado nos testes, exceto no teste que verifica o próprio limite (TEST_RATE_LIMIT=1)
    skip: () => config.isTest && process.env.TEST_RATE_LIMIT !== '1',
    handler: (_req, _res, next) => next(new AppError(429, message, 'LIMITE')),
});

export const apiLimiter = limiter(5, 1500, 'Muitas requisições. Aguarde alguns minutos.');
export const loginLimiter = limiter(15, 20, 'Muitas tentativas de login. Aguarde 15 minutos.');
export const publicWriteLimiter = limiter(60, 30, 'Muitos envios. Tente mais tarde.');
