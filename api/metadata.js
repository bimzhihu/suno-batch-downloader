// Vercel serverless: ambil judul + URL audio resmi lagu dari endpoint clip publik Suno
// (menghindari batasan CORS browser). Menerima ?id=<uuid> atau ?code=<kode link suno.com/s/...>.
// Host CDN media bisa berbeda antar lagu,
// jadi URL diambil dari media_urls resmi, tidak ditebak dari pola lama.
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

import { guard } from "./_guard.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE_RE = /^[A-Za-z0-9_-]{6,32}$/;
const SONG_IN_URL = /\/song\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

// Link pendek suno.com/s/<kode> hanya mengarah (307) ke suno.com/song/<uuid>.
// Browser tidak bisa membaca tujuan redirect lintas origin, jadi diskrip di sini.
async function resolveShortCode(code) {
  const url = `https://suno.com/s/${code}`;
  try {
    const r = await fetch(url, { redirect: "manual", headers: { "User-Agent": UA } });
    const m = (r.headers.get("location") || "").match(SONG_IN_URL);
    if (m) return m[1].toLowerCase();
  } catch {
    // coba ikuti redirect
  }
  try {
    const r = await fetch(url, { redirect: "follow", headers: { "User-Agent": UA } });
    const m = (r.url || "").match(SONG_IN_URL);
    if (m) return m[1].toLowerCase();
  } catch {
    // tidak bisa diresolusi
  }
  return "";
}

export default async function handler(req, res) {
  if (!guard(req, res, 130)) return;
  let id = String(req.query.id || "").trim().toLowerCase();
  const code = String(req.query.code || "").trim();
  if (!id && code) {
    if (!CODE_RE.test(code)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(400).json({ error: "kode link pendek tidak valid" });
    }
    id = await resolveShortCode(code);
    if (!id) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(404).json({ error: "link pendek tidak ditemukan atau sudah tidak berlaku" });
    }
  }
  if (!UUID_RE.test(id)) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(400).json({ error: "id tidak valid" });
  }
  res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=3600");

  // 1) Jalur utama: endpoint clip publik.
  try {
    const auth = String(req.headers.authorization || "");
    const clipRes = await fetch(`https://studio-api.prod.suno.com/api/clip/${id}`, {
      headers: { "User-Agent": UA, ...(auth ? { Authorization: auth } : {}) },
    });
    if (clipRes.ok) {
      const data = await clipRes.json();
      const mediaList = Array.isArray(data.media_urls) ? data.media_urls : [];
      const media =
        mediaList.find((m) => m.delivery === "progressive") || mediaList[0] || null;
      const title = data.title || "";
      const audioUrl = (media && media.url) || null;
      if (title || audioUrl) {
        return res.status(200).json({ id, title, audio_url: audioUrl });
      }
    }
  } catch {
    // lanjut ke cadangan scrape halaman publik
  }

  // 2) Cadangan: scrape halaman publik lagu.
  try {
    const page = await fetch(`https://suno.com/song/${id}`, { headers: { "User-Agent": UA } });
    if (!page.ok) return res.status(502).json({ error: `Suno menjawab HTTP ${page.status}` });
    const html = await page.text();

    let title = "";
    const t = html.match(/<title>([^<]+)<\/title>/i);
    if (t) title = t[1].replace(/\s+by\s+.+?\s*\|\s*Suno$/i, "").trim();
    if (!title) {
      const og = html.match(/property="og:title" content="([^"]+)"/i);
      if (og) title = og[1].trim();
    }
    const m = html.match(/https:\/\/[^"'\s]+\.cloudfront\.net[^"'\s]*\.m4a/i);
    return res.status(200).json({ id, title, audio_url: m ? m[0] : null });
  } catch {
    return res.status(502).json({ error: "gagal menghubungi Suno" });
  }
}
