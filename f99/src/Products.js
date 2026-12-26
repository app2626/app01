// ===== สินค้า: กลุ่ม SKU, สเปค, วันเปิดตัว, แก้ราคา/สต็อกเร็ว, ยอดนิยม =====

// วันเปิดตัวสินค้า: คืน yyyy-MM-dd หรือ '' (ว่าง); ค่าที่ไม่ใช่วันที่จริงให้ error (ฟอร์มส่งมาจาก input type=date เสมอ)
function launchDateClean_(v) {
  const raw = (v === null || v === undefined) ? '' : v;
  const s = bannerDateStr_(raw);
  if (!s) {
    if (Object.prototype.toString.call(raw) !== '[object Date]' && raw.toString().trim() !== '') throw new Error("วันที่เปิดตัวไม่ถูกต้อง (ต้องเป็น ปี-เดือน-วัน เช่น 2026-11-01)");
    return '';
  }
  if (!bannerDateValid_(s)) throw new Error("วันที่เปิดตัวไม่ถูกต้อง: " + s);
  return s;
}

// วันเปิดตัวที่เก็บอยู่ในเซลล์ → yyyy-MM-dd; พิมพ์ในชีตเป็น วัน/เดือน/ปี (ค.ศ. หรือ พ.ศ.) ก็อ่านได้ (กติกาเดียวกับ grid.isoDate ฝั่ง client)
function storedLaunchDate_(cell) {
  const iso = bannerDateStr_(cell);
  if (iso) return iso;
  const m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/.exec(cellText_(cell));
  if (!m) return '';
  const y = Number(m[3]), s = (y > 2400 ? y - 543 : y) + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return bannerDateValid_(s) ? s : '';
}

// ===== ช่วงวันที่ขาย: เปิด/ปิดสินค้าเองตามวัน =====
// คอลัมน์ Status ในชีตไม่ถูกแก้ตามวัน — คำนวณตอนอ่าน จึงไม่ต้องมีตัวตั้งเวลา และตรงเวลาเสมอ
// p = object ที่มีคีย์ตามหัวคอลัมน์; 'live' = ขายได้, 'upcoming' = ยังไม่ถึงวันเริ่ม, 'expired' = เลยวันสิ้นสุด
function productSaleState_(p) { return bannerScheduleState_(storedLaunchDate_(p[PRODUCT_SALE_COLS_[0]]), storedLaunchDate_(p[PRODUCT_SALE_COLS_[1]])); }

// สินค้าสำหรับหน้าร้านและรายงาน: นอกช่วงขาย = Status 'ปิด' + 'Sale State' บอกเหตุผล (GET_TABLE Products ยังส่งค่าจริงให้หน้าจัดการสินค้า)
function productsOnSale_(list) {
  return list.map(p => {
    if (cellText_(p.Status) !== 'เปิด') return p;
    const s = productSaleState_(p);
    return s === 'live' ? p : Object.assign({}, p, { Status: 'ปิด', 'Sale State': s });
  });
}

// ตรวจวันเริ่ม/สิ้นสุดที่ส่งมา → [start, end]
function saleDatesClean_(start, end) {
  const out = [[start, 'วันเริ่มขาย'], [end, 'วันสิ้นสุดขาย']].map(x => {
    const s = storedLaunchDate_(x[0]);
    if ((!s && cellText_(x[0])) || (s && !bannerDateValid_(s))) throw new Error(x[1] + 'ไม่ถูกต้อง (ต้องเป็น ปี-เดือน-วัน)');
    return s;
  });
  if (out[0] && out[1] && out[0] > out[1]) throw new Error('วันสิ้นสุดขายต้องไม่ก่อนวันเริ่มขาย');
  return out;
}

