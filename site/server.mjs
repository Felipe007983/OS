/**
 * Servidor do site institucional (Sistema 1).
 *
 * Aplicação independente: serve o build do Vite (dist/) na própria porta (SITE_PORT, padrão 4000),
 * com rotas de página única, cache dos arquivos com hash e cabeçalhos de segurança.
 * O Sistema de Gestão roda em outro servidor: o catálogo, as fotos (/uploads) e os orçamentos vão
 * direto para ele (API_ORIGIN, o mesmo endereço usado em VITE_API_URL no build). Sem dependências: só Node 20+.
 *
 *   npm run build && npm start
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const PORT = Number(process.env.SITE_PORT || process.env.PORT || 4000);
const HOST = process.env.SITE_HOST || '127.0.0.1';
// Endereço do Sistema de Gestão liberado na CSP (fetch do catálogo/orçamentos e fotos)
const API_ORIGIN = (() => {
  const raw = process.env.API_ORIGIN || process.env.VITE_API_URL || '';
  try { return raw ? new URL(raw).origin : ''; } catch { return ''; }
})();
const withApi = (...sources) => [...sources, API_ORIGIN].filter(Boolean).join(' ');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.woff2': 'font/woff2',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    `img-src ${withApi("'self'", 'data:', 'blob:')}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "script-src 'self'",
    `connect-src ${withApi("'self'")}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; '),
};

if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error(`Build não encontrado em ${ROOT}. Rode "npm run build" antes de "npm start".`);
  process.exit(1);
}
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'));

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(body);
};

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, 'Método não permitido', { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
  } catch {
    send(res, 400, 'Endereço inválido', { 'Content-Type': 'text/plain; charset=utf-8' });
    return;
  }

  if (pathname === '/healthz') {
    send(res, 200, 'ok', { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    return;
  }

  // Impede sair da pasta dist (../)
  const file = path.normalize(path.join(ROOT, pathname));
  if (!file.startsWith(ROOT)) {
    send(res, 403, 'Proibido', { 'Content-Type': 'text/plain; charset=utf-8' });
    return;
  }

  fs.stat(file, (err, stat) => {
    if (!err && stat.isFile()) {
      const ext = path.extname(file).toLowerCase();
      const hashed = pathname.startsWith('/assets/');
      const headers = {
        'Content-Type': TYPES[ext] || 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : ext === '.html' ? 'no-cache' : 'public, max-age=604800',
      };
      res.writeHead(200, { ...SECURITY_HEADERS, ...headers });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
      return;
    }
    // Arquivo com extensão que não existe: 404 real (não devolve a página)
    if (path.extname(pathname)) {
      send(res, 404, 'Não encontrado', { 'Content-Type': 'text/plain; charset=utf-8' });
      return;
    }
    // Rotas do React Router: entrega o index.html
    send(res, 200, req.method === 'HEAD' ? undefined : INDEX, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache' });
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Site institucional em http://${HOST}:${PORT}`);
});

const stop = () => server.close(() => process.exit(0));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
