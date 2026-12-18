import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import { config } from '../config';
import { db } from '../db';

const COOKIE = 'yep_session';
const TTL_MS = 1000 * 60 * 60 * 24 * 7;

export interface AuthUser { id: number; name: string; email: string }

const sign = (payload: string) => crypto.createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');

export function issueToken(userId: number): string {
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + TTL_MS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifyToken(token: string | undefined): number | null {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const { uid, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return typeof uid === 'number' && exp > Date.now() ? uid : null;
  } catch { return null; }
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function setSession(res: Response, userId: number) {
  const secure = config.appUrl.startsWith('https://') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(issueToken(userId))}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${TTL_MS / 1000}${secure}`);
}
export function clearSession(res: Response) {
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

export function currentUser(req: Request): AuthUser | null {
  const uid = verifyToken(parseCookies(req.headers.cookie)[COOKIE]);
  if (!uid) return null;
  return (db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(uid) as AuthUser | undefined) ?? null;
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'UNAUTHENTICATED' });
  (req as any).user = user;
  next();
}

export const hashPassword = (p: string) => bcrypt.hashSync(p, 10);
export const checkPassword = (p: string, h: string) => bcrypt.compareSync(p, h);

export function ensureAdminSeed() {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
  if (count === 0 && config.admin.email && config.admin.password) {
    db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?,?,?)')
      .run(config.admin.name || 'Admin', config.admin.email.toLowerCase(), hashPassword(config.admin.password));
    console.log(`[auth] Đã tạo tài khoản admin: ${config.admin.email}`);
  }
}

// Giới hạn đăng nhập sai theo IP (đơn giản, in-memory)
const attempts = new Map<string, { n: number; reset: number }>();
export function loginThrottle(req: Request, res: Response, next: NextFunction) {
  const key = req.ip || 'x';
  const now = Date.now();
  const rec = attempts.get(key);
  if (rec && rec.reset > now && rec.n >= 10) return res.status(429).json({ error: 'TOO_MANY_ATTEMPTS' });
  res.on('finish', () => {
    if (res.statusCode === 401) {
      const r = attempts.get(key);
      if (!r || r.reset <= now) attempts.set(key, { n: 1, reset: now + 15 * 60_000 });
      else r.n++;
    } else if (res.statusCode < 400) attempts.delete(key);
  });
  next();
}
