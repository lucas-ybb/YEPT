/* Thiệp mời (thiep-server/public) phục vụ tại /thiep/?g=MÃ_MỜI, xác nhận lưu thẳng vào DB khách mời. */
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from '../config';
import * as guests from '../services/guests';
import { guestName } from '../services/mail';

const dir = path.join(ROOT, 'thiep-server', 'public');
export const card = express.Router();

const find = (code: unknown) => (typeof code === 'string' && code ? guests.getByCode(code) : undefined);
const notFound = (res: express.Response) => res.status(404).json({ error: 'Link mời không hợp lệ' });

card.get('/api/me', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.query.g) return res.json({ name: null, going: false, open: false });
  const g = find(req.query.g);
  if (!g) return notFound(res);
  guests.markViewed(g.id);
  res.json({ name: guestName(g), salutation: g.salutation, fullName: g.full_name, going: g.status === 'ACCEPTED', open: false });
});

card.post('/api/rsvp', express.json({ limit: '4kb' }), (req, res) => {
  const g = find(req.body?.g);
  if (!g) return notFound(res);
  const going = req.body.go !== false;
  guests.setStatus(g.id, going ? 'ACCEPTED' : 'REJECT');
  res.json({ ok: true, name: guestName(g), going });
});

const readCard = () => fs.readFileSync(path.join(dir, 'index.html'), 'utf8').replace(/__BASE_URL__/g, `${config.appUrl}/thiep`);

card.get(['/', '/index.html'], (req, res) => {
  // Thiệp dùng đường dẫn tương đối nên địa chỉ phải có dấu "/" sau /thiep
  const [pathname, query] = req.originalUrl.split('?');
  if (pathname === req.baseUrl) return res.redirect(301, `${req.baseUrl}/${query ? `?${query}` : ''}`);
  res.set('Cache-Control', 'no-cache').type('html').send(readCard());
});

/** Thiệp ở link riêng /ten-khong-dau: trỏ ảnh, nhạc, API về /thiep/ và gắn sẵn mã mời của khách */
export function sendGuestCard(res: express.Response, inviteCode: string) {
  const html = readCard()
    .replace(/(src="|url\(|new Audio\('|call\(')(?=images\/|music\.mp3|api\/)/g, '$1/thiep/')
    .replace('<head>', `<head>\n<script>window.__G__=${JSON.stringify(inviteCode)}</script>`);
  res.set('Cache-Control', 'no-cache').type('html').send(html);
}

card.use(express.static(dir, { index: false }));
