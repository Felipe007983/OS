/**
 * DESENVOLVIMENTO: sobe o sistema de produção (gestao/api-os) ligado a esta plataforma,
 * usando o banco local "oficio_dev" e as chaves de integração de api/.env.
 * Não altera nada no .env do RODRIGO (as variáveis valem só para este processo).
 *
 *   node scripts/run-oficio-dev.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const env = Object.fromEntries(fs.readFileSync(path.join(apiDir, '.env'), 'utf8').split(/\r?\n/).filter(l => /^[A-Z0-9_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const dir = path.resolve(apiDir, '..', 'api-os');
const db = 'postgresql://postgres:devlocal@localhost:5544/oficio_dev';

const child = spawn('npx', ['tsx', 'src/server.ts'], {
    cwd: dir, shell: true, stdio: 'inherit',
    env: {
        ...process.env,
        NODE_ENV: 'development', PORT: '3001', DATABASE_URL: db, DIRECT_URL: db,
        JWT_SECRET: env.OFICIO_JWT_SECRET, APP_BASE_URL: 'http://localhost:5173', PLATFORM_AUTH_URL: 'http://localhost:3002/api', SSO_COMPANY_ID: env.OFICIO_COMPANY_ID,
        INTEGRATION_API_KEY: env.OFICIO_API_KEY, INTEGRATION_COMPANY_ID: env.OFICIO_COMPANY_ID, INTEGRATION_USER_EMAIL: 'admin@oficio.com',
        PLATFORM_WEBHOOK_URL: 'http://localhost:3002/api/public/webhooks/oficio', PLATFORM_WEBHOOK_SECRET: env.OFICIO_WEBHOOK_SECRET,
    },
});
child.on('exit', code => process.exit(code ?? 0));
