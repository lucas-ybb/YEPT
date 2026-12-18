# Thiệp mời Year End Party 2026

Gói thiệp tự chạy trên server riêng. Gói gồm:

- Trang thiệp có cửa công nghệ mở bằng nút chip HC, đoạn phim mở màn ngựa → mắt → dê, nhạc, đếm ngược và hái lộc.
- Nút **Xác nhận tham dự**. Khách bấm một lần là lưu lên server.
- **Link mời riêng cho từng khách** để gửi qua email. Khách bấm vào sẽ thấy "Kính gửi + tên mình".
- Trang **danh sách tham dự** cho ban tổ chức tại `/#danh-sach`, có mã quản trị bảo vệ.

Chỉ cần **Node.js 18 trở lên**, không phải cài thêm thư viện nào.

```
thiep-server/
  server.js                 máy chủ (web + API lưu xác nhận)
  public/                   trang thiệp, ảnh, phim mở màn (images/intro.mp4)
  guests.csv                danh sách khách mời (bạn sửa file này)
  tools/make-links.js       tạo link mời riêng + email cho từng khách
  tools/email-template.html mẫu email
  data/                     tự sinh: guests.json, rsvp.json, admin-key.txt
  out/                      tự sinh: links.csv, emails/
```

## 1. Chạy thử trên máy

```
node server.js
```

Mở http://localhost:8080. Cửa sổ dòng lệnh sẽ in ra **mã quản trị**. Mã này cũng được lưu trong `data/admin-key.txt`.

## 2. Tạo link mời và email

1. Sửa `guests.csv`. Có thể sửa bằng Excel, rồi lưu dạng *CSV UTF-8*. Cần 2 cột:

   ```
   Họ tên,Email
   Anh Nguyễn Văn A,a@congty.vn
   Chị Trần Thị B,b@congty.vn
   ```

   Cách xưng hô trong cột Họ tên ("Anh…", "Chị…") sẽ hiện y nguyên trên thiệp và trong email.

2. Chạy lệnh với **địa chỉ web thật** của thiệp:

   ```
   node tools/make-links.js https://thiep.congty.vn
   ```

3. Lệnh sẽ tạo ra:
   - `out/links.csv`: Họ tên, Email, Link. Dùng file này để trộn thư (mail merge) trong Gmail hoặc Outlook.
   - `out/emails/001-…html`: email đã điền sẵn tên và link cho từng người.
   - `data/guests.json`: server đọc file này để nhận ra khách. **Phải có file này trên server.**

Thêm khách thì sửa `guests.csv` rồi chạy lại lệnh. Khách cũ **giữ nguyên link**, khách mới được thêm link mới.

## 3. Đưa lên server

Chép cả thư mục lên server, bao gồm `data/guests.json`. Sau đó chạy:

```
PORT=8080 ADMIN_KEY=mat-khau-rieng BASE_URL=https://thiep.congty.vn node server.js
```

| Biến | Ý nghĩa |
|---|---|
| `PORT` | Cổng chạy, mặc định 8080 |
| `ADMIN_KEY` | Mã xem danh sách. Bỏ trống thì server tự tạo và lưu vào `data/admin-key.txt` |
| `BASE_URL` | Địa chỉ web thật, dùng cho ảnh xem trước khi dán link vào Zalo, Messenger hay email |
| `ALLOW_OPEN` | `1` (mặc định): ai có link chung cũng nhập tên để xác nhận được. `0`: chỉ link riêng mới xác nhận được |
| `DATA_DIR` | Thư mục lưu dữ liệu, mặc định `./data` |

Để server tự chạy lại khi khởi động lại máy, có thể dùng **pm2**:

```
npm i -g pm2
ADMIN_KEY=mat-khau-rieng BASE_URL=https://thiep.congty.vn pm2 start server.js --name thiep
pm2 save && pm2 startup
```

Nên đặt sau **Nginx có HTTPS**. Nhạc và video chạy tốt hơn trên https, và link trong email trông đáng tin hơn. Ví dụ cấu hình Nginx:

```
server {
  server_name thiep.congty.vn;
  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

HTTPS lấy miễn phí bằng `certbot --nginx -d thiep.congty.vn`.

## 4. Gửi email

Email không chạy được hình động hay 3D. Vì vậy mẫu email chỉ có **ảnh bìa** (cánh cửa đỏ và con dấu HC) cùng nút **"Mở thiệp & xác nhận tham dự"**. Khách bấm vào thì thiệp đầy đủ mở ra trên trình duyệt.

Có hai cách gửi:

- **Trộn thư (mail merge).** Dùng `out/links.csv` với tiện ích trộn thư của Gmail, hoặc Outlook (*Mailings → Start Mail Merge*). Chèn cột `Link` vào nút trong email.
- **Gửi từng email.** Mở file trong `out/emails/` bằng trình duyệt, bôi đen toàn bộ (Ctrl+A), chép (Ctrl+C) rồi dán vào khung soạn thư của Gmail hoặc Outlook.

Ảnh bìa trong email được tải từ `BASE_URL/images/email-cover.jpg`. Vì vậy **server phải chạy trước khi gửi email**.

## 5. Xem danh sách tham dự

Mở `https://thiep.congty.vn/#danh-sach` và nhập mã quản trị. Trang danh sách có:

- Số người tham dự, số chưa phản hồi, số đã hủy.
- Bộ lọc theo trạng thái.
- Nút sao chép để dán vào Excel, và nút tải file CSV.
- Tự cập nhật mỗi 15 giây.

Toàn bộ dữ liệu nằm trong `data/rsvp.json`. **Nhớ sao lưu thư mục `data/`.**

## Sửa nội dung thiệp

Ngày giờ, địa điểm và chương trình trong `public/index.html` vẫn là **thông tin mẫu**. Cần sửa ở ba chỗ:

- Phần chữ trong trang.
- Mốc đếm ngược `Date.UTC(2027,0,23,11,0,0)`, tức 18:00 giờ Việt Nam.
- Mẫu email `tools/email-template.html`.

Sửa xong mẫu email thì chạy lại `make-links.js` để tạo lại email.

## Phim mở màn

Mở cửa xong, một đoạn phim toàn màn hình chạy (11 giây, có nút **Bỏ qua**): ngựa 2026 và dê 2027 đứng dưới tháp đồng hồ,
kim chỉ nửa đêm, ngựa bay lên trời giữa pháo hoa, dê đội vương miện 2027. Phim hết thì mờ dần và thiệp hiện ra.

Phim là file `public/images/intro.mp4` (720×1280, giữ nguyên chất lượng bản gốc, bỏ tiếng, ~3.3 MB). Thiệp phát thẳng file này, không nhúng khung Pinterest.
Đầu thiệp là ảnh lớn `goat-2027.webp` (dê trắng 2027), có hiệu ứng phóng nhẹ và vệt sáng vàng lướt qua.
Nếu video không chạy được trong 3 giây, hoặc người xem bật "giảm chuyển động", thiệp hiện thẳng luôn.
Server trả video theo từng đoạn (Range) để Safari/iPhone phát được.

## Ghi công

Video mở màn và ảnh dê 2027 lấy từ Pinterest (pin 891501688762950236 và 623959723435556310). Cần kiểm tra quyền sử dụng với tác giả trước khi gửi thiệp ra ngoài.
