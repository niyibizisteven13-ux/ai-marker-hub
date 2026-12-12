#!/usr/bin/env bash
# One-time setup of the trader site on the VPS. Run it ON the server, from the repository checkout:
#     git pull && bash bwenge-trader/deploy/setup-vps.sh
# Safe to run again. It asks for secrets at the prompt (nothing is echoed or stored anywhere but bwenge-trader/.env, mode 600).
# Options (environment):  DOMAIN=trader.bwenge.space   SKIP_NGINX=1 (when a Cloudflare Tunnel publishes the site instead of nginx)
set -euo pipefail
DOMAIN="${DOMAIN:-trader.bwenge.space}"; PORT=5180
cd "$(dirname "${BASH_SOURCE[0]}")/.."          # bwenge-trader/
SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
say() { printf '\n== %s\n' "$*"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing '$1'. Install it first."; exit 1; }; }

say "Checking the server"
need node; need git; need pm2; [ "${SKIP_NGINX:-}" = "1" ] || need nginx
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' || { echo "Node 20 or newer is required (found $(node -v))."; exit 1; }
if [ "${SKIP_NGINX:-}" != "1" ]; then
  getent hosts "$DOMAIN" >/dev/null || { echo "DNS for $DOMAIN does not exist yet. Add the A record (name 'trader' -> this server's IP), wait a few minutes, then run this again."; exit 1; }
fi

say "Installing and building"
PNPM="npx --yes pnpm@10.28.0"
$PNPM install --frozen-lockfile
$PNPM --filter @bwenge/web build
$PNPM --filter @bwenge/server build

say "Settings file (.env)"
if [ -f .env ]; then
  echo ".env already exists: leaving it as it is."
else
  read -rsp "Twelve Data API key (Enter to skip, demo data only): " TD; echo
  read -rsp "Password to protect the site (Enter for none): " PW; echo
  read -rp  "Email for alerts (Enter to skip): " EM
  KEYS="$(node scripts/vapid.mjs)"
  umask 077
  {
    echo "TWELVEDATA_API_KEY=$TD"
    [ -n "$PW" ] && echo "TRADER_PASSWORD=$PW"
    echo "PUBLIC_URL=https://$DOMAIN"
    echo "$KEYS" | grep -v '^VAPID_SUBJECT'
    echo "VAPID_SUBJECT=mailto:${EM:-admin@bwenge.space}"
    [ -n "$EM" ] && echo "ALERT_EMAIL_TO=$EM"
  } > .env
  echo "Wrote .env (alerts by email also need RESEND_API_KEY or SMTP_* in it; see .env.example)."
fi

if [ "${SKIP_NGINX:-}" != "1" ]; then
  say "Web server (nginx) and certificate"
  CONF="/etc/nginx/conf.d/$DOMAIN.conf"
  if [ ! -d "/etc/letsencrypt/live/$DOMAIN" ]; then
    # Bootstrap on plain HTTP so the certificate can be issued, then swap in the full config.
    $SUDO tee "$CONF" >/dev/null <<NGINX
server {
    listen 80;
    server_name $DOMAIN;
    location / { proxy_pass http://127.0.0.1:$PORT; proxy_set_header Host \$host; proxy_set_header X-Forwarded-For \$remote_addr; proxy_set_header X-Forwarded-Proto \$scheme; }
}
NGINX
    $SUDO nginx -t && $SUDO systemctl reload nginx
    need certbot
    read -rp "Email for certificate notices from Let's Encrypt: " CE
    $SUDO certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$CE" --redirect
  fi
  $SUDO cp deploy/nginx-trader.conf "$CONF"
  $SUDO nginx -t && $SUDO systemctl reload nginx
fi

say "Starting the app"
pm2 startOrReload deploy/ecosystem.config.cjs --update-env
pm2 save
sleep 3

say "Checking"
curl -fsS "http://127.0.0.1:$PORT/healthz" && echo "  <- app is running on port $PORT"
if [ "${SKIP_NGINX:-}" != "1" ]; then curl -fsS "https://$DOMAIN/healthz" && echo "  <- https://$DOMAIN is live"; fi
pm2 logs bwenge-trader --lines 6 --nostream || true
echo; echo "Done. Open https://$DOMAIN"
