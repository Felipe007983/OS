import { config } from './config.js';
import { logger } from './logger.js';
import { prisma } from './db.js';
import { createApp } from './app.js';

const app = createApp();
const server = app.listen(config.PORT, config.HOST, () => logger.info({ port: config.PORT, env: config.NODE_ENV }, 'API da plataforma no ar'));

// Encerramento limpo (docker stop): termina as requisições em andamento e fecha o banco
const shutdown = (signal: string) => {
    logger.info({ signal }, 'encerrando');
    server.close(async () => { await prisma.$disconnect(); process.exit(0); });
    setTimeout(() => process.exit(1), 10000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', err => logger.error({ err }, 'promessa rejeitada sem tratamento'));
