import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Em desenvolvimento, o Vite faz o papel do Nginx: só as rotas públicas da API e as fotos
const PLATFORM_API = process.env.VITE_PLATFORM_API_TARGET || 'http://localhost:3002';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // Ilustrações de produto compartilhadas com o Sistema de Gestão
      '@product-art': path.resolve(__dirname, '../shared/product-art'),
    },
    dedupe: ['react', 'react-dom'],
  },
  server: {
    port: 5180,
    host: true,
    fs: { allow: [path.resolve(__dirname, '..')] },
    proxy: {
      '/api/public': { target: PLATFORM_API, changeOrigin: false },
      '/uploads': { target: PLATFORM_API, changeOrigin: false },
    },
  },
  build: { sourcemap: false },
});
