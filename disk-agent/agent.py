#!/usr/bin/env python3
"""Read-only block-device inventory over a local Unix socket."""
import json
import os
import socketserver
import stat
import subprocess
from http.server import BaseHTTPRequestHandler

SOCKET_DIR = "/run/smb-disk-agent"
SOCKET_PATH = os.path.join(SOCKET_DIR, "agent.sock")
LSBLK = "/usr/bin/lsblk"
COLUMNS = "NAME,KNAME,PATH,TYPE,SIZE,RO,RM,TRAN,MODEL,SERIAL,FSTYPE,FSVER,LABEL,UUID,MOUNTPOINTS,PKNAME"


def inventory():
    result = subprocess.run(
        [LSBLK, "--json", "--bytes", "--paths", "--output", COLUMNS],
        check=True, capture_output=True, text=True, timeout=10,
    )
    payload = json.loads(result.stdout)

    def clean(device):
        if device.get("type") in {"loop", "rom", "ram"}:
            return None
        item = {key.lower(): value for key, value in device.items() if key != "children"}
        children = [child for raw in device.get("children", []) if (child := clean(raw)) is not None]
        if children:
            item["children"] = children
        return item

    devices = [item for raw in payload.get("blockdevices", []) if (item := clean(raw)) is not None]
    return {"schema_version": 1, "read_only": True, "devices": devices}


class Handler(BaseHTTPRequestHandler):
    server_version = "SMBDiskInventory/1.0"

    def do_GET(self):
        if self.path != "/v1/disks":
            self.send_error(404)
            return
        try:
            body = json.dumps(inventory(), ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        except (OSError, subprocess.SubprocessError, ValueError) as exc:
            body = json.dumps({"error": "inventory_failed", "message": str(exc)}).encode("utf-8")
            self.send_response(503)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        self.send_error(405)

    def do_PUT(self):
        self.send_error(405)

    def do_DELETE(self):
        self.send_error(405)

    def log_message(self, fmt, *args):
        # Unix-domain socket client_address is a string, not an IP tuple.
        print(fmt % args, flush=True)


class ThreadingUnixServer(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True
    allow_reuse_address = True


def main():
    os.makedirs(SOCKET_DIR, mode=0o750, exist_ok=True)
    try:
        if not stat.S_ISSOCK(os.stat(SOCKET_PATH).st_mode):
            raise RuntimeError(f"Refusing to replace non-socket: {SOCKET_PATH}")
        os.unlink(SOCKET_PATH)
    except FileNotFoundError:
        pass
    with ThreadingUnixServer(SOCKET_PATH, Handler) as server:
        os.chmod(SOCKET_PATH, 0o660)
        os.chown(SOCKET_PATH, 0, 0)
        server.serve_forever()


if __name__ == "__main__":
    main()
