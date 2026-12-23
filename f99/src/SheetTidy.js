// ===== ตรวจและจัดระเบียบชีต (action TIDY_SHEETS, Admin เท่านั้น) =====
// dryRun (ค่าเริ่มต้น) = คืนรายการที่จะเปลี่ยนโดยไม่เขียนอะไร; dryRun: false = คำนวณแผนใหม่ใต้ lock แล้วทำตามแผน
// สิ่งที่เปลี่ยน: ลำดับแท็บ, สีแท็บ, ตรึงแถวหัว, หัวคอลัมน์ที่ว่าง (เฉพาะที่รู้ชื่อแน่นอน), การป้องกันแบบเตือนก่อนแก้
// ไม่แตะ: ข้อมูลในแถว, ลำดับคอลัมน์, การป้องกันที่ร้านตั้งไว้เอง, แท็บที่ระบบไม่รู้จัก (ย้ายไปท้ายเท่านั้น)
// ตารางใหม่ใน TABLES_ ต้องอยู่ในกลุ่มใดกลุ่มหนึ่งที่นี่ด้วย (มีเทสต์ตรวจ)
var SHEET_GROUPS_ = [
  { name: 'งานประจำวัน', color: '#0f2a43', tables: ['Orders', 'Invoices'] },
  { name: 'สินค้า', color: '#2f6fa3', tables: ['Products', 'InventoryLog'] },
  { name: 'ร้านและคน', color: '#14b8a6', tables: ['Branches', 'Channels', 'Members', 'Target'] },
  { name: 'โปรโมชั่น', color: '#ff6b00', tables: ['GiftMappings', 'AutoPromotions', 'Promotions', 'Coupons'] },
  { name: 'เนื้อหา', color: '#8b5cf6', tables: ['UI_Banners', 'News', 'NewsCategories', 'Interests'] },
  { name: 'ระบบ', color: '#64748b', tables: ['Settings', 'OrderStatus', 'OrderStatusLog', 'AuditLog'] }
];
var SHEET_LOGS_ = ['InventoryLog', 'OrderStatusLog', 'AuditLog'];
var TIDY_PROTECT_NOTE_ = 'MPOS: ระบบใช้ส่วนนี้ แก้แล้วระบบอาจทำงานผิด';

function sheetColLetter_(n) {
  let s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = (n - r - 1) / 26; }
  return s;
}

// หัวคอลัมน์ว่างที่เติมชื่อได้แน่นอน: ชื่อนั้นต้องหายไปจากชีต และเพื่อนบ้านซ้าย/ขวาต้องตรงกับลำดับในทะเบียน
// คืน [{ col (เริ่มที่ 1), name }] — ไม่แน่ใจ = ไม่เติม (รายงานให้คนตัดสินใจ)
function blankHeaderFills_(live, expected) {
  const h = live.slice(), out = [];
  for (let i = 0; i < h.length; i++) {
    if (h[i]) continue;
    const k = i === 0 ? 0 : expected.indexOf(h[i - 1]) + 1;
    if ((i > 0 && k === 0) || k >= expected.length || h.indexOf(expected[k]) > -1) continue;
    const next = h[i + 1];
    if (next && next !== expected[k + 1]) continue;
    h[i] = expected[k];
    out.push({ col: i + 1, name: expected[k] });
  }
  return out;
}

function tidyHeaderRow_(sheet) {
  const n = sheet.getLastColumn();
  return n < 1 ? [] : sheet.getRange(1, 1, 1, n).getValues()[0].map(v => String(v === null || v === undefined ? '' : v).trim());
}

