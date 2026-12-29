// ===== ใบจอง: จอง, ติดตาม, เปลี่ยนสถานะ, แจ้งเตือน Webhook =====

// ลำดับคอลัมน์ Orders ตามชีวิตจริง (setupDatabase ใช้สร้างชีตใหม่ + processCheckout_ ใช้ตรวจว่าชีตเดิมไม่ถูกสลับคอลัมน์)
// orderRows.push() ทั้ง 3 จุดใน processCheckout_ เป็น array ตำแหน่งตรงตัว (ไม่ได้ map ด้วยชื่อ header) — ถ้าคอลัมน์ในชีตจริงสลับตำแหน่งไปจากนี้
// (เช่น มีคนแทรก/ย้ายคอลัมน์ใน Sheets UI ตรงๆ) ข้อมูลจะเขียนผิดคอลัมน์แบบเงียบๆ จึงต้องเช็คก่อนเขียนทุกครั้ง ดู rule ที่เกี่ยวข้องใน CLAUDE.md
var ORDERS_HEADERS_ = [
  "OrderID", "Timestamp", "Channel", "Branch Code", "Customer Name", "Contact Number", "Email", "ID Card_Passport", "Code Handraiser",
  "SKU", "Product Name", "Qty", "Unit Price", "Promo", "Reservation Status", "Staff", "Booking Phone",
  "Customer Interests", "Remark", "Row Total", "Order Status", "Receipt No", "Deposit", "Client Request ID", "Pre Order No", "Pickup Date", "Campaign", "Category", "Model"
];
// คอลัมน์ที่ต้องเป็นเซลล์ข้อความ (@) ทุกครั้งที่เขียนใบจอง = text ของ Orders ใน TABLES_ (Tables.js) — ห้ามแยกรายการไว้ตรงนี้อีก:
// เดิมรายการนี้มีแค่เบอร์โทรกับเลขบัตร ชีตจึงตัดเลข 0 นำหน้าของเลขที่ใบเสร็จ/เลขที่ Pre Booking และแปลงรอบรับเครื่อง "1-5" เป็นวันที่ (2026-12-27)
// ค่าของคอลัมน์พวกนี้เก็บตามที่พิมพ์ กันสูตรด้วย keepText_(v, true) — sanitizeSheetText_ จะทำให้เห็น ' หน้า +66 หรือ -
function orderTextCols_() { return TABLES_.Orders.text; }

// คอลัมน์ที่เพิ่มทีหลัง: ชีตของร้านเก่าได้เพิ่มเอง (เรียกใต้ lock) — แทรกตรงที่ของมันใน ORDERS_HEADERS_ เสมอ คอลัมน์ที่ร้านเพิ่มเองท้ายชีตจึงเลื่อนไปพร้อมข้อมูล
// Category / Model = หมวดและรุ่นของสินค้า ณ วันที่จอง: รายงานใช้เมื่อสินค้าถูกลบหรือเปลี่ยนรหัสไปแล้ว; ตอนเพิ่มคอลัมน์ เติมให้ใบจองเก่าที่สินค้ายังอยู่ครั้งเดียว
function ensureOrderCols_(orderSheet, prodSheet) {
  const h = orderSheet.getRange(1, 1, 1, Math.max(1, orderSheet.getLastColumn())).getValues()[0].map(cellText_);
  let added = false;
  ["Receipt No", "Deposit", "Client Request ID", "Pre Order No", "Pickup Date", "Campaign", "Category", "Model"].forEach(col => {
    const at = ORDERS_HEADERS_.indexOf(col);
    if (h.indexOf(col) > -1 || !ORDERS_HEADERS_.slice(0, at).every((x, i) => h[i] === x)) return; // ลำดับเพี้ยนอยู่ก่อนแล้ว = ไม่แตะ (ตอนจองจะแจ้งเอง)
    const vals = [[col]], isText = orderTextCols_().indexOf(col) > -1;
    if ((col === "Category" || col === "Model") && orderSheet.getLastRow() > 1) {
      const p = prodSheet.getDataRange().getDisplayValues(), ph = p[0].map(cellText_), from = ph.indexOf(col), kind = {};
      if (from > -1) p.slice(1).forEach(r => { kind['_' + cellText_(r[ph.indexOf("SKU")])] = r[from]; });
      orderSheet.getRange(2, h.indexOf("SKU") + 1, orderSheet.getLastRow() - 1, 1).getDisplayValues().forEach(r => vals.push([keepText_(cellText_(kind['_' + cellText_(r[0])]), isText)]));
    }
    orderSheet.insertColumnAfter(at);
    if (isText && vals.length > 1) orderSheet.getRange(2, at + 1, vals.length - 1, 1).setNumberFormat('@');
    orderSheet.getRange(1, at + 1, vals.length, 1).setValues(vals); // หัวคอลัมน์กับข้อมูลเก่าลงพร้อมกัน: ล้ม = ยังไม่มีหัว รอบหน้าทำใหม่
    h.splice(at, 0, col);
    added = true;
  });
  if (added) SpreadsheetApp.flush(); // คนถัดไปที่ได้ lock ต้องเห็นคอลัมน์แล้ว
  return h;
}
// ประวัติการเปลี่ยนสถานะออเดอร์ (ชีตแยก — ไม่แตะ Orders ที่เขียนแบบ positional) สร้างเองอัตโนมัติเมื่อมีการเขียนครั้งแรก
var ORDER_STATUS_LOG_HEADERS_ = ["OrderID", "Timestamp", "From", "To", "By"];

function ensureOrderStatusLog_(ss) {
  let sheet = ss.getSheetByName("OrderStatusLog");
  if (!sheet) {
    sheet = ss.insertSheet("OrderStatusLog");
    sheet.appendRow(ORDER_STATUS_LOG_HEADERS_);
    try { sheet.setFrozenRows(1); } catch (e) {}
  }
  return sheet;
}

// เขียนประวัติ 1 บรรทัด — ห้ามให้ความล้มเหลวของ log ไปทำให้การจอง/แก้ไขออเดอร์ล้ม (ครอบ try/catch ไว้เสมอ)
function logOrderStatus_(ss, orderId, fromStatus, toStatus, by) {
  try {
    const sheet = ensureOrderStatusLog_(ss);
    const ts = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm");
    sheet.appendRow([sanitizeSheetText_(String(orderId)), "'" + ts, sanitizeSheetText_(String(fromStatus || '')), sanitizeSheetText_(String(toStatus || '')), sanitizeSheetText_(String(by || ''))]);
  } catch (e) {}
}

