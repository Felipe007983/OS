/**
 * Processos do Sistema de Gestão no PM2 (servidor Windows).
 *   pm2 start ecosystem.config.cjs     pm2 list     pm2 logs gestao-api
 * Endereço e e-mail do HTTPS vêm de C:\allianca\config.json (gravado pelo install.ps1).
 */
const fs = require('node:fs');
const path = require('node:path');

const gestao = path.resolve(__dirname, '..', '..');
const data = process.env.ALLIANCA_DATA || 'C:\\allianca';
const cfgFile = path.join(data, 'config.json');
const cfg = fs.existsSync(cfgFile) ? JSON.parse(fs.readFileSync(cfgFile, 'utf8').replace(/^\uFEFF/, '')) : {};
const logs = path.join(data, 'logs');

const node = (name, cwd, script) => ({
  name,
  cwd: path.join(gestao, cwd),
  script,
  env: { NODE_ENV: 'production' },
  node_args: '--max-old-space-size=256',
  max_memory_restart: '300M',
  restart_delay: 5000,
  out_file: path.join(logs, `${name}.out.log`),
  error_file: path.join(logs, `${name}.err.log`),
  time: true,
});

module.exports = {
  apps: [
    node('gestao-api', 'api', 'dist/src/server.js'),
    node('gestao-os', 'api-os', 'dist/server.js'),
    node('gestao-worker', 'api', 'dist/src/worker.js'),
    {
      name: 'caddy',
      script: path.join(data, 'bin', 'caddy.exe'),
      args: ['run', '--config', path.join(__dirname, 'Caddyfile'), '--adapter', 'caddyfile'],
      interpreter: 'none',
      cwd: data,
      env: {
        APP_DOMAIN: cfg.domain || 'alliancasafety.ddns.net',
        ACME_EMAIL: cfg.email || '',
        GESTAO_WEB_DIST: path.join(gestao, 'web', 'dist').replace(/\\/g, '/'),
        XDG_DATA_HOME: path.join(data, 'caddy'),
        XDG_CONFIG_HOME: path.join(data, 'caddy'),
      },
      restart_delay: 5000,
      out_file: path.join(logs, 'caddy.out.log'),
      error_file: path.join(logs, 'caddy.err.log'),
      time: true,
    },
  ],
};
