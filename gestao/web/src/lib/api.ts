import axios from 'axios';
import { API_BASE_URL } from './apiBase';

/**
 * Cliente da API de Ordens de Serviço (/api/os).
 * Equipe interna: sessão do login único (cookie HttpOnly, enviado automaticamente).
 * Costureiras: token próprio (JWT) guardado no navegador.
 */
const api = axios.create({
  baseURL: API_BASE_URL,
  // Content-Type é definido pelo axios conforme o corpo (JSON ou multipart para uploads)
  headers: {
    Accept: 'application/json; charset=utf-8',
    // Exigido pela API de OS em escritas feitas com a sessão do login único (proteção CSRF)
    'X-Requested-With': 'fetch',
  },
  responseType: 'json',
  responseEncoding: 'utf8',
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    // Só 401 encerra a sessão; 403 significa apenas "sem permissão para esta ação"
    if (error.response?.status === 401) {
      const path = window.location.pathname;
      const isPublicRoute = path.startsWith('/aceite/') || path.startsWith('/assinar/');
      if (!isPublicRoute && !path.includes('/login')) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default api;
