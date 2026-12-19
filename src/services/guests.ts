import crypto from 'node:crypto';
import { z } from 'zod';
import { db } from '../db';
import { CHECK_INS, EMAIL_STATUSES, Guest, STATUSES } from '../types';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

export function generateInviteCode(): string {
  const exists = db.prepare('SELECT 1 FROM guests WHERE invite_code = ?');
  for (;;) {
    const bytes = crypto.randomBytes(16);
    let code = '';
    for (let i = 0; i < 16; i++) code += ALPHABET[bytes[i] % ALPHABET.length];
    if (!exists.get(code)) return code;
  }
}

// Đường dẫn gốc đã dùng cho trang khác, không được làm slug
const RESERVED = new Set(['api', 'thiep', 'admin', 'login', 'invite', 'css', 'js', 'images', 'favicon-svg', 'index-html', '404-html']);

/** "Nguyễn Văn Ân" -> "nguyen-van-an" */
export function slugify(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'khach';
}

/** slug chưa ai dùng: nguyen-van-an, nguyen-van-an-2, ... */
export function uniqueSlug(name: string, exceptId?: number): string {
  const base = slugify(name);
  const taken = db.prepare('SELECT id FROM guests WHERE slug = ?');
  for (let i = 1; ; i++) {
    const s = i === 1 ? base : `${base}-${i}`;
    if (RESERVED.has(s)) continue;
    const row = taken.get(s) as { id: number } | undefined;
    if (!row || row.id === exceptId) return s;
  }
}

// khách tạo từ bản cũ chưa có slug
for (const g of db.prepare('SELECT id, full_name FROM guests WHERE slug IS NULL ORDER BY id').all() as { id: number; full_name: string }[]) {
  db.prepare('UPDATE guests SET slug = ? WHERE id = ?').run(uniqueSlug(g.full_name, g.id), g.id);
}

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

export const guestSchema = z.object({
  full_name: z.string().trim().min(1, 'full_name_required').max(255),
  salutation: z.string().trim().max(30).default(''),
  guest_role: z.string().trim().max(100).default(''),
  organization: z.string().trim().max(255).default(''),
  department: z.string().trim().max(255).default(''),
  email: z.preprocess(emptyToNull, z.string().trim().toLowerCase().email('email_invalid').max(255).nullable()).default(null),
  phone: z.string().trim().max(30).default(''),
  content: z.string().max(5000).default(''),
  status: z.enum(STATUSES).default('PENDING'),
  check_in: z.enum(CHECK_INS).default('NOT_CHECKED_IN'),
});
export type GuestInput = z.infer<typeof guestSchema>;

export function emailTaken(email: string | null, exceptId?: number): boolean {
  if (!email) return false;
  const row = db.prepare('SELECT id FROM guests WHERE email = ?').get(email) as { id: number } | undefined;
  return !!row && row.id !== exceptId;
}

export function createGuest(input: GuestInput, batch: string | null = null): Guest {
  const code = generateInviteCode();
  const slug = uniqueSlug(input.full_name);
  const info = db.prepare(`INSERT INTO guests
    (full_name, salutation, guest_role, organization, department, email, phone, content, status, check_in, checked_in_at, invite_code, slug, import_batch)
    VALUES (@full_name,@salutation,@guest_role,@organization,@department,@email,@phone,@content,@status,@check_in,
      CASE WHEN @check_in='CHECKED_IN' THEN datetime('now') END,@code,@slug,@batch)`)
    .run({ ...input, code, slug, batch });
  return getGuest(Number(info.lastInsertRowid))!;
}

export function updateGuest(id: number, input: GuestInput): Guest | null {
  const cur = getGuest(id);
  if (!cur) return null;
  const emailChanged = (cur.email ?? null) !== input.email;
  // Sửa tên thì đổi link theo tên mới, trừ khi link cũ đã gửi đi / đã được mở
  const slug = cur.full_name !== input.full_name && cur.email_status === 'NOT_SENT' && !cur.viewed_at
    ? uniqueSlug(input.full_name, id) : cur.slug;
  db.prepare(`UPDATE guests SET full_name=@full_name, salutation=@salutation, guest_role=@guest_role,
      organization=@organization, department=@department, email=@email, phone=@phone, content=@content,
      status=@status, check_in=@check_in, slug=@slug,
      checked_in_at = CASE WHEN @check_in='CHECKED_IN' THEN COALESCE(checked_in_at, datetime('now')) ELSE NULL END,
      email_status = CASE WHEN @emailChanged=1 THEN 'NOT_SENT' ELSE email_status END,
      email_error = CASE WHEN @emailChanged=1 THEN NULL ELSE email_error END,
      updated_at = datetime('now') WHERE id=@id`)
    .run({ ...input, id, slug, emailChanged: emailChanged ? 1 : 0 });
  return getGuest(id) ?? null;
}

