// Vercel serverless: teruskan token __session milik pengguna ke API Suno untuk mengambil
// daftar lagu akunnya. Token hanya dipakai untuk request ini — tidak disimpan, tidak di-log.
import { guard } from "./_guard.js";

export default async function handler(req, res) {
  if (!guard(req, res, 10)) return;
  res.setHeader("Cache-Control", "no-store");
  const auth = String(req.headers.authorization || "");
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!token) return res.status(401).json({ error: "token __session belum diisi" });

  const pages = Math.max(1, Math.min(10, parseInt(String(req.query.pages || "3"), 10) || 3));
  const clips = [];
  const seen = new Set();
  try {
    for (let page = 1; page <= pages; page++) {
      const upstream = await fetch(
        `https://studio-api.prod.suno.com/api/feed/v2?page=${page}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!upstream.ok) {
        return res.status(upstream.status === 401 ? 401 : 502).json({
          error: upstream.status === 401
            ? "API Suno menolak token. Token mungkin sudah kedaluwarsa — ambil ulang cookie __session."
            : `API Suno menjawab HTTP ${upstream.status}`,
        });
      }
      const data = await upstream.json();
      const list = Array.isArray(data.clips) ? data.clips : [];
      if (!list.length) break;
      for (const clip of list) {
        if (clip.id && !seen.has(clip.id)) {
          seen.add(clip.id);
          clips.push({ id: clip.id, title: clip.title || "" });
        }
      }
    }
    return res.status(200).json({ clips });
  } catch {
    return res.status(502).json({ error: "gagal menghubungi API Suno" });
  }
}
