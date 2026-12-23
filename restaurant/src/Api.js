/**
 * คำสั่งที่หน้าเว็บเรียกได้ทั้งหมด เข้าทาง api() ใน Code.js ทางเดียว
 * Customer ยืนยันตัวด้วยโทเคนใน QR + รหัสเครื่อง, Staff ยืนยันด้วยโทเคนหลังใส่ PIN
 */
var Api = (function () {
  var ACTIVE = ['open', 'bill_requested', 'statement_printed', 'paid'];
  var REQUEST_TYPES = ['utensils', 'tableware', 'refill', 'bill', 'other'];

  function no(code, params) { var e = new Error(code); e.code = code; e.params = params || {}; throw e; }
  function now() { return Date.now(); }
  function text(v, max) { return String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); }
  function byId(rows) { var m = {}; rows.forEach(function (r) { m[r.id] = r; }); return m; }
  function isActive(s) { return ACTIVE.indexOf(s.status) >= 0; }
  function ordering(s) { return s.status === 'open' || s.status === 'bill_requested'; }
  function pkgOf(s) { return s.package_id ? Core.own(byId(Db.config('Packages')), s.package_id) : null; }
  function tableCode(s) { var t = Core.own(byId(Db.config('Tables')), s.table_id); return t ? t.code : '?'; }
  /** นับเฉพาะรายการที่มีหัวออเดอร์ ถ้าการบันทึกล้มกลางทาง รายการกำพร้าจะไม่ถูกคิดเงิน */
  function sessionItems(sid) {
    var known = byId(Db.where('Orders', 'session_id', sid));
    return Db.where('OrderItems', 'session_id', sid).filter(function (i) { return known[i.order_id]; });
  }
  function touch(sid) { Db.touch('s:' + sid); Db.touch('staff'); }

  function kitchenOnline(t) {
    var last = Number(Db.cache().get('kds:last') || 0);
    return t - last < Core.KDS_TIMEOUT;
  }
  function branch(t) {
    return Core.branchState(t, Db.config('Hours'), Db.config('Holidays'), Db.settings(), kitchenOnline(t));
  }

  function limit(key, max, sec) {
    var k = 'rl:' + key + ':' + Math.floor(now() / (sec * 1000)), n = Number(Db.cache().get(k) || 0) + 1;
    Db.cache().put(k, String(n), sec + 5);
    if (n > max) no('too_fast');
  }

  function log(item, to, actorType, actorId, t) {
    Db.insert('StatusLog', { at: t, item_id: item.id, order_id: item.order_id, from_status: item.status, to_status: to, actor_type: actorType, actor_id: actorId });
  }
  function setItem(item, to, actorType, actorId, t) {
    log(item, to, actorType, actorId, t);
    item.status = to;
    if (to === 'sending_to_kitchen') item.sent_at = t;
    if (to === 'food_ready') item.ready_at = t;
    Db.update('OrderItems', item);
  }
  function syncOrder(orderId) {
    var o = Db.find('Orders', orderId), st = Core.orderStatus(Db.where('OrderItems', 'order_id', orderId));
    if (o && o.status !== st) { o.status = st; Db.update('Orders', o); }
  }

  function context(s, t, staff) {
    return {
      now: t, session: s, pkg: pkgOf(s), settings: Db.settings(), branch: staff ? { ok: true } : branch(t), staff: staff,
      items: byId(Db.config('MenuItems')), categories: byId(Db.config('Categories')),
      groups: byId(Db.config('OptionGroups').filter(function (g) { return g.is_active; })),
      options: byId(Db.config('Options')),
      sessionItems: sessionItems(s.id), orders: Db.where('Orders', 'session_id', s.id)
    };
  }

  /** บันทึกออเดอร์ที่ผ่านการตรวจแล้ว เขียนรายการก่อนหัวออเดอร์ ถ้าล้มกลางทางจะไม่มีออเดอร์ที่ยอดขาด */
  function saveOrder(s, lines, o, status, actorType, actorId, t) {
    var no_ = Db.all('Orders').reduce(function (m, r) { return Math.max(m, r.order_no); }, 0) + 1;
    var id = Db.id();
    var rows = lines.map(function (l) {
      return {
        id: Db.id(), order_id: id, session_id: s.id, menu_item_id: l.menu_item_id, name: l.name, name_en: l.name_en,
        unit_price: l.unit_price, qty: l.qty, options: l.options, line_total: l.line_total, station_id: l.station_id,
        note: l.note, status: status, sent_at: t, ready_at: status === 'food_ready' ? t : 0, cancel_reason: '',
        cancelled_by: '', counts_quota: false
      };
    });
    Db.insert('OrderItems', rows);
    Db.insert('Orders', {
      id: id, session_id: s.id, order_no: no_, device_row_id: o.device || '', nickname: o.nickname, status: status,
      idempotency_key: o.key, submitted_at: t, by_staff: o.staff || '', moved_from: ''
    });
    Db.insert('StatusLog', rows.map(function (r) {
      return { at: t, item_id: r.id, order_id: id, from_status: '', to_status: status, actor_type: actorType, actor_id: actorId };
    }));
    touch(s.id);
    return { order_no: no_ };
  }

  function billFor(s, t) {
    var row = Db.where('Bills', 'session_id', s.id)[0];
    if (row && (s.status === 'statement_printed' || s.status === 'paid' || s.status === 'closed')) return row;
    return Core.calcBill(s, sessionItems(s.id), pkgOf(s), Db.settings(), t);
  }
  function paidTotal(sid) {
    return Db.where('Payments', 'session_id', sid).reduce(function (m, p) { return m + p.amount; }, 0);
  }
  function billView(s, t) {
    var b = billFor(s, t), paid = paidTotal(s.id), st = Db.settings();
    return {
      lines: b.lines, subtotal: b.subtotal, discount: b.discount, service_charge: b.service_charge, vat: b.vat,
      vat_mode: b.vat_mode, rounding: b.rounding, grand_total: b.grand_total, paid: paid, remaining: b.grand_total - paid,
      printed_at: b.printed_at || 0, printed_count: b.printed_count || 0, receipt_no: b.receipt_no || '', paid_at: b.paid_at || 0,
      store: { name: st.store_name, logo: st.store_logo, address: st.store_address, phone: st.store_phone, tax_id: st.tax_id, footer: st.receipt_footer }
    };
  }

  function itemView(i) {
    return {
      id: i.id, menu_item_id: i.menu_item_id, name: i.name, name_en: i.name_en, qty: i.qty, options: i.options, note: i.note, total: i.line_total,
      status: i.status, sent_at: i.sent_at, reason: i.cancel_reason, counts: !Core.isCancelled(i.status) || i.counts_quota
    };
  }
  function ordersView(s, deviceRowId) {
    var items = sessionItems(s.id);
    return Db.where('Orders', 'session_id', s.id).map(function (o) {
      return {
        id: o.id, no: o.order_no, nickname: o.nickname, at: o.submitted_at, status: o.status, by_staff: !!o.by_staff,
        mine: !!deviceRowId && o.device_row_id === deviceRowId,
        items: items.filter(function (i) { return i.order_id === o.id; }).map(itemView)
      };
    }).sort(function (a, b) { return b.at - a.at; });
  }

  function menuView(pkg) {
    var cats = byId(Db.config('Categories')), usedGroups = {};
    var items = Db.config('MenuItems').filter(function (i) { return Core.itemVisible(i, cats[i.category_id], pkg, null); }).map(function (i) {
      i.option_group_ids.forEach(function (g) { usedGroups[g] = 1; });
      return {
        id: i.id, cat: i.category_id, name: i.name_th, name_en: i.name_en, desc: i.description, img: i.image_url,
        price: i.item_type === 'buffet_included' ? 0 : i.price_satang, type: i.item_type, max_order: i.max_qty_per_order,
        max_session: i.max_qty_per_session, groups: i.option_group_ids, rec: i.is_recommended, out: i.is_sold_out, sort: i.sort
      };
    });
    var opts = Db.config('Options').filter(function (o) { return o.is_active; }).sort(function (a, b) { return a.sort - b.sort; });
    return {
      items: items.sort(function (a, b) { return (b.rec - a.rec) || (a.sort - b.sort); }),
      categories: Db.config('Categories').filter(function (c) { return items.some(function (i) { return i.cat === c.id; }); })
        .sort(function (a, b) { return a.sort - b.sort; })
        .map(function (c) { return { id: c.id, name: c.name_th, name_en: c.name_en, from: c.available_from, to: c.available_to }; }),
      groups: Db.config('OptionGroups').filter(function (g) { return g.is_active && usedGroups[g.id]; }).map(function (g) {
        return {
          id: g.id, name: g.name_th, name_en: g.name_en, min: g.min_select, max: g.max_select,
          options: opts.filter(function (o) { return o.group_id === g.id; }).map(function (o) {
            return { id: o.id, name: o.name_th, name_en: o.name_en, extra: o.extra_satang, out: o.is_sold_out };
          })
        };
      })
    };
  }

  // ───────────────────────── ลูกค้า ─────────────────────────

  function tokenSession(token) {
    if (typeof token !== 'string' || token.length < 40 || token.length > 60) no('qr_invalid');
    var row = Db.where('Tokens', 'token_hash', Db.hash(token))[0];
    if (!row) no('qr_invalid');
    var s = Db.find('Sessions', row.session_id);
    if (!s || !isActive(s)) no('session_closed');
    if (row.revoked_at) no('qr_invalid');
    if (now() >= row.expires_at) no('qr_expired');
    return { session: s, token: row };
  }
  function customer(a) {
    var x = tokenSession(a.t);
    var h = typeof a.d === 'string' && a.d ? Db.hash(a.d) : '';
    var dev = h && Db.where('Devices', 'session_id', x.session.id).filter(function (d) { return d.device_hash === h; })[0];
    if (!dev) no('need_join');
    if (dev.is_blocked) no('device_blocked');
    x.device = dev;
    return x;
  }

  function customerState(x, t, srev) {
    var s = x.session, pkg = pkgOf(s);
    // ผูกสิทธิ์ไว้กับรุ่นข้อมูลของโต๊ะ ยกเลิก QR/บล็อกเครื่อง/ย้ายโต๊ะ ทำให้รุ่นเปลี่ยน สิทธิ์ที่แคชไว้จึงหมดอายุทันที
    var seen = { sid: s.id, srev: srev, exp: x.token.expires_at };
    Db.cache().put('ca:' + x.token.token_hash + ':' + x.device.device_hash, JSON.stringify(seen), 300);
    return {
      table: tableCode(s), status: s.status, adults: s.adults, children: s.children, nickname: x.device.nickname,
      buffet: pkg && {
        name: pkg.name, ends_at: s.buffet_ends_at, last_order_at: s.last_order_at, warn_min: pkg.warn_before_end_min,
        grace_min: pkg.overtime_grace_min, round_max: (s.adults + s.children) * pkg.qty_per_person_per_order,
        addon_after: pkg.addon_after_last_order
      },
      orders: ordersView(s, x.device.id), bill: billView(s, t),
      requests: Db.where('Requests', 'session_id', s.id).filter(function (r) { return r.status !== 'done'; })
        .map(function (r) { return { type: r.type, status: r.status, at: r.created_at }; })
    };
  }

  var Customer = {
    join: function (a) {
      tokenSession(a.t); // ปัดคำขอที่โทเคนผิดทิ้งก่อนเข้าคิวล็อก
      limit('join:' + Db.hash(a.t), 20, 60);
      return Db.locked(function () {
        var x = tokenSession(a.t), rows = Db.where('Devices', 'session_id', x.session.id), t = now();
        if (typeof a.d === 'string' && a.d) {
          var h = Db.hash(a.d), old = rows.filter(function (d) { return d.device_hash === h; })[0];
          if (old && old.is_blocked) no('device_blocked');
          if (old) return { d: a.d };
        }
        var max = x.session.max_devices || Db.settings().max_devices_default;
        if (rows.filter(function (d) { return !d.is_blocked; }).length >= max) no('devices_full');
        var nick = text(a.nickname, 20);
        if (!nick) no('need_nickname');
        var secret = Db.secret();
        Db.insert('Devices', {
          id: Db.id(), session_id: x.session.id, device_hash: Db.hash(secret), nickname: nick,
          user_agent: text(a.ua, 120), first_seen_at: t, is_blocked: false
        });
        touch(x.session.id);
        return { d: secret };
      });
    },

    poll: function (a) {
      var t = now(), known = a.rev || {}, crev = Db.rev('cfg'), out = { now: t }, seen = null;
      if (typeof a.t === 'string' && typeof a.d === 'string') {
        try { seen = JSON.parse(Db.cache().get('ca:' + Db.hash(a.t) + ':' + Db.hash(a.d))); } catch (e) { seen = null; }
      }
      var fresh = seen && seen.srev === Db.rev('s:' + seen.sid) && seen.srev === known.s && t < seen.exp;
      if (fresh) out.rev = { s: seen.srev, c: crev };
      else {
        // อ่านรุ่นก่อนอ่านข้อมูลเสมอ ถ้ามีการเขียนแทรกจะได้ข้อมูลใหม่กับรุ่นเก่า แล้วรอบหน้าอ่านซ้ำ
        var first = customer(a), srev = Db.rev('s:' + first.session.id);
        Db.reset();
        var x = customer(a);
        out.session = customerState(x, t, srev);
        out.rev = { s: srev, c: crev };
        seen = { sid: x.session.id };
        if (known.c !== crev || a.full) out.menu = menuView(pkgOf(x.session));
      }
      if (fresh && known.c !== crev) out.menu = menuView(pkgOf(Db.find('Sessions', seen.sid)));
      if (out.menu) {
        var st = Db.settings();
        out.store = { name: st.store_name, logo: st.store_logo, vat_mode: st.vat_mode, service_bp: st.service_charge_bp };
      }
      out.branch = branch(t);
      return out;
    },

    order: function (a) {
      if (typeof a.key !== 'string' || !/^[\w-]{8,64}$/.test(a.key)) no('bad_request');
      customer(a);
      limit('order:' + Db.hash(a.t), 10, 60);
      return Db.locked(function () {
        var x = customer(a), s = x.session, t = now();
        var dup = Db.where('Orders', 'idempotency_key', a.key).filter(function (o) { return o.session_id === s.id; })[0];
        if (dup) return { order_no: dup.order_no, duplicate: true };
        var r = Core.buildOrder(context(s, t, false), a.cart, a.confirmed_extra === true);
        if (r.error) no(r.error, r.params);
        var status = Db.settings().order_approval_mode === 'staff_approve' ? 'got_your_order' : 'sending_to_kitchen';
        return saveOrder(s, r.lines, { device: x.device.id, nickname: x.device.nickname, key: a.key }, status, 'customer', x.device.id, t);
      });
    },

    cancelOrder: function (a) {
      return Db.locked(function () {
        var x = customer(a), o = Db.find('Orders', a.order_id), t = now();
        if (!o || o.session_id !== x.session.id || o.device_row_id !== x.device.id) no('not_found');
        var items = Db.where('OrderItems', 'order_id', o.id);
        if (!items.every(function (i) { return i.status === 'got_your_order'; })) no('cannot_cancel');
        items.forEach(function (i) { setItem(i, 'customer_cancel', 'customer', x.device.id, t); });
        syncOrder(o.id);
        touch(x.session.id);
        return {};
      });
    },

    request: function (a) {
      if (REQUEST_TYPES.indexOf(a.type) < 0) no('bad_request');
      var note = text(a.note, 100);
      if (a.type === 'other' && !note) no('need_note');
      customer(a);
      return Db.locked(function () {
        var s = customer(a).session, t = now();
        if (s.status === 'paid') no('session_not_open');
        var mine = Db.where('Requests', 'session_id', s.id).filter(function (r) { return r.type === a.type; });
        if (mine.some(function (r) { return r.status !== 'done'; })) no('already_called');
        if (mine.some(function (r) { return t - r.created_at < 30000; })) no('too_fast');
        Db.insert('Requests', { id: Db.id(), session_id: s.id, type: a.type, note: note, status: 'pending', created_at: t, handled_by: '', handled_at: 0 });
        if (a.type === 'bill' && s.status === 'open') { s.status = 'bill_requested'; Db.update('Sessions', s); }
        touch(s.id);
        return {};
      });
    }
  };

  // ───────────────────────── พนักงาน ─────────────────────────

  function staffRow(id) { return Core.own(byId(Db.config('Staff')), id); }

  /** ตัดช่องว่างหัวท้ายที่มักติดมาตอนคัดลอก ใช้ทั้งตอนตั้งและตอนตรวจ */
  function cleanPin(pin) { return String(pin || '').trim(); }

  function checkPin(code, pin) {
    code = text(code, 30).toUpperCase();
    var k = 'pin:' + Db.hash(code), n = Number(Db.cache().get(k) || 0);
    if (n >= 5) no('locked_out');
    var u = Db.config('Staff').filter(function (x) { return x.code.toUpperCase() === code && x.is_active; })[0];
    if (!u || !u.pin_hash || u.pin_hash !== Db.pinHash(cleanPin(pin), u.pin_salt)) {
      Db.cache().put(k, String(n + 1), 900);
      no('bad_login');
    }
    Db.cache().remove(k);
    return u;
  }

  function staff(a) {
    if (typeof a.s !== 'string' || a.s.length < 40) no('need_login');
    var h = Db.hash(a.s), hit = Db.cache().get('ss:' + h), row;
    if (hit) row = JSON.parse(hit);
    else {
      row = Db.where('StaffSessions', 'token_hash', h)[0];
      if (!row) no('need_login');
      Db.cache().put('ss:' + h, JSON.stringify({ staff_id: row.staff_id, expires_at: row.expires_at, salt: (staffRow(row.staff_id) || {}).pin_salt }), 900);
      row = { staff_id: row.staff_id, expires_at: row.expires_at };
    }
    var u = staffRow(row.staff_id);
    if (!u || !u.is_active || now() >= row.expires_at) no('need_login');
    return u;
  }

  /** คืนตัวตนผู้ทำรายการ ถ้าสิทธิ์ไม่พอ ผู้จัดการใส่รหัสอนุมัติแทนได้ */
  function allow(a, perm) {
    var u = staff(a);
    if (u.must_change) no('must_change_pin');
    if (Core.can(u.role, perm)) return { user: u, by: '' };
    if (!a.approver) no('need_approval', { perm: perm });
    var m = checkPin(a.approver.code, a.approver.pin);
    if (!Core.can(m.role, perm)) no('no_permission');
    return { user: u, by: m.id };
  }
  function audit(who, action, entity, id, detail) {
    Db.insert('Audit', { at: now(), actor_id: who.user.id, actor_name: who.user.name, approved_by: who.by, action: action, entity: entity, entity_id: id, detail: detail || {} });
  }
  function session(id) {
    var s = Db.find('Sessions', id);
    if (!s || !isActive(s)) no('session_closed');
    return s;
  }
  function reason(a) { var r = text(a.reason, 200); if (!r) no('need_reason'); return r; }
  function me(u) {
    var perms = ['floor', 'move_table', 'void_item', 'cashier', 'kitchen', 'sold_out', 'void_ready', 'discount', 'reopen_statement',
      'void_session', 'pause_store', 'close_day', 'admin_floor', 'admin_staff', 'admin_menu', 'admin_store'];
    return {
      id: u.id, name: u.name, role: u.role, role_label: Admin.ROLE_LABELS[u.role], station_id: u.station_id, must_change: u.must_change,
      perms: perms.filter(function (p) { return Core.can(u.role, p); })
    };
  }
  function pinOk(role, pin) {
    pin = cleanPin(pin);
    return role === 'owner' || role === 'manager' ? pin.length >= 8 : /^\d{6,}$/.test(pin);
  }
  function setPin(u, pin, mustChange) {
    if (!pinOk(u.role, pin)) no('weak_pin');
    u.pin_salt = Db.id();
    u.pin_hash = Db.pinHash(cleanPin(pin), u.pin_salt);
    u.must_change = mustChange;
  }
  function dropSessions(staffId, keepHash) {
    Db.replaceAll('StaffSessions', Db.all('StaffSessions').filter(function (r) {
      var keep = r.expires_at > now() && (r.staff_id !== staffId || r.token_hash === keepHash);
      if (!keep) Db.cache().remove('ss:' + r.token_hash);
      return keep;
    }));
  }

  function newToken(s, t) {
    var token = Db.secret(), b = Core.branchState(t, Db.config('Hours'), Db.config('Holidays'), {}, true);
    Db.insert('Tokens', {
      id: Db.id(), session_id: s.id, token_hash: Db.hash(token), created_at: t, revoked_at: 0,
      expires_at: b.close_at ? b.close_at + 2 * 3600000 : t + 12 * 3600000
    });
    var url = (Db.settings().public_url || ScriptApp.getService().getUrl()) + '?t=' + token;
    return { url: url, qr: qrSvg(url), table: tableCode(s), store: Db.settings().store_name, logo: Db.settings().store_logo, opened_at: s.opened_at, buffet_ends_at: s.buffet_ends_at };
  }
  function qrSvg(url) {
    var q = qrcode(0, 'M'), d = '';
    q.addData(url);
    q.make();
    var n = q.getModuleCount();
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + (c + 4) + ' ' + (r + 4) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + (n + 8) + ' ' + (n + 8) + '" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h' + (n + 8) + 'v' + (n + 8) + 'H0z"/><path d="' + d + '"/></svg>';
  }

  function detail(s, t) {
    return {
      id: s.id, table: tableCode(s), table_id: s.table_id, status: s.status, adults: s.adults, children: s.children, package_id: s.package_id,
      opened_at: s.opened_at, buffet_ends_at: s.buffet_ends_at, last_order_at: s.last_order_at,
      max_devices: s.max_devices || Db.settings().max_devices_default,
      discount_type: s.discount_type, discount_value: s.discount_value, discount_reason: s.discount_reason,
      leftover_g: s.leftover_g, waive_overtime: s.waive_overtime,
      orders: ordersView(s, ''), bill: billView(s, t),
      devices: Db.where('Devices', 'session_id', s.id).map(function (d) { return { id: d.id, nickname: d.nickname, blocked: d.is_blocked, at: d.first_seen_at }; }),
      payments: Db.where('Payments', 'session_id', s.id).map(function (p) { return { method: p.method, amount: p.amount, received: p.received, change: p.change, ref: p.ref, at: p.paid_at }; })
    };
  }
  function openShift(staffId) {
    return Db.where('Shifts', 'staff_id', staffId).filter(function (x) { return !x.closed_at; })[0] || null;
  }
  function shiftView(sh) {
    if (!sh) return null;
    var pays = Db.where('Payments', 'shift_id', sh.id), cash = 0, transfer = 0;
    pays.forEach(function (p) { if (p.method === 'cash') cash += p.amount; else transfer += p.amount; });
    return { id: sh.id, opened_at: sh.opened_at, opening_cash: sh.opening_cash, cash: cash, transfer: transfer, count: pays.length, expected: sh.opening_cash + cash };
  }

  var Staff = {
    login: function (a) {
      var u = checkPin(a.code, a.pin), token = Db.secret(), t = now();
      Db.locked(function () {
        if (Db.all('StaffSessions').some(function (r) { return r.expires_at <= t; })) dropSessions('', '');
        Db.insert('StaffSessions', { id: Db.id(), staff_id: u.id, token_hash: Db.hash(token), expires_at: t + 14 * 3600000 });
      });
      return { s: token, me: me(u) };
    },
    logout: function (a) {
      var h = Db.hash(a.s);
      staff(a);
      Db.locked(function () {
        Db.replaceAll('StaffSessions', Db.all('StaffSessions').filter(function (r) { return r.token_hash !== h; }));
        Db.cache().remove('ss:' + h);
      });
      return {};
    },
    changePin: function (a) {
      var u = staff(a);
      checkPin(u.code, a.old_pin);
      if (cleanPin(a.old_pin) === cleanPin(a.new_pin)) no('same_pin');
      Db.locked(function () {
        var row = Db.find('Staff', u.id);
        setPin(row, a.new_pin, false);
        Db.update('Staff', row);
        dropSessions(u.id, Db.hash(a.s));
        audit({ user: u, by: '' }, 'change_pin', 'Staff', u.id);
        Db.configChanged();
      });
      return { me: me(staffRow(u.id)) };
    },

    /** ข้อมูลหน้าร้านทั้งหมด อ่านชีตเฉพาะเมื่อรุ่นเปลี่ยน */
    board: function (a) {
      var u = staff(a), t = now(), known = a.rev || {}, rev = { d: Db.rev('staff'), c: Db.rev('cfg') };
      var out = { now: t, rev: rev, branch: branch(t), paused: Db.settings().paused, kitchen_online: kitchenOnline(t), me: me(u) };
      if (known.d === rev.d && known.c === rev.c) return out;
      var items = Db.all('OrderItems'), bySession = {}, tables = byId(Db.config('Tables'));
      items.forEach(function (i) { (bySession[i.session_id] = bySession[i.session_id] || []).push(i); });
      var live = Db.all('Sessions').filter(isActive);
      out.zones = Db.config('Zones').filter(function (z) { return z.is_active; }).sort(function (x, y) { return x.sort - y.sort; });
      out.tables = Db.config('Tables').filter(function (x) { return x.is_active; }).sort(function (x, y) { return x.sort - y.sort; });
      out.packages = Db.config('Packages').filter(function (p) { return p.is_active; }).map(function (p) { return { id: p.id, name: p.name, price: p.price_adult_satang, grace_min: p.overtime_grace_min }; });
      out.stations = Db.config('Stations').filter(function (x) { return x.is_active; });
      out.sessions = live.map(function (s) {
        var mine = bySession[s.id] || [], sending = mine.filter(function (i) { return i.status === 'sending_to_kitchen'; });
        return {
          id: s.id, table_id: s.table_id, status: s.status, guests: s.adults + s.children, opened_at: s.opened_at,
          buffet_ends_at: s.buffet_ends_at, package_id: s.package_id,
          pending: mine.filter(function (i) { return Core.isPending(i.status); }).length,
          approve: mine.filter(function (i) { return i.status === 'got_your_order'; }).length,
          sending_since: sending.reduce(function (m, i) { return m ? Math.min(m, i.sent_at) : i.sent_at; }, 0)
        };
      });
      var liveIds = byId(live);
      out.requests = Db.all('Requests').filter(function (r) { return r.status !== 'done' && liveIds[r.session_id]; }).map(function (r) {
        var tb = tables[liveIds[r.session_id].table_id];
        return { id: r.id, session_id: r.session_id, table: tb ? tb.code : '?', type: r.type, note: r.note, status: r.status, at: r.created_at };
      }).sort(function (x, y) { return ((y.type === 'bill') - (x.type === 'bill')) || (x.at - y.at); });
      return out;
    },

    detail: function (a) { allow(a, 'floor'); return detail(session(a.id), now()); },
    menu: function (a) { allow(a, 'floor'); return menuView(pkgOf(session(a.id))); },

    openTable: function (a) {
      var who = allow(a, 'floor');
      if (!Core.int(a.adults, 0, 99) || !Core.int(a.children, 0, 99) || a.adults + a.children < 1) no('bad_guests');
      return Db.locked(function () {
        var tb = Db.find('Tables', a.table_id), t = now(), pkg = a.package_id ? Db.find('Packages', a.package_id) : null;
        if (!tb || !tb.is_active) no('not_found');
        if (a.package_id && (!pkg || !pkg.is_active)) no('not_found');
        if (Db.where('Sessions', 'table_id', tb.id).some(isActive)) no('table_busy');
        var bt = Core.buffetTimes(t, pkg);
        var s = {
          id: Db.id(), table_id: tb.id, package_id: pkg ? pkg.id : '', adults: a.adults, children: a.children, status: 'open', opened_at: t,
          buffet_ends_at: bt.ends || 0, last_order_at: bt.last || 0, closed_at: 0, opened_by: who.user.id, max_devices: 0, discount_type: '',
          discount_value: 0, discount_reason: '', leftover_g: 0, waive_overtime: false, void_reason: '', merged_into: ''
        };
        Db.insert('Sessions', s);
        audit(who, 'open_table', 'Sessions', s.id, { table: tb.code, adults: a.adults, children: a.children });
        touch(s.id);
        return { id: s.id, slip: newToken(s, t) };
      });
    },
    newQr: function (a) {
      var who = allow(a, 'floor');
      return Db.locked(function () {
        var s = session(a.id), t = now();
        Db.where('Tokens', 'session_id', s.id).forEach(function (k) { if (!k.revoked_at) { k.revoked_at = t; Db.update('Tokens', k); } });
        audit(who, 'new_qr', 'Sessions', s.id);
        touch(s.id);
        return newToken(s, t);
      });
    },
    guests: function (a) {
      var who = allow(a, 'floor');
      if (!Core.int(a.adults, 0, 99) || !Core.int(a.children, 0, 99) || a.adults + a.children < 1) no('bad_guests');
      return Db.locked(function () {
        var s = session(a.id);
        if (!ordering(s)) no('statement_locked');
        audit(who, 'change_guests', 'Sessions', s.id, { from: [s.adults, s.children], to: [a.adults, a.children] });
        s.adults = a.adults; s.children = a.children;
        Db.update('Sessions', s);
        touch(s.id);
        return {};
      });
    },
    device: function (a) {
      var who = allow(a, 'floor');
      return Db.locked(function () {
        var s = session(a.id);
        if (a.add_slot) {
          s.max_devices = (s.max_devices || Db.settings().max_devices_default) + 1;
          Db.update('Sessions', s);
        } else {
          var d = Db.find('Devices', a.device_id);
          if (!d || d.session_id !== s.id) no('not_found');
          d.is_blocked = a.blocked === true;
          Db.update('Devices', d);
        }
        audit(who, a.add_slot ? 'add_device_slot' : 'block_device', 'Sessions', s.id, { device: a.device_id || '', blocked: !!a.blocked });
        touch(s.id);
        return {};
      });
    },

    addOrder: function (a) {
      var who = allow(a, 'floor');
      if (typeof a.key !== 'string' || !/^[\w-]{8,64}$/.test(a.key)) no('bad_request');
      return Db.locked(function () {
        var s = session(a.id), t = now();
        var dup = Db.where('Orders', 'idempotency_key', a.key)[0];
        if (dup) return { order_no: dup.order_no, duplicate: true };
        var r = Core.buildOrder(context(s, t, true), a.cart, true);
        if (r.error) no(r.error, r.params);
        audit(who, 'staff_order', 'Sessions', s.id, { served: a.served === true });
        return saveOrder(s, r.lines, { nickname: who.user.name, key: a.key, staff: who.user.id },
          a.served === true ? 'food_ready' : 'sending_to_kitchen', 'staff', who.user.id, t);
      });
    },
    approve: function (a) {
      var who = allow(a, 'floor');
      return Db.locked(function () {
        var o = Db.find('Orders', a.order_id), t = now();
        if (!o) no('not_found');
        var s = session(o.session_id);
        var items = Db.where('OrderItems', 'order_id', o.id).filter(function (i) { return i.status === 'got_your_order'; });
        if (!items.length) no('already_done');
        items.forEach(function (i) {
          if (a.ok === false) { i.cancel_reason = text(a.reason, 100) || 'ร้านไม่รับออเดอร์'; i.cancelled_by = who.user.id; }
          setItem(i, a.ok === false ? 'cancel_item' : 'sending_to_kitchen', 'staff', who.user.id, t);
        });
        syncOrder(o.id);
        audit(who, a.ok === false ? 'reject_order' : 'approve_order', 'Orders', o.id);
        touch(s.id);
        return {};
      });
    },
    cancelItem: function (a) {
      var peek = Db.find('OrderItems', a.item_id);
      if (!peek) no('not_found');
      // อาหารพร้อมเสิร์ฟแล้ว ต้องเป็นผู้จัดการ
      var ready = peek.status === 'food_ready', who = allow(a, ready ? 'void_ready' : 'void_item'), why = reason(a);
      return Db.locked(function () {
        var i = Db.find('OrderItems', a.item_id), t = now();
        if (!i) no('not_found');
        if (Core.isCancelled(i.status)) no('already_done');
        if (i.status === 'food_ready' && !ready) no('changed_retry');
        var s = session(i.session_id);
        if (!ordering(s)) no('statement_locked');
        i.cancel_reason = why;
        i.cancelled_by = who.by || who.user.id;
        i.counts_quota = a.customer_asked === true && Core.RANK[i.status] >= Core.RANK.preparing;
        setItem(i, 'cancel_item', 'staff', who.user.id, t);
        syncOrder(i.order_id);
        audit(who, 'cancel_item', 'OrderItems', i.id, { name: i.name, qty: i.qty, reason: why });
        touch(s.id);
        return {};
      });
    },
    request: function (a) {
      var who = allow(a, 'floor');
      if (a.status !== 'acknowledged' && a.status !== 'done') no('bad_request');
      return Db.locked(function () {
        var r = Db.find('Requests', a.id);
        if (!r) no('not_found');
        r.status = a.status; r.handled_by = who.user.id; r.handled_at = now();
        Db.update('Requests', r);
        touch(r.session_id);
        return {};
      });
    },

    moveTable: function (a) {
      var who = allow(a, 'move_table');
      return Db.locked(function () {
        var s = session(a.id), to = Db.find('Tables', a.table_id), from = tableCode(s);
        if (!to || !to.is_active) no('not_found');
        if (Db.where('Sessions', 'table_id', to.id).some(isActive)) no('table_busy');
        s.table_id = to.id;
        Db.update('Sessions', s);
        markMoved(s.id, from);
        audit(who, 'move_table', 'Sessions', s.id, { from: from, to: to.code });
        touch(s.id);
        return {};
      });
    },
    /** รวม from เข้า id โทเคนและเครื่องของโต๊ะรองชี้มาที่โต๊ะหลัก */
    mergeTable: function (a) {
      var who = allow(a, 'move_table');
      return Db.locked(function () {
        var m = session(a.id), s = session(a.from_id), code = tableCode(s);
        if (m.id === s.id) no('bad_request');
        if (!ordering(m) || !ordering(s)) no('statement_locked');
        if (m.package_id !== s.package_id) no('package_mismatch');
        if (s.discount_type) no('merge_discount');
        markMoved(s.id, code);
        ['Orders', 'OrderItems', 'Tokens', 'Devices', 'Requests'].forEach(function (tb) {
          Db.where(tb, 'session_id', s.id).forEach(function (r) { r.session_id = m.id; Db.update(tb, r); });
        });
        m.adults += s.adults; m.children += s.children; m.leftover_g += s.leftover_g;
        m.max_devices = (m.max_devices || Db.settings().max_devices_default) + (s.max_devices || Db.settings().max_devices_default);
        if (m.package_id) {
          m.buffet_ends_at = Math.min(m.buffet_ends_at, s.buffet_ends_at);
          m.last_order_at = Math.min(m.last_order_at, s.last_order_at);
        }
        Db.update('Sessions', m);
        s.status = 'void'; s.closed_at = now(); s.void_reason = 'รวมกับโต๊ะ ' + tableCode(m); s.merged_into = m.id;
        Db.update('Sessions', s);
        audit(who, 'merge_table', 'Sessions', m.id, { from: code, to: tableCode(m) });
        touch(s.id); touch(m.id);
        return {};
      });
    },

    adjust: function (a) {
      var peek = session(a.id), type = a.discount_type || '';
      if (['', 'percent', 'amount'].indexOf(type) < 0 || !Core.int(a.discount_value, 0, type === 'percent' ? 10000 : 1e9) || !Core.int(a.leftover_g, 0, 100000)) no('bad_request');
      var money = type !== peek.discount_type || a.discount_value !== peek.discount_value || (a.waive_overtime === true) !== peek.waive_overtime;
      if (!money) allow(a, 'cashier');
      var who = allow(a, money ? 'discount' : 'cashier'), why = text(a.reason, 200);
      if (type && !why) no('need_reason');
      return Db.locked(function () {
        var s = session(a.id);
        if (!ordering(s)) no('statement_locked');
        s.discount_type = type; s.discount_value = type ? a.discount_value : 0; s.discount_reason = why;
        s.leftover_g = a.leftover_g; s.waive_overtime = a.waive_overtime === true;
        Db.update('Sessions', s);
        audit(who, 'adjust_bill', 'Sessions', s.id, { type: type, value: s.discount_value, reason: why, leftover_g: a.leftover_g, waive: s.waive_overtime });
        touch(s.id);
        return {};
      });
    },
    statement: function (a) {
      var who = allow(a, 'cashier');
      return Db.locked(function () {
        var s = session(a.id), t = now(), row = Db.where('Bills', 'session_id', s.id)[0];
        if (ordering(s)) {
          var items = sessionItems(s.id);
          if (items.some(function (i) { return i.status === 'got_your_order'; })) no('pending_approval');
          var b = Core.calcBill(s, items, pkgOf(s), Db.settings(), t), fresh = !row;
          row = row || { id: Db.id(), session_id: s.id, receipt_no: '', paid_at: 0 };
          ['subtotal', 'discount', 'service_charge', 'vat', 'rounding', 'grand_total', 'lines', 'vat_mode'].forEach(function (k) { row[k] = b[k]; });
          row.printed_at = t; row.printed_count = 1;
          if (fresh) Db.insert('Bills', row); else Db.update('Bills', row);
          s.status = 'statement_printed';
          Db.update('Sessions', s);
        } else {
          row.printed_count++;
          Db.update('Bills', row);
        }
        audit(who, 'print_statement', 'Bills', row.id, { count: row.printed_count, total: row.grand_total });
        touch(s.id);
        return detail(s, t);
      });
    },
    reopen: function (a) {
      var who = allow(a, 'reopen_statement'), why = reason(a);
      return Db.locked(function () {
        var s = session(a.id);
        if (s.status !== 'statement_printed') no('changed_retry');
        if (paidTotal(s.id)) no('has_payment');
        s.status = 'open';
        Db.update('Sessions', s);
        audit(who, 'reopen_statement', 'Sessions', s.id, { reason: why });
        touch(s.id);
        return {};
      });
    },
    pay: function (a) {
      var who = allow(a, 'cashier');
      if (a.method !== 'cash' && a.method !== 'transfer') no('bad_request');
      if (!Core.int(a.amount, 1, 1e9)) no('bad_amount');
      return Db.locked(function () {
        var s = session(a.id), t = now(), b = Db.where('Bills', 'session_id', s.id)[0];
        if (s.status !== 'statement_printed' || !b) no('need_statement');
        var left = b.grand_total - paidTotal(s.id), sh = openShift(who.user.id);
        if (a.expect_remaining !== left) no('changed_retry'); // กันกดซ้ำและสองเครื่องรับเงินพร้อมกัน
        if (a.amount > left) no('bad_amount');
        if (!sh) no('need_shift');
        var got = a.method === 'cash' ? a.received : a.amount;
        if (!Core.int(got, a.amount, 1e9)) no('cash_short');
        var ref = text(a.ref, 60);
        if (a.method === 'transfer' && !ref) no('need_ref');
        Db.insert('Payments', {
          id: Db.id(), bill_id: b.id, session_id: s.id, method: a.method, amount: a.amount, received: got, change: got - a.amount,
          ref: ref, shift_id: sh.id, staff_id: who.user.id, paid_at: t
        });
        if (a.amount === left) {
          var seq = Number((Db.where('Settings', 'key', 'receipt_seq')[0] || {}).value || 0) + 1;
          Db.setSetting('receipt_seq', seq);
          b.receipt_no = 'R' + ('000000' + seq).slice(-6);
          b.paid_at = t;
          Db.update('Bills', b);
          s.status = 'paid';
          Db.update('Sessions', s);
        }
        audit(who, 'pay', 'Bills', b.id, { method: a.method, amount: a.amount });
        touch(s.id);
        return detail(s, t);
      });
    },
    closeTable: function (a) {
      var who = allow(a, 'floor');
      return Db.locked(function () {
        var s = session(a.id), t = now();
        if (s.status !== 'paid') {
          if (billFor(s, t).grand_total !== 0) no('not_paid');
          if (sessionItems(s.id).some(function (i) { return Core.isPending(i.status); })) no('kitchen_pending');
        }
        endSession(s, 'closed', t);
        audit(who, 'close_table', 'Sessions', s.id);
        return {};
      });
    },
    voidSession: function (a) {
      var who = allow(a, 'void_session'), why = reason(a);
      return Db.locked(function () {
        var s = session(a.id), t = now();
        if (paidTotal(s.id)) no('has_payment');
        sessionItems(s.id).forEach(function (i) {
          if (!Core.isPending(i.status)) return;
          i.cancel_reason = why; i.cancelled_by = who.by || who.user.id;
          setItem(i, 'cancel_item', 'staff', who.user.id, t);
          syncOrder(i.order_id);
        });
        s.void_reason = why;
        endSession(s, 'void', t);
        audit(who, 'void_session', 'Sessions', s.id, { reason: why, table: tableCode(s) });
        return {};
      });
    },

    shift: function (a) { var who = allow(a, 'cashier'); return { shift: shiftView(openShift(who.user.id)), limit: Db.settings().shift_diff_limit }; },
    shiftOpen: function (a) {
      var who = allow(a, 'cashier');
      if (!Core.int(a.cash, 0, 1e9)) no('bad_amount');
      return Db.locked(function () {
        if (openShift(who.user.id)) no('already_done');
        var sh = { id: Db.id(), staff_id: who.user.id, opened_at: now(), opening_cash: a.cash, closed_at: 0, counted_cash: 0, expected_cash: 0, diff: 0, note: '' };
        Db.insert('Shifts', sh);
        audit(who, 'shift_open', 'Shifts', sh.id, { cash: a.cash });
        return { shift: shiftView(sh) };
      });
    },
    shiftClose: function (a) {
      var who = allow(a, 'cashier');
      if (!Core.int(a.counted, 0, 1e9)) no('bad_amount');
      return Db.locked(function () {
        var sh = openShift(who.user.id);
        if (!sh) no('need_shift');
        var v = shiftView(sh), diff = a.counted - v.expected, note = text(a.note, 200);
        if (Math.abs(diff) > Db.settings().shift_diff_limit && !note) no('need_reason');
        sh.closed_at = now(); sh.counted_cash = a.counted; sh.expected_cash = v.expected; sh.diff = diff; sh.note = note;
        Db.update('Shifts', sh);
        audit(who, 'shift_close', 'Shifts', sh.id, { expected: v.expected, counted: a.counted, diff: diff });
        return { expected: v.expected, counted: a.counted, diff: diff };
      });
    },

    summary: function (a) { allow(a, 'close_day'); return daySummary(); },
    closeDay: function (a) {
      var who = allow(a, 'close_day');
      return Db.locked(function () {
        var sum = daySummary(), t = now();
        if (sum.open_tables.length) no('tables_open', { tables: sum.open_tables.join(', ') });
        if (sum.open_shifts.length) no('shifts_open', { names: sum.open_shifts.join(', ') });
        // คัดลอกเข้า _archive ให้เสร็จก่อนลบ ถ้าล้มกลางทางแล้วกดใหม่ แถวที่คัดลอกไปแล้วจะไม่ซ้ำ
        Db.LIVE.forEach(function (tb) {
          var have = byId(Db.all(tb + '_archive'));
          Db.insert(tb + '_archive', Db.all(tb).filter(function (r) { return !have[r.id]; }));
        });
        Db.insert('DailySummary', {
          id: Db.id(), date: Core.local(sum.first_at || t).date, closed_at: t, closed_by: who.user.name, bills: sum.bills, guests: sum.guests, sales: sum.sales,
          discount: sum.discount, cash: sum.cash, transfer: sum.transfer, voids: sum.voids, cancelled_items: sum.cancelled_items
        });
        SpreadsheetApp.flush();
        Db.LIVE.forEach(function (tb) { Db.replaceAll(tb, []); });
        audit(who, 'close_day', 'DailySummary', '', { sales: sum.sales, bills: sum.bills });
        Db.touch('staff');
        return sum;
      });
    },
    pause: function (a) {
      var who = allow(a, 'pause_store');
      return Db.locked(function () {
        Db.setSetting('paused', a.paused === true);
        audit(who, a.paused === true ? 'pause_store' : 'resume_store', 'Settings', 'paused');
        Db.configChanged();
        return {};
      });
    },

    // ───────── จอครัว ─────────

    /** การเรียกนี้คือสัญญาณว่าจอครัวยังอยู่ และเป็นการตอบรับออเดอร์ที่เพิ่งเข้า */
    kitchen: function (a) {
      allow(a, 'kitchen');
      var t = now();
      Db.cache().put('kds:last', String(t), 21600);
      var known = a.rev || {}, rev = { d: Db.rev('staff'), c: Db.rev('cfg') }, st = Db.settings();
      var out = { now: t, rev: rev, warn_min: st.kds_warn_min, late_min: st.kds_late_min, paused: st.paused };
      if (known.d === rev.d && known.c === rev.c && known.station === (a.station || '')) return out;
      var stations = byId(Db.config('Stations').filter(function (x) { return x.is_active; }));
      function mine(i) {
        // รายการที่ไม่มีสถานีหรือสถานีถูกปิด แสดงทุกจอ เพื่อไม่ให้ออเดอร์หาย
        return !a.station || i.station_id === a.station || !stations[i.station_id];
      }
      var waiting = function (i) { return i.status === 'sending_to_kitchen' && mine(i); };
      if (Db.all('OrderItems').some(waiting)) {
        Db.locked(function () {
          var touched = {}, orders = {};
          Db.all('OrderItems').filter(waiting).forEach(function (i) {
            setItem(i, 'order_placed', 'kds', a.station || 'all', t);
            touched[i.session_id] = orders[i.order_id] = 1;
          });
          Object.keys(orders).forEach(syncOrder);
          Object.keys(touched).forEach(touch);
        });
        rev.d = Db.rev('staff');
        Db.reset();
      }
      var orders = byId(Db.all('Orders')), sessions = byId(Db.all('Sessions')), cards = {};
      Db.all('OrderItems').forEach(function (i) {
        if ((i.status !== 'order_placed' && i.status !== 'preparing') || !mine(i)) return;
        var o = orders[i.order_id], s = sessions[i.session_id];
        if (!o || !s) return;
        var c = cards[o.id] = cards[o.id] || {
          order_id: o.id, no: o.order_no, table: tableCode(s), moved_from: o.moved_from, nickname: o.nickname, at: o.submitted_at, items: []
        };
        c.items.push({ id: i.id, name: i.name, qty: i.qty, options: i.options, note: i.note, status: i.status });
      });
      out.cards = Object.keys(cards).map(function (k) { return cards[k]; }).sort(function (x, y) { return x.at - y.at; });
      out.stations = Object.keys(stations).map(function (k) { return stations[k]; });
      out.menu = Db.config('MenuItems').filter(function (i) { return i.is_active && mine(i); })
        .map(function (i) { return { id: i.id, name: i.name_th, out: i.is_sold_out }; });
      out.options = Db.config('Options').filter(function (o) { return o.is_active; })
        .map(function (o) { return { id: o.id, name: o.name_th, out: o.is_sold_out }; });
      return out;
    },
    advance: function (a) {
      var u = staff(a), ids = Array.isArray(a.items) ? a.items : [];
      if (a.to !== 'preparing' && a.to !== 'food_ready') no('bad_request');
      if (!Core.can(u.role, 'kitchen')) allow(a, 'floor');
      return Db.locked(function () {
        var t = now(), orders = {}, sids = {};
        ids.forEach(function (id) {
          var i = Db.find('OrderItems', id);
          if (!i || i.status === 'got_your_order' || !Core.canAdvance(i.status, a.to)) return;
          setItem(i, a.to, 'staff', u.id, t);
          orders[i.order_id] = sids[i.session_id] = 1;
        });
        Object.keys(orders).forEach(syncOrder);
        Object.keys(sids).forEach(touch);
        return {};
      });
    },
    soldOut: function (a) {
      var who = allow(a, 'sold_out'), table = a.kind === 'option' ? 'Options' : 'MenuItems';
      return Db.locked(function () {
        var i = Db.find(table, a.id);
        if (!i) no('not_found');
        i.is_sold_out = a.out === true;
        Db.update(table, i);
        audit(who, a.out === true ? 'sold_out' : 'back_in_stock', table, i.id, { name: i.name_th });
        Db.configChanged();
        return {};
      });
    },

    // ───────── หลังบ้าน ─────────

    adminForms: function (a) {
      var u = allow(a, 'admin_floor').user, out = {};
      Object.keys(Admin.FORMS).forEach(function (k) { if (Core.can(u.role, Admin.FORMS[k].perm)) out[k] = Admin.FORMS[k]; });
      return { forms: out, settings: Core.can(u.role, 'admin_store') ? Admin.SETTINGS_FORM : null };
    },
    adminList: function (a) {
      if (a.table === 'Settings') { allow(a, 'admin_store'); return { row: Db.settings() }; }
      var form = Core.own(Admin.FORMS, a.table);
      if (!form) no('bad_request');
      allow(a, form.perm);
      var refs = {};
      form.fields.forEach(function (x) {
        if (x.table) refs[x.table] = Db.config(x.table).map(function (r) {
          return { id: r.id, label: r[Admin.FORMS[x.table].title], item_type: r.item_type, active: r.is_active };
        });
      });
      return { rows: Db.config(a.table).map(publicRow), refs: refs };
    },
    adminSave: function (a) {
      var input = a.row || {};
      if (a.table === 'Settings') {
        var w = allow(a, 'admin_store'), v = Admin.clean(Admin.SETTINGS_FORM, input, Db.config);
        return Db.locked(function () {
          Object.keys(v).forEach(function (k) { Db.setSetting(k, v[k]); });
          audit(w, 'save_settings', 'Settings', '', v);
          Db.configChanged();
          return {};
        });
      }
      var form = Core.own(Admin.FORMS, a.table);
      if (!form) no('bad_request');
      var who = allow(a, form.perm), row = Admin.clean(form.fields, input, Db.config);
      return Db.locked(function () {
        var old = input.id ? Db.find(a.table, String(input.id)) : null, t = a.table;
        if (input.id && !old) no('not_found');
        form.fields.forEach(function (x) {
          if (x.unique && Db.all(t).some(function (r) { return (!old || r.id !== old.id) && r[x.name].toUpperCase() === row[x.name].toUpperCase(); })) {
            no('duplicate', { value: row[x.name] });
          }
        });
        if (t === 'Tables' && old && old.is_active && !row.is_active && Db.where('Sessions', 'table_id', old.id).some(isActive)) no('table_busy');
        if (t === 'OptionGroups' && row.max_select && row.min_select > row.max_select) no('invalid', { field: 'เลือกอย่างน้อย', why: 'ต้องไม่มากกว่าเลือกได้ไม่เกิน' });
        if (t === 'Packages' && row.last_order_before_end_min >= row.duration_min) no('invalid', { field: 'หยุดรับออเดอร์ก่อนหมดเวลา', why: 'ต้องน้อยกว่าเวลานั่ง' });
        if (t === 'Holidays' && !row.is_closed && (!row.special_open || !row.special_close)) no('invalid', { field: 'เปิดพิเศษ', why: 'ใส่เวลาเปิดและปิด หรือเลือกหยุดทั้งวัน' });
        var target = old || { id: Db.id() };
        if (t === 'Staff') guardStaff(who.user, old, row);
        Object.keys(row).forEach(function (k) { target[k] = row[k]; });
        if (t === 'Staff') {
          if (input.new_pin) { setPin(target, input.new_pin, target.id !== who.user.id); if (old && old.id !== who.user.id) dropSessions(old.id, ''); }
          else if (!old) no('weak_pin');
        }
        if (old) Db.update(t, target); else Db.insert(t, target);
        audit(who, old ? 'edit' : 'create', t, target.id, row);
        Db.configChanged();
        return { id: target.id };
      });
    },
    /** ไม่ใช้ล็อกกลาง เพราะการส่งไฟล์ขึ้น Drive ช้าและไม่แตะชีต */
    uploadImage: function (a) {
      var who = allow(a, 'admin_menu');
      limit('img:' + who.user.id, 60, 600);
      var bytes = Images.decode(a.data);
      if (!bytes) no('bad_image');
      return { url: Images.save(bytes, text(a.name, 60) || 'menu') };
    },
    adminDelete: function (a) {
      var form = Core.own(Admin.FORMS, a.table);
      if (!form || !form.remove) no('bad_request');
      var who = allow(a, form.perm);
      return Db.locked(function () {
        Db.replaceAll(a.table, Db.all(a.table).filter(function (r) { return r.id !== a.id; }));
        audit(who, 'delete', a.table, String(a.id));
        Db.configChanged();
        return {};
      });
    },
    reloadConfig: function (a) {
      allow(a, 'admin_floor');
      return Db.locked(function () { Db.configChanged(); return {}; });
    }
  };

  /** ผู้จัดการจัดการได้เฉพาะตำแหน่งที่ต่ำกว่า และไม่มีใครปิดหรือลดสิทธิ์บัญชีตัวเองได้ */
  function guardStaff(u, old, row) {
    var high = ['manager', 'owner'];
    if (u.role !== 'owner' && (high.indexOf(row.role) >= 0 || (old && high.indexOf(old.role) >= 0))) no('no_permission');
    if (old && old.id === u.id && (row.role !== old.role || !row.is_active)) no('self_lockout');
    // เลื่อนเป็นผู้จัดการโดยใช้ PIN 6 หลักเดิมไม่ได้
    if (old && row.role !== old.role && high.indexOf(row.role) >= 0) old.must_change = true;
  }
  function publicRow(r) {
    var o = {};
    Object.keys(r).forEach(function (k) { if (k !== 'pin_hash' && k !== 'pin_salt') o[k] = r[k]; });
    return o;
  }
  function markMoved(sid, from) {
    var pending = {};
    sessionItems(sid).forEach(function (i) { if (Core.isPending(i.status)) pending[i.order_id] = 1; });
    Object.keys(pending).forEach(function (id) { var o = Db.find('Orders', id); o.moved_from = from; Db.update('Orders', o); });
  }
  function endSession(s, status, t) {
    s.status = status; s.closed_at = t;
    Db.update('Sessions', s);
    Db.where('Tokens', 'session_id', s.id).forEach(function (k) { if (!k.revoked_at) { k.revoked_at = t; Db.update('Tokens', k); } });
    Db.where('Requests', 'session_id', s.id).forEach(function (r) { if (r.status !== 'done') { r.status = 'done'; r.handled_at = t; Db.update('Requests', r); } });
    touch(s.id);
  }
  function daySummary() {
    var out = { bills: 0, guests: 0, sales: 0, discount: 0, cash: 0, transfer: 0, voids: 0, cancelled_items: 0, first_at: 0 };
    var names = byId(Db.config('Staff')), top = {};
    Db.all('Sessions').forEach(function (s) {
      out.first_at = out.first_at ? Math.min(out.first_at, s.opened_at) : s.opened_at;
      if (s.status === 'void' && !s.merged_into) out.voids++;
      if (s.status === 'paid' || s.status === 'closed') out.guests += s.adults + s.children;
    });
    Db.all('Bills').forEach(function (b) { if (b.paid_at) { out.bills++; out.sales += b.grand_total; out.discount += b.discount; } });
    Db.all('Payments').forEach(function (p) { out[p.method] += p.amount; });
    Db.all('OrderItems').forEach(function (i) {
      if (Core.isCancelled(i.status)) out.cancelled_items++;
      else top[i.name] = (top[i.name] || 0) + i.qty;
    });
    out.top = Object.keys(top).map(function (k) { return { name: k, qty: top[k] }; }).sort(function (x, y) { return y.qty - x.qty; }).slice(0, 10);
    out.open_tables = Db.all('Sessions').filter(isActive).map(tableCode);
    out.open_shifts = Db.all('Shifts').filter(function (x) { return !x.closed_at; }).map(function (x) { return names[x.staff_id] ? names[x.staff_id].name : '?'; });
    return out;
  }

  function call(req) {
    var parts = String(req.fn || '').split('.');
    var group = parts[0] === 'customer' ? Customer : parts[0] === 'staff' ? Staff : null;
    var fn = group && Core.own(group, parts[1]);
    if (!fn) no('bad_request');
    return fn(req.args && typeof req.args === 'object' ? req.args : {});
  }

  return { call: call };
})();
