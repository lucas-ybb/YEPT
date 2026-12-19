/* Smoke/e2e test: khởi động server với DB tạm và đi qua luồng chính. Chạy: npm test */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as XLSX from 'xlsx';

const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yep-test-'));
let proc: ChildProcess;
let cookie = '';

const call = async (p: string, init: RequestInit & { json?: unknown } = {}) => {
  const headers: Record<string, string> = { cookie, ...(init.headers as object) };
  if (init.json !== undefined) { headers['content-type'] = 'application/json'; init.body = JSON.stringify(init.json); }
  const res = await fetch(BASE + p, { ...init, headers });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const text = await res.text();
  let body: any = text; try { body = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, body };
};
const upload = (name: string, buf: Buffer) => { const fd = new FormData(); fd.append('file', new Blob([buf]), name); return call('/api/admin/import/preview', { method: 'POST', body: fd }); };
const waitFor = async (fn: () => Promise<boolean>, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return; await new Promise((r) => setTimeout(r, 250)); } throw new Error('timeout'); };

before(async () => {
  proc = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: path.resolve(__dirname, '..'), stdio: 'ignore',
    env: { ...process.env, PORT: String(PORT), APP_URL: BASE, DB_PATH: path.join(tmp, 't.db'), MAIL_DRIVER: 'log', MAIL_RATE_PER_MINUTE: '600', SESSION_SECRET: 'test-secret-test-secret',
      ADMIN_EMAIL: 'admin@test.com', ADMIN_PASSWORD: 'Passw0rd!x', ALLOW_REGISTER: 'false' },
  });
  await waitFor(async () => { try { return (await fetch(BASE + '/api/auth/me')).ok; } catch { return false; } });
});
after(() => { proc.kill(); });

test('admin API yêu cầu đăng nhập; login sai bị từ chối', async () => {
  assert.equal((await call('/api/admin/stats')).status, 401);
  assert.equal((await call('/api/auth/login', { method: 'POST', json: { email: 'admin@test.com', password: 'bad' } })).status, 401);
  assert.equal((await call('/api/auth/login', { method: 'POST', json: { email: 'admin@test.com', password: 'Passw0rd!x' } })).status, 200);
  assert.equal((await call('/api/auth/register', { method: 'POST', json: {} })).status, 403);
});

test('trang admin gắn phiên bản vào css/js', async () => {
  const html = (await call('/admin')).body as string;
  const js = /src="(\/js\/admin\.js\?v=\d+)"/.exec(html);
  assert.ok(js);
  assert.equal((await call(js[1])).status, 200);
});

test('CRUD khách mời + validate + trùng email + invite_code duy nhất', async () => {
  const bad = await call('/api/admin/guests', { method: 'POST', json: { full_name: '', email: 'x' } });
  assert.equal(bad.status, 422);
  const a = await call('/api/admin/guests', { method: 'POST', json: { full_name: 'An', email: 'An@Test.com', sendEmail: false } });
  assert.equal(a.status, 201);
  assert.equal(a.body.guest.email, 'an@test.com');
  assert.match(a.body.guest.invite_code, /^[A-Za-z0-9]{16}$/);
  const dup = await call('/api/admin/guests', { method: 'POST', json: { full_name: 'An2', email: 'AN@test.com' } });
  assert.equal(dup.status, 422);
  const up = await call(`/api/admin/guests/${a.body.guest.id}`, { method: 'PUT', json: { full_name: 'An Sửa', email: 'an@test.com', status: 'ACCEPTED' } });
  assert.equal(up.body.guest.status, 'ACCEPTED');
  const list = await call('/api/admin/guests?q=S%E1%BB%ADa&status=ACCEPTED');
  assert.equal(list.body.total, 1);
});

