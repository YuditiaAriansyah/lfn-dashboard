// Kode bersama halaman Operasional dan Layar TV.

/* ---- site ---- */
// Sub-site digabung ke site induknya: "Sebamban (TBR)" -> "Sebamban", "Tanjung (MCM)" -> "Tanjung"
export const baseSite = s => String(s ?? "").trim().replace(/\s+/g, " ").replace(/\s*\([^)]*\)\s*$/, "");
const normSite = v => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();

// daftar site Master tanpa sub-site (urutan dipertahankan)
export const baseSites = list => [...new Set((list || []).map(baseSite).filter(Boolean))];

// seragamkan nama site satu hari ke Master lalu ke site induk; baris stok sub-site dijumlah ke induknya
export function canonDay(day, siteOrder){
  const map = new Map((siteOrder || []).map(s => [normSite(s), s]));
  ["ritase", "job", "catatan", "alat", "breakdown", "stok"].forEach(k => (day[k] || []).forEach(r => {
    if (r.s != null) r.s = baseSite(map.get(normSite(r.s)) ?? String(r.s).trim());
  }));
  if (day.stok?.length) {
    const by = new Map();
    day.stok.forEach(r => {
      const o = by.get(r.s);
      if (!o) { by.set(r.s, { ...r }); return; }
      ["st", "rom", "bg"].forEach(f => { if (r[f] != null) o[f] = (o[f] || 0) + r[f]; });
    });
    day.stok = [...by.values()];
  }
  return day;
}
// plan / bulanan / kapasitas: site sub digabung ke induk
export const baseRows = rows => (rows || []).map(r => r.s != null ? { ...r, s: baseSite(r.s) } : r);

/* ---- stockpile ---- */
// Status dari persen terisi: <30 kritis rendah, 30-45 waspada, 45-85 normal, 85-100 hampir penuh, >100 melebihi kapasitas
export const STOCK_PCT = { kr: 30, ws: 45, hp: 85 };
export const STOCK_LABEL = { kritis: "Kritis rendah", waspada: "Waspada", aman: "Normal", hampir: "Hampir penuh", penuh: "Melebihi kapasitas", nolim: "Tanpa batas", none: "No data" };
export const STOCK_RANGE = { kritis: "di bawah 30%", waspada: "30\u201345%", aman: "45\u201385%", hampir: "85\u2013100%", penuh: "di atas 100%" };
// hampir penuh & melebihi kapasitas = hijau tua: stok port penuh menguntungkan LFN (bukan status bahaya)
export const STOCK_TONE = { kritis: "crit", waspada: "warn", aman: "good", hampir: "full", penuh: "over", nolim: "none", none: "none" };
// warna isi tangki, dipakai halaman Operasional dan Layar TV
export const STOCK_COLOR = { crit: "#c83838", warn: "#fcb316", good: "#2e9f4f", full: "#1b5f2e", over: "#0e3018", none: "#8a9ab3" };

// kapasitas & batas (ton) per site induk. Bila kapasitas terisi, batas = STOCK_PCT x kapasitas;
// batas ton dari Excel (atau format lama persen lo/hi) hanya dipakai untuk site tanpa kapasitas
export function capOf(stokcap){
  const out = {};
  (stokcap || []).filter(r => r.s).forEach(r0 => {
    const r = r0.kr == null && r0.hp == null && r0.cap > 0 && (r0.lo != null || r0.hi != null)
      ? { ...r0, kr: r0.lo != null ? r0.cap * r0.lo / 100 : null, ws: r0.lo != null ? r0.cap * r0.lo / 100 : null, hp: r0.hi != null ? r0.cap * r0.hi / 100 : null } : r0;
    const s = baseSite(r.s), o = out[s];
    if (!o) { out[s] = { ...r, s }; return; }
    ["cap", "kr", "ws", "hp"].forEach(f => { if (r[f] != null) o[f] = (o[f] || 0) + r[f]; });
  });
  Object.values(out).forEach(o => { if (o.cap > 0) Object.entries(STOCK_PCT).forEach(([f, p]) => { o[f] = o.cap * p / 100; }); });
  return out;
}
export function stockLevel(st, c){
  if (st == null || !c) return "none";
  if (c.cap > 0 && st > c.cap) return "penuh";
  if (c.hp > 0 && st >= c.hp) return "hampir";
  if (c.kr > 0 && st < c.kr) return "kritis";
  if (c.ws > 0 && st < c.ws) return "waspada";
  return c.kr > 0 || c.ws > 0 || c.hp > 0 ? "aman" : "nolim";
}
// riwayat stok satu site dalam bulan tanggal terpilih, sampai tanggal itu
export function stockSeries(DAYS, site, date){
  const ym = date.slice(0, 7);
  return Object.keys(DAYS).filter(d => d.startsWith(ym) && d <= date).sort()
    .map(d => { const r = (DAYS[d].stok || []).find(x => x.s === site && x.st != null); return r ? { d, ...r } : null; }).filter(Boolean);
}

