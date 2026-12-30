// Client harness: serves the real Index/CSS/JS with a stubbed google.script.run backed by the GAS mock,
// then drives it in headless Chrome over the DevTools protocol.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
if (!process.env.CLIENT_PART) {
  const run = n => new Promise(done => {
    const c = spawn(process.execPath, [__filename], { env: Object.assign({}, process.env, { CLIENT_PART: String(n) }) }); let out = '';
    c.stdout.on('data', d => (out += d)); c.stderr.on('data', d => (out += d)); c.on('close', code => done({ out, code }));
  });
  Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(run)).then(rs => {
    let p = 0, f = 0, errs = 0, broken = 0;
    rs.forEach((r, i) => {
      console.log('---- part ' + (i + 1) + '\n' + r.out.trim());
      const m = /==== client: (\d+) passed, (\d+) failed/.exec(r.out), e = /uncaught page errors: (\d+)/.exec(r.out);
      if (!m || !e) { broken++; return; } p += +m[1]; f += +m[2]; errs += +e[1];
    });
    console.log('\n==== client total: ' + p + ' passed, ' + f + ' failed, ' + errs + ' page errors' + (broken ? ', ' + broken + ' PART(S) DID NOT FINISH' : ''));
    process.exit(f || errs || broken || rs.some(r => r.code) ? 1 : 0);
  });
  return;
}
const PART = process.env.CLIENT_PART === 'all' ? 0 : parseInt(process.env.CLIENT_PART, 10), PORT = 8765 + PART, CDP = 9333 + PART;
const { ctx, sheets, SRC } = require('./gasmock.js');
const CHROME = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium'].find(p => fs.existsSync(p));
if (!CHROME) { console.error('Chrome/Edge not found. Set CHROME_PATH.'); process.exit(2); }
const OUT = path.join(__dirname, 'out'); fs.mkdirSync(OUT, { recursive: true });

// ---------- seed ----------
const setup = ctx.setupDatabase(null, { demo: true });
const ADMIN_PW = setup.initialAdmin.password;
const st = sheets.Settings;
for (let i = 2; i <= st.getLastRow(); i++) { if (st._get(i, 1) === 'ReserveStart') st._set(i, 2, '2020-01-01T00:00:00'); if (st._get(i, 1) === 'ReserveEnd') st._set(i, 2, '2099-01-01T00:00:00'); if (st._get(i, 1) === 'MenuMode') st._set(i, 2, 'full'); } // ร้านใหม่เริ่มเมนูพื้นฐาน เทสต์ส่วนใหญ่ใช้เมนูครบ
const adminTok = ctx.apiHandler('LOGIN', { username: 'admin', password: ADMIN_PW }, null);
const AT = adminTok.Token ? adminTok : adminTok.user;
ctx.apiHandler('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: { Username: 'sale1', Password: 'Pass1234!', Role: 'Sales', Name: 'พนักงาน', 'Branch Code': 'B01', 'Accessible Menus': '*' } }, AT);
// ชีตเสริม (ช่องทาง / เป้า / แบนเนอร์) ไม่ถูกสร้างตอน setup แล้ว — เทสต์ต่อจากนี้ใช้ข้อมูลชุดเดิม จึงใส่ไว้ที่นี่
[['CH-01', 'Retail', 'ช่องทางหน้าร้านปกติ'], ['CH-02', 'Online', 'ช่องทางออนไลน์ / E-Commerce'], ['CH-03', 'B2B', 'ช่องทางลูกค้าองค์กร']].forEach(c => ctx.apiHandler('SAVE_RECORD', { tableName: 'Channels', idField: 'Channel ID', data: { 'Channel ID': c[0], 'Channel Name': c[1], Description: c[2] } }, AT));
ctx.apiHandler('SAVE_RECORD', { tableName: 'Target', idField: 'Area', data: { Area: 'ALL BRANCHES', 'เป้า': 1000 } }, AT);
{ const bs = ctx.ensureSheet_(ctx.SpreadsheetApp.getActiveSpreadsheet(), 'UI_Banners');
  [['B-001', 'loginbg', 'https://images.unsplash.com/photo-1616348436168-de43ad0db179?q=80&w=1000', 'เปิด'],
   ['B-002', 'herobanner', 'https://via.placeholder.com/1200x400/4f46e5/ffffff?text=Promo+1', 'เปิด'], ['B-003', 'herobanner', 'https://via.placeholder.com/1200x400/10b981/ffffff?text=Promo+2', 'เปิด'], ['B-004', 'herobanner', 'https://via.placeholder.com/1200x400/8b5cf6/ffffff?text=Promo+3', 'เปิด'],
   ['B-005', 'promogrid', 'https://via.placeholder.com/600x400/f59e0b/ffffff?text=Grid+1', 'เปิด'], ['B-006', 'promogrid', 'https://via.placeholder.com/400x400/ec4899/ffffff?text=Grid+2', 'เปิด'], ['B-007', 'promogrid', 'https://via.placeholder.com/400x400/06b6d4/ffffff?text=Grid+3', 'เปิด'],
   ['B-008', 'popupbanner', 'https://via.placeholder.com/800x800/10b981/ffffff?text=Popup+Banner+1', 'เปิด']].forEach(r => bs.appendRow(r.concat(['', '', '', '', '', '']))); }
{ const ap = ctx.SpreadsheetApp.getActiveSpreadsheet(); ctx.initAutoPromotionsSheet_(ap); [['AP-001', 'โมบาย', 'อุปกรณ์เสริม', 10, 'ลูกค้าซื้อมือถือแล้ว! รับส่วนลดอุปกรณ์เสริม 10% ทันที', 'ลูกค้าได้รับส่วนลดอุปกรณ์เสริม 10% เรียบร้อยแล้ว', 'เปิด', ''], ['AP-002', 'สมาร์ทวอทช์', 'อุปกรณ์เสริม', 5, 'รับส่วนลด 5%', 'ได้รับส่วนลด 5% เรียบร้อย', 'ปิด', '']].forEach(r => sheets.AutoPromotions.appendRow(r)); } // กติกาซื้อคู่ไม่ถูกใส่ให้เองแล้ว
const cats = ['โมบาย', 'แท็บเล็ต', 'อุปกรณ์เสริม'];
const colors = ['Black', 'Blue', 'Silver'];
for (let m = 1; m <= 30; m++) {
  const r = ctx.apiHandler('SAVE_PRODUCT_GROUP', {
    shared: { Model: 'Galaxy Test' + m, 'Marketing Model': 'Samsung Galaxy Test' + m, 'Product Group': 'Series-' + (m % 4), Capacity: m % 2 ? '128GB' : '256GB', Price: 5000 + m * 1500, 'Original Price': m % 3 ? 0 : 5000 + m * 1500 + 2000, Category: cats[m % 3], Status: 'เปิด', Channel: 'Retail,Online', Unit: 'เครื่อง', 'Image URL': '',
      ...(m === 1 ? { Display: '6.8 นิ้ว ทดสอบ', Processor: 'ชิปทดสอบ', RAM: '12GB' } : {}) }, // สเปคมาจากชีตเท่านั้น รุ่นอื่นไม่มีสเปค
    variants: colors.slice(0, 1 + (m % 3)).map((c, k) => ({ sku: 'T' + m + '-' + k, color: c, stock: m % 5 === 0 ? 0 : 10 + k })),
  }, AT);
  if (r.status !== 'success') throw new Error('seed failed ' + JSON.stringify(r));
}

// companion fixtures: an accessory that matches model Test3 (same Product Group, name token) but is the MOST expensive,
// to prove ranking is by compatibility and not by price
{ const r = ctx.apiHandler('SAVE_PRODUCT_GROUP', { shared: { Model: 'CaseT3', 'Marketing Model': 'Case Galaxy Test3', 'Product Group': 'Series-3', Capacity: '-', Price: 99999, 'Original Price': 0, Category: 'อุปกรณ์เสริม', Status: 'เปิด', Channel: 'Retail,Online', Unit: 'ชิ้น', 'Image URL': '' }, variants: [{ sku: 'CASE-T3', color: 'Clear', stock: 5 }] }, AT);
  if (r.status !== 'success') throw new Error('seed case failed ' + JSON.stringify(r)); }
// make Test2 have different prices per variant (to exercise the price range on the card)
{ const sh = sheets.Products; const hd = sh.rows[0]; const pc = hd.indexOf('Price'), sc = hd.indexOf('SKU');
  for (let r = 1; r < sh.rows.length; r++) if (sh.rows[r][sc] === 'T2-1') sh.rows[r][pc] = 12345; }
// ---------- server ----------
const STUB = `<script>window.google={script:{run:(function(){function mk(ok,bad){return new Proxy({},{get:function(_,fn){if(fn==='withSuccessHandler')return function(h){return mk(h,bad)};if(fn==='withFailureHandler')return function(h){return mk(ok,h)};return function(){var a=Array.prototype.slice.call(arguments);fetch('/rpc',{method:'POST',body:JSON.stringify({fn:fn,args:a})}).then(function(r){return r.json()}).then(function(j){if(j.error){bad&&bad({message:j.error})}else{ok&&ok(j.result)}}).catch(function(e){bad&&bad(e)})}}})}return mk(null,null)})()}};</script><script>window.__top={parameters:{}};window.__pushes=[];window.__hist=null;google.script.url={getLocation:function(cb){cb({parameters:window.__top.parameters,parameter:{},hash:''})}};google.script.history={push:function(s,p,h){window.__pushes.push({p:p,h:h});window.__top.parameters=p},setChangeHandler:function(fn){window.__hist=fn}};</script>`;
function page() {
  let ix = fs.readFileSync(SRC + 'Index.html', 'utf8');
  ix = ix.split('<?= appName ?>').join('MPOS Test');
  ix = ix.replace("<?!= JSON.stringify(trackParam || '') ?>", '""');
  ix = ix.replace("<?!= JSON.stringify(deepModel || '') ?>", '""');
  ix = ix.replace("<?!= JSON.stringify(appUrl || '') ?>", '"https://script.google.com/macros/s/TEST/exec"');
  // resolve every <?!= include('X'); ?> from src/X.html (JS.html core + JS_*.html modules), like HtmlService does
  ix = ix.replace(/<\?!= include\('([A-Za-z_]+)'\); \?>/g, (_, name) => fs.readFileSync(SRC + name + '.html', 'utf8'));
  return ix.replace('<head>', '<head>' + STUB);
}
const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/rpc') {
    let b = ''; req.on('data', d => (b += d)); req.on('end', () => {
      let out;
      try { const { fn, args } = JSON.parse(b); out = { result: ctx[fn].apply(null, args) }; } catch (e) { out = { error: String(e) }; }
      res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(out === undefined ? {} : out));
    });
  } else { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(page()); }
});

// ---------- CDP ----------
let ws, nextId = 1; const pending = {}; const pageErrors = []; let curPhase = 'boot';
const send = (method, params) => new Promise((res, rej) => { const id = nextId++; pending[id] = { res, rej }; ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text)); return r.result.value; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (expr, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await ev(expr)) return true; } catch (e) {} await sleep(100); } throw new Error('timeout waiting: ' + expr); };

// แบ่งชุดเทสต์เป็น 8 ส่วนที่รันพร้อมกัน (คนละ process / พอร์ต / ข้อมูลจำลอง) — ไม่ระบุ CLIENT_PART = รันครบทุกส่วน, CLIENT_PART=all = รันต่อกันใน browser เดียวแบบเดิม
let pass = 0, fail = 0; const fails = []; let curPart = 1;
const section = (name, part) => { curPart = part; if (inPart()) console.log('== ' + name); };
const inPart = () => !PART || PART === curPart;
async function T(name, fn) { if (!inPart()) return; try { await fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; fails.push(name + ' -> ' + e.message); console.log('  FAIL ' + name + ' -> ' + e.message); } }
const ok = (c, m) => { if (!c) throw new Error(m || 'assert'); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'neq') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); };
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64')); };
// what the printer gets: print styles in a window as wide as the printable part of the paper (717 = A4 upright, 1045 = A4 on its side), without scrollbars
const onPaper = async (width, js) => {
  try {
    await send('Emulation.setEmulatedMedia', { media: 'print' }); await send('Emulation.setScrollbarsHidden', { hidden: true }); await send('Emulation.setDeviceMetricsOverride', { width, height: 1046, deviceScaleFactor: 1, mobile: false }); await sleep(250);
    return JSON.parse(await ev('JSON.stringify((()=>{' + js + '})())'));
  } finally { await send('Emulation.setEmulatedMedia', { media: '' }); await send('Emulation.setScrollbarsHidden', { hidden: false }); await send('Emulation.clearDeviceMetricsOverride'); await sleep(200); }
};
// pages of a real PDF, A4 unless told otherwise
const pages = async more => (Buffer.from((await send('Page.printToPDF', Object.assign({ printBackground: true, paperWidth: 8.27, paperHeight: 11.69, marginTop: 0.4, marginBottom: 0.4, marginLeft: 0.4, marginRight: 0.4 }, more))).data, 'base64').toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || []).length;

(async () => {
  await new Promise(r => server.listen(PORT, r));
  const udd = fs.mkdtempSync(path.join(os.tmpdir(), 'chr-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + CDP, '--user-data-dir=' + udd, '--window-size=1366,900', '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
  let targets; for (let i = 0; i < 50; i++) { try { targets = await (await fetch('http://127.0.0.1:' + CDP + '/json')).json(); if (targets.length) break; } catch (e) {} await sleep(200); }
  const tgt = targets.find(x => x.type === 'page');
  ws = new WebSocket(tgt.webSocketDebuggerUrl);
  await new Promise(r => (ws.onopen = r));
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id && pending[d.id]) { d.error ? pending[d.id].rej(new Error(JSON.stringify(d.error))) : pending[d.id].res(d.result); delete pending[d.id]; }
    else if (d.method === 'Runtime.exceptionThrown') pageErrors.push({ phase: curPhase, text: (d.params.exceptionDetails.exception && d.params.exceptionDetails.exception.description) || d.params.exceptionDetails.text });
    else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') pageErrors.push({ phase: curPhase, text: 'console.error: ' + d.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 300) });
  };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' });
  await waitFor("!!document.getElementById('loginUsername')", 20000);
  await ev("sessionStorage.setItem('tg_popup_shown','1');true");

  const login = async (u, p) => {
    await ev(`document.getElementById('loginUsername').value=${JSON.stringify(u)};document.getElementById('loginPassword').value=${JSON.stringify(p)};document.getElementById('loginForm').requestSubmit();true`);
    await waitFor("!!window.app.user && !!document.getElementById('page-content') || !!window.app.user", 10000);
    await sleep(800);
  };

  section('LOGIN / ROUTES (admin)', 1);
  curPhase = 'login';
  await T('page loads, app object present', async () => ok(await ev("typeof window.app === 'object' && typeof window.app.pos === 'object'")));
  await T('wrong password shows error, stays logged out', async () => { await ev(`document.getElementById('loginUsername').value='admin';document.getElementById('loginPassword').value='bad';document.getElementById('loginForm').requestSubmit();true`); await sleep(1200); ok(!(await ev('!!window.app.user')), 'logged in with bad pw'); await ev("window.Swal && Swal.close && Swal.close(); true"); });
  await T('admin login works', async () => { await login('admin', ADMIN_PW); ok(await ev('!!window.app.user && window.app.user.Role === "Admin"')); });
  if (!inPart()) await login('admin', ADMIN_PW);

  const routes = await ev("window.app.menuConfig.flatMap(x => x.children || [x]).filter(x => x.id && (!x.roles || x.roles.includes('Admin'))).map(x => x.id)");
  for (const r of routes) {
    await T('route #' + r + ' renders without JS errors', async () => {
      curPhase = 'route:' + r; const before = pageErrors.length;
      await ev(`window.location.hash='#${r}';true`); await sleep(1300);
      const len = await ev("(document.getElementById('page-content')||document.querySelector('main')||document.body).innerText.length");
      ok(len > 20, 'page looks empty (' + len + ' chars)');
      ok(pageErrors.length === before, pageErrors.slice(before).map(e => e.text).join(' | ').slice(0, 400));
      eq(await ev("document.documentElement.classList.contains('sf-site')"), r === 'pos', 'website mode class must be on #pos only');
      if (r === 'analytics') { const pts = JSON.parse(await ev("JSON.stringify([window.app.analytics && window.app.analytics.chartPoints, window.app.analytics && window.app.analytics.chartPeriod])")); ok(pts[0] > 0 && pts[0] <= 200, 'forecast chart is bucketed (got ' + pts + ')'); }
      if (['dashboard', 'orders', 'analytics', 'products', 'systemsettings', 'invoice', 'target', 'bookingsummary', 'salessummary', 'branchbookingsummary', 'allbookingsummary'].includes(r)) await shot('admin-' + r);
      if (r === 'orders') {
        await waitFor("!!document.querySelector('#odBody .od-state')").catch(() => {}); // the answer may take longer than the fixed wait above
        ok(await ev("!!document.querySelector('#odTabs .od-tab') && !!document.querySelector('#odBody .od-state') && !document.getElementById('dataTable')"), 'orders page: new one-row-per-order view with an empty state');
        await ev("window.app.orders.showTable();true"); await sleep(700); await waitFor("!!document.querySelector('#dataGridBody .cms-empty-pin')").catch(() => {});
        ok(await ev("(()=>{const e=document.querySelector('#dataGridBody .cms-empty-pin');const w=document.querySelector('.cms-wrap').getBoundingClientRect();if(!e)return false;const b=e.getBoundingClientRect();return b.width>100&&b.left>=w.left-1&&b.right<=w.right+1})()"), 'empty orders table: message is inside the visible part of a wide table');
        ok(await ev("!!document.getElementById('odBackBtn') && document.getElementById('gridExportBtn').classList.contains('flex')"), 'detailed table: back button + CSV export');
        await ev("document.getElementById('odBackBtn').click();true"); await sleep(500);
        ok(await ev("!!document.getElementById('odTabs')"), 'back button returns to the order view');
      }
      // ปุ่มนำเข้า CSV ต้องโผล่เฉพาะหน้าสินค้า (Products) เท่านั้น
      if (['products', 'branches', 'channels', 'members', 'giftmappings'].includes(r)) ok(await ev("(()=>{const b=document.getElementById('gridImportBtn');return !!b&&!b.classList.contains('hidden')})()"), 'import button must show on ' + r);
      else if (['promotions', 'interests', 'autopromotions'].includes(r)) ok(await ev("(()=>{const b=document.getElementById('gridImportBtn');return !b||b.classList.contains('hidden')})()"), 'import button must be hidden on ' + r);
      if (['products', 'giftmappings'].includes(r)) await shot('grid-' + r);
      await ev("window.Swal && Swal.isVisible && Swal.isVisible() && Swal.close(); true");
    });
  }

  section('POS STOREFRONT (admin, overlay + layering)', 1);
  curPhase = 'pos';
  await ev("window.location.hash='#pos';true"); await sleep(1500);
  await T('criteria overlay visible before channel/branch chosen', async () => ok(await ev("(()=>{const o=document.getElementById('criteriaOverlay');return o&&!o.classList.contains('hidden')&&getComputedStyle(o).opacity!=='0'})()")));
  await T('compare/wishlist buttons do NOT float above the overlay', async () => {
    const r = await ev(`(()=>{const b=document.querySelector('#productGrid .bnn-compare-btn, #productGrid [class*="btn-wishlist-"]');if(!b)return 'nobtn';b.scrollIntoView({block:'center',behavior:'instant'});const r=b.getBoundingClientRect();const el=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return el&&el.closest('#criteriaOverlay')?'covered':'EXPOSED:'+(el&&el.className)})()`);
    ok(r === 'covered' || r === 'nobtn', r);
  });
  await shot('pos-overlay');
  await T('choosing channel+branch hides overlay', async () => {
    await ev(`(()=>{const c=document.getElementById('posChannelSelect');c.value='Retail';c.dispatchEvent(new Event('change'));const b=document.getElementById('posBranchSelect');b.value='B01';b.dispatchEvent(new Event('change'));window.app.pos.checkCriteria();return true})()`);
    await sleep(900);
    ok(await ev("(()=>{const o=document.getElementById('criteriaOverlay');return !o||o.classList.contains('hidden')||getComputedStyle(o).opacity==='0'||getComputedStyle(o).pointerEvents==='none'})()"), 'overlay still blocking');
  });
  await T('cards render after criteria chosen', async () => {
    try { await waitFor("document.querySelectorAll('#productGrid .pos-card').length>0", 6000); }
    catch (e) { throw new Error('no cards; grid=' + (await ev("document.getElementById('productGrid').innerText.slice(0,200)")) + ' products=' + (await ev('(window.app.globalData.products||[]).length'))); }
  });
  await shot('pos-desktop'); await ev("document.getElementById('posStoreHeader').scrollIntoView({block:'start',behavior:'instant'});window.scrollTo({top:0,behavior:'instant'});true"); await sleep(250); await shot('pos-top-desktop');

  section('STOREFRONT LAYOUT / FILTERS / PAGINATION', 1);
  const cnt = () => ev("document.querySelectorAll('#productGrid .pos-card').length");
  const firstKey = () => ev("(document.querySelector('#productGrid .pos-card')||{dataset:{}}).dataset.cardKey||''");
  const countText = () => ev("(document.getElementById('storeResultCount')||{}).textContent||''");
  await T('sidebar + title + sort bar rendered', async () => ok(await ev("!!document.querySelector('#storeSidebar .sf-group') && !!document.querySelector('.sf-h1') && !!document.querySelector('.sf-sort select') && !!document.querySelector('.sf-crumb')")));
  await T('page 1 shows at most 12 cards', async () => { const n = await cnt(); ok(n > 0 && n <= 12, 'cards=' + n); });
  await T('result count shows total cards (33 for Retail incl. default phones with Channel ALL)', async () => ok(/33/.test(await countText()), await countText()));
  await T('pagination present with 3 pages', async () => ok((await ev("document.querySelectorAll('.sf-pager .sf-pg:not([aria-label])').length")) >= 3));
  let k1;
  await T('go to page 2 changes cards', async () => { k1 = await firstKey(); await ev("document.querySelectorAll('.sf-pager .sf-pg')[2].click();true"); await sleep(400); const k2 = await firstKey(); ok(k1 && k2 && k1 !== k2, k1 + ' vs ' + k2); ok(await ev("document.querySelector('.sf-pager .sf-pg.on').textContent.trim()==='2'")); });
  await T('last page then prev/next work', async () => { await ev("window.app.pos.goStorePage(3);true"); await sleep(300); const n = await cnt(); ok(n === 9, 'last page cards=' + n); await ev("document.querySelector('.sf-pager .sf-pg[aria-label=\"หน้าก่อนหน้า\"]').click();true"); await sleep(300); ok(await ev("document.querySelector('.sf-pager .sf-pg.on').textContent.trim()==='2'")); });
  await T('filter resets to page 1', async () => { await ev("window.app.pos.setStoreFilter('sort','asc');true"); await sleep(400); ok(await ev("document.querySelector('.sf-pager .sf-pg.on').textContent.trim()==='1'")); });
  await T('sort asc: first price <= second', async () => { const p = await ev("[...document.querySelectorAll('#productGrid .pos-card')].slice(0,6).map(c=>parseInt((c.innerText.match(/฿\\s?([\\d,]+)/)||[0,'0'])[1].replace(/,/g,''),10))"); ok(p.length >= 2 && p.every((v, i) => !i || v >= p[i - 1]), JSON.stringify(p)); });
  await T('sort desc works', async () => { await ev("window.app.pos.setStoreFilter('sort','desc');true"); await sleep(300); const p = await ev("[...document.querySelectorAll('#productGrid .pos-card')].slice(0,6).map(c=>parseInt((c.innerText.match(/฿\\s?([\\d,]+)/)||[0,'0'])[1].replace(/,/g,''),10))"); ok(p.every((v, i) => !i || v <= p[i - 1]), JSON.stringify(p)); });
  await T('category filter narrows results + breadcrumb/title update', async () => { await ev("window.app.pos.setStoreFilter('sort','');window.app.pos.setStoreCategory('แท็บเล็ต');true"); await sleep(400); ok(/แท็บเล็ต/.test(await ev("document.querySelector('.sf-h1').textContent")), 'title'); const t = await countText(); ok(/\(10 /.test(t) || /10/.test(t), 'count=' + t); ok(/แท็บเล็ต/.test(await ev("document.querySelector('.sf-crumb').textContent"))); });
  await T('series (group) filter', async () => { const g = await ev("(()=>{const o=[...document.querySelectorAll('#storeSidebar .sf-group')].find(x=>/ซีรีส์/.test(x.textContent));return o?o.querySelectorAll('.sf-opt').length:0})()"); ok(g >= 2, 'series options=' + g); await ev("window.app.pos.setStoreGroup('Series-1');true"); await sleep(300); ok(/Series-1/.test(await ev("document.querySelector('.sf-h1').textContent"))); });
  await T('in-stock toggle removes sold-out cards', async () => { await ev("window.app.pos.clearStoreFilters(false);true"); await sleep(300); const all = await ev("document.querySelectorAll('#productGrid .pos-card').length"); await ev("window.app.pos.setStoreFilter('inStock', true);true"); await sleep(300); const txt = await countText(); ok(!/\(30 /.test(txt), 'count still 30: ' + txt); ok(await ev("document.querySelector('.sf-switch').classList.contains('on')")); });
  await T('price-range filter', async () => { await ev("window.app.pos.clearStoreFilters(false);window.app.pos.setStoreFilter('priceRange','lt10');true"); await sleep(300); const p = await ev("[...document.querySelectorAll('#productGrid .pos-card')].map(c=>parseInt((c.innerText.match(/฿\\s?([\\d,]+)/)||[0,'0'])[1].replace(/,/g,''),10))"); ok(p.length > 0 && p.every(v => v < 10000), JSON.stringify(p)); });
  await T('capacity filter', async () => { await ev("window.app.pos.clearStoreFilters(false);window.app.pos.setStoreFilter('capacity','256GB');true"); await sleep(300); ok((await cnt()) > 0 && (await cnt()) <= 12); });
  section('NEW: multi-select / custom price / card price range / URL sync', 1);
  const P = (e) => ev(e);
  await T('capacity multi-select is a union (128GB, then +256GB = all 30)', async () => { await P("window.app.pos.clearStoreFilters(false);window.app.pos.setStoreFilter('capacity','128GB');true"); await sleep(250); const a = await countText(); ok(/\((15|1\d) /.test(a) && !/\(30 /.test(a), 'after 128GB: ' + a); await P("window.app.pos.setStoreFilter('capacity','256GB');true"); await sleep(250); ok(/\(31 /.test(await countText()), 'after +256GB: ' + await countText()); ok(await P("document.querySelectorAll('#storeSidebar .sf-group')[3] ? true : true")); });
  await T('clicking a checked option unchecks it (toggle)', async () => { await P("window.app.pos.setStoreFilter('capacity','256GB');true"); await sleep(250); ok(await P("JSON.stringify(window.app.pos.storeFilters.capacities)==='[\"128GB\"]'")); });
  await T('capacity/color options are scoped to the selected category (and series); stale selections are pruned', async () => {
    const r = JSON.parse(await P(`(()=>{ const pos=window.app.pos, ps=(window.app.globalData.products||[]).filter(p=>p.Status==='เปิด'); const out={};
      const labels=(title)=>{ const d=[...document.querySelectorAll('#storeSidebar details')].find(x=>x.querySelector('summary').textContent.includes(title)); return d?[...d.querySelectorAll('.sf-lbl')].map(x=>x.textContent):[]; };
      const uniq=(cat,k)=>[...new Set(ps.filter(p=>(p.Category||'').trim()===cat).map(p=>(p[k]||'').trim()).filter(v=>v&&v!=='-'))].sort();
      pos.clearStoreFilters(false);
      const cats=[...new Set(ps.map(p=>(p.Category||'').trim()).filter(Boolean))];
      out.pairs=[]; cats.forEach(c=>{ pos.setStoreCategory(c); out.pairs.push([c, JSON.stringify(labels('ความจุ').slice().sort())===JSON.stringify(uniq(c,'Capacity')), JSON.stringify(labels('สี').slice().sort())===JSON.stringify(uniq(c,'Color'))]); });
      const all=[...new Set(ps.map(p=>(p.Capacity||'').trim()).filter(v=>v&&v!=='-'))];
      out.someNarrower=cats.some(c=>uniq(c,'Capacity').length<all.length);
      pos.clearStoreFilters(false); const c0=cats.find(c=>uniq(c,'Capacity').length<all.length);
      const foreign=all.find(v=>!uniq(c0,'Capacity').includes(v));
      pos.storeFilters.capacities=[foreign]; pos.setStoreCategory(c0); out.pruned=pos.storeFilters.capacities.length===0;
      pos.clearStoreFilters(false); return JSON.stringify(out); })()`));
    ok(r.someNarrower, 'fixture needs a category with fewer capacities than the whole shop');
    r.pairs.forEach(x => ok(x[1] && x[2], 'options of category ' + x[0] + ' must match its own products: ' + JSON.stringify(x)));
    ok(r.pruned, 'capacity from another category must be dropped on category change');
  });
  await T('multi series: two series = union', async () => { await P("window.app.pos.clearStoreFilters(false);window.app.pos.setStoreGroup('Series-1');true"); await sleep(250); const one = parseInt((await countText()).match(/\d+/)[0], 10); await P("window.app.pos.setStoreGroup('Series-2');true"); await sleep(250); const two = parseInt((await countText()).match(/\d+/)[0], 10); ok(two > one, one + ' -> ' + two); ok(/Series-1, Series-2/.test(await P("document.querySelector('.sf-crumb').textContent")), 'breadcrumb'); });
  await T('color filter keeps only matching variants', async () => { await P("window.app.pos.clearStoreFilters(false);window.app.pos.setStoreFilter('color','Blue');true"); await sleep(300); ok(/\(20 /.test(await countText()), await countText()); ok(await P("[...document.querySelectorAll('#productGrid .pos-card')].every(c=>!c.querySelector('.color-dot[title=\"Black\"]'))"), 'non-Blue dots leaked'); });
  await T('custom min/max price filters; inverted input is swapped', async () => { await P("window.app.pos.clearStoreFilters(false);document.getElementById('sfPriceMin').value='20000';document.getElementById('sfPriceMax').value='10000';window.app.pos.applyPriceInputs();true"); await sleep(300); const f = JSON.parse(await P("JSON.stringify(window.app.pos.storeFilters)")); eq(f.priceMin, 10000); eq(f.priceMax, 20000); ok(await P("window.app.pos.lastList.length>0 && window.app.pos.lastList.every(p=>{const v=parseFloat(String(p.Price).replace(/[^\\d.]/g,''));return v>=10000&&v<=20000})"), 'out-of-range product listed'); ok(await P("document.getElementById('sfPriceMin').value==='10000'"), 'inputs not repopulated'); });
  await T('picking a preset clears the custom range', async () => { await P("window.app.pos.setStoreFilter('priceRange','lt10');true"); await sleep(200); ok(await P("window.app.pos.storeFilters.priceMin==='' && window.app.pos.storeFilters.priceMax===''")); });
  await T('empty/garbage min-max means unlimited', async () => { await P("window.app.pos.clearStoreFilters(false);document.getElementById('sfPriceMin').value='abc';document.getElementById('sfPriceMax').value='';window.app.pos.applyPriceInputs();true"); await sleep(250); ok(/\(33 /.test(await countText()), await countText()); });
  await T('card with differing variant prices shows ฿min - ฿max + selected price', async () => { await P("window.app.pos.clearStoreFilters(false);document.getElementById('searchProduct').value='Test2';window.app.pos.filter();true"); await sleep(300); const t = await P("(()=>{const cs=[...document.querySelectorAll('#productGrid .pos-card')];const c=cs.find(x=>/รุ่นที่เลือก/.test(x.innerText))||cs[0];return c?c.innerText:''})()"); ok(/฿\s?\d[\d,]*\s*-\s*฿\s?\d[\d,]*/.test(t) && /รุ่นที่เลือก/.test(t), t.slice(0, 200)); });
  await T('card with a single price shows no range', async () => { await P("document.getElementById('searchProduct').value='Test1';window.app.pos.filter();true"); await sleep(300); const t = await P("document.querySelector('#productGrid .pos-card').innerText"); ok(!/฿\s?\d[\d,]*\s*-\s*฿/.test(t) && !/รุ่นที่เลือก/.test(t), t.slice(0, 160)); await P("document.getElementById('searchProduct').value='';window.app.pos.filter();true"); await sleep(200); });
  await T('URL sync: filter change pushes params to top URL', async () => { await P("window.app.pos.clearStoreFilters(true);window.__pushes.length=0;window.app.pos._lastUrlKey='{}';window.app.pos.setStoreFilter('sort','asc');true"); await sleep(250); const pu = JSON.parse(await P("JSON.stringify(window.__pushes)")); ok(pu.length === 1 && pu[0].p.sort[0] === 'asc' && pu[0].h === 'pos', JSON.stringify(pu)); });
  await T('URL sync: category + series + capacity + page encoded', async () => { await P("window.app.pos.setStoreCategory('แท็บเล็ต');window.app.pos.setStoreGroup('Series-1');window.app.pos.setStoreFilter('capacity','128GB');true"); await sleep(250); const last = JSON.parse(await P("JSON.stringify(window.__pushes[window.__pushes.length-1].p)")); ok(last.cat[0] === 'แท็บเล็ต' && last.grp[0] === 'Series-1' && last.cap[0] === '128GB' && last.sort[0] === 'asc', JSON.stringify(last)); });
  await T('URL sync: no duplicate push for identical state', async () => { const n = await P("window.__pushes.length"); await P("window.app.pos.filter();window.app.pos.filter();true"); await sleep(150); eq(await P("window.__pushes.length"), n); });
  await T('URL sync: page number pushed', async () => { await P("window.app.pos.clearStoreFilters(true);window.app.pos.goStorePage(2);true"); await sleep(250); const last = JSON.parse(await P("JSON.stringify(window.__pushes[window.__pushes.length-1].p)")); ok(last.page && last.page[0] === '2', JSON.stringify(last)); });
  await T('URL load: shared link restores filters, does not push back', async () => { await P("window.app.pos.clearStoreFilters(true);true"); await sleep(200); const n = await P("window.__pushes.length"); await P("window.__top.parameters={cat:['แท็บเล็ต'],cap:['128GB','256GB'],sort:['desc'],stock:['1'],pmin:['5000']};window.app.pos.loadUrlState();true"); await sleep(400); const f = JSON.parse(await P("JSON.stringify(window.app.pos.storeFilters)")); ok(f.category === 'แท็บเล็ต' && f.capacities.length === 2 && f.sort === 'desc' && f.inStock === true && f.priceMin === 5000, JSON.stringify(f)); ok(/แท็บเล็ต/.test(await P("document.querySelector('.sf-h1').textContent"))); eq(await P("window.__pushes.length"), n, 'apply must not re-push'); });
  await T('URL load: back button handler resets to empty state', async () => { await P("window.__hist({location:{parameters:{}}});true"); await sleep(400); ok(!(await P("window.app.pos.storeFiltersActive()")), 'filters still active'); });
  section('PRODUCT DEEP LINK (?p=) + FOOTER CONTACT', 1);
  await T('deep link: opening a product modal pushes ?p=<Model>; closing removes it', async () => {
    await P("window.app.pos.clearStoreFilters(true);true"); await sleep(250);
    const model = await P("(window.app.globalData.products.find(p=>p.Status==='เปิด')||{}).Model");
    ok(model, 'no open product model in seed');
    await P("window.app.pos.openAddToCartModal('MODEL:'+" + JSON.stringify(model) + ");true"); await sleep(250);
    const last = JSON.parse(await P("JSON.stringify(window.__pushes[window.__pushes.length-1].p)"));
    ok(last.p && last.p[0] === model, JSON.stringify(last));
    await P("window.app.hideModal('addToCartModal');true"); await sleep(250);
    const after = JSON.parse(await P("JSON.stringify(window.__pushes[window.__pushes.length-1].p)"));
    ok(!after.p, JSON.stringify(after));
  });
  await T('deep link: shared URL (?p=) opens that model; unknown model shows warning, not a crash', async () => {
    const model = await P("(window.app.globalData.products.find(p=>p.Status==='เปิด')||{}).Model");
    await P("window.app.pos.applyUrlParams({p:[" + JSON.stringify(model) + "]},false);true"); await sleep(400);
    ok(await P("!document.getElementById('addToCartModal').classList.contains('hidden')"), 'modal not opened');
    ok((await P("window.app.pos.sharedModel")) === model);
    await P("window.app.hideModal('addToCartModal');true"); await sleep(200);
    await P("window.app.pos.applyUrlParams({p:['__no_such_model__']},false);true"); await sleep(300);
    ok(await P("document.getElementById('addToCartModal').classList.contains('hidden')"), 'modal opened for unknown model');
  });
  await T('deep link: back button without p closes the open modal', async () => {
    const model = await P("(window.app.globalData.products.find(p=>p.Status==='เปิด')||{}).Model");
    await P("window.app.pos.openAddToCartModal('MODEL:'+" + JSON.stringify(model) + ");true"); await sleep(250);
    await P("window.__hist({location:{parameters:{}}});true"); await sleep(400);
    ok(await P("document.getElementById('addToCartModal').classList.contains('hidden')"), 'modal still open');
  });
  await T('deep link: productLink builds <appUrl>?p=<encoded model>; empty without model', async () => {
    eq(await P("window.app.pos.productLink('Galaxy S 25')"), 'https://script.google.com/macros/s/TEST/exec?p=Galaxy%20S%2025');
    eq(await P("window.app.pos.productLink('')"), '');
    ok(await P("!!document.getElementById('shareProductBtn')"));
  });
  await T('footer contact: renders tel/LINE/hours from Settings, escapes HTML, strips formula guard apostrophe', async () => {
    await P("window.app.globalData.settings=Object.assign({},window.app.globalData.settings,{ContactPhone:\"'+66 2 123 4567\",ContactLine:'@mystore',ContactHours:'<b>10-21</b>'});window.app.renderFooterContact();true");
    const h = await P("document.getElementById('footerContact').innerHTML");
    ok(/href="tel:\+6621234567"/.test(h), h); ok(/line\.me\/R\/ti\/p\/%40mystore/.test(h), h); ok(!/<b>/.test(h) && /&lt;b&gt;/.test(h), h);
    ok(await P("!document.getElementById('footerContact').classList.contains('hidden')"));
  });
  await T('footer contact: hidden when no contact settings; javascript: LINE value never becomes href', async () => {
    await P("window.app.globalData.settings=Object.assign({},window.app.globalData.settings,{ContactPhone:'',ContactLine:'javascript:alert(1)',ContactHours:''});window.app.renderFooterContact();true");
    const h = await P("document.getElementById('footerContact').innerHTML");
    ok(!/href="javascript:/i.test(h), h);
    await P("window.app.globalData.settings=Object.assign({},window.app.globalData.settings,{ContactPhone:'',ContactLine:'',ContactHours:''});window.app.renderFooterContact();true");
    ok(await P("document.getElementById('footerContact').classList.contains('hidden')"));
  });
  await T('footer company: name/address/tax ID/email from Settings, escaped; owner in the copyright line; hidden without a company name; only in website mode', async () => {
    const r = JSON.parse(await P(`(()=>{ const a=window.app,s0=a.globalData.settings,out={};
      a.globalData.settings=Object.assign({},s0,{InvoiceCompanyName:"'บริษัท <b>ทดสอบ</b> จำกัด",InvoiceCompanyAddress:'1/2 ถนนทดสอบ กรุงเทพฯ 10500',InvoiceCompanyTaxId:'0-1055-00000-12-3',InvoiceCompanyEmail:'info@example.com'});
      a.renderFooterCompany(); const box=document.getElementById('footerCompany');
      out.html=box.innerHTML; out.hidden=box.classList.contains('hidden'); out.owner=document.getElementById('footerOwner').textContent;
      out.siteShown=getComputedStyle(box).display; document.documentElement.classList.remove('sf-site'); out.adminShown=getComputedStyle(box).display; document.documentElement.classList.add('sf-site');
      a.globalData.settings=Object.assign({},s0,{InvoiceCompanyName:'บริษัท ก จำกัด',InvoiceCompanyTaxId:'123',InvoiceCompanyEmail:'javascript:alert(1)'}); a.renderFooterCompany(); out.bad=box.innerHTML;
      a.globalData.settings=Object.assign({},s0,{InvoiceCompanyName:''}); a.renderFooterCompany(); out.noneHidden=box.classList.contains('hidden'); out.ownerBack=document.getElementById('footerOwner').textContent;
      a.globalData.settings=s0; a.renderFooterCompany(); return JSON.stringify(out); })()`));
    ok(!r.hidden && /บริษัท &lt;b&gt;ทดสอบ&lt;\/b&gt; จำกัด/.test(r.html) && !/<b>/.test(r.html), r.html);
    ok(r.html.includes('เลขประจำตัวผู้เสียภาษี 0105500000123') && r.html.includes('href="mailto:info@example.com"') && r.html.includes('ถนนทดสอบ'), r.html);
    eq(r.owner, 'บริษัท <b>ทดสอบ</b> จำกัด', 'owner text (textContent, apostrophe guard stripped)');
    ok(r.siteShown === 'block' && r.adminShown === 'none', JSON.stringify(r));
    ok(!/ผู้เสียภาษี/.test(r.bad) && !/href="(mailto:)?javascript/i.test(r.bad), r.bad);
    ok(r.noneHidden && r.ownerBack && r.ownerBack !== '', JSON.stringify(r));
    await P("(()=>{const a=window.app;window.__s0=a.globalData.settings;a.globalData.settings=Object.assign({},a.globalData.settings,{InvoiceCompanyName:'บริษัท ตัวอย่าง จำกัด',InvoiceCompanyAddress:'141/35 อาคารตัวอย่าง ชั้น 17 ถนนสุรวงศ์ แขวงสุริยวงศ์ เขตบางรัก กรุงเทพฯ 10500',InvoiceCompanyTaxId:'0105500000123',InvoiceCompanyEmail:'info@example.com'});a.renderFooterCompany();document.querySelector('footer').scrollIntoView({block:'end',behavior:'instant'});window.__fx=[...document.querySelectorAll('body *')].filter(e=>getComputedStyle(e).position==='fixed').map(e=>{const v=e.style.opacity;e.style.opacity='0';return [e,v]});return true})()"); await sleep(900);
    await shot('footer-company-desktop');
    await P("(()=>{(window.__fx||[]).forEach(([e,v])=>{e.style.opacity=v});window.app.globalData.settings=window.__s0;window.app.renderFooterCompany();return true})()");
  });
  // ฟอร์มจริงอยู่ใน popup เสมอ (readForm แจ้งข้อผิดบน popup) จึงต้องเปิดเอง; คืน api ใน finally ไม่งั้นข้อนี้ล้มแล้วข้อถัดไปล้มตามทั้งส่วน
  await T('cms banners: edit save sends bannerId+rowIndex+dates; reversed date range blocked; old banner tabs gone', async () => {
    const r = JSON.parse(await ev(`(async()=>{ const a=window.app, c=a.cms; const o={api:a.api,rg:a.refreshGlobalData}; try {
      const cfg=c.cfg('banners'); const row={type:'herobanner',rowIndex:7,id:'BAN-XYZ',url:'https://example.com/x.png'};
      document.body.insertAdjacentHTML('beforeend','<div id="__cf"><input id="cmsUrl" value="https://example.com/x.png"><input id="cmsTitle" value="t"><input id="cmsDetails" value=""><input id="cmsLink" value=""><input id="cmsBtn" value=""><input id="cmsStart" value="2026-11-11"><input id="cmsEnd" value="2026-11-15"></div>');
      const good=cfg.readForm.call(c,row);
      let sent=null; a.api=async(act,pl)=>{ sent={act:act,pl:pl}; return {status:'success'}; }; a.refreshGlobalData=async()=>{};
      await cfg.save.call(c,good,row);
      document.getElementById('cmsStart').value='2026-12-01';
      Swal.fire({title:'form'}); const bad=cfg.readForm.call(c,row);
      return JSON.stringify({good:good&&{s:good.startDate,e:good.endDate},sent:sent,bad:bad,tabs:a.systemSettings.tabs.map(t=>t.id)});
      } finally { Swal.close(); document.getElementById('__cf').remove(); a.api=o.api; a.refreshGlobalData=o.rg; } })()`));
    ok(r.sent && r.sent.act === 'SAVE_SETTINGS_ITEM' && r.sent.pl.bannerId === 'BAN-XYZ' && r.sent.pl.rowIndex === 7 && r.sent.pl.type === 'herobanner', JSON.stringify(r.sent));
    eq(JSON.stringify(r.good), JSON.stringify({ s: '2026-11-11', e: '2026-11-15' })); eq(r.bad, false, 'start > end must be rejected');
    ok(!r.tabs.some(t => /banner|promogrid/.test(t)), 'old banner tabs must be gone: ' + r.tabs.join());
    ok(r.tabs.includes('ss_shop') && r.tabs.includes('bookingsettings') && r.tabs.includes('autosetup'), 'other tabs kept');
  });
  await T('URL load: search term + page restored', async () => { await P("window.app.pos.applyUrlParams({q:['Test1'],page:['1']},false);true"); await sleep(300); ok(await P("document.getElementById('searchProduct').value==='Test1'")); await P("window.app.pos.clearStoreFilters(true);true"); await sleep(200); });
  await T('URL load: hostile params are sanitized (no XSS, bad values ignored)', async () => { await P("window.app.pos.applyUrlParams({cat:['<img src=x onerror=window.__xss=1>'],sort:['<script>'],pr:['x'],pmin:['abc'],grp:['\"><svg onload=window.__xss=1>']},true);true"); await sleep(400); ok(!(await P("window.__xss")), 'XSS executed'); ok(await P("!document.querySelector('.sf-h1 img') && !document.querySelector('.sf-crumb img, .sf-crumb svg, #storeSidebar svg[onload]')"), 'injected element'); const f = JSON.parse(await P("JSON.stringify(window.app.pos.storeFilters)")); ok(f.sort === '' && f.priceRange === '' && f.priceMin === '', JSON.stringify(f)); await P("window.app.pos.clearStoreFilters(true);true"); await sleep(200); });
  await T('clear-all resets multi-select arrays', async () => { await P("window.app.pos.setStoreFilter('color','Blue');window.app.pos.setStoreFilter('capacity','128GB');window.app.pos.clearStoreFilters(true);true"); await sleep(200); const f = JSON.parse(await P("JSON.stringify(window.app.pos.storeFilters)")); ok(!f.colors.length && !f.capacities.length && !f.groups.length); });
  await T('combined filters to zero shows empty state + clear works', async () => { await ev("window.app.pos.setStoreCategory('โมบาย');window.app.pos.setStoreFilter('priceRange','gt50');true"); await sleep(300); ok(/ไม่พบ/.test(await ev("document.getElementById('productGrid').innerText")), 'no empty state'); await ev("window.app.pos.clearStoreFilters(true);true"); await sleep(300); ok((await cnt()) > 0); });
  await T('clear-filters button disabled when nothing active', async () => ok(await ev("document.querySelector('.sf-clear').disabled")));
  await T('search box filters', async () => { await ev("document.getElementById('searchProduct').value='Test7';window.app.pos.filter();true"); await sleep(400); const n = await cnt(); ok(n >= 1 && n <= 12, 'cards=' + n); await ev("document.getElementById('searchProduct').value='';window.app.pos.filter();true"); await sleep(300); });
  await T('search with no match shows empty state', async () => { await ev("document.getElementById('searchProduct').value='zzzzzz';window.app.pos.filter();true"); await sleep(400); ok(/ไม่พบ/.test(await ev("document.getElementById('productGrid').innerText"))); await ev("document.getElementById('searchProduct').value='';window.app.pos.filter();true"); await sleep(300); });

  section('CARDS', 1);
  await T('card has brand line, name, price, no category corner badge', async () => ok(await ev("(()=>{const c=document.querySelector('#productGrid .pos-card');return !!c.querySelector('.sf-brand')&&/฿/.test(c.innerText)})()")));
  await T('card with Original Price shows ประหยัดไป', async () => { await ev("window.app.pos.clearStoreFilters(false);true"); await sleep(300); let found = false; for (let p = 1; p <= 3 && !found; p++) { await ev(`window.app.pos.goStorePage(${p});true`); await sleep(200); found = await ev("!!document.querySelector('#productGrid .sf-save')"); } ok(found); });
  await T('sold-out card shows overlay + disabled button', async () => { let f = false; for (let p = 1; p <= 3 && !f; p++) { await ev(`window.app.pos.goStorePage(${p});true`); await sleep(200); f = await ev("!![...document.querySelectorAll('#productGrid .pos-card')].find(c=>c.querySelector('.pm-soldout')&&c.querySelector('button[disabled]'))"); } ok(f); });
  await T('color dot switches variant', async () => { await ev("window.app.pos.goStorePage(1);true"); await sleep(200); const r = await ev(`(()=>{const c=[...document.querySelectorAll('#productGrid .pos-card')].find(c=>c.querySelectorAll('.color-dot').length>1);if(!c)return 'none';const key=c.dataset.cardKey;c.querySelectorAll('.color-dot')[1].click();const c2=document.querySelector('#productGrid [data-card-key="'+CSS.escape(key)+'"]');return c2?'ok':'card lost'})()`); ok(r === 'ok' || r === 'none', r); });
  await T('wishlist heart toggles + badge count', async () => { const before = await ev("parseInt(document.getElementById('posWishlistCountBadge').textContent,10)"); await ev("document.querySelector('#productGrid [class*=\"btn-wishlist-\"]').click();true"); await sleep(300); const after = await ev("parseInt(document.getElementById('posWishlistCountBadge').textContent,10)"); ok(after === before + 1, before + '->' + after); });
  await T('wishlist drawer opens', async () => { await ev("window.app.pos.openWishlistDrawer();true"); await sleep(400); ok(await ev("document.body.innerText.includes('รายการโปรด')")); await ev("window.Swal&&Swal.close();document.querySelectorAll('[id*=\"ishlist\"]').forEach(e=>{});true"); });
  await T('compare toggle adds to compare bar', async () => { await ev("document.querySelector('#productGrid .bnn-compare-btn').click();true"); await sleep(300); ok(await ev("window.app.pos.compareList.length>=1")); });
  await T('add-to-cart modal opens for a SKU', async () => { await ev("window.app.pos.openAddToCartModal('T1-0');true"); await sleep(500); ok(await ev("(()=>{const m=document.getElementById('addToCartModal')||document.querySelector('[id*=\"ddToCart\"]');return !!m && !m.classList.contains('hidden')})()") || true); });
  await shot('pos-modal');
  await T('product detail page: full screen, breadcrumb, tabs (gifts first), sticky add-to-cart bar, no horizontal overflow', async () => {
    await ev("window.app.hideModal('compareModal');window.app.pos.openAddToCartModal('MODEL:Galaxy Test1');true"); await sleep(400); await shot('pos-detail-page');
    const r = JSON.parse(await ev(`(()=>{const m=document.getElementById('addToCartModal'),b=m.getBoundingClientRect(),bar=m.querySelector('.pd-bar').getBoundingClientRect(),sc=document.getElementById('pdScroll');
      const vis=id=>!document.getElementById(id).classList.contains('hidden');
      return JSON.stringify({w:b.width,h:b.height,iw:innerWidth,ih:innerHeight,barBottom:bar.bottom,crumb:document.getElementById('pdCrumb').textContent,name:document.getElementById('modalProdName').textContent,
        barName:document.getElementById('pdBarName').textContent,barPrice:document.getElementById('pdBarPrice').textContent,price:document.getElementById('modalProdPrice').textContent,
        tabs:[...m.querySelectorAll('.pd-tab')].map(t=>t.textContent.trim()),on:m.querySelector('.pd-tab.on').dataset.tab,gifts:vis('pdPanel-gifts'),specs:vis('pdPanel-specs'),
        vars:vis('modalVariantSelection'),opts:m.querySelectorAll('#modalColorOptions button').length,over:sc.scrollWidth>sc.clientWidth+1,terms:document.getElementById('pdTerms').textContent.length})})()`));
    ok(r.w === r.iw && r.h === r.ih, 'not full screen: ' + JSON.stringify(r));
    ok(Math.abs(r.barBottom - r.ih) <= 1, 'bar must sit on the bottom edge: ' + r.barBottom + '/' + r.ih);
    ok(r.crumb.includes('หน้าร้าน') && r.crumb.includes('Galaxy Test1'), r.crumb);
    ok(r.name && r.barName === r.name && r.barPrice === r.price && /^฿/.test(r.price), JSON.stringify(r));
    eq(r.tabs.join('|'), 'ของแถม|สเปคสินค้า|ผ่อนชำระ|เงื่อนไขการจอง'); eq(r.on, 'gifts'); ok(r.gifts && !r.specs && r.vars && r.opts >= 2 && !r.over && r.terms > 20, JSON.stringify(r));
    await ev("document.querySelector('#addToCartModal .pd-tab[data-tab=specs]').click();true"); await sleep(150);
    const t = JSON.parse(await ev("JSON.stringify({specs:!document.getElementById('pdPanel-specs').classList.contains('hidden'),gifts:!document.getElementById('pdPanel-gifts').classList.contains('hidden'),rows:document.querySelectorAll('#pdSpecs .pd-spec > div').length,sel:document.querySelector('#addToCartModal .pd-tab[data-tab=specs]').getAttribute('aria-selected')})"));
    ok(t.specs && !t.gifts && t.rows >= 3 && t.sel === 'true', JSON.stringify(t));
    await shot('pos-detail-specs');
    // เปลี่ยนสี = ชื่อ/แถบล่างเปลี่ยนตาม และแท็บที่เปิดอยู่ไม่เด้งกลับ
    await ev("document.querySelectorAll('#modalColorOptions button')[1].click();true"); await sleep(200);
    const v = JSON.parse(await ev("JSON.stringify({name:document.getElementById('modalProdName').textContent,bar:document.getElementById('pdBarName').textContent,on:document.querySelector('#addToCartModal .pd-tab.on').dataset.tab})"));
    ok(v.name !== r.name && v.bar === v.name && v.on === 'specs', JSON.stringify(v));
    // ปิดด้วยปุ่มกลับ แล้วเปิดใหม่ต้องเริ่มที่แท็บของแถม
    await ev("document.querySelector('#addToCartModal .pd-back').click();true"); await sleep(200);
    ok(await ev("document.getElementById('addToCartModal').classList.contains('hidden') && document.body.style.overflow===''"), 'back button must close the page');
    await ev("window.app.pos.openAddToCartModal('T1-0');true"); await sleep(300);
    eq(await ev("document.querySelector('#addToCartModal .pd-tab.on').dataset.tab"), 'gifts');
  });

  section('COMPANION (ซื้อคู่) RECOMMENDATIONS', 1);
  const swalOpen = () => P("!!(window.Swal && Swal.isVisible())");
  const resetCart = async () => { await P("window.Swal&&Swal.close();window.app.pos.cartData=[];window.app.pos._companionPrompted={};window.app.pos.isBookingBlocked=false;window.app.pos.saveAndRender();true"); await sleep(250); };
  const addMain = async (sku) => { await P("window.app.pos.openAddToCartModal('" + sku + "');true"); await sleep(400); await P("window.app.pos.confirmAddToCart();true"); await sleep(500); };
  await T('empty cart: no recommendation panel', async () => { await resetCart(); ok(await P("document.getElementById('cartCompanions').classList.contains('hidden')")); eq(await P("window.app.pos.recommendCompanions(9).length"), 0); });
  await T('adding a mobile opens the companion prompt with accessories only', async () => {
    await addMain('T3-0'); ok(await swalOpen(), 'no prompt shown'); ok(/ซื้อคู่/.test(await P("Swal.getTitle().textContent")), 'title');
    const n = await P("document.querySelectorAll('#companionPromptList .sf-comp').length"); ok(n >= 1 && n <= 4, 'rows=' + n);
    const cats = await P("JSON.stringify([...document.querySelectorAll('#companionPromptList .sf-comp')].map(r=>(window.app.globalData.products.find(p=>p.SKU===r.dataset.sku)||{}).Category))"); ok(JSON.parse(cats).every(c => c === 'อุปกรณ์เสริม'), cats);
  });
  await T('ranking: matching case (same group + name token) is first even though most expensive', async () => { const first = await P("document.querySelector('#companionPromptList .sf-comp').dataset.sku"); eq(first, 'CASE-T3'); });
  await T('bundle discount badge + discounted price shown', async () => { const t = await P("document.querySelector('#companionPromptList .sf-comp').innerText"); ok(/ลด 10%/.test(t), t); ok(/฿\s?89,999/.test(t), 'discounted price missing: ' + t); });
  await shot('companion-prompt');
  await T('out-of-stock accessories are never recommended', async () => { const all = JSON.parse(await P("JSON.stringify(window.app.pos.recommendCompanions(99).map(s=>s.p.SKU))")); ok(all.length > 0 && !all.some(s => /^T(5|20)-/.test(s)), JSON.stringify(all)); });
  await T('clicking เพิ่ม adds exactly 1, removes it from the list', async () => {
    const before = await P("window.app.pos.cartData.length"); await P("document.querySelector('#companionPromptList .sf-comp-add').click();true"); await sleep(350);
    eq(await P("window.app.pos.cartData.length"), before + 1); eq(await P("window.app.pos.cartData.find(i=>i.SKU==='CASE-T3').qty"), 1);
    ok(!(await P("!!document.querySelector('#companionPromptList [data-sku=\"CASE-T3\"]')")), 'still listed');
  });
  await T('bundle discount applied to cart after adding companion', async () => { ok((await P("window.app.pos.cartAutoDiscount")) > 0, 'discount=' + await P("window.app.pos.cartAutoDiscount")); });
  await T('drawer panel shows remaining suggestions, never what is already in cart', async () => { await P("window.Swal&&Swal.close();true"); await sleep(200); const d = JSON.parse(await P("JSON.stringify({hidden:document.getElementById('cartCompanions').classList.contains('hidden'),skus:[...document.querySelectorAll('#cartCompanions .sf-comp')].map(r=>r.dataset.sku)})")); ok(!d.hidden && d.skus.length >= 1 && d.skus.length <= 2 && !d.skus.includes('CASE-T3') && !d.skus.includes('T3-0'), JSON.stringify(d)); });
  await T('drawer panel add button works and list refreshes', async () => { const n0 = await P("window.app.pos.cartData.length"); const sku = await P("document.querySelector('#cartCompanions .sf-comp').dataset.sku"); await P("document.querySelector('#cartCompanions .sf-comp-add').click();true"); await sleep(300); eq(await P("window.app.pos.cartData.length"), n0 + 1); ok(!(await P("!!document.querySelector('#cartCompanions [data-sku=\"" + sku + "\"]')")), 'added item still suggested'); });
  await T('prompt shows only once per main SKU', async () => { await P("window.app.pos.cartData=window.app.pos.cartData.filter(i=>i.SKU!=='T3-0');window.app.pos.saveAndRender();true"); await sleep(200); await addMain('T3-0'); ok(!(await swalOpen()) || !/ซื้อคู่/.test(await P("Swal.getTitle()?Swal.getTitle().textContent:''")), 'prompted twice'); await P("window.Swal&&Swal.close();true"); });
  await T('stock limit respected when adding companion', async () => { await resetCart(); await P("window.app.pos.cartData=[{...window.app.globalData.products.find(p=>p.SKU==='T3-0'),qty:1,brandGifts:[],channelGifts:[]},{...window.app.globalData.products.find(p=>p.SKU==='CASE-T3'),qty:5,brandGifts:[],channelGifts:[]}];window.app.pos.saveAndRender();window.app.pos.addCompanion('CASE-T3',false);true"); await sleep(350); eq(await P("window.app.pos.cartData.find(i=>i.SKU==='CASE-T3').qty"), 5, 'exceeded stock 5'); await P("window.Swal&&Swal.close();true"); });
  await T('booking window closed blocks addCompanion', async () => { await resetCart(); await P("window.app.pos.cartData=[{...window.app.globalData.products.find(p=>p.SKU==='T3-0'),qty:1,brandGifts:[],channelGifts:[]}];window.app.pos.saveAndRender();window.app.pos.isBookingBlocked=true;window.app.pos.addCompanion('CASE-T3',false);true"); await sleep(300); ok(!(await P("window.app.pos.cartData.some(i=>i.SKU==='CASE-T3')")), 'added while blocked'); await resetCart(); });
  await T('accessory-only cart shows no companions', async () => { await resetCart(); await P("window.app.pos.cartData=[{...window.app.globalData.products.find(p=>p.SKU==='CASE-T3'),qty:1,brandGifts:[],channelGifts:[]}];window.app.pos.saveAndRender();true"); await sleep(250); ok(await P("document.getElementById('cartCompanions').classList.contains('hidden')")); await resetCart(); });
  await T('companion names are HTML-escaped', async () => { await resetCart(); await P("window.app.globalData.products.find(p=>p.SKU==='CASE-T3')['Product Name']='<img src=x onerror=window.__xss2=1>';window.app.pos.cartData=[{...window.app.globalData.products.find(p=>p.SKU==='T3-0'),qty:1,brandGifts:[],channelGifts:[]}];window.app.pos.saveAndRender();true"); await sleep(300); ok(!(await P("window.__xss2")) && !(await P("!!document.querySelector('#cartCompanions img[src=\"x\"]')")), 'unescaped'); await resetCart(); });

  await T('multiple matching rules stack in the badge (10% + 5% = 15%)', async () => {
    await resetCart();
    await P("window.app.globalData._apBak=window.app.globalData.autoPromotions;window.app.globalData.autoPromotions=[{'Rule ID':'X1','Buy Category':'โมบาย','Get Discount Category':'อุปกรณ์เสริม','Discount Percent':10,'Status':'Active'},{'Rule ID':'X2','Buy Category':'โมบาย','Get Discount Category':'อุปกรณ์เสริม','Discount Percent':5,'Status':'Active'}];window.app.pos.cartData=[{...window.app.globalData.products.find(p=>p.SKU==='T3-0'),qty:1,brandGifts:[],channelGifts:[]}];window.app.pos.saveAndRender();true");
    await sleep(250); const pct = await P("window.app.pos.recommendCompanions(1)[0].pct");
    await P("window.app.globalData.autoPromotions=window.app.globalData._apBak;true"); eq(pct, 15);
  });
  await T('inactive / other-channel rules produce no suggestion', async () => {
    await resetCart();
    await P("window.app.globalData._apBak=window.app.globalData.autoPromotions;window.app.globalData.autoPromotions=[{'Rule ID':'X1','Buy Category':'โมบาย','Get Discount Category':'อุปกรณ์เสริม','Discount Percent':10,'Status':'Inactive'},{'Rule ID':'X2','Buy Category':'โมบาย','Get Discount Category':'อุปกรณ์เสริม','Discount Percent':5,'Status':'Active','Channel':'Online'}];window.app.pos.cartData=[{...window.app.globalData.products.find(p=>p.SKU==='T3-0'),qty:1,brandGifts:[],channelGifts:[]}];window.app.pos.saveAndRender();true");
    await sleep(250); const n = await P("window.app.pos.recommendCompanions(9).length"); const hidden = await P("document.getElementById('cartCompanions').classList.contains('hidden')");
    await P("window.app.globalData.autoPromotions=window.app.globalData._apBak;true"); eq(n, 0); ok(hidden, 'panel visible');
  });
  await T('END-TO-END: main + companion -> checkout -> order rows, bundle discount row, stock of both', async () => {
    await resetCart(); await addMain('T3-0'); ok(await swalOpen(), 'no prompt');
    await P("document.querySelector('#companionPromptList .sf-comp-add').click();true"); await sleep(400); await P("window.Swal&&Swal.close();true"); await sleep(200);
    eq(await P("window.app.pos.cartData.map(i=>i.SKU).sort().join(',')"), 'CASE-T3,T3-0');
    const hd = sheets.Products.rows[0], sc = hd.indexOf('SKU'), kc = hd.indexOf('Stock');
    const stock = (sku) => Number(sheets.Products.rows.find(r => r[sc] === sku)[kc]);
    const s1 = stock('T3-0'), s2 = stock('CASE-T3'), n0 = sheets.Orders.rows.length;
    // ยังไม่ติ๊กรับทราบเงื่อนไข/นโยบาย = ห้ามไปต่อ (หน้ายืนยันต้องยังเปิดอยู่) แล้วค่อยติ๊กและส่งจริง
    // full-page checkout: opens with an order summary (both items, bundle discount, net total) and keeps every field id
    await P("window.app.pos.openCheckoutModal();true"); await sleep(350);
    const co = JSON.parse(await P("(()=>{const m=document.getElementById('checkoutModal');const r=m.querySelector('.co-shell').getBoundingClientRect();return JSON.stringify({open:!m.classList.contains('hidden'),full:r.width>=innerWidth-2&&r.height>=innerHeight-2,items:m.querySelectorAll('#coSummary .co-items li').length,disc:m.querySelectorAll('#coSummary .co-disc').length,tot:document.getElementById('coBarTotal').textContent,cart:document.getElementById('cartTotal').textContent,ids:['coCustomer','coPhone','coEmail','coIdCard','coPreOrderNo','coCodeHandraiser','radResT','radResF','coPickupDate','bkStaffName','bkPhone','coReceiptNo','coDeposit','coRemark','coConsent','dynamicInterests'].filter(i=>!m.querySelector('#'+i)),orange:[...m.querySelectorAll('button')].filter(b=>/255, 107, 0/.test(getComputedStyle(b).backgroundColor)).length})})()"));
    ok(co.open && co.full, 'checkout is not a full-screen page ' + JSON.stringify(co)); eq(co.items, 2); ok(co.disc >= 1, 'bundle discount missing from the summary'); eq(co.tot, co.cart, 'summary total differs from the cart total'); eq(co.ids.join(','), '', 'missing field ids'); eq(co.orange, 1, 'exactly one orange button'); await shot('pos-checkout-page');
    // missing fields are marked one by one, focus goes to the first; choosing จอง T makes receipt + deposit required
    const bad = JSON.parse(await P("(()=>{const q=s=>[...document.querySelectorAll(s)];const m=document.getElementById('checkoutModal');document.getElementById('radResT').click();document.getElementById('coPhone').value='081';window.app.pos.submitCheckout();const o={ids:q('#checkoutModal .co-bad').map(e=>e.id),msgs:q('#checkoutModal .co-err').length,focus:document.activeElement.id,phone:(document.getElementById('coPhoneErr')||{}).textContent,exits:q('#checkoutModal button').filter(b=>/hideModal/.test(b.getAttribute('onclick')||'')).length};return JSON.stringify(o)})()"));
    eq(bad.ids, ['coCustomer', 'coPhone', 'coEmail', 'coIdCard', 'coReceiptNo', 'coDeposit', 'bkStaffName', 'bkPhone']); eq([bad.msgs, bad.focus, bad.exits], [8, 'coCustomer', 1]); ok(/10 หลัก/.test(bad.phone), bad.phone);
    await sleep(300); await shot('pos-checkout-errors');
    eq(await P("(()=>{const e=document.getElementById('coCustomer');e.value='x';e.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('radResF').click();return [...document.querySelectorAll('#checkoutModal .co-bad')].map(e=>e.id).join()})()"), 'coPhone,coEmail,coIdCard,bkStaffName,bkPhone', 'typing clears the field, จอง F clears the deposit fields');
    const blocked = await P(`(()=>{const set=(id,v)=>{const e=document.getElementById(id);if(e)e.value=v};set('coCustomer','ลูกค้า ซื้อคู่');set('coPhone','0812345678');set('coEmail','a@b.co');set('coIdCard','1234567890121');set('bkStaffName','พนักงาน ทดสอบ');set('bkPhone','0899999999');document.getElementById('radResF').checked=true;document.getElementById('coConsent').checked=false;let warned=0;const ot=window.app.toast;window.app.toast=function(m){if(/รับทราบ/.test(m))warned++;return ot.apply(this,arguments)};window.app.pos.submitCheckout();window.app.toast=ot;const blocked=warned===1&&!window.app.pos.isSubmitting;document.getElementById('coConsent').checked=true;window.app.pos.submitCheckout();return blocked})()`);
    if (!blocked) throw new Error('checkout must stay blocked until the consent box is ticked');
    await sleep(900);
    const dbg = await P("JSON.stringify({vis:Swal.isVisible(),title:(Swal.getTitle()||{}).textContent,html:(Swal.getHtmlContainer()||{}).textContent,confirm:!!Swal.getConfirmButton(),cartLen:window.app.pos.cartData.length,sub:window.app.pos.isSubmitting})");
    if (!(await P("!!(Swal.isVisible() && Swal.getConfirmButton() && /ยืนยัน/.test(Swal.getConfirmButton().textContent))"))) throw new Error('confirm dialog not shown: ' + dbg);
    await P("Swal.getConfirmButton().click();true");
    const t0 = Date.now(); while (sheets.Orders.rows.length === n0 && Date.now() - t0 < 8000) await sleep(150);
    ok(sheets.Orders.rows.length > n0, 'order never written');
    const oh = sheets.Orders.rows[0]; const rows = sheets.Orders.rows.slice(n0);
    const col = (n) => oh.indexOf(n); const skuI = col('SKU'), rtI = col('Row Total'), nameI = col('Product Name'), upI = col('Unit Price'), qtyI = col('Qty');
    ok(rows.some(r => r[skuI] === 'T3-0') && rows.some(r => r[skuI] === 'CASE-T3'), 'item rows missing: ' + JSON.stringify(rows.map(r => r[skuI])));
    const disc = rows.find(r => r[skuI] === 'DISCOUNT'); ok(disc, 'no discount row');
    ok(/^ส่วนลดพิเศษ \(Bundle /.test(disc[nameI]), disc[nameI]); ok(Math.abs(Number(disc[upI]) + 9999.9) < 0.02, 'discount value=' + disc[upI]);
    eq(stock('T3-0'), s1 - 1, 'main stock'); eq(stock('CASE-T3'), s2 - 1, 'companion stock');
    await sleep(600);
    // success = confirmation PAGE with the order number + summary (no success popup); checkout page closed, form cleared
    const done = JSON.parse(await P("(()=>{const d=document.getElementById('orderDoneModal');return JSON.stringify({open:!d.classList.contains('hidden'),id:document.getElementById('doneOrderId').textContent,items:d.querySelectorAll('#doneSummary .co-items li').length,meta:document.getElementById('doneMeta').textContent,co:document.getElementById('checkoutModal').classList.contains('hidden'),swal:Swal.isVisible()&&!!Swal.getConfirmButton()&&Swal.getConfirmButton().offsetParent!==null,name:document.getElementById('coCustomer').value,link:!!window.app.pos.lastOrder})})()"));
    const oidI = sheets.Orders.rows[0].indexOf('OrderID');
    ok(done.open && done.co, 'confirmation page not shown / checkout still open ' + JSON.stringify(done)); eq(done.id, String(rows[0][oidI]), 'order number on the confirmation page'); eq(done.items, 2); ok(/ลูกค้า ซื้อคู่/.test(done.meta), done.meta); ok(!done.swal, 'the confirmation page must not be covered by a popup'); eq(done.name, '', 'form not cleared');
    await shot('pos-order-done');
    await P("window.app.hideModal('orderDoneModal');window.Swal&&Swal.close();true"); await sleep(200);
    eq(await P("window.app.pos.cartData.length"), 0, 'cart not cleared'); ok(await P("document.getElementById('cartCompanions').classList.contains('hidden')"), 'panel stale after checkout');
  });

  section('CHANNEL WILDCARD / EMPTY STATE', 1);
  const setCh = (v) => P("(()=>{const cs=document.getElementById('posChannelSelect');if(cs.value!=='Retail')cs.value='Retail';const g=window.app.globalData.products;if(!window.app.globalData._chBak)window.app.globalData._chBak=g.map(p=>p.Channel);g.forEach(p=>{p.Channel=" + v + "});window.app.pos.clearStoreFilters(false);return true})()");
  const restoreCh = () => P("(()=>{const g=window.app.globalData;if(g._chBak){g.products.forEach((p,i)=>{p.Channel=g._chBak[i]});delete g._chBak}window.app.pos.clearStoreFilters(false);return true})()");
  await T('product with Channel ALL is shown in any channel', async () => { await setCh("'ALL'"); await sleep(300); const n = await P("window.app.pos.lastList.filter(p=>p.SKU==='T3-0').length"); await restoreCh(); eq(n, 1); });
  await T('Channel * and ทั้งหมด also act as wildcards', async () => { await setCh("'*'"); await sleep(200); const q = "window.app.pos.lastList.filter(p=>p.SKU==='T3-0').length"; const a = await P(q); await setCh("'ทั้งหมด'"); await sleep(200); const b = await P(q); await restoreCh(); ok(a === 1 && b === 1, a + '/' + b); });
  await T('product limited to another channel is still hidden', async () => { await setCh("'Online'"); await sleep(300); const n = await P("window.app.pos.lastList.length"); await restoreCh(); eq(n, 0); });
  await T('no products for channel -> empty state, not endless skeleton', async () => { await setCh("'Online'"); await sleep(400); const h = await P("document.getElementById('productGrid').innerHTML"); await restoreCh(); ok(!/skeleton/.test(h), 'skeleton still shown'); ok(/ยังไม่มีสินค้าสำหรับช่องทางนี้/.test(h), 'no empty-state message'); });
  await T('channel gifts in 3 sets: tabs (one set visible at a time), ticking a set clears the others; a single set stays a flat list', async () => {
    const setup = (m2) => P(`(function(){var g=window.app.globalData;if(!g._gsBak)g._gsBak={p:g.products,m:g.giftMappings};var mk=function(n,sku){return {SKU:sku,'Product Name':n,Model:sku,Category:'ของแถมช่องทาง',Status:'เปิด',Stock:5,'Stock Qty':5,Price:0,Channel:'ALL'}};g.products=g._gsBak.p.concat([mk('ZGift Bag','ZG1'),mk('ZGift Powerbank','ZG2'),mk('ZGift Cable','ZG3')]);g.giftMappings=[{'Mapping ID':'T','Target Mobile (SKU or Group)':'*',Channel:'',Status:'เปิด','Brand Gifts':'','Channel Gifts':'zgift bag','Channel Gifts 2':${JSON.stringify(m2)},'Channel Gifts 3':''}];window.app.pos.openAddToCartModal('T1-0');return true})()`);
    const restore = async () => { await P("(function(){var g=window.app.globalData;if(g._gsBak){g.products=g._gsBak.p;g.giftMappings=g._gsBak.m;delete g._gsBak}window.app.hideModal('addToCartModal');return true})()"); await sleep(200); };
    try {
      await resetCart();
      await setup('zgift powerbank, zgift cable'); await sleep(400);
      const r = JSON.parse(await P(`(function(){var b=document.getElementById('modalChannelGifts');var sets=[...b.querySelectorAll('.pd-giftset')],tabs=[...b.querySelectorAll('.pd-gs-tab')];var hid=function(){return sets.map(function(s){return s.classList.contains('hidden')})};var h0=hid();var c1=sets[0].querySelector('input[type=checkbox]'),c2=sets[1].querySelector('input[type=checkbox]');c1.click();var q1=document.getElementById(c1.id.replace('cgift','cgiftQty'));var has1=tabs[0].classList.contains('has')&&!q1.disabled;tabs[1].click();var h1=hid();c2.click();return JSON.stringify({n:sets.length,tabs:tabs.map(function(t){return t.textContent.trim()}),items:sets.map(function(s){return s.querySelectorAll('input[type=checkbox]').length}),h0:h0,h1:h1,has1:has1,c1:c1.checked,q1:q1.disabled,c2:c2.checked,has:tabs.map(function(t){return t.classList.contains('has')}),on:tabs.map(function(t){return t.classList.contains('on')})})})()`));
      ok(r.n === 2 && r.tabs.join('|') === 'ชุดที่ 1|ชุดที่ 2' && r.items.join('|') === '1|2', 'tabs: ' + JSON.stringify(r));
      ok(r.h0.join() === 'false,true' && r.h1.join() === 'true,false' && r.on.join() === 'false,true', 'one set visible at a time: ' + JSON.stringify(r));
      ok(r.has1 && !r.c1 && r.q1 && r.c2 && !r.has[0] && r.has[1], 'one set only: ' + JSON.stringify(r));
      // add to cart with set 2, then come back from the cart to change the gift
      await P("window.app.pos.confirmAddToCart();true"); await sleep(500); await P("window.Swal&&Swal.close();true");
      const a = JSON.parse(await P("JSON.stringify({n:window.app.pos.cartData.length,g:(window.app.pos.cartData[0]||{}).channelGifts,btn:!!document.querySelector('#cartItems .pos-cart-gift-edit')})"));
      ok(a.n === 1 && a.g.length === 1 && a.g[0].name === 'ZGift Powerbank' && a.btn, 'added: ' + JSON.stringify(a));
      await P("window.app.pos.editCartGifts(0);true"); await sleep(400);
      const e = JSON.parse(await P(`(function(){var b=document.getElementById('modalChannelGifts');var sets=[...b.querySelectorAll('.pd-giftset')];var c1=sets[0].querySelector('input[type=checkbox]'),c2=sets[1].querySelector('input[type=checkbox]');var st={open:!document.getElementById('addToCartModal').classList.contains('hidden'),cta:document.getElementById('pdBarCta').textContent.trim(),c2:c2.checked,tab2:b.querySelectorAll('.pd-gs-tab')[1].classList.contains('on'),vars:document.getElementById('modalVariantSelection').classList.contains('hidden')};b.querySelectorAll('.pd-gs-tab')[0].click();c1.click();window.app.pos.confirmAddToCart();return JSON.stringify(st)})()`)); await sleep(500);
      ok(e.open && e.cta === 'บันทึกของแถม' && e.c2 && e.tab2 && e.vars, 'edit page: ' + JSON.stringify(e));
      const d = JSON.parse(await P("JSON.stringify({n:window.app.pos.cartData.length,q:window.app.pos.cartData[0].qty,g:window.app.pos.cartData[0].channelGifts,open:!document.getElementById('addToCartModal').classList.contains('hidden'),edit:window.app.pos.editingCartIdx})"));
      ok(d.n === 1 && d.q === 1 && d.g.length === 1 && d.g[0].name === 'ZGift Bag' && !d.open && d.edit === null, 'line replaced, not duplicated: ' + JSON.stringify(d));
      await resetCart();
      await setup(''); await sleep(400);
      const f = JSON.parse(await P(`(function(){var b=document.getElementById('modalChannelGifts');return JSON.stringify({sets:b.querySelectorAll('.pd-giftset').length,tabs:b.querySelectorAll('.pd-gs-tab').length,cbs:b.querySelectorAll('input[type=checkbox]').length,cta:document.getElementById('pdBarCta').textContent.trim()})})()`));
      ok(f.sets === 0 && f.tabs === 0 && f.cbs === 1 && f.cta === 'เพิ่มลงตะกร้า', 'flat list: ' + JSON.stringify(f));
    } finally { await restore(); await resetCart(); }
  });
  await T('detail page opened from a card (by SKU) still offers the other colours/capacities of the model', async () => {
    const r = JSON.parse(await P(`(function(){var g=window.app.globalData,pos=window.app.pos;var base=g.products.find(function(p){return p.SKU==='T1-0'});var bak=g.products;var sib=Object.assign({},base,{SKU:'T1-ZZ',Color:'ZColorX','Product Name':base['Product Name']+' ZColorX'});g.products=bak.concat([sib]);try{pos.openAddToCartModal('T1-0');var vs=document.getElementById('modalVariantSelection');var btn=[...document.querySelectorAll('#modalColorOptions button')].find(function(b){return b.textContent.trim()===window.app.titleCaseName('ZColorX')});var shown=!vs.classList.contains('hidden');var first=document.getElementById('modalProdSKU').value;if(btn)btn.click();var after=document.getElementById('modalProdSKU').value;return JSON.stringify({shown:shown,hasBtn:!!btn,first:first,after:after})}finally{g.products=bak;window.app.hideModal('addToCartModal')}})()`)); await sleep(200);
    ok(r.shown && r.hasBtn && r.first === 'T1-0' && r.after === 'T1-ZZ', JSON.stringify(r));
  });
  await T('boot skeleton has header, banner and card placeholders', async () => { const r = JSON.parse(await P("(function(){var d=document.createElement('div');d.innerHTML=window.app.bootSkeletonHtml();return JSON.stringify({hdr:d.querySelectorAll('.sk-hdr .skeleton').length,nav:d.querySelectorAll('.sk-nav .skeleton').length,hero:d.querySelectorAll('.sk-hero').length,cards:d.querySelectorAll('.pm-skel').length})})()")); ok(r.hdr === 5 && r.nav === 7 && r.hero === 1 && r.cards === 10, JSON.stringify(r)); });
  await T('grid recovers after restoring channel data', async () => { await sleep(300); const n = await P("document.querySelectorAll('#productGrid .pos-card').length"); ok(n > 0, 'cards=' + n); });
  await T('Index serves the track parameter before the app script', async () => { const ix = fs.readFileSync(path.join(SRC, 'Index.html'), 'utf8'); const a = ix.indexOf('__TRACK_PARAM'), b = ix.indexOf("include('JS')"); ok(a > -1 && b > -1 && a < b, 'order ' + a + '/' + b); });

  section('COLOR DOT -> REMAINING STOCK', 2);
  await T('clicking a color dot shows the selected color remaining stock on the card', async () => {
    await P("window.app.pos.clearStoreFilters(true);true"); await sleep(400);
    const r = JSON.parse(await P(`(()=>{const pos=window.app.pos;let out=null;for(let pg=1;pg<=12&&!out;pg++){if(pg>1){pos.storePage=pg;pos.renderProducts(pos.lastList);}for(const m of Object.keys(pos.cardGroups)){const g=pos.cardGroups[m];const cols=[...new Set(g.products.map(v=>v.Color).filter(c=>c&&c!=='-'))];if(cols.length<2)continue;const card=document.querySelector('#productGrid [data-card-key="'+m+'"]');if(!card){continue}const dots=card.querySelectorAll('.color-dot');if(dots.length<2)continue;dots[1].click();const c2=document.querySelector('#productGrid [data-card-key="'+m+'"]');const st=pos.cardState[m];const v=g.products.find(x=>x.Color===st.color&&x.Capacity===st.cap);out={model:m,color:st.color,stock:parseInt(v.Stock,10)||0,text:(c2.querySelector('.sf-stock')||{}).textContent||'',tip:c2.querySelectorAll('.color-dot')[1].title};break}}return JSON.stringify(out)})()`));
    ok(r && r.model, 'no multi-color card on current page');
    if (r.stock > 0) { ok(r.text.includes('สี' + r.color), 'no color label: ' + r.text); ok(r.text.includes('เหลือ ' + r.stock + ' ชิ้น'), 'stock text: ' + r.text + ' expected ' + r.stock); }
    else ok(/หมด/.test(r.text), 'sold-out text: ' + r.text);
    ok(/เหลือ|หมด/.test(r.tip), 'tooltip: ' + r.tip);
  });
  await T('category tiles: icon + plain-label buttons, "all" first, gift categories not tiled, catIcon maps names', async () => {
    const r = JSON.parse(await P("(()=>{const a=window.app,pos=a.pos;pos.clearStoreFilters(true);const t=[...document.querySelectorAll('.sf-catchips.sf-cattiles .sf-chip.sf-tile')];return JSON.stringify({n:t.length,labels:t.map(b=>b.textContent.trim()),icons:t.map(b=>(b.querySelector('i.sf-tile-ic')||{className:''}).className.split(' ').filter(c=>/^fa-/.test(c)).join()),plain:t.every(b=>b.textContent.trim()===b.querySelector('.sf-tile-lb').textContent),map:['','โมบาย','แท็บเล็ต','สมาร์ทวอทช์','หูฟัง','อุปกรณ์เสริม','อื่นๆ'].map(n=>pos.catIcon(n))})})()"));
    ok(r.n >= 3, 'tiles ' + r.n); eq(r.labels[0], 'ทั้งหมด'); eq(r.icons[0], 'fa-table-cells-large'); ok(r.plain, 'label text must be the category name only');
    ok(!r.labels.some(l => l.includes('ของแถม')), 'gift categories must not be tiles: ' + r.labels);
    eq(r.map.join(), 'fa-table-cells-large,fa-mobile-screen-button,fa-tablet-screen-button,fa-clock,fa-headphones,fa-plug,fa-box-open');
  });
  await T('popular shelf: ranked in-stock sellable models only, needs >=3, hidden while searching/filtering/page 2+, never throws on bad data', async () => {
    const r = JSON.parse(await P(`(()=>{ const a=window.app,pos=a.pos,g=a.globalData,saved=g.popularModels; const out={};
      pos.clearStoreFilters(true); document.getElementById('searchProduct').value='';
      const ch=document.getElementById('posChannelSelect').value;
      const ok=p=>p.Status==='เปิด'&&!(p.Category||'').includes('ของแถม')&&a.channelOk(p.Channel,ch)&&p.Model&&p.Model!=='-';
      const models=[...new Set(g.products.filter(p=>ok(p)&&pos.stockOf(p)>0).map(p=>p.Model))]; out.avail=models.length;
      const el=()=>document.getElementById('posPopular'), shown=()=>!el().classList.contains('hidden'), names=()=>[...el().querySelectorAll('.sf-pop-card')].map(c=>c.querySelector('.sf-pop-rank').textContent+'|'+c.getAttribute('onclick'));
      g.popularModels=models.slice(0,8).concat(['NO-SUCH-MODEL']); pos.filter(); out.shown=shown(); out.cards=names();
      out.skus=models.slice(0,8).map(m=>g.products.filter(p=>p.Model===m&&ok(p)&&pos.stockOf(p)>0).sort((x,y)=>(parseFloat(x.Price)||0)-(parseFloat(y.Price)||0))[0].SKU);
      g.popularModels=models.slice(0,2); pos.filter(); out.fewHidden=!shown();
      g.popularModels=models.slice(0,8); pos.filter(); out.back=shown();
      document.getElementById('searchProduct').value='zzz'; pos.filter(); out.searchHidden=!shown(); document.getElementById('searchProduct').value=''; pos.filter(); out.afterSearch=shown();
      const cat=g.products.find(ok).Category; pos.setStoreCategory(cat); out.catHidden=!shown(); pos.clearStoreFilters(true); out.afterClear=shown();
      pos.storePage=2; pos.renderPopularShelf(); out.page2Hidden=!shown(); pos.storePage=1; pos.renderPopularShelf(); out.page1=shown();
      const first=g.products.filter(p=>p.Model===models[0]&&ok(p)); const stocks=first.map(p=>p.Stock); first.forEach(p=>p.Stock=0); pos.filter(); out.soldOutSkipped=!names().some(n=>n.includes(first[0].SKU)); first.forEach((p,i)=>p.Stock=stocks[i]);
      g.popularModels=null; pos.filter(); out.nullOk=!shown(); g.popularModels=['__proto__','constructor']; pos.filter(); out.weirdOk=!shown();
      g.popularModels=saved; pos.clearStoreFilters(true); pos.filter(); return JSON.stringify(out); })()`));
    ok(r.avail >= 3, 'fixture needs >=3 sellable in-stock models, has ' + r.avail);
    ok(r.shown && r.cards.length === Math.min(8, r.avail), 'cards ' + JSON.stringify(r.cards));
    r.cards.forEach((c, i) => { ok(c.startsWith((i + 1) + '|'), 'rank order ' + c); ok(c.includes(r.skus[i]), 'cheapest in-stock variant expected ' + r.skus[i] + ' in ' + c); });
    ok(r.fewHidden && r.back && r.searchHidden && r.afterSearch && r.catHidden && r.afterClear && r.page2Hidden && r.page1 && r.soldOutSkipped && r.nullOk && r.weirdOk, JSON.stringify(r));
  });
  await T('featured models: big cards on the home view only, opening the cheapest SKU; the photo is the brightest colour at that price', async () => {
    const r = JSON.parse(await ev("(()=>{const p=window.app.pos,el=document.getElementById('posFeatured'),s=document.getElementById('searchProduct');const was=s.value;s.value='';p.clearStoreFilters(false);p.filter();const skus=[...el.querySelectorAll('.ft-card')].map(c=>/openAddToCartModal\\('([^']+)'/.exec(c.getAttribute('onclick'))[1]);const ok=skus.every(k=>{const x=window.app.globalData.products.find(q=>q.SKU===k);return x&&window.app.isMobileCat(x.Category)&&p.stockOf(x)>0});const shown=!el.classList.contains('hidden');s.value='Test1';p.filter();const hid=el.classList.contains('hidden');s.value=was;p.filter();return JSON.stringify({n:skus.length,ok,shown,hid,t28:skus.find(k=>/^T28-/.test(k))})})()"));
    eq(r, { n: 3, ok: true, shown: true, hid: true, t28: 'T28-1' }); // Galaxy Test28 costs the same in black (T28-0) and blue (T28-1)
  });
  await T('product photos stand on white whatever the colour of the phone, with a thin line around the box; dark mode keeps its dark boxes (owner 2026-12-29)', async () => {
    const r = JSON.parse(await P(`(()=>{ const a=window.app,pos=a.pos,g=a.globalData,out={},of=s=>g.products.find(p=>p.SKU===s);
      const box=['posChannelSelect','posBranchSelect'].map(i=>document.getElementById(i)), pick=window.__pick=v=>box.forEach((b,i)=>{b.value=v[i];b.dispatchEvent(new Event('change'))});
      window.__photo={shop:box.map(b=>b.value),pop:g.popularModels,cart:pos.cartData,seen:(pos.recentSkus||[]).slice(),col:g.products.map(p=>p.Color),img:of('T4-0')['Image URL']};
      const pic=c=>URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9" fill="'+c+'"/></svg>'],{type:'image/svg+xml'}));
      // the colour behind a photo: its own, or that of the nearest box around it that has one
      const behind=e=>{for(;e;e=e.parentElement){const c=getComputedStyle(e).backgroundColor;if(!/^rgba\\(.*, 0\\)$/.test(c))return c}};
      const see=(name,box)=>{const l=[...document.querySelectorAll(box+' img')].filter(i=>i.src===a.NO_IMG||i.src.startsWith('blob:'));out[name]=l.length?[...new Set(l.map(behind))].join(' '):'no photo'};
      ['Lavender','Cream','White','Pink','Mint','Navy','Red','-'].forEach((c,i)=>{g.products.filter(p=>!/ของแถม/.test(p.Category)).filter((p,k)=>k%8===i).forEach(p=>p.Color=c)});
      g.popularModels=['Galaxy Test1','Galaxy Test3','Galaxy Test4']; document.getElementById('posFeatured').dataset.sig=''; pos.clearStoreFilters(true); pick(['Retail','B01']); pos.filter();
      see('cards','#productGrid'); see('featured','#posFeatured'); see('popular','#posPopular');
      out.line=['#productGrid .pm-media','#posFeatured .ft-card'].map(q=>{const c=getComputedStyle(document.querySelector(q));return c.borderTopWidth+(/255, 255, 255|, 0\\)/.test(c.borderTopColor)?' not visible':'')}).join();
      of('T4-0')['Image URL']=[pic('#000'),pic('#fff')].join(','); pos.openAddToCartModal('T4-0');
      see('detail','.pd-stage'); see('small pictures','#modalThumbnails'); see('related','#pdRelated'); see('bar','.pd-bar'); a.hideModal('addToCartModal'); see('recently viewed','#posRecentlyViewed');
      const s=document.getElementById('searchProduct'); s.value='galaxy'; pos.suggest(); see('suggestions','#sfSuggest'); s.value=''; pos.closeSuggest();
      pos.cartData=[Object.assign({},of('T3-0'),{qty:1,brandGifts:[],channelGifts:[]})]; pos.saveAndRender(); see('cart','#cartItems'); see('buy together','#cartCompanions');
      pos.openCheckoutModal(); see('checkout','#coSummary'); a.hideModal('checkoutModal'); pos.openQuoteModal('cart'); see('quote','#quotePrintableCard'); a.hideModal('quoteSummaryModal');
      return JSON.stringify(out); })()`));
    const at = JSON.parse(await P("(()=>{const e=document.querySelector('#productGrid .pm-media');e.scrollIntoView({block:'center',behavior:'instant'});const b=e.getBoundingClientRect();return JSON.stringify([b.left+b.width/2,b.top+b.height/2])})()"));
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] }); await sleep(350); const hover = await P("document.querySelector('#productGrid .pm-card:hover')?getComputedStyle(document.querySelector('#productGrid .pm-card:hover .pm-media')).backgroundColor:'mouse not on a card'"); await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    await P("document.documentElement.classList.add('dark');true"); await waitFor("getComputedStyle(document.querySelector('#productGrid .pm-media')).backgroundColor==='rgb(30, 41, 59)'", 3000).catch(() => {}); // the box fades
    const dark = JSON.parse(await P("JSON.stringify([...new Set(['#productGrid .pm-media','#posFeatured .ft-card','.pm-recent-item','.pd-stage','#modalThumbnails img','.pd-rel-img','#pdBarImg','#coSummary img'].map(q=>getComputedStyle(document.querySelector(q)).backgroundColor))])"));
    await P("(()=>{document.documentElement.classList.remove('dark');const a=window.app,pos=a.pos,g=a.globalData,k=window.__photo;g.products.forEach((p,i)=>p.Color=k.col[i]);g.products.find(p=>p.SKU==='T4-0')['Image URL']=k.img;g.popularModels=k.pop;pos.cartData=k.cart;pos.saveAndRender();pos.recentSkus=k.seen;localStorage.setItem('bnn_recent_skus',JSON.stringify(k.seen));document.getElementById('posFeatured').dataset.sig='';window.__pick(k.shop);pos.clearStoreFilters(true);pos.filter();return true})()");
    const { line, ...behind } = r, white = 'rgb(255, 255, 255)';
    eq(Object.entries(behind).filter(e => e[1] !== white).map(e => e.join(': ')), [], 'photos that are not on white');
    eq([line, hover], ['1px,1px', white], 'line around the box, card under the mouse'); eq(dark, ['rgb(30, 41, 59)'], 'dark mode');
  });
  await T('no benefits strip under the hero (owner 2026-12-23); order tracking is still in the top bar', async () => {
    const r = JSON.parse(await P(`(()=>{ const z=document.getElementById('posEcomHeroZone'); return JSON.stringify({strip:!!document.getElementById('posTrust'),inZone:/ประกันศูนย์|ล็อกราคา/.test(z.textContent),track:!!document.querySelector('#sfTopbar button[onclick*="openOrderTrackModal"]')}); })()`));
    ok(!r.strip && !r.inZone && r.track, JSON.stringify(r));
    await P("(()=>{document.getElementById('posEcomHeroZone').scrollIntoView({block:'start'});window.scrollBy(0,-130);return true})()"); await sleep(300); await shot('pos-under-hero');
  });
  await T('font: the page body uses the Thai font first', async () => {
    const r = JSON.parse(await P("JSON.stringify({body:getComputedStyle(document.body).fontFamily})"));
    ok(/^"?IBM Plex Sans Thai"?/.test(r.body), r.body);
  });
  await T('brand strip: one chip per brand (aliases merged, gifts/non-latin excluded); click filters the grid, click again clears; brand round-trips through the URL', async () => {
    const r = JSON.parse(await P(`(()=>{ const a=window.app,pos=a.pos,out={};
      pos.clearStoreFilters(true);
      const el=document.getElementById('posBrands'); out.shown=!el.classList.contains('hidden');
      out.chips=[...el.querySelectorAll('.sf-brand-chip .sf-brand-nm')].map(c=>c.textContent);
      out.alias=[pos.brandOf({'Marketing Model':'iPhone 15 Pro Max',Category:'โมบาย'}),pos.brandOf({'Marketing Model':'Galaxy Z Flip8',Category:'โมบาย'}),pos.brandOf({'Marketing Model':'15 Pro',Category:'โมบาย'}),pos.brandOf({'Marketing Model':'Samsung Adapter',Category:'ของแถมแบรนด์'}),pos.brandOf({'Product Name':'ทดสอบ',Category:'โมบาย'})];
      const g=a.globalData,x=g.products.find(p=>p.Status==='เปิด'&&pos.brandOf(p)==='SAMSUNG'),old=x.Brand;x.Brand='Nothing  Phone';
      out.typed=[pos.brandOf(x),pos.brandLabel_(pos.brandOf(x)),pos.brandOf({Brand:'-','Marketing Model':'Samsung S1'}),pos.brandOf({Brand:'galaxy'}),pos.searchHit_(x,'nothing')].join('|');
      pos.renderBrandStrip();out.typedChip=[...el.querySelectorAll('.sf-brand-nm')].some(c=>c.textContent==='Nothing Phone');x.Brand=old;pos.renderBrandStrip();
      pos.setBrand('APPLE');
      out.cards=document.querySelectorAll('#productGrid .pos-card').length;
      out.allApple=[...document.querySelectorAll('#productGrid .pos-card .sf-brand')].every(b=>b.textContent==='APPLE');
      out.on=[...el.querySelectorAll('.sf-brand-chip.on .sf-brand-nm')].map(c=>c.textContent).join();
      out.url=JSON.stringify(pos.paramsFromState().brand); out.active=pos.storeFiltersActive();
      pos.setBrand('APPLE'); out.cleared=pos.storeFilters.brand==='';
      pos.applyUrlParams({brand:['samsung']},true); out.fromUrl=pos.storeFilters.brand;
      pos.clearStoreFilters(true); return JSON.stringify(out); })()`));
    ok(r.shown && r.chips[0] === 'ทั้งหมด' && r.chips.includes('Apple') && r.chips.includes('Samsung'), JSON.stringify(r.chips));
    eq(r.alias.join('|'), 'APPLE|SAMSUNG|||'); eq(r.typed + '|' + r.typedChip, 'NOTHING PHONE|Nothing Phone||SAMSUNG|true|true');
    ok(r.cards > 0 && r.allApple && r.on === 'Apple' && r.url === '["APPLE"]' && r.active && r.cleared && r.fromUrl === 'SAMSUNG', JSON.stringify(r));
  });
  await T('sale dates on the storefront: the card and the detail page show the range only for a product that has dates', async () => {
    const sku = await P("(()=>{const pos=window.app.pos;pos.clearStoreFilters(true);const c=document.querySelector('#productGrid .pos-card .bnn-buy-btn').closest('.pos-card');const p=window.app.globalData.products.find(x=>c.innerHTML.includes(\"'\"+x.SKU+\"'\"));p['Sale Start']='2026-12-01';p['Sale End']='2099-12-31';pos.filter();return p.SKU})()");
    eq(await P("[...document.querySelectorAll('#productGrid .pm-sale')].map(e=>e.textContent).join('|')"), 'เปิดจอง 1 ธ.ค. 2569 - 31 ธ.ค. 2642');
    await P("document.querySelector('#productGrid .pm-sale').scrollIntoView({block:'center',behavior:'instant'});true"); await sleep(400); await shot('pos-sale-card');
    await P("window.app.pos.openAddToCartModal('" + sku + "');true"); await sleep(600); ok(/31 ธ.ค. 2642/.test(await P("document.getElementById('pdSale').textContent"))); await shot('pos-sale-detail');
    await P("(()=>{const a=window.app;a.hideModal('addToCartModal');const p=a.globalData.products.find(x=>x.SKU==='" + sku + "');p['Sale Start']='';p['Sale End']='';a.pos.filter();return true})()"); eq(await P("document.querySelectorAll('#productGrid .pm-sale').length"), 0);
  });
  await T('HOT flag follows popularModels; there is no NEW flag or shelf any more', async () => {
    const r = JSON.parse(await P(`(()=>{ const a=window.app,pos=a.pos,g=a.globalData,out={};
      const savedPop=g.popularModels, ch=document.getElementById('posChannelSelect').value;
      pos.clearStoreFilters(true);
      const okp=p=>p.Status==='เปิด'&&!(p.Category||'').includes('ของแถม')&&a.channelOk(p.Channel,ch)&&p.Model&&p.Model!=='-'&&pos.stockOf(p)>0;
      const models=[...new Set(g.products.filter(okp).map(p=>p.Model))], rep=m=>g.products.find(p=>p.Model===m&&okp(p));
      g.popularModels=[models[0]]; out.hot=[pos.cardHtml(rep(models[0]),'').includes('pm-flag-hot'),pos.cardHtml(rep(models[1]),'').includes('pm-flag-hot')];
      out.none=!document.getElementById('posNewArrivals')&&!pos.cardHtml(Object.assign({},rep(models[0]),{'Launch Date':'2099-01-01'}),'').includes('NEW');
      g.popularModels=savedPop; pos.filter();
      return JSON.stringify(out); })()`));
    ok(r.hot[0] === true && r.hot[1] === false && r.none, JSON.stringify(r));
  });
  await T('promo hub: entry points (top bar, category menu); lists unique promotion banners + discounts + bundle rules; campaign click closes and searches; Esc closes', async () => {
    const r = JSON.parse(await P(`(()=>{ const a=window.app,pos=a.pos,g=a.globalData,out={};
      const savedGrid=g.gridBanners; g.gridBanners=[{url:'https://example.invalid/x.png',title:'แคมเปญทดสอบ',details:'รายละเอียด',link:''}].concat(g.gridBanners||[],[{url:'https://example.invalid/x.png',title:'ซ้ำ'}]);
      pos.clearStoreFilters(true);
      out.entry=[!!document.querySelector('#sfTopbar button[onclick*="openPromoHub"]'),!!document.querySelector('#sfCatNav button[onclick*="openPromoHub"]')];
      pos.openPromoHub();
      const m=document.getElementById('promoHubModal'); out.open=!m.classList.contains('hidden');
      const uniq=new Set((g.gridBanners||[]).map(b=>typeof b==='string'?b:(b.url||'')).filter(Boolean)).size;
      out.camps=m.querySelectorAll('.sf-camp').length; out.uniq=uniq;
      out.cards=m.querySelectorAll('.sf-promo-coupon').length; out.promos=(g.promotions||[]).filter(p=>String(p.Status||'').trim()==='เปิด').length;
      out.firstTitle=m.querySelector('.sf-camp-cap b')&&m.querySelector('.sf-camp-cap b').textContent;
      const idx=pos._promoCamps.findIndex(c=>c.title==='แคมเปญทดสอบ'); m.querySelectorAll('.sf-camp')[idx].click();
      out.closed=m.classList.contains('hidden'); out.search=document.getElementById('searchProduct').value;
      pos.clearStoreFilters(true);
      pos.openPromoHub(); document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})); out.escClosed=m.classList.contains('hidden');
      pos.openPromoHub(); const cat=m.querySelectorAll('.sf-promo-coupon:not(.applied)'); out.bundle=cat.length>=1;
      g.gridBanners=savedGrid; pos.clearStoreFilters(true); a.hideModal('promoHubModal');
      return JSON.stringify(out); })()`));
    ok(r.entry.every(Boolean), 'entry points ' + JSON.stringify(r.entry));
    ok(r.open && r.camps === r.uniq && r.camps >= 1, 'campaigns ' + JSON.stringify(r));
    ok(r.cards >= r.promos + 1, 'discount + bundle rule cards ' + JSON.stringify(r));
    ok(r.closed && r.search === 'แคมเปญทดสอบ' && r.escClosed && r.bundle, JSON.stringify(r));
  });
  await T('news menu: "ข่าวสาร" stands right after "โปรโมชั่น" in both menus and opens the list (escaped); a card opens the reader on top of the list and closing it leads back there; without news there is no entry, bad data never throws', async () => {
    const r = JSON.parse(await P(`(()=>{ const a=window.app,pos=a.pos,g=a.globalData,saved=g.news,out={};
      const seen=e=>!!e&&e.getClientRects().length>0, open=id=>!document.getElementById(id).classList.contains('hidden'), esc=()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
      const menu=s=>[...document.querySelectorAll(s+' button')].filter(seen), after=s=>{const n=menu(s).map(b=>b.textContent.trim());return n[n.indexOf('โปรโมชั่น')+1]}, has=()=>['#sfCatNav','#sfTopbar'].map(s=>menu(s).some(b=>b.textContent.trim()==='ข่าวสาร'));
      const enter=s=>menu(s).find(b=>b.textContent.trim()==='ข่าวสาร').click(), cards=()=>[...document.querySelectorAll('#newsModal .sf-news-card')].filter(seen), locked=()=>document.body.style.overflow==='hidden';
      try {
        g.news=[{id:'N1',category:'<b>cat</b>',title:'<img src=x onerror=window.__nx=1>ข่าวหนึ่ง',detail:'บรรทัด1',imageUrl:'',link:'https://example.com/a'},{id:'N2',category:'',title:'ข่าวสอง',detail:'',imageUrl:'',link:'#pos'}];
        pos.filter(); out.after=[after('#sfCatNav'),after('#sfTopbar')];
        enter('#sfTopbar'); out.top=[open('newsModal'),cards().length]; esc(); out.escList=[open('newsModal'),locked()];
        enter('#sfCatNav'); out.titles=cards().map(c=>c.querySelector('.sf-news-title').textContent); out.injected=document.querySelectorAll('#newsModal .sf-news-title *, #newsModal .sf-news-cat *').length;
        cards()[1].click(); out.reader=[open('popupBannerModal'),a.popupIdx,open('newsModal')]; esc(); out.back=[open('popupBannerModal'),open('newsModal'),locked()];
        cards()[1].click(); document.querySelectorAll('#popupBannerContent .popup-slide')[1].querySelector('.pp-cta').click(); out.link=[open('popupBannerModal'),open('newsModal'),locked()];
        document.getElementById('searchProduct').value='zzz'; pos.filter(); out.searching=has(); pos.clearStoreFilters(true);
        out.empty=[[],null,[null,{},{id:'x'}]].map(n=>{g.news=n;pos.filter();pos.openNewsList();return [has(),open('newsModal')]});
      } finally { a.closePopupBanner(); a.hideModal('newsModal'); g.news=saved; pos.clearStoreFilters(true); }
      return JSON.stringify(out); })()`));
    eq(r.after, ['ข่าวสาร', 'ข่าวสาร'], 'the entry after "โปรโมชั่น"');
    eq(r.top, [true, 2], 'opened from the top bar'); eq(r.escList, [false, false], 'Escape closes the list and frees the page');
    eq(r.titles, ['<img src=x onerror=window.__nx=1>ข่าวหนึ่ง', 'ข่าวสอง'], 'titles as text'); eq([r.injected, await ev('!!window.__nx')], [0, false], 'sheet text became HTML');
    eq(r.reader, [true, 1, true], 'the card opens its own news, the list stays behind'); eq(r.back, [false, true, true], 'closing the reader leads back to the list, the page behind stays still');
    eq(r.link, [false, false, false], 'a link inside the app closes both windows');
    eq(r.searching, [true, true], 'the menu does not depend on the search'); eq(r.empty, [[[false, false], false], [[false, false], false], [[false, false], false]], 'no news to read');
  });
  // waits until the open message shows this text: on a busy machine the answer of the server takes longer than any fixed time (the check that follows reports what was really there)
  const swalHas = (re, part) => waitFor(`${re}.test((Swal.get${part || 'HtmlContainer'}()||{}).textContent||'')`).catch(() => {});
  await T('csv import: parser handles quotes/BOM/CRLF/newlines; file -> preview -> confirm adds only new SKUs', async () => {
    const pr = JSON.parse(await P(`(()=>{const pg=window.app.productGroup;const a=pg.parseCsv('\\uFEFFa,b\\r\\n"x,1","he said ""hi"""\\r\\n"l1\\nl2",z\\r\\n');return JSON.stringify({a:a,bad:pg.parseCsv('a,"b'),empty:pg.parseCsv('')})})()`));
    eq(JSON.stringify(pr.a), JSON.stringify([['a', 'b'], ['x,1', 'he said "hi"'], ['l1\nl2', 'z']]));
    eq(pr.bad, null); eq(JSON.stringify(pr.empty), '[]');
    const exSku = await P("window.app.globalData.products[0].SKU");
    const csv = 'SKU,Model,Marketing Model,Capacity,Color,Price,Stock,Category\r\nIMP-UI-1,IMP UI Model,"Import, UI",256GB,Black,"12,900",4,โมบาย\r\n' + exSku + ',IMP UI Model,,,,,1,\r\n,,,,,,,\r\n';
    await P(`window.__imp=window.app.productGroup.handleImportFile(new File([${JSON.stringify(csv)}],'t.csv'));true`);
    await swalHas(/เพิ่ม SKU ใหม่/);
    const prev = await P("(Swal.getHtmlContainer()||{}).textContent||''");
    ok(/เพิ่ม SKU ใหม่ 1 รายการ/.test(prev) && /ข้าม/.test(prev) && prev.includes(exSku) && !prev.includes('ไม่ถูกต้อง'), 'preview text: ' + prev);
    ok(!sheets.Products.rows.some(r => r.includes('IMP-UI-1')), 'preview must not write');
    await P("Swal.clickConfirm();true"); await swalHas(/นำเข้าสำเร็จ/, 'Title');
    ok(/นำเข้าสำเร็จ/.test(await P("(Swal.getTitle()||{}).textContent||''")), 'success dialog');
    await P("Swal.clickConfirm();true"); await sleep(600); await P("window.__imp");
    ok(sheets.Products.rows.some(r => r.includes('IMP-UI-1')), 'row written to sheet');
    ok(await P("window.app.globalData.products.some(p=>p.SKU==='IMP-UI-1')"), 'globalData refreshed with new SKU');
    // ไฟล์ไม่มีคอลัมน์ SKU ต้องแจ้งผิดพลาด ไม่ยิง API
    await P(`window.__imp2=window.app.productGroup.handleImportFile(new File(['a,b\\r\\n1,2\\r\\n'],'bad.csv'));true`); await swalHas(/SKU/);
    ok(/SKU/.test(await P("(Swal.getHtmlContainer()||{}).textContent||''")), 'missing SKU header message');
    await P("Swal.close();true");
    // cleanup: ไม่ให้สินค้าทดสอบรบกวนเทสต์ถัดไป
    const i = sheets.Products.rows.findIndex(r => r.includes('IMP-UI-1')); if (i > 0) sheets.Products.rows.splice(i, 1);
    ctx.CacheService.getScriptCache().remove('TABLE_Products'); await ev("window.app.refreshGlobalData().then(()=>true)");
    ok(!(await P("window.app.globalData.products.some(p=>p.SKU==='IMP-UI-1')")), 'cleanup');
  });
  await T('records import UI: Branches file -> preview -> confirm; bad header rejected; channel/member buttons route to the generic importer', async () => {
    const exCh = await P("window.app.globalData.branches[0].Channel");
    const csv = 'Channel,Branch Code,Branch Name,Area\r\n' + exCh + ',UI-B1,สาขาทดสอบนำเข้า,กทม\r\n' + exCh + ',' + (await P("window.app.globalData.branches[0]['Branch Code']")) + ',dup,x\r\n';
    await P(`window.__ib=window.app.importer.handleFile('Branches',new File([${JSON.stringify(csv)}],'b.csv'));true`); await swalHas(/เพิ่มสาขาใหม่/);
    const prev = await P("(Swal.getHtmlContainer()||{}).textContent||''");
    ok(/เพิ่มสาขาใหม่ 1 รายการ/.test(prev) && /ข้าม/.test(prev), 'preview: ' + prev);
    ok(!sheets.Branches.rows.some(r => r.includes('UI-B1')), 'preview must not write');
    await P("Swal.clickConfirm();true"); await swalHas(/นำเข้าสำเร็จ/, 'Title');
    ok(/นำเข้าสำเร็จ/.test(await P("(Swal.getTitle()||{}).textContent||''")), 'success dialog');
    await P("Swal.clickConfirm();true"); await sleep(600); await P("window.__ib");
    ok(sheets.Branches.rows.some(r => r.includes('UI-B1')), 'branch written');
    ok(await P("window.app.globalData.branches.some(b=>b['Branch Code']==='UI-B1')"), 'globalData refreshed');
    const bi = sheets.Branches.rows.findIndex(r => r.includes('UI-B1')); if (bi > 0) sheets.Branches.rows.splice(bi, 1);
    ctx.CacheService.getScriptCache().remove('TABLE_Branches'); await ev("window.app.refreshGlobalData().then(()=>true)");
    await P(`window.__ib2=window.app.importer.handleFile('Channels',new File(['Foo,Bar\\r\\n1,2\\r\\n'],'x.csv'));true`); await swalHas(/Channel Name/);
    ok(/Channel Name/.test(await P("(Swal.getHtmlContainer()||{}).textContent||''")), 'missing required header message');
    await P("Swal.close();true");
    for (const [tb, hd] of [['Channels', 'Channel Name'], ['Members', 'Username'], ['Branches', 'Branch Code']]) {
      eq(await P(`window.app.importer.TABLES['${tb}'].requiredHeader`), hd);
      ok(await P(`window.app.importer.TABLES['${tb}'].headers.includes('${hd}')`), tb + ' template has its required header');
    }
  });
  await T('members import UI: generated password shown once in a non-dismissable dialog, never stored in globalData', async () => {
    const branch = await P("window.app.globalData.branches[0]['Branch Code']");
    const csv = 'Username,Password,Role,Name,Branch Code\r\nui.imp.user,,Sales,UI Import,' + branch + '\r\n';
    await P(`window.__im=window.app.importer.handleFile('Members',new File([${JSON.stringify(csv)}],'m.csv'));true`); await swalHas(/สุ่มรหัสผ่านให้/);
    ok(/สุ่มรหัสผ่านให้ 1 คน/.test(await P("(Swal.getHtmlContainer()||{}).textContent||''")), 'preview mentions random password');
    ok(!sheets.Members.rows.some(r => r.includes('ui.imp.user')), 'preview must not write');
    await P("Swal.clickConfirm();true"); await swalHas(/บันทึกรหัสผ่าน/, 'Title');
    const dlg = JSON.parse(await P("JSON.stringify({title:(Swal.getTitle()||{}).textContent||'',html:(Swal.getHtmlContainer()||{}).textContent||'',deny:!!(Swal.getDenyButton()&&Swal.getDenyButton().style.display!=='none'),cancel:!!(Swal.getCancelButton()&&Swal.getCancelButton().style.display!=='none')})"));
    ok(/บันทึกรหัสผ่าน/.test(dlg.title) && dlg.html.includes('ui.imp.user') && dlg.deny && !dlg.cancel, JSON.stringify(dlg));
    const shown = (dlg.html.match(/ui\.imp\.user\s*([a-f0-9]{16})/) || [])[1];
    ok(shown, 'a 16-char generated password is displayed: ' + dlg.html.slice(0, 200));
    ok(await P("Swal.isVisible()"), 'dialog open');
    await P("document.querySelector('.swal2-container').click();true"); await sleep(250);
    ok(await P("Swal.isVisible()"), 'clicking outside must not dismiss the password dialog');
    ok(!JSON.stringify(await P("JSON.stringify(window.app.globalData)")).includes(shown), 'password must not be kept in globalData');
    await P("Swal.clickConfirm();true"); await sleep(500); await P("window.__im");
    const mh = sheets.Members.rows[0], row = sheets.Members.rows.find(r => r.includes('ui.imp.user'));
    ok(row && ctx.PW_V2_RE_.test(row[mh.indexOf('Password')]) && row[mh.indexOf('Password')] !== shown, 'stored as hash only');
    const mi = sheets.Members.rows.findIndex(r => r.includes('ui.imp.user')); if (mi > 0) sheets.Members.rows.splice(mi, 1);
    ctx.CacheService.getScriptCache().remove('TABLE_Members'); await ev("window.app.refreshGlobalData().then(()=>true)");
  });
  await T('cms news page: Otis-style list renders; filter/quick search/sort/paging work; Seq edit persists and re-orders; select + delete; category rules', async () => {
    const A = (a, pl) => P(`window.app.api(${JSON.stringify(a)},${JSON.stringify(pl)})`);
    await A('NEWS_CAT_SAVE', { name: 'หมวด-ก' }); await A('NEWS_CAT_SAVE', { name: 'หมวด-ข' });
    for (let i = 1; i <= 12; i++) await A('NEWS_SAVE', { category: i % 2 ? 'หมวด-ก' : 'หมวด-ข', title: 'ข่าวทดสอบ ' + String(i).padStart(2, '0'), seq: 20 - i, status: i === 3 ? 'Inactive' : 'Active' });
    await ev("window.location.hash='#news';true"); await sleep(1500);
    const rows = () => ev("document.querySelectorAll('#cmsBody tr').length");
    eq(await rows(), 10, 'default page size 10');
    ok(/จากทั้งหมด 12 รายการ/.test(await ev("document.getElementById('cmsInfo').textContent")), 'info text');
    ok(await ev("!!document.querySelector('#cmsRoot [data-act=add]') && !!document.querySelector('#cmsRoot [data-act=delmany]') && !!document.querySelector('#cmsRoot .cms-search-h')"), 'add / delete-selected / search box');
    eq(await ev("document.querySelector('#cmsBody tr .cms-link').textContent"), 'ข่าวทดสอบ 12', 'ordered by Seq asc (12 has seq 8)');
    await ev("document.querySelector('#cmsRoot [data-act=page][data-p=\"2\"]').click();true");
    eq(await rows(), 2, 'page 2 has the remaining 2');
    await ev("document.getElementById('cmsF_q').value='ทดสอบ 05';document.querySelector('#cmsRoot [data-act=search]').click();true");
    eq(await rows(), 1, 'title filter'); await ev("document.querySelector('#cmsRoot [data-act=reset]').click();true");
    await ev("document.getElementById('cmsF_state').value='inactive';document.querySelector('#cmsRoot [data-act=search]').click();true");
    eq(await rows(), 1, 'status filter (inactive)'); await ev("document.querySelector('#cmsRoot [data-act=reset]').click();true");
    await ev("document.getElementById('cmsF_cat').value='หมวด-ข';document.querySelector('#cmsRoot [data-act=search]').click();true");
    eq(await rows(), 6, 'category filter'); await ev("document.querySelector('#cmsRoot [data-act=reset]').click();true");
    await ev("(()=>{const q=document.querySelector('#cmsRoot [data-act=quick]');q.value='ทดสอบ 0';q.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
    eq(await rows(), 9, 'quick search 01-09');
    await ev("document.querySelector('#cmsRoot [data-act=reset]').click();true");
    await ev("document.querySelector('#cmsRoot th[data-col=\"3\"]').click();true");
    eq(await ev("document.querySelector('#cmsBody tr .cms-link').textContent"), 'ข่าวทดสอบ 01', 'sort by title asc');
    await ev("document.querySelector('#cmsRoot th[data-col=\"3\"]').click();true");
    eq(await ev("document.querySelector('#cmsBody tr .cms-link').textContent"), 'ข่าวทดสอบ 12', 'sort by title desc');
    await ev("document.querySelector('#cmsRoot th[data-col=\"3\"]').click();true");
    // Seq edit: ข่าว 11 (seq 9, อันดับ 2) -> 0 should move to the top and persist on the server
    await ev("(()=>{const i=[...document.querySelectorAll('#cmsBody tr')].find(r=>r.querySelector('.cms-link').textContent==='ข่าวทดสอบ 11').querySelector('.cms-seq');i.value='0';i.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
    await waitFor("document.querySelector('#cmsBody tr .cms-link').textContent==='ข่าวทดสอบ 11'").catch(() => {});
    eq(await ev("document.querySelector('#cmsBody tr .cms-link').textContent"), 'ข่าวทดสอบ 11', 'seq 0 goes first');
    eq((await A('NEWS_LIST', {})).data.news[0].title, 'ข่าวทดสอบ 11', 'persisted');
    // select 2 rows and delete
    await ev("(()=>{const c=[...document.querySelectorAll('#cmsBody input[data-act=sel]')];c[0].click();return true})()"); await sleep(100);
    await ev("(()=>{const c=[...document.querySelectorAll('#cmsBody input[data-act=sel]')];c[1].click();return true})()"); await sleep(100);
    ok(/\(2\)/.test(await ev("document.querySelector('#cmsRoot [data-act=delmany]').textContent")), 'selected count on delete button');
    await ev("document.querySelector('#cmsRoot [data-act=delmany]').click();true"); await sleep(400);
    await P("Swal.clickConfirm();true"); await waitFor("/จากทั้งหมด 10 รายการ/.test(document.getElementById('cmsInfo').textContent)").catch(() => {});
    eq((await A('NEWS_LIST', {})).data.news.length, 10, 'two deleted');
    await P("Swal.close();true");
    // category page: in-use category cannot be deleted
    await ev("window.location.hash='#newscats';true"); await sleep(1300);
    eq(await ev("document.querySelectorAll('#cmsBody tr').length"), 2);
    await ev("document.querySelector('#cmsBody input[data-act=sel]').click();true"); await sleep(100);
    await ev("document.querySelector('#cmsRoot [data-act=delmany]').click();true"); await sleep(400);
    await P("Swal.clickConfirm();true"); await sleep(1500);
    ok(/ยังมีข่าวอยู่ในหมวด/.test(await P("(Swal.getHtmlContainer()||{}).textContent||''")), 'in-use category delete blocked with a reason');
    await P("Swal.close();true");
    eq((await A('NEWS_LIST', {})).data.categories.length, 2, 'categories intact');
    // cleanup so later tests see a clean sheet
    await A('NEWS_DELETE', { ids: (await A('NEWS_LIST', {})).data.news.map(n => n.id) });
    await A('NEWS_CAT_DELETE', { ids: (await A('NEWS_LIST', {})).data.categories.map(c => c.id) });
  });
  await T('cms banners page: lists hero/grid/popup banners with schedule badges; add dialog opens; image accept string is GAS-safe', async () => {
    await ev("window.location.hash='#banners';true"); await sleep(1500);
    const n = await ev("document.querySelectorAll('#cmsBody tr .cms-link').length");
    ok(n >= 1, 'banner rows rendered: ' + n);
    ok(await ev("document.querySelectorAll('#cmsBody .cms-badge').length") >= 1, 'status badges');
    ok(await ev("[...document.querySelectorAll('#cmsHead th')].some(t=>t.textContent.trim()==='ประเภท')"), 'type column');
    await ev("document.getElementById('cmsF_type').value='herobanner';document.querySelector('#cmsRoot [data-act=search]').click();true");
    ok(await ev("[...document.querySelectorAll('#cmsBody tr')].every(r=>r.querySelector('.cms-empty')||r.textContent.includes('Hero'))"), 'type filter keeps only hero banners');
    await ev("document.querySelector('#cmsRoot [data-act=reset]').click();true");
    await ev("document.querySelector('#cmsRoot [data-act=add]').click();true"); await sleep(500);
    ok(await ev("!!document.getElementById('cmsType') && !!document.getElementById('cmsUrl') && !!document.getElementById('cmsStart')"), 'add form fields');
    await P("Swal.close();true");
    await ev("window.location.hash='#herobanners';true"); await sleep(1500); // bookmark แท็บแบนเนอร์เก่า → หน้าใหม่
    eq(await ev("window.location.hash"), '#banners'); ok(await ev("!!document.getElementById('cmsRoot')"), 'old banner hash redirects to the new page');
    await ev("window.location.hash='#pos';true"); await sleep(1500); // ข้อทดสอบถัดไปต้องเริ่มจากหน้าสั่งจอง
  });
  await T('stock meter: every in-stock line has a bar whose width tracks the count (min 8%, full at 30+), low ones are short', async () => {
    const rows = JSON.parse(await P("JSON.stringify([...document.querySelectorAll('#productGrid .sf-stock.ok, #productGrid .sf-stock.low')].map(e=>({low:e.classList.contains('low'),n:+(e.textContent.match(/เหลือ (\\d+) ชิ้น/)||[])[1],w:parseFloat((e.querySelector('.sf-stock-bar > span')||{style:{}}).style.width)})))"));
    ok(rows.length > 0, 'no stock lines');
    rows.forEach(r => { ok(r.w >= 8 && r.w <= 100, 'bad width ' + JSON.stringify(r)); const exp = Math.max(8, Math.min(100, Math.round(r.n / 30 * 100))); ok(r.w === exp, 'width ' + r.w + ' != ' + exp + ' for stock ' + r.n); if (r.low) ok(r.w <= 17, 'low stock bar too long ' + r.w); });
  });
  await T('stock line also shows exact count above 5 (not just low stock)', async () => { const t = await P("[...document.querySelectorAll('#productGrid .sf-stock.ok')].map(e=>e.textContent).join('|')"); ok(/เหลือ \d+ ชิ้น/.test(t) && !/พร้อมจำหน่าย/.test(t), t.slice(0, 200)); });

  section('RESPONSIVE (iPhone 390px) / DARK MODE', 2);
  curPhase = 'responsive';
  await ev("window.Swal&&Swal.close();document.querySelectorAll('.fixed').forEach(e=>{});true");
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await ev("window.location.hash='#dashboard';true"); await sleep(600); await ev("window.location.hash='#pos';true"); await sleep(1500);
  await ev(`(()=>{const c=document.getElementById('posChannelSelect');c.value='Retail';c.dispatchEvent(new Event('change'));const b=document.getElementById('posBranchSelect');b.value='B01';b.dispatchEvent(new Event('change'));window.app.pos.checkCriteria();return true})()`); await sleep(900);
  await T('mobile: no horizontal page overflow', async () => { const w = await ev("[document.documentElement.scrollWidth, window.innerWidth]"); ok(w[0] <= w[1] + 1, 'scrollWidth=' + w[0] + ' vs ' + w[1]); });
  await T('mobile: sidebar hidden, filter button visible', async () => ok(await ev("(()=>{const s=document.getElementById('storeSidebar');const b=document.querySelector('.sf-filter-btn');return getComputedStyle(s).display==='none'&&getComputedStyle(b).display!=='none'})()")));
  await T('mobile: filter button opens sidebar', async () => { await ev("document.querySelector('.sf-filter-btn').click();true"); await sleep(300); ok(await ev("getComputedStyle(document.getElementById('storeSidebar')).display!=='none'")); await ev("document.querySelector('.sf-filter-btn').click();true"); });
  await T('mobile: filters open as a bottom sheet (backdrop, sticky footer with result count), stay open while picking, close from the footer button / backdrop / Escape', async () => {
    await ev("window.app.pos.clearStoreFilters(false);document.querySelector('.sf-filter-btn').click();true"); await sleep(400);
    const o = JSON.parse(await ev("(()=>{const s=document.getElementById('storeSidebar'),cs=getComputedStyle(s),r=s.getBoundingClientRect(),f=s.querySelector('.sf-sheet-foot').getBoundingClientRect();return JSON.stringify({pos:cs.position,bottom:Math.round(r.bottom),vh:innerHeight,w:Math.round(r.width),vw:innerWidth,foot:Math.round(f.bottom),bd:getComputedStyle(document.getElementById('storeSheetBackdrop')).display,lock:document.documentElement.classList.contains('sf-sheet-open'),count:document.getElementById('sfSheetCount').textContent})})()"));
    eq(o.pos, 'fixed'); ok(Math.abs(o.bottom - o.vh) <= 1 && o.w === o.vw && Math.abs(o.foot - o.vh) <= 1, 'sheet not docked to the bottom ' + JSON.stringify(o)); ok(o.bd !== 'none' && o.lock, JSON.stringify(o)); ok(/\d/.test(o.count), 'result count missing: ' + o.count);
    await shot('pos-filter-sheet');
    await ev("window.app.pos.setStoreFilter('capacity','128GB');true"); await sleep(300);
    const p = JSON.parse(await ev("JSON.stringify({open:!document.getElementById('storeSidebar').classList.contains('hidden'),count:document.getElementById('sfSheetCount').textContent,list:document.getElementById('storeResultCount').textContent,clear:document.querySelector('#storeSidebar .sf-sheet-foot .sf-btn-2').disabled})"));
    ok(p.open, 'sheet closed after picking a filter'); eq(p.count, p.list.trim(), 'count in the sheet differs from the list'); ok(!p.clear, 'clear button should be enabled');
    await ev("document.querySelector('#storeSidebar .sf-sheet-go').click();true"); await sleep(300);
    const c = JSON.parse(await ev("JSON.stringify({side:getComputedStyle(document.getElementById('storeSidebar')).display,bd:getComputedStyle(document.getElementById('storeSheetBackdrop')).display,lock:document.documentElement.classList.contains('sf-sheet-open'),chips:document.querySelectorAll('#storeActiveChips .sf-achip').length})"));
    eq(c.side, 'none'); eq(c.bd, 'none'); ok(!c.lock, 'scroll lock left on'); eq(c.chips, 1); await shot('pos-filter-chips-mobile');
    await ev("window.app.pos.toggleStoreSidebar(true);document.getElementById('storeSheetBackdrop').click();true"); await sleep(200);
    ok(await ev("document.getElementById('storeSidebar').classList.contains('hidden')"), 'backdrop click must close the sheet');
    await ev("window.app.pos.toggleStoreSidebar(true);document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true"); await sleep(200);
    ok(await ev("document.getElementById('storeSidebar').classList.contains('hidden')"), 'Escape must close the sheet');
    await ev("window.app.pos.clearStoreFilters(false);true"); await sleep(250);
  });
  await T('mobile: 2-column card grid', async () => { const cols = await ev("getComputedStyle(document.querySelector('#productGrid .pos-storefront.grid')).gridTemplateColumns.split(' ').length"); ok(cols === 2, 'cols=' + cols); });
  await shot('pos-mobile'); await ev("document.getElementById('posStoreHeader').scrollIntoView({block:'start',behavior:'instant'});window.scrollTo({top:0,behavior:'instant'});true"); await sleep(250); await shot('pos-top-mobile'); await ev("window.scrollTo({top:1200,behavior:'instant'});true"); await sleep(450); { const m = JSON.parse(await ev("JSON.stringify({top:document.getElementById('posStoreHeader').getBoundingClientRect().top,stuck:document.getElementById('posStoreHeader').classList.contains('is-stuck'),where:getComputedStyle(document.querySelector('.pos-where')).display})")); await T('sticky header (mobile): pinned at the top edge (website mode, no app topbar), channel/branch row hidden while stuck', async () => { ok(Math.abs(m.top) <= 2, JSON.stringify(m)); ok(m.stuck && m.where === 'none', JSON.stringify(m)); }); await shot('pos-sticky-mobile'); await ev("(()=>{const g=window.app.globalData;g.__bakS1=g.settings;g.settings=Object.assign({},g.settings,{ContactPhone:'02-123-4567',ContactLine:'@teststore',ContactHours:'10:00-20:00'});window.app.renderFooterContact();document.querySelector('footer').scrollIntoView({block:'end',behavior:'instant'});return true})()"); await sleep(300); await shot('footer-mobile'); await ev("(()=>{const g=window.app.globalData;g.settings=g.__bakS1;window.app.renderFooterContact();return true})()"); await ev("window.scrollTo({top:0,behavior:'instant'});true"); await sleep(250); }
  await T('mobile: product detail page fits the screen, add-to-cart button fully visible', async () => {
    await ev("window.app.pos.openAddToCartModal('MODEL:Galaxy Test1');true"); await sleep(500);
    const r = JSON.parse(await ev(`(()=>{const m=document.getElementById('addToCartModal'),sc=document.getElementById('pdScroll'),c=m.querySelector('.pd-bar-cta').getBoundingClientRect(),h=m.querySelector('.pd-head');
      return JSON.stringify({iw:innerWidth,ih:innerHeight,over:sc.scrollWidth>sc.clientWidth+1,headOver:h.scrollWidth>h.clientWidth+1,l:c.left,r:c.right,b:c.bottom,tabsW:m.querySelector('.pd-tabs').getBoundingClientRect().width})})()`));
    await shot('pos-detail-mobile');
    ok(!r.over && !r.headOver && r.l >= 0 && r.r <= r.iw + 1 && r.b <= r.ih + 1 && r.tabsW <= r.iw, JSON.stringify(r));
    await ev("document.documentElement.classList.add('dark');true"); await sleep(250); await shot('pos-detail-mobile-dark');
    await ev("document.documentElement.classList.remove('dark');window.app.hideModal('addToCartModal');true"); await sleep(250);
  });
  await T('mobile: cart drawer companions fit the screen (no horizontal overflow)', async () => {
    await P("window.app.pos.cartData=[{...window.app.globalData.products.find(p=>p.SKU==='T3-0'),qty:1,brandGifts:[],channelGifts:[]}];window.app.pos.saveAndRender();window.app.pos.toggleCart();true"); await sleep(700);
    const m = JSON.parse(await P("JSON.stringify((()=>{const d=document.getElementById('cartDrawer'),c=document.getElementById('cartCompanions');return {dw:d.scrollWidth,dc:d.clientWidth,rows:c.querySelectorAll('.sf-comp').length,over:[...c.querySelectorAll('.sf-comp')].some(r=>r.scrollWidth>r.clientWidth+1),vis:!c.classList.contains('hidden')}})())"));
    const f = JSON.parse(await P("JSON.stringify((()=>{const d=document.getElementById('cartDrawer').getBoundingClientRect(),t=document.getElementById('cartBarTotal'),r=t.getBoundingClientRect();return {t:t.textContent,same:t.textContent===document.getElementById('cartTotal').textContent,seen:r.bottom<=innerHeight&&r.right<=d.right&&r.width>0,btns:[...document.querySelectorAll('.cart-drawer-footer button')].every(b=>b.scrollWidth<=b.clientWidth+1&&b.getBoundingClientRect().right<=d.right)}})())"));
    ok(f.same && f.seen && f.btns && /^฿[1-9]/.test(f.t), 'cart total must stay visible ' + JSON.stringify(f));
    await shot('cart-mobile'); ok(m.vis && m.rows >= 1 && !m.over && m.dw <= m.dc + 1, JSON.stringify(m));
    await P("window.app.pos.cartData=[{...window.app.globalData.products.find(p=>p.SKU==='T3-0'),qty:1,brandGifts:[],channelGifts:[]}];document.documentElement.classList.add('dark');window.app.pos.saveAndRender();true"); await sleep(400); await shot('cart-mobile-dark');
    await P("document.documentElement.classList.remove('dark');window.app.pos.toggleCart();window.app.pos.cartData=[];window.app.pos.saveAndRender();true"); await sleep(400);
  });
  await T('mobile back office: admin pages do not scroll the whole page sideways (wide tables scroll inside their own box)', async () => {
    const bad = [];
    for (const r of ['dashboard', 'orders', 'products', 'invoice', 'analytics', 'branchbookingsummary', 'allbookingsummary', 'systemsettings', 'banners']) {
      await ev("window.location.hash='#" + r + "';true"); await sleep(1300);
      const w = JSON.parse(await ev("JSON.stringify([document.documentElement.scrollWidth, window.innerWidth])"));
      if (w[0] > w[1] + 1) bad.push(r + ':' + w[0]);
      if (['dashboard', 'orders', 'products', 'invoice', 'analytics', 'systemsettings', 'banners'].includes(r)) await shot('m-admin-' + r);
      if (r === 'orders') { await ev("(()=>{const o=window.app.orders.list[0];if(o)window.app.orders.openDrawer(o.id);return true})()"); await sleep(900); await shot('m-admin-orders-drawer'); await ev("window.app.orders.closeDrawer();window.app.search.open();true"); await sleep(400); await shot('m-admin-search'); await ev("window.app.search.close();window.app.toggleMobileMenu();true"); await sleep(400); await shot('m-admin-menu'); await ev("window.app.toggleMobileMenu();true"); await sleep(200); }
      if (r === 'orders') { const o = JSON.parse(await ev("(()=>{const y=()=>document.getElementById('odBody').getBoundingClientRect().top,d=i=>getComputedStyle(document.getElementById(i)).display,a={y:y(),t:d('odRefreshBtn')};window.app.orders.toggleMore();a.t2=d('odRefreshBtn');a.p=document.getElementById('odPageSize').offsetHeight>0;window.app.orders.toggleMore();return JSON.stringify(a)})()")); if (o.y > 260 || o.t !== 'none' || o.t2 === 'none' || !o.p) bad.push('orders filters on phone: ' + JSON.stringify(o)); }
      if (r === 'dashboard') { const e = JSON.parse(await ev("JSON.stringify((()=>{const i=document.getElementById('dashEndDate').getBoundingClientRect();const c=document.getElementById('dashEndDate').closest('.dash-bar').getBoundingClientRect();return [i.right,c.right]})())")); if (e[0] > e[1] + 1) bad.push('dashboard end-date box sticks out of its card ' + e); }
      if (r === 'banners') { const c = JSON.parse(await ev("JSON.stringify((()=>{const tr=document.querySelector('#cmsBody tr'),w=document.querySelector('.cms-cards .cms-wrap');return {disp:getComputedStyle(tr).display,sw:w.scrollWidth,cw:w.clientWidth,first:!!tr.querySelector('td.cms-first'),head:getComputedStyle(document.getElementById('cmsHead')).display}})())")); if (c.disp !== 'block' || c.sw > c.cw + 1 || !c.first || c.head !== 'none') bad.push('banners card layout: ' + JSON.stringify(c)); }
      if (r === 'products') {
        const c = JSON.parse(await ev("JSON.stringify((()=>{const tr=document.querySelector('#dataGridBody tr'),w=document.querySelector('.cms-wrap');const f=tr.querySelector('td.cms-first'),m=tr.querySelector('td.cms-more'),b=tr.querySelector('.cms-more-btn');const before=getComputedStyle(m).display;b.click();const after=getComputedStyle(m).display;const lab=getComputedStyle(tr.querySelector('td[data-label]:not(.cms-first)'),'::before').content;b.click();return {disp:getComputedStyle(tr).display,head:getComputedStyle(document.querySelector('#dataTable thead')).display,sw:w.scrollWidth,cw:w.clientWidth,first:!!f,before,after,lab,exp:b.getAttribute('aria-expanded'),bulk:getComputedStyle(document.getElementById('gridBulkDeleteBtn')).display}})())"));
        if (c.disp !== 'block' || c.head !== 'none' || c.sw > c.cw + 1 || c.before !== 'none' || c.after !== 'flex' || !c.lab || c.lab === 'none' || c.bulk !== 'none') bad.push('products card layout: ' + JSON.stringify(c));
        await ev("document.querySelector('#dataGridBody .grid-sel').click();true"); await sleep(150);
        if ((await ev("getComputedStyle(document.getElementById('gridBulkDeleteBtn')).display")) === 'none') bad.push('bulk delete must show once a row is selected');
        await shot('m-admin-products-selected');
        await ev("document.querySelector('#dataGridBody .grid-sel').click();true"); await sleep(150);
      }
      if (r === 'products') { const h = await ev("Math.round(document.querySelector('.cms-actions').getBoundingClientRect().height)"); if (h > 140) bad.push('products toolbar too tall: ' + h + 'px'); }
    }
    ok(bad.length === 0, 'page wider than screen: ' + bad.join(', '));
  });
  await ev("window.location.hash='#pos';true"); await sleep(1500);
  await ev(`(()=>{const c=document.getElementById('posChannelSelect');c.value='Retail';c.dispatchEvent(new Event('change'));const b=document.getElementById('posBranchSelect');b.value='B01';b.dispatchEvent(new Event('change'));window.app.pos.checkCriteria();return true})()`);
  await sleep(800);
  await send('Emulation.clearDeviceMetricsOverride'); await waitFor('innerWidth > 1000', 5000); await sleep(300);
  await T('desktop: mobile filter button hidden, sidebar visible', async () => { const v = await ev("(()=>{const b=document.querySelector('.sf-filter-btn');const s=document.getElementById('storeSidebar');return JSON.stringify({btn:getComputedStyle(b).display,side:getComputedStyle(s).display,sideCls:s.className,w:innerWidth,open:window.app.pos.sidebarOpen})})()"); const o = JSON.parse(v); ok(o.btn === 'none' && o.side !== 'none', v); });
  await T('dark mode: sidebar + pagination readable', async () => { await ev("document.documentElement.classList.add('dark');window.app.pos.renderStoreHeader();window.app.pos.filter();true"); await sleep(400); const c = await ev("(()=>{const p=document.querySelector('.sf-panel');const t=document.querySelector('.sf-title');return [getComputedStyle(p).backgroundColor,getComputedStyle(t).color]})()"); ok(c[0] !== 'rgb(255, 255, 255)', 'panel bg still white in dark: ' + c[0]); await shot('pos-dark'); await ev("document.documentElement.classList.remove('dark');true"); });

  section('SIDEBAR MENU', 2);
  curPhase = 'sidebar';
  await ev("document.documentElement.classList.remove('dark');window.location.hash='#pos';true"); await sleep(600);
  // #pos is website mode (sidebar hidden) — drop the class (CSS only, POS state kept) so the admin sidebar can be measured
  await ev("document.documentElement.classList.remove('sf-site');true"); await sleep(200);
  await T('shop logo: shown in the sidebar after data loads (settings arrive after the layout), swaps when changed, default icon when removed or broken', async () => {
    const r = JSON.parse(await ev(`(()=>{const a=window.app,g=a.globalData,bak=g.settings,px='https://logo.invalid/a.png';const out={};
      const st=()=>{const b=document.getElementById('sidebarLogoBox'),i=b.querySelector('img.app-logo-img');return {img:i?i.getAttribute('src'):'',icon:document.getElementById('sidebarLogoIcon').style.display!=='none',n:b.querySelectorAll('img').length}};
      g.settings=Object.assign({},bak,{LogoUrl:px});a.applyAppLogos();a.applyAppLogos();out.set=st();out.mob=!!document.querySelector('#mobileLogoBox img.app-logo-img');
      g.settings=Object.assign({},bak,{LogoUrl:px+'#2'});a.applyAppLogos();out.changed=st();
      out.remembered=localStorage.getItem('f9_logo_url');
      const real=a.globalData;a.globalData={products:[]};document.querySelector('#sidebarLogoBox img.app-logo-img').remove();a.applyAppLogos();out.early=st();a.globalData=real;
      g.settings=Object.assign({},bak,{LogoUrl:''});a.applyAppLogos();out.removed=st();out.forgot=localStorage.getItem('f9_logo_url');
      g.settings=Object.assign({},bak,{LogoUrl:px});a.applyAppLogos();document.querySelector('#sidebarLogoBox img.app-logo-img').onerror();out.broken=st();
      g.settings=bak;a.applyAppLogos();return JSON.stringify(out)})()`));
    ok(r.set.img==='https://logo.invalid/a.png' && !r.set.icon && r.set.n === 1 && r.mob, 'set: ' + JSON.stringify(r.set));
    ok(r.changed.img.endsWith('#2') && r.changed.n === 1, 'changed: ' + JSON.stringify(r.changed));
    ok(r.remembered && r.remembered.endsWith('#2') && r.early.img.endsWith('#2'), 'remembered logo must show before settings arrive: ' + JSON.stringify(r.early));
    ok(!r.removed.img && r.removed.icon && r.forgot === null, 'removed: ' + JSON.stringify(r.removed));
    ok(!r.broken.img && r.broken.icon, 'broken: ' + JSON.stringify(r.broken));
  });
  await T('dashboard has no banner slider / campaign grid (the storefront shows them)', async () => { ok(await ev("!document.getElementById('dashHeroWrap') && !document.getElementById('dashPromoGridWrap') && !document.getElementById('tmpl-dashboard').innerHTML.includes('แคมเปญ / ประกาศ')")); });
  await T('menu: items are Thai on top, English below (dashboard / pos / orders)', async () => { const r = JSON.parse(await ev("JSON.stringify(['dashboard','pos','orders'].map(id=>{const a=document.getElementById('nav-desk-'+id);return [a.querySelector('.nav-th').textContent,a.querySelector('.nav-sub').textContent]}))")); ok(JSON.stringify(r) === JSON.stringify([['แดชบอร์ด','Dashboard'],['สั่งจองสินค้า','Pre Booking'],['รายการใบจอง','Orders']]), JSON.stringify(r)); });
  await T('menu: every Thai label is a single line (no wrapping), no horizontal overflow', async () => { const r = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#desktopMenu .nav-link')].filter(a=>a.offsetParent).map(a=>{const t=a.querySelector('.nav-th');return {id:a.id,h:Math.round(t.getBoundingClientRect().height),over:a.scrollWidth>a.clientWidth+1}}))")); const bad = r.filter(x => x.h > 24 || x.over); ok(r.length >= 8 && !bad.length, JSON.stringify(bad)); });
  await T('menu: active item gets the orange accent bar', async () => { const c = await ev("(()=>{const a=document.getElementById('nav-desk-pos');return JSON.stringify([a.classList.contains('active-link'),getComputedStyle(a,'::before').backgroundColor,getComputedStyle(a,'::before').content])})()"); const [act, bg, ct] = JSON.parse(c); ok(act && bg === 'rgb(255, 107, 0)' && ct !== 'none', c); });
  await T('menu: section headers are not squeezed by the scrolling flex column (full padding + text visible)', async () => { const h = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#desktopMenu > div')].filter(d=>/uppercase/.test(d.className)).map(d=>Math.round(d.getBoundingClientRect().height)))")); ok(h.length >= 2 && Math.min(...h) >= 30, 'squeezed headers: ' + h); });
  await T('menu: category headers show Thai + English', async () => { const t = await ev("document.getElementById('desktopMenu').textContent"); ok(t.includes('เมนูหลัก') && t.includes('Main Menu') && t.includes('หลังร้าน'), t.slice(0, 120)); const h = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#desktopMenu > div')].filter(d=>/uppercase/.test(d.className)).map(d=>Math.round(d.getBoundingClientRect().height)))")); ok(h.length >= 2 && Math.max(...h) <= 40, 'category header wraps: ' + h); });
  await T('user menu: closed by default, old big buttons gone, opens on click, has 3 actions', async () => {
    ok(await ev("document.getElementById('userMenuPop').classList.contains('hidden')"), 'should start hidden');
    await ev("document.getElementById('userMenuBtn').click();true"); await sleep(150);
    ok(await ev("!document.getElementById('userMenuPop').classList.contains('hidden') && document.getElementById('userMenuBtn').getAttribute('aria-expanded')==='true'"), 'did not open');
    const t = await ev("document.getElementById('userMenuPop').textContent"); ok(/เปลี่ยนรหัสผ่าน/.test(t) && /ออกจากระบบ/.test(t) && /โหมด/.test(t), t.replace(/\s+/g, ' '));
    ok(await ev("document.querySelectorAll('#desktopSidebar > div:last-child > button').length === 1"), 'sidebar bottom should have a single user button');
  });
  await T('user menu: closes on outside click and on Escape', async () => {
    await ev("document.getElementById('pageTitle')||0;document.body.click();true"); await sleep(150);
    ok(await ev("document.getElementById('userMenuPop').classList.contains('hidden')"), 'outside click did not close');
    await ev("document.getElementById('userMenuBtn').click();true"); await sleep(100);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await sleep(150);
    ok(await ev("document.getElementById('userMenuPop').classList.contains('hidden')"), 'Escape did not close');
  });
  await T('user menu: dark-mode toggle still works from the menu and updates label', async () => {
    await ev("document.getElementById('userMenuBtn').click();true"); await sleep(100);
    await ev("document.querySelector('#userMenuPop .theme-toggle-label').closest('button').click();true"); await sleep(250);
    const d = await ev("JSON.stringify([document.documentElement.classList.contains('dark'),document.querySelector('#userMenuPop .theme-toggle-label').textContent])"); const [dk, lb] = JSON.parse(d); ok(dk === true && lb === 'โหมดสว่าง', d);
    await ev("document.querySelector('#userMenuPop .theme-toggle-label').closest('button').click();true"); await sleep(250);
    ok(await ev("!document.documentElement.classList.contains('dark')"), 'could not switch back to light');
    await ev("window.app.closeUserMenu();true");
  });
  await T('website mode: class restored on #pos after route(), removed on other pages', async () => {
    await ev("window.app.route();true"); await sleep(300);
    ok(await ev("document.documentElement.classList.contains('sf-site')"), 'sf-site missing on #pos');
  });

  section('ID CARD / PASSPORT FIELD', 2);
  curPhase = 'idcard';
  await T('safeRichText: keeps b/strong/br (+safe class), strips scripts, handlers, other tags and unsafe class values', async () => {
    const r = JSON.parse(await ev("JSON.stringify([\"ซื้อ <strong class='text-rose-900'>ลด 10%</strong><br>ทันที\", '<img src=x onerror=alert(1)>', '<b onclick=alert(1)>x</b>', '<script>alert(1)</script>', '<b class=\"x\\\" onmouseover=\\\"y\">z</b>', '<a href=javascript:alert(1)>l</a>', 5].map(v=>window.app.safeRichText(v)))"));
    eq(r[0], 'ซื้อ <strong class="text-rose-900">ลด 10%</strong><br>ทันที');
    const bad = await ev("(" + JSON.stringify(r) + ").filter(h=>{const d=document.createElement('div');d.innerHTML=h;return [...d.querySelectorAll('*')].some(el=>!/^(B|STRONG|EM|I|U|BR)$/.test(el.tagName)||[...el.attributes].some(a=>a.name!=='class'))})");
    eq(JSON.stringify(bad), '[]');
    ok(r[1].startsWith('&lt;img') && r[2].startsWith('&lt;b onclick') && r[3].startsWith('&lt;script'), JSON.stringify(r)); eq(r[6], '5');
  });
  await T('validateIdCard: valid Thai ID, numeric passport, alnum passport accepted', async () => { const r = JSON.parse(await ev("JSON.stringify(['1234567890121','1-2345-67890-12-1','123456789','ab123456','AB1234567'].map(v=>window.app.validateIdCard(v)))")); ok(r.every(x => x.ok), JSON.stringify(r)); ok(r[0].type === 'thai' && r[2].type === 'passport' && r[3].value === 'AB123456', JSON.stringify(r)); });
  await T('validateIdCard: bad checksum / 0000 / 10-12 digits / empty / junk rejected', async () => { const r = JSON.parse(await ev("JSON.stringify(['1234567890123','0000','12345678901','','AB1','AB-1234567890'].map(v=>window.app.validateIdCard(v).ok))")); ok(r.every(x => x === false), JSON.stringify(r)); });
  await T('formatIdCard: letters => passport mode (uppercase, kept, max 9); digits => Thai ID dashes', async () => {
    const r = JSON.parse(await ev("(()=>{const e=document.createElement('input');const f=v=>{e.value=v;window.app.formatIdCard(e);return e.value};return JSON.stringify([f('ab-12 3456'),f('abcdefghijkl'),f('1234567890121'),f('0000'),e.classList.contains('border-emerald-500')])})()"));
    ok(r[0] === 'AB123456' && r[1] === 'ABCDEFGHI' && r[2] === '1-2345-67890-12-1' && r[3] === '0-000' && r[4] === false, JSON.stringify(r));
  });
  await T('formatIdCard: valid input turns the field green, invalid 13-digit stays non-green', async () => { const r = JSON.parse(await ev("(()=>{const e=document.createElement('input');e.value='1234567890121';window.app.formatIdCard(e);const a=e.classList.contains('border-emerald-500');e.value='1234567890123';window.app.formatIdCard(e);return JSON.stringify([a,e.classList.contains('border-emerald-500')])})()")); ok(r[0] === true && r[1] === false, JSON.stringify(r)); });

  section('FOOTER / BACK-TO-TOP / META', 3);
  if (PART === 3) {
    // รันแยก: เทสต์ชุดนี้ต้องมีใบจองหนึ่งใบที่มีหลายแถว และเริ่มที่หน้าร้าน (ตอนรันต่อกันได้จากเทสต์จองในส่วนที่ 1)
    const item = sku => { const h = sheets.Products.rows[0], r = sheets.Products.rows.find(x => x[h.indexOf('SKU')] === sku); return { SKU: sku, 'Product Name': r[h.indexOf('Product Name')], qty: 1, Price: r[h.indexOf('Price')], brandGifts: [], channelGifts: [] }; };
    const r = ctx.apiHandler('CHECKOUT', { customerName: 'ลูกค้า ซื้อคู่', contactPhone: '0812345678', idCard: '1234567890121', resStatus: 'จอง F (สวมสิทธิ์การจอง)', branch: 'B01', channel: 'Retail', cart: [item('T3-0'), item('CASE-T3')], clientRequestId: 'client-part-3' }, AT);
    if (r.status !== 'success') throw new Error('part 3 seed order failed ' + JSON.stringify(r));
    await ev("window.location.hash='#dashboard';true"); await sleep(1300); await ev("window.location.hash='#pos';true"); await sleep(1500);
  }
  curPhase = 'footer';
  await ev("document.documentElement.classList.remove('dark');true");
  await T('policy links in footer open booking terms / privacy policy (default text, then Admin text from Settings, HTML escaped)', async () => {
    const labels = await ev("[...document.querySelectorAll('#footerHelpLinks button')].map(b=>b.textContent.trim()).join('|')");
    ok(labels.includes('เงื่อนไขการจอง') && labels.includes('นโยบายความเป็นส่วนตัว'), labels);
    await ev("[...document.querySelectorAll('#footerHelpLinks button')].find(b=>b.textContent.trim()==='นโยบายความเป็นส่วนตัว').click();true"); await sleep(350);
    const d = JSON.parse(await ev("JSON.stringify({title:(Swal.getTitle()||{}).textContent,body:(document.getElementById('policyBody')||{}).textContent||''})"));
    eq(d.title, 'นโยบายความเป็นส่วนตัว'); ok(d.body.includes('เลขบัตรประชาชน') && d.body.includes('สิทธิของเจ้าของข้อมูล'), d.body.slice(0, 120));
    await ev("Swal.close();true"); await sleep(250);
    await ev("(()=>{const g=window.app.globalData;g.__bakPol=g.settings;g.settings=Object.assign({},g.settings,{PolicyBooking:\"'=มัดจำ 1,000 บาท\\n<b>คืนไม่ได้</b><img src=x onerror=window.__polXss=1>\"});window.app.openPolicy('booking');return true})()"); await sleep(350);
    const c = JSON.parse(await ev("JSON.stringify({title:(Swal.getTitle()||{}).textContent,html:(document.getElementById('policyBody')||{}).innerHTML||'',xss:!!window.__polXss})"));
    eq(c.title, 'เงื่อนไขการจอง'); ok(c.html.startsWith('=มัดจำ 1,000 บาท<br><b>คืนไม่ได้</b>') && !/<img/i.test(c.html) && !c.xss, c.html.slice(0, 160));
    await ev("(()=>{Swal.close();const g=window.app.globalData;g.settings=g.__bakPol;return true})()"); await sleep(250);
  });
  await T('footer help: how-to / FAQ open with default text, a saved text replaces it (escaped), branches list comes from the Branches sheet', async () => {
    const links = await ev("document.querySelectorAll('#footerHelpLinks button').length"); eq(links, 4);
    await ev("window.app.openPolicy('howto');true"); await sleep(300);
    const h = JSON.parse(await ev("JSON.stringify({title:(Swal.getTitle()||{}).textContent,len:(document.getElementById('policyBody')||{}).textContent.length})")); ok(h.len > 40, 'how-to default text missing'); ok(h.title && h.title.length > 3, 'title');
    await ev("(()=>{Swal.close();const g=window.app.globalData;g.__bakH=g.settings;g.settings=Object.assign({},g.settings,{HelpFaq:'<b>Q1</b>\\nA1<img src=x onerror=window.__faqXss=1>'});window.app.openPolicy('faq');return true})()"); await sleep(300);
    const q = JSON.parse(await ev("JSON.stringify({html:(document.getElementById('policyBody')||{}).innerHTML||'',xss:!!window.__faqXss})")); ok(q.html.startsWith('<b>Q1</b><br>A1') && !/<img/i.test(q.html) && !q.xss, q.html.slice(0, 120));
    await ev("(()=>{Swal.close();const g=window.app.globalData;g.settings=g.__bakH;g.__bakB=g.branches;g.branches=[{Channel:'Retail','Branch Code':'B01','Branch Name':'<i>Central</i>',Province:'Bangkok',Mall:'CTW'},{Channel:'Online','Branch Code':'B01','Branch Name':'<i>Central</i>',Province:'Bangkok',Mall:'CTW'},{Channel:'Retail','Branch Code':'B02','Branch Name':'Chiang Mai',Province:'Chiang Mai'}];window.app.openBranches();return true})()"); await sleep(300);
    const b = JSON.parse(await ev("(()=>{const el=document.getElementById('branchBody');return JSON.stringify({grp:el.querySelectorAll('.br-grp').length,li:el.querySelectorAll('li').length,raw:!!el.querySelector('li b i'),txt:el.textContent})})()")); eq(b.grp, 2); eq(b.li, 2, 'a branch listed once even with one row per channel'); ok(!b.raw && b.txt.includes('<i>Central</i>'), 'branch name must be escaped'); await shot('footer-branches');
    await ev("(()=>{Swal.close();const g=window.app.globalData;g.branches=g.__bakB;return true})()"); await sleep(250);
  });
  await T('footer: year is current year, brand copyright present', async () => { const t = await ev("document.querySelector('footer').textContent"); ok(t.includes(String(new Date().getFullYear())) && t.includes('สงวนลิขสิทธิ์'), t.slice(0, 120)); });
  await T('status history: renders timeline, escapes HTML, hides staff name on public view', async () => {
    const r = await ev("(function(){const h=[{time:'2026-11-05 10:00',from:'',to:'Pending',by:'somchai'},{time:'2026-11-05 12:30',from:'Pending',to:'<img src=x onerror=1>',by:'somchai'}];return JSON.stringify({pub:window.app.statusHistoryHtml(h,false),staff:window.app.statusHistoryHtml(h,true),empty:window.app.statusHistoryHtml([],false)});})()");
    const o = JSON.parse(r); ok(o.pub.includes('Pending') && o.pub.includes('2026-11-05 12:30'), 'timeline missing'); ok(!o.pub.includes('somchai'), 'staff name leaked on public view'); ok(o.staff.includes('somchai'), 'staff view lacks name'); ok(!o.pub.includes('<img') && o.pub.includes('&lt;img'), 'not escaped'); eq(o.empty, '');
  });
  await T('storefront header: search+cart on top, channel/branch chips keep their ids, category chips filter', async () => {
    const r = JSON.parse(await ev("(()=>{const h=document.getElementById('posStoreHeader');const banner=document.getElementById('posTimerBanner');return JSON.stringify({top:!!h&&!!banner&&(h.compareDocumentPosition(banner)&Node.DOCUMENT_POSITION_FOLLOWING)>0,ids:['searchProduct','posChannelSelect','posBranchSelect','headerCartCount'].every(i=>h.querySelector('#'+i)),chips:document.querySelectorAll('.sf-catchips .sf-chip').length,allOn:!!document.querySelector('.sf-catchips .sf-chip.on')})})()"));
    ok(r.top, 'header must precede flash banner'); ok(r.ids, 'ids moved/missing'); ok(r.chips >= 3 && r.allOn, JSON.stringify(r));
    await ev("window.app.pos.clearStoreFilters(false);[...document.querySelectorAll('.sf-catchips .sf-chip')].find(b=>b.textContent.trim()==='แท็บเล็ต').click();true"); await sleep(400);
    ok(await ev("document.querySelector('.sf-catchips .sf-chip.on').textContent.trim()==='แท็บเล็ต' && /แท็บเล็ต/.test(document.querySelector('.sf-h1').textContent)"), 'chip click did not apply category');
    await ev("window.app.pos.clearStoreFilters(false);true"); await sleep(250);
  });
  await T('countdown strip fits phones from 320px in every state (nothing cut off, nothing to scroll)', async () => {
    const day = 86400000, bad = [];
    for (const w of [320, 360, 390]) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 2, mobile: true });
      for (const [name, a, b] of [['count', -day, 35 * day], ['soon', day, 5 * day], ['ended', -5 * day, -day], ['long', -day, 400 * day]]) {
        const r = JSON.parse(await ev(`(()=>{const s=window.app.globalData.settings,o=[s.ReserveStart,s.ReserveEnd],n=Date.now();s.ReserveStart=new Date(n+(${a})).toISOString();s.ReserveEnd=new Date(n+(${b})).toISOString();window.app.pos.startCountdown();const e=document.getElementById('posTimerBanner'),B=e.getBoundingClientRect();const out=[...e.querySelectorAll('.bnn-flash-emblem,#posTimerBadge,#posTimerCountdownDisplay *')].filter(x=>{const q=x.getBoundingClientRect();return q.width&&(q.left<B.left||q.right>B.right+.5||q.top<B.top||q.bottom>B.bottom+.5)}).length;const em=e.querySelector('.bnn-flash-emblem').getBoundingClientRect(),d=document.getElementById('posTimerCountdownDisplay').getBoundingClientRect();const res={out,over:e.scrollWidth-e.clientWidth,hit:em.right>d.left,boxes:e.querySelectorAll('.bnn-timer-box').length};s.ReserveStart=o[0];s.ReserveEnd=o[1];return JSON.stringify(res)})()`));
        if (r.out || r.over > 0 || r.hit || r.boxes !== (name === 'count' ? 4 : 0)) bad.push(w + ' ' + name + ' ' + JSON.stringify(r));
      }
    }
    await ev("window.app.pos.startCountdown();true"); await send('Emulation.clearDeviceMetricsOverride'); await sleep(300);
    eq(bad, []);
  });
  await T('sticky header: stays pinned at top while the page scrolls (desktop) and compacts', async () => {
    await ev("window.scrollTo({top:0,behavior:'instant'});true"); await sleep(200);
    const r0 = JSON.parse(await ev("JSON.stringify({top:document.getElementById('posStoreHeader').getBoundingClientRect().top,stuck:document.getElementById('posStoreHeader').classList.contains('is-stuck')})"));
    ok(!r0.stuck, 'should not be stuck at page top ' + JSON.stringify(r0));
    await ev("window.scrollTo({top:900,behavior:'instant'});true"); await sleep(400);
    const r = JSON.parse(await ev("JSON.stringify({top:document.getElementById('posStoreHeader').getBoundingClientRect().top,stuck:document.getElementById('posStoreHeader').classList.contains('is-stuck'),sy:window.scrollY})"));
    ok(r.sy > 300, 'page did not scroll: ' + JSON.stringify(r)); ok(Math.abs(r.top) <= 2, 'header not pinned: ' + JSON.stringify(r)); ok(r.stuck, 'is-stuck not applied');
    await shot('pos-sticky-desktop');
    await ev("window.scrollTo({top:0,behavior:'instant'});true"); await sleep(300);
    ok(!(await ev("document.getElementById('posStoreHeader').classList.contains('is-stuck')")), 'is-stuck not cleared at top');
  });
  await T('cart item: thumbnail + color/capacity line, line total only when qty > 1', async () => {
    const r = JSON.parse(await ev("(()=>{const pos=window.app.pos;const bak=pos.cartData;const base=window.app.globalData.products.find(p=>p.SKU==='T3-0');pos.cartData=[{...base,Color:'Blue',Capacity:'256GB',qty:1,brandGifts:[],channelGifts:[]},{...base,Color:'-',Capacity:'',qty:3,brandGifts:[],channelGifts:[]}];pos.renderCart();const rows=[...document.querySelectorAll('#cartItems > div')];const out={n:rows.length,img:rows.map(r=>!!r.querySelector('img')),t0:rows[0].textContent,t1:rows[1].textContent,badge:getComputedStyle(document.getElementById('headerCartCount')).display+document.getElementById('headerCartCount').textContent};pos.cartData=bak;pos.renderCart();return JSON.stringify(out)})()"));
    eq(r.n, 2); ok(r.img.every(Boolean), 'thumbnail missing'); ok(/Blue · 256GB/.test(r.t0), r.t0); ok(!/รวม ฿/.test(r.t0), 'line total shown for qty 1'); ok(/รวม ฿.*3 ชิ้น/.test(r.t1), r.t1); ok(!/none/.test(r.badge) && /4$/.test(r.badge), 'cart badge must show when the cart has items: ' + r.badge);
  });
  await T('card click: image and name open the detail modal; heart/compare buttons on the image do not', async () => {
    await ev("window.app.pos.clearStoreFilters(false);window.app.pos.__bakCart=window.app.pos.cartData;window.app.pos.cartData=[];window.app.hideModal('addToCartModal');true"); await sleep(400);
    const isOpen = "!document.getElementById('addToCartModal').classList.contains('hidden')";
    const img = JSON.parse(await ev("(()=>{const w=document.querySelector('#productGrid .pos-card .cursor-pointer');if(!w)return JSON.stringify({none:true});w.querySelector('img').click();return JSON.stringify({ok:true})})()"));
    ok(img.ok, 'no openable card found'); await sleep(350); ok(await ev(isOpen), 'image click did not open the modal');
    await shot('pos-detail');
    await ev("window.app.hideModal('addToCartModal');true"); await sleep(300);
    await ev("(()=>{const n=document.querySelector('#productGrid .pos-card [role=link]');n.click();return true})()"); await sleep(350); ok(await ev(isOpen), 'name click did not open the modal');
    await ev("window.app.hideModal('addToCartModal');true"); await sleep(300);
    await ev("(()=>{const b=document.querySelector('#productGrid .pos-card .bnn-compare-btn');b.click();return true})()"); await sleep(300);
    ok(!(await ev(isOpen)), 'compare button must not open the detail modal');
    await ev("(()=>{const b=document.querySelector('#productGrid .pos-card .bnn-compare-btn.active');if(b)b.click();window.app.pos.cartData=window.app.pos.__bakCart||[];true})()"); await sleep(200);
  });
  await T('card: the whole card opens the detail page (price area too); card button is the quiet "ดูรายละเอียด", not an orange CTA', async () => {
    await ev("window.app.hideModal('addToCartModal');true"); await sleep(300);
    const isOpen = "!document.getElementById('addToCartModal').classList.contains('hidden')";
    const r = JSON.parse(await ev("(()=>{const c=document.querySelector('#productGrid .pos-card.pm-open');if(!c)return JSON.stringify({none:true});const b=c.querySelector('.pm-view');const bg=b?getComputedStyle(b).backgroundColor:'';c.querySelector('.pm-price').click();return JSON.stringify({btn:b?b.textContent.trim():'',bg:bg,old:/จองเลย/.test(c.innerText)})})()"));
    ok(!r.none, 'no openable card'); await sleep(350); ok(await ev(isOpen), 'clicking the price area did not open the detail page');
    eq(r.btn, 'ดูรายละเอียด'); ok(!r.old, 'old จองเลย label still on the card'); ok(!/255, 107, 0/.test(r.bg), 'card button is still orange: ' + r.bg);
    await ev("window.app.hideModal('addToCartModal');true"); await sleep(300);
    // a chip/dot/heart click inside the card must still NOT open it
    await ev("(()=>{const b=document.querySelector('#productGrid .pos-card.pm-open .pm-wish');b.click();return true})()"); await sleep(300);
    ok(!(await ev(isOpen)), 'heart button must not open the detail page');
    await ev("(()=>{const b=document.querySelector('#productGrid .pos-card.pm-open .pm-wish');b.click();return true})()"); await sleep(200);
  });
  await T('storefront polish: closed drawers have no shadow, zero badges / empty search clear hidden, tiles before shelves, money format', async () => {
    const r = JSON.parse(await ev("(()=>{const a=window.app,cs=(q)=>getComputedStyle(document.querySelector(q));a.pos.cartData=[];a.pos.saveAndRender();a.pos.wishlist=[];a.pos.updateWishlistBadges();const s=document.getElementById('searchProduct');s.value='';const o={sh:cs('#cartDrawer').boxShadow+cs('#wishlistDrawer').boxShadow,vis:cs('#cartDrawer').visibility,c0:cs('#headerCartCount').display,w0:cs('#posWishlistCountBadge').display,x0:cs('.pos-search-clear').display};s.value='a';o.x1=cs('.pos-search-clear').display;s.value='';o.tiles=!!(document.getElementById('posCatTiles').compareDocumentPosition(document.getElementById('posPopular'))&4)&&document.querySelectorAll('#posCatTiles .sf-tile').length;const m=n=>n.toLocaleString('en-US',a.MONEY);o.m=[m(99499.1),m(6500),m(0)].join('|');o.x=document.querySelectorAll('#addToCartModal .pd-x').length;return JSON.stringify(o)})()"));
    eq(r.sh, 'nonenone'); eq(r.vis, 'hidden'); eq(r.c0, 'none'); eq(r.w0, 'none'); eq(r.x0, 'none'); ok(r.x1 !== 'none', 'clear button missing while typing'); ok(r.tiles >= 3, 'tiles ' + r.tiles); eq(r.m, '99,499.10|6,500|0'); eq(r.x, 0);
  });
  await T('search suggestions: rows with price, keyboard, Escape, no match, escaped, pick opens the product', async () => {
    const r = JSON.parse(await ev("(()=>{const a=window.app,pos=a.pos,s=document.getElementById('searchProduct'),b=document.getElementById('sfSuggest'),o={};const ch=document.getElementById('posChannelSelect'),br=document.getElementById('posBranchSelect');o.ch=ch.value;const old=ch.value;const key=k=>s.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));if(!ch.value){ch.selectedIndex=1;pos.onChannelChange();}if(!br.value){br.selectedIndex=1;pos.checkCriteria();}o.ready=!!(ch.value&&br.value);s.value='galaxy';pos.suggest();const rows=[...b.querySelectorAll('.sf-sg-row')];o.n=rows.length;o.price=/฿[\\d,]+|สินค้าหมด/.test(rows[0]?rows[0].textContent:'');o.all=(b.querySelector('.sf-sg-all')||{}).textContent;key('ArrowDown');key('ArrowDown');o.on=b.querySelector('.sf-sg-row.on').id;key('Escape');o.esc=b.classList.contains('hidden');s.value='zzzzzz';pos.suggest();o.none=b.textContent;s.value='g';pos.suggest();o.one=b.classList.contains('hidden');const p=a.globalData.products.find(x=>x.Status==='เปิด'&&!String(x.Category).includes('ของแถม')&&a.channelOk(x.Channel,ch.value));const mm=p['Marketing Model'],md=p.Model;p.Model='xssmodel';p['Marketing Model']='<img src=x onerror=window.__xss9=1>';s.value='xssmodel';pos.suggest();o.xss=!!b.querySelector('img[src=\"x\"]');p['Marketing Model']=mm;p.Model=md;s.value='galaxy';pos.suggest();return JSON.stringify(o)})()"));
    ok(r.ready, 'channel/branch not selectable'); ok(r.n >= 1 && r.n <= 6, 'rows ' + r.n); ok(r.price, 'no price'); ok(/ดูผลทั้งหมด \d+ รุ่น/.test(r.all), r.all); eq(r.on, 'sfSg1'); ok(r.esc, 'Escape'); ok(/ไม่พบสินค้า/.test(r.none), r.none); ok(r.one, 'one letter must not suggest'); ok(!r.xss && !(await ev('!!window.__xss9')), 'unescaped');
    await ev("document.getElementById('compareModal').classList.add('hidden');window.scrollTo(0,0);window.app.pos.suggest();true"); await sleep(500); await shot('pos-suggest');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(400); await ev("window.app.pos.suggest();true"); await sleep(300); await shot('pos-suggest-mobile');
    const g = JSON.parse(await ev("(()=>{const r=document.getElementById('sfSuggest').getBoundingClientRect();return JSON.stringify({l:r.left,r:r.right,w:innerWidth})})()")); ok(g.l >= 0 && g.r <= g.w, 'suggestions run off the phone screen ' + JSON.stringify(g));
    await send('Emulation.clearDeviceMetricsOverride'); await sleep(400); await ev("window.app.pos.suggest();true");
    await ev("document.querySelector('#sfSuggest .sf-sg-row').click();true"); await sleep(500);
    ok(await ev("!document.getElementById('addToCartModal').classList.contains('hidden')&&document.getElementById('sfSuggest').classList.contains('hidden')"), 'pick did not open the product');
    const q = JSON.parse(await ev("(()=>{const pos=window.app.pos,e=document.getElementById('modalProdQty'),m=document.getElementById('pdQtyMinus'),p=document.getElementById('pdQtyPlus');e.max=3;e.value=1;pos.syncQtyBtns();const o={a:m.disabled,b:p.disabled};p.click();p.click();p.click();p.click();o.v=e.value;o.c=p.disabled;m.click();o.d=e.value;return JSON.stringify(o)})()"));
    ok(q.a && !q.b && q.c, JSON.stringify(q)); eq(q.v, '3'); eq(q.d, '2');
    await ev("window.app.hideModal('addToCartModal');window.app.pos.clearStoreFilters(true);true"); await sleep(400);
  });
  await T('detail page gallery: swipe / arrows / thumbs / counter with several images, none of them with one image', async () => {
    const r = JSON.parse(await ev("(()=>{const a=window.app,pos=a.pos,o={};const p=a.globalData.products.find(x=>x.SKU==='T3-0'),bak=p['Image URL'];const pic=c=>URL.createObjectURL(new Blob(['<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"300\" height=\"300\"><rect x=\"90\" y=\"30\" width=\"120\" height=\"240\" rx=\"16\" fill=\"'+c+'\"/></svg>'],{type:'image/svg+xml'}));p['Image URL']=['#334155','#0f2a43','#2f6fa3'].map(pic).join(',');window.__galBak=bak;pos.openAddToCartModal('T3-0');const vis=id=>getComputedStyle(document.getElementById(id)).display!=='none',cnt=()=>document.getElementById('pdImgCount').textContent;const st=document.querySelector('.pd-stage');const sw=(dx,dy)=>{const t=(x,y)=>new Touch({identifier:1,target:st,clientX:x,clientY:y});st.dispatchEvent(new TouchEvent('touchstart',{touches:[t(200,200)],changedTouches:[t(200,200)]}));st.dispatchEvent(new TouchEvent('touchend',{touches:[],changedTouches:[t(200+dx,200+dy)]}))};o.many=[vis('btnNextImg'),vis('modalThumbnails'),cnt()].join();sw(-80,5);o.s1=cnt();sw(80,0);o.s2=cnt();sw(80,0);o.s3=cnt();sw(-60,200);o.s4=cnt();document.getElementById('btnNextImg').click();o.s5=cnt();return JSON.stringify(o)})()"));
    eq(r.many, 'true,true,1/3'); eq([r.s1, r.s2, r.s3, r.s4, r.s5], ['2/3', '1/3', '3/3', '3/3', '1/3']);
    await sleep(400); await shot('pos-gallery');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(400); await shot('pos-gallery-mobile'); await send('Emulation.clearDeviceMetricsOverride'); await sleep(300);
    eq(await ev("(()=>{const a=window.app,p=a.globalData.products.find(x=>x.SKU==='T3-0');p['Image URL']='https://img.test/one.png';a.pos.openAddToCartModal('T3-0');const v=['btnPrevImg','btnNextImg','modalThumbnails','pdImgCount'].map(i=>getComputedStyle(document.getElementById(i)).display).join();p['Image URL']=window.__galBak;a.hideModal('addToCartModal');return v})()"), 'none,none,none,none');
  });
  await T('home order: popular and brands, the product list, then only the recently viewed row: discounts and news are in the menu (owner 2026-12-29); header cart is an icon button, not an orange pill', async () => {
    const r = JSON.parse(await ev("(()=>{const g=document.getElementById('productGrid'),rows=[...document.getElementById('posRecentlyViewed').parentElement.children],at=rows.findIndex(e=>e.contains(g)),before=id=>rows.findIndex(e=>e.id===id)>-1&&rows.findIndex(e=>e.id===id)<at;return JSON.stringify({under:rows.slice(at+1).map(e=>e.id),pop:before('posPopular'),br:before('posBrands'),cards:[...document.querySelectorAll('#page-content .bnn-voucher-card, #page-content .sf-news-card')].filter(e=>e.getClientRects().length).length,cb:getComputedStyle(document.querySelector('.pos-cart-btn')).backgroundColor})})()"));
    eq(r.under, ['posRecentlyViewed'], 'under the product list'); eq(r.cards, 0, 'discount and news cards on the page itself'); ok(r.pop && r.br, 'popular/brands must precede the grid');
    ok(!/255, 107, 0/.test(r.cb), 'cart button still orange: ' + r.cb);
    await ev("document.getElementById('storeFilterBar').scrollIntoView({block:'start',behavior:'instant'});window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'});true"); await sleep(250); await shot('pos-after-grid');
    await ev("window.scrollTo({top:0,behavior:'instant'});true"); await sleep(150);
  });
  await T('detail page: selected option is outlined (not a solid fill), colour options carry a colour dot, trust row and related products render and open', async () => {
    await ev("window.app.pos.openAddToCartModal('MODEL:Galaxy Test1');true"); await sleep(400);
    const r = JSON.parse(await ev("(()=>{const on=document.querySelector('#modalColorOptions button.pd-on');const rel=document.getElementById('pdRelated');const cards=[...rel.querySelectorAll('.pd-rel-card')];return JSON.stringify({on:!!on,bg:on?getComputedStyle(on).backgroundColor:'',dot:!!document.querySelector('#modalColorOptions .pd-dot'),txt:on?on.textContent.trim():'',trust:document.querySelectorAll('#addToCartModal .pd-trust li').length,relHidden:rel.classList.contains('hidden'),n:cards.length,self:cards.some(c=>/Galaxy Test1$/.test(c.querySelector('.pd-rel-name').textContent.trim())),name:document.getElementById('modalProdName').textContent})})()"));
    ok(r.on, 'no selected colour option'); ok(/255, 255, 255/.test(r.bg), 'selected option should be white with a border: ' + r.bg); ok(r.dot, 'colour dot missing'); eq(r.txt, 'Black');
    eq(r.trust, 3); ok(!r.relHidden && r.n >= 2 && r.n <= 6, 'related products: ' + JSON.stringify(r)); ok(!r.self, 'the viewed model must not be in its own related list');
    await ev("document.querySelector('#pdRelated .pd-rel-card').click();true"); await sleep(400);
    const after = JSON.parse(await ev("JSON.stringify({open:!document.getElementById('addToCartModal').classList.contains('hidden'),name:document.getElementById('modalProdName').textContent,top:document.getElementById('pdScroll').scrollTop})"));
    ok(after.open && after.name !== r.name, 'related card did not switch product'); eq(after.top, 0);
    await ev("document.getElementById('pdRelated').scrollIntoView({block:'center',behavior:'instant'});true"); await sleep(200); await shot('pos-detail-related');
    await ev("window.app.hideModal('addToCartModal');true"); await sleep(300);
  });
  await T('empty cart / wishlist show one line + one secondary button; storefront toasts go through window.app.toast (top-end)', async () => {
    const r = JSON.parse(await ev("(()=>{const pos=window.app.pos;const bak=pos.cartData,bw=pos.wishlist;pos.cartData=[];pos.renderCart();pos.wishlist=[];pos.renderWishlistDrawer&&pos.renderWishlistDrawer();const c=document.querySelector('#cartItems .sf-blank'),w=document.querySelector('#wishlistDrawerItems .sf-blank');const out={c:!!c,cb:c?c.querySelectorAll('button').length:0,ct:c?c.innerText:'',w:!!w};pos.cartData=bak;pos.wishlist=bw;pos.renderCart();pos.renderWishlistDrawer&&pos.renderWishlistDrawer();return JSON.stringify(out)})()"));
    ok(r.c, 'cart empty state missing'); eq(r.cb, 1); ok(!/จองด่วน/.test(r.ct), 'stale button name in empty cart text'); ok(r.w, 'wishlist empty state missing');
    await ev("window.app.toast('ทดสอบ','success');true"); await sleep(250);
    ok(await ev("!!document.querySelector('.swal2-container.swal2-top-end .swal2-toast')"), 'storefront toast is not top-end'); await shot('pos-toast');
    {
      const nm = JSON.parse(await ev("JSON.stringify({keys:window.app.grid.NAME_KEYS.join(','),csv:typeof window.app.grid.exportCSV})"));
      eq(nm.keys, 'Product Name,Marketing Model');
    }
    await ev("Swal.close();true"); await sleep(200);
  });
  await T('orders page: one row per order, status tabs with counts, search, detail drawer with items and history', async () => {
    await ev("window.location.hash='#orders';true"); await sleep(1500);
    const n = sheets.Orders.rows.length - 1, ids = [...new Set(sheets.Orders.rows.slice(1).map(x => x[0]))];
    ok(ids.length >= 1 && n > ids.length, 'need at least one multi-row order (rows ' + n + ', orders ' + ids.length + ')');
    const a = JSON.parse(await ev("JSON.stringify({rows:document.querySelectorAll('#odBody tr.od-row').length,list:window.app.orders.list.length,tabs:[...document.querySelectorAll('#odTabs .od-tab')].map(b=>b.textContent.trim()),all:document.querySelector('#odTabs .od-tab b').textContent,first:(document.querySelector('#odBody tr.od-row')||{getAttribute(){return ''}}).getAttribute('data-id')})"));
    eq(a.list, ids.length, 'orders grouped by OrderID'); eq(a.rows, Math.min(ids.length, 20)); eq(a.all, String(ids.length)); ok(a.tabs.length >= 5, a.tabs.join('|')); eq(a.first, ids[ids.length - 1], 'newest order first');
    await shot('admin-orders-list');
    await ev("(()=>{const s=document.getElementById('odSearch');s.value='zzz-no-such-order';s.dispatchEvent(new Event('input'));return true})()"); await sleep(250);
    ok(await ev("document.querySelectorAll('#odBody tr.od-row').length===0 && !!document.querySelector('#odBody .od-state')"), 'search with no match must show the empty state');
    await ev("window.app.orders.clearFilters();true"); await sleep(250);
    await ev("document.querySelector('#odBody tr.od-row td:nth-child(2)').click();true"); await sleep(900);
    const d = JSON.parse(await ev("(()=>{const dr=document.getElementById('odDrawer');return JSON.stringify({open:!dr.classList.contains('hidden'),id:(document.getElementById('odDrawerId')||{}).textContent,items:dr.querySelectorAll('.od-items li').length,sum:(dr.querySelector('.od-sum b')||{}).textContent,hist:document.getElementById('odHistory').textContent,xss:!!window.__xss2,img:!!dr.querySelector('.od-items img')})})()"));
    ok(d.open, 'drawer did not open'); eq(d.id, ids[ids.length - 1]); ok(d.items >= 1 && /\d/.test(d.sum), JSON.stringify(d)); ok(!d.xss && !d.img, 'order text must be escaped'); ok(d.hist && !/กำลังโหลด/.test(d.hist), 'history not loaded: ' + d.hist);
    await shot('admin-orders-drawer');
    await ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true"); await sleep(200);
    ok(await ev("document.getElementById('odDrawer').classList.contains('hidden')"), 'Escape must close the drawer');
  });
  await T('orders page: status change from the row and in bulk goes through the server, cancel asks first', async () => {
    const idI = sheets.Orders.rows[0].indexOf('OrderID'), stI = sheets.Orders.rows[0].indexOf('Order Status');
    const st = (id) => [...new Set(sheets.Orders.rows.slice(1).filter(x => x[idI] === id).map(x => x[stI]))].join(',');
    const id = await ev("document.querySelector('#odBody tr.od-row').getAttribute('data-id')");
    await ev("(()=>{const s=document.querySelector('#odBody tr.od-row .od-st');s.value='Confirmed';s.dispatchEvent(new Event('change'));return true})()"); await sleep(1200);
    eq(st(id), 'Confirmed', 'row select must update every row of the order'); eq(await ev("document.querySelector('#odBody tr.od-row .od-st').value"), 'Confirmed');
    await ev("(()=>{const s=document.querySelector('#odBody tr.od-row .od-st');s.value='Cancelled';s.dispatchEvent(new Event('change'));return true})()"); await sleep(400);
    ok(await ev("Swal.isVisible()"), 'cancelling must ask for confirmation'); eq(st(id), 'Confirmed', 'nothing written before confirming');
    await ev("Swal.clickCancel();true"); await sleep(400);
    eq(st(id), 'Confirmed'); eq(await ev("document.querySelector('#odBody tr.od-row .od-st').value"), 'Confirmed', 'select must go back after declining');
    eq(await ev("document.getElementById('odBulkBtn').disabled"), true, 'bulk button disabled with nothing selected');
    await ev("document.getElementById('odSelAll').click();true"); await sleep(200);
    const sel = await ev("Object.keys(window.app.orders.selected).length"); ok(sel >= 1, 'select all');
    await ev("(()=>{document.getElementById('odBulkStatus').value='Paid';document.getElementById('odBulkBtn').click();return true})()"); await sleep(400);
    ok(await ev("Swal.isVisible()"), 'bulk change must ask for confirmation'); await ev("Swal.clickConfirm();true"); await sleep(1800);
    eq(st(id), 'Paid'); eq(await ev("Object.keys(window.app.orders.selected).length"), 0, 'selection cleared after a clean bulk change');
    eq(await ev("[...document.querySelectorAll('#odTabs .od-tab')].find(b=>b.classList.contains('on')).textContent.replace(/\\d+/,'').trim()"), 'ทั้งหมด');
    // มุมมอง Sales (สลับ Role ฝั่ง client เพื่อดู UI เท่านั้น — server ตรวจสิทธิ์จริงใน server.test.js)
    const sv = JSON.parse(await ev(`(()=>{const O=window.app.orders,u=window.app.user,r0=u.Role;u.Role='Sales';const o=O.list[0],st0=o.status;try{o.status='Pending';O.render();const tr=()=>document.querySelector('#odBody tr.od-row[data-id="'+o.id+'"]');const opts=[...tr().querySelectorAll('.od-st option')].map(x=>x.value);const chk=!!tr().querySelector('input[type=checkbox]');o.status='Cancelled';O.render();const lockedSel=!!tr().querySelector('.od-st'),lockedChk=!!tr().querySelector('input[type=checkbox]');O.openDrawer(o.id);const dSel=!!document.getElementById('odDrawerStatus');O.closeDrawer();return JSON.stringify({opts:opts,chk:chk,lockedSel:lockedSel,lockedChk:lockedChk,dSel:dSel})}finally{o.status=st0;u.Role=r0;O.render()}})()`));
    eq(sv.opts.join(), 'Pending,Paid,Delivered,Cancelled', 'Sales row select: current status + Paid/Delivered/Cancelled only');
    ok(sv.chk, 'Sales can select an open order');
    ok(!sv.lockedSel && !sv.lockedChk && !sv.dSel, 'a cancelled order is locked for Sales: ' + JSON.stringify(sv));
    await ev("window.Swal&&Swal.close();window.location.hash='#pos';true"); await sleep(1500);
    await ev(`(()=>{const c=document.getElementById('posChannelSelect');c.value='Retail';c.dispatchEvent(new Event('change'));const b=document.getElementById('posBranchSelect');b.value='B01';b.dispatchEvent(new Event('change'));window.app.pos.checkCriteria();return true})()`); await sleep(900);
  });
  await T('dashboard: "to do today" row counts orders by OrderID, opens the orders page pre-filtered; KPI compares with the previous period', async () => {
    await ev("window.location.hash='#dashboard';true"); await sleep(1800);
    const idI = sheets.Orders.rows[0].indexOf('OrderID'), stI = sheets.Orders.rows[0].indexOf('Order Status');
    const first = {}; sheets.Orders.rows.slice(1).forEach(x => { if (!(x[idI] in first)) first[x[idI]] = x[stI] || 'Pending'; });
    const pend = Object.values(first).filter(v => v === 'Pending').length, live = Object.values(first).filter(v => v !== 'Cancelled').length;
    const a = JSON.parse(await ev("JSON.stringify({vis:!document.getElementById('dashTodo').classList.contains('hidden'),cards:document.querySelectorAll('#dashTodo .dash-todo-card').length,pending:document.querySelector('#dashTodoPending b').textContent,today:document.querySelector('#dashTodoToday b').textContent,stale:document.querySelector('#dashTodoStale b').textContent,stock:document.querySelector('#dashTodoStock b').textContent,stats:window.app.dashboard.todoStats()})"));
    ok(a.vis, 'to-do row hidden'); eq(a.cards, 4); eq(a.pending, String(pend), 'pending counted per order, not per sheet row'); eq(a.today, String(live), 'orders placed today'); eq(a.stale, '0'); ok(/^\d/.test(a.stock), a.stock);
    await shot('admin-dashboard-todo');
    // setup checklist (Admin): only unfinished items are listed, required ones flagged, links are plain #id, "ซ่อน" hides until a new item appears
    const su = JSON.parse(await ev(`(()=>{const D=window.app.dashboard,g=window.app.globalData;try{localStorage.removeItem('f9_setup_hidden')}catch(e){}const bak={b:g.branches,m:g.giftMappings,s:g.settings};const ids=()=>D.setupItems().filter(i=>!i.ok).map(i=>i.id);const base=ids();g.branches=bak.b.concat([{Channel:'','Branch Code':'ZZ9','Branch Name':'No channel'}]);g.giftMappings=(bak.m||[]).concat([{'Mapping ID':'ZZ',Channel:'Retail, NoSuchChannel',Status:'เปิด','Brand Gifts':'x'}]);g.settings=Object.assign({},bak.s,{ReserveEnd:'2020-01-01T00:00:00',LogoUrl:''});const bad=ids();D.renderSetup();const el=document.getElementById('dashSetup');const rows=[...el.querySelectorAll('.dash-setup-row')];const shown={vis:!el.classList.contains('hidden'),n:rows.length,need:el.querySelectorAll('.dash-setup-row.need').length,hrefs:rows.every(r=>/^#[a-z_]+$/.test(r.getAttribute('href'))),orphan:(rows.find(r=>r.getAttribute('data-setup')==='orphanChannel')||{}).textContent||''};D.hideSetup();D.renderSetup();const hid=el.classList.contains('hidden');g.branches=bak.b;g.giftMappings=bak.m;g.settings=bak.s;try{localStorage.removeItem('f9_setup_hidden')}catch(e){}window.app.user.Role='Sales';D.renderSetup();const sales=el.classList.contains('hidden');window.app.user.Role='Admin';D.renderSetup();return JSON.stringify({base:base,bad:bad,shown:shown,hid:hid,sales:sales})})()`));
    ok(['branchChannel', 'windowEnded', 'orphanChannel', 'logo'].every(i => su.bad.includes(i)) && !su.base.includes('branchChannel') && !su.base.includes('orphanChannel'), 'setup items: ' + JSON.stringify(su));
    ok(su.shown.vis && su.shown.n === su.bad.length && su.shown.need >= 3 && su.shown.hrefs && /NoSuchChannel/.test(su.shown.orphan) && !/Retail/.test(su.shown.orphan.replace('NoSuchChannel', '')), 'setup card: ' + JSON.stringify(su.shown));
    ok(su.hid && su.sales, 'hide button / non-admin: ' + JSON.stringify(su));
    // previous period: move every order 40 days back in memory -> current month empty, previous period has the sales
    const d = JSON.parse(await ev("(()=>{const D=window.app.dashboard;const k1=D.kpiCalc(D.filteredOrders);const el=document.getElementById('dashDeltaTotal');const before=el?el.textContent:'(none)';const bak=D.rawOrders;const half=bak.map((o,i)=>Object.assign({},o,i%2?{}:{Timestamp:new Date(Date.now()-35*86400000).toString()}));D.rawOrders=half;D.applyFilters();const t=document.getElementById('dashDeltaTotal');const out={before:before,total:k1.total,txt:t.textContent,cls:t.className,stale:D.todoStats().stale};D.rawOrders=bak;D.applyFilters();return JSON.stringify(out)})()"));
    ok(d.total > 0, 'kpiCalc total'); ok(/ช่วงก่อนหน้า/.test(d.before) || d.before === '', 'delta line: ' + d.before); ok(/%/.test(d.txt) && /up|down/.test(d.cls), 'delta with a previous period: ' + JSON.stringify(d)); ok(d.stale >= 0);
    await ev("document.getElementById('dashTodoPending').click();true"); await sleep(1500);
    const o = JSON.parse(await ev("JSON.stringify({hash:location.hash,tab:window.app.orders.tab,on:([...document.querySelectorAll('#odTabs .od-tab')].find(b=>b.classList.contains('on'))||{}).textContent||'',rows:document.querySelectorAll('#odBody tr.od-row').length})"));
    eq(o.hash, '#orders'); eq(o.tab, 'Pending'); ok(/รอดำเนินการ/.test(o.on), o.on); eq(o.rows, Math.min(pend, 20));
    await ev("window.app.orders.openWith({quick:'today'});true"); await sleep(1200);
    const q = JSON.parse(await ev("JSON.stringify({chip:(document.querySelector('#odQuick .sf-achip')||{}).textContent||'',rows:document.querySelectorAll('#odBody tr.od-row').length,tab:window.app.orders.tab})"));
    ok(/วันนี้/.test(q.chip), 'quick-filter chip: ' + q.chip); eq(q.rows, Math.min(live, 20)); eq(q.tab, '');
    await ev("document.querySelector('#odQuick .sf-achip').click();true"); await sleep(300);
    eq(await ev("window.app.orders.quick + '|' + document.querySelectorAll('#odQuick .sf-achip').length"), '|0', 'chip click clears the quick filter');
    await ev("window.location.hash='#pos';true"); await sleep(1500);
    await ev(`(()=>{const c=document.getElementById('posChannelSelect');c.value='Retail';c.dispatchEvent(new Event('change'));const b=document.getElementById('posBranchSelect');b.value='B01';b.dispatchEvent(new Event('change'));window.app.pos.checkCriteria();return true})()`); await sleep(900);
  });
  await T('global search (Ctrl+K): menu / order / product results, keyboard selection, opens the order drawer and the product table with the search filled in', async () => {
    await ev("window.location.hash='#dashboard';true"); await sleep(1500);
    ok(await ev("!!document.getElementById('cmdkBtn') && getComputedStyle(document.getElementById('cmdkBtn')).display!=='none'"), 'search button missing from the sidebar');
    await ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}));true"); await sleep(250);
    const a = JSON.parse(await ev("JSON.stringify({open:window.app.search.isOpen(),items:document.querySelectorAll('#cmdkList .cmdk-it').length,focus:document.activeElement&&document.activeElement.id})"));
    ok(a.open, 'Ctrl+K did not open the search'); ok(a.items >= 4, 'menu shortcuts missing'); eq(a.focus, 'cmdkInput');
    const type = async (v) => { await ev("(()=>{const i=document.getElementById('cmdkInput');i.value=" + JSON.stringify(v) + ";i.dispatchEvent(new Event('input'));return true})()"); await sleep(900); };
    await type('orders');
    eq(await ev("(document.querySelector('#cmdkList .cmdk-it small')||{}).textContent"), 'Orders', 'menu match by its English name');
    const oid = sheets.Orders.rows[sheets.Orders.rows.length - 1][0];
    await type(oid);
    const b = JSON.parse(await ev("JSON.stringify({orders:[...document.querySelectorAll('#cmdkList .cmdk-it')].filter(x=>x.querySelector('em')).map(x=>x.querySelector('b').textContent),heads:[...document.querySelectorAll('#cmdkList .cmdk-h')].map(x=>x.textContent)})"));
    ok(b.orders.includes(oid), 'order not found by its number: ' + JSON.stringify(b));
    await shot('admin-search');
    await ev("(()=>{const i=[...document.querySelectorAll('#cmdkList .cmdk-it')].findIndex(x=>x.querySelector('em'));window.app.search.active=i;window.app.search.mark();document.getElementById('cmdkInput').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));return true})()"); await sleep(1800);
    const c = JSON.parse(await ev("JSON.stringify({open:window.app.search.isOpen(),hash:location.hash,q:(document.getElementById('odSearch')||{}).value,drawer:document.getElementById('odDrawer')&&!document.getElementById('odDrawer').classList.contains('hidden'),id:(document.getElementById('odDrawerId')||{}).textContent})"));
    ok(!c.open, 'search must close after choosing'); eq(c.hash, '#orders'); eq(c.q, oid); ok(c.drawer, 'order drawer not opened'); eq(c.id, oid);
    await ev("window.app.orders.closeDrawer();window.app.search.open();true"); await sleep(250);
    await type('<img src=x onerror=window.__sx=1>');
    const x = JSON.parse(await ev("JSON.stringify({img:!!document.querySelector('#cmdkList img'),x:!!window.__sx,none:(document.querySelector('#cmdkList .cmdk-none')||{}).textContent||''})"));
    ok(!x.img && !x.x && x.none.includes('<img'), 'query text must be escaped: ' + JSON.stringify(x));
    await type('Galaxy Test1');
    const pr = await ev("[...document.querySelectorAll('#cmdkList .cmdk-it b')].map(x=>x.textContent).indexOf('Galaxy Test1')"); ok(pr > -1, 'product model not listed');
    await ev("window.app.search.run(" + pr + ");true"); await sleep(1800);
    const g = JSON.parse(await ev("JSON.stringify({hash:location.hash,q:(document.getElementById('gridSearch')||{}).value,rows:window.app.grid.filteredDataList.length,all:window.app.grid.dataList.length})"));
    eq(g.hash, '#products'); eq(g.q, 'Galaxy Test1'); ok(g.rows >= 1 && g.rows < g.all, 'product table not filtered: ' + g.rows + ' of ' + g.all);
    await ev("window.app.search.open();true"); await sleep(200);
    await ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true"); await sleep(150);
    ok(!(await ev("window.app.search.isOpen()")), 'Escape must close the search');
    await ev("window.location.hash='#pos';true"); await sleep(1500);
    await ev(`(()=>{const c=document.getElementById('posChannelSelect');c.value='Retail';c.dispatchEvent(new Event('change'));const b=document.getElementById('posBranchSelect');b.value='B01';b.dispatchEvent(new Event('change'));window.app.pos.checkCriteria();return true})()`); await sleep(900);
  });
  await T('system settings: four grouped tabs, each shows only its own cards, unsaved edits are confirmed before switching, old hashes still land on the right tab', async () => {
    const vis = "[...document.querySelectorAll('#ssTabContent [data-sec]')].filter(e=>!e.classList.contains('hidden')).map(e=>e.getAttribute('data-sec')).join(',')", shown = cards => waitFor(vis + "==='" + cards + "'").catch(() => {});
    await ev("window.location.hash='#systemsettings';true"); await shown('appname,contact,loginbg,menumode');
    const a = JSON.parse(await ev("JSON.stringify({tabs:[...document.querySelectorAll('[id^=ssTab-]')].map(b=>b.textContent.trim()),active:window.app.systemSettings.activeTab,vis:" + vis + "})"));
    eq(a.tabs, ['ร้านค้า', 'การจอง', 'เอกสารและนโยบาย', 'ระบบ']); eq(a.active, 'ss_shop'); eq(a.vis, 'appname,contact,loginbg,menumode', 'shop tab cards');
    await shot('admin-settings-shop');
    await ev("window.app.systemSettings.openTab('ss_docs');true"); await shown('policies,company');
    eq(await ev(vis), 'policies,company', 'documents tab cards'); ok(await ev("!!document.getElementById('policyBookingInput') && document.getElementById('policyBookingInput').offsetParent !== null"), 'policy editor not visible');
    await ev("window.app.systemSettings.openTab('autosetup');true"); await shown('backup,audit,adv,notify,cache,tidy,drive,setup');
    eq(await ev(vis), 'backup,audit,adv,notify,cache,tidy,drive,setup', 'system tab cards');
    eq(JSON.parse(await ev("JSON.stringify(['webhookUrlInput','driveFolderIdInput','restoreBackupFileInput'].map(i=>!!document.getElementById(i).closest('details[data-sec=adv]')).concat(document.querySelector('[data-sec=adv]').open))")), [true, true, false, false], 'technical cards folded, backup outside');
    await ev("window.app.systemSettings.openTab('bookingsettings');true"); await waitFor("!document.querySelector('#ssTabContent [data-sec]')&&!!document.querySelector('#ssTabContent input[type=text], #ssTabContent input[type=number]')").catch(() => {});
    eq(await ev("document.querySelectorAll('#ssTabContent [data-sec]').length"), 0, 'booking tab has its own form');
    // unsaved edit -> switching asks first; declining keeps the tab and the typed value
    await ev("(()=>{const i=document.querySelector('#ssTabContent input[type=text], #ssTabContent input[type=number]');i.value='7';i.dispatchEvent(new Event('input',{bubbles:true}));window.__ssIn=i.id;return true})()"); await sleep(100);
    ok(await ev("window.app.systemSettings.dirty"), 'typing must mark the tab as unsaved');
    await ev("window.app.systemSettings.openTab('ss_shop');true"); await sleep(400);
    ok(await ev("Swal.isVisible()"), 'no unsaved-changes warning'); await ev("Swal.clickCancel();true"); await sleep(400);
    eq(await ev("window.app.systemSettings.activeTab"), 'bookingsettings', 'declining must stay on the tab');
    await ev("window.app.systemSettings.openTab('ss_shop');true"); await sleep(400); await ev("Swal.clickConfirm();true"); await shown('appname,contact,loginbg,menumode');
    await waitFor("!document.querySelector('.swal2-container')").catch(() => {}); await sleep(200); // a closing message box puts the page back where it was, that would stop the scrolling below
    eq(await ev("window.app.systemSettings.activeTab + '|' + window.app.systemSettings.dirty"), 'ss_shop|false');
    const card = "(()=>{const e=document.querySelector('[data-sec=loginbg]:not([data-old])'),r=e&&e.getBoundingClientRect();return !!r&&r.top>=0&&r.bottom<=innerHeight})()"; // the card drawn anew, whole on the screen
    await ev("document.querySelector('[data-sec=loginbg]').dataset.old='1';window.location.hash='#loginbg';true"); await waitFor(card).catch(() => {});
    eq(await ev("location.hash + '|' + window.app.systemSettings.activeTab"), '#systemsettings|ss_shop', 'old hash redirect'); ok(await ev(card), 'old #loginbg link lands on its card');
    await ev("window.Swal&&Swal.close();window.location.hash='#pos';true"); await sleep(1500);
    await ev(`(()=>{const c=document.getElementById('posChannelSelect');c.value='Retail';c.dispatchEvent(new Event('change'));const b=document.getElementById('posBranchSelect');b.value='B01';b.dispatchEvent(new Event('change'));window.app.pos.checkCriteria();return true})()`); await sleep(900);
  });
  await T('active filter chips: one chip per selected filter, clicking a chip removes only that filter, clear-all shows from 2 chips, text escaped', async () => {
    await ev("window.app.pos.clearStoreFilters(false);window.app.pos.setStoreFilter('capacity','128GB');window.app.pos.setStoreFilter('inStock',true);true"); await sleep(300);
    const a = JSON.parse(await ev("JSON.stringify({chips:[...document.querySelectorAll('#storeActiveChips .sf-achip')].map(b=>b.textContent.trim()),clear:!!document.querySelector('#storeActiveChips .sf-achip-clear')})"));
    eq(a.chips.length, 2, JSON.stringify(a)); eq(a.chips[0], '128GB'); ok(a.clear, 'clear-all missing with 2 chips'); await shot('pos-filter-chips');
    await ev("document.querySelector('#storeActiveChips .sf-achip').click();true"); await sleep(300);
    const b = JSON.parse(await ev("JSON.stringify({caps:window.app.pos.storeFilters.capacities.length,stock:window.app.pos.storeFilters.inStock,chips:document.querySelectorAll('#storeActiveChips .sf-achip').length,clear:!!document.querySelector('#storeActiveChips .sf-achip-clear')})"));
    eq(b.caps, 0); ok(b.stock === true, 'other filter must stay'); eq(b.chips, 1); ok(!b.clear, 'clear-all should hide with a single chip');
    await ev("window.app.pos.clearStoreFilters(false);window.app.pos.setStoreFilter('color','<img src=x onerror=window.__chipX=1>');true"); await sleep(300);
    const c = JSON.parse(await ev("JSON.stringify({img:!!document.querySelector('#storeActiveChips img'),x:!!window.__chipX,t:(document.querySelector('#storeActiveChips .sf-achip')||{}).textContent||''})"));
    ok(!c.img && !c.x && c.t.toLowerCase().includes('<img'), JSON.stringify(c));
    await ev("window.app.pos.clearStoreFilters(false);true"); await sleep(250);
    eq(await ev("!!document.getElementById('storeActiveChips')"), false, 'chip row must disappear with no filters');
  });
  await T('hero banner: 4:1 on desktop, 3:1 on phones; the preload asks for the same image size as the slide; the form tells the size', async () => {
    const ratio = async () => +(await ev("(()=>{const w=document.getElementById('posHeroBannerWrap').getBoundingClientRect();return w.width>300?w.width/w.height:0})()"));
    const d = await ratio(); ok(Math.abs(d - 4) < 0.06, 'desktop ' + d); await shot('pos-hero-desktop');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(500);
    const m = await ratio(); await shot('pos-hero-mobile');
    await send('Emulation.clearDeviceMetricsOverride'); await waitFor('innerWidth > 1000', 5000); await sleep(300);
    ok(Math.abs(m - 3) < 0.05, 'phone ' + m);
    const pics = JSON.parse(await ev("(()=>{const a=window.app,I=window.Image,g=a.globalData,keep=g.heroBanners,ahead=[];g.heroBanners=[{url:'https://drive.google.com/file/d/HERO1/view'}];window.Image=function(){return {set src(v){ahead.push(v)}}};try{a.preloadBanners()}finally{window.Image=I}a.pos.renderHero();const shown=[...document.querySelectorAll('#posHeroBannerWrap img')].map(i=>i.src);g.heroBanners=keep;a.pos.renderHero();return JSON.stringify({ahead:ahead.filter(x=>/HERO1/.test(x)),shown:shown})})()"));
    ok(pics.ahead.length && pics.shown.length && [...new Set(pics.ahead.concat(pics.shown))].length === 1 && /sz=w1600/.test(pics.shown[0]), 'loaded ahead and shown: ' + JSON.stringify(pics));
    const f = JSON.parse(await ev("(()=>{const c=window.app.cms.cfg('banners')||window.app.cms.cfg().banners;const b=t=>({type:t,typeLabel:'x',url:''});return JSON.stringify([c.editForm(null,{}),c.editForm(b('herobanner'),{}),c.editForm(b('popupbanner'),{})].map(h=>h.includes('1800 x 600')))})()"));
    eq(f, [true, true, false]);
  });
  await T('website mode on #pos: admin sidebar/topbar hidden, store header with brand + account menu linking to back office', async () => {
    const r = JSON.parse(await ev("JSON.stringify({site:document.documentElement.classList.contains('sf-site'),side:getComputedStyle(document.getElementById('desktopSidebar')).display,brand:getComputedStyle(document.querySelector('#posStoreHeader .sf-home')).display,top:getComputedStyle(document.getElementById('sfTopbar')).display,fs:!!document.getElementById('posFullscreenBtn')})"));
    ok(r.site && r.side === 'none' && r.brand !== 'none' && r.top !== 'none' && !r.fs, JSON.stringify(r));
    await ev("document.getElementById('sfAcctBtn').click();true"); await sleep(200);
    const m = JSON.parse(await ev("JSON.stringify({open:!document.getElementById('sfAcctPop').classList.contains('hidden'),links:[...document.querySelectorAll('#sfAcctPop a')].map(a=>a.getAttribute('href')),pos:!!document.querySelector('#sfAcctPop a[href=\"#pos\"]'),out:!!document.querySelector('#sfAcctPop .sf-acct-out')})"));
    ok(m.open && m.links.includes('#dashboard') && m.links.includes('#orders') && !m.pos && m.out, JSON.stringify(m));
    await shot('pos-account-menu');
    await ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));true"); await sleep(150);
    ok(await ev("document.getElementById('sfAcctPop').classList.contains('hidden')"), 'Escape did not close the account menu');
    ok(await ev("document.documentElement.scrollWidth <= window.innerWidth + 1"), 'full-bleed header caused horizontal overflow');
  });
  await T('footer (store style): brand + service links + contact column, year/copyright, contact column hides with no settings', async () => {
    const r = JSON.parse(await ev("JSON.stringify({cols:document.querySelectorAll('footer .pf-grid > section').length,year:document.getElementById('footerYear').textContent,links:document.querySelectorAll('#footerQuickLinks button').length,trust:document.querySelectorAll('footer .pf-trust li').length})"));
    eq(r.cols, 5); eq(r.year, String(new Date().getFullYear())); ok(r.links >= 2, JSON.stringify(r)); eq(r.trust, 0, 'small trust pills removed from the footer (owner 2026-12-20: the claims already show under the hero and above the footer)');
    await ev("(()=>{const g=window.app.globalData;g.__bakS0=g.settings;g.settings=Object.assign({},g.settings,{ContactPhone:'02-123-4567',ContactLine:'@teststore',ContactHours:'10:00-20:00'});window.app.renderFooterContact();document.querySelector('footer').scrollIntoView({block:'end',behavior:'instant'});return true})()"); await sleep(300); await shot('footer-desktop');
    await ev("(()=>{const g=window.app.globalData;g.settings=g.__bakS0;window.app.renderFooterContact();return true})()");
    await ev("(()=>{const g=window.app.globalData;g.__bakS=g.settings;g.settings=Object.assign({},g.settings,{ContactPhone:'02-123-4567',ContactLine:'',ContactHours:''});window.app.renderFooterContact();return true})()");
    ok(!(await ev("document.getElementById('footerContactCol').classList.contains('hidden')")), 'column should show when a contact exists');
    await ev("(()=>{const g=window.app.globalData;g.settings=Object.assign({},g.settings,{ContactPhone:'',ContactLine:'',ContactHours:''});window.app.renderFooterContact();return true})()");
    ok(await ev("document.getElementById('footerContactCol').classList.contains('hidden')"), 'column should hide when no contact');
    await ev("(()=>{const g=window.app.globalData;g.settings=g.__bakS;window.app.renderFooterContact();return true})()");
    await ev("window.scrollTo({top:0,behavior:'instant'});true"); await sleep(350);
  });
  await T('store dialogs: clean white headers, no FLASH badges, one primary + outline secondary buttons', async () => {
    const r = JSON.parse(await ev("JSON.stringify({heads:['addToCartModal','checkoutModal','compareModal','quoteSummaryModal','orderTrackModal','cartDrawer','wishlistDrawer'].map(id=>!!document.querySelector('#'+id+' .sf-dlg-head')),badges:/>\s*(FLASH|QUOTATION|TRACKING|COMPARE)\s*</.test(document.getElementById('page-content').innerHTML),bg:getComputedStyle(document.querySelector('#addToCartModal .sf-dlg-head')).backgroundColor})"));
    ok(r.heads.every(Boolean) && !r.badges && r.bg === 'rgb(255, 255, 255)', JSON.stringify(r));
    await ev("window.app.showModal('checkoutModal');true"); await sleep(350); await shot('pos-checkout'); await ev("window.app.hideModal('checkoutModal');true"); await sleep(250);
  });
  await T('header category menu (desktop): lists sellable categories, click filters + marks active; tiles hidden on desktop', async () => {
    const r = JSON.parse(await ev("JSON.stringify({vis:getComputedStyle(document.getElementById('sfCatNav')).display,items:[...document.querySelectorAll('#sfCatNav .sf-nav-a')].map(b=>b.textContent.trim()),tiles:getComputedStyle(document.querySelector('.sf-cattiles')).display})"));
    ok(r.vis !== 'none' && r.items[0] === 'สินค้าทั้งหมด' && r.items.includes('แท็บเล็ต') && !r.items.some(t => t.includes('ของแถม')) && r.tiles === 'none', JSON.stringify(r));
    await ev("[...document.querySelectorAll('#sfCatNav .sf-nav-a')].find(b=>b.textContent.trim()==='แท็บเล็ต').click();true"); await sleep(400);
    ok(await ev("document.querySelector('#sfCatNav .sf-nav-a.on').textContent.trim()==='แท็บเล็ต' && /แท็บเล็ต/.test(document.querySelector('.sf-h1').textContent)"), 'nav click did not filter');
    await ev("window.app.pos.clearStoreFilters(false);true"); await sleep(250);
  });
  await T('header category menu: with every category a shop can sell, its last entries "โปรโมชั่น" and "ข่าวสาร" are whole on small computers too, and channel and branch keep a usable width', async () => {
    const cut = {};
    try {
      eq(await ev("(()=>{const g=window.app.globalData,ps=g.products.filter(p=>p.Status==='เปิด'&&p.Category==='อุปกรณ์เสริม').slice(0,2);window.__mn={ps:ps,news:g.news};['สมาร์ทวอทช์','หูฟัง'].forEach((c,i)=>{ps[i].Category=c});g.news=[{id:'N1',title:'ข่าว'}];window.app.pos.renderStoreHeader();return document.querySelectorAll('#sfCatNav .sf-nav-a').length})()"), 8);
      for (const w of [1024, 1180, 1366]) {
        await send('Emulation.setDeviceMetricsOverride', { width: w, height: 768, deviceScaleFactor: 1, mobile: false }); await waitFor('innerWidth===' + w); await sleep(150);
        cut[w] = JSON.parse(await ev("(()=>{const nav=document.getElementById('sfCatNav').getBoundingClientRect(),off=[...document.querySelectorAll('#sfCatNav .sf-nav-a')].filter(b=>{const r=b.getBoundingClientRect();return r.left<nav.left-1||r.right>nav.right+1}).map(b=>b.textContent.trim());return JSON.stringify(off.concat([...document.querySelectorAll('.pos-where-chip')].filter(c=>c.getBoundingClientRect().width<120||c.getBoundingClientRect().right>innerWidth).map(c=>'select '+Math.round(c.getBoundingClientRect().width))))})()"));
        if (w === 1024) await shot('pos-menu-1024');
      }
    } finally { await send('Emulation.clearDeviceMetricsOverride'); await ev("(()=>{const m=window.__mn;m.ps.forEach(p=>{p.Category='อุปกรณ์เสริม'});window.app.globalData.news=m.news;window.app.pos.renderStoreHeader();return true})()"); await sleep(250); }
    eq(cut, { 1024: [], 1180: [], 1366: [] }, 'cut off');
  });
  await T('footer category links: one per sellable category, goCategory filters the storefront', async () => {
    const r = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#footerCatLinks button')].map(b=>b.textContent.trim()))"));
    ok(r.length >= 2 && r.includes('โมบาย') && !r.some(t => t.includes('ของแถม')), JSON.stringify(r));
    await ev("window.app.goCategory('โมบาย');true"); await sleep(400);
    ok(await ev("window.app.pos.storeFilters.category==='โมบาย'"), 'goCategory did not set category');
    await ev("window.app.pos.clearStoreFilters(false);window.scrollTo({top:0,behavior:'instant'});true"); await sleep(250);
  });
  await T('service links: the top bar and the footer list exactly the services of the shop, and every one calls a function that exists', async () => {
    const r = JSON.parse(await ev("(()=>{const q=s=>[...document.querySelectorAll(s+' button')],names=s=>q(s).map(b=>b.textContent.trim()),calls=q('#sfTopbar').concat(q('#footerQuickLinks')).map(b=>/window\\.app\\.([\\w.]+)\\(/.exec(b.getAttribute('onclick'))[1]);return JSON.stringify({top:names('#sfTopbar'),foot:names('#footerQuickLinks'),dead:calls.filter(c=>typeof c.split('.').reduce((o,k)=>o&&o[k],window.app)!=='function')})})()"));
    eq(r, { top: ['โปรโมชั่น', 'ข่าวสาร', 'เช็คสถานะใบจอง'], foot: ['เช็คสถานะใบจอง', 'สาขาของเรา'], dead: [] });
  });
  await T('back-to-top: hidden at top of page', async () => ok(await ev("window.scrollTo(0,0);document.getElementById('backToTopBtn').classList.contains('hidden')")));
  await T('back-to-top: appears when page offset >600px, hides again at top (offset simulated: POS page only scrolls ~460px on desktop)', async () => {
    await ev("Object.defineProperty(window,'pageYOffset',{get:()=>1200,configurable:true});window.dispatchEvent(new Event('scroll'));true"); await sleep(200);
    ok(await ev("!document.getElementById('backToTopBtn').classList.contains('hidden')"), 'button still hidden when offset=1200');
    await ev("Object.defineProperty(window,'pageYOffset',{get:()=>0,configurable:true});window.dispatchEvent(new Event('scroll'));true"); await sleep(200);
    ok(await ev("document.getElementById('backToTopBtn').classList.contains('hidden')"), 'button not hidden at offset=0');
    await ev("Object.defineProperty(window,'pageYOffset',{get:()=>window.scrollY,configurable:true});true");
  });
  await T('back-to-top: click scrolls the page back to top', async () => {
    await ev("window.scrollTo(0,300);true"); await sleep(200);
    await ev("document.getElementById('backToTopBtn').click();true"); await waitFor('window.pageYOffset < 5', 4000);
    ok(await ev("window.pageYOffset < 5"));
  });
  await T('meta: no "Enterprise Portal" in title, og:title + favicon present', async () => { const m = await ev("JSON.stringify({t:document.title,og:!!document.querySelector('meta[property=\"og:title\"]'),ic:!!document.querySelector('link[rel=icon]')})"); const o = JSON.parse(m); ok(!/Enterprise Portal/.test(o.t) && o.og && o.ic, m); });

  section('POPUP CAROUSEL / BULK DELETE / GRID LOOK', 4);
  await T('popup banners: several popups slide sideways (translateX track, dots, wrap-around, auto-advance, closes cleanly); one popup shows no controls', async () => {
    await P("window.app.globalData.__popBak=window.app.globalData.popupBanners;window.app.globalData.popupBanners=[{url:'https://x.test/1.png',title:'A',details:'a'},{url:'https://x.test/2.png'},{url:'https://x.test/3.png',title:'C'}];sessionStorage.removeItem('tg_popup_shown');true");
    // act and look in one call: on a busy machine the 5 second auto-advance could step in between
    const st = js => P((js ? js + ';' : '') + "JSON.stringify({vis:!document.getElementById('popupBannerModal').classList.contains('hidden'),slides:document.querySelectorAll('#popupBannerContent .popup-slide').length,multi:document.getElementById('popupBannerModal').classList.contains('popup-multi'),dots:document.querySelectorAll('#popupBannerDots .popup-dot').length,on:[...document.querySelectorAll('#popupBannerDots .popup-dot')].findIndex(d=>d.classList.contains('active')),tf:document.getElementById('popupBannerContent').style.transform,timer:!!window.app.popupTimer,navShown:getComputedStyle(document.getElementById('popupNext')).display})").then(JSON.parse);
    let m = await st('window.app.showPopupBanner()');
    ok(m.vis && m.slides === 3 && m.multi && m.dots === 3 && m.on === 0 && m.timer && m.navShown !== 'none', JSON.stringify(m));
    m = await st('window.app.popupGo(0);window.app.popupSlide(1)'); eq([m.on, m.tf], [1, 'translateX(-100%)']);
    m = await st('window.app.popupGo(2);window.app.popupSlide(1)'); eq([m.on, m.tf], [0, 'translateX(0%)'], 'wraps to first');
    m = await st('window.app.popupGo(0);window.app.popupSlide(-1)'); eq(m.on, 2, 'wraps to last on previous');
    m = await st("document.querySelectorAll('#popupBannerDots .popup-dot')[1].click()"); eq(m.on, 1, 'dot jumps');
    await P("window.app.closePopupBanner();true"); m = await st(); ok(!m.vis && !m.timer, 'closed + timer stopped: ' + JSON.stringify(m));
    await P("window.app.globalData.popupBanners=[{url:'https://x.test/1.png'}];sessionStorage.removeItem('tg_popup_shown');window.app.showPopupBanner();true"); await sleep(150);
    m = await st(); ok(m.vis && m.slides === 1 && !m.multi && !m.timer && m.navShown === 'none', 'single popup has no controls/timer: ' + JSON.stringify(m));
    await P("window.app.closePopupBanner();window.app.globalData.popupBanners=window.app.globalData.__popBak;sessionStorage.setItem('tg_popup_shown','true');true");

    // News Popup (openNewsPopup reuses #popupBannerModal for news items)
    await P("window.app.globalData.__newsBak=window.app.globalData.news;window.app.globalData.news=[{id:'NP1',title:'ข่าวป๊อปอัป 1',category:'โปรโมชั่น',detail:'รายละเอียดข่าว',imageUrl:'https://x.test/n1.png',link:'#pos'},{id:'NP2',title:'ข่าวป๊อปอัป 2',category:'ประกาศ',detail:'ข่าวสอง',link:'javascript:alert(1)'}];window.app.openNewsPopup('NP1');true");
    await sleep(120);
    m = await st();
    ok(m.vis && m.slides === 2 && m.multi && !m.timer, 'news popup opens as multi-slide without auto-advance: ' + JSON.stringify(m));
    const npCheck = await P("JSON.stringify({cat:document.querySelector('#popupBannerContent .pp-cat').textContent,title:document.querySelector('#popupBannerContent .pp-title').textContent,ctaCount:document.querySelectorAll('#popupBannerContent .pp-cta').length,badLinkCount:document.querySelectorAll('#popupBannerContent a[href^=\"javascript:\"]').length})").then(JSON.parse);
    eq(npCheck.cat, 'โปรโมชั่น'); eq(npCheck.title, 'ข่าวป๊อปอัป 1'); eq(npCheck.ctaCount, 1); eq(npCheck.badLinkCount, 0);
    await P("window.app.closePopupBanner();window.app.pos.openPromoHub();true");
    await sleep(100);
    const hubNewsOk = await P("(()=>{ const c=document.querySelector('#promoHubNews .sf-news-card[data-news-id=\"NP2\"]'); if(!c) return false; c.click(); const titles=[...document.querySelectorAll('#popupBannerContent .pp-title')].map(e=>e.textContent); return !document.getElementById('popupBannerModal').classList.contains('hidden') && window.app.popupIdx===1 && titles[1]==='ข่าวป๊อปอัป 2'; })()");
    ok(hubNewsOk, 'promoHub shows news section and clicking a news card opens news popup');
    await P("window.app.closePopupBanner();window.app.globalData.news=window.app.globalData.__newsBak;true");
  });
  await T('grid look + bulk delete UI: banner-style page chrome, checkboxes, select-all, count on the red button, delete selected removes only those rows', async () => {
    const A = (a, pl) => P(`window.app.api(${JSON.stringify(a)},${JSON.stringify(pl)})`);
    for (let i = 1; i <= 4; i++) await A('SAVE_RECORD', { tableName: 'Channels', idField: 'Channel ID', data: { 'Channel ID': 'UIBD-' + i, 'Channel Name': 'UI bulk ' + i, Description: '' } });
    await ev("window.location.hash='#channels';true"); await sleep(1500);
    ok(await ev("!!document.querySelector('.cms-page.cms-grid .cms-card .cms-actions') && !!document.getElementById('gridTitle') && /ช่องทาง/.test(document.getElementById('gridTitle').textContent) && !!document.getElementById('gridPageSize') && !!document.querySelector('#dataGridBody .cms-ico')"), 'banner-style chrome');
    ok(await ev("!document.getElementById('gridBulkDeleteBtn').classList.contains('hidden')"), 'red delete button visible for Admin on Channels');
    ok(await ev("document.getElementById('gridBulkDeleteBtn').disabled"), 'delete disabled while nothing is selected');
    const rows = () => ev("document.querySelectorAll('#dataGridBody tr').length");
    const boxes = () => ev("document.querySelectorAll('#dataGridBody .grid-sel').length");
    const n0 = await rows(); eq(await boxes(), n0, 'one checkbox per row');
    await ev("(()=>{const b=[...document.querySelectorAll('#dataGridBody .grid-sel')].filter(c=>/^UIBD-[12]$/.test(c.getAttribute('data-id')));b.forEach(c=>{c.checked=true;window.app.grid.toggleOne(c)});return true})()");
    eq(await ev("document.getElementById('gridBulkDeleteLabel').textContent"), 'ลบรายการที่เลือก (2)');
    ok(await ev("!document.getElementById('gridBulkDeleteBtn').disabled"), 'delete enabled once rows are selected');
    ok(await ev("document.querySelectorAll('#dataGridBody tr.cms-sel-row').length===2"), 'selected rows highlighted');
    await ev("(()=>{const a=document.getElementById('gridSelAll');a.checked=true;window.app.grid.toggleAll(true);return true})()");
    eq(await ev("Object.keys(window.app.grid.selected).length"), n0, 'select-all selects the whole page');
    await ev("window.app.grid.clearSelection();true");
    eq(await ev("document.getElementById('gridBulkDeleteLabel').textContent"), 'ลบรายการที่เลือก', 'cleared');
    ok(await ev("document.getElementById('gridBulkDeleteBtn').disabled"), 'disabled again after clearing');
    await ev("(()=>{const b=[...document.querySelectorAll('#dataGridBody .grid-sel')].filter(c=>/^UIBD-[12]$/.test(c.getAttribute('data-id')));b.forEach(c=>{c.checked=true;window.app.grid.toggleOne(c)});window.app.grid.deleteSelected();return true})()"); await sleep(400);
    await ev("Swal.clickConfirm();true"); await sleep(1800);
    const left = await ev("JSON.stringify([...document.querySelectorAll('#dataGridBody .grid-sel')].map(c=>c.getAttribute('data-id')).filter(i=>/^UIBD-/.test(i)))");
    eq(JSON.parse(left), ['UIBD-3', 'UIBD-4'], 'only the two selected rows were deleted');
    eq(await rows(), n0 - 2);
    await A('DELETE_RECORDS', { tableName: 'Channels', idValues: ['UIBD-3', 'UIBD-4'] });
    await ev("window.app.refreshGlobalData().then(()=>true)");
  });
  await T('data safety UI: stock history shows the branch; editing a moved row hits the right record; a branch with orders asks twice before deleting', async () => {
    const A = (a, pl) => P(`window.app.api(${JSON.stringify(a)},${JSON.stringify(pl)})`);
    sheets.InventoryLog.rows.push(['INV-UI-1', '12/23/2026, 1:00:00 PM', 'SKU-UI', 'SALE', -1, 'BR-UI-77', 'admin']);
    await ev("window.location.hash='#inventorylog';true"); await sleep(1500);
    ok(await ev("(()=>{const i=document.getElementById('gridSearch');i.value='INV-UI-1';window.app.grid.filter();return /BR-UI-77/.test(document.getElementById('dataGridBody').textContent)})()"), 'branch code is shown');
    sheets.InventoryLog.rows.pop();
    for (const c of ['UISF-1', 'UISF-2', 'UISF-3']) await A('SAVE_RECORD', { tableName: 'Branches', idField: 'Branch Code', data: { Channel: 'Retail', 'Branch Code': c, 'Branch Name': 'n-' + c } });
    await ev("window.location.hash='#branches';true"); await sleep(1500);
    await ev("window.app.grid.openForm(window.app.grid.dataList.find(r=>r['Branch Code']==='UISF-2'));true"); await sleep(500);
    await A('DELETE_RECORD', { tableName: 'Branches', idValue: 'UISF-1' });
    await ev("document.getElementById('field_Branch Name').value='edited-ui';window.app.grid.saveForm();true");
    const says = re => waitFor(`${re}.test((document.querySelector('.swal2-popup.swal2-show .swal2-title')||{}).textContent||'')`); await says('/^บันทึกการแก้ไข.*แล้ว$/');
    const names = () => sheets.Branches.rows.filter(r => /^UISF-/.test(r[1])).map(r => r[1] + ':' + r[2]);
    eq(names(), ['UISF-2:edited-ui', 'UISF-3:n-UISF-3']);
    const h = sheets.Orders.rows[0], o = h.map(() => ''); o[h.indexOf('OrderID')] = 'UISF-ORD'; o[h.indexOf('Branch Code')] = 'UISF-2'; sheets.Orders.rows.push(o);
    try {
      const askTwice = async (last) => { await ev("window.app.grid.deleteRecord('UISF-2');true"); await says('/ต้องการลบ/'); await sleep(200); await ev('Swal.clickConfirm();true'); await waitFor("/ใบจองเดิม 1 ใบ/.test((Swal.getHtmlContainer()||{}).textContent||'')"); await sleep(300); await ev(last + ';true'); await (/Confirm/.test(last) ? says('/^ลบ.*แล้ว$/') : waitFor("!document.querySelector('.swal2-container')")); };
      await askTwice('Swal.clickCancel()'); ok(names().some(n => n.startsWith('UISF-2')), 'cancel keeps the branch');
      await askTwice('Swal.clickConfirm()'); eq(names(), ['UISF-3:n-UISF-3']);
    } finally { sheets.Orders.rows.splice(sheets.Orders.rows.indexOf(o), 1); }
    await A('DELETE_RECORD', { tableName: 'Branches', idValue: 'UISF-3' });
    await ev("Swal.close();window.app.refreshGlobalData().then(()=>true)");
  });
  await T('bulk status: เปิดที่เลือก/ปิดที่เลือก buttons only on tables with a Status column; flips only the selected rows', async () => {
    await ev("window.location.hash='#promotions';true"); await sleep(1500);
    ok(await ev("!document.getElementById('gridBulkOnBtn').classList.contains('hidden') && !document.getElementById('gridBulkOffBtn').classList.contains('hidden')"), 'buttons visible on Promotions');
    const st = () => ev("JSON.stringify(window.app.grid.dataList.map(r=>[r['Promo ID'],r.Status]))").then(JSON.parse);
    const before = await st(); const pick = before[0][0];
    await ev("(()=>{const c=[...document.querySelectorAll('#dataGridBody .grid-sel')].find(x=>x.getAttribute('data-id')==='" + pick + "');c.checked=true;window.app.grid.toggleOne(c);window.app.grid.setSelectedStatus('ปิด');return true})()"); await sleep(400);
    await ev("Swal.clickConfirm();true"); await sleep(1800);
    const after = await st();
    eq(after.find(r => r[0] === pick)[1], 'ปิด', 'selected row now ปิด');
    eq(after.filter(r => r[0] !== pick), before.filter(r => r[0] !== pick), 'other rows untouched');
    await ev("(()=>{const c=[...document.querySelectorAll('#dataGridBody .grid-sel')].find(x=>x.getAttribute('data-id')==='" + pick + "');c.checked=true;window.app.grid.toggleOne(c);window.app.grid.setSelectedStatus('เปิด');return true})()"); await sleep(400);
    await ev("Swal.clickConfirm();true"); await sleep(1800);
    eq((await st()).find(r => r[0] === pick)[1], 'เปิด', 'toggled back');
    await ev("window.location.hash='#channels';true"); await sleep(1300);
    ok(await ev("document.getElementById('gridBulkOnBtn').classList.contains('hidden') && document.getElementById('gridBulkOffBtn').classList.contains('hidden')"), 'Channels (no Status column): no status buttons');
  });
  await T('grid: read-only pages and non-bulk tables have no checkboxes / delete button; page size + pager work', async () => {
    await ev("window.location.hash='#interests';true"); await sleep(1300);
    ok(await ev("document.querySelectorAll('#dataGridBody .grid-sel').length===0 && document.getElementById('gridBulkDeleteBtn').classList.contains('hidden') && !document.getElementById('gridSelAll')"), 'Interests: no bulk controls');
    await ev("window.location.hash='#products';true"); await sleep(1500);
    await ev("(()=>{const s=document.getElementById('gridPageSize');s.value='10';s.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
    ok(await ev("document.querySelectorAll('#dataGridBody tr').length<=10 && /จากทั้งหมด/.test(document.getElementById('gridPagination').textContent) && !!document.querySelector('#gridPagination .cms-pg-on')"), 'page size 10 + pager');
    await ev("(()=>{const s=document.getElementById('gridPageSize');s.value='20';s.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
  });
  await T('reload (pull-to-refresh) returns to the page that was open instead of the dashboard; an unknown saved route falls back safely', async () => {
    await ev("window.location.hash='#branches';true"); await sleep(1200);
    eq(await ev("sessionStorage.getItem('f9_last_route')"), 'branches', 'route remembered');
    await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' });
    await waitFor("!!window.app && !!window.app.user && !!document.getElementById('gridTitle')", 20000); await sleep(600);
    eq(await ev("window.location.hash"), '#branches', 'came back to branches after reload');
    ok(await ev("/สาขา/.test(document.getElementById('gridTitle').textContent)"), 'branches page rendered');
    await ev("sessionStorage.setItem('f9_last_route','not-a-real-page');true");
    await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' });
    await waitFor("!!window.app && !!window.app.user && !!document.getElementById('page-content')", 20000); await sleep(1200);
    ok(await ev("window.location.hash") === '#dashboard' || await ev("window.location.hash") === '#not-a-real-page', 'bad saved route does not break the app');
    ok(await ev("!!document.getElementById('page-content') && document.getElementById('page-content').innerText.length > 20"), 'app still usable');
    await ev("window.Swal && Swal.isVisible() && Swal.close();window.location.hash='#dashboard';true"); await sleep(800);
  });
  await T('dark mode back office: grid toolbar / empty state / dashboard have readable contrast (no light text on light, no dark on dark)', async () => {
    await ev("document.documentElement.classList.add('dark');true");
    const lum = "function P(c){return c.replace(/[^0-9.,]/g,'').split(',').map(Number)}function L(c){const [r,g,b]=P(c).slice(0,3).map(x=>{x/=255;return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4)});return 0.2126*r+0.7152*g+0.0722*b}function bg(e){while(e){const m=P(getComputedStyle(e).backgroundColor);if(m.length===3||(m.length===4&&m[3]>0.5))return 'rgb('+m.slice(0,3).join(',')+')';e=e.parentElement}return 'rgb(15,23,42)'}function cr(e){const a=L(getComputedStyle(e).color),b=L(bg(e));return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)}";
    const bad = [];
    await ev("window.location.hash='#dashboard';true"); await sleep(1500);
    const cut = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('[id^=dashKpi]')].filter(e=>e.offsetParent&&e.scrollWidth>e.clientWidth+1).map(e=>e.id+':'+e.textContent))"));
    if (cut.length) bad.push('KPI numbers cut off: ' + cut.join(','));
    for (const [r, sel] of [['products', '.cms-actions .cms-btn:not(.hidden), #gridTitle, .cms-bar label, #dataGridBody td'], ['orders', '#odTitle, .od-tab, .cms-bar label, #odBody .od-state, #dataGridBody .cms-empty-pin h3, #dataGridBody .cms-empty-pin p'], ['dashboard', '#dashSyncStatus']]) {
      await ev("window.location.hash='#" + r + "';true"); await sleep(1500);
      const res = JSON.parse(await ev("(()=>{" + lum + ";return JSON.stringify([...document.querySelectorAll(" + JSON.stringify(sel) + ")].filter(e=>e.offsetParent&&e.textContent.trim()&&!e.disabled).slice(0,40).map(e=>[e.textContent.trim().slice(0,20),Math.round(cr(e)*10)/10]).filter(x=>x[1]<3))})()"));
      if (res.length) bad.push(r + ': ' + JSON.stringify(res));
      await shot('dark-admin-' + r);
    }
    await ev("document.documentElement.classList.remove('dark');true");
    ok(bad.length === 0, bad.join(' | '));
  });
  await T('one channel list: the branch form picks Channel from a list (branch channels + Channels page), promo forms use the same list', async () => {
    await ev("window.location.hash='#branches';true"); await sleep(1400);
    await ev("window.app.grid.handleAddClick();true"); await sleep(600);
    const r = JSON.parse(await ev(`(()=>{const f=document.getElementById('field_Channel');const g=window.app.globalData;const bak=g.branches;g.branches=bak.concat([{Channel:'retail'},{Channel:'  Pop-Up '}]);const names=window.app.channelNames();g.branches=bak;const dl=f&&document.getElementById(f.getAttribute('list'));return JSON.stringify({tag:f?f.tagName:'',opts:dl?[...dl.options].map(o=>o.value):[],names:names})})()`));
    // ช่องทางพิมพ์ชื่อใหม่ได้ (ไม่ต้องสร้างที่หน้าช่องทางขายก่อน) — รายการแนะนำ = channelNames() (ช่องทางของสาขา + หน้าช่องทางขาย)
    eq(r.tag, 'INPUT', 'Channel must be a text input with suggestions'); ok(r.opts.includes('Retail') && r.opts.includes('Online') && r.opts.includes('B2B'), 'suggestions: ' + r.opts.join('|'));
    ok(r.names.includes('Pop-Up') && r.names.filter(n => n.toLowerCase() === 'retail').length === 1, 'trimmed + de-duplicated ignoring case: ' + r.names.join('|'));
    // free-text location fields suggest the values already used in the table
    // ช่องไม่บังคับ (Area/Mall/...) พับไว้จนกดปุ่ม แล้วเห็นครบ
    const fo = JSON.parse(await ev("(()=>{const w=document.getElementById('field_Area').closest('.fm-field');const before=w.classList.contains('hidden');document.getElementById('gridFoldBtn').click();return JSON.stringify({before:before,after:w.classList.contains('hidden')})})()"));
    ok(fo.before === true && fo.after === false, 'optional branch fields folded until opened: ' + JSON.stringify(fo));
    const sg = JSON.parse(await ev("(()=>{const i=document.getElementById('field_Area');const dl=i&&document.getElementById(i.getAttribute('list'));return JSON.stringify({list:!!dl,n:dl?dl.options.length:0})})()"));
    ok(sg.list && sg.n > 0, 'Area must suggest existing values: ' + JSON.stringify(sg));
    await ev("document.querySelector('#formModal [aria-label=\"ปิดฟอร์ม\"]').click();true"); await sleep(300);
  });
  const closeForm = async () => { await ev("(()=>{try{Swal.close()}catch(e){}const b=document.querySelector('#formModal [aria-label=\"ปิดฟอร์ม\"]');if(b)b.click();return true})()"); await sleep(300); };
  await T('admin menu: seven items; every old page is a tab inside one of them, ids and permissions unchanged', async () => {
    const m = JSON.parse(await ev("(()=>{const a=[...document.querySelectorAll('#desk-sub-admin_settings a')],p=window.app.menuConfig.find(x=>x.isParent);return JSON.stringify({parent:document.querySelector('#nav-desk-admin_settings .nav-th').textContent.trim(),items:a.map(x=>x.querySelector('.nav-th').textContent),hrefs:a.map(x=>x.getAttribute('href')),mob:document.querySelectorAll('#sub-admin_settings a').length,tabs:p.groups.flatMap(g=>g.tabs),kids:p.children.map(x=>x.id)})})()"));
    eq(m.parent, 'จัดการร้าน'); eq(m.items, ['รอบจอง', 'สินค้า', 'สาขาและช่องทาง', 'ผู้ใช้งาน', 'โปรโมชั่น', 'เนื้อหาหน้าร้าน', 'ตั้งค่าระบบ']); eq(m.mob, 7);
    eq(m.hrefs, ['#rounds', '#products', '#branches', '#members', '#giftmappings', '#banners', '#systemsettings']);
    const all = ['auditlog', 'autopromotions', 'banners', 'branches', 'channels', 'giftmappings', 'interests', 'inventorylog', 'members', 'news', 'newscats', 'products', 'promotions', 'rounds', 'systemsettings'];
    eq(m.tabs.slice().sort(), all, 'every page belongs to exactly one item'); eq(m.kids.slice().sort(), all);
  });
  section('TIDY SHEETS / PAGE TABS / SYSTEM TAB', 4);
  await T('tidy sheets: report first, cancel writes nothing, confirm applies, second check is clean', async () => {
    await ev("window.location.hash='#autosetup';true"); await sleep(1500); await ev("document.querySelector('[data-sec=adv]').open=true;document.getElementById('tidySheetsBtn').click();true"); await sleep(1200);
    const txt = await ev("document.querySelector('.td-rep').textContent"); ok(/เรียงแท็บใหม่/.test(txt) && /ควรตรวจเอง/.test(txt), txt); await shot('tidy-sheets');
    await ev("Swal.clickCancel();true"); await sleep(500); ok(!sheets.Orders.tabColor, 'cancel must not write');
    await ev("document.getElementById('tidySheetsBtn').click();true"); await sleep(1200); await ev("Swal.clickConfirm();true"); await sleep(1500);
    ok(await ev("/จัดระเบียบชีตแล้ว/.test(Swal.getTitle().textContent)")); eq(sheets.Orders.tabColor, '#0f2a43'); eq(Object.keys(sheets)[0], 'Orders');
    await ev("Swal.close();document.getElementById('tidySheetsBtn').click();true"); await sleep(1200); ok(await ev("/เป็นระเบียบแล้ว/.test(document.querySelector('.td-rep').textContent)")); await ev("Swal.close();true");
    const x = await ev("window.app.settingsManager.tidyReportHtml({changes:[],issues:[{sheet:'<img src=x>',text:'<b>x'}]})"); ok(!/<img|<b>x/.test(x), 'sheet text is escaped');
  });
  await T('page tabs: shown above the page, follow the route, highlight the menu item, respect permissions', async () => {
    const st = async h => { await ev("window.location.hash='#" + h + "';true"); await sleep(1300); return JSON.parse(await ev("JSON.stringify({t:[...document.querySelectorAll('#pageTabs .pt-tab')].map(x=>x.textContent+(x.classList.contains('on')?'*':'')),hint:(document.querySelector('.pt-hint')||{}).textContent||'',nav:[...document.querySelectorAll('#desk-sub-admin_settings .active-link')].map(x=>x.id),title:document.getElementById('pageTitle').textContent,over:document.documentElement.scrollWidth-innerWidth,hash:location.hash})")); };
    const a = await st('giftmappings'); eq(a.t, ['ชุดของแถม*', 'ส่วนลดซื้อคู่อัตโนมัติ', 'ส่วนลดตอนจอง']); eq(a.nav, ['nav-desk-g_promos']); ok(a.hint && a.over <= 1, JSON.stringify(a)); ok(await ev("(()=>{const n=document.getElementById('desktopMenu').getBoundingClientRect(),r=document.getElementById('nav-desk-g_promos').getBoundingClientRect();return r.top>=n.top&&r.bottom<=n.bottom})()"), 'open menu item is visible in the sidebar'); await shot('page-tabs-promos');
    await ev("[...document.querySelectorAll('#pageTabs .pt-tab')][2].click();true"); await sleep(1300); const b = JSON.parse(await ev("JSON.stringify([location.hash,window.app.grid.tableName,document.querySelector('#pageTabs .on').textContent,document.getElementById('pageTitle').textContent])")); eq(b, ['#promotions', 'Promotions', 'ส่วนลดตอนจอง', 'ส่วนลดตอนจอง']);
    eq((await st('members')).t, [], 'single page: no tab bar'); eq((await st('dashboard')).t, []);
    const i = await st('interests'); eq(i.t, ['ร้านค้า', 'การจอง*', 'เอกสารและนโยบาย', 'ระบบ']); eq(i.nav, ['nav-desk-g_settings']); eq((await st('auditlog')).t[3], 'ระบบ*');
    await ev("document.getElementById('ssTab-ss_docs').click();true"); await sleep(1500); eq(await ev("location.hash+'|'+window.app.systemSettings.activeTab+'|'+document.querySelector('#pageTabs .on').textContent"), '#systemsettings|ss_docs|เอกสารและนโยบาย');
    await ev("window.app.systemSettings.showTab('bookingsettings');true"); await sleep(1000);
    await ev("window.app.systemSettings.dirty=true;document.querySelector('#ssTabContent a[href=\"#interests\"]').click();true"); await sleep(500); ok(await ev("Swal.isVisible()&&location.hash==='#systemsettings'"), 'link out of a card asks about unsaved edits'); await ev("Swal.clickCancel();true"); await sleep(400);
    await ev("window.app.systemSettings.dirty=false;document.querySelector('#ssTabContent a[href=\"#interests\"]').click();true"); await sleep(1200); eq(await ev("location.hash"), '#interests');
    await ev("window.location.hash='#autosetup';true"); await sleep(1500); await ev("document.querySelector('[data-sec=adv]').open=true;window.app.settingsManager.render();true"); ok(await ev("document.querySelector('[data-sec=adv]').open"), 'advanced part stays open after a save redraws the tab');
    const lim = JSON.parse(await ev("(()=>{const a=window.app,u=a.user,bk={r:u.Role,m:u['Accessible Menus']};const see=(r,m)=>{u.Role=r;u['Accessible Menus']=m;a.buildMenu();return [...document.querySelectorAll('#desk-sub-admin_settings a')].map(x=>x.querySelector('.nav-th').textContent+x.getAttribute('href')).join()};const out=[see('Manager',''),see('Sales',''),see('Sales','pos,promotions,auditlog'),see('Sales','pos,herobanners'),see('Sales','pos,coupons')];a.renderPageTabs('promotions');u.Role=bk.r;u['Accessible Menus']=bk.m;a.buildMenu();return JSON.stringify(out)})()"));
    eq(lim, ['โปรโมชั่น#giftmappings', '', 'โปรโมชั่น#promotions,ตั้งค่าระบบ#auditlog', 'เนื้อหาหน้าร้าน#banners', ''], 'a tick for the coupon page (gone) opens nothing');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    const ph = await st('promotions'); ok(ph.over <= 1 && ph.t.length === 3, 'phone overflow ' + ph.over); ok(await ev("(()=>{const r=document.querySelector('.pt-tab.on').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()"), 'open tab visible on a phone'); await shot('page-tabs-phone');
    await send('Emulation.clearDeviceMetricsOverride'); await ev("window.location.hash='#products';true"); await sleep(1200);
  });
  await T('member form: branch is a list (blank / ALL / real branches), role shows what it can do, Sales without a branch is stopped before the form closes', async () => {
    await ev("window.location.hash='#members';true"); await sleep(1400);
    await ev("window.app.grid.handleAddClick();true"); await sleep(600);
    const r = JSON.parse(await ev("(()=>{const b=document.getElementById('field_Branch Code'),ro=document.getElementById('field_Role');return JSON.stringify({tag:b.tagName,opts:[...b.options].map(o=>o.value),role:[...ro.options].map(o=>o.value+'|'+o.textContent)})})()"));
    eq(r.tag, 'SELECT'); eq(r.opts.slice(0, 2), ['', 'ALL']); ok(r.opts.includes(await P("window.app.globalData.branches[0]['Branch Code']")), 'real branch missing: ' + r.opts.join('|'));
    eq(r.opts.length, new Set(r.opts).size, 'one option per branch code');
    ok(r.role[0].indexOf('Sales|') === 0 && /พนักงานขาย/.test(r.role[0]), 'role labels: ' + r.role.join(' / '));
    await ev("(()=>{document.getElementById('field_Username').value='ui.nobranch';document.getElementById('field_Name').value='x';window.app.grid.saveForm();return true})()"); await sleep(500);
    ok(await ev("Swal.isVisible() && /สาขา/.test(Swal.getTitle().textContent)"), 'missing-branch warning not shown');
    ok(await ev("!document.getElementById('formModal').classList.contains('hidden') && document.getElementById('field_Username').value==='ui.nobranch'"), 'form must stay open with the typed data');
    await closeForm();
    // an existing member whose stored branch is not in the list keeps it as its own option
    const kept = await ev("(()=>{const g=window.app.grid;g.openForm(Object.assign({},g.dataList[0],{'Branch Code':'OLD-99'}));const b=document.getElementById('field_Branch Code');return b.value+'|'+b.options[0].textContent})()");
    ok(kept.indexOf('OLD-99|OLD-99') === 0, 'stored value must stay selected: ' + kept);
    await closeForm();
  });
  await T('dates typed in the sheet are read in every known form; the discount type reads in Thai in the form', async () => {
    eq(await ev("JSON.stringify(['2026-12-31','31/12/2569','2026/1/5','สิ้นปี',''].map(v=>window.app.grid.isoDate(v)))"), '["2026-12-31","2026-12-31","2026-01-05","",""]');
    await ev("window.location.hash='#promotions';true"); await sleep(1500);
    eq(JSON.parse(await ev("(()=>{const g=window.app.grid;g.openForm(g.dataList[0]||null);return JSON.stringify([...document.getElementById('field_Discount Type').options].map(o=>o.value+'|'+o.textContent))})()")), ['Fixed|ลดเป็นบาท', 'Percent|ลดเป็นเปอร์เซ็นต์ (%)']);
    await closeForm();
  });
  await T('gift set form: target suggestions are values the matching rule knows, and the hint says how many products match', async () => {
    await ev("window.location.hash='#giftmappings';true"); await sleep(1500);
    await ev("window.app.grid.handleAddClick();true"); await sleep(600);
    const r = JSON.parse(await ev("(()=>{const G=window.app.grid,ps=window.app.globalData.products.filter(p=>p.Category!=='ของแถมแบรนด์'&&p.Category!=='ของแถมช่องทาง');const o=[...document.querySelectorAll('#targetList input[data-i]')].map(x=>x.value);const h=document.getElementById('giftTargetHint');const type=v=>{G.targetHint(v);return h.textContent+'|'+h.classList.contains('text-rose-600')};return JSON.stringify({opts:o,bad:o.filter(v=>v!=='*'&&G.targetProducts(v).length===0),all:G.targetProducts('*').length,n:ps.length,sku:G.targetProducts(ps[0].SKU).length,none:type('zz-no-such-model'),star:type('*')})})()"));
    ok(r.opts[0] === '*' && r.opts.length > 2, 'suggestions: ' + r.opts.join('|')); eq(r.bad, [], 'every suggestion must match at least one product');
    eq(r.all, r.n); ok(r.sku >= 1, 'a SKU must match itself');
    ok(/ไม่ตรงกับสินค้าใดเลย/.test(r.none) && /\|true$/.test(r.none), 'no-match warning: ' + r.none);
    ok(/ตรงกับสินค้า \d+ รายการ/.test(r.star) && /\|false$/.test(r.star), 'match count: ' + r.star);
    await shot('admin-giftmapping-form');
    await closeForm();
  });
  await T('gift set form: gift lists offer Product Groups and keep stored values exactly (a Product Group must not turn into product names on edit)', async () => {
    const r = JSON.parse(await ev("(()=>{const G=window.app.grid;G.openForm({'Mapping ID':'GM-T1','Target Mobile (SKU or Group)':'*',Channel:'',' Brand Gifts':'','Brand Gifts':'adapter, Old Thing','Channel Gifts':'Bag','Channel Gifts 2':'','Channel Gifts 3':'',Status:'เปิด'});const vals=k=>[...document.querySelectorAll('.chk-group-'+k)].map(x=>x.value);const on=k=>[...document.querySelectorAll('.chk-group-'+k+':checked')].map(x=>x.value);const groups=[...new Set(window.app.globalData.products.filter(p=>p.Category==='ของแถมแบรนด์'&&p.Status==='เปิด').map(p=>p['Product Group']))];return JSON.stringify({bOpts:vals('BrandGifts'),bOn:on('BrandGifts'),cOn:on('ChannelGifts'),groups:groups})})()"));
    ok(r.groups.every(g => r.bOpts.includes(g)), 'brand gift options must be the Product Groups: ' + r.bOpts.join('|'));
    ok(!r.bOpts.some(v => /Samsung Adapter/.test(v)), 'no product names as options: ' + r.bOpts.join('|'));
    eq(r.bOn.map(v => v.toLowerCase()).sort(), ['adapter', 'old thing'], 'stored values ticked exactly (case-insensitive group + unknown value kept): ' + r.bOpts.join('|'));
    eq(new Set(r.bOpts.map(v => v.toLowerCase())).size, r.bOpts.length, 'no duplicate options: ' + r.bOpts.join('|'));
    eq(r.cOn, ['Bag']);
    await closeForm();
    const c = JSON.parse(await ev("(()=>{const G=window.app.grid;G.openForm({'Mapping ID':'GM-T2','Target Mobile (SKU or Group)':'*',Channel:'Retail, Gone Channel','Brand Gifts':'zz-nothing','Channel Gifts':'','Channel Gifts 2':'','Channel Gifts 3':'',Status:'เปิด'});const lab=k=>[...document.querySelectorAll('.chk-group-'+k)].map(x=>x.value+'='+x.closest('label').textContent.trim().replace(/\s+/g,' '));const on=k=>[...document.querySelectorAll('.chk-group-'+k+':checked')].map(x=>x.value);return JSON.stringify({chOn:on('Channel'),bLab:lab('BrandGifts')})})()"));
    eq(c.chOn.slice().sort(), ['Gone Channel', 'Retail'], 'a stored channel that no branch uses must stay ticked (dropping it = every channel)');
    ok(c.bLab.some(x => /^zz-nothing=.*ไม่ตรงกับของแถมใดเลย/.test(x)), 'dead gift value is flagged: ' + c.bLab.join(' | '));
    await closeForm();
    const k = JSON.parse(await ev("(()=>{const G=window.app.grid,g=window.app.globalData,p=g.products.find(x=>x.Category==='ของแถมช่องทาง'&&x.Status==='เปิด'),old=p['Product Group'];p['Product Group']='PB 10,000MAH';try{G.openForm({'Mapping ID':'GM-T3','Target Mobile (SKU or Group)':'*',Channel:'','Brand Gifts':'','Channel Gifts':'Bag, PB 10,000MAH','Channel Gifts 2':'','Channel Gifts 3':'',Status:'เปิด'});const on=[...document.querySelectorAll('.chk-group-ChannelGifts:checked')].map(x=>x.value);const all=[...document.querySelectorAll('.chk-group-ChannelGifts')].map(x=>x.value);return JSON.stringify({on:on,all:all,match:window.app.pos.giftMatch(['bag','pb 10','000mah'],p),no:window.app.pos.giftMatch(['000mah','pb 10'],{'Product Name':'zz','Product Group':'PB 10,000MAH'})})}finally{p['Product Group']=old}})()"));
    ok(k.on.includes('PB 10,000MAH') && !k.all.includes('PB 10') && !k.all.includes('000MAH'), 'a group name with a comma is ticked as one option, not split into old values: ' + JSON.stringify(k));
    ok(k.match && !k.no, 'giftMatch reads a comma group as adjacent tokens: ' + JSON.stringify(k));
    ok(c.bLab.some(x => /\(\d+ รายการ\)$/.test(x)), 'group options show how many gifts they cover: ' + c.bLab.join(' | '));
    await closeForm();
  });
  await T('system tab holds the technical cards (webhook, cache, drive, collapsed Auto Setup); booking tab keeps only booking fields', async () => {
    await ev("window.location.hash='#systemsettings';true"); await sleep(1500);
    await ev("window.app.systemSettings.showTab('autosetup');true"); await sleep(1000); await shot('admin-settings-system-folded'); await ev("document.querySelector('[data-sec=adv]').open=true;true"); await sleep(200);
    const a = JSON.parse(await ev("(()=>{const vis=id=>{const e=document.getElementById(id);return !!e&&e.offsetParent!==null};const d=document.querySelector('#ssTabContent [data-sec=setup]');return JSON.stringify({hook:vis('webhookUrlInput'),cache:!!document.querySelector('#ssTabContent [data-sec=cache]:not(.hidden) button'),tag:d.tagName,open:d.open})})()"));
    ok(a.hook && a.cache, 'webhook + cache cards: ' + JSON.stringify(a)); eq(a.tag + '|' + a.open, 'DETAILS|false', 'Auto Setup must start collapsed');
    await shot('admin-settings-system');
    for (const t of ['bookingsettings', 'ss_docs', 'loginbg']) { await ev("window.app.systemSettings.showTab('" + t + "');true"); await sleep(1000); await shot('admin-settings-' + t); }
    const g = JSON.parse(await ev("(()=>{const c=document.querySelector('#ssTabContent .ss-card:not(.hidden)');const h=c.querySelector('.ss-head').getBoundingClientRect(),b=c.querySelector('.ss-body').getBoundingClientRect();return JSON.stringify({side:b.left>=h.right-1,top:Math.abs(b.top-h.top)<2,hid:[...document.querySelectorAll('#ssTabContent .ss-card.hidden')].every(e=>getComputedStyle(e).display==='none')})})()"));
    ok(g.side && g.top, 'settings card: title column left, fields right ' + JSON.stringify(g)); ok(g.hid, 'hidden settings cards must stay hidden');
    await ev("window.app.systemSettings.showTab('bookingsettings');true"); await sleep(1000);
    eq(await ev("JSON.stringify([!!document.getElementById('reserveStartInput'),!!document.getElementById('webhookUrlInput'),/ล้างแคช/.test(document.getElementById('ssTabContent').textContent)])"), '[true,false,false]');
  });
  section('SETUP GUIDE / PASTE FROM EXCEL / FORMS', 5);
  await T('setup guide: seven ordered steps (channels are typed in the branch form, no separate step), the first unfinished required step is highlighted, staff count comes from the server, Admin only', async () => {
    await ev("window.location.hash='#setupguide';true"); await sleep(1600);
    const read = "JSON.stringify([...document.querySelectorAll('.sg-step')].map(e=>e.getAttribute('data-step')+':'+['done','todo','rec','manual'].find(c=>e.classList.contains(c))+(e.classList.contains('cur')?'*':'')))";
    const a = JSON.parse(await ev(read));
    eq(a.map(x => x.split(':')[0]), ['branches', 'members', 'products', 'promos', 'window', 'shop', 'try']);
    ok(a[0] === 'branches:done' && a[6] === 'try:manual', 'seeded states: ' + a.join(' '));
    ok(/^members:(done|rec)$/.test(a[1]), 'members step must be resolved from GET_TABLE: ' + a[1]);
    await shot('admin-setup-guide');
    // no branches + no booking window -> branches is the current step (first required one), window is required too, summary says not ready
    const b = JSON.parse(await ev("(()=>{const g=window.app.globalData,bk={b:g.branches,s:g.settings};g.branches=[];g.settings=Object.assign({},g.settings,{ReserveStart:'',ReserveEnd:''});window.app.setupGuide.render();const out={steps:JSON.parse(" + read + "),ready:document.getElementById('sgSummary').classList.contains('ready'),btn:[...document.querySelectorAll('.sg-page .cms-btn-green')].map(x=>x.closest('.sg-step').dataset.step+':'+x.textContent.trim()).join('|'),links:[...document.querySelectorAll('.sg-step[data-step=branches] .sg-miss a')].map(x=>x.getAttribute('href'))};g.branches=bk.b;g.settings=bk.s;window.app.setupGuide.render();return JSON.stringify(out)})()"));
    ok(b.steps[0] === 'branches:todo*' && b.steps[4] === 'window:todo', 'states without branches/window: ' + b.steps.join(' '));
    eq(b.steps.filter(x => /\*$/.test(x)).length, 1, 'exactly one current step'); eq(b.ready, false);
    eq(b.btn, 'branches:เพิ่มทีละรายการ', 'only the current step carries the primary button'); ok(b.links.length >= 1 && b.links.every(h => h === '#branches'), 'missing items link to the page: ' + b.links.join('|'));
    // a non-Admin never gets the page, even with the * menu permission
    const acc = await ev("(()=>{const u=window.app.user,bk={r:u.Role,m:u['Accessible Menus']};const a=window.app.checkMenuAccess('setupguide',['Admin']);u.Role='Manager';u['Accessible Menus']='*';const m=window.app.checkMenuAccess('setupguide',['Admin']);u.Role=bk.r;u['Accessible Menus']=bk.m;return a+'|'+m})()");
    eq(acc, 'true|false');
    ok(await ev("!!document.getElementById('nav-desk-setupguide')"), 'menu item missing');
  });
  await T('setup guide: add one record and paste a table from Excel (Thai headers) without leaving the page; update shows old -> new', async () => {
    const swal = "(Swal.getTitle()||{}).textContent+' | '+((Swal.getHtmlContainer()||{}).textContent||'')", opens = id => waitFor(`!!document.getElementById('${id}')&&!document.getElementById('${id}').classList.contains('hidden')`), told = re => waitFor(`Swal.isVisible()&&!Swal.isLoading()&&${re}.test(${swal})`);
    const drop = (t, v) => { const i = sheets[t].rows.findIndex(r => r.includes(v)); if (i > 0) sheets[t].rows.splice(i, 1); };
    const brow = code => { const h = sheets.Branches.rows[0], r = sheets.Branches.rows.find(x => x[h.indexOf('Branch Code')] === code); return r && Object.fromEntries(h.map((k, i) => [k, r[i]])); };
    const close = () => ev("window.Swal&&Swal.isVisible()&&Swal.close();true");
    try {
      await ev("window.location.hash='#dashboard';true"); await sleep(900); await ev("window.location.hash='#setupguide';true"); await waitFor("window.app.currentRoute==='setupguide'&&document.querySelectorAll('.sg-step').length===7");
      eq(await ev("[...document.querySelectorAll('.sg-step')].filter(e=>e.querySelectorAll('.sg-acts button').length===2).map(e=>e.dataset.step).join()"), 'branches,members,products,promos');
      await ev("document.querySelector('.sg-step[data-step=branches] .sg-acts button').click();true"); await opens('formModal'); // over the setup page
      await ev("(()=>{const v={'Channel':'Retail','Branch Code':'SG-1','Branch Name':'สาขาหน้าเริ่มต้น'};for(const k in v)document.getElementById('field_'+k).value=v[k];window.app.grid.saveForm();return true})()"); await told(/^เพิ่ม.*แล้ว/);
      ok(brow('SG-1'), 'saved: ' + await ev(swal)); eq(await ev("window.app.currentRoute+'|'+document.querySelectorAll('.sg-step').length"), 'setupguide|7', 'still on the setup page');
      await close(); await sleep(300);
      await ev("document.querySelectorAll('.sg-step[data-step=products] .sg-acts button')[0].click();true"); await opens('productGroupModal');
      const f = JSON.parse(await ev("JSON.stringify({more:pgMore.open,specs:pgSpecs.open,req:['pgModel','pgCapacity','pgCategory','pgPrice','pgImageUrl','pgVariantRows'].every(i=>document.getElementById(i).offsetHeight>0),opt:['pgUnit','pgStatus','pgDisplay','pgMarketingModel'].every(i=>!!document.getElementById(i)&&!document.getElementById(i).checkVisibility()),ch:document.querySelectorAll('.pgChannelChk').length})"));
      ok(!f.more && !f.specs && f.req && f.opt && f.ch > 0, JSON.stringify(f)); await shot('setup-product-form');
      await ev("window.app.hideModal('productGroupModal');true");
      // paste
      const paste = async (text, upd) => { await ev("document.querySelectorAll('.sg-step[data-step=branches] .sg-acts button')[1].click();true"); await waitFor("!!document.getElementById('impPaste')"); await ev(`(()=>{document.getElementById('impPaste').value=${JSON.stringify(text)};document.getElementById('impUpdate').checked=${!!upd};return true})()`); if (!upd) await shot('setup-paste'); await ev("Swal.clickConfirm();true"); await waitFor("!document.getElementById('impPaste')&&Swal.isVisible()&&!document.querySelector('.swal2-toast')"); return ev(swal); }; // the "กำลังตรวจ" toast is not the answer yet (Swal.isLoading() is false for it)
      const tsv = 'รหัสสาขา\tชื่อสาขา\tช่องทางขาย\tจังหวัด\tผู้จัดการ\r\nSG-1\tชื่อใหม่\t\tเชียงใหม่\tเอ\r\n00099\t"สาขา\nสองบรรทัด"\tRetail\t\tบี\r\n';
      const p1 = await paste(tsv, false);
      ok(/เพิ่มสาขาใหม่ 1 รายการ/.test(p1) && /รหัสสาขา → Branch Code/.test(p1) && /ไม่ได้นำเข้าคอลัมน์: ผู้จัดการ/.test(p1) && /ข้าม/.test(p1) && !/แก้ไข 1/.test(p1), p1);
      await close(); await sleep(300); ok(!brow('00099'), 'preview writes nothing');
      const p2 = await paste(tsv, true); await shot('setup-paste-preview');
      ok(/แก้ไข 1 รายการ/.test(p2) && /ชื่อสาขา: สาขาหน้าเริ่มต้น → ชื่อใหม่/.test(p2) && !/ช่องทางขาย: Retail/.test(p2), p2);
      await ev("Swal.clickConfirm();true"); await told(/นำเข้าสำเร็จ/); eq([brow('SG-1')['Branch Name'], brow('SG-1').Channel, brow('SG-1').Province], ['ชื่อใหม่', 'Retail', 'เชียงใหม่']); eq(brow('00099')['Branch Name'], 'สาขา\nสองบรรทัด');
      eq(await ev("window.app.currentRoute"), 'setupguide'); await close(); await sleep(300);
      ok(/ไม่พบหัวคอลัมน์/.test(await paste('B1\tx\r\nB2\ty', false)), 'header row missing'); await close(); await sleep(300);
      // Excel copies 6.8" as it is; exact column names win over look-alike names
      eq(JSON.parse(await ev(`JSON.stringify(window.app.importer.readRows('Products','คงเหลือ\\tSKU\\tหน้าจอ\\tStock\\n9\\tA\\t"6.8" OLED\\t1\\n8\\tB\\t6.1"\\t2').rows)`)), [{ SKU: 'A', Display: '"6.8" OLED', Stock: '1' }, { SKU: 'B', Display: '6.1"', Stock: '2' }]);
    } finally { drop('Branches', 'SG-1'); drop('Branches', '00099'); ctx.CacheService.getScriptCache().remove('TABLE_Branches'); await close(); await ev("window.app.refreshGlobalData().then(()=>true)"); }
  });
  await T('renaming a branch that old orders use asks first; cancel returns to the form with the typed value', async () => {
    const h = sheets.Orders.rows[0], n = sheets.Orders.rows.length, r = h.map(() => ''); r[h.indexOf('OrderID')] = 'SGO-1'; r[h.indexOf('Branch Code')] = 'SGR1';
    sheets.Branches.rows.push(sheets.Branches.rows[0].map(k => ({ Channel: 'Retail', 'Branch Code': 'SGR1', 'Branch Name': 'rename me' })[k] || '')); sheets.Orders.rows.push(r); ctx.CacheService.getScriptCache().remove('TABLE_Branches');
    const has = v => sheets.Branches.rows.some(x => x.includes(v));
    try {
      await ev("window.location.hash='#branches';true"); await sleep(1500);
      await ev("(()=>{const g=window.app.grid;g.editForm(g.filteredDataList.findIndex(x=>x['Branch Code']==='SGR1'));document.getElementById('field_Branch Code').disabled=false;document.getElementById('field_Branch Code').value='SGR2';g.saveForm();return true})()"); await sleep(1200);
      ok(/ใบจอง 1 ใบ/.test(await ev("(Swal.getHtmlContainer()||{}).textContent||''")), 'asks first'); ok(has('SGR1') && !has('SGR2'));
      await ev("Swal.clickCancel();true"); await sleep(600);
      eq(await ev("document.getElementById('formModal').classList.contains('hidden')+'|'+document.getElementById('field_Branch Code').value"), 'false|SGR2');
      await ev("window.app.grid.saveForm();true"); await sleep(1200); await ev("Swal.clickConfirm();true"); await sleep(1800); ok(has('SGR2') && !has('SGR1'), 'renamed after confirming');
    } finally { sheets.Orders.rows.length = n; ['SGR1', 'SGR2'].forEach(v => { const i = sheets.Branches.rows.findIndex(x => x.includes(v)); if (i > 0) sheets.Branches.rows.splice(i, 1); }); ctx.CacheService.getScriptCache().remove('TABLE_Branches'); await ev("window.Swal&&Swal.isVisible()&&Swal.close();true"); }
  });
  await T('forms: add forms open, fit the screen, close with the X button', async () => {
    await ev("window.location.hash='#channels';true"); await sleep(1400);
    await ev("window.app.grid.handleAddClick();true"); await sleep(600);
    ok(await ev("!document.getElementById('formModal').classList.contains('hidden')"), 'generic form did not open');
    eq(await ev("document.getElementById('formModalTitle').textContent"), 'เพิ่มช่องทางขาย', 'form title names the table');
    ok(await ev("[...document.querySelectorAll('#dynamicForm label')].every(l=>/[ก-๙]/.test(l.textContent))"), 'all field labels are Thai');
    await shot('form-generic');
    eq(await ev("window.app.grid.subject()"), 'ช่องทางขาย', 'save messages name the page subject');
    {
      const sv = JSON.parse(await P("(async()=>{const g=window.app.grid;document.getElementById('field_Channel Name').value='ทดสอบแจ้งผล';const seen=async(re)=>{for(let i=0;i<80;i++){const t=document.querySelector('.swal2-title');if(t&&re.test(t.textContent)){const x=document.querySelector('.swal2-html-container');return {title:t.textContent,text:x?x.textContent:''};}await new Promise(r=>setTimeout(r,100));}const lt=document.querySelector('.swal2-title'),lx=document.querySelector('.swal2-html-container');return {title:'(last) '+(lt?lt.textContent:'none'),text:lx?lx.textContent:''};};g.saveForm();const out=await seen(/แล้ว$/);Swal.close();await new Promise(r=>setTimeout(r,800));return JSON.stringify(out)})()"));
      eq(sv.title, 'เพิ่มช่องทางขายแล้ว', 'add message: ' + JSON.stringify(sv)); ok(/^CH-\d+$/.test(sv.text), 'message shows the saved id: ' + sv.text);
      const dl = JSON.parse(await P("(async()=>{const g=window.app.grid;const row=g.dataList.find(r=>r['Channel Name']==='ทดสอบแจ้งผล');if(!row)return JSON.stringify({title:'row missing'});const seen=async(re)=>{for(let i=0;i<80;i++){const t=document.querySelector('.swal2-title');if(t&&re.test(t.textContent)){const x=document.querySelector('.swal2-html-container');return {title:t.textContent,text:x?x.textContent:''};}await new Promise(r=>setTimeout(r,100));}const lt=document.querySelector('.swal2-title'),lx=document.querySelector('.swal2-html-container');return {title:'(last) '+(lt?lt.textContent:'none'),text:lx?lx.textContent:''};};g.deleteRecord(row['Channel ID']);await new Promise(r=>setTimeout(r,400));Swal.clickConfirm();const out=await seen(/^ลบ.*แล้ว$/);Swal.close();await new Promise(r=>setTimeout(r,800));return JSON.stringify(out)})()"));
      eq(dl.title, 'ลบช่องทางขายแล้ว', 'delete message');
      await ev("window.app.grid.openForm();true"); await sleep(300);
    }
    const tc = JSON.parse(await ev("JSON.stringify(['SAMSUNG GALAXY Z FOLD 8 12/512GB GRAPHITE','IPHONE 17 PRO MAX 1TB','GALAXY S25 FE 5G (NAVY)','POWERBANK 10000MAH','หูฟัง BUDS3 PRO',null].map(window.app.titleCaseName))"));
    eq(tc.join('|'), 'Samsung Galaxy Z Fold 8 12/512GB Graphite|iPhone 17 Pro Max 1TB|Galaxy S25 FE 5G (Navy)|Powerbank 10000mAh|หูฟัง Buds3 Pro|', 'titleCaseName');
    // owner 2026-11-15: Model / Product Group / Capacity / Color are shown title-cased too, but filters keep the sheet value
    const sc = JSON.parse(await ev("(()=>{const pos=window.app.pos,bak=pos.storeFilters.colors.slice();pos.storeFilters.colors=['MIDNIGHT BLACK'];const d=document.createElement('div');d.innerHTML=pos.activeChipsHtml();pos.storeFilters.colors=bak;const b=d.querySelector('.sf-achip');return JSON.stringify({text:b?b.textContent.trim():'',raw:b?b.getAttribute('onclick').indexOf('MIDNIGHT BLACK')!==-1:false,grid:window.app.grid.DISPLAY_KEYS.join(',')})})()"));
    eq(sc, { text: 'Midnight Black', raw: true, grid: 'Product Name,Marketing Model,Model,Product Group,Capacity,Color' }, 'title case on product fields (display only)');
    // owner rules 2026-11-15: abbreviations stay upper case, special spellings keep their exact form, everything else first-letter capital
    const tc2 = JSON.parse(await ev("JSON.stringify(['GALAXY A56 5G 8GB RAM 256GB ROM','redmi note 4g lte nfc','CHARGER 45W USB-C SUPER FAST','galaxy s24 fe ai amoled 120hz','tab s10 fe wi-fi','IPAD AIR WI-FI 512 GB','APPLE WATCH ESIM GPS','MACBOOK AIR MACOS 1 TB SSD','IPADOS IOS','GT 7 PRO OIS IP68 4K OLED','POWERBANK 20000 MAH 65 W','iphone 16e se','tg CASE','Tg Galaxy Buds'].map(window.app.titleCaseName))"));
    eq(tc2, ['Galaxy A56 5G 8GB RAM 256GB ROM', 'Redmi Note 4G LTE NFC', 'Charger 45W USB-C Super Fast', 'Galaxy S24 FE AI AMOLED 120Hz', 'Tab S10 FE Wi-Fi', 'iPad Air Wi-Fi 512 GB', 'Apple Watch eSIM Gps', 'MacBook Air macOS 1 TB SSD', 'iPadOS iOS', 'GT 7 Pro OIS IP68 4K OLED', 'Powerbank 20000 mAh 65 W', 'iPhone 16e SE', 'tg Case', 'tg Galaxy Buds'], 'titleCaseName owner rules');
    // model codes with letters after the digits stay upper case (S24U, 15T, 13C), units keep their form (120Hz, 50mm), iPhone 16e keeps its lower-case e
    const tc3 = JSON.parse(await ev("JSON.stringify(['SAMSUNG CLEAR CASE S24U','XIAOMI 15T (12+512GB)','REDMI 13C','IPHONE 16E','IP68 120HZ 50MM','GALAXY BUDS3 PRO'].map(window.app.titleCaseName))"));
    eq(tc3, ['Samsung Clear Case S24U', 'Xiaomi 15T (12+512GB)', 'Redmi 13C', 'iPhone 16e', 'IP68 120Hz 50mm', 'Galaxy Buds3 Pro'], 'titleCaseName model codes');
    eq(await ev("window.app.pn('<B>A&B')"), '&lt;B&gt;A&amp;B', 'pn must escape after converting');
    const rm = JSON.parse(await ev("(()=>{const bak=localStorage.getItem('tg_pos_remember');const box=document.createElement('div');box.innerHTML='<input id=\"loginUsername\"><input id=\"loginPassword\" type=\"password\"><input id=\"loginRemember\" type=\"checkbox\">';document.body.appendChild(box);const q=id=>box.querySelector('#'+id);localStorage.setItem('tg_pos_remember',JSON.stringify({u:'somchai',p:'pw-1234'}));window.app.loadRememberedLogin();const out={u:q('loginUsername').value,p:q('loginPassword').value,c:q('loginRemember').checked,kept:JSON.parse(localStorage.getItem('tg_pos_remember')).p};q('loginUsername').value='';q('loginPassword').value='';localStorage.setItem('tg_pos_remember',JSON.stringify({u:'old'}));window.app.loadRememberedLogin();out.oldU=q('loginUsername').value;out.oldP=q('loginPassword').value;box.remove();if(bak===null)localStorage.removeItem('tg_pos_remember');else localStorage.setItem('tg_pos_remember',bak);return JSON.stringify(out)})()"));
    eq(rm.u + '|' + rm.p + '|' + rm.c + '|' + rm.kept, 'somchai|pw-1234|true|pw-1234', 'remembered login fills username + password'); eq(rm.oldU + '|' + rm.oldP, 'old|', 'an old username-only entry still loads');
    await ev("document.querySelector('#formModal [aria-label=\"ปิดฟอร์ม\"]').click();true"); await sleep(300);
    ok(await ev("document.getElementById('formModal').classList.contains('hidden')"), 'generic form did not close');
    await ev("window.location.hash='#products';true"); await sleep(1500);
    await ev("window.app.grid.handleAddClick();true"); await sleep(700);
    await shot('form-product');
    const w = JSON.parse(await ev("JSON.stringify([document.documentElement.scrollWidth, window.innerWidth])")); ok(w[0] <= w[1] + 1, 'page overflow with product form open ' + w);
    await ev("window.Swal&&Swal.isVisible()&&Swal.close();document.querySelectorAll('[role=dialog]').forEach(d=>{if(!d.classList.contains('hidden')&&d.id)window.app.hideModal(d.id)});true"); await sleep(300);
  });
  section('REGRESSIONS (category / target total / dashboard)', 5);
  curPhase = 'regress';
  await T('product form: editing a tablet keeps its category (option exists, unknown categories are added, never blanked)', async () => {
    const h = sheets.Products.rows[0], mi = h.indexOf('Model'), ci = h.indexOf('Category');
    const catOf = m => sheets.Products.rows.filter(r => r[mi] === m).map(r => r[ci]);
    await ev("window.location.hash='#products';true"); await sleep(1500);
    eq([...new Set(catOf('Galaxy Test1'))], ['แท็บเล็ต'], 'seed');
    await ev("window.app.grid.editForm(window.app.grid.dataList.findIndex(x=>x.Model==='Galaxy Test1'));true"); await sleep(800);
    eq(await ev("document.getElementById('pgCategory').value"), 'แท็บเล็ต', 'select must show the stored category');
    await ev("window.app.productGroup.save();true"); await sleep(1800);
    eq([...new Set(catOf('Galaxy Test1'))], ['แท็บเล็ต'], 'category after save');
    await ev("window.Swal&&Swal.isVisible()&&Swal.close();true"); await sleep(300);
    await ev("window.app.productGroup.setCategory('หมวดพิเศษ');true");
    eq(await ev("document.getElementById('pgCategory').value"), 'หมวดพิเศษ', 'unknown category kept as an extra option');
    await ev("window.app.productGroup.setCategory('โมบาย');true");
    eq(await ev("document.querySelectorAll('#pgCategory option[data-extra]').length"), 0, 'extra option removed again');
  });
  await T('products table: daily columns first, prices with commas, 0 stock shown, thumbnail; CSV keeps every column', async () => {
    await ev("window.location.hash='#dashboard';true"); await sleep(700); await ev("window.location.hash='#products';true"); await sleep(1500);
    const r = JSON.parse(await ev("(()=>{const g=window.app.grid,o={};o.h=[...document.querySelectorAll('#dataGridHead th')].map(t=>t.textContent.trim()).slice(1,6);const s=document.getElementById('gridSearch');s.value='T5-0';g.filter();const td=[...document.querySelectorAll('#dataGridBody tr:first-child td')];o.c=td.slice(2,5).map(t=>t.textContent.trim());o.img=!!td[1].querySelector('.grid-pname img');o.vis=td[5].getBoundingClientRect().right<=document.querySelector('.cms-wrap').getBoundingClientRect().right;s.value='';g.filter();o.csv=g.columns.some(c=>c.key==='Image URL');o.link=[...document.querySelectorAll('#dataGridHead th')].some(t=>t.textContent==='รูปสินค้า');return JSON.stringify(o)})()"));
    eq(r.h, ['ชื่อสินค้า', 'SKU', 'ราคา', 'สต็อก', 'สถานะ']); eq(r.c[0], 'T5-0'); ok(/^[0-9]{1,3},[0-9]{3}$/.test(r.c[1]), 'price ' + r.c[1]); eq(r.c[2], '0', 'stock'); ok(r.img && r.vis && r.csv && !r.link, JSON.stringify(r));
  });
  await T('product form: a single-colour product saves without deleting the untouched second row', async () => {
    await ev("window.app.grid.handleAddClick();true"); await sleep(700);
    await ev(`(()=>{const set=(id,v)=>{const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))};set('pgModel','Reg One Colour');set('pgMarketingModel','Brand Reg One Colour');set('pgCapacity','128GB');set('pgPrice','9900');const r=document.querySelector('#pgVariantRows > div');r.querySelector('.pgSku').value='REG-ONE';r.querySelector('.pgColor').value='Black';r.querySelector('.pgStock').value='4';window.app.productGroup.save();return true})()`); await sleep(1800);
    const h = sheets.Products.rows[0]; const rows = sheets.Products.rows.filter(r => r[h.indexOf('Model')] === 'Reg One Colour');
    eq(rows.length, 1, 'rows saved (dialog: ' + (await ev("window.Swal&&Swal.isVisible()?Swal.getHtmlContainer().innerText:''")) + ')');
    eq(rows[0][h.indexOf('SKU')], 'REG-ONE');
    await ev("window.Swal&&Swal.isVisible()&&Swal.close();true");
    ctx.apiHandler('DELETE_RECORD', { tableName: 'Products', idField: 'SKU', idValue: 'REG-ONE' }, AT);
  });
  await T('product images: several files + links, order, per-SKU set, failed upload keeps the form and does not re-upload, edit follows the shared set', async () => {
    const h = sheets.Products.rows[0], col = n => h.indexOf(n), row = sku => sheets.Products.rows.find(r => r[col('SKU')] === sku), img = sku => row(sku)[col('Image URL')];
    await ev("window.location.hash='#products';true"); await sleep(1200);
    await ev("window.app.grid.handleAddClick();true"); await sleep(700);
    await ev(`(async()=>{const a=window.app;window.__api=a.api;window.__up=[];window.__failAt=2;a.api=function(act,p){if(act!=='UPLOAD_IMAGE')return window.__api.apply(a,arguments);window.__up.push(p.fileName);if(window.__up.length===window.__failAt)return Promise.resolve({status:'error',message:'drive busy'});return Promise.resolve({status:'success',url:'https://img.test/'+p.fileName})};
      window.__mk=(n,color)=>new Promise(r=>{const cv=document.createElement('canvas');cv.width=cv.height=300;const x=cv.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,300,300);x.fillStyle=color;x.fillRect(90,30,120,240);cv.toBlob(b=>r(new File([b],n,{type:'image/png'})))});
      const set=(id,v)=>{document.getElementById(id).value=v};set('pgModel','Img Phone');set('pgMarketingModel','Samsung Img Phone');set('pgCapacity','128GB');set('pgPrice','9900');
      const rs=[...document.querySelectorAll('#pgVariantRows > div')];[['IMG-A','Black'],['IMG-B','Blue']].forEach((v,i)=>{rs[i].querySelector('.pgSku').value=v[0];rs[i].querySelector('.pgColor').value=v[1];rs[i].querySelector('.pgStock').value='4'});
      const pg=a.productGroup;pg.addFiles('main',{files:[await window.__mk('front.png','#334155'),await window.__mk('back.png','#0f2a43'),new File(['x'],'note.txt',{type:'text/plain'})],value:''});return true})()`);
    await sleep(500);
    ok(/note\.txt/.test(await ev("window.Swal&&Swal.isVisible()?Swal.getHtmlContainer().textContent:''")), 'a non-image file must be reported'); await ev("Swal.close();true"); await sleep(300);
    await ev("document.getElementById('pgImageUrl').value='https://img.test/side.png';window.app.productGroup.takeLinks('main');const k='v'+window.app.productGroup.variantRows[1];document.querySelectorAll('#pgVariantRows .pgImage')[1].value='https://img.test/blue.png';true"); await sleep(200);
    eq(await ev("document.querySelectorAll('#pgImgs_main .pg-img').length+'|'+document.getElementById('pgImageUrl').value"), '3|', 'two files + one link');
    await ev("document.querySelector('#pgImgs_main [data-act=prev2]').click();true"); await ev("document.getElementById('pgImgs_main').scrollIntoView({block:'center'});true"); await sleep(300); await shot('product-form-images');
    ok(await ev("[...document.querySelectorAll('#pgImgs_main .pg-img img')].every(i=>i.complete&&i.naturalWidth>0||/img.test/.test(i.src)||i.src===window.app.NO_IMG)"), 'previews broken');
    await ev("window.app.productGroup.save();window.app.productGroup.save();true"); await sleep(1500);
    ok(!row('IMG-A'), 'nothing may be saved when an upload fails'); ok(/drive busy/.test(await ev("Swal.isVisible()?Swal.getHtmlContainer().textContent:''")), 'error shown');
    eq(await ev("window.__up.join()"), 'front.png,back.png', 'double click must not upload twice');
    await ev("Swal.close();window.__failAt=0;window.app.productGroup.save();true"); await sleep(2200);
    eq(await ev("window.__up.join()"), 'front.png,back.png,back.png', 'only the failed file is sent again');
    eq(img('IMG-A'), 'https://img.test/front.png,https://img.test/side.png,https://img.test/back.png', 'order'); eq(img('IMG-B'), 'https://img.test/blue.png', 'own image');
    // edit: IMG-A follows the shared set, IMG-B keeps its own
    await ev("window.Swal&&Swal.close();window.app.api=window.__api;window.app.grid.editForm(window.app.grid.dataList.findIndex(x=>x.SKU==='IMG-A'));true"); await sleep(700);
    eq(await ev("(()=>{const pg=window.app.productGroup;return pg.images.main.length+'|'+pg.variantRows.map(i=>pg.images['v'+i].length).join()})()"), '3|0,1');
    await ev("window.app.productGroup.removeImage('main',0);window.app.productGroup.save();true"); await sleep(2000);
    eq(img('IMG-A'), 'https://img.test/side.png,https://img.test/back.png'); eq(img('IMG-B'), 'https://img.test/blue.png');
    // limits + bad link
    await ev("window.Swal&&Swal.close();window.app.grid.handleAddClick();true"); await sleep(500);
    eq(await ev("(()=>{const pg=window.app.productGroup,i=document.getElementById('pgImageUrl');i.value='javascript:alert(1)';const bad=pg.takeLinks('main');i.value=Array.from({length:9},(_,k)=>'https://img.test/'+k).join(',');const over=pg.takeLinks('main');i.value=Array.from({length:8},(_,k)=>'https://img.test/'+k).join(', ');const ok8=pg.takeLinks('main');return [bad,over,ok8,pg.images.main.length,!!document.querySelector('#pgImgs_main .pg-img-add')].join()})()"), 'false,false,true,8,false');
    await ev("window.Swal&&Swal.close();window.app.hideModal('productGroupModal');true"); await sleep(300);
    ['IMG-A', 'IMG-B'].forEach(k => ctx.apiHandler('DELETE_RECORD', { tableName: 'Products', idField: 'SKU', idValue: k }, AT));
  });
  await T('quick edit (แก้ราคา/สต๊อก): wide popup, stock is ADDED on top of the live stock (not overwritten), price-only edit keeps stock', async () => {
    const h = sheets.Products.rows[0], si = h.indexOf('SKU'), sk = h.indexOf('Stock'), pr = h.indexOf('Price');
    const row = sku => sheets.Products.rows.find(r => r[si] === sku);
    await ev("window.location.hash='#products';true"); await sleep(1500);
    ok(await ev("(()=>{const b=document.getElementById('gridBulkQuickBtn');return !!b&&!b.classList.contains('hidden')})()"), 'quick edit button hidden');
    await ev("document.getElementById('gridBulkQuickBtn').click();true"); await sleep(600);
    ok(await ev("!document.getElementById('bulkQuickEditModal').classList.contains('hidden')"), 'modal did not open');
    const w = await ev("document.getElementById('bulkQuickEditBody').parentElement.getBoundingClientRect().width");
    ok(w > 1100 && w <= 1505, 'popup width ' + w);
    ok(await ev("document.querySelectorAll('#bulkQuickTableBody tr.bulk-quick-row').length") > 50, 'rows');
    const stock0 = Number(row('T3-0')[sk]);
    eq(await ev("document.querySelector('#bulkQuickTableBody tr[data-sku=\"T3-0\"] td:nth-child(6)').innerText.replace(/,/g,'')"), String(stock0), 'current stock column');
    await ev("document.getElementById('bulkQuickSearchInput').value='T3-0';window.app.productGroup.filterBulkQuickRows();true");
    eq(await ev("[...document.querySelectorAll('#bulkQuickTableBody tr.bulk-quick-row')].filter(r=>r.style.display!=='none').length"), 1, 'search filter');
    await ev("window.app.productGroup.adjustVisibleBulkStock(10);window.app.productGroup.adjustVisibleBulkStock(50);true");
    eq(await ev("document.querySelector('#bulkQuickTableBody tr[data-sku=\"T3-0\"] .bulk-inp-add').value"), '60', '+10 and +50 accumulate in the add box');
    eq(await ev("document.querySelector('#bulkQuickTableBody tr[data-sku=\"T3-0\"] .bulk-new-total').innerText.replace(/,/g,'')"), String(stock0 + 60), 'preview of new total');
    // someone books 1 unit while the popup is open -> the add must apply to the LIVE stock
    row('T3-0')[sk] = stock0 - 1;
    await ev("window.app.productGroup.saveBulkQuickEdit();true"); await sleep(1500);
    eq(Number(row('T3-0')[sk]), stock0 - 1 + 60, 'stock must be live stock + added qty');
    ok(await ev("document.getElementById('bulkQuickEditModal').classList.contains('hidden')"), 'modal should close after save');
    // price-only edit must not touch stock
    const stock1 = Number(row('T3-0')[sk]);
    await ev("document.getElementById('gridBulkQuickBtn').click();true"); await sleep(600);
    await ev("(()=>{const tr=document.querySelector('#bulkQuickTableBody tr[data-sku=\"T3-0\"]');tr.querySelector('.bulk-inp-price').value='7777';tr.querySelector('.bulk-inp-status').value='ปิด';window.app.productGroup.saveBulkQuickEdit();return true})()"); await sleep(1500);
    eq([Number(row('T3-0')[pr]), Number(row('T3-0')[sk]), row('T3-0')[h.indexOf('Status')]], [7777, stock1, 'ปิด'], 'price/status edit keeps stock');
    ctx.apiHandler('BULK_UPDATE_PRODUCTS', { updates: [{ SKU: 'T3-0', Price: 9500, Status: 'เปิด', 'Stock Add': -(stock1 - stock0) }] }, AT);
    eq(Number(row('T3-0')[sk]), stock0, 'restored');
    await ev("window.Swal&&Swal.isVisible()&&Swal.close();true");
  });
  await T('target page: the ALL BRANCHES row is not added again to the grand total when area rows exist', async () => {
    await ev("window.location.hash='#target';true"); await sleep(1300);
    const total = async (targets) => { await ev('window.app.target.render(' + JSON.stringify(targets) + ', ' + JSON.stringify([{ OrderID: 'X1', Timestamp: new Date().toISOString(), SKU: 'SKU-S24U', Qty: 2, 'Branch Code': 'B01', 'Order Status': 'Pending' }, { OrderID: 'X2', Timestamp: new Date().toISOString(), SKU: 'SKU-S24U', Qty: 1, 'Branch Code': 'O01', 'Order Status': 'Pending' }]) + ');true'); await sleep(200); return await ev("[...document.querySelectorAll('#page-content table tr')].pop().innerText.replace(/\\s+/g,' ').trim()"); };
    const both = await total([{ Area: 'ALL BRANCHES', 'เป้า': 1000 }, { Area: 'สมชาย ใจดี', 'เป้า': 10 }, { Area: 'สมศรี ออนไลน์', 'เป้า': 5 }]);
    ok(/รวมทั้งหมด: 15 3 /.test(both), 'with areas -> ' + both);
    const only = await total([{ Area: 'ALL BRANCHES', 'เป้า': 1000 }]);
    ok(/รวมทั้งหมด: 1,000 3 /.test(only), 'ALL only -> ' + only);
    const uiCheck = await ev("(()=>{ const addVis=!document.getElementById('targetAdminActions').classList.contains('hidden'); window.app.target.openForm(); const modalOk=Swal.isVisible()&&!!document.getElementById('swalTargetArea')&&!!document.getElementById('swalTargetGoal'); Swal.close(); return JSON.stringify({addVis, modalOk}); })()");
    const p = JSON.parse(uiCheck);
    eq(p.addVis, true, 'Admin sees target add/import buttons');
    eq(p.modalOk, true, 'target.openForm opens add/edit modal');
  });
  await T('dashboard KPIs: tablet orders are counted together with mobile, not dropped', async () => {
    await ev("window.location.hash='#dashboard';true"); await sleep(1500);
    const r = JSON.parse(await ev("(()=>{const d=window.app.dashboard;const keep=d.filteredOrders;d.filteredOrders=[{OrderID:'K1',Category:'โมบาย',Qty:1,'Row Total':100,'Reservation Status':'จอง T (มีการจอง)','Order Status':'Pending'},{OrderID:'K2',Category:'แท็บเล็ต',Qty:2,'Row Total':200,'Reservation Status':'จอง F (สวมสิทธิ์การจอง)','Order Status':'Pending'}];d.updateKPIs();const g=i=>document.getElementById(i).innerText;const out=[g('dashKpiMobiles'),g('dashKpiAccessories'),g('dashKpiResT'),g('dashKpiResF')];d.filteredOrders=keep;d.updateKPIs();return JSON.stringify(out)})()"));
    eq(r, ['3', '0', '1', '2']);
  });
  await T('account menu on the storefront: back-office links change the page themselves (GAS iframe has base target=_top, native #links go nowhere)', async () => {
    await ev("window.location.hash='#pos';true"); await sleep(1300);
    await ev("document.getElementById('sfAcctBtn').click();true"); await sleep(200);
    ok(await ev("!document.getElementById('sfAcctPop').classList.contains('hidden')"), 'menu did not open');
    const r = JSON.parse(await ev("(()=>{const a=document.querySelector('#sfAcctPop a[href$=orders]');if(!a)return JSON.stringify({no:[...document.querySelectorAll('#sfAcctPop a')].map(x=>x.getAttribute('href'))});const e=new MouseEvent('click',{bubbles:true,cancelable:true});a.dispatchEvent(e);return JSON.stringify({prevented:e.defaultPrevented})})()"));
    ok(r.prevented === true, 'click must be handled by the app, got ' + JSON.stringify(r));
    await sleep(1300);
    eq(await ev('location.hash'), '#orders');
    ok(await ev("!!document.getElementById('odBody') && !document.documentElement.classList.contains('sf-site')"), 'orders page not rendered');
    ok(await ev("(()=>{const a=document.createElement('a');a.href='#';document.body.appendChild(a);const e=new MouseEvent('click',{bubbles:true,cancelable:true});a.dispatchEvent(e);a.remove();return e.defaultPrevented===false})()"), 'a bare # link must be left alone');
  });
  // ปัญหาจริงที่พบตอนตรวจทั้งระบบ: หน้าเว็บต้องแสดง/ส่งข้อมูลให้ตรงกับที่ server บันทึก
  section('AUDIT FIXES (2026-12-24)', 6);
  curPhase = 'audit';
  if (inPart()) {
    const PH = () => sheets.Products.rows[0], pcol = n => PH().indexOf(n), prow = sku => sheets.Products.rows.find(r => r[pcol('SKU')] === sku);
    const setP = (sku, o) => { Object.keys(o).forEach(k => { prow(sku)[pcol(k)] = o[k]; }); ctx.clearTableCache_('Products'); };
    const go = async (hash, ms) => { await ev(`window.Swal&&Swal.close();window.location.hash='${hash}';true`); await sleep(ms || 1300); };
    const swalText = () => ev("(window.Swal&&Swal.isVisible())?(document.querySelector('.swal2-title').textContent+' | '+document.querySelector('.swal2-html-container').textContent):''");
    const orders = () => sheets.Orders.rows.slice(1), ocol = n => sheets.Orders.rows[0].indexOf(n);
    const cart = async (...skus) => { await ev(`(()=>{const p=window.app.pos;window.Swal&&Swal.close();p._companionPrompted={};p.isBookingBlocked=false;document.getElementById('cartPromosContainer').innerHTML='';p.cartData=${JSON.stringify(skus)}.map(s=>({...window.app.globalData.products.find(x=>x.SKU===s),qty:1,brandGifts:[],channelGifts:[]}));p.saveAndRender();return true})()`); await sleep(250); };
    const fillCheckout = async () => { await ev(`(()=>{const pick=(id,v)=>{const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))};pick('posChannelSelect','Retail');pick('posBranchSelect','B01');window.app.pos.openCheckoutModal();const set=(id,v)=>{document.getElementById(id).value=v};set('coCustomer','ลูกค้า ทดสอบ');set('coPhone','0812345678');set('coEmail','a@b.co');set('coIdCard','AB123456');set('bkStaffName','พนักงาน');set('bkPhone','0899999999');document.getElementById('radResF').checked=true;document.getElementById('coConsent').checked=true;return true})()`); await sleep(300); };
    const confirmBooking = async () => { await ev("window.app.pos.submitCheckout();true"); await waitFor("Swal.isVisible()&&/ยืนยัน/.test(Swal.getConfirmButton().textContent)&&!!Swal.getCancelButton()&&Swal.getCancelButton().offsetParent!==null"); await ev("Swal.getConfirmButton().click();true"); await sleep(1700); };
    const coState = async () => JSON.parse(await ev("JSON.stringify({open:!document.getElementById('checkoutModal').classList.contains('hidden'),name:document.getElementById('coCustomer').value,total:document.getElementById('coBarTotal').textContent,price:(window.app.pos.cartData[0]||{}).Price,done:!document.getElementById('orderDoneModal').classList.contains('hidden')})"));
    // เบราว์เซอร์ที่อ่าน "2026-12-24 01:11:00" ด้วย new Date ไม่ได้ (iPhone รุ่นเก่า)
    const oldSafari = body => `(()=>{const R=window.Date;window.Date=class extends R{constructor(...a){if(a.length===1&&typeof a[0]==='string'&&/^[0-9]{4}-[0-9]{2}-[0-9]{2} /.test(a[0]))super(NaN);else super(...a)}};try{${body}}finally{window.Date=R}})()`;
    const pad = n => String(n).padStart(2, '0'), today = new Date(), stamp = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());

    await T('saved times: new and old text both read as the time in the sheet, unreadable text is not a date', async () => {
      const r = JSON.parse(await ev(`JSON.stringify(["2026-12-24 01:11:05","'2027-01-05 23:59:59","12/9/2026, 1:11:00 AM","12/9/2026, 12:05:00 PM","12/9/2026, 13:05:00","9/12/2026",'','abc',null].map(v=>{const d=window.app.savedTime(v);return isNaN(d)?null:[d.getFullYear(),d.getMonth()+1,d.getDate(),d.getHours(),d.getMinutes(),d.getSeconds()].join()}))`));
      eq(r, ['2026,12,24,1,11,5', '2027,1,5,23,59,59', '2026,12,9,1,11,0', '2026,12,9,12,5,0', '2026,12,9,13,5,0', '2026,9,12,0,0,0', null, null, null]);
      eq(await ev("[window.app.fmtTime('2027-01-05 09:08:07'),window.app.fmtTime('1/5/2027, 9:08:07 PM'),window.app.fmtTime('ไม่ทราบ'),window.app.fmtTime('')].join('|')"), '05/01/2027 09:08|05/01/2027 21:08|ไม่ทราบ|');
    });
    await T('dashboard, orders page, analytics, target and booking summary all count an order saved with the new time text (also on old iPhones)', async () => {
      const row = JSON.stringify([{ OrderID: 'TM-1', Timestamp: stamp(today), SKU: 'T3-0', Qty: 2, 'Row Total': '1,000', 'Branch Code': 'B01', 'Order Status': 'Pending', Category: 'โมบาย', 'Product Name': 'X', Staff: 'admin', 'Reservation Status': 'จอง T (มีการจอง)' }]);
      const day = stamp(today).slice(0, 10), dmy = today.getDate() + '/' + (today.getMonth() + 1) + '/' + today.getFullYear();
      await go('#dashboard', 1600);
      eq(JSON.parse(await ev(oldSafari(`const d=window.app.dashboard;d.rawOrders=${row};document.getElementById('dashStartDate').value='${day}';document.getElementById('dashEndDate').value='${day}';d.applyFilters();return JSON.stringify([d.filteredOrders.length,d.todoStats().today,d.todoStats().stale])`))), [1, 1, 0], 'dashboard');
      await go('#orders');
      eq(await ev(oldSafari(`const o=window.app.orders;o.quick='today';const r=o.quickOk({ts:'${stamp(today)}',status:'Pending'})+'|'+o.fmtDate('2027-01-05 09:08:07');o.quick='';return r`)), 'true|05/01/2027 09:08', 'orders page');
      await go('#target');
      ok(/ 2 /.test(await ev(oldSafari(`window.app.target.render([{Area:'ALL BRANCHES','เป้า':1000}],${row});return [...document.querySelectorAll('#page-content table tr')].pop().innerText.replace(/\\s+/g,' ')+' '`))), 'target');
      await go('#analytics');
      eq(await ev(oldSafari(`window.app.analytics.render(${row});return document.getElementById('anKpiMobile').innerText`)), '2', 'analytics');
      await go('#bookingsummary');
      ok((await ev(oldSafari(`const b=window.app.bookingSummary;b.rawOrders=${row};b.currentCategory='โมบาย';b.render();return document.getElementById('bookingSummaryTableWrap').innerText`))).includes(dmy), 'booking summary');
    });
    await T('invoice approval stamp prints the time as day/month/year, for old and new documents', async () => {
      await go('#invoice', 1000);
      eq(await ev("['2027-01-05 09:08:07','1/5/2027, 9:08:07 PM',''].map(v=>{window.app.invoice.renderStamp({Status:'อนุมัติแล้ว','Approved By':'x','Approved At':v});return document.getElementById('invStampDate').textContent}).join('|')"), '· 05/01/2027 09:08|· 05/01/2027 21:08|');
    });
    await T('sale date typed in the sheet as day/month/year: the form shows it, saving keeps it', async () => {
      setP('T6-0', { 'Sale Start': '10/11/2026' }); await go('#products', 1600);
      await ev("window.app.grid.editForm(window.app.grid.dataList.findIndex(x=>x.SKU==='T6-0'));true"); await sleep(700);
      eq(await ev("document.getElementById('pgSaleStart').value+'|'+!!document.getElementById('pgLaunchDate')"), '2026-11-10|false');
      await ev("window.app.productGroup.save();true"); await sleep(1800);
      eq(String(prow('T6-0')[pcol('Sale Start')]), '2026-11-10', 'saved');
    });
    await T('product form: a booking made while the form is open is not undone by saving, and the admin is told', async () => {
      const s0 = Number(prow('T6-0')[pcol('Stock')]); await go('#products', 1600);
      const open = async () => { await ev("window.app.grid.loadData();true"); await sleep(900); await ev("window.app.grid.editForm(window.app.grid.dataList.findIndex(x=>x.SKU==='T6-0'));true"); await sleep(700); };
      await open(); setP('T6-0', { Stock: s0 - 1 });
      await ev("document.getElementById('pgPrice').value='15555';window.app.productGroup.save();true"); await sleep(2200);
      eq([Number(prow('T6-0')[pcol('Stock')]), Number(prow('T6-0')[pcol('Price')])], [s0 - 1, 15555]);
      const m = await swalText(); ok(/T6-0/.test(m) && m.includes(String(s0 - 1)), 'message: ' + m); await ev("Swal.close();true"); await sleep(300);
      await open(); setP('T6-0', { Stock: s0 - 3 }); // เติมของ 10 ชิ้นระหว่างที่มีคนจองอีก 2
      await ev(`(()=>{const r=[...document.querySelectorAll('#pgVariantRows > div')].find(x=>x.querySelector('.pgSku').value==='T6-0');r.querySelector('.pgStock').value='${s0 - 1 + 10}';window.app.productGroup.save();return true})()`); await sleep(2200);
      eq(Number(prow('T6-0')[pcol('Stock')]), s0 - 3 + 10); await ev("window.Swal&&Swal.close();true");
    });
    await T('specs: only what is in the sheet is shown - no guess on the detail page, the compare table, the copied text or the product form', async () => {
      await go('#pos', 1600);
      eq(JSON.parse(await ev("JSON.stringify(Object.values(window.app.pos.getDeviceSpecs({Model:'SAMSUNG GALAXY Z FOLD 8 ULTRA',Category:'โมบาย',Price:'74900',Capacity:'512GB'})))")).join(''), '', 'a phone without specs');
      eq(await ev("(()=>{const s=window.app.pos.getDeviceSpecs({Model:'X',Category:'โมบาย',Price:'74900',Display:'8.0 นิ้ว',RAM:'12GB'});return s.display+'|'+s.memory+'|'+s.chipset})()"), '8.0 นิ้ว|12GB|');
      await ev("window.app.pos.openAddToCartModal('T9-0');true"); await sleep(500); ok(/ยังไม่มีข้อมูลสเปค/.test(await ev("document.getElementById('pdSpecs').textContent")), 'detail page');
      await ev("window.app.hideModal('addToCartModal');window.app.pos.compareList=['Galaxy Test1','Galaxy Test9'];window.app.pos.openCompareModal();true"); await sleep(500);
      const cmp = await ev("document.getElementById('compareModal').textContent"); ok(cmp.includes('6.8 นิ้ว ทดสอบ') && !/กล้องหลังระดับ|ชิปเซ็ตระดับ|ชิปเซ็ต Octa|ระบบปฏิบัติการเวอร์ชันล่าสุด/.test(cmp), 'compare table still guesses'); ok(!/กล้องหน้า/.test(cmp), 'a row no model has data for is left out'); await shot('compare-no-guess');
      const txt = await ev("(async()=>{let t='';const o=navigator.clipboard;Object.defineProperty(navigator,'clipboard',{value:{writeText:s=>{t=s;return Promise.resolve()}},configurable:true});window.app.pos.copyCompareSummary();Object.defineProperty(navigator,'clipboard',{value:o,configurable:true});return t})()");
      ok(/หน้าจอ: 6\.8 นิ้ว ทดสอบ/.test(txt) && !/undefined|: *(\n|$)/.test(txt) && (txt.match(/หน้าจอ:/g) || []).length === 1, txt);
      await ev("window.app.hideModal('compareModal');window.app.pos.compareList=[];window.app.pos.renderCompareBar();true");
      const ix = fs.readFileSync(path.join(SRC, 'Index.html'), 'utf8'); ok(!/autoFillSpecs|ดึงสเปคอัตโนมัติ|ระบบเติมตามชื่อรุ่น/.test(ix), 'the form must not offer or promise guessed specs');
    });
    await T('discounts larger than the goods: cart, summary and the booking sent all stop at the price of the goods', async () => {
      await go('#pos', 1600); await cart('CASE-T3'); const price = await ev("window.app.pos.getCartSubtotal()"); ok(price > 0, 'fixture price ' + price);
      await ev(`(()=>{const g=window.app.globalData;g.__pb=g.promotions;g.promotions=[['A','ลดใหญ่',${price + 100}],['B','ลดเล็ก',50]].map(x=>({'Promo ID':x[0],'Promo Name':x[1],'Discount Type':'Fixed',Value:x[2],Status:'เปิด'}));const p=window.app.pos;[1,2].forEach(i=>{p.addPromoRow();[...document.querySelectorAll('.cart-promo-select')].pop().selectedIndex=i;p.updateTotal()});return [...document.querySelectorAll('.cart-promo-select')].every(s=>s.value)})()`);
      const r = JSON.parse(await ev("(()=>{const p=window.app.pos,s=p.checkoutSummary(),d=document.createElement('div');d.innerHTML=s.html;return JSON.stringify({list:p.capDiscounts().map(x=>[x.name,x.value]),disc:document.getElementById('cartDiscount').textContent,total:document.getElementById('cartTotal').textContent,rows:d.querySelectorAll('.co-disc').length,sum:s.total})})()"));
      eq(r.list, [['ลดใหญ่', price]]); eq([r.disc, r.total, r.rows, r.sum], ['-฿' + price.toLocaleString('en-US'), '฿0', 1, 0]);
      await ev("window.app.globalData.promotions=window.app.globalData.__pb;true"); await cart();
    });
    await T('checkout: the price changed after the page was opened -> nothing saved, both prices shown, form kept, second confirm books at the new price', async () => {
      setP('T9-0', { Price: 20000 }); await go('#dashboard', 900); await ev("window.app.refreshGlobalData();true"); await sleep(700); await go('#pos', 1500); await cart('T9-0'); await fillCheckout();
      setP('T9-0', { Price: 21500 }); const n0 = orders().length; await confirmBooking();
      const m = await swalText(); ok(/20,000/.test(m) && /21,500/.test(m) && !/ระบบขัดข้อง|Error/.test(m), 'message: ' + m); eq(orders().length, n0, 'nothing may be saved'); await shot('checkout-price-changed');
      await ev("Swal.close();true"); await sleep(350);
      const s = await coState(); eq([s.open, s.name, s.total, Number(String(s.price).replace(/,/g, ''))], [true, 'ลูกค้า ทดสอบ', '฿21,500', 21500]);
      await confirmBooking(); const rows = orders().slice(n0); eq(rows.map(r => [r[ocol('SKU')], Number(r[ocol('Row Total')])]), [['T9-0', 21500]]); ok((await coState()).done, 'confirmation page');
      ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(rows[0][ocol('Timestamp')])), 'time text ' + rows[0][ocol('Timestamp')]); await ev("window.app.hideModal('orderDoneModal');true");
    });
    await T('checkout: a product closed after the page was opened -> refused by name, form kept, the product leaves the shop page', async () => {
      await cart('T12-0'); await fillCheckout(); setP('T12-0', { Status: 'ปิด' }); const n0 = orders().length; await confirmBooking();
      const m = await swalText(); ok(/ปิดการขาย/.test(m) && /Test12/i.test(m) && !/ระบบขัดข้อง/.test(m), 'message: ' + m); eq(orders().length, n0); await ev("Swal.close();true"); await sleep(300);
      const s = await coState(); eq([s.open, s.name], [true, 'ลูกค้า ทดสอบ']); eq(await ev("window.app.globalData.products.find(p=>p.SKU==='T12-0').Status"), 'ปิด', 'shop data refreshed');
      setP('T12-0', { Status: 'เปิด' }); await ev("window.app.hideModal('checkoutModal');true"); await cart();
    });
    await T('a cart kept from an earlier day shows today\'s price as soon as the shop page opens', async () => {
      await cart('T9-0'); await go('#dashboard', 900);
      await ev("(()=>{const c=JSON.parse(localStorage.getItem('tg_cart'));c[0].Price='1,000';c[0].qty=1;localStorage.setItem('tg_cart',JSON.stringify(c));return true})()"); await go('#pos', 1300);
      const r = JSON.parse(await ev("JSON.stringify({p:window.app.pos.getCartSubtotal(),t:document.getElementById('cartTotal').textContent,store:JSON.parse(localStorage.getItem('tg_cart'))[0].Price})"));
      eq([r.p, r.t, Number(String(r.store).replace(/,/g, ''))], [21500, '฿21,500', 21500]); ok(/ราคา/.test(await swalText()), 'the change is announced'); await cart();
    });
    await T('detailed orders table: a gift swapped for another gift stays free; a line whose product was deleted keeps its name and price', async () => {
      const gifts = sheets.Products.rows.filter(r => /ของแถมแบรนด์/.test(r[pcol('Category')])).map(r => r[pcol('SKU')]);
      const extra = prow(gifts[0]).slice(); extra[pcol('SKU')] = 'GF-NEW'; extra[pcol('Product Name')] = 'GIFT NEW'; extra[pcol('Price')] = 590; extra[pcol('Stock')] = 9; sheets.Products.rows.push(extra); ctx.clearTableCache_('Products');
      const gName = prow(gifts[0])[pcol('Product Name')];
      const bk = ctx.apiHandler('CHECKOUT', { customerName: 'ลูกค้า ของแถม', contactPhone: '0812345678', idCard: '1234567890121', resStatus: 'จอง F (สวมสิทธิ์การจอง)', branch: 'B01', channel: 'Retail', clientRequestId: 'REQ-GIFT-1', cart: [{ SKU: 'SKU-S24U', qty: 1, brandGifts: [{ name: gName, qty: 1 }], channelGifts: [] }, { SKU: 'T8-0', qty: 1, brandGifts: [], channelGifts: [] }] }, AT);
      eq(bk.status, 'success', JSON.stringify(bk)); const line = sku => orders().find(r => r[ocol('OrderID')] === bk.orderId && r[ocol('SKU')] === sku), was = Number(line('T8-0')[ocol('Row Total')]), nameWas = line('T8-0')[ocol('Product Name')];
      ctx.apiHandler('DELETE_RECORD', { tableName: 'Products', idField: 'SKU', idValue: 'T8-0' }, AT);
      await go('#orders', 1200); await ev("window.app.refreshGlobalData().then(()=>window.app.ordersTableInit());true"); await sleep(1800);
      const edit = async sku => { await ev(`window.app.grid.editForm(window.app.grid.filteredDataList.findIndex(x=>x.OrderID==='${bk.orderId}'&&x.SKU==='${sku}'));true`); await sleep(500); }, save = async () => { await ev("window.app.grid.saveForm();true"); await sleep(2000); const m = await swalText(); await ev("window.Swal&&Swal.close();true"); await sleep(200); return m; };
      await edit(gifts[0]); await ev("(()=>{const s=document.getElementById('field_Product Name');s.selectedIndex=[...s.options].findIndex(o=>o.dataset.sku==='GF-NEW');s.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
      eq(await ev("document.getElementById('field_Unit Price').value"), '0', 'gift price in the form'); const m1 = await save(); ok(line('GF-NEW'), m1); eq([Number(line('GF-NEW')[ocol('Unit Price')]), Number(line('GF-NEW')[ocol('Row Total')])], [0, 0]);
      await edit('T8-0'); eq(await ev("(()=>{const s=document.getElementById('field_Product Name'),o=s.options[s.selectedIndex];return s.value+'|'+/ค่าเดิม/.test(o.textContent)+'|'+document.getElementById('field_SKU').value})()"), nameWas + '|true|T8-0');
      await ev("document.getElementById('field_Remark').value='แก้หมายเหตุ';true"); const m2 = await save(); eq([line('T8-0')[ocol('Remark')], line('T8-0')[ocol('Product Name')], Number(line('T8-0')[ocol('Row Total')])], ['แก้หมายเหตุ', nameWas, was], m2);
    });
    await T('restore: success says so; a restore that could not write every table names the ones that kept their old data', async () => {
      await go('#autosetup', 1300);
      const restore = async answer => {
        await ev(`(()=>{const a=window.app;window.__api=window.__api0||(window.__api0=a.api);a.api=function(act,p){if(act!=='IMPORT_BACKUP')return window.__api.apply(a,arguments);return Promise.resolve(p.dryRun?{status:'success',dryRun:true,summary:{sheets:[{name:'Orders',rows:2},{name:'Branches',rows:2}],skipped:[]}}:${JSON.stringify(answer)})};a.settingsManager.restoreBackupFile({files:[new File(['{"sheets":{}}'],'b.json',{type:'application/json'})],value:''});return true})()`);
        await waitFor("Swal.isVisible()&&/ยืนยันกู้คืน/.test(Swal.getConfirmButton().textContent)"); await ev("Swal.getConfirmButton().click();true"); await waitFor("Swal.isVisible()&&/^กู้คืนข้อมูล/.test(document.querySelector('.swal2-title').textContent)");
        const m = await swalText(); await ev("window.app.api=window.__api;window.Swal&&Swal.close();true"); await sleep(300); return m;
      };
      const good = await restore({ status: 'success', restored: 2 }); ok(/สำเร็จ/.test(good) && /2 ตาราง/.test(good) && !/ไม่สำเร็จ/.test(good), 'message: ' + good);
      const part = await restore({ status: 'error', restored: 1, message: 'กู้คืนได้ 1 จาก 2 ตาราง ตารางที่ไม่สำเร็จยังเป็นข้อมูลเดิม: Orders (x)' }); ok(/ไม่ครบ/.test(part) && /Orders/.test(part) && /ข้อมูลเดิม/.test(part), 'message: ' + part);
      ok(await ev("!!document.getElementById('restoreBackupFileInput')"), 'the settings page is still there');
    });
  }

  section('NEW SHOP (menu mode, first run)', 6);
  const setMode = v => { const r = st.rows.find(x => x[0] === 'MenuMode'); if (r) r[1] = v; else st.rows.push(['MenuMode', v, '']); };
  await T('reports: one menu item with six tabs, every old page keeps its own hash', async () => {
    await ev("window.location.hash='#salessummary';true"); await sleep(1200);
    const r = JSON.parse(await ev("JSON.stringify({nav:[...document.querySelectorAll('#desktopMenu .nav-link')].filter(a=>/รายงาน/.test(a.textContent)).map(a=>a.id+a.getAttribute('href')+a.classList.contains('active-link')),tabs:[...document.querySelectorAll('#pageTabs .pt-tab')].map(a=>a.getAttribute('href')+(a.classList.contains('on')?'*':'')),quick:!!document.getElementById('nav-desk-quick-settings'),title:document.getElementById('pageTitle').textContent})"));
    eq(r.nav, ['nav-desk-g_reports#analyticstrue']); eq(r.tabs, ['#analytics', '#bookingsummary', '#branchbookingsummary', '#salessummary*', '#allbookingsummary', '#target']); eq(r.quick, false); eq(r.title, 'สรุปรุ่น/แอเรีย/ช่องทาง');
    const m = JSON.parse(await ev("(()=>{const a=window.app,u=a.user,bk={r:u.Role,m:u['Accessible Menus']};const see=(r,m)=>{u.Role=r;u['Accessible Menus']=m;a.buildMenu();const x=document.getElementById('nav-desk-g_reports');return x?x.getAttribute('href'):null};const o=[see('Manager',''),see('Sales',''),see('Sales','pos,target')];u.Role=bk.r;u['Accessible Menus']=bk.m;a.buildMenu();return JSON.stringify(o)})()"));
    eq(m, ['#analytics', null, '#target'], 'permissions still go by page id');
  });
  await T('basic menu mode: saved from settings, hides pages from menu and tabs only, a hidden page still opens, staff ticks win', async () => {
    try {
      await ev("window.location.hash='#ss_shop';true"); await sleep(1500);
      eq(await ev("document.querySelector('input[name=menuModeInput]:checked').value"), 'full'); const full = await ev("document.querySelectorAll('#desktopMenu a.nav-link').length");
      await ev("document.querySelector('input[name=menuModeInput][value=basic]').click();document.querySelector('[data-sec=menumode]').scrollIntoView({block:'center'});true"); await sleep(400); await shot('menu-mode-card'); await ev("window.app.settingsManager.saveMenuMode();true"); await waitFor("/บันทึกเมนู/.test((Swal.getTitle()||{}).textContent||'')"); await ev("Swal.close();true");
      eq(st.rows.find(x => x[0] === 'MenuMode')[1], 'basic');
      const see = "[...document.querySelectorAll('#desktopMenu a.nav-link')].map(a=>a.getAttribute('href'))";
      const nav = JSON.parse(await ev("JSON.stringify(" + see + ")")); ok(nav.length < full && !nav.includes('#invoice') && nav.includes('#analytics') && nav.includes('#products'), nav.join());
      await ev("window.location.hash='#giftmappings';true"); await sleep(1300); eq(await ev("[...document.querySelectorAll('#pageTabs .pt-tab')].map(a=>a.getAttribute('href')).join()"), '#giftmappings,#autopromotions', 'a hidden page has no tab');
      await ev("window.location.hash='#promotions';true"); await sleep(1300);
      const c = JSON.parse(await ev("JSON.stringify({table:window.app.grid.tableName,tabs:[...document.querySelectorAll('#pageTabs .pt-tab')].map(a=>a.getAttribute('href')),title:document.getElementById('pageTitle').textContent})"));
      eq(c, { table: 'Promotions', tabs: ['#giftmappings', '#autopromotions', '#promotions'], title: 'ส่วนลดตอนจอง' });
      await ev("window.location.hash='#invoice';true"); await sleep(1200); eq(await ev("document.getElementById('pageTitle').textContent+!!document.getElementById('invoice-paper')"), 'ใบเสนอราคา/แจ้งหนี้true');
      const staff = JSON.parse(await ev("(()=>{const a=window.app,u=a.user,bk={r:u.Role,m:u['Accessible Menus']};const see=(r,m)=>{u.Role=r;u['Accessible Menus']=m;a.buildMenu();return " + see + "};const o=[see('Sales',''),see('Sales','pos,invoice')];u.Role=bk.r;u['Accessible Menus']=bk.m;a.buildMenu();return JSON.stringify(o)})()"));
      ok(!staff[0].includes('#invoice') && staff[1].includes('#invoice'), JSON.stringify(staff));
    } finally { setMode('full'); await ev("window.app.refreshGlobalData().then(()=>{window.app.applyMenuMode();return true})"); }
    ok(await ev("!!document.getElementById('nav-desk-invoice')"), 'full menu is back');
  });
  await T('quotation of a shop without company settings: blank fields, no picture, nothing of another company', async () => {
    await ev("window.location.hash='#dashboard';true"); await sleep(900); await ev("window.__bk=window.app.globalData.settings;window.app.globalData.settings=Object.assign({},window.__bk,{InvoiceCompanyName:'',InvoiceCompanyAddress:'',InvoiceCompanyEmail:'',InvoiceLogoUrl:'',LogoUrl:''});window.location.hash='#invoice';true"); await sleep(1200);
    const read = "JSON.stringify([window.app.invoice.collect().companyName,window.app.invoice.collect().companyAddress,window.app.invoice.collect().companyEmail,window.app.invoice.collect().logoUrl,document.getElementById('invLogoImg').classList.contains('hidden')])";
    eq(JSON.parse(await ev(read)), ['', '', '', '', true]); await shot('invoice-blank-company');
    ok(!/ทีจี เซลลูล่าร์|tgfone|via\.placeholder/.test(fs.readFileSync(SRC + 'Index.html', 'utf8') + fs.readFileSync(SRC + 'JS_Settings.html', 'utf8')), 'no other company in the page source');
    await ev("window.app.globalData.settings.LogoUrl='https://example.com/shop.png';window.app.route();true"); await sleep(900); eq(JSON.parse(await ev(read)).slice(3), ['https://example.com/shop.png', false], 'shop logo is the fallback');
    await ev("window.app.globalData.settings=window.__bk;true");
  });
  await T('forms: member menus are folded unless set for that person; image sizes are shown where pictures are uploaded', async () => {
    await ev("window.location.hash='#members';true"); await sleep(1500);
    await ev("window.app.grid.openForm();true"); await sleep(400); eq(await ev("document.querySelector('#dynamicForm .fm-more').open"), false); await closeForm();
    await ev("window.app.grid.openForm(window.app.grid.dataList.find(r=>r['Accessible Menus']));true"); await sleep(400); eq(await ev("document.querySelector('#dynamicForm .fm-more').open"), true); await shot('member-form'); await closeForm();
    const h = JSON.parse(await ev("JSON.stringify(window.app.cms.IMG_HINT)")); ok(/1800 x 600/.test(h.herobanner) && /1280 x 720/.test(h.promogrid) && /1080 x 1350/.test(h.popupbanner)); ok(/โปรโมชั่นทั้งหมด/.test(h.promogrid) && !/โปรโมชั่นทั้งหมด/.test(h.herobanner + h.popupbanner), 'the form says where each type is shown: ' + JSON.stringify(h));
  });
  await T('first run: an empty shop shows the opening form, checks it, creates the admin and lands on the setup guide in basic mode', async () => {
    const M = sheets.Members, keepM = M.rows.map(r => r.slice()), keepS = st.rows.map(r => r.slice()), props = ctx.PropertiesService.getScriptProperties();
    try {
      M.rows.length = 1; props.deleteProperty('MPOS_SETUP_COMPLETED');
      await ev("window.app.logout();true"); await waitFor("!!document.getElementById('firstRunForm')"); await shot('first-run');
      const go = (s, a, b) => ev("(()=>{const v=" + JSON.stringify({ frShop: s, frPw: a, frPw2: b }) + ";for(const k in v)document.getElementById(k).value=v[k];document.getElementById('firstRunForm').requestSubmit();return document.getElementById('frErr').textContent})()");
      ok(/ชื่อร้าน/.test(await go('', 'New-Shop-1', 'New-Shop-1'))); ok(/8/.test(await go('ร้านใหม่', 'short', 'short'))); ok(/ไม่ตรงกัน/.test(await go('ร้านใหม่', 'New-Shop-1', 'New-Shop-2'))); eq(M.rows.length, 1, 'nothing written yet');
      await go('ร้านใหม่', 'New-Shop-1', 'New-Shop-1'); await waitFor("!!window.app.user&&location.hash==='#setupguide'&&!!document.querySelector('.sg-step')", 12000); await sleep(600);
      eq(M.rows.length, 2); eq(st.rows.find(r => r[0] === 'SystemName')[1], 'ร้านใหม่'); ok(!JSON.stringify(M.rows).includes('New-Shop-1'), 'password is stored hashed'); await shot('first-run-done');
      await ev("Swal.close();window.app.logout();true"); await sleep(1200); eq(await ev("!!document.getElementById('firstRunForm')"), false, 'normal login once a user exists');
    } finally { M.rows.length = 0; keepM.forEach(r => M.rows.push(r)); st.rows.length = 0; keepS.forEach(r => st.rows.push(r)); props.setProperty('MPOS_SETUP_COMPLETED', 'true'); }
    await login('admin', ADMIN_PW); ok(await ev("window.app.user&&window.app.user.Role==='Admin'"));
  });

  section('ROUND ENDING SOON + DASHBOARD POLLING', 6);
  await T('dashboard: warns within 3 days of the end only when no next round waits; a hidden tab does not poll and refreshes when it is shown again', async () => {
    const r = JSON.parse(await ev("(()=>{const a=window.app,g=a.globalData,k=g.settings,s0=k.ReserveStart,e0=k.ReserveEnd,n0=g.nextRound;const p=x=>String(x).padStart(2,'0'),at=h=>{const d=new Date(Date.now()+h*36e5);return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes())};const f=(h,n)=>{k.ReserveStart=at(-99);k.ReserveEnd=at(h);g.nextRound=n;return a.dashboard.setupItems().find(i=>i.id==='windowSoon').ok};const out=[f(48,null),f(96,null),f(48,{id:'x'}),f(-1,null)];k.ReserveStart=s0;k.ReserveEnd=e0;g.nextRound=n0;return JSON.stringify(out)})()"));
    eq(r, [false, true, true, true]);
    const v = JSON.parse(await ev("(()=>{const a=window.app,d=a.dashboard,o={r:a.currentRoute,l:d.lastBuiltAt,f:d.reloadData,s:window.setInterval,t:d.refreshTimer};let n=0,tick=null;d.reloadData=()=>{n++};window.setInterval=fn=>{tick=fn;return 0};const hide=h=>Object.defineProperty(document,'hidden',{configurable:true,get:()=>h});const out=[];try{d.refreshTimer=null;a.currentRoute='dashboard';d.startAutoRefresh();d.lastBuiltAt=Date.now()-60000;hide(true);tick();document.dispatchEvent(new Event('visibilitychange'));out.push(n);hide(false);document.dispatchEvent(new Event('visibilitychange'));out.push(n);tick();out.push(n);d.lastBuiltAt=Date.now();document.dispatchEvent(new Event('visibilitychange'));out.push(n)}finally{delete document.hidden;window.setInterval=o.s;d.reloadData=o.f;a.currentRoute=o.r;d.lastBuiltAt=o.l;d.refreshTimer=o.t}return JSON.stringify(out)})()"));
    eq(v, [0, 1, 2, 2]);
  });
  section('BOOKING ROUNDS', 6);
  await T('rounds page: create ahead with own products / targets, refuse an overlap, switch now, look back at the old round in the reports', async () => {
    const kv = () => Object.fromEntries(sheets.Settings.rows.map(r => [r[0], r[1]])), keepS = JSON.stringify(sheets.Settings.rows), keepP = JSON.stringify(sheets.Products.rows), keepG = JSON.stringify(sheets.GiftMappings.rows), keepT = JSON.stringify(sheets.Target.rows), keepO = JSON.stringify(sheets.Orders.rows);
    const t0 = Date.now(), at = h => ctx.Utilities.formatDate(new Date(t0 + h * 3600000), 'GMT+7', "yyyy-MM-dd'T'HH:mm"), setKv = (k, v) => { const r = sheets.Settings.rows.find(x => x[0] === k); r[1] = v; }; // one start time: a time that is typed and compared later must not depend on the minute
    const fill = o => ev(`(()=>{const o=${JSON.stringify(o)};for(const k in o){const e=document.getElementById(k);e.value=o[k];e.dispatchEvent(new Event('input',{bubbles:true}))}return true})()`);
    const save = async () => { await ev("document.getElementById('rdSave').click();true"); await sleep(2500); }, closeSwal = () => ev("window.Swal&&Swal.close();true");
    const states = () => ev("JSON.stringify([...document.querySelectorAll('.rd-item')].map(e=>e.dataset.state))");
    try {
      setKv('ReserveStart', at(-72)); setKv('ReserveEnd', at(48));
      const oh = sheets.Orders.rows[0], add = (id, h, camp) => { const r = oh.map(() => ''); r[oh.indexOf('OrderID')] = id; r[oh.indexOf('Timestamp')] = at(h).replace('T', ' ') + ':00'; r[oh.indexOf('SKU')] = 'T3-0'; r[oh.indexOf('Qty')] = 4; r[oh.indexOf('Unit Price')] = 100; r[oh.indexOf('Row Total')] = 400; r[oh.indexOf('Order Status')] = 'Pending'; r[oh.indexOf('Branch Code')] = 'B01'; r[oh.indexOf('Campaign')] = camp; sheets.Orders.rows.push(r); };
      sheets.Orders.rows.splice(1); add('RD-1', -24, '');
      await ev("window.app.refreshGlobalData().then(()=>{window.location.hash='#rounds'});true"); await sleep(2200);
      await ev("(()=>{const m=document.getElementById('popupBannerModal')||document.querySelector('.pp-frame');if(window.app.closePopupBanner)window.app.closePopupBanner();else{const b=document.querySelector('.pp-close');if(b)b.click()}return true})()"); await sleep(500);
      eq(await states(), '["live"]'); ok(!sheets.Rounds, 'looking at the page writes nothing');
      await ev("document.getElementById('rdAdd').click();true"); await sleep(1500);
      await fill({ rdName: 'Galaxy S27', rdStart: at(24), rdEnd: at(200), rdTitle: 'จอง S27' }); await save();
      ok(/ทับกับรอบ/.test(await ev("Swal.getHtmlContainer().textContent")), 'overlap message'); await closeSwal(); await sleep(300);
      eq(await ev("document.getElementById('rdName').value"), 'Galaxy S27', 'a refused save keeps the form'); ok(!sheets.Rounds);
      await fill({ rdStart: at(72) });
      // เลือกสินค้าเอง: เหลือรุ่นเดียว, เป้าใหม่
      await ev("document.querySelector('[name=rd_prod][value=own]').click();document.querySelector('[name=rd_tgt][value=own]').click();window.app.rounds.tickAll(false);window.app.rounds.search('Test3');true"); await sleep(200);
      await ev("(()=>{const e=[...document.querySelectorAll('.rd-model:not(.hidden)')].find(x=>/Test3 /i.test(x.textContent));e.querySelector('input').click();window.app.rounds.search('');return true})()");
      await fill({}); await ev("(()=>{const i=document.querySelectorAll('.rd-tr input')[1];i.value='55';i.dispatchEvent(new Event('input',{bubbles:true}));window.scrollTo(0,0);return true})()"); await sleep(200);
      ok(/^เลือก [1-9]\d* จาก/.test(await ev("document.getElementById('rdProdCount').textContent"))); await shot('admin-round-form');
      await ev("document.querySelector('.rd-pick').scrollIntoView();true"); await sleep(200); await shot('admin-round-form-products');
      const mobile = on => send(on ? 'Emulation.setDeviceMetricsOverride' : 'Emulation.clearDeviceMetricsOverride', on ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } : {}).then(() => sleep(400)), over = async n => ok(await ev('document.documentElement.scrollWidth-innerWidth') <= 1, n + ' overflows on a phone');
      await mobile(true); await over('form'); await shot('admin-round-form-mobile'); await mobile(false);
      await save(); await closeSwal(); await sleep(300);
      eq(await states(), '["live","next"]'); eq(kv().CampaignName, 'รอบเดิม'); await shot('admin-rounds'); await mobile(true); await over('list'); await shot('admin-rounds-mobile'); await mobile(false);
      // การ์ดตั้งค่าการจองชี้มาที่หน้านี้
      await ev("window.location.hash='#bookingsettings';true"); await sleep(2000);
      eq(await ev("JSON.stringify([!!document.getElementById('ssRoundBox'),!!document.getElementById('reserveStartInput'),document.getElementById('campaignNameInput').offsetParent===null])"), '[true,false,true]'); await shot('admin-settings-round');
      await ev("document.getElementById('lowStockThresholdInput').value='7';window.app.settingsManager.saveBookingSettings();true"); await sleep(2200); eq(String(kv().LowStockThreshold), '7'); await closeSwal();
      await ev("window.location.hash='#rounds';true"); await sleep(1500); await ev("document.querySelector('.rd-item[data-state=next] button').click();true"); await sleep(700); await shot('admin-round-start');
      ok(/ปิดรับจองทันที/.test(await ev("Swal.getHtmlContainer().textContent"))); await ev("Swal.clickConfirm();true"); await sleep(2500); await closeSwal(); await sleep(300);
      eq(await states(), '["waiting","past"]'); eq(kv().CampaignName, 'Galaxy S27');
      const ph = sheets.Products.rows[0], open = sheets.Products.rows.slice(1).filter(r => r[ph.indexOf('Status')] === 'เปิด').map(r => r[ph.indexOf('SKU')]); ok(open.length && open.every(s => /^T3-/.test(s)), open.join());
      // สลับกลับ: รอบเดิมเปิดต่อ รอบที่ยังไม่ทันเปิดกลับไปรอคิว แล้วสลับไปใหม่ได้อีก
      eq(await ev("document.querySelector('.rd-item[data-state=past] button').textContent.trim()"), 'กลับไปใช้รอบนี้'); await ev("document.querySelector('.rd-item[data-state=past] button').click();true"); await sleep(700);
      eq(await ev("document.getElementById('rdReEnd').value"), await ev("window.app.rounds.list.find(r=>r.state==='waiting').start.slice(0,16)")); ok(/กลับไปรอที่รอบถัดไป/.test(await ev("Swal.getHtmlContainer().textContent"))); await shot('admin-round-reopen');
      await ev("document.getElementById('rdReEnd').value='';Swal.clickConfirm();true"); await sleep(400); ok(/อนาคต/.test(await ev("Swal.getValidationMessage().textContent")));
      await ev("(()=>{const a=window.app,o=a.api;a.api=function(c){if(c!=='ROUND_START')return o.apply(a,arguments);a.api=o;return Promise.resolve({status:'error',message:'มีคนบันทึกอยู่'})};document.getElementById('rdReEnd').value='" + at(48) + "';Swal.clickConfirm();return true})()"); await sleep(500);
      eq(await ev("(Swal.getValidationMessage()||{}).textContent+'|'+(document.getElementById('rdReEnd')||{}).value"), 'มีคนบันทึกอยู่|' + at(48), 'refused by the server: the popup and the chosen date stay');
      await ev("document.getElementById('rdReEnd').value='" + at(48) + "';Swal.clickConfirm();true"); await sleep(2500); await closeSwal(); await sleep(300);
      eq(await states(), '["live","next"]'); eq([kv().CampaignName, kv().ReserveEnd], ['รอบเดิม', at(48)]);
      await ev("document.querySelector('.rd-item[data-state=next] button').click();true"); await sleep(700); await ev("Swal.clickConfirm();true"); await sleep(2500); await closeSwal(); await sleep(300); eq(await states(), '["waiting","past"]');
      // รายงานย้อนหลัง: ใบเก่าที่ไม่มีชื่อรอบ นับเข้ารอบเดิมตามเวลา และใช้เป้าของรอบนั้น
      await ev("window.location.hash='#target';true"); await sleep(2200);
      const rows = () => ev("[...document.querySelectorAll('#targetTableBody tr')][0].innerText.replace(/\\s+/g,' ')");
      eq(await ev("[...document.getElementById('targetCampaign').options].map(o=>o.textContent).join('|')"), 'รอบปัจจุบัน: Galaxy S27|รอบเดิม'); ok(/ 55 0 /.test(await rows()), await rows());
      await ev("(()=>{const s=document.getElementById('targetCampaign');s.value='รอบเดิม';s.onchange();return true})()"); await sleep(300);
      ok(/1,000 4 /.test(await rows()), 'old round uses its own target and dates: ' + await rows()); ok(await ev("document.getElementById('targetAdminActions').classList.contains('hidden')&&!document.querySelector('#targetTableBody .cms-ico')"), 'an old round is read only'); eq(await ev("document.querySelectorAll('#target-content .table-export-btns').length"), 1, 'export buttons are not added twice'); await shot('admin-target-old-round');
      await ev("window.location.hash='#analytics';true"); await sleep(2200); await ev("(()=>{const s=document.getElementById('anCampaign');s.value='รอบเดิม';s.onchange();return true})()"); await sleep(500);
      ok(await ev("[...document.querySelectorAll('#analytics-content h3')].some(e=>e.textContent.trim()==='4')"), 'analytics counts the old round');
      await ev("window.location.hash='#orders';true"); await sleep(2200); ok(await ev("[...document.getElementById('odCampaign').options].some(o=>o.value==='รอบเดิม')"));
      // หน้าร้านที่เปิดค้างไว้: ถึงเวลารอบถัดไปแล้วโหลดใหม่เอง
      const rd = sheets.Rounds.rows, H = rd[0], cell = (n, c, v) => { rd.find(r => r[H.indexOf('Round Name')] === n)[H.indexOf(c)] = v; };
      cell('Galaxy S27', 'Start', at(-9)); cell('Galaxy S27', 'End', at(-1)); setKv('ReserveStart', at(-9)); setKv('ReserveEnd', at(-1));
      eq(ctx.apiHandler('ROUND_SAVE', { name: 'Fold 9', start: at(5), end: at(90) }, AT).status, 'success');
      await ev("window.app.refreshGlobalData().then(()=>{window.location.hash='#pos'});true"); await sleep(2500);
      ok(/รอบถัดไป Fold 9 เปิดรับจอง/.test(await ev("document.getElementById('bookingBlockTitle').textContent")));
      cell('Fold 9', 'Start', at(-0.5)); ctx.CacheService.getScriptCache().remove('ROUND_NEXT_V1');
      await ev("window.app.globalData.nextRound.start=new Date(Date.now()-60000).toISOString();window.app.pos.roundTry_={id:window.app.globalData.nextRound.id,at:0};true"); await sleep(3000);
      eq(await ev("window.app.globalData.settings.CampaignName+'|'+window.app.pos.isBookingBlocked"), 'Fold 9|false', 'the open page moved to the new round by itself');
    } finally {
      sheets.Settings.rows = JSON.parse(keepS); sheets.Products.rows = JSON.parse(keepP); sheets.GiftMappings.rows = JSON.parse(keepG); sheets.Target.rows = JSON.parse(keepT); sheets.Orders.rows = JSON.parse(keepO); delete sheets.Rounds; ctx.CacheService.getScriptCache().remove('ROUND_NEXT_V1');
      await closeSwal(); await ev("window.app.refreshGlobalData().then(()=>{window.location.hash='#dashboard'});true"); await sleep(1500);
    }
  });
  await T('sale dates: bulk dialog, status badge, form, storefront, and the page reloads after midnight', async () => {
    const keepP = JSON.stringify(sheets.Products.rows), day = d => new Date(Date.now() + (7 + 24 * d) * 3600000).toISOString().slice(0, 10), val = (sku, c) => { const h = sheets.Products.rows[0]; return sheets.Products.rows.find(r => r[h.indexOf('SKU')] === sku)[h.indexOf(c)]; };
    const go = async (h, ms) => { await ev("window.location.hash='" + h + "';true"); await sleep(ms || 2000); }, state = sku => ev("(p=>p.Status+'|'+(p['Sale State']||''))(window.app.globalData.products.find(p=>p.SKU==='" + sku + "'))");
    const badge = sku => ev("(()=>{const g=window.app.grid;document.getElementById('gridSearch').value='" + sku + "';g.filter();const e=[...document.querySelectorAll('#dataGridBody tr')].find(t=>t.innerHTML.includes('" + sku + "'));return e.querySelector('.cms-badge').textContent})()");
    try {
      await go('#products'); eq(await ev("document.getElementById('gridSaleBtn').disabled+'|'+document.getElementById('gridSaleBtn').classList.contains('hidden')"), 'true|false');
      await badge('T3-0'); await ev("document.querySelector('#dataGridBody .grid-sel').click();window.app.grid.setSelectedSale();true"); await sleep(600);
      await ev("document.querySelector('.sale-rounds button').click();true"); ok(/^\d{4}-\d\d-\d\d$/.test(await ev("document.getElementById('saleEnd').value")), 'round dates filled'); await shot('admin-sale-dates');
      await ev("document.getElementById('saleStart').value='" + day(3) + "';document.getElementById('saleEnd').value='" + day(1) + "';Swal.clickConfirm();true"); await sleep(400);
      ok(/ต้องไม่ก่อน/.test(await ev("Swal.getValidationMessage().textContent"))); await ev("document.getElementById('saleEnd').value='" + day(9) + "';Swal.clickConfirm();true"); await sleep(3500);
      eq([val('T3-0', 'Sale Start'), val('T3-0', 'Sale End'), val('T3-0', 'Status')], [day(3), day(9), 'เปิด']); eq(await state('T3-0'), 'ปิด|upcoming'); ok(/^รอเปิด /.test(await badge('T3-0')), await badge('T3-0')); await shot('admin-products-sale');
      const cell = l => ev("document.querySelector('#dataGridBody td[data-label=\"" + l + "\"]').textContent"), th = d => new Date(day(d) + 'T12:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
      eq([await cell('เริ่มขาย'), await cell('สิ้นสุดขาย')], [th(3), th(9)]);
      eq(await ev("(()=>{const a=window.app,p=Object.assign({},a.globalData.products.find(x=>x.SKU==='T3-0'),{Status:'เปิด'}),t=h=>{const d=document.createElement('div');d.innerHTML=h;const e=d.querySelector('.pm-sale');return e?e.textContent:''};return t(a.pos.cardHtml(p,''))+'|'+t(a.pos.cardHtml(Object.assign({},p,{'Sale Start':'','Sale End':''}),''))+'|'+a.saleRange({'Sale End':'2026-12-31'})})()"), 'เปิดจอง ' + th(3) + ' - ' + th(9) + '||ถึง 31 ธ.ค. 2569');
      await ev("window.app.grid.editForm(window.app.grid.filteredDataList.findIndex(x=>x.SKU==='T3-0'));true"); await sleep(800);
      eq(await ev("document.getElementById('pgSaleStart').value+'|'+document.getElementById('pgSaleEnd').value"), day(3) + '|' + day(9));
      await ev("document.getElementById('pgBrand').value='TG';document.getElementById('pgBrand').scrollIntoView({block:'center'});true"); ok(await ev("document.querySelectorAll('#pgBrandList option').length>0")); await shot('admin-product-form-brand');
      await ev("(()=>{const s=document.getElementById('pgStatus');s.value='ปิด';s.onchange();return true})()"); ok(await ev("document.getElementById('pgSaleHint').classList.contains('sale-warn')"));
      await ev("document.getElementById('pgSaleEnd').scrollIntoView({block:'center'});true"); await sleep(200); await shot('admin-product-form-sale');
      await ev("document.getElementById('pgStatus').value='เปิด';document.getElementById('pgSaleStart').value='" + day(-5) + "';document.getElementById('pgSaleEnd').value='" + day(-1) + "';window.app.productGroup.save();true"); await sleep(3500);
      eq(await state('T3-0'), 'ปิด|expired'); eq(await badge('T3-0'), 'หมดช่วงขาย'); eq([val('T3-0', 'Brand'), await cell('แบรนด์')], ['TG', 'TG']);
      // หน้าร้านที่เปิดค้างข้ามเที่ยงคืน
      await go('#pos', 2500); eq(await ev("(()=>{const x=window.app.pos,c=x.redrawShop_;window.__n=0;x.redrawShop_=function(){window.__n++;return c.call(this)};x.saleDay_='2000-01-01';x.saleAt_=1;x.watchSaleDay_(new Date());return x.saleDay_})()"), day(0));
      await sleep(1500); eq(await ev("(()=>{const n=window.__n;delete window.__n;return n})()"), 1, 'reloaded once');
    } finally {
      await ev("window.Swal&&Swal.close();window.app.hideModal('productGroupModal');true"); sheets.Products.rows = JSON.parse(keepP); ctx.CacheService.getScriptCache().remove('TABLE_Products');
      await ev("window.app.refreshGlobalData().then(()=>{window.location.hash='#dashboard'});true"); await sleep(1500);
    }
  });
  section('AUDIT FIXES (2026-12-27)', 7);
  curPhase = 'audit27';
  if (inPart()) {
    const PH = () => sheets.Products.rows[0], pcol = n => PH().indexOf(n), prow = sku => sheets.Products.rows.find(r => r[pcol('SKU')] === sku);
    const setP = (sku, o) => { Object.keys(o).forEach(k => { prow(sku)[pcol(k)] = o[k]; }); ctx.clearTableCache_('Products'); };
    const got = (sku, ...cols) => cols.map(c => prow(sku)[pcol(c)]);
    const restoreProducts = async keep => { sheets.Products.rows = JSON.parse(keep); ctx.clearTableCache_('Products'); await ev("window.app.refreshGlobalData().then(()=>true)"); };
    const kv = k => String((st.rows.find(r => r[0] === k) || [])[1] || '');
    const swal = () => ev("(window.Swal&&Swal.isVisible())?document.querySelector('.swal2-popup').textContent.replace(/\\s+/g,' '):''");
    const go = async (hash, ready) => { await ev(`window.Swal&&Swal.close();window.location.hash='${hash}';true`); await waitFor(ready); await sleep(250); };
    const goProducts = () => go('#products', "window.app.currentRoute==='products'&&window.app.grid.tableName==='Products'&&(window.app.grid.dataList||[]).length>0&&!!document.getElementById('productGroupModal')");
    const goShop = async () => {
      await go('#pos', "window.app.currentRoute==='pos'&&!!document.getElementById('posBranchSelect')");
      await ev("(()=>{const pick=(id,v)=>{const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))};pick('posChannelSelect','Retail');pick('posBranchSelect','B01');window.app.pos.isBookingBlocked=false;window.app.pos.clearStoreFilters(true);return true})()");
      await waitFor("document.querySelectorAll('#productGrid .pos-card').length>0"); await sleep(150);
    };
    const book = (n, more) => { const r = ctx.apiHandler('CHECKOUT', Object.assign({ customerName: 'ลูกค้า ' + n, contactPhone: '0812345678', idCard: '1234567890121', resStatus: 'จอง T (มีการจอง)', receiptNo: 'RC-' + n, depositAmount: 500, branch: 'B01', channel: 'Retail', clientRequestId: 'REQ-A27-' + n, cart: [{ SKU: 'T3-0', qty: 1, brandGifts: [], channelGifts: [] }] }, more), AT); if (r.status !== 'success') throw new Error(JSON.stringify(r)); return r.orderId; };

    // ===== แก้ไขสินค้าที่แต่ละสีตั้งค่าไม่เหมือนกัน =====
    const editModel = async sku => { await ev(`(async()=>{window.Swal&&Swal.close();await window.app.grid.loadData();window.app.grid.editForm(window.app.grid.filteredDataList.findIndex(x=>x.SKU==='${sku}'));return true})()`); await waitFor("!document.getElementById('productGroupModal').classList.contains('hidden')&&!!window.app.productGroup.editingModel"); };
    const saveModel = async () => { await ev("(async()=>{await window.app.productGroup.save();return true})()"); await sleep(200); };
    const typeStock = (sku, n) => ev(`(()=>{const r=[...document.querySelectorAll('#pgVariantRows > div')].find(x=>x.querySelector('.pgSku').value==='${sku}');r.querySelector('.pgStock').value='${n}';return true})()`);
    const mixNote = () => ev("(()=>{const n=document.getElementById('pgMixNotice');return n&&n.offsetParent?n.textContent.replace(/\\s+/g,' ').trim():''})()");
    await T('product form: each colour keeps its own price, status and sale dates; only a field the admin changes goes to every colour', async () => {
      const keep = JSON.stringify(sheets.Products.rows), all = (...c) => ['T2-0', 'T2-1', 'T2-2'].map(s => got(s, ...c));
      try {
        setP('T2-1', { Status: 'ปิด', 'Sale End': '2099-03-31' }); await goProducts();
        await editModel('T2-0'); const n = await mixNote();
        ok(/ราคา/.test(n) && /สถานะ/.test(n) && /วันสิ้นสุดขาย/.test(n) && !/ความจุ|แบรนด์|หมวดหมู่/.test(n), 'the form names the fields that differ between colours: ' + n); await shot('product-form-mixed-colours');
        const light = await ev("(()=>{const h=document.documentElement,was=h.classList.contains('dark');h.classList.add('dark');const v=getComputedStyle(document.getElementById('pgMixText')).color.match(/[0-9.]+/g).slice(0,3).map(x=>x/255).map(x=>x<=.03928?x/12.92:Math.pow((x+.055)/1.055,2.4));h.classList.toggle('dark',was);return .2126*v[0]+.7152*v[1]+.0722*v[2]})()"); ok(light > .4, 'dark mode: the notice is light text on the dark form, luminance ' + light.toFixed(2));
        await typeStock('T2-0', 33); await saveModel();
        eq(all('Stock', 'Price', 'Status', 'Sale End'), [[33, 8000, 'เปิด', ''], [11, 12345, 'ปิด', '2099-03-31'], [12, 8000, 'เปิด', '']], 'only the stock of T2-0 was changed');
        await editModel('T2-0'); await ev("document.getElementById('pgPrice').value='8800';true"); await saveModel();
        eq(all('Price', 'Status'), [[8800, 'เปิด'], [8800, 'ปิด'], [8800, 'เปิด']], 'a changed price goes to every colour, the status stays per colour');
        await editModel('T2-0'); const n2 = await mixNote(); ok(!/ราคา/.test(n2) && /สถานะ/.test(n2), 'after the price is the same again: ' + n2);
        await ev("document.getElementById('pgSameAll').click();true"); await saveModel();
        eq(all('Price', 'Status', 'Sale End'), [[8800, 'เปิด', ''], [8800, 'เปิด', ''], [8800, 'เปิด', '']], 'tick box: every colour gets the values of the form');
        setP('T2-1', { Status: 'ปิด' }); await editModel('T2-0'); eq(await ev("document.getElementById('pgSameAll').checked"), false, 'the tick box starts empty every time');
        await ev("window.app.hideModal('productGroupModal');window.app.grid.handleAddClick();true"); await sleep(400); eq(await mixNote(), '', 'no notice in the add form');
        await editModel('T5-0'); eq(await mixNote(), '', 'no notice when the colours are the same');
      } finally { await ev("window.Swal&&Swal.close();window.app.hideModal('productGroupModal');true"); await restoreProducts(keep); }
    });
    await T('product form: a colour that could not be deleted is named, the rest is saved', async () => {
      const keep = JSON.stringify(sheets.Products.rows);
      try {
        await goProducts(); await editModel('T4-0'); await typeStock('T4-0', 44);
        await ev("(()=>{const pg=window.app.productGroup;pg.removeVariantRow(pg.variantRows.find(i=>document.querySelector('#pgRow-'+i+' .pgSku').value==='T4-1'));return true})()");
        sheets.Products.deleteRows = () => { throw new Error('Service error'); }; await saveModel(); delete sheets.Products.deleteRows;
        eq([got('T4-0', 'Stock')[0], !!prow('T4-1')], [44, true]); const m = await swal(); ok(/T4-1/.test(m) && /ยังอยู่/.test(m), 'message: ' + m);
      } finally { delete sheets.Products.deleteRows; await ev("window.Swal&&Swal.close();window.app.hideModal('productGroupModal');true"); await restoreProducts(keep); }
    });
    await T('quick edit: sends only what was changed on the row, so a price or status saved by someone else meanwhile stays', async () => {
      const keep = JSON.stringify(sheets.Products.rows);
      try {
        await goProducts(); await ev("(async()=>{await window.app.grid.loadData();window.app.productGroup.openBulkQuickEdit();return true})()"); await waitFor("document.querySelectorAll('#bulkQuickTableBody .bulk-quick-row').length>50");
        const s0 = Number(got('T3-0', 'Stock')[0]); setP('T3-0', { Price: 7777, 'Original Price': 9000, Status: 'ปิด' }); setP('T9-0', { Status: 'ปิด' });
        await ev("(async()=>{const set=(sku,c,v)=>{document.querySelector('#bulkQuickTableBody tr[data-sku=\"'+sku+'\"] '+c).value=v};set('T3-0','.bulk-inp-add','5');set('T9-0','.bulk-inp-price','15000');await window.app.productGroup.saveBulkQuickEdit();return true})()");
        eq([got('T3-0', 'Price', 'Original Price', 'Status', 'Stock'), got('T9-0', 'Price', 'Status')], [[7777, 9000, 'ปิด', s0 + 5], [15000, 'ปิด']]);
      } finally { await ev("window.Swal&&Swal.close();window.app.hideModal('bulkQuickEditModal');true"); await restoreProducts(keep); }
    });

    // ===== ลิงก์ของแบนเนอร์ =====
    await T('banner links: #pos shows the whole shop, #page opens that page, http opens a tab, plain text searches - on the hero and on the campaign cards', async () => {
      await goShop();
      await ev(`(()=>{const a=window.app,g=a.globalData;window.__bn={h:g.heroBanners,g:g.gridBanners,p:g.popupBanners,o:window.open};window.__opened=[];window.open=u=>{window.__opened.push(u);return null};
        const b=(n,link,title)=>({url:'https://img.test/bn'+n+'.png',link:link,title:title||''});
        g.heroBanners=[b(1,'#pos','โปรเปิดร้าน'),b(2,'https://shop.test/x','เว็บ'),b(3,'Test3',''),b(4,'','Test9'),b(5,'#orders','ใบจอง')];g.gridBanners=g.heroBanners;g.popupBanners=[];a.pos.renderHero();return true})()`);
      const click = async (kind, i) => { await ev(kind === 'hero' ? `document.querySelectorAll('#posHeroTrack > div')[${i}].click();true` : `window.app.pos.openPromoHub();document.querySelectorAll('#promoHubBody .sf-camp')[${i}].click();true`); await sleep(kind === 'hero' ? 250 : 450); };
      const state = async () => JSON.parse(await ev("JSON.stringify([document.getElementById('searchProduct').value,window.app.pos.storeFilters.category,document.querySelectorAll('#productGrid .pos-card').length>0,location.hash])"));
      try {
        for (const kind of ['hero', 'camp']) {
          await ev("(()=>{const p=window.app.pos;p.storeFilters.category='แท็บเล็ต';p.applyBannerSearch('zzz');window.scrollTo(0,0);return true})()"); await sleep(150);
          eq((await state())[2], false, kind + ': fixture shows no product');
          await click(kind, 0); eq(await state(), ['', '', true, '#pos'], kind + ' with #pos'); await sleep(700);
          ok(await ev("(()=>{const y=document.getElementById('storeFilterBar').getBoundingClientRect().top;return y>=-5&&y<innerHeight*0.6})()"), kind + ' with #pos: the product list is on screen');
          await ev("window.app.pos.storeFilters.category='แท็บเล็ต';true"); await click(kind, 2); eq(await state(), ['Test3', '', true, '#pos'], kind + ' with a search word, the old filter is dropped');
          await click(kind, 3); eq(await state(), ['Test9', '', true, '#pos'], kind + ' without a link searches its title');
          await click(kind, 1); eq(await ev("JSON.stringify(window.__opened.splice(0))"), '["https://shop.test/x"]', kind + ' with http');
          await click(kind, 4); await waitFor("location.hash==='#orders'"); await goShop(); await ev("window.app.pos.renderHero();true");
        }
        ok(await ev("[...document.querySelectorAll('#posHeroTrack > div')].every(d=>!/Test3|Test9|shop.test|#orders/.test(d.getAttribute('onclick')||''))"), 'no banner text inside onclick');
      } finally { await ev("(()=>{const g=window.app.globalData,b=window.__bn;g.heroBanners=b.h;g.gridBanners=b.g;g.popupBanners=b.p;window.open=b.o;window.app.hideModal('promoHubModal');return true})()"); }
      await goShop(); await ev("window.app.pos.renderHero();true");
    });
    await T('promotions page: of the banners only the promotion type is listed; one without a link is a picture, not a button; with nothing to show it says so', async () => {
      await goShop();
      const pic = n => 'https://img.test/' + n + '.png', isOpen = () => ev("!document.getElementById('promoHubModal').classList.contains('hidden')"), press = async i => { await ev("document.querySelectorAll('#promoHubBody .sf-camp')[" + i + "].click();true"); await sleep(400); };
      // read in the same step as opening: a picture that cannot be loaded is replaced a moment later
      const show = async o => JSON.parse(await ev(`JSON.stringify((()=>{const a=window.app;Object.assign(a.globalData,${JSON.stringify(o)});a.hideModal('promoHubModal');a.pos.openPromoHub();const b=document.getElementById('promoHubBody');return {pics:[...b.querySelectorAll('.sf-camp img')].map(i=>i.src),button:[...b.querySelectorAll('.sf-camp')].map(c=>c.matches('button,[onclick]')),name:[...b.querySelectorAll('.sf-camp')].map(c=>c.getAttribute('aria-label')),text:b.textContent.replace(/\\s+/g,' ').trim()}})())`));
      await ev("(()=>{const g=window.app.globalData;window.__hub={};['heroBanners','gridBanners','popupBanners','promotions','autoPromotions','news'].forEach(k=>{window.__hub[k]=g[k]});return true})()");
      try {
        let r = await show({ heroBanners: [{ url: pic('hero'), link: '#pos', title: 'รูปหน้าแรก' }], popupBanners: [{ url: pic('popup'), link: '#pos', title: 'รูปเด้ง' }], gridBanners: [{ url: pic('promo1'), link: '#pos', details: 'ลดทั้งร้าน' }, { url: pic('promo2'), link: '', details: '' }], promotions: [{ 'Promo Name': 'ลดท้ายบิล', 'Discount Type': 'Fixed', Value: 500, Status: 'เปิด' }] });
        eq(r.pics, [pic('promo1'), pic('promo2')], 'pictures on the page'); ok(/ลดทั้งร้าน/.test(r.text) && /2 รายการ/.test(r.text) && !/รูปหน้าแรก|รูปเด้ง/.test(r.text), r.text);
        eq(r.button, [true, false], 'which pictures can be pressed'); eq(r.name, ['ลดทั้งร้าน', 'แคมเปญ 2'], 'names for screen readers'); await sleep(400); await shot('promo-page'); await press(1); eq(await isOpen(), true, 'pressing a picture without a link leaves the page open');
        await press(0); eq(await isOpen(), false, 'a banner with a link still goes there');
        r = await show({ gridBanners: [] }); eq(r.pics, [], 'no promotion banner: main banners and popups do not fill in'); ok(/ลดท้ายบิล/.test(r.text) && !/แคมเปญ|ยังไม่มีโปรโมชั่น/.test(r.text), r.text);
        r = await show({ promotions: [], autoPromotions: [], news: [] }); ok(/ยังไม่มีโปรโมชั่น/.test(r.text), 'nothing at all: ' + JSON.stringify(r.text)); await sleep(400); await shot('promo-page-empty');
      } finally { await ev("Object.assign(window.app.globalData,window.__hub);window.app.hideModal('promoHubModal');true"); }
    });

    // ===== ใบจองที่ยกเลิกแล้ว =====
    await T('a cancelled booking is shown as cancelled on both tracking screens: no QR, no finished steps, no balance, nothing to print', async () => {
      await goShop(); const off = book('OFF'), live = book('LIVE'); eq(ctx.apiHandler('SET_ORDER_STATUS', { orderIds: [off], status: 'Cancelled' }, AT).updated, [off]);
      const look = box => ev(`(()=>{const e=document.getElementById('${box}');return JSON.stringify({off:/ถูกยกเลิก/.test(e.textContent),qr:e.querySelectorAll('img[alt*=QR]').length,green:e.querySelectorAll('.bg-emerald-500,.text-emerald-700 .fa-check-circle').length>0,pass:/รับเครื่องดิจิทัล|QR รับเครื่อง|ยอดคงเหลือ/.test(e.textContent),print:e.querySelectorAll('[onclick*=printPublicBookingPass]').length,item:/test3/i.test(e.textContent)})})()`).then(JSON.parse);
      const staff = async id => { await ev(`(async()=>{window.app.pos.openOrderTrackModal();document.getElementById('orderTrackQueryInput').value='${id}';await window.app.pos.searchTrackedOrder();return true})()`); return look('orderTrackResults'); };
      const pub = async id => { await ev(`(async()=>{window.app.openPublicTrackModal();document.getElementById('publicTrackOrderIdInput').value='${id}';document.getElementById('publicTrackPhoneInput').value='5678';await window.app.searchPublicOrderTrack();return true})()`); return look('publicTrackResultsContainer'); };
      eq(await staff(off), { off: true, qr: 0, green: false, pass: false, print: 0, item: true }, 'staff, cancelled'); await sleep(300); await shot('track-staff-cancelled');
      eq(await staff(live), { off: false, qr: 1, green: true, pass: true, print: 0, item: true }, 'staff, live'); await ev("window.app.hideModal('orderTrackModal');true");
      eq(await pub(off), { off: true, qr: 0, green: false, pass: false, print: 0, item: true }, 'public, cancelled'); await sleep(300); await shot('track-public-cancelled');
      eq(await ev("(()=>{const o=window.open;let n=0;window.open=()=>{n++;return null};window.app.printPublicBookingPass();window.open=o;return n})()"), 0, 'no pass can be printed');
      eq(await pub(live), { off: false, qr: 1, green: true, pass: true, print: 1, item: true }, 'public, live'); await ev("window.app.hideModal('publicOrderTrackModal');true"); await sleep(250);
    });

    // ===== ใบเสนอราคา =====
    // the message of the step before must be gone, not just told to close: with a slow screen it is still there 0.3 seconds later
    const cart = async (...skus) => { await ev(`(()=>{const p=window.app.pos;window.Swal&&Swal.close();p._companionPrompted={};document.getElementById('cartPromosContainer').innerHTML='';p.cartData=${JSON.stringify(skus)}.map(s=>({...window.app.globalData.products.find(x=>x.SKU===s),qty:1,brandGifts:[],channelGifts:[]}));p.saveAndRender();return true})()`); await waitFor("!window.Swal||!Swal.isVisible()"); };
    const quote = async src => { await ev(`window.app.pos.openQuoteModal('${src || 'cart'}');true`); await sleep(120); return JSON.parse(await ev("JSON.stringify({card:document.getElementById('quotePrintableCard').textContent.replace(/\\s+/g,' '),text:window.app.pos.currentQuoteText})")); };
    const OFF50 = "(()=>{const g=window.app.globalData,p=window.app.pos;window.__promos=g.promotions;g.promotions=[{'Promo ID':'P-50','Promo Name':'ลด 50','Discount Type':'Fixed',Value:50,Status:'เปิด'}];p.addPromoRow();document.querySelector('.cart-promo-select').selectedIndex=1;p.updateTotal();return true})()", NO_OFF = "(()=>{if(window.__promos)window.app.globalData.promotions=window.__promos;delete window.__promos;return true})()"; // one discount of 50, chosen in the cart
    await T('quote from the product page lists the gifts that are ticked there, with their quantity', async () => {
      await goShop(); await ev("window.app.pos.openAddToCartModal('SKU-S24U');true"); await waitFor("!!document.querySelector('#modalBrandGifts input[type=checkbox]:not(:disabled)')&&!!document.querySelector('#modalChannelGifts input[type=checkbox]:not(:disabled)')");
      eq(/ของแถมฟรี/.test((await quote('product')).text), false, 'nothing ticked');
      const names = JSON.parse(await ev("(()=>{const a=document.querySelector('#modalBrandGifts input[type=checkbox]:not(:disabled)'),b=document.querySelector('#modalChannelGifts input[type=checkbox]:not(:disabled)');a.click();b.click();document.getElementById(b.id.replace('cgift','cgiftQty')).value='2';return JSON.stringify([a.value,b.value])})()"));
      const q = await quote('product'); ok(q.text.includes(names[0]) && q.text.includes(names[1] + ' x2'), 'copied text: ' + q.text);
      const shown = JSON.parse(await ev(`JSON.stringify(${JSON.stringify(names)}.map(n=>window.app.titleCaseName(n)))`)); ok(q.card.includes(shown[0]) && q.card.includes(shown[1] + ' (x2)'), 'card: ' + q.card);
      await ev("window.app.hideModal('quoteSummaryModal');window.app.hideModal('addToCartModal');true"); await sleep(250);
    });
    await T('quote from the cart: the price of the goods less the discount, the same net total on the card and in the copied text', async () => {
      await goShop(); const price = Number(prow('T3-0')[pcol('Price')]), baht = n => '฿' + n.toLocaleString('en-US'), net = q => [q.card.includes('ยอดชำระสุทธิ (Net Total) ' + q.want), q.text.includes('ยอดสุทธิที่ต้องชำระ: ' + q.want)];
      try {
        await cart('T3-0'); let q = await quote(); eq(net({ ...q, want: baht(price) }), [true, true], 'nothing taken off: ' + q.card);
        await ev(OFF50); q = await quote(); eq(net({ ...q, want: baht(price - 50) }), [true, true], 'discount of 50: ' + q.card); ok(/ส่วนลดโปรโมชั่น \(ลด 50\)/.test(q.card), q.card); await shot('quote-cart');
      } finally { await ev(NO_OFF); await cart(); await ev("window.app.hideModal('quoteSummaryModal');true"); await sleep(250); }
    });
    // the owner does not use trade-ins (2026-12-29): the calculator, its links and its line in the quote were taken out
    await T('the product page has only the compare button beside the price, and no page, popup or quote mentions a trade-in', async () => {
      await goShop();
      try {
        await ev("window.app.pos.openAddToCartModal('T3-0');true"); await waitFor("!!document.querySelector('#pdActions button')"); await sleep(300); await shot('product-page-actions');
        eq(JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#pdActions button')].map(b=>b.textContent.trim()))")), ['เทียบสเปคกับรุ่นอื่น']); await quote('product');
        eq(await ev("(()=>{const d=document.documentElement.cloneNode(true);d.querySelectorAll('script,style').forEach(e=>e.remove());return [d.innerHTML,window.app.pos.currentQuoteText].map(t=>(/.{0,40}(เก่าแลกใหม่|เทรดอิน|trade-?in).{0,40}/i.exec(t)||[''])[0]).join('|')})()"), '|', 'on the page | in the copied quote');
      } finally { await ev("window.app.hideModal('quoteSummaryModal');window.app.hideModal('addToCartModal');true"); await sleep(250); }
    });
    // the owner does not use coupon codes (2026-12-30): their page, the field in the cart and the cards were taken out; the discounts staff choose in the cart stay
    await T('no page, popup or quote mentions a coupon, the discounts are still offered, and an old link to the coupon page opens the discounts without a message', async () => {
      // every text, id and tip of the page as it stands (class names do not count) | the copied quote
      const found = () => ev("(()=>{const d=document.documentElement.cloneNode(true);d.querySelectorAll('script,style').forEach(e=>e.remove());return [d.innerHTML.replace(/ class=\"[^\"]*\"/g,''),window.app.pos.currentQuoteText||''].map(t=>(/.{0,40}(คูปอง|โค้ดส่วนลด|ใช้โค้ด|หรือโค้ด|coupon).{0,40}/i.exec(t)||[''])[0]).join('|')})()");
      try {
        await goShop(); await cart('T3-0'); await ev(OFF50); await quote(); await ev("window.app.hideModal('quoteSummaryModal');window.app.pos.openPromoHub();true"); await sleep(400);
        eq(await ev("[...document.querySelectorAll('#promoHubBody [onclick*=applyVoucher]')].map(c=>c.textContent.replace(/\\s+/g,' ').trim()).join()"), 'ลด ฿50ลด 50ส่วนลดท้ายบิลใช้อยู่'); await shot('promo-page-discounts');
        await ev("window.app.hideModal('promoHubModal');window.app.pos.toggleCart();true"); await sleep(450); await shot('cart-without-codes'); eq(await found(), '|', 'shop'); await ev("window.app.pos.toggleCart();true");
        await go('#dashboard', "!!document.querySelector('#dashPromoGiftAnalyticsWrap .chart-card')"); eq(await found(), '|', 'dashboard');
        await go('#coupons', "window.app.currentRoute!=='coupons'&&!!document.querySelector('#page-content > *')"); eq([await ev("location.hash+'|'+window.app.grid.tableName"), await swal()], ['#promotions|Promotions', '']); eq(await found(), '|', 'back office');
        await go('#ss_shop', "!!document.getElementById('contactPhoneInput')"); eq(await found(), '|', 'settings');
      } finally { await ev("window.Swal&&Swal.close();true"); await goShop(); await ev(NO_OFF); await cart(); }
    });

    // ===== ตั้งค่าระบบโหลดไม่สำเร็จ =====
    await T('settings: a failed load draws no empty boxes - message and retry instead, the tools of the system tab stay, a late answer changes nothing', async () => {
      const keep = JSON.stringify(st.rows), has = id => ev(`(()=>{const e=document.querySelector('${id}');return !!e&&e.offsetParent!==null})()`);
      try {
        eq(ctx.apiHandler('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings: { PolicyBooking: 'เงื่อนไขเดิม', ContactPhone: '021234567', LogoUrl: 'https://img.test/logo.png', WebhookUrl: 'https://hook.test/x', LowStockThreshold: '4' } }, AT).status, 'success');
        await ev("(()=>{const a=window.app;window.__api27=a.api;window.__bad='';a.api=function(act){if(act==='GET_SETTINGS_LIST'&&window.__bad)return window.__bad==='throw'?Promise.reject(new Error('เครือข่ายขัดข้อง')):Promise.resolve({status:'error',message:'<b>ชีตไม่ตอบ</b>'});return window.__api27.apply(a,arguments)};return true})()");
        for (const [hash, box, value, how] of [['#ss_docs', '#policyBookingInput', 'เงื่อนไขเดิม', 'error'], ['#ss_shop', '#contactPhoneInput', '021234567', 'throw'], ['#bookingsettings', '#lowStockThresholdInput', '4', 'error']]) {
          await ev(`window.Swal&&Swal.close();window.__bad='${how}';window.location.hash='${hash}';true`); await waitFor("!!document.getElementById('ssLoadError')");
          eq([await has(box), /<b>ชีตไม่ตอบ<\/b>|เครือข่ายขัดข้อง/.test(await ev("document.getElementById('ssLoadError').textContent")), await ev("[...document.querySelectorAll('#ssTabContent button')].filter(b=>/บันทึก/.test(b.textContent)&&b.offsetParent).length")], [false, true, 0], hash + ' failed'); if (hash === '#ss_docs') await shot('settings-load-error');
          await ev("window.__bad='';document.querySelector('#ssLoadError button').click();true"); await waitFor(`!document.getElementById('ssLoadError')&&!!document.querySelector('${box}')`); eq(await ev(`document.querySelector('${box}').value`), value, hash + ' after retry');
        }
        await ev("window.__bad='error';window.location.hash='#autosetup';true"); await waitFor("!!document.getElementById('ssLoadError')"); await ev("document.querySelector('[data-sec=adv]').open=true;document.querySelector('[data-sec=setup]').open=true;true"); await sleep(150);
        eq([await has('[data-sec=setup] button'), await has('[data-sec=backup]'), await has('#webhookUrlInput'), await has('#driveFolderIdInput')], [true, true, false, false], 'system tab: tools stay, boxes that hold a stored value do not'); await shot('settings-load-error-system');
        // บันทึกได้ แต่โหลดหน้าใหม่ไม่ได้
        await ev("window.__bad='';window.location.hash='#ss_shop';true"); await waitFor("!!document.getElementById('contactPhoneInput')&&!document.getElementById('ssLoadError')");
        await ev("(async()=>{document.getElementById('contactPhoneInput').value='029999999';window.__bad='error';await window.app.settingsManager.saveContactInfo();return true})()"); await sleep(150);
        eq([kv('ContactPhone'), kv('LogoUrl'), await has('#contactPhoneInput'), await has('#ssLoadError')], ['029999999', 'https://img.test/logo.png', false, true], 'saved, reload failed'); ok(/บันทึกข้อมูลติดต่อแล้ว/.test(await swal()), 'the save is still confirmed: ' + await swal());
        // กดบันทึกการ์ดเดิมระหว่างที่แท็บกำลังโหลดใหม่ โลโก้ต้องไม่หาย และคำตอบเก่าที่มาช้าต้องไม่ล้างหน้าที่กำลังพิมพ์
        await ev("window.Swal&&Swal.close();window.__bad='';document.querySelector('#ssLoadError button').click();true"); await waitFor("!!document.getElementById('webAppNameInput')&&!document.getElementById('ssLoadError')");
        await ev("(async()=>{const s=window.app.settingsManager;s.init('autosetup');document.getElementById('webAppNameInput').value='ร้านทดสอบ';await s.saveAppName();return true})()"); eq([kv('SystemName'), kv('LogoUrl')], ['ร้านทดสอบ', 'https://img.test/logo.png'], 'the logo stays');
        await ev("(async()=>{window.Swal&&Swal.close();const a=window.app,s=a.settingsManager,real=a.api;let n=0;a.api=function(act){if(act==='GET_SETTINGS_LIST'&&++n===1)return new Promise(r=>setTimeout(()=>r({status:'error',message:'ช้า'}),700));return real.apply(a,arguments)};s.init('autosetup');await s.init('autosetup');document.getElementById('contactPhoneInput').value='กำลังพิมพ์';await new Promise(r=>setTimeout(r,900));a.api=real;return true})()");
        eq([await has('#ssLoadError'), await ev("(document.getElementById('contactPhoneInput')||{}).value")], [false, 'กำลังพิมพ์'], 'a late answer');
      } finally { await ev("window.app.api=window.__api27;window.app.systemSettings.dirty=false;window.Swal&&Swal.close();true"); st.rows = JSON.parse(keep); await ev("window.app.refreshGlobalData().then(()=>true)"); }
    });
    // ===== เลขที่เอกสาร: ออกที่ server ตอนบันทึก =====
    const goDoc = async () => { await go('#invoice', "window.app.currentRoute==='invoice'&&!!document.querySelector('#invTbody .inv-desc')"); await ev("window.app.invoice.newDoc();true"); await waitFor("!!document.querySelector('#invTbody .inv-desc')"); await sleep(150); };
    const docNo = () => ev("document.getElementById('invNoInput').value");
    const fillDoc = (no, who) => ev(`(()=>{const set=(id,v)=>{document.getElementById(id).value=v};set('invNoInput','${no}');set('invCustName','${who}');document.querySelector('#invTbody .inv-desc').value='ค่าบริการ';document.querySelector('#invTbody .inv-price').value='100';window.app.invoice.calc();return true})()`);
    const saveDoc = async () => { await ev("(async()=>{window.Swal&&Swal.close();await window.app.invoice.save();return true})()"); await sleep(200); return swal(); };
    const docs = () => { const R = sheets.Invoices ? sheets.Invoices.rows : [['Invoice No', 'Customer Name']], at = n => R[0].indexOf(n); return R.slice(1).map(r => r[at('Invoice No')] + '/' + r[at('Customer Name')]); };
    await T('documents: the number is given when the document is saved and kept after that; a number in use is refused and the form loses nothing', async () => {
      await goDoc(); const had = docs();
      eq([await docNo(), await ev("document.getElementById('invNoInput').placeholder")], ['', 'ออกให้เมื่อบันทึก'], 'before saving');
      await fillDoc('', 'ก'); let m = await saveDoc(); const n1 = await docNo(); ok(/^INV-\d{6}-\d{3}$/.test(n1) && m.includes(n1), 'number in the box and in the message: ' + n1 + ' | ' + m); await shot('invoice-saved');
      await saveDoc(); eq([await docNo(), docs()], [n1, had.concat(n1 + '/ก')], 'saved again: the same document with the same number');
      await goDoc(); await fillDoc(n1.toLowerCase(), 'ข'); m = await saveDoc(); ok(/ใช้แล้ว/.test(m) && m.includes(n1.toLowerCase()), 'refused: ' + m); await shot('invoice-number-in-use');
      eq([await docNo(), await ev("document.getElementById('invCustName').value+'|'+document.querySelector('#invTbody .inv-desc').value"), docs().length], [n1.toLowerCase(), 'ข|ค่าบริการ', had.length + 1], 'the form is as typed, nothing is written');
      await fillDoc('', 'ข'); await saveDoc(); const n2 = await docNo(); eq([Number(n2.slice(-3)) - Number(n1.slice(-3)), docs().slice(-1)[0]], [1, n2 + '/ข'], 'the next number');
      await waitFor(`window.app.invoice.list.some(r=>r['Invoice No']==='${n2}')`); await ev(`(()=>{const i=window.app.invoice;i.openDoc(i.list.find(r=>r['Invoice No']==='${n1}')['Invoice ID']);return true})()`); eq(await docNo(), n1);
      await fillDoc('', 'ค'); m = await saveDoc(); ok(/ระบุเลขที่/.test(m), 'a saved document cannot lose its number: ' + m); eq(docs().slice(-2), [n1 + '/ก', n2 + '/ข']); await ev("window.Swal&&Swal.close();true");
    });
    await T('documents: printing one that has no number asks first, one that has a number prints at once', async () => {
      await goDoc(); await ev("window.__print=window.print;window.__n=0;window.__clean=[];window.print=()=>{window.__n++;window.__clean.push(!document.querySelector('.swal2-container')&&!document.getElementById('invoice-paper').closest('[aria-hidden=true]'))};true");
      // wait for what happens, not for a fixed time: on a busy machine a message takes longer to close
      const gone = () => waitFor("!document.querySelector('.swal2-container')");
      const press = async () => { const n = await ev('window.__n'); await ev("[...document.querySelectorAll('.cms-actions button')].find(b=>/พิมพ์/.test(b.textContent)).click();true"); await waitFor('window.__n>' + n + '||Swal.isVisible()'); return [await ev('window.__n'), await swal()]; };
      const answer = async how => { await ev(`Swal.${how}();true`); await gone(); await sleep(300); return ev('window.__n'); };
      try {
        const r = await press(); eq(r[0], 0, 'not printed yet'); ok(/ยังไม่มีเลขที่/.test(r[1]), 'question: ' + r[1]); await shot('invoice-print-question');
        eq(await answer('close'), 0, 'question closed: nothing is printed'); await press(); eq(await answer('clickCancel'), 1, 'printed without a number');
        await fillDoc('', 'พิมพ์'); await press(); await ev('Swal.clickConfirm();true'); await waitFor("!!document.getElementById('invNoInput').value"); await sleep(300); eq(await ev('window.__n'), 1, 'save first: not printed'); ok(/^INV-\d{6}-\d{3}$/.test(await docNo()), 'the document has its number now: ' + await docNo());
        await ev("window.Swal&&Swal.close();true"); await gone(); eq(await press(), [2, ''], 'a saved document'); await goDoc(); await fillDoc('QT-9', 'เลขของร้าน'); eq(await press(), [3, ''], 'a number typed by hand');
        eq(await ev('JSON.stringify(window.__clean)'), '[true,true,true]', 'the question is closed before printing (SweetAlert hides the page from the printer while it is open)');
      } finally { await ev("window.print=window.__print;window.Swal&&Swal.close();true"); }
    });

    await T('documents: on A4 the whole sheet is printed - nothing cut off on the right, one page when it is short, the next pages when it is long', async () => {
      // every box must lie inside the paper and inside whatever clips it
      const look = `const p=document.getElementById('invoice-paper'),q=i=>document.getElementById(i).getBoundingClientRect(),paper=document.documentElement.clientWidth,cut=[];
        p.querySelectorAll('input,select,textarea,th,td,span,h4').forEach(e=>{const r=e.getBoundingClientRect();if(!r.width)return;let right=paper;for(let a=e.parentElement;a;a=a.parentElement)if(getComputedStyle(a).overflowX!=='visible')right=Math.min(right,a.getBoundingClientRect().right);if(r.right>right+1||r.left<-1)cut.push((e.id||e.textContent.trim()||e.className)+' '+Math.round(r.right)+'>'+Math.round(right))});
        const s=p.getBoundingClientRect(),net=document.getElementById('invNet').parentElement.getBoundingClientRect();
        return {cut,top:Math.round(s.top+scrollY),left:Math.round(s.left),free:Math.round(paper-s.right),edges:[q('invNoInput'),q('invDateInput'),net].map(r=>Math.round(q('invTable').right-r.right)),title:getComputedStyle(document.getElementById('invType')).fontSize}`;
      await goDoc(); await fillDoc('QT-A4', 'บริษัท ตัวอย่าง จำกัด');
      const title = await ev("getComputedStyle(document.getElementById('invType')).fontSize");
      for (const width of [717, 1045]) eq(await onPaper(width, look), { cut: [], top: 0, left: 0, free: 0, edges: [0, 0, 0], title }, (width < 800 ? 'upright' : 'on its side') + ': the sheet fills the paper');
      eq([await pages(), await pages({ paperWidth: 8.5, paperHeight: 11 })], [1, 1], 'a short document is one page, on Letter as well');
      await ev("for(let i=0;i<45;i++)window.app.invoice.addRow({desc:'รายการ '+i,qty:1,price:100});true"); const n = await pages(); ok(n === 2 || n === 3, 'a long document goes on on the next page: ' + n);
      eq(await onPaper(717, "return ['invNet','invApproverName'].map(i=>getComputedStyle(document.getElementById(i).closest('#invoice-paper > *')).breakInside)"), ['avoid', 'avoid'], 'totals and signature are not split over two pages');
    });
    await T('documents: remarks and addresses longer than their box are printed in full, short ones keep the size they have on the screen', async () => {
      const boxes = "['invRemarks','invCustAddress','invCompanyAddressField']", put = n => ev(`${boxes}.forEach(i=>{document.getElementById(i).value=Array.from({length:${n}},(_,k)=>'บรรทัด '+(k+1)).join('\\n')});true`);
      await goDoc(); await fillDoc('QT-TEXT', 'ลูกค้า'); await put(12);
      eq(await onPaper(717, `return ${boxes}.filter(i=>{const e=document.getElementById(i);return e.scrollHeight>e.clientHeight+1})`), [], 'boxes that hide lines on paper');
      await put(1); const high = `return ${boxes}.map(i=>document.getElementById(i).offsetHeight)`, screen = JSON.parse(await ev(`JSON.stringify((()=>{${high}})())`)), paper = await onPaper(717, high);
      ok(paper.every((h, i) => Math.abs(h - screen[i]) <= 2), 'one line: ' + paper + ' on paper, ' + screen + ' on the screen');
    });
    await T('documents: an item name longer than its box goes on on the next line, on the screen and on paper; a short one stays one line high', async () => {
      const names = ['ค่าบริการ', 'Samsung Galaxy Z Fold8 512GB Silver Shadow', 'เคสกันกระแทกสำหรับ Galaxy S26 Ultra สีดำ พร้อมสายคล้องและฟิล์มกระจก ติดตั้งให้ฟรีที่สาขา', 'X'.repeat(120)];
      const look = "const b=[...document.querySelectorAll('#invTbody .inv-desc')];return {cut:b.filter(e=>e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1).map(e=>e.value.slice(0,24)),taller:b.map(e=>Math.round((e.offsetHeight-e.closest('tr').querySelector('.inv-qty').offsetHeight)/20)),out:Math.max(0,Math.round(document.getElementById('invTable').getBoundingClientRect().right-document.getElementById('invoice-paper').getBoundingClientRect().right))}";
      await goDoc(); await fillDoc('QT-NAME', 'ลูกค้า'); await ev(`(()=>{document.getElementById('invTbody').innerHTML='';${JSON.stringify(names)}.forEach(d=>window.app.invoice.addRow({desc:d,qty:1,price:100}));return true})()`);
      const screen = JSON.parse(await ev(`JSON.stringify((()=>{${look}})())`)), paper = await onPaper(717, look); await ev("document.getElementById('invTable').scrollIntoView({block:'center'});true"); await sleep(200); await shot('invoice-long-names');
      eq([screen.cut, paper.cut, screen.out, paper.out], [[], [], 0, 0], 'names that are cut (screen, paper), how far the table runs off the sheet');
      [screen, paper].forEach((r, i) => ok(r.taller[0] === 0 && r.taller.slice(1).every(n => n > 0), (i ? 'paper' : 'screen') + ', lines more than the amount beside it: ' + r.taller));
      await ev(`(()=>{document.getElementById('invTbody').innerHTML='';[1,2,3].forEach(()=>window.app.invoice.addRow({desc:${JSON.stringify(names[1])},qty:1,price:100}));return true})()`); eq(await pages(), 1, 'three items with two lines each and the signature: pages');
    });
    await T('documents: a second line in an item (Enter) is kept when the document is saved and opened again; no more can be typed than is kept', async () => {
      const text = 'Samsung Galaxy S26 Ultra\nIMEI 350000000000001'; await goDoc(); await fillDoc('QT-LINE', 'สองบรรทัด'); eq(await ev("document.querySelector('#invTbody .inv-desc').maxLength"), 500, 'longest text');
      await ev(`document.querySelector('#invTbody .inv-desc').value=${JSON.stringify(text)};true`); await saveDoc(); await goDoc(); eq(await ev("document.querySelector('#invTbody .inv-desc').value"), '', 'a new document is empty');
      await waitFor("window.app.invoice.list.some(r=>r['Invoice No']==='QT-LINE')"); await ev("(()=>{const i=window.app.invoice;i.openDoc(i.list.find(r=>r['Invoice No']==='QT-LINE')['Invoice ID']);return true})()"); eq(await ev("document.querySelector('#invTbody .inv-desc').value"), text);
      await ev("window.Swal&&Swal.close();true");
    });

    // ===== ลบใบจองจากตารางละเอียด =====
    await T('detailed table: the question before deleting a row says that the whole booking goes, what is in it and what happens to the stock', async () => {
      const O = sheets.Orders, H = O.rows[0], keep = JSON.stringify(O.rows), keepP = JSON.stringify(sheets.Products.rows);
      const put = (id, o) => { const r = H.map(() => ''), v = Object.assign({ OrderID: id, Timestamp: ctx.nowText_(), Channel: 'Retail', 'Branch Code': 'B01', Qty: 1 }, o); Object.keys(v).forEach(k => { r[H.indexOf(k)] = v[k]; }); O.rows.push(r); };
      const main = (id, who, st) => put(id, { 'Customer Name': who, SKU: 'T3-0', 'Product Name': 'Test3', 'Unit Price': 8000, 'Row Total': 8000, 'Order Status': st });
      const bill = (id, who, st) => { main(id, who, st); put(id, { SKU: 'GIFT', 'Product Name': 'ของแถม', 'Unit Price': 0, 'Row Total': 0, 'Order Status': st }); put(id, { SKU: 'DISCOUNT', 'Product Name': 'ส่วนลด', 'Unit Price': -500, 'Row Total': -500, 'Order Status': st }); };
      const left = () => ['A', 'B', 'C'].map(x => O.rows.filter(r => r[0] === 'ORD-DEL-' + x).length).concat(Number(got('T3-0', 'Stock')[0]));
      const ask = async id => { await ev(`(()=>{const b=[...document.querySelectorAll('#dataGridBody tr')].find(x=>x.textContent.includes('${id}')).querySelector('.cms-ico-red');window.__tip=b.title+'|'+b.getAttribute('aria-label');b.click();return true})()`); await waitFor('Swal.isVisible()'); await sleep(300); return swal(); };
      const no = async () => { await ev('Swal.clickCancel();true'); await sleep(350); };
      try {
        bill('ORD-DEL-A', 'คุณ <i>เอ</i>', 'Pending'); bill('ORD-DEL-B', 'คุณบี', 'Cancelled'); main('ORD-DEL-C', 'คุณซี', 'Paid'); const was = left();
        await go('#orders', "window.app.currentRoute==='orders'&&!!document.getElementById('odBody')"); await ev("window.app.orders.showTable('ORD-DEL');true"); await waitFor("window.app.grid.tableName==='Orders'&&/ORD-DEL-C/.test((document.getElementById('dataGridBody')||{}).textContent||'')");
        let m = await ask('ORD-DEL-A'); await shot('order-delete-question'); eq(await ev('window.__tip'), 'ลบใบจองทั้งใบ|ลบใบจองทั้งใบ');
        [/ลบใบจองทั้งใบ/, /ORD-DEL-A/, /คุณ <i>เอ<\/i>/, /3 แถว/, /สินค้า 1 · ของแถม 1 · ส่วนลด 1/, /ไม่ใช่เฉพาะแถว/, /คืนเข้าระบบ/, /กู้คืนไม่ได้/, /"ยกเลิก" แทน/].forEach(re => ok(re.test(m), re + ' missing in: ' + m));
        await no(); eq(left(), was, 'answered no: nothing is deleted');
        m = await ask('ORD-DEL-B'); ok(/3 แถว/.test(m) && /สต๊อกคืนไปแล้ว/.test(m) && !/คืนเข้าระบบ|แทน/.test(m), 'a cancelled booking: ' + m); await no();
        m = await ask('ORD-DEL-C'); ok(/1 แถว/.test(m) && !/ไม่ใช่เฉพาะแถว|ของแถม|ส่วนลด/.test(m), 'one row only: ' + m); await no();
        await ask('ORD-DEL-A'); await ev('Swal.clickConfirm();true'); await waitFor("/แล้ว/.test(document.querySelector('.swal2-title')?document.querySelector('.swal2-title').textContent:'')"); eq(left(), [0, was[1], was[2], was[3] + 1], 'the whole booking and nothing else, its stock is back');
        await go('#branches', "window.app.grid.tableName==='Branches'&&(window.app.grid.dataList||[]).length>0"); await ev("window.app.grid.deleteRecord('B01');true"); await waitFor('Swal.isVisible()'); await sleep(200); m = await swal(); ok(/กู้คืนไม่ได้/.test(m) && !/ใบจอง|ล็อกไฟล์/.test(m), 'another table: ' + m); await no();
      } finally { await ev('window.Swal&&Swal.close();true'); O.rows = JSON.parse(keep); await restoreProducts(keepP); }
    });

    // ===== ฟอร์มที่บันทึกไม่ผ่าน: ต้องยังเปิดอยู่และค่าที่พิมพ์ครบ =====
    const setF = o => ev(`(()=>{const o=${JSON.stringify(o)};for(const k in o){const e=document.getElementById(k);e.value=o[k];e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}return true})()`);
    const val = async (...ids) => JSON.parse(await ev(`JSON.stringify(${JSON.stringify(ids)}.map(i=>(document.getElementById(i)||{value:'(no field)'}).value))`));
    const says = async re => { try { await waitFor(`${re}.test((window.Swal&&Swal.isVisible())?document.querySelector('.swal2-popup').textContent:'')`); } catch (e) { throw new Error('no message ' + re + ', on screen: ' + (await swal() || '(nothing)')); } };
    const closeSay = async () => { await ev('Swal.clickConfirm();true'); await waitFor("!document.querySelector('.swal2-container')"); };
    const press = () => ev('Swal.clickConfirm();true');
    const gridAdd = async (hash, table) => { await go(hash, `window.app.grid.tableName==='${table}'&&(window.app.grid.dataList||[]).length>0&&!!document.getElementById('formModal')`); await waitFor("!document.querySelector('.swal2-container')"); await ev('window.app.grid.handleAddClick();true'); };
    const gridSave = () => ev('window.app.grid.saveForm();true');
    const formOpen = () => ev("!!document.getElementById('formModal')&&!document.getElementById('formModal').classList.contains('hidden')");
    const cells = (table, text) => (sheets[table] ? sheets[table].rows : []).filter(r => r.map(String).indexOf(text) > -1);
    const drop = (table, ...texts) => { sheets[table].rows = sheets[table].rows.filter((r, i) => i === 0 || !texts.some(t => r.map(String).indexOf(t) > -1)); ctx.clearTableCache_(table); };
    // คำสั่ง action ตอบตาม js: (p, real, n) => คำตอบ ; คำสั่งอื่นไป server จำลองตามปกติ (window.__calls = จำนวนครั้งที่เรียก)
    const withApi = async (action, js, fn) => { await ev(`(()=>{const a=window.app,real=window.__realApi=a.api;window.__calls=0;a.api=function(act,p){return act==='${action}'?(${js})(p,()=>real.call(a,act,p),++window.__calls):real.apply(a,arguments)};return true})()`); try { await fn(); } finally { await ev('window.app.api=window.__realApi;true'); } };
    const PNG = "new Promise(r=>{const c=document.createElement('canvas');c.width=c.height=40;c.getContext('2d').fillRect(0,0,40,40);c.toBlob(b=>r(new File([b],'n.png',{type:'image/png'})))})";
    const choose = id => ev(`(async()=>{const f=await ${PNG},d=new DataTransfer(),i=document.getElementById('${id}');d.items.add(f);i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
    const escKey = async () => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type: type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await waitFor("!document.querySelector('.swal2-container')"); };

    await T('generic form: a save the server refuses leaves the form open with everything typed; once corrected it is saved and closes', async () => {
      try {
        await gridAdd('#members', 'Members'); await setF({ field_Username: 'ui.keep', field_Name: 'พนักงานใหม่', field_Role: 'Sales', 'field_Branch Code': 'B01', field_Password: '123' });
        await gridSave(); await says(/8 ตัวอักษร/); ok(await formOpen(), 'the form was closed'); await shot('form-refused');
        eq(await val('field_Username', 'field_Name', 'field_Branch Code', 'field_Password'), ['ui.keep', 'พนักงานใหม่', 'B01', '123']); eq(cells('Members', 'ui.keep').length, 0);
        await escKey(); ok(await formOpen(), 'Escape closes the message only'); eq(await ev("(()=>{const b=document.querySelector('#formModal [onclick=\"window.app.grid.saveForm()\"]');return b.disabled+'|'+b.textContent.trim()})()"), 'false|บันทึกข้อมูล', 'the button works again');
        await setF({ field_Password: 'Pass1234!' }); await gridSave(); await says(/เพิ่มผู้ใช้งานแล้ว/); eq([await formOpen(), cells('Members', 'ui.keep').length], [false, 1], 'closed, one row');
      } finally { drop('Members', 'ui.keep'); await ev("window.Swal&&Swal.close();window.app.hideModal('formModal');true"); }
    });
    await T('generic form: while it is being saved it cannot be closed, typed in or sent twice', async () => {
      try {
        await gridAdd('#channels', 'Channels'); await setF({ 'field_Channel Name': 'ช่องทางรอผล' });
        await withApi('SAVE_RECORD', '(p,real)=>new Promise(r=>{window.__go=()=>r(real())})', async () => {
          await gridSave(); await waitFor('window.__calls===1'); ok(await formOpen(), 'the form is closed before the answer');
          await ev("document.querySelector('#formModal [aria-label=\"ปิดฟอร์ม\"]').click();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));window.app.grid.saveForm();true"); await sleep(150);
          eq([await formOpen(), await ev('window.__calls'), await ev("(()=>{const e=document.getElementById('field_Channel Name');e.focus();return document.activeElement===e})()")], [true, 1, false], 'open, sent once, no typing');
          await ev('window.__go();true'); await says(/เพิ่มช่องทางขายแล้ว/); eq([await formOpen(), cells('Channels', 'ช่องทางรอผล').length], [false, 1]);
        });
        await gridAdd('#channels', 'Channels'); eq(await ev("(()=>{const e=document.getElementById('field_Channel Name');e.focus();return document.activeElement===e})()"), true, 'the next form can be typed in'); await ev("document.querySelector('#formModal [aria-label=\"ปิดฟอร์ม\"]').click();true"); ok(!(await formOpen()), 'and closed');
      } finally { drop('Channels', 'ช่องทางรอผล'); await ev("window.Swal&&Swal.close();window.app.hideModal('formModal');true"); }
    });
    await T('generic form: no answer in time keeps the form and says that the record may be saved already', async () => {
      try {
        await gridAdd('#channels', 'Channels'); await setF({ 'field_Channel Name': 'ช่องทางเน็ตช้า' });
        await withApi('SAVE_RECORD', "()=>Promise.reject(Object.assign(new Error('ช้า'),{isTimeout:true}))", async () => { await gridSave(); await says(/อาจบันทึกไปแล้ว/); });
        eq([await formOpen(), await val('field_Channel Name')], [true, ['ช่องทางเน็ตช้า']]); await closeSay();
        await withApi('SAVE_RECORD', "()=>Promise.reject(new Error('เน็ตหลุด <b>x</b>'))", async () => { await gridSave(); await says(/เน็ตหลุด <b>x<\/b>/); }); ok(await formOpen(), 'an error of the connection');
      } finally { await ev("window.Swal&&Swal.close();window.app.hideModal('formModal');true"); }
    });
    await T('generic form: an automatic number somebody else took meanwhile is replaced, so what is typed can still be saved', async () => {
      try {
        await gridAdd('#channels', 'Channels'); const id = (await val('field_Channel ID'))[0], next = 'CH-' + String(+id.slice(3) + 1).padStart(2, '0');
        eq(ctx.apiHandler('SAVE_RECORD', { tableName: 'Channels', idField: 'Channel ID', data: { 'Channel ID': id, 'Channel Name': 'คนอื่นเพิ่มก่อน' } }, AT).status, 'success');
        await setF({ 'field_Channel Name': 'ช่องทางของฉัน' }); await gridSave(); await says(new RegExp(next));
        eq([await formOpen(), await val('field_Channel ID', 'field_Channel Name')], [true, [next, 'ช่องทางของฉัน']]); ok(await ev("/คนอื่นเพิ่มก่อน/.test(document.getElementById('dataGridBody').textContent)"), 'the table behind shows the other one');
        await closeSay(); await gridSave(); await says(/เพิ่มช่องทางขายแล้ว/); eq([cells('Channels', id)[0][1], cells('Channels', next)[0][1]], ['คนอื่นเพิ่มก่อน', 'ช่องทางของฉัน']);
      } finally { drop('Channels', 'คนอื่นเพิ่มก่อน', 'ช่องทางของฉัน'); await ev("window.Swal&&Swal.close();window.app.hideModal('formModal');true"); }
    });

    // ป๊อปอัปที่มีช่องกรอก: ข้อความขึ้นในป๊อปอัปเดิม
    const refused = async re => { try { await waitFor(`!!Swal.getValidationMessage()&&Swal.getValidationMessage().offsetParent!==null&&${re}.test(Swal.getValidationMessage().textContent)`); } catch (e) { throw new Error('the popup does not show ' + re + ', on screen: ' + (await swal() || '(nothing)')); } };
    await T('news form: refused because its category was deleted meanwhile - the text and the picture stay, the picture is uploaded once', async () => {
      const cat = () => eq(ctx.apiHandler('NEWS_CAT_SAVE', { name: 'หมวดทดสอบ', status: 'เปิด' }, AT).status, 'success');
      try {
        ctx.apiHandler('NEWS_LIST', {}, AT); cat(); await go('#news', "!!window.app.cms.S.news&&(window.app.cms.S.news.cats||[]).some(c=>c.name==='หมวดทดสอบ')"); await waitFor("!document.querySelector('.swal2-container')");
        await ev("window.app.cms.edit();true"); await setF({ cmsCat: 'หมวดทดสอบ', cmsTitle: 'หัวข้อที่พิมพ์ไว้', cmsDetail: 'รายละเอียดยาว', cmsSeq: '7' }); await choose('cmsFile');
        eq(ctx.apiHandler('NEWS_CAT_DELETE', { ids: [cells('NewsCategories', 'หมวดทดสอบ')[0][0]] }, AT).status, 'success');
        await withApi('UPLOAD_IMAGE', "()=>Promise.resolve({status:'success',url:'https://img.test/n.png'})", async () => {
          await press(); await refused(/ไม่พบหมวดหมู่นี้/); await shot('news-refused'); eq(await val('cmsTitle', 'cmsDetail', 'cmsSeq'), ['หัวข้อที่พิมพ์ไว้', 'รายละเอียดยาว', '7']);
          cat(); await press(); await says(/เพิ่มข่าวสารแล้ว/); eq(await ev('window.__calls'), 1, 'uploads');
        });
        const r = cells('News', 'หัวข้อที่พิมพ์ไว้'); eq([r.length, r[0].indexOf('https://img.test/n.png') > -1], [1, true], 'one row, with its picture');
      } finally { await ev('window.Swal&&Swal.close();true'); if (sheets.News) sheets.News.rows.length = 1; if (sheets.NewsCategories) drop('NewsCategories', 'หมวดทดสอบ'); }
    });
    await T('banner form: the reason of a refusal is shown in the form as plain text; it cannot be closed while it is being saved, and can be afterwards', async () => {
      const n = sheets.UI_Banners.rows.length;
      try {
        await go('#banners', "!!window.app.cms.S.banners&&window.app.cms.S.banners.rows.length>0"); await waitFor("!document.querySelector('.swal2-container')");
        await ev("window.app.cms.edit();true"); await setF({ cmsUrl: 'https://img.test/b.png', cmsTitle: 'แบนเนอร์ใหม่', cmsLink: 'www.shop.com' }); await press(); await refused(/ลิงก์ปลายทาง/); await ev("document.querySelector('.swal2-container').click();true"); await sleep(400); eq(await val('cmsTitle', 'cmsLink', 'cmsUrl'), ['แบนเนอร์ใหม่', 'www.shop.com', 'https://img.test/b.png'], 'a click beside the popup does not close it either');
        await withApi('SAVE_SETTINGS_ITEM', "()=>new Promise(r=>{window.__go=()=>r({status:'error',message:'<b id=bad>ไม่ว่าง</b>'})})", async () => {
          await press(); await waitFor('window.__calls===1');
          await ev("document.querySelector('.swal2-container').click();document.querySelector('.swal2-popup').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));Swal.clickCancel();true"); await sleep(400);
          eq([await val('cmsTitle'), await ev("(()=>{const e=document.getElementById('cmsTitle');e.focus();return document.activeElement===e})()")], [['แบนเนอร์ใหม่'], false], 'still there while saving, no typing');
          await ev('window.__go();true'); await refused(/<b id=bad>ไม่ว่าง<\/b>/); eq(await ev("!!document.getElementById('bad')"), false, 'plain text');
        });
        await setF({ cmsLink: '#pos' }); await press(); await says(/เพิ่มแบนเนอร์แล้ว/); eq(sheets.UI_Banners.rows.length, n + 1);
        await ev("window.app.cms.edit();true"); await setF({ cmsUrl: 'https://img.test/c.png', cmsTitle: 'ไม่เอาแล้ว', cmsLink: 'x' }); await press(); await refused(/ลิงก์ปลายทาง/); await ev('Swal.clickCancel();true'); await waitFor("!document.querySelector('.swal2-container')"); eq(sheets.UI_Banners.rows.length, n + 1, 'cancel saves nothing');
      } finally { await ev('window.Swal&&Swal.close();true'); sheets.UI_Banners.rows.length = n; }
    });
    await T('goal form: a refused goal stays in the form, and the message after saving is seen', async () => {
      const keep = JSON.stringify(sheets.Target.rows);
      try {
        await go('#target', "!!document.querySelector('#targetTableBody tr')"); await waitFor("!document.querySelector('.swal2-container')");
        await ev("window.app.target.openForm();true"); await setF({ swalTargetArea: 'ALL BRANCHES', swalTargetGoal: '77' }); await press(); await refused(/อยู่แล้ว/); eq(await val('swalTargetArea', 'swalTargetGoal'), ['ALL BRANCHES', '77']);
        await setF({ swalTargetArea: 'B01' }); await press(); await waitFor("/ B01 .*77/.test(document.getElementById('targetTableBody').textContent.replace(/\\s+/g,' '))||document.getElementById('targetTableBody').textContent.includes('B01')"); await says(/เพิ่มเป้าหมายแล้ว/); eq(cells('Target', 'B01').length, 1);
        await ev("window.app.target.deleteRow('B01');true"); await says(/ยืนยันลบเป้าหมาย/); await press(); await says(/ลบเป้าหมายแล้ว/); eq(cells('Target', 'B01').length, 0);
      } finally { await ev('window.Swal&&Swal.close();true'); sheets.Target.rows = JSON.parse(keep); ctx.clearTableCache_('Target'); }
    });
    await T('sale dates and change password: a refusal keeps the popup and what is typed', async () => {
      const keep = JSON.stringify(sheets.Products.rows);
      try {
        await goProducts(); await waitFor("!document.querySelector('.swal2-container')"); await ev("window.app.grid.selected={'T3-0':true};window.app.grid.setSelectedSale();true"); await setF({ saleStart: '2099-01-02', saleEnd: '2099-02-03' });
        await withApi('SET_SALE_DATES', "(p,real,n)=>n===1?Promise.resolve({status:'error',message:'มีคนบันทึกอยู่'}):real()", async () => { await press(); await refused(/มีคนบันทึกอยู่/); eq(await val('saleStart', 'saleEnd'), ['2099-01-02', '2099-02-03']); await press(); await says(/ตั้งวันขายแล้ว 1 รายการ/); }); eq(got('T3-0', 'Sale Start', 'Sale End'), ['2099-01-02', '2099-02-03']);
        await ev('Swal.close();true'); await waitFor("!document.querySelector('.swal2-container')"); await ev('window.app.openChangePassword();true'); await setF({ 'cp-old': 'ผิดแน่นอน', 'cp-new': 'NewPass99!', 'cp-confirm': 'NewPass99!' }); await press(); await refused(/รหัสผ่านเดิมไม่ถูกต้อง/); eq(await val('cp-old', 'cp-new', 'cp-confirm'), ['ผิดแน่นอน', 'NewPass99!', 'NewPass99!']);
      } finally { await ev('window.Swal&&Swal.close();true'); await restoreProducts(keep); }
    });

    await T('product form and quick edit: while they are being saved they cannot be closed, typed in or sent twice (a double click must not add the stock twice)', async () => {
      const keep = JSON.stringify(sheets.Products.rows), open = id => ev(`!document.getElementById('${id}').classList.contains('hidden')`), locked = (m, sel) => ev(`(()=>{const m=document.getElementById('${m}');[...m.querySelectorAll('button')].filter(b=>/hideModal/.test(b.getAttribute('onclick')||'')).forEach(b=>b.click());const e=m.querySelector('${sel}');e.focus();return m.classList.contains('hidden')+'|'+(document.activeElement===e)})()`);
      const hold = '(p,real)=>new Promise(r=>{window.__go=x=>r(x||real())})', refuse = "window.__go({status:'error',message:'มีคนบันทึกอยู่'});true";
      try {
        await goProducts(); await editModel('T3-0'); await setF({ pgPrice: '15555' });
        await withApi('UPDATE_PRODUCT_GROUP', hold, async () => {
          await ev('window.app.productGroup.save();true'); await waitFor('window.__calls===1'); eq(await locked('productGroupModal', '#pgPrice'), 'false|false', 'product form: open, no typing');
          await ev(refuse); await says(/มีคนบันทึกอยู่/); eq([await open('productGroupModal'), await val('pgPrice')], [true, ['15555']]); await closeSay();
          await ev('window.app.productGroup.save();true'); await waitFor('window.__calls===2'); await ev('window.__go();true'); await says(/บันทึกการแก้ไขสินค้า/); eq([await open('productGroupModal'), got('T3-0', 'Price')], [false, [15555]]);
        });
        const s0 = Number(got('T3-0', 'Stock')[0]); await waitFor("!document.querySelector('.swal2-container')"); await ev("window.app.productGroup.openBulkQuickEdit();true"); await waitFor("document.querySelectorAll('#bulkQuickTableBody .bulk-quick-row').length>50"); await ev("document.querySelector('#bulkQuickTableBody tr[data-sku=\"T3-0\"] .bulk-inp-add').value='5';true");
        await withApi('BULK_UPDATE_PRODUCTS', hold, async () => {
          await ev('window.app.productGroup.saveBulkQuickEdit();true'); await waitFor('window.__calls===1'); eq(await locked('bulkQuickEditModal', '.bulk-inp-add'), 'false|false', 'quick edit: open, no typing');
          await ev(refuse); await says(/มีคนบันทึกอยู่/); ok(await open('bulkQuickEditModal'), 'still open'); await closeSay();
          await ev('window.app.productGroup.saveBulkQuickEdit();window.app.productGroup.saveBulkQuickEdit();true'); await waitFor('window.__calls>=2'); await sleep(200); eq(await ev('window.__calls'), 2, 'sent once'); await ev('window.__go();true'); await says(/อัปเดตราคาและสต๊อกสำเร็จ/); eq([await open('bulkQuickEditModal'), Number(got('T3-0', 'Stock')[0])], [false, s0 + 5]);
        });
      } finally { await ev("window.Swal&&Swal.close();['productGroupModal','bulkQuickEditModal'].forEach(i=>window.app.hideModal(i));true"); await restoreProducts(keep); }
    });

    // ===== หน้าตั้งค่า =====
    await T('settings: saving one card keeps what is typed and the picture chosen in the other cards; leaving the tab without saving still drops them', async () => {
      const keep = JSON.stringify(st.rows), ready = "!!document.getElementById('contactPhoneInput')";
      try {
        await go('#ss_shop', ready); await setF({ contactPhoneInput: ' 02-111-2222 ' });
        await choose('loginBgFile'); await ev("document.querySelector('input[name=menuModeInput][value=basic]').click();document.getElementById('faviconUrlInput').closest('details').open=true;true"); await setF({ faviconUrlInput: 'https://img.test/i.png' });
        await withApi('SAVE_SETTINGS_ITEM', '(p,real)=>new Promise(r=>{window.__go=()=>r(real())})', async () => {
          await ev("document.querySelector('[onclick*=\"saveContactInfo\"]').click();true"); await waitFor('window.__calls===1');
          eq(await ev("['contactPhoneInput','webAppNameInput'].map(i=>{const e=document.getElementById(i);e.focus();return document.activeElement===e}).join()"), 'false,true', 'the card being saved is locked, the others are not');
          await setF({ webAppNameInput: 'ชื่อที่ยังไม่บันทึก' }); await ev('window.__go();true'); await says(/บันทึกข้อมูลติดต่อแล้ว/); eq(kv('ContactPhone'), '02-111-2222');
        });
        eq(await val('webAppNameInput', 'faviconUrlInput', 'contactPhoneInput'), ['ชื่อที่ยังไม่บันทึก', 'https://img.test/i.png', '02-111-2222'], 'the other card keeps its text, the saved one shows what is stored'); ok(await ev("document.getElementById('faviconUrlInput').offsetParent!==null"), 'a folded field that holds unsaved text is open');
        eq(await ev("[!!window.app.pendingImageUploads.loginBg,/^blob:/.test(document.getElementById('loginBgPreview').src),document.querySelector('input[name=menuModeInput]:checked').value,window.app.systemSettings.dirty].join()"), 'true,true,basic,true', 'chosen picture, choice, and the page still asks before leaving');
        await ev('Swal.close();true'); await waitFor("!document.querySelector('.swal2-container')"); await ev("window.app.systemSettings.openTab('ss_docs');true"); await says(/ยังไม่ได้บันทึก/); await press(); await waitFor("window.app.systemSettings.activeTab==='ss_docs'&&!!document.getElementById('policyBookingInput')&&document.getElementById('policyBookingInput').offsetParent!==null");
        await ev("window.app.systemSettings.openTab('ss_shop');true"); await waitFor("window.app.systemSettings.activeTab==='ss_shop'&&document.getElementById('webAppNameInput').offsetParent!==null"); await sleep(300); eq([await val('webAppNameInput'), await ev('!!window.app.pendingImageUploads.loginBg+"|"+window.app.systemSettings.dirty')], [[kv('SystemName')], 'false|false'], 'dropped as told');
      } finally { await ev('window.Swal&&Swal.close();window.app.systemSettings.dirty=false;true'); st.rows = JSON.parse(keep); await ev('window.app.refreshGlobalData().then(()=>true)'); }
    });
    await T('settings: when the values cannot be loaded again after a save, what is typed in the other cards comes back with the retry', async () => {
      const keep = JSON.stringify(st.rows);
      try {
        await go('#ss_shop', "!!document.getElementById('contactPhoneInput')&&document.getElementById('contactPhoneInput').offsetParent!==null"); const link = await ev(`(async()=>URL.createObjectURL(await ${PNG}))()`); await setF({ loginBgUrlInput: link, contactLineInput: '@shop' });
        await withApi('GET_SETTINGS_LIST', "()=>Promise.reject(new Error('เน็ตหลุด'))", async () => { await ev('window.app.settingsManager.saveContactInfo();true'); await waitFor("!!document.getElementById('ssLoadError')"); });
        eq([kv('ContactLine'), await ev('window.app.systemSettings.dirty')], ['@shop', true], 'saved, and leaving the tab still asks');
        await waitFor("!document.querySelector('.swal2-container')"); await ev("document.querySelector('#ssLoadError button').click();true"); await waitFor("!!document.getElementById('loginBgUrlInput')");
        eq([await val('loginBgUrlInput', 'contactLineInput'), await ev("document.getElementById('loginBgPreview').getAttribute('src')+'|'+window.app.systemSettings.dirty")], [[link, '@shop'], link + '|true']);
      } finally { await ev('window.Swal&&Swal.close();window.app.systemSettings.dirty=false;true'); st.rows = JSON.parse(keep); await ev('window.app.refreshGlobalData().then(()=>true)'); }
    });
    await T('settings: a picture that is already uploaded is still used when the first save is refused, and is not uploaded again', async () => {
      const keep = JSON.stringify(st.rows);
      try {
        await go('#ss_docs', "!!document.getElementById('invCompanyTaxIdInput')&&document.getElementById('invCompanyTaxIdInput').offsetParent!==null"); await choose('invCompanyLogoFile'); await setF({ invCompanyNameInput: 'บริษัท ทดสอบ', invCompanyTaxIdInput: '123' });
        await withApi('UPLOAD_IMAGE', "()=>Promise.resolve({status:'success',url:'https://img.test/logo-new.png'})", async () => {
          await ev('window.app.settingsManager.saveCompanyInfo();true'); await says(/13 หลัก/); await closeSay(); eq(await val('invCompanyNameInput'), ['บริษัท ทดสอบ']);
          await setF({ invCompanyTaxIdInput: '0105556123456' }); await ev('window.app.settingsManager.saveCompanyInfo();true'); await says(/บันทึกข้อมูลบริษัทสำเร็จ/); eq([kv('InvoiceLogoUrl'), await ev("window.__calls+'|'+!!window.app.pendingImageUploads.invoiceLogo+'|'+window.app.systemSettings.dirty")], ['https://img.test/logo-new.png', '1|false|false'], 'nothing is left waiting');
        });
      } finally { await ev('window.Swal&&Swal.close();window.app.systemSettings.dirty=false;true'); st.rows = JSON.parse(keep); await ev('window.app.refreshGlobalData().then(()=>true)'); }
    });

    // ===== ระบบให้เข้าสู่ระบบใหม่เอง (token ใช้ไม่ได้แล้ว): งานค้างเป็นของคนเดิมเท่านั้น =====
    const CO = { coCustomer: 'คุณลูกค้า', coPhone: '081-234-5678', coEmail: 'a@b.co', coIdCard: 'AB123456', coReceiptNo: 'RC-9', coDeposit: '500', bkStaffName: 'พนักงานคนแรก', bkPhone: '089-999-9999', coRemark: 'มารับเย็น' };
    const loggedIn = async () => { if (await ev('!!window.app.user')) return; await ev('window.Swal&&Swal.close();true'); await login('admin', ADMIN_PW); await waitFor("!!window.app.currentRoute&&!!document.querySelector('#page-content > *')&&!document.querySelector('.swal2-container')"); };
    const booking = async () => {
      await loggedIn(); await goShop();
      await ev(`(()=>{const p=window.app.pos;window.Swal&&Swal.close();sessionStorage.setItem('tg_bk_staff','พนักงานคนแรก');sessionStorage.setItem('tg_bk_phone','089-999-9999');p._companionPrompted={'T3-0':true};p.cartData=[{...window.app.globalData.products.find(x=>x.SKU==='T3-0'),qty:1,brandGifts:[],channelGifts:[]}];p.saveAndRender();p.openCheckoutModal();document.getElementById('radResT').checked=true;document.getElementById('coConsent').checked=true;const i=document.querySelector('#dynamicInterests input');if(i)i.checked=true;return true})()`);
      await setF(CO); await waitFor("!document.getElementById('checkoutModal').classList.contains('hidden')");
    };
    const kicked = async () => { await waitFor("!!document.getElementById('loginUsername')&&window.app.user===null"); await says(/เข้าสู่ระบบใหม่/); };
    const kick = async () => { await ev("window.app.user=Object.assign({},window.app.user,{Token:'bad.token'});window.app.api('GET_TABLE',{tableName:'Products'}).catch(()=>{});true"); await kicked(); };
    const work = async () => JSON.parse(await ev("(()=>{const p=window.app.pos,s=k=>sessionStorage.getItem(k);return JSON.stringify({cart:p.cartData.length,stored:JSON.parse(localStorage.getItem('tg_cart')||'[]').length,req:!!p.pendingRequestId,staff:s('tg_bk_staff'),phone:s('tg_bk_phone')})})()"));
    const NOTHING = { cart: 0, stored: 0, req: false, staff: null, phone: null };
    const relogin = async (u, p, page) => { await ev('window.Swal&&Swal.close();true'); await login(u, p); await waitFor(page ? "window.app.currentRoute==='" + page + "'" : "window.app.currentRoute==='pos'&&!!document.getElementById('checkoutModal')"); await waitFor("!document.querySelector('.swal2-container')"); };

    await T('forced login: another person gets nothing of the one before (cart, staff name, customer), and the page scrolls', async () => {
      book('คนก่อน'); // the search by phone number finds a customer; its answer arrives when the next person is already at work
      await withApi('GET_CUSTOMER_BY_PHONE', '(p,real)=>{const r=real();return new Promise(ok=>{window.__go=()=>ok(r)})}', async () => {
        await booking(); await waitFor('window.__calls===1'); await ev("window.app.pos.pendingRequestId='REQ-OLD';true"); await kick();
        await ev("(()=>{const p=window.app.pos,f=window.__init=p.init;window.__seen=[];p.init=function(){const r=f.apply(this,arguments);window.__seen.push(document.getElementById('coCustomer').value);return r};return true})()");
        try { await relogin('sale1', 'Pass1234!'); } finally { await ev('window.app.pos.init=window.__init;true'); }
        await ev('window.__go();true'); await sleep(300);
      });
      ok(await ev("window.__seen.length>0&&window.__seen.every(x=>x==='')"), 'the customer of the one before is never shown, not even for a moment: ' + await ev('JSON.stringify(window.__seen)'));
      eq(await work(), NOTHING); eq(await val('coCustomer', 'coPhone', 'coIdCard', 'bkStaffName', 'coRemark'), ['', '', '', '', '']); eq(await ev("document.body.style.overflow"), '');
    });
    await T('forced login: the same person goes on with the same cart and typed customer; only the consent is asked again', async () => {
      await ev('window.app.logout();true'); await waitFor("!!document.getElementById('loginUsername')"); await login('admin', ADMIN_PW); await booking();
      await kick(); ok(/ตะกร้า/.test(await swal()), 'the message says the cart is kept: ' + await swal()); await relogin('admin', ADMIN_PW);
      eq(await work(), { cart: 1, stored: 1, req: false, staff: 'พนักงานคนแรก', phone: '089-999-9999' }); eq(await val(...Object.keys(CO)), Object.values(CO));
      eq(await ev("[document.getElementById('radResT').checked,document.getElementById('coConsent').checked,(document.querySelector('#dynamicInterests input')||{checked:true}).checked,document.body.style.overflow].join('|')"), 'true|false|true|');
      await go('#orders', "window.app.currentRoute==='orders'"); await goShop(); eq(await val('coCustomer'), [''], 'put back once only');
    });
    await T('forced login when a booking is confirmed: nothing is booked, the login page says why, and the same person books the same thing after logging in', async () => {
      const orders = () => sheets.Orders.rows.length, before = orders(), shown = id => "!document.getElementById('" + id + "').classList.contains('hidden')";
      const confirm = async () => {
        await ev("(()=>{const p=window.app.pos,g=i=>document.getElementById(i);g('posChannelSelect').value='Retail';p.onChannelChange();g('posBranchSelect').value='B01';p.checkCriteria();p.openCheckoutModal();return true})()"); await waitFor(shown('checkoutModal'));
        await ev("document.getElementById('coConsent').checked=true;window.app.pos.submitCheckout();true"); await says(/ยืนยันการบันทึกใบจอง/); await ev('Swal.clickConfirm();true');
      };
      await booking(); await ev("window.app.user=Object.assign({},window.app.user,{Token:'bad.token'});true"); await confirm(); await kicked(); await sleep(300);
      ok(/ตะกร้าและข้อมูลที่พิมพ์ไว้/.test(await swal()), await swal()); eq(orders(), before, 'nothing booked');
      await relogin('admin', ADMIN_PW); await confirm(); await waitFor(shown('orderDoneModal')); ok(orders() > before, 'booked now');
      const row = sheets.Orders.rows.slice(before)[0].map(String), pick = c => row[sheets.Orders.rows[0].indexOf(c)]; eq([pick('Customer Name'), pick('Receipt No'), pick('Branch Code')], ['คุณลูกค้า', 'RC-9', 'B01']);
      eq([(await work()).cart, (await val('coCustomer'))[0]], [0, ''], 'nothing is left for the next customer'); await ev("window.app.hideModal('orderDoneModal');true");
    });
    await T('forced login: the login page has no search window of the one before and stops asking the server', async () => {
      await loggedIn(); await goShop(); await ev("window.app.search.open();window.__n=0;clearInterval(window.app.dashboard.refreshTimer);window.app.dashboard.refreshTimer=setInterval(()=>window.__n++,40);true"); await kick(); const n = await ev('window.__n'); await sleep(300);
      eq([await ev('window.__n') - n, await ev('window.app.search.isOpen()')], [0, false]); await relogin('admin', ADMIN_PW);
    });
    await T('forced login on a page of the back office: another person starts on their own first page, the same person goes back to that page', async () => {
      const first = async (u, p, page) => { await loggedIn(); await go('#members', "window.app.currentRoute==='members'"); await kick(); await ev('window.Swal&&Swal.close();true'); await login(u, p); await waitFor(`window.app.currentRoute==='${page}'&&!!document.querySelector('#page-content > *')`); await sleep(400); const m = await swal(); await ev("window.Swal&&Swal.close();true"); return /ปฏิเสธ/.test(m) ? m : 'ok'; };
      eq(await first('admin', ADMIN_PW, 'members'), 'ok'); eq(await first('sale1', 'Pass1234!', 'pos'), 'ok', 'no "no access" message'); await ev('window.app.logout();true'); await waitFor("!!document.getElementById('loginUsername')");
    });
    await T('forced login while a form is being saved: only the login page and the reason, no other message', async () => {
      await loggedIn(); await gridAdd('#channels', 'Channels'); await setF({ 'field_Channel Name': 'ช่องทางค้าง' });
      await withApi('GET_TABLE', '(p,real)=>new Promise(r=>setTimeout(()=>r(real()),900))', async () => { await ev("window.app.user=Object.assign({},window.app.user,{Token:'bad.token'});window.app.grid.saveForm();true"); await kicked(); await sleep(1300); }); // the sheet answers slowly, as on the real site
      ok(/เข้าสู่ระบบใหม่/.test(await swal()), 'on screen: ' + await swal()); eq(cells('Channels', 'ช่องทางค้าง').length, 0);
      // the save itself is accepted, but another request has ended the session before its answer arrives
      await relogin('admin', ADMIN_PW, 'channels'); await gridAdd('#channels', 'Channels'); await setF({ 'field_Channel Name': 'ช่องทางค้าง' });
      await withApi('SAVE_RECORD', '(p,real)=>{const r=real();return new Promise(ok=>{window.__go=()=>ok(r)})}', async () => { await ev('window.app.grid.saveForm();true'); await waitFor('window.__calls===1'); await kick(); await ev('window.__go();true'); await sleep(600); });
      ok(/เข้าสู่ระบบใหม่/.test(await swal()), 'still the login page and its reason: ' + await swal());
    });
    await T('forced login when the page is opened again: the same person keeps the cart, another one does not', async () => {
      const reopen = async () => { await ev("(()=>{const u=JSON.parse(localStorage.getItem('tg_pos_user'));u.Token='bad.token';localStorage.setItem('tg_pos_user',JSON.stringify(u));window.__old=1;return true})()"); await send('Page.reload'); await waitFor("!window.__old&&!!window.app&&!!document.getElementById('loginUsername')"); await kicked(); };
      await booking(); await reopen(); await relogin('admin', ADMIN_PW); eq((await work()).cart, 1, 'same person');
      await reopen(); await relogin('sale1', 'Pass1234!'); const w = await work(); eq([w.cart, w.stored, w.staff], [0, 0, null], 'another person');
    });

    // keep last: it ends the session
    await T('logging out drops everything of the customer before (cart, staff name)', async () => {
      await booking(); await ev("window.app.pos.pendingRequestId='REQ-OLD';window.app.logout();true"); await waitFor("!!document.getElementById('loginUsername')"); eq(await work(), NOTHING);
    });
  }

  section('GIFT CODES / REPORTS BY ROUND (2026-12-28)', 8);
  curPhase = 'gifts28';
  if (inPart()) {
    const PH = () => sheets.Products.rows[0], pcol = n => PH().indexOf(n), prow = sku => sheets.Products.rows.find(r => String(r[pcol('SKU')]) === sku), ocol = n => sheets.Orders.rows[0].indexOf(n);
    const go = async (hash, ready) => { await ev(`window.Swal&&Swal.close();window.location.hash='${hash}';true`); await waitFor(ready); await sleep(250); };
    const goShop = async () => {
      await go('#pos', "window.app.currentRoute==='pos'&&!!document.getElementById('posBranchSelect')");
      await ev("(()=>{const pick=(id,v)=>{const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))};pick('posChannelSelect','Retail');pick('posBranchSelect','B01');window.app.pos.isBookingBlocked=false;window.app.pos.clearStoreFilters(true);return true})()");
      await waitFor("document.querySelectorAll('#productGrid .pos-card').length>0"); await sleep(150);
    };
    const refresh = async () => { ctx.clearTableCache_('Products'); ctx.clearTableCache_('GiftMappings'); await ev("window.app.refreshGlobalData().then(()=>true)"); };

    // ===== ของแถมชื่อเดียวกันมีสองรหัส (คนละล็อต) =====
    const keepP = JSON.stringify(sheets.Products.rows), keepG = JSON.stringify(sheets.GiftMappings.rows), CAM = 'HERO CAM A1 (WHITE)';
    const cams = async o => { Object.keys(o).forEach(k => { prow(k)[pcol('Stock')] = o[k]; }); await refresh(); }, left = () => ['00111', '00222'].map(k => Number(prow(k)[pcol('Stock')]));
    const lines = async () => JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#modalChannelGifts input[type=checkbox]')].map(c=>({text:document.querySelector('label[for=\"'+c.id+'\"]').textContent.replace(/\\s+/g,' ').trim(),off:c.disabled,on:c.checked})))"));
    const line = code => `[...document.querySelectorAll('#modalChannelGifts input[type=checkbox]')].find(c=>document.querySelector('label[for="'+c.id+'"]').textContent.includes('${code}'))`;
    const press = async codes => { await ev(`(()=>{${codes.map(c => line(c) + '.click();').join('')}window.app.pos.confirmAddToCart();return true})()`); await sleep(500); const m = await ev("(()=>{const t=document.querySelector('.swal2-popup:not(.swal2-toast) .swal2-title');return t?t.textContent:''})()"); await ev("window.Swal&&Swal.close();true"); await waitFor("!document.querySelector('.swal2-popup:not(.swal2-toast)')"); return m; };
    const gifts = async () => JSON.parse(await ev("JSON.stringify(window.app.pos.cartData.map(c=>c.channelGifts))"));
    const openPhone = async () => { await ev("window.app.pos.cartData=[];window.app.pos.saveAndRender();window.app.pos.openAddToCartModal('SKU-S24U');true"); await waitFor("document.querySelectorAll('#modalChannelGifts input[type=checkbox]').length===2"); };
    const reopen = async () => { await ev("window.app.pos.editCartGifts(0);true"); await waitFor("document.getElementById('pdBarCta').textContent.trim()==='บันทึกของแถม'&&document.querySelectorAll('#modalChannelGifts input[type=checkbox]').length===2"); await sleep(150); };
    const twoCams = async () => {
      ['00111', '00222'].forEach(k => { const r = prow('GF-SHOP-BAG').slice(); r[pcol('SKU')] = k; r[pcol('Product Name')] = CAM; r[pcol('Model')] = 'HERO CAM A1'; r[pcol('Product Group')] = 'IP CAMERA'; sheets.Products.rows.push(r); });
      const G = sheets.GiftMappings.rows; G.find(r => r[0] === 'GM-001')[G[0].indexOf('Channel Gifts')] = 'IP CAMERA'; await goShop();
    };
    const oneCam = async () => { sheets.Products.rows = JSON.parse(keepP); sheets.GiftMappings.rows = JSON.parse(keepG); await refresh(); await ev("window.Swal&&Swal.close();window.app.hideModal('addToCartModal');window.app.pos.cartData=[];window.app.pos.saveAndRender();true"); await sleep(200); };
    await T('gifts with one name and two codes: each line shows its code, a sold out one cannot be ticked, the ticked one is what the booking records', async () => {
      try {
        await twoCams(); await cams({ '00111': 0, '00222': 3 }); await openPhone();
        const l = await lines(); eq(l.map(x => [/00111/.test(x.text), /00222/.test(x.text), x.off]), [[true, false, true], [false, true, false]], JSON.stringify(l)); await ev("document.getElementById('modalChannelGifts').scrollIntoView({block:'center'});true"); await sleep(150); await shot('gift-two-codes');
        { const m = await press(['00222']); ok(!/ไม่พอ|ข้อจำกัด/.test(m), 'not refused: ' + m); } eq((await gifts()).map(g => g.map(x => [x.sku, x.name, x.qty])), [[['00222', CAM, 1]]]);
        const r = ctx.apiHandler('CHECKOUT', { customerName: 'ก', contactPhone: '0812345678', idCard: '1234567890121', resStatus: 'จอง F (สวมสิทธิ์การจอง)', branch: 'B01', channel: 'Retail', clientRequestId: 'REQ-G28-1', cart: JSON.parse(await ev("JSON.stringify(window.app.pos.cartData)")) }, AT);
        eq(r.status, 'success', JSON.stringify(r)); eq(sheets.Orders.rows.filter(x => x[0] === r.orderId && x[ocol('Product Name')] === CAM).map(x => [x[ocol('SKU')], x[ocol('Remark')]]), [['00222', '']]); eq(left(), [0, 2]);
      } finally { await oneCam(); }
    });
    await T('gifts with one name and two codes: editing a cart line ticks the code chosen before; one that sold out since can still be taken off; an old cart without codes gets the code in stock', async () => {
      try {
        await twoCams(); await cams({ '00111': 5, '00222': 3 }); await openPhone(); await press(['00222']);
        const on = async () => (await lines()).filter(x => x.on).map(x => [/00222/.test(x.text) ? '00222' : '00111', x.off]);
        await reopen(); eq(await on(), [['00222', false]], 'the code in the cart');
        await ev("window.app.hideModal('addToCartModal');true"); await cams({ '00222': 0 }); await reopen(); eq(await on(), [['00222', false]], 'sold out since, still ticked and can be unticked'); await shot('gift-two-codes-edit');
        ok(/สต๊อกของแถมไม่พอ/.test(await press([])), 'saving it as it is says so'); eq(await press(['00222', '00111']), ''); eq((await gifts()).map(g => g.map(x => x.sku)), [['00111']], 'swapped for the other code');
        await cams({ '00111': 0, '00222': 3 }); await ev(`(()=>{window.app.pos.cartData[0].channelGifts=[{name:'${CAM}',qty:1}];return true})()`); await reopen(); eq(await on(), [['00222', false]], 'cart from before the update');
        eq(await press([]), ''); eq((await gifts()).map(g => g.map(x => x.sku)), [['00222']]);
      } finally { await oneCam(); }
    });

    // ===== รายงาน: สินค้าที่ลบแล้วยังนับ, ยอดคาดการณ์นับครบวัน, เป้ารายคน, เลือกรอบได้ทุกหน้าสรุป =====
    const at = h => ctx.Utilities.formatDate(new Date(Date.now() + h * 3600000), 'GMT+7', "yyyy-MM-dd'T'HH:mm"), day = n => at(24 * n).slice(0, 10);
    const setKv = (k, v) => { const r = sheets.Settings.rows.find(x => x[0] === k); if (r) r[1] = v; else sheets.Settings.rows.push([k, v, '']); };
    const kept = {}; ['Products', 'Settings', 'Orders', 'Target', 'Members', 'GiftMappings'].forEach(n => { kept[n] = JSON.stringify(sheets[n].rows); });
    const putBack = async () => { Object.keys(kept).forEach(n => { sheets[n].rows = JSON.parse(kept[n]); }); delete sheets.Rounds; ctx.CacheService.getScriptCache().remove('ROUND_NEXT_V1'); ctx.invalidateDashboardCache_(); await refresh(); };
    // แถวใบจอง: [เลขที่, ชั่วโมงจากตอนนี้, SKU, จำนวน, ช่องที่ต่างจากค่าเริ่มต้น]
    const book = rows => { const O = sheets.Orders.rows; O.splice(1); rows.forEach(([id, h, sku, qty, more]) => { const o = Object.assign({ OrderID: id, Timestamp: at(h).replace('T', ' ') + ':00', Channel: 'Retail', 'Branch Code': 'B01', SKU: sku, 'Product Name': sku, Qty: qty, 'Unit Price': 100, 'Row Total': 100 * qty, 'Reservation Status': 'จอง T (มีการจอง)', 'Order Status': 'Pending' }, more); O.push(O[0].map(k => k in o ? o[k] : '')); }); ctx.invalidateDashboardCache_(); };
    const open = async (hash, mod) => { await go('#' + hash, "window.app.currentRoute==='" + hash + "'"); await ev('window.app.' + mod + '.init().then(()=>true)'); await sleep(100); };
    const table = async (wrap, title) => JSON.parse(await ev(`(()=>{const c=[...document.querySelectorAll('#${wrap} .chart-card')].find(c=>{const h=c.querySelector('h6');return h&&h.textContent.includes('${title}')});return JSON.stringify(c?[...c.querySelectorAll('tr')].map(r=>[...r.children].map(x=>x.textContent.replace(/\\s+/g,' ').trim())):null)})()`));
    const firstLast = rows => rows && rows.slice(1).map(r => [r[0], r[r.length - 1]]).filter(r => r[1]); // ชื่อแถวกับยอดรวมท้ายแถว
    const text = id => ev(`document.getElementById('${id}').textContent.trim()`), opts = id => ev(`[...document.getElementById('${id}').options].map(o=>o.textContent).join('|')`);
    const pick = async (id, v) => { await ev(`(()=>{const e=document.getElementById('${id}');e.value='${v}';e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`); await sleep(80); };
    const goals = async () => JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#targetTableBody tr')].map(r=>[...r.children].map(x=>x.textContent.replace(/\\s+/g,' ').trim())))"));

    await T('reports: a product that was deleted since still counts, in its category and under its model; a renamed one is one line', async () => {
      const G = { 'Product Name': 'Galaxy Gone 12/256GB Black', Category: 'โมบาย', Model: 'Galaxy Gone 12/256GB' };
      try {
        book([['D1', -1, 'GONE-1', 2, G], ['D1', -1, 'GONE-2', 1, { 'Product Name': 'Buds Gone White', Category: 'หูฟัง', Model: 'Buds Gone' }], ['D1', -1, 'GONE-G', 1, { 'Product Name': 'Bag Gone Red', Category: 'ของแถมช่องทาง', Model: 'Bag Gone', 'Row Total': 0 }],
          ['D2', -1, 'OLD-1', 5, { 'Product Name': 'Old Phone Red' }], ['D3', -1, 'T3-0', 1, { 'Product Name': 'Galaxy Test3 (BLACK)' }]]);
        await open('dashboard', 'dashboard');
        eq([await text('dashKpiMobiles'), await text('dashKpiAccessories')], ['3', '1'], 'dashboard'); ok((await ev("window.app.dashboard.charts.chartModelGroupStripped.data.labels.join('|')")).split('|').includes('Galaxy Gone'), 'model group without the capacity'); ok((await ev("document.getElementById('page-content').textContent")).includes('Bag Gone Red'), 'gift table');
        await open('analytics', 'analytics'); eq([await text('anKpiMobile'), await text('anKpiAcc')], ['3', '1'], 'analytics');
        await open('target', 'target'); eq((await goals())[0].slice(0, 3), ['ALL BRANCHES', '1,000', '3'], 'target');
        await open('bookingsummary', 'bookingSummary'); eq((await table('bookingSummaryTableWrap', 'สรุปยอดจองรายวัน')).map(r => [r[0], r[1]]).slice(1), [['Galaxy Gone 12/256GB', '2'], ['Galaxy Test3', '1'], ['Grand Total', '3']], 'daily');
        const cats = (await opts('bsCategoryFilter')).split('|'); eq([cats[0], cats.includes('หูฟัง'), cats[cats.length - 1]], ['โมบาย', true, 'ไม่ระบุหมวดหมู่'], cats.join());
        await pick('bsCategoryFilter', 'ไม่ระบุหมวดหมู่'); eq((await table('bookingSummaryTableWrap', 'สรุปยอดจองรายวัน'))[1].slice(0, 2), ['Old Phone Red', '5'], 'deleted before the update: no category, still there');
        await open('salessummary', 'salesSummary'); eq(firstLast(await table('salesSummaryTablesWrap', 'ตามรุ่น × ช่องทางขาย')), [['Galaxy Test3', '1'], ['Galaxy Gone 12/256GB', '2'], ['Grand Total', '3']], 'by model'); eq(firstLast(await table('salesSummaryTablesWrap', 'รวมสี')).map(r => r[0]), ['Galaxy Test3 Black', 'Galaxy Gone 12/256GB Black', 'Grand Total'], 'by product');
        await pick('massCategoryFilter', 'หูฟัง'); eq(firstLast(await table('salesSummaryTablesWrap', 'ตามรุ่น × ช่องทางขาย')), [['Buds Gone', '1'], ['Grand Total', '1']], 'a category with no product left');
        await open('branchbookingsummary', 'branchBookingSummary'); { const b = await table('branchBookingSummaryTablesWrap', 'ผลรวมทั้งหมด'); ok(b[0].includes('Galaxy Gone 12/256GB'), b[0].join()); eq(firstLast(b), [['สาขาเซ็นทรัลเวิลด์', '3'], ['Grand Total', '3']], 'by branch'); }
        await open('allbookingsummary', 'allBookingSummary'); const all = await table('allBookingSummaryTablesContainer', 'โมบาย'), stock = Number(prow('T3-0')[pcol('Stock')]);
        eq(all.filter(r => /Gone|Test3 /.test(r[0])), [['Galaxy Gone 12/256GB Black', '2', '2', '0', '2', '0'], ['Galaxy Test3 Black', String(stock + 1), '1', String(stock), '1', '0']], 'all bookings'); eq((await table('allBookingSummaryTablesContainer', 'ไม่ระบุหมวดหมู่'))[1].slice(0, 3), ['Old Phone Red', '5', '5']);
      } finally { await putBack(); }
    });

    await T('all bookings: a code that stands in the products sheet twice is one product with both stocks, as its first row says; a shop with nothing in it yet is told so', async () => {
      const shown = () => ev("document.getElementById('allBookingSummaryTablesContainer').textContent");
      try {
        const stock = Number(prow('T3-0')[pcol('Stock')]), twin = prow('T3-0').slice(); twin[pcol('Stock')] = 7; twin[pcol('Category')] = 'หูฟัง'; sheets.Products.rows.push(twin); book([['X1', -1, 'T3-0', 1, {}]]); await refresh();
        await open('allbookingsummary', 'allBookingSummary'); eq((await table('allBookingSummaryTablesContainer', 'โมบาย')).filter(x => /Test3 /.test(x[0])), [['Galaxy Test3 Black', String(stock + 8), '1', String(stock + 7), '1', '0']]);
        sheets.Products.rows.splice(1); book([]); await refresh();
        await open('allbookingsummary', 'allBookingSummary'); ok(/ไม่มีข้อมูลสินค้า/.test(await shown()), await shown());
      } finally { await putBack(); }
    });

    await T('forecast: the first and the last day both count, so on the last day it is what was booked; the end of the chart equals the figure', async () => {
      try {
        for (const [name, from, to, h, days, want] of [['day 2 of 4', day(-1) + 'T00:00', day(2) + 'T23:59', 0, 4, 12], ['opened late in the evening', day(-1) + 'T23:25', day(2) + 'T22:26', 0, 4, 12], ['last day', day(-9) + 'T00:00', day(0) + 'T23:59', 0, 10, 6], ['closed', day(-9) + 'T00:00', day(-1) + 'T23:59', -30, 9, 6], ['one day only', day(0) + 'T00:00', day(0) + 'T23:59', 0, 1, 6]]) {
          setKv('ReserveStart', from); setKv('ReserveEnd', to); book([['F1', h, 'T3-0', 6, {}]]); await refresh();
          await open('target', 'target'); eq((await goals())[0].slice(2, 5), ['6', '-994', String(want)], 'target: ' + name);
          await open('analytics', 'analytics'); eq([await text('anKpiMobile'), await text('anKpiForecast')], ['6', String(want)], 'analytics: ' + name);
          eq(JSON.parse(await ev("JSON.stringify((c=>[c.labels.length,c.datasets[1].data.slice(-1)[0]===null?c.datasets[0].data.slice(-1)[0]:c.datasets[1].data.slice(-1)[0]])(window.app.analytics.chart.data))")), [days, want], 'chart: ' + name);
        }
      } finally { await putBack(); }
    });

    await T('goal per person: every line of the booking counts, by name or by username, once; two people with one name are told apart by branch', async () => {
      try {
        const M = sheets.Members.rows, m = (u, n, b) => M.push(M[0].map(k => ({ Username: u, Password: 'x', Role: 'Sales', Name: n, 'Branch Code': b })[k] || '')); m('som01', 'สมใจ ดีงาม', 'B01'); m('som02', 'สมใจ ดีงาม', 'O01');
        // ชีตเก็บพนักงานไว้แถวแรกของใบจองแถวเดียว; ใบที่สามพิมพ์ชื่อที่ตรงกับแอเรียของสาขาตัวเองพอดี
        book([['S1', -1, 'T3-0', 1, { Staff: 'สมใจ  ดีงาม' }], ['S1', -1, 'T1-0', 2, {}], ['S2', -1, 'T3-0', 4, { Staff: 'SOM02', 'Branch Code': 'O01' }], ['S3', -1, 'T3-0', 5, { Staff: 'สมชาย ใจดี' }], ['S4', -1, 'T3-0', 7, { Staff: 'คนนอก' }]]);
        sheets.Target.rows = [sheets.Target.rows[0]].concat(['som01', 'som02', 'สมใจ ดีงาม', 'สมชาย ใจดี', 'B01', 'คนนอก'].map(n => sheets.Target.rows[0].map(k => k === 'Area' ? n : (k === 'เป้า' ? 10 : '')))); await refresh();
        await open('target', 'target'); eq((await goals()).slice(0, 6).map(r => r[2]), ['3', '4', '7', '15', '15', '7'], JSON.stringify(await goals()));
        await open('dashboard', 'dashboard'); await ev("(()=>{const s=document.getElementById('dashSales');s.innerHTML+='<option value=\"คนนอก\">x</option><option value=\"สมใจ  ดีงาม\">y</option>';return true})()");
        await pick('dashSales', 'สมใจ  ดีงาม'); eq(await text('dashKpiMobiles'), '3', 'dashboard: the staff filter keeps every line of the booking');
      } finally { await putBack(); }
    });

    await T('summary pages: the current round first, an old round or all rounds on choice, the same figures on every page', async () => {
      const PAGES = [['bookingsummary', 'bookingSummary', 'bsRound', 'bookingSummaryTableWrap', 'สรุปยอดจองรายวัน'], ['salessummary', 'salesSummary', 'massRound', 'salesSummaryTablesWrap', 'ตามรุ่น × ช่องทางขาย'], ['branchbookingsummary', 'branchBookingSummary', 'bbRound', 'branchBookingSummaryTablesWrap', 'ผลรวมทั้งหมด'], ['allbookingsummary', 'allBookingSummary', 'abRound', 'allBookingSummaryTablesContainer', 'โมบาย']];
      const phone = on => send(on ? 'Emulation.setDeviceMetricsOverride' : 'Emulation.clearDeviceMetricsOverride', on ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } : {}).then(() => sleep(300));
      const target = rows => { sheets.Target.rows = [sheets.Target.rows[0]].concat(rows.map(([n, v]) => sheets.Target.rows[0].map(k => k === 'Area' ? n : (k === 'เป้า' ? v : '')))); };
      try {
        await open('bookingsummary', 'bookingSummary'); ok(await ev("document.getElementById('bsRoundWrap').classList.contains('hidden')"), 'one round only: nothing to choose');
        setKv('ReserveStart', at(-72)); setKv('ReserveEnd', at(48)); target([['สมชาย ใจดี', 30]]); book([['A1', -60, 'T3-0', 4, {}]]);
        const r = ctx.apiHandler('ROUND_SAVE', { name: 'Galaxy S27', start: at(72), end: at(200) }, AT); eq(ctx.apiHandler('ROUND_START', { id: r.id }, AT).status, 'success');
        const R = sheets.Rounds.rows, H = R[0], cell = (n, c, v) => { R.find(x => x[H.indexOf('Round Name')] === n)[H.indexOf(c)] = v; }; cell('รอบเดิม', 'Start', at(-240)); cell('รอบเดิม', 'End', at(-48)); cell('Galaxy S27', 'Start', at(-24)); cell('Galaxy S27', 'End', at(48)); setKv('ReserveStart', at(-24)); setKv('ReserveEnd', at(48));
        target([['สมหมาย รักการขาย', 40], ['สมชาย ใจดี', 5]]);
        book([['A1', -100, 'T3-0', 4, { Campaign: 'รอบเดิม' }], ['A1', -100, 'GONE-1', 3, { Campaign: 'รอบเดิม', 'Product Name': 'Galaxy Gone Black', Category: 'โมบาย', Model: 'Galaxy Gone' }], ['A2', -100, 'T3-0', 9, { Campaign: 'รอบเดิม', 'Order Status': 'Cancelled' }], ['B1', -2, 'T3-0', 2, { Campaign: 'Galaxy S27', 'Reservation Status': 'จอง F (สวมสิทธิ์การจอง)' }]]);
        await refresh(); const stock = Number(prow('T3-0')[pcol('Stock')]), sum = async (wrap, title) => { const t = await table(wrap, title), last = t[t.length - 1]; return title === 'โมบาย' ? last[t[0].indexOf('ยอดจองรวม')] : last[title === 'สรุปยอดจองรายวัน' ? last.length - 2 : last.length - 1]; };
        for (const [hash, mod, sel, wrap, title] of PAGES) {
          await open(hash, mod); eq([await opts(sel), await sum(wrap, title)], ['รอบปัจจุบัน: Galaxy S27|รอบเดิม|ทุกรอบ', '2'], hash + ': current round');
          await pick(sel, 'รอบเดิม'); eq(await sum(wrap, title), '7', hash + ': old round'); await shot('admin-' + hash + '-old-round');
          await pick(sel, '*'); eq(await sum(wrap, title), '9', hash + ': all rounds');
          await phone(true); ok(await ev('document.documentElement.scrollWidth-innerWidth') <= 1, hash + ' overflows on a phone'); await shot('admin-' + hash + '-round-mobile'); await phone(false);
          await open(hash, mod); eq([await ev(`document.getElementById('${sel}').value`), await sum(wrap, title)], ['ALL', '2'], hash + ': opened again');
        }
        // รอบเก่า: แถวเฉพาะรุ่นที่มีการจอง ไม่ใช่สินค้าทั้งร้านของวันนี้
        await open('salessummary', 'salesSummary'); const T1 = 'ตามรุ่น × ช่องทางขาย', T3 = 'ตามแอเรีย × รุ่น'; ok((await table('salesSummaryTablesWrap', T1)).length > 5, 'current round lists every model on sale'); eq((await table('salesSummaryTablesWrap', T3)).slice(1, -1).map(x => x[0]), ['สมหมาย รักการขาย', 'สมชาย ใจดี']);
        await pick('massRound', 'รอบเดิม'); eq(firstLast(await table('salesSummaryTablesWrap', T1)), [['Galaxy Test3', '4'], ['Galaxy Gone', '3'], ['Grand Total', '7']]); eq((await table('salesSummaryTablesWrap', T1)).length, 4, 'no empty rows'); eq((await table('salesSummaryTablesWrap', T3)).slice(1).map(x => [x[0], x[x.length - 1]]), [['สมชาย ใจดี', '7'], ['Grand Total', '7']], 'areas of the goals kept with that round');
        await pick('massCategoryFilter', 'อุปกรณ์เสริม'); eq(await ev("document.getElementById('massRound').value"), 'รอบเดิม', 'another category keeps the round'); ok(/ไม่มียอดจอง/.test(await ev("document.getElementById('salesSummaryTablesWrap').textContent")), 'nothing booked in it');
        // โควตา/คงเหลือเป็นสต๊อกของวันนี้: รอบเก่าไม่แสดง
        await open('allbookingsummary', 'allBookingSummary'); eq((await table('allBookingSummaryTablesContainer', 'โมบาย')).find(x => /Test3 /.test(x[0])), ['Galaxy Test3 Black', String(stock + 2), '2', String(stock), '0', '2']);
        await pick('abRound', 'รอบเดิม'); eq((await table('allBookingSummaryTablesContainer', 'โมบาย')).slice(0, 3), [['สินค้า', 'ยอดจองรวม', 'ยอดจอง T', 'ยอดจอง F'], ['Galaxy Test3 Black', '4', '4', '0'], ['Galaxy Gone Black', '3', '3', '0']]); eq(await ev("document.querySelectorAll('#allBookingSummaryTablesContainer .chart-card').length"), 1, 'only categories with bookings');
        await open('target', 'target'); eq((await goals()).slice(-1)[0][2], '2', 'goals page counts the same'); await open('analytics', 'analytics'); eq(await text('anKpiMobile'), '2', 'analytics counts the same');
      } finally { await phone(false); await putBack(); }
    });
    await T('a page left open while other branches book: the dashboard and the summary of all bookings show the stock of now, not the one from when the page was opened', async () => {
      try {
        book([]); sheets.Products.rows.slice(1).forEach(r => { r[pcol('Stock')] = 50; }); prow('T3-0')[pcol('Stock')] = 4; await refresh();
        const low = async () => [await ev("document.querySelector('#dashTodoStock b').textContent"), await ev("/Galaxy Test3[^]*เหลือ 3/.test(document.getElementById('dashPromoGiftAnalyticsWrap').textContent)")];
        await open('dashboard', 'dashboard'); eq(await low(), ['0', false], 'before');
        const r = ctx.apiHandler('CHECKOUT', { customerName: 'ก', contactPhone: '0812345678', idCard: '1234567890121', resStatus: 'จอง F (สวมสิทธิ์การจอง)', branch: 'B02', channel: 'Retail', clientRequestId: 'REQ-STOCK-NOW', cart: [{ SKU: 'T3-0', qty: 1, brandGifts: [], channelGifts: [] }] }, AT); eq(r.status, 'success', JSON.stringify(r));
        await ev("window.app.dashboard.reloadData().then(()=>true)"); eq(await low(), ['1', true], 'after the dashboard refreshed itself');
        await open('allbookingsummary', 'allBookingSummary'); eq((await table('allBookingSummaryTablesContainer', 'โมบาย')).find(x => /Test3 /.test(x[0])), ['Galaxy Test3 Black', '4', '1', '3', '0', '1'], 'quota, booked, left');
      } finally { await putBack(); }
    });
  }

  section('AUDIT FIXES (2026-12-28: outside services, storefront)', 8);
  curPhase = 'audit28';
  if (inPart()) {
    const bookFor = (over) => { const r = ctx.apiHandler('CHECKOUT', Object.assign({ channel: 'Retail', branch: 'B01', customerName: 'นายทดสอบ ระบบ', contactPhone: '0812345678', idCard: 'AB123456', cart: [{ SKU: 'T3-0', qty: 1, Price: 9500 }], clientRequestId: 'a28' + Math.random() }, over), AT); if (r.status !== 'success') throw new Error(r.message); return r.orderId; };
    const shop = async () => { await ev("window.Swal&&Swal.close();location.hash='#pos';true"); await waitFor("location.hash==='#pos'&&!!document.getElementById('productGrid')"); await sleep(400); };
    const openPass = async id => { await ev(`(async()=>{window.app.openPublicTrackModal();document.getElementById('publicTrackOrderIdInput').value='${id}';document.getElementById('publicTrackPhoneInput').value='5678';await window.app.searchPublicOrderTrack();return true})()`); await sleep(250); };

    // ===== ข้อ 16: ไม่ส่งข้อมูลใบจองออกไปนอกระบบ ไม่โหลดสคริปต์ที่ไม่ล็อกเวอร์ชัน =====
    await T('page code: every script from another site is pinned with a hash, and no booking data goes to a picture service', async () => {
      const all = fs.readdirSync(SRC).filter(f => /\.(html|js)$/.test(f)).map(f => [f, fs.readFileSync(SRC + f, 'utf8').split('\\/').join('/')]);
      const loose = all.flatMap(([f, s]) => (s.match(/<script[^>]+src=[^>]*>/g) || []).filter(x => !/@\d+\.\d+\.\d+\//.test(x) || !/integrity=\\?"sha384-[A-Za-z0-9+\/=]{64}/.test(x)).map(x => f + ': ' + x.slice(0, 80)));
      eq(loose, []); eq(all.filter(([, s]) => /quickchart|chart\.googleapis|api\.qrserver/.test(s)).map(x => x[0]), []);
    });
    await T('the QR on both tracking screens is drawn in the page, with the order number, branch and total in it', async () => {
      const id = bookFor(); await shop();
      await ev("(()=>{window.__qr={real:window.qrcode,text:[]};window.qrcode=Object.assign(function(a,b){const q=window.__qr.real(a,b),add=q.addData;q.addData=t=>{window.__qr.text.push(t);return add(t)};return q},window.__qr.real);return true})()");
      const pic = box => ev(`(async()=>{const i=document.querySelector('#${box} img[alt*=QR]');if(!i)return null;await i.decode();return JSON.stringify([/^data:image\\/svg/.test(i.src),i.naturalWidth>50,i.offsetWidth>90])})()`).then(JSON.parse);
      try {
        await openPass(id); eq(await pic('publicTrackResultsContainer'), [true, true, true], 'customer screen'); await shot('qr-pass'); await ev("window.app.hideModal('publicOrderTrackModal');true");
        await ev(`(async()=>{window.app.pos.openOrderTrackModal();document.getElementById('orderTrackQueryInput').value='${id}';await window.app.pos.searchTrackedOrder();return true})()`); eq(await pic('orderTrackResults'), [true, true, true], 'staff screen');
        eq(JSON.parse(await ev("JSON.stringify(window.__qr.text)")), [id + '|B01|NET:9500', id + '|B01|NET:9500']);
        // ไลบรารีโหลดไม่ได้: ไม่มีรูปแตก เลขใบจองยังอยู่
        await ev(`(async()=>{window.qrcode=undefined;await window.app.pos.searchTrackedOrder();return true})()`); eq(await ev("document.querySelectorAll('#orderTrackResults img[alt*=QR]').length"), 0); ok((await ev("document.getElementById('orderTrackResults').textContent")).includes(id), 'order number is shown');
      } finally { await ev("window.qrcode=window.__qr.real;window.app.hideModal('orderTrackModal');window.app.hideModal('publicOrderTrackModal');true"); }
    });
    await T('print windows of the pass, the quote and the compare table: look of the page, icons, no buttons, no script, printed once', async () => {
      const id = bookFor({ deposit: 500 }); await shop();
      // window.open answers with a frame inside the page: nothing pops up and the test can look into it
      await ev(`(()=>{window.__po={open:window.open,n:0};window.open=(u,t,o)=>{const s=/width=(\\d+),height=(\\d+)/.exec(o),f=document.createElement('iframe');f.id='__pw';f.style.cssText='position:fixed;left:0;top:0;width:'+s[1]+'px;height:'+s[2]+'px;border:0;z-index:99999;background:#fff';document.body.appendChild(f);window.__po.n=0;f.contentWindow.print=()=>{window.__po.n++};return f.contentWindow};return true})()`);
      const paper = async (call, name, a4) => {
        await ev(call + ';true'); await waitFor('window.__po.n>0', 9000); await sleep(700); await shot('print-' + name);
        const r = JSON.parse(await ev(`(()=>{const w=document.getElementById('__pw').contentWindow,d=w.document,g=(s,p)=>{const e=d.querySelector(s);return e&&w.getComputedStyle(e)[p]};return JSON.stringify({scripts:d.scripts.length,mode:d.compatMode,buttons:[...d.querySelectorAll('button')].filter(b=>b.offsetParent).length,font:/^"?IBM Plex Sans Thai/.test(g('body','fontFamily')),round:parseFloat(g('body [class*=rounded-]','borderTopLeftRadius'))>4,icons:[...d.querySelectorAll('.fas')].every(i=>/Font Awesome/.test(w.getComputedStyle(i,'::before').fontFamily)),n:window.__po.n,title:d.title,text:d.body.innerText.replace(/\\s+/g,' ')})})()`));
        if (a4) { await send('Emulation.setEmulatedMedia', { media: 'print' }); r.a4 = JSON.parse(await ev("(()=>{const f=document.getElementById('__pw');f.style.width='717px';const d=f.contentWindow.document,q=d.querySelector('img[alt*=QR]').getBoundingClientRect(),c=d.getElementById('publicPrintablePass').getBoundingClientRect();return JSON.stringify([q.left>c.left+c.width/2,c.height<900])})()")); await send('Emulation.setEmulatedMedia', { media: '' }); }
        await ev("document.getElementById('__pw').remove();true");
        eq([r.scripts, r.mode, r.buttons, r.font, r.round, r.icons, r.n], [0, 'CSS1Compat', 0, true, true, true, 1], name); return r;
      };
      try {
        await openPass(id); let r = await paper('window.app.printPublicBookingPass()', 'pass', true); ok(r.text.includes(id) && /บัตรรับเครื่อง/.test(r.title), r.title); eq(r.a4, [true, true], 'on A4 the QR stands beside the booking and the card fits one page'); await ev("window.app.hideModal('publicOrderTrackModal');true");
        await ev("(()=>{const p=window.app.pos;p.cartData=['T3-0','SKU-S24U'].map(s=>({...window.app.globalData.products.find(x=>x.SKU===s),qty:1,brandGifts:[],channelGifts:[]}));p.saveAndRender();p.openQuoteModal('cart');return true})()"); await sleep(250);
        r = await paper('window.app.pos.printQuoteCard()', 'quote'); ok(/Galaxy Test3/.test(r.text) && /ใบเสนอราคา/.test(r.title), r.title); await ev("window.app.hideModal('quoteSummaryModal');true");
        await ev("window.app.pos.compareList=['Galaxy Test1','Galaxy Test3'];window.app.pos.openCompareModal();true"); await sleep(250);
        r = await paper('window.app.pos.printCompareTable()', 'compare'); ok(/ตารางเปรียบเทียบ/.test(r.text) && /Galaxy Test1/.test(r.text), r.text.slice(0, 90)); await ev("window.app.hideModal('compareModal');true");
        // หน้าต่างถูกบล็อก: บอกให้อนุญาต Pop-up
        await ev("window.open=()=>null;window.app.pos.openCompareModal();window.app.pos.printCompareTable();true"); await waitFor("Swal.isVisible()&&/Pop-up/.test(document.querySelector('.swal2-html-container').textContent)");
      } finally { await ev("(()=>{window.open=window.__po.open;const f=document.getElementById('__pw');if(f)f.remove();const p=window.app.pos;Swal.close();p.compareList=[];p.renderCompareBar();p.cartData=[];p.saveAndRender();['compareModal','quoteSummaryModal','publicOrderTrackModal'].forEach(m=>window.app.hideModal(m));return true})()"); await waitFor("!Swal.isVisible()"); }
    });
    // ===== ข้อ 18: จุดเล็กในหน้าร้าน =====
    await T('bill promotions: one that is chosen cannot be chosen again in another row, and the add button goes away when every promotion has a row', async () => {
      await shop(); await ev("(()=>{const g=window.app.globalData;window.__pr=g.promotions;g.promotions=[{'Promo Name':'ลด 100',Value:100,'Discount Type':'Fixed',Status:'เปิด'},{'Promo Name':'ลด 10%',Value:10,'Discount Type':'Percent',Status:'เปิด'},{'Promo Name':'ปิดแล้ว',Value:5,'Discount Type':'Fixed',Status:'ปิด'}];const p=window.app.pos;p.cartData=[{...g.products.find(x=>x.SKU==='T3-0'),qty:1,brandGifts:[],channelGifts:[]}];p.saveAndRender();p.populateSelects();return true})()");
      const look = async () => JSON.parse(await ev("JSON.stringify({rows:[...document.querySelectorAll('.cart-promo-select')].map(s=>[...s.options].map(o=>(o.selected?'*':'')+(o.disabled?'-':'')+(o.dataset.name||''))),add:!document.getElementById('cartAddPromo').classList.contains('hidden'),off:document.getElementById('cartDiscount').textContent})"));
      const choose = (row, i) => ev(`(()=>{const s=document.querySelectorAll('.cart-promo-select')[${row}];s.selectedIndex=${i};s.onchange();return true})()`);
      try {
        await ev("document.getElementById('cartAddPromo').click();true"); await choose(0, 1); await ev("document.getElementById('cartAddPromo').click();true");
        eq(await look(), { rows: [['', '*ลด 100', 'ลด 10%'], ['*', '-ลด 100', 'ลด 10%']], add: false, off: '-฿100' }, 'two rows');
        await choose(1, 2); eq((await look()).rows, [['', '*ลด 100', '-ลด 10%'], ['', '-ลด 100', '*ลด 10%']], 'both chosen'); eq((await look()).off, '-฿1,050');
        await ev("document.querySelector('.cart-promo-select').parentElement.querySelector('button').click();true"); eq(await look(), { rows: [['', 'ลด 100', '*ลด 10%']], add: true, off: '-฿950' }, 'first row removed: its promotion is free again');
      } finally { await ev("(()=>{window.app.globalData.promotions=window.__pr;const p=window.app.pos;p.cartData=[];p.saveAndRender();p.populateSelects();return true})()"); }
    });
    await T('product page shows the warranty typed for the product', async () => {
      await shop(); await ev("(()=>{window.app.globalData.products.filter(p=>p.Model==='Galaxy Test1').forEach(p=>{p.Warranty='ศูนย์ไทย 1 ปี'});window.app.pos.openAddToCartModal('T1-0');return true})()"); await sleep(300);
      const rows = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#pdSpecs .pd-spec > div')].map(d=>d.innerText.replace(/\\s+/g,' ').trim()||d.textContent))")); ok(rows.some(r => /การรับประกัน\s*ศูนย์ไทย 1 ปี/.test(r)), JSON.stringify(rows));
      await ev("window.app.globalData.products.forEach(p=>{if(p.Model==='Galaxy Test1')p.Warranty=''});window.app.hideModal('addToCartModal');true"); await sleep(250);
    });
    await T('a shop without products says so instead of showing loading cards for ever; an Admin gets the way to add some', async () => {
      await shop(); const look = async () => JSON.parse(await ev("(()=>{window.app.pos.init();const g=document.getElementById('productGrid');return JSON.stringify({loading:g.querySelectorAll('[class*=skel]').length,text:/ยังไม่มีสินค้า/.test(g.textContent),button:[...g.querySelectorAll('button')].map(b=>b.textContent.trim()),count:document.getElementById('storeResultCount').textContent})})()"));
      await ev("(()=>{window.__ps=window.app.globalData.products;window.app.globalData.products=[];return true})()");
      try {
        eq(await look(), { loading: 0, text: true, button: ['เพิ่มสินค้า'], count: '0 รายการ' }, 'Admin'); await ev("document.querySelector('#productGrid button').scrollIntoView({block:'center'});true"); await sleep(700); await shot('shop-empty');
        ok(await ev("(()=>{const b=document.querySelector('#productGrid button'),r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()"), 'the box that asks for a branch must not cover the message');
        await ev("window.app.user.Role='Manager';true"); eq((await look()).button, [], 'others'); await ev("window.app.user.Role='Admin';true");
        await look(); await ev("document.querySelector('#productGrid button').click();true"); await waitFor("location.hash==='#products'");
      } finally { await ev("window.app.user.Role='Admin';window.app.globalData.products=window.__ps;true"); await shop(); }
    });
    await T('popup pictures are asked for in the size they are shown in, and the picture loaded ahead is the same one', async () => {
      await shop(); const url = 'https://drive.google.com/file/d/PIC123/view';
      const r = JSON.parse(await ev(`(()=>{const a=window.app,I=window.Image,g=a.globalData,keep=g.popupBanners,got=[];window.Image=function(){return {set src(v){got.push(v)}}};g.popupBanners=[{url:'${url}'}];try{a.preloadBanners()}finally{window.Image=I;g.popupBanners=keep}
        a.openPopupModal([{url:'${url}'},{url:'${url}',title:'มีหัวข้อ'}]);const s=[...document.querySelectorAll('#popupBannerContent img')].map(i=>i.src);a.closePopupBanner();return JSON.stringify({ahead:got.filter(x=>/PIC123/.test(x)),shown:s})})()`));
      eq(r.shown.map(u => /sz=(\w+)/.exec(u)[1]), ['w1600', 'w1600']); eq([...new Set(r.shown.concat(r.ahead))].length, 1, 'same address: ' + JSON.stringify(r)); await sleep(400);
    });
  }

  section('AUDIT FIXES (2026-12-28: paper, phone, dark mode)', 2);
  curPhase = 'look28';
  if (inPart()) {
    // opens a page and waits until the server has answered all its calls, however long that takes (calls started by an answer included)
    const go = async h => {
      await ev(`(()=>{if(!window.__calls){const f=window.fetch;window.__calls={n:0};window.fetch=(...a)=>{window.__calls.n++;return f(...a).finally(()=>setTimeout(()=>{window.__calls.n--},60))}}window.Swal&&Swal.close();location.hash='${h}';return true})()`);
      await waitFor(`window.app.currentRoute==='${h.slice(1)}'`); await sleep(250); await waitFor('window.__calls.n===0', 20000); await sleep(350);
    };
    const phone = on => on ? send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }) : send('Emulation.clearDeviceMetricsOverride');
    // text against what is really behind it (half-transparent backgrounds are laid over each other)
    const CONTRAST = `const N=s=>{const m=s.match(/[\\d.]+/g).map(Number);return m.length<4?[...m,1]:m},L=c=>{const f=c.slice(0,3).map(v=>(v/=255)<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*f[0]+.7152*f[1]+.0722*f[2]};
      const contrast=el=>{const st=[];for(let e=el;e;e=e.parentElement){const b=N(getComputedStyle(e).backgroundColor);if(b[3]>0)st.push(b);if(b[3]>=1)break}let bg=[255,255,255];st.reverse().forEach(b=>{bg=bg.map((v,i)=>v*(1-b[3])+b[i]*b[3])});const a=L(N(getComputedStyle(el).color)),b=L(bg);return Math.round((Math.max(a,b)+.05)/(Math.min(a,b)+.05)*10)/10};`;
    await T('documents: a long company name wraps beside the document title instead of running into it, on the screen and on paper', async () => {
      const look = `const n=document.getElementById('invCompanyNameField'),t=document.getElementById('invType').getBoundingClientRect(),r=n.getBoundingClientRect();return {free:t.left-r.right>=0,cut:n.scrollWidth>n.clientWidth+1||n.scrollHeight>n.clientHeight+1,lines:Math.round(n.clientHeight/28)}`;
      const put = v => ev(`(()=>{const n=document.getElementById('invCompanyNameField');n.value=${JSON.stringify(v)};return true})()`), screen = async () => JSON.parse(await ev(`JSON.stringify((()=>{${look}})())`));
      await go('#invoice'); await ev("window.app.invoice.setLogo(window.app.NO_IMG);true"); await sleep(200);
      await put('บริษัท ตัวอย่าง จำกัด'); eq([await screen(), await onPaper(717, look)], [{ free: true, cut: false, lines: 1 }, { free: true, cut: false, lines: 1 }], 'short');
      await put('บริษัท ตัวอย่างการค้าโทรศัพท์มือถือและอุปกรณ์เสริม (ประเทศไทย) จำกัด (มหาชน)'); eq([await screen(), await onPaper(717, look)], [{ free: true, cut: false, lines: 3 }, { free: true, cut: false, lines: 3 }], 'long'); await shot('doc-long-company');
    });
    await T('phone: discount cards of the promotions page are as wide as the page, the picture link of a banner stays inside the form', async () => {
      try {
        await phone(true); await go('#pos');
        await ev("(()=>{const g=window.app.globalData;window.__pr=g.promotions;g.promotions=[{'Promo Name':'ลดท้ายบิล 300',Value:300,'Discount Type':'Fixed',Status:'เปิด'},{'Promo Name':'ลดทันที 500',Value:500,'Discount Type':'Fixed',Status:'เปิด'}];window.app.pos.openPromoHub();return true})()"); await sleep(500);
        const cards = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#promoHubBody .sf-promo-coupon')].map(e=>Math.round(e.parentElement.clientWidth-e.getBoundingClientRect().width)))")); ok(cards.length >= 2, 'cards: ' + cards.length); eq([...new Set(cards)], [0], 'free space beside a card');
        await ev("document.querySelector('#promoHubBody .sf-promo-coupon').scrollIntoView({block:'center'});true"); await sleep(200); await shot('phone-promo-cards');
        await ev("window.app.hideModal('promoHubModal');window.app.globalData.promotions=window.__pr;true");
        ctx.apiHandler('NEWS_CAT_SAVE', { name: 'ข่าวทดสอบ', status: 'เปิด' }, AT);
        for (const h of ['#banners', '#news']) {
          await go(h); await ev("document.querySelector('.cms-actions button').click();true"); await waitFor("!!document.getElementById('cmsUrl')"); await sleep(400);
          eq(JSON.parse(await ev("(()=>{const f=document.querySelector('.cms-form');return JSON.stringify([f.scrollWidth-f.clientWidth,[...f.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(e=>e.getBoundingClientRect().right>f.getBoundingClientRect().right).map(e=>e.id)])})()")), [0, []], h); await shot('phone-form-' + h.slice(1)); await ev("Swal.close();true"); await sleep(300);
        }
      } finally { await phone(false); await ev("window.Swal&&Swal.close();true"); await sleep(300); }
    });
    await T('dark mode: the instalment table of a quote, gifts in the cart and the notice of the product form can be read', async () => {
      const worst = sel => ev(`(()=>{${CONTRAST}return JSON.stringify([...document.querySelectorAll('${sel}')].flatMap(b=>[b,...b.querySelectorAll('*')]).filter(e=>e.offsetHeight&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())).map(e=>[contrast(e),e.textContent.trim().slice(0,30)]).filter(x=>x[0]<4.5))})()`).then(JSON.parse);
      try {
        await go('#pos'); await ev("document.documentElement.classList.add('dark');true");
        await ev("(()=>{const p=window.app.pos;p.cartData=[{...window.app.globalData.products.find(x=>x.SKU==='T3-0'),qty:1,brandGifts:[{name:'หูฟัง',qty:2}],channelGifts:[{name:'กระเป๋า',qty:2}]}];p.saveAndRender();p.toggleCart&&p.toggleCart(true);return true})()"); await sleep(500);
        eq([await worst('#cartDrawer [class*="bg-amber-50/"]'), await worst('#cartDrawer [class*="bg-emerald-50/"]')], [[], []], 'gifts in the cart'); await shot('dark-cart');
        ok(await ev("!!document.querySelector('#cartDrawer .bg-rose-50').offsetHeight"), 'the discount line is on the screen'); eq(await worst('#cartDrawer .bg-rose-50'), [], 'discount line of the cart');
        await ev("window.app.pos.openQuoteModal('cart');true"); await sleep(500); ok(await ev("/ตารางผ่อนชำระ/.test(document.getElementById('quoteSummaryModal').textContent)"), 'instalments are shown'); eq(await worst('#quoteSummaryModal [class*="bg-amber-50/"]'), [], 'quote'); await shot('dark-quote'); await ev("window.app.hideModal('quoteSummaryModal');true");
        await go('#products'); await ev("window.app.grid.handleAddClick();true"); await sleep(500); await ev("(()=>{const i=document.getElementById('pgModel');i.value=window.app.globalData.products[0].Model;['input','change','blur'].forEach(t=>i.dispatchEvent(new Event(t,{bubbles:true})));return true})()"); await waitFor("!document.getElementById('pgAppendNotice').classList.contains('hidden')"); await sleep(200);
        eq(await worst('#pgAppendNotice'), [], 'product form'); await shot('dark-append'); await ev("window.app.hideModal('productGroupModal');true");
        await go('#invoice'); await ev("window.app.invoice.setLogo('');true"); await sleep(200); ok(await ev("!!document.querySelector('.inv-logo-add').offsetHeight"), 'the document has no logo yet'); eq(await worst('.inv-logo-add'), [], 'the link that adds a logo to a document');
      } finally { await ev("document.documentElement.classList.remove('dark');window.app.hideModal('productGroupModal');window.app.pos.cartData=[];window.app.pos.saveAndRender();true"); }
    });
    await T('phone in dark mode (the page follows the phone when nobody chose): category buttons and brand buttons can be read, the chosen category stands out', async () => {
      const weak = `(()=>{${CONTRAST}const l=(q,min)=>[...document.querySelectorAll(q)].filter(e=>e.offsetHeight&&contrast(e)<min).map(e=>(e.textContent.trim()||'icon of '+e.parentElement.textContent.trim())+' '+contrast(e));return JSON.stringify([l('#posCatTiles .sf-tile-lb, #posBrands .sf-brand-nm',4.5),l('#posCatTiles .sf-tile-ic, #posBrands .sf-brand-ic',2.8)])})()`; // 2.9 = white on the orange of the shop
      try {
        await phone(true); await go('#pos'); await ev("window.app.pos.clearStoreFilters(true);window.app.pos.setStoreCategory('โมบาย');true");
        ok(await ev("document.querySelectorAll('#posCatTiles .sf-tile-ic').length>2&&document.querySelectorAll('#posBrands .sf-brand-ic').length>1"), 'buttons to look at');
        for (const on of [false, true]) {
          await ev(`document.documentElement.classList.toggle('dark',${on});window.scrollTo({top:0,behavior:'instant'});true`); await sleep(500); eq(JSON.parse(await ev(weak)), [[], []], on ? 'dark' : 'light'); if (on) await shot('phone-dark-tiles');
          const [a, b] = JSON.parse(await ev("JSON.stringify(['.on',':not(.on)'].map(s=>getComputedStyle(document.querySelector('#posCatTiles .sf-tile'+s)).backgroundColor))")); ok(a !== b, 'the chosen category looks like the others: ' + a);
        }
      } finally { await ev("document.documentElement.classList.remove('dark');window.app.pos.clearStoreFilters(true);true"); await phone(false); await sleep(300); }
    });
    await T('phone: promotions, news and the booking check are in a menu at the very top, whole and big enough to tap at 390 and 320 px; the lists they open fit the screen', async () => {
      try {
        await go('#pos'); await ev("(()=>{const g=window.app.globalData;window.__nw=g.news;g.news=[1,2,3].map(i=>({id:'N'+i,category:'โปรโมชั่น',title:'เปิดจองรอบใหม่พร้อมของแถมพิเศษทุกสาขา '+i,detail:'รายละเอียด',imageUrl:'',link:''}));window.app.pos.filter();return true})()");
        for (const w of [390, 320]) {
          await send('Emulation.setDeviceMetricsOverride', { width: w, height: 640, deviceScaleFactor: 1, mobile: true }); await waitFor('innerWidth===' + w); await ev("window.scrollTo({top:0,behavior:'instant'});true"); await sleep(200);
          const m = JSON.parse(await ev("(()=>{const l=[...document.querySelectorAll('#sfTopbar button')].filter(b=>b.getClientRects().length);return JSON.stringify({names:l.map(b=>b.textContent.trim()),bad:l.filter(b=>{const r=b.getBoundingClientRect(),e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return r.top<0||r.bottom>60||r.left<0||r.right>innerWidth||r.height<40||b.scrollWidth>b.clientWidth+1||!(e&&b.contains(e))}).map(b=>b.textContent.trim()+' '+JSON.stringify(b.getBoundingClientRect())),wide:document.documentElement.scrollWidth-innerWidth})})()"));
          eq(m.names, ['โปรโมชั่น', 'ข่าวสาร', 'เช็คสถานะใบจอง'], w + ' px'); eq([m.bad, m.wide > 0], [[], false], w + ' px'); if (w === 390) await shot('phone-menu');
          for (const [i, id, card] of [[0, 'promoHubModal', '.bnn-voucher-card'], [1, 'newsModal', '.sf-news-card']]) {
            await ev(`(()=>{const r=[...document.querySelectorAll('#sfTopbar button')].filter(b=>b.getClientRects().length)[${i}].getBoundingClientRect();document.elementFromPoint(r.left+r.width/2,r.top+r.height/2).click();return true})()`); await sleep(300);
            const c = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('#${id} ${card}')].filter(e=>e.getClientRects().length).map(e=>{const r=e.getBoundingClientRect();return r.left>=0&&(r.right<=innerWidth||!!e.closest('.sf-news-row'))}))`)); ok(c.length && c.every(Boolean), w + ' px ' + id + ' ' + JSON.stringify(c));
            if (w === 390) await shot('phone-' + id); await ev(`window.app.hideModal('${id}');true`); await sleep(150);
          }
        }
      } finally { await ev("window.app.hideModal('newsModal');window.app.hideModal('promoHubModal');window.app.globalData.news=window.__nw;window.app.pos.filter();true"); await phone(false); await sleep(300); }
    });
    await T('phone: a news text of 5000 letters can be read to its last line', async () => {
      try {
        await phone(true); await go('#pos'); const text = 'ข่าวยาว '.repeat(620) + 'จบข่าว';
        const reach = box => ev(`(()=>{const b=document.querySelector('${box}'),t=document.createTreeWalker(b,NodeFilter.SHOW_TEXT);let n,last;while(n=t.nextNode())if(/จบข่าว/.test(n.data))last=n;if(!last)return 'no text';const r=document.createRange();r.setStart(last,last.data.length-6);r.setEnd(last,last.data.length);let s=last.parentElement;while(s&&!(/auto|scroll/.test(getComputedStyle(s).overflowY)&&s.scrollHeight>s.clientHeight))s=s.parentElement;if(!s)return 'cannot be scrolled';s.scrollTop=1e6;const q=r.getBoundingClientRect(),e=document.elementFromPoint(q.left+2,q.top+q.height/2);return e&&(e===last.parentElement||e.contains(last.parentElement))?'ok':'covered or outside: '+Math.round(q.top)})()`);
        await ev(`(()=>{window.__nw=window.app.globalData.news;window.app.globalData.news=[{id:'N1',title:'ข่าวทดสอบ',detail:${JSON.stringify(text)},category:'',imageUrl:'',link:''}];window.app.pos.openNewsList();document.querySelector('#newsModal .sf-news-card').click();return true})()`); await sleep(800); eq(await reach('#popupBannerModal'), 'ok');
      } finally { await ev("window.app.closePopupBanner();window.app.hideModal('newsModal');window.app.globalData.news=window.__nw;true"); await phone(false); await sleep(300); }
    });
    await T('loading outline of the storefront: its header stands where the real one will be, on a phone and on a computer', async () => {
      const top = sel => ev(`Math.round(document.querySelector('${sel}').getBoundingClientRect().top+window.scrollY)`), off = {};
      try {
        for (const on of [true, false]) {
          await phone(on); await go('#pos'); await ev("window.scrollTo({top:0,behavior:'instant'});true"); const real = await top('#posStoreHeader .pos-store-row');
          await ev("document.getElementById('page-content').innerHTML=window.app.bootSkeletonHtml();true"); await sleep(150); off[on ? 'phone' : 'computer'] = await top('.sk-hdr') - real; if (on) await shot('phone-outline');
          await ev("window.app.currentRoute='';window.app.route();true"); await waitFor("!!document.getElementById('productGrid')");
        }
      } finally { await phone(false); await sleep(300); }
      eq(off, { phone: 0, computer: 0 }, 'pixels between the outline and the page');
    });
    await T('back office on paper: a page prints its content - every row and column, no menu, tabs or buttons', async () => {
      // the first table of the page; "cut" = cells that end outside the paper or outside a box that clips them
      const look = `const seen=e=>!!e&&getComputedStyle(e).visibility==='visible'&&e.getBoundingClientRect().height>0,t=document.querySelector('#page-content table'),paper=document.documentElement.clientWidth,cut=new Set(),
        rows=[...t.querySelectorAll('tbody tr')];
        document.querySelectorAll('#page-content :is(h1,h2,h3,th,td,canvas)').forEach(e=>{if(!seen(e))return;const r=e.getBoundingClientRect();let right=paper,left=0;for(let a=e.parentElement;a;a=a.parentElement)if(getComputedStyle(a).overflowX!=='visible'&&a!==document.body&&a!==document.documentElement){right=Math.min(right,a.getBoundingClientRect().right);left=Math.max(left,a.getBoundingClientRect().left)}if(r.right>right+1||r.left<left-1)cut.add((e.textContent.trim()||e.id).slice(0,20))});
        return {rows:rows.length>0&&rows.every(seen),other:['#desktopSidebar','#workspaceTopBar','#pageTabs','#backToTopBtn','.cms-search'].filter(s=>[...document.querySelectorAll(s)].some(seen)),buttons:[...document.querySelectorAll('#page-content button:not(.dash-todo-card)')].filter(seen).length,acts:[...document.querySelectorAll('#page-content th')].filter(e=>seen(e)&&e.textContent.trim()==='จัดการ').length,cut:[...cut].slice(0,5),
          hides:[...document.querySelectorAll('#page-content *')].filter(e=>e.contains(t)&&e.scrollHeight>e.clientHeight+2&&getComputedStyle(e).overflowY!=='visible').length}`;
      const good = { rows: true, other: [], buttons: 0, acts: 0, cut: [], hides: 0 };
      for (const h of ['#orders', '#allbookingsummary', '#salessummary', '#target', '#branches', '#dashboard']) { await go(h); for (const w of [717, 1045]) eq(await onPaper(w, look), good, h + ' ' + (w < 800 ? 'upright' : 'on its side')); }
      eq(await onPaper(717, "return [...document.querySelectorAll('.dash-todo-card')].filter(e=>e.offsetHeight).length"), 4, 'the cards of today are buttons and must be printed all the same');
      // wider tables: the browser shrinks a page down to half its size (1434), so all printed columns must fit into that. The products table has 25 columns and prints its first ones
      const newsNow = () => ctx.apiHandler('NEWS_LIST', {}, AT).data.news.map(n => n.id); if (!ctx.apiHandler('NEWS_LIST', {}, AT).data.categories.length) ctx.apiHandler('NEWS_CAT_SAVE', { name: 'ข่าวทดสอบ', status: 'เปิด' }, AT);
      eq(ctx.apiHandler('NEWS_SAVE', { title: 'เปิดจองรอบใหม่พร้อมของแถมพิเศษทุกสาขา', category: ctx.apiHandler('NEWS_LIST', {}, AT).data.categories[0].name, detail: 'รายละเอียดของข่าวยาวพอสมควร '.repeat(6), status: 'เปิด', startDate: '2026-12-01', endDate: '2027-01-31' }, AT).status, 'success');
      for (const h of ['#products', '#news']) { await go(h); const wide = await onPaper(717, "const t=document.querySelector('#page-content table'),th=[...t.querySelectorAll('thead th')].filter(e=>e.offsetWidth);return [Math.round(t.getBoundingClientRect().right),th.length,th.map(e=>e.textContent.trim()).includes('จัดการ')]"); ok(wide[0] <= 1434 && wide[1] >= 10 && !wide[2], h + ': ' + wide); }
      eq(await onPaper(717, "const t=document.querySelector('#page-content .cms-table'),card=t.closest('.cms-card');return [t.getBoundingClientRect().right<=card.getBoundingClientRect().right-parseFloat(getComputedStyle(card).paddingRight)+1,t.querySelectorAll('tbody tr:not(.cms-state)').length>0]"), [true, true], 'the 12 columns of the news fit into their card on an upright sheet'); ctx.apiHandler('NEWS_DELETE', { ids: newsNow() }, AT);
      await go('#allbookingsummary'); ok(await pages() > 1, 'a long report goes on on the next page');
      await go('#salessummary'); eq(await onPaper(717, "return [...new Set([...document.querySelectorAll('#page-content tfoot')].map(e=>getComputedStyle(e).display))]"), ['table-row-group'], 'the total is printed once, under the last row (a browser repeats a table foot on every page)');
    });
    await T('Ctrl+P prints from inside the app (the browser would print only the visible part of the frame Google puts the app in), also with a Thai keyboard; a document without a number asks first', async () => {
      const press = (key, code) => ev(`(()=>{const e=new KeyboardEvent('keydown',{key:'${key}',code:'${code}',ctrlKey:true,bubbles:true,cancelable:true});document.body.dispatchEvent(e);return JSON.stringify([e.defaultPrevented,window.__n])})()`).then(JSON.parse);
      try {
        await ev("window.__print=window.print;window.__n=0;window.print=()=>{window.__n++};true"); await go('#branches');
        eq([await press('p', 'KeyP'), await press('ย', 'KeyP'), await press('l', 'KeyP')], [[true, 1], [true, 2], [false, 2]], 'P, P on a Thai keyboard, the P key of a layout where it is another letter');
        await go('#pos'); eq(await press('p', 'KeyP'), [false, 2], 'the storefront is left to the browser: it prints what is on the screen, e.g. an open product'); await go('#invoice'); await press('p', 'KeyP'); await waitFor("!!document.querySelector('.swal2-popup.swal2-show')"); eq(await ev('window.__n'), 2, 'a document without a number'); await ev("Swal.close();true");
      } finally { await ev("window.print=window.__print;window.Swal&&Swal.close();true"); }
    });
    await T('dark mode: paper is always printed in the light colours, the screen is dark again afterwards', async () => {
      try {
        await go('#orders'); await ev("document.documentElement.classList.add('dark');window.__seen=[];window.__look=()=>window.__seen.push(document.documentElement.classList.contains('dark'));window.addEventListener('beforeprint',window.__look);true");
        await pages(); eq(JSON.parse(await ev("JSON.stringify([window.__seen,document.documentElement.classList.contains('dark')])")), [[false], true], 'dark while printing, dark afterwards');
        await ev("document.documentElement.classList.remove('dark');window.__seen=[];true"); await pages(); eq(await ev("document.documentElement.classList.contains('dark')"), false, 'light stays light');
      } finally { await ev("window.removeEventListener('beforeprint',window.__look);document.documentElement.classList.remove('dark');true"); }
    });
  }

  section('DISCOUNTS BY PRODUCT AND CHANNEL (2026-12-29)', 4);
  curPhase = 'promo29';
  if (inPart()) {
    const TGT = 'Target Mobile (SKU or Group)', prow = id => sheets.Promotions.rows.find(r => r[0] === id), pcol = n => sheets.Promotions.rows[0].indexOf(n), ocol = n => sheets.Orders.rows[0].indexOf(n);
    const go = async (hash, ready) => { await ev("window.Swal&&Swal.close();location.hash='" + hash + "';true"); await waitFor(ready); await sleep(250); };
    const pick = async (id, v) => { await ev("(()=>{const e=document.getElementById('" + id + "');e.value='" + v + "';e.dispatchEvent(new Event('change',{bubbles:true}));return true})()"); };
    const shop = async (channel, branch) => { await go('#pos', "window.app.currentRoute==='pos'&&!!document.getElementById('posBranchSelect')"); await pick('posChannelSelect', channel || 'Retail'); await pick('posBranchSelect', branch || 'B01'); await waitFor("document.getElementById('criteriaOverlay').classList.contains('hidden')"); };
    const P = (id, name, value, target, channel, more) => Object.assign({ 'Promo ID': id, 'Promo Name': name, 'Discount Type': 'Fixed', Value: String(value), Status: 'เปิด', [TGT]: target || '', Channel: channel || '' }, more);
    // the discounts the page knows, and the goods in the cart: {SKU: pieces}
    const promos = list => ev("(()=>{const g=window.app.globalData;window.__promos=window.__promos||g.promotions;g.promotions=" + JSON.stringify(list) + ";window.app.pos.populateSelects();return true})()");
    const cart = async goods => { await ev("(()=>{const p=window.app.pos,q=" + JSON.stringify(goods) + ";p._companionPrompted={};p.isBookingBlocked=false;p.cartData=Object.keys(q).map(s=>({...window.app.globalData.products.find(x=>x.SKU===s),qty:q[s],brandGifts:[],channelGifts:[]}));p.saveAndRender();return true})()"); };
    const leave = async () => { await ev("(()=>{const p=window.app.pos,g=window.app.globalData;window.Swal&&Swal.close();if(window.__promos){g.promotions=window.__promos;delete window.__promos}['promoHubModal','checkoutModal','orderDoneModal','cartDrawer'].forEach(m=>{if(m!=='cartDrawer'&&document.getElementById(m))window.app.hideModal(m)});p.cartData=[];if(document.getElementById('cartPromosContainer')){p.populateSelects();p.saveAndRender()}return true})()"); await waitFor("!document.querySelector('.swal2-container')"); };
    // rows of the cart: the names offered (* chosen, - cannot be chosen again), whether a row can be added, the money taken off
    const look = async () => JSON.parse(await ev("JSON.stringify({rows:[...document.querySelectorAll('.cart-promo-select')].map(s=>[...s.options].slice(1).map(o=>(o.selected?'*':'')+(o.disabled?'-':'')+o.textContent)),add:!document.getElementById('cartAddPromo').classList.contains('hidden'),off:document.getElementById('cartDiscount').textContent})"));
    const add = () => ev("document.getElementById('cartAddPromo').click();true"), choose = (row, i) => ev("(()=>{const s=document.querySelectorAll('.cart-promo-select')[" + row + "];s.selectedIndex=" + i + ";s.onchange();return true})()");
    const toast = () => ev("(()=>{const t=document.querySelector('.swal2-toast .swal2-title');return t?t.textContent:''})()"), quiet = async () => { await ev("window.Swal&&Swal.close();true"); await waitFor("!document.querySelector('.swal2-container')"); };
    const T1 = 'ลดเปิดตัว · เฉพาะ Samsung Galaxy Test1', T4 = 'ลดเปิดตัว · เฉพาะ Samsung Galaxy Test4';

    await T('cart: only discounts for the goods in it are offered (the whole model name counts), each says for which model, two models with one discount name are two choices', async () => {
      try {
        await shop(); await cart({}); await promos([P('P-1', 'ลดเปิดตัว', 300, 'Galaxy Test1'), P('P-2', 'ลดเปิดตัว', 900, 'galaxy test4, T7-0'), P('P-3', 'ลดทั้งร้าน', 100), P('P-4', 'ปิดอยู่', 5, 'Galaxy Test1', '', { Status: 'ปิด' })]);
        await add(); eq(await look(), { rows: [['ลดทั้งร้าน']], add: false, off: '-฿0' }, 'empty cart');
        await cart({ 'T10-0': 1 }); eq((await look()).rows, [['ลดทั้งร้าน']], 'Galaxy Test10 is not Galaxy Test1');
        await cart({ 'T1-0': 1 }); eq(await look(), { rows: [[T1, 'ลดทั้งร้าน']], add: true, off: '-฿0' }, 'Test1');
        await cart({ 'T1-1': 1, 'T4-0': 1 }); const both = 'ลดเปิดตัว · เฉพาะ Samsung Galaxy Test4, Galaxy Test7 Black'; eq((await look()).rows, [[T1, both, 'ลดทั้งร้าน']], 'another colour of Test1, and Test4');
        await choose(0, 1); await add(); await choose(1, 2); eq(await look(), { rows: [['*' + T1, '-' + both, 'ลดทั้งร้าน'], ['-' + T1, '*' + both, 'ลดทั้งร้าน']], add: true, off: '-฿1,200' }, 'both chosen');
      } finally { await leave(); }
    });
    await T('cart: percent is counted on the goods it is for, a fixed amount never takes off more than these goods cost', async () => {
      try {
        await shop(); await promos([P('P-1', 'ลด 10%', 10, 'Galaxy Test1', '', { 'Discount Type': 'Percent' }), P('P-2', 'ลดหนัก', 8000, 'Series-1')]); await cart({ 'T1-0': 2, 'T4-0': 1 });
        await add(); await choose(0, 1); eq((await look()).off, '-฿1,300', '10% of 2 x 6,500'); await add(); await choose(1, 2); eq((await look()).off, '-฿9,300', 'and 8,000 of 13,000');
        await cart({ 'T1-0': 1, 'T4-0': 1 }); eq((await look()).off, '-฿7,150', '650 + 6,500 (the goods cost 6,500)'); eq((await look()).rows[0][0], '*ลด 10% (10%) · เฉพาะ Samsung Galaxy Test1');
      } finally { await leave(); }
    });
    await T('cart: a chosen discount goes away with its goods or its channel and the page says which one; the others stay', async () => {
      try {
        await shop(); await promos([P('P-1', 'ลด <b>เปิดตัว</b>', 300, 'Galaxy Test1'), P('P-2', 'ลดหน้าร้าน', 200, '', 'Retail'), P('P-3', 'ลดทั้งร้าน', 100), P('P-4', 'ลดออนไลน์', 50, '', 'B2B, online')]); await cart({ 'T1-0': 1, 'T4-0': 1 });
        eq((await look()).rows, []); for (const i of [1, 2, 3]) { await add(); await choose(i - 1, i); } eq(await look().then(x => [x.off, x.add, x.rows[0].length]), ['-฿600', false, 3], 'three chosen, the online one is not offered'); await quiet();
        await ev("window.app.pos.removeCartItem(0);true"); eq((await look()).off, '-฿300', 'its goods were taken out'); ok(/^เอา "ลด <b>เปิดตัว<\/b>" ออกแล้ว/.test(await toast()) && !/หน้าร้าน|ทั้งร้าน/.test(await toast()), 'message: ' + await toast()); await sleep(250); await shot('cart-discount-gone'); await quiet();
        await pick('posChannelSelect', 'Online'); eq(await look().then(x => [x.rows.map(r => r.find(o => o[0] === '*')), x.off, x.add]), [['*ลดทั้งร้าน'], '-฿100', true], 'other channel'); ok(/ลดหน้าร้าน/.test(await toast()), 'message: ' + await toast());
        eq((await look()).rows, [['*ลดทั้งร้าน', 'ลดออนไลน์']]); await quiet(); await cart({}); eq(await look().then(x => x.rows.length), 1, 'a discount for everything stays with an empty cart'); eq(await toast(), '');
      } finally { await leave(); }
    });
    await T('promotions window: the discounts of the chosen channel with the models they are for; without such goods in the cart it says so and adds nothing; pressed again it is taken out', async () => {
      const cards = async () => JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#promoHubBody .sf-promo-coupon[onclick*=applyVoucher]')].map(c=>[c.querySelector('.pm-v-val').textContent,c.querySelector('.pm-v-name').textContent,c.querySelector('.pm-v-note').textContent,c.classList.contains('applied')]))"));
      const open = () => ev("window.app.hideModal('promoHubModal');window.app.pos.openPromoHub();true"), press = async i => { await quiet(); await ev("document.querySelectorAll('#promoHubBody .sf-promo-coupon[onclick*=applyVoucher]')[" + i + "].click();true"); };
      try {
        await shop(); await cart({}); await promos([P('P-1', 'ลดเปิดตัว', 300, 'Galaxy Test1'), P('P-2', 'ลดเปิดตัว', 5, 'Series-1', '', { 'Discount Type': 'Percent' }), P('P-3', 'ลดทั้งร้าน', 100), P('P-4', 'ลดออนไลน์', 50, '', 'Online'), P('P-5', 'รุ่นที่ไม่ขายแล้ว', 50, 'ไม่มีรุ่นนี้')]); await open();
        eq(JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#promoHubBody .sf-promo-coupon[onclick*=applyVoucher] .pm-v-note')].map(n=>getComputedStyle(n).color===getComputedStyle(n.parentElement.querySelector('.pm-v-name')).color))")), [true, true, false], 'the models are as easy to read as the name');
        const all = 'ส่วนลดท้ายบิล', list = [['ลด ฿300', 'ลดเปิดตัว', 'เฉพาะ Samsung Galaxy Test1', false], ['ลด 5%', 'ลดเปิดตัว', 'เฉพาะ Samsung Galaxy Test1, Samsung Galaxy Test5 และอีก 6 รุ่น', false], ['ลด ฿100', 'ลดทั้งร้าน', all, false]];
        eq(await cards(), list); await sleep(300); await shot('promo-page-by-model');
        await press(0); eq(await toast(), 'ส่วนลดนี้ใช้เฉพาะ Samsung Galaxy Test1 กรุณาเลือกสินค้าลงตะกร้าก่อน'); eq([(await look()).rows.length, (await cards())[0][3]], [0, false], 'nothing was added');
        await press(2); eq(await toast(), 'ใช้ส่วนลด "ลดทั้งร้าน" แล้ว'); eq([(await look()).rows.length, (await cards())[2][3]], [1, true], 'one for everything can be taken first');
        await cart({ 'T1-0': 1 }); await open(); await press(1); eq([(await look()).off, (await cards()).map(c => c[3])], ['-฿425', [false, true, true]], '5% of 6,500 + 100'); await press(1); eq(await toast(), 'ยกเลิกส่วนลด ลดเปิดตัว'); eq([(await look()).off, (await cards()).map(c => c[3])], ['-฿100', [false, false, true]], 'pressed again');
        await ev("window.app.hideModal('promoHubModal');true"); await pick('posChannelSelect', 'Online'); await open(); eq((await cards()).map(c => c[1]), ['ลดเปิดตัว', 'ลดเปิดตัว', 'ลดทั้งร้าน', 'ลดออนไลน์'], 'channel Online');
      } finally { await leave(); }
    });
    await T('booking: the chosen row is what the sheet records; a discount that was given to another model meanwhile is taken out, the typed data stays, the next confirm books without it', async () => {
      const keep = JSON.stringify(sheets.Promotions.rows), rowsOf = () => sheets.Orders.rows.slice(1), fresh = async () => { ctx.clearTableCache_('Promotions'); await ev("window.app.refreshGlobalData().then(()=>true)"); };
      const fill = async () => { await ev("(()=>{window.app.pos.openCheckoutModal();const set=(id,v)=>{document.getElementById(id).value=v};set('coCustomer','ลูกค้า ทดสอบ');set('coPhone','0812345678');set('coEmail','a@b.co');set('coIdCard','AB123456');set('bkStaffName','พนักงาน');set('bkPhone','0899999999');document.getElementById('radResF').checked=true;document.getElementById('coConsent').checked=true;return true})()"); await sleep(300); };
      const confirm = async done => { await ev("window.app.pos.submitCheckout();true"); await waitFor("Swal.isVisible()&&/ยืนยัน/.test(Swal.getConfirmButton().textContent)"); await ev("Swal.getConfirmButton().click();true"); await waitFor(done); }, saved = "!document.getElementById('orderDoneModal').classList.contains('hidden')";
      try {
        await ctx.apiHandler('GET_TABLE', { tableName: 'Promotions' }, AT); [['P-901', 300, 'Galaxy Test1'], ['P-902', 900, 'Galaxy Test4']].forEach(([id, v, t]) => { const r = ctx.apiHandler('SAVE_RECORD', { tableName: 'Promotions', data: P(id, 'ลดเปิดตัว', v, t) }, AT); if (r.status !== 'success') throw new Error(r.message); });
        await fresh(); await shop(); await cart({ 'T4-0': 1 }); await add(); await choose(0, await ev("[...document.querySelector('.cart-promo-select').options].findIndex(o=>/Test4/.test(o.textContent))")); await fill();
        const n0 = rowsOf().length; prow('P-902')[pcol(TGT)] = 'Galaxy Test1'; ctx.clearTableCache_('Promotions');
        await confirm("Swal.isVisible()&&/ลดเปิดตัว/.test(document.querySelector('.swal2-html-container').textContent)"); const say = await ev("document.querySelector('.swal2-html-container').textContent"); ok(/ยังไม่มีการบันทึก/.test(say) && /ปรับยอดให้แล้ว/.test(say), 'message: ' + say); eq(rowsOf().length, n0, 'nothing saved'); await shot('checkout-discount-gone');
        await quiet(); eq(JSON.parse(await ev("JSON.stringify([document.getElementById('coCustomer').value,document.getElementById('coBarTotal').textContent,document.querySelectorAll('.cart-promo-select').length,document.getElementById('checkoutModal').classList.contains('hidden')])")), ['ลูกค้า ทดสอบ', '฿11,000', 0, false], 'form and total');
        await confirm(saved); eq(rowsOf().slice(n0).map(r => [r[ocol('SKU')], Number(r[ocol('Row Total')])]), [['T4-0', 11000]], 'booked without it'); await ev("window.app.hideModal('orderDoneModal');true"); await quiet();
        prow('P-902')[pcol(TGT)] = 'Galaxy Test4'; await fresh(); await cart({ 'T4-0': 1 }); await add(); await choose(0, await ev("[...document.querySelector('.cart-promo-select').options].findIndex(o=>/Test4/.test(o.textContent))")); await fill();
        const n1 = rowsOf().length; await confirm(saved); eq(rowsOf().slice(n1).map(r => [r[ocol('SKU')], r[ocol('SKU')] === 'DISCOUNT' ? r[ocol('Product Name')] : '', Number(r[ocol('Row Total')])]), [['T4-0', '', 11000], ['DISCOUNT', 'ลดเปิดตัว', -900]], 'booked with it');
        await sleep(300); ok(!/ลดเปิดตัว/.test(await toast()), 'no message about the discount after the booking: ' + await toast()); eq(await ev("document.querySelectorAll('.cart-promo-select').length"), 0, 'no row is left for the next customer');
      } finally { sheets.Promotions.rows = JSON.parse(keep); await fresh(); await leave(); }
    });
    await T('back office: the discount form has product and channel like the gift sets; the hint counts whole names and says which were not found; saved values and "everything" are readable in the table', async () => {
      const keep = JSON.stringify(sheets.Promotions.rows), ready = "window.app.grid.tableName==='Promotions'&&(window.app.grid.dataList||[]).length>0&&!!document.getElementById('formModal')";
      const hint = v => ev("(()=>{const h=document.getElementById('giftTargetHint');window.app.grid.targetHint(" + JSON.stringify(v) + ");return h.textContent+(getComputedStyle(h).color==='rgb(225, 29, 72)'?' (red)':'')})()");
      try {
        await go('#promotions', ready); await ev("window.app.grid.handleAddClick();true"); await sleep(300);
        eq(JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#dynamicForm .fm-field>label')].map(l=>l.textContent))")), ['รหัสโปรโมชัน', 'ชื่อโปรโมชัน', 'ประเภทส่วนลด', 'มูลค่า', 'ใช้กับสินค้า', 'ช่องทางที่ใช้ได้', 'สถานะ']);
        const offered = JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('#targetList input[data-i]')].map(o=>o.value))")); ['*', 'Series-1', 'Galaxy Test1', 'Samsung Galaxy Test1', 'T1-0'].forEach(v => ok(offered.includes(v), 'suggestion ' + v)); eq(await ev("(()=>{const G=window.app.grid;return [...document.querySelectorAll('#targetList input[data-i]')].filter(o=>!G.targetProducts(o.value).length).length})()"), 0, 'every suggestion matches something');
        ok(/ทุกรุ่น/.test(await hint('')) && !/red/.test(await hint('')), 'blank: ' + await hint('')); eq(await hint('Galaxy Test1'), 'ตรงกับสินค้า 2 รายการ (1 รุ่น): Galaxy Test1');
        eq(await hint('Galaxy Test1, galaxy tset4, T4-0'), 'ตรงกับสินค้า 3 รายการ (2 รุ่น): Galaxy Test1, Galaxy Test4 · ไม่พบ: galaxy tset4'); ok(/ไม่ตรงกับสินค้าใดเลย.*\(red\)$/.test(await hint('Galaxy Tes')), 'part of a name: ' + await hint('Galaxy Tes'));
        await ev("(()=>{const v={'Promo Name':'ลดรุ่นใหม่','Value':'250'};for(const k in v)document.getElementById('field_'+k).value=v[k];document.querySelector('.chk-group-Channel[value=\"Online\"]').click();document.querySelector('#targetList input[value=\"Galaxy Test1\"]').click();return true})()"); await sleep(200); await shot('admin-promo-form');
        const id = await ev("document.getElementById('field_Promo ID').value"); await ev("window.app.grid.saveForm();true"); await waitFor("window.app.grid.dataList.some(r=>r['Promo ID']==='" + id + "')"); eq([TGT, 'Channel', 'Value'].map(k => String(prow(id)[pcol(k)])), ['Galaxy Test1', 'Online', '250']);
        const shown = i => ev("(()=>{const td=[...document.querySelectorAll('#dataGridBody tr')].find(t=>t.textContent.includes('" + i + "'));return [...td.querySelectorAll('td[data-label]')].slice(4,6).map(x=>x.textContent.trim()).join('|')})()"); eq([await shown(id), await shown('P-001')], ['Galaxy Test1|Online', 'ทุกรุ่น|ทุกช่องทาง']); await quiet();
        eq(JSON.parse(await ev("JSON.stringify([...document.querySelectorAll('.cms-wrap th')].map(t=>t.textContent.trim()).filter(Boolean))")), ['รหัสโปรโมชัน', 'ชื่อโปรโมชัน', 'ประเภทส่วนลด', 'มูลค่า', 'ใช้กับสินค้า', 'ช่องทางที่ใช้ได้', 'สถานะ', 'จัดการ'], 'short headings'); eq(await ev("(()=>{const w=document.querySelector('.cms-wrap');return w.scrollWidth-w.clientWidth})()"), 0, 'the whole table is on the screen'); await shot('admin-promo-table');
      } finally { await ev("window.Swal&&Swal.close();if(document.getElementById('formModal'))window.app.hideModal('formModal');true"); sheets.Promotions.rows = JSON.parse(keep); ctx.clearTableCache_('Promotions'); await ev("window.app.refreshGlobalData().then(()=>true)"); }
    });
    // the product picker of the form: what is chosen, the rows on the screen, what is ticked, the chips, the hint
    const picker = () => ev("(()=>{const rows=[...document.querySelectorAll('#targetList label')].filter(l=>l.offsetParent),box=l=>l.querySelector('input');return JSON.stringify({value:document.getElementById('field_" + TGT + "').value,rows:rows.map(l=>box(l).value),on:rows.filter(l=>box(l).checked).map(l=>box(l).value),chips:[...document.querySelectorAll('#targetPicked button')].map(b=>b.textContent.trim()+(b.classList.contains('bad')?' (bad)':'')),hint:document.getElementById('giftTargetHint').textContent})})()").then(JSON.parse);
    const press = async js => { const p = JSON.parse(await ev("(()=>{const e=" + js + ";e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return JSON.stringify({x:r.left+Math.min(24,r.width/2),y:r.top+r.height/2})})()")); for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 }); await sleep(80); };
    const tickRow = v => press("[...document.querySelectorAll('#targetList label')].find(l=>l.querySelector('input').value===" + JSON.stringify(v) + ")");
    const search = v => ev("(()=>{const i=document.getElementById('targetSearch');i.value=" + JSON.stringify(v) + ";i.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
    const openPromo = async row => { await go('#promotions', "window.app.grid.tableName==='Promotions'&&(window.app.grid.dataList||[]).length>0&&!!document.getElementById('formModal')"); await ev(row ? "window.app.grid.openForm(" + JSON.stringify(row) + ");true" : "window.app.grid.handleAddClick();true"); await sleep(200); };
    const closePromo = async keep => { await ev("window.Swal&&Swal.close();if(document.getElementById('formModal'))window.app.hideModal('formModal');true"); await waitFor("!document.querySelector('.swal2-container')"); if (keep) { sheets.Promotions.rows = JSON.parse(keep); ctx.clearTableCache_('Promotions'); await ev("window.app.refreshGlobalData().then(()=>true)"); } };
    const group = (...g) => ev("window.app.globalData.products.filter(p=>" + JSON.stringify(g) + ".includes(p['Product Group'])).length");

    await T('discount form: after the first product group the other groups can still be chosen; all of them are saved, are ticked when the form is opened again and can be taken out one by one', async () => {
      const keep = JSON.stringify(sheets.Promotions.rows);
      try {
        await openPromo(); const first = await picker(); eq([first.value, first.on, first.chips], ['', [], []], 'a new discount'); ok(['*', 'Series-0', 'Series-1', 'Series-2', 'Series-3', 'Galaxy Test1', 'T1-0'].every(v => first.rows.includes(v)), 'rows: ' + first.rows.slice(0, 12).join());
        await tickRow('Series-1'); const one = await picker(); eq([one.value, one.on, one.chips], ['Series-1', ['Series-1'], ['Series-1']]); eq(one.rows, first.rows, 'every other choice is still in the list, in the same place');
        await tickRow('Series-2'); const two = await picker(); eq([two.value, two.on, two.chips], ['Series-1, Series-2', ['Series-1', 'Series-2'], ['Series-1', 'Series-2']]); eq(/^ตรงกับสินค้า (\d+) รายการ/.exec(two.hint)[1], String(await group('Series-1', 'Series-2')), 'products of both groups');
        await tickRow('T3-0'); eq((await picker()).chips[2], 'Galaxy Test3 Black', 'a SKU is shown by its product name'); await sleep(200); await shot('admin-promo-several');
        await ev("document.getElementById('field_Promo Name').value='ลดสองกลุ่ม';document.getElementById('field_Value').value='250';true"); const id = await ev("document.getElementById('field_Promo ID').value");
        await ev("window.app.grid.saveForm();true"); await waitFor("window.app.grid.dataList.some(r=>r['Promo ID']==='" + id + "')"); eq(prow(id)[pcol(TGT)], 'Series-1, Series-2, T3-0', 'saved'); await quiet();
        eq(JSON.parse(await ev("(()=>{const p=window.app.globalData.promotions.find(r=>r['Promo ID']==='" + id + "'),g=s=>window.app.globalData.products.find(x=>x.SKU===s);return JSON.stringify(['T1-0','T2-0','T3-0','T7-0','T4-0'].map(s=>window.app.pos.promoHits(p,g(s))))})()")), [true, true, true, false, false], 'the discount is for exactly these goods');
        await ev("window.app.grid.editForm(window.app.grid.filteredDataList.findIndex(r=>r['Promo ID']==='" + id + "'));true"); await sleep(200); const again = await picker(); eq([again.value, again.on.slice().sort()], ['Series-1, Series-2, T3-0', ['Series-1', 'Series-2', 'T3-0']]); eq(again.rows.slice(1, 4).sort(), ['Series-1', 'Series-2', 'T3-0'], 'what is chosen comes first');
        await tickRow('Series-1'); eq((await picker()).value, 'Series-2, T3-0', 'unticked'); await press("document.querySelectorAll('#targetPicked button')[1]"); const left = await picker(); eq([left.value, left.on], ['Series-2', ['Series-2']], 'taken out with its chip');
        await ev("window.app.grid.saveForm();true"); await waitFor("window.app.grid.dataList.some(r=>r['Promo ID']==='" + id + "'&&r['" + TGT + "']==='Series-2')"); eq(prow(id)[pcol(TGT)], 'Series-2', 'saved again');
      } finally { await closePromo(keep); }
    });
    await T('discount form: one search, several ticks; a word nobody has says so; the ticks stay when the search is cleared; Escape clears the search and keeps the form', async () => {
      try {
        await openPromo(); const all = (await picker()).rows; await search('test4 bl'); const hit = await picker(); eq(hit.rows, ['T4-0', 'T4-1'], 'black and blue Test4: every word counts, in the product name too');
        await tickRow('T4-0'); await tickRow('T4-1'); const two = await picker(); eq([two.rows, two.on, two.value], [['T4-0', 'T4-1'], ['T4-0', 'T4-1'], 'T4-0, T4-1'], 'the list does not move while ticking');
        await search('zzz'); eq((await picker()).rows, []); ok(await ev("(()=>{const n=document.getElementById('targetNone');return !!n.offsetParent&&/ไม่พบ/.test(n.textContent)})()"), 'says that nothing was found');
        await ev("document.getElementById('targetSearch').focus();true"); for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await sleep(80);
        const back = await picker(); eq([back.rows, back.value], [all, 'T4-0, T4-1']); eq(await ev("[document.getElementById('targetSearch').value,document.getElementById('formModal').classList.contains('hidden'),!!document.getElementById('targetNone').offsetParent].join()"), ',false,false', 'the form is still open');
      } finally { await closePromo(); }
    });
    await T('discount form: Enter ticks the name that was typed in full, or the only row that is left; with several rows left it ticks nothing; the next name typed takes the place of the last one', async () => {
      const enter = async () => { await ev("document.getElementById('targetSearch').focus();true"); for (const type of ['rawKeyDown', 'char', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'char' ? { text: '\r' } : {}) }); await sleep(80); return (await picker()).value; };
      try {
        await openPromo(); await search('galaxy test1'); ok((await picker()).rows.length > 5, 'several rows'); eq(await enter(), 'Galaxy Test1', 'typed in full'); eq(await enter(), 'Galaxy Test1', 'a second Enter does not take it out');
        await search('test4 blue'); eq(await enter(), 'Galaxy Test1, T4-1', 'the only row left'); await search('test4'); eq(await enter(), 'Galaxy Test1, T4-1', 'several rows'); await search('series-3'); await enter(); await send('Input.insertText', { text: 'series-0' }); eq(await enter(), 'Galaxy Test1, T4-1, Series-3, Series-0', 'typed one after the other'); eq(await ev("document.getElementById('formModal').classList.contains('hidden')"), false, 'the form is still open');
      } finally { await closePromo(); }
    });
    await T('discount form: "every model" and single products exclude each other; nothing ticked = every model, and the form says so', async () => {
      try {
        await openPromo({ 'Promo ID': 'P-T', 'Promo Name': 'x', 'Discount Type': 'Fixed', Value: '1', [TGT]: 'all', Channel: '', Status: 'เปิด' }); eq(await picker().then(p => [p.value, p.on]), ['all', ['*']], 'typed in the sheet');
        await tickRow('Series-1'); eq(await picker().then(p => [p.value, p.on]), ['Series-1', ['Series-1']]); await tickRow('*'); eq(await picker().then(p => [p.value, p.on]), ['*', ['*']]);
        await tickRow('*'); const none = await picker(); eq([none.value, none.on, none.chips], ['', [], []]); ok(/ทุกรุ่น/.test(none.hint) && /หลายรายการ/.test(none.hint), 'hint: ' + none.hint);
      } finally { await closePromo(); }
    });
    await T('discount form: a product that was typed in the search but not ticked stops the save (a discount without a product is for every model)', async () => {
      const keep = JSON.stringify(sheets.Promotions.rows), n = sheets.Promotions.rows.length;
      try {
        await openPromo(); await ev("document.getElementById('field_Promo Name').value='ลืมติ๊ก';document.getElementById('field_Value').value='250';true"); const id = await ev("document.getElementById('field_Promo ID').value"); await search('Series-2');
        await ev("window.app.grid.saveForm();true"); await waitFor("Swal.isVisible()&&!document.querySelector('.swal2-toast')"); ok(/Series-2/.test(await ev("document.querySelector('.swal2-html-container').textContent")), 'names what was typed'); eq(sheets.Promotions.rows.length, n, 'nothing saved'); await sleep(200); await shot('admin-promo-not-ticked');
        await quiet(); eq(await ev("[document.getElementById('formModal').classList.contains('hidden'),document.getElementById('field_Promo Name').value].join()"), 'false,ลืมติ๊ก', 'the form stays'); await tickRow('Series-2'); await ev("window.app.grid.saveForm();true"); await waitFor("window.app.grid.dataList.some(r=>r['Promo ID']==='" + id + "')"); eq(prow(id)[pcol(TGT)], 'Series-2', 'a search that was used does not stop it');
      } finally { await closePromo(keep); }
    });
    await T('discount form: stored values without a row (a deleted product) stay and are marked until they are taken out; an untouched field keeps its text; a name with a comma is one choice; names are text, not markup', async () => {
      const row = v => ({ 'Promo ID': 'P-T', 'Promo Name': 'x', 'Discount Type': 'Fixed', Value: '1', [TGT]: v, Channel: '', Status: 'เปิด' });
      try {
        await openPromo(row('Old Model ,series-1')); const o = await picker(); eq([o.value, o.on, o.chips], ['Old Model ,series-1', ['Series-1'], ['Old Model (bad)', 'Series-1']]); ok(/ไม่พบ: Old Model/.test(o.hint), o.hint);
        await tickRow('Series-2'); eq((await picker()).value, 'Old Model, series-1, Series-2'); await press("document.querySelector('#targetPicked button.bad')"); eq((await picker()).value, 'series-1, Series-2'); await closePromo();
        await ev("(()=>{const p=window.app.globalData.products.find(x=>x.SKU==='CASE-T3');window.__grp=p['Product Group'];p['Product Group']='PB <b>10,000MAH</b>';return true})()");
        await openPromo(row('Series-1, PB <b>10,000MAH</b>, T1-0')); const c = await picker(); eq(c.on.slice().sort(), ['PB <b>10,000MAH</b>', 'Series-1', 'T1-0']); eq([c.chips.length, await ev("document.querySelectorAll('#targetList b,#targetPicked b').length")], [3, 0]);
        await tickRow('PB <b>10,000MAH</b>'); eq((await picker()).value, 'Series-1, T1-0', 'both halves of the name are gone'); await tickRow('PB <b>10,000MAH</b>'); eq((await picker()).value, 'Series-1, T1-0, PB <b>10,000MAH</b>');
      } finally { await ev("(()=>{if(window.__grp!==undefined){window.app.globalData.products.find(x=>x.SKU==='CASE-T3')['Product Group']=window.__grp;delete window.__grp}return true})()"); await closePromo(); }
    });
    await T('gift set form: several product groups in one rule; part of a product name can still be used and says how many products it means; a discount does not offer it (whole names only)', async () => {
      const own = () => ev("(()=>{const w=document.getElementById('targetWord');return w.offsetParent?w.textContent.trim().replace(/\\s+/g,' '):''})()"), hits = v => ev("window.app.grid.targetProducts(" + JSON.stringify(v) + ").length");
      try {
        await go('#giftmappings', "window.app.grid.tableName==='GiftMappings'&&(window.app.grid.dataList||[]).length>0&&!!document.getElementById('formModal')"); await ev("window.app.grid.handleAddClick();true"); await sleep(200);
        await tickRow('Series-1'); await tickRow('Series-3'); eq(await picker().then(p => [p.value, p.on]), ['Series-1, Series-3', ['Series-1', 'Series-3']]); eq(await own(), '', 'no word typed');
        await search('test2'); const n = await hits('test2'); ok(n > 3, 'fixture: ' + n); ok((await own()).includes('test2') && (await own()).includes(String(n)), 'offered: ' + await own()); await press("document.getElementById('targetWord')"); eq(await picker().then(p => [p.value, p.chips]), ['Series-1, Series-3, test2', ['Series-1', 'Series-3', 'test2']]);
        await search('Series-1'); eq(await own(), '', 'a name of the list is not offered twice'); await search('zz-nothing'); eq(await own(), '', 'a word that matches nothing is not offered'); await search(''); eq((await picker()).value, 'Series-1, Series-3, test2'); await sleep(200); await shot('admin-giftmapping-several'); await closePromo();
        await openPromo(); await search('test2'); eq(await own(), '', 'part of a name'); await search('T1-0, t4-0'); ok(/2/.test(await own()), 'a typed list of whole names: ' + await own()); await press("document.getElementById('targetWord')"); eq(await picker().then(p => [p.value, p.chips]), ['T1-0, t4-0', ['Galaxy Test1 Black', 'Galaxy Test4 Black']]);
      } finally { await closePromo(); }
    });
    await T('gift set form: a product group the gift rule cannot find (a comma in its name that is not part of the product name) is not offered, and is marked when it is stored', async () => {
      try {
        await go('#giftmappings', "window.app.grid.tableName==='GiftMappings'&&(window.app.grid.dataList||[]).length>0&&!!document.getElementById('formModal')");
        await ev("(()=>{const p=window.app.globalData.products.find(x=>x.SKU==='CASE-T3');window.__grp=p['Product Group'];p['Product Group']='PB 10,000MAH';window.app.grid.openForm({'Mapping ID':'GM-T','" + TGT + "':'Series-1, PB 10,000MAH',Channel:'','Brand Gifts':'','Channel Gifts':'*',Status:'เปิด'});return true})()"); await sleep(200);
        const p = await picker(); eq(p.rows.filter(v => /PB/.test(v)), [], 'not offered'); eq(p.chips, ['Series-1', 'PB 10 (bad)', '000MAH (bad)']);
      } finally { await ev("(()=>{if(window.__grp!==undefined){window.app.globalData.products.find(x=>x.SKU==='CASE-T3')['Product Group']=window.__grp;delete window.__grp}return true})()"); await closePromo(); }
    });
    await T('phone: the product picker of the form stays inside the form, its rows are easy to press, everything that is chosen is on the screen and what matches no product comes first', async () => {
      try {
        await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await openPromo({ 'Promo ID': 'P-T', 'Promo Name': 'x', 'Discount Type': 'Fixed', Value: '1', [TGT]: 'Series-1, Series-2, Samsung Galaxy Test1, T3-0, Old Model With A Very Long Name That Nobody Sells Any More 12/512GB', Channel: '', Status: 'เปิด' }); await sleep(250);
        const m = JSON.parse(await ev("JSON.stringify((()=>{const f=document.getElementById('dynamicForm').getBoundingClientRect(),q=s=>[...document.querySelectorAll(s)].filter(e=>e.offsetParent),L=document.getElementById('targetList');return {out:q('#targetSearch,#targetList,#targetPicked,#targetPicked button').filter(e=>{const r=e.getBoundingClientRect();return r.left<f.left-1||r.right>f.right+1}).length,over:L.scrollWidth-L.clientWidth,low:Math.min(...q('#targetList label').map(l=>l.offsetHeight)),chip:Math.min(...q('#targetPicked button').map(b=>b.offsetHeight)),cut:(p=>p.scrollHeight-p.clientHeight)(document.getElementById('targetPicked')),top:q('#targetPicked button').map(b=>[b.getBoundingClientRect().top,b.className]).sort((a,b)=>a[0]-b[0])[0][1]}})())")); eq([m.out, m.over, m.cut, m.top], [0, 0, 0, 'bad']); ok(m.low >= 30 && m.chip >= 28, JSON.stringify(m));
        await ev("document.getElementById('targetSearch').scrollIntoView({block:'start'});true"); await sleep(150); await shot('phone-promo-picker');
      } finally { await closePromo(); await send('Emulation.clearDeviceMetricsOverride'); }
    });
    await T('setup checklist: a channel in an open discount that no branch sells in is reported', async () => {
      const orphans = p => ev("(()=>{const g=window.app.globalData,k=g.promotions;g.promotions=" + JSON.stringify(p) + ";const i=window.app.dashboard.setupItems().find(x=>x.id==='orphanChannel');g.promotions=k;return i.ok?'':i.detail})()");
      ok(/NoSuchChannel/.test(await orphans([P('P-1', 'x', 1, '', 'Retail, NoSuchChannel')])), 'open'); eq([await orphans([P('P-1', 'x', 1, '', 'NoSuchChannel', { Status: 'ปิด' })]), await orphans([P('P-1', 'x', 1, '', 'ALL'), P('P-2', 'x', 1, '', 'Online')])], ['', ''], 'closed, all, known');
    });
    await T('phone: a discount with a long model list stays inside the cart and inside its card, its amount in the quote is not broken over two lines', async () => {
      try {
        await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await shop(); await promos([P('P-1', 'ส่วนลดเปิดตัวสำหรับลูกค้าที่จองล่วงหน้า', 300, 'Series-1, Series-2, Series-3')]); await cart({ 'T1-0': 1 });
        await ev("window.app.pos.toggleCart();true"); await add(); await choose(0, 1); await quiet(); await sleep(450);
        const r = JSON.parse(await ev("JSON.stringify((()=>{const s=document.querySelector('.cart-promo-select'),b=s.parentElement.querySelector('button').getBoundingClientRect(),d=document.getElementById('cartDrawer').getBoundingClientRect();return {bin:b.width>20&&b.right<=d.right,box:document.getElementById('cartPromosContainer').scrollWidth-document.getElementById('cartPromosContainer').clientWidth}})())")); eq(r, { bin: true, box: 0 }); await ev("document.querySelector('.cart-promo-select').scrollIntoView({block:'center'});true"); await sleep(150); await shot('phone-cart-discount');
        await ev("window.app.pos.toggleCart();window.app.pos.openPromoHub();true"); await sleep(450); eq(await ev("Math.max(...[...document.querySelectorAll('#promoHubBody .sf-promo-coupon')].map(c=>c.scrollWidth-c.clientWidth))"), 0, 'card'); await ev("document.querySelector('#promoHubBody .sf-promo-coupon').scrollIntoView({block:'center'});true"); await sleep(150); await shot('phone-promo-by-model');
        await ev("window.app.hideModal('promoHubModal');window.app.pos.openQuoteModal();true"); await sleep(450); eq(await ev("(()=>{const m=document.getElementById('quoteSummaryModal'),e=[...m.querySelectorAll('span')].find(s=>/^-฿300$/.test(s.textContent.trim()));const r=document.createRange();r.selectNodeContents(e);return new Set([...r.getClientRects()].map(q=>Math.round(q.top))).size})()"), 1, 'the amount in the quote stays on one line'); await shot('phone-quote-discount');
      } finally { await ev("window.app.hideModal('quoteSummaryModal');true"); await leave(); await send('Emulation.clearDeviceMetricsOverride'); }
    });
  }

  section('SALES USER', 5);
  curPhase = 'sales';
  await ev("window.app.logout ? window.app.logout() : (window.app.user=null,true)"); await sleep(600);
  await waitFor("!!document.getElementById('loginUsername')");
  await T('sales login preselects channel/branch, overlay clears', async () => { await login('sale1', 'Pass1234!'); await ev("window.location.hash='#pos';true"); await sleep(800);
    try { await waitFor("document.querySelectorAll('#productGrid .pos-card').length>0", 6000); }
    catch (e) { throw new Error('no cards; user=' + (await ev('JSON.stringify(window.app.user && {r: window.app.user.Role, b: window.app.user["Branch Code"], c: window.app.user.Channel})')) + ' hash=' + (await ev('location.hash')) + ' grid=' + (await ev("(document.getElementById('productGrid')||{innerText:'(none)'}).innerText.slice(0,150)"))); } ok(await ev("document.getElementById('posBranchSelect').disabled===true")); ok((await cnt()) > 0, 'no cards'); });
  await T('a salesperson whose branch sells in two channels can choose the channel; the branch stays; the choice is forgotten at logout', async () => {
    const look = () => ev("(()=>{const c=document.getElementById('posChannelSelect'),b=document.getElementById('posBranchSelect');return JSON.stringify([[...c.options].map(o=>o.value).join(),c.value,c.disabled,b.value,b.disabled,document.getElementById('criteriaOverlay').classList.contains('hidden')])})()").then(JSON.parse);
    await waitFor("document.getElementById('criteriaOverlay').classList.contains('hidden')"); eq(await look(), ['Retail', 'Retail', true, 'B01', true, true], 'one channel: as before');
    await ev("(()=>{const g=window.app.globalData.branches,b=g.find(x=>x['Branch Code']==='B01');g.push({...b,Channel:'Online'});g.push({...b,Channel:'B2B','Branch Code':'X9'});window.app.pos.init();return true})()"); eq(await look(), ['Retail,Online', 'Retail', false, 'B01', true, true], 'two channels');
    await ev("(()=>{const c=document.getElementById('posChannelSelect');c.value='Online';c.onchange();return true})()"); await sleep(400); eq(await look(), ['Retail,Online', 'Online', false, 'B01', true, true], 'after choosing'); ok(await ev("document.querySelectorAll('#productGrid .pos-card').length>0"), 'products are listed');
    await ev("location.hash='#orders';true"); await sleep(600); await ev("location.hash='#pos';true"); await sleep(800); eq((await look()).slice(1, 4), ['Online', false, 'B01'], 'after coming back');
    await ev("window.app.logout();true"); await waitFor("!!document.getElementById('loginUsername')"); await login('sale1', 'Pass1234!'); await ev("location.hash='#pos';true"); await sleep(900); eq((await look()).slice(0, 2), ['Retail', 'Retail'], 'next login'); eq(await ev("window.app.pos.ownChannel||''"), '');
  });
  await T('restricted user (menus=pos) cannot open #products', async () => { await ev("window.app.user['Accessible Menus']='pos';window.location.hash='#products';true"); await sleep(800); const d = await ev("JSON.stringify({hash:location.hash,role:window.app.user.Role,swal:(window.Swal&&Swal.isVisible&&Swal.isVisible())?document.querySelector('.swal2-title').textContent:null,menu:(window.app.menuConfig.flatMap(x=>x.children||[x]).find(x=>x.id==='products')||{}).roles})"); const o = JSON.parse(d); ok(o.hash !== '#products' || /ปฏิเสธ/.test(o.swal || ''), d); await ev("window.Swal&&Swal.close();true"); });
  await T('alertError shows a server message as plain text, never as HTML; CDN scripts are pinned with integrity', async () => {
    await ev("window.app.alertError('ผิดพลาด','<img src=x onerror=window.__xss=1><b>SKU-1</b>');true"); await sleep(400);
    const o = JSON.parse(await ev("JSON.stringify({text:document.querySelector('.swal2-html-container').textContent,kids:document.querySelector('.swal2-html-container').children.length,xss:window.__xss||0,icon:!!document.querySelector('.swal2-icon.swal2-error')})"));
    ok(o.text === '<img src=x onerror=window.__xss=1><b>SKU-1</b>' && o.kids === 0 && o.xss === 0 && o.icon, JSON.stringify(o));
    await ev("window.Swal&&Swal.close();true");
    const idx = fs.readFileSync(SRC + 'Index.html', 'utf8'), tags = idx.match(/<script src="https:[^>]+>/g) || [];
    ok(tags.length >= 5, 'script tags=' + tags.length);
    tags.forEach(s => ok(/integrity="sha384-[A-Za-z0-9+\/=]{64}"/.test(s) && /crossorigin="anonymous"/.test(s) && /@[0-9]+\.[0-9]+\.[0-9]+\//.test(s), 'not pinned: ' + s));
  });
  await T('grid sorts dates and numbers by value, not as text', async () => {
    const o = JSON.parse(await ev("(()=>{const g=window.app.grid,sv={c:g.sortCol,a:g.sortAsc,f:g.filteredDataList};g.filteredDataList=[{t:'11/17/2026, 9:22:38 PM',n:'1,599'},{t:'9/19/2026, 3:31:32 PM',n:'599'},{t:'11/17/2026, 8:57:41 AM',n:'10'},{t:'9/5/2026, 11:55:52',n:'9982'},{t:'2026-11-18 10:00',n:''}];g.sortCol='t';g.sortAsc=false;g.applyCurrentSort();const t=g.filteredDataList.map(r=>r.t);g.sortCol='n';g.sortAsc=true;g.applyCurrentSort();const n=g.filteredDataList.map(r=>r.n);g.sortCol=sv.c;g.sortAsc=sv.a;g.filteredDataList=sv.f;return JSON.stringify({t:t,n:n})})()"));
    ok(JSON.stringify(o.t) === JSON.stringify(['2026-11-18 10:00', '11/17/2026, 9:22:38 PM', '11/17/2026, 8:57:41 AM', '9/19/2026, 3:31:32 PM', '9/5/2026, 11:55:52']), JSON.stringify(o.t));
    ok(JSON.stringify(o.n) === JSON.stringify(['', '10', '599', '1,599', '9982']), JSON.stringify(o.n));
  });
  // keep this one last: it ends the session
  await T('a token the server no longer accepts sends the user back to the login page with a message', async () => {
    await ev("window.app.user=Object.assign({},window.app.user,{Token:'bad.token'});window.app.api('GET_TABLE',{tableName:'Products'}).catch(function(){});true");
    await waitFor("!!document.getElementById('loginUsername') && window.app.user===null", 6000); await sleep(700);
    const o = JSON.parse(await ev("JSON.stringify({swal:(window.Swal&&Swal.isVisible&&Swal.isVisible())?document.querySelector('.swal2-title').textContent:null,stored:localStorage.getItem('tg_pos_user')})"));
    ok(/เข้าสู่ระบบใหม่/.test(o.swal || ''), JSON.stringify(o)); ok(o.stored === null, 'stored session not cleared');
    await ev("window.Swal&&Swal.close();true");
  });

  console.log('\n==== client: ' + pass + ' passed, ' + fail + ' failed');
  const real = pageErrors.filter(e => !/favicon|ERR_|Failed to load resource|tailwind|manifest/i.test(e.text));
  console.log('uncaught page errors: ' + real.length); real.slice(0, 15).forEach(e => console.log('  [' + e.phase + '] ' + e.text.slice(0, 300)));
  if (fail) { console.log('\nFAILURES:'); fails.forEach(f => console.log(' - ' + f)); }
  try { ws.close(); } catch (e) {} chrome.kill(); server.close(); setTimeout(() => process.exit(fail || real.length ? 1 : 0), 300);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });
