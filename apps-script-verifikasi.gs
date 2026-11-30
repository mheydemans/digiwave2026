/**
 * API Verifikasi Kehadiran – Acara Puncak Digiwave 2026
 * ------------------------------------------------------
 * Dipasang di Google Spreadsheet "Log Verifikasi Digiwave 2026"
 * (Extensions / Ekstensi → Apps Script), lalu di-deploy sebagai Web App.
 *
 * Fungsi:
 *  - action=verify  : input berupa NIP (pegawai, 18 digit) ATAU nomor WhatsApp (mitra, 08/+62).
 *                     NIP dicek ke sheet Konfirmasi Kehadiran; nomor WA dicek ke sheet Mitra Kerja.
 *                     Hasil dicatat ke tab "Log Verifikasi" (nomor WA disimpan tersamar + kode hash).
 *  - action=summary : kirim daftar NIP yang sudah registrasi (Disetujui) untuk ditampilkan di dashboard.
 *  - action=log     : kirim isi log verifikasi untuk halaman "Log Regis" di dashboard.
 *  - action=auth    : cek password reset (dikirim sebagai hash SHA-256, bukan teks asli).
 *  - action=authview: cek password untuk melihat nomor WhatsApp mitra (Script Properties: LIHAT_PASSWORD).
 *  - action=reset   : pindahkan isi log ke tab arsip lalu kosongkan log (butuh password).
 *  - action=status  : status registrasi (Buka/Tutup) dari tab "Pengaturan".
 *  - action=setreg  : buka / tutup registrasi (butuh password). Saat Tutup, verifikasi ditolak & tidak dicatat.
 *
 * PASSWORD RESET disimpan di Project Settings → Script Properties dengan nama RESET_PASSWORD
 * (tidak ditulis di kode ini).
 */

// ===== KONFIGURASI =====
const PESERTA_ID  = '11uyg53RsbUQqK-bgdVyq8e8flY898r07yi82ooB-HsY'; // Sheet hasil Form Konfirmasi Kehadiran
const PESERTA_GID = 285352326;                                       // Tab "Form responses 1"
const MITRA_ID    = '1NGtIN89bHyVUo7xG1pTENzwLWsj-NaN_HI9jUziOu5M'; // Sheet hasil Form Konfirmasi Mitra (tab pertama)
const LOG_SHEET   = 'Log Verifikasi';                                 // Nama tab log (dibuat otomatis)
const SET_SHEET   = 'Pengaturan';                                    // Tab status registrasi (dibuat otomatis)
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
  setSheet_();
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
    else if (p.action === 'authview') out = checkPwd_(p.h, 'LIHAT_PASSWORD');
    else if (p.action === 'reset') out = reset_(p);
    else if (p.action === 'status') out = { ok: true, open: regOpen_() };
    else if (p.action === 'setreg') out = setReg_(p);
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

function normWa_(s) {
  let d = norm_(s);
  if (d.indexOf('62') === 0) d = '0' + d.slice(2); else if (d.charAt(0) === '8') d = '0' + d;
  return d;
}
function maskWa_(d) { return d.length >= 8 ? d.slice(0, 4) + new Array(d.length - 6).join('\u2022') + d.slice(-3) : d; }
function waCode_(d) { return hash_(d).slice(0, 16); }
function isWa_(raw) { const d = norm_(raw); return d.length !== 18 && /^(62|0)?8\d{7,11}$/.test(d); }

function mitraRows_() {
  const sh = SpreadsheetApp.openById(MITRA_ID).getSheets()[0];
  const v = sh.getDataRange().getDisplayValues();
  const h = v[0].map(function (x) { return String(x).toLowerCase(); });
  function ci(re, fb) { const i = h.findIndex(function (x) { return re.test(x); }); return i < 0 ? fb : i; }
  const C = { nama: ci(/nama/, 1), ins: ci(/instansi|perusahaan|lembaga/, 3), wa: ci(/whatsapp|\bwa\b|telepon|ponsel|hp/, 4) };
  return v.slice(1).map(function (r) {
    return { nama: String(r[C.nama]).trim(), ins: String(r[C.ins]).trim(), wa: normWa_(r[C.wa]) };
  });
}

function logSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(LOG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(LOG_SHEET);
    sh.appendRow(['Waktu', 'NIP', 'Nama', 'Satuan Kerja', 'Hasil', 'Verifikasi ke-', 'Perangkat', 'Kategori', 'Kode']);
    sh.setFrozenRows(1);
    sh.getRange('1:1').setFontWeight('bold');
    sh.getRange('A:A').setNumberFormat('dd/mm/yyyy HH:mm:ss');
    sh.getRange('B:B').setNumberFormat('@');
  }
  // tambahkan kolom Kategori & Kode pada sheet lama
  const h = sh.getRange(1, 8, 1, 2).getValues()[0];
  if (h[0] !== 'Kategori' || h[1] !== 'Kode') sh.getRange(1, 8, 1, 2).setValues([['Kategori', 'Kode']]);
  return sh;
}

