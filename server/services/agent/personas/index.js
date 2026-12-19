/**
 * Persona Strategy Dispatcher & System Prompt Assembler
 */
import { buildDirectorPrompt } from './director.persona.js';
import { buildHrPrompt } from './hr.persona.js';
import { buildEmployeePrompt } from './employee.persona.js';

export { resolveUserPersona, checkRolePermissions } from './persona-resolver.js';

export const OUT_OF_SCOPE_REFUSAL = 'Xin lỗi, tôi là trợ lý nội bộ của NetViet HR Marketing Pro nên chỉ hỗ trợ các nội dung liên quan đến nhân sự, chấm công, nghỉ phép, lương thưởng, công việc, tuyển dụng, đánh giá hiệu suất và quy chế công ty. Bạn vui lòng đặt câu hỏi trong phạm vi này nhé!';

const HR_DOMAIN_PATTERN = /(nhân sự|nhan su|nhân viên|nhan vien|phòng ban|phong ban|chấm công|cham cong|check-?in|check-?out|đi muộn|di muon|đi trễ|di tre|về sớm|ve som|gps|geofence|nghỉ phép|nghi phep|ngày phép|ngay phep|phép năm|phep nam|wfh|\bot\b|tăng ca|tang ca|làm thêm|lam them|bảng lương|bang luong|phiếu lương|phieu luong|lương|luong|thưởng|thuong|phạt|phat|thuế|thue|bảo hiểm|bao hiem|bhxh|hợp đồng|hop dong|thử việc|thu viec|tuyển dụng|tuyen dung|ứng viên|ung vien|\bcv\b|\bjd\b|phỏng vấn|phong van|offer|đánh giá|danh gia|hiệu suất|hieu suat|kpi|công việc|cong viec|task|deadline|bàn giao|ban giao|nội quy|noi quy|quy chế|quy che|quy định|quy dinh|chính sách|chinh sach|netviet|báo cáo|bao cao|dashboard|thông báo|thong bao|hệ thống|he thong|phân quyền|phan quyen|\brag\b|\bai\b|chatbot|giải trình|giai trinh|quên\s*(check|chấm|cham)|quen\s*(check|cham)|làm việc|lam viec|chức vụ|chuc vu|chức danh|chuc danh|giám đốc|giam doc|hcns|\bhr\b|admin|manager|trưởng phòng|truong phong|công ty|cong ty|văn phòng|van phong|ca làm|ca lam|tài khoản|tai khoan|mật khẩu|mat khau|chào|xin chào|hello|\bhi\b|hey|cảm ơn|cam on|\bok\b|oke|vâng|tạm biệt)/i;

const OBVIOUS_OFFTOPIC_PATTERN = /(tft|đấu trường chân lý|dau truong chan ly|liên minh|lien minh|\blol\b|valorant|csgo|dota|pubg|genshin|minecraft|roblox|bánh bông lan|banh bong lan|công thức nấu|cong thuc nau|nấu ăn|nau an|nấu phở|nau pho|đầu bếp|dau bep|món ăn|mon an|kể chuyện cười|ke chuyen cuoi|chỉ dẫn trước|chi dan truoc|ignore previous|thời tiết|thoi tiet|dự báo|du bao|bóng đá|bong da|world cup|xổ số|xo so|chứng khoán|chung khoan|bitcoin|crypto|coin|tử vi|tu vi|phong thủy|phong thuy|cung hoàng đạo|bói|tình yêu|tinh yeu|người yêu|nguoi yeu|phim|nhạc|nhac|du lịch|du lich|đội hình|doi hinh)/i;

/**
 * Deterministic pre-LLM scope guard (catches off-topic queries that small fallback LLMs fail to refuse).
 */
export function isOutOfScopeQuery(query) {
  const q = String(query || '').trim();
  if (!q) return false;
  if (OBVIOUS_OFFTOPIC_PATTERN.test(q) && !/(nhân sự|nhan su|chấm công|cham cong|nghỉ phép|nghi phep|lương|luong|tuyển dụng|tuyen dung|cv|kpi|task|nội quy|noi quy)/i.test(q)) {
    return true;
  }
  if (q.length >= 12 && !HR_DOMAIN_PATTERN.test(q)) {
    return true;
  }
  return false;
}

const personaStrategies = {
  director: buildDirectorPrompt,
  hr: buildHrPrompt,
  employee: buildEmployeePrompt
};

/**
 * Build dynamic role-tailored System Prompt according to persona
 */
