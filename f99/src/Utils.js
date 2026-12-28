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
// เว้นวรรคก่อน = ก็กันด้วย: Google ไม่ได้ระบุไว้ว่าตัดเว้นวรรคนำหน้าก่อนตีความหรือไม่
function sanitizeSheetText_(value) {
  const s = (value === null || value === undefined) ? '' : value.toString();
  if (/^(\s*=|[+\-@])/.test(s)) return "'" + s;
  return s;
}

// ค่าที่อ่านจากชีตแล้วเขียนกลับ (2026-12-27): ' ที่กันสูตรไว้ไม่ถูกอ่านกลับมาด้วย เขียนซ้ำตรงๆ ข้อความจึงกลายเป็นสูตรที่ทำงานจริง — ต้องใส่คืนทุกครั้ง
// ตัวเลขและวันที่คงชนิดเดิม; textCell = เซลล์ข้อความ (@) ซึ่งเก็บ ' ไว้ให้เห็น จึงใส่เฉพาะที่ขึ้นต้นด้วย = (เบอร์ +66 ต้องไม่มี ' โผล่มา)
function keepText_(v, textCell) {
  if (typeof v !== 'string') return v;
  return textCell && !/^\s*=/.test(v) ? v : sanitizeSheetText_(v);
}

// ===== ล็อกและเวลา (2026-12-24) =====
var LOCK_BUSY_MSG_ = "มีผู้ใช้งานพร้อมกันหลายคน ระบบยังบันทึกให้ไม่ได้ กรุณารอสักครู่แล้วกดใหม่ (ยังไม่มีการบันทึก)";

// ขอล็อกก่อนเขียนชีต — ทุกฟังก์ชันที่บันทึกข้อมูลเรียกตัวนี้แทน LockService ตรงๆ (รอไม่ไหว = ข้อความไทย)
// releaseLock() เขียนข้อมูลที่ค้างลงชีตให้เสร็จก่อนปล่อยล็อก (flush) — ไม่งั้นคนที่ต่อคิวอยู่อาจอ่านสต็อก/เลขใบจองเก่า
// saved = true: ฟังก์ชันนั้น flush งานหลักสำเร็จแล้ว ที่ค้างอยู่เหลือแต่ประวัติ — เขียนไม่สำเร็จต้องไม่เปลี่ยนคำตอบเป็น error (ผู้ใช้จะทำซ้ำ)
function writeLock_(waitMs) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(waitMs || 10000); } catch (e) { throw new Error(LOCK_BUSY_MSG_); }
  const held = {
    saved: false,
    releaseLock: () => {
      try { SpreadsheetApp.flush(); } catch (e) { if (!held.saved) throw e; console.error('A write after the work was saved failed: ' + e); } finally { lock.releaseLock(); }
    }
  };
  return held;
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

// เลขแถวแรกที่ว่างท้ายชีต พร้อมขยายแผ่นให้พอ n แถว — จุดที่เพิ่มแถวด้วย getRange ต้องขอเลขแถวจากตัวนี้ (แผ่นไม่มีแถวว่างเหลือ = เขียนไม่ได้)
function newRow_(sheet, n) {
  const row = sheet.getLastRow() + 1;
  growSheet_(sheet, row + (n || 1) - 1);
  return row;
}

// ประวัติสต็อก: ทุกจุดที่ตัด/คืนสต็อกเขียนผ่านตัวนี้ — Timestamp (คอลัมน์ 2) และ SKU (คอลัมน์ 3) เป็นเซลล์ข้อความ
function appendInventoryLog_(sheet, rows) {
  if (!rows.length) return;
  const start = newRow_(sheet, rows.length);
  [1, 2].forEach(ci => skuAsText_(sheet, rows, start, ci));
  sheet.getRange(start, 1, rows.length, rows[0].length).setValues(rows);
}

// เขียนเฉพาะช่องที่ระบุ ช่องอื่นของแถวไม่ถูกแตะ; ช่องที่ติดกันในคอลัมน์เดียวรวมเป็นการเขียนครั้งเดียว
// edits = [{ row (เลขแถวในชีต), vals: { หัวคอลัมน์: ค่า } }]; textCols = คอลัมน์ที่ต้องเป็นเซลล์ข้อความ
function writeCells_(sheet, headers, edits, textCols) {
  headers.forEach((h, c) => {
    const cells = edits.filter(e => Object.prototype.hasOwnProperty.call(e.vals, h)).sort((a, b) => a.row - b.row);
    for (let i = 0; i < cells.length;) {
      let j = i + 1;
      while (j < cells.length && cells[j].row === cells[j - 1].row + 1) j++;
      const rng = sheet.getRange(cells[i].row, c + 1, j - i, 1);
      if (textCols.indexOf(h) > -1) rng.setNumberFormat('@');
      rng.setValues(cells.slice(i, j).map(e => [e.vals[h]]));
      i = j;
    }
  });
}

// รวมเฉพาะช่องที่ค่าต่างจากในชีตจริง: stored = ค่าทั้งแถวจาก getValues, next = { หัวคอลัมน์: ค่าใหม่ }
// → { row, vals: ค่าใหม่, old: ค่าเดิมไว้คืนเมื่อบันทึกไม่ครบ } ส่งให้ writeCells_ / undoCells_ ได้เลย; ไม่มีอะไรเปลี่ยน = null
function cellEdit_(row, headers, stored, next, textCols) {
  const e = { row: row, vals: {}, old: {} }, text = v => String(v === null || v === undefined ? '' : v).replace(/^'/, '');
  headers.forEach((h, c) => {
    if (!h || !Object.prototype.hasOwnProperty.call(next, h) || text(next[h]) === text(stored[c])) return;
    const isText = textCols.indexOf(h) > -1;
    e.vals[h] = keepText_(next[h], isText);
    e.old[h] = keepText_(stored[c] === undefined ? '' : stored[c], isText);
  });
  return Object.keys(e.vals).length ? e : null;
}

// บันทึกไม่ครบ: เขียนค่าเดิมกลับทุกช่องที่แตะ → รายการแถวที่คืนไม่ได้ (ปกติว่าง)
function undoCells_(sheet, headers, edits, textCols) {
  const left = [];
  edits.forEach(e => { try { writeCells_(sheet, headers, [{ row: e.row, vals: e.old }], textCols); } catch (err) { left.push('row ' + e.row); } });
  return left;
}

// ลบหลายแถว (rows = เลขแถวในชีต) จากล่างขึ้นบน แถวที่ติดกันลบด้วยคำสั่งเดียว
function deleteRows_(sheet, rows) {
  const list = rows.slice().sort((a, b) => b - a);
  for (let i = 0; i < list.length;) {
    let j = i + 1;
    while (j < list.length && list[j] === list[j - 1] - 1) j++;
    sheet.deleteRows(list[j - 1], j - i);
    i = j;
  }
}

// เขียนประวัติไม่สำเร็จต้องไม่ทำให้งานที่บันทึกแล้วตอบเป็น error (2026-12-27) — เหลือร่องรอยไว้ในหน้า Executions ของ Apps Script
function logAudit_(user, action, details) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName("AuditLog");
    // user/action/details อาจมีข้อความจากผู้ใช้ (username ที่พิมพ์ตอน login, ชื่อ/ID ที่บันทึก) — กันขึ้นต้นด้วย = + - @ กลายเป็นสูตร
    if(sheet) sheet.appendRow([generateId_('LOG'), "'" + nowText_(), sanitizeSheetText_(user), sanitizeSheetText_(action), sanitizeSheetText_(details)]);
  } catch (e) { console.error('AuditLog was not written (' + action + '): ' + e); }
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
