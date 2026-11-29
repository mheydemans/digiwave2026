/**
 * API Verifikasi Kehadiran – Acara Puncak Digiwave 2026
 * ------------------------------------------------------
 * Dipasang di Google Spreadsheet "Log Verifikasi Digiwave 2026"
 * (Extensions / Ekstensi → Apps Script), lalu di-deploy sebagai Web App.
 *
 * Fungsi:
 *  - action=verify  : cek NIP ke sheet Konfirmasi Kehadiran, catat hasilnya ke tab "Log Verifikasi",
 *                     kembalikan hasil ke halaman verifikasi.
 *  - action=summary : kirim daftar NIP yang sudah check-in (Disetujui) untuk ditampilkan di dashboard.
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
