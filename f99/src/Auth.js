// ===== ความปลอดภัย: รหัสผ่าน, token, เข้าสู่ระบบ, เปลี่ยน/รีเซ็ตรหัสผ่าน =====

// ===== รหัสผ่าน (2026-11-17) =====
// รูปแบบที่เก็บในชีต Members: v2$<จำนวนรอบ>$<salt สุ่มต่อผู้ใช้ 32 hex>$<PBKDF2-HMAC-SHA256 64 hex>
// รูปแบบเก่ายังตรวจได้ (SHA-256 + salt คงที่, SHA-256 ไม่มี salt, plain text) และถูกแปลงเป็น v2 อัตโนมัติตอน login สำเร็จ (doLogin_)
// จำนวนรอบเก็บอยู่ในค่าที่บันทึก จึงปรับ PW_V2_ROUNDS_ ได้โดยรหัสเดิมยังใช้ได้ — GAS ไม่มี PBKDF2 ในตัว ต้องวน HMAC เอง
// ทุกรอบคือการเรียก Utilities 1 ครั้ง (ช้ากว่าโค้ดปกติมาก) จึงตั้งรอบไว้ไม่สูง; เปลี่ยนค่านี้แล้วต้องจับเวลา login บนเว็บจริง
var PW_V2_ROUNDS_ = 2000;
var PW_V2_MAX_ROUNDS_ = 200000;
var PW_MIN_LENGTH_ = 8;
var PW_V2_RE_ = /^v2\$([0-9]{1,6})\$([a-f0-9]{32})\$([a-f0-9]{64})$/;

function bytesToHex_(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) { const v = bytes[i] < 0 ? bytes[i] + 256 : bytes[i]; hex += (v < 16 ? '0' : '') + v.toString(16); }
  return hex;
}

function sha256Hex_(text) { return bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text)); }

// รูปแบบเก่า — ใช้ตรวจรหัสที่ยังไม่ถูกแปลงเท่านั้น ห้ามใช้สร้างรหัสใหม่
function legacyHashPassword_(password) { return sha256Hex_(password + "Mpos2026!@#"); }

// PBKDF2-HMAC-SHA256 บล็อกเดียว (32 ไบต์) — ผลตรงกับ crypto.pbkdf2Sync(password, salt, rounds, 32, 'sha256') (มีเทสต์เทียบ)
function pbkdf2Hex_(password, salt, rounds) {
  const key = Array.prototype.slice.call(Utilities.newBlob(String(password)).getBytes());
  const first = Array.prototype.slice.call(Utilities.newBlob(String(salt)).getBytes()).concat([0, 0, 0, 1]);
  let u = Utilities.computeHmacSha256Signature(first, key);
  const out = Array.prototype.slice.call(u);
  for (let i = 1; i < rounds; i++) {
    u = Utilities.computeHmacSha256Signature(u, key);
    for (let j = 0; j < out.length; j++) out[j] ^= u[j];
  }
  return bytesToHex_(out);
}

function hashPassword_(password) {
  const salt = Utilities.getUuid().replace(/-/g, '').toLowerCase();
  return 'v2$' + PW_V2_ROUNDS_ + '$' + salt + '$' + pbkdf2Hex_(password, salt, PW_V2_ROUNDS_);
}

// ตรวจรหัสผ่านกับค่าที่เก็บไว้ทุกรูปแบบ — คืน { ok, legacy } (legacy = ผ่านด้วยรูปแบบเก่า ควรแปลงเป็น v2)
// ค่าที่เก็บซึ่งหน้าตาเป็น hash จะไม่ถูกเทียบแบบ plain text เด็ดขาด (ไม่งั้นคนที่ได้ hash ไปจะใช้ hash นั้นเป็นรหัสผ่านได้เลย)
function checkPassword_(password, stored) {
  const pw = (password === null || password === undefined) ? '' : String(password);
  const st = (stored === null || stored === undefined) ? '' : String(stored);
  if (!pw || !st) return { ok: false, legacy: false };
  const m = PW_V2_RE_.exec(st);
  if (m) {
    const rounds = parseInt(m[1], 10);
    if (rounds < 1 || rounds > PW_V2_MAX_ROUNDS_) return { ok: false, legacy: false };
    return { ok: timingSafeEqual_(pbkdf2Hex_(pw, m[2], rounds), m[3]), legacy: false };
  }
  if (/^[a-f0-9]{64}$/i.test(st)) {
    const low = st.toLowerCase();
    const a = timingSafeEqual_(legacyHashPassword_(pw), low), b = timingSafeEqual_(sha256Hex_(pw), low);
    return { ok: a || b, legacy: true };
  }
  return { ok: timingSafeEqual_(pw, st), legacy: true };
}

