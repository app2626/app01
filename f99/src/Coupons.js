// ============================================================================
// ระบบโค้ดคูปอง (Coupon Codes) + ล้างแคช
// ชีต "Coupons" สร้างอัตโนมัติเมื่อ Admin เปิดหน้า Coupons ครั้งแรก
// คอลัมน์: Code | Description | Discount Type (Fixed/Percent) | Value | Min Spend | Max Uses (0/ว่าง = ไม่จำกัด)
//          | Used Count | Start Date | Expiry Date | Status (เปิด/ปิด) | Show On Store (เปิด = แสดงโค้ดในหน้า "โปรโมชั่นทั้งหมด" ของหน้าร้าน)
// ============================================================================
var COUPON_HEADERS_ = ["Code", "Description", "Discount Type", "Value", "Min Spend", "Max Uses", "Used Count", "Start Date", "Expiry Date", "Status", "Show On Store"];

function ensureCouponsSheet_(ss) {
  let sheet = ss.getSheetByName("Coupons");
  if (!sheet) {
    sheet = ss.insertSheet("Coupons");
    sheet.appendRow(COUPON_HEADERS_);
    sheet.getRange(1, 1, 1, COUPON_HEADERS_.length).setFontWeight("bold").setBackground("#4F46E5").setFontColor("white");
    sheet.setFrozenRows(1);
    sheet.appendRow(["WELCOME500", "ส่วนลดต้อนรับ 500 บาท (ตัวอย่าง)", "Fixed", 500, 5000, 100, 0, "", "", "ปิด", "ปิด"]);
  } else {
    // ชีตเก่ายังไม่มีคอลัมน์ "Show On Store" — เติมต่อท้าย (ทำซ้ำได้ ; ชีต Coupons อ่าน/เขียนตามชื่อหัวคอลัมน์ จึงไม่กระทบข้อมูลเดิม)
    const lastCol = Math.max(sheet.getLastColumn(), 1);
    const heads = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => (h === null || h === undefined ? '' : h).toString().trim());
    if (heads.indexOf("Show On Store") === -1) sheet.getRange(1, lastCol + 1).setValue("Show On Store").setFontWeight("bold").setBackground("#4F46E5").setFontColor("white");
  }
  return sheet;
}

// โค้ดคูปองที่เจ้าของร้านเลือกให้แสดงหน้าร้าน (Show On Store = เปิด) — ส่งไปกับ GET_ALL_DATA
// โค้ดอื่นยังเป็นความลับเหมือนเดิม: ส่งเฉพาะแถวที่ เปิดใช้งาน + เลือกแสดง + อยู่ในช่วงวันที่ + ยังไม่ครบสิทธิ์ และส่งเฉพาะฟิลด์ที่ลูกค้าต้องเห็น
// ไม่สร้างชีต (ระบบที่ยังไม่มีชีต Coupons ได้รายการว่าง)
function getPublicCoupons_(ss) {
  const sheet = ss.getSheetByName("Coupons");
  if (!sheet) return [];
  const on = (v) => ['เปิด', 'open', 'active', 'on', 'true'].indexOf((v === null || v === undefined ? '' : v).toString().trim().toLowerCase()) > -1;
  const now = new Date(), out = [];
  getTableDataAsJson_(sheet, true).forEach(c => {
    const code = (c.Code || '').toString().trim();
    if (!code || !on(c.Status) || !on(c['Show On Store'])) return;
    const start = parseCouponDate_(c['Start Date'], false), end = parseCouponDate_(c['Expiry Date'], true);
    if ((start && now < start) || (end && now > end)) return;
    const maxUses = parseInt(normalizeCouponNumber_(c['Max Uses']), 10) || 0, used = parseInt(normalizeCouponNumber_(c['Used Count']), 10) || 0;
    if (maxUses > 0 && used >= maxUses) return;
    const value = normalizeCouponNumber_(c.Value);
    if (!(value > 0)) return;
    out.push({ code: code, description: (c.Description || '').toString(), type: /percent|%/i.test((c['Discount Type'] || '').toString()) ? 'Percent' : 'Fixed', value: value, minSpend: normalizeCouponNumber_(c['Min Spend']), expiry: end ? Utilities.formatDate(end, Session.getScriptTimeZone(), 'yyyy-MM-dd') : '' });
  });
  return out.slice(0, 20);
}

// รองรับ yyyy-mm-dd, yyyy/mm/dd, dd/mm/yyyy (และปี พ.ศ.) — คืน null ถ้าว่าง/อ่านไม่ได้
function parseCouponDate_(raw, endOfDay) {
  const s = (raw === null || raw === undefined) ? '' : raw.toString().trim();
  if (!s) return null;
  let d = null;
  let m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (m) {
    let y = parseInt(m[3], 10);
    if (y > 2400) y -= 543;
    d = new Date(y, parseInt(m[2], 10) - 1, parseInt(m[1], 10));
  } else {
    m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
    if (m) {
      let y = parseInt(m[1], 10);
      if (y > 2400) y -= 543;
      d = new Date(y, parseInt(m[2], 10) - 1, parseInt(m[3], 10));
    } else {
      const t = Date.parse(s);
      if (!isNaN(t)) d = new Date(t);
    }
  }
  if (!d || isNaN(d.getTime())) return null;
  if (endOfDay) d.setHours(23, 59, 59, 999);
  return d;
}

function normalizeCouponNumber_(v) {
  return parseFloat((v === null || v === undefined ? '' : v).toString().replace(/[^\d.\-]/g, '')) || 0;
}

