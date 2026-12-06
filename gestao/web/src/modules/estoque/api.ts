/** Cliente da API da plataforma (sessão por cookie HttpOnly; nada sensível fica no navegador). */

export class ApiError extends Error {
    status: number; code: string; details?: unknown;
    constructor(message: string, status: number, code = 'ERRO', details?: unknown) { super(message); this.status = status; this.code = code; this.details = details; }
}

const request = async <T>(method: string, url: string, body?: unknown): Promise<T> => {
    const isForm = body instanceof FormData;
    let r: Response;
    try {
        r = await fetch(url, {
            method,
            credentials: 'same-origin',
            headers: {
                'X-Requested-With': 'fetch', // exigido pela proteção CSRF da API
                ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
            },
            body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
        });
    } catch {
        throw new ApiError('Sem conexão com o servidor. Verifique a internet e tente de novo.', 0, 'REDE');
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(data.error || `Erro ${r.status}`, r.status, data.code, data.details);
    return data as T;
};

export const api = {
    get: <T>(url: string) => request<T>('GET', url),
    post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
    put: <T>(url: string, body: unknown) => request<T>('PUT', url, body),
    patch: <T>(url: string, body: unknown) => request<T>('PATCH', url, body),
    del: <T>(url: string) => request<T>('DELETE', url),
    upload: (file: File) => { const f = new FormData(); f.append('file', file); return request<{ url: string }>('POST', '/api/site/uploads', f); },
};

/** Monta a query string ignorando valores vazios. */
export const qs = (o: Record<string, string | number | boolean | undefined | null>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
    const s = p.toString();
    return s ? `?${s}` : '';
};

/** Chave única por envio: repetir o mesmo envio (clique duplo, rede instável) não duplica a movimentação. */
export const newKey = () => crypto.randomUUID();

// ---------------------------------------------------------------- Tipos

export type Role = 'ADMIN' | 'GERENTE' | 'ESTOQUISTA' | 'PRODUCAO' | 'FINANCEIRO' | 'CONSULTA';
export const ROLE_OPTIONS: { value: Role; label: string; hint: string }[] = [
    { value: 'ADMIN', label: 'Administrador', hint: 'Acesso total, inclusive usuários' },
    { value: 'GERENTE', label: 'Gerente', hint: 'Cadastros, estoque, site e relatórios' },
    { value: 'ESTOQUISTA', label: 'Estoquista', hint: 'Movimentações, transferências e inventário' },
    { value: 'PRODUCAO', label: 'Produção', hint: 'Ordens e acompanhamento de produção' },
    { value: 'FINANCEIRO', label: 'Financeiro', hint: 'Orçamentos e, no futuro, cobranças e notas' },
    { value: 'CONSULTA', label: 'Consulta', hint: 'Somente visualização' },
];

export interface Me { id: string; name: string; email: string; role: Role; roleLabel: string; mustChangePassword: boolean; permissions: string[] }

export type StockStatus = 'SEM_ESTOQUE' | 'BAIXO' | 'EXCESSO' | 'OK';
export type ProductKind = 'ACABADO' | 'MATERIA_PRIMA' | 'INSUMO' | 'REVENDA';
export const KIND_LABELS: Record<ProductKind, string> = { ACABADO: 'Produto acabado', MATERIA_PRIMA: 'Matéria-prima', INSUMO: 'Insumo', REVENDA: 'Revenda' };

export interface ArtConfig { art: string; color?: string; artOpts?: { accent?: string; light?: boolean; mesh?: boolean; slot?: boolean }; artParts?: string[]; partNotes?: Record<string, string> }

export interface Product {
    id: number; sku: string; refCode: string | null; name: string; description: string; kind: ProductKind;
    categoryId: number | null; category: { id: number; key: string; label: string } | null;
    unitCode: string; cost: number; price: number; previousPrice: number | null;
    minStock: number; maxStock: number | null; defaultLocationId: number | null; defaultLocation: { id: number; name: string } | null;
    barcode: string | null; active: boolean;
    siteVisible: boolean; badge: string | null; ca: string | null; photos: string[]; specs: { label: string; value: string }[]; art: ArtConfig | null;
    ncm: string | null; cest: string | null; origin: string | null;
    stock: { quantity: number; reserved: number; available: number; value: number; status: StockStatus };
    balances?: { location: { id: number; name: string }; quantity: number; reserved: number }[];
}

export interface Category { id: number; key: string; label: string; short: string; description: string; sortOrder: number; active: boolean; productCount: number }
export interface Unit { code: string; name: string; fractional: boolean; productCount: number }
export interface Location { id: number; code: string; name: string; active: boolean }

export type MovementType = 'ENTRADA' | 'SAIDA' | 'CONSUMO_PRODUCAO' | 'PRODUCAO_ACABADO' | 'DEVOLUCAO' | 'PERDA' | 'AJUSTE_INVENTARIO' | 'TRANSFERENCIA_SAIDA' | 'TRANSFERENCIA_ENTRADA' | 'ESTORNO';
export interface Movement {
    id: string; type: MovementType; typeLabel: string;
    product: { id: number; sku: string; name: string; unitCode: string }; location: { id: number; name: string }; user: string;
    quantity: number; balanceBefore: number; balanceAfter: number; unitCost: number | null;
    reason: string; documentRef: string | null; transferId: string | null; inventoryCountId: number | null; reversalOfId: string | null; createdAt: string;
    supplier: { id: number; name: string } | null;
}
export interface Page<T> { total: number; page: number; pageSize: number; items: T[] }

export interface Alert { type: 'SEM_ESTOQUE' | 'BAIXO' | 'EXCESSO' | 'DIVERGENCIA' | 'MATERIAL_INSUFICIENTE'; severity: 'alta' | 'media' | 'baixa'; productId: number; sku: string; name: string; message: string; quantity: number | null; reference: number | null }

export interface CountSummary { id: number; status: 'ABERTO' | 'FECHADO' | 'CANCELADO'; location: { id: number; name: string }; items: number; notes: string; createdAt: string; closedAt: string | null }
export interface CountDetail extends Omit<CountSummary, 'items'> {
    createdBy: string | null; closedBy: string | null;
    totals: { items: number; counted: number; divergent: number };
    items: { product: { id: number; sku: string; name: string; unitCode: string }; expected: number; counted: number | null; difference: number | null }[];
}

export type QuoteStatus = 'NOVO' | 'EM_ANDAMENTO' | 'RESPONDIDO' | 'ARQUIVADO';
export interface Quote { id: number; status: QuoteStatus; name: string; company: string; city: string; notes: string; items: { id: number; name: string; qty: number }[]; createdAt: string; order: { id: number; status: SalesStatus } | null }

export interface UserRow { id: string; name: string; email: string; role: Role; roleLabel: string; status: 'ATIVO' | 'INATIVO'; lastLoginAt: string | null; createdAt: string; mustChangePassword: boolean; locked: boolean }
export interface AuditRow { id: string; user: string; action: string; entity: string; entityId: string | null; before: unknown; after: unknown; ip: string | null; createdAt: string }

// ---------------------------------------------------------------- Formatação

export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');
export const fmtQty = (n: number | null | undefined, unit?: string) => n === null || n === undefined ? '—' : `${n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ''}`;
export const fmtMoney = (n: number | null | undefined) => n === null || n === undefined ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const STATUS_LABEL: Record<StockStatus, string> = { SEM_ESTOQUE: 'Sem estoque', BAIXO: 'Baixo', EXCESSO: 'Excesso', OK: 'Normal' };
export const STATUS_PILL: Record<StockStatus, string> = { SEM_ESTOQUE: 'bad', BAIXO: 'warn', EXCESSO: 'info', OK: 'ok' };

// ---------------------------------------------------------------- Produção

export type ProductionStatus = 'PLANEJADA' | 'EM_PRODUCAO' | 'CONCLUIDA' | 'CANCELADA';
export type ConsumptionMode = 'NO_ENVIO' | 'NA_ENTREGA';
export const OP_STATUS: Record<ProductionStatus, { label: string; pill: string }> = {
    PLANEJADA: { label: 'Aguardando início', pill: 'info' }, EM_PRODUCAO: { label: 'Em produção', pill: 'warn' },
    CONCLUIDA: { label: 'Concluída', pill: 'ok' }, CANCELADA: { label: 'Cancelada', pill: '' },
};
export const MODE_LABEL: Record<ConsumptionMode, string> = { NO_ENVIO: 'Material sai no envio', NA_ENTREGA: 'Material sai conforme a entrega' };

export interface OpSummary {
    id: number; code: string; status: ProductionStatus; consumptionMode: ConsumptionMode;
    product: { id: number; sku: string; name: string; unitCode: string }; quantityPlanned: number;
    progress: { produced: number; delivered: number; approved: number; rejected: number };
    materialLocation: { id: number; name: string }; finishedLocation: { id: number; name: string };
    dueDate: string | null; notes: string; createdBy: string | null; createdAt: string; startedAt: string | null; finishedAt: string | null;
    external: { id: string; number: number | null; status: string | null; statusLabel: string | null; lastSyncAt: string | null } | null;
    responsible: string | null; estimatedUnitCost: number; laborUnitCost: number; materialShortage?: boolean;
}
export interface OpDetail extends OpSummary {
    materials: { material: { id: number; sku: string; name: string; unitCode: string }; perUnit: number; required: number; reserved: number; consumed: number; lost: number; returned: number; outstanding: number; unitCost: number }[];
    events: { id: string; type: string; message: string; user: string | null; createdAt: string; at: string | null }[];
    costs: { estimatedUnit: number; materialsTotal: number; laborTotal: number; realUnit: number | null };
}
export interface Bom { productId: number; laborCost: number; notes: string; items: { material: { id: number; sku: string; name: string; unitCode: string; cost: number }; quantity: number; lossPercent: number; cost: number }[]; materialCost?: number; unitCost: number }
export interface IntegrationStatus { configured: boolean; webhookConfigured: boolean; connection: { ok: boolean; company?: string; error?: string }; sync: { lastRunAt?: string; lastError?: string | null; since?: string; orders?: number; applied?: number } | null; webhooksLast24h: number; intervalSec: number }

// ---------------------------------------------------------------- Fornecedores e relatórios

export interface SupplierRow { id: number; cnpj: string | null; legalName: string; tradeName: string; city: string; state: string; phone: string; email: string; active: boolean; productCount: number; lastSupplyAt: string | null; purchased12m: number }
export interface SupplierContact { name: string; role: string; email: string; phone: string }
export interface Supplier {
    id: number; cnpj: string | null; legalName: string; tradeName: string; email: string; phone: string; website: string;
    street: string; number: string; district: string; city: string; state: string; zip: string; paymentTerms: string; notes: string; active: boolean;
    contacts: SupplierContact[];
    products: { product: { id: number; sku: string; name: string; unitCode: string; cost: number }; supplierSku: string; lastPrice: number | null; lastPurchaseAt: string | null; leadTimeDays: number | null; minOrderQty: number | null; preferred: boolean; notes: string }[];
    history: { id: string; product: { id: number; sku: string; name: string; unitCode: string }; location: string; user: string; quantity: number; unitCost: number | null; total: number | null; documentRef: string | null; reversed: boolean; createdAt: string }[];
}
export const fmtCnpj = (c: string | null) => c ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : '';

export interface ReportData { title: string; columns: { key: string; label: string; type: 'text' | 'number' | 'money' | 'date' | 'datetime' }[]; rows: Record<string, string | number | null>[]; totals: Record<string, string | number | null> | null; count: number }

// ---------------------------------------------------------------- Vendas

export type IeIndicator = 'CONTRIBUINTE' | 'ISENTO' | 'NAO_CONTRIBUINTE';
export const IE_LABEL: Record<IeIndicator, string> = { CONTRIBUINTE: 'Contribuinte de ICMS', ISENTO: 'Contribuinte isento', NAO_CONTRIBUINTE: 'Não contribuinte' };
export interface Customer {
    id: number; type: 'PJ' | 'PF'; document: string | null; name: string; tradeName: string; ieIndicator: IeIndicator; ie: string;
    email: string; phone: string; contactName: string; zip: string; street: string; number: string; complement: string; district: string;
    city: string; state: string; cityCode: string; notes: string; active: boolean; createdAt: string;
}
export interface CustomerRow extends Customer { orders: number; purchased: number; lastPurchaseAt: string | null }
export interface CustomerDetail extends Customer { orders: { id: number; status: SalesStatus; total: number; createdAt: string; invoicedAt: string | null }[] }
export const fmtDoc = (d: string | null) => !d ? '' : d.length === 14 ? fmtCnpj(d) : d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');

export type SalesStatus = 'RASCUNHO' | 'APROVADO' | 'FATURADO' | 'CANCELADO';
export const SALES_STATUS: Record<SalesStatus, { label: string; pill: string }> = {
    RASCUNHO: { label: 'Rascunho', pill: '' }, APROVADO: { label: 'Aprovado', pill: 'info' }, FATURADO: { label: 'Faturado', pill: 'ok' }, CANCELADO: { label: 'Cancelado', pill: 'bad' },
};
export const orderNo = (id: number) => `PV-${String(id).padStart(5, '0')}`;
export interface SalesOrderRow { id: number; number: string; status: SalesStatus; statusLabel: string; customer: { id: number; name: string; tradeName: string; city: string; state: string }; itemCount: number; total: number; createdAt: string; invoicedAt: string | null; quoteId: number | null }
export interface SalesOrderItem { id?: number; productId: number; sku: string; description: string; unitCode: string; quantity: number; unitPrice: number; discount: number; total?: number; reserved?: number; available?: number }
export interface SalesOrder {
    id: number; number: string; status: SalesStatus; statusLabel: string; customer: Customer; location: { id: number; name: string };
    quote: { id: number; name: string; company: string; createdAt: string } | null; createdBy: string | null;
    installmentDays: number[]; discount: number; freight: number; itemsTotal: number; total: number; notes: string; internalNotes: string;
    createdAt: string; approvedAt: string | null; invoicedAt: string | null; canceledAt: string | null; cancelReason: string | null;
    items: (SalesOrderItem & { id: number; total: number; reserved: number; available: number })[];
    installments: { number: number; dueDate: string; amount: number }[];
}
export interface QuoteDraft { quote: { id: number; name: string; company: string; city: string; notes: string; createdAt: string }; items: SalesOrderItem[]; missing: string[]; suggestions: Customer[] }
