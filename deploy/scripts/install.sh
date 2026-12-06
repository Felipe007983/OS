#!/usr/bin/env bash
# Preparação inicial do servidor (Ubuntu 22.04/24.04 ou Debian 12). Rodar como root, uma vez:
#   sudo DOMAIN=seudominio.com.br EMAIL=ti@seudominio.com.br bash deploy/scripts/install.sh
# Idempotente: pode ser executado de novo sem apagar dados.
set -euo pipefail

DOMAIN="${DOMAIN:?informe DOMAIN=seudominio.com.br}"
EMAIL="${EMAIL:?informe EMAIL para os avisos do Let’s Encrypt}"
APP_DOMAIN="app.${DOMAIN}"
ROOT=/opt/allianca/current
REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"

echo "==> Pacotes (Node 22, Nginx, PostgreSQL, certbot)"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
fi
apt-get install -y nodejs nginx postgresql certbot openssl rsync

echo "==> Usuário de serviço e pastas"
id allianca >/dev/null 2>&1 || useradd --system --home /opt/allianca --shell /usr/sbin/nologin allianca
install -d -o allianca -g allianca /opt/allianca /var/lib/allianca /var/lib/allianca/uploads
install -d -m 750 -o root -g allianca /etc/allianca
install -d /var/www/certbot
if [ "$REPO_DIR" != "$ROOT" ]; then
  install -d "$ROOT"
  rsync -a --delete --exclude node_modules --exclude dist --exclude .git "$REPO_DIR"/ "$ROOT"/
  chown -R allianca:allianca "$ROOT"
fi

echo "==> Bancos de dados (allianca = plataforma/estoque, oficio_os = ordens de serviço)"
if [ ! -f /etc/allianca/.db-password ]; then
  openssl rand -hex 24 > /etc/allianca/.db-password
  chmod 600 /etc/allianca/.db-password
fi
DB_PASS="$(cat /etc/allianca/.db-password)"
sudo -u postgres psql -v ON_ERROR_STOP=1 -tc "SELECT 1 FROM pg_roles WHERE rolname='allianca'" | grep -q 1 \
  || sudo -u postgres psql -v ON_ERROR_STOP=1 -c "CREATE ROLE allianca LOGIN PASSWORD '${DB_PASS}'"
for db in allianca oficio_os; do
  sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='${db}'" | grep -q 1 \
    || sudo -u postgres createdb -O allianca -E UTF8 "$db"
done

echo "==> Arquivos de ambiente em /etc/allianca (só criados se ainda não existirem)"
fill() { # modelo destino
  local src="$1" dst="$2"
  [ -f "$dst" ] && { echo "    mantido: $dst"; return; }
  sed -e "s/dominio\.com\.br/${DOMAIN}/g" -e "s/SENHA_DO_BANCO/${DB_PASS}/g" "$src" > "$dst"
  chown root:allianca "$dst"; chmod 640 "$dst"
  echo "    criado: $dst"
}
fill "$ROOT/deploy/env/gestao-api.env.example" /etc/allianca/gestao-api.env
fill "$ROOT/deploy/env/site.env.example" /etc/allianca/site.env
fill "$ROOT/deploy/env/build.env.example" /etc/allianca/build.env
if [ ! -f /etc/allianca/gestao-os.env ]; then
  sed -e "s/dominio\.com\.br/${DOMAIN}/g" \
      -e "s#postgresql://gestao:SENHA@127.0.0.1:5432/oficio_os#postgresql://allianca:${DB_PASS}@127.0.0.1:5432/oficio_os#g" \
      "$ROOT/gestao/api-os/.env.example" > /etc/allianca/gestao-os.env
  # Segredos gerados aqui; a chave e o segredo da integração são os mesmos nos dois lados
  KEY="$(openssl rand -hex 32)"; HOOK="$(openssl rand -hex 32)"
  sed -i -e "s/^JWT_SECRET=.*/JWT_SECRET=\"$(openssl rand -hex 32)\"/" \
         -e "s/^INTEGRATION_API_KEY=.*/INTEGRATION_API_KEY=${KEY}/" \
         -e "s/^PLATFORM_WEBHOOK_SECRET=.*/PLATFORM_WEBHOOK_SECRET=${HOOK}/" /etc/allianca/gestao-os.env
  grep -q '^HOST=' /etc/allianca/gestao-os.env || echo 'HOST=127.0.0.1' >> /etc/allianca/gestao-os.env
  sed -i -e "s/^OFICIO_API_KEY=.*/OFICIO_API_KEY=${KEY}/" \
         -e "s/^OFICIO_WEBHOOK_SECRET=.*/OFICIO_WEBHOOK_SECRET=${HOOK}/" /etc/allianca/gestao-api.env
  chown root:allianca /etc/allianca/gestao-os.env; chmod 640 /etc/allianca/gestao-os.env
  echo "    criado: /etc/allianca/gestao-os.env"
