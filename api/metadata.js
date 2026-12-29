// Vercel serverless: ambil judul + URL audio resmi lagu dari endpoint clip publik Suno
// (menghindari batasan CORS browser). Host CDN media bisa berbeda antar lagu,
// jadi URL diambil dari media_urls resmi — tidak ditebak dari pola lama.
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

import { guard } from "./_guard.js";

export default async function handler(req, res) {
  if (!guard(req, res, 60)) return;
  res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=3600");
  const id = String(req.query.id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return res.status(400).json({ error: "id tidak valid" });
  }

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
