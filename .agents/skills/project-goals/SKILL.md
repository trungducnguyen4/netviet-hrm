---
name: project-goals
description: >-
  Mục tiêu cấp dự án và chỉ số thành công (KPI/SLOs) cho từng phân hệ của NetViet HR Marketing Pro (Độ tin cậy, Hiệu năng Cloudflare Workers/D1, Bảo mật RBAC, Tuyển dụng AI & n8n, UX/PWA). Dùng để ưu tiên công việc, đánh giá trade-off kỹ thuật, và nghiệm thu xem thay đổi có thực sự đưa hệ thống tiến gần mục tiêu hay không.
whenToUse: >-
  Kích hoạt khi: lập kế hoạch sprint/feature; quyết định ưu tiên giữa bugfix/perf/feature; đánh giá kết quả benchmark; hoặc chuẩn bị release/PR cần đối chiếu tiêu chí chất lượng.
---

# Project Goals & SLOs — NetViet HR Marketing Pro

Tài liệu định nghĩa **đích đến đo lường được** cho toàn dự án và từng phân hệ (subsystem). Khi đứng giữa nhiều phương án kỹ thuật, chọn phương án tối ưu các chỉ số dưới đây với độ phức tạp thấp nhất.

---

## 1. Mục tiêu Toàn Dự án (North Star Metrics)

| Chỉ số | Mục tiêu | Cách đo / Công cụ |
|---|---|---|
| **Clean Rate trên `main`** | $\ge 99\%$ (không vỡ build/cú pháp, không hồi quy nghiêm trọng sau merge) | `node --check` + `npm test` + GitHub Actions |
| **Tỷ lệ kiểm chứng tự động** | Mọi bugfix và logic nghiệp vụ cốt lõi đều có test hồi quy trong `tests/` | `npm test` + `scripts/attack/run-all.mjs` |
| **Zero Secret Leaks** | `0` API key / JWT secret / token thật lọt vào `src/`, `.local-public/`, git diff | `scripts/attack/audit-security.mjs` |
| **Zero RBAC Bypass** | `0` lỗ hổng leo quyền giữa 5 vai trò (Admin, BGĐ, HCNS, Trưởng phòng, Nhân viên/TTS) | `tests/security-audit.mjs` + `tests/enterprise-audit-log.mjs` |

---

## 2. Mục tiêu theo Từng Phân hệ (Subsystem Goals)

### A. Chấm công, GPS Geofence & Đơn từ (Core HR)
- Độ chính xác Haversine & chốt kỳ công: **100% pass** (`tests/geofence.mjs`, `tests/attendance-period.mjs`, `tests/multi-proof-wfh-ot.mjs`).
- Chống nhân đôi bản ghi (race condition double check-in): **0 bản ghi trùng** khi gửi request đồng thời.
- Độ trễ API `/api/attendance/history`: **target < 300ms** (p95).

### B. Bảng lương & Phê duyệt (Payroll & Approvals)
- Cô lập dữ liệu tuyệt đối: nhân viên thường chỉ xem được phiếu lương của chính mình (`403` cho ID người khác).
- Luồng leo thang duyệt đơn đồng bộ đúng trạng thái trên UI & DB (`tests/approval-escalation-sync.mjs`).
- Độ trễ API `/api/payroll/summary`: **target < 400ms** (p95).

### C. Tuyển dụng, ATS & Tự động hóa n8n (Recruitment)
- Portal nộp đơn công khai (`/api/public/apply`) hoạt động ổn định, không mất file CV, chống spam bằng rate limit + honeypot.
- Luồng n8n AI Triage sử dụng **Cloudflare Workers AI** ổn định, không làm gián đoạn hoặc ghi đè mất token/credential live.
- **Email Sandbox Safety (Demo)**: Mọi email tự động trên môi trường demo bắt buộc giữ cơ chế chuyển hướng an toàn để tránh gửi nhầm ứng viên thật.
- Tỷ lệ pass các suite tuyển dụng (`recruitment-automation.mjs`, `recruitment-ai-inbound.mjs`, `recruitment-shortlist-cluster.mjs`): **100% pass**. *(Mục tiêu gần: khắc phục assertion đang fail ở `tests/recruitment-ai-inbound.mjs:159`.)*

### D. AI Copilot, RAG & Guardrails
- Chống ảo giác & chặn câu hỏi ngoài phạm vi theo `tests/ai-rag-qa-audit.mjs` và `tests/ai-security/security.test.mjs`.
- Thời gian phản hồi token đầu tiên (TTFB streaming) của `/api/ai/copilot/chat`: **target < 1.5s**.

### E. Giao diện SPA & Mobile PWA (Frontend UX)
- Không tràn ngang bất thường trên cả **Desktop (`1280×800`, `1440×900`)** và **Mobile (`390×844`)**.
- Các bảng dữ liệu dài giữ **thanh phân trang ghim cố định dưới đáy (`position: sticky; bottom: 0`)** và không cắt dropdown menu hành động.
- Kích thước asset tĩnh (`.local-public/`) gọn nhẹ, không chứa file server hay bản backup thừa (`scripts/attack/audit-perf.mjs`).

---

## 3. Quy tắc Ưu tiên khi Có Xung đột

1. **Bảo mật & Toàn vẹn dữ liệu (Lương / RBAC / Secret)** > Tất cả.
2. **Độ tin cậy luồng cốt lõi (Chấm công / Đơn từ / Tuyển dụng)** > Tính năng mới.
3. **Hiệu năng & Trải nghiệm sử dụng hàng ngày** > Tối ưu thẩm mỹ phụ.
4. **Đơn giản, dễ bảo trì** > Trừu tượng hóa quá mức (over-engineering).
