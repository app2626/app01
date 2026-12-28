// ===== ข้อมูลเริ่มต้นของหน้าเว็บ (GET_ALL_DATA) และแดชบอร์ด =====

// รายชื่อสมาชิกที่ส่งออกหน้าเว็บ (GET_ALL_DATA / Dashboard): เฉพาะ 4 ฟิลด์ที่หน้า Dashboard (ตัวเลือกพนักงาน) และ Target (ชื่อที่แสดง) ใช้จริง
// ไม่มี Password, Accessible Menus หรือคอลัมน์อื่น — รายชื่อเต็มอ่านได้ทาง GET_TABLE Members (Admin เท่านั้น)
var MEMBER_PUBLIC_FIELDS_ = ['Name', 'Username', 'Role', 'Branch Code'];

function memberDirectory_(ss) {
  return getTableDataAsJson_(ss.getSheetByName("Members")).map(m => { const o = {}; MEMBER_PUBLIC_FIELDS_.forEach(k => { o[k] = (m[k] === undefined || m[k] === null) ? '' : m[k]; }); o.Role = roleOf_(o.Role); return o; });
}

// Sales เห็นเฉพาะสมาชิกสาขาเดียวกับตัวเอง (เหมือนใบจอง) — ต้องกรองหลังอ่านแคชเสมอ ห้ามกรองก่อนลงแคช
function membersForRole_(list, secureUser) {
  if (!secureUser || secureUser.Role !== 'Sales') return list;
  return list.filter(m => String(m['Branch Code']) === String(secureUser['Branch Code']));
}

function getAllInitialData_(ss, isAdmin, secureUser) {
  initAutoPromotionsSheet_(ss);
  applyDueRound_(ss);
  const roundInfo = roundsPublic_(ss);
  // เติมคอลัมน์สเปคที่ขาดของชีต Products: ทำเฉพาะตอน Admin โหลด และอยู่ใน lock (เดิมทำทุกครั้งทุก role โดยไม่มี lock — เขียนชีตชนกับการจองได้)
  // ได้ lock ไม่ทัน = ข้ามไปก่อน รอบหน้าค่อยเติม; และไม่ล้างแคช AutoPromotions/Branches ทุกครั้งอีกแล้ว (ทุกจุดที่เขียนสองตารางนี้ล้างแคชเองอยู่แล้ว)
  if (isAdmin) {
    const specLock = LockService.getScriptLock();
    let gotSpecLock = false;
    try { gotSpecLock = specLock.tryLock(3000); } catch (e) { gotSpecLock = false; }
    if (gotSpecLock) {
      try {
        ensureProductSpecColumns_(ss);
        // ก่อนแอดมินจะลบสินค้าได้ ใบจองเก่าต้องเก็บหมวดกับรุ่นไว้แล้ว; เติมไม่ได้ต้องไม่ทำให้หน้าเว็บโหลดไม่ขึ้น
        const os = ss.getSheetByName('Orders'), ps = ss.getSheetByName('Products');
        if (os && ps) { try { ensureOrderCols_(os, ps); } catch (e) { console.warn('เพิ่มคอลัมน์ Orders ไม่สำเร็จ: ' + e); } }
      } finally { specLock.releaseLock(); }
    }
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
    products: productsOnSale_(getTableDataAsJson_(ss.getSheetByName("Products"), isAdmin)),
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
    rounds: roundInfo.rounds,
    nextRound: roundInfo.next,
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
  return { status: 'success', data: { orders: orders, products: productsOnSale_(base.products), members: membersForRole_(base.members || [], secureUser), builtAt: base.builtAt } };
}
