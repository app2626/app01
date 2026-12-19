// PB Mobile store - Google Apps Script backend.
// Uses the spreadsheet this script is bound to ("Pre booking2027"); no sheet id needed.
// Existing sheets (Products, Orders, Members) are read and written in their own column
// format. The store adds its own sheets beside them and never adds columns to Products
// or Members. Every sheet is read by header name, so columns can be reordered.

const SPREADSHEET_ID_PROP = 'SPREADSHEET_ID';
const SESSION_DAYS = 30;
const CATALOG_CACHE_KEY = 'catalog_v2';
const WEB_BRANCH = 'ONLINE';
const STAFF_ROLES = ['admin', 'manager'];
const MIN_STAFF_PASSWORD = 8;

// Sheets that belong to the store; created if missing.
const SHEETS = {
  Settings: ['key', 'value', 'note'],
  Categories: ['id', 'name', 'icon', 'sort', 'active'],
  Brands: ['id', 'name', 'logo', 'sort', 'active'],
  ProductInfo: ['model', 'brand', 'displayName', 'description', 'specs', 'isNew', 'isBestSeller', 'sort'],
  Banners: ['id', 'title', 'subtitle', 'image', 'link', 'color', 'sort', 'active'],
  Coupons: ['code', 'name', 'description', 'type', 'value', 'minSpend', 'maxDiscount', 'startAt', 'endAt',
    'usageLimit', 'perMember', 'used', 'active'],
  Customers: ['id', 'email', 'name', 'phone', 'passHash', 'salt', 'points', 'address', 'createdAt',
    'lastLogin', 'active'],
  Sessions: ['token', 'memberId', 'createdAt', 'expiresAt'],
  PointsLog: ['at', 'memberId', 'change', 'balance', 'reason', 'orderId'],
  Subscribers: ['email', 'createdAt']
};

// Existing sheets: column names as they are in the spreadsheet.
const P = { sku: 'SKU', name: 'Product Name', model: 'Model', memory: 'Memory', color: 'Color', price: 'Price',
  compareAt: 'Original Price', stock: 'Stock', unit: 'Unit', category: 'Category', image: 'Image URL',
  status: 'Status' };
const PRODUCT_COLUMNS = Object.keys(P).map(k => P[k]);
const PRODUCT_ON = 'เปิด';

const O = { id: 'OrderID', at: 'Timestamp', branch: 'Branch Code', name: 'Customer Name', phone: 'Contact Number',
  email: 'Email', sku: 'SKU', product: 'Product Name', qty: 'Qty', price: 'Unit Price', promo: 'Promo',
  remark: 'Remark', rowTotal: 'Row Total', requestId: 'Client Request ID', campaign: 'Campaign',
  status: 'Order Status',
  // added once, at the end of the Orders header, for web orders
  customerId: 'Customer ID', address: 'Address', payment: 'Payment', discount: 'Discount',
  pointsUsed: 'Points Used', shipping: 'Shipping', total: 'Order Total', pointsEarned: 'Points Earned',
  tracking: 'Tracking No', updatedAt: 'Updated At' };
const ORDER_EXTRA_COLUMNS = ['Customer ID', 'Address', 'Payment', 'Discount', 'Points Used', 'Shipping',
  'Order Total', 'Points Earned', 'Tracking No', 'Updated At'];

const M = { user: 'Username', password: 'Password', role: 'Role', name: 'Name', branch: 'Branch Code' };

const ORDER_STATUSES = ['pending', 'paid', 'packing', 'shipped', 'completed', 'cancelled'];
const STATUS_LABELS = { pending: 'รอชำระเงิน', paid: 'ชำระเงินแล้ว', packing: 'กำลังเตรียมสินค้า',
  shipped: 'จัดส่งแล้ว', completed: 'สำเร็จ', cancelled: 'ยกเลิก' };
const PAYMENT_LABELS = { transfer: 'โอนเงิน', cod: 'เก็บเงินปลายทาง', card: 'บัตรเครดิต/ผ่อน' };

const DEFAULT_SETTINGS = {
  storeName: 'PB Mobile',
  tagline: 'มือถือ สมาร์ทวอทช์ และหูฟัง ของแท้ ส่งไว ผ่อนได้',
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
      if (!me.staff) throw new Error('ไม่มีสิทธิ์เข้าถึง');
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
  updateProfile: (p, token) => updateProfile_(requireCustomer_(token), p),
  changePassword: (p, token) => changePassword_(requireCustomer_(token), p),
  checkCoupon: (p, token) => checkCouponPublic_(p, token),
  placeOrder: (p, token) => placeOrder_(p, token),
  myOrders: (p, token) => myOrders_(requireCustomer_(token)),
  trackOrder: p => trackOrder_(p),
  myPoints: (p, token) => myPoints_(requireCustomer_(token)),
  subscribe: p => subscribe_(p)
};

const ADMIN_ACTIONS = {
  dashboard: () => adminDashboard_(),
  list: p => adminList_(p.sheet),
  save: p => adminSave_(p.sheet, p.record),
  remove: p => adminRemove_(p.sheet, p.id),
  setOrderStatus: (p, me) => setOrderStatus_(p.orderId, p.status, p.trackingNo, me),
  adjustPoints: (p, me) => adjustPoints_(p.memberId, Number(p.change), p.reason || 'ปรับโดยแอดมิน', me),
  uploadImage: p => uploadImage_(p.data, p.name, p.mimeType),
  saveSettings: p => saveSettings_(p.settings)
};

// ---------- spreadsheet helpers ----------

function ss_() {
  const id = PropertiesService.getScriptProperties().getProperty(SPREADSHEET_ID_PROP);
  if (id) return SpreadsheetApp.openById(id);
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  throw new Error('สคริปต์นี้ไม่ได้ผูกกับ Google Sheet');
}

