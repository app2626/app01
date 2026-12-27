// ===== บันทึก/ลบ/เปลี่ยนสถานะรายการของตารางทั่วไป =====

// ===== ความปลอดภัยของข้อมูล (2026-12-23) =====
function recordIdField_(tableName) {
  if (!Object.prototype.hasOwnProperty.call(RECORD_TABLES_, tableName)) throw new Error("Permission Denied: แก้ไขหรือลบข้อมูลของตารางนี้ทางนี้ไม่ได้");
  return RECORD_TABLES_[tableName];
}

var STALE_ROW_MSG_ = "รายการนี้ถูกลบหรือเปลี่ยนไปแล้วระหว่างที่เปิดฟอร์มอยู่ กรุณารีเฟรชหน้าแล้วลองใหม่ (ยังไม่มีการบันทึก)";

// หาแถวจริง (1-based) ของรายการที่กำลังแก้: ใช้แถวที่ client จำไว้เมื่อยังเป็นรายการเดิม ไม่งั้นค้นทั้งชีต
// matches(i) = แถว i ของ data (0-based, แถว 0 = หัวคอลัมน์) เป็นรายการเดิมหรือไม่; ไม่พบ หรือพบหลายแถวจนระบุไม่ได้ = ปฏิเสธ
function locateRow_(rowCount, rowIndex, matches) {
  if (rowIndex >= 2 && rowIndex <= rowCount && matches(rowIndex - 1)) return rowIndex;
  const hits = [];
  for (let i = 1; i < rowCount; i++) if (matches(i)) hits.push(i + 1);
  if (hits.length !== 1) throw new Error(STALE_ROW_MSG_);
  return hits[0];
}

// ข้อความปฏิเสธเมื่อยังมีผู้ใช้งานผูกกับรหัสสาขา (want = { รหัส: true }); ไม่มี = ''
function branchStaffMsg_(ss, want, what) {
  const staff = getTableDataAsJson_(ss.getSheetByName("Members"), true).filter(m => want[cellText_(m['Branch Code'])]).map(m => cellText_(m.Username));
  return staff.length ? what + "ไม่ได้ ยังมีผู้ใช้งาน " + staff.length + " บัญชีผูกอยู่: " + staff.slice(0, 5).join(', ') + (staff.length > 5 ? ' ...' : '') + " กรุณาย้ายผู้ใช้งานไปสาขาอื่นก่อน" : '';
}

// ก่อนลบสาขา หรือเปลี่ยนรหัสสาขา (renaming): codes = รหัสที่จะไม่เหลือแถวในชีต Branches แล้ว (รหัสเดียวมีได้หลายแถว แถวละช่องทาง)
// มีพนักงานผูกอยู่ = error; มีใบจองเก่า = status 'confirm' ให้หน้าเว็บถามก่อน แล้วส่ง confirmed:true มาอีกครั้ง; ไม่มีอะไรติด = null
function branchDeleteBlock_(ss, codes, confirmed, renaming) {
  if (!codes.length) return null;
  const want = {};
  codes.forEach(c => { want[c] = true; });
  const staffMsg = branchStaffMsg_(ss, want, renaming ? "เปลี่ยนรหัสสาขา" : "ลบสาขา");
  if (staffMsg) return { status: 'error', message: staffMsg };
  if (confirmed) return null;
  const os = ss.getSheetByName("Orders");
  if (!os || os.getLastRow() < 2) return null;
  const oh = os.getRange(1, 1, 1, os.getLastColumn()).getValues()[0].map(cellText_), idI = oh.indexOf("OrderID"), brI = oh.indexOf("Branch Code");
  if (idI === -1 || brI === -1) return null;
  const n = os.getLastRow() - 1, ids = os.getRange(2, idI + 1, n, 1).getDisplayValues(), brs = os.getRange(2, brI + 1, n, 1).getDisplayValues(), seen = {};
  for (let i = 0; i < n; i++) if (want[cellText_(brs[i][0])]) seen[cellText_(ids[i][0])] = true;
  const orderCount = Object.keys(seen).length;
  return orderCount ? { status: 'confirm', orderCount: orderCount, message: (renaming ? "รหัสสาขาเดิมมีใบจอง " + orderCount + " ใบ ใบจองจะยังใช้รหัสเดิม" : "สาขาที่จะลบมีใบจองเดิม " + orderCount + " ใบ ใบจองจะยังอยู่") + " แต่รายงานจะไม่พบชื่อและแอเรียของใบจองเหล่านั้น" } : null;
}

