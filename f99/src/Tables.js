// ===== ทะเบียนตารางกลาง และรายชื่อทุกชุดที่คำนวณจากทะเบียน =====
// GAS โหลดไฟล์ตามลำดับใดก็ได้: ค่าระดับบนที่ต้องใช้ค่าอื่นตอนโหลดต้องอยู่ในไฟล์นี้เท่านั้น (ไฟล์อื่นมีได้แค่ฟังก์ชันและค่าที่ไม่พึ่งไฟล์อื่น)

// คอลัมน์สเปคสินค้าในชีต Products (9 คอลัมน์มาตรฐานสำหรับตารางเปรียบเทียบสเปคและหน้ารายละเอียดสินค้า)
var PRODUCT_SPEC_COLS_ = ["Display", "Processor", "RAM", "Rear Camera", "Front Camera", "Battery", "OS", "Connectivity", "Warranty"];
// วันเปิดตัว/วางขาย (ข้อความ yyyy-MM-dd เวลาไทย) — หน้าร้านใช้ติดป้าย NEW 30 วัน + ชั้น "สินค้าใหม่"; ว่าง = ไม่ใช่สินค้าใหม่
// สินค้าที่สร้างผ่านฟอร์มเพิ่มสินค้าและไม่กรอกวันที่ จะถูกตั้งเป็นวันนี้อัตโนมัติ; สินค้าเดิมในชีตคงว่างจนกว่าแอดมินจะกรอก
var PRODUCT_LAUNCH_COL_ = "Launch Date";
// ช่วงวันที่ขาย (ข้อความ yyyy-MM-dd เวลาไทย, ว่าง = ไม่จำกัด, รวมวันสิ้นสุด): สินค้าที่ Status = เปิด จะขายได้เฉพาะในช่วงนี้
var PRODUCT_SALE_COLS_ = ["Sale Start", "Sale End"];

