/**
 * ชั้นเก็บข้อมูลบน Google Sheets หนึ่งตารางต่อหนึ่งชีต
 * ชนิดคอลัมน์: s ข้อความ, n ตัวเลข, b จริง/เท็จ, j JSON, h เวลา HH:mm, d วันที่ yyyy-MM-dd
 */
var Db = (function () {
  var CONFIG = {
    Settings: 'key:s value:s',
    Hours: 'id:s day_of_week:n open_time:h close_time:h last_order_time:h',
    Holidays: 'id:s date:d is_closed:b special_open:h special_close:h',
    Zones: 'id:s name:s sort:n is_active:b',
    Tables: 'id:s zone_id:s code:s seats:n sort:n is_active:b',
    Stations: 'id:s name:s is_active:b',
    Categories: 'id:s name_th:s name_en:s sort:n available_from:h available_to:h is_active:b',
    MenuItems: 'id:s category_id:s name_th:s name_en:s description:s image_url:s price_satang:n item_type:s station_id:s ' +
      'max_qty_per_order:n max_qty_per_session:n option_group_ids:j is_recommended:b is_sold_out:b sort:n is_active:b',
    OptionGroups: 'id:s name_th:s name_en:s min_select:n max_select:n is_active:b',
    Options: 'id:s group_id:s name_th:s name_en:s extra_satang:n is_sold_out:b sort:n is_active:b',
    Packages: 'id:s name:s price_adult_satang:n price_child_satang:n duration_min:n last_order_before_end_min:n ' +
      'warn_before_end_min:n overtime_grace_min:n overtime_fee_satang:n leftover_fee_satang:n qty_per_person_per_order:n ' +
      'max_pending_orders:n addon_after_last_order:b item_ids:j is_active:b',
    Staff: 'id:s code:s name:s role:s station_id:s pin_hash:s pin_salt:s must_change:b is_active:b'
  };
  // ข้อมูลของรอบวันที่ยังไม่ปิด ย้ายไปชีต _archive ตอนปิดวัน เพื่อให้ชีตที่อ่านบ่อยเล็กอยู่เสมอ
  var LIVE = {
    Sessions: 'id:s table_id:s package_id:s adults:n children:n status:s opened_at:n buffet_ends_at:n last_order_at:n ' +
      'closed_at:n opened_by:s max_devices:n discount_type:s discount_value:n discount_reason:s leftover_g:n ' +
      'waive_overtime:b void_reason:s merged_into:s',
    Tokens: 'id:s session_id:s token_hash:s expires_at:n revoked_at:n created_at:n',
    Devices: 'id:s session_id:s device_hash:s nickname:s user_agent:s first_seen_at:n is_blocked:b',
    Orders: 'id:s session_id:s order_no:n device_row_id:s nickname:s status:s idempotency_key:s submitted_at:n ' +
      'by_staff:s moved_from:s',
    OrderItems: 'id:s order_id:s session_id:s menu_item_id:s name:s name_en:s unit_price:n qty:n options:j line_total:n ' +
      'station_id:s note:s status:s sent_at:n ready_at:n cancel_reason:s cancelled_by:s counts_quota:b',
    Requests: 'id:s session_id:s type:s note:s status:s created_at:n handled_by:s handled_at:n',
    Bills: 'id:s session_id:s subtotal:n discount:n service_charge:n vat:n rounding:n grand_total:n lines:j vat_mode:s ' +
      'printed_at:n printed_count:n receipt_no:s paid_at:n',
    Payments: 'id:s bill_id:s session_id:s method:s amount:n received:n change:n ref:s shift_id:s staff_id:s paid_at:n',
    Shifts: 'id:s staff_id:s opened_at:n opening_cash:n closed_at:n counted_cash:n expected_cash:n diff:n note:s'
  };
  var OTHER = {
    StaffSessions: 'id:s staff_id:s token_hash:s expires_at:n',
    StatusLog: 'at:n item_id:s order_id:s from_status:s to_status:s actor_type:s actor_id:s',
    Audit: 'at:n actor_id:s actor_name:s approved_by:s action:s entity:s entity_id:s detail:j',
    DailySummary: 'id:s date:s closed_at:n closed_by:s bills:n guests:n sales:n discount:n cash:n transfer:n voids:n cancelled_items:n'
  };
  var CACHE_SEC = 600, CHUNK = 30000;
  var memo = {}, heads = {}, book = null, dirty = {};

  function parse(def) {
    return def.split(' ').map(function (c) { var p = c.split(':'); return { name: p[0], type: p[1] }; });
  }
  function schemas() {
    var out = {};
    [CONFIG, LIVE, OTHER].forEach(function (g) { Object.keys(g).forEach(function (k) { out[k] = parse(g[k]); }); });
    Object.keys(LIVE).forEach(function (k) { out[k + '_archive'] = parse(LIVE[k]); });
    return out;
  }
  var SCHEMA = schemas();

  function ss() {
    if (book) return book;
    var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
    if (!id) throw new Error('NOT_SETUP');
    book = SpreadsheetApp.openById(id);
    return book;
  }

  function decode(type, v) {
    if (type === 'n') { var n = Number(v); return v === '' || isNaN(n) ? 0 : n; }
    if (type === 'b') return v === true || String(v).toLowerCase() === 'true';
    if (type === 'j') { try { return v === '' ? [] : JSON.parse(v); } catch (e) { return []; } }
    if (v instanceof Date) {
      return Utilities.formatDate(v, ss().getSpreadsheetTimeZone(), type === 'h' ? 'HH:mm' : 'yyyy-MM-dd');
    }
    return v === null || v === undefined ? '' : String(v);
  }

  /** นำหน้าข้อความด้วย ' เสมอ ชีตจึงเก็บเป็นข้อความ ไม่ตีความ =สูตร ของลูกค้า หรือแปลง "08" เป็นตัวเลข */
  function encode(type, v) {
    if (type === 'n') return typeof v === 'number' && isFinite(v) ? v : 0;
    if (type === 'b') return !!v;
    if (type === 'j') return "'" + JSON.stringify(v === undefined || v === null ? [] : v);
    return v === undefined || v === null || v === '' ? '' : "'" + v;
  }

  function sheet(table) {
    var sh = ss().getSheetByName(table);
    if (!sh) throw new Error('NOT_SETUP');
    return sh;
  }

  function header(table) {
    if (!heads[table]) {
      var sh = sheet(table);
      heads[table] = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    }
    return heads[table];
  }

  function all(table) {
    if (memo[table]) return memo[table];
    var values = sheet(table).getDataRange().getValues();
    var head = values[0].map(String);
    heads[table] = head;
    var cols = SCHEMA[table].map(function (c) { return { name: c.name, type: c.type, at: head.indexOf(c.name) }; });
    var key = SCHEMA[table][0].name, keyAt = head.indexOf(key), rows = [];
    for (var r = 1; r < values.length; r++) {
      if (values[r][keyAt] === '') continue;
      var o = {};
      cols.forEach(function (c) { o[c.name] = decode(c.type, c.at < 0 ? '' : values[r][c.at]); });
      Object.defineProperty(o, '_row', { value: r + 1, enumerable: false });
      rows.push(o);
    }
    memo[table] = rows;
    return rows;
  }

  function toRow(table, o) {
    var types = {};
    SCHEMA[table].forEach(function (c) { types[c.name] = c.type; });
    return header(table).map(function (h) { return types[h] ? encode(types[h], o[h]) : ''; });
  }

  function insert(table, rows) {
    if (!Array.isArray(rows)) rows = [rows];
    if (!rows.length) return;
    var sh = sheet(table), start = sh.getLastRow() + 1, data = rows.map(function (o) { return toRow(table, o); });
    var need = start + data.length - 1 - sh.getMaxRows();
    if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need + 200);
    sh.getRange(start, 1, data.length, data[0].length).setValues(data);
    if (memo[table]) {
      rows.forEach(function (o, i) {
        if (o._row) o = Object.assign({}, o); // แถวที่คัดลอกมาจากตารางอื่น
        Object.defineProperty(o, '_row', { value: start + i, enumerable: false, configurable: true });
        memo[table].push(o);
      });
    }
  }

  function update(table, o) {
    var data = toRow(table, o);
    sheet(table).getRange(o._row, 1, 1, data.length).setValues([data]);
  }

  /** เขียนทับทั้งตาราง ใช้ตอนปิดวันเท่านั้น */
  function replaceAll(table, rows) {
    var sh = sheet(table), last = sh.getLastRow(), width = header(table).length;
    if (last > 1) sh.getRange(2, 1, last - 1, width).clearContent();
    delete memo[table];
    insert(table, rows);
  }

  function find(table, id) { return where(table, 'id', id)[0] || null; }
  function where(table, col, val) { return all(table).filter(function (r) { return r[col] === val; }); }

  function reset() { memo = {}; }

  /** งานเขียนทุกอย่างผ่านล็อกเดียว และอ่านข้อมูลใหม่หลังได้ล็อก */
  function locked(fn) {
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) { var e = new Error('busy'); e.code = 'busy'; throw e; }
    try {
      reset();
      dirty = {};
      var out = fn();
      // ต้องเขียนลงชีตจริงก่อนเปลี่ยนรุ่น ไม่งั้นหน้าเว็บจะจำรุ่นใหม่คู่กับข้อมูลเก่า
      SpreadsheetApp.flush();
      Object.keys(dirty).forEach(bump);
      return out;
    } finally {
      lock.releaseLock();
    }
  }

  function cache() { return CacheService.getScriptCache(); }

  // เลขรุ่นของข้อมูล หน้าเว็บถามรุ่นก่อน ถ้าไม่เปลี่ยนก็ไม่ต้องอ่านชีต
  function rev(name) {
    var v = cache().get('rev:' + name);
    return v || bump(name);
  }
  function bump(name) {
    var v = Utilities.getUuid().slice(0, 8);
    cache().put('rev:' + name, v, 21600);
    return v;
  }

  /** จดไว้ว่าข้อมูลส่วนนี้เปลี่ยน รุ่นจะเปลี่ยนตอนจบ locked() */
  function touch(name) { dirty[name] = true; }

  function config(table) {
    if (memo['c:' + table]) return memo['c:' + table];
    var base = 'cfg:' + rev('cfg') + ':' + table, n = cache().get(base), rows = null;
    if (n) {
      var keys = [];
      for (var i = 0; i < +n; i++) keys.push(base + ':' + i);
      var got = cache().getAll(keys);
      if (keys.every(function (k) { return got[k]; })) rows = JSON.parse(keys.map(function (k) { return got[k]; }).join(''));
    }
    if (!rows) {
      rows = all(table);
      var text = JSON.stringify(rows), put = {}, count = 0;
      for (var p = 0; p < text.length; p += CHUNK) put[base + ':' + count++] = text.slice(p, p + CHUNK);
      cache().putAll(put, CACHE_SEC);
      cache().put(base, String(count), CACHE_SEC);
    }
    memo['c:' + table] = rows;
    return rows;
  }

  function settings() {
    if (memo['c:settings']) return memo['c:settings'];
    var raw = {}, out = {};
    config('Settings').forEach(function (r) { raw[r.key] = r.value; });
    Object.keys(Core.SETTINGS).forEach(function (k) {
      var d = Core.SETTINGS[k], v = raw[k];
      if (v === undefined || (v === '' && d.t !== 's')) out[k] = d.d;
      else if (d.t === 'n') out[k] = isNaN(Number(v)) ? d.d : Number(v);
      else if (d.t === 'b') out[k] = String(v).toLowerCase() === 'true';
      else if (d.t === 'e') out[k] = d.v.indexOf(v) >= 0 ? v : d.d;
      else out[k] = v;
    });
    memo['c:settings'] = out;
    return out;
  }

  function setSetting(key, value) {
    var row = where('Settings', 'key', key)[0];
    if (row) { row.value = String(value); update('Settings', row); }
    else insert('Settings', { key: key, value: String(value) });
  }

  function configChanged() {
    Object.keys(memo).forEach(function (k) { if (k.slice(0, 2) === 'c:') delete memo[k]; });
    touch('cfg');
  }

  function id() { return Utilities.getUuid().replace(/-/g, '').slice(0, 16); }

  /** ค่าลับ 256 บิต จาก UUID v4 สามตัว (Apps Script ไม่มี crypto.getRandomValues) */
  function secret() {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
      Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid(), Utilities.Charset.UTF_8);
    return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
  }
  function hash(text) {
    return Utilities.base64EncodeWebSafe(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8)).replace(/=+$/, '');
  }
  /** PIN ผสม salt ในชีต กับ pepper ใน Script Properties คนที่เห็นแค่ชีตจึงไล่ PIN ไม่ได้ */
  function pinHash(pin, salt) {
    var pepper = PropertiesService.getScriptProperties().getProperty('PIN_PEPPER');
    if (!pepper) throw new Error('NOT_SETUP');
    return Utilities.base64EncodeWebSafe(
      Utilities.computeHmacSha256Signature(salt + ':' + pin, pepper, Utilities.Charset.UTF_8));
  }

  return {
    SCHEMA: SCHEMA, LIVE: Object.keys(LIVE), all: all, find: find, where: where, insert: insert, update: update,
    replaceAll: replaceAll, locked: locked, reset: reset, rev: rev, bump: bump, touch: touch, config: config, settings: settings,
    setSetting: setSetting, configChanged: configChanged, id: id, secret: secret, hash: hash, pinHash: pinHash,
    cache: cache, open: function (b) { book = b; heads = {}; memo = {}; }
  };
})();
