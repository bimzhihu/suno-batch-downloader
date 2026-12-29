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

- Audio sumber sekarang adalah **M4A di CloudFront** dengan pola URL tetap dari ID lagu:
  `https://d2lwuy8qc234o3.cloudfront.net/1/clip/{id}.m4a` — bisa diunduh langsung tanpa login/API key.
- **MP3/WAV** dibuat dari M4A tersebut dan dikonversi **lokal di browser** (WebAudio + lamejs). Tidak ada file yang diunggah ke mana pun.
- WAV asli hanya disediakan Suno untuk akun berbayar; WAV di sini kualitasnya sama dengan sumber M4A-nya, ukurannya ±10x lebih besar.
- Mode library: token `__session` milikmu diteruskan ke API Suno hanya untuk permintaan itu, tidak disimpan/di-log. Jangan pernah membagikan token itu ke orang lain.

Untuk pemakaian pribadi atas lagu hasil generate akunmu sendiri.