// ปัญหาที่รายงานอย่างเดียว ไม่แก้ให้: [{ sheet, text }]
function sheetIssues_(ss, sheets) {
  const issues = [], add = (sheet, text) => issues.push({ sheet: sheet, text: text });
  const few = list => list.slice(0, 8).join(', ') + (list.length > 8 ? ' และอีก ' + (list.length - 8) + ' รายการ' : '');
  const uniq = list => list.filter((v, i) => list.indexOf(v) === i);
  const branchCodes = {}, staff = [];
  let hasBranches = false;
  sheets.forEach(sheet => {
    const name = sheet.getName();
    if (!Object.prototype.hasOwnProperty.call(TABLES_, name)) { add(name, 'แท็บนี้ไม่ใช่ของระบบ (ไม่ลบให้ จะย้ายไปไว้ท้ายสุด)'); return; }
    const def = TABLES_[name], expected = tableHeaders_(def), live = tidyHeaderRow_(sheet);
    if (!live.some(h => h)) { add(name, 'ไม่มีหัวคอลัมน์'); return; }
    const fills = blankHeaderFills_(live, expected), full = live.slice();
    fills.forEach(f => { full[f.col - 1] = f.name; });
    const lastRow = sheet.getLastRow();
    full.forEach((h, i) => {
      if (h || lastRow < 2) return;
      if (sheet.getRange(2, i + 1, lastRow - 1, 1).getValues().some(r => r[0] !== '' && r[0] !== null)) add(name, 'คอลัมน์ ' + sheetColLetter_(i + 1) + ' มีข้อมูลแต่ไม่มีชื่อหัวคอลัมน์');
    });
    const dupHead = uniq(full.filter((h, i) => h && full.indexOf(h) !== i));
    if (dupHead.length) add(name, 'หัวคอลัมน์ซ้ำกัน: ' + few(dupHead));
    const extra = uniq(full.filter(h => h && expected.indexOf(h) === -1));
    if (extra.length) add(name, 'คอลัมน์ที่ระบบไม่รู้จัก: ' + few(extra));
    const missing = expected.filter(h => full.indexOf(h) === -1);
    if (missing.length) add(name, 'ไม่มีคอลัมน์: ' + few(missing));
    if (name === 'Orders' && !missing.length && expected.some((h, i) => full[i] !== h)) add(name, 'ลำดับคอลัมน์ไม่ตรงกับที่ระบบใช้ หน้าร้านจะบันทึกใบจองไม่ได้');

    if (!def.id || lastRow < 2) return;
    const idCol = full.indexOf(def.id);
    if (idCol === -1) return;
    const rows = sheet.getRange(2, 1, lastRow - 1, full.length).getValues().filter(r => r.some(v => v !== '' && v !== null));
    const cell = (r, h) => { const i = full.indexOf(h); return i === -1 ? '' : String(r[i] === null || r[i] === undefined ? '' : r[i]).trim(); };
    const seen = {}, dup = [];
    let blank = 0;
    rows.forEach(r => {
      const id = cell(r, def.id);
      if (!id) { blank++; return; }
      // สาขาเดียวมีได้หนึ่งแถวต่อช่องทาง
      const label = name === 'Branches' && cell(r, 'Channel') ? id + ' (' + cell(r, 'Channel') + ')' : id;
      const key = 'k' + label.toLowerCase();
      if (seen[key]) dup.push(label); else seen[key] = true;
      if (name === 'Branches') { hasBranches = true; branchCodes['k' + id.toLowerCase()] = true; }
      if (name === 'Members') staff.push({ id: id, branch: cell(r, 'Branch Code') });
    });
    if (dup.length) add(name, def.id + ' ซ้ำ: ' + few(uniq(dup)));
    if (blank) add(name, 'มี ' + blank + ' แถวที่ไม่มี ' + def.id);
  });
  const lost = staff.filter(m => m.branch && m.branch.toUpperCase() !== 'ALL' && !branchCodes['k' + m.branch.toLowerCase()]);
  if (lost.length) add('Members', (hasBranches ? 'ผูกกับสาขาที่ไม่มีจริง: ' : 'ยังไม่มีสาขาในระบบ แต่มีพนักงานผูกอยู่: ') + few(lost.map(m => m.id + ' → ' + m.branch)));
  return issues;
}

