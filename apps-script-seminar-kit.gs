/**
 * API Seminar Kit – Digiwave 2026  (v2: peserta isi mandiri + konfirmasi petugas)
 * ------------------------------------------------------------------------------
 * Dipasang di Google Spreadsheet "Seminar Kit Digiwave 2026"
 * (Extensions / Ekstensi → Apps Script), lalu di-deploy sebagai Web App.
 *
 * ALUR (Cara C):
 *  1. Peserta scan QR di meja → isi data + tanda tangan di HP sendiri → status "Menunggu".
 *  2. Peserta menunjukkan tiket (no. antrean) ke petugas.
 *  3. Petugas menekan "Serahkan Kit" → status "Diserahkan". Hanya yang "Diserahkan" dihitung.
 *  Input manual oleh petugas (peserta tanpa HP) tetap tersedia → langsung "Diserahkan".
 *
 * Endpoint:
 *  GET  ?action=stats                       : ringkasan dashboard (publik)
 *  POST peserta (tanpa kode/PIN):
 *       self_check {id} · self_submit {data,ttd} · self_status {id}
 *  POST petugas (butuh PIN):
 *       login · check {id} · submit {data,ttd} · serah {id} · queue · pdf (semua data + No. HP + TTD)
 *
 * Script Properties (Project Settings → Script Properties):
 *  PIN_PETUGAS   : PIN petugas (WAJIB)
 *  TARGET_KIT_INTERNAL : stok kit Internal (UPT & Kantor Pusat) – opsional
 *  TARGET_KIT_MITRA    : stok kit Mitra – opsional
 *  TTD_FOLDER_ID, ANTRE_SEQ : diisi otomatis
 */

// ===== KONFIGURASI =====
const SHEET_PENERIMA = 'Penerima';
const SHEET_DITOLAK  = 'Ditolak (Dobel)';
const TZ             = 'Asia/Jakarta';
const FOLDER_NAME    = 'TTD Seminar Kit Digiwave 2026';
// Data registrasi (sama dengan Dashboard Kehadiran) – hanya untuk mengisi form otomatis
const REG_INTERNAL_ID  = '11uyg53RsbUQqK-bgdVyq8e8flY898r07yi82ooB-HsY'; // Form Konfirmasi Kehadiran
const REG_INTERNAL_GID = 285352326;
const REG_MITRA_ID     = '1NGtIN89bHyVUo7xG1pTENzwLWsj-NaN_HI9jUziOu5M'; // Form Mitra Kerja (tab pertama)
// =======================

const HEAD = ['Waktu Daftar', 'NIP / No. WA (kunci)', 'Nama', 'Unit Kerja / Instansi', 'Jabatan', 'No. HP / WA',
              'Tanda Tangan', 'File TTD (Drive)', 'Petugas', 'Perangkat',
              'Status', 'Waktu Diserahkan', 'Sumber', 'No. Antrean', 'Kategori', 'ID/KTP (Mitra)', 'Registrasi'];
const C = { waktu: 1, id: 2, nama: 3, unit: 4, jab: 5, hp: 6, ttd: 7, file: 8, petugas: 9, ua: 10,
            status: 11, serah: 12, sumber: 13, antre: 14, kat: 15, ktp: 16, reg: 17 };
const INTERNAL = 'Internal', MITRA = 'Mitra';
function katOf_(v) { return /mitra/i.test(String(v || '')) ? MITRA : INTERNAL; }   // kosong (data lama) = Internal
const MENUNGGU = 'Menunggu', DISERAHKAN = 'Diserahkan';

