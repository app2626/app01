const test = require('node:test'), assert = require('node:assert/strict');
const { create } = require('../dev/gas-fake');

const eq = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);
/** ร้านพร้อมขาย เวลาในระบบคือ 12:00 น. จอครัวออนไลน์ */
function shop(set = {}) {
  const x = create({ quiet: true });
  const bkk = x.now() + 7 * 3600e3;
  x.clock.offset = 12 * 3600e3 - (bkk % 86400e3);
  x.run('setup');
  const temp = /ชั่วคราว: (\w+)/.exec(x.logs.join('\n'))[1];
  x.ok = (fn, a) => { const r = x.api(fn, a); assert.ok(r.ok, fn + ' → ' + JSON.stringify(r)); return r.data; };
  x.err = (fn, a, code) => { const r = x.api(fn, a); assert.equal(r.ok ? 'ok' : r.error, code, fn + ' ' + JSON.stringify(r)); return r.params; };
  x.temp = temp;
  const s = x.ok('staff.login', { code: 'owner', pin: temp }).s;
  x.ok('staff.changePin', { s, old_pin: temp, new_pin: 'owner-pass-1' });
  x.s = s;
  x.staff = (fn, a = {}) => x.ok('staff.' + fn, { s, ...a });
  x.rows = t => { x.g.Db.open(x.book); return x.g.Db.all(t); };
  x.kds = (a = {}) => x.staff('kitchen', a);
  if (Object.keys(set).length) x.staff('adminSave', { table: 'Settings', row: { ...x.staff('adminList', { table: 'Settings' }).row, ...set } });
  x.kds();
  x.item = n => x.rows('MenuItems').find(i => i.name_th === n);
  x.opt = n => x.rows('Options').find(i => i.name_th === n).id;
  x.table = c => x.rows('Tables').find(i => i.code === c).id;
  x.pkg = n => x.rows('Packages').find(p => p.name === n);
  x.open = (code, o = {}) => {
    const r = x.staff('openTable', { table_id: x.table(code), adults: 2, children: 0, ...o });
    return { id: r.id, t: r.slip.url.split('?t=')[1], slip: r.slip };
  };
  x.join = (tb, nickname = 'ฟ้า') => ({ t: tb.t, d: x.ok('customer.join', { t: tb.t, nickname }).d });
  x.k = 0;
  x.cart = (c, lines, o = {}) => ({ ...c, key: 'key-' + String(++x.k).padStart(8, '0'), cart: lines.map(([n, qty, options = []]) => ({ item_id: x.item(n).id, qty, options })), ...o });
  x.tick = sec => { x.clock.offset += sec * 1000; };
  x.pay = (id, method = 'cash') => {
    const d = x.staff('statement', { id });
    return x.staff('pay', { id, method, amount: d.bill.remaining, received: d.bill.remaining, ref: 'x', expect_remaining: d.bill.remaining });
  };
  return x;
}
const water = [['น้ำเปล่า', 1]];

test('setup: คนนอกเรียกไม่ได้ และรันซ้ำไม่สร้างข้อมูลซ้ำ', () => {
  const x = shop(), n = x.rows('MenuItems').length;
  x.run('setup');
  assert.equal(x.rows('MenuItems').length, n);
  x.user.active = '';
  assert.throws(() => x.run('setup'));
  assert.throws(() => x.run('resetOwnerPassword'));
});

