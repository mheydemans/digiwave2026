/**
 * LAST UPDATE: 14 Dec 2026 07:32:06 WIB - Tuning 04B.2: Single-flight cache konfirmasi peserta/mitra; lease pendek, fallback langsung, publikasi aman setelah invalidasi; status sesi diagnostik.
 * BASELINE LAST UPDATE: 07 Dec 2026 15:21:44 WIB - Tuning 04B.1: Lookup Optimization; hindari pembacaan ulang setelah baca langsung; pertahankan refresh setelah cache HIT.
 * Fungsi editor enablePerfDebug, disablePerfDebug, showPerfConfig dipertahankan.
 * BASELINE LAST UPDATE: 07 Dec 2026 10:39:57 WIB - Tuning 02.2: Lightweight Diagnostic Persistence; baseline Tuning 04A.2 (Version 32), 07 Dec 2026 06:36:29 WIB
 * Trace 02.2 terpisah dari arsip diagnostik 02.1; maksimum 8 snapshot/request + 1 admission write.
 * Timing tahap disimpan di memori; tidak menulis trace selama lock bisnis dipegang.
 * PERF_PERSIST=true + PERF_DEBUG=true + sesi editor aktif: trace terbatas untuk UA pengujian.
 * Maksimum 50 request/sesi, 10 menit penerimaan; tidak ada perubahan API bisnis.
 * BASELINE TUNING 02: 06 Dec 2026 19:28:27 WIB
 * PERF_DEBUG=true: checkpoint Cloud Logging untuk GET verify; default off.
 * Tidak mengubah response API, algoritma, cache TTL, lock atau struktur data.
 * BASELINE LAST UPDATE: 05 Dec 2026 00:49:09 WIB - Evaluasi 41: Jabatan wajib Mitra, penyimpanan privat dan kompatibilitas arsip
 * Perubahan terakhir: Fitur Seminar Kit di Dashboard (menggantikan modul Seminar Kit lama):
 *   - tab baru "Serah Kit" (Waktu Serah, NoSeminarKit, Nama, Satuan Kerja, Kategori, Petugas) di spreadsheet log;
 *   - GET action=kitauth (PIN petugas) & action=serah (cek ulang data terbaru lalu catat serah terima, anti-dobel);
 *   - PIN dari Script Property PIN_PETUGAS (bila belum diatur, sementara memakai LIHAT_PASSWORD);
 *   - Reset Log juga mengarsipkan & mengosongkan tab "Serah Kit".
 * Sebelumnya: POST action=laporan (password LIHAT_PASSWORD) → daftar peserta yang sudah registrasi
 *                     + gambar TTE, untuk menu "Unduh Laporan" (PDF) di Dashboard. Gambar TTE kini juga
 *                     disimpan sementara di cache (6 jam) agar laporan cepat dibuat.
 * Sebelumnya: TTE (tanda tangan elektronik) WAJIB untuk registrasi.
 *   - action=verify (GET) kini hanya MEMERIKSA data: bila ditemukan → status "found" (nama & satker), TIDAK dicatat.
 *     Peserta isi TTE lalu tekan Registrasi → POST action=register → baru dicatat ke log + No. Seminar Kit.
 *   - Form Registrasi juga wajib TTE (POST action=walkin). GET walkin ditolak.
 *   - Gambar TTE disimpan sebagai PNG di folder Drive PRIVAT "TTE Registrasi Digiwave 2026" (Script Property
 *     TTE_FOLDER_ID, dibuat otomatis); Log Verifikasi kolom L "TTE" berisi tautan file.
 *   - Butuh izin Google Drive: jalankan setup() sekali dari editor setelah menempel kode ini.
 * Sebelumnya: Form Registrasi kategori Mitra TIDAK lagi menambah baris ke Sheet Konfirmasi Mitra
 *                     (data mitra dari Form Registrasi hanya disimpan di Sheet privat & Log Verifikasi).
 * Sebelumnya: Reset Log juga membersihkan data Form Registrasi: Sheet privat diarsipkan lalu
 *                     dikosongkan, dan baris yang dulu ditambahkan Form Registrasi ke Sheet Form Konfirmasi
 *                     pegawai/mitra dihapus (dicocokkan NIP/WA + waktu yang sama). Jawaban asli Google Form tidak disentuh.
 * Sebelumnya: Reset Log juga mereset modul Seminar Kit (arsip tab Penerima & Ditolak) lewat
 *                     panggilan server ke server (SEMKIT_URL). Butuh izin "terhubung ke layanan eksternal":
 *                     jalankan setup() sekali dari editor setelah menempel kode ini.
 * Sebelumnya: Optimasi kecepatan — cache CacheService untuk data peserta, mitra, sheet privat,
 *             indeks log & status registrasi; cache diperbarui setelah setiap penulisan.
 */

/**
 * API Verifikasi Kehadiran – Acara Puncak Digiwave 2026
 * ------------------------------------------------------
 * Dipasang di Google Spreadsheet "Log Verifikasi Digiwave 2026"
 * (Extensions / Ekstensi → Apps Script), lalu di-deploy sebagai Web App.
 *
 * Fungsi:
 *  - action=verify  : (GET) CEK saja. Ditemukan → "found" (belum dicatat) / "already" (sudah registrasi).
 *                     Ditolak (online / belum konfirmasi) tetap dicatat seperti sebelumnya.
 *  - POST register  : {nip, ttd, ua} → TTE wajib → dicatat "Disetujui" + No. Seminar Kit + tautan TTE.
 *  - POST walkin    : Form Registrasi + TTE wajib.
 *  - POST laporan   : {h, kat} → password LIHAT_PASSWORD → peserta sudah registrasi (unik) + gambar TTE.
 *  (lama) action=verify : input berupa NIP (pegawai) ATAU nomor WhatsApp (mitra, 08/+62).
 *                     NIP dicek ke sheet Konfirmasi Kehadiran; nomor WA dicek ke sheet Mitra Kerja.
 *                     Hasil dicatat ke tab "Log Verifikasi" (nomor WA disimpan tersamar + kode hash).
 *  - action=summary : kirim daftar NIP yang sudah registrasi (Disetujui) untuk ditampilkan di dashboard.
 *  - action=log     : kirim isi log verifikasi untuk halaman "Log Regis" di dashboard.
 *  - action=auth    : cek password reset (dikirim sebagai hash SHA-256, bukan teks asli).
 *  - action=authview: cek password untuk melihat nomor WhatsApp mitra (Script Properties: LIHAT_PASSWORD).
 *  - action=walkin  : Form Registrasi di lokasi (Internal / Eksternal / Mitra). Hasil di log: "Isi Form Registrasi". Data lengkap disimpan
 *                     di Sheet PRIVAT "Registrasi Langsung Digiwave 2026" (dibuat otomatis, ID di Script
 *                     Properties REG_DATA_ID), lalu dicatat "Disetujui" di log.
 *  - action=reset   : pindahkan isi log ke tab arsip lalu kosongkan log (butuh password), lalu minta
 *                     modul Seminar Kit mengarsipkan data penerimanya (password yang sama), serta membersihkan
 *                     data Form Registrasi (Sheet privat + baris tambahan di Sheet Form Konfirmasi).
 *  - action=status  : status registrasi (Buka/Tutup) dari tab "Pengaturan".
 *  - action=setreg  : buka / tutup registrasi (butuh password). Saat Tutup, sesi baru ditolak; sesi sah yang sudah diterbitkan dapat selesai.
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
const KIT_SHEET   = 'Serah Kit';                                     // Tab serah terima seminar kit (dibuat otomatis)
const TZ          = 'Asia/Jakarta';
// Web App modul Seminar Kit (ikut direset saat Reset Log). Kosongkan ('') bila tidak ingin ikut direset.
const SEMKIT_URL  = 'https://script.google.com/macros/s/AKfycby1c-2jwvZlCuVbLGSTY_sDdG8WGUdci8IuNBDdqe8HvcQicaWi8n-XVs4FHZPB2iRDlg/exec';
// =======================

// ===== CACHE (CacheService) =====
// ALASAN: sebelumnya SETIAP scan QR membuka & membaca penuh 4 spreadsheet (konfirmasi pegawai,
// mitra, sheet privat, log) + 2 sel pengaturan. Saat antrean ramai, ini yang membuat lambat.
// Sekarang hasil baca disimpan di cache server Apps Script (tidak pernah dikirim ke HTML).
// Batas CacheService 100 KB per kunci → data besar dipecah per potongan (chunk).
const CACHE_TTL = {           // detik
  peserta: 60,                // diisi Google Form (di luar script) → hanya bisa kedaluwarsa otomatis
  mitra:   60,                // idem
  reg:     600,               // sheet privat: hanya ditulis script → dihapus setiap walkin
  logidx:  600,               // indeks log: diperbarui langsung setiap baris log ditulis
  logresp: 30,                // jawaban action=log (dihapus setiap ada penulisan log)
  regopen: 30,                // status Buka/Tutup (diperbarui langsung saat setreg)
  hdr:     21600              // tanda "judul kolom log sudah benar"
};
function cache_() { return CacheService.getScriptCache(); }
function cGet_(key, storageKey) {
  storageKey = storageKey || key;
  try {
    const c = perfStep_('CACHE_SERVICE', () => cache_()), n = Number(perfStep_('CACHE_'+key+'_COUNT', () => c.get(storageKey + ':n')));
    if (!n) { perfCacheResult_(key,'MISS'); return null; }
    const keys = [];
    for (let i = 0; i < n; i++) keys.push(storageKey + ':' + i);
    const got = perfStep_('CACHE_'+key+'_GETALL', () => c.getAll(keys));                     // satu panggilan untuk semua potongan
    let s = '';
    for (let i = 0; i < n; i++) { if (got[keys[i]] == null) { perfCacheResult_(key,'MISS_CHUNK'); return null; } s += got[keys[i]]; }
    const result = perfStep_('CACHE_'+key+'_PARSE', () => JSON.parse(s));
    perfCacheResult_(key,'HIT');
    return result;
  } catch (e) { perfCacheResult_(key,'ERROR_FALLBACK'); return null; }                      // cache rusak/hilang → baca ulang dari sheet
}
function cPut_(key, obj, ttl, storageKey) {
  storageKey = storageKey || key;
  try {
    const s = JSON.stringify(obj), SZ = 30000, map = {};   // 30.000 karakter ≤ 100 KB walau ada huruf non-ASCII
    let n = 0;
    for (let i = 0; i < s.length || n === 0; i += SZ) map[storageKey + ':' + (n++)] = s.slice(i, i + SZ);
    map[storageKey + ':n'] = String(n);
    perfStep_('CACHE_'+key+'_PUTALL', () => cache_().putAll(map, ttl));
    return true;
  } catch (e) { return false; /* cache gagal → aplikasi tetap jalan, hanya kembali lebih lambat */ }
}
// Invalidation peserta/mitra harus dipanggil di bawah ScriptLock (setup dan rbInvalidate_).
function cDel_(keys) {
  try {
    const names=[];
    keys.forEach(k=>{names.push(k+':n');if(k==='peserta'||k==='mitra')names.push(k+':sf:pub',k+':sf:lease');});
    cache_().removeAll(names);
  } catch(e) {}
}