/** Jalankan SEKALI dari editor (pilih "setup" → Run). Aman dijalankan ulang (juga untuk upgrade dari v1). */
function setup() {
  sheetPenerima_(); sheetDitolak_(); folder_();
  const P = PropertiesService.getScriptProperties();
  if (!P.getProperty('PIN_PETUGAS')) P.setProperty('PIN_PETUGAS', '123456');
  if (!P.getProperty('TARGET_KIT_INTERNAL') && P.getProperty('TARGET_KIT')) P.setProperty('TARGET_KIT_INTERNAL', P.getProperty('TARGET_KIT'));
  if (!P.getProperty('TARGET_KIT_MITRA')) P.setProperty('TARGET_KIT_MITRA', '0');
  Logger.log('Setup OK.\nPIN_PETUGAS = ' + P.getProperty('PIN_PETUGAS') +
             '\nGanti PIN di Project Settings → Script Properties sebelum acara.');
}

/** Opsional: pindahkan data uji coba ke tab arsip sebelum hari H. */
function arsipkanDataUjiCoba() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const stamp = Utilities.formatDate(new Date(), TZ, 'yyyyMMdd-HHmm');
  [SHEET_PENERIMA, SHEET_DITOLAK].forEach(function (n) {
    const sh = ss.getSheetByName(n); if (sh) sh.setName('Arsip ' + n + ' ' + stamp);
  });
  sheetPenerima_(); sheetDitolak_();
  PropertiesService.getScriptProperties().setProperty('ANTRE_SEQ', '0');
  CacheService.getScriptCache().remove('stats');
  Logger.log('Data lama diarsipkan, nomor antrean direset.');
}

// ---------- HTTP ----------
function doGet(e) {
  const p = (e && e.parameter) || {};
  let out;
  try { out = p.action === 'stats' ? stats_() : { ok: true, msg: 'API Seminar Kit Digiwave 2026 aktif (v2)' }; }
  catch (err) { out = { ok: false, error: String(err) }; }
  return json_(out);
}

function doPost(e) {
  let out;
  try {
    const b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const a = String(b.action || '');
    if (a.indexOf('self_') === 0) {
      if (a === 'self_check') out = selfCheck_(b.id, b.kategori);
      else if (a === 'self_submit') out = save_(b, 'Mandiri');
      else if (a === 'self_status') out = selfStatus_(b.id, b.kategori);
      else out = { ok: false, error: 'Aksi tidak dikenal' };
    } else {
      const auth = checkPin_(b.pin);
      if (!auth.ok) out = auth;
      else if (a === 'login') out = { ok: true, units: units_(), target: targets_() };
      else if (a === 'check') out = check_(b.id, b.kategori);
      else if (a === 'submit') out = save_(b, 'Petugas');
      else if (a === 'serah') out = serah_(b);
      else if (a === 'queue') out = queue_();
      else if (a === 'pdf') out = pdf_();
      else out = { ok: false, error: 'Aksi tidak dikenal' };
    }
  } catch (err) { out = { ok: false, error: String(err) }; }
  return json_(out);
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ---------- Utilitas ----------
function normId_(s) { return String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, ''); }
function normHp_(s) {
  let d = String(s || '').replace(/\D/g, '');
  if (d.indexOf('62') === 0) d = '0' + d.slice(2); else if (d.charAt(0) === '8') d = '0' + d;
  return d;
}
/** Kunci unik: Internal = NIP/NIK/ID, Mitra = nomor WhatsApp (dinormalisasi ke 08…). */
function keyOf_(raw, kat) { return katOf_(kat) === MITRA ? normHp_(raw) : normId_(raw); }
function keyOk_(k, kat) { return katOf_(kat) === MITRA ? /^08\d{7,12}$/.test(k) : k.length >= 4; }
function keyErr_(kat) { return katOf_(kat) === MITRA ? 'Nomor WhatsApp tidak valid' : 'NIP/NIK/ID terlalu pendek'; }
function mask_(id) { return id.length > 6 ? id.slice(0, 4) + '••••' + id.slice(-3) : id; }
function maskNama_(n) { return String(n || '').split(/\s+/).map(function (w, i) { return i === 0 ? w : (w.charAt(0) + '.'); }).join(' '); }
function fmt_(d, f) { return (d instanceof Date) ? Utilities.formatDate(d, TZ, f || 'HH:mm') : ''; }
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function targets_() { return { Internal: Number(prop_('TARGET_KIT_INTERNAL')) || 0, Mitra: Number(prop_('TARGET_KIT_MITRA')) || 0 }; }
function statusOf_(v) { return String(v || '').trim() === MENUNGGU ? MENUNGGU : DISERAHKAN; } // kosong (data v1) = Diserahkan

