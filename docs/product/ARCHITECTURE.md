# Thiết kế kiến trúc module — INSPIRE HOMESTAY & COFFEE (Task 009B)

Cập nhật: `2026-12-25` · Dựa trên toàn bộ quyết định đã chốt trong [OPEN_DECISIONS.md](OPEN_DECISIONS.md).
**Nguyên tắc cốt lõi:** Chia module rõ ràng theo **đúng 1 nguồn sự thật (Single Source of Truth)** để khi nghiệp vụ thay đổi (ví dụ đổi đệm dọn 60p → 30p, đổi phụ thu 50k → 70k, đổi hạn bảo lưu 30 → 60 ngày, đổi số Sales), chỉ cần sửa **1 file cấu hình duy nhất** thay vì dò sửa rải rác khắp codebase.

*(Giai đoạn này chỉ thiết kế, chưa chạy migration hay sửa code ứng dụng.)*

---

## 1. Cấu trúc module đề xuất (ít thay đổi nhất trên stack hiện tại)

Giữ nguyên React 19, TypeScript, Vinext/Vite, Cloudflare Workers, D1, R2, Drizzle. Tách `lib/` thành các module nhỏ, độc lập, dễ test:

```text
lib/
  policies.ts          # [1 NGUỒN SỰ THẬT] Mọi thông số nghiệp vụ có thể đổi:
                       #   HOLD_MINUTES=20, TURNOVER_BUFFER_MINUTES=60,
                       #   EXTRA_HOUR_FEE=50000, CANCEL_CREDIT_DAYS=30,
                       #   BREAKFAST_PRICE=50000, HOTLINE_PHONE="0937729001",
                       #   SALES_PHONE="0942073281", BOOKING_CHANNELS, ROLES
  inspire.ts           # Re-export constants tương thích ngược + types Room/Service/Block/Booking
  domain/
    availability.ts    # Pure functions tính khoảng chiếm lịch (gồm đệm dọn 60p),
                       #   xử lý qua đêm / qua năm (2026-12-31 -> 2027-01-01), nối giờ
    pricing.ts         # Tính tiền phòng, ăn sáng, phụ thu thêm giờ (50k/giờ), tổng CK
    lifecycle.ts       # Ma trận chuyển trạng thái hợp lệ (4 chiều) + kiểm tra hoàn tất đơn
  auth/
    roles.ts           # Ma trận phân quyền RBAC (owner / receptionist / staff) + helper can()
    session.ts         # Password hashing (PBKDF2/scrypt WebCrypto) + HMAC/DB session cookie
                       #   HttpOnly; Secure; SameSite=Lax cho Cloudflare Workers độc lập
  db/
    queries.ts         # SQL nguyên tử dùng chung: activeBookingSql, noBlockOverlapSql,
                       #   turnoverBufferSql, completedBookingSql (nhận phút đệm từ policies.ts!)
  server-inspire.ts    # Adapter mỏng kết nối Cloudflare env.DB/env.BUCKET + gọi module trên
```

### Lợi ích khi nghiệp vụ thay đổi
- Đổi **đệm dọn 60p → 30p/0p** → chỉ sửa `TURNOVER_BUFFER_MINUTES` trong `lib/policies.ts` (UI, SQL kiểm tra trùng, timeline và test tự đồng bộ).
- Đổi **phụ thu thêm giờ 50k** → chỉ sửa `EXTRA_HOUR_FEE` trong `lib/policies.ts`.
- Đổi **quyền nhân viên** → chỉ sửa ma trận trong `lib/auth/roles.ts`.
- Đổi **số Sales / hotline** → chỉ sửa `lib/policies.ts`.

---

## 2. Quy tắc đệm dọn phòng 60 phút (`D04`) & các edge case thời gian

### Công thức khoảng chiếm lịch
Với một booking phòng `B` có thời gian lưu trú `[B.start, B.end)` và đệm dọn `buf = 60 phút`:
- **Khoảng khách ở thực tế:** `[B.start, B.end)`
- **Khoảng khóa dọn phòng:** `[B.end, B.end + 60m)`
- **Khoảng chiếm bán phòng trên lịch:** `[B.start, B.end + 60m)`

Hai booking phòng `A` và `B` **xung đột** khi và chỉ khi:
```text
A.start < (B.end + 60m)  AND  (A.end + 60m) > B.start
```
*(Với SQLite D1: dùng `strftime('%Y-%m-%dT%H:%M', datetime(col, '+60 minutes'))` — xử lý đúng **qua ngày, qua tháng, qua năm** như `2026-12-31T23:30` → `2027-01-01T00:30`!)*

