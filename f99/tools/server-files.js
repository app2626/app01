// รายชื่อไฟล์โค้ดฝั่ง server (src/*.js) — ใช้ร่วมกันโดย tests/gasmock.js, tests/server.test.js และ cloudflare/build.js
// ไฟล์ใหม่ใน src/ ถูกรวมให้เอง; ลำดับไม่มีผล (มีเทสต์โหลดสลับลำดับ เพราะ GAS ไม่รับประกันลำดับ)
const fs = require('fs'), path = require('path');
const SRC = path.join(__dirname, '..', 'src');
module.exports = () => fs.readdirSync(SRC).filter(f => f.endsWith('.js')).sort().map(f => ({ name: f, code: fs.readFileSync(path.join(SRC, f), 'utf8') }));
