export const OS_STATUS_LABELS: Record<string, string> = {
  RASCUNHO: 'Rascunho',
  AGUARDANDO_ACEITE: 'Aguardando Aceite',
  ACEITA: 'Aceita',
  RECUSADA: 'Recusada',
  EM_PRODUCAO: 'Em Produção',
  PARCIALMENTE_ENTREGUE: 'Parcialmente Entregue',
  CONFERENCIA: 'Conferência',
  FINALIZADA: 'Finalizada',
  CANCELADA: 'Cancelada',
};

export const OS_STATUS_COLORS: Record<string, string> = {
  RASCUNHO: 'bg-slate-100 text-slate-700',
  AGUARDANDO_ACEITE: 'bg-amber-100 text-amber-800',
  ACEITA: 'bg-blue-100 text-blue-800',
  RECUSADA: 'bg-red-100 text-red-800',
  EM_PRODUCAO: 'bg-indigo-100 text-indigo-800',
  PARCIALMENTE_ENTREGUE: 'bg-purple-100 text-purple-800',
  CONFERENCIA: 'bg-orange-100 text-orange-800',
  FINALIZADA: 'bg-green-100 text-green-800',
  CANCELADA: 'bg-gray-100 text-gray-600',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PENDENTE: 'Pendente',
  PARCIAL: 'Parcial',
  PAGO: 'Pago',
  CANCELADO: 'Cancelado',
};

export const PAYMENT_STATUS_COLORS: Record<string, string> = {
  PENDENTE: 'bg-amber-100 text-amber-800',
  PARCIAL: 'bg-blue-100 text-blue-800',
  PAGO: 'bg-green-100 text-green-800',
  CANCELADO: 'bg-gray-100 text-gray-600',
};

export const SITUATION_LABELS: Record<string, string> = {
  EM_ANDAMENTO: 'Em andamento',
  PENDENTE: 'Pendente pagamento',
  PARCIAL: 'Pago parcial',
  PAGO: 'Pago',
  ENTREGUE_PENDENTE: 'Entregue · pendente',
  ENTREGUE_E_PAGO: 'Entregue e pago',
  ENTREGUE_PARCIAL_PENDENTE: 'Entregue parcial · pendente',
  ENTREGUE_PARCIAL_PAGO_PARCIAL: 'Entregue parcial · pago parcial',
  ENTREGUE_PARCIAL_PAGO: 'Entregue parcial · pago',
};

export const SITUATION_COLORS: Record<string, string> = {
  EM_ANDAMENTO: 'bg-slate-100 text-slate-700',
  PENDENTE: 'bg-amber-100 text-amber-800',
  PARCIAL: 'bg-blue-100 text-blue-800',
  PAGO: 'bg-green-100 text-green-800',
  ENTREGUE_PENDENTE: 'bg-orange-100 text-orange-800',
  ENTREGUE_E_PAGO: 'bg-emerald-100 text-emerald-800',
  ENTREGUE_PARCIAL_PENDENTE: 'bg-purple-100 text-purple-800',
  ENTREGUE_PARCIAL_PAGO_PARCIAL: 'bg-indigo-100 text-indigo-800',
  ENTREGUE_PARCIAL_PAGO: 'bg-teal-100 text-teal-800',
};

export const PIX_TYPES = ['CPF', 'CNPJ', 'EMAIL', 'TELEFONE', 'ALEATORIA'] as const;
export const PAYMENT_METHODS = ['PIX', 'TED', 'DINHEIRO', 'BOLETO'] as const;

export const DELIVERY_STATUS_LABELS: Record<string, string> = {
  AGUARDANDO_CONFERENCIA: 'Aguardando conferência',
  CONFERIDO: 'Conferido',
  DIVERGENCIA: 'Com divergência',
};

export const DELIVERY_STATUS_COLORS: Record<string, string> = {
  AGUARDANDO_CONFERENCIA: 'bg-amber-100 text-amber-800',
  CONFERIDO: 'bg-green-100 text-green-800',
  DIVERGENCIA: 'bg-red-100 text-red-800',
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  CREATE: 'Criação',
  UPDATE: 'Atualização',
  DELETE: 'Exclusão',
  LOGIN: 'Login',
  SEND_LINK: 'Envio de link',
  ACCEPT_OS: 'Aceite OS',
  REJECT_OS: 'Recusa OS',
  STATUS_CHANGE: 'Mudança de status',
  PAYMENT: 'Pagamento',
  RECORD_PRODUCTION: 'Produção',
  DELIVERY_CREATED: 'Entrega',
  CONFERENCE_DELIVERY: 'Conferência',
  CHANGE_PASSWORD: 'Troca de senha',
  UPLOAD: 'Envio de arquivo',
};

export const AUDIT_ACTION_COLORS: Record<string, string> = {
  CREATE: 'bg-green-100 text-green-800',
  UPDATE: 'bg-blue-100 text-blue-800',
  DELETE: 'bg-red-100 text-red-800',
  LOGIN: 'bg-slate-100 text-slate-700',
  SEND_LINK: 'bg-cyan-100 text-cyan-800',
  ACCEPT_OS: 'bg-emerald-100 text-emerald-800',
  REJECT_OS: 'bg-rose-100 text-rose-800',
  STATUS_CHANGE: 'bg-indigo-100 text-indigo-800',
  PAYMENT: 'bg-amber-100 text-amber-800',
  RECORD_PRODUCTION: 'bg-violet-100 text-violet-800',
  DELIVERY_CREATED: 'bg-purple-100 text-purple-800',
  CONFERENCE_DELIVERY: 'bg-orange-100 text-orange-800',
  CHANGE_PASSWORD: 'bg-slate-100 text-slate-700',
  UPLOAD: 'bg-sky-100 text-sky-800',
};

export const ENTITY_LABELS: Record<string, string> = {
  ServiceOrder: 'Ordem de Serviço',
  ThirdParty: 'Costureira',
  Payment: 'Pagamento',
  User: 'Usuário',
  Delivery: 'Entrega',
  ProductionRecord: 'Produção',
  Product: 'Produto',
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  PIX: 'PIX',
  TED: 'TED / Transferência',
  DINHEIRO: 'Dinheiro',
  BOLETO: 'Boleto',
};

/** Rótulo do status considerando OS sem aceite ("Liberada" em vez de "Aceita"). */
export function orderStatusLabel(status: string, requiresAcceptance = true) {
  if (status === 'ACEITA' && !requiresAcceptance) return 'Liberada';
  return OS_STATUS_LABELS[status] || status;
}