// ลายนิ้วมือของรหัสผ่านปัจจุบัน (HMAC ด้วยคีย์ลับ — ไม่เปิดเผยอะไรเกี่ยวกับ hash) ฝังใน token เป็น pv
// เปลี่ยน/รีเซ็ตรหัสผ่านเมื่อไร ค่านี้เปลี่ยน token เดิมทุกใบของผู้ใช้นั้นใช้ไม่ได้ทันที (tokenMatchesUser_)
function passwordStamp_(stored) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('pw:' + String(stored === null || stored === undefined ? '' : stored), getSecretKey_())).slice(0, 16);
}

function tokenMatchesUser_(tokenPayload, member) {
  if (!tokenPayload || !member || !tokenPayload.pv) return false;
  return timingSafeEqual_(tokenPayload.pv, passwordStamp_(member.Password));
}

// คีย์ลับสำหรับเซ็น token — สร้างอัตโนมัติครั้งแรกและเก็บใน Script Properties (MPOS_SECRET_KEY)
// ห้ามใช้ค่าคงที่ในซอร์สโค้ดเป็น fallback มิฉะนั้นผู้อื่นสามารถปลอม token ได้
function getSecretKey_() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('MPOS_SECRET_KEY');
  if (!key) {
    key = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('MPOS_SECRET_KEY', key);
  }
  return key;
}

// storedPassword = ค่าในคอลัมน์ Password ของผู้ใช้ ณ ตอนออก token (ใช้ทำ pv — ดู passwordStamp_)
function generateToken_(username, storedPassword) {
  // อายุ token 30 วัน (เดิม 24 ชม. — เจ้าของระบบขอให้อยู่ในระบบนานขึ้น ไม่ต้อง login ทุกวัน, 2026-07-10)
  const payloadStr = JSON.stringify({ Username: username, exp: Date.now() + 1000 * 60 * 60 * 24 * 30, pv: passwordStamp_(storedPassword) });
  const payloadB64 = Utilities.base64EncodeWebSafe(Utilities.newBlob(payloadStr).getBytes());
  const signature = Utilities.computeHmacSha256Signature(payloadB64, getSecretKey_());
  const signatureB64 = Utilities.base64EncodeWebSafe(signature);
  return payloadB64 + "." + signatureB64;
}

// เทียบ string แบบ constant-time — กัน timing attack เดา signature ทีละตัวอักษร
function timingSafeEqual_(a, b) {
  const aStr = String(a);
  const bStr = String(b);
  if (aStr.length !== bStr.length) return false;
  let diff = 0;
  for (let i = 0; i < aStr.length; i++) {
    diff |= aStr.charCodeAt(i) ^ bStr.charCodeAt(i);
  }
  return diff === 0;
}

function verifyToken_(token) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const expectedSig = Utilities.computeHmacSha256Signature(parts[0], getSecretKey_());
  const expectedSigB64 = Utilities.base64EncodeWebSafe(expectedSig);
  if (!timingSafeEqual_(expectedSigB64, parts[1])) return null;
  
  const payloadStr = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString();
  const payload = JSON.parse(payloadStr);
  if (Date.now() > payload.exp) return null;
  return payload;
}

function deobfuscate_(encoded) {
  if (!encoded) return "";
  // Check if it's already plain text (e.g. contains only digits/dashes and length <= 15)
  if (/^[\d\-+()\s]+$/.test(encoded)) return encoded;
  // เลข Passport ที่มีตัวอักษร (เช่น AB123456) ก็ "ถอดรหัส" ได้แต่ผลเป็นขยะ — ใช้ผลที่ถอดเฉพาะเมื่อหน้าตาเป็นเบอร์/เลขบัตรจริง
  try {
    const plain = Utilities.newBlob(Utilities.base64DecodeWebSafe(encoded)).getDataAsString();
    return /^[A-Za-z0-9\-+() ]+$/.test(plain) && plain.replace(/\D/g, '').length >= 5 ? plain : encoded;
  } catch(e) {
    return encoded;
  }
}

