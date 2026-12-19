import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config';
import './db';
import { api } from './routes/api';
import { card, sendGuestCard } from './routes/card';
import * as guests from './services/guests';
import { inviteUrl } from './services/mail';
import { ensureAdminSeed } from './services/auth';
import * as queue from './services/queue';

ensureAdminSeed();
queue.resume();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN' });
  next();
});

app.use('/api', api);
app.use('/thiep', card);

const pub = path.join(ROOT, 'public');
// Gắn ?v=<giờ sửa file> vào css/js để trình duyệt và Cloudflare không dùng lại bản cũ sau khi cập nhật
const adminHtml = fs.readFileSync(path.join(pub, 'admin.html'), 'utf8')
  .replace(/(src|href)="(\/(?:js|css)\/[^"?]+)"/g, (_m, attr, url) => `${attr}="${url}?v=${Math.round(fs.statSync(path.join(pub, url)).mtimeMs)}"`);

app.use(express.static(pub, { index: false, maxAge: 0 }));
// link kiểu cũ /invite/:code chuyển sang thiệp mới
app.get('/invite/:code', (req, res) => {
  const g = guests.getByCode(req.params.code);
  res.redirect(g ? inviteUrl(g) : '/thiep/');
});
app.get(['/', '/login', '/admin', '/admin/*'], (_req, res) => res.set('Cache-Control', 'no-cache').type('html').send(adminHtml));
// link mời riêng: /nguyen-van-an
app.get('/:slug', (req, res, next) => {
  const g = /^[a-z0-9-]{1,80}$/i.test(req.params.slug) ? guests.getBySlug(req.params.slug) : undefined;
  if (!g) return next();
  sendGuestCard(res, g.invite_code);
});
app.use((_req, res) => res.status(404).sendFile(path.join(pub, '404.html')));

app.listen(config.port, () => {
  console.log(`YEP Guest Manager chạy tại ${config.appUrl}  (mail driver: ${config.mail.driver})`);
});
