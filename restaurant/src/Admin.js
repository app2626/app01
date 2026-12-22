/** แบบฟอร์มหลังบ้าน: ใช้ทั้งตรวจข้อมูลฝั่งเซิร์ฟเวอร์และวาดฟอร์มฝั่งหน้าเว็บ */
var Admin = (function () {
  var ROLE_LABELS = { waiter: 'พนักงานเสิร์ฟ', kitchen: 'ครัว', cashier: 'แคชเชียร์', manager: 'ผู้จัดการ', owner: 'เจ้าของร้าน' };
  var DAYS = { 0: 'อาทิตย์', 1: 'จันทร์', 2: 'อังคาร', 3: 'พุธ', 4: 'พฤหัสบดี', 5: 'ศุกร์', 6: 'เสาร์' };

  function f(name, label, kind, extra) {
    var o = { name: name, label: label, kind: kind };
    Object.keys(extra || {}).forEach(function (k) { o[k] = extra[k]; });
    return o;
  }
  var REQ = { required: true };
  var ON = f('is_active', 'เปิดใช้งาน', 'bool', { def: true });
  var SORT = f('sort', 'ลำดับการแสดง', 'int', { def: 0 });

  var FORMS = {
    Categories: { label: 'หมวดเมนู', perm: 'admin_menu', title: 'name_th', fields: [
      f('name_th', 'ชื่อหมวด', 'text', REQ), f('name_en', 'ชื่ออังกฤษ', 'text'),
      f('available_from', 'แสดงตั้งแต่เวลา', 'time', { hint: 'เว้นว่าง = ทั้งวัน' }), f('available_to', 'ถึงเวลา', 'time'), SORT, ON] },
    MenuItems: { label: 'เมนู', perm: 'admin_menu', title: 'name_th', fields: [
      f('name_th', 'ชื่อเมนู', 'text', REQ), f('name_en', 'ชื่ออังกฤษ', 'text'),
      f('category_id', 'หมวด', 'ref', { table: 'Categories', required: true }),
      f('item_type', 'ประเภท', 'enum', { required: true, def: 'food', values: { food: 'อาหารคิดราคา', buffet_included: 'รวมในบุฟเฟต์ (0 บาท)', addon: 'นอกบุฟเฟต์ คิดเพิ่ม', merchandise: 'สินค้า' } }),
      f('price_satang', 'ราคา (บาท)', 'money'),
      f('station_id', 'สถานีครัว', 'ref', { table: 'Stations' }),
      f('option_group_ids', 'กลุ่มตัวเลือก', 'refs', { table: 'OptionGroups' }),
      f('description', 'คำอธิบาย', 'text'),
      f('image_url', 'รูปอาหาร', 'image'),
      f('max_qty_per_order', 'สั่งได้สูงสุดต่อครั้ง', 'int', { hint: '0 = ไม่จำกัด' }),
      f('max_qty_per_session', 'สั่งได้สูงสุดต่อโต๊ะ', 'int', { hint: '0 = ไม่จำกัด' }),
      f('is_recommended', 'เมนูแนะนำ', 'bool'), f('is_sold_out', 'ของหมด', 'bool'), SORT, ON] },
    OptionGroups: { label: 'กลุ่มตัวเลือก', perm: 'admin_menu', title: 'name_th', fields: [
      f('name_th', 'ชื่อกลุ่ม', 'text', REQ), f('name_en', 'ชื่ออังกฤษ', 'text'),
      f('min_select', 'เลือกอย่างน้อย', 'int'), f('max_select', 'เลือกได้ไม่เกิน', 'int', { def: 1, hint: '0 = ไม่จำกัด' }), ON] },
    Options: { label: 'ตัวเลือก', perm: 'admin_menu', title: 'name_th', fields: [
      f('group_id', 'อยู่ในกลุ่ม', 'ref', { table: 'OptionGroups', required: true }),
      f('name_th', 'ชื่อตัวเลือก', 'text', REQ), f('name_en', 'ชื่ออังกฤษ', 'text'),
      f('extra_satang', 'บวกราคา (บาท)', 'money'), f('is_sold_out', 'ของหมด', 'bool'), SORT, ON] },
    Packages: { label: 'แพ็กเกจบุฟเฟต์', perm: 'admin_menu', title: 'name', fields: [
      f('name', 'ชื่อแพ็กเกจ', 'text', REQ),
      f('price_adult_satang', 'ราคาผู้ใหญ่ (บาท)', 'money'), f('price_child_satang', 'ราคาเด็ก (บาท)', 'money'),
      f('duration_min', 'เวลานั่ง (นาที)', 'int', { def: 90, min: 1 }),
      f('last_order_before_end_min', 'หยุดรับออเดอร์ก่อนหมดเวลา (นาที)', 'int', { def: 15 }),
      f('warn_before_end_min', 'เริ่มเตือนก่อนหมดเวลา (นาที)', 'int', { def: 10 }),
      f('overtime_grace_min', 'ผ่อนผันเกินเวลา (นาที)', 'int', { def: 5 }),
      f('overtime_fee_satang', 'ค่าเกินเวลาต่อคนต่อนาที (บาท)', 'money'),
      f('leftover_fee_satang', 'ค่าอาหารเหลือต่อ 100 กรัม (บาท)', 'money'),
      f('qty_per_person_per_order', 'ถาดต่อคนต่อครั้งที่สั่ง', 'int', { def: 3, hint: '0 = ไม่จำกัด' }),
      f('max_pending_orders', 'ออเดอร์ค้างในครัวได้ไม่เกิน', 'int', { def: 2, hint: '0 = ไม่จำกัด' }),
      f('addon_after_last_order', 'สั่งเมนูนอกบุฟเฟต์ต่อได้หลังหมดเวลาสั่ง', 'bool', { def: true }),
      f('item_ids', 'เมนูที่รวมในแพ็กเกจ', 'refs', { table: 'MenuItems', filter: { item_type: 'buffet_included' } }), ON] },
    Zones: { label: 'โซน', perm: 'admin_floor', title: 'name', fields: [f('name', 'ชื่อโซน', 'text', REQ), SORT, ON] },
    Tables: { label: 'โต๊ะ', perm: 'admin_floor', title: 'code', fields: [
      f('code', 'เลขโต๊ะ', 'text', { required: true, unique: true }),
      f('zone_id', 'โซน', 'ref', { table: 'Zones', required: true }), f('seats', 'จำนวนที่นั่ง', 'int', { def: 4 }), SORT, ON] },
    Stations: { label: 'สถานีครัว', perm: 'admin_store', title: 'name', fields: [f('name', 'ชื่อสถานี', 'text', REQ), ON] },
    Hours: { label: 'เวลาเปิดร้าน', perm: 'admin_store', title: 'day_of_week', remove: true, fields: [
      f('day_of_week', 'วัน', 'enum', { required: true, values: DAYS, number: true }),
      f('open_time', 'เปิด', 'time', REQ), f('close_time', 'ปิด', 'time', REQ),
      f('last_order_time', 'รับออเดอร์สุดท้าย', 'time', { hint: 'เว้นว่าง = เวลาปิด' })] },
    Holidays: { label: 'วันหยุดพิเศษ', perm: 'admin_store', title: 'date', remove: true, fields: [
      f('date', 'วันที่', 'date', REQ), f('is_closed', 'หยุดทั้งวัน', 'bool', { def: true }),
      f('special_open', 'เปิดพิเศษ', 'time'), f('special_close', 'ปิดพิเศษ', 'time')] },
    Staff: { label: 'พนักงาน', perm: 'admin_staff', title: 'name', fields: [
      f('code', 'รหัสพนักงาน', 'text', { required: true, unique: true }), f('name', 'ชื่อ', 'text', REQ),
      f('role', 'ตำแหน่ง', 'enum', { required: true, def: 'waiter', values: ROLE_LABELS }),
      f('station_id', 'สถานีครัว (เฉพาะครัว)', 'ref', { table: 'Stations' }),
      f('new_pin', 'ตั้ง PIN ใหม่', 'pin', { hint: 'ตัวเลข 6 หลักขึ้นไป ผู้จัดการและเจ้าของใช้รหัส 8 ตัวขึ้นไป' }), ON] }
  };

  var SETTINGS_FORM = [
    f('store_logo', 'รูปโปรไฟล์ร้าน', 'image'), f('store_name', 'ชื่อร้าน', 'text', REQ), f('store_address', 'ที่อยู่', 'text'), f('store_phone', 'เบอร์โทร', 'text'),
    f('tax_id', 'เลขผู้เสียภาษี', 'text'), f('receipt_footer', 'ข้อความท้ายใบเสร็จ', 'text'),
    f('order_approval_mode', 'การรับออเดอร์', 'enum', { values: { auto: 'ส่งเข้าครัวทันที', staff_approve: 'พนักงานอนุมัติก่อน' } }),
    f('vat_mode', 'VAT', 'enum', { values: { include: 'ราคารวม VAT แล้ว', exclude: 'บวก VAT เพิ่ม', none: 'ไม่คิด VAT' } }),
    f('vat_rate_bp', 'อัตรา VAT (%)', 'percent'), f('service_charge_bp', 'ค่าบริการ (%)', 'percent'),
    f('round_mode', 'การปัดเศษ', 'enum', { values: { none: 'ไม่ปัด', down_baht: 'ปัดลงเต็มบาท', nearest_baht: 'ปัดเป็นบาทที่ใกล้สุด', nearest_25: 'ปัดเป็น 25 สตางค์' } }),
    f('order_cooldown_sec', 'เว้นระหว่างรอบสั่ง (วินาที)', 'int'),
    f('max_devices_default', 'จำนวนเครื่องต่อโต๊ะ', 'int', { min: 1 }),
    f('kds_required', 'ปิดรับออเดอร์เมื่อจอครัวหลุดเกิน 2 นาที', 'bool'),
    f('kds_warn_min', 'จอครัวเปลี่ยนเป็นสีส้มเมื่อเกิน (นาที)', 'int'), f('kds_late_min', 'เปลี่ยนเป็นสีแดงเมื่อเกิน (นาที)', 'int'),
    f('shift_diff_limit', 'เงินกะต่างเกินเท่าไรต้องใส่หมายเหตุ (บาท)', 'money'),
    f('public_url', 'ลิงก์เว็บสำหรับพิมพ์ QR', 'url', { hint: 'เว้นว่าง = ใช้ลิงก์ของระบบ' })
  ];

  function bad(field, why) { var e = new Error('invalid'); e.code = 'invalid'; e.params = { field: field.label, why: why }; throw e; }

  /** แปลงและตรวจค่าทีละช่อง lookup(table) คืนรายการแถวสำหรับช่องที่อ้างอิงตารางอื่น */
  function clean(fields, input, lookup) {
    var out = {};
    fields.forEach(function (x) {
      var v = input[x.name];
      if (x.kind === 'pin') return;
      if (x.kind === 'bool') { out[x.name] = v === true; return; }
      if (x.kind === 'int' || x.kind === 'money' || x.kind === 'percent') {
        if (v === undefined || v === null || v === '') v = 0;
        if (!Core.int(v, x.min || 0, x.kind === 'percent' ? 10000 : 1e9)) bad(x, 'ต้องเป็นตัวเลขตั้งแต่ ' + (x.min || 0) + ' ขึ้นไป');
        out[x.name] = v;
        return;
      }
      if (x.kind === 'refs') {
        var ids = Array.isArray(v) ? v.map(String) : [], known = {};
        lookup(x.table).forEach(function (r) { known['_' + r.id] = 1; });
        out[x.name] = ids.filter(function (i) { return known['_' + i]; });
        return;
      }
      v = String(v === undefined || v === null ? '' : v).trim();
      if (!v) {
        if (x.required) bad(x, 'ต้องกรอก');
        out[x.name] = '';
        return;
      }
      if (v.length > 500) bad(x, 'ยาวเกินไป');
      if (x.kind === 'enum') {
        if (!Object.prototype.hasOwnProperty.call(x.values, v)) bad(x, 'ค่าไม่ถูกต้อง');
        if (x.number) v = Number(v);
      }
      if (x.kind === 'time' && (!/^\d{2}:\d{2}$/.test(v) || Core.hm(v) === null)) bad(x, 'ใช้รูปแบบ 09:30');
      if (x.kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) bad(x, 'วันที่ไม่ถูกต้อง');
      if ((x.kind === 'url' || x.kind === 'image') && !/^https:\/\/[^\s"'<>\\]+$/.test(v)) bad(x, 'ต้องขึ้นต้นด้วย https');
      if (x.kind === 'ref' && !lookup(x.table).some(function (r) { return r.id === v; })) bad(x, 'ไม่พบข้อมูลที่เลือก');
      out[x.name] = v;
    });
    return out;
  }

  return { FORMS: FORMS, SETTINGS_FORM: SETTINGS_FORM, ROLE_LABELS: ROLE_LABELS, clean: clean };
})();
