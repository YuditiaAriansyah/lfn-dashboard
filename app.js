import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, setDoc, updateDoc, deleteDoc, deleteField, collection, getDocs, orderBy, query, serverTimestamp, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { ADMIN_EMAILS, isAdminEmail, DEFAULT_ROLE, DEFAULT_ROLES, rolesOf, mergeRoles, loadAccess, canSee } from "./access.js?v=20261211m";

// 1) GANTI object ini dengan Firebase config project Anda sendiri
//    (Firebase Console -> Project settings -> General -> Your apps -> SDK setup)
const firebaseConfig = {
  apiKey: "AIzaSyDmQX1uh5DykP-dduduAuIqboxneafbvJU",
  authDomain: "lfn-dashboard.firebaseapp.com",
  projectId: "lfn-dashboard",
  storageBucket: "lfn-dashboard.firebasestorage.app",
  messagingSenderId: "292342633999",
  appId: "1:292342633999:web:a2aee7ea9f4fe809d8f57a"
};

const ALLOWED_DOMAIN = "lfn-id.com";

// 2) DAFTAR LAPORAN POWER BI
//    Tambah laporan baru cukup dengan menambah satu object di sini.
//    - mode "public": link "Publish to web" (https://app.powerbi.com/view?r=...)
//    - mode "secure": secure embed, user login dengan akun Microsoft kantor
//      src  = https://app.powerbi.com/reportEmbed?reportId=<ID>&autoAuth=true&ctid=<TENANT>
const TENANT_ID = "7c347aab-2943-4284-842f-e9e0f329c3f3";
const REPORTS = [
  {
    id: "accrual",
    group: "Finance",
    title: "Realisasi Accrual 2026",
    mode: "public",
    src: "https://app.powerbi.com/view?r=eyJrIjoiOTg1MDU2ZmEtMjVlNi00NDY1LThlYzEtYjliNDA5NjkyNTYxIiwidCI6IjdjMzQ3YWFiLTI5NDMtNDI4NC04NDJmLWU5ZTBmMzI5YzNmMyJ9",
    openUrl: "https://app.powerbi.com/view?r=eyJrIjoiOTg1MDU2ZmEtMjVlNi00NDY1LThlYzEtYjliNDA5NjkyNTYxIiwidCI6IjdjMzQ3YWFiLTI5NDMtNDI4NC04NDJmLWU5ZTBmMzI5YzNmMyJ9"
  },
  {
    id: "faat",
    group: "Finance",
    title: "Dashboard FAAT",
    pages: "FPP · AP · Asset · Bank & Leasing",
    mode: "public",
    src: "https://app.powerbi.com/view?r=eyJrIjoiMzRlYmY1NTYtMDcwZS00MzRiLTgzZmItMzZjZDk2ZGUxNWMyIiwidCI6IjdjMzQ3YWFiLTI5NDMtNDI4NC04NDJmLWU5ZTBmMzI5YzNmMyJ9",
    openUrl: "https://app.powerbi.com/view?r=eyJrIjoiMzRlYmY1NTYtMDcwZS00MzRiLTgzZmItMzZjZDk2ZGUxNWMyIiwidCI6IjdjMzQ3YWFiLTI5NDMtNDI4NC04NDJmLWU5ZTBmMzI5YzNmMyJ9"
  },
  {
    // halaman HTML sendiri (bukan Power BI); angka masih data contoh
    id: "operasional",
    group: "Operasional",
    title: "Hauling & Ketersediaan Alat",
    pages: "Data Excel",
    mode: "internal",
    src: "ops/operasional.html?v=20261211i",
    openUrl: "ops/operasional.html?v=20261211i"
  },
  {
    id: "ops-data",
    group: "Operasional",
    title: "Input & Data",
    pages: "Template · Upload · Grid",
    mode: "internal",
    src: "ops/data.html?v=20261211m",
    openUrl: "ops/data.html?v=20261211m"
  },
  {
    id: "scm",
    group: "SCM",
    title: "Stok, Consignment & Pengeluaran",
    pages: "Stok gudang · Consignment · Pengeluaran",
    mode: "internal",
    src: "scm/dashboard.html?v=20261211l",
    openUrl: "scm/dashboard.html?v=20261211l"
  },
  {
    id: "scm-data",
    group: "SCM",
    title: "Input & Data SCM",
    pages: "Template · Upload · Form · Grid",
    mode: "internal",
    src: "scm/data.html?v=20261211m",
    openUrl: "scm/data.html?v=20261211m"
  }
];
const LAST_REPORT_KEY = "lfn.lastReport";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ hd: ALLOWED_DOMAIN }); // hint Google agar prioritaskan akun domain ini

