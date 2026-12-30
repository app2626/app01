// ===== สำรองและกู้คืนข้อมูลทั้งระบบ =====

function exportBackup_(secureUser, ss) {
  if (!secureUser || secureUser.Role !== 'Admin') return { status: 'error', message: 'Permission Denied: Admin only' };
  const sheetsOut = {};
  const allSheets = ss.getSheets();
  allSheets.forEach(sh => {
    const name = sh.getName();
    if (sh.getLastRow() < 1 || sh.getLastColumn() < 1) { sheetsOut[name] = []; return; }
    sheetsOut[name] = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getDisplayValues();
  });
  logAudit_(secureUser.Username, "EXPORT_BACKUP", "Exported full backup (" + Object.keys(sheetsOut).length + " sheets)");
  return {
    status: 'success',
    backup: {
      exportedAt: Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyy-MM-dd HH:mm:ss"),
      by: secureUser.Username,
      sheets: sheetsOut
    }
  };
}

function importBackup_(payload, secureUser, ss) {
  if (!secureUser || secureUser.Role !== 'Admin') return { status: 'error', message: 'Permission Denied: Admin only' };
  const backup = payload && payload.backup;
  if (!backup || typeof backup !== 'object' || !backup.sheets || typeof backup.sheets !== 'object' || Array.isArray(backup.sheets)) {
    throw new Error("รูปแบบไฟล์สำรองข้อมูลไม่ถูกต้อง (ไม่พบข้อมูล sheets)");
  }
  const dryRun = !!(payload && payload.dryRun);
  const sheetNames = Object.keys(backup.sheets);
  if (sheetNames.length === 0) throw new Error("ไฟล์สำรองข้อมูลไม่มีตารางใดๆ");

  const validSheets = [];
  const skipped = [];
  sheetNames.forEach(name => {
    if (BACKUP_ALLOWED_SHEETS_.indexOf(name) === -1) {
      skipped.push(name);
      return;
    }
    const rows = backup.sheets[name];
    if (!Array.isArray(rows)) throw new Error("ข้อมูลตาราง " + name + " ไม่ถูกต้อง (ต้องเป็น array)");
    for (let r = 0; r < rows.length; r++) {
      if (!Array.isArray(rows[r])) throw new Error("ข้อมูลแถวที่ " + (r + 1) + " ในตาราง " + name + " ไม่ถูกต้อง");
    }
    validSheets.push({ name: name, rows: rows });
  });

  if (validSheets.length === 0) throw new Error("ไม่พบตารางที่ระบบรองรับในไฟล์สำรองข้อมูล");

  const summary = {
    exportedAt: (backup.exportedAt || '').toString().slice(0, 40),
    by: (backup.by || '').toString().slice(0, 60),
    sheets: validSheets.map(s => ({ name: s.name, rows: s.rows.length })),
    skipped: skipped
  };
  if (dryRun) return { status: 'success', dryRun: true, summary: summary };

  const lock = writeLock_(30000);
  const failed = [];
  try {
    // ทีละตาราง: ตารางที่เขียนไม่สำเร็จคงข้อมูลเดิมไว้ และไม่ทำให้ตารางอื่นหยุด — รายงานชื่อกลับไปให้ครบ
    validSheets.forEach(item => {
      try { restoreSheet_(ss, item); } catch (e) { failed.push({ name: item.name, message: errMsg_(e) }); }
    });

    const cache = CacheService.getScriptCache();
    Object.keys(TABLES_).forEach(t => { try { clearTableCache_(t); } catch (e) {} });
    try { cache.remove('POPULAR_MODELS_V1'); } catch (e) {}
    forgetNextRound_();
    logAudit_(secureUser.Username, "IMPORT_BACKUP", "Restored " + (validSheets.length - failed.length) + " sheets" + (skipped.length ? " (skipped " + skipped.length + ")" : "") + (failed.length ? ", failed: " + failed.map(f => f.name).join(', ') : ""));
  } finally {
    lock.releaseLock();
  }

  const restored = validSheets.length - failed.length;
  if (failed.length) return { status: 'error', restored: restored, failed: failed, message: "กู้คืนได้ " + restored + " จาก " + validSheets.length + " ตาราง ตารางที่ไม่สำเร็จยังเป็นข้อมูลเดิม: " + failed.map(f => f.name + " (" + f.message + ")").join(', ') };
  return { status: 'success', restored: restored, skipped: skipped, summary: summary };
}

