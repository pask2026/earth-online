#!/usr/bin/env python3
"""Small local static server for the Earth Online demo.

Adds gzip for text assets and single-range requests for the large GLB so the
rapidly-loading mobile page also works over a modest public tunnel.
"""
import gzip
import os
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
GZIP_EXT = {".html", ".js", ".mjs", ".css", ".json", ".geojson", ".svg", ".txt", ".map"}
_gzip_cache = {}
RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, fmt, *args):
        # Keep the foreground terminal quiet; errors are still written.
        if fmt.startswith("code ") and not fmt.startswith("code 2"):
            sys.stderr.write("[site] " + (fmt % args) + "\n")

    def _path(self):
        raw = self.path.split("?", 1)[0]
        fs_path = Path(self.translate_path(raw))
        if fs_path.is_dir():
            fs_path = fs_path / "index.html"
        try:
            fs_path.resolve().relative_to(ROOT.resolve())
        except ValueError:
            return None
        return fs_path

    def do_GET(self):
        path = self._path()
        if path is None or not path.is_file():
            self.send_error(404, "Not found")
            return
        stat = path.stat()
        size = stat.st_size
        ctype = self.guess_type(str(path)) or "application/octet-stream"
        ext = path.suffix.lower()
        cache_control = "no-store" if ext == ".html" else "public, max-age=3600"
        rng = self.headers.get("Range")
        accept_gzip = "gzip" in self.headers.get("Accept-Encoding", "").lower()

        if ext in GZIP_EXT and accept_gzip and not rng:
            key = (str(path), stat.st_mtime_ns, size)
            body = _gzip_cache.get(key)
            if body is None:
                body = gzip.compress(path.read_bytes(), compresslevel=6, mtime=0)
                # keep cache tiny: one entry per file is enough for this demo
                _gzip_cache[key] = body
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Vary", "Accept-Encoding")
            self.send_header("Cache-Control", cache_control)
            self.end_headers()
            self.wfile.write(body)
            return

        start, end = 0, size - 1
        status = 200
        if rng:
            m = RANGE_RE.match(rng.strip())
            if not m:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            a, b = m.group(1), m.group(2)
            if a == "":
                # suffix range: last N bytes
                n = int(b) if b else 0
                start = max(0, size - n)
            else:
                start = int(a)
                if b != "":
                    end = min(int(b), size - 1)
            if start >= size or start > end:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            status = 206
        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", cache_control)
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        with open(path, "rb") as f:
            f.seek(start)
            left = length
            while left > 0:
                chunk = f.read(min(65536, left))
                if not chunk:
                    break
                self.wfile.write(chunk)
                left -= len(chunk)


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8769
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    sys.stderr.write(f"[site] serving {ROOT} on http://127.0.0.1:{port}\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