// ===== ทะเบียนตารางกลาง (2026-12-23) =====
// กติกาของทุกชีตอยู่ที่นี่ที่เดียว รายชื่ออื่นทุกชุด (สิทธิ์อ่าน, แคช, ลบ/เปลี่ยนสถานะหลายรายการ, นำเข้า, สำรอง ...) คำนวณจากทะเบียนนี้
// เพิ่มตารางใหม่ = เพิ่มหนึ่งรายการที่นี่ (ลำดับ = ลำดับที่ Auto Setup สร้างแท็บ)
//   headers    หัวคอลัมน์ (ฟังก์ชัน = ค่าประกาศไว้ในไฟล์อื่น อ่านตอนโหลดจะได้ undefined)
//   create     'core' = Auto Setup สร้าง, 'extra' = สร้างเมื่อบันทึกรายการแรก, ไม่ใส่ = มีฟังก์ชันสร้างของตัวเอง
//   read       role ที่อ่านผ่าน GET_TABLE ได้ (Orders/InventoryLog: Sales ได้เฉพาะสาขาตัวเอง, Invoices: Sales ได้เฉพาะของตัวเอง — กรองใน case GET_TABLE)
//   id         คอลัมน์รหัส; edit = SAVE_RECORD / DELETE_RECORD แตะได้ (ชีตประวัติและ Settings ไม่ใส่โดยตั้งใจ)
//   cache      อ่านผ่านแคช TABLE_<ชื่อ>; bulkDelete / bulkStatus = ทำหลายรายการพร้อมกันได้
//   free       คอลัมน์ข้อความอิสระที่ต้องกันสูตร (ห้ามใส่คอลัมน์ตัวเลข/ตัวเลือก)
//   text       คอลัมน์ที่ต้องเป็นเซลล์ข้อความเมื่อกู้ข้อมูลสำรอง (รหัส / เบอร์ / วันที่แบบข้อความ)
//   importCsv  นำเข้า CSV / วางจาก Excel ได้ + กติกาเฉพาะ (free ในนี้ = ใช้แทน free ของตาราง, allowUpdate = แก้ไขรายการเดิมได้เมื่อผู้ใช้เลือก)
var ROLES_ALL_ = ['Admin', 'Manager', 'Sales'];
var TABLES_ = {
  Products: {
    headers: ["SKU", "Product Name", "Model", "Marketing Model", "Product Group", "Capacity", "Color", "Image URL", "Price", "Stock", "Unit", "Category", "Status", "Channel", "Original Price"].concat(PRODUCT_SPEC_COLS_).concat([PRODUCT_LAUNCH_COL_], PRODUCT_SALE_COLS_),
    create: 'core', read: ROLES_ALL_, id: 'SKU', edit: true, cache: true, bulkDelete: true, bulkStatus: true,
    free: ["Product Name", "Model", "Marketing Model", "Product Group", "Capacity", "Color", "Image URL", "Unit"].concat(PRODUCT_SPEC_COLS_),
    text: ['SKU', PRODUCT_LAUNCH_COL_].concat(PRODUCT_SALE_COLS_)
  },
  Members: {
    headers: ["Username", "Password", "Role", "Name", "Branch Code", "Accessible Menus"],
    create: 'core', read: ['Admin'], id: 'Username', edit: true, bulkDelete: true,
    free: ["Name"], text: ['Username', 'Branch Code'], importCsv: { ciId: true }
  },
  Branches: {
    headers: ["Channel", "Branch Code", "Branch Name", "Area", "Mall", "Region", "Province", "Type Name"],
    create: 'core', read: ROLES_ALL_, id: 'Branch Code', edit: true, cache: true, bulkDelete: true,
    free: ["Channel", "Branch Name", "Area", "Mall", "Region", "Province", "Type Name"], text: ['Branch Code', 'Area'], importCsv: { allowUpdate: true }
  },
  GiftMappings: {
    headers: ["Mapping ID", "Target Mobile (SKU or Group)", "Channel", "Brand Gifts", "Channel Gifts", "Channel Gifts 2", "Channel Gifts 3", "Status"],
    create: 'core', read: ROLES_ALL_, id: 'Mapping ID', edit: true, cache: true, bulkDelete: true, bulkStatus: true,
    free: ["Target Mobile (SKU or Group)", "Brand Gifts", "Channel Gifts", "Channel Gifts 2", "Channel Gifts 3"], text: ['Mapping ID'],
    // ในไฟล์ CSV ช่อง Channel เป็นข้อความที่พิมพ์เอง (ในฟอร์มเป็นช่องติ๊ก)
    importCsv: { free: ["Target Mobile (SKU or Group)", "Channel", "Brand Gifts", "Channel Gifts", "Channel Gifts 2", "Channel Gifts 3"], autoId: { prefix: 'GM-', pad: 3 }, allowUpdate: true }
  },
  Orders: {
    headers: () => ORDERS_HEADERS_, create: 'core', read: ROLES_ALL_,
    text: ['Timestamp', 'SKU', 'OrderID', 'Contact Number', 'ID Card_Passport', 'Booking Phone', 'Code Handraiser', 'Receipt No', 'Pre Order No', 'Pickup Date', 'Client Request ID', 'Branch Code']
  },
  InventoryLog: { headers: ["Log ID", "Timestamp", "SKU", "Action", "Qty", "Branch Code", "User"], create: 'core', read: ROLES_ALL_, text: ['Timestamp', 'SKU', 'Branch Code'] },
  AuditLog: { headers: ["Log ID", "Timestamp", "User", "Action", "Details"], create: 'core', read: ['Admin'], text: ['Timestamp'] },
  Settings: { headers: ["Key", "Value", "Remark"], create: 'core', read: ['Admin'] },
  Channels: {
    headers: ["Channel ID", "Channel Name", "Description"],
    create: 'extra', read: ROLES_ALL_, id: 'Channel ID', edit: true, cache: true, bulkDelete: true,
    free: ["Channel Name", "Description"], text: ['Channel ID'], importCsv: { autoId: { prefix: 'CH-', pad: 2 } }
  },
  Promotions: {
    headers: ["Promo ID", "Promo Name", "Discount Type", "Value", "Status"],
    create: 'extra', read: ROLES_ALL_, id: 'Promo ID', edit: true, cache: true, bulkDelete: true, bulkStatus: true, free: ["Promo Name"], text: ['Promo ID']
  },
  Interests: { headers: ["Interest Name", "Status"], create: 'extra', read: ROLES_ALL_, id: 'Interest Name', edit: true, cache: true, free: ["Interest Name"] },
  OrderStatus: { headers: ["Status ID", "Status Name", "Color Code"], create: 'extra', read: ROLES_ALL_ },
  UI_Banners: {
    headers: ["Banner ID", "Type", "URL", "Status", "Target Link", "Details", "Title", "Button Text", "Start Date", "End Date"],
    create: 'extra', read: ['Admin'], text: ['Banner ID', 'Start Date', 'End Date']
  },
  Target: {
    headers: ["Area", "เป้า"], create: 'extra', read: ['Admin', 'Manager'], id: 'Area', edit: true,
    free: ["Area"], text: ['Area'], importCsv: { free: [], ciId: true, allowReplace: true }
  },
  // รอบจอง (Rounds.js) — แก้ผ่าน ROUND_* เท่านั้น; Manager อ่านได้เพราะรายงานเป้าย้อนหลังใช้
  Rounds: {
    headers: ["Round ID", "Round Name", "Start", "End", "Title", "Auto Start", "Products", "Gift Rules", "Targets", "Applied At", "Closed At", "Created By"],
    create: 'extra', read: ['Admin', 'Manager'], text: ['Round ID', 'Round Name', 'Start', 'End', 'Applied At', 'Closed At']
  },
  Invoices: { headers: () => INVOICES_HEADERS_, create: 'extra', read: ROLES_ALL_, text: ['Invoice ID', 'Invoice No', 'Customer Phone', 'Customer TaxID', 'Requested At', 'Approved At'] },
  AutoPromotions: {
    headers: ["Rule ID", "Buy Category", "Get Discount Category", "Discount Percent", "Message Suggest", "Message Apply", "Status", "Channel"],
    read: ROLES_ALL_, id: 'Rule ID', edit: true, cache: true, bulkDelete: true, bulkStatus: true, free: ["Message Suggest", "Message Apply"], text: ['Rule ID']
  },
  Coupons: { headers: () => COUPON_HEADERS_, read: ['Admin'], id: 'Code', edit: true, free: ["Code", "Description"], text: ['Code', 'Start Date', 'Expiry Date'] },
  OrderStatusLog: { headers: () => ORDER_STATUS_LOG_HEADERS_, read: ['Admin'], text: ['OrderID', 'Timestamp'] },
  News: { headers: () => NEWS_HEADERS_, read: ['Admin'], text: ['News ID', 'Start Date', 'End Date'] },
  NewsCategories: { headers: () => NEWS_CAT_HEADERS_, read: ['Admin'], text: ['Category ID'] }
};

