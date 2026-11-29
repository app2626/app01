// Authentication: hashed passwords + server-side sessions kept in ScriptCache.

// DEV (ผู้พัฒนา) = full control incl. system config; ADMIN (แอดมิน) = appointed to run the data and the
// บัญชี / พนักงาน accounts; ACC (บัญชี) = workflow + พนักงาน accounts; STAFF (พนักงาน) = own branches.
var ROLES = { DEV: 'ผู้พัฒนา', ADMIN: 'แอดมิน', ACC: 'บัญชี', STAFF: 'พนักงาน' };
var SESSION_TTL_ = 21600;      // 6 h (CacheService maximum)
var LOGIN_MAX_FAILS_ = 5;
var LOGIN_LOCK_TTL_ = 900;     // 15 min
var HASH_ROUNDS_ = 1000;

function toHex_(bytes) {
  return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

/** "sha256$<salt>$<hex>" — salted, iterated SHA-256. */
function hashPassword_(plain, salt) {
  salt = salt || Utilities.getUuid();
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + String(plain), Utilities.Charset.UTF_8);
  for (var i = 1; i < HASH_ROUNDS_; i++) {
    digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, digest);
  }
  return 'sha256$' + salt + '$' + toHex_(digest);
}

/** Short fingerprint of the stored password cell; changes whenever the password changes. */
function passwordVersion_(stored) {
  return String(stored || '').slice(-12);
}

/** Stored values without the sha256$ prefix are legacy plaintext. */
function verifyPassword_(plain, stored) {
  stored = String(stored || '');
  if (stored.indexOf('sha256$') !== 0) return stored !== '' && stored === String(plain);
  var salt = stored.split('$')[1];
  return hashPassword_(plain, salt) === stored;
}

/**
 * The original app treated a blank role cell as แอดมิน. Keep that only while no row names แอดมิน
 * explicitly, so an existing owner is not locked out; once a real แอดมิน exists, blank means พนักงาน.
 */
function normalizeRole_(role, hasExplicitAdmin) {
  role = String(role || '').trim();
  if (role === ROLES.DEV || role === ROLES.ADMIN || role === ROLES.ACC || role === ROLES.STAFF) return role;
  return (role === '' && !hasExplicitAdmin) ? ROLES.ADMIN : ROLES.STAFF;
}

function hasExplicitAdmin_(rows) {
  return rows.some(function (r) { var v = String(r[3] || '').trim(); return v === ROLES.ADMIN || v === ROLES.DEV; });
}

function hasExplicitDev_(rows) {
  return rows.some(function (r) { return String(r[3] || '').trim() === ROLES.DEV; });
}

/**
 * Role used for permissions. ผู้พัฒนา was added after แอดมิน accounts already existed: while no row
 * says ผู้พัฒนา, every แอดมิน keeps full rights (acts as ผู้พัฒนา) so nobody loses access to the
 * config. Once a row names ผู้พัฒนา, the other แอดมิน rows become appointed แอดมิน.
 */
function effectiveRole_(storedRole, explicitDev) {
  return (storedRole === ROLES.ADMIN && !explicitDev) ? ROLES.DEV : storedRole;
}

/** Admin sheet rows as objects; rowNum is the 1-based sheet row. */
function readUsers_() {
  var sheet = SpreadsheetApp.getActive().getSheetByName('Admin');
  if (!sheet || sheet.getLastRow() < 2) return [];
  // old Admin sheets can be only 4 columns wide; getRange past the grid throws in real GAS
  var width = Math.min(ADMIN_HEADERS.length, sheet.getMaxColumns());
  var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getDisplayValues();
  var users = [];
  var explicitAdmin = hasExplicitAdmin_(data);
  var explicitDev = hasExplicitDev_(data);
  data.forEach(function (r, i) {
    var username = String(r[0]).trim();
    var stored = normalizeRole_(r[3], explicitAdmin);
    // role = effective (permissions); storedRole = what the cell says (shown and kept on edit)
    if (username) users.push({ rowNum: i + 2, username: username, password: r[1], name: String(r[2]).trim(),
      role: effectiveRole_(stored, explicitDev), storedRole: stored,
      email: String(r[4] || '').trim(), phone: String(r[5] || '').trim(), branch: String(r[6] || '').trim(), status: String(r[7] || '').trim() });
  });
  return users;
}

