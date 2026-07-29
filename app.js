import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

// 1) GANTI object ini dengan Firebase config project Anda sendiri
//    (Firebase Console -> Project settings -> General -> Your apps -> SDK setup)
const firebaseConfig = {
  apiKey: "GANTI_INI",
  authDomain: "GANTI_INI.firebaseapp.com",
  projectId: "GANTI_INI",
  storageBucket: "GANTI_INI.appspot.com",
  messagingSenderId: "GANTI_INI",
  appId: "GANTI_INI"
};

const ALLOWED_DOMAIN = "lfn-id.com";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ hd: ALLOWED_DOMAIN }); // hint Google agar prioritaskan akun domain ini

const viewLoading = document.getElementById("view-loading");
const viewLogin = document.getElementById("view-login");
const viewDashboard = document.getElementById("view-dashboard");
const googleBtn = document.getElementById("google-btn");
const googleBtnLabel = document.getElementById("google-btn-label");
const loginAlert = document.getElementById("login-alert");
const signoutBtn = document.getElementById("signout-btn");
const avatarInitial = document.getElementById("avatar-initial");
const userEmailLabel = document.getElementById("user-email-label");

function showView(view){
  [viewLoading, viewLogin, viewDashboard].forEach(v => v.classList.remove("active"));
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

onAuthStateChanged(auth, (user) => {
  if(!user){
    googleBtn.disabled = false;
    googleBtnLabel.textContent = "Masuk dengan Google";
    showView(viewLogin);
    return;
  }
  const email = user.email || "";
  if(!email.toLowerCase().endsWith("@" + ALLOWED_DOMAIN)){
    showError("Akun " + email + " bukan email perusahaan (@" + ALLOWED_DOMAIN + "). Anda telah dikeluarkan otomatis.");
    signOut(auth);
    return;
  }
  userEmailLabel.textContent = email;
  avatarInitial.textContent = email.charAt(0).toUpperCase();
  showView(viewDashboard);
});
