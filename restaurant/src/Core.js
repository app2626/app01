/**
 * กฎธุรกิจทั้งหมดของระบบ เป็นฟังก์ชันล้วน ไม่แตะ Sheets หรือบริการของ Google
 * เงินทุกค่าเป็นจำนวนเต็มหน่วยสตางค์ อัตราเป็น basis point (700 = 7%) เวลาเป็น epoch ms
 *
 * ทุกอย่างอยู่ใน object เพราะฟังก์ชันระดับบนสุดของ Apps Script
 * ถูกเรียกจากเบราว์เซอร์ได้ผ่าน google.script.run
 */
var Core = (function () {
  var MIN = 60000;
  var DAY = 86400000;
  var TZ_OFFSET = 7 * 3600000; // Asia/Bangkok ไม่มี daylight saving

  var SETTINGS = {
    store_name: { t: 's', d: 'ร้านตัวอย่าง' },
    store_logo: { t: 's', d: '' },
    store_address: { t: 's', d: '' },
    store_phone: { t: 's', d: '' },
    tax_id: { t: 's', d: '' },
    receipt_footer: { t: 's', d: 'ขอบคุณที่ใช้บริการ' },
    public_url: { t: 's', d: '' },
    paused: { t: 'b', d: false },
    order_approval_mode: { t: 'e', d: 'auto', v: ['auto', 'staff_approve'] },
    vat_mode: { t: 'e', d: 'include', v: ['include', 'exclude', 'none'] },
    vat_rate_bp: { t: 'n', d: 700 },
    service_charge_bp: { t: 'n', d: 0 },
    round_mode: { t: 'e', d: 'nearest_baht', v: ['none', 'down_baht', 'nearest_baht', 'nearest_25'] },
    order_cooldown_sec: { t: 'n', d: 60 },
    max_devices_default: { t: 'n', d: 6 },
    kds_required: { t: 'b', d: true },
    kds_warn_min: { t: 'n', d: 10 },
    kds_late_min: { t: 'n', d: 20 },
    shift_diff_limit: { t: 'n', d: 10000 }
  };

  var PERMS = {
    waiter: ['floor', 'move_table', 'void_item'],
    kitchen: ['kitchen', 'void_item', 'sold_out'],
    cashier: ['floor', 'move_table', 'void_item', 'cashier'],
    manager: ['floor', 'move_table', 'void_item', 'cashier', 'kitchen', 'sold_out', 'void_ready', 'discount',
      'reopen_statement', 'void_session', 'pause_store', 'close_day', 'admin_floor', 'admin_staff'],
    owner: ['*']
  };

  // ลำดับการเดินหน้าของรายการ สถานะยกเลิกไม่อยู่ในลำดับ
  var RANK = { got_your_order: 0, sending_to_kitchen: 1, order_placed: 2, preparing: 3, food_ready: 4 };

  function can(role, perm) {
    var p = Object.prototype.hasOwnProperty.call(PERMS, role) ? PERMS[role] : [];
    return p.indexOf('*') >= 0 || p.indexOf(perm) >= 0;
  }

  function isCancelled(status) { return !(status in RANK); }
  function isPending(status) { return status in RANK && RANK[status] < RANK.food_ready; }

  /** เดินหน้าได้ทางเดียว */
  function canAdvance(from, to) {
    return from in RANK && to in RANK && RANK[to] > RANK[from];
  }

  /** สถานะของออเดอร์ = รายการที่ช้าที่สุดที่ยังไม่ถูกยกเลิก */
  function orderStatus(items) {
    var low = null;
    items.forEach(function (i) {
      if (isCancelled(i.status)) return;
      if (low === null || RANK[i.status] < RANK[low]) low = i.status;
    });
    if (low !== null) return low;
    return items.length ? items[0].status : 'cancel_item';
  }

  function local(ms) {
    var d = new Date(ms + TZ_OFFSET);
    return {
      date: d.toISOString().slice(0, 10),
      dow: d.getUTCDay(),
      min: d.getUTCHours() * 60 + d.getUTCMinutes(),
      midnight: Math.floor((ms + TZ_OFFSET) / DAY) * DAY - TZ_OFFSET
    };
  }

  function hm(s) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
    if (!m || +m[1] > 24 || +m[2] > 59) return null;
    return +m[1] * 60 + +m[2];
  }

  function rangesOn(midnight, hours, holidays) {
    var day = local(midnight);
    var hol = holidays.filter(function (h) { return h.date === day.date; })[0];
    var rows;
    if (hol) {
      rows = hol.is_closed ? [] : [{ open_time: hol.special_open, close_time: hol.special_close, last_order_time: '' }];
    } else {
      rows = hours.filter(function (h) { return h.day_of_week === day.dow; });
    }
    return rows.map(function (r) {
      var o = hm(r.open_time), c = hm(r.close_time), l = hm(r.last_order_time);
      if (o === null || c === null) return null;
      if (c <= o) c += 1440; // ปิดหลังเที่ยงคืน
      if (l === null) l = c;
      else if (l < o) l += 1440;
      return { from: midnight + o * MIN, to: midnight + c * MIN, last: midnight + Math.min(l, c) * MIN };
    }).filter(Boolean);
  }

  /** ร้านรับออเดอร์อยู่หรือไม่ reason เป็น key ข้อความ */
  function branchState(now, hours, holidays, settings, kitchenOnline) {
    var mid = local(now).midnight;
    var today = rangesOn(mid, hours, holidays);
    var all = rangesOn(mid - DAY, hours, holidays).concat(today);
    var cur = all.filter(function (r) { return now >= r.from && now < r.to; })[0];
    if (!cur) {
      var later = today.some(function (r) { return r.from > now; });
      return { ok: false, reason: later ? 'merchant_not_open' : 'merchant_closed', close_at: null };
    }
    var out = { ok: true, reason: '', close_at: cur.to, last_order_at: cur.last };
    if (settings.paused) { out.ok = false; out.reason = 'merchant_paused'; }
    else if (now >= cur.last) { out.ok = false; out.reason = 'last_order_passed'; }
    else if (settings.kds_required && !kitchenOnline) { out.ok = false; out.reason = 'kitchen_offline'; }
    return out;
  }

  function inWindow(now, from, to) {
    var f = hm(from), t = hm(to);
    if (f === null || t === null) return true;
    var m = local(now).min;
    return f <= t ? (m >= f && m < t) : (m >= f || m < t);
  }

  /** เงื่อนไขการแสดงเมนู ตามสเปกข้อ 5.2 */
  function itemVisible(item, category, pkg, now) {
    if (!item || !item.is_active || !category || !category.is_active) return false;
    if (now !== null && !inWindow(now, category.available_from, category.available_to)) return false;
    if (item.item_type === 'buffet_included') return !!pkg && pkg.item_ids.indexOf(item.id) >= 0;
    return true;
  }

  function buffetTimes(openedAt, pkg) {
    if (!pkg) return { ends: null, last: null };
    var ends = openedAt + pkg.duration_min * MIN;
    return { ends: ends, last: ends - pkg.last_order_before_end_min * MIN };
  }

  function fail(code, params) { return { error: code, params: params || {} }; }

  function int(v, lo, hi) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= lo && v <= hi; }

  /**
   * ตรวจและคิดราคาออเดอร์จากข้อมูลฝั่งเซิร์ฟเวอร์เท่านั้น ราคาที่มือถือส่งมาไม่ถูกอ่าน
   * ctx: now, session, pkg, settings, branch, items{}, categories{}, groups{}, options{}, sessionItems[], orders[], staff
   * พนักงานคีย์แทนลูกค้าได้โดยข้ามเวลา cooldown และโควตา แต่ยังตรวจของหมดและตัวเลือก
   */
  function buildOrder(ctx, cart, confirmedExtra) {
    var s = ctx.session, pkg = ctx.pkg, staff = !!ctx.staff;
    if (s.status !== 'open' && s.status !== 'bill_requested') return fail('session_not_open');
    if (!staff && !ctx.branch.ok) return fail(ctx.branch.reason);
    if (!Array.isArray(cart) || !cart.length || cart.length > 60) return fail('cart_empty');

    var lines = [], gone = [], perItem = {}, buffetQty = 0, hasExtra = false;
    for (var i = 0; i < cart.length; i++) {
      var c = cart[i] || {};
      if (!int(c.qty, 1, 99)) return fail('bad_qty');
      var item = own(ctx.items, c.item_id);
      var cat = item && own(ctx.categories, item.category_id);
      if (!itemVisible(item, cat, pkg, staff ? null : ctx.now) || item.is_sold_out) {
        gone.push(String(c.item_id));
        continue;
      }
      var opt = priceOptions(ctx, item, Array.isArray(c.options) ? c.options : []);
      if (opt.error) return opt;
      if (item.item_type === 'buffet_included') buffetQty += c.qty;
      else hasExtra = true;
      perItem[item.id] = (perItem[item.id] || 0) + c.qty;
      var base = item.item_type === 'buffet_included' ? 0 : item.price_satang;
      var unit = base + opt.extra;
      lines.push({
        menu_item_id: item.id, name: item.name_th, name_en: item.name_en, unit_price: unit, qty: c.qty,
        options: opt.list, line_total: unit * c.qty, station_id: item.station_id,
        note: String(c.note || '').trim().slice(0, 100)
      });
    }
    if (gone.length) return fail('items_unavailable', { items: gone });

    if (!staff) {
      if (buffetQty && s.last_order_at && ctx.now >= s.last_order_at) return fail('buffet_last_order');
      if (!buffetQty && s.last_order_at && ctx.now >= s.last_order_at && pkg && !pkg.addon_after_last_order) {
        return fail('buffet_last_order');
      }
      var used = usedQty(ctx.sessionItems);
      for (var id in perItem) {
        var it = ctx.items[id], name = { name: it.name_th, name_en: it.name_en || it.name_th };
        if (it.max_qty_per_order && perItem[id] > it.max_qty_per_order) {
          return fail('limit_per_order', { name: name.name, name_en: name.name_en, max: it.max_qty_per_order });
        }
        if (it.max_qty_per_session && (used[id] || 0) + perItem[id] > it.max_qty_per_session) {
          return fail('limit_per_session', {
            name: name.name, name_en: name.name_en, max: it.max_qty_per_session,
            left: Math.max(0, it.max_qty_per_session - (used[id] || 0))
          });
        }
      }
      if (pkg) {
        var cap = (s.adults + s.children) * pkg.qty_per_person_per_order;
        if (cap && buffetQty > cap) return fail('limit_buffet_round', { max: cap });
        if (pkg.max_pending_orders && pendingOrders(ctx.sessionItems) >= pkg.max_pending_orders) {
          return fail('too_many_pending', { max: pkg.max_pending_orders });
        }
      }
      var last = ctx.orders.reduce(function (m, o) {
        return o.status === 'customer_cancel' || o.by_staff ? m : Math.max(m, o.submitted_at);
      }, 0);
      var wait = last + ctx.settings.order_cooldown_sec * 1000 - ctx.now;
      if (last && wait > 0) return fail('cooldown', { sec: Math.ceil(wait / 1000) });
      if (pkg && hasExtra && !confirmedExtra) return fail('confirm_extra');
    }
    return { lines: lines };
  }

  function own(map, key) {
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
  }

  function priceOptions(ctx, item, chosen) {
    var names = { name: item.name_th, name_en: item.name_en || item.name_th };
    var seen = {}, extra = 0, list = [], matched = 0;
    for (var i = 0; i < chosen.length; i++) {
      if (seen['_' + chosen[i]]) return fail('option_invalid', names);
      seen['_' + chosen[i]] = true;
    }
    for (var g = 0; g < item.option_group_ids.length; g++) {
      var group = own(ctx.groups, item.option_group_ids[g]);
      if (!group) continue;
      var n = 0;
      for (var k = 0; k < chosen.length; k++) {
        var o = own(ctx.options, chosen[k]);
        if (!o || o.group_id !== group.id) continue;
        if (!o.is_active || o.is_sold_out) return fail('option_sold_out', { name: names.name, name_en: names.name_en, option: o.name_th });
        n++; matched++;
        extra += o.extra_satang;
        list.push({ id: o.id, name: o.name_th, name_en: o.name_en, extra: o.extra_satang });
      }
      if (n < group.min_select || (group.max_select && n > group.max_select)) return fail('option_invalid', names);
    }
    if (matched !== chosen.length) return fail('option_invalid', names);
    return { extra: extra, list: list };
  }

  /** จำนวนที่นับโควตา รายการที่ครัวยกเลิกไม่นับ เว้นแต่ลูกค้าขอยกเลิกหลังเริ่มทำ */
  function usedQty(sessionItems) {
    var used = {};
    sessionItems.forEach(function (i) {
      if (isCancelled(i.status) && !i.counts_quota) return;
      used[i.menu_item_id] = (used[i.menu_item_id] || 0) + i.qty;
    });
    return used;
  }

  function pendingOrders(sessionItems) {
    var ids = {};
    sessionItems.forEach(function (i) { if (isPending(i.status)) ids[i.order_id] = 1; });
    return Object.keys(ids).length;
  }

  function overtimeMinutes(session, pkg, now) {
    if (!pkg || !session.buffet_ends_at) return 0;
    var over = now - session.buffet_ends_at - pkg.overtime_grace_min * MIN;
    return over > 0 ? Math.ceil(over / MIN) : 0;
  }

  /** ลำดับการคิดบิลตามสเปกข้อ 10.1 */
  function calcBill(session, sessionItems, pkg, st, now) {
    var people = session.adults + session.children, lines = [], sub = 0;
    function add(name, name_en, qty, unit, total) {
      sub += total;
      lines.push({ name: name, name_en: name_en || name, qty: qty, unit: unit, total: total });
    }
    if (pkg) {
      if (session.adults) add(pkg.name + ' (ผู้ใหญ่)', pkg.name + ' (adult)', session.adults, pkg.price_adult_satang, session.adults * pkg.price_adult_satang);
      if (session.children) add(pkg.name + ' (เด็ก)', pkg.name + ' (child)', session.children, pkg.price_child_satang, session.children * pkg.price_child_satang);
    }
    var groups = {}, order = [];
    sessionItems.forEach(function (i) {
      if (isCancelled(i.status) || !i.line_total) return;
      var label = i.name + (i.options.length ? ' (' + i.options.map(function (o) { return o.name; }).join(', ') + ')' : '');
      var key = label + '|' + i.unit_price;
      if (!groups[key]) { groups[key] = { label: label, en: i.name_en || label, qty: 0, unit: i.unit_price }; order.push(key); }
      groups[key].qty += i.qty;
    });
    order.forEach(function (k) { var g = groups[k]; add(g.label, g.en, g.qty, g.unit, g.qty * g.unit); });

    var over = session.waive_overtime ? 0 : overtimeMinutes(session, pkg, now);
    if (over && pkg.overtime_fee_satang) {
      add('เกินเวลา ' + over + ' นาที', 'Overtime ' + over + ' min', people, over * pkg.overtime_fee_satang, people * over * pkg.overtime_fee_satang);
    }
    if (pkg && session.leftover_g && pkg.leftover_fee_satang) {
      var left = Math.round(session.leftover_g * pkg.leftover_fee_satang / 100);
      add('อาหารเหลือ ' + session.leftover_g + ' กรัม', 'Leftover ' + session.leftover_g + ' g', 1, left, left);
    }

    var disc = 0;
    if (session.discount_type === 'percent') disc = Math.round(sub * session.discount_value / 10000);
    else if (session.discount_type === 'amount') disc = session.discount_value;
    disc = Math.max(0, Math.min(disc, sub));

    var sc = Math.round((sub - disc) * st.service_charge_bp / 10000);
    var base = sub - disc + sc, vat = 0, before = base;
    if (st.vat_mode === 'exclude') { vat = Math.round(base * st.vat_rate_bp / 10000); before = base + vat; }
    else if (st.vat_mode === 'include') vat = Math.round(base * st.vat_rate_bp / (10000 + st.vat_rate_bp));

    var grand = roundTo(before, st.round_mode);
    return {
      lines: lines, subtotal: sub, discount: disc, service_charge: sc, vat: vat, vat_mode: st.vat_mode,
      rounding: grand - before, grand_total: grand
    };
  }

  function roundTo(v, mode) {
    if (mode === 'down_baht') return Math.floor(v / 100) * 100;
    if (mode === 'nearest_baht') return Math.round(v / 100) * 100;
    if (mode === 'nearest_25') return Math.round(v / 25) * 25;
    return v;
  }

  return {
    MIN: MIN, DAY: DAY, SETTINGS: SETTINGS, PERMS: PERMS, RANK: RANK, KDS_TIMEOUT: 120000,
    can: can, isCancelled: isCancelled, isPending: isPending, canAdvance: canAdvance, orderStatus: orderStatus,
    local: local, hm: hm, branchState: branchState, inWindow: inWindow, itemVisible: itemVisible,
    buffetTimes: buffetTimes, buildOrder: buildOrder, usedQty: usedQty, overtimeMinutes: overtimeMinutes,
    calcBill: calcBill, roundTo: roundTo, int: int, own: own
  };
})();
