/**
 * Worker de sincronização com o sistema de produção (serviço "worker" no Docker).
 * A cada OFICIO_SYNC_INTERVAL_SEC busca o que mudou e aplica nas ordens de produção.
 * O aviso (webhook) deixa tudo quase instantâneo; este laço garante que nada se perca
 * se um aviso falhar. Pode rodar junto com a API: só uma sincronização acontece por vez.
 */
import { config } from './config.js';
import { logger } from './logger.js';
import { prisma } from './db.js';
import { syncAll } from './modules/production/service.js';

if (!config.oficioEnabled) {
    logger.warn('Integração com o sistema de produção não configurada (OFICIO_API_URL / OFICIO_API_KEY). Worker em espera.');
}

let stopping = false;
const loop = async () => {
    while (!stopping) {
        if (config.oficioEnabled) {
            try {
                const r = await syncAll();
                logger.info({ result: r }, 'sincronização com o sistema de produção');
            } catch (err) {
                logger.error({ err }, 'sincronização falhou (tenta de novo no próximo ciclo)');
            }
        }
        await new Promise(r => setTimeout(r, config.OFICIO_SYNC_INTERVAL_SEC * 1000));
    }
};

const stop = async () => { stopping = true; await prisma.$disconnect(); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
void loop();
