/** รูปเมนู: เก็บใน Google Drive ของเจ้าของร้าน สิทธิ์ drive.file เห็นเฉพาะไฟล์ที่แอปนี้สร้าง */
var Images = (function () {
  var MAX = 1000000; // ความยาว base64 หน้าเว็บย่อรูปก่อนส่งแล้ว ปกติไม่เกิน 300,000

  function folder() {
    var props = PropertiesService.getScriptProperties(), id = props.getProperty('IMAGE_FOLDER');
    if (id) {
      try { if (!Drive.Files.get(id, { fields: 'id,trashed' }).trashed) return id; } catch (e) { id = null; }
    }
    id = Drive.Files.create({ name: 'รูปเมนูร้านอาหาร', mimeType: 'application/vnd.google-apps.folder' }, null, { fields: 'id' }).id;
    props.setProperty('IMAGE_FOLDER', id);
    return id;
  }

  /** คืน null ถ้าไม่ใช่ JPEG จริง ไม่เชื่อชนิดไฟล์ที่หน้าเว็บบอก */
  function decode(data) {
    if (typeof data !== 'string' || data.length > MAX || !/^[A-Za-z0-9+\/]+={0,2}$/.test(data)) return null;
    var b;
    try { b = Utilities.base64Decode(data); } catch (e) { return null; }
    var n = b.length, at = function (i) { return b[i] & 255; };
    return n > 100 && at(0) === 255 && at(1) === 216 && at(2) === 255 && at(n - 2) === 255 && at(n - 1) === 217 ? b : null;
  }

  function save(bytes, name) {
    var file = Drive.Files.create({ name: name + '.jpg', parents: [folder()] }, Utilities.newBlob(bytes, 'image/jpeg', name + '.jpg'), { fields: 'id' });
    Drive.Permissions.create({ role: 'reader', type: 'anyone' }, file.id);
    return 'https://lh3.googleusercontent.com/d/' + file.id + '=w800';
  }

  return { folder: folder, decode: decode, save: save };
})();