// ===== TUNING 04B.2: SINGLE-FLIGHT CACHE KONFIRMASI =====
// Lock hanya untuk claim/publikasi pointer; baca Sheet, tulis chunk dan sleep DI LUAR lock.
// Lease hilang/kedaluwarsa/invalidasi => builder lama tidak boleh mempublikasikan pointer.
// Chunk unik per token: pembaca tidak akan menggabungkan chunk dari builder berbeda.
const CONF_CACHE_LEASE_SEC=15, CONF_CACHE_WAIT_MS=1000, CONF_CACHE_POLL_MS=125, CONF_CACHE_LOCK_MS=100;
function confCacheGet_(key) {
  let token;
  try {token=perfStep_('SF_'+key+'_POINTER_GET',()=>cache_().get(key+':sf:pub'));}
  catch(e){perfCacheResult_(key,'ERROR_FALLBACK');return null;}
  if(!token){perfCacheResult_(key,'MISS');return null;}
  return cGet_(key,key+':sf:data:'+token);
}
function confCacheClaim_(key) {
  let lock, held=false;
  try {
    lock=LockService.getScriptLock();held=lock.tryLock(CONF_CACHE_LOCK_MS);
    if(!held)return null;
    const c=cache_();
    if(c.get(key+':sf:lease'))return null;
    const token=Utilities.getUuid();c.put(key+':sf:lease',token,CONF_CACHE_LEASE_SEC);return token;
  }catch(e){return null;}
  finally{if(held)try{lock.releaseLock();}catch(e){}}
}
function confCacheFinish_(key,token,publish) {
  let lock,held=false;
  try {
    lock=LockService.getScriptLock();held=lock.tryLock(CONF_CACHE_LOCK_MS);
    if(!held)return false;
    const c=cache_();if(c.get(key+':sf:lease')!==token)return false;
    if(publish)c.put(key+':sf:pub',token,CACHE_TTL[key]);
    c.remove(key+':sf:lease');return publish;
  }catch(e){return false;}
  finally{if(held)try{lock.releaseLock();}catch(e){}}
}
function confCacheRows_(key,fresh,source,readRows) {
  if(source)source.fromCache=false;
  if(!fresh){const hit=confCacheGet_(key);if(hit){if(source)source.fromCache=true;return hit;}}
  let token=perfStep_('SF_'+key+'_CLAIM',()=>confCacheClaim_(key));
  // Recheck setelah claim: builder sebelumnya mungkin sudah selesai antara MISS dan claim.
  if(token&&!fresh){
    const hit=confCacheGet_(key);
    if(hit){confCacheFinish_(key,token,false);if(source)source.fromCache=true;return hit;}
  }
  // Fresh lookup tetap baca langsung, tidak memakai cache yang sedang dibangun.
  if(!token&&!fresh){
    const until=Date.now()+CONF_CACHE_WAIT_MS;
    perfMark_('SF_'+key+'_FOLLOWER');
    const hit=perfStep_('SF_'+key+'_WAIT',()=>{
      while(Date.now()<until){
        const remaining=until-Date.now();if(remaining<=0)break;
        Utilities.sleep(Math.min(CONF_CACHE_POLL_MS,remaining));
        const found=confCacheGet_(key);if(found)return found;
      }
      return null;
    });
    if(hit){if(source)source.fromCache=true;return hit;}
  }
  if(!token){perfMark_('SF_'+key+'_DIRECT_FALLBACK');return readRows();}
  perfMark_('SF_'+key+'_BUILDER');
  let published=false;
  try {
    const rows=readRows();
    const stored=cPut_(key,rows,CACHE_TTL[key],key+':sf:data:'+token);
    published=perfStep_('SF_'+key+'_PUBLISH',()=>confCacheFinish_(key,token,stored));
    perfMark_('SF_'+key+(published?'_PUBLISHED':'_NOT_PUBLISHED'));
    return rows;
  }finally{if(!published)confCacheFinish_(key,token,false);}
}
// ===== END TUNING 04B.2 =====

/**
 * Jalankan SEKALI dari editor (pilih "setup" di dropdown → Run) untuk:
 *  - memunculkan permintaan izin Google,
 *  - membuat tab "Log Verifikasi",
 *  - memastikan sheet Konfirmasi Kehadiran bisa dibaca.
 */
function setup() {
  const cacheLock=LockService.getScriptLock();cacheLock.waitLock(2000);
  try{cDel_(['peserta', 'mitra', 'reg', 'logidx', 'logresp']); cache_().removeAll(['regopen', 'hdr_ok']);}
  finally{cacheLock.releaseLock();}
  logSheet_();
  kitSheet_();
  Logger.log('Folder TTE: ' + tteFolder_().getUrl());   // sekaligus meminta izin Google Drive
  setSheet_();
  Logger.log('Sheet privat Registrasi Langsung: ' + regData_().getParent().getUrl());
  const n = pesertaRows_().length;
  Logger.log('Setup OK. Tab "' + LOG_SHEET + '" siap. Data konfirmasi terbaca: ' + n + ' baris.');
}

// ===== TUNING 02: PERFORMANCE INSTRUMENTATION =====
// Context hanya untuk satu eksekusi Apps Script, tidak disimpan ke cache/sheet.
let perfContext_ = null;
function perfBegin_(p) {
  const start = Date.now();
  perfContext_ = null;
  try {
    if (PropertiesService.getScriptProperties().getProperty('PERF_DEBUG') !== 'true') return;
    // ID acak internal; tidak berasal dari NIP, WA, atau parameter pengguna.
    perfContext_ = {id: Utilities.getUuid(), start: start, seq: 0, timings:{}, cacheResults:{}, recent:[], inBusinessLock:false, lockHeldMs:null, admissionMs:0};
    // Only accept a random-format correlation ID, never copy arbitrary input.
    if (p && /^[a-f0-9]{32}$/i.test(String(p.traceId || ''))) perfContext_.clientRid=String(p.traceId).toLowerCase();
    const admitStart=Date.now();
    perfAdmit_(p);
    perfContext_.admissionMs=Date.now()-admitStart;
    perfMark_('VERIFY_START');
  } catch (ignore) { perfContext_ = null; }
}
function perfMark_(stage) {
  if (!perfContext_) return;
  try {
    const entry = {tag:'DIGIWAVE_PERF', rid:perfContext_.id,
      seq:++perfContext_.seq, stage:stage, elapsedMs:Date.now()-perfContext_.start};
    if (perfContext_.clientRid) entry.clientRid=perfContext_.clientRid;
    const c=perfContext_;
    c.recent.push([entry.seq,stage,entry.elapsedMs]);
    if(c.recent.length>12)c.recent.shift();
    perfPersist_(entry);
    // Cloud log remains available; defer console output inside business lock.
    if (!c.inBusinessLock) { try { console.log(JSON.stringify(entry)); } catch (ignore) {} }
  } catch (ignore) {} // diagnostik tidak boleh mengubah hasil bisnis
}
function perfStep_(stage, fn) {
  if (!perfContext_) return fn();
  perfMark_(stage+'_START');
  const c=perfContext_, before=Date.now();
  let failed=false;
  try { return fn(); }
  catch(err){failed=true;throw err;}
  finally {
    const dt=Date.now()-before;
    try {
      const a=c.timings[stage]||(c.timings[stage]=[0,0,0,0]);
      a[0]++;a[1]+=dt;a[2]=Math.max(a[2],dt);if(failed)a[3]++;
      // Lock is held immediately after successful wait; no persistent write here.
      if(stage==='LOCK_WAIT'&&!failed){c.inBusinessLock=true;c.lockAcquiredAt=Date.now();}
      if(stage==='LOCK_RELEASE'&&!failed){c.lockHeldMs=Date.now()-c.lockAcquiredAt;c.inBusinessLock=false;}
      perfMark_(stage+(failed?'_ERROR':'_END'));
    }catch(ignore){}
  }
}
function perfCacheResult_(key, result) {
  if (perfContext_) {
    try {const k=key+'_'+result;perfContext_.cacheResults[k]=(perfContext_.cacheResults[k]||0)+1;}catch(ignore){}
    perfMark_('CACHE_'+key+'_'+result);
  }
}
// ===== END TUNING 02 =====

