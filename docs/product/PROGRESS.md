# Theo dõi tiến độ — INSPIRE HOMESTAY & COFFEE

Cập nhật lần cuối: `2026-12-25` (mốc tiếp quản từ Codex sau QA Round 08).

## Trạng thái hiện tại

- **Giai đoạn:** Hoàn tất toàn bộ lộ trình **TASK 012-A → 012-E** (đã xong **TASK 012-E**: Tab Báo cáo doanh thu & công suất 9 phòng theo khoảng ngày dành riêng cho `owner`, tách thực thu mới / cấn trừ bảo lưu / tiền phòng / phụ thu 50k/giờ / ăn sáng / bảo lưu 30 ngày / tỷ lệ 5 nguồn kênh, chặn `403` tuyệt đối cho Lễ tân & Nhân viên). Sẵn sàng bước rà soát tổng thể trước phát hành (`RELEASE_CHECKLIST.md`).
- **Commit gần nhất:** `42ae4c0` (`feat(admin): add 9-room hourly timeline, multi-channel manual bookings, 50k/h surcharge, and 30-day credit retention (Task 012-D)`).
- **Quy trình:** Antigravity kiêm nhiệm BA, Architect, Developer, UI/UX Designer, QA Engineer & Technical Reviewer; Product Owner duyệt chính sách, giao diện và phát hành.
- **Dev server local:** Đang chạy tại `http://127.0.0.1:5173/` (`npm.cmd run dev`).

## Lịch sử các chặng (Git Checkpoints)

| Chặng | Commit | Nội dung chính | Trạng thái |
|---|---|---|---|
| Baseline | `e5a8628` | Mã nguồn gốc v13 + ăn sáng/BBQ | Xong |
| Task 002 | `7681cec` | BUG-001 (QR hết hạn), BUG-002 (đếm phòng), BUG-003 (ESC), BUG-004 (focus modal) | Xong |
| Task 003 | `abeefeb` | BUG-005 (khôi phục liên hệ), BUG-006 (empty filter không hiện 0/0) | Xong |
| Task 004 | `340473a` | BUG-007 (validation session giữ phòng), BUG-008 (giờ đã qua vs hết phòng), `docs/LOCAL_QA.md` | Xong |
| Task 005 | `bc42e85` | Admin QA local tách biệt qua `.dev.vars` + `import.meta.env.DEV`, nút Đăng xuất | Xong |
| Task 006 | `1e452f8` | BUG-009 (chống khôi phục đơn đè lên active hold/khóa phòng), RISK-001 (khóa phòng nguyên tử), `scripts/test-booking-conflicts.mjs` | Xong |
| Task 007 | `457d86e` | BUG-010 (chặn xác nhận phiên giữ phòng chưa hoàn tất đã hủy) | Xong |
| Task 008 | `050ce68` | TECH-001 (18 → 0 ESLint errors), TECH-002 (đồng bộ JS/SQL completion validation), RISK-002 | Xong |
| **Task 009A** | `34777b8` | Tài liệu phân tích nghiệp vụ & tổng hợp quyết định (`docs/product/*`) | Xong |
| **Backlog nhỏ** | `d10f13a` | `UX-001` (nút Thay đổi thời gian khi hết phòng) + `TECH-003` (tối ưu loading/decoding ảnh an toàn, giữ nguyên QR) | Xong |
| **Task 010** | `2b1df96` | `docs/product/DESIGN_SYSTEM.md`, prototype 5 màn hình (`public/prototype/index.html`) + 4 ảnh preview `390px`/`1366px` | Xong |
| **Task 011** | `fb0aa10` | Triển khai UI website khách hàng (Lucide SVG icons, tokens WCAG AA, `tabular-nums`, `16/10` room media, WC ngoài nổi bật, stepper 3 bước, badge `Chờ đối soát`, skeleton loading, filter cuộn ngang mobile) | Xong |
| **Task 013** | `98ed5a8` | SEO/OpenGraph/viewport/themeColor (`app/layout.tsx`), `public/robots.txt`, `docs/product/RELEASE_CHECKLIST.md`, rà soát tổng thể build/lint/regression/prod leak | Xong (chưa deploy) |
| **Contact & Footer** | `1341998` | 4 thẻ liên hệ (SĐT, Email, Facebook, Zalo Group) + Footer 3 cột xanh rừng đậm | Xong |
| **Task 009B** | `9829655` | Chốt `OPEN_DECISIONS.md` + thiết kế module hóa `docs/product/ARCHITECTURE.md` + lộ trình `012-A → 012-E` | Xong |
| **Task 012-A** | `f85aa36` | `lib/policies.ts` (1 nguồn sự thật), cập nhật số Sales `0942 073 281`, hiển thị chính sách bảo lưu 30 ngày & phụ thu 50.000đ/giờ | Xong |
| **Task 012-B** | `00b9483` | `lib/domain/availability.ts` + `lib/db/queries.ts`: đệm dọn phòng **60 phút** nguyên tử (qua ngày/qua năm/năm nhuận), đồng bộ frontend & 51 test cases | Xong |
| **Task 012-C** | `762f3db` | Auth độc lập Cloudflare Workers (`PBKDF2-SHA256`, D1 `users` & `sessions`, cookie `HttpOnly`, RBAC 3 vai trò `owner`/`receptionist`/`staff`, tab Dọn phòng & Nhân sự, `scripts/test-auth-rbac.mjs`) | Xong |
| **Task 012-D** | `42ae4c0` | Admin Timeline 9 phòng theo giờ, tạo đơn thủ công đa kênh (`website`/`zalo`/`facebook`/`phone`/`walk_in`), phụ thu thêm giờ `50.000đ/giờ` nguyên tử, hủy bảo lưu 30 ngày & cấn trừ mã bảo lưu (`scripts/test-ops-012d.mjs`) | Xong |
| **Task 012-E** | *(vừa commit)* | Tab Báo cáo doanh thu & công suất 9 phòng (`lib/domain/reports.ts`, `GET /api/admin/reports` khóa quyền `owner`-only `403`, tách thực thu/phụ thu/ăn sáng/bảo lưu 30 ngày/5 nguồn kênh, `scripts/test-reports-012e.mjs`) | Xong |