test('ออเดอร์ครบวงจร: สั่ง → ครัว → บิล → จ่าย → ปิดโต๊ะ → ปิดวัน', () => {
  const x = shop(), tb = x.open('A1'), c = x.join(tb);
  x.ok('customer.order', x.cart(c, [['ข้าวกะเพราหมูสับ', 2, [x.opt('เผ็ดน้อย'), x.opt('ไข่ดาว')]]]));
  let st = x.ok('customer.poll', c);
  assert.equal(st.session.orders[0].status, 'sending_to_kitchen');
  const cards = x.kds().cards;
  assert.equal(cards.length, 1);
  assert.equal(cards[0].table, 'A1');
  assert.equal(x.ok('customer.poll', c).session.orders[0].status, 'order_placed');
  x.staff('advance', { items: cards[0].items.map(i => i.id), to: 'food_ready' });
  assert.equal(x.kds().cards.length, 0);
  x.ok('customer.request', { ...c, type: 'bill' });
  assert.equal(x.staff('board').requests[0].type, 'bill');
  const d = x.staff('statement', { id: tb.id });
  assert.equal(d.bill.grand_total, 15000);
  assert.equal(d.bill.vat, 981); // 15000 × 7/107
  x.err('customer.order', x.cart(c, water), 'session_not_open');
  const pay = { s: x.s, id: tb.id, method: 'cash', amount: 15000, received: 20000, expect_remaining: 15000 };
  x.err('staff.pay', pay, 'need_shift');
  x.staff('shiftOpen', { cash: 100000 });
  x.err('staff.closeTable', { s: x.s, id: tb.id }, 'not_paid');
  const p = x.ok('staff.pay', pay);
  assert.equal(p.payments[0].change, 5000);
  assert.equal(p.bill.receipt_no, 'R000001');
  x.err('staff.pay', pay, 'need_statement');
  assert.equal(x.ok('customer.poll', c).session.status, 'paid');
  x.err('staff.closeDay', { s: x.s }, 'tables_open');
  x.staff('closeTable', { id: tb.id });
  x.err('customer.poll', c, 'session_closed');
  x.err('staff.closeDay', { s: x.s }, 'shifts_open');
  assert.equal(x.staff('shiftClose', { counted: 115000 }).diff, 0);
  const sum = x.staff('closeDay');
  assert.equal(sum.sales, 15000);
  assert.equal(x.rows('Orders').length, 0);
  assert.equal(x.rows('Orders_archive').length, 1);
  assert.equal(x.rows('DailySummary')[0].sales, 15000);
  x.open('A1');
});

test('กดยืนยันซ้ำด้วย key เดิมได้ออเดอร์เดียว', () => {
  const x = shop(), c = x.join(x.open('A1')), o = x.cart(c, water);
  const a = x.ok('customer.order', o), b = x.ok('customer.order', o);
  assert.equal(a.order_no, b.order_no);
  assert.equal(b.duplicate, true);
  assert.equal(x.rows('Orders').length, 1);
});

test('ราคาและชื่อที่มือถือส่งมาไม่ถูกใช้ แก้ราคาทีหลังไม่กระทบรายการเดิม', () => {
  const x = shop(), tb = x.open('A1'), c = x.join(tb), o = x.cart(c, water);
  Object.assign(o.cart[0], { price: 1, unit_price: 1, line_total: 0 });
  x.ok('customer.order', o);
  assert.equal(x.staff('detail', { id: tb.id }).bill.grand_total, 1500);
  x.staff('adminSave', { table: 'MenuItems', row: { ...x.item('น้ำเปล่า'), price_satang: 9900 } });
  assert.equal(x.staff('detail', { id: tb.id }).bill.grand_total, 1500);
  for (const qty of [0, -1, 1.5, '2', NaN]) {
    const bad = x.cart(c, water); bad.cart[0].qty = qty;
    x.err('customer.order', bad, 'bad_qty');
  }
});

test('ตัวเลือก: บังคับ เกิน ซ้ำ และของเมนูอื่น', () => {
  const x = shop({ order_cooldown_sec: 0 }), c = x.join(x.open('A1')), n = 'ข้าวกะเพราหมูสับ';
  const mild = x.opt('เผ็ดน้อย');
  x.err('customer.order', x.cart(c, [[n, 1]]), 'option_invalid');
  x.err('customer.order', x.cart(c, [[n, 1, [mild, x.opt('เผ็ดมาก')]]]), 'option_invalid');
  x.err('customer.order', x.cart(c, [[n, 1, [mild, mild]]]), 'option_invalid');
  x.err('customer.order', x.cart(c, [[n, 1, [mild, x.opt('หวานน้อย')]]]), 'option_invalid');
  x.staff('soldOut', { kind: 'option', id: mild, out: true });
  x.err('customer.order', x.cart(c, [[n, 1, [mild]]]), 'option_sold_out');
});

