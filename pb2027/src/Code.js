// PB Mobile store - Google Apps Script backend.
// Data lives in the bound/linked spreadsheet; every sheet is read by header name,
// so columns can be reordered or added in the sheet without breaking the code.

const SPREADSHEET_ID_PROP = 'SPREADSHEET_ID';
const SESSION_DAYS = 30;
const CATALOG_CACHE_KEY = 'catalog_v1';

const SHEETS = {
  Settings: ['key', 'value', 'note'],
  Categories: ['id', 'name', 'icon', 'sort', 'active'],
  Brands: ['id', 'name', 'logo', 'sort', 'active'],
  Products: ['id', 'sku', 'name', 'brand', 'category', 'price', 'compareAt', 'stock', 'images', 'colors',
    'specs', 'description', 'tags', 'isNew', 'isBestSeller', 'active', 'sold', 'createdAt', 'updatedAt'],
  Banners: ['id', 'title', 'subtitle', 'image', 'link', 'color', 'sort', 'active'],
  Coupons: ['code', 'name', 'description', 'type', 'value', 'minSpend', 'maxDiscount', 'startAt', 'endAt',
    'usageLimit', 'perMember', 'used', 'active'],
  Members: ['id', 'email', 'name', 'phone', 'passHash', 'salt', 'points', 'role', 'address', 'createdAt',
    'lastLogin', 'active'],
  Sessions: ['token', 'memberId', 'createdAt', 'expiresAt'],
  Orders: ['orderId', 'createdAt', 'memberId', 'email', 'name', 'phone', 'address', 'items', 'subtotal',
    'discount', 'couponCode', 'pointsUsed', 'shipping', 'total', 'payment', 'status', 'pointsEarned',
    'trackingNo', 'note', 'updatedAt'],
  PointsLog: ['at', 'memberId', 'change', 'balance', 'reason', 'orderId'],
  Subscribers: ['email', 'createdAt']
};

const ORDER_STATUSES = ['pending', 'paid', 'packing', 'shipped', 'completed', 'cancelled'];

const DEFAULT_SETTINGS = {
  storeName: 'PB Mobile',
  tagline: 'มือถือ แท็บเล็ต และแกดเจ็ต ของแท้ ส่งไว ผ่อนได้',
  phone: '02-000-0000',
  email: 'support@example.com',
  lineId: '@pbmobile',
  facebook: '',
  instagram: '',
  address: '',
  shippingFee: '0',
  freeShippingMin: '0',
  pointsPerBaht: '100',
  pointValue: '1',
  maxInstallmentMonths: '10',
  bankInfo: 'ธนาคารตัวอย่าง เลขที่ 000-0-00000-0 ชื่อบัญชี PB Mobile',
  announcement: 'ส่งฟรีทุกออเดอร์ ไม่มีขั้นต่ำ'
};

// ---------- web app entry ----------

function doGet() {
  const t = HtmlService.createTemplateFromFile('Index');
  const out = t.evaluate();
  out.setTitle(getSetting_('storeName') || 'PB Mobile');
  out.addMetaTag('viewport', 'width=device-width, initial-scale=1');
  return out;
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

// Single entry point for the client: google.script.run.api(action, payload, token)
function api(action, payload, token) {
  try {
    const fn = PUBLIC_ACTIONS[action];
    if (fn) return { ok: true, data: fn(payload || {}, token) };
    const adminFn = ADMIN_ACTIONS[action];
    if (adminFn) {
      const me = requireMember_(token);
      if (me.role !== 'admin') throw new Error('ไม่มีสิทธิ์เข้าถึง');
      return { ok: true, data: adminFn(payload || {}, me) };
    }
    throw new Error('Unknown action');
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

const PUBLIC_ACTIONS = {
  bootstrap: (p, token) => ({ catalog: getCatalog_(), me: token ? publicMember_(findSessionMember_(token)) : null }),
  register: p => register_(p),
  login: p => login_(p),
  logout: (p, token) => logout_(token),
  me: (p, token) => publicMember_(requireMember_(token)),
  updateProfile: (p, token) => updateProfile_(requireMember_(token), p),
  changePassword: (p, token) => changePassword_(requireMember_(token), p),
  checkCoupon: (p, token) => checkCouponPublic_(p, token),
  placeOrder: (p, token) => placeOrder_(p, token),
  myOrders: (p, token) => myOrders_(requireMember_(token)),
  trackOrder: p => trackOrder_(p),
  myPoints: (p, token) => myPoints_(requireMember_(token)),
  subscribe: p => subscribe_(p)
};

const ADMIN_ACTIONS = {
  dashboard: p => adminDashboard_(p),
  list: p => adminList_(p.sheet),
  save: p => adminSave_(p.sheet, p.record),
  remove: p => adminRemove_(p.sheet, p.id),
  setOrderStatus: (p, me) => setOrderStatus_(p.orderId, p.status, p.trackingNo, me),
  adjustPoints: (p, me) => adjustPoints_(p.memberId, Number(p.change), p.reason || 'ปรับโดยแอดมิน', me),
  setRole: p => setRole_(p.memberId, p.role),
  uploadImage: p => uploadImage_(p.data, p.name, p.mimeType),
  saveSettings: p => saveSettings_(p.settings)
};

// ---------- spreadsheet helpers ----------

function ss_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(SPREADSHEET_ID_PROP);
  if (id) return SpreadsheetApp.openById(id);
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  throw new Error('ยังไม่ได้ตั้งค่าฐานข้อมูล: เปิด Apps Script แล้วรันฟังก์ชัน setup ก่อน');
}

function sheet_(name) {
  const book = ss_();
  let sh = book.getSheetByName(name);
  const headers = SHEETS[name];
  if (!sh) {
    sh = book.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    return sh;
  }
  // add any header the code expects but the sheet lacks
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const current = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  const missing = headers.filter(h => current.indexOf(h) < 0);
  if (missing.length) {
    const start = current.filter(String).length ? lastCol + 1 : 1;
    sh.getRange(1, start, 1, missing.length).setValues([missing]).setFontWeight('bold');
  }
  return sh;
}

function headerMap_(sh) {
  const row = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const map = {};
  row.forEach((h, i) => { if (h !== '') map[String(h)] = i; });
  return map;
}

function readAll_(name) {
  const sh = sheet_(name);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const map = headerMap_(sh);
  const values = sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues();
  const out = [];
  values.forEach((r, i) => {
    if (r.every(v => v === '')) return;
    const o = { _row: i + 2 };
    Object.keys(map).forEach(k => { o[k] = r[map[k]]; });
    out.push(o);
  });
  return out;
}

// Columns that must stay text even when they look like numbers
// (Sheets would turn "0812345678" into 812345678).
const TEXT_KEYS = ['id', 'sku', 'code', 'orderId', 'memberId', 'phone', 'salt', 'passHash', 'token', 'trackingNo', 'value'];

function safeCell_(v, key) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date || typeof v === 'boolean') return v;
  if (typeof v === 'number') return key && TEXT_KEYS.indexOf(key) >= 0 && key !== 'value' ? "'" + v : v;
  const s = String(v);
  if (s === '') return s;
  // stop user text from being read as a formula, and keep number-like text as text
  if (/^[=+\-@]/.test(s)) return "'" + s;
  if (key && TEXT_KEYS.indexOf(key) >= 0 && /^[\d.\-\s]+$|^\d+e\d+$/i.test(s)) return "'" + s;
  return s;
}

