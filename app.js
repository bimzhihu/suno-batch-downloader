"use strict";

/* Suno Batch Downloader: semua proses (unduh, dekripsi, konversi, ZIP) berjalan di browser.
   Sumber audio Suno saat ini adalah MP4 (Opus) terenkripsi AES-CTR di CloudFront; URL-nya berpola
   tetap dari ID lagu. Kunci per-lagu diminta dari endpoint lisensi resmi Suno (/api/mango/rights,
   persis seperti yang dipakai player web Suno), lalu file didekripsi lokal dengan WebCrypto.
   MP3/WAV kemudian dibuat lokal dari audio hasil dekripsi tersebut. */

const UUID_ONE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/* Satu target link: suno.com/s/<kode> (link pendek) atau UUID di suno.com/song/<uuid>. */
const TARGET_RE = /(?:https?:\/\/)?(?:www\.)?suno\.com\/s\/([A-Za-z0-9_-]{6,32})|([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;
const CLOUDFRONT = (id) => `https://d2lwuy8qc234o3.cloudfront.net/1/clip/${id}.m4a`;
const CDN_MP3_LAMA = (id) => `https://cdn1.suno.ai/${id}.mp3`;
const STORAGE_KEY = "suno-batch-downloader.items.v1";
/* Cermin GitHub Pages tidak punya serverless function sendiri, jadi panggilan /api/*
   diarahkan ke deployment Vercel resmi (origin diizinkan oleh _guard.js di sana). */
const API_BASE = /\.github\.io$/i.test(location.hostname) ? "https://suno-batch-downloader.vercel.app" : "";
const apiUrl = (path) => API_BASE + path;

/* ---------- bahasa (ID/EN mengikuti lang halaman) ---------- */
const LANG = (document.documentElement.lang || "id").toLowerCase().startsWith("en") ? "en" : "id";
const STR = {
  id: {
    linksUnit: "link", added: "Ditambahkan {added} lagu{dup}.", dupExtra: ", {dup} sudah ada di daftar (dilewati)",
    noIds: "Tidak ditemukan ID/link lagu yang valid. Contoh yang benar: https://suno.com/s/... atau https://suno.com/song/...",
    resolveWorking: "Membuka {n} link pendek…",
    resolveNotFound: "Link pendek tidak ditemukan atau sudah tidak berlaku: {list}.",
    resolveNeedServer: "Link pendek butuh server pendamping. Jalankan python server.py atau buka situs ini lewat Vercel.",
    resolveServerFail: "Server gagal membuka link pendek. Coba lagi sebentar lagi.",
    titlesAllDone: "Semua lagu sudah punya judul.",
    titlesWorking: "Mengambil judul untuk {n} lagu…",
    titlesResult: "Judul didapat: {ok} dari {total}. Yang tersisa bisa kamu ketik manual di kolom judul.",
    summaryEmpty: "Belum ada lagu. Tempel link di bagian atas untuk mulai.",
    summaryTpl: "{total} lagu · {done} selesai · {fail} gagal · {run} berjalan",
    stQueued: "Antre", stDownloading: "Mengunduh", stConverting: "Mengonversi", stDone: "Selesai", stFailed: "Gagal",
    noteCancelled: "dibatalkan", noteDecrypting: "mendekripsi",
    btnFile: "Unduh file", btnDelete: "Hapus", ariaChoose: "Pilih {name}", ariaTitle: "Judul lagu",
    lblTitle: "Judul", lblId: "ID lagu", lblStatus: "Status", lblSize: "Ukuran",
    fmtM4a: "M4A asli Suno setelah didekripsi otomatis di browser (Suno mengenkripsinya saat streaming). Paling kecil dan paling cepat.",
    fmtMp3: "MP3 dibuat dari audio Suno hasil dekripsi (320kbps) dan dikonversi lokal di browsermu. Tidak ada file yang diunggah.",
    fmtWav: "PERINGATAN: WAV ukurannya ±10x M4A (puluhan MB per lagu) dan kualitasnya sama dengan sumbernya. Cocok untuk diedit. Konversi lokal di browser.",
    zipMaking: "Membuat ZIP…", zipLabel: "Download Semua (ZIP)", zipLibFail: "Library ZIP gagal dimuat. Periksa koneksi internet lalu coba lagi.",
    rightsFail: "Gagal mengambil kunci dekripsi dari Suno (endpoint rights memblokir panggilan langsung dari halaman statis). Jalankan server pendamping lokal (python server.py) atau deploy situs ini ke Vercel agar kunci bisa diteruskan.",
    noWebCrypto: "WebCrypto tidak tersedia. Halaman harus dibuka lewat HTTPS atau localhost",
    decryptInvalid: "Hasil dekripsi bukan MP4 yang valid",
    rightsIncomplete: "Respons kunci dari Suno tidak lengkap",
    codecFail: "Browser ini tidak bisa mendecode Opus-in-MP4 Suno. Coba browser lain (Chrome/Edge/Firefox terbaru) atau format M4A",
    libNeedToken: "Tempel token __session dulu.",
    libWorking: "Mengambil library dari akunmu…",
    libDone: "Selesai: {added} lagu baru ditambahkan (total {total} dari {pages} halaman).",
    libFail: "Gagal mengambil library: {msg}. Pastikan server pendamping jalan (python server.py) atau situs ini di-host di Vercel, atau pakai mode tempel link.",
    pausedMsg: "Dijeda. Klik Lanjut untuk meneruskan. Lagu yang sedang berjalan akan selesai dulu.",
    noSelected: "Tidak ada lagu terpilih untuk diunduh. Centang lagu yang diinginkan dulu.",
    pauseBtn: "Jeda", resumeBtn: "Lanjut",
    audioForbidden: "Suno menolak akses audio lagu ini (403). Lagu mungkin privat, dihapus, atau URL medianya sudah tidak berlaku",
    audioNotFound: "audio tidak ditemukan di semua sumber",
  },
  en: {
    linksUnit: "links", added: "Added {added} songs{dup}.", dupExtra: ", {dup} already in the list (skipped)",
    noIds: "No valid song ID/link found. Correct example: https://suno.com/s/... or https://suno.com/song/...",
    resolveWorking: "Opening {n} short links…",
    resolveNotFound: "Short link not found or expired: {list}.",
    resolveNeedServer: "Short links need the companion server. Run python server.py or open this site through Vercel.",
    resolveServerFail: "The server could not open the short links. Try again in a moment.",
    titlesAllDone: "Every song already has a title.",
    titlesWorking: "Fetching titles for {n} songs…",
    titlesResult: "Titles fetched: {ok} of {total}. The rest can be typed manually in the title column.",
    summaryEmpty: "No songs yet. Paste links at the top to get started.",
    summaryTpl: "{total} songs · {done} done · {fail} failed · {run} running",
    stQueued: "Queued", stDownloading: "Downloading", stConverting: "Converting", stDone: "Done", stFailed: "Failed",
    noteCancelled: "cancelled", noteDecrypting: "decrypting",
    btnFile: "Download file", btnDelete: "Delete", ariaChoose: "Select {name}", ariaTitle: "Song title",
    lblTitle: "Title", lblId: "Song ID", lblStatus: "Status", lblSize: "Size",
    fmtM4a: "The original Suno M4A after automatic decryption in your browser (Suno encrypts it for streaming). Smallest and fastest.",
    fmtMp3: "MP3 is made from the decrypted Suno audio (320kbps) and converted locally in your browser. Nothing is uploaded.",
    fmtWav: "WARNING: WAV files are ±10x the size of M4A (tens of MB per song) and their quality equals the source. Good for editing. Converted locally in your browser.",
    zipMaking: "Creating ZIP…", zipLabel: "Download All (ZIP)", zipLibFail: "ZIP library failed to load. Check your connection and try again.",
    rightsFail: "Could not fetch the decryption key from Suno (the rights endpoint blocks direct calls from static pages). Run the local companion server (python server.py) or host this site on Vercel so the key can be forwarded.",
    noWebCrypto: "WebCrypto is not available. Open this page over HTTPS or localhost",
    decryptInvalid: "Decryption result is not a valid MP4",
    rightsIncomplete: "Incomplete key response from Suno",
    codecFail: "This browser cannot decode Suno's Opus-in-MP4. Try another browser (latest Chrome/Edge/Firefox) or the M4A format",
    libNeedToken: "Paste your __session token first.",
    libWorking: "Fetching your account library…",
    libDone: "Done: {added} new songs added ({total} total from {pages} pages).",
    libFail: "Library fetch failed: {msg}. Make sure the companion server is running (python server.py) or this site is hosted on Vercel, or use paste-link mode.",
    pausedMsg: "Paused. Click Resume to continue. Running songs will finish first.",
    noSelected: "No songs selected to download. Tick the songs you want first.",
    pauseBtn: "Pause", resumeBtn: "Resume",
    audioForbidden: "Suno refused access to this song's audio (403). The song may be private, deleted, or its media URL has expired",
    audioNotFound: "audio not found in any source",
  },
};
function t(key, vars = {}) {
  let s = (STR[LANG] && STR[LANG][key]) || STR.id[key] || key;
  for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

const $ = (id) => document.getElementById(id);
const els = {
  input: $("inputLinks"), parseInfo: $("parseInfo"), fileImport: $("fileImport"),
  token: $("tokenAkun"), halaman: $("halamanAkun"), libraryInfo: $("libraryInfo"),
  format: $("formatPilih"), formatInfo: $("formatInfo"),
  mulai: $("btnMulai"), jeda: $("btnJeda"), ulangi: $("btnUlangi"), zip: $("btnZip"),
  pilihSemua: $("btnPilihSemua"), hapusPilih: $("btnHapusPilih"), hapusSelesai: $("btnHapusSelesai"),
  tbody: $("isiTabel"), ringkasan: $("ringkasan"), daftarKepala: $("daftarKepala"),
  listTools: $("listTools"),
};

/** @type {Map<string, {id:string,title:string,status:string,note:string,blob:Blob|null,filename:string,checked:boolean,controller:AbortController|null}>} */
const items = new Map();
/** Token __session milik pengguna: hanya di memori tab, untuk lagu privat. Tidak pernah disimpan. */
let sessionToken = "";
let running = false;
let paused = false;
let workers = []; // AbortController per lagu yang sedang jalan

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function withTimeout(ms) {
  const c = new AbortController();
  setTimeout(() => c.abort(new Error("timeout")), ms);
  return c;
}

function parseTargets(text) {
  const out = [];
  const seen = new Set();
  for (const m of String(text || "").matchAll(TARGET_RE)) {
    const target = m[1]
      ? { kind: "short", code: m[1], key: `s:${m[1]}` }
      : { kind: "id", id: m[2].toLowerCase(), key: `id:${m[2].toLowerCase()}` };
    if (seen.has(target.key)) continue;
    seen.add(target.key);
    out.push(target);
  }
  return out;
}

function sanitize(name) {
  return String(name || "")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120) || "lagu";
}

function fileNameFor(item, ext) {
  return `${sanitize(item.title || item.id)}.${ext}`;
}

let usedNames = new Set();
function assignName(item, ext) {
  // Nama dari judul. Judul kembar dalam satu batch diberi akhiran " (Version 1)", " (Version 2)", dst
  // (ditentukan di runBatch dari urutan antrean). usedNames hanya pengaman terakhir bila masih bentrok.
  const base = sanitize(item.title || item.id) + (item._versionSuffix || "");
  let name = `${base}.${ext}`;
  let n = 1;
  while (usedNames.has(name)) { n++; name = `${base} (${n}).${ext}`; }
  usedNames.add(name);
  item.filename = name;
  return name;
}

function fmtSize(bytes) {
  if (!bytes) return "-";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function saveLocal() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(
      [...items.values()].map((i) => ({ id: i.id, title: i.title }))
    ));
  } catch { /* penyimpanan penuh/nonaktif: tidak fatal */ }
}

function loadLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    for (const { id, title } of raw) {
      if (id && !items.has(id)) addItem(id, title || "", false);
    }
  } catch { /* abaikan data lokal rusak */ }
}

function addItem(id, title = "", save = true) {
  if (items.has(id)) return items.get(id);
  const item = {
    id, title, status: "antre", note: "", blob: null,
    filename: "", checked: true, controller: null,
  };
  items.set(id, item);
  if (save) saveLocal();
  render();
  return item;
}

function setStatus(item, status, note = "") {
  item.status = status;
  item.note = note;
  renderRow(item);
  updateSummary();
}

function rowEl(item) { return els.tbody.querySelector(`tr[data-id="${item.id}"]`); }

function render() {
  els.tbody.innerHTML = "";
  for (const item of items.values()) els.tbody.appendChild(buildRow(item));
  els.tbody.parentElement.classList.toggle("has-rows", items.size > 0);
  updateSummary();
}

function renderRow(item) {
  const tr = rowEl(item);
  if (!tr) { render(); return; }
  tr.replaceWith(buildRow(item));
}

function statusHtml(item) {
  const esc = (s) => s.replace(/</g, "&lt;");
  const dot = item.note ? ` <span class="sep" aria-hidden="true">·</span>` : "";
  const note = item.note ? ` <span>${esc(item.note)}</span>` : "";
  switch (item.status) {
    case "selesai": return `<span class="ok">${t("stDone")}</span>${dot}${note}`;
    case "gagal": return `<span class="bad">${t("stFailed")}</span>${dot}${note}`;
    case "unduh": case "konversi":
      return `<span class="run">${item.status === "unduh" ? t("stDownloading") : t("stConverting")}…</span>${note}`;
    default: return `<span>${t("stQueued")}</span>${dot}${note}`;
  }
}

