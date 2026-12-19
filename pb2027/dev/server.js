// Local preview: runs src/Code.js in Node against an in-memory spreadsheet and
// serves src/Index.html with google.script.run bridged to it.
// Usage: node dev/server.js [port]    (data resets on every start)
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const SRC = path.join(__dirname, '..', 'src');
const PORT = Number(process.argv[2]) || 8787;
const OWNER = 'owner@example.com';
// Back office test login: admin.test / local-test-admin-01 (see the Members seed below)

// ---------- fake Google services ----------
function coerce(v) {
  // mimic Sheets: leading apostrophe forces text; number-like text becomes a number
  if (typeof v !== 'string') return v;
  if (v.startsWith("'")) return v.slice(1);
  if (v !== '' && /^-?\d+(\.\d+)?(e\d+)?$/i.test(v.trim())) return Number(v);
  return v;
}
class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) {
      const row = this.sh.rows[this.r - 1 + i] || [];
      const o = [];
      for (let j = 0; j < this.nc; j++) { const v = row[this.c - 1 + j]; o.push(v === undefined ? '' : v); }
      out.push(o);
    }
    return out;
  }
  setValues(vals) {
    vals.forEach((row, i) => {
      const ri = this.r - 1 + i;
      while (this.sh.rows.length <= ri) this.sh.rows.push([]);
      row.forEach((v, j) => { this.sh.rows[ri][this.c - 1 + j] = coerce(v); });
    });
    return this;
  }
  setFontWeight() { return this; }
}
class Sheet {
  constructor(name) { this.name = name; this.rows = []; }
  getName() { return this.name; }
  getLastRow() { let n = 0; this.rows.forEach((r, i) => { if (r.some(v => v !== '' && v !== undefined)) n = i + 1; }); return n; }
  getLastColumn() { return this.rows.reduce((m, r) => { let n = 0; r.forEach((v, i) => { if (v !== '' && v !== undefined) n = i + 1; }); return Math.max(m, n); }, 0); }
  getRange(r, c, nr, nc) { return new Range(this, r, c, nr || 1, nc || 1); }
  appendRow(row) { this.rows.length = this.getLastRow(); this.rows.push(row.map(coerce)); }
  deleteRow(n) { this.rows.splice(n - 1, 1); }
  setFrozenRows() {}
}
class Book {
  constructor() { this.sheets = []; }
  getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
  insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }
  getSheets() { return this.sheets; }
  deleteSheet(s) { this.sheets = this.sheets.filter(x => x !== s); }
  getUrl() { return 'memory://book'; }
  getId() { return 'book1'; }
}
const book = new Book();
const cacheStore = new Map();
const props = {};
const uploads = new Map();

