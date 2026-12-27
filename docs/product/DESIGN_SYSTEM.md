# Design System — INSPIRE HOMESTAY & COFFEE (Task 010)

> Phiên bản đề xuất cho giai đoạn redesign mobile-first.
> **Bảo toàn 100%:** Logo chữ viết tay Inspire + mái nhà & lá, font Nunito, bảng màu mint / xanh chanh, ảnh sân vườn thật (`/garden-cover.webp`), ảnh phòng thật (01, 02, 03, 06), mã VietQR gốc và toàn bộ nghiệp vụ đã nghiệm thu sau 8 vòng QA.
> **Không** dùng ảnh phòng khác thay thế phòng thiếu ảnh (04, 05, 07, 08, 09). **Không** tạo đánh giá khách giả.

---

## 1. Bản sắc thương hiệu & Token màu sắc

Mọi cặp màu chữ/nền chính được kiểm tra tối thiểu **WCAG AA ≥ 4.5:1** cho văn bản thường và **≥ 3:1** cho văn bản lớn / biểu tượng tương tác.

| Token CSS | Giá trị | Vai trò | Tương phản tham chiếu |
|---|---|---|---|
| `--color-brand-primary` | `#14683A` | Nút chính, giá phòng, tiêu đề nhấn, logo | Trắng `#FFFFFF` trên `#14683A`: **6.9:1 (AA/AAA)** |
| `--color-brand-primary-hover` | `#0E4F2B` | Trạng thái hover/active nút chính | Trắng `#FFFFFF` trên `#0E4F2B`: **9.5:1** |
| `--color-brand-deep` | `#123D27` | Tiêu đề lớn, chữ nhấn đậm | Trên `#F5F9EF`: **11.8:1** |
| `--color-brand-lime` | `#C9EF67` | Nút tìm kiếm nổi bật, điểm nhấn trẻ trung | `#123D27` trên `#C9EF67`: **9.3:1** |
| `--color-brand-lime-soft` | `#EBF8C6` | Thẻ combo đang chọn, chip lọc đang bật | `#173E29` trên `#EBF8C6`: **10.7:1** |
| `--color-brand-mint` | `#D8F4DF` | Gradient hero, panel trải nghiệm | `#173E29` trên `#D8F4DF`: **10.4:1** |
| `--color-bg-canvas` | `#F6FAF2` | Nền trang chính | `#173E29` trên `#F6FAF2`: **11.5:1** |
| `--color-bg-surface` | `#FFFFFF` | Card phòng, modal, bảng lịch admin | `#173E29` trên `#FFFFFF`: **12.2:1** |
| `--color-bg-subtle` | `#EEF5EA` | Ô tính trả phòng, nền phụ, tag tiện ích | `#234B34` trên `#EEF5EA`: **8.7:1** |
| `--color-text-ink` | `#173E29` | Văn bản chính | ≥ 11:1 trên nền sáng |
| `--color-text-muted` | `#4A6456` | Mô tả phụ, nhãn phụ (đậm hơn `#526B5C` cũ) | `#4A6456` trên `#FFFFFF`: **6.3:1 (AA)** |
| `--color-border` | `#D3E4D4` | Viền card, input, bảng | Rõ nét, nhẹ mắt |
| `--color-status-free-bg` | `#DCF4B6` | Badge `Còn trống` | Chữ `#164A2B`: **9.2:1** |
| `--color-status-busy-bg` | `#FDEEE3` | Badge `Không trống` / `Chỉ ngày đêm` | Chữ `#8A4319`: **6.1:1** |
| `--color-status-hold-bg` | `#FFF3CD` | Badge `Đang giữ 20p` / `Chờ đối soát` | Chữ `#6D4A00`: **7.4:1** |
| `--color-status-error-bg` | `#FDECEC` | Lỗi form / hết hạn / xung đột `409` | Chữ `#991B1B`: **7.1:1** |
| `--color-focus-ring` | `#2D8A4E` | Viền focus bàn phím (`outline: 3px solid; outline-offset: 2px`) | Luôn hiển thị rõ với `:focus-visible` |

---

## 2. Kiểu chữ (Typography)