function buildRow(item) {
  const tr = document.createElement("tr");
  tr.dataset.id = item.id;

  const tdCheck = document.createElement("td");
  tdCheck.dataset.label = "";
  const cb = document.createElement("input");
  cb.type = "checkbox"; cb.checked = item.checked;
  cb.setAttribute("aria-label", t("ariaChoose", { name: item.title || item.id }));
  cb.addEventListener("change", () => { item.checked = cb.checked; });
  tdCheck.appendChild(cb);

  const tdTitle = document.createElement("td");
  tdTitle.className = "judul"; tdTitle.dataset.label = t("lblTitle");
  const inp = document.createElement("input");
  inp.type = "text"; inp.value = item.title; inp.placeholder = item.id;
  inp.setAttribute("aria-label", t("ariaTitle"));
  inp.addEventListener("input", () => { item.title = inp.value.trim(); saveLocal(); });
  tdTitle.appendChild(inp);

  const tdId = document.createElement("td");
  tdId.className = "id"; tdId.textContent = item.id.slice(0, 8) + "…";
  tdId.dataset.label = t("lblId");

  const tdStatus = document.createElement("td");
  tdStatus.className = "status"; tdStatus.innerHTML = statusHtml(item);
  tdStatus.dataset.label = t("lblStatus");

  const tdSize = document.createElement("td");
  tdSize.dataset.label = t("lblSize");
  tdSize.textContent = item.blob ? fmtSize(item.blob.size) : "-";

  const tdAct = document.createElement("td");
  tdAct.dataset.label = "";
  const wrap = document.createElement("div"); wrap.className = "aksi";
  if (item.blob) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = t("btnFile");
    b.addEventListener("click", () => downloadBlob(item.blob, item.filename));
    wrap.appendChild(b);
  }
  const del = document.createElement("button");
  del.type = "button"; del.textContent = t("btnDelete");
  del.addEventListener("click", () => { items.delete(item.id); saveLocal(); render(); });
  wrap.appendChild(del);
  tdAct.appendChild(wrap);

  tr.append(tdCheck, tdTitle, tdId, tdStatus, tdSize, tdAct);
  return tr;
}

