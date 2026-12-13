#!/usr/bin/env bash
# First time, prepare the server (Ubuntu 24.04 / Debian 12, as root):
#   deploy/deploy.sh setup root@203.0.113.7 glyphsig.example.com you@example.com
# Then ship the committed HEAD:
#   deploy/deploy.sh root@203.0.113.7
# Builds on the server (better-sqlite3 is native), switches the `current`
# symlink, restarts, health-checks, and rolls back if the check fails.
# Keeps the last 3 releases.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

if [ "${1:-}" = "setup" ]; then
  HOST="${2:?usage: deploy/deploy.sh setup <user@host> <domain> [acme-email]}"
  tar -czf - deploy | ssh "$HOST" "rm -rf /root/glyphsig-deploy && mkdir -p /root/glyphsig-deploy && tar -xzf - -C /root/glyphsig-deploy --strip-components=1"
  ssh "$HOST" bash /root/glyphsig-deploy/setup-server.sh "${3:?domain}" "${4:-}"
  exit 0
fi

HOST="${1:?usage: deploy/deploy.sh <user@host>  |  deploy/deploy.sh setup <user@host> <domain> <email>}"
[ -z "$(git status --porcelain --untracked-files=no)" ] || echo "warning: uncommitted changes are not deployed" >&2
REV="$(git rev-parse --short HEAD)"
REL="/opt/glyphsig/releases/$(date +%Y%m%d%H%M%S)-$REV"
echo "==> deploying $REV to $HOST:$REL"

git archive --format=tar HEAD | ssh "$HOST" "install -d -o glyphsig -g glyphsig '$REL' && tar -x -C '$REL' && chown -R glyphsig:glyphsig '$REL'"

ssh "$HOST" bash -s -- "$REL" <<'REMOTE'
set -euo pipefail
REL="$1"
PREV="$(readlink -f /opt/glyphsig/current 2>/dev/null || true)"
echo "==> install and build"
runuser -u glyphsig -- bash -c "cd '$REL' && npm ci --no-audit --no-fund --loglevel=error && npm run build --silent" >/dev/null
ln -sfn "$REL" /opt/glyphsig/current.new && mv -Tf /opt/glyphsig/current.new /opt/glyphsig/current
systemctl restart glyphsig
echo "==> health check"
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:3000/api/config >/dev/null 2>&1; then
    echo "==> live: $(basename "$REL")"
    ls -1dt /opt/glyphsig/releases/*/ | tail -n +4 | xargs -r rm -rf
    exit 0
  fi
  sleep 1
done
echo "!! health check failed; journal:" >&2
journalctl -u glyphsig -n 30 --no-pager >&2 || true
if [ -n "$PREV" ] && [ -d "$PREV" ]; then
  echo "!! rolling back to $(basename "$PREV")" >&2
  ln -sfn "$PREV" /opt/glyphsig/current && systemctl restart glyphsig
fi
exit 1
REMOTE