// geser tanggal "YYYY-MM-DD" sebanyak n hari
export const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export const COVER_DAYS = 7;
// kecepatan barging: rata-rata per hari dari 7 hari terakhir sampai tanggal itu (boleh melewati awal bulan).
// Hari dengan barging 0 ikut dihitung; hari yang belum diinput tidak, supaya kecepatannya tidak terlihat lebih rendah
export function bargingRate(DAYS, site, date){
  let total = 0, n = 0;
  for (let i = 0; i < COVER_DAYS; i++) {
    const r = (DAYS[addDays(date, -i)]?.stok || []).find(x => x.s === site && x.bg != null);
    if (r) { total += r.bg; n++; }
  }
  return { avg: n ? total / n : null, n };
}

/* ---- grafik tren stok gabungan (% dari kapasitas) ---- */
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agt", "Sep", "Okt", "Nov", "Des"];
const mode = arr => { const m = new Map(); arr.forEach(v => m.set(v, (m.get(v) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0]; };
const pctFmt = v => `${Math.round(v)}%`;

// batas bersama dalam % kapasitas (nilai yang paling banyak dipakai site)
export function sharedLimits(items){
  const withCap = items.filter(x => x.c?.cap > 0);
  const pick = f => { const v = withCap.map(x => x.c[f] > 0 ? Math.round(x.c[f] / x.c.cap * 100) : null).filter(v => v != null); return v.length ? mode(v) : null; };
  const kr = pick("kr"), ws = pick("ws"), hp = pick("hp");
  const same = f => withCap.every(x => !(x.c[f] > 0) || Math.round(x.c[f] / x.c.cap * 100) === { kr, ws, hp }[f]);
  return { kr, ws, hp, same: same("kr") && same("ws") && same("hp") };
}

/* items: [{ site, color, c, series:[{d, st}] }]; date: "YYYY-MM-DD"
   th: warna tema { grid, axis, text, text2, band, line, surface, font } */
export function stockTrendSvg(items, date, th, o = {}){
  const DD = +date.slice(8, 10), mon = BULAN[+date.slice(5, 7) - 1];
  const W = o.w || 640, H = o.h || 300, m = { t: 14, r: 46, b: 26, l: 40 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
  const lim = sharedLimits(items);
  const pts = items.filter(x => x.c?.cap > 0).map(x => ({ ...x, p: x.series.map(r => ({ day: +r.d.slice(8, 10), v: r.st / x.c.cap * 100, r })) }));
  const vmax = Math.max(100, ...pts.flatMap(x => x.p.map(q => q.v)));
  const yMax = Math.ceil(vmax / 20) * 20 + (vmax > 100 ? 0 : 0);
  const xd = d => m.l + (DD > 1 ? (d - 1) / (DD - 1) * iw : iw / 2), y = v => m.t + ih - v / yMax * ih;
  const fs = o.fs || 11;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Tren stok port semua site dalam persen kapasitas, ${mon}" style="font:${fs}px ${th.font || "Inter,sans-serif"}">`;
  // pita aman
  if (lim.ws != null && lim.hp != null && lim.hp > lim.ws) s += `<rect x="${m.l}" y="${y(lim.hp)}" width="${iw}" height="${y(lim.ws) - y(lim.hp)}" fill="${th.band}" opacity="${th.bandOpacity ?? .14}"/>`;
  // sumbu kiri
  for (let v = 0; v <= yMax; v += 20) s += `<line x1="${m.l - 4}" x2="${m.l}" y1="${y(v)}" y2="${y(v)}" stroke="${th.axis}"/><text x="${m.l - 7}" y="${y(v) + fs * .35}" text-anchor="end" fill="${th.text2}">${v}%</text>`;
  s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}" stroke="${th.axis}"/>`;
  // garis batas + label kanan
  const refs = [[100, "100%"], [lim.hp, null], [lim.ws, null], [lim.kr, null]].filter(([v], i, a) => v != null && a.findIndex(z => z[0] === v) === i);
  refs.forEach(([v]) => s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${th.ref || th.text2}" stroke-dasharray="5 4" opacity=".75"/><text x="${W - m.r + 6}" y="${y(v) + fs * .35}" fill="${th.text2}">${pctFmt(v)}</text>`);
  // label hari
  const step = DD > 16 ? 4 : 2;
  for (let d = 1; d <= DD; d += step) s += `<text x="${xd(d)}" y="${H - 8}" text-anchor="middle" fill="${th.text2}">${d} ${mon}</text>`;
  // garis per site
  pts.forEach(x => {
    if (x.p.length > 1) s += `<path d="${x.p.map((q, i) => (i ? "L" : "M") + xd(q.day).toFixed(1) + "," + y(q.v).toFixed(1)).join(" ")}" fill="none" stroke="${x.color}" stroke-width="${o.lw || 2.2}" stroke-linejoin="round" stroke-linecap="round"/>`;
    x.p.forEach(q => s += `<circle cx="${xd(q.day).toFixed(1)}" cy="${y(q.v).toFixed(1)}" r="${o.r || 3.6}" fill="${x.color}" stroke="${th.surface}" stroke-width="1.5"/>`);
  });
  // area hover per hari
  for (let d = 1; d <= DD; d++) { const half = DD > 1 ? iw / (DD - 1) / 2 : iw / 2;
    s += `<rect class="hs" data-day="${d}" x="${xd(d) - half}" y="${m.t}" width="${half * 2}" height="${ih}" fill="transparent"/>`; }
  s += `</svg>`;
  return { svg: s, lim, noCap: items.filter(x => !(x.c?.cap > 0)).map(x => x.site), pts };
}
