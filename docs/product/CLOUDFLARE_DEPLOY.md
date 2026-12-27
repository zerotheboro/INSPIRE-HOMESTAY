# Hướng dẫn triển khai Cloudflare Workers độc lập — INSPIRE HOMESTAY & COFFEE

## Pipeline bắt buộc (không dùng OpenNext/@opennextjs/cloudflare)

Repository này sử dụng **Vinext + Cloudflare Vite plugin**, không phải Next.js/OpenNext.
Do đó không dùng `@opennextjs/cloudflare`, không dùng lệnh/adapter tạo `.open-next`,
không dùng Next build preset và không dùng lệnh đọc `.next/server/middleware-manifest.json`.

Lệnh build native của repository là `npm run build`. Lệnh này chạy Vinext/Vite và tạo:

- `dist/server/index.js`
- `dist/client/`
- `dist/server/wrangler.json` (cấu hình local/dev)

Đối với Workers Builds/CI, dùng cấu hình production riêng:

| Setting | Giá trị |
|---|---|
| Root directory | `/` (repository root) |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy --config wrangler.production.jsonc` |
| Node.js | `22.13.0` hoặc mới hơn (khuyến nghị `22.22.0` nếu runtime có sẵn) |

### Cấu hình production hiện tại

- Worker: `inspire-homestay`
- D1 binding: `DB`
- D1 database: `inspire-homestay-db`
- D1 database ID: `77cc3a07-ef05-4b1f-a93b-23b757c38374`
- R2 binding: `BUCKET`
- R2 bucket: `inspire-homestay-documents`
- Custom-domain routes: intentionally disabled

Migrations nằm trong `drizzle/` và được khai báo qua `migrations_dir` trên binding D1.
Trước khi deploy production, apply migrations từ tài khoản Cloudflare đúng:

```powershell
npx wrangler d1 migrations apply inspire-homestay-db --remote --config wrangler.production.jsonc
```

Không apply migrations hoặc deploy cho tới khi đã xác nhận tài nguyên thuộc tài khoản
được phép; không thay đổi INSPIRE AI.

Không cấu hình Framework preset là Next.js/OpenNext; chọn custom/none nếu dashboard yêu cầu.
Không thêm một bước build Next/OpenNext sau `npm run build`.
Production deploy phải dùng `wrangler.production.jsonc`, không dùng
`dist/server/wrangler.json` hoặc cấu hình Pages/Next/OpenNext.

Bindings bắt buộc cho chức năng đầy đủ:

- D1 binding `DB`, database được khai báo trong `wrangler.production.jsonc`.
- R2 binding `BUCKET` để CCCD/biên lai và room-photo upload/get/delete hoạt động.
  Tạo bucket riêng, giữ Public Access OFF, và thêm binding/bucket name thực tế.
- `TRUST_CHATGPT_SITES_AUTH=false`.

Cloudflare dashboard có thể hiển thị bindings riêng; bindings trong production
Wrangler config phải khớp với binding name (`DB`, `BUCKET`) và không được trỏ tới
database/bucket của dự án INSPIRE AI khác. Nếu dashboard bindings và file config
cùng quản lý binding, dùng một nguồn chính thống nhất để tránh override.

> **Lưu ý an toàn:** Không chạy `wrangler deploy` khi chưa hoàn tất kiểm tra backup, đồng bộ lịch đang bán và được Product Owner duyệt go-live.

---

## 1. Đánh giá hạ tầng Cloudflare: Gói Free ($0) hay gói Paid ($5/tháng)?

Với quy mô **homestay 9 phòng** (lưu lượng thực tế vài trăm đến vài nghìn lượt truy cập/ngày):

| Thành phần | Gói Cloudflare Free ($0/tháng) | Gói Workers Paid ($5/tháng ~125k đ) | Đánh giá cho Inspire |
|---|---|---|---|
| **Workers Requests** | 100.000 requests/ngày | 10 triệu requests/tháng | Free thừa sức đáp ứng |
| **Workers CPU Time** | **10 ms CPU / request** | **30 giây CPU / request** | **Điểm cần lưu ý nhất:** React 19 SSR + đăng nhập `PBKDF2 100.000 vòng` (WebCrypto) đôi lúc có thể chạm ngưỡng 10ms ở gói Free gây lỗi `Error 1102` |
| **Cloudflare D1 (SQLite)** | 5 triệu reads/ngày · 100k writes/ngày · 5 GB | 25 tỷ reads · 50 triệu writes/tháng | Free rất dư (1 năm dữ liệu chỉ vài MB) |
| **Cloudflare R2 (Ảnh & CCCD)** | 10 GB lưu trữ · 0đ phí egress *(cần gắn thẻ để kích hoạt)* | Tính theo mức vượt 10 GB ($0.015/GB) | Free dư dùng nếu định kỳ dọn ảnh CCCD cũ sau đối soát |
| **Custom Domain & SSL** | Miễn phí trên Cloudflare DNS | Miễn phí trên Cloudflare DNS | Chỉ tốn phí mua tên miền (~250k–350k đ/năm) |

### Khuyến nghị thực tế
1. **Giai đoạn staging / chạy thử nghiệm ban đầu:** Dùng **gói Free ($0/tháng)** để kiểm thử toàn bộ luồng đặt phòng, đăng nhập, upload R2 và Custom Domain. *(Cloudflare vẫn yêu cầu gắn thẻ thanh toán để bật dịch vụ R2, nhưng không trừ tiền trong hạn mức miễn phí 10 GB/tháng.)*
2. **Giai đoạn vận hành bán phòng chính thức:** Nếu theo dõi Logs trên Cloudflare thấy bất kỳ lỗi `1102 (Worker exceeded CPU time limit)` nào khi khách tải trang hoặc nhân viên đăng nhập, hãy bật **Workers Paid (`$5/tháng`)** — chi phí cố định rất nhỏ nhưng loại bỏ hoàn toàn rủi ro nghẽn CPU vào cuối tuần/lễ Tết.

---

## 2. Chuẩn bị tài nguyên Cloudflare Production (chỉ làm 1 lần)

Đăng nhập Wrangler CLI trên máy quản trị:

```powershell
npx.cmd wrangler login
```

### Bước 2.1 — Tạo D1 Database production & R2 Bucket production

```powershell
# Tạo D1 database production (copy giá trị database_id trả về)
npx.cmd wrangler d1 create inspire-homestay-db

