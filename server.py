#!/usr/bin/env python3
"""Server pendamping lokal (hanya stdlib Python, tanpa install apa pun).

Menjalankan ini membuat mode lengkap jalan di http://localhost:8000:
  - menyajikan halaman statis (index.html, app.js, style.css)
  - /api/metadata  : mengambil judul lagu dari halaman publik Suno (menghindari batasan CORS browser)
  - /api/library   : meneruskan token __session milikmu ke API Suno untuk mengambil daftar lagu akunmu
  - /api/proxy-audio: meneruskan file audio bila CDN Suno menolak CORS dari browser

Token akun tidak pernah ditulis ke disk/log. Hentikan server dengan Ctrl+C.
"""
import json
import mimetypes
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from html import unescape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)
AUDIO_HOSTS_SUFFIX = (".cloudfront.net", ".suno.ai", "suno.com")
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/130.0 Safari/537.36")


def fetch(url, headers=None, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
    return urllib.request.urlopen(req, timeout=timeout)


def parse_metadata(clip_id, auth_header=""):
    # 1) Jalur utama: endpoint clip Suno — berisi judul + URL media resmi
    #    (host CDN bisa berbeda-beda antar lagu, jadi jangan menebak pola URL).
    #    Lagu privat menjawab 404 tanpa auth; bila pengguna menyertakan token __session
    #    miliknya sendiri, token itu diteruskan apa adanya untuk lagu miliknya.
    try:
        headers = {"Authorization": auth_header} if auth_header else {}
        with fetch(f"https://studio-api.prod.suno.com/api/clip/{clip_id}", headers) as resp:
            data = json.load(resp)
        media = None
        for m in data.get("media_urls") or []:
            if m.get("delivery") == "progressive":
                media = m
                break
        if media is None and data.get("media_urls"):
            media = data["media_urls"][0]
        title = data.get("title") or ""
        audio_url = (media or {}).get("url") or None
        if title or audio_url:
            return {"id": clip_id, "title": title, "audio_url": audio_url}
    except Exception:
        pass

    # 2) Cadangan: scrape halaman publik lagu.
    with fetch(f"https://suno.com/song/{clip_id}") as resp:
        html = resp.read().decode("utf-8", "ignore")
    title = ""
    m = re.search(r"<title>([^<]+)</title>", html, re.I)
    if m:
        title = re.sub(r"\s+by\s+.+?\s*\|\s*Suno$", "", unescape(m.group(1))).strip()
    if not title:
        m = re.search(r'property="og:title" content="([^"]+)"', html, re.I)
        if m:
            title = unescape(m.group(1)).strip()
    m = re.search(r"https://[^\"'\s]+\.cloudfront\.net[^\"'\s]*\.m4a", html, re.I)
    return {"id": clip_id, "title": title, "audio_url": m.group(0) if m else None}


def fetch_library(token, pages):
    clips, seen = [], set()
    for page in range(1, pages + 1):
        url = f"https://studio-api.prod.suno.com/api/feed/v2?page={page}"
        try:
            with fetch(url, {"Authorization": f"Bearer {token}"}) as resp:
                data = json.load(resp)
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"API Suno menolak token (HTTP {e.code}). Token mungkin sudah kedaluwarsa — ambil ulang cookie __session.")
        for clip in data.get("clips", []) or []:
            cid = clip.get("id")
            if cid and cid not in seen:
                seen.add(cid)
                clips.append({"id": cid, "title": clip.get("title") or ""})
        if not data.get("clips"):
            break
    return clips


CSP = (
    "default-src 'self'; "
    "script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net "
    "https://bellnewyork.org https://*.bellnewyork.org; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: https://saweria.co https://*.suno.ai https://*.cloudfront.net; "
    "connect-src 'self' https://studio-api.prod.suno.com https://api.allorigins.win; "
    "frame-src https://bellnewyork.org https://*.bellnewyork.org; "
    "child-src https://bellnewyork.org https://*.bellnewyork.org; "
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
)
ALLOWED_ORIGIN_SUFFIXES = (".vercel.app", ".github.io")
RATE_LIMITS = {"/api/rights": 30, "/api/metadata": 60, "/api/library": 10, "/api/proxy-audio": 15}


