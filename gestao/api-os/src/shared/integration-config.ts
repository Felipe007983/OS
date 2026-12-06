import dotenv from 'dotenv';
dotenv.config();

/**
 * Configuração da integração com a Plataforma Alliança Safety.
 * Sem INTEGRATION_API_KEY e INTEGRATION_COMPANY_ID a integração fica desligada (o sistema funciona normalmente).
 */
export const INTEGRATION = {
  apiKey: process.env.INTEGRATION_API_KEY || '',
  companyId: process.env.INTEGRATION_COMPANY_ID || '',
  /** Administrador em nome de quem as OS criadas pela plataforma ficam registradas */
  userEmail: (process.env.INTEGRATION_USER_EMAIL || '').toLowerCase(),
  /** Endereço que recebe o aviso de mudança (ex.: https://alliancasafety.com.br/api/integrations/oficio/webhook) */
  webhookUrl: process.env.PLATFORM_WEBHOOK_URL || '',
  webhookSecret: process.env.PLATFORM_WEBHOOK_SECRET || '',
  get enabled() { return this.apiKey.length >= 32 && !!this.companyId; },
};