// Store-owned sheet: created when missing, missing headers appended.
function sheet_(name) {
  const book = ss_();
  const headers = SHEETS[name];
  if (!headers) return existingSheet_(name);
  let sh = book.getSheetByName(name);
  if (!sh) {
    sh = book.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    return sh;
  }
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const current = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  const missing = headers.filter(h => current.indexOf(h) < 0);
  if (missing.length) {
    const start = current.filter(String).length ? lastCol + 1 : 1;
    sh.getRange(1, start, 1, missing.length).setValues([missing]).setFontWeight('bold');
  }
  return sh;
}

// Sheet that already exists in the spreadsheet; never created or restructured here.
function existingSheet_(name) {
  const sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('ไม่พบชีต "' + name + '" ใน Google Sheet');
  return sh;
}

function ensureColumns_(sh, names) {
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const current = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  const missing = names.filter(h => current.indexOf(h) < 0);
  if (missing.length) sh.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
}

function headerMap_(sh) {
  const row = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0];
  const map = {};
  row.forEach((h, i) => { const k = String(h).trim(); if (k !== '' && !(k in map)) map[k] = i; });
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
// (Sheets would turn "0812345678" into 812345678 and "12/256" into a date).
const TEXT_KEYS = ['id', 'code', 'phone', 'salt', 'passHash', 'token', 'memberId', 'orderId', 'value',
  'SKU', 'OrderID', 'Contact Number', 'Customer ID', 'Tracking No', 'Model', 'Memory', 'model'];

function safeCell_(v, key) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date || typeof v === 'boolean') return v;
  const isText = key && TEXT_KEYS.indexOf(key) >= 0 && key !== 'value';
  if (typeof v === 'number') return isText ? "'" + v : v;
  const s = String(v);
  if (s === '') return s;
  // stop user text from being read as a formula, and keep number-like text as text
  if (/^[=+\-@]/.test(s)) return "'" + s;
  if (key && TEXT_KEYS.indexOf(key) >= 0 && /^[\d.\-\s\/]+$|^\d+e\d+$/i.test(s)) return "'" + s;
  return s;
}

function appendRow_(name, obj) {
  const sh = sheet_(name);
  const map = headerMap_(sh);
  const row = new Array(sh.getLastColumn()).fill('');
  Object.keys(obj).forEach(k => { if (k in map) row[map[k]] = safeCell_(obj[k], k); });
  sh.appendRow(row);
}

// Writes only the changed cells, so formulas and other columns are left alone.
function updateRow_(name, rowNum, patch) {
  const sh = sheet_(name);
  const map = headerMap_(sh);
  Object.keys(patch).forEach(k => {
    if (k in map) sh.getRange(rowNum, map[k] + 1).setValues([[safeCell_(patch[k], k)]]);
  });
}

function deleteRow_(name, rowNum) {
  sheet_(name).deleteRow(rowNum);
}

function bool_(v) {
  return v === true || /^(true|yes|1|y)$/i.test(String(v).trim());
}

function num_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const n = Number(String(v === undefined || v === null ? '' : v).replace(/[,\s฿]/g, ''));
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

