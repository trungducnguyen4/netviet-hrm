---
name: verification-visual-proof
description: >-
  Quy chuẩn kiểm thử và tạo minh chứng trực quan (Visual Proof of Change) theo 4 Trụ Cột trong NetViet HR Marketing Pro. BẮT BUỘC chạy kiểm thử tự động (npm test), xác minh API/D1 thật, chụp ảnh/quay GIF từ ứng dụng đang chạy thật trên localhost hoặc Cloudflare Worker Demo có đầy đủ Layout Shell (Sidebar, Header, Role Badge). TUYỆT ĐỐI CẤM tạo file HTML mock tĩnh đối phó.
whenToUse: >-
  Kích hoạt khi chuẩn bị nghiệm thu tính năng, đóng task, mở Pull Request (PR), hoặc sau khi sửa các lỗi liên quan đến giao diện người dùng, chấm công GPS, đơn từ, bảng lương, AI Copilot, hay phân quyền vai trò.
---

# Verification Protocol — 4 Trụ Cột Minh Chứng Thực Tế

Trong hệ thống **NetViet HR Marketing Pro**, mọi tính năng mới hoặc sửa lỗi đều phải được nghiệm thu thông qua **Giao thức Kiểm thử 4 Trụ Cột (4-Pillar Verification Protocol)**. Không chấp nhận các báo cáo mơ hồ kiểu *"đã sửa xong nên chắc chắn chạy được"*.

---

## 1. Bốn Trụ Cột Kiểm thử (The 4 Pillars)

```mermaid
flowchart TD
    Pillar1["Trụ Cột 1: Unit & Integration Tests<br/>(npm test - 100% Pass)"]
    Pillar2["Trụ Cột 2: API Contract & Database Health<br/>(HTTP 200, D1 SQLite Query thực tế)"]
    Pillar3["Trụ Cột 3: Visual Proof<br/>(Chụp ảnh/GIF thực tế từ live app, đủ Shell)"]
    Pillar4["Trụ Cột 4: Role-Based Authorization Proof<br/>(Xác minh trên 2 tài khoản role khác nhau)"]

    Pillar1 --> Done["Nghiệm thu hoàn tất & Sẵn sàng Deploy"]
    Pillar2 --> Done
    Pillar3 --> Done
    Pillar4 --> Done
```

### Trụ Cột 1: Kiểm thử tự động (Automated Tests)
- Chạy lệnh kiểm thử toàn diện:
  ```powershell
  npm test
  ```
- **Các nhóm kiểm thử thực tế trong `package.json`** (cú pháp `node --check` + các suite `.mjs`):
  1. `tests/geofence.mjs` (`npm run test:geofence`): Toán học Haversine, xác thực tọa độ check-in trong/ngoài bán kính văn phòng, phân quyền bản đồ check-in.
  2. `tests/attendance-period.mjs` (`npm run test:attendance-period`): Logic chốt kỳ công và làm tròn công.
  3. `tests/multi-proof-wfh-ot.mjs` (`npm run test:multi-proof`): Logic minh chứng đa yếu tố cho đơn WFH & OT.
  4. `tests/security-audit.mjs` & `tests/enterprise-audit-log.mjs`: Chống vượt quyền (RBAC 5 tầng), ẩn secret trong audit log, xuất CSV UTF-8.
  5. `tests/recruitment-automation.mjs`, `tests/recruitment-ai-inbound.mjs`, `tests/recruitment-shortlist-cluster.mjs`: Tự động hóa tuyển dụng, chấm điểm AI, gom cụm trùng lặp.
  6. `tests/approval-escalation-sync.mjs`, `tests/evaluation-auto-score.mjs`, `tests/ai-rag-qa-audit.mjs` (`npm run test:ai-qa`): Luồng leo thang duyệt đơn, tự động đánh giá, kiểm toán AI RAG.
- Nếu có suite nào fail sẵn từ `main` (pre-existing failure), **bắt buộc ghi rõ tên file + dòng lỗi** trong báo cáo Confidence, không được bỏ qua im lặng.