test('ของหมดระหว่างอยู่ในตะกร้า ไม่บันทึกทั้งออเดอร์ และเมนูใหม่ถึงลูกค้า', () => {
  const x = shop(), c = x.join(x.open('A1')), first = x.ok('customer.poll', c);
  x.staff('soldOut', { id: x.item('น้ำเปล่า').id, out: true });
  const p = x.err('customer.order', x.cart(c, [['น้ำเปล่า', 1], ['ซุปหม่าล่า', 1]]), 'items_unavailable');
  eq(p.items, [x.item('น้ำเปล่า').id]);
  assert.equal(x.rows('Orders').length, 0);
  const next = x.ok('customer.poll', { ...c, rev: first.rev });
  assert.equal(next.menu.items.find(i => i.name === 'น้ำเปล่า').out, true);
});

test('บุฟเฟต์: เมนูตามแพ็กเกจ โควตา และนาทีสุดท้าย', () => {
  const x = shop({ order_cooldown_sec: 0 }), std = x.pkg('บุฟเฟต์มาตรฐาน'), pre = x.pkg('บุฟเฟต์พรีเมียม');
  const plain = x.join(x.open('A1')), a = x.join(x.open('A2', { package_id: std.id })), tb = x.open('A3', { package_id: pre.id }), b = x.join(tb);
  const names = c => x.ok('customer.poll', c).menu.items.map(i => i.name);
  assert.ok(!names(plain).includes('หมูสไลด์'));
  assert.ok(names(a).includes('หมูสไลด์') && !names(a).includes('กุ้งถาดใหญ่'));
  assert.ok(names(b).includes('กุ้งถาดใหญ่'));
  x.err('customer.order', x.cart(plain, [['หมูสไลด์', 1]]), 'items_unavailable');
  x.err('customer.order', x.cart(a, [['กุ้งถาดใหญ่', 1]]), 'items_unavailable');
  assert.equal(x.err('customer.order', x.cart(b, [['หมูสไลด์', 7]]), 'limit_buffet_round').max, 6);
  x.err('customer.order', x.cart(b, [['กุ้งถาดใหญ่', 2], ['กุ้งถาดใหญ่', 1]]), 'limit_per_order');
  x.err('customer.order', x.cart(b, water), 'confirm_extra');
  x.ok('customer.order', x.cart(b, [['กุ้งถาดใหญ่', 2]]));
  x.ok('customer.order', x.cart(b, [['กุ้งถาดใหญ่', 2]]));
  x.err('customer.order', x.cart(b, [['กุ้งถาดใหญ่', 2]]), 'too_many_pending');
  const all = () => x.kds().cards.flatMap(k => k.items.map(i => i.id));
  x.staff('advance', { items: all(), to: 'food_ready' });
  x.ok('customer.order', x.cart(b, [['กุ้งถาดใหญ่', 2]]));
  assert.equal(x.err('customer.order', x.cart(b, [['กุ้งถาดใหญ่', 1]]), 'limit_per_session').left, 0);
  // ครัวยกเลิกเพราะของหมด โควตาคืน แต่ลูกค้าขอยกเลิกหลังเริ่มทำ โควตาไม่คืน
  let [i] = all();
  x.staff('cancelItem', { item_id: i, reason: 'ของหมด' });
  x.ok('customer.order', x.cart(b, [['กุ้งถาดใหญ่', 2]]));
  [i] = all();
  x.staff('advance', { items: [i], to: 'preparing' });
  x.staff('cancelItem', { item_id: i, reason: 'ลูกค้าขอ', customer_asked: true });
  x.err('customer.order', x.cart(b, [['กุ้งถาดใหญ่', 1]]), 'limit_per_session');

  const s = x.rows('Sessions').find(r => r.id === tb.id);
  assert.equal(s.last_order_at - s.opened_at, 75 * 60e3);
  const go = ms => { x.clock.offset += ms - x.now(); x.kds(); };
  go(s.last_order_at - 1000);
  x.ok('customer.order', x.cart(b, [['หมูสไลด์', 1]]));
  go(s.last_order_at + 1000);
  x.err('customer.order', x.cart(b, [['หมูสไลด์', 1]]), 'buffet_last_order');
  x.ok('customer.order', x.cart(b, water, { confirmed_extra: true }));
});