// คืนประวัติสถานะของออเดอร์ เรียงเก่า→ใหม่ — includeBy=false สำหรับหน้า public (ไม่เปิดเผยชื่อพนักงาน)
function getOrderStatusHistory_(ss, orderId, includeBy) {
  try {
    const sheet = ss.getSheetByName("OrderStatusLog");
    if (!sheet) return [];
    const data = sheet.getDataRange().getDisplayValues();
    const out = [];
    for (let i = 1; i < data.length; i++) {
      if ((data[i][0] || '').toString().trim() !== orderId) continue;
      const item = { time: (data[i][1] || '').toString().replace(/^'/, ''), from: data[i][2] || '', to: data[i][3] || '' };
      if (includeBy) item.by = data[i][4] || '';
      out.push(item);
    }
    return out;
  } catch (e) { return []; }
}

// ตรวจ/ทำให้เป็นรูปมาตรฐาน "เลขบัตรประชาชน / Passport" (ฝั่ง server เป็นตัวบังคับจริง — client ตรวจซ้ำเพื่อแจ้งเร็ว)
//  - ตัวเลขล้วน 13 หลัก = บัตรประชาชนไทย ต้องผ่าน checksum (mod 11)
//  - ตัวเลขล้วน 6-9 หลัก หรือ ตัวอักษร+ตัวเลข 6-9 ตัว (A-Z, 0-9) = Passport (เก็บเป็นตัวพิมพ์ใหญ่)
//  - อย่างอื่นไม่ผ่าน (เช่น 0000, 10-12 หลัก) — คืนสตริงที่ normalize แล้ว หรือ throw ข้อความภาษาไทย
function normalizeIdCard_(raw) {
  const v = (raw === null || raw === undefined ? '' : raw).toString().replace(/[\s-]/g, '').toUpperCase();
  if (!v) throw new Error("กรุณากรอกเลขบัตรประชาชน / Passport");
  if (/^\d+$/.test(v)) {
    if (v.length === 13) {
      let sum = 0;
      for (let i = 0; i < 12; i++) sum += parseInt(v.charAt(i), 10) * (13 - i);
      if ((11 - (sum % 11)) % 10 !== parseInt(v.charAt(12), 10)) throw new Error("เลขบัตรประชาชนไม่ถูกต้อง (ตรวจเลขหลักสุดท้ายไม่ผ่าน)");
      return v;
    }
    if (v.length >= 6 && v.length <= 9) return v; // Passport ตัวเลขล้วน
    throw new Error("เลขบัตรประชาชนต้องมี 13 หลัก หรือ Passport 6-9 ตัวอักษร");
  }
  if (/^[A-Z0-9]{6,9}$/.test(v)) return v; // Passport มีตัวอักษร
  throw new Error("เลข Passport ต้องเป็นตัวอักษรอังกฤษ/ตัวเลข 6-9 ตัว");
}

// สินค้าในตะกร้าไม่ตรงกับข้อมูลร้านแล้ว (ปิดขาย / ไม่ได้ขายในช่องทางนี้ / ราคาเปลี่ยน) — ยังไม่มีการบันทึก
// หน้าเว็บเห็น code นี้แล้วโหลดข้อมูลสินค้าใหม่ ปรับราคาในตะกร้า และให้ตรวจก่อนกดจองอีกครั้ง
function cartChangedError_(message, changes) { return Object.assign(new Error(message), { code: 'CART_CHANGED', changes: changes || [] }); }

// ช่องทางของสินค้าครอบคลุมช่องทางที่จองไหม — กติกาเดียวกับ window.app.channelOk ฝั่ง client
function channelOk_(prodChannel, current) {
  const pc = cellText_(prodChannel), cur = cellText_(current);
  if (!cur || !pc || cur === 'ALL') return true;
  return pc.split(/[,;|]/).some(t => ['*', 'all', 'ทั้งหมด'].indexOf(t.trim().toLowerCase()) > -1) || pc.includes(cur);
}

function priceNumber_(v) { return parseFloat(cellText_(v).replace(/[^\d.\-]/g, '')); }

// เลขใบจองล่าสุดที่ออก (Script property — ลบใบจองหรือแถวในชีตแล้วยังอยู่): ส่งเลขมา = จำไว้, ไม่ส่ง = อ่าน
// อ่านหรือเขียนไม่ได้ต้องไม่ทำให้การจองล้ม — เลขจะนับต่อจากใบที่มีในชีตแทน
function lastOrderNo_(made) {
  try {
    const props = PropertiesService.getScriptProperties();
    if (made) props.setProperty('MPOS_ORDER_LAST_NO', made);
    return made || props.getProperty('MPOS_ORDER_LAST_NO');
  } catch (e) { console.error('The last order number was not ' + (made ? 'saved' : 'read') + ': ' + e); return ''; }
}

// แจ้งเตือนเข้าแชตทีมส่งหลังปล่อยล็อกแล้วเท่านั้น — แชตตอบช้าต้องไม่ทำให้คนอื่นรอคิวจอง
function processCheckout_(payload, secureUser, ss) {
  const after = {};
  const res = checkoutLocked_(payload, secureUser, ss, after);
  if (after.notify) { try { after.notify(); } catch (whErr) {} }
  return res;
}

function checkoutLocked_(payload, secureUser, ss, after) {
  const lock = writeLock_();
  try {
    const orderSheet = ss.getSheetByName("Orders");
    const invSheet = ss.getSheetByName("InventoryLog");
    const prodSheet = ss.getSheetByName("Products");
    if (!orderSheet || !invSheet || !prodSheet) throw new Error("Database is not ready. Please run Auto Setup first.");

    // ==== กติกาการจองต้องบังคับฝั่ง server เสมอ (UI เช็คแล้วแต่เชื่อ client ไม่ได้) ====
    if (!payload.cart || !Array.isArray(payload.cart) || payload.cart.length === 0) throw new Error("ตะกร้าว่างเปล่า");
    applyDueRound_(ss, true); // ถึงเวลาเริ่มรอบใหม่พอดี: สลับก่อนอ่านวันจอง ชื่อรอบ และสถานะสินค้า
    const bookSettings = getKeyValueSettings_(ss);
    if (bookSettings.ReserveStart && bookSettings.ReserveEnd) {
      const rStart = new Date(bookSettings.ReserveStart);
      const rEnd = new Date(bookSettings.ReserveEnd);
      const nowCheck = new Date();
      if (!isNaN(rStart.getTime()) && !isNaN(rEnd.getTime()) && (nowCheck < rStart || nowCheck > rEnd)) {
        throw new Error("ไม่อยู่ในช่วงเวลาการจองสินค้า");
      }
    }
    // whitelist ค่าเดียวกับที่ updateFullOrder_ เช็ค (rule 25 style) — เดิม processCheckout_ เช็คแค่ .indexOf('จอง T') แล้วปล่อยสตริงอื่นใดผ่าน sanitizeSheetText_ เขียนตรงๆ
    // ทำให้รายงาน/พีวอตที่ key ด้วยสองสตริงนี้แน่นอน (bookingSummary, salesSummary, ฯลฯ) จัดกลุ่มแถวที่มีค่าอื่นไม่ได้เลย
    const validResStatuses = ['', 'จอง T (มีการจอง)', 'จอง F (สวมสิทธิ์การจอง)'];
    if (payload.resStatus && !validResStatuses.includes(payload.resStatus.toString().trim())) {
      throw new Error("ประเภทการจองไม่ถูกต้อง: " + payload.resStatus);
    }
    if (payload.resStatus && payload.resStatus.toString().indexOf('จอง T') > -1) {
      if (!payload.receiptNo || payload.receiptNo.toString().trim() === '') throw new Error("จอง T ต้องระบุเลขที่ใบเสร็จรับเงินมัดจำ");
      if (!(parseFloat(payload.depositAmount) > 0)) throw new Error("จอง T ต้องระบุจำนวนเงินมัดจำมากกว่า 0");
    }

    payload.idCard = normalizeIdCard_(payload.idCard); // บังคับรูปแบบเลขบัตร/Passport ก่อนแตะสต็อก
    const dateStr = Utilities.formatDate(new Date(), "GMT+7", "yyMMdd");
    const orderData = orderSheet.getDataRange().getValues();
    const existingHeaders = orderData[0].map(h => h.toString().trim());
    const idIndex = existingHeaders.indexOf("OrderID");

    // Idempotency: ถ้า client ยิงซ้ำด้วย Client Request ID เดิม (เช่น กดยืนยันซ้ำหลัง timeout ทั้งที่ออเดอร์แรกบันทึกสำเร็จแล้ว)
    // ให้คืน OrderID เดิมแทนการเขียนออเดอร์ใหม่ — ตรวจใน lock เพื่อกัน race ระหว่างสอง request พร้อมกัน
    const clientRequestId = (payload.clientRequestId || "").toString().trim();
    if (clientRequestId && idIndex > -1) {
      const reqIdIndex = existingHeaders.indexOf("Client Request ID");
      if (reqIdIndex > -1) {
        for (let i = 1; i < orderData.length; i++) {
          if ((orderData[i][reqIdIndex] || "").toString().trim() === clientRequestId) {
            return { status: 'success', orderId: orderData[i][idIndex], duplicate: true };
          }
        }
      }
    }

    // เลขรันต้องมาจาก "เลขสูงสุดที่มีจริง + 1" — เดิมใช้จำนวนออเดอร์ของวัน +1 ซึ่งถ้ามีการลบออเดอร์กลางลำดับ
    // (เช่นมี 001,002,003 แล้วลบ 002) ออเดอร์ใหม่จะได้เลข 003 ชนกับที่มีอยู่ ทำให้ลบ/พิมพ์ใบจองเหมารวมสองออเดอร์
    // และต้องไม่ต่ำกว่าเลขล่าสุดที่เคยออก (lastOrderNo_): ใบสุดท้ายของวันที่ถูกลบไปอาจพิมพ์หรือส่งลิงก์ให้ลูกค้าแล้ว (2026-12-28)
    const prefix = 'ORD-' + dateStr + '-';
    const seqOf = id => { const m = /^\d+$/.exec(cellText_(id).slice(prefix.length)); return m && cellText_(id).indexOf(prefix) === 0 ? parseInt(m[0], 10) : 0; };
    let maxSeq = seqOf(lastOrderNo_());
    if (idIndex > -1) for (let i = 1; i < orderData.length; i++) maxSeq = Math.max(maxSeq, seqOf(orderData[i][idIndex]));
    const orderId = prefix + (maxSeq + 1).toString().padStart(3, '0');
    const now = nowText_();
    
    let actualBranch = payload.branch;
    let actualChannel = payload.channel;

    const branches = getTableDataAsJson_(ss.getSheetByName("Branches"));
    if (secureUser.Role === 'Sales') {
       actualBranch = secureUser['Branch Code'];
       // สาขาที่ขายหลายช่องทาง (รหัสเดียวหลายแถวใน Branches) ใช้ช่องทางที่เลือก เฉพาะช่องทางของสาขาตัวเอง นอกนั้น = ช่องทางแรกของสาขา
       if (!branches.some(b => b['Branch Code'] === actualBranch && b.Channel === actualChannel)) actualChannel = secureUser.Channel;
    }

    const branchInfo = branches.find(b => b['Branch Code'] === actualBranch && (b.Channel === actualChannel || actualChannel === 'ALL'));
    if (actualBranch !== 'ALL' && !branchInfo) throw new Error("Invalid branch or channel.");
    // branch === 'ALL' ข้ามการเช็คคู่ branch/channel ด้านบนไปเลย — ต้องเช็ค channel แยกว่ามีอยู่จริงในชีต Channels
    // ไม่งั้น payload ที่ครอบ branch:'ALL' ส่ง channel เป็นสตริงอะไรก็ได้ ผ่านเข้าไปปลดล็อกของแถม/ส่วนลดที่ผูก channel นั้นได้
    if (actualBranch === 'ALL' && actualChannel !== 'ALL') {
      // ช่องทางที่มีจริง = ชื่อในชีต Channels (ถ้ามี) หรือช่องทางที่สาขาใดสาขาหนึ่งใช้อยู่ — ชีต Channels ไม่บังคับแล้ว
      const wantCh = (actualChannel || '').toString().trim();
      const channels = getTableDataAsJson_(ss.getSheetByName("Channels"));
      const channelExists = channels.some(c => (c['Channel Name'] || '').toString().trim() === wantCh) || branches.some(b => (b.Channel || '').toString().trim() === wantCh);
      if (!channelExists) throw new Error("Invalid branch or channel.");
    }

    let prodData = prodSheet.getDataRange().getValues();
    let headers = prodData[0].map(h => h.toString().trim());
    let skuIdx = headers.indexOf("SKU");
    let nameIdx = headers.indexOf("Product Name");
    let stockIdx = headers.indexOf("Stock");
    let priceIdx = headers.indexOf("Price");
    let catIdx = headers.indexOf("Category");
    const kindOf = row => [row[catIdx], row[headers.indexOf("Model")]].map(cellText_); // หมวดและรุ่นที่เก็บไว้กับใบจอง
    const statusIdx = headers.indexOf("Status"), channelIdx = headers.indexOf("Channel");
    const saleIdx = PRODUCT_SALE_COLS_.map(c => headers.indexOf(c)), saleOk = row => { const p = {}; PRODUCT_SALE_COLS_.forEach((c, k) => { p[c] = saleIdx[k] === -1 ? '' : row[saleIdx[k]]; }); return productSaleState_(p) === 'live'; };
    const isOpenRow = row => (statusIdx === -1 || cellText_(row[statusIdx]) === 'เปิด') && saleOk(row); // เหมือนหน้าร้าน: ต้องเป็น "เปิด" เท่านั้น
    const priceChanges = [];
    
    const orderHeaders = ensureOrderCols_(orderSheet, prodSheet);
    // orderRows.push() ด้านล่างเขียนเป็น array ตำแหน่งตรงตัว (ไม่ได้ map ด้วยชื่อ header) — ถ้าคอลัมน์ในชีตจริงสลับตำแหน่งไปจาก
    // ORDERS_HEADERS_ (เช่น มีคนแทรก/ย้ายคอลัมน์ตรงๆ ใน Sheets UI) ข้อมูลจะเขียนผิดคอลัมน์แบบเงียบๆ — เช็คก่อนเขียนดีกว่าให้ข้อมูลเพี้ยนไม่รู้ตัว
    for (let i = 0; i < ORDERS_HEADERS_.length; i++) {
      if (orderHeaders[i] !== ORDERS_HEADERS_[i]) {
        throw new Error("โครงสร้างชีต Orders ไม่ตรงตามที่ระบบคาดไว้ (คอลัมน์ '" + ORDERS_HEADERS_[i] + "' ควรอยู่ตำแหน่งที่ " + (i + 1) + ") กรุณาติดต่อผู้ดูแลระบบ ห้ามแก้ไข/ย้ายคอลัมน์ในชีต Orders โดยตรง");
      }
    }

    let isFirstRow = true;
    const activeCampaign = sanitizeSheetText_((bookSettings.CampaignName || "").toString().trim());
    let orderRows = [];
    let invRows = [];
    let totalMobileQty = 0;
    let catTotals = {};   // ยอดเงินต่อหมวด (ราคาจากชีต) — ใช้คำนวณ Auto Bundle ซ้ำฝั่ง server
    let catQtys = {};     // จำนวนชิ้นต่อหมวด
    const cartLines = []; // ชื่อที่ใช้จับคู่กับส่วนลดตอนจอง + ยอดเงินของแต่ละรายการ

    const giftMappings = getTableDataAsJson_(ss.getSheetByName("GiftMappings"));
    payload.cart.forEach(item => {
      // จำนวนต้องเป็นจำนวนเต็ม >= 1 — กันค่าติดลบ/ทศนิยมจาก client ทำสต๊อกเพิ่มเอง
      const qty = Number(item.qty);
      if (!Number.isInteger(qty) || qty < 1) throw new Error("จำนวนสินค้าไม่ถูกต้อง: " + (item['Product Name'] || item.SKU));

      // ราคา/ชื่อสินค้า/หมวด อ่านจากชีต Products เท่านั้น — ห้ามเชื่อค่าที่ client ส่งมา
      let itemPrice = 0;
      let itemName = item['Product Name'];
      let itemCat = '';
      let foundMain = false;
      for(let i=1; i<prodData.length; i++) {
        if(String(prodData[i][skuIdx]) === String(item.SKU)) {
          if (!isOpenRow(prodData[i])) throw cartChangedError_("สินค้า " + prodData[i][nameIdx] + " ปิดการขายแล้ว กรุณานำออกจากตะกร้า (ยังไม่มีการบันทึก)");
          if (channelIdx > -1 && !channelOk_(prodData[i][channelIdx], actualChannel)) throw cartChangedError_("สินค้า " + prodData[i][nameIdx] + " ไม่ได้ขายในช่องทาง " + actualChannel + " กรุณานำออกจากตะกร้า (ยังไม่มีการบันทึก)");
          let currentStock = parseInt(prodData[i][stockIdx] || 0);
          if (!Number.isInteger(currentStock) || currentStock < 0) throw new Error("Invalid stock value for SKU: " + item.SKU);
          if(currentStock < qty) throw new Error("สินค้า " + prodData[i][nameIdx] + " สต๊อกไม่พอ (เหลือ " + currentStock + ")");
          prodData[i][stockIdx] = currentStock - qty;
          itemPrice = parseFloat((prodData[i][priceIdx] || 0).toString().replace(/,/g, ''));
          if(isNaN(itemPrice)) itemPrice = 0;
          itemName = prodData[i][nameIdx];
          // ราคาที่ลูกค้าเห็นในตะกร้าต้องตรงกับราคาตอนนี้ — เทียบกับตัวเลขที่ชีตแสดงด้วย (ชีตที่ซ่อนทศนิยมส่งราคาปัดเศษให้หน้าเว็บ)
          const seenPrice = priceNumber_(item.Price);
          if (Math.abs(seenPrice - itemPrice) > 0.005 && Math.abs(seenPrice - priceNumber_(prodSheet.getRange(i + 1, priceIdx + 1).getDisplayValues()[0][0])) > 0.005) {
            priceChanges.push({ sku: String(item.SKU), name: itemName, was: seenPrice, now: itemPrice });
          }
          itemCat = catIdx > -1 ? (prodData[i][catIdx] || '').toString().trim() : '';
          foundMain = true; break;
        }
      }
      if(!foundMain) throw new Error("ไม่พบสินค้า SKU: " + item.SKU);

      const allowedGifts = { brand: [], channel: [], channelSets: GIFT_SET_COLS_.map(() => []) };
      const mainProductRow = prodData.find(r => String(r[skuIdx]) === String(item.SKU)) || [];
      const groupIdx = headers.indexOf("Product Group");
      cartLines.push({ names: PROMO_NAME_COLS_.map(c => mainProductRow[headers.indexOf(c)]), amount: itemPrice * qty });
      const addGiftNames = (value, target) => (value || '').toString().split(',').map(v => v.trim().toLowerCase()).filter(Boolean).forEach(v => target.push(v));
      giftMappings.forEach(mapping => {
        const target = (mapping['Target Mobile (SKU or Group)'] || '').toString().trim();
        const mapChannel = (mapping.Channel || '').toString().trim();
        const targetTokens = target.split(',').map(v => v.trim().toLowerCase()).filter(Boolean);
        const mainName = (mainProductRow[nameIdx] || '').toString().trim().toLowerCase();
        const mainGroup = groupIdx > -1 ? (mainProductRow[groupIdx] || '').toString().trim().toLowerCase() : '';
        const targetMatches = target === '*' || target.toUpperCase() === 'ALL' ||
          targetTokens.includes(item.SKU.toString().toLowerCase()) || targetTokens.includes(mainGroup) ||
          targetTokens.some(v => v !== '*' && mainName.includes(v));
        // Channel เป็น multi-select ฝั่งแอดมิน (ตั้งค่าระบบ > Set Premium) — ค่าที่เซฟมาเป็น comma list ได้ เช่น "Retail, Online"
        // ห้ามเทียบ mapChannel === actualChannel ตรงๆ ไม่งั้น mapping ที่เลือกหลายช่องทางจะไม่ match ช่องทางไหนเลยตอน checkout
        // (ของแถมเลือกได้ในหน้า POS เพราะ frontend match แบบ substring แต่ server เทียบทั้งสตริง ทำให้ processGift โยน error)
        const channelTokens = mapChannel.split(',').map(v => v.trim().toLowerCase()).filter(Boolean);
        const channelMatches = mapChannel === '*' || mapChannel === '' || mapChannel.toLowerCase() === 'all' || channelTokens.includes(actualChannel.toString().trim().toLowerCase());
        if (targetMatches && channelMatches && (mapping.Status || '').toString().trim().toLowerCase() === 'เปิด') {
          addGiftNames(mapping['Brand Gifts'], allowedGifts.brand);
          GIFT_SET_COLS_.forEach((col, si) => { addGiftNames(mapping[col], allowedGifts.channel); addGiftNames(mapping[col], allowedGifts.channelSets[si]); });
        }
      });

      let rowTotal = itemPrice * qty;
      catTotals[itemCat] = (catTotals[itemCat] || 0) + rowTotal;
      catQtys[itemCat] = (catQtys[itemCat] || 0) + qty;
      if (itemCat === 'โมบาย') {
        totalMobileQty += qty;
        // CLAUDE.md กฎข้อ 8 — จำกัดโมบาย 1 เครื่อง/ออเดอร์ ต้องบังคับฝั่ง server ด้วย
        if (totalMobileQty > 1) throw new Error("สินค้าประเภท โมบาย จำกัดสิทธิ์จองได้ออเดอร์ละ 1 เครื่อง");
      }

      invRows.push([generateId_('INV'), now, item.SKU, "SALE", -qty, actualBranch, secureUser.Username]);
      
      // ทุกฟิลด์นี้เป็นข้อความที่ user พิมพ์เอง: sanitizeSheetText_ กัน formula injection (=,+,-,@ นำหน้า); คอลัมน์ใน orderTextCols_ เก็บตามที่พิมพ์ (กันสูตรที่จุดเขียนด้านล่าง)
      let fCustName = isFirstRow ? sanitizeSheetText_(payload.customerName) : "";
      // นโยบายเจ้าของระบบ 2026-07-05 (รอบ 7.1): PII เขียน plain text เพื่ออ่านในชีตตรงๆ ได้
      // ฝั่งอ่าน (GET_TABLE/Dashboard) ยังผ่าน deobfuscate_ ซึ่งมี digit-passthrough — อ่านแถวเก่าที่เข้ารหัสไว้ได้ ห้ามลบ
      let fContact = isFirstRow ? cellText_(payload.contactPhone) : "";
      let fEmail = isFirstRow ? sanitizeSheetText_(payload.email) : "";
      let fIdCard = isFirstRow ? cellText_(payload.idCard) : "";
      let fCodeHand = isFirstRow ? cellText_(payload.codeHandraiser) : "";
      let fPromo = isFirstRow ? sanitizeSheetText_(payload.promo || "-") : "";
      let fResStatus = isFirstRow ? sanitizeSheetText_(payload.resStatus) : "";
      let fBkStaff = isFirstRow ? sanitizeSheetText_(payload.bkStaffName) : "";
      let fBkPhone = isFirstRow ? cellText_(payload.bkPhone) : "";
      let fInterests = isFirstRow ? sanitizeSheetText_(payload.customerInterests) : "";
      let fRemark = isFirstRow ? sanitizeSheetText_(payload.remark) : "";
      let fReceiptNo = isFirstRow ? cellText_(payload.receiptNo) : "";
      let fDeposit = isFirstRow ? (parseFloat(payload.depositAmount) || 0) : "";
      let fReqId = isFirstRow ? clientRequestId : "";
      let fPreOrderNo = isFirstRow ? cellText_(payload.preOrderNo) : "";
      let fPickupDate = isFirstRow ? cellText_(payload.pickupDate) : "";

      orderRows.push([
        orderId, now, actualChannel, actualBranch, fCustName, fContact,
        fEmail, fIdCard, fCodeHand,
        item.SKU, itemName, qty, itemPrice,
        fPromo, fResStatus, fBkStaff, fBkPhone,
        fInterests, fRemark, rowTotal, "Pending", fReceiptNo, fDeposit, fReqId, fPreOrderNo, fPickupDate, activeCampaign, ...kindOf(mainProductRow)
      ]);
      
      isFirstRow = false; 

      // แถวของแถมชื่อนี้ในหน้าสินค้า: ชื่อเดียวกันมีได้หลายรหัส (คนละล็อต) ต้องดูทุกแถว ไม่ใช่แค่แถวแรก (2026-12-28)
      // นับเฉพาะสินค้าหมวด "ของแถม..." — ไม่งั้น payload ที่ปลอมชื่อของแถมเป็นสินค้าราคาเต็มที่ชื่อมี keyword ปนอยู่ (เช่น "เคส") จะได้สินค้านั้นไปฟรี
      const giftRowsOf = (name) => prodData.map((r, i) => i).filter(i => i > 0 && catIdx > -1 && cellText_(prodData[i][catIdx]).indexOf('ของแถม') !== -1 && cellText_(prodData[i][nameIdx]) === name);
      // ค่าในรายการ (GiftMappings) ตรงกับของแถมแถวนี้: * หรือ เป็นส่วนหนึ่งของชื่อ หรือ = Product Group ทั้งคำ — กฎเดียวกับ pos.giftMatch ฝั่ง client
      const giftRowInList = (list, i) => {
        const nameLower = cellText_(prodData[i][nameIdx]).toLowerCase();
        if (list.some(v => v === '*' || nameLower.includes(v))) return true;
        // ชื่อกลุ่มที่มีจุลภาคในตัว (เช่น POWERBANK 10,000MAH) ถูกแยกเป็นหลายคำตอนอ่านค่า — เทียบเป็นลำดับคำที่ติดกัน
        const gt = (groupIdx === -1 ? '' : cellText_(prodData[i][groupIdx]).toLowerCase()).split(',').map(v => v.trim()).filter(Boolean);
        return gt.length > 0 && list.some((_, k) => gt.every((x, j) => list[k + j] === x));
      };
      const giftInList = (list, name) => giftRowsOf(name).some(i => giftRowInList(list, i));
      const processGift = (giftObj) => {
        if(giftObj && giftObj.name) {
          const giftName = giftObj.name.toString().trim();
          const rows = giftRowsOf(giftName).filter(i => giftRowInList(allowedGifts.brand, i) || giftRowInList(allowedGifts.channel, i));
          if (!rows.length) throw new Error("Gift is not allowed for this product/channel: " + giftName);
          const gQty = Number(giftObj.qty);
          if (!Number.isInteger(gQty) || gQty < 1) throw new Error("จำนวนของแถมไม่ถูกต้อง: " + giftName);
          const open = rows.filter(i => isOpenRow(prodData[i]));
          if (!open.length) throw cartChangedError_("ของแถม " + giftName + " ปิดใช้งานแล้ว กรุณากดแก้ไขของแถมในตะกร้า (ยังไม่มีการบันทึก)");
          // รหัสที่พนักงานติ๊กมาก่อน; ไม่ได้ส่งรหัสมา (หน้าที่เปิดค้างไว้) หรือรหัสนั้นของหมด/ปิดไปแล้ว = รหัสอื่นของชื่อเดียวกันที่มีของ
          // ไม่มีรหัสไหนพอ = ใช้รหัสที่ติ๊ก แล้วขึ้นหมายเหตุรอสต๊อก; รหัสที่ไม่ใช่ของแถมชื่อนี้ไม่มีผล
          const askedSku = cellText_(giftObj.sku), stockAt = i => parseInt(prodData[i][stockIdx], 10) || 0;
          const asked = open.filter(i => askedSku && cellText_(prodData[i][skuIdx]) === askedSku), choices = asked.concat(open);
          const enough = choices.find(i => stockAt(i) >= gQty), giftHasStock = enough !== undefined, giftRow = giftHasStock ? enough : choices[0];
          const giftSku = prodData[giftRow][skuIdx];
          if (giftHasStock) prodData[giftRow][stockIdx] = stockAt(giftRow) - gQty;
          // นโยบาย: ของแถมหมดต้องไม่ block การขายมือถือ แต่ InventoryLog ต้องตรงความจริง —
          // ตัดสต๊อกจริงเท่านั้นถึง log ติดลบ ถ้าไม่พอให้ log qty 0 และหมายเหตุที่แถวออเดอร์
          if (giftHasStock) {
            invRows.push([generateId_('INV'), now, giftSku, "GIFT", -gQty, actualBranch, secureUser.Username]);
          } else {
            invRows.push([generateId_('INV'), now, giftSku, "GIFT (NO STOCK)", 0, actualBranch, secureUser.Username]);
          }

          orderRows.push([
            orderId, now, actualChannel, actualBranch, "", "",
            "", "", "",
            giftSku, giftName, gQty, 0,
            "", "", "", "",
            "", (giftHasStock ? "" : "รอสต๊อกของแถม"), 0, "Pending", "", "", "", "", "", activeCampaign, ...kindOf(prodData[giftRow])
          ]);
        }
      };

      // ของแถมช่องทางเลือกได้ชุดเดียว (ชุดที่ 1/2/3) ต่อสินค้า 1 รายการ — ต้องมีอย่างน้อยหนึ่งชุดที่ครอบคลุมของแถมช่องทางทุกชิ้นที่ส่งมา
      // ของแถมในช่อง brandGifts ต้องอยู่ในรายการ Brand Gifts เท่านั้น ไม่งั้นย้ายของแถมช่องทางอีกชุดมาใส่ช่องนี้เพื่อเลี่ยงกฎได้
      const giftNamesOf = (arr) => (Array.isArray(arr) ? arr : []).filter(g => g && g.name).map(g => cellText_(g.name));
      giftNamesOf(item.brandGifts).forEach(n => { if (!giftInList(allowedGifts.brand, n)) throw new Error("Gift is not allowed for this product/channel: " + n); });
      const chGiftNames = giftNamesOf(item.channelGifts);
      // ของแถมแบรนด์ที่ปนมาในช่องนี้ก็ไม่รับ (2026-12-28) — เดิมปนมาชิ้นเดียว กฎชุดเดียวไม่ถูกตรวจเลย
      chGiftNames.forEach(n => { if (!giftInList(allowedGifts.channel, n)) throw new Error("Gift is not allowed for this product/channel: " + n); });
      if (chGiftNames.length > 0 && !allowedGifts.channelSets.some(set => chGiftNames.every(n => giftInList(set, n)))) {
        throw new Error("ของแถมช่องทางเลือกได้เพียงชุดเดียว (ชุดที่ 1, 2 หรือ 3) ต่อสินค้า 1 รายการ");
      }

      if(item.brandGifts && Array.isArray(item.brandGifts)) {
         item.brandGifts.forEach(g => processGift(g));
      }
      if(item.channelGifts && Array.isArray(item.channelGifts)) {
         item.channelGifts.forEach(g => processGift(g));
      }
    });
    if (priceChanges.length) {
      const baht = n => n.toLocaleString('en-US');
      throw cartChangedError_("ราคาเปลี่ยนจากที่แสดงในตะกร้า: " + priceChanges.map(c => c.name + " จาก " + baht(c.was) + " เป็น " + baht(c.now) + " บาท").join(', ') + " (ยังไม่มีการบันทึก)", priceChanges);
    }
    
    // ส่วนลดทุกแถวต้องตรวจกับชีตฝั่ง server — ห้ามเชื่อมูลค่าที่ client ส่งมา
    let discountsList = [];
    if (payload.discounts && Array.isArray(payload.discounts)) {
      discountsList = payload.discounts;
    } else if (payload.discount && parseFloat(payload.discount) > 0) {
      discountsList = [{ name: payload.promo, value: payload.discount }];
    }
    if (discountsList.length > 0) {
      const promoList = getTableDataAsJson_(ss.getSheetByName("Promotions"));
      let autoRules = getTableDataAsJson_(ss.getSheetByName("AutoPromotions"));
      // ไม่มีกติกาในชีต = ไม่มีส่วนลดซื้อคู่ (เดิมมีส่วนลด 10% โมบาย→อุปกรณ์เสริม ในตัว — เอาออก 2026-12-15 ตามที่เจ้าของร้านสั่ง)
      // เพดานส่วนลด Auto Bundle คำนวณครั้งเดียวรวมทั้งออเดอร์ (ไม่ใช่ต่อแถว) — client ปกติส่งแถว 'Auto Bundle' แถวเดียวต่อออเดอร์
      // (ดู JS.html pos.confirmCheckout) แต่ payload เป็น input จาก client ดิบๆ ห้ามเชื่อจำนวนแถว ต้องกันแยกกันส่งหลายแถวแล้วได้ส่วนลดคูณ
      let maxAutoTotal = 0;
      autoRules.forEach(r => {
        if (!statusOn_(r.Status)) return;
        const buyCat = (r['Buy Category'] || '').toString().trim();
        const getCat = (r['Get Discount Category'] || '').toString().trim();
        const pct = parseFloat(r['Discount Percent']) || 0;
        // เงื่อนไข Channel ร่วมรายการ (เว้นว่าง/'*'/'all' = ทุกช่องทาง) — tokenize เทียบทีละช่องทาง ตามรูปแบบเดียวกับ GiftMappings.Channel
        const ruleChRaw = (r['Channel'] || '').toString().trim();
        const ruleChTokens = ruleChRaw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        const ruleChMatches = ruleChRaw === '' || ruleChRaw === '*' || ruleChRaw.toLowerCase() === 'all' || ruleChTokens.includes(actualChannel.toString().trim().toLowerCase());
        if (!ruleChMatches) return;
        if ((catQtys[buyCat] || 0) > 0 && (catQtys[getCat] || 0) > 0) {
          maxAutoTotal += ((catTotals[getCat] || 0) * pct) / 100;
        }
      });
      let autoBundleUsed = 0;
      // สะสมยอดใช้ต่อแถวในชีต Promotions — กัน client ส่งโปรเดิมซ้ำหลายแถวแล้วแต่ละแถวผ่านเพดานแยกกันเป็นเอกเทศ (เพดานจริงต้องนับรวมต่อโปรหนึ่งแถว)
      const promoUsed = {};
      // โค้ดคูปอง (ชื่อส่วนลดขึ้นต้นด้วย COUPON:) — ตรวจกับชีต Coupons ฝั่ง server ทุกครั้ง และนับการใช้งานหลังบันทึกออเดอร์สำเร็จ
      const couponRows = getTableDataAsJson_(ss.getSheetByName("Coupons"), true);
      var couponCodesUsed = [];
      // ส่วนลดรวมไม่เกินค่าสินค้า: ตัดตามลำดับจนเหลือ 0 แถวที่ไม่เหลือให้ลดไม่ถูกบันทึก (หน้าเว็บคิดแบบเดียวกันใน pos.capDiscounts)
      let goodsLeft = Object.keys(catTotals).reduce((s, k) => s + catTotals[k], 0);
      discountsList.forEach(d => {
        let val = parseFloat(d.value || 0);
        if (!(val > 0)) return;
        const dName = (d.name || '').toString().trim();
        if (dName.indexOf('ส่วนลดพิเศษ (Bundle') === 0 || dName.indexOf('Auto Bundle') > -1) { // ชื่อเดิม: หน้าเว็บที่เปิดค้างไว้ยังส่งมา
          autoBundleUsed += val;
          if (autoBundleUsed > maxAutoTotal + 0.01) throw new Error("ส่วนลด Bundle ไม่ตรงกับเงื่อนไขโปรโมชั่นของระบบ");
        } else if (dName.indexOf('COUPON:') === 0) {
          const cCode = dName.substring(7).trim();
          if (couponCodesUsed.indexOf(cCode.toUpperCase()) > -1) throw new Error("ใช้โค้ดคูปองซ้ำในออเดอร์เดียวกันไม่ได้: " + cCode);
          const goodsTotalC = Object.keys(catTotals).reduce((s, k) => s + catTotals[k], 0);
          const ev = evaluateCoupon_(couponRows, cCode, goodsTotalC);
          if (!ev.ok) throw new Error(ev.message);
          if (val > ev.discount + 0.01) throw new Error("มูลค่าส่วนลดเกินที่คูปองกำหนด: " + cCode);
          if (goodsLeft > 0) couponCodesUsed.push(cCode.toUpperCase()); // ไม่ได้ลดจริง = ไม่นับสิทธิ์คูปอง
        } else {
          // ชื่อซ้ำกันได้ (แยกแถวตามรุ่น) จึงดูจากรหัสที่หน้าเว็บส่งมา ; หน้าที่เปิดค้างไว้ก่อนอัปเดตไม่ส่งรหัส = แถวที่ใช้กับตะกร้านี้ได้และเพดานพอดีกับยอดที่สุด
          // ผิดข้อไหนก็ตอบ CART_CHANGED: หน้าเว็บโหลดส่วนลดใหม่ ถอดตัวที่ใช้ไม่ได้ออก แล้วให้ยืนยันอีกครั้ง
          const dId = cellText_(d.id);
          const offers = promoList.filter(p => cellText_(p['Promo Name']) === dName && ['เปิด', 'open', 'active', 'on', 'true'].includes(cellText_(p.Status).toLowerCase()) && (!dId || cellText_(p['Promo ID']) === dId)).map(p => {
            const base = listHits_(p[PROMO_SCOPE_COLS_[1]], [actualChannel]) ? cartLines.reduce((s, l) => s + (listHits_(p[PROMO_SCOPE_COLS_[0]], l.names) ? l.amount : 0), 0) : 0; // ยอดสินค้าที่ร่วมรายการ (ราคาจากชีต)
            // รองรับค่าที่มีสัญลักษณ์ เช่น "฿500", "10%", "1,000 บาท" ให้ตรงกับที่หน้า POS อ่านได้
            const promoVal = parseFloat((p.Value || 0).toString().replace(/[^\d.\-]/g, '')) || 0, used = promoUsed[p._rowIndex] || 0;
            // โปร Percent: เพดานส่วนลด = pct% ของยอดสินค้าที่ร่วมรายการ — Fixed: เพดาน = Value ตรงๆ (ครั้งเดียวต่อบิล)
            return { row: p._rowIndex, base: base, used: used, left: (/percent|%/i.test(cellText_(p['Discount Type'])) ? (base * promoVal) / 100 : promoVal) - used };
          });
          if (!offers.length) throw cartChangedError_("ไม่พบโปรโมชั่นส่วนลด หรือโปรโมชั่นถูกปิดใช้งาน: " + dName + " (ยังไม่มีการบันทึก)");
          const fits = offers.filter(o => o.base > 0), offer = fits.filter(o => val <= o.left + 0.01).sort((a, b) => a.left - b.left)[0];
          if (!fits.length) throw cartChangedError_('"' + dName + '" ใช้กับสินค้าในตะกร้านี้หรือช่องทาง ' + actualChannel + " ไม่ได้ (ยังไม่มีการบันทึก)");
          if (!offer) throw cartChangedError_("มูลค่าส่วนลดเกินที่โปรโมชั่นกำหนด: " + dName + " (ยังไม่มีการบันทึก)");
          promoUsed[offer.row] = offer.used + val;
          val = Math.min(val, offer.base - offer.used); // ไม่เกินราคาของสินค้าที่ร่วมรายการ
        }
        val = Math.min(val, goodsLeft);
        if (!(val > 0)) return;
        goodsLeft = Math.round((goodsLeft - val) * 100) / 100;
        orderRows.push([
          orderId, now, actualChannel, actualBranch, "", "",
          "", "", "",
          "DISCOUNT", sanitizeSheetText_(dName), 1, -val,
          "", "", "", "",
          "", "", -val, "Pending", "", "", "", "", "", activeCampaign, "", ""
        ]);
      });
    }
    
    let newStocks = [];
    for (let i = 1; i < prodData.length; i++) {
       newStocks.push([prodData[i][stockIdx]]);
    }
    // ลำดับการเขียน (2026-11-17): ตัดสต๊อก → เขียนใบจอง → เขียน InventoryLog
    // ถ้าเขียนใบจองไม่สำเร็จ คืนสต๊อกเป็นค่าก่อนตัดทันที (เดิม: สต๊อกถูกตัดไปแล้วแต่ไม่มีใบจอง)
    // InventoryLog เขียนหลังสุดและพังได้โดยไม่ทำให้การจองล้ม (ใบจองบันทึกแล้ว — ถ้าตอบ error ผู้ใช้จะกดจองซ้ำ)
    let stockBackup = null;
    if (newStocks.length > 0) {
      const stockRange = prodSheet.getRange(2, stockIdx + 1, newStocks.length, 1);
      stockBackup = stockRange.getValues();
      stockRange.setValues(newStocks);
      // สต๊อกเปลี่ยนแล้วต้องเคลียร์ cache — ไม่งั้น POS เห็นสต๊อกเก่าได้ถึง 6 ชม. แล้วขายเกิน
      clearTableCache_("Products");
    }
    let orderStartRow = 0;
    try {
    if (orderRows.length > 0) {
      orderStartRow = orderSheet.getLastRow() + 1;
      // กันสูตรอีกชั้นที่จุดเขียน: ชื่อสินค้า ช่องทาง สาขา อ่านมาจากชีต และ Client Request ID มาจากหน้าเว็บ — ยังไม่มี ' นำหน้า (SKU ต้องตรงกับหน้าสินค้าทุกตัวอักษร จึงไม่แตะ)
      const skuCi = orderHeaders.indexOf('SKU'), textCols = orderTextCols_(), isText = orderHeaders.map(h => textCols.indexOf(h) > -1);
      orderRows.forEach(r => r.forEach((v, c) => { if (c !== skuCi) r[c] = keepText_(v, isText[c]); }));
      growSheet_(orderSheet, orderStartRow + orderRows.length - 1);
      isText.forEach((yes, c) => { if (yes) orderSheet.getRange(orderStartRow, c + 1, orderRows.length, 1).setNumberFormat('@'); });
      skuAsText_(orderSheet, orderRows, orderStartRow, orderHeaders.indexOf('SKU'));
      orderSheet.getRange(orderStartRow, 1, orderRows.length, orderRows[0].length).setValues(orderRows);
      SpreadsheetApp.flush(); // ให้ error ของการเขียนใบจองเกิดตรงนี้ (คืนสต็อกได้) ไม่ใช่ไปเกิดตอนเขียนประวัติสต็อก
      lastOrderNo_(orderId);
    }
    } catch (orderWriteErr) {
      const stuck = [];
      // Google อาจเขียนแถวไปแล้วแต่ตอบว่าไม่สำเร็จ: เอาแถวของใบนี้ออก ไม่งั้นมีใบจองค้างในชีตทั้งที่พนักงานเห็นว่าจองไม่สำเร็จ (2026-12-27)
      try {
        if (orderStartRow && orderSheet.getLastRow() >= orderStartRow) {
          const written = orderSheet.getRange(orderStartRow, 1, orderRows.length, orderRows[0].length);
          if (written.getValues()[0][0] === orderId) written.clearContent();
        }
      } catch (e) { stuck.push('order rows'); }
      if (stockBackup) {
        try {
          prodSheet.getRange(2, stockIdx + 1, stockBackup.length, 1).setValues(stockBackup);
          clearTableCache_("Products");
        } catch (e) { stuck.push('stock'); }
      }
      if (stuck.length) logAudit_(secureUser.Username, "CHECKOUT_ERROR", "Order " + orderId + " was not saved AND could not be put back (" + stuck.join(', ') + ") - check the order and Products stock by hand: " + orderWriteErr);
      throw orderWriteErr;
    }
    if (invRows.length > 0) {
      try {
        appendInventoryLog_(invSheet, invRows);
      } catch (invErr) {
        try { logAudit_(secureUser.Username, "CHECKOUT_WARN", "Order " + orderId + " saved but InventoryLog was not written: " + invErr); } catch (e3) {}
      }
    }

    logAudit_(secureUser.Username, "CHECKOUT", "Created Order: " + orderId);
    if (orderRows.length > 0) logOrderStatus_(ss, orderId, '', 'Pending', secureUser.Username);
    // นับจำนวนใช้คูปองพลาด = คูปองจำกัดสิทธิ์อาจถูกใช้เกิน — ไม่ทำให้การจองล้ม แต่ต้องมีร่องรอยใน AuditLog (ไม่บันทึกตัวโค้ด)
    try { bumpCouponUsage_(ss, couponCodesUsed || []); } catch (cuErr) {
      try { logAudit_(secureUser.Username, "COUPON_USAGE_ERROR", "Order " + orderId + ": coupon usage count was not updated (" + (couponCodesUsed || []).length + " code) - " + cuErr); } catch (e3) {}
    }
    after.notify = () => sendCheckoutWebhookNotification_(ss, orderId, actualChannel, actualBranch, payload, orderRows, prodData, skuIdx, nameIdx, stockIdx);
    return { status: 'success', orderId: orderId };
  } catch(e) {
    return Object.assign({ status: 'error', message: errMsg_(e) }, e.code === 'CART_CHANGED' ? { code: e.code, changes: e.changes } : {});
  } finally {
    // ใบจองถูกเขียนลงชีตแล้วก่อนถึงตรงนี้ — ประวัติที่ค้างอยู่เขียนไม่สำเร็จต้องไม่เปลี่ยนคำตอบเป็น error (พนักงานจะจองซ้ำ)
    try { lock.releaseLock(); } catch (lateErr) {
      try { logAudit_(secureUser.Username, "CHECKOUT_WARN", "A write after the order was not confirmed: " + lateErr); } catch (e3) {}
    }
  }
}

// 5. ระบบส่งแจ้งเตือนออเดอร์ใหม่ + แจ้งเตือนสต๊อกใกล้หมด (Low Stock Alert) ผ่าน Webhook / LINE Messaging / Discord / Google Chat
function sendCheckoutWebhookNotification_(ss, orderId, channel, branch, payload, orderRows, prodData, skuIdx, nameIdx, stockIdx) {
  const settings = getKeyValueSettings_(ss);
  const webhookUrl = (settings.WebhookUrl || '').toString().trim();
  if (!webhookUrl || !/^https:\/\//i.test(webhookUrl)) return;

  const lowThreshold = parseInt(settings.LowStockThreshold || '3', 10) || 3;
  const custName = cellText_(payload.customerName) || '-';
  let netTotal = 0;
  const mainItems = [];
  const lowStockItems = [];

  orderRows.forEach(r => {
    const net = parseFloat(r[19]) || 0;
    netTotal += net;
    const sku = (r[9] || '').toString();
    const pName = (r[10] || '').toString();
    const qty = parseInt(r[11] || 0, 10);
    if (sku && sku !== 'DISCOUNT' && net > 0) {
      mainItems.push(pName + ' x' + qty);
      for (let i = 1; i < prodData.length; i++) {
        if (String(prodData[i][skuIdx]) === String(sku)) {
          const rem = parseInt(prodData[i][stockIdx] || 0, 10);
          if (rem <= lowThreshold) {
            lowStockItems.push(prodData[i][nameIdx] + ' (เหลือ ' + rem + ' ชิ้น)');
          }
          break;
        }
      }
    }
  });

  const msgText = "⚡ [Pre Booking ORDER] ใบจองใหม่: " + orderId +
    "\nสาขา: " + branch + " (" + channel + ")" +
    "\nลูกค้า: " + custName +
    "\nรายการ: " + (mainItems.join(', ') || '-') +
    "\nยอดสุทธิ: ฿" + netTotal.toLocaleString() +
    (lowStockItems.length > 0 ? "\n⚠️ แจ้งเตือนสต๊อกใกล้หมด: " + lowStockItems.join(', ') : "");

  UrlFetchApp.fetch(webhookUrl, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      text: msgText,
      content: msgText,
      orderId: orderId,
      branch: branch,
      channel: channel,
      netTotal: netTotal,
      lowStockAlerts: lowStockItems
    }),
    muteHttpExceptions: true
  });
}