### Trụ Cột 2: Xác minh API & Cơ sở dữ liệu Cloudflare D1
- Kiểm tra tính toàn vẹn của dữ liệu:
  - Gọi API thực tế hoặc kiểm tra mã HTTP phản hồi (`200 OK` hoặc `201 Created`).
  - Truy vấn trực tiếp Cloudflare D1 để chứng minh bản ghi đã thực sự được lưu vào bảng SQLite:
    ```powershell
    npx wrangler d1 execute nexrall-hr-demo --command="SELECT id, user_id, check_in_time, status FROM attendance_logs ORDER BY id DESC LIMIT 1;"
    ```
  - Cấu trúc phản hồi JSON phải tuân thủ định dạng chuẩn của NetViet:
    ```json
    { "success": true, "data": { ... }, "message": "Thành công" }
    ```

### Trụ Cột 3: Minh chứng trực quan thực tế (Visual Proof)
- **Không có thay đổi vô hình (No Invisible Changes)**:
  - Mọi thay đổi về giao diện người dùng (UI/UX) phải có hình ảnh chụp thật từ ứng dụng đang chạy:
    - Localhost: `http://localhost:3000`
    - Staging/Demo: `https://nexrall-hr-demo.netviet-hr-ios.workers.dev`
- **Quy tắc khung nhìn hoàn chỉnh (Layout Shell)**:
  - Bắt buộc chụp trong bối cảnh hoàn chỉnh của NetViet HR: Có Sidebar màu xanh navy đậm (`#0f172a`), Header trên cùng có hiển thị tên người dùng và Badge vai trò (ví dụ: `Admin`, `Thực tập sinh`, `Trưởng phòng`), và khu vực nội dung chính.
  - Không chụp ảnh crop cụt lủn một nút bấm hay một ô input cô lập.
- **Kiểm tra đa kích thước màn hình**:
  - Desktop Viewport: `1440x900` (kiểm tra bố cục rộng, không vỡ bảng dữ liệu).
  - Mobile Viewport: `390x844` (kiểm tra Bottom Nav Bar PWA, touch target $\ge 44px$, không bị thanh cuộn ngang vỡ màn hình).
- **CỔNG TỰ KIỂM ĐỊNH ẢNH BẮT BUỘC (Mandatory Visual Self-Review Gate)**:
  - **BẮT BUỘC mở xem trực tiếp TỪNG ảnh đã chụp bằng `read_file` TRƯỚC KHI `git commit` hoặc đính kèm vào PR**. Không bao giờ tin mù quáng vào lời mô tả của subagent hay copy ảnh thẳng vào `docs/screenshots/` mà chưa tự nhìn ảnh.
  - Khi nhìn ảnh, phải tự kiểm tra 5 tiêu chí loại trừ (**chỉ cần vi phạm 1 tiêu chí = FAIL, CẤM COMMIT**):
    1. **Không tràn ngang (No Horizontal Overflow)**: Không xuất hiện thanh cuộn ngang bất thường, không bị cắt chữ/nút ở mép phải.
    2. **Không đè phần tử (No Overlap)**: Không bị nút nổi (FAB `Director Insights`), header, hay bottom bar đè lên nút thao tác / nội dung chính.
    3. **Không vùng đen / khung rỗng bất thường**: Không để iframe/khung preview chiếm hết màn hình mobile đẩy form ra khỏi khung nhìn.
    4. **Thấy rõ 100% tính năng vừa sửa**: Mọi nút mới, trạng thái mới, bảng/modal mới phải hiển thị trọn vẹn, sắc nét trong khung hình.
    5. **Đủ Layout Shell**: Có đầy đủ Sidebar/Header/Navigation của app thật.
  - Nếu phát hiện BẤT KỲ lỗi nào khi kiểm tra ảnh → **BẮT BUỘC sửa CSS/UI thật, rebuild, chụp lại ảnh mới, và mở `read_file` xác nhận lại lần nữa** cho đến khi ảnh sạch 100% mới được commit và mở/cập nhật PR.

