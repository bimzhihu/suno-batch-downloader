"use strict";

/* Suno Batch Downloader — semua proses (unduh, konversi, ZIP) berjalan di browser.
   Sumber audio Suno saat ini adalah M4A di CloudFront; URL-nya berpola tetap dari ID lagu
   sehingga bisa dibentuk langsung tanpa API key. MP3/WAV dibuat lokal dari M4A tersebut. */

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const CLOUDFRONT = (id) => `https://d2lwuy8qc234o3.cloudfront.net/1/clip/${id}.m4a`;
const CDN_MP3_LAMA = (id) => `https://cdn1.suno.ai/${id}.mp3`;
const STORAGE_KEY = "suno-batch-downloader.items.v1";

const $ = (id) => document.getElementById(id);
const els = {
  input: $("inputLinks"), parseInfo: $("parseInfo"), fileImport: $("fileImport"),
  token: $("tokenAkun"), halaman: $("halamanAkun"), libraryInfo: $("libraryInfo"),
  format: $("formatPilih"), formatInfo: $("formatInfo"),
  mulai: $("btnMulai"), jeda: $("btnJeda"), ulangi: $("btnUlangi"), zip: $("btnZip"),
  pilihSemua: $("btnPilihSemua"), hapusPilih: $("btnHapusPilih"), hapusSelesai: $("btnHapusSelesai"),
  tbody: $("isiTabel"), ringkasan: $("ringkasan"),
};

/** @type {Map<string, {id:string,title:string,status:string,note:string,blob:Blob|null,filename:string,checked:boolean,controller:AbortController|null}>} */
const items = new Map();
let running = false;
let paused = false;
let workers = []; // AbortController per lagu yang sedang jalan

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function withTimeout(ms) {
  const c = new AbortController();
  setTimeout(() => c.abort(new Error("timeout")), ms);
  return c;
}

function parseIds(text) {
  const found = String(text || "").match(UUID_RE) || [];
  return [...new Set(found.map((s) => s.toLowerCase()))];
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

function fmtSize(bytes) {
  if (!bytes) return "—";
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
  const note = item.note ? ` <span>${esc(item.note)}</span>` : "";
  switch (item.status) {
    case "selesai": return `<span class="ok">Selesai${note ? " —" : ""}</span>${note}`;
    case "gagal": return `<span class="bad">Gagal${note ? " —" : ""}</span>${note}`;
    case "unduh": case "konversi":
      return `<span class="run">${item.status === "unduh" ? "Mengunduh" : "Mengonversi"}…</span>${note}`;
    default: return `<span>Antre${note ? " —" : ""}</span>${note}`;
  }
}

function buildRow(item) {
  const tr = document.createElement("tr");
  tr.dataset.id = item.id;

  const tdCheck = document.createElement("td");
  const cb = document.createElement("input");
  cb.type = "checkbox"; cb.checked = item.checked;
  cb.setAttribute("aria-label", `Pilih ${item.title || item.id}`);
  cb.addEventListener("change", () => { item.checked = cb.checked; });
  tdCheck.appendChild(cb);

  const tdTitle = document.createElement("td");
  tdTitle.className = "judul";
  const inp = document.createElement("input");
  inp.type = "text"; inp.value = item.title; inp.placeholder = item.id;
  inp.setAttribute("aria-label", "Judul lagu");
  inp.addEventListener("input", () => { item.title = inp.value.trim(); saveLocal(); });
  tdTitle.appendChild(inp);

  const tdId = document.createElement("td");
  tdId.className = "id"; tdId.textContent = item.id.slice(0, 8) + "…";

  const tdStatus = document.createElement("td");
  tdStatus.className = "status"; tdStatus.innerHTML = statusHtml(item);

  const tdSize = document.createElement("td");
  tdSize.textContent = item.blob ? fmtSize(item.blob.size) : "—";

  const tdAct = document.createElement("td");
  const wrap = document.createElement("div"); wrap.className = "aksi";
  if (item.blob) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = "Unduh file";
    b.addEventListener("click", () => downloadBlob(item.blob, item.filename));
    wrap.appendChild(b);
  }
  const del = document.createElement("button");
  del.type = "button"; del.textContent = "Hapus";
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
    ? "Belum ada lagu. Tempel link di atas untuk mulai."
    : `${all.length} lagu · ${done} selesai · ${fail} gagal · ${run} berjalan`;
  els.ulangi.disabled = !fail || running;
  const anyBlob = all.some((i) => i.blob);
  els.zip.disabled = !anyBlob || running;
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
  // 1) Server pendamping (/api/metadata) — server.py lokal atau fungsi Vercel.
  try {
    const r = await fetch(`/api/metadata?id=${item.id}`, { signal: withTimeout(20000).signal });
    if (r.ok) {
      const data = await r.json();
      if (data.title) item.title = data.title;
      if (data.audio_url) item._audioUrl = data.audio_url;
      return true;
    }
  } catch { /* lanjut ke cara berikutnya */ }

  // 2) CORS proxy publik sebagai cadangan (tanpa server pendamping).
  try {
    const pageUrl = encodeURIComponent(`https://suno.com/song/${item.id}`);
    const r = await fetch(`https://api.allorigins.win/raw?url=${pageUrl}`, { signal: withTimeout(25000).signal });
    if (r.ok) {
      const html = await r.text();
      const t = html.match(/<title>([^<]+)<\/title>/i);
      if (t) item.title = t[1].replace(/\s+by\s+.+?\s*\|\s*Suno$/i, "").trim();
      const m = html.match(/https:\/\/d2lwuy8qc234o3\.cloudfront\.net\/1\/clip\/[0-9a-f-]+\.m4a/i);
      if (m) item._audioUrl = m[0];
      return !!item.title;
    }
  } catch { /* judul tetap kosong → nama file memakai ID, bisa diedit manual */ }
  return false;
}