const viewLoading = document.getElementById("view-loading");
const viewLogin = document.getElementById("view-login");
const viewDashboard = document.getElementById("view-dashboard");
const viewAdmin = document.getElementById("view-admin");
const googleBtn = document.getElementById("google-btn");
const googleBtnLabel = document.getElementById("google-btn-label");
const loginAlert = document.getElementById("login-alert");
const signoutBtn = document.getElementById("signout-btn");
const avatarInitial = document.getElementById("avatar-initial");
const userEmailLabel = document.getElementById("user-email-label");
const adminBtn = document.getElementById("admin-btn");
const adminBackBtn = document.getElementById("admin-back-btn");
const adminSignoutBtn = document.getElementById("admin-signout-btn");
const adminAddForm = document.getElementById("admin-add-form");
const adminAddInput = document.getElementById("admin-add-input");
const adminAddBtn = document.getElementById("admin-add-btn");
const adminAlert = document.getElementById("admin-alert");
const adminUserList = document.getElementById("admin-user-list");
const adminUserEmpty = document.getElementById("admin-user-empty");

let currentUserEmail = null;
let ACCESS = null;        // hasil loadAccess() untuk user yang login
let VISIBLE = [];         // menu yang boleh dibuka user ini
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));

function showView(view){
  [viewLoading, viewLogin, viewDashboard, viewAdmin].forEach(v => v.classList.remove("active"));
  view.classList.add("active");
}
function showError(msg){
  loginAlert.textContent = msg;
  loginAlert.classList.add("show");
}
function clearError(){
  loginAlert.classList.remove("show");
  loginAlert.textContent = "";
}
function showAdminError(msg){
  adminAlert.textContent = msg;
  adminAlert.classList.add("show");
}
function clearAdminError(){
  adminAlert.classList.remove("show");
  adminAlert.textContent = "";
}

googleBtn.addEventListener("click", async () => {
  clearError();
  googleBtn.disabled = true;
  googleBtnLabel.textContent = "Memeriksa akun...";
  try{
    await signInWithPopup(auth, provider);
    // onAuthStateChanged akan menangani redirect ke dashboard
  } catch(err){
    console.error(err);
    showError("Gagal masuk. Coba lagi, atau hubungi admin IT jika masalah berlanjut.");
    googleBtn.disabled = false;
    googleBtnLabel.textContent = "Masuk dengan Google";
  }
});

signoutBtn.addEventListener("click", () => signOut(auth));
adminSignoutBtn.addEventListener("click", () => signOut(auth));

adminBtn.addEventListener("click", () => {
  showView(viewAdmin);
  loadAdminData();
});
adminBackBtn.addEventListener("click", () => showView(viewDashboard));

// ================= ADMIN: user & role =================
const adminAddRole = document.getElementById("admin-add-role");
const adminUserSearch = document.getElementById("admin-user-search");
const adminRoleFilter = document.getElementById("admin-role-filter");
const roleMatrix = document.getElementById("role-matrix");
const roleAddBtn = document.getElementById("role-add");
const roleSaveBtn = document.getElementById("role-save");
const roleResetBtn = document.getElementById("role-reset");
const roleDirtyLabel = document.getElementById("role-dirty");

let ADMIN_USERS = [];          // [{email, roles:[id], menus, editOps, legacy}]
let ROLES = {};                // id -> {name, menus, editOps} (versi tersimpan)
let ROLE_DRAFT = {};           // salinan yang sedang diedit
const deletedRoles = new Set();

const roleName = (id) => (ROLE_DRAFT[id] || ROLES[id] || DEFAULT_ROLES[id] || { name: id }).name;
const usersOf = (id) => ADMIN_USERS.filter(u => u.roles.includes(id)).length;
const sameList = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());