### Trụ Cột 4: Xác minh phân quyền vai trò (Role Authorization Proof)
- Kiểm tra tính năng với ít nhất **2 tài khoản có vai trò khác nhau**:
  - Tài khoản Quản trị / Quản lý: Ví dụ `admin@company.com` $\rightarrow$ Thấy đầy đủ nút Duyệt, nút Sửa, bảng số liệu toàn công ty.
  - Tài khoản Nhân viên: Ví dụ `ducnt.netviet@gmail.com` $\rightarrow$ Nút duyệt bị ẩn, chỉ thấy dữ liệu cá nhân của chính mình.

---

## 2. Các hành vi bị CẤM TUYỆT ĐỐI (Strict Anti-Patterns)

1. 🚫 **TUYỆT ĐỐI CẤM TẠO FILE HTML MOCK / PREVIEW TĨNH**:
   - Nghiêm cấm tạo các file tạm như `test-preview.html`, `mock-ui.html` rồi mở bằng trình duyệt để chụp ảnh đối phó.
   - Mọi minh chứng không xuất phát từ ứng dụng đang chạy thật đều bị coi là **GIẢ MẠO VÀ BỊ TỪ CHỐI NGHIỆM THU**.
2. 🚫 **CẤM BỊA SỐ LIỆU TĨNH**:
   - Không được gán cứng các con số đẹp vào file JS nếu database thực tế trả về số liệu khác.
3. 🚫 **CẤM BÁO CÁO MƠ HỒ**:
   - Không dùng các câu chữ cảm tính như: *"Tôi đã sửa xong, chắc chắn giao diện đã chuẩn"*. Phải nêu rõ lệnh đã chạy và kết quả thực tế.

---

## 3. Mẫu báo cáo nghiệm thu 4 Trụ Cột

Khi hoàn thành task hoặc báo cáo người dùng, trình bày theo mẫu sau:

```markdown
### 🎯 Báo cáo Nghiệm thu 4 Trụ Cột — [Tên tính năng / Bug Fix]

#### 1. Kiểm thử tự động (npm test)
- [x] Đã chạy `npm test` - Kết quả: **PASS 4/4 suites (100%)**
- Log: `geofence.test.js: PASS`, `attendance-period.test.js: PASS`, `multi-proof.test.js: PASS`, `security-audit.test.js: PASS`.

#### 2. API & D1 Database
- [x] Endpoint: `POST /api/attendance/check-in` -> HTTP 200 OK
- [x] D1 Query: Đã lưu bản ghi mới vào bảng `attendance_logs` với `user_id = 576`, tọa độ hợp lệ.

#### 3. Minh chứng trực quan (Visual Proof)
- [x] Giao diện Desktop (1440px): Đầy đủ Sidebar, thông tin nhân viên hiển thị đúng chuẩn.
- [x] Giao diện Mobile PWA (390px): Bottom navigation hiển thị mượt mà, không vỡ layout.
- Ảnh chụp minh chứng: `docs/screenshots/<filename>.png` (hoặc ảnh đính kèm).

#### 4. Phân quyền vai trò (Role Proof)
- [x] Tài khoản Nhân viên (`ducnt.netviet@gmail.com`): Không xuất hiện nút duyệt đơn của người khác.
- [x] Tài khoản Admin (`admin@company.com`): Có đầy đủ thẩm quyền cấu hình và xem danh sách toàn công ty.
```

---

## 4. Checklist nhanh trước khi gửi nghiệm thu
- [ ] `npm test` chạy xanh 100% không có lỗi.
- [ ] D1 database phản hồi đúng dữ liệu thực tế.
- [ ] Ảnh chụp màn hình được lấy từ ứng dụng thật (`localhost:3000` hoặc Cloudflare Worker Demo).
- [ ] Đã xác nhận trên cả Desktop và Mobile viewport.
- [ ] Đã kiểm tra phân quyền tài khoản đầy đủ.
