# Hành trình khách hàng & Ngoại lệ — INSPIRE HOMESTAY & COFFEE

Tài liệu mô tả luồng trải nghiệm hiện tại của khách hàng trên `app/page.tsx` và các ngoại lệ đã được bảo vệ.

## 1. Sơ đồ hành trình đặt phòng

```mermaid
flowchart TD
    A["Khách vào trang chủ /"] --> B["Chọn combo, ngày, giờ, số khách"]
    B --> C{"Thời gian hợp lệ?"}
    C -- Không --> C1["Báo chọn lại ngày/giờ + vô hiệu hóa đặt phòng"]
    C -- Có --> D["Lọc tiện ích / Chỉ phòng trống"]
    D --> E{"Có phòng khả dụng?"}
    E -- "Không khớp tiện ích" --> E1["Hiện CTA Xóa lọc"]
    E -- "Hết phòng giờ này" --> E2["Hiện CTA Thay đổi thời gian"]
    E -- Có --> F["Xem ảnh phòng, giá, WC, chọn phòng"]
    F --> G["Điền họ tên, SĐT, ăn sáng (ngày đêm), BBQ (liên hệ), ghi chú"]
    G --> H["POST /api/booking (giữ phòng 20 phút)"]
    H -- "409 Trùng lịch" --> H1["Thông báo chọn phòng/giờ khác"]
    H -- "201 Holding" --> I["Lưu phiên vào sessionStorage + hiện QR Techcombank & đếm ngược"]
    I --> J{"Khách thao tác"}
    J -- "Hết 20 phút" --> J1["Ẩn QR/STK, xóa liên hệ tạm, hiện hotline đối soát & nút Kiểm tra lại lịch"]
    J -- "Hủy (chưa chuyển)" --> J2["POST release, giải phóng phòng, xóa sessionStorage"]
    J -- "Tải 1 CCCD + 1 biên lai + đồng ý" --> K["POST multipart upload R2 -> pending"]
    K -- "201/200" --> L["Hiện mã đơn & hướng dẫn check-in (chờ admin đối soát)"]
    K -- "409/500" --> K1["Cảnh báo không chuyển khoản lại, liên hệ hotline"]
```

## 2. Hành trình đặt BBQ / đồ ăn riêng

1. Tại mục **Thêm trải nghiệm**, khách bấm **Đặt BBQ / đồ ăn** (`room = null`).
2. Chọn số lượng dịch vụ BBQ / đồ ăn, ngày/giờ, số khách, họ tên, SĐT và ghi chú.
3. Gửi yêu cầu → `POST /api/booking` tạo bản ghi `status = 'pending'`, không giữ phòng, không hiện QR.
4. Hiển thị mã đơn và thông báo chờ Inspire xác nhận lịch & báo giá.

## 3. Bảng xử lý các ngoại lệ hiện tại

| Ngoại lệ | Hành vi hệ thống hiện tại | File phụ trách |
|---|---|---|
| Chọn phòng 09 với combo `4h`/`8h`/`overnight` | Chỉ hiện nhãn `Chỉ ngày đêm`, nút **Xem ngày đêm** chuyển combo sang `daynight`; backend chặn `400` | `lib/inspire.ts`, `app/page.tsx`, `app/api/booking/route.ts` |
| Reload khi phiên giữ phòng còn hạn | Khôi phục mã đơn, QR, tổng tiền, họ tên & SĐT từ `sessionStorage` (không khôi phục file upload/consent) | `app/page.tsx` |
| Reload hoặc chờ hết 20 phút | Ẩn hoàn toàn QR, nút lưu QR, STK, số tiền; xóa liên hệ tạm; hiện hotline `0937 729 001` và nút kiểm tra lại lịch | `app/page.tsx` |
| Session `sessionStorage` hỏng/thiếu dữ liệu | Không render QR/upload; giữ mã tham chiếu tối thiểu nếu có; hiện thông báo hỗ trợ đối soát | `app/page.tsx` |
| Hai khách đặt trùng cùng khung giờ | Kiểm tra nguyên tử trong D1 (`INSERT ... SELECT ... WHERE NOT EXISTS`); 1 khách `201`, 1 khách `409` | `app/api/booking/route.ts`, `lib/server-inspire.ts` |
| Nhấn `Escape` hoặc dùng bàn phím trong modal | Đóng modal an toàn (không hủy giữ phòng); ưu tiên đóng gallery nếu mở; focus trap `Tab`/`Shift+Tab`, trả focus khi đóng | `app/page.tsx` |
| Giá phòng chưa cập nhật (`null`) | Chặn tạo phiên giữ phòng/QR ở cả UI và backend; hướng dẫn gọi hotline | `app/page.tsx`, `app/api/booking/route.ts` |
| Upload ảnh sai định dạng hoặc > 5 MB | Kiểm tra magic bytes (JPG/PNG/WebP) và dung lượng cả client lẫn server; trả `400` | `app/api/booking/route.ts` |
| Gửi lại multipart sau khi đã thành công | Idempotent retry: trả `200` với trạng thái hiện tại, không tạo đơn trùng | `app/api/booking/route.ts` |

## 4. Điểm còn thiếu trong hành trình khách (cần cân nhắc ở MVP mới)

- Khách **chưa có** trang tự tra cứu trạng thái đơn sau khi đóng tab kết quả (`D12`).
- Chưa có thông báo tự động (Zalo/SMS/Email) khi admin xác nhận/hủy đơn (`D12`).
- Chưa có luồng tự đổi ngày/phòng, hủy hoặc yêu cầu hoàn tiền (`D05`).
- `UX-001`: khi hết phòng nhưng chưa tick `Chỉ phòng trống`, nút **Thay đổi thời gian** chưa xuất hiện ở vùng empty state.
