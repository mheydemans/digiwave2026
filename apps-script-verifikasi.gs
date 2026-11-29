/**
 * API Verifikasi Kehadiran – Acara Puncak Digiwave 2026
 * ------------------------------------------------------
 * Dipasang di Google Spreadsheet "Log Verifikasi Digiwave 2026"
 * (Extensions / Ekstensi → Apps Script), lalu di-deploy sebagai Web App.
 *
 * Fungsi:
 *  - action=verify  : cek NIP ke sheet Konfirmasi Kehadiran, catat hasilnya ke tab "Log Verifikasi",
 *                     kembalikan hasil ke halaman verifikasi.
 *  - action=summary : kirim daftar NIP yang sudah registrasi (Disetujui) untuk ditampilkan di dashboard.
 *  - action=log     : kirim isi log verifikasi untuk halaman "Log Regis" di dashboard.
 *  - action=auth    : cek password reset (dikirim sebagai hash SHA-256, bukan teks asli).
 *  - action=reset   : pindahkan isi log ke tab arsip lalu kosongkan log (butuh password).
 *
 * PASSWORD RESET disimpan di Project Settings → Script Properties dengan nama RESET_PASSWORD
 * (tidak ditulis di kode ini).
 */

// ===== KONFIGURASI =====
const PESERTA_ID  = '11uyg53RsbUQqK-bgdVyq8e8flY898r07yi82ooB-HsY'; // Sheet hasil Form Konfirmasi Kehadiran
const PESERTA_GID = 285352326;                                       // Tab "Form responses 1"
const LOG_SHEET   = 'Log Verifikasi';                                 // Nama tab log (dibuat otomatis)
const TZ          = 'Asia/Jakarta';
// =======================

/**
 * Jalankan SEKALI dari editor (pilih "setup" di dropdown → Run) untuk:
 *  - memunculkan permintaan izin Google,
 *  - membuat tab "Log Verifikasi",
 *  - memastikan sheet Konfirmasi Kehadiran bisa dibaca.
 */
