// ===== รอบจอง (ชีต Rounds, หน้า #rounds, Admin เท่านั้น) — เปิดจองทีละรอบเสมอ =====
// รอบปัจจุบัน = Settings.CurrentRoundId; วัน/ชื่อ/ข้อความของรอบนั้นอยู่ใน Settings ด้วย (ReserveStart ฯลฯ) ส่วนอื่นของระบบจึงอ่านที่เดิม
// ถึงเวลาเริ่มของรอบถัดไป: applyDueRound_ สลับให้ตอนมีคนเปิดเว็บหรือกดจอง (ไม่ใช้ trigger) — แตะเฉพาะสถานะเปิด/ปิด, เป้า และ Settings
// Products / Gift Rules เก็บ {open:[รหัส], close:[รหัส]}; ว่าง = คงตามเดิม; รหัสที่ไม่อยู่ในรายการ (เพิ่มทีหลัง) ไม่ถูกแตะ
// กลับไปใช้รอบที่จบแล้วได้ (ROUND_START + end): เปิดต่อจนถึงวันปิดใหม่ ด้วยสินค้า/ของแถม/เป้าที่เก็บไว้ตอนปิด; รอบที่ใช้แล้วแต่ยังไม่ถึงเวลาเริ่มและไม่มีใบจอง ถูกสลับออก = กลับไปรอคิวตามวันเดิม
// Targets เก็บ [[ชื่อ, จำนวน]]; ว่าง = ใช้เป้าเดิมต่อ — ตอนปิดรอบ ระบบเก็บสินค้า/ของแถม/เป้าที่ใช้จริงไว้ในแถวของรอบนั้น
var ROUND_NEXT_KEY_ = 'ROUND_NEXT_V1'; // แคชเวลาเริ่ม (ms) ของรอบถัดไป; '0' = ไม่มี
var ROUND_SETTING_KEYS_ = ['ReserveStart', 'ReserveEnd', 'CampaignName', 'FlashCampaignTitle'];
var ROUND_CELL_MAX_ = 45000; // เซลล์ของ Sheets รับได้ 50,000 ตัวอักษร

function roundJson_(text) { try { return text ? JSON.parse(text) : null; } catch (e) { return null; } }

function readRounds_(ss) {
  const sheet = ss.getSheetByName('Rounds');
  if (!sheet || sheet.getLastRow() < 2) return [];
  const data = sheet.getDataRange().getDisplayValues(), h = data[0].map(cellText_);
  const g = (row, name) => { const i = h.indexOf(name); return i === -1 ? '' : cellText_(row[i]); };
  return data.slice(1).map((row, i) => ({
    row: i + 2, id: g(row, 'Round ID'), name: g(row, 'Round Name'), start: g(row, 'Start'), end: g(row, 'End'), title: g(row, 'Title'),
    auto: statusOn_(g(row, 'Auto Start')), products: roundJson_(g(row, 'Products')), gifts: roundJson_(g(row, 'Gift Rules')), targets: roundJson_(g(row, 'Targets')),
    appliedAt: g(row, 'Applied At'), closedAt: g(row, 'Closed At'), by: g(row, 'Created By')
  })).filter(r => r.id);
}

function writeRound_(ss, r) {
  const sheet = ensureSheet_(ss, 'Rounds');
  const json = v => { const s = v ? JSON.stringify(v) : ''; if (s.length > ROUND_CELL_MAX_) throw new Error('รายการในรอบนี้มากเกินไป ระบบเก็บในแถวเดียวไม่ได้'); return s; };
  const map = { 'Round ID': r.id, 'Round Name': r.name, 'Start': r.start, 'End': r.end, 'Title': sanitizeSheetText_(r.title), 'Auto Start': r.auto ? 'เปิด' : 'ปิด',
    'Products': json(r.products), 'Gift Rules': json(r.gifts), 'Targets': json(r.targets), 'Applied At': r.appliedAt || '', 'Closed At': r.closedAt || '', 'Created By': sanitizeSheetText_(r.by) };
  const h = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(cellText_);
  Object.keys(map).forEach(k => { if (h.indexOf(k) === -1) throw new Error('ชีต Rounds ไม่มีคอลัมน์ ' + k); });
  const row = r.row || sheet.getLastRow() + 1;
  const old = r.row ? sheet.getRange(row, 1, 1, h.length).getDisplayValues()[0] : [];
  growSheet_(sheet, row);
  sheet.getRange(row, 1, 1, h.length).setNumberFormat('@').setValues([h.map((k, i) => k in map ? map[k] : (old[i] || ''))]);
  r.row = row;
}