function looksLikePasswordHash_(value) {
  const v = (value || '').toString().trim();
  return /^[a-f0-9]{64}$/i.test(v) || PW_V2_RE_.test(v);
}

// บทบาทที่ระบบรู้จัก (2026-12-27): ในชีตพิมพ์ "sales" หรือมีเว้นวรรค = บทบาทนั้น; คำอื่นหรือว่าง = '' ซึ่งเข้าใช้งานไม่ได้
// ข้อห้ามในโค้ดเทียบตรงตัว (Role === 'Sales') — ก่อนมีตัวนี้ คนที่บทบาทสะกดไม่ตรงจึงหลุดข้อห้ามของ Sales ทั้งหมด
function roleOf_(v) {
  const r = cellText_(v).toLowerCase();
  return ROLES_ALL_.find(x => x.toLowerCase() === r) || '';
}

function doLogin_(username, password, ss) {
  const sheet = ss.getSheetByName("Members");
  if(!sheet) return { status: 'error', message: 'กรุณากด Auto Setup ก่อน' };

  // Rate limit กัน brute-force: นับครั้งที่พลาดต่อ username เกิน 5 ครั้งใน 5 นาที → ปฏิเสธชั่วคราว
  const rlCache = CacheService.getScriptCache();
  const rlKey = 'LOGIN_FAIL_' + username;
  const failCount = parseInt(rlCache.get(rlKey) || '0', 10);
  if (failCount >= 5) {
    return { status: 'error', message: 'พยายามเข้าสู่ระบบผิดพลาดเกินกำหนด กรุณารอ 5 นาทีแล้วลองใหม่' };
  }
  // ตัวนับรวมทั้งระบบ (owner 2026-12-19): การเดารหัสไล่หลาย username ไม่ติดตัวนับรายคน —
  // ผิดรวม LOGIN_GLOBAL_MAX_ ครั้งภายใน LOGIN_GLOBAL_TTL_ วินาที (นับจากครั้งที่ผิดล่าสุด) = พักการล็อกอินใหม่ทุกบัญชี
  // คนที่ล็อกอินค้างอยู่ใช้งานต่อได้ (token ไม่ถูกตรวจที่นี่) และ Admin ที่ล็อกอินอยู่ปลดได้ด้วยปุ่มล้างแคช (clearAllCaches_)
  const globalFails = parseInt(rlCache.get(LOGIN_GLOBAL_KEY_) || '0', 10);
  if (globalFails >= LOGIN_GLOBAL_MAX_) {
    return { status: 'error', message: 'ระบบพักการเข้าสู่ระบบชั่วคราว เนื่องจากมีการใส่รหัสผ่านผิดจำนวนมาก กรุณาลองใหม่ในอีก 10 นาที หรือติดต่อผู้ดูแลระบบ' };
  }

  const data = getTableDataAsJson_(sheet);
  let user = null, legacyFormat = false;
  const candidates = data.filter(u => u.Username === username);
  for (let i = 0; i < candidates.length && !user; i++) {
    const c = checkPassword_(password, candidates[i].Password);
    if (c.ok) { user = candidates[i]; legacyFormat = c.legacy; }
  }
  // ไม่มี username นี้ — ยังคำนวณ 1 รอบเต็ม เพื่อไม่ให้เวลาตอบบอกว่า username มีอยู่จริงหรือไม่
  if (!candidates.length && password) pbkdf2Hex_(String(password), '00000000000000000000000000000000', PW_V2_ROUNDS_);

  // รหัสที่ยังเก็บแบบเก่า (SHA-256 รอบเดียว / plain text) → แปลงเป็น v2 ทันทีที่ login ผ่าน (พลาด lock = ข้ามไปก่อน รอบหน้าค่อยแปลง)
  if (user && legacyFormat) {
    const upLock = LockService.getScriptLock();
    let locked = false;
    try { locked = upLock.tryLock(5000); } catch (e) { locked = false; }
    if (locked) {
      try {
        const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(h => h.toString().trim());
        const pwCol = headers.indexOf('Password'), userCol = headers.indexOf('Username');
        const rowNo = user._rowIndex;
        // ยืนยันว่าแถวยังเป็นของผู้ใช้คนเดิมและค่าเดิม (กันแถวเลื่อนระหว่างอ่านกับเขียน)
        if (pwCol > -1 && userCol > -1 && rowNo >= 2 && rowNo <= sheet.getLastRow()) {
          const cur = sheet.getRange(rowNo, 1, 1, headers.length).getDisplayValues()[0];
          if (cur[userCol] === username && cur[pwCol] === user.Password) {
            const upgraded = hashPassword_(String(password));
            sheet.getRange(rowNo, pwCol + 1).setNumberFormat('@').setValue(upgraded);
            user.Password = upgraded;
          }
        }
      } finally { upLock.releaseLock(); }
    }
  }

  if (user) {
    rlCache.remove(rlKey); // login สำเร็จ — ล้างตัวนับ
    user.Role = roleOf_(user.Role);
    if (!user.Role) return { status: 'error', message: 'บัญชีนี้ยังไม่ได้ตั้งบทบาทให้ถูกต้อง กรุณาแจ้งผู้ดูแลระบบให้ตั้งบทบาทเป็น Admin, Manager หรือ Sales' };
    const storedPassword = user.Password;
    delete user.Password;
    if (user['Branch Code'] !== 'ALL') {
      const branches = getTableDataAsJson_(ss.getSheetByName("Branches"));
      const bInfo = branches.find(b => b['Branch Code'] === user['Branch Code']);
      user.Channel = bInfo ? bInfo.Channel : 'Unknown';
      user['Branch Name'] = bInfo ? bInfo['Branch Name'] : 'Unknown Branch';
    } else {
      user.Channel = 'ALL';
      user['Branch Name'] = 'ALL Branches';
    }
    user.Token = generateToken_(user.Username, storedPassword);
    logAudit_(user.Username, "LOGIN", "System Login");
    return { status: 'success', user: user };
  }
  rlCache.put(rlKey, String(failCount + 1), 300); // นับ fail — หมดอายุเอง 5 นาที
  rlCache.put(LOGIN_GLOBAL_KEY_, String(globalFails + 1), LOGIN_GLOBAL_TTL_);
  return { status: 'error', message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' };
}

var LOGIN_GLOBAL_KEY_ = 'LOGIN_FAIL_ALL';
var LOGIN_GLOBAL_MAX_ = 150; // ร้านมีราว 250 สาขา (เดิม 30 — เช้าวันเปิดรอบใส่ผิดรวมกันถึงได้ง่าย)
var LOGIN_GLOBAL_TTL_ = 600;

function changePassword_(payload, secureUser, ss) {
  const lock = writeLock_();
  try {
    const oldPassword = (payload.oldPassword || '').toString();
    const newPassword = (payload.newPassword || '').toString();
    if (!oldPassword || !newPassword) throw new Error("กรุณากรอกรหัสผ่านให้ครบถ้วน");
    if (newPassword.length < PW_MIN_LENGTH_) throw new Error("รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย " + PW_MIN_LENGTH_ + " ตัวอักษร");
    if (newPassword.length > 100) throw new Error("รหัสผ่านใหม่ยาวเกินไป (ไม่เกิน 100 ตัวอักษร)");

    const sheet = ss.getSheetByName("Members");
    const data = sheet.getDataRange().getValues();
    const headers = data[0];
    const userCol = headers.indexOf('Username');
    const pwCol = headers.indexOf('Password');
    let rowIndex = -1;
    for (let i = 1; i < data.length; i++) {
      if (data[i][userCol] === secureUser.Username) { rowIndex = i + 1; break; }
    }
    if (rowIndex === -1) throw new Error("ไม่พบบัญชีผู้ใช้");

    const storedHash = data[rowIndex - 1][pwCol];
    // ตรวจรหัสเดิมได้ทุกรูปแบบที่เก็บไว้ (v2 / แบบเก่า) — กติกาเดียวกับ doLogin_
    if (!checkPassword_(oldPassword, storedHash).ok) {
      throw new Error("รหัสผ่านเดิมไม่ถูกต้อง");
    }

    const newHash = hashPassword_(newPassword);
    sheet.getRange(rowIndex, pwCol + 1).setNumberFormat('@').setValue(newHash);
    logAudit_(secureUser.Username, "CHANGE_PASSWORD", "Changed own password");
    // token เดิมทุกใบของผู้ใช้นี้หมดสภาพแล้ว — ส่ง token ใหม่ให้หน้าที่กำลังใช้อยู่ทำงานต่อได้ (เครื่องอื่นต้อง login ใหม่)
    return { status: 'success', token: generateToken_(secureUser.Username, newHash) };
  } catch (e) {
    return { status: 'error', message: errMsg_(e) };
  } finally {
    lock.releaseLock();
  }
}

// ===== รีเซ็ตรหัสผ่านฉุกเฉิน (เจ้าของโปรเจกต์ Apps Script เท่านั้น) =====
// ใช้เมื่อลืมรหัสผ่านและไม่มี Admin คนอื่น: ตั้ง Script Properties 3 ค่า (Project Settings → Script properties)
//   MPOS_RESET_ENABLE = true, MPOS_RESET_USERNAME = <username>, MPOS_RESET_PASSWORD = <รหัสใหม่ อย่างน้อย 8 ตัว>
// แล้วรันฟังก์ชันนี้จาก Apps Script editor (Run) — ฟังก์ชันล้างค่าทั้ง 3 ตัวทุกครั้งที่ทำงาน (สำเร็จหรือไม่ก็ตาม) ไม่ทิ้งรหัสผ่านไว้
// ไม่มี property MPOS_RESET_ENABLE = true จะไม่ทำอะไรเลย (ฟังก์ชันนี้ถูกเรียกจากหน้าเว็บได้ในทางเทคนิค จึงต้องมีประตูนี้); ไม่คืนรหัสผ่านในผลลัพธ์
function resetMemberPasswordFromProperties() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('MPOS_RESET_ENABLE') !== 'true') throw new Error('ไม่ได้เปิดใช้งาน: ตั้ง Script property MPOS_RESET_ENABLE = true ก่อน (ดูคอมเมนต์ของฟังก์ชัน)');
  const lock = writeLock_();
  try {
    const username = (props.getProperty('MPOS_RESET_USERNAME') || '').toString().trim();
    const password = (props.getProperty('MPOS_RESET_PASSWORD') || '').toString();
    if (!username) throw new Error('ไม่ได้ตั้ง MPOS_RESET_USERNAME');
    if (password.length < 8 || password.length > 100) throw new Error('MPOS_RESET_PASSWORD ต้องยาว 8-100 ตัวอักษร');
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName('Members');
    if (!sheet || sheet.getLastRow() < 2) throw new Error('ไม่พบชีต Members หรือยังไม่มีสมาชิก');
    const data = sheet.getDataRange().getDisplayValues();
    const headers = data[0].map(h => h.toString().trim());
    const uCol = headers.indexOf('Username'), pCol = headers.indexOf('Password');
    if (uCol === -1 || pCol === -1) throw new Error('โครงสร้างชีต Members ไม่ถูกต้อง');
    let row = -1;
    for (let i = 1; i < data.length; i++) { if ((data[i][uCol] || '').toString().trim() === username) { row = i + 1; break; } }
    if (row === -1) throw new Error("ไม่พบ Username '" + username + "' ในชีต Members (ตัวพิมพ์เล็ก/ใหญ่ต้องตรง)");
    sheet.getRange(row, pCol + 1).setNumberFormat('@').setValue(hashPassword_(password));
    CacheService.getScriptCache().remove('LOGIN_FAIL_' + username); // ปลดล็อกการล็อกอินผิดเกินกำหนดของ user นี้
    logAudit_('SCRIPT_OWNER', 'RESET_PASSWORD', "Password reset for '" + username + "' via script properties");
    return "รีเซ็ตรหัสผ่านของ '" + username + "' แล้ว — ล็อกอินด้วยรหัสใหม่ได้ทันที (แนะนำให้เปลี่ยนรหัสอีกครั้งหลังเข้าระบบ)";
  } finally {
    ['MPOS_RESET_ENABLE', 'MPOS_RESET_USERNAME', 'MPOS_RESET_PASSWORD'].forEach(function(k) { props.deleteProperty(k); });
    lock.releaseLock();
  }
}
