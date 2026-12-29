// Vercel serverless: teruskan permintaan kunci dekripsi ke endpoint lisensi resmi Suno
// (/api/mango/rights) — persis yang dipakai player web Suno. Kunci hanya diteruskan,
// dekripsi AES dilakukan di browser pengguna dengan WebCrypto.
import { guard } from "./_guard.js";

export default async function handler(req, res) {
  if (!guard(req, res, 30)) return;
  res.setHeader("Cache-Control", "no-store");
  const id = String(req.query.id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return res.status(400).json({ error: "id tidak valid" });
  }
  try {
    const auth = String(req.headers.authorization || "");
    const upstream = await fetch("https://studio-api.prod.suno.com/api/mango/rights", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(auth ? { Authorization: auth } : {}) },
      body: JSON.stringify({ content_params: { content_id: id, content_type: "clip" } }),
    });
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: `Suno menjawab HTTP ${upstream.status}` });
    }
    const data = await upstream.json();
    return res.status(200).json(data);
  } catch {
    return res.status(502).json({ error: "gagal mengambil kunci dari Suno" });
  }
}
