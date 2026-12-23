// ===== Auto Setup: สร้างแท็บที่ยังไม่มีและข้อมูลตั้งต้น =====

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
