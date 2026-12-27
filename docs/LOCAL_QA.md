# Hướng dẫn QA Local — INSPIRE HOMESTAY & COFFEE

> Tài liệu này chỉ dành cho môi trường kiểm thử cục bộ (localhost).
> **Tuyệt đối không** dùng dữ liệu khách hàng thật, CCCD thật, biên lai thật hoặc chuyển khoản thật khi QA.

## 1. Cấu hình môi trường local (.dev.vars)

Để bật tài khoản quản trị thử nghiệm trên môi trường **development local** (không ảnh hưởng production build), tạo file `.dev.vars` tại thư mục gốc dự án (`D:\_Project Inspire NLinh\.dev.vars` — file này đã nằm trong `.gitignore`, không được commit):

```dotenv
LOCAL_DEV_ADMIN_UID=local_seedy
LOCAL_DEV_ADMIN_EMAIL=seedy@sites.test
```

- Nếu **không có** `.dev.vars` hoặc để trống một trong hai biến trên, đăng nhập `seedy@sites.test` sẽ bị từ chối (`HTTP 403`) theo đúng nguyên tắc mặc định từ chối (default-deny).
- Khối kiểm tra `LOCAL_DEV_ADMIN_*` trong `lib/server-inspire.ts` được bọc trong `if (import.meta.env.DEV)` nên bị loại bỏ hoàn toàn khi chạy `npm.cmd run build` (production bundle không chứa nhánh quyền admin development).

## 2. Lệnh khởi động website local

Trên Windows PowerShell (do ExecutionPolicy chặn `npm.ps1`, dùng `npm.cmd`):

```powershell
# Cài dependencies (chỉ cần chạy lần đầu hoặc khi đổi lockfile)
npm.cmd run install:ci

# Khởi động dev server (HMR, loopback)
npm.cmd run dev
```

Khởi tạo và chạy migration D1 local (chạy cho database local mới sau khi đã `npm.cmd run build`; luôn giữ `--local` và `--persist-to .wrangler/state`):

```powershell
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_cute_viper.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_auth_users_sessions.sql
```

## 3. URL localhost

- Trang khách hàng: `http://127.0.0.1:5173/` (hoặc `http://localhost:5173/`)
- Trang quản trị: `http://127.0.0.1:5173/admin` (hoặc `http://localhost:5173/admin`)
- API dữ liệu công khai: `http://127.0.0.1:5173/api/data`
- API xác thực nội bộ: `GET/POST /api/auth`
- API quản trị (yêu cầu phiên hợp lệ & kiểm tra RBAC theo vai trò): `GET/POST /api/admin`, `POST /api/room-photo`, `GET /api/booking-document`

## 4. Cơ chế xác thực & phân quyền 3 vai trò (RBAC)

### 4.1. Xác thực độc lập Cloudflare Workers (Email + Mật khẩu — chính)

- Mật khẩu lưu trong bảng `users` bằng `PBKDF2-SHA256` (`100.000` vòng, salt ngẫu nhiên 16 byte qua WebCrypto chuẩn).
- Phiên đăng nhập cấp cookie `inspire_session` (`HttpOnly; SameSite=Lax; Path=/`, tự gắn `Secure` trên HTTPS); bảng `sessions` chỉ lưu `SHA-256` của token.
- **Khởi tạo tài khoản `owner` đầu tiên trên D1 local** (dùng mật khẩu thử nghiệm qua biến môi trường, không lưu mật khẩu vào Git):

```powershell
$env:ADMIN_SEED_PASSWORD="<mat-khau-thu-nghiem-toi-thieu-8-ky-tu>"
node scripts/seed-admin-user.mjs --email owner@inspire.test --name "Chu Inspire QA" --role owner
Remove-Item Env:ADMIN_SEED_PASSWORD
```

- Mở `http://127.0.0.1:5173/admin`, nhập Email & Mật khẩu để đăng nhập.
- Trong tab **Nhân sự** (chỉ `owner`), có thể tạo thêm tài khoản thử nghiệm cho:
  - `owner` (*Chủ homestay*): toàn quyền quản lý đơn, dọn phòng, khóa lịch, sửa phòng/giá/ảnh, dịch vụ, xóa tài liệu R2, quản lý nhân sự và báo cáo.
  - `receptionist` (*Lễ tân*): xem/cập nhật trạng thái đơn đặt, xem ảnh CCCD/biên lai, cập nhật dọn phòng; bị chặn (`HTTP 403`) khi sửa giá/phòng/khóa lịch/dịch vụ, xóa tài liệu R2 hoặc quản lý nhân sự.
  - `staff` (*Nhân viên*): chỉ xem lịch phòng trống đã ẩn toàn bộ PII khách (không trả họ tên, SĐT, ghi chú, tổng tiền) và cập nhật trạng thái **Dọn phòng** (`clean` / `dirty` / `cleaning` / `maintenance`); bị chặn (`HTTP 403`) khi xem CCCD/biên lai hoặc sửa đơn.