function saveRecord_(tableName, dataObj, idField, secureUser, ss, confirmed) {
  const lock = writeLock_();
  try {
    // Orders ต้องผ่าน UPDATE_FULL_ORDER เท่านั้น — สายนี้ไม่ obfuscate PII, ไม่ปรับสต๊อก และไม่มีข้อจำกัด per-field ของ Manager
    if (tableName === 'Orders') throw new Error("Permission Denied: Orders แก้ไขได้ผ่านหน้าจัดการออเดอร์เท่านั้น");
    if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");
    idField = recordIdField_(tableName);
    if (tableName === 'Products') ensureProductSpecColumns_(ss);
    if (tableName === 'Coupons') ensureCouponsSheet_(ss);
    if (tableName === 'GiftMappings') ensureGiftSetColumns_(ss);
    // ชีตเสริม (Channels, Promotions, Interests, OrderStatus, Target, ...) ไม่ถูกสร้างตอนติดตั้งแล้ว — สร้างตอนบันทึกรายการแรก
    if (!ss.getSheetByName(tableName)) ensureSheet_(ss, tableName);
    const sheet = ss.getSheetByName(tableName); const data = sheet.getDataRange().getDisplayValues(); const headers = data[0].map(h => h.toString().trim()); let idIndex = headers.indexOf(idField); let rowIndex = -1;
    if (idIndex === -1) throw new Error("โครงสร้างชีต " + tableName + " ไม่ถูกต้อง (ไม่พบคอลัมน์ " + idField + ")");
    // แก้ไข (ส่ง _rowIndex มา): แถวต้องยังเป็นรายการเดิม — เทียบกับรหัสก่อนแก้ (_orig.id; ไม่ส่งมา = รหัสในฟอร์ม) แล้วค้นใหม่ถ้าแถวเลื่อน
    // เดิมเชื่อเลขแถวจาก client ตรงๆ: มีคนลบแถวด้านบนระหว่างเปิดฟอร์ม = เขียนทับรายการอื่น และเลขแถวที่เกินชีตกลายเป็นการเพิ่มแถวใหม่
    // Branches: รหัสเดียวมีได้หลายแถว (แถวละช่องทาง) จึงเทียบช่องทางเดิม (_orig.channel) ด้วย
    // สร้างใหม่ (ไม่มี _rowIndex): รหัสที่มีอยู่แล้วถูกปฏิเสธ ไม่อัปเดตทับ
    const newId = cellText_(dataObj[idField]);
    if (dataObj._rowIndex !== undefined && dataObj._rowIndex !== null && dataObj._rowIndex !== '') {
      const orig = (dataObj._orig && typeof dataObj._orig === 'object') ? dataObj._orig : {};
      const origId = orig.id !== undefined ? cellText_(orig.id) : newId;
      const chIdx = (tableName === 'Branches' && orig.channel !== undefined) ? headers.indexOf('Channel') : -1;
      rowIndex = locateRow_(data.length, parseInt(dataObj._rowIndex, 10), i => cellText_(data[i][idIndex]) === origId && (chIdx === -1 || cellText_(data[i][chIdx]) === cellText_(orig.channel)));
      if (newId !== origId && data.some((r, i) => i > 0 && cellText_(r[idIndex]) === newId)) throw new Error("เปลี่ยน " + idField + " เป็น \"" + newId + "\" ไม่ได้ เพราะมีรายการอื่นใช้อยู่แล้ว");
      // เปลี่ยนรหัสสาขาที่ยังมีพนักงาน = พนักงานหลุดจากสาขา (Members อ้างรหัสเดิม) — ห้ามเหมือนการลบ เว้นแต่รหัสเดิมยังเหลือแถวอื่น (อีกช่องทาง)
      if (tableName === 'Branches' && newId !== origId && data.filter((r, i) => i > 0 && cellText_(r[idIndex]) === origId).length === 1) {
        const block = branchDeleteBlock_(ss, [origId], confirmed, true);
        if (block) return block;
      }
    } else if (newId) {
      if (data.some((r, i) => i > 0 && cellText_(r[idIndex]) === newId)) throw new Error("มีรายการที่ใช้ " + idField + " \"" + newId + "\" อยู่แล้ว — หากต้องการแก้ไขรายการเดิม กรุณากดปุ่มแก้ไขที่รายการนั้นแทน");
    }
    // GiftMappings: เงื่อนไขที่เปิดใช้ต้องมีสินค้าเป้าหมาย + ของแถมอย่างน้อยหนึ่งช่อง (กฎเดียวกับ CSV import) — แถวที่ปิดอยู่บันทึกได้ตามเดิม
    if (tableName === "GiftMappings" && (dataObj.Status || '').toString().trim() !== 'ปิด') {
      const gmVal = k => (dataObj[k] === undefined || dataObj[k] === null ? '' : dataObj[k]).toString().trim();
      if (!gmVal('Target Mobile (SKU or Group)')) throw new Error("กรุณาระบุสินค้าที่จะได้ของแถม (รุ่น / กลุ่มสินค้า / SKU หรือ * = ทุกรุ่น)");
      if (!gmVal('Brand Gifts') && !GIFT_SET_COLS_.some(c => gmVal(c))) throw new Error("กรุณาเลือกของแถมแบรนด์ หรือของแถมช่องทางอย่างน้อยหนึ่งรายการ");
    }
    // Branches: ต้องมีช่องทางขาย รหัส และชื่อสาขา — ช่องทางพิมพ์ชื่อใหม่ได้ (ไม่ต้องสร้างในหน้าช่องทางขายก่อน); ค่าเดิมที่ไม่ได้แก้ไม่ตรวจซ้ำ
    if (tableName === "Branches") {
      ['Channel', 'Branch Code', 'Branch Name'].forEach(k => {
        const v = (dataObj[k] === undefined || dataObj[k] === null ? '' : dataObj[k]).toString().trim();
        const ci = headers.indexOf(k);
        const prev = (rowIndex > -1 && ci > -1) ? data[rowIndex - 1][ci].toString().trim() : null;
        if (!v && prev !== '') throw new Error(k === 'Channel' ? "กรุณาระบุช่องทางขายของสาขา" : k === 'Branch Code' ? "กรุณาระบุรหัสสาขา" : "กรุณาระบุชื่อสาขา");
        dataObj[k] = v;
      });
    }
    // Members: สาขาต้องมีจริงในชีต Branches (หรือ ALL) และ Manager/Sales ห้ามว่าง — เดิมเป็นช่องพิมพ์อิสระ พิมพ์ผิดแล้วพนักงานล็อกอินได้แต่ไม่เห็นสาขา
    // ค่าที่ไม่ได้เปลี่ยนจากที่เก็บอยู่ไม่ตรวจซ้ำ (แถวเก่าที่รหัสสาขาถูกลบไปแล้วยังแก้ชื่อ/รหัสผ่านได้)
    if (tableName === "Members") {
      const role = roleOf_(dataObj.Role);
      const rIdx = headers.indexOf("Role");
      const prevRole = (rowIndex > -1 && rIdx > -1) ? cellText_(data[rowIndex - 1][rIdx]) : null;
      if (!role && cellText_(dataObj.Role) !== prevRole) throw new Error("บทบาทต้องเป็น Admin, Manager หรือ Sales");
      if (roleOf_(prevRole) === 'Admin' && role !== 'Admin' && !data.some((r, i) => i > 0 && i !== rowIndex - 1 && roleOf_(r[rIdx]) === 'Admin')) throw new Error("ต้องมี Admin อย่างน้อย 1 บัญชี กรุณาตั้ง Admin คนอื่นก่อนเปลี่ยนบทบาทบัญชีนี้");
      if (role) dataObj.Role = role; // เก็บคำที่สะกดตรงเสมอ
      const bIdx = headers.indexOf("Branch Code");
      let branch = (dataObj['Branch Code'] === undefined || dataObj['Branch Code'] === null ? '' : dataObj['Branch Code']).toString().trim();
      const prevBranch = (rowIndex > -1 && bIdx > -1) ? data[rowIndex - 1][bIdx].toString().trim() : null;
      if (branch !== prevBranch) {
        if (!branch) {
          if (role !== 'Admin') throw new Error("กรุณาเลือกสาขา (Manager/Sales ต้องระบุสาขา หรือ ALL ถ้าเห็นทุกสาขา)");
          branch = 'ALL';
        }
        if (branch !== 'ALL') {
          const bSheet = ss.getSheetByName("Branches");
          const known = bSheet ? getTableDataAsJson_(bSheet, true).some(b => (b['Branch Code'] === undefined || b['Branch Code'] === null ? '' : b['Branch Code']).toString().trim() === branch) : false;
          if (!known) throw new Error("ไม่พบสาขา \"" + branch + "\" ในข้อมูลสาขา — เพิ่มสาขาก่อน หรือเลือกสาขาที่มีอยู่");
        }
      }
      dataObj['Branch Code'] = branch;
    }
    // Coupons: วันที่เก็บเป็นข้อความ yyyy-MM-dd เสมอ (ค่าที่อ่านไม่ได้ถูกปฏิเสธ เว้นแต่เป็นค่าเดิมที่ไม่ได้แก้)
    const couponDateCols = tableName === 'Coupons' ? ['Start Date', 'Expiry Date'] : [];
    couponDateCols.forEach(k => {
      const raw = (dataObj[k] === undefined || dataObj[k] === null ? '' : dataObj[k]).toString().trim();
      const ci = headers.indexOf(k);
      const prev = (rowIndex > -1 && ci > -1) ? data[rowIndex - 1][ci].toString().trim() : null;
      if (!raw) { dataObj[k] = ''; return; }
      const d = parseCouponDate_(raw, false);
      if (!d) { if (raw === prev) return; throw new Error((k === 'Start Date' ? 'วันเริ่มใช้' : 'วันหมดอายุ') + " ไม่ถูกต้อง — ใช้รูปแบบ ปี-เดือน-วัน เช่น 2026-12-31"); }
      dataObj[k] = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    });
    if (couponDateCols.length && dataObj['Start Date'] && dataObj['Expiry Date'] && /^\d{4}-\d{2}-\d{2}$/.test(dataObj['Start Date']) && /^\d{4}-\d{2}-\d{2}$/.test(dataObj['Expiry Date']) && dataObj['Start Date'] > dataObj['Expiry Date']) {
      throw new Error("วันเริ่มใช้ต้องไม่หลังวันหมดอายุ");
    }
    let generatedPassword = null;
    if (tableName === "Members") {
      if (!dataObj.Password || dataObj.Password.trim() === "") {
        if (rowIndex > -1) {
          dataObj.Password = data[rowIndex - 1][headers.indexOf("Password")];
        } else {
          // สมาชิกใหม่เว้นรหัสผ่านว่าง — สุ่มรหัสผ่านแบบเดียวกับ initialAdmin ใน setupDatabase (ห้าม hardcode ค่าเดาง่ายอย่าง "1234")
          generatedPassword = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
          dataObj.Password = hashPassword_(generatedPassword);
        }
      } else if (!looksLikePasswordHash_(dataObj.Password)) {
        if (dataObj.Password.length < PW_MIN_LENGTH_) throw new Error("รหัสผ่านต้องมีอย่างน้อย " + PW_MIN_LENGTH_ + " ตัวอักษร");
        if (dataObj.Password.length > 100) throw new Error("รหัสผ่านยาวเกินไป (ไม่เกิน 100 ตัวอักษร)");
        dataObj.Password = hashPassword_(dataObj.Password);
      }
    }
    // กัน formula injection (rule 24) — เดิม saveRecord_ (CRUD กลางของ Products/Branches/Channels/Promotions/Interests/GiftMappings/AutoPromotions/Members)
    // ไม่เคยผ่าน sanitizeSheetText_ เลยสักคอลัมน์ ทั้งที่เป็นจุดที่ Admin พิมพ์ข้อความอิสระบ่อยที่สุดในระบบ — ห้ามครอบคอลัมน์ตัวเลข/select/ID
    // (เช่น Value ที่ตั้งใจติดลบ) จึงใช้เฉพาะคอลัมน์ใน free ของทะเบียน TABLES_ ไม่ blanket-apply ทั้งแถว
    if (tableName === 'Target') {
      const targetKey = headers.find(k => k !== idField && (k === 'เป้า' || k.indexOf('เป้า') > -1 || k.toLowerCase().indexOf('target') > -1)) || headers[1] || 'เป้า';
      const areaVal = (dataObj[idField] || '').toString().trim();
      if (!areaVal) throw new Error("กรุณาระบุ Area / สาขา / พนักงาน");
      const rawGoal = (dataObj[targetKey] === undefined || dataObj[targetKey] === null ? '' : String(dataObj[targetKey])).replace(/,/g, '').trim();
      const numGoal = Number(rawGoal);
      if (rawGoal === '' || isNaN(numGoal) || numGoal < 0) throw new Error("เป้าต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป");
    }
    const freeTextCols = TABLES_[tableName].free || [];
    let rowData = headers.map(h => dataObj[h] !== undefined ? (freeTextCols.includes(h) ? sanitizeSheetText_(dataObj[h]) : dataObj[h]) : "");
    const skuCi = headers.indexOf('SKU');
    if (skuCi > -1) skuAsText_(sheet, [rowData], rowIndex > -1 ? rowIndex : sheet.getLastRow() + 1, skuCi);
    if (rowIndex > -1) { sheet.getRange(rowIndex, 1, 1, rowData.length).setValues([rowData]); logAudit_(secureUser.Username, "UPDATE", "Updated " + tableName); } else { sheet.appendRow(rowData); logAudit_(secureUser.Username, "INSERT", "Added to " + tableName); }
    // วันที่ของคูปองต้องเป็นเซลล์ข้อความ — ไม่งั้น Sheets แปลงเป็น Date แล้วอ่านกลับเป็นรูปแบบตามภาษาของชีต (แบบเดียวกับ writeBannerDates_)
    if (couponDateCols.length) {
      const wRow = rowIndex > -1 ? rowIndex : sheet.getLastRow();
      couponDateCols.forEach(k => { const ci = headers.indexOf(k); if (ci > -1 && dataObj[k]) { const cell = sheet.getRange(wRow, ci + 1); cell.setNumberFormat('@'); cell.setValue(dataObj[k]); } });
    }
    clearTableCache_(tableName);
    return generatedPassword ? { status: 'success', generatedPassword: generatedPassword } : { status: 'success' };
  } catch(e) {
    return { status: 'error', message: errMsg_(e) };
  } finally {
    lock.releaseLock();
  }
}