function sendWebhookSummary_(payload, secureUser, ss) {
  if (!secureUser || secureUser.Role !== 'Admin') return { status: 'error', message: 'Permission Denied: Admin only' };
  const settings = getKeyValueSettings_(ss);
  const webhookUrl = (settings.WebhookUrl || '').toString().trim();
  if (!webhookUrl || !/^https:\/\//i.test(webhookUrl)) {
    return { status: 'error', message: 'กรุณาบันทึก Webhook URL (https://...) ก่อนส่งแจ้งเตือน' };
  }
  const mode = (payload && payload.mode === 'test') ? 'test' : 'daily';
  const appName = (settings.SystemName || 'Pre Booking').toString().trim();
  let msgText = '';
  let summary = null;

  if (mode === 'test') {
    msgText = "✅ [" + appName + "] ทดสอบการเชื่อมต่อ Webhook สำเร็จ (" + Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyy-MM-dd HH:mm") + ")";
  } else {
    const todayKey = Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyy-MM-dd");
    const orders = getTableDataAsJson_(ss.getSheetByName("Orders"), true);
    const products = getTableDataAsJson_(ss.getSheetByName("Products"), true);
    const lowThreshold = parseInt(settings.LowStockThreshold || '3', 10) || 3;

    const orderIds = {};
    let netTotal = 0, qtyTotal = 0;
    orders.forEach(o => {
      if ((o['Order Status'] || '').toString().trim() === 'Cancelled') return;
      const ts = savedTimeMs_(o.Timestamp);
      if (isNaN(ts) || Utilities.formatDate(new Date(ts), "Asia/Bangkok", "yyyy-MM-dd") !== todayKey) return;
      if (o.OrderID) orderIds[o.OrderID] = true;
      netTotal += parseFloat(o['Row Total'] || 0) || 0;
      const sku = (o.SKU || '').toString().trim();
      if (sku && sku !== 'DISCOUNT' && (parseFloat(o['Unit Price'] || 0) || 0) > 0) {
        qtyTotal += parseInt(o.Qty || 0, 10) || 0;
      }
    });

    const lowStock = [];
    products.forEach(p => {
      if (!statusOn_(p.Status) || productSaleState_(p) !== 'live') return;
      if ((p.Category || '').toString().includes('ของแถม')) return;
      const st = parseInt(p.Stock || 0, 10) || 0;
      if (st <= lowThreshold) lowStock.push((p['Product Name'] || p.SKU) + ' (' + st + ')');
    });

    const orderCount = Object.keys(orderIds).length;
    summary = { date: todayKey, orderCount: orderCount, qtyTotal: qtyTotal, netTotal: netTotal, lowStockCount: lowStock.length };
    msgText = "📊 [" + appName + "] สรุปยอดจองวันที่ " + todayKey +
      "\n• จำนวนใบจอง: " + orderCount + " ใบ (" + qtyTotal + " ชิ้น)" +
      "\n• ยอดสุทธิ: ฿" + Math.round(netTotal).toLocaleString() +
      (lowStock.length > 0 ? "\n⚠️ สต๊อกต่ำกว่าเกณฑ์ (" + lowThreshold + " ชิ้น): " + lowStock.slice(0, 10).join(', ') + (lowStock.length > 10 ? ' และอีก ' + (lowStock.length - 10) + ' รายการ' : '') : "\n✅ สต๊อกทุกรายการปกติ");
  }

  UrlFetchApp.fetch(webhookUrl, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ text: msgText, content: msgText, summary: summary }),
    muteHttpExceptions: true
  });
  logAudit_(secureUser.Username, "SEND_WEBHOOK_SUMMARY", "Sent " + mode + " webhook notification");
  return { status: 'success', mode: mode, summary: summary, message: mode === 'test' ? 'ส่งข้อความทดสอบแล้ว' : 'ส่งสรุปยอดวันนี้แล้ว' };
}