// Field yang ditulis ke allowedUsers: daftar role + hasil gabungan aksesnya (dibaca aturan server).
function userAccessFields(roleIds, roleMap = ROLES){
  return { roles: roleIds, ...mergeRoles(roleIds, roleMap) };
}
function userNeedsSync(u, roleMap = ROLES){
  const f = userAccessFields(u.roles, roleMap);
  return u.legacy || !sameList(f.menus, u.menus) || f.editOps !== u.editOps;
}

async function ensureDefaultRoles(){
  const snap = await getDocs(collection(db, "roles"));
  if(!snap.empty) return;
  const b = writeBatch(db);
  Object.entries(DEFAULT_ROLES).forEach(([id, r]) => b.set(doc(db, "roles", id), { ...r, updatedBy: currentUserEmail, updatedAt: serverTimestamp() }));
  await b.commit();
}

async function fetchAdminData(){
  const [rs, us] = await Promise.all([
    getDocs(collection(db, "roles")),
    getDocs(query(collection(db, "allowedUsers"), orderBy("email")))
  ]);
  ROLES = {};
  rs.forEach(d => { const x = d.data(); ROLES[d.id] = { name: x.name || d.id, menus: Array.isArray(x.menus) ? x.menus : [], editOps: x.editOps === true }; });
  ADMIN_USERS = [];
  us.forEach(d => {
    const x = d.data();
    ADMIN_USERS.push({ email: x.email || d.id, roles: rolesOf(x).filter(Boolean), menus: x.menus || null, editOps: x.editOps === true,
      legacy: !Array.isArray(x.roles) || "role" in x });
  });
}

// Samakan akses tersimpan tiap user dengan role-nya (juga memindahkan data lama "role" ke "roles").
async function syncUserAccess(){
  const todo = ADMIN_USERS.filter(u => userNeedsSync(u));
  for(let i = 0; i < todo.length; i += 400){
    const b = writeBatch(db);
    todo.slice(i, i + 400).forEach(u => b.update(doc(db, "allowedUsers", u.email), { ...userAccessFields(u.roles), role: deleteField() }));
    await b.commit();
  }
  todo.forEach(u => Object.assign(u, userAccessFields(u.roles), { legacy: false }));
  return todo.length;
}

async function loadAdminData(){
  clearAdminError();
  adminUserList.innerHTML = '<li class="admin-user-empty">Memuat...</li>';
  try{
    await ensureDefaultRoles();
    await fetchAdminData();
    await syncUserAccess();
    ROLE_DRAFT = JSON.parse(JSON.stringify(ROLES)); deletedRoles.clear();
    renderRoleOptions(); renderUsers(); renderMatrix();
  } catch(err){
    console.error(err);
    adminUserList.innerHTML = '<li class="admin-user-empty">Gagal memuat data user/role.</li>';
  }
}

function roleIdsSorted(src = ROLES){
  return Object.keys(src).sort((a, b) => src[a].name.localeCompare(src[b].name, "id"));
}
function renderRoleOptions(){
  const opts = roleIdsSorted().map(id => `<option value="${esc(id)}">${esc(ROLES[id].name)}</option>`).join("");
  const keep = adminAddRole.value;
  adminAddRole.innerHTML = opts;
  adminAddRole.value = ROLES[keep] ? keep : (ROLES[DEFAULT_ROLE] ? DEFAULT_ROLE : roleIdsSorted()[0] || "");
  const f = adminRoleFilter.value;
  adminRoleFilter.innerHTML = '<option value="">Semua role</option>' + opts;
  adminRoleFilter.value = ROLES[f] ? f : "";
  document.getElementById("cnt-users").textContent = ADMIN_USERS.length + ADMIN_EMAILS.length;
  document.getElementById("cnt-roles").textContent = Object.keys(ROLES).length;
}

async function saveUserRoles(u, roleIds, li){
  clearAdminError();
  li.classList.add("busy");
  try{
    const f = userAccessFields(roleIds);
    await updateDoc(doc(db, "allowedUsers", u.email), { ...f, role: deleteField() });
    Object.assign(u, f, { legacy: false });
    renderUsers(); renderMatrix();
    flash(adminUserList.querySelector(`[data-email="${CSS.escape(u.email)}"]`));
  } catch(err){
    console.error(err);
    showAdminError("Gagal mengubah role " + u.email + ".");
    li.classList.remove("busy");
  }
}

