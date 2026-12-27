#!/usr/bin/env bash
# One-time setup of the trader site on the VPS. Run it ON the server, from the repository checkout:
#     git pull && bash bwenge-trader/deploy/setup-vps.sh
# Safe to run again. Secrets are asked for at the prompt and go only into bwenge-trader/.env (mode 600).
# It uses systemd for the app, and Caddy (preferred) or nginx for HTTPS, whichever the server already has.
# To move to your own domain, once its DNS points here:
#     DOMAIN=fidxtrade.com bash bwenge-trader/deploy/setup-vps.sh
# The old address keeps working and sends people to the new one. After that, run it without DOMAIN: it reads the address from .env.
# Options (environment):  DOMAIN=fidxtrade.com   SKIP_PROXY=1 (a tunnel or another proxy publishes the site)   USE_PM2=1 (PM2 instead of systemd)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."          # bwenge-trader/
APP_DIR="$(pwd)"
SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
ASKED="${DOMAIN:-}"; PORT=5180
NOW="$($SUDO sed -n 's#^PUBLIC_URL=https://\([A-Za-z0-9.-]*\).*#\1#p' .env 2>/dev/null | tail -1 || true)"
DOMAIN="${ASKED:-${NOW:-trader.bwenge.space}}"
case "$DOMAIN" in *[!A-Za-z0-9.-]*|"") echo "'$DOMAIN' is not a domain name."; exit 1;; esac
say() { printf '\n== %s\n' "$*"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing '$1'. Install it first."; exit 1; }; }
[ "${SKIP_NGINX:-}" = "1" ] && SKIP_PROXY=1

say "Checking the server"
need node; need git; need curl
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' || { echo "Node 20 or newer is required (found $(node -v))."; exit 1; }
PROXY=""; if [ "${SKIP_PROXY:-}" != "1" ]; then
  if command -v caddy >/dev/null 2>&1; then PROXY=caddy; elif command -v nginx >/dev/null 2>&1; then PROXY=nginx; else echo "No Caddy or nginx found. Install one, or run with SKIP_PROXY=1 if something else publishes the site."; exit 1; fi
  getent hosts "$DOMAIN" >/dev/null || { echo "DNS for $DOMAIN does not exist yet. Add an A record (-> this server's IP), wait a few minutes, then run this again."; exit 1; }
  WWW=""; case "$DOMAIN" in *.*.*) ;; *) getent hosts "www.$DOMAIN" >/dev/null && WWW="www.$DOMAIN";; esac   # www only for a bare domain that has it in DNS
  echo "Proxy: $PROXY. DNS for $DOMAIN: $(getent hosts "$DOMAIN" | awk '{print $1}' | head -1)"
fi

say "Installing and building"
PNPM="npx --yes pnpm@10.28.0"
$PNPM install --frozen-lockfile
$PNPM --filter @bwenge/web build
$PNPM --filter @bwenge/server build

say "Settings file (.env)"
if [ -f .env ]; then
  if [ -n "$ASKED" ] && [ "$ASKED" != "$NOW" ]; then
    $SUDO cp -p .env ".env.bak-$(date +%Y%m%d%H%M%S)"
    if $SUDO grep -q '^PUBLIC_URL=' .env; then $SUDO sed -i "s#^PUBLIC_URL=.*#PUBLIC_URL=https://$DOMAIN#" .env; else echo "PUBLIC_URL=https://$DOMAIN" | $SUDO tee -a .env >/dev/null; fi
    # A sender or a sign-in address written for the old domain gives way to the one that follows the new domain.
    $SUDO sed -i -e 's/^ALERT_EMAIL_FROM=\(.*@bwenge\.space.*\)$/# ALERT_EMAIL_FROM=\1/' .env
    echo "The site's address is now https://$DOMAIN (the old .env is kept next to it)."
  else echo ".env already exists: leaving it as it is."; fi
else
  read -rsp "Password to protect the site (Enter for none): " PW; echo
  read -rp  "Email for alerts (Enter to skip): " EM
  KEYS="$(node scripts/vapid.mjs)"
  umask 077
  {
    [ -n "$PW" ] && echo "TRADER_PASSWORD=$PW"
    echo "PUBLIC_URL=https://$DOMAIN"
    echo "$KEYS" | grep -v '^VAPID_SUBJECT'
    echo "VAPID_SUBJECT=mailto:${EM:-admin@bwenge.space}"
    [ -n "$EM" ] && echo "ALERT_EMAIL_TO=$EM"
  } > .env
  echo "Wrote .env (alerts by email also need RESEND_API_KEY or SMTP_* in it; see .env.example)."