// ตั้งวันขายให้หลาย SKU พร้อมกัน (ว่างทั้งคู่ = ล้างวันขาย); open = เปิดสถานะให้ SKU ที่ปิดอยู่ด้วย
function setSaleDates_(payload, secureUser, ss) {
  const lock = writeLock_();
  try {
    if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");
    payload = payload || {};
    const want = {}, dates = saleDatesClean_(payload.start, payload.end), open = payload.open === true && !!(dates[0] || dates[1]);
    (Array.isArray(payload.skus) ? payload.skus : []).forEach(s => { s = cellText_(s); if (s) want['_' + s] = true; });
    const n = Object.keys(want).length;
    if (!n) throw new Error('ยังไม่ได้เลือกสินค้า');
    if (n > BULK_DELETE_MAX_) throw new Error('ตั้งได้ครั้งละไม่เกิน ' + BULK_DELETE_MAX_ + ' รายการ');
    ensureProductSpecColumns_(ss);
    const sheet = ss.getSheetByName("Products");
    if (!sheet) throw new Error("ไม่พบชีต Products");
    const data = sheet.getDataRange().getDisplayValues(), h = data[0].map(cellText_), sku = h.indexOf('SKU'), st = h.indexOf('Status');
    if ([sku, st].concat(PRODUCT_SALE_COLS_.map(c => h.indexOf(c))).indexOf(-1) !== -1) throw new Error('โครงสร้างชีต Products ไม่ถูกต้อง (ไม่พบคอลัมน์ SKU / Status / วันขาย)');
    const edits = [];
    for (let i = 1; i < data.length; i++) {
      if (!want['_' + cellText_(data[i][sku])]) continue;
      const vals = {};
      PRODUCT_SALE_COLS_.forEach((c, k) => { vals[c] = dates[k]; });
      if (open && cellText_(data[i][st]) !== 'เปิด') vals.Status = 'เปิด';
      edits.push({ row: i + 1, vals: vals });
    }
    if (!edits.length) throw new Error('ไม่พบสินค้าที่เลือก กรุณารีเฟรชหน้า');
    writeImportEdits_(sheet, h, edits, PRODUCT_SALE_COLS_);
    clearTableCache_("Products");
    logAudit_(secureUser.Username, 'SALE_DATES', 'Set sale dates of ' + edits.length + ' SKU(s): ' + (dates[0] || '-') + ' to ' + (dates[1] || '-'));
    return { status: 'success', updated: edits.length, notFound: n - edits.length };
  } catch (e) {
    return { status: 'error', message: errMsg_(e) };
  } finally {
    lock.releaseLock();
  }
}

// เขียนแถวสินค้าใหม่ต่อท้ายชีต Products — บังคับคอลัมน์ Launch Date เป็นข้อความก่อน (กัน Sheets แปลงเป็น Date)
function writeProductRows_(sheet, headers, newRows) {
  const startRow = sheet.getLastRow() + 1;
  [PRODUCT_LAUNCH_COL_].concat(PRODUCT_SALE_COLS_).map(c => headers.indexOf(c)).forEach(ci => { if (ci !== -1) sheet.getRange(startRow, ci + 1, newRows.length, 1).setNumberFormat('@'); });
  skuAsText_(sheet, newRows, startRow, headers.indexOf('SKU'));
  sheet.getRange(startRow, 1, newRows.length, headers.length).setValues(newRows);
}

// เติมคอลัมน์สเปค/วันเปิดตัวที่ยังไม่มีในชีต Products (เพิ่มแค่หัวคอลัมน์ ไม่แตะข้อมูล)
// สเปคที่ว่างต้องคงว่าง: เดิมเดาจากชื่อรุ่นแล้วเขียนลงชีต ทำให้รุ่นใหม่ได้สเปคของรุ่นปีก่อน (เอาออก 2026-12-24)
function ensureProductSpecColumns_(ss) {
  try {
    const sheet = ss.getSheetByName("Products");
    if (!sheet) return;
    const lastCol = sheet.getLastColumn();
    if (lastCol < 1) return;
    let headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => h.toString().trim());
    const missingCols = PRODUCT_SPEC_COLS_.concat([PRODUCT_LAUNCH_COL_], PRODUCT_SALE_COLS_).filter(col => headers.indexOf(col) === -1);
    if (missingCols.length > 0) {
      const startCol = lastCol + 1;
      sheet.getRange(1, startCol, 1, missingCols.length)
        .setValues([missingCols])
        .setFontWeight("bold")
        .setBackground("#4F46E5")
        .setFontColor("#FFFFFF");
      headers = headers.concat(missingCols);
      clearTableCache_("Products");
      // คอลัมน์ Launch Date เป็นข้อความ yyyy-MM-dd: ตั้ง format @ ทั้งคอลัมน์ กัน Sheets แปลงเป็น Date เอง
      [PRODUCT_LAUNCH_COL_].concat(PRODUCT_SALE_COLS_).forEach(c => {
        if (missingCols.indexOf(c) !== -1 && sheet.getMaxRows() >= 2) sheet.getRange(2, headers.indexOf(c) + 1, sheet.getMaxRows() - 1, 1).setNumberFormat('@');
      });
    }
  } catch (e) {}
}

function buildAutoProductName_(model, color) {
  return [model, color].map(s => (s || '').toString().trim()).filter(Boolean).join(' ');
}