- **Wordmark logo:** `Inspire Script` (`/fonts/inspire-caveat-bold.ttf`), `700`.
- **Chữ giao diện & tiêu đề:** `Nunito` (`/fonts/nunito-regular.ttf`, `/fonts/nunito-bold.ttf`), fallback `"Segoe UI", Arial, sans-serif`.
- **Số tiền & giờ:** Bật `font-variant-numeric: tabular-nums` để giá tiền (`600.000 đ`) và đồng hồ đếm ngược (`19:45`) không bị nhảy chiều ngang.

| Cấp độ | Mobile (`390px`) | Desktop (`1366px`) | Weight / Line-height |
|---|---|---|---|
| Display Hero (`h1`) | `34px` (`2.125rem`) | `52px` (`3.25rem`) | `800` / `1.12` |
| Section Heading (`h2`) | `24px` (`1.5rem`) | `34px` (`2.125rem`) | `800` / `1.18` |
| Card / Modal Title (`h3`) | `18px` (`1.125rem`) | `20px` (`1.25rem`) | `700` / `1.3` |
| Body | `15–16px` | `16px` | `400–600` / `1.55` |
| Caption / Meta / Badge | `13px` (`0.8125rem`) | `13–14px` | `600` / `1.4` |

*Không dùng cỡ chữ dưới `12px` cho nội dung cần đọc.*

---

## 3. Khoảng cách, Bo góc, Đổ bóng & Chuyển động

- **Thang khoảng cách (4px base):** `--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-5: 20px`, `--space-6: 24px`, `--space-8: 32px`, `--space-12: 48px`.
- **Vùng chạm tối thiểu (Touch target):** Mọi nút, chip lọc, input, tab, nút đóng modal tối thiểu **`44×44px`**, khoảng cách giữa 2 mục chạm liền kề tối thiểu `8px`.
- **Bo góc:** Input/Button nhỏ `12px`, Card phòng `20px`, Hero/Panel lớn `24–28px`, Pill CTA & Chip lọc `999px`.
- **Đổ bóng:**
  - `--shadow-card`: `0 6px 20px rgba(20, 104, 58, 0.08)`
  - `--shadow-panel`: `0 14px 36px rgba(20, 104, 58, 0.11)`
  - `--shadow-modal`: `0 24px 64px rgba(18, 61, 39, 0.24)`
- **Chuyển động:** Chỉ animate `transform`, `opacity`, `background-color`, `box-shadow` trong `160–240ms ease-out`. Bắt buộc tôn trọng `@media (prefers-reduced-motion: reduce)`.
- **Biểu tượng (Icons):** Dùng **SVG sắc nét (Lucide)** thay cho ký tự emoji/Unicode rời rạc (`♨`, `❄`, `◈`), icon trang trí luôn gắn `aria-hidden="true"`.

---

## 4. Bố cục Mobile-First & Breakpoints

| Breakpoint | Mục tiêu thiết bị | Lưới phòng | Thanh điều hướng | Modal đặt phòng |
|---|---|---|---|---|
| `< 640px` *(mặc định)* | `360px / 390px / 430px` | 1 cột | Header gọn (Logo + nút Quản lý), cuộn ngang chip lọc không vỡ | Bottom sheet / full-height modal dễ thao tác 1 tay |
| `640px – 1023px` | `768px` Tablet | 2 cột | Header đầy đủ hơn | Modal căn giữa `620px` |
| `≥ 1024px` | `1366px / 1920px` Desktop | 3 cột (`max-width: 1240px`) | Header sticky đủ 4 link + nút Quản lý | Modal căn giữa `640px` |

---

## 5. Danh mục Component cốt lõi

1. **Header & Brand (`InspireBrand`):** Nền kính mờ nhẹ (`rgba(255,255,255,0.92)`), không bị che mất focus khi cuộn (`scroll-padding-top: 84px`).
2. **Search & Combo Panel:**
   - 4 thẻ combo (`4 giờ`, `8 giờ`, `Qua đêm`, `Ngày đêm`) dạng 2×2 trên mobile, 4×1 trên desktop.
   - Hàng chọn `Ngày nhận`, `Giờ bắt đầu`, `Trả phòng (tự tính)`, `Số khách`, nút **Tìm phòng** (`--color-brand-lime`).
   - Khối **Ăn sáng (tùy chọn)** chỉ mở khi chọn `Ngày đêm` (`50.000đ/phần`).