// แผนการเปลี่ยนแปลง: [{ kind, sheet, text, run() }] — run ถูกเรียกเฉพาะตอนทำจริง
function sheetTidyPlan_(ss, sheets) {
  const steps = [], names = sheets.map(s => s.getName()), byName = {};
  sheets.forEach(s => { byName[s.getName()] = s; });
  const known = SHEET_GROUPS_.reduce((all, g) => all.concat(g.tables), []).filter(n => byName[n]);
  const want = known.concat(names.filter(n => known.indexOf(n) === -1));
  if (want.some((n, i) => n !== names[i])) {
    steps.push({ kind: 'order', sheet: '', text: 'เรียงแท็บใหม่: ' + want.join(', '), run: () => {
      const cur = names.slice();
      want.forEach((n, i) => {
        if (cur[i] === n) return;
        const sh = byName[n], hidden = sh.isSheetHidden();
        ss.setActiveSheet(sh);
        ss.moveActiveSheet(i + 1);
        if (hidden) sh.hideSheet(); // การเลือกแท็บที่ซ่อนอยู่ทำให้แท็บโผล่ — ซ่อนกลับ
        cur.splice(cur.indexOf(n), 1);
        cur.splice(i, 0, n);
      });
    } });
  }
  SHEET_GROUPS_.forEach(g => g.tables.forEach(name => {
    const sh = byName[name];
    if (!sh) return;
    if (String(sh.getTabColor() || '').toLowerCase() !== g.color) steps.push({ kind: 'color', sheet: name, text: 'ใส่สีแท็บกลุ่ม "' + g.name + '"', run: () => sh.setTabColor(g.color) });
    if (sh.getFrozenRows() < 1 && sh.getMaxRows() > 1) steps.push({ kind: 'freeze', sheet: name, text: 'ตรึงแถวหัวคอลัมน์', run: () => sh.setFrozenRows(1) });
    blankHeaderFills_(tidyHeaderRow_(sh), tableHeaders_(TABLES_[name])).forEach(f => {
      steps.push({ kind: 'header', sheet: name, text: 'เติมหัวคอลัมน์ ' + sheetColLetter_(f.col) + ' = ' + f.name, run: () => { sh.getRange(1, f.col).setValue(f.name); clearTableCache_(name); } });
    });
    // มีการป้องกันทั้งแท็บอยู่แล้ว (ของร้านหรือของเรา) = ไม่เพิ่มและไม่ลดระดับ
    const T = SpreadsheetApp.ProtectionType;
    if (sh.getProtections(T.SHEET).length) return;
    if (SHEET_LOGS_.indexOf(name) > -1) steps.push({ kind: 'protect', sheet: name, text: 'เตือนก่อนแก้ทั้งแท็บ (ประวัติ)', run: () => { sh.protect().setDescription(TIDY_PROTECT_NOTE_).setWarningOnly(true); } });
    else if (!sh.getProtections(T.RANGE).some(p => p.getRange().getRow() === 1 && p.getRange().getNumRows() === 1)) steps.push({ kind: 'protect', sheet: name, text: 'เตือนก่อนแก้แถวหัวคอลัมน์', run: () => { sh.getRange(1, 1, 1, sh.getMaxColumns()).protect().setDescription(TIDY_PROTECT_NOTE_).setWarningOnly(true); } });
  }));
  return steps;
}

function tidySheets_(payload, secureUser, ss) {
  if (!secureUser || secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");
  const show = list => list.map(s => ({ kind: s.kind, sheet: s.sheet, text: s.text }));
  // รุ่น Cloudflare เก็บข้อมูลใน D1 ไม่มีแท็บจริง — มีแต่รายงาน
  const canTidy = typeof ss.moveActiveSheet === 'function';
  if (!payload || payload.dryRun !== false || !canTidy) {
    const sheets = ss.getSheets();
    return { status: 'success', dryRun: true, canTidy: canTidy, changes: canTidy ? show(sheetTidyPlan_(ss, sheets)) : [], issues: sheetIssues_(ss, sheets) };
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const done = [], failed = [];
    sheetTidyPlan_(ss, ss.getSheets()).forEach(s => {
      // ขั้นหนึ่งล้มเหลวไม่ทำให้ขั้นอื่นหยุด — ทุกขั้นเป็นอิสระต่อกัน กดซ้ำได้
      try { s.run(); done.push(s); } catch (e) { failed.push({ sheet: s.sheet, text: s.text + ' — ' + ((e && e.message) || e) }); }
    });
    if (done.length || failed.length) {
      const heads = done.filter(s => s.kind === 'header').map(s => s.sheet + ' ' + s.text);
      logAudit_(secureUser.Username, 'TIDY_SHEETS', 'Applied ' + done.length + ', failed ' + failed.length + (heads.length ? ' | ' + heads.join('; ') : ''));
    }
    return { status: 'success', dryRun: false, canTidy: true, done: done.length, failed: failed };
  } finally {
    lock.releaseLock();
  }
}
