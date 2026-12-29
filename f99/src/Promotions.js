// ===== ของแถม 3 ชุด และส่วนลดซื้อคู่อัตโนมัติ (โค้ดส่วนลดอยู่ใน Coupons.js) =====

// ของแถมช่องทาง 3 ชุด: คอลัมน์เดิม "Channel Gifts" = ชุดที่ 1, คอลัมน์ใหม่ต่อท้าย = ชุดที่ 2 และ 3 (ลูกค้าเลือกรับได้ชุดเดียวต่อสินค้า 1 รายการ)
var GIFT_SET_COLS_ = ["Channel Gifts", "Channel Gifts 2", "Channel Gifts 3"];

// จัดคอลัมน์ชุดที่ 2/3 ของชีต GiftMappings ให้อยู่ถัดจาก "Channel Gifts" (… Channel Gifts, Channel Gifts 2, Channel Gifts 3, Status)
// ยังไม่มี = แทรกคอลัมน์ใหม่, มีแล้วแต่อยู่ผิดที่ (เช่น ต่อท้ายหลัง Status จากเวอร์ชันก่อน) = ย้ายทั้งคอลัมน์พร้อมข้อมูล — รันซ้ำได้ ไม่ทำอะไรถ้าเรียงถูกแล้ว
// ชีตนี้อ่าน/เขียนตามชื่อหัวคอลัมน์ทุกจุด (getTableDataAsJson_ / saveRecord_ / importRecords_ / bulkSetStatus_ / deleteRecords_) ตำแหน่งคอลัมน์จึงไม่กระทบระบบ
// ผู้เรียกต้องถือ script lock อยู่แล้ว คืนค่า true เมื่อมีการเปลี่ยนโครงสร้างชีต
function ensureGiftSetColumns_(ss) {
  let changed = false;
  try {
    const sheet = ss.getSheetByName("GiftMappings");
    if (!sheet || sheet.getLastColumn() < 1) return false;
    const readHeaders = () => sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => h.toString().trim());
    let headers = readHeaders();
    if (headers.indexOf(GIFT_SET_COLS_[0]) === -1) return false;
    for (let i = 1; i < GIFT_SET_COLS_.length; i++) {
      const prevPos = headers.indexOf(GIFT_SET_COLS_[i - 1]) + 1; // ตำแหน่ง (เริ่มที่ 1) ของชุดก่อนหน้า
      const curPos = headers.indexOf(GIFT_SET_COLS_[i]) + 1;
      if (curPos === prevPos + 1) continue;
      if (curPos === 0) {
        sheet.insertColumnAfter(prevPos);
        sheet.getRange(1, prevPos + 1).setValue(GIFT_SET_COLS_[i]).setFontWeight("bold").setBackground("#4F46E5").setFontColor("#FFFFFF");
      } else {
        sheet.moveColumns(sheet.getRange(1, curPos, 1, 1), prevPos + 1);
      }
      changed = true;
      headers = readHeaders();
    }
  } catch (e) { console.error("ensureGiftSetColumns_: " + e); }
  if (changed) clearTableCache_("GiftMappings");
  return changed;
}

// ===== ส่วนลดตอนจองแยกตามสินค้าและช่องทาง (2026-12-29) =====
// สองคอลัมน์ของชีต Promotions ชื่อเดียวกับ GiftMappings: ใช้กับสินค้า / ช่องทาง — ว่าง = ทั้งหมด ส่วนลดเดิมจึงใช้ได้เหมือนเดิม
var PROMO_SCOPE_COLS_ = ["Target Mobile (SKU or Group)", "Channel"];
// ชื่อของสินค้าที่ใส่ในช่อง "ใช้กับสินค้า" ได้
var PROMO_NAME_COLS_ = ["SKU", "Product Group", "Model", "Marketing Model"];

// ชีตเก่ามี 5 คอลัมน์ — เติมคอลัมน์ที่ขาดต่อท้าย (ทำซ้ำได้ ; ชีตนี้อ่าน/เขียนตามชื่อหัวคอลัมน์) ผู้เรียกต้องถือ script lock อยู่แล้ว
function ensurePromoColumns_(ss) {
  const sheet = ss.getSheetByName("Promotions");
  if (!sheet || sheet.getLastColumn() < 1) return;
  const last = sheet.getLastColumn(), heads = sheet.getRange(1, 1, 1, last).getValues()[0].map(cellText_), missing = PROMO_SCOPE_COLS_.filter(h => heads.indexOf(h) === -1);
  if (!missing.length) return;
  growSheet_(sheet, 1, last + missing.length);
  sheet.getRange(1, last + 1, 1, missing.length).setValues([missing]).setFontWeight("bold").setBackground("#4F46E5").setFontColor("white");
  clearTableCache_("Promotions");
}

