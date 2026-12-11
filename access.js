// Hak akses per menu (role-based, satu user bisa punya beberapa role).
//   allowedUsers/{email} = { roles: [id], menus: [gabungan menu], editOps: bool, ... }
//     menus & editOps adalah hasil gabungan semua role user, ditulis admin saat role berubah.
//     Data lama ({ role: "id" } atau tanpa role) tetap terbaca; tanpa role = "viewer".
//   roles/{id} = { name, menus: [id menu], editOps: bool }
// Admin (ADMIN_EMAILS) selalu punya akses penuh. Aturan yang sama ditegakkan di firestore.rules.
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Ubah daftar ini bersama fungsi isAdmin() di firestore.rules.
export const ADMIN_EMAILS = ["yuditia.ariansyah@lfn-id.com", "muhammad.sandy@lfn-id.com", "ilham.kurniawan@lfn-id.com"];
export const isAdminEmail = (email) => ADMIN_EMAILS.includes((email || "").toLowerCase());
export const DEFAULT_ROLE = "viewer";

// Role bawaan: dibuat otomatis saat admin login bila koleksi roles masih kosong.
export const DEFAULT_ROLES = {
  "viewer":     { name: "Lihat umum",           menus: ["accrual", "faat", "operasional"], editOps: false },
  "finance":    { name: "Finance",              menus: ["accrual", "faat"],                editOps: false },
  "operasional":{ name: "Operasional",          menus: ["operasional", "ops-data"],        editOps: false },
  "ops-editor": { name: "Operasional (editor)", menus: ["operasional", "ops-data"],        editOps: true  },
  "scm":        { name: "SCM",                  menus: ["scm", "scm-data"],                editOps: false },
  "scm-editor": { name: "SCM (editor)",         menus: ["scm", "scm-data"],                editOps: true  },
};

// Role milik user dari dokumen allowedUsers (format baru maupun lama).
export function rolesOf(userData){
  if(Array.isArray(userData?.roles) && userData.roles.length) return userData.roles;
  return [userData?.role || DEFAULT_ROLE];
}

// Gabungan akses dari beberapa role: menu = gabungan, editOps = salah satu role boleh.
export function mergeRoles(roleIds, roleMap){
  const menus = new Set(); let editOps = false;
  roleIds.forEach(id => {
    const r = roleMap[id]; if(!r) return;
    (r.menus || []).forEach(m => menus.add(m));
    if(r.editOps === true) editOps = true;
  });
  return { menus: [...menus], editOps };
}

export async function loadAccess(db, rawEmail){
  const email = (rawEmail || "").toLowerCase();
  if(isAdminEmail(email)){
    return { email, allowed: true, isAdmin: true, roleIds: ["admin"], roleName: "Admin", menus: null, editOps: true };
  }
  const u = await getDoc(doc(db, "allowedUsers", email));
  if(!u.exists()) return { email, allowed: false };
  const data = u.data(), roleIds = rolesOf(data);
  const roleMap = {};
  await Promise.all(roleIds.map(async id => {
    try{ const r = await getDoc(doc(db, "roles", id)); if(r.exists()) roleMap[id] = r.data(); }
    catch(e){ console.warn("role tidak terbaca", id, e); }
    if(!roleMap[id] && DEFAULT_ROLES[id] && !Array.isArray(data.menus)) roleMap[id] = DEFAULT_ROLES[id];
  }));
  // menus/editOps yang tersimpan di dokumen user adalah acuan yang sama dengan aturan server.
  const merged = Array.isArray(data.menus) ? { menus: data.menus, editOps: data.editOps === true } : mergeRoles(roleIds, roleMap);
  return {
    email, allowed: true, isAdmin: false, roleIds,
    roleName: roleIds.map(id => roleMap[id]?.name || id).join(", "),
    menus: merged.menus, editOps: merged.editOps,
  };
}

export const canSee = (acc, menuId) => !!acc && acc.allowed && (acc.isAdmin || acc.menus.includes(menuId));
export const canEditOps = (acc) => !!acc && (acc.isAdmin || (acc.editOps && acc.menus.includes("ops-data")));
// Izin "ubah & upload data" (editOps) berlaku untuk SCM bila role juga punya menu Input & Data SCM.
export const canEditScm = (acc) => !!acc && (acc.isAdmin || (acc.editOps && acc.menus.includes("scm-data")));
