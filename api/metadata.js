// Vercel serverless: ambil judul + URL audio dari halaman publik Suno (menghindari batasan CORS browser).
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
    const m = html.match(/https:\/\/d2lwuy8qc234o3\.cloudfront\.net\/1\/clip\/[0-9a-f-]+\.m4a/i);
    return res.status(200).json({ id, title, audio_url: m ? m[0] : null });
  } catch {
    return res.status(502).json({ error: "gagal menghubungi Suno" });
  }
}