/**
 * Branch scope of a session user: null = every branch (แอดมิน, บัญชี); otherwise the พนักงาน's
 * registered branches (possibly empty, which means no data and no submitting until an admin sets one).
 */
function branchScope_(user) {
  if (user.role !== ROLES.STAFF) return null;
  return String(user.branch || '').split(',').map(function (b) { return b.trim(); }).filter(function (b) { return b !== ''; });
}

function inScope_(scope, branch) {
  return scope === null || scope.indexOf(String(branch == null ? '' : branch).trim()) >= 0;
}

/** Only a blank (legacy) or ใช้งาน status may log in. */
function isActiveUser_(user) {
  return user.status === '' || user.status === ACCOUNT_STATUS.ACTIVE;
}

function findUser_(username) {
  username = String(username || '').trim();
  return readUsers_().filter(function (u) { return u.username === username; })[0] || null;
}

/** Public. Returns {token,name,role} or null. */
function login(username, pwd) {
  username = String(username || '').trim();
  var cache = CacheService.getScriptCache();
  var failKey = 'fail_' + username;
  var fails = Number(cache.get(failKey) || 0);
  if (fails >= LOGIN_MAX_FAILS_) throw new Error('พยายามเข้าสู่ระบบผิดหลายครั้ง กรุณารอ 15 นาที');

  var user = findUser_(username);
  if (!user || !verifyPassword_(pwd, user.password)) {
    cache.put(failKey, String(fails + 1), LOGIN_LOCK_TTL_);
    return null;
  }
  cache.remove(failKey);
  // checked only after the password matches, so a stranger cannot probe which IDs are pending
  if (!isActiveUser_(user)) {
    throw new Error(user.status === ACCOUNT_STATUS.BLOCKED
      ? 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อแอดมิน'
      : 'บัญชีของคุณรอแอดมินอนุมัติ กรุณาติดต่อผู้ดูแลระบบ');
  }

  var stored = String(user.password);
  if (stored.indexOf('sha256$') !== 0) {
    stored = hashPassword_(pwd);
    SpreadsheetApp.getActive().getSheetByName('Admin').getRange(user.rowNum, 2).setValue(stored);
  }

  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  cache.put('sess_' + token, JSON.stringify({ username: user.username, pv: passwordVersion_(stored) }), SESSION_TTL_);
  return { token: token, name: user.name, role: user.role };
}

/** Public. */
function logout(token) {
  if (token) CacheService.getScriptCache().remove('sess_' + token);
  return true;
}

/**
 * Throws AUTH_REQUIRED (no/expired session or user removed) or FORBIDDEN (role not allowed).
 * Name and role are re-read from the Admin sheet on every call so changes apply immediately.
 */
function requireSession_(token, roles) {
  if (!token || typeof token !== 'string') throw new Error('AUTH_REQUIRED');
  var cache = CacheService.getScriptCache();
  var raw = cache.get('sess_' + token);
  if (!raw) throw new Error('AUTH_REQUIRED');
  var sess = JSON.parse(raw);
  var user = findUser_(sess.username);
  // pv: a password change (reset by email or by an admin) ends every older session of that user.
  // Sessions created before pv existed have none and stay valid until they expire.
  if (!user || !isActiveUser_(user) || (sess.pv && sess.pv !== passwordVersion_(user.password))) {
    cache.remove('sess_' + token);
    throw new Error('AUTH_REQUIRED');
  }
  cache.put('sess_' + token, raw, SESSION_TTL_);
  if (roles && roles.indexOf(user.role) < 0) throw new Error('FORBIDDEN');
  return { username: user.username, name: user.name, role: user.role, phone: user.phone, branch: user.branch };
}
