import path from 'node:path'
import type { Connect } from 'vite'
import { defineConfig, type PreviewServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'

const UTF8_CONTENT_TYPES = ['text/html', 'text/javascript', 'application/javascript', 'application/json']

function withUtf8Charset(contentType: string) {
  const base = contentType.split(';')[0].trim().toLowerCase()
  if (!UTF8_CONTENT_TYPES.includes(base) || contentType.toLowerCase().includes('charset')) {
    return contentType
  }
  return `${contentType}; charset=utf-8`
}

/** Garante charset=utf-8 nos assets servidos pelo Vite (HTML/JS sem charset quebram acentos no Windows). */
function utf8ResponseCharset() {
  const patch = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use((_req, res: Connect.ServerResponse, next) => {
      const setHeader = res.setHeader.bind(res)
      res.setHeader = (name: string, value: number | string | readonly string[]) => {
        if (String(name).toLowerCase() === 'content-type' && typeof value === 'string') {
          value = withUtf8Charset(value)
        }
        return setHeader(name, value)
      }
      next()
    })
  }

  return {
    name: 'utf8-response-charset',
    configureServer: patch,
    configurePreviewServer: patch,
  }
}

// Em desenvolvimento, o Vite faz o papel do Nginx: /api/os → API de OS, /api e /uploads → API da plataforma
const OS_API = process.env.VITE_OS_API_TARGET || 'http://localhost:3001'
const PLATFORM_API = process.env.VITE_PLATFORM_API_TARGET || 'http://localhost:3002'
const proxy = {
  '/api/os': { target: OS_API, changeOrigin: true, rewrite: (p: string) => p.replace(/^\/api\/os/, '/api') },
  '/api': { target: PLATFORM_API, changeOrigin: false },
  '/uploads': { target: PLATFORM_API, changeOrigin: false },
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), utf8ResponseCharset()],
  resolve: {
    alias: {
      // Ilustrações de produto compartilhadas com o site institucional
      '@product-art': path.resolve(__dirname, '../../shared/product-art'),
    },
    dedupe: ['react', 'react-dom'],
  },
  esbuild: {
    charset: 'ascii',
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          charts: ['recharts'],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
    fs: { allow: [path.resolve(__dirname, '../..')] },
    proxy,
  },
  preview: { port: 4173, proxy },
})
