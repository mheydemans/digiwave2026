# Dashboard Kehadiran Acara Puncak Digiwave 2026

Dashboard monitoring konfirmasi kehadiran peserta **Acara Puncak Digiwave 2026**, Direktorat Jenderal Infrastruktur Digital. Dashboard ini juga punya fitur **verifikasi kehadiran berbasis QR code** di lokasi acara.

🔗 **Dashboard:** `https://<username>.github.io/<nama-repo>/`
📱 **Halaman verifikasi (tujuan QR):** `https://<username>.github.io/<nama-repo>/#verifikasi`

> Ganti `<username>` dan `<nama-repo>` dengan akun dan nama repository GitHub Anda.

---

## Fitur

### 1. Data live dari Google Form
- Data diambil langsung dari dua Google Sheet hasil Google Form:
  - **Konfirmasi Kehadiran** (peserta internal, dipakai juga untuk QR verifikasi)
  - **Mitra Kerja** (undangan industri, hanya info tambahan dan tidak termasuk QR verifikasi)
- Pembaruan otomatis setiap **60 detik**, atau manual lewat tombol **↻ Perbarui**.
- Respons baru tidak perlu di-upload ulang ke repository.

### 2. Tampilan responsive
Nyaman dibuka di laptop maupun HP. Di layar kecil, tabel peserta otomatis berubah menjadi kartu.

| Tab | Isi |
|---|---|
| **Ringkasan** | Jumlah hadir unik, offline/online, satuan kerja, isian ganda, dan mitra kerja; grafik hadir per satuan kerja dan mitra per PT/instansi (Top 5 + lihat semua); komposisi kehadiran; respons per hari; donut Kantor Pusat & UPT (unit sudah/belum konfirmasi) |
| **Daftar Hadir** | Pencarian dan filter (satuan kerja, jenis kehadiran, tanggal respons). Bisa menampilkan hadir unik atau semua respons. NIP disamarkan |
| **Daftar Mitra** | Daftar mitra kerja/undangan industri dari Google Form terpisah (info tambahan), dengan pencarian dan filter instansi serta tanggal respons. Nomor WhatsApp disamarkan |
| **QR Verifikasi** | QR code menuju halaman verifikasi, bisa diunduh sebagai PNG untuk dicetak |
| **Kualitas Data** | Catatan otomatis: isian ganda, NIP tidak valid, penulisan NIP tidak standar, dan sebagainya |

### Ekspor PDF
Di **Daftar Hadir**, **Daftar Mitra**, dan **Log Regis** ada tombol **Lihat PDF**. PDF berisi seluruh data sesuai filter yang sedang aktif (bukan hanya halaman yang tampil), lengkap dengan judul, keterangan filter, jumlah data, dan waktu cetak. Di HP, PDF langsung terbuka. Di laptop, PDF langsung terunduh. NIP dan nomor WhatsApp tetap disamarkan.

### Navigasi cepat (klik / tap)
- **Kotak KPI** → membuka daftar terkait (mis. Hadir Offline → Daftar Hadir terfilter Offline; Mitra Kerja → Daftar Mitra).
- **Batang grafik satuan kerja / instansi** → Daftar Hadir / Daftar Mitra terfilter sesuai satker atau instansi tersebut.
- **Batang grafik Respons Masuk per Hari** → daftar respons pada tanggal tersebut (biru = hadir, pink = mitra).

### 3. Verifikasi kehadiran via QR code
Alur di lokasi acara:

1. Peserta men-scan QR di meja registrasi, lalu terbuka halaman verifikasi.
2. Peserta memasukkan **NIP** (pegawai) atau **nomor WhatsApp** (mitra kerja). Sistem mengenali otomatis dari formatnya: 18 digit = NIP, diawali 08 / +62 = WhatsApp. Spasi atau tanda baca diabaikan.
3. Sistem memeriksa data Google Form terbaru:

| Kondisi | Pesan |
|---|---|
| NIP tidak ditemukan | ⚠️ *Anda belum melakukan konfirmasi kehadiran pada tautan berikut: https://forms.gle/dB3de2T3CDBUH4u66* |
| NIP ditemukan, minimal **satu** isian berstatus **Offline** | ✅ *Anda terdaftar offline - silahkan masuk* |
| NIP ditemukan, semua isian berstatus **Online** | ❌ *Anda terdaftar online - ditolak masuk* |
| Nomor WhatsApp ditemukan di Form Konfirmasi Mitra | ✅ *Anda terdaftar sebagai Mitra Kerja - silahkan masuk* |
| Nomor WhatsApp tidak ditemukan | ⚠️ *Anda belum melakukan konfirmasi kehadiran pada tautan berikut: https://forms.gle/WdbdPwZ7FcfwcNbZA* |

> Jika peserta mengisi formulir lebih dari sekali, cukup satu isian berstatus Offline untuk dinyatakan boleh masuk.