class Handler(BaseHTTPRequestHandler):
    _hits = {}  # ip -> [timestamp, ...] (best-effort, per proses)

    def log_message(self, fmt, *args):  # jangan log token/query apa pun
        sys.stderr.write("[server] %s\n" % (fmt % args).split("?")[0])

    def _sec_headers(self):
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")

    def _guard(self, path):
        """True bila boleh lanjut; bila tidak, response error sudah dikirim."""
        origin = self.headers.get("Origin", "")
        if origin:
            host = urllib.parse.urlparse(origin).hostname or ""
            if not (
                host in ("localhost", "127.0.0.1")
                or host.endswith(ALLOWED_ORIGIN_SUFFIXES)
            ):
                self.send_json({"error": "origin tidak diizinkan"}, 403)
                return False
        limit = RATE_LIMITS.get(path)
        if limit:
            now, ip = time.time(), self.client_address[0]
            arr = [ts for ts in self._hits.get(ip, []) if now - ts < 60]
            if len(arr) >= limit:
                self.send_json({"error": "terlalu banyak permintaan, coba lagi sebentar lagi"}, 429)
                return False
            arr.append(now)
            self._hits[ip] = arr
        return True

    def send_json(self, obj, status=200):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self._sec_headers()
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        if parsed.path.startswith("/api/") and not self._guard(parsed.path):
            return
        if parsed.path != "/api/rights":
            return self.send_json({"error": "tidak ditemukan"}, 404)
        cid = (qs.get("id") or [""])[0]
        if not UUID_RE.match(cid):
            return self.send_json({"error": "id tidak valid"}, 400)
        try:
            body = json.dumps(
                {"content_params": {"content_id": cid, "content_type": "clip"}}
            ).encode()
            rights_headers = {"User-Agent": UA, "Content-Type": "application/json"}
            auth = self.headers.get("Authorization", "")
            if auth:
                rights_headers["Authorization"] = auth
            req = urllib.request.Request(
                "https://studio-api.prod.suno.com/api/mango/rights",
                data=body,
                headers=rights_headers,
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=20) as resp:
                data = resp.read()
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except Exception as e:
            code = getattr(e, "code", 502)
            self.send_json({"error": f"gagal mengambil kunci dari Suno (HTTP {code})"}, 502)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path, qs = parsed.path, urllib.parse.parse_qs(parsed.query)
        if path.startswith("/api/") and not self._guard(path):
            return
        try:
            if path == "/api/metadata":
                cid = (qs.get("id") or [""])[0]
                if not UUID_RE.match(cid):
                    return self.send_json({"error": "id tidak valid"}, 400)
                return self.send_json(parse_metadata(cid, self.headers.get("Authorization", "")))

            if path == "/api/library":
                auth = self.headers.get("Authorization", "")
                token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
                if not token:
                    return self.send_json({"error": "token __session belum diisi"}, 401)
                pages = max(1, min(10, int((qs.get("pages") or ["3"])[0])))
                return self.send_json({"clips": fetch_library(token, pages)})

            if path == "/api/proxy-audio":
                url = (qs.get("url") or [""])[0]
                host = urllib.parse.urlparse(url).hostname or ""
                if not host.endswith(AUDIO_HOSTS_SUFFIX):
                    return self.send_json({"error": "host tidak diizinkan"}, 403)
                with fetch(url) as resp:
                    body = resp.read()
                    ctype = resp.headers.get("Content-Type", "application/octet-stream")
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(body)))
                self._sec_headers()
                self.end_headers()
                self.wfile.write(body)
                return

            # file statis
            rel = "index.html" if path in ("/", "") else path.lstrip("/")
            if rel.endswith("/"):
                rel += "index.html"
            full = os.path.normpath(os.path.join(ROOT, rel))
            if not full.startswith(ROOT) or not os.path.isfile(full):
                return self.send_json({"error": "tidak ditemukan"}, 404)
            with open(full, "rb") as f:
                body = f.read()
            self.send_response(200)
            self.send_header("Content-Type", mimetypes.guess_type(full)[0] or "application/octet-stream")
            self.send_header("Content-Length", str(len(body)))
            self._sec_headers()
            self.end_headers()
            self.wfile.write(body)
        except RuntimeError as e:
            self.send_json({"error": str(e)}, 502)
        except Exception as e:  # HTTPError dari fetch dsb.
            code = getattr(e, "code", 502)
            self.send_json({"error": f"gagal menghubungi Suno (HTTP {code})"}, 502)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print(f"Suno Batch Downloader jalan di http://localhost:{port}  (Ctrl+C untuk berhenti)")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
