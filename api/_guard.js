// Helper keamanan untuk semua fungsi /api/* (file berawalan _ tidak menjadi route Vercel):
// 1) Origin check — fungsi hanya boleh dipanggil dari situs ini sendiri, bukan situs lain.
// 2) Rate limit per IP (in-memory per instance; best-effort, cukup menahan penyalahgunaan kasar).

const ALLOWED_SUFFIXES = [".vercel.app", ".github.io"];
const hits = new Map(); // ip -> array timestamp

function originAllowed(req) {
  const origin = req.headers && req.headers.origin;
  if (!origin) return true; // panggilan non-browser (curl/server) tidak punya Origin
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      ALLOWED_SUFFIXES.some((s) => host.endsWith(s))
    );
  } catch {
    return false;
  }
}

function clientIp(req) {
  const fwd = (req.headers && req.headers["x-forwarded-for"]) || "";
  const first = String(fwd).split(",")[0].trim();
  return first || (req.socket && req.socket.remoteAddress) || "unknown";
}

function rateOk(req, limit, windowMs = 60000) {
  const now = Date.now();
  const key = clientIp(req);
  const arr = (hits.get(key) || []).filter((ts) => now - ts < windowMs);
  if (arr.length >= limit) {
    hits.set(key, arr);
    return false;
  }
  arr.push(now);
  hits.set(key, arr);
  if (hits.size > 5000) hits.clear(); // cegah kebocoran memori pada instance yang lama hidup
  return true;
}

/** Kembalikan true bila request boleh lanjut; bila tidak, response error sudah dikirim. */
export function guard(req, res, limitPerMinute) {
  if (!originAllowed(req)) {
    res.status(403).json({ error: "origin tidak diizinkan" });
    return false;
  }
  if (!rateOk(req, limitPerMinute)) {
    res.setHeader("Retry-After", "60");
    res.status(429).json({ error: "terlalu banyak permintaan, coba lagi sebentar lagi" });
    return false;
  }
  return true;
}
