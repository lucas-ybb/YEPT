import 'dotenv/config';
import path from 'node:path';
import crypto from 'node:crypto';

const env = (k: string, d = '') => (process.env[k] ?? d).trim();
const bool = (k: string, d = false) => ['1', 'true', 'yes'].includes(env(k, String(d)).toLowerCase());
const int = (k: string, d: number) => {
  const n = parseInt(env(k), 10);
  return Number.isFinite(n) ? n : d;
};

const secretFromEnv = env('SESSION_SECRET');
if (!secretFromEnv || secretFromEnv.startsWith('change-me')) {
  console.warn('[config] SESSION_SECRET chưa đặt – dùng secret ngẫu nhiên (đăng nhập sẽ mất khi restart).');
}

export const ROOT = path.resolve(__dirname, '..');

export const config = {
  port: int('PORT', 3000),
  appUrl: env('APP_URL', `http://localhost:${int('PORT', 3000)}`).replace(/\/+$/, ''),
  sessionSecret: secretFromEnv && !secretFromEnv.startsWith('change-me') ? secretFromEnv : crypto.randomBytes(32).toString('hex'),
  allowRegister: bool('ALLOW_REGISTER', false),
  admin: { name: env('ADMIN_NAME', 'Admin'), email: env('ADMIN_EMAIL'), password: env('ADMIN_PASSWORD') },
  dbPath: path.resolve(ROOT, env('DB_PATH', './data/yep.db')),
  mail: {
    driver: env('MAIL_DRIVER', 'log') === 'smtp' ? ('smtp' as const) : ('log' as const),
    host: env('SMTP_HOST'),
    port: int('SMTP_PORT', 587),
    secure: bool('SMTP_SECURE', false),
    user: env('SMTP_USER'),
    pass: env('SMTP_PASS'),
    fromName: env('MAIL_FROM_NAME', 'YEP'),
    fromAddress: env('MAIL_FROM_ADDRESS', 'no-reply@example.com'),
    ratePerMinute: Math.max(1, int('MAIL_RATE_PER_MINUTE', 60)),
    maxRetries: Math.max(0, int('MAIL_MAX_RETRIES', 2)),
    logDir: path.resolve(ROOT, 'storage/mail-log'),
  },
  event: {
    name: env('EVENT_NAME', 'Year End Party'),
    company: env('EVENT_COMPANY', ''),
    slogan: env('EVENT_SLOGAN', ''),
    tagline: env('EVENT_TAGLINE', ''),
    datetime: env('EVENT_DATETIME', '2026-01-10T17:00:00+07:00'),
    rsvpDeadline: env('EVENT_RSVP_DEADLINE', ''),
    location: env('EVENT_LOCATION', ''),
    contact: env('EVENT_CONTACT', ''),
    mapEmbed: env('EVENT_MAP_EMBED', ''),
    schedule: [
      { time: '17:00', title: 'Đón khách' },
      { time: '17:30', title: 'Khai mạc chương trình' },
      { time: '18:00', title: 'TVC Hachitech Solution' },
      { time: '18:15', title: 'Vinh danh các cá nhân, tập thể xuất sắc' },
      { time: '18:30', title: 'Thi văn nghệ và trao giải' },
      { time: '19:00', title: 'Khai tiệc' },
      { time: '20:00', title: 'Chơi Mini Game gắn kết' },
      { time: '21:00', title: 'Kết thúc chương trình' },
    ],
  },
};
