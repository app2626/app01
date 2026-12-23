// Apps Script ตัดคอมเมนต์ใน <script> ตอนเสิร์ฟโดยไม่สนว่าอยู่ในสตริงหรือไม่ ถ้าหลุดไปหน้าเว็บจะขาวทั้งหน้า
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('vm');
const { render } = require('../dev/gas-fake');
for (const page of ['Customer', 'Staff']) {
  test(page + ': สคริปต์ถูกต้องและรอดจากการตัดคอมเมนต์ของ Apps Script', () => {
    const out = render(page, { token: 'x' });
    assert.ok(!out.includes('<?'));
    const scripts = [...out.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
    assert.equal(scripts.length, (out.match(/<script/g) || []).length);
    for (const js of scripts) {
      new vm.Script(js);
      assert.ok(!js.includes('//'), 'ห้ามมี // ในสคริปต์');
      const bare = js.replace(/^\s*\/\*.*\*\/\s*$/gm, '');
      assert.ok(!bare.includes('/*') && !bare.includes('*/'), 'คอมเมนต์ต้องอยู่บรรทัดของตัวเอง');
      new vm.Script(bare);
    }
  });
}