function appendRow_(name, obj) {
  const sh = sheet_(name);
  const map = headerMap_(sh);
  const row = new Array(sh.getLastColumn()).fill('');
  Object.keys(obj).forEach(k => { if (k in map) row[map[k]] = safeCell_(obj[k], k); });
  sh.appendRow(row);
}

function updateRow_(name, rowNum, patch) {
  const sh = sheet_(name);
  const map = headerMap_(sh);
  // write only the changed cells, so untouched cells (formulas, text numbers) stay as they are
  Object.keys(patch).forEach(k => {
    if (k in map) sh.getRange(rowNum, map[k] + 1).setValues([[safeCell_(patch[k], k)]]);
  });
}

function deleteRow_(name, rowNum) {
  sheet_(name).deleteRow(rowNum);
}

function bool_(v) {
  return v === true || String(v).toLowerCase() === 'true' || v === 1 || v === '1' || v === 'yes';
}

function num_(v) {
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

function iso_(d) {
  if (!d) return '';
  const date = d instanceof Date ? d : new Date(d);
  return isNaN(date.getTime()) ? '' : date.toISOString();
}

function lines_(v) {
  return String(v || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function clearCatalogCache_() {
  CacheService.getScriptCache().remove(CATALOG_CACHE_KEY);
}

// ---------- settings ----------

function getSettings_() {
  const s = Object.assign({}, DEFAULT_SETTINGS);
  readAll_('Settings').forEach(r => { if (r.key) s[String(r.key)] = String(r.value); });
  return s;
}

function getSetting_(key) {
  try { return getSettings_()[key]; } catch (e) { return DEFAULT_SETTINGS[key]; }
}

function saveSettings_(settings) {
  const rows = readAll_('Settings');
  Object.keys(settings || {}).forEach(k => {
    if (!(k in DEFAULT_SETTINGS)) return;
    const r = rows.find(x => x.key === k);
    if (r) updateRow_('Settings', r._row, { value: settings[k] });
    else appendRow_('Settings', { key: k, value: settings[k] });
  });
  clearCatalogCache_();
  return getSettings_();
}

// ---------- catalog ----------

function productOut_(p) {
  return {
    id: String(p.id), sku: String(p.sku || ''), name: String(p.name || ''), brand: String(p.brand || ''),
    category: String(p.category || ''), price: num_(p.price), compareAt: num_(p.compareAt),
    stock: num_(p.stock), images: lines_(p.images), colors: lines_(p.colors),
    specs: lines_(p.specs).map(l => {
      const i = l.indexOf(':');
      return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : [l, ''];
    }),
    description: String(p.description || ''), tags: String(p.tags || ''),
    isNew: bool_(p.isNew), isBestSeller: bool_(p.isBestSeller), sold: num_(p.sold),
    createdAt: iso_(p.createdAt)
  };
}

function buildCatalog_() {
  const settings = getSettings_();
  const pub = {};
  ['storeName', 'tagline', 'phone', 'email', 'lineId', 'facebook', 'instagram', 'address', 'shippingFee',
    'freeShippingMin', 'pointsPerBaht', 'pointValue', 'maxInstallmentMonths', 'bankInfo', 'announcement']
    .forEach(k => { pub[k] = settings[k]; });
  const now = new Date();
  return {
    settings: pub,
    categories: readAll_('Categories').filter(c => bool_(c.active))
      .sort((a, b) => num_(a.sort) - num_(b.sort))
      .map(c => ({ id: String(c.id), name: String(c.name), icon: String(c.icon || '') })),
    brands: readAll_('Brands').filter(b => bool_(b.active))
      .sort((a, b) => num_(a.sort) - num_(b.sort))
      .map(b => ({ id: String(b.id), name: String(b.name), logo: String(b.logo || '') })),
    banners: readAll_('Banners').filter(b => bool_(b.active))
      .sort((a, b) => num_(a.sort) - num_(b.sort))
      .map(b => ({ id: String(b.id), title: String(b.title || ''), subtitle: String(b.subtitle || ''),
        image: String(b.image || ''), link: String(b.link || ''), color: String(b.color || '') })),
    coupons: readAll_('Coupons').filter(c => bool_(c.active) && couponInDate_(c, now))
      .map(couponOut_),
    products: readAll_('Products').filter(p => bool_(p.active)).map(productOut_)
  };
}

function getCatalog_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(CATALOG_CACHE_KEY);
  if (hit) return JSON.parse(hit);
  const catalog = buildCatalog_();
  const json = JSON.stringify(catalog);
  if (json.length < 95000) cache.put(CATALOG_CACHE_KEY, json, 300);
  return catalog;
}

// ---------- coupons ----------

function couponInDate_(c, now) {
  const start = c.startAt ? new Date(c.startAt) : null;
  const end = c.endAt ? new Date(c.endAt) : null;
  if (start && !isNaN(start) && now < start) return false;
  if (end && !isNaN(end)) {
    const endOfDay = new Date(end);
    if (!(c.endAt instanceof Date) || (endOfDay.getHours() === 0 && endOfDay.getMinutes() === 0)) {
      endOfDay.setHours(23, 59, 59, 999);
    }
    if (now > endOfDay) return false;
  }
  return true;
}

function couponOut_(c) {
  return {
    code: String(c.code).toUpperCase(), name: String(c.name || ''), description: String(c.description || ''),
    type: String(c.type || 'fixed'), value: num_(c.value), minSpend: num_(c.minSpend),
    maxDiscount: num_(c.maxDiscount), endAt: iso_(c.endAt),
    remaining: num_(c.usageLimit) > 0 ? Math.max(0, num_(c.usageLimit) - num_(c.used)) : null
  };
}

// Returns { coupon, discount } or throws with a message the customer can read.
function evaluateCoupon_(code, subtotal, member) {
  const c = readAll_('Coupons').find(x => String(x.code).toUpperCase() === String(code).trim().toUpperCase());
  if (!c || !bool_(c.active)) throw new Error('ไม่พบคูปองนี้');
  if (!couponInDate_(c, new Date())) throw new Error('คูปองนี้หมดอายุหรือยังไม่เริ่มใช้งาน');
  if (num_(c.usageLimit) > 0 && num_(c.used) >= num_(c.usageLimit)) throw new Error('คูปองนี้ถูกใช้ครบจำนวนแล้ว');
  if (subtotal < num_(c.minSpend)) throw new Error('ยอดซื้อขั้นต่ำ ' + num_(c.minSpend).toLocaleString() + ' บาท');
  if (num_(c.perMember) > 0) {
    if (!member) throw new Error('คูปองนี้สำหรับสมาชิก กรุณาเข้าสู่ระบบ');
    const usedByMe = readAll_('Orders').filter(o => String(o.memberId) === member.id &&
      String(o.couponCode).toUpperCase() === String(c.code).toUpperCase() && o.status !== 'cancelled').length;
    if (usedByMe >= num_(c.perMember)) throw new Error('คุณใช้คูปองนี้ครบสิทธิ์แล้ว');
  }
  let discount = String(c.type) === 'percent' ? subtotal * num_(c.value) / 100 : num_(c.value);
  if (num_(c.maxDiscount) > 0) discount = Math.min(discount, num_(c.maxDiscount));
  discount = Math.floor(Math.min(discount, subtotal));
  return { coupon: c, discount: discount };
}

function checkCouponPublic_(p, token) {
  const member = token ? findSessionMember_(token) : null;
  const priced = priceItems_(p.items || []);
  const r = evaluateCoupon_(p.code || '', priced.subtotal, member);
  return { code: String(r.coupon.code).toUpperCase(), discount: r.discount, name: String(r.coupon.name || '') };
}

// ---------- members & sessions ----------

function hash_(password, salt) {
  let h = salt + ':' + password;
  for (let i = 0; i < 300; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt,
      Utilities.Charset.UTF_8));
  }
  return h;
}

function newToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function normEmail_(e) {
  return String(e || '').trim().toLowerCase();
}

function validEmail_(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

function publicMember_(m) {
  if (!m) return null;
  return { id: m.id, email: m.email, name: String(m.name || ''), phone: String(m.phone || ''),
    address: String(m.address || ''), points: num_(m.points), role: String(m.role || 'member') };
}

function memberRecord_(r) {
  return Object.assign({}, r, { id: String(r.id), email: normEmail_(r.email), role: String(r.role || 'member') });
}

function findMemberByEmail_(email) {
  const r = readAll_('Members').find(m => normEmail_(m.email) === email);
  return r ? memberRecord_(r) : null;
}

function findMemberById_(id) {
  const r = readAll_('Members').find(m => String(m.id) === String(id));
  return r ? memberRecord_(r) : null;
}

function startSession_(member) {
  const token = newToken_();
  const now = new Date();
  appendRow_('Sessions', { token: token, memberId: member.id, createdAt: now,
    expiresAt: new Date(now.getTime() + SESSION_DAYS * 86400000) });
  CacheService.getScriptCache().put('s_' + token, member.id, 21600);
  return token;
}

function findSessionMember_(token) {
  if (!token || typeof token !== 'string') return null;
  const cache = CacheService.getScriptCache();
  let memberId = cache.get('s_' + token);
  if (!memberId) {
    const s = readAll_('Sessions').find(x => x.token === token);
    if (!s || new Date(s.expiresAt) < new Date()) return null;
    memberId = String(s.memberId);
    cache.put('s_' + token, memberId, 21600);
  }
  const m = findMemberById_(memberId);
  if (!m || m.active === false || String(m.active).toLowerCase() === 'false') return null;
  return m;
}

function requireMember_(token) {
  const m = findSessionMember_(token);
  if (!m) throw new Error('กรุณาเข้าสู่ระบบใหม่');
  return m;
}

function checkPassword_(pw) {
  if (String(pw || '').length < 8) throw new Error('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
}

function register_(p) {
  const email = normEmail_(p.email);
  const name = String(p.name || '').trim().slice(0, 100);
  if (!validEmail_(email)) throw new Error('อีเมลไม่ถูกต้อง');
  if (!name) throw new Error('กรุณากรอกชื่อ');
  checkPassword_(p.password);
  return withLock_(() => {
    if (findMemberByEmail_(email)) throw new Error('อีเมลนี้สมัครสมาชิกแล้ว');
    const salt = newToken_().slice(0, 16);
    const member = { id: 'M' + Date.now().toString(36).toUpperCase(), email: email, name: name,
      phone: String(p.phone || '').slice(0, 30), passHash: hash_(p.password, salt), salt: salt, points: 0,
      role: 'member', address: '', createdAt: new Date(), lastLogin: new Date(), active: true };
    appendRow_('Members', member);
    return { token: startSession_(member), me: publicMember_(member) };
  });
}

function login_(p) {
  const email = normEmail_(p.email);
  const cache = CacheService.getScriptCache();
  const failKey = 'fail_' + email;
  const fails = num_(cache.get(failKey));
  if (fails >= 5) throw new Error('ลองเข้าสู่ระบบผิดหลายครั้ง กรุณารอ 15 นาที');
  const m = findMemberByEmail_(email);
  if (!m || hash_(String(p.password || ''), String(m.salt)) !== String(m.passHash)) {
    cache.put(failKey, String(fails + 1), 900);
    throw new Error('อีเมลหรือรหัสผ่านไม่ถูกต้อง');
  }
  if (String(m.active).toLowerCase() === 'false') throw new Error('บัญชีนี้ถูกระงับ');
  cache.remove(failKey);
  updateRow_('Members', m._row, { lastLogin: new Date() });
  return { token: startSession_(m), me: publicMember_(m) };
}

function logout_(token) {
  if (!token) return true;
  CacheService.getScriptCache().remove('s_' + token);
  const s = readAll_('Sessions').find(x => x.token === token);
  if (s) deleteRow_('Sessions', s._row);
  return true;
}

function updateProfile_(m, p) {
  const patch = {
    name: String(p.name || m.name).trim().slice(0, 100),
    phone: String(p.phone || '').slice(0, 30),
    address: String(p.address || '').slice(0, 500)
  };
  updateRow_('Members', m._row, patch);
  return publicMember_(Object.assign(m, patch));
}

function changePassword_(m, p) {
  if (hash_(String(p.current || ''), String(m.salt)) !== String(m.passHash)) throw new Error('รหัสผ่านเดิมไม่ถูกต้อง');
  checkPassword_(p.next);
  const salt = newToken_().slice(0, 16);
  updateRow_('Members', m._row, { salt: salt, passHash: hash_(p.next, salt) });
  return true;
}

function myPoints_(m) {
  return {
    balance: num_(m.points),
    log: readAll_('PointsLog').filter(r => String(r.memberId) === m.id)
      .map(r => ({ at: iso_(r.at), change: num_(r.change), balance: num_(r.balance), reason: String(r.reason),
        orderId: String(r.orderId || '') }))
      .reverse().slice(0, 100)
  };
}

function addPoints_(memberId, change, reason, orderId) {
  if (!change) return;
  const m = findMemberById_(memberId);
  if (!m) return;
  const balance = Math.max(0, num_(m.points) + change);
  updateRow_('Members', m._row, { points: balance });
  appendRow_('PointsLog', { at: new Date(), memberId: memberId, change: change, balance: balance,
    reason: reason, orderId: orderId || '' });
}

function subscribe_(p) {
  const email = normEmail_(p.email);
  if (!validEmail_(email)) throw new Error('อีเมลไม่ถูกต้อง');
  if (!readAll_('Subscribers').some(s => normEmail_(s.email) === email)) {
    appendRow_('Subscribers', { email: email, createdAt: new Date() });
  }
  return true;
}

// ---------- orders ----------

// Prices always come from the sheet, never from the client.
function priceItems_(items) {
  if (!Array.isArray(items) || !items.length) throw new Error('ตะกร้าสินค้าว่าง');
  const products = readAll_('Products');
  let subtotal = 0;
  const lines = items.slice(0, 50).map(it => {
    const p = products.find(x => String(x.id) === String(it.id));
    if (!p || !bool_(p.active)) throw new Error('มีสินค้าที่ไม่พร้อมขายในตะกร้า');
    const qty = Math.floor(num_(it.qty));
    if (qty < 1 || qty > 10) throw new Error('จำนวนสินค้าไม่ถูกต้อง');
    const colors = lines_(p.colors);
    const color = colors.indexOf(String(it.color || '')) >= 0 ? String(it.color) : (colors[0] || '');
    const price = num_(p.price);
    subtotal += price * qty;
    return { id: String(p.id), sku: String(p.sku || ''), name: String(p.name), color: color, qty: qty,
      price: price, image: lines_(p.images)[0] || '', _p: p };
  });
  return { lines: lines, subtotal: subtotal };
}

// fee 0 = always free; otherwise free once the amount reaches freeShippingMin (if set)
function shippingFor_(amount, settings) {
  const fee = num_(settings.shippingFee);
  const freeMin = num_(settings.freeShippingMin);
  if (fee <= 0) return 0;
  return freeMin > 0 && amount >= freeMin ? 0 : fee;
}

function newOrderId_() {
  const d = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyMMdd');
  const existing = readAll_('Orders').map(o => String(o.orderId));
  let id;
  do {
    id = 'PB' + d + String(Math.floor(Math.random() * 9000) + 1000);
  } while (existing.indexOf(id) >= 0);
  return id;
}

function placeOrder_(p, token) {
  const member = token ? findSessionMember_(token) : null;
  const name = String(p.name || '').trim().slice(0, 100);
  const phone = String(p.phone || '').replace(/[^\d+]/g, '').slice(0, 20);
  const address = String(p.address || '').trim().slice(0, 500);
  const email = normEmail_(p.email || (member && member.email));
  if (!name || phone.length < 9 || !address) throw new Error('กรุณากรอกชื่อ เบอร์โทร และที่อยู่จัดส่งให้ครบ');
  if (email && !validEmail_(email)) throw new Error('อีเมลไม่ถูกต้อง');
  const payment = ['transfer', 'cod', 'card'].indexOf(p.payment) >= 0 ? p.payment : 'transfer';

  return withLock_(() => {
    const settings = getSettings_();
    const priced = priceItems_(p.items);
    // stock check: sum quantities per product
    const need = {};
    priced.lines.forEach(l => { need[l.id] = (need[l.id] || 0) + l.qty; });
    priced.lines.forEach(l => {
      if (num_(l._p.stock) < need[l.id]) throw new Error('สินค้า "' + l.name + '" เหลือ ' + num_(l._p.stock) + ' ชิ้น');
    });

    let discount = 0;
    let couponCode = '';
    let coupon = null;
    if (p.couponCode) {
      const r = evaluateCoupon_(p.couponCode, priced.subtotal, member);
      discount = r.discount;
      coupon = r.coupon;
      couponCode = String(coupon.code).toUpperCase();
    }

    const pointValue = num_(settings.pointValue) || 1;
    let pointsUsed = 0;
    if (member && num_(p.pointsUsed) > 0) {
      const maxByOrder = Math.floor((priced.subtotal - discount) / pointValue);
      pointsUsed = Math.min(Math.floor(num_(p.pointsUsed)), num_(member.points), maxByOrder);
    }
    const afterDiscount = priced.subtotal - discount - pointsUsed * pointValue;
    const shipping = shippingFor_(afterDiscount, settings);
    const total = Math.max(0, afterDiscount) + shipping;
    const perPoint = num_(settings.pointsPerBaht) || 100;
    const pointsEarned = member ? Math.floor(total / perPoint) : 0;

    const orderId = newOrderId_();
    const now = new Date();
    const items = priced.lines.map(l => ({ id: l.id, sku: l.sku, name: l.name, color: l.color, qty: l.qty,
      price: l.price, image: l.image }));
    appendRow_('Orders', {
      orderId: orderId, createdAt: now, memberId: member ? member.id : '', email: email, name: name,
      phone: phone, address: address, items: JSON.stringify(items), subtotal: priced.subtotal,
      discount: discount, couponCode: couponCode, pointsUsed: pointsUsed, shipping: shipping, total: total,
      payment: payment, status: 'pending', pointsEarned: pointsEarned, trackingNo: '',
      note: String(p.note || '').slice(0, 500), updatedAt: now
    });

    // stock and sold counters
    Object.keys(need).forEach(id => {
      const prod = priced.lines.find(l => l.id === id)._p;
      updateRow_('Products', prod._row, { stock: num_(prod.stock) - need[id], sold: num_(prod.sold) + need[id] });
    });
    if (coupon) updateRow_('Coupons', coupon._row, { used: num_(coupon.used) + 1 });
    if (pointsUsed) addPoints_(member.id, -pointsUsed, 'ใช้คะแนนเป็นส่วนลด', orderId);
    if (member && address && !member.address) updateRow_('Members', member._row, { address: address });
    clearCatalogCache_();

    notifyOrder_(orderId, name, total, settings);
    return { orderId: orderId, total: total, payment: payment, bankInfo: settings.bankInfo };
  });
}

function notifyOrder_(orderId, name, total, settings) {
  try {
    const to = Session.getEffectiveUser().getEmail();
    if (to) {
      MailApp.sendEmail(to, '[' + settings.storeName + '] คำสั่งซื้อใหม่ ' + orderId,
        'ลูกค้า: ' + name + '\nยอดรวม: ' + total.toLocaleString() + ' บาท');
    }
  } catch (e) {
    console.warn('notify failed: ' + e);
  }
}

function orderOut_(o) {
  let items = [];
  try { items = JSON.parse(o.items || '[]'); } catch (e) { items = []; }
  return {
    orderId: String(o.orderId), createdAt: iso_(o.createdAt), memberId: String(o.memberId || ''),
    email: String(o.email || ''), name: String(o.name || ''), phone: String(o.phone || ''),
    address: String(o.address || ''), items: items, subtotal: num_(o.subtotal), discount: num_(o.discount),
    couponCode: String(o.couponCode || ''), pointsUsed: num_(o.pointsUsed), shipping: num_(o.shipping),
    total: num_(o.total), payment: String(o.payment || ''), status: String(o.status || 'pending'),
    pointsEarned: num_(o.pointsEarned), trackingNo: String(o.trackingNo || ''), note: String(o.note || ''),
    updatedAt: iso_(o.updatedAt)
  };
}

function myOrders_(m) {
  return readAll_('Orders').filter(o => String(o.memberId) === m.id).map(orderOut_).reverse();
}

function trackOrder_(p) {
  const id = String(p.orderId || '').trim().toUpperCase();
  const phone = String(p.phone || '').replace(/[^\d+]/g, '');
  const o = readAll_('Orders').find(x => String(x.orderId).toUpperCase() === id);
  if (!o || String(o.phone).replace(/[^\d+]/g, '') !== phone || !phone) {
    throw new Error('ไม่พบคำสั่งซื้อ ตรวจสอบเลขคำสั่งซื้อและเบอร์โทรอีกครั้ง');
  }
  const out = orderOut_(o);
  delete out.email;
  return out;
}

function setOrderStatus_(orderId, status, trackingNo, me) {
  if (ORDER_STATUSES.indexOf(status) < 0) throw new Error('สถานะไม่ถูกต้อง');
  return withLock_(() => {
    const o = readAll_('Orders').find(x => String(x.orderId) === String(orderId));
    if (!o) throw new Error('ไม่พบคำสั่งซื้อ');
    const prev = String(o.status);
    if (prev === 'cancelled' && status !== 'cancelled') throw new Error('คำสั่งซื้อที่ยกเลิกแล้วเปลี่ยนสถานะไม่ได้');
    const patch = { status: status, updatedAt: new Date() };
    if (trackingNo !== undefined) patch.trackingNo = String(trackingNo || '').slice(0, 60);

    if (status === 'cancelled' && prev !== 'cancelled') {
      // put stock back, release coupon, refund points, take back earned points
      const out = orderOut_(o);
      const products = readAll_('Products');
      out.items.forEach(it => {
        const p = products.find(x => String(x.id) === String(it.id));
        if (p) {
          p.stock = num_(p.stock) + num_(it.qty);
          p.sold = Math.max(0, num_(p.sold) - num_(it.qty));
          updateRow_('Products', p._row, { stock: p.stock, sold: p.sold });
        }
      });
      if (out.couponCode) {
        const c = readAll_('Coupons').find(x => String(x.code).toUpperCase() === out.couponCode);
        if (c) updateRow_('Coupons', c._row, { used: Math.max(0, num_(c.used) - 1) });
      }
      if (out.memberId && out.pointsUsed) addPoints_(out.memberId, out.pointsUsed, 'คืนคะแนน (ยกเลิกคำสั่งซื้อ)', out.orderId);
      if (out.memberId && prev === 'completed' && out.pointsEarned) {
        addPoints_(out.memberId, -out.pointsEarned, 'หักคะแนนที่ได้รับ (ยกเลิกคำสั่งซื้อ)', out.orderId);
      }
      clearCatalogCache_();
    }
    // points are credited once, when the order is completed
    if (status === 'completed' && prev !== 'completed' && o.memberId && num_(o.pointsEarned)) {
      addPoints_(String(o.memberId), num_(o.pointsEarned), 'คะแนนจากคำสั่งซื้อ', String(o.orderId));
    }
    updateRow_('Orders', o._row, patch);
    return orderOut_(Object.assign(o, patch));
  });
}

// ---------- admin ----------

const ADMIN_SHEETS = {
  Products: 'id', Categories: 'id', Brands: 'id', Banners: 'id', Coupons: 'code', Orders: 'orderId', Members: 'id'
};

function adminList_(name) {
  if (!(name in ADMIN_SHEETS)) throw new Error('Unknown sheet');
  const rows = readAll_(name);
  if (name === 'Orders') return rows.map(orderOut_).reverse();
  if (name === 'Members') return rows.map(r => Object.assign(publicMember_(memberRecord_(r)), {
    createdAt: iso_(r.createdAt), lastLogin: iso_(r.lastLogin), active: r.active === '' ? true : bool_(r.active) }));
  return rows.map(r => {
    const o = {};
    SHEETS[name].forEach(k => { o[k] = r[k] instanceof Date ? iso_(r[k]) : r[k]; });
    return o;
  });
}

function adminSave_(name, record) {
  if (['Products', 'Categories', 'Brands', 'Banners', 'Coupons'].indexOf(name) < 0) throw new Error('Unknown sheet');
  const key = ADMIN_SHEETS[name];
  const rec = {};
  SHEETS[name].forEach(k => { if (record && k in record) rec[k] = record[k]; });
  if (name === 'Coupons') rec.code = String(rec.code || '').trim().toUpperCase();
  ['startAt', 'endAt'].forEach(k => { if (rec[k]) rec[k] = new Date(rec[k]); });
  return withLock_(() => {
    const rows = readAll_(name);
    let existing = rec[key] ? rows.find(r => String(r[key]) === String(rec[key])) : null;
    if (name === 'Coupons' && !rec.code) throw new Error('กรุณาใส่รหัสคูปอง');
    if (!existing) {
      if (!rec[key]) {
        const prefix = { Products: 'P', Categories: 'cat', Brands: 'b', Banners: 'bn' }[name];
        rec[key] = prefix + Date.now().toString(36);
      }
      if (name === 'Products') { rec.createdAt = new Date(); rec.sold = rec.sold || 0; }
      if (name === 'Coupons') rec.used = rec.used || 0;
      if (rec.active === undefined) rec.active = true;
      appendRow_(name, rec);
    } else {
      if (name === 'Products') rec.updatedAt = new Date();
      if (name === 'Coupons') delete rec.used;
      updateRow_(name, existing._row, rec);
    }
    clearCatalogCache_();
    return rec[key];
  });
}

function adminRemove_(name, id) {
  if (['Products', 'Categories', 'Brands', 'Banners', 'Coupons'].indexOf(name) < 0) throw new Error('Unknown sheet');
  const key = ADMIN_SHEETS[name];
  return withLock_(() => {
    const r = readAll_(name).find(x => String(x[key]) === String(id));
    if (!r) throw new Error('ไม่พบรายการ');
    deleteRow_(name, r._row);
    clearCatalogCache_();
    return true;
  });
}

function adjustPoints_(memberId, change, reason, me) {
  if (!isFinite(change) || !change) throw new Error('จำนวนคะแนนไม่ถูกต้อง');
  addPoints_(String(memberId), Math.round(change), reason + ' (' + me.email + ')', '');
  return publicMember_(findMemberById_(memberId));
}

function setRole_(memberId, role) {
  if (['member', 'admin'].indexOf(role) < 0) throw new Error('สิทธิ์ไม่ถูกต้อง');
  const m = findMemberById_(memberId);
  if (!m) throw new Error('ไม่พบสมาชิก');
  if (role === 'member' && m.role === 'admin' &&
    readAll_('Members').filter(x => String(x.role) === 'admin').length <= 1) {
    throw new Error('ต้องมีแอดมินอย่างน้อย 1 คน');
  }
  updateRow_('Members', m._row, { role: role });
  return true;
}

function adminDashboard_() {
  const orders = readAll_('Orders').map(orderOut_);
  const valid = orders.filter(o => o.status !== 'cancelled');
  const tz = 'Asia/Bangkok';
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    days.push({ day: Utilities.formatDate(d, tz, 'yyyy-MM-dd'), total: 0, orders: 0 });
  }
  const top = {};
  valid.forEach(o => {
    const key = o.createdAt ? Utilities.formatDate(new Date(o.createdAt), tz, 'yyyy-MM-dd') : '';
    const day = days.find(d => d.day === key);
    if (day) { day.total += o.total; day.orders += 1; }
    o.items.forEach(it => {
      top[it.id] = top[it.id] || { id: it.id, name: it.name, qty: 0, revenue: 0 };
      top[it.id].qty += num_(it.qty);
      top[it.id].revenue += num_(it.qty) * num_(it.price);
    });
  });
  const statusCount = {};
  ORDER_STATUSES.forEach(s => { statusCount[s] = 0; });
  orders.forEach(o => { statusCount[o.status] = (statusCount[o.status] || 0) + 1; });
  const revenue = valid.reduce((s, o) => s + o.total, 0);
  const products = readAll_('Products');
  return {
    revenue: revenue, orders: valid.length, avg: valid.length ? revenue / valid.length : 0,
    members: readAll_('Members').length, statusCount: statusCount, days: days,
    top: Object.keys(top).map(k => top[k]).sort((a, b) => b.qty - a.qty).slice(0, 5),
    lowStock: products.filter(p => bool_(p.active) && num_(p.stock) <= 3)
      .map(p => ({ id: String(p.id), name: String(p.name), stock: num_(p.stock) })).slice(0, 10),
    recent: orders.slice(-8).reverse()
  };
}

function uploadImage_(base64, name, mimeType) {
  if (!/^image\/(png|jpe?g|webp|gif)$/.test(String(mimeType))) throw new Error('รองรับเฉพาะไฟล์รูปภาพ');
  const bytes = Utilities.base64Decode(String(base64));
  if (bytes.length > 4 * 1024 * 1024) throw new Error('ไฟล์ใหญ่เกิน 4MB');
  const folders = DriveApp.getFoldersByName('PB Mobile Images');
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder('PB Mobile Images');
  const blob = Utilities.newBlob(bytes, mimeType, String(name || 'image').replace(/[^\w.\-]/g, '_'));
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return 'https://lh3.googleusercontent.com/d/' + file.getId();
}

// ---------- setup (run from the Apps Script editor) ----------

// Creates the spreadsheet (if the script is standalone), all sheets, sample data,
// and an admin account for the script owner. The admin password is printed in the log.
function setup() {
  const props = PropertiesService.getScriptProperties();
  let book = null;
  try { book = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { book = null; }
  if (!book && !props.getProperty(SPREADSHEET_ID_PROP)) {
    book = SpreadsheetApp.create('PB Mobile - ฐานข้อมูลร้านค้า');
    props.setProperty(SPREADSHEET_ID_PROP, book.getId());
  }
  Object.keys(SHEETS).forEach(sheet_);
  const first = ss_().getSheetByName('Sheet1') || ss_().getSheetByName('ชีต1');
  if (first && first.getLastRow() === 0 && ss_().getSheets().length > 1) ss_().deleteSheet(first);

  if (!readAll_('Settings').length) {
    Object.keys(DEFAULT_SETTINGS).forEach(k => appendRow_('Settings', { key: k, value: DEFAULT_SETTINGS[k] }));
  }
  if (!readAll_('Products').length) seedSampleData_();

  const ownerEmail = normEmail_(Session.getEffectiveUser().getEmail());
  if (ownerEmail && !findMemberByEmail_(ownerEmail)) {
    const password = newToken_().slice(0, 12);
    const salt = newToken_().slice(0, 16);
    appendRow_('Members', { id: 'M' + Date.now().toString(36).toUpperCase(), email: ownerEmail, name: 'Admin',
      phone: '', passHash: hash_(password, salt), salt: salt, points: 0, role: 'admin', address: '',
      createdAt: new Date(), lastLogin: '', active: true });
    console.log('สร้างบัญชีแอดมินแล้ว อีเมล: ' + ownerEmail + '  รหัสผ่าน: ' + password +
      '  (เข้าสู่ระบบแล้วเปลี่ยนรหัสผ่านที่หน้า บัญชีของฉัน)');
  }
  clearCatalogCache_();
  console.log('ฐานข้อมูล: ' + ss_().getUrl());
}

// Resets the admin password for an email (run from the editor if you lose it).
function resetAdminPassword() {
  const email = normEmail_(Session.getEffectiveUser().getEmail());
  const m = findMemberByEmail_(email);
  if (!m) throw new Error('ไม่พบบัญชี ' + email + ' ให้รัน setup ก่อน');
  const password = newToken_().slice(0, 12);
  const salt = newToken_().slice(0, 16);
  updateRow_('Members', m._row, { salt: salt, passHash: hash_(password, salt), role: 'admin', active: true });
  console.log('รหัสผ่านใหม่ของ ' + email + ': ' + password);
}

function seedSampleData_() {
  const cats = [
    ['phone', 'มือถือ', 'phone'], ['tablet', 'แท็บเล็ต', 'tablet'], ['watch', 'สมาร์ทวอทช์', 'watch'],
    ['audio', 'หูฟังและลำโพง', 'audio'], ['accessory', 'อุปกรณ์เสริม', 'accessory'], ['gadget', 'IT และแกดเจ็ต', 'gadget']
  ];
  cats.forEach((c, i) => appendRow_('Categories', { id: c[0], name: c[1], icon: c[2], sort: i + 1, active: true }));

  const brands = ['Apple', 'Samsung', 'OPPO', 'vivo', 'Xiaomi', 'HUAWEI', 'realme', 'HONOR'];
  brands.forEach((b, i) => appendRow_('Brands', { id: b.toLowerCase(), name: b, logo: '', sort: i + 1, active: true }));

  const banners = [
    ['มือถือรุ่นใหม่ ผ่อน 0% นาน 10 เดือน', 'รับเครื่องเร็ว ส่งฟรีทั่วประเทศ', '#/c/phone', '#1f3a5f'],
    ['แท็บเล็ตเพื่อการเรียนและทำงาน', 'ลดสูงสุด 3,000 บาท', '#/c/tablet', '#3d2c5c'],
    ['หูฟังและลำโพง ลดทั้งหมวด', 'เริ่มต้นเพียง 590 บาท', '#/c/audio', '#5c3a1f'],
    ['ใช้โค้ด WELCOME100 ลดทันที 100 บาท', 'สำหรับสมาชิกใหม่ เมื่อช้อปครบ 1,000 บาท', '#/coupons', '#1f5c4a']
  ];
  banners.forEach((b, i) => appendRow_('Banners', { id: 'bn' + (i + 1), title: b[0], subtitle: b[1], image: '',
    link: b[2], color: b[3], sort: i + 1, active: true }));

  const next30 = new Date(Date.now() + 30 * 86400000);
  const next90 = new Date(Date.now() + 90 * 86400000);
  [
    ['WELCOME100', 'ส่วนลดสมาชิกใหม่', 'ลด 100 บาท เมื่อช้อปครบ 1,000 บาท', 'fixed', 100, 1000, 0, next90, 0, 1],
    ['SAVE5', 'ลด 5%', 'ลด 5% สูงสุด 1,000 บาท เมื่อช้อปครบ 5,000 บาท', 'percent', 5, 5000, 1000, next30, 200, 0],
    ['AUDIO300', 'ลดหูฟัง 300', 'ลด 300 บาท เมื่อช้อปครบ 3,000 บาท', 'fixed', 300, 3000, 0, next30, 100, 0]
  ].forEach(c => appendRow_('Coupons', { code: c[0], name: c[1], description: c[2], type: c[3], value: c[4],
    minSpend: c[5], maxDiscount: c[6], startAt: '', endAt: c[7], usageLimit: c[8], perMember: c[9], used: 0,
    active: true }));

  // id, name, brand, category, price, compareAt, stock, colors, specs, isNew, isBestSeller
  const P = [
    ['iPhone 17 128GB', 'apple', 'phone', 32900, 0, 15, 'ดำ\nขาว\nน้ำเงิน', 'หน้าจอ: 6.3 นิ้ว\nความจุ: 128GB\nกล้องหลัง: 48MP', 1, 1],
    ['iPhone 17 Pro 256GB', 'apple', 'phone', 45900, 0, 8, 'ไทเทเนียมดำ\nไทเทเนียมเงิน', 'หน้าจอ: 6.3 นิ้ว\nความจุ: 256GB\nกล้องหลัง: 48MP x3', 1, 1],
    ['Galaxy S26 Ultra 256GB', 'samsung', 'phone', 46900, 49900, 10, 'ดำ\nเทา\nม่วง', 'หน้าจอ: 6.9 นิ้ว\nความจุ: 256GB\nแบตเตอรี่: 5000mAh', 1, 1],
    ['Galaxy A57 5G 8/256GB', 'samsung', 'phone', 13999, 15999, 25, 'ดำ\nฟ้า\nเขียว', 'หน้าจอ: 6.7 นิ้ว\nแรม: 8GB\nความจุ: 256GB', 0, 1],
    ['OPPO Reno15 5G 12/256GB', 'oppo', 'phone', 16990, 17990, 20, 'ทอง\nดำ', 'หน้าจอ: 6.7 นิ้ว\nแรม: 12GB\nชาร์จไว: 80W', 1, 0],
    ['OPPO A6 Pro 8/256GB', 'oppo', 'phone', 8999, 9999, 30, 'ดำ\nม่วง', 'หน้าจอ: 6.7 นิ้ว\nแบตเตอรี่: 6000mAh', 0, 1],
    ['vivo V60 5G 12/256GB', 'vivo', 'phone', 15999, 0, 18, 'เทา\nชมพู', 'หน้าจอ: 6.77 นิ้ว\nกล้องหน้า: 50MP', 1, 0],
    ['vivo Y39 5G 8/128GB', 'vivo', 'phone', 6999, 7499, 40, 'ดำ\nฟ้า', 'หน้าจอ: 6.68 นิ้ว\nแบตเตอรี่: 6500mAh', 0, 1],
    ['Xiaomi 17 12/512GB', 'xiaomi', 'phone', 27990, 29990, 12, 'ดำ\nขาว', 'หน้าจอ: 6.36 นิ้ว\nความจุ: 512GB', 1, 0],
    ['Redmi Note 15 Pro 8/256GB', 'xiaomi', 'phone', 9990, 10990, 35, 'ดำ\nฟ้า\nม่วง', 'หน้าจอ: 6.67 นิ้ว\nกล้องหลัง: 200MP', 0, 1],
    ['HUAWEI nova 14 12/512GB', 'huawei', 'phone', 15999, 0, 10, 'ดำ\nขาว', 'หน้าจอ: 6.7 นิ้ว\nความจุ: 512GB', 1, 0],
    ['realme 15 5G 12/256GB', 'realme', 'phone', 11999, 12999, 15, 'เงิน\nเขียว', 'หน้าจอ: 6.8 นิ้ว\nแบตเตอรี่: 7000mAh', 0, 0],
    ['iPad Air 11 นิ้ว Wi-Fi 128GB', 'apple', 'tablet', 23900, 0, 10, 'เทา\nฟ้า\nม่วง', 'หน้าจอ: 11 นิ้ว\nชิป: M-series', 1, 1],
    ['Galaxy Tab S11 128GB', 'samsung', 'tablet', 27900, 29900, 8, 'เทา\nเงิน', 'หน้าจอ: 11 นิ้ว\nปากกา: S Pen ในกล่อง', 1, 0],
    ['Xiaomi Pad 8 8/256GB', 'xiaomi', 'tablet', 12990, 13990, 14, 'เทา\nฟ้า', 'หน้าจอ: 11.2 นิ้ว\nแบตเตอรี่: 9000mAh', 0, 1],
    ['Apple Watch Series 11 GPS 42mm', 'apple', 'watch', 14900, 0, 12, 'ดำ\nเงิน\nชมพู', 'หน้าจอ: 42mm\nกันน้ำ: 50m', 1, 0],
    ['Galaxy Watch8 44mm', 'samsung', 'watch', 11900, 12900, 15, 'ดำ\nเงิน', 'หน้าจอ: 44mm\nแบตเตอรี่: 40 ชม.', 0, 1],
    ['HUAWEI WATCH GT 6 46mm', 'huawei', 'watch', 7990, 8990, 20, 'ดำ\nน้ำตาล', 'แบตเตอรี่: 14 วัน\nGPS: มี', 0, 1],
    ['AirPods Pro 3', 'apple', 'audio', 8990, 0, 25, 'ขาว', 'ตัดเสียงรบกวน: มี\nแบตเตอรี่: 6 ชม.', 1, 1],
    ['Galaxy Buds4 Pro', 'samsung', 'audio', 7490, 7990, 20, 'ขาว\nเทา', 'ตัดเสียงรบกวน: มี', 1, 0],
    ['HUAWEI FreeClip 2', 'huawei', 'audio', 5999, 6499, 15, 'ดำ\nขาว\nม่วง', 'รูปแบบ: แบบหนีบหู\nแบตเตอรี่: 9 ชม.', 1, 0],
    ['Redmi Buds 7 Pro', 'xiaomi', 'audio', 1990, 2290, 50, 'ดำ\nขาว', 'ตัดเสียงรบกวน: มี\nแบตเตอรี่: 10 ชม.', 0, 1],
    ['สายชาร์จ USB-C 1 เมตร 60W', 'xiaomi', 'accessory', 290, 390, 100, 'ขาว\nดำ', 'ความยาว: 1 เมตร\nกำลังไฟ: 60W', 0, 1],
    ['หัวชาร์จเร็ว 45W USB-C', 'samsung', 'accessory', 1290, 1490, 60, 'ดำ\nขาว', 'กำลังไฟ: 45W\nพอร์ต: USB-C', 0, 1],
    ['พาวเวอร์แบงก์ 20000mAh 33W', 'xiaomi', 'accessory', 1290, 1590, 40, 'ดำ', 'ความจุ: 20000mAh\nกำลังไฟ: 33W', 0, 0],
    ['เคสใส iPhone 17 MagSafe', 'apple', 'accessory', 1790, 0, 30, 'ใส', 'รองรับ: MagSafe', 1, 0],
    ['ลำโพงบลูทูธพกพา กันน้ำ IP67', 'xiaomi', 'gadget', 1490, 1990, 25, 'ดำ\nฟ้า', 'กันน้ำ: IP67\nแบตเตอรี่: 12 ชม.', 0, 1],
    ['กล้องวงจรปิด Wi-Fi 2K', 'xiaomi', 'gadget', 1190, 1490, 30, 'ขาว', 'ความละเอียด: 2K\nมุมมอง: 360 องศา', 1, 0]
  ];
  const now = new Date();
  P.forEach((r, i) => {
    appendRow_('Products', {
      id: 'P' + String(i + 1).padStart(3, '0'), sku: 'SKU' + String(1001 + i), name: r[0], brand: r[1],
      category: r[2], price: r[3], compareAt: r[4], stock: r[5], images: '', colors: r[6], specs: r[7],
      description: 'สินค้าของแท้ ประกันศูนย์ไทย พร้อมส่ง (ข้อมูลตัวอย่าง แก้ไขได้ในหลังร้าน)', tags: '',
      isNew: !!r[8], isBestSeller: !!r[9], active: true, sold: r[9] ? 20 + i : i, createdAt: new Date(now.getTime() - i * 3600000),
      updatedAt: now
    });
  });
}