// 4. ระบบค้นหาและติดตามสถานะใบจอง (Order Tracking & Digital Booking Pass)
function trackOrderLookup_(payload, secureUser, ss) {
  const qRaw = ((payload && payload.query) ? payload.query : '').toString().trim();
  if (!qRaw || qRaw.length < 3) throw new Error("กรุณากรอกเลขที่ใบจอง (เช่น ORD-...) หรือเบอร์โทรศัพท์อย่างน้อย 4 หลัก");
  const sheet = ss.getSheetByName("Orders");
  if (!sheet) return { status: 'success', orders: [] };
  const data = sheet.getDataRange().getDisplayValues();
  if (data.length <= 1) return { status: 'success', orders: [] };

  const headers = data[0].map(h => h.toString().trim());
  const idx = (name) => headers.indexOf(name);
  const oIdIdx = idx("OrderID"), tsIdx = idx("Timestamp"), chIdx = idx("Channel"), brIdx = idx("Branch Code");
  const cNameIdx = idx("Customer Name"), phoneIdx = idx("Contact Number"), skuIdx = idx("SKU");
  const prodIdx = idx("Product Name"), qtyIdx = idx("Qty"), priceIdx = idx("Unit Price");
  const netIdx = idx("Row Total"), stIdx = idx("Order Status"), remIdx = idx("Remark");
  const depIdx = idx("Deposit");

  const qLower = qRaw.toLowerCase();
  const qDigits = qRaw.replace(/\D/g, '');
  const matchedOrderIds = {};

  for (let i = data.length - 1; i >= 1; i--) {
    const row = data[i];
    const oid = (row[oIdIdx] || '').toString().trim();
    if (!oid) continue;
    if (secureUser.Role === 'Sales' && brIdx > -1 && row[brIdx] !== secureUser['Branch Code']) continue;

    const rawPhone = phoneIdx > -1 ? deobfuscate_((row[phoneIdx] || '').toString().trim()) : '';
    const phoneDigits = rawPhone.replace(/\D/g, '');
    const cName = cNameIdx > -1 ? (row[cNameIdx] || '').toString().trim().toLowerCase() : '';

    const matchOid = oid.toLowerCase().indexOf(qLower) !== -1;
    const matchPhone = qDigits.length >= 4 && phoneDigits.indexOf(qDigits) !== -1;
    const matchName = qLower.length >= 3 && cName.indexOf(qLower) !== -1;

    if (matchOid || matchPhone || matchName) {
      matchedOrderIds[oid] = true;
      if (Object.keys(matchedOrderIds).length >= 10) break;
    }
  }

  const orderMap = {};
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const oid = (row[oIdIdx] || '').toString().trim();
    if (!matchedOrderIds[oid]) continue;
    if (!orderMap[oid]) {
      const rawPhone = phoneIdx > -1 ? deobfuscate_((row[phoneIdx] || '').toString().trim()) : '';
      const maskedPhone = rawPhone.length >= 7 ? (rawPhone.slice(0, 3) + '-XXX-' + rawPhone.slice(-4)) : rawPhone;
      orderMap[oid] = {
        orderId: oid,
        timestamp: tsIdx > -1 ? row[tsIdx] : '',
        channel: chIdx > -1 ? row[chIdx] : '',
        branch: brIdx > -1 ? row[brIdx] : '',
        customerName: cNameIdx > -1 ? row[cNameIdx] : '',
        maskedPhone: maskedPhone,
        status: stIdx > -1 ? (row[stIdx] || 'Pending') : 'Pending',
        deposit: depIdx > -1 ? (parseFloat(String(row[depIdx] || '0').replace(/,/g, '')) || 0) : 0,
        remark: remIdx > -1 ? row[remIdx] : '',
        netTotal: 0,
        items: [],
        gifts: [],
        discounts: []
      };
    }
    const o = orderMap[oid];
    if (!o.customerName && cNameIdx > -1 && row[cNameIdx]) o.customerName = row[cNameIdx];
    if (stIdx > -1 && row[stIdx]) o.status = row[stIdx];
    const sku = skuIdx > -1 ? (row[skuIdx] || '').toString().trim() : '';
    const pName = prodIdx > -1 ? (row[prodIdx] || '').toString().trim() : '';
    const qty = qtyIdx > -1 ? (parseInt(row[qtyIdx] || '1', 10) || 1) : 1;
    const unitPrice = priceIdx > -1 ? (parseFloat(String(row[priceIdx] || '0').replace(/,/g, '')) || 0) : 0;
    const netPrice = netIdx > -1 ? (parseFloat(String(row[netIdx] || '0').replace(/,/g, '')) || 0) : 0;
    o.netTotal += netPrice;
    if (sku === 'DISCOUNT' || netPrice < 0) {
      o.discounts.push({ name: pName, amount: Math.abs(netPrice) });
    } else if (unitPrice === 0 && netPrice === 0) {
      o.gifts.push({ sku: sku, name: pName, qty: qty });
    } else {
      o.items.push({ sku: sku, name: pName, qty: qty, price: unitPrice, net: netPrice });
    }
  }

  Object.keys(orderMap).forEach(k => { orderMap[k].history = getOrderStatusHistory_(ss, k, true); });
  return { status: 'success', orders: Object.values(orderMap).reverse() };
}