function checkPin_(pin) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('pinfail') || 0);
  if (fails >= 8) return { ok: false, auth: false, error: 'Terlalu banyak PIN salah. Coba lagi 10 menit lagi.' };
  const real = prop_('PIN_PETUGAS');
  if (!real) return { ok: false, auth: false, error: 'PIN_PETUGAS belum diatur di Script Properties.' };
  if (String(pin || '') !== real) { cache.put('pinfail', String(fails + 1), 600); return { ok: false, auth: false, error: 'PIN petugas salah.' }; }
  return { ok: true };
}

function sheetPenerima_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_PENERIMA);
  if (!sh) { sh = ss.insertSheet(SHEET_PENERIMA, 0); sh.appendRow(HEAD); }
  if (sh.getRange(1, C.reg).getValue() !== HEAD[C.reg - 1]) {   // buat / upgrade header ke versi terbaru
    sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEAD.length).setFontWeight('bold').setBackground('#0b3d91').setFontColor('#ffffff');
    sh.getRange('A:A').setNumberFormat('dd/mm/yyyy HH:mm:ss');
    sh.getRange('L:L').setNumberFormat('dd/mm/yyyy HH:mm:ss');
    sh.getRange('B:B').setNumberFormat('@');
    sh.getRange('F:F').setNumberFormat('@');
    sh.getRange('P:P').setNumberFormat('@');
    sh.setColumnWidth(C.ttd, 200);
    sh.setColumnWidths(C.nama, 2, 220);
  }
  return sh;
}
function sheetDitolak_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_DITOLAK);
  if (!sh) {
    sh = ss.insertSheet(SHEET_DITOLAK);
    sh.appendRow(['Waktu Percobaan', 'NIP/NIK/ID', 'Nama yang diisi', 'Sudah menerima pada', 'Diterima oleh petugas', 'Petugas / Sumber (percobaan)', 'Kategori']);
    sh.setFrozenRows(1); sh.getRange('1:1').setFontWeight('bold');
    sh.getRange('A:A').setNumberFormat('dd/mm/yyyy HH:mm:ss'); sh.getRange('B:B').setNumberFormat('@');
  }
  if (sh.getRange(1, 7).getValue() !== 'Kategori') sh.getRange(1, 7).setValue('Kategori').setFontWeight('bold');
  return sh;
}
function folder_() {
  const P = PropertiesService.getScriptProperties();
  const id = P.getProperty('TTD_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = DriveApp.createFolder(FOLDER_NAME); P.setProperty('TTD_FOLDER_ID', f.getId()); return f;
}
function findRow_(sh, id) {
  if (sh.getLastRow() < 2) return 0;
  const hit = sh.getRange(2, C.id, sh.getLastRow() - 1, 1).createTextFinder(id).matchEntireCell(true).findNext();
  return hit ? hit.getRow() : 0;
}
function rowInfo_(sh, r) {
  const v = sh.getRange(r, 1, 1, HEAD.length).getValues()[0];
  const st = statusOf_(v[C.status - 1]);
  const serah = v[C.serah - 1] instanceof Date ? v[C.serah - 1] : (st === DISERAHKAN ? v[0] : null);
  return {
    nama: v[C.nama - 1], unit: v[C.unit - 1], status: st, antrean: Number(v[C.antre - 1]) || 0, kategori: katOf_(v[C.kat - 1]), reg: String(v[C.reg - 1] || ''),
    daftar: fmt_(v[0], 'dd/MM HH:mm'), waktu: fmt_(serah, 'dd/MM HH:mm'), petugas: v[C.petugas - 1]
  };
}
function units_() {
  const sh = sheetPenerima_(); if (sh.getLastRow() < 2) return [];
  const set = {};
  sh.getRange(2, C.unit, sh.getLastRow() - 1, 1).getValues().forEach(function (r) { const u = String(r[0]).trim(); if (u) set[u] = 1; });
  return Object.keys(set).sort();
}
function countDiserahkan_(sh) {
  if (sh.getLastRow() < 2) return 0;
  return sh.getRange(2, C.status, sh.getLastRow() - 1, 1).getValues().filter(function (r) { return statusOf_(r[0]) === DISERAHKAN; }).length;
}
function logDitolak_(id, nama, info, oleh) {
  sheetDitolak_().appendRow([new Date(), id, nama, info.waktu, info.petugas, oleh, info.kategori || '']);
}

// ---------- Aksi peserta ----------
function selfCheck_(raw, kat) {
  const id = keyOf_(raw, kat);
  if (!keyOk_(id, kat)) return { ok: false, error: keyErr_(kat) };
  const sh = sheetPenerima_(), r = findRow_(sh, id);
  if (!r) return { ok: true, exists: false, id: id, reg: regLookup_(id, kat) };
  const i = rowInfo_(sh, r);
  return { ok: true, exists: true, id: id, status: i.status, antrean: i.antrean, nama: maskNama_(i.nama), waktu: i.waktu, kategori: i.kategori };
}
function selfStatus_(raw, kat) {
  const id = kat ? keyOf_(raw, kat) : normId_(raw), sh = sheetPenerima_(), r = findRow_(sh, id);
  if (!r) return { ok: true, exists: false };
  const i = rowInfo_(sh, r);
  return { ok: true, exists: true, status: i.status, antrean: i.antrean, waktu: i.waktu, kategori: i.kategori };
}

// ---------- Aksi petugas ----------
function check_(raw, kat) {
  const id = keyOf_(raw, kat);
  if (!keyOk_(id, kat)) return { ok: false, error: keyErr_(kat) };
  const sh = sheetPenerima_(), r = findRow_(sh, id);
  return r ? { ok: true, exists: true, id: id, info: rowInfo_(sh, r) } : { ok: true, exists: false, id: id, reg: regLookup_(id, kat) };
}

function queue_() {
  const sh = sheetPenerima_(), n = sh.getLastRow() - 1, out = [];
  if (n > 0) {
    sh.getRange(2, 1, n, HEAD.length).getValues().forEach(function (v) {
      if (statusOf_(v[C.status - 1]) !== MENUNGGU) return;
      out.push({ id: String(v[C.id - 1]), nama: v[C.nama - 1], unit: v[C.unit - 1], jab: v[C.jab - 1],
                 antrean: Number(v[C.antre - 1]) || 0, t: v[0] instanceof Date ? v[0].getTime() : null, kategori: katOf_(v[C.kat - 1]), reg: String(v[C.reg - 1] || '') });
    });
  }
  out.sort(function (a, b) { return a.antrean - b.antrean; });
  return { ok: true, list: out };
}

function serah_(b) {
  const id = normId_(b.id);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = sheetPenerima_(), r = findRow_(sh, id);
    if (!r) return { ok: false, error: 'Data peserta tidak ditemukan' };
    const info = rowInfo_(sh, r);
    if (info.status === DISERAHKAN) { logDitolak_(id, info.nama, info, 'Petugas: ' + (b.petugas || '')); clearStats_(); return { ok: false, dup: true, id: id, info: info }; }
    const now = new Date();
    sh.getRange(r, C.status, 1, 2).setValues([[DISERAHKAN, now]]);
    sh.getRange(r, C.petugas).setValue(String(b.petugas || '').slice(0, 60));
    SpreadsheetApp.flush(); clearStats_();
    return { ok: true, no: countDiserahkan_(sh), waktu: fmt_(now, 'HH:mm'), id: id, nama: info.nama, antrean: info.antrean, kategori: info.kategori };
  } finally { lock.releaseLock(); }
}

