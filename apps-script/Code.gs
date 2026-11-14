/**
 * Code.gs — Titik masuk Web App (doGet/doPost) dan router API.
 *
 * Pola komunikasi dari frontend (Vercel):
 *   fetch(WEB_APP_URL, { method: 'POST', body: JSON.stringify({ action, payload }),
 *                        headers: { 'Content-Type': 'text/plain;charset=utf-8' } })
 * Content-Type text/plain menjadikannya "simple request" sehingga browser tidak
 * mengirim preflight OPTIONS (yang tidak didukung Apps Script). Apps Script membalas
 * dengan redirect 302 ke script.googleusercontent.com yang diikuti otomatis oleh fetch
 * dan mengizinkan CORS untuk deployment "Anyone".
 *
 * Bentuk respons: { ok: true, data, serverTime } atau
 *                 { ok: false, code, message, retryable, extra?, serverTime }
 */

function routes_() {
  return {
    // Publik (siswa)
    ping: apiPing_,
    bootstrap: apiBootstrap_,
    students: apiStudents_,
    checkAccess: apiCheckAccess_,
    startExam: apiStartExam_,
    syncSession: apiSyncSession_,
    submitExam: apiSubmitExam_,
    // Admin (semua memanggil requireAdmin_ kecuali login)
    adminLogin: apiAdminLogin_,
    adminLogout: apiAdminLogout_,
    adminMe: apiAdminMe_,
    adminChangePassword: apiAdminChangePassword_,
    adminDashboard: apiAdminDashboard_,
    adminMonitor: apiAdminMonitor_,
    adminGetSettings: apiAdminGetSettings_,
    adminSaveSettings: apiAdminSaveSettings_,
    adminGetAnswerKey: apiAdminGetAnswerKey_,
    adminSaveAnswerKey: apiAdminSaveAnswerKey_,
    adminSaveSchedule: apiAdminSaveSchedule_,
    adminListPermits: apiAdminListPermits_,
    adminGrantPermits: apiAdminGrantPermits_,
    adminRevokePermit: apiAdminRevokePermit_,
    adminReleaseDevice: apiAdminReleaseDevice_,
    adminCancelSession: apiAdminCancelSession_,
    adminRefreshCache: apiAdminRefreshCache_,
    adminAuditLog: apiAdminAuditLog_,
  };
}

function doGet() {
  return jsonOut_({ ok: true, data: apiPing_(), serverTime: Date.now() });
}

function doPost(e) {
  let action = '';
  try {
    const raw = (e && e.postData && e.postData.contents) || '';
    if (!raw) fail_('BAD_REQUEST', 'Permintaan kosong.');
    if (raw.length > LIMITS.MAX_PAYLOAD_CHARS) fail_('PAYLOAD_TOO_LARGE', 'Ukuran permintaan terlalu besar.');
    let req;
    try {
      req = JSON.parse(raw);
    } catch (err) {
      fail_('BAD_REQUEST', 'Format permintaan tidak valid.');
    }
    action = String((req && req.action) || '');
    const routes = routes_();
    if (!Object.prototype.hasOwnProperty.call(routes, action)) fail_('UNKNOWN_ACTION', 'Aksi tidak dikenal.');
    const payload = req.payload && typeof req.payload === 'object' ? req.payload : {};
    const data = routes[action](payload);
    return jsonOut_({ ok: true, data: data, serverTime: Date.now() });
  } catch (err) {
    return jsonOut_(errorBody_(err, action));
  }
}

function errorBody_(err, action) {
  if (err instanceof AppError) {
    const body = { ok: false, code: err.code, message: err.message, retryable: err.retryable, serverTime: Date.now() };
    if (err.extra) body.extra = err.extra;
    return body;
  }
  const msg = String((err && err.message) || err);
  console.error('[' + action + '] ' + msg + (err && err.stack ? '\n' + err.stack : ''));
  const busy = /too many|timed out|timeout|try again|Service|Lock|quota|rate/i.test(msg);
  return {
    ok: false,
    code: busy ? 'SERVER_BUSY' : 'INTERNAL_ERROR',
    message: busy
      ? 'Server sedang sibuk. Sistem akan mencoba kembali secara otomatis.'
      : 'Terjadi kesalahan pada server. Silakan coba lagi atau hubungi guru pengawas.',
    retryable: busy,
    serverTime: Date.now(),
  };
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
