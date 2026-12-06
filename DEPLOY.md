# Publicação no servidor

Um servidor Linux (Ubuntu 22.04/24.04 ou Debian 12) com Nginx na frente de quatro processos Node, todos ouvindo só em `127.0.0.1`.

```
                   ┌──────────────────────────── Nginx :80 → :443 (HTTPS) ───────────────────────────┐
 dominio.com.br    │ /                → 127.0.0.1:4000  allianca-site          (site institucional)  │
                   │ /api/public/, /uploads/ → 127.0.0.1:3002                                         │
 app.dominio.com.br│ /                → gestao/web/dist (arquivos estáticos, rotas do React)          │
                   │ /api/os/         → 127.0.0.1:3001  allianca-gestao-os     (Ordens de Serviço)    │
                   │ /api/, /uploads/ → 127.0.0.1:3002  allianca-gestao-api    (login, estoque, …)    │
                   └──────────────────────────────────────────────────────────────────────────────────┘
                                          allianca-gestao-worker  (sincroniza Estoque ↔ OS)
                                          PostgreSQL 127.0.0.1:5432 (bancos allianca e oficio_os)
```

| Arquivo | Para quê |
|---|---|
| `deploy/nginx/allianca.conf` | upstreams, mapa de WebSocket, limite de tentativas de login |
| `deploy/nginx/sites/*.conf` | um bloco por domínio: redirecionamento HTTP→HTTPS, `www`→domínio, rotas |
| `deploy/nginx/snippets/*.conf` | TLS, cabeçalhos de segurança (HSTS, CSP, X-Frame-Options…), repasse ao Node |
| `deploy/systemd/*.service` | um serviço por processo, com reinício automático e isolamento |
| `deploy/systemd/allianca.target` | agrupa os serviços: `systemctl restart allianca.target` |
| `deploy/env/*.env.example` | modelos de `/etc/allianca/*.env` (o da API de OS é `gestao/api-os/.env.example`) |
| `deploy/scripts/install.sh` | preparação inicial do servidor (uma vez) |
| `deploy/scripts/deploy.sh` | build, migrations e reinício: tudo, só o site ou só a gestão |

## 1. DNS

Aponte `dominio.com.br`, `www.dominio.com.br` e `app.dominio.com.br` (registros A/AAAA) para o IP do servidor. Libere no firewall só as portas 22, 80 e 443:

```bash
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable
```

## 2. Instalação (uma vez)

```bash
sudo git clone <repositório> /opt/allianca/current
cd /opt/allianca/current
sudo DOMAIN=dominio.com.br EMAIL=ti@dominio.com.br bash deploy/scripts/install.sh
```

O script instala Node 22, Nginx, PostgreSQL e certbot; cria o usuário de serviço `allianca`, os bancos, os arquivos de ambiente em `/etc/allianca/` (com senhas e chaves aleatórias), a configuração do Nginx com o seu domínio, os certificados HTTPS e os serviços systemd habilitados para iniciar com o servidor. Pode ser executado de novo: não sobrescreve arquivos de ambiente nem dados.

Antes da primeira publicação, complete os ambientes:

- `/etc/allianca/gestao-api.env`: `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`, `SEED_ADMIN_PASSWORD` (primeiro administrador; a troca de senha é obrigatória no primeiro acesso).
- `/etc/allianca/gestao-os.env`: `SEED_COMPANY_NAME` e `SEED_ADMIN_*` no primeiro deploy; depois `INTEGRATION_COMPANY_ID`, `SSO_COMPANY_ID` (o `companies.id` criado) e `INTEGRATION_USER_EMAIL`.

## 3. Publicação

```bash
sudo bash /opt/allianca/current/deploy/scripts/deploy.sh          # os dois sistemas
sudo bash /opt/allianca/current/deploy/scripts/deploy.sh site     # só o site
sudo bash /opt/allianca/current/deploy/scripts/deploy.sh gestao   # só o Sistema de Gestão
```

Cada execução atualiza o código (`git pull`), instala dependências, gera os builds, aplica as migrations (`prisma migrate deploy` na plataforma, `prisma db push` nas OS), roda os seeds (só criam o que falta), reinicia os serviços do sistema publicado, valida e recarrega o Nginx e testa os `health` internos. Publicar o site não reinicia a gestão e vice-versa.

## Operação

```bash
systemctl status 'allianca-*'                 # situação dos serviços
journalctl -u allianca-gestao-api -f          # logs (troque o nome do serviço)
sudo systemctl restart allianca.target        # reinicia tudo
sudo nginx -t && sudo systemctl reload nginx  # após mudar a configuração do Nginx
sudo certbot renew --dry-run                  # testa a renovação dos certificados
```

- **Reinício do servidor:** Nginx, PostgreSQL e os quatro serviços estão habilitados (`systemctl enable`) e sobem sozinhos; se um processo cair, o systemd o reinicia em 3 segundos.
- **Certificados:** o timer do certbot renova automaticamente e o gancho em `/etc/letsencrypt/renewal-hooks/deploy/` recarrega o Nginx.
- **Backup:** bancos `allianca` e `oficio_os` (`pg_dump`) e a pasta de fotos `/var/lib/allianca/uploads`.
- **Segurança:** as portas 3001, 3002, 4000 e 5432 ficam só em `127.0.0.1`. Cookies de sessão `__Host-` com `Secure`, `HttpOnly` e `SameSite=Strict`; CSRF por origem; limites de tentativa de login no Nginx e nas APIs; CSP no site e na gestão.
- **WebSocket:** o repasse já trata `Upgrade`/`Connection`, para quando algum módulo precisar.

## Verificação rápida após publicar

| Teste | Esperado |
|---|---|
| `curl -I http://dominio.com.br` | `301` para `https://dominio.com.br/` |
| `https://dominio.com.br/produtos` | catálogo com produtos da gestão |
| `https://app.dominio.com.br/estoque` | tela de login; após entrar, painel do estoque |
| `https://app.dominio.com.br/ordens-servico` | mesma sessão, sem novo login |
| `curl https://app.dominio.com.br/api/os/health` | `{"status":"ok",…}` |
| `curl https://dominio.com.br/api/auth/me` | `404` (rotas internas não passam pelo domínio do site) |