### 4.2. Đăng nhập QA Dev nhanh qua `.dev.vars` (`mockAuth` — tương thích ngược)

- `vite.config.ts` vẫn hỗ trợ `sites({ mockAuth: !managedLinux })` trên loopback (xóa mọi header `oai-authenticated-user-*` giả mạo từ client).
- Khi có `.dev.vars` ở mục 1 và chưa có cookie `inspire_session`, truy cập `http://localhost:5173/signin-with-chatgpt?return_to=%2Fadmin` sẽ đăng nhập phiên QA dev với vai trò `owner` (`source: "dev_mock"`).
- Nếu đồng thời đăng nhập bằng form Email/Mật khẩu, phiên `inspire_session` luôn được ưu tiên để QA kiểm thử chính xác quyền `receptionist` và `staff`.
- Chạy bộ kiểm thử tự động E2E:

```powershell
node scripts/test-reports-012e.mjs
node scripts/test-ops-012d.mjs
node scripts/test-auth-rbac.mjs
node scripts/test-booking-conflicts.mjs
```

## 5. Xác nhận cấu hình D1 và R2 local

- **D1 local:** `dist/server/wrangler.json` dùng placeholder `database_id: "00000000-0000-4000-8000-000000000000"` (`database_name: "site-creator-d1"`), lưu SQLite cục bộ tại `.wrangler/state/v3/d1`.
- **R2 local:** `dist/server/wrangler.json` cấu hình `binding: "BUCKET"` (`bucket_name: "site-creator-r2"`), lưu cục bộ tại `.wrangler/state/v3/r2` qua Miniflare/Wrangler.
- Cả `.wrangler/` và `.dev.vars` đều nằm trong `.gitignore`; không có kết nối hoặc credentials production.

## 6. Cách tạo dữ liệu QA tách biệt

- Khi tạo booking test qua UI hoặc `POST /api/booking`, dùng tiền tố `TEST-QA` trong họ tên hoặc ghi chú (ví dụ `TEST-QA Khach A`), số điện thoại giả (ví dụ `0900000001`).
- Khi tạo lịch khóa phòng thử nghiệm trong tab **Lịch khóa phòng**, thêm ghi chú bắt đầu bằng `TEST-QA` để dễ nhận diện và gỡ bỏ sau kiểm thử.
- Không sử dụng số điện thoại, email, CCCD hoặc giao dịch ngân hàng thật.

## 7. Cách dọn dữ liệu QA an toàn

Xem danh sách booking hiện có trong D1 local:

```powershell
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --command "SELECT id, room, start, end, status, created FROM bookings ORDER BY created DESC;"
```

Xóa một đơn test cụ thể theo mã booking (luôn giữ `--local` và `--persist-to .wrangler/state`):

```powershell
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --command "DELETE FROM bookings WHERE id='INS-XXXXXXXX';"
```

Xóa tài liệu test (ảnh CCCD/biên lai giả) trên R2 local: có thể bấm nút **Xóa tài liệu** ngay trong tab **Yêu cầu đặt** trên `/admin` trước khi xóa bản ghi booking khỏi D1 local.

## 8. Cách kiểm thử upload bằng file giả

- Tạo 2 file ảnh giả (JPG, PNG hoặc WebP) dung lượng nhỏ (< 5 MB, ví dụ ảnh 1×1 pixel hoặc hình màu trơn).
- Chỉ dùng file ảnh giả cho ảnh CCCD và ảnh biên lai khi kiểm thử luồng `POST /api/booking` (multipart) và xem lại trên `/admin` qua `/api/booking-document`.
- Dọn sạch tài liệu và booking test sau khi hoàn tất QA.

## 9. Giới hạn còn tồn tại

- Trên môi trường production Cloudflare Workers độc lập, cần chạy migration `0000_cute_viper.sql` + `0001_auth_users_sessions.sql` và khởi tạo tài khoản `owner` đầu tiên trước khi bàn giao vận hành (xem `docs/product/RELEASE_CHECKLIST.md`).
- PowerShell Windows chặn `npm.ps1`, cần dùng `npm.cmd` / `npx.cmd`.