test('cooldown และจำกัดความถี่', () => {
  const x = shop(), c = x.join(x.open('A1'));
  x.ok('customer.order', x.cart(c, water));
  assert.ok(x.err('customer.order', x.cart(c, water), 'cooldown').sec > 50);
  x.tick(61); x.kds();
  x.ok('customer.order', x.cart(c, water));
  x.tick(60 - (x.now() / 1000) % 60);
  for (let i = 0; i < 10; i++) x.api('customer.order', x.cart(c, water));
  x.err('customer.order', x.cart(c, water), 'too_fast');
});

test('QR: ปลอม ออกใหม่ หมดอายุ เครื่องเต็ม และบล็อกเครื่อง', () => {
  const x = shop({ max_devices_default: 2 }), tb = x.open('A1'), c = x.join(tb);
  x.err('customer.poll', { t: 'x'.repeat(43), d: c.d }, 'qr_invalid');
  x.err('customer.poll', { t: { a: 1 }, d: c.d }, 'qr_invalid');
  x.err('customer.poll', { t: c.t, d: 'x'.repeat(43) }, 'need_join');
  assert.equal(x.ok('customer.join', c).d, c.d);
  const c2 = x.join(tb, 'เมฆ');
  x.err('customer.join', { t: tb.t, nickname: 'ฝน' }, 'devices_full');
  x.staff('device', { id: tb.id, add_slot: true });
  x.join(tb, 'ฝน');
  const rev = x.ok('customer.poll', c2).rev, dev = x.staff('detail', { id: tb.id }).devices.find(d => d.nickname === 'เมฆ');
  assert.equal(x.ok('customer.poll', { ...c2, rev }).session, undefined);
  x.staff('device', { id: tb.id, device_id: dev.id, blocked: true });
  x.err('customer.poll', { ...c2, rev }, 'device_blocked');
  x.err('customer.order', x.cart(c2, water), 'device_blocked');
  const r1 = x.ok('customer.poll', c).rev, slip = x.staff('newQr', { id: tb.id });
  x.err('customer.poll', { ...c, rev: r1 }, 'qr_invalid');
  const fresh = { t: slip.url.split('?t=')[1], d: c.d };
  x.ok('customer.poll', fresh);
  x.tick(13 * 3600);
  x.err('customer.poll', fresh, 'qr_expired');
  assert.ok(!JSON.stringify(x.book.sheets.Tokens.rows).includes(tb.t));
});

test('ร้านปิด พักรับออเดอร์ และจอครัวหลุด ยังเรียกพนักงานได้', () => {
  const x = shop(), c = x.join(x.open('A1'));
  x.staff('pause', { paused: true });
  x.err('customer.order', x.cart(c, water), 'merchant_paused');
  x.ok('customer.request', { ...c, type: 'utensils' });
  x.err('customer.request', { ...c, type: 'utensils' }, 'already_called');
  x.err('customer.request', { ...c, type: 'other' }, 'need_note');
  x.staff('pause', { paused: false });
  x.tick(121);
  assert.equal(x.ok('customer.poll', c).branch.reason, 'kitchen_offline');
  x.err('customer.order', x.cart(c, water), 'kitchen_offline');
  x.kds();
  x.ok('customer.order', x.cart(c, water));
  x.tick((21.6 - 12) * 3600); x.kds();
  x.err('customer.order', x.cart(c, water), 'last_order_passed');
  x.tick(3600); x.kds();
  x.err('customer.order', x.cart(c, water), 'merchant_closed');
});

test('ออเดอร์ที่เข้าก่อนจอครัวหลุด ส่งครบเมื่อจอกลับมา', () => {
  const x = shop(), c = x.join(x.open('A1'));
  x.ok('customer.order', x.cart(c, water));
  x.tick(300);
  assert.equal(x.kds().cards.length, 1);
  assert.equal(x.kds().cards.length, 1);
  assert.equal(x.rows('OrderItems').length, 1);
});

test('พนักงานอนุมัติก่อน: ลูกค้ายกเลิกได้เฉพาะก่อนอนุมัติ และเฉพาะของตัวเอง', () => {
  const x = shop({ order_approval_mode: 'staff_approve', order_cooldown_sec: 0 }), tb = x.open('A1'), c = x.join(tb), c2 = x.join(tb, 'เมฆ');
  x.ok('customer.order', x.cart(c, water));
  assert.equal(x.kds().cards.length, 0);
  let id = x.rows('Orders')[0].id;
  x.err('customer.cancelOrder', { ...c2, order_id: id }, 'not_found');
  x.ok('customer.cancelOrder', { ...c, order_id: id });
  x.ok('customer.order', x.cart(c, water));
  id = x.rows('Orders')[1].id;
  x.err('staff.statement', { s: x.s, id: tb.id }, 'pending_approval');
  x.staff('approve', { order_id: id });
  x.err('customer.cancelOrder', { ...c, order_id: id }, 'cannot_cancel');
  assert.equal(x.kds().cards.length, 1);
});