// ลบใบจองทั้งใบ (เรียกใต้ lock) — ลำดับเดียวกับตอนจองและตอนยกเลิก: คืนสต๊อก → ลบแถว → ประวัติ (2026-12-27)
// ลบไม่ครบ = อ่านใหม่ว่ายังเหลือแถวไหนจริง แล้วตั้งสต๊อกตามแถวที่หายไปแล้วเท่านั้น สั่งลบซ้ำจึงคืนสต๊อกไม่ซ้ำและไม่ขาด
// (เดิมลบแถวทีละแถวก่อนแล้วค่อยคืนสต๊อก ล้มตรงกลาง = ใบจองหายแต่สต๊อกไม่กลับ)
function deleteOrder_(sheet, data, idIndex, idValue, secureUser, ss, lock) {
  const prodSheet = ss.getSheetByName("Products"), prodData = prodSheet.getDataRange().getValues();
  const pSkuIdx = prodData[0].indexOf("SKU"), pStockIdx = prodData[0].indexOf("Stock");
  const skuIdx = data[0].indexOf("SKU"), qtyIdx = data[0].indexOf("Qty"), statusIdx = data[0].indexOf("Order Status");
  const branchIdx = data[0].indexOf("Branch Code"), remarkIdx = data[0].indexOf("Remark"), nameIdx = data[0].indexOf("Product Name");
  const rows = [];
  for (let i = 1; i < data.length; i++) {
    if (data[i][idIndex] != idValue) continue;
    const sku = data[i][skuIdx], live = data[i][statusIdx] !== 'Cancelled';
    // ของแถมที่ตอน checkout สต๊อกไม่พอ (processGift) ไม่เคยตัดสต๊อกจริง — ต้องเช็คจาก marker "รอสต๊อกของแถม" ที่ Remark ของแถวนั้นโดยตรง
    // ไม่ใช่เดาจากสต๊อกปัจจุบัน เพราะสต๊อกอาจถูกเติม/ตัดจากรายการอื่นไปแล้วหลัง checkout ทำให้เดาผิดทั้งสองทาง
    const back = live && sku && sku !== 'DISCOUNT' && !(remarkIdx > -1 && cellText_(data[i][remarkIdx]) === 'รอสต๊อกของแถม');
    rows.push({
      row: i + 1, text: JSON.stringify(data[i]), sku: sku, qty: parseInt(data[i][qtyIdx] || 0), branch: data[i][branchIdx],
      prod: back ? prodData.findIndex((p, k) => k > 0 && p[pSkuIdx] == sku) : -1,
      coupon: live && nameIdx > -1 ? couponCodeOfRow_(sku, data[i][nameIdx]) : ''
    });
  }
  if (!rows.length) return { status: 'error', message: 'Record not found' };

  // ตั้งสต๊อก = ค่าก่อนลบ + จำนวนของแถวที่ถูกลบแล้ว
  const setStock = gone => {
    if (!rows.some(r => r.prod > -1)) return;
    prodSheet.getRange(2, pStockIdx + 1, prodData.length - 1, 1).setValues(prodData.slice(1).map((p, k) => {
      const mine = gone.filter(r => r.prod === k + 1);
      return [mine.length ? mine.reduce((sum, r) => sum + r.qty, parseInt(p[pStockIdx] || 0)) : p[pStockIdx]];
    }));
    clearTableCache_("Products"); // สต๊อกเปลี่ยนแล้วต้องเคลียร์ cache — ไม่งั้น POS เห็นสต๊อกเก่าได้ถึง 6 ชม.
  };
  let failed = null;
  try {
    setStock(rows);
    deleteRows_(sheet, rows.map(r => r.row));
    SpreadsheetApp.flush();
  } catch (e) {
    failed = e;
    try {
      const left = sheet.getDataRange().getDisplayValues().filter(r => r[idIndex] == idValue).map(r => JSON.stringify(r));
      rows.forEach(r => { const k = left.indexOf(r.text); r.left = k > -1; if (r.left) left.splice(k, 1); });
      setStock(rows.filter(r => !r.left));
      SpreadsheetApp.flush();
    } catch (e2) {
      logAudit_(secureUser.Username, "DELETE_ORDER_ERROR", "Order " + idValue + " was not deleted completely AND the stock could not be set again - check the order and Products stock by hand: " + e2);
      throw failed;
    }
  }
  const gone = rows.filter(r => !r.left);
  if (gone.length) {
    lock.saved = true;
    const now = nowText_(), inv = gone.filter(r => r.prod > -1).map(r => [generateId_('INV'), now, r.sku, "DELETE (REVERT)", r.qty, r.branch, secureUser.Username]);
    try { appendInventoryLog_(ss.getSheetByName("InventoryLog"), inv); } catch (invErr) {
      logAudit_(secureUser.Username, "DELETE_ORDER_WARN", "Order " + idValue + " deleted but InventoryLog was not written: " + invErr);
    }
    const codes = gone.map(r => r.coupon).filter(Boolean);
    if (codes.length) shiftCouponUsage_(ss, codes, -1, idValue, secureUser.Username);
    logAudit_(secureUser.Username, "DELETE_ORDER", "Deleted Order ID: " + idValue + " (" + gone.length + (gone.length < rows.length ? " of " + rows.length : "") + " rows)");
  }
  if (gone.length < rows.length) throw (gone.length ? new Error("ลบใบจองได้ไม่ครบทุกรายการ กรุณากดลบอีกครั้ง") : failed);
  return { status: 'success' };
}