## Quyết định nghiệp vụ đã duyệt

- Bảo toàn toàn bộ bảng giá, combo, quy tắc phòng 08/09, ăn sáng (50.000đ/phần cho ngày đêm), BBQ báo giá riêng, giữ phòng 20 phút, thông tin liên hệ và mã QR gốc (xem `01-QA.md`).
- Chưa duyệt thay đổi nào cho D01–D12 (xem [OPEN_DECISIONS.md](OPEN_DECISIONS.md)).

## Việc còn mở (Backlog)

| Mã | Mức độ | Mô tả | Giai đoạn dự kiến |
|---|---|---|---|
| `UX-001` | P2 | Đã sửa: hiện nút **Thay đổi thời gian** khi `no_availability` ngay cả khi chưa bật `Chỉ phòng trống` | Đã đóng |
| `TECH-003` | P3 | Đã rà soát: giữ `<img>` cho tương thích Vinext/Cloudflare Workers/R2/QR; bổ sung `loading="lazy"`, `decoding="async"`, `fetchPriority="high"` cho ảnh phù hợp (không đụng QR) | Đã xử lý an toàn |
| `CONTENT-001` | P2 | Bổ sung ảnh thật cho phòng 04, 05, 07, 08, 09 (hiện thiếu ở bản local) | Task 011 / Trước phát hành |
| `PROD-AUTH` | P0 (trước phát hành độc lập) | Đã hoàn tất code Auth độc lập Cloudflare Workers (`PBKDF2-SHA256`, D1 `users`/`sessions`, RBAC 3 vai trò) ở Task 012-C; khi go-live cần chạy migration `0001` & seed `owner` thật | Đã xong code (chờ go-live) |
| `PROD-READY` | P0 (trước phát hành) | Backup D1/R2, diễn tập khôi phục, đồng bộ lịch & khóa bán nguồn cũ, test thiết bị thật | Task 013 |

## Bước tiếp theo

1. Product Owner duyệt các quyết định chặn MVP trong [OPEN_DECISIONS.md](OPEN_DECISIONS.md) (D01–D12).
2. Triển khai **Task 009B** — Thiết kế kỹ thuật (`ARCHITECTURE.md` + task breakdown).
3. Triển khai **Task 010** — Design system & prototype mobile-first (`ui-ux-pro-max`).
4. Triển khai **Task 011** — Website khách hàng.
5. Triển khai **Task 012** — Vận hành & quản trị.
6. Triển khai **Task 013** — Nghiệm thu & `RELEASE_CHECKLIST.md`.
