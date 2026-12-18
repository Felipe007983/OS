#!/usr/bin/env bash
# Preparação inicial do servidor do SITE INSTITUCIONAL (Ubuntu 22.04/24.04 ou Debian 12). Rodar como root, uma vez:
#   sudo DOMAIN=seudominio.com.br EMAIL=ti@seudominio.com.br bash site/deploy/scripts/install.sh
# O Sistema de Gestão roda em outro servidor (Windows, ver gestao/deploy/windows/README.md); o site só
# precisa do endereço dele em /etc/allianca/build.env (VITE_API_URL) e /etc/allianca/site.env (API_ORIGIN).
# Idempotente: pode ser executado de novo sem apagar dados.
set -euo pipefail

DOMAIN="${DOMAIN:?informe DOMAIN=seudominio.com.br}"
EMAIL="${EMAIL:?informe EMAIL para os avisos do Let’s Encrypt}"
DOMAIN_SED=(-e "s/dominio\.com\.br/${DOMAIN}/g")
ROOT=/opt/allianca/current
DEPLOY="$ROOT/site/deploy"
REPO_DIR="$(cd "$(dirname "$0")/../../.." && pwd)"

echo "==> Pacotes (Node 22, Nginx, certbot)"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
fi
apt-get install -y nodejs nginx certbot rsync

echo "==> Usuário de serviço e pastas"
id allianca >/dev/null 2>&1 || useradd --system --home /opt/allianca --shell /usr/sbin/nologin allianca
install -d -o allianca -g allianca /opt/allianca
install -d -m 750 -o root -g allianca /etc/allianca
install -d /var/www/certbot
if [ "$REPO_DIR" != "$ROOT" ]; then
  install -d "$ROOT"
  rsync -a --delete --exclude node_modules --exclude dist --exclude .git "$REPO_DIR"/ "$ROOT"/
  chown -R allianca:allianca "$ROOT"
fi

echo "==> Arquivos de ambiente em /etc/allianca (só criados se ainda não existirem)"
fill() { # modelo destino
  local src="$1" dst="$2"
  [ -f "$dst" ] && { echo "    mantido: $dst"; return; }
  sed "${DOMAIN_SED[@]}" "$src" > "$dst"
  chown root:allianca "$dst"; chmod 640 "$dst"
  echo "    criado: $dst"
}
fill "$DEPLOY/env/site.env.example" /etc/allianca/site.env
fill "$DEPLOY/env/build.env.example" /etc/allianca/build.env

echo "==> Nginx"
install -m 644 "$DEPLOY/nginx/allianca.conf" /etc/nginx/conf.d/allianca.conf
install -d /etc/nginx/snippets
install -m 644 "$DEPLOY"/nginx/snippets/*.conf /etc/nginx/snippets/
sed "${DOMAIN_SED[@]}" "$DEPLOY/nginx/sites/dominio.com.br.conf" > "/etc/nginx/sites-available/${DOMAIN}.conf"
ln -sf "/etc/nginx/sites-available/${DOMAIN}.conf" "/etc/nginx/sites-enabled/${DOMAIN}.conf"
rm -f /etc/nginx/sites-enabled/default

echo "==> Certificado HTTPS (Let's Encrypt)"
if [ ! -d "/etc/letsencrypt/live/${DOMAIN}" ]; then
  # O bloco 443 precisa do certificado: sobe só a porta 80 para a validação
  install -d /etc/nginx/allianca-bootstrap
  cat > /etc/nginx/allianca-bootstrap/acme.conf <<ACME
server { listen 80 default_server; server_name _; location ^~ /.well-known/acme-challenge/ { root /var/www/certbot; } location / { return 404; } }
ACME
  mv /etc/nginx/sites-enabled /etc/nginx/sites-enabled.off
  mkdir /etc/nginx/sites-enabled && ln -s /etc/nginx/allianca-bootstrap/acme.conf /etc/nginx/sites-enabled/acme.conf
  systemctl restart nginx
  certbot certonly --webroot -w /var/www/certbot -n --agree-tos -m "$EMAIL" -d "$DOMAIN" -d "www.${DOMAIN}"
  rm -rf /etc/nginx/sites-enabled && mv /etc/nginx/sites-enabled.off /etc/nginx/sites-enabled
fi
# Renovação automática: o timer do certbot já roda; o Nginx recarrega após renovar
install -d /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nsystemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh

echo "==> Serviço (systemd: sobe sozinho após reiniciar o servidor)"
install -m 644 "$DEPLOY/systemd/allianca-site.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable nginx allianca-site

cat <<MSG

Pronto. Próximos passos:
  1. Confira em /etc/allianca/build.env (VITE_API_URL) e /etc/allianca/site.env (API_ORIGIN)
     o endereço do Sistema de Gestão, e no servidor da gestão SITE_ORIGIN=https://${DOMAIN} (gestao\\api\\.env).
  2. Publique: sudo bash ${DEPLOY}/scripts/deploy.sh
MSG