function roundMs_(text) { return text ? new Date(text).getTime() : NaN; }

// live เปิดรับจอง / waiting ใช้รอบนี้แล้วแต่ยังไม่ถึงเวลา / ended จบแล้วแต่ยังเป็นรอบปัจจุบัน / past ใช้ไปแล้ว / next รอเวลา / due ถึงเวลาแต่ยังไม่สลับ / missed เลยเวลาโดยไม่ได้ใช้
function roundState_(r, curId, now) {
  const s = roundMs_(r.start), e = roundMs_(r.end);
  if (r.id === curId) return now < s ? 'waiting' : (now > e ? 'ended' : 'live');
  if (r.appliedAt) return 'past';
  return e <= now ? 'missed' : (s <= now ? 'due' : 'next');
}

function idList_(v) {
  const seen = {}, out = [];
  (Array.isArray(v) ? v : []).forEach(x => { const t = cellText_(x); if (t && t.length <= 100 && !Object.prototype.hasOwnProperty.call(seen, t)) { seen[t] = true; out.push(t); } });
  return out;
}

function cleanPick_(v, label) {
  if (!v) return null;
  const open = idList_(v.open), close = idList_(v.close).filter(x => open.indexOf(x) === -1);
  if (label && !open.length) throw new Error('ยังไม่ได้เลือก' + label);
  return { open: open, close: close };
}

function cleanTargets_(v) {
  if (!v) return null;
  if (!Array.isArray(v) || v.length > 1000) throw new Error('รายการเป้าไม่ถูกต้อง');
  const seen = {};
  const out = v.map(p => {
    const name = cellText_(p && p[0]), qty = Number(String(p && p[1] === undefined ? '' : p[1]).replace(/,/g, ''));
    if (!name) throw new Error('มีแถวเป้าที่ยังไม่ได้ใส่ชื่อ');
    if (name.length > 100 || cellText_(p[1]) === '' || !isFinite(qty) || qty < 0) throw new Error('เป้าของ ' + name.slice(0, 40) + ' ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป');
    const k = '_' + name.toLowerCase();
    if (seen[k]) throw new Error('เป้าของ ' + name + ' ซ้ำกัน');
    seen[k] = true;
    return [name, qty];
  });
  if (!out.length) throw new Error('ยังไม่ได้ใส่เป้าของรอบนี้');
  return out;
}

// ---- สถานะเปิด/ปิด ----
function statusCols_(ss, table) {
  const sheet = ss.getSheetByName(table);
  if (!sheet || sheet.getLastRow() < 2) return null;
  const data = sheet.getDataRange().getDisplayValues(), h = data[0].map(cellText_);
  const id = h.indexOf(TABLES_[table].id), st = h.indexOf('Status');
  if (id === -1 || st === -1) throw new Error('ชีต ' + table + ' ไม่มีคอลัมน์รหัสหรือสถานะ');
  return { sheet: sheet, st: st, rows: data.slice(1).map(r => ({ id: cellText_(r[id]), status: r[st] })) };
}

function statusPick_(ss, table) {
  const t = statusCols_(ss, table);
  if (!t) return null;
  const has = t.rows.filter(r => r.id);
  return { open: has.filter(r => statusOn_(r.status)).map(r => r.id), close: has.filter(r => !statusOn_(r.status)).map(r => r.id) };
}

