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
