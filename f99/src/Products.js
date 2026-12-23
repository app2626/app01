// ===== สินค้า: กลุ่ม SKU, สเปค, วันเปิดตัว, แก้ราคา/สต็อกเร็ว, ยอดนิยม =====

// วันเปิดตัวสินค้า: คืน yyyy-MM-dd หรือ '' (ว่าง); ค่าที่ไม่ใช่วันที่จริงให้ error (ฟอร์มส่งมาจาก input type=date เสมอ)
function launchDateClean_(v) {
  const raw = (v === null || v === undefined) ? '' : v;
  const s = bannerDateStr_(raw);
  if (!s) {
    if (Object.prototype.toString.call(raw) !== '[object Date]' && raw.toString().trim() !== '') throw new Error("วันที่เปิดตัวไม่ถูกต้อง (ต้องเป็น ปี-เดือน-วัน เช่น 2026-11-01)");
    return '';
  }
  if (!bannerDateValid_(s)) throw new Error("วันที่เปิดตัวไม่ถูกต้อง: " + s);
  return s;
}

// เขียนแถวสินค้าใหม่ต่อท้ายชีต Products — บังคับคอลัมน์ Launch Date เป็นข้อความก่อน (กัน Sheets แปลงเป็น Date)
function writeProductRows_(sheet, headers, newRows) {
  const startRow = sheet.getLastRow() + 1;
  const ldIdx = headers.indexOf(PRODUCT_LAUNCH_COL_);
  if (ldIdx !== -1) sheet.getRange(startRow, ldIdx + 1, newRows.length, 1).setNumberFormat('@');
  skuAsText_(sheet, newRows, startRow, headers.indexOf('SKU'));
  sheet.getRange(startRow, 1, newRows.length, headers.length).setValues(newRows);
}

