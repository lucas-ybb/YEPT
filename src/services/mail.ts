import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { config } from '../config';
import { Guest } from '../types';

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export const inviteUrl = (code: string) => `${config.appUrl}/invite/${encodeURIComponent(code)}`;

export function formatEventDate(): string {
  const d = new Date(config.event.datetime);
  if (isNaN(d.getTime())) return config.event.datetime;
  const parts = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d);
  return parts;
}

export function renderInvitation(guest: Pick<Guest, 'full_name' | 'salutation' | 'invite_code'>) {
  const e = config.event;
  const name = [guest.salutation, guest.full_name].filter(Boolean).join(' ');
  const subject = `Thư mời tham gia ${e.name}`;
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f1f3f9;font-family:Arial,Helvetica,sans-serif;color:#111827">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr><td align="center" style="padding:24px">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width:640px;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="background:linear-gradient(135deg,#312e81,#6d28d9);background-color:#4c1d95;padding:26px 28px">
  <h2 style="margin:0;color:#fff;font-size:20px;letter-spacing:.5px">${esc(e.company.toUpperCase())}</h2>
  <p style="margin:6px 0 0;color:#ddd6fe;font-size:14px">Thư mời tham gia ${esc(e.name)}</p></td></tr>
<tr><td style="padding:28px;line-height:1.6">
  <p style="margin-top:0">Kính gửi <strong>${esc(name || 'Anh/Chị/Bạn')}</strong>,</p>
  <p>Một năm nữa sắp khép lại với nhiều nỗ lực và những dấu mốc đáng nhớ. Để cùng nhìn lại hành trình đã qua, tri ân sự đồng hành của mỗi thành viên và chào đón một năm mới đầy kỳ vọng, <strong>${esc(e.company)}</strong> trân trọng kính mời Anh/Chị/Bạn tham dự chương trình:</p>
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#f5f3ff;border-radius:10px;margin:16px 0"><tr><td style="padding:16px">
    <p style="margin:0 0 8px;font-size:16px"><strong>${esc(e.name)}</strong></p>
    <p style="margin:0;font-size:14px;color:#374151">Thời gian: ${esc(formatEventDate())}<br>Địa điểm: ${esc(e.location)}</p>
  </td></tr></table>
  <div style="text-align:center;margin:26px 0"><a href="${esc(inviteUrl(guest.invite_code))}" style="background:#6d28d9;color:#fff;text-decoration:none;padding:13px 28px;border-radius:8px;font-weight:bold;display:inline-block">Xem thư mời &amp; xác nhận tham dự</a></div>
  ${e.rsvpDeadline ? `<p style="font-size:14px">Để công tác tổ chức được chu đáo, kính mong Anh/Chị/Bạn <strong>xác nhận tham dự trước ngày ${esc(e.rsvpDeadline)}</strong>.</p>` : ''}
  ${e.contact ? `<p style="font-size:14px">Nếu có thắc mắc, vui lòng liên hệ ${esc(e.contact)} để được hỗ trợ nhanh nhất.</p>` : ''}
  <p style="margin-bottom:0">Trân trọng cảm ơn và hẹn gặp lại!<br><strong>${esc(e.company)}</strong></p>
</td></tr>
<tr><td style="background:#f9fafb;padding:16px;text-align:center;font-size:12px;color:#6b7280">© ${new Date().getFullYear()} ${esc(e.company)}. All rights reserved.</td></tr>
</table></td></tr></table></body></html>`;
  const text = `Kính gửi ${name || 'Anh/Chị/Bạn'},\n\n${e.company} trân trọng kính mời bạn tham dự ${e.name}.\nThời gian: ${formatEventDate()}\nĐịa điểm: ${e.location}\n\nXem thư mời & xác nhận: ${inviteUrl(guest.invite_code)}\n${e.rsvpDeadline ? `Vui lòng xác nhận trước ngày ${e.rsvpDeadline}.\n` : ''}${e.contact ? `Liên hệ: ${e.contact}\n` : ''}\nTrân trọng,\n${e.company}`;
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