async function ambilJudulSemua() {
  const targets = [...items.values()].filter((i) => !i.title);
  if (!targets.length) { els.parseInfo.textContent = "Semua lagu sudah punya judul."; return; }
  els.parseInfo.textContent = `Mengambil judul untuk ${targets.length} lagu…`;
  let ok = 0, next = 0;
  const worker = async () => {
    while (next < targets.length) {
      const item = targets[next++];
      if (await fetchMetadata(item)) ok++;
      saveLocal(); renderRow(item);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  els.parseInfo.textContent = `Judul didapat: ${ok} dari ${targets.length}. Yang tersisa bisa kamu ketik manual di kolom judul.`;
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
      lastErr = new Error("file terlalu kecil/tidak valid");
    } catch (e) {
      if (e.name === "AbortError") throw e;
      lastErr = e;
    }
    // …atau lewat server pendamping bila CDN menolak CORS.
    try {
      const blob = await fetchWithProgress(`/api/proxy-audio?url=${encodeURIComponent(url)}`, signal, item);
      if (blob && blob.size > 10000) return blob;
    } catch (e) {
      if (e.name === "AbortError") throw e;
      lastErr = e;
    }
  }
  throw lastErr || new Error("audio tidak ditemukan di semua sumber");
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
    throw new Error("Library MP3 (lamejs) gagal dimuat — periksa koneksi internet, lalu coba lagi");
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
    setStatus(item, "unduh");
    const source = await fetchAudioBlob(item, controller.signal);

    if (format === "m4a") {
      item.blob = source.type.startsWith("audio/mp4") || source.type === ""
        ? new Blob([source], { type: "audio/mp4" }) : source;
      item.filename = fileNameFor(item, "m4a");
    } else {
      setStatus(item, "konversi");
      await sleep(30); // beri UI kesempatan menggambar status sebelum blok konversi
      const decoded = await decodeAudio(source);
      if (format === "wav") {
        item.blob = encodeWav(decoded);
        item.filename = fileNameFor(item, "wav");
      } else {
        const rendered = await resample44100(decoded);
        item.blob = encodeMp3(rendered);
        item.filename = fileNameFor(item, "mp3");
      }
    }
    setStatus(item, "selesai", fmtSize(item.blob.size));
  } catch (e) {
    if (e.name === "AbortError") setStatus(item, "antre", "dibatalkan");
    else setStatus(item, "gagal", e.message || "tidak diketahui");
  } finally {
    workers = workers.filter((c) => c !== controller);
    item.controller = null;
    updateSummary();
  }
}

async function runBatch(list, format) {
  if (running) return;
  running = true; paused = false;
  els.mulai.disabled = true; els.jeda.disabled = false;
  els.jeda.textContent = "Jeda";
  const concurrency = format === "m4a" ? 3 : 2;
  let next = 0;
  const queue = list.filter((i) => i.status !== "selesai");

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
  els.mulai.disabled = false; els.jeda.disabled = true; els.jeda.textContent = "Jeda";
  updateSummary();
}

