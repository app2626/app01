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

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    validSheets.forEach(item => {
      let sh = ss.getSheetByName(item.name);
      if (!sh) sh = ss.insertSheet(item.name);
      if (typeof sh.clearContents === 'function') {
        sh.clearContents();
      } else {
        while (sh.getLastRow() > 0) sh.deleteRow(sh.getLastRow());
      }
      if (item.rows.length === 0) return;

      const width = item.rows.reduce((m, r) => Math.max(m, r.length), 0);
      if (width === 0) return;
      const normRows = item.rows.map(r => {
        const out = [];
        for (let c = 0; c < width; c++) {
          const v = c < r.length ? r[c] : '';
          out.push(v === null || v === undefined ? '' : v);
        }
        return out;
      });
      const header = normRows[0].map(h => String(h || '').trim());
      // รหัส / เบอร์ / วันที่แบบข้อความ ต้องเป็นเซลล์ข้อความก่อนเขียน — ชีตที่สร้างใหม่ไม่มีรูปแบบเดิมติดมา เลข 0 นำหน้าจะหาย
      header.forEach((h, c) => { if (BACKUP_TEXT_COLS_.indexOf(h) > -1 || (item.name === 'Settings' && h === 'Value')) skuAsText_(sh, normRows, 1, c); });
      // ไฟล์สำรองเก็บค่าที่แสดงผล จึงไม่มี ' ที่เคยกันสูตรไว้ — ใส่คืนให้ข้อความที่ขึ้นต้นด้วย = + - @ ยกเว้นตัวเลข (เช่น ส่วนลด -500)
      for (let r = 1; r < normRows.length; r++) normRows[r] = normRows[r].map(v => (typeof v === 'string' && !/^[+\-]?[\d,]+(\.\d+)?%?$/.test(v)) ? sanitizeSheetText_(v) : v);
      sh.getRange(1, 1, normRows.length, width).setValues(normRows);
    });

    const cache = CacheService.getScriptCache();
    Object.keys(TABLES_).forEach(t => { try { clearTableCache_(t); } catch (e) {} });
    try { cache.remove('POPULAR_MODELS_V1'); } catch (e) {}
    logAudit_(secureUser.Username, "IMPORT_BACKUP", "Restored " + validSheets.length + " sheets" + (skipped.length ? " (skipped " + skipped.length + ")" : ""));
  } finally {
    lock.releaseLock();
  }

  return { status: 'success', restored: validSheets.length, skipped: skipped, summary: summary };
}
