# Hiện trạng hệ thống — INSPIRE HOMESTAY & COFFEE

Tài liệu phản ánh đúng mã nguồn tại commit `050ce68` (`D:\_Project Inspire NLinh`). Không chứa suy đoán hay đề xuất tính năng chưa duyệt.

## 1. Kiến trúc & Công nghệ

- **Stack:** React `19.2.6`, TypeScript `5.9.3`, `vinext` (`1.0.0-beta.5`) trên Vite `8.0.13`, Cloudflare Workers (`worker/index.ts`), Drizzle ORM (`0.45.2`).
- **Database:** Cloudflare D1 (binding `DB` trong `.openai/hosting.json`), schema SQLite tại `db/schema.ts` và migration `drizzle/0000_cute_viper.sql`.
- **Storage:** Cloudflare R2 (binding `BUCKET`):
  - Ảnh phòng công khai: `room-{1..9}-{uuid}.jpg` (phục vụ qua `GET /api/room-photo`).
  - Hồ sơ khách riêng tư: `private-booking/{id}/{uuid}/{cccd|receipt}` (chỉ admin đọc qua `GET /api/booking-document`).
- **Local dev:** Miniflare lưu D1/R2 cục bộ trong `.wrangler/state/v3/` với placeholder `database_id: 00000000-0000-4000-8000-000000000000`.

## 2. Bản đồ file chính

| Thành phần | File | Vai trò |
|---|---|---|
| Trang chủ khách | `app/page.tsx` | Tìm phòng, lọc tiện ích, gallery ảnh, modal đặt phòng, QR giữ phòng 20 phút, upload CCCD/biên lai, đặt BBQ riêng |
| Trang quản trị | `app/admin/page.tsx` | 4 tab: Yêu cầu đặt, Lịch khóa phòng, Phòng & giá, Dịch vụ; nút Đăng nhập/Đăng xuất |
| Layout & CSS | `app/layout.tsx`, `app/globals.css` | Font Nunito/Caveat local, bảng màu mint/xanh chanh, responsive CSS thuần |
| Thương hiệu | `components/inspire-brand.tsx` | Logo chữ viết tay Inspire + biểu tượng mái nhà & lá |
| Quy tắc nghiệp vụ dùng chung | `lib/inspire.ts` | 9 phòng seed, bảng giá, combo, ăn sáng 50.000đ, `initialBlocks`, `holdMinutes = 20`, `canBookPlan()`, `period()`, `vietnamNow()` |
| Logic server & SQL nguyên tử | `lib/server-inspire.ts` | `settings()`, `getBlocks()`, `admin()`, `activeBookingSql()`, `noBlockOverlapSql()`, `isCompletedRoomBooking()`, `completedBookingSql()` |
| API dữ liệu công khai | `app/api/data/route.ts` | `GET`: trả `rooms`, `services`, `busy` (booking đang chiếm lịch + blocks) |
| API đặt phòng | `app/api/booking/route.ts` | `POST` JSON (hold / release / BBQ riêng), `POST` multipart (hoàn tất `holding -> pending`, upload R2) |
| API quản trị | `app/api/admin/route.ts` | `GET` (danh sách đơn kèm `isIncompleteHold`), `POST` (`room`, `services`, `blocks`, `deleteDocs`, `status`) |
| API ảnh phòng | `app/api/room-photo/route.ts` | `GET` công khai, `POST` admin upload JPEG ≤ 1.5 MB |
| API hồ sơ riêng tư | `app/api/booking-document/route.ts` | `GET` chỉ admin (`Cache-Control: private, no-store`, `CSP: default-src 'none'`) |
| Schema DB | `db/schema.ts` | 3 bảng: `rooms(id, data)`, `config(key, value)`, `bookings(id, room, start, end, status, data, created)` |
| Regression test | `scripts/test-booking-conflicts.mjs` | Script Node thuần kiểm thử xung đột, lifecycle BUG-010, TECH-002 |

## 3. Nghiệp vụ & Dữ liệu đang vận hành

### Bảng giá (VND) theo `lib/inspire.ts`

| Combo | Phòng 01 | Phòng 02–08 | Phòng 09 |
|---|---:|---:|---:|
| 4 giờ | 280.000 | 230.000 | Không áp dụng |
| 8 giờ | 420.000 | 350.000 | Không áp dụng |
| Qua đêm (`21:00 – 11:00`) | 320.000 | 280.000 | Không áp dụng |
| Ngày đêm (`14:00 – 11:00`) | 600.000 | 500.000 | 700.000 |

- 9 phòng, mỗi phòng `50 m²`, giường mặc định `1,8 × 2 m`. Phòng 08 (1 giường) và Phòng 09 (2 giường) có WC riêng bên ngoài.
- Ăn sáng tùy chọn cho combo `daynight`: Bún riêu, Hủ tíu, Cơm sườn — `50.000 đ/phần` (cộng vào tổng chuyển khoản).
- BBQ: tùy chọn `liên hệ` (lưu chung đơn phòng, không cộng tiền chuyển khoản) hoặc đặt riêng (`room = null`).
- Khóa lịch seed (`initialBlocks`): Phòng 07 kín đến hết `10/01/2027`; Phòng `1, 2, 3, 4, 6` khóa `31/12/2026 14:00 – 01/01/2027 11:00`.
- Ảnh tĩnh sẵn có trong `public/room-photos/`: Phòng 01 (5), Phòng 02 (5), Phòng 03 (5), Phòng 06 (4). Phòng 04, 05, 07, 08, 09 chưa có ảnh trong repo local.

### Cơ chế xác thực & phân quyền

- **Production:** Dựa vào header `oai-authenticated-user-id` và SHA-256 của `oai-authenticated-user-email` do ChatGPT Sites cấp (`lib/server-inspire.ts`).
- **Development local:** `sites({ mockAuth: !managedLinux })` (`scripts/vite/sites-vite-plugin.ts`) cấp cookie `HttpOnly` và đối chiếu `env.LOCAL_DEV_ADMIN_UID` / `env.LOCAL_DEV_ADMIN_EMAIL` trong `.dev.vars` bên trong nhánh `if (import.meta.env.DEV)` (đã xác minh bị loại bỏ khỏi `dist/`).

### Chất lượng kỹ thuật tại mốc `050ce68`

- TypeScript (`tsc --noEmit`): **0 lỗi**.
- ESLint (7 file source chính): **0 lỗi**, **7 cảnh báo** `@next/next/no-img-element` (giữ có chủ đích cho Vinext/Cloudflare Workers/R2).
- Production build (`npm.cmd run build`): **PASS**.
- Regression test (`scripts/test-booking-conflicts.mjs`): **PASS** (bao gồm 16 case Task 006, 2 case T06-EXTRA, BUG-010, TECH-002).