// 4.1 ระบบติดตามสถานะคำสั่งจอง & บัตรรับเครื่องดิจิทัลสำหรับลูกค้า (Public Booking Tracking & Digital Pass)
// ปลอดภัยตามมาตรฐาน PDPA: ค้นหาด้วย Order ID + ตรวจสอบเบอร์โทร 4 ตัวท้าย (หรือเบอร์เต็ม) และ Mask ข้อมูลส่วนตัว
// กันเดา (2026-11-17): ต้องส่งเบอร์โทรอย่างน้อย 4 หลักท้ายเสมอ (ใบจองที่ไม่มีเบอร์ = เปิดดูทางนี้ไม่ได้), ผิดเกิน PUBLIC_TRACK_MAX_FAILS_ ครั้ง
// ต่อเลขใบจองใน 15 นาที = ล็อกเลขนั้นชั่วคราว, ผิดรวมทั้งระบบเกิน PUBLIC_TRACK_GLOBAL_MAX_ ใน 10 นาที = ปิดช่องนี้ชั่วคราว (GAS ไม่เห็น IP ผู้เรียก
// จึงนับต่อผู้เรียกไม่ได้), "ไม่พบใบจอง" กับ "เบอร์ไม่ตรง" ตอบข้อความเดียวกัน และไม่ส่ง Remark ออกไป
var PUBLIC_TRACK_MAX_FAILS_ = 5;
var PUBLIC_TRACK_FAIL_TTL_ = 900;
var PUBLIC_TRACK_GLOBAL_MAX_ = 100;
var PUBLIC_TRACK_GLOBAL_TTL_ = 600;
var PUBLIC_TRACK_NOT_FOUND_MSG_ = "ไม่พบใบจอง หรือเบอร์โทรศัพท์ไม่ตรงกับใบจองนี้ กรุณาตรวจสอบเลขที่ใบจองและเบอร์ 4 ตัวท้าย";