// ดึงสเปคเริ่มต้นอัตโนมัติตามชื่อรุ่น/หมวดหมู่ สำหรับเติมลงชีต Products กรณีแถวเดิมยังไม่มีข้อมูลสเปค
function inferDefaultProductSpecs_(rowObj) {
  const m = [rowObj['Marketing Model'], rowObj['Model'], rowObj['Product Name'], rowObj['Product Group']].filter(Boolean).join(' ');
  const ml = m.toLowerCase();
  const cat = (rowObj['Category'] || 'โมบาย').toString().trim();

  if (cat === 'ของแถมแบรนด์' || cat === 'ของแถมช่องทาง') {
    return {
      "Display": "", "Processor": "", "RAM": "", "Rear Camera": "", "Front Camera": "",
      "Battery": "", "OS": "", "Connectivity": "", "Warranty": ""
    };
  }

  let spec = {
    "Display": "6.7\" FHD+ AMOLED 120Hz",
    "Processor": "Octa-Core 5G Flagship Processor (4nm)",
    "RAM": "8GB / 12GB LPDDR5X",
    "Rear Camera": "50MP OIS Main + 12MP Ultra-Wide + Telephoto",
    "Front Camera": "12MP Auto-Focus",
    "Battery": "5,000 mAh (รองรับ Fast Charge)",
    "OS": "Android 14 / iOS",
    "Connectivity": "5G / Wi-Fi 6E / Bluetooth 5.3 / NFC",
    "Warranty": "ประกันศูนย์ไทย 1 ปี"
  };

  if (ml.indexOf('s25 ultra') !== -1 || ml.indexOf('s24 ultra') !== -1) {
    spec["Display"] = "6.8\" Dynamic AMOLED 2X 120Hz (QHD+ 2600 nits)";
    spec["Processor"] = ml.indexOf('s25') !== -1 ? "Snapdragon 8 Elite for Galaxy (3nm)" : "Snapdragon 8 Gen 3 for Galaxy (4nm)";
    spec["RAM"] = "12GB LPDDR5X";
    spec["Rear Camera"] = "200MP OIS + 50MP Periscope (5x) + 10MP (3x) + 12MP UW";
    spec["Front Camera"] = "12MP Dual Pixel AF (4K 60fps)";
    spec["Battery"] = "5,000 mAh (Super Fast Charging 2.0 45W / Wireless 15W)";
    spec["OS"] = "Android 14 (One UI 6.1 พร้อม Galaxy AI)";
    spec["Connectivity"] = "5G / Wi-Fi 7 / Bluetooth 5.3 / UWB / S-Pen ในตัว";
    spec["Warranty"] = "ศูนย์ไทย 1 ปี + Samsung Care+ (ตามเงื่อนไขโปรฯ)";
  } else if (ml.indexOf('s24+') !== -1 || ml.indexOf('s24 plus') !== -1) {
    spec["Display"] = "6.7\" Dynamic AMOLED 2X 120Hz (QHD+)";
    spec["Processor"] = "Exynos 2400 for Galaxy (4nm)";
    spec["RAM"] = "12GB LPDDR5X";
    spec["Rear Camera"] = "50MP OIS + 10MP Telephoto (3x) + 12MP Ultra-Wide";
    spec["Front Camera"] = "12MP Dual Pixel AF";
    spec["Battery"] = "4,900 mAh (Fast Charge 45W)";
    spec["OS"] = "Android 14 (One UI 6.1 พร้อม Galaxy AI)";
    spec["Connectivity"] = "5G / Wi-Fi 6E / Bluetooth 5.3 / NFC";
  } else if (ml.indexOf('s24') !== -1) {
    spec["Display"] = "6.2\" Dynamic AMOLED 2X 120Hz (FHD+)";
    spec["Processor"] = "Exynos 2400 for Galaxy (4nm)";
    spec["RAM"] = "8GB LPDDR5X";
    spec["Rear Camera"] = "50MP OIS + 10MP Telephoto (3x) + 12MP Ultra-Wide";
    spec["Front Camera"] = "12MP Dual Pixel AF";
    spec["Battery"] = "4,000 mAh (Fast Charge 25W)";
    spec["OS"] = "Android 14 (One UI 6.1 พร้อม Galaxy AI)";
    spec["Connectivity"] = "5G / Wi-Fi 6E / Bluetooth 5.3 / NFC";
  } else if (ml.indexOf('z fold') !== -1 || ml.indexOf('fold 6') !== -1 || ml.indexOf('fold6') !== -1) {
    spec["Display"] = "7.6\" QXGA+ Dynamic AMOLED 2X 120Hz + จอนอก 6.3\"";
    spec["Processor"] = "Snapdragon 8 Gen 3 for Galaxy (4nm)";
    spec["RAM"] = "12GB LPDDR5X";
    spec["Rear Camera"] = "50MP OIS + 10MP Telephoto (3x) + 12MP Ultra-Wide";
    spec["Front Camera"] = "10MP (Cover) + 4MP Under Display (Main)";
    spec["Battery"] = "4,400 mAh (Fast Charge 25W / Wireless 15W)";
    spec["OS"] = "Android 14 (One UI 6.1.1 พร้อม Galaxy AI)";
    spec["Connectivity"] = "5G / Wi-Fi 6E / Bluetooth 5.3 / รองรับ S-Pen Fold Edition";
  } else if (ml.indexOf('z flip') !== -1 || ml.indexOf('flip 6') !== -1 || ml.indexOf('flip6') !== -1) {
    spec["Display"] = "6.7\" FHD+ Dynamic AMOLED 2X 120Hz + จอนอก FlexWindow 3.4\"";
    spec["Processor"] = "Snapdragon 8 Gen 3 for Galaxy (4nm)";
    spec["RAM"] = "12GB LPDDR5X";
    spec["Rear Camera"] = "50MP Dual Pixel OIS + 12MP Ultra-Wide";
    spec["Front Camera"] = "10MP FlexCam Auto-Zoom";
    spec["Battery"] = "4,000 mAh (Fast Charge 25W / Wireless 15W)";
    spec["OS"] = "Android 14 (One UI 6.1.1 พร้อม Galaxy AI)";
    spec["Connectivity"] = "5G / Wi-Fi 6E / Bluetooth 5.3 / NFC";
  } else if (ml.indexOf('16 pro max') !== -1 || ml.indexOf('15 pro max') !== -1) {
    const is16 = ml.indexOf('16') !== -1;
    spec["Display"] = (is16 ? "6.9\"" : "6.7\"") + " Super Retina XDR OLED ProMotion 120Hz";
    spec["Processor"] = is16 ? "Apple A18 Pro (3nm รุ่นที่ 2)" : "Apple A17 Pro (3nm)";
    spec["RAM"] = "8GB Unified Memory (รองรับ Apple Intelligence)";
    spec["Rear Camera"] = is16 ? "48MP Fusion + 48MP Ultra-Wide + 12MP 5x Tetraprism" : "48MP Main OIS + 12MP Ultra-Wide + 12MP 5x Telephoto";
    spec["Front Camera"] = "12MP TrueDepth Camera (4K Dolby Vision)";
    spec["Battery"] = (is16 ? "4,685 mAh" : "4,422 mAh") + " (USB-C PD Fast Charge / MagSafe 25W)";
    spec["OS"] = is16 ? "iOS 18 (รองรับ Apple Intelligence)" : "iOS 17 (อัปเกรด iOS 18 ได้)";
    spec["Connectivity"] = "5G / Wi-Fi 7 / Bluetooth 5.3 / USB-C 3.2 (10Gbps)";
    spec["Warranty"] = "ศูนย์ไทย 1 ปี (Apple ประเทศไทย)";
  } else if (ml.indexOf('16 pro') !== -1 || ml.indexOf('15 pro') !== -1) {
    const is16p = ml.indexOf('16') !== -1;
    spec["Display"] = (is16p ? "6.3\"" : "6.1\"") + " Super Retina XDR OLED ProMotion 120Hz";
    spec["Processor"] = is16p ? "Apple A18 Pro (3nm)" : "Apple A17 Pro (3nm)";
    spec["RAM"] = "8GB Unified Memory";
    spec["Rear Camera"] = "48MP Main + Ultra-Wide + Telephoto Optical Zoom";
    spec["Front Camera"] = "12MP TrueDepth Camera";
    spec["Battery"] = "แบตเตอรี่ใช้งานตลอดวัน (รองรับ MagSafe / USB-C PD)";
    spec["OS"] = is16p ? "iOS 18" : "iOS 17 / iOS 18";
    spec["Connectivity"] = "5G / Wi-Fi 6E-7 / Bluetooth 5.3 / USB-C 3.2";
    spec["Warranty"] = "ศูนย์ไทย 1 ปี (Apple ประเทศไทย)";
  } else if (ml.indexOf('iphone 16') !== -1 || ml.indexOf('iphone 15') !== -1 || ml.indexOf('15 plus') !== -1 || ml.indexOf('16 plus') !== -1) {
    const isPlus = ml.indexOf('plus') !== -1;
    const is16b = ml.indexOf('16') !== -1;
    spec["Display"] = (isPlus ? "6.7\"" : "6.1\"") + " Super Retina XDR OLED (Dynamic Island)";
    spec["Processor"] = is16b ? "Apple A18 (3nm)" : "Apple A16 Bionic (4nm)";
    spec["RAM"] = is16b ? "8GB" : "6GB";
    spec["Rear Camera"] = "48MP Main (2x Optical-Quality Telephoto) + 12MP Ultra-Wide";
    spec["Front Camera"] = "12MP TrueDepth Camera";
    spec["Battery"] = (isPlus ? "4,383 mAh" : "3,349 mAh") + " (USB-C Fast Charge / MagSafe 15W)";
    spec["OS"] = is16b ? "iOS 18" : "iOS 17";
    spec["Connectivity"] = "5G / Wi-Fi 6E / Bluetooth 5.3 / USB-C";
    spec["Warranty"] = "ศูนย์ไทย 1 ปี (Apple ประเทศไทย)";
  } else if (cat === 'แท็บเล็ต' || ml.indexOf('ipad') !== -1 || ml.indexOf('tab') !== -1) {
    const isIpad = ml.indexOf('ipad') !== -1;
    spec["Display"] = isIpad ? "11\" / 13\" Liquid Retina XDR / Tandem OLED" : "11\" / 12.4\" Dynamic AMOLED 2X 120Hz (พร้อม S-Pen)";
    spec["Processor"] = isIpad ? "Apple M-Series / A-Series Chip" : "Snapdragon 8 Series for Galaxy";
    spec["RAM"] = "8GB / 12GB";
    spec["Rear Camera"] = "12MP Smart HDR + สแกนเอกสาร 4K";
    spec["Front Camera"] = "12MP Ultra-Wide Landscape (Center Stage)";
    spec["Battery"] = "8,000 - 10,090 mAh (ใช้งานต่อเนื่องสูงสุด 10-14 ชม.)";
    spec["OS"] = isIpad ? "iPadOS 17 / 18" : "Android 14 (One UI for Tab + DeX Mode)";
    spec["Connectivity"] = "Wi-Fi 6E / 5G (รุ่น Cellular) / Bluetooth 5.3 / USB-C";
  } else if (cat === 'สมาร์ทวอทช์' || ml.indexOf('watch') !== -1) {
    spec["Display"] = "1.5\" Super AMOLED / Retina LTPO OLED (Sapphire Crystal)";
    spec["Processor"] = "Dual-Core / Penta-Core Wearable Processor";
    spec["RAM"] = "2GB RAM + 32GB/64GB Storage";
    spec["Rear Camera"] = "เซนเซอร์ BioActive / วัดหัวใจ ECG / SpO2 / อุณหภูมิผิว";
    spec["Front Camera"] = "ติดตามการนอนหลับ + วิเคราะห์องค์ประกอบร่างกาย (BIA)";
    spec["Battery"] = "ใช้งานสูงสุด 36 - 72 ชม. (รองรับแท่นชาร์จไร้สายแม่เหล็ก)";
    spec["OS"] = ml.indexOf('apple') !== -1 ? "watchOS 11" : "Wear OS Powered by Samsung";
    spec["Connectivity"] = "Bluetooth 5.3 / Wi-Fi / GPS Dual-Frequency / NFC / กันน้ำ 5ATM+IP68";
  } else if (cat === 'หูฟัง' || ml.indexOf('buds') !== -1 || ml.indexOf('airpods') !== -1) {
    spec["Display"] = "เคสชาร์จไร้สาย พร้อมไฟสถานะ LED แจ้งแบตเตอรี่";
    spec["Processor"] = ml.indexOf('airpods') !== -1 ? "Apple H2 Headphone Chip" : "ชิปประมวลผลเสียง Hi-Fi 24-bit + AI ANC";
    spec["RAM"] = "ระบบตัดเสียงรบกวน Active Noise Cancelling (ANC) อัจฉริยะ";
    spec["Rear Camera"] = "ไดรเวอร์เสียง 2-Way Dynamic + Planar Tweeter";
    spec["Front Camera"] = "ไมโครโฟน 6 ตัว พร้อม AI Voice Pickup ตัดเสียงลมขณะคุยสาย";
    spec["Battery"] = "ฟังต่อเนื่อง 6-8 ชม. (รวมเคสชาร์จสูงสุด 30 ชม.)";
    spec["OS"] = "รองรับทั้ง iOS / Android / Windows / macOS";
    spec["Connectivity"] = "Bluetooth 5.3 / Auto-Switch / Spatial Audio 360° / กันน้ำ IP57";
  }

  return spec;
}

