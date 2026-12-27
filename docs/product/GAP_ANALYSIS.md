# Phân tích chênh lệch (Gap Analysis) — INSPIRE HOMESTAY & COFFEE

So sánh hiện trạng tại commit `050ce68` với nhu cầu vận hành homestay thực tế (9 phòng theo giờ/qua đêm/ngày đêm + ăn sáng + BBQ).

| Hạng mục | Hiện trạng | Mục tiêu đề xuất | Tác động | Ưu tiên | Chi phí tương đối | Phụ thuộc quyết định |
|---|---|---|---|---|---|---|
| Chống đặt trùng & vòng đời đơn | Đã hoàn chỉnh nguyên tử (`activeBookingSql`, `noBlockOverlapSql`, `completedBookingSql`) | Giữ nguyên, mở rộng cho mọi kênh đặt mới | Ngăn sai lệch lịch/doanh thu | Đã xong | Thấp | — |
| UX hết phòng (`UX-001`) | Nút đổi giờ thiếu khi chưa tick `Chỉ phòng trống` | Hiện CTA rõ ràng trong mọi trạng thái hết phòng | Giảm rớt khách | Cao (P2) | Rất thấp | Không |
| Ảnh thật phòng 04, 05, 07, 08, 09 (`CONTENT-001`) | Chưa có trong repo local (đang hiện placeholder) | Bổ sung ảnh thật (hoặc đồng bộ từ R2 production) | Tăng độ tin cậy & tỉ lệ chốt đơn | Cao (P1) | Thấp (nội dung) | PO cung cấp ảnh |
| Tối ưu cảnh báo ảnh (`TECH-003`) | 7 warning `@next/next/no-img-element` | Giữ `<img>` hoặc tối ưu lazy/dimension/webp an toàn (không đụng QR) | Hiệu năng LCP/CLS mobile | Trung bình (P3) | Thấp | Không |
| Thiết kế giao diện mobile-first | CSS thủ công hiện tại, chưa có design system/prototype duyệt | Design system mint/xanh chanh + prototype mobile 390px & desktop 1366px | Trải nghiệm đặt nhanh trên điện thoại | Cao (Task 010–011) | Trung bình | PO duyệt Task 010 |
| Tra cứu trạng thái đơn cho khách | Chưa có sau khi đóng tab | Trang tra cứu xác minh an toàn (mã đơn + SĐT / kênh liên hệ) | Giảm hỏi đáp thủ công | Trung bình | Trung bình | `D12` |
| Timeline 9 phòng theo giờ | Chưa có (chỉ có list đơn + form block rời) | Lưới timeline 9 phòng × giờ (xem nhanh trống/giữ/đang ở/khóa) | Giảm nhầm lịch vận hành | Rất cao (MVP Admin) | Cao | `D04`, `D07` |
| Tạo đơn thủ công / walk-in | Phải khóa lịch thủ công, mất thông tin khách/doanh thu | Form tạo đơn nội bộ lưu nguồn kênh, dùng chung SQL nguyên tử | Quản lý tập trung mọi kênh | Cao (MVP Admin) | Trung bình | `D07`, `D01` |
| Quản lý nhận/trả & dọn phòng | Chưa tách trạng thái vật lý/dọn phòng | Tách trạng thái booking / thanh toán / ở / dọn phòng (+ đệm giờ nếu duyệt) | Sát thực tế homestay theo giờ | Cao | Trung bình–Cao | `D04`, `D06` |
| Đổi phòng, đổi ngày, hủy, hoàn tiền, phụ thu | Chỉ có đổi `status` cơ bản | Quy tắc phí, hoàn tiền, chênh giá, duyệt hoàn | Xử lý ngoại lệ minh bạch | Trung bình | Cao | `D05`, `D06` |
| Đặt nhiều phòng cùng đơn (đoàn/event) | Chưa có (liên hệ email/SĐT) | Form đặt đoàn hoặc nhóm đơn chung | Tốt cho nhóm lớn | Thấp (cân nhắc Phase 2) | Cao | `D09` |
| Phân quyền nhiều vai trò & audit log | 1 chủ sở hữu duy nhất (ChatGPT Sites) | Vai trò chủ/quản lý/lễ tân/dọn phòng + lịch sử sửa | Bảo mật CCCD khi có nhân viên | Cao trước khi thuê NV | Trung bình–Cao | `D08`, `PROD-AUTH` |
| Báo cáo doanh thu & công suất | Chỉ có 4 ô đếm đơn theo trạng thái | Tách thực thu, còn phải thu, hoàn tiền, nguồn khách, công suất theo giờ | Theo dõi kinh doanh chính xác | Trung bình | Trung bình | `D11` |
| Xác thực production độc lập | Phụ thuộc header ChatGPT Sites | Auth server-side (email/password hash + session cookie an toàn) nếu rời Sites | Điều kiện bắt buộc để deploy độc lập | Rất cao khi đổi hosting | Trung bình | `PROD-AUTH` |
| Dọn file R2 mồ côi khi xóa ảnh phòng | Xóa URL trong D1 nhưng chưa xóa object R2 | Xóa object R2 không còn tham chiếu sau khi lưu phòng thành công | Tránh rác storage | Thấp (P3) | Thấp | Không |

## Đề xuất phạm vi MVP (chờ PO duyệt sau khi chốt D01–D12)

1. **MVP 1 (Website khách hàng — Task 010–011):** Redesign mobile-first giữ nhận diện mint/xanh chanh, đóng `UX-001`, tối ưu ảnh/QR (`TECH-003`), bổ sung ảnh thật (`CONTENT-001`), tra cứu đơn nếu chốt `D12`.
2. **MVP 2 (Vận hành lõi — Task 012A):** Timeline 9 phòng theo giờ + tạo đơn thủ công/walk-in dùng chung kiểm tra xung đột nguyên tử + hiển thị đơn chờ đối soát rõ ràng.
3. **Phase 2 (Mở rộng sau khi vận hành ổn — Task 012B):** Nhận/trả & dọn phòng tự động, đổi phòng/hoàn tiền/phụ thu, đặt nhiều phòng, phân quyền nhiều vai trò, báo cáo doanh thu, auth production độc lập (trừ khi PO cần deploy ngoài ChatGPT Sites ngay).