function setup() {
  logSheet_();
  const n = pesertaRows_().length;
  Logger.log('Setup OK. Tab "' + LOG_SHEET + '" siap. Data konfirmasi terbaca: ' + n + ' baris.');
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  let out;
  try {
    if (p.action === 'verify') out = verify_(p);
    else if (p.action === 'summary') out = summary_();
    else if (p.action === 'log') out = log_();
    else if (p.action === 'auth') out = checkPwd_(p.h);
    else if (p.action === 'reset') out = reset_(p);
    else out = { ok: true, msg: 'API verifikasi Digiwave 2026 aktif' };
  } catch (err) {
    out = { ok: false, error: String(err) };
  }
  const json = JSON.stringify(out);
  if (p.callback && /^[\w$.]+$/.test(p.callback)) {
    return ContentService.createTextOutput(p.callback + '(' + json + ')')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function norm_(s) { return String(s || '').replace(/\D/g, ''); }

function pesertaRows_() {
  const ss = SpreadsheetApp.openById(PESERTA_ID);
  const sh = ss.getSheets().find(function (s) { return s.getSheetId() === PESERTA_GID; }) || ss.getSheets()[0];
  const v = sh.getDataRange().getDisplayValues();
  const h = v[0].map(function (x) { return String(x).toLowerCase(); });
  function ci(re, fb) { const i = h.findIndex(function (x) { return re.test(x); }); return i < 0 ? fb : i; }
  const C = { nama: ci(/nama/, 1), nip: ci(/nip/, 2), sat: ci(/satuan|satker|unit/, 3), hadir: ci(/kehadiran|konfirmasi/, 5) };
  return v.slice(1).map(function (r) {
    return { nama: String(r[C.nama]).trim(), nip: norm_(r[C.nip]), sat: String(r[C.sat]).trim(), hadir: String(r[C.hadir]) };
  });
}

function logSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(LOG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(LOG_SHEET);
    sh.appendRow(['Waktu', 'NIP', 'Nama', 'Satuan Kerja', 'Hasil', 'Verifikasi ke-', 'Perangkat']);
    sh.setFrozenRows(1);
    sh.getRange('1:1').setFontWeight('bold');
    sh.getRange('A:A').setNumberFormat('dd/mm/yyyy HH:mm:ss');
    sh.getRange('B:B').setNumberFormat('@');
  }
  return sh;
}

function verify_(p) {
  const nip = norm_(p.nip);
  if (nip.length < 5) return { ok: false, error: 'NIP tidak valid' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    // 1) Cari NIP di data konfirmasi
    const rows = pesertaRows_().filter(function (r) { return r.nip === nip; });
    let status = 'notfound', who = rows[0] || null;
    if (rows.length) {
      const off = rows.find(function (r) { return /off/i.test(r.hadir); });
      if (off) { status = 'ok'; who = off; } else { status = 'online'; }
    }

    // 2) Hitung verifikasi sebelumnya untuk NIP ini
    const sh = logSheet_();
    const last = sh.getLastRow();
    let prev = [];
    if (last > 1) {
      prev = sh.getRange(2, 1, last - 1, 5).getValues().filter(function (r) { return norm_(r[1]) === nip; });
    }
    const ke = prev.length + 1;
    const firstOk = prev.find(function (r) { return r[4] === 'Disetujui'; });

    // 3) Catat ke log
    const label = { ok: 'Disetujui', online: 'Ditolak - terdaftar online', notfound: 'Ditolak - belum konfirmasi' }[status];
    sh.appendRow([new Date(), "'" + nip, who ? who.nama : '', who ? who.sat : '', label, ke, String(p.ua || '').slice(0, 150)]);

    return {
      ok: true, status: status, ke: ke,
      nama: who ? who.nama : '', satker: who ? who.sat : '',
      firstOk: (firstOk && firstOk[0] instanceof Date) ? Utilities.formatDate(firstOk[0], TZ, 'HH:mm') : null
    };
  } finally {
    lock.releaseLock();
  }
}

function summary_() {
  const sh = logSheet_();
  const last = sh.getLastRow();
  const map = {};
  if (last > 1) {
    sh.getRange(2, 1, last - 1, 5).getValues().forEach(function (r) {
      if (r[4] !== 'Disetujui') return;
      const n = norm_(r[1]);
      if (n && !map[n]) map[n] = (r[0] instanceof Date) ? r[0].getTime() : null;
    });
  }
  return { ok: true, checkin: Object.keys(map).map(function (n) { return { nip: n, t: map[n] }; }) };
}

function log_() {
  const sh = logSheet_();
  const last = sh.getLastRow();
  const rows = [];
  if (last > 1) {
    sh.getRange(2, 1, last - 1, 6).getValues().forEach(function (r) {
      if (!r[0] && !r[1]) return;
      rows.push({
        t: (r[0] instanceof Date) ? r[0].getTime() : null,
        nip: norm_(r[1]),
        nama: String(r[2] || ''),
        sat: String(r[3] || ''),
        hasil: String(r[4] || ''),
        ke: Number(r[5]) || 1
      });
    });
  }
  return { ok: true, rows: rows };
}

// ---------- RESET LOG (dilindungi password) ----------
function hash_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function checkPwd_(h) {
  const pwd = PropertiesService.getScriptProperties().getProperty('RESET_PASSWORD');
  if (!pwd) return { ok: false, error: 'Password reset belum diatur (Script Properties: RESET_PASSWORD).' };
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('reset_fail') || 0);
  if (fails >= 5) return { ok: false, error: 'Terlalu banyak percobaan salah. Coba lagi 10 menit lagi.' };
  if (String(h || '').toLowerCase() !== hash_(pwd)) {
    cache.put('reset_fail', String(fails + 1), 600);
    Utilities.sleep(800);
    return { ok: false, error: 'Password salah.' };
  }
  cache.remove('reset_fail');
  return { ok: true };
}

function reset_(p) {
  const c = checkPwd_(p.h);
  if (!c.ok) return c;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = logSheet_();
    const last = sh.getLastRow();
    if (last < 2) return { ok: true, archived: 0 };
    const name = 'Arsip ' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH.mm.ss');
    sh.copyTo(ss).setName(name);                                   // cadangan lengkap
    sh.getRange(2, 1, last - 1, sh.getLastColumn()).clearContent(); // kosongkan log (judul tetap)
    return { ok: true, archived: last - 1, sheet: name };
  } finally {
    lock.releaseLock();
  }
}