fi
mkdir -p data

if [ "${USE_PM2:-}" = "1" ]; then
  say "Starting the app (PM2)"
  need pm2; pm2 startOrReload deploy/ecosystem.config.cjs --update-env; pm2 save
else
  say "Starting the app (systemd)"
  NODE_BIN="$(command -v node)"; RUN_USER=root
  # A node installed under /root (nvm) cannot be run by another user; otherwise use a locked-down service account.
  case "$NODE_BIN" in /root/*) echo "node is under /root, so the service runs as root.";; *) id bwtrader >/dev/null 2>&1 || $SUDO useradd --system --no-create-home --shell /usr/sbin/nologin bwtrader; RUN_USER=bwtrader; $SUDO chown -R bwtrader:bwtrader data; $SUDO chown bwtrader:bwtrader .env;; esac
  sed -e "s#__DIR__#$APP_DIR#" -e "s#__NODE__#$NODE_BIN#" -e "s#__USER__#$RUN_USER#" deploy/bwenge-trader.service | $SUDO tee /etc/systemd/system/bwenge-trader.service >/dev/null
  $SUDO systemctl daemon-reload; $SUDO systemctl enable bwenge-trader >/dev/null 2>&1; $SUDO systemctl restart bwenge-trader
fi

if [ "$PROXY" = "caddy" ]; then
  say "HTTPS with Caddy"
  CF=/etc/caddy/Caddyfile
  if $SUDO grep -q "^$DOMAIN" "$CF" 2>/dev/null; then echo "$DOMAIN is already in $CF."; else
    $SUDO cp "$CF" "$CF.bak-$(date +%Y%m%d%H%M%S)"; { echo; sed -e "s/^trader\.bwenge\.space {/$DOMAIN${WWW:+, $WWW} {/" -e "s/trader\.bwenge\.space/$DOMAIN/" deploy/Caddyfile.snippet; } | $SUDO tee -a "$CF" >/dev/null
  fi
  $SUDO caddy validate --config "$CF" --adapter caddyfile >/dev/null && $SUDO systemctl reload caddy
elif [ "$PROXY" = "nginx" ]; then
  say "HTTPS with nginx and certbot"
  CONF="/etc/nginx/conf.d/$DOMAIN.conf"
  if [ ! -d "/etc/letsencrypt/live/$DOMAIN" ]; then
    $SUDO tee "$CONF" >/dev/null <<NGINX
server {
    listen 80;
    server_name $DOMAIN${WWW:+ $WWW};
    location / { proxy_pass http://127.0.0.1:$PORT; proxy_set_header Host \$host; proxy_set_header X-Forwarded-For \$remote_addr; proxy_set_header X-Forwarded-Proto \$scheme; }
}
NGINX
    $SUDO nginx -t && $SUDO systemctl reload nginx
    need certbot
    read -rp "Email for certificate notices from Let's Encrypt: " CE
    $SUDO certbot --nginx -d "$DOMAIN" ${WWW:+-d "$WWW"} --non-interactive --agree-tos -m "$CE" --redirect
  fi
  sed -e "s/server_name trader\.bwenge\.space;/server_name $DOMAIN${WWW:+ $WWW};/" -e "s/trader\.bwenge\.space/$DOMAIN/g" deploy/nginx-trader.conf | $SUDO tee "$CONF" >/dev/null
  $SUDO nginx -t && $SUDO systemctl reload nginx
fi

say "Checking"
sleep 3
curl -fsS "http://127.0.0.1:$PORT/healthz" && echo "  <- the app is running on port $PORT"
if [ -n "$PROXY" ]; then
  for i in 1 2 3 4 5 6; do if curl -fsS --max-time 15 "https://$DOMAIN/healthz" >/dev/null 2>&1; then echo "https://$DOMAIN is live"; break; fi; echo "waiting for the HTTPS certificate ($i/6)..."; sleep 10; done
fi
[ "${USE_PM2:-}" = "1" ] && pm2 logs bwenge-trader --lines 6 --nostream || $SUDO journalctl -u bwenge-trader -n 8 --no-pager || true
echo; echo "Done. Open https://$DOMAIN"
if [ -n "$ASKED" ] && [ "$ASKED" != "$NOW" ]; then echo "One more step, for signing in with Bwenge: set TRADER_URL=https://$DOMAIN in the main site's .env and restart it."; fi