function renderUsers(){
  const q = adminUserSearch.value.trim().toLowerCase(), rf = adminRoleFilter.value;
  const rows = ADMIN_USERS.filter(u => (!q || u.email.includes(q)) && (!rf || u.roles.includes(rf)));
  adminUserList.innerHTML = "";
  const head = document.createElement("li");
  head.className = "admin-user-row head";
  head.innerHTML = `<span>Email</span><span>Role (boleh lebih dari satu)</span><span></span>`;
  adminUserList.appendChild(head);
  if(!rf) ADMIN_EMAILS.filter(a => !q || a.includes(q)).forEach(a => {
    const me = document.createElement("li");
    me.className = "admin-user-row";
    me.innerHTML = `<span class="u-email">${esc(a)}</span><span class="role-pill admin">Admin · akses penuh</span><span></span>`;
    adminUserList.appendChild(me);
  });
  if(!rows.length){
    const li = document.createElement("li");
    li.className = "admin-user-empty";
    li.textContent = ADMIN_USERS.length ? "Tidak ada user yang cocok dengan filter." : "Belum ada user tambahan yang diizinkan.";
    adminUserList.appendChild(li);
    return;
  }
  rows.forEach(u => {
    const li = document.createElement("li");
    li.className = "admin-user-row";
    li.dataset.email = u.email;
    const span = document.createElement("span");
    span.className = "u-email";
    span.textContent = u.email;

    const chips = document.createElement("div");
    chips.className = "role-chips";
    u.roles.forEach(id => {
      const c = document.createElement("span");
      c.className = "role-chip" + (ROLES[id] ? "" : " missing");
      c.textContent = ROLES[id] ? ROLES[id].name : id + " (tidak ada)";
      const x = document.createElement("button");
      x.type = "button";
      x.className = "role-chip-x";
      x.innerHTML = "&times;";
      x.setAttribute("aria-label", "Lepas role " + c.textContent + " dari " + u.email);
      x.disabled = u.roles.length === 1;
      x.title = x.disabled ? "Minimal satu role" : "Lepas role";
      x.addEventListener("click", () => saveUserRoles(u, u.roles.filter(r => r !== id), li));
      c.appendChild(x);
      chips.appendChild(c);
    });
    const free = roleIdsSorted().filter(id => !u.roles.includes(id));
    if(free.length){
      const add = document.createElement("select");
      add.className = "role-chip-add";
      add.setAttribute("aria-label", "Tambah role untuk " + u.email);
      add.innerHTML = `<option value="">+ Role</option>` + free.map(id => `<option value="${esc(id)}">${esc(ROLES[id].name)}</option>`).join("");
      add.addEventListener("change", () => { if(add.value) saveUserRoles(u, [...u.roles, add.value], li); });
      chips.appendChild(add);
    }

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "admin-del-btn";
    delBtn.textContent = "Hapus";
    delBtn.addEventListener("click", async () => {
      if(!confirm("Hapus akses " + u.email + "? User ini tidak bisa masuk lagi sampai ditambahkan kembali.")) return;
      delBtn.disabled = true;
      try{
        await deleteDoc(doc(db, "allowedUsers", u.email));
        ADMIN_USERS = ADMIN_USERS.filter(x => x !== u);
        renderRoleOptions(); renderUsers(); renderMatrix();
      } catch(err){
        console.error(err);
        showAdminError("Gagal menghapus user. Coba lagi.");
        delBtn.disabled = false;
      }
    });
    li.append(span, chips, delBtn);
    adminUserList.appendChild(li);
  });
}
function flash(el){ if(!el) return; el.classList.add("saved"); setTimeout(() => el.classList.remove("saved"), 1200); }
adminUserSearch.addEventListener("input", renderUsers);
adminRoleFilter.addEventListener("change", renderUsers);

adminAddForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearAdminError();
  const email = adminAddInput.value.trim().toLowerCase();
  if(!email.endsWith("@" + ALLOWED_DOMAIN)){
    showAdminError("Email harus menggunakan domain @" + ALLOWED_DOMAIN);
    return;
  }
  if(isAdminEmail(email)){
    showAdminError(email + " adalah admin dan sudah punya akses penuh.");
    return;
  }
  if(ADMIN_USERS.some(u => u.email === email)){
    showAdminError(email + " sudah terdaftar. Ubah role-nya di daftar.");
    return;
  }
  adminAddBtn.disabled = true;
  try{
    const roles = [adminAddRole.value || DEFAULT_ROLE];
    const f = userAccessFields(roles);
    await setDoc(doc(db, "allowedUsers", email), { email, ...f, addedBy: currentUserEmail, addedAt: serverTimestamp() });
    adminAddInput.value = "";
    ADMIN_USERS.push({ email, ...f, legacy: false });
    ADMIN_USERS.sort((a, b) => a.email.localeCompare(b.email));
    renderRoleOptions(); renderUsers(); renderMatrix();
  } catch(err){
    console.error(err);
    showAdminError("Gagal menambahkan user. Coba lagi.");
  } finally {
    adminAddBtn.disabled = false;
  }
});