// พอร์ตมาจากโปรเจกต์ f8 (ฟีเจอร์ "เพิ่ม/แก้ไขสินค้าแบบหลาย SKU", 2026-09-19) — ปรับให้เข้ากับ f9:
// ผ่าน sanitizeSheetText_ ทุกฟิลด์ข้อความอิสระ (f8 ต้นทางยังไม่มีจุดนี้ ตามคอนเวนชัน SAVE_RECORD_FREE_TEXT_COLS_ ของ f9 เอง)
// และไม่แตะ Category options ของ f9 (6 หมวด รวม สมาร์ทวอทช์/หูฟัง ซึ่ง f8 ยังไม่มี) — ฟังก์ชันนี้ไม่ hardcode รายการหมวดหมู่อยู่แล้ว จึงใช้ได้ตรงๆ
function saveProductGroup_(payload, secureUser, ss) {
  const lock = writeLock_();
  try {
    if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");

    const shared = payload.shared || {};
    const model = (shared['Model'] || '').toString().trim();
    if (!model) throw new Error("กรุณาระบุ Model");

    const variantsIn = Array.isArray(payload.variants) ? payload.variants : [];
    if (variantsIn.length === 0) throw new Error("กรุณาเพิ่มอย่างน้อย 1 SKU");

    ensureProductSpecColumns_(ss);
    const sheet = ss.getSheetByName("Products");
    if (!sheet) throw new Error("ไม่พบชีต Products กรุณากด Auto Setup ก่อน");
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => h.toString().trim());
    const modelIdx = headers.indexOf('Model');
    const skuIdx = headers.indexOf('SKU');
    if (modelIdx === -1 || skuIdx === -1) throw new Error("โครงสร้างชีต Products ไม่ถูกต้อง (ไม่พบคอลัมน์ Model/SKU)");

    const data = sheet.getDataRange().getValues();

    // หา Model เดิม (ถ้ามี) — แถวแรกที่เจอใช้เป็นต้นแบบฟิลด์ร่วมตอน append
    let firstExistingRow = null;
    for (let i = 1; i < data.length; i++) {
      if ((data[i][modelIdx] || '').toString().trim() === model) { firstExistingRow = data[i]; break; }
    }
    const isAppend = !!firstExistingRow;

    let sharedForRows;
    if (isAppend) {
      // append เข้าสินค้าเดิม — ใช้ฟิลด์ร่วมจากแถวเดิมในชีตเสมอ (ผ่าน sanitize มาแล้วตอนสร้าง/แก้ไขครั้งก่อน ไม่ต้อง sanitize ซ้ำ) ไม่ใช้ค่าที่ client ส่งมา
      sharedForRows = {};
      headers.forEach((h, i) => { sharedForRows[h] = firstExistingRow[i]; });
    } else {
      sharedForRows = shared;
      sharedForRows['Model'] = model;
      PRODUCT_GROUP_FREE_TEXT_FIELDS_.forEach(f => { sharedForRows[f] = sanitizeSheetText_((sharedForRows[f] || '').toString().trim()); });
    }

    // วันเปิดตัว: append เข้า Model เดิมคงค่าของแถวเดิม; สินค้าใหม่ใช้ค่าจากฟอร์ม ว่างให้ = วันนี้ (ขึ้นป้าย NEW อัตโนมัติ)
    if (isAppend) sharedForRows[PRODUCT_LAUNCH_COL_] = storedLaunchDate_(sharedForRows[PRODUCT_LAUNCH_COL_]);
    else sharedForRows[PRODUCT_LAUNCH_COL_] = launchDateClean_(sharedForRows[PRODUCT_LAUNCH_COL_]) || todayThai_();
    if (isAppend) PRODUCT_SALE_COLS_.forEach(c => { sharedForRows[c] = storedLaunchDate_(sharedForRows[c]); });
    else saleDatesClean_(sharedForRows[PRODUCT_SALE_COLS_[0]], sharedForRows[PRODUCT_SALE_COLS_[1]]).forEach((v, k) => { sharedForRows[PRODUCT_SALE_COLS_[k]] = v; });

    // ราคาเป็นฟิลด์ร่วมของสินค้า (ทุก SKU ของสินค้าเดียวกันใช้ราคาเดียวกัน) — ตรวจครั้งเดียวจากค่าที่จะใช้จริง
    const sharedPrice = parseFloat(sharedForRows['Price']);
    if (isNaN(sharedPrice) || sharedPrice < 0) throw new Error("กรุณาระบุราคาให้ถูกต้อง");
    sharedForRows['Price'] = sharedPrice;
    // ความจุเป็นฟิลด์ร่วมของสินค้าเช่นเดียวกับราคา — ทุก SKU ของ Model เดียวกันใช้ความจุเดียวกัน มีแค่สีที่ต่างกันต่อแถว
    const sharedCapacity = (sharedForRows['Capacity'] || '').toString().trim();
    sharedForRows['Capacity'] = sharedCapacity;
    // ความจุเป็นฟิลด์บังคับ (owner request 2026-09-19); Marketing Model ว่าง = ใช้ Model (ลดช่องที่ต้องกรอก 2026-12-15)
    if (!(sharedForRows['Marketing Model'] || '').toString().trim()) sharedForRows['Marketing Model'] = sanitizeSheetText_(model);
    if (!sharedCapacity) throw new Error("กรุณาระบุความจุ");
    // สินค้าใหม่ต้องมีหมวดหมู่เสมอ — หมวดว่างทำให้สินค้าหายจากหน้าร้าน/รายงานที่กรองตามหมวด (append ใช้ค่าจากแถวเดิม ไม่บังคับ)
    if (!isAppend && !(sharedForRows['Category'] || '').toString().trim()) throw new Error("กรุณาเลือกหมวดหมู่สินค้า");

    // SKU เป็นรหัสหลักของทั้งชีต ต้องไม่ซ้ำทั้งกันเองในฟอร์มและกับ SKU ใดๆ ที่มีอยู่แล้วในระบบ (รวมถึง SKU เดิมของสินค้านี้เองตอน append)
    const existingSkus = {};
    for (let i = 1; i < data.length; i++) {
      const s = (data[i][skuIdx] || '').toString().trim();
      if (s) existingSkus[s] = true;
    }

    const seenSku = {};
    const newRows = variantsIn.map(v => {
      const sku = (v.sku || '').toString().trim();
      if (!sku) throw new Error("กรุณาระบุ SKU ให้ครบทุกแถว");
      if (seenSku[sku]) throw new Error("SKU ซ้ำกันในฟอร์ม: " + sku);
      if (existingSkus[sku]) throw new Error("SKU ซ้ำกับสินค้าอื่นที่มีอยู่แล้วในระบบ: " + sku);
      seenSku[sku] = true;

      const stock = parseInt(v.stock, 10);
      if (!Number.isInteger(stock) || stock < 0) throw new Error("สต๊อกของ SKU " + sku + " ไม่ถูกต้อง");

      const color = sanitizeSheetText_((v.color || '').toString().trim());
      const rowObj = Object.assign({}, sharedForRows, {
        'SKU': sku,
        'Color': color,
        'Stock': stock,
        'Product Name': sanitizeSheetText_(buildAutoProductName_(model, color))
      });
      // รูปเฉพาะ SKU นี้ (ถ้ามี) แทนที่รูปเริ่มต้นของสินค้าเฉพาะแถวนี้แถวเดียว
      const perSkuImage = (v.image || '').toString().trim();
      if (perSkuImage) rowObj['Image URL'] = sanitizeSheetText_(perSkuImage);
      return headers.map(h => rowObj[h] !== undefined ? rowObj[h] : '');
    });

    writeProductRows_(sheet, headers, newRows);
    clearTableCache_("Products");
    logAudit_(secureUser.Username, isAppend ? "INSERT_PRODUCT_SKUS" : "INSERT_PRODUCT_GROUP",
      (isAppend ? "Added " + newRows.length + " SKU(s) to existing product: " : "Created product: ") + model + " (" + newRows.length + " SKUs)");

    return { status: 'success', model: model, skuCount: newRows.length, appended: isAppend };
  } catch(e) {
    return { status: 'error', message: errMsg_(e) };
  } finally {
    lock.releaseLock();
  }
}

