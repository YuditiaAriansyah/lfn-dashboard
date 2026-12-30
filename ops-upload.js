// Upload Excel "Template Input Operasional" -> Firestore (khusus admin).
// Struktur Firestore:
//   opsDaily/{YYYY-MM-DD} : { date, ritase[], job[], catatan[], alat[], breakdown[], stok[], updatedAt, updatedBy }
//   opsMeta/stokcap       : { rows[] kapasitas & batas warna stockpile per site }
//   opsMeta/plan          : { rows[], updatedAt, updatedBy }
//   opsMeta/bulanan       : { rows[], updatedAt, updatedBy }
//   opsMeta/master        : { sites[], lastDate, updatedAt, updatedBy, fileName }
// Aturan unggah: untuk tiap tanggal, hanya sheet yang punya baris pada tanggal itu yang diganti.
// Sheet kosong tidak mengubah data. Plan/Bulanan/Kapasitas digabung per tahun-bulan-site / site.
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
  // status dihitung dari persen kapasitas (STOCK_PCT di ops/ops-shared.js); batas ton hanya dipakai bila kapasitas kosong
  stokcap:   { sheet: "Kapasitas Stockpile", optional: true, cols: [["Site","s","text"],["Kapasitas","cap","num"],["Kritis","kr","num"],["Waspada","ws","num"],["Hampir penuh","hp","num"]] },
};
const DAILY_KEYS = ["ritase","job","catatan","alat","breakdown","stok"];