### 4. Pencatatan hasil verifikasi ke Google Sheet (opsional)
Jika `LOG_API_URL` diisi (URL Web App Google Apps Script dari file `apps-script-verifikasi.gs`). **Menulis** log lewat Apps Script; **membaca** log (Log Regis & Sudah Registrasi) langsung dari Google Sheet `LOG_SHEET_ID` yang dibagikan sebagai Viewer, karena lebih cepat dan tahan beban saat banyak yang membuka dashboard:
- Setiap verifikasi dicatat ke tab **Log Verifikasi**: waktu, NIP, nama, satuan kerja, hasil, verifikasi ke-berapa, dan perangkat.
- Pengecekan NIP dilakukan oleh script di server Google, sehingga hasil tercatat tidak bisa dimanipulasi dari HP.
- Scan ulang tetap dicatat. Peserta melihat info *"Verifikasi ke-2 · pertama disetujui pukul 08.15"*.
- Halaman **Daftar Registrasi** berisi semua orang yang sudah berhasil registrasi (Internal, Eksternal, Mitra; satu orang sekali), jadi jumlahnya sama dengan kotak **Sudah Registrasi**. Kotak itu bisa diklik untuk membuka halaman ini. Kolom: #, Nama, Satker/Instansi/Perusahaan, WhatsApp (tersamar; diambil dari kolom K "WhatsApp" di Log Verifikasi atau dari data mitra), Waktu Regis. Ada pencarian, filter kategori, paging, dan Lihat PDF.
- Halaman **Log Regis** menampilkan riwayat verifikasi (per orang atau semua percobaan), lengkap dengan tanda verifikasi berulang, filter hasil, dan pencarian. Bisa dibuka dari kotak **Log Regis** di Ringkasan.
- Dashboard menampilkan kotak **Sudah Registrasi** (X dari Y hadir offline), filter status registrasi di Daftar Hadir, dan tanda ✓ jam registrasi.
- Registrasi mitra dicatat dengan kategori **Mitra**. Di log, nomor WhatsApp disimpan **tersamar** beserta **kode hash** untuk pencocokan, sehingga nomor asli tidak terbaca dari Sheet log. Daftar Mitra menampilkan tanda ✓ registrasi dan filter status registrasi. Log Regis punya filter kategori.
- **Form Registrasi**: tombol oranye yang muncul di halaman verifikasi saat NIP/WA tidak ditemukan. Isian: Peserta (Internal / Eksternal / Mitra), NIP/NIK, Nama, Satuan Kerja (dropdown 42 unit DJID) / Unit Kerja (dropdown 11 unit Komdigi) / Instansi-Perusahaan (isian bebas), WhatsApp. Setelah **Proses Registrasi**, peserta tercatat di Log Verifikasi dengan Hasil **"Isi Form Registrasi"** (dihitung sudah registrasi) dan Kategori Internal/Eksternal/Mitra, lalu melihat pesan "silahkan masuk". Data lengkap (NIK, WhatsApp) disimpan di Google Sheet **privat** "Registrasi Langsung Digiwave 2026".
- **Buka / Tutup Registrasi** (menu garis tiga, password sama dengan Reset Log): status disimpan di tab `Pengaturan` pada Sheet log dan ditampilkan di header (*Registrasi Buka/Tutup*). Saat Tutup, scan QR menampilkan **"Registrasi belum dibuka"** dan tidak dicatat. Status default setelah script dipasang adalah **Tutup**.
- **Reset Log** (hanya di menu garis tiga): mengosongkan log setelah password benar. Password dicek oleh Apps Script dan disimpan di *Script Properties* (`RESET_PASSWORD`), tidak ditulis di HTML maupun kode. Isi log lama dipindah ke tab `Arsip …`, dan akses dikunci 10 menit setelah 5 kali password salah.
- Jika script tidak terjangkau, verifikasi tetap berjalan (di HP), dengan keterangan "hasil belum tercatat".

---

## Struktur repository

```
├── index.html                 # Dashboard lengkap (HTML + CSS + JS dalam satu file)
├── apps-script-verifikasi.gs  # Script Google untuk mencatat hasil verifikasi (dipasang di Google Sheet, bukan di GitHub Pages)
└── README.md                  # Dokumentasi ini
```

Tidak ada server, database, atau proses build. Seluruh logika berjalan di browser.

---

## Cara deploy (GitHub Pages)

1. Upload `index.html` ke repository (branch `main`).
2. Buka **Settings → Pages**.
3. Pada **Source** pilih **Deploy from a branch**. Pilih branch `main` dan folder `/ (root)`, lalu klik **Save**.
4. Tunggu 1–2 menit sampai muncul *"Your site is live at …"*.
5. Buka dashboard online, masuk ke tab **QR Verifikasi**, lalu klik **Unduh QR (PNG)** untuk dicetak.

