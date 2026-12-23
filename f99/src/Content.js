// ===== เนื้อหาหน้าร้าน: แบนเนอร์ และข่าวสาร =====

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

var BANNER_TYPES_ = ['loginbg', 'herobanner', 'promogrid', 'popupbanner'];

// ช่องของแบนเนอร์ (UI_Banners): ลิงก์ต้องเป็น http(s) (หรือ #เส้นทางภายใน) — กัน javascript: ที่จะกลายเป็น href คลิกได้บนหน้าร้าน
function validateBannerFields_(f) {
  const lim = (v, max, label) => { if (v.length > max) throw new Error(label + ' ยาวเกินไป (สูงสุด ' + max + ' ตัวอักษร)'); };
  lim(f.url, 1000, 'ลิงก์รูป'); lim(f.targetLink, 1000, 'ลิงก์ปลายทาง'); lim(f.details, 500, 'คำอธิบาย'); lim(f.title, 120, 'หัวข้อ'); lim(f.buttonText, 40, 'ข้อความปุ่ม');
  [['startDate', 'วันที่เริ่มแสดง'], ['endDate', 'วันที่สิ้นสุด']].forEach(p => { if (f[p[0]] && !bannerDateValid_(f[p[0]])) throw new Error(p[1] + 'ไม่ถูกต้อง (ต้องเป็นวันที่จริงรูปแบบ ปปปป-ดด-วว)'); });
  if (f.startDate && f.endDate && f.startDate > f.endDate) throw new Error('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มแสดง');
  if (f.url && !/^https?:\/\/[^\s<>"']+$/i.test(f.url)) throw new Error('ลิงก์รูปต้องขึ้นต้นด้วย http:// หรือ https://');
  if (f.targetLink && !(/^https?:\/\/[^\s<>"']+$/i.test(f.targetLink) || /^#[A-Za-z0-9_-]{1,40}$/.test(f.targetLink))) throw new Error('ลิงก์ปลายทางต้องขึ้นต้นด้วย http:// หรือ https:// (หรือ #ชื่อหน้า)');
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