| Trường hợp | Ví dụ | Kết quả |
|---|---|---|
| Đặt nối sát giờ cũ | A: `08:00–12:00`, B: `12:00–16:00` | **TỪ CHỐI (`409`)** — thiếu 60p dọn |
| Đặt cách đúng 60 phút | A: `08:00–12:00`, B: `13:00–17:00` | **CHO PHÉP (`201`)** — vừa đủ đệm dọn `[12:00, 13:00)` |
| Qua đêm / qua năm | A: `31/12/2026 14:00 – 01/01/2027 11:00` | Đệm dọn `01/01/2027 11:00–12:00`; B sớm nhất `01/01/2027 12:00` |
| Combo 4h buổi tối | A: `17:00–21:00`, B: Qua đêm `21:00–11:00` | **TỪ CHỐI (`409`)** — cần trống 21:00–22:00 để dọn |
| Lịch khóa thủ công (`blocks`) | Khóa `09:00–15:00` | Tính đúng `[09:00, 15:00)` (không tự cộng đệm lên block) |
| Khách trả muộn / thêm giờ (`D06`) | Đơn A gia hạn thêm 2 giờ (`+100.000đ`) | Kiểm tra lại nguyên tử `[A.start, A.end_mới + 60m)` với đơn kế tiếp trước khi cho phép! |

> **Quan trọng (migration an toàn):** Trước khi bật `buf = 60` lên dữ liệu cũ đang chạy, chạy câu truy vấn chỉ đọc liệt kê các cặp đơn cũ cách nhau `< 60 phút` để admin nắm rõ — **không** tự động hủy đơn đã xác nhận.

---

## 3. Ma trận trạng thái 4 chiều (tách rõ để tránh xung đột nghiệp vụ)

Tách 4 chiều trong JSON `booking.data` (giai đoạn 1 chưa cần đổi cột bảng `bookings` gốc để bảo toàn dữ liệu cũ):

| Chiều | Giá trị | Ý nghĩa |
|---|---|---|
| **1. Booking (`status` cột chính)** | `holding`, `pending`, `confirmed`, `cancelled`, `credit_reserved`, `completed` | Giữ nguyên cột `status` SQLite để tương thích toàn bộ query cũ; thêm `credit_reserved` (hủy không hoàn, bảo lưu 30 ngày) và `completed` (đã trả phòng) |
| **2. Thanh toán (`paymentStatus`)** | `unpaid`, `pending_review`, `paid_full`, `credit_held` | Tách rõ `pending_review` (đã up biên lai) vs `paid_full` (đã đối soát sao kê) + theo dõi phụ thu `surchargeAmount` |
| **3. Hiện trạng phòng (`stayStatus`)** | `not_arrived`, `checked_in`, `checked_out` | Phản ánh thực tế vật lý tại homestay (khác với thời gian bán phòng trên lịch!) |
| **4. Dọn phòng (`cleanStatus`)** | `clean`, `dirty`, `cleaning`, `maintenance` | Lưu theo phòng (bảng `rooms.data`), cho phép vai trò `staff` cập nhật trạng thái dọn phòng |

**Chính sách hủy & bảo lưu 30 ngày (`D05`):**
- Khi admin hủy đơn **đã thanh toán (`paid_full`)**: không hoàn tiền mặt, ghi `creditAmount = total`, `creditExpiresAt = now + 30 ngày`, `status = 'credit_reserved'` (không chiếm lịch phòng nữa!).
- Khi khách liên hệ `0942 073 281` đặt lại trong hạn 30 ngày: admin tạo/gán đơn mới và ghi nhận đã sử dụng mã bảo lưu.

---

## 4. Ma trận phân quyền 3 vai trò (`D08`, `D11`) — Cloudflare Workers độc lập

| Quyền | `owner` *(Chủ homestay)* | `receptionist` *(Lễ tân)* | `staff` *(Nhân viên)* |
|---|:---:|:---:|:---:|
| Xem timeline 9 phòng & trạng thái trống | ✅ | ✅ | ✅ |
| Xem thông tin liên hệ khách (tên, SĐT, ghi chú) | ✅ | ✅ | ❌ |
| Tạo đơn thủ công (Zalo/FB/SĐT/walk-in) | ✅ | ✅ | ❌ |
| Xem & đối soát ảnh CCCD / biên lai | ✅ | ✅ | ❌ |
| Xác nhận đơn `paid_full` / hủy / bảo lưu 30 ngày | ✅ | ✅ *(theo cấu hình)* | ❌ |
| Cộng phụ thu thêm giờ (`50.000đ/giờ`) | ✅ | ✅ | ❌ |
| Cập nhật dọn phòng (`clean` / `dirty` / `cleaning`) | ✅ | ✅ | ✅ |
| Check-in / check-out khách | ✅ | ✅ | ❌ |
| Sửa phòng, giá combo, khóa lịch, dịch vụ | ✅ | ❌ | ❌ |
| Xóa tài liệu CCCD / biên lai trên R2 | ✅ | ❌ | ❌ |
| **Xem báo cáo doanh thu & công suất (`D11`)** | ✅ | ❌ *(API trả `403`)* | ❌ *(API trả `403`)* |
| Quản lý tài khoản nhân viên | ✅ | ❌ | ❌ |

