/**
 * Sistema de produção FALSO para os testes: implementa a mesma API de integração do RODRIGO
 * (/api/integration/*) em memória, para os testes controlarem remessas, conferências e status.
 */
import express from 'express';
import crypto from 'node:crypto';
import type { Server } from 'node:http';
import type { OficioOrder } from '../src/integrations/oficio.js';

export const fake = {
    orders: new Map<string, OficioOrder>(),
    created: [] as unknown[],
    server: null as Server | null,
};

const now = () => new Date().toISOString();
const KEY = 'chave-de-teste-da-integracao-0123456789abcdef';

export const startFake = () => new Promise<void>(resolve => {
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => (req.headers['x-api-key'] === KEY ? next() : res.status(401).json({ error: 'chave' })));
    app.get('/api/integration/ping', (_q, r) => r.json({ ok: true, company: { id: 'c1', name: 'Alliança Safety', tradeName: null } }));
    app.get('/api/integration/third-parties', (_q, r) => r.json([{ id: '11111111-1111-4111-8111-111111111111', name: 'Maria Costureira', city: 'Uberlândia', state: 'MG' }]));
    app.get('/api/integration/changes', (req, r) => {
        const since = new Date(String(req.query.since));
        r.json({ until: now(), orders: [...fake.orders.values()].filter(o => new Date(o.updatedAt) > since).map(o => ({ id: o.id, orderNumber: o.orderNumber, status: o.status, updatedAt: o.updatedAt })) });
    });
    app.get('/api/integration/service-orders/:id', (req, r) => { const o = fake.orders.get(req.params.id); if (!o) return r.status(404).json({ error: 'OS não encontrada' }); r.json(o); });
    app.get('/api/integration/service-orders', (req, r) => { const o = [...fake.orders.values()].find(x => x.orderNumber === Number(req.query.number)); if (!o) return r.status(404).json({ error: 'OS não encontrada' }); r.json(o); });
    app.post('/api/integration/service-orders', (req, r) => {
        const existing = [...fake.orders.values()].find(o => o.notes?.includes(`[Plataforma ${req.body.externalRef}]`));
        if (existing) return r.json({ replayed: true, order: existing });
        fake.created.push(req.body);
        const id = crypto.randomUUID();
        const o: OficioOrder = {
            id, orderNumber: 1000 + fake.orders.size + 1, status: req.body.requiresAcceptance ? 'RASCUNHO' : 'ACEITA', thirdParty: { id: req.body.thirdPartyId, name: 'Maria Costureira' },
            dueDate: req.body.dueDate, sentAt: null, acceptedAt: null, createdAt: now(), updatedAt: now(), notes: `[Plataforma ${req.body.externalRef}]`,
            items: req.body.items.map((i: { sku: string; productName: string; quantity: number; unitPrice: number }) => ({ id: crypto.randomUUID(), productId: null, sku: i.sku, productName: i.productName, quantityRequested: i.quantity, quantityProduced: 0, quantityDelivered: 0, quantityApproved: 0, quantityRejected: 0, unitPrice: i.unitPrice, productionRecords: [] })),
            deliveries: [], statusHistory: [{ fromStatus: 'NOVA', toStatus: 'RASCUNHO', reason: 'Criada', changedBy: 'Plataforma', createdAt: now() }],
        };
        fake.orders.set(id, o);
        r.status(201).json({ replayed: false, order: o });
    });
    fake.server = app.listen(5599, '127.0.0.1', () => resolve());
});

export const stopFake = () => new Promise<void>(resolve => fake.server ? fake.server.close(() => resolve()) : resolve());

/** Simula uma remessa conferida no sistema de produção. */
export const conferDelivery = (orderId: string, approved: number, rejected = 0, finalize = false) => {
    const o = fake.orders.get(orderId)!;
    const item = o.items[0];
    const n = o.deliveries.length + 1;
    o.deliveries.push({ id: crypto.randomUUID(), deliveryNumber: n, status: 'CONFERIDO', deliveryDate: now(), conferencedAt: now(), conferencedBy: 'Admin', items: [{ id: crypto.randomUUID(), serviceOrderItemId: item.id, quantityDelivered: approved + rejected, quantityApproved: approved, quantityRejected: rejected, rejectionReason: rejected ? 'Costura torta' : null }] });
    item.quantityProduced += approved + rejected; item.quantityDelivered += approved + rejected; item.quantityApproved += approved; item.quantityRejected += rejected;
    const to = finalize ? 'FINALIZADA' : 'PARCIALMENTE_ENTREGUE';
    o.statusHistory.push({ fromStatus: o.status, toStatus: to, reason: `Remessa ${n} conferida`, changedBy: 'Admin', createdAt: now() });
    o.status = to;
    o.updatedAt = new Date(Date.now() + 5).toISOString();
};
