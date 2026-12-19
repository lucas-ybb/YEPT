import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { config, ROOT } from '../config';
import { Guest } from '../types';

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// Link mời riêng: https://yep.hachitechsolution.com/nguyen-van-an
export const inviteUrl = (g: Pick<Guest, 'slug'>) => `${config.appUrl}/${encodeURIComponent(g.slug)}`;

export const guestName = (g: Pick<Guest, 'full_name' | 'salutation'>) => [g.salutation, g.full_name].filter(Boolean).join(' ');

// Mẫu thư đi cùng thiệp; muốn đổi nội dung thư thì sửa file này
const TEMPLATE = path.join(ROOT, 'thiep-server', 'tools', 'email-template.html');

export function renderInvitation(guest: Pick<Guest, 'full_name' | 'salutation' | 'slug'>) {
  const name = guestName(guest) || 'Anh/Chị/Bạn';
  const link = inviteUrl(guest);
  const vars: Record<string, string> = { TEN: name, LINK: link, BASE_URL: `${config.appUrl}/thiep` };
  const html = fs.readFileSync(TEMPLATE, 'utf8').replace(/\{\{(TEN|LINK|BASE_URL)\}\}/g, (_m, k) => esc(vars[k]));
  const subject = /<title>(.*?)<\/title>/.exec(html)?.[1] ?? `Thư mời tham gia ${config.event.name}`;
  const text = `Kính gửi ${name},\n\nTrân trọng kính mời bạn tham dự tiệc tất niên.\nMở thiệp & xác nhận tham dự: ${link}\n`;
  return { subject, html, text };
}

let transporter: nodemailer.Transporter | null = null;
function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.mail.host, port: config.mail.port, secure: config.mail.secure,
      auth: config.mail.user ? { user: config.mail.user, pass: config.mail.pass } : undefined,
    });
  }
  return transporter;
}

export async function sendInvitation(guest: Guest): Promise<void> {
  if (!guest.email) throw new Error('Khách chưa có email');
  const { subject, html, text } = renderInvitation(guest);
  const from = `"${config.mail.fromName.replace(/"/g, '')}" <${config.mail.fromAddress}>`;
  if (config.mail.driver === 'log') {
    fs.mkdirSync(config.mail.logDir, { recursive: true });
    const safe = guest.email.replace(/[^a-z0-9@._-]/gi, '_');
    const file = path.join(config.mail.logDir, `${Date.now()}_${guest.id}_${safe}.html`);
    fs.writeFileSync(file, `<!-- To: ${esc(guest.email)} | Subject: ${esc(subject)} -->\n${html}`);
    console.log(`[mail:log] ${guest.email} -> ${path.relative(process.cwd(), file)}`);
    return;
  }
  if (!config.mail.host) throw new Error('SMTP_HOST chưa cấu hình');
  await getTransporter().sendMail({ from, to: guest.email, subject, html, text });
}
