/**
 * Carga inicial (idempotente: pode rodar várias vezes sem duplicar nada).
 *
 * Cria SOMENTE dados reais:
 *  - unidades de medida e o local "Depósito principal";
 *  - categorias, produtos e configurações do site atual (prisma/seed-data/catalog.json);
 *  - o primeiro administrador (SEED_ADMIN_EMAIL / SEED_ADMIN_NAME / SEED_ADMIN_PASSWORD).
 *
 * Não cria saldo de estoque: as quantidades reais entram por movimentação ou inventário.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '../src/db.js';
import { hashPassword, passwordProblem } from '../src/auth/password.js';

// executado a partir da pasta da API (local: api/; Docker: /app)
const catalog = JSON.parse(fs.readFileSync(path.resolve('prisma', 'seed-data', 'catalog.json'), 'utf8'));

const UNITS = [
    { code: 'UN', name: 'Unidade', fractional: false },
    { code: 'PAR', name: 'Par', fractional: false },
    { code: 'PC', name: 'Peça', fractional: false },
    { code: 'KIT', name: 'Kit', fractional: false },
    { code: 'CX', name: 'Caixa', fractional: false },
    { code: 'RL', name: 'Rolo', fractional: false },
    { code: 'M', name: 'Metro', fractional: true },
    { code: 'KG', name: 'Quilograma', fractional: true },
];

const main = async () => {
    for (const u of UNITS) await prisma.unit.upsert({ where: { code: u.code }, create: u, update: {} });

    if (!(await prisma.location.count())) {
        await prisma.location.create({ data: { code: 'PRINCIPAL', name: 'Depósito principal' } });
        console.log('Local criado: Depósito principal');
    }

    if (!(await prisma.category.count())) {
        let i = 0;
        for (const c of catalog.categories) await prisma.category.create({ data: { key: c.key, label: c.label, short: c.short, description: c.description, sortOrder: i++ } });
        console.log(`${catalog.categories.length} categorias importadas`);
    }

    if (!(await prisma.product.count())) {
        const cats = new Map((await prisma.category.findMany()).map(c => [c.key, c.id]));
        const loc = await prisma.location.findFirstOrThrow({ orderBy: { id: 'asc' } });
        for (const p of catalog.products) {
            await prisma.product.create({
                data: {
                    id: p.id, sku: `ALS-${String(p.id).padStart(4, '0')}`, refCode: p.code ?? null,
                    name: p.name, description: p.description ?? '', categoryId: cats.get(p.category) ?? null,
                    unitCode: 'UN', price: p.price ?? 0, previousPrice: p.previousPrice ?? null,
                    defaultLocationId: loc.id, siteVisible: p.isVisible, badge: p.badge ?? null, ca: p.ca ?? null,
                    photos: p.photos, specs: p.specs,
                    art: p.art ? { art: p.art, color: p.color, artOpts: p.artOpts, artParts: p.artParts, partNotes: p.partNotes } : undefined,
                },
            });
        }
        await prisma.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('products','id'), (SELECT max(id) FROM products))`);
        console.log(`${catalog.products.length} produtos importados (sem saldo: lance o estoque real por movimentação ou inventário)`);
    }

    if (!(await prisma.siteSetting.findUnique({ where: { key: 'site' } }))) {
        await prisma.siteSetting.create({ data: { key: 'site', value: catalog.settings } });
        console.log('Configurações do site importadas');
    }

    if (!(await prisma.user.count())) {
        const email = (process.env.SEED_ADMIN_EMAIL || '').trim().toLowerCase();
        const name = (process.env.SEED_ADMIN_NAME || 'Administrador').trim();
        if (!email) throw new Error('Defina SEED_ADMIN_EMAIL para criar o primeiro administrador');
        let password = process.env.SEED_ADMIN_PASSWORD || '';
        const generated = !password;
        if (generated) password = `${crypto.randomBytes(6).toString('base64url')}-${crypto.randomInt(100, 999)}`;
        else if (passwordProblem(password)) throw new Error(`SEED_ADMIN_PASSWORD: ${passwordProblem(password)}`);
        await prisma.user.create({ data: { email, name, role: 'ADMIN', passwordHash: await hashPassword(password), mustChangePassword: true } });
        console.log(`Administrador criado: ${email}`);
        if (generated) console.log(`Senha temporária (troque no primeiro acesso): ${password}`);
    }
};

main()
    .then(() => prisma.$disconnect())
    .catch(async e => { console.error(e.message ?? e); await prisma.$disconnect(); process.exit(1); });