// รายการที่คั่นด้วยจุลภาคมีชื่อใดชื่อหนึ่งใน names ไหม — ต้องตรงทั้งคำ ไม่สนตัวพิมพ์ ; ว่าง, *, ALL = ทั้งหมด
// ของแถมจับคู่แบบ "เป็นส่วนหนึ่งของชื่อสินค้า" แต่ส่วนลดเป็นเงิน: ลด BUDS4 ต้องไม่ลด BUDS4 PRO
// กติกาเดียวกับ window.app.listHits (JS.html) แก้ต้องแก้คู่กัน
function listHits_(list, names) {
  const words = v => cellText_(v).toLowerCase().split(',').map(w => w.trim()).filter(Boolean), want = words(list);
  if (!want.length || want.some(w => w === '*' || w === 'all' || w === 'ทั้งหมด')) return true;
  // ชื่อที่มีจุลภาคในตัว (POWERBANK 10,000MAH) ถูกแยกเป็นหลายคำ — เทียบเป็นคำที่ติดกัน
  return names.some(n => { const own = words(n); return own.length > 0 && want.some((_, i) => own.every((w, j) => want[i + j] === w)); });
}

function initAutoPromotionsSheet_(ss) {
  let sheet = ss.getSheetByName("AutoPromotions");
  if (!sheet) {
    try {
      sheet = ss.insertSheet("AutoPromotions");
      sheet.appendRow(tableHeaders_(TABLES_.AutoPromotions));
      // ไม่ใส่กติกาตัวอย่างแล้ว (เดิม AP-001 ลด 10% เปิดอยู่ตั้งแต่สร้างชีต) — ร้านเพิ่มเองที่หน้า ส่วนลดซื้อคู่
      sheet.getRange("A1:H1").setFontWeight("bold").setBackground("#d9ead3");
      SpreadsheetApp.flush();
    } catch(e) {}
  }
  // Retrofit "Rule ID" ให้ชีตเก่าที่สร้างก่อนคอลัมน์นี้มี — เดิมตาราง AutoPromotions ใช้ Buy Category เป็น idField
  // ซึ่งซ้ำกันได้ (หลายกติกา Buy เดียวกันแต่ Get ต่างกัน) ทำให้แก้/ลบกติกาแล้วโดนแถวแรกที่ตรงแทนแถวที่ตั้งใจ
  try {
    const lastCol = sheet.getLastColumn();
    const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => h.toString().trim());
    let idCol = headers.indexOf("Rule ID");
    if (idCol === -1) {
      sheet.getRange(1, lastCol + 1).setValue("Rule ID");
      idCol = lastCol;
    }
    const lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      const rng = sheet.getRange(2, idCol + 1, lastRow - 1, 1);
      const vals = rng.getValues();
      let maxNum = 0;
      vals.forEach(v => { const mm = String(v[0] || '').match(/^AP-(\d+)$/); if (mm) maxNum = Math.max(maxNum, parseInt(mm[1], 10)); });
      let changed = false;
      for (let i = 0; i < vals.length; i++) {
        if (!String(vals[i][0] || '').trim()) { maxNum++; vals[i][0] = 'AP-' + String(maxNum).padStart(3, '0'); changed = true; }
      }
      if (changed) rng.setValues(vals);
    }
  } catch(e) {}
  // Retrofit "Channel" ให้ชีตเก่าที่สร้างก่อนคอลัมน์นี้มี — เว้นว่าง = ร่วมทุกช่องทางเหมือนเดิม (backward compatible ไม่ต้องแก้ข้อมูลแถวเก่า)
  try {
    const lastCol2 = sheet.getLastColumn();
    const headers2 = sheet.getRange(1, 1, 1, lastCol2).getValues()[0].map(h => h.toString().trim());
    if (headers2.indexOf("Channel") === -1) {
      sheet.getRange(1, lastCol2 + 1).setValue("Channel");
    }
  } catch(e) {}
}
