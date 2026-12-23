// คอลัมน์สเปคสินค้าในชีต Products (9 คอลัมน์มาตรฐานสำหรับตารางเปรียบเทียบสเปคและหน้ารายละเอียดสินค้า)
var PRODUCT_SPEC_COLS_ = ["Display", "Processor", "RAM", "Rear Camera", "Front Camera", "Battery", "OS", "Connectivity", "Warranty"];
// วันเปิดตัว/วางขาย (ข้อความ yyyy-MM-dd เวลาไทย) — หน้าร้านใช้ติดป้าย NEW 30 วัน + ชั้น "สินค้าใหม่"; ว่าง = ไม่ใช่สินค้าใหม่
// สินค้าที่สร้างผ่านฟอร์มเพิ่มสินค้าและไม่กรอกวันที่ จะถูกตั้งเป็นวันนี้อัตโนมัติ; สินค้าเดิมในชีตคงว่างจนกว่าแอดมินจะกรอก
var PRODUCT_LAUNCH_COL_ = "Launch Date";

function doGet(e) {
  // ชื่อเว็บแอปตั้งค่าได้จากเมนู "ตั้งค่าระบบ" (Settings sheet, key SystemName) — เพื่อให้สำเนาโปรเจกต์ไปใช้ที่อื่น
  // เปลี่ยนชื่อได้จากหน้าเว็บล้วนๆ โดยไม่ต้องแก้โค้ด/deploy ใหม่
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const settingsAll = getKeyValueSettings_(ss);
  const appName = (settingsAll.SystemName || '').toString().trim() || 'Mobile Pre Booking System';
  const template = HtmlService.createTemplateFromFile('Index');
  template.appName = appName;
  // เลขใบจองจากลิงก์ ?track= / ?orderId= — กรองเหลือเฉพาะอักขระปลอดภัยก่อนฝังลงสคริปต์ (กัน script injection)
  const rawTrack = (e && e.parameter && (e.parameter.track || e.parameter.orderId)) || '';
  template.trackParam = /^[A-Za-z0-9_\-]{1,64}$/.test(String(rawTrack)) ? String(rawTrack) : '';
  // ลิงก์สินค้าที่แชร์ (?p=ชื่อรุ่น): ส่งให้หน้าเว็บเพื่อพาไปหน้าสั่งจองแล้วเปิดรุ่นนั้น (ตัดความยาว; ฝั่งหน้าเว็บ escape เองตอนแสดง)
  const rawP = (e && e.parameter && e.parameter.p) ? String(e.parameter.p) : '';
  // ค่านี้ถูกฝังใน <script> ด้วย JSON.stringify ซึ่งไม่ escape </script> — ตัด < > & ตัวควบคุม และ U+2028/2029 ออกก่อน กัน script injection
  template.deepModel = rawP.length <= 120 ? rawP.replace(/[<>&\u0000-\u001f\u2028\u2029]/g, '') : '';
  // URL /exec ของ deployment ปัจจุบัน — ใช้สร้างลิงก์แชร์สินค้า (?p=รุ่น); ใน iframe ของ GAS หน้าเว็บอ่าน URL ชั้นนอกเองไม่ได้
  try { template.appUrl = ScriptApp.getService().getUrl() || ''; } catch (e) { template.appUrl = ''; }
  const out = template.evaluate()
    .setTitle(appName)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT); // กัน clickjacking — เปลี่ยนกลับ ALLOWALL เฉพาะถ้าตั้งใจ embed ใน iframe
  // ไอคอนบนแท็บเบราว์เซอร์: GAS รับเฉพาะลิงก์รูปที่บอกชนิดไฟล์ได้ (ลิงก์ไม่ถูกชนิดจะ throw) — ผิดพลาดต้องไม่ทำให้เปิดเว็บไม่ได้
  const fav = faviconUrlFor_(settingsAll);
  if (fav) { try { out.setFaviconUrl(fav); } catch (favErr) { console.warn('favicon ใช้ไม่ได้: ' + favErr); } }
  return out;
}

// ลิงก์ favicon: ใช้ FaviconUrl ที่ตั้งไว้ก่อน ไม่มีจึงใช้โลโก้เว็บแอป — ลิงก์ Google Drive ถูกแปลงเป็นลิงก์ดาวน์โหลดตรงที่ระบุชนิด png
function faviconUrlFor_(settings) {
  const clean = v => (v === null || v === undefined ? '' : String(v)).replace(/^'+/, '').trim();
  const raw = clean(settings && settings.FaviconUrl) || clean(settings && settings.LogoUrl);
  if (!/^https:\/\/[^\s<>"']+$/i.test(raw)) return '';
  const m = raw.match(/drive\.google\.com\/(?:file\/d\/|thumbnail\?id=|uc\?(?:[^#]*&)?id=|open\?id=)([A-Za-z0-9_-]{10,100})/) || raw.match(/googleusercontent\.com\/d\/([A-Za-z0-9_-]{10,100})/);
  return m ? 'https://drive.google.com/uc?id=' + m[1] + '&export=download&format=png' : raw;
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// ===== ทะเบียนตารางกลาง (2026-12-23) =====
// กติกาของทุกชีตอยู่ที่นี่ที่เดียว รายชื่ออื่นทุกชุด (สิทธิ์อ่าน, แคช, ลบ/เปลี่ยนสถานะหลายรายการ, นำเข้า, สำรอง ...) คำนวณจากทะเบียนนี้
// เพิ่มตารางใหม่ = เพิ่มหนึ่งรายการที่นี่ (ลำดับ = ลำดับที่ Auto Setup สร้างแท็บ)
//   headers    หัวคอลัมน์ (ฟังก์ชัน = ค่าประกาศไว้ท้ายไฟล์ อ่านตอนโหลดจะได้ undefined)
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
    headers: ["SKU", "Product Name", "Model", "Marketing Model", "Product Group", "Capacity", "Color", "Image URL", "Price", "Stock", "Unit", "Category", "Status", "Channel", "Original Price"].concat(PRODUCT_SPEC_COLS_).concat([PRODUCT_LAUNCH_COL_]),
    create: 'core', read: ROLES_ALL_, id: 'SKU', edit: true, cache: true, bulkDelete: true, bulkStatus: true,
    free: ["Product Name", "Model", "Marketing Model", "Product Group", "Capacity", "Color", "Image URL", "Unit"].concat(PRODUCT_SPEC_COLS_),
    text: ['SKU', PRODUCT_LAUNCH_COL_]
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
    text: ['SKU', 'OrderID', 'Contact Number', 'ID Card_Passport', 'Booking Phone', 'Code Handraiser', 'Receipt No', 'Pre Order No', 'Pickup Date', 'Client Request ID', 'Branch Code']
  },
  InventoryLog: { headers: ["Log ID", "Timestamp", "SKU", "Action", "Qty", "Branch Code", "User"], create: 'core', read: ROLES_ALL_, text: ['SKU', 'Branch Code'] },
  AuditLog: { headers: ["Log ID", "Timestamp", "User", "Action", "Details"], create: 'core', read: ['Admin'] },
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
  Invoices: { headers: () => INVOICES_HEADERS_, create: 'extra', read: ROLES_ALL_, text: ['Invoice ID', 'Invoice No', 'Customer Phone', 'Customer TaxID'] },
  AutoPromotions: {
    headers: ["Rule ID", "Buy Category", "Get Discount Category", "Discount Percent", "Message Suggest", "Message Apply", "Status", "Channel"],
    read: ROLES_ALL_, id: 'Rule ID', edit: true, cache: true, bulkDelete: true, bulkStatus: true, free: ["Message Suggest", "Message Apply"], text: ['Rule ID']
  },
  Coupons: { headers: () => COUPON_HEADERS_, read: ['Admin'], id: 'Code', edit: true, free: ["Code", "Description"], text: ['Code', 'Start Date', 'Expiry Date'] },
  OrderStatusLog: { headers: () => ORDER_STATUS_LOG_HEADERS_, read: ['Admin'], text: ['OrderID'] },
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
// แถวข้อมูลตั้งต้นที่มี SKU: แปลงเป็นข้อความก่อนเขียน (คอลัมน์ถูกตั้งรูปแบบ @ แล้วใน ensureSheet_)
function skuAsTextRows_(sheet, rows) {
  const skuCol = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].indexOf('SKU');
  if (skuCol > -1) rows.forEach(r => { if (r[skuCol] !== undefined) r[skuCol] = String(r[skuCol]); });
}

function setupDatabase(userToken, opts) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  const setupCompleted = props.getProperty('MPOS_SETUP_COMPLETED') === 'true';
  // ถ้าระบบถูกตั้งค่าแล้ว (มีสมาชิกในชีต Members) ต้องเป็น Admin ที่ login แล้วเท่านั้น
  // อนุญาตเรียกแบบไม่มี token เฉพาะการติดตั้งครั้งแรกที่ยังไม่มีข้อมูลผู้ใช้ให้ปกป้อง
  const membersSheetCheck = ss.getSheetByName("Members");
  if (setupCompleted && (!membersSheetCheck || membersSheetCheck.getLastRow() <= 1)) {
    throw new Error("Setup ถูกปิดใช้งานแล้ว กรุณาเปิดใช้งานใหม่จาก Script Properties โดยผู้ดูแลระบบ");
  }
  if (membersSheetCheck && membersSheetCheck.getLastRow() > 1) {
    const tokenPayload = (userToken && userToken.Token) ? verifyToken_(userToken.Token) : null;
    if (!tokenPayload) throw new Error("Unauthorized: กรุณาเข้าสู่ระบบก่อนใช้งาน Auto Setup");
    const membersList = getTableDataAsJson_(membersSheetCheck);
    const caller = membersList.find(u => u.Username === tokenPayload.Username);
    if (caller && !tokenMatchesUser_(tokenPayload, caller)) throw new Error("Unauthorized: กรุณาเข้าสู่ระบบใหม่ก่อนใช้งาน Auto Setup");
    if (!caller || caller.Role !== 'Admin') throw new Error("Permission Denied: เฉพาะ Admin เท่านั้น");
  }
  const initialAdminPassword = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  // ช่วงเปิดจองเริ่มต้น = วันนี้ ถึงอีก 30 วัน (เวลาไทย) — เดิมเป็นวันที่ตายตัวที่ผ่านไปแล้ว ติดตั้งเสร็จหน้าร้านปิดจองทันที
  const tz = 'Asia/Bangkok', now = new Date();
  const baseRows = {
    "Settings": [
      ["SystemName", "Mobile Pre Booking System", "ชื่อระบบ"],
      ["Currency", "THB", "สกุลเงิน"],
      ["ReserveStart", Utilities.formatDate(now, tz, "yyyy-MM-dd") + "T00:00:00", "วันเริ่มจองสินค้า"],
      ["ReserveEnd", Utilities.formatDate(new Date(now.getTime() + 30 * 86400000), tz, "yyyy-MM-dd") + "T23:59:59", "วันสิ้นสุดจองสินค้า"]
    ],
    "Members": [
      ["admin", hashPassword_(initialAdminPassword), "Admin", "ผู้ดูแลระบบ", "ALL", "*"]
    ]
  };
  // ข้อมูลตัวอย่าง: ใส่เฉพาะเมื่อขอ (opts.demo) และเฉพาะชีตที่เพิ่งสร้างใหม่ — ค่าเริ่มต้นคือเริ่มจากชีตว่าง ไม่ต้องตามลบของปลอมทีหลัง
  const demoData = {
    "Products": [
      ["SKU-S24U", "Samsung Galaxy S24 Ultra", "S24 Ultra", "Samsung Galaxy S24 Ultra", "S24-Series", "512GB", "Titanium Black", "https://images.samsung.com/is/image/samsung/p6pim/th/2401/gallery/th-galaxy-s24-s928-sm-s928bzththl-thumb-539325419", 46900, 50, "เครื่อง", "โมบาย", "เปิด", "ALL", "", "6.8\" Dynamic AMOLED 2X 120Hz (QHD+)", "Snapdragon 8 Gen 3 for Galaxy", "12GB LPDDR5X", "200MP + 50MP (5x) + 10MP (3x) + 12MP", "12MP Dual Pixel AF", "5,000 mAh (ชาร์จไว 45W)", "Android 14 (One UI 6.1 + Galaxy AI)", "5G / Wi-Fi 7 / Bluetooth 5.3 / S-Pen", "ศูนย์ไทย 1 ปี"],
      ["SKU-IP15P", "iPhone 15 Pro Max", "15 Pro Max", "iPhone 15 Pro Max", "IP15-Series", "256GB", "Natural", "https://store.storeimages.cdn-apple.com/8756/as-images.apple.com/is/iphone-15-pro-max-natural-titanium-select", 48900, 20, "เครื่อง", "โมบาย", "เปิด", "ALL", "", "6.7\" Super Retina XDR ProMotion 120Hz", "Apple A17 Pro (3nm)", "8GB", "48MP Main + 12MP Ultra Wide + 12MP 5x Telephoto", "12MP TrueDepth Camera", "4,422 mAh (USB-C PD 27W / MagSafe 15W)", "iOS 17", "5G / Wi-Fi 6E / Bluetooth 5.3 / USB-C 3.0", "ศูนย์ไทย 1 ปี (Apple ประเทศไทย)"],
      ["GF-SAM-ADPT", "Samsung Adapter 25W (Black)", "Adapter", "Adapter", "-", "-", "Black", "https://images.samsung.com/is/image/samsung/p6pim/th/ep-ta800nbegww/gallery/th-25w-pd-adapter-ta800-ep-ta800nbegww-thumb-536852431", 490, 100, "ชิ้น", "ของแถมแบรนด์", "เปิด", "ALL", "", "", "", "", "", "", "", "", "", ""],
      ["GF-SAM-CASE", "Samsung Clear Case S24U", "Case", "Case", "-", "-", "Clear", "https://images.samsung.com/is/image/samsung/p6pim/th/ef-qs928ctegww/gallery/th-clear-case-for-galaxy-s24-ultra-ef-qs928-ef-qs928ctegww-thumb-539326442", 590, 100, "ชิ้น", "ของแถมแบรนด์", "เปิด", "ALL", "", "", "", "", "", "", "", "", "", ""],
      ["GF-TG-PB10K", "TG Powerbank 10000mAh", "PB", "PB", "-", "10000", "White", "", 990, 200, "ชิ้น", "ของแถมช่องทาง", "เปิด", "ALL", "", "", "", "", "", "", "", "", "", ""],
      ["GF-TG-BAG", "TG Premium Bag (Canvas)", "Bag", "Bag", "-", "-", "Black", "", 390, 200, "ชิ้น", "ของแถมช่องทาง", "เปิด", "ALL", "", "", "", "", "", "", "", "", "", ""]
    ],
    "GiftMappings": [
      ["GM-001", "S24-Series", "Retail", "adapter, case", "bag", "", "", "เปิด"],
      ["GM-002", "S24-Series", "Online", "adapter", "powerbank, bag", "", "", "เปิด"],
      ["GM-003", "IP15-Series", "ALL", "*", "powerbank", "", "", "เปิด"]
    ],
    "Branches": [
      ["Retail", "B01", "สาขาเซ็นทรัลเวิลด์", "สมชาย ใจดี", "Central World", "BKK", "Bangkok", "Standard"],
      ["Retail", "B02", "สาขาเมกาบางนา", "สมหมาย รักการขาย", "Mega Bangna", "BKK", "Samut Prakan", "Premium"],
      ["Online", "O01", "Shopee Official", "สมศรี ออนไลน์", "Shopee", "Online", "Bangkok", "E-Com"]
    ],
    "Promotions": [
      ["P-001", "ส่วนลดลูกค้าเก่า 500 บาท", "Fixed", 500, "เปิด"],
      ["P-002", "ส่วนลดพนักงาน 1,000 บาท", "Fixed", 1000, "เปิด"],
      ["P-003", "แคมเปญหมดเขต (ซ่อนไว้)", "Fixed", 200, "ปิด"]
    ],
    "Interests": [
      ["เน้นกล้องถ่ายรูปสวย", "เปิด"],
      ["เน้นเล่นเกม / ดูหนัง", "เปิด"],
      ["แบตเตอรี่อึดใช้งานทั้งวัน", "เปิด"],
      ["ดีไซน์สวยงาม / น้ำหนักเบา", "เปิด"]
    ]
  };

  const wantDemo = !!(opts && opts.demo === true);
  const names = SETUP_CORE_SHEETS_.concat(wantDemo ? Object.keys(demoData).filter(n => SETUP_CORE_SHEETS_.indexOf(n) === -1) : []);
  names.forEach(sheetName => {
    if (ss.getSheetByName(sheetName)) return;
    const sheet = ensureSheet_(ss, sheetName);
    const rows = (baseRows[sheetName] || []).concat(wantDemo && demoData[sheetName] ? demoData[sheetName] : []);
    if (rows.length) {
      skuAsTextRows_(sheet, rows);
      sheet.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
    }
  });
  props.setProperty('MPOS_SETUP_COMPLETED', 'true');
  return { status: 'success', message: 'Database Ready', initialAdmin: { username: 'admin', password: initialAdminPassword } };
}

// ===== รหัสผ่าน (2026-11-17) =====
// รูปแบบที่เก็บในชีต Members: v2$<จำนวนรอบ>$<salt สุ่มต่อผู้ใช้ 32 hex>$<PBKDF2-HMAC-SHA256 64 hex>
// รูปแบบเก่ายังตรวจได้ (SHA-256 + salt คงที่, SHA-256 ไม่มี salt, plain text) และถูกแปลงเป็น v2 อัตโนมัติตอน login สำเร็จ (doLogin_)
// จำนวนรอบเก็บอยู่ในค่าที่บันทึก จึงปรับ PW_V2_ROUNDS_ ได้โดยรหัสเดิมยังใช้ได้ — GAS ไม่มี PBKDF2 ในตัว ต้องวน HMAC เอง
// ทุกรอบคือการเรียก Utilities 1 ครั้ง (ช้ากว่าโค้ดปกติมาก) จึงตั้งรอบไว้ไม่สูง; เปลี่ยนค่านี้แล้วต้องจับเวลา login บนเว็บจริง
var PW_V2_ROUNDS_ = 2000;
var PW_V2_MAX_ROUNDS_ = 200000;
var PW_MIN_LENGTH_ = 8;
var PW_V2_RE_ = /^v2\$([0-9]{1,6})\$([a-f0-9]{32})\$([a-f0-9]{64})$/;

function bytesToHex_(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) { const v = bytes[i] < 0 ? bytes[i] + 256 : bytes[i]; hex += (v < 16 ? '0' : '') + v.toString(16); }
  return hex;
}
function sha256Hex_(text) { return bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text)); }
// รูปแบบเก่า — ใช้ตรวจรหัสที่ยังไม่ถูกแปลงเท่านั้น ห้ามใช้สร้างรหัสใหม่
function legacyHashPassword_(password) { return sha256Hex_(password + "Mpos2026!@#"); }

// PBKDF2-HMAC-SHA256 บล็อกเดียว (32 ไบต์) — ผลตรงกับ crypto.pbkdf2Sync(password, salt, rounds, 32, 'sha256') (มีเทสต์เทียบ)
function pbkdf2Hex_(password, salt, rounds) {
  const key = Array.prototype.slice.call(Utilities.newBlob(String(password)).getBytes());
  const first = Array.prototype.slice.call(Utilities.newBlob(String(salt)).getBytes()).concat([0, 0, 0, 1]);
  let u = Utilities.computeHmacSha256Signature(first, key);
  const out = Array.prototype.slice.call(u);
  for (let i = 1; i < rounds; i++) {
    u = Utilities.computeHmacSha256Signature(u, key);
    for (let j = 0; j < out.length; j++) out[j] ^= u[j];
  }
  return bytesToHex_(out);
}

function hashPassword_(password) {
  const salt = Utilities.getUuid().replace(/-/g, '').toLowerCase();
  return 'v2$' + PW_V2_ROUNDS_ + '$' + salt + '$' + pbkdf2Hex_(password, salt, PW_V2_ROUNDS_);
}

// ตรวจรหัสผ่านกับค่าที่เก็บไว้ทุกรูปแบบ — คืน { ok, legacy } (legacy = ผ่านด้วยรูปแบบเก่า ควรแปลงเป็น v2)
// ค่าที่เก็บซึ่งหน้าตาเป็น hash จะไม่ถูกเทียบแบบ plain text เด็ดขาด (ไม่งั้นคนที่ได้ hash ไปจะใช้ hash นั้นเป็นรหัสผ่านได้เลย)
function checkPassword_(password, stored) {
  const pw = (password === null || password === undefined) ? '' : String(password);
  const st = (stored === null || stored === undefined) ? '' : String(stored);
  if (!pw || !st) return { ok: false, legacy: false };
  const m = PW_V2_RE_.exec(st);
  if (m) {
    const rounds = parseInt(m[1], 10);
    if (rounds < 1 || rounds > PW_V2_MAX_ROUNDS_) return { ok: false, legacy: false };
    return { ok: timingSafeEqual_(pbkdf2Hex_(pw, m[2], rounds), m[3]), legacy: false };
  }
  if (/^[a-f0-9]{64}$/i.test(st)) {
    const low = st.toLowerCase();
    const a = timingSafeEqual_(legacyHashPassword_(pw), low), b = timingSafeEqual_(sha256Hex_(pw), low);
    return { ok: a || b, legacy: true };
  }
  return { ok: timingSafeEqual_(pw, st), legacy: true };
}

// ลายนิ้วมือของรหัสผ่านปัจจุบัน (HMAC ด้วยคีย์ลับ — ไม่เปิดเผยอะไรเกี่ยวกับ hash) ฝังใน token เป็น pv
// เปลี่ยน/รีเซ็ตรหัสผ่านเมื่อไร ค่านี้เปลี่ยน token เดิมทุกใบของผู้ใช้นั้นใช้ไม่ได้ทันที (tokenMatchesUser_)
function passwordStamp_(stored) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('pw:' + String(stored === null || stored === undefined ? '' : stored), getSecretKey_())).slice(0, 16);
}
function tokenMatchesUser_(tokenPayload, member) {
  if (!tokenPayload || !member || !tokenPayload.pv) return false;
  return timingSafeEqual_(tokenPayload.pv, passwordStamp_(member.Password));
}

// คีย์ลับสำหรับเซ็น token — สร้างอัตโนมัติครั้งแรกและเก็บใน Script Properties (MPOS_SECRET_KEY)
// ห้ามใช้ค่าคงที่ในซอร์สโค้ดเป็น fallback มิฉะนั้นผู้อื่นสามารถปลอม token ได้
function getSecretKey_() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('MPOS_SECRET_KEY');
  if (!key) {
    key = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('MPOS_SECRET_KEY', key);
  }
  return key;
}

// storedPassword = ค่าในคอลัมน์ Password ของผู้ใช้ ณ ตอนออก token (ใช้ทำ pv — ดู passwordStamp_)
function generateToken_(username, storedPassword) {
  // อายุ token 30 วัน (เดิม 24 ชม. — เจ้าของระบบขอให้อยู่ในระบบนานขึ้น ไม่ต้อง login ทุกวัน, 2026-07-10)
  const payloadStr = JSON.stringify({ Username: username, exp: Date.now() + 1000 * 60 * 60 * 24 * 30, pv: passwordStamp_(storedPassword) });
  const payloadB64 = Utilities.base64EncodeWebSafe(Utilities.newBlob(payloadStr).getBytes());
  const signature = Utilities.computeHmacSha256Signature(payloadB64, getSecretKey_());
  const signatureB64 = Utilities.base64EncodeWebSafe(signature);
  return payloadB64 + "." + signatureB64;
}

// เทียบ string แบบ constant-time — กัน timing attack เดา signature ทีละตัวอักษร
function timingSafeEqual_(a, b) {
  const aStr = String(a);
  const bStr = String(b);
  if (aStr.length !== bStr.length) return false;
  let diff = 0;
  for (let i = 0; i < aStr.length; i++) {
    diff |= aStr.charCodeAt(i) ^ bStr.charCodeAt(i);
  }
  return diff === 0;
}

function verifyToken_(token) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const expectedSig = Utilities.computeHmacSha256Signature(parts[0], getSecretKey_());
  const expectedSigB64 = Utilities.base64EncodeWebSafe(expectedSig);
  if (!timingSafeEqual_(expectedSigB64, parts[1])) return null;
  
  const payloadStr = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString();
  const payload = JSON.parse(payloadStr);
  if (Date.now() > payload.exp) return null;
  return payload;
}

function deobfuscate_(encoded) {
  if (!encoded) return "";
  // Check if it's already plain text (e.g. contains only digits/dashes and length <= 15)
  if (/^[\d\-+()\s]+$/.test(encoded)) return encoded;
  try {
    return Utilities.newBlob(Utilities.base64DecodeWebSafe(encoded)).getDataAsString();
  } catch(e) {
    return encoded;
  }
}