/**
 * Simpan pendaftar baru. sumber = 'Mandiri' (status Menunggu) atau 'Petugas' (langsung Diserahkan).
 * Kunci hanya dipegang saat cek dobel + tulis baris (cepat). Upload TTD ke Drive dilakukan setelah kunci dilepas,
 * supaya banyak peserta yang mengirim bersamaan tidak saling menunggu lama.
 */
function save_(b, sumber) {
  const d = b.data || {};
  if (!d.kategori) return { ok: false, error: 'Pilih kategori Internal atau Mitra' };
  const kat = katOf_(d.kategori), isM = kat === MITRA;
  const id = keyOf_(isM ? d.wa : d.id, kat), nama = String(d.nama || '').trim(), unit = String(d.unit || '').trim();
  if (!keyOk_(id, kat)) return { ok: false, error: keyErr_(kat) };
  if (!nama || !unit) return { ok: false, error: 'Nama dan Unit Kerja wajib diisi' };
  const ttd = String(b.ttd || '');
  if (ttd.indexOf('data:image/png;base64,') !== 0) return { ok: false, error: 'Tanda tangan belum ada' };
  const mandiri = sumber === 'Mandiri';
  const reg = regLookup_(id, kat).found ? 'Terdaftar' : 'Tidak terdaftar';

  const lock = LockService.getScriptLock(); lock.waitLock(25000);
  let row, now, antre, no;
  const sh = sheetPenerima_();
  try {
    const r = findRow_(sh, id);
    if (r) {
      const info = rowInfo_(sh, r);
      if (info.status === DISERAHKAN) {
        logDitolak_(id, nama, info, mandiri ? 'Mandiri (HP peserta)' : 'Petugas: ' + (b.petugas || ''));
        clearStats_();
        return { ok: false, dup: true, id: id, status: DISERAHKAN, info: mandiri ? { waktu: info.waktu } : info };
      }
      // sudah daftar, belum diserahkan
      return { ok: false, pending: true, id: id, status: MENUNGGU, antrean: info.antrean, info: mandiri ? { antrean: info.antrean } : info };
    }
    const P = PropertiesService.getScriptProperties();
    antre = (Number(P.getProperty('ANTRE_SEQ')) || 0) + 1; P.setProperty('ANTRE_SEQ', String(antre));
    now = new Date();
    row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, HEAD.length).setValues([[
      now, id, nama, unit, String(d.jabatan || '').trim(), isM ? id : normHp_(d.hp), '', '',
      mandiri ? '' : String(b.petugas || '').slice(0, 60), String(b.ua || '').slice(0, 150),
      mandiri ? MENUNGGU : DISERAHKAN, mandiri ? '' : now, sumber, antre, kat, isM ? normId_(d.ktp) : '', reg
    ]]);
    SpreadsheetApp.flush();
    if (!mandiri) no = countDiserahkan_(sh);
  } finally { lock.releaseLock(); }

  // --- di luar kunci: simpan TTD ---
  try {
    const bytes = Utilities.base64Decode(ttd.split(',')[1]);
    const name = 'TTD_' + id + '_' + nama.replace(/[^\w\s-]/g, '').slice(0, 40) + '_' + fmt_(now, 'yyyyMMdd-HHmmss') + '.png';
    sh.getRange(row, C.file).setValue(folder_().createFile(Utilities.newBlob(bytes, 'image/png', name)).getUrl());
  } catch (err) { sh.getRange(row, C.file).setValue('GAGAL SIMPAN: ' + err); }
  try {
    sh.getRange(row, C.ttd).setValue(SpreadsheetApp.newCellImage().setSourceUrl(ttd).setAltTextTitle('TTD ' + nama).build());
    sh.setRowHeight(row, 70);
  } catch (err) { sh.getRange(row, C.ttd).setValue('(lihat File TTD)'); }
  try { if (ttd.length < 95000) CacheService.getScriptCache().put('ttd_' + id, ttd, 21600); } catch (e) {}   // percepat unduh PDF
  clearStats_();
  return { ok: true, id: id, nama: nama, kategori: kat, reg: reg, antrean: antre, status: mandiri ? MENUNGGU : DISERAHKAN, no: no, waktu: fmt_(now, 'HH:mm') };
}

