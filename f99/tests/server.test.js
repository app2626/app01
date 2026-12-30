// Server-side tests: src/*.js against the in-memory GAS mock (gasmock.js). Run: npm run test:server
const fs = require('fs'), crypto = require('crypto');
const { ctx, sheets, cache, ss, SRC } = require('./gasmock.js');
// ---------- tiny test runner ----------
let pass = 0, fail = 0; const fails = [];
function t(name, fn) { try { const r = fn(); if (r === false) throw new Error('returned false'); pass++; console.log('  ok   ' + name); } catch (e) { fail++; fails.push(name + ' -> ' + e.message); console.log('  FAIL ' + name + ' -> ' + e.message); } }
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'neq') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); };
const ok = (c, m) => { if (!c) throw new Error(m || 'assert'); };
const throws = (fn, re) => { try { fn(); } catch (e) { if (re && !re.test(e.message)) throw new Error('wrong error: ' + e.message); return; } throw new Error('expected throw'); };
const api = (a, p, u) => ctx.apiHandler(a, p || {}, u);
const unwrap = r => (r && typeof r === 'object' && 'status' in r && r.status === 'error') ? (() => { throw new Error(r.message); })() : r;

console.log('== SETUP');
let admin, adminPw;
t('setupDatabase creates sheets + admin', () => { const r = ctx.setupDatabase(null, { demo: true }); eq(r.status, 'success'); adminPw = r.initialAdmin.password; ok(adminPw.length >= 8); ['Products', 'Members', 'Branches', 'GiftMappings', 'Orders', 'InventoryLog', 'AuditLog', 'Settings'].forEach(n => ok(sheets[n], 'core sheet ' + n)); ['Channels', 'OrderStatus', 'UI_Banners', 'Target', 'Invoices'].forEach(n => ok(!sheets[n], 'optional sheet not created at setup: ' + n)); });
t('setupDatabase: booking window starts today and runs 30 days (not a fixed past date)', () => { const kv = {}; sheets.Settings.rows.slice(1).forEach(r => { kv[r[0]] = String(r[1]); }); const today = ctx.Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd'); ok(kv.ReserveStart.indexOf(today) === 0, kv.ReserveStart); ok(kv.ReserveEnd.slice(0, 10) > today, kv.ReserveEnd); });
t('setupDatabase re-run requires admin token', () => throws(() => ctx.setupDatabase(null), /Unauthorized/));
t('Products header has Original Price + specs', () => ok(sheets.Products.rows[0].includes('Original Price') && sheets.Products.rows[0].includes('Warranty')));

console.log('== AUTH');
t('login wrong password rejected', () => { const r = api('LOGIN', { username: 'admin', password: 'nope' }); ok(r.status === 'error' || r.success === false || !r.Token, JSON.stringify(r)); });
t('login ok returns token', () => { const r = api('LOGIN', { username: 'admin', password: adminPw }); ok(r && (r.Token || (r.user && r.user.Token)), JSON.stringify(r).slice(0, 200)); admin = r.Token ? r : r.user; });
t('no token => Unauthorized', () => { const r = api('GET_ALL_DATA', {}, null); ok(r && r.status === 'error' && /Unauthorized/.test(r.message), JSON.stringify(r)); });
t('forged token rejected', () => { const r = api('GET_ALL_DATA', {}, { Token: admin.Token.slice(0, -3) + 'abc' }); ok(r.status === 'error', JSON.stringify(r)); });
t('verifyToken_(valid) username', () => eq(ctx.verifyToken_(admin.Token).Username, 'admin'));
t('login: system-wide limit pauses every login after 150 wrong tries spread over many usernames; Admin clear-cache lifts it', () => {
  cache.remove('LOGIN_FAIL_ALL');
  const users = [];
  try {
    for (let i = 0; i < 150; i++) { const u = 'spray' + i; users.push(u); const r = api('LOGIN', { username: u, password: '123' }); ok(/ไม่ถูกต้อง/.test(r.message), 'try ' + i + ': ' + JSON.stringify(r)); }
    ok(users.every(u => Number(cache.get('LOGIN_FAIL_' + u)) === 1), 'each username got only 1 try, so the per-user limit never fired');
    const blocked = api('LOGIN', { username: 'admin', password: adminPw });
    ok(blocked.status === 'error' && /พักการเข้าสู่ระบบ/.test(blocked.message), 'right password refused while paused: ' + JSON.stringify(blocked));
    ok(!blocked.user && !blocked.Token, 'no token while paused');
    eq(api('GET_ALL_DATA', {}, admin).status !== 'error', true, 'an existing session keeps working');
    eq(api('CLEAR_CACHE', {}, admin).status, 'success');
    eq(cache.get('LOGIN_FAIL_ALL'), null, 'clear-cache lifts the pause');
    const r = api('LOGIN', { username: 'admin', password: adminPw });
    ok(r.user && r.user.Token, 'login works again: ' + JSON.stringify(r).slice(0, 120));
  } finally { users.forEach(u => cache.remove('LOGIN_FAIL_' + u)); cache.remove('LOGIN_FAIL_ALL'); }
});
t('login: a right password does not raise the system-wide count, a wrong one does', () => {
  cache.remove('LOGIN_FAIL_ALL');
  api('LOGIN', { username: 'admin', password: adminPw });
  eq(cache.get('LOGIN_FAIL_ALL'), null, 'success leaves it alone');
  api('LOGIN', { username: 'nobody-x', password: 'x' });
  eq(String(cache.get('LOGIN_FAIL_ALL')), '1');
  cache.remove('LOGIN_FAIL_ALL'); cache.remove('LOGIN_FAIL_nobody-x');
});
t('login rate-limit after 5 fails', () => { for (let i = 0; i < 6; i++) api('LOGIN', { username: 'ghost', password: 'x' }); const r = api('LOGIN', { username: 'ghost', password: 'x' }); ok(/พยายาม|หลาย|ล็อก|lock|many/i.test(JSON.stringify(r)), JSON.stringify(r)); });

console.log('== OPTIONAL SHEETS (created on first use)');
t('optional sheets are created by the first save / first admin visit', () => {
  [['CH-01', 'Retail', 'หน้าร้าน'], ['CH-02', 'Online', 'ออนไลน์'], ['CH-03', 'B2B', 'องค์กร']].forEach(c => eq(api('SAVE_RECORD', { tableName: 'Channels', idField: 'Channel ID', data: { 'Channel ID': c[0], 'Channel Name': c[1], Description: c[2] } }, admin).status, 'success', 'channel ' + c[0]));
  eq(sheets.Channels.rows[0].join('|'), 'Channel ID|Channel Name|Description');
  eq(api('SAVE_RECORD', { tableName: 'Target', idField: 'Area', data: { Area: 'ALL BRANCHES', 'เป้า': 1000 } }, admin).status, 'success');
  ok(sheets.Target && sheets.Target.rows.length === 2, 'target');
  unwrap(api('GET_SETTINGS_LIST', {}, admin)); ok(sheets.UI_Banners && sheets.UI_Banners.rows[0].length === 10, 'banners sheet');
  eq(unwrap(api('GET_TABLE', { tableName: 'OrderStatus' }, admin)).data.length, 0, 'missing sheet reads as empty');
});
t('SAVE_RECORD Branches: channel, code and name required; a new channel name can be typed', () => {
  eq(api('SAVE_RECORD', { tableName: 'Branches', idField: 'Branch Code', data: { Channel: '', 'Branch Code': 'BX1', 'Branch Name': 'x' } }, admin).status, 'error');
  eq(api('SAVE_RECORD', { tableName: 'Branches', idField: 'Branch Code', data: { Channel: 'Retail', 'Branch Code': 'BX1', 'Branch Name': '' } }, admin).status, 'error');
});

t('AutoPromotions: a new sheet has no rules and an empty sheet gives no bundle discount (built-in 10% removed)', () => {
  ctx.initAutoPromotionsSheet_(ss); eq(sheets.AutoPromotions.rows.length, 1, 'header only');
  // ชุดกติกาเดิมสำหรับเทสต์ส่วนถัดไป (เดิมระบบใส่ให้เอง)
  [['AP-001', 'โมบาย', 'อุปกรณ์เสริม', 10, 'ลูกค้าซื้อมือถือแล้ว! รับส่วนลดอุปกรณ์เสริม 10% ทันที', 'ลูกค้าได้รับส่วนลดอุปกรณ์เสริม 10% เรียบร้อยแล้ว', 'เปิด', ''], ['AP-002', 'สมาร์ทวอทช์', 'อุปกรณ์เสริม', 5, 'รับส่วนลด 5%', 'ได้รับส่วนลด 5% เรียบร้อย', 'ปิด', '']].forEach(r => sheets.AutoPromotions.appendRow(r)); cache.remove('TABLE_AutoPromotions');
});

console.log('== READ');
let all;
t('GET_ALL_DATA', () => { all = unwrap(api('GET_ALL_DATA', {}, admin)); ok(all.products && all.products.length === 6, 'products=' + (all.products || []).length); });
['Products', 'Branches', 'Channels', 'Promotions', 'Interests', 'GiftMappings', 'Members', 'Orders', 'Settings', 'UI_Banners', 'Target', 'AuditLog', 'InventoryLog'].forEach(n =>
  t('GET_TABLE ' + n, () => { const r = api('GET_TABLE', { tableName: n }, admin); ok(Array.isArray(r) || (r && r.status !== 'error'), JSON.stringify(r).slice(0, 150)); }));
t('GET_ADVANCED_DASHBOARD', () => { const r = api('GET_ADVANCED_DASHBOARD', {}, admin); ok(r && r.status !== 'error', JSON.stringify(r).slice(0, 200)); });
t('dashboard cache: 2nd read served from cache (same builtAt); never contains Password', () => {
  const r1 = api('GET_ADVANCED_DASHBOARD', {}, admin); const r2 = api('GET_ADVANCED_DASHBOARD', {}, admin);
  ok(r1.data.builtAt && r1.data.builtAt === r2.data.builtAt, 'builtAt ' + r1.data.builtAt + ' vs ' + r2.data.builtAt);
  ok(ctx.dashCacheGet_() !== null, 'cache empty');
  ok(!JSON.stringify(ctx.dashCacheGet_()).includes('"Password"'), 'password leaked into cache');
  ok(r1.data.members.every(m => !('Password' in m)));
});
t('dashboard cache: refresh:true rebuilds; any write action invalidates it', () => {
  api('GET_ADVANCED_DASHBOARD', {}, admin); ok(ctx.dashCacheGet_() !== null);
  api('CLEAR_CACHE', {}, admin); eq(ctx.dashCacheGet_(), null);
  api('GET_ADVANCED_DASHBOARD', {}, admin); ok(ctx.dashCacheGet_() !== null);
  const r = api('GET_ADVANCED_DASHBOARD', { refresh: true }, admin); ok(r.status === 'success' && ctx.dashCacheGet_() !== null);
});
t('dashboard cache: large payload is chunked and round-trips intact', () => {
  const big = { orders: Array.from({ length: 400 }, (_, i) => ({ id: i, note: 'ทดสอบข้อความไทยยาว'.repeat(8) })), builtAt: 1 };
  ctx.dashCachePut_(JSON.stringify(big)); const back = ctx.dashCacheGet_(); eq(back.orders.length, 400); eq(back.orders[399].note, big.orders[399].note);
  ctx.invalidateDashboardCache_(); eq(ctx.dashCacheGet_(), null);
});
t('GET_SETTINGS_LIST', () => { const r = api('GET_SETTINGS_LIST', {}, admin); ok(r && r.status !== 'error', JSON.stringify(r).slice(0, 200)); });
t('getPublicConfig', () => { const r = ctx.getPublicConfig(); ok('loginBg' in r && 'logoUrl' in r); });
t('doGet renders Index', () => { const o = ctx.doGet({}); ok(o.html.includes('tmpl-pos')); });
t('doGet passes a safe ?track= value to the template', () => { ctx.doGet({ parameter: { track: 'ORD-20261104-001' } }); eq(ctx.__lastTemplate.trackParam, 'ORD-20261104-001'); ctx.doGet({ parameter: { orderId: 'ORD-9' } }); eq(ctx.__lastTemplate.trackParam, 'ORD-9'); });
t('doGet drops an unsafe ?track= value (script injection)', () => { ctx.doGet({ parameter: { track: '</script><script>alert(1)</script>' } }); eq(ctx.__lastTemplate.trackParam, ''); ctx.doGet({ parameter: { track: 'x'.repeat(65) } }); eq(ctx.__lastTemplate.trackParam, ''); ctx.doGet({}); eq(ctx.__lastTemplate.trackParam, ''); });
t('doGet passes ?p= model to template, stripping script-breaking characters', () => { ctx.doGet({ parameter: { p: 'SAMSUNG GALAXY S26</script><script>alert(1)</script>' } }); const v = ctx.__lastTemplate.deepModel; ok(v && !/[<>&]/.test(v), String(v)); ctx.doGet({ parameter: { p: 'SAMSUNG GALAXY Z FOLD 8 ULTRA 12/256GB' } }); eq(ctx.__lastTemplate.deepModel, 'SAMSUNG GALAXY Z FOLD 8 ULTRA 12/256GB'); });
t('doGet ignores an over-long ?p= value', () => { ctx.doGet({ parameter: { p: 'x'.repeat(500) } }); eq(ctx.__lastTemplate.deepModel, ''); });
t('include()', () => ok(ctx.include('CSS').includes('<style')));

const tbl = (n, u) => { const r = api('GET_TABLE', { tableName: n }, u || admin); if (r.status !== 'success') throw new Error(JSON.stringify(r)); return r.data; };
// open the booking window so checkout rules (not the date gate) are what we test
t('Settings: reservation window covers today', () => { const st = sheets.Settings; for (let i = 2; i <= st.getLastRow(); i++) { if (st._get(i, 1) === 'ReserveStart') st._set(i, 2, '2020-01-01T00:00:00'); if (st._get(i, 1) === 'ReserveEnd') st._set(i, 2, '2099-01-01T00:00:00'); } cache.remove('TABLE_Settings'); });
console.log('== CRUD / security');
t('SAVE_RECORD new Branch', () => { const r = api('SAVE_RECORD', { tableName: 'Branches', idField: 'Branch Code', data: { Channel: 'Retail', 'Branch Code': 'B99', 'Branch Name': 'ทดสอบ', Area: 'x', Mall: 'm', Region: 'r', Province: 'p', 'Type Name': 't' } }, admin); eq(r.status, 'success', JSON.stringify(r)); });
t('SAVE_RECORD duplicate ID rejected', () => eq(api('SAVE_RECORD', { tableName: 'Branches', idField: 'Branch Code', data: { Channel: 'Retail', 'Branch Code': 'B99', 'Branch Name': 'dup' } }, admin).status, 'error'));
t('SAVE_RECORD edit via _rowIndex', () => { const row = tbl('Branches').find(x => x['Branch Code'] === 'B99'); const r = api('SAVE_RECORD', { tableName: 'Branches', idField: 'Branch Code', data: Object.assign({}, row, { 'Branch Name': 'แก้ไขแล้ว' }) }, admin); eq(r.status, 'success', JSON.stringify(r)); eq(tbl('Branches').find(x => x['Branch Code'] === 'B99')['Branch Name'], 'แก้ไขแล้ว'); });
t('formula injection sanitized (SAVE_RECORD)', () => { api('SAVE_RECORD', { tableName: 'Interests', idField: 'Interest Name', data: { 'Interest Name': '=HYPERLINK("x")', Status: 'เปิด' } }, admin); const row = tbl('Interests').find(x => /HYPERLINK/.test(x['Interest Name'])); ok(row && row['Interest Name'].startsWith("'"), JSON.stringify(row)); });
t('DELETE_RECORD', () => { eq(api('DELETE_RECORD', { tableName: 'Branches', idField: 'Branch Code', idValue: 'B99' }, admin).status, 'success'); ok(!tbl('Branches').some(x => x['Branch Code'] === 'B99')); });
console.log('== USERS / ROLES');
let sales;
t('create Sales member', () => eq(api('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: { Username: 'sale1', Password: 'Pass1234!', Role: 'Sales', Name: 'พนักงาน', 'Branch Code': 'B01', 'Accessible Menus': '*' } }, admin).status, 'success'));
t('Sales login', () => { const r = api('LOGIN', { username: 'sale1', password: 'Pass1234!' }); sales = r.Token ? r : r.user; ok(sales && sales.Token, JSON.stringify(r).slice(0, 200)); });
t('Members password stored hashed, not plaintext', () => { const row = sheets.Members.rows.find(r => r[0] === 'sale1'); ok(ctx.PW_V2_RE_.test(row[1]), 'stored=' + row[1]); });
t('GET_TABLE Members hides Password', () => ok(tbl('Members').every(m => !('Password' in m))));
t('Sales cannot read Members/Settings/AuditLog', () => ['Members', 'Settings', 'AuditLog'].forEach(n => eq(api('GET_TABLE', { tableName: n }, sales).status, 'error', n)));
t('Sales cannot read Target', () => eq(api('GET_TABLE', { tableName: 'Target' }, sales).status, 'error'));
t('dashboard cache: the stock in it is the one in the sheet, also when a salesperson built it (an Admin is served the same copy)', () => {
  const P = sheets.Products.rows, si = P[0].indexOf('Stock'), sku = P[0].indexOf('SKU'), row = P[1], keep = row[si], stock = who => api('GET_ADVANCED_DASHBOARD', {}, who).data.products.find(p => p.SKU === String(row[sku])).Stock;
  try {
    api('GET_ALL_DATA', {}, sales); row[si] = 777; // typed into the sheet by hand: that clears no cache
    ctx.invalidateDashboardCache_(); eq([stock(sales), stock(admin)].map(String), ['777', '777']);
  } finally { row[si] = keep; ctx.clearTableCache_('Products'); ctx.invalidateDashboardCache_(); }
});
t('dashboard cache: Sales gets only own-branch orders even when the shared cache was built by Admin', () => {
  const a = api('GET_ADVANCED_DASHBOARD', {}, admin); ok(ctx.dashCacheGet_() !== null, 'admin did not warm cache');
  const r = api('GET_ADVANCED_DASHBOARD', {}, sales); ok(r.status === 'success', JSON.stringify(r).slice(0, 150));
  ok(r.data.orders.every(o => o['Branch Code'] === sales['Branch Code']), 'foreign branch rows leaked');
  ok(r.data.orders.length <= a.data.orders.length);
  ok(!JSON.stringify(r).includes('"Password"'));
});
t('Sales cannot SAVE_RECORD Members', () => eq(api('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: { Username: 'evil', Password: 'x', Role: 'Admin' } }, sales).status, 'error'));
t('Sales cannot DELETE_RECORD', () => eq(api('DELETE_RECORD', { tableName: 'Products', idField: 'SKU', idValue: 'SKU-S24U' }, sales).status, 'error'));
t('Sales cannot BULK_UPDATE/CLEAR_CACHE/SAVE_PRODUCT_GROUP', () => { eq(api('BULK_UPDATE_PRODUCTS', { updates: [] }, sales).status, 'error'); eq(api('CLEAR_CACHE', {}, sales).status, 'error'); eq(api('SAVE_PRODUCT_GROUP', { shared: { Model: 'X' }, variants: [{ sku: 'X1', stock: 1 }] }, sales).status, 'error'); });
t('role claim in client token object ignored', () => eq(api('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: { Username: 'evil2', Password: 'x' } }, Object.assign({}, sales, { Role: 'Admin' })).status, 'error'));
t('CHANGE_PASSWORD + relogin', () => { const oldTok = sales; eq(api('CHANGE_PASSWORD', { oldPassword: 'Pass1234!', newPassword: 'short7!' }, sales).status, 'error', 'under 8 chars'); const r = api('CHANGE_PASSWORD', { oldPassword: 'Pass1234!', newPassword: 'NewPass5678!' }, sales); ok(r.status !== 'error', JSON.stringify(r)); ok(/Invalid or Expired Token/.test(api('GET_ALL_DATA', {}, oldTok).message), 'old token must stop working'); ok(unwrap(api('GET_ALL_DATA', {}, { Token: r.token })).products, 'token returned by CHANGE_PASSWORD works'); eq(api('LOGIN', { username: 'sale1', password: 'Pass1234!' }).status, 'error', 'old password'); const l = api('LOGIN', { username: 'sale1', password: 'NewPass5678!' }); ok(l.Token || l.user, JSON.stringify(l).slice(0, 120)); sales = l.Token ? l : l.user; });
t('CHANGE_PASSWORD wrong old pw rejected', () => eq(api('CHANGE_PASSWORD', { oldPassword: 'bad', newPassword: 'Another1234!' }, sales).status, 'error'));
console.log('== PRODUCTS');
const flipShared = { Model: 'Galaxy Z Flip8', 'Marketing Model': 'Samsung Galaxy Z Flip8', 'Product Group': 'Z-Series', Capacity: '256GB', Price: 35900, 'Original Price': 39900, Category: 'โมบาย', Status: 'เปิด', Channel: 'ALL', Unit: 'เครื่อง', 'Image URL': '' };
t('SAVE_PRODUCT_GROUP new model w/ 2 colors', () => { const r = api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, flipShared), variants: [{ sku: 'ZF8-BLK', color: 'Black', stock: 10 }, { sku: 'ZF8-BLU', color: 'Blue', stock: 0 }] }, admin); eq(r.status, 'success', JSON.stringify(r)); eq(r.skuCount, 2); });
t('derived Product Name contains model+color', () => { const p = tbl('Products').filter(x => x.Model === 'Galaxy Z Flip8'); eq(p.length, 2); ok(/Flip8/.test(p[0]['Product Name']) && /Black/.test(p[0]['Product Name']), p[0]['Product Name']); });
// owner 2026-11-15: SKU is always written as a text cell (all-digit SKUs must keep leading zeros / never become numbers)
const skuCell_ = (sh, sku) => { const h = sh.rows[0], c = h.indexOf('SKU') + 1; const i = sh.rows.findIndex((r, k) => k > 0 && String(r[c - 1]) === String(sku)); return i < 0 ? null : { v: sh.rows[i][c - 1], f: sh.getRange(i + 1, c).getNumberFormat() }; };
t('SKU written as text: new product group (numeric SKU sent as a number)', () => { const r = api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, flipShared, { Model: 'Num SKU Phone' }), variants: [{ sku: 880012345, color: 'Black', stock: 1 }, { sku: '007700', color: 'Blue', stock: 1 }] }, admin); eq(r.status, 'success', JSON.stringify(r)); const a = skuCell_(sheets.Products, '880012345'), b = skuCell_(sheets.Products, '007700'); eq([typeof a.v, a.f, b.v, b.f], ['string', '@', '007700', '@']); });
t('SKU written as text: setupDatabase formats the whole SKU column of new sheets', () => ['Products', 'Orders', 'InventoryLog'].forEach(n => { const c = sheets[n].rows[0].indexOf('SKU') + 1; eq(sheets[n].getRange(500, c).getNumberFormat(), '@', n); }));
t('SAVE_PRODUCT_GROUP duplicate SKU rejected', () => eq(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, flipShared, { Model: 'Other' }), variants: [{ sku: 'ZF8-BLK', color: 'X', stock: 1 }] }, admin).status, 'error'));
t('SAVE_PRODUCT_GROUP appends to existing model (no dup)', () => { const r = api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, flipShared), variants: [{ sku: 'ZF8-RED', color: 'Red', stock: 3 }] }, admin); eq(r.appended, true, JSON.stringify(r)); eq(tbl('Products').filter(x => x.Model === 'Galaxy Z Flip8').length, 3); });
t('SAVE_PRODUCT_GROUP negative price/stock rejected', () => { eq(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, flipShared, { Model: 'N1', Price: -1 }), variants: [{ sku: 'N1A', color: 'c', stock: 1 }] }, admin).status, 'error'); eq(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, flipShared, { Model: 'N2' }), variants: [{ sku: 'N2A', color: 'c', stock: -5 }] }, admin).status, 'error'); });
t('product-name formula injection sanitized', () => { api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, flipShared, { Model: '=EVIL()', 'Marketing Model': '=EVIL()' }), variants: [{ sku: 'EV1', color: 'c', stock: 1 }] }, admin); const p = tbl('Products').find(x => x.SKU === 'EV1'); ok(p && p.Model.startsWith("'"), JSON.stringify(p && p.Model)); });
t('UPDATE_PRODUCT_GROUP edits price, keeps model', () => { const r = api('UPDATE_PRODUCT_GROUP', { originalModel: 'Galaxy Z Flip8', shared: Object.assign({}, flipShared, { Price: 34900 }), variants: [{ sku: 'ZF8-BLK', color: 'Black', stock: 8 }, { sku: 'ZF8-BLU', color: 'Blue', stock: 2 }] }, admin); eq(r.status, 'success', JSON.stringify(r)); const p = tbl('Products').filter(x => x.Model === 'Galaxy Z Flip8'); eq(p.length, 2); eq(Number(p[0].Price), 34900); });
t('UPDATE_PRODUCT_GROUP rename Model rejected', () => eq(api('UPDATE_PRODUCT_GROUP', { originalModel: 'Galaxy Z Flip8', shared: Object.assign({}, flipShared, { Model: 'Renamed' }), variants: [{ sku: 'ZF8-BLK', color: 'Black', stock: 8 }] }, admin).status, 'error'));
t('UPDATE_PRODUCT_GROUP with a blank Category is rejected and the stored category is kept', () => { const r = api('UPDATE_PRODUCT_GROUP', { originalModel: 'Galaxy Z Flip8', shared: Object.assign({}, flipShared, { Price: 34900, Category: '' }), variants: [{ sku: 'ZF8-BLK', color: 'Black', stock: 8 }, { sku: 'ZF8-BLU', color: 'Blue', stock: 2 }] }, admin); eq(r.status, 'error', JSON.stringify(r)); ok(tbl('Products').filter(x => x.Model === 'Galaxy Z Flip8').every(x => x.Category === 'โมบาย')); });
t('SAVE_PRODUCT_GROUP new model needs a Category; a tablet category is stored as-is', () => { const base = { Model: 'Tab Reg1', 'Marketing Model': 'Brand Tab Reg1', 'Product Group': 'Tab', Capacity: '128GB', Price: 9900, Status: 'เปิด', Channel: 'ALL', Unit: 'เครื่อง', 'Image URL': '' }; eq(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, base, { Category: '' }), variants: [{ sku: 'TABR-1', color: 'Gray', stock: 3 }] }, admin).status, 'error'); eq(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, base, { Category: 'แท็บเล็ต' }), variants: [{ sku: 'TABR-1', color: 'Gray', stock: 3 }] }, admin).status, 'success'); eq(tbl('Products').find(x => x.SKU === 'TABR-1').Category, 'แท็บเล็ต'); eq(api('DELETE_RECORD', { tableName: 'Products', idField: 'SKU', idValue: 'TABR-1' }, admin).status, 'success'); });
t('Launch Date is gone: new sheets have no such column, and a sheet that still has it keeps working', () => {
  ok(!sheets.Products.rows[0].includes('Launch Date'));
  const keep = JSON.stringify(sheets.Products.rows);
  try {
    sheets.Products.rows.forEach((r, i) => r.push(i ? '10/11/2026' : 'Launch Date')); cache.remove('TABLE_Products');
    eq(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, flipShared, { Model: 'OLDCOL' }), variants: [{ sku: 'OLDCOL-1', color: 'A', stock: 1 }] }, admin).status, 'success');
    ok(unwrap(api('GET_ALL_DATA', {}, sales)).products.some(p => p.SKU === 'OLDCOL-1'));
  } finally { sheets.Products.rows = JSON.parse(keep); cache.remove('TABLE_Products'); }
});
console.log('== CHECKOUT');
const FSTAT = 'จอง F (สวมสิทธิ์การจอง)', TSTAT = 'จอง T (มีการจอง)';
const cartFor = (qty, sku) => [{ SKU: sku || 'SKU-S24U', 'Product Name': 'Samsung Galaxy S24 Ultra', qty, Price: 46900, brandGifts: [], channelGifts: [] }];
const co = (over) => Object.assign({ cart: cartFor(1), branch: 'B01', channel: 'Retail', customerName: 'ลูกค้าทดสอบ', contactPhone: '0812345678', email: 'a@b.c', idCard: '1234567890121', resStatus: FSTAT, clientRequestId: 'REQ-' + Math.random(), discount: 0 }, over || {});
const stockOf = sku => Number(tbl('Products').find(x => x.SKU === sku).Stock);
t('CHECKOUT happy path decrements stock', () => { const b = stockOf('SKU-S24U'); const r = api('CHECKOUT', co(), sales); eq(r.status, 'success', JSON.stringify(r)); eq(stockOf('SKU-S24U'), b - 1); });
t('CHECKOUT stamps Campaign from Settings.CampaignName onto Orders rows', () => {
  unwrap(api('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings: { CampaignName: 'S27 Series' } }, admin));
  const r = unwrap(api('CHECKOUT', co(), sales));
  const ordRows = sheets.Orders.rows;
  const campIdx = ordRows[0].indexOf('Campaign');
  ok(campIdx > -1, 'Orders has Campaign column');
  const saved = ordRows.filter(row => row[0] === r.orderId);
  ok(saved.length > 0 && saved.every(row => row[campIdx] === 'S27 Series'), 'Campaign stamped on order rows');
  unwrap(api('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings: { CampaignName: '' } }, admin));
});
t('CHECKOUT rows have exact header width', () => { const rows = sheets.Orders.rows; ok(rows.length >= 2); rows.slice(1).forEach((r, i) => eq(r.length, ctx.ORDERS_HEADERS_.length, 'row ' + (i + 2))); });
t('CHECKOUT writes InventoryLog SALE row', () => ok(sheets.InventoryLog.rows.some(r => r[3] === 'SALE' && r[2] === 'SKU-S24U')));
t('CHECKOUT idempotent (same clientRequestId)', () => { const p = co({ clientRequestId: 'SAME-1' }); api('CHECKOUT', p, sales); const n = sheets.Orders.rows.length, s = stockOf('SKU-S24U'); api('CHECKOUT', p, sales); eq(sheets.Orders.rows.length, n, 'dup rows'); eq(stockOf('SKU-S24U'), s, 'double stock deduction'); });
t('CHECKOUT idCard: valid Thai ID (checksum) / numeric & alnum passport accepted', () => { ['1234567890121', '1-2345-67890-12-1', '123456789', 'ab123456', 'AB1234567'].forEach(id => eq(api('CHECKOUT', co({ idCard: id, clientRequestId: 'ID-' + id + Math.random() }), sales).status, 'success', 'id=' + id)); });
t('CHECKOUT Booking Phone: cell is text format (leading 0 kept)', () => { const r = api('CHECKOUT', co({ bkPhone: '0811111111', clientRequestId: 'BKP-' + Math.random() }), sales); ok(r && r.status !== 'error', JSON.stringify(r).slice(0, 200)); const col = ctx.ORDERS_HEADERS_.indexOf('Booking Phone'); const row = sheets.Orders.rows.findIndex(x => x[col] === '0811111111') + 1; ok(row > 1, 'booking phone row not found'); eq(sheets.Orders.fmt[row + ':' + (col + 1)], '@'); });
t('UPDATE_FULL_ORDER Booking Phone: cell is text format', () => { const col = ctx.ORDERS_HEADERS_.indexOf('Booking Phone'); const row = sheets.Orders.rows.findIndex(x => x[col] === '0811111111') + 1; ok(row > 1, 'booking phone row not found'); delete sheets.Orders.fmt[row + ':' + (col + 1)]; const r = api('UPDATE_FULL_ORDER', { data: { _rowIndex: row, 'Booking Phone': '0822222222' } }, admin); ok(r && r.status !== 'error', JSON.stringify(r).slice(0, 200)); eq(sheets.Orders.fmt[row + ':' + (col + 1)], '@'); });
t('CHECKOUT idCard: stored normalized (digits only / uppercase passport)', () => { api('CHECKOUT', co({ idCard: '1-2345-67890-12-1', clientRequestId: 'ID-N1' + Math.random() }), sales); api('CHECKOUT', co({ idCard: 'ab123456', clientRequestId: 'ID-N2' + Math.random() }), sales); const col = ctx.ORDERS_HEADERS_.indexOf('ID Card_Passport'); const vals = sheets.Orders.rows.map(r => String(r[col])); ok(vals.includes('1234567890121') && vals.includes('AB123456'), vals.slice(-6).join('|')); });
t('CHECKOUT idCard: bad checksum / 0000 / 10-12 digits / empty / junk rejected, stock untouched', () => { const s0 = stockOf('SKU-S24U'); ['1234567890123', '0000', '12345678901', '', 'AB1', 'AB-1234567890', '12 34 5'].forEach(id => eq(api('CHECKOUT', co({ idCard: id, clientRequestId: 'IDX-' + Math.random() }), sales).status, 'error', 'id=' + id)); eq(stockOf('SKU-S24U'), s0); });
t('CHECKOUT empty cart rejected', () => eq(api('CHECKOUT', co({ cart: [] }), sales).status, 'error'));
t('CHECKOUT qty > stock rejected, stock unchanged', () => { const s = stockOf('SKU-S24U'); eq(api('CHECKOUT', co({ cart: cartFor(9999) }), sales).status, 'error'); eq(stockOf('SKU-S24U'), s); });
t('CHECKOUT qty 0 / negative / fractional rejected', () => { [0, -3, 'abc'].forEach(q => eq(api('CHECKOUT', co({ cart: cartFor(q) }), sales).status, 'error', 'qty=' + q)); });
t('CHECKOUT fractional qty 1.5 rejected', () => eq(api('CHECKOUT', co({ cart: cartFor(1.5) }), sales).status, 'error'));
t('CHECKOUT non-numeric qty rejected', () => eq(api('CHECKOUT', co({ cart: cartFor('abc') }), sales).status, 'error'));
t('CHECKOUT zero qty rejected', () => eq(api('CHECKOUT', co({ cart: cartFor(0) }), sales).status, 'error'));
t('CHECKOUT unknown SKU rejected', () => eq(api('CHECKOUT', co({ cart: [{ SKU: 'NOPE', qty: 1 }] }), sales).status, 'error'));
t('CHECKOUT invalid resStatus rejected', () => eq(api('CHECKOUT', co({ resStatus: 'hack' }), sales).status, 'error'));
t('CHECKOUT จอง T needs receipt + deposit', () => { eq(api('CHECKOUT', co({ resStatus: TSTAT }), sales).status, 'error'); eq(api('CHECKOUT', co({ resStatus: TSTAT, receiptNo: 'R1', depositAmount: 0 }), sales).status, 'error'); eq(api('CHECKOUT', co({ resStatus: TSTAT, receiptNo: 'R1', depositAmount: 500 }), sales).status, 'success'); });
t('CHECKOUT with brand gift + discount line', () => { const g = stockOf('GF-SAM-ADPT'); const r = api('CHECKOUT', co({ cart: [{ SKU: 'SKU-S24U', qty: 1, brandGifts: [{ name: 'Samsung Adapter 25W (Black)', qty: 1 }], channelGifts: [] }], discounts: [{ name: 'ส่วนลดลูกค้าเก่า 500 บาท', value: 500 }] }), sales); eq(r.status, 'success', JSON.stringify(r)); eq(stockOf('GF-SAM-ADPT'), g - 1, 'gift stock'); });
t('CHECKOUT channel gifts: only one of the three sets per item; brandGifts cannot carry a channel gift', () => {
  const gm = sheets.GiftMappings, h = gm.rows[0], c2 = h.indexOf('Channel Gifts 2'); ok(c2 > -1, 'Channel Gifts 2 column missing');
  const row = gm.rows.find(r => r[0] === 'GM-001'), old = row[c2]; row[c2] = 'powerbank'; cache.remove('TABLE_GiftMappings');
  const BAG = { name: 'Premium Bag (Canvas)', qty: 1 }, PB = { name: 'Powerbank 10000mAh', qty: 1 };
  const run = (b, c) => api('CHECKOUT', co({ cart: [{ SKU: 'SKU-S24U', qty: 1, brandGifts: b, channelGifts: c }] }), sales);
  try {
    const both = run([], [BAG, PB]); eq(both.status, 'error', 'two sets must be rejected'); ok(/ชุดเดียว/.test(both.message || ''), 'message=' + both.message);
    eq(run([], [BAG]).status, 'success', 'set 1 alone'); eq(run([], [PB]).status, 'success', 'set 2 alone');
    eq(run([PB], [BAG]).status, 'error', 'channel gift smuggled through brandGifts');
  } finally { row[c2] = old; cache.remove('TABLE_GiftMappings'); }
});
t('CHECKOUT gift lists can name a gift Product Group (exact, case-insensitive), not only part of the name', () => {
  const gm = sheets.GiftMappings, h = gm.rows[0], bi = h.indexOf('Brand Gifts'), row = gm.rows.find(r => r[0] === 'GM-001'), oldB = row[bi];
  const ph = sheets.Products.rows[0], gi = ph.indexOf('Product Group'), prow = sheets.Products.rows.find(r => r[0] === 'GF-SAM-CASE'), oldG = prow[gi];
  const run = () => api('CHECKOUT', co({ cart: [{ SKU: 'SKU-S24U', qty: 1, brandGifts: [{ name: 'Samsung Clear Case S24U', qty: 1 }], channelGifts: [] }] }), sales);
  try {
    prow[gi] = 'Shield Group'; row[bi] = 'shield group'; cache.remove('TABLE_GiftMappings'); cache.remove('TABLE_Products');
    eq(run().status, 'success', 'gift allowed through its Product Group');
prow[gi] = 'Shield 1,000 Group'; row[bi] = 'Adapter, shield 1,000 group'; cache.remove('TABLE_GiftMappings'); cache.remove('TABLE_Products');
    eq(run().status, 'success', 'a group name with a comma in it still matches');
    row[bi] = '000 group, shield 1'; cache.remove('TABLE_GiftMappings');
    eq(run().status, 'error', 'pieces in another order are not the group');
    row[bi] = 'Nope Group'; cache.remove('TABLE_GiftMappings');
    eq(run().status, 'error', 'unrelated group must not allow the gift');
  } finally { prow[gi] = oldG; row[bi] = oldB; cache.remove('TABLE_GiftMappings'); cache.remove('TABLE_Products'); }
});
t('GiftMappings save: an open rule needs a target and at least one gift; a closed rule can still be saved', () => {
  const n = sheets.GiftMappings.rows.length;
  const save = (d) => api('SAVE_RECORD', { tableName: 'GiftMappings', idField: 'Mapping ID', data: Object.assign({ 'Mapping ID': 'GM-VAL', Channel: '', 'Brand Gifts': '', 'Channel Gifts': '', 'Channel Gifts 2': '', 'Channel Gifts 3': '', Status: 'เปิด' }, d) }, admin);
  eq(save({ 'Target Mobile (SKU or Group)': '', 'Brand Gifts': 'Adapter' }).status, 'error', 'no target');
  eq(save({ 'Target Mobile (SKU or Group)': '*' }).status, 'error', 'no gift');
  eq(sheets.GiftMappings.rows.length, n, 'nothing written');
  ok(save({ 'Target Mobile (SKU or Group)': '', Status: 'ปิด' }).status !== 'error', 'closed rule allowed');
  const i = sheets.GiftMappings.rows.findIndex(r => r[0] === 'GM-VAL'); ok(i > 0, 'closed rule saved'); sheets.GiftMappings.rows.splice(i, 1); cache.remove('TABLE_GiftMappings');
});
t('GiftMappings: set 2/3 columns are moved/inserted right after Channel Gifts, data follows, system still works', () => {
  const gm = sheets.GiftMappings, keep = gm.rows.map(r => r.slice());
  const col = n => gm.rows[0].indexOf(n);
  const order = () => ['Channel Gifts', 'Channel Gifts 2', 'Channel Gifts 3', 'Status'].map(col);
  const consecutive = () => { const o = order(); return o[0] > -1 && o[1] === o[0] + 1 && o[2] === o[0] + 2 && o[3] === o[0] + 3; };
  try {
    ok(consecutive(), 'fresh sheet order ' + order());
    // layout of the previous version: Status, then the two set columns appended at the end
    const st = col('Status'); gm.rows.forEach(r => { while (r.length < gm.rows[0].length) r.push(''); const v = r.splice(st, 1)[0]; r.splice(col('Channel Gifts') + 1, 0, v); });
    gm.rows.find(r => r[0] === 'GM-001')[col('Channel Gifts 2')] = 'powerbank'; cache.remove('TABLE_GiftMappings');
    ok(!consecutive(), 'precondition: old layout');
    const rows = tbl('GiftMappings', admin); ok(consecutive(), 'after admin GET_TABLE ' + order());
    const g1 = rows.find(r => r['Mapping ID'] === 'GM-001'); eq(g1['Channel Gifts 2'], 'powerbank', 'data moved with its column'); eq(g1.Status, 'เปิด'); eq(g1['Channel Gifts'], 'bag');
    eq(api('CHECKOUT', co({ cart: [{ SKU: 'SKU-S24U', qty: 1, brandGifts: [], channelGifts: [{ name: 'Powerbank 10000mAh', qty: 1 }] }] }), sales).status, 'success', 'checkout reads moved column');
    // sheet that never had the new columns: they are inserted before Status
    ['Channel Gifts 3', 'Channel Gifts 2'].forEach(n => { const ci = col(n); gm.rows.forEach(r => { r.splice(ci, 1); }); }); cache.remove('TABLE_GiftMappings');
    eq(col('Channel Gifts 2'), -1); tbl('GiftMappings', admin); ok(consecutive(), 'inserted ' + order());
    eq(tbl('GiftMappings', admin).find(r => r['Mapping ID'] === 'GM-002').Status, 'เปิด', 'Status intact after insert');
  } finally { gm.rows.length = 0; keep.forEach(r => gm.rows.push(r)); cache.remove('TABLE_GiftMappings'); }
});
t('CHECKOUT PII formula-injection sanitized', () => { api('CHECKOUT', co({ customerName: '=cmd()' }), sales); ok(sheets.Orders.rows.some(r => r[4] === "'=cmd()")); });
t('CHECKOUT closed booking window rejected', () => { const st = sheets.Settings; let rowE; for (let i = 2; i <= st.getLastRow(); i++) if (st._get(i, 1) === 'ReserveEnd') rowE = i; st._set(rowE, 2, '2020-02-01T00:00:00'); const r = api('CHECKOUT', co(), sales); st._set(rowE, 2, '2099-01-01T00:00:00'); eq(r.status, 'error', JSON.stringify(r)); });
t('Sales checkout is forced to own branch', () => { api('CHECKOUT', co({ branch: 'O01', channel: 'Online' }), sales); const last = sheets.Orders.rows[sheets.Orders.rows.length - 1]; eq(last[3], 'B01', 'branch written=' + last[3]); });
t('Sales sees only own-branch Orders', () => ok(tbl('Orders', sales).every(r => r['Branch Code'] === 'B01')));
console.log('== ORDERS / TRACKING');
let oid; t('have an order id', () => { oid = sheets.Orders.rows[1][0]; ok(/./.test(oid), 'oid=' + oid); });
t('TRACK_ORDER finds order by ID', () => { const r = api('TRACK_ORDER', { query: oid }, sales); eq(r.status, 'success', JSON.stringify(r).slice(0, 200)); ok(r.orders && r.orders.length >= 1, 'orders found=' + (r.orders || []).length); });
t('TRACK_ORDER finds order by phone', () => { const r = api('TRACK_ORDER', { query: '0812345678' }, sales); ok(r.orders && r.orders.length >= 1, 'orders found=' + (r.orders || []).length); });
t('TRACK_ORDER order has items + net total', () => { const r = api('TRACK_ORDER', { query: oid }, sales); const o = r.orders[0]; ok(o.items && o.items.length >= 1, 'items=' + JSON.stringify(o.items)); ok(o.netTotal > 0, 'netTotal=' + o.netTotal); });
t('TRACK_ORDER shows deposit for จอง T order', () => { const tRow = sheets.Orders.rows.find(r => r[ctx.ORDERS_HEADERS_.indexOf('Reservation Status')] === TSTAT); const r = api('TRACK_ORDER', { query: tRow[0] }, sales); eq(r.orders[0].deposit, 500, 'deposit=' + r.orders[0].deposit); });
t('PUBLIC_TRACK_ORDER correct phone', () => { const r = api('PUBLIC_TRACK_ORDER', { orderId: oid, phone: '0812345678' }, null); eq(r.status, 'success', JSON.stringify(r).slice(0, 200)); });
t('PUBLIC_TRACK_ORDER wrong phone => no data/PII', () => { const r = api('PUBLIC_TRACK_ORDER', { orderId: oid, phone: '0000000000' }, null); ok(r.status === 'error' && !/1234567890123|ลูกค้าทดสอบ/.test(JSON.stringify(r)), JSON.stringify(r).slice(0, 200)); });
t('PUBLIC_TRACK_ORDER masks PII on success', () => { const r = api('PUBLIC_TRACK_ORDER', { orderId: oid, phone: '0812345678' }, null); ok(!/1234567890123/.test(JSON.stringify(r)) && !/0812345678/.test(JSON.stringify(r)), 'unmasked PII in ' + JSON.stringify(r).slice(0, 300)); });
const pubTrack = (o, p) => api('PUBLIC_TRACK_ORDER', { orderId: o, phone: p }, null);
const clearTrackLimits = () => { cache.remove('TRACK_FAIL_ALL'); cache.remove('TRACK_FAIL_' + String(oid).toUpperCase()); };
t('PUBLIC_TRACK_ORDER: no phone or fewer than 4 digits always asks for the phone, for a real and an unknown order alike', () => {
  ['', '8', '678', 'ab-1'].forEach(p => { eq(pubTrack(oid, p).status, 'require_phone', 'real/' + p); eq(pubTrack('ORD-000000-999', p).status, 'require_phone', 'unknown/' + p); });
  ok(!/items|customerName/.test(JSON.stringify(pubTrack(oid, '8'))));
});
t('PUBLIC_TRACK_ORDER: last 4 digits open it; result has no remark; unknown order and wrong phone answer the same message', () => {
  clearTrackLimits();
  const r = pubTrack(oid, '5678'); eq(r.status, 'success', JSON.stringify(r).slice(0, 200)); ok(!('remark' in r.order), 'remark leaked'); ok(r.order.items.length >= 1);
  const a = pubTrack(oid, '0000'), b = pubTrack('ORD-000000-999', '5678'); eq(a.status, 'error'); eq(a.message, b.message);
  eq(pubTrack('ORD-1"><x', '5678').status, 'error');
  clearTrackLimits();
});
t('PUBLIC_TRACK_ORDER: 5 wrong phones lock that order (even the right phone), a correct answer before that resets the count', () => {
  clearTrackLimits();
  for (let i = 0; i < 4; i++) eq(pubTrack(oid, '000' + i).status, 'error');
  eq(pubTrack(oid, '5678').status, 'success', 'right phone after 4 fails'); eq(cache.get('TRACK_FAIL_' + String(oid).toUpperCase()), null);
  for (let i = 0; i < 5; i++) pubTrack(oid, '111' + i);
  const locked = pubTrack(oid, '5678'); ok(locked.status === 'error' && /15 นาที/.test(locked.message), JSON.stringify(locked));
  clearTrackLimits(); eq(pubTrack(oid, '5678').status, 'success');
});
t('PUBLIC_TRACK_ORDER: too many failures overall closes public tracking for a while', () => {
  clearTrackLimits(); cache.put('TRACK_FAIL_ALL', String(ctx.PUBLIC_TRACK_GLOBAL_MAX_));
  const r = pubTrack(oid, '5678'); ok(r.status === 'error' && /ปิดชั่วคราว/.test(r.message), JSON.stringify(r));
  clearTrackLimits(); eq(pubTrack(oid, '5678').status, 'success');
});
t('PUBLIC_TRACK_ORDER: a cancelled order has nothing left to pay, the amounts of the booking stay', () => {
  const c = ctx.ORDERS_HEADERS_.indexOf('Order Status'), rows = sheets.Orders.rows.filter((r, i) => i > 0 && r[0] === oid), keep = rows.map(r => r[c]);
  try {
    clearTrackLimits(); const live = pubTrack(oid, '5678').order; ok(live.balanceDue > 0, 'fixture ' + live.balanceDue);
    ['Cancelled', 'ยกเลิก'].forEach(s => { rows.forEach(r => { r[c] = s; }); const o = pubTrack(oid, '5678').order; eq([o.status, o.balanceDue, o.netTotal, o.deposit], [s, 0, live.netTotal, live.deposit]); });
  } finally { rows.forEach((r, i) => { r[c] = keep[i]; }); clearTrackLimits(); }
});
t('PUBLIC_TRACK_ORDER: an order saved without a phone cannot be opened from the public page', () => {
  const h = ctx.ORDERS_HEADERS_, row = sheets.Orders.rows.find((r, i) => i > 0 && r[0] === oid), keep = row[h.indexOf('Contact Number')];
  try { row[h.indexOf('Contact Number')] = ''; eq(pubTrack(oid, '5678').status, 'error'); eq(pubTrack(oid, '').status, 'require_phone'); }
  finally { row[h.indexOf('Contact Number')] = keep; clearTrackLimits(); }
});
t('GET_CUSTOMER_BY_PHONE', () => { const r = api('GET_CUSTOMER_BY_PHONE', { phone: '0812345678' }, sales); ok(r && r.status !== 'error', JSON.stringify(r).slice(0, 200)); });
t('UPDATE_FULL_ORDER (admin) sets status', () => { const r = api('UPDATE_FULL_ORDER', { data: { _rowIndex: 2, 'Order Status': 'Confirmed' } }, admin); ok(r && r.status !== 'error', JSON.stringify(r).slice(0, 200)); });
t('UPDATE_FULL_ORDER by Sales blocked', () => eq(api('UPDATE_FULL_ORDER', { data: { _rowIndex: 2, 'Order Status': 'Confirmed' } }, sales).status, 'error'));
console.log('== ORDER STATUS HISTORY');
t('status log: checkout wrote initial Pending row', () => { const h = ctx.getOrderStatusHistory_(ss, oid, true); ok(h.length >= 1 && h[0].to === 'Pending' && h[0].from === '', JSON.stringify(h)); });
t('status log: UPDATE_FULL_ORDER status change appends from->to + by', () => { const n = ctx.getOrderStatusHistory_(ss, oid, true).length; const row = sheets.Orders.rows.findIndex((r, i) => i > 0 && r[0] === oid) + 1; const cur = sheets.Orders.rows[row - 1][ctx.ORDERS_HEADERS_.indexOf('Order Status')]; const to = cur === 'Paid' ? 'Delivered' : 'Paid'; const r = api('UPDATE_FULL_ORDER', { data: { _rowIndex: row, 'Order Status': to } }, admin); ok(r.status !== 'error', JSON.stringify(r).slice(0, 200)); const h = ctx.getOrderStatusHistory_(ss, oid, true); eq(h.length, n + 1); eq(h[h.length - 1].to, to); eq(h[h.length - 1].from, cur); eq(h[h.length - 1].by, 'admin'); });
t('status log: saving without status change adds no row', () => { const n = ctx.getOrderStatusHistory_(ss, oid, true).length; const row = sheets.Orders.rows.findIndex((r, i) => i > 0 && r[0] === oid) + 1; const cur = sheets.Orders.rows[row - 1][ctx.ORDERS_HEADERS_.indexOf('Order Status')]; api('UPDATE_FULL_ORDER', { data: { _rowIndex: row, 'Order Status': cur } }, admin); eq(ctx.getOrderStatusHistory_(ss, oid, true).length, n); });
t('status log: public tracking returns history without staff names', () => { const r = api('PUBLIC_TRACK_ORDER', { orderId: oid, phone: '0812345678' }, null); ok(r.order.history.length >= 2, JSON.stringify(r.order.history)); ok(!JSON.stringify(r.order.history).includes('admin') && r.order.history.every(h => h.by === undefined), 'staff name leaked'); });
t('status log: staff TRACK_ORDER includes who changed it', () => { const r = api('TRACK_ORDER', { query: oid }, admin); ok(r.orders[0].history.some(h => h.by === 'admin'), JSON.stringify(r.orders[0].history)); });
t('status log: OrderStatusLog table readable by Admin only', () => { eq(api('GET_TABLE', { tableName: 'OrderStatusLog' }, sales).status, 'error'); });

console.log('== SETTINGS / INVOICE / CACHE');
console.log('== SETTINGS HARDENING (A: secrets never leave Admin, B: server-side validation)');
const ksv = () => ctx.getKeyValueSettings_(ctx.SpreadsheetApp.getActiveSpreadsheet());
const saveSet = (settings, u) => api('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings }, u || admin);
const origWindow = { ReserveStart: ksv().ReserveStart, ReserveEnd: ksv().ReserveEnd };
t('SAVE_SETTINGS_ITEM bookingsettings valid', () => { const r = saveSet({ SystemName: 'ทดสอบระบบ' }); eq(r.status, 'success', JSON.stringify(r)); eq(ksv().SystemName, 'ทดสอบระบบ'); });
t('company tax ID: 13 digits (spaces/dashes dropped, leading 0 kept as a text cell), anything else rejected, blank allowed', () => {
  let r = saveSet({ InvoiceCompanyTaxId: '0-1055-00000-12-3' }); eq(r.status, 'success', JSON.stringify(r)); eq(ksv().InvoiceCompanyTaxId, '0105500000123');
  const st = sheets.Settings; let row = 0; for (let i = 2; i <= st.getLastRow(); i++) if (st._get(i, 1) === 'InvoiceCompanyTaxId') row = i;
  ok(row > 0 && String(st._get(row, 2)) === '0105500000123', 'stored as text with the leading 0: ' + st._get(row, 2));
  ['12345', '01055000001234', '010550000012x'].forEach(v => { const x = saveSet({ InvoiceCompanyTaxId: v }); eq(x.status, 'error', v + ' ' + JSON.stringify(x)); ok(/13 หลัก/.test(x.message), x.message); });
  eq(ksv().InvoiceCompanyTaxId, '0105500000123', 'a rejected save changes nothing');
  eq(saveSet({ InvoiceCompanyTaxId: '' }).status, 'success'); eq(ksv().InvoiceCompanyTaxId, '');
  const d = unwrap(api('GET_ALL_DATA', {}, sales)); ok('InvoiceCompanyTaxId' in d.settings, 'tax ID reaches the page (it is public company info)');
});
t('Sales cannot SAVE/DELETE settings', () => { eq(saveSet({ SystemName: 'x' }, sales).status, 'error'); eq(api('DELETE_SETTINGS_ITEM', { type: 'herobanner', rowIndex: 2 }, sales).status, 'error'); });
t('A: save Webhook URL as Admin', () => { const r = saveSet({ WebhookUrl: 'https://discord.com/api/webhooks/123/SECRETTOKEN' }); eq(r.status, 'success', JSON.stringify(r)); });
t('A: GET_ALL_DATA hides WebhookUrl/DriveFolderId from Sales AND Admin payloads', () => {
  [sales, admin].forEach(u => { const raw = api('GET_ALL_DATA', {}, u); const d = unwrap(raw); ok(d.settings && d.settings.SystemName, 'settings missing'); ok(!('WebhookUrl' in d.settings) && !('DriveFolderId' in d.settings)); ok(!JSON.stringify(raw).includes('SECRETTOKEN'), 'secret leaked'); });
});
t('A: Admin still reads WebhookUrl via GET_SETTINGS_LIST (settings page)', () => { const r = api('GET_SETTINGS_LIST', {}, admin); ok(String(r.data.keyValueSettings.WebhookUrl).includes('SECRETTOKEN')); });
t('A: AuditLog never contains the webhook secret (redacted)', () => { const log = JSON.stringify(tbl('AuditLog')); ok(!log.includes('SECRETTOKEN'), 'secret in audit log'); ok(log.includes('[redacted]')); });
t('A: secret-looking keys are hidden by pattern (future-proof)', () => { const o = ctx.publicSettings_({ SystemName: 'a', MyApiKey: 'x', foo_token: 'y', ClientSecret: 'z', DriveFolderId: 'd', LineWebhookUrl: 'w' }); eq(JSON.stringify(Object.keys(o)), JSON.stringify(['SystemName'])); });
t('B: unknown key rejected and NOTHING is written (atomic)', () => { const before = ksv().SystemName; const r = saveSet({ SystemName: 'ShouldNotSave', BogusKey: 'x' }); eq(r.status, 'error'); eq(ksv().SystemName, before); ok(ksv().BogusKey === undefined); });
t('B: invalid values rejected server-side', () => {
  [{ ReserveStart: '2026-13-45' }, { LowStockThreshold: 'abc' }, { LowStockThreshold: '-1' }, { WebhookUrl: 'http://x.com/h' }, { ContactPhone: 'abc' }, { InvoiceCompanyEmail: 'nope' },
   { ContactLine: 'javascript:alert(1)' }, { LogoUrl: 'javascript:alert(1)' }, { SystemName: '' }, { FlashCampaignTitle: 'x'.repeat(200) }, { ReserveEnd: '' }].forEach(o => { const r = saveSet(o); eq(r.status, 'error', JSON.stringify(o) + ' -> ' + JSON.stringify(r)); });
  eq(saveSet('nope').status, 'error'); eq(saveSet({}).status, 'error'); eq(saveSet(['x']).status, 'error');
});
t('B: booking window order enforced server-side, even when only one side is sent', () => {
  eq(saveSet({ ReserveStart: '2026-06-01T00:00', ReserveEnd: '2026-07-01T00:00' }).status, 'success');
  eq(saveSet({ ReserveEnd: '2026-05-01T00:00' }).status, 'error'); eq(saveSet({ ReserveStart: '2026-08-01T00:00' }).status, 'error');
});
t('B: valid contact settings accepted and stored', () => { const r = saveSet({ ContactPhone: '02-123-4567', ContactLine: '@mystore', ContactHours: '10:00 - 21:00' }); eq(r.status, 'success', JSON.stringify(r)); eq(ksv().ContactLine, '@mystore'); eq(saveSet({ ContactLine: 'https://line.me/R/ti/p/@x' }).status, 'success'); });
t('B: policy texts + favicon are saveable settings, reach the storefront, favicon must be https', () => {
  eq(saveSet({ PolicyBooking: 'มัดจำ 1,000 บาท\nคืนไม่ได้', PolicyPrivacy: 'เก็บชื่อและเบอร์โทร', FaviconUrl: 'https://example.com/icon.png' }).status, 'success');
  eq(ksv().PolicyBooking, 'มัดจำ 1,000 บาท\nคืนไม่ได้'); eq(ctx.publicSettings_(ksv()).PolicyPrivacy, 'เก็บชื่อและเบอร์โทร');
  ok(saveSet({ PolicyBooking: 'x'.repeat(6001) }).status !== 'success', 'over-long policy must be rejected');
  eq(saveSet({ HelpHowTo: 'step 1\nstep 2', HelpFaq: 'q\na' }).status, 'success'); eq(ctx.publicSettings_(ksv()).HelpHowTo, 'step 1\nstep 2'); eq(ksv().HelpFaq, 'q\na');
  ok(saveSet({ HelpFaq: 'x'.repeat(6001) }).status !== 'success', 'over-long help text must be rejected');
  eq(saveSet({ HelpHowTo: '', HelpFaq: '' }).status, 'success');
  ok(saveSet({ FaviconUrl: 'javascript:alert(1)' }).status !== 'success', 'non-https favicon must be rejected');
  eq(saveSet({ PolicyBooking: '', PolicyPrivacy: '' }).status, 'success'); eq(ksv().PolicyBooking, '');
});
t('doGet sets the favicon: FaviconUrl first, else the logo (Drive link -> direct png link); a rejected icon never breaks the page', () => {
  eq(ctx.faviconUrlFor_({ FaviconUrl: 'https://example.com/icon.png', LogoUrl: 'https://example.com/logo.png' }), 'https://example.com/icon.png');
  eq(ctx.faviconUrlFor_({ FaviconUrl: '', LogoUrl: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing' }), 'https://drive.google.com/uc?id=1AbCdEfGhIjKlMnOp&export=download&format=png');
  eq(ctx.faviconUrlFor_({ LogoUrl: 'https://drive.google.com/thumbnail?id=1AbCdEfGhIjKlMnOp&sz=w500' }), 'https://drive.google.com/uc?id=1AbCdEfGhIjKlMnOp&export=download&format=png');
  eq(ctx.faviconUrlFor_({ FaviconUrl: 'http://example.com/a.png' }), ''); eq(ctx.faviconUrlFor_({}), '');
  ctx.__lastFavicon = null; ctx.doGet({}); eq(ctx.__lastFavicon, 'https://example.com/icon.png');
  eq(saveSet({ FaviconUrl: 'https://example.com/bad-favicon.txt' }).status, 'success');
  ctx.__lastFavicon = null; const o = ctx.doGet({}); ok(o.html.includes('tmpl-pos'), 'page must still render'); eq(ctx.__lastFavicon, null);
  eq(saveSet({ FaviconUrl: '' }).status, 'success');
});
t('B: unchanged legacy value is not re-validated (does not block saving other fields)', () => eq(ctx.validateSettingValue_('LogoUrl', 'weird-legacy', 'weird-legacy'), 'weird-legacy'));
t('B: restore original booking window', () => { eq(saveSet(origWindow).status, 'success'); });
t('B: unknown banner type rejected, no row appended', () => { const n = sheets.UI_Banners.getLastRow(); eq(api('SAVE_SETTINGS_ITEM', { type: 'foo', url: 'https://x.com/a.png' }, admin).status, 'error'); eq(sheets.UI_Banners.getLastRow(), n); });
t('B: banner fields validated (javascript: links rejected)', () => {
  const n = sheets.UI_Banners.getLastRow();
  eq(api('SAVE_SETTINGS_ITEM', { type: 'herobanner', url: 'javascript:alert(1)' }, admin).status, 'error');
  eq(api('SAVE_SETTINGS_ITEM', { type: 'herobanner', url: 'https://example.com/a.png', targetLink: 'javascript:alert(1)' }, admin).status, 'error');
  eq(sheets.UI_Banners.getLastRow(), n);
});
let bnId, bnRow;
t('B: add banner', () => { const r = api('SAVE_SETTINGS_ITEM', { type: 'herobanner', url: 'https://example.com/a.png', targetLink: 'https://example.com/x' }, admin); eq(r.status, 'success', JSON.stringify(r)); bnRow = sheets.UI_Banners.getLastRow(); bnId = sheets.UI_Banners._get(bnRow, 1); ok(bnId); });
t('B: edit banner with matching ID works (and #route links allowed)', () => { const r = api('SAVE_SETTINGS_ITEM', { type: 'herobanner', rowIndex: bnRow, bannerId: bnId, url: 'https://example.com/b.png', targetLink: '#pos' }, admin); eq(r.status, 'success', JSON.stringify(r)); eq(sheets.UI_Banners._get(bnRow, 3), 'https://example.com/b.png'); });
t('B: stale-row protection — wrong/missing ID or wrong type cannot overwrite a banner', () => {
  const before = sheets.UI_Banners._get(bnRow, 3);
  eq(api('SAVE_SETTINGS_ITEM', { type: 'herobanner', rowIndex: bnRow, bannerId: 'BAN-OTHER', url: 'https://example.com/evil.png' }, admin).status, 'error');
  eq(api('SAVE_SETTINGS_ITEM', { type: 'herobanner', rowIndex: bnRow, url: 'https://example.com/evil.png' }, admin).status, 'error');
  eq(api('SAVE_SETTINGS_ITEM', { type: 'promogrid', rowIndex: bnRow, bannerId: bnId, url: 'https://example.com/evil.png' }, admin).status, 'error');
  eq(sheets.UI_Banners._get(bnRow, 3), before);
});
t('B: delete requires matching type; correct delete works', () => {
  const n = sheets.UI_Banners.getLastRow();
  eq(api('DELETE_SETTINGS_ITEM', { type: 'promogrid', rowIndex: bnRow, bannerId: bnId }, admin).status, 'error'); eq(sheets.UI_Banners.getLastRow(), n);
  const r = api('DELETE_SETTINGS_ITEM', { type: 'herobanner', rowIndex: bnRow, bannerId: bnId }, admin); eq(r.status, 'success', JSON.stringify(r)); eq(sheets.UI_Banners.getLastRow(), n - 1);
});
t('DELETE_SETTINGS_ITEM bad row rejected', () => eq(api('DELETE_SETTINGS_ITEM', { type: 'banner', rowIndex: 9999 }, admin).status, 'error'));
// ----- ตั้งเวลาแสดงแบนเนอร์ (Start Date / End Date) -----
const isoDay = off => { const d = new Date(); d.setDate(d.getDate() + off); const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
t('schedule: legacy 8-column UI_Banners gets Start/End Date headers (idempotent retrofit)', () => {
  const sh = sheets.UI_Banners; sh.rows[0].length = 8;
  api('GET_SETTINGS_LIST', {}, admin); api('GET_SETTINGS_LIST', {}, admin);
  eq(sh.rows[0].slice(6, 10).join('|'), 'Title|Button Text|Start Date|End Date'); eq(sh.rows[0].length, 10);
});
t('schedule: invalid / impossible / reversed dates rejected, nothing appended', () => {
  const n = sheets.UI_Banners.getLastRow(), u = 'https://example.com/sch.png';
  ['2026-13-01', '2026-02-31', 'tomorrow', '26-1-1'].forEach(d => eq(api('SAVE_SETTINGS_ITEM', { type: 'herobanner', url: u, startDate: d }, admin).status, 'error', d));
  eq(api('SAVE_SETTINGS_ITEM', { type: 'herobanner', url: u, startDate: '2026-12-31', endDate: '2026-12-01' }, admin).status, 'error');
  eq(sheets.UI_Banners.getLastRow(), n);
});
t('schedule: dates saved as text; storefront hides upcoming/expired, keeps live + unscheduled; settings list shows all with state', () => {
  const add = (u, s, e, type) => eq(api('SAVE_SETTINGS_ITEM', { type: type || 'herobanner', url: 'https://example.com/' + u + '.png', startDate: s, endDate: e }, admin).status, 'success', u);
  add('sch-live', isoDay(-1), isoDay(1)); add('sch-open', '', ''); add('sch-today-only', isoDay(0), isoDay(0));
  add('sch-future', isoDay(2), isoDay(9)); add('sch-past', isoDay(-9), isoDay(-1)); add('sch-endonly-past', '', isoDay(-1)); add('sch-startonly-future', isoDay(3), '');
  add('sch-popup-future', isoDay(1), isoDay(5), 'popupbanner'); add('sch-grid-past', '', isoDay(-2), 'promogrid');
  const last = sheets.UI_Banners.rows.find(r => String(r[2]).includes('sch-future')); eq(typeof last[8], 'string'); eq(last[8], isoDay(2)); eq(last[9], isoDay(9));
  const d = unwrap(api('GET_ALL_DATA', {}, admin)), has = (list, k) => list.some(b => b.url.includes(k));
  ['sch-live', 'sch-open', 'sch-today-only'].forEach(k => ok(has(d.heroBanners, k), 'store should show ' + k));
  ['sch-future', 'sch-past', 'sch-endonly-past', 'sch-startonly-future'].forEach(k => ok(!has(d.heroBanners, k), 'store must hide ' + k));
  ok(!has(d.popupBanners, 'sch-popup-future') && !has(d.gridBanners, 'sch-grid-past'), 'popup/grid also scheduled');
  const sl = api('GET_SETTINGS_LIST', {}, admin).data, st = k => sl.heroBanners.find(b => b.url.includes(k)).schedule;
  eq(st('sch-live'), 'live'); eq(st('sch-open'), 'live'); eq(st('sch-future'), 'upcoming'); eq(st('sch-past'), 'expired'); eq(st('sch-startonly-future'), 'upcoming'); eq(st('sch-endonly-past'), 'expired');
  eq(sl.popupBanners.find(b => b.url.includes('sch-popup-future')).schedule, 'upcoming'); eq(sl.promoGrids.find(b => b.url.includes('sch-grid-past')).schedule, 'expired');
  eq(sl.heroBanners.find(b => b.url.includes('sch-future')).startDate, isoDay(2));
});
t('schedule: editing a banner can set and clear its dates; Date-typed cells are normalised', () => {
  const sh = sheets.UI_Banners, row = sh.rows.findIndex(r => String(r[2]).includes('sch-past')) + 1, id = sh._get(row, 1);
  eq(api('SAVE_SETTINGS_ITEM', { type: 'herobanner', rowIndex: row, bannerId: id, url: 'https://example.com/sch-past.png', startDate: '', endDate: '' }, admin).status, 'success');
  eq(sh._get(row, 9), ''); eq(sh._get(row, 10), '');
  ok(unwrap(api('GET_ALL_DATA', {}, admin)).heroBanners.some(b => b.url.includes('sch-past')), 'cleared schedule => visible again');
  // Sheets may turn "2026-11-11" into a real Date cell — must read back identically
  const dayDate = off => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + off); return d; };
  sh._set(row, 9, dayDate(2));
  ok(!unwrap(api('GET_ALL_DATA', {}, admin)).heroBanners.some(b => b.url.includes('sch-past')), 'Date-typed future start => hidden');
  eq(api('GET_SETTINGS_LIST', {}, admin).data.heroBanners.find(b => b.url.includes('sch-past')).startDate, isoDay(2));
  sh._set(row, 9, dayDate(-3));
  ok(unwrap(api('GET_ALL_DATA', {}, admin)).heroBanners.some(b => b.url.includes('sch-past')), 'Date-typed past start => visible');
});
// ----- ยอดนิยม (popularModels) -----
t('popular: ranks models by booked qty, windows widen 7→30d, ignores cancelled/gift/discount/closed/unknown, caches 30 min, ships names only', () => {
  const pRows = sheets.Products.rows.length, savedOrders = sheets.Orders.rows.splice(1), ph = sheets.Products.rows[0], oh = ctx.ORDERS_HEADERS_; // isolate: earlier CHECKOUT tests left real orders in the sheet
  const addP = (sku, model, cat, status) => { const o = { SKU: sku, 'Product Name': model, Model: model, Category: cat, Status: status, Price: 100, Stock: 10, Channel: 'ALL' }; sheets.Products.rows.push(ph.map(h => (h in o ? o[h] : ''))); };
  const NOW = new Date(), day = n => new Date(NOW.getTime() - n * 86400000);
  const addO = (sku, qty, ts, status) => { const o = { OrderID: 'POP-' + sheets.Orders.rows.length, Timestamp: ctx.Utilities.formatDate(ts, 'GMT+7', 'yyyy-MM-dd HH:mm:ss'), SKU: sku, Qty: qty, 'Order Status': status || 'Pending' }; sheets.Orders.rows.push(oh.map(h => (h in o ? o[h] : ''))); };
  const clear = () => { cache.remove('TABLE_Products'); cache.remove('POPULAR_MODELS_V1'); };
  try {
    ['A', 'B', 'C', 'D', 'E'].forEach(k => addP('POP-' + k, 'M-' + k, 'โมบาย', 'เปิด'));
    addP('POP-GIFT', 'GIFT-M', 'ของแถมแบรนด์', 'เปิด'); addP('POP-X', 'M-X', 'โมบาย', 'ปิด');
    addO('POP-A', 3, day(1)); addO('POP-A', 2, day(2)); addO('POP-B', 4, day(3)); addO('POP-C', 3, day(4)); addO('POP-D', 1, day(5));
    addO('POP-C', 100, day(1), 'Cancelled'); addO('POP-GIFT', 99, day(1)); addO('DISCOUNT', 99, day(1)); addO('POP-X', 99, day(1)); addO('NO-SUCH-SKU', 99, day(1));
    addO('POP-E', 50, day(20));
    clear();
    eq(ctx.getPopularModels_(ss, NOW), ['M-A', 'M-B', 'M-C', 'M-D'], '7-day window has 4 models, M-E (20 days ago) excluded');
    const later = new Date(NOW.getTime() + 9 * 86400000);
    eq(ctx.getPopularModels_(ss, later), ['M-A', 'M-B', 'M-C', 'M-D'], 'served from cache');
    cache.remove('POPULAR_MODELS_V1');
    eq(ctx.getPopularModels_(ss, later), ['M-E', 'M-A', 'M-B', 'M-C', 'M-D'], '7-day window empty (<4) -> widens to 30 days');
    clear(); const d = unwrap(api('GET_ALL_DATA', {}, sales));
    ok(Array.isArray(d.popularModels) && d.popularModels.length > 0 && d.popularModels.every(s => typeof s === 'string'), JSON.stringify(d.popularModels));
    ok(!JSON.stringify(d.popularModels).match(/\d{3,}/), 'no counts/customer data in payload: ' + JSON.stringify(d.popularModels));
  } finally {
    sheets.Products.rows.length = pRows; sheets.Orders.rows.length = 1; sheets.Orders.rows.push(...savedOrders); clear();
  }
});
// ----- IMPORT_PRODUCTS: รูปแบบวันที่ (Sale Start) -----
t('import: dates (Sale Start) - kept as yyyy-MM-dd text, Buddhist-year/slash forms normalised, ambiguous or impossible dates reject only that row, blank allowed', () => {
  const base = { Model: 'IMP-LD', 'Marketing Model': 'Import LD', Capacity: '128GB', Price: '9,900', Category: 'โมบาย', Stock: '2' };
  const mk = (sku, model, ld) => { const o = { SKU: sku, Model: model, 'Marketing Model': 'Import ' + model, Capacity: '128GB', Price: '1', Category: 'โมบาย', Stock: '1' }; if (ld !== undefined) o['Sale Start'] = ld; return o; };
  const rows = [
    Object.assign({}, base, { SKU: 'LD-I1', Color: 'Black', 'Sale Start': '2026-11-01' }),
    Object.assign({}, base, { SKU: 'LD-I2', Color: 'White', 'Sale Start': '2026-12-25' }),
    mk('LD-I3', 'IMP-LD2', '2569/3/5'),
    mk('LD-I4', 'IMP-LD3'),
    mk('LD-I5', 'IMP-LD4', '1/11/2026'),
    mk('LD-I6', 'IMP-LD5', '2026-02-30'),
    mk('LD-I7', 'IMP-LD6', 'พรุ่งนี้')
  ];
  const before = sheets.Products.rows.length;
  const dry = unwrap(api('IMPORT_PRODUCTS', { rows: rows, dryRun: true }, admin));
  eq(dry.created, 4, JSON.stringify(dry)); eq(dry.errorCount, 3, JSON.stringify(dry.errors));
  eq(sheets.Products.rows.length, before, 'dryRun must not write');
  const real = unwrap(api('IMPORT_PRODUCTS', { rows: rows, dryRun: false }, admin));
  eq(real.created, 4);
  const ld = sku => tbl('Products').find(x => x.SKU === sku);
  eq(ld('LD-I1')['Sale Start'], '2026-11-01'); eq(ld('LD-I2')['Sale Start'], '2026-12-25', 'each SKU has its own dates');
  eq(ld('LD-I3')['Sale Start'], '2026-03-05', 'Buddhist year converted'); eq(ld('LD-I4')['Sale Start'], '');
  ok(!ld('LD-I5') && !ld('LD-I6') && !ld('LD-I7'), 'rows with a bad date must not be imported');
});
// ----- IMPORT_PRODUCTS (นำเข้า CSV) -----
t('import: Admin only; dryRun never writes; real run adds only new valid SKUs; reports skipped/rejected', () => {
  const ph = sheets.Products.rows[0], before = sheets.Products.rows.length;
  const existing = sheets.Products.rows[1], exSku = existing[ph.indexOf('SKU')];
  const base = { Model: 'IMP-M1', 'Marketing Model': 'Import One', Capacity: '256GB', Price: '29,900', Category: 'โมบาย', Stock: '5' };
  const rows = [
    Object.assign({}, base, { SKU: 'IMP-A', Color: 'Black' }),
    Object.assign({}, base, { SKU: 'IMP-B', Color: 'White', Stock: '0', Status: 'ปิด' }),
    { SKU: exSku, Model: 'IMP-M1', Stock: '1' },
    { SKU: 'IMP-A', Model: 'IMP-M1', Stock: '1' },
    { SKU: '', Model: 'IMP-M1', Stock: '1' },
    { SKU: 'IMP-BADSTOCK', Model: 'IMP-M1', Stock: '-3' },
    { SKU: 'IMP-BADSTATUS', Model: 'IMP-M1', Stock: '1', Status: 'พัง' },
    { SKU: '=HYPERLINK("x")', Model: 'IMP-M1', Stock: '1' },
    { SKU: 'IMP-NEWMODEL-NOPRICE', Model: 'IMP-M2', 'Marketing Model': 'x', Capacity: '1', Category: 'โมบาย', Stock: '1' },
    { SKU: 'IMP-NEWMODEL-NOCAT', Model: 'IMP-M3', 'Marketing Model': 'x', Capacity: '1', Price: '10', Stock: '1' }
  ];
  try {
    eq(api('IMPORT_PRODUCTS', { rows: rows, dryRun: true }, sales).status, 'error', 'Sales must be rejected');
    const dry = unwrap(api('IMPORT_PRODUCTS', { rows: rows, dryRun: true }, admin));
    eq([dry.dryRun, dry.created, dry.skippedCount, dry.errorCount, dry.total], [true, 2, 2, 6, 10]);
    eq(sheets.Products.rows.length, before, 'dryRun must not write');
    const real = unwrap(api('IMPORT_PRODUCTS', { rows: rows, dryRun: false }, admin));
    eq([real.created, real.skippedCount, real.errorCount], [2, 2, 6]);
    eq(sheets.Products.rows.length, before + 2);
    const get = (sku) => { const r = sheets.Products.rows.find(x => x[ph.indexOf('SKU')] === sku); const o = {}; ph.forEach((h, i) => { o[h] = r ? r[i] : undefined; }); return r ? o : null; };
    const a = get('IMP-A'), b = get('IMP-B');
    eq(a.Price, 29900); eq(a.Stock, 5); eq(a.Status, 'เปิด'); eq(a.Channel, 'ALL'); eq(a.Category, 'โมบาย'); eq(a.Model, 'IMP-M1');
    eq(a['Product Name'], ctx.buildAutoProductName_('IMP-M1', 'Black'), 'Product Name is derived, never typed');
    ok(ctx.PRODUCT_SPEC_COLS_.every(c => a[c] === ''), 'no specs in the file = blank, never a guess');
    eq([b.Stock, b.Status, b.Price], [0, 'ปิด', 29900], 'second SKU of same new model shares first row price');
    eq(get('IMP-BADSTOCK'), null); eq(get('IMP-NEWMODEL-NOPRICE'), null); eq(get('IMP-NEWMODEL-NOCAT'), null);
    ok(!sheets.Products.rows.some(x => String(x[ph.indexOf('SKU')]).startsWith('=')), 'formula-looking SKU rejected');
    sheets.Products.rows.slice(before).forEach(r => eq(r.length, ph.length, 'row width'));
    eq(all.products.length, 6); // GET_ALL_DATA snapshot taken earlier is unaffected
    ok(unwrap(api('GET_ALL_DATA', {}, admin)).products.some(p => p.SKU === 'IMP-A'), 'cache busted: new SKU visible');
    ok(sheets.AuditLog.rows.some(r => r.join('|').includes('IMPORT_PRODUCTS')), 'audit log entry written');
    eq(unwrap(api('IMPORT_PRODUCTS', { rows: rows, dryRun: false }, admin)).created, 0, 're-import adds nothing (idempotent)');
  } finally { sheets.Products.rows.length = before; cache.remove('TABLE_Products'); }
});
t('import: several image links in one cell (comma separated) are stored as they are', () => {
  const ph = sheets.Products.rows[0], before = sheets.Products.rows.length, links = 'https://img.test/a.png, https://img.test/b.png';
  try {
    eq(unwrap(api('IMPORT_PRODUCTS', { rows: [{ SKU: 'IMP-IMG', Model: 'Img Import', Color: 'Black', Price: '100', Capacity: '64GB', Stock: '1', Category: 'โมบาย', 'Image URL': links }], dryRun: false }, admin)).created, 1);
    eq(sheets.Products.rows[sheets.Products.rows.length - 1][ph.indexOf('Image URL')], links);
  } finally { sheets.Products.rows.length = before; cache.remove('TABLE_Products'); }
});
t('import: existing Model keeps its shared fields (warns on price/capacity mismatch); formula text in free fields is neutralised', () => {
  const ph = sheets.Products.rows[0], before = sheets.Products.rows.length, ex = sheets.Products.rows[1];
  const exModel = ex[ph.indexOf('Model')], exPrice = ex[ph.indexOf('Price')];
  try {
    const r = unwrap(api('IMPORT_PRODUCTS', { rows: [{ SKU: 'IMP-EX1', Model: exModel, Color: '=cmd|calc', Price: '1', Capacity: 'ZZ', Stock: '2', 'Image URL': '+evil' }], dryRun: false }, admin));
    eq([r.created, r.warningCount], [1, 2]);
    const row = sheets.Products.rows[sheets.Products.rows.length - 1];
    eq(row[ph.indexOf('Price')], exPrice, 'price taken from the existing model row');
    ok(!String(row[ph.indexOf('Color')]).startsWith('='), 'Color neutralised: ' + row[ph.indexOf('Color')]);
    ok(!String(row[ph.indexOf('Image URL')]).startsWith('+'), 'Image URL neutralised');
    ok(!String(row[ph.indexOf('Product Name')]).startsWith('='), 'Product Name neutralised');
  } finally { sheets.Products.rows.length = before; cache.remove('TABLE_Products'); }
});
t('import: scientific-notation SKU/Model (Excel 8.65E+13) rejected with a clear reason; ="..." and leading-apostrophe text forms are unwrapped; SKU values written as strings', () => {
  const ph = sheets.Products.rows[0], before = sheets.Products.rows.length;
  const base = { Model: 'SCI-M', 'Marketing Model': 'Sci', Capacity: '1', Price: '10', Category: 'โมบาย', Stock: '1' };
  const rows = [
    Object.assign({}, base, { SKU: '8.65E+13' }),
    Object.assign({}, base, { SKU: '1E+13' }),
    Object.assign({}, base, { SKU: 'OK-1', Model: '3.2E+9' }),
    Object.assign({}, base, { SKU: '="86500000000001"' }),
    Object.assign({}, base, { SKU: "'86500000000002" }),
    Object.assign({}, base, { SKU: 'e+13x' }),
    Object.assign({}, base, { SKU: 'ABC-E+13' })
  ];
  try {
    const dry = unwrap(api('IMPORT_PRODUCTS', { rows: rows, dryRun: true }, admin));
    eq([dry.created, dry.errorCount], [4, 3], JSON.stringify(dry.errors));
    ok(dry.errors.every(e => /เลขวิทยาศาสตร์/.test(e.reason)), 'reason must explain scientific notation: ' + JSON.stringify(dry.errors));
    ok(unwrap(api('IMPORT_PRODUCTS', { rows: rows, dryRun: false }, admin)).created === 4);
    const col = (h) => sheets.Products.rows.slice(before).map(r => r[ph.indexOf(h)]);
    eq(col('SKU').sort(), ['86500000000001', '86500000000002', 'ABC-E+13', 'e+13x'].sort(), 'wrapped/apostrophe forms stored as plain digits');
    ok(col('SKU').every(v => typeof v === 'string'), 'SKU values written as strings');
  } finally { sheets.Products.rows.length = before; cache.remove('TABLE_Products'); }
});
// ----- IMPORT_RECORDS (สาขา / ช่องทางขาย / สมาชิก) -----
const importSnap = (names) => { const snap = {}; names.forEach(n => { snap[n] = sheets[n].rows.length; }); return () => { names.forEach(n => { sheets[n].rows.length = snap[n]; cache.remove('TABLE_' + n); }); }; };
const imp = (table, rows, dryRun, who) => api('IMPORT_RECORDS', { table: table, rows: rows, dryRun: dryRun === true }, who || admin);
t('import records: Admin only, unknown/forbidden tables rejected (Orders/Products/Members-secret paths unreachable)', () => {
  eq(imp('Branches', [{ 'Branch Code': 'X1', 'Branch Name': 'x', Channel: 'c' }], true, sales).status, 'error');
  ['Orders', 'Products', 'AuditLog', 'Settings', '__proto__', 'constructor', '', undefined].forEach(tb => eq(imp(tb, [{ a: 1 }], true).status, 'error', 'table ' + tb));
});
t('import target: append skips existing Area (case-insensitive); validates numeric >=0; replace:true replaces all rows', () => {
  const restore = importSnap(['Target']); const before = sheets.Target.rows.length;
  const exArea = sheets.Target.rows[1] && sheets.Target.rows[1][0];
  const rows = [
    { Area: exArea || 'ALL', 'เป้า': '999' },
    { Area: 'BKK', 'เป้า': '1,200' },
    { Area: 'bkk', 'เป้า': '300' },
    { Area: 'NEG', 'เป้า': '-5' },
    { Area: 'BAD', 'เป้า': 'abc' },
    { Area: '=cmd', 'เป้า': '10' }
  ];
  try {
    const exp = exArea ? [1, 2, 3] : [2, 1, 3];
    const dry = unwrap(imp('Target', rows, true));
    eq([dry.created, dry.skippedCount, dry.errorCount], exp, JSON.stringify(dry.errors));
    eq(sheets.Target.rows.length, before, 'dryRun must not write');
    const real = unwrap(imp('Target', rows, false));
    eq([real.created, real.skippedCount, real.errorCount], exp);
    eq(sheets.Target.rows.length, before + exp[0]);
    const rep = unwrap(api('IMPORT_RECORDS', { table: 'Target', rows: [{ Area: 'ALL', 'เป้า': '500' }, { Area: 'NORTH', 'เป้า': '250' }], dryRun: false, replace: true }, admin));
    eq([rep.created, rep.skippedCount, rep.errorCount, rep.replace], [2, 0, 0, true]);
    eq(sheets.Target.rows.length, 3, 'header + 2 replaced rows');
    eq(sheets.Target.rows[1], ['ALL', 500]);
    eq(sheets.Target.rows[2], ['NORTH', 250]);
  } finally { restore(); }
});
t('import branches: adds new codes only; Channel/Name required; dup + in-file dup skipped; sci-notation/formula codes rejected; code stored as text', () => {
  const restore = importSnap(['Branches']); const bh = sheets.Branches.rows[0], before = sheets.Branches.rows.length;
  const exCode = sheets.Branches.rows[1][bh.indexOf('Branch Code')], exChannel = sheets.Branches.rows[1][bh.indexOf('Channel')];
  const rows = [
    { Channel: exChannel, 'Branch Code': 'IMPB1', 'Branch Name': 'Import B1', Area: 'A', Province: 'กทม' },
    { Channel: 'NEW-CH', 'Branch Code': '="86500000000001"', 'Branch Name': 'Import B2' },
    { Channel: exChannel, 'Branch Code': exCode, 'Branch Name': 'dup of existing' },
    { Channel: exChannel, 'Branch Code': 'IMPB1', 'Branch Name': 'dup in file' },
    { Channel: exChannel, 'Branch Code': '8.65E+13', 'Branch Name': 'sci' },
    { Channel: exChannel, 'Branch Code': '=cmd', 'Branch Name': 'formula id' },
    { Channel: '', 'Branch Code': 'IMPB-NOCH', 'Branch Name': 'no channel' },
    { Channel: exChannel, 'Branch Code': 'IMPB-NONAME', 'Branch Name': '' },
    { Channel: '=evil', 'Branch Code': 'IMPB3', 'Branch Name': '+bad' }
  ];
  try {
    const dry = unwrap(imp('Branches', rows, true));
    eq([dry.created, dry.skippedCount, dry.errorCount], [3, 2, 4], JSON.stringify(dry.errors));
    ok(dry.warnings.some(w => /NEW-CH/.test(w.reason)), 'unknown channel warning');
    eq(sheets.Branches.rows.length, before, 'dryRun must not write');
    const real = unwrap(imp('Branches', rows, false));
    eq([real.created, real.skippedCount, real.errorCount], [3, 2, 4]);
    const added = sheets.Branches.rows.slice(before).map(r => { const o = {}; bh.forEach((h, i) => { o[h] = r[i]; }); return o; });
    eq(added.map(o => o['Branch Code']), ['IMPB1', '86500000000001', 'IMPB3']);
    ok(added.every(o => typeof o['Branch Code'] === 'string'), 'codes are strings');
    ok(!added.some(o => String(o.Channel).startsWith('=') || String(o['Branch Name']).startsWith('+')), 'free text neutralised');
    ok(unwrap(api('GET_ALL_DATA', {}, admin)).branches.some(b => b['Branch Code'] === 'IMPB1'), 'cache busted');
    eq(unwrap(imp('Branches', rows, false)).created, 0, 're-import idempotent');
  } finally { restore(); }
});
t('import gift mappings: auto-numbers GM-nnn after highest; target + at least one gift required; Status normalised; unknown channel warned; formulas neutralised', () => {
  const restore = importSnap(['GiftMappings']); const gh = sheets.GiftMappings.rows[0], before = sheets.GiftMappings.rows.length;
  const T = 'Target Mobile (SKU or Group)';
  const rows = [
    { 'Mapping ID': '', [T]: 'ZZ-Series', Channel: 'NOPE-CH', 'Brand Gifts': 'adapter, case', 'Channel Gifts': '', Status: '' },
    { 'Mapping ID': 'GM-900', [T]: '*', Channel: '', 'Brand Gifts': '', 'Channel Gifts': 'bag', Status: 'ปิด' },
    { 'Mapping ID': '', [T]: '', Channel: '', 'Brand Gifts': 'x', Status: 'เปิด' },
    { 'Mapping ID': '', [T]: 'AA', Channel: '', 'Brand Gifts': '', 'Channel Gifts': '', Status: 'เปิด' },
    { 'Mapping ID': '', [T]: 'BB', Channel: '', 'Brand Gifts': 'x', Status: 'maybe' },
    { 'Mapping ID': '', [T]: '=evil', Channel: '', 'Brand Gifts': '+bad', Status: 'Inactive' },
    { 'Mapping ID': 'GM-900', [T]: 'dup', Channel: '', 'Brand Gifts': 'x' }
  ];
  try {
    const dry = unwrap(imp('GiftMappings', rows, true));
    eq([dry.created, dry.skippedCount, dry.errorCount], [3, 1, 3], JSON.stringify(dry));
    ok(dry.warnings.some(w => /NOPE-CH/.test(w.reason)), 'unknown channel warning');
    eq(sheets.GiftMappings.rows.length, before, 'dryRun must not write');
    unwrap(imp('GiftMappings', rows, false));
    const added = sheets.GiftMappings.rows.slice(before).map(r => { const o = {}; gh.forEach((h, i) => { o[h] = r[i]; }); return o; });
    eq(added.map(o => o['Status']), ['เปิด', 'ปิด', 'ปิด']);
    ok(/^GM-\d{3,}$/.test(added[0]['Mapping ID']) && added[1]['Mapping ID'] === 'GM-900', JSON.stringify(added.map(o => o['Mapping ID'])));
    ok(!added.some(o => String(o[T]).startsWith('=') || String(o['Brand Gifts']).startsWith('+')), 'free text neutralised');
    eq(imp('GiftMappings', rows, true, sales).status, 'error', 'Admin only');
  } finally { restore(); }
});
t('bulk delete: Admin only, whitelisted tables, server-side id column, max 200, removes only chosen rows, reports notFound, keeps own account, busts cache', () => {
  const del = (table, ids, who) => api('DELETE_RECORDS', { tableName: table, idField: 'ignored', idValues: ids }, who || admin);
  eq(del('Channels', ['x'], sales).status, 'error', 'Admin only');
  ['Orders', 'Settings', 'AuditLog', '__proto__', ''].forEach(tb => eq(del(tb, ['x']).status, 'error', 'table ' + tb));
  eq(del('Channels', []).status, 'error', 'empty selection');
  eq(del('Channels', Array.from({ length: 201 }, (_, i) => 'C' + i)).status, 'error', 'over max');
  const restore = importSnap(['Channels', 'Members']);
  try {
    const rows = [1, 2, 3, 4].map(i => ({ 'Channel ID': 'BD-' + i, 'Channel Name': 'Bulk ' + i, Description: '' }));
    unwrap(imp('Channels', rows, false));
    const ch = sheets.Channels.rows[0], idCol = ch.indexOf('Channel ID'), before = sheets.Channels.rows.length;
    const res = unwrap(del('Channels', ['BD-1', 'BD-3', 'BD-3', 'NOPE']));
    eq(res.deleted, 2); eq(res.notFound, ['NOPE']);
    eq(sheets.Channels.rows.length, before - 2);
    const left = sheets.Channels.rows.slice(1).map(r => r[idCol]);
    ok(left.indexOf('BD-2') > -1 && left.indexOf('BD-4') > -1 && left.indexOf('BD-1') === -1 && left.indexOf('BD-3') === -1, JSON.stringify(left));
    ok(!unwrap(api('GET_ALL_DATA', {}, admin)).channels.some(c => c['Channel ID'] === 'BD-1'), 'cache busted');
    const mh = sheets.Members.rows[0], self = sheets.Members.rows.slice(1).map(r => r[mh.indexOf('Username')]).filter(u => String(u).toLowerCase() === 'admin')[0];
    ok(self, 'seeded admin present'); const r2 = unwrap(del('Members', [self])); eq(r2.deleted, 0); eq(r2.protectedIds, [self]);
  } finally { restore(); }
});
t('bulk status: Admin only, whitelisted tables, explicit เปิด/ปิด, only chosen rows change, unchanged/notFound reported, cache busted', () => {
  const setSt = (table, ids, status, who) => api('BULK_SET_STATUS', { tableName: table, idValues: ids, status: status }, who || admin);
  eq(setSt('Promotions', ['x'], 'ปิด', sales).status, 'error', 'Admin only');
  ['Members', 'Branches', 'Orders', '__proto__', ''].forEach(tb => eq(setSt(tb, ['x'], 'ปิด').status, 'error', 'table ' + tb));
  eq(setSt('Promotions', [], 'ปิด').status, 'error', 'empty'); eq(setSt('Promotions', ['x'], '').status, 'error', 'blank status'); eq(setSt('Promotions', ['x'], 'maybe').status, 'error', 'bad status');
  eq(setSt('Promotions', Array.from({ length: 201 }, (_, i) => 'P' + i), 'ปิด').status, 'error', 'over max');
  const sh = sheets.Promotions, h = sh.rows[0], idc = h.indexOf('Promo ID'), stc = h.indexOf('Status');
  const snap = sh.rows.map(r => r.slice());
  try {
    const first = sh.rows[1][idc], second = sh.rows[2][idc], third = sh.rows[3] ? sh.rows[3][idc] : null;
    const r1 = unwrap(setSt('Promotions', [first, second, 'NOPE'], 'ปิด'));
    eq([r1.updated, r1.unchanged, r1.notFound, r1.newStatus], [2, 0, ['NOPE'], 'ปิด']);
    eq([sh.rows[1][stc], sh.rows[2][stc]], ['ปิด', 'ปิด']);
    if (third) eq(sh.rows[3][stc], snap[3][stc], 'unselected row untouched');
    const r2 = unwrap(setSt('Promotions', [first], 'Inactive')); eq([r2.updated, r2.unchanged], [0, 1], 'legacy word accepted, already ปิด');
    const r3 = unwrap(setSt('Promotions', [first, second], 'Active')); eq([r3.updated, r3.newStatus], [2, 'เปิด']);
    ok(unwrap(api('GET_ALL_DATA', {}, admin)).promotions.filter(p => p['Promo ID'] === first)[0].Status === 'เปิด', 'cache busted');
  } finally { sh.rows.length = 0; snap.forEach(r => sh.rows.push(r)); cache.remove('TABLE_Promotions'); }
});
t('emergency password reset: needs MPOS_RESET_ENABLE, validates input, hashes, clears rate-limit + its own properties, never leaks the password', () => {
  const props = ctx.PropertiesService.getScriptProperties();
  const run = () => ctx.resetMemberPasswordFromProperties();
  let threw = false; try { run(); } catch (e) { threw = /MPOS_RESET_ENABLE/.test(String(e)); } ok(threw, 'refuses without the enable flag');
  const mh = sheets.Members.rows[0], uc = mh.indexOf('Username'), pc = mh.indexOf('Password');
  const row = () => sheets.Members.rows.find((r, i) => i > 0 && r[uc] === 'admin');
  const before = row()[pc];
  const attempt = (u, pw) => { props.setProperty('MPOS_RESET_ENABLE', 'true'); if (u !== null) props.setProperty('MPOS_RESET_USERNAME', u); if (pw !== null) props.setProperty('MPOS_RESET_PASSWORD', pw); try { return { ok: run() }; } catch (e) { return { err: String(e) }; } };
  ok(attempt('admin', 'short').err, 'short password rejected'); eq(row()[pc], before, 'unchanged after reject');
  ok(attempt('no.such.user', 'LongEnough#1').err, 'unknown user rejected');
  ok(attempt(null, 'LongEnough#1').err, 'missing username rejected');
  ['MPOS_RESET_ENABLE', 'MPOS_RESET_USERNAME', 'MPOS_RESET_PASSWORD'].forEach(k => eq(props.getProperty(k), null, k + ' cleared after a failed run'));
  cache.put('LOGIN_FAIL_admin', '5');
  const res = attempt('admin', 'Brand#New2026');
  ok(res.ok && !/Brand#New2026/.test(res.ok), JSON.stringify(res));
  ok(ctx.PW_V2_RE_.test(row()[pc]) && row()[pc] !== before, 'stored as salted hash');
  eq(api('GET_ALL_DATA', {}, admin).status, 'error', 'token issued before the reset no longer works');
  eq(cache.get('LOGIN_FAIL_admin'), null, 'rate-limit lock cleared');
  ['MPOS_RESET_ENABLE', 'MPOS_RESET_USERNAME', 'MPOS_RESET_PASSWORD'].forEach(k => eq(props.getProperty(k), null, k + ' cleared after success'));
  const login = api('LOGIN', { username: 'admin', password: 'Brand#New2026' }); ok(login && (login.Token || (login.user && login.user.Token)), 'can log in with the new password');
  eq(api('LOGIN', { username: 'admin', password: adminPw }).status, 'error', 'old password no longer works');
  // restore the original password so later tests keep working
  props.setProperty('MPOS_RESET_ENABLE', 'true'); props.setProperty('MPOS_RESET_USERNAME', 'admin'); props.setProperty('MPOS_RESET_PASSWORD', adminPw); run();
  const again = api('LOGIN', { username: 'admin', password: adminPw }); ok(again && (again.Token || (again.user && again.user.Token)), 'original password restored'); admin = again.Token ? again : again.user;
});
t('import channels: blank ID auto-numbers after the highest CH-nn; explicit IDs kept; dup ID skipped; duplicate name warned', () => {
  const restore = importSnap(['Channels']); const ch = sheets.Channels.rows[0], before = sheets.Channels.rows.length;
  const ids = sheets.Channels.rows.slice(1).map(r => String(r[ch.indexOf('Channel ID')]));
  const maxN = Math.max(0, ...ids.map(v => { const m = /^CH-(\d+)$/.exec(v); return m ? parseInt(m[1], 10) : 0; }));
  const exName = sheets.Channels.rows[1][ch.indexOf('Channel Name')], exId = sheets.Channels.rows[1][ch.indexOf('Channel ID')];
  const pad = n => String(n).padStart(2, '0');
  try {
    const r = unwrap(imp('Channels', [
      { 'Channel ID': '', 'Channel Name': 'Imp One', Description: 'd1' },
      { 'Channel ID': '', 'Channel Name': '' },
      { 'Channel Name': 'Imp Two' },
      { 'Channel ID': 'CUSTOM-9', 'Channel Name': 'Imp Custom' },
      { 'Channel ID': exId, 'Channel Name': 'dup id' },
      { 'Channel ID': '', 'Channel Name': exName }
    ], false));
    eq([r.created, r.skippedCount, r.errorCount, r.warningCount], [4, 1, 1, 1], JSON.stringify([r.errors, r.warnings]));
    const added = sheets.Channels.rows.slice(before).map(x => x[ch.indexOf('Channel ID')]);
    eq(added, ['CH-' + pad(maxN + 1), 'CH-' + pad(maxN + 2), 'CUSTOM-9', 'CH-' + pad(maxN + 3)]);
  } finally { restore(); }
});
t('import members: roles/branches validated; passwords hashed (login works); blank => random shown once only on real run; hashes pass through; never logged', () => {
  const restore = importSnap(['Members']); const mh = sheets.Members.rows[0], before = sheets.Members.rows.length;
  const branch = sheets.Branches.rows[1][sheets.Branches.rows[0].indexOf('Branch Code')];
  const knownHash = ctx.hashPassword_('Known-Pass-1');
  const rows = [
    { Username: 'imp.sales', Password: 'Secret-123', Role: 'sales', Name: 'Imp Sales', 'Branch Code': branch, 'Accessible Menus': 'pos, orders' },
    { Username: 'imp.mgr', Password: '', Role: 'Manager', Name: 'Imp Mgr', 'Branch Code': 'ALL' },
    { Username: 'imp.admin', Password: knownHash, Role: 'Admin', Name: 'Imp Admin', 'Branch Code': '', 'Accessible Menus': '*' },
    { Username: 'IMP.SALES', Role: 'Sales', Name: 'case dup', 'Branch Code': branch },
    { Username: 'admin', Role: 'Sales', Name: 'dup existing', 'Branch Code': branch },
    { Username: 'imp.badrole', Role: 'Owner', Name: 'x', 'Branch Code': branch },
    { Username: 'imp.nobranch', Role: 'Sales', Name: 'x' },
    { Username: 'imp.ghostbranch', Role: 'Sales', Name: 'x', 'Branch Code': 'NOPE-999' },
    { Username: 'imp.shortpw', Password: 'abc', Role: 'Sales', Name: 'x', 'Branch Code': branch },
    { Username: 'bad name!', Role: 'Sales', Name: 'x', 'Branch Code': branch },
    { Username: 'imp.badmenu', Role: 'Sales', Name: 'x', 'Branch Code': branch, 'Accessible Menus': 'pos;<script>' },
    { Username: 'imp.noname', Role: 'Sales', Name: '', 'Branch Code': branch }
  ];
  try {
    const dry = unwrap(imp('Members', rows, true));
    eq([dry.created, dry.skippedCount, dry.errorCount, dry.generatedCount], [3, 2, 7, 1], JSON.stringify([dry.errors, dry.skipped]));
    ok(dry.generatedPasswords === undefined && !JSON.stringify(dry).includes('Secret-123'), 'dryRun must not generate or echo passwords');
    ok(dry.warnings.some(w => /Admin/.test(w.reason)) && dry.warnings.some(w => /ALL/.test(w.reason)), 'admin / ALL warnings');
    eq(sheets.Members.rows.length, before, 'dryRun must not write');
    const real = unwrap(imp('Members', rows, false));
    eq([real.created, real.errorCount], [3, 7]);
    eq(real.generatedPasswords.length, 1); eq(real.generatedPasswords[0].username, 'imp.mgr'); eq(real.generatedPasswords[0].password.length, 16);
    const row = (u) => { const r = sheets.Members.rows.find(x => x[mh.indexOf('Username')] === u); const o = {}; mh.forEach((h, i) => { o[h] = r[i]; }); return o; };
    const s1 = row('imp.sales'), m1 = row('imp.mgr'), a1 = row('imp.admin');
    eq([s1.Role, s1['Accessible Menus'], s1['Branch Code']], ['Sales', 'pos,orders', branch]);
    eq([m1.Role, a1['Branch Code'], a1.Password], ['Manager', 'ALL', knownHash], 'blank branch => ALL for Admin; given hash kept');
    ok(ctx.PW_V2_RE_.test(s1.Password) && s1.Password !== 'Secret-123', 'plain password stored hashed');
    ok(api('LOGIN', { username: 'imp.sales', password: 'Secret-123' }).status !== 'error', 'imported password logs in');
    ok(api('LOGIN', { username: 'imp.mgr', password: real.generatedPasswords[0].password }).status !== 'error', 'generated password logs in');
    ok(api('LOGIN', { username: 'imp.admin', password: 'Known-Pass-1' }).status !== 'error', 'hash-imported password logs in');
    const log = JSON.stringify(sheets.AuditLog.rows);
    ok(!log.includes('Secret-123') && !log.includes(real.generatedPasswords[0].password), 'no password in AuditLog');
    ok(!JSON.stringify(unwrap(api('GET_ALL_DATA', {}, admin)).members).includes('Password'), 'members payload still strips Password');
    ok(unwrap(imp('Members', rows, false)).generatedPasswords === undefined, 're-import generates nothing');
  } finally { restore(); }
});
// ----- NEWS (ข่าวสาร) -----
const newsSnap = () => { const had = { News: !!sheets.News, NewsCategories: !!sheets.NewsCategories }; return () => { Object.keys(had).forEach(n => { if (!had[n]) delete sheets[n]; }); cache.removeAll && cache.removeAll(); }; };
const newsLoad = () => unwrap(api('NEWS_LIST', {}, admin)).data;
t('news: every action is Admin-only; NEWS_LIST auto-creates both sheets with the fixed headers', () => {
  const restore = newsSnap();
  try {
    ['NEWS_LIST', 'NEWS_SAVE', 'NEWS_DELETE', 'NEWS_SET_SEQ', 'NEWS_CAT_SAVE', 'NEWS_CAT_DELETE'].forEach(a => eq(api(a, { ids: ['x'], id: 'x', seq: 1, name: 'n', title: 't' }, sales).status, 'error', a));
    ok(!sheets.News, 'sales must not create the sheets');
    const d = newsLoad();
    eq([d.news.length, d.categories.length], [0, 0]);
    eq(sheets.News.rows[0], ctx.NEWS_HEADERS_); eq(sheets.NewsCategories.rows[0], ctx.NEWS_CAT_HEADERS_);
  } finally { restore(); }
});
t('news: categories — name required/unique (case-insensitive), rename cascades to news, delete blocked while in use', () => {
  const restore = newsSnap();
  try {
    newsLoad();
    eq(api('NEWS_CAT_SAVE', { name: '  ' }, admin).status, 'error');
    const a = unwrap(api('NEWS_CAT_SAVE', { name: 'SAMSUNG' }, admin));
    eq(api('NEWS_CAT_SAVE', { name: 'samsung' }, admin).status, 'error', 'dup name');
    unwrap(api('NEWS_CAT_SAVE', { name: 'We are family' }, admin));
    const n = unwrap(api('NEWS_SAVE', { category: 'SAMSUNG', title: 'ข่าวหนึ่ง' }, admin));
    const del = api('NEWS_CAT_DELETE', { ids: [a.id] }, admin);
    ok(del.status === 'error' && /SAMSUNG/.test(del.message), 'in-use category must not be deleted: ' + JSON.stringify(del));
    unwrap(api('NEWS_CAT_SAVE', { id: a.id, name: 'SAMSUNG GALAXY', status: 'Active' }, admin));
    eq(newsLoad().news[0].category, 'SAMSUNG GALAXY', 'rename cascades');
    unwrap(api('NEWS_DELETE', { ids: [n.id] }, admin));
    eq(unwrap(api('NEWS_CAT_DELETE', { ids: [a.id] }, admin)).deleted, 1);
    eq(newsLoad().categories.map(c => c.name), ['We are family']);
  } finally { restore(); }
});
t('status wording: NewsCategories + AutoPromotions store เปิด/ปิด; old Active/Inactive still read and are migrated', () => {
  const restore = newsSnap();
  try {
    const c1 = unwrap(api('NEWS_CAT_SAVE', { name: 'สถานะ-ทดสอบ' }, admin));
    eq(newsLoad().categories.filter(c => c.id === c1.id)[0].status, 'เปิด', 'default is เปิด');
    unwrap(api('NEWS_CAT_SAVE', { id: c1.id, name: 'สถานะ-ทดสอบ', status: 'ปิด' }, admin));
    eq(sheets.NewsCategories.rows.filter(r => r[0] === c1.id)[0][2], 'ปิด', 'stored as ปิด');
    unwrap(api('NEWS_CAT_SAVE', { id: c1.id, name: 'สถานะ-ทดสอบ', status: 'Active' }, admin));
    eq(sheets.NewsCategories.rows.filter(r => r[0] === c1.id)[0][2], 'เปิด', 'legacy input normalised');
    eq(api('NEWS_CAT_SAVE', { id: c1.id, name: 'สถานะ-ทดสอบ', status: 'maybe' }, admin).status, 'error');
    sheets.NewsCategories.rows.filter(r => r[0] === c1.id)[0][2] = 'Inactive';
    eq(newsLoad().categories.filter(c => c.id === c1.id)[0].status, 'ปิด', 'legacy Inactive read as ปิด');
    newsLoad(); // ensureNewsSheets_ migrates
    eq(sheets.NewsCategories.rows.filter(r => r[0] === c1.id)[0][2], 'ปิด', 'legacy value migrated in sheet');
  } finally { restore(); }
  const ap = sheets.AutoPromotions, st = ap.rows[0].indexOf('Status');
  ok(ap.rows.slice(1).every(r => r[st] === 'เปิด' || r[st] === 'ปิด'), 'seed uses เปิด/ปิด: ' + JSON.stringify(ap.rows.slice(1).map(r => r[st])));
  const keep = ap.rows[1][st];
  try {
    ap.rows[1][st] = 'Active'; ap.rows[2] && (ap.rows[2][st] = 'Inactive');
    const res = unwrap(api('GET_TABLE', { tableName: 'AutoPromotions' }, admin));
    eq(res.data.slice(0, 2).map(r => r.Status), ['เปิด', ap.rows[2] ? 'ปิด' : undefined].slice(0, res.data.length >= 2 ? 2 : 1));
  } finally { ap.rows[1][st] = keep; }
});
t('news: save validation — title/category required, category must exist, links http(s)/#route only, dates/seq/status checked, nothing written on failure', () => {
  const restore = newsSnap();
  try {
    newsLoad(); unwrap(api('NEWS_CAT_SAVE', { name: 'A' }, admin));
    const bad = (o, re) => { const r = api('NEWS_SAVE', Object.assign({ category: 'A', title: 'T' }, o), admin); ok(r.status === 'error' && (!re || re.test(r.message)), JSON.stringify(o) + ' => ' + JSON.stringify(r)); };
    bad({ title: '' }, /หัวข้อ/); bad({ category: '' }, /หมวดหมู่/); bad({ category: 'ZZZ' }, /ไม่พบหมวดหมู่/);
    bad({ link: 'javascript:alert(1)' }); bad({ imageUrl: 'data:image/png;base64,AAAA' }); bad({ link: 'ftp://x.y' });
    bad({ startDate: '2026-13-40' }); bad({ startDate: '2026-05-02', endDate: '2026-05-01' }, /ก่อน/);
    bad({ seq: -1 }); bad({ seq: 1.5 }); bad({ seq: 10000 }); bad({ status: 'Deleted' });
    bad({ title: 'x'.repeat(151) }); bad({ detail: 'x'.repeat(5001) });
    eq(newsLoad().news.length, 0, 'failed saves must not write');
    unwrap(api('NEWS_SAVE', { category: 'A', title: 'ok', link: '#pos', imageUrl: 'https://x.y/a.png' }, admin));
    eq(newsLoad().news.length, 1);
  } finally { restore(); }
});
t('news: create/edit/seq/order; formula text neutralised; creator+updater recorded; dates stored as text; audit has no body text', () => {
  const restore = newsSnap();
  try {
    newsLoad(); unwrap(api('NEWS_CAT_SAVE', { name: 'A' }, admin));
    const a = unwrap(api('NEWS_SAVE', { category: 'A', title: '=HYPERLINK("x")', detail: '+evil', seq: 5, startDate: '2026-01-01', endDate: '2099-12-31' }, admin));
    const b = unwrap(api('NEWS_SAVE', { category: 'A', title: 'B', seq: 1 }, admin));
    let list = newsLoad().news;
    eq(list.map(n => n.id), [b.id, a.id], 'ordered by Seq asc');
    ok(String(sheets.News.rows[1][2]).startsWith("'=") && String(sheets.News.rows[1][3]).startsWith("'+"), 'formula guard: ' + sheets.News.rows[1].slice(2, 4));
    eq([list[1].createdBy, list[1].updatedBy], ['admin', ''], 'created by admin, not yet updated');
    unwrap(api('NEWS_SET_SEQ', { id: a.id, seq: 0 }, admin));
    eq(newsLoad().news.map(n => n.id), [a.id, b.id], 'seq edit re-orders');
    eq(api('NEWS_SET_SEQ', { id: a.id, seq: 'abc' }, admin).status, 'error');
    eq(api('NEWS_SET_SEQ', { id: 'ghost', seq: 1 }, admin).status, 'error');
    unwrap(api('NEWS_SAVE', { id: b.id, category: 'A', title: 'B2', seq: 1, status: 'Inactive' }, admin));
    list = newsLoad().news; const b2 = list.find(n => n.id === b.id);
    eq([b2.title, b2.status, b2.updatedBy], ['B2', 'ปิด', 'admin']);
    ok(typeof sheets.News.rows[1][8] === 'string', 'start date stored as text');
    eq(api('NEWS_SAVE', { id: 'ghost', category: 'A', title: 'x' }, admin).status, 'error', 'unknown id must not create');
    ok(!JSON.stringify(sheets.AuditLog.rows).includes('+evil'), 'detail text not copied into AuditLog');
  } finally { restore(); }
});
t('news: storefront (GET_ALL_DATA) gets only Active + in-window news, without creator/audit fields; bulk delete works and is capped', () => {
  const restore = newsSnap();
  try {
    newsLoad(); unwrap(api('NEWS_CAT_SAVE', { name: 'A' }, admin));
    const mk = (o) => unwrap(api('NEWS_SAVE', Object.assign({ category: 'A', title: 'n' }, o), admin)).id;
    const live = mk({ title: 'live', seq: 2 }), live2 = mk({ title: 'live-first', seq: 1 });
    mk({ title: 'off', status: 'Inactive' }); mk({ title: 'future', startDate: '2099-01-01' }); mk({ title: 'old', endDate: '2000-01-01' });
    const pub = unwrap(api('GET_ALL_DATA', {}, sales)).news;
    eq(pub.map(n => n.title), ['live-first', 'live']);
    ok(pub.every(n => !('createdBy' in n) && !('updatedBy' in n) && !('status' in n)), 'no internal fields');
    eq(unwrap(api('NEWS_DELETE', { ids: [live, live2, 'ghost'] }, admin)).deleted, 2);
    eq(unwrap(api('GET_ALL_DATA', {}, sales)).news.length, 0);
    eq(api('NEWS_DELETE', { ids: [] }, admin).status, 'error');
    eq(api('NEWS_DELETE', { ids: Array.from({ length: 201 }, (_, i) => 'x' + i) }, admin).status, 'error', 'cap');
  } finally { restore(); }
});
t('import: empty / >1000 rows rejected; malformed payload never throws', () => {
  eq(api('IMPORT_PRODUCTS', { rows: [] }, admin).status, 'error');
  eq(api('IMPORT_PRODUCTS', {}, admin).status, 'error');
  const many = Array.from({ length: 1001 }, (_, i) => ({ SKU: 'X' + i, Model: 'X', Stock: '1' }));
  const r = api('IMPORT_PRODUCTS', { rows: many, dryRun: true }, admin);
  ok(r.status === 'error' && /1000/.test(r.message), JSON.stringify(r).slice(0, 160));
  const odd = unwrap(api('IMPORT_PRODUCTS', { rows: [null, 5, 'x', {}, { SKU: { a: 1 }, Model: ['m'] }], dryRun: true }, admin));
  eq([odd.created, odd.errorCount], [0, 5]);
});
t('popular: no Orders sheet data => empty list, never throws', () => { const o = sheets.Orders.rows.splice(1); cache.remove('POPULAR_MODELS_V1'); try { eq(ctx.getPopularModels_(ss, new Date()), []); } finally { sheets.Orders.rows.push(...o); cache.remove('POPULAR_MODELS_V1'); } });
let invId;
t('SAVE_INVOICE', () => { const r = api('SAVE_INVOICE', { data: { invoiceNo: 'INV-T1', invoiceDate: '=1+1', customerName: 'x', itemsJson: JSON.stringify([{ desc: 'ของ', qty: 1, price: 100 }]) } }, sales); eq(r.status, 'success', JSON.stringify(r)); invId = r.invoiceId || r.id; });
t('SAVE_INVOICE Invoice Date formula-injection sanitized', () => { const row = sheets.Invoices.rows[sheets.Invoices.rows.length - 1]; ok(!row.some(v => v === '=1+1'), 'raw formula stored: ' + JSON.stringify(row)); });
t('SAVE_INVOICE empty items rejected', () => eq(api('SAVE_INVOICE', { data: { invoiceNo: 'INV-T2', itemsJson: '[]' } }, sales).status, 'error'));
t('GET_INVOICES admin sees it', () => { const g = api('GET_INVOICES', {}, admin); const list = g.data || g; ok(Array.isArray(list) && list.length >= 1, JSON.stringify(g).slice(0, 150)); });
t('APPROVE_INVOICE by Sales blocked', () => { let blocked = false; try { const r = api('APPROVE_INVOICE', { invoiceId: invId || 'x' }, sales); blocked = r.status === 'error'; } catch (e) { blocked = true; } ok(blocked); });
t('APPROVE_INVOICE by admin', () => { const r = api('APPROVE_INVOICE', { invoiceId: invId }, admin); ok(r.status !== 'error', JSON.stringify(r)); });
t('DELETE_INVOICE', () => { const r = api('DELETE_INVOICE', { invoiceId: invId }, admin); ok(r.status !== 'error', JSON.stringify(r)); });
t('CLEAR_CACHE admin', () => { const r = api('CLEAR_CACHE', {}, admin); ok(r && r.status !== 'error', JSON.stringify(r)); });
t('EXPORT_BACKUP admin only and returns all sheets', () => {
  eq(api('EXPORT_BACKUP', {}, sales).status, 'error');
  const res = unwrap(api('EXPORT_BACKUP', {}, admin));
  ok(res.backup && res.backup.exportedAt && res.backup.sheets, 'backup object present');
  ['Products', 'Orders', 'Members', 'Settings', 'Target'].forEach(n => ok(Array.isArray(res.backup.sheets[n]), 'sheet ' + n));
});
t('SEND_WEBHOOK_SUMMARY admin only and sends test/daily summary', () => {
  eq(api('SEND_WEBHOOK_SUMMARY', { mode: 'test' }, sales).status, 'error');
  unwrap(api('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings: { WebhookUrl: '' } }, admin));
  eq(api('SEND_WEBHOOK_SUMMARY', { mode: 'test' }, admin).status, 'error');
  const prevFetch = ctx.UrlFetchApp && ctx.UrlFetchApp.fetch;
  if (!ctx.UrlFetchApp) ctx.UrlFetchApp = {};
  ctx.UrlFetchApp.fetch = () => ({ getResponseCode: () => 200, getContentText: () => '{}' });
  try {
    unwrap(api('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings: { WebhookUrl: 'https://hooks.example.test/webhook' } }, admin));
    const tRes = unwrap(api('SEND_WEBHOOK_SUMMARY', { mode: 'test' }, admin));
    eq(tRes.mode, 'test');
    const dRes = unwrap(api('SEND_WEBHOOK_SUMMARY', { mode: 'daily' }, admin));
    eq(dRes.mode, 'daily');
    ok(dRes.summary && typeof dRes.summary.orderCount === 'number' && typeof dRes.summary.lowStockCount === 'number');
  } finally {
    if (prevFetch) ctx.UrlFetchApp.fetch = prevFetch; else delete ctx.UrlFetchApp.fetch;
    unwrap(api('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings: { WebhookUrl: '' } }, admin));
  }
});
t('BULK_UPDATE_PRODUCTS applies the exact payload the quick-edit modal sends (SKU/Price/Stock Qty) and the API-style keys', () => {
  const ph = sheets.Products.rows[0], row = sheets.Products.rows[1], sku = row[ph.indexOf('SKU')], si = ph.indexOf('Stock'), pi = ph.indexOf('Price'), oldStock = row[si], oldPrice = row[pi];
  try {
    const a = unwrap(api('BULK_UPDATE_PRODUCTS', { updates: [{ SKU: sku, Price: 1234, 'Original Price': '', 'Stock Qty': 77, Status: 'เปิด' }] }, admin));
    eq([a.updatedCount, row[si], row[pi]], [1, 77, 1234], 'client-shaped payload must change the sheet');
    const b = unwrap(api('BULK_UPDATE_PRODUCTS', { updates: [{ sku: sku, price: 1500, stock: 55 }] }, admin));
    eq([b.updatedCount, row[si], row[pi]], [1, 55, 1500], 'API-shaped payload still works');
    eq(unwrap(api('BULK_UPDATE_PRODUCTS', { updates: [{ SKU: 'NO-SUCH', Price: 1 }, null, 7] }, admin)).updatedCount, 0);
  } finally { row[si] = oldStock; row[pi] = oldPrice; cache.remove('TABLE_Products'); }
});
t('BULK_UPDATE_PRODUCTS "Stock Add" adds to the live stock, never below 0, ignores 0/garbage', () => {
  const ph = sheets.Products.rows[0], row = sheets.Products.rows[1], sku = row[ph.indexOf('SKU')], si = ph.indexOf('Stock'), old = row[si];
  try {
    row[si] = 10;
    unwrap(api('BULK_UPDATE_PRODUCTS', { updates: [{ SKU: sku, 'Stock Add': 25 }] }, admin)); eq(row[si], 35, '+25');
    unwrap(api('BULK_UPDATE_PRODUCTS', { updates: [{ SKU: sku, 'Stock Add': '5' }] }, admin)); eq(row[si], 40, 'string number');
    unwrap(api('BULK_UPDATE_PRODUCTS', { updates: [{ SKU: sku, 'Stock Add': 0 }, { SKU: sku, 'Stock Add': 'abc' }] }, admin)); eq(row[si], 40, 'zero/garbage ignored');
    unwrap(api('BULK_UPDATE_PRODUCTS', { updates: [{ SKU: sku, 'Stock Add': -100 }] }, admin)); eq(row[si], 0, 'floor at 0');
  } finally { row[si] = old; cache.remove('TABLE_Products'); }
});
t('BULK_UPDATE_PRODUCTS admin', () => { const r = api('BULK_UPDATE_PRODUCTS', { updates: [{ SKU: 'SKU-S24U', Stock: 77 }], rows: [{ SKU: 'SKU-S24U', Stock: 77 }] }, admin); ok(r && typeof r === 'object', JSON.stringify(r).slice(0, 150)); });
console.log('== SET_ORDER_STATUS');
{
  const place = () => { const r = api('CHECKOUT', co({ clientRequestId: 'SOS-' + Math.random() }), sales); eq(r.status, 'success', JSON.stringify(r)); return r.orderId; };
  const statusOf = (id) => [...new Set(tbl('Orders').filter(x => x.OrderID === id).map(x => x['Order Status']))].join(',');
  let a, b;
  t('SET_ORDER_STATUS: Sales cannot set a status outside Paid/Delivered/Cancelled', () => { a = place(); b = place(); const r = api('SET_ORDER_STATUS', { orderIds: [a], status: 'Confirmed' }, sales); eq(r.status, 'error', JSON.stringify(r)); eq(statusOf(a), 'Pending'); });
  t('SET_ORDER_STATUS: Sales sets Paid / Delivered / Cancelled on own branch; cancelled is locked; other branch = not found', () => {
    const c = place(), s0 = stockOf('SKU-S24U');
    eq(api('SET_ORDER_STATUS', { orderIds: [c], status: 'Paid' }, sales).updated.join(), c); eq(statusOf(c), 'Paid');
    eq(api('SET_ORDER_STATUS', { orderIds: [c], status: 'Delivered' }, sales).updated.join(), c); eq(statusOf(c), 'Delivered');
    eq(api('SET_ORDER_STATUS', { orderIds: [c], status: 'Cancelled' }, sales).updated.join(), c); eq(statusOf(c), 'Cancelled'); eq(stockOf('SKU-S24U'), s0 + 1);
    const r = api('SET_ORDER_STATUS', { orderIds: [c], status: 'Paid' }, sales); eq(r.failed.length, 1, JSON.stringify(r)); ok(/ยกเลิกแล้ว/.test(r.failed[0].message), r.failed[0].message); eq(statusOf(c), 'Cancelled');
    eq(api('UPDATE_FULL_ORDER', { data: { _rowIndex: 2, 'Order Status': 'Paid' } }, sales).status, 'error', 'full edit still blocked for Sales');
    const oh = sheets.Orders.rows[0], bi = oh.indexOf('Branch Code'), rows = sheets.Orders.rows.filter(x => x[oh.indexOf('OrderID')] === b), old = rows.map(x => x[bi]);
    try { rows.forEach(x => { x[bi] = 'OTHER'; }); const r2 = api('SET_ORDER_STATUS', { orderIds: [b], status: 'Paid' }, sales); eq(r2.failed.length, 1, JSON.stringify(r2)); eq(statusOf(b), 'Pending'); }
    finally { rows.forEach((x, i) => { x[bi] = old[i]; }); }
    eq(api('SET_ORDER_STATUS', { orderIds: [c], status: 'Pending' }, admin).updated.join(), c, 'Admin can still restore');
    const mgrSave = api('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: { Username: 'mgr.lock', Password: 'Pass1234!', Role: 'Manager', Name: 'ผู้จัดการ', 'Branch Code': 'ALL', 'Accessible Menus': '*' } }, admin); ok(mgrSave.status !== 'error', JSON.stringify(mgrSave));
    const ml = api('LOGIN', { username: 'mgr.lock', password: 'Pass1234!' }), mgr = ml.Token ? ml : ml.user; ok(mgr && mgr.Token, JSON.stringify(ml).slice(0, 150));
    eq(api('SET_ORDER_STATUS', { orderIds: [c], status: 'Cancelled' }, mgr).updated.join(), c, 'Manager can cancel');
    const rm = api('SET_ORDER_STATUS', { orderIds: [c], status: 'Pending' }, mgr); eq(rm.failed.length, 1, 'Manager cannot restore: ' + JSON.stringify(rm)); eq(statusOf(c), 'Cancelled');
    const oh2 = sheets.Orders.rows[0], ri = sheets.Orders.rows.findIndex(x => x[oh2.indexOf('OrderID')] === c) + 1;
    eq(api('UPDATE_FULL_ORDER', { data: { _rowIndex: ri, 'Order Status': 'Paid' } }, mgr).status, 'error', 'Manager full edit cannot restore either'); eq(statusOf(c), 'Cancelled');
    eq(api('SET_ORDER_STATUS', { orderIds: [c], status: 'Pending' }, admin).updated.join(), c, 'Admin restores again');
  });
  t('SET_ORDER_STATUS: Admin changes several orders by OrderID, every row of each order, history logged', () => {
    const r = api('SET_ORDER_STATUS', { orderIds: [a, b, a], status: 'Confirmed' }, admin);
    eq(r.status, 'success', JSON.stringify(r)); eq(r.updated.length, 2, JSON.stringify(r)); eq(r.failed.length, 0);
    eq(statusOf(a), 'Confirmed'); eq(statusOf(b), 'Confirmed');
    const log = sheets.OrderStatusLog.rows.filter(x => x[0] === a); ok(log.some(x => x[2] === 'Pending' && x[3] === 'Confirmed'), 'status log row missing: ' + JSON.stringify(log));
  });
  t('SET_ORDER_STATUS: same status = unchanged, unknown order = failed, the rest still updated', () => {
    const r = api('SET_ORDER_STATUS', { orderIds: [a, 'ORD-NOPE-1'], status: 'Confirmed' }, admin);
    eq(r.status, 'success', JSON.stringify(r)); eq(r.unchanged.join(), a); eq(r.failed.length, 1); eq(r.failed[0].orderId, 'ORD-NOPE-1'); eq(r.updated.length, 0);
  });
  t('SET_ORDER_STATUS: cancelling returns stock, un-cancelling takes it again', () => {
    const s0 = stockOf('SKU-S24U');
    eq(api('SET_ORDER_STATUS', { orderIds: [a], status: 'Cancelled' }, admin).updated.join(), a); eq(stockOf('SKU-S24U'), s0 + 1); eq(statusOf(a), 'Cancelled');
    eq(api('SET_ORDER_STATUS', { orderIds: [a], status: 'Pending' }, admin).updated.join(), a); eq(stockOf('SKU-S24U'), s0);
  });
  t('SET_ORDER_STATUS: invalid status / bad id / empty list / over the limit rejected, nothing written', () => {
    const r1 = api('SET_ORDER_STATUS', { orderIds: [b], status: '=HYPERLINK("x")' }, admin); ok(r1.status === 'error' || (r1.failed && r1.failed.length === 1), JSON.stringify(r1)); eq(statusOf(b), 'Confirmed');
    eq(api('SET_ORDER_STATUS', { orderIds: ['bad id!'], status: 'Paid' }, admin).status, 'error');
    eq(api('SET_ORDER_STATUS', { orderIds: [], status: 'Paid' }, admin).status, 'error');
    eq(api('SET_ORDER_STATUS', { orderIds: [b], status: '' }, admin).status, 'error');
    eq(api('SET_ORDER_STATUS', { orderIds: Array.from({ length: 51 }, (_, i) => 'ORD-X-' + i), status: 'Paid' }, admin).status, 'error');
    eq(statusOf(b), 'Confirmed');
  });
}
console.log('== SAVE_RECORD field rules (Members branch)');
const mem = (d) => api('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: Object.assign({ Password: 'Pass1234!', Name: 'ทดสอบ', 'Accessible Menus': '' }, d) }, admin);
t('Members: unknown branch / blank branch for Sales / bad role rejected, nothing written', () => {
  const n = tbl('Members').length;
  ok(/ไม่พบสาขา/.test(mem({ Username: 'rule.a', Role: 'Sales', 'Branch Code': 'NO-SUCH' }).message), 'unknown branch');
  ok(/เลือกสาขา/.test(mem({ Username: 'rule.b', Role: 'Sales', 'Branch Code': '' }).message), 'blank branch');
  ok(/บทบาท/.test(mem({ Username: 'rule.c', Role: 'Boss', 'Branch Code': 'B01' }).message), 'bad role');
  eq(tbl('Members').length, n);
});
t('Members: Admin with a blank branch is stored as ALL; ALL and a real branch accepted', () => {
  eq(mem({ Username: 'rule.d', Role: 'Admin', 'Branch Code': '' }).status, 'success');
  eq(tbl('Members').find(x => x.Username === 'rule.d')['Branch Code'], 'ALL');
  eq(mem({ Username: 'rule.e', Role: 'Manager', 'Branch Code': 'ALL' }).status, 'success');
  eq(mem({ Username: 'rule.f', Role: 'Sales', 'Branch Code': 'B01' }).status, 'success');
});
t('Members: a stored branch that no longer exists does not block editing other fields, but changing to another unknown one does', () => {
  const sh = sheets.Members, h = sh.rows[0], bi = h.indexOf('Branch Code'), ri = sh.rows.findIndex(r => r[0] === 'rule.f');
  sh.rows[ri][bi] = 'GONE-01';
  const row = tbl('Members').find(x => x.Username === 'rule.f');
  eq(api('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: Object.assign({}, row, { Password: '', Name: 'เปลี่ยนชื่อ' }) }, admin).status, 'success');
  const after = tbl('Members').find(x => x.Username === 'rule.f'); eq(after.Name, 'เปลี่ยนชื่อ'); eq(after['Branch Code'], 'GONE-01');
  eq(api('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: Object.assign({}, after, { Password: '', 'Branch Code': 'GONE-02' }) }, admin).status, 'error');
});
t('unknown action rejected', () => eq(api('NOPE', {}, admin).status, 'error'));

console.log('== CHECKOUT WRITE ORDER / UPLOAD TYPE / AUDIT TEXT / CACHE');
// makes every setValues on that sheet throw while fn runs (a write that fails half-way through checkout)
const failWrites = (sheetName, fn) => { const sh = sheets[sheetName], orig = sh.getRange; sh.getRange = function () { const rg = orig.apply(sh, arguments); rg.setValues = () => { throw new Error('simulated write failure: ' + sheetName); }; return rg; }; try { return fn(); } finally { delete sh.getRange; } };
t('CHECKOUT: when the Orders write fails the stock goes back to what it was and nothing else is written', () => {
  const stock = stockOf('SKU-S24U'), nOrders = sheets.Orders.rows.length, nInv = sheets.InventoryLog.rows.length;
  const r = failWrites('Orders', () => api('CHECKOUT', co(), sales));
  ok(r.status === 'error' && /simulated write failure/.test(r.message), JSON.stringify(r).slice(0, 200));
  eq(stockOf('SKU-S24U'), stock, 'stock restored'); eq(sheets.Orders.rows.length, nOrders, 'no order rows'); eq(sheets.InventoryLog.rows.length, nInv, 'no inventory rows');
  const again = api('CHECKOUT', co(), sales); eq(again.status, 'success', JSON.stringify(again)); eq(stockOf('SKU-S24U'), stock - 1, 'a later checkout works normally');
});
t('CHECKOUT: an InventoryLog write failure does not fail the saved order; it is recorded in AuditLog', () => {
  const stock = stockOf('SKU-S24U'), nOrders = sheets.Orders.rows.length;
  const r = failWrites('InventoryLog', () => api('CHECKOUT', co(), sales));
  eq(r.status, 'success', JSON.stringify(r).slice(0, 200)); eq(stockOf('SKU-S24U'), stock - 1); ok(sheets.Orders.rows.length > nOrders);
  ok(sheets.AuditLog.rows.some(a => a[3] === 'CHECKOUT_WARN' && String(a[4]).includes(r.orderId)), 'no CHECKOUT_WARN row');
});
t('UPLOAD_IMAGE: only jpg/png/webp/gif, and the bytes must really be that type (svg and renamed files refused before Drive is touched)', () => {
  const b64 = a => Buffer.from(a).toString('base64');
  const pngHead = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 73, 72, 68, 82];
  const up = (mime, bytes, u) => api('UPLOAD_IMAGE', { fileName: 'a.png', mimeType: mime, base64Data: b64(bytes) }, u || admin);
  ok(/Admin only/.test(up('image/png', pngHead, sales).message));
  ['image/svg+xml', 'text/html', 'image/x-icon', 'application/pdf', ''].forEach(m => { const r = up(m, pngHead); ok(r.status === 'error' && /jpg, png, webp/.test(r.message), m + ' ' + JSON.stringify(r)); });
  const fake = up('image/png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>')); ok(fake.status === 'error' && /เนื้อไฟล์ไม่ใช่รูปภาพ/.test(fake.message), JSON.stringify(fake));
  ok(/เนื้อไฟล์ไม่ใช่รูปภาพ/.test(up('image/jpeg', pngHead).message), 'png bytes sent as jpeg');
  ok(ctx.imageBytesMatch_(pngHead.map(b => (b > 127 ? b - 256 : b)), 'image/png') && ctx.imageBytesMatch_([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 74, 70, 73, 70, 0, 1], 'image/jpeg') && ctx.imageBytesMatch_(Array.from(Buffer.from('GIF89a------')), 'image/gif') && ctx.imageBytesMatch_(Array.from(Buffer.from('RIFF1234WEBPVP8 ')), 'image/webp'));
  ok(!ctx.imageBytesMatch_(Array.from(Buffer.from('RIFF1234WAVEfmt ')), 'image/webp') && !ctx.imageBytesMatch_([0xFF, 0xD8], 'image/jpeg'));
});
t('AuditLog: text that starts with = + - @ is stored as text, not as a formula', () => {
  ctx.logAudit_('=HYPERLINK("x")', '+ACT', '@details -1'); const row = sheets.AuditLog.rows[sheets.AuditLog.rows.length - 1];
  eq(row.slice(2, 5), ["'=HYPERLINK(\"x\")", "'+ACT", "'@details -1"]);
});
t('GET_ALL_DATA no longer clears the Branches / AutoPromotions table cache on every call', () => {
  unwrap(api('GET_ALL_DATA', {}, sales)); cache.put('TABLE_Branches', cache.get('TABLE_Branches') || '[]'); cache.put('TABLE_AutoPromotions', cache.get('TABLE_AutoPromotions') || '[]');
  unwrap(api('GET_ALL_DATA', {}, sales)); unwrap(api('GET_ALL_DATA', {}, admin));
  ok(cache.get('TABLE_Branches') !== null && cache.get('TABLE_AutoPromotions') !== null, 'cache was cleared');
  cache.remove('TABLE_Branches'); cache.remove('TABLE_AutoPromotions');
});

console.log('== PASSWORD STORAGE');
t('pbkdf2Hex_ equals Node crypto.pbkdf2Sync (ASCII and Thai passwords)', () => {
  [['Pass1234!', '00112233445566778899aabbccddeeff', 1], ['Pass1234!', 'a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5', 7], ['รหัสผ่านไทย 99', 'ffffffffffffffffffffffffffffffff', 300]].forEach(c => eq(ctx.pbkdf2Hex_(c[0], c[1], c[2]), crypto.pbkdf2Sync(c[0], c[1], c[2], 32, 'sha256').toString('hex'), c.join('|')));
});
t('hashPassword_: v2 format, a fresh salt every time, verifies only the right password', () => {
  const a = ctx.hashPassword_('Same-Pass-1'), b = ctx.hashPassword_('Same-Pass-1');
  ok(ctx.PW_V2_RE_.test(a) && ctx.PW_V2_RE_.test(b) && a !== b, a);
  eq(ctx.checkPassword_('Same-Pass-1', a), { ok: true, legacy: false }); eq(ctx.checkPassword_('Same-Pass-2', a).ok, false); eq(ctx.checkPassword_('', a).ok, false);
  eq(ctx.checkPassword_('x', 'v2$999999$' + '0'.repeat(32) + '$' + '0'.repeat(64)).ok, false, 'absurd round count is refused, not computed');
  ok(ctx.looksLikePasswordHash_(a) && ctx.looksLikePasswordHash_('a'.repeat(64)) && !ctx.looksLikePasswordHash_('Same-Pass-1'));
});
t('legacy passwords (salted SHA-256, unsalted SHA-256, plain text) still log in once and are rewritten as v2; a stored hash is never accepted as the password itself', () => {
  const h = sheets.Members.rows[0], uc = h.indexOf('Username'), pc = h.indexOf('Password');
  const sha = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
  const cases = [['leg.salted', sha('Old-Salted-1' + 'Mpos2026!@#'), 'Old-Salted-1'], ['leg.plainsha', sha('Old-Unsalted-1'), 'Old-Unsalted-1'], ['leg.plain', 'plain77', 'plain77']];
  cases.forEach(c => { const row = h.map(() => ''); row[uc] = c[0]; row[pc] = c[1]; row[h.indexOf('Role')] = 'Sales'; row[h.indexOf('Name')] = c[0]; row[h.indexOf('Branch Code')] = sales['Branch Code']; sheets.Members.rows.push(row); });
  try {
    const stored = u => sheets.Members.rows.find(r => r[uc] === u)[pc];
    eq(api('LOGIN', { username: 'leg.salted', password: cases[0][1] }).status, 'error', 'pass-the-hash'); eq(stored('leg.salted'), cases[0][1], 'failed login must not rewrite');
    cases.forEach(c => {
      eq(api('LOGIN', { username: c[0], password: 'wrong-' + c[2] }).status, 'error', c[0] + ' wrong pw');
      const r = api('LOGIN', { username: c[0], password: c[2] }); eq(r.status, 'success', c[0] + ' ' + JSON.stringify(r).slice(0, 120));
      ok(ctx.PW_V2_RE_.test(stored(c[0])), c[0] + ' not upgraded: ' + stored(c[0])); ok(!('Password' in r.user));
      ok(unwrap(api('GET_ALL_DATA', {}, r.user)).products, c[0] + ' token issued at the upgrading login works');
      eq(api('LOGIN', { username: c[0], password: c[2] }).status, 'success', c[0] + ' second login (v2)');
    });
  } finally { cases.forEach(c => { const i = sheets.Members.rows.findIndex(r => r[uc] === c[0]); if (i > 0) sheets.Members.rows.splice(i, 1); cache.remove('LOGIN_FAIL_' + c[0]); }); }
});
t('tokens: one without pv (issued before this change) is rejected; Admin editing a member password ends that member session; short password refused', () => {
  const key = ctx.getSecretKey_(), b64 = b => b.toString('base64').split('+').join('-').split('/').join('_');
  const p = b64(Buffer.from(JSON.stringify({ Username: 'admin', exp: Date.now() + 60000 }))), sig = b64(crypto.createHmac('sha256', key).update(p).digest());
  ok(ctx.verifyToken_(p + '.' + sig), 'signature itself is valid'); ok(/Invalid or Expired Token/.test(api('GET_ALL_DATA', {}, { Token: p + '.' + sig }).message));
  const mk = pw => api('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: { Username: 'tok.user', Password: pw, Role: 'Sales', Name: 'Tok', 'Branch Code': sales['Branch Code'], 'Accessible Menus': 'pos' } }, admin);
  eq(mk('short7!').status, 'error', 'under 8 chars'); eq(mk('First-Pass-1').status, 'success');
  const l = api('LOGIN', { username: 'tok.user', password: 'First-Pass-1' }); eq(l.status, 'success'); ok(unwrap(api('GET_ALL_DATA', {}, l.user)).products);
  const row = tbl('Members').find(m => m.Username === 'tok.user');
  eq(api('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: { _rowIndex: row._rowIndex, Username: 'tok.user', Password: '', Role: 'Sales', Name: 'Tok 2', 'Branch Code': sales['Branch Code'], 'Accessible Menus': 'pos' } }, admin).status, 'success');
  ok(unwrap(api('GET_ALL_DATA', {}, l.user)).products, 'editing other fields (blank password) keeps the session');
  eq(api('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: { _rowIndex: row._rowIndex, Username: 'tok.user', Password: 'Second-Pass-2', Role: 'Sales', Name: 'Tok 2', 'Branch Code': sales['Branch Code'], 'Accessible Menus': 'pos' } }, admin).status, 'success');
  ok(/Invalid or Expired Token/.test(api('GET_ALL_DATA', {}, l.user).message), 'old session must end'); eq(api('LOGIN', { username: 'tok.user', password: 'Second-Pass-2' }).status, 'success');
  api('DELETE_RECORD', { tableName: 'Members', idField: 'Username', idValue: 'tok.user' }, admin);
});

console.log('== TABLE ALLOWLIST + MEMBER DIRECTORY');
t('GET_TABLE: a sheet outside the allowlist (hand-made backup copy) cannot be read by any role, Admin included', () => {
  const bk = ss.insertSheet('Members_backup'); bk.rows = sheets.Members.rows.map(r => r.slice());
  try {
    [admin, sales].forEach(u => { const r = api('GET_TABLE', { tableName: 'Members_backup' }, u); ok(r.status === 'error' && /Permission Denied/.test(r.message), JSON.stringify(r).slice(0, 160)); });
    ['constructor', '__proto__', 'toString', '', undefined].forEach(n => eq(api('GET_TABLE', { tableName: n }, admin).status, 'error', String(n)));
  } finally { delete sheets.Members_backup; }
});
t('GET_TABLE: Sales is refused the Admin tables and Target; still reads Products and its own Orders', () => {
  ['Members', 'Settings', 'AuditLog', 'OrderStatusLog', 'UI_Banners', 'News', 'NewsCategories', 'Target'].forEach(n => { const r = api('GET_TABLE', { tableName: n }, sales); ok(r.status === 'error' && /Permission Denied/.test(r.message), n + ' ' + JSON.stringify(r).slice(0, 120)); });
  ok(tbl('Products', sales).length > 0); ok(tbl('Orders', sales).every(o => o['Branch Code'] === sales['Branch Code']));
});
t('member directory: GET_ALL_DATA and the dashboard send only Name/Username/Role/Branch Code; Sales gets own branch only, Admin gets everyone', () => {
  const FIELDS = ['Branch Code', 'Name', 'Role', 'Username'];
  const total = sheets.Members.rows.length - 1; ok(total >= 3, 'members=' + total);
  const check = (list, who) => { ok(list.length > 0, who + ' empty'); list.forEach(m => eq(Object.keys(m).sort(), FIELDS, who)); };
  const aAll = unwrap(api('GET_ALL_DATA', {}, admin)).members, aDash = api('GET_ADVANCED_DASHBOARD', { refresh: true }, admin).data.members;
  check(aAll, 'admin all'); check(aDash, 'admin dash'); eq(aAll.length, total); eq(aDash.length, total);
  const sAll = unwrap(api('GET_ALL_DATA', {}, sales)).members, sDash = api('GET_ADVANCED_DASHBOARD', {}, sales).data.members; // 2nd dashboard read = from the cache the admin built
  check(sAll, 'sales all'); check(sDash, 'sales dash');
  ok(sAll.length < total && sAll.every(m => m['Branch Code'] === sales['Branch Code']), 'sales sees other branches: ' + JSON.stringify(sAll.map(m => m['Branch Code'])));
  eq(sDash.length, sAll.length); ok(sAll.some(m => m.Username === sales.Username));
});

console.log('== PUBLIC SURFACE');
// GAS: every top-level function whose name does not end in "_" can be called by anyone with google.script.run (the app is ANYONE_ANONYMOUS).
const PUBLIC_FUNCTIONS = ['apiHandler', 'doGet', 'getPublicConfig', 'include', 'resetMemberPasswordFromProperties', 'setupDatabase'];
t('only the allowed functions are callable from the page (every other top-level function ends with _)', () => {
  const found = [];
  fs.readdirSync(SRC).filter(f => /\.(js|gs)$/.test(f)).forEach(f => {
    const src = fs.readFileSync(SRC + f, 'utf8'); let m;
    const fnRe = /^(?:async\s+)?function\s*\*?\s*([A-Za-z0-9_$]+)\s*\(/gm; while ((m = fnRe.exec(src))) found.push(m[1]);
    const varRe = /^(?:var|let|const)\s+([A-Za-z0-9_$]+)\s*=\s*(?:async\s+)?(?:function\b|\(|[A-Za-z0-9_$]+\s*=>)/gm; while ((m = varRe.exec(src))) found.push(m[1]);
  });
  ok(found.length > 100, 'scan found too few functions: ' + found.length);
  eq(found.filter(n => !/_$/.test(n)).sort(), PUBLIC_FUNCTIONS);
});
t('token / secret / dashboard helpers are not reachable under their old public names', () => ['generateToken', 'getSecretKey', 'verifyToken', 'hashPassword', 'getAdvancedDashboard', 'logAudit', 'saveRecord', 'processCheckout', 'healthCheck', 'migrateDeobfuscatePII'].forEach(n => eq(typeof ctx[n], 'undefined', n)));

t('EXPORT_BACKUP + IMPORT_BACKUP: Admin only, dryRun previews without writing, restore round-trips and skips unknown sheets', () => {
  eq(api('IMPORT_BACKUP', { backup: { sheets: { Channels: [['Channel ID', 'Channel Name']] } } }, sales).status, 'error');
  const exp = unwrap(api('EXPORT_BACKUP', {}, admin));
  ok(exp.backup && exp.backup.sheets && Array.isArray(exp.backup.sheets.Channels));
  const origChannels = exp.backup.sheets.Channels.map(r => r.slice());
  const modified = { exportedAt: exp.backup.exportedAt, by: 'test', sheets: { Channels: [['Channel ID', 'Channel Name'], ['CH-99', 'Restored Channel']], UnknownSheet: [['x']] } };
  const dry = unwrap(api('IMPORT_BACKUP', { backup: modified, dryRun: true }, admin));
  eq(dry.dryRun, true); eq(dry.summary.sheets[0].name, 'Channels'); eq(dry.summary.skipped, ['UnknownSheet']);
  ok(!tbl('Channels').some(c => c['Channel ID'] === 'CH-99'), 'dryRun must not write');
  const real = unwrap(api('IMPORT_BACKUP', { backup: modified, dryRun: false }, admin));
  eq(real.restored, 1); eq(real.skipped, ['UnknownSheet']);
  ok(tbl('Channels').some(c => c['Channel ID'] === 'CH-99'), 'restored row present');
  ok(!ss.getSheetByName('UnknownSheet'), 'unknown sheet not created');
  // restore original Channels
  unwrap(api('IMPORT_BACKUP', { backup: { sheets: { Channels: origChannels } }, dryRun: false }, admin));
});

t('Target SAVE_RECORD + DELETE_RECORD: Admin adds/edits/deletes Target, validates goal >= 0, sanitizes Area', () => {
  eq(api('SAVE_RECORD', { tableName: 'Target', idField: 'Area', data: { Area: '', 'เป้า': 10 } }, admin).status, 'error');
  eq(api('SAVE_RECORD', { tableName: 'Target', idField: 'Area', data: { Area: 'NORTH', 'เป้า': -5 } }, admin).status, 'error');
  const ins = unwrap(api('SAVE_RECORD', { tableName: 'Target', idField: 'Area', data: { Area: '=CMD|calc', 'เป้า': 25 } }, admin));
  const row = tbl('Target').find(r => String(r.Area).includes('CMD|calc'));
  ok(row && String(row.Area).startsWith("'="), 'formula sanitized on Target.Area');
  unwrap(api('DELETE_RECORD', { tableName: 'Target', idField: 'Area', idValue: row.Area }, admin));
  ok(!tbl('Target').some(r => r.Area === row.Area), 'Target row deleted');
});

console.log('== DATA SAFETY (2026-12-23)');
const saveBr = (data) => api('SAVE_RECORD', { tableName: 'Branches', idField: 'Branch Code', data }, admin);
const newBr = (code, ch) => unwrap(saveBr({ Channel: ch || 'Retail', 'Branch Code': code, 'Branch Name': 'n-' + code }));
const delBr = (code, extra) => api('DELETE_RECORD', Object.assign({ tableName: 'Branches', idField: 'Branch Code', idValue: code }, extra || {}), admin);
const brRow = code => tbl('Branches').find(x => x['Branch Code'] === code);
t('stale edit: a row that moved is found by its original ID, never written over another record', () => {
  ['SF1', 'SF2', 'SF3'].forEach(c => newBr(c));
  const old = brRow('SF2');
  unwrap(delBr('SF1'));
  unwrap(saveBr(Object.assign({}, old, { 'Branch Name': 'edited', _orig: { id: 'SF2', channel: 'Retail' } })));
  eq(brRow('SF2')['Branch Name'], 'edited'); eq(brRow('SF3')['Branch Name'], 'n-SF3');
  eq(tbl('Branches').filter(x => x['Branch Code'] === 'SF2').length, 1);
});
t('stale edit: editing a record someone deleted is refused and changes nothing', () => {
  const old = brRow('SF2'); unwrap(delBr('SF2'));
  const before = JSON.stringify(sheets.Branches.rows);
  [Object.assign({}, old), Object.assign({}, old, { _orig: { id: 'SF2' } }), Object.assign({}, old, { _rowIndex: 9999 })].forEach(d => { const r = saveBr(d); ok(r.status === 'error' && /รีเฟรช/.test(r.message), JSON.stringify(r)); });
  eq(JSON.stringify(sheets.Branches.rows), before);
});
t('edit may rename the ID, but not onto an ID another record uses', () => {
  newBr('SF4');
  const r = saveBr(Object.assign({}, brRow('SF3'), { 'Branch Code': 'SF4', _orig: { id: 'SF3' } })); eq(r.status, 'error', JSON.stringify(r)); ok(brRow('SF3'));
  unwrap(saveBr(Object.assign({}, brRow('SF3'), { 'Branch Code': 'SF5', _orig: { id: 'SF3' } }))); ok(brRow('SF5') && !brRow('SF3'));
  unwrap(delBr('SF4')); unwrap(delBr('SF5'));
});
t('stale edit: one branch code in two channels is told apart by its channel', () => {
  newBr('SF6'); newBr('SF7');
  const i = sheets.Branches.rows.length; sheets.Branches.rows.push(['Online', 'SF7', 'online-SF7', '', '', '', '', '']); cache.remove('TABLE_Branches');
  const online = tbl('Branches').find(x => x._rowIndex === i + 1);
  unwrap(delBr('SF6'));
  unwrap(saveBr(Object.assign({}, online, { 'Branch Name': 'edited', _orig: { id: 'SF7', channel: 'Online' } })));
  eq(tbl('Branches').filter(x => x['Branch Code'] === 'SF7').map(x => x.Channel + ':' + x['Branch Name']).sort(), ['Online:edited', 'Retail:n-SF7']);
  unwrap(delBr('SF7')); unwrap(delBr('SF7'));
});
t('UPDATE_FULL_ORDER: a row that moved is matched by OrderID + SKU, a missing one is refused', () => {
  const h = sheets.Orders.rows[0], mk = (id, sku) => { const r = h.map(() => ''); r[h.indexOf('OrderID')] = id; r[h.indexOf('SKU')] = sku; r[h.indexOf('Order Status')] = 'Pending'; r[h.indexOf('Qty')] = 1; r[h.indexOf('Unit Price')] = 0; r[h.indexOf('Row Total')] = 0; r[h.indexOf('Branch Code')] = 'B01'; return r; };
  const n = sheets.Orders.rows.length; sheets.Orders.rows.push(mk('OSF-1', 'SKU-S24U'), mk('OSF-2', 'SKU-S24U'));
  try {
    const upd = (row, orig) => api('UPDATE_FULL_ORDER', { data: { _rowIndex: row, Remark: 'x-remark', _orig: orig } }, admin);
    unwrap(upd(n + 1, { id: 'OSF-2', sku: 'SKU-S24U' }));
    eq([sheets.Orders.rows[n][h.indexOf('Remark')], sheets.Orders.rows[n + 1][h.indexOf('Remark')]], ['', 'x-remark']);
    const r = upd(n + 1, { id: 'OSF-GONE', sku: 'SKU-S24U' }); ok(r.status === 'error' && /รีเฟรช/.test(r.message), JSON.stringify(r));
  } finally { sheets.Orders.rows.length = n; }
});
t('SAVE_RECORD / DELETE_RECORD: log sheets, Settings and unknown sheets are refused, even for Admin', () => {
  ['AuditLog', 'InventoryLog', 'OrderStatusLog', 'Settings', 'UI_Banners', 'News', 'Invoices', '__proto__', 'constructor', ''].forEach(n => {
    const before = sheets[n] && Object.prototype.hasOwnProperty.call(sheets, n) ? sheets[n].rows.length : null;
    eq(api('SAVE_RECORD', { tableName: n, idField: 'Log ID', data: { 'Log ID': 'FAKE', Key: 'FAKE' } }, admin).status, 'error', 'save ' + n);
    const id = before > 1 ? sheets[n].rows[1][0] : 'x';
    eq(api('DELETE_RECORD', { tableName: n, idField: 'Log ID', idValue: id }, admin).status, 'error', 'delete ' + n);
    if (before !== null) eq(sheets[n].rows.length, before, n + ' unchanged');
  });
});
t('DELETE_RECORD takes the ID column from the server, not from the caller', () => {
  newBr('SF8'); const n = sheets.Branches.rows.length;
  eq(api('DELETE_RECORD', { tableName: 'Branches', idField: 'Channel', idValue: 'Retail' }, admin).status, 'error'); eq(sheets.Branches.rows.length, n);
  unwrap(delBr('SF8'));
});
t('a branch that still has staff cannot be deleted (single or bulk); it can after they are moved', () => {
  newBr('SF9'); newBr('SF10');
  unwrap(api('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: { Username: 'sf.staff', Password: 'Pass1234!', Role: 'Sales', Name: 'x', 'Branch Code': 'SF9' } }, admin));
  const a = delBr('SF9'); ok(a.status === 'error' && /sf\.staff/.test(a.message), JSON.stringify(a));
  const b = api('DELETE_RECORDS', { tableName: 'Branches', idValues: ['SF10', 'SF9'] }, admin); ok(b.status === 'error' && /sf\.staff/.test(b.message), JSON.stringify(b)); ok(brRow('SF9') && brRow('SF10'), 'nothing deleted');
  unwrap(api('DELETE_RECORD', { tableName: 'Members', idField: 'Username', idValue: 'sf.staff' }, admin));
  eq(unwrap(api('DELETE_RECORDS', { tableName: 'Branches', idValues: ['SF10', 'SF9'] }, admin)).deleted, 2);
});
t('deleting a branch that has old orders asks first, then works once confirmed', () => {
  newBr('SF11'); const h = sheets.Orders.rows[0], n = sheets.Orders.rows.length;
  ['OSF-9', 'OSF-9', 'OSF-10'].forEach(id => { const r = h.map(() => ''); r[h.indexOf('OrderID')] = id; r[h.indexOf('Branch Code')] = 'SF11'; sheets.Orders.rows.push(r); });
  try {
    const a = delBr('SF11'); eq([a.status, a.orderCount], ['confirm', 2]); ok(brRow('SF11'));
    eq(api('DELETE_RECORDS', { tableName: 'Branches', idValues: ['SF11'] }, admin).status, 'confirm'); ok(brRow('SF11'));
    unwrap(delBr('SF11', { confirmed: true })); ok(!brRow('SF11'));
  } finally { sheets.Orders.rows.length = n; }
});
t('IMPORT_BACKUP into a missing sheet: phone / ID / code / settings cells are text, numbers stay numbers, formulas become text', () => {
  const keep = sheets.Orders, keepS = sheets.Settings, h = keep.rows[0].slice(), row = h.map(() => '');
  row[h.indexOf('OrderID')] = 'R1'; row[h.indexOf('Contact Number')] = '0812345678'; row[h.indexOf('Row Total')] = '-500'; row[h.indexOf('Remark')] = '=1+1';
  const settings = keepS.rows.map(r => r.map(String)).concat([['ContactPhone', '0899999999', '']]);
  delete sheets.Orders; delete sheets.Settings;
  try {
    unwrap(api('IMPORT_BACKUP', { backup: { sheets: { Orders: [h, row], Settings: settings } }, dryRun: false }, admin));
    const fmt = c => sheets.Orders.fmt['2:' + (h.indexOf(c) + 1)];
    ['SKU', 'Contact Number', 'ID Card_Passport', 'Booking Phone', 'Branch Code', 'Receipt No'].forEach(c => eq(fmt(c), '@', c));
    eq(fmt('Row Total'), undefined); const g = c => sheets.Orders.rows[1][h.indexOf(c)];
    eq([g('Contact Number'), g('Row Total'), g('Remark')], ['0812345678', '-500', "'=1+1"]);
    eq(sheets.Settings.fmt['2:2'], '@', 'Settings Value');
  } finally { sheets.Orders = keep; sheets.Settings = keepS; }
});

console.log('== TABLE REGISTRY (2026-12-23)');
t('every per-table rule derived from TABLES_ equals the hand-written lists it replaced', () => {
  const before = require('./tables.snapshot.json');
  const sorted = o => Object.keys(o).sort().reduce((r, k) => { r[k] = o[k]; return r; }, {});
  eq(sorted(ctx.sheetSchemas_()), sorted(before.schemas)); eq(ctx.SETUP_CORE_SHEETS_, before.setupCore);
  eq(sorted(ctx.GET_TABLE_ROLES_), sorted(before.readRoles)); eq(ctx.BACKUP_ALLOWED_SHEETS_.slice().sort(), before.backupSheets.slice().sort());
  eq(ctx.BACKUP_TEXT_COLS_.slice().sort(), before.backupTextCols.slice().sort()); eq(sorted(ctx.RECORD_TABLES_), sorted(before.recordIds));
  eq(sorted(ctx.BULK_DELETE_TABLES_), sorted(before.bulkDelete)); eq(sorted(ctx.BULK_STATUS_TABLES_), sorted(before.bulkStatus));
  eq(Object.keys(ctx.TABLES_).filter(ctx.isCachedTable_).sort(), before.cached.slice().sort());
  const imp = o => sorted(Object.keys(o).reduce((r, k) => { const d = Object.assign({}, o[k]); delete d.cache; r[k] = sorted(d); return r; }, {}));
  eq(imp(ctx.IMPORT_RECORD_TABLES_), imp(before.importTables));
  Object.keys(ctx.RECORD_TABLES_).forEach(n => eq(ctx.TABLES_[n].free, before.freeText[n], 'free text ' + n));
});
t('TABLES_ is consistent: ids / free / text columns exist in the headers, every table has readers', () => {
  Object.keys(ctx.TABLES_).forEach(n => { const d = ctx.TABLES_[n], h = ctx.tableHeaders_(d); ok(Array.isArray(h) && h.length > 1 && new Set(h).size === h.length, n + ' headers'); ok(d.read && d.read.length, n + ' read');
    [].concat(d.id || [], d.free || [], d.text || []).forEach(c => ok(h.includes(c), n + ' has no column ' + c)); if (d.edit || d.bulkDelete || d.bulkStatus || d.importCsv) ok(d.id, n + ' id'); if (d.bulkStatus) ok(h.includes('Status'), n + ' Status'); });
});
t('a branch code with staff cannot be renamed; other fields can, and so can the code once the staff are moved', () => {
  newBr('RN1');
  unwrap(api('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: { Username: 'rn.staff', Password: 'Pass1234!', Role: 'Sales', Name: 'x', 'Branch Code': 'RN1' } }, admin));
  const rename = () => saveBr(Object.assign({}, brRow('RN1'), { 'Branch Code': 'RN2', _orig: { id: 'RN1', channel: 'Retail' } }));
  const r = rename(); ok(r.status === 'error' && /rn\.staff/.test(r.message), JSON.stringify(r)); ok(brRow('RN1') && !brRow('RN2'));
  unwrap(saveBr(Object.assign({}, brRow('RN1'), { 'Branch Name': 'new name', _orig: { id: 'RN1', channel: 'Retail' } }))); eq(brRow('RN1')['Branch Name'], 'new name');
  unwrap(api('DELETE_RECORD', { tableName: 'Members', idValue: 'rn.staff' }, admin));
  unwrap(rename()); ok(brRow('RN2') && !brRow('RN1')); unwrap(delBr('RN2'));
});

console.log('== IMPORT: UPDATE EXISTING ROWS (2026-12-23)');
const snapSheets = names => { const k = names.map(n => sheets[n].rows.map(r => r.slice())); return () => names.forEach((n, i) => { sheets[n].rows.length = 0; k[i].forEach(r => sheets[n].rows.push(r)); cache.remove('TABLE_' + n); }); };
t('import products with update: only changed cells are written, blank = unchanged, stock / model never touched, preview = result', () => {
  const back = snapSheets(['Products']);
  try {
    unwrap(api('SAVE_PRODUCT_GROUP', { shared: { Model: 'UPD M', 'Marketing Model': 'UPD PHONE 5G', 'Product Group': 'UPD', Capacity: '128GB', Price: 1000, 'Original Price': 1200, Category: 'โมบาย', Status: 'เปิด', Channel: 'ALL' }, variants: [{ sku: 'UPD-1', color: 'Black', stock: 7 }, { sku: 'UPD-2', color: 'Blue', stock: 8 }] }, admin));
    const row = sku => tbl('Products').find(p => p.SKU === sku), raw = () => JSON.stringify(sheets.Products.rows);
    const rows = [{ SKU: 'UPD-1', Model: 'upd m', Price: '1,500', Color: 'Red', Stock: '99', 'Original Price': '' }, { SKU: 'UPD-2', 'Marketing Model': 'Upd Phone 5G', Price: '1000' }, { SKU: 'UPD-3', Model: 'UPD M', Color: 'Green', Stock: '3' }, { SKU: 'UPD-1', Price: '1' }];
    { const off = unwrap(api('IMPORT_PRODUCTS', { rows, dryRun: true }, admin)); eq([off.updated, off.created, off.skippedCount + off.errorCount], [0, 1, 3], 'without update nothing existing changes'); }
    const before = raw(), dry = unwrap(api('IMPORT_PRODUCTS', { rows, dryRun: true, update: true }, admin)); eq(raw(), before, 'dryRun writes nothing');
    eq([dry.created, dry.updated, dry.sameCount, dry.skippedCount, dry.errorCount, dry.stockIgnored], [1, 1, 1, 1, 0, 1], JSON.stringify(dry));
    eq(dry.changes, [{ line: 2, sku: 'UPD-1', diffs: [{ col: 'Price', from: '1000', to: '1500' }, { col: 'Color', from: 'Black', to: 'Red' }] }]);
    const real = unwrap(api('IMPORT_PRODUCTS', { rows, dryRun: false, update: true }, admin)); eq([real.created, real.updated], [1, 1]);
    const a = row('UPD-1'); eq([Number(a.Price), a.Color, Number(a.Stock), Number(a['Original Price']), a.Model], [1500, 'Red', 7, 1200, 'UPD M']); ok(/Red/i.test(a['Product Name']), a['Product Name']);
    eq(row('UPD-2')['Marketing Model'], 'UPD PHONE 5G', 'title-cased export is not a change'); eq(Number(row('UPD-3').Price), 1500, 'new SKU follows the updated model price');
    const bad = unwrap(api('IMPORT_PRODUCTS', { rows: [{ SKU: 'UPD-1', Model: 'Other' }, { SKU: 'UPD-2', Price: 'abc' }, { SKU: 'UPD-3', Status: 'maybe' }], dryRun: true, update: true }, admin)); eq([bad.errorCount, bad.updated], [3, 0]);
    const w = unwrap(api('IMPORT_PRODUCTS', { rows: [{ SKU: 'UPD-1', Category: 'แท็บเล็ต' }], dryRun: true, update: true }, admin)); eq(w.warningCount, 1, 'category differs inside one model');
    const f = unwrap(api('IMPORT_PRODUCTS', { rows: [{ SKU: 'UPD-1', 'Product Group': '=HYPERLINK(1)' }], dryRun: false, update: true }, admin)); eq(f.updated, 1); ok(sheets.Products.rows.some(r => r.includes("'=HYPERLINK(1)")), 'formula guard');
    eq(api('IMPORT_PRODUCTS', { rows, dryRun: false, update: true }, sales).status, 'error');
  } finally { back(); }
});
t('import branches / gifts with update; members never update', () => {
  const back = snapSheets(['Branches', 'GiftMappings', 'Members']);
  const upd = (table, rows, dryRun) => unwrap(api('IMPORT_RECORDS', { table, rows, update: true, dryRun: dryRun === true }, admin));
  try {
    newBr('IU1'); newBr('IU2'); sheets.Branches.rows.push(['Online', 'IU2', 'online', '', '', '', '', '']); cache.remove('TABLE_Branches');
    const r = upd('Branches', [{ 'Branch Code': 'IU1', 'Branch Name': 'ใหม่', Area: '' }, { 'Branch Code': 'IU2', Channel: 'Online', Province: 'P1' }, { 'Branch Code': 'IU2', Channel: 'Retail', Province: 'P2' }, { 'Branch Code': 'IU2', Province: 'x' }, { 'Branch Code': 'IU3', Channel: 'Retail', 'Branch Name': 'n3' }]);
    eq([r.created, r.updated, r.errorCount], [1, 3, 1], JSON.stringify(r)); eq(brRow('IU1')['Branch Name'], 'ใหม่'); eq(brRow('IU1').Channel, 'Retail');
    eq(tbl('Branches').filter(b => b['Branch Code'] === 'IU2').map(b => b.Channel + ':' + b.Province).sort(), ['Online:P1', 'Retail:P2']);
    eq(upd('Branches', [{ 'Branch Code': 'IU1', 'Branch Name': 'ใหม่' }], true).sameCount, 1);
    const id = tbl('GiftMappings')[0]['Mapping ID'], g = upd('GiftMappings', [{ 'Mapping ID': id, Status: 'ปิด' }]); eq(g.updated, 1); eq(tbl('GiftMappings')[0].Status, 'ปิด');
    eq(upd('GiftMappings', [{ 'Mapping ID': id, Status: 'zzz' }], true).errorCount, 1);
    const m = tbl('Members').find(x => x.Role === 'Sales'), pw = m.Password, mr = upd('Members', [{ Username: m.Username, Role: 'Admin', Name: 'hacked', 'Branch Code': 'ALL', Password: 'NewPass123' }]);
    eq([mr.updated, mr.skippedCount], [0, 1]); const m2 = tbl('Members').find(x => x.Username === m.Username); eq([m2.Role, m2.Password], ['Sales', pw]);
  } finally { back(); }
});
t('renaming a branch code that old orders use asks first, then works once confirmed', () => {
  newBr('RO1'); const h = sheets.Orders.rows[0], n = sheets.Orders.rows.length, r = h.map(() => ''); r[h.indexOf('OrderID')] = 'ORO-1'; r[h.indexOf('Branch Code')] = 'RO1'; sheets.Orders.rows.push(r);
  try {
    const d = Object.assign({}, brRow('RO1'), { 'Branch Code': 'RO2', _orig: { id: 'RO1', channel: 'Retail' } });
    const a = saveBr(d); eq([a.status, a.orderCount], ['confirm', 1]); ok(brRow('RO1') && !brRow('RO2'));
    unwrap(api('SAVE_RECORD', { tableName: 'Branches', idField: 'Branch Code', data: d, confirmed: true }, admin)); ok(brRow('RO2') && !brRow('RO1'));
  } finally { sheets.Orders.rows.length = n; unwrap(delBr('RO2')); }
});

console.log('== SERVER FILES (2026-12-23)');
t('server files load in any order and give the same constants (GAS does not promise an order); no name is declared twice', () => {
  const vm = require('vm'), files = require('../tools/server-files.js')();
  const run = list => { const c = vm.createContext({}); const names = Object.keys(c); list.forEach(f => { try { vm.runInContext(f.code, c, { filename: f.name }); } catch (e) { throw new Error(list[0].name + ' first: ' + f.name + ': ' + e.message); } });
    return JSON.stringify(Object.keys(c).filter(k => !names.includes(k)).sort().map(k => [k, typeof c[k] === 'function' ? 'fn' : c[k] && Object.prototype.toString.call(c[k]) === '[object RegExp]' ? String(c[k]) : c[k]])); };
  const base = run(files); ok(base.length > 10000, 'constants not collected');
  eq(run(files.slice().reverse()) === base, true, 'reverse order'); files.forEach(f => { const rest = files.filter(x => x !== f); eq(run([f].concat(rest)) === base, true, f.name + ' first'); eq(run(rest.concat([f])) === base, true, f.name + ' last'); });
  const names = files.flatMap(f => [...f.code.matchAll(/^(?:function|var|let|const)\s+([\w$]+)/gm)].map(m => m[1])); eq(names.filter((n, i) => names.indexOf(n) !== i), []);
  eq(files.filter(f => /^(let|const)\s/m.test(f.code)).map(f => f.name), [], 'top-level let/const');
});

console.log('== TIDY SHEETS (2026-12-23)');
const tidy = (dryRun, u) => api('TIDY_SHEETS', { dryRun }, u || admin);
t('every table in TABLES_ is in exactly one tab group', () => eq(ctx.SHEET_GROUPS_.reduce((a, g) => a.concat(g.tables), []).sort(), Object.keys(ctx.TABLES_).sort()));
t('blank headers are named only when both neighbours prove which column it is', () => {
  const f = (l, e) => ctx.blankHeaderFills_(l, e).map(x => x.col + x.name), E = ['A', 'B', 'C', 'D'];
  eq(f(['A', '', 'C', 'D'], E), ['2B']); eq(f(['', 'B', 'C'], E), ['1A']); eq(f(['A', '', '', 'D'], E), ['2B', '3C']); eq(f(['A', 'B', 'C', ''], E), ['4D']);
  eq(f(['A', '', 'D', 'B'], E), []); eq(f(['X', '', 'C'], E), []); eq(f(['C', '', 'A', 'B', 'D'], E), []); eq(f(['A', 'B', 'C', 'D', ''], E), []);
});
t('tidy sheets: preview writes nothing, apply orders / colours / freezes / names / protects, second run has nothing to do', () => {
  const back = snapSheets(['UI_Banners', 'Branches', 'Members']), order = Object.keys(sheets), logs = sheets.AuditLog.rows.length;
  try {
    const mine = ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('ขนาดรูป'); mine.rows.push(['note', 'x']); mine.hidden = true;
    if (!sheets.UI_Banners.rows[0].includes('Details')) throw new Error('fixture'); sheets.UI_Banners.rows[0][5] = '';
    const bh = sheets.Branches.rows[0]; const b = bh.map(() => ''); b[0] = 'Retail'; b[1] = 'DUP1'; sheets.Branches.rows.push(b, b.slice()); const b2 = b.slice(); b2[0] = 'Online'; sheets.Branches.rows.push(b2);
    const mh = sheets.Members.rows[0], m = mh.map(() => ''); m[mh.indexOf('Username')] = 'lost1'; m[mh.indexOf('Role')] = 'Sales'; m[mh.indexOf('Branch Code')] = 'NOPE'; sheets.Members.rows.push(m);
    sheets.GiftMappings._protect('SHEET', null); // the shop's own (blocking) protection must be left alone
    const snap = () => JSON.stringify(Object.keys(sheets).map(n => [n, sheets[n].rows, sheets[n].tabColor, sheets[n].frozen, (sheets[n].prot || []).length])), before = snap();
    eq(tidy(true, sales).status, 'error');
    const p = unwrap(tidy(true)); eq(snap(), before, 'preview wrote something'); ok(p.changes.some(x => x.sheet === 'UI_Banners' && /F = Details/.test(x.text)), JSON.stringify(p.changes));
    const say = p.issues.map(x => x.sheet + ':' + x.text).join('\n'); ok(/Branches:Branch Code ซ้ำ: DUP1 \(Retail\)/.test(say) && !/DUP1 \(Online\)/.test(say) && /lost1 → NOPE/.test(say) && /ขนาดรูป:/.test(say), say);
    ok(p.issues.every(x => !/Orders/.test(x.sheet)), 'false alarm on Orders: ' + say);
    const data = JSON.stringify(sheets.Products.rows) + JSON.stringify(sheets.Orders.rows);
    const r = unwrap(tidy(false)); eq([r.done, r.failed.length], [p.changes.length, 0], JSON.stringify(r.failed));
    const want = ctx.SHEET_GROUPS_.reduce((a, g) => a.concat(g.tables), []).filter(n => sheets[n]); eq(Object.keys(sheets).slice(0, want.length), want); eq(Object.keys(sheets).indexOf('ขนาดรูป') >= want.length, true); eq(sheets['ขนาดรูป'].tabColor, undefined);
    ok(sheets['ขนาดรูป'].hidden, 'a hidden tab stays hidden'); eq(sheets.UI_Banners.rows[0][5], 'Details'); eq(sheets.Orders.tabColor, '#0f2a43'); eq(sheets.Orders.frozen, 1);
    eq([sheets.AuditLog.prot[0].type, sheets.AuditLog.prot[0].warn, sheets.Orders.prot[0].type, sheets.Orders.prot[0].warn], ['SHEET', true, 'RANGE', true]);
    eq([sheets.GiftMappings.prot.length, sheets.GiftMappings.prot[0].warn], [1, false]);
    eq(JSON.stringify(sheets.Products.rows) + JSON.stringify(sheets.Orders.rows), data, 'row data must not change');
    ok(sheets.AuditLog.rows.slice(logs).some(x => x.includes('TIDY_SHEETS'))); eq(unwrap(tidy(true)).changes, []);
    sheets.Orders.rows[0].splice(0, 2, sheets.Orders.rows[0][1], sheets.Orders.rows[0][0]); const w = unwrap(tidy(true)); sheets.Orders.rows[0].splice(0, 2, sheets.Orders.rows[0][1], sheets.Orders.rows[0][0]); ok(w.issues.some(x => x.sheet === 'Orders' && /ลำดับคอลัมน์/.test(x.text)));
  } finally { delete sheets['ขนาดรูป']; back(); }
});
t('tidy sheets: one failing step does not stop the others', () => {
  const o = sheets.Orders; o.tabColor = ''; sheets.Products.tabColor = ''; o.setTabColor = () => { throw new Error('no access'); };
  try { const r = unwrap(tidy(false)); eq([r.done, r.failed.length, r.failed[0].sheet], [1, 1, 'Orders']); ok(/no access/.test(r.failed[0].text)); } finally { delete o.setTabColor; unwrap(tidy(false)); }
});

console.log('== AUDIT FIXES (2026-12-24)');
const OC = n => ctx.ORDERS_HEADERS_.indexOf(n), PC = n => sheets.Products.rows[0].indexOf(n);
const rowsOf = id => sheets.Orders.rows.filter(r => r[0] === id), pRow = sku => sheets.Products.rows.find((r, i) => i > 0 && String(r[PC('SKU')]) === sku);
const setP = (sku, vals) => { const r = pRow(sku); Object.keys(vals).forEach(k => { r[PC(k)] = vals[k]; }); cache.remove('TABLE_Products'); };
// ชีตสินค้า/ใบจอง/ผู้ใช้ กลับเป็นเหมือนเดิมหลังแต่ละเทสต์
const keepData = fn => () => { const names = ['Products', 'Orders', 'InventoryLog', 'Members', 'Promotions', 'Settings', 'Branches'].filter(n => sheets[n]); const back = snapSheets(names); setP('SKU-S24U', { Price: 46900, Stock: 50, Status: 'เปิด', Channel: 'ALL' }); try { return fn(); } finally { back(); names.forEach(n => cache.remove('TABLE_' + n)); cache.remove('POPULAR_MODELS_V1'); } };
const book = (over, u) => unwrap(api('CHECKOUT', co(over), u || admin)).orderId;
const money = id => rowsOf(id).map(r => [Number(r[OC('Unit Price')]), Number(r[OC('Row Total')])]);
// ส่งแบบเดียวกับฟอร์ม "ตารางละเอียด": ทุกช่องของแถวเป็นข้อความ + รหัสเดิม แล้วทับด้วยช่องที่แก้
const editRow = (id, sku, over) => { const i = sheets.Orders.rows.findIndex(r => r[0] === id && String(r[OC('SKU')]) === sku), d = { _rowIndex: String(i + 1), _orig: { id, sku } }; ['SKU', 'Product Name', 'Qty', 'Unit Price', 'Row Total', 'Deposit', 'Order Status', 'Remark', 'Customer Name'].forEach(k => { d[k] = String(sheets.Orders.rows[i][OC(k)]); }); return api('UPDATE_FULL_ORDER', { data: Object.assign(d, over) }, admin); };
const GIFT = [{ name: 'Samsung Adapter 25W (Black)', qty: 1 }], OFF500 = [{ name: 'ส่วนลดลูกค้าเก่า 500 บาท', value: 500 }];

t('booked price: a status change never touches the amounts, even after the product price changed', keepData(() => {
  const id = book({}, sales); setP('SKU-S24U', { Price: 48900 });
  [['Paid', sales], ['Delivered', admin], ['Cancelled', sales], ['Pending', admin]].forEach(([s, u]) => { eq(api('SET_ORDER_STATUS', { orderIds: [id], status: s }, u).updated, [id], s); eq(money(id), [[46900, 46900]], s); });
}));
t('booked price: an order whose product was deleted can still be paid and cancelled', keepData(() => {
  const id = book({ cart: [{ SKU: 'SKU-S24U', qty: 1, brandGifts: GIFT, channelGifts: [] }] });
  sheets.Products.rows.splice(sheets.Products.rows.indexOf(pRow('SKU-S24U')), 1); cache.remove('TABLE_Products'); const g = stockOf('GF-SAM-ADPT');
  ['Paid', 'Cancelled'].forEach(s => { const r = api('SET_ORDER_STATUS', { orderIds: [id], status: s }, admin); eq(r.updated, [id], JSON.stringify(r)); });
  eq(money(id)[0], [46900, 46900]); eq(stockOf('GF-SAM-ADPT'), g + 1, 'the gift that still exists goes back to stock');
}));
t('order form: editing the customer or the quantity keeps the booked unit price', keepData(() => {
  const id = book(); setP('SKU-S24U', { Price: 48900 });
  unwrap(editRow(id, 'SKU-S24U', { 'Customer Name': 'ชื่อใหม่' })); eq(money(id), [[46900, 46900]]);
  unwrap(editRow(id, 'SKU-S24U', { Qty: '2' })); eq(money(id), [[46900, 93800]]);
}));
t('order form: the total uses the unit price typed in the form; a bad price is refused and nothing is written', keepData(() => {
  const id = book(); unwrap(editRow(id, 'SKU-S24U', { 'Unit Price': '45000' })); eq(money(id), [[45000, 45000]]);
  ['abc', '-5'].forEach(v => ok(/ราคาต่อหน่วย/.test(editRow(id, 'SKU-S24U', { 'Unit Price': v }).message), v)); eq(money(id), [[45000, 45000]]);
}));
t('order form: another product without a price sent takes that product\'s price', keepData(() => {
  const id = book(), sku = 'ACC-1', other = pRow('SKU-S24U').slice(); sheets.Products.rows.push(other); Object.entries({ SKU: sku, 'Product Name': 'Case One', Category: 'อุปกรณ์เสริม', Price: 1290, Stock: 5 }).forEach(([k, v]) => { other[PC(k)] = v; });
  unwrap(editRow(id, 'SKU-S24U', { SKU: sku, 'Product Name': other[PC('Product Name')], 'Unit Price': '' })); eq(money(id), [[1290, 1290]]); eq(rowsOf(id)[0][OC('Product Name')], 'Case One', 'the name follows the code'); eq([stockOf(sku), stockOf('SKU-S24U')], [4, 50], 'stock moved to the new product');
}));
t('order form: gift and discount lines can be edited; a gift stays free and a discount keeps its amount', keepData(() => {
  setP('GF-SAM-ADPT', { Price: 590 }); const id = book({ cart: [{ SKU: 'SKU-S24U', qty: 1, brandGifts: GIFT, channelGifts: [] }], discounts: OFF500 });
  const all = [[46900, 46900], [0, 0], [-500, -500]]; eq(money(id), all);
  unwrap(editRow(id, 'GF-SAM-ADPT', { Remark: 'ส่งตามหลัง' })); unwrap(editRow(id, 'DISCOUNT', { Remark: 'ลูกค้าเก่า' })); eq(money(id), all);
  eq(rowsOf(id).map(r => r[OC('Deposit')]), [0, '', ''], 'blank deposit stays blank');
  ok(/มัดจำ/.test(editRow(id, 'SKU-S24U', { Deposit: '' }).message), 'the first line still needs a number');
}));

t('product form: bookings made while the form was open are not lost', keepData(() => {
  const shared = Object.assign({}, flipShared, { Model: 'STK M', 'Marketing Model': 'STK M' }), stock = s => Number(pRow(s)[PC('Stock')]);
  unwrap(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, shared), variants: [{ sku: 'STK-A', color: 'A', stock: 43 }, { sku: 'STK-B', color: 'B', stock: 5 }] }, admin));
  const save = v => unwrap(api('UPDATE_PRODUCT_GROUP', { originalModel: 'STK M', shared: Object.assign({}, shared), variants: v }, admin));
  setP('STK-A', { Stock: 42 }); // จองไป 1 เครื่องระหว่างที่ฟอร์มเปิดค้าง
  let r = save([{ sku: 'STK-A', origSku: 'STK-A', color: 'A', stock: '43', stockWas: '43' }, { sku: 'STK-B', origSku: 'STK-B', color: 'B', stock: '15', stockWas: '5' }]);
  eq([stock('STK-A'), stock('STK-B')], [42, 15]); eq(r.stockAdjusted, [{ sku: 'STK-A', typed: 43, saved: 42 }]);
  setP('STK-A', { Stock: 40 }); r = save([{ sku: 'STK-A2', origSku: 'STK-A', color: 'A', stock: '52', stockWas: '42' }]); eq(stock('STK-A2'), 50, '+10 on top of the real stock, code renamed in the same save');
  setP('STK-A2', { Stock: 1 }); save([{ sku: 'STK-A2', origSku: 'STK-A2', color: 'A', stock: '0', stockWas: '50' }]); eq(stock('STK-A2'), 0, 'never below zero');
  r = save([{ sku: 'STK-A2', origSku: 'STK-A2', color: 'A', stock: '7', stockWas: '0' }, { sku: 'STK-N', color: 'N', stock: '3' }]); eq([stock('STK-A2'), stock('STK-N')], [7, 3]); eq(r.stockAdjusted, []);
}));

t('checkout: a closed product or one of another channel is refused, nothing is written', keepData(() => {
  const n = sheets.Orders.rows.length, no = re => { const r = api('CHECKOUT', co(), sales); ok(r.status === 'error' && re.test(r.message) && /S24 Ultra/.test(r.message), JSON.stringify(r)); eq([sheets.Orders.rows.length, stockOf('SKU-S24U')], [n, 50]); };
  setP('SKU-S24U', { Status: 'ปิด' }); no(/ปิดการขาย/); setP('SKU-S24U', { Status: '' }); no(/ปิดการขาย/);
  setP('SKU-S24U', { Status: 'เปิด', Channel: 'Online' }); no(/ช่องทาง/);
  ['Online, Retail', 'ทั้งหมด', '*', ''].forEach(c => { setP('SKU-S24U', { Channel: c }); eq(api('CHECKOUT', co(), sales).status, 'success', 'channel ' + c); });
}));
t('checkout: a price that changed since the page was loaded is refused with the old and new price', keepData(() => {
  const n = sheets.Orders.rows.length; setP('SKU-S24U', { Price: 48900 });
  const r = api('CHECKOUT', co(), sales); eq([r.status, r.code], ['error', 'CART_CHANGED'], JSON.stringify(r)); eq(r.changes, [{ sku: 'SKU-S24U', name: 'Samsung Galaxy S24 Ultra', was: 46900, now: 48900 }]); ok(/46,900/.test(r.message) && /48,900/.test(r.message), r.message);
  eq([sheets.Orders.rows.length, stockOf('SKU-S24U')], [n, 50], 'nothing written');
  ['48,900', '฿48,900.00', 48900, undefined].forEach(p => { const c = cartFor(1); c[0].Price = p; eq(api('CHECKOUT', co({ cart: c }), sales).status, 'success', 'price ' + p); });
}));
t('checkout: a price whose decimals are hidden by the cell format is the same price', keepData(() => {
  setP('SKU-S24U', { Price: { toString: () => '46900.4', display: '46,900' } }); const c = cartFor(1); c[0].Price = '46,900'; const r = api('CHECKOUT', co({ cart: c }), sales); eq(r.status, 'success', JSON.stringify(r));
  c[0].Price = '46,000'; eq(api('CHECKOUT', co({ cart: c }), sales).code, 'CART_CHANGED');
}));
t('checkout: a gift that was closed after the page was loaded is refused', keepData(() => {
  setP('GF-SAM-ADPT', { Status: 'ปิด' }); const r = api('CHECKOUT', co({ cart: [{ SKU: 'SKU-S24U', qty: 1, brandGifts: GIFT, channelGifts: [] }] }), sales); ok(r.code === 'CART_CHANGED' && /ของแถม/.test(r.message) && /ปิดใช้งาน/.test(r.message), JSON.stringify(r)); eq(stockOf('SKU-S24U'), 50);
}));
t('checkout: a full sheet gets more rows before the booking is written', keepData(() => {
  const S2 = [sheets.Orders, sheets.InventoryLog], full = S2.map(s => { s.maxRows = s.getLastRow(); return s.maxRows; });
  try { book({ cart: [{ SKU: 'SKU-S24U', qty: 1, brandGifts: GIFT, channelGifts: [] }] }); eq(S2.map(s => s.getMaxRows()), full.map(n => n + 2)); } finally { S2.forEach(s => { delete s.maxRows; }); }
}));
t('checkout: discounts never take the total below zero', keepData(() => {
  setP('SKU-S24U', { Price: 300 }); const cart = [{ SKU: 'SKU-S24U', qty: 1 }]; let id = book({ cart, discounts: OFF500 }); eq(money(id), [[300, 300], [-300, -300]]);
  const ph = sheets.Promotions.rows[0]; sheets.Promotions.rows.push(ph.map(h => ({ 'Promo ID': 'P-CAP', 'Promo Name': 'ลดเพิ่ม 200', 'Discount Type': 'Fixed', Value: 200, Status: 'เปิด' })[h] || '')); cache.remove('TABLE_Promotions');
  setP('SKU-S24U', { Price: 600 }); id = book({ cart, discounts: OFF500.concat([{ name: 'ลดเพิ่ม 200', value: 200 }]) }); eq(money(id), [[600, 600], [-500, -500], [-100, -100]]);
  setP('SKU-S24U', { Price: 500 }); id = book({ cart, discounts: OFF500.concat([{ name: 'ลดเพิ่ม 200', value: 200 }]) }); eq(money(id), [[500, 500], [-500, -500]], 'a discount with nothing left to take is not written');
}));

const TS = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/;
t('saved times are text cells in year-month-day order (Google cannot swap day and month)', keepData(() => {
  const cell = (n, i) => { const c = sheets[n].rows[0].indexOf('Timestamp') + 1; return [TS.test(sheets[n].rows[i][c - 1]), sheets[n].getRange(i + 1, c).getNumberFormat()]; }, inv = () => sheets.InventoryLog.rows;
  const o0 = sheets.Orders.rows.length, i0 = inv().length, id = book({ cart: [{ SKU: 'SKU-S24U', qty: 1, brandGifts: GIFT, channelGifts: [] }], discounts: OFF500 });
  for (let i = o0; i < sheets.Orders.rows.length; i++) eq(cell('Orders', i), [true, '@'], 'Orders row ' + i);
  api('SET_ORDER_STATUS', { orderIds: [id], status: 'Cancelled' }, admin); api('SET_ORDER_STATUS', { orderIds: [id], status: 'Pending' }, admin); eq(api('DELETE_RECORD', { tableName: 'Orders', idValue: id }, admin).status, 'success');
  const kinds = inv().slice(i0).map(r => r[3]); ['SALE', 'GIFT', 'EDIT (REVERT)', 'EDIT (APPLY)', 'DELETE (REVERT)'].forEach(k => ok(kinds.includes(k), k + ' missing in ' + kinds));
  for (let i = i0; i < inv().length; i++) eq(cell('InventoryLog', i), [true, '@'], 'InventoryLog ' + inv()[i][3]);
  ok(TS.test(String(sheets.AuditLog.rows[sheets.AuditLog.rows.length - 1][1]).replace(/^'/, '')) && String(sheets.AuditLog.rows[sheets.AuditLog.rows.length - 1][1])[0] === "'", 'AuditLog: ' + sheets.AuditLog.rows[sheets.AuditLog.rows.length - 1][1]);
}));
t('popular shelf: old cells that Google already turned into a swapped date are read by the text shown in the sheet', keepData(() => {
  const id = book(), now = new Date(2027, 0, 6, 12), row = rowsOf(id)[0], swapped = new Date(2027, 4, 1, 15); swapped.display = '1/5/2027, 15:00:00'; // จอง 5 ม.ค. แต่ชีตเก็บเป็น 1 พ.ค.
  sheets.Orders.rows.length = 1; sheets.Orders.rows.push(row); const run = v => { row[OC('Timestamp')] = v; cache.remove('POPULAR_MODELS_V1'); return ctx.getPopularModels_(ss, now); };
  const want = [pRow('SKU-S24U')[PC('Model')]]; eq(run('2027-01-05 15:00:00'), want, 'new format'); eq(run('1/5/2027, 3:00:00 PM'), want, 'old text'); eq(run(swapped), want, 'swapped cell');
}));
t('restoring a backup keeps times as text', () => ok(ctx.BACKUP_TEXT_COLS_.includes('Timestamp')));

t('passport numbers with letters are shown as stored; old encoded phone / ID numbers are still decoded', keepData(() => {
  const enc = s => Buffer.from(s).toString('base64');
  ['0812345678', '1234567890121', '+66812345678', 'AB123456', 'AA1234567'].forEach(v => eq(ctx.deobfuscate_(enc(v)), v, 'old value ' + v));
  let seed = 7; const rnd = n => { seed = (seed * 48271) % 2147483647; return seed % n; }, A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  for (let i = 0; i < 5000; i++) { let p = ''; for (let k = 6 + rnd(4); k > 0; k--) p += A[rnd(36)]; if (ctx.deobfuscate_(p) !== p) throw new Error('changed ' + p + ' -> ' + ctx.deobfuscate_(p)); }
  const id = book({ idCard: 'AB123456' }); eq(tbl('Orders', admin).find(r => r.OrderID === id)['ID Card_Passport'], 'AB123456');
}));
t('a sale date typed as day/month/year is kept (as year-month-day) when a colour is added or the key is not sent', keepData(() => {
  const shared = Object.assign({}, flipShared, { Model: 'LDT M', 'Marketing Model': 'LDT M' }), ld = s => pRow(s)[PC('Sale Start')];
  unwrap(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, shared), variants: [{ sku: 'LDT-1', color: 'A', stock: 1 }] }, admin)); setP('LDT-1', { 'Sale Start': '10/11/2026' });
  unwrap(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, shared), variants: [{ sku: 'LDT-2', color: 'B', stock: 1 }] }, admin)); eq(ld('LDT-2'), '2026-11-10');
  setP('LDT-1', { 'Sale Start': '1/12/2569' }); unwrap(api('UPDATE_PRODUCT_GROUP', { originalModel: 'LDT M', shared: Object.assign({}, shared), variants: [{ sku: 'LDT-1', color: 'A', stock: 1 }] }, admin)); eq(ld('LDT-1'), '2026-12-01');
}));

t('specs are never invented: a product saved or imported without specs keeps them blank', keepData(() => {
  const blank = s => ctx.PRODUCT_SPEC_COLS_.every(c => pRow(s)[PC(c)] === ''), shared = Object.assign({}, flipShared, { Model: 'NOSPEC Z Fold9', 'Marketing Model': 'Galaxy Z Fold9' });
  unwrap(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, shared), variants: [{ sku: 'NSP-1', color: 'A', stock: 1 }] }, admin)); ok(blank('NSP-1'), 'new product');
  unwrap(api('UPDATE_PRODUCT_GROUP', { originalModel: 'NOSPEC Z Fold9', shared: Object.assign({}, shared), variants: [{ sku: 'NSP-1', color: 'A', stock: 1 }] }, admin)); ok(blank('NSP-1'), 'edited product');
  unwrap(api('IMPORT_PRODUCTS', { rows: [{ SKU: 'NSP-2', Model: 'NOSPEC S30', Capacity: '256GB', Price: '100', Stock: '1', Category: 'โมบาย' }], dryRun: false }, admin)); ok(blank('NSP-2'), 'imported product');
  const before = JSON.stringify(sheets.Products.rows); [sales, admin].forEach(u => tbl('Products', u)); unwrap(api('GET_ALL_DATA', {}, admin)); eq(JSON.stringify(sheets.Products.rows) === before, true, 'reading the table must not write to it');
}));

// ล็อกที่ใช้งานไม่ได้ตั้งแต่ครั้งที่ from เป็นต้นไป
const busyFrom = (from, fn) => { const old = ctx.LockService.getScriptLock; let n = 0; ctx.LockService.getScriptLock = () => ({ waitLock() { if (++n >= from) throw new Error('Lock timeout: another process was holding the lock for too long.'); }, tryLock: () => false, releaseLock() {} }); try { return fn(); } finally { ctx.LockService.getScriptLock = old; } };
t('too many people saving at once: every action answers in Thai and says nothing was saved', keepData(() => {
  const thai = r => ok(r.status === 'error' && /ใช้งานพร้อมกัน/.test(r.message) && !/Lock timeout|Error/.test(r.message), JSON.stringify(r));
  busyFrom(1, () => { thai(api('CHECKOUT', co(), sales)); thai(api('UPDATE_PRODUCT_GROUP', { originalModel: 'x', shared: {}, variants: [] }, admin)); thai(api('SAVE_RECORD', { tableName: 'Channels', data: {} }, admin)); thai(api('DELETE_RECORD', { tableName: 'Channels', idValue: 'x' }, admin)); });
  const a = book(), b = book(), r = busyFrom(2, () => api('SET_ORDER_STATUS', { orderIds: [a, b], status: 'Paid' }, admin)); eq([r.updated, r.failed.length], [[a], 1], JSON.stringify(r)); ok(/ใช้งานพร้อมกัน/.test(r.failed[0].message), r.failed[0].message);
}));
t('error answers carry only the message, without the word "Error:" that JavaScript adds', keepData(() => {
  const P = sheets.Products.rows, sku = String(P[1][P[0].indexOf('SKU')]);
  [['SAVE_RECORD', { tableName: 'Members', data: { Username: 'x' } }], ['DELETE_RECORDS', { tableName: 'Orders', ids: ['1'] }], ['BULK_SET_STATUS', { tableName: 'Products', ids: [sku], status: '?' }],
   ['SAVE_PRODUCT_GROUP', { shared: {}, variants: [] }], ['UPDATE_PRODUCT_GROUP', { originalModel: '', shared: {}, variants: [] }], ['BULK_UPDATE_PRODUCTS', { updates: [] }],
   ['IMPORT_PRODUCTS', { rows: [] }], ['IMPORT_RECORDS', { tableName: 'Orders', rows: [] }], ['UPDATE_FULL_ORDER', { _rowIndex: 99999 }], ['SAVE_SETTINGS_ITEM', { type: 'nope' }],
   ['NEWS_SAVE', { title: '' }], ['NEWS_DELETE', { id: 'none' }], ['CHANGE_PASSWORD', { oldPassword: 'x', newPassword: '1' }]
  ].forEach(([a, p]) => { const r = api(a, p, admin); ok(r.status === 'error' && r.message && !/^Error:/.test(r.message), a + ': ' + JSON.stringify(r)); });
}));
t('checkout: writes are committed before the lock is released, the chat alert goes out after it and names the customer', keepData(() => {
  const log = [], oldLock = ctx.LockService.getScriptLock, oldFlush = ctx.SpreadsheetApp.flush, oldFetch = ctx.UrlFetchApp.fetch; let sent = null;
  sheets.Settings.rows.push(['WebhookUrl', 'https://chat.example.com/x', '']); const T = sheets.Settings.rows.findIndex(r => r[0] === 'WebhookUrl'); sheets.Settings.rows[T][1] = 'https://chat.example.com/x';
  ctx.LockService.getScriptLock = () => ({ waitLock() { log.push('lock'); }, tryLock: () => true, releaseLock() { log.push('release'); } }); ctx.SpreadsheetApp.flush = () => { log.push('flush'); }; ctx.UrlFetchApp.fetch = (u, o) => { log.push('send'); sent = JSON.parse(o.payload).text; throw new Error('chat is down'); };
  try { const r = api('CHECKOUT', co({ customerName: 'สมชาย ใจดี' }), sales); eq(r.status, 'success', JSON.stringify(r)); } finally { ctx.LockService.getScriptLock = oldLock; ctx.SpreadsheetApp.flush = oldFlush; ctx.UrlFetchApp.fetch = oldFetch; }
  eq(log.filter((x, i) => x !== log[i - 1]), ['lock', 'flush', 'release', 'send']); ok(/ลูกค้า: สมชาย ใจดี/.test(sent), sent);
}));
t('the shop always keeps one Admin: own account cannot be deleted, the last Admin cannot change role', keepData(() => {
  const M = n => sheets.Members.rows[0].indexOf(n), me = () => sheets.Members.rows.find(r => r[M('Username')] === 'admin'), admins = () => sheets.Members.rows.filter(r => r[M('Role')] === 'Admin').length;
  sheets.Members.rows.slice(1).filter(r => r[M('Role')] === 'Admin' && r[M('Username')] !== 'admin').forEach(r => { r[M('Role')] = 'Manager'; }); eq(admins(), 1);
  const role = to => api('SAVE_RECORD', { tableName: 'Members', data: { _rowIndex: sheets.Members.rows.indexOf(me()) + 1, _orig: { id: 'admin' }, Username: 'admin', Password: '', Role: to, Name: 'Admin', 'Branch Code': 'ALL', 'Accessible Menus': '*' } }, admin);
  let r = api('DELETE_RECORD', { tableName: 'Members', idValue: 'admin' }, admin); ok(r.status === 'error' && /บัญชีของตัวเอง/.test(r.message), JSON.stringify(r)); ok(me());
  r = role('Sales'); ok(r.status === 'error' && /Admin อย่างน้อย 1/.test(r.message), JSON.stringify(r)); eq(me()[M('Role')], 'Admin');
  const x = sheets.Members.rows[0].map(() => ''); x[M('Username')] = 'boss2'; x[M('Role')] = 'Admin'; sheets.Members.rows.push(x); eq(role('Manager').status, 'success', 'allowed while another Admin exists'); eq(me()[M('Role')], 'Manager');
}));
t('restoring a backup: a table that fails keeps its old rows, the answer names it, the other tables are restored', keepData(() => {
  const before = JSON.stringify(sheets.Orders.rows), h = sheets.Branches.rows[0], newBranches = [h.slice(), h.map((x, i) => 'v' + i)], real = sheets.Orders.getRange;
  sheets.Orders.getRange = function (...a) { const r = real.apply(this, a); r.setValues = () => { throw new Error('Service error'); }; return r; };
  let r; try { r = api('IMPORT_BACKUP', { backup: { sheets: { Orders: [ctx.ORDERS_HEADERS_.slice(), ctx.ORDERS_HEADERS_.map(() => 'x')], Branches: newBranches } }, dryRun: false }, admin); } finally { delete sheets.Orders.getRange; }
  eq(JSON.stringify(sheets.Orders.rows) === before, true, 'Orders must be untouched'); eq(sheets.Branches.getDataRange().getValues(), newBranches, 'Branches restored (and the longer old table is cut)');
  ok(r.status === 'error' && /Orders/.test(r.message) && /ข้อมูลเดิม/.test(r.message), JSON.stringify(r));
}));

console.log('== NEW SHOP (first run, menu mode)');
// ร้านว่าง: ใช้ context แยก (gasmock โหลดใหม่) เพื่อไม่แตะข้อมูลของเทสต์อื่น
const freshShop = () => { const id = require.resolve('./gasmock.js'), old = require.cache[id]; delete require.cache[id]; try { return require('./gasmock.js'); } finally { require.cache[id] = old; } };
const kvOf = g => Object.fromEntries(g.sheets.Settings.rows.slice(1).map(r => [r[0], String(r[1])]));
t('first run: shop name + chosen password; password never comes back; second call is refused; basic menu', () => {
  const g = freshShop(); eq(g.ctx.getPublicConfig().needsSetup, true);
  const r = g.ctx.setupDatabase(null, { shopName: '=ร้านใหม่', adminPassword: 'Open-Shop-1' }); eq(r.initialAdmin, { username: 'admin' });
  const kv = kvOf(g); eq([kv.SystemName, kv.MenuMode, 'Currency' in kv], ["'=ร้านใหม่", 'basic', false]); eq(g.sheets.Products.rows.length, 1, 'no sample data');
  const l = g.ctx.apiHandler('LOGIN', { username: 'admin', password: 'Open-Shop-1' }, null); eq(l.status, 'success'); eq(g.ctx.getPublicConfig().needsSetup, false);
  throws(() => g.ctx.setupDatabase(null, { shopName: 'x', adminPassword: 'Take-Over-1' }), /Unauthorized/); eq(g.sheets.Members.rows.length, 2);
  const again = g.ctx.setupDatabase(l.user, { shopName: 'อื่น', adminPassword: 'Other-Pass-1' }); ok(!('initialAdmin' in again), 're-run shows no login'); eq(kvOf(g).SystemName, "'=ร้านใหม่", 're-run does not rename the shop'); eq(g.sheets.Members.rows.length, 2);
});
t('first run: a bad name or password writes nothing', () => {
  const g = freshShop(); throws(() => g.ctx.setupDatabase(null, { shopName: 'ร้าน', adminPassword: 'short' }), /8-100/); throws(() => g.ctx.setupDatabase(null, { shopName: 'x'.repeat(81), adminPassword: 'Open-Shop-1' }), /ยาวเกินไป/);
  ok(!g.sheets.Members && !g.sheets.Settings); eq(g.ctx.getPublicConfig().needsSetup, true);
});
t('first run on a copied sheet: Members with only its header (any column order) gets the admin; other rows and settings stay', () => {
  const g = freshShop(); g.ctx.setupDatabase(null, { demo: true }); const m = g.sheets.Members; m.rows.length = 1; m.rows[0].reverse(); g.sheets.Settings.rows.find(r => r[0] === 'MenuMode')[1] = 'full'; const n = g.sheets.Products.rows.length;
  eq(g.ctx.getPublicConfig().needsSetup, false, 'members lost after setup: closed, not open to strangers'); throws(() => g.ctx.setupDatabase(null, { adminPassword: 'Open-Shop-1' }), /ปิดใช้งาน/);
  g.ctx.PropertiesService.getScriptProperties().deleteProperty('MPOS_SETUP_COMPLETED'); // สำเนาชีตไม่มี Script properties ของต้นฉบับ
  eq(g.ctx.getPublicConfig().needsSetup, true); g.ctx.setupDatabase(null, { shopName: 'ร้านสอง', adminPassword: 'Open-Shop-1' });
  eq(g.ctx.apiHandler('LOGIN', { username: 'admin', password: 'Open-Shop-1' }, null).status, 'success'); eq([kvOf(g).SystemName, kvOf(g).MenuMode, g.sheets.Products.rows.length], ['ร้านสอง', 'full', n]);
});
t('menu mode setting: only full/basic, Admin only; removed keys are refused; new rows carry a Thai remark', () => {
  const save = (s, u) => api('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings: s }, u || admin);
  eq(save({ MenuMode: 'basic' }).status, 'success'); eq(save({ MenuMode: 'tiny' }).status, 'error'); eq(save({ MenuMode: 'full' }, sales).status, 'error'); eq(save({ MenuMode: 'full' }).status, 'success');
  ['Currency', 'LineWebhookUrl'].forEach(k => ok(/ไม่รู้จัก/.test(save({ [k]: 'https://x.example' }).message), k));
  Object.keys(ctx.SETTING_RULES_).forEach(k => ok(/[ก-๙]|LINE|Webhook|Drive/.test(ctx.SETTING_RULES_[k].label), k));
});

console.log('== BOOKING ROUNDS');
// ร้านใหม่แยกต่างหาก: สินค้าตัวอย่างครบ เปิดจองอยู่ มีเป้าหนึ่งแถว
const roundShop = opt => {
  const g = freshShop(); if (opt && opt.strict) g.strictCells();
  const pw = g.ctx.setupDatabase(null, { demo: true }).initialAdmin.password, admin = g.ctx.apiHandler('LOGIN', { username: 'admin', password: pw }, null).user;
  const call = (a, p, u) => g.ctx.apiHandler(a, p || {}, u === undefined ? admin : u);
  const good = (a, p) => { const r = call(a, p); if (r.status !== 'success') throw new Error(a + ': ' + r.message); return r; };
  good('SAVE_RECORD', { tableName: 'Target', idField: 'Area', data: { Area: 'ALL BRANCHES', 'เป้า': 10 } });
  const at = h => g.ctx.Utilities.formatDate(new Date(Date.now() + h * 3600000), 'GMT+7', "yyyy-MM-dd'T'HH:mm");
  const col = (t, c) => { const h = g.sheets[t].rows[0], i = h.indexOf(c); return g.sheets[t].rows.slice(1).map(r => String(r[i])); };
  const win = (s, e) => { g.sheets.Settings.rows.forEach(r => { if (r[0] === 'ReserveStart') r[1] = s; if (r[0] === 'ReserveEnd') r[1] = e; }); };
  const status = t => { const ids = col(t, g.ctx.TABLES_[t].id), st = col(t, 'Status'); return Object.fromEntries(ids.map((x, i) => [x, st[i]])); };
  // เลื่อนเวลาของรอบให้ถึงกำหนด (แทนการรอจริง)
  const shift = (name, s, e) => { const h = g.sheets.Rounds.rows[0], r = g.sheets.Rounds.rows.find(x => x[h.indexOf('Round Name')] === name); r[h.indexOf('Start')] = s; r[h.indexOf('End')] = e; g.cache.remove('ROUND_NEXT_V1'); };
  const list = () => good('ROUND_LIST').data.rounds;
  return { g, admin, call, good, at, col, win, status, shift, list };
};
t('rounds: a shop that never used them behaves as before (no sheet, settings still editable, page shows the current window)', () => {
  const s = roundShop(), l = s.list(); eq([l.length, l[0].virtual, l[0].state], [1, true, 'live']); ok(!s.g.sheets.Rounds, 'listing must not create the sheet');
  const all = s.good('GET_ALL_DATA'); eq([all.rounds, all.nextRound], [[], null]);
  s.good('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings: { CampaignName: 'A' } });
});
t('rounds: saving the first round adopts the old window; overlap, same name, past end, bad names and other roles are refused and write nothing', () => {
  const s = roundShop(); s.win(s.at(-48), s.at(24));
  const bad = (p, re) => { const r = s.call('ROUND_SAVE', p); ok(r.status === 'error' && re.test(r.message), JSON.stringify([p, r])); };
  bad({ name: 'B', start: s.at(10), end: s.at(90) }, /ทับกับรอบ/); bad({ name: 'รอบเดิม', start: s.at(30), end: s.at(90) }, /อยู่แล้ว/);
  bad({ name: 'B', start: s.at(-90), end: s.at(-60) }, /อนาคต/); bad({ name: '', start: s.at(30), end: s.at(90) }, /ตั้งชื่อ/); bad({ name: '=1+1', start: s.at(30), end: s.at(90) }, /ขึ้นต้น/);
  bad({ name: 'B', start: s.at(90), end: s.at(30) }, /ต้องมาก่อน/); bad({ name: 'B', start: 'x', end: s.at(30) }, /รูปแบบ/);
  bad({ name: 'B', start: s.at(30), end: s.at(90), products: { open: [], close: ['x'] } }, /ยังไม่ได้เลือก/);
  bad({ name: 'B', start: s.at(30), end: s.at(90), targets: [['a', 1], ['A', 2]] }, /ซ้ำ/); bad({ name: 'B', start: s.at(30), end: s.at(90), targets: [['a', '-1']] }, /ตัวเลข/);
  ok(!s.g.sheets.Rounds, 'nothing written');
  s.good('SAVE_RECORD', { tableName: 'Members', idField: 'Username', data: { Username: 'mg', Password: 'Pass1234!', Role: 'Manager', Name: 'm', 'Branch Code': 'ALL' } });
  const mg = s.call('LOGIN', { username: 'mg', password: 'Pass1234!' }, null).user;
  [['ROUND_LIST'], ['ROUND_SAVE', { name: 'B', start: s.at(30), end: s.at(90) }], ['ROUND_START', { id: 'x' }], ['ROUND_DELETE', { id: 'x' }]].forEach(a => ok(/Admin only/.test(s.call(a[0], a[1], mg).message), a[0]));
  s.good('ROUND_SAVE', { name: 'B', start: s.at(24), end: s.at(90) }); // ต่อจากรอบเดิมพอดีได้
  eq(s.list().map(r => [r.name, r.state]), [['รอบเดิม', 'live'], ['B', 'next']]);
  eq(kvOf(s.g).CampaignName, 'รอบเดิม'); ok(kvOf(s.g).CurrentRoundId);
  const e = s.call('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings: { ReserveEnd: s.at(500) } }); ok(e.status === 'error' && /รอบจอง/.test(e.message), JSON.stringify(e));
  s.good('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings: { LowStockThreshold: '5' } });
  const all = s.good('GET_ALL_DATA'); eq(all.rounds.map(r => r.name), ['รอบเดิม']); eq(all.nextRound.name, 'B'); ok(!JSON.stringify([all.rounds, all.nextRound]).includes('targets'));
});
t('rounds: when the time comes the next page load switches products, gift rules, targets and dates; later products are not touched; stock and orders stay', () => {
  const s = roundShop(); s.win(s.at(-48), s.at(2));
  const skus = s.col('Products', 'SKU'), gifts = s.col('GiftMappings', 'Mapping ID'), stock = s.col('Products', 'Stock').join(), orders = JSON.stringify(s.g.sheets.Orders.rows), before = s.status('Products');
  s.good('ROUND_SAVE', { name: 'Z9', title: 'จอง Z9', start: s.at(3), end: s.at(90), products: { open: [skus[0]], close: skus.slice(1) }, gifts: { open: [], close: gifts }, targets: [['BKK', 5], ['ALL BRANCHES', 7]] });
  const h = s.g.sheets.Products.rows[0], extra = s.g.sheets.Products.rows[1].slice(); extra[h.indexOf('SKU')] = 'LATER-1'; extra[h.indexOf('Status')] = 'เปิด'; s.g.sheets.Products.rows.push(extra);
  s.good('GET_ALL_DATA'); eq(kvOf(s.g).CampaignName, 'รอบเดิม', 'not yet'); eq(s.status('Products')[skus[1]], before[skus[1]]);
  s.shift('รอบเดิม', s.at(-48), s.at(-2)); s.shift('Z9', s.at(-1), s.at(90));
  const all = s.good('GET_ALL_DATA'), st = s.status('Products');
  eq(st[skus[0]], 'เปิด'); ok(skus.slice(1).every(k => st[k] === 'ปิด'), JSON.stringify(st)); eq(st['LATER-1'], 'เปิด', 'added after the round was saved');
  ok(Object.values(s.status('GiftMappings')).every(v => v === 'ปิด')); eq(s.g.sheets.Target.rows.slice(1).filter(r => r[0]).map(r => [r[0], Number(r[1])]), [['BKK', 5], ['ALL BRANCHES', 7]]);
  const kv = kvOf(s.g); eq([kv.CampaignName, kv.FlashCampaignTitle, kv.ReserveEnd], ['Z9', 'จอง Z9', s.at(90)]); eq([all.settings.CampaignName, all.nextRound], ['Z9', null], 'the same answer already carries the new round');
  eq(all.products.find(p => p.SKU === skus[1]).Status, 'ปิด'); eq(s.col('Products', 'Stock').slice(0, skus.length).join(), stock); eq(JSON.stringify(s.g.sheets.Orders.rows), orders);
  const old = s.list().find(r => r.name === 'รอบเดิม'); eq(old.state, 'past'); eq(old.targets, [['ALL BRANCHES', 10]]); eq(old.products.open.includes(skus[0]), before[skus[0]] === 'เปิด');
  const audits = s.col('AuditLog', 'Action').filter(a => a === 'ROUND_START').length; s.good('GET_ALL_DATA'); eq(s.col('AuditLog', 'Action').filter(a => a === 'ROUND_START').length, audits, 'switches once');
  [['ROUND_DELETE', { id: old.id }], ['ROUND_START', { id: old.id }], ['ROUND_SAVE', { id: old.id, name: 'x', start: s.at(100), end: s.at(120) }]].forEach(a => eq(s.call(a[0], a[1]).status, 'error', a[0]));
});
t('rounds: checkout itself switches a due round and stamps its name on the order', () => {
  const s = roundShop(); s.win(s.at(-48), s.at(2)); s.good('ROUND_SAVE', { name: 'Z9', start: s.at(3), end: s.at(90) });
  s.shift('รอบเดิม', s.at(-48), s.at(-2)); s.shift('Z9', s.at(-1), s.at(90)); s.win(s.at(-48), s.at(-2));
  const p = s.g.ctx.getTableDataAsJson_(s.g.sheets.Products, true).find(x => x.Status === 'เปิด' && Number(x.Stock) > 0 && !/ของแถม/.test(x.Category)), b = s.g.ctx.getTableDataAsJson_(s.g.sheets.Branches, true)[0];
  const r = s.call('CHECKOUT', { channel: b.Channel, branch: b['Branch Code'], customerName: 'ก', contactNumber: '0812345678', cart: [{ SKU: p.SKU, qty: 1, Price: p.Price, brandGifts: [], channelGifts: [] }], clientRequestId: 'round-1' });
  eq(kvOf(s.g).CampaignName, 'Z9', JSON.stringify(r)); if (r.status === 'success') eq(s.col('Orders', 'Campaign')[0], 'Z9'); else ok(!/ช่วงเวลา/.test(r.message), r.message);
});
t('rounds: auto off waits for the button; starting early closes the running round now; a failed switch keeps the page working and is retried', () => {
  const s = roundShop(); s.win(s.at(-48), s.at(2)); s.good('ROUND_SAVE', { name: 'Z9', auto: false, start: s.at(3), end: s.at(90) });
  const id = s.list().find(r => r.name === 'Z9').id;
  s.good('ROUND_START', { id }); eq(s.list().map(r => r.state).sort(), ['past', 'waiting']); ok(s.list().find(r => r.name === 'รอบเดิม').end <= s.at(0), 'old round ends now');
  s.good('ROUND_SAVE', { id, name: 'Z9', start: s.at(1), end: s.at(80) }); eq(kvOf(s.g).ReserveEnd, s.at(80), 'editing the current round writes Settings');
  s.good('ROUND_SAVE', { name: 'Z10', auto: false, start: s.at(81), end: s.at(90) }); s.shift('Z9', s.at(-9), s.at(-5)); s.shift('Z10', s.at(-1), s.at(90));
  s.good('GET_ALL_DATA'); eq(s.list().find(r => r.name === 'Z10').state, 'due', 'auto off');
  const rh = s.g.sheets.Rounds.rows[0]; s.g.sheets.Rounds.rows.find(r => r[rh.indexOf('Round Name')] === 'Z10')[rh.indexOf('Auto Start')] = 'เปิด'; s.g.cache.remove('ROUND_NEXT_V1');
  const real = s.g.sheets.Settings.getRange; s.g.sheets.Settings.getRange = function (...a) { const r = real.apply(this, a); r.setValue = () => { throw new Error('Service error'); }; return r; };
  const warn = console.warn; console.warn = () => {}; try { eq(s.call('GET_ALL_DATA').status, 'success'); } finally { delete s.g.sheets.Settings.getRange; console.warn = warn; }
  eq(kvOf(s.g).CampaignName, 'Z9'); s.g.cache.remove('ROUND_NEXT_V1'); s.good('GET_ALL_DATA'); eq(kvOf(s.g).CampaignName, 'Z10');
  s.good('ROUND_SAVE', { name: 'Z11', start: s.at(100), end: s.at(120) }); s.good('ROUND_DELETE', { id: s.list().find(r => r.name === 'Z11').id }); eq(s.list().length, 3);
});
t('rounds: switching back - a round switched in too early waits again on its own dates, the old one reopens with its own products and targets', () => {
  const s = roundShop(); s.win(s.at(-48), s.at(40)); const skus = s.col('Products', 'SKU'), by = n => s.list().find(r => r.name === n), tg = () => s.g.sheets.Target.rows.slice(1).filter(r => r[0]).map(r => [r[0], Number(r[1])]);
  s.good('ROUND_SAVE', { name: 'S27', start: s.at(50), end: s.at(90), products: { open: [skus[0]], close: skus.slice(1) }, targets: [['BKK', 5]] });
  const before = s.status('Products'), from = by('รอบเดิม').start, back = (e, re) => { const r = s.call('ROUND_START', { id: by('รอบเดิม').id, end: e }); if (re) ok(r.status === 'error' && re.test(r.message), JSON.stringify(r)); else eq(r.status, 'success', r.message); };
  s.good('ROUND_START', { id: by('S27').id }); eq([by('S27').state, by('รอบเดิม').state], ['waiting', 'past']); eq(s.status('Products')[skus[1]], 'ปิด');
  back('', /ห้ามเว้นว่าง/); back(s.at(-1), /อนาคต/); back('x', /รูปแบบ/); back(s.at(60), /ทับกับรอบ "S27"/); eq(kvOf(s.g).CampaignName, 'S27', 'refused = nothing changed');
  back(s.at(45)); eq([by('รอบเดิม').state, by('รอบเดิม').start, by('รอบเดิม').end, by('รอบเดิม').closedAt], ['live', from, s.at(45), '']);
  eq(s.status('Products'), before); eq(tg(), [['ALL BRANCHES', 10]]); eq([kvOf(s.g).CampaignName, kvOf(s.g).ReserveEnd], ['รอบเดิม', s.at(45)]);
  const w = by('S27'); eq([w.state, w.start, w.end, w.appliedAt, w.targets, w.products.open], ['next', s.at(50), s.at(90), '', [['BKK', 5]], [skus[0]]]); eq(s.good('GET_ALL_DATA').nextRound.name, 'S27');
  // ถึงเวลาจริง: S27 เปิดเอง แล้วสลับไปกลับระหว่างสองรอบที่เปิดแล้วได้
  s.shift('S27', s.at(-1), s.at(90)); s.shift('รอบเดิม', from, s.at(-1)); s.good('GET_ALL_DATA'); eq(by('S27').state, 'live');
  back(s.at(30)); eq([by('รอบเดิม').state, by('S27').state], ['live', 'past']); s.good('ROUND_SAVE', { id: by('รอบเดิม').id, name: 'รอบเดิม', start: from, end: s.at(35) });
  s.good('ROUND_START', { id: by('S27').id, end: s.at(80) }); eq([by('รอบเดิม').state, by('S27').state], ['past', 'live']); eq(tg(), [['BKK', 5]]); ok(/รอบนี้ใช้อยู่แล้ว/.test(s.call('ROUND_START', { id: by('S27').id, end: s.at(80) }).message));
});
t('rounds: a waiting round keeps what was edited meanwhile, "use what is open" stays as it is, and one with bookings is never put back in the queue', () => {
  const s = roundShop(); s.win(s.at(-48), s.at(40)); const by = n => s.list().find(r => r.name === n), go = () => s.good('ROUND_START', { id: by('S27').id }), back = () => s.good('ROUND_START', { id: by('รอบเดิม').id, end: s.at(45) });
  s.good('ROUND_SAVE', { name: 'S27', start: s.at(50), end: s.at(90) });
  go(); back(); eq([by('S27').products, by('S27').gifts, by('S27').targets], [null, null, null]);
  go(); const h = s.g.sheets.Products.rows[0], row = s.g.sheets.Products.rows[1]; row[h.indexOf('Status')] = 'ปิด'; back(); ok(by('S27').products.close.includes(row[0])); eq(s.status('Products')[row[0]], 'เปิด');
  go(); const oh = s.g.sheets.Orders.rows[0], o = oh.map(() => ''); o[oh.indexOf('OrderID')] = 'X-1'; o[oh.indexOf('Campaign')] = 'S27'; s.g.sheets.Orders.rows.push(o); back(); eq(by('S27').state, 'past');
});
// ----- ยกเลิกใบจอง: เขียนไม่สำเร็จต้องคืนค่าเดิม -----
const bookOne = (s, more) => {
  const p = s.g.ctx.getTableDataAsJson_(s.g.sheets.Products, true).find(x => x.Status === 'เปิด' && Number(x.Stock) > 0 && !/ของแถม/.test(x.Category)), b = s.g.ctx.getTableDataAsJson_(s.g.sheets.Branches, true)[0];
  const id = s.good('CHECKOUT', Object.assign({ channel: b.Channel, branch: b['Branch Code'], customerName: 'ก', contactPhone: '0812345678', idCard: 'AB123456', cart: [{ SKU: p.SKU, qty: 1, Price: p.Price, brandGifts: [], channelGifts: [] }], clientRequestId: 'b' + Math.random() }, more || {})).orderId;
  return { id, stock: () => Number(s.col('Products', 'Stock')[s.col('Products', 'SKU').indexOf(String(p.SKU))]), set: st => s.good('SET_ORDER_STATUS', { orderIds: [id], status: st }), state: () => s.col('Orders', 'Order Status') };
};
// ร้านที่มีส่วนลด 100 บาทให้เลือกตอนจอง — ใบจองที่ใช้มีแถวส่วนลดด้วย
const withOff = s => { s.good('SAVE_RECORD', { tableName: 'Promotions', data: { 'Promo ID': 'P-ONE', 'Promo Name': 'ลด 100', 'Discount Type': 'Fixed', Value: 100, Status: 'เปิด' } }); return s; }, offShop = () => withOff(roundShop()), OFF1 = { discounts: [{ id: 'P-ONE', name: 'ลด 100', value: 100 }] };
t('cancel: when the order rows cannot be written the stock and rows go back, so trying again returns the stock once', () => {
  const s = offShop(), o = bookOne(s, OFF1), after = o.stock(), O = s.g.sheets.Orders, real = O.getRange, rows = JSON.stringify(O.rows), log = s.g.sheets.InventoryLog.rows.length;
  let n = 0; O.getRange = function (...a) { const r = real.apply(this, a), w = r.setValues; r.setValues = function (v) { if (a[1] === OC('Order Status') + 1 && ++n === 1) throw new Error('Service error'); return w.call(this, v); }; return r; };
  let f; try { f = o.set('Cancelled'); } finally { delete O.getRange; }
  eq(f.failed.length, 1); ok(n >= 2, 'the status cells were put back'); eq([o.stock(), s.g.sheets.InventoryLog.rows.length], [after, log]); eq(JSON.stringify(O.rows), rows);
  eq(o.set('Cancelled').updated.length, 1); eq(o.stock(), after + 1); ok(o.state().every(x => x === 'Cancelled'));
});
t('cancel: a failed InventoryLog does not turn a saved cancel into an error', () => {
  const s = roundShop(), o = bookOne(s), a = o.stock(), I = s.g.sheets.InventoryLog, real = I.getRange; I.getRange = () => { throw new Error('Service error'); };
  let r; try { r = o.set('Cancelled'); } finally { I.getRange = real; }
  eq(r.updated.length, 1); eq(o.stock(), a + 1); ok(s.col('AuditLog', 'Action').includes('EDIT_ORDER_WARN'));
});
t('bundle discount: the new and the old name are both checked against the rules', () => {
  ['ส่วนลดพิเศษ (Bundle x)', 'ส่วนลดพิเศษ (Auto Bundle x)'].forEach(name => { let m = ''; try { bookOne(roundShop(), { discounts: [{ name, value: 100 }] }); } catch (e) { m = e.message; } ok(/ส่วนลด Bundle ไม่ตรงกับเงื่อนไข/.test(m), name + ': ' + m); });
});

// ----- วันเริ่ม/สิ้นสุดขายของสินค้า -----
const saleDay = d => ctx.Utilities.formatDate(new Date(Date.now() + d * 86400000), 'GMT+7', 'yyyy-MM-dd');
t('sale dates: open only inside the window (both days included), the sheet status is never changed, checkout refuses outside it', () => {
  const s = roundShop(); s.win(s.at(-48), s.at(48)); s.good('GET_ALL_DATA');
  const ph = s.g.sheets.Products.rows[0], all = s.g.ctx.getTableDataAsJson_(s.g.sheets.Products, true), p = all.find(x => x.Status === 'เปิด' && Number(x.Stock) > 1 && !/ของแถม/.test(x.Category)), b = s.g.ctx.getTableDataAsJson_(s.g.sheets.Branches, true)[0];
  ok(ph.includes('Sale Start') && ph.includes('Sale End'), 'columns');
  const row = () => s.g.sheets.Products.rows.find(r => r[0] === p.SKU), set = (a, z) => { row()[ph.indexOf('Sale Start')] = a; row()[ph.indexOf('Sale End')] = z; s.g.cache.remove('TABLE_Products'); };
  const seen = () => { const x = s.good('GET_ALL_DATA').products.find(q => q.SKU === p.SKU); return [x.Status, x['Sale State'] || '']; };
  let n = 0; const buy = () => s.call('CHECKOUT', { channel: b.Channel, branch: b['Branch Code'], customerName: 'ก', contactNumber: '0812345678', cart: [{ SKU: p.SKU, qty: 1, Price: p.Price, brandGifts: [], channelGifts: [] }], idCard: '1234567890121', clientRequestId: 'sale-' + (++n) });
  const dmy = d => { const x = saleDay(d).split('-'); return Number(x[2]) + '/' + Number(x[1]) + '/' + (Number(x[0]) + 543); };
  [[saleDay(1), '', 'upcoming'], ['', saleDay(-1), 'expired'], [saleDay(-9), saleDay(-2), 'expired'], [dmy(2), '', 'upcoming']].forEach(c => {
    set(c[0], c[1]); eq(seen(), ['ปิด', c[2]], c.join()); const r = buy(); eq([r.status, r.code], ['error', 'CART_CHANGED'], c.join() + JSON.stringify(r)); eq(row()[ph.indexOf('Status')], 'เปิด', 'sheet status kept');
  });
  eq(s.good('GET_TABLE', { tableName: 'Products' }).data.find(x => x.SKU === p.SKU).Status, 'เปิด', 'the products page sees the stored status');
  [['', ''], [saleDay(0), saleDay(0)], [saleDay(-1), saleDay(1)]].forEach(c => { set(c[0], c[1]); eq(seen(), ['เปิด', ''], c.join()); });
  eq(buy().status, 'success');
  row()[ph.indexOf('Status')] = 'ปิด'; set(saleDay(-1), saleDay(1)); eq(seen(), ['ปิด', ''], 'a closed product is not opened by its dates');
});
t('sale dates: product form saves, keeps, clears and validates them; a new SKU of the model gets the same dates', () => {
  const sh = Object.assign({}, flipShared, { Model: 'SALE M', 'Marketing Model': 'SALE M' }), v = [{ sku: 'SALE-1', color: 'A', stock: 1 }], col = k => ['Sale Start', 'Sale End'].map(c => pRow(k)[PC(c)]);
  ok(/ก่อนวันเริ่ม/.test(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, sh, { 'Sale Start': '2027-02-02', 'Sale End': '2027-02-01' }), variants: v }, admin).message));
  ok(/วันเริ่มขายไม่ถูกต้อง/.test(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, sh, { 'Sale Start': '2027-02-30' }), variants: v }, admin).message));
  unwrap(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, sh, { 'Sale Start': '2027-02-01', 'Sale End': '2027-02-09' }), variants: v }, admin)); eq(col('SALE-1'), ['2027-02-01', '2027-02-09']);
  unwrap(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, sh), variants: [{ sku: 'SALE-2', color: 'B', stock: 1 }] }, admin)); eq(col('SALE-2'), ['2027-02-01', '2027-02-09']);
  const up = x => api('UPDATE_PRODUCT_GROUP', { originalModel: 'SALE M', shared: Object.assign({}, sh, x), variants: v }, admin);
  unwrap(up({})); eq(col('SALE-1'), ['2027-02-01', '2027-02-09'], 'omitted = kept'); unwrap(up({ 'Sale Start': '', 'Sale End': '' })); eq(col('SALE-1'), ['', '']);
});
t('brand: saved, kept when the key is not sent, inherited by a new SKU, imported, guarded against formulas; an old sheet gets the column', () => {
  const sh = Object.assign({}, flipShared, { Model: 'BRAND M', 'Marketing Model': 'BRAND M' }), v = [{ sku: 'BR-1', color: 'A', stock: 1 }], b = k => pRow(k)[PC('Brand')], keep = JSON.stringify(sheets.Products.rows);
  try {
    unwrap(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, sh, { Brand: ' OPPO ' }), variants: v }, admin)); eq(b('BR-1'), 'OPPO');
    unwrap(api('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, sh), variants: [{ sku: 'BR-2', color: 'B', stock: 1 }] }, admin)); eq(b('BR-2'), 'OPPO');
    const up = x => unwrap(api('UPDATE_PRODUCT_GROUP', { originalModel: 'BRAND M', shared: Object.assign({}, sh, x), variants: v }, admin));
    up({}); eq(b('BR-1'), 'OPPO', 'omitted = kept'); up({ Brand: '=1+1' }); ok(!/^=/.test(b('BR-1')), b('BR-1')); up({ Brand: '' }); eq(b('BR-1'), '');
    const imp = (rows, update) => unwrap(api('IMPORT_PRODUCTS', { rows, dryRun: false, update }, admin));
    eq(imp([{ SKU: 'BR-1', Brand: 'vivo' }], true).updated, 1); eq(b('BR-1'), 'vivo');
    imp([{ SKU: 'BR-3', Model: 'BRAND M', Stock: '1' }, { SKU: 'BR-4', Model: 'BRAND N', Capacity: '1', Price: '1', Category: 'โมบาย', Stock: '1', Brand: 'Honor' }], false); eq([b('BR-3'), b('BR-4')], ['vivo', 'Honor']);
    ok(unwrap(api('GET_ALL_DATA', {}, sales)).products.some(p => p.SKU === 'BR-4' && p.Brand === 'Honor'));
    const ci = PC('Brand'); sheets.Products.rows.forEach(r => r.splice(ci, 1)); cache.remove('TABLE_Products'); api('GET_ALL_DATA', {}, admin);
    ok(sheets.Products.rows[0].includes('Brand'), 'column added'); eq(tbl('Products').find(p => p.SKU === 'BR-4').Stock.toString(), '1');
  } finally { sheets.Products.rows = JSON.parse(keep); cache.remove('TABLE_Products'); }
});
t('sale dates: SET_SALE_DATES sets, opens and clears chosen SKUs; Admin only; import adds and edits the dates', () => {
  const col = k => ['Sale Start', 'Sale End', 'Status'].map(c => pRow(k)[PC(c)]); setP('SALE-1', { Status: 'ปิด' });
  ok(/Admin only/.test(api('SET_SALE_DATES', { skus: ['SALE-1'], start: '2027-03-01' }, sales).message));
  [{ skus: [] }, { skus: ['NOPE'] }, { skus: ['SALE-1'], start: 'x' }, { skus: ['SALE-1'], start: '2027-03-02', end: '2027-03-01' }].forEach(p => eq(api('SET_SALE_DATES', p, admin).status, 'error', JSON.stringify(p))); eq(col('SALE-1'), ['', '', 'ปิด']);
  eq(unwrap(api('SET_SALE_DATES', { skus: ['SALE-1', 'NOPE'], start: '2027-03-01', end: '2027-03-05' }, admin)).updated, 1); eq(col('SALE-1'), ['2027-03-01', '2027-03-05', 'ปิด']);
  unwrap(api('SET_SALE_DATES', { skus: ['SALE-1'], start: '2027-03-01', open: true }, admin)); eq(col('SALE-1'), ['2027-03-01', '', 'เปิด']);
  setP('SALE-1', { Status: 'ปิด' }); unwrap(api('SET_SALE_DATES', { skus: ['SALE-1'], open: true }, admin)); eq(col('SALE-1'), ['', '', 'ปิด'], 'clearing never opens');
  const imp = (rows, update) => unwrap(api('IMPORT_PRODUCTS', { rows, dryRun: false, update }, admin));
  imp([{ SKU: 'SALE-1', 'Sale Start': '2570-04-01', 'Sale End': '2027-04-09' }], true); eq(col('SALE-1').slice(0, 2), ['2027-04-01', '2027-04-09']);
  eq(imp([{ SKU: 'SALE-1', 'Sale End': '2027-03-01' }], true).errors.length, 1, 'end before the stored start'); eq(col('SALE-1')[1], '2027-04-09');
  imp([{ SKU: 'SALE-3', Model: 'SALE M', Stock: '1' }], false); eq(col('SALE-3').slice(0, 2), ['2027-04-01', '2027-04-09'], 'blank = same as the model');
  sheets.Products.rows = sheets.Products.rows.filter(r => !/^SALE-/.test(r[0])); cache.remove('TABLE_Products');
});

console.log('== AUDIT FIXES (2026-12-27)');
// ----- ตัวช่วย -----
// ครั้งที่ n ที่เขียนชีตในรายการ (หรือยืนยันการเขียนด้วย flush) ล้ม ครั้งอื่นทำงานตามปกติ → { r: คำตอบ, writes: จำนวนครั้งทั้งหมด }
// flush ที่ล้ม = ข้อมูลลงชีตไปแล้วแต่ Google ตอบว่าไม่สำเร็จ (กรณีไม่ลงชีตเลยเหมือนการเขียนที่ล้ม)
const failWrite = (g, names, n, fn) => {
  const list = names.map(k => g.sheets[k]), P = Object.getPrototypeOf(list[0]), A = g.ctx.SpreadsheetApp, flush = A.flush; let writes = 0; const hit = () => { if (++writes === n) throw new Error('Service error'); };
  A.flush = hit;
  list.forEach(sh => {
    sh.getRange = function (...a) { const r = P.getRange.apply(this, a); ['setValue', 'setValues', 'clearContent'].forEach(m => { const real = r[m]; r[m] = function (...x) { hit(); return real.apply(this, x); }; }); return r; };
    ['appendRow', 'deleteRow', 'deleteRows', 'moveColumns'].forEach(m => { sh[m] = function (...x) { hit(); return P[m].apply(this, x); }; });
  });
  try { return { r: fn(), writes }; } finally { A.flush = flush; list.forEach(sh => ['getRange', 'appendRow', 'deleteRow', 'deleteRows', 'moveColumns'].forEach(m => { delete sh[m]; })); }
};
// ให้ล้มทีละจุดจนกว่างานจะผ่านโดยไม่ล้ม: check(คำตอบ, จุดที่ล้ม) หลังการล้มแต่ละครั้ง แล้วคืนข้อมูลก่อนลองจุดถัดไป; คืนจำนวนจุดที่ลอง
const failEverywhere = (g, names, run, check) => {
  const keep = Object.keys(g.sheets).map(k => [k, g.sheets[k].rows.map(r => r.slice()), Object.assign({}, g.sheets[k].fmt)]);
  const back = () => { Object.keys(g.sheets).forEach(k => { if (!keep.some(x => x[0] === k)) delete g.sheets[k]; }); keep.forEach(([k, rows, fmt]) => { g.sheets[k].rows = rows.map(r => r.slice()); g.sheets[k].fmt = Object.assign({}, fmt); g.cache.remove('TABLE_' + k); }); };
  for (let n = 1; n < 80; n++) { const f = failWrite(g, names, n, run); if (f.writes < n) return n - 1; check(f.r, 'write ' + n + ' failed, answer ' + JSON.stringify(f.r)); back(); }
  throw new Error('never finished');
};
// ร้านที่เซลล์ทำงานเหมือนชีตจริง (strictCells ใน gasmock.js) + พนักงานขายหนึ่งคน; SPY = สูตรที่ดึงช่องรหัสผ่านของแอดมิน
const SPY = '=Members!B2';
const addMember = (s, u, role, branch) => { s.good('SAVE_RECORD', { tableName: 'Members', data: { Username: u, Password: 'Pass1234!', Role: role, Name: u, 'Branch Code': branch } }); return s.call('LOGIN', { username: u, password: 'Pass1234!' }, null).user; };
const strictShop = () => {
  const s = roundShop({ strict: true }), sale = addMember(s, 'sale', 'Sales', s.g.ctx.getTableDataAsJson_(s.g.sheets.Branches, true)[0]['Branch Code']);
  return Object.assign(s, { sale, asSale: Object.assign({}, s, { good: (a, p) => unwrap(s.call(a, p, sale)) }) });
};
const typedAll = v => Object.fromEntries(['customerName', 'contactPhone', 'email', 'codeHandraiser', 'promo', 'bkStaffName', 'bkPhone', 'customerInterests', 'remark', 'receiptNo', 'preOrderNo', 'pickupDate'].map(k => [k, v]));

// ----- ข้อ 1: ข้อความที่ขึ้นต้นด้วย = ต้องเป็นข้อความเสมอ -----
t('formula guard: what a salesperson types into a booking stays text after status changes, an edit and a failed write', () => {
  [SPY, ' ' + SPY].forEach(typed => {
  const s = strictShop(), o = bookOne(s.asSale, typedAll(typed)), none = why => eq(s.g.formulas(), [], why), secret = s.g.sheets.Members.rows[1][1];
  const seen = u => unwrap(s.call('GET_TABLE', { tableName: 'Orders' }, u)).data.find(r => r.OrderID === o.id);
  none('just booked');
  ['Paid', 'Delivered'].forEach(st => { eq(o.set(st).updated, [o.id]); none('status ' + st); });
  eq([seen(s.sale).Remark, seen(s.sale)['Customer Name']], [typed, typed]); ok(!JSON.stringify(seen(s.sale)).includes(secret), 'the password cell must not be readable');
  // แบบเดียวกับฟอร์ม "ตารางละเอียด": ส่งทุกช่องของแถวตามที่ตารางแสดง
  const form = over => { const row = seen(); return { data: Object.assign({}, row, { _rowIndex: String(row._rowIndex), _orig: { id: o.id, sku: row.SKU } }, over) }; };
  s.good('UPDATE_FULL_ORDER', form({ Remark: 'แก้แล้ว' })); none('edited'); eq([seen().Remark, seen()['Customer Name'], seen()['Order Status']], ['แก้แล้ว', typed, 'Delivered']);
  const before = JSON.stringify(seen()), edit = form({ Remark: '=1+1', Staff: 'ก', 'Order Status': 'Paid' });
  ok(failEverywhere(s.g, ['Orders'], () => s.call('UPDATE_FULL_ORDER', edit), (r, why) => { none(why); eq(JSON.stringify(seen()) === before, r.status === 'error', why); }) >= 3); none('saved after the failures');
  });
});
t('formula guard: approving a document does not turn text a salesperson typed into a formula', () => {
  const s = strictShop(); const id = unwrap(s.call('SAVE_INVOICE', { data: { invoiceNo: 'QT-1', custName: 'ก', remarks: SPY, itemsJson: JSON.stringify([{ desc: 'x', qty: 1, price: 1 }]) } }, s.sale)).invoiceId, I = s.g.sheets.Invoices, c = I.rows[0].indexOf('Remarks');
  eq(s.g.formulas(), []); I.rows[1][c] = SPY; /* ข้อความที่เก็บโดยไม่มี ' นำหน้า */ s.good('APPROVE_INVOICE', { invoiceId: id }); eq(s.g.formulas(), []); eq(I.rows[1][I.rows[0].indexOf('Status')], 'อนุมัติแล้ว');
});
t('formula guard: the request id sent by the page is stored as text', () => { const s = strictShop(); bookOne(s.asSale, { clientRequestId: SPY }); eq(s.g.formulas(), []); });
t('formula guard: stored text that starts with = stays text in every action that writes stored rows back', () => {
  const s = strictShop(), E = '=1+1', none = why => eq(s.g.formulas(), [], why), sh = { Model: '=EQ', Category: 'โมบาย', Status: 'เปิด', Price: 100, 'Original Price': '', Channel: 'ALL' };
  ['Marketing Model', 'Brand', 'Capacity', 'Product Group', 'Unit'].concat(s.g.ctx.PRODUCT_SPEC_COLS_).forEach(c => { sh[c] = E; });
  const v = (sku, color) => ({ sku, color, stock: 3 });
  s.good('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, sh), variants: [v('EQ-1', E)] }); none('new product');
  s.good('BULK_UPDATE_PRODUCTS', { updates: [{ SKU: 'EQ-1', Price: 200 }] }); none('quick edit');
  s.good('SAVE_PRODUCT_GROUP', { shared: { Model: '=EQ' }, variants: [v('EQ-2', 'ดำ')] }); none('new colour of a stored model');
  s.good('UPDATE_PRODUCT_GROUP', { originalModel: '=EQ', shared: Object.assign({}, sh, { Price: 300 }), variants: [v('EQ-1', E), v('EQ-2', 'ดำ'), v('EQ-3', 'ขาว')] }); none('product form');
  s.good('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, sh, { Model: 'EQ2' }), variants: [v('EQ2-1', 'ดำ')] }); s.good('IMPORT_PRODUCTS', { rows: [{ SKU: 'EQ2-2', Model: 'EQ2', Stock: '1' }], dryRun: false }); none('import');
  bookOne(s, { cart: [{ SKU: 'EQ-1', qty: 1, Price: 300, brandGifts: [], channelGifts: [] }] }); none('booking a product whose name starts with =');
  const T = s.g.sheets.Target; T._set(1, 3, 'หมายเหตุ'); T._set(2, 3, "'" + E); s.good('ROUND_SAVE', { name: 'B', start: s.at(800), end: s.at(900), targets: [['ALL BRANCHES', 20]] });
  s.good('ROUND_START', { id: s.list().find(r => r.name === 'B').id }); eq([String(T._get(2, 2)), T._get(2, 3)], ['20', E]); none('round switch');
  s.good('NEWS_LIST'); const cat = s.good('NEWS_CAT_SAVE', { name: 'B' }).id; ['x', 'y'].forEach(title => s.good('NEWS_SAVE', { title, category: 'B' }));
  s.g.sheets.News.fmt = {}; s.g.sheets.News.rows[1][1] = E; s.good('NEWS_CAT_SAVE', { id: cat, name: 'C' }); none('news category renamed'); eq(s.col('News', 'Category'), [E, 'C']);
});
t('status change: only the status cells are written, so a column the shop added with its own formula keeps working', () => {
  const s = strictShop(), o = bookOne(s.asSale), O = s.g.sheets.Orders, c = O.rows[0].length + 1, st = O.rows[0].indexOf('Order Status'), rest = () => JSON.stringify(O.rows.map(r => r.filter((v, i) => i !== st)));
  O._set(1, c, 'ของร้าน'); O._set(2, c, '=Members!C2'); const before = rest();
  o.set('Paid'); eq(rest(), before); eq(o.state(), ['Paid']); o.set('Cancelled'); eq(rest(), before); eq(o.state(), ['Cancelled']);
});

// ----- ข้อ 2 และ 8: แก้ทั้งรุ่น -----
// รุ่นที่แต่ละสีตั้งค่าไม่เหมือนกัน และชีตมีคอลัมน์ที่ร้านเพิ่มเอง; edit() ส่งแบบเดียวกับฟอร์ม: ค่าในฟอร์ม + ค่าที่ฟอร์มโหลดมา (จากสีแรก)
const mixShop = () => {
  const s = roundShop(), P = s.g.sheets.Products, C = n => P.rows[0].indexOf(n), row = k => P.rows.find(r => r[C('SKU')] === k), put = (k, o) => { Object.keys(o).forEach(n => { row(k)[C(n)] = o[n]; }); s.g.cache.remove('TABLE_Products'); };
  const was = { Model: 'MIX', 'Marketing Model': 'Mix One', Brand: 'Mixo', 'Product Group': 'MX', Capacity: '256GB', Unit: 'เครื่อง', Category: 'โมบาย', Status: 'เปิด', Channel: 'ALL', Price: '10000', 'Original Price': '', Battery: '4500 mAh', 'Sale Start': '', 'Sale End': '', 'Image URL': '' };
  const v = (sku, color, orig) => ({ sku, color, stock: 5, origSku: orig === undefined ? sku : orig, stockWas: orig === '' ? undefined : 5 }), all = [v('MIX-1', 'ดำ'), v('MIX-2', 'ขาว'), v('MIX-3', 'ฟ้า')];
  s.good('SAVE_PRODUCT_GROUP', { shared: Object.assign({}, was), variants: all });
  P.rows.forEach((r, i) => { r.push(i ? '' : 'หมายเหตุร้าน'); });
  put('MIX-2', { Price: 12000, Status: 'ปิด', 'Sale Start': '2027-02-01', 'หมายเหตุร้าน': 'เครื่องโชว์' }); put('MIX-3', { Price: 14000, Battery: '5000 mAh' });
  const col = (n, keys) => (keys || ['MIX-1', 'MIX-2', 'MIX-3']).map(k => (row(k) ? String(row(k)[C(n)]) : null)), own = () => ['Price', 'Status', 'Sale Start', 'Battery', 'หมายเหตุร้าน'].map(n => col(n));
  const edit = (change, variants, more) => s.call('UPDATE_PRODUCT_GROUP', Object.assign({ originalModel: 'MIX', shared: Object.assign({}, was, change), sharedWas: Object.assign({}, was), variants: variants || all }, more));
  return Object.assign(s, { P, row, put, col, own, edit, v, all });
};
const OWN = [['10000', '12000', '14000'], ['เปิด', 'ปิด', 'เปิด'], ['', '2027-02-01', ''], ['4500 mAh', '5000 mAh', '5000 mAh'], ['', 'เครื่องโชว์', '']]; OWN[3][1] = '4500 mAh';
t('product form: what differs between the colours stays, a changed field goes to every colour', () => {
  const s = mixShop(); eq(s.own(), OWN, 'fixture');
  unwrap(s.edit({})); eq(s.own(), OWN, 'saved without changes');
  unwrap(s.edit({ Display: '6.7 นิ้ว' })); eq(s.col('Display'), ['6.7 นิ้ว', '6.7 นิ้ว', '6.7 นิ้ว']); eq(s.own(), OWN, 'another field changed');
  unwrap(s.edit({ Price: '11000', 'Sale End': '2027-03-01' })); eq([s.col('Price'), s.col('Sale End')], [['11000', '11000', '11000'], ['2027-03-01', '2027-03-01', '2027-03-01']]); eq(s.own().slice(1), OWN.slice(1), 'only the changed fields');
});
t('product form: a page that does not say what it loaded still sets every colour (an old page left open)', () => {
  const s = mixShop(); unwrap(s.edit({}, null, { sharedWas: undefined })); eq(s.own().slice(0, 4), [['10000', '10000', '10000'], ['เปิด', 'เปิด', 'เปิด'], ['', '', ''], ['4500 mAh', '4500 mAh', '4500 mAh']]);
});
t('product form: a new colour takes the values in the form, a renamed SKU keeps its own, a removed one goes, the rows keep their place', () => {
  const s = mixShop(), keys = ['MIX-1', 'MIX-2B', 'MIX-4']; unwrap(s.edit({}, [s.v('MIX-2B', 'ขาวมุก', 'MIX-2'), s.v('MIX-4', 'เขียว', ''), s.v('MIX-1', 'ดำ')]));
  eq([s.col('Price', keys), s.col('Status', keys), s.col('หมายเหตุร้าน', keys)], [['10000', '12000', '10000'], ['เปิด', 'ปิด', 'เปิด'], ['', 'เครื่องโชว์', '']]); eq(s.col('SKU'), ['MIX-1', null, null]);
  ok(/ขาวมุก/.test(s.col('Product Name', ['MIX-2B'])[0])); eq(s.g.sheets.Products.rows.map(r => r[0]).filter(x => /^MIX/.test(x)), keys);
});
t('product form: a cell of one colour that is blank gets the value the form shows (price, capacity, category, status, channel, shop name); the sale dates are checked for every colour', () => {
  const s = mixShop(), need = ['Capacity', 'Category', 'Status', 'Channel', 'Marketing Model'], blank = { Price: '' }; need.forEach(c => { blank[c] = ''; });
  s.put('MIX-2', blank); unwrap(s.edit({})); eq([s.col('Price'), need.map(c => s.col(c)[1])], [['10000', '10000', '14000'], need.map(c => s.col(c)[0])]); ok(need.every(c => s.col(c)[1]), 'fixture: the first colour has them');
  const before = JSON.stringify(s.P.rows), r = s.edit({ 'Sale End': '2027-01-15' }); ok(r.status === 'error' && /วันเริ่มขาย/.test(r.message) && /MIX-2/.test(r.message), JSON.stringify(r)); eq(JSON.stringify(s.P.rows), before);
});
t('product form: whichever write fails, no colour is lost: an error leaves the old rows, a SKU that could not be removed is named', () => {
  const s = mixShop(), before = JSON.stringify(s.P.rows), save = () => s.edit({ Price: '11000', Display: '6.7' }, [s.all[0], s.all[2], s.v('MIX-4', 'เขียว', '')]), kept = ['MIX-1', 'MIX-3', 'MIX-4'];
  const tried = failEverywhere(s.g, ['Products', 'AuditLog'], save, (r, why) => {
    if (r.status === 'error') { eq(JSON.stringify(s.P.rows), before, why); return; }
    eq(s.col('Price', kept), ['11000', '11000', '11000'], why); eq(s.col('SKU', ['MIX-2'])[0] === null, !(r.notRemoved || []).length, why); if (s.col('SKU', ['MIX-2'])[0]) eq(r.notRemoved, ['MIX-2'], why);
  });
  ok(tried >= 4, 'tried ' + tried); eq([s.col('Price', kept), s.col('SKU', ['MIX-2'])], [['11000', '11000', '11000'], [null]]);
});

// ----- ข้อ 8: เขียนไม่ครบเมื่อ Google ขัดข้อง -----
const LOGS = ['InventoryLog', 'AuditLog'];
t('checkout: whichever write fails, the answer matches the sheet: an error leaves nothing behind, a saved booking is answered as saved', () => {
  const s = offShop(), first = bookOne(s, OFF1), had = first.stock(), rows = () => s.g.sheets.Orders.getLastRow(), old = rows();
  const run = () => { try { return { status: 'success', id: bookOne(s, OFF1).id }; } catch (e) { return { status: 'error', message: e.message }; } };
  ok(failEverywhere(s.g, ['Products', 'Orders'].concat(LOGS), run, (r, why) => { const saved = rows() > old; eq([r.status, first.stock()], [saved ? 'success' : 'error', saved ? had - 1 : had], why); }) >= 5);
});
t('cancel: whichever write fails, the answer, the rows and the stock agree', () => {
  const s = offShop(), o = bookOne(s, OFF1), had = o.stock();
  ok(failEverywhere(s.g, ['Products', 'Orders'].concat(LOGS), () => o.set('Cancelled'), (r, why) => { const st = o.state(), done = st.every(x => x === 'Cancelled'); ok(done || st.every(x => x === 'Pending'), why + ' ' + st); eq([r.updated.length, o.stock()], done ? [1, had + 1] : [0, had], why); }) >= 5);
});
t('delete an order: whichever write fails, the rows and the stock agree, also when the rows are not next to each other', () => {
  [false, true].forEach(mixed => {
    const s = offShop(), o = bookOne(s, OFF1), other = bookOne(s, OFF1), O = s.g.sheets.Orders, had = o.stock(), main = O.rows.find(r => r[0] === o.id && Number(r[OC('Unit Price')]) > 0)[OC('SKU')];
    if (mixed) O.rows = [O.rows[0]].concat([1, 3, 2, 4].map(i => O.rows[i]));
    const left = id => O.rows.filter(r => r[0] === id), n = left(o.id).length; eq([n, left(other.id).length], [2, 2]);
    const tried = failEverywhere(s.g, ['Products', 'Orders'].concat(LOGS), () => s.call('DELETE_RECORD', { tableName: 'Orders', idValue: o.id }), (r, why) => {
      const now = left(o.id), back = now.some(x => x[OC('SKU')] === main) ? 0 : 1; if (!mixed) ok(now.length === 0 || now.length === n, 'half an order is left: ' + why);
      eq([r.status, o.stock(), left(other.id).length], [now.length ? 'error' : 'success', had + back, 2], why);
    });
    ok(tried >= 5, 'tried ' + tried); eq([left(o.id).length, left(other.id).length, o.stock()], [0, 2, had + 1]);
  });
});
t('quick edit: only the changed cells of the ticked SKUs are written; whichever write fails, nothing is changed', () => {
  const s = mixShop(), rest = () => JSON.stringify(s.P.rows.map(r => r.filter((v, i) => i !== s.P.rows[0].indexOf('Price') || !/^MIX-[13]$/.test(r[0]))));
  const other = rest(); s.good('BULK_UPDATE_PRODUCTS', { updates: [{ SKU: 'MIX-1', Price: 9000 }, { SKU: 'MIX-3', Price: '9500' }] }); eq([s.col('Price'), rest()], [['9000', '12000', '9500'], other]);
  const before = JSON.stringify(s.P.rows), tried = failEverywhere(s.g, ['Products', 'AuditLog'], () => s.call('BULK_UPDATE_PRODUCTS', { updates: [{ SKU: 'MIX-1', Price: 1, Status: 'ปิด', 'Stock Add': 2 }, { SKU: 'MIX-3', Price: 3, 'Original Price': 5 }] }), (r, why) => { eq(JSON.stringify(s.P.rows) === before, r.status === 'error', why); });
  ok(tried >= 5, 'tried ' + tried); eq([s.col('Price'), s.col('Stock'), s.col('Status')], [['1', '12000', '3'], ['7', '5', '5'], ['ปิด', 'ปิด', 'เปิด']]);
});
t('audit log: when it cannot be written, saved work is still answered as saved and people can still log in', () => {
  const s = roundShop(), o = bookOne(s), A = s.g.sheets.AuditLog; addMember(s, 'mg', 'Manager', 'ALL'); A.appendRow = () => { throw new Error('Service error'); };
  try {
    eq(s.call('LOGIN', { username: 'mg', password: 'Pass1234!' }, null).status, 'success'); eq(o.set('Paid').updated, [o.id]); bookOne(s);
    s.good('SAVE_RECORD', { tableName: 'Interests', data: { 'Interest Name': 'กล้อง', Status: 'เปิด' } }); s.good('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings: { CampaignName: 'A' } });
  } finally { delete A.appendRow; }
});

// ----- ข้อ 17: บทบาทที่พิมพ์ในชีตไม่ตรงตัว -----
const roleShop = () => {
  const s = roundShop(), B = s.g.ctx.getTableDataAsJson_(s.g.sheets.Branches, true), M = s.g.sheets.Members, at = n => M.rows[0].indexOf(n), put = (u, v) => { M.rows.find(r => r[at('Username')] === u)[at('Role')] = v; };
  const far = B.find(b => b['Branch Code'] !== B[0]['Branch Code']), sale = addMember(s, 'sale', 'Sales', B[0]['Branch Code']), login = u => s.call('LOGIN', { username: u, password: 'Pass1234!' }, null), role = u => M.rows.find(r => r[at('Username')] === u)[at('Role')];
  return Object.assign(s, { put, sale, login, role, mine: bookOne(s), other: bookOne(s, { branch: far['Branch Code'], channel: far.Channel }) });
};
t('roles: a role typed in the sheet with other capitals or spaces is that role and nothing more', () => {
  ['sales', ' SALES '].forEach(typed => {
    const s = roleShop(); s.put('sale', typed); eq(s.login('sale').user.Role, 'Sales'); const row = s.g.sheets.Orders.rows.findIndex(r => r[0] === s.other.id) + 1;
    [['UPDATE_FULL_ORDER', { data: { _rowIndex: row, Remark: 'x' } }], ['DELETE_RECORD', { tableName: 'Orders', idValue: s.other.id }], ['GET_TABLE', { tableName: 'Members' }]].forEach(a => eq(s.call(a[0], a[1], s.sale).status, 'error', typed + ' ' + a[0]));
    ok(s.g.sheets.Orders.rows.some(r => r[0] === s.other.id), 'the order is still there'); eq(unwrap(s.call('GET_TABLE', { tableName: 'Orders' }, s.sale)).data.map(r => r.OrderID), [s.mine.id], 'own branch only');
    eq(unwrap(s.call('GET_ALL_DATA', {}, s.sale)).members.map(m => m.Username), ['sale'], 'own branch members only');
    eq(s.good('GET_ALL_DATA').members.find(m => m.Username === 'sale').Role, 'Sales', 'the member list of the page');
  });
  const s = roleShop(); s.put('admin', 'admin '); s.good('GET_TABLE', { tableName: 'Members' }); eq(s.g.ctx.setupDatabase(s.admin).status, 'success');
});
t('roles: a role the system does not know has no access: login says why without counting a wrong password, an open page goes back to login', () => {
  ['Saless', '', 'ผู้จัดการ'].forEach(typed => {
    const s = roleShop(); s.put('sale', typed); const l = s.login('sale'); ok(l.status === 'error' && !l.user && /บทบาท/.test(l.message) && /ผู้ดูแล/.test(l.message), JSON.stringify(l)); eq([s.g.cache.get('LOGIN_FAIL_sale'), s.g.cache.get('LOGIN_FAIL_ALL')], [null, null]);
    ['GET_ALL_DATA', 'GET_ADVANCED_DASHBOARD'].forEach(a => ok(/^Invalid User Session/.test(s.call(a, {}, s.sale).message), typed + ' ' + a)); eq(s.call('LOGIN', { username: 'sale', password: 'wrong' }, null).message, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  });
});
t('roles: saving a member stores the exact spelling, an unknown role can be corrected, the last Admin rule counts a misspelled Admin', () => {
  const s = roleShop(), save = (u, role, more) => s.call('SAVE_RECORD', { tableName: 'Members', data: Object.assign({ _rowIndex: s.g.sheets.Members.rows.findIndex(r => r[0] === u) + 1, _orig: { id: u }, Username: u, Password: '', Role: role, Name: u, 'Branch Code': 'ALL', 'Accessible Menus': '*' }, more) });
  s.put('sale', 'sales '); unwrap(save('sale', 'sales ')); eq(s.role('sale'), 'Sales'); s.put('sale', 'Saless'); eq(save('sale', 'Boss').status, 'error'); unwrap(save('sale', 'Manager')); eq(s.role('sale'), 'Manager');
  s.put('admin', 'ADMIN'); const r = save('admin', 'Sales'); ok(r.status === 'error' && /Admin อย่างน้อย 1/.test(r.message), JSON.stringify(r)); s.put('sale', ' admin'); unwrap(save('admin', 'Manager')); eq(s.role('admin'), 'Manager');
});

// ----- ข้อ 12: หนึ่งเลขที่ต่อหนึ่งเอกสาร -----
const docShop = () => {
  const s = roundShop(), sale = addMember(s, 'sale', 'Sales', s.g.ctx.getTableDataAsJson_(s.g.sheets.Branches, true)[0]['Branch Code']), day = s.g.ctx.Utilities.formatDate(new Date(), 'GMT+7', 'yyMMdd');
  const save = (invoiceNo, u, more) => s.call('SAVE_INVOICE', { data: Object.assign({ invoiceNo: invoiceNo, custName: 'ลูกค้า', itemsJson: JSON.stringify([{ desc: 'x', qty: 1, price: 1 }]) }, more) }, u);
  return Object.assign(s, { sale, save, made: (no, u) => unwrap(save(no, u)).invoiceNo, nos: () => s.col('Invoices', 'Invoice No'), no: n => 'INV-' + day + '-' + n });
};
t('documents: one saved without a number gets the next number of the day, whoever saves it', () => {
  const s = docShop(); eq([s.made(''), s.made('', s.sale), s.made('  ')], ['001', '002', '003'].map(s.no)); eq(s.nos(), ['001', '002', '003'].map(s.no), 'the answer is what the sheet holds');
  ['INV-200101-950', 'QT-77', s.no('009').toLowerCase()].forEach(n => s.made(n)); eq(s.made(''), s.no('010'), 'numbers of other days and other forms do not count');
  s.made(s.no('999')); eq([s.made(''), s.made('')], [s.no('1000'), s.no('1001')]);
  s.made(s.no('999999')); for (let i = 0; i < 3; i++) s.made(''); const all = s.nos(); eq(new Set(all).size, all.length, 'never twice, even after a number typed far ahead');
});
t('documents: the number of a deleted document is not given again (it may be printed already), but may be typed by hand', () => {
  const s = docShop(), del = d => unwrap(s.call('DELETE_INVOICE', { invoiceId: d.invoiceId })), a = [1, 2, 3].map(() => unwrap(s.save('')));
  del(a[2]); eq(s.made(''), s.no('004')); del(a[0]); del(a[1]); eq([s.made(''), s.nos()], [s.no('005'), ['004', '005'].map(s.no)]); eq(s.made(s.no('002')), s.no('002'));
  const bad = s.save('', undefined, { itemsJson: '[]' }); eq([bad.status, s.made('')], ['error', s.no('006')], 'a refused document uses no number');
});
t('documents: a typed number that another document has is refused for everyone and nothing is written', () => {
  const s = docShop(); s.made('QT-1'); s.made(''); const before = JSON.stringify(s.g.sheets.Invoices.rows);
  ['QT-1', ' qt-1 ', s.no('001')].forEach(n => [undefined, s.sale].forEach(u => { const r = s.save(n, u); ok(r.status === 'error' && /ใช้แล้ว/.test(r.message) && r.message.includes(n.trim()), JSON.stringify([n, r])); }));
  eq(JSON.stringify(s.g.sheets.Invoices.rows), before);
});
t('documents: an edit keeps its number, may take a free one but not a used one; old documents that share a number can still be edited', () => {
  const s = docShop(), a = unwrap(s.save('')), b = unwrap(s.save('QT-2', s.sale)), edit = (d, no, u) => s.save(no, u, { invoiceId: d.invoiceId, custName: 'แก้แล้ว' });
  eq([unwrap(edit(a, a.invoiceNo)).invoiceNo, unwrap(edit(b, 'qt-2', s.sale)).invoiceNo], [a.invoiceNo, 'qt-2'], 'its own number');
  [[a, 'QT-2'], [a, ''], [b, a.invoiceNo, s.sale]].forEach(x => eq(edit(...x).status, 'error', JSON.stringify(x[1]))); eq(s.nos(), [a.invoiceNo, 'qt-2']);
  eq(unwrap(edit(b, 'QT-3', s.sale)).invoiceNo, 'QT-3'); eq(s.made('QT-2'), 'QT-2', 'a number nobody has any more is free');
  const R = s.g.sheets.Invoices.rows, c = R[0].indexOf('Invoice No'); R[1][c] = R[2][c] = 'OLD-1'; unwrap(edit(a, 'OLD-1')); unwrap(edit(b, 'OLD-1', s.sale)); eq(s.nos(), ['OLD-1', 'OLD-1', 'QT-2']);
});

// ----- ข้อ 13: เลขที่ขึ้นต้นด้วย 0 และรอบรับเครื่องแบบ 1-5 ต้องเก็บตามที่พิมพ์ -----
const NO_COLS = { contactPhone: 'Contact Number', bkPhone: 'Booking Phone', codeHandraiser: 'Code Handraiser', receiptNo: 'Receipt No', preOrderNo: 'Pre Order No', pickupDate: 'Pickup Date' };
const typedShop = typed => {
  const s = strictShop(), o = bookOne(s.asSale, typed), row = () => s.g.sheets.Orders.rows.find(r => r[0] === o.id), seen = () => unwrap(s.call('GET_TABLE', { tableName: 'Orders' })).data.find(r => r.OrderID === o.id);
  // แบบเดียวกับฟอร์ม "ตารางละเอียด": ส่งทุกช่องของแถวตามที่ตารางแสดง
  const form = over => { const r = seen(); return { data: Object.assign({}, r, { _rowIndex: String(r._rowIndex), _orig: { id: o.id, sku: r.SKU } }, over) }; };
  return Object.assign(s, { o, row, seen, form, cells: () => Object.fromEntries(Object.keys(NO_COLS).map(k => [k, row()[OC(NO_COLS[k])]])) });
};
t('booking numbers: the sheet keeps them as typed (leading zeros, 1-5, -, +66) after booking, a status change and an edit', () => {
  [{ contactPhone: '0812345678', bkPhone: '0899999999', codeHandraiser: '007', receiptNo: '00123', preOrderNo: '0045', pickupDate: '1-5' },
    { contactPhone: '+66812345678', bkPhone: '-', codeHandraiser: '-', receiptNo: '+5', preOrderNo: '@7', pickupDate: '5-1' }].forEach(typed => {
    const s = typedShop(typed); eq(s.cells(), typed, 'booked'); s.o.set('Paid'); eq(s.cells(), typed, 'status changed');
    s.good('UPDATE_FULL_ORDER', s.form({ Remark: 'แก้หมายเหตุ' })); eq(s.cells(), typed, 'another field edited');
    s.good('UPDATE_FULL_ORDER', s.form({ 'Receipt No': '000777', 'Pre Order No': '-', 'Pickup Date': '2-6' })); eq(s.cells(), Object.assign({}, typed, { receiptNo: '000777', preOrderNo: '-', pickupDate: '2-6' }), 'edited');
    eq(s.g.formulas(), []);
  });
});
t('booking numbers: an older booking whose cells the sheet already turned into a number or a date is left alone, and looks the same after a failed edit', () => {
  const s = typedShop({ preOrderNo: '15555', pickupDate: '1-5' }), old = new Date(2026, 4, 1); old.display = '1-5'; s.row()[OC('Pre Order No')] = 15555; s.row()[OC('Pickup Date')] = old;
  ['Pre Order No', 'Pickup Date'].forEach(c => { delete s.g.sheets.Orders.fmt['2:' + (OC(c) + 1)]; });
  s.good('UPDATE_FULL_ORDER', s.form({ Remark: 'x' })); eq([s.row()[OC('Pre Order No')], s.row()[OC('Pickup Date')] === old], [15555, true]);
  const before = JSON.stringify(s.seen()), edit = s.form({ 'Pre Order No': '0015555', 'Pickup Date': '2-5' });
  ok(failEverywhere(s.g, ['Orders'], () => s.call('UPDATE_FULL_ORDER', edit), (r, why) => { eq(JSON.stringify(s.seen()) === before, r.status === 'error', why); }) >= 3); eq([s.row()[OC('Pre Order No')], s.row()[OC('Pickup Date')]], ['0015555', '2-5']);
});
t('booking numbers: a branch code such as 001 stays 001 in the booking, so the staff of that branch see it', () => {
  const s = strictShop(); ['Branches', 'Members'].forEach(n => { const R = s.g.sheets[n].rows, c = R[0].indexOf('Branch Code'), code = s.sale['Branch Code']; R.forEach(r => { if (r[c] === code) r[c] = '001'; }); s.g.cache.remove('TABLE_' + n); });
  const o = bookOne(s.asSale); eq(unwrap(s.call('GET_TABLE', { tableName: 'Orders' }, s.sale)).data.map(r => [r.OrderID, r['Branch Code']]), [[o.id, '001']]);
});

// ----- ข้อ 14: ของแถมชื่อเดียวกันมีสองรหัส (คนละล็อต) -----
const twinShop = () => {
  const s = roundShop({ strict: true }), P = s.g.sheets.Products, h = P.rows[0], c = n => h.indexOf(n), row = sku => P.rows.find(r => String(r[c('SKU')]) === sku);
  const set = (sku, o) => { Object.keys(o).forEach(k => { row(sku)[c(k)] = o[k]; }); s.g.cache.remove('TABLE_Products'); };
  [['00111', 5], ['00222', 3]].forEach(([sku, n]) => { P.rows.push(row('GF-SHOP-BAG').slice()); P.rows[P.rows.length - 1][c('SKU')] = sku; set(sku, { 'Product Name': 'HERO CAM', Model: 'HERO', 'Product Group': 'IP CAMERA', Stock: n }); });
  const rule = v => { const G = s.g.sheets.GiftMappings; G.rows.find(r => r[0] === 'GM-001')[G.rows[0].indexOf('Channel Gifts')] = v; s.g.cache.remove('TABLE_GiftMappings'); }; rule('ip camera');
  const stock = (...skus) => (skus.length ? skus : ['00111', '00222']).map(k => Number(row(k)[c('Stock')]));
  // จองมือถือ 1 เครื่องพร้อมของแถมช่องทาง -> แถวของแถมในใบจอง [SKU, ชื่อ, จำนวน, หมายเหตุ] หรือคำตอบที่ไม่สำเร็จ
  const book = (...gifts) => {
    const r = s.call('CHECKOUT', { channel: 'Retail', branch: 'B01', customerName: 'ก', contactPhone: '0812345678', idCard: 'AB123456', cart: [{ SKU: 'SKU-S24U', qty: 1, Price: 46900, brandGifts: [], channelGifts: gifts }], clientRequestId: 'g' + Math.random() });
    if (r.status !== 'success') return r;
    s.last = r.orderId; return s.g.sheets.Orders.rows.filter(x => x[0] === r.orderId && x[OC('SKU')] !== 'SKU-S24U').map(x => ['SKU', 'Product Name', 'Qty', 'Remark'].map(k => x[OC(k)]));
  };
  return Object.assign(s, { set, rule, stock, book });
};
const HERO = (sku, qty) => Object.assign({ name: 'HERO CAM', qty: qty || 1 }, sku ? { sku } : {});
t('gifts with one name and two codes: the ticked code is the one in the booking, and its stock goes down and comes back', () => {
  const s = twinShop();
  eq(s.book(HERO('00222')), [['00222', 'HERO CAM', 1, '']]); eq(s.stock(), [5, 2]);
  const log = s.g.sheets.InventoryLog.rows; eq(log[log.length - 1].slice(2, 5), ['00222', 'GIFT', -1]);
  s.good('SET_ORDER_STATUS', { orderIds: [s.last], status: 'Cancelled' }); eq(s.stock(), [5, 3], 'cancelled');
  eq(s.book(HERO('00111')), [['00111', 'HERO CAM', 1, '']]); eq(s.stock(), [4, 3]);
});
t('gifts with one name and two codes: a page that sends no code (opened before the update) gets a code that has stock', () => {
  const s = twinShop(); s.set('00111', { Stock: 0 });
  eq(s.book(HERO()), [['00222', 'HERO CAM', 1, '']]); eq(s.stock(), [0, 2]);
});
t('gifts with one name and two codes: the ticked code ran out or was closed before saving = the other code; none left = the ticked code, waiting for stock', () => {
  const s = twinShop();
  s.set('00222', { Stock: 0 }); eq(s.book(HERO('00222')), [['00111', 'HERO CAM', 1, '']], 'ran out'); eq(s.stock(), [4, 0]);
  s.set('00222', { Stock: 3 }); s.set('00111', { Stock: 1 }); eq(s.book(HERO('00111', 2)), [['00222', 'HERO CAM', 2, '']], 'not enough for the quantity'); eq(s.stock(), [1, 1]);
  s.set('00222', { Status: 'ปิด' }); eq(s.book(HERO('00222')), [['00111', 'HERO CAM', 1, '']], 'closed'); eq(s.stock(), [0, 1]);
  s.set('00222', { Status: 'เปิด', Stock: 0 }); eq(s.book(HERO('00222')), [['00222', 'HERO CAM', 1, 'รอสต๊อกของแถม']], 'nothing left'); eq(s.stock(), [0, 0]);
  ['00111', '00222'].forEach(k => s.set(k, { Status: 'ปิด', Stock: 9 })); const n = s.g.sheets.Orders.rows.length, r = s.book(HERO('00222'));
  ok(r.code === 'CART_CHANGED' && /ปิดใช้งาน/.test(r.message), 'both closed: ' + JSON.stringify(r)); eq([s.g.sheets.Orders.rows.length, s.stock()], [n, [9, 9]]);
});
t('gifts: the code sent with a gift must be a gift of that name, otherwise it is ignored (nobody gets another product for free)', () => {
  const s = twinShop(), had = s.stock('SKU-IP15P', 'GF-SHOP-PB10K');
  ['SKU-IP15P', 'GF-SHOP-PB10K', 'NOPE'].forEach(k => eq(s.book(HERO(k)), [['00111', 'HERO CAM', 1, '']], k));
  eq(s.stock('SKU-IP15P', 'GF-SHOP-PB10K'), had); eq(s.stock(), [2, 3]);
});
t('gifts with one name in two product groups: the group named in the gift rule decides which code is given', () => {
  const s = twinShop(); s.set('00111', { 'Product Group': 'LOT A' }); s.set('00222', { 'Product Group': 'LOT B' }); s.rule('lot b');
  eq([HERO('00222'), HERO(), HERO('00111')].map(g => s.book(g)), [1, 2, 3].map(() => [['00222', 'HERO CAM', 1, '']])); eq(s.stock(), [5, 0]);
  s.rule('lot c'); eq(s.book(HERO('00222')).status, 'error', 'a group that is in no rule');
});

// ----- ข้อ 11: สินค้าที่ลบไปแล้วต้องยังนับในรายงาน — ใบจองเก็บหมวดและรุ่นของสินค้า ณ วันที่จอง -----
const kinds = (s, id) => { const O = s.g.sheets.Orders.rows, c = n => O[0].indexOf(n); return O.slice(1).filter(r => r[0] === id).map(r => ['SKU', 'Category', 'Model'].map(k => r[c(k)])); };
const S24 = ['SKU-S24U', 'โมบาย', '0815'], CAM = ['00222', 'ของแถมช่องทาง', 'HERO'];
// ร้านที่เปิดก่อนอัปเดต: ชีต Orders ยังไม่มีสองคอลัมน์นี้ และร้านเพิ่มคอลัมน์ของตัวเองไว้ท้ายสุด
const shopCol = O => O.rows.forEach((r, i) => { r.length = O.rows[0].length - (i ? 1 : 0); r.push(i ? 'โน้ต ' + r[0] : 'โน้ตร้าน'); });
const beforeCols = s => { const O = s.g.sheets.Orders; ['Category', 'Model'].forEach(n => O.deleteColumn(O.rows[0].indexOf(n) + 1)); shopCol(O); };
const kindShop = () => { const s = twinShop(); s.set('SKU-S24U', { Model: '0815' }); return s; };
t('orders keep the category and model of what was booked: goods and gifts, nothing on a discount line', () => {
  const s = withOff(kindShop());
  const id = s.good('CHECKOUT', { channel: 'Retail', branch: 'B01', customerName: 'ก', contactPhone: '0812345678', idCard: 'AB123456', cart: [{ SKU: 'SKU-S24U', qty: 1, Price: 46900, brandGifts: [], channelGifts: [HERO('00222')] }], discounts: OFF1.discounts, clientRequestId: 'k1' }).orderId;
  eq(kinds(s, id), [S24, CAM, ['DISCOUNT', '', '']]);
  s.good('DELETE_RECORDS', { tableName: 'Products', idValues: ['SKU-S24U', '00222'] }); eq(kinds(s, id), [S24, CAM, ['DISCOUNT', '', '']], 'after the products are gone');
});
t('orders from before the update get their category and model once, when the owner opens the page; the column the shop added keeps its data', () => {
  const s = kindShop(), sale = addMember(s, 'sale', 'Sales', 'B01'); s.book(HERO('00222')); const a = s.last; s.book(HERO('00111')); const b = s.last;
  s.good('DELETE_RECORDS', { tableName: 'Products', idValues: ['00111'] }); beforeCols(s); const O = s.g.sheets.Orders, old = JSON.stringify(O.rows);
  eq(s.call('GET_ALL_DATA', {}, sale).status, 'success'); eq(JSON.stringify(O.rows), old, 'other roles write nothing');
  s.good('GET_ALL_DATA'); eq(O.rows[0], s.g.ctx.ORDERS_HEADERS_.concat('โน้ตร้าน')); eq([kinds(s, a), kinds(s, b)], [[S24, CAM], [S24, ['00111', '', '']]], 'a product that is already gone stays blank');
  ok(O.rows.slice(1).every(r => r[r.length - 1] === 'โน้ต ' + r[0]), 'the shop column is still next to its order');
  s.set('SKU-S24U', { Category: 'แท็บเล็ต', Model: 'NEW' }); s.good('GET_ALL_DATA'); eq(kinds(s, a), [S24, CAM], 'filled once only'); eq(O.rows[0].length, s.g.ctx.ORDERS_HEADERS_.length + 1);
  eq(s.book(HERO('00222')), [['00222', 'HERO CAM', 1, '']]); eq(kinds(s, s.last)[0], ['SKU-S24U', 'แท็บเล็ต', 'NEW']);
});
t('orders from before the update: a booking adds the columns itself; whichever write fails, the answer matches the sheet and the next booking works', () => {
  const s = kindShop(); s.book(HERO('00222')); const a = s.last; beforeCols(s); const O = s.g.sheets.Orders, n = O.rows.length, stock = s.stock();
  const tries = failEverywhere(s.g, ['Orders', 'Products'], () => s.book(HERO('00222')), (r, why) => {
    eq([O.rows.filter((x, i) => i >= n && x[0]).length, s.stock()], r.status === 'error' ? [0, stock] : [2, [5, 1]], why);
    eq(s.book(HERO('00222')), [['00222', 'HERO CAM', 1, '']], 'next booking after ' + why); eq([kinds(s, a), kinds(s, s.last)], [[S24, CAM], [S24, CAM]], why); eq(O.rows[0].slice(0, s.g.ctx.ORDERS_HEADERS_.length), s.g.ctx.ORDERS_HEADERS_, why); eq(O.rows[1][O.rows[0].indexOf('โน้ตร้าน')], 'โน้ต ' + a, why);
  });
  ok(tries >= 5, 'tried ' + tries); eq([kinds(s, a), kinds(s, s.last)], [[S24, CAM], [S24, CAM]]);
});
t('orders: another SKU in the detailed table changes category and model with it, a status change and typed values do not', () => {
  const s = kindShop(); s.book(HERO('00222')); s.set('SKU-S24U', { Category: 'แท็บเล็ต', Model: 'NEW' });
  s.good('SET_ORDER_STATUS', { orderIds: [s.last], status: 'Confirmed' }); eq(kinds(s, s.last), [S24, CAM]);
  const O = s.g.sheets.Orders.rows, row = 1 + O.findIndex(r => r[0] === s.last), P = s.g.ctx.getTableDataAsJson_(s.g.sheets.Products, true).find(p => p.SKU === 'SKU-IP15P');
  s.good('UPDATE_FULL_ORDER', { data: { _rowIndex: row, SKU: 'SKU-S24U', Remark: 'x', Category: 'หูฟัง', Model: 'x' } }); eq(kinds(s, s.last), [S24, CAM]);
  s.good('UPDATE_FULL_ORDER', { data: { _rowIndex: row, SKU: 'SKU-IP15P' } }); eq(kinds(s, s.last), [['SKU-IP15P', P.Category, P.Model], CAM]);
});

// ----- ข้อ 18: จุดเล็กที่เหลือจากการตรวจระบบ (2026-12-28) -----
t('gifts: one brand gift sent among the channel gifts does not open the other two sets', () => {
  const s = roundShop(), G = s.g.sheets.GiftMappings, h = G.rows[0], row = G.rows.find(r => r[0] === 'GM-001'); row[h.indexOf('Channel Gifts 2')] = 'powerbank'; s.g.cache.remove('TABLE_GiftMappings');
  const g = name => ({ name, qty: 1 }), BAG = g('Premium Bag (Canvas)'), PB = g('Powerbank 10000mAh'), ADPT = g(s.g.sheets.Products.rows.find(r => r[0] === 'GF-SAM-ADPT')[1]);
  const run = (brandGifts, channelGifts) => s.call('CHECKOUT', { channel: 'Retail', branch: 'B01', customerName: 'ก', contactPhone: '0812345678', idCard: 'AB123456', cart: [{ SKU: 'SKU-S24U', qty: 1, Price: 46900, brandGifts, channelGifts }], clientRequestId: 'x' + Math.random() });
  const n = s.g.sheets.Orders.rows.length;
  [[ADPT, BAG, PB], [ADPT, BAG], [ADPT]].forEach(list => eq(run([], list).status, 'error', list.map(x => x.name).join(' + '))); eq(s.g.sheets.Orders.rows.length, n, 'nothing booked');
  [[[ADPT], [BAG]], [[ADPT], [PB]], [[ADPT], []], [[], [BAG]]].forEach(x => eq(run(...x).status, 'success', JSON.stringify(x)));
});
const orderShop = () => {
  const s = roundShop(), day = s.g.ctx.Utilities.formatDate(new Date(), 'GMT+7', 'yyMMdd');
  return Object.assign(s, { made: () => bookOne(s).id, no: n => 'ORD-' + day + '-' + n, del: id => s.good('DELETE_RECORD', { tableName: 'Orders', idValue: id }) });
};
t('order numbers: the number of a deleted booking is not given again, also after a row was taken out of the sheet by hand', () => {
  const s = orderShop(); eq([s.made(), s.made()], ['001', '002'].map(s.no)); s.del(s.no('002')); eq(s.made(), s.no('003'));
  const O = s.g.sheets.Orders; O.rows.length = 1; eq(s.made(), s.no('004')); eq(s.good('TRACK_ORDER', { query: s.no('004') }).orders[0].history.length, 1, 'only its own history');
  const bad = s.call('CHECKOUT', { cart: [] }); eq([bad.status, s.made()], ['error', s.no('005')], 'a refused booking uses no number');
});
t('order numbers: yesterday\'s last number does not count, and a failing property store never stops a booking', () => {
  const s = orderShop(), P = s.g.ctx.PropertiesService, props = P.getScriptProperties(); props.setProperty('MPOS_ORDER_LAST_NO', 'ORD-200101-950'); eq(s.made(), s.no('001'));
  ['', 'x', 'ORD-', s.no('abc')].forEach(v => { props.setProperty('MPOS_ORDER_LAST_NO', v); ok(/^ORD-\d{6}-\d{3}$/.test(s.made()), v); });
  const real = P.getScriptProperties; let n = 0;
  P.getScriptProperties = () => { const p = real.call(P); return Object.assign({}, p, { getProperty: k => { if (k === 'MPOS_ORDER_LAST_NO') { n++; throw new Error('Service error'); } return p.getProperty(k); }, setProperty: (k, v) => { if (k === 'MPOS_ORDER_LAST_NO') { n++; throw new Error('Service error'); } p.setProperty(k, v); } }); };
  try { const a = s.made(), b = s.made(); ok(a !== b && n >= 2, JSON.stringify([a, b, n])); } finally { P.getScriptProperties = real; }
});
t('a salesperson whose branch sells in two channels books in the channel they chose, never in a channel or branch of others', () => {
  const s = roundShop(), B = s.g.sheets.Branches, h = B.rows[0], c = n => h.indexOf(n), own = B.rows.find(r => r[c('Branch Code')] === 'B01'), two = own.slice(); two[c('Channel')] = 'Booth'; B.rows.push(two); s.g.cache.remove('TABLE_Branches');
  const sale = addMember(s, 'sale', 'Sales', 'B01'), P = s.g.sheets.Products; P.rows.slice(1).forEach(r => { r[P.rows[0].indexOf('Channel')] = 'ALL'; }); s.g.cache.remove('TABLE_Products');
  const asSale = Object.assign({}, s, { good: (a, p) => unwrap(s.call(a, p, sale)) }), where = p => { const o = bookOne(asSale, p), r = s.g.sheets.Orders.rows.find(x => x[0] === o.id); return [r[OC('Channel')], r[OC('Branch Code')]]; };
  eq(where({ channel: 'Booth' }), ['Booth', 'B01']); eq(where({ channel: 'Retail' }), ['Retail', 'B01']);
  ['Online', 'ALL', '', undefined, 'nope'].forEach(ch => eq(where({ channel: ch, branch: 'O01' }), ['Retail', 'B01'], String(ch)));
});
t('news: the storefront gets the whole text (saving allows 5000 letters)', () => {
  const s = roundShop(), text = 'ก'.repeat(4990) + ' จบ'; s.good('NEWS_LIST'); s.good('NEWS_CAT_SAVE', { name: 'A' }); s.good('NEWS_SAVE', { category: 'A', title: 'ยาว', detail: text }); eq(s.good('GET_ALL_DATA').news[0].detail, text);
});
t('codes typed in the forms or pasted from Excel stay as typed: 0012 and 1-5 are not turned into a number or a date', () => {
  const s = roundShop({ strict: true }), save = (tableName, data) => s.good('SAVE_RECORD', { tableName, data }), row = (tb, id) => s.g.ctx.getTableDataAsJson_(s.g.sheets[tb], true).find(r => r[s.g.ctx.TABLES_[tb].id] === id);
  save('Branches', { Channel: 'Retail', 'Branch Code': '0012', 'Branch Name': 'สาขาศูนย์', Area: '01' }); eq([row('Branches', '0012') && row('Branches', '0012').Area], ['01']);
  save('Members', { Username: '0099', Password: 'Pass1234!', Role: 'Sales', Name: 'ก', 'Branch Code': '0012' }); eq(row('Members', '0099')['Branch Code'], '0012');
  const l = s.call('LOGIN', { username: '0099', password: 'Pass1234!' }, null); eq([l.status, l.user && l.user['Branch Name']], ['success', 'สาขาศูนย์']);
  save('Branches', Object.assign({}, row('Branches', '0012'), { 'Branch Name': 'ชื่อใหม่', _orig: { id: '0012', channel: 'Retail' } })); eq([row('Branches', '0012')['Branch Name'], row('Branches', '0012').Area], ['ชื่อใหม่', '01'], 'after an edit');
  save('Target', { Area: '1-5', 'เป้า': 10 }); eq(row('Target', '1-5')['เป้า'], '10');
  const bring = (table, rows, more) => { const r = s.good('IMPORT_RECORDS', Object.assign({ table, rows, dryRun: false }, more)); eq(r.errorCount, 0, JSON.stringify(r.errors)); return r; };
  bring('Branches', [{ Channel: 'Retail', 'Branch Code': '0013', 'Branch Name': 'x', Area: '1-5' }]); eq(row('Branches', '0013').Area, '1-5');
  bring('Members', [{ Username: '0100', Password: 'Pass1234!', Role: 'Sales', Name: 'ข', 'Branch Code': '0013' }]); eq(row('Members', '0100')['Branch Code'], '0013');
  bring('Branches', [{ 'Branch Code': '0013', Area: '02' }], { update: true }); eq(row('Branches', '0013').Area, '02');
  eq(s.g.formulas(), []);
});

t('a sheet without blank rows left still takes new rows from every form and every import', () => {
  const s = roundShop(); s.good('NEWS_LIST'); s.good('NEWS_CAT_SAVE', { name: 'A' }); s.good('SAVE_INVOICE', { data: { custName: 'x', itemsJson: '[{"desc":"x","qty":1,"price":1}]' } });
  const model = (sku, color) => ({ shared: { Model: 'Edge', 'Marketing Model': 'E', 'Product Group': 'E', Capacity: '1', Price: 1, Category: 'โมบาย', Status: 'เปิด', Channel: 'ALL', Unit: 'x', 'Image URL': '' }, variants: [{ sku, color, stock: 5 }] });
  const one = r => { eq([r.status, r.created], ['success', 1], JSON.stringify(r)); };
  const ways = {
    branch: () => s.good('SAVE_RECORD', { tableName: 'Branches', data: { Channel: 'Retail', 'Branch Code': 'E1', 'Branch Name': 'x' } }),
    'paste branches': () => one(s.call('IMPORT_RECORDS', { table: 'Branches', rows: [{ Channel: 'Retail', 'Branch Code': 'E2', 'Branch Name': 'x' }] })),
    'paste products': () => one(s.call('IMPORT_PRODUCTS', { rows: [{ SKU: 'E3', Model: 'E3', Stock: '1', Price: '1', Category: 'โมบาย', Capacity: '1', Color: 'Black' }] })),
    model: () => s.good('SAVE_PRODUCT_GROUP', model('E4', 'Black')), colour: () => s.good('SAVE_PRODUCT_GROUP', model('E5', 'Blue')),
    news: () => s.good('NEWS_SAVE', { category: 'A', title: 'x' }), 'news category': () => s.good('NEWS_CAT_SAVE', { name: 'B' }),
    setting: () => s.good('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings: { ContactHours: '9-18' } }), banner: () => s.good('SAVE_SETTINGS_ITEM', { type: 'herobanner', url: 'https://example.com/a.png' }),
    document: () => s.good('SAVE_INVOICE', { data: { custName: 'y', itemsJson: '[{"desc":"x","qty":1,"price":1}]' } }), booking: () => bookOne(s),
    round: () => s.good('ROUND_SAVE', { name: 'E', start: s.at(24 * 40), end: s.at(24 * 50), targets: [['a', 1], ['b', 2]] }),
  };
  const bad = Object.keys(ways).filter(k => { Object.values(s.g.sheets).forEach(x => { x.maxRows = x.getLastRow(); }); try { ways[k](); return false; } catch (e) { return true; } }); eq(bad, []);
});

console.log('== DISCOUNTS BY PRODUCT AND CHANNEL');
// ร้านที่ชื่อสินค้าซ้อนกันเหมือนร้านจริง: BUDS4 / BUDS4 PRO, FOLD 8 สองความจุ (ชื่อทางการตลาดเดียวกัน) และ FOLD 8 ULTRA
const TGT = 'Target Mobile (SKU or Group)';
const promoShop = opt => {
  const s = roundShop(opt), P = s.g.sheets.Products, h = P.rows[0];
  [['BD4', 'GALAXY BUDS4', 'GALAXY BUDS4', 'BUDS4', 5000, 'หูฟัง'], ['BD4P', 'GALAXY BUDS4 PRO', 'GALAXY BUDS4 PRO', 'BUDS4 PRO', 8000, 'หูฟัง'],
    ['F8-256', 'GALAXY Z FOLD 8 12/256GB', 'GALAXY Z FOLD 8', 'Fold_256', 60000, 'โมบาย'], ['F8-512', 'GALAXY Z FOLD 8 12/512GB', 'GALAXY Z FOLD 8', 'Fold_512', 70000, 'โมบาย'],
    ['F8U', 'GALAXY Z FOLD 8 ULTRA 12/256GB', 'GALAXY Z FOLD 8 ULTRA', 'Fold Ultra_256', 80000, 'โมบาย']].forEach(([sku, model, mm, group, price, cat]) => {
    const o = { SKU: sku, 'Product Name': model + ' (BLACK)', Model: model, 'Marketing Model': mm, 'Product Group': group, Color: 'BLACK', Price: price, Stock: 99, Category: cat, Status: 'เปิด', Channel: 'ALL' };
    P.rows.push(h.map(k => o[k] === undefined ? '' : o[k]));
  });
  s.g.cache.remove('TABLE_Products');
  const price = sku => Number(P.rows.find(r => r[0] === sku)[h.indexOf('Price')]);
  const promo = o => s.good('SAVE_RECORD', { tableName: 'Promotions', data: Object.assign({ 'Discount Type': 'Fixed', Value: 100, Status: 'เปิด' }, o) });
  // cart = ['BD4', ['F8-256', 1]] ; คืนคำตอบของ server
  const ask = (cart, discounts, over) => s.call('CHECKOUT', Object.assign({ channel: 'Retail', branch: 'B01', customerName: 'ก', contactPhone: '0812345678', idCard: 'AB123456', clientRequestId: 'p' + Math.random(), discounts,
    cart: cart.map(x => [].concat(x)).map(([sku, qty]) => ({ SKU: sku, qty: qty || 1, Price: price(sku), brandGifts: [], channelGifts: [] })) }, over));
  // แถวส่วนลดที่ถูกบันทึก [ชื่อ, จำนวนเงิน]
  const off = r => { if (r.status !== 'success') throw new Error(r.message); return s.g.sheets.Orders.rows.filter(x => x[0] === r.orderId && x[OC('SKU')] === 'DISCOUNT').map(x => [x[OC('Product Name')], Number(x[OC('Row Total')])]); };
  return Object.assign(s, { promo, ask, off });
};
t('discounts: an older sheet gets the two columns at its end when the Admin opens the page; rows, own columns and old discounts stay as they are', () => {
  const s = roundShop(), P = s.g.sheets.Promotions, old = ['Promo ID', 'Promo Name', 'Discount Type', 'Value', 'Status', 'หมายเหตุร้าน'];
  P.rows = [old.slice(), ['P-001', 'ลูกค้าเก่า', 'Fixed', 500, 'เปิด', 'จดไว้'], ['P-002', 'พนักงาน', 'Percent', 10, 'ปิด', '']]; s.g.cache.remove('TABLE_Promotions');
  const sale = addMember(s, 'sale', 'Sales', 'B01'), open = u => unwrap(s.call('GET_TABLE', { tableName: 'Promotions' }, u)).data;
  open(sale); eq(P.rows[0], old, 'only the Admin changes the sheet');
  const rows = open(); eq(P.rows[0], old.concat([TGT, 'Channel'])); eq(rows.map(r => [r['Promo ID'], r.Value, r['หมายเหตุร้าน'], r[TGT], r.Channel]), [['P-001', '500', 'จดไว้', '', ''], ['P-002', '10', '', '', '']]);
  const again = JSON.stringify(P.rows); open(); eq(JSON.stringify(P.rows), again, 'opening the page again changes nothing');
  const o = bookOne(s, { discounts: [{ name: 'ลูกค้าเก่า', value: 500 }] }); eq(s.g.sheets.Orders.rows.filter(r => r[0] === o.id && r[OC('SKU')] === 'DISCOUNT').map(r => r[OC('Row Total')]), [-500]);
});
t('discounts: a new sheet has the columns from the start, and saving into an older sheet adds them first', () => {
  const s = roundShop(); eq(s.g.sheets.Promotions.rows[0].slice(-2), [TGT, 'Channel']);
  s.g.sheets.Promotions.rows = [['Promo ID', 'Promo Name', 'Discount Type', 'Value', 'Status']]; s.g.cache.remove('TABLE_Promotions');
  s.good('SAVE_RECORD', { tableName: 'Promotions', data: { 'Promo ID': 'P-001', 'Promo Name': 'ก', 'Discount Type': 'Fixed', Value: 5, Status: 'เปิด', [TGT]: 'BUDS4', Channel: 'Retail, Online' } });
  eq([s.col('Promotions', TGT), s.col('Promotions', 'Channel')], [['BUDS4'], ['Retail, Online']]);
});
t('discounts by product: product group, model, marketing name or SKU, the whole name only (BUDS4 is not BUDS4 PRO, FOLD 8 is not FOLD 8 ULTRA)', () => {
  const all = ['BD4', 'BD4P', 'F8-256', 'F8-512', 'F8U'];
  const want = { BUDS4: ['BD4'], ' buds4 ': ['BD4'], 'GALAXY BUDS4': ['BD4'], 'BUDS4 PRO': ['BD4P'], 'GALAXY Z FOLD 8': ['F8-256', 'F8-512'], 'galaxy z fold 8 12/512gb': ['F8-512'], 'F8U': ['F8U'], 'Fold_256, BUDS4 PRO': ['BD4P', 'F8-256'], FOLD: [], 'ไม่มีรุ่นนี้': [], '': all, '*': all, all: all };
  Object.keys(want).forEach(text => {
    const s = promoShop(); s.promo({ 'Promo ID': 'P-T', 'Promo Name': 'ลดรุ่นนี้', [TGT]: text });
    eq(all.filter(sku => { const r = s.ask([sku], [{ id: 'P-T', name: 'ลดรุ่นนี้', value: 100 }]); if (r.status !== 'success') ok(r.code === 'CART_CHANGED' && r.message.startsWith('"ลดรุ่นนี้" ') && /ยังไม่มีการบันทึก/.test(r.message), JSON.stringify(r)); return r.status === 'success'; }), want[text], 'target "' + text + '"');
  });
});
t('discounts by product: a name with a comma in it is one name', () => {
  const s = promoShop(), P = s.g.sheets.Products, g = P.rows[0].indexOf('Product Group'), set = (sku, v) => { P.rows.find(r => r[0] === sku)[g] = v; s.g.cache.remove('TABLE_Products'); };
  set('BD4', 'PACK 10,000MAH'); set('BD4P', '000MAH'); s.promo({ 'Promo ID': 'P-C', 'Promo Name': 'ลดแพ็ก', [TGT]: 'Fold_256, PACK 10,000MAH' });
  const d = [{ id: 'P-C', name: 'ลดแพ็ก', value: 100 }]; eq(['BD4', 'F8-256', 'F8-512'].map(k => s.ask([k], d).status), ['success', 'success', 'error']);
});
t('discounts by product: percent counts the matching goods only, a fixed amount is taken once and never more than these goods cost', () => {
  const s = promoShop(); s.promo({ 'Promo ID': 'P-10', 'Promo Name': 'หูฟัง 10%', 'Discount Type': 'Percent', Value: 10, [TGT]: 'BUDS4' }); s.promo({ 'Promo ID': 'P-F', 'Promo Name': 'ลดหูฟัง', Value: 6000, [TGT]: 'BUDS4' });
  const cart = [['BD4', 2], 'F8-256'], ten = v => [{ id: 'P-10', name: 'หูฟัง 10%', value: v }], fix = v => ({ id: 'P-F', name: 'ลดหูฟัง', value: v });
  eq(s.off(s.ask(cart, ten(1000))), [['หูฟัง 10%', -1000]]); const r = s.ask(cart, ten(7000)); ok(r.code === 'CART_CHANGED' && /เกินที่โปรโมชั่นกำหนด/.test(r.message), '10% of everything: ' + JSON.stringify(r));
  eq(s.off(s.ask(['BD4', 'F8-256'], [fix(6000)])), [['ลดหูฟัง', -5000]], 'goods for 5,000'); eq(s.off(s.ask(cart, [fix(6000)])), [['ลดหูฟัง', -6000]], 'two pieces: once per booking');
  eq(s.off(s.ask(['BD4', 'F8-256'], [fix(3000), fix(3000)])), [['ลดหูฟัง', -3000], ['ลดหูฟัง', -2000]], 'split into two rows it still stops at the goods'); eq(s.ask(cart, [fix(6000), fix(1)]).status, 'error', 'more than the amount');
});
t('discounts by channel: only the channels that are ticked, blank or ALL = every channel', () => {
  const s = promoShop(); const ask = (channel, text) => { s.promo({ 'Promo ID': 'P-' + text, 'Promo Name': 'ลด' + text, Channel: text }); return s.ask(['BD4'], [{ id: 'P-' + text, name: 'ลด' + text, value: 100 }], { channel, branch: channel === 'Retail' ? 'B01' : 'O01' }); };
  [['Retail', true, false], ['Online, retail', true, true], ['Ret', false, false], ['Online', false, true], ['', true, true], ['ALL', true, true], ['*', true, true]].forEach(([text, retail, online]) => {
    const got = ['Retail', 'Online'].map(ch => { const r = ask(ch, text); s.good('DELETE_RECORD', { tableName: 'Promotions', idValue: 'P-' + text }); if (r.status !== 'success') ok(r.code === 'CART_CHANGED' && r.message.includes(ch), JSON.stringify(r)); return r.status === 'success'; }); eq(got, [retail, online], 'channels "' + text + '"');
  });
});
t('discounts with one name and a row per model: the row that was chosen counts; a page without row numbers (opened before the update) gets the row that fits; each row once', () => {
  const s = promoShop(), N = 'ลดเปิดตัว', d = (value, id) => Object.assign({ name: N, value }, id ? { id } : {});
  s.promo({ 'Promo ID': 'P-A', 'Promo Name': N, Value: 300, [TGT]: 'BUDS4' }); s.promo({ 'Promo ID': 'P-B', 'Promo Name': N, Value: 900, [TGT]: 'BUDS4 PRO' });
  const st = (cart, list) => s.ask(cart, list).status;
  eq([st(['BD4P'], [d(900, 'P-B')]), st(['BD4P'], [d(300, 'P-A')]), st(['BD4'], [d(900, 'P-B')]), st(['BD4'], [d(301, 'P-A')])], ['success', 'error', 'error', 'error'], 'with the id');
  eq([st(['BD4P'], [d(900)]), st(['BD4P'], [d(901)]), st(['BD4'], [d(300)]), st(['BD4'], [d(900)]), st(['F8U'], [d(300)])], ['success', 'error', 'success', 'error', 'error'], 'without an id');
  const both = ['BD4', 'BD4P']; [[d(300, 'P-A'), d(900, 'P-B')], [d(900), d(300)], [d(300), d(900)]].forEach(list => eq(s.off(s.ask(both, list)).map(x => x[1]).sort(), [-300, -900], JSON.stringify(list)));
  eq([st(both, [d(900, 'P-B'), d(900, 'P-B')]), st(both, [d(900), d(900)]), st(both, [d(300, 'P-A'), d(300, 'P-A')])], ['error', 'error', 'error'], 'one row twice');
});
t('discounts: closed, deleted or lowered after the page was opened = the page is told to load again, nothing is written', () => {
  const s = promoShop(), N = 'ลดวันนี้', n = s.g.sheets.Orders.rows.length, stock = JSON.stringify(s.col('Products', 'Stock')), d = [{ id: 'P-X', name: N, value: 500 }];
  const refused = why => { const r = s.ask(['BD4'], d); ok(r.status === 'error' && r.code === 'CART_CHANGED' && r.message.includes(N) && /ยังไม่มีการบันทึก/.test(r.message), why + ': ' + JSON.stringify(r)); eq([s.g.sheets.Orders.rows.length, JSON.stringify(s.col('Products', 'Stock'))], [n, stock], why); };
  refused('not there'); s.promo({ 'Promo ID': 'P-X', 'Promo Name': N, Value: 500, Status: 'ปิด' }); refused('closed');
  s.good('DELETE_RECORD', { tableName: 'Promotions', idValue: 'P-X' }); s.promo({ 'Promo ID': 'P-X', 'Promo Name': N, Value: 400 }); refused('lowered');
  s.good('DELETE_RECORD', { tableName: 'Promotions', idValue: 'P-X' }); s.promo({ 'Promo ID': 'P-X', 'Promo Name': N, Value: 500, [TGT]: 'BUDS4 PRO' }); refused('for another model');
});
t('discounts: a SKU typed as the product stays as typed (00123), text starting with = is not a formula, and a restored backup keeps both', () => {
  const s = roundShop({ strict: true }), one = id => s.g.ctx.getTableDataAsJson_(s.g.sheets.Promotions, true).find(r => r['Promo ID'] === id);
  const save = (id, target) => s.good('SAVE_RECORD', { tableName: 'Promotions', data: { 'Promo ID': id, 'Promo Name': 'ก', 'Discount Type': 'Fixed', Value: 1, Status: 'เปิด', [TGT]: target, Channel: '' } });
  save('P-1', '00123'); save('P-2', SPY); eq([one('P-1')[TGT], one('P-2')[TGT]], ['00123', "'" + SPY]); eq(s.g.formulas(), []);
  ok(s.g.ctx.BACKUP_TEXT_COLS_.includes(TGT), 'restored as text');
});

// ----- เอาโค้ดคูปองออกทั้งระบบ (เจ้าของร้านไม่ได้ใช้ 2026-12-30) -----
// ร้านที่เปิดก่อนอัปเดตอาจยังมีแท็บนี้อยู่ในชีต
const COUPON_ROWS = [['Code', 'Description', 'Discount Type', 'Value', 'Min Spend', 'Max Uses', 'Used Count', 'Start Date', 'Expiry Date', 'Status', 'Show On Store'], ['ONE', '', 'Fixed', 100, 0, 5, 1, '', '', 'เปิด', 'เปิด']];
const oldTab = s => { const tab = s.g.ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Coupons'); COUPON_ROWS.forEach(r => tab.appendRow(r)); return tab; };
t('coupon codes are gone: no action, table or answer knows them and a booking cannot use one, also where the old tab is still in the sheet', () => {
  const s = roundShop(), tab = oldTab(s), before = JSON.stringify(tab.rows), booked = s.g.sheets.Orders.rows.length;
  const r = s.call('VALIDATE_COUPON', { code: 'ONE', subtotal: 50000 }); eq([r.status, r.message], ['error', s.call('NOPE').message]);
  [['GET_TABLE', { tableName: 'Coupons' }], ['SAVE_RECORD', { tableName: 'Coupons', data: { Code: 'TWO', Value: 1, Status: 'เปิด' } }], ['DELETE_RECORD', { tableName: 'Coupons', idValue: 'ONE' }]].forEach(a => eq(s.call(a[0], a[1]).status, 'error', a[0]));
  eq(Object.keys(s.good('GET_ALL_DATA')).filter(k => /coupon/i.test(k)), [], 'sent to the page');
  let m = ''; try { bookOne(s, { discounts: [{ name: 'COUPON:ONE', value: 100 }] }); } catch (e) { m = e.message; } ok(/ไม่พบโปรโมชั่นส่วนลด.*ยังไม่มีการบันทึก/.test(m), 'a code in a booking: ' + m);
  eq([s.g.sheets.Orders.rows.length, JSON.stringify(tab.rows)], [booked, before], 'nothing was booked, the tab is as it was');
  const n = roundShop(); n.call('GET_TABLE', { tableName: 'Coupons' }); ok(!n.g.sheets.Coupons, 'no tab is made in a shop without it');
});
t('a booking from before with a coupon line is cancelled, brought back and deleted like any other: the stock follows and the old tab is not touched', () => {
  const s = offShop(), tab = oldTab(s), o = bookOne(s, OFF1), had = o.stock(), before = JSON.stringify(tab.rows), off = () => s.g.sheets.Orders.rows.filter(r => r[0] === o.id && r[OC('SKU')] === 'DISCOUNT');
  off()[0][OC('Product Name')] = 'COUPON:ONE';
  o.set('Cancelled'); eq([o.stock(), JSON.stringify(tab.rows)], [had + 1, before]); o.set('Pending'); eq([o.stock(), JSON.stringify(tab.rows)], [had, before]);
  eq(off().map(r => [r[OC('Product Name')], Number(r[OC('Row Total')])]), [['COUPON:ONE', -100]], 'the line keeps its name and amount');
  s.good('DELETE_RECORD', { tableName: 'Orders', idValue: o.id }); eq([o.stock(), off().length, JSON.stringify(tab.rows)], [had + 1, 0, before]);
});
t('a backup from before with the coupon tab in it is restored without that tab and says so', () => {
  const s = roundShop(), backup = { sheets: { Interests: [['Interest Name', 'Status'], ['กล้อง', 'เปิด']], Coupons: COUPON_ROWS } };
  const r = s.good('IMPORT_BACKUP', { backup, dryRun: false }); eq([r.restored, r.skipped], [1, ['Coupons']]); eq(s.col('Interests', 'Interest Name').filter(Boolean), ['กล้อง']); ok(!s.g.sheets.Coupons);
});

// ----- Model กับ Category ของใบจองย้ายมาต่อจาก Product Name (เจ้าของร้าน 2026-12-30) -----
// ใบจองตามชื่อหัวคอลัมน์ ไม่ขึ้นกับตำแหน่ง
const byName = O => O.rows.slice(1).map(r => Object.fromEntries(O.rows[0].map((h, i) => [h, r[i] === undefined ? '' : r[i]]).filter(x => x[0])));
// ชีตของร้านก่อนอัปเดต: Category กับ Model อยู่ท้ายสุดต่อจาก Campaign แล้วตามด้วยคอลัมน์ที่ร้านเพิ่มเอง
const oldPlace = s => {
  const O = s.g.sheets.Orders, at = n => O.rows[0].indexOf(n) + 1; shopCol(O);
  O.moveColumns(O.getRange(1, at('Category')), at('Campaign') + 1); O.moveColumns(O.getRange(1, at('Model')), at('Category') + 1);
  eq([O.rows[0].slice(10, 12), O.rows[0].slice(-4)], [['Product Name', 'Qty'], ['Campaign', 'Category', 'Model', 'โน้ตร้าน']], 'the old order'); return O;
};
const newPlace = (s, more) => s.g.ctx.ORDERS_HEADERS_.concat(more || []);
// ร้านที่มีของให้จองครบทุกแบบ: มือถือ 1 เครื่อง + ของแถม, อุปกรณ์เสริม 2 ชิ้น, ส่วนลด 100 บาท — กรอกทุกช่อง
const fullShop = () => { const s = withOff(kindShop()); s.set('SKU-IP15P', { Category: 'อุปกรณ์เสริม', Model: 'CASE', Price: 990 }); s.good('SAVE_SETTINGS_ITEM', { type: 'bookingsettings', settings: { CampaignName: 'S27' } }); return s; };
const FULL = () => ({
  channel: 'Retail', branch: 'B01', customerName: 'ลูกค้า', contactPhone: '0812345678', email: 'a@b.co', idCard: 'AB123456', codeHandraiser: '00123', promo: 'โปรหนึ่ง', resStatus: TSTAT, receiptNo: 'RC-1', depositAmount: 500,
  bkStaffName: 'พนักงาน', bkPhone: '0899999999', customerInterests: 'กล้อง', remark: 'หมายเหตุ', preOrderNo: '00045', pickupDate: '1-5', clientRequestId: 'full' + Math.random(), discounts: OFF1.discounts,
  cart: [{ SKU: 'SKU-S24U', qty: 1, Price: 46900, brandGifts: [], channelGifts: [HERO('00222')] }, { SKU: 'SKU-IP15P', qty: 2, Price: 990, brandGifts: [], channelGifts: [] }]
});
const fullRows = (s, p, id) => {
  const name = sku => s.g.ctx.getTableDataAsJson_(s.g.sheets.Products, true).find(x => x.SKU === sku)['Product Name'], blank = Object.fromEntries(s.g.ctx.ORDERS_HEADERS_.map(h => [h, '']));
  const row = o => Object.assign({}, blank, { OrderID: id, Channel: 'Retail', 'Branch Code': 'B01', 'Order Status': 'Pending', Campaign: 'S27' }, o);
  return [
    row({ 'Customer Name': 'ลูกค้า', 'Contact Number': '0812345678', Email: 'a@b.co', 'ID Card_Passport': 'AB123456', 'Code Handraiser': '00123', SKU: 'SKU-S24U', 'Product Name': name('SKU-S24U'), Model: '0815', Category: 'โมบาย', Qty: 1, 'Unit Price': 46900,
      Promo: 'โปรหนึ่ง', 'Reservation Status': TSTAT, Staff: 'พนักงาน', 'Booking Phone': '0899999999', 'Customer Interests': 'กล้อง', Remark: 'หมายเหตุ', 'Row Total': 46900, 'Receipt No': 'RC-1', Deposit: 500, 'Client Request ID': p.clientRequestId, 'Pre Order No': '00045', 'Pickup Date': '1-5' }),
    row({ SKU: '00222', 'Product Name': 'HERO CAM', Model: 'HERO', Category: 'ของแถมช่องทาง', Qty: 1, 'Unit Price': 0, 'Row Total': 0 }),
    row({ SKU: 'SKU-IP15P', 'Product Name': name('SKU-IP15P'), Model: 'CASE', Category: 'อุปกรณ์เสริม', Qty: 2, 'Unit Price': 990, 'Row Total': 1980 }),
    row({ SKU: 'DISCOUNT', 'Product Name': 'ลด 100', Qty: 1, 'Unit Price': -100, 'Row Total': -100 })
  ];
};
const noTime = rows => rows.map(r => { const c = Object.fromEntries(ctx.ORDERS_HEADERS_.map(h => [h, r[h]])); ok(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(c.Timestamp), 'time ' + c.Timestamp); c.Timestamp = ''; return c; });
const ofOrder = (s, id) => byName(s.g.sheets.Orders).filter(r => r.OrderID === id);
t('orders: Model and Category stand right after the Product Name, and a booking writes every value under its own heading (goods, gift, discount)', () => {
  const s = fullShop(), h = s.g.sheets.Orders.rows[0], p = FULL(); eq(h, newPlace(s)); eq(h.slice(9, 15), ['SKU', 'Product Name', 'Model', 'Category', 'Qty', 'Unit Price']); eq(h[h.length - 1], 'Campaign');
  const id = s.good('CHECKOUT', p).orderId; eq(noTime(ofOrder(s, id)), fullRows(s, p, id));
});
t('orders in the old column order: staff can work before anything is moved, the next booking moves Model and Category with their data', () => {
  const s = fullShop(), sale = addMember(s, 'sale', 'Sales', 'B01'), O = s.g.sheets.Orders, p1 = FULL(), a = s.good('CHECKOUT', p1).orderId; s.book(HERO('00111')); const b = s.last;
  oldPlace(s); const was = O.rows[0].slice(), before = byName(O), stock = s.stock('SKU-S24U', '00111');
  eq(s.call('GET_ALL_DATA', {}, sale).status, 'success'); eq(s.call('SET_ORDER_STATUS', { orderIds: [b], status: 'Cancelled' }, sale).updated, [b]); eq(s.stock('SKU-S24U', '00111'), stock.map(n => n + 1), 'the stock came back');
  eq(s.good('TRACK_ORDER', { query: a }).orders[0].netTotal, 48780); eq(O.rows[0], was, 'nothing was moved for this');
  const now = before.map(r => r.OrderID === b ? Object.assign({}, r, { 'Order Status': 'Cancelled' }) : r); eq(byName(O), now);
  const p2 = FULL(), c = unwrap(s.call('CHECKOUT', p2, sale)).orderId; eq(O.rows[0], newPlace(s, 'โน้ตร้าน'));
  eq(JSON.stringify(byName(O).slice(0, now.length).map(r => newPlace(s, 'โน้ตร้าน').map(h => r[h]))), JSON.stringify(now.map(r => newPlace(s, 'โน้ตร้าน').map(h => r[h]))), 'every older value is still under its heading');
  eq([noTime(ofOrder(s, a)), noTime(ofOrder(s, c))], [fullRows(s, p1, a), fullRows(s, p2, c)]);
  const fmt = (row, n) => O.fmt[row + ':' + (O.rows[0].indexOf(n) + 1)] || 'General'; [2, O.rows.length].forEach(row => eq(['SKU', 'Model', 'Booking Phone', 'Receipt No', 'Qty', 'Unit Price', 'Row Total', 'Deposit'].map(n => fmt(row, n)), ['@', '@', '@', '@', 'General', 'General', 'General', 'General'], 'cell formats of row ' + row));
});
t('orders in the old column order: the owner opening the page moves the two columns once, other roles move nothing; one column that was left behind follows', () => {
  const s = fullShop(), sale = addMember(s, 'sale', 'Sales', 'B01'), O = s.g.sheets.Orders, p = FULL(), id = s.good('CHECKOUT', p).orderId, real = O.moveColumns; let moves = 0; oldPlace(s); const was = O.rows[0].slice();
  O.moveColumns = function (...a) { moves++; return real.apply(this, a); };
  s.call('GET_ALL_DATA', {}, sale); eq([moves, O.rows[0]], [0, was]);
  s.good('GET_ALL_DATA'); eq([moves, O.rows[0]], [2, newPlace(s, 'โน้ตร้าน')]); eq(noTime(ofOrder(s, id)), fullRows(s, p, id)); eq(byName(O)[0]['โน้ตร้าน'], 'โน้ต ' + id);
  s.good('GET_ALL_DATA'); s.good('CHECKOUT', FULL()); eq(moves, 2, 'once only');
  const at = n => O.rows[0].indexOf(n) + 1; real.call(O, O.getRange(1, at('Category')), at('Campaign') + 1); s.good('GET_ALL_DATA'); eq([moves, O.rows[0]], [3, newPlace(s, 'โน้ตร้าน')]); eq(noTime(ofOrder(s, id)), fullRows(s, p, id));
});
t('orders in the old column order: whichever write fails, no value lands under another heading and the next booking works', () => {
  const s = fullShop(), p = FULL(), id = s.good('CHECKOUT', p).orderId, O = oldPlace(s), n = O.rows.length, stock = s.stock('SKU-S24U', 'SKU-IP15P', '00222');
  const tries = failEverywhere(s.g, ['Orders', 'Products'], () => s.call('CHECKOUT', FULL()), (r, why) => {
    eq([byName(O).slice(n - 1).filter(x => x.OrderID).length, s.stock('SKU-S24U', 'SKU-IP15P', '00222')], r.status === 'error' ? [0, stock] : [4, [stock[0] - 1, stock[1] - 2, stock[2] - 1]], why); eq(noTime(ofOrder(s, id)), fullRows(s, p, id), why);
    const p2 = FULL(), next = s.good('CHECKOUT', p2).orderId; eq(O.rows[0], newPlace(s, 'โน้ตร้าน'), why); eq([noTime(ofOrder(s, id)), noTime(ofOrder(s, next))], [fullRows(s, p, id), fullRows(s, p2, next)], 'next booking after ' + why);
  });
  ok(tries >= 7, 'tried ' + tries);
});
t('orders: a sheet whose other columns were moved by hand is still refused before anything is written', () => {
  const s = fullShop(), O = s.g.sheets.Orders, at = n => O.rows[0].indexOf(n) + 1; s.good('CHECKOUT', FULL()); O.moveColumns(O.getRange(1, at('Unit Price')), at('Qty')); const rows = JSON.stringify(O.rows), stock = s.stock('SKU-S24U');
  const r = s.call('CHECKOUT', FULL()); ok(r.status === 'error' && /โครงสร้างชีต Orders/.test(r.message) && /'Qty'/.test(r.message), JSON.stringify(r)); eq([JSON.stringify(O.rows), s.stock('SKU-S24U')], [rows, stock]);
});
t('orders from before the two columns: a column without a heading that holds data of the shop is never written over', () => {
  const s = fullShop(), O = s.g.sheets.Orders; s.good('CHECKOUT', FULL()); beforeCols(s); O.insertColumnAfter(11); O.rows[1][11] = 'ของร้าน'; const n = O.rows.length, width = O.rows[0].length;
  [1, 2].forEach(i => { s.good('GET_ALL_DATA'); const r = s.call('CHECKOUT', FULL()); ok(r.status === 'error' && /โครงสร้างชีต Orders/.test(r.message), JSON.stringify(r)); eq([O.rows[1].indexOf('ของร้าน'), O.rows.length, O.rows[0].length], [13, n, width + 2], 'try ' + i); });
});
t('chat message after a booking: names, quantities, net total and low stock are read from the right columns', () => {
  const s = fullShop(); let sent = null; s.set('SKU-IP15P', { Stock: 4 }); s.g.sheets.Settings.rows.push(['WebhookUrl', 'https://chat.example.com/x', '']); s.g.ctx.UrlFetchApp.fetch = (u, o) => { sent = JSON.parse(o.payload); };
  const p = FULL(), id = s.good('CHECKOUT', p).orderId, [phone, , extra] = fullRows(s, p, id); ok(sent, 'nothing was sent');
  eq([sent.orderId, sent.netTotal, sent.lowStockAlerts], [id, 48780, [extra['Product Name'] + ' (เหลือ 2 ชิ้น)']]);
  ok(sent.text.includes('\nรายการ: ' + phone['Product Name'] + ' x1, ' + extra['Product Name'] + ' x2\nยอดสุทธิ: ฿48,780'), sent.text);
});
// ไฟล์สำรองเก็บข้อความที่ชีตแสดง ตามลำดับคอลัมน์ของวันที่สำรอง
const OLD_HEADS = s => newPlace(s).filter(h => h !== 'Model' && h !== 'Category').concat('Category', 'Model');
const inOrder = (rows, heads) => [heads].concat(rows.slice(1).map(r => heads.map(h => r[rows[0].indexOf(h)])));
t('a backup is restored whatever its column order was: numbers stay numbers, codes stay text, and the columns are in place after the owner opens the page', () => {
  const cases = { 'made before the move': OLD_HEADS, 'made before the two columns existed': s => OLD_HEADS(s).slice(0, -2), 'made after the move': s => newPlace(s) };
  Object.keys(cases).forEach(why => [false, true].forEach(sheetIsOld => {
    const s = fullShop(), p = FULL(), id = s.good('CHECKOUT', p).orderId, file = s.good('EXPORT_BACKUP').backup.sheets.Orders, note = why + (sheetIsOld ? ', sheet not moved yet' : '');
    s.good('CHECKOUT', FULL()); if (sheetIsOld) { const O = s.g.sheets.Orders; oldPlace(s); O.deleteColumn(O.rows[0].length); }
    s.good('IMPORT_BACKUP', { backup: { sheets: { Orders: inOrder(file, cases[why](s)) } }, dryRun: false }); s.good('GET_ALL_DATA');
    eq(s.g.sheets.Orders.rows[0].filter(Boolean), newPlace(s), note); eq(noTime(byName(s.g.sheets.Orders).filter(r => r.OrderID)), fullRows(s, p, id), note);
    const p2 = FULL(), next = s.good('CHECKOUT', p2).orderId; eq(noTime(ofOrder(s, next)), fullRows(s, p2, next), 'next booking, ' + note);
  }));
});

console.log('\n==== ' + pass + ' passed, ' + fail + ' failed');
if (fail) { console.log('\nFAILURES:'); fails.forEach(f => console.log(' - ' + f)); }
