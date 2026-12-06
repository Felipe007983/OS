#!/usr/bin/env bash
# Publica (ou atualiza) os dois sistemas no servidor. Rodar como root:
#   sudo bash /opt/allianca/current/deploy/scripts/deploy.sh            # tudo
#   sudo bash /opt/allianca/current/deploy/scripts/deploy.sh site       # só o site institucional
#   sudo bash /opt/allianca/current/deploy/scripts/deploy.sh gestao     # só o Sistema de Gestão
# Os sistemas são independentes: publicar um não reinicia o outro.
set -euo pipefail

ROOT=/opt/allianca/current
TARGET="${1:-all}"
cd "$ROOT"

if [ -d .git ]; then
  echo "==> Atualizando o código"
  sudo -u allianca git pull --ff-only
fi

set -a; . /etc/allianca/build.env; set +a
as_app() { sudo -u allianca -H env "$@"; }

deploy_site() {
  echo "==> Site institucional"
  # O site importa as ilustrações de shared/product-art
  as_app VITE_APP_URL="$APP_URL" bash -c 'cd site && npm ci --include=dev --no-audit --no-fund && npm run build'
  systemctl restart allianca-site
}

deploy_gestao() {
  echo "==> Sistema de Gestão: API da plataforma (estoque) — migrations e seed idempotente"
  as_app bash -c 'set -a; . /etc/allianca/gestao-api.env; set +a; export NODE_ENV=production
    cd gestao/api && npm ci --include=dev --no-audit --no-fund && npm run build && npx prisma migrate deploy && npm run seed'

  echo "==> Sistema de Gestão: API de Ordens de Serviço — schema e seed idempotente"
  as_app bash -c 'set -a; . /etc/allianca/gestao-os.env; set +a; export NODE_ENV=production
    cd gestao/api-os && npm ci --include=dev --no-audit --no-fund && npm run build && npx prisma db push --skip-generate && npx tsx prisma/seed.ts'

  echo "==> Sistema de Gestão: front-end"
  as_app VITE_SITE_URL="$SITE_URL" bash -c 'cd gestao/web && npm ci --include=dev --no-audit --no-fund && npm run build'

  systemctl restart allianca-gestao-api allianca-gestao-os
  systemctl restart allianca-gestao-worker
}

case "$TARGET" in
  site) deploy_site ;;
  gestao) deploy_gestao ;;
  all) deploy_gestao; deploy_site ;;
  *) echo "uso: deploy.sh [all|site|gestao]"; exit 1 ;;
esac

nginx -t && systemctl reload nginx

echo "==> Verificação"
sleep 2
check() { curl -fsS -o /dev/null -w "%{http_code}  $1\n" "$1" || echo "FALHOU  $1"; }
[ "$TARGET" != gestao ] && check http://127.0.0.1:4000/healthz
if [ "$TARGET" != site ]; then
  check http://127.0.0.1:3002/api/health
  check http://127.0.0.1:3001/api/health
fi
systemctl --no-pager --lines=0 status allianca.target 'allianca-*' | grep -E '●|Active:' || true