const sandbox = {
  console,
  SpreadsheetApp: { getActiveSpreadsheet: () => book, openById: () => book, create: () => book },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
  CacheService: { getScriptCache: () => ({
    get: k => { const e = cacheStore.get(k); return e && e.exp > Date.now() ? e.v : null; },
    put: (k, v, s) => cacheStore.set(k, { v: String(v), exp: Date.now() + (s || 600) * 1000 }),
    remove: k => cacheStore.delete(k)
  }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  Session: { getEffectiveUser: () => ({ getEmail: () => OWNER }) },
  MailApp: { sendEmail: (to, subj) => console.log('[mail] ' + to + ': ' + subj) },
  Utilities: {
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (alg, s) => Array.from(crypto.createHash('sha256').update(s, 'utf8').digest()).map(b => b > 127 ? b - 256 : b),
    base64Encode: bytes => Buffer.from(bytes.map(b => b & 255)).toString('base64'),
    base64Decode: s => Array.from(Buffer.from(s, 'base64')),
    getUuid: () => crypto.randomUUID(),
    formatDate: (d, tz, fmt) => {
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
      const g = t => parts.find(p => p.type === t).value;
      return fmt.replace('yyyy', g('year')).replace('yy', g('year').slice(2)).replace('MM', g('month')).replace('dd', g('day'));
    },
    newBlob: (bytes, type, name) => ({ bytes, type, name })
  },
  DriveApp: {
    Access: { ANYONE_WITH_LINK: 1 }, Permission: { VIEW: 1 },
    getFoldersByName: () => ({ hasNext: () => false }),
    createFolder: () => ({ createFile: blob => { const id = 'f' + uploads.size; uploads.set(id, blob); return { getId: () => id, setSharing() {} }; } })
  }
};
// The live script is bound to the "Pre booking2027" spreadsheet, which already has these
// three sheets. Same headers here, with a few of its product rows, so the store is tested
// against the real column layout.
function seedSheet(name, rows) {
  const sh = book.insertSheet(name);
  rows.forEach(r => sh.rows.push(r.map(coerce)));
}
seedSheet('Products', [
  ['SKU', 'Product Name', 'Model', 'Memory', 'Color', 'Price', 'Original Price', 'Stock', 'Unit', 'Category', 'Image URL', 'Status'],
  ['0T3P1001TG1A1', 'TG LUGGAGE 20 INCH (WHITE)', 'TG LUGGAGE 20 INCH', 'LUGGAGE 20', 'WHITE', "'1,599", '', '9981', 'ชิ้น', 'ของแถมช่องทาง', '', 'เปิด'],
  ['Coupon1', 'Coupon แลกซื้ออุปกรณ์ในร้าน 500', 'Coupon แลกซื้ออุปกรณ์ในร้าน 500', 'Coupon 500', '-', '500', '', '9973', 'ชิ้น', 'ของแถมช่องทาง', '', 'เปิด'],
  ['8806099363789', 'SAMSUNG GALAXY Z FOLD 8 12/256GB GRAPHITE', 'GALAXY Z FOLD 8', '12/256GB', 'GRAPHITE', '61900', '', '82', 'เครื่อง', 'โมบาย', 'https://drive.google.com/uc?export=view&id=1KtvI08bOXt9PuGmgFwXuSxL74_Z5ob9B', 'เปิด'],
  ['8806099363727', 'SAMSUNG GALAXY Z FOLD 8 12/256GB CREAM', 'GALAXY Z FOLD 8', '12/256GB', 'CREAM', '61900', '', '94', 'เครื่อง', 'โมบาย', '', 'เปิด'],
  ['8806099363765', 'SAMSUNG GALAXY Z FOLD 8 12/512GB GRAPHITE', 'GALAXY Z FOLD 8', '12/512GB', 'GRAPHITE', '69900', '', '2', 'เครื่อง', 'โมบาย', '', 'เปิด'],
  ['8806099363741', 'SAMSUNG GALAXY Z FOLD 8 16/1TB GRAPHITE', 'GALAXY Z FOLD 8', '16/1TB', 'GRAPHITE', '80900', '85900', '88', 'เครื่อง', 'โมบาย', '', 'เปิด'],
  ['8806099363796', 'SAMSUNG GALAXY Z FOLD 8 16/1TB CREAM', 'GALAXY Z FOLD 8', '16/1TB', 'CREAM', '80900', '85900', '0', 'เครื่อง', 'โมบาย', '', 'เปิด'],
  ['8806099235895', 'SAMSUNG GALAXY Z FLIP 8 12/256GB GRAPHITE', 'GALAXY Z FLIP 8', '12/256GB', 'GRAPHITE', '42900', '', '93', 'เครื่อง', 'โมบาย', '', 'เปิด'],
  ['8806099235970', 'SAMSUNG GALAXY Z FLIP 8 12/256GB PINK', 'GALAXY Z FLIP 8', '12/256GB', 'PINK', '42900', '', '92', 'เครื่อง', 'โมบาย', '', 'ปิด'],
  ['8806099332921', 'SAMSUNG GALAXY WATCH9 40MM CREAM', 'GALAXY WATCH9 40MM', '40MM', 'CREAM', '12900', '', '9995', 'เครื่อง', 'สมาร์ทวอทช์', '', 'เปิด'],
  ['8806097997931', 'SAMSUNG GALAXY BUDS4 BLACK', 'SAMSUNG GALAXY BUDS4', 'BUDS4', 'BLACK', '5990', '', '95', 'ชิ้น', 'หูฟัง', 'https://lh3.googleusercontent.com/d/1zklzprSl_jryD9jkJ9qI0ICLssb_Hdn-?dwd=123', 'เปิด'],
  ['8806095056340', 'SAMSUNG ADAPTER 25W WHITE', 'SAMSUNG ADAPTER 25W', '25W', 'WHITE', '690', '', '10002', 'ชิ้น', 'ของแถมแบรนด์', '', 'เปิด']
]);
seedSheet('Orders', [
  ['OrderID', 'Timestamp', 'Branch Code', 'Customer Name', 'Contact Number', 'Email', 'ID Card_Passport', 'Code Handraiser', 'SKU',
    'Product Name', 'Qty', 'Unit Price', 'Promo', 'Reservation Status', 'Staff', 'Booking Phone', 'Customer Interests', 'Remark',
    'Row Total', 'Receipt No', 'Deposit', 'Client Request ID', 'Pre Order No', 'Pickup Date', 'Campaign', 'Order Status'],
  // a branch pre-booking that the web store must leave alone
  ['PB-0001', new Date(), 'BC001', 'ลูกค้าสาขา', "'0899999999", '', '', '', '8806099363789', 'SAMSUNG GALAXY Z FOLD 8 12/256GB GRAPHITE', 1,
    61900, '', 'จอง', 'BC001', '', '', '', 61900, '', 1000, '', '', '', 'PRE BOOKING', 'จอง']
]);
// test-only accounts (local preview): one that can open the back office, one whose password
// is too short for it, one Sales account that never can
seedSheet('Members', [
  ['Username', 'Password', 'Role', 'Name', 'Branch Code'],
  ['admin.test', 'local-test-admin-01', 'Admin', 'ผู้ดูแลทดสอบ', 'ALL'],
  ['manager.short', '123', 'Manager', 'ผู้จัดการรหัสสั้น', 'ALL'],
  ['BC001', '123', 'Sales', 'Consignment Big C : สาขาทดสอบ', 'BC001']
]);

vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(SRC, 'Code.js'), 'utf8'), sandbox, { filename: 'Code.js' });
vm.runInContext('setup()', sandbox);