/** Data untuk PDF Daftar Penerima (petugas): semua baris, urut no. antrean, termasuk No. HP & TTD (base64). */
function pdf_() {
  const sh = sheetPenerima_(), n = sh.getLastRow() - 1, out = [];
  if (n > 0) {
    sh.getRange(2, 1, n, HEAD.length).getValues().forEach(function (v) {
      const id = String(v[C.id - 1] || '').trim(); if (!id) return;
      const st = statusOf_(v[C.status - 1]);
      const serah = v[C.serah - 1] instanceof Date ? v[C.serah - 1] : (st === DISERAHKAN && v[0] instanceof Date ? v[0] : null);
      out.push({ antrean: Number(v[C.antre - 1]) || 0, id: id, nama: String(v[C.nama - 1]), unit: String(v[C.unit - 1]),
                 jab: String(v[C.jab - 1] || ''), hp: String(v[C.hp - 1] || ''), petugas: String(v[C.petugas - 1] || ''),
                 status: st, serah: serah ? serah.getTime() : null, file: String(v[C.file - 1] || ''), kategori: katOf_(v[C.kat - 1]) });
    });
    const cache = CacheService.getScriptCache();
    const got = cache.getAll(out.map(function (x) { return 'ttd_' + x.id; }));
    out.forEach(function (x) {
      let d = got['ttd_' + x.id];
      if (!d) {
        const m = /\/d\/([\w-]{20,})/.exec(x.file) || /[?&]id=([\w-]{20,})/.exec(x.file);
        if (m) {
          try {
            d = 'data:image/png;base64,' + Utilities.base64Encode(DriveApp.getFileById(m[1]).getBlob().getBytes());
            if (d.length < 95000) cache.put('ttd_' + x.id, d, 21600);
          } catch (e) { d = ''; }
        }
      }
      x.ttd = d || ''; delete x.file;
    });
  }
  out.sort(function (a, b) { return (a.antrean || 1e9) - (b.antrean || 1e9); });
  return { ok: true, list: out };
}