test('ย้ายและรวมโต๊ะที่มีของค้างในครัว', () => {
  const x = shop({ order_cooldown_sec: 0 }), p = x.pkg('บุฟเฟต์มาตรฐาน').id;
  const a = x.open('A1', { package_id: p }), ca = x.join(a);
  x.tick(600); x.kds();
  const b = x.open('A2', { package_id: p, adults: 3 }), cb = x.join(b, 'เมฆ'), other = x.open('A4');
  x.ok('customer.order', x.cart(cb, [['หมูสไลด์', 2]]));
  x.err('staff.moveTable', { s: x.s, id: b.id, table_id: x.table('A1') }, 'table_busy');
  x.staff('moveTable', { id: b.id, table_id: x.table('A3') });
  let card = x.kds().cards[0];
  eq([card.table, card.moved_from], ['A3', 'A2']);
  x.err('staff.mergeTable', { s: x.s, id: a.id, from_id: other.id }, 'package_mismatch');
  const ends = x.staff('detail', { id: a.id }).buffet_ends_at;
  x.staff('mergeTable', { id: a.id, from_id: b.id });
  const st = x.ok('customer.poll', cb).session;
  eq([st.table, st.adults, st.buffet.ends_at, st.orders.length], ['A1', 5, ends, 1]);
  card = x.kds().cards[0];
  eq([card.table, card.moved_from], ['A1', 'A3']);
  assert.equal(x.ok('customer.poll', ca).session.orders.length, 1);
  x.open('A3');
});

test('บิล: VAT ค่าบริการ ส่วนลด ปัดเศษ เกินเวลา', () => {
  const { Core } = create().g;
  const s = { adults: 2, children: 1, discount_type: '', discount_value: 0, leftover_g: 0, buffet_ends_at: 0 };
  const items = [{ status: 'food_ready', name: 'x', options: [], unit_price: 3333, qty: 3, line_total: 9999 }, { status: 'cancel_item', name: 'y', options: [], unit_price: 100, qty: 1, line_total: 100 }];
  const st = { service_charge_bp: 1000, vat_mode: 'exclude', vat_rate_bp: 700, round_mode: 'none' };
  const calc = (a = {}, b = {}, pkg = null, now = 0) => { const r = Core.calcBill({ ...s, ...a }, items, pkg, { ...st, ...b }, now); return [r.subtotal, r.discount, r.service_charge, r.vat, r.rounding, r.grand_total]; };
  eq(calc(), [9999, 0, 1000, 770, 0, 11769]);
  eq(calc({}, { vat_mode: 'include' }), [9999, 0, 1000, 720, 0, 10999]);
  eq(calc({}, { round_mode: 'nearest_baht' }), [9999, 0, 1000, 770, 31, 11800]);
  eq(calc({}, { round_mode: 'down_baht' }), [9999, 0, 1000, 770, -69, 11700]);
  eq(calc({ discount_type: 'percent', discount_value: 1000 }, { vat_mode: 'none' }), [9999, 1000, 900, 0, 0, 9899]);
  eq(calc({ discount_type: 'amount', discount_value: 99999 }), [9999, 9999, 0, 0, 0, 0]);
  const pkg = { name: 'p', price_adult_satang: 21900, price_child_satang: 12900, overtime_grace_min: 5, overtime_fee_satang: 100, leftover_fee_satang: 5000 };
  const T = 1e9, bare = { service_charge_bp: 0, vat_mode: 'none' }, base = 9999 + 56700;
  assert.equal(calc({ buffet_ends_at: T }, bare, pkg, T + 5 * 60e3)[0], base);
  assert.equal(calc({ buffet_ends_at: T }, bare, pkg, T + 7 * 60e3)[0], base + 600);
  assert.equal(calc({ buffet_ends_at: T, waive_overtime: true, leftover_g: 250 }, bare, pkg, T + 7 * 60e3)[0], base + 12500);
});

