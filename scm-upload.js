// Parser & penyimpan data SCM dari tiga template Excel SCM (dipakai apa adanya, tanpa ubah format):
//   1. TEMPLATE LAPORAN STOCK HARIAN       -> scmStock/{YYYY-MM-DD}_{site}  (snapshot per tanggal & site)
//   2. TEMPLATE CONSIGNMENT (13 sheet)     -> scmCons/{YYYY-MM}_{site}      (pemakaian consignment per bulan & site)
//   3. TEMPLATE PENGELUARAN ITEM STOCK     -> scmOut/{YYYY-MM-DD}           (pengeluaran gudang per tanggal)
//   scmMeta/master = { lastDate, sites, updatedAt, updatedBy }
import { doc, getDoc, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const XLSX_URL = "https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs";
let XLSX = null;

const pad = n => String(n).padStart(2, "0");
const norm = v => String(v ?? "").trim().replace(/\s+/g, " ").toUpperCase();
function serialToYmd(v){ const d = new Date(Math.round((v - 25569) * 86400000)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`; }
function toYmd(v){
  if (v == null || v === "") return null;
  if (typeof v === "number" && v > 20000 && v < 80000) return serialToYmd(v);
  const t = String(v).trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/); if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  return null;
}
function num(v){
  if (v == null || v === "") return null;
  if (typeof v === "number") return isFinite(v) ? v : null;
  let t = String(v).trim().replace(/\s|Rp/gi, "");
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  else t = t.replace(",", ".");
  const n = Number(t); return t === "" || isNaN(n) ? null : n;
}
const txt = v => { const t = String(v ?? "").trim(); return t === "" ? null : t; };
// "SUNGAI DUA" -> "Sungai Dua", "SEBAMBAN (TBR)" -> "Sebamban (TBR)"
export function titleSite(v){
  const t = String(v ?? "").trim().replace(/\s+/g, " ");
  if (!t) return null;
  return t.split(/(\(.*?\))/).map(p => p.startsWith("(") ? p.toUpperCase() : p.toLowerCase().replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toUpperCase())).join("");
}
export const slug = s => String(s || "tanpa-site").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const TIPE = { SPAREPARTS: "Sparepart", OIL: "Oil & coolant", TYRE: "Tyre" };

function grid(ws){ return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true }); }
// tanggal di kepala laporan (4 baris teratas): sel berformat tanggal
function headDate(ws){
  const range = XLSX.utils.decode_range(ws["!ref"] || "A1");
  for (let r = 0; r <= Math.min(4, range.e.r); r++) for (let c = 0; c <= range.e.c; c++) {
    const cell = ws[XLSX.utils.encode_cell({ r, c })];
    if (cell && cell.t === "n" && cell.z && XLSX.SSF.is_date(cell.z)) return serialToYmd(cell.v);
    if (cell && cell.t === "d") return toYmd(cell.w || cell.v);
  }
  // cadangan: angka seri tanggal Excel (2010-2100) atau teks tanggal di kepala laporan
  for (let r = 0; r <= Math.min(4, range.e.r); r++) for (let c = 0; c <= range.e.c; c++) {
    const cell = ws[XLSX.utils.encode_cell({ r, c })];
    if (!cell) continue;
    if (cell.t === "n" && cell.v >= 40179 && cell.v < 73051) return serialToYmd(cell.v);
    if (cell.t === "s") { const y = toYmd(cell.v); if (y) return y; }
  }
  return null;
}
// cari baris judul tabel yang memuat semua kolom wajib; kembalikan {row, col:{LABEL:index}}
function findHeader(rows, must, from = 0, not = []){
  for (let r = from; r < rows.length; r++) {
    const labels = (rows[r] || []).map(norm);
    if (must.every(m => labels.includes(m)) && !not.some(m => labels.includes(m))) {
      const col = {}; labels.forEach((l, i) => { if (l && !(l in col)) col[l] = i; });
      return { row: r, col };
    }
  }
  return null;
}
const get = (row, col, ...names) => { for (const n of names) if (n in col) return row[col[n]]; return null; };
const isTotalRow = row => (row || []).some(v => /^\s*(GRAND\s+)?TOTAL/i.test(String(v ?? "")));

/* ---------------- 1. Laporan stock harian ---------------- */
function parseStock(wb, warnings){
  const ws = wb.Sheets["STOCK"] || wb.Sheets[wb.SheetNames[0]];
  const rows = grid(ws);
  const date = headDate(ws);
  let site = null;
  rows.slice(0, 5).forEach(r => (r || []).forEach((v, i) => { if (!site && /^SITE\s*:?$/i.test(String(v ?? "").trim())) site = titleSite(r.slice(i + 1).find(x => x != null && String(x).trim())); }));
  const reH = findHeader(rows, ["KODE", "DESKRIPSI", "MIN", "MAX", "SOH"]);
  const tyH = findHeader(rows, ["KODE", "DESKRIPSI", "ACTUAL", "DIRAKIT", "SOH"]);
  const oiH = findHeader(rows, ["KODE", "DESKRIPSI", "ACTUAL"], 0, ["DIRAKIT", "MIN"]);
  const take = (h, fn) => {
    const out = []; if (!h) return out;
    for (let r = h.row + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      if (findHeader([row], ["KODE", "DESKRIPSI"])) break;               // tabel berikutnya
      const kode = txt(get(row, h.col, "KODE")), ds = txt(get(row, h.col, "DESKRIPSI"));
      if (!kode && !ds) { if (out.length) break; else continue; }       // baris subtotal / kosong = akhir tabel
      if (isTotalRow(row)) break;
      out.push(fn(row, h.col, kode, ds));
    }
    return out;
  };
  const reorder = take(reH, (r, c, k, ds) => ({ k, pn: txt(get(r, c, "PART NUMBER")), ds, min: num(get(r, c, "MIN")), max: num(get(r, c, "MAX")),
    ots: num(get(r, c, "OTS")), soh: num(get(r, c, "SOH")), ro: num(get(r, c, "REORDER")), rf: num(get(r, c, "REFILL")),
    uom: txt(get(r, c, "OUM", "UOM")), kat: txt(get(r, c, "KATEGORI")), st: txt(get(r, c, "STATUS")) }));
  const tyre = take(tyH, (r, c, k, ds) => { const act = num(get(r, c, "ACTUAL")), rk = num(get(r, c, "DIRAKIT"));
    return { k, pn: txt(get(r, c, "PART NUMBER")), ds, act, rk, soh: num(get(r, c, "SOH")) ?? ((act || 0) + (rk || 0)) }; });
  const oil = take(oiH, (r, c, k, ds) => ({ k, pn: txt(get(r, c, "PART NUMBER")), ds, act: num(get(r, c, "ACTUAL")) }));
  if (!date) warnings.push("Tanggal laporan tidak ditemukan di kepala laporan (baris 2).");
  if (!site) warnings.push("Site tidak ditemukan (sel 'SITE :').");
  if (!reH) warnings.push("Tabel 'Item yang perlu reorder' tidak ditemukan.");
  return { kind: "stock", date, site, reorder, tyre, oil, counts: { reorder: reorder.length, tyre: tyre.length, oil: oil.length } };
}

/* ---------------- 2. Consignment ---------------- */
function parseCons(wb, warnings){
  const rowsOut = []; let site = null, date = null; const sheets = [];
  for (const name of wb.SheetNames) {
    const key = norm(name).split(" ")[0];
    if (!TIPE[key]) continue;
    const ws = wb.Sheets[name], rows = grid(ws);
    const h = findHeader(rows, ["KODE BARANG", "NAMA BARANG"]);
    if (!h) { warnings.push(`Sheet '${name}': judul kolom tidak ditemukan, dilewati.`); continue; }
    date ||= headDate(ws);
    rows.slice(0, h.row).forEach(r => (r || []).forEach(v => { const m = String(v ?? "").match(/SITE\s*PROYEK\s*:\s*(.+)/i); if (m && !site) site = titleSite(m[1]); }));
    const vendor = norm(name).split(" ").slice(1).join(" ") || name;
    sheets.push(name);
    for (let r = h.row + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      if (isTotalRow(row)) break;
      const nm = txt(get(row, h.col, "NAMA BARANG")), k = txt(get(row, h.col, "KODE BARANG"));
      if (!nm && !k) continue;
      const q = num(get(row, h.col, "TOTAL QTY", "QTY")), hd = num(get(row, h.col, "HARGA DISKON")), hg = num(get(row, h.col, "HARGA"));
      const price = hd ?? hg;
      let tot = num(get(row, h.col, "TOTAL HARGA"));
      if (!tot && q != null && price != null) tot = q * price;
      const d = toYmd(get(row, h.col, "TANGGAL"));
      rowsOut.push({ d, tipe: TIPE[key], vendor, k, pn: txt(get(row, h.col, "PART NUMBER")), nm, q, uom: txt(get(row, h.col, "SATUAN")),
        h: price, tot: tot ?? null, unit: txt(get(row, h.col, "UNIT")), kat: txt(get(row, h.col, "KATEGORI")) || (key === "TYRE" ? "TYRE" : key === "OIL" ? "OIL" : null) });
    }
  }
  const noDate = rowsOut.filter(r => !r.d).length;
  rowsOut.forEach(r => { r.d ||= date; });
  if (noDate) warnings.push(`${noDate} baris tanpa TANGGAL memakai tanggal laporan ${date || "-"}.`);
  if (!site) warnings.push("Site tidak ditemukan (sel 'SITE PROYEK :').");
  const months = [...new Set(rowsOut.map(r => r.d?.slice(0, 7)).filter(Boolean))].sort();
  return { kind: "cons", site, date, rows: rowsOut.filter(r => r.d), months, sheets, counts: { rows: rowsOut.length, sheets: sheets.length } };
}

/* ---------------- 3. Pengeluaran item stock ---------------- */
function parseOut(wb, warnings){
  const ws = wb.Sheets[wb.SheetNames[0]], rows = grid(ws);
  const date = headDate(ws);
  const h = findHeader(rows, ["NAMA BARANG", "NAMA PROYEK", "JML"]);
  const out = [];
  if (h) for (let r = h.row + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (isTotalRow(row)) break;
    const nm = txt(get(row, h.col, "NAMA BARANG")), k = txt(get(row, h.col, "KODE BAR", "KODE BARANG", "KODE"));
    if (!nm && !k) continue;
    out.push({ k, pn: txt(get(row, h.col, "PART NUMBER")), nm, uom: txt(get(row, h.col, "SATUAN")), proj: titleSite(get(row, h.col, "NAMA PROYEK")),
      kat: txt(get(row, h.col, "KATEGORI")), q: num(get(row, h.col, "JML")), tot: num(get(row, h.col, "TOTAL HARGA")) });
  }
  if (!date) warnings.push("Tanggal pengeluaran tidak ditemukan di kepala laporan (baris 2).");
  return { kind: "out", date, rows: out, counts: { rows: out.length } };
}

export async function parseScmFile(file){
  if (!XLSX) XLSX = await import(XLSX_URL);
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false });
  const warnings = [], errors = [];
  const names = wb.SheetNames.map(norm);
  const first = grid(wb.Sheets[wb.SheetNames[0]]).slice(0, 4).flat().map(norm).join(" ");
  let res;
  if (names.includes("STOCK") || first.includes("MONITORING STOCK")) res = parseStock(wb, warnings);
  else if (names.some(n => TIPE[n.split(" ")[0]])) res = parseCons(wb, warnings);
  else if (first.includes("PENGELUARAN")) res = parseOut(wb, warnings);
  else { errors.push("Format file tidak dikenali. Gunakan template Laporan Stock Harian, Consignment, atau Pengeluaran Item Stock."); res = { kind: null }; }
  if (res.kind && !res.date) errors.push("Tanggal laporan tidak terbaca.");
  if (res.kind === "stock" && !res.site) errors.push("Site tidak terbaca.");
  if (res.kind === "cons" && !res.site) errors.push("Site tidak terbaca.");
  return { ...res, fileName: file.name, warnings, errors };
}

/* ---------------- simpan ---------------- */
export async function saveScm(db, parsedList, userEmail){
  const stamp = { updatedAt: serverTimestamp(), updatedBy: userEmail };
  const ops = []; const dates = [], sites = new Set();
  for (const p of parsedList) {
    if (p.errors?.length) continue;
    if (p.kind === "stock") {
      ops.push([doc(db, "scmStock", `${p.date}_${slug(p.site)}`), { date: p.date, site: p.site, reorder: p.reorder, tyre: p.tyre, oil: p.oil, fileName: p.fileName, ...stamp }]);
      dates.push(p.date); sites.add(p.site);
    } else if (p.kind === "cons") {
      // isi bulan yang ada di file menggantikan data consignment bulan itu untuk site yang sama
      for (const m of p.months) ops.push([doc(db, "scmCons", `${m}_${slug(p.site)}`), { month: m, site: p.site, rows: p.rows.filter(r => r.d.startsWith(m)), fileName: p.fileName, ...stamp }]);
      dates.push(p.date); sites.add(p.site);
    } else if (p.kind === "out") {
      ops.push([doc(db, "scmOut", p.date), { date: p.date, rows: p.rows, fileName: p.fileName, ...stamp }]);
      dates.push(p.date);
    }
  }
  const metaRef = doc(db, "scmMeta", "master");
  const prev = await getDoc(metaRef); const pm = prev.exists() ? prev.data() : {};
  const lastDate = [pm.lastDate, ...dates].filter(Boolean).sort().at(-1) || null;
  ops.push([metaRef, { lastDate, sites: [...new Set([...(pm.sites || []), ...sites])], ...stamp }]);
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db);
    ops.slice(i, i + 400).forEach(([ref, data]) => b.set(ref, data));
    await b.commit();
  }
  return { written: ops.length - 1, lastDate };
}

/* ---------------- simpan satu dokumen (grid / form input) ---------------- */
// col: scmStock | scmCons | scmOut; meta: { date: tanggal data terakhir, site } untuk scmMeta/master
export async function saveScmDoc(db, col, id, data, userEmail, meta = {}){
  const stamp = { updatedAt: serverTimestamp(), updatedBy: userEmail };
  const metaRef = doc(db, "scmMeta", "master");
  const prev = await getDoc(metaRef); const pm = prev.exists() ? prev.data() : {};
  const b = writeBatch(db);
  b.set(doc(db, col, id), { ...data, ...stamp });
  b.set(metaRef, {
    lastDate: [pm.lastDate, meta.date].filter(Boolean).sort().at(-1) || null,
    sites: [...new Set([...(pm.sites || []), ...(meta.site ? [meta.site] : [])])], ...stamp });
  await b.commit();
}
