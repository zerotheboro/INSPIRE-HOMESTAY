# Release Checklist — INSPIRE HOMESTAY & COFFEE (Task 013)

> **Trạng thái:** **CHƯA ĐƯỢC PHÉP DEPLOY.** Đây là checklist nghiệm thu và chuẩn bị phát hành khi Product Owner sẵn sàng đưa phiên bản mới lên production.

---

## 1. Kiểm tra kỹ thuật tự động (đã xác minh local tại Task 013)

- [x] `node node_modules/typescript/bin/tsc --noEmit --incremental false` → PASS (`0` lỗi).
- [x] `npx.cmd eslint` toàn bộ source chính (`app/page.tsx`, `app/layout.tsx`, `app/admin/page.tsx`, `app/api/*`, `lib/server-inspire.ts`, `scripts/test-booking-conflicts.mjs`) → `0 errors`, `7 warnings` (`@next/next/no-img-element` giữ có chủ đích cho Vinext/Cloudflare Workers/R2).
- [x] `npm.cmd run build` → PASS (`dist/server/wrangler.json` sinh sạch).
- [x] Xác minh không rò rỉ quyền admin dev trong bundle production (`LOCAL_DEV_ADMIN` xuất hiện `0` lần trong `dist/`).
- [x] `node scripts/test-booking-conflicts.mjs` → PASS toàn bộ `TC-01`→`TC-16`, `T06-EXTRA`, `BUG-010`, `TECH-002` (tự dọn dữ liệu test).
- [x] Metadata, OpenGraph, `viewport`, `themeColor`, `favicon.svg` và `public/robots.txt` (`Disallow: /admin`, `/api/`).

---

## 2. Những hạng mục CHƯA chạy (bắt buộc hoàn tất trước khi phát hành)

- [ ] **Thiết bị thật & mạng yếu (3G/4G):** Mở kiểm thử trực tiếp trên iOS Safari và Android Chrome (`360px / 390px / 430px`), kiểm tra cuộn ngang, focus bàn phím, upload ảnh từ camera/thư viện, phóng to gallery.
- [ ] **Kiểm tra khả năng quét mã QR thật:** Trên staging riêng, dùng 2 ứng dụng ngân hàng quét mã test/production đã được chủ sở hữu cấu hình ngoài source và đối chiếu thông tin người nhận. Không dùng thông tin tài khoản thật trong repository. *(Chưa chuyển tiền thật.)*
- [ ] **Kiểm tra hiệu năng (Lighthouse / Core Web Vitals):** Đánh giá LCP của `/garden-cover.webp`, cân nhắc nén thêm `public/room-detail.png` (~2.5 MB) và `public/garden.png` (~3.3 MB nếu còn dùng).
- [ ] **Ảnh thật phòng còn thiếu (`CONTENT-001`):** Đồng bộ hoặc bổ sung ảnh thật cho phòng **04, 05, 07, 08, 09** (tuyệt đối không mượn ảnh phòng khác).
- [ ] **Quyết định nghiệp vụ pending (`D01–D12`):** Xác nhận chính sách cọc, hủy/hoàn, thời gian dọn phòng, lưu/xóa CCCD, phân quyền nhân viên, tra cứu đơn (xem [OPEN_DECISIONS.md](OPEN_DECISIONS.md)).
- [ ] **Kiểm thử luồng production đầy đủ với hosting đích:** Xác nhận quyền `/admin`, xem/xóa tài liệu R2, upload ảnh phòng trên môi trường staging.

---

## 3. Bảo mật & Phân quyền Production

- [x] **Xác thực độc lập Cloudflare Workers (`PROD-AUTH`):** Đã triển khai `PBKDF2-SHA256` (100.000 vòng) + bảng D1 `users`/`sessions` + cookie `inspire_session` (`HttpOnly; Secure; SameSite=Lax`) + RBAC 3 vai trò (`owner`, `receptionist`, `staff`). Mặc định **tắt** tin cậy header `oai-authenticated-user-*` (`TRUST_CHATGPT_SITES_AUTH="false"` trong `wrangler.production.jsonc`) để chống giả mạo header trên Workers độc lập.
- [ ] Xem hướng dẫn chi tiết cài đặt D1/R2 production, Custom Domain, migrate an toàn và cấp tài khoản `owner`/`receptionist`/`staff` tại [CLOUDFLARE_DEPLOY.md](CLOUDFLARE_DEPLOY.md).
- [ ] Không tạo/sao chép `.dev.vars` lên production.
- [ ] Đảm bảo bucket R2 hồ sơ khách (`private-booking/...`) **không** bật public access.
- [ ] Đảm bảo `public/prototype/` được **gỡ bỏ hoặc chặn** trên bản production nếu không muốn công khai prototype nội bộ.

---

## 4. Di trú dữ liệu, Backup & Chuyển nguồn an toàn (Cutover)

- [ ] **Backup D1 production** hiện tại (export SQL/snapshot) và lưu an toàn ngoài repo trước khi thao tác.
- [ ] **Backup R2 production** hiện tại (ảnh phòng bổ sung & hồ sơ đang cần đối soát).
- [ ] **Diễn tập khôi phục (restore drill)** trên môi trường staging riêng để chắc chắn bản backup dùng được.
- [ ] **Đối chiếu lịch hiện hành:** So khớp toàn bộ booking đang `pending` / `confirmed` và các lịch khóa phòng thực tế đang bán trên website cũ (v13) + Zalo/Facebook/điện thoại.
- [ ] **Khóa bán trên nguồn cũ trước khi mở nguồn mới:** Tuyệt đối **không** để hai website độc lập cùng nhận booking trên hai lịch chưa đồng bộ.
- [ ] Xác nhận thông tin liên hệ trên trang: `874/K2/16C Bùi Hữu Nghĩa, Phường Biên Hòa, Tỉnh Đồng Nai`, `nhatlinhinspire@gmail.com`, `0937 729 001` (số Sales để trống nếu chưa cập nhật).

---

## 5. Giám sát & Kế hoạch hoàn tác (Rollback)

- [ ] Theo dõi log lỗi Worker (5xx, 409, 422, lỗi upload R2) trong 24–72 giờ đầu sau cutover.
- [ ] Có đầu mối trực hotline `0937 729 001` xử lý ngay các trường hợp khách đã chuyển sát hạn giữ 20 phút.
- [ ] **Rollback plan:**
  1. Khóa nhận booking mới trên bản mới (hoặc chuyển lại routing về bản cũ ổn định v13).
  2. Đối chiếu mọi đơn phát sinh trong khoảng thời gian chạy bản mới (không để sót khách đã chuyển khoản).
  3. Phục hồi D1/R2 từ bản backup gần nhất chỉ khi thật sự cần và sau khi đã xuất riêng các đơn mới phát sinh.
