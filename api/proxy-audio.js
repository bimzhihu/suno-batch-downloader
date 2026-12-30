// Vercel serverless: teruskan file audio bila CDN Suno menolak permintaan CORS dari browser.
// Hanya host audio Suno yang diizinkan (bukan open proxy).
const ALLOWED_SUFFIXES = [".cloudfront.net", ".suno.ai", "suno.com"];

import { guard } from "./_guard.js";

export default async function handler(req, res) {
  if (!guard(req, res, 260)) return;
  res.setHeader("Cache-Control", "private, max-age=300");
  const url = String(req.query.url || "");
  let host = "";
  try { host = new URL(url).hostname; } catch { /* url tidak valid */ }
  if (!ALLOWED_SUFFIXES.some((s) => host.endsWith(s))) {
    return res.status(403).json({ error: "host tidak diizinkan" });
  }
  try {
    const upstream = await fetch(url);
    if (!upstream.ok) return res.status(upstream.status).json({ error: `CDN menjawab HTTP ${upstream.status}` });
    const body = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/octet-stream");
    res.setHeader("Content-Length", String(body.length));
    return res.status(200).send(body);
  } catch {
    return res.status(502).json({ error: "gagal mengambil audio" });
  }
}

export const config = { maxDuration: 60 };
