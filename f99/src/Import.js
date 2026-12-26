// ===== นำเข้าหลายรายการ (วางจาก Excel / CSV) =====

// ===== นำเข้าสินค้าจาก CSV (Admin) =====
// payload.rows = แถวที่ client แปลงจาก CSV (คีย์ = ชื่อหัวคอลัมน์ตรงกับปุ่ม Export ของ Products); dryRun=true คืนรายงานโดยไม่เขียนชีต
// เพิ่ม SKU ใหม่เท่านั้น — SKU ที่มีอยู่แล้ว (ในระบบหรือซ้ำในไฟล์) ถูกข้ามและรายงาน ไม่เขียนทับข้อมูลเดิม; ตรวจทุกแถวฝั่งนี้ซ้ำเสมอ (ไม่เชื่อผล dryRun/client)
// Product Name สร้างจาก Model+Color เสมอ (กฎเดียวกับ saveProductGroup_); รุ่นที่มีอยู่แล้ว/ซ้ำในไฟล์ใช้ฟิลด์ร่วม (ราคา ความจุ ฯลฯ) ของแถวแรก
var PRODUCT_IMPORT_MAX_ROWS_ = 1000;
var PRODUCT_IMPORT_REPORT_CAP_ = 200;

// ===== นำเข้าแบบแก้ไขรายการเดิม (payload.update === true, 2026-12-23) =====
// ช่องว่างในไฟล์ = ไม่เปลี่ยนค่า; เขียนเฉพาะช่องที่ค่าต่างจริง (ไม่เขียนทั้งแถว ค่าอื่น เช่น สต๊อก จึงไม่ถูกทับ)
// ยิ่งเขียนน้อยยิ่งดี: รวมช่องที่ติดกันในคอลัมน์เดียวเป็นการเขียนครั้งเดียว; edits = [{ row (1-based), vals: { คอลัมน์: ค่า } }]
function writeImportEdits_(sheet, headers, edits, textCols) {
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

// ข้อความในไฟล์ต่างจากค่าในชีตหรือไม่ (' ที่ sanitizeSheetText_ เติมไว้กันสูตรไม่นับ)
function importTextDiffers_(value, current) { return cellText_(value).replace(/^'/, '') !== cellText_(current).replace(/^'/, ''); }

function importProducts_(payload, secureUser, ss) {
  const lock = writeLock_();
  try {
    if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");
    const rowsIn = Array.isArray(payload && payload.rows) ? payload.rows : [];
    if (rowsIn.length === 0) throw new Error("ไม่พบข้อมูลสินค้าในไฟล์");
    if (rowsIn.length > PRODUCT_IMPORT_MAX_ROWS_) throw new Error("นำเข้าได้ครั้งละไม่เกิน " + PRODUCT_IMPORT_MAX_ROWS_ + " แถว (ไฟล์มี " + rowsIn.length + " แถว)");
    const dryRun = !!(payload && payload.dryRun === true), update = payload.update === true;

    ensureProductSpecColumns_(ss);
    const sheet = ss.getSheetByName("Products");
    if (!sheet) throw new Error("ไม่พบชีต Products กรุณากด Auto Setup ก่อน");
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => h.toString().trim());
    const skuIdx = headers.indexOf('SKU'), modelIdx = headers.indexOf('Model');
    if (skuIdx === -1 || modelIdx === -1) throw new Error("โครงสร้างชีต Products ไม่ถูกต้อง (ไม่พบคอลัมน์ Model/SKU)");
    const data = sheet.getDataRange().getValues();

    const existingSkus = {}, sharedByModel = {};
    for (let i = 1; i < data.length; i++) {
      const s = (data[i][skuIdx] || '').toString().trim();
      if (s) (existingSkus[s] = existingSkus[s] || []).push(i);
      const m = (data[i][modelIdx] || '').toString().trim();
      if (m && !sharedByModel[m]) { const o = {}; headers.forEach((h, c) => { o[h] = data[i][c]; }); sharedByModel[m] = o; }
    }

    const num = (v) => { const t = (v === null || v === undefined ? '' : v).toString().replace(/[,\s฿]/g, ''); return t === '' ? NaN : Number(t); };
    const seenSku = {}, outRows = [], skipped = [], errors = [], warnings = [];
    const edits = [], changes = [];
    let skippedCount = 0, errorCount = 0, warningCount = 0, changeCount = 0, sameCount = 0, stockIgnored = 0;
    const note = (list, cnt, item) => { if (list.length < PRODUCT_IMPORT_REPORT_CAP_) list.push(item); return cnt + 1; };

    // แถวของ SKU ที่มีอยู่แล้ว (โหมดแก้ไขรายการเดิม): เก็บเฉพาะช่องที่ต่างจากในชีต
    const updateRow = (line, sku, get, fail) => {
      if (existingSkus[sku].length > 1) return fail('SKU นี้มีหลายแถวในชีต ระบุไม่ได้ว่าจะแก้แถวไหน');
      const i = existingSkus[sku][0], cur = h => data[i][headers.indexOf(h)], model = cellText_(cur('Model'));
      if (get('Model') && get('Model').toLowerCase() !== model.replace(/^'/, '').toLowerCase()) return fail('เปลี่ยน Model ของ SKU เดิมทางนี้ไม่ได้ (ในระบบคือ ' + model + ')');
      const vals = {}, diffs = [];
      for (const h of PRODUCT_IMPORT_UPDATE_COLS_) {
        const raw = get(h);
        if (raw === '' || headers.indexOf(h) === -1) continue;
        let v = sanitizeSheetText_(raw), from = cellText_(cur(h)), differs;
        if (h === 'Price' || h === 'Original Price') {
          v = num(raw);
          if (isNaN(v) || v < 0) return fail((h === 'Price' ? 'ราคา' : 'ราคาก่อนลด (Original Price)') + 'ไม่ถูกต้อง');
          differs = v !== (num(from) || 0);
        } else if (h === 'Status') {
          if (raw !== 'เปิด' && raw !== 'ปิด') return fail("สถานะต้องเป็น 'เปิด' หรือ 'ปิด'");
          differs = raw !== from;
        } else if (h === PRODUCT_LAUNCH_COL_) {
          v = importLaunchDate_(raw);
          if (v === null) return fail('วันเปิดตัว (Launch Date) ไม่ถูกต้อง — ใช้รูปแบบ ปี-เดือน-วัน เช่น 2026-11-01');
          from = bannerDateStr_(cur(h)); differs = v !== from;
        } else if (PRODUCT_SALE_COLS_.indexOf(h) > -1) {
          v = importLaunchDate_(raw);
          if (v === null) return fail('วันขายไม่ถูกต้อง ใช้รูปแบบ ปี-เดือน-วัน เช่น 2026-11-01');
          from = storedLaunchDate_(cur(h)); differs = v !== from;
        } else {
          differs = importTextDiffers_(v, from);
          // ปุ่ม Export CSV แปลง Marketing Model เป็นตัวใหญ่เฉพาะตัวแรกของคำ — ไฟล์ที่ส่งออกแล้วนำกลับมาต้องไม่ถูกนับว่าเปลี่ยน
          if (h === 'Marketing Model' && cellText_(v).toLowerCase() === from.toLowerCase()) differs = false;
        }
        if (differs) { vals[h] = v; diffs.push({ col: h, from: from, to: v.toString() }); }
      }
      const saleNew = PRODUCT_SALE_COLS_.map(c => vals[c] !== undefined ? vals[c] : (headers.indexOf(c) === -1 ? '' : storedLaunchDate_(cur(c))));
      if (saleNew[0] && saleNew[1] && saleNew[0] > saleNew[1]) return fail('วันสิ้นสุดขายต้องไม่ก่อนวันเริ่มขาย');
      const stockIn = get('Stock').replace(/[,\s]/g, '');
      if (stockIn !== '' && Number(stockIn) !== (num(cur('Stock')) || 0)) stockIgnored++;
      if (!diffs.length) { sameCount++; return; }
      if (vals['Color'] !== undefined) vals['Product Name'] = sanitizeSheetText_(buildAutoProductName_(model, vals['Color']));
      edits.push({ row: i + 1, model: model, vals: vals });
      changeCount = note(changes, changeCount, { line: line, sku: sku, diffs: diffs });
      // SKU ใหม่ของรุ่นเดียวกันในไฟล์เดียวกันใช้ค่าที่เพิ่งแก้ (ยกเว้นค่าเฉพาะ SKU)
      if (sharedByModel[model]) Object.keys(vals).forEach(h => { if (['Color', 'Status', 'Image URL', 'Product Name'].indexOf(h) === -1) sharedByModel[model][h] = vals[h]; });
    };

    rowsIn.forEach((r, idx) => {
      const line = idx + 2; // แถว 1 = หัวตาราง
      // ค่าที่มาจาก Excel: ="8650000000001" (สูตรบังคับเป็นข้อความ) หรือมีเครื่องหมาย ' นำหน้าตัวเลข (text marker) — ถอดออกให้เหลือค่าจริง
      const get = (k) => {
        let v = (r && r[k] !== undefined && r[k] !== null) ? r[k].toString().trim() : '';
        const wrapped = /^=\s*"(.*)"$/.exec(v);
        if (wrapped) v = wrapped[1].trim(); else if (/^'\d/.test(v)) v = v.slice(1).trim();
        return v;
      };
      const sku = get('SKU');
      const fail = (reason) => { errorCount = note(errors, errorCount, { line: line, sku: sku, reason: reason }); };
      if (!sku) return fail('ไม่มี SKU');
      if (sku.length > 64 || /^[=+\-@]/.test(sku) || /[\u0000-\u001f]/.test(sku)) return fail('SKU ไม่ถูกต้อง (ยาวเกิน 64 ตัวอักษร หรือขึ้นต้นด้วย = + - @)');
      if (isSciNotation_(sku)) return fail('SKU เป็นเลขวิทยาศาสตร์ (' + sku + ') — Excel แปลงตัวเลขยาวจนข้อมูลเดิมหาย กู้คืนไม่ได้ ให้ตั้งคอลัมน์ SKU เป็นข้อความ (Text) ก่อนวางข้อมูล แล้วนำเข้าใหม่');
      if (update && existingSkus[sku]) {
        if (seenSku[sku]) { skippedCount = note(skipped, skippedCount, { line: line, sku: sku, reason: 'SKU ซ้ำกันในไฟล์' }); return; }
        seenSku[sku] = true;
        return updateRow(line, sku, get, fail);
      }
      const model = sanitizeSheetText_(get('Model'));
      if (!model) return fail('ไม่มี Model');
      if (isSciNotation_(model)) return fail('Model เป็นเลขวิทยาศาสตร์ (' + model + ') — Excel แปลงตัวเลขยาวจนข้อมูลเดิมหาย ให้ตั้งคอลัมน์ Model เป็นข้อความ (Text) ก่อนวางข้อมูล');
      if (seenSku[sku]) { skippedCount = note(skipped, skippedCount, { line: line, sku: sku, reason: 'SKU ซ้ำกันในไฟล์' }); return; }
      if (existingSkus[sku]) { skippedCount = note(skipped, skippedCount, { line: line, sku: sku, reason: 'มี SKU นี้ในระบบแล้ว' }); return; }

      const stockStr = get('Stock').replace(/[,\s]/g, '');
      if (!/^\d{1,9}$/.test(stockStr)) return fail('สต๊อกต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป');
      const status = get('Status') || 'เปิด';
      if (status !== 'เปิด' && status !== 'ปิด') return fail("สถานะต้องเป็น 'เปิด' หรือ 'ปิด'");
      const launch = importLaunchDate_(get('Launch Date'));
      if (launch === null) return fail('วันเปิดตัว (Launch Date) ไม่ถูกต้อง — ใช้รูปแบบ ปี-เดือน-วัน เช่น 2026-11-01 (ถ้าใช้ Excel ให้ตั้งคอลัมน์เป็นข้อความก่อนพิมพ์)');
      const sale = PRODUCT_SALE_COLS_.map(c => importLaunchDate_(get(c)));
      if (sale.indexOf(null) > -1) return fail('วันขายไม่ถูกต้อง ใช้รูปแบบ ปี-เดือน-วัน เช่น 2026-11-01');
      if (sale[0] && sale[1] && sale[0] > sale[1]) return fail('วันสิ้นสุดขายต้องไม่ก่อนวันเริ่มขาย');

      let shared = sharedByModel[model];
      if (shared) {
        const filePrice = num(get('Price'));
        if (get('Price') !== '' && !isNaN(filePrice) && filePrice !== Number(shared['Price'])) { warningCount = note(warnings, warningCount, { line: line, sku: sku, reason: 'ราคาในไฟล์ต่างจากรุ่น ' + model + ' ที่มีอยู่ — ใช้ราคาของรุ่นเดิม' }); }
        if (launch !== '' && launch !== storedLaunchDate_(shared['Launch Date'])) { warningCount = note(warnings, warningCount, { line: line, sku: sku, reason: 'วันเปิดตัวในไฟล์ต่างจากรุ่นเดิม — ใช้ค่าของรุ่นเดิม (' + (bannerDateStr_(shared['Launch Date']) || 'ไม่ระบุ') + ')' }); }
        const fileCap = get('Capacity');
        if (fileCap !== '' && fileCap !== (shared['Capacity'] || '').toString().trim()) { warningCount = note(warnings, warningCount, { line: line, sku: sku, reason: 'ความจุในไฟล์ต่างจากรุ่น ' + model + ' ที่มีอยู่ — ใช้ความจุของรุ่นเดิม' }); }
      } else {
        const price = num(get('Price'));
        if (isNaN(price) || price < 0) return fail('ราคาไม่ถูกต้อง (รุ่นใหม่ต้องระบุราคา)');
        if (!get('Capacity')) return fail('รุ่นใหม่ต้องระบุความจุ (Capacity)');
        if (!get('Category')) return fail('รุ่นใหม่ต้องระบุหมวด (Category)');
        let origPrice = '';
        if (get('Original Price') !== '') { origPrice = num(get('Original Price')); if (isNaN(origPrice) || origPrice < 0) return fail('ราคาก่อนลด (Original Price) ไม่ถูกต้อง'); }
        shared = { 'Model': model, 'Price': price, 'Original Price': origPrice, 'Launch Date': launch };
        PRODUCT_IMPORT_SHARED_FIELDS_.forEach(f => { if (f !== 'Price' && f !== 'Original Price') shared[f] = sanitizeSheetText_(get(f)); });
        if (!shared['Channel']) shared['Channel'] = 'ALL';
        if (!shared['Marketing Model']) shared['Marketing Model'] = sanitizeSheetText_(model); // ว่าง = ใช้ Model (ไม่บังคับแล้ว 2026-12-15)
        sharedByModel[model] = shared; // แถวถัดไปของรุ่นเดียวกันในไฟล์ใช้ฟิลด์ร่วมนี้
      }

      const color = sanitizeSheetText_(get('Color'));
      const saleRow = sale[0] || sale[1] ? sale : PRODUCT_SALE_COLS_.map(c => storedLaunchDate_(shared[c])); // ไม่ระบุ = ตามรุ่นเดิม
      const rowObj = Object.assign({}, shared, { 'SKU': sku, 'Model': model, 'Color': color, 'Stock': Number(stockStr), 'Status': status, [PRODUCT_SALE_COLS_[0]]: saleRow[0], [PRODUCT_SALE_COLS_[1]]: saleRow[1], 'Product Name': sanitizeSheetText_(buildAutoProductName_(model, color)) });
      const ownImage = sanitizeSheetText_(get('Image URL'));
      if (ownImage) rowObj['Image URL'] = ownImage; // รูปเฉพาะ SKU เหมือนฟอร์มเพิ่มสินค้า
      seenSku[sku] = true;
      outRows.push(headers.map(h => rowObj[h] !== undefined ? rowObj[h] : ''));
    });

    // ฟิลด์ของรุ่นที่แก้แค่บาง SKU จนไม่ตรงกันในรุ่นเดียว — ไม่ห้าม แต่เตือน (หน้าร้านรวม SKU ตาม Model)
    const warnedModels = {};
    ['Category', 'Product Group', 'Channel'].forEach(h => edits.filter(e => e.vals[h] !== undefined && !warnedModels[e.model + '|' + h]).forEach(e => {
      warnedModels[e.model + '|' + h] = true;
      const ci = headers.indexOf(h), after = {};
      for (let i = 1; i < data.length; i++) {
        if (cellText_(data[i][modelIdx]) !== e.model) continue;
        const ed = edits.find(x => x.row === i + 1);
        after[cellText_(ed && ed.vals[h] !== undefined ? ed.vals[h] : data[i][ci]).replace(/^'/, '')] = true;
      }
      if (Object.keys(after).length > 1) warningCount = note(warnings, warningCount, { line: '-', sku: e.model, reason: h + ' ของรุ่นนี้จะไม่เหมือนกันทุก SKU ใส่ให้ครบทุก SKU ของรุ่นในไฟล์' });
    }));

    if (!dryRun && edits.length > 0) {
      writeImportEdits_(sheet, headers, edits, [PRODUCT_LAUNCH_COL_].concat(PRODUCT_SALE_COLS_));
      clearTableCache_("Products");
      logAudit_(secureUser.Username, "IMPORT_PRODUCTS", "Updated " + edits.length + " SKU(s) from import: " + edits.slice(0, 10).map(e => cellText_(data[e.row - 1][skuIdx])).join(','));
    }
    if (!dryRun && outRows.length > 0) {
      const startRow = sheet.getLastRow() + 1;
      // SKU/Model เป็นข้อความเสมอ — ไม่ให้ Sheets ตีความรหัสตัวเลขยาวเป็นตัวเลข (ปัดเป็น 8.65E+13 / เสียความแม่นยำเกิน 15 หลัก)
      [skuIdx, modelIdx].concat([PRODUCT_LAUNCH_COL_].concat(PRODUCT_SALE_COLS_).map(c => headers.indexOf(c))).forEach(ci => { if (ci !== -1) sheet.getRange(startRow, ci + 1, outRows.length, 1).setNumberFormat('@'); });
      skuAsText_(sheet, outRows, startRow, headers.indexOf('SKU'));
      sheet.getRange(startRow, 1, outRows.length, headers.length).setValues(outRows);
      clearTableCache_("Products");
      logAudit_(secureUser.Username, "IMPORT_PRODUCTS", "Imported " + outRows.length + " SKU(s) from CSV (skipped " + skippedCount + ", rejected " + errorCount + ")");
    }
    return { status: 'success', dryRun: dryRun, total: rowsIn.length, created: outRows.length, update: update, updated: edits.length, changes: changes, sameCount: sameCount, stockIgnored: stockIgnored, skippedCount: skippedCount, errorCount: errorCount, warningCount: warningCount, skipped: skipped, errors: errors, warnings: warnings };
  } catch (e) {
    return { status: 'error', message: errMsg_(e) };
  } finally {
    lock.releaseLock();
  }
}

// ค่าที่มาจาก Excel: ="123" (สูตรบังคับเป็นข้อความ) หรือมี ' นำหน้าตัวเลข (text marker) — ถอดออกให้เหลือค่าจริง
function importCell_(r, k) {
  let v = (r && typeof r === 'object' && r[k] !== undefined && r[k] !== null) ? r[k].toString().trim() : '';
  const wrapped = /^=\s*"(.*)"$/.exec(v);
  if (wrapped) v = wrapped[1].trim(); else if (/^'\d/.test(v)) v = v.slice(1).trim();
  return v;
}

// ===== นำเข้า CSV: Branches / Channels / Members (Admin) =====
// payload = { table, rows, dryRun } — กติกาเดียวกับนำเข้าสินค้า: เพิ่มรายการใหม่เท่านั้น (ID ซ้ำ = ข้ามและรายงาน ไม่เขียนทับ), ตรวจทุกแถวฝั่งนี้ซ้ำเสมอ, dryRun ไม่เขียนชีต
// Members: รหัสผ่านถูกแฮชที่นี่เสมอ (ว่าง = สุ่มให้แล้วคืน generatedPasswords ครั้งเดียวเฉพาะรอบเขียนจริง — ห้ามลง AuditLog/ข้อความสรุป); Username ซ้ำเทียบแบบไม่สนตัวพิมพ์
function importRecords_(payload, secureUser, ss) {
  const lock = writeLock_();
  try {
    if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");
    const table = ((payload && payload.table) || '').toString();
    const spec = Object.prototype.hasOwnProperty.call(IMPORT_RECORD_TABLES_, table) ? IMPORT_RECORD_TABLES_[table] : null;
    if (!spec) throw new Error("ไม่รองรับการนำเข้าตาราง: " + table);
    const rowsIn = Array.isArray(payload.rows) ? payload.rows : [];
    if (rowsIn.length === 0) throw new Error("ไม่พบข้อมูลในไฟล์");
    if (rowsIn.length > PRODUCT_IMPORT_MAX_ROWS_) throw new Error("นำเข้าได้ครั้งละไม่เกิน " + PRODUCT_IMPORT_MAX_ROWS_ + " แถว (ไฟล์มี " + rowsIn.length + " แถว)");
    const dryRun = payload.dryRun === true;
    const replace = !!(spec.allowReplace && payload.replace === true);
    const update = !!(spec.allowUpdate && payload.update === true);

    if (table === 'GiftMappings') ensureGiftSetColumns_(ss);
    // ชีตเสริมที่ยังไม่มี (เช่น Channels) สร้างให้ก่อน — เป็นชีตเปล่ามีแต่หัวคอลัมน์ จึงสร้างได้แม้เป็นรอบ dryRun
    const sheet = ss.getSheetByName(table) || ensureSheet_(ss, table);
    if (!sheet) throw new Error("ไม่พบชีต " + table + " กรุณากด Auto Setup ก่อน");
    const data = sheet.getDataRange().getDisplayValues();
    const headers = data[0].map(h => h.toString().trim());
    const idIdx = headers.indexOf(spec.idField);
    if (idIdx === -1) throw new Error("โครงสร้างชีต " + table + " ไม่ถูกต้อง (ไม่พบคอลัมน์ " + spec.idField + ")");
    const idKey = (v) => { const t = (v === null || v === undefined ? '' : v).toString().trim(); return spec.ciId ? t.toLowerCase() : t; };

    const existing = {};
    let maxAuto = 0;
    const autoRe = spec.autoId ? new RegExp('^' + spec.autoId.prefix + '(\\d+)$') : null;
    for (let i = 1; i < data.length; i++) {
      const v = (data[i][idIdx] || '').toString().trim();
      if (!v) continue;
      (existing[idKey(v)] = existing[idKey(v)] || []).push(i);
      const m = autoRe ? autoRe.exec(v) : null;
      if (m) maxAuto = Math.max(maxAuto, parseInt(m[1], 10));
    }

    // บริบทอ้างอิงข้ามตาราง (อ่านครั้งเดียว)
    const colValues = (name, col) => {
      const sh = ss.getSheetByName(name);
      if (!sh || sh.getLastRow() < 2) return [];
      const hs = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(h => h.toString().trim());
      const ci = hs.indexOf(col);
      return ci === -1 ? [] : sh.getRange(2, ci + 1, sh.getLastRow() - 1, 1).getDisplayValues().map(r => r[0].toString().trim()).filter(Boolean);
    };
    const knownBranches = {}, knownChannels = {}, knownChannelNames = {};
    if (table === 'Members') colValues('Branches', 'Branch Code').forEach(v => { knownBranches[v] = true; });
    if (table === 'Branches' || table === 'GiftMappings') {
      colValues('Branches', 'Channel').concat(colValues('Channels', 'Channel Name'), colValues('Channels', 'Channel ID')).forEach(v => { knownChannels[v.toLowerCase()] = true; });
    }
    if (table === 'Channels') colValues('Channels', 'Channel Name').forEach(v => { knownChannelNames[v.toLowerCase()] = true; });

    const seen = {}, outRows = [], skipped = [], errors = [], warnings = [], generated = [];
    const edits = [], changes = [];
    let skippedCount = 0, errorCount = 0, warningCount = 0, generatedCount = 0, changeCount = 0, sameCount = 0;
    const note = (list, cnt, item) => { if (list.length < PRODUCT_IMPORT_REPORT_CAP_) list.push(item); return cnt + 1; };

    const unknownChannels = v => cellText_(v).split(/[,;\n]+/).map(t => t.trim()).filter(t => t && !/^(\*|all|ทั้งหมด)$/i.test(t) && !knownChannels[t.toLowerCase()]);
    // แถวของรหัสที่มีอยู่แล้ว (โหมดแก้ไขรายการเดิม — Branches / GiftMappings)
    const updateRow = (line, id, key, get, fail, warn) => {
      let hits = existing[key], seenKey = key;
      const at = (i, h) => cellText_(data[i][headers.indexOf(h)]);
      if (table === 'Branches' && hits.length > 1) { // รหัสเดียวหลายช่องทาง = แถวละช่องทาง ต้องใช้ Channel ชี้แถว
        hits = hits.filter(i => at(i, 'Channel').toLowerCase() === get('Channel').toLowerCase());
        seenKey = key + '|' + get('Channel').toLowerCase();
      }
      if (hits.length !== 1) return fail(spec.idField + ' นี้มีหลายแถวในชีต' + (table === 'Branches' ? ' ใส่ Channel ให้ตรงกับแถวที่จะแก้' : ' ระบุไม่ได้ว่าจะแก้แถวไหน'));
      if (seen[seenKey]) { skippedCount = note(skipped, skippedCount, { line: line, sku: id, reason: spec.idField + ' ซ้ำกันในไฟล์' }); return; }
      const i = hits[0], vals = {}, diffs = [];
      const put = (h, v) => { if (headers.indexOf(h) > -1 && importTextDiffers_(v, at(i, h))) { vals[h] = v; diffs.push({ col: h, from: at(i, h), to: v }); } };
      spec.free.forEach(h => { if (get(h) !== '') put(h, sanitizeSheetText_(get(h))); });
      if (table === 'GiftMappings') {
        if (get('Status') !== '') {
          const st = statusFromInput_(get('Status'));
          if (st === null) return fail("Status ต้องเป็น 'เปิด' หรือ 'ปิด' (หรือเว้นว่าง = ไม่เปลี่ยน)");
          put('Status', st);
        }
        const now = h => vals[h] !== undefined ? vals[h] : at(i, h);
        if (now('Status') !== 'ปิด' && (!now('Target Mobile (SKU or Group)') || !['Brand Gifts'].concat(GIFT_SET_COLS_).some(h => now(h)))) return fail('เงื่อนไขที่เปิดใช้ต้องมีสินค้าเป้าหมายและของแถมอย่างน้อยหนึ่งช่อง');
      }
      seen[seenKey] = true;
      if (vals['Channel'] !== undefined) unknownChannels(vals['Channel']).forEach(t => warn("Channel '" + t + "' ยังไม่มีในระบบ ตรวจตัวสะกดอีกครั้ง"));
      if (!diffs.length) { sameCount++; return; }
      edits.push({ row: i + 1, id: id, vals: vals });
      changeCount = note(changes, changeCount, { line: line, sku: id, diffs: diffs });
    };

    rowsIn.forEach((r, idx) => {
      const line = idx + 2;
      const get = (k) => importCell_(r, k);
      let id = get(spec.idField);
      const fail = (reason) => { errorCount = note(errors, errorCount, { line: line, sku: id, reason: reason }); };
      const warn = (reason) => { warningCount = note(warnings, warningCount, { line: line, sku: id, reason: reason }); };

      const needsAutoId = !id && !!spec.autoId; // เว้นว่าง = ให้ระบบออกเลขต่อจากสูงสุด — จองเลขหลังตรวจผ่านเท่านั้น (แถวที่ถูกปฏิเสธไม่กินเลข)
      if (!needsAutoId) {
        if (!id) return fail('ไม่มี ' + spec.idField);
        if (id.length > 64 || /^[=+\-@]/.test(id) || /[\u0000-\u001f]/.test(id)) return fail(spec.idField + ' ไม่ถูกต้อง (ยาวเกิน 64 ตัวอักษร หรือขึ้นต้นด้วย = + - @)');
        if (isSciNotation_(id)) return fail(spec.idField + ' เป็นเลขวิทยาศาสตร์ (' + id + ') — Excel แปลงตัวเลขยาวจนข้อมูลเดิมหาย ให้ตั้งคอลัมน์เป็นข้อความ (Text) ก่อนวางข้อมูล แล้วนำเข้าใหม่');
      }
      const key = needsAutoId ? '' : idKey(id);
      if (update && !needsAutoId && existing[key]) return updateRow(line, id, key, get, fail, warn);
      if (!needsAutoId && seen[key]) { skippedCount = note(skipped, skippedCount, { line: line, sku: id, reason: spec.idField + ' ซ้ำกันในไฟล์' }); return; }
      if (!needsAutoId && !replace && existing[key]) { skippedCount = note(skipped, skippedCount, { line: line, sku: id, reason: 'มี ' + spec.idField + ' นี้ในระบบแล้ว' + (spec.ciId ? ' (ไม่สนตัวพิมพ์เล็ก/ใหญ่)' : '') }); return; }

      const obj = {};
      spec.free.forEach(f => { obj[f] = sanitizeSheetText_(get(f)); });
      obj[spec.idField] = id;

      if (table === 'Branches') {
        if (!obj['Branch Name']) return fail('ไม่มี Branch Name');
        if (!obj['Channel']) return fail('ไม่มี Channel (สาขาที่ไม่มี Channel จะไม่แสดงในหน้าสั่งจอง)');
        if (!knownChannels[obj['Channel'].toLowerCase()]) { warn("Channel '" + obj['Channel'] + "' ยังไม่มีในระบบ — จะเกิดเป็นช่องทางใหม่ในหน้าสั่งจอง ตรวจตัวสะกดอีกครั้ง"); knownChannels[obj['Channel'].toLowerCase()] = true; }
      } else if (table === 'Channels') {
        if (!obj['Channel Name']) return fail('ไม่มี Channel Name');
        if (knownChannelNames[obj['Channel Name'].toLowerCase()]) warn("ชื่อช่องทาง '" + obj['Channel Name'] + "' ซ้ำกับที่มีอยู่แล้ว");
        knownChannelNames[obj['Channel Name'].toLowerCase()] = true;
      } else if (table === 'GiftMappings') {
        if (!obj['Target Mobile (SKU or Group)']) return fail('ไม่มี Target Mobile (SKU or Group) — ใส่ SKU/ชื่อสินค้า/กลุ่มสินค้า หรือ * = ทุกรุ่น');
        if (!obj['Brand Gifts'] && !GIFT_SET_COLS_.some(c => obj[c])) return fail('ไม่มีของแถม — ต้องมี Brand Gifts หรือ Channel Gifts อย่างน้อยหนึ่งช่อง');
        const stIn = get('Status').toLowerCase();
        if (stIn === '' || stIn === 'เปิด' || stIn === 'active') obj['Status'] = 'เปิด';
        else if (stIn === 'ปิด' || stIn === 'inactive') obj['Status'] = 'ปิด';
        else return fail("Status ต้องเป็น 'เปิด' หรือ 'ปิด' (หรือเว้นว่าง = เปิด)");
        obj['Channel'].split(/[,;\n]+/).map(t => t.trim()).filter(t => t && !/^(\*|all|ทั้งหมด)$/i.test(t)).forEach(t => { if (!knownChannels[t.toLowerCase()]) warn("Channel '" + t + "' ยังไม่มีในระบบ — เงื่อนไขนี้จะไม่ตรงกับช่องทางใด ตรวจตัวสะกดอีกครั้ง"); });
      } else if (table === 'Members') {
        if (!/^[A-Za-z0-9._@\-]{3,50}$/.test(id)) return fail('Username ใช้ได้เฉพาะ A-Z a-z 0-9 . _ @ - ความยาว 3-50 ตัวอักษร');
        const roleIn = get('Role').toLowerCase();
        const role = IMPORT_MEMBER_ROLES_.filter(x => x.toLowerCase() === roleIn)[0];
        if (!role) return fail('Role ต้องเป็น Admin, Manager หรือ Sales');
        obj['Role'] = role;
        if (!obj['Name']) return fail('ไม่มี Name');
        let branch = get('Branch Code');
        if (!branch) { if (role === 'Admin') branch = 'ALL'; else return fail("ไม่มี Branch Code (Manager/Sales ต้องระบุสาขา หรือ ALL ถ้าเห็นทุกสาขา)"); }
        if (branch !== 'ALL' && !knownBranches[branch]) return fail("ไม่พบ Branch Code '" + branch + "' ในชีต Branches (นำเข้าสาขาก่อน)");
        obj['Branch Code'] = branch;
        const menuTokens = get('Accessible Menus').split(/[,;\n]+/).map(t => t.trim()).filter(Boolean);
        if (menuTokens.some(t => !/^[A-Za-z0-9_*\-]+$/.test(t))) return fail("Accessible Menus ใช้ได้เฉพาะรหัสเมนู (ตัวอักษร/ตัวเลข) คั่นด้วยจุลภาค หรือ *");
        obj['Accessible Menus'] = menuTokens.join(',');
        if (role === 'Admin') warn('สร้างผู้ใช้สิทธิ์ Admin (เข้าถึงได้ทุกอย่าง)');
        else if (branch === 'ALL') warn('ผู้ใช้ ' + role + ' ตั้งสาขาเป็น ALL — เห็นข้อมูลทุกสาขา');
        const pw = get('Password');
        if (pw === '') {
          generatedCount++;
          obj['Password'] = '';
          if (!dryRun) { const g = Utilities.getUuid().replace(/-/g, '').slice(0, 16); generated.push({ username: id, password: g }); obj['Password'] = hashPassword_(g); }
        } else if (looksLikePasswordHash_(pw)) {
          obj['Password'] = pw;
        } else if (pw.length < PW_MIN_LENGTH_) {
          return fail('รหัสผ่านต้องมีอย่างน้อย ' + PW_MIN_LENGTH_ + ' ตัวอักษร (หรือเว้นว่างให้ระบบสุ่มให้)');
        } else {
          obj['Password'] = dryRun ? '' : hashPassword_(pw);
        }
      } else if (table === 'Target') {
        const rawTarget = get('เป้า').replace(/,/g, '');
        if (!rawTarget) return fail('ไม่มี เป้า');
        const num = Number(rawTarget);
        if (!isFinite(num) || num < 0) return fail('เป้า ต้องเป็นตัวเลขที่มากกว่าหรือเท่ากับ 0');
        obj['เป้า'] = num;
      }
      if (needsAutoId) {
        id = spec.autoId.prefix + String(++maxAuto).padStart(spec.autoId.pad, '0');
        obj[spec.idField] = id;
      } else {
        seen[key] = true;
      }
      outRows.push(headers.map(h => obj[h] !== undefined ? obj[h] : ''));
    });

    if (!dryRun && edits.length > 0) {
      writeImportEdits_(sheet, headers, edits, []);
      clearTableCache_(table);
      logAudit_(secureUser.Username, "IMPORT_" + table.toUpperCase(), "Updated " + edits.length + " " + table + " row(s) from import: " + edits.slice(0, 10).map(e => e.id).join(','));
    }
    if (!dryRun && outRows.length > 0) {
      if (replace) {
        for (let r = sheet.getLastRow(); r >= 2; r--) sheet.deleteRow(r);
      }
      const startRow = sheet.getLastRow() + 1;
      spec.textCols.forEach(c => { const ci = headers.indexOf(c); if (ci > -1) sheet.getRange(startRow, ci + 1, outRows.length, 1).setNumberFormat('@'); });
      skuAsText_(sheet, outRows, startRow, headers.indexOf('SKU'));
      sheet.getRange(startRow, 1, outRows.length, headers.length).setValues(outRows);
      clearTableCache_(table);
      logAudit_(secureUser.Username, "IMPORT_" + table.toUpperCase(), "Imported " + outRows.length + " " + table + " row(s) from CSV" + (replace ? " (replaced existing)" : "") + " (skipped " + skippedCount + ", rejected " + errorCount + ")");
    }
    const res = { status: 'success', table: table, dryRun: dryRun, replace: replace, total: rowsIn.length, created: outRows.length, update: update, updated: edits.length, changes: changes, sameCount: sameCount, skippedCount: skippedCount, errorCount: errorCount, warningCount: warningCount, skipped: skipped, errors: errors, warnings: warnings, generatedCount: generatedCount };
    if (!dryRun && generated.length > 0) res.generatedPasswords = generated; // แสดงครั้งเดียวหลังนำเข้า — ไม่เก็บไว้ที่ใด
    return res;
  } catch (e) {
    return { status: 'error', message: errMsg_(e) };
  } finally {
    lock.releaseLock();
  }
}

// นำเข้า CSV: แปลงวันเปิดตัวจากไฟล์ — '' = ไม่ระบุ; รับ ปี-เดือน-วัน / ปี/เดือน/วัน (ปี พ.ศ. >= 2400 แปลงเป็น ค.ศ. ให้); รูปแบบอื่น (เช่น 1/11/2026 ที่ Excel แปลงเอง) = null เพราะวัน/เดือนกำกวม
function importLaunchDate_(raw) {
  const t = (raw === null || raw === undefined ? '' : raw).toString().trim();
  if (!t) return '';
  const m = /^([0-9]{4})[-/]([0-9]{1,2})[-/]([0-9]{1,2})$/.exec(t);
  if (!m) return null;
  let y = Number(m[1]);
  if (y >= 2400) y -= 543;
  const s = String(y) + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  return bannerDateValid_(s) ? s : null;
}