# Tạo R2 bucket production (KHÔNG bật Public Access vì chứa ảnh CCCD & biên lai)
npx.cmd wrangler r2 bucket create inspire-homestay-r2
```

### Bước 2.2 — Điền cấu hình vào `wrangler.production.jsonc`

Mở [wrangler.production.jsonc](../../wrangler.production.jsonc) và thay:
1. `"database_id": "REPLACE_WITH_CLOUDFLARE_D1_DATABASE_ID"` bằng UUID thật vừa nhận ở Bước 2.1.
2. Đảm bảo `"TRUST_CHATGPT_SITES_AUTH": "false"` được giữ nguyên (tắt hoàn toàn nhận diện qua header `oai-authenticated-user-*`, chỉ chấp nhận cookie phiên `inspire_session` `HttpOnly; Secure; SameSite=Lax` xác thực từ D1).
3. **Custom Domain:** Chỉ sau khi tên miền mới đã thuộc tài khoản/zone Cloudflare riêng và được chủ sở hữu phê duyệt, mới bỏ comment khối `routes` trong `wrangler.production.jsonc` và thay bằng tên miền mới (không dùng hoặc thay đổi domain đang thuộc dự án INSPIRE AI hiện hữu). Cloudflare tự động cấp chứng chỉ SSL HTTPS.

---

## 3. Quy trình Migrate dữ liệu & Cutover an toàn trước khi Deploy

### Bước 3.1 — Backup toàn bộ dữ liệu cũ (BẮT BUỘC)

Nếu đang có dữ liệu vận hành trên bản cũ:
1. Export toàn bộ bảng `rooms`, `config`, `bookings` từ D1 cũ ra file `.sql` và cất **ngoài thư mục Git**.
2. Sao lưu các ảnh phòng đã upload và hồ sơ khách đang chờ đối soát trên R2 cũ.

### Bước 3.2 — Chạy Migration không phá hủy lên D1 Production

```powershell
# 1. Tạo 3 bảng lõi (chỉ chạy cho D1 mới tinh; nếu D1 đã có dữ liệu cũ thì BỎ QUA file 0000)
npx.cmd wrangler d1 execute DB --remote --config wrangler.production.jsonc --file drizzle/0000_cute_viper.sql

