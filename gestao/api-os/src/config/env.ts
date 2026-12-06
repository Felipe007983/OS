import dotenv from 'dotenv';
dotenv.config();

const isProd = (process.env.NODE_ENV || 'development') === 'production';
const WEAK_SECRETS = ['', 'fallback-secret-key-for-dev', 'troque-esta-chave-em-producao', 'troque-por-uma-chave-secreta-longa-e-aleatoria'];
if (isProd && (WEAK_SECRETS.includes(process.env.JWT_SECRET || '') || (process.env.JWT_SECRET || '').length < 32)) {
  // Sem segredo forte qualquer pessoa poderia forjar um login de administrador
  throw new Error('JWT_SECRET ausente ou fraco: defina um valor aleatório com pelo menos 32 caracteres');
}

export const ENV = {
  PORT: process.env.PORT ? parseInt(process.env.PORT, 10) : 3001,
  HOST: process.env.HOST || '0.0.0.0',
  NODE_ENV: process.env.NODE_ENV || 'development',
  JWT_SECRET: process.env.JWT_SECRET || 'fallback-secret-key-for-dev',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  APP_BASE_URL: process.env.APP_BASE_URL || 'http://localhost:5173',
};
