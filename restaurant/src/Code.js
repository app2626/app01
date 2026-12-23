/** จุดเข้าเว็บ: ?t=<โทเคน> = ลูกค้า, ไม่มีพารามิเตอร์หรือ ?p=staff = พนักงาน */
function doGet(e) {
  var p = (e && e.parameter) || {};
  var token = /^[\w-]{40,60}$/.test(p.t || '') ? p.t : '';
  var page = HtmlService.createTemplateFromFile(p.t !== undefined ? 'Customer' : 'Staff');
  page.token = token;
  page.store = token ? storeJson_() : 'null';
  return page.evaluate()
    .setTitle(p.t !== undefined ? 'สั่งอาหาร' : 'ระบบร้านอาหาร')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

/** ชื่อและรูปร้านสำหรับหน้าแรกก่อนลูกค้าใส่ชื่อ แปลง < และ / กันแท็กปิดและกัน Apps Script ตัดลิงก์เป็นคอมเมนต์ */
function storeJson_() {
  try {
    var st = Db.settings();
    return JSON.stringify({ name: st.store_name, logo: st.store_logo }).replace(/[<\/\u2028\u2029]/g, function (c) { return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); });
  } catch (e) { return 'null'; }
}

function include_(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/** ประตูเดียวที่หน้าเว็บเรียก รับและคืนเป็น JSON string */
function api(json) {
  try {
    return JSON.stringify({ ok: true, data: Api.call(JSON.parse(json)) });
  } catch (err) {
    if (err && err.code) return JSON.stringify({ ok: false, error: err.code, params: err.params || {} });
    var setup = err && err.message === 'NOT_SETUP';
    if (!setup) console.error(err && err.stack ? err.stack : String(err));
    return JSON.stringify({ ok: false, error: setup ? 'not_setup' : 'server_error', params: {} });
  }
}
