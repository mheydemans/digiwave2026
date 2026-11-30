/**
 * LAST UPDATE: 01 Dec 2026 10.05 WIB
 * Perubahan terakhir: Peserta Eksternal juga mendapat Nomor Seminar Kit (urutan gabungan dengan Internal & Mitra).
 */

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
 *  - action=walkin  : Form Registrasi di lokasi (Internal / Eksternal / Mitra). Hasil di log: "Isi Form Registrasi". Data lengkap disimpan
 *                     di Sheet PRIVAT "Registrasi Langsung Digiwave 2026" (dibuat otomatis, ID di Script
 *                     Properties REG_DATA_ID), lalu dicatat "Disetujui" di log.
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
  Logger.log('Sheet privat Registrasi Langsung: ' + regData_().getParent().getUrl());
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
    else if (p.action === 'walkin') out = walkin_(p);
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
// Kategori log: Internal (termasuk data lama "Hadir"/kosong), Eksternal (termasuk data lama "Komdigi"), Mitra
function katN_(v) { v = String(v || ''); return v === 'Mitra' ? 'Mitra' : ((v === 'Eksternal' || v === 'Komdigi') ? 'Eksternal' : 'Internal'); }
// Hasil yang dihitung sebagai sudah registrasi
// Nomor seminar kit: 3 digit (001–999), lalu 1000, 1001, … — untuk Internal, Eksternal & Mitra (urutan gabungan)
function kitFmt_(n) { return String(n).length < 3 ? ('00' + n).slice(-3) : String(n); }
function kitFor_(all, prev, kat) {
  if (kat !== 'Internal' && kat !== 'Eksternal' && kat !== 'Mitra') return '';
  const own = prev.map(function (r) { return String(r[9] || '').trim(); }).filter(String)[0];
  if (own) return own;                                       // orang yang sama → nomor yang sama
  let max = 0;
  all.forEach(function (r) { const n = parseInt(String(r[9] || '').replace(/\D/g, ''), 10); if (n > max) max = n; });
  return kitFmt_(max + 1);
}
function isOk_(h) { return h === 'Disetujui' || h === 'Isi Form Registrasi'; }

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
    sh.appendRow(['Waktu', 'NIP', 'Nama', 'Satuan Kerja', 'Hasil', 'Verifikasi ke-', 'Perangkat', 'Kategori', 'Kode', 'NoSeminarKit', 'WhatsApp']);
    sh.setFrozenRows(1);
    sh.getRange('1:1').setFontWeight('bold');
    sh.getRange('A:A').setNumberFormat('dd/mm/yyyy HH:mm:ss');
    sh.getRange('B:B').setNumberFormat('@');
  }
  // tambahkan kolom Kategori & Kode pada sheet lama
  const h = sh.getRange(1, 8, 1, 4).getValues()[0];
  if (h[0] !== 'Kategori' || h[1] !== 'Kode' || h[2] !== 'NoSeminarKit' || h[3] !== 'WhatsApp') {
    sh.getRange(1, 8, 1, 4).setValues([['Kategori', 'Kode', 'NoSeminarKit', 'WhatsApp']]);
    sh.getRange('J:K').setNumberFormat('@');
  }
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
    let status = 'notfound', who = null, id, kode = '', kat, waM = '';
    if (mitra) {
      // ---- MITRA: cocokkan nomor WhatsApp ----
      kat = 'Mitra';
      const wa = normWa_(raw);
      kode = waCode_(wa);
      id = maskWa_(wa);
      waM = maskWa_(wa);
      const m = mitraRows_().filter(function (r) { return r.wa === wa; });
      if (m.length) { status = 'ok'; who = { nama: m[m.length - 1].nama, sat: m[m.length - 1].ins }; }
      else {
        const w = regFind_(function (r) { return r.wa === wa; });   // terdaftar lewat Form Registrasi
        if (w) {
          status = 'ok'; who = { nama: w.nama, sat: w.sat };
          if (katN_(w.kat) === 'Eksternal') { kat = 'Eksternal'; kode = idCode_(w.id); id = maskId_(w.id); }
          else if (katN_(w.kat) === 'Internal') { kat = 'Internal'; kode = ''; id = w.id; }
        }
      }
    } else {
      // ---- PEGAWAI: cocokkan NIP ----
      kat = 'Internal';
      id = nip;
      const rows = pesertaRows_().filter(function (r) { return r.nip === nip; });
      who = rows[0] || null;
      if (rows.length) {
        const off = rows.find(function (r) { return /off/i.test(r.hadir); });
        if (off) { status = 'ok'; who = off; } else { status = 'online'; }
      } else {
        const w = regFind_(function (r) { return r.id && r.id === nip; });   // terdaftar lewat Form Registrasi
        if (w) {
          status = 'ok'; who = { nama: w.nama, sat: w.sat }; kat = katN_(w.kat); waM = w.wa ? maskWa_(w.wa) : '';
          if (kat === 'Eksternal') { kode = idCode_(nip); id = maskId_(nip); }
          else if (kat === 'Mitra') { kode = waCode_(w.wa); id = maskWa_(w.wa); }
        }
      }
    }

    // verifikasi sebelumnya untuk orang yang sama
    const sh = logSheet_();
    const last = sh.getLastRow();
    const all = last > 1 ? sh.getRange(2, 1, last - 1, 11).getValues() : [];
    const prev = all.filter(function (r) {
      return kode ? (katN_(r[7]) === kat && r[8] === kode) : (katN_(r[7]) === 'Internal' && norm_(r[1]) === norm_(id));
    });
    const ke = prev.length + 1;
    const firstOk = prev.find(function (r) { return isOk_(r[4]); });

    const label = { ok: 'Disetujui', online: 'Ditolak - terdaftar online', notfound: 'Ditolak - belum konfirmasi' }[status];
    const kit = status === 'ok' ? kitFor_(all, prev, kat) : '';
    sh.appendRow([new Date(), "'" + id, who ? who.nama : '', who ? who.sat : '', label, ke, String(p.ua || '').slice(0, 150), kat, kode, kit ? "'" + kit : '', status === 'ok' && waM ? "'" + waM : '']);

    return {
      ok: true, status: status, kategori: kat, ke: ke, kit: kit,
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
      if (!isOk_(r[4])) return;
      const kn = katN_(r[7]);
      const k = kn === 'Mitra' ? 'm:' + r[8] : (kn === 'Eksternal' ? 'k:' + r[8] : norm_(r[1]));
      if (k && !map[k]) map[k] = (r[0] instanceof Date) ? r[0].getTime() : null;
    });
  }
  const out = [], outM = [];
  const outK = [];
  Object.keys(map).forEach(function (k) {
    if (k.indexOf('m:') === 0) outM.push({ kode: k.slice(2), t: map[k] });
    else if (k.indexOf('k:') === 0) outK.push({ kode: k.slice(2), t: map[k] });
    else out.push({ nip: k, t: map[k] });
  });
  return { ok: true, checkin: out, checkinMitra: outM, checkinEksternal: outK };
}

