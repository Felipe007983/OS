import type { Request, Response, NextFunction } from 'express';

/** Origens liberadas no CORS. Em produção, sem CORS_ORIGINS, só o próprio frontend (APP_BASE_URL). */
export const corsOrigin = (): string | string[] => {
  const list = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (list.length) return list;
  if (process.env.NODE_ENV === 'production' && process.env.APP_BASE_URL) return [process.env.APP_BASE_URL.replace(/\/$/, '')];
  return '*';
};

const hits = new Map<string, { n: number; reset: number }>();
const WINDOW = 15 * 60 * 1000;
const MAX = 10;

/** Até 10 tentativas de login a cada 15 minutos por IP + e-mail. */
export const loginRateLimit = (req: Request, res: Response, next: NextFunction): void => {
  const email = String((req.body && (req.body as { email?: string }).email) || '').toLowerCase();
  const key = `${req.ip}|${email}`;
  const now = Date.now();
  const h = hits.get(key);
  if (!h || now > h.reset) hits.set(key, { n: 1, reset: now + WINDOW });
  else if (++h.n > MAX) {
    res.status(429).json({ error: 'Muitas tentativas de login. Aguarde 15 minutos.' });
    return;
  }
  if (hits.size > 10000) for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
  next();
};
