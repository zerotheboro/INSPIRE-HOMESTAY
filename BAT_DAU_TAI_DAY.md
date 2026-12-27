# INSPIRE HOMESTAY & COFFEE — Tóm tắt bàn giao (/compact)

Ngày bàn giao: 25/12/2026 (GMT+7).
Website gốc đang hoạt động: https://inspire-homestay-booking.bloomingotter2.chatgpt.site
Bản đã xuất bản gần nhất: v13. ZIP này chứa mã nguồn v13 và các chỉnh sửa mới bên dưới, đã kiểm tra TypeScript và build; chưa xuất bản các chỉnh sửa mới.

## Chức năng và yêu cầu
- Website tiếng Việt, giao diện trẻ trung xanh mint/xanh chanh, icon nền, logo chữ Inspire viết tay, mái nhà và lá cây, nền trong suốt; font Nunito.
- 9 phòng, 50 m²/phòng; giường 1,8 × 2 m. Phòng 8 một giường và WC riêng bên ngoài; phòng 9 hai giường và WC riêng bên ngoài.
- Tiện ích tùy chỉnh theo phòng: máy nước nóng, máy lạnh, cửa sổ, TV, máy chiếu, bếp, board game. Hồ bơi dùng chung; giặt/sấy tính phí riêng.
- Album nhiều ảnh/phòng. Mã nguồn có ảnh đã cung cấp cho phòng 1, 2, 3, 6; tông phòng 6 ấm. Phòng còn thiếu ảnh cần tải lên sau. Ảnh bìa mới: public/garden-cover.webp (ảnh sân vườn người dùng cung cấp).
- Địa chỉ: 874/K2/16C Bùi Hữu Nghĩa, Phường Biên Hòa, Tỉnh Đồng Nai. Booking đoàn/nhóm/event: nhatlinhinspire@gmail.com, 0937729001; điện thoại sales để trống.

## Combo và giá (VND)
| Combo | Phòng 1 | Phòng 2–8 | Phòng 9 |
|---|---:|---:|---:|
| 4 giờ | 280.000 | 230.000 | Không áp dụng |
| 8 giờ | 420.000 | 350.000 | Không áp dụng |
| Qua đêm 21h–11h hôm sau | 320.000 | 280.000 | Không áp dụng |
| Ngày đêm 14h–11h hôm sau | 600.000 | 500.000 | 700.000 |

- Ngày 31/12/2026 14h đến 01/01/2027 11h: phòng 1, 2, 3, 4, 6 đã đặt.
- Phòng 7 kín đến hết 10/01/2027. Các khóa ban đầu có tại lib/inspire.ts.
- Giờ bắt đầu, giờ kết thúc tự tính, ô ghi chú đồng bộ sang phiếu đặt.
- Combo ngày đêm: khách có thể chọn số phần Bún riêu, Hủ tíu, Cơm sườn, mỗi phần 50.000đ, báo trước ít nhất 30 phút; món sáng tùy chọn, cộng vào tổng chuyển khoản và hiển thị riêng.
- BBQ: tùy chọn "liên hệ", lưu yêu cầu chung với đơn phòng nhưng không cộng giá vào chuyển khoản phòng; khách không phải đợi báo giá BBQ. BBQ/đồ ăn cũng có trang đặt dịch vụ riêng.
- Không có các tùy chọn mua thêm khác trong phiếu đặt phòng.

## Đặt phòng và bảo mật
- Khách chọn phòng/giờ, họ tên và số điện thoại; giữ phòng 20 phút; hiển thị QR Techcombank và số tiền đúng; tải 1 ảnh CCCD, 1 ảnh biên lai, đồng ý gửi tài liệu. Sau khi tải thành công hiển thị hướng dẫn check-in và mã đặt phòng.
- Tải ảnh thành công không đồng nghĩa tiền đã về; quản lý phải đối soát trước khi xác nhận.
- Quản trị /admin: sửa phòng, ảnh, giá, khóa lịch, dịch vụ, xem yêu cầu/đối soát. Tài liệu riêng tư trong R2; bản ZIP tuyệt đối không chứa dữ liệu khách, CCCD, biên lai, mật khẩu, token hoặc dữ liệu sản xuất.
- Mã QR chuyển khoản thật không được lưu trong repository; cấu hình mã QR riêng ngoài source và xác minh lại thông tin người nhận trước khi mở website mới.
- D1 lưu đặt phòng, cấu hình, dữ liệu phòng; R2 lưu ảnh tải lên và hồ sơ. Những thay đổi quản trị và ảnh chỉ lưu trong D1/R2 của website đang hoạt động (ví dụ ảnh bổ sung phòng 1) KHÔNG được xuất trong ZIP. Cần di chuyển dữ liệu riêng qua kênh bảo mật nếu muốn giữ nguyên lịch đặt hiện hành. Không nên chấp nhận booking trên hai website độc lập cùng lúc nếu lịch chưa đồng bộ.

## Làm tiếp trong môi trường khác
1. Giải nén. Cài Node.js từ 22.13 trở lên. Mã nguồn dùng React 19, TypeScript, Vinext/Vite và Cloudflare Workers, không phải web HTML tĩnh.
2. Tại thư mục chứa package.json chạy:
   `npm run install:ci`
   `npm run build`
3. Nếu chạy thử với dữ liệu mới trên máy cá nhân, tạo bảng D1 local bằng:
   `node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_cute_viper.sql`
4. Chạy `npm run dev` hoặc `npm start`, mở địa chỉ in ra trong terminal. Migrate chỉ một lần với cơ sở dữ liệu mới.
5. Homepage: app/page.tsx. CSS: app/globals.css. Logo: components/inspire-brand.tsx. Giá/giờ/seed: lib/inspire.ts. Booking API: app/api/booking/route.ts. Admin: app/admin/page.tsx và app/api/admin/route.ts. DB schema/migration: db/schema.ts, drizzle/.
6. Khi đổi hosting, cấu hình database D1 và bucket R2 riêng, binding DB và BUCKET. Manifest .openai/hosting.json giữ ID Site gốc để chỉ người có quyền chỉnh đúng dự án; nếu tạo Site mới hãy dùng ID mới. Không sao chép thông tin truy cập production.
7. Xác thực admin hiện dựa vào định danh ChatGPT đã được nền tảng Sites xác minh. Với hosting độc lập, phải thay bằng giải pháp xác thực server-side đáng tin cậy; KHÔNG tin header do client tự gửi, KHÔNG bỏ kiểm tra admin và KHÔNG mở R2 hồ sơ công khai. Xác minh toàn bộ quyền truy cập trước khi nhận giấy tờ thật.
8. Nếu làm tiếp ở một cuộc trò chuyện khác: tải ZIP và yêu cầu đọc BAT_DAU_TAI_DAY.md rồi tiếp tục từ mã nguồn hiện tại, không dựng lại từ đầu.

## Trạng thái kiểm tra
- Đã chạy TypeScript (tsc --noEmit) và build thành công.
- Chưa kiểm thử giao dịch thật hay tải CCCD/biên lai thật, và chưa thử luồng mới trên trình duyệt sau chỉnh sửa bữa sáng/BBQ.
- Giữ dữ liệu sản xuất nguyên trạng tại website cũ. ZIP chỉ gồm file nguồn, hình ảnh tĩnh, fonts, lockfile, migrations và hướng dẫn.