function ensureProductSpecColumns_(ss) {
  try {
    const sheet = ss.getSheetByName("Products");
    if (!sheet) return;
    let lastCol = sheet.getLastColumn();
    if (lastCol < 1) return;
    let headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => h.toString().trim());
    const missingCols = PRODUCT_SPEC_COLS_.concat([PRODUCT_LAUNCH_COL_]).filter(col => headers.indexOf(col) === -1);
    let schemaChanged = false;

    if (missingCols.length > 0) {
      const startCol = lastCol + 1;
      sheet.getRange(1, startCol, 1, missingCols.length)
        .setValues([missingCols])
        .setFontWeight("bold")
        .setBackground("#4F46E5")
        .setFontColor("#FFFFFF");
      headers = headers.concat(missingCols);
      lastCol = headers.length;
      schemaChanged = true;
      // คอลัมน์ Launch Date เป็นข้อความ yyyy-MM-dd: ตั้ง format @ ทั้งคอลัมน์ กัน Sheets แปลงเป็น Date เอง
      if (missingCols.indexOf(PRODUCT_LAUNCH_COL_) !== -1 && sheet.getMaxRows() >= 2) {
        sheet.getRange(2, headers.indexOf(PRODUCT_LAUNCH_COL_) + 1, sheet.getMaxRows() - 1, 1).setNumberFormat('@');
      }
    }

    // ตรวจสอบแถวสินค้าที่มีอยู่ ถ้าคอลัมน์สเปคทั้ง 9 ช่องยังว่างเปล่าทั้งหมด (และไม่ใช่ของแถม) ให้เติมสเปคเริ่มต้นลงชีตทันที
    const lastRow = sheet.getLastRow();
    if (lastRow >= 2) {
      const allData = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
      const specColIndices = PRODUCT_SPEC_COLS_.map(col => headers.indexOf(col));
      const catIdx = headers.indexOf("Category");
      let rowsUpdated = false;

      for (let r = 0; r < allData.length; r++) {
        const row = allData[r];
        const cat = catIdx !== -1 ? (row[catIdx] || '').toString().trim() : '';
        if (cat === 'ของแถมแบรนด์' || cat === 'ของแถมช่องทาง') continue;

        const hasAnySpec = specColIndices.some(idx => idx !== -1 && row[idx] !== undefined && row[idx].toString().trim() !== '');
        if (!hasAnySpec) {
          const rowObj = {};
          headers.forEach((h, i) => { rowObj[h] = row[i]; });
          const defaultSpecs = inferDefaultProductSpecs_(rowObj);
          specColIndices.forEach((colIdx, sIdx) => {
            if (colIdx !== -1) {
              const colName = PRODUCT_SPEC_COLS_[sIdx];
              row[colIdx] = defaultSpecs[colName] || '';
            }
          });
          rowsUpdated = true;
        }
      }

      if (rowsUpdated) {
        skuAsText_(sheet, allData, 2, headers.indexOf('SKU'));
        sheet.getRange(2, 1, allData.length, lastCol).setValues(allData);
      }
      if (schemaChanged || rowsUpdated) {
        clearTableCache_("Products");
      }
    }
  } catch (e) {}
}