/* ---------- ZIP ---------- */

async function downloadZip() {
  const ready = [...items.values()].filter((i) => i.blob);
  if (!ready.length) return;
  if (typeof JSZip === "undefined") {
    els.ringkasan.textContent = "Library ZIP gagal dimuat — periksa koneksi internet lalu coba lagi.";
    return;
  }
  els.zip.disabled = true;
  els.zip.textContent = "Membuat ZIP…";
  const zip = new JSZip();
  const used = new Map();
  for (const item of ready) {
    let name = item.filename;
    const n = (used.get(name) || 0) + 1; used.set(name, n);
    if (n > 1) name = name.replace(/(\.[^.]+)$/, ` (${n})$1`);
    zip.file(name, item.blob);
  }
  const blob = await zip.generateAsync(
    { type: "blob", compression: "STORE" },
    (meta) => { els.zip.textContent = `ZIP ${Math.round(meta.percent)}%`; }
  );
  downloadBlob(blob, `suno-batch-${new Date().toISOString().slice(0, 10)}.zip`);
  els.zip.textContent = "Download ZIP";
  updateSummary();
}

/* ---------- library akun ---------- */

async function ambilLibrary() {
  const token = els.token.value.trim();
  if (!token) { els.libraryInfo.textContent = "Tempel token __session dulu."; return; }
  const pages = els.halaman.value;
  els.libraryInfo.className = "hint";
  els.libraryInfo.textContent = "Mengambil library dari akunmu…";
  try {
    const r = await fetch(`/api/library?pages=${pages}`, {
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
    els.libraryInfo.textContent = `Selesai: ${added} lagu baru ditambahkan (total ${data.clips?.length || 0} dari ${pages} halaman).`;
  } catch (e) {
    els.libraryInfo.className = "hint err";
    els.libraryInfo.textContent = `Gagal mengambil library: ${e.message}. Pastikan server pendamping jalan (python server.py) atau sudah deploy ke Vercel — atau pakai mode tempel link.`;
  } finally {
    els.token.value = ""; // token tidak disimpan di mana pun
  }
}

/* ---------- wiring UI ---------- */

function tambahDariTeks() {
  const ids = parseIds(els.input.value);
  let added = 0, dup = 0;
  for (const id of ids) {
    if (items.has(id)) dup++;
    else { addItem(id); added++; }
  }
  els.parseInfo.className = "hint" + (ids.length ? "" : " err");
  els.parseInfo.textContent = ids.length
    ? `Ditambahkan ${added} lagu${dup ? `, ${dup} sudah ada di daftar (dilewati)` : ""}.`
    : "Tidak ditemukan ID/link lagu yang valid. Contoh yang benar: https://suno.com/song/f95d79a3-c5da-408d-8ad8-a1ff0733781b";
  if (added) els.input.value = "";
  saveLocal(); render();
}

function updateFormatInfo() {
  const f = els.format.value;
  els.formatInfo.textContent = {
    m4a: "M4A adalah file asli Suno — diunduh apa adanya, paling kecil dan paling cepat.",
    mp3: "MP3 dibuat dari M4A sumber (320kbps) dan dikonversi lokal di browsermu — tidak ada file yang diunggah.",
    wav: "PERINGATAN: WAV ukurannya ±10x M4A (puluhan MB per lagu) dan kualitasnya sama dengan sumbernya. Cocok untuk diedit. Konversi lokal di browser.",
  }[f] || "";
}

els.format.addEventListener("change", updateFormatInfo);
$("btnTambah").addEventListener("click", tambahDariTeks);
$("btnJudul").addEventListener("click", ambilJudulSemua);
$("btnLibrary").addEventListener("click", ambilLibrary);
$("btnMulai").addEventListener("click", () => {
  const selected = [...items.values()].filter((i) => i.checked && i.status !== "selesai");
  if (!selected.length) {
    els.ringkasan.textContent = "Tidak ada lagu terpilih untuk diunduh. Centang lagu yang diinginkan dulu.";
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
  els.jeda.textContent = paused ? "Lanjut" : "Jeda";
  if (paused) els.ringkasan.textContent = "Dijeda — klik Lanjut untuk meneruskan. Lagu yang sedang berjalan akan selesai dulu.";
});
els.zip.addEventListener("click", downloadZip);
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
  tambahDariTeks();
  els.fileImport.value = "";
});

loadLocal();
render();
updateFormatInfo();