test('จ่ายหลายวิธี กันรับเงินซ้ำ และสำเนาสเตทเมนต์', () => {
  const x = shop(), tb = x.open('A1'), c = x.join(tb);
  x.ok('customer.order', x.cart(c, [['ซุปหม่าล่า', 2]]));
  x.staff('shiftOpen', { cash: 0 });
  x.staff('statement', { id: tb.id });
  assert.equal(x.staff('statement', { id: tb.id }).bill.printed_count, 2);
  const half = { s: x.s, id: tb.id, method: 'transfer', amount: 4900, ref: 'KB1', expect_remaining: 9800 };
  x.ok('staff.pay', half);
  x.err('staff.pay', half, 'changed_retry');
  x.err('staff.reopen', { s: x.s, id: tb.id, reason: 'x' }, 'has_payment');
  x.err('staff.voidSession', { s: x.s, id: tb.id, reason: 'x' }, 'has_payment');
  x.err('staff.pay', { ...half, method: 'cash', received: 4000, expect_remaining: 4900 }, 'cash_short');
  assert.equal(x.staff('pay', { id: tb.id, method: 'cash', amount: 4900, received: 5000, expect_remaining: 4900 }).status, 'paid');
  const v = x.staff('shift').shift;
  eq([v.cash, v.transfer, v.expected], [4900, 4900, 4900]);
  x.err('staff.shiftClose', { s: x.s, counted: 50000 }, 'need_reason');
});

test('สิทธิ์: บทบาทต่ำทำไม่ได้ ผู้จัดการอนุมัติแทนได้ และห้ามยกระดับตัวเอง', () => {
  const x = shop();
  const add = (code, role, new_pin, s = x.s) => x.api('staff.adminSave', { s, table: 'Staff', row: { code, name: code, role, new_pin, is_active: true } });
  assert.ok(add('W1', 'waiter', '123456').ok);
  assert.ok(add('M1', 'manager', 'manager-1').ok);
  assert.equal(add('M2', 'manager', '123456').error, 'weak_pin');
  assert.equal(add('w1', 'waiter', '123456').error, 'duplicate');
  const w = x.ok('staff.login', { code: 'W1', pin: '123456' }).s;
  x.err('staff.board', { s: 'x'.repeat(43) }, 'need_login');
  x.err('staff.detail', { s: w, id: 'x' }, 'must_change_pin');
  x.ok('staff.changePin', { s: w, old_pin: '123456', new_pin: '654321' });
  const m = x.ok('staff.login', { code: 'M1', pin: 'manager-1' }).s;
  x.ok('staff.changePin', { s: m, old_pin: 'manager-1', new_pin: 'manager-2' });

  const tb = x.open('A1');
  for (const [fn, a] of [['voidSession', { id: tb.id, reason: 'x' }], ['pause', { paused: true }], ['closeDay', {}], ['adminSave', { table: 'Settings', row: {} }], ['adminList', { table: 'Staff' }], ['statement', { id: tb.id }], ['kitchen', {}]]) {
    x.err('staff.' + fn, { s: w, ...a }, 'need_approval');
  }
  x.err('staff.voidSession', { s: w, id: tb.id, reason: 'x', approver: { code: 'M1', pin: 'nope' } }, 'bad_login');
  x.err('staff.voidSession', { s: w, id: tb.id, reason: 'x', approver: { code: 'W1', pin: '654321' } }, 'no_permission');
  x.ok('staff.voidSession', { s: w, id: tb.id, reason: 'ลูกค้าไม่มา', approver: { code: 'M1', pin: 'manager-2' } });
  const log = x.rows('Audit').at(-1);
  eq([log.actor_name, log.approved_by !== ''], ['W1', true]);

  assert.equal(add('O2', 'owner', 'owner-pass-2', m).error, 'no_permission');
  const list = x.ok('staff.adminList', { s: m, table: 'Staff' }).rows;
  assert.ok(!JSON.stringify(list).includes('pin_hash'));
  const owner = list.find(r => r.role === 'owner');
  x.err('staff.adminSave', { s: m, table: 'Staff', row: { ...owner, new_pin: 'hacked-pass' } }, 'no_permission');
  x.err('staff.adminSave', { s: x.s, table: 'Staff', row: { ...owner, is_active: false } }, 'self_lockout');
  const wr = list.find(r => r.code === 'W1');
  x.ok('staff.adminSave', { s: m, table: 'Staff', row: { ...wr, is_active: false } });
  x.err('staff.board', { s: w }, 'need_login');
});