// ---------- Data registrasi (isi form otomatis) ----------
function regRows_(id, gid) {
  try {
    const ss = SpreadsheetApp.openById(id);
    const sh = gid ? (ss.getSheets().filter(function (x) { return x.getSheetId() === gid; })[0] || ss.getSheets()[0]) : ss.getSheets()[0];
    return sh.getDataRange().getDisplayValues();
  } catch (e) {   // cadangan: baca versi publik (Viewer) lewat gviz CSV
    const url = 'https://docs.google.com/spreadsheets/d/' + id + '/gviz/tq?tqx=out:csv' + (gid ? '&gid=' + gid : '');
    return Utilities.parseCsv(UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getContentText());
  }
}
function regIndex_(kat) {
  const isM = katOf_(kat) === MITRA, ck = isM ? 'reg_mit' : 'reg_int', cache = CacheService.getScriptCache();
  const hit = cache.get(ck); if (hit) return JSON.parse(hit);
  const v = regRows_(isM ? REG_MITRA_ID : REG_INTERNAL_ID, isM ? 0 : REG_INTERNAL_GID);
  const idx = {};
  if (v && v.length > 1) {
    const h = v[0].map(function (x) { return String(x).toLowerCase(); });
    const ci = function (re, fb) { const i = h.findIndex(function (x) { return re.test(x); }); return i < 0 ? fb : i; };
    const Cn = isM ? { nama: ci(/nama/, 1), jab: ci(/jabatan/, 2), unit: ci(/instansi|perusahaan/, 3), key: ci(/whatsapp|\bwa\b|telepon|ponsel|hp/, 4) }
                   : { nama: ci(/nama/, 1), key: ci(/nip/, 2), unit: ci(/satuan|satker|unit/, 3), jab: ci(/jabatan/, 4) };
    v.slice(1).forEach(function (r) {   // isian terakhir yang dipakai
      const k = isM ? normHp_(r[Cn.key]) : normId_(r[Cn.key]); if (!k) return;
      idx[k] = { nama: String(r[Cn.nama] || '').trim(), unit: String(r[Cn.unit] || '').trim(), jab: String(r[Cn.jab] || '').trim() };
    });
  }
  try { cache.put(ck, JSON.stringify(idx), 300); } catch (e) {}
  return idx;
}
function regLookup_(key, kat) {
  try { const x = regIndex_(kat)[key]; return x ? { found: true, nama: x.nama, unit: x.unit, jab: x.jab } : { found: false }; }
  catch (e) { return { found: false, error: String(e) }; }
}