function log_() {
  const sh = logSheet_();
  const last = sh.getLastRow();
  const rows = [];
  if (last > 1) {
    sh.getRange(2, 1, last - 1, 11).getValues().forEach(function (r) {
      if (!r[0] && !r[1]) return;
      const k8 = katN_(r[7]);
      rows.push({
        t: (r[0] instanceof Date) ? r[0].getTime() : null,
        kat: k8, kode: String(r[8] || ''), id: String(r[1] || ''),
        nip: k8 === 'Internal' ? norm_(r[1]) : '',
        nama: String(r[2] || ''),
        sat: String(r[3] || ''),
        hasil: String(r[4] || ''),
        ke: Number(r[5]) || 1,
        kit: String(r[9] || ''),
        wa: String(r[10] || '')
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
    sh.getRange(2, 1, last - 1, Math.max(11, sh.getLastColumn())).clearContent(); // kosongkan log (judul tetap)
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

// ---------- FORM REGISTRASI DI LOKASI ----------
const REG_TAG = '[Form registrasi] ';

function maskId_(d) { return d.length >= 10 ? d.slice(0, 4) + new Array(d.length - 7).join('•') + d.slice(-4) : d; }
function idCode_(d) { return hash_('id:' + d).slice(0, 16); }

// Sheet PRIVAT berisi data lengkap Form Registrasi (NIP/NIK & WhatsApp tidak masuk ke log publik)
function regData_() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('REG_DATA_ID'), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('Registrasi Langsung Digiwave 2026');
    props.setProperty('REG_DATA_ID', ss.getId());
    const s = ss.getSheets()[0];
    s.setName('Registrasi');
    s.appendRow(['Waktu', 'Peserta', 'Kategori', 'NIP/NIK', 'Nama', 'Satuan Kerja/Instansi/Perusahaan', 'WhatsApp']);
    s.setFrozenRows(1); s.getRange('1:1').setFontWeight('bold');
    s.getRange('A:A').setNumberFormat('dd/mm/yyyy HH:mm:ss'); s.getRange('D:D').setNumberFormat('@'); s.getRange('G:G').setNumberFormat('@');
  }
  return ss.getSheets()[0];
}

function regRows_() {
  const sh = regData_(), last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 7).getValues().map(function (r) {
    return { kat: String(r[2]), id: norm_(r[3]), nama: String(r[4]), sat: String(r[5]), wa: normWa_(r[6]) };
  });
}
function regFind_(fn) { const rows = regRows_().filter(fn); return rows.length ? rows[rows.length - 1] : null; }

function sheetOf_(id, gid) {
  const ss = SpreadsheetApp.openById(id);
  return (gid && ss.getSheets().find(function (s) { return s.getSheetId() === gid; })) || ss.getSheets()[0];
}
function appendByHeader_(sh, map) {
  const h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x).toLowerCase(); });
  sh.appendRow(h.map(function (col) { for (const k in map) { if (new RegExp(k).test(col)) return map[k]; } return ''; }));
  const iT = h.findIndex(function (c) { return /timestamp|waktu|cap waktu/.test(c); });
  if (iT >= 0) sh.getRange(sh.getLastRow(), iT + 1).setNumberFormat('dd/MM/yyyy HH:mm:ss');
}

