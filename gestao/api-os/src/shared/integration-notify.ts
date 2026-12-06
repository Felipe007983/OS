import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { INTEGRATION } from './integration-config.js';

/**
 * Avisa a plataforma que algo mudou na produção (OS, aceite, apontamento, remessa, conferência).
 * O aviso não carrega dados: a plataforma busca as mudanças pela API (GET /api/integration/changes).
 * Assim, um aviso perdido não perde informação: a sincronização periódica da plataforma recupera tudo.
 *
 * Assinatura: X-Oficio-Signature = HMAC-SHA256(PLATFORM_WEBHOOK_SECRET, `${timestamp}.${corpo}`)
 */
let timer: NodeJS.Timeout | null = null;

const send = async (attempt = 1): Promise<void> => {
  const body = JSON.stringify({ event: 'production.changed', eventId: crypto.randomUUID(), occurredAt: new Date().toISOString() });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = crypto.createHmac('sha256', INTEGRATION.webhookSecret).update(`${ts}.${body}`).digest('hex');
  try {
    const r = await fetch(INTEGRATION.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Oficio-Timestamp': ts, 'X-Oficio-Signature': `sha256=${sig}` },
      body,
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  } catch (err) {
    if (attempt < 4) setTimeout(() => void send(attempt + 1), 2 ** attempt * 1000).unref();
    else console.error('[integração] aviso à plataforma falhou após 4 tentativas:', (err as Error).message);
  }
};

/** Agrupa avisos próximos (1 s) em um só. */
export const notifyPlatform = () => {
  if (!INTEGRATION.webhookUrl || INTEGRATION.webhookSecret.length < 32) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void send(); }, 1000);
  timer.unref();
};

/** Middleware: depois de qualquer alteração bem-sucedida nos módulos de produção, avisa a plataforma. */
export const notifyOnProductionChange = (req: Request, res: Response, next: NextFunction) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    res.on('finish', () => { if (res.statusCode >= 200 && res.statusCode < 300) notifyPlatform(); });
  }
  next();
};