export const getGuest = (id: number) => db.prepare('SELECT * FROM guests WHERE id = ?').get(id) as Guest | undefined;
export const getByCode = (code: string) => db.prepare('SELECT * FROM guests WHERE invite_code = ?').get(code) as Guest | undefined;
export const getBySlug = (slug: string) => db.prepare('SELECT * FROM guests WHERE slug = ?').get(slug.toLowerCase()) as Guest | undefined;
export const deleteGuest = (id: number) => db.prepare('DELETE FROM guests WHERE id = ?').run(id).changes > 0;

export function setStatus(id: number, status: (typeof STATUSES)[number]) {
  db.prepare("UPDATE guests SET status=?, updated_at=datetime('now') WHERE id=?").run(status, id);
}
// lần đầu khách mở thiệp bằng link riêng
export function markViewed(id: number) {
  db.prepare("UPDATE guests SET viewed_at=datetime('now') WHERE id=? AND viewed_at IS NULL").run(id);
}
export function setCheckIn(id: number, value: (typeof CHECK_INS)[number]) {
  db.prepare(`UPDATE guests SET check_in=?, checked_in_at = CASE WHEN ?='CHECKED_IN' THEN datetime('now') ELSE NULL END,
    updated_at=datetime('now') WHERE id=?`).run(value, value, id);
}

export interface ListQuery {
  page?: number; perPage?: number; q?: string; status?: string; check_in?: string;
  email_status?: string; organization?: string; batch?: string;
}

function buildWhere(q: ListQuery) {
  const where: string[] = [];
  const p: Record<string, unknown> = {};
  if (q.q?.trim()) {
    where.push(`(full_name LIKE @q ESCAPE '\\' OR email LIKE @q ESCAPE '\\' OR phone LIKE @q ESCAPE '\\' OR organization LIKE @q ESCAPE '\\' OR invite_code LIKE @q ESCAPE '\\')`);
    p.q = `%${q.q.trim().replace(/[\\%_]/g, (c) => '\\' + c)}%`;
  }
  if (q.status && (STATUSES as readonly string[]).includes(q.status)) { where.push('status=@status'); p.status = q.status; }
  if (q.check_in && (CHECK_INS as readonly string[]).includes(q.check_in)) { where.push('check_in=@check_in'); p.check_in = q.check_in; }
  if (q.email_status === 'NO_EMAIL') where.push('email IS NULL');
  else if (q.email_status && (EMAIL_STATUSES as readonly string[]).includes(q.email_status)) { where.push('email_status=@email_status'); p.email_status = q.email_status; }
  if (q.organization) { where.push('organization=@organization'); p.organization = q.organization; }
  if (q.batch) { where.push('import_batch=@batch'); p.batch = q.batch; }
  return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', p };
}

export function listGuests(q: ListQuery) {
  const page = Math.max(1, Number(q.page) || 1);
  const perPage = Math.min(100, Math.max(1, Number(q.perPage) || 10));
  const { sql, p } = buildWhere(q);
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM guests ${sql}`).get(p) as { c: number }).c;
  const items = db.prepare(`SELECT * FROM guests ${sql} ORDER BY id DESC LIMIT @limit OFFSET @offset`)
    .all({ ...p, limit: perPage, offset: (page - 1) * perPage }) as Guest[];
  return { items, total, page, perPage, lastPage: Math.max(1, Math.ceil(total / perPage)) };
}

export function idsForScope(q: ListQuery): number[] {
  const { sql, p } = buildWhere(q);
  return (db.prepare(`SELECT id FROM guests ${sql} ORDER BY id`).all(p) as { id: number }[]).map((r) => r.id);
}

export const listOrganizations = () =>
  (db.prepare("SELECT DISTINCT organization AS o FROM guests WHERE organization <> '' ORDER BY organization").all() as { o: string }[]).map((r) => r.o);

export function allForExport(q: ListQuery) {
  const { sql, p } = buildWhere(q);
  return db.prepare(`SELECT * FROM guests ${sql} ORDER BY id`).all(p) as Guest[];
}
