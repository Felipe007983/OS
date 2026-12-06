process.env.NODE_ENV = 'test';
if (!process.env.TEST_DATABASE_URL) throw new Error('Banco de teste não foi criado pelo global-setup');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.APP_ORIGIN = 'http://localhost:5179';
process.env.UPLOAD_DIR = './.test-uploads';
// Sistema de produção falso (test/fake-oficio.ts) em porta fixa
process.env.OFICIO_API_URL = 'http://127.0.0.1:5599';
process.env.OFICIO_API_KEY = 'chave-de-teste-da-integracao-0123456789abcdef';
process.env.OFICIO_WEBHOOK_SECRET = 'segredo-de-teste-do-webhook-0123456789abcdef';
