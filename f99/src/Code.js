// ===== แกนกลาง: จุดเข้าเว็บ (doGet) และตัวจ่ายคำสั่ง apiHandler =====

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
    return { loginBg: loginBg, logoUrl: logoUrl, needsSetup: needsSetup_(ss) };
  } catch(e) { return { loginBg: loginBg, logoUrl: null, needsSetup: false }; }
}

// action ที่ "อ่านอย่างเดียว" — ไม่ต้องล้างแคช Dashboard; action อื่นทั้งหมด (บันทึก/ลบ/จอง/แก้/อัปโหลด/เคลียร์แคช) ล้างแคชก่อนและหลังทำงาน
// (ล้างหลังด้วย กันผู้อ่านที่ยิงเข้ามาระหว่างเขียนแล้วเขียนค่าเก่ากลับลงแคช) — เพิ่ม action อ่านใหม่ต้องมาเพิ่มที่นี่ ไม่งั้นแค่ล้างแคชเกินจำเป็น (ปลอดภัย)
var DASH_READ_ACTIONS_ = ['LOGIN', 'GET_ADVANCED_DASHBOARD', 'GET_TABLE', 'GET_ALL_DATA', 'GET_SETTINGS_LIST', 'NEWS_LIST', 'GET_CUSTOMER_BY_PHONE', 'GET_INVOICES', 'TRACK_ORDER', 'PUBLIC_TRACK_ORDER', 'VALIDATE_COUPON', 'EXPORT_BACKUP', 'ROUND_LIST'];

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
      secureUser.Role = roleOf_(secureUser.Role);
      if (!secureUser.Role) throw new Error("Invalid User Session: unknown role"); // หน้าเว็บพากลับไปหน้าเข้าสู่ระบบ ซึ่งบอกสาเหตุ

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
          const gLock = writeLock_();
          try { ensureGiftSetColumns_(ss); } finally { gLock.releaseLock(); }
        }
        // Promotions: Admin เปิดหน้านี้ครั้งแรกหลังอัปเดต → เติมคอลัมน์ สินค้า / ช่องทาง (idempotent)
        if (payload.tableName === 'Promotions' && secureUser.Role === 'Admin') {
          const pLock = writeLock_();
          try { ensurePromoColumns_(ss); } finally { pLock.releaseLock(); }
        }
        if (payload.tableName === 'Coupons') {
          if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");
          ensureCouponsSheet_(ss);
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
      case 'SET_SALE_DATES': return setSaleDates_(payload, secureUser, ss);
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
      case 'ROUND_LIST': return roundList_(secureUser, ss);
      case 'ROUND_SAVE': return saveRound_(payload, secureUser, ss);
      case 'ROUND_START': return startRound_(payload, secureUser, ss);
      case 'ROUND_DELETE': return deleteRound_(payload, secureUser, ss);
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
      case 'SEND_WEBHOOK_SUMMARY':
        return sendWebhookSummary_(payload, secureUser, ss);
      default: throw new Error("Invalid API Action");
    }
  } catch (error) {
    return { status: 'error', message: errMsg_(error) };
  }
}
