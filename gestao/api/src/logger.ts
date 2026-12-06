import pino from 'pino';
import { config } from './config.js';

/** Logs estruturados em JSON (coletados pelo Docker). Dados sensíveis são removidos. */
export const logger = pino({
    level: config.isTest && !process.env.TEST_LOGS ? 'silent' : config.LOG_LEVEL,
    redact: { paths: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]', '*.password', '*.passwordHash', '*.currentPassword', '*.newPassword'], remove: true },
    base: { service: 'allianca-api' },
    timestamp: pino.stdTimeFunctions.isoTime,
});