// { ชื่อตาราง: value(รายการ) } เฉพาะตารางที่ pick(รายการ) เป็นจริง
function tableMap_(pick, value) {
  const out = {};
  Object.keys(TABLES_).forEach(n => { if (pick(TABLES_[n])) out[n] = value(TABLES_[n]); });
  return out;
}

function tableHeaders_(def) { return typeof def.headers === 'function' ? def.headers() : def.headers; }

function isCachedTable_(name) { return Object.prototype.hasOwnProperty.call(TABLES_, name) && TABLES_[name].cache === true; }

function clearTableCache_(name) { if (isCachedTable_(name)) CacheService.getScriptCache().remove("TABLE_" + name); }

// ชีตที่ ensureSheet_ สร้างได้
function sheetSchemas_() { return tableMap_(d => d.create, tableHeaders_); }

// ชีตที่ร้านต้องใช้จริง — Auto Setup สร้างเฉพาะชุดนี้
var SETUP_CORE_SHEETS_ = Object.keys(tableMap_(d => d.create === 'core', d => d));
// GET_TABLE อ่านได้เฉพาะชีตในทะเบียน ตาม role ที่ระบุ (ตรวจฝั่ง server เสมอ)
var GET_TABLE_ROLES_ = tableMap_(d => d.read, d => d.read);
var BACKUP_ALLOWED_SHEETS_ = Object.keys(TABLES_);
// คอลัมน์ที่ต้องกู้คืนเป็นเซลล์ข้อความ (รวมจาก text ของทุกตาราง ใช้กับทุกชีตที่มีหัวคอลัมน์ชื่อนี้)
var BACKUP_TEXT_COLS_ = Object.keys(TABLES_).reduce((all, n) => all.concat((TABLES_[n].text || []).filter(c => all.indexOf(c) === -1)), []);
// ตารางที่ SAVE_RECORD / DELETE_RECORD แตะได้ + คอลัมน์รหัส (มาจากทะเบียนเสมอ ไม่เชื่อ idField ของ client)
var RECORD_TABLES_ = tableMap_(d => d.edit, d => d.id);
var BULK_DELETE_TABLES_ = tableMap_(d => d.bulkDelete, d => ({ idField: d.id }));
var BULK_STATUS_TABLES_ = tableMap_(d => d.bulkStatus, d => ({ idField: d.id }));
var IMPORT_RECORD_TABLES_ = tableMap_(d => d.importCsv, d => Object.assign({ idField: d.id, textCols: [d.id], free: d.free }, d.importCsv));
var IMPORT_MEMBER_ROLES_ = ROLES_ALL_;
var PRODUCT_IMPORT_SHARED_FIELDS_ = ['Marketing Model', 'Product Group', 'Capacity', 'Price', 'Original Price', 'Unit', 'Category', 'Channel', 'Image URL'].concat(PRODUCT_SPEC_COLS_);
// คอลัมน์ของสินค้าเดิมที่แก้ผ่านการนำเข้าได้ — ไม่มี Stock (อาจทับยอดที่เพิ่งถูกจอง ใช้หน้าแก้ราคา/สต๊อกด่วน) และเปลี่ยน Model ไม่ได้
var PRODUCT_IMPORT_UPDATE_COLS_ = PRODUCT_IMPORT_SHARED_FIELDS_.concat(['Color', 'Status', PRODUCT_LAUNCH_COL_], PRODUCT_SALE_COLS_);
var PRODUCT_GROUP_FREE_TEXT_FIELDS_ = ['Model', 'Marketing Model', 'Product Group', 'Capacity', 'Unit', 'Image URL'].concat(PRODUCT_SPEC_COLS_);

