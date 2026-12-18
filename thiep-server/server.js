// Thiệp Year End Party — server tự chạy, không cần thư viện ngoài (Node 18+).
// - Phục vụ thiệp trong ./public
// - Lưu xác nhận tham dự vào ./data/rsvp.json
// - Ban tổ chức xem danh sách tại /#danh-sach bằng mã quản trị (ADMIN_KEY)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const PORT = +process.env.PORT || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const BASE_URL = (process.env.BASE_URL || '').replace(/\/+$/, '');
// Cho phép người không có link riêng tự nhập tên để xác nhận (mặc định: có)
const ALLOW_OPEN = process.env.ALLOW_OPEN !== '0';

fs.mkdirSync(DATA, {recursive: true});

/* ---------- Mã quản trị ---------- */
let ADMIN_KEY = process.env.ADMIN_KEY;
const keyFile = path.join(DATA, 'admin-key.txt');
if (!ADMIN_KEY) {
  if (fs.existsSync(keyFile)) ADMIN_KEY = fs.readFileSync(keyFile, 'utf8').trim();
  else { ADMIN_KEY = crypto.randomBytes(9).toString('base64url'); fs.writeFileSync(keyFile, ADMIN_KEY + '\n', {mode: 0o600}); }
}

/* ---------- Lưu trữ JSON đơn giản ---------- */
function readJSON(name, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8')); } catch { return fallback; }
}
function writeJSON(name, obj) {
  const f = path.join(DATA, name), tmp = f + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, f);
}
// guests.json: { token: {name, email} }  (do tools/make-links.js tạo)
// rsvp.json:   { id: {name, go, at, token?} }
const guests = () => readJSON('guests.json', {});
let rsvp = readJSON('rsvp.json', {});

/* ---------- Tiện ích HTTP ---------- */
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4', '.woff2': 'font/woff2'};
const COMPRESS = /^(text\/|application\/json|image\/svg)/;

