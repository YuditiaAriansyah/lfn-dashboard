# LFN Dashboard

Halaman login + dashboard internal PT Lintas Fortuna Nusantara. Akses dibatasi
untuk akun Google dengan domain `@lfn-id.com`, lalu menampilkan laporan Power BI.

## Struktur project

```
lfn-dashboard/
├── index.html      -> struktur halaman (login + dashboard)
├── styles.css       -> semua styling & animasi
├── app.js            -> logic login Google (Firebase Auth)
├── assets/
│   └── logo.png      -> logo perusahaan
└── README.md
```

## Membuka di Visual Studio Code

1. Extract folder ini
2. VS Code -> **File > Open Folder...** -> pilih folder `lfn-dashboard`
3. Install extension **Live Server** (by Ritwick Dey) dari tab Extensions
4. Klik kanan pada `index.html` -> **Open with Live Server**

> Kenapa tidak cukup double-click `index.html` biasa? Karena `app.js` dimuat
> sebagai ES module (`type="module"`), browser memblokirnya kalau dibuka
> langsung lewat `file://`. Live Server (atau `python3 -m http.server`)
> menjalankan lewat `http://localhost`, jadi module bisa jalan normal.

## Yang perlu diisi sebelum dipakai

### 1. Firebase (autentikasi Google — gratis)
1. [console.firebase.google.com](https://console.firebase.google.com) -> **Add project**
2. **Build > Authentication > Sign-in method** -> aktifkan **Google**
3. **Authentication > Settings > Authorized domains** -> tambahkan `dashboard.lfn-id.com`
4. **Project settings > General > Your apps** -> tambah Web app -> copy `firebaseConfig`
5. Paste ke `app.js`, ganti bagian:
   ```js
   const firebaseConfig = {
     apiKey: "GANTI_INI",
     ...
   };
   ```

### 2. Link laporan Power BI
Di `index.html`, cari baris `src="https://app.powerbi.com/view?r=GANTI..."`
dan ganti dengan link **Publish to Web** dari laporan Anda.

## Deploy ke dashboard.lfn-id.com (GitHub Pages, gratis)

Dari dalam folder project, lewat terminal VS Code (**Terminal > New Terminal**):

```bash
git init
git add .
git commit -m "Initial dashboard"
git branch -M main
git remote add origin https://github.com/<username-anda>/lfn-dashboard.git
git push -u origin main
```

Lalu di GitHub:
1. Repo -> **Settings > Pages** -> Source: branch `main`, folder `/root`
2. **Custom domain** -> isi `dashboard.lfn-id.com` -> Save
3. Di DNS (Squarespace Domains), tambahkan CNAME: host `dashboard` -> `<username-anda>.github.io`
4. Setelah DNS aktif, centang **Enforce HTTPS** di GitHub Pages

## Catatan keamanan

Login Google membatasi siapa yang bisa **membuka halaman ini**, tapi link
Power BI "Publish to Web" di baliknya tetap bersifat publik secara teknis.
Untuk data sensitif tingkat tinggi, pertimbangkan Power BI Premium/Embedded.