function applyPick_(ss, table, pick) {
  if (!pick) return 0;
  const t = statusCols_(ss, table);
  if (!t) return 0;
  const want = {};
  (pick.close || []).forEach(id => { want['_' + id] = 'ปิด'; });
  (pick.open || []).forEach(id => { want['_' + id] = 'เปิด'; });
  let n = 0;
  const vals = t.rows.map(r => { const w = r.id && want['_' + r.id]; if (!w || (w === 'เปิด') === statusOn_(r.status)) return [r.status]; n++; return [w]; });
  if (n) { t.sheet.getRange(2, t.st + 1, vals.length, 1).setValues(vals); clearTableCache_(table); }
  return n;
}

// ---- เป้า (ชีต Target = เป้าของรอบปัจจุบันเสมอ) ----
function targetCols_(h) {
  let n = h.indexOf('Area'); if (n === -1) n = 0;
  let q = h.findIndex((x, i) => i !== n && x.indexOf('เป้า') > -1); if (q === -1) q = n === 0 ? 1 : 0;
  return { n: n, q: q };
}

function readTargets_(ss) {
  const sheet = ss.getSheetByName('Target');
  if (!sheet || sheet.getLastRow() < 2) return [];
  const data = sheet.getDataRange().getDisplayValues(), c = targetCols_(data[0].map(cellText_));
  return data.slice(1).map(r => [cellText_(r[c.n]), Number(cellText_(r[c.q]).replace(/,/g, '')) || 0]).filter(r => r[0]);
}

function writeTargets_(ss, list) {
  const sheet = ensureSheet_(ss, 'Target');
  const data = sheet.getDataRange().getValues(), h = data[0].map(cellText_), c = targetCols_(h), w = Math.max(h.length, c.q + 1);
  const rows = list.map(t => {
    const old = data.slice(1).find(r => cellText_(r[c.n]) === t[0]);
    const row = []; for (let i = 0; i < w; i++) row.push(old && old[i] !== undefined ? keepText_(old[i]) : '');
    row[c.n] = sanitizeSheetText_(t[0]); row[c.q] = t[1];
    return row;
  });
  if (rows.length) {
    growSheet_(sheet, rows.length + 1);
    sheet.getRange(2, c.n + 1, rows.length, 1).setNumberFormat('@');
    sheet.getRange(2, 1, rows.length, w).setValues(rows);
  }
  if (data.length > rows.length + 1) sheet.getRange(rows.length + 2, 1, data.length - rows.length - 1, w).clearContent();
}

// ---- สลับรอบ ----
function writeRoundSettings_(ss, r) {
  const sheet = ss.getSheetByName('Settings');
  if (!sheet) throw new Error('Settings sheet not found');
  putSettings_(sheet, { ReserveStart: r.start, ReserveEnd: r.end, CampaignName: r.name, FlashCampaignTitle: r.title });
  putSettings_(sheet, { CurrentRoundId: r.id }); // เขียนท้ายสุด: ล้มกลางทาง = ยังไม่นับว่าสลับ รอบหน้าทำซ้ำได้
}

function forgetNextRound_() { try { CacheService.getScriptCache().remove(ROUND_NEXT_KEY_); } catch (e) {} }

function roundHasOrders_(ss, name) {
  const os = ss.getSheetByName('Orders');
  if (!os || os.getLastRow() < 2) return false;
  const od = os.getDataRange().getDisplayValues(), ci = od[0].map(cellText_).indexOf('Campaign');
  return ci > -1 && od.slice(1).some(o => cellText_(o[ci]) === name);
}

// รอบปัจจุบันที่ยังไม่เคยเปิดรับจองจริง: ยังไม่ถึงเวลาเริ่ม และไม่มีใบจองชื่อรอบนี้
function roundUnopened_(ss, r, now) { return roundMs_(r.start) > now && !roundHasOrders_(ss, r.name); }

// เรียกใต้ lock เท่านั้น; reopenEnd = วันปิดรับจองใหม่ของรอบที่จบแล้วและกำลังกลับมาใช้
function applyRound_(ss, rounds, r, user, reopenEnd) {
  const now = new Date(), nowMs = now.getTime(), curId = cellText_(getKeyValueSettings_(ss).CurrentRoundId);
  const old = rounds.find(x => x.id === curId && x.id !== r.id);
  if (reopenEnd) { r.end = reopenEnd; r.closedAt = ''; r.targets = r.targets || []; }
  if (old && !old.closedAt && roundUnopened_(ss, old, nowMs)) {
    // ยังไม่ทันเปิด: กลับไปรอคิวตามวันเดิม — เก็บสิ่งที่แก้ไว้ระหว่างนี้ ส่วนที่ไม่ได้แก้คงเป็น "ใช้ของเดิม"
    const sort = p => p && { open: p.open.slice().sort(), close: p.close.slice().sort() };
    const keep = (own, cur, next, norm) => own || (next && JSON.stringify(norm(cur)) !== JSON.stringify(norm(next))) ? cur : null;
    old.products = keep(old.products, statusPick_(ss, 'Products'), r.products, sort);
    old.gifts = keep(old.gifts, statusPick_(ss, 'GiftMappings'), r.gifts, sort);
    old.targets = keep(old.targets, readTargets_(ss), r.targets, x => x);
    if (old.targets && !old.targets.length) old.targets = null;
    old.appliedAt = '';
    writeRound_(ss, old);
  } else if (old && !old.closedAt) {
    // เก็บสิ่งที่รอบเดิมใช้จริงก่อนเปลี่ยน (ใช้ในรายงานย้อนหลังและการคัดลอกรอบ)
    old.products = statusPick_(ss, 'Products'); old.gifts = statusPick_(ss, 'GiftMappings'); old.targets = readTargets_(ss);
    if (!old.targets.length) old.targets = null;
    if (roundMs_(old.end) > nowMs) {
      old.end = Utilities.formatDate(now, 'GMT+7', "yyyy-MM-dd'T'HH:mm");
      if (roundMs_(old.start) > roundMs_(old.end)) old.start = old.end;
    }
    old.appliedAt = old.appliedAt || nowText_(); old.closedAt = nowText_();
    writeRound_(ss, old);
  }
  const p = applyPick_(ss, 'Products', r.products), g = applyPick_(ss, 'GiftMappings', r.gifts);
  if (r.targets) writeTargets_(ss, r.targets);
  writeRoundSettings_(ss, r);
  r.appliedAt = nowText_();
  if (r.targets && !r.targets.length) r.targets = null;
  writeRound_(ss, r);
  forgetNextRound_(); invalidateDashboardCache_();
  try { CacheService.getScriptCache().remove(POPULAR_CACHE_KEY_); } catch (e) {}
  logAudit_(user, 'ROUND_START', 'Round ' + r.name + ' (' + r.start + ' - ' + r.end + '): products changed ' + p + ', gift rules changed ' + g + (r.targets ? ', targets ' + r.targets.length : '') + (reopenEnd ? ', reopened' : ''));
}

// สลับรอบถ้าถึงเวลา; locked = ผู้เรียกถือ lock อยู่แล้ว (ตอนจอง) — ผิดพลาดต้องไม่ทำให้หน้าเว็บโหลดไม่ได้
function applyDueRound_(ss, locked) {
  const cache = CacheService.getScriptCache();
  let lock = null;
  try {
    const hit = cache.get(ROUND_NEXT_KEY_), now = Date.now();
    if (hit !== null && hit !== undefined && (String(hit) === '0' || Number(hit) > now)) return false;
    const pending = list => list.filter(r => r.auto && ['next', 'due'].indexOf(roundState_(r, cur(), now)) > -1).sort((a, b) => roundMs_(a.start) - roundMs_(b.start));
    const cur = () => cellText_(getKeyValueSettings_(ss).CurrentRoundId);
    const remember = list => cache.put(ROUND_NEXT_KEY_, list.length ? String(roundMs_(list[0].start)) : '0', 600);
    let list = pending(readRounds_(ss));
    if (!list.length || roundMs_(list[0].start) > now) { remember(list); return false; }
    if (!locked) {
      const l = LockService.getScriptLock();
      if (!l.tryLock(5000)) return false;
      lock = l;
    }
    const rounds = readRounds_(ss); // อ่านใหม่ใต้ lock — อีกคนอาจเพิ่งสลับไปแล้ว
    list = pending(rounds);
    if (!list.length || roundMs_(list[0].start) > now) { remember(list); return false; }
    applyRound_(ss, rounds, list[0], 'SYSTEM');
    return true;
  } catch (e) {
    console.warn('สลับรอบจองไม่สำเร็จ: ' + e);
    try { cache.put(ROUND_NEXT_KEY_, String(Date.now() + 60000), 60); } catch (x) {}
    return false;
  } finally {
    if (lock) { try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); } }
  }
}

// ข้อมูลรอบที่ทุก role เห็น (GET_ALL_DATA): เฉพาะรอบที่ใช้แล้ว + ชื่อและเวลาของรอบถัดไป — ไม่มีรายการสินค้าหรือเป้า
function roundsPublic_(ss) {
  try {
    const cur = cellText_(getKeyValueSettings_(ss).CurrentRoundId), now = Date.now();
    const all = readRounds_(ss).map(r => ({ id: r.id, name: r.name, start: r.start, end: r.end, auto: r.auto, state: roundState_(r, cur, now) }));
    const lite = r => ({ id: r.id, name: r.name, start: r.start, end: r.end, state: r.state });
    const next = all.filter(r => r.auto && (r.state === 'next' || r.state === 'due')).sort((a, b) => roundMs_(a.start) - roundMs_(b.start))[0];
    return { rounds: all.filter(r => ['live', 'waiting', 'ended', 'past'].indexOf(r.state) > -1).map(lite), next: next ? lite(next) : null };
  } catch (e) { return { rounds: [], next: null }; }
}

// ---- คำสั่งของหน้า รอบจอง ----
function roundAdminOnly_(u) { if (!u || u.Role !== 'Admin') throw new Error('Permission Denied: Admin only'); }

function roundList_(secureUser, ss) {
  roundAdminOnly_(secureUser);
  applyDueRound_(ss);
  const st = getKeyValueSettings_(ss), cur = cellText_(st.CurrentRoundId), now = Date.now();
  const rounds = readRounds_(ss).map(r => { const o = Object.assign({}, r, { state: roundState_(r, cur, now) }); delete o.row; return o; });
  // ร้านที่ยังไม่เคยใช้หน้านี้: แสดงช่วงจองที่ตั้งไว้เดิมเป็นรอบปัจจุบัน (ยังไม่เขียนชีต จนกว่าจะบันทึกครั้งแรก)
  if (!rounds.some(r => r.id === cur) && st.ReserveStart && st.ReserveEnd) {
    const v = { id: '', name: cellText_(st.CampaignName).replace(/^'/, ''), start: st.ReserveStart, end: st.ReserveEnd, title: cellText_(st.FlashCampaignTitle).replace(/^'/, ''), auto: true, virtual: true };
    v.state = roundState_(v, '', now) === 'next' ? 'waiting' : (roundMs_(v.end) < now ? 'ended' : 'live');
    rounds.unshift(v);
  }
  return { status: 'success', data: { rounds: rounds, targets: readTargets_(ss) } };
}

// ช่วงจองเดิมใน Settings กลายเป็นรอบแรก (ใต้ lock)
function adoptCurrentRound_(ss, rounds, user) {
  const st = getKeyValueSettings_(ss), cur = cellText_(st.CurrentRoundId);
  if ((cur && rounds.some(r => r.id === cur)) || !st.ReserveStart || !st.ReserveEnd) return null;
  let name = cellText_(st.CampaignName).replace(/^'/, '') || 'รอบเดิม';
  while (rounds.some(r => r.name.toLowerCase() === name.toLowerCase())) name += ' (เดิม)';
  const r = { id: generateId_('RD'), name: name, start: st.ReserveStart, end: st.ReserveEnd, title: cellText_(st.FlashCampaignTitle).replace(/^'/, ''), auto: true, appliedAt: nowText_(), by: user };
  writeRound_(ss, r); writeRoundSettings_(ss, r);
  rounds.push(r);
  return r;
}

function saveRound_(payload, secureUser, ss) {
  roundAdminOnly_(secureUser);
  payload = payload || {};
  const name = cellText_(payload.name), title = cellText_(payload.title), id = cellText_(payload.id), now = Date.now();
  if (!name) throw new Error('กรุณาตั้งชื่อรอบ');
  if (name.length > 60) throw new Error('ชื่อรอบยาวเกินไป (สูงสุด 60 ตัวอักษร)');
  if (/^[=+\-@']/.test(name) || /[\u0000-\u001f]/.test(name)) throw new Error('ชื่อรอบต้องขึ้นต้นด้วยตัวอักษรหรือตัวเลข');
  validateSettingValue_('FlashCampaignTitle', title);
  const start = validateSettingValue_('ReserveStart', payload.start), end = validateSettingValue_('ReserveEnd', payload.end);
  if (roundMs_(start) >= roundMs_(end)) throw new Error('วันเวลาเริ่มจองต้องมาก่อนวันเวลาสิ้นสุดการจอง');
  const products = cleanPick_(payload.products, 'สินค้าของรอบนี้'), gifts = cleanPick_(payload.gifts), targets = cleanTargets_(payload.targets);

  const lock = writeLock_();
  try {
    const rounds = readRounds_(ss), first = payload.virtual === true;
    let r = null;
    if (id) {
      r = rounds.find(x => x.id === id);
      if (!r) throw new Error('ไม่พบรอบนี้แล้ว กรุณารีเฟรชหน้า');
    }
    const curId = cellText_(getKeyValueSettings_(ss).CurrentRoundId);
    if (first && rounds.some(x => x.id === curId)) throw new Error('ข้อมูลรอบเปลี่ยนไปแล้ว กรุณารีเฟรชหน้า');
    const isCur = first || (!!r && r.id === curId);
    if (r && !isCur && r.appliedAt) throw new Error('รอบที่จบไปแล้วแก้ไขไม่ได้ กดกลับไปใช้รอบนี้ก่อน หรือคัดลอกเป็นรอบใหม่');
    if (!isCur && roundMs_(end) <= now) throw new Error('วันสิ้นสุดของรอบใหม่ต้องเป็นเวลาในอนาคต');

    // รอบปัจจุบันที่กลับมาใช้ใหม่ กินเวลาคร่อมรอบที่เคยแทรกอยู่ได้ (ใบจองแยกด้วยชื่อรอบ)
    // ตรวจกับรอบอื่นทั้งหมดก่อนเขียน (รวมช่วงจองเดิมที่กำลังจะกลายเป็นรอบแรก)
    const st = getKeyValueSettings_(ss);
    const others = rounds.filter(x => x !== r).map(x => ({ name: x.name, start: x.start, end: x.end, state: roundState_(x, curId, now) }));
    if (!first && !rounds.some(x => x.id === curId) && st.ReserveStart && st.ReserveEnd) others.push({ name: cellText_(st.CampaignName).replace(/^'/, '') || 'รอบเดิม', start: st.ReserveStart, end: st.ReserveEnd, state: 'live' });
    if (others.some(x => x.name.toLowerCase() === name.toLowerCase())) throw new Error('มีรอบชื่อ ' + name + ' อยู่แล้ว กรุณาใช้ชื่ออื่น');
    const hit = others.find(x => x.state !== 'missed' && !(isCur && x.state === 'past') && roundMs_(start) < roundMs_(x.end) && roundMs_(x.start) < roundMs_(end));
    if (hit) throw new Error('วันจองทับกับรอบ "' + hit.name + '" (' + hit.start.replace('T', ' ') + ' ถึง ' + hit.end.replace('T', ' ') + ') เปิดจองได้ทีละรอบ กรุณาปรับวันก่อน');

    if (isCur && r && r.name !== name && roundHasOrders_(ss, r.name)) throw new Error('เปลี่ยนชื่อรอบไม่ได้ เพราะมีใบจองที่บันทึกชื่อ ' + r.name + ' แล้ว');

    if (!first) adoptCurrentRound_(ss, rounds, secureUser.Username);
    const isNew = !r;
    if (!r) { r = { id: generateId_('RD'), by: secureUser.Username }; rounds.push(r); }
    r.name = name; r.start = start; r.end = end; r.title = title;
    if (isCur) {
      // สินค้า ของแถม และเป้าของรอบที่ใช้อยู่ แก้ที่หน้าของแต่ละเรื่อง — ที่นี่แก้เฉพาะชื่อ วัน และข้อความ
      r.auto = true; r.appliedAt = r.appliedAt || nowText_();
      writeRound_(ss, r); writeRoundSettings_(ss, r);
    } else {
      r.auto = payload.auto !== false; r.products = products; r.gifts = gifts; r.targets = targets;
      writeRound_(ss, r);
    }
    forgetNextRound_();
    logAudit_(secureUser.Username, isNew ? 'ROUND_ADD' : 'ROUND_EDIT', name + ' (' + start + ' - ' + end + ')');
    const applied = !isCur && r.auto && roundMs_(start) <= now ? applyDueRound_(ss, true) : false;
    return { status: 'success', id: r.id, applied: applied };
  } finally {
    lock.releaseLock();
  }
}

function startRound_(payload, secureUser, ss) {
  roundAdminOnly_(secureUser);
  const lock = writeLock_();
  try {
    const rounds = readRounds_(ss), r = rounds.find(x => x.id === cellText_(payload && payload.id));
    if (!r) throw new Error('ไม่พบรอบนี้แล้ว กรุณารีเฟรชหน้า');
    const now = Date.now(), curId = cellText_(getKeyValueSettings_(ss).CurrentRoundId), state = roundState_(r, curId, now);
    let end = '';
    if (state === 'past') {
      end = validateSettingValue_('ReserveEnd', cellText_(payload.end));
      if (roundMs_(end) <= now) throw new Error('วันปิดรับจองต้องเป็นเวลาในอนาคต');
      const hit = rounds.find(x => x !== r && (['next', 'due'].indexOf(roundState_(x, curId, now)) > -1 || (x.id === curId && roundUnopened_(ss, x, now))) && roundMs_(x.end) > now && roundMs_(x.start) < roundMs_(end));
      if (hit) throw new Error('วันจองทับกับรอบ "' + hit.name + '" (' + hit.start.replace('T', ' ') + ' ถึง ' + hit.end.replace('T', ' ') + ') กรุณาเลือกวันปิดรับจองไม่เกินวันเริ่มของรอบนั้น');
    } else if (state !== 'next' && state !== 'due') throw new Error(state === 'missed' ? 'รอบนี้เลยวันสิ้นสุดแล้ว กรุณาแก้วันก่อน' : 'รอบนี้ใช้อยู่แล้ว');
    applyRound_(ss, rounds, r, secureUser.Username, end);
    return { status: 'success' };
  } finally {
    lock.releaseLock();
  }
}

function deleteRound_(payload, secureUser, ss) {
  roundAdminOnly_(secureUser);
  const lock = writeLock_();
  try {
    const r = readRounds_(ss).find(x => x.id === cellText_(payload && payload.id));
    if (!r) throw new Error('ไม่พบรอบนี้แล้ว กรุณารีเฟรชหน้า');
    if (r.appliedAt || r.id === cellText_(getKeyValueSettings_(ss).CurrentRoundId)) throw new Error('รอบที่ใช้แล้วลบไม่ได้ เพราะรายงานย้อนหลังยังต้องใช้');
    ss.getSheetByName('Rounds').deleteRow(r.row);
    forgetNextRound_();
    logAudit_(secureUser.Username, 'ROUND_DELETE', r.name);
    return { status: 'success' };
  } finally {
    lock.releaseLock();
  }
}
