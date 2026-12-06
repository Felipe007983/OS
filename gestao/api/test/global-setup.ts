import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { PrismaClient } from '@prisma/client';

/**
 * Cada execução dos testes cria um banco NOVO e temporário (allianca_test_<data>), aplica as migrations
 * com `migrate deploy` (não destrutivo) e, no fim, apaga somente esse banco temporário.
 * Nenhum banco existente (desenvolvimento ou produção) é tocado.
 */
const readEnv = () => Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter(l => l.includes('=')).map(l => [l.split('=')[0].trim(), l.slice(l.indexOf('=') + 1).trim()]));

export default async function setup() {
    const base = process.env.TEST_DB_SERVER_URL || readEnv().TEST_DB_SERVER_URL;
    if (!base) throw new Error('Defina TEST_DB_SERVER_URL (ex.: postgresql://postgres:senha@localhost:5544/postgres)');
    const name = `allianca_test_${Date.now()}`;
    const admin = new PrismaClient({ datasources: { db: { url: base } } });
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    const url = base.replace(/\/[^/?]+(\?|$)/, `/${name}$1`);
    execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url }, stdio: 'ignore' });
    process.env.TEST_DATABASE_URL = url;

    return async () => {
        await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
        await admin.$disconnect();
    };
}