// ---------- matriks role x menu ----------
const roleDirty = () => deletedRoles.size > 0 || JSON.stringify(ROLE_DRAFT) !== JSON.stringify(Object.fromEntries(Object.keys(ROLE_DRAFT).map(k => [k, ROLES[k]])));
function updateRoleDirty(){
  const d = roleDirty();
  roleSaveBtn.disabled = !d; roleResetBtn.disabled = !d;
  roleDirtyLabel.textContent = d ? "Ada perubahan belum disimpan" : "";
}
// Role bawaan yang belum ada di database (mis. role SCM yang ditambahkan setelah role awal dibuat)
const roleDefaultsBtn = document.getElementById("role-defaults");
function missingDefaults(){ return Object.keys(DEFAULT_ROLES).filter(id => !ROLES[id] && !ROLE_DRAFT[id]); }
function updateDefaultsBtn(){
  const miss = missingDefaults();
  roleDefaultsBtn.hidden = !miss.length;
  roleDefaultsBtn.className = "role-btn suggest";
  roleDefaultsBtn.textContent = `+ Role bawaan: ${miss.map(id => DEFAULT_ROLES[id].name).join(", ")}`;
}
roleDefaultsBtn.addEventListener("click", () => {
  missingDefaults().forEach(id => { const r = DEFAULT_ROLES[id]; ROLE_DRAFT[id] = { name: r.name, menus: [...r.menus], editOps: r.editOps }; });
  renderMatrix();
});
function renderMatrix(){
  updateDefaultsBtn();
  const ids = Object.keys(ROLE_DRAFT).sort((a, b) => (ROLES[a] ? 0 : 1) - (ROLES[b] ? 0 : 1) || ROLE_DRAFT[a].name.localeCompare(ROLE_DRAFT[b].name, "id"));
  let h = "<thead><tr><th class='m-menu'>Menu</th>";
  ids.forEach(id => {
    const n = usersOf(id);
    h += `<th class="m-role"><input class="m-name" data-role="${esc(id)}" value="${esc(ROLE_DRAFT[id].name)}" maxlength="40" aria-label="Nama role" />
      <div class="m-meta"><span>${n} user</span>${id === DEFAULT_ROLE ? '<span class="m-def" title="Dipakai user yang belum diberi role">default</span>' : `<button type="button" class="m-del" data-role="${esc(id)}" ${n ? "disabled title='Masih dipakai user'" : ""} aria-label="Hapus role">Hapus</button>`}</div></th>`;
  });
  h += "</tr></thead><tbody>";
  let lastGroup = null;
  REPORTS.forEach(r => {
    if(r.group !== lastGroup){ h += `<tr class="m-group"><td colspan="${ids.length + 1}">${esc(r.group || "Lainnya")}</td></tr>`; lastGroup = r.group; }
    h += `<tr><td class="m-menu"><b>${esc(r.title)}</b>${r.pages ? `<small>${esc(r.pages)}</small>` : ""}</td>`;
    ids.forEach(id => h += `<td><input type="checkbox" class="m-chk" data-role="${esc(id)}" data-menu="${esc(r.id)}" ${ROLE_DRAFT[id].menus.includes(r.id) ? "checked" : ""} aria-label="${esc(ROLE_DRAFT[id].name)} — ${esc(r.title)}" /></td>`);
    h += "</tr>";
  });
  h += `<tr class="m-group"><td colspan="${ids.length + 1}">Izin tambahan</td></tr><tr><td class="m-menu"><b>Ubah &amp; upload data</b><small>Operasional (perlu menu Input &amp; Data) dan SCM (perlu menu Input &amp; Data SCM)</small></td>`;
  ids.forEach(id => h += `<td><input type="checkbox" class="m-edit" data-role="${esc(id)}" ${ROLE_DRAFT[id].editOps ? "checked" : ""} aria-label="${esc(ROLE_DRAFT[id].name)} boleh ubah data operasional dan SCM" /></td>`);
  h += "</tr></tbody>";
  roleMatrix.innerHTML = h;
  roleMatrix.querySelectorAll(".m-chk").forEach(c => c.addEventListener("change", () => {
    const r = ROLE_DRAFT[c.dataset.role], m = c.dataset.menu;
    r.menus = c.checked ? [...new Set([...r.menus, m])] : r.menus.filter(x => x !== m);
    updateRoleDirty();
  }));
  roleMatrix.querySelectorAll(".m-edit").forEach(c => c.addEventListener("change", () => { ROLE_DRAFT[c.dataset.role].editOps = c.checked; updateRoleDirty(); }));
  roleMatrix.querySelectorAll(".m-name").forEach(i => i.addEventListener("input", () => { ROLE_DRAFT[i.dataset.role].name = i.value; updateRoleDirty(); }));
  roleMatrix.querySelectorAll(".m-del").forEach(b => b.addEventListener("click", () => {
    const id = b.dataset.role;
    if(!confirm(`Hapus role "${ROLE_DRAFT[id].name}"? Berlaku setelah klik Simpan perubahan.`)) return;
    delete ROLE_DRAFT[id]; if(ROLES[id]) deletedRoles.add(id);
    renderMatrix(); updateRoleDirty();
  }));
  updateRoleDirty();
}
roleAddBtn.addEventListener("click", () => {
  const name = (prompt("Nama role baru (misal: Manajemen, HSE, Site Sebamban):") || "").trim();
  if(!name) return;
  let id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "role";
  while(ROLE_DRAFT[id] || ROLES[id]) id = id.replace(/-\d+$/, "") + "-" + Math.floor(Math.random() * 900 + 100);
  ROLE_DRAFT[id] = { name: name.slice(0, 40), menus: [], editOps: false };
  renderMatrix();
  roleMatrix.querySelector(`.m-name[data-role="${id}"]`)?.focus();
});
roleResetBtn.addEventListener("click", () => {
  ROLE_DRAFT = JSON.parse(JSON.stringify(ROLES)); deletedRoles.clear(); renderMatrix();
});
roleSaveBtn.addEventListener("click", async () => {
  clearAdminError();
  const bad = Object.values(ROLE_DRAFT).find(r => !r.name.trim());
  if(bad){ showAdminError("Nama role tidak boleh kosong."); return; }
  const inUse = [...deletedRoles].find(id => usersOf(id));
  if(inUse){ showAdminError(`Role "${roleName(inUse)}" masih dipakai user. Pindahkan user ke role lain dulu.`); return; }
  roleSaveBtn.disabled = true; roleSaveBtn.textContent = "Menyimpan...";
  try{
    const b = writeBatch(db);
    Object.entries(ROLE_DRAFT).forEach(([id, r]) => {
      if(JSON.stringify(r) === JSON.stringify(ROLES[id])) return;
      b.set(doc(db, "roles", id), { name: r.name.trim(), menus: r.menus, editOps: r.editOps, updatedBy: currentUserEmail, updatedAt: serverTimestamp() });
    });
    deletedRoles.forEach(id => b.delete(doc(db, "roles", id)));
    const draftMap = Object.fromEntries(Object.entries(ROLE_DRAFT).map(([id, r]) => [id, { ...r, name: r.name.trim() }]));
    const affected = ADMIN_USERS.filter(u => userNeedsSync(u, draftMap));
    affected.forEach(u => b.update(doc(db, "allowedUsers", u.email), { ...userAccessFields(u.roles, draftMap), role: deleteField() }));
    await b.commit();
    affected.forEach(u => Object.assign(u, userAccessFields(u.roles, draftMap), { legacy: false }));
    Object.values(ROLE_DRAFT).forEach(r => r.name = r.name.trim());
    ROLES = JSON.parse(JSON.stringify(ROLE_DRAFT)); deletedRoles.clear();
    renderRoleOptions(); renderUsers(); renderMatrix();
    roleDirtyLabel.textContent = "Tersimpan ✓";
  } catch(err){
    console.error(err);
    showAdminError("Gagal menyimpan role. Coba lagi.");
  } finally {
    roleSaveBtn.textContent = "Simpan perubahan"; updateRoleDirty();
    if(!roleDirty() && !adminAlert.classList.contains("show")) roleDirtyLabel.textContent = "Tersimpan ✓";
  }
});

