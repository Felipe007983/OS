#!/usr/bin/env bash
# Publica (ou atualiza) o site institucional. Rodar como root:
#   sudo bash /opt/allianca/current/site/deploy/scripts/deploy.sh
# O Sistema de Gestão é publicado à parte, no servidor Windows (gestao/deploy/windows/deploy.ps1).
set -euo pipefail

ROOT=/opt/allianca/current
cd "$ROOT"

if [ -d .git ]; then
  echo "==> Atualizando o código"
  sudo -u allianca git pull --ff-only
fi

set -a; . /etc/allianca/build.env; set +a
echo "==> Site institucional (gestão em ${VITE_API_URL:-mesmo endereço})"
sudo -u allianca -H env VITE_API_URL="${VITE_API_URL:-}" VITE_APP_URL="${VITE_APP_URL:-}" \
  bash -c 'cd site && npm ci --include=dev --no-audit --no-fund && npm run build'
systemctl restart allianca-site

nginx -t && systemctl reload nginx

echo "==> Verificação"
sleep 2
curl -fsS -o /dev/null -w "%{http_code}  http://127.0.0.1:4000/healthz\n" http://127.0.0.1:4000/healthz || echo "FALHOU  /healthz"
systemctl --no-pager --lines=0 status allianca-site | grep -E '●|Active:' || true