3. **Room Card:**
   - Khung ảnh tỷ lệ cố định `16:10` (chống CLS), góc trên phải đặt badge trạng thái (`Còn trống` / `Không trống` / `Chỉ ngày đêm` / `Chọn lại giờ`).
   - Phòng chưa có ảnh (04, 05, 07, 08, 09) dùng khung placeholder trung thực ghi rõ số phòng + `Chưa cập nhật ảnh phòng`.
   - Hiển thị nổi bật: diện tích `50 m²`, số giường + kích thước `1,8 × 2 m`, **cảnh báo nổi bật khi WC riêng bên ngoài** (Phòng 08 & 09), tối đa 4–5 pill tiện ích SVG.
   - Footer tách rõ giá combo + nút CTA **Chọn phòng** (hoặc **Xem ngày đêm** cho Phòng 09).
4. **Payment & Hold Panel (Thanh toán):**
   - Stepper 3 bước rõ ràng (`1. Thông tin → 2. Chuyển khoản → 3. Kết quả`).
   - Thanh đếm ngược giữ phòng `20:00` nổi bật.
   - Ảnh VietQR Techcombank gốc giữ nguyên độ sắc nét (không resize/nén làm mờ QR) + nút **Lưu mã QR**, tổng tiền tách riêng `Tiền phòng` + `Ăn sáng` + ghi chú `BBQ báo giá riêng`.
   - Khối upload 2 ảnh (`CCCD`, `Biên lai`) có trạng thái chọn file rõ ràng + checkbox đồng ý.
5. **Booking Lookup (Tra cứu — Mockup chờ duyệt `D12`):**
   - Form nhập `Mã đặt phòng (INS-XXXXXXXX)` + `Số điện thoại`.
   - Tách bạch trạng thái **`Chờ đối soát giao dịch`** (màu vàng hổ phách) với **`Đã xác nhận thành công`** (màu xanh lá) để khách không nhầm lẫn.
6. **Admin 9-Room Hourly Timeline (Lịch phòng Admin):**
   - Cột trái cố định `Phòng 01 → Phòng 09` (kèm nhãn `WC ngoài` / `Chỉ ngày đêm`), trục ngang chia theo giờ (`08:00 → 22:00` + `Qua đêm`).
   - Thanh màu theo trạng thái có cả nhãn chữ + màu (không chỉ dựa vào màu): `Đang giữ 20p`, `Chờ đối soát`, `Đã xác nhận`, `Khóa thủ công`.
   - Cột phải (desktop) / tab phụ (mobile): **Hàng chờ đối soát nhanh** giúp admin duyệt/hủy đơn có CCCD & biên lai ngay lập tức.

---

## 6. Thiết kế đầy đủ các trạng thái hệ thống

| Trạng thái | Hiển thị giao diện | Hành động / CTA |
|---|---|---|
| **Đang tải (`loading`)** | Skeleton card (3 thẻ giả lập nhẹ, không nhảy layout) + dòng `Đang kiểm tra phòng trống…` | Vô hiệu hóa nút đặt |
| **API lỗi (`error`)** | Banner lỗi đỏ dịu kèm thông báo tiếng Việt | Nút **Thử lại** |
| **Giờ đã qua / sai (`invalid_time`)** | Cảnh báo duy nhất tại panel tìm phòng, badge thẻ phòng đổi `Chọn lại giờ`, nút đặt khóa | Nút **Thay đổi thời gian** |
| **Bộ lọc tiện ích trống (`no_amenities`)** | `Không có phòng phù hợp với bộ lọc` (không bao giờ hiện `0/0`) | Nút **Xóa lọc** |
| **Hết phòng thực sự (`no_availability`)** | `Không còn phòng trống trong khung giờ này` (hiển thị dù có bật `Chỉ phòng trống` hay không — đóng `UX-001`) | Nút **Thay đổi thời gian** |
| **Phiên giữ phòng hết hạn** | Ẩn 100% QR, nút lưu QR, STK và form upload; giữ mã đơn để đối soát | Nút **Liên hệ hotline 0937 729 001** & **Kiểm tra lại lịch (chưa chuyển khoản)** |
| **Session lỗi / thiếu dữ liệu** | Không hiện QR; thông báo hỗ trợ đối soát | Nút **Liên hệ Inspire** & **Kiểm tra lại lịch** |
| **Chờ đối soát vs Xác nhận** | `Chờ đối soát`: badge vàng + ghi chú *"Tải ảnh thành công chưa phải xác nhận thanh toán"*. `Đã xác nhận`: badge xanh + hướng dẫn nhận phòng | Hotline hỗ trợ |
