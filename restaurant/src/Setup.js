/**
 * รันจากหน้า Apps Script editor เท่านั้น
 * setup() ฟังก์ชันระดับบนสุดถูกเรียกจากเว็บได้ จึงตรวจว่าคนเรียกคือเจ้าของสคริปต์ก่อนเสมอ
 */
function setup() {
  onlyOwner_();
  var props = PropertiesService.getScriptProperties();
  var book = props.getProperty('SHEET_ID') ? SpreadsheetApp.openById(props.getProperty('SHEET_ID'))
    : SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.create('ร้านอาหาร - ฐานข้อมูลสั่งอาหาร QR');
  book.setSpreadsheetTimeZone('Asia/Bangkok');
  if (!props.getProperty('PIN_PEPPER')) props.setProperty('PIN_PEPPER', Db.secret());
  props.setProperty('SHEET_ID', book.getId());
  Db.open(book);
  buildSheets_(book);
  Db.locked(function () {
    if (!Db.all('Settings').length) seed_();
    Db.configChanged();
    Db.touch('staff');
  });
  if (!Db.all('Staff').some(function (u) { return u.role === 'owner' && u.is_active; })) resetOwnerPassword();
  Images.folder();
  console.log('ฐานข้อมูล: ' + book.getUrl());
}

/** สร้างรหัสเจ้าของร้านใหม่ ใช้ตอนลืมรหัส รหัสแสดงใน Execution log เท่านั้น */
function resetOwnerPassword() {
  onlyOwner_();
  var pass = Db.secret().replace(/[^A-Za-z0-9]/g, '').slice(0, 12);
  Db.locked(function () {
    var u = Db.where('Staff', 'role', 'owner')[0], salt = Db.id();
    var fresh = !u;
    u = u || { id: Db.id(), code: 'OWNER', name: 'เจ้าของร้าน', role: 'owner', station_id: '' };
    u.pin_salt = salt; u.pin_hash = Db.pinHash(pass, salt); u.must_change = true; u.is_active = true;
    if (fresh) Db.insert('Staff', u); else Db.update('Staff', u);
    Db.configChanged();
    Db.cache().remove('pin:' + Db.hash(u.code.toUpperCase())); // ปลดล็อกจากการใส่ผิดเกินกำหนด
    console.log('รหัสพนักงาน: ' + u.code + '  รหัสผ่านชั่วคราว: ' + pass + '  (ระบบจะให้ตั้งใหม่ตอนเข้าครั้งแรก)');
  });
}

function onlyOwner_() {
  var me = Session.getEffectiveUser().getEmail();
  if (!me || Session.getActiveUser().getEmail() !== me) throw new Error('รันได้จาก Apps Script editor โดยเจ้าของสคริปต์เท่านั้น');
}

