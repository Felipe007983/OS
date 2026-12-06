/**
 * Banco PostgreSQL local para DESENVOLVIMENTO e TESTES, sem Docker.
 * Usa os binários oficiais do pacote embedded-postgres; dados em api/.devdb (fora do git).
 * Em produção o banco é o serviço `db` do docker-compose.
 *
 *   npm run devdb          → sobe o banco em localhost:5544 e cria "allianca" e "allianca_test"
 */
import EmbeddedPostgres from 'embedded-postgres';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, '.devdb');
const port = Number(process.env.DEVDB_PORT || 5544);
const password = process.env.DEVDB_PASSWORD || 'devlocal';

const pg = new EmbeddedPostgres({ databaseDir: dataDir, user: 'postgres', password, port, persistent: true, onLog: () => { } });

const firstRun = !fs.existsSync(path.join(dataDir, 'PG_VERSION'));
if (firstRun) await pg.initialise();
await pg.start();
for (const db of ['allianca', 'allianca_test']) {
    try { await pg.createDatabase(db); } catch { /* já existe */ }
}
console.log(`Postgres de desenvolvimento em postgresql://postgres:${password}@localhost:${port}/allianca`);

const stop = async () => { await pg.stop(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => { }, 1 << 30);