fi

echo "==> Nginx"
install -m 644 "$ROOT/deploy/nginx/allianca.conf" /etc/nginx/conf.d/allianca.conf
install -d /etc/nginx/snippets
install -m 644 "$ROOT"/deploy/nginx/snippets/*.conf /etc/nginx/snippets/
for site in dominio.com.br app.dominio.com.br; do
  target="${site/dominio.com.br/$DOMAIN}"
  sed "s/dominio\.com\.br/${DOMAIN}/g" "$ROOT/deploy/nginx/sites/${site}.conf" > "/etc/nginx/sites-available/${target}.conf"
  ln -sf "/etc/nginx/sites-available/${target}.conf" "/etc/nginx/sites-enabled/${target}.conf"
done
rm -f /etc/nginx/sites-enabled/default

echo "==> Certificados HTTPS (Let's Encrypt)"
if [ ! -d "/etc/letsencrypt/live/${DOMAIN}" ] || [ ! -d "/etc/letsencrypt/live/${APP_DOMAIN}" ]; then
  # Os blocos 443 precisam dos certificados: sobe só a porta 80 para a validação
  install -d /etc/nginx/allianca-bootstrap
  cat > /etc/nginx/allianca-bootstrap/acme.conf <<ACME
server { listen 80 default_server; server_name _; location ^~ /.well-known/acme-challenge/ { root /var/www/certbot; } location / { return 404; } }
ACME
  mv /etc/nginx/sites-enabled /etc/nginx/sites-enabled.off
  mkdir /etc/nginx/sites-enabled && ln -s /etc/nginx/allianca-bootstrap/acme.conf /etc/nginx/sites-enabled/acme.conf
  systemctl restart nginx
  certbot certonly --webroot -w /var/www/certbot -n --agree-tos -m "$EMAIL" -d "$DOMAIN" -d "www.${DOMAIN}"
  certbot certonly --webroot -w /var/www/certbot -n --agree-tos -m "$EMAIL" -d "$APP_DOMAIN"
  rm -rf /etc/nginx/sites-enabled && mv /etc/nginx/sites-enabled.off /etc/nginx/sites-enabled
fi
# Renovação automática: o timer do certbot já roda; o Nginx recarrega após renovar
install -d /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nsystemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh

echo "==> Serviços (systemd: sobem sozinhos após reiniciar o servidor)"
install -m 644 "$ROOT"/deploy/systemd/*.service "$ROOT"/deploy/systemd/allianca.target /etc/systemd/system/
systemctl daemon-reload
systemctl enable nginx postgresql allianca.target \
  allianca-site allianca-gestao-api allianca-gestao-os allianca-gestao-worker

cat <<MSG

Pronto. Próximos passos:
  1. Revise /etc/allianca/gestao-api.env e /etc/allianca/gestao-os.env:
     administrador inicial (SEED_*), SSO_COMPANY_ID/INTEGRATION_COMPANY_ID e INTEGRATION_USER_EMAIL.
  2. Publique: sudo bash ${ROOT}/deploy/scripts/deploy.sh
MSG