// running number ภายใน execution เดียว — สุ่ม 4 หลักอย่างเดียวเคยเสี่ยง ID ชนกันใน batch (เช่น invRows หลายแถวในออเดอร์เดียว)
let __genIdSeq = 0;
function generateId_(prefix) {
  __genIdSeq++;
  return prefix + '-' + Utilities.formatDate(new Date(), "GMT+7", "yyMMdd") + '-' + Date.now() + '-' + __genIdSeq + '-' + Math.floor(100 + Math.random() * 900);
}

// กัน formula/CSV injection: ค่าที่ user พิมพ์เอง (ชื่อลูกค้า/หมายเหตุ/ชื่อพนักงานจอง ฯลฯ) เขียนลง Sheets ตรงๆ
// ถ้าขึ้นต้นด้วย = + - @ ตัว Sheets จะตีความเป็นสูตรทันทีตอน setValues (ไม่เกี่ยวกับ number format ของคอลัมน์)
// นำหน้าด้วย ' (single quote) บังคับให้เก็บเป็นข้อความเสมอ ตามคำแนะนำมาตรฐานของ Google/OWASP สำหรับ formula injection
function sanitizeSheetText_(value) {
  const s = (value === null || value === undefined) ? '' : value.toString();
  if (/^[=+\-@]/.test(s)) return "'" + s;
  return s;
}

function logAudit_(user, action, details) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("AuditLog");
  // user/action/details อาจมีข้อความจากผู้ใช้ (username ที่พิมพ์ตอน login, ชื่อ/ID ที่บันทึก) — กันขึ้นต้นด้วย = + - @ กลายเป็นสูตร
  if(sheet) sheet.appendRow([generateId_('LOG'), new Date().toLocaleString("en-US", {timeZone: "Asia/Bangkok"}), sanitizeSheetText_(user), sanitizeSheetText_(action), sanitizeSheetText_(details)]);
}

// คืนค่า config สาธารณะที่หน้า login ต้องใช้ (เรียกได้โดยไม่ต้อง login) — ต้องไม่มีข้อมูลอ่อนไหวปนมาเด็ดขาด
// รูปทรงคืนค่าเป็น object {loginBg, logoUrl} (2026-09-19 เพิ่ม logoUrl — เดิมคืนค่าเป็น string เปล่าๆ ของ loginBg อย่างเดียว)
function getPublicConfig() {
  let loginBg = null;
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName("UI_Banners");
    if(sheet) {
       const data = sheet.getDataRange().getValues();
       for(let i=1; i<data.length; i++) {
         if (data[i][1] === 'loginbg' && statusOn_(data[i][3])) {
           loginBg = data[i][2] ? data[i][2].toString() : null;
           break;
         }
       }
    }
    if (loginBg === null) {
      // Fallback to old Settings sheet just in case it hasn't been migrated
      const oldSheet = ss.getSheetByName("Settings");
      if(oldSheet) {
         const rows = oldSheet.getDataRange().getValues();
         for (let i = 1; i < rows.length; i++) {
           const key = (rows[i][0] || '').toString().trim().toLowerCase();
           if (['loginbg', 'login bg', 'loginbackground', 'login background'].includes(key)) {
             loginBg = rows[i][1] ? rows[i][1].toString() : null;
             break;
           }
         }
         if (loginBg === null) {
           const val = oldSheet.getRange("D2").getValue();
           loginBg = val ? val.toString() : null;
         }
      }
    }
    const logoUrl = (getKeyValueSettings_(ss).LogoUrl || '').toString().trim() || null;
    return { loginBg: loginBg, logoUrl: logoUrl };
  } catch(e) { return { loginBg: loginBg, logoUrl: null }; }
}

function looksLikePasswordHash_(value) {
  const v = (value || '').toString().trim();
  return /^[a-f0-9]{64}$/i.test(v) || PW_V2_RE_.test(v);
}

// action ที่ "อ่านอย่างเดียว" — ไม่ต้องล้างแคช Dashboard; action อื่นทั้งหมด (บันทึก/ลบ/จอง/แก้/อัปโหลด/เคลียร์แคช) ล้างแคชก่อนและหลังทำงาน
// (ล้างหลังด้วย กันผู้อ่านที่ยิงเข้ามาระหว่างเขียนแล้วเขียนค่าเก่ากลับลงแคช) — เพิ่ม action อ่านใหม่ต้องมาเพิ่มที่นี่ ไม่งั้นแค่ล้างแคชเกินจำเป็น (ปลอดภัย)
var DASH_READ_ACTIONS_ = ['LOGIN', 'GET_ADVANCED_DASHBOARD', 'GET_TABLE', 'GET_ALL_DATA', 'GET_SETTINGS_LIST', 'NEWS_LIST', 'GET_CUSTOMER_BY_PHONE', 'GET_INVOICES', 'TRACK_ORDER', 'PUBLIC_TRACK_ORDER', 'VALIDATE_COUPON', 'EXPORT_BACKUP'];

// GET_TABLE อ่านได้เฉพาะชีตในทะเบียน ตาม role ที่ระบุ (ตรวจฝั่ง server เสมอ)
var GET_TABLE_ROLES_ = tableMap_(d => d.read, d => d.read);

function apiHandler(action, payload, userToken) {
  const isWrite = DASH_READ_ACTIONS_.indexOf(action) === -1;
  if (isWrite) invalidateDashboardCache_();
  try {
    return apiHandlerInner_(action, payload, userToken);
  } finally {
    if (isWrite) invalidateDashboardCache_();
  }
}

function apiHandlerInner_(action, payload, userToken) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let secureUser = null;
    if (action !== 'LOGIN' && action !== 'PUBLIC_TRACK_ORDER') {
      if (!userToken || !userToken.Token) throw new Error("Unauthorized Access: No Token");
      const payloadObj = verifyToken_(userToken.Token);
      if (!payloadObj) throw new Error("Invalid or Expired Token. Please login again.");
      
      const members = getTableDataAsJson_(ss.getSheetByName("Members"));
      secureUser = members.find(u => u.Username === payloadObj.Username);
      if (!secureUser) throw new Error("Invalid User Session");
      // token ผูกกับรหัสผ่านที่ใช้ตอน login — เปลี่ยน/รีเซ็ตรหัสผ่านแล้ว token เดิมใช้ไม่ได้ (token ที่ออกก่อน 2026-11-17 ไม่มี pv = ต้อง login ใหม่)
      if (!tokenMatchesUser_(payloadObj, secureUser)) throw new Error("Invalid or Expired Token. Please login again.");

      if (secureUser['Branch Code'] !== 'ALL') {
        const branches = getTableDataAsJson_(ss.getSheetByName("Branches"));
        const bInfo = branches.find(b => b['Branch Code'] === secureUser['Branch Code']);
        secureUser.Channel = bInfo ? bInfo.Channel : 'Unknown';
        secureUser['Branch Name'] = bInfo ? bInfo['Branch Name'] : 'Unknown Branch';
      } else {
        secureUser.Channel = 'ALL';
        secureUser['Branch Name'] = 'ALL Branches';
      }
    }

    switch(action) {
      case 'LOGIN': return doLogin_(payload.username, payload.password, ss);
      case 'GET_ADVANCED_DASHBOARD': return getAdvancedDashboard_(secureUser, ss, payload);
      case 'GET_TABLE':
        // รายชื่ออนุญาตต่อ role (GET_TABLE_ROLES_) — ชีตที่ไม่อยู่ในรายชื่อ (เช่น ชีตสำรองที่สร้างด้วยมือ) อ่านทางนี้ไม่ได้เลย แม้เป็น Admin
        {
          const allowedRoles = Object.prototype.hasOwnProperty.call(GET_TABLE_ROLES_, payload.tableName) ? GET_TABLE_ROLES_[payload.tableName] : null;
          if (!allowedRoles) throw new Error("Permission Denied: table not available");
          if (allowedRoles.indexOf(secureUser.Role) === -1) throw new Error("Permission Denied: " + allowedRoles.join('/') + " only");
        }
        // Coupons: โค้ดส่วนลดเป็นความลับ — อ่านได้เฉพาะ Admin (ฝั่ง POS ตรวจโค้ดผ่าน VALIDATE_COUPON เท่านั้น)
        // AutoPromotions: Admin เปิดหน้านี้ครั้งแรกหลังอัปเดต → แปลง Active/Inactive เดิมเป็น เปิด/ปิด (idempotent)
        if (payload.tableName === 'AutoPromotions' && secureUser.Role === 'Admin' && migrateStatusColumn_(ss.getSheetByName('AutoPromotions'), 'Status') > 0) clearTableCache_('AutoPromotions');
        // GiftMappings: Admin เปิดหน้านี้ครั้งแรกหลังอัปเดต → จัดคอลัมน์ชุดที่ 2/3 ให้อยู่ถัดจาก Channel Gifts (idempotent)
        if (payload.tableName === 'GiftMappings' && secureUser.Role === 'Admin') {
          const gLock = LockService.getScriptLock();
          gLock.waitLock(10000);
          try { ensureGiftSetColumns_(ss); } finally { gLock.releaseLock(); }
        }
        if (payload.tableName === 'Coupons') {
          if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");
          ensureCouponsSheet_(ss);
        }
        if (payload.tableName === 'Products') {
          ensureProductSpecColumns_(ss);
        }
        let tableData = getTableDataAsJson_(ss.getSheetByName(payload.tableName), secureUser.Role === 'Admin');
        if ((payload.tableName === 'Orders' || payload.tableName === 'InventoryLog') && secureUser.Role === 'Sales') {
          tableData = tableData.filter(row => row['Branch Code'] === secureUser['Branch Code']);
        }
        // Invoices: role อื่นนอกจาก Admin/Manager เห็นเฉพาะเอกสารที่ตนเองสร้าง (กันอ้อม GET_INVOICES มาเรียกตรง)
        if (payload.tableName === 'Invoices' && !['Admin', 'Manager'].includes(secureUser.Role)) {
          tableData = tableData.filter(row => row['Requested By'] === secureUser.Username);
        }
        if (payload.tableName === 'Members') {
          tableData = tableData.map(m => { const clean = Object.assign({}, m); delete clean.Password; return clean; });
        }
        if (payload.tableName === 'Orders') {
          tableData = tableData.map(o => {
            if (o['Contact Number']) o['Contact Number'] = deobfuscate_(o['Contact Number']);
            if (o['ID Card_Passport']) o['ID Card_Passport'] = deobfuscate_(o['ID Card_Passport']);
            return o;
          });
        }
        return { status: 'success', data: tableData };
      case 'GET_ALL_DATA': return getAllInitialData_(ss, secureUser.Role === 'Admin', secureUser);
      case 'SAVE_RECORD': return saveRecord_(payload.tableName, payload.data, payload.idField, secureUser, ss, payload.confirmed === true);
      case 'DELETE_RECORDS': return deleteRecords_(payload, secureUser, ss);
      case 'BULK_SET_STATUS': return bulkSetStatus_(payload, secureUser, ss);
      case 'DELETE_RECORD': return deleteRecord_(payload.tableName, payload.idValue, secureUser, ss, payload.confirmed === true);
      case 'SAVE_PRODUCT_GROUP': return saveProductGroup_(payload, secureUser, ss);
      case 'UPDATE_PRODUCT_GROUP': return updateProductGroup_(payload, secureUser, ss);
      case 'CHECKOUT': return processCheckout_(payload, secureUser, ss);
      case 'UPDATE_FULL_ORDER': return updateFullOrder_(payload.data, secureUser, ss);
      case 'GET_SETTINGS_LIST':
        if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");
        return getSettingsList_(ss);
      case 'SAVE_SETTINGS_ITEM': return saveSettingsItem_(payload, secureUser, ss);
      case 'DELETE_SETTINGS_ITEM': return deleteSettingsItem_(payload, secureUser, ss);
      case 'NEWS_LIST': return newsList_(secureUser, ss);
      case 'NEWS_SAVE': return saveNews_(payload, secureUser, ss);
      case 'NEWS_DELETE': return deleteNews_(payload, secureUser, ss);
      case 'NEWS_SET_SEQ': return setNewsSeq_(payload, secureUser, ss);
      case 'NEWS_CAT_SAVE': return saveNewsCategory_(payload, secureUser, ss);
      case 'NEWS_CAT_DELETE': return deleteNewsCategories_(payload, secureUser, ss);
      case 'UPLOAD_IMAGE': return uploadImage_(payload, secureUser, ss);
      case 'CHANGE_PASSWORD': return changePassword_(payload, secureUser, ss);
      case 'GET_CUSTOMER_BY_PHONE': return getCustomerByPhone_(payload, secureUser, ss); // ทุก role ที่ login แล้ว — คืนเฉพาะฟิลด์เติมฟอร์ม
      case 'GET_INVOICES': return getInvoices_(secureUser, ss);       // Admin/Manager เห็นทั้งหมด, role อื่นเห็นเฉพาะที่ตนสร้าง
      case 'SAVE_INVOICE': return saveInvoice_(payload, secureUser, ss);
      case 'APPROVE_INVOICE': return approveInvoice_(payload, secureUser, ss);
      case 'DELETE_INVOICE': return deleteInvoice_(payload, secureUser, ss);
      case 'TRACK_ORDER': return trackOrderLookup_(payload, secureUser, ss);
      case 'SET_ORDER_STATUS': return setOrderStatus_(payload, secureUser, ss);
      case 'PUBLIC_TRACK_ORDER': return publicTrackOrderLookup_(payload, ss);
      case 'BULK_UPDATE_PRODUCTS': return bulkUpdateProducts_(payload, secureUser, ss);
      case 'IMPORT_PRODUCTS': return importProducts_(payload, secureUser, ss);
      case 'IMPORT_RECORDS': return importRecords_(payload, secureUser, ss);
      case 'VALIDATE_COUPON': return validateCouponApi_(payload, ss);
      case 'CLEAR_CACHE':
        if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");
        return clearAllCaches_(secureUser);
      case 'EXPORT_BACKUP':
        return exportBackup_(secureUser, ss);
      case 'IMPORT_BACKUP':
        return importBackup_(payload, secureUser, ss);
      case 'TIDY_SHEETS': return tidySheets_(payload, secureUser, ss);
      case 'CLEANUP_IMAGES':
        return cleanupImages_(secureUser, ss);
      case 'SEND_WEBHOOK_SUMMARY':
        return sendWebhookSummary_(payload, secureUser, ss);
      default: throw new Error("Invalid API Action");
    }
  } catch (error) {
    return { status: 'error', message: error.toString() };
  }
}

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

var BACKUP_ALLOWED_SHEETS_ = Object.keys(TABLES_);
// คอลัมน์ที่ต้องกู้คืนเป็นเซลล์ข้อความ (รวมจาก text ของทุกตาราง ใช้กับทุกชีตที่มีหัวคอลัมน์ชื่อนี้)
var BACKUP_TEXT_COLS_ = Object.keys(TABLES_).reduce((all, n) => all.concat((TABLES_[n].text || []).filter(c => all.indexOf(c) === -1)), []);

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

function cleanupImages_(secureUser, ss) {
  if (!secureUser || secureUser.Role !== 'Admin') return { status: 'error', message: 'Permission Denied: Admin only' };
  const refSet = {};
  const re = /\/api\/images\/([A-Za-z0-9_-]+)/g;
  ['Products', 'UI_Banners', 'News', 'Settings'].forEach(name => {
    const sh = ss.getSheetByName(name);
    if (!sh || sh.getLastRow() < 1 || sh.getLastColumn() < 1) return;
    const vals = sh.getDataRange().getDisplayValues();
    for (let r = 0; r < vals.length; r++) {
      for (let c = 0; c < vals[r].length; c++) {
        const s = String(vals[r][c] || '');
        if (s.indexOf('/api/images/') === -1) continue;
        let m;
        re.lastIndex = 0;
        while ((m = re.exec(s)) !== null) refSet[m[1]] = true;
      }
    }
  });
  const referencedIds = Object.keys(refSet);
  logAudit_(secureUser.Username, "CLEANUP_IMAGES", "Scanned image references (" + referencedIds.length + " in use)");
  return { status: 'success', referencedIds: referencedIds, deleted: 0 };
}