document.querySelectorAll(".admin-tab").forEach(t => t.addEventListener("click", () => {
  document.querySelectorAll(".admin-tab").forEach(x => { const on = x === t; x.classList.toggle("on", on); x.setAttribute("aria-selected", on); });
  document.querySelectorAll(".admin-pane").forEach(p => p.hidden = p.id !== t.dataset.pane);
}));
window.addEventListener("beforeunload", (e) => { if(viewAdmin.classList.contains("active") && roleDirty()){ e.preventDefault(); e.returnValue = ""; } });

onAuthStateChanged(auth, async (user) => {
  if(!user){
    currentUserEmail = null;
    googleBtn.disabled = false;
    googleBtnLabel.textContent = "Masuk dengan Google";
    showView(viewLogin);
    return;
  }
  const email = (user.email || "").toLowerCase();
  if(!email.endsWith("@" + ALLOWED_DOMAIN)){
    showError("Akun " + email + " bukan email perusahaan (@" + ALLOWED_DOMAIN + "). Anda telah dikeluarkan otomatis.");
    signOut(auth);
    return;
  }

  let acc;
  try{
    acc = await loadAccess(db, email);
  } catch(err){
    console.error(err);
    showError("Gagal memeriksa akses. Coba lagi.");
    signOut(auth);
    return;
  }
  if(!acc.allowed){
    showError("Akun " + email + " belum diizinkan mengakses dashboard. Hubungi admin untuk ditambahkan.");
    signOut(auth);
    return;
  }
  currentUserEmail = email;
  if(acc.isAdmin){
    try{ await ensureDefaultRoles(); await fetchAdminData(); await syncUserAccess(); }
    catch(err){ console.warn("role bawaan / sinkron akses gagal", err); }
  }

  ACCESS = acc;
  VISIBLE = REPORTS.filter(r => canSee(acc, r.id));
  userEmailLabel.textContent = email;
  userEmailLabel.title = "Role: " + acc.roleName;
  avatarInitial.textContent = email.charAt(0).toUpperCase();
  adminBtn.hidden = !acc.isAdmin;
  showView(viewDashboard);
  renderReportList();
  if(!VISIBLE.length){ showNoAccess(acc); return; }
  openReport(reportFromHash() || localStorage.getItem(LAST_REPORT_KEY) || VISIBLE[0].id);
});