### Thiết kế Auth độc lập cho Cloudflare Workers
- Thêm **2 bảng SQLite mới** (Drizzle migration `0001_auth_and_ops.sql`, **không phá hủy 3 bảng cũ**):
  - `users(id, email, name, role, password_hash, active, created_at)` — mật khẩu băm `PBKDF2-SHA256` kèm salt ngẫu nhiên bằng WebCrypto chuẩn (0 dependency ngoài).
  - `sessions(id_hash, user_id, expires_at, created_at)` — lưu SHA-256 của session token, cookie `HttpOnly; Secure; SameSite=Lax`.
  - *(Tùy chọn)* `audit_logs(id, actor_id, actor_role, action, target_type, target_id, summary, created_at)` để truy vết ai đổi giá/hủy đơn/xem CCCD.
- Tài khoản `owner` đầu tiên được tạo bằng script seed CLI cục bộ (không hardcode mật khẩu trong source).
- Giữ nhánh `import.meta.env.DEV` chỉ phục vụ QA local nếu cần, loại bỏ 100% khỏi bundle production.

---

## 5. Kế hoạch di trú dữ liệu cũ & Hoàn tác (Rollback)

1. **Nguyên tắc không phá hủy:** Không xóa, không đổi tên cột 3 bảng gốc (`rooms`, `config`, `bookings`). Mọi trường nghiệp vụ mới (`source`, `paymentStatus`, `stayStatus`, `surchargeAmount`, `creditExpiresAt`) nằm trong JSON `bookings.data` với fallback mặc định an toàn cho đơn cũ.
2. **Backup trước migration:** Export toàn bộ D1 hiện hành + snapshot R2 trước khi chạy `0001_auth_and_ops.sql`.
3. **Kiểm tra đơn cũ trước khi bật đệm 60 phút:** Chạy query chỉ đọc phát hiện mọi cặp đơn active cách nhau `< 60 phút`.
4. **Hoàn tác:** Nếu cần rollback, đặt `TURNOVER_BUFFER_MINUTES = 0` trong `lib/policies.ts` (1 dòng duy nhất!) hoặc revert commit; bảng `users`/`sessions` mới không ảnh hưởng gì tới bảng `bookings` cũ.

---

## 6. Lộ trình triển khai chia nhỏ (Task breakdown sau khi PO duyệt)

| Task | Phạm vi | Model gợi ý | Tiêu chí nghiệm thu chính |
|---|---|---|---|
| **012-A** | Tạo `lib/policies.ts` + điền số Sales **`0942 073 281`** + cập nhật chính sách bảo lưu 30 ngày & phụ thu 50k/giờ lên UI khách | Gemini Helium · Trung bình | 1 nguồn cấu hình duy nhất; hiển thị đúng `0937 729 001` (hotline) & `0942 073 281` (Sales/đổi lịch/đoàn/BBQ) |
| **012-B** | Áp dụng **đệm dọn phòng 60 phút** (`lib/domain/availability.ts` + SQL nguyên tử) & cập nhật `scripts/test-booking-conflicts.mjs` | Gemini Carbon · Cao | Đặt cách `< 60p` → `409`; cách `≥ 60p` → `201`; xử lý qua đêm/qua năm chính xác; 0 regression |
| **012-C** | Auth độc lập Cloudflare Workers (`users`, `sessions`, 3 vai trò `owner`/`receptionist`/`staff`, migration `0001`) | Gemini Neon · Cao | Đăng nhập/đăng xuất thật bằng cookie `HttpOnly`; `receptionist`/`staff` gọi API báo cáo & sửa giá → `403` |
| **012-D** | Admin Timeline 9 phòng theo giờ + tạo đơn thủ công (Zalo/FB/SĐT/walk-in) + phụ thu thêm giờ `50k/giờ` + bảo lưu 30 ngày | Gemini Carbon · Cao *(logic)* + Helium *(UI)* | Tạo đơn đa kênh dùng chung SQL nguyên tử; hiện rõ đệm dọn 60p trên timeline |
| **012-E** | Tab Báo cáo doanh thu & công suất theo giờ *(chỉ `owner`)* + trạng thái dọn phòng cho `staff` | Gemini Neon · Trung bình | `owner` xem được thực thu/bảo lưu/phụ thu/công suất/nguồn kênh; `receptionist`/`staff` bị chặn `403` |
