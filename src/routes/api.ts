import express from 'express';
import multer from 'multer';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import { config } from '../config';
import { db } from '../db';
import { CHECK_INS, STATUSES } from '../types';
import { checkPassword, clearSession, currentUser, hashPassword, loginThrottle, requireAuth, setSession } from '../services/auth';
import * as guests from '../services/guests';
import * as importer from '../services/importer';
import * as queue from '../services/queue';
import { renderInvitation, inviteUrl } from '../services/mail';
import { getStats } from '../services/stats';

export const api = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

const bad = (res: express.Response, error: string, extra: object = {}, code = 400) => res.status(code).json({ error, ...extra });
const zodErr = (e: z.ZodError) => e.issues.map((i) => ({ field: String(i.path[0] ?? ''), message: i.message }));
const idParam = (req: express.Request) => Number(req.params.id);

// ---------- Public ----------
api.get('/public/event', (_req, res) => res.json(config.event));

api.get('/public/invite/:code', (req, res) => {
  const g = guests.getByCode(req.params.code);
  if (!g) return bad(res, 'NOT_FOUND', {}, 404);
  res.json({
    guest: { full_name: g.full_name, salutation: g.salutation, guest_role: g.guest_role, organization: g.organization, status: g.status, check_in: g.check_in, invite_code: g.invite_code },
    event: config.event,
    inviteUrl: inviteUrl(g.invite_code),
  });
});

api.post('/public/invite/:code/status', express.json(), (req, res) => {
  const g = guests.getByCode(req.params.code);
  if (!g) return bad(res, 'NOT_FOUND', {}, 404);
  const parsed = z.object({ status: z.enum(STATUSES) }).safeParse(req.body);
  if (!parsed.success) return bad(res, 'VALIDATION', { details: zodErr(parsed.error) });
  guests.setStatus(g.id, parsed.data.status);
  res.json({ ok: true, status: parsed.data.status });
});

api.get('/public/qr/:code.svg', async (req, res) => {
  const g = guests.getByCode(req.params.code);
  if (!g) return res.status(404).end();
  const svg = await QRCode.toString(inviteUrl(g.invite_code), { type: 'svg', margin: 1, width: 240 });
  res.type('image/svg+xml').set('Cache-Control', 'private, max-age=3600').send(svg);
});

// ---------- Auth ----------
api.get('/auth/me', (req, res) => {
  const user = currentUser(req);
  res.json({ user, allowRegister: config.allowRegister, mailDriver: config.mail.driver, appUrl: config.appUrl });
});

api.post('/auth/login', express.json(), loginThrottle, (req, res) => {
  const p = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(req.body);
  if (!p.success) return bad(res, 'INVALID_CREDENTIALS', {}, 401);
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(p.data.email) as any;
  if (!u || !checkPassword(p.data.password, u.password_hash)) return bad(res, 'INVALID_CREDENTIALS', {}, 401);
  setSession(res, u.id);
  res.json({ user: { id: u.id, name: u.name, email: u.email } });
});

api.post('/auth/register', express.json(), (req, res) => {
  if (!config.allowRegister) return bad(res, 'REGISTER_DISABLED', {}, 403);
  const p = z.object({ name: z.string().trim().min(1).max(255), email: z.string().trim().toLowerCase().email().max(255), password: z.string().min(8).max(200), password_confirmation: z.string() })
    .refine((d) => d.password === d.password_confirmation, { path: ['password_confirmation'], message: 'password_mismatch' }).safeParse(req.body);
  if (!p.success) return bad(res, 'VALIDATION', { details: zodErr(p.error) });
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(p.data.email)) return bad(res, 'VALIDATION', { details: [{ field: 'email', message: 'email_taken' }] });
  const info = db.prepare('INSERT INTO users (name,email,password_hash) VALUES (?,?,?)').run(p.data.name, p.data.email, hashPassword(p.data.password));
  setSession(res, Number(info.lastInsertRowid));
  res.json({ user: { id: Number(info.lastInsertRowid), name: p.data.name, email: p.data.email } });
});

