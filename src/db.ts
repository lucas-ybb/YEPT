import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from './config';

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
export const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS guests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  salutation TEXT NOT NULL DEFAULT '',
  guest_role TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  email TEXT COLLATE NOCASE,
  phone TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','REJECT')),
  check_in TEXT NOT NULL DEFAULT 'NOT_CHECKED_IN' CHECK (check_in IN ('NOT_CHECKED_IN','CHECKED_IN')),
  checked_in_at TEXT,
  invite_code TEXT NOT NULL UNIQUE,
  email_status TEXT NOT NULL DEFAULT 'NOT_SENT' CHECK (email_status IN ('NOT_SENT','QUEUED','SENDING','SENT','FAILED')),
  email_sent_at TEXT,
  email_error TEXT,
  email_attempts INTEGER NOT NULL DEFAULT 0,
  email_next_at INTEGER,
  import_batch TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_guests_email ON guests(email) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_guests_status ON guests(status);
CREATE INDEX IF NOT EXISTS idx_guests_email_status ON guests(email_status);
CREATE INDEX IF NOT EXISTS idx_guests_batch ON guests(import_batch);

CREATE TABLE IF NOT EXISTS email_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guest_id INTEGER,
  to_email TEXT NOT NULL,
  ok INTEGER NOT NULL,
  driver TEXT NOT NULL,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Database tạo từ bản cũ chưa có cột này
if (!(db.pragma('table_info(guests)') as { name: string }[]).some((c) => c.name === 'viewed_at')) {
  db.exec('ALTER TABLE guests ADD COLUMN viewed_at TEXT');
}

// Link mời dạng /ten-khong-dau: cột slug (điền cho khách cũ chưa có)
if (!(db.pragma('table_info(guests)') as { name: string }[]).some((c) => c.name === 'slug')) {
  db.exec('ALTER TABLE guests ADD COLUMN slug TEXT');
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_guests_slug ON guests(slug) WHERE slug IS NOT NULL');