// ===== TUNING 02.1: DIAGNOSTIC TRACE PERSISTENCE =====
// Editor-only administration. No doGet/doPost route. UA filter is NOT authentication.
const PERF_TRACE_PREFIX = 'DW_PERF22_TRACE_';
const PERF_SESSION_KEY = 'DW_PERF22_SESSION';
const PERF_MAX_REQUESTS = 50;
const PERF_SESSION_MS = 10 * 60 * 1000;
const PERF_DRAIN_MS = 8 * 60 * 1000;
const PERF_MAX_WRITES = 8; // snapshot writes, includes final; admission write separate
function perfAdmit_(p) {
  let lock = null, acquired = false;
  try {
    if (!p || !['Digiwave-Tuning01','DIAGNOSTIC_TEST','DIGIWAVE_DIAGNOSTIC_TEST'].includes(p.ua)) return;
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty('PERF_PERSIST') !== 'true') return;
    // Brief admission only; never hold this lock during verification or trace writes.
    lock = LockService.getScriptLock();
    acquired = lock.tryLock(500);
    if (!acquired) { console.warn('DIGIWAVE_PERF admission skipped: lock busy'); return; }
    const session = JSON.parse(props.getProperty(PERF_SESSION_KEY) || 'null');
    if (!session || Date.now() >= session.until || session.used >= PERF_MAX_REQUESTS) return;
    session.used++;
    props.setProperty(PERF_SESSION_KEY, JSON.stringify(session));
    perfContext_.persist = {props:props, key:PERF_TRACE_PREFIX+perfContext_.id,
      session:session.id, writes:0, seen:{}, writeMs:0, failures:0};
  } catch (ignore) { /* fail open: no diagnostic admission */ }
  finally { if (acquired) { try { lock.releaseLock(); } catch (ignore) {} } }
}
function perfPersist_(entry) {
  const c=perfContext_, t=c&&c.persist;
  if(!t)return;
  const stage=entry.stage, final=stage==='VERIFY_END';
  // Only one snapshot per milestone; preserve final slot. No property writes inside business lock.
  if(c.inBusinessLock)return;
  if(!final && !/^(VERIFY_START|EVENT_STATUS_START|REG_SESSION_START|LOOKUP_START|PESERTA_ROWS_FRESH_START|MITRA_ROWS_FRESH_START|LOG_INDEX_START|LOCK_WAIT_START|LOCK_RELEASE_END|VERIFY_ERROR)$/.test(stage))return;
  if(!final && (t.seen[stage] || t.writes>=PERF_MAX_WRITES-1))return;
  if(t.writes>=PERF_MAX_WRITES)return;
  t.seen[stage]=true;t.writes++;
  const record={tag:'DIGIWAVE_PERF_TRACE',version:'02.2',rid:entry.rid,clientRid:c.clientRid||null,session:t.session,
    startedUtc:new Date(c.start).toISOString(),last:stage,elapsedMs:entry.elapsedMs,
    state:final?'EXITED':'IN_PROGRESS',writes:t.writes,priorWriteMs:t.writeMs,priorWriteFailures:t.failures,
    admissionMs:c.admissionMs,lockHeldMs:c.lockHeldMs,lockStillHeld:c.inBusinessLock,
    timingFormat:['count','totalMs','maxMs','errors'],timings:c.timings,cacheResults:c.cacheResults,history:c.recent};
  const before=Date.now();
  try {
    let body=JSON.stringify(record);
    if(body.length>5000){record.history=[];body=JSON.stringify(record);}
    if(body.length>5000){record.timings={};record.timingsTruncated=true;body=JSON.stringify(record);}
    if(body.length>5000)throw new Error('Trace size limit');
    t.props.setProperty(t.key,body);
  }catch(ignore){t.failures++;}
  finally{t.writeMs+=Date.now()-before;}
}
// Run from editor only. Start after previous session is drained and traces exported/cleared.
function startPerfTraces() {
  const props=PropertiesService.getScriptProperties();
  if (props.getProperty('PERF_DEBUG')!=='true' || props.getProperty('PERF_PERSIST')!=='true') throw new Error('Set PERF_DEBUG and PERF_PERSIST to true first.');
  const lock=LockService.getScriptLock(); lock.waitLock(2000);
  try {
    const all=props.getProperties();
    const old=JSON.parse(all[PERF_SESSION_KEY]||'null');
    if (old && Date.now()<old.until+PERF_DRAIN_MS) throw new Error('Previous session still active or draining.');
    if (Object.keys(all).some(k=>k.indexOf(PERF_TRACE_PREFIX)===0)) throw new Error('Export and clear old traces first.');
    // Conservative headroom for existing archive manifests and bounded diagnostic records.
    const bytes=Object.keys(all).reduce((n,k)=>n+4*(k.length+all[k].length),0);
    if (bytes>220000) throw new Error('Insufficient conservative Script Properties headroom.');
    const startedAt=Date.now();
    const session={id:Utilities.getUuid(),startedAt:startedAt,until:startedAt+PERF_SESSION_MS,used:0};
    props.setProperty(PERF_SESSION_KEY,JSON.stringify(session));
    console.log(JSON.stringify({tag:'DIGIWAVE_PERF_SESSION',id:session.id,untilUtc:new Date(session.until).toISOString(),maxRequests:PERF_MAX_REQUESTS}));
  } finally {lock.releaseLock();}
}
function stopPerfTraces() {
  const props=PropertiesService.getScriptProperties(), lock=LockService.getScriptLock(); lock.waitLock(2000);
  try {
    const s=JSON.parse(props.getProperty(PERF_SESSION_KEY)||'null');
    if(s){s.until=Math.min(s.until,Date.now());props.setProperty(PERF_SESSION_KEY,JSON.stringify(s));}
    console.log('DIGIWAVE_PERF session stopped; existing executions may still write traces.');
  } finally {lock.releaseLock();}
}
function showPerfTraces() {
  const all=PropertiesService.getScriptProperties().getProperties();
  const keys=Object.keys(all).filter(k=>k.indexOf(PERF_TRACE_PREFIX)===0).sort();
  const s=JSON.parse(all[PERF_SESSION_KEY]||'null');
  console.log(JSON.stringify({tag:'DIGIWAVE_PERF_SUMMARY',admitted:s?s.used:0,records:keys.length}));
  keys.forEach(k=>{try{console.log(JSON.stringify(JSON.parse(all[k])));}catch(ignore){console.warn('Invalid diagnostic record');}});
}
function clearPerfTraces() {
  const props=PropertiesService.getScriptProperties(), lock=LockService.getScriptLock();lock.waitLock(2000);
  try {
    const all=props.getProperties(), s=JSON.parse(all[PERF_SESSION_KEY]||'null');
    if(s && Date.now()<s.until+PERF_DRAIN_MS) throw new Error('Stop session and allow 8 minutes for in-flight executions before clearing.');
    const keys=Object.keys(all).filter(k=>k.indexOf(PERF_TRACE_PREFIX)===0);
    keys.forEach(k=>props.deleteProperty(k));
    props.deleteProperty(PERF_SESSION_KEY);
    console.log('DIGIWAVE_PERF cleared '+keys.length+' diagnostic records only.');
  } finally {lock.releaseLock();}
}
// ===== END TUNING 02.1 =====


