// จำลองบริการของ Apps Script ในหน่วยความจำ ใช้กับเทสต์และเซิร์ฟเวอร์ทดลองบนเครื่อง
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const SRC = path.join(__dirname, '..', 'src');

class Range {
  constructor(sh, r, c, h, w) { Object.assign(this, { sh, r, c, h, w }); }
  getValues() {
    this.sh.reads++;
    return Array.from({ length: this.h }, (_, i) => Array.from({ length: this.w }, (_, j) => this.sh.cell(this.r + i, this.c + j)));
  }
  setValues(v) {
    if (v.length !== this.h || v.some(x => x.length !== this.w)) throw new Error('ขนาดข้อมูลไม่ตรงกับช่วง');
    if (this.r + this.h - 1 > this.sh.max) throw new Error('เกินจำนวนแถวของชีต');
    v.forEach((row, i) => row.forEach((x, j) => this.sh.set(this.r + i, this.c + j, x)));
    return this;
  }
  clearContent() { for (let i = 0; i < this.h; i++) for (let j = 0; j < this.w; j++) this.sh.set(this.r + i, this.c + j, ''); return this; }
  setFontWeight() { return this; }
}
class Sheet {
  constructor(name) { this.name = name; this.rows = []; this.max = 1000; this.reads = 0; }
  cell(r, c) { const v = (this.rows[r - 1] || [])[c - 1]; return v === undefined ? '' : v; }
  set(r, c, v) {
    // เหมือนชีตจริง: ' นำหน้า = ข้อความล้วน, = นำหน้า = สูตร, ข้อความที่หน้าตาเป็นตัวเลขกลายเป็นตัวเลข
    if (typeof v === 'string') {
      if (v[0] === "'") v = v.slice(1);
      else if (v[0] === '=') v = '#FORMULA';
      else if (v !== '' && !isNaN(v)) v = Number(v);
    }
    while (this.rows.length < r) this.rows.push([]);
    this.rows[r - 1][c - 1] = v;
  }
  getLastRow() { for (let i = this.rows.length; i > 0; i--) if (this.rows[i - 1].some(v => v !== undefined && v !== '')) return i; return 0; }
  getLastColumn() { return Math.max(0, ...this.rows.map(r => { let n = 0; r.forEach((v, i) => { if (v !== undefined && v !== '') n = i + 1; }); return n; })); }
  getMaxRows() { return this.max; }
  insertRowsAfter(_, n) { this.max += n; }
  getRange(r, c, h = 1, w = 1) { return new Range(this, r, c, h, w); }
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  setFrozenRows() {}
}
class Book {
  constructor() { this.sheets = {}; }
  getSheetByName(n) { return this.sheets[n] || null; }
  insertSheet(n) { return (this.sheets[n] = new Sheet(n)); }
  getId() { return 'fake'; }
  getUrl() { return 'memory:sheet'; }
  setSpreadsheetTimeZone() {}
  getSpreadsheetTimeZone() { return 'Asia/Bangkok'; }
}

function create(opts = {}) {
  const book = new Book(), props = {}, cache = new Map(), logs = [];
  const clock = { offset: 0 };
  const now = () => Date.now() + clock.offset;
  const bytes = b => Array.from(b, x => (x > 127 ? x - 256 : x));
  const store = {
    get: k => { const e = cache.get(k); return e && e.exp > now() ? e.v : null; },
    put: (k, v, s) => { if (Buffer.byteLength(v) > 100000 || k.length > 250) throw new Error('cache เกินขนาด'); cache.set(k, { v, exp: now() + (s || 600) * 1000 }); },
    getAll: ks => Object.fromEntries(ks.map(k => [k, store.get(k)]).filter(e => e[1] !== null)),
    putAll: (o, s) => Object.entries(o).forEach(([k, v]) => store.put(k, v, s)),
    remove: k => cache.delete(k)
  };
  class FakeDate extends Date { constructor(...a) { a.length ? super(...a) : super(now()); } static now() { return now(); } }
  let locked = false;
  const user = { active: 'owner@example.com' };
  const g = {
    Date: FakeDate,
    console: { log: m => logs.push(m), error: m => { logs.push('ERR ' + m); if (!opts.quiet) console.error(m); } },
    SpreadsheetApp: { openById: () => book, create: () => book, getActiveSpreadsheet: () => null, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: { getScriptCache: () => store },
    LockService: { getScriptLock: () => ({ tryLock: () => { if (locked) throw new Error('ล็อกซ้อน'); return (locked = true); }, releaseLock: () => { locked = false; } }) },
    ScriptApp: { getService: () => ({ getUrl: () => opts.url || 'https://script.google.com/macros/s/TEST/exec' }) },
    Session: { getActiveUser: () => ({ getEmail: () => user.active }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    Utilities: {
      base64Decode: s => bytes(Buffer.from(s, 'base64')), newBlob: (b, type, name) => ({ b, type, name }),
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 },
      computeDigest: (_, t) => bytes(crypto.createHash('sha256').update(t).digest()),
      computeHmacSha256Signature: (t, k) => bytes(crypto.createHmac('sha256', k).update(t).digest()),
      base64EncodeWebSafe: b => Buffer.from(b.map(x => x & 255)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      formatDate: d => d.toISOString()
    }
  };
  const files_ = new Map();
  g.Drive = {
    Files: {
      get: id => { if (!files_.has(id)) throw new Error('not found'); return files_.get(id); },
      create: (m, blob) => { const f = { id: 'file' + files_.size, trashed: false, ...m, blob, access: [] }; files_.set(f.id, f); return { id: f.id }; }
    },
    Permissions: { create: (p, id) => { files_.get(id).access.push(p); } }
  };
  vm.createContext(g);
  const files = fs.readdirSync(SRC).filter(f => f.endsWith('.js')).sort();
  const code = files.map(f => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n');
  const script = new vm.Script(code, { filename: 'gas.js' });
  script.runInContext(g);
  return {
    g, book, drive: files_, cache, logs, clock, user, now,
    /** Apps Script เริ่มใหม่ทุกคำขอ จึงล้างหน่วยความจำของสคริปต์ก่อนทุกครั้ง */
    api(fn, args) { script.runInContext(g); return JSON.parse(g.api(JSON.stringify({ fn, args }))); },
    run(name) { script.runInContext(g); return g[name](); }
  };
}

function render(name, vars) {
  const read = n => fs.readFileSync(path.join(SRC, n + '.html'), 'utf8');
  return read(name).replace(/<\?!=\s*include_\('(\w+)'\)\s*\?>/g, (_, n) => read(n)).replace(/<\?!=\s*JSON\.stringify\((\w+)\)\s*\?>/g, (_, v) => JSON.stringify(vars[v])).replace(/<\?!=\s*(\w+)\s*\?>/g, (_, v) => vars[v]);
}
module.exports = { create, render };
