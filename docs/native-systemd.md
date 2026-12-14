# Native systemd deployment

SMB Manager can run directly on Debian 13 without a container. In this mode:

- `smb-manager.service` runs the FastAPI application with Uvicorn.
- Debian's `smbd.service` owns SMB ports 445/139 and runs Samba.
- `smb-manager-prepare.service` prepares Samba configuration and restores Linux users/groups from persistent application state before Samba starts.
- `smb-disk-agent.service` remains a separate, restricted host service and exposes its Unix socket.
- The web application and Samba share the host filesystem directly; no Docker bind-mount propagation is needed.

## Install on a clean SMBKDV OS host

The OS provisioning script downloads a pinned revision of this repository and runs `sudo bash scripts/install-native.sh`.

The script installs Debian packages, builds the React frontend, creates a Python virtual environment, installs API requirements, installs systemd units, and enables the native services. It expects `/opt/smbkdv/.env` to exist and contain the OS-generated `ADMIN_TOKEN`.

The app listens on TCP 8082. Samba listens on TCP 445 and 139.

## Service management

```bash
systemctl status smb-manager.service smbd.service smb-disk-agent.service
journalctl -u smb-manager.service -f
systemctl restart smb-manager.service
```

The service runs as root because account management, `smbpasswd`, ACL changes, and Samba configuration updates require host-level privileges. The API remains protected by `ADMIN_TOKEN` and should only be exposed to a trusted LAN.

## Persistent paths

| Path | Purpose |
|---|---|
| `/opt/smbkdv/.env` | Admin token and server settings |
| `/opt/smbkdv/state/` | Users, groups, shares, storage registry |
| `/mnt/samba/` | Primary share data |
| `/mnt/smb-manager/<UUID>/` | Managed data-disk mountpoints |
| `/etc/samba/` | Native Samba configuration |
| `/var/lib/samba/` | Samba databases and private state |
| `/opt/smb-manager/` | Installed API, frontend, and Python virtualenv |

## Migration from the container

Do not run the native installer while the `smb-manager` container is running. It deliberately refuses that case because the container owns ports 445/139/8082 and may be actively serving clients.

A migration requires a maintenance window:

1. Back up `/opt/smbkdv/.env`, `/opt/smbkdv/state/`, `/opt/smbkdv/samba/`, `/opt/smbkdv/samba-lib/`, and all share data.
2. Disconnect SMB clients and stop the container.
3. Confirm that native host Samba configuration and database are not overwriting newer state.
4. Run the native installer.
5. Verify users, groups, shares, ACLs, data-disk mounts, and Windows client access before removing old Compose files or images.

The installer preserves an existing container Samba configuration and copies its Samba database only when the host does not already have a passdb database. It does not erase share data or managed disks.

## Docker mode

The existing Dockerfile and Compose deployment remain supported for installations that explicitly choose container mode. Do not run both modes simultaneously on the same host because they need the same network ports and Samba state.
