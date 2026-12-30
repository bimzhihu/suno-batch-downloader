# Suno Batch Downloader

Download massal lagu hasil generate Suno milikmu sendiri dalam format **M4A** (asli Suno), **MP3**, dan **WAV**.
Gratis untuk pemakaian pribadi: tanpa API key, tanpa akun di tool ini.

Tempel link dalam dua format: `https://suno.com/s/...` (link pendek) atau `https://suno.com/song/...`.
Link pendek dibuka dulu oleh server pendamping (`/api/metadata`) untuk mendapatkan ID lagu.

## Cara pakai

### Opsi 1: lokal (paling lengkap, disarankan)

Butuh Python 3:

```
python server.py
```

Buka <http://localhost:8000>. Mode "Ambil judul otomatis" dan "Ambil library saya" jalan lewat server pendamping ini.

### Opsi 2: deploy gratis ke Vercel

1. Push folder ini ke GitHub, lalu impor di [vercel.com](https://vercel.com) (atau jalankan `vercel`).
2. Tanpa konfigurasi tambahan: folder `api/` otomatis jadi serverless functions.
3. Cermin GitHub Pages (`bimzhihu.github.io/suno-batch-downloader`) memakai API dari deployment Vercel resmi, jadi fitur unduh tetap jalan di sana. Di hosting statis lain (Netlify drop, dll), pengambilan kunci dekripsi (`/api/rights`) butuh server pendamping (`server.py` lokal atau Vercel).

## Cara kerja

- Audio sumber adalah **MP4 (Opus) terenkripsi AES-CTR di CloudFront** dengan pola URL tetap dari ID lagu:
  `https://d2lwuy8qc234o3.cloudfront.net/1/clip/{id}.m4a`. File ini tidak bisa diputar langsung karena Suno mengenkripsinya untuk streaming.
- Tool mengambil kunci per-lagu dari **endpoint lisensi resmi Suno** (`POST /api/mango/rights`, persis yang dipakai player web Suno; kunci dibungkus AES-GCM dengan SHA-256(guest token), AAD = ID lagu), lalu **mendekripsinya lokal di browser** pakai WebCrypto. Hasilnya MP4 Opus 48kHz yang valid.
- **MP3/WAV** dibuat dari audio hasil dekripsi dan dikonversi **lokal di browser** (WebAudio + lamejs). Tidak ada file yang diunggah ke mana pun.
- Nama file otomatis memakai **judul lagu** (diambil dari halaman publik/endpoint clip Suno). Judul kembar dalam satu batch diberi akhiran " (Version 1)", " (Version 2)", dst sesuai urutan antrean.
- WAV asli hanya disediakan Suno untuk akun berbayar; WAV di sini kualitasnya sama dengan sumber M4A-nya, ukurannya sekitar 10x lebih besar.
- Mode library: token `__session` milikmu diteruskan ke API Suno hanya untuk permintaan itu, tidak disimpan/di-log. Jangan pernah membagikan token itu ke orang lain.

## Donasi

Kotak donasi dan popup memakai poster QRIS merchant dari `qris-donasi.jpg` (gambar statis, bukan widget pihak ketiga). Pindai dengan aplikasi m-banking atau e-wallet yang mendukung QRIS. Merchant: BIMZ ALFY DIGITAL STORE - BEVERAGES, NMID ID1026677848248.

Untuk pemakaian pribadi atas lagu hasil generate akunmu sendiri.
