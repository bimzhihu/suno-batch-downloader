# Suno Batch Downloader

Download massal lagu hasil generate Suno milikmu sendiri — format **M4A** (asli Suno), **MP3**, dan **WAV**.
100% gratis untuk pemakaian pribadi: tanpa API key, tanpa backend berbayar, tanpa akun di tool ini.

## Cara pakai

### Opsi 1 — lokal (paling lengkap, disarankan)

Butuh Python 3 (sudah terpasang di mesin ini):

```
python server.py
```

Buka <http://localhost:8000>. Mode "Ambil judul otomatis" dan "Ambil library saya" jalan lewat server pendamping ini.

### Opsi 2 — deploy gratis ke Vercel

1. Push folder ini ke GitHub, lalu impor di [vercel.com](https://vercel.com) (atau jalankan `vercel`).
2. Tanpa konfigurasi tambahan — folder `api/` otomatis jadi serverless functions.
3. Di hosting statis murni (GitHub Pages/Netlify drop), mode tempel link + download M4A/konversi tetap jalan; tombol judul/library saja yang butuh server pendamping (judul otomatis punya cadangan lewat CORS proxy publik).

## Cara kerja

- Audio sumber sekarang adalah **MP4 (Opus) terenkripsi AES-CTR di CloudFront** dengan pola URL tetap dari ID lagu:
  `https://d2lwuy8qc234o3.cloudfront.net/1/clip/{id}.m4a`. File ini sengaja tidak bisa diputar langsung — Suno mengenkripsinya untuk streaming.
- Tool mengambil kunci per-lagu dari **endpoint lisensi resmi Suno** (`POST /api/mango/rights`, persis yang dipakai player web Suno; kunci dibungkus AES-GCM dengan SHA-256(guest token), AAD = ID lagu), lalu **mendekripsinya lokal di browser** pakai WebCrypto. Hasilnya MP4 Opus 48kHz yang valid.
- **MP3/WAV** dibuat dari audio hasil dekripsi dan dikonversi **lokal di browser** (WebAudio + lamejs). Tidak ada file yang diunggah ke mana pun.
- Nama file otomatis memakai **judul lagu** (diambil dari halaman publik/endpoint clip Suno). Judul kembar dalam satu batch diberi akhiran “(Version 1)”, “(Version 2)”, dst sesuai urutan antrean.
- Pengambilan kunci tidak bisa dari halaman statis murni (CORS): di GitHub Pages unduhan akan berhenti dengan pesan yang menjelaskan. Pakai `server.py` lokal atau deploy ke Vercel agar endpoint `/api/rights` tersedia.
- WAV asli hanya disediakan Suno untuk akun berbayar; WAV di sini kualitasnya sama dengan sumber M4A-nya, ukurannya ±10x lebih besar.
- Mode library: token `__session` milikmu diteruskan ke API Suno hanya untuk permintaan itu, tidak disimpan/di-log. Jangan pernah membagikan token itu ke orang lain.

Untuk pemakaian pribadi atas lagu hasil generate akunmu sendiri.