// ---------- page assembly ----------
function page() {
  let html = fs.readFileSync(path.join(SRC, 'Index.html'), 'utf8');
  html = html.replace(/<\?!=\s*include\('(\w+)'\);?\s*\?>/g, (m, name) => fs.readFileSync(path.join(SRC, name + '.html'), 'utf8'));
  const bridge = `<script>
  window.google = { script: { get run() {
    var ok, fail;
    var runner = {
      withSuccessHandler: function (f) { ok = f; return runner; },
      withFailureHandler: function (f) { fail = f; return runner; },
      api: function () {
        fetch('/api', { method: 'POST', body: JSON.stringify(Array.prototype.slice.call(arguments)) })
          .then(function (r) { return r.json(); }).then(function (d) { ok && ok(d); })
          .catch(function (e) { fail && fail(e); });
      }
    };
    return runner;
  } } };
  </script>`;
  return html.replace('<head>', '<head>' + bridge);
}

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/api') {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      let out;
      try {
        sandbox.__args = JSON.parse(body);
        out = vm.runInContext('api.apply(null, __args)', sandbox);
      } catch (e) { out = { ok: false, error: String(e) }; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    });
    return;
  }
  if (req.url.startsWith('/__eval')) { // test hook: run a server function, local only
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      let out;
      try { out = vm.runInContext(body, sandbox); } catch (e) { out = { error: String(e) }; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out === undefined ? null : out));
    });
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(page());
}).listen(PORT, '127.0.0.1', () => console.log('PB Mobile preview: http://127.0.0.1:' + PORT));
