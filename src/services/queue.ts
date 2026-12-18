import { db } from '../db';
import { config } from '../config';
import { Guest } from '../types';
import { sendInvitation } from './mail';

/**
 * Hàng đợi gửi mail lưu trong DB (guests.email_status):
 * QUEUED -> SENDING -> SENT | (retry -> QUEUED) | FAILED.
 * Worker chạy tuần tự, giãn cách theo MAIL_RATE_PER_MINUTE; khởi động lại vẫn tiếp tục.
 */
const batch = { total: 0, sent: 0, failed: 0, startedAt: 0 };
let running = false;
let timer: NodeJS.Timeout | null = null;

export function enqueue(ids: number[], opts: { force?: boolean } = {}): { queued: number; skippedNoEmail: number; skippedAlreadySent: number } {
  let queued = 0, skippedNoEmail = 0, skippedAlreadySent = 0;
  const get = db.prepare('SELECT id, email, email_status FROM guests WHERE id=?');
  const upd = db.prepare("UPDATE guests SET email_status='QUEUED', email_error=NULL, email_attempts=0, email_next_at=NULL WHERE id=?");
  db.transaction(() => {
    for (const id of ids) {
      const g = get.get(id) as Pick<Guest, 'id' | 'email' | 'email_status'> | undefined;
      if (!g) continue;
      if (!g.email) { skippedNoEmail++; continue; }
      if (g.email_status === 'QUEUED' || g.email_status === 'SENDING') continue;
      if (g.email_status === 'SENT' && !opts.force) { skippedAlreadySent++; continue; }
      upd.run(id); queued++;
    }
  })();
  if (queued) {
    if (!isBusy()) Object.assign(batch, { total: 0, sent: 0, failed: 0, startedAt: Date.now() });
    batch.total += queued;
    kick();
  }
  return { queued, skippedNoEmail, skippedAlreadySent };
}

const isBusy = () => (db.prepare("SELECT COUNT(*) c FROM guests WHERE email_status IN ('QUEUED','SENDING')").get() as { c: number }).c > 0;

export function progress() {
  const rows = db.prepare('SELECT email_status s, COUNT(*) c FROM guests GROUP BY email_status').all() as { s: string; c: number }[];
  const counts: Record<string, number> = { NOT_SENT: 0, QUEUED: 0, SENDING: 0, SENT: 0, FAILED: 0 };
  for (const r of rows) counts[r.s] = r.c;
  const pending = counts.QUEUED + counts.SENDING;
  return { active: pending > 0, pending, counts, batch: { ...batch, done: batch.sent + batch.failed }, driver: config.mail.driver, ratePerMinute: config.mail.ratePerMinute };
}

export function kick() {
  if (running || timer) return;
  timer = setTimeout(() => { timer = null; void loop(); }, 50);
}

async function loop() {
  if (running) return;
  running = true;
  const interval = Math.ceil(60000 / config.mail.ratePerMinute);
  try {
    for (;;) {
      const now = Date.now();
      const next = db.prepare("SELECT * FROM guests WHERE email_status='QUEUED' AND (email_next_at IS NULL OR email_next_at<=?) ORDER BY id LIMIT 1").get(now) as Guest | undefined;
      if (!next) {
        const wait = db.prepare("SELECT MIN(email_next_at) t FROM guests WHERE email_status='QUEUED'").get() as { t: number | null };
        if (wait.t) { await sleep(Math.max(200, wait.t - now)); continue; }
        break;
      }
      db.prepare("UPDATE guests SET email_status='SENDING' WHERE id=?").run(next.id);
      try {
        await sendInvitation(next);
        db.prepare("UPDATE guests SET email_status='SENT', email_sent_at=datetime('now'), email_error=NULL, email_next_at=NULL WHERE id=?").run(next.id);
        db.prepare('INSERT INTO email_logs (guest_id,to_email,ok,driver) VALUES (?,?,1,?)').run(next.id, next.email, config.mail.driver);
        batch.sent++;
      } catch (err) {
        const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
        const attempts = next.email_attempts + 1;
        db.prepare('INSERT INTO email_logs (guest_id,to_email,ok,driver,error) VALUES (?,?,0,?,?)').run(next.id, next.email, config.mail.driver, msg);
        if (attempts <= config.mail.maxRetries) {
          db.prepare("UPDATE guests SET email_status='QUEUED', email_attempts=?, email_error=?, email_next_at=? WHERE id=?")
            .run(attempts, msg, Date.now() + 15000 * attempts, next.id);
        } else {
          db.prepare("UPDATE guests SET email_status='FAILED', email_attempts=?, email_error=?, email_next_at=NULL WHERE id=?").run(attempts, msg, next.id);
          batch.failed++;
        }
      }
      await sleep(interval);
    }
  } finally { running = false; }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Gọi khi khởi động: job đang SENDING dở dang quay lại hàng đợi. */
export function resume() {
  db.prepare("UPDATE guests SET email_status='QUEUED' WHERE email_status='SENDING'").run();
  const pending = (db.prepare("SELECT COUNT(*) c FROM guests WHERE email_status='QUEUED'").get() as { c: number }).c;
  if (pending) { batch.total = pending; batch.startedAt = Date.now(); kick(); }
}