function updateSummary() {
  const all = [...items.values()];
  const done = all.filter((i) => i.status === "selesai").length;
  const fail = all.filter((i) => i.status === "gagal").length;
  const run = all.filter((i) => i.status === "unduh" || i.status === "konversi").length;
  els.ringkasan.textContent = all.length === 0
    ? t("summaryEmpty")
    : t("summaryTpl", { total: all.length, done, fail, run });
  els.ulangi.disabled = !fail || running;
  const anyBlob = all.some((i) => i.blob);
  els.zip.disabled = !anyBlob || running;
  if (els.daftarKepala) els.daftarKepala.hidden = all.length === 0;
  if (els.listTools) els.listTools.hidden = all.length === 0;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ---------- metadata (judul) ---------- */

async function fetchMetadata(item) {
  // 1) Server pendamping (/api/metadata): server.py lokal atau fungsi Vercel.
  try {
    const r = await fetch(apiUrl(`/api/metadata?id=${item.id}`), {
      headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
      signal: withTimeout(20000).signal,
    });
    if (r.ok) {
      const data = await r.json();
      if (data.title) item.title = data.title;
      if (data.audio_url) item._audioUrl = data.audio_url;
      return true;
    }
  } catch { /* lanjut ke cara berikutnya */ }

  // 2) Endpoint clip publik Suno (tanpa login), berguna bila CORS mengizinkan origin ini.
  try {
    const r = await fetch(`https://studio-api.prod.suno.com/api/clip/${item.id}`, { signal: withTimeout(15000).signal });
    if (r.ok) {
      const d = await r.json();
      if (d.title) item.title = d.title;
      const media = (d.media_urls || []).find((m) => m.delivery === "progressive") || (d.media_urls || [])[0];
      if (media && media.url) item._audioUrl = media.url;
      if (item.title) return true;
    }
  } catch { /* lanjut ke cara berikutnya */ }

  // 3) CORS proxy publik sebagai cadangan (tanpa server pendamping).
  try {
    const pageUrl = encodeURIComponent(`https://suno.com/song/${item.id}`);
    const r = await fetch(`https://api.allorigins.win/raw?url=${pageUrl}`, { signal: withTimeout(25000).signal });
    if (r.ok) {
      const html = await r.text();
      const t = html.match(/<title>([^<]+)<\/title>/i);
      if (t) item.title = t[1].replace(/\s+by\s+.+?\s*\|\s*Suno$/i, "").trim();
      const m = html.match(/https:\/\/[^"'\s]+\.cloudfront\.net[^"'\s]*\.m4a/i);
      if (m) item._audioUrl = m[0];
      return !!item.title;
    }
  } catch { /* judul tetap kosong → nama file memakai ID, bisa diedit manual */ }
  return false;
}

/* Link pendek suno.com/s/<kode> hanya redirect (307) ke suno.com/song/<uuid>.
   Browser tidak bisa membaca tujuan redirect lintas origin, jadi server pendamping
   (/api/metadata?code=...) yang membukanya. Cadangan: CORS proxy publik. */
async function resolveShort(code) {
  try {
    const r = await fetch(apiUrl(`/api/metadata?code=${encodeURIComponent(code)}`), {
      headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
      signal: withTimeout(25000).signal,
    });
    const ct = r.headers.get("content-type") || "";
    if (ct.includes("application/json")) {
      const d = await r.json().catch(() => ({}));
      if (r.ok && UUID_ONE_RE.test(d.id || "")) {
        return { id: d.id.toLowerCase(), title: d.title || "", audio_url: d.audio_url || "" };
      }
      return { error: r.status === 404 ? "notfound" : "server" };
    }
  } catch { /* lanjut ke cadangan */ }

  try {
    const target = encodeURIComponent(`https://suno.com/s/${code}`);
    const r = await fetch(`https://api.allorigins.win/raw?url=${target}`, { signal: withTimeout(8000).signal });
    if (r.ok) {
      const html = await r.text();
      const m = html.match(/suno\.com\/song\/([0-9a-f-]{36})/i);
      if (m && UUID_ONE_RE.test(m[1])) return { id: m[1].toLowerCase(), title: "", audio_url: "" };
    }
    if (r.status === 404) return { error: "notfound" };
  } catch { /* server pendamping tidak tersedia */ }
  return { error: "needserver" };
}

async function ambilJudulSemua(tampilkanInfo = true) {
  const targets = [...items.values()].filter((i) => !i.title);
  if (!targets.length) {
    if (tampilkanInfo) els.parseInfo.textContent = t("titlesAllDone");
    return;
  }
  if (tampilkanInfo) els.parseInfo.textContent = t("titlesWorking", { n: targets.length });
  let ok = 0, next = 0;
  const worker = async () => {
    while (next < targets.length) {
      const item = targets[next++];
      if (await fetchMetadata(item)) ok++;
      saveLocal(); renderRow(item);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (tampilkanInfo) {
    els.parseInfo.textContent = t("titlesResult", { ok, total: targets.length });
  }
  saveLocal();
}

/* ---------- unduh audio sumber ---------- */

async function fetchAudioBlob(item, signal) {
  const candidates = [];
  if (item._audioUrl) candidates.push(item._audioUrl);
  candidates.push(CLOUDFRONT(item.id), CDN_MP3_LAMA(item.id));

  let lastErr = null;
  for (const url of candidates) {
    // Langsung dari CDN (tercepat bila CORS mengizinkan)…
    try {
      const blob = await fetchWithProgress(url, signal, item);
      if (blob && blob.size > 10000) return blob;
      lastErr = new Error(LANG === "en" ? "file too small/invalid" : "file terlalu kecil/tidak valid");
    } catch (e) {
      if (e.name === "AbortError") throw e;
      lastErr = e;
    }
    // …atau lewat server pendamping bila CDN menolak CORS.
    try {
      const blob = await fetchWithProgress(apiUrl(`/api/proxy-audio?url=${encodeURIComponent(url)}`), signal, item);
      if (blob && blob.size > 10000) return blob;
    } catch (e) {
      if (e.name === "AbortError") throw e;
      lastErr = e;
    }
  }
  if (lastErr && /403/.test(lastErr.message)) throw new Error(t("audioForbidden"));
  throw lastErr || new Error(t("audioNotFound"));
}

async function fetchWithProgress(url, signal, item) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const total = Number(res.headers.get("Content-Length") || 0);
  if (!res.body || !total) return res.blob();
  const reader = res.body.getReader();
  const chunks = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    if (got % (512 * 1024) < value.length) {
      setStatus(item, "unduh", `${fmtSize(got)} / ${fmtSize(total)}`);
    }
    if (signal && signal.aborted) throw new DOMException("Dibatalkan", "AbortError");
  }
  return new Blob(chunks, { type: res.headers.get("Content-Type") || "" });
}

/* ---------- dekripsi audio Suno (AES-CTR, kunci dari endpoint lisensi resmi) ---------- */

async function fetchRights(clipId) {
  const gagal = [];
  // 1) Server pendamping (/api/rights): server.py lokal atau fungsi Vercel.
  try {
    const r = await fetch(apiUrl(`/api/rights?id=${clipId}`), {
      method: "POST",
      headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {},
      signal: withTimeout(20000).signal,
    });
    if (r.ok) return await r.json();
    gagal.push(`server pendamping HTTP ${r.status}`);
  } catch (e) { gagal.push(e.message); }

  // 2) Langsung ke endpoint lisensi Suno (hanya lolos bila CORS mengizinkan origin ini).
  try {
    const r = await fetch("https://studio-api.prod.suno.com/api/mango/rights", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
      },
      body: JSON.stringify({ content_params: { content_id: clipId, content_type: "clip" } }),
      signal: withTimeout(20000).signal,
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } catch (e) { gagal.push(e.message); }

  throw new Error(t("rightsFail"));
}

async function decryptSunoAudio(encBlob, clipId) {
  if (!window.crypto || !crypto.subtle) {
    throw new Error(t("noWebCrypto"));
  }
  const rights = await fetchRights(clipId);
  const unwrapSecret = sessionToken || rights?.glt || "";
  if (!rights || !rights.key || !rights.iv || !unwrapSecret) {
    throw new Error(t("rightsIncomplete"));
  }
  const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  // Kunci pembungkus = SHA-256(token/guest token), sama seperti player web Suno:
  // bila ada token pengguna, player memakai token itulah sebagai rahasia unwrap.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(unwrapSecret));
  const unwrapKey = await crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["decrypt"]);
  const aad = new TextEncoder().encode(clipId);
  async function unwrap(wrappedB64) {
    const blob = fromB64(wrappedB64);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: blob.slice(0, 12), additionalData: aad },
      unwrapKey, blob.slice(12)
    );
    return new Uint8Array(plain);
  }
  const key = await unwrap(rights.key);
  const iv = await unwrap(rights.iv);
  const aesKey = await crypto.subtle.importKey("raw", key, { name: "AES-CTR" }, false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-CTR", counter: iv, length: 128 }, aesKey, await encBlob.arrayBuffer()
  ));
  // Hasil dekripsi yang benar adalah MP4: byte ke-4..7 harus "ftyp".
  if (!(plain[4] === 102 && plain[5] === 116 && plain[6] === 121 && plain[7] === 112)) {
    throw new Error(t("decryptInvalid"));
  }
  return new Blob([plain], { type: "audio/mp4" });
}