function verify_(p) {
  if (!regOpen_()) return { ok: true, status: 'closed' };   // registrasi belum dibuka: tolak & tidak dicatat
  const raw = String(p.nip || '');
  const mitra = isWa_(raw);
  const nip = norm_(raw);
  if (nip.length < 5) return { ok: false, error: 'NIP / nomor tidak valid' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    let status = 'notfound', who = null, id, kode = '', kat;
    if (mitra) {
      // ---- MITRA: cocokkan nomor WhatsApp ----
      kat = 'Mitra';
      const wa = normWa_(raw);
      kode = waCode_(wa);
      id = maskWa_(wa);
      const m = mitraRows_().filter(function (r) { return r.wa === wa; });
      if (m.length) { status = 'ok'; who = { nama: m[m.length - 1].nama, sat: m[m.length - 1].ins }; }
    } else {
      // ---- PEGAWAI: cocokkan NIP ----
      kat = 'Hadir';
      id = nip;
      const rows = pesertaRows_().filter(function (r) { return r.nip === nip; });
      who = rows[0] || null;
      if (rows.length) {
        const off = rows.find(function (r) { return /off/i.test(r.hadir); });
        if (off) { status = 'ok'; who = off; } else { status = 'online'; }
      }
    }

    // verifikasi sebelumnya untuk orang yang sama
    const sh = logSheet_();
    const last = sh.getLastRow();
    let prev = [];
    if (last > 1) {
      prev = sh.getRange(2, 1, last - 1, 9).getValues().filter(function (r) {
        return mitra ? (r[7] === 'Mitra' && r[8] === kode) : (r[7] !== 'Mitra' && norm_(r[1]) === nip);
      });
    }
    const ke = prev.length + 1;
    const firstOk = prev.find(function (r) { return r[4] === 'Disetujui'; });

    const label = { ok: 'Disetujui', online: 'Ditolak - terdaftar online', notfound: 'Ditolak - belum konfirmasi' }[status];
    sh.appendRow([new Date(), "'" + id, who ? who.nama : '', who ? who.sat : '', label, ke, String(p.ua || '').slice(0, 150), kat, kode]);

    return {
      ok: true, status: status, kategori: kat, ke: ke,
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
    sh.getRange(2, 1, last - 1, 9).getValues().forEach(function (r) {
      if (r[4] !== 'Disetujui') return;
      const k = r[7] === 'Mitra' ? 'm:' + r[8] : norm_(r[1]);
      if (k && !map[k]) map[k] = (r[0] instanceof Date) ? r[0].getTime() : null;
    });
  }
  const out = [], outM = [];
  Object.keys(map).forEach(function (k) { if (k.indexOf('m:') === 0) outM.push({ kode: k.slice(2), t: map[k] }); else out.push({ nip: k, t: map[k] }); });
  return { ok: true, checkin: out, checkinMitra: outM };
}

function log_() {
  const sh = logSheet_();
  const last = sh.getLastRow();
  const rows = [];
  if (last > 1) {
    sh.getRange(2, 1, last - 1, 9).getValues().forEach(function (r) {
      if (!r[0] && !r[1]) return;
      const isM = r[7] === 'Mitra';
      rows.push({
        t: (r[0] instanceof Date) ? r[0].getTime() : null,
        kat: isM ? 'Mitra' : 'Hadir', kode: String(r[8] || ''), id: String(r[1] || ''),
        nip: isM ? '' : norm_(r[1]),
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

function checkPwd_(h, prop) {
  prop = prop || 'RESET_PASSWORD';
  const pwd = PropertiesService.getScriptProperties().getProperty(prop);
  if (!pwd) return { ok: false, error: 'Password belum diatur (Script Properties: ' + prop + ').' };
  const cache = CacheService.getScriptCache();
  const key = 'fail_' + prop;
  const fails = Number(cache.get(key) || 0);
  if (fails >= 5) return { ok: false, error: 'Terlalu banyak percobaan salah. Coba lagi 10 menit lagi.' };
  if (String(h || '').toLowerCase() !== hash_(pwd)) {
    cache.put(key, String(fails + 1), 600);
    Utilities.sleep(800);
    return { ok: false, error: 'Password salah.' };
  }
  cache.remove(key);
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
    sh.getRange(2, 1, last - 1, Math.max(9, sh.getLastColumn())).clearContent(); // kosongkan log (judul tetap)
    return { ok: true, archived: last - 1, sheet: name };
  } finally {
    lock.releaseLock();
  }
}

// ---------- BUKA / TUTUP REGISTRASI ----------
function setSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SET_SHEET);
  if (!sh) {
    sh = ss.insertSheet(SET_SHEET);
    sh.getRange(1, 1, 2, 2).setValues([['Registrasi', 'Diubah'], ['Tutup', new Date()]]);
    sh.getRange('1:1').setFontWeight('bold');
  }
  return sh;
}

function regOpen_() {
  return String(setSheet_().getRange(2, 1).getValue()).trim().toLowerCase() === 'buka';
}

function setReg_(p) {
  const c = checkPwd_(p.h);
  if (!c.ok) return c;
  const open = String(p.open) === '1';
  setSheet_().getRange(2, 1, 1, 2).setValues([[open ? 'Buka' : 'Tutup', new Date()]]);
  return { ok: true, open: open };
}