function str_(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function clearCatalogCache_() {
  CacheService.getScriptCache().remove(CATALOG_CACHE_KEY);
}

// Drive share links do not display as <img>; turn them into a direct image link.
function imageUrl_(u) {
  const s = str_(u);
  const m = s.match(/drive\.google\.com\/.*?(?:\/d\/|[?&]id=)([\w-]{20,})/) ||
    s.match(/googleusercontent\.com\/d\/([\w-]{20,})/);
  return m ? 'https://lh3.googleusercontent.com/d/' + m[1] : s;
}

function slug_(s) {
  return str_(s).toLowerCase().replace(/[^a-z0-9ก-๙]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
}

function titleCase_(s) {
  return str_(s).toLowerCase().replace(/(^|\s)([a-z])/g, (m, a, b) => a + b.toUpperCase());
}

// ---------- settings ----------

function getSettings_() {
  const s = Object.assign({}, DEFAULT_SETTINGS);
  readAll_('Settings').forEach(r => { if (r.key) s[String(r.key)] = str_(r.value); });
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

const BRAND_WORDS = { SAMSUNG: 'Samsung', APPLE: 'Apple', IPHONE: 'Apple', IPAD: 'Apple', OPPO: 'OPPO', VIVO: 'vivo',
  XIAOMI: 'Xiaomi', REDMI: 'Xiaomi', HUAWEI: 'HUAWEI', HONOR: 'HONOR', REALME: 'realme', TG: 'TG', UKIKI: 'UKIKI',
  DAHUA: 'Dahua' };

function guessBrand_(productName, model) {
  const first = str_(productName || model).split(/\s+/)[0].toUpperCase();
  if (BRAND_WORDS[first]) return BRAND_WORDS[first];
  if (/^GALAXY/i.test(str_(model))) return 'Samsung';
  return titleCase_(first);
}

function productRows_() {
  return readAll_('Products').filter(r => str_(r[P.sku]));
}

// A category is shown when its Categories row is active; one with no row yet is shown
// unless it is a freebie category (ของแถม...).
function categoryHidden_(categories) {
  const byId = {};
  categories.forEach(c => { byId[str_(c.id)] = c; });
  return cat => (byId[cat] ? !bool_(byId[cat].active) : /ของแถม/.test(cat));
}

// Products are rows per SKU; the store shows one product per Model with its memory/colour options.
function buildProducts_(rows, info, categories, soldBySku) {
  const isHidden = categoryHidden_(categories);
  const infoBy = {};
  info.forEach(i => { infoBy[str_(i.model).toUpperCase()] = i; });
  const groups = {};
  const order = [];
  rows.forEach((r, idx) => {
    if (str_(r[P.status]) !== PRODUCT_ON) return;
    const cat = str_(r[P.category]);
    if (!cat || isHidden(cat)) return;
    const price = num_(r[P.price]);
    if (price <= 0) return;
    const model = str_(r[P.model]) || str_(r[P.name]);
    const key = model.toUpperCase();
    if (!groups[key]) {
      const inf = infoBy[key] || {};
      const brand = str_(inf.brand) || guessBrand_(r[P.name], model);
      let display = str_(inf.displayName);
      if (!display) {
        display = titleCase_(model).replace(/\b(\d+)(gb|tb|mm|w)\b/gi, (m, a, b) => a + b.toUpperCase());
        if (display.toUpperCase().indexOf(brand.toUpperCase()) !== 0) display = brand + ' ' + display;
      }
      groups[key] = {
        id: slug_(model), model: model, name: display, brand: slug_(brand), brandName: brand, category: cat,
        description: str_(inf.description), specs: lines_(inf.specs).map(l => {
          const i = l.indexOf(':');
          return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : [l, ''];
        }),
        isNew: inf.model ? bool_(inf.isNew) : true, isBestSeller: inf.model ? bool_(inf.isBestSeller) : true,
        sort: num_(inf.sort) || 0,
        variants: [], order: idx
      };
      order.push(key);
    }
    groups[key].variants.push({
      sku: str_(r[P.sku]), name: str_(r[P.name]), memory: str_(r[P.memory]), color: str_(r[P.color]),
      price: price, compareAt: num_(r[P.compareAt]), stock: Math.max(0, Math.floor(num_(r[P.stock]))),
      unit: str_(r[P.unit]), image: imageUrl_(r[P.image])
    });
  });
  return order.map(key => {
    const g = groups[key];
    const v = g.variants;
    const cheapest = v.reduce((a, b) => (b.price < a.price ? b : a), v[0]);
    const uniq = arr => arr.filter((x, i) => x && x !== '-' && arr.indexOf(x) === i);
    g.price = cheapest.price;
    g.compareAt = cheapest.compareAt;
    g.stock = v.reduce((s, x) => s + x.stock, 0);
    g.images = uniq(v.map(x => x.image));
    g.colors = uniq(v.map(x => x.color));
    g.memories = uniq(v.map(x => x.memory));
    g.sold = v.reduce((s, x) => s + (soldBySku[x.sku] || 0), 0);
    g.tags = v.map(x => x.sku + ' ' + x.name).join(' ');
    return g;
  });
}

function soldBySku_() {
  const sold = {};
  try {
    readAll_('Orders').forEach(r => {
      if (str_(r[O.status]) === STATUS_LABELS.cancelled) return;
      const sku = str_(r[O.sku]);
      if (sku) sold[sku] = (sold[sku] || 0) + num_(r[O.qty]);
    });
  } catch (e) { /* no Orders sheet yet */ }
  return sold;
}

function buildCatalog_() {
  const settings = getSettings_();
  const pub = {};
  ['storeName', 'tagline', 'phone', 'email', 'lineId', 'facebook', 'instagram', 'address', 'shippingFee',
    'freeShippingMin', 'pointsPerBaht', 'pointValue', 'maxInstallmentMonths', 'bankInfo', 'announcement']
    .forEach(k => { pub[k] = settings[k]; });
  const now = new Date();
  syncCatalogSheets_();
  const categories = readAll_('Categories');
  const products = buildProducts_(productRows_(), readAll_('ProductInfo'), categories, soldBySku_());
  const usedCats = products.map(p => p.category);
  const usedBrands = products.map(p => p.brand);
  const brandRows = readAll_('Brands');
  const brands = brandRows.filter(b => bool_(b.active) && usedBrands.indexOf(str_(b.id)) >= 0)
    .sort((a, b) => num_(a.sort) - num_(b.sort))
    .map(b => ({ id: str_(b.id), name: str_(b.name), logo: imageUrl_(b.logo) }));
  // brands found in Products but not yet listed in the Brands sheet
  products.forEach(p => {
    if (!brands.some(b => b.id === p.brand) && !brandRows.some(b => str_(b.id) === p.brand)) {
      brands.push({ id: p.brand, name: p.brandName, logo: '' });
    }
  });
  const catList = categories.filter(c => bool_(c.active) && usedCats.indexOf(str_(c.id)) >= 0)
    .sort((a, b) => num_(a.sort) - num_(b.sort))
    .map(c => ({ id: str_(c.id), name: str_(c.name) || str_(c.id), icon: str_(c.icon) }));
  usedCats.forEach(id => {
    if (!catList.some(c => c.id === id) && !categories.some(c => str_(c.id) === id)) catList.push({ id: id, name: id, icon: '' });
  });
  return {
    settings: pub,
    categories: catList,
    brands: brands,
    banners: readAll_('Banners').filter(b => bool_(b.active))
      .sort((a, b) => num_(a.sort) - num_(b.sort))
      .map(b => ({ id: str_(b.id), title: str_(b.title), subtitle: str_(b.subtitle), image: imageUrl_(b.image),
        link: str_(b.link), color: str_(b.color) })),
    coupons: readAll_('Coupons').filter(c => bool_(c.active) && couponInDate_(c, now)).map(couponOut_),
    products: products.sort((a, b) => (a.sort || 9999) - (b.sort || 9999) || a.order - b.order)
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
    if (endOfDay.getHours() === 0 && endOfDay.getMinutes() === 0) endOfDay.setHours(23, 59, 59, 999);
    if (now > endOfDay) return false;
  }
  return true;
}

function couponOut_(c) {
  return {
    code: str_(c.code).toUpperCase(), name: str_(c.name), description: str_(c.description),
    type: str_(c.type) || 'fixed', value: num_(c.value), minSpend: num_(c.minSpend),
    maxDiscount: num_(c.maxDiscount), endAt: iso_(c.endAt),
    remaining: num_(c.usageLimit) > 0 ? Math.max(0, num_(c.usageLimit) - num_(c.used)) : null
  };
}

// Returns { coupon, discount } or throws with a message the customer can read.
function evaluateCoupon_(code, subtotal, member) {
  const c = readAll_('Coupons').find(x => str_(x.code).toUpperCase() === str_(code).toUpperCase());
  if (!c || !bool_(c.active)) throw new Error('ไม่พบคูปองนี้');
  if (!couponInDate_(c, new Date())) throw new Error('คูปองนี้หมดอายุหรือยังไม่เริ่มใช้งาน');
  if (num_(c.usageLimit) > 0 && num_(c.used) >= num_(c.usageLimit)) throw new Error('คูปองนี้ถูกใช้ครบจำนวนแล้ว');
  if (subtotal < num_(c.minSpend)) throw new Error('ยอดซื้อขั้นต่ำ ' + num_(c.minSpend).toLocaleString() + ' บาท');
  if (num_(c.perMember) > 0) {
    if (!member || member.staff) throw new Error('คูปองนี้สำหรับสมาชิก กรุณาเข้าสู่ระบบ');
    const code0 = str_(c.code).toUpperCase();
    const usedByMe = webOrders_().filter(o => o.memberId === member.id && o.couponCode === code0 &&
      o.status !== 'cancelled').length;
    if (usedByMe >= num_(c.perMember)) throw new Error('คุณใช้คูปองนี้ครบสิทธิ์แล้ว');
  }
  let discount = str_(c.type) === 'percent' ? subtotal * num_(c.value) / 100 : num_(c.value);
  if (num_(c.maxDiscount) > 0) discount = Math.min(discount, num_(c.maxDiscount));
  discount = Math.floor(Math.min(discount, subtotal));
  return { coupon: c, discount: discount };
}

function checkCouponPublic_(p, token) {
  const member = token ? findSessionMember_(token) : null;
  const priced = priceItems_(p.items || []);
  const r = evaluateCoupon_(p.code || '', priced.subtotal, member);
  return { code: str_(r.coupon.code).toUpperCase(), discount: r.discount, name: str_(r.coupon.name) };
}

// ---------- customers, staff & sessions ----------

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
  return str_(e).toLowerCase();
}

function validEmail_(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

function publicMember_(m) {
  if (!m) return null;
  if (m.staff) return { id: m.id, staff: true, username: m.username, name: m.name, role: m.role, email: '', phone: '', address: '', points: 0 };
  return { id: m.id, email: m.email, name: str_(m.name), phone: str_(m.phone), address: str_(m.address),
    points: num_(m.points), role: 'customer' };
}

function customerRecord_(r) {
  return Object.assign({}, r, { id: str_(r.id), email: normEmail_(r.email) });
}

function findCustomerByEmail_(email) {
  const r = readAll_('Customers').find(m => normEmail_(m.email) === email);
  return r ? customerRecord_(r) : null;
}

function findCustomerById_(id) {
  const r = readAll_('Customers').find(m => str_(m.id) === str_(id));
  return r ? customerRecord_(r) : null;
}

function staffRows_() {
  return readAll_('Members').filter(r => str_(r[M.user]));
}

function findStaff_(username) {
  const u = str_(username).toLowerCase();
  const r = staffRows_().find(x => str_(x[M.user]).toLowerCase() === u);
  if (!r) return null;
  return { id: 'staff:' + str_(r[M.user]), staff: true, username: str_(r[M.user]), name: str_(r[M.name]) || str_(r[M.user]),
    role: str_(r[M.role]).toLowerCase(), _password: str_(r[M.password]) };
}

function startSession_(memberId) {
  const token = newToken_();
  const now = new Date();
  appendRow_('Sessions', { token: token, memberId: memberId, createdAt: now,
    expiresAt: new Date(now.getTime() + SESSION_DAYS * 86400000) });
  CacheService.getScriptCache().put('s_' + token, memberId, 21600);
  return token;
}

function findSessionMember_(token) {
  if (!token || typeof token !== 'string') return null;
  const cache = CacheService.getScriptCache();
  let memberId = cache.get('s_' + token);
  if (!memberId) {
    const s = readAll_('Sessions').find(x => x.token === token);
    if (!s || new Date(s.expiresAt) < new Date()) return null;
    memberId = str_(s.memberId);
    cache.put('s_' + token, memberId, 21600);
  }
  if (memberId.indexOf('staff:') === 0) {
    const st = findStaff_(memberId.slice(6));
    // role or password changed in the sheet ends the session
    if (!st || STAFF_ROLES.indexOf(st.role) < 0 || st._password.length < MIN_STAFF_PASSWORD) return null;
    return st;
  }
  const m = findCustomerById_(memberId);
  if (!m || String(m.active).toLowerCase() === 'false') return null;
  return m;
}

function requireMember_(token) {
  const m = findSessionMember_(token);
  if (!m) throw new Error('กรุณาเข้าสู่ระบบใหม่');
  return m;
}

function requireCustomer_(token) {
  const m = requireMember_(token);
  if (m.staff) throw new Error('บัญชีพนักงานใช้ส่วนนี้ไม่ได้ กรุณาใช้บัญชีลูกค้า');
  return m;
}

function checkPassword_(pw) {
  if (String(pw || '').length < 8) throw new Error('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
}

function register_(p) {
  const email = normEmail_(p.email);
  const name = str_(p.name).slice(0, 100);
  if (!validEmail_(email)) throw new Error('อีเมลไม่ถูกต้อง');
  if (!name) throw new Error('กรุณากรอกชื่อ');
  checkPassword_(p.password);
  return withLock_(() => {
    if (findCustomerByEmail_(email)) throw new Error('อีเมลนี้สมัครสมาชิกแล้ว');
    const salt = newToken_().slice(0, 16);
    const member = { id: 'C' + Date.now().toString(36).toUpperCase(), email: email, name: name,
      phone: str_(p.phone).slice(0, 30), passHash: hash_(p.password, salt), salt: salt, points: 0, address: '',
      createdAt: new Date(), lastLogin: new Date(), active: true };
    appendRow_('Customers', member);
    return { token: startSession_(member.id), me: publicMember_(member) };
  });
}

// Customers log in with email; staff (Members sheet) with Username.
function login_(p) {
  const id = str_(p.email);
  const cache = CacheService.getScriptCache();
  const failKey = 'fail_' + id.toLowerCase();
  const fails = num_(cache.get(failKey));
  if (fails >= 5) throw new Error('ลองเข้าสู่ระบบผิดหลายครั้ง กรุณารอ 15 นาที');
  const fail = () => { cache.put(failKey, String(fails + 1), 900); return new Error('ชื่อผู้ใช้/อีเมล หรือรหัสผ่านไม่ถูกต้อง'); };
  const password = String(p.password || '');

  if (id.indexOf('@') < 0) {
    const st = findStaff_(id);
    if (!st || !st._password || st._password !== password) throw fail();
    if (STAFF_ROLES.indexOf(st.role) < 0) throw new Error('หลังร้านใช้ได้เฉพาะ Role Admin หรือ Manager');
    if (st._password.length < MIN_STAFF_PASSWORD) {
      throw new Error('รหัสผ่านของ ' + st.username + ' สั้นเกินไปสำหรับหลังร้านที่เปิดบนอินเทอร์เน็ต ' +
        'กรุณาตั้งรหัสใหม่อย่างน้อย ' + MIN_STAFF_PASSWORD + ' ตัวอักษร ในชีต Members ช่อง Password');
    }
    cache.remove(failKey);
    return { token: startSession_(st.id), me: publicMember_(st) };
  }

  const m = findCustomerByEmail_(normEmail_(id));
  if (!m || hash_(password, str_(m.salt)) !== str_(m.passHash)) throw fail();
  if (String(m.active).toLowerCase() === 'false') throw new Error('บัญชีนี้ถูกระงับ');
  cache.remove(failKey);
  updateRow_('Customers', m._row, { lastLogin: new Date() });
  return { token: startSession_(m.id), me: publicMember_(m) };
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
    name: (str_(p.name) || m.name).slice(0, 100),
    phone: str_(p.phone).slice(0, 30),
    address: str_(p.address).slice(0, 500)
  };
  updateRow_('Customers', m._row, patch);
  return publicMember_(Object.assign(m, patch));
}

function changePassword_(m, p) {
  if (hash_(String(p.current || ''), str_(m.salt)) !== str_(m.passHash)) throw new Error('รหัสผ่านเดิมไม่ถูกต้อง');
  checkPassword_(p.next);
  const salt = newToken_().slice(0, 16);
  updateRow_('Customers', m._row, { salt: salt, passHash: hash_(p.next, salt) });
  return true;
}

function myPoints_(m) {
  return {
    balance: num_(m.points),
    log: readAll_('PointsLog').filter(r => str_(r.memberId) === m.id)
      .map(r => ({ at: iso_(r.at), change: num_(r.change), balance: num_(r.balance), reason: str_(r.reason),
        orderId: str_(r.orderId) }))
      .reverse().slice(0, 100)
  };
}

function addPoints_(memberId, change, reason, orderId) {
  if (!change) return;
  const m = findCustomerById_(memberId);
  if (!m) return;
  const balance = Math.max(0, num_(m.points) + change);
  updateRow_('Customers', m._row, { points: balance });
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

// ---------- orders (existing Orders sheet, one row per SKU) ----------

// Prices and stock always come from the Products sheet, never from the client.
function priceItems_(items) {
  if (!Array.isArray(items) || !items.length) throw new Error('ตะกร้าสินค้าว่าง');
  const rows = productRows_();
  const isHidden = categoryHidden_(readAll_('Categories'));
  let subtotal = 0;
  const lines = items.slice(0, 50).map(it => {
    const r = rows.find(x => str_(x[P.sku]) === str_(it.sku));
    if (!r || str_(r[P.status]) !== PRODUCT_ON || isHidden(str_(r[P.category])) || num_(r[P.price]) <= 0) {
      throw new Error('มีสินค้าที่ไม่พร้อมขายในตะกร้า');
    }
    const qty = Math.floor(num_(it.qty));
    if (qty < 1 || qty > 10) throw new Error('จำนวนสินค้าไม่ถูกต้อง');
    const price = num_(r[P.price]);
    subtotal += price * qty;
    return { sku: str_(r[P.sku]), name: str_(r[P.name]), qty: qty, price: price, _r: r };
  });
  return { lines: lines, subtotal: subtotal };
}

function shippingFor_(amount, settings) {
  const fee = num_(settings.shippingFee);
  const freeMin = num_(settings.freeShippingMin);
  if (fee <= 0) return 0;
  return freeMin > 0 && amount >= freeMin ? 0 : fee;
}

function ordersSheet_() {
  const sh = existingSheet_('Orders');
  ensureColumns_(sh, ORDER_EXTRA_COLUMNS);
  return sh;
}

function statusKey_(label) {
  const s = str_(label);
  const k = Object.keys(STATUS_LABELS).find(x => STATUS_LABELS[x] === s || x === s);
  return k || 'pending';
}

// Web orders grouped by OrderID (rows with Branch Code = ONLINE)
function webOrders_() {
  let rows;
  try { rows = readAll_('Orders'); } catch (e) { return []; }
  const by = {};
  const list = [];
  rows.forEach(r => {
    if (str_(r[O.branch]) !== WEB_BRANCH) return;
    const id = str_(r[O.id]);
    if (!id) return;
    if (!by[id]) {
      by[id] = {
        orderId: id, createdAt: iso_(r[O.at]), memberId: str_(r[O.customerId]), email: str_(r[O.email]),
        name: str_(r[O.name]), phone: str_(r[O.phone]), address: str_(r[O.address]), items: [],
        subtotal: 0, discount: num_(r[O.discount]), couponCode: str_(r[O.promo]).toUpperCase(),
        pointsUsed: num_(r[O.pointsUsed]), shipping: num_(r[O.shipping]), total: num_(r[O.total]),
        payment: Object.keys(PAYMENT_LABELS).find(k => PAYMENT_LABELS[k] === str_(r[O.payment])) || str_(r[O.payment]),
        status: statusKey_(r[O.status]), pointsEarned: num_(r[O.pointsEarned]), trackingNo: str_(r[O.tracking]),
        note: str_(r[O.remark]), requestId: str_(r[O.requestId]), updatedAt: iso_(r[O.updatedAt]), _rows: []
      };
      list.push(by[id]);
    }
    const o = by[id];
    o.items.push({ sku: str_(r[O.sku]), name: str_(r[O.product]), qty: num_(r[O.qty]), price: num_(r[O.price]) });
    o.subtotal += num_(r[O.rowTotal]) || num_(r[O.qty]) * num_(r[O.price]);
    o._rows.push(r._row);
  });
  return list;
}

function orderOut_(o) {
  const out = Object.assign({}, o);
  delete out._rows;
  delete out.requestId;
  return out;
}

function newOrderId_(existing) {
  const d = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyMMdd');
  let id;
  do {
    id = 'WEB' + d + String(Math.floor(Math.random() * 9000) + 1000);
  } while (existing.some(o => o.orderId === id));
  return id;
}

function placeOrder_(p, token) {
  const member0 = token ? findSessionMember_(token) : null;
  const member = member0 && !member0.staff ? member0 : null;
  const name = str_(p.name).slice(0, 100);
  const phone = String(p.phone || '').replace(/[^\d+]/g, '').slice(0, 20);
  const address = str_(p.address).slice(0, 500);
  const email = normEmail_(p.email || (member && member.email));
  const requestId = str_(p.requestId).slice(0, 64);
  if (!name || phone.length < 9 || !address) throw new Error('กรุณากรอกชื่อ เบอร์โทร และที่อยู่จัดส่งให้ครบ');
  if (email && !validEmail_(email)) throw new Error('อีเมลไม่ถูกต้อง');
  const payment = PAYMENT_LABELS[p.payment] ? p.payment : 'transfer';

  return withLock_(() => {
    const settings = getSettings_();
    const existing = webOrders_();
    // the same checkout sent twice (double click, retry) returns the first order
    if (requestId) {
      const dup = existing.find(o => o.requestId === requestId);
      if (dup) return { orderId: dup.orderId, total: dup.total, payment: dup.payment, bankInfo: settings.bankInfo };
    }
    const priced = priceItems_(p.items);
    const need = {};
    priced.lines.forEach(l => { need[l.sku] = (need[l.sku] || 0) + l.qty; });
    priced.lines.forEach(l => {
      const stock = Math.floor(num_(l._r[P.stock]));
      if (stock < need[l.sku]) throw new Error('สินค้า "' + l.name + '" เหลือ ' + Math.max(0, stock) + ' ชิ้น');
    });

    let discount = 0;
    let coupon = null;
    if (p.couponCode) {
      const r = evaluateCoupon_(p.couponCode, priced.subtotal, member);
      discount = r.discount;
      coupon = r.coupon;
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
    const pointsEarned = member ? Math.floor(total / (num_(settings.pointsPerBaht) || 100)) : 0;

    const orderId = newOrderId_(existing);
    const now = new Date();
    const sh = ordersSheet_();
    const map = headerMap_(sh);
    const width = sh.getLastColumn();
    const couponCode = coupon ? str_(coupon.code).toUpperCase() : '';
    const rows = priced.lines.map(l => {
      const rec = {};
      rec[O.id] = orderId; rec[O.at] = now; rec[O.branch] = WEB_BRANCH; rec[O.name] = name; rec[O.phone] = phone;
      rec[O.email] = email; rec[O.sku] = l.sku; rec[O.product] = l.name; rec[O.qty] = l.qty; rec[O.price] = l.price;
      rec[O.promo] = couponCode; rec[O.remark] = str_(p.note).slice(0, 500); rec[O.rowTotal] = l.price * l.qty;
      rec[O.requestId] = requestId; rec[O.campaign] = 'ONLINE STORE'; rec[O.status] = STATUS_LABELS.pending;
      rec[O.customerId] = member ? member.id : ''; rec[O.address] = address; rec[O.payment] = PAYMENT_LABELS[payment];
      rec[O.discount] = discount; rec[O.pointsUsed] = pointsUsed; rec[O.shipping] = shipping; rec[O.total] = total;
      rec[O.pointsEarned] = pointsEarned; rec[O.tracking] = ''; rec[O.updatedAt] = now;
      const row = new Array(width).fill('');
      Object.keys(rec).forEach(k => { if (k in map) row[map[k]] = safeCell_(rec[k], k); });
      return row;
    });
    const start = sh.getLastRow() + 1;
    sh.getRange(start, 1, rows.length, width).setValues(rows);

    // take the sold quantity out of Products.Stock
    Object.keys(need).forEach(sku => {
      const r = priced.lines.find(l => l.sku === sku)._r;
      updateRow_('Products', r._row, { [P.stock]: Math.floor(num_(r[P.stock])) - need[sku] });
    });
    if (coupon) updateRow_('Coupons', coupon._row, { used: num_(coupon.used) + 1 });
    if (pointsUsed) addPoints_(member.id, -pointsUsed, 'ใช้คะแนนเป็นส่วนลด', orderId);
    if (member && !member.address) updateRow_('Customers', member._row, { address: address });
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

function myOrders_(m) {
  return webOrders_().filter(o => o.memberId === m.id).map(orderOut_).reverse();
}

function trackOrder_(p) {
  const id = str_(p.orderId).toUpperCase();
  const phone = String(p.phone || '').replace(/[^\d+]/g, '');
  const o = webOrders_().find(x => x.orderId.toUpperCase() === id);
  if (!o || !phone || o.phone.replace(/[^\d+]/g, '') !== phone) {
    throw new Error('ไม่พบคำสั่งซื้อ ตรวจสอบเลขคำสั่งซื้อและเบอร์โทรอีกครั้ง');
  }
  const out = orderOut_(o);
  delete out.email;
  return out;
}

function setOrderStatus_(orderId, status, trackingNo) {
  if (ORDER_STATUSES.indexOf(status) < 0) throw new Error('สถานะไม่ถูกต้อง');
  return withLock_(() => {
    const o = webOrders_().find(x => x.orderId === str_(orderId));
    if (!o) throw new Error('ไม่พบคำสั่งซื้อ');
    const prev = o.status;
    if (prev === 'cancelled' && status !== 'cancelled') throw new Error('คำสั่งซื้อที่ยกเลิกแล้วเปลี่ยนสถานะไม่ได้');
    const now = new Date();
    const patch = { [O.status]: STATUS_LABELS[status], [O.updatedAt]: now };
    if (trackingNo !== undefined) patch[O.tracking] = str_(trackingNo).slice(0, 60);
    ordersSheet_();

    if (status === 'cancelled' && prev !== 'cancelled') {
      const rows = productRows_();
      o.items.forEach(it => {
        const r = rows.find(x => str_(x[P.sku]) === it.sku);
        if (r) {
          r[P.stock] = Math.floor(num_(r[P.stock])) + it.qty;
          updateRow_('Products', r._row, { [P.stock]: r[P.stock] });
        }
      });
      if (o.couponCode) {
        const c = readAll_('Coupons').find(x => str_(x.code).toUpperCase() === o.couponCode);
        if (c) updateRow_('Coupons', c._row, { used: Math.max(0, num_(c.used) - 1) });
      }
      if (o.memberId && o.pointsUsed) addPoints_(o.memberId, o.pointsUsed, 'คืนคะแนน (ยกเลิกคำสั่งซื้อ)', o.orderId);
      if (o.memberId && prev === 'completed' && o.pointsEarned) {
        addPoints_(o.memberId, -o.pointsEarned, 'หักคะแนนที่ได้รับ (ยกเลิกคำสั่งซื้อ)', o.orderId);
      }
    }
    // points are credited once, when the order is completed
    if (status === 'completed' && prev !== 'completed' && o.memberId && o.pointsEarned) {
      addPoints_(o.memberId, o.pointsEarned, 'คะแนนจากคำสั่งซื้อ', o.orderId);
    }
    o._rows.forEach(rowNum => updateRow_('Orders', rowNum, patch));
    clearCatalogCache_();
    o.status = status;
    if (trackingNo !== undefined) o.trackingNo = patch[O.tracking];
    o.updatedAt = iso_(now);
    return orderOut_(o);
  });
}

// ---------- admin ----------

// key: column that identifies a row; fields: columns the back office may write.
const ADMIN_SHEETS = {
  Products: { key: P.sku, fields: PRODUCT_COLUMNS },
  ProductInfo: { key: 'model', fields: SHEETS.ProductInfo },
  Categories: { key: 'id', fields: SHEETS.Categories },
  Brands: { key: 'id', fields: SHEETS.Brands },
  Banners: { key: 'id', fields: SHEETS.Banners },
  Coupons: { key: 'code', fields: SHEETS.Coupons }
};

function adminList_(name) {
  if (name === 'Orders') return webOrders_().map(orderOut_).reverse();
  if (name === 'Customers') {
    return readAll_('Customers').map(r => Object.assign(publicMember_(customerRecord_(r)), {
      createdAt: iso_(r.createdAt), lastLogin: iso_(r.lastLogin), active: r.active === '' ? true : bool_(r.active) }));
  }
  const cfg = ADMIN_SHEETS[name];
  if (!cfg) throw new Error('Unknown sheet');
  return readAll_(name).filter(r => str_(r[cfg.key])).map(r => {
    const o = {};
    cfg.fields.forEach(k => { o[k] = r[k] instanceof Date ? iso_(r[k]) : (r[k] === undefined ? '' : r[k]); });
    return o;
  });
}

function adminSave_(name, record) {
  const cfg = ADMIN_SHEETS[name];
  if (!cfg) throw new Error('Unknown sheet');
  const key = cfg.key;
  const rec = {};
  cfg.fields.forEach(k => { if (record && k in record) rec[k] = record[k]; });
  if (name === 'Coupons') rec.code = str_(rec.code).toUpperCase();
  ['startAt', 'endAt'].forEach(k => { if (rec[k]) rec[k] = new Date(rec[k]); });
  if (rec[key] !== undefined) rec[key] = str_(rec[key]);
  return withLock_(() => {
    const rows = readAll_(name);
    const existing = rec[key] ? rows.find(r => str_(r[key]) === rec[key]) : null;
    if (!existing) {
      if (!rec[key]) {
        if (name === 'Banners') rec[key] = 'bn' + Date.now().toString(36);
        else throw new Error('กรุณากรอก ' + key);
      }
      if (name === 'Products' && !rec[P.status]) rec[P.status] = PRODUCT_ON;
      if (name === 'Coupons') rec.used = 0;
      if (rec.active === undefined && SHEETS[name] && SHEETS[name].indexOf('active') >= 0) rec.active = true;
      appendRow_(name, rec);
    } else {
      if (name === 'Coupons') delete rec.used;
      updateRow_(name, existing._row, rec);
    }
    clearCatalogCache_();
    return rec[key];
  });
}

function adminRemove_(name, id) {
  const cfg = ADMIN_SHEETS[name];
  if (!cfg || name === 'Products') throw new Error('ลบสินค้าไม่ได้จากหลังร้าน ให้ตั้ง Status เป็นปิดแทน');
  return withLock_(() => {
    const r = readAll_(name).find(x => str_(x[cfg.key]) === str_(id));
    if (!r) throw new Error('ไม่พบรายการ');
    deleteRow_(name, r._row);
    clearCatalogCache_();
    return true;
  });
}

function adjustPoints_(memberId, change, reason, me) {
  if (!isFinite(change) || !change) throw new Error('จำนวนคะแนนไม่ถูกต้อง');
  if (!findCustomerById_(memberId)) throw new Error('ไม่พบลูกค้า');
  addPoints_(str_(memberId), Math.round(change), reason + ' (' + me.username + ')', '');
  return publicMember_(findCustomerById_(memberId));
}

function adminDashboard_() {
  const orders = webOrders_();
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
      top[it.sku] = top[it.sku] || { id: it.sku, name: it.name, qty: 0, revenue: 0 };
      top[it.sku].qty += it.qty;
      top[it.sku].revenue += it.qty * it.price;
    });
  });
  const statusCount = {};
  ORDER_STATUSES.forEach(s => { statusCount[s] = 0; });
  orders.forEach(o => { statusCount[o.status] = (statusCount[o.status] || 0) + 1; });
  const revenue = valid.reduce((s, o) => s + o.total, 0);
  const shown = getCatalog_().products;
  const lowStock = [];
  shown.forEach(p => p.variants.forEach(v => {
    if (v.stock <= 3) lowStock.push({ id: v.sku, name: v.name, stock: v.stock });
  }));
  return {
    revenue: revenue, orders: valid.length, avg: valid.length ? revenue / valid.length : 0,
    members: readAll_('Customers').length, statusCount: statusCount, days: days,
    top: Object.keys(top).map(k => top[k]).sort((a, b) => b.qty - a.qty).slice(0, 5),
    lowStock: lowStock.slice(0, 10),
    recent: orders.slice(-8).reverse().map(orderOut_)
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

// ---------- catalog sheets sync ----------

// Adds a Categories, Brands and ProductInfo row for anything new in Products, and the
// first banners and coupon once. Runs with every catalog rebuild (at most every 5 minutes),
// so products added to the Products sheet show up without running setup again.
function syncCatalogSheets_() {
  const rows = productRows_();
  const ICON = { 'โมบาย': 'phone', 'มือถือ': 'phone', 'แท็บเล็ต': 'tablet', 'สมาร์ทวอทช์': 'watch', 'หูฟัง': 'audio' };
  const NAME = { 'โมบาย': 'มือถือ' };
  const cats = readAll_('Categories');
  rows.forEach(r => {
    const c = str_(r[P.category]);
    if (!c || cats.some(x => str_(x.id) === c)) return;
    const freebie = /ของแถม/.test(c);
    const rec = { id: c, name: NAME[c] || c, icon: ICON[c] || (freebie ? 'tag' : 'gadget'), sort: cats.length + 1,
      active: !freebie };
    appendRow_('Categories', rec);
    cats.push(rec);
  });

  const brands = readAll_('Brands');
  const info = readAll_('ProductInfo');
  rows.forEach(r => {
    const model = str_(r[P.model]) || str_(r[P.name]);
    if (!model) return;
    const brand = guessBrand_(r[P.name], model);
    if (!brands.some(b => str_(b.id) === slug_(brand))) {
      const rec = { id: slug_(brand), name: brand, logo: '', sort: brands.length + 1, active: true };
      appendRow_('Brands', rec);
      brands.push(rec);
    }
    if (!info.some(i => str_(i.model).toUpperCase() === model.toUpperCase())) {
      const isPhone = ICON[str_(r[P.category])] === 'phone';
      const rec = { model: model, brand: brand, displayName: '', description: '', specs: '',
        isNew: true, isBestSeller: isPhone, sort: '' };
      appendRow_('ProductInfo', rec);
      info.push(rec);
    }
  });

  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('STORE_SEEDED') === '1') return;
  if (!readAll_('Settings').length) {
    Object.keys(DEFAULT_SETTINGS).forEach(k => appendRow_('Settings', { key: k, value: DEFAULT_SETTINGS[k] }));
  }
  if (!readAll_('Banners').length) {
    [
      ['Galaxy Z Fold8 | Z Flip8 พร้อมส่งแล้ว', 'ผ่อน 0% นาน 10 เดือน ส่งฟรีทั่วประเทศ', 'โมบาย', '#1f3a5f'],
      ['Galaxy Watch9 สมาร์ทวอทช์รุ่นใหม่', 'ดูแลสุขภาพได้ทุกวัน', 'สมาร์ทวอทช์', '#3d2c5c'],
      ['Galaxy Buds4 | Buds4 Pro', 'เสียงคมชัด ตัดเสียงรบกวน', 'หูฟัง', '#5c3a1f']
    ].forEach((b, i) => appendRow_('Banners', { id: 'bn' + (i + 1), title: b[0], subtitle: b[1], image: '',
      link: '#/c/' + encodeURIComponent(b[2]), color: b[3], sort: i + 1, active: true }));
  }
  if (!readAll_('Coupons').length) {
    appendRow_('Coupons', { code: 'WELCOME500', name: 'ส่วนลดสมาชิกใหม่', description: 'ลด 500 บาท เมื่อช้อปครบ 10,000 บาท',
      type: 'fixed', value: 500, minSpend: 10000, maxDiscount: 0, startAt: '', endAt: new Date(Date.now() + 90 * 86400000),
      usageLimit: 0, perMember: 1, used: 0, active: true });
  }
  props.setProperty('STORE_SEEDED', '1');
}

// ---------- setup (optional, run from the Apps Script editor) ----------

// Checks the existing sheets, creates the store's own sheets and fills them from Products.
// Safe to run again: it only adds what is missing and never changes Products, Orders or Members rows.
function setup() {
  ['Products', 'Orders', 'Members'].forEach(existingSheet_);
  Object.keys(SHEETS).forEach(sheet_);
  ordersSheet_();
  syncCatalogSheets_();
  clearCatalogCache_();

  const models = getCatalog_().products.length;
  const staff = staffRows_().filter(r => STAFF_ROLES.indexOf(str_(r[M.role]).toLowerCase()) >= 0);
  const ready = staff.filter(r => str_(r[M.password]).length >= MIN_STAFF_PASSWORD).map(r => str_(r[M.user]));
  console.log('พร้อมขาย: ' + models + ' รุ่น จาก ' + productRows_().length + ' SKU ในชีต Products');
  console.log(ready.length
    ? 'บัญชีที่เข้าหลังร้านได้: ' + ready.join(', ')
    : 'ยังไม่มีบัญชี Admin/Manager ที่รหัสผ่านยาว ' + MIN_STAFF_PASSWORD + ' ตัวขึ้นไป ' +
      'ให้ตั้งรหัสใหม่ในชีต Members ช่อง Password ก่อนเข้าหลังร้าน');
}
