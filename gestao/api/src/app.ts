import express from 'express';
import { pinoHttp } from 'pino-http';
import { config } from './config.js';
import { logger } from './logger.js';
import { prisma } from './db.js';
import { errorHandler, notFoundHandler } from './http/errors.js';
import { apiLimiter, cors, csrf, securityHeaders } from './http/security.js';
import { loadSession } from './auth/session.js';
import { authRouter } from './modules/auth.js';
import { usersRouter } from './modules/users.js';
import { productsRouter } from './modules/products.js';
import { catalogRouter } from './modules/catalog.js';
import { stockRouter } from './modules/stock/routes.js';
import { inventoryRouter } from './modules/inventory.js';
import { dashboardRouter } from './modules/dashboard.js';
import { publicRouter, siteAdminRouter } from './modules/site.js';
import { productionRouter, webhookRouter } from './modules/production/routes.js';
import { suppliersRouter } from './modules/suppliers.js';
import { reportsRouter } from './modules/reports.js';
import { customersRouter } from './modules/customers.js';
import { salesRouter } from './modules/sales.js';

export const createApp = () => {
    const app = express();
    app.disable('x-powered-by');
    // Só confia no X-Forwarded-For do(s) proxy(s) configurado(s): IP real nos logs e no rate limit
    app.set('trust proxy', config.TRUST_PROXY_HOPS);

    app.use(securityHeaders);
    app.use(pinoHttp({ logger, autoLogging: { ignore: (req: { url?: string }) => req.url === '/api/health' } }));

    app.get('/api/health', async (_req, res) => {
        try {
            await prisma.$queryRaw`SELECT 1`;
            res.json({ status: 'ok', db: 'ok', time: new Date().toISOString() });
        } catch {
            res.status(503).json({ status: 'erro', db: 'indisponível' });
        }
    });

    // Fotos enviadas pelo painel (no Docker ficam no volume "uploads")
    // O site institucional fica em outro endereço e exibe estas fotos: libera o uso entre origens só aqui
    app.use('/uploads', express.static(config.uploadDir, {
        maxAge: '30d', immutable: true, fallthrough: false,
        setHeaders: (res) => res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'),
    }));

    const api = express.Router();
    // guarda o corpo original: o aviso (webhook) do sistema de produção é conferido pela assinatura HMAC dos bytes recebidos
    api.use(cors, express.json({ limit: '1mb', verify: (req, _res, buf) => { (req as { rawBody?: Buffer }).rawBody = buf; } }), csrf, apiLimiter, loadSession);
    api.use('/public/webhooks', webhookRouter);
    api.use('/public', publicRouter);
    api.use('/auth', authRouter);
    api.use('/users', usersRouter);
    api.use('/products', productsRouter);
    api.use('/catalog', catalogRouter);
    api.use('/stock', stockRouter);
    api.use('/inventory', inventoryRouter);
    api.use('/dashboard', dashboardRouter);
    api.use('/site', siteAdminRouter);
    api.use('/production', productionRouter);
    api.use('/suppliers', suppliersRouter);
    api.use('/reports', reportsRouter);
    api.use('/customers', customersRouter);
    api.use('/sales', salesRouter);
    api.use(notFoundHandler);
    app.use('/api', api);

    app.use(errorHandler);
    return app;
};
