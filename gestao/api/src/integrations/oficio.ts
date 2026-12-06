/**
 * Cliente da API de integração do sistema de produção (Ofício OS / pasta RODRIGO).
 * Só leitura do andamento + criação de OS a partir de uma ordem de produção.
 * Nenhum acesso direto ao banco do outro sistema.
 */
import { config } from '../config.js';
import { AppError } from '../http/errors.js';

export interface OficioItem {
    id: string; productId: string | null; sku: string | null; productName: string;
    quantityRequested: number; quantityProduced: number; quantityDelivered: number; quantityApproved: number; quantityRejected: number; unitPrice: number;
    productionRecords: { quantity: number; createdAt: string; recordedBy: string | null }[];
}
export interface OficioDelivery {
    id: string; deliveryNumber: number; status: string; deliveryDate: string; conferencedAt: string | null; conferencedBy: string | null;
    items: { id: string; serviceOrderItemId: string; quantityDelivered: number; quantityApproved: number; quantityRejected: number; rejectionReason: string | null }[];
}
export interface OficioOrder {
    id: string; orderNumber: number; status: string; thirdParty: { id: string; name: string };
    dueDate: string; sentAt: string | null; acceptedAt: string | null; createdAt: string; updatedAt: string; notes: string | null;
    items: OficioItem[]; deliveries: OficioDelivery[];
    statusHistory: { fromStatus: string; toStatus: string; reason: string | null; changedBy: string | null; createdAt: string }[];
}

export const OFICIO_STATUS_LABEL: Record<string, string> = {
    RASCUNHO: 'Rascunho', AGUARDANDO_ACEITE: 'Aguardando aceite', ACEITA: 'Aceita', RECUSADA: 'Recusada', EM_PRODUCAO: 'Em produção',
    PARCIALMENTE_ENTREGUE: 'Parcialmente entregue', CONFERENCIA: 'Em conferência', FINALIZADA: 'Finalizada', CANCELADA: 'Cancelada', NOVA: 'Nova',
};

const call = async <T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> => {
    if (!config.oficioEnabled) throw new AppError(503, 'Integração com o sistema de produção não configurada', 'INTEGRACAO_OFF');
    let r: Response;
    try {
        r = await fetch(`${config.OFICIO_API_URL!.replace(/\/$/, '')}/api/integration${path}`, {
            method,
            headers: { 'X-Api-Key': config.OFICIO_API_KEY!, ...(body ? { 'Content-Type': 'application/json' } : {}) },
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(15000),
        });
    } catch {
        throw new AppError(502, 'O sistema de produção não respondeu. Tente de novo em instantes.', 'INTEGRACAO_INDISPONIVEL');
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new AppError(r.status === 404 ? 404 : 502, `Sistema de produção: ${data.error ?? `erro ${r.status}`}`, 'INTEGRACAO_ERRO');
    return data as T;
};

export const oficio = {
    ping: () => call<{ ok: boolean; company: { id: string; name: string; tradeName: string | null } }>('GET', '/ping'),
    thirdParties: () => call<{ id: string; name: string; city: string | null; state: string | null }[]>('GET', '/third-parties'),
    products: () => call<{ id: string; name: string; sku: string | null; category: string | null; defaultUnitPrice: number }[]>('GET', '/products'),
    order: (id: string) => call<OficioOrder>('GET', `/service-orders/${encodeURIComponent(id)}`),
    orderByNumber: (n: number) => call<OficioOrder>('GET', `/service-orders?number=${n}`),
    changes: (since: string) => call<{ until: string; orders: { id: string; orderNumber: number; status: string; updatedAt: string }[] }>('GET', `/changes?since=${encodeURIComponent(since)}`),
    createOrder: (b: { externalRef: string; thirdPartyId: string; dueDate: string; requiresAcceptance: boolean; notes?: string | null; items: { sku?: string | null; productName: string; quantity: number; unitPrice: number }[] }) =>
        call<{ replayed: boolean; order: OficioOrder }>('POST', '/service-orders', b),
};