function showNoAccess(acc){
  activeReportId = null;
  Object.values(frames).forEach(f => f.classList.remove("active"));
  embedLoading.classList.remove("show");
  reportGroup.textContent = "Role: " + acc.roleName;
  reportTitle.textContent = "Belum ada menu untuk akun Anda";
  reportBadge.textContent = "Tanpa akses"; reportBadge.className = "report-badge public";
  let box = document.getElementById("no-access");
  if(!box){ box = document.createElement("div"); box.id = "no-access"; box.className = "no-access"; embedWrap.appendChild(box); }
  box.textContent = "Role Anda belum diberi akses ke menu mana pun. Hubungi admin untuk mengatur hak akses.";
  box.hidden = false;
}

// ================= LAPORAN: navigasi & embed =================
const reportList = document.getElementById("report-list");
const reportNav = document.getElementById("report-nav");
const navToggle = document.getElementById("nav-toggle");
const navScrim = document.getElementById("nav-scrim");
const reportGroup = document.getElementById("report-group");
const reportTitle = document.getElementById("report-title");
const reportBadge = document.getElementById("report-badge");
const actReload = document.getElementById("act-reload");
const actOpen = document.getElementById("act-open");
const actFull = document.getElementById("act-full");
const embedWrap = document.getElementById("embed-wrap");
const embedLoading = document.getElementById("embed-loading");
const secureHint = document.getElementById("secure-hint");
const secureHintClose = document.getElementById("secure-hint-close");

const frames = {};       // iframe yang sudah dibuat, per id laporan
let activeReportId = null;
const mobileQuery = window.matchMedia("(max-width: 900px)");