function clearStats_() { CacheService.getScriptCache().remove('stats'); }

/** Ringkasan dashboard per kategori (all / Internal / Mitra). Hanya DISERAHKAN dihitung penerima. Cache 15 detik. */
function stats_() {
  const cache = CacheService.getScriptCache(), hit = cache.get('stats');
  if (hit) return JSON.parse(hit);
  const sh = sheetPenerima_(), n = Math.max(0, sh.getLastRow() - 1);
  const rows = n ? sh.getRange(2, 1, n, HEAD.length).getValues() : [];
  function mk() { return { total: 0, menunggu: 0, ditolak: 0, perUnit: {}, list: [] }; }
  const G = { all: mk(), Internal: mk(), Mitra: mk() }, seen = {};
  let lastDay = '';
  rows.forEach(function (v) {
    const id = normId_(v[C.id - 1]); if (!id || seen[id]) return; seen[id] = 1;
    const k = katOf_(v[C.kat - 1]), menunggu = statusOf_(v[C.status - 1]) === MENUNGGU;
    const t = v[C.serah - 1] instanceof Date ? v[C.serah - 1] : (v[0] instanceof Date ? v[0] : null);
    const u = String(v[C.unit - 1]).trim() || '(tanpa unit)';
    [G.all, G[k]].forEach(function (g) {
      if (menunggu) { g.menunggu++; return; }
      g.total++; g.perUnit[u] = (g.perUnit[u] || 0) + 1;
      if (t) { const day = fmt_(t, 'yyyy-MM-dd'); if (day > lastDay) lastDay = day;
        g.list.push({ t: t.getTime(), day: day, jam: fmt_(t, 'HH'), nama: String(v[C.nama - 1]), unit: u, id: mask_(id), kategori: k }); }
    });
  });
  const dt = sheetDitolak_();
  if (dt.getLastRow() > 1) dt.getRange(2, 7, dt.getLastRow() - 1, 1).getValues().forEach(function (r) {
    G.all.ditolak++; const k = String(r[0] || ''); if (k) G[katOf_(k)].ditolak++;
  });
  const T = targets_();
  function fin(g, target) {
    const perJam = {};
    g.list.forEach(function (x) { if (x.day === lastDay) perJam[x.jam] = (perJam[x.jam] || 0) + 1; });
    g.list.sort(function (a, b) { return b.t - a.t; });
    return { total: g.total, menunggu: g.menunggu, ditolak: g.ditolak, target: target, perJam: perJam,
      perUnit: Object.keys(g.perUnit).map(function (k) { return { unit: k, n: g.perUnit[k] }; }).sort(function (a, b) { return b.n - a.n; }),
      terbaru: g.list.slice(0, 12).map(function (x) { return { t: x.t, nama: x.nama, unit: x.unit, id: x.id, kategori: x.kategori }; }) };
  }
  const out = { ok: true, hari: lastDay, updated: Date.now(),
    all: fin(G.all, T.Internal + T.Mitra), Internal: fin(G.Internal, T.Internal), Mitra: fin(G.Mitra, T.Mitra) };
  try { cache.put('stats', JSON.stringify(out), 15); } catch (e) {}
  return out;
}
