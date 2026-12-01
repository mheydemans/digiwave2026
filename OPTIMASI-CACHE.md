# Optimasi Kecepatan — Verifikasi Kehadiran Digiwave 2026

**Tanggal:** 01 Des 2026 · **File:** `apps-script-verifikasi.gs` (LAST UPDATE 01 Dec 2026 11.30 WIB) dan `index.html`
**Struktur kolom spreadsheet:** tidak berubah sama sekali. Log Verifikasi tetap 11 kolom (A–K), sheet privat tetap 7 kolom, dan sheet Form Konfirmasi tidak disentuh.

---

## Ringkasan hasil

| Diukur (tes tiruan, cache sudah terisi) | Sebelum | Sesudah |
|---|---|---|
| Pembacaan isi sheet per scan QR (NIP pegawai) | 4× (pegawai, sheet privat, log 11 kolom × semua baris, sel status) | **0×** (hanya `getLastRow()`, tanpa membaca isi sel) |
| Pembacaan isi sheet per scan QR (WA mitra) | 4× | **0×** |
| Unduhan data pegawai di HP peserta (halaman QR) tiap 60 detik | 1 CSV penuh | **tidak ada** (hanya status Buka/Tutup) |
| Hasil fungsi (status, Verifikasi ke-N, No. Seminar Kit, ringkasan, log) | — | **identik** dengan versi lama |

### Temuan jujur tentang poin 1 (baca/tulis per sel)
Script verifikasi **sudah** membaca per rentang (`getValues()` / `getDisplayValues()`) dan menulis per baris (`appendRow` / `setValues`). Tidak ada `getValue()` di dalam loop. Satu-satunya `getValue()` tunggal ada di `regOpen_()` (1 sel status), dan sekarang ikut di-cache.

**Penyebab lambat yang sebenarnya adalah poin 2.** Setiap scan QR membuka dan membaca ulang **seluruh** isi 4 spreadsheet. Semakin panjang log saat acara ramai, semakin lambat.

---

## 1. Helper cache (BARU)

```js
// ===== CACHE (CacheService) =====
// ALASAN: sebelumnya SETIAP scan QR membuka & membaca penuh 4 spreadsheet.
// Hasil baca disimpan di cache server Apps Script (tidak pernah dikirim ke HTML).
// Batas CacheService 100 KB per kunci → data besar dipecah per potongan (chunk).
const CACHE_TTL = {           // detik
  peserta: 60,                // diisi Google Form (di luar script) → hanya bisa kedaluwarsa otomatis
  mitra:   60,
  reg:     600,               // sheet privat: hanya ditulis script → dihapus setiap walkin
  logidx:  600,               // indeks log: diperbarui langsung setiap baris log ditulis
  logresp: 30,                // jawaban action=log
  regopen: 30,                // status Buka/Tutup (diperbarui langsung saat setreg)
  hdr:     21600              // tanda "judul kolom log sudah benar"
};
function cGet_(key) { /* gabungkan potongan key:0..n → JSON.parse; gagal → null (baca ulang sheet) */ }
function cPut_(key, obj, ttl) { /* JSON.stringify → potong 30.000 karakter → putAll sekali */ }
function cDel_(keys) { /* hapus penanda jumlah potongan → cache dianggap kosong */ }
```

---

## 2. Data pegawai & mitra (`pesertaRows_`, `mitraRows_`)

**Sebelum:** setiap scan membuka spreadsheet dan membaca seluruh sheet.
```js
function pesertaRows_() {
  const ss = SpreadsheetApp.openById(PESERTA_ID);
  const sh = ss.getSheets().find(...);
  const v = sh.getDataRange().getDisplayValues();   // ← dibaca penuh di SETIAP scan
  ...
  return v.slice(1).map(...);
}
```

**Sesudah:** pakai cache selama 60 detik; parameter `fresh` memaksa baca ulang.
```js
function pesertaRows_(fresh) {
  const hit = fresh ? null : cGet_('peserta');     // pakai cache bila ada (TTL 60 dtk)
  if (hit) return hit;
  ... (pembacaan sama seperti sebelumnya) ...
  cPut_('peserta', rows, CACHE_TTL.peserta);
  return rows;
}
```

**Di `verify_()`, agar yang baru mengisi Google Form tidak tertolak:**
```js
let rows = pesertaRows_().filter(r => r.nip === nip);
// belum ditemukan / belum Offline di cache → baca ulang SEKALI sebelum menolak
if (!rows.some(r => /off/i.test(r.hadir))) rows = pesertaRows_(true).filter(r => r.nip === nip);
```
> **Alasan:** sheet Form Konfirmasi diisi oleh Google Form, bukan oleh script, jadi script tidak tahu kapan ada data baru. Cache ber-TTL ditambah satu kali baca ulang saat data tidak ditemukan membuat orang yang terdaftar (kasus terbanyak) dilayani dari cache. Hanya kasus "tidak ditemukan" yang membaca sheet lagi.

`mitraRows_()` memakai pola yang sama.

---

## 3. Indeks log (bagian terberat)

**Sebelum:** setiap scan membaca 11 kolom × semua baris log, lalu menulis 1 baris.
```js
const sh = logSheet_();
const last = sh.getLastRow();
const all = last > 1 ? sh.getRange(2, 1, last - 1, 11).getValues() : [];   // ← makin lama makin berat
...
sh.appendRow([new Date(), "'" + id, ...]);
```

