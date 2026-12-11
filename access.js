// Hak akses per menu (role-based). Dipakai oleh app.js dan halaman internal (ops/*.html).
//   allowedUsers/{email}.role  -> id role (kosong = "viewer")
//   roles/{id} = { name, menus: [id menu], editOps: bool }
// Admin utama selalu punya akses penuh. Aturan yang sama ditegakkan di firestore.rules.
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const ADMIN_EMAIL = "yuditia.ariansyah@lfn-id.com";
export const DEFAULT_ROLE = "viewer";

// Role bawaan: dibuat otomatis saat admin login bila belum ada.
export const DEFAULT_ROLES = {
  "viewer":     { name: "Lihat umum",           menus: ["accrual", "faat", "operasional"], editOps: false },
  "finance":    { name: "Finance",              menus: ["accrual", "faat"],                editOps: false },
  "operasional":{ name: "Operasional",          menus: ["operasional", "ops-data"],        editOps: false },
  "ops-editor": { name: "Operasional (editor)", menus: ["operasional", "ops-data"],        editOps: true  },
};

export async function loadAccess(db, rawEmail){
  const email = (rawEmail || "").toLowerCase();
  if(email === ADMIN_EMAIL){
    return { email, allowed: true, isAdmin: true, roleId: "admin", roleName: "Admin", menus: null, editOps: true };
  }
  const u = await getDoc(doc(db, "allowedUsers", email));
  if(!u.exists()) return { email, allowed: false };
  const roleId = u.data().role || DEFAULT_ROLE;
  let role = null;
  try{
    const r = await getDoc(doc(db, "roles", roleId));
    if(r.exists()) role = r.data();
  } catch(e){ console.warn("role tidak terbaca", e); }
  if(!role) role = DEFAULT_ROLES[roleId] || { name: roleId, menus: [], editOps: false };
  return {
    email, allowed: true, isAdmin: false, roleId,
    roleName: role.name || roleId,
    menus: Array.isArray(role.menus) ? role.menus : [],
    editOps: role.editOps === true,
  };
}

export const canSee = (acc, menuId) => !!acc && acc.allowed && (acc.isAdmin || acc.menus.includes(menuId));
export const canEditOps = (acc) => !!acc && (acc.isAdmin || (acc.editOps && acc.menus.includes("ops-data")));