function doGet(e) {
  const p = (e && e.parameter) || {};
  let out;
  if (p.action === 'verify') perfBegin_(p);
  try {
  try {
    if (p.action === 'verify') out = verify_(p);
    else if (p.action === 'summary') out = summary_();
    else if (p.action === 'log') out = log_();
    else if (p.action === 'auth') out = checkPwd_(p.h);
    else if (p.action === 'authview') out = checkPwd_(p.h, 'LIHAT_PASSWORD');
    else if (p.action === 'reset') out = {ok:false,error:'Perbarui dashboard: Reset Log sekarang memakai POST.'};
    else if (p.action === 'walkin') out = { ok: false, error: 'Halaman perlu diperbarui (TTE wajib). Muat ulang halaman lalu coba lagi.' };
    else if (p.action === 'status') out = p.admit ? admissionStatus_(p.admit) : eventStatus_();
    else if (p.action === 'setreg') out = setReg_(p);
    else if (p.action === 'kitauth') out = checkPin_(p.h);
    else if (p.action === 'serah') out = serah_(p);
    else out = { ok: true, msg: 'API verifikasi Digiwave 2026 aktif' };
  } catch (err) {
    perfMark_('VERIFY_ERROR');
    out = { ok: false, error: String(err) };
  }
  const json = perfStep_('JSON_SERIALIZE', () => JSON.stringify(out));
  perfMark_('RESPONSE_BUILD_START');
  if (p.callback && /^[\w$.]+$/.test(p.callback)) {
    return ContentService.createTextOutput(p.callback + '(' + json + ')')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
  } finally {
    perfMark_('VERIFY_END');
    if(perfContext_){try{console.log(JSON.stringify({tag:'DIGIWAVE_PERF_TIMINGS',rid:perfContext_.id,clientRid:perfContext_.clientRid||null,timings:perfContext_.timings,cacheResults:perfContext_.cacheResults,lockHeldMs:perfContext_.lockHeldMs}));}catch(ignore){}}
    perfContext_ = null;
  }
}

// POST (dipakai halaman verifikasi untuk mengirim TTE — terlalu besar untuk GET/JSONP).
// Body: teks JSON {action, ...}. Jawaban JSON biasa (fetch dengan Content-Type text/plain, tanpa preflight CORS).
function doPost(e) {
  let out;
  try {
    const b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (b.action === 'htmlauth') out = htmlAuth_(b);
    else if (b.action === 'viewRegWa') out = viewRegWa_(b);
    else if (b.action === 'viewKitWa') out = viewKitWa_(b);
    else if (b.action === 'register') out = register_(b);
    else if (b.action === 'walkin') out = walkin_(b);
    else if (b.action === 'walkinKomdigi') out = walkinKomdigi_(b);
    else if (b.action === 'setreg') out = setReg_(b);
    else if (b.action === 'setevent') out = setEvent_(b);
    else if (b.action === 'laporan') out = laporan_(b);
    else if (b.action === 'rblist') out = rbList_(b);
    else if (b.action === 'rbdelete') out = rbDelete_(b);
    else if (b.action === 'rollback') out = rbRollback_(b);
    else if (b.action === 'resetinfo') out = rbResetInfo_(b);
    else if (b.action === 'reset') out = rbReset_(b);
    else out = { ok: false, error: 'Aksi tidak dikenal' };
  } catch (err) {
    out = { ok: false, error: String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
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

function pesertaRows_(fresh, source) {
  return confCacheRows_('peserta',fresh,source,()=>{
    const ss = perfStep_('PESERTA_OPEN', () => SpreadsheetApp.openById(PESERTA_ID));
    const sh = perfStep_('PESERTA_SELECT_SHEET', () => ss.getSheets().find(function (s) { return s.getSheetId() === PESERTA_GID; }) || ss.getSheets()[0]);
    const v = perfStep_('PESERTA_READ', () => sh.getDataRange().getDisplayValues());
    const h = v[0].map(function (x) { return String(x).toLowerCase(); });
    function ci(re, fb) { const i = h.findIndex(function (x) { return re.test(x); }); return i < 0 ? fb : i; }
    const C = { nama: ci(/nama/, 1), nip: ci(/nip/, 2), sat: ci(/satuan|satker|unit/, 3), hadir: ci(/kehadiran|konfirmasi/, 5) };
    const rows = v.slice(1).map(function (r) {
      return { nama: String(r[C.nama]).trim(), nip: norm_(r[C.nip]), sat: String(r[C.sat]).trim(), hadir: String(r[C.hadir]) };
    });
    return rows;
  });
}

function normWa_(s) {
  let d = norm_(s);
  if (d.indexOf('62') === 0) d = '0' + d.slice(2); else if (d.charAt(0) === '8') d = '0' + d;
  return d;
}
function maskWa_(d) { return d.length >= 8 ? d.slice(0, 4) + new Array(d.length - 6).join('\u2022') + d.slice(-3) : d; }
function waCode_(d) { return hash_(d).slice(0, 16); }
function isWa_(raw) { const d = norm_(raw); return /^(62|0)?8\d{7,11}$/.test(d); }

function mitraRows_(fresh, source) {
  return confCacheRows_('mitra',fresh,source,()=>{
    const sh = perfStep_('MITRA_OPEN_SELECT', () => SpreadsheetApp.openById(MITRA_ID).getSheets()[0]);
    const v = perfStep_('MITRA_READ', () => sh.getDataRange().getDisplayValues());
    const h = v[0].map(function (x) { return String(x).toLowerCase(); });
    function ci(re, fb) { const i = h.findIndex(function (x) { return re.test(x); }); return i < 0 ? fb : i; }
    const C = { nama: ci(/nama/, 1), ins: ci(/instansi|perusahaan|lembaga/, 3), wa: ci(/whatsapp|\bwa\b|telepon|ponsel|hp/, 4) };
    const rows = v.slice(1).map(function (r) {
      return { nama: String(r[C.nama]).trim(), ins: String(r[C.ins]).trim(), wa: normWa_(r[C.wa]) };
    });
    return rows;
  });
}

function logSheet_() {
  const ss = perfStep_('LOG_ACTIVE_BOOK', () => SpreadsheetApp.getActiveSpreadsheet());
  let sh = perfStep_('LOG_SELECT_SHEET', () => ss.getSheetByName(LOG_SHEET));
  if (!sh) {
    sh = ss.insertSheet(LOG_SHEET);
    sh.appendRow(['Waktu', 'NIP', 'Nama', 'Satuan Kerja', 'Hasil', 'Verifikasi ke-', 'Perangkat', 'Kategori', 'Kode', 'NoSeminarKit', 'WhatsApp', 'TTE']);
    sh.setFrozenRows(1);
    sh.getRange('1:1').setFontWeight('bold');
    sh.getRange('A:A').setNumberFormat('dd/mm/yyyy HH:mm:ss');
    sh.getRange('B:B').setNumberFormat('@');
  }
  // tambahkan kolom Kategori & Kode pada sheet lama
  // SESUDAH: judul kolom cukup dicek sekali per 6 jam, bukan di setiap permintaan
  if (perfStep_('LOG_HEADER_CACHE', () => cache_().get('hdr_ok'))) return sh;
  const h = perfStep_('LOG_HEADER_READ', () => sh.getRange(1, 8, 1, 5).getValues()[0]);
  if (h[0] !== 'Kategori' || h[1] !== 'Kode' || h[2] !== 'NoSeminarKit' || h[3] !== 'WhatsApp' || h[4] !== 'TTE') {
    sh.getRange(1, 8, 1, 5).setValues([['Kategori', 'Kode', 'NoSeminarKit', 'WhatsApp', 'TTE']]);
    sh.getRange('J:K').setNumberFormat('@');
  }
  perfStep_('LOG_HEADER_CACHE_PUT', () => cache_().put('hdr_ok', '1', CACHE_TTL.hdr));
  return sh;
}

// ---------- INDEKS LOG (cache) ----------
// Indeks ringkas tiap baris log: [waktu(ms), NIP/ID, Hasil, Kategori, Kode, NoSeminarKit].
// Hanya kolom yang dipakai untuk "Verifikasi ke-N", "pertama disetujui" & nomor seminar kit.
function logIdx_(sh) {
  const n = Math.max(0, perfStep_('LOG_LAST_ROW', () => sh.getLastRow()) - 1);      // getLastRow() murah: tidak membaca isi sel
  const hit = cGet_('logidx');
  if (hit && hit.length === n) return hit;          // jumlah baris sama → cache masih sesuai sheet
  const idx = n ? perfStep_('LOG_INDEX_READ', () => sh.getRange(2, 1, n, 10).getValues()).map(function (r) {   // sekali baca seluruh rentang
    return [(r[0] instanceof Date) ? r[0].getTime() : null, String(r[1]), String(r[4]), String(r[7]), String(r[8]), String(r[9])];
  }) : [];
  cPut_('logidx', idx, CACHE_TTL.logidx);
  return idx;
}
// Kembalikan ke bentuk baris kolom asli (indeks 0–10) agar logika lama tidak perlu diubah.
function asRow_(x) { return [x[0] ? new Date(x[0]) : '', x[1], '', '', x[2], '', '', x[3], x[4], x[5], '']; }
// Tulis 1 baris log + perbarui cache di memori (cache di-refresh setelah WRITE, tanpa baca ulang sheet).
function logAppend_(sh, idx, row) {
  perfStep_('LOG_APPEND_ROW', () => sh.appendRow(row));
  const unq = function (v) { return String(v).replace(/^'/, ''); };
  idx.push([row[0].getTime(), unq(row[1]), row[4], row[7], row[8], unq(row[9])]);
  cPut_('logidx', idx, CACHE_TTL.logidx);
  perfStep_('LOG_CACHE_INVALIDATE', () => cDel_(['logresp']));
}

// Cari data seseorang dari NIP / No. WA (TIDAK menulis apa pun).
// status: ok (boleh registrasi) / online / notfound
function lookup_(raw, category) {
  const mitra = category === 'Mitra' ? true : (category === 'Internal' ? false : isWa_(raw)), nip = norm_(raw);
  let status = 'notfound', who = null, id, kode = '', kat, waM = '';
  if (mitra) {
    // ---- MITRA: cocokkan nomor WhatsApp ----
    kat = 'Mitra';
    const wa = normWa_(raw);
    kode = waCode_(wa); id = maskWa_(wa); waM = maskWa_(wa);
    const source = {};
    let m = perfStep_('MITRA_ROWS', () => mitraRows_(false, source)).filter(function (r) { return r.wa === wa; });
    // Refresh hanya bila hasil awal berasal dari cache, bukan pembacaan langsung.
    if (source.fromCache && !m.length) m = perfStep_('MITRA_ROWS_FRESH', () => mitraRows_(true)).filter(function (r) { return r.wa === wa; });
    if (m.length) { status = 'ok'; who = { nama: m[m.length - 1].nama, sat: m[m.length - 1].ins }; }
    else {
      const w = regFind_(function (r) { return r.wa === wa && (category !== 'Mitra' || katN_(r.kat) === 'Mitra'); });   // terdaftar lewat Form Registrasi
      if (w) {
        status = 'ok'; who = { nama: w.nama, sat: w.sat };
        if (katN_(w.kat) === 'Eksternal') { kat = 'Eksternal'; kode = w.id ? idCode_(w.id) : waCode_(wa); id = w.id ? maskId_(w.id) : maskWa_(wa); }
        else if (katN_(w.kat) === 'Internal') { kat = 'Internal'; kode = ''; id = w.id; }
      }
    }
  } else {
    // ---- PEGAWAI: cocokkan NIP ----
    kat = 'Internal'; id = nip;
    const source = {};
    let rows = perfStep_('PESERTA_ROWS', () => pesertaRows_(false, source)).filter(function (r) { return r.nip === nip; });
    // Refresh bila cache HIT tetapi belum ditemukan / belum Offline.
    if (source.fromCache && !rows.some(function (r) { return /off/i.test(r.hadir); })) rows = perfStep_('PESERTA_ROWS_FRESH', () => pesertaRows_(true)).filter(function (r) { return r.nip === nip; });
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
  return { status: status, who: who, id: id, kode: kode, kat: kat, waM: waM };
}
// baris log sebelumnya milik orang yang sama
function prevOf_(all, L) {
  return all.filter(function (r) {
    return L.kode ? (katN_(r[7]) === L.kat && r[8] === L.kode) : (katN_(r[7]) === 'Internal' && norm_(r[1]) === norm_(L.id));
  });
}
// sudah pernah registrasi? → {kit, waktu} atau null
function already_(prev) {
  const ok = prev.filter(function (r) { return isOk_(r[4]); });
  if (!ok.length) return null;
  const kit = prev.map(function (r) { return String(r[9] || '').trim(); }).filter(String)[0] || '';
  return { kit: kit, t: (ok[0][0] instanceof Date) ? Utilities.formatDate(ok[0][0], TZ, 'HH:mm') : null };
}
function whoOut_(L) { return { kategori: L.kat, nama: L.who ? L.who.nama : '', satker: L.who ? L.who.sat : '' }; }
function merge_(a, b) { Object.keys(b).forEach(function (k) { a[k] = b[k]; }); return a; }

// GET action=verify: hanya MEMERIKSA. Ditemukan → belum dicatat (menunggu TTE + Registrasi).
function verify_(p) {
  const closed=perfStep_(Object.prototype.hasOwnProperty.call(p,'regSession')?'REG_SESSION':'EVENT_STATUS', () => registrationGate_(p,p.category)); if(closed) return closed;
  const raw = String(p.nip || '');
  if (norm_(raw).length < 5) return { ok: false, error: 'NIP / nomor tidak valid' };
  if(p.category==='Mitra' && !/^08\d{8,11}$/.test(normWa_(raw))) return {ok:false,error:'Nomor WhatsApp tidak valid.'};
  const L = perfStep_('LOOKUP', () => lookup_(raw, p.category));
  perfMark_(L.status === 'ok' ? 'LOOKUP_OK' : L.status === 'online' ? 'LOOKUP_ONLINE' : 'LOOKUP_NOTFOUND');
  if((p.category==='Internal' || p.category==='Mitra') && L.kat!==p.category) return {ok:false,error:'Kategori peserta tidak sesuai.'};
  const sh = perfStep_('LOG_SHEET', () => logSheet_());
  if (L.status === 'ok') {
    const rows = perfStep_('LOG_INDEX', () => logIdx_(sh));
    const a = perfStep_('CHECK_ALREADY', () => already_(prevOf_(rows.map(asRow_), L)));
    if (a) return merge_({ ok: true, status: 'already', kit: a.kit, firstOk: a.t }, whoOut_(L));
    return merge_({ ok: true, status: 'found' }, whoOut_(L));      // ← TIDAK dicatat
  }
  // ditolak (online / belum konfirmasi) → tetap dicatat seperti sebelumnya (tanpa TTE)
  const lock = perfStep_('LOCK_GET', () => LockService.getScriptLock());
  perfStep_('LOCK_WAIT', () => lock.waitLock(20000));
  try {
    const closedNow=perfStep_(Object.prototype.hasOwnProperty.call(p,'regSession')?'REG_SESSION':'EVENT_STATUS', () => registrationGate_(p,p.category)); if(closedNow) return closedNow;
    const idx = perfStep_('LOG_INDEX', () => logIdx_(sh)), prev = prevOf_(idx.map(asRow_), L), ke = prev.length + 1;
    const label = { online: 'Ditolak - terdaftar online', notfound: 'Ditolak - belum konfirmasi' }[L.status];
    logAppend_(sh, idx, [new Date(), "'" + L.id, L.who ? L.who.nama : '', L.who ? L.who.sat : '', label, ke, String(p.ua || '').slice(0, 150), L.kat, L.kode, '', '', '']);
    return merge_({ ok: true, status: L.status, ke: ke }, whoOut_(L));
  } finally {
    perfStep_('LOCK_RELEASE', () => lock.releaseLock());
  }
}

// POST action=register: TTE wajib → catat "Disetujui" + No. Seminar Kit + tautan TTE.
function register_(b) {
  const closed=registrationGate_(b,b.category); if(closed) return closed;
  const raw = String(b.nip || '');
  if (norm_(raw).length < 5) return { ok: false, error: 'NIP / nomor tidak valid' };
  const blob = tteBlob_(b.ttd);
  if (!blob) return { ok: false, error: 'Tanda tangan elektronik (TTE) wajib diisi.' };
  if(b.category==='Mitra' && !/^08\d{8,11}$/.test(normWa_(raw))) return {ok:false,error:'Nomor WhatsApp tidak valid.'};
  const L = lookup_(raw, b.category);
  if((b.category==='Internal' || b.category==='Mitra') && L.kat!==b.category) return {ok:false,error:'Kategori peserta tidak sesuai.'};
  if (L.status !== 'ok') return merge_({ ok: true, status: L.status }, whoOut_(L));   // data berubah sejak dicek
  const sh = logSheet_();
  const pre = already_(prevOf_(logIdx_(sh).map(asRow_), L));
  if (pre) return merge_({ ok: true, status: 'already', kit: pre.kit, firstOk: pre.t }, whoOut_(L));
  const url = tteSave_(blob, L.kat + '_' + (L.who ? L.who.nama : L.id));   // simpan file di luar kunci (lebih lama)
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const closedNow=registrationGate_(b,b.category); if(closedNow) return closedNow;
    const idx = logIdx_(sh), all = idx.map(asRow_), prev = prevOf_(all, L);
    const a = already_(prev);                                       // cek ulang (tekan dua kali / HP lain)
    if (a) return merge_({ ok: true, status: 'already', kit: a.kit, firstOk: a.t }, whoOut_(L));
    const ke = prev.length + 1, kit = kitFor_(all, prev, L.kat);
    logAppend_(sh, idx, [new Date(), "'" + L.id, L.who ? L.who.nama : '', L.who ? L.who.sat : '', 'Disetujui', ke, String(b.ua || '').slice(0, 150), L.kat, L.kode, kit ? "'" + kit : '', L.waM ? "'" + L.waM : '', url]);
    return merge_({ ok: true, status: 'ok', ke: ke, kit: kit }, whoOut_(L));
  } finally {
    lock.releaseLock();
  }
}

// ---------- TTE (tanda tangan elektronik) ----------
// Terima data URL PNG dari kanvas tanda tangan. Kembalikan Blob atau null bila kosong / tidak valid.
function tteBlob_(d) {
  d = String(d || '');
  const m = /^data:image\/png;base64,([A-Za-z0-9+\/=]+)$/.exec(d);
  if (!m || m[1].length < 600 || m[1].length > 400000) return null;   // terlalu kecil = kosong; terlalu besar = ditolak
  const bytes = Utilities.base64Decode(m[1]);
  if (!(bytes[0] === -119 || bytes[0] === 137) || bytes[1] !== 80 || bytes[2] !== 78 || bytes[3] !== 71) return null;   // tanda tangan file PNG
  return Utilities.newBlob(bytes, 'image/png');
}
function tteFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('TTE_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = DriveApp.createFolder('TTE Registrasi Digiwave 2026');   // folder PRIVAT (tidak dibagikan)
  props.setProperty('TTE_FOLDER_ID', f.getId());
  return f;
}
function tteSave_(blob, label) {
  const name = 'TTE_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd-HHmmss') + '_' + String(label).replace(/[^\w .-]/g, '').slice(0, 60) + '.png';
  const f = tteFolder_().createFile(blob.setName(name));
  try {                                                             // cache 6 jam → Unduh Laporan tidak perlu buka Drive
    const d = 'data:image/png;base64,' + Utilities.base64Encode(blob.getBytes());
    if (d.length < 95000) cache_().put('tte_' + f.getId(), d, 21600);
  } catch (e) {}
  return f.getUrl();
}
function tteId_(url) { const m = /\/d\/([\w-]+)/.exec(String(url || '')) || /[?&]id=([\w-]+)/.exec(String(url || '')); return m ? m[1] : ''; }

// ---------- LAPORAN (Unduh Laporan di Dashboard) ----------
// Peserta yang sudah registrasi (unik, sama seperti kotak "Registrasi") + gambar TTE (data URL PNG).
function laporan_(b) {
  const c = checkPwd_(b.h, 'LIHAT_PASSWORD');
  if (!c.ok) return c;
  const want = String(b.kat || '');
  const sh = logSheet_(), last = sh.getLastRow();
  const v = last > 1 ? sh.getRange(2, 1, last - 1, 12).getValues() : [];   // sekali baca seluruh rentang
  const seen = {}, out = [];
  v.map(function (r) { return r; })
    .sort(function (a, b) { return ((a[0] instanceof Date) ? a[0].getTime() : 0) - ((b[0] instanceof Date) ? b[0].getTime() : 0); })
    .forEach(function (r) {
      if (!isOk_(String(r[4]))) return;
      const kat = katN_(r[7]);
      if (want && want !== 'Semua' && kat !== want) return;
      const key = kat === 'Internal' ? 'i:' + norm_(r[1]) : (kat === 'Mitra' ? 'm:' : 'e:') + String(r[8] || '');
      if (seen[key]) { if (!seen[key].tte && r[11]) seen[key].tte = String(r[11]); return; }
      seen[key] = { kat: kat, nama: String(r[2] || ''), sat: String(r[3] || ''), t: (r[0] instanceof Date) ? r[0].getTime() : null, kit: String(r[9] || ''), tte: String(r[11] || '') };
      out.push(seen[key]);
    });
  // gambar TTE: dari cache dulu, sisanya dari Drive (lalu disimpan ke cache)
  const ids = out.map(function (x) { return tteId_(x.tte); });
  const keys = ids.filter(String).map(function (id) { return 'tte_' + id; });
  const got = {};
  for (let i = 0; i < keys.length; i += 100) { const g = cache_().getAll(keys.slice(i, i + 100)); Object.keys(g).forEach(function (k) { got[k] = g[k]; }); }
  out.forEach(function (x, i) {
    const id = ids[i]; x.ttd = '';
    if (!id) return;
    if (got['tte_' + id]) { x.ttd = got['tte_' + id]; return; }
    try {
      x.ttd = 'data:image/png;base64,' + Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes());
      if (x.ttd.length < 95000) cache_().put('tte_' + id, x.ttd, 21600);
    } catch (e) { x.ttd = ''; }
    delete x.tte;
  });
  out.forEach(function (x) { delete x.tte; });
  return { ok: true, rows: out };
}

function summary_() {
  const sh = logSheet_();
  const map = {};
  {
    logIdx_(sh).map(asRow_).forEach(function (r) {   // SESUDAH: dari indeks log (cache)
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
  const hit = cGet_('logresp');                    // SESUDAH: jawaban yang sama dipakai ulang ≤30 dtk
  if (hit) return hit;
  const sh = logSheet_();
  const last = sh.getLastRow();
  const rows = [];
  if (last > 1) {
    sh.getRange(2, 1, last - 1, 12).getValues().forEach(function (r) {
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
        wa: String(r[10] || ''),
        tte: r[11] ? 1 : 0
      });
    });
  }
  const out = { ok: true, rows: rows };
  cPut_('logresp', out, CACHE_TTL.logresp);
  return out;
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

// Minta modul Seminar Kit mengarsipkan datanya. Password tidak dikirim sebagai teks: hanya hash SHA-256
// yang sama dengan yang dikirim dashboard; Seminar Kit mencocokkannya dengan RESET_PASSWORD miliknya.
function resetSemkit_(h) {
  if (!SEMKIT_URL) return { ok: false, skipped: true, error: 'SEMKIT_URL belum diisi.' };
  try {
    const r = UrlFetchApp.fetch(SEMKIT_URL, {
      method: 'post', contentType: 'text/plain;charset=utf-8',
      payload: JSON.stringify({ action: 'reset_all', h: String(h || '') }),
      muteHttpExceptions: true, followRedirects: true
    });
    const d = JSON.parse(r.getContentText());
    return d && typeof d === 'object' ? d : { ok: false, error: 'Jawaban Seminar Kit tidak dikenali.' };
  } catch (e) {
    return { ok: false, error: 'Tidak dapat menghubungi modul Seminar Kit (' + String(e).slice(0, 120) + ').' };
  }
}

// ---------- SEMINAR KIT (serah terima di Dashboard) ----------
function kitSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(KIT_SHEET);
  if (!sh) {
    sh = ss.insertSheet(KIT_SHEET);
    sh.getRange(1, 1, 1, 6).setValues([['Waktu Serah', 'NoSeminarKit', 'Nama', 'Satuan Kerja', 'Kategori', 'Petugas']]);
    sh.setFrozenRows(1);
    sh.getRange('1:1').setFontWeight('bold');
    sh.getRange('A:A').setNumberFormat('dd/mm/yyyy HH:mm:ss');
    sh.getRange('B:B').setNumberFormat('@');
  }
  return sh;
}
// PIN petugas meja seminar kit (Script Property PIN_PETUGAS; bila belum diatur → LIHAT_PASSWORD)
function checkPin_(h) {
  const has = PropertiesService.getScriptProperties().getProperty('PIN_PETUGAS');
  return checkPwd_(h, has ? 'PIN_PETUGAS' : 'LIHAT_PASSWORD');
}
// Serahkan kit: cek ulang data TERBARU (nomor terdaftar & belum diserahkan) di dalam kunci → catat.
function serah_(p) {
  const c = checkPin_(p.h);
  if (!c.ok) return c;
  const d = norm_(p.kit);
  if (!d) return { ok: false, error: 'Nomor seminar kit tidak valid.' };
  const kit = kitFmt_(Number(d));
  const petugas = String(p.petugas || '').trim().slice(0, 60);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    // 1) nomor harus milik peserta yang sudah registrasi (baca log terbaru, sekali baca seluruh rentang)
    const ls = logSheet_(), last = ls.getLastRow();
    const v = last > 1 ? ls.getRange(2, 1, last - 1, 10).getValues() : [];
    const own = v.find(function (r) { return isOk_(String(r[4])) && kitFmt_(Number(norm_(r[9]))) === kit && norm_(r[9]); });
    if (!own) return { ok: false, error: 'Nomor seminar kit ' + kit + ' belum terdaftar di registrasi.' };
    // 2) belum pernah diserahkan
    const ks = kitSheet_(), kl = ks.getLastRow();
    const done = (kl > 1 ? ks.getRange(2, 1, kl - 1, 6).getValues() : []).find(function (r) { return norm_(r[1]) && kitFmt_(Number(norm_(r[1]))) === kit; });
    if (done) return { ok: true, status: 'dup', kit: kit, nama: String(done[2] || ''), waktu: (done[0] instanceof Date) ? Utilities.formatDate(done[0], TZ, 'HH:mm') : '', petugas: String(done[5] || '') };
    // 3) catat
    const now = new Date();
    ks.appendRow([now, "'" + kit, String(own[2] || ''), String(own[3] || ''), katN_(own[7]), petugas]);
    return { ok: true, status: 'ok', kit: kit, nama: String(own[2] || ''), satker: String(own[3] || ''), kategori: katN_(own[7]), waktu: Utilities.formatDate(now, TZ, 'HH:mm') };
  } finally {
    lock.releaseLock();
  }
}

// ---------- BUKA / TUTUP REGISTRASI ----------
function setSheet_() {
  const ss = perfStep_('SETTINGS_ACTIVE_BOOK', () => SpreadsheetApp.getActiveSpreadsheet());
  let sh = perfStep_('SETTINGS_SELECT_SHEET', () => ss.getSheetByName(SET_SHEET));
  if (!sh) {
    sh = ss.insertSheet(SET_SHEET);
    sh.getRange(1, 1, 2, 2).setValues([['Registrasi', 'Diubah'], ['Tutup', new Date()]]);
    sh.getRange('1:1').setFontWeight('bold');
  }
  return sh;
}

const EVENT_DEFAULT = 'Acara Puncak Digiwave 2026';
function eventStatus_() {
  const row = perfStep_('SETTINGS_READ', () => setSheet_().getRange(2, 1, 1, 2).getValues()[0]);
  const cfg = perfStep_('EVENT_PROPERTIES', () => PropertiesService.getScriptProperties());
  const ended = perfStep_('EVENT_ENDED_READ', () => cfg.getProperty('EVENT_ENDED')) === '1';
  return {ok:true, open:!ended && String(row[0]).trim().toLowerCase()==='buka', ended:ended, eventName:perfStep_('EVENT_NAME_READ', () => cfg.getProperty('EVENT_NAME')) || EVENT_DEFAULT, changedAt:row[1] instanceof Date ? row[1].getTime() : null};
}
// ===== TUNING 04A.2: SESSION REGISTRASI (30 menit, server-signed) =====
// Hanya Step 1 meminta admission; token tidak mengandung NIP/WA/nama.
// Token bearer dibatasi kategori, masa berlaku dan generasi data aktif.
const REG_SESSION_SECRET = 'DW_REG_SESSION_SECRET';
const REG_SESSION_MS = 30 * 60 * 1000;
function rotateRegSession_() {
  PropertiesService.getScriptProperties().setProperty(REG_SESSION_SECRET, Utilities.getUuid()+Utilities.getUuid());
}
function regSessionSignature_(body, secret) {
  return Utilities.computeHmacSha256Signature(body,secret,Utilities.Charset.UTF_8)
    .map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');
}
function admissionStatus_(category) {
  if(!['Internal','Eksternal','Mitra'].includes(category)) return {ok:false,error:'Kategori peserta tidak valid.'};
  // Sinkron dengan penutupan/reset; tidak ada lock baru pada alur verify/register.
  const lock=LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const s=eventStatus_(); if(!s.open) return s;
    const props=PropertiesService.getScriptProperties();
    let secret=props.getProperty(REG_SESSION_SECRET);
    if(!secret){rotateRegSession_();secret=props.getProperty(REG_SESSION_SECRET);}
    const body=[String(Date.now()+REG_SESSION_MS),category,Utilities.getUuid()].join('.');
    s.regSession=body+'.'+regSessionSignature_(body,secret);
    s.sessionTtlMs=REG_SESSION_MS;
    return s;
  } finally {lock.releaseLock();}
}
function registrationGate_(p, category) {
  // Kompatibilitas klien lama/PowerShell: tanpa token tetap menggunakan status aktual.
  // Token yang dikirim tetapi tidak valid TIDAK boleh fallback ke status buka.
  if(!Object.prototype.hasOwnProperty.call(p,'regSession')) return closedEvent_();
  const denied={ok:false,status:'session_expired',error:'Sesi registrasi tidak valid atau sudah berakhir. Kembali ke pilihan kepesertaan.'};
  const t=typeof p.regSession==='string'?p.regSession:'';
  const parts=t.split('.');
  if(t.length>160 || parts.length!==4 || !/^\d{13}$/.test(parts[0]) || parts[1]!==category ||
     !['Internal','Eksternal','Mitra'].includes(category) || !/^[a-f0-9-]{36}$/i.test(parts[2]) ||
     !/^[a-f0-9]{64}$/.test(parts[3]) || Number(parts[0])<=Date.now()) return denied;
  const secret=PropertiesService.getScriptProperties().getProperty(REG_SESSION_SECRET);
  if(!secret) return denied;
  const sig=regSessionSignature_(parts.slice(0,3).join('.'),secret);
  let diff=0; for(let i=0;i<64;i++) diff|=sig.charCodeAt(i)^parts[3].charCodeAt(i);
  return diff===0?null:denied;
}
// ===== END TUNING 04A.2 =====

function regOpen_() { return eventStatus_().open; }
function closedEvent_() { const s=eventStatus_(); return s.open ? null : {ok:true,status:'closed',open:false,ended:s.ended,eventName:s.eventName,changedAt:s.changedAt}; }
function setReg_(p) {
  const c=checkPwd_(p.h); if(!c.ok) return c;
  const open=String(p.open)==='1', ended=!open && String(p.ended)==='1';
  const lock=LockService.getScriptLock(); lock.waitLock(20000);
  try {
    PropertiesService.getScriptProperties().setProperty('EVENT_ENDED',ended?'1':'0');
    setSheet_().getRange(2,1,1,2).setValues([[open?'Buka':'Tutup',new Date()]]);
    SpreadsheetApp.flush(); cache_().remove('regopen');
    return eventStatus_();
  } finally {lock.releaseLock();}
}
function setEvent_(p) {
  const c=checkPwd_(p.h); if(!c.ok) return c;
  const name=String(p.eventName||'').trim();
  if(!name || name.length>120 || /[\x00-\x1f]/.test(name)) return {ok:false,error:'Nama acara harus 1–120 karakter tanpa baris baru.'};
  const lock=LockService.getScriptLock(); lock.waitLock(20000);
  try {const props=PropertiesService.getScriptProperties();if((props.getProperty('EVENT_NAME')||EVENT_DEFAULT)!==name)rotateRegSession_();props.setProperty('EVENT_NAME',name);return eventStatus_();}
  finally {lock.releaseLock();}
}

// ---------- FORM REGISTRASI DI LOKASI ----------
const REG_TAG = '[Form registrasi] ';

function maskId_(d) { return d.length >= 10 ? d.slice(0, 4) + new Array(d.length - 7).join('•') + d.slice(-4) : d; }
function idCode_(d) { return hash_('id:' + d).slice(0, 16); }

// Sheet PRIVAT berisi data lengkap Form Registrasi (NIP/NIK & WhatsApp tidak masuk ke log publik)
function regData_() {
  const props = perfStep_('PRIVATE_PROPERTIES', () => PropertiesService.getScriptProperties());
  let id = props.getProperty('REG_DATA_ID'), ss = null;
  if (id) { try { ss = perfStep_('PRIVATE_OPEN', () => SpreadsheetApp.openById(id)); } catch (e) { ss = null; } }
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
  const hit = cGet_('reg');                        // SESUDAH: cache 10 menit, dihapus setiap walkin menulis
  if (hit) return hit;
  const sh = perfStep_('PRIVATE_SHEET', () => regData_()), last = perfStep_('PRIVATE_LAST_ROW', () => sh.getLastRow());
  const rows = last < 2 ? [] : perfStep_('PRIVATE_READ', () => sh.getRange(2, 1, last - 1, 7).getValues()).map(function (r) {
    return { kat: String(r[2]), id: norm_(r[3]), nama: String(r[4]), sat: String(r[5]), wa: normWa_(r[6]) };
  });
  cPut_('reg', rows, CACHE_TTL.reg);
  return rows;
}
function regFind_(fn) { const rows = regRows_().filter(fn); return rows.length ? rows[rows.length - 1] : null; }

function walkin_(p) {
  const closed=registrationGate_(p,p.peserta); if(closed) return closed;
  const peserta = String(p.peserta || '');
  const kat = (peserta === 'Internal' || peserta === 'Eksternal' || peserta === 'Mitra') ? peserta : '';
  const idn = norm_(p.id), nama = String(p.nama || '').trim().slice(0, 120), sat = String(p.sat || '').trim().slice(0, 200);
  const wa = normWa_(p.wa);
  const jabatan = String(p.jabatan || '').trim().slice(0,200);
  if (kat === 'Mitra' && !jabatan) return {ok:false,error:'Jabatan wajib diisi.'};
  if (!kat) return { ok: false, error: 'Pilih jenis peserta.' };
  // Mitra tidak memakai NIP (identitas = nomor WhatsApp)
  if (kat !== 'Mitra' && idn.length < 5)
    return { ok: false, error: 'Masukkan NIP yang valid (minimal 5 angka).' };
  if (!nama || !sat) return { ok: false, error: 'Data belum lengkap.' };
  if (!wa) return { ok: false, error: 'Nomor WhatsApp wajib diisi.' };
  if (!/^08\d{8,11}$/.test(wa)) return { ok: false, error: 'Nomor WhatsApp tidak valid.' };
  const blob = tteBlob_(p.ttd);
  if (!blob) return { ok: false, error: 'Tanda tangan elektronik (TTE) wajib diisi.' };
  const url = tteSave_(blob, kat + '_' + nama);                    // simpan file di luar kunci

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const closedNow=registrationGate_(p,p.peserta); if(closedNow) return closedNow;
    // 1) simpan data lengkap ke sheet privat (sekali per orang)
    const already = kat === 'Mitra'
      ? regFind_(function (r) { return katN_(r.kat) === 'Mitra' && r.wa === wa; })
      : regFind_(function (r) { return r.id === idn; });
    if (!already) {
      const rs = regData_();
      if(kat==='Mitra'){
        rbEnsure_(rs,1,8);
        const hdr=rs.getRange(1,8).getValue();
        if(hdr && hdr!=='Jabatan') return {ok:false,error:'Kolom H Registrasi privat sudah digunakan. Hubungi administrator.'};
        if(!hdr){if(rs.getLastColumn()>=8) return {ok:false,error:'Kolom H Registrasi privat tidak kosong. Hubungi administrator.'};rs.getRange(1,8).setValue('Jabatan').setFontWeight('bold');}
        rs.appendRow([new Date(), peserta, kat, '', nama, sat, "'" + wa, "'" + jabatan]);
      }else rs.appendRow([new Date(), peserta, kat, "'" + idn, nama, sat, "'" + wa]);
      cDel_(['reg']);                                  // WRITE → cache sheet privat dibuang
      // Evaluasi 18: konfirmasi DJID/Mitra hanya dibaca; walk-in dicatat di sheet privat dan log.
    }
    // 2) catat ke log sebagai registrasi disetujui
    let id, kode = '';
    if (kat === 'Internal') id = idn;
    else if (kat === 'Eksternal') { id = maskId_(idn); kode = idCode_(idn); }
    else { id = maskWa_(wa); kode = waCode_(wa); }
    const sh = logSheet_();
    const idx = logIdx_(sh), all = idx.map(asRow_);   // SESUDAH: indeks log dari cache
    const prev = all.filter(function (r) {
      return kode ? (katN_(r[7]) === kat && r[8] === kode) : (katN_(r[7]) === 'Internal' && norm_(r[1]) === idn);
    });
    const a = already_(prev);                                       // sudah registrasi → tidak dicatat dua kali
    if (a) {
      if(kat==='Mitra') {
        const row=sh.getRange(2,1,sh.getLastRow()-1,10).getDisplayValues().find(r=>katN_(r[7])==='Mitra' && r[8]===kode && isOk_(r[4]));
        if(!row) return {ok:false,error:'Data registrasi sebelumnya tidak tersedia. Hubungi petugas.'};
        return {ok:true,status:'already',kategori:kat,nama:row[2],satker:row[3],kit:a.kit,firstOk:a.t};
      }
      return { ok: true, status: 'already', kategori: kat, nama: nama, satker: sat, kit: a.kit, firstOk: a.t };
    }
    const ke = prev.length + 1;
    const kit = kitFor_(all, prev, kat);
    logAppend_(sh, idx, [new Date(), "'" + id, nama, sat, 'Isi Form Registrasi', ke, REG_TAG + String(p.ua || '').slice(0, 120), kat, kode, kit ? "'" + kit : '', "'" + maskWa_(wa), url]);
    return { ok: true, status: 'ok', kategori: kat, nama: nama, satker: sat, ke: ke, kit: kit };
  } finally {
    lock.releaseLock();
  }
}

// Evaluasi 33: KOMDIGI tanpa NIP; identitas unik WA dalam kategori Eksternal.
const KOMDIGI_UNITS = ["Menteri Komunikasi dan Digital", "Wakil Menteri Komunikasi dan Digital", "Staf Ahli dan Staf Khusus Menteri Komunikasi dan Digital", "Sekretariat Jenderal", "Inspektorat Jenderal", "Direktorat Jenderal Teknologi Pemerintah Digital", "Direktorat Jenderal Ekosistem Digital", "Direktorat Jenderal Pengawasan Ruang Digital", "Direktorat Jenderal Komunikasi Publik dan Media", "Badan Pengembangan Sumber Daya Manusia Komunikasi dan Digital", "Badan Aksesibilitas Telekomunikasi dan Informasi"];
function walkinKomdigi_(p) {
  const closed=registrationGate_(p,'Eksternal'); if(closed) return closed;
  const nama=String(p.nama||'').trim().slice(0,120), sat=String(p.sat||'').trim(), wa=normWa_(p.wa);
  if(!nama || KOMDIGI_UNITS.indexOf(sat)<0) return {ok:false,error:'Nama dan satuan kerja wajib diisi dengan benar.'};
  if(!/^08\d{8,11}$/.test(wa)) return {ok:false,error:'Nomor WhatsApp tidak valid.'};
  const blob=tteBlob_(p.ttd); if(!blob) return {ok:false,error:'Tanda tangan elektronik (TTE) wajib diisi.'};
  const lock=LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const closedNow=registrationGate_(p,'Eksternal'); if(closedNow) return closedNow;
    const kat='Eksternal', kode=waCode_(wa), sh=logSheet_(), idx=logIdx_(sh), all=idx.map(asRow_);
    const old=regRows_().filter(r=>katN_(r.kat)===kat && r.wa===wa);
    const codes=[kode].concat(old.filter(r=>r.id).map(r=>idCode_(r.id)));
    const prev=all.filter(r=>katN_(r[7])===kat && codes.indexOf(r[8])>=0);
    const a=already_(prev);
    if(a){
      const row=sh.getRange(2,1,sh.getLastRow()-1,10).getDisplayValues().find(r=>katN_(r[7])===kat && codes.indexOf(r[8])>=0 && isOk_(r[4]));
      if(!row) return {ok:false,error:'Data registrasi sebelumnya tidak tersedia. Hubungi petugas.'};
      return {ok:true,status:'already',kategori:kat,nama:row[2],satker:row[3],kit:a.kit,firstOk:a.t};
    }
    const url=tteSave_(blob,kat+'_'+nama);
    if(!old.length){regData_().appendRow([new Date(),kat,kat,'',nama,sat,"'"+wa]);cDel_(['reg']);}
    const kit=kitFor_(all,prev,kat), ke=prev.length+1;
    logAppend_(sh,idx,[new Date(),"'"+maskWa_(wa),nama,sat,'Isi Form Registrasi',ke,REG_TAG+String(p.ua||'').slice(0,120),kat,kode,"'"+kit,"'"+maskWa_(wa),url]);
    return {ok:true,status:'ok',kategori:kat,nama:nama,satker:sat,kit:kit,ke:ke};
  } finally {lock.releaseLock();}
}

// ===== EVALUASI 07: ARSIP TERPADU DAN ROLLBACK =====
// Snapshot immutable; manifest baru dipublikasikan setelah seluruh salinan tervalidasi.
const RB_PREFIX = 'RB_MANIFEST_';
const RB_ACTION_PREFIX = 'RB_ACTION_';
function rbHash_(rows) { return hash_(JSON.stringify(rows)); }
function rbRows_(sh) { return sh.getDataRange().getValues(); }
function rbSheet_(ref) {
  const sh=SpreadsheetApp.openById(ref.book).getSheets().find(s=>s.getSheetId()===ref.sheet);
  if(!sh) throw new Error('Tab arsip tidak ditemukan: '+ref.name);
  return sh;
}
function rbRef_(sh, rows, source) { source=source||sh;return {book:sh.getParent().getId(),sheet:sh.getSheetId(),sourceBook:source.getParent().getId(),sourceSheet:source.getSheetId(),name:sh.getName(),count:rows.length-1,width:rows[0].length,digest:rbHash_(rows)}; }
function rbCheck_(ref) {
  const sh=rbSheet_(ref), rows=rbRows_(sh);
  if(rows.length-1!==ref.count || rows[0].length!==ref.width || rbHash_(rows)!==ref.digest) throw new Error('Arsip berubah/tidak lengkap: '+ref.name);
  return {sh:sh,rows:rows};
}
function rbHeader_(a,b) { if(rbHash_([a])!==rbHash_([b])) throw new Error('Struktur kolom berbeda; rollback dibatalkan.'); }
function rbEnsure_(sh,r,c) { if(sh.getMaxRows()<r) sh.insertRowsAfter(sh.getMaxRows(),r-sh.getMaxRows()); if(sh.getMaxColumns()<c) sh.insertColumnsAfter(sh.getMaxColumns(),c-sh.getMaxColumns()); }
function rbSources_() {
  // Jangan diam-diam membuat spreadsheet privat pengganti jika ID lama tidak dapat diakses.
  const id=PropertiesService.getScriptProperties().getProperty('REG_DATA_ID');
  const reg=id?SpreadsheetApp.openById(id).getSheetByName('Registrasi'):regData_();
  if(!reg)throw new Error('Tab Registrasi privat tidak ditemukan.');
  return {log:logSheet_(),kit:kitSheet_(),reg:reg};
}
function rbSnapshot_(src,kind) {
  const date=new Date(), stamp=Utilities.formatDate(date,TZ,'yyyy-MM-dd HH.mm.ss'), id=Utilities.getUuid();
  const suffix=stamp+' '+id.slice(0,8), event=eventStatus_();
  const manifest={id:id,at:date.getTime(),label:stamp,kind:kind,eventName:event.eventName,ended:event.ended,open:event.open,version:2,refs:{}};
  ['log','kit','reg'].forEach(k=>{
    const sh=src[k], rows=rbRows_(sh), cp=sh.copyTo(sh.getParent()).setName('RB '+k+' '+suffix);
    SpreadsheetApp.flush(); manifest.refs[k]=rbRef_(cp,rows,sh); rbCheck_(manifest.refs[k]);
  });
  PropertiesService.getScriptProperties().setProperty(RB_PREFIX+id,JSON.stringify(manifest));
  return manifest;
}
function rbLoad_(id) {
  if(!/^[a-f0-9-]{36}$/i.test(String(id||''))) throw new Error('ID arsip tidak valid.');
  const raw=PropertiesService.getScriptProperties().getProperty(RB_PREFIX+id);
  if(!raw) throw new Error('Arsip tidak ditemukan.');
  return JSON.parse(raw);
}
function rbValidate_(src,m) {
  // Arsip versi lama tetap dapat dipulihkan; referensi konfirmasi lama sengaja diabaikan.
  const a={}; ['log','kit','reg'].forEach(k=>{
    if(!m.refs[k]) throw new Error('Manifest arsip tidak lengkap.');
    a[k]=rbCheck_(m.refs[k]);
    const activeHeader=rbRows_(src[k])[0], archivedHeader=a[k].rows[0];
    if(k==='reg' && activeHeader.length===8 && activeHeader[7]==='Jabatan' && archivedHeader.length===7){
      rbHeader_(activeHeader.slice(0,7),archivedHeader); a[k].legacyJabatan=true;
    }else rbHeader_(activeHeader,archivedHeader);
    if(src[k].getParent().getId()!==m.refs[k].sourceBook || src[k].getSheetId()!==m.refs[k].sourceSheet) throw new Error('Spreadsheet/tab sumber berbeda.');
  }); return a;
}
function rbClose_() { rotateRegSession_(); setSheet_().getRange(2,1,1,2).setValues([['Tutup',new Date()]]); SpreadsheetApp.flush(); }
function rbClear_(sh) { const n=sh.getLastRow(); if(n>1) sh.getRange(2,1,n-1,sh.getLastColumn()).clearContent(); }
function rbRestoreCore_(sh,a) {
  rbClear_(sh); const n=a.rows.length-1,w=a.rows[0].length;
  if(n){rbEnsure_(sh,n+1,w);a.sh.getRange(2,1,n,w).copyTo(sh.getRange(2,1,n,w));}
  const expected=a.legacyJabatan?a.rows.map((r,i)=>r.concat(i===0?'Jabatan':'')):a.rows;
  SpreadsheetApp.flush(); if(rbHash_(rbRows_(sh))!==rbHash_(expected)) throw new Error('Verifikasi pemulihan gagal: '+sh.getName());
}
function rbAudit_(data) { try{const p=PropertiesService.getScriptProperties();p.setProperty(RB_ACTION_PREFIX+Utilities.getUuid(),JSON.stringify(data));}catch(e){Logger.log('Rollback audit: '+JSON.stringify(data));} }
function rbInvalidate_(){try{cDel_(['logidx','logresp','reg','peserta','mitra']);cache_().remove('regopen');}catch(e){Logger.log(String(e));}}
function rbList_(p) {
  const auth=checkPwd_(p.h);if(!auth.ok)return auth;
  const props=PropertiesService.getScriptProperties().getProperties(), archives=[];
  Object.keys(props).filter(k=>k.indexOf(RB_PREFIX)===0).forEach(k=>{try{const m=JSON.parse(props[k]);archives.push({id:m.id,at:m.at,label:m.label,kind:m.kind,eventName:m.eventName,ended:m.ended,deleting:!!m.deleting,log:m.refs.log.count,kit:m.refs.kit.count,reg:m.refs.reg.count});}catch(e){}});
  archives.sort((a,b)=>b.at-a.at);
  const legacy=SpreadsheetApp.getActiveSpreadsheet().getSheets().map(s=>s.getName()).filter(n=>/^Arsip \d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.\d{2}/.test(n)).sort().reverse();
  return {ok:true,archives:archives.filter(a=>!a.deleting),deleteArchives:archives,legacy:legacy};
}
// Evaluasi 19: hapus hanya tab salinan yang tercantum dalam manifest terpilih.
function rbDelete_(p) {
  const auth=checkPwd_(p.h); if(!auth.ok)return auth;
  if(p.confirm!==true)return {ok:false,error:'Konfirmasi penghapusan diperlukan.'};
  const lock=LockService.getScriptLock(); lock.waitLock(20000);
  let m=null, started=false;
  try {
    m=rbLoad_(p.id);
    if(m.id!==p.id || !m.refs || !m.refs.log || !m.refs.kit || !m.refs.reg)throw new Error('Manifest arsip tidak valid.');
    const props=PropertiesService.getScriptProperties(), key=RB_PREFIX+m.id;
    const suffix=m.label+' '+m.id.slice(0,8), seen={}, targets=[];
    const all=props.getProperties();
    const others=Object.keys(all).filter(k=>k.indexOf(RB_PREFIX)===0&&k!==key).map(k=>JSON.parse(all[k]));
    Object.keys(m.refs).forEach(k=>{
      const r=m.refs[k];
      if(['log','kit','reg','peserta','mitra'].indexOf(k)<0 || !r || !r.book || !Number.isInteger(r.sheet) || r.name!=='RB '+k+' '+suffix || (r.book===r.sourceBook&&r.sheet===r.sourceSheet))throw new Error('Referensi tab arsip tidak aman: '+k);
      const uid=r.book+':'+r.sheet;
      if(seen[uid] || others.some(o=>Object.keys(o.refs||{}).some(j=>{const x=o.refs[j];return (x.book===r.book&&x.sheet===r.sheet)||(x.sourceBook===r.book&&x.sourceSheet===r.sheet);})))throw new Error('Tab digunakan oleh arsip lain: '+r.name);
      if(Object.keys(m.refs).some(j=>{const x=m.refs[j];return x.sourceBook===r.book&&x.sourceSheet===r.sheet;}))throw new Error('Tab merupakan sumber aktif: '+r.name);
      seen[uid]=true;
      const book=SpreadsheetApp.openById(r.book), sh=book.getSheets().find(x=>x.getSheetId()===r.sheet);
      if(!sh){if(!m.deleting)throw new Error('Tab arsip tidak ditemukan: '+r.name);return;}
      if(sh.getName()!==r.name)throw new Error('Nama tab arsip berubah: '+r.name);
      targets.push({book:book,sh:sh});
    });
    // Jangan menghapus tab terakhir pada spreadsheet mana pun.
    targets.forEach(t=>{if(t.book.getSheets().length<=targets.filter(x=>x.book.getId()===t.book.getId()).length)throw new Error('Penghapusan akan mengosongkan spreadsheet.');});
    m.deleting=true; props.setProperty(key,JSON.stringify(m)); started=true;
    targets.forEach(t=>t.book.deleteSheet(t.sh)); SpreadsheetApp.flush();
    Object.keys(m.refs).forEach(k=>{const r=m.refs[k];if(SpreadsheetApp.openById(r.book).getSheets().some(x=>x.getSheetId()===r.sheet))throw new Error('Tab arsip belum terhapus: '+r.name);});
    props.deleteProperty(key);
    rbAudit_({at:Date.now(),target:m.id,status:'delete_ok',label:m.label});
    return {ok:true,deleted:m.label};
  }catch(e){
    if(started)rbAudit_({at:Date.now(),target:m.id,status:'delete_incomplete',error:String(e)});
    return {ok:false,error:String(e)+(started?' | Penghapusan belum selesai. Buka kembali Delete Log untuk melanjutkan. Arsip ini tidak dapat di-rollback.':' | Tidak ada tab yang dihapus pada percobaan ini.')};
  }finally{lock.releaseLock();}
}

function rbRollback_(p) {
  const auth=checkPwd_(p.h);if(!auth.ok)return auth;
  const lock=LockService.getScriptLock();lock.waitLock(20000);let backup=null,mutating=false;
  try {
    const target=rbLoad_(p.id); if(target.deleting) throw new Error('Arsip sedang dalam proses penghapusan.');
    const src=rbSources_(), a=rbValidate_(src,target);
    backup=rbSnapshot_(src,'Sebelum rollback'); rbValidate_(src,backup);
    rbClose_();mutating=true;
    ['log','kit','reg'].forEach(k=>rbRestoreCore_(src[k],a[k]));
    const props=PropertiesService.getScriptProperties();props.setProperties({EVENT_NAME:target.eventName||EVENT_DEFAULT,EVENT_ENDED:target.ended?'1':'0'});
    rbAudit_({at:Date.now(),target:target.id,backup:backup.id,status:'ok'});
    return {ok:true,backup:backup.label,event:eventStatus_(),archived:target.label,log:target.refs.log.count,kit:target.refs.kit.count,reg:target.refs.reg.count};
  } catch(e) {
    if(mutating) {try{rbClose_();rbAudit_({at:Date.now(),backup:backup&&backup.id,status:'failed',error:String(e)});}catch(ignore){}}
    return {ok:false,error:String(e)+(backup?' | Backup sebelum rollback: '+backup.label+'.':'')+(mutating?' Registrasi tetap ditutup. Periksa data dan pulihkan backup bila perlu.':' Tidak ada penggantian data aktif.')};
  } finally {rbInvalidate_();lock.releaseLock();}
}
// Evaluasi 28: ringkasan tab aktif, bukan arsip, hanya setelah autentikasi Reset Log.
function rbResetInfo_(p) {
  const auth=checkPwd_(p.h); if(!auth.ok)return auth;
  const lock=LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const src=rbSources_();
    const count=sh=>Math.max(0,sh.getLastRow()-1);
    return {ok:true,eventName:PropertiesService.getScriptProperties().getProperty('EVENT_NAME')||EVENT_DEFAULT,log:count(src.log),kit:count(src.kit),reg:count(src.reg)};
  } finally {lock.releaseLock();}
}
function rbReset_(p) {
  const auth=checkPwd_(p.h);if(!auth.ok)return auth;
  if(p.skipArchive!==undefined && typeof p.skipArchive!=='boolean')return {ok:false,error:'Pilihan arsip tidak valid.'};
  const skip=p.skipArchive===true;
  if(skip && p.confirmNoArchive!==true)return {ok:false,error:'Konfirmasi reset tanpa arsip diperlukan.'};
  const lock=LockService.getScriptLock();lock.waitLock(20000);let m=null,out,mutating=false;
  try {
    const src=rbSources_(), keys=['log','kit','reg'];
    if(!skip){m=rbSnapshot_(src,'Reset Log');rbValidate_(src,m);}
    else {keys.forEach(k=>{if(!src[k]||src[k].getLastRow()<1)throw new Error('Tab aktif tidak valid: '+k);});}
    rbClose_();mutating=true;
    keys.forEach(k=>rbClear_(src[k]));SpreadsheetApp.flush();
    if(keys.some(k=>src[k].getLastRow()>1))throw new Error('Verifikasi reset gagal.');
    rbAudit_({at:Date.now(),backup:m?m.id:null,status:skip?'reset_no_archive_ok':'reset_ok'});
    out=skip?{ok:true,noArchive:true,archived:0,kit:0,reg:{ok:true,archived:0,removedPeserta:0,removedMitra:0},semkit:{ok:false,skipped:true}}:{ok:true,noArchive:false,archived:m.refs.log.count,sheet:m.refs.log.name,kit:m.refs.kit.count,reg:{ok:true,archived:m.refs.reg.count,removedPeserta:0,removedMitra:0},backup:m.label};
  } catch(e){if(mutating)rbAudit_({at:Date.now(),backup:m?m.id:null,status:skip?'reset_no_archive_failed':'reset_failed',error:String(e)});return {ok:false,error:String(e)+(m?' | Arsip pemulihan: '+m.label+'. Jangan ulang reset sebelum memeriksa data.':mutating?' | Reset tanpa arsip mungkin baru selesai sebagian. Registrasi ditutup; periksa tab aktif sebelum melanjutkan.':' | Data aktif belum dikosongkan.')};}
  finally{rbInvalidate_();lock.releaseLock();}
  if(!skip)out.semkit=resetSemkit_(p.h); return out;
}