// สร้างชีตตามโครงสร้างใน sheetSchemas_() ถ้ายังไม่มี (หัวคอลัมน์ตัวหนา ตรึงแถวแรก คอลัมน์ SKU เป็นข้อความ) — ชื่อที่ไม่รู้จักคืน null
function ensureSheet_(ss, name) {
  const existing = ss.getSheetByName(name);
  if (existing) return existing;
  const schemas = sheetSchemas_();
  const headers = Object.prototype.hasOwnProperty.call(schemas, name) ? schemas[name] : null;
  if (!headers) return null;
  const sheet = ss.insertSheet(name);
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold").setBackground("#4F46E5").setFontColor("white");
  sheet.setFrozenRows(1);
  const skuCol = headers.indexOf('SKU');
  if (skuCol > -1) sheet.getRange(2, skuCol + 1, Math.max(1, sheet.getMaxRows() - 1), 1).setNumberFormat('@');
  return sheet;
}

// skipCache=true (ใช้กับ Admin) ข้ามการ "อ่าน" จาก cache เสมอ อ่านสดจากชีตตรงๆ ทุกครั้ง — กันแอดมินเห็นข้อมูลเก่าค้างได้นานสุด 6 ชม. (21600 วิ ด้านล่าง)
// หลังจากคนอื่นแก้ไขชีตตรงๆ ใน Google Sheets UI (ไม่ผ่านฟอร์มของแอป จึงไม่มีจุดไหนสั่ง cache.remove() ให้) ยังคง "เขียน" ทับ cache ตามปกติ
// ไม่ว่า skipCache หรือไม่ — ผลคือพลอยรีเฟรช cache ให้ role อื่นที่ยังใช้ cache อยู่ (Sales/Manager) เห็นข้อมูลใหม่ไปด้วยทันทีที่แอดมินเข้าเปิดหน้าไหนก็ตาม
function getTableDataAsJson_(sheet, skipCache) {
  if (!sheet) return [];
  const tableName = sheet.getName();
  const cache = CacheService.getScriptCache();
  const cacheable = isCachedTable_(tableName);

  if (!skipCache && cacheable) {
    const cachedData = cache.get("TABLE_" + tableName);
    if (cachedData) return JSON.parse(cachedData);
  }

  const data = sheet.getDataRange().getDisplayValues();
  if (data.length <= 1) return [];
  const headers = data[0].map(h => h.toString().trim()); 
  const result = data.slice(1).map((row, index) => {
    let obj = { _rowIndex: index + 2 }; 
    headers.forEach((h, i) => obj[h] = row[i]);
    return obj;
  });

  if (cacheable) {
    try {
      const jsonStr = JSON.stringify(result);
      if (jsonStr.length < 100000) cache.put("TABLE_" + tableName, jsonStr, 21600);
    } catch(e) {}
  }
  
  return result;
}
