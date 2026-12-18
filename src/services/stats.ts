import { db } from '../db';

const pct = (n: number, total: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);

function group(col: 'organization' | 'department' | 'guest_role') {
  const rows = db.prepare(`SELECT CASE WHEN ${col}='' THEN '' ELSE ${col} END AS name, COUNT(*) AS total,
      SUM(status='ACCEPTED') AS accepted, SUM(status='PENDING') AS pending, SUM(status='REJECT') AS reject,
      SUM(check_in='CHECKED_IN') AS checked_in
    FROM guests GROUP BY name ORDER BY accepted DESC, total DESC`).all() as any[];
  return rows.map((r) => ({ ...r, accepted: r.accepted ?? 0, pending: r.pending ?? 0, reject: r.reject ?? 0, checked_in: r.checked_in ?? 0 }));
}

export function getStats() {
  const t = db.prepare(`SELECT COUNT(*) total,
      COALESCE(SUM(status='ACCEPTED'),0) accepted, COALESCE(SUM(status='REJECT'),0) reject, COALESCE(SUM(status='PENDING'),0) pending,
      COALESCE(SUM(check_in='CHECKED_IN'),0) checked_in,
      COALESCE(SUM(check_in='CHECKED_IN' AND status='ACCEPTED'),0) checked_in_accepted,
      COALESCE(SUM(viewed_at IS NOT NULL AND status='PENDING'),0) viewed_pending,
      COALESCE(SUM(email IS NULL),0) no_email,
      COALESCE(SUM(email_status='SENT'),0) sent, COALESCE(SUM(email_status='FAILED'),0) failed,
      COALESCE(SUM(email_status IN ('QUEUED','SENDING')),0) queued,
      COALESCE(SUM(email_status='NOT_SENT' AND email IS NOT NULL),0) not_sent
    FROM guests`).get() as any;
  const total = t.total;
  return {
    total,
    rsvp: {
      accepted: { count: t.accepted, pct: pct(t.accepted, total) },
      pending: { count: t.pending, pct: pct(t.pending, total) },
      reject: { count: t.reject, pct: pct(t.reject, total) },
      responded: { count: t.accepted + t.reject, pct: pct(t.accepted + t.reject, total) },
    },
    view: {
      pending: t.viewed_pending, // đã mở thiệp nhưng chưa xác nhận
      responded: t.accepted + t.reject,
      unseen: t.pending - t.viewed_pending,
      pct: pct(t.viewed_pending + t.accepted + t.reject, total),
    },
    checkIn: {
      checked: t.checked_in, notChecked: total - t.checked_in, pct: pct(t.checked_in, total),
      acceptedChecked: t.checked_in_accepted, acceptedNotChecked: t.accepted - t.checked_in_accepted,
      acceptedPct: pct(t.checked_in_accepted, t.accepted),
    },
    email: {
      sent: t.sent, failed: t.failed, queued: t.queued, notSent: t.not_sent, noEmail: t.no_email,
      sentPct: pct(t.sent, total - t.no_email),
    },
    byOrganization: group('organization'),
    byDepartment: group('department'),
    byRole: group('guest_role'),
  };
}
