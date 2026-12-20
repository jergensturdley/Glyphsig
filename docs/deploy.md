# Deploy to a VPS

`deploy/` targets a fresh Ubuntu 24.04 or Debian 12 server (2 GB RAM or more,
since it builds on the box): Node 24, Caddy for HTTPS, systemd, nightly
SQLite backups.

```bash
# once: installs everything and writes /etc/glyphsig.env with a random admin token
deploy/deploy.sh setup root@203.0.113.7 glyphsig.example.com you@example.com
# point DNS at the server, edit /etc/glyphsig.env (SMTP, Stripe), then ship HEAD:
deploy/deploy.sh root@203.0.113.7
```

Each deploy builds into a new release directory, switches `current`,
restarts, health-checks `/api/config`, and rolls back automatically if the
check fails. The last three releases are kept.

On the server:

- `glyphsig-admin list` (or any admin command) runs with the service's settings
- `journalctl -u glyphsig -f` shows logs, and the codes in `console` mode
- backups: `/var/lib/glyphsig/backups`, 14 kept, integrity-checked. Copy them
  off the box too.

Settings for `/etc/glyphsig.env` are listed in
[`deploy/glyphsig.env.example`](../deploy/glyphsig.env.example) and
[self-hosting.md](self-hosting.md).