function reportFromHash(){
  const id = decodeURIComponent(location.hash.replace(/^#\/?/, ""));
  return VISIBLE.some(r => r.id === id) ? id : null;
}

function renderReportList(){
  reportList.innerHTML = "";
  let lastGroup = null;
  VISIBLE.forEach((r) => {
    if(r.group && r.group !== lastGroup){
      const g = document.createElement("li");
      g.className = "report-group";
      g.textContent = r.group;
      reportList.appendChild(g);
      lastGroup = r.group;
    }
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "report-item";
    btn.dataset.id = r.id;
    const name = document.createElement("span");
    name.className = "report-item-name";
    name.textContent = r.title;
    btn.appendChild(name);
    if(r.pages){
      const sub = document.createElement("span");
      sub.className = "report-item-sub";
      sub.textContent = r.pages;
      btn.appendChild(sub);
    }
    if(r.mode === "secure"){
      const lock = document.createElement("span");
      lock.className = "report-item-lock";
      lock.title = "Login Microsoft";
      lock.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
      btn.appendChild(lock);
    }
    btn.addEventListener("click", () => {
      openReport(r.id);
      if(mobileQuery.matches) setNavOpen(false);
    });
    li.appendChild(btn);
    reportList.appendChild(li);
  });
}

function getFrame(report){
  if(frames[report.id]) return frames[report.id];
  const iframe = document.createElement("iframe");
  iframe.title = report.title;
  iframe.src = report.src;
  iframe.allowFullscreen = true;
  iframe.className = "pbi-frame";
  embedLoading.classList.add("show");
  iframe.addEventListener("load", () => {
    iframe.classList.add("ready");
    if(activeReportId === report.id) embedLoading.classList.remove("show");
  });
  embedWrap.appendChild(iframe);
  frames[report.id] = iframe;
  return iframe;
}

function openReport(id){
  const report = VISIBLE.find(r => r.id === id) || VISIBLE[0];
  if(!report) return;
  const na = document.getElementById("no-access"); if(na) na.hidden = true;
  activeReportId = report.id;
  localStorage.setItem(LAST_REPORT_KEY, report.id);
  if(location.hash !== "#/" + report.id) history.replaceState(null, "", "#/" + report.id);

  reportList.querySelectorAll(".report-item").forEach(b => {
    const on = b.dataset.id === report.id;
    b.classList.toggle("active", on);
    if(on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  reportGroup.textContent = report.pages ? (report.group + " · " + report.pages) : (report.group || "Laporan");
  reportTitle.textContent = report.title;
  document.title = report.title + " · LFN Dashboard";
  const BADGE = { secure:"Login Microsoft", public:"Publik", demo:"Data contoh", internal:"Internal" };
  reportBadge.textContent = BADGE[report.mode] || "Publik";
  reportBadge.className = "report-badge " + (BADGE[report.mode] ? report.mode : "public");
  actOpen.href = report.openUrl || report.src;

  const frame = getFrame(report);
  Object.values(frames).forEach(f => f.classList.toggle("active", f === frame));
  embedLoading.classList.toggle("show", !frame.classList.contains("ready"));

  secureHint.hidden = !(report.mode === "secure" && localStorage.getItem("lfn.hideSecureHint") !== "1");
}

function setNavOpen(open){
  document.body.classList.toggle("nav-collapsed", !open);
  navToggle.setAttribute("aria-expanded", String(open));
  navScrim.hidden = !(open && mobileQuery.matches);
}

navToggle.addEventListener("click", () => setNavOpen(document.body.classList.contains("nav-collapsed")));
navScrim.addEventListener("click", () => setNavOpen(false));
mobileQuery.addEventListener("change", (e) => setNavOpen(!e.matches));
setNavOpen(!mobileQuery.matches);

actReload.addEventListener("click", () => {
  const f = frames[activeReportId];
  if(!f) return;
  f.classList.remove("ready");
  embedLoading.classList.add("show");
  f.src = f.src;
});
actFull.addEventListener("click", () => {
  const f = frames[activeReportId];
  if(f && f.requestFullscreen) f.requestFullscreen();
});
secureHintClose.addEventListener("click", () => {
  secureHint.hidden = true;
  localStorage.setItem("lfn.hideSecureHint", "1");
});
window.addEventListener("hashchange", () => {
  const id = reportFromHash();
  if(id && id !== activeReportId && currentUserEmail) openReport(id);
});
