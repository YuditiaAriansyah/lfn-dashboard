import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, deleteDoc, collection, getDocs, orderBy, query, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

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
const ADMIN_EMAIL = "yuditia.ariansyah@lfn-id.com";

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
    pages: "Data contoh",
    mode: "demo",
    src: "ops/operasional.html?v=20261210a",
    openUrl: "ops/operasional.html?v=20261210a"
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
  loadAllowedUsers();
});
adminBackBtn.addEventListener("click", () => showView(viewDashboard));

adminAddForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearAdminError();
  const email = adminAddInput.value.trim().toLowerCase();
  if(!email.endsWith("@" + ALLOWED_DOMAIN)){
    showAdminError("Email harus menggunakan domain @" + ALLOWED_DOMAIN);
    return;
  }
  adminAddBtn.disabled = true;
  try{
    await setDoc(doc(db, "allowedUsers", email), {
      email,
      addedBy: currentUserEmail,
      addedAt: serverTimestamp()
    });
    adminAddInput.value = "";
    await loadAllowedUsers();
  } catch(err){
    console.error(err);
    showAdminError("Gagal menambahkan user. Coba lagi.");
  } finally {
    adminAddBtn.disabled = false;
  }
});

async function loadAllowedUsers(){
  adminUserList.innerHTML = "";
  const emptyLi = document.createElement("li");
  emptyLi.className = "admin-user-empty";
  emptyLi.textContent = "Memuat...";
  adminUserList.appendChild(emptyLi);
  try{
    const q = query(collection(db, "allowedUsers"), orderBy("email"));
    const snap = await getDocs(q);
    adminUserList.innerHTML = "";
    if(snap.empty){
      const li = document.createElement("li");
      li.className = "admin-user-empty";
      li.textContent = "Belum ada user tambahan yang diizinkan.";
      adminUserList.appendChild(li);
      return;
    }
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const li = document.createElement("li");
      li.className = "admin-user-row";
      const span = document.createElement("span");
      span.textContent = data.email;
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "admin-del-btn";
      delBtn.textContent = "Hapus";
      delBtn.addEventListener("click", async () => {
        delBtn.disabled = true;
        try{
          await deleteDoc(doc(db, "allowedUsers", docSnap.id));
          await loadAllowedUsers();
        } catch(err){
          console.error(err);
          showAdminError("Gagal menghapus user. Coba lagi.");
          delBtn.disabled = false;
        }
      });
      li.appendChild(span);
      li.appendChild(delBtn);
      adminUserList.appendChild(li);
    });
  } catch(err){
    console.error(err);
    adminUserList.innerHTML = "";
    const li = document.createElement("li");
    li.className = "admin-user-empty";
    li.textContent = "Gagal memuat daftar user.";
    adminUserList.appendChild(li);
  }
}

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

  const isAdmin = email === ADMIN_EMAIL;
  if(!isAdmin){
    try{
      const allowedSnap = await getDoc(doc(db, "allowedUsers", email));
      if(!allowedSnap.exists()){
        showError("Akun " + email + " belum diizinkan mengakses dashboard. Hubungi admin untuk ditambahkan.");
        signOut(auth);
        return;
      }
    } catch(err){
      console.error(err);
      showError("Gagal memeriksa akses. Coba lagi.");
      signOut(auth);
      return;
    }
  }

  currentUserEmail = email;
  userEmailLabel.textContent = email;
  avatarInitial.textContent = email.charAt(0).toUpperCase();
  adminBtn.hidden = !isAdmin;
  showView(viewDashboard);
  openReport(reportFromHash() || localStorage.getItem(LAST_REPORT_KEY) || REPORTS[0].id);
});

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
  return REPORTS.some(r => r.id === id) ? id : null;
}

function renderReportList(){
  reportList.innerHTML = "";
  let lastGroup = null;
  REPORTS.forEach((r) => {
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
  const report = REPORTS.find(r => r.id === id) || REPORTS[0];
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
  const BADGE = { secure:"Login Microsoft", public:"Publik", demo:"Data contoh" };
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

renderReportList();