// Evaluasi 08: PIN hanya dibaca dari Script Properties; tidak dikirim ke klien.
function htmlAuth_(b) {
  const expected = PropertiesService.getScriptProperties().getProperty('PIN_HTML');
  const supplied = typeof b.pin === 'string' ? b.pin : '';
  if (!expected || !supplied || supplied.length > 128) return {ok:false,authenticated:false};
  const a = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, expected, Utilities.Charset.UTF_8);
  const c = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, supplied, Utilities.Charset.UTF_8);
  let diff = 0;
  for (let i=0;i<a.length;i++) diff |= a[i] ^ c[i];
  return {ok:diff===0,authenticated:diff===0};
}

// Evaluasi 38: hanya nomor satu peserta aktif; password diperiksa di server setiap permintaan.
function viewRegWa_(b) {
  const auth=checkPwd_(b.h,'LIHAT_PASSWORD'); if(!auth.ok)return auth;
  return registeredWa_(b);
}
function viewKitWa_(b){
  const auth=checkPin_(b.h); if(!auth.ok)return auth;
  return registeredWa_(b);
}
function registeredWa_(b){
  const kit=String(b.kit||''), kat=String(b.kat||''), identity=String(b.identity||'');
  if(!/^\d{3,}$/.test(kit)||!['Hadir','Eksternal','Mitra'].includes(kat)||!identity)return {ok:false,error:'Identitas registrasi tidak valid.'};
  const want=kat==='Hadir'?'Internal':kat;
  const sh=logSheet_(), n=sh.getLastRow()-1;
  const rows=n>0?sh.getRange(2,1,n,11).getDisplayValues():[];
  const row=rows.find(r=>isOk_(r[4])&&katN_(r[7])===want&&norm_(r[9])===norm_(kit)&&(want==='Internal'?norm_(r[1])===identity:String(r[8])===identity));
  if(!row)return {ok:false,error:'Registrasi aktif tidak ditemukan.'};
  const mask=String(row[10]||'').trim();
  const candidates=regRows_().filter(r=>katN_(r.kat)===want&&r.wa&&(want==='Internal'?r.id===identity:(waCode_(r.wa)===identity||(want==='Eksternal'&&r.id&&idCode_(r.id)===identity)))).map(r=>r.wa);
  if(want==='Mitra')mitraRows_().forEach(r=>{if(r.wa&&waCode_(r.wa)===identity)candidates.push(r.wa);});
  const wa=candidates.reverse().find(w=>/^08\d{8,11}$/.test(w)&&(!mask||maskWa_(w)===mask));
  if(!wa)return {ok:false,error:'Nomor WhatsApp lengkap tidak tersedia pada sumber data.'};
  return {ok:true,wa:wa};
}

