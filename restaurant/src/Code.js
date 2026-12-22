/** จุดเข้าเว็บ: ?t=<โทเคน> = ลูกค้า, ไม่มีพารามิเตอร์หรือ ?p=staff = พนักงาน */
function doGet(e) {
  var p = (e && e.parameter) || {};
  var token = /^[\w-]{40,60}$/.test(p.t || '') ? p.t : '';
  var page = HtmlService.createTemplateFromFile(p.t !== undefined ? 'Customer' : 'Staff');
  page.token = token;
  return page.evaluate()
    .setTitle(p.t !== undefined ? 'สั่งอาหาร' : 'ระบบร้านอาหาร')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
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
