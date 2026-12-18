# Publicação

Os dois sistemas são publicados **separados, em servidores diferentes**:

| Sistema | Servidor | Guia |
|---|---|---|
| **Sistema de Gestão** (Estoque + Ordens de Serviço) | Windows, `https://alliancasafety.ddns.net` | **[gestao/deploy/windows/README.md](./gestao/deploy/windows/README.md)** |
| **Site institucional** | Linux com Nginx (ou qualquer hospedagem de arquivos estáticos) | abaixo |

A única ligação entre eles: o navegador de quem visita o site busca o catálogo, as fotos e registra os
pedidos de orçamento direto na gestão (`/api/public/*` e `/uploads/*`). Para isso:

- no **build do site**: `VITE_API_URL=https://alliancasafety.ddns.net` (e `VITE_APP_URL` para o link "Área da equipe");
- no **servidor do site**: `API_ORIGIN=https://alliancasafety.ddns.net` (liberado na CSP do `server.mjs`);
- na **gestão**: `SITE_ORIGIN=https://endereco-do-site` em `gestao\api\.env` (CORS só nas rotas públicas).

Se a gestão estiver fora do ar, o site continua funcionando com o catálogo embutido e o orçamento pelo WhatsApp.

## Site institucional em um servidor Linux

Ubuntu 22.04/24.04 ou Debian 12, Nginx na frente do `site/server.mjs` (porta 4000 só em `127.0.0.1`).

| Arquivo | Para quê |
|---|---|
| `site/deploy/nginx/allianca.conf` | upstream do site e mapa de WebSocket |
| `site/deploy/nginx/sites/dominio.com.br.conf` | HTTP→HTTPS, `www`→domínio, repasse ao Node |
| `site/deploy/nginx/snippets/*.conf` | TLS, cabeçalhos de segurança, repasse |
| `site/deploy/systemd/allianca-site.service` | serviço com reinício automático e isolamento |
| `site/deploy/env/*.env.example` | modelos de `/etc/allianca/build.env` e `/etc/allianca/site.env` |
| `site/deploy/scripts/install.sh` / `deploy.sh` | preparação inicial (uma vez) e publicação |

1. **DNS:** aponte `dominio.com.br` e `www.dominio.com.br` para o servidor; libere só 22, 80 e 443
   (`sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable`).
2. **Instalação:**

   ```bash
   sudo git clone <repositório> /opt/allianca/current
   cd /opt/allianca/current
   sudo DOMAIN=dominio.com.br EMAIL=ti@dominio.com.br bash site/deploy/scripts/install.sh
   ```

   Instala Node 22, Nginx e certbot, cria `/etc/allianca/build.env` e `site.env` (confira o endereço da gestão),
   o certificado HTTPS e o serviço `allianca-site`.
3. **Publicação:** `sudo bash /opt/allianca/current/site/deploy/scripts/deploy.sh`

Operação: `systemctl status allianca-site`, `journalctl -u allianca-site -f`, `sudo certbot renew --dry-run`.

### Sem servidor próprio

O site é estático: `cd site && VITE_API_URL=https://alliancasafety.ddns.net npm run build` gera `site/dist`,
que pode ir para qualquer hospedagem (com as rotas caindo no `index.html`). Nesse caso a CSP do `server.mjs`
não se aplica; configure os cabeçalhos na hospedagem, liberando `https://alliancasafety.ddns.net` em
`connect-src` e `img-src`.

## Verificação rápida

| Teste | Esperado |
|---|---|
| `https://dominio.com.br/produtos` | catálogo com produtos e fotos da gestão |
| Orçamento enviado pelo site | aparece em Gestão → Comercial → Orçamentos do site |
| `https://alliancasafety.ddns.net/ordens-servico` | login da gestão; mesma sessão do estoque |
