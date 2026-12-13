#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 / Debian 12 VPS for Glyphsig.
# Usually run for you by: deploy/deploy.sh setup root@<host> <domain> <acme-email>
# (it copies this directory to the server and runs this script as root).
#
# Installs Node 24, Caddy (automatic HTTPS), sqlite3; creates the glyphsig user,
# /opt/glyphsig (code), /var/lib/glyphsig (database + backups), /etc/glyphsig.env,
# the systemd service and a nightly backup timer. Idempotent.
set -euo pipefail

DOMAIN="${1:?usage: setup-server.sh <domain> <acme-email>}"
ACME_EMAIL="${2:-}"   # optional; Let's Encrypt expiry notices
[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
export DEBIAN_FRONTEND=noninteractive

# Small boxes (1 GB) cannot run `next build` in RAM alone.
if [ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -lt 1900000 ] && ! swapon --show | grep -q .; then
  echo "==> 2G swapfile (low memory)"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -q vm.swappiness=10 && echo 'vm.swappiness=10' > /etc/sysctl.d/99-glyphsig.conf
fi

echo "==> packages"
apt-get update -qq
apt-get install -y -qq curl ca-certificates gnupg sqlite3 build-essential python3 debian-keyring debian-archive-keyring apt-transport-https >/dev/null

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  echo "==> node 24"
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi

if ! command -v caddy >/dev/null; then
  echo "==> caddy"
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy >/dev/null
fi

echo "==> user and directories"
id glyphsig >/dev/null 2>&1 || useradd --system --create-home --home-dir /opt/glyphsig --shell /bin/bash glyphsig
install -d -o glyphsig -g glyphsig -m 755 /opt/glyphsig /opt/glyphsig/releases
install -d -o glyphsig -g glyphsig -m 700 /var/lib/glyphsig /var/lib/glyphsig/backups

if [ ! -f /etc/glyphsig.env ]; then
  echo "==> /etc/glyphsig.env (edit it: SMTP, Stripe)"
  sed -e "s|https://glyphsig.example.com|https://$DOMAIN|" \
      -e "s|^GLYPHSIG_ADMIN_TOKEN=.*|GLYPHSIG_ADMIN_TOKEN=$(openssl rand -hex 24)|" \
      "$HERE/glyphsig.env.example" > /etc/glyphsig.env
  chown root:glyphsig /etc/glyphsig.env
  chmod 640 /etc/glyphsig.env
fi

echo "==> systemd"
install -m 644 "$HERE/glyphsig.service" /etc/systemd/system/glyphsig.service
install -m 644 "$HERE/glyphsig-backup.service" /etc/systemd/system/glyphsig-backup.service
install -m 644 "$HERE/glyphsig-backup.timer" /etc/systemd/system/glyphsig-backup.timer
install -m 755 "$HERE/backup.sh" /usr/local/bin/glyphsig-backup
install -m 755 "$HERE/glyphsig-admin" /usr/local/bin/glyphsig-admin
systemctl daemon-reload
systemctl enable --now glyphsig-backup.timer >/dev/null
systemctl enable glyphsig.service >/dev/null

echo "==> ssh: keys only"
if [ -s /root/.ssh/authorized_keys ]; then
  printf "PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n" > /etc/ssh/sshd_config.d/00-glyphsig.conf
  sshd -t && systemctl reload ssh
else
  echo "   skipped: no root authorized_keys, password login left on"
fi

echo "==> caddy site"
if [ -n "$ACME_EMAIL" ]; then
  sed -e "s|{DOMAIN}|$DOMAIN|" -e "s|{ACME_EMAIL}|$ACME_EMAIL|" "$HERE/Caddyfile" > /etc/caddy/Caddyfile
else
  sed -e "s|{DOMAIN}|$DOMAIN|" -e '/^{$/,/^}$/d' "$HERE/Caddyfile" > /etc/caddy/Caddyfile
fi
systemctl reload caddy 2>/dev/null || systemctl restart caddy

if command -v ufw >/dev/null; then
  ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
fi

cat <<EOF

Server ready. Next:
  1. Point an A/AAAA record for $DOMAIN at this server.
  2. Edit /etc/glyphsig.env (SMTP for email codes; Stripe keys to charge for grants).
  3. From your machine, in the repo: deploy/deploy.sh root@<this-server>
  Admin on the server: glyphsig-admin list   (codes in console mode: journalctl -u glyphsig)
EOF
