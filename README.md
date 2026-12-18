# YNPT 2026 – YEP Guest Manager (Node.js)

Bản viết lại bằng **Node.js + TypeScript + Express + SQLite** của dự án Laravel `events` (quản lý khách mời Year End Party), có nâng cấp: giao diện mới, import Excel/CSV/JSON, hàng đợi gửi mail, gửi từng người / hàng loạt và bảng thống kê.

## Cài đặt & chạy local

Yêu cầu: Node.js ≥ 18 (đã thử trên Node 20).

```powershell
npm install
copy .env.example .env      # rồi sửa .env (ít nhất SESSION_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD)
npm run dev                 # chạy dev (tự reload) tại http://localhost:3000
```

- Lần chạy đầu, nếu chưa có user nào, hệ thống tự tạo admin từ `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
- Dữ liệu demo (24 khách): `npm run seed`.
- Production: `npm run build` rồi `npm start`.
- Kiểm thử end-to-end: `npm test` (dùng DB tạm, port 3999).

Trang quản trị: `http://localhost:3000/` (đăng nhập) · Thư mời công khai: `/invite/{mã}`.

## Biến môi trường (`.env`)

| Biến | Ý nghĩa |
|---|---|
| `PORT`, `APP_URL` | Cổng và URL công khai – **APP_URL dùng để sinh link mời trong email/QR**, hãy đặt đúng domain khi deploy |
| `SESSION_SECRET` | Chuỗi bí mật ký cookie đăng nhập (bắt buộc đổi) |
| `ALLOW_REGISTER` | `true` để mở đăng ký admin (source cũ cho đăng ký tự do; mặc định tắt để an toàn) |
| `ADMIN_*` | Tài khoản admin tạo lần đầu |
| `DB_PATH` | File SQLite (mặc định `./data/yep.db`) |
| `MAIL_DRIVER` | `log` = không gửi thật, lưu HTML vào `storage/mail-log/` (test) · `smtp` = gửi thật |
| `SMTP_HOST/PORT/SECURE/USER/PASS` | **Cần điền thật** khi `MAIL_DRIVER=smtp` (Gmail: smtp.gmail.com, 587, App Password) |
| `MAIL_FROM_NAME`, `MAIL_FROM_ADDRESS` | Người gửi |
| `MAIL_RATE_PER_MINUTE`, `MAIL_MAX_RETRIES` | Giới hạn tốc độ gửi và số lần thử lại khi lỗi |
| `EVENT_*` | Tên/ngày giờ/địa điểm/bản đồ/hạn xác nhận/liên hệ của sự kiện (hiện trên mail & trang mời). Chương trình (schedule) sửa trong `src/config.ts` |

> Giá trị `EVENT_*` mặc định lấy từ source cũ (YEP 2025, 10/01/2026) – hãy cập nhật cho sự kiện thật.

## Cấu trúc

```
src/
  server.ts            Express app, static, route trang
  config.ts            Đọc .env, thông tin sự kiện
  db.ts                SQLite (better-sqlite3), tạo bảng users / guests / email_logs
  routes/api.ts        Toàn bộ REST API (public + admin)
  services/            auth, guests, importer, mail, queue, stats
  scripts/seed.ts      Dữ liệu demo
public/
  admin.html + js/admin.js + css/app.css     SPA quản trị (không cần build, i18n VI/EN, sáng/tối)
  invite.html + js/invite.js + css/invite.css  Trang thư mời cá nhân
tests/smoke.test.ts    Test e2e
```

## Import & gửi mail

- **Định dạng**: `.xlsx`, `.xls`, `.csv` (UTF‑8, có/không BOM), `.json` (mảng đối tượng hoặc `{"guests":[...]}`). Tối đa 5MB / 5000 dòng. Có nút tải file mẫu.
- **Cột nhận diện** (không phân biệt hoa/thường, dấu): Họ tên*, Xưng hô, Vai trò/Chức vụ, Tổ chức/Công ty, Phòng ban, Email, SĐT, Nội dung/Ghi chú (tùy chọn: Trạng thái, Check-in).
- **Luồng**: chọn file → xem trước (OK / Lỗi / Trùng, thiếu email, cảnh báo) → Import chỉ các dòng hợp lệ (server kiểm tra lại) → tự sinh `invite_code` 16 ký tự duy nhất → nếu bật “Tự động gửi”, tất cả khách vừa import có email được đưa vào hàng đợi.
- **Hàng đợi**: trạng thái lưu trong DB (`NOT_SENT → QUEUED → SENDING → SENT | FAILED`), gửi tuần tự giãn cách theo `MAIL_RATE_PER_MINUTE`, tự thử lại khi lỗi, khởi động lại server vẫn tiếp tục. Thanh tiến độ hiện ở góc dưới màn hình.
- **Gửi từng người**: nút máy bay giấy trên mỗi dòng (gửi lại được). **Gửi hàng loạt**: nút “Gửi email hàng loạt” – chọn Chưa gửi / Tất cả có email / Đang Pending / Gửi lỗi / Dòng đã chọn, có hộp xác nhận.

## Thống kê (tab Tổng quan)

Tổng khách; RSVP Accepted/Pending/Reject (số lượng + %); check-in (đã/chưa, và trên số đã xác nhận); trạng thái email (đã gửi/lỗi/đang chờ/chưa gửi/không có email); dự kiến suất ăn/chỗ ngồi (tối thiểu = Accepted, tối đa = Accepted+Pending); phân tích theo Tổ chức / Phòng ban / Vai trò.

## Ghi chú bảo mật

Thư viện `xlsx` (SheetJS 0.18.5 trên npm) có cảnh báo `npm audit` về file độc hại; endpoint import chỉ dành cho admin đã đăng nhập và giới hạn 5MB. Nếu cần chặt hơn, hãy thay bằng bản SheetJS CDN mới nhất.

## Thiệp mời mới

Thư gửi từ trang admin dẫn tới `APP_URL/thiep/?g=MÃ_MỜI` (giao diện ở `thiep-server/public`), xác nhận của khách lưu vào database của app. Chỉ cần chạy server này, không cần chạy `thiep-server/server.js`.

- Nội dung thư: `thiep-server/tools/email-template.html`.
- Ngày giờ, địa điểm trên thiệp: sửa trong `thiep-server/public/index.html`.