function send(req, res, code, body, type, extra = {}) {
  const headers = {'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', ...extra};
  if (typeof body === 'string') body = Buffer.from(body);
  if (body.length > 1024 && COMPRESS.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    body = zlib.gzipSync(body); headers['Content-Encoding'] = 'gzip'; headers['Vary'] = 'Accept-Encoding';
  }
  headers['Content-Length'] = body.length;
  res.writeHead(code, headers); res.end(req.method === 'HEAD' ? undefined : body);
}
const json = (req, res, code, obj) => send(req, res, code, JSON.stringify(obj), TYPES['.json'], {'Cache-Control': 'no-store'});

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 4096) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
const baseUrl = req => BASE_URL || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers['x-forwarded-host'] || req.headers.host}`;
const okToken = t => typeof t === 'string' && /^[A-Za-z0-9_-]{6,40}$/.test(t);
const cleanName = n => String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 80);

// chống spam đơn giản: tối đa 30 lần ghi / 10 phút / IP
const hits = new Map();
function limited(req) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now(), arr = (hits.get(ip) || []).filter(t => now - t < 600000);
  arr.push(now); hits.set(ip, arr);
  return arr.length > 30;
}
function isAdmin(req) {
  const k = req.headers['x-admin-key'] || '';
  const a = Buffer.from(String(k)), b = Buffer.from(ADMIN_KEY);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------- API ---------- */
async function api(req, res, url) {
  // Thông tin khách theo link riêng ?g=TOKEN
  if (url.pathname === '/api/me' && req.method === 'GET') {
    const g = url.searchParams.get('g'), id = url.searchParams.get('id');
    if (okToken(g)) {
      const guest = guests()[g];
      if (!guest) return json(req, res, 404, {error: 'Link mời không hợp lệ'});
      return json(req, res, 200, {name: guest.name, going: !!(rsvp['g:' + g] && rsvp['g:' + g].go), open: ALLOW_OPEN});
    }
    if (okToken(id) && rsvp['o:' + id]) return json(req, res, 200, {name: rsvp['o:' + id].name, going: !!rsvp['o:' + id].go, open: ALLOW_OPEN});
    return json(req, res, 200, {name: null, going: false, open: ALLOW_OPEN});
  }

  // Xác nhận / hủy: {g?, id?, name?, go}
  if (url.pathname === '/api/rsvp' && req.method === 'POST') {
    if (limited(req)) return json(req, res, 429, {error: 'Bạn thao tác quá nhanh, thử lại sau ít phút nhé.'});
    let b; try { b = await readBody(req); } catch { return json(req, res, 400, {error: 'Dữ liệu không hợp lệ'}); }
    const go = b.go !== false;
    if (okToken(b.g)) {
      const guest = guests()[b.g];
      if (!guest) return json(req, res, 404, {error: 'Link mời không hợp lệ'});
      rsvp['g:' + b.g] = {name: guest.name, email: guest.email || '', go, at: Date.now(), token: b.g};
      writeJSON('rsvp.json', rsvp);
      return json(req, res, 200, {ok: true, name: guest.name, going: go});
    }
    if (!ALLOW_OPEN) return json(req, res, 403, {error: 'Vui lòng mở thiệp bằng link mời riêng trong email.'});
    let id = okToken(b.id) && rsvp['o:' + b.id] ? b.id : null;
    const name = cleanName(b.name) || (id && rsvp['o:' + id].name);
    if (!name) return json(req, res, 400, {error: 'Vui lòng nhập họ tên.'});
    if (!id) id = crypto.randomBytes(9).toString('base64url');
    rsvp['o:' + id] = {name, email: '', go, at: Date.now()};
    writeJSON('rsvp.json', rsvp);
    return json(req, res, 200, {ok: true, id, name, going: go});
  }

  // Danh sách cho ban tổ chức
  if (url.pathname === '/api/list' && req.method === 'GET') {
    if (!isAdmin(req)) return json(req, res, 401, {error: 'Sai mã quản trị'});
    const gs = guests(), rows = [];
    for (const [t, g] of Object.entries(gs)) {
      const r = rsvp['g:' + t];
      rows.push({name: g.name, email: g.email || '', status: r ? (r.go ? 'yes' : 'no') : 'none', at: r ? r.at : null, invited: true});
    }
    for (const [k, r] of Object.entries(rsvp)) if (k.startsWith('o:'))
      rows.push({name: r.name, email: '', status: r.go ? 'yes' : 'no', at: r.at, invited: false});
    return json(req, res, 200, {rows, invited: Object.keys(gs).length});
  }
  return json(req, res, 404, {error: 'Không tìm thấy'});
}

/* ---------- File tĩnh ---------- */
const cache = new Map();
function serveStatic(req, res, url) {
  let p; try { p = decodeURIComponent(url.pathname); } catch { return send(req, res, 400, 'Bad request', TYPES['.txt']); }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.normalize(path.join(PUB, p));
  if (!f.startsWith(PUB + path.sep)) return send(req, res, 403, 'Forbidden', TYPES['.txt']);
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) return send(req, res, 404, 'Không tìm thấy trang', TYPES['.txt']);
    const ext = path.extname(f).toLowerCase(), type = TYPES[ext] || 'application/octet-stream';
    let body = cache.get(f);
    if (!body || body.mtime !== st.mtimeMs) { body = {buf: fs.readFileSync(f), mtime: st.mtimeMs}; cache.set(f, body); }
    let buf = body.buf;
    if (ext === '.html') buf = Buffer.from(buf.toString('utf8').replace(/__BASE_URL__/g, baseUrl(req)));
    const cc = ext === '.html' ? 'no-cache' : 'public, max-age=86400';
    /* Video: Safari/iOS chỉ phát được khi server trả từng đoạn (Range) */
    const m = ext === '.mp4' && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m) {
      const size = buf.length;
      let a = m[1] === '' ? size - Number(m[2]) : Number(m[1]);
      let b = m[1] !== '' && m[2] !== '' ? Number(m[2]) : size - 1;
      a = Math.max(0, a); b = Math.min(b, size - 1);
      if (!(a <= b)) { res.writeHead(416, {'Content-Range': `bytes */${size}`}); return res.end(); }
      return send(req, res, 206, buf.subarray(a, b + 1), type,
        {'Cache-Control': cc, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${size}`});
    }
    send(req, res, 200, buf, type, {'Cache-Control': cc, ...(ext === '.mp4' ? {'Accept-Ranges': 'bytes'} : {})});
  });
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(req, res, 405, 'Method not allowed', TYPES['.txt']);
    serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(req, res, 500, 'Lỗi máy chủ', TYPES['.txt']);
  }
}).listen(PORT, HOST, () => {
  console.log(`Thiệp đang chạy: http://localhost:${PORT}`);
  console.log(`Danh sách tham dự: http://localhost:${PORT}/#danh-sach  (mã quản trị: ${ADMIN_KEY})`);
  console.log(`Khách mời: ${Object.keys(guests()).length} · Đã phản hồi: ${Object.keys(rsvp).length} · Dữ liệu: ${DATA}`);
});