// ==================================================
// PERFORMANCE DIAGNOSTIC CONFIGURATION
// ==================================================

// Mengaktifkan diagnostik
function enablePerfDebug() {
  const props = PropertiesService.getScriptProperties();

  props.setProperties({
    PERF_DEBUG: 'true',
    PERF_PERSIST: 'true'
  }, false);

  console.log('Performance diagnostic ENABLED');
  showPerfConfig();
}

// Menonaktifkan diagnostik
function disablePerfDebug() {
  const props = PropertiesService.getScriptProperties();

  props.setProperties({
    PERF_DEBUG: 'false',
    PERF_PERSIST: 'false'
  }, false);

  console.log('Performance diagnostic DISABLED');
  showPerfConfig();
}

// Menampilkan konfigurasi diagnostik
function showPerfConfig() {
  const props = PropertiesService.getScriptProperties();

  console.log('PERF_DEBUG = ' + props.getProperty('PERF_DEBUG'));
  console.log('PERF_PERSIST = ' + props.getProperty('PERF_PERSIST'));
  const all=props.getProperties(), now=Date.now();
  const count=Object.keys(all).filter(k=>k.indexOf(PERF_TRACE_PREFIX)===0).length;
  try {
    const session=JSON.parse(all[PERF_SESSION_KEY]||'null');
    const fmt=ms=>Utilities.formatDate(new Date(ms),TZ,'dd/MM/yyyy HH:mm:ss')+' WIB';
    if(session&&!Number.isFinite(session.until))throw new Error('Invalid session');
    const status=!session?'NONE':now<session.until?'ACTIVE':now<session.until+PERF_DRAIN_MS?'DRAINING':'DRAINED';
    console.log('Session status = '+status);
    console.log('Session started = '+(session&&Number.isFinite(session.startedAt)?fmt(session.startedAt):'-'));
    console.log('Session ends = '+(session?fmt(session.until):'-'));
    console.log('Drain ends = '+(session?fmt(session.until+PERF_DRAIN_MS):'-'));
    console.log('Clear allowed = '+(!session||now>=session.until+PERF_DRAIN_MS?'YES':'NO'));
    console.log('Trace records = '+count);
    console.log('Admitted = '+(session?session.used:0)+' / '+PERF_MAX_REQUESTS);
  }catch(e){console.log('Session status = UNKNOWN; Clear allowed = UNKNOWN; Trace records = '+count);}
}