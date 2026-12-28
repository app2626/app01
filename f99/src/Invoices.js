// ===== ใบเสนอราคา / ใบแจ้งหนี้ =====

// ===== ใบเสนอราคา/ใบแจ้งหนี้ (Invoices) — เก็บลงชีต + workflow อนุมัติ (2026-07-11) =====
// หนึ่งเอกสาร = หนึ่งแถว; รายการสินค้าเก็บเป็น JSON ใน "Items JSON" (เอกสารอิสระ ไม่ผูกกับ Orders/Stock)
// สถานะ: "รออนุมัติ" → "อนุมัติแล้ว" (Admin/Manager กดอนุมัติ; เอกสารที่อนุมัติแล้วแก้ไข/ลบไม่ได้ ยกเว้น Admin ลบได้)
var INVOICES_HEADERS_ = [
  "Invoice ID", "Invoice No", "Type", "Invoice Date",
  "Customer Name", "Customer Address", "Customer Phone", "Customer Email", "Customer TaxID",
  "Job Name", "Payment Terms", "Items JSON", "Remarks",
  "VAT Enabled", "WHT Percent", "Sub Total", "VAT", "WHT", "Net Total",
  "Company Name", "Company Address", "Company Email", "Logo Url",
  "Status", "Requested By", "Requested At", "Approved By", "Approved At"
];

function getOrCreateInvoicesSheet_(ss) {
  let sheet = ss.getSheetByName("Invoices");
  if (!sheet) {
    sheet = ss.insertSheet("Invoices");
    growSheet_(sheet, 1, INVOICES_HEADERS_.length);
    sheet.getRange(1, 1, 1, INVOICES_HEADERS_.length).setValues([INVOICES_HEADERS_]).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getInvoices_(secureUser, ss) {
  const sheet = getOrCreateInvoicesSheet_(ss);
  let rows = getTableDataAsJson_(sheet);
  if (!['Admin', 'Manager'].includes(secureUser.Role)) {
    rows = rows.filter(r => r['Requested By'] === secureUser.Username);
  }
  return { status: 'success', data: rows };
}

// หนึ่งเลขที่ต่อหนึ่งเอกสาร (2026-12-27; เดิมหน้าเว็บสุ่มเลขท้าย 3 หลักและไม่มีใครตรวจซ้ำ) — ออกเลขและตรวจที่นี่ใต้ล็อกเท่านั้น
// เพราะคนที่ไม่ใช่ Admin/Manager เห็นเฉพาะเอกสารของตัวเอง; used = เลขที่ของทุกเอกสารในชีต
// typed ว่าง = เลขรันของวัน INV-yyMMdd-001 (เลขสูงสุดที่มีอยู่หรือเคยออกไป + 1); พิมพ์เอง = ต้องยังไม่มีใครใช้
// MPOS_INVOICE_LAST_NO (Script property) = เลขล่าสุดที่ระบบออก: ใบที่ลบไปแล้วอาจพิมพ์ให้ลูกค้าไปก่อน จึงไม่ออกเลขเดิมซ้ำ
function invoiceNoKey_(v) { return cellText_(v).replace(/^'/, '').toLowerCase(); }

function pickInvoiceNo_(typed, used, isNew) {
  const keys = used.map(invoiceNoKey_);
  if (typed) {
    if (keys.indexOf(invoiceNoKey_(typed)) > -1) throw new Error('เลขที่ "' + typed + '" มีเอกสารอื่นใช้แล้ว กรุณาเปลี่ยนเลขที่' + (isNew ? ' หรือเว้นว่างไว้ให้ระบบออกเลขให้' : ''));
    return typed;
  }
  const prefix = 'INV-' + Utilities.formatDate(new Date(), "GMT+7", "yyMMdd") + '-', props = PropertiesService.getScriptProperties();
  let n = 0, no = '';
  keys.concat(invoiceNoKey_(props.getProperty('MPOS_INVOICE_LAST_NO'))).forEach(k => { const tail = k.indexOf(prefix.toLowerCase()) === 0 ? k.slice(prefix.length) : ''; if (/^\d{1,6}$/.test(tail)) n = Math.max(n, Number(tail)); });
  do { n++; no = prefix + String(n).padStart(3, '0'); } while (keys.indexOf(no.toLowerCase()) > -1);
  props.setProperty('MPOS_INVOICE_LAST_NO', no);
  return no;
}

function saveInvoice_(payload, secureUser, ss) {
  const lock = writeLock_();
  try {
    const sheet = getOrCreateInvoicesSheet_(ss);
    const d = payload.data || {};

    let invoiceNo = cellText_(d.invoiceNo), invoiceId = cellText_(d.invoiceId);
    if (!invoiceNo && invoiceId) throw new Error("กรุณาระบุเลขที่เอกสาร"); // เอกสารใหม่เว้นว่างได้: ระบบออกเลขให้

    let items;
    try { items = JSON.parse((d.itemsJson || '[]').toString()); } catch (e) { throw new Error("รูปแบบรายการสินค้าไม่ถูกต้อง"); }
    if (!Array.isArray(items)) throw new Error("รูปแบบรายการสินค้าไม่ถูกต้อง");
    // คุมเฉพาะ shape/ชนิดข้อมูล — ตัวเลขในเอกสารเป็น informational ไม่กระทบสต๊อก/ยอดขายจริง
    items = items.map(it => ({
      desc: (it && it.desc ? it.desc : '').toString().slice(0, 500),
      qty: parseFloat(it && it.qty) || 0,
      price: parseFloat(it && it.price) || 0
    })).filter(it => it.desc !== '' || it.price > 0);
    if (items.length === 0) throw new Error("กรุณาเพิ่มรายการอย่างน้อย 1 รายการ");

    const logoUrl = (d.logoUrl || '').toString();
    const now = nowText_();

    // sanitizeSheetText_ กัน formula injection — setNumberFormat('@') ด้านล่างกันแค่การแปลงชนิดตัวเลข/วันที่ ไม่กัน "=..." ตีความเป็นสูตร
    const values = {
      "Type": sanitizeSheetText_(d.type || 'ใบเสนอราคา (Quotation)'),
      "Invoice Date": sanitizeSheetText_(d.invoiceDate || ''),
      "Customer Name": sanitizeSheetText_(d.custName || ''),
      "Customer Address": sanitizeSheetText_(d.custAddress || ''),
      "Customer Phone": sanitizeSheetText_(d.custPhone || ''),
      "Customer Email": sanitizeSheetText_(d.custEmail || ''),
      "Customer TaxID": sanitizeSheetText_(d.custTaxId || ''),
      "Job Name": sanitizeSheetText_(d.jobName || ''),
      "Payment Terms": sanitizeSheetText_(d.payTerms || ''),
      "Items JSON": JSON.stringify(items),
      "Remarks": sanitizeSheetText_(d.remarks || ''),
      "VAT Enabled": d.vatEnabled ? 'TRUE' : 'FALSE',
      "WHT Percent": parseFloat(d.whtPct) || 0,
      "Sub Total": parseFloat(d.subTotal) || 0,
      "VAT": parseFloat(d.vat) || 0,
      "WHT": parseFloat(d.wht) || 0,
      "Net Total": parseFloat(d.netTotal) || 0,
      "Company Name": sanitizeSheetText_(d.companyName || ''),
      "Company Address": sanitizeSheetText_(d.companyAddress || ''),
      "Company Email": sanitizeSheetText_(d.companyEmail || ''),
      // เก็บเฉพาะ URL จริง — โลโก้ที่เปลี่ยนเฉพาะใบผ่าน FileReader เป็น data: URL ยาวมาก (เกิน cell limit ได้) จะไม่เก็บ
      "Logo Url": /^https?:\/\//.test(logoUrl) ? logoUrl : '',
      "Status": "รออนุมัติ",
      "Approved By": "",
      "Approved At": ""
    };

    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => h.toString());
    const idCol = headers.indexOf("Invoice ID"), noCol = headers.indexOf("Invoice No");
    const usedNos = data.slice(1).map(r => r[noCol]);

    if (invoiceId) {
      // แก้ไขเอกสารเดิม — ได้เฉพาะของตัวเอง (หรือ Admin) และต้องยังไม่อนุมัติ
      let rowIdx = -1;
      for (let i = 1; i < data.length; i++) { if (data[i][idCol] === invoiceId) { rowIdx = i; break; } }
      if (rowIdx === -1) throw new Error("ไม่พบเอกสารที่ต้องการแก้ไข");
      const existing = {};
      headers.forEach((h, c) => existing[h] = data[rowIdx][c]);
      if (existing["Status"] === 'อนุมัติแล้ว') throw new Error("เอกสารนี้อนุมัติแล้ว ไม่สามารถแก้ไขได้");
      if (secureUser.Role !== 'Admin' && existing["Requested By"] !== secureUser.Username) throw new Error("แก้ไขได้เฉพาะเอกสารที่ตนเองสร้าง");
      // ไม่ได้เปลี่ยนเลข = ไม่ตรวจซ้ำ: เอกสารเก่าที่เลขซ้ำกันอยู่แล้วยังแก้ไขได้
      if (invoiceNoKey_(invoiceNo) !== invoiceNoKey_(existing["Invoice No"])) invoiceNo = pickInvoiceNo_(invoiceNo, usedNos, false);
      values["Invoice No"] = sanitizeSheetText_(invoiceNo);
      values["Invoice ID"] = invoiceId;
      values["Requested By"] = existing["Requested By"];
      values["Requested At"] = existing["Requested At"];
      const rowArr = headers.map(h => (h in values) ? values[h] : '');
      const range = sheet.getRange(rowIdx + 1, 1, 1, headers.length);
      range.setNumberFormat('@'); // กัน Sheets แปลงวันที่/เบอร์โทร/JSON เป็นชนิดอื่น
      range.setValues([rowArr]);
      logAudit_(secureUser.Username, "INVOICE_UPDATE", "Updated invoice " + invoiceNo + " (" + invoiceId + ")");
    } else {
      invoiceNo = pickInvoiceNo_(invoiceNo, usedNos, true);
      values["Invoice No"] = sanitizeSheetText_(invoiceNo);
      invoiceId = generateId_('INVD');
      values["Invoice ID"] = invoiceId;
      values["Requested By"] = secureUser.Username;
      values["Requested At"] = now;
      const rowArr = headers.map(h => (h in values) ? values[h] : '');
      const newRow = sheet.getLastRow() + 1;
      const range = sheet.getRange(newRow, 1, 1, headers.length);
      range.setNumberFormat('@');
      range.setValues([rowArr]);
      logAudit_(secureUser.Username, "INVOICE_CREATE", "Created invoice " + invoiceNo + " (" + invoiceId + ")");
    }

    return { status: 'success', invoiceId: invoiceId, invoiceNo: invoiceNo };
  } finally {
    lock.releaseLock();
  }
}

function approveInvoice_(payload, secureUser, ss) {
  if (!['Admin', 'Manager'].includes(secureUser.Role)) throw new Error("เฉพาะ Admin/Manager เท่านั้นที่อนุมัติเอกสารได้");
  const lock = writeLock_();
  try {
    const sheet = getOrCreateInvoicesSheet_(ss);
    const invoiceId = (payload.invoiceId || '').toString().trim();
    if (!invoiceId) throw new Error("ไม่พบรหัสเอกสาร");

    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => h.toString());
    const idCol = headers.indexOf("Invoice ID");
    const statusCol = headers.indexOf("Status");
    const abCol = headers.indexOf("Approved By");
    const aaCol = headers.indexOf("Approved At");

    let rowIdx = -1;
    for (let i = 1; i < data.length; i++) { if (data[i][idCol] === invoiceId) { rowIdx = i; break; } }
    if (rowIdx === -1) throw new Error("ไม่พบเอกสารนี้ในระบบ");
    if (data[rowIdx][statusCol] === 'อนุมัติแล้ว') throw new Error("เอกสารนี้ถูกอนุมัติไปแล้ว");

    // ชื่อบนตราประทับ = ชื่อผู้อนุมัติที่กำหนดใน ตั้งค่าระบบ → ข้อมูลบริษัท (ApproverName)
    // ไม่ใช่ชื่อ user ที่ล็อกอินกดปุ่ม (คนกดถูกบันทึกใน AuditLog อยู่แล้ว) — fallback เป็นชื่อคนกดเมื่อยังไม่ตั้งค่า
    const settings = getKeyValueSettings_(ss);
    const approverName = ((settings.ApproverName || '').toString().trim() || secureUser.Name || secureUser.Username).toString();
    const now = nowText_();
    data[rowIdx][statusCol] = 'อนุมัติแล้ว';
    data[rowIdx][abCol] = approverName;
    data[rowIdx][aaCol] = now;
    const range = sheet.getRange(rowIdx + 1, 1, 1, headers.length);
    range.setNumberFormat('@');
    range.setValues([data[rowIdx].map(v => keepText_(v, true))]); // เขียนทั้งแถวครั้งเดียว (rule 8: batch write) — ข้อความที่ผู้ขอพิมพ์ต้องไม่กลายเป็นสูตร

    logAudit_(secureUser.Username, "INVOICE_APPROVE", "Approved invoice " + data[rowIdx][headers.indexOf("Invoice No")] + " (" + invoiceId + ")");
    return { status: 'success', approvedBy: approverName, approvedAt: now };
  } finally {
    lock.releaseLock();
  }
}

function deleteInvoice_(payload, secureUser, ss) {
  const lock = writeLock_();
  try {
    const sheet = getOrCreateInvoicesSheet_(ss);
    const invoiceId = (payload.invoiceId || '').toString().trim();
    if (!invoiceId) throw new Error("ไม่พบรหัสเอกสาร");

    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => h.toString());
    const idCol = headers.indexOf("Invoice ID");
    let rowIdx = -1;
    for (let i = 1; i < data.length; i++) { if (data[i][idCol] === invoiceId) { rowIdx = i; break; } }
    if (rowIdx === -1) throw new Error("ไม่พบเอกสารนี้ในระบบ");

    const status = data[rowIdx][headers.indexOf("Status")];
    const requestedBy = data[rowIdx][headers.indexOf("Requested By")];
    // Admin ลบได้ทุกใบ; คนอื่นลบได้เฉพาะใบของตนเองที่ยังไม่อนุมัติ
    if (secureUser.Role !== 'Admin') {
      if (requestedBy !== secureUser.Username) throw new Error("ลบได้เฉพาะเอกสารที่ตนเองสร้าง");
      if (status === 'อนุมัติแล้ว') throw new Error("เอกสารที่อนุมัติแล้วไม่สามารถลบได้");
    }

    sheet.deleteRow(rowIdx + 1);
    logAudit_(secureUser.Username, "INVOICE_DELETE", "Deleted invoice " + data[rowIdx][headers.indexOf("Invoice No")] + " (" + invoiceId + ")");
    return { status: 'success' };
  } finally {
    lock.releaseLock();
  }
}