function publicTrackOrderLookup_(payload, ss) {
  const orderId = ((payload && payload.orderId) ? payload.orderId : '').toString().trim();
  const phone = ((payload && payload.phone) ? payload.phone : '').toString().trim();
  if (!orderId) throw new Error("กรุณาระบุเลขที่ใบจอง (Order ID)");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(orderId)) return { status: 'error', message: PUBLIC_TRACK_NOT_FOUND_MSG_ };
  // ยังไม่ส่งเบอร์ (หรือสั้นกว่า 4 หลัก) = ขอเบอร์ก่อนเสมอ โดยไม่อ่านชีต — จึงไม่บอกว่าเลขใบจองนี้มีอยู่จริงหรือไม่
  if (phone.replace(/\D/g, '').length < 4) {
    return { status: 'require_phone', orderId: orderId, message: "เพื่อความปลอดภัยของข้อมูล กรุณาระบุเบอร์โทรศัพท์ 4 ตัวท้ายที่ใช้สั่งจอง" };
  }
  const rlCache = CacheService.getScriptCache();
  const rlKey = 'TRACK_FAIL_' + orderId.toUpperCase();
  const rlGlobalKey = 'TRACK_FAIL_ALL';
  const failCount = parseInt(rlCache.get(rlKey) || '0', 10);
  const globalFails = parseInt(rlCache.get(rlGlobalKey) || '0', 10);
  if (failCount >= PUBLIC_TRACK_MAX_FAILS_) return { status: 'error', message: "ตรวจสอบใบจองนี้ผิดเกินกำหนด กรุณารอ 15 นาทีแล้วลองใหม่ หรือติดต่อสาขาที่ทำการจอง" };
  if (globalFails >= PUBLIC_TRACK_GLOBAL_MAX_) return { status: 'error', message: "ระบบติดตามใบจองปิดชั่วคราว กรุณาลองใหม่ในอีก 10 นาที หรือติดต่อสาขาที่ทำการจอง" };
  const trackFail = () => {
    rlCache.put(rlKey, String(failCount + 1), PUBLIC_TRACK_FAIL_TTL_);
    rlCache.put(rlGlobalKey, String(globalFails + 1), PUBLIC_TRACK_GLOBAL_TTL_);
    return { status: 'error', message: PUBLIC_TRACK_NOT_FOUND_MSG_ };
  };

  const sheet = ss.getSheetByName("Orders");
  if (!sheet) return { status: 'error', message: "ไม่พบข้อมูลใบจองในระบบ" };
  const data = sheet.getDataRange().getDisplayValues();
  if (data.length <= 1) return { status: 'error', message: "ยังไม่มีข้อมูลใบจองในระบบ" };

  const headers = data[0].map(h => h.toString().trim());
  const idx = (name) => headers.indexOf(name);
  const oIdIdx = idx("OrderID"), tsIdx = idx("Timestamp"), chIdx = idx("Channel"), brIdx = idx("Branch Code");
  const cNameIdx = idx("Customer Name"), phoneIdx = idx("Contact Number"), skuIdx = idx("SKU");
  const prodIdx = idx("Product Name"), qtyIdx = idx("Qty"), priceIdx = idx("Unit Price");
  const netIdx = idx("Row Total"), stIdx = idx("Order Status");
  const depIdx = idx("Deposit"), pickDateIdx = idx("Pickup Date");

  const qOrderUpper = orderId.toUpperCase();
  const phoneDigits = phone.replace(/\D/g, '');

  let matched = false;
  let orderData = null;
  // เบอร์โทรอยู่เฉพาะแถวแรกของใบจอง — ใช้ค่าแรกที่ไม่ว่าง แล้วตรวจให้ผ่านก่อนสร้างผลลัพธ์ใดๆ
  const orderRowsIdx = [];
  let storedPhoneDigits = '';
  for (let i = 1; i < data.length; i++) {
    if ((data[i][oIdIdx] || '').toString().trim().toUpperCase() !== qOrderUpper) continue;
    orderRowsIdx.push(i);
    if (!storedPhoneDigits && phoneIdx > -1) storedPhoneDigits = deobfuscate_((data[i][phoneIdx] || '').toString().trim()).replace(/\D/g, '');
  }
  if (!orderRowsIdx.length || storedPhoneDigits.length < 4 || !storedPhoneDigits.endsWith(phoneDigits)) return trackFail();

  for (let k = 0; k < orderRowsIdx.length; k++) {
    const row = data[orderRowsIdx[k]];
    const oid = (row[oIdIdx] || '').toString().trim();

    if (!orderData) {
      matched = true;
      let rawCust = cNameIdx > -1 ? (row[cNameIdx] || '').toString().trim() : '';
      let maskedName = '-';
      if (rawCust) {
        const parts = rawCust.split(' ');
        if (parts.length > 1) {
          maskedName = parts[0] + ' ' + (parts[1].length > 1 ? parts[1].slice(0, 1) + '***' : '*');
        } else {
          maskedName = rawCust.length > 3 ? rawCust.slice(0, 3) + '***' : rawCust;
        }
      }
      const maskedPhone = storedPhoneDigits.length >= 7 
        ? (storedPhoneDigits.slice(0, 3) + '-XXX-' + storedPhoneDigits.slice(-4)) 
        : (storedPhoneDigits ? '***' + storedPhoneDigits.slice(-4) : '-');

      orderData = {
        orderId: oid,
        timestamp: tsIdx > -1 ? row[tsIdx] : '',
        channel: chIdx > -1 ? row[chIdx] : '',
        branch: brIdx > -1 ? row[brIdx] : '',
        pickupDate: pickDateIdx > -1 ? row[pickDateIdx] : '',
        customerName: maskedName,
        maskedPhone: maskedPhone,
        status: stIdx > -1 ? (row[stIdx] || 'Pending') : 'Pending',
        deposit: depIdx > -1 ? (parseFloat(String(row[depIdx] || '0').replace(/,/g, '')) || 0) : 0,
        netTotal: 0,
        items: [],
        gifts: [],
        discounts: []
      };
    }

    const sku = skuIdx > -1 ? (row[skuIdx] || '').toString().trim() : '';
    const pName = prodIdx > -1 ? (row[prodIdx] || '').toString().trim() : '';
    const qty = qtyIdx > -1 ? (parseInt(row[qtyIdx] || '1', 10) || 1) : 1;
    const unitPrice = priceIdx > -1 ? (parseFloat(String(row[priceIdx] || '0').replace(/,/g, '')) || 0) : 0;
    const netPrice = netIdx > -1 ? (parseFloat(String(row[netIdx] || '0').replace(/,/g, '')) || 0) : 0;
    orderData.netTotal += netPrice;
    if (sku === 'DISCOUNT' || netPrice < 0) {
      orderData.discounts.push({ name: pName, amount: Math.abs(netPrice) });
    } else if (unitPrice === 0 && netPrice === 0) {
      orderData.gifts.push({ sku: sku, name: pName, qty: qty });
    } else {
      orderData.items.push({ sku: sku, name: pName, qty: qty, price: unitPrice, net: netPrice });
    }
  }

  if (!matched || !orderData) return trackFail();
  rlCache.remove(rlKey); // ยืนยันถูก — ล้างตัวนับของใบจองนี้

  // คำนวณยอดคงเหลือชำระหน้าร้าน
  const cancelled = ['Cancelled', 'ยกเลิก'].indexOf(cellText_(orderData.status)) > -1; // ใบที่ยกเลิกแล้วไม่มียอดต้องชำระ
  orderData.balanceDue = cancelled ? 0 : Math.max(0, orderData.netTotal - orderData.deposit);
  orderData.history = getOrderStatusHistory_(ss, orderData.orderId, false);

  return { status: 'success', order: orderData };
}

// 8A.2 — จำลูกค้าเก่าจากเบอร์โทร: สแกน Orders จากแถวล่างสุดขึ้นบน (ออเดอร์ล่าสุดก่อน)
// Contact Number อยู่เฉพาะแถวแรกของออเดอร์ — แถวเก่าอาจเป็น base64 จึงเทียบหลังผ่าน deobfuscate_
// คืนเฉพาะ 4 ฟิลด์ที่ใช้เติมฟอร์ม checkout — ห้ามคืนทั้งแถว (มีข้อมูลออเดอร์อื่นปน)
function getCustomerByPhone_(payload, secureUser, ss) {
  const phone = (payload && payload.phone ? payload.phone : '').toString().replace(/\D/g, '');
  if (!/^\d{9,10}$/.test(phone)) throw new Error("เบอร์โทรศัพท์ไม่ถูกต้อง (ต้องเป็นตัวเลข 9-10 หลัก)");
  const sheet = ss.getSheetByName("Orders");
  if (!sheet) return { status: 'success', found: false };
  const data = sheet.getDataRange().getDisplayValues();
  if (data.length <= 1) return { status: 'success', found: false };
  const headers = data[0].map(h => h.toString().trim());
  const phoneIdx = headers.indexOf("Contact Number");
  if (phoneIdx === -1) return { status: 'success', found: false };
  const nameIdx = headers.indexOf("Customer Name");
  const emailIdx = headers.indexOf("Email");
  const idCardIdx = headers.indexOf("ID Card_Passport");
  const codeIdx = headers.indexOf("Code Handraiser");
  const branchIdx = headers.indexOf("Branch Code");
  for (let i = data.length - 1; i >= 1; i--) {
    const raw = (data[i][phoneIdx] || '').toString().trim();
    if (!raw) continue; // แถวของแถม/ส่วนลด/แถวรอง — ข้าม
    if (deobfuscate_(raw).replace(/\D/g, '') === phone &&
        (secureUser.Role !== 'Sales' || branchIdx === -1 || data[i][branchIdx] === secureUser['Branch Code'])) {
      return {
        status: 'success', found: true,
        customerName: nameIdx > -1 ? (data[i][nameIdx] || '') : '',
        email: emailIdx > -1 ? (data[i][emailIdx] || '') : '',
        idCard: idCardIdx > -1 ? deobfuscate_((data[i][idCardIdx] || '').toString()) : '',
        codeHandraiser: codeIdx > -1 ? (data[i][codeIdx] || '') : ''
      };
    }
  }
  return { status: 'success', found: false };
}