// แก้ไขสินค้าเดิมทั้งกลุ่ม (ทุก SKU ของ Model เดียวกัน) ในคำขอเดียว — คู่กับ saveProductGroup_ ด้านบน
// ลบแถวเดิมทั้งหมดของ originalModel แล้วเขียนชุด SKU ใหม่ทั้งหมดแทน (เพิ่ม/ลบ/แก้ SKU ได้อิสระในหน้าเดียว)
// ห้ามเปลี่ยนชื่อ Model ผ่านฟังก์ชันนี้ (ฟอร์มฝั่ง client ล็อกฟิลด์ Model ไว้แล้ว แต่ตรวจซ้ำฝั่ง server) — กัน SKU เดิมหลุดกลุ่ม/ชนกับ Model อื่นโดยไม่ตั้งใจ
function updateProductGroup_(payload, secureUser, ss) {
  const lock = writeLock_();
  try {
    if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");

    const originalModel = (payload.originalModel || '').toString().trim();
    if (!originalModel) throw new Error("ไม่พบ Model ที่จะแก้ไข");

    const shared = payload.shared || {};
    // เทียบ Model ที่ client ส่งมากับของเดิมก่อน sanitize เสมอ (ฟอร์มฝั่ง client ล็อกฟิลด์นี้ไว้ ค่าที่ส่งมาควรตรงเป๊ะกับของเดิม) — sanitize อาจเติม ' นำหน้าทำให้เทียบตรงๆ ผิดพลาดได้
    const submittedModel = (shared['Model'] || '').toString().trim();
    if (submittedModel && submittedModel !== originalModel) throw new Error("ไม่สามารถเปลี่ยนชื่อ Model ผ่านฟอร์มแก้ไขนี้ได้");

    PRODUCT_GROUP_FREE_TEXT_FIELDS_.forEach(f => { shared[f] = sanitizeSheetText_((shared[f] || '').toString().trim()); });

    const variantsIn = Array.isArray(payload.variants) ? payload.variants : [];
    if (variantsIn.length === 0) throw new Error("กรุณาเหลืออย่างน้อย 1 SKU (ถ้าต้องการลบสินค้าทั้งหมด กรุณาลบทีละแถวจากตารางแทน)");

    // ราคาเป็นฟิลด์ร่วมของสินค้า (ทุก SKU ใช้ราคาเดียวกัน) — ตรวจครั้งเดียวจากค่าที่ client ส่งมา
    const sharedPrice = parseFloat(shared['Price']);
    if (isNaN(sharedPrice) || sharedPrice < 0) throw new Error("กรุณาระบุราคาให้ถูกต้อง");
    shared['Price'] = sharedPrice;
    // ความจุเป็นฟิลด์ร่วมของสินค้าเช่นเดียวกับราคา — ทุก SKU ของ Model เดียวกันใช้ความจุเดียวกัน มีแค่สีที่ต่างกันต่อแถว
    const sharedCapacity = (shared['Capacity'] || '').toString().trim();
    shared['Capacity'] = sharedCapacity;
    // ความจุเป็นฟิลด์บังคับ (owner request 2026-09-19); Marketing Model ว่าง = ใช้ Model (ลดช่องที่ต้องกรอก 2026-12-15)
    if (!(shared['Marketing Model'] || '').toString().trim()) shared['Marketing Model'] = sanitizeSheetText_(originalModel);
    if (!sharedCapacity) throw new Error("กรุณาระบุความจุ");
    // ห้ามบันทึกหมวดหมู่ว่างทับของเดิม — เคยเกิดเมื่อฟอร์มไม่มีตัวเลือกของหมวดนั้น (เช่น แท็บเล็ต) แล้ว select ส่งค่าว่างมา
    if (!(shared['Category'] || '').toString().trim()) throw new Error("กรุณาเลือกหมวดหมู่สินค้า");

    ensureProductSpecColumns_(ss);
    const sheet = ss.getSheetByName("Products");
    if (!sheet) throw new Error("ไม่พบชีต Products");
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => h.toString().trim());
    const modelIdx = headers.indexOf('Model');
    const skuIdx = headers.indexOf('SKU');
    if (modelIdx === -1 || skuIdx === -1) throw new Error("โครงสร้างชีต Products ไม่ถูกต้อง (ไม่พบคอลัมน์ Model/SKU)");

    const data = sheet.getDataRange().getValues();
    const hasExisting = data.some((row, i) => i > 0 && (row[modelIdx] || '').toString().trim() === originalModel);
    if (!hasExisting) throw new Error("ไม่พบสินค้า Model \"" + originalModel + "\" ในระบบ (อาจถูกลบไปแล้ว กรุณารีเฟรชหน้า)");

    // วันเปิดตัว: ฟอร์มส่งมา = ใช้ค่านั้น (ว่างได้ = ไม่ใช่สินค้าใหม่); ไม่ได้ส่งคีย์นี้มา (client เก่า) = คงค่าเดิมของสินค้า ไม่ให้ถูกล้าง
    if (Object.prototype.hasOwnProperty.call(shared, PRODUCT_LAUNCH_COL_)) {
      shared[PRODUCT_LAUNCH_COL_] = launchDateClean_(shared[PRODUCT_LAUNCH_COL_]);
    } else {
      const ldIdx0 = headers.indexOf(PRODUCT_LAUNCH_COL_);
      const firstRow0 = data.find((row, i) => i > 0 && (row[modelIdx] || '').toString().trim() === originalModel);
      shared[PRODUCT_LAUNCH_COL_] = (ldIdx0 !== -1 && firstRow0) ? storedLaunchDate_(firstRow0[ldIdx0]) : '';
    }

    // วันขาย: ไม่ได้ส่งคีย์มา = คงค่าเดิมของรุ่น
    const saleRow = data.find((row, i) => i > 0 && cellText_(row[modelIdx]) === originalModel), saleIn = c => {
      if (Object.prototype.hasOwnProperty.call(shared, c)) return shared[c];
      const ci = headers.indexOf(c); return ci === -1 || !saleRow ? '' : storedLaunchDate_(saleRow[ci]);
    };
    saleDatesClean_(saleIn(PRODUCT_SALE_COLS_[0]), saleIn(PRODUCT_SALE_COLS_[1])).forEach((v, k) => { shared[PRODUCT_SALE_COLS_[k]] = v; });

    // สต็อกจริงตอนนี้ของแต่ละ SKU ในรุ่นนี้ (ดู stockWas ด้านล่าง)
    const stockCi = headers.indexOf('Stock'), stockNow = {}, stockAdjusted = [];
    data.forEach((row, i) => { if (i > 0 && cellText_(row[modelIdx]) === originalModel) stockNow[cellText_(row[skuIdx])] = parseInt(row[stockCi], 10) || 0; });

    // SKU ต้องไม่ซ้ำกับสินค้า "อื่น" ที่ไม่ใช่กลุ่มที่กำลังแก้ไข — แถวเดิมของกลุ่มนี้กำลังจะถูกลบแล้วเขียนใหม่อยู่แล้ว จึงชนกันเองไม่ได้ (อนุญาตให้คง SKU เดิมไว้ได้ตามปกติ)
    const otherSkus = {};
    for (let i = 1; i < data.length; i++) {
      if ((data[i][modelIdx] || '').toString().trim() === originalModel) continue;
      const s = (data[i][skuIdx] || '').toString().trim();
      if (s) otherSkus[s] = true;
    }

    const seenSku = {};
    const newRows = variantsIn.map(v => {
      const sku = (v.sku || '').toString().trim();
      if (!sku) throw new Error("กรุณาระบุ SKU ให้ครบทุกแถว");
      if (seenSku[sku]) throw new Error("SKU ซ้ำกันในฟอร์ม: " + sku);
      if (otherSkus[sku]) throw new Error("SKU ซ้ำกับสินค้าอื่นที่มีอยู่แล้วในระบบ: " + sku);
      seenSku[sku] = true;

      let stock = parseInt(v.stock, 10);
      if (!Number.isInteger(stock) || stock < 0) throw new Error("สต๊อกของ SKU " + sku + " ไม่ถูกต้อง");
      // stockWas = เลขที่ฟอร์มโหลดมา, origSku = รหัสตอนเปิดฟอร์ม: มีคนจองระหว่างที่ฟอร์มเปิดอยู่ บันทึกเฉพาะส่วนที่แก้ บวกกับสต็อกจริงตอนนี้
      const was = parseInt(v.stockWas, 10), cur = stockNow[cellText_(v.origSku) || sku];
      if (Number.isInteger(was) && cur !== undefined && cur !== was) {
        const saved = Math.max(0, cur + stock - was);
        if (saved !== stock) stockAdjusted.push({ sku: sku, typed: stock, saved: saved });
        stock = saved;
      }

      const color = sanitizeSheetText_((v.color || '').toString().trim());
      const rowObj = Object.assign({}, shared, {
        'Model': originalModel,
        'SKU': sku,
        'Color': color,
        'Stock': stock,
        'Product Name': sanitizeSheetText_(buildAutoProductName_(originalModel, color))
      });
      const perSkuImage = (v.image || '').toString().trim();
      if (perSkuImage) rowObj['Image URL'] = sanitizeSheetText_(perSkuImage);
      return headers.map(h => rowObj[h] !== undefined ? rowObj[h] : '');
    });

    // ลบแถวเดิมทั้งหมดของ Model นี้ (ไล่จากล่างขึ้นบนกันเลขแถวเลื่อน) แล้วเขียนแถวใหม่ทั้งหมดแทน
    for (let i = data.length - 1; i >= 1; i--) {
      if ((data[i][modelIdx] || '').toString().trim() === originalModel) sheet.deleteRow(i + 1);
    }
    writeProductRows_(sheet, headers, newRows);
    clearTableCache_("Products");
    logAudit_(secureUser.Username, "UPDATE_PRODUCT_GROUP", "Updated product: " + originalModel + " (" + newRows.length + " SKUs)");

    return { status: 'success', model: originalModel, skuCount: newRows.length, stockAdjusted: stockAdjusted };
  } catch(e) {
    return { status: 'error', message: errMsg_(e) };
  } finally {
    lock.releaseLock();
  }
}

