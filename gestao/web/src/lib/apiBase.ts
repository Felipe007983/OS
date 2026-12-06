/**
 * Endereços das APIs do Sistema de Gestão (mesmo domínio, separadas pelo Nginx):
 *   /api/os/* → API de Ordens de Serviço (porta interna 3001)
 *   /api/*    → API da plataforma: login único, estoque, comercial, administração (porta interna 3002)
 */
export const API_BASE_URL = import.meta.env.VITE_API_URL || '/api/os';
export const PLATFORM_API_URL = '/api';
