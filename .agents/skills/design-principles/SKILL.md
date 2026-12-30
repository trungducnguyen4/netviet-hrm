---
name: design-principles
description: >-
  Nguyên tắc kiến trúc và quyết định kỹ thuật lâu dài cho NetViet HR Marketing Pro (Cloudflare Workers + D1 SQLite + Vanilla JS SPA). Dùng khi thiết kế tính năng mới, refactor backend/frontend, thêm API, chỉnh schema D1, hoặc khi agent cần tự ra quyết định kỹ thuật nhất quán mà không cần chỉ dẫn chi tiết từng bước.
whenToUse: >-
  Kích hoạt khi: thiết kế module/API mới; refactor controller/service/view; tối ưu truy vấn D1; đánh giá trade-off kiến trúc; hoặc thêm tích hợp AI/n8n/external webhook.
---

# Design Principles — NetViet HR Marketing Pro

Bộ nguyên tắc kỹ thuật lâu dài giúp mọi thay đổi (từ người hoặc AI agent) giữ được tính nhất quán trên toàn hệ thống **Cloudflare Workers + D1 SQLite + Vanilla JS SPA**.

---

## 1. Phân tầng & Ranh giới Trách nhiệm (Separation of Concerns)

- **Backend (`server/`)**:
  - `worker.js`: Entrypoint mỏng — chỉ định tuyến `/api/*`, asset headers/CSP, global `try/catch` sinh `error_id`, và cron triggers.
  - `server/controllers/`: Xử lý HTTP contract (parse input, validate định dạng, kiểm tra RBAC/scope, map status code, gọi service). **Không viết SQL nghiệp vụ phức tạp lặp lại trong controller**.
  - `server/services/`: Chứa logic nghiệp vụ, giao tiếp D1/R2/KV/AI/n8n, đảm bảo có thể tái sử dụng và unit-test độc lập.
  - `server/lib/`: Helper thuần (`response.js`, `roles.js`, `time.js`, `string.js`, `broadcaster.js`).
- **Frontend (`src/`)**:
  - `src/views/`: Từng màn hình SPA độc lập, tái sử dụng helper từ `src/utils.js` (như `esc()`, `paginationHTML()`, `bindPagination()`, `fmtDate()`, `toast()`).
  - Mọi giao diện mới/sửa tuân thủ `.agents/rules/shadcn-ui-standard.md` (button hierarchy, tách biệt badge passive vs action button, portal dropdown menu, không tràn ngang).

## 2. Xử lý Lỗi & Hợp đồng API Nhất quán

- Mọi lỗi trả về JSON qua helper `json()` / `err()` trong `server/lib/response.js`, **không** để lọt stack trace hay bí mật hệ thống ra client.
- Lỗi không mong muốn luôn được gắn `error_id` (`crypto.randomUUID()`) để đối chiếu log trên Workers observability.
- Luôn dùng HTTP status code đúng ngữ nghĩa: `400` (input sai), `401` (chưa đăng nhập/token lỗi), `403` (sai vai trò/scope phòng ban), `404` (không tìm thấy), `409` (xung đột trạng thái), `429` (rate limit), `500` (lỗi hệ thống).
- Endpoint công khai (như `/api/public/apply`) **bắt buộc** có rate limit, honeypot, validate MIME/size file và chống duplicate submission.

## 3. Bảo mật Mặc định & Phân quyền 5 Tầng (Secure by Default)

- **Fail-closed**: Nếu không xác định được vai trò hoặc phòng ban → từ chối truy cập (`403`), tuyệt đối không fallback sang quyền rộng hơn.
- **Server-side Enforcement**: Ẩn nút trên Frontend chỉ để cải thiện UX; mọi kiểm tra quyền (Admin, BGĐ, HCNS, Trưởng phòng, Nhân viên/TTS) và phạm vi phòng ban **bắt buộc** xác thực tại server.
- **Chống XSS & SQLi**:
  - Frontend: luôn escape dữ liệu người dùng bằng `esc()` trước khi render template string HTML.
  - Backend: luôn dùng prepared statements (`.bind(...)`) với D1, cấm nối chuỗi SQL từ input.
- **Bí mật & Tích hợp ngoài**:
  - Không bao giờ hardcode API token (`CLOUDFLARE_API_TOKEN`, `GEMINI_API_KEY`, `JWT_SECRET`, `N8N_API_KEY`) vào mã nguồn, file JSON workflow hay `.local-public/`.
  - Mọi dữ liệu gửi vào LLM (email, CV, PDF, nội dung form) phải xem là `<untrusted_...>` và áp dụng anti-prompt-injection.

## 4. Thiết kế cho Cloudflare Workers & D1

- **Stateless & Edge-safe**: Không giữ state quan trọng trong biến global module giữa các request; trạng thái chia sẻ dùng D1, R2, KV hoặc Durable Objects (`ChatRoom`, `AppSyncHub`).
- **Tối ưu D1**:
  - Tránh query N+1 trong vòng lặp; ưu tiên `JOIN`, `IN`, hoặc `env.DB.batch([...])`.
  - Luôn đảm bảo có `INDEX` trên các cột lọc/join thường xuyên (`user_id`, `department`, `date`, `status`, `email_normalized`).
  - Thay đổi schema phải idempotent (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE` có kiểm tra cột) hoặc đi qua migration rõ ràng.
- **Tránh phụ thuộc Node-only API**: Mọi code chạy trên Worker chỉ dùng Web Standard APIs (`fetch`, `crypto`, `URL`, `Headers`, `Response`).

## 5. Mechanical Enforcement & Thay đổi Tối giản (Shift-Left)

- **Minimum Diff**: Giải quyết đúng vấn đề hiện tại; không tự ý refactor ngoài phạm vi, không để lại dead code hay debug log rác.
- **Chuyển quy tắc thành kiểm tra tự động**: Nếu một lỗi xảy ra từ 2 lần trở lên, ưu tiên bổ sung assertion vào `tests/*.mjs` hoặc `scripts/attack/` thay vì chỉ viết thêm ghi chú.
- **Workflow Git chuẩn**: Luôn làm trên feature/fix branch, xác minh trước khi mở PR, và không push trực tiếp lên `main`.

## 6. Nguyên tắc UX cho Hệ thống Doanh nghiệp Việt Nam

- Mật độ thông tin gọn, rõ, dễ quét bằng mắt; số liệu tiền tệ, ngày tháng, điểm số, mã nhân viên/ứng viên luôn dùng `font-variant-numeric: tabular-nums`.
- Thanh phân trang bảng dữ liệu luôn ghim cố định dưới đáy (`position: sticky; bottom: 0`) theo rule global trong `styles/main.css` và `src/utils.js`.
- Hành động phá hủy dữ liệu (xóa, reset hàng loạt) luôn đặt tách biệt trong menu `...` hoặc yêu cầu xác nhận rõ ràng.