// เปลี่ยนสถานะใบจองทีละใบหรือหลายใบจากหน้ารายการใบจอง (payload: { orderIds: [...], status })
// - Admin/Manager เปลี่ยนเป็นสถานะใดก็ได้; Sales (owner 2026-11-16) เปลี่ยนได้เฉพาะ SALES_ORDER_STATUSES_ (ชำระแล้ว/ส่งมอบแล้ว/ยกเลิก),
//   เฉพาะใบจองของสาขาตัวเอง; ใบที่ยกเลิกแล้วเปลี่ยนต่อได้เฉพาะ Admin (ตรวจใน updateFullOrder_ ภายใต้ lock)
// - สูงสุด SET_ORDER_STATUS_MAX_ ใบต่อครั้ง
// - หาแถวจาก OrderID ฝั่ง server เอง (ไม่รับ _rowIndex จาก client — ตำแหน่งแถวที่ client ถืออยู่อาจเก่าถ้ามีคนลบแถวไปแล้ว)
// - งานจริงทำโดย updateFullOrder_ ทีละใบ: ตรวจชื่อสถานะกับชีต OrderStatus, คืน/ตัดสต๊อกเมื่อยกเลิกหรือนำกลับมา, เขียน AuditLog + OrderStatusLog
// - ใบที่ไม่ผ่าน (ไม่พบ / สต๊อกไม่พอ ฯลฯ) รายงานใน failed โดยไม่ทำให้ใบอื่นล้ม
var SET_ORDER_STATUS_MAX_ = 50;
var SALES_ORDER_STATUSES_ = ['Paid', 'Delivered', 'Cancelled'];

function setOrderStatus_(payload, secureUser, ss) {
  try {
    if (!['Admin', 'Manager', 'Sales'].includes(secureUser.Role)) throw new Error("ไม่มีสิทธิ์เปลี่ยนสถานะใบจอง");
    const isSales = secureUser.Role === 'Sales';
    const status = ((payload && payload.status) == null ? '' : payload.status).toString().trim();
    if (!status) throw new Error("กรุณาเลือกสถานะ");
    if (isSales && SALES_ORDER_STATUSES_.indexOf(status) === -1) throw new Error("พนักงานขายเปลี่ยนสถานะได้เฉพาะ ชำระแล้ว / ส่งมอบแล้ว / ยกเลิก");
    const rawIds = (payload && Array.isArray(payload.orderIds)) ? payload.orderIds : [];
    const ids = [];
    rawIds.forEach(v => {
      const id = (v == null ? '' : v).toString().trim();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error("เลขที่ใบจองไม่ถูกต้อง");
      if (ids.indexOf(id) === -1) ids.push(id);
    });
    if (!ids.length) throw new Error("ไม่ได้เลือกใบจอง");
    if (ids.length > SET_ORDER_STATUS_MAX_) throw new Error("เปลี่ยนสถานะได้ครั้งละไม่เกิน " + SET_ORDER_STATUS_MAX_ + " ใบ");

    const sheet = ss.getSheetByName("Orders");
    if (!sheet) throw new Error("ไม่พบชีต Orders");
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => h.toString().trim());
    const idCol = headers.indexOf("OrderID"), stCol = headers.indexOf("Order Status");
    if (idCol === -1 || stCol === -1) throw new Error("โครงสร้างชีต Orders ไม่ถูกต้อง");

    const updated = [], unchanged = [], failed = [];
    let busy = ''; // ระบบไม่ว่าง: ใบที่เหลือรายงานว่ายังไม่สำเร็จทันที (รอใบละ 10 วินาทีจะเกินเวลาที่หน้าเว็บรอ)
    ids.forEach(id => {
      if (busy) { failed.push({ orderId: id, message: busy }); return; }
      // อ่านตำแหน่งแถวใหม่ทุกใบ — ใบก่อนหน้าไม่ได้เพิ่ม/ลบแถว แต่ผู้ใช้อื่นอาจลบแถวระหว่างรอบได้
      const col = sheet.getRange(1, idCol + 1, sheet.getLastRow(), 1).getValues();
      let rowIdx = 0;
      for (let i = 1; i < col.length; i++) { if ((col[i][0] || '').toString().trim() === id) { rowIdx = i + 1; break; } }
      if (!rowIdx) { failed.push({ orderId: id, message: "ไม่พบใบจองนี้" }); return; }
      const current = (sheet.getRange(rowIdx, stCol + 1).getValue() || 'Pending').toString().trim();
      if (current === status) { unchanged.push(id); return; }
      let r;
      try { r = updateFullOrder_({ "_rowIndex": rowIdx, "Order Status": status }, secureUser, ss, { statusOnly: true }); }
      catch (e) { busy = errMsg_(e); r = { status: 'error', message: busy }; }
      if (r && r.status === 'success') updated.push(id);
      else failed.push({ orderId: id, message: ((r && r.message) || 'ไม่สำเร็จ').toString().replace(/^Error:\s*/, '') });
    });
    return { status: 'success', updated: updated, unchanged: unchanged, failed: failed };
  } catch (e) {
    return { status: 'error', message: errMsg_(e) };
  }
}

