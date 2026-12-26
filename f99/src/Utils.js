// ===== ฟังก์ชันช่วยที่ใช้ร่วมกันหลายไฟล์: รหัส, ข้อความ, วันที่, สถานะเปิด/ปิด, บันทึกการใช้งาน, แคช =====

// running number ภายใน execution เดียว — สุ่ม 4 หลักอย่างเดียวเคยเสี่ยง ID ชนกันใน batch (เช่น invRows หลายแถวในออเดอร์เดียว)
var __genIdSeq = 0;

function generateId_(prefix) {
  __genIdSeq++;
  return prefix + '-' + Utilities.formatDate(new Date(), "GMT+7", "yyMMdd") + '-' + Date.now() + '-' + __genIdSeq + '-' + Math.floor(100 + Math.random() * 900);
}

// กัน formula/CSV injection: ค่าที่ user พิมพ์เอง (ชื่อลูกค้า/หมายเหตุ/ชื่อพนักงานจอง ฯลฯ) เขียนลง Sheets ตรงๆ
// ถ้าขึ้นต้นด้วย = + - @ ตัว Sheets จะตีความเป็นสูตรทันทีตอน setValues (ไม่เกี่ยวกับ number format ของคอลัมน์)
// นำหน้าด้วย ' (single quote) บังคับให้เก็บเป็นข้อความเสมอ ตามคำแนะนำมาตรฐานของ Google/OWASP สำหรับ formula injection
function sanitizeSheetText_(value) {
  const s = (value === null || value === undefined) ? '' : value.toString();
  if (/^[=+\-@]/.test(s)) return "'" + s;
  return s;
}

// ===== ล็อกและเวลา (2026-12-24) =====
var LOCK_BUSY_MSG_ = "มีผู้ใช้งานพร้อมกันหลายคน ระบบยังบันทึกให้ไม่ได้ กรุณารอสักครู่แล้วกดใหม่ (ยังไม่มีการบันทึก)";

// ขอล็อกก่อนเขียนชีต — ทุกฟังก์ชันที่บันทึกข้อมูลเรียกตัวนี้แทน LockService ตรงๆ (รอไม่ไหว = ข้อความไทย)
// releaseLock() เขียนข้อมูลที่ค้างลงชีตให้เสร็จก่อนปล่อยล็อก (flush) — ไม่งั้นคนที่ต่อคิวอยู่อาจอ่านสต็อก/เลขใบจองเก่า
function writeLock_(waitMs) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(waitMs || 10000); } catch (e) { throw new Error(LOCK_BUSY_MSG_); }
  return { releaseLock: () => { try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); } } };
}

// ข้อความ error ที่ส่งให้หน้าเว็บ (ตัดคำว่า "Error:" ที่ JavaScript เติมให้)
function errMsg_(e) { return e.toString().replace(/^Error:\s*/, ''); }

// เวลาที่บันทึกลงชีต: ข้อความ ปี-เดือน-วัน ชั่วโมง:นาที:วินาที (เวลาไทย) เขียนลงเซลล์ข้อความเท่านั้น
// เดิมเขียนแบบ เดือน/วัน/ปี ชีตภาษาไทยจึงอ่านวันที่ 1-12 เป็น วัน/เดือน/ปี และเก็บเป็นวันที่ผิด
function nowText_() { return Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm:ss"); }

// เวลาที่บันทึกไว้ → มิลลิวินาที (อ่านไม่ได้ = NaN): แบบใหม่ ปี-เดือน-วัน, แบบเก่า เดือน/วัน/ปี (กติกาเดียวกับ window.app.savedTime ฝั่ง client)
// ส่งข้อความที่ชีตแสดง (getDisplayValues) เท่านั้น — เซลล์เก่าที่ชีตแปลงเป็นวันที่ไปแล้ว ค่าข้างในสลับวันกับเดือน แต่ข้อความยังเรียงแบบเดิม
function savedTimeMs_(text) {
  const m = /^'?(\d{1,4})[-\/](\d{1,2})[-\/](\d{1,4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?)?/i.exec(cellText_(text));
  if (!m) return NaN;
  const iso = m[1].length === 4, y = Number(iso ? m[1] : m[3]), mo = Number(iso ? m[2] : m[1]), d = Number(iso ? m[3] : m[2]);
  if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > 31) return NaN;
  let h = Number(m[4] || 0);
  if (/pm/i.test(m[7] || '') && h < 12) h += 12;
  if (/am/i.test(m[7] || '') && h === 12) h = 0;
  return Date.UTC(y, mo - 1, d, h - 7, Number(m[5] || 0), Number(m[6] || 0));
}

// ขยายแผ่นชีตให้พอกับแถว/คอลัมน์ที่จะเขียน (แผ่นที่เคยถูกลบแถวอาจเหลือที่ว่างไม่กี่แถว)
function growSheet_(sheet, rows, cols) {
  const r = sheet.getMaxRows(), c = sheet.getMaxColumns();
  if (rows > r) sheet.insertRowsAfter(r, rows - r);
  if (cols && cols > c) sheet.insertColumnsAfter(c, cols - c);
}