# 2. Tạo 2 bảng xác thực độc lập users & sessions (an toàn, dùng IF NOT EXISTS)
npx.cmd wrangler d1 execute DB --remote --config wrangler.production.jsonc --file drizzle/0001_auth_users_sessions.sql
```

### Bước 3.3 — Kiểm tra xung đột đệm dọn phòng 60 phút trên dữ liệu cũ (chỉ đọc)

Trước khi mở bán bản mới trên D1 có sẵn booking cũ, chạy truy vấn **chỉ đọc** để kiểm tra xem có cặp đơn cũ nào cách nhau dưới 60 phút hay không (không tự động hủy đơn đã xác nhận):

```powershell
npx.cmd wrangler d1 execute DB --remote --config wrangler.production.jsonc --command "SELECT a.id AS booking_a, b.id AS booking_b, a.room, a.end AS a_end, b.start AS b_start FROM bookings a JOIN bookings b ON a.room = b.room AND a.id <> b.id WHERE a.status IN ('pending','confirmed') AND b.status IN ('pending','confirmed') AND a.end <= b.start AND strftime('%Y-%m-%dT%H:%M', a.end, '+60 minutes') > b.start;"
```

### Bước 3.4 — Build & Deploy khi PO phê duyệt

```powershell
# 1. Build bản production sạch (xác minh 0 lỗi và không rò rỉ biến dev)
npm.cmd run build

# 2. Deploy lên Cloudflare Workers bằng cấu hình production riêng
npx.cmd wrangler deploy --config wrangler.production.jsonc
```

> **Quy tắc cắt chuyển (Cutover):** Khóa nhận đơn trên website cũ trước khi mở tên miền chính cho bản mới, đảm bảo không có hai hệ thống chạy song song hai lịch độc lập.

---

## 4. Quy trình cấp tài khoản Chủ homestay & Lễ tân / Nhân viên

### Bước 4.1 — Cấp tài khoản Chủ homestay (`owner`) đầu tiên qua CLI

Mật khẩu được đọc từ biến môi trường (tối thiểu 8 ký tự, băm `PBKDF2-SHA256` 100.000 vòng, không lưu trong source code):

**Trên máy local (để thử nghiệm ngay tại `http://127.0.0.1:5173/admin`):**

```powershell
$env:ADMIN_SEED_PASSWORD="MatKhauManhCuaChuHomestay!"
node scripts/seed-admin-user.mjs --email chu@inspire.vn --name "Chủ Inspire" --role owner
Remove-Item Env:ADMIN_SEED_PASSWORD
```

**Trên Cloudflare D1 Production (khi đã tạo D1 & điền `wrangler.production.jsonc`):**

```powershell
$env:ADMIN_SEED_PASSWORD="MatKhauManhCuaChuHomestay!"
node scripts/seed-admin-user.mjs --remote --config wrangler.production.jsonc --email chu@inspire.vn --name "Chủ Inspire" --role owner
Remove-Item Env:ADMIN_SEED_PASSWORD
```

### Bước 4.2 — Cấp tài khoản Lễ tân (`receptionist`) & Nhân viên (`staff`) trực tiếp trên `/admin`

Sau khi Chủ homestay đăng nhập tại `/admin` → mở tab **Nhân sự**:
1. **Tạo tài khoản Lễ tân (`receptionist`):**
   - Dùng cho nhân sự trực quầy check-in / check-out, nhận đơn Zalo/Facebook/SĐT/walk-in, xem & đối soát CCCD/biên lai, cộng phụ thu thêm giờ `50.000 đ/giờ`, xử lý hủy bảo lưu 30 ngày và cập nhật dọn phòng.
   - **Bị chặn `HTTP 403`** tại: tab **Báo cáo doanh thu**, sửa giá/phòng/ảnh, lịch khóa phòng, dịch vụ, xóa tài liệu R2 và quản lý nhân sự.
2. **Tạo tài khoản Nhân viên buồng phòng (`staff`):**
   - Chỉ thấy lịch phòng trống (ẩn toàn bộ họ tên, SĐT, ghi chú, tổng tiền khách) và tab **Dọn phòng** (`Sạch` / `Chưa dọn` / `Đang dọn` / `Bảo trì`).
   - **Bị chặn `HTTP 403`** tại toàn bộ thao tác đơn đặt, CCCD/biên lai và báo cáo.
3. Khi nhân sự nghỉ việc hoặc quên mật khẩu, Chủ homestay chỉ cần bấm **Khóa tài khoản** hoặc **Đổi mật khẩu** trong tab **Nhân sự** — mọi phiên đăng nhập cũ của nhân sự đó bị thu hồi ngay lập tức trên D1.