/* ---------- konversi lokal ---------- */

let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

async function decodeAudio(blob) {
  const buf = await blob.arrayBuffer();
  return getAudioCtx().decodeAudioData(buf.slice(0));
}

async function resample44100(buffer) {
  const len = Math.ceil(buffer.duration * 44100);
  const off = new OfflineAudioContext(2, len, 44100);
  const src = off.createBufferSource();
  src.buffer = buffer; src.connect(off.destination); src.start();
  return off.startRendering();
}

function encodeWav(buffer) {
  const channels = Math.min(buffer.numberOfChannels, 2);
  const rate = buffer.sampleRate;
  const frames = buffer.length;
  const bytesPerFrame = channels * 2;
  const out = new ArrayBuffer(44 + frames * bytesPerFrame);
  const v = new DataView(out);
  const wstr = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  wstr(0, "RIFF"); v.setUint32(4, 36 + frames * bytesPerFrame, true); wstr(8, "WAVE");
  wstr(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, channels, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * bytesPerFrame, true); v.setUint16(32, bytesPerFrame, true);
  v.setUint16(34, 16, true); wstr(36, "data"); v.setUint32(40, frames * bytesPerFrame, true);
  const chans = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
  let off = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const s = Math.max(-1, Math.min(1, chans[c][i]));
      v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true); off += 2;
    }
  }
  return new Blob([out], { type: "audio/wav" });
}

