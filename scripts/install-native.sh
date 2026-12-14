#!/usr/bin/env bash
set -Eeuo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Run this installer as root." >&2
  exit 1
fi

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR=/opt/smb-manager
STATE_DIR=/opt/smbkdv/state
ENV_FILE=/opt/smbkdv/.env

if [[ ! -s "$ENV_FILE" ]] || ! grep -q '^ADMIN_TOKEN=.' "$ENV_FILE"; then
  echo "Missing /opt/smbkdv/.env with ADMIN_TOKEN; create the OS admin environment first." >&2
  exit 1
fi

if command -v docker >/dev/null 2>&1 && docker inspect --format='{{.State.Running}}' smb-manager 2>/dev/null | grep -qx true; then
  echo "A running smb-manager container was detected. Stop and migrate it in a separate maintenance window first." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends   acl curl nodejs npm python3 python3-venv samba samba-common-bin smbclient

install -d -m 0755 "$APP_DIR" "$STATE_DIR" /mnt/samba /mnt/smb-manager
install -d -m 0755 /opt/smb-disk-agent

# Preserve existing container-managed Samba configuration when migrating.
if [[ -s /opt/smbkdv/samba/smb.conf ]]; then
  if [[ -s /etc/samba/smb.conf ]]; then
    cp -a /etc/samba/smb.conf "/etc/samba/smb.conf.smbkdv-default-$(date +%Y%m%d%H%M%S)"
  fi
  cp -a /opt/smbkdv/samba/. /etc/samba/
fi
# Copy the old container's Samba database only when the native host has none.
if [[ ! -e /var/lib/samba/private/passdb.tdb && -d /opt/smbkdv/samba-lib ]]; then
  cp -a /opt/smbkdv/samba-lib/. /var/lib/samba/
fi

install -d -m 0755 "$APP_DIR/backend" "$APP_DIR/scripts"
cp -a "$ROOT/backend/." "$APP_DIR/backend/"
cp -a "$ROOT/scripts/prepare-host.py" "$APP_DIR/scripts/prepare-host.py"
chmod 0755 "$APP_DIR/scripts/prepare-host.py"

# Build the React frontend on the target and install only its production assets.
FRONTEND_BUILD="$(mktemp -d)"
trap 'rm -rf "$FRONTEND_BUILD"' EXIT
cp -a "$ROOT/frontend/." "$FRONTEND_BUILD/"
(
  cd "$FRONTEND_BUILD"
  npm install --no-audit --no-fund
  npm run build
)
rm -rf "$APP_DIR/frontend"
install -d -m 0755 "$APP_DIR/frontend"
cp -a "$FRONTEND_BUILD/dist/." "$APP_DIR/frontend/"

python3 -m venv "$APP_DIR/venv"
"$APP_DIR/venv/bin/pip" install --disable-pip-version-check --no-cache-dir -r "$APP_DIR/backend/requirements.txt"

install -m 0644 "$ROOT/systemd/smb-manager-prepare.service" /etc/systemd/system/smb-manager-prepare.service
install -m 0644 "$ROOT/systemd/smb-manager.service" /etc/systemd/system/smb-manager.service
install -d -m 0755 /etc/systemd/system/smbd.service.d
install -m 0644 "$ROOT/systemd/smbd.service.d/smb-manager.conf" /etc/systemd/system/smbd.service.d/smb-manager.conf

# The host disk agent remains a separate, narrowly privileged systemd service.
install -m 0755 "$ROOT/disk-agent/agent.py" /opt/smb-disk-agent/agent.py
install -m 0644 "$ROOT/disk-agent/smb-disk-agent.service" /etc/systemd/system/smb-disk-agent.service
install -m 0644 "$ROOT/disk-agent/smb-disk-mount-root.service" /etc/systemd/system/smb-disk-mount-root.service

systemctl daemon-reload
systemctl enable smb-disk-mount-root.service smb-disk-agent.service smb-manager-prepare.service smbd.service smb-manager.service
systemctl restart smb-disk-mount-root.service
systemctl restart smb-disk-agent.service
systemctl restart smb-manager-prepare.service
systemctl restart smbd.service
systemctl restart smb-manager.service

for attempt in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:8082/health >/dev/null; then
    break
  fi
  sleep 2
done
curl -fsS http://127.0.0.1:8082/health >/dev/null
echo "Native SMB Manager is active at http://$(hostname -I | awk '{print $1}'):8082"
