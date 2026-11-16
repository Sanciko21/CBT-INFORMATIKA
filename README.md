# DIGITAL ASSESSMENT — CBT INFORMATIKA

**Bab IV: Jejak Bermedia Digital** · Informatika SMP/MTs Kelas VIII · Kurikulum Merdeka

Aplikasi Computer Based Test (CBT) berbasis browser: 40 soal pilihan ganda, 4 halaman × 10 soal, 80 menit,
nilai otomatis, jadwal per kelas, ujian susulan, pemantauan anti-cheat, dan dashboard guru.

| Bagian | Teknologi |
| --- | --- |
| Frontend | HTML, CSS, JavaScript modul (tanpa build), ikon Lucide, grafik Chart.js — di-hosting di **Vercel** |
| Backend | **Google Apps Script** Web App |
| Database | **Google Spreadsheet** (satu file) |

---

## Daftar isi

1. [Cara kerja singkat](#1-cara-kerja-singkat)
2. [Struktur proyek](#2-struktur-proyek)
3. [Persiapan Google Spreadsheet](#3-persiapan-google-spreadsheet)
4. [Memasang kode Apps Script](#4-memasang-kode-apps-script)
5. [Inisialisasi spreadsheet](#5-inisialisasi-spreadsheet)
6. [Mengisi data siswa & ID_SISWA](#6-mengisi-data-siswa--id_siswa)
7. [Membuat akun admin](#7-membuat-akun-admin)
8. [Deploy Apps Script sebagai Web App](#8-deploy-apps-script-sebagai-web-app)
9. [Konfigurasi URL Web App di frontend](#9-konfigurasi-url-web-app-di-frontend)
10. [Deploy frontend ke Vercel](#10-deploy-frontend-ke-vercel)
11. [Uji koneksi](#11-uji-koneksi)
12. [Login admin, kunci jawaban, dan jadwal](#12-login-admin-kunci-jawaban-dan-jadwal)
13. [Hari ujian: membuka ujian & pengawasan](#13-hari-ujian-membuka-ujian--pengawasan)
14. [Ujian susulan & pengulangan](#14-ujian-susulan--pengulangan)
15. [Melihat hasil & ekspor](#15-melihat-hasil--ekspor)
16. [Uji coba lokal & pengujian otomatis](#16-uji-coba-lokal--pengujian-otomatis)
17. [Uji beban (wajib sebelum dipakai resmi)](#17-uji-beban-wajib-sebelum-dipakai-resmi)
18. [Keamanan, privasi, dan batasan yang perlu diketahui](#18-keamanan-privasi-dan-batasan-yang-perlu-diketahui)
19. [Pemecahan masalah](#19-pemecahan-masalah)
20. [Daftar hal yang WAJIB diganti/diisi](#20-daftar-hal-yang-wajib-digantidiisi)

---

## 1. Cara kerja singkat

```
 Siswa (Chromebook/laptop)                 Vercel (statis)              Google Apps Script            Google Spreadsheet
 ─────────────────────────                 ───────────────              ──────────────────            ──────────────────
 index.html  pilih kelas & nama  ───────▶  HTML/CSS/JS  ──POST JSON──▶  doPost → router      ──────▶  DATA_SISWA, JADWAL,
 exam.html   fullscreen → sesi                                          validasi, LockService          KONFIGURASI (kunci),
             jawaban di localStorage                                    penilaian di server            SESI_UJIAN, IZIN_SUSULAN,
 result.html nilai dari server                                                                         HASIL_UJIAN, LOG_AUDIT
 admin.html  dashboard guru (login)
```

- **Soal** disimpan di Apps Script (`Questions.gs`) dan hanya dikirim ke siswa yang sesinya valid — tidak bisa dibaca publik sebelum ujian.
- **Kunci jawaban** hanya ada di sheet `KONFIGURASI` dan hanya dibaca server. Tidak pernah dikirim ke browser siswa.
- **Jawaban siswa** disimpan sementara di perangkat (localStorage) agar aman saat halaman dimuat ulang, dikirim ke server saat
  dikumpulkan, dinilai ulang oleh server, lalu **hanya rekapnya** yang disimpan (`HASIL_UJIAN`). Jawaban A/B/C/D per nomor tidak disimpan.
- **Waktu** dihitung dari tenggat yang dibuat server. Memuat ulang halaman tidak mereset waktu.
- Komunikasi browser → Apps Script memakai `POST` dengan `Content-Type: text/plain` (simple request, tanpa preflight CORS) dan
  mengikuti redirect 302 Apps Script ke `script.googleusercontent.com`. Pola ini bekerja untuk deployment **"Anyone"**.

## 2. Struktur proyek

```
digital-assessment-cbt/
├── index.html            Halaman depan: pilih kelas & nama, konfirmasi identitas
├── exam.html             Halaman ujian (konfirmasi → fullscreen → 4 halaman × 10 soal)
├── result.html           Halaman hasil
├── admin.html            Dashboard guru/admin
├── css/                  style.css (dasar + landing), exam.css, result.css, admin.css
├── js/
│   ├── config.js         ← SATU-SATUNYA tempat URL Web App
│   ├── api.js            Klien API: retry bertahap, sinkron jam server
│   ├── store.js          Penyimpanan sementara di browser
│   ├── identity.js       Logika halaman depan
│   ├── exam.js           Logika ujian (sesi, render soal, kirim jawaban, pemulihan)
│   ├── timer.js          Timer dari tenggat server
│   ├── anti-cheat.js     Deteksi pindah tab & keluar fullscreen (+ suara, deduplikasi)
│   ├── fullscreen.js     Fullscreen API
│   ├── result.js         Halaman hasil
│   ├── admin.js          Dashboard guru
│   ├── ui.js, icons.js, xlsx.js
├── assets/               Logo & Chart.js (disertakan lokal agar tidak bergantung CDN)
├── apps-script/          Kode backend (.gs) + appsscript.json  — TIDAK di-deploy ke Vercel
├── tools/                Server lokal, emulator Apps Script, uji e2e, uji beban, konverter data
├── tests/                Uji otomatis backend
├── vercel.json           Header keamanan (CSP, dll.)
└── .vercelignore         Memastikan hanya frontend yang di-deploy
```

**Sheet yang dibuat otomatis**

| Sheet | Isi |
| --- | --- |
| `DATA_SISWA` | `ID_SISWA, NO_ABSEN, KELAS, NAMA` |
| `HASIL_UJIAN` | `TIMESTAMP, ID_SISWA, NAMA, KELAS, NO_ABSEN, JUMLAH_BENAR, JUMLAH_SALAH, TIDAK_DIJAWAB, NILAI, DURASI, STATUS, JUMLAH_PELANGGARAN, STATUS_PENGAWASAN, JENIS_UJIAN, ID_SESI` |
| `KONFIGURASI` | Status ujian, durasi, pengaturan anti-cheat, `KUNCI_01`–`KUNCI_40` |
| `SESI_UJIAN` | Sesi aktif & riwayat sesi (tanpa jawaban) |
| `JADWAL` | Jadwal utama per kelas (dipisah dari KONFIGURASI agar mudah diedit per baris) |
| `IZIN_SUSULAN` | Izin susulan & pengulangan beserta alasan, pembuat, dan pemakaiannya |
| `LOG_AUDIT` | Catatan semua perubahan oleh admin |

> Tidak ada sheet `JAWABAN_SISWA`, `DETAIL_JAWABAN`, atau `RIWAYAT_JAWABAN`.

## 3. Persiapan Google Spreadsheet

1. Masuk ke Google dengan akun **sekolah/guru** yang akan menjadi pemilik data.
2. Buat spreadsheet kosong baru, beri nama mis. **"Database CBT Informatika Bab IV"**.
3. **File › Setelan › Zona waktu** → pilih zona waktu sekolah. Bawaan proyek ini **(GMT+08:00) Makassar** (WITA).
   Bila sekolah memakai WIB, pilih Jakarta dan ubah juga `timeZone` di `apps-script/appsscript.json` serta
   `SCHOOL_TIMEZONE` di `js/config.js` menjadi `Asia/Jakarta`.

## 4. Memasang kode Apps Script

### Cara A — manual (tanpa terminal)

1. Di spreadsheet: **Ekstensi › Apps Script**.
2. **Setelan proyek (ikon roda gigi)** › centang **"Tampilkan file manifes 'appsscript.json' di editor"**.
3. Kembali ke **Editor**. Ganti isi `appsscript.json` dengan isi file `apps-script/appsscript.json`.
4. Hapus isi `Kode.gs`/`Code.gs`, lalu buat file skrip (tombol **+ › Skrip**) dengan nama **persis** berikut dan salin isinya
   dari folder `apps-script/`:

   `Config` · `Utils` · `Questions` · `SecurityService` · `StudentService` · `AnswerService` · `AccessService` ·
   `ExamService` · `ResultService` · `AdminService` · `Setup` · `Code`

5. Klik **Simpan** (ikon disket).

### Cara B — dengan clasp (untuk yang terbiasa terminal)

1. Di spreadsheet buka **Ekstensi › Apps Script** sekali agar proyek skrip terikat terbentuk, lalu salin
   **ID Skrip** dari **Setelan proyek**.
2. Aktifkan Apps Script API: <https://script.google.com/home/usersettings>.
3. Di terminal:

```bash
npm install -g @google/clasp
clasp login
cd digital-assessment-cbt
# Jangan memakai "clasp clone" — perintah itu menimpa file .gs proyek ini dengan file kosong.
echo '{"scriptId":"ID_SKRIP_ANDA","rootDir":"apps-script"}' > .clasp.json
clasp push --force        # mengunggah semua file apps-script/*.gs + appsscript.json
```

> **Opsional — skrip standalone:** bila kode dipasang sebagai proyek Apps Script terpisah (bukan dari menu spreadsheet),
> isi **Setelan proyek › Properti skrip** dengan `SPREADSHEET_ID` = ID spreadsheet (bagian URL di antara `/d/` dan `/edit`).
> Pada cara A di atas properti ini tidak diperlukan.

## 5. Inisialisasi spreadsheet

1. Muat ulang tab spreadsheet. Menu **CBT Informatika** akan muncul.
2. Pilih **CBT Informatika › 1. Inisialisasi Spreadsheet**.
3. Google meminta izin (*Authorization required*) → pilih akun → **Advanced/Lanjutan › Go to … (unsafe)** → **Allow**.
   Peringatan ini normal untuk skrip buatan sendiri.
4. Jalankan menu yang sama sekali lagi bila izin baru saja diberikan. Semua sheet, header, format kolom, konfigurasi bawaan,
   dan jadwal bawaan (tanpa tanggal/jam) akan dibuat. Menjalankannya ulang aman — data yang sudah ada tidak ditimpa.

## 6. Mengisi data siswa & ID_SISWA

Data siswa kelas VIII.1–VIII.11 sudah dikonversi dari `Data Siswa Ujian.xlsx` menjadi
**`DATA_SISWA_import.csv`** (383 siswa) yang sengaja diletakkan **di luar** folder proyek
(`…/DIGITAL ASSESSMENT CBT/DATA_SISWA_import.csv`) agar tidak ikut ter-deploy atau ter-commit.

**Mengimpor:**

1. Buka sheet **DATA_SISWA**.
2. **File › Impor › Upload** → pilih `DATA_SISWA_import.csv`.
3. Lokasi impor: **Ganti sheet saat ini (Replace current sheet)** → **Impor data**.
4. Jalankan **CBT Informatika › 3. Buat ID_SISWA Otomatis & Rapikan Data**. Menu ini mengisi ID yang kosong, merapikan penulisan
   kelas, mengurutkan per kelas & nomor absen, dan melaporkan nomor absen ganda.
5. Jalankan **Periksa Kesiapan Sistem** dan pastikan tidak ada peringatan data.

**Aturan ID_SISWA:** format `KELAS-NOABSEN`, mis. `VIII1-001`, `VIII10-036`. Kombinasi kelas + nomor absen harus unik.
ID hanya dipakai internal (tidak ditampilkan ke siswa). **Jangan mengubah ID setelah ujian dimulai** — hasil ujian terhubung ke ID.
Menambah siswa baru: isi `NO_ABSEN, KELAS, NAMA` di baris baru, biarkan `ID_SISWA` kosong, lalu jalankan menu nomor 3.

**Perapian yang dilakukan saat konversi (mohon dicek guru):**

| Kelas | Catatan |
| --- | --- |
| VIII.11 | Di file Excel nomor absen melompat dari 24 ke 26. Mengikuti `Data Siswa Ujian.pdf`, nomor dinomori ulang 1–34 (PUTU AGAS SETYADI = 25 … SILVESTER UMBU MARUMATA = 34). |
| VIII.4 | Tanda ⭐ dihapus dari nama AVRIL TIFANI, PUTU AUDI NAILA RATIH, PUTU BILLY ADAM LESMANA, SYIFA AURA MAULID DIANTARI. |
| VIII.7 | Nama **FERDI ARDIANSYAH** bertanda ❌ di Excel. Tetap dimasukkan; **hapus barisnya** di DATA_SISWA bila siswa sudah tidak aktif. |
| VIII.2 | Tiga baris bernomor 33–35 tanpa nama diabaikan; 34 siswa terbaca. |
| VIII.6 | Urutan baris no. 22 & 23 di Excel tertukar; diurutkan berdasarkan nomor absen. Kolom selain NO & NAMA tidak dibaca. |

Konverter dapat dijalankan ulang bila data berubah:

```bash
pip install openpyxl
python tools/convert_data_siswa.py "../Data Siswa Ujian.xlsx" "../DATA_SISWA_import.csv" --renumber
```

## 7. Membuat akun admin

1. **CBT Informatika › 2. Atur Password Admin**.
2. Isi nama pengguna (mis. `guru`) dan password (min. 8 karakter, berisi huruf & angka).
3. Password disimpan sebagai **hash PBKDF2 + salt di Script Properties**, bukan di spreadsheet. Ulangi menu ini untuk menambah
   akun guru lain atau mereset password. **Daftar Akun Admin** dipakai untuk melihat/menghapus akun.

## 8. Deploy Apps Script sebagai Web App

1. Di editor Apps Script: **Terapkan (Deploy) › Deployment baru**.
2. Jenis: **Aplikasi web (Web app)**.
3. **Jalankan sebagai: Saya (Me)** · **Yang memiliki akses: Siapa saja (Anyone)**.
   > Harus **"Anyone"**, bukan "Anyone with Google account" atau "hanya domain sekolah". Pilihan lain membuat browser
   > siswa diarahkan ke halaman login Google dan permintaan API gagal (CORS). Bila admin Google Workspace sekolah
   > menonaktifkan opsi "Anyone", deploy dari akun Google lain yang mengizinkannya atau minta admin mengaktifkannya.
4. **Terapkan** → salin **URL aplikasi web** (berakhiran `/exec`).

**Setiap kali kode `.gs` diubah:** **Terapkan › Kelola deployment › ✏️ Edit › Versi: Versi baru › Terapkan**.
Dengan cara ini URL tetap sama. Membuat "Deployment baru" menghasilkan URL baru.

## 9. Konfigurasi URL Web App di frontend

Buka `js/config.js` dan ganti **satu baris** ini:

```js
API_URL: 'https://script.google.com/macros/s/GANTI_DENGAN_ID_DEPLOYMENT/exec',
```

menjadi URL dari langkah 8, mis. `https://script.google.com/macros/s/AKfycbx…/exec`
(akun Workspace: `https://script.google.com/a/macros/<domain>/s/AKfycbx…/exec`).
URL ini tidak rahasia — keamanan dijaga di server. **Jangan** menaruh password/kunci jawaban di file frontend mana pun.

## 10. Deploy frontend ke Vercel

### Cara A — Vercel CLI

```bash
npm install -g vercel
cd digital-assessment-cbt
vercel login
vercel            # pertama kali: Set up and deploy? Y · Framework: Other · Build command: (kosong) · Output: ./
vercel --prod     # rilis ke domain produksi
```

### Cara B — melalui GitHub

1. Buat repositori **privat** di GitHub dan push folder `digital-assessment-cbt` (file `.gitignore` sudah mencegah
   `*.csv`/`*.xlsx` data siswa ikut ter-commit).
2. Di vercel.com: **Add New › Project › Import** repositori tersebut.
3. Framework Preset: **Other** · Build Command: kosong · Output Directory: kosong/`./` → **Deploy**.

`.vercelignore` memastikan folder `apps-script/`, `tools/`, `tests/`, README, dan file data tidak ikut dipublikasikan.
`vercel.json` menambahkan header keamanan: Content-Security-Policy (hanya mengizinkan koneksi ke `script.google.com`),
`X-Frame-Options`, `Referrer-Policy: no-referrer`, dan `Permissions-Policy`.

## 11. Uji koneksi

1. Buka URL Web App (`…/exec`) langsung di browser → harus tampil JSON `{"ok":true,"data":{"app":"DIGITAL ASSESSMENT — CBT INFORMATIKA",…}}`.
2. Buka situs Vercel → daftar kelas VIII.1–VIII.11 muncul dan jadwal terbaca.
3. Pilih kelas → nama siswa urut nomor absen.
4. Buka `/admin.html` → login.
5. Di spreadsheet jalankan **Periksa Kesiapan Sistem**.

## 12. Login admin, kunci jawaban, dan jadwal

**Kunci jawaban** — menu **Kunci Jawaban**. Dokumen soal tidak menyertakan kunci, jadi kunci **harus diisi guru**.
Klik huruf A–D per nomor (arahkan kursor ke teks untuk melihat soal & pilihan lengkap) atau gunakan **Isi cepat**
(tempel 40 huruf, mis. `ABCD…` atau `1A 2B 3C…`). Ujian **tidak dapat dimulai** sebelum 40 kunci terisi.
Mengubah kunci setelah ada hasil memerlukan konfirmasi: **nilai yang sudah tersimpan tidak dihitung ulang** karena jawaban
per nomor memang tidak disimpan. Pastikan kunci benar sebelum kelas pertama mulai.

**Jadwal** — menu **Jadwal Ujian**. Jadwal bawaan sesuai pembagian hari (Senin: VIII.10, VIII.11, VIII.9; Selasa: VIII.4,
VIII.5; Rabu: VIII.1, VIII.8; Kamis: VIII.7, VIII.3, VIII.6; Jumat: VIII.2), semuanya berstatus **TUTUP** dan tanpa
tanggal/jam karena belum dikonfirmasi.

| Status | Arti |
| --- | --- |
| `TUTUP` | Kelas tidak dapat memulai ujian utama. |
| `TERJADWAL` | Otomatis terbuka pada tanggal & rentang jam yang diisi. |
| `BUKA` | Terbuka sekarang (dibuka manual oleh guru) sampai ditutup. |

Jam selesai = **batas akhir siswa dapat memulai**; setiap siswa tetap mendapat durasi penuh 80 menit sejak ia mulai.
Tombol **Tutup semua akses** (STATUS_UJIAN = NONAKTIF) menutup semua sesi baru, tetapi siswa yang sedang mengerjakan
tetap dapat menyelesaikan ujiannya.

**Pengaturan** — durasi, masa tenggang pengiriman (bawaan 10 menit), deteksi tab, deteksi fullscreen, suara,
batas peringatan (bawaan 10), kebijakan batas (bawaan: tandai untuk pemeriksaan, tidak dikumpulkan otomatis),
dan tampil/sembunyikan nilai bagi siswa.

## 13. Hari ujian: membuka ujian & pengawasan

**Sebelum kelas masuk**
- [ ] Kunci jawaban 40/40, status ujian AKTIF.
- [ ] Jadwal kelas: `BUKA` (atau `TERJADWAL` dengan tanggal & jam benar).
- [ ] Perangkat siswa memakai **Google Chrome / Microsoft Edge terbaru** (Chromebook sangat disarankan). iPhone/Safari
      tidak mendukung Fullscreen API sehingga tidak dapat memulai bila deteksi fullscreen aktif.
- [ ] Buka **Pemantauan** di laptop guru.

**Alur siswa**: buka situs → pilih kelas & nama → centang konfirmasi → **MULAI UJIAN** → layar konfirmasi →
**MULAI SEKARANG** → fullscreen → soal tampil dan waktu berjalan.

**Prosedur pengawasan identitas (wajib).** Memilih nama dari daftar bukanlah autentikasi yang kuat. Pengawas:
1. Berkeliling dan mencocokkan **nama & nomor absen di pojok kanan atas layar** setiap siswa dengan siswanya.
2. Mencocokkan daftar di menu **Pemantauan** dengan siswa yang hadir.
3. Bila siswa salah memilih nama: **Batalkan sesi** (alasan wajib) → siswa memilih nama yang benar. Bila siswa yang namanya
   terpakai belum ujian, ia dapat langsung memulai; bila sesi palsu sudah dikumpulkan, beri **izin pengulangan** dengan alasan.
4. Bila perangkat siswa mati/rusak: **Buka kunci perangkat** → siswa memilih namanya di perangkat lain dan melanjutkan.
   Sisa waktu tetap berjalan. Jawaban yang tersimpan di perangkat lama **tidak ikut pindah**.
5. Sarankan siswa memulai **bergelombang** (mis. per baris meja, selang ±20 detik) agar server Apps Script tidak menerima
   35 permintaan pembuatan sesi pada detik yang sama. Bila server sibuk, aplikasi otomatis mencoba lagi dan menampilkan
   pesan antrean — waktu ujian belum berjalan sebelum sesi berhasil dibuat.

**Peringatan (anti-cheat).** Setiap kali siswa berpindah tab/aplikasi atau keluar fullscreen, muncul peringatan berwarna
(1–3 kuning, 4–6 oranye, 7–9 merah, 10 merah gelap) dengan suara. Satu kejadian dihitung satu kali (keluar fullscreen
sekaligus pindah tab = 1). Memuat ulang halaman dihitung 1 kejadian. Pada peringatan ke-10 status menjadi
**PERLU_PEMERIKSAAN**, ujian **tetap berlanjut**, dan kejadian berikutnya tetap dicatat tanpa overlay yang mengganggu.

## 14. Ujian susulan & pengulangan

Menu **Ujian Susulan**:

- **Susulan** — untuk siswa yang **belum** memiliki nilai (tidak hadir, sesi habis tanpa pengumpulan, dll.).
  Pilih kelas → pilih satu/beberapa siswa atau **seluruh kelas** → atur **akses mulai**, **batas akses**, durasi (opsional)
  → **Berikan izin**. Siswa yang sudah memiliki nilai otomatis dilewati.
- **Pengulangan** — untuk siswa yang **sudah** memiliki nilai. **Alasan wajib** dan tercatat. Bila siswa mengerjakan ulang,
  nilai lama ditandai `DIGANTIKAN` (tetap tersimpan untuk audit) dan nilai baru menjadi satu-satunya nilai sah.
- Izin yang belum dipakai dapat **dicabut**. Semua pemberian/pencabutan tercatat di **Log Aktivitas** dan sheet `LOG_AUDIT`.
- Hasil susulan dicatat dengan `JENIS_UJIAN = SUSULAN`.

Tanpa izin, siswa tidak dapat mengakses ujian di luar jadwal utama kelasnya, dan satu ID_SISWA hanya memiliki satu hasil sah.

## 15. Melihat hasil & ekspor

- **Dashboard**: total siswa, sudah/belum ujian, sedang ujian, rata-rata, tertinggi, terendah, perlu pemeriksaan,
  grafik per kelas, dan sebaran nilai.
- **Hasil Ujian**: filter kelas & status, cari nama, urutkan kolom, paginasi. Urutan bawaan: kelas lalu nomor absen.
- **Ekspor**: tombol **Excel** menghasilkan `.xlsx` asli (aman untuk Excel berbahasa Indonesia), tombol **CSV** untuk
  Google Sheets/aplikasi lain. Ekspor mengikuti filter yang sedang aktif.
- Data mentah juga dapat dilihat/diunduh langsung dari sheet `HASIL_UJIAN` (**File › Download**).

Status hasil: `SELESAI`, `SELESAI_WAKTU_HABIS` (dikumpulkan otomatis saat waktu habis), `SELESAI_BATAS_PELANGGARAN`
(hanya bila kebijakan "tandai dan kumpulkan" dipilih), `TERLAMBAT` (diterima setelah masa tenggang — otomatis
PERLU_PEMERIKSAAN), `DIGANTIKAN` (nilai lama setelah pengulangan resmi).

## 16. Uji coba lokal & pengujian otomatis

Hanya butuh **Node.js 20+** (tanpa instalasi paket untuk server & uji backend).

```bash
cd digital-assessment-cbt

# Server lokal: frontend + kode .gs yang sama dijalankan lewat emulator Apps Script
node tools/dev-server.mjs --reset --admin-password RahasiaLokal1
# buka http://localhost:5173 dan http://localhost:5173/admin.html  (pengguna: guru)
# Akun lokal TERPISAH dari akun Google Spreadsheet. Lupa password lokal? Jalankan ulang
# dengan --admin-password PasswordBaru1 (tanpa --reset, data lokal tetap aman).

# Uji otomatis backend (53 skenario: identitas, jadwal, sesi, penilaian, integritas, susulan, keamanan, privasi)
node --test tests/backend.test.mjs

# Uji ujung-ke-ujung di Chrome/Edge (21 langkah) — server lokal harus berjalan
cd tools && npm install && ADMIN_PASSWORD=RahasiaLokal1 node e2e.mjs
```

Server lokal memuat `../DATA_SISWA_import.csv` bila ada, menyimpan data di `.dev-data/db.json`, dan **bukan** untuk ujian
sungguhan. Uji lokal membuktikan logika, **bukan** kapasitas Google — lihat bagian 17.

## 17. Uji beban (wajib sebelum dipakai resmi)

Apps Script memiliki batas eksekusi serentak (untuk Web App "Execute as me", semua permintaan siswa dihitung atas akun
pemilik; lihat [kuota Apps Script](https://developers.google.com/apps-script/guides/services/quotas)). Karena itu lakukan uji
minimal **35 dan 50 pengguna bersamaan** pada **salinan** database:

1. Spreadsheet asli: **File › Buat salinan** (skrip ikut tersalin). Kerjakan langkah berikut di **salinan**.
2. Di salinan: **CBT Informatika › Uji Beban › Buat data uji (kelas UJI)** → 38 peserta fiktif (satu kelas penuh) & jadwal UJI = BUKA.
3. Deploy salinan sebagai Web App (langkah 8), login ke dashboard dengan URL tersebut, isi kunci jawaban apa saja.
4. Jalankan dari komputer mana pun:

   ```bash
   node tools/load-test.mjs --url "https://script.google.com/macros/s/URL_SALINAN/exec" --users 35
   node tools/load-test.mjs --url "https://script.google.com/macros/s/URL_SALINAN/exec" --users 50
   ```

   Skrip menjalankan alur lengkap (checkAccess → startExam → syncSession → submitExam + kirim ulang) secara bersamaan,
   lalu menampilkan latensi p50/p95, jumlah percobaan ulang, dan kode galat. Skrip menolak kelas selain `UJI`.
5. Kriteria lulus yang disarankan: semua peserta selesai, tidak ada hasil ganda di `HASIL_UJIAN`, p95 `startExam` dan
   `submitExam` < 15 detik. Bila banyak `SERVER_BUSY`, terapkan mulai bergelombang (bagian 13).
6. Hapus data uji: **Uji Beban › Hapus data uji**, atau buang salinan spreadsheet.

## 18. Keamanan, privasi, dan batasan yang perlu diketahui

**Yang diterapkan**
- Server memvalidasi ID_SISWA, jadwal, izin susulan, sesi, token perangkat, tenggat, dan struktur 40 jawaban;
  nilai **selalu dihitung ulang di server**.
- `LockService` pada pembuatan sesi, penyimpanan hasil, izin susulan, kunci, dan jadwal. Pengiriman bersifat
  **idempotent** (kiriman ulang mengembalikan hasil yang sama, tidak membuat baris baru).
- Satu sesi terikat ke satu perangkat (token acak 256-bit, server menyimpan hash-nya). Perangkat lain ditolak sampai guru
  membuka kunci.
- Login admin: hash PBKDF2-HMAC-SHA256 + salt, token sesi acak (berlaku 6 jam, disimpan di sessionStorage),
  pembatasan percobaan login (5 kali gagal → kunci 15 menit), dan **setiap endpoint admin memeriksa token di server**.
- Input admin ditulis ke sheet dengan perlindungan *formula injection*; header CSP membatasi skrip & koneksi.
- Identitas hanya kelas, nomor absen, dan nama; tidak ada nomor induk apa pun yang diminta, disimpan, atau dikirim.

**Batasan yang jujur**
- **Fullscreen bukan kiosk mode.** Browser hanya dapat *mendeteksi* keluar fullscreen/pindah tab, bukan mencegahnya.
  Sistem tidak dapat membaca tab lain, aplikasi lain, ponsel kedua, atau catatan kertas. Pengawasan guru tetap utama.
- **Pemilihan nama bukan autentikasi kuat** — gunakan prosedur pengawasan identitas di bagian 13.
- Jawaban yang belum dikumpulkan hanya ada di perangkat siswa. Bila perangkat rusak total, jawaban yang belum terkirim
  hilang; siswa dapat melanjutkan sisa waktu di perangkat lain (setelah guru membuka kunci) atau diberi izin susulan.
- Daftar kelas & nama siswa dapat dibaca siapa pun yang mengetahui URL situs (dibutuhkan untuk memilih nama).
- Mode Tamu Chromebook menghapus penyimpanan saat sesi tamu ditutup — jangan menutup sesi tamu sebelum ujian terkirim.
- Kapasitas serentak Apps Script terbatas; aplikasi mengantre & mencoba ulang otomatis tanpa kehilangan jawaban, tetapi
  kapasitas nyata harus dibuktikan dengan uji beban (bagian 17).

**Catatan isi soal (disalin apa adanya dari dokumen sumber, tidak diubah):**
soal 13 & 14 merujuk "Tabel 4.1" — tabelnya ditambahkan di `Questions.gs` (`TABEL_4_1`) dan tampil sekali di atas
soal 13; soal 3 opsi B tertulis
"…dapat sudah disalin…". Bila ingin diperbaiki, ubah `apps-script/Questions.gs` lalu deploy versi baru.

## 19. Pemecahan masalah

| Gejala | Penyebab & solusi |
| --- | --- |
| "Aplikasi belum dikonfigurasi" | `API_URL` di `js/config.js` belum diisi/salah format. |
| "Gagal terhubung ke server" di semua perangkat | Deployment bukan "Anyone", URL salah, atau belum membuat **versi baru** setelah mengubah kode. Buka URL `/exec` di browser untuk memeriksa. |
| Menu "CBT Informatika" tidak muncul | Muat ulang spreadsheet; pastikan file `Setup.gs` ada dan tersimpan. |
| "Sheet … belum tersedia" | Jalankan menu **Inisialisasi Spreadsheet**. |
| Nama siswa baru belum muncul | Jalankan menu **Buat ID_SISWA Otomatis**, lalu **Bersihkan Cache** (atau tunggu 10 menit). |
| "Ujian belum siap" | Kunci jawaban belum 40/40. |
| "Ujian belum dapat diakses" | Jadwal kelas TUTUP/di luar jam, atau siswa butuh izin susulan. |
| "Sesi aktif di perangkat lain" | Gunakan perangkat semula, atau guru **Buka kunci perangkat** di menu Pemantauan. |
| "Fullscreen gagal diaktifkan" | Gunakan Chrome/Edge terbaru; jangan di dalam aplikasi lain (WebView). Tekan tombol lagi. |
| Jam jadwal meleset | Samakan zona waktu spreadsheet, `appsscript.json`, dan `SCHOOL_TIMEZONE` (menu Periksa Kesiapan menampilkannya). |
| "Server sedang sibuk" | Normal saat banyak siswa memulai bersamaan; aplikasi mencoba ulang otomatis. Mulai bergelombang. |
| Siswa tidak sempat mengirim (listrik padam) | Buka situs di **perangkat yang sama**: jawaban tersimpan dikirim otomatis. Bila lewat masa tenggang, hasil diberi status TERLAMBAT untuk ditinjau guru. |

## 20. Daftar hal yang WAJIB diganti/diisi

| Item | Lokasi |
| --- | --- |
| URL Web App Apps Script | `js/config.js` → `API_URL` |
| Spreadsheet ID (hanya untuk skrip standalone) | Apps Script › Setelan proyek › Properti skrip `SPREADSHEET_ID` |
| Kredensial admin awal | Menu spreadsheet **Atur Password Admin** (tidak pernah ditulis di kode) |
| Data siswa | Sheet `DATA_SISWA` (impor `DATA_SISWA_import.csv`, lalu menu Buat ID_SISWA) |
| Kunci jawaban 1–40 | Dashboard › Kunci Jawaban |
| Tanggal & jam jadwal tiap kelas | Dashboard › Jadwal Ujian |
| Zona waktu (bila bukan WITA) | Setelan spreadsheet, `appsscript.json`, `js/config.js` |
