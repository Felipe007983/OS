import { app } from './app.js';
import { ENV } from './config/env.js';
import { prisma } from './config/database.js';

// Em produção o processo roda pelo systemd atrás do Nginx; HOST=127.0.0.1 mantém a porta fora da rede.
const server = app.listen(ENV.PORT, ENV.HOST, () => {
  console.log(`API de Ordens de Serviço em http://${ENV.HOST}:${ENV.PORT}/api (health: /api/health)`);
});

// Encerramento limpo (systemctl stop/restart): termina as requisições em andamento e fecha o banco
const shutdown = (signal: string) => {
  console.log(`Recebido ${signal}, encerrando`);
  server.close(async () => {
    await prisma.$disconnect().catch(() => undefined);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
