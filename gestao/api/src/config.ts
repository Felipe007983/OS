import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';

// Carrega api/.env em desenvolvimento (em produção as variáveis vêm do Docker)
const envFile = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
        if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
}

const schema = z.object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3002),
    // 127.0.0.1 no servidor: só o Nginx alcança a API
    HOST: z.string().default('0.0.0.0'),
    DATABASE_URL: z.string().url(),
    /** Origem do site/painel (ex.: https://alliancasafety.com.br). Usada no CORS e na proteção CSRF. */
    APP_ORIGIN: z.string().url(),
    /** Origem do site institucional (ex.: https://dominio.com.br). Pode usar só as rotas públicas (/api/public). */
    SITE_ORIGIN: z.string().url().optional().or(z.literal('').transform(() => undefined)),
    UPLOAD_DIR: z.string().default('./uploads'),
    /** Quantos proxies confiáveis existem na frente da API (Caddy = 1) */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
    SESSION_IDLE_MINUTES: z.coerce.number().int().positive().default(120),
    SESSION_MAX_HOURS: z.coerce.number().int().positive().default(12),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    // Integração com o sistema de produção (Ofício OS). Sem estas variáveis a produção funciona só com lançamentos manuais.
    OFICIO_API_URL: z.string().url().optional().or(z.literal('').transform(() => undefined)),
    OFICIO_API_KEY: z.string().min(32, 'OFICIO_API_KEY precisa de 32+ caracteres').optional().or(z.literal('').transform(() => undefined)),
    OFICIO_WEBHOOK_SECRET: z.string().min(32, 'OFICIO_WEBHOOK_SECRET precisa de 32+ caracteres').optional().or(z.literal('').transform(() => undefined)),
    OFICIO_SYNC_INTERVAL_SEC: z.coerce.number().int().min(30).default(120),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
    console.error('Configuração inválida:', parsed.error.flatten().fieldErrors);
    process.exit(1);
}

export const config = {
    ...parsed.data,
    isProd: parsed.data.NODE_ENV === 'production',
    isTest: parsed.data.NODE_ENV === 'test',
    uploadDir: path.resolve(parsed.data.UPLOAD_DIR),
    oficioEnabled: !!(parsed.data.OFICIO_API_URL && parsed.data.OFICIO_API_KEY),
};