// 6. ระบบแก้ไขราคา/ราคาเดิม/สต๊อกแบบกลุ่มด่วน (Bulk Quick Price & Stock Editor สำหรับ Admin)
function bulkUpdateProducts_(payload, secureUser, ss) {
  const lock = writeLock_();
  try {
    if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");
    const updates = Array.isArray(payload && payload.updates) ? payload.updates : [];
    if (updates.length === 0) throw new Error("ไม่มีรายการที่เปลี่ยนแปลง");

    ensureProductSpecColumns_(ss);
    const sheet = ss.getSheetByName("Products");
    if (!sheet) throw new Error("ไม่พบชีต Products");
    const data = sheet.getDataRange().getValues();
    if (data.length <= 1) throw new Error("ไม่มีข้อมูลสินค้าในชีต");
    const headers = data[0].map(h => h.toString().trim());
    const skuIdx = headers.indexOf("SKU");
    const priceIdx = headers.indexOf("Price");
    const origPriceIdx = headers.indexOf("Original Price");
    const stockIdx = headers.indexOf("Stock");
    const statusIdx = headers.indexOf("Status");

    // หน้า "แก้ไขราคา/สต๊อกด่วน" ส่งคีย์แบบ SKU/Price/'Original Price'/'Stock Qty'/Status ส่วน API เดิมใช้ sku/price/originalPrice/stock/status — รับทั้งสองแบบ
    // (เดิมอ่านได้แค่แบบหลัง ทำให้หน้าจอบันทึกแล้วไม่มีอะไรเปลี่ยนแต่ขึ้นว่าสำเร็จ)
    const pick = (u, names) => { for (let k = 0; k < names.length; k++) { if (u[names[k]] !== undefined) return u[names[k]]; } return undefined; };
    const updMap = {};
    updates.forEach(raw => {
      if (!raw || typeof raw !== 'object') return;
      const s = (pick(raw, ['sku', 'SKU']) || '').toString().trim();
      if (s) updMap[s] = { sku: s, price: pick(raw, ['price', 'Price']), originalPrice: pick(raw, ['originalPrice', 'Original Price']), stock: pick(raw, ['stock', 'Stock', 'Stock Qty']), stockAdd: pick(raw, ['stockAdd', 'Stock Add']), status: pick(raw, ['status', 'Status']) };
    });

    let updatedCount = 0;
    for (let i = 1; i < data.length; i++) {
      const sku = (data[i][skuIdx] || '').toString().trim();
      const u = updMap[sku];
      if (!u) continue;
      if (priceIdx > -1 && u.price !== undefined && u.price !== '') {
        const p = parseFloat(u.price);
        if (!isNaN(p) && p >= 0) data[i][priceIdx] = p;
      }
      if (origPriceIdx > -1 && u.originalPrice !== undefined) {
        if (u.originalPrice === '' || u.originalPrice === null) data[i][origPriceIdx] = '';
        else {
          const op = parseFloat(u.originalPrice);
          if (!isNaN(op) && op >= 0) data[i][origPriceIdx] = op;
        }
      }
      // เพิ่ม/ลดสต๊อกแบบบวกกับค่าจริงในชีตตอนบันทึก (อยู่ใต้ lock) — ไม่ทับด้วยตัวเลขที่ค้างบนหน้าจอ ผลลัพธ์ไม่ต่ำกว่า 0
      if (stockIdx > -1 && u.stockAdd !== undefined && u.stockAdd !== '' && u.stockAdd !== null) {
        const add = parseInt(u.stockAdd, 10);
        if (Number.isInteger(add) && add !== 0) data[i][stockIdx] = Math.max(0, (parseInt(data[i][stockIdx], 10) || 0) + add);
      }
      if (stockIdx > -1 && u.stock !== undefined && u.stock !== '') {
        const st = parseInt(u.stock, 10);
        if (Number.isInteger(st) && st >= 0) data[i][stockIdx] = st;
      }
      if (statusIdx > -1 && (u.status === 'เปิด' || u.status === 'ปิด')) {
        data[i][statusIdx] = u.status;
      }
      updatedCount++;
    }

    if (updatedCount > 0) {
      const outData = data.slice(1);
      skuAsText_(sheet, outData, 2, headers.indexOf('SKU'));
      sheet.getRange(2, 1, outData.length, headers.length).setValues(outData);
      clearTableCache_("Products");
      logAudit_(secureUser.Username, "BULK_UPDATE_PRODUCTS", "Updated " + updatedCount + " SKU(s)");
    }
    return { status: 'success', updatedCount: updatedCount };
  } catch (e) {
    return { status: 'error', message: errMsg_(e) };
  } finally {
    lock.releaseLock();
  }
}