function walkin_(p) {
  if (!regOpen_()) return { ok: true, status: 'closed' };
  const peserta = String(p.peserta || '');
  const kat = (peserta === 'Internal' || peserta === 'Eksternal' || peserta === 'Mitra') ? peserta : '';
  const idn = norm_(p.id), nama = String(p.nama || '').trim().slice(0, 120), sat = String(p.sat || '').trim().slice(0, 200);
  const wa = normWa_(p.wa);
  if (!kat) return { ok: false, error: 'Pilih jenis peserta.' };
  // Mitra tidak memakai NIP/NIK (identitas = nomor WhatsApp)
  if (kat !== 'Mitra' && (kat === 'Internal' ? idn.length !== 18 : (idn.length !== 16 && idn.length !== 18)))
    return { ok: false, error: kat === 'Internal' ? 'NIP harus 18 digit.' : 'NIP/NIK harus 16 atau 18 digit.' };
  if (!nama || !sat) return { ok: false, error: 'Data belum lengkap.' };
  if (!/^08\d{8,11}$/.test(wa)) return { ok: false, error: 'Nomor WhatsApp tidak valid.' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    // 1) simpan data lengkap ke sheet privat (sekali per orang)
    const already = kat === 'Mitra'
      ? regFind_(function (r) { return katN_(r.kat) === 'Mitra' && r.wa === wa; })
      : regFind_(function (r) { return r.id === idn; });
    if (!already) {
      regData_().appendRow([new Date(), peserta, kat, kat === 'Mitra' ? '' : "'" + idn, nama, sat, "'" + wa]);
      // Internal → masuk data konfirmasi pegawai (Offline); Mitra → masuk data konfirmasi mitra
      try {
        if (kat === 'Internal' && !pesertaRows_().some(function (r) { return r.nip === idn; }))
          appendByHeader_(sheetOf_(PESERTA_ID, PESERTA_GID), { 'timestamp|waktu': new Date(), 'nama': nama, 'nip': "'" + idn, 'satuan|satker|unit': sat, 'kehadiran|konfirmasi': 'Offline' });
        if (kat === 'Mitra' && !mitraRows_().some(function (r) { return r.wa === wa; }))
          appendByHeader_(sheetOf_(MITRA_ID), { 'timestamp|waktu': new Date(), 'nama': nama, 'instansi|perusahaan|lembaga': sat, 'whatsapp|telepon|ponsel|hp': "'" + wa });
      } catch (e) { /* tanpa akses edit ke sheet konfirmasi: data tetap aman di sheet privat & log */ }
    }
    // 2) catat ke log sebagai registrasi disetujui
    let id, kode = '';
    if (kat === 'Internal') id = idn;
    else if (kat === 'Eksternal') { id = maskId_(idn); kode = idCode_(idn); }
    else { id = maskWa_(wa); kode = waCode_(wa); }
    const sh = logSheet_(), last = sh.getLastRow();
    const all = last > 1 ? sh.getRange(2, 1, last - 1, 11).getValues() : [];
    const prev = all.filter(function (r) {
      return kode ? (katN_(r[7]) === kat && r[8] === kode) : (katN_(r[7]) === 'Internal' && norm_(r[1]) === idn);
    });
    const ke = prev.length + 1;
    const kit = kitFor_(all, prev, kat);
    sh.appendRow([new Date(), "'" + id, nama, sat, 'Isi Form Registrasi', ke, REG_TAG + String(p.ua || '').slice(0, 120), kat, kode, kit ? "'" + kit : '', "'" + maskWa_(wa)]);
    return { ok: true, status: 'ok', kategori: kat, nama: nama, satker: sat, ke: ke, kit: kit };
  } finally {
    lock.releaseLock();
  }
}
