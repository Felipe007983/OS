/**
 * Endereço do Sistema de Gestão, que fornece o catálogo, as fotos enviadas pelo painel e recebe os
 * pedidos de orçamento (rotas públicas /api/public e /uploads).
 *
 * Os dois sistemas ficam em servidores separados: no build, informe VITE_API_URL com o endereço
 * público da gestão (ex.: https://alliancasafety.ddns.net). Vazio = mesmo endereço do site, que é
 * o caso do desenvolvimento local (o Vite repassa /api/public e /uploads para a API).
 */
export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

/** O site e a gestão estão em endereços diferentes (requisições com CORS). */
export const API_CROSS_ORIGIN = API_URL !== '';

export const apiUrl = (path: string) => `${API_URL}${path}`;

/** Fotos enviadas pelo painel da gestão ficam em /uploads, no servidor da gestão. */
export const mediaUrl = (url: string) => (url.startsWith('/uploads/') ? apiUrl(url) : url);