### Memperbarui dashboard
Upload ulang `index.html` (**Add file → Upload files**), lalu **Commit changes**. Alamat dan QR code **tidak berubah**, jadi QR yang sudah dicetak tetap berlaku.

---

## Konfigurasi

Pengaturan di `index.html` (cari dengan Ctrl+F):

```js
// bagian "===== KONFIGURASI ====="
var SHEET_ID = '11uyg53RsbUQqK-bgdVyq8e8flY898r07yi82ooB-HsY'; // ID Google Sheet sumber
var GID = '285352326';                                          // ID tab/sheet
var MITRA_SHEET_ID = '1NGtIN89bHyVUo7xG1pTENzwLWsj-NaN_HI9jUziOu5M'; // ID Google Sheet Mitra Kerja
var MITRA_GID = '';                                             // kosong = sheet pertama
var REFRESH_SEC = 60;                                           // interval refresh (detik)
var LOG_SHEET_ID = '1puDx_c6esQT04rgcn8URENB4PKCy0BLlDZpzco99l00'; // Sheet log (dibaca langsung, akses Viewer)
var LOG_SHEET_NAME = 'Log Verifikasi';                          // nama tab log
var LOG_API_URL = 'https://script.google.com/macros/s/…/exec';  // Web App Apps Script untuk MENULIS hasil verifikasi

// bagian "---------- VERIFIKASI ----------"
var FORM_URL = 'https://forms.gle/dB3de2T3CDBUH4u66';           // tautan Google Form
```

### Syarat sumber data
- Kedua Google Sheet harus dibagikan dengan akses **"Siapa saja yang memiliki link – Viewer"**.
- Kolom yang dikenali (berdasarkan judul kolom):
  - Peserta: `Timestamp`, `Nama Lengkap`, `NIP`, `Satuan Kerja`, `Jabatan`, `Konfirmasi Kehadiran` (berisi `Offline` / `Online`)
  - Mitra: `Timestamp`, `Nama Lengkap`, `Jabatan`, `Instansi atau Perusahaan`, `Nomor WhatsApp`
- Jika sheet Mitra gagal dimuat, data peserta tetap tampil normal.

---

## Catatan & batasan

- **Pencatatan verifikasi bersifat opsional.** Tanpa `LOG_API_URL`, hasil verifikasi hanya tampil di HP peserta. Endpoint Web App dapat diakses siapa saja yang mengetahui URL-nya; jangan sebarkan URL tersebut di luar dashboard.
- **Privasi.** NIP dan nomor WhatsApp disamarkan di dashboard, tetapi data mentah tetap bisa dilihat oleh siapa pun yang mengetahui link Google Sheet-nya. Bagikan link Sheet secara terbatas.
- **NIP tidak valid.** Peserta dengan NIP kosong, tidak lengkap, atau bukan angka (misalnya "PJLP" atau "-") tidak akan ditemukan saat verifikasi. Perbaiki datanya langsung di Google Sheet.
- **Akses jaringan.** Dashboard memerlukan akses ke `docs.google.com`. Jika jaringan kantor memblokirnya, data tidak dapat dimuat.

---

## Teknologi

- HTML, CSS, dan JavaScript murni (tanpa framework)
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) oleh Kazuhiko Arase (lisensi MIT), sudah tertanam di `index.html`
- [jsPDF](https://github.com/parallax/jsPDF) & [jsPDF-AutoTable](https://github.com/simonbengtsson/jsPDF-AutoTable) (lisensi MIT) untuk ekspor PDF, sudah tertanam di `index.html`
- Google Sheets (export CSV / Google Visualization API) sebagai sumber data
- GitHub Pages sebagai hosting

---

© 2026 Direktorat Jenderal Infrastruktur Digital

### Registrasi dengan TTE (tanda tangan elektronik) — wajib
- Peserta memasukkan NIP / No. WhatsApp → **Verifikasi**. Bila data ditemukan, halaman menampilkan nama & satker/instansi **tanpa mencatat apa pun**.
- Peserta tanda tangan di kotak **TTE** lalu menekan **Registrasi** → baru tercatat di Log Verifikasi ("Disetujui") dan mendapat **No. Seminar Kit**.
- **Form Registrasi** (data tidak ditemukan) juga wajib TTE sebelum **Proses Registrasi**.
- TTE diperiksa di HP (bukan titik / coretan pendek) dan di server (tanpa TTE ditolak). Gambar disimpan sebagai PNG di folder Google Drive **privat** "TTE Registrasi Digiwave 2026"; Log Verifikasi kolom **L "TTE"** berisi tautan filenya.
- Scan ulang oleh orang yang sudah registrasi → langsung tampil "Sudah registrasi" + nomor seminar kit yang sama (tanpa TTE lagi, tanpa baris log baru).
- Pengiriman TTE memakai POST (`doPost`, action `register` / `walkin`). Setelah menempel script: jalankan `setup()` sekali (izin Google Drive) lalu Deploy → New version.