// ประวัติสต็อก: ทุกจุดที่ตัด/คืนสต็อกเขียนผ่านตัวนี้ — Timestamp (คอลัมน์ 2) และ SKU (คอลัมน์ 3) เป็นเซลล์ข้อความ
function appendInventoryLog_(sheet, rows) {
  if (!rows.length) return;
  const start = sheet.getLastRow() + 1;
  growSheet_(sheet, start + rows.length - 1);
  [1, 2].forEach(ci => skuAsText_(sheet, rows, start, ci));
  sheet.getRange(start, 1, rows.length, rows[0].length).setValues(rows);
}

function logAudit_(user, action, details) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("AuditLog");
  // user/action/details อาจมีข้อความจากผู้ใช้ (username ที่พิมพ์ตอน login, ชื่อ/ID ที่บันทึก) — กันขึ้นต้นด้วย = + - @ กลายเป็นสูตร
  if(sheet) sheet.appendRow([generateId_('LOG'), "'" + nowText_(), sanitizeSheetText_(user), sanitizeSheetText_(action), sanitizeSheetText_(details)]);
}

function cellText_(v) { return (v === null || v === undefined ? '' : v).toString().trim(); }

function todayThai_() { return Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd"); }

// SKU ต้องเป็นเซลล์ข้อความเสมอ (owner 2026-11-15) — ไม่งั้น Sheets แปลง SKU ตัวเลขล้วนเป็นตัวเลข (ตัด 0 นำหน้า, 1.23E+12) แล้วจับคู่ไม่ตรง
// เรียกก่อน setValues: ตั้ง format '@' ที่คอลัมน์ SKU ของช่วงที่จะเขียน และแปลงค่าในแถวเป็น string; colIdx = index (0-based) ของคอลัมน์ SKU ใน rows
function skuAsText_(sheet, rows, startRow, colIdx) {
  if (!sheet || !rows || !rows.length || colIdx === undefined || colIdx === null || colIdx < 0) return;
  rows.forEach(row => { if (row && row[colIdx] !== '' && row[colIdx] !== null && row[colIdx] !== undefined) row[colIdx] = String(row[colIdx]); });
  sheet.getRange(startRow, colIdx + 1, rows.length, 1).setNumberFormat('@');
}

// รูปแบบที่ Excel/Sheets ใช้แสดงเลขยาว (เช่น 8.65E+13, 1E+13) — ตัวเลขเดิมสูญหายไปแล้ว ห้ามรับเป็นรหัส
function isSciNotation_(v) { return /^[0-9]+(\.[0-9]+)?E\+[0-9]+$/i.test((v === null || v === undefined ? '' : v).toString().trim()); }

function newsStr_(v) { return (v === null || v === undefined) ? '' : String(v); }

// สถานะเปิด/ปิด ของ NewsCategories และ AutoPromotions — ค่าที่เก็บคือ 'เปิด'/'ปิด' (เหมือนตารางอื่น); ยังอ่านค่าเก่า Active/Inactive ได้
function statusOn_(v) { const t = newsStr_(v).trim().toLowerCase(); return t === 'เปิด' || t === 'active'; }

function statusOff_(v) { const t = newsStr_(v).trim().toLowerCase(); return t === 'ปิด' || t === 'inactive'; }

// ค่าจาก payload → 'เปิด'/'ปิด' (ว่าง = เปิด); ค่าอื่น = null (ไม่ถูกต้อง)
function statusFromInput_(v) {
  const t = newsStr_(v).trim();
  if (t === '') return 'เปิด';
  if (statusOn_(t)) return 'เปิด';
  if (statusOff_(t)) return 'ปิด';
  return null;
}

// แปลงค่าเก่า Active/Inactive ในคอลัมน์ที่กำหนดเป็น เปิด/ปิด (idempotent — เขียนเฉพาะเมื่อมีค่าที่ต้องแก้)
function migrateStatusColumn_(sheet, headerName) {
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function(h) { return String(h).trim(); });
  const ci = headers.indexOf(headerName);
  if (ci === -1) return 0;
  const rng = sheet.getRange(2, ci + 1, sheet.getLastRow() - 1, 1);
  const vals = rng.getValues();
  let changed = 0;
  vals.forEach(function(r) {
    const t = newsStr_(r[0]).trim();
    if (t.toLowerCase() === 'active') { r[0] = 'เปิด'; changed++; }
    else if (t.toLowerCase() === 'inactive') { r[0] = 'ปิด'; changed++; }
  });
  if (changed > 0) rng.setValues(vals);
  return changed;
}

// ล้างแคชตารางทั้งหมด (Admin) — ใช้หลังแก้ชีตตรงๆ เพื่อให้ POS เห็นข้อมูลล่าสุดทันที ไม่ต้องรอแคช 6 ชั่วโมง
function clearAllCaches_(secureUser) {
  const tables = Object.keys(TABLES_).filter(isCachedTable_);
  // LOGIN_FAIL_ALL = ปลดการพักล็อกอินทั้งระบบ (doLogin_) ด้วยปุ่มเดียวกัน
  CacheService.getScriptCache().removeAll(tables.map(t => "TABLE_" + t).concat([LOGIN_GLOBAL_KEY_, ROUND_NEXT_KEY_]));
  logAudit_(secureUser.Username, "CLEAR_CACHE", "ล้างแคชข้อมูล: " + tables.join(', ') + " + ปลดการพักล็อกอิน");
  return { status: 'success', cleared: tables.length };
}
