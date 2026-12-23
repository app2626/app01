// ===== รูปภาพใน Google Drive: อัปโหลด และลบรูปค้าง =====

// ทำให้ไฟล์เปิดผ่านลิงก์ได้ (อย่างน้อย VIEW): ลองตั้ง ANYONE_WITH_LINK/VIEW ตรง ๆ ก่อน
// ถ้าโฟลเดอร์ปลายทางถูกแชร์ลิงก์แบบกว้างกว่าอยู่แล้ว (เช่น ANYONE_WITH_LINK/EDIT) ไฟล์ใหม่จะสืบทอดสิทธิ์นั้นมา
// และการ setSharing เป็น VIEW = การ "ลดสิทธิ์ inherited" ซึ่ง Drive ปฏิเสธด้วย Exception
// "ไม่ได้รับอนุญาตให้เข้าถึง: DriveApp" ที่ชวนเข้าใจผิด ทั้งที่ไฟล์เข้าถึงผ่านลิงก์ได้แล้ว
// (root cause ของบั๊ก 2026-07-08 กับโฟลเดอร์ "รูปสินค้า") — จึงเช็คสิทธิ์ effective แทนการเชื่อ error
function ensureLinkViewable_(file) {
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return true;
  } catch (e) {
    try {
      const acc = file.getSharingAccess();
      return (acc === DriveApp.Access.ANYONE_WITH_LINK || acc === DriveApp.Access.ANYONE) &&
             file.getSharingPermission() !== DriveApp.Permission.NONE;
    } catch (e2) {
      return false;
    }
  }
}

// ชนิดรูปที่อัปโหลดได้ (ไม่มี svg — svg ใส่สคริปต์ได้) และนามสกุลที่จะใช้ตั้งชื่อไฟล์
var UPLOAD_IMAGE_TYPES_ = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };

function imageBytesMatch_(bytes, mimeType) {
  if (!bytes || bytes.length < 12) return false;
  const b = i => (bytes[i] < 0 ? bytes[i] + 256 : bytes[i]);
  const is = (at, arr) => arr.every((v, k) => b(at + k) === v);
  if (mimeType === 'image/jpeg') return is(0, [0xFF, 0xD8, 0xFF]);
  if (mimeType === 'image/png') return is(0, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  if (mimeType === 'image/gif') return is(0, [0x47, 0x49, 0x46, 0x38]);
  if (mimeType === 'image/webp') return is(0, [0x52, 0x49, 0x46, 0x46]) && is(8, [0x57, 0x45, 0x42, 0x50]);
  return false;
}

function uploadImage_(payload, secureUser, ss) {
  if (secureUser.Role !== 'Admin') throw new Error("ไม่มีสิทธิ์อัปโหลดรูป (Admin only)");

  let mimeType = (payload.mimeType || '').toString().trim().toLowerCase();
  if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
  if (!Object.prototype.hasOwnProperty.call(UPLOAD_IMAGE_TYPES_, mimeType)) throw new Error("ไฟล์ต้องเป็นรูปภาพ jpg, png, webp หรือ gif เท่านั้น");

  const base64Data = (payload.base64Data || '').toString();
  if (!base64Data) throw new Error("ไม่พบข้อมูลไฟล์รูป");
  const approxBytes = Math.floor(base64Data.length * 3 / 4);
  if (approxBytes > 5 * 1024 * 1024) throw new Error("ไฟล์รูปใหญ่เกินไป (จำกัดไม่เกิน 5MB ต่อไฟล์)");

  const rawName = (payload.fileName || 'image').toString();
  const dotIdx = rawName.lastIndexOf('.');
  const baseName = (dotIdx > 0 ? rawName.slice(0, dotIdx) : rawName).replace(/[^a-zA-Z0-9._-]/g, '_');
  // นามสกุลไฟล์มาจากชนิดที่ตรวจแล้ว ไม่ใช่จากชื่อที่หน้าเว็บส่งมา (กันชื่อ .svg / .html)
  const fileName = (baseName || 'image').slice(0, 80) + '_' + new Date().getTime() + UPLOAD_IMAGE_TYPES_[mimeType];
  // เนื้อไฟล์ต้องเป็นรูปชนิดนั้นจริง (ดูไบต์ต้นไฟล์) — ตรวจก่อนแตะ Drive
  let imageBytes;
  try { imageBytes = Utilities.base64Decode(base64Data); } catch (decErr) { throw new Error("ข้อมูลไฟล์รูปไม่ถูกต้อง"); }
  if (!imageBytesMatch_(imageBytes, mimeType)) throw new Error("เนื้อไฟล์ไม่ใช่รูปภาพชนิด " + UPLOAD_IMAGE_TYPES_[mimeType].slice(1) + " (ไฟล์เสียหาย หรือชนิดไฟล์ไม่ตรง)");

  const settings = getKeyValueSettings_(ss);
  const driveFolderId = (settings.DriveFolderId || '').toString().trim();
  let folder;
  if (driveFolderId) {
    try {
      folder = DriveApp.getFolderById(driveFolderId);
    } catch (e) {
      throw new Error("Drive Folder ID ที่ตั้งค่าไว้ไม่ถูกต้อง หรือบัญชีนี้ไม่มีสิทธิ์เข้าถึงโฟลเดอร์ (ตรวจที่ ตั้งค่าระบบ → ฐานข้อมูล)");
    }
  } else {
    const folders = DriveApp.getFoldersByName("MPOS Product Images");
    folder = folders.hasNext() ? folders.next() : DriveApp.createFolder("MPOS Product Images");
  }

  const blob = Utilities.newBlob(imageBytes, mimeType, fileName);
  const file = folder.createFile(blob);

  // Drive มีดีเลย์สั้น ๆ หลังสร้างไฟล์ก่อนที่การเปลี่ยนสิทธิ์แชร์จะสำเร็จ (eventual consistency) — ลองซ้ำ 1 ครั้งกันพลาด
  let sharingOk = false;
  for (let attempt = 0; attempt < 2 && !sharingOk; attempt++) {
    if (attempt > 0) Utilities.sleep(800);
    sharingOk = ensureLinkViewable_(file);
  }
  if (!sharingOk) {
    // ลบไฟล์ทิ้งแทนที่จะปล่อยให้ค้างอยู่ด้วยสิทธิ์แชร์ที่ไม่ปลอดภัย/ไม่รู้สถานะ — ให้ Admin อัปโหลดใหม่แทน
    try { file.setTrashed(true); } catch (e2) {}
    throw new Error("อัปโหลดรูปสำเร็จแต่ตั้งค่าการแชร์ลิงก์ไม่สำเร็จ กรุณาลองอัปโหลดใหม่อีกครั้ง");
  }

  logAudit_(secureUser.Username, "UPLOAD_IMAGE", "Uploaded image: " + fileName);

  return { status: 'success', url: 'https://drive.google.com/uc?export=view&id=' + file.getId() };
}

function cleanupImages_(secureUser, ss) {
  if (!secureUser || secureUser.Role !== 'Admin') return { status: 'error', message: 'Permission Denied: Admin only' };
  const refSet = {};
  const re = /\/api\/images\/([A-Za-z0-9_-]+)/g;
  ['Products', 'UI_Banners', 'News', 'Settings'].forEach(name => {
    const sh = ss.getSheetByName(name);
    if (!sh || sh.getLastRow() < 1 || sh.getLastColumn() < 1) return;
    const vals = sh.getDataRange().getDisplayValues();
    for (let r = 0; r < vals.length; r++) {
      for (let c = 0; c < vals[r].length; c++) {
        const s = String(vals[r][c] || '');
        if (s.indexOf('/api/images/') === -1) continue;
        let m;
        re.lastIndex = 0;
        while ((m = re.exec(s)) !== null) refSet[m[1]] = true;
      }
    }
  });
  const referencedIds = Object.keys(refSet);
  logAudit_(secureUser.Username, "CLEANUP_IMAGES", "Scanned image references (" + referencedIds.length + " in use)");
  return { status: 'success', referencedIds: referencedIds, deleted: 0 };
}
