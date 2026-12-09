# SMB Manager disk inventory agent (read-only)

This host-side agent is the first stage of disk management for a Debian VM.
It runs outside Docker and exposes block-device inventory through a Unix
domain socket. It does **not** partition, format, mount, or unmount disks.

## Security model

- The agent listens only on /run/smb-disk-agent/agent.sock (Unix socket).
- It accepts only GET /v1/disks.
- It executes one fixed, read-only lsblk command.
- POST, PUT, and DELETE requests are rejected.
- The systemd unit enables filesystem and kernel hardening and exposes /dev
  and /sys read-only to the service.
- Do not add privileged, CAP_SYS_ADMIN, or host block devices to the
  SMB Manager container.

## Install on Debian 13

Copy this directory to the VM, then run:

\`\`\`bash
install -d -m 0755 /opt/smb-disk-agent
install -m 0755 agent.py /opt/smb-disk-agent/agent.py
install -m 0644 smb-disk-agent.service /etc/systemd/system/smb-disk-agent.service
systemctl daemon-reload
systemctl enable --now smb-disk-agent
systemctl status --no-pager smb-disk-agent
\`\`\`

The host must have lsblk installed (apt install util-linux if absent).

## Verify

\`\`\`bash
curl --fail --silent --show-error \\
  --unix-socket /run/smb-disk-agent/agent.sock \\
  http://localhost/v1/disks | python3 -m json.tool
\`\`\`

The response includes disks and child partitions, byte sizes, read-only and
removable flags, transport, model, serial, filesystem, label, UUID,
mountpoints, and parent device name. Virtual loop, RAM, and optical devices
are omitted.

## Next integration step

The SMB Manager API will consume this socket in a separate change. At that
point Compose will receive only a read-only bind mount of /run/smb-disk-agent,
not /dev, and the UI will show the returned inventory. Do not add a socket
mount to Compose until that integration is deployed.