function deleteRecord_(tableName, idValue, secureUser, ss, confirmed) {
    const lock = writeLock_();
    try {
      if (tableName !== 'Orders' && secureUser.Role !== 'Admin') {
        return { status: 'error', message: 'Permission Denied: Admin only' };
      }
      const idField = tableName === 'Orders' ? 'OrderID' : recordIdField_(tableName);
      const sheet = ss.getSheetByName(tableName);
      if (!sheet) return { status: 'error', message: 'Record not found' };
      const data = sheet.getDataRange().getDisplayValues(); 
      const idIndex = data[0].map(cellText_).indexOf(idField);
      if (idIndex === -1) return { status: 'error', message: 'โครงสร้างชีต ' + tableName + ' ไม่ถูกต้อง (ไม่พบคอลัมน์ ' + idField + ')' };
  
      if (tableName === 'Orders') {
        if (secureUser.Role !== 'Admin') return { status: 'error', message: 'ไม่มีสิทธิ์ลบรายการออเดอร์' };
        return deleteOrder_(sheet, data, idIndex, idValue, secureUser, ss, lock);
      } else {
        if (tableName === 'Members' && cellText_(idValue).toLowerCase() === cellText_(secureUser.Username).toLowerCase()) return { status: 'error', message: 'ลบบัญชีของตัวเองที่กำลังใช้งานอยู่ไม่ได้' };
        if (tableName === 'Branches' && data.filter((r, i) => i > 0 && r[idIndex] == idValue).length === 1) {
          const block = branchDeleteBlock_(ss, [cellText_(idValue)], confirmed);
          if (block) return block;
        }
        for (let i = 1; i < data.length; i++) {
          if (data[i][idIndex] == idValue) {
            sheet.deleteRow(i + 1); 
            logAudit_(secureUser.Username, "DELETE", "Deleted ID: " + idValue + " from " + tableName); 
            clearTableCache_(tableName);
            return { status: 'success' }; 
          }
        }
      }
      return { status: 'error', message: 'Record not found' };
    } catch(e) {
    return { status: 'error', message: errMsg_(e) };
  } finally {
    lock.releaseLock();
  }
}

