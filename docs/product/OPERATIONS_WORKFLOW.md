# Quy trình vận hành & quản trị — INSPIRE HOMESTAY & COFFEE

Tài liệu mô tả quy trình hiện tại trên `/admin` (`app/admin/page.tsx`, `app/api/admin/route.ts`) và sơ đồ vòng đời booking.

## 1. Sơ đồ trạng thái booking hiện tại

```mermaid
stateDiagram-v2
    [*] --> holding: Khách đặt phòng có giá xác định (giữ 20 phút)
    [*] --> pending: Khách đặt BBQ / đồ ăn riêng (room = null)

    holding --> pending: Khách gửi đủ CCCD + biên lai (còn hạn, không xung đột)
    holding --> cancelled: Khách hủy giữ phòng (chưa hoàn tất)
    holding --> expired: Quá holdExpires (không còn chiếm lịch)

    pending --> confirmed: Admin đối soát giao dịch ngân hàng thành công
    pending --> cancelled: Admin hủy đơn

    confirmed --> cancelled: Admin hủy đơn
    cancelled --> pending: Chỉ admin & đơn ĐÃ từng hoàn tất (không xung đột/khóa)
    cancelled --> confirmed: Chỉ admin & đơn ĐÃ từng hoàn tất (không xung đột/khóa)
```

> Phiên `holding` đã bị khách hủy trước khi gửi hồ sơ (`isIncompleteHold === true`) bị chặn khôi phục sang `pending`/`confirmed` ở cả backend (`HTTP 422`) lẫn UI admin (dropdown khóa).

## 2. Chức năng nhân viên đang có trên `/admin`

| Tab | Thao tác | Bảo vệ server |
|---|---|---|
| **Yêu cầu đặt** | Lọc theo trạng thái (`holding`/`pending`/`confirmed`/`cancelled`), xem thông tin khách, tiền phòng/ăn sáng/BBQ, xem ảnh CCCD & biên lai, xóa tài liệu R2, đổi trạng thái đơn | Chỉ `admin(req)`; kiểm tra `completedBookingSql()`, `activeBookingSql()`, `noBlockOverlapSql()` nguyên tử (`409` / `422`) |
| **Lịch khóa phòng** | Thêm/sửa/xóa khung giờ khóa phòng thủ công (booking ngoài web, bảo trì) | Kiểm tra nguyên tử không giao nhau với booking `holding` (còn hạn), `pending`, `confirmed` (`409`) |
| **Phòng & giá** | Bật/tắt mở bán, sửa tên, số giường, kích thước giường, mô tả, tiện ích, upload tối đa 12 ảnh JPEG/phòng (≤ 1.5 MB), sửa giá từng combo | Kiểm tra phòng 09 chỉ nhận `daynight`, kiểm tra định dạng ảnh JPEG thật |
| **Dịch vụ** | Sửa tên, đơn vị, giá (`null` = liên hệ), bật/tắt hiển thị cho BBQ, đồ ăn, máy giặt, máy sấy | Chỉ `admin(req)` |

## 3. Lưu ý vận hành quan trọng

- **Đối soát thủ công:** Tải biên lai thành công (`pending`) **không đồng nghĩa** tiền đã vào tài khoản. Admin phải kiểm tra sao kê Techcombank trước khi chuyển `confirmed`.
- **Xóa hồ sơ riêng tư:** Nút **Xóa tài liệu** xóa vĩnh viễn ảnh CCCD & biên lai trên R2 nhưng **không** làm mất cờ hoàn tất đơn (`submittedAt`, `completionTokenHash` vẫn còn), nên đơn hợp lệ vẫn được phân loại đúng.
- **Lịch khóa & booking ngoài web:** Hiện tại khi khách đặt qua Zalo/Facebook/điện thoại/walk-in, admin phải tự tạo một dòng trong tab **Lịch khóa phòng** (chưa có form tạo đơn thủ công đầy đủ thông tin khách/tiền/nguồn kênh).

## 4. Điểm trống trong vận hành hiện tại (đầu vào cho Task 009B/012)

- Chưa tách riêng 4 chiều trạng thái: **booking**, **thanh toán**, **hiện trạng phòng (trống/đang ở)** và **dọn phòng (sạch/cần dọn/bảo trì)**.
- Chưa có giao diện **timeline 9 phòng theo giờ** (hiện chỉ xem danh sách đơn và form khóa rời rạc).
- Chưa có tạo đơn thủ công / walk-in lưu nguồn kênh (`D07`).
- Chưa có phân quyền theo vai trò chủ / quản lý / lễ tân / dọn phòng (`D08`).
- Chưa có quản lý phụ thu đến sớm / trả muộn / hỏng hóc (`D06`), đổi phòng / đổi ngày / hoàn tiền (`D05`), báo cáo doanh thu & công suất (`D11`), hay nhật ký thao tác (audit log).
