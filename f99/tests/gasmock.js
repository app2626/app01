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
// ---------- strict cells (opt-in) ----------
// A real Google Sheets cell does not keep a written value as is: text that starts with = becomes a live formula, a leading ' is dropped (and is not
// given back by getValues), digits become a number and 1-5 becomes a date. A cell formatted as text (@) keeps every character - except that a text
// starting with = (also after a space) is still counted as a formula there: Google does not document that case, so the tests assume the worst.
// A test that needs this calls strictCells() on its own copy of this module before any data is written; =Members!B2 then shows that cell.
let strict = false;
const strictCells = () => { strict = true; };
const isFormula = v => !!(v && typeof v === 'object' && v.formula);
const showFormula = f => { const m = /^=([A-Za-z_]+)!([A-Z])(\d+)$/.exec(f); return m && sheets[m[1]] ? sheets[m[1]]._get(Number(m[3]), m[2].charCodeAt(0) - 64) : '#ERROR!'; };
const cellValue = (v, fmt) => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string' && /^\s*=./.test(v)) return { formula: v.trim() };
  if (fmt === '@') return String(v); // a date written into a text cell does not come back the way the sheet showed it
  if (typeof v !== 'string') return v;
  if (v[0] === "'") return v.slice(1);
  if (/^[+-]?\d+(\.\d+)?$/.test(v) && v.length < 16) return Number(v);
  if (/^\+./.test(v)) return { formula: '=' + v };
  const dm = /^(\d{1,2})-(\d{1,2})$/.exec(v);
  if (dm && Number(dm[1]) >= 1 && Number(dm[1]) <= 31 && Number(dm[2]) >= 1 && Number(dm[2]) <= 12) { const d = new Date(new Date().getFullYear(), Number(dm[2]) - 1, Number(dm[1])); d.display = v; return d; }
  return v;
};
// every live formula in the workbook, as "Sheet / column / row: formula"
const formulas = () => Object.values(sheets).reduce((all, s) => { s.rows.forEach((r, i) => r.forEach((v, j) => { if (isFormula(v)) all.push(s.name + ' / ' + s.rows[0][j] + ' / ' + (i + 1) + ': ' + v.formula); })); return all; }, []);
class Sheet {
  constructor(name) { this.name = name; this.rows = []; this.fmt = {}; }
  _get(r, c) { const row = this.rows[r - 1]; const v = row ? row[c - 1] : undefined; return v === undefined ? '' : isFormula(v) ? showFormula(v.formula) : v; }
  _set(r, c, v) { while (this.rows.length < r) this.rows.push([]); const row = this.rows[r - 1]; while (row.length < c) row.push(''); row[c - 1] = strict ? cellValue(v, this.fmt[r + ':' + c]) : v; }
  getName() { return this.name; } getId() { return 1; }
  getLastRow() { let n = this.rows.length; while (n > 0 && this.rows[n - 1].every(v => v === '' || v === undefined)) n--; return n; }
  getLastColumn() { return this.rows.reduce((m, r) => Math.max(m, r.length), 0); }
  // a range past the last column or row of the grid cannot be used (a new sheet has 26 columns and 1000 rows, deleted rows are gone from the grid): growSheet_ or insertColumnAfter first
  getRange(r, c, nr, nc) { if (c + (nc || 1) - 1 > this.getMaxColumns() || r + (nr || 1) - 1 > this.getMaxRows()) throw new Error('The coordinates of the range are outside the dimensions of the sheet.'); return new Range(this, r, c, nr || 1, nc || 1); }
  getDataRange() { return new Range(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  appendRow(a) { if (!strict) { this.rows.push(a.slice()); return; } const r = this.getLastRow() + 1; a.forEach((v, i) => this._set(r, i + 1, v)); }
  deleteRow(i) { Sheet.prototype.deleteRows.call(this, i, 1); }
  deleteRows(i, n) {
    this.maxRows = Math.max(1, this.getMaxRows() - n); this.rows.splice(i - 1, n);
    if (!strict) return;
    const fmt = {}; // formats move up with their rows
    Object.keys(this.fmt).forEach(k => { const [r, c] = k.split(':').map(Number); if (r < i) fmt[k] = this.fmt[k]; else if (r >= i + n) fmt[(r - n) + ':' + c] = this.fmt[k]; });
    this.fmt = fmt;
  }
  clearContents() { this.rows = []; }
  deleteColumn(c) {
    this.rows.forEach(r => r.splice(c - 1, 1));
    const fmt = {}; Object.keys(this.fmt).forEach(k => { const [r, x] = k.split(':').map(Number); if (x !== c) fmt[r + ':' + (x > c ? x - 1 : x)] = this.fmt[k]; }); this.fmt = fmt; // formats move with their columns
  }
  insertColumnAfter(c) {
    this.maxCols = this.getMaxColumns() + 1; this.rows.forEach(r => { while (r.length < c) r.push(''); r.splice(c, 0, ''); });
    const fmt = {}; Object.keys(this.fmt).forEach(k => { const [r, x] = k.split(':').map(Number); fmt[r + ':' + (x > c ? x + 1 : x)] = this.fmt[k]; }); this.fmt = fmt; // formats move with their columns
  }
  // moveColumns(range, destinationIndex): destinationIndex is in pre-move coordinates (the block lands before the column currently there)
  moveColumns(range, dest) {
    const from = range.c, n = range.nc, w = this.getLastColumn(), at = (dest > from ? dest - n : dest) - 1, move = a => a.splice(at, 0, ...a.splice(from - 1, n));
    this.rows.forEach(r => { while (r.length < w) r.push(''); move(r); });
    const cols = Array.from({ length: this.getMaxColumns() }, (x, i) => i + 1), fmt = {}; move(cols);
    Object.keys(this.fmt).forEach(k => { const [r, c] = k.split(':').map(Number); fmt[r + ':' + (cols.indexOf(c) + 1)] = this.fmt[k]; }); this.fmt = fmt; // formats move with their columns
  }
  setFrozenRows(n) { this.frozen = n; } getFrozenRows() { return this.frozen || 0; }
  getMaxColumns() { return Math.max(this.maxCols || 26, this.getLastColumn()); }
  getTabColor() { return this.tabColor || null; } setTabColor(c) { this.tabColor = c; return this; }
  isSheetHidden() { return !!this.hidden; } hideSheet() { this.hidden = true; return this; }
  _protect(type, range) { const p = { type, range, warn: false, setDescription(d) { this.desc = d; return this; }, setWarningOnly(w) { this.warn = w; return this; }, getRange() { return this.range; } }; (this.prot = this.prot || []).push(p); return p; }
  protect() { return this._protect('SHEET', this.getDataRange()); }
  getProtections(t) { return (this.prot || []).filter(p => p.type === t); }
  getMaxRows() { return Math.max(this.maxRows || 1000, this.getLastRow()); }
  insertRowsAfter(after, n) { this.maxRows = this.getMaxRows() + n; return this; } insertColumnsAfter(after, n) { this.maxCols = this.getMaxColumns() + n; return this; }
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


module.exports = { ctx, sheets, cache, ss, SRC, strictCells, formulas };