// เขียนข้อมูลสำรองหนึ่งตาราง: เขียนทับของเดิมให้สำเร็จก่อน แล้วค่อยล้างแถว/คอลัมน์ที่เกิน
// (เดิมล้างทั้งแผ่นก่อนเขียน — เขียนไม่สำเร็จเท่ากับข้อมูลเดิมหาย)
function restoreSheet_(ss, item) {
  const sh = ss.getSheetByName(item.name) || ss.insertSheet(item.name);
  const rows = item.name === 'Orders' ? orderRowsForSheet_(sh, item.rows) : item.rows;
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (width === 0) { sh.clearContents(); return; }
  const oldRows = sh.getLastRow(), oldCols = sh.getLastColumn(), n = rows.length;
  const normRows = rows.map(r => {
    const out = [];
    for (let c = 0; c < width; c++) {
      const v = c < r.length ? r[c] : '';
      out.push(v === null || v === undefined ? '' : v);
    }
    return out;
  });
  const header = normRows[0].map(h => String(h || '').trim());
  // ไฟล์สำรองเก็บค่าที่แสดงผล จึงไม่มี ' ที่เคยกันสูตรไว้ — ใส่คืนให้ข้อความที่ขึ้นต้นด้วย = + - @ ยกเว้นตัวเลข (เช่น ส่วนลด -500)
  for (let r = 1; r < n; r++) normRows[r] = normRows[r].map(v => (typeof v === 'string' && !/^[+\-]?[\d,]+(\.\d+)?%?$/.test(v)) ? sanitizeSheetText_(v) : v);
  growSheet_(sh, n, width);
  // รหัส / เบอร์ / วันเวลาแบบข้อความ ต้องเป็นเซลล์ข้อความก่อนเขียน — ชีตที่สร้างใหม่ไม่มีรูปแบบเดิมติดมา เลข 0 นำหน้าจะหาย
  header.forEach((h, c) => { if (BACKUP_TEXT_COLS_.indexOf(h) > -1 || (item.name === 'Settings' && h === 'Value')) skuAsText_(sh, normRows, 1, c); });
  sh.getRange(1, 1, n, width).setValues(normRows);
  SpreadsheetApp.flush(); // ให้ error ของการเขียนเกิดก่อนล้างส่วนที่เกิน
  if (oldRows > n) sh.getRange(n + 1, 1, oldRows - n, Math.max(oldCols, width)).clearContent();
  if (oldCols > width) sh.getRange(1, width + 1, n, oldCols - width).clearContent();
}

// ลำดับคอลัมน์ใบจองในไฟล์อาจต่างจากในชีต (เปลี่ยนเมื่อ 2026-12-30): เขียนแต่ละคอลัมน์ลงตรงคอลัมน์ชื่อเดียวกันของชีต
// ไม่งั้นจำนวนหรือยอดเงินไปลงเซลล์ข้อความของคอลัมน์อื่นแล้วกลายเป็นข้อความ; คอลัมน์ที่ไฟล์ไม่มี = เว้นว่างทั้งหัวและข้อมูล (ensureOrderCols_ เติม Model / Category ให้ตอนโหลดหน้าเว็บใหม่)
// คอลัมน์ที่ชีตไม่มี = ต่อท้าย
function orderRowsForSheet_(sheet, rows) {
  const cols = sheet.getLastColumn(), have = cols ? sheet.getRange(1, 1, 1, cols).getValues()[0].map(cellText_) : [], file = (rows[0] || []).map(cellText_);
  const from = have.map(h => h ? file.indexOf(h) : -1);
  file.forEach((h, i) => { if (from.indexOf(i) === -1) from.push(i); });
  return rows.map(r => from.map(i => i === -1 || r[i] === undefined ? '' : r[i]));
}
