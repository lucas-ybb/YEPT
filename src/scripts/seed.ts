/* Tạo dữ liệu demo: npm run seed */
import '../db';
import { createGuest, emailTaken, guestSchema } from '../services/guests';
import { ensureAdminSeed } from '../services/auth';

ensureAdminSeed();
const orgs = ['Hachitech', 'Hidemium', 'Đối tác A'];
const depts = ['Kỹ thuật', 'Kinh doanh', 'Nhân sự', 'Marketing'];
const roles = ['Nhân viên', 'Trưởng phòng', 'Giám đốc', 'Khách VIP'];
const statuses = ['PENDING', 'ACCEPTED', 'REJECT', 'ACCEPTED'] as const;
let n = 0;
for (let i = 1; i <= 24; i++) {
  const email = `demo${i}@example.com`;
  if (emailTaken(email)) continue;
  createGuest(guestSchema.parse({
    full_name: `Khách Demo ${i}`, salutation: i % 2 ? 'Anh' : 'Chị', guest_role: roles[i % 4], organization: orgs[i % 3], department: depts[i % 4],
    email, phone: `09000000${String(i).padStart(2, '0')}`, status: statuses[i % 4], check_in: i % 5 === 0 ? 'CHECKED_IN' : 'NOT_CHECKED_IN',
  }));
  n++;
}
console.log(`Đã tạo ${n} khách mời demo.`);
