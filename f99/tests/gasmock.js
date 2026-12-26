// Server-side harness: runs every src/*.js file against an in-memory Google Sheets/GAS mock.
const fs = require('fs'), vm = require('vm'), crypto = require('crypto');
const SRC = require('path').join(__dirname, '..', 'src') + '/';

// ---------- GAS mocks ----------
class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  _grid() { const out = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sh._get(this.r + i, this.c + j)); out.push(row); } return out; }
  getValues() { return this._grid(); }
  getDisplayValues() { return this._grid().map(r => r.map(v => v && v.display ? v.display : v instanceof Date ? v.toISOString() : (v === null || v === undefined ? '' : String(v)))); }
  getValue() { return this.sh._get(this.r, this.c); }
  setValue(v) { this.sh._set(this.r, this.c, v); return this; }
  setValues(vs) { vs.forEach((row, i) => row.forEach((v, j) => this.sh._set(this.r + i, this.c + j, v))); return this; }
  setNumberFormat(f) { for (let i = 0; i < Math.min(this.nr, 2000); i++) for (let j = 0; j < this.nc; j++) this.sh.fmt[(this.r + i) + ':' + (this.c + j)] = f; return this; }
  protect() { return this.sh._protect('RANGE', this); } getRow() { return this.r; } getNumRows() { return this.nr; }
  getNumberFormat() { return this.sh.fmt[this.r + ':' + this.c] || ''; }
  clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) if (this.sh.rows[this.r + i - 1]) this.sh._set(this.r + i, this.c + j, ''); return this; }
  setFontWeight() { return this; } setBackground() { return this; } setFontColor() { return this; }
}
class Sheet {
  constructor(name) { this.name = name; this.rows = []; this.fmt = {}; }
  _get(r, c) { const row = this.rows[r - 1]; const v = row ? row[c - 1] : undefined; return v === undefined ? '' : v; }
  _set(r, c, v) { while (this.rows.length < r) this.rows.push([]); const row = this.rows[r - 1]; while (row.length < c) row.push(''); row[c - 1] = v; }
  getName() { return this.name; } getId() { return 1; }
  getLastRow() { let n = this.rows.length; while (n > 0 && this.rows[n - 1].every(v => v === '' || v === undefined)) n--; return n; }
  getLastColumn() { return this.rows.reduce((m, r) => Math.max(m, r.length), 0); }
  getRange(r, c, nr, nc) { return new Range(this, r, c, nr || 1, nc || 1); }
  getDataRange() { return new Range(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  appendRow(a) { this.rows.push(a.slice()); }
  deleteRow(i) { this.rows.splice(i - 1, 1); }
  clearContents() { this.rows = []; }
  deleteColumn(c) { this.rows.forEach(r => r.splice(c - 1, 1)); }
  insertColumnAfter(c) { this.rows.forEach(r => { while (r.length < c) r.push(''); r.splice(c, 0, ''); }); }
  // moveColumns(range, destinationIndex): destinationIndex is in pre-move coordinates (the block lands before the column currently there)
  moveColumns(range, dest) { const from = range.c, n = range.nc, w = this.getLastColumn(); this.rows.forEach(r => { while (r.length < w) r.push(''); const cut = r.splice(from - 1, n); const at = (dest > from ? dest - n : dest) - 1; r.splice(at, 0, ...cut); }); }
  setFrozenRows(n) { this.frozen = n; } getFrozenRows() { return this.frozen || 0; }
  getMaxColumns() { return Math.max(26, this.getLastColumn()); }
  getTabColor() { return this.tabColor || null; } setTabColor(c) { this.tabColor = c; return this; }
  isSheetHidden() { return !!this.hidden; } hideSheet() { this.hidden = true; return this; }
  _protect(type, range) { const p = { type, range, warn: false, setDescription(d) { this.desc = d; return this; }, setWarningOnly(w) { this.warn = w; return this; }, getRange() { return this.range; } }; (this.prot = this.prot || []).push(p); return p; }
  protect() { return this._protect('SHEET', this.getDataRange()); }
  getProtections(t) { return (this.prot || []).filter(p => p.type === t); }
  getMaxRows() { return this.maxRows || 1000; }
  insertRowsAfter(after, n) { this.maxRows = this.getMaxRows() + n; return this; } insertColumnsAfter() { return this; }
}
const sheets = {};
const ss = {
  getSheetByName: n => sheets[n] || null,
  insertSheet: n => (sheets[n] = new Sheet(n)),
  getSheets: () => Object.values(sheets),
  // tab order = key order of `sheets`; activating a hidden tab shows it, like the real service
  setActiveSheet: sh => { ss.active = sh; sh.hidden = false; return sh; },
  moveActiveSheet: pos => { const l = Object.values(sheets).filter(x => x !== ss.active); l.splice(pos - 1, 0, ss.active); Object.keys(sheets).forEach(k => delete sheets[k]); l.forEach(x => { sheets[x.name] = x; }); },
};
const store = () => { const m = {}; return { get: k => (k in m ? m[k] : null), put: (k, v) => { m[k] = String(v); }, remove: k => { delete m[k]; }, removeAll: () => {} }; };
const cache = store();
const propsM = {};
const toBytes = s => Array.from(Buffer.from(s, 'utf8')).map(b => (b > 127 ? b - 256 : b));
const ctx = {
  console, Date, Math, JSON, parseInt, parseFloat, isNaN, Number, String, Array, Object, RegExp, Error, Set, Map, Promise,
  SpreadsheetApp: { getActiveSpreadsheet: () => ss, ProtectionType: { SHEET: 'SHEET', RANGE: 'RANGE' }, flush() {} },
  CacheService: { getScriptCache: () => ({ get: cache.get, put: (k, v) => cache.put(k, v), remove: cache.remove, removeAll(keys) { (keys || []).forEach(k => cache.remove(k)); } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in propsM ? propsM[k] : null), setProperty: (k, v) => { propsM[k] = String(v); }, deleteProperty: k => { delete propsM[k]; } }) },
  Session: { getActiveUser: () => ({ getEmail: () => 'tester@example.com' }) },
  Utilities: {
    DigestAlgorithm: { SHA_256: 'sha256' },
    computeDigest: (a, s) => Array.from(crypto.createHash('sha256').update(s, 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)),
    computeHmacSha256Signature: (v, k) => Array.from(crypto.createHmac('sha256', Array.isArray(k) ? Buffer.from(k.map(b => b & 255)) : k).update(Array.isArray(v) ? Buffer.from(v.map(b => b & 255)) : v).digest()).map(b => (b > 127 ? b - 256 : b)),
    base64EncodeWebSafe: x => (Array.isArray(x) ? Buffer.from(x.map(b => (b < 0 ? b + 256 : b))) : Buffer.from(String(x))).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    base64Decode: s => Array.from(Buffer.from(String(s), 'base64')).map(b => (b > 127 ? b - 256 : b)),
    base64DecodeWebSafe: s => toBytes(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('binary')).map(b => b),
    newBlob: s => ({ getBytes: () => toBytes(s), getDataAsString: () => Buffer.from(s.map ? s.map(b => (b < 0 ? b + 256 : b)) : s).toString('utf8') }),
    getUuid: () => crypto.randomUUID(),
    formatDate: (d, tz, f) => { const p = n => String(n).padStart(2, '0'); const y = d.getFullYear(); return f.replace(/'([^']*)'/g, '$1').replace('yyyy', y).replace('yy', String(y).slice(2)).replace('MM', p(d.getMonth() + 1)).replace('dd', p(d.getDate())).replace('HH', p(d.getHours())).replace('mm', p(d.getMinutes())).replace('ss', p(d.getSeconds())); },
    sleep() {},
  },
  HtmlService: {
    XFrameOptionsMode: { DEFAULT: 0 },
    createHtmlOutputFromFile: n => ({ getContent: () => fs.readFileSync(SRC + n + '.html', 'utf8') }),
    createTemplateFromFile: n => { const t = { _name: n, evaluate: () => ({ setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; }, setFaviconUrl(u) { if (/bad-favicon/.test(u)) throw new Error('The favicon icon image type is not supported.'); ctx.__lastFavicon = u; return this; }, html: fs.readFileSync(SRC + n + '.html', 'utf8') }) }; ctx.__lastTemplate = t; return t; },
  },
  DriveApp: {}, UrlFetchApp: {}, ScriptApp: {}, Logger: { log() {} },
};
// Utilities.newBlob(bytes) for decode path: getDataAsString expects byte array
ctx.Utilities.newBlob = (x) => ({
  getBytes: () => (typeof x === 'string' ? toBytes(x) : x),
  getDataAsString: () => Buffer.from((x || []).map ? (typeof x === 'string' ? Buffer.from(x) : x.map(b => (b < 0 ? b + 256 : b))) : x).toString('utf8'),
});
vm.createContext(ctx);
for (const f of require('../tools/server-files.js')()) vm.runInContext(f.code, ctx, { filename: f.name });


module.exports = { ctx, sheets, cache, ss, SRC };