test('ใส่ PIN ผิด 5 ครั้ง ล็อก 15 นาที', () => {
  const x = shop();
  for (let i = 0; i < 5; i++) x.err('staff.login', { code: 'OWNER', pin: 'bad' }, 'bad_login');
  x.err('staff.login', { code: 'OWNER', pin: 'owner-pass-1' }, 'locked_out');
  x.tick(901);
  x.ok('staff.login', { code: 'OWNER', pin: 'owner-pass-1' });
});

test('สร้างรหัสเจ้าของใหม่แล้วปลดล็อกทันที รหัสเก่าใช้ไม่ได้', () => {
  const x = shop();
  for (let i = 0; i < 5; i++) x.err('staff.login', { code: 'OWNER', pin: 'bad' }, 'bad_login');
  x.run('resetOwnerPassword');
  const pin = [...x.logs.join('\n').matchAll(/ชั่วคราว: (\w+)/g)].pop()[1];
  x.err('staff.login', { code: 'OWNER', pin: 'owner-pass-1' }, 'bad_login');
  assert.equal(x.ok('staff.login', { code: 'OWNER', pin }).me.must_change, true);
});

test('ช่องว่างหัวท้ายที่ติดมากับรหัสถูกตัด ทั้งตอนตั้งและตอนเข้า', () => {
  const x = shop();
  x.ok('staff.login', { code: ' owner ', pin: ' owner-pass-1\n' });
  x.err('staff.login', { code: 'OWNER', pin: 'owner- pass-1' }, 'bad_login');
  x.err('staff.changePin', { s: x.s, old_pin: 'owner-pass-1', new_pin: 'owner-pass-1 ' }, 'same_pin');
  x.err('staff.changePin', { s: x.s, old_pin: 'owner-pass-1', new_pin: 'short       ' }, 'weak_pin');
  x.ok('staff.changePin', { s: x.s, old_pin: 'owner-pass-1 ', new_pin: ' owner-pass-2 ' });
  x.ok('staff.login', { code: 'OWNER', pin: 'owner-pass-2' });
});

test('ข้อความจากลูกค้าไม่กลายเป็นสูตรในชีต และเลขโต๊ะ 08 ไม่เพี้ยน', () => {
  const x = shop(), tb = x.open('A1');
  x.join(tb, '=IMPORTXML(1)');
  assert.equal(x.staff('detail', { id: tb.id }).devices[0].nickname, '=IMPORTXML(1)');
  const z = x.rows('Zones')[0].id;
  x.staff('adminSave', { table: 'Tables', row: { code: '08', zone_id: z, seats: 2, sort: 0, is_active: true } });
  assert.ok(x.staff('board').tables.some(t => t.code === '08'));
});

test('เวลาเปิดร้านข้ามเที่ยงคืนและวันหยุด', () => {
  const { Core } = create().g, at = s => Date.parse(s + '+07:00');
  const hours = [{ day_of_week: 5, open_time: '18:00', close_time: '02:00', last_order_time: '01:30' }]; // ศุกร์
  const st = (s, hol = []) => { const r = Core.branchState(at(s), hours, hol, {}, true); return r.ok ? 'open' : r.reason; };
  assert.equal(st('2026-12-18T17:59'), 'merchant_not_open');
  assert.equal(st('2026-12-18T18:00'), 'open');
  assert.equal(st('2026-12-19T01:29'), 'open');
  assert.equal(st('2026-12-19T01:30'), 'last_order_passed');
  assert.equal(st('2026-12-19T02:00'), 'merchant_closed');
  assert.equal(st('2026-12-18T19:00', [{ date: '2026-12-18', is_closed: true }]), 'merchant_closed');
});

