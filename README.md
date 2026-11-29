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
| **Ringkasan** | Jumlah peserta unik, offline/online, jumlah satuan kerja, isian ganda, jumlah mitra kerja, grafik per satuan kerja, komposisi kehadiran, dan respons per hari |
| **Daftar Peserta** | Pencarian dan filter (satuan kerja, jenis kehadiran). Bisa menampilkan peserta unik atau semua respons. NIP disamarkan |
| **Daftar Mitra** | Daftar mitra kerja/undangan industri dari Google Form terpisah (info tambahan), dengan pencarian dan filter instansi. Nomor WhatsApp disamarkan |
| **QR Verifikasi** | QR code menuju halaman verifikasi, bisa diunduh sebagai PNG untuk dicetak |
| **Kualitas Data** | Catatan otomatis: isian ganda, NIP tidak valid, penulisan NIP tidak standar, dan sebagainya |

### 3. Verifikasi kehadiran via QR code
Alur di lokasi acara:

1. Peserta men-scan QR di meja registrasi, lalu terbuka halaman verifikasi.
2. Peserta memasukkan **NIP**. Spasi atau tanda baca diabaikan otomatis.
3. Sistem memeriksa data Google Form terbaru:

| Kondisi | Pesan |
|---|---|
| NIP tidak ditemukan | ⚠️ *Anda belum melakukan konfirmasi kehadiran pada tautan berikut: https://forms.gle/dB3de2T3CDBUH4u66* |
| NIP ditemukan, minimal **satu** isian berstatus **Offline** | ✅ *Anda terdaftar offline - silahkan masuk* |
| NIP ditemukan, semua isian berstatus **Online** | ❌ *Anda terdaftar online - ditolak masuk* |

> Jika peserta mengisi formulir lebih dari sekali, cukup satu isian berstatus Offline untuk dinyatakan boleh masuk.

---

## Struktur repository

```
├── index.html   # Dashboard lengkap (HTML + CSS + JS dalam satu file)
└── README.md    # Dokumentasi ini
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

- **Hasil verifikasi tidak tersimpan.** Hasilnya hanya tampil di layar HP peserta dan tidak dicatat ke Google Sheet. Untuk mencatat daftar hadir aktual, perlu tambahan (misalnya Google Apps Script).
- **Privasi.** NIP dan nomor WhatsApp disamarkan di dashboard, tetapi data mentah tetap bisa dilihat oleh siapa pun yang mengetahui link Google Sheet-nya. Bagikan link Sheet secara terbatas.
- **NIP tidak valid.** Peserta dengan NIP kosong, tidak lengkap, atau bukan angka (misalnya "PJLP" atau "-") tidak akan ditemukan saat verifikasi. Perbaiki datanya langsung di Google Sheet.
- **Akses jaringan.** Dashboard memerlukan akses ke `docs.google.com`. Jika jaringan kantor memblokirnya, data tidak dapat dimuat.

---

## Teknologi

- HTML, CSS, dan JavaScript murni (tanpa framework)
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) oleh Kazuhiko Arase (lisensi MIT), sudah tertanam di `index.html`
- Google Sheets (export CSV / Google Visualization API) sebagai sumber data
- GitHub Pages sebagai hosting

---

© 2026 | Michael Heydemans | Tim DITI Direktorat Jenderal Infrastruktur Digital
