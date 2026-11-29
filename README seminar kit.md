# Seminar Kit · Digiwave 2026

Aplikasi HTML untuk mencatat penerimaan **seminar kit** secara digital. Peserta mengisi data dan **tanda tangan di HP masing-masing** lewat QR code, lalu petugas mengonfirmasi penyerahan kit. Data dan tanda tangan tersimpan di Google Sheet.

| Halaman | Alamat | Untuk |
|---|---|---|
| Dashboard | `https://<username>.github.io/<repo>/seminar_kit.html` | Layar monitor / pimpinan |
| Meja Seminar Kit | `…/seminar_kit.html#kit` | Petugas (pakai PIN) |
| Isi mandiri | `…/seminar_kit.html?k=KODE#isi` | Peserta (dibuka lewat QR, tidak perlu diketik) |

## Alur di lokasi

1. **Peserta scan QR** di meja seminar kit, lalu form terbuka di HP.
2. Peserta mengisi **NIP/NIK/ID, nama, unit kerja**, lalu **tanda tangan**, dan menekan **Kirim**. Muncul **tiket dengan no. antrean**.
3. Peserta menunjukkan tiket ke petugas. Petugas membuka tab **Antrean**, mencari nama atau no. antrean, lalu menekan **Serahkan Kit**.
4. Kit diserahkan. Tiket di HP peserta berubah hijau menjadi *"Seminar kit sudah diterima"*.

Peserta tanpa HP dilayani lewat tab **Input Manual**. Petugas mengisi data, peserta tanda tangan di tablet petugas, dan kit langsung tercatat diserahkan.

## Kenapa jumlah total tetap akurat

| Pengaman | Cara kerja |
|---|---|
| **Konfirmasi petugas** | Isian dari HP berstatus *Menunggu*. **Hanya yang sudah diserahkan petugas yang dihitung** di dashboard. Isian iseng dari luar lokasi tidak menambah total. |
| **Kunci unik NIP/NIK/ID** | Satu ID hanya bisa terdaftar sekali (spasi dan tanda baca diabaikan). Jika ID sudah menerima kit, form menolak dan percobaannya dicatat di tab **Ditolak (Dobel)**. |
| **Kunci server** | Penyimpanan dan penyerahan memakai LockService, jadi tidak mungkin tercatat dua kali walaupun diklik bersamaan dari beberapa perangkat. |
| **Kode acara di QR** | Link peserta berisi `KODE_ACARA`. Jika link tersebar ke luar, ganti kodenya. QR lama otomatis tidak berlaku. |
| **PIN petugas** | Antrean, penyerahan, dan input manual hanya bisa dilakukan petugas. Dikunci 10 menit setelah 8 kali PIN salah. |

## Isi Google Sheet

**Tab `Penerima`:** Waktu Daftar · NIP/NIK/ID · Nama · Unit Kerja/Instansi · Jabatan · No. HP · **Tanda Tangan (gambar di sel)** · File TTD (Drive) · Petugas (yang menyerahkan) · Perangkat · **Status** (Menunggu/Diserahkan) · Waktu Diserahkan · Sumber (Mandiri/Petugas) · No. Antrean

**Tab `Ditolak (Dobel)`:** catatan setiap percobaan mengambil kit untuk kedua kalinya.

File PNG tanda tangan juga disimpan di folder Drive **"TTD Seminar Kit Digiwave 2026"**.

---

## Pemasangan / upgrade

### A. Apps Script (sekali, atau setiap ada versi baru)
1. Buka Google Sheet seminar kit, lalu **Ekstensi → Apps Script**. Ganti seluruh isi `Code.gs` dengan isi `apps-script-seminar-kit.gs`, lalu simpan.
2. Pilih fungsi **`setup`**, klik **Run**. Fungsi ini menambah kolom baru ke tab Penerima dan membuat **KODE_ACARA** otomatis. Kode bisa dilihat di *Execution log*.
3. **Project Settings (⚙) → Script Properties**, periksa isinya:
   - `PIN_PETUGAS`: PIN petugas
   - `KODE_ACARA`: kode yang tertanam di QR peserta (boleh diganti, misalnya `DGW26`)
   - `TARGET_KIT`: jumlah stok kit (opsional)
4. **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. URL Web App **tetap sama**, jadi `API_URL` di HTML tidak perlu diubah.
   > Jika baru pertama kali: **Deploy → New deployment → Web app**, Execute as **Me**, Who has access **Anyone**, lalu salin URL ke `API_URL` di `seminar_kit.html`.

### B. GitHub Pages
- Upload **`seminar_kit.html`** ke repository. `index.html` Dashboard Kehadiran yang sudah ada tidak terganggu.
- `README.md` ini dan file `.gs` tidak perlu di-upload (jangan sampai menimpa README repo yang lama).

### C. Sebelum hari H
1. Login di `seminar_kit.html#kit`, buka tab **QR Peserta**, lalu **Unduh PNG** dan cetak untuk ditempel di meja. Bisa juga memakai **Tampilkan Layar Penuh** di monitor.
2. Uji coba alur dari HP. Setelah selesai, jalankan **`arsipkanDataUjiCoba`** di Apps Script untuk mengosongkan data dan mereset nomor antrean.
3. Jika QR sempat dibagikan saat uji coba, **ganti `KODE_ACARA`** lalu cetak QR baru.

### Tips
- Petugas cukup memastikan **nama di tiket sesuai** dengan orang yang datang sebelum menekan *Serahkan Kit*.
- Tiket tersimpan di HP peserta. Kalau halaman tertutup, peserta cukup scan QR lagi dan tiketnya muncul kembali.
- Tanpa `API_URL`, halaman berjalan dalam **mode demo** (PIN `123456`, kode `DEMO`). Mode ini cocok untuk latihan petugas.