test('luồng thư mời công khai: xem, đổi trạng thái, QR, 404', async () => {
  const { body } = await call('/api/admin/guests?perPage=1');
  const code = body.items[0].invite_code;
  const pub = await call(`/api/public/invite/${code}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.body.guest.email, undefined); // không lộ email/SĐT
  assert.equal((await call(`/api/public/invite/${code}/status`, { method: 'POST', json: { status: 'REJECT' } })).status, 200);
  assert.equal((await call(`/api/public/invite/${code}/status`, { method: 'POST', json: { status: 'HACK' } })).status, 400);
  assert.equal((await call(`/api/public/qr/${code}.svg`)).status, 200);
  assert.equal((await call('/api/public/invite/nope')).status, 404);
});

test('thiệp mới: link trong thư, xác nhận lưu vào DB', async () => {
  const g = (await call('/api/admin/guests?perPage=1')).body.items[0];
  const code = g.invite_code;
  const mail = (await call(`/api/admin/mail/preview/${g.id}`)).body;
  assert.match(g.slug, /^[a-z0-9-]+$/);
  assert.ok(mail.includes(`${BASE}/${g.slug}"`));
  assert.ok(!mail.includes('{{'));
  const old = await fetch(`${BASE}/invite/${code}`, { redirect: 'manual' });
  assert.equal(old.headers.get('location'), `${BASE}/${g.slug}`);
  const page = (await call(`/${g.slug}`)).body as string;
  assert.ok(page.includes(`window.__G__=${JSON.stringify(code)}`));
  assert.ok(page.includes("call('/thiep/api/me") && page.includes('src="/thiep/images/'));
  assert.equal((await call('/khong-co-khach-nay')).status, 404);
  assert.equal((await fetch(`${BASE}/thiep?g=${code}`, { redirect: 'manual' })).headers.get('location'), `/thiep/?g=${code}`);
  assert.ok(!(await call(`/thiep/?g=${code}`)).body.includes('__BASE_URL__'));
  assert.equal((await call('/thiep/images/email-cover-3.jpg')).status, 200);
  const me = (await call(`/thiep/api/me?g=${code}`)).body;
  assert.equal(me.going, false);
  const view = (await call('/api/admin/stats')).body.view;
  assert.equal(view.pending + view.responded + view.unseen, (await call('/api/admin/stats')).body.total);
  assert.ok(view.pct > 0);
  assert.equal(me.fullName, g.full_name);
  for (const [go, status] of [[true, 'ACCEPTED'], [false, 'REJECT']] as const) {
    assert.equal((await call('/thiep/api/rsvp', { method: 'POST', json: { g: code, go } })).status, 200);
    assert.equal((await call(`/api/admin/guests/${g.id}`)).body.status, status);
  }
  assert.equal((await call('/thiep/api/rsvp', { method: 'POST', json: { g: 'nope', go: true } })).status, 404);
});

test('import CSV (tiếng Việt) / JSON / XLSX: preview + commit, không tự gửi mail', async () => {
  const csv = Buffer.from('﻿Họ tên,Email,Phòng ban\nBình,binh@test.com,IT\nLỗi,khong-hop-le,IT\nTrùng,BINH@test.com,HR\nĐã có,an@test.com,HR\n');
  const p = await upload('a.csv', csv);
  assert.deepEqual([p.body.summary.ok, p.body.summary.error, p.body.summary.duplicate], [1, 1, 2]);

  const json = Buffer.from(JSON.stringify([{ name: 'Cường', mail: 'cuong@test.com' }, { name: 'Không mail' }]));
  assert.equal((await upload('a.json', json)).body.summary.ok, 2);

  const ws = XLSX.utils.aoa_to_sheet([['Full name', 'Email', 'Organization'], ['Dũng', 'dung@test.com', 'Hidemium']]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'S');
  const xlsx = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const xs = XLSX.write(wb, { type: 'buffer', bookType: 'biff8' }) as Buffer; // .xls
  assert.equal((await upload('a.xlsx', xlsx)).body.summary.ok, 1);
  assert.equal((await upload('a.xls', xs)).body.summary.ok, 1);
  assert.equal((await upload('a.txt', csv)).status, 400);

  const commit = await call('/api/admin/import/commit', { method: 'POST', json: { rows: [...p.body.rawRows, ...(await upload('a.json', json)).body.rawRows] } });
  assert.equal(commit.body.created, 3); // Bình, Cường, Không mail
  assert.equal(commit.body.mail.queued, 0); // import không tự gửi thư
  await waitFor(async () => !(await call('/api/admin/mail/progress')).body.active);
  const st = (await call('/api/admin/stats')).body;
  assert.equal(st.email.sent, 0); // chưa bấm gửi thì chưa có thư nào đi
  assert.equal(st.email.noEmail, 1);
});

test('gửi từng người / hàng loạt / gửi lại, thống kê', async () => {
  // gửi lần đầu bằng nút "gửi hàng loạt"
  assert.ok((await call('/api/admin/mail/send-bulk', { method: 'POST', json: { scope: 'unsent' } })).body.queued >= 2);
  await waitFor(async () => !(await call('/api/admin/mail/progress')).body.active);
  const all = (await call('/api/admin/guests?perPage=100')).body.items;
  const sent = all.find((g: any) => g.email_status === 'SENT');
  assert.equal((await call(`/api/admin/guests/${sent.id}/send-email`, { method: 'POST' })).body.queued, 1); // gửi lại 1 người
  const bulk = await call('/api/admin/mail/send-bulk', { method: 'POST', json: { scope: 'unsent' } });
  assert.equal(typeof bulk.body.queued, 'number'); // đã gửi hết ở trên nên có thể là 0
  await waitFor(async () => !(await call('/api/admin/mail/progress')).body.active);
  const st = (await call('/api/admin/stats')).body;
  assert.equal(st.total, all.length);
  assert.equal(st.rsvp.accepted.count + st.rsvp.pending.count + st.rsvp.reject.count, st.total);
  assert.equal(st.email.failed, 0);
  assert.ok(st.byOrganization.length >= 1);
  const ci = await call(`/api/admin/guests/${sent.id}/check-in`, { method: 'POST', json: {} });
  assert.equal(ci.body.guest.check_in, 'CHECKED_IN');
  assert.equal((await call(`/api/admin/guests/${sent.id}`, { method: 'DELETE' })).status, 200);
});

test('link mời theo tên không dấu, trùng tên thì thêm số', async () => {
  const mk = async (full_name: string) => (await call('/api/admin/guests', { method: 'POST', json: { full_name, sendEmail: false } })).body.guest;
  const a = await mk('Nguyễn Văn Ân'), b = await mk('Nguyễn Văn Ân'), c = await mk('Đỗ Thị Hương');
  assert.equal(a.slug, 'nguyen-van-an');
  assert.equal(b.slug, 'nguyen-van-an-2');
  assert.equal(c.slug, 'do-thi-huong');
});
