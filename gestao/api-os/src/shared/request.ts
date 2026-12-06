import { Request } from 'express';

/** IP do cliente (considera proxy reverso / Vercel). */
export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (raw) return raw.split(',')[0].trim();
  return req.socket?.remoteAddress || '127.0.0.1';
}

export function getUserAgent(req: Request): string {
  return req.headers['user-agent'] || 'Desconhecido';
}