// ตรวจโค้ดกับรายการคูปอง (rows จาก getTableDataAsJson_) — คืน {ok, message, code, type, value, minSpend, discount}
function evaluateCoupon_(rows, code, goodsTotal) {
  const key = (code || '').toString().trim().toUpperCase();
  if (!key) return { ok: false, message: 'กรุณากรอกโค้ดคูปอง' };
  const c = (rows || []).find(r => (r.Code || '').toString().trim().toUpperCase() === key);
  if (!c) return { ok: false, message: 'ไม่พบโค้ดคูปองนี้' };
  const status = (c.Status || '').toString().trim().toLowerCase();
  if (['เปิด', 'open', 'active', 'on', 'true'].indexOf(status) === -1) return { ok: false, message: 'โค้ดคูปองนี้ถูกปิดใช้งาน' };

  const now = new Date();
  const start = parseCouponDate_(c['Start Date'], false);
  const end = parseCouponDate_(c['Expiry Date'], true);
  if (start && now < start) return { ok: false, message: 'โค้ดคูปองนี้ยังไม่เริ่มใช้งาน' };
  if (end && now > end) return { ok: false, message: 'โค้ดคูปองนี้หมดอายุแล้ว' };

  const maxUses = parseInt(normalizeCouponNumber_(c['Max Uses']), 10) || 0;
  const used = parseInt(normalizeCouponNumber_(c['Used Count']), 10) || 0;
  if (maxUses > 0 && used >= maxUses) return { ok: false, message: 'โค้ดคูปองนี้ถูกใช้ครบจำนวนสิทธิ์แล้ว' };

  const minSpend = normalizeCouponNumber_(c['Min Spend']);
  const total = Number(goodsTotal) || 0;
  if (minSpend > 0 && total < minSpend) {
    return { ok: false, message: 'ยอดซื้อขั้นต่ำสำหรับโค้ดนี้ ฿' + minSpend.toLocaleString() + ' (ตอนนี้ ฿' + total.toLocaleString() + ')' };
  }

  const value = normalizeCouponNumber_(c.Value);
  if (!(value > 0)) return { ok: false, message: 'ตั้งค่ามูลค่าส่วนลดของคูปองนี้ไม่ถูกต้อง' };
  const type = /percent|%/i.test((c['Discount Type'] || '').toString()) ? 'Percent' : 'Fixed';
  let discount = type === 'Percent' ? (total * value) / 100 : value;
  discount = Math.min(discount, total);
  return { ok: true, code: (c.Code || '').toString().trim(), type: type, value: value, minSpend: minSpend, discount: Math.round(discount * 100) / 100, description: (c.Description || '').toString() };
}

// API: ตรวจโค้ดคูปองสำหรับตะกร้าปัจจุบัน (ทุก role ที่ login) — ส่งเฉพาะข้อมูลที่จำเป็นกลับไป ไม่เปิดเผยรายการคูปองทั้งหมด
function validateCouponApi_(payload, ss) {
  const rows = getTableDataAsJson_(ss.getSheetByName("Coupons"), true);
  const ev = evaluateCoupon_(rows, payload && payload.code, payload && payload.subtotal);
  if (!ev.ok) return { status: 'error', message: ev.message };
  return { status: 'success', coupon: { code: ev.code, type: ev.type, value: ev.value, minSpend: ev.minSpend, discount: ev.discount, description: ev.description } };
}

// โค้ดคูปองในแถวส่วนลดของใบจอง ('' = ไม่ใช่แถวคูปอง)
function couponCodeOfRow_(sku, name) {
  const n = cellText_(name);
  return cellText_(sku) === 'DISCOUNT' && n.indexOf('COUPON:') === 0 ? n.substring(7).trim().toUpperCase() : '';
}

// คืนสิทธิ์ (-1) เมื่อยกเลิก/ลบใบจอง หรือนับใหม่ (+1) เมื่อนำใบจองกลับมาใช้ — พลาดต้องไม่ทำให้ใบจองล้ม แต่ต้องมีบันทึก
function shiftCouponUsage_(ss, codes, step, orderId, user) {
  try { bumpCouponUsage_(ss, codes, step); } catch (e) {
    try { logAudit_(user, "COUPON_USAGE_ERROR", "Order " + orderId + ": coupon usage count was not updated (" + codes.length + " code) - " + e); } catch (e2) {}
  }
}

// นับการใช้งานคูปอง (+1 ต่อโค้ดต่อออเดอร์, step -1 = คืนสิทธิ์ ไม่ต่ำกว่า 0) — เรียกภายใน lock เท่านั้น
function bumpCouponUsage_(ss, codes, step) {
  if (!codes || codes.length === 0) return;
  const sheet = ss.getSheetByName("Coupons");
  if (!sheet || sheet.getLastRow() < 2) return;
  const data = sheet.getDataRange().getValues();
  const headers = data[0].map(h => h.toString().trim());
  const codeIdx = headers.indexOf("Code");
  const usedIdx = headers.indexOf("Used Count");
  if (codeIdx === -1 || usedIdx === -1) return;
  codes.forEach(code => {
    for (let i = 1; i < data.length; i++) {
      if ((data[i][codeIdx] || '').toString().trim().toUpperCase() === code) {
        const cur = parseInt(data[i][usedIdx], 10) || 0;
        const next = Math.max(0, cur + (step || 1));
        data[i][usedIdx] = next;
        sheet.getRange(i + 1, usedIdx + 1).setValue(next);
        break;
      }
    }
  });
}