function doLogin_(username, password, ss) {
  const sheet = ss.getSheetByName("Members");
  if(!sheet) return { status: 'error', message: 'กรุณากด Auto Setup ก่อน' };

  // Rate limit กัน brute-force: นับครั้งที่พลาดต่อ username เกิน 5 ครั้งใน 5 นาที → ปฏิเสธชั่วคราว
  const rlCache = CacheService.getScriptCache();
  const rlKey = 'LOGIN_FAIL_' + username;
  const failCount = parseInt(rlCache.get(rlKey) || '0', 10);
  if (failCount >= 5) {
    return { status: 'error', message: 'พยายามเข้าสู่ระบบผิดพลาดเกินกำหนด กรุณารอ 5 นาทีแล้วลองใหม่' };
  }
  // ตัวนับรวมทั้งระบบ (owner 2026-12-19): การเดารหัสไล่หลาย username ไม่ติดตัวนับรายคน —
  // ผิดรวม LOGIN_GLOBAL_MAX_ ครั้งภายใน LOGIN_GLOBAL_TTL_ วินาที (นับจากครั้งที่ผิดล่าสุด) = พักการล็อกอินใหม่ทุกบัญชี
  // คนที่ล็อกอินค้างอยู่ใช้งานต่อได้ (token ไม่ถูกตรวจที่นี่) และ Admin ที่ล็อกอินอยู่ปลดได้ด้วยปุ่มล้างแคช (clearAllCaches_)
  const globalFails = parseInt(rlCache.get(LOGIN_GLOBAL_KEY_) || '0', 10);
  if (globalFails >= LOGIN_GLOBAL_MAX_) {
    return { status: 'error', message: 'ระบบพักการเข้าสู่ระบบชั่วคราว เนื่องจากมีการใส่รหัสผ่านผิดจำนวนมาก กรุณาลองใหม่ในอีก 10 นาที หรือติดต่อผู้ดูแลระบบ' };
  }

  const data = getTableDataAsJson_(sheet);
  let user = null, legacyFormat = false;
  const candidates = data.filter(u => u.Username === username);
  for (let i = 0; i < candidates.length && !user; i++) {
    const c = checkPassword_(password, candidates[i].Password);
    if (c.ok) { user = candidates[i]; legacyFormat = c.legacy; }
  }
  // ไม่มี username นี้ — ยังคำนวณ 1 รอบเต็ม เพื่อไม่ให้เวลาตอบบอกว่า username มีอยู่จริงหรือไม่
  if (!candidates.length && password) pbkdf2Hex_(String(password), '00000000000000000000000000000000', PW_V2_ROUNDS_);

  // รหัสที่ยังเก็บแบบเก่า (SHA-256 รอบเดียว / plain text) → แปลงเป็น v2 ทันทีที่ login ผ่าน (พลาด lock = ข้ามไปก่อน รอบหน้าค่อยแปลง)
  if (user && legacyFormat) {
    const upLock = LockService.getScriptLock();
    let locked = false;
    try { locked = upLock.tryLock(5000); } catch (e) { locked = false; }
    if (locked) {
      try {
        const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(h => h.toString().trim());
        const pwCol = headers.indexOf('Password'), userCol = headers.indexOf('Username');
        const rowNo = user._rowIndex;
        // ยืนยันว่าแถวยังเป็นของผู้ใช้คนเดิมและค่าเดิม (กันแถวเลื่อนระหว่างอ่านกับเขียน)
        if (pwCol > -1 && userCol > -1 && rowNo >= 2 && rowNo <= sheet.getLastRow()) {
          const cur = sheet.getRange(rowNo, 1, 1, headers.length).getDisplayValues()[0];
          if (cur[userCol] === username && cur[pwCol] === user.Password) {
            const upgraded = hashPassword_(String(password));
            sheet.getRange(rowNo, pwCol + 1).setNumberFormat('@').setValue(upgraded);
            user.Password = upgraded;
          }
        }
      } finally { upLock.releaseLock(); }
    }
  }

  if (user) {
    rlCache.remove(rlKey); // login สำเร็จ — ล้างตัวนับ
    const storedPassword = user.Password;
    delete user.Password;
    if (user['Branch Code'] !== 'ALL') {
      const branches = getTableDataAsJson_(ss.getSheetByName("Branches"));
      const bInfo = branches.find(b => b['Branch Code'] === user['Branch Code']);
      user.Channel = bInfo ? bInfo.Channel : 'Unknown';
      user['Branch Name'] = bInfo ? bInfo['Branch Name'] : 'Unknown Branch';
    } else {
      user.Channel = 'ALL';
      user['Branch Name'] = 'ALL Branches';
    }
    user.Token = generateToken_(user.Username, storedPassword);
    logAudit_(user.Username, "LOGIN", "System Login");
    return { status: 'success', user: user };
  }
  rlCache.put(rlKey, String(failCount + 1), 300); // นับ fail — หมดอายุเอง 5 นาที
  rlCache.put(LOGIN_GLOBAL_KEY_, String(globalFails + 1), LOGIN_GLOBAL_TTL_);
  return { status: 'error', message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' };
}

var LOGIN_GLOBAL_KEY_ = 'LOGIN_FAIL_ALL';
var LOGIN_GLOBAL_MAX_ = 30;
var LOGIN_GLOBAL_TTL_ = 600;

function changePassword_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const oldPassword = (payload.oldPassword || '').toString();
    const newPassword = (payload.newPassword || '').toString();
    if (!oldPassword || !newPassword) throw new Error("กรุณากรอกรหัสผ่านให้ครบถ้วน");
    if (newPassword.length < PW_MIN_LENGTH_) throw new Error("รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย " + PW_MIN_LENGTH_ + " ตัวอักษร");
    if (newPassword.length > 100) throw new Error("รหัสผ่านใหม่ยาวเกินไป (ไม่เกิน 100 ตัวอักษร)");

    const sheet = ss.getSheetByName("Members");
    const data = sheet.getDataRange().getValues();
    const headers = data[0];
    const userCol = headers.indexOf('Username');
    const pwCol = headers.indexOf('Password');
    let rowIndex = -1;
    for (let i = 1; i < data.length; i++) {
      if (data[i][userCol] === secureUser.Username) { rowIndex = i + 1; break; }
    }
    if (rowIndex === -1) throw new Error("ไม่พบบัญชีผู้ใช้");

    const storedHash = data[rowIndex - 1][pwCol];
    // ตรวจรหัสเดิมได้ทุกรูปแบบที่เก็บไว้ (v2 / แบบเก่า) — กติกาเดียวกับ doLogin_
    if (!checkPassword_(oldPassword, storedHash).ok) {
      throw new Error("รหัสผ่านเดิมไม่ถูกต้อง");
    }

    const newHash = hashPassword_(newPassword);
    sheet.getRange(rowIndex, pwCol + 1).setNumberFormat('@').setValue(newHash);
    logAudit_(secureUser.Username, "CHANGE_PASSWORD", "Changed own password");
    // token เดิมทุกใบของผู้ใช้นี้หมดสภาพแล้ว — ส่ง token ใหม่ให้หน้าที่กำลังใช้อยู่ทำงานต่อได้ (เครื่องอื่นต้อง login ใหม่)
    return { status: 'success', token: generateToken_(secureUser.Username, newHash) };
  } catch (e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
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

function getKeyValueSettings_(ss) {
  const sheet = ss.getSheetByName("Settings");
  if (!sheet) return {};
  const data = sheet.getDataRange().getValues();
  const settings = {};
  for (let i = 1; i < data.length; i++) {
    const key = data[i][0];
    if (key && key.toString().trim() !== "") {
      settings[key.toString().trim()] = data[i][1] ? data[i][1].toString().trim() : "";
    }
  }
  return settings;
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

// Retrofit "Title"/"Button Text" ให้ชีต UI_Banners ที่สร้างไว้ก่อนหน้านี้ (เดิมมีแค่ 6 คอลัมน์) — idempotent, เรียกซ้ำได้ปลอดภัย
// พอร์ตแนวคิดมาจาก pbzf8 (PromoPopupModal.jsx) 2026-09-19 — popup แจ้งเตือนของ f9 เดิมเป็นรูปเปล่าๆ อย่างเดียว ไม่มีหัวข้อ/คำอธิบาย/ปุ่ม CTA
// ขยายเป็น 10 คอลัมน์ (2026-11-06: เพิ่ม "Start Date"/"End Date" ต่อท้าย = ตั้งเวลาเปิด-ปิดแบนเนอร์) — เพิ่มเฉพาะคอลัมน์ที่ยังไม่มี ตำแหน่ง 7..10 คงที่
// (UI_Banners อ่าน/เขียนตามตำแหน่ง ห้ามแทรกกลาง)
function ensureBannerColumns_(sheet) {
  try {
    const lastCol = sheet.getLastColumn();
    if (lastCol >= 10) return;
    const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => h.toString().trim());
    ["Title", "Button Text", "Start Date", "End Date"].forEach((name, k) => {
      const col = 7 + k;
      if (col > lastCol && headers.indexOf(name) === -1) sheet.getRange(1, col).setValue(name);
    });
  } catch(e) {}
}

// ===== ตั้งเวลาแสดงแบนเนอร์: Start Date / End Date เป็นข้อความ yyyy-MM-dd (เวลาไทย) — ว่าง = ไม่จำกัดฝั่งนั้น, End Date นับรวมทั้งวัน =====
var BANNER_DATE_RE_ = /^\d{4}-\d{2}-\d{2}$/;
// ค่าในเซลล์อาจเป็น Date (ชีตแปลงสตริงวันที่ให้เอง) หรือข้อความ — ทำให้เป็น yyyy-MM-dd เสมอ, ค่าที่อ่านไม่ได้ = '' (ไม่จำกัด)
function bannerDateStr_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, "GMT+7", "yyyy-MM-dd");
  const s = v.toString().trim();
  return BANNER_DATE_RE_.test(s) ? s : '';
}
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
function todayThai_() { return Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd"); }
// SKU ต้องเป็นเซลล์ข้อความเสมอ (owner 2026-11-15) — ไม่งั้น Sheets แปลง SKU ตัวเลขล้วนเป็นตัวเลข (ตัด 0 นำหน้า, 1.23E+12) แล้วจับคู่ไม่ตรง
// เรียกก่อน setValues: ตั้ง format '@' ที่คอลัมน์ SKU ของช่วงที่จะเขียน และแปลงค่าในแถวเป็น string; colIdx = index (0-based) ของคอลัมน์ SKU ใน rows
function skuAsText_(sheet, rows, startRow, colIdx) {
  if (!sheet || !rows || !rows.length || colIdx === undefined || colIdx === null || colIdx < 0) return;
  rows.forEach(row => { if (row && row[colIdx] !== '' && row[colIdx] !== null && row[colIdx] !== undefined) row[colIdx] = String(row[colIdx]); });
  sheet.getRange(startRow, colIdx + 1, rows.length, 1).setNumberFormat('@');
}
// เขียนแถวสินค้าใหม่ต่อท้ายชีต Products — บังคับคอลัมน์ Launch Date เป็นข้อความก่อน (กัน Sheets แปลงเป็น Date)
function writeProductRows_(sheet, headers, newRows) {
  const startRow = sheet.getLastRow() + 1;
  const ldIdx = headers.indexOf(PRODUCT_LAUNCH_COL_);
  if (ldIdx !== -1) sheet.getRange(startRow, ldIdx + 1, newRows.length, 1).setNumberFormat('@');
  skuAsText_(sheet, newRows, startRow, headers.indexOf('SKU'));
  sheet.getRange(startRow, 1, newRows.length, headers.length).setValues(newRows);
}
function bannerDateValid_(s) {
  if (!BANNER_DATE_RE_.test(s)) return false;
  const p = s.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
}
// 'live' = แสดงอยู่, 'upcoming' = ยังไม่ถึงวันเริ่ม, 'expired' = เลยวันสิ้นสุดแล้ว (เทียบสตริง ISO ตรงๆ ได้)
function bannerScheduleState_(start, end, now) {
  const today = Utilities.formatDate(now || new Date(), "GMT+7", "yyyy-MM-dd");
  if (start && today < start) return 'upcoming';
  if (end && today > end) return 'expired';
  return 'live';
}
// เขียนวันที่เป็น "ข้อความ" (format @) กัน Sheets แปลงเป็น Date เอง
function writeBannerDates_(sheet, row, start, end) {
  const r = sheet.getRange(row, 9, 1, 2);
  r.setNumberFormat('@');
  r.setValues([[start || '', end || '']]);
}

// ดึงสเปคเริ่มต้นอัตโนมัติตามชื่อรุ่น/หมวดหมู่ สำหรับเติมลงชีต Products กรณีแถวเดิมยังไม่มีข้อมูลสเปค
function inferDefaultProductSpecs_(rowObj) {
  const m = [rowObj['Marketing Model'], rowObj['Model'], rowObj['Product Name'], rowObj['Product Group']].filter(Boolean).join(' ');
  const ml = m.toLowerCase();
  const cat = (rowObj['Category'] || 'โมบาย').toString().trim();

  if (cat === 'ของแถมแบรนด์' || cat === 'ของแถมช่องทาง') {
    return {
      "Display": "", "Processor": "", "RAM": "", "Rear Camera": "", "Front Camera": "",
      "Battery": "", "OS": "", "Connectivity": "", "Warranty": ""
    };
  }

  let spec = {
    "Display": "6.7\" FHD+ AMOLED 120Hz",
    "Processor": "Octa-Core 5G Flagship Processor (4nm)",
    "RAM": "8GB / 12GB LPDDR5X",
    "Rear Camera": "50MP OIS Main + 12MP Ultra-Wide + Telephoto",
    "Front Camera": "12MP Auto-Focus",
    "Battery": "5,000 mAh (รองรับ Fast Charge)",
    "OS": "Android 14 / iOS",
    "Connectivity": "5G / Wi-Fi 6E / Bluetooth 5.3 / NFC",
    "Warranty": "ประกันศูนย์ไทย 1 ปี"
  };

  if (ml.indexOf('s25 ultra') !== -1 || ml.indexOf('s24 ultra') !== -1) {
    spec["Display"] = "6.8\" Dynamic AMOLED 2X 120Hz (QHD+ 2600 nits)";
    spec["Processor"] = ml.indexOf('s25') !== -1 ? "Snapdragon 8 Elite for Galaxy (3nm)" : "Snapdragon 8 Gen 3 for Galaxy (4nm)";
    spec["RAM"] = "12GB LPDDR5X";
    spec["Rear Camera"] = "200MP OIS + 50MP Periscope (5x) + 10MP (3x) + 12MP UW";
    spec["Front Camera"] = "12MP Dual Pixel AF (4K 60fps)";
    spec["Battery"] = "5,000 mAh (Super Fast Charging 2.0 45W / Wireless 15W)";
    spec["OS"] = "Android 14 (One UI 6.1 พร้อม Galaxy AI)";
    spec["Connectivity"] = "5G / Wi-Fi 7 / Bluetooth 5.3 / UWB / S-Pen ในตัว";
    spec["Warranty"] = "ศูนย์ไทย 1 ปี + Samsung Care+ (ตามเงื่อนไขโปรฯ)";
  } else if (ml.indexOf('s24+') !== -1 || ml.indexOf('s24 plus') !== -1) {
    spec["Display"] = "6.7\" Dynamic AMOLED 2X 120Hz (QHD+)";
    spec["Processor"] = "Exynos 2400 for Galaxy (4nm)";
    spec["RAM"] = "12GB LPDDR5X";
    spec["Rear Camera"] = "50MP OIS + 10MP Telephoto (3x) + 12MP Ultra-Wide";
    spec["Front Camera"] = "12MP Dual Pixel AF";
    spec["Battery"] = "4,900 mAh (Fast Charge 45W)";
    spec["OS"] = "Android 14 (One UI 6.1 พร้อม Galaxy AI)";
    spec["Connectivity"] = "5G / Wi-Fi 6E / Bluetooth 5.3 / NFC";
  } else if (ml.indexOf('s24') !== -1) {
    spec["Display"] = "6.2\" Dynamic AMOLED 2X 120Hz (FHD+)";
    spec["Processor"] = "Exynos 2400 for Galaxy (4nm)";
    spec["RAM"] = "8GB LPDDR5X";
    spec["Rear Camera"] = "50MP OIS + 10MP Telephoto (3x) + 12MP Ultra-Wide";
    spec["Front Camera"] = "12MP Dual Pixel AF";
    spec["Battery"] = "4,000 mAh (Fast Charge 25W)";
    spec["OS"] = "Android 14 (One UI 6.1 พร้อม Galaxy AI)";
    spec["Connectivity"] = "5G / Wi-Fi 6E / Bluetooth 5.3 / NFC";
  } else if (ml.indexOf('z fold') !== -1 || ml.indexOf('fold 6') !== -1 || ml.indexOf('fold6') !== -1) {
    spec["Display"] = "7.6\" QXGA+ Dynamic AMOLED 2X 120Hz + จอนอก 6.3\"";
    spec["Processor"] = "Snapdragon 8 Gen 3 for Galaxy (4nm)";
    spec["RAM"] = "12GB LPDDR5X";
    spec["Rear Camera"] = "50MP OIS + 10MP Telephoto (3x) + 12MP Ultra-Wide";
    spec["Front Camera"] = "10MP (Cover) + 4MP Under Display (Main)";
    spec["Battery"] = "4,400 mAh (Fast Charge 25W / Wireless 15W)";
    spec["OS"] = "Android 14 (One UI 6.1.1 พร้อม Galaxy AI)";
    spec["Connectivity"] = "5G / Wi-Fi 6E / Bluetooth 5.3 / รองรับ S-Pen Fold Edition";
  } else if (ml.indexOf('z flip') !== -1 || ml.indexOf('flip 6') !== -1 || ml.indexOf('flip6') !== -1) {
    spec["Display"] = "6.7\" FHD+ Dynamic AMOLED 2X 120Hz + จอนอก FlexWindow 3.4\"";
    spec["Processor"] = "Snapdragon 8 Gen 3 for Galaxy (4nm)";
    spec["RAM"] = "12GB LPDDR5X";
    spec["Rear Camera"] = "50MP Dual Pixel OIS + 12MP Ultra-Wide";
    spec["Front Camera"] = "10MP FlexCam Auto-Zoom";
    spec["Battery"] = "4,000 mAh (Fast Charge 25W / Wireless 15W)";
    spec["OS"] = "Android 14 (One UI 6.1.1 พร้อม Galaxy AI)";
    spec["Connectivity"] = "5G / Wi-Fi 6E / Bluetooth 5.3 / NFC";
  } else if (ml.indexOf('16 pro max') !== -1 || ml.indexOf('15 pro max') !== -1) {
    const is16 = ml.indexOf('16') !== -1;
    spec["Display"] = (is16 ? "6.9\"" : "6.7\"") + " Super Retina XDR OLED ProMotion 120Hz";
    spec["Processor"] = is16 ? "Apple A18 Pro (3nm รุ่นที่ 2)" : "Apple A17 Pro (3nm)";
    spec["RAM"] = "8GB Unified Memory (รองรับ Apple Intelligence)";
    spec["Rear Camera"] = is16 ? "48MP Fusion + 48MP Ultra-Wide + 12MP 5x Tetraprism" : "48MP Main OIS + 12MP Ultra-Wide + 12MP 5x Telephoto";
    spec["Front Camera"] = "12MP TrueDepth Camera (4K Dolby Vision)";
    spec["Battery"] = (is16 ? "4,685 mAh" : "4,422 mAh") + " (USB-C PD Fast Charge / MagSafe 25W)";
    spec["OS"] = is16 ? "iOS 18 (รองรับ Apple Intelligence)" : "iOS 17 (อัปเกรด iOS 18 ได้)";
    spec["Connectivity"] = "5G / Wi-Fi 7 / Bluetooth 5.3 / USB-C 3.2 (10Gbps)";
    spec["Warranty"] = "ศูนย์ไทย 1 ปี (Apple ประเทศไทย)";
  } else if (ml.indexOf('16 pro') !== -1 || ml.indexOf('15 pro') !== -1) {
    const is16p = ml.indexOf('16') !== -1;
    spec["Display"] = (is16p ? "6.3\"" : "6.1\"") + " Super Retina XDR OLED ProMotion 120Hz";
    spec["Processor"] = is16p ? "Apple A18 Pro (3nm)" : "Apple A17 Pro (3nm)";
    spec["RAM"] = "8GB Unified Memory";
    spec["Rear Camera"] = "48MP Main + Ultra-Wide + Telephoto Optical Zoom";
    spec["Front Camera"] = "12MP TrueDepth Camera";
    spec["Battery"] = "แบตเตอรี่ใช้งานตลอดวัน (รองรับ MagSafe / USB-C PD)";
    spec["OS"] = is16p ? "iOS 18" : "iOS 17 / iOS 18";
    spec["Connectivity"] = "5G / Wi-Fi 6E-7 / Bluetooth 5.3 / USB-C 3.2";
    spec["Warranty"] = "ศูนย์ไทย 1 ปี (Apple ประเทศไทย)";
  } else if (ml.indexOf('iphone 16') !== -1 || ml.indexOf('iphone 15') !== -1 || ml.indexOf('15 plus') !== -1 || ml.indexOf('16 plus') !== -1) {
    const isPlus = ml.indexOf('plus') !== -1;
    const is16b = ml.indexOf('16') !== -1;
    spec["Display"] = (isPlus ? "6.7\"" : "6.1\"") + " Super Retina XDR OLED (Dynamic Island)";
    spec["Processor"] = is16b ? "Apple A18 (3nm)" : "Apple A16 Bionic (4nm)";
    spec["RAM"] = is16b ? "8GB" : "6GB";
    spec["Rear Camera"] = "48MP Main (2x Optical-Quality Telephoto) + 12MP Ultra-Wide";
    spec["Front Camera"] = "12MP TrueDepth Camera";
    spec["Battery"] = (isPlus ? "4,383 mAh" : "3,349 mAh") + " (USB-C Fast Charge / MagSafe 15W)";
    spec["OS"] = is16b ? "iOS 18" : "iOS 17";
    spec["Connectivity"] = "5G / Wi-Fi 6E / Bluetooth 5.3 / USB-C";
    spec["Warranty"] = "ศูนย์ไทย 1 ปี (Apple ประเทศไทย)";
  } else if (cat === 'แท็บเล็ต' || ml.indexOf('ipad') !== -1 || ml.indexOf('tab') !== -1) {
    const isIpad = ml.indexOf('ipad') !== -1;
    spec["Display"] = isIpad ? "11\" / 13\" Liquid Retina XDR / Tandem OLED" : "11\" / 12.4\" Dynamic AMOLED 2X 120Hz (พร้อม S-Pen)";
    spec["Processor"] = isIpad ? "Apple M-Series / A-Series Chip" : "Snapdragon 8 Series for Galaxy";
    spec["RAM"] = "8GB / 12GB";
    spec["Rear Camera"] = "12MP Smart HDR + สแกนเอกสาร 4K";
    spec["Front Camera"] = "12MP Ultra-Wide Landscape (Center Stage)";
    spec["Battery"] = "8,000 - 10,090 mAh (ใช้งานต่อเนื่องสูงสุด 10-14 ชม.)";
    spec["OS"] = isIpad ? "iPadOS 17 / 18" : "Android 14 (One UI for Tab + DeX Mode)";
    spec["Connectivity"] = "Wi-Fi 6E / 5G (รุ่น Cellular) / Bluetooth 5.3 / USB-C";
  } else if (cat === 'สมาร์ทวอทช์' || ml.indexOf('watch') !== -1) {
    spec["Display"] = "1.5\" Super AMOLED / Retina LTPO OLED (Sapphire Crystal)";
    spec["Processor"] = "Dual-Core / Penta-Core Wearable Processor";
    spec["RAM"] = "2GB RAM + 32GB/64GB Storage";
    spec["Rear Camera"] = "เซนเซอร์ BioActive / วัดหัวใจ ECG / SpO2 / อุณหภูมิผิว";
    spec["Front Camera"] = "ติดตามการนอนหลับ + วิเคราะห์องค์ประกอบร่างกาย (BIA)";
    spec["Battery"] = "ใช้งานสูงสุด 36 - 72 ชม. (รองรับแท่นชาร์จไร้สายแม่เหล็ก)";
    spec["OS"] = ml.indexOf('apple') !== -1 ? "watchOS 11" : "Wear OS Powered by Samsung";
    spec["Connectivity"] = "Bluetooth 5.3 / Wi-Fi / GPS Dual-Frequency / NFC / กันน้ำ 5ATM+IP68";
  } else if (cat === 'หูฟัง' || ml.indexOf('buds') !== -1 || ml.indexOf('airpods') !== -1) {
    spec["Display"] = "เคสชาร์จไร้สาย พร้อมไฟสถานะ LED แจ้งแบตเตอรี่";
    spec["Processor"] = ml.indexOf('airpods') !== -1 ? "Apple H2 Headphone Chip" : "ชิปประมวลผลเสียง Hi-Fi 24-bit + AI ANC";
    spec["RAM"] = "ระบบตัดเสียงรบกวน Active Noise Cancelling (ANC) อัจฉริยะ";
    spec["Rear Camera"] = "ไดรเวอร์เสียง 2-Way Dynamic + Planar Tweeter";
    spec["Front Camera"] = "ไมโครโฟน 6 ตัว พร้อม AI Voice Pickup ตัดเสียงลมขณะคุยสาย";
    spec["Battery"] = "ฟังต่อเนื่อง 6-8 ชม. (รวมเคสชาร์จสูงสุด 30 ชม.)";
    spec["OS"] = "รองรับทั้ง iOS / Android / Windows / macOS";
    spec["Connectivity"] = "Bluetooth 5.3 / Auto-Switch / Spatial Audio 360° / กันน้ำ IP57";
  }

  return spec;
}

// Retrofit คอลัมน์สเปค 9 คอลัมน์ลงชีต Products อัตโนมัติ + เติมข้อมูลสเปคเริ่มต้นลงแถวเดิมที่ยังว่างอยู่
// ของแถมช่องทาง 3 ชุด: คอลัมน์เดิม "Channel Gifts" = ชุดที่ 1, คอลัมน์ใหม่ต่อท้าย = ชุดที่ 2 และ 3 (ลูกค้าเลือกรับได้ชุดเดียวต่อสินค้า 1 รายการ)
const GIFT_SET_COLS_ = ["Channel Gifts", "Channel Gifts 2", "Channel Gifts 3"];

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

function ensureProductSpecColumns_(ss) {
  try {
    const sheet = ss.getSheetByName("Products");
    if (!sheet) return;
    let lastCol = sheet.getLastColumn();
    if (lastCol < 1) return;
    let headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => h.toString().trim());
    const missingCols = PRODUCT_SPEC_COLS_.concat([PRODUCT_LAUNCH_COL_]).filter(col => headers.indexOf(col) === -1);
    let schemaChanged = false;

    if (missingCols.length > 0) {
      const startCol = lastCol + 1;
      sheet.getRange(1, startCol, 1, missingCols.length)
        .setValues([missingCols])
        .setFontWeight("bold")
        .setBackground("#4F46E5")
        .setFontColor("#FFFFFF");
      headers = headers.concat(missingCols);
      lastCol = headers.length;
      schemaChanged = true;
      // คอลัมน์ Launch Date เป็นข้อความ yyyy-MM-dd: ตั้ง format @ ทั้งคอลัมน์ กัน Sheets แปลงเป็น Date เอง
      if (missingCols.indexOf(PRODUCT_LAUNCH_COL_) !== -1 && sheet.getMaxRows() >= 2) {
        sheet.getRange(2, headers.indexOf(PRODUCT_LAUNCH_COL_) + 1, sheet.getMaxRows() - 1, 1).setNumberFormat('@');
      }
    }

    // ตรวจสอบแถวสินค้าที่มีอยู่ ถ้าคอลัมน์สเปคทั้ง 9 ช่องยังว่างเปล่าทั้งหมด (และไม่ใช่ของแถม) ให้เติมสเปคเริ่มต้นลงชีตทันที
    const lastRow = sheet.getLastRow();
    if (lastRow >= 2) {
      const allData = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
      const specColIndices = PRODUCT_SPEC_COLS_.map(col => headers.indexOf(col));
      const catIdx = headers.indexOf("Category");
      let rowsUpdated = false;

      for (let r = 0; r < allData.length; r++) {
        const row = allData[r];
        const cat = catIdx !== -1 ? (row[catIdx] || '').toString().trim() : '';
        if (cat === 'ของแถมแบรนด์' || cat === 'ของแถมช่องทาง') continue;

        const hasAnySpec = specColIndices.some(idx => idx !== -1 && row[idx] !== undefined && row[idx].toString().trim() !== '');
        if (!hasAnySpec) {
          const rowObj = {};
          headers.forEach((h, i) => { rowObj[h] = row[i]; });
          const defaultSpecs = inferDefaultProductSpecs_(rowObj);
          specColIndices.forEach((colIdx, sIdx) => {
            if (colIdx !== -1) {
              const colName = PRODUCT_SPEC_COLS_[sIdx];
              row[colIdx] = defaultSpecs[colName] || '';
            }
          });
          rowsUpdated = true;
        }
      }

      if (rowsUpdated) {
        skuAsText_(sheet, allData, 2, headers.indexOf('SKU'));
        sheet.getRange(2, 1, allData.length, lastCol).setValues(allData);
      }
      if (schemaChanged || rowsUpdated) {
        clearTableCache_("Products");
      }
    }
  } catch (e) {}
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
          if ((p.Status || '').toString().trim() !== 'เปิด') return;
          modelOfSku[(p.SKU || '').toString().trim()] = model;
        });
        const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues();
        const nowMs = (now || new Date()).getTime();
        const events = [];
        rows.forEach(r => {
          const sku = (r[skuI] || '').toString().trim();
          const model = modelOfSku[sku];
          if (!model) return;
          if (stI > -1 && (r[stI] || '').toString().trim() === 'Cancelled') return;
          const t = new Date(r[tsI]).getTime();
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

// รายชื่อสมาชิกที่ส่งออกหน้าเว็บ (GET_ALL_DATA / Dashboard): เฉพาะ 4 ฟิลด์ที่หน้า Dashboard (ตัวเลือกพนักงาน) และ Target (ชื่อที่แสดง) ใช้จริง
// ไม่มี Password, Accessible Menus หรือคอลัมน์อื่น — รายชื่อเต็มอ่านได้ทาง GET_TABLE Members (Admin เท่านั้น)
var MEMBER_PUBLIC_FIELDS_ = ['Name', 'Username', 'Role', 'Branch Code'];
function memberDirectory_(ss) {
  return getTableDataAsJson_(ss.getSheetByName("Members")).map(m => { const o = {}; MEMBER_PUBLIC_FIELDS_.forEach(k => { o[k] = (m[k] === undefined || m[k] === null) ? '' : m[k]; }); return o; });
}
// Sales เห็นเฉพาะสมาชิกสาขาเดียวกับตัวเอง (เหมือนใบจอง) — ต้องกรองหลังอ่านแคชเสมอ ห้ามกรองก่อนลงแคช
function membersForRole_(list, secureUser) {
  if (!secureUser || secureUser.Role !== 'Sales') return list;
  return list.filter(m => String(m['Branch Code']) === String(secureUser['Branch Code']));
}

function getAllInitialData_(ss, isAdmin, secureUser) {
  initAutoPromotionsSheet_(ss);
  // เติมคอลัมน์สเปคที่ขาดของชีต Products: ทำเฉพาะตอน Admin โหลด และอยู่ใน lock (เดิมทำทุกครั้งทุก role โดยไม่มี lock — เขียนชีตชนกับการจองได้)
  // ได้ lock ไม่ทัน = ข้ามไปก่อน รอบหน้าค่อยเติม; และไม่ล้างแคช AutoPromotions/Branches ทุกครั้งอีกแล้ว (ทุกจุดที่เขียนสองตารางนี้ล้างแคชเองอยู่แล้ว)
  if (isAdmin) {
    const specLock = LockService.getScriptLock();
    let gotSpecLock = false;
    try { gotSpecLock = specLock.tryLock(3000); } catch (e) { gotSpecLock = false; }
    if (gotSpecLock) { try { ensureProductSpecColumns_(ss); } finally { specLock.releaseLock(); } }
  }

  let heroBanners = [];
  let gridBanners = [];
  let popupBanners = []; 
  
  try {
    const bannersSheet = ss.getSheetByName("UI_Banners");
    if(bannersSheet) {
      ensureBannerColumns_(bannersSheet);
      const data = bannersSheet.getDataRange().getValues();
      for(let i=1; i<data.length; i++) {
        const type = data[i][1];
        const url = data[i][2];
        const status = data[i][3];
        const targetLink = data[i][4] ? data[i][4].toString().trim() : "";
        const details = data[i][5] ? data[i][5].toString().trim() : "";
        const title = data[i][6] ? data[i][6].toString().trim() : "";
        const buttonText = data[i][7] ? data[i][7].toString().trim() : "";
        // หน้าร้านเห็นเฉพาะแบนเนอร์ที่อยู่ในช่วงเวลา (ว่าง = แสดงตลอด) — หน้าตั้งค่า (getSettingsList_) เห็นครบพร้อมสถานะ
        const live = bannerScheduleState_(bannerDateStr_(data[i][8]), bannerDateStr_(data[i][9])) === 'live';
        if (live && status !== 'Deleted' && url && url.toString().trim() !== "") {
          if (type === 'herobanner') heroBanners.push({url: url.toString().trim(), link: targetLink, details: details, title: title});
          else if (type === 'promogrid') gridBanners.push({url: url.toString().trim(), link: targetLink, details: details});
          else if (type === 'popupbanner') popupBanners.push({url: url.toString().trim(), link: targetLink, details: details, title: title, buttonText: buttonText});
        }
      }
    } else {
      // Fallback for old structure
      const setSheet = ss.getSheetByName("Settings");
      if(setSheet) {
        const lr = setSheet.getLastRow();
        if(lr >= 2) {
           const eVals = setSheet.getRange(2, 5, lr-1, 1).getValues();
           heroBanners = eVals.flat().filter(v => v && v.toString().trim() !== "");
           const fVals = setSheet.getRange(2, 6, lr-1, 1).getValues();
           gridBanners = fVals.flat().filter(v => v && v.toString().trim() !== "");
           const gVals = setSheet.getRange(2, 7, lr-1, 1).getValues();
           popupBanners = gVals.flat().filter(v => v && v.toString().trim() !== "");
        }
      }
    }
  } catch(e) {}

  return {
    status: 'success',
    products: getTableDataAsJson_(ss.getSheetByName("Products"), isAdmin),
    promotions: getTableDataAsJson_(ss.getSheetByName("Promotions"), isAdmin),
    branches: getTableDataAsJson_(ss.getSheetByName("Branches"), isAdmin),
    channels: getTableDataAsJson_(ss.getSheetByName("Channels"), isAdmin),
    interests: getTableDataAsJson_(ss.getSheetByName("Interests"), isAdmin),
    giftMappings: getTableDataAsJson_(ss.getSheetByName("GiftMappings"), isAdmin),
    autoPromotions: getTableDataAsJson_(ss.getSheetByName("AutoPromotions"), isAdmin),
    members: membersForRole_(memberDirectory_(ss), secureUser),
    // ใช้วาด order status timeline (5A.3) — ชีตอาจไม่มีในระบบเก่า จึงต้องกัน null
    orderStatuses: ss.getSheetByName("OrderStatus") ? getTableDataAsJson_(ss.getSheetByName("OrderStatus")) : [],
    heroBanners: heroBanners,
    gridBanners: gridBanners,
    popupBanners: popupBanners,
    popularModels: getPopularModels_(ss),
    news: getLiveNews_(ss),
    // โค้ดคูปองที่ตั้ง Show On Store = เปิด (แสดงในหน้า "โปรโมชั่นทั้งหมด") — โค้ดอื่นไม่ถูกส่งออก
    publicCoupons: (function() { try { return getPublicCoupons_(ss); } catch (e) { return []; } })(),
    // เฉพาะคีย์ที่ไม่ใช่ความลับ (Webhook URL / Drive Folder ID ไม่ส่งให้หน้าเว็บของ role ใดเลย — Admin อ่านผ่าน GET_SETTINGS_LIST)
    settings: publicSettings_(getKeyValueSettings_(ss))
  };
}

// ---- แคช Dashboard (ชุดข้อมูลดิบก่อนกรองตามสิทธิ์) ----
// Dashboard เดิมอ่านทั้งชีต Orders + Products + Members จากชีตใหม่ทุกครั้ง และหน้าเว็บยิงซ้ำทุก 30 วินาที → ช้า/timeout
// แคชเฉพาะ "ข้อมูลดิบ" (Orders ยังเป็นค่าตามชีต ไม่ถอดรหัส PII, Members ตัด Password แล้ว) แล้วกรองสาขาของ Sales / ถอดรหัสทีหลังตอนส่งออก
// ค่าที่ใหญ่เกิน 100KB/คีย์ของ CacheService จึงแบ่งเป็นก้อนละไม่เกิน 30,000 ตัวอักษร (ไทย 3 ไบต์/ตัว → ≤ 90KB)
var DASH_CACHE_KEY_ = 'DASH_BASE';
var DASH_CACHE_TTL_ = 120; // วินาที — เขียนผ่านแอปจะล้างทันที; แก้ชีตตรงๆ เห็นภายใน 2 นาที หรือกดปุ่มรีเฟรช (refresh:true)
var DASH_CHUNK_ = 30000;

function dashCachePut_(str) {
  const cache = CacheService.getScriptCache();
  const n = Math.ceil(str.length / DASH_CHUNK_);
  for (let i = 0; i < n; i++) cache.put(DASH_CACHE_KEY_ + '_' + i, str.substr(i * DASH_CHUNK_, DASH_CHUNK_), DASH_CACHE_TTL_);
  cache.put(DASH_CACHE_KEY_ + '_meta', JSON.stringify({ n: n, len: str.length }), DASH_CACHE_TTL_); // meta เขียนทีหลังสุด: ผู้อ่านเห็นก็ต่อเมื่อก้อนครบ
}

function dashCacheGet_() {
  const cache = CacheService.getScriptCache();
  const metaRaw = cache.get(DASH_CACHE_KEY_ + '_meta');
  if (!metaRaw) return null;
  try {
    const meta = JSON.parse(metaRaw);
    let out = '';
    for (let i = 0; i < meta.n; i++) {
      const part = cache.get(DASH_CACHE_KEY_ + '_' + i);
      if (part === null || part === undefined) return null; // ก้อนหาย (หมดอายุ/ถูกไล่ออก) = ถือว่าไม่มีแคช
      out += part;
    }
    if (out.length !== meta.len) return null;
    return JSON.parse(out);
  } catch (e) { return null; }
}

function invalidateDashboardCache_() {
  try { CacheService.getScriptCache().remove(DASH_CACHE_KEY_ + '_meta'); } catch (e) {}
}

function getAdvancedDashboard_(secureUser, ss, payload) {
  const isAdmin = secureUser.Role === 'Admin';
  const forceRefresh = !!(payload && payload.refresh === true);
  let base = forceRefresh ? null : dashCacheGet_();
  if (!base) {
    base = {
      orders: getTableDataAsJson_(ss.getSheetByName("Orders")),
      // Admin เห็นข้อมูลสินค้าสดเสมอ (ข้ามแคชตาราง) ตอนสร้างชุดข้อมูลใหม่
      products: getTableDataAsJson_(ss.getSheetByName("Products"), isAdmin || forceRefresh),
      // Dashboard เปิดได้ทุก role — ห้ามส่ง Password hash ออกไปหน้าบ้านเด็ดขาด (ตัดก่อนลงแคชด้วย)
      members: memberDirectory_(ss),
      builtAt: new Date().getTime()
    };
    try { dashCachePut_(JSON.stringify(base)); } catch (e) {}
  }

  // Deobfuscate PII for display (ทำกับสำเนา ไม่แก้ base ที่แคชไว้)
  let orders = base.orders.map(o => {
    const c = Object.assign({}, o);
    if (c['Contact Number']) c['Contact Number'] = deobfuscate_(c['Contact Number']);
    if (c['ID Card_Passport']) c['ID Card_Passport'] = deobfuscate_(c['ID Card_Passport']);
    return c;
  });

  if (secureUser.Role === 'Sales') {
    orders = orders.filter(o => o['Branch Code'] === secureUser['Branch Code']);
  }
  return { status: 'success', data: { orders: orders, products: base.products, members: membersForRole_(base.members || [], secureUser), builtAt: base.builtAt } };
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

function processCheckout_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const orderSheet = ss.getSheetByName("Orders");
    const invSheet = ss.getSheetByName("InventoryLog");
    const prodSheet = ss.getSheetByName("Products");
    if (!orderSheet || !invSheet || !prodSheet) throw new Error("Database is not ready. Please run Auto Setup first.");

    // ==== กติกาการจองต้องบังคับฝั่ง server เสมอ (UI เช็คแล้วแต่เชื่อ client ไม่ได้) ====
    if (!payload.cart || !Array.isArray(payload.cart) || payload.cart.length === 0) throw new Error("ตะกร้าว่างเปล่า");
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
    let maxSeq = 0;
    if (idIndex > -1) {
      for (let i = 1; i < orderData.length; i++) {
        const oid = (orderData[i][idIndex] || '').toString();
        if (oid.startsWith('ORD-' + dateStr)) {
          const mm = oid.match(/-(\d+)$/);
          if (mm) maxSeq = Math.max(maxSeq, parseInt(mm[1], 10));
        }
      }
    }
    const orderId = 'ORD-' + dateStr + '-' + (maxSeq + 1).toString().padStart(3, '0');
    const now = new Date().toLocaleString("en-US", {timeZone: "Asia/Bangkok"});
    
    let actualBranch = payload.branch;
    let actualChannel = payload.channel;

    if (secureUser.Role === 'Sales') {
       actualBranch = secureUser['Branch Code'];
       actualChannel = secureUser.Channel;
    }

    const branches = getTableDataAsJson_(ss.getSheetByName("Branches"));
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
    
    // ตรวจสอบว่าชีต Orders มีคอลัมน์ Receipt No / Deposit / Pre Order No / Pickup Date / Campaign แล้วหรือยัง — ถ้ายังให้เพิ่มต่อท้ายอัตโนมัติ
    let orderHeaders = orderSheet.getRange(1, 1, 1, orderSheet.getLastColumn()).getValues()[0].map(h => h.toString().trim());
    ["Receipt No", "Deposit", "Client Request ID", "Pre Order No", "Pickup Date", "Campaign"].forEach(col => {
      if (orderHeaders.indexOf(col) === -1) {
        orderSheet.getRange(1, orderHeaders.length + 1).setValue(col);
        orderHeaders.push(col);
      }
    });
    // orderRows.push() ด้านล่างเขียนเป็น array ตำแหน่งตรงตัว 26 ช่อง (ไม่ได้ map ด้วยชื่อ header) — ถ้าคอลัมน์ในชีตจริงสลับตำแหน่งไปจาก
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
          let currentStock = parseInt(prodData[i][stockIdx] || 0);
          if (!Number.isInteger(currentStock) || currentStock < 0) throw new Error("Invalid stock value for SKU: " + item.SKU);
          if(currentStock < qty) throw new Error("สินค้า " + prodData[i][nameIdx] + " สต๊อกไม่พอ (เหลือ " + currentStock + ")");
          prodData[i][stockIdx] = currentStock - qty;
          itemPrice = parseFloat((prodData[i][priceIdx] || 0).toString().replace(/,/g, ''));
          if(isNaN(itemPrice)) itemPrice = 0;
          itemName = prodData[i][nameIdx];
          itemCat = catIdx > -1 ? (prodData[i][catIdx] || '').toString().trim() : '';
          foundMain = true; break;
        }
      }
      if(!foundMain) throw new Error("ไม่พบสินค้า SKU: " + item.SKU);

      const allowedGifts = { brand: [], channel: [], channelSets: GIFT_SET_COLS_.map(() => []) };
      const mainProductRow = prodData.find(r => String(r[skuIdx]) === String(item.SKU)) || [];
      const groupIdx = headers.indexOf("Product Group");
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
      
      // sanitizeSheetText_ กัน formula injection (=,+,-,@ นำหน้า) — ทุกฟิลด์นี้เป็นข้อความที่ user พิมพ์เองล้วนๆ
      let fCustName = isFirstRow ? sanitizeSheetText_(payload.customerName) : "";
      // นโยบายเจ้าของระบบ 2026-07-05 (รอบ 7.1): PII เขียน plain text เพื่ออ่านในชีตตรงๆ ได้
      // ฝั่งอ่าน (GET_TABLE/Dashboard) ยังผ่าน deobfuscate_ ซึ่งมี digit-passthrough — อ่านแถวเก่าที่เข้ารหัสไว้ได้ ห้ามลบ
      let fContact = isFirstRow ? sanitizeSheetText_(payload.contactPhone) : "";
      let fEmail = isFirstRow ? sanitizeSheetText_(payload.email) : "";
      let fIdCard = isFirstRow ? sanitizeSheetText_(payload.idCard) : "";
      let fCodeHand = isFirstRow ? sanitizeSheetText_(payload.codeHandraiser) : "";
      let fPromo = isFirstRow ? sanitizeSheetText_(payload.promo || "-") : "";
      let fResStatus = isFirstRow ? sanitizeSheetText_(payload.resStatus) : "";
      let fBkStaff = isFirstRow ? sanitizeSheetText_(payload.bkStaffName) : "";
      let fBkPhone = isFirstRow ? sanitizeSheetText_(payload.bkPhone) : "";
      let fInterests = isFirstRow ? sanitizeSheetText_(payload.customerInterests) : "";
      let fRemark = isFirstRow ? sanitizeSheetText_(payload.remark) : "";
      let fReceiptNo = isFirstRow ? sanitizeSheetText_(payload.receiptNo || "") : "";
      let fDeposit = isFirstRow ? (parseFloat(payload.depositAmount) || 0) : "";
      let fReqId = isFirstRow ? clientRequestId : "";
      let fPreOrderNo = isFirstRow ? sanitizeSheetText_(payload.preOrderNo || "") : "";
      let fPickupDate = isFirstRow ? sanitizeSheetText_(payload.pickupDate || "") : "";

      orderRows.push([
        orderId, now, actualChannel, actualBranch, fCustName, fContact,
        fEmail, fIdCard, fCodeHand,
        item.SKU, itemName, qty, itemPrice,
        fPromo, fResStatus, fBkStaff, fBkPhone,
        fInterests, fRemark, rowTotal, "Pending", fReceiptNo, fDeposit, fReqId, fPreOrderNo, fPickupDate, activeCampaign
      ]);
      
      isFirstRow = false; 

      // Product Group ของสินค้าหมวดของแถมตามชื่อ (ค่าในช่องของแถมของ GiftMappings ใช้ Product Group ได้ — ดู giftInList)
      const giftGroupOf = (nameLower) => {
        if (groupIdx === -1) return '';
        for (let i = 1; i < prodData.length; i++) {
          const cat = catIdx > -1 ? (prodData[i][catIdx] || '').toString() : '';
          if (cat.indexOf('ของแถม') !== -1 && (prodData[i][nameIdx] || '').toString().trim().toLowerCase() === nameLower) return (prodData[i][groupIdx] || '').toString().trim().toLowerCase();
        }
        return '';
      };
      // ค่าในรายการตรงกับของแถม: * หรือ เป็นส่วนหนึ่งของชื่อ หรือ = Product Group ทั้งคำ — กฎเดียวกับ pos.giftMatch ฝั่ง client
      const giftInList = (list, nameLower) => {
        if (list.includes('*')) return true;
        if (list.some(v => v !== '*' && nameLower.includes(v))) return true;
        // ชื่อกลุ่มที่มีจุลภาคในตัว (เช่น POWERBANK 10,000MAH) ถูกแยกเป็นหลายคำตอนอ่านค่า — เทียบเป็นลำดับคำที่ติดกัน
        const gt = giftGroupOf(nameLower).split(',').map(v => v.trim()).filter(Boolean);
        return gt.length > 0 && list.some((_, i) => gt.every((x, j) => list[i + j] === x));
      };
      const processGift = (giftObj) => {
        if(giftObj && giftObj.name) {
          const giftName = giftObj.name.toString().trim();
          const giftNameLower = giftName.toLowerCase();
          const giftAllowed = giftInList(allowedGifts.brand, giftNameLower) || giftInList(allowedGifts.channel, giftNameLower);
          if (!giftAllowed) throw new Error("Gift is not allowed for this product/channel: " + giftName);
          const gQty = Number(giftObj.qty);
          if (!Number.isInteger(gQty) || gQty < 1) throw new Error("จำนวนของแถมไม่ถูกต้อง: " + giftName);
          let giftSku = "GIFT";
          let giftHasStock = false;
          let giftFound = false;
          for(let i=1; i<prodData.length; i++) {
            if(prodData[i][nameIdx] == giftName) {
              // giftAllowed ด้านบนเช็คแค่ว่าชื่อ "มี" keyword จาก GiftMappings เป็น substring — ไม่ได้จำกัดว่าต้องเป็นสินค้าหมวดของแถมจริง
              // ถ้าไม่เช็ค Category ตรงนี้ด้วย payload ที่ปลอม giftObj.name เป็นชื่อสินค้าราคาเต็มที่บังเอิญมี keyword ปนอยู่ (เช่น "เคส")
              // จะได้สินค้านั้นไปฟรีพร้อมตัดสต๊อกจริง — ต้องเป็นสินค้าหมวด "ของแถม..." เท่านั้นถึงจะนับเป็นของแถมได้
              const giftRowCat = catIdx > -1 ? (prodData[i][catIdx] || '').toString().trim() : '';
              if (giftRowCat.indexOf('ของแถม') === -1) continue;
              giftFound = true;
              giftSku = prodData[i][skuIdx];
              let currentStock = parseInt(prodData[i][stockIdx] || 0);
              if(currentStock >= gQty) {
                prodData[i][stockIdx] = currentStock - gQty;
                giftHasStock = true;
              }
              break;
            }
          }
          if (!giftFound) throw new Error("Gift product was not found: " + giftName);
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
            "", (giftHasStock ? "" : "รอสต๊อกของแถม"), 0, "Pending", "", "", "", "", "", activeCampaign
          ]);
        }
      };

      // ของแถมช่องทางเลือกได้ชุดเดียว (ชุดที่ 1/2/3) ต่อสินค้า 1 รายการ — ต้องมีอย่างน้อยหนึ่งชุดที่ครอบคลุมของแถมช่องทางทุกชิ้นที่ส่งมา
      // ของแถมในช่อง brandGifts ต้องอยู่ในรายการ Brand Gifts เท่านั้น ไม่งั้นย้ายของแถมช่องทางอีกชุดมาใส่ช่องนี้เพื่อเลี่ยงกฎได้
      const giftNamesOf = (arr) => (Array.isArray(arr) ? arr : []).filter(g => g && g.name).map(g => g.name.toString().trim().toLowerCase());
      giftNamesOf(item.brandGifts).forEach(n => { if (!giftInList(allowedGifts.brand, n)) throw new Error("Gift is not allowed for this product/channel: " + n); });
      const chGiftNames = giftNamesOf(item.channelGifts);
      if (chGiftNames.length > 0 && chGiftNames.every(n => giftInList(allowedGifts.channel, n)) &&
          !allowedGifts.channelSets.some(set => set.length > 0 && chGiftNames.every(n => giftInList(set, n)))) {
        throw new Error("ของแถมช่องทางเลือกได้เพียงชุดเดียว (ชุดที่ 1, 2 หรือ 3) ต่อสินค้า 1 รายการ");
      }

      if(item.brandGifts && Array.isArray(item.brandGifts)) {
         item.brandGifts.forEach(g => processGift(g));
      }
      if(item.channelGifts && Array.isArray(item.channelGifts)) {
         item.channelGifts.forEach(g => processGift(g));
      }
    });
    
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
      // สะสมยอดใช้ต่อชื่อโปรโมชั่น — กัน client ส่งชื่อโปรเดิมซ้ำหลายแถวแล้วแต่ละแถวผ่านเพดานแยกกันเป็นเอกเทศ (เพดานจริงต้องนับรวมต่อโปรหนึ่งชื่อ)
      const promoUsed = {};
      // โค้ดคูปอง (ชื่อส่วนลดขึ้นต้นด้วย COUPON:) — ตรวจกับชีต Coupons ฝั่ง server ทุกครั้ง และนับการใช้งานหลังบันทึกออเดอร์สำเร็จ
      const couponRows = getTableDataAsJson_(ss.getSheetByName("Coupons"), true);
      var couponCodesUsed = [];
      discountsList.forEach(d => {
        let val = parseFloat(d.value || 0);
        if (!(val > 0)) return;
        const dName = (d.name || '').toString().trim();
        if (dName.indexOf('Auto Bundle') > -1) {
          autoBundleUsed += val;
          if (autoBundleUsed > maxAutoTotal + 0.01) throw new Error("ส่วนลด Auto Bundle ไม่ตรงกับเงื่อนไขโปรโมชั่นของระบบ");
        } else if (dName.indexOf('COUPON:') === 0) {
          const cCode = dName.substring(7).trim();
          if (couponCodesUsed.indexOf(cCode.toUpperCase()) > -1) throw new Error("ใช้โค้ดคูปองซ้ำในออเดอร์เดียวกันไม่ได้: " + cCode);
          const goodsTotalC = Object.keys(catTotals).reduce((s, k) => s + catTotals[k], 0);
          const ev = evaluateCoupon_(couponRows, cCode, goodsTotalC);
          if (!ev.ok) throw new Error(ev.message);
          if (val > ev.discount + 0.01) throw new Error("มูลค่าส่วนลดเกินที่คูปองกำหนด: " + cCode);
          couponCodesUsed.push(cCode.toUpperCase());
        } else {
          const promo = promoList.find(p => (p['Promo Name'] || '').toString().trim() === dName && ['เปิด', 'open', 'active', 'on', 'true'].includes((p.Status || '').toString().trim().toLowerCase()));
          if (!promo) throw new Error("ไม่พบโปรโมชั่นส่วนลด หรือโปรโมชั่นถูกปิดใช้งาน: " + dName);
          // รองรับค่าที่มีสัญลักษณ์ เช่น "฿500", "10%", "1,000 บาท" ให้ตรงกับที่หน้า POS อ่านได้
          const promoVal = parseFloat((promo.Value || 0).toString().replace(/[^\d.\-]/g, '')) || 0;
          // โปร Percent: เพดานส่วนลด = pct% ของยอดสินค้ารวมในออเดอร์ (ราคาจากชีต) — Fixed: เพดาน = Value ตรงๆ
          const promoType = /percent|%/i.test((promo['Discount Type'] || '').toString()) ? 'Percent' : 'Fixed';
          const goodsTotal = Object.keys(catTotals).reduce((s, k) => s + catTotals[k], 0);
          const maxVal = promoType === 'Percent' ? (goodsTotal * promoVal) / 100 : promoVal;
          promoUsed[dName] = (promoUsed[dName] || 0) + val;
          if (promoUsed[dName] > maxVal + 0.01) throw new Error("มูลค่าส่วนลดเกินที่โปรโมชั่นกำหนด: " + dName);
        }
        orderRows.push([
          orderId, now, actualChannel, actualBranch, "", "",
          "", "", "",
          "DISCOUNT", sanitizeSheetText_(dName), 1, -val,
          "", "", "", "",
          "", "", -val, "Pending", "", "", "", "", "", activeCampaign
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
    try {
    if (orderRows.length > 0) {
      const orderStartRow = orderSheet.getLastRow() + 1;
      // บังคับ format '@' ที่ ORDER_TEXT_COLS_ กัน Sheets ตีความเบอร์/เลขบัตรเป็นตัวเลข (เลข 0 นำหน้าหาย)
      ORDER_TEXT_COLS_.forEach(col => {
        const ci = orderHeaders.indexOf(col);
        if (ci > -1) orderSheet.getRange(orderStartRow, ci + 1, orderRows.length, 1).setNumberFormat('@');
      });
      skuAsText_(orderSheet, orderRows, orderStartRow, orderHeaders.indexOf('SKU'));
      orderSheet.getRange(orderStartRow, 1, orderRows.length, orderRows[0].length).setValues(orderRows);
    }
    } catch (orderWriteErr) {
      if (stockBackup) {
        try {
          prodSheet.getRange(2, stockIdx + 1, stockBackup.length, 1).setValues(stockBackup);
          clearTableCache_("Products");
        } catch (restoreErr) {
          try { logAudit_(secureUser.Username, "CHECKOUT_ERROR", "Order " + orderId + " was not saved AND stock could not be restored - check Products stock by hand: " + restoreErr); } catch (e3) {}
        }
      }
      throw orderWriteErr;
    }
    if (invRows.length > 0) {
      try {
        const invStart = invSheet.getLastRow() + 1; skuAsText_(invSheet, invRows, invStart, 2); invSheet.getRange(invStart, 1, invRows.length, invRows[0].length).setValues(invRows);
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
    try {
      sendCheckoutWebhookNotification_(ss, orderId, actualChannel, actualBranch, payload, orderRows, prodData, skuIdx, nameIdx, stockIdx);
    } catch (whErr) {}
    return { status: 'success', orderId: orderId };
  } catch(e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// 5. ระบบส่งแจ้งเตือนออเดอร์ใหม่ + แจ้งเตือนสต๊อกใกล้หมด (Low Stock Alert) ผ่าน Webhook / LINE Messaging / Discord / Google Chat
function sendCheckoutWebhookNotification_(ss, orderId, channel, branch, payload, orderRows, prodData, skuIdx, nameIdx, stockIdx) {
  const settings = getKeyValueSettings_(ss);
  const webhookUrl = (settings.WebhookUrl || settings.LineWebhookUrl || '').toString().trim();
  if (!webhookUrl || !/^https:\/\//i.test(webhookUrl)) return;

  const lowThreshold = parseInt(settings.LowStockThreshold || '5', 10) || 5;
  const custName = (payload.customer && payload.customer.name) ? payload.customer.name : '-';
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
  const webhookUrl = (settings.WebhookUrl || settings.LineWebhookUrl || '').toString().trim();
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
      const ts = o.Timestamp ? new Date(o.Timestamp) : null;
      if (!ts || isNaN(ts.getTime())) return;
      if (Utilities.formatDate(ts, "Asia/Bangkok", "yyyy-MM-dd") !== todayKey) return;
      if (o.OrderID) orderIds[o.OrderID] = true;
      netTotal += parseFloat(o['Row Total'] || 0) || 0;
      const sku = (o.SKU || '').toString().trim();
      if (sku && sku !== 'DISCOUNT' && (parseFloat(o['Unit Price'] || 0) || 0) > 0) {
        qtyTotal += parseInt(o.Qty || 0, 10) || 0;
      }
    });

    const lowStock = [];
    products.forEach(p => {
      if (!statusOn_(p.Status)) return;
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
  orderData.balanceDue = Math.max(0, orderData.netTotal - orderData.deposit);
  orderData.history = getOrderStatusHistory_(ss, orderData.orderId, false);

  return { status: 'success', order: orderData };
}

// 6. ระบบแก้ไขราคา/ราคาเดิม/สต๊อกแบบกลุ่มด่วน (Bulk Quick Price & Stock Editor สำหรับ Admin)
// ===== นำเข้าสินค้าจาก CSV (Admin) =====
// payload.rows = แถวที่ client แปลงจาก CSV (คีย์ = ชื่อหัวคอลัมน์ตรงกับปุ่ม Export ของ Products); dryRun=true คืนรายงานโดยไม่เขียนชีต
// เพิ่ม SKU ใหม่เท่านั้น — SKU ที่มีอยู่แล้ว (ในระบบหรือซ้ำในไฟล์) ถูกข้ามและรายงาน ไม่เขียนทับข้อมูลเดิม; ตรวจทุกแถวฝั่งนี้ซ้ำเสมอ (ไม่เชื่อผล dryRun/client)
// Product Name สร้างจาก Model+Color เสมอ (กฎเดียวกับ saveProductGroup_); รุ่นที่มีอยู่แล้ว/ซ้ำในไฟล์ใช้ฟิลด์ร่วม (ราคา ความจุ ฯลฯ) ของแถวแรก
// รูปแบบที่ Excel/Sheets ใช้แสดงเลขยาว (เช่น 8.65E+13, 1E+13) — ตัวเลขเดิมสูญหายไปแล้ว ห้ามรับเป็นรหัส
function isSciNotation_(v) { return /^[0-9]+(\.[0-9]+)?E\+[0-9]+$/i.test((v === null || v === undefined ? '' : v).toString().trim()); }
var PRODUCT_IMPORT_MAX_ROWS_ = 1000;
var PRODUCT_IMPORT_REPORT_CAP_ = 200;
var PRODUCT_IMPORT_SHARED_FIELDS_ = ['Marketing Model', 'Product Group', 'Capacity', 'Price', 'Original Price', 'Unit', 'Category', 'Channel', 'Image URL'].concat(PRODUCT_SPEC_COLS_);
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

// คอลัมน์ของสินค้าเดิมที่แก้ผ่านการนำเข้าได้ — ไม่มี Stock (อาจทับยอดที่เพิ่งถูกจอง ใช้หน้าแก้ราคา/สต๊อกด่วน) และเปลี่ยน Model ไม่ได้
var PRODUCT_IMPORT_UPDATE_COLS_ = PRODUCT_IMPORT_SHARED_FIELDS_.concat(['Color', 'Status', PRODUCT_LAUNCH_COL_]);
function importProducts_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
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
        } else {
          differs = importTextDiffers_(v, from);
          // ปุ่ม Export CSV แปลง Marketing Model เป็นตัวใหญ่เฉพาะตัวแรกของคำ — ไฟล์ที่ส่งออกแล้วนำกลับมาต้องไม่ถูกนับว่าเปลี่ยน
          if (h === 'Marketing Model' && cellText_(v).toLowerCase() === from.toLowerCase()) differs = false;
        }
        if (differs) { vals[h] = v; diffs.push({ col: h, from: from, to: v.toString() }); }
      }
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

      let shared = sharedByModel[model];
      if (shared) {
        const filePrice = num(get('Price'));
        if (get('Price') !== '' && !isNaN(filePrice) && filePrice !== Number(shared['Price'])) { warningCount = note(warnings, warningCount, { line: line, sku: sku, reason: 'ราคาในไฟล์ต่างจากรุ่น ' + model + ' ที่มีอยู่ — ใช้ราคาของรุ่นเดิม' }); }
        if (launch !== '' && launch !== bannerDateStr_(shared['Launch Date'])) { warningCount = note(warnings, warningCount, { line: line, sku: sku, reason: 'วันเปิดตัวในไฟล์ต่างจากรุ่นเดิม — ใช้ค่าของรุ่นเดิม (' + (bannerDateStr_(shared['Launch Date']) || 'ไม่ระบุ') + ')' }); }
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
        if (!PRODUCT_SPEC_COLS_.some(c => (shared[c] || '').toString().trim() !== '')) {
          const auto = inferDefaultProductSpecs_(shared);
          PRODUCT_SPEC_COLS_.forEach(c => { shared[c] = auto[c] || ''; });
        }
        sharedByModel[model] = shared; // แถวถัดไปของรุ่นเดียวกันในไฟล์ใช้ฟิลด์ร่วมนี้
      }

      const color = sanitizeSheetText_(get('Color'));
      const rowObj = Object.assign({}, shared, { 'SKU': sku, 'Model': model, 'Color': color, 'Stock': Number(stockStr), 'Status': status, 'Product Name': sanitizeSheetText_(buildAutoProductName_(model, color)) });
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
      writeImportEdits_(sheet, headers, edits, [PRODUCT_LAUNCH_COL_]);
      clearTableCache_("Products");
      logAudit_(secureUser.Username, "IMPORT_PRODUCTS", "Updated " + edits.length + " SKU(s) from import: " + edits.slice(0, 10).map(e => cellText_(data[e.row - 1][skuIdx])).join(','));
    }
    if (!dryRun && outRows.length > 0) {
      const startRow = sheet.getLastRow() + 1;
      // SKU/Model เป็นข้อความเสมอ — ไม่ให้ Sheets ตีความรหัสตัวเลขยาวเป็นตัวเลข (ปัดเป็น 8.65E+13 / เสียความแม่นยำเกิน 15 หลัก)
      [skuIdx, modelIdx, headers.indexOf(PRODUCT_LAUNCH_COL_)].forEach(ci => { if (ci !== -1) sheet.getRange(startRow, ci + 1, outRows.length, 1).setNumberFormat('@'); });
      skuAsText_(sheet, outRows, startRow, headers.indexOf('SKU'));
      sheet.getRange(startRow, 1, outRows.length, headers.length).setValues(outRows);
      clearTableCache_("Products");
      logAudit_(secureUser.Username, "IMPORT_PRODUCTS", "Imported " + outRows.length + " SKU(s) from CSV (skipped " + skippedCount + ", rejected " + errorCount + ")");
    }
    return { status: 'success', dryRun: dryRun, total: rowsIn.length, created: outRows.length, update: update, updated: edits.length, changes: changes, sameCount: sameCount, stockIgnored: stockIgnored, skippedCount: skippedCount, errorCount: errorCount, warningCount: warningCount, skipped: skipped, errors: errors, warnings: warnings };
  } catch (e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// ===== นำเข้า CSV: Branches / Channels / Members (Admin) =====
// payload = { table, rows, dryRun } — กติกาเดียวกับนำเข้าสินค้า: เพิ่มรายการใหม่เท่านั้น (ID ซ้ำ = ข้ามและรายงาน ไม่เขียนทับ), ตรวจทุกแถวฝั่งนี้ซ้ำเสมอ, dryRun ไม่เขียนชีต
// Members: รหัสผ่านถูกแฮชที่นี่เสมอ (ว่าง = สุ่มให้แล้วคืน generatedPasswords ครั้งเดียวเฉพาะรอบเขียนจริง — ห้ามลง AuditLog/ข้อความสรุป); Username ซ้ำเทียบแบบไม่สนตัวพิมพ์
var IMPORT_RECORD_TABLES_ = tableMap_(d => d.importCsv, d => Object.assign({ idField: d.id, textCols: [d.id], free: d.free }, d.importCsv));
var IMPORT_MEMBER_ROLES_ = ROLES_ALL_;

// ค่าที่มาจาก Excel: ="123" (สูตรบังคับเป็นข้อความ) หรือมี ' นำหน้าตัวเลข (text marker) — ถอดออกให้เหลือค่าจริง
function importCell_(r, k) {
  let v = (r && typeof r === 'object' && r[k] !== undefined && r[k] !== null) ? r[k].toString().trim() : '';
  const wrapped = /^=\s*"(.*)"$/.exec(v);
  if (wrapped) v = wrapped[1].trim(); else if (/^'\d/.test(v)) v = v.slice(1).trim();
  return v;
}

function importRecords_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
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
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function bulkUpdateProducts_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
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
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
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
    ids.forEach(id => {
      // อ่านตำแหน่งแถวใหม่ทุกใบ — ใบก่อนหน้าไม่ได้เพิ่ม/ลบแถว แต่ผู้ใช้อื่นอาจลบแถวระหว่างรอบได้
      const col = sheet.getRange(1, idCol + 1, sheet.getLastRow(), 1).getValues();
      let rowIdx = 0;
      for (let i = 1; i < col.length; i++) { if ((col[i][0] || '').toString().trim() === id) { rowIdx = i + 1; break; } }
      if (!rowIdx) { failed.push({ orderId: id, message: "ไม่พบใบจองนี้" }); return; }
      const current = (sheet.getRange(rowIdx, stCol + 1).getValue() || 'Pending').toString().trim();
      if (current === status) { unchanged.push(id); return; }
      const r = updateFullOrder_({ "_rowIndex": rowIdx, "Order Status": status }, secureUser, ss, { statusOnly: true });
      if (r && r.status === 'success') updated.push(id);
      else failed.push({ orderId: id, message: ((r && r.message) || 'ไม่สำเร็จ').toString().replace(/^Error:\s*/, '') });
    });
    return { status: 'success', updated: updated, unchanged: unchanged, failed: failed };
  } catch (e) {
    return { status: 'error', message: e.toString().replace(/^Error:\s*/, '') };
  }
}

// opts.statusOnly = เรียกจาก setOrderStatus_ (เปลี่ยนสถานะอย่างเดียว) — ทางเดียวที่ Sales เข้ามาได้; UPDATE_FULL_ORDER ไม่ส่ง opts
function updateFullOrder_(dataObj, secureUser, ss, opts) {
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const salesStatusOnly = secureUser.Role === 'Sales' && !!(opts && opts.statusOnly);
    if (secureUser.Role === 'Sales' && !salesStatusOnly) throw new Error("พนักงานขาย (Sales) ไม่มีสิทธิ์แก้ไขออเดอร์");

    const orderSheet = ss.getSheetByName("Orders"); 
    const prodSheet = ss.getSheetByName("Products"); 
    const invSheet = ss.getSheetByName("InventoryLog"); 
    const now = new Date().toLocaleString("en-US", {timeZone: "Asia/Bangkok"});
    
    let rowIdx = parseInt(dataObj._rowIndex); 
    if (!rowIdx) throw new Error("ไม่พบตำแหน่งข้อมูล");
    
    const oHeaders = orderSheet.getRange(1, 1, 1, orderSheet.getLastColumn()).getValues()[0].map(h => h.toString().trim());
    // ฟอร์มแก้ไขส่งเลขที่ใบจอง + SKU เดิมมาด้วย (_orig) — แถวเลื่อนเพราะมีคนลบใบจองอื่น ต้องหาแถวใหม่ ไม่เขียนทับใบของคนอื่น
    if (dataObj._orig && typeof dataObj._orig === 'object') {
      const oRows = orderSheet.getLastRow(), colOf = n => orderSheet.getRange(1, oHeaders.indexOf(n) + 1, oRows, 1).getDisplayValues();
      const oIds = colOf("OrderID"), oSkus = colOf("SKU"), wId = cellText_(dataObj._orig.id), wSku = cellText_(dataObj._orig.sku);
      rowIdx = locateRow_(oRows, rowIdx, i => wId !== '' && cellText_(oIds[i][0]) === wId && cellText_(oSkus[i][0]) === wSku);
    }
    const oldDataRow = orderSheet.getRange(rowIdx, 1, 1, orderSheet.getLastColumn()).getValues()[0];
    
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
    
    let newStatus = dataObj["Order Status"] || oldDataRow[oHeaders.indexOf("Order Status")];
    // Order Status/Reservation Status เป็นค่าจาก <select> ที่ควบคุมชุดค่าตายตัว — ไม่อยู่ใน FREE_TEXT_COLS_ (ห้าม sanitize ทับ ดู comment บรรทัดล่าง)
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
          if (prodData[i][pSkuIdx] == oldSkuVal) {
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
          if (prodData[i][pSkuIdx] == newSkuVal) {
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
    
    matchingRows.forEach(item => {
      let r = item.rowIndex;
      let rData = item.rowData;
      
      let oldSkuVal = rData[oHeaders.indexOf("SKU")];
      let oldQtyVal = parseInt(rData[oHeaders.indexOf("Qty")] || 0);
      let oldStatusVal = rData[oHeaders.indexOf("Order Status")];
      let branchVal = rData[oHeaders.indexOf("Branch Code")];
      let oldRemarkVal = rData[oHeaders.indexOf("Remark")];
      
      let newSkuVal, newQtyVal, newStatusVal;
      let newRowData = [];
      
      if (r === rowIdx) {
        newSkuVal = dataObj["SKU"] || oldSkuVal;
        // Qty = 0 เป็นค่าที่ตั้งใจได้ — ห้ามใช้ || ที่ทำให้ 0 ตกกลับไปเป็นค่าเดิม
        newQtyVal = dataObj["Qty"] !== undefined ? parseInt(dataObj["Qty"], 10) : oldQtyVal;
        if (!Number.isInteger(newQtyVal) || newQtyVal < 0) throw new Error("จำนวน (Qty) ไม่ถูกต้อง");
        newStatusVal = newStatus;

        // Row Total คำนวณฝั่ง server เสมอ (qty × unit price) — ไม่รับค่าจาก client
        let unitPrice = parseFloat((rData[oHeaders.indexOf("Unit Price")] || 0).toString().replace(/,/g, '')) || 0;
        if (newSkuVal && newSkuVal !== 'DISCOUNT') {
          let priceFound = false;
          for (let p = 1; p < prodData.length; p++) {
            if (prodData[p][pSkuIdx] == newSkuVal) {
              unitPrice = parseFloat((prodData[p][pHeaders.indexOf("Price")] || 0).toString().replace(/,/g, '')) || 0;
              priceFound = true;
              break;
            }
          }
          if (!priceFound) throw new Error("ไม่พบสินค้า SKU สำหรับแก้ไข: " + newSkuVal);
        }
        dataObj["Row Total"] = newQtyVal * unitPrice;
        // เขียนค่า Qty ที่ validate/parseInt แล้วกลับเข้า sheet เสมอ — ห้ามปล่อย dataObj["Qty"] ดิบ (เช่น "5.5") ผ่านไปตรงๆ
        // ไม่งั้น Qty ที่เก็บจริงจะไม่ตรงกับ newQtyVal ที่ใช้คำนวณ Row Total ด้านบน ทำให้สองคอลัมน์ไม่สอดคล้องกัน
        dataObj["Qty"] = newQtyVal;

        // Deposit เป็นคอลัมน์ตัวเลข (ไม่อยู่ใน FREE_TEXT_COLS_ ด้านล่าง จึงไม่ผ่าน sanitizeSheetText_) แต่ก็ไม่เคย validate มาก่อน
        // เหมือน Qty ด้านบน — payload ดิบส่งสตริง/formula เข้าคอลัมน์ตัวเลขนี้ตรงๆ ได้ ถ้าไม่ parse+เช็คก่อน
        if (dataObj["Deposit"] !== undefined) {
          const depositVal = parseFloat(dataObj["Deposit"].toString().replace(/,/g, ''));
          if (isNaN(depositVal) || depositVal < 0) throw new Error("จำนวนเงินมัดจำไม่ถูกต้อง");
          dataObj["Deposit"] = depositVal;
        }

        // กัน formula injection บนฟิลด์ข้อความอิสระที่ user พิมพ์เอง — ห้ามครอบคอลัมน์ตัวเลข/ควบคุม (Row Total, Qty, Order Status ฯลฯ)
        // ไม่งั้นค่าตัวเลขจะกลายเป็นสตริงและพังการรวมยอด/สถานะ
        // Receipt No เป็นข้อความอิสระเหมือนกัน (sanitize แล้วตอนสร้างออเดอร์ใน processCheckout_) — เดิมหลุดจากลิสต์นี้ตอนแก้ไขออเดอร์
        const FREE_TEXT_COLS_ = ["Customer Name", "Contact Number", "Email", "ID Card_Passport", "Code Handraiser", "Promo", "Staff", "Booking Phone", "Customer Interests", "Remark", "Receipt No", "Pre Order No", "Pickup Date"];
        oHeaders.forEach(h => {
          if (dataObj[h] !== undefined && h !== "_rowIndex") {
            newRowData.push(FREE_TEXT_COLS_.includes(h) ? sanitizeSheetText_(dataObj[h]) : dataObj[h]);
          } else {
            newRowData.push(rData[oHeaders.indexOf(h)]);
          }
        });
      } else {
        newSkuVal = oldSkuVal;
        newQtyVal = oldQtyVal;
        newStatusVal = newStatus;
        
        oHeaders.forEach(h => {
          if (h === "Order Status") {
            newRowData.push(newStatus);
          } else {
            newRowData.push(rData[oHeaders.indexOf(h)]);
          }
        });
      }
      
      adjustStockAndLog(oldStatusVal, newStatusVal, oldSkuVal, newSkuVal, oldQtyVal, newQtyVal, branchVal, oldRemarkVal);
      orderUpdates.push({row: r, data: newRowData});
    });
    
    let newStocks = [];
    for (let i = 1; i < prodData.length; i++) {
       newStocks.push([prodData[i][pStockIdx]]);
    }
    if (newStocks.length > 0) {
      prodSheet.getRange(2, pStockIdx + 1, newStocks.length, 1).setValues(newStocks);
      // สต๊อกเปลี่ยนแล้วต้องเคลียร์ cache — ไม่งั้น POS เห็นสต๊อกเก่าได้ถึง 6 ชม.
      clearTableCache_("Products");
    }
    if (invRows.length > 0) {
      { const invStart = invSheet.getLastRow() + 1; skuAsText_(invSheet, invRows, invStart, 2); invSheet.getRange(invStart, 1, invRows.length, invRows[0].length).setValues(invRows); }
    }
    // (7.1) บังคับ format '@' ที่ ORDER_TEXT_COLS_ ก่อนเขียน กันเลข 0 นำหน้าเบอร์/เลขบัตรหาย
    const piiColIdx = ORDER_TEXT_COLS_.map(h => oHeaders.indexOf(h)).filter(i => i > -1);
    orderUpdates.forEach(update => {
      piiColIdx.forEach(ci => orderSheet.getRange(update.row, ci + 1).setNumberFormat('@'));
      skuAsText_(orderSheet, [update.data], update.row, oHeaders.indexOf('SKU'));
      orderSheet.getRange(update.row, 1, 1, update.data.length).setValues([update.data]);
    });
    
    logAudit_(secureUser.Username, "EDIT_ORDER", "Edited Order Bill: " + orderId + " (Status: " + newStatus + ")");
    const prevOrderStatus = matchingRows.length ? (matchingRows[0].rowData[oHeaders.indexOf("Order Status")] || 'Pending').toString().trim() : '';
    if (prevOrderStatus !== (newStatus || '').toString().trim()) logOrderStatus_(ss, orderId, prevOrderStatus, newStatus.toString().trim(), secureUser.Username);
    return { status: 'success' };
  } catch(e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// ===== ความปลอดภัยของข้อมูล (2026-12-23) =====
// ตารางที่ SAVE_RECORD / DELETE_RECORD แตะได้ + คอลัมน์รหัส (มาจากทะเบียนเสมอ ไม่เชื่อ idField ของ client)
var RECORD_TABLES_ = tableMap_(d => d.edit, d => d.id);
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
function cellText_(v) { return (v === null || v === undefined ? '' : v).toString().trim(); }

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
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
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
      const role = (dataObj.Role || '').toString().trim();
      const rIdx = headers.indexOf("Role");
      const prevRole = (rowIndex > -1 && rIdx > -1) ? data[rowIndex - 1][rIdx].toString().trim() : null;
      if (role !== prevRole && IMPORT_MEMBER_ROLES_.indexOf(role) === -1) throw new Error("บทบาทต้องเป็น Admin, Manager หรือ Sales");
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
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// พอร์ตมาจากโปรเจกต์ f8 (ฟีเจอร์ "เพิ่ม/แก้ไขสินค้าแบบหลาย SKU", 2026-09-19) — ปรับให้เข้ากับ f9:
// ผ่าน sanitizeSheetText_ ทุกฟิลด์ข้อความอิสระ (f8 ต้นทางยังไม่มีจุดนี้ ตามคอนเวนชัน SAVE_RECORD_FREE_TEXT_COLS_ ของ f9 เอง)
// และไม่แตะ Category options ของ f9 (6 หมวด รวม สมาร์ทวอทช์/หูฟัง ซึ่ง f8 ยังไม่มี) — ฟังก์ชันนี้ไม่ hardcode รายการหมวดหมู่อยู่แล้ว จึงใช้ได้ตรงๆ
const PRODUCT_GROUP_FREE_TEXT_FIELDS_ = ['Model', 'Marketing Model', 'Product Group', 'Capacity', 'Unit', 'Image URL'].concat(PRODUCT_SPEC_COLS_);

function buildAutoProductName_(model, color) {
  return [model, color].map(s => (s || '').toString().trim()).filter(Boolean).join(' ');
}

function saveProductGroup_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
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
      const hasSubmittedSpecs = PRODUCT_SPEC_COLS_.some(col => (sharedForRows[col] || '').toString().trim() !== '');
      if (!hasSubmittedSpecs) {
        const autoSpecs = inferDefaultProductSpecs_(sharedForRows);
        PRODUCT_SPEC_COLS_.forEach(col => { sharedForRows[col] = autoSpecs[col] || ''; });
      }
      PRODUCT_GROUP_FREE_TEXT_FIELDS_.forEach(f => { sharedForRows[f] = sanitizeSheetText_((sharedForRows[f] || '').toString().trim()); });
    }

    // วันเปิดตัว: append เข้า Model เดิมคงค่าของแถวเดิม; สินค้าใหม่ใช้ค่าจากฟอร์ม ว่างให้ = วันนี้ (ขึ้นป้าย NEW อัตโนมัติ)
    if (isAppend) sharedForRows[PRODUCT_LAUNCH_COL_] = bannerDateStr_(sharedForRows[PRODUCT_LAUNCH_COL_]);
    else sharedForRows[PRODUCT_LAUNCH_COL_] = launchDateClean_(sharedForRows[PRODUCT_LAUNCH_COL_]) || todayThai_();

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
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// แก้ไขสินค้าเดิมทั้งกลุ่ม (ทุก SKU ของ Model เดียวกัน) ในคำขอเดียว — คู่กับ saveProductGroup_ ด้านบน
// ลบแถวเดิมทั้งหมดของ originalModel แล้วเขียนชุด SKU ใหม่ทั้งหมดแทน (เพิ่ม/ลบ/แก้ SKU ได้อิสระในหน้าเดียว)
// ห้ามเปลี่ยนชื่อ Model ผ่านฟังก์ชันนี้ (ฟอร์มฝั่ง client ล็อกฟิลด์ Model ไว้แล้ว แต่ตรวจซ้ำฝั่ง server) — กัน SKU เดิมหลุดกลุ่ม/ชนกับ Model อื่นโดยไม่ตั้งใจ
function updateProductGroup_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");

    const originalModel = (payload.originalModel || '').toString().trim();
    if (!originalModel) throw new Error("ไม่พบ Model ที่จะแก้ไข");

    const shared = payload.shared || {};
    // เทียบ Model ที่ client ส่งมากับของเดิมก่อน sanitize เสมอ (ฟอร์มฝั่ง client ล็อกฟิลด์นี้ไว้ ค่าที่ส่งมาควรตรงเป๊ะกับของเดิม) — sanitize อาจเติม ' นำหน้าทำให้เทียบตรงๆ ผิดพลาดได้
    const submittedModel = (shared['Model'] || '').toString().trim();
    if (submittedModel && submittedModel !== originalModel) throw new Error("ไม่สามารถเปลี่ยนชื่อ Model ผ่านฟอร์มแก้ไขนี้ได้");

    const hasSubmittedSpecsUpd = PRODUCT_SPEC_COLS_.some(col => (shared[col] || '').toString().trim() !== '');
    if (!hasSubmittedSpecsUpd) {
      const autoSpecsUpd = inferDefaultProductSpecs_(Object.assign({}, shared, { 'Model': originalModel }));
      PRODUCT_SPEC_COLS_.forEach(col => { shared[col] = autoSpecsUpd[col] || ''; });
    }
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
      shared[PRODUCT_LAUNCH_COL_] = (ldIdx0 !== -1 && firstRow0) ? bannerDateStr_(firstRow0[ldIdx0]) : '';
    }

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

      const stock = parseInt(v.stock, 10);
      if (!Number.isInteger(stock) || stock < 0) throw new Error("สต๊อกของ SKU " + sku + " ไม่ถูกต้อง");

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

    return { status: 'success', model: originalModel, skuCount: newRows.length };
  } catch(e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// ลบหลายรายการพร้อมกัน (Admin) — ตารางและคอลัมน์ ID มาจากตารางกำหนดฝั่งนี้เท่านั้น (ไม่เชื่อ idField จาก client)
// ลบแถวแรกที่ ID ตรงของแต่ละค่า (เหมือน deleteRecord_ ทีละรายการ); ID ที่ไม่พบรายงานใน notFound; ไม่ลบบัญชีของตัวเอง
var BULK_DELETE_TABLES_ = tableMap_(d => d.bulkDelete, d => ({ idField: d.id }));
var BULK_DELETE_MAX_ = 200;
function deleteRecords_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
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
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// เปิด/ปิด หลายรายการพร้อมกัน (Admin) — เฉพาะตารางที่มีคอลัมน์ Status จริง; คอลัมน์ ID มาจากตารางฝั่งนี้ ไม่เชื่อ client
var BULK_STATUS_TABLES_ = tableMap_(d => d.bulkStatus, d => ({ idField: d.id }));
function bulkSetStatus_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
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
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// ===== รีเซ็ตรหัสผ่านฉุกเฉิน (เจ้าของโปรเจกต์ Apps Script เท่านั้น) =====
// ใช้เมื่อลืมรหัสผ่านและไม่มี Admin คนอื่น: ตั้ง Script Properties 3 ค่า (Project Settings → Script properties)
//   MPOS_RESET_ENABLE = true, MPOS_RESET_USERNAME = <username>, MPOS_RESET_PASSWORD = <รหัสใหม่ อย่างน้อย 8 ตัว>
// แล้วรันฟังก์ชันนี้จาก Apps Script editor (Run) — ฟังก์ชันล้างค่าทั้ง 3 ตัวทุกครั้งที่ทำงาน (สำเร็จหรือไม่ก็ตาม) ไม่ทิ้งรหัสผ่านไว้
// ไม่มี property MPOS_RESET_ENABLE = true จะไม่ทำอะไรเลย (ฟังก์ชันนี้ถูกเรียกจากหน้าเว็บได้ในทางเทคนิค จึงต้องมีประตูนี้); ไม่คืนรหัสผ่านในผลลัพธ์
function resetMemberPasswordFromProperties() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('MPOS_RESET_ENABLE') !== 'true') throw new Error('ไม่ได้เปิดใช้งาน: ตั้ง Script property MPOS_RESET_ENABLE = true ก่อน (ดูคอมเมนต์ของฟังก์ชัน)');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const username = (props.getProperty('MPOS_RESET_USERNAME') || '').toString().trim();
    const password = (props.getProperty('MPOS_RESET_PASSWORD') || '').toString();
    if (!username) throw new Error('ไม่ได้ตั้ง MPOS_RESET_USERNAME');
    if (password.length < 8 || password.length > 100) throw new Error('MPOS_RESET_PASSWORD ต้องยาว 8-100 ตัวอักษร');
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName('Members');
    if (!sheet || sheet.getLastRow() < 2) throw new Error('ไม่พบชีต Members หรือยังไม่มีสมาชิก');
    const data = sheet.getDataRange().getDisplayValues();
    const headers = data[0].map(h => h.toString().trim());
    const uCol = headers.indexOf('Username'), pCol = headers.indexOf('Password');
    if (uCol === -1 || pCol === -1) throw new Error('โครงสร้างชีต Members ไม่ถูกต้อง');
    let row = -1;
    for (let i = 1; i < data.length; i++) { if ((data[i][uCol] || '').toString().trim() === username) { row = i + 1; break; } }
    if (row === -1) throw new Error("ไม่พบ Username '" + username + "' ในชีต Members (ตัวพิมพ์เล็ก/ใหญ่ต้องตรง)");
    sheet.getRange(row, pCol + 1).setNumberFormat('@').setValue(hashPassword_(password));
    CacheService.getScriptCache().remove('LOGIN_FAIL_' + username); // ปลดล็อกการล็อกอินผิดเกินกำหนดของ user นี้
    logAudit_('SCRIPT_OWNER', 'RESET_PASSWORD', "Password reset for '" + username + "' via script properties");
    return "รีเซ็ตรหัสผ่านของ '" + username + "' แล้ว — ล็อกอินด้วยรหัสใหม่ได้ทันที (แนะนำให้เปลี่ยนรหัสอีกครั้งหลังเข้าระบบ)";
  } finally {
    ['MPOS_RESET_ENABLE', 'MPOS_RESET_USERNAME', 'MPOS_RESET_PASSWORD'].forEach(function(k) { props.deleteProperty(k); });
    lock.releaseLock();
  }
}

function deleteRecord_(tableName, idValue, secureUser, ss, confirmed) {
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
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
          if (secureUser.Role === 'Sales' || secureUser.Role === 'Manager') return { status: 'error', message: 'ไม่มีสิทธิ์ลบรายการออเดอร์' };
        
        const prodSheet = ss.getSheetByName("Products");
        const invSheet = ss.getSheetByName("InventoryLog");
        const now = new Date().toLocaleString("en-US", {timeZone: "Asia/Bangkok"});
        const prodData = prodSheet.getDataRange().getValues();
        const pSkuIdx = prodData[0].indexOf("SKU");
        const pStockIdx = prodData[0].indexOf("Stock");

        const skuIdx = data[0].indexOf("SKU");
        const qtyIdx = data[0].indexOf("Qty");
        const statusIdx = data[0].indexOf("Order Status");
        const branchIdx = data[0].indexOf("Branch Code");
        const remarkIdx = data[0].indexOf("Remark");
        
        let deletedCount = 0;
        let invRows = [];
        
        for (let i = data.length - 1; i >= 1; i--) {
          if (data[i][idIndex] == idValue) {
            let rowStatus = data[i][statusIdx];
            let rowSku = data[i][skuIdx];
            let rowQty = parseInt(data[i][qtyIdx] || 0);
            let rowBranch = data[i][branchIdx];
            
            // ของแถมที่ตอน checkout สต๊อกไม่พอ (processGift) ไม่เคยตัดสต๊อกจริง — ต้องเช็คจาก marker "รอสต๊อกของแถม" ที่ Remark ของแถวนั้นโดยตรง
            // ไม่ใช่เดาจากสต๊อกปัจจุบัน (currentStock < rowQty) เพราะสต๊อกอาจถูกเติม/ตัดจากรายการอื่นไปแล้วหลัง checkout ทำให้เดาผิดทั้งสองทาง
            let shouldRestore = rowStatus !== 'Cancelled' && rowSku && rowSku !== 'DISCOUNT'
              && !(remarkIdx > -1 && (data[i][remarkIdx] || '').toString().trim() === 'รอสต๊อกของแถม');
            if (shouldRestore) {
              for (let p = 1; p < prodData.length; p++) {
                if (prodData[p][pSkuIdx] == rowSku) {
                  prodData[p][pStockIdx] = parseInt(prodData[p][pStockIdx] || 0) + rowQty;
                  invRows.push([generateId_('INV'), now, rowSku, "DELETE (REVERT)", rowQty, rowBranch, secureUser.Username]);
                  break;
                }
              }
            }
            
            sheet.deleteRow(i + 1);
            deletedCount++;
          }
        }
        
        if (deletedCount > 0) {
          let newStocks = [];
          for (let p = 1; p < prodData.length; p++) {
             newStocks.push([prodData[p][pStockIdx]]);
          }
          if (newStocks.length > 0) {
            prodSheet.getRange(2, pStockIdx + 1, newStocks.length, 1).setValues(newStocks);
            // สต๊อกเปลี่ยนแล้วต้องเคลียร์ cache — ไม่งั้น POS เห็นสต๊อกเก่าได้ถึง 6 ชม.
            clearTableCache_("Products");
          }
          if (invRows.length > 0) {
            { const invStart = invSheet.getLastRow() + 1; skuAsText_(invSheet, invRows, invStart, 2); invSheet.getRange(invStart, 1, invRows.length, invRows[0].length).setValues(invRows); }
          }
          logAudit_(secureUser.Username, "DELETE_ORDER", "Deleted Order ID: " + idValue + " (" + deletedCount + " rows)");
          return { status: 'success' };
        }
      } else {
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
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function getSettingsList_(ss) {
  const bannersSheet = ensureSheet_(ss, "UI_Banners"); // ชีตเสริม — สร้างตอน Admin เปิดหน้าแบนเนอร์/ตั้งค่าครั้งแรก
  const settingsSheet = ss.getSheetByName("Settings");
  if (bannersSheet) migrateStatusColumn_(bannersSheet, 'Status'); // ค่าเก่า Active → เปิด (Admin เปิดหน้าแบนเนอร์)
  if (!bannersSheet) return { status: 'error', message: 'UI_Banners sheet not found. Please click Auto Setup to initialize new database structure.' };
  
  ensureBannerColumns_(bannersSheet);
  const heroBanners = [];
  const promoGrids = [];
  const popupBanners = [];
  let loginBg = "";

  const data = bannersSheet.getDataRange().getValues();
  for(let i=1; i<data.length; i++) {
    const rIdx = i + 1;
    const type = data[i][1];
    const url = data[i][2];
    const status = data[i][3];
    const targetLink = data[i][4] ? data[i][4].toString().trim() : "";
    const details = data[i][5] ? data[i][5].toString().trim() : "";
    const title = data[i][6] ? data[i][6].toString().trim() : "";
    const buttonText = data[i][7] ? data[i][7].toString().trim() : "";
    const startDate = bannerDateStr_(data[i][8]);
    const endDate = bannerDateStr_(data[i][9]);
    const sched = { startDate: startDate, endDate: endDate, schedule: bannerScheduleState_(startDate, endDate) };

    if (status !== 'Deleted' && url && url.toString().trim() !== "") {
      if (type === 'loginbg') loginBg = url.toString().trim();
      else if (type === 'herobanner') heroBanners.push(Object.assign({ rowIndex: rIdx, id: data[i][0] ? data[i][0].toString().trim() : '', url: url.toString().trim(), targetLink: targetLink, details: details, title: title }, sched));
      else if (type === 'promogrid') promoGrids.push(Object.assign({ rowIndex: rIdx, id: data[i][0] ? data[i][0].toString().trim() : '', url: url.toString().trim(), targetLink: targetLink, details: details }, sched));
      else if (type === 'popupbanner') popupBanners.push(Object.assign({ rowIndex: rIdx, id: data[i][0] ? data[i][0].toString().trim() : '', url: url.toString().trim(), targetLink: targetLink, details: details, title: title, buttonText: buttonText }, sched));
    }
  }
  
  return {
    status: 'success',
    data: {
      loginBg: loginBg,
      heroBanners: heroBanners,
      promoGrids: promoGrids,
      popupBanners: popupBanners,
      keyValueSettings: getKeyValueSettings_(ss)
    }
  };
}

// ===== ตั้งค่าระบบ (Settings sheet): allowlist คีย์ + กฎตรวจค่า บังคับฝั่ง server เสมอ (หน้าเว็บตรวจแค่เพื่อ UX) =====
// คีย์ที่เป็นความลับ/ใช้ฝั่ง server เท่านั้น: ห้ามส่งให้ role อื่นผ่าน GET_ALL_DATA และห้ามลง AuditLog เป็นข้อความธรรมดา
// (Admin ยังอ่านค่าจริงได้จาก GET_SETTINGS_LIST เพื่อแสดงในหน้าตั้งค่า) — คีย์ใหม่ที่ชื่อมี webhook/secret/token/password/apikey ถูกซ่อนให้อัตโนมัติ
var SETTING_SECRET_KEY_RE_ = /webhook|secret|token|password|passwd|api[_-]?key|private/i;
var SETTING_SERVER_ONLY_KEYS_ = ['DriveFolderId'];
var BANNER_TYPES_ = ['loginbg', 'herobanner', 'promogrid', 'popupbanner'];

function isSecretSettingKey_(k) { return SETTING_SECRET_KEY_RE_.test(String(k)); }
function publicSettings_(settings) {
  const out = {};
  Object.keys(settings || {}).forEach(k => {
    if (!isSecretSettingKey_(k) && SETTING_SERVER_ONLY_KEYS_.indexOf(k) === -1) out[k] = settings[k];
  });
  return out;
}
function redactSettingsForAudit_(settings) {
  const out = {};
  Object.keys(settings || {}).forEach(k => { out[k] = (isSecretSettingKey_(k) && settings[k]) ? '[redacted]' : settings[k]; });
  return out;
}

// คีย์ที่แก้ได้ผ่าน SAVE_SETTINGS_ITEM(bookingsettings) — คีย์อื่นถูกปฏิเสธ (กันเขียนคีย์มั่ว/ทับคีย์ภายในระบบ)
var SETTING_RULES_ = {
  SystemName:            { label: 'ชื่อเว็บแอป', required: true, max: 80 },
  Currency:              { label: 'สกุลเงิน', max: 10 },
  ReserveStart:          { label: 'วันเริ่มจอง', type: 'datetime', required: true },
  ReserveEnd:            { label: 'วันสิ้นสุดการจอง', type: 'datetime', required: true },
  FlashCampaignTitle:    { label: 'ชื่อแคมเปญ', max: 120 },
  CampaignName:          { label: 'รหัส/ชื่อแคมเปญปัจจุบัน', max: 80 },
  LowStockThreshold:     { label: 'เกณฑ์เตือนสต๊อกต่ำ', type: 'int', required: true, min: 0, max: 9999 },
  WebhookUrl:            { label: 'Webhook URL', type: 'https', max: 500 },
  LineWebhookUrl:        { label: 'LINE Webhook URL', type: 'https', max: 500 },
  DriveFolderId:         { label: 'Drive Folder ID', type: 'drive', max: 300 },
  LogoUrl:               { label: 'โลโก้เว็บแอป', type: 'url', max: 500 },
  InvoiceLogoUrl:        { label: 'โลโก้ใบเสนอราคา', type: 'url', max: 500 },
  ApproverSignatureUrl:  { label: 'ลายเซ็นผู้อนุมัติ', type: 'url', max: 500 },
  InvoiceCompanyName:    { label: 'ชื่อบริษัท', max: 120 },
  InvoiceCompanyAddress: { label: 'ที่อยู่บริษัท', max: 400 },
  InvoiceCompanyEmail:   { label: 'อีเมลบริษัท', type: 'email', max: 120 },
  // เลขประจำตัวผู้เสียภาษี 13 หลัก (owner 2026-12-20: แสดงท้ายหน้าเว็บ) — เก็บเป็นตัวเลขล้วน เว้นว่างได้
  InvoiceCompanyTaxId:   { label: 'เลขประจำตัวผู้เสียภาษี', type: 'taxid', max: 30 },
  ApproverName:          { label: 'ชื่อผู้อนุมัติ', max: 120 },
  ContactPhone:          { label: 'เบอร์โทร', type: 'phone' },
  ContactLine:           { label: 'LINE', type: 'line', max: 120 },
  ContactHours:          { label: 'เวลาทำการ', max: 120 },
  FaviconUrl:            { label: 'ไอคอนเว็บ (Favicon)', type: 'https', max: 500 },
  // ข้อความที่ลูกค้าอ่านจากลิงก์ท้ายหน้าเว็บและตอนยืนยันการจอง — เว้นว่าง = หน้าเว็บใช้ข้อความมาตรฐาน (window.app.POLICY_DEFAULTS)
  PolicyBooking:         { label: 'เงื่อนไขการจอง', max: 6000 },
  PolicyPrivacy:         { label: 'นโยบายความเป็นส่วนตัว', max: 6000 },
  // หน้าช่วยเหลือท้ายหน้าเว็บ — เว้นว่าง = ใช้ข้อความมาตรฐานฝั่ง client (window.app.POLICY_DEFAULTS)
  HelpHowTo:             { label: 'วิธีการจอง', max: 6000 },
  HelpFaq:               { label: 'คำถามที่พบบ่อย', max: 6000 }
};

// คืนค่าที่ผ่านการตรวจ/ทำให้เป็นมาตรฐานแล้ว หรือ throw Error ข้อความไทย — current = ค่าที่เก็บอยู่ในชีต (ถ้าไม่เปลี่ยนจากเดิมจะไม่ตรวจซ้ำ
// กันค่าเก่าในระบบจริงที่เก่ากว่ากติกานี้ ทำให้บันทึกช่องอื่นไม่ได้)
function validateSettingValue_(key, raw, current) {
  const rule = SETTING_RULES_[key];
  let v = (raw === null || raw === undefined) ? '' : String(raw).trim();
  if (current !== undefined && v === String(current).trim()) return v;
  const label = rule.label || key;
  if (rule.required && v === '') throw new Error(label + ' ห้ามเว้นว่าง');
  if (rule.max && v.length > rule.max) throw new Error(label + ' ยาวเกินไป (สูงสุด ' + rule.max + ' ตัวอักษร)');
  if (v === '') return v;
  switch (rule.type) {
    case 'datetime':
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(v) || isNaN(new Date(v).getTime())) throw new Error(label + ' รูปแบบวันเวลาไม่ถูกต้อง');
      break;
    case 'int':
      if (!/^\d{1,6}$/.test(v) || parseInt(v, 10) < rule.min || parseInt(v, 10) > rule.max) throw new Error(label + ' ต้องเป็นจำนวนเต็ม ' + rule.min + '–' + rule.max);
      break;
    case 'https':
      if (!/^https:\/\/[^\s<>"']+$/i.test(v)) throw new Error(label + ' ต้องเป็นลิงก์ที่ขึ้นต้นด้วย https://');
      break;
    case 'url':
      if (!/^https?:\/\/[^\s<>"']+$/i.test(v)) throw new Error(label + ' ต้องเป็นลิงก์ http(s)');
      break;
    case 'email':
      if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v)) throw new Error(label + ' รูปแบบอีเมลไม่ถูกต้อง');
      break;
    case 'phone':
      if (!/^[0-9+\-\s().#,]{5,40}$/.test(v)) throw new Error(label + ' ใช้ได้เฉพาะตัวเลข เว้นวรรค และเครื่องหมาย + - ( ) . # ,');
      break;
    case 'taxid':
      v = v.replace(/[\s-]/g, '');
      if (!/^\d{13}$/.test(v)) throw new Error(label + ' ต้องเป็นตัวเลข 13 หลัก');
      break;
    case 'line':
      if (!(/^https:\/\/[^\s<>"']+$/i.test(v) || /^@?[A-Za-z0-9._-]{2,60}$/.test(v))) throw new Error(label + ' ใส่ LINE ID หรือลิงก์ https:// เท่านั้น');
      break;
    case 'drive': {
      const idMatch = v.match(/folders\/([a-zA-Z0-9_-]+)/);
      if (idMatch && idMatch[1]) v = idMatch[1];
      if (!/^[a-zA-Z0-9_-]{10,100}$/.test(v)) throw new Error(label + ' ไม่ถูกต้อง');
      try {
        DriveApp.getFolderById(v);
      } catch (e) {
        throw new Error("Drive Folder ID ที่ตั้งค่าไว้ไม่ถูกต้อง หรือบัญชีนี้ไม่มีสิทธิ์เข้าถึงโฟลเดอร์นั้น");
      }
      break;
    }
  }
  return v;
}

// ช่องของแบนเนอร์ (UI_Banners): ลิงก์ต้องเป็น http(s) (หรือ #เส้นทางภายใน) — กัน javascript: ที่จะกลายเป็น href คลิกได้บนหน้าร้าน
function validateBannerFields_(f) {
  const lim = (v, max, label) => { if (v.length > max) throw new Error(label + ' ยาวเกินไป (สูงสุด ' + max + ' ตัวอักษร)'); };
  lim(f.url, 1000, 'ลิงก์รูป'); lim(f.targetLink, 1000, 'ลิงก์ปลายทาง'); lim(f.details, 500, 'คำอธิบาย'); lim(f.title, 120, 'หัวข้อ'); lim(f.buttonText, 40, 'ข้อความปุ่ม');
  [['startDate', 'วันที่เริ่มแสดง'], ['endDate', 'วันที่สิ้นสุด']].forEach(p => { if (f[p[0]] && !bannerDateValid_(f[p[0]])) throw new Error(p[1] + 'ไม่ถูกต้อง (ต้องเป็นวันที่จริงรูปแบบ ปปปป-ดด-วว)'); });
  if (f.startDate && f.endDate && f.startDate > f.endDate) throw new Error('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มแสดง');
  if (f.url && !/^https?:\/\/[^\s<>"']+$/i.test(f.url)) throw new Error('ลิงก์รูปต้องขึ้นต้นด้วย http:// หรือ https://');
  if (f.targetLink && !(/^https?:\/\/[^\s<>"']+$/i.test(f.targetLink) || /^#[A-Za-z0-9_-]{1,40}$/.test(f.targetLink))) throw new Error('ลิงก์ปลายทางต้องขึ้นต้นด้วย http:// หรือ https:// (หรือ #ชื่อหน้า)');
}

function saveSettingsItem_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (secureUser.Role !== 'Admin') throw new Error("ไม่มีสิทธิ์แก้ไขตั้งค่าระบบ");
    payload = payload || {};
    const type = payload.type;
    if (type !== 'bookingsettings' && BANNER_TYPES_.indexOf(type) === -1) throw new Error("ประเภทการตั้งค่าไม่ถูกต้อง");

    if (type === 'bookingsettings') {
      const sheet = ss.getSheetByName("Settings");
      if (!sheet) throw new Error("Settings sheet not found");
      const settings = payload.settings;
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error("รูปแบบข้อมูลตั้งค่าไม่ถูกต้อง");
      const keys = Object.keys(settings);
      if (keys.length === 0 || keys.length > 30) throw new Error("จำนวนรายการตั้งค่าไม่ถูกต้อง");
      const data = sheet.getDataRange().getValues();
      const current = {};
      for (let i = 1; i < data.length; i++) {
        const k = (data[i][0] === null || data[i][0] === undefined) ? '' : data[i][0].toString().trim();
        if (k) current[k] = (data[i][1] === null || data[i][1] === undefined) ? '' : data[i][1].toString();
      }

      // ตรวจทุกคีย์ก่อนเขียนจริง — คีย์ใดไม่ผ่านจะไม่มีคีย์ใดถูกบันทึกเลย (ไม่ให้เขียนค้างครึ่งๆ กลางๆ)
      const clean = {};
      keys.forEach(key => {
        if (!Object.prototype.hasOwnProperty.call(SETTING_RULES_, key)) throw new Error("ไม่รู้จักคีย์ตั้งค่า: " + String(key).slice(0, 40));
        clean[key] = validateSettingValue_(key, settings[key], current[key]);
      });
      const effStart = clean.ReserveStart !== undefined ? clean.ReserveStart : current.ReserveStart;
      const effEnd = clean.ReserveEnd !== undefined ? clean.ReserveEnd : current.ReserveEnd;
      if (effStart && effEnd) {
        const ds = new Date(effStart), de = new Date(effEnd);
        if (!isNaN(ds.getTime()) && !isNaN(de.getTime()) && ds.getTime() >= de.getTime()) throw new Error("วันเวลาเริ่มจองต้องมาก่อนวันเวลาสิ้นสุดการจอง");
      }

      Object.keys(clean).forEach(key => {
        // กัน formula injection (rule 24) — path นี้เป็น key-value generic ครอบข้อความอิสระที่ Admin พิมพ์เอง
        // phone/line ผ่าน whitelist อักขระแล้ว และเซลล์ถูกบังคับเป็นข้อความ (@) — ไม่ต้องเติม ' หน้าค่าที่ขึ้นต้น + หรือ @ (ไม่งั้น "'@mystore" ถูกเก็บจริงในชีต)
        const val = (SETTING_RULES_[key].type === 'phone' || SETTING_RULES_[key].type === 'line') ? clean[key] : sanitizeSheetText_(clean[key]);
        let found = false;
        for (let i = 1; i < data.length; i++) {
          if (data[i][0] === key) {
            // บังคับ cell เป็น plain text ก่อนเขียน — ไม่งั้น Sheets แปลง "2026-06-01T00:00" เป็น Date
            // แล้วอ่านกลับได้ format ที่ input datetime-local ไม่รับ (ช่องตั้งค่าแสดงค่าว่าง)
            const cell = sheet.getRange(i + 1, 2);
            cell.setNumberFormat('@');
            cell.setValue(val);
            found = true;
            break;
          }
        }
        if (!found) {
          const newRow = sheet.getLastRow() + 1;
          // Remark map ตาม key — path นี้เป็น key-value generic ไม่ได้มีแค่ค่าจองแล้ว
          const remarkMap = { ReserveStart: 'วันเริ่มจองสินค้า', ReserveEnd: 'วันสิ้นสุดจองสินค้า', FlashCampaignTitle: 'ข้อความแคมเปญบนแถบ Pre Booking หน้าร้าน', LowStockThreshold: 'เกณฑ์แจ้งเตือนสต๊อกใกล้หมด (ชิ้น)', WebhookUrl: 'Webhook URL แจ้งเตือนเมื่อมีใบจองใหม่หรือสต๊อกใกล้หมด', DriveFolderId: 'โฟลเดอร์ Drive เก็บรูปอัปโหลด', SystemName: 'ชื่อเว็บแอป (แสดงบนแท็บเบราว์เซอร์/หน้า login/เมนู — ใช้ตอนนำไปสำเนาใช้กับร้าน/แบรนด์อื่น)', LogoUrl: 'โลโก้เว็บแอป (แสดงหน้า login/แถบเมนู/ส่วนท้าย)', InvoiceCompanyName: 'ชื่อบริษัท (ใบเสนอราคา/ใบแจ้งหนี้)', InvoiceCompanyAddress: 'ที่อยู่บริษัท (ใบเสนอราคา/ใบแจ้งหนี้)', InvoiceCompanyEmail: 'อีเมลติดต่อ (ใบเสนอราคา/ใบแจ้งหนี้)', InvoiceLogoUrl: 'โลโก้บริษัท (ใบเสนอราคา/ใบแจ้งหนี้)', ApproverSignatureUrl: 'รูปลายเซ็นผู้อนุมัติ (ประทับเมื่ออนุมัติใบเสนอราคา/ใบแจ้งหนี้)', ApproverName: 'ชื่อผู้อนุมัติ (ประทับเมื่ออนุมัติใบเสนอราคา/ใบแจ้งหนี้)' };
          sheet.getRange(newRow, 2).setNumberFormat('@');
          sheet.getRange(newRow, 1, 1, 3).setValues([[key, val, remarkMap[key] || key]]);
        }
      });
      // AuditLog: ค่าที่เป็นความลับ (Webhook ฯลฯ) ถูกแทนด้วย [redacted]
      logAudit_(secureUser.Username, "SETTING_UPDATE", "Updated Booking Settings: " + JSON.stringify(redactSettingsForAudit_(clean)));
      return { status: 'success' };
    }

    // กัน formula injection (rule 24) — banner url/targetLink/details/title/buttonText เป็นข้อความอิสระที่ Admin พิมพ์
    const rawFields = {
      url: payload.url ? payload.url.toString().trim() : "",
      targetLink: payload.targetLink ? payload.targetLink.toString().trim() : "",
      details: payload.details ? payload.details.toString().trim() : "",
      title: payload.title ? payload.title.toString().trim() : "",
      buttonText: payload.buttonText ? payload.buttonText.toString().trim() : "",
      // ตั้งเวลาแสดง (yyyy-MM-dd) — ตรวจรูปแบบ/วันที่จริง/ลำดับใน validateBannerFields_ (ไม่ผ่าน sanitizeSheetText_ เพราะเป็นค่าที่ผ่าน regex เท่านั้น)
      startDate: payload.startDate ? payload.startDate.toString().trim() : "",
      endDate: payload.endDate ? payload.endDate.toString().trim() : ""
    };
    validateBannerFields_(rawFields);
    const url = sanitizeSheetText_(rawFields.url);
    const targetLink = sanitizeSheetText_(rawFields.targetLink);
    const details = sanitizeSheetText_(rawFields.details);
    // Title/Button Text — ใช้เฉพาะ popupbanner เท่านั้น แต่รับ/sanitize ทุก type เพื่อให้ path เดียวกัน
    const title = sanitizeSheetText_(rawFields.title);
    const buttonText = sanitizeSheetText_(rawFields.buttonText);
    const rowIndex = payload.rowIndex;
    const bannersSheet = ensureSheet_(ss, "UI_Banners");
    ensureBannerColumns_(bannersSheet);

    if (type === 'loginbg') {
      const data = bannersSheet.getDataRange().getValues();
      let found = false;
      for (let i = 1; i < data.length; i++) {
        if (data[i][1] === 'loginbg') {
          bannersSheet.getRange(i + 1, 3).setValue(url);
          bannersSheet.getRange(i + 1, 4).setValue('เปิด');
          found = true;
          break;
        }
      }
      if (!found) {
        bannersSheet.appendRow([generateId_('BAN'), 'loginbg', url, 'เปิด', '']);
      }
      logAudit_(secureUser.Username, "SETTING_UPDATE", "Updated Login BG: " + url);
      return { status: 'success' };
    }

    if (rowIndex) {
      // กัน rowIndex เพี้ยน (ค้างจาก UI เก่า/แถวถูกลบไปแล้ว) เขียนทับ header หรือแถวนอกชีต
      const ri = parseInt(rowIndex, 10);
      if (!Number.isInteger(ri) || ri < 2 || ri > bannersSheet.getLastRow()) throw new Error("ตำแหน่งแถวไม่ถูกต้อง กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง");
      // ยืนยันว่าแถวนี้ยังเป็นแบนเนอร์ใบเดิม (ID + type ตรงกัน) — ถ้ามี Admin อีกคนลบ/แทรกแถวไปก่อน เลขแถวจะเลื่อน
      // และการเขียนทับจะไปโดนแบนเนอร์ใบอื่น (ตอนลบมีเช็คนี้อยู่แล้ว ตอนแก้เดิมไม่มี)
      const head = bannersSheet.getRange(ri, 1, 1, 2).getValues()[0];
      const idAtRow = (head[0] === null || head[0] === undefined) ? '' : head[0].toString().trim();
      const typeAtRow = (head[1] === null || head[1] === undefined) ? '' : head[1].toString().trim();
      const bid = payload.bannerId ? payload.bannerId.toString().trim() : '';
      if (typeAtRow !== type || (idAtRow && idAtRow !== bid)) throw new Error("ข้อมูลแบนเนอร์เปลี่ยนไปแล้ว (อาจมีผู้ดูแลคนอื่นแก้ไข/ลบ) กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง");
      bannersSheet.getRange(ri, 3).setValue(url);
      bannersSheet.getRange(ri, 4).setValue('เปิด');
      bannersSheet.getRange(ri, 5).setValue(targetLink);
      bannersSheet.getRange(ri, 6).setValue(details);
      bannersSheet.getRange(ri, 7).setValue(title);
      bannersSheet.getRange(ri, 8).setValue(buttonText);
      writeBannerDates_(bannersSheet, ri, rawFields.startDate, rawFields.endDate);
      logAudit_(secureUser.Username, "SETTING_UPDATE", "Updated Setting " + type + " at row " + ri + ": " + url);
    } else {
      bannersSheet.appendRow([generateId_('BAN'), type, url, 'เปิด', targetLink, details, title, buttonText]);
      writeBannerDates_(bannersSheet, bannersSheet.getLastRow(), rawFields.startDate, rawFields.endDate);
      logAudit_(secureUser.Username, "SETTING_INSERT", "Added Setting " + type + ": " + url);
    }
    return { status: 'success' };
  } catch(e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// ทำให้ไฟล์เปิดผ่านลิงก์ได้ (อย่างน้อย VIEW): ลองตั้ง ANYONE_WITH_LINK/VIEW ตรง ๆ ก่อน
// ถ้าโฟลเดอร์ปลายทางถูกแชร์ลิงก์แบบกว้างกว่าอยู่แล้ว (เช่น ANYONE_WITH_LINK/EDIT) ไฟล์ใหม่จะสืบทอดสิทธิ์นั้นมา
// และการ setSharing เป็น VIEW = การ "ลดสิทธิ์ inherited" ซึ่ง Drive ปฏิเสธด้วย Exception
// "ไม่ได้รับอนุญาตให้เข้าถึง: DriveApp" ที่ชวนเข้าใจผิด ทั้งที่ไฟล์เข้าถึงผ่านลิงก์ได้แล้ว
// (root cause ของบั๊ก 2026-07-08 กับโฟลเดอร์ "รูปสินค้า") — จึงเช็คสิทธิ์ effective แทนการเชื่อ error
function ensureLinkViewable_(file) {
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return true;
  } catch (e) {
    try {
      const acc = file.getSharingAccess();
      return (acc === DriveApp.Access.ANYONE_WITH_LINK || acc === DriveApp.Access.ANYONE) &&
             file.getSharingPermission() !== DriveApp.Permission.NONE;
    } catch (e2) {
      return false;
    }
  }
}

// ชนิดรูปที่อัปโหลดได้ (ไม่มี svg — svg ใส่สคริปต์ได้) และนามสกุลที่จะใช้ตั้งชื่อไฟล์
var UPLOAD_IMAGE_TYPES_ = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
function imageBytesMatch_(bytes, mimeType) {
  if (!bytes || bytes.length < 12) return false;
  const b = i => (bytes[i] < 0 ? bytes[i] + 256 : bytes[i]);
  const is = (at, arr) => arr.every((v, k) => b(at + k) === v);
  if (mimeType === 'image/jpeg') return is(0, [0xFF, 0xD8, 0xFF]);
  if (mimeType === 'image/png') return is(0, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  if (mimeType === 'image/gif') return is(0, [0x47, 0x49, 0x46, 0x38]);
  if (mimeType === 'image/webp') return is(0, [0x52, 0x49, 0x46, 0x46]) && is(8, [0x57, 0x45, 0x42, 0x50]);
  return false;
}

function uploadImage_(payload, secureUser, ss) {
  if (secureUser.Role !== 'Admin') throw new Error("ไม่มีสิทธิ์อัปโหลดรูป (Admin only)");

  let mimeType = (payload.mimeType || '').toString().trim().toLowerCase();
  if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
  if (!Object.prototype.hasOwnProperty.call(UPLOAD_IMAGE_TYPES_, mimeType)) throw new Error("ไฟล์ต้องเป็นรูปภาพ jpg, png, webp หรือ gif เท่านั้น");

  const base64Data = (payload.base64Data || '').toString();
  if (!base64Data) throw new Error("ไม่พบข้อมูลไฟล์รูป");
  const approxBytes = Math.floor(base64Data.length * 3 / 4);
  if (approxBytes > 5 * 1024 * 1024) throw new Error("ไฟล์รูปใหญ่เกินไป (จำกัดไม่เกิน 5MB ต่อไฟล์)");

  const rawName = (payload.fileName || 'image').toString();
  const dotIdx = rawName.lastIndexOf('.');
  const baseName = (dotIdx > 0 ? rawName.slice(0, dotIdx) : rawName).replace(/[^a-zA-Z0-9._-]/g, '_');
  // นามสกุลไฟล์มาจากชนิดที่ตรวจแล้ว ไม่ใช่จากชื่อที่หน้าเว็บส่งมา (กันชื่อ .svg / .html)
  const fileName = (baseName || 'image').slice(0, 80) + '_' + new Date().getTime() + UPLOAD_IMAGE_TYPES_[mimeType];
  // เนื้อไฟล์ต้องเป็นรูปชนิดนั้นจริง (ดูไบต์ต้นไฟล์) — ตรวจก่อนแตะ Drive
  let imageBytes;
  try { imageBytes = Utilities.base64Decode(base64Data); } catch (decErr) { throw new Error("ข้อมูลไฟล์รูปไม่ถูกต้อง"); }
  if (!imageBytesMatch_(imageBytes, mimeType)) throw new Error("เนื้อไฟล์ไม่ใช่รูปภาพชนิด " + UPLOAD_IMAGE_TYPES_[mimeType].slice(1) + " (ไฟล์เสียหาย หรือชนิดไฟล์ไม่ตรง)");

  const settings = getKeyValueSettings_(ss);
  const driveFolderId = (settings.DriveFolderId || '').toString().trim();
  let folder;
  if (driveFolderId) {
    try {
      folder = DriveApp.getFolderById(driveFolderId);
    } catch (e) {
      throw new Error("Drive Folder ID ที่ตั้งค่าไว้ไม่ถูกต้อง หรือบัญชีนี้ไม่มีสิทธิ์เข้าถึงโฟลเดอร์ (ตรวจที่ ตั้งค่าระบบ → ฐานข้อมูล)");
    }
  } else {
    const folders = DriveApp.getFoldersByName("MPOS Product Images");
    folder = folders.hasNext() ? folders.next() : DriveApp.createFolder("MPOS Product Images");
  }

  const blob = Utilities.newBlob(imageBytes, mimeType, fileName);
  const file = folder.createFile(blob);

  // Drive มีดีเลย์สั้น ๆ หลังสร้างไฟล์ก่อนที่การเปลี่ยนสิทธิ์แชร์จะสำเร็จ (eventual consistency) — ลองซ้ำ 1 ครั้งกันพลาด
  let sharingOk = false;
  for (let attempt = 0; attempt < 2 && !sharingOk; attempt++) {
    if (attempt > 0) Utilities.sleep(800);
    sharingOk = ensureLinkViewable_(file);
  }
  if (!sharingOk) {
    // ลบไฟล์ทิ้งแทนที่จะปล่อยให้ค้างอยู่ด้วยสิทธิ์แชร์ที่ไม่ปลอดภัย/ไม่รู้สถานะ — ให้ Admin อัปโหลดใหม่แทน
    try { file.setTrashed(true); } catch (e2) {}
    throw new Error("อัปโหลดรูปสำเร็จแต่ตั้งค่าการแชร์ลิงก์ไม่สำเร็จ กรุณาลองอัปโหลดใหม่อีกครั้ง");
  }

  logAudit_(secureUser.Username, "UPLOAD_IMAGE", "Uploaded image: " + fileName);

  return { status: 'success', url: 'https://drive.google.com/uc?export=view&id=' + file.getId() };
}

// ===== ใบเสนอราคา/ใบแจ้งหนี้ (Invoices) — เก็บลงชีต + workflow อนุมัติ (2026-07-11) =====
// หนึ่งเอกสาร = หนึ่งแถว; รายการสินค้าเก็บเป็น JSON ใน "Items JSON" (เอกสารอิสระ ไม่ผูกกับ Orders/Stock)
// สถานะ: "รออนุมัติ" → "อนุมัติแล้ว" (Admin/Manager กดอนุมัติ; เอกสารที่อนุมัติแล้วแก้ไข/ลบไม่ได้ ยกเว้น Admin ลบได้)
// ลำดับคอลัมน์ Orders ตามชีวิตจริง (setupDatabase ใช้สร้างชีตใหม่ + processCheckout_ ใช้ตรวจว่าชีตเดิมไม่ถูกสลับคอลัมน์)
// orderRows.push() ทั้ง 3 จุดใน processCheckout_ เป็น array ตำแหน่งตรงตัว (ไม่ได้ map ด้วยชื่อ header) — ถ้าคอลัมน์ในชีตจริงสลับตำแหน่งไปจากนี้
// (เช่น มีคนแทรก/ย้ายคอลัมน์ใน Sheets UI ตรงๆ) ข้อมูลจะเขียนผิดคอลัมน์แบบเงียบๆ จึงต้องเช็คก่อนเขียนทุกครั้ง ดู rule ที่เกี่ยวข้องใน CLAUDE.md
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

var ORDERS_HEADERS_ = [
  "OrderID", "Timestamp", "Channel", "Branch Code", "Customer Name", "Contact Number", "Email", "ID Card_Passport", "Code Handraiser",
  "SKU", "Product Name", "Qty", "Unit Price", "Promo", "Reservation Status", "Staff", "Booking Phone",
  "Customer Interests", "Remark", "Row Total", "Order Status", "Receipt No", "Deposit", "Client Request ID", "Pre Order No", "Pickup Date", "Campaign"
];

// คอลัมน์ Orders ที่ต้องเป็น text cell ('@') ก่อนเขียน — ไม่งั้น Sheets แปลงเบอร์/เลขบัตรเป็นตัวเลขและเลข 0 นำหน้าหาย
// (Booking Phone เพิ่ม 2026-12-19: พบ 79 ใบจองบนชีตจริงที่เบอร์พนักงานหาย 0) — ใช้ทั้งตอน checkout และ updateFullOrder_
var ORDER_TEXT_COLS_ = ["Contact Number", "ID Card_Passport", "Booking Phone"];

var INVOICES_HEADERS_ = [
  "Invoice ID", "Invoice No", "Type", "Invoice Date",
  "Customer Name", "Customer Address", "Customer Phone", "Customer Email", "Customer TaxID",
  "Job Name", "Payment Terms", "Items JSON", "Remarks",
  "VAT Enabled", "WHT Percent", "Sub Total", "VAT", "WHT", "Net Total",
  "Company Name", "Company Address", "Company Email", "Logo Url",
  "Status", "Requested By", "Requested At", "Approved By", "Approved At"
];

function getOrCreateInvoicesSheet_(ss) {
  let sheet = ss.getSheetByName("Invoices");
  if (!sheet) {
    sheet = ss.insertSheet("Invoices");
    sheet.getRange(1, 1, 1, INVOICES_HEADERS_.length).setValues([INVOICES_HEADERS_]).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getInvoices_(secureUser, ss) {
  const sheet = getOrCreateInvoicesSheet_(ss);
  let rows = getTableDataAsJson_(sheet);
  if (!['Admin', 'Manager'].includes(secureUser.Role)) {
    rows = rows.filter(r => r['Requested By'] === secureUser.Username);
  }
  return { status: 'success', data: rows };
}

function saveInvoice_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getOrCreateInvoicesSheet_(ss);
    const d = payload.data || {};

    const invoiceNo = (d.invoiceNo || '').toString().trim();
    if (!invoiceNo) throw new Error("กรุณาระบุเลขที่เอกสาร");

    let items;
    try { items = JSON.parse((d.itemsJson || '[]').toString()); } catch (e) { throw new Error("รูปแบบรายการสินค้าไม่ถูกต้อง"); }
    if (!Array.isArray(items)) throw new Error("รูปแบบรายการสินค้าไม่ถูกต้อง");
    // คุมเฉพาะ shape/ชนิดข้อมูล — ตัวเลขในเอกสารเป็น informational ไม่กระทบสต๊อก/ยอดขายจริง
    items = items.map(it => ({
      desc: (it && it.desc ? it.desc : '').toString().slice(0, 500),
      qty: parseFloat(it && it.qty) || 0,
      price: parseFloat(it && it.price) || 0
    })).filter(it => it.desc !== '' || it.price > 0);
    if (items.length === 0) throw new Error("กรุณาเพิ่มรายการอย่างน้อย 1 รายการ");

    const logoUrl = (d.logoUrl || '').toString();
    const now = new Date().toLocaleString("en-US", { timeZone: "Asia/Bangkok" });

    // sanitizeSheetText_ กัน formula injection — setNumberFormat('@') ด้านล่างกันแค่การแปลงชนิดตัวเลข/วันที่ ไม่กัน "=..." ตีความเป็นสูตร
    const values = {
      "Invoice No": sanitizeSheetText_(invoiceNo),
      "Type": sanitizeSheetText_(d.type || 'ใบเสนอราคา (Quotation)'),
      "Invoice Date": sanitizeSheetText_(d.invoiceDate || ''),
      "Customer Name": sanitizeSheetText_(d.custName || ''),
      "Customer Address": sanitizeSheetText_(d.custAddress || ''),
      "Customer Phone": sanitizeSheetText_(d.custPhone || ''),
      "Customer Email": sanitizeSheetText_(d.custEmail || ''),
      "Customer TaxID": sanitizeSheetText_(d.custTaxId || ''),
      "Job Name": sanitizeSheetText_(d.jobName || ''),
      "Payment Terms": sanitizeSheetText_(d.payTerms || ''),
      "Items JSON": JSON.stringify(items),
      "Remarks": sanitizeSheetText_(d.remarks || ''),
      "VAT Enabled": d.vatEnabled ? 'TRUE' : 'FALSE',
      "WHT Percent": parseFloat(d.whtPct) || 0,
      "Sub Total": parseFloat(d.subTotal) || 0,
      "VAT": parseFloat(d.vat) || 0,
      "WHT": parseFloat(d.wht) || 0,
      "Net Total": parseFloat(d.netTotal) || 0,
      "Company Name": sanitizeSheetText_(d.companyName || ''),
      "Company Address": sanitizeSheetText_(d.companyAddress || ''),
      "Company Email": sanitizeSheetText_(d.companyEmail || ''),
      // เก็บเฉพาะ URL จริง — โลโก้ที่เปลี่ยนเฉพาะใบผ่าน FileReader เป็น data: URL ยาวมาก (เกิน cell limit ได้) จะไม่เก็บ
      "Logo Url": /^https?:\/\//.test(logoUrl) ? logoUrl : '',
      "Status": "รออนุมัติ",
      "Approved By": "",
      "Approved At": ""
    };

    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => h.toString());
    const idCol = headers.indexOf("Invoice ID");
    let invoiceId = (d.invoiceId || '').toString().trim();

    if (invoiceId) {
      // แก้ไขเอกสารเดิม — ได้เฉพาะของตัวเอง (หรือ Admin) และต้องยังไม่อนุมัติ
      let rowIdx = -1;
      for (let i = 1; i < data.length; i++) { if (data[i][idCol] === invoiceId) { rowIdx = i; break; } }
      if (rowIdx === -1) throw new Error("ไม่พบเอกสารที่ต้องการแก้ไข");
      const existing = {};
      headers.forEach((h, c) => existing[h] = data[rowIdx][c]);
      if (existing["Status"] === 'อนุมัติแล้ว') throw new Error("เอกสารนี้อนุมัติแล้ว ไม่สามารถแก้ไขได้");
      if (secureUser.Role !== 'Admin' && existing["Requested By"] !== secureUser.Username) throw new Error("แก้ไขได้เฉพาะเอกสารที่ตนเองสร้าง");
      values["Invoice ID"] = invoiceId;
      values["Requested By"] = existing["Requested By"];
      values["Requested At"] = existing["Requested At"];
      const rowArr = headers.map(h => (h in values) ? values[h] : '');
      const range = sheet.getRange(rowIdx + 1, 1, 1, headers.length);
      range.setNumberFormat('@'); // กัน Sheets แปลงวันที่/เบอร์โทร/JSON เป็นชนิดอื่น
      range.setValues([rowArr]);
      logAudit_(secureUser.Username, "INVOICE_UPDATE", "Updated invoice " + invoiceNo + " (" + invoiceId + ")");
    } else {
      invoiceId = generateId_('INVD');
      values["Invoice ID"] = invoiceId;
      values["Requested By"] = secureUser.Username;
      values["Requested At"] = now;
      const rowArr = headers.map(h => (h in values) ? values[h] : '');
      const newRow = sheet.getLastRow() + 1;
      const range = sheet.getRange(newRow, 1, 1, headers.length);
      range.setNumberFormat('@');
      range.setValues([rowArr]);
      logAudit_(secureUser.Username, "INVOICE_CREATE", "Created invoice " + invoiceNo + " (" + invoiceId + ")");
    }

    return { status: 'success', invoiceId: invoiceId };
  } finally {
    lock.releaseLock();
  }
}

function approveInvoice_(payload, secureUser, ss) {
  if (!['Admin', 'Manager'].includes(secureUser.Role)) throw new Error("เฉพาะ Admin/Manager เท่านั้นที่อนุมัติเอกสารได้");
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getOrCreateInvoicesSheet_(ss);
    const invoiceId = (payload.invoiceId || '').toString().trim();
    if (!invoiceId) throw new Error("ไม่พบรหัสเอกสาร");

    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => h.toString());
    const idCol = headers.indexOf("Invoice ID");
    const statusCol = headers.indexOf("Status");
    const abCol = headers.indexOf("Approved By");
    const aaCol = headers.indexOf("Approved At");

    let rowIdx = -1;
    for (let i = 1; i < data.length; i++) { if (data[i][idCol] === invoiceId) { rowIdx = i; break; } }
    if (rowIdx === -1) throw new Error("ไม่พบเอกสารนี้ในระบบ");
    if (data[rowIdx][statusCol] === 'อนุมัติแล้ว') throw new Error("เอกสารนี้ถูกอนุมัติไปแล้ว");

    // ชื่อบนตราประทับ = ชื่อผู้อนุมัติที่กำหนดใน ตั้งค่าระบบ → ข้อมูลบริษัท (ApproverName)
    // ไม่ใช่ชื่อ user ที่ล็อกอินกดปุ่ม (คนกดถูกบันทึกใน AuditLog อยู่แล้ว) — fallback เป็นชื่อคนกดเมื่อยังไม่ตั้งค่า
    const settings = getKeyValueSettings_(ss);
    const approverName = ((settings.ApproverName || '').toString().trim() || secureUser.Name || secureUser.Username).toString();
    const now = new Date().toLocaleString("en-US", { timeZone: "Asia/Bangkok" });
    data[rowIdx][statusCol] = 'อนุมัติแล้ว';
    data[rowIdx][abCol] = approverName;
    data[rowIdx][aaCol] = now;
    const range = sheet.getRange(rowIdx + 1, 1, 1, headers.length);
    range.setNumberFormat('@');
    range.setValues([data[rowIdx]]); // เขียนทั้งแถวครั้งเดียว (rule 8: batch write)

    logAudit_(secureUser.Username, "INVOICE_APPROVE", "Approved invoice " + data[rowIdx][headers.indexOf("Invoice No")] + " (" + invoiceId + ")");
    return { status: 'success', approvedBy: approverName, approvedAt: now };
  } finally {
    lock.releaseLock();
  }
}

function deleteInvoice_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getOrCreateInvoicesSheet_(ss);
    const invoiceId = (payload.invoiceId || '').toString().trim();
    if (!invoiceId) throw new Error("ไม่พบรหัสเอกสาร");

    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => h.toString());
    const idCol = headers.indexOf("Invoice ID");
    let rowIdx = -1;
    for (let i = 1; i < data.length; i++) { if (data[i][idCol] === invoiceId) { rowIdx = i; break; } }
    if (rowIdx === -1) throw new Error("ไม่พบเอกสารนี้ในระบบ");

    const status = data[rowIdx][headers.indexOf("Status")];
    const requestedBy = data[rowIdx][headers.indexOf("Requested By")];
    // Admin ลบได้ทุกใบ; คนอื่นลบได้เฉพาะใบของตนเองที่ยังไม่อนุมัติ
    if (secureUser.Role !== 'Admin') {
      if (requestedBy !== secureUser.Username) throw new Error("ลบได้เฉพาะเอกสารที่ตนเองสร้าง");
      if (status === 'อนุมัติแล้ว') throw new Error("เอกสารที่อนุมัติแล้วไม่สามารถลบได้");
    }

    sheet.deleteRow(rowIdx + 1);
    logAudit_(secureUser.Username, "INVOICE_DELETE", "Deleted invoice " + data[rowIdx][headers.indexOf("Invoice No")] + " (" + invoiceId + ")");
    return { status: 'success' };
  } finally {
    lock.releaseLock();
  }
}

// ===== ข่าวสาร (ชีต News + NewsCategories) — จัดการจากเมนู "จัดการข่าวสาร" (Admin เท่านั้น) =====
// News อ่าน/เขียนตามตำแหน่งคอลัมน์ (เหมือน Orders/UI_Banners) — ห้ามแทรกกลาง เพิ่มคอลัมน์ใหม่ต่อท้ายและขยาย NEWS_HEADERS_ เท่านั้น
// ชีตถูกสร้างเองครั้งแรกที่ Admin เปิดหน้าจัดการ (ensureNewsSheets_) — หน้าร้านอ่านผ่าน getLiveNews_ ซึ่งไม่สร้างชีต
var NEWS_HEADERS_ = ['News ID', 'Category', 'Title', 'Detail', 'Image URL', 'Link', 'Seq', 'Status', 'Start Date', 'End Date', 'Created At', 'Created By', 'Updated At', 'Updated By'];
var NEWS_CAT_HEADERS_ = ['Category ID', 'Category Name', 'Status'];
var NEWS_MAX_ROWS_ = 3000;
var NEWS_DELETE_MAX_ = 200;

function ensureNewsSheets_(ss) {
  [['News', NEWS_HEADERS_, [1, 9, 10, 11, 13]], ['NewsCategories', NEWS_CAT_HEADERS_, [1]]].forEach(function(p) {
    let sh = ss.getSheetByName(p[0]);
    if (!sh) sh = ss.insertSheet(p[0]);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, p[1].length).setValues([p[1]]);
      sh.setFrozenRows(1);
      // ID / วันที่ เป็นข้อความ — กัน Sheets แปลงเป็น Date/ตัวเลขเอง
      p[2].forEach(function(c) { sh.getRange(1, c, sh.getMaxRows(), 1).setNumberFormat('@'); });
    } else {
      const cur = sh.getRange(1, 1, 1, p[1].length).getValues()[0].map(function(h) { return String(h).trim(); });
      if (cur.join('|') !== p[1].join('|')) throw new Error('หัวคอลัมน์ชีต ' + p[0] + ' ไม่ตรงกับที่ระบบกำหนด — แก้ให้ตรงหรือเปลี่ยนชื่อชีตเดิมก่อน');
      if (p[0] === 'NewsCategories' || p[0] === 'News') migrateStatusColumn_(sh, 'Status'); // ค่าเก่า Active/Inactive → เปิด/ปิด
    }
  });
}

function newsStr_(v) { return (v === null || v === undefined) ? '' : String(v); }

// สถานะเปิด/ปิด ของ NewsCategories และ AutoPromotions — ค่าที่เก็บคือ 'เปิด'/'ปิด' (เหมือนตารางอื่น); ยังอ่านค่าเก่า Active/Inactive ได้
function statusOn_(v) { const t = newsStr_(v).trim().toLowerCase(); return t === 'เปิด' || t === 'active'; }
function statusOff_(v) { const t = newsStr_(v).trim().toLowerCase(); return t === 'ปิด' || t === 'inactive'; }
// ค่าจาก payload → 'เปิด'/'ปิด' (ว่าง = เปิด); ค่าอื่น = null (ไม่ถูกต้อง)
function statusFromInput_(v) {
  const t = newsStr_(v).trim();
  if (t === '') return 'เปิด';
  if (statusOn_(t)) return 'เปิด';
  if (statusOff_(t)) return 'ปิด';
  return null;
}
// แปลงค่าเก่า Active/Inactive ในคอลัมน์ที่กำหนดเป็น เปิด/ปิด (idempotent — เขียนเฉพาะเมื่อมีค่าที่ต้องแก้)
function migrateStatusColumn_(sheet, headerName) {
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function(h) { return String(h).trim(); });
  const ci = headers.indexOf(headerName);
  if (ci === -1) return 0;
  const rng = sheet.getRange(2, ci + 1, sheet.getLastRow() - 1, 1);
  const vals = rng.getValues();
  let changed = 0;
  vals.forEach(function(r) {
    const t = newsStr_(r[0]).trim();
    if (t.toLowerCase() === 'active') { r[0] = 'เปิด'; changed++; }
    else if (t.toLowerCase() === 'inactive') { r[0] = 'ปิด'; changed++; }
  });
  if (changed > 0) rng.setValues(vals);
  return changed;
}

function newsRowToObj_(r) {
  const start = bannerDateStr_(r[8]), end = bannerDateStr_(r[9]);
  const seq = parseInt(r[6], 10);
  return {
    id: newsStr_(r[0]).trim(), category: newsStr_(r[1]), title: newsStr_(r[2]), detail: newsStr_(r[3]),
    imageUrl: newsStr_(r[4]), link: newsStr_(r[5]), seq: isNaN(seq) ? 0 : seq,
    status: statusOff_(r[7]) ? 'ปิด' : 'เปิด',
    startDate: start, endDate: end, schedule: bannerScheduleState_(start, end),
    createdAt: newsStr_(r[10]), createdBy: newsStr_(r[11]), updatedAt: newsStr_(r[12]), updatedBy: newsStr_(r[13])
  };
}

function newsSort_(a, b) {
  if (a.seq !== b.seq) return a.seq - b.seq;
  return a.createdAt < b.createdAt ? 1 : (a.createdAt > b.createdAt ? -1 : 0);
}

// หน้าร้าน: เฉพาะข่าวที่เปิดใช้งานและอยู่ในช่วงเวลา — ไม่ส่งข้อมูลผู้สร้าง/ผู้แก้ไข ไม่สร้างชีต
function getLiveNews_(ss) {
  const sh = ss.getSheetByName('News');
  if (!sh || sh.getLastRow() < 2) return [];
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, NEWS_HEADERS_.length).getValues();
  return rows.map(newsRowToObj_)
    .filter(function(n) { return n.id && n.title && n.status === 'เปิด' && n.schedule === 'live'; })
    .sort(newsSort_).slice(0, 30)
    .map(function(n) { return { id: n.id, category: n.category, title: n.title, detail: n.detail.slice(0, 600), imageUrl: n.imageUrl, link: n.link, startDate: n.startDate, endDate: n.endDate }; });
}

function newsList_(secureUser, ss) {
  if (secureUser.Role !== 'Admin') return { status: 'error', message: 'Permission Denied: Admin only' };
  ensureNewsSheets_(ss);
  const nsh = ss.getSheetByName('News'), csh = ss.getSheetByName('NewsCategories');
  const news = nsh.getLastRow() < 2 ? [] : nsh.getRange(2, 1, nsh.getLastRow() - 1, NEWS_HEADERS_.length).getValues().map(newsRowToObj_).filter(function(n) { return n.id; }).sort(newsSort_);
  const cats = csh.getLastRow() < 2 ? [] : csh.getRange(2, 1, csh.getLastRow() - 1, 3).getValues()
    .map(function(r) { return { id: newsStr_(r[0]).trim(), name: newsStr_(r[1]), status: statusOff_(r[2]) ? 'ปิด' : 'เปิด' }; })
    .filter(function(c) { return c.id; });
  const used = {};
  news.forEach(function(n) { used[n.category] = (used[n.category] || 0) + 1; });
  cats.forEach(function(c) { c.used = used[c.name] || 0; });
  return { status: 'success', data: { news: news, categories: cats } };
}

function newsLinkOk_(v) { return /^https?:\/\/[^\s<>"']+$/i.test(v) || /^#[A-Za-z0-9_-]{1,40}$/.test(v); }

function saveNews_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (secureUser.Role !== 'Admin') throw new Error('ไม่มีสิทธิ์จัดการข่าวสาร');
    payload = payload || {};
    ensureNewsSheets_(ss);
    const t = function(v) { return (v === null || v === undefined) ? '' : String(v).trim(); };
    const f = { id: t(payload.id), category: t(payload.category), title: t(payload.title), detail: t(payload.detail), imageUrl: t(payload.imageUrl), link: t(payload.link), status: statusFromInput_(payload.status), startDate: t(payload.startDate), endDate: t(payload.endDate) };
    if (!f.title) throw new Error('กรุณากรอกหัวข้อ');
    if (f.title.length > 150) throw new Error('หัวข้อยาวเกินไป (สูงสุด 150 ตัวอักษร)');
    if (f.detail.length > 5000) throw new Error('รายละเอียดยาวเกินไป (สูงสุด 5000 ตัวอักษร)');
    if (f.imageUrl.length > 1000 || f.link.length > 1000) throw new Error('ลิงก์ยาวเกินไป');
    if (f.imageUrl && !/^https?:\/\/[^\s<>"']+$/i.test(f.imageUrl)) throw new Error('ลิงก์รูปต้องขึ้นต้นด้วย http:// หรือ https://');
    if (f.link && !newsLinkOk_(f.link)) throw new Error('ลิงก์ปลายทางต้องขึ้นต้นด้วย http:// https:// หรือเป็น #เส้นทางในระบบ');
    if (f.status === null) throw new Error('สถานะไม่ถูกต้อง');
    [['startDate', 'วันที่เริ่ม'], ['endDate', 'วันที่สิ้นสุด']].forEach(function(p) { if (f[p[0]] && !bannerDateValid_(f[p[0]])) throw new Error(p[1] + 'ไม่ถูกต้อง (รูปแบบ ปปปป-ดด-วว)'); });
    if (f.startDate && f.endDate && f.startDate > f.endDate) throw new Error('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม');
    const seq = payload.seq === undefined || payload.seq === '' || payload.seq === null ? 0 : Number(payload.seq);
    if (!Number.isInteger(seq) || seq < 0 || seq > 9999) throw new Error('ลำดับต้องเป็นจำนวนเต็ม 0-9999');
    if (!f.category) throw new Error('กรุณาเลือกหมวดหมู่');
    const csh = ss.getSheetByName('NewsCategories');
    const catNames = csh.getLastRow() < 2 ? [] : csh.getRange(2, 2, csh.getLastRow() - 1, 1).getValues().map(function(r) { return newsStr_(r[0]); });
    if (catNames.indexOf(f.category) === -1) throw new Error('ไม่พบหมวดหมู่นี้ในระบบ — สร้างหมวดหมู่ก่อน');

    const sh = ss.getSheetByName('News');
    const now = Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM-dd HH:mm');
    const clean = [sanitizeSheetText_(f.category), sanitizeSheetText_(f.title), sanitizeSheetText_(f.detail), sanitizeSheetText_(f.imageUrl), sanitizeSheetText_(f.link)];
    const last = sh.getLastRow();
    if (f.id) {
      const ids = last < 2 ? [] : sh.getRange(2, 1, last - 1, 1).getValues().map(function(r) { return newsStr_(r[0]).trim(); });
      const idx = ids.indexOf(f.id);
      if (idx === -1) throw new Error('ไม่พบข่าวนี้ (อาจถูกลบไปแล้ว) กรุณาโหลดหน้าใหม่');
      const row = idx + 2;
      sh.getRange(row, 2, 1, 5).setValues([clean]);
      sh.getRange(row, 7, 1, 2).setValues([[seq, f.status]]);
      sh.getRange(row, 9, 1, 2).setNumberFormat('@').setValues([[f.startDate, f.endDate]]);
      sh.getRange(row, 13, 1, 2).setNumberFormat('@').setValues([[now, secureUser.Username]]);
      logAudit_(secureUser.Username, 'NEWS_UPDATE', 'Updated news ' + f.id + ': ' + f.title.slice(0, 80));
      return { status: 'success', id: f.id };
    }
    if (last - 1 >= NEWS_MAX_ROWS_) throw new Error('จำนวนข่าวถึงขีดจำกัด (' + NEWS_MAX_ROWS_ + ') — ลบข่าวเก่าก่อน');
    const id = generateId_('NEWS');
    const row = last + 1;
    sh.getRange(row, 1, 1, 14).setNumberFormat('@');
    sh.getRange(row, 1, 1, 14).setValues([[id, clean[0], clean[1], clean[2], clean[3], clean[4], seq, f.status, f.startDate, f.endDate, now, secureUser.Username, '', '']]);
    sh.getRange(row, 7).setNumberFormat('0');
    logAudit_(secureUser.Username, 'NEWS_INSERT', 'Added news ' + id + ': ' + f.title.slice(0, 80));
    return { status: 'success', id: id };
  } catch (e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function newsIdList_(payload) {
  const ids = payload && Array.isArray(payload.ids) ? payload.ids.map(function(v) { return String(v).trim(); }).filter(Boolean) : [];
  if (ids.length === 0) throw new Error('ไม่ได้เลือกรายการ');
  if (ids.length > NEWS_DELETE_MAX_) throw new Error('ลบได้ครั้งละไม่เกิน ' + NEWS_DELETE_MAX_ + ' รายการ');
  return ids;
}

function deleteNews_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (secureUser.Role !== 'Admin') throw new Error('ไม่มีสิทธิ์จัดการข่าวสาร');
    const ids = newsIdList_(payload);
    ensureNewsSheets_(ss);
    const sh = ss.getSheetByName('News');
    const last = sh.getLastRow();
    let deleted = 0;
    if (last >= 2) {
      const have = sh.getRange(2, 1, last - 1, 1).getValues().map(function(r) { return newsStr_(r[0]).trim(); });
      for (let i = have.length - 1; i >= 0; i--) { // ลบจากล่างขึ้นบน แถวไม่เลื่อน
        if (ids.indexOf(have[i]) !== -1) { sh.deleteRow(i + 2); deleted++; }
      }
    }
    logAudit_(secureUser.Username, 'NEWS_DELETE', 'Deleted ' + deleted + ' news: ' + ids.slice(0, 10).join(','));
    return { status: 'success', deleted: deleted };
  } catch (e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function setNewsSeq_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (secureUser.Role !== 'Admin') throw new Error('ไม่มีสิทธิ์จัดการข่าวสาร');
    ensureNewsSheets_(ss);
    const id = payload && payload.id ? String(payload.id).trim() : '';
    const seq = Number(payload && payload.seq);
    if (!id) throw new Error('ไม่พบรหัสข่าว');
    if (!Number.isInteger(seq) || seq < 0 || seq > 9999) throw new Error('ลำดับต้องเป็นจำนวนเต็ม 0-9999');
    const sh = ss.getSheetByName('News');
    const last = sh.getLastRow();
    const have = last < 2 ? [] : sh.getRange(2, 1, last - 1, 1).getValues().map(function(r) { return newsStr_(r[0]).trim(); });
    const idx = have.indexOf(id);
    if (idx === -1) throw new Error('ไม่พบข่าวนี้ (อาจถูกลบไปแล้ว)');
    sh.getRange(idx + 2, 7).setNumberFormat('0').setValue(seq);
    return { status: 'success' };
  } catch (e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function saveNewsCategory_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (secureUser.Role !== 'Admin') throw new Error('ไม่มีสิทธิ์จัดการข่าวสาร');
    payload = payload || {};
    ensureNewsSheets_(ss);
    const id = payload.id ? String(payload.id).trim() : '';
    const name = payload.name ? String(payload.name).trim() : '';
    const status = statusFromInput_(payload.status);
    if (!name) throw new Error('กรุณากรอกชื่อหมวดหมู่');
    if (name.length > 60) throw new Error('ชื่อหมวดหมู่ยาวเกินไป (สูงสุด 60 ตัวอักษร)');
    if (status === null) throw new Error('สถานะไม่ถูกต้อง');
    const sh = ss.getSheetByName('NewsCategories');
    const last = sh.getLastRow();
    const rows = last < 2 ? [] : sh.getRange(2, 1, last - 1, 3).getValues();
    const clean = sanitizeSheetText_(name);
    let at = -1;
    rows.forEach(function(r, i) {
      if (newsStr_(r[0]).trim() === id && id) at = i;
      else if (newsStr_(r[1]).trim().toLowerCase() === name.toLowerCase()) throw new Error('มีหมวดหมู่ชื่อนี้อยู่แล้ว');
    });
    if (id && at === -1) throw new Error('ไม่พบหมวดหมู่นี้ (อาจถูกลบไปแล้ว)');
    if (at === -1) {
      const newId = generateId_('NCAT');
      const row = last + 1;
      sh.getRange(row, 1, 1, 3).setNumberFormat('@').setValues([[newId, clean, status]]);
      logAudit_(secureUser.Username, 'NEWS_CAT_INSERT', 'Added news category: ' + name);
      return { status: 'success', id: newId };
    }
    const oldName = newsStr_(rows[at][1]);
    sh.getRange(at + 2, 2, 1, 2).setValues([[clean, status]]);
    if (oldName !== clean) { // เปลี่ยนชื่อหมวด → ข่าวที่อยู่ในหมวดนี้ตามไปด้วย
      const nsh = ss.getSheetByName('News');
      const nl = nsh.getLastRow();
      if (nl >= 2) {
        const cats = nsh.getRange(2, 2, nl - 1, 1).getValues();
        let changed = false;
        const out = cats.map(function(r) { if (newsStr_(r[0]) === oldName) { changed = true; return [clean]; } return r; });
        if (changed) nsh.getRange(2, 2, nl - 1, 1).setValues(out);
      }
    }
    logAudit_(secureUser.Username, 'NEWS_CAT_UPDATE', 'Updated news category: ' + oldName + ' -> ' + name);
    return { status: 'success', id: id };
  } catch (e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function deleteNewsCategories_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (secureUser.Role !== 'Admin') throw new Error('ไม่มีสิทธิ์จัดการข่าวสาร');
    const ids = newsIdList_(payload);
    ensureNewsSheets_(ss);
    const csh = ss.getSheetByName('NewsCategories'), nsh = ss.getSheetByName('News');
    const cl = csh.getLastRow();
    const rows = cl < 2 ? [] : csh.getRange(2, 1, cl - 1, 3).getValues();
    const nl = nsh.getLastRow();
    const used = nl < 2 ? [] : nsh.getRange(2, 2, nl - 1, 1).getValues().map(function(r) { return newsStr_(r[0]); });
    const blocked = [];
    rows.forEach(function(r) { if (ids.indexOf(newsStr_(r[0]).trim()) !== -1 && used.indexOf(newsStr_(r[1])) !== -1) blocked.push(newsStr_(r[1])); });
    if (blocked.length) throw new Error('ลบไม่ได้ — ยังมีข่าวอยู่ในหมวด: ' + blocked.slice(0, 5).join(', ') + ' (ย้ายหรือลบข่าวก่อน)');
    let deleted = 0;
    for (let i = rows.length - 1; i >= 0; i--) {
      if (ids.indexOf(newsStr_(rows[i][0]).trim()) !== -1) { csh.deleteRow(i + 2); deleted++; }
    }
    logAudit_(secureUser.Username, 'NEWS_CAT_DELETE', 'Deleted ' + deleted + ' news categories');
    return { status: 'success', deleted: deleted };
  } catch (e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function deleteSettingsItem_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (secureUser.Role !== 'Admin') throw new Error("ไม่มีสิทธิ์แก้ไขตั้งค่าระบบ");
    const bannersSheet = ss.getSheetByName("UI_Banners");
    if (!bannersSheet) throw new Error("UI_Banners sheet not found");
    
    const type = payload.type;
    let rowIndex = parseInt(payload.rowIndex);
    const bannerId = payload.bannerId ? payload.bannerId.toString().trim() : '';
    // เดิมเช็คแค่ขอบล่าง (saveSettingsItem_ เช็คทั้งขอบบน-ล่างอยู่แล้ว) — rowIndex ที่เกิน lastRow ยังหลุดผ่านมาถึง deleteRow() ได้ถ้าไม่มี bannerId แนบมา
    if (!rowIndex || rowIndex < 2 || rowIndex > bannersSheet.getLastRow()) throw new Error("Invalid row index");

    // กันลบผิดแถวเมื่อชีตขยับ (มีคนลบ/แทรกแถวไปก่อน) — ยืนยันด้วย Banner ID ถ้าไม่ตรงให้ re-scan หาแถวจริง
    if (bannerId) {
      const data = bannersSheet.getDataRange().getValues();
      const idAtRow = (data[rowIndex - 1] && data[rowIndex - 1][0] !== undefined && data[rowIndex - 1][0] !== null)
        ? data[rowIndex - 1][0].toString().trim() : '';
      if (idAtRow !== bannerId) {
        rowIndex = -1;
        for (let i = 1; i < data.length; i++) {
          if ((data[i][0] || '').toString().trim() === bannerId) { rowIndex = i + 1; break; }
        }
        if (rowIndex < 2) throw new Error("ไม่พบรายการแบนเนอร์ที่ต้องการลบ (ข้อมูลอาจถูกแก้ไขไปแล้ว) กรุณารีเฟรชหน้า");
      }
    }

    // ยืนยัน type ของแถวที่จะลบตรงกับที่หน้าเว็บส่งมา (กันลบผิดใบเมื่อชีตขยับ แม้ไม่มี bannerId)
    if (BANNER_TYPES_.indexOf(type) === -1) throw new Error("ประเภทการตั้งค่าไม่ถูกต้อง");
    const rowType = (bannersSheet.getRange(rowIndex, 2).getValue() || '').toString().trim();
    if (rowType !== type) throw new Error("ข้อมูลแบนเนอร์เปลี่ยนไปแล้ว กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง");
    bannersSheet.deleteRow(rowIndex);
    logAudit_(secureUser.Username, "SETTING_DELETE", "Deleted Setting " + type + " at row " + rowIndex);
    return { status: 'success' };
  } catch(e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}
