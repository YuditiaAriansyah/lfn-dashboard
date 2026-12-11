// Upload Excel "Template Input Operasional" -> Firestore (khusus admin).
// Struktur Firestore:
//   opsDaily/{YYYY-MM-DD} : { date, ritase[], job[], catatan[], alat[], breakdown[], stok[], updatedAt, updatedBy }
//   opsMeta/stokcap       : { rows[] kapasitas & batas warna stockpile per site }
//   opsMeta/plan          : { rows[], updatedAt, updatedBy }
//   opsMeta/bulanan       : { rows[], updatedAt, updatedBy }
//   opsMeta/master        : { sites[], lastDate, updatedAt, updatedBy, fileName }
import { doc, getDoc, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const XLSX_URL = "https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs";
const HEADER_ROW = 4; // judul kolom ada di baris 4 setiap sheet

// sheet -> { kolom Excel : field Firestore : tipe }
const SPEC = {
  ritase:    { sheet: "Ritase", cols: [["Tanggal","d","date"],["Shift","sh","text"],["Site","s","text"],["Fleet","f","text"],["Job","j","text"],["Ritase","r","num"],["Tonase","t","num"]] },
  job:       { sheet: "Job", cols: [["Tanggal","d","date"],["Shift","sh","text"],["Site","s","text"],["Fleet","f","text"],["Tipe unit","ty","text"],["Kehadiran orang","k","num"],["Jumlah fleet","fl","num"],["Jumlah unit","u","num"]] },
  catatan:   { sheet: "Catatan", cols: [["Tanggal","d","date"],["Shift","sh","text"],["Site","s","text"],["Kategori","k","text"],["Jam mulai","m","time"],["Jam selesai","e","time"],["Keterangan","x","text"]] },
  alat:      { sheet: "Ketersediaan Alat", cols: [["Tanggal","d","date"],["Shift","sh","text"],["Site","s","text"],["Populasi unit","pop","num"],["Unit breakdown","bd","num"],["Unit standby","sb","num"],["Jam kerja W","w","num"],["Jam standby S","st","num"],["Jam breakdown R","rr","num"]] },
  breakdown: { sheet: "Breakdown", cols: [["Tanggal","d","date"],["Shift","sh","text"],["Site","s","text"],["Kode unit","u","text"],["Jenis alat","ja","text"],["Mulai","m","datetime"],["Selesai","e","datetime"],["Penyebab","p","text"]] },
  plan:      { sheet: "Plan", cols: [["Tahun","y","num"],["Bulan","m","num"],["Site","s","text"],["Plan ritase per hari","pr","num"],["Plan tonase per hari","pt","num"]] },
  bulanan:   { sheet: "Bulanan", cols: [["Tahun","y","num"],["Bulan","m","num"],["Site","s","text"],["Ritase","r","num"],["Tonase","t","num"]] },
  // sheet stockpile opsional: file template lama tanpa sheet ini tetap bisa diunggah
  stok:      { sheet: "Stockpile", optional: true, cols: [["Tanggal","d","date"],["Site","s","text"],["Coal ROM","rom","num"],["Barging","bg","num"],["Stok akhir","st","num"]] },
  stokcap:   { sheet: "Kapasitas Stockpile", optional: true, cols: [["Site","s","text"],["Kapasitas","cap","num"],["Batas kuning %","lo","num"],["Batas hijau %","hi","num"]] },
};
const DAILY_KEYS = ["ritase","job","catatan","alat","breakdown","stok"];

const pad = n => String(n).padStart(2, "0");
function serialToDate(v){ return new Date(Math.round((v - 25569) * 86400000)); } // Excel serial -> UTC Date
function toDate(v){
  if (v == null || v === "") return null;
  if (typeof v === "number") { const d = serialToDate(v); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`; }
  const d = new Date(v); if (isNaN(d)) return undefined;
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
}
function toTime(v){
  if (v == null || v === "") return null;
  if (typeof v === "number") { const mins = Math.round((v % 1) * 1440) % 1440; return `${pad(Math.floor(mins/60))}:${pad(mins%60)}`; }
  const m = String(v).match(/(\d{1,2})[.:](\d{2})/); return m ? `${pad(+m[1])}:${m[2]}` : undefined;
}
function toDateTime(v){
  if (v == null || v === "") return null;
  if (typeof v === "number") { const d = serialToDate(v); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; }
  const d = new Date(v); if (isNaN(d)) return undefined;
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function toNum(v){ if (v == null || v === "") return null; const n = typeof v === "number" ? v : Number(String(v).replace(/\./g,"").replace(",", ".")); return isNaN(n) ? undefined : n; }
const CONV = { date: toDate, time: toTime, datetime: toDateTime, num: toNum, text: v => (v == null || v === "") ? null : String(v).trim() };

let XLSX = null;
export { SPEC, DAILY_KEYS };
export async function parseWorkbook(file){
  if (!XLSX) XLSX = await import(XLSX_URL);
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const errors = [], warnings = [], out = {};

  // master site
  const sites = [], fleets = [];
  const ms = wb.Sheets["Master"];
  const addU = (arr, v) => { if (v != null && String(v).trim() && !arr.includes(String(v).trim())) arr.push(String(v).trim()); };
  if (ms) XLSX.utils.sheet_to_json(ms, { header: 1, range: HEADER_ROW, defval: null })
    .forEach(r => { addU(sites, r[0]); addU(fleets, r[2]); });
  else warnings.push("Sheet 'Master' tidak ditemukan; urutan site mengikuti data.");

  for (const [key, spec] of Object.entries(SPEC)) {
    const ws = wb.Sheets[spec.sheet];
    if (!ws) {
      if (spec.optional) warnings.push(`Sheet '${spec.sheet}' tidak ada; data ${spec.sheet.toLowerCase()} tidak diubah.`);
      else errors.push(`Sheet '${spec.sheet}' tidak ditemukan.`);
      continue;
    }
    const rows = XLSX.utils.sheet_to_json(ws, { range: HEADER_ROW - 1, defval: null, raw: true });
    const headers = (XLSX.utils.sheet_to_json(ws, { header: 1, range: HEADER_ROW - 1 })[0] || []).map(h => String(h || "").trim());
    const missing = spec.cols.map(c => c[0]).filter(c => !headers.includes(c));
    if (missing.length) { errors.push(`Sheet '${spec.sheet}': kolom tidak ditemukan - ${missing.join(", ")}.`); continue; }
    const keyCol = spec.cols[0][0];
    out[key] = [];
    rows.forEach((r, i) => {
      if (spec.cols.every(([c]) => r[c] == null || r[c] === "")) return; // baris kosong
      const rec = {}; let bad = null;
      for (const [col, field, type] of spec.cols) {
        const v = CONV[type](r[col]);
        if (v === undefined) { bad = `${col} tidak valid (${r[col]})`; break; }
        rec[field] = v;
      }
      const excelRow = HEADER_ROW + 1 + i;
      if (bad) { warnings.push(`'${spec.sheet}' baris ${excelRow}: ${bad} - baris dilewati.`); return; }
      if (rec[spec.cols[0][1]] == null) { warnings.push(`'${spec.sheet}' baris ${excelRow}: ${keyCol} kosong - baris dilewati.`); return; }
      if (rec.s && sites.length && !sites.includes(rec.s)) warnings.push(`'${spec.sheet}' baris ${excelRow}: site '${rec.s}' tidak ada di Master.`);
      out[key].push(rec);
    });
  }

  // kelompokkan per tanggal
  const days = {};
  DAILY_KEYS.forEach(k => (out[k] || []).forEach(r => {
    const { d, ...rest } = r;
    (days[d] ||= { ritase: [], job: [], catatan: [], alat: [], breakdown: [], stok: [] })[k].push(rest);
  }));
  const dates = Object.keys(days).sort();
  // batas warna boleh ditulis 50 atau 50% (0,5)
  const stokcap = out.stokcap ? out.stokcap.map(r => ({ ...r, lo: r.lo != null && r.lo <= 1 ? r.lo * 100 : r.lo, hi: r.hi != null && r.hi <= 1 ? r.hi * 100 : r.hi })) : null;
  return { sites, fleets, days, dates, plan: out.plan || [], bulanan: out.bulanan || [], stokcap, counts: Object.fromEntries(Object.keys(SPEC).map(k => [k, (out[k] || []).length])), errors, warnings };
}

export async function saveParsed(db, parsed, userEmail, fileName){
  const metaRef = doc(db, "opsMeta", "master");
  const prev = await getDoc(metaRef);
  const prevLast = prev.exists() ? prev.data().lastDate : null;
  const lastDate = [prevLast, parsed.dates.at(-1)].filter(Boolean).sort().at(-1) || null;
  const stamp = { updatedAt: serverTimestamp(), updatedBy: userEmail };

  const ops = parsed.dates.map(d => [doc(db, "opsDaily", d), { date: d, ...parsed.days[d], ...stamp }]);
  ops.push([doc(db, "opsMeta", "plan"), { rows: parsed.plan, ...stamp }]);
  ops.push([doc(db, "opsMeta", "bulanan"), { rows: parsed.bulanan, ...stamp }]);
  if (parsed.stokcap) ops.push([doc(db, "opsMeta", "stokcap"), { rows: parsed.stokcap, ...stamp }]);
  ops.push([metaRef, { sites: parsed.sites, fleets: parsed.fleets || [], lastDate, fileName: fileName || null, ...stamp }]);
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    ops.slice(i, i + 400).forEach(([ref, data]) => batch.set(ref, data));
    await batch.commit();
  }
  return { written: parsed.dates.length, lastDate };
}