test('โพลที่ไม่มีอะไรเปลี่ยนต้องไม่อ่านชีตของออเดอร์', () => {
  const x = shop(), c = x.join(x.open('A1')), rev = x.ok('customer.poll', c).rev;
  const b = x.staff('board').rev, reads = () => Object.values(x.book.sheets).reduce((m, s) => m + s.reads, 0);
  const n = reads();
  x.ok('customer.poll', { ...c, rev });
  x.staff('board', { rev: b });
  assert.equal(reads(), n);
});

test('อัปโหลดรูปเมนู: เฉพาะคนมีสิทธิ์ รับเฉพาะ JPEG และลูกค้าเห็นรูป', () => {
  const x = shop(), jpg = Buffer.concat([Buffer.from([255, 216, 255, 224]), Buffer.alloc(200, 7), Buffer.from([255, 217])]).toString('base64');
  const { url } = x.staff('uploadImage', { data: jpg, name: 'น้ำเปล่า' });
  assert.match(url, /^https:\/\/lh3\.googleusercontent\.com\/d\/file\d+=w800$/);
  const file = x.drive.get(/d\/(\w+)=/.exec(url)[1]);
  eq(file.access, [{ role: 'reader', type: 'anyone' }]);
  eq(x.drive.get(file.parents[0]).access, []);
  x.staff('uploadImage', { data: jpg, name: '' });
  assert.equal([...x.drive.values()].filter(f => /folder/.test(f.mimeType)).length, 1);
  for (const data of [undefined, '', 'data:image/jpeg;base64,' + jpg, Buffer.alloc(300, 1).toString('base64'), Buffer.from('<svg onload=x>'.repeat(20)).toString('base64'), 'A'.repeat(1000004)]) x.err('staff.uploadImage', { s: x.s, data }, 'bad_image');
  x.staff('adminSave', { table: 'Staff', row: { code: 'W9', name: 'w', role: 'waiter', is_active: true, new_pin: '123456' } });
  const w = x.ok('staff.login', { code: 'W9', pin: '123456' }).s;
  x.ok('staff.changePin', { s: w, old_pin: '123456', new_pin: '654321' });
  x.err('staff.uploadImage', { s: w, data: jpg }, 'need_approval');
  x.err('staff.uploadImage', { data: jpg }, 'need_login');
  x.staff('adminSave', { table: 'MenuItems', row: { ...x.item('น้ำเปล่า'), image_url: url } });
  x.err('staff.adminSave', { s: x.s, table: 'MenuItems', row: { ...x.item('น้ำเปล่า'), image_url: 'javascript:1' } }, 'invalid');
  assert.equal(x.ok('customer.poll', x.join(x.open('A1'))).menu.items.find(i => i.name === 'น้ำเปล่า').img, url);
});

test('รูปโปรไฟล์ร้าน: ลูกค้าเห็น และชื่อร้านแปลกๆ ไม่ทำหน้าเว็บพัง', () => {
  const x = shop({ store_logo: 'https://lh3.googleusercontent.com/d/abc=w800', store_name: '</script><b>ร้าน//ก' });
  eq(x.ok('customer.poll', x.join(x.open('A1'))).store.logo, 'https://lh3.googleusercontent.com/d/abc=w800');
  const tb = x.open('A2');
  assert.equal(tb.slip.logo, 'https://lh3.googleusercontent.com/d/abc=w800');
  assert.equal(x.staff('detail', { id: tb.id }).bill.store.logo, 'https://lh3.googleusercontent.com/d/abc=w800');
  const js = x.run('storeJson_');
  assert.ok(!/[<\/]/.test(js));
  eq(JSON.parse(js), { name: '</script><b>ร้าน//ก', logo: 'https://lh3.googleusercontent.com/d/abc=w800' });
  x.err('staff.adminSave', { s: x.s, table: 'Settings', row: { ...x.staff('adminList', { table: 'Settings' }).row, store_logo: 'http://x' } }, 'invalid');
});

test('เรียกได้เฉพาะคำสั่งที่เปิดไว้', () => {
  const x = shop();
  for (const fn of ['', 'staff', 'staff.constructor', 'customer.__proto__', 'Db.all', 'staff.toString']) x.err(fn, {}, 'bad_request');
  const open = Object.keys(x.g).filter(k => typeof x.g[k] === 'function' && !k.endsWith('_') && !['Date', 'qrcode'].includes(k));
  eq(open.sort(), ['api', 'doGet', 'resetOwnerPassword', 'setup']);
});