function buildAutoProductName_(model, color) {
  return [model, color].map(s => (s || '').toString().trim()).filter(Boolean).join(' ');
}

// พอร์ตมาจากโปรเจกต์ f8 (ฟีเจอร์ "เพิ่ม/แก้ไขสินค้าแบบหลาย SKU", 2026-09-19) — ปรับให้เข้ากับ f9:
// ผ่าน sanitizeSheetText_ ทุกฟิลด์ข้อความอิสระ (f8 ต้นทางยังไม่มีจุดนี้ ตามคอนเวนชัน SAVE_RECORD_FREE_TEXT_COLS_ ของ f9 เอง)
// และไม่แตะ Category options ของ f9 (6 หมวด รวม สมาร์ทวอทช์/หูฟัง ซึ่ง f8 ยังไม่มี) — ฟังก์ชันนี้ไม่ hardcode รายการหมวดหมู่อยู่แล้ว จึงใช้ได้ตรงๆ
function saveProductGroup_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");

    const shared = payload.shared || {};
    const model = (shared['Model'] || '').toString().trim();
    if (!model) throw new Error("กรุณาระบุ Model");

    const variantsIn = Array.isArray(payload.variants) ? payload.variants : [];
    if (variantsIn.length === 0) throw new Error("กรุณาเพิ่มอย่างน้อย 1 SKU");

    ensureProductSpecColumns_(ss);
    const sheet = ss.getSheetByName("Products");
    if (!sheet) throw new Error("ไม่พบชีต Products กรุณากด Auto Setup ก่อน");
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => h.toString().trim());
    const modelIdx = headers.indexOf('Model');
    const skuIdx = headers.indexOf('SKU');
    if (modelIdx === -1 || skuIdx === -1) throw new Error("โครงสร้างชีต Products ไม่ถูกต้อง (ไม่พบคอลัมน์ Model/SKU)");

    const data = sheet.getDataRange().getValues();

    // หา Model เดิม (ถ้ามี) — แถวแรกที่เจอใช้เป็นต้นแบบฟิลด์ร่วมตอน append
    let firstExistingRow = null;
    for (let i = 1; i < data.length; i++) {
      if ((data[i][modelIdx] || '').toString().trim() === model) { firstExistingRow = data[i]; break; }
    }
    const isAppend = !!firstExistingRow;

    let sharedForRows;
    if (isAppend) {
      // append เข้าสินค้าเดิม — ใช้ฟิลด์ร่วมจากแถวเดิมในชีตเสมอ (ผ่าน sanitize มาแล้วตอนสร้าง/แก้ไขครั้งก่อน ไม่ต้อง sanitize ซ้ำ) ไม่ใช้ค่าที่ client ส่งมา
      sharedForRows = {};
      headers.forEach((h, i) => { sharedForRows[h] = firstExistingRow[i]; });
    } else {
      sharedForRows = shared;
      sharedForRows['Model'] = model;
      const hasSubmittedSpecs = PRODUCT_SPEC_COLS_.some(col => (sharedForRows[col] || '').toString().trim() !== '');
      if (!hasSubmittedSpecs) {
        const autoSpecs = inferDefaultProductSpecs_(sharedForRows);
        PRODUCT_SPEC_COLS_.forEach(col => { sharedForRows[col] = autoSpecs[col] || ''; });
      }
      PRODUCT_GROUP_FREE_TEXT_FIELDS_.forEach(f => { sharedForRows[f] = sanitizeSheetText_((sharedForRows[f] || '').toString().trim()); });
    }

    // วันเปิดตัว: append เข้า Model เดิมคงค่าของแถวเดิม; สินค้าใหม่ใช้ค่าจากฟอร์ม ว่างให้ = วันนี้ (ขึ้นป้าย NEW อัตโนมัติ)
    if (isAppend) sharedForRows[PRODUCT_LAUNCH_COL_] = bannerDateStr_(sharedForRows[PRODUCT_LAUNCH_COL_]);
    else sharedForRows[PRODUCT_LAUNCH_COL_] = launchDateClean_(sharedForRows[PRODUCT_LAUNCH_COL_]) || todayThai_();

    // ราคาเป็นฟิลด์ร่วมของสินค้า (ทุก SKU ของสินค้าเดียวกันใช้ราคาเดียวกัน) — ตรวจครั้งเดียวจากค่าที่จะใช้จริง
    const sharedPrice = parseFloat(sharedForRows['Price']);
    if (isNaN(sharedPrice) || sharedPrice < 0) throw new Error("กรุณาระบุราคาให้ถูกต้อง");
    sharedForRows['Price'] = sharedPrice;
    // ความจุเป็นฟิลด์ร่วมของสินค้าเช่นเดียวกับราคา — ทุก SKU ของ Model เดียวกันใช้ความจุเดียวกัน มีแค่สีที่ต่างกันต่อแถว
    const sharedCapacity = (sharedForRows['Capacity'] || '').toString().trim();
    sharedForRows['Capacity'] = sharedCapacity;
    // ความจุเป็นฟิลด์บังคับ (owner request 2026-09-19); Marketing Model ว่าง = ใช้ Model (ลดช่องที่ต้องกรอก 2026-12-15)
    if (!(sharedForRows['Marketing Model'] || '').toString().trim()) sharedForRows['Marketing Model'] = sanitizeSheetText_(model);
    if (!sharedCapacity) throw new Error("กรุณาระบุความจุ");
    // สินค้าใหม่ต้องมีหมวดหมู่เสมอ — หมวดว่างทำให้สินค้าหายจากหน้าร้าน/รายงานที่กรองตามหมวด (append ใช้ค่าจากแถวเดิม ไม่บังคับ)
    if (!isAppend && !(sharedForRows['Category'] || '').toString().trim()) throw new Error("กรุณาเลือกหมวดหมู่สินค้า");

    // SKU เป็นรหัสหลักของทั้งชีต ต้องไม่ซ้ำทั้งกันเองในฟอร์มและกับ SKU ใดๆ ที่มีอยู่แล้วในระบบ (รวมถึง SKU เดิมของสินค้านี้เองตอน append)
    const existingSkus = {};
    for (let i = 1; i < data.length; i++) {
      const s = (data[i][skuIdx] || '').toString().trim();
      if (s) existingSkus[s] = true;
    }

    const seenSku = {};
    const newRows = variantsIn.map(v => {
      const sku = (v.sku || '').toString().trim();
      if (!sku) throw new Error("กรุณาระบุ SKU ให้ครบทุกแถว");
      if (seenSku[sku]) throw new Error("SKU ซ้ำกันในฟอร์ม: " + sku);
      if (existingSkus[sku]) throw new Error("SKU ซ้ำกับสินค้าอื่นที่มีอยู่แล้วในระบบ: " + sku);
      seenSku[sku] = true;

      const stock = parseInt(v.stock, 10);
      if (!Number.isInteger(stock) || stock < 0) throw new Error("สต๊อกของ SKU " + sku + " ไม่ถูกต้อง");

      const color = sanitizeSheetText_((v.color || '').toString().trim());
      const rowObj = Object.assign({}, sharedForRows, {
        'SKU': sku,
        'Color': color,
        'Stock': stock,
        'Product Name': sanitizeSheetText_(buildAutoProductName_(model, color))
      });
      // รูปเฉพาะ SKU นี้ (ถ้ามี) แทนที่รูปเริ่มต้นของสินค้าเฉพาะแถวนี้แถวเดียว
      const perSkuImage = (v.image || '').toString().trim();
      if (perSkuImage) rowObj['Image URL'] = sanitizeSheetText_(perSkuImage);
      return headers.map(h => rowObj[h] !== undefined ? rowObj[h] : '');
    });

    writeProductRows_(sheet, headers, newRows);
    clearTableCache_("Products");
    logAudit_(secureUser.Username, isAppend ? "INSERT_PRODUCT_SKUS" : "INSERT_PRODUCT_GROUP",
      (isAppend ? "Added " + newRows.length + " SKU(s) to existing product: " : "Created product: ") + model + " (" + newRows.length + " SKUs)");

    return { status: 'success', model: model, skuCount: newRows.length, appended: isAppend };
  } catch(e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// แก้ไขสินค้าเดิมทั้งกลุ่ม (ทุก SKU ของ Model เดียวกัน) ในคำขอเดียว — คู่กับ saveProductGroup_ ด้านบน
// ลบแถวเดิมทั้งหมดของ originalModel แล้วเขียนชุด SKU ใหม่ทั้งหมดแทน (เพิ่ม/ลบ/แก้ SKU ได้อิสระในหน้าเดียว)
// ห้ามเปลี่ยนชื่อ Model ผ่านฟังก์ชันนี้ (ฟอร์มฝั่ง client ล็อกฟิลด์ Model ไว้แล้ว แต่ตรวจซ้ำฝั่ง server) — กัน SKU เดิมหลุดกลุ่ม/ชนกับ Model อื่นโดยไม่ตั้งใจ
function updateProductGroup_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");

    const originalModel = (payload.originalModel || '').toString().trim();
    if (!originalModel) throw new Error("ไม่พบ Model ที่จะแก้ไข");

    const shared = payload.shared || {};
    // เทียบ Model ที่ client ส่งมากับของเดิมก่อน sanitize เสมอ (ฟอร์มฝั่ง client ล็อกฟิลด์นี้ไว้ ค่าที่ส่งมาควรตรงเป๊ะกับของเดิม) — sanitize อาจเติม ' นำหน้าทำให้เทียบตรงๆ ผิดพลาดได้
    const submittedModel = (shared['Model'] || '').toString().trim();
    if (submittedModel && submittedModel !== originalModel) throw new Error("ไม่สามารถเปลี่ยนชื่อ Model ผ่านฟอร์มแก้ไขนี้ได้");

    const hasSubmittedSpecsUpd = PRODUCT_SPEC_COLS_.some(col => (shared[col] || '').toString().trim() !== '');
    if (!hasSubmittedSpecsUpd) {
      const autoSpecsUpd = inferDefaultProductSpecs_(Object.assign({}, shared, { 'Model': originalModel }));
      PRODUCT_SPEC_COLS_.forEach(col => { shared[col] = autoSpecsUpd[col] || ''; });
    }
    PRODUCT_GROUP_FREE_TEXT_FIELDS_.forEach(f => { shared[f] = sanitizeSheetText_((shared[f] || '').toString().trim()); });

    const variantsIn = Array.isArray(payload.variants) ? payload.variants : [];
    if (variantsIn.length === 0) throw new Error("กรุณาเหลืออย่างน้อย 1 SKU (ถ้าต้องการลบสินค้าทั้งหมด กรุณาลบทีละแถวจากตารางแทน)");

    // ราคาเป็นฟิลด์ร่วมของสินค้า (ทุก SKU ใช้ราคาเดียวกัน) — ตรวจครั้งเดียวจากค่าที่ client ส่งมา
    const sharedPrice = parseFloat(shared['Price']);
    if (isNaN(sharedPrice) || sharedPrice < 0) throw new Error("กรุณาระบุราคาให้ถูกต้อง");
    shared['Price'] = sharedPrice;
    // ความจุเป็นฟิลด์ร่วมของสินค้าเช่นเดียวกับราคา — ทุก SKU ของ Model เดียวกันใช้ความจุเดียวกัน มีแค่สีที่ต่างกันต่อแถว
    const sharedCapacity = (shared['Capacity'] || '').toString().trim();
    shared['Capacity'] = sharedCapacity;
    // ความจุเป็นฟิลด์บังคับ (owner request 2026-09-19); Marketing Model ว่าง = ใช้ Model (ลดช่องที่ต้องกรอก 2026-12-15)
    if (!(shared['Marketing Model'] || '').toString().trim()) shared['Marketing Model'] = sanitizeSheetText_(originalModel);
    if (!sharedCapacity) throw new Error("กรุณาระบุความจุ");
    // ห้ามบันทึกหมวดหมู่ว่างทับของเดิม — เคยเกิดเมื่อฟอร์มไม่มีตัวเลือกของหมวดนั้น (เช่น แท็บเล็ต) แล้ว select ส่งค่าว่างมา
    if (!(shared['Category'] || '').toString().trim()) throw new Error("กรุณาเลือกหมวดหมู่สินค้า");

    ensureProductSpecColumns_(ss);
    const sheet = ss.getSheetByName("Products");
    if (!sheet) throw new Error("ไม่พบชีต Products");
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => h.toString().trim());
    const modelIdx = headers.indexOf('Model');
    const skuIdx = headers.indexOf('SKU');
    if (modelIdx === -1 || skuIdx === -1) throw new Error("โครงสร้างชีต Products ไม่ถูกต้อง (ไม่พบคอลัมน์ Model/SKU)");

    const data = sheet.getDataRange().getValues();
    const hasExisting = data.some((row, i) => i > 0 && (row[modelIdx] || '').toString().trim() === originalModel);
    if (!hasExisting) throw new Error("ไม่พบสินค้า Model \"" + originalModel + "\" ในระบบ (อาจถูกลบไปแล้ว กรุณารีเฟรชหน้า)");

    // วันเปิดตัว: ฟอร์มส่งมา = ใช้ค่านั้น (ว่างได้ = ไม่ใช่สินค้าใหม่); ไม่ได้ส่งคีย์นี้มา (client เก่า) = คงค่าเดิมของสินค้า ไม่ให้ถูกล้าง
    if (Object.prototype.hasOwnProperty.call(shared, PRODUCT_LAUNCH_COL_)) {
      shared[PRODUCT_LAUNCH_COL_] = launchDateClean_(shared[PRODUCT_LAUNCH_COL_]);
    } else {
      const ldIdx0 = headers.indexOf(PRODUCT_LAUNCH_COL_);
      const firstRow0 = data.find((row, i) => i > 0 && (row[modelIdx] || '').toString().trim() === originalModel);
      shared[PRODUCT_LAUNCH_COL_] = (ldIdx0 !== -1 && firstRow0) ? bannerDateStr_(firstRow0[ldIdx0]) : '';
    }

    // SKU ต้องไม่ซ้ำกับสินค้า "อื่น" ที่ไม่ใช่กลุ่มที่กำลังแก้ไข — แถวเดิมของกลุ่มนี้กำลังจะถูกลบแล้วเขียนใหม่อยู่แล้ว จึงชนกันเองไม่ได้ (อนุญาตให้คง SKU เดิมไว้ได้ตามปกติ)
    const otherSkus = {};
    for (let i = 1; i < data.length; i++) {
      if ((data[i][modelIdx] || '').toString().trim() === originalModel) continue;
      const s = (data[i][skuIdx] || '').toString().trim();
      if (s) otherSkus[s] = true;
    }

    const seenSku = {};
    const newRows = variantsIn.map(v => {
      const sku = (v.sku || '').toString().trim();
      if (!sku) throw new Error("กรุณาระบุ SKU ให้ครบทุกแถว");
      if (seenSku[sku]) throw new Error("SKU ซ้ำกันในฟอร์ม: " + sku);
      if (otherSkus[sku]) throw new Error("SKU ซ้ำกับสินค้าอื่นที่มีอยู่แล้วในระบบ: " + sku);
      seenSku[sku] = true;

      const stock = parseInt(v.stock, 10);
      if (!Number.isInteger(stock) || stock < 0) throw new Error("สต๊อกของ SKU " + sku + " ไม่ถูกต้อง");

      const color = sanitizeSheetText_((v.color || '').toString().trim());
      const rowObj = Object.assign({}, shared, {
        'Model': originalModel,
        'SKU': sku,
        'Color': color,
        'Stock': stock,
        'Product Name': sanitizeSheetText_(buildAutoProductName_(originalModel, color))
      });
      const perSkuImage = (v.image || '').toString().trim();
      if (perSkuImage) rowObj['Image URL'] = sanitizeSheetText_(perSkuImage);
      return headers.map(h => rowObj[h] !== undefined ? rowObj[h] : '');
    });

    // ลบแถวเดิมทั้งหมดของ Model นี้ (ไล่จากล่างขึ้นบนกันเลขแถวเลื่อน) แล้วเขียนแถวใหม่ทั้งหมดแทน
    for (let i = data.length - 1; i >= 1; i--) {
      if ((data[i][modelIdx] || '').toString().trim() === originalModel) sheet.deleteRow(i + 1);
    }
    writeProductRows_(sheet, headers, newRows);
    clearTableCache_("Products");
    logAudit_(secureUser.Username, "UPDATE_PRODUCT_GROUP", "Updated product: " + originalModel + " (" + newRows.length + " SKUs)");

    return { status: 'success', model: originalModel, skuCount: newRows.length };
  } catch(e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// 6. ระบบแก้ไขราคา/ราคาเดิม/สต๊อกแบบกลุ่มด่วน (Bulk Quick Price & Stock Editor สำหรับ Admin)
function bulkUpdateProducts_(payload, secureUser, ss) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (secureUser.Role !== 'Admin') throw new Error("Permission Denied: Admin only");
    const updates = Array.isArray(payload && payload.updates) ? payload.updates : [];
    if (updates.length === 0) throw new Error("ไม่มีรายการที่เปลี่ยนแปลง");

    ensureProductSpecColumns_(ss);
    const sheet = ss.getSheetByName("Products");
    if (!sheet) throw new Error("ไม่พบชีต Products");
    const data = sheet.getDataRange().getValues();
    if (data.length <= 1) throw new Error("ไม่มีข้อมูลสินค้าในชีต");
    const headers = data[0].map(h => h.toString().trim());
    const skuIdx = headers.indexOf("SKU");
    const priceIdx = headers.indexOf("Price");
    const origPriceIdx = headers.indexOf("Original Price");
    const stockIdx = headers.indexOf("Stock");
    const statusIdx = headers.indexOf("Status");

    // หน้า "แก้ไขราคา/สต๊อกด่วน" ส่งคีย์แบบ SKU/Price/'Original Price'/'Stock Qty'/Status ส่วน API เดิมใช้ sku/price/originalPrice/stock/status — รับทั้งสองแบบ
    // (เดิมอ่านได้แค่แบบหลัง ทำให้หน้าจอบันทึกแล้วไม่มีอะไรเปลี่ยนแต่ขึ้นว่าสำเร็จ)
    const pick = (u, names) => { for (let k = 0; k < names.length; k++) { if (u[names[k]] !== undefined) return u[names[k]]; } return undefined; };
    const updMap = {};
    updates.forEach(raw => {
      if (!raw || typeof raw !== 'object') return;
      const s = (pick(raw, ['sku', 'SKU']) || '').toString().trim();
      if (s) updMap[s] = { sku: s, price: pick(raw, ['price', 'Price']), originalPrice: pick(raw, ['originalPrice', 'Original Price']), stock: pick(raw, ['stock', 'Stock', 'Stock Qty']), stockAdd: pick(raw, ['stockAdd', 'Stock Add']), status: pick(raw, ['status', 'Status']) };
    });

    let updatedCount = 0;
    for (let i = 1; i < data.length; i++) {
      const sku = (data[i][skuIdx] || '').toString().trim();
      const u = updMap[sku];
      if (!u) continue;
      if (priceIdx > -1 && u.price !== undefined && u.price !== '') {
        const p = parseFloat(u.price);
        if (!isNaN(p) && p >= 0) data[i][priceIdx] = p;
      }
      if (origPriceIdx > -1 && u.originalPrice !== undefined) {
        if (u.originalPrice === '' || u.originalPrice === null) data[i][origPriceIdx] = '';
        else {
          const op = parseFloat(u.originalPrice);
          if (!isNaN(op) && op >= 0) data[i][origPriceIdx] = op;
        }
      }
      // เพิ่ม/ลดสต๊อกแบบบวกกับค่าจริงในชีตตอนบันทึก (อยู่ใต้ lock) — ไม่ทับด้วยตัวเลขที่ค้างบนหน้าจอ ผลลัพธ์ไม่ต่ำกว่า 0
      if (stockIdx > -1 && u.stockAdd !== undefined && u.stockAdd !== '' && u.stockAdd !== null) {
        const add = parseInt(u.stockAdd, 10);
        if (Number.isInteger(add) && add !== 0) data[i][stockIdx] = Math.max(0, (parseInt(data[i][stockIdx], 10) || 0) + add);
      }
      if (stockIdx > -1 && u.stock !== undefined && u.stock !== '') {
        const st = parseInt(u.stock, 10);
        if (Number.isInteger(st) && st >= 0) data[i][stockIdx] = st;
      }
      if (statusIdx > -1 && (u.status === 'เปิด' || u.status === 'ปิด')) {
        data[i][statusIdx] = u.status;
      }
      updatedCount++;
    }

    if (updatedCount > 0) {
      const outData = data.slice(1);
      skuAsText_(sheet, outData, 2, headers.indexOf('SKU'));
      sheet.getRange(2, 1, outData.length, headers.length).setValues(outData);
      clearTableCache_("Products");
      logAudit_(secureUser.Username, "BULK_UPDATE_PRODUCTS", "Updated " + updatedCount + " SKU(s)");
    }
    return { status: 'success', updatedCount: updatedCount };
  } catch (e) {
    return { status: 'error', message: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// ===== ยอดนิยม (ชั้น "ยอดนิยมตอนนี้" บนหน้าร้าน): รุ่น (Model) ที่ถูกจองมากสุด =====
// ส่งให้ทุก role เห็นเฉพาะ "ชื่อรุ่นเรียงตามอันดับ" — ไม่มีตัวเลขยอด/สาขา/ข้อมูลลูกค้าเลย (ผลรวมทุกสาขา แต่ไม่รั่วรายละเอียดข้ามสาขา)
// ช่วงเวลาไล่ขยาย 7 → 30 → 365 วัน จนมีอย่างน้อย POPULAR_MIN_MODELS_ รุ่น (ช่วงแคมเปญเงียบๆ ยังมีอันดับให้โชว์); cache 30 นาทีกันอ่านชีต Orders ทุกครั้งที่โหลดหน้า
var POPULAR_CACHE_KEY_ = 'POPULAR_MODELS_V1';
var POPULAR_TOP_N_ = 8;
var POPULAR_MIN_MODELS_ = 4;
var POPULAR_WINDOWS_DAYS_ = [7, 30, 365];

function getPopularModels_(ss, now) {
  const cache = CacheService.getScriptCache();
  try { const hit = cache.get(POPULAR_CACHE_KEY_); if (hit) return JSON.parse(hit); } catch (e) {}
  let result = [];
  try {
    const sheet = ss.getSheetByName("Orders");
    if (sheet && sheet.getLastRow() >= 2) {
      const lastCol = sheet.getLastColumn();
      const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => h.toString().trim());
      const skuI = headers.indexOf("SKU"), qtyI = headers.indexOf("Qty"), tsI = headers.indexOf("Timestamp"), stI = headers.indexOf("Order Status");
      if (skuI > -1 && tsI > -1) {
        // SKU -> Model เฉพาะสินค้าขายปกติที่เปิดอยู่ (ของแถม/ส่วนลด/รุ่นที่ไม่มี Model ไม่นับ — หน้าร้านไม่แสดงเป็นการ์ดอยู่แล้ว)
        const modelOfSku = {};
        getTableDataAsJson_(ss.getSheetByName("Products")).forEach(p => {
          const model = (p.Model || '').toString().trim();
          if (!model || model === '-') return;
          if ((p.Category || '').toString().includes('ของแถม')) return;
          if ((p.Status || '').toString().trim() !== 'เปิด') return;
          modelOfSku[(p.SKU || '').toString().trim()] = model;
        });
        const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues();
        const nowMs = (now || new Date()).getTime();
        const events = [];
        rows.forEach(r => {
          const sku = (r[skuI] || '').toString().trim();
          const model = modelOfSku[sku];
          if (!model) return;
          if (stI > -1 && (r[stI] || '').toString().trim() === 'Cancelled') return;
          const t = new Date(r[tsI]).getTime();
          if (isNaN(t)) return;
          const q = qtyI > -1 ? (parseInt(r[qtyI], 10) || 1) : 1;
          events.push({ model: model, t: t, q: q > 0 ? q : 1 });
        });
        for (let w = 0; w < POPULAR_WINDOWS_DAYS_.length; w++) {
          const since = nowMs - POPULAR_WINDOWS_DAYS_[w] * 86400000;
          const tally = {};
          events.forEach(e => { if (e.t >= since && e.t <= nowMs + 86400000) tally[e.model] = (tally[e.model] || 0) + e.q; });
          const ranked = Object.keys(tally).sort((a, b) => (tally[b] - tally[a]) || (a < b ? -1 : a > b ? 1 : 0));
          if (ranked.length >= POPULAR_MIN_MODELS_ || w === POPULAR_WINDOWS_DAYS_.length - 1) { result = ranked.slice(0, POPULAR_TOP_N_); break; }
        }
      }
    }
  } catch (e) { result = []; }
  try { cache.put(POPULAR_CACHE_KEY_, JSON.stringify(result), 1800); } catch (e) {}
  return result;
}