**Sesudah:** indeks ringkas di cache diperbarui langsung setelah menulis. Sheet tidak dibaca ulang.
```js
// Indeks ringkas tiap baris: [waktu(ms), NIP/ID, Hasil, Kategori, Kode, NoSeminarKit]
function logIdx_(sh) {
  const n = Math.max(0, sh.getLastRow() - 1);      // getLastRow() murah: tidak membaca isi sel
  const hit = cGet_('logidx');
  if (hit && hit.length === n) return hit;          // jumlah baris sama → cache masih sesuai sheet
  const idx = n ? sh.getRange(2, 1, n, 10).getValues().map(...) : [];   // sekali baca seluruh rentang
  cPut_('logidx', idx, CACHE_TTL.logidx);
  return idx;
}
function logAppend_(sh, idx, row) {                 // WRITE + refresh cache
  sh.appendRow(row);
  idx.push([...]);                                  // tambahkan baris baru ke indeks di memori
  cPut_('logidx', idx, CACHE_TTL.logidx);
  cDel_(['logresp']);
}

// di verify_() dan walkin_():
const idx = logIdx_(sh);
const all = idx.map(asRow_);   // asRow_ mengembalikan bentuk kolom asli → logika lama tidak diubah
...
logAppend_(sh, idx, [new Date(), "'" + id, ...]);
```
> **Alasan:**
> - Hanya script yang menulis log (di dalam `LockService`), jadi cache bisa diperbarui langsung tanpa membaca ulang.
> - Pengaman: jika jumlah baris di sheet berbeda dari cache (mis. panitia menambah atau menghapus baris manual), indeks otomatis dibaca ulang.
> - `Reset Log` menghapus cache.

---

## 4. Sheet privat, status registrasi, judul kolom, `action=log`

| Bagian | Sebelum | Sesudah | Kapan cache di-refresh |
|---|---|---|---|
| `regRows_()` (sheet privat) | baca 7 kolom × semua baris tiap scan | cache 10 menit | `cDel_(['reg'])` setiap walkin menulis |
| `regOpen_()` | `getRange(2,1).getValue()` tiap scan | cache 30 detik | `setReg_()` langsung menyimpan status baru |
| `logSheet_()` cek judul | baca `H1:K1` tiap permintaan | cek sekali per 6 jam | — |
| `log_()` | baca seluruh log tiap permintaan | jawaban dipakai ulang ≤30 detik | dihapus setiap ada baris log baru |
| `walkin_()` tambah baris ke sheet pegawai/mitra | — | — | `cDel_(['peserta'])` / `cDel_(['mitra'])` |

---

## 5. Frontend (`index.html`)

Dashboard sudah menyimpan data di variabel global (`state.rows`, `state.mitra`, `state.log`). Pencarian, filter, paging, klik KPI, dan PDF **tidak** mengambil data ulang. Polling 60 detik tetap dipertahankan karena data berubah dari luar (Google Form dan scan di HP lain).

Yang diperbaiki adalah **halaman QR Verifikasi** (dibuka di HP setiap peserta).

**Sebelum:** setiap HP peserta mengunduh CSV seluruh data pegawai saat dibuka dan setiap 60 detik.
```js
function load(){
  ...
  return fetchData(SHEET_ID,GID).then(function(t){ build(t); ... });
}
```

**Sesudah:**
```js
// full=true: paksa ambil data pegawai walau di halaman QR (dipakai saat API gagal → cek lokal)
function load(full){
  ...
  // di HP peserta, data pegawai tidak diunduh — pengecekan dilakukan server (yang kini memakai cache)
  var pp = (isV && !full) ? Promise.resolve(null) : fetchData(SHEET_ID,GID);
  return pp.then(function(t){ if(t) build(t); else state.loadedAt=new Date(); ... });
}
// cadangan saat API tidak bisa dihubungi:
return pre.then(function(){ return load(true) }).then(...)
```
> **Alasan:** saat 100+ orang membuka QR bersamaan, setiap HP menarik seluruh data pegawai berulang-ulang padahal tidak dipakai. Sekarang hanya status Buka/Tutup yang diperbarui. Data pegawai diunduh hanya jika server gagal dihubungi.

---

## Catatan

- **Kerahasiaan:** cache berada di server Apps Script, hanya bisa dibaca script ini, dan tidak dikirim ke browser. Log publik tetap hanya berisi nomor tersamar.
- **Edit manual di Sheet log** yang mengubah isi tanpa menambah atau mengurangi baris (mis. mengganti "Hadir" menjadi "Internal") baru terbaca setelah cache kedaluwarsa (≤10 menit). Untuk kolom Kategori ini tidak berpengaruh, karena "Hadir" dan "Internal" diperlakukan sama. Agar langsung berlaku, jalankan `setup()` dari editor; fungsi ini juga membersihkan cache.
- **Seminar Kit** (`apps-script-seminar-kit.gs`) sudah memakai CacheService untuk statistik, indeks nomor kit, dan data registrasi, serta membaca per rentang. Sisa kecilnya: cek judul kolom 2 sel di setiap permintaan, dan 2 penulisan terpisah di `serah_()` (kolomnya tidak bersebelahan). Dampaknya kecil, jadi script itu tidak diubah.