const pad = n => String(n).padStart(2, "0");
function serialToDate(v){ return new Date(Math.round((v - 25569) * 86400000)); } // Excel serial -> UTC Date
function toDate(v){
  if (v == null || v === "") return null;
  if (typeof v === "number") { const d = serialToDate(v); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`; }
  if (v instanceof Date) return isNaN(v) ? undefined : `${v.getFullYear()}-${pad(v.getMonth()+1)}-${pad(v.getDate())}`;
  const t = String(v).trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);                      // YYYY-MM-DD
  if (m) return validYmd(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);               // DD/MM/YYYY (format Indonesia)
  if (m) return validYmd(+m[3], +m[2], +m[1]);
  return undefined;
}
function validYmd(y, mo, d){
  const x = new Date(Date.UTC(y, mo - 1, d));
  return x.getUTCFullYear() === y && x.getUTCMonth() === mo - 1 && x.getUTCDate() === d ? `${y}-${pad(mo)}-${pad(d)}` : undefined;
}
function toTime(v){
  if (v == null || v === "") return null;
  if (typeof v === "number") { const mins = Math.round((v % 1) * 1440) % 1440; return `${pad(Math.floor(mins/60))}:${pad(mins%60)}`; }
  const m = String(v).match(/(\d{1,2})[.:](\d{2})/); return m ? `${pad(+m[1])}:${m[2]}` : undefined;
}
function toDateTime(v){
  if (v == null || v === "") return null;
  if (typeof v === "number") { const d = serialToDate(v); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; }
  const m = String(v).trim().match(/^(.+?)[ T](\d{1,2})[.:](\d{2})/);
  const dd = m ? toDate(m[1]) : undefined;
  return dd ? `${dd} ${pad(+m[2])}:${m[3]}` : undefined;
}
// angka teks: "1.234,5" (format Indonesia), "1234,5", "12.5", "1,234.5"
function toNum(v){
  if (v == null || v === "") return null;
  if (typeof v === "number") return v;
  let t = String(v).trim().replace(/\s/g, "");
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  else t = t.replace(",", ".");
  const n = Number(t); return t === "" || isNaN(n) ? undefined : n;
}
const CONV = { date: toDate, time: toTime, datetime: toDateTime, num: toNum, text: v => (v == null || v === "") ? null : String(v).trim() };

const normSite = v => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
export function canonSite(v, sites){
  if (v == null) return v;
  const t = String(v).trim().replace(/\s+/g, " ");
  return (sites || []).find(x => normSite(x) === normSite(t)) ?? t;
}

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
      // nama site diseragamkan dengan sheet Master tanpa membedakan huruf besar/kecil dan spasi ("SUNGAI DUA" -> "Sungai Dua")
      if (rec.s) rec.s = canonSite(rec.s, sites);
      if (rec.s && sites.length && !sites.includes(rec.s)) warnings.push(`'${spec.sheet}' baris ${excelRow}: site '${rec.s}' tidak ada di Master.`);
      out[key].push(rec);
    });
  }

  // kelompokkan per tanggal
  const days = {};
  DAILY_KEYS.forEach(k => (out[k] || []).forEach(r => {
    const { d, ...rest } = r;
    ((days[d] ||= {})[k] ||= []).push(rest);
  }));
  // Data lama hanya diganti per tanggal x sheet yang BERISI baris di file. Sheet kosong (mis. template kosong
  // yang hanya diisi Stockpile) tidak menghapus apa pun; menghapus baris lama dilakukan lewat grid Input & Data.
  const dates = Object.keys(days).sort();
  const scope = Object.fromEntries(DAILY_KEYS.filter(k => (out[k] || []).length).map(k => {
    const ds = [...new Set(out[k].map(r => r.d))].sort(); return [k, { n: out[k].length, days: ds.length, from: ds[0], to: ds.at(-1) }];
  }));
  return { sites, fleets, days, dates, scope, plan: out.plan || [], bulanan: out.bulanan || [], stokcap: (out.stokcap || []).length ? out.stokcap : null,
    counts: Object.fromEntries(Object.keys(SPEC).map(k => [k, (out[k] || []).length])), errors, warnings };
}

export async function saveParsed(db, parsed, userEmail, fileName){
  const metaRef = doc(db, "opsMeta", "master");
  const prev = await getDoc(metaRef);
  const prevLast = prev.exists() ? prev.data().lastDate : null;
  const lastDate = [prevLast, parsed.dates.at(-1)].filter(Boolean).sort().at(-1) || null;
  const stamp = { updatedAt: serverTimestamp(), updatedBy: userEmail };

  const ops = parsed.dates.map(d => [doc(db, "opsDaily", d), { date: d, ...parsed.days[d], ...stamp }]);
  // Plan, Bulanan, Kapasitas: baris di file menggantikan baris lama dengan kunci sama; baris lain tetap. Sheet kosong tidak menyentuh data.
  for (const [id, rows, key] of [["plan", parsed.plan, r => `${r.y}|${r.m}|${normSite(r.s)}`], ["bulanan", parsed.bulanan, r => `${r.y}|${r.m}|${normSite(r.s)}`], ["stokcap", parsed.stokcap || [], r => normSite(r.s)]]) {
    if (!rows.length) continue;
    const old = await getDoc(doc(db, "opsMeta", id)), fresh = new Set(rows.map(key));
    const kept = (old.exists() ? old.data().rows || [] : []).filter(r => !fresh.has(key(r)));
    ops.push([doc(db, "opsMeta", id), { rows: [...kept, ...rows], ...stamp }]);
  }
  // 3: tanpa sheet Master, daftar site/fleet lama dipertahankan
  const pm = prev.exists() ? prev.data() : {};
  const sites = parsed.sites.length ? parsed.sites : (pm.sites || []);
  const fleets = (parsed.fleets || []).length ? parsed.fleets : (pm.fleets || []);
  ops.push([metaRef, { sites, fleets, lastDate, fileName: fileName || null, ...stamp }, true]);
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    // hari: merge, supaya sheet yang tidak berisi baris untuk tanggal itu tidak terhapus
    ops.slice(i, i + 400).forEach(([ref, data]) => batch.set(ref, data, ref.parent.id === "opsDaily" || ref === metaRef ? { merge: true } : undefined));
    await batch.commit();
  }
  return { written: parsed.dates.length, lastDate };
}
