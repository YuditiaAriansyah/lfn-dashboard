// LFN UI kit: penanda kesegaran data dan keadaan kosong, dipakai halaman Operasional dan SCM.
const BULAN = ["Jan","Feb","Mar","Apr","Mei","Jun","Jul","Agt","Sep","Okt","Nov","Des"];
const pad = n => String(n).padStart(2, "0");
const ymdOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const utc = s => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
export const dayDiff = (a, b) => Math.round((utc(a) - utc(b)) / 864e5);
export const tglPendek = s => { const [y, m, d] = s.split("-").map(Number); return `${d} ${BULAN[m - 1]} ${y}`; };
const toDate = t => !t ? null : t.toDate ? t.toDate() : t.seconds ? new Date(t.seconds * 1000) : t instanceof Date ? t : null;
const jam = d => d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });

/** "baru saja", "12 mnt lalu", "3 jam lalu", "kemarin 17.20", "9 Des 08.15" */
export function ago(t, now = new Date()){
  const d = toDate(t); if (!d) return "";
  const min = Math.round((now - d) / 6e4);
  if (min < 1) return "baru saja";
  if (min < 60) return `${min} mnt lalu`;
  const days = dayDiff(ymdOf(now), ymdOf(d));
  if (days === 0) return `${Math.round(min / 60)} jam lalu`;
  if (days === 1) return `kemarin ${jam(d)}`;
  return `${d.getDate()} ${BULAN[d.getMonth()]} ${jam(d)}`;
}

/**
 * Status kesegaran laporan. Laporan tanggal D biasanya diunggah pagi hari D+1,
 * jadi laporan kemarin masih dihitung terbaru.
 */
export function freshness(lastDate, now = new Date()){
  if (!lastDate) return { tone: "none", tag: "Belum ada data" };
  const lag = dayDiff(ymdOf(now), lastDate);
  if (lag <= 1) return { tone: "good", tag: "Terbaru", lag };
  return { tone: lag <= 3 ? "warn" : "crit", tag: `Tertunda ${lag - 1} hari`, lag };
}

/**
 * Isi chip sumber data di header.
 * opt: { lastDate, viewDate, uploadedAt, hasView } — hasView=false bila tanggal terpilih tidak punya laporan.
 */
export function paintSource(chip, opt){
  const dot = chip.querySelector(".live-dot"), txt = chip.querySelector("#src-text");
  let tag = chip.querySelector(".fresh-tag");
  if (!tag) { tag = document.createElement("span"); tag.className = "fresh-tag"; chip.appendChild(tag); }
  const f = freshness(opt.lastDate);
  dot.className = `live-dot fresh-${f.tone}${f.tone === "good" ? " pulse" : ""}`;
  dot.style.background = "";
  if (!opt.lastDate) { txt.innerHTML = "<b>Belum ada data</b>"; tag.hidden = true; chip.title = ""; return; }
  const up = ago(opt.uploadedAt);
  const view = opt.viewDate || opt.lastDate;
  let tagTone = f.tone, tagTxt = f.tag;
  const per = opt.viewLabel ? `Periode <b>${opt.viewLabel}</b>` : null;
  if (opt.hasView === false) {
    txt.innerHTML = per || `Melihat <b>${tglPendek(view)}</b>`;
    tagTone = "warn"; tagTxt = "Tanpa laporan";
  } else if (view < opt.lastDate) {
    txt.innerHTML = per || `Melihat <b>${tglPendek(view)}</b>`;
    tagTone = "none"; tagTxt = "Arsip";
  } else {
    txt.innerHTML = `Data s.d. <b>${tglPendek(opt.lastDate)}</b>${up ? ` · diunggah ${up}` : ""}`;
  }
  tag.className = `fresh-tag ${tagTone === "none" ? "" : tagTone}`;
  tag.textContent = tagTxt; tag.hidden = false;
  chip.title = `Laporan terbaru: ${tglPendek(opt.lastDate)}${up ? ` (diunggah ${up})` : ""} — ${f.tone === "good" ? "sudah masuk" : f.tag.toLowerCase()}`;
}

/* ---------- keadaan kosong ---------- */
export const EMPTY_ICON = {
  nodata: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16"/><path d="M7 16v-3M12 16V8M17 16v-5" stroke-dasharray="2 2.2"/></svg>',
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  error: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.1"/></svg>',
  upload: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M9.5 14.5l5 3M14.5 14.5l-5 3"/></svg>'
};

/** Tampilkan kartu kosong/galat. opt: { icon, action: { label, onClick } } */
export function showEmptyState(title, text, opt = {}){
  const $ = id => document.getElementById(id);
  $("skel")?.setAttribute("hidden", "");
  const dot = document.querySelector("#src-chip .live-dot"); if (dot) dot.className = "live-dot fresh-none";
  $("content").hidden = true; $("empty").hidden = false;
  $("empty-ic").innerHTML = opt.icon ? EMPTY_ICON[opt.icon] || "" : "";
  $("empty-title").textContent = title; $("empty-text").textContent = text || "";
  const btn = $("empty-act");
  btn.hidden = !opt.action;
  if (opt.action) { btn.textContent = opt.action.label; btn.onclick = opt.action.onClick; }
}

/** Banner untuk tanggal tanpa laporan. Panggil dengan null untuk menyembunyikan. */
export function dayBanner(el, opt){
  if (!opt) { el.hidden = true; return; }
  el.innerHTML = `${EMPTY_ICON.calendar}<div class="txt"><b>Belum ada laporan untuk ${opt.label || tglPendek(opt.date)}.</b> <span>${opt.note || ""}</span></div>`
    + (opt.goto ? `<button type="button" class="btn-act">Lihat laporan ${tglPendek(opt.goto)}</button>` : "");
  el.querySelector(".btn-act")?.addEventListener("click", () => opt.onGo(opt.goto));
  el.hidden = false;
}