// opts.statusOnly = เรียกจาก setOrderStatus_ (เปลี่ยนสถานะอย่างเดียว) — ทางเดียวที่ Sales เข้ามาได้; UPDATE_FULL_ORDER ไม่ส่ง opts
function updateFullOrder_(dataObj, secureUser, ss, opts) {
  const lock = writeLock_();
  try {
    const salesStatusOnly = secureUser.Role === 'Sales' && !!(opts && opts.statusOnly);
    if (secureUser.Role === 'Sales' && !salesStatusOnly) throw new Error("พนักงานขาย (Sales) ไม่มีสิทธิ์แก้ไขออเดอร์");

    const orderSheet = ss.getSheetByName("Orders"); 
    const prodSheet = ss.getSheetByName("Products"); 
    const invSheet = ss.getSheetByName("InventoryLog"); 
    const now = nowText_();
    
    let rowIdx = parseInt(dataObj._rowIndex); 
    if (!rowIdx) throw new Error("ไม่พบตำแหน่งข้อมูล");
    
    const oHeaders = orderSheet.getRange(1, 1, 1, orderSheet.getLastColumn()).getValues()[0].map(h => h.toString().trim());
    // ฟอร์มแก้ไขส่งเลขที่ใบจอง + SKU เดิมมาด้วย (_orig) — แถวเลื่อนเพราะมีคนลบใบจองอื่น ต้องหาแถวใหม่ ไม่เขียนทับใบของคนอื่น
    if (dataObj._orig && typeof dataObj._orig === 'object') {
      const oRows = orderSheet.getLastRow(), colOf = n => orderSheet.getRange(1, oHeaders.indexOf(n) + 1, oRows, 1).getDisplayValues();
      const oIds = colOf("OrderID"), oSkus = colOf("SKU"), wId = cellText_(dataObj._orig.id), wSku = cellText_(dataObj._orig.sku);
      rowIdx = locateRow_(oRows, rowIdx, i => wId !== '' && cellText_(oIds[i][0]) === wId && cellText_(oSkus[i][0]) === wSku);
    }
    const oldRange = orderSheet.getRange(rowIdx, 1, 1, orderSheet.getLastColumn());
    const oldDataRow = oldRange.getValues()[0], shownRow = oldRange.getDisplayValues()[0];
    
    const orderId = oldDataRow[oHeaders.indexOf("OrderID")];
    if (!orderId) throw new Error("ไม่พบ OrderID");
    if (salesStatusOnly) {
      // Sales: เฉพาะสาขาตัวเอง (ตอบเหมือนไม่พบ — ไม่บอกว่ามีใบจองของสาขาอื่น), สถานะใหม่ต้องอยู่ในชุดที่อนุญาต, ใบที่ยกเลิกแล้วล็อก
      const brI = oHeaders.indexOf("Branch Code");
      if (brI === -1 || (oldDataRow[brI] || '').toString().trim() !== (secureUser['Branch Code'] || '').toString().trim()) throw new Error("ไม่พบใบจองนี้");
      if (SALES_ORDER_STATUSES_.indexOf((dataObj["Order Status"] || '').toString().trim()) === -1) throw new Error("พนักงานขายเปลี่ยนสถานะได้เฉพาะ ชำระแล้ว / ส่งมอบแล้ว / ยกเลิก");
    }
    // ใบจองที่ยกเลิกแล้วล็อกสถานะ ทุก Role ยกเว้น Admin (owner 2026-11-16) — Admin ยังนำกลับมาใช้ได้กรณียกเลิกผิด
    if (secureUser.Role !== 'Admin' && dataObj["Order Status"] !== undefined
        && (oldDataRow[oHeaders.indexOf("Order Status")] || '').toString().trim() === 'Cancelled'
        && (dataObj["Order Status"] || '').toString().trim() !== 'Cancelled') throw new Error("ใบจองที่ยกเลิกแล้วเปลี่ยนสถานะไม่ได้ (เฉพาะแอดมิน)");
    
    let newStatus = cellText_(dataObj["Order Status"]) || oldDataRow[oHeaders.indexOf("Order Status")];
    // Order Status/Reservation Status เป็นค่าจาก <select> ที่ควบคุมชุดค่าตายตัว
    // แต่ก็ต้อง whitelist-validate ฝั่ง server เพราะ API รับ payload ดิบได้โดยไม่ผ่าน <select> ของ UI — ไม่งั้นเขียนสตริงใดๆ (รวมถึง formula) ลงคอลัมน์นี้ได้ตรงๆ
    if (dataObj["Order Status"] !== undefined) {
      const statusSheet = ss.getSheetByName("OrderStatus");
      const rawStatuses = statusSheet ? statusSheet.getDataRange().getValues().slice(1).map(r => (r[1] || '').toString().trim()).filter(Boolean) : [];
      // ต้องใช้ fallback ชุดเดียวกับ window.app.getOrderStatusFlow() ฝั่ง client เมื่อชีต OrderStatus มีไม่ถึง 2 แถว — ไม่งั้นสถานะมาตรฐาน (Pending/Confirmed/Paid/Delivered) จะถูกบล็อกตอนบันทึกแก้ไขออเดอร์
      const validStatuses = rawStatuses.length >= 2 ? rawStatuses.slice() : ['Pending', 'Confirmed', 'Paid', 'Delivered'];
      if (!validStatuses.includes('Cancelled')) validStatuses.push('Cancelled');
      if (!validStatuses.includes(newStatus.toString().trim())) throw new Error("สถานะออเดอร์ไม่ถูกต้อง: " + newStatus);
    }
    if (dataObj["Reservation Status"] !== undefined) {
      const validResStatuses = ['', 'จอง T (มีการจอง)', 'จอง F (สวมสิทธิ์การจอง)'];
      if (!validResStatuses.includes(dataObj["Reservation Status"].toString().trim())) throw new Error("ประเภทการจองไม่ถูกต้อง: " + dataObj["Reservation Status"]);
    }
      if (secureUser.Role === 'Manager' || salesStatusOnly) {
        dataObj = { "_rowIndex": dataObj["_rowIndex"], "Order Status": newStatus };
      }

    // นโยบาย 2026-07-05 (รอบ 7.1): PII เขียน plain text — ไม่ obfuscate อีกต่อไป (ฝั่งอ่านคง deobfuscate_ ไว้เพื่อแถวเก่า)

    const prodData = prodSheet.getDataRange().getValues(); 
    const pHeaders = prodData[0];
    const pSkuIdx = pHeaders.indexOf("SKU"); 
    const pStockIdx = prodData[0].indexOf("Stock");
    const pNameIdx = prodData[0].indexOf("Product Name");
    
    const allRows = orderSheet.getDataRange().getValues();
    const orderIdColIdx = oHeaders.indexOf("OrderID");
    
    const matchingRows = [];
    for (let i = 1; i < allRows.length; i++) {
      if (allRows[i][orderIdColIdx] === orderId) {
        matchingRows.push({ rowIndex: i + 1, rowData: allRows[i] });
      }
    }
    
    let invRows = [];
    
    const adjustStockAndLog = (oldStatusVal, newStatusVal, oldSkuVal, newSkuVal, oldQtyVal, newQtyVal, branchVal, oldRemarkVal) => {
      // ไม่มีการเปลี่ยนแปลงที่กระทบสต๊อก — ข้าม ไม่งั้น InventoryLog มีคู่ REVERT/APPLY ขยะทุกแถวทุกครั้งที่แก้ออเดอร์
      if (oldStatusVal !== 'Cancelled' && newStatusVal !== 'Cancelled' && oldSkuVal === newSkuVal && oldQtyVal === newQtyVal) return;
      // ของแถมที่ตอน checkout สต๊อกไม่พอ (processGift) ไม่เคยตัดสต๊อกจริง — ต้องไม่ REVERT (เติมสต๊อกคืน) ให้แถวที่มี marker "รอสต๊อกของแถม" ใน Remark
      const oldWasGiftNoStock = (oldRemarkVal || '').toString().trim() === 'รอสต๊อกของแถม';
      if (oldStatusVal !== 'Cancelled' && oldSkuVal && oldSkuVal !== 'DISCOUNT' && !oldWasGiftNoStock) {
        for (let i = 1; i < prodData.length; i++) {
          if (cellText_(prodData[i][pSkuIdx]) === oldSkuVal) {
            prodData[i][pStockIdx] = parseInt(prodData[i][pStockIdx] || 0) + oldQtyVal;
            invRows.push([generateId_('INV'), now, oldSkuVal, "EDIT (REVERT)", oldQtyVal, branchVal, secureUser.Username]);
            break;
          }
        }
      }
      // แถวของแถมที่เดิมไม่เคยตัดสต๊อกจริง (marker "รอสต๊อกของแถม") แล้ว SKU/Qty ไม่ได้ถูกแก้ไข (แค่สถานะออเดอร์เปลี่ยน เช่น un-cancel)
      // ต้องไม่ตัดสต๊อกจริงตรงนี้ด้วย (สมมาตรกับฝั่ง REVERT ด้านบนที่ข้ามการคืนสต๊อกด้วย marker เดียวกัน) — ไม่งั้น un-cancel ออเดอร์ที่มีของแถมค้างสต๊อก
      // จะไปตัดสต๊อกจริงทั้งที่ Remark ยังบอกว่า "รอสต๊อกของแถม" อยู่ กลายเป็นสต๊อกรั่วตอน cancel ครั้งถัดไป (REVERT จะข้ามคืนสต๊อกที่เพิ่งถูกตัดไปจริง)
      const skipApplyForUnresolvedGift = oldWasGiftNoStock && newSkuVal === oldSkuVal && newQtyVal === oldQtyVal;
      if (newStatusVal !== 'Cancelled' && newSkuVal && newSkuVal !== 'DISCOUNT' && !skipApplyForUnresolvedGift) {
        let newSkuFound = false;
        for (let i = 1; i < prodData.length; i++) {
          if (cellText_(prodData[i][pSkuIdx]) === newSkuVal) {
            newSkuFound = true;
            let currentStock = parseInt(prodData[i][pStockIdx] || 0);
            if (currentStock < newQtyVal) throw new Error("สินค้า " + prodData[i][pNameIdx] + " สต๊อกไม่พอสำหรับการแก้ไข (เหลือ " + currentStock + ")");
            prodData[i][pStockIdx] = currentStock - newQtyVal;
            invRows.push([generateId_('INV'), now, newSkuVal, "EDIT (APPLY)", -newQtyVal, branchVal, secureUser.Username]);
            break;
          }
        }
        if (!newSkuFound) throw new Error("ไม่พบสินค้า SKU: " + newSkuVal);
      }
    };
    
    let orderUpdates = [];
    const textCols = orderTextCols_();
    
    matchingRows.forEach(item => {
      let r = item.rowIndex;
      let rData = item.rowData;
      
      let oldSkuVal = cellText_(rData[oHeaders.indexOf("SKU")]);
      let oldQtyVal = parseInt(rData[oHeaders.indexOf("Qty")] || 0);
      let oldStatusVal = rData[oHeaders.indexOf("Order Status")];
      let branchVal = rData[oHeaders.indexOf("Branch Code")];
      let oldRemarkVal = rData[oHeaders.indexOf("Remark")];
      
      let newSkuVal, newQtyVal, newStatusVal;
      const next = {}; // เฉพาะช่องที่เปลี่ยนจริง: ช่องอื่นของแถว (ข้อความลูกค้า วันที่ สูตรในคอลัมน์ที่ร้านเพิ่มเอง) ไม่ถูกเขียนซ้ำ
      
      if (r === rowIdx) {
        newSkuVal = cellText_(dataObj["SKU"]) || oldSkuVal;
        // Qty = 0 เป็นค่าที่ตั้งใจได้ — ห้ามใช้ || ที่ทำให้ 0 ตกกลับไปเป็นค่าเดิม
        newQtyVal = dataObj["Qty"] !== undefined ? parseInt(dataObj["Qty"], 10) : oldQtyVal;
        if (!Number.isInteger(newQtyVal) || newQtyVal < 0) throw new Error("จำนวน (Qty) ไม่ถูกต้อง");
        newStatusVal = newStatus;

        // ราคาที่จองไว้คือราคาของใบนี้: ราคาในหน้าสินค้าเปลี่ยน (หรือสินค้าถูกลบ) ต้องไม่กระทบยอดเดิม
        // ราคาต่อหน่วย = ค่าที่แอดมินพิมพ์ในฟอร์ม; ไม่ส่งมา/เว้นว่าง = ราคาเดิมของแถว หรือราคาปัจจุบันเมื่อเปลี่ยนเป็นสินค้าอื่น
        const oldUnitPrice = priceNumber_(rData[oHeaders.indexOf("Unit Price")]) || 0;
        let unitPrice = oldUnitPrice;
        ["Product Name", "Category", "Model"].forEach(k => { delete dataObj[k]; }); // มาจาก SKU เสมอ ไม่ใช่จากฟอร์ม
        if (newSkuVal !== oldSkuVal) {
          const pRow = prodData.find((p, i) => i > 0 && cellText_(p[pSkuIdx]) === newSkuVal);
          if (!pRow) throw new Error("ไม่พบสินค้า SKU สำหรับแก้ไข: " + newSkuVal);
          unitPrice = priceNumber_(pRow[pHeaders.indexOf("Price")]) || 0;
          dataObj["Product Name"] = sanitizeSheetText_(pRow[pNameIdx]);
          ["Category", "Model"].forEach(k => { dataObj[k] = cellText_(pRow[pHeaders.indexOf(k)]); });
        }
        if (cellText_(dataObj["Unit Price"]) !== '') {
          unitPrice = Number(cellText_(dataObj["Unit Price"]).replace(/,/g, ''));
          const isDiscount = newSkuVal === 'DISCOUNT';
          if (isNaN(unitPrice) || (isDiscount ? unitPrice > 0 : unitPrice < 0)) throw new Error(isDiscount ? "ราคาต่อหน่วยของแถวส่วนลดต้องเป็นค่าติดลบ เช่น -500" : "ราคาต่อหน่วยไม่ถูกต้อง");
        }
        // ยอดรวมคำนวณฝั่ง server เท่านั้น และเฉพาะเมื่อสินค้า จำนวน หรือราคาของแถวเปลี่ยนจริง — นอกนั้นคงค่าที่บันทึกไว้ทุกช่อง
        ["Qty", "Unit Price", "Row Total"].forEach(k => { delete dataObj[k]; });
        if (newSkuVal !== oldSkuVal || newQtyVal !== oldQtyVal || unitPrice !== oldUnitPrice) {
          dataObj["Qty"] = newQtyVal; dataObj["Unit Price"] = unitPrice; dataObj["Row Total"] = newQtyVal * unitPrice;
        }

        // Deposit เป็นคอลัมน์ตัวเลข ต้องเก็บเป็นตัวเลขเท่านั้น
        // เหมือน Qty ด้านบน — payload ดิบส่งสตริง/formula เข้าคอลัมน์ตัวเลขนี้ตรงๆ ได้ ถ้าไม่ parse+เช็คก่อน
        // แถวของแถม/ส่วนลดไม่มีมัดจำ (ช่องว่าง) — ว่างเหมือนเดิมได้ แต่ลบมัดจำที่มีอยู่ให้ว่างไม่ได้
        const oldDeposit = rData[oHeaders.indexOf("Deposit")];
        if (cellText_(dataObj["Deposit"]) === '' && cellText_(oldDeposit) === '') delete dataObj["Deposit"];
        if (dataObj["Deposit"] !== undefined) {
          const depositVal = parseFloat(dataObj["Deposit"].toString().replace(/,/g, ''));
          if (isNaN(depositVal) || depositVal < 0) throw new Error("จำนวนเงินมัดจำไม่ถูกต้อง");
          dataObj["Deposit"] = depositVal;
          if (depositVal === priceNumber_(oldDeposit)) delete dataObj["Deposit"];
        }

        // ฟอร์มส่งทุกช่องของแถวกลับมาตามที่ตารางแสดง — ข้อความเท่าเดิม = ไม่ได้แก้; ข้อความใหม่ผ่านตัวกันสูตรใน cellEdit_
        oHeaders.forEach((h, c) => {
          if (h === "_rowIndex" || h === "Order Status" || dataObj[h] === undefined || cellText_(dataObj[h]) === cellText_(shownRow[c])) return;
          next[h] = dataObj[h];
          // เซลล์เก่าที่ชีตแปลงเป็นวันที่/ตัวเลขไปแล้ว: บันทึกไม่ครบต้องคืนเป็นข้อความที่เคยเห็น เพราะเซลล์ถูกตั้งเป็นข้อความแล้ว
          if (textCols.indexOf(h) > -1) rData[c] = shownRow[c];
        });
      } else {
        newSkuVal = oldSkuVal;
        newQtyVal = oldQtyVal;
        newStatusVal = newStatus;
      }
      if (cellText_(oldStatusVal) !== cellText_(newStatus)) next["Order Status"] = newStatus;
      
      adjustStockAndLog(oldStatusVal, newStatusVal, oldSkuVal, newSkuVal, oldQtyVal, newQtyVal, branchVal, oldRemarkVal);
      const edit = cellEdit_(r, oHeaders, rData, next, textCols);
      if (edit) orderUpdates.push(edit);
    });
    
    // ลำดับการเขียน (เหมือนตอนจอง): สต๊อก → ใบจอง → InventoryLog
    // เขียนใบจองไม่สำเร็จ = คืนแถวใบจองและสต๊อกเป็นค่าเดิม ไม่งั้นกดยกเลิกซ้ำแล้วสต๊อกถูกคืนสองรอบ
    let stockBackup = null;
    const stockRange = () => prodSheet.getRange(2, pStockIdx + 1, prodData.length - 1, 1);
    let writing = false;
    try {
      if (invRows.length > 0) {
        stockBackup = stockRange().getValues();
        stockRange().setValues(prodData.slice(1).map(p => [p[pStockIdx]]));
        // สต๊อกเปลี่ยนแล้วต้องเคลียร์ cache — ไม่งั้น POS เห็นสต๊อกเก่าได้ถึง 6 ชม.
        clearTableCache_("Products");
      }
      writing = true;
      writeCells_(orderSheet, oHeaders, orderUpdates, textCols);
      SpreadsheetApp.flush(); // ให้ error ของการเขียนเกิดตรงนี้ ตอนที่ยังคืนค่าได้
      lock.saved = true;
    } catch (writeErr) {
      const undo = writing ? undoCells_(orderSheet, oHeaders, orderUpdates, textCols) : [];
      if (stockBackup) { try { stockRange().setValues(stockBackup); clearTableCache_("Products"); } catch (e) { undo.push('stock'); } }
      try { SpreadsheetApp.flush(); } catch (e) { undo.push('flush'); }
      if (undo.length) { try { logAudit_(secureUser.Username, "EDIT_ORDER_ERROR", "Order " + orderId + " was not saved AND could not be put back (" + undo.join(', ') + ") - check the order and Products stock by hand: " + writeErr); } catch (e) {} }
      throw writeErr;
    }
    if (invRows.length > 0) {
      try { appendInventoryLog_(invSheet, invRows); } catch (invErr) {
        try { logAudit_(secureUser.Username, "EDIT_ORDER_WARN", "Order " + orderId + " saved but InventoryLog was not written: " + invErr); } catch (e) {}
      }
    }
    // คูปองจำกัดสิทธิ์: ยกเลิกใบจอง = คืนสิทธิ์, นำกลับมาใช้ = นับใหม่
    const couponMove = { back: [], again: [] };
    matchingRows.forEach(m => {
      const code = couponCodeOfRow_(m.rowData[oHeaders.indexOf("SKU")], m.rowData[oHeaders.indexOf("Product Name")]);
      const was = cellText_(m.rowData[oHeaders.indexOf("Order Status")]) === 'Cancelled', is = cellText_(newStatus) === 'Cancelled';
      if (code && was !== is) couponMove[is ? 'back' : 'again'].push(code);
    });
    if (couponMove.back.length) shiftCouponUsage_(ss, couponMove.back, -1, orderId, secureUser.Username);
    if (couponMove.again.length) shiftCouponUsage_(ss, couponMove.again, 1, orderId, secureUser.Username);
    
    logAudit_(secureUser.Username, "EDIT_ORDER", "Edited Order Bill: " + orderId + " (Status: " + newStatus + ")");
    const prevOrderStatus = matchingRows.length ? (matchingRows[0].rowData[oHeaders.indexOf("Order Status")] || 'Pending').toString().trim() : '';
    if (prevOrderStatus !== (newStatus || '').toString().trim()) logOrderStatus_(ss, orderId, prevOrderStatus, newStatus.toString().trim(), secureUser.Username);
    return { status: 'success' };
  } catch(e) {
    return { status: 'error', message: errMsg_(e) };
  } finally {
    lock.releaseLock();
  }
}