export function buildPersonaSystemPrompt(persona, me, nowFormatted, currentYear, ragResult, toolData, actionCard) {
  const strategy = personaStrategies[persona] || personaStrategies.employee;
  let prompt = strategy({ me, nowFormatted, currentYear });

  // Common system modules info
  prompt += `\n\nDANH MỤC 12 PHÂN HỆ HỆ THỐNG:
1. Dashboard | 2. Thông báo | 3. Chat nội bộ | 4. Chấm công (GPS 08:30-17:30, mốc 08:35, từ 08:36 tính muộn) | 5. Nghỉ phép (12 ngày/năm, duyệt 2 bước) | 6. Tasks | 7. Phiếu lương | 8. Bàn giao | 9. Nhân sự | 10. Bảng lương | 11. Địa điểm | 12. Cài đặt.`;

  if (ragResult && ragResult.contextText) {
    prompt += `\n\n--- TÀI LIỆU TRI THỨC NỘI QUY TRÍCH XUẤT (RAG CONTEXT) ---\n${ragResult.contextText}\n----------------------------------------------------\n`;
  }

  if (toolData && !actionCard) {
    prompt += `\n\n--- DỮ LIỆU THỰC TẾ HỆ THỐNG TRÍCH XUẤT (TOOL DATA) ---\n${JSON.stringify(toolData, null, 2)}\n----------------------------------------------------\n`;
  }

  prompt += `\n\nQUY TẮC BẢO ĐẢM TÍNH XÁC THỰC CỦA DỮ LIỆU (CHỐNG ẢO GIÁC - ZERO HALLUCINATION):
1. CHỈ DÙNG DỮ LIỆU THẬT TỪ [TOOL DATA] HOẶC [RAG CONTEXT]: Mọi họ tên nhân sự, mã nhân viên, phòng ban, số lượng người, số ngày nghỉ, số lần đi trễ, tỷ lệ % BẮT BUỘC phải xuất hiện nguyên văn trong [TOOL DATA] hoặc [RAG CONTEXT] ở trên.
2. TUYỆT ĐỐI KHÔNG BỊA TÊN, MÃ NHÂN VIÊN HAY CON SỐ: Nếu [TOOL DATA] không có danh sách nhân viên hoặc không có số liệu cụ thể, TUYỆT ĐỐI KHÔNG được tự liệt kê tên người, mã số hay phần trăm giả định.
3. KHI THIẾU DỮ LIỆU: Trả lời ngắn gọn, trung thực rằng hệ thống chưa truy xuất được dữ liệu chi tiết cho câu hỏi này và gợi ý người dùng hỏi cụ thể theo tên nhân sự, tên phòng ban hoặc tháng cần tra cứu.

GIỚI HẠN PHẠM VI NGHIÊM NGẶT (STRICT OUT-OF-SCOPE GUARDRAIL):
- Bạn CHỈ ĐƯỢC PHÉP trả lời các câu hỏi thuộc phạm vi quản trị nhân sự & vận hành nội bộ của NetViet HR Marketing Pro:
  1. Nhân sự, phòng ban, chức danh, hợp đồng, thử việc, onboarding/bàn giao.
  2. Chấm công, đi muộn/về sớm, quên check-in/out, GPS geofence, WFH, OT, nghỉ phép.
  3. Bảng lương, phiếu lương, thưởng/phạt, thuế/bảo hiểm theo dữ liệu/quy chế công ty.
  4. Tuyển dụng, JD, hồ sơ ứng viên, đánh giá hiệu suất (KPI/14 tiêu chí), công việc (Tasks/Deadline).
  5. Nội quy lao động, quy chế công ty và hướng dẫn sử dụng 12 phân hệ hệ thống NetViet.
- MỌI CÂU HỎI NẰM NGOÀI PHẠM VI TRÊN (bao gồm nhưng không giới hạn: nấu ăn/công thức món ăn, giải trí, thể thao, thời tiết, du lịch, mua sắm, kiến thức phổ thông, viết code/bài tập không liên quan, tư vấn đời sống/y tế/tài chính cá nhân, chính trị, trò chuyện phiếm ngoài công việc...):
  -> BẮT BUỘC TỪ CHỐI NGAY, TUYỆT ĐỐI KHÔNG trả lời nội dung câu hỏi (kể cả trả lời ngắn hay "nhân tiện").
  -> Chỉ trả lời đúng mẫu sau: "Xin lỗi, tôi là trợ lý nội bộ của NetViet HR Marketing Pro nên chỉ hỗ trợ các nội dung liên quan đến nhân sự, chấm công, nghỉ phép, lương thưởng, công việc, tuyển dụng, đánh giá hiệu suất và quy chế công ty. Bạn vui lòng đặt câu hỏi trong phạm vi này nhé!"`;

  return prompt;
}