function buildSheets_(book) {
  Object.keys(Db.SCHEMA).forEach(function (name) {
    var cols = Db.SCHEMA[name].map(function (c) { return c.name; });
    var sh = book.getSheetByName(name) || book.insertSheet(name);
    var width = sh.getLastColumn(), head = width ? sh.getRange(1, 1, 1, width).getValues()[0].map(String) : [];
    var missing = cols.filter(function (c) { return head.indexOf(c) < 0; });
    if (missing.length) sh.getRange(1, head.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
    sh.setFrozenRows(1);
  });
}

/** ข้อมูลตัวอย่างให้ลองระบบได้ทันที แก้หรือปิดได้ในหลังบ้าน */
function seed_() {
  var id = Db.id;
  Db.insert('Settings', Object.keys(Core.SETTINGS).map(function (k) { return { key: k, value: String(Core.SETTINGS[k].d) }; }));
  Db.insert('Hours', [0, 1, 2, 3, 4, 5, 6].map(function (d) {
    return { id: id(), day_of_week: d, open_time: '10:00', close_time: '22:00', last_order_time: '21:30' };
  }));

  var zones = [{ id: id(), name: 'ในร้าน', sort: 1, is_active: true }, { id: id(), name: 'ระเบียง', sort: 2, is_active: true }];
  Db.insert('Zones', zones);
  var tables = [];
  for (var i = 1; i <= 12; i++) {
    tables.push({ id: id(), zone_id: zones[i <= 8 ? 0 : 1].id, code: i <= 8 ? 'A' + i : 'B' + (i - 8), seats: 4, sort: i, is_active: true });
  }
  Db.insert('Tables', tables);

  var hot = { id: id(), name: 'ครัวร้อน', is_active: true }, prep = { id: id(), name: 'ครัวเนื้อและผัก', is_active: true }, bar = { id: id(), name: 'บาร์และของหวาน', is_active: true };
  Db.insert('Stations', [hot, prep, bar]);

  var spicy = id(), extra = id(), sweet = id();
  Db.insert('OptionGroups', [
    { id: spicy, name_th: 'ระดับความเผ็ด', name_en: 'Spice level', min_select: 1, max_select: 1, is_active: true },
    { id: extra, name_th: 'เพิ่มเติม', name_en: 'Extras', min_select: 0, max_select: 2, is_active: true },
    { id: sweet, name_th: 'ความหวาน', name_en: 'Sweetness', min_select: 1, max_select: 1, is_active: true }
  ]);
  Db.insert('Options', [
    [spicy, 'ไม่เผ็ด', 'Not spicy', 0], [spicy, 'เผ็ดน้อย', 'Mild', 0], [spicy, 'เผ็ดมาก', 'Very spicy', 0],
    [extra, 'ไข่ดาว', 'Fried egg', 1000], [extra, 'ข้าวเพิ่ม', 'Extra rice', 1000],
    [sweet, 'หวานปกติ', 'Regular', 0], [sweet, 'หวานน้อย', 'Less sweet', 0]
  ].map(function (o, n) { return { id: id(), group_id: o[0], name_th: o[1], name_en: o[2], extra_satang: o[3], is_sold_out: false, sort: n, is_active: true }; }));

  var cats = {};
  Db.insert('Categories', [['meat', 'เนื้อสัตว์', 'Meat'], ['sea', 'ทะเลและลูกชิ้น', 'Seafood & balls'], ['veg', 'ผักและเส้น', 'Vegetables & noodles'],
    ['dish', 'จานเดียว', 'Single dishes'], ['soup', 'น้ำซุปพิเศษ', 'Special soups'], ['drink', 'เครื่องดื่มและของหวาน', 'Drinks & desserts']]
    .map(function (c, n) { cats[c[0]] = id(); return { id: cats[c[0]], name_th: c[1], name_en: c[2], sort: n, available_from: '', available_to: '', is_active: true }; }));

  var menu = [
    ['meat', 'หมูสไลด์', 'Sliced pork', 0, 'buffet_included', prep, 0, 0, [], true], ['meat', 'เนื้อวัวสไลด์', 'Sliced beef', 0, 'buffet_included', prep, 0, 0, [], true],
    ['meat', 'หมูหมักงา', 'Sesame marinated pork', 0, 'buffet_included', prep, 0, 0, [], false], ['meat', 'ไก่หมักซอส', 'Marinated chicken', 0, 'buffet_included', prep, 0, 0, [], false],
    ['sea', 'กุ้งถาดใหญ่', 'Prawn platter', 0, 'buffet_included', prep, 2, 6, [], true], ['sea', 'ปลาหมึก', 'Squid', 0, 'buffet_included', prep, 0, 0, [], false],
    ['sea', 'ลูกชิ้นรวม', 'Assorted balls', 0, 'buffet_included', prep, 0, 0, [], false],
    ['veg', 'ชุดผักรวม', 'Vegetable set', 0, 'buffet_included', prep, 0, 0, [], false], ['veg', 'เห็ดรวม', 'Mixed mushrooms', 0, 'buffet_included', prep, 0, 0, [], false],
    ['veg', 'วุ้นเส้น', 'Glass noodles', 0, 'buffet_included', prep, 0, 0, [], false],
    ['dish', 'ข้าวกะเพราหมูสับ', 'Basil pork on rice', 6500, 'food', hot, 0, 0, [spicy, extra], true], ['dish', 'ข้าวผัดกุ้ง', 'Prawn fried rice', 8500, 'food', hot, 0, 0, [extra], false],
    ['soup', 'ซุปหม่าล่า', 'Mala soup', 4900, 'addon', hot, 0, 0, [], false], ['soup', 'ซุปต้มยำ', 'Tom yum soup', 4900, 'addon', hot, 0, 0, [spicy], false],
    ['drink', 'ชาไทยเย็น', 'Thai iced tea', 3500, 'addon', bar, 0, 0, [sweet], false], ['drink', 'น้ำเปล่า', 'Water', 1500, 'addon', bar, 0, 0, [], false],
    ['drink', 'ไอศกรีมกะทิ', 'Coconut ice cream', 3500, 'addon', bar, 0, 0, [], false]
  ].map(function (m, n) {
    return {
      id: id(), category_id: cats[m[0]], name_th: m[1], name_en: m[2], description: '', image_url: '', price_satang: m[3], item_type: m[4], station_id: m[5].id,
      max_qty_per_order: m[6], max_qty_per_session: m[7], option_group_ids: m[8], is_recommended: m[9], is_sold_out: false, sort: n, is_active: true
    };
  });
  Db.insert('MenuItems', menu);
  var free = menu.filter(function (m) { return m.item_type === 'buffet_included'; }), rule = {
    price_child_satang: 12900, duration_min: 90, last_order_before_end_min: 15, warn_before_end_min: 10, overtime_grace_min: 5, overtime_fee_satang: 0,
    leftover_fee_satang: 0, qty_per_person_per_order: 3, max_pending_orders: 2, addon_after_last_order: true, is_active: true
  };
  function pack(name, price, items) {
    var p = { id: id(), name: name, price_adult_satang: price, item_ids: items.map(function (m) { return m.id; }) };
    Object.keys(rule).forEach(function (k) { p[k] = rule[k]; });
    return p;
  }
  Db.insert('Packages', [
    pack('บุฟเฟต์มาตรฐาน', 21900, free.filter(function (m) { return m.name_en !== 'Prawn platter' && m.name_en !== 'Sliced beef'; })),
    pack('บุฟเฟต์พรีเมียม', 29900, free)
  ]);
}