// ===== ยอดนิยม (ชั้น "ยอดนิยมตอนนี้" บนหน้าร้าน): รุ่น (Model) ที่ถูกจองมากสุด =====
// ส่งให้ทุก role เห็นเฉพาะ "ชื่อรุ่นเรียงตามอันดับ" — ไม่มีตัวเลขยอด/สาขา/ข้อมูลลูกค้าเลย (ผลรวมทุกสาขา แต่ไม่รั่วรายละเอียดข้ามสาขา)
// ช่วงเวลาไล่ขยาย 7 → 30 → 365 วัน จนมีอย่างน้อย POPULAR_MIN_MODELS_ รุ่น (ช่วงแคมเปญเงียบๆ ยังมีอันดับให้โชว์); cache 30 นาทีกันอ่านชีต Orders ทุกครั้งที่โหลดหน้า
var POPULAR_CACHE_KEY_ = 'POPULAR_MODELS_V1';
var POPULAR_TOP_N_ = 8;
var POPULAR_MIN_MODELS_ = 4;
var POPULAR_WINDOWS_DAYS_ = [7, 30, 365];

function getPopularModels_(ss, now) {
  const cache = CacheService.getScriptCache();
  try { const hit = cache.get(POPULAR_CACHE_KEY_); if (hit) return JSON.parse(hit); } catch (e) {}
  let result = [];
  try {
    const sheet = ss.getSheetByName("Orders");
    if (sheet && sheet.getLastRow() >= 2) {
      const lastCol = sheet.getLastColumn();
      const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => h.toString().trim());
      const skuI = headers.indexOf("SKU"), qtyI = headers.indexOf("Qty"), tsI = headers.indexOf("Timestamp"), stI = headers.indexOf("Order Status");
      if (skuI > -1 && tsI > -1) {
        // SKU -> Model เฉพาะสินค้าขายปกติที่เปิดอยู่ (ของแถม/ส่วนลด/รุ่นที่ไม่มี Model ไม่นับ — หน้าร้านไม่แสดงเป็นการ์ดอยู่แล้ว)
        const modelOfSku = {};
        getTableDataAsJson_(ss.getSheetByName("Products")).forEach(p => {
          const model = (p.Model || '').toString().trim();
          if (!model || model === '-') return;
          if ((p.Category || '').toString().includes('ของแถม')) return;
          if ((p.Status || '').toString().trim() !== 'เปิด' || productSaleState_(p) !== 'live') return;
          modelOfSku[(p.SKU || '').toString().trim()] = model;
        });
        const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues();
        const times = sheet.getRange(2, tsI + 1, rows.length, 1).getDisplayValues();
        const nowMs = (now || new Date()).getTime();
        const events = [];
        rows.forEach((r, ri) => {
          const sku = (r[skuI] || '').toString().trim();
          const model = modelOfSku[sku];
          if (!model) return;
          if (stI > -1 && (r[stI] || '').toString().trim() === 'Cancelled') return;
          const t = savedTimeMs_(times[ri][0]);
          if (isNaN(t)) return;
          const q = qtyI > -1 ? (parseInt(r[qtyI], 10) || 1) : 1;
          events.push({ model: model, t: t, q: q > 0 ? q : 1 });
        });
        for (let w = 0; w < POPULAR_WINDOWS_DAYS_.length; w++) {
          const since = nowMs - POPULAR_WINDOWS_DAYS_[w] * 86400000;
          const tally = {};
          events.forEach(e => { if (e.t >= since && e.t <= nowMs + 86400000) tally[e.model] = (tally[e.model] || 0) + e.q; });
          const ranked = Object.keys(tally).sort((a, b) => (tally[b] - tally[a]) || (a < b ? -1 : a > b ? 1 : 0));
          if (ranked.length >= POPULAR_MIN_MODELS_ || w === POPULAR_WINDOWS_DAYS_.length - 1) { result = ranked.slice(0, POPULAR_TOP_N_); break; }
        }
      }
    }
  } catch (e) { result = []; }
  try { cache.put(POPULAR_CACHE_KEY_, JSON.stringify(result), 1800); } catch (e) {}
  return result;
}
