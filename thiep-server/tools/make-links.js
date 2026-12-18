// Tạo link mời riêng cho từng khách từ guests.csv
// Dùng:  node tools/make-links.js https://thiep.congty.vn
// Kết quả:
//   data/guests.json        mã riêng của từng khách (server đọc file này)
//   out/links.csv           Họ tên, Email, Link  -> dùng để trộn thư (mail merge)
//   out/emails/*.html       email đã điền sẵn tên và link cho từng người
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const base = (process.argv[2] || process.env.BASE_URL || '').replace(/\/+$/, '');
if (!/^https?:\/\//.test(base)) {
  console.error('Cần địa chỉ web của thiệp, ví dụ:\n  node tools/make-links.js https://thiep.congty.vn');
  process.exit(1);
}

function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.map(r => r.map(v => v.trim())).filter(r => r.some(Boolean));
}
const csvCell = v => '"' + String(v).replace(/"/g, '""') + '"';
const escHtml = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'khach';

const csvFile = path.join(ROOT, 'guests.csv');
const rows = parseCSV(fs.readFileSync(csvFile, 'utf8'));
const header = rows.shift().map(h => h.toLowerCase());
const iName = header.findIndex(h => /tên|ten|name/.test(h));
const iMail = header.findIndex(h => /mail/.test(h));
if (iName < 0) { console.error('guests.csv cần cột "Họ tên".'); process.exit(1); }

fs.mkdirSync(DATA, {recursive: true});
const gFile = path.join(DATA, 'guests.json');
const old = fs.existsSync(gFile) ? JSON.parse(fs.readFileSync(gFile, 'utf8')) : {};
// giữ nguyên mã cũ cho khách đã có (theo email, hoặc theo tên nếu không có email)
const keyOf = g => (g.email || '').toLowerCase() || 'name:' + g.name.toLowerCase();
const byKey = new Map(Object.entries(old).map(([t, g]) => [keyOf(g), t]));

const guests = {}, out = [];
for (const r of rows) {
  const name = r[iName]; if (!name) continue;
  const email = iMail >= 0 ? (r[iMail] || '') : '';
  const g = {name, email};
  let t = byKey.get(keyOf(g));
  if (!t || guests[t]) t = crypto.randomBytes(9).toString('base64url');
  guests[t] = g;
  out.push({...g, link: `${base}/?g=${t}`});
}
fs.writeFileSync(gFile, JSON.stringify(guests, null, 2));

const OUT = path.join(ROOT, 'out');
fs.rmSync(path.join(OUT, 'emails'), {recursive: true, force: true});
fs.mkdirSync(path.join(OUT, 'emails'), {recursive: true});
fs.writeFileSync(path.join(OUT, 'links.csv'), '﻿' + ['Họ tên', 'Email', 'Link'].map(csvCell).join(',') + '\n' +
  out.map(g => [g.name, g.email, g.link].map(csvCell).join(',')).join('\n') + '\n');

const tpl = fs.readFileSync(path.join(__dirname, 'email-template.html'), 'utf8');
out.forEach((g, i) => {
  const html = tpl.replace(/{{TEN}}/g, escHtml(g.name)).replace(/{{LINK}}/g, escHtml(g.link)).replace(/{{BASE_URL}}/g, escHtml(base));
  fs.writeFileSync(path.join(OUT, 'emails', `${String(i + 1).padStart(3, '0')}-${slug(g.name)}.html`), html);
});

const removed = Object.keys(old).filter(t => !guests[t]).length;
console.log(`Đã tạo ${out.length} link mời${removed ? `, bỏ ${removed} khách không còn trong guests.csv` : ''}.`);
console.log(`- ${path.relative(ROOT, path.join(OUT, 'links.csv'))}  (Họ tên, Email, Link để trộn thư)`);
console.log(`- ${path.relative(ROOT, path.join(OUT, 'emails'))}/  (email đã điền sẵn cho từng người)`);
console.log(`- ${path.relative(ROOT, gFile)}  (chép file này lên server cùng thư mục data/)`);