function encodeMp3(buffer) {
  if (typeof lamejs === "undefined") {
    throw new Error(LANG === "en" ? "MP3 library (lamejs) failed to load. Check your connection and try again" : "Library MP3 (lamejs) gagal dimuat. Periksa koneksi internet, lalu coba lagi");
  }
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const enc = new lamejs.Mp3Encoder(2, buffer.sampleRate, 320);
  const parts = [];
  const BLOCK = 1152 * 64;
  const toInt16 = (floats) => {
    const out = new Int16Array(floats.length);
    for (let i = 0; i < floats.length; i++) {
      const s = Math.max(-1, Math.min(1, floats[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  };
  for (let i = 0; i < left.length; i += BLOCK) {
    const l = toInt16(left.subarray(i, i + BLOCK));
    const r = toInt16(right.subarray(i, i + BLOCK));
    const chunk = enc.encodeBuffer(l, r);
    if (chunk.length) parts.push(new Int8Array(chunk));
  }
  const tail = enc.flush();
  if (tail.length) parts.push(new Int8Array(tail));
  return new Blob(parts, { type: "audio/mpeg" });
}

async function processItem(item, format) {
  const controller = new AbortController();
  item.controller = controller;
  workers.push(controller);
  try {
    // Metadata diambil dulu: judul untuk nama file, dan URL media resmi
    // (host CDN Suno berbeda antar lagu, jadi tidak boleh menebak pola URL lama).
    if (!item._audioUrl && !item._metaTried) {
      item._metaTried = 1;
      await fetchMetadata(item); saveLocal(); renderRow(item);
    }

    setStatus(item, "unduh");
    const encrypted = await fetchAudioBlob(item, controller.signal);

    setStatus(item, "konversi", t("noteDecrypting"));
    await sleep(30);
    const source = await decryptSunoAudio(encrypted, item.id);

    if (format === "m4a") {
      item.blob = source;
      assignName(item, "m4a");
    } else {
      setStatus(item, "konversi");
      await sleep(30); // beri UI kesempatan menggambar status sebelum blok konversi
      let decoded;
      try {
        decoded = await decodeAudio(source);
      } catch {
        throw new Error(t("codecFail"));
      }
      if (format === "wav") {
        item.blob = encodeWav(decoded);
        assignName(item, "wav");
      } else {
        const rendered = await resample44100(decoded);
        item.blob = encodeMp3(rendered);
        assignName(item, "mp3");
      }
    }
    setStatus(item, "selesai", fmtSize(item.blob.size));
  } catch (e) {
    if (e.name === "AbortError") setStatus(item, "antre", t("noteCancelled"));
    else setStatus(item, "gagal", e.message || (LANG === "en" ? "unknown" : "tidak diketahui"));
  } finally {
    workers = workers.filter((c) => c !== controller);
    item.controller = null;
    updateSummary();
  }
}

async function runBatch(list, format) {
  if (running) return;
  running = true; paused = false;
  usedNames = new Set([...items.values()].filter((i) => i.blob && i.filename).map((i) => i.filename));
  els.mulai.disabled = true; els.jeda.disabled = false;
  els.jeda.textContent = t("pauseBtn");
  const concurrency = format === "m4a" ? 3 : 2;
  let next = 0;
  const queue = list.filter((i) => i.status !== "selesai");

  // Judul kembar dalam batch ini → beri nomor versi sesuai urutan antrean: (Version 1), (Version 2), ...
  const titleGroups = new Map();
  for (const item of queue) {
    const key = sanitize(item.title || item.id).toLowerCase();
    if (!titleGroups.has(key)) titleGroups.set(key, []);
    titleGroups.get(key).push(item);
  }
  for (const group of titleGroups.values()) {
    group.forEach((item, idx) => {
      item._versionSuffix = group.length > 1 ? ` (Version ${idx + 1})` : "";
    });
  }

  const worker = async () => {
    while (next < queue.length) {
      while (paused && running) await sleep(200);
      if (!running) return;
      const item = queue[next++];
      if (item.status === "selesai") continue;
      await processItem(item, format);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  running = false;
  els.mulai.disabled = false; els.jeda.disabled = true; els.jeda.textContent = t("pauseBtn");
  updateSummary();

  // Alur satu klik: batch selesai → hasil langsung terunduh otomatis.
  // Browser memblokir banyak unduhan file sekaligus, jadi hasilnya satu ZIP
  // (atau file tunggal bila hanya satu lagu). Tombol Download Semua tetap ada untuk mengunduh ulang.
  const doneNow = queue.filter((i) => i.blob);
  try {
    if (doneNow.length === 1) downloadBlob(doneNow[0].blob, doneNow[0].filename);
    else if (doneNow.length > 1) await downloadZip(doneNow);
  } catch { /* pengunduhan manual lewat tombol tetap tersedia */ }
}

/* ---------- ZIP ---------- */

async function downloadZip(onlyItems) {
  const ready = (onlyItems || [...items.values()]).filter((i) => i.blob);
  if (!ready.length) { els.ringkasan.textContent = t("noSelected"); return; }
  if (typeof JSZip === "undefined") {
    els.ringkasan.textContent = t("zipLibFail");
    return;
  }
  els.zip.disabled = true;
  els.zip.textContent = t("zipMaking");
  const zipLabel = t("zipLabel");
  const zip = new JSZip();
  const used = new Map();
  for (const item of ready) {
    let name = item.filename;
    const n = (used.get(name) || 0) + 1; used.set(name, n);
    if (n > 1) name = name.replace(/(\.[^.]+)$/, ` (${n})$1`);
    zip.file(name, item.blob);
  }
  try {
    const blob = await zip.generateAsync(
      { type: "blob", compression: "STORE" },
      (meta) => { els.zip.textContent = `ZIP ${Math.round(meta.percent)}%`; }
    );
    downloadBlob(blob, `suno-batch-${new Date().toISOString().slice(0, 10)}.zip`);
  } catch (e) {
    els.ringkasan.textContent = t("zipLibFail");
  }
  els.zip.textContent = zipLabel;
  els.zip.disabled = false;
  updateSummary();
}

/* ---------- library akun ---------- */

async function ambilLibrary() {
  const token = els.token.value.trim();
  if (!token) { els.libraryInfo.textContent = t("libNeedToken"); return; }
  sessionToken = token; // disimpan hanya di memori tab untuk lagu privat; kotak dikosongkan di finally
  const pages = els.halaman.value;
  els.libraryInfo.className = "hint";
  els.libraryInfo.textContent = t("libWorking");
  try {
    const r = await fetch(apiUrl(`/api/library?pages=${pages}`), {
      headers: { Authorization: `Bearer ${token}` },
      signal: withTimeout(60000).signal,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    let added = 0;
    for (const clip of data.clips || []) {
      if (clip.id && !items.has(clip.id)) { addItem(clip.id, clip.title || ""); added++; }
      else if (clip.title && items.has(clip.id) && !items.get(clip.id).title) {
        items.get(clip.id).title = clip.title;
      }
    }
    saveLocal(); render();
    els.libraryInfo.textContent = t("libDone", { added, total: data.clips?.length || 0, pages });
  } catch (e) {
    els.libraryInfo.className = "hint err";
    els.libraryInfo.textContent = t("libFail", { msg: e.message });
  } finally {
    els.token.value = ""; // token tidak disimpan di mana pun
  }
}

/* ---------- wiring UI ---------- */

let adding = false;
async function tambahDariTeks() {
  if (adding) return 0;
  const targets = parseTargets(els.input.value);
  if (!targets.length) {
    els.parseInfo.className = "hint err";
    els.parseInfo.textContent = t("noIds");
    return 0;
  }
  adding = true;
  try {
    const shortCount = targets.filter((tg) => tg.kind === "short").length;
    if (shortCount) {
      els.parseInfo.className = "hint";
      els.parseInfo.textContent = t("resolveWorking", { n: shortCount });
    }
    const results = new Array(targets.length);
    let next = 0;
    const worker = async () => {
      while (next < targets.length) {
        const idx = next++;
        const tg = targets[idx];
        if (tg.kind === "id") {
          results[idx] = { id: tg.id, title: "", audio_url: "" };
        } else {
          results[idx] = { ...(await resolveShort(tg.code)), code: tg.code };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, targets.length) }, worker));

    let added = 0, dup = 0;
    const notfound = [], serverFail = [], needServer = [];
    for (const res of results) {
      if (!res || !res.id) {
        if (res && res.error === "notfound") notfound.push(res.code);
        else if (res && res.error === "needserver") needServer.push(res.code);
        else serverFail.push(res ? res.code : "");
        continue;
      }
      const existing = items.get(res.id);
      if (existing) {
        dup++;
        if (!existing.title && res.title) existing.title = res.title;
        if (!existing._audioUrl && res.audio_url) existing._audioUrl = res.audio_url;
      } else {
        const item = addItem(res.id, res.title || "");
        if (res.audio_url) item._audioUrl = res.audio_url;
        added++;
      }
    }
    const failedCodes = [...notfound, ...serverFail, ...needServer];
    const parts = [];
    if (added || dup) parts.push(t("added", { added, dup: dup ? t("dupExtra", { dup }) : "" }));
    if (notfound.length) parts.push(t("resolveNotFound", { list: notfound.join(", ") }));
    if (serverFail.length) parts.push(t("resolveServerFail"));
    if (needServer.length) parts.push(t("resolveNeedServer"));
    els.parseInfo.className = "hint" + (failedCodes.length ? " err" : "");
    els.parseInfo.textContent = parts.join(" ");
    // Bila ada yang gagal, sisakan hanya link gagal di kotak input agar mudah diperiksa/dicoba lagi.
    els.input.value = failedCodes.map((code) => `https://suno.com/s/${code}`).join("\n");
    updateCounter();
    if (added || dup) {
      saveLocal(); render();
      if (added) ambilJudulSemua(false).catch(() => {}); // judul otomatis agar nama file sesuai judul lagu
    }
    return added;
  } finally {
    adding = false;
  }
}

function updateFormatInfo() {
  const f = els.format.value;
  els.formatInfo.textContent = {
    m4a: t("fmtM4a"),
    mp3: t("fmtMp3"),
    wav: t("fmtWav"),
  }[f] || "";
}

els.format.addEventListener("change", updateFormatInfo);
$("btnTambah").addEventListener("click", tambahDariTeks);
$("btnJudul").addEventListener("click", ambilJudulSemua);
$("btnLibrary").addEventListener("click", ambilLibrary);
$("btnMulai").addEventListener("click", async () => {
  if (running || adding) return;
  // Token (bila ditempel di kotak library) ditangkap ke memori untuk lagu privat, lalu kotaknya dikosongkan.
  if (els.token.value.trim()) { sessionToken = els.token.value.trim(); els.token.value = ""; }
  // Alur satu klik: link di kotak langsung masuk daftar (link pendek dibuka dulu), lalu batch berjalan.
  if (els.input.value.trim()) await tambahDariTeks();
  const selected = [...items.values()].filter((i) => i.checked && i.status !== "selesai");
  if (!selected.length) {
    els.ringkasan.textContent = t("noSelected");
    return;
  }
  runBatch(selected, els.format.value);
});
els.ulangi.addEventListener("click", () => {
  runBatch([...items.values()].filter((i) => i.status === "gagal" || i.status === "antre"), els.format.value);
});
els.jeda.addEventListener("click", () => {
  if (!running) return;
  paused = !paused;
  els.jeda.textContent = paused ? t("resumeBtn") : t("pauseBtn");
  if (paused) els.ringkasan.textContent = t("pausedMsg");
});
els.zip.addEventListener("click", () => downloadZip());
els.pilihSemua.addEventListener("click", () => {
  for (const i of items.values()) i.checked = true;
  render();
});
els.hapusPilih.addEventListener("click", () => {
  for (const i of [...items.values()]) if (i.checked) items.delete(i.id);
  saveLocal(); render();
});
els.hapusSelesai.addEventListener("click", () => {
  for (const i of [...items.values()]) if (i.status === "selesai") items.delete(i.id);
  saveLocal(); render();
});
els.fileImport.addEventListener("change", async () => {
  const f = els.fileImport.files[0];
  if (!f) return;
  els.input.value = await f.text();
  await tambahDariTeks();
  els.fileImport.value = "";
});

/* ---------- penghitung link, bersihkan, tema, bahasa, popup donasi ---------- */

const hitungEl = $("hitungLink");
function updateCounter() {
  if (!hitungEl) return;
  const n = parseTargets(els.input.value).length;
  hitungEl.textContent = `${n} / 100 ${t("linksUnit")}`;
}
els.input.addEventListener("input", updateCounter);

const btnBersih = $("btnBersih");
if (btnBersih) btnBersih.addEventListener("click", () => {
  els.input.value = ""; updateCounter(); els.input.focus();
});

const btnTema = $("btnTema");
if (btnTema) btnTema.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("sb-theme", next); } catch { /* abaikan */ }
});

const tautanBahasa = $("tautanBahasa");
if (tautanBahasa) tautanBahasa.addEventListener("click", () => {
  try { localStorage.setItem("sb-lang", LANG === "en" ? "id" : "en"); } catch { /* abaikan */ }
});

const popup = $("donatePopup");
if (popup) {
  let never = false;
  try { never = localStorage.getItem("sb-donate-never") === "1"; } catch { /* abaikan */ }
  const closePopup = () => {
    popup.hidden = true;
    document.body.classList.remove("popup-open");
    if ($("donateNever") && $("donateNever").checked) {
      try { localStorage.setItem("sb-donate-never", "1"); } catch { /* abaikan */ }
    }
  };
  $("donateClose")?.addEventListener("click", closePopup);
  $("donateLater")?.addEventListener("click", closePopup);
  popup.addEventListener("click", (e) => { if (e.target === popup) closePopup(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !popup.hidden) closePopup(); });
  if (!never) {
    setTimeout(() => {
      popup.hidden = false;
      document.body.classList.add("popup-open");
      $("donateClose")?.focus();
    }, 5000);
  }
}

loadLocal();
render();
updateFormatInfo();
updateCounter();
