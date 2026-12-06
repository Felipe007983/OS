import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { authRouter } from './modules/auth/auth.routes.js';
import { thirdPartiesRouter } from './modules/third-parties/third-parties.routes.js';
import { productsRouter } from './modules/products/products.routes.js';
import { serviceOrdersRouter } from './modules/service-orders/service-orders.routes.js';
import { acceptanceRouter } from './modules/acceptance/acceptance.routes.js';
import { productionRouter } from './modules/production/production.routes.js';
import { deliveriesRouter } from './modules/deliveries/deliveries.routes.js';
import { paymentsRouter } from './modules/payments/payments.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { integrationRouter } from './modules/integration/integration.routes.js';
import { notifyOnProductionChange } from './shared/integration-notify.js';
import { corsOrigin, loginRateLimit } from './shared/security.js';

export const app = express();

app.use(cors({
  // CORS_ORIGINS (lista separada por vírgula); em produção, padrão = APP_BASE_URL
  origin: corsOrigin(),
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
}));

// TRUST_PROXY: número de proxies confiáveis (padrão: true; no servidor use 1 = Nginx)
app.set('trust proxy', process.env.TRUST_PROXY ? (/^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY === 'true') : true);
app.use(express.json({ limit: '1mb' }));

app.use((_req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body?: unknown) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return json(body);
  };
  next();
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'online',
    timestamp: new Date().toISOString(),
    service: 'Ofício OS Management API',
  });
});

// Limite de tentativas de login por IP + e-mail
app.post('/api/auth/login', loginRateLimit);

// Avisa a Plataforma Alliança Safety quando algo muda na produção
app.use(['/api/service-orders', '/api/acceptance', '/api/production', '/api/deliveries'], notifyOnProductionChange);

// Registra módulos da API
app.use('/api/integration', integrationRouter);
app.use('/api/auth', authRouter);
app.use('/api/third-parties', thirdPartiesRouter);
app.use('/api/products', productsRouter);
app.use('/api/service-orders', serviceOrdersRouter);
app.use('/api/acceptance', acceptanceRouter);
app.use('/api/production', productionRouter);
app.use('/api/deliveries', deliveriesRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/audit', auditRouter);
app.use('/api/users', usersRouter);

// Rota de API inexistente
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Rota não encontrada' });
});

// Tratamento global de erros (JSON inválido, exceções não capturadas)
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'JSON inválido no corpo da requisição' });
    return;
  }
  console.error('[ERRO NÃO TRATADO]', err);
  res.status(500).json({ error: 'Erro interno do servidor' });
});
