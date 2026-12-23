// ทดลองระบบบนเครื่องโดยไม่แตะ Google: node dev/server.js
const http = require('http');
const { create, render } = require('./gas-fake');
const port = Number(process.env.PORT || 8123), url = `http://localhost:${port}/`;
const x = create({ url });
x.run('setup');
const pass = /ชั่วคราว: (\w+)/.exec(x.logs.join('\n'))[1];
// DEMO=1 เปิดร้านตลอดวันและตั้งรหัสเป็น owner-pass-1 เพื่อให้ลองได้ทุกเวลา
if (process.env.DEMO) {
  const { s } = x.api('staff.login', { code: 'OWNER', pin: pass }).data;
  x.api('staff.changePin', { s, old_pin: pass, new_pin: 'owner-pass-1' });
  for (const row of x.api('staff.adminList', { s, table: 'Hours' }).data.rows) {
    x.api('staff.adminSave', { s, table: 'Hours', row: { ...row, day_of_week: String(row.day_of_week), open_time: '00:00', close_time: '00:00', last_order_time: '' } });
  }
}
const shim = `<script>window.google={script:{run:(function(){function mk(ok,bad){return{withSuccessHandler:function(f){return mk(f,bad)},withFailureHandler:function(f){return mk(ok,f)},api:function(j){fetch('/api',{method:'POST',body:j}).then(function(r){return r.text()}).then(ok,bad)}}}return mk(function(){},function(){})})()}};</script>`;
http.createServer((req, res) => {
  const u = new URL(req.url, url);
  if (req.method === 'POST' && u.pathname === '/api') {
    let body = '';
    req.on('data', c => (body += c)).on('end', () => { const { fn, args } = JSON.parse(body); res.end(JSON.stringify(x.api(fn, args))); });
    return;
  }
  if (u.pathname !== '/') { res.statusCode = 404; return res.end(); }
  const t = u.searchParams.get('t');
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(render(t !== null ? 'Customer' : 'Staff', { token: t || '', store: x.run('storeJson_') })
    .replace('<head>', '<head><meta name="viewport" content="width=device-width,initial-scale=1">' + shim));
}).listen(port, '127.0.0.1', () => console.log(`พนักงาน: ${url}\nรหัส OWNER / ${process.env.DEMO ? 'owner-pass-1' : pass}`));