// ลบหลายรายการพร้อมกัน (Admin) — ตารางและคอลัมน์ ID มาจากตารางกำหนดฝั่งนี้เท่านั้น (ไม่เชื่อ idField จาก client)
// ลบแถวแรกที่ ID ตรงของแต่ละค่า (เหมือน deleteRecord_ ทีละรายการ); ID ที่ไม่พบรายงานใน notFound; ไม่ลบบัญชีของตัวเอง
var BULK_DELETE_MAX_ = 200;

function deleteRecords_(payload, secureUser, ss) {
  const lock = writeLock_();
  try {
    if (secureUser.Role !== 'Admin') return { status: 'error', message: 'Permission Denied: Admin only' };
    const table = ((payload && payload.tableName) || '').toString();
    const spec = Object.prototype.hasOwnProperty.call(BULK_DELETE_TABLES_, table) ? BULK_DELETE_TABLES_[table] : null;
    if (!spec) return { status: 'error', message: 'ไม่รองรับการลบหลายรายการของตาราง: ' + table };
    const raw = Array.isArray(payload.idValues) ? payload.idValues : [];
    const ids = [];
    const seen = {};
    raw.forEach(v => { const t = (v === null || v === undefined ? '' : v).toString().trim(); if (t && !seen[t]) { seen[t] = true; ids.push(t); } });
    if (ids.length === 0) return { status: 'error', message: 'ยังไม่ได้เลือกรายการ' };
    if (ids.length > BULK_DELETE_MAX_) return { status: 'error', message: 'ลบได้ครั้งละไม่เกิน ' + BULK_DELETE_MAX_ + ' รายการ (เลือกมา ' + ids.length + ')' };
    const sheet = ss.getSheetByName(table);
    if (!sheet) return { status: 'error', message: 'ไม่พบชีต ' + table };
    const data = sheet.getDataRange().getDisplayValues();
    const idIdx = data[0].map(h => h.toString().trim()).indexOf(spec.idField);
    if (idIdx === -1) return { status: 'error', message: 'โครงสร้างชีต ' + table + ' ไม่ถูกต้อง (ไม่พบคอลัมน์ ' + spec.idField + ')' };
    const want = {};
    ids.forEach(id => { want[id] = true; });
    const rowsToDelete = [], deletedIds = [], found = {}, protectedIds = [];
    for (let i = 1; i < data.length; i++) {
      const v = (data[i][idIdx] || '').toString().trim();
      if (!want[v] || found[v]) continue;
      found[v] = true;
      if (table === 'Members' && v.toLowerCase() === (secureUser.Username || '').toString().toLowerCase()) { protectedIds.push(v); continue; }
      rowsToDelete.push(i + 1);
      deletedIds.push(v);
    }
    if (table === 'Branches') {
      // ลบแถวแรกของแต่ละรหัส — ตรวจเฉพาะรหัสที่จะไม่เหลือแถวแล้ว; ติดรายการเดียว = ไม่ลบทั้งชุด
      const block = branchDeleteBlock_(ss, deletedIds.filter(id => data.filter((r, i) => i > 0 && cellText_(r[idIdx]) === id).length === 1), payload.confirmed === true);
      if (block) return block;
    }
    for (let k = rowsToDelete.length - 1; k >= 0; k--) sheet.deleteRow(rowsToDelete[k]);
    const notFound = ids.filter(id => !found[id]);
    if (rowsToDelete.length > 0) {
      clearTableCache_(table);
      logAudit_(secureUser.Username, "BULK_DELETE", "Deleted " + rowsToDelete.length + " row(s) from " + table + ": " + deletedIds.slice(0, 10).join(','));
    }
    return { status: 'success', deleted: rowsToDelete.length, notFound: notFound, protectedIds: protectedIds };
  } catch (e) {
    return { status: 'error', message: errMsg_(e) };
  } finally {
    lock.releaseLock();
  }
}

// เปิด/ปิด หลายรายการพร้อมกัน (Admin) — เฉพาะตารางที่มีคอลัมน์ Status จริง; คอลัมน์ ID มาจากตารางฝั่งนี้ ไม่เชื่อ client
function bulkSetStatus_(payload, secureUser, ss) {
  const lock = writeLock_();
  try {
    if (secureUser.Role !== 'Admin') return { status: 'error', message: 'Permission Denied: Admin only' };
    const table = ((payload && payload.tableName) || '').toString();
    const spec = Object.prototype.hasOwnProperty.call(BULK_STATUS_TABLES_, table) ? BULK_STATUS_TABLES_[table] : null;
    if (!spec) return { status: 'error', message: 'ไม่รองรับการเปลี่ยนสถานะหลายรายการของตาราง: ' + table };
    const target = (payload.status === undefined || payload.status === null || String(payload.status).trim() === '') ? null : statusFromInput_(payload.status);
    if (target === null) return { status: 'error', message: "สถานะต้องเป็น 'เปิด' หรือ 'ปิด'" };
    const raw = Array.isArray(payload.idValues) ? payload.idValues : [];
    const ids = [], seen = {};
    raw.forEach(v => { const t = (v === null || v === undefined ? '' : v).toString().trim(); if (t && !seen[t]) { seen[t] = true; ids.push(t); } });
    if (ids.length === 0) return { status: 'error', message: 'ยังไม่ได้เลือกรายการ' };
    if (ids.length > BULK_DELETE_MAX_) return { status: 'error', message: 'เปลี่ยนได้ครั้งละไม่เกิน ' + BULK_DELETE_MAX_ + ' รายการ (เลือกมา ' + ids.length + ')' };
    const sheet = ss.getSheetByName(table);
    if (!sheet) return { status: 'error', message: 'ไม่พบชีต ' + table };
    const data = sheet.getDataRange().getDisplayValues();
    const headers = data[0].map(h => h.toString().trim());
    const idIdx = headers.indexOf(spec.idField), stIdx = headers.indexOf('Status');
    if (idIdx === -1 || stIdx === -1) return { status: 'error', message: 'โครงสร้างชีต ' + table + ' ไม่ถูกต้อง (ไม่พบคอลัมน์ ' + spec.idField + ' หรือ Status)' };
    const want = {};
    ids.forEach(id => { want[id] = true; });
    const found = {};
    let updated = 0, unchanged = 0;
    for (let i = 1; i < data.length; i++) {
      const v = (data[i][idIdx] || '').toString().trim();
      if (!want[v] || found[v]) continue;
      found[v] = true;
      const cur = (data[i][stIdx] || '').toString().trim();
      if (cur === target) { unchanged++; continue; }
      sheet.getRange(i + 1, stIdx + 1).setValue(target);
      updated++;
    }
    const notFound = ids.filter(id => !found[id]);
    if (updated > 0) {
      clearTableCache_(table);
      logAudit_(secureUser.Username, "BULK_STATUS", "Set " + updated + " row(s) in " + table + " to " + target);
    }
    return { status: 'success', updated: updated, unchanged: unchanged, notFound: notFound, newStatus: target };
  } catch (e) {
    return { status: 'error', message: errMsg_(e) };
  } finally {
    lock.releaseLock();
  }
}