api.post('/auth/logout', (_req, res) => { clearSession(res); res.json({ ok: true }); });

// ---------- Admin (cần đăng nhập) ----------
const admin = express.Router();
admin.use(requireAuth);
api.use('/admin', admin);

admin.get('/meta', (_req, res) => res.json({ statuses: STATUSES, checkIns: CHECK_INS, organizations: guests.listOrganizations(), mail: { driver: config.mail.driver }, appUrl: config.appUrl }));

admin.get('/stats', (_req, res) => res.json(getStats()));

function validationFail(res: express.Response, e: z.ZodError) { return bad(res, 'VALIDATION', { details: zodErr(e) }, 422); }

admin.get('/guests', (req, res) => res.json(guests.listGuests(req.query as any)));

admin.get('/guests/export', (req, res) => {
  const rows = guests.allForExport(req.query as any).map((g) => ({
    ID: g.id, 'Họ tên': g.full_name, 'Xưng hô': g.salutation, 'Vai trò': g.guest_role, 'Tổ chức': g.organization, 'Phòng ban': g.department,
    Email: g.email ?? '', 'SĐT': g.phone, 'Nội dung': g.content, 'Xác nhận': g.status, 'Check-in': g.check_in,
    'Trạng thái email': g.email_status, 'Mã mời': g.invite_code, 'Link mời': inviteUrl(g.invite_code),
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Guests');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="guests.xlsx"' }).send(buf);
});

admin.get('/guests/:id', (req, res) => {
  const g = guests.getGuest(idParam(req));
  return g ? res.json(g) : bad(res, 'NOT_FOUND', {}, 404);
});

admin.post('/guests', express.json(), (req, res) => {
  const p = guests.guestSchema.safeParse(req.body);
  if (!p.success) return validationFail(res, p.error);
  if (guests.emailTaken(p.data.email)) return bad(res, 'VALIDATION', { details: [{ field: 'email', message: 'email_taken' }] }, 422);
  const g = guests.createGuest(p.data);
  const sendNow = req.body?.sendEmail !== false && !!g.email; // giống source cũ: tạo xong gửi thư mời
  const q = sendNow ? queue.enqueue([g.id]) : null;
  res.status(201).json({ guest: guests.getGuest(g.id), queued: q?.queued ?? 0 });
});

admin.put('/guests/:id', express.json(), (req, res) => {
  const id = idParam(req);
  const p = guests.guestSchema.safeParse(req.body);
  if (!p.success) return validationFail(res, p.error);
  if (guests.emailTaken(p.data.email, id)) return bad(res, 'VALIDATION', { details: [{ field: 'email', message: 'email_taken' }] }, 422);
  const g = guests.updateGuest(id, p.data);
  return g ? res.json({ guest: g }) : bad(res, 'NOT_FOUND', {}, 404);
});

admin.delete('/guests/:id', (req, res) => (guests.deleteGuest(idParam(req)) ? res.json({ ok: true }) : bad(res, 'NOT_FOUND', {}, 404)));

admin.post('/guests/:id/check-in', express.json(), (req, res) => {
  const g = guests.getGuest(idParam(req));
  if (!g) return bad(res, 'NOT_FOUND', {}, 404);
  const target = typeof req.body?.value === 'string' && (CHECK_INS as readonly string[]).includes(req.body.value)
    ? (req.body.value as (typeof CHECK_INS)[number]) : g.check_in === 'CHECKED_IN' ? 'NOT_CHECKED_IN' : 'CHECKED_IN';
  guests.setCheckIn(g.id, target);
  res.json({ guest: guests.getGuest(g.id) });
});

// ----- Email -----
admin.post('/guests/:id/send-email', express.json(), (req, res) => {
  const g = guests.getGuest(idParam(req));
  if (!g) return bad(res, 'NOT_FOUND', {}, 404);
  if (!g.email) return bad(res, 'NO_EMAIL', {}, 422);
  const r = queue.enqueue([g.id], { force: true });
  res.json({ ...r, progress: queue.progress() });
});

const bulkSchema = z.object({
  scope: z.enum(['all', 'unsent', 'pending', 'failed', 'imported_batch', 'ids']),
  ids: z.array(z.number().int()).max(10000).optional(),
  batch: z.string().optional(),
  resend: z.boolean().optional(), // true: gửi lại cả người đã SENT
});

admin.post('/mail/send-bulk', express.json(), (req, res) => {
  const p = bulkSchema.safeParse(req.body);
  if (!p.success) return validationFail(res, p.error);
  const { scope, ids, batch, resend } = p.data;
  let target: number[];
  switch (scope) {
    case 'ids': target = ids ?? []; break;
    case 'unsent': target = guests.idsForScope({ email_status: 'NOT_SENT' }); break;
    case 'failed': target = guests.idsForScope({ email_status: 'FAILED' }); break;
    case 'pending': target = guests.idsForScope({ status: 'PENDING' }); break;
    case 'imported_batch': target = batch ? guests.idsForScope({ batch }) : []; break;
    default: target = guests.idsForScope({});
  }
  const r = queue.enqueue(target, { force: !!resend });
  res.json({ ...r, matched: target.length, progress: queue.progress() });
});

admin.get('/mail/progress', (_req, res) => res.json(queue.progress()));

admin.get('/mail/preview/:id', (req, res) => {
  const g = guests.getGuest(idParam(req));
  if (!g) return res.status(404).send('Not found');
  res.type('html').send(renderInvitation(g).html);
});

// ----- Import -----
function readUpload(req: express.Request) {
  const f = req.file;
  if (!f) throw new Error('Chưa chọn file.');
  const ext = importer.extOf(f.originalname);
  if (!importer.SUPPORTED_EXT.includes(ext)) throw new Error(`Định dạng ${ext || '?'} không được hỗ trợ (chỉ ${importer.SUPPORTED_EXT.join(', ')}).`);
  return importer.parseFile(f.buffer, f.originalname);
}

admin.post('/import/preview', upload.single('file'), (req, res) => {
  try {
    const { rows, unknownColumns } = readUpload(req);
    const { preview } = importer.validateRows(rows);
    const summary = {
      total: preview.length,
      ok: preview.filter((r) => r.state === 'ok').length,
      error: preview.filter((r) => r.state === 'error').length,
      duplicate: preview.filter((r) => r.state === 'duplicate').length,
      noEmail: preview.filter((r) => r.state === 'ok' && !r.data.email).length,
    };
    res.json({ summary, rows: preview, rawRows: rows, unknownColumns });
  } catch (e) { bad(res, 'IMPORT_FAILED', { message: (e as Error).message }); }
});

admin.post('/import/commit', express.json({ limit: '8mb' }), (req, res) => {
  const p = z.object({ rows: z.array(z.record(z.string())).min(1).max(importer.MAX_ROWS), autoSend: z.boolean().default(true) }).safeParse(req.body);
  if (!p.success) return validationFail(res, p.error);
  const result = importer.commit(p.data.rows);
  const mail = p.data.autoSend && result.createdIds.length ? queue.enqueue(result.createdIds) : { queued: 0, skippedNoEmail: 0, skippedAlreadySent: 0 };
  res.json({ ...result, mail, progress: queue.progress() });
});

admin.get('/import/template.:format', (req, res) => {
  const format = req.params.format === 'csv' ? 'csv' : 'xlsx';
  res.set({
    'Content-Type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="mau-import-khach-moi.${format}"`,
  }).send(importer.templateBuffer(format));
});

api.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof multer.MulterError) return bad(res, 'IMPORT_FAILED', { message: err.code === 'LIMIT_FILE_SIZE' ? 'File quá lớn (tối đa 5MB).' : err.message });
  if (err?.type === 'entity.parse.failed') return bad(res, 'BAD_JSON');
  console.error(err);
  res.status(500).json({ error: 'SERVER_ERROR' });
});
