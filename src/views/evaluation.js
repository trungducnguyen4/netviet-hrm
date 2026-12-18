import { esc, EVAL_GROUPS, EVAL_RATING_SCALE, toast, openModal, closeModal, loadingHTML, emptyHTML, fmtDateTime, fmtDate, noop, safeCb, paginateRows, paginationHTML, bindPagination, sortVietnameseNames, compareVietnameseNames } from '../utils.js?v=20260728-evaluation-policy';
import { api } from '../api.js';
import { EventBus } from '../event-bus.js';
import { icon } from '../icons.js';

// Chính sách thưởng/phạt
const REWARD_ITEMS = [
  '90-100 điểm: thưởng 1-2 triệu đồng',
  '80-89 điểm: thưởng 500.000đ',
  'Không vi phạm deadline cả tháng: +2 điểm',
  'Ý tưởng được ứng dụng thật: +5 điểm',
  'Sáng kiến tiết kiệm chi phí: +3 điểm',
  'Top hiệu suất tuần: thưởng nóng 200-500k',
  'Được chọn tham gia dự án lớn',
];
const PENALTY_ITEMS = [
  'Đi trễ: được miễn 2 lần/tháng (gồm có/không xin phép)',
  'Từ lần đi trễ thứ 3: phạt 20.000đ/lần, trừ vào lương sau khi HCNS xác nhận',
  'Trễ deadline 3 lần/tháng: trừ 5 điểm',
  'Không chủ động báo cáo: HCNS trừ 3 điểm',
  'Quản lý phải hỏi tiến độ: HCNS trừ 5 điểm',
  'Quên check-in/out: 50.000đ/lần',
  'Điểm dưới 50 trong 2 tháng liên tiếp: đề xuất HCNS/BGD xem xét',
];

function rewardPenaltyPolicyHtml() {
  return `
    <div class="eval-policy-block" style="margin-bottom:18px;">
      <div class="section-title">Cơ chế thưởng - phạt</div>
      <div class="eval-reward-penalty-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div style="border-radius:10px;overflow:hidden;border:1px solid #FF9416;background:var(--surface);">
          <div style="background:#FF9416;color:#fff;text-align:center;font-weight:800;font-size:18px;padding:12px;">THƯỞNG</div>
          <ul style="padding:12px 16px 12px 28px;margin:0;font-size:13px;line-height:1.8;color:var(--text);">
            ${REWARD_ITEMS.map(i => `<li>${esc(i)}</li>`).join('')}
          </ul>
        </div>
        <div style="border-radius:10px;overflow:hidden;border:1px solid #C9252D;background:var(--surface);">
          <div style="background:#C9252D;color:#fff;text-align:center;font-weight:800;font-size:18px;padding:12px;">PHẠT</div>
          <ul style="padding:12px 16px 12px 28px;margin:0;font-size:13px;line-height:1.8;color:var(--text);">
            ${PENALTY_ITEMS.map(i => `<li>${esc(i)}</li>`).join('')}
          </ul>
        </div>
      </div>
      <div class="policy-note" style="margin-top:8px;">
        Các khoản thưởng/phạt tiền được đưa sang bảng lương dưới dạng <strong>đề xuất</strong>; HCNS kiểm tra và xác nhận trước khi cộng/trừ.
        Các khoản cộng/trừ điểm chỉ lưu audit, không sửa ngược phiếu đánh giá đã khóa.
      </div>
    </div>
  `;
}

// ════════════════════════════════════════════════
//  Đánh giá hiệu suất
//  1) Quy định & Tiêu chí (read-only, policy card — unchanged from before)
//  2) Workflow TTS: Mentor + Trưởng phòng (song song) → TTS xác nhận →
//     TGĐ phê duyệt → HCNS tiếp nhận & khóa. See server.js /api/evaluations*.
// ════════════════════════════════════════════════
export async function renderEvaluation(el, me) {
  el.innerHTML = loadingHTML();

  const totalMax = EVAL_GROUPS.reduce((s, g) => s + g.maxScore, 0);
  let activeGroup = EVAL_GROUPS[0].key;

  const policyCardHtml = `
    <div class="card" id="eval-policy-card" style="margin-bottom:16px;">
      <div class="page-header" style="margin-bottom:12px;">
        <div class="page-header-left">
          <div class="page-title">${icon('barChart3', 'lg')} <span>Đánh giá hiệu suất</span></div>
          <div class="page-sub">Quy định &amp; tiêu chí đánh giá áp dụng cho nhân viên chính thức và TTS</div>
        </div>
      </div>

      <div class="card-header" style="cursor:pointer;" id="eval-policy-header">
        <div class="card-title">${icon('clipboardCheck', 'sm')} <span>Quy định &amp; Tiêu chí đánh giá</span></div>
        <button id="eval-toggle" class="btn-secondary btn-sm" aria-expanded="false">Mở rộng</button>
      </div>
      <div id="eval-policy-body" style="display:none;margin-top:14px;">
        <!-- 1. Tổng quan chính sách -->
        <div class="section-title">Tổng quan chính sách</div>
        <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-bottom:18px;">
          ${EVAL_GROUPS.map(g => `
            <div class="stat-card" style="--stat-color:${g.color};--stat-bg:${g.color}1A;">
              <div class="stat-icon-wrap" style="color:${g.color};">${icon(g.icon, 'sm')}</div>
              <div class="stat-val" style="color:${g.color};">${g.maxScore} điểm</div>
              <div class="stat-label">${esc(g.label)}</div>
            </div>
          `).join('')}
          <div class="stat-card" style="--stat-color:var(--primary);--stat-bg:var(--primary-light);grid-column:1 / -1;">
            <div class="stat-icon-wrap">${icon('flag', 'sm')}</div>
            <div class="stat-val">${totalMax} điểm</div>
            <div class="stat-label">Tổng điểm đánh giá</div>
          </div>
        </div>

        ${rewardPenaltyPolicyHtml()}

        <!-- 2. Thang xếp loại -->
        <div class="section-title">Thang xếp loại</div>
        <div class="table-wrap" style="margin-bottom:10px;">
          <table>
            <thead><tr><th>Xếp loại</th><th>Điểm</th><th>Hành động áp dụng</th></tr></thead>
            <tbody>
              ${EVAL_RATING_SCALE.map(r => `
                <tr>
                  <td><span class="badge ${r.badge}">${esc(r.label)}</span></td>
                  <td>${esc(r.range)}</td>
                  <td style="max-width:220px;">${esc(r.action)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <div class="policy-note" style="display:flex;align-items:flex-start;gap:8px;">
          ${icon('triangleAlert', 'xs')} <span>Không tự động phạt, cảnh cáo hoặc cho nghỉ. Trường hợp <strong>Dưới chuẩn</strong>/<strong>Yếu</strong> phải qua giải trình, HCNS kiểm tra và người có thẩm quyền phê duyệt.</span>
        </div>

        <!-- 3. Checklist 14 tiêu chí -->
        <div class="section-title">Checklist 14 tiêu chí</div>
        <div class="source-tag-row" id="eval-tabs" style="margin-bottom:10px;">
          ${EVAL_GROUPS.map((g, i) => `
            <button class="filter-chip eval-tab${i===0?' active':''}" data-group="${g.key}" type="button">${g.icon} ${esc(g.label)}: ${g.maxScore} điểm</button>
          `).join('')}
        </div>
        ${EVAL_GROUPS.map(g => `
          <div class="eval-tab-panel" data-panel="${g.key}" style="${g.key===activeGroup?'':'display:none;'}">
            <div class="table-wrap" style="margin-bottom:8px;">
              <table>
                <thead><tr><th>Mã</th><th>Tiêu chí</th><th>Mô tả</th><th>Điểm tối đa</th><th>Thang điểm tham chiếu</th><th>${esc(g.evidenceHeader || 'Ghi chú')}</th></tr></thead>
                <tbody>
                  ${g.criteria.map(c => `
                    <tr>
                      <td><span class="badge badge-gray">${esc(c.code)}</span></td>
                      <td style="font-weight:600;white-space:normal;min-width:140px;">${esc(c.name)}</td>
                      <td style="white-space:normal;min-width:160px;color:var(--text-2);">${esc(c.desc)}</td>
                      <td><span class="badge" style="background:${g.color}1A;color:${g.color};">${c.max}đ</span></td>
                      <td style="white-space:normal;min-width:180px;font-size:12px;color:var(--text-3);">${esc(c.scale)}</td>
                      <td style="white-space:normal;min-width:120px;font-size:12px;color:var(--text-3);">${esc(c.note) || '—'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `).join('')}

        <!-- 4. Lưu ý -->
        <div class="section-title">Lưu ý</div>
        <ul style="margin:0 0 4px 18px;padding:0;font-size:13px;line-height:22px;color:var(--text-2);">
          <li>Áp dụng chung cho nhân viên chính thức và TTS.</li>
          <li>Phiếu cần nhân viên, người đánh giá và Ban Giám đốc xác nhận/phê duyệt.</li>
          <li>Điểm sau khi BGĐ duyệt và HCNS khóa là điểm chính thức.</li>
          <li>Phần quy định này chỉ hiển thị để tham khảo, không thể chỉnh sửa tại đây.</li>
        </ul>
      </div>
    </div>

    <div id="eval-auto-section" style="margin-bottom:16px;"></div>

    <div id="eval-workflow"></div>
  `;

  el.innerHTML = policyCardHtml;

  // Collapse/expand toggle
  const toggleBtn = document.getElementById('eval-toggle');
  const bodyEl = document.getElementById('eval-policy-body');
  toggleBtn?.addEventListener('click', () => {
    if (!bodyEl) return;
    const collapsed = bodyEl.classList.toggle('hidden');
    toggleBtn.textContent = collapsed ? 'Mở rộng' : 'Thu gọn';
    toggleBtn.setAttribute('aria-expanded', String(!collapsed));
  });

  // Checklist tabs
  document.querySelectorAll('.eval-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.eval-tab').forEach(b => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.eval-tab-panel').forEach(p => {
        p.style.display = p.dataset.panel === btn.dataset.group ? '' : 'none';
      });
    });
  });

  // Automated Monthly Evaluation Dashboard (Attendance + Tasks + Leave/OT + KPI + AI)
  const autoSectionEl = document.getElementById('eval-auto-section');
  if (autoSectionEl) renderAutoEvaluationSection(autoSectionEl, me);

  // Workflow: assignment/scoring/approval — role-scoped, appended below the policy card
  const workflowEl = document.getElementById('eval-workflow');
  if (workflowEl) renderWorkflowSection(workflowEl, me);

  el._cleanup = () => {};

  EventBus.bindView(el, 'evaluations', () => {
    const wEl = document.getElementById('eval-workflow');
    if (wEl) renderWorkflowSection(wEl, me);
  });
  EventBus.bindView(el, 'evaluation:*', () => {
    const wEl = document.getElementById('eval-workflow');
    if (wEl) renderWorkflowSection(wEl, me);
  });
}

// ════════════════════════════════════════════════
//  ROLE HELPERS (mirror server.js — HCNS/BGD are DEPARTMENTS, not roles)
// ════════════════════════════════════════════════
function isHr(u) { return u.role === 'admin' || u.department === 'Phòng HCNS'; }
function isCeo(u) { return u.role === 'admin' || u.department === 'Ban Giám Đốc'; }
function isTTSUser(u) { return u.lifecycle_status === 'Thực tập'; }

const STATUS_META = {
  DRAFT:                       { label: 'Nháp',                       cls: 'badge-gray' },
  MENTOR_REVIEW:               { label: 'Đang đánh giá',              cls: 'badge-info' },
  EMPLOYEE_REVISION_REQUESTED: { label: 'TTS yêu cầu điều chỉnh',     cls: 'badge-warning' },
  CEO_REVISION_REQUESTED:      { label: 'BGĐ yêu cầu đánh giá lại',   cls: 'badge-warning' },
  EMPLOYEE_CONFIRMATION:       { label: 'Chờ TTS xác nhận',           cls: 'badge-info' },
  PENDING_CEO_APPROVAL:        { label: 'Chờ TGĐ phê duyệt',          cls: 'badge-warning' },
  CEO_APPROVED:                { label: 'Đã phê duyệt',               cls: 'badge-success' },
  HR_RECEIVED:                 { label: 'HCNS đã tiếp nhận',          cls: 'badge-success' },
  LOCKED:                      { label: 'Đã khóa',                    cls: 'badge-gray' },
};
let evalAdminPage = 1;
let evalAssignedPage = 1;

function statusBadgeHtml(status) {
  const m = STATUS_META[status] || { label: status || '—', cls: 'badge-gray' };
  return `<span class="badge ${m.cls}">${esc(m.label)}</span>`;
}
// TTS-facing label — during the parallel review phase, distinguishes who has scored so far.
function ttsStatusLabel(ev) {
  if (!ev) return 'Chưa mở';
  const reviewish = ['MENTOR_REVIEW', 'EMPLOYEE_REVISION_REQUESTED', 'CEO_REVISION_REQUESTED'];
  if (reviewish.includes(ev.status)) {
    if (ev.status === 'EMPLOYEE_REVISION_REQUESTED' && !ev.mentor_submitted_at && !ev.department_submitted_at) return 'TTS yêu cầu điều chỉnh';
    if (ev.status === 'CEO_REVISION_REQUESTED' && !ev.mentor_submitted_at && !ev.department_submitted_at) return 'Chờ đánh giá lại (BGĐ trả về)';
    if (ev.mentor_submitted_at && !ev.department_submitted_at) return 'Mentor đã đánh giá';
    if (!ev.mentor_submitted_at && ev.department_submitted_at) return 'Trưởng phòng đã đánh giá';
    return 'Đang chờ đánh giá';
  }
  return (STATUS_META[ev.status] || {}).label || ev.status;
}
function ttsStatusBadge(ev) {
  const label = ttsStatusLabel(ev);
  const cls = ev && STATUS_META[ev.status] ? STATUS_META[ev.status].cls : 'badge-gray';
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}
function groupTotal(scores, group) { return group.criteria.reduce((s, c) => s + (Number((scores || {})[c.code]) || 0), 0); }
function grandTotal(scores) { return EVAL_GROUPS.reduce((s, g) => s + groupTotal(scores, g), 0); }
function ratingFor(total) { return EVAL_RATING_SCALE.find(r => total >= r.min && total <= r.max) || EVAL_RATING_SCALE[EVAL_RATING_SCALE.length - 1]; }
function withinPeriodWindow(ev) {
  if (!ev.period_start || !ev.period_end) return false;
  const t = new Date().toISOString().slice(0, 10);
  return t >= ev.period_start && t <= ev.period_end;
}

// ════════════════════════════════════════════════
//  WORKFLOW SECTION — role-scoped, rendered below the policy card
// ════════════════════════════════════════════════
async function renderWorkflowSection(el, me) {
  el.innerHTML = loadingHTML();
  const hr = isHr(me), ceo = isCeo(me);
  let evaluations = [], periods = [], basicUsers = [];
  try {
    const [evR, pR] = await Promise.all([api.getEvaluations(), api.getEvalPeriods()]);
    evaluations = sortVietnameseNames(evR.evaluations || [], 'user_name');
    periods = pR.periods || [];
    if (hr || ceo) basicUsers = sortVietnameseNames((await api.getUsersBasic()).users || [], 'full_name');
  } catch (e) {
    el.innerHTML = `<div class="card">${emptyHTML('triangleAlert', 'Không thể tải dữ liệu đánh giá hiệu suất')}</div>`;
    return;
  }

  const latestPeriod = periods[0] || null;
  const sections = [];

  if (hr || ceo) sections.push(adminSectionHtml(periods, evaluations, basicUsers, latestPeriod));

  const assignedToMe = evaluations.filter(e => (e.mentor_id === me.id || e.department_head_id === me.id) && e.user_id !== me.id);
  if (assignedToMe.length) sections.push(assignedSectionHtml(assignedToMe));

  if (isTTSUser(me) && !hr && !ceo) {
    const own = evaluations.find(e => e.user_id === me.id) || null;
    sections.push(ttsSectionHtml(own));
  }

  if (hr || ceo) {
    sections.push('<div id="eval-report-section"></div>');
    sections.push('<div id="eval-dash-section"></div>');
  }

  if (!sections.length) { el.innerHTML = ''; return; }
  el.innerHTML = sections.join('');
  wireWorkflowHandlers(el, me, { evaluations, periods, basicUsers });

  // ── Report & Dashboard sections (HCNS/BGD) ──
  if (hr || ceo) {
    const reportEl = el.querySelector('#eval-report-section');
    const dashEl = el.querySelector('#eval-dash-section');
    if (reportEl) renderEvalReport(reportEl, me, latestPeriod);
    if (dashEl) renderEvalDashboard(dashEl, me, latestPeriod);
  }
}

function adminSectionHtml(periods, evaluations, basicUsers, latestPeriod) {
  const ttsUsers = basicUsers.filter(u => u.lifecycle_status === 'Thực tập');
  const assignedUserIds = new Set(evaluations.filter(e => latestPeriod && e.period_id === latestPeriod.id).map(e => e.user_id));
  const unassigned = ttsUsers.filter(u => !assignedUserIds.has(u.id));

  return `
  <div class="card" style="margin-bottom:16px;">
    <div class="card-header">
      <div class="card-title" style="display:flex;align-items:center;gap:6px;">${icon('calendarDays', 'sm')} <span>Kỳ đánh giá hiệu suất</span></div>
      <button class="btn-secondary btn-sm" id="eval-period-new-btn">+ Mở kỳ mới</button>
    </div>
    ${latestPeriod ? `
      <div class="detail-grid">
        <div class="detail-item"><div class="detail-label">Kỳ gần nhất</div><div class="detail-val">Tháng ${latestPeriod.month}/${latestPeriod.year}</div></div>
        <div class="detail-item"><div class="detail-label">Thời gian</div><div class="detail-val">${esc(fmtDate(latestPeriod.start_date))} → ${esc(fmtDate(latestPeriod.end_date))}</div></div>
      </div>` : `<div style="font-size:13px;color:var(--text-3);padding:6px 0;">Chưa có kỳ đánh giá nào được mở.</div>`}
    <div id="eval-period-form-wrap" class="hidden" style="margin-top:10px;border-top:1px solid var(--divider);padding-top:10px;">
      <div class="input-row">
        <div class="field"><label>Tháng</label><input type="number" id="ep-month" min="1" max="12" value="${new Date().getMonth() + 1}"></div>
        <div class="field"><label>Năm</label><input type="number" id="ep-year" value="${new Date().getFullYear()}"></div>
      </div>
      <div class="input-row">
        <div class="field"><label>Ngày bắt đầu (dd/mm/yyyy)</label><input type="text" id="ep-start" readonly></div>
        <div class="field"><label>Ngày kết thúc (dd/mm/yyyy)</label><input type="text" id="ep-end" readonly></div>
      </div>
      <div style="font-size:12px;color:var(--text-3);margin-top:-4px;margin-bottom:10px;">Kỳ đánh giá cố định: từ ngày 28 tháng trước đến ngày 03 tháng sau.</div>
      <button class="btn-primary btn-sm" id="ep-save">Lưu kỳ đánh giá</button>
    </div>
  </div>

  ${latestPeriod ? `
  <div class="card" style="margin-bottom:16px;">
    <div class="card-header"><div class="card-title" style="display:flex;align-items:center;gap:6px;">${icon('users', 'sm')} <span>Phân công đánh giá — Tháng ${latestPeriod.month}/${latestPeriod.year}</span></div></div>
    ${unassigned.length ? `
      <div class="input-row">
        <div class="field"><label>TTS</label><select id="asg-tts"><option value="">-- Chọn TTS --</option>${unassigned.map(u => `<option value="${u.id}">${esc(u.full_name)}</option>`).join('')}</select></div>
        <div class="field"><label>Mentor</label><select id="asg-mentor"><option value="">-- Chọn mentor --</option>${basicUsers.map(u => `<option value="${u.id}">${esc(u.full_name)}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label>Trưởng phòng</label><select id="asg-dept"><option value="">-- Chọn trưởng phòng --</option>${basicUsers.map(u => `<option value="${u.id}">${esc(u.full_name)}</option>`).join('')}</select></div>
      <button class="btn-primary btn-sm" id="asg-save">Phân công</button>
    ` : `<div style="font-size:13px;color:var(--text-3);">Đã phân công cho tất cả TTS trong kỳ này.</div>`}
  </div>` : ''}

  <div class="card" style="margin-bottom:16px;">
    <div class="card-header"><div class="card-title" style="display:flex;align-items:center;gap:6px;">${icon('fileText', 'sm')} <span>Tất cả phiếu đánh giá</span></div></div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>TTS</th><th>Kỳ</th><th>Mentor</th><th>Trưởng phòng</th><th>Trạng thái</th></tr></thead>
        <tbody>
          ${evaluations.length ? paginateRows(evaluations, evalAdminPage).rows.map(e => `
            <tr class="eval-row" data-id="${e.id}" style="cursor:pointer;">
              <td>${esc(e.user_name || '—')}</td>
              <td>${e.period_month || '—'}/${e.period_year || ''}</td>
              <td>${esc(e.mentor_name || '—')}</td>
              <td>${esc(e.department_head_name || '—')}</td>
              <td>${statusBadgeHtml(e.status)}</td>
            </tr>
          `).join('') : `<tr><td colspan="5" style="text-align:center;color:var(--text-3);">Chưa có phiếu đánh giá nào</td></tr>`}
        </tbody>
      </table>
    </div>
    <div id="eval-admin-pagination">${paginationHTML(paginateRows(evaluations, evalAdminPage))}</div>
  </div>`;
}

function assignedSectionHtml(list) {
  return `
  <div class="card" style="margin-bottom:16px;">
    <div class="card-header"><div class="card-title" style="display:flex;align-items:center;gap:6px;">${icon('clipboardCheck', 'sm')} <span>Đánh giá được phân công</span></div></div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>TTS</th><th>Mã NV</th><th>Phòng ban</th><th>Vị trí</th><th>Kỳ</th><th>Thời hạn</th><th>Trạng thái</th></tr></thead>
        <tbody>
          ${paginateRows(list, evalAssignedPage).rows.map(e => `
            <tr class="eval-row" data-id="${e.id}" style="cursor:pointer;">
              <td>${esc(e.user_name || '—')}</td>
              <td>${esc(e.user_code || '—')}</td>
              <td>${esc(e.user_department || '—')}</td>
              <td>${esc(e.user_position || '—')}</td>
              <td>${e.period_month || '—'}/${e.period_year || ''}</td>
              <td style="font-size:12px;">${esc(fmtDate(e.period_start || ''))} → ${esc(fmtDate(e.period_end || ''))}</td>
              <td>${statusBadgeHtml(e.status)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    <div id="eval-assigned-pagination">${paginationHTML(paginateRows(list, evalAssignedPage))}</div>
  </div>`;
}

function ttsSectionHtml(ev) {
  const daysLeft = ev && ev.period_end ? Math.ceil((new Date(ev.period_end) - new Date()) / 86400000) : null;
  return `
  <div class="card" style="margin-bottom:16px;">
    <div class="card-header"><div class="card-title" style="display:flex;align-items:center;gap:6px;">${icon('chartLine', 'sm')} <span>Đánh giá hiệu suất tháng</span></div></div>
    ${ev ? `
      <div class="detail-grid">
        <div class="detail-item"><div class="detail-label">Tháng đánh giá</div><div class="detail-val">${ev.period_month}/${ev.period_year}</div></div>
        <div class="detail-item"><div class="detail-label">Thời gian</div><div class="detail-val">${esc(fmtDate(ev.period_start || ''))} → ${esc(fmtDate(ev.period_end || ''))}</div></div>
        <div class="detail-item"><div class="detail-label">Còn lại</div><div class="detail-val">${daysLeft != null ? (daysLeft >= 0 ? daysLeft + ' ngày' : 'Đã kết thúc') : '—'}</div></div>
        <div class="detail-item"><div class="detail-label">Mentor</div><div class="detail-val">${esc(ev.mentor_name || '—')}</div></div>
        <div class="detail-item"><div class="detail-label">Trưởng phòng</div><div class="detail-val">${esc(ev.department_head_name || '—')}</div></div>
        <div class="detail-item"><div class="detail-label">Trạng thái</div><div class="detail-val">${ttsStatusBadge(ev)}</div></div>
      </div>
      <button class="btn-primary btn-sm" style="margin-top:10px;" id="tts-eval-view">Xem phiếu đánh giá</button>
    ` : `<div style="font-size:13px;color:var(--text-3);padding:6px 0;">Chưa mở kỳ đánh giá cho tháng này.</div>`}
  </div>`;
}

function wireWorkflowHandlers(el, me, ctx) {
  const refresh = () => renderWorkflowSection(el, me);
  bindPagination(document.getElementById('eval-admin-pagination'), page => { evalAdminPage = page; refresh(); });
  bindPagination(document.getElementById('eval-assigned-pagination'), page => { evalAssignedPage = page; refresh(); });

  document.getElementById('eval-period-new-btn')?.addEventListener('click', () => {
    document.getElementById('eval-period-form-wrap')?.classList.toggle('hidden');
  });

  const syncEvalPeriodDates = () => {
    const month = parseInt(document.getElementById('ep-month')?.value, 10);
    const year = parseInt(document.getElementById('ep-year')?.value, 10);
    if (!month || month < 1 || month > 12 || !year) return;
    const pad = value => String(value).padStart(2, '0');
    const startMonth = month === 1 ? 12 : month - 1;
    const startYear = month === 1 ? year - 1 : year;
    const endMonth = month === 12 ? 1 : month + 1;
    const endYear = month === 12 ? year + 1 : year;
    const sEl = document.getElementById('ep-start');
    const eEl = document.getElementById('ep-end');
    if (sEl) sEl.value = `28/${pad(startMonth)}/${startYear}`;
    if (eEl) eEl.value = `03/${pad(endMonth)}/${endYear}`;
  };
  syncEvalPeriodDates();
  document.getElementById('ep-month')?.addEventListener('input', syncEvalPeriodDates);
  document.getElementById('ep-year')?.addEventListener('input', syncEvalPeriodDates);

  document.getElementById('ep-save')?.addEventListener('click', async () => {
    const month = parseInt(document.getElementById('ep-month').value, 10);
    const year = parseInt(document.getElementById('ep-year').value, 10);
    if (!month || !year) { toast('Vui lòng nhập tháng và năm kỳ đánh giá', 'error'); return; }
    const btn = document.getElementById('ep-save');
    btn.disabled = true;
    try { await api.createEvalPeriod({ month, year }); toast('Đã mở kỳ đánh giá', 'success'); refresh(); }
    catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  });

  document.getElementById('asg-save')?.addEventListener('click', async () => {
    const ttsId = document.getElementById('asg-tts').value;
    const mentorId = document.getElementById('asg-mentor').value;
    const deptId = document.getElementById('asg-dept').value;
    if (!ttsId || !mentorId || !deptId) { toast('Vui lòng chọn đầy đủ TTS, Mentor và Trưởng phòng', 'error'); return; }
    const latest = ctx.periods[0];
    const btn = document.getElementById('asg-save');
    btn.disabled = true;
    try {
      await api.assignEvaluation({ period_id: latest.id, user_id: parseInt(ttsId, 10), mentor_id: parseInt(mentorId, 10), department_head_id: parseInt(deptId, 10) });
      toast('Đã phân công đánh giá', 'success'); refresh();
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  });

  el.querySelectorAll('.eval-row').forEach(row => {
    row.addEventListener('click', () => openEvaluationDetail(parseInt(row.dataset.id, 10), me, refresh));
  });

  document.getElementById('tts-eval-view')?.addEventListener('click', () => {
    const own = ctx.evaluations.find(e => e.user_id === me.id);
    if (own) openEvaluationDetail(own.id, me, refresh);
  });
}

// ════════════════════════════════════════════════
//  DASHBOARD CARD (TTS) — reuses ttsSectionHtml + the same detail modal
// ════════════════════════════════════════════════
export async function renderEvalDashboardCard(el, me) {
  if (!isTTSUser(me)) { el.innerHTML = ''; return; }
  el.innerHTML = loadingHTML();
  try {
    const evR = await api.getEvaluations();
    const own = (evR.evaluations || []).find(e => e.user_id === me.id) || null;
    el.innerHTML = ttsSectionHtml(own);
    document.getElementById('tts-eval-view')?.addEventListener('click', () => {
      if (own) openEvaluationDetail(own.id, me, () => renderEvalDashboardCard(el, me));
    });
  } catch (e) {
    el.innerHTML = '';
  }
}

// ════════════════════════════════════════════════
//  DETAIL MODAL — criteria scoring (Mentor/Trưởng phòng), TTS confirm/revision,
//  TGĐ approval, HCNS receive/lock. Same modal for every role — actions shown
//  differ by role + current status (no free-choice status dropdown anywhere).
// ════════════════════════════════════════════════
export async function openEvaluationDetail(evalId, me, onRefresh = noop) {
  onRefresh = safeCb(onRefresh);
  let data;
  try { data = await api.getEvaluation(evalId); }
  catch (e) { toast(e.message, 'error'); return; }
  renderEvalModal(data.evaluation, data.history || [], me, onRefresh);
}

function buildCriteriaTable(mentorScores, mentorComments, deptScores, deptComments, canEditMentor, canEditDept) {
  return EVAL_GROUPS.map(g => `
    <div class="section-title" style="margin-top:14px;">${g.icon} ${esc(g.label)} · ${g.maxScore}đ</div>
    <div class="table-wrap" style="margin-bottom:8px;">
      <table>
        <thead><tr>
          <th>Mã</th><th>Tiêu chí</th><th>Tối đa</th>
          <th>Điểm Mentor</th><th>NX Mentor</th>
          <th>Điểm Trưởng phòng</th><th>NX Trưởng phòng</th>
        </tr></thead>
        <tbody>
          ${g.criteria.map(c => `
            <tr>
              <td><span class="badge badge-gray">${esc(c.code)}</span></td>
              <td style="white-space:normal;min-width:180px;font-weight:600;">${esc(c.name)}</td>
              <td>${c.max}đ</td>
              <td style="min-width:60px;">${canEditMentor
                ? `<input type="number" class="ev-input" data-role="mentor" data-field="score" data-code="${c.code}" min="0" max="${c.max}" value="${mentorScores[c.code] ?? ''}" style="width:68px;">`
                : (mentorScores[c.code] !== undefined ? `<span class="badge" style="background:${g.color}1A;color:${g.color};">${esc(String(mentorScores[c.code]))}đ</span>` : '—')}
              </td>
              <td style="min-width:130px;">${canEditMentor
                ? `<input type="text" class="ev-input" data-role="mentor" data-field="comment" data-code="${c.code}" value="${esc(mentorComments[c.code] || '')}" placeholder="Nhận xét...">`
                : `<span style="font-size:12px;color:var(--text-2);">${esc(mentorComments[c.code] || '—')}</span>`}
              </td>
              <td style="min-width:60px;">${canEditDept
                ? `<input type="number" class="ev-input" data-role="dept" data-field="score" data-code="${c.code}" min="0" max="${c.max}" value="${deptScores[c.code] ?? ''}" style="width:68px;">`
                : (deptScores[c.code] !== undefined ? `<span class="badge" style="background:${g.color}1A;color:${g.color};">${esc(String(deptScores[c.code]))}đ</span>` : '—')}
              </td>
              <td style="min-width:130px;">${canEditDept
                ? `<input type="text" class="ev-input" data-role="dept" data-field="comment" data-code="${c.code}" value="${esc(deptComments[c.code] || '')}" placeholder="Nhận xét...">`
                : `<span style="font-size:12px;color:var(--text-2);">${esc(deptComments[c.code] || '—')}</span>`}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `).join('');
}

function statusHistoryLabel(status) { return (STATUS_META[status] || {}).label || status; }

function renderEvalModal(ev, history, me, onRefresh = noop) {
  onRefresh = safeCb(onRefresh);
  const isSelf = ev.user_id === me.id;
  const isMentor = ev.mentor_id === me.id;
  const isDept = ev.department_head_id === me.id;
  const hr = isHr(me), ceo = isCeo(me);

  const mentorScores = JSON.parse(ev.mentor_scores || '{}');
  const mentorComments = JSON.parse(ev.mentor_comments || '{}');
  const deptScores = JSON.parse(ev.department_scores || '{}');
  const deptComments = JSON.parse(ev.department_comments || '{}');

  const reviewStatuses = ['MENTOR_REVIEW', 'EMPLOYEE_REVISION_REQUESTED', 'CEO_REVISION_REQUESTED'];
  const inWindow = withinPeriodWindow(ev) || !!ev.window_override;
  const canEditMentor = isMentor && reviewStatuses.includes(ev.status) && !ev.mentor_submitted_at && inWindow;
  const canEditDept = isDept && reviewStatuses.includes(ev.status) && !ev.department_submitted_at && inWindow;
  const mentorReadyButBlocked = isMentor && reviewStatuses.includes(ev.status) && !ev.mentor_submitted_at && !inWindow;
  const deptReadyButBlocked = isDept && reviewStatuses.includes(ev.status) && !ev.department_submitted_at && !inWindow;

  const mentorTotal = grandTotal(mentorScores);
  const deptTotal = grandTotal(deptScores);
  const suggestedScore = ev.mentor_submitted_at && ev.department_submitted_at ? Math.round((mentorTotal + deptTotal) / 2) : (mentorTotal || deptTotal || 0);
  const finalRating = ev.final_approved_score != null ? ratingFor(ev.final_approved_score) : null;

  const body = `
    <div class="detail-grid" style="margin-bottom:6px;">
      <div class="detail-item"><div class="detail-label">TTS</div><div class="detail-val">${esc(ev.user_name || '—')}${ev.user_code ? ` <span style="font-weight:400;color:var(--text-3);">(${esc(ev.user_code)})</span>` : ''}</div></div>
      <div class="detail-item"><div class="detail-label">Phòng ban / Vị trí</div><div class="detail-val">${esc(ev.user_department || '—')} · ${esc(ev.user_position || '—')}</div></div>
      <div class="detail-item"><div class="detail-label">Mentor</div><div class="detail-val">${esc(ev.mentor_name || '—')}</div></div>
      <div class="detail-item"><div class="detail-label">Trưởng phòng</div><div class="detail-val">${esc(ev.department_head_name || '—')}</div></div>
      <div class="detail-item"><div class="detail-label">Kỳ đánh giá</div><div class="detail-val">${ev.period_month || '—'}/${ev.period_year || ''} (${esc(ev.period_start || '')} → ${esc(ev.period_end || '')})</div></div>
      <div class="detail-item"><div class="detail-label">Trạng thái</div><div class="detail-val">${isSelf && !hr && !ceo && !isMentor && !isDept ? ttsStatusBadge(ev) : statusBadgeHtml(ev.status)}</div></div>
    </div>

    ${ev.status === 'EMPLOYEE_REVISION_REQUESTED' && ev.employee_revision_reason ? `
      <div class="policy-note" style="border-left:3px solid var(--warning);display:flex;align-items:flex-start;gap:6px;">
        ${icon('triangleAlert', 'xs')} <div><strong>TTS yêu cầu xem xét lại:</strong> ${esc(ev.employee_revision_reason)}${ev.employee_revision_evidence ? `<br>Minh chứng: <a href="${esc(ev.employee_revision_evidence)}" target="_blank" rel="noopener">${esc(ev.employee_revision_evidence)}</a>` : ''}</div>
      </div>` : ''}
    ${ev.status === 'CEO_REVISION_REQUESTED' && ev.ceo_revision_reason ? `
      <div class="policy-note" style="border-left:3px solid var(--warning);display:flex;align-items:flex-start;gap:6px;">${icon('triangleAlert', 'xs')} <div><strong>Ban Giám đốc yêu cầu đánh giá lại:</strong> ${esc(ev.ceo_revision_reason)}</div></div>` : ''}
    ${(mentorReadyButBlocked || deptReadyButBlocked) ? `
      <div class="policy-note" style="border-left:3px solid var(--warning);display:flex;align-items:flex-start;gap:6px;">
        ${icon('clock3', 'xs')} <div>Ngoài thời gian đánh giá của kỳ này (${esc(ev.period_start || '')} → ${esc(ev.period_end || '')}).${hr || ceo ? `<br><button class="btn-secondary btn-sm" id="ev-reopen" style="margin-top:6px;">Mở lại để chấm điểm</button>` : '<br>Vui lòng liên hệ HCNS/Ban Giám đốc để được mở lại.'}</div>
      </div>` : ''}

    ${buildCriteriaTable(mentorScores, mentorComments, deptScores, deptComments, canEditMentor, canEditDept)}

    <div class="detail-grid" style="margin-top:4px;">
      <div class="detail-item"><div class="detail-label">Tổng điểm Mentor</div><div class="detail-val" style="font-size:18px;font-weight:800;">${ev.mentor_submitted_at ? mentorTotal : '—'}</div></div>
      <div class="detail-item"><div class="detail-label">Tổng điểm Trưởng phòng</div><div class="detail-val" style="font-size:18px;font-weight:800;">${ev.department_submitted_at ? deptTotal : '—'}</div></div>
    </div>

    ${['PENDING_CEO_APPROVAL', 'CEO_APPROVED', 'HR_RECEIVED', 'LOCKED'].includes(ev.status) ? `
      <div class="section-title">Điểm cuối cùng (TGĐ phê duyệt)</div>
      <div class="field">
        <label>Tổng điểm chính thức</label>
        ${ceo && ev.status === 'PENDING_CEO_APPROVAL'
          ? `<input type="number" id="ev-final-score" min="0" max="100" value="${suggestedScore}" data-initial="${suggestedScore}">`
          : `<div class="detail-val" style="font-size:22px;font-weight:800;color:var(--primary);">${ev.final_approved_score != null ? ev.final_approved_score : '—'}${finalRating ? ` <span class="badge ${finalRating.badge}">${esc(finalRating.label)}</span>` : ''}</div>`}
      </div>
      ${ceo && ev.status === 'PENDING_CEO_APPROVAL' ? `
        <div class="field"><label>Nhận xét của TGĐ</label><textarea id="ev-final-comment" rows="2">${esc(ev.final_approved_comment || '')}</textarea></div>
        <div class="field" id="ev-adjust-wrap" style="display:none;"><label>Lý do điều chỉnh điểm *</label><textarea id="ev-adjust-reason" rows="2" placeholder="Bắt buộc nếu thay đổi điểm gợi ý"></textarea></div>
      ` : (ev.final_approved_comment ? `<div class="field"><label>Nhận xét của TGĐ</label><div class="detail-val" style="font-weight:400;">${esc(ev.final_approved_comment)}</div></div>` : '')}
      ${ev.final_adjust_reason ? `<div class="policy-note">Điểm đã điều chỉnh từ <strong>${esc(String(ev.final_score_before_adjust))}</strong> → <strong>${esc(String(ev.final_approved_score))}</strong>. Lý do: ${esc(ev.final_adjust_reason)}</div>` : ''}
    ` : ''}

    ${ev.status === 'EMPLOYEE_CONFIRMATION' && isSelf ? `
      <div class="field" id="ev-revision-wrap" style="display:none;">
        <label>Lý do yêu cầu xem xét lại *</label>
        <textarea id="ev-revision-reason" rows="2"></textarea>
        <label style="margin-top:8px;">Link minh chứng (nếu có)</label>
        <input type="text" id="ev-revision-evidence" placeholder="https://...">
      </div>
    ` : ''}

    <div class="section-title">Lịch sử xử lý</div>
    ${history.length ? history.map(h => `
      <div class="list-item" style="cursor:default;">
        <div class="list-item-content">
          <div class="list-item-title">${esc(statusHistoryLabel(h.to_status))}</div>
          <div class="list-item-sub">${esc(h.changed_by_name || '—')} · ${fmtDateTime(h.created_at)}${h.note ? ' · ' + esc(h.note) : ''}</div>
        </div>
      </div>
    `).join('') : emptyHTML('clock3', 'Chưa có lịch sử xử lý')}
  `;

  const footer = [];
  footer.push(`<button class="btn-secondary" onclick="document.getElementById('modal-overlay').classList.add('hidden')">Đóng</button>`);
  if (canEditMentor) { footer.push(`<button class="btn-secondary" id="ev-mentor-draft">Lưu nháp</button>`); footer.push(`<button class="btn-primary" id="ev-mentor-submit">Gửi đánh giá</button>`); }
  if (canEditDept) { footer.push(`<button class="btn-secondary" id="ev-dept-draft">Lưu nháp</button>`); footer.push(`<button class="btn-primary" id="ev-dept-submit">Gửi đánh giá</button>`); }
  if (ev.status === 'EMPLOYEE_CONFIRMATION' && isSelf) { footer.push(`<button class="btn-secondary" id="ev-request-revision">Yêu cầu xem xét lại</button>`); footer.push(`<button class="btn-primary" id="ev-confirm">Xác nhận kết quả</button>`); }
  if (ev.status === 'PENDING_CEO_APPROVAL' && ceo) { footer.push(`<button class="btn-secondary" id="ev-ceo-revision">Trả lại để đánh giá lại</button>`); footer.push(`<button class="btn-primary" id="ev-ceo-approve">Phê duyệt</button>`); }
  if (ev.status === 'CEO_APPROVED' && hr) footer.push(`<button class="btn-primary" id="ev-hr-receive">Tiếp nhận</button>`);
  if (ev.status === 'HR_RECEIVED' && hr) footer.push(`<button class="btn-primary" id="ev-hr-lock">Khóa phiếu</button>`);

  openModal(`Phiếu đánh giá — ${ev.user_name || ''}`, body, footer.join(''));
  const modalEl = document.getElementById('modal');
  modalEl?.classList.add('modal--scroll-fixed', 'modal--evaluation');

  function collect(role) {
    const scores = {}, comments = {};
    document.querySelectorAll(`.ev-input[data-role="${role}"][data-field="score"]`).forEach(inp => { if (inp.value !== '') scores[inp.dataset.code] = Number(inp.value); });
    document.querySelectorAll(`.ev-input[data-role="${role}"][data-field="comment"]`).forEach(inp => { if (inp.value.trim()) comments[inp.dataset.code] = inp.value.trim(); });
    return { scores, comments };
  }
  async function runAction(action, extra, btn) {
    if (btn) btn.disabled = true;
    try { await api.evalAction(ev.id, { action, ...extra }); toast('Đã lưu', 'success'); closeModal(); onRefresh(); }
    catch (e) { toast(e.message, 'error'); if (btn) btn.disabled = false; }
  }

  document.getElementById('ev-reopen')?.addEventListener('click', (e) => runAction('hr_reopen', {}, e.currentTarget));
  document.getElementById('ev-mentor-draft')?.addEventListener('click', (e) => { const { scores, comments } = collect('mentor'); runAction('mentor_save_draft', { scores, comments }, e.currentTarget); });
  document.getElementById('ev-mentor-submit')?.addEventListener('click', (e) => { const { scores, comments } = collect('mentor'); runAction('mentor_submit', { scores, comments }, e.currentTarget); });
  document.getElementById('ev-dept-draft')?.addEventListener('click', (e) => { const { scores, comments } = collect('dept'); runAction('dept_save_draft', { scores, comments }, e.currentTarget); });
  document.getElementById('ev-dept-submit')?.addEventListener('click', (e) => { const { scores, comments } = collect('dept'); runAction('dept_submit', { scores, comments }, e.currentTarget); });

  document.getElementById('ev-confirm')?.addEventListener('click', (e) => runAction('employee_confirm', {}, e.currentTarget));
  document.getElementById('ev-request-revision')?.addEventListener('click', (e) => {
    const wrap = document.getElementById('ev-revision-wrap');
    if (wrap.style.display === 'none') { wrap.style.display = ''; return; }
    const reason = document.getElementById('ev-revision-reason').value.trim();
    if (!reason) { toast('Vui lòng nhập lý do yêu cầu xem xét lại', 'error'); return; }
    const evidence = document.getElementById('ev-revision-evidence').value.trim();
    runAction('employee_revision', { reason, evidence }, e.currentTarget);
  });

  document.getElementById('ev-final-score')?.addEventListener('input', (e) => {
    const initial = Number(e.target.dataset.initial);
    const wrap = document.getElementById('ev-adjust-wrap');
    if (wrap) wrap.style.display = Number(e.target.value) !== initial ? '' : 'none';
  });
  document.getElementById('ev-ceo-approve')?.addEventListener('click', (e) => {
    const scoreInput = document.getElementById('ev-final-score');
    const finalScore = Number(scoreInput.value);
    const initialScore = Number(scoreInput.dataset.initial);
    const finalComment = document.getElementById('ev-final-comment')?.value.trim() || '';
    const adjustReason = document.getElementById('ev-adjust-reason')?.value.trim() || '';
    if (Number.isNaN(finalScore) || finalScore < 0 || finalScore > 100) { toast('Điểm cuối cùng không hợp lệ (0–100)', 'error'); return; }
    if (finalScore !== initialScore && !adjustReason) { toast('Vui lòng nhập lý do điều chỉnh điểm', 'error'); return; }
    runAction('ceo_approve', { finalScore, initialScore, finalComment, adjustReason }, e.currentTarget);
  });
  document.getElementById('ev-ceo-revision')?.addEventListener('click', (e) => {
    const reason = prompt('Lý do trả lại để đánh giá lại:');
    if (reason === null) return;
    if (!reason.trim()) { toast('Vui lòng nhập lý do', 'error'); return; }
    runAction('ceo_revision', { reason: reason.trim() }, e.currentTarget);
  });

  document.getElementById('ev-hr-receive')?.addEventListener('click', (e) => runAction('hr_receive', {}, e.currentTarget));
  document.getElementById('ev-hr-lock')?.addEventListener('click', (e) => {
    if (!confirm('Khóa phiếu đánh giá này? Sau khi khóa, tất cả chỉ có thể xem.')) return;
    runAction('hr_lock', {}, e.currentTarget);
  });
}

// ════════════════════════════════════════════════
//  REPORT: Bảng tổng hợp điểm hiệu suất NetViet
// ════════════════════════════════════════════════
export async function renderEvalReport(el, me, latestPeriod = null, reportPage = 1) {
  el.innerHTML = loadingHTML();
  let report, periods, selected;
  try {
    const periodId = latestPeriod?.id || '';
    const [rR, pR] = await Promise.all([
      api.getEvalReport(periodId ? { period_id: periodId } : {}),
      api.getEvalPeriods(),
    ]);
    report = rR.report || [];
    var pageData = paginateRows(report, reportPage, 10);
    periods = (rR.periods || pR.periods || []);
    selected = rR.selectedPeriod || null;
  } catch (e) {
    el.innerHTML = `<div class="card" style="margin-bottom:16px;">${emptyHTML('triangleAlert', 'Không thể tải báo cáo đánh giá')}</div>`;
    return;
  }

  const policyNote = 'Chính sách mới: Nhóm 1=60đ | Nhóm 2=25đ | Nhóm 3=15đ | Áp dụng đồng nhất CHÍNH THỨC & THỰC TẬP SINH';

  el.innerHTML = `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-header" style="flex-wrap:wrap;gap:8px;">
        <div class="card-title" style="display:flex;align-items:center;gap:6px;">${icon('barChart3', 'sm')} <span>BẢNG TỔNG HỢP ĐIỂM HIỆU SUẤT – NETVIET | Nhóm 1: 60đ | Nhóm 2: 25đ | Nhóm 3: 15đ</span></div>
        <select id="eval-report-period" class="btn-secondary btn-sm" style="min-width:180px;">
          ${periods.map(p => `<option value="${p.id}" ${selected && p.id === selected.id ? 'selected' : ''}>Tháng ${p.month}/${p.year}</option>`).join('')}
        </select>
      </div>
      ${selected ? `<div class="policy-note" style="margin-bottom:12px;">${esc(policyNote)}</div>` : `<div class="policy-note" style="margin-bottom:12px;">${emptyHTML('calendarDays', 'Chọn kỳ đánh giá để xem báo cáo')}</div>`}
      ${report.length ? `
      <div class="table-wrap">
        <table id="eval-report-table">
          <thead>
            <tr>
              <th>STT</th><th>MÃ NV</th><th>HỌ & TÊN</th><th>PHÒNG BAN</th><th>CHỨC VỤ</th><th>LOẠI NS</th>
              <th>MENTOR ĐÁNH GIÁ</th><th>TRƯỞNG PHÒNG ĐÁNH GIÁ</th>
              <th style="background:rgba(238,77,45,.12);color:#EE4D2D;">N1 (60đ)</th>
              <th style="background:rgba(29,78,216,.12);color:#1D4ED8;">N2 (25đ)</th>
              <th style="background:rgba(4,120,87,.12);color:#047857;">N3 (15đ)</th>
              <th style="background:rgba(99,102,241,.12);color:#6366F1;">TỔNG (100đ)</th>
              <th>T.TRƯỚC</th><th>XẾP LOẠI</th><th>HÀNH ĐỘNG / CHẾ TÀI</th>
            </tr>
          </thead>
          <tbody>
            ${pageData.rows.map((r, i) => `
              <tr>
                <td>${(pageData.page - 1) * pageData.pageSize + i + 1}</td>
                <td><span class="badge badge-gray">${esc(r.employee_code)}</span></td>
                <td style="font-weight:600;">${esc(r.full_name)}</td>
                <td>${esc(r.department || '—')}</td>
                <td>${esc(r.position || '—')}</td>
                <td><span class="badge badge-gray">${esc(r.lifecycle_status || r.employee_type || '—')}</span></td>
                <td style="font-size:12px;min-width:150px;">${esc(r.mentor_name || 'Chưa phân công')}</td>
                <td style="font-size:12px;min-width:170px;">${esc(r.department_head_name || 'Chưa phân công')}</td>
                <td style="font-weight:700;color:#EE4D2D;">${r.has_evaluation ? r.n1 : '—'}</td>
                <td style="font-weight:700;color:#1D4ED8;">${r.has_evaluation ? r.n2 : '—'}</td>
                <td style="font-weight:700;color:#047857;">${r.has_evaluation ? r.n3 : '—'}</td>
                <td style="font-weight:800;font-size:15px;color:#6366F1;">${r.total != null ? r.total : '—'}</td>
                <td style="font-size:12px;">${r.prev_total != null ? r.prev_total : '—'}</td>
                <td><span class="badge ${r.rating_cls}">${r.rating_label === 'Xuất sắc' ? `${icon('star', 'xs')} ` : ''}${esc(r.rating_label)}</span></td>
                <td style="font-size:12px;max-width:200px;">${esc(r.action)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        ${paginationHTML(pageData)}
      </div>` : `<div style="text-align:center;padding:20px;color:var(--text-3);">Chưa có dữ liệu đánh giá cho kỳ này</div>`}
    </div>
  `;

  bindPagination(el, page => {
    const selectedPeriod = selected ? { id: selected.id, month: selected.month, year: selected.year } : latestPeriod;
    renderEvalReport(el, me, selectedPeriod, page);
  });

  document.getElementById('eval-report-period')?.addEventListener('change', async (e) => {
    el.innerHTML = loadingHTML();
    try {
      const { report: newReport, periods: newPeriods, selectedPeriod } = await api.getEvalReport({ period_id: e.target.value });
      // Re-render with new data
      const fakePeriod = selectedPeriod ? { id: selectedPeriod.id, month: selectedPeriod.month, year: selectedPeriod.year } : null;
      renderEvalReport(el, me, fakePeriod);
    } catch (err) {
      el.innerHTML = `<div class="card">${emptyHTML('triangleAlert', 'Lỗi tải báo cáo: ' + esc(err.message))}</div>`;
    }
  });
}

// ════════════════════════════════════════════════
//  DASHBOARD: Báo cáo hiệu suất nhân sự (BGD/HCNS)
// ════════════════════════════════════════════════
export async function renderEvalDashboard(el, me, latestPeriod = null) {
  el.innerHTML = loadingHTML();
  let dashboard, periods, periodData;
  try {
    const periodId = latestPeriod?.id || '';
    const [dR, pR] = await Promise.all([
      api.getEvalDashboard(periodId ? { period_id: periodId } : {}),
      api.getEvalPeriods(),
    ]);
    dashboard = dR.dashboard;
    periods = dR.periods || pR.periods || [];
    periodData = dashboard?.period || null;
  } catch (e) {
    el.innerHTML = `<div class="card" style="margin-bottom:16px;">${emptyHTML('triangleAlert', 'Không thể tải dashboard đánh giá')}</div>`;
    return;
  }

  if (!dashboard || !dashboard.total_employees) {
    el.innerHTML = `<div class="card" style="margin-bottom:16px;text-align:center;color:var(--text-3);padding:20px;">Chưa có dữ liệu đánh giá — hãy mở kỳ đánh giá và phân công trước</div>`;
    return;
  }

  const periodLabel = periodData ? `Tháng ${periodData.month}/${periodData.year}` : '';
  const { total_employees, xuatsac, tot, dat, duoi_chuan, yeu, chua_danh_gia, avg_score, policy, hr_note, hr_note_by } = dashboard;
  const policyNote = 'Chính sách mới: Nhóm 1=60đ | Nhóm 2=25đ | Nhóm 3=15đ | Áp dụng đồng nhất CHÍNH THỨC & THỰC TẬP SINH';

  el.innerHTML = `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-header" style="flex-wrap:wrap;gap:8px;">
        <div class="card-title" style="display:flex;align-items:center;gap:6px;">${icon('chartLine', 'sm')} <span>DASHBOARD BÁO CÁO HIỆU SUẤT NHÂN SỰ – BAN GIÁM ĐỐC | NETVIET</span></div>
        <select id="eval-dash-period" class="btn-secondary btn-sm" style="min-width:180px;">
          ${periods.map(p => `<option value="${p.id}" ${periodData && p.id === (latestPeriod?.id || periodData?.id) ? 'selected' : ''}>Tháng ${p.month}/${p.year}</option>`).join('')}
        </select>
      </div>

      <div class="policy-note" style="margin-bottom:14px;">${esc(policyNote)}</div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:16px;">
        <div class="stat-card" style="--stat-color:var(--primary);--stat-bg:var(--primary-light);">
          <div class="stat-val">${total_employees}</div>
          <div class="stat-label">Tổng nhân viên</div>
        </div>
        <div class="stat-card" style="--stat-color:#10B981;--stat-bg:#10B9811A;">
          <div class="stat-val">${xuatsac}</div>
          <div class="stat-label">Xuất sắc ≥ 90 điểm</div>
        </div>
        <div class="stat-card" style="--stat-color:#3B82F6;--stat-bg:#3B82F61A;">
          <div class="stat-val">${tot}</div>
          <div class="stat-label">Tốt 80–89 điểm</div>
        </div>
        <div class="stat-card" style="--stat-color:#64748B;--stat-bg:#64748B1A;">
          <div class="stat-val">${dat}</div>
          <div class="stat-label">Đạt 65–79 điểm</div>
        </div>
        <div class="stat-card" style="--stat-color:#F59E0B;--stat-bg:#F59E0B1A;">
          <div class="stat-val">${duoi_chuan}</div>
          <div class="stat-label">Dưới chuẩn 50–64 điểm</div>
        </div>
        <div class="stat-card" style="--stat-color:#EF4444;--stat-bg:#EF44441A;">
          <div class="stat-val">${yeu}</div>
          <div class="stat-label">Yếu < 50 điểm</div>
        </div>
      </div>

      <div style="background:var(--surface-2);border-radius:10px;padding:14px 18px;margin-bottom:16px;display:flex;align-items:center;gap:12px;">
        <span style="font-size:13px;font-weight:700;color:var(--text-2);">ĐIỂM TRUNG BÌNH TOÀN CÔNG TY</span>
        <span style="font-size:28px;font-weight:800;color:var(--primary);">${avg_score}</span>
        ${periodLabel ? `<span style="flex:1;text-align:right;font-size:12px;color:var(--text-3);">${esc(periodLabel)}</span>` : ''}
      </div>

      <div class="section-title">TÓM TẮT CHẾ TÀI THEO CHÍNH SÁCH MỚI</div>
      <div class="table-wrap" style="margin-bottom:16px;">
        <table>
          <thead><tr><th>Xếp loại</th><th>Khoảng điểm</th><th>Hành động / Chế tài</th></tr></thead>
          <tbody>
            ${(policy || []).map(p => `
              <tr>
                <td><span class="badge ${p.cls}">${esc(p.grade)}</span></td>
                <td>${esc(p.range)}</td>
                <td style="font-size:13px;">${esc(p.action)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div class="section-title">GHI CHÚ & KIẾN NGHỊ CỦA NHÂN SỰ CHO BGD</div>
      <div style="margin-bottom:10px;">
        <textarea id="eval-hr-note" rows="4" style="width:100%;" placeholder="Nhập ghi chú & kiến nghị gửi Ban Giám Đốc...">${esc(hr_note || '')}</textarea>
      </div>
      ${hr_note_by ? `<div style="font-size:12px;color:var(--text-3);margin-bottom:10px;">Đã gửi bởi ${esc(hr_note_by)}</div>` : ''}
      <button class="btn-primary btn-sm" id="eval-hr-note-save" style="display:inline-flex;align-items:center;gap:6px;">${icon('save', 'xs')} <span>Lưu ghi chú</span></button>
    </div>
  `;

  document.getElementById('eval-dash-period')?.addEventListener('change', async (e) => {
    el.innerHTML = loadingHTML();
    try {
      const { dashboard: newDash, periods: newPeriods } = await api.getEvalDashboard({ period_id: e.target.value });
      const periodId = parseInt(e.target.value);
      const fakePeriod = { id: periodId };
      // Re-render
      await renderEvalDashboardInternal(el, me, fakePeriod);
    } catch (err) {
      el.innerHTML = `<div class="card">${emptyHTML('triangleAlert', 'Lỗi: ' + esc(err.message))}</div>`;
    }
  });

  document.getElementById('eval-hr-note-save')?.addEventListener('click', async () => {
    const note = document.getElementById('eval-hr-note').value;
    const periodId = latestPeriod?.id;
    if (!periodId) { toast('Chưa chọn kỳ đánh giá', 'error'); return; }
    try {
      await api.saveEvalPeriodNote(periodId, note);
      toast('Đã lưu ghi chú', 'success');
    } catch (e) { toast(e.message, 'error'); }
  });
}

// Internal re-render helper
async function renderEvalDashboardInternal(el, me, latestPeriod) {
  renderEvalDashboard(el, me, latestPeriod);
}

// ════════════════════════════════════════════════════════════════════════════
//  Automated Monthly Evaluation Dashboard (NetViet Brandkit + shadcn/ui)
// ════════════════════════════════════════════════════════════════════════════
function buildEvalRadarSVG(totalScore, axes) {
  const size = 280;
  const cx = 140;
  const cy = 140;
  const maxR = 82;
  const rings = [25, 50, 75, 100];
  const n = axes.length;

  const pt = (idx, pct, extraR = 0) => {
    const angle = (-Math.PI / 2) + (idx * 2 * Math.PI) / n;
    const r = (maxR * Math.max(8, Math.min(100, pct))) / 100 + extraR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const webPolys = rings.map((pct, idx) => {
    const pts = axes.map((_, i) => pt(i, pct).map(v => v.toFixed(1)).join(',')).join(' ');
    return `<polygon points="${pts}" fill="${idx === 3 ? '#FFF7F5' : 'none'}" fill-opacity="0.7" stroke="#E2E8F0" stroke-width="${idx === 3 ? '1.3' : '1'}" stroke-dasharray="${idx === 3 ? 'none' : '2 2'}"/>`;
  }).join('');

  const dataPts = axes.map((a, i) => pt(i, a.pct));
  const polyStr = dataPts.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ');

  const spokes = axes.map((a, i) => {
    const [xe, ye] = pt(i, 100);
    const [xl, yl] = pt(i, 100, 22);
    const [vx, vy] = dataPts[i];
    const anchor = Math.abs(xl - cx) < 12 ? 'middle' : (xl > cx ? 'start' : 'end');
    const dy = yl < cy - 65 ? '-3' : (yl > cy + 65 ? '11' : '4');
    return `
      <line x1="${cx}" y1="${cy}" x2="${xe.toFixed(1)}" y2="${ye.toFixed(1)}" stroke="#E2E8F0" stroke-width="1"/>
      <circle cx="${vx.toFixed(1)}" cy="${vy.toFixed(1)}" r="3.5" fill="${a.pct >= 65 ? '#EE4D2D' : '#94A3B8'}" stroke="#fff" stroke-width="1.5"/>
      <text x="${xl.toFixed(1)}" y="${yl.toFixed(1)}" dy="${dy}" text-anchor="${anchor}" font-size="10.5" font-weight="600" fill="#334155">${esc(a.label)}</text>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${size} ${size}" style="width:100%;max-width:276px;height:auto;display:block;margin:0 auto;overflow:visible;" role="img" aria-label="Biểu đồ hiệu suất ${totalScore}/100">
      ${webPolys}
      <polygon points="${polyStr}" fill="#EE4D2D" fill-opacity="0.18" stroke="#EE4D2D" stroke-width="2" stroke-linejoin="round"/>
      ${spokes}
      <circle cx="${cx}" cy="${cy}" r="22" fill="#FFFFFF" stroke="#EE4D2D" stroke-width="2.2"/>
      <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="13" font-weight="800" fill="#EE4D2D" style="font-variant-numeric:tabular-nums;">${totalScore}</text>
    </svg>
  `;
}

function evalRatingBadgeHTML(rating, total) {
  const n = Number(total || 0);
  const style = n >= 90
    ? 'background:#ECFDF5;color:#047857;border-color:#A7F3D0;'
    : n >= 80
      ? 'background:#EFF6FF;color:#1D4ED8;border-color:#BFDBFE;'
      : n >= 65
        ? 'background:#F1F5F9;color:#334155;border-color:#E2E8F0;'
        : 'background:#FEF2F2;color:#DC2626;border-color:#FECACA;';
  return `<span style="display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:9999px;border:1px solid transparent;font-size:11px;font-weight:600;white-space:nowrap;${style}">${esc(rating || 'Đạt')}</span>`;
}

function openAutoEvalDetailModal(row, month, year, onUpdated) {
  const scores = row.scores || {};
  const ev = row.evidence || {};
  const notes = ev.criterion_notes || {};
  const g1 = Number(row.group1_score ?? row.group_scores?.group1 ?? 0);
  const g2 = Number(row.group2_score ?? row.group_scores?.group2 ?? 0);
  const g3 = Number(row.group3_score ?? row.group_scores?.group3 ?? 0);
  const total = Number(row.total_score || 0);

  const axes = [
    { label: 'KPI / Task', pct: Math.round(((Number(scores.HS01 || 0)) / 15) * 100) },
    { label: 'Tiến độ', pct: Math.round(((Number(scores.HS03 || 0)) / 10) * 100) },
    { label: 'Chuyên môn', pct: Math.round(((Number(scores.HS05 || 0)) / 10) * 100) },
    { label: 'Kỷ luật', pct: Math.round(((Number(scores.VH03 || 0)) / 6) * 100) },
    { label: 'Phối hợp', pct: Math.round(((Number(scores.VH02 || 0)) / 6) * 100) },
    { label: 'Chủ động', pct: Math.round(((Number(scores.SK04 || 0)) / 3) * 100) },
  ];

  const allCriteria = EVAL_GROUPS.flatMap(g => g.criteria.map(c => ({ ...c, groupLabel: g.label, color: g.color })));

  openModal(`Phiếu Chấm điểm Tự động — ${row.full_name} (Tháng ${month}/${year})`, `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 14px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          ${evalRatingBadgeHTML(row.rating, total)}
          <span style="font-size:13px;color:#0F172A;font-weight:600;font-variant-numeric:tabular-nums;">${total}/100 điểm</span>
          <span style="font-size:12px;color:#64748B;">· ${esc(row.employee_code || '')} · ${esc(row.department || '—')}</span>
        </div>
        <span style="font-size:11.5px;color:#64748B;">Chấm tự động từ D1 (Chấm công + Task + OT)</span>
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;align-items:start;">
        <div style="padding:14px;border-radius:12px;background:#fff;border:1px solid #E2E8F0;display:flex;flex-direction:column;align-items:center;gap:10px;">
          <div style="width:100%;display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:11.5px;font-weight:700;color:#0F172A;text-transform:uppercase;">Bản đồ hiệu suất 6 trục</span>
            <span style="font-size:11px;font-weight:600;color:#EE4D2D;background:#FFF3F0;border:1px solid #FECACA;padding:1px 7px;border-radius:9999px;">NetViet Auto</span>
          </div>
          ${buildEvalRadarSVG(total, axes)}
          <div style="width:100%;display:grid;grid-template-columns:repeat(3,1fr);gap:6px;text-align:center;font-size:11.5px;padding-top:6px;border-top:1px solid #F1F5F9;font-variant-numeric:tabular-nums;">
            <div><div style="color:#64748B;">Nhóm 1</div><strong style="color:#EE4D2D;">${g1}/60</strong></div>
            <div><div style="color:#64748B;">Nhóm 2</div><strong style="color:#1D4ED8;">${g2}/25</strong></div>
            <div><div style="color:#64748B;">Nhóm 3</div><strong style="color:#047857;">${g3}/15</strong></div>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:10px;">
          <div style="padding:12px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;">
            <div><span style="color:#64748B;">Ngày công thực tế</span><div style="font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;">${ev.attendance_days ?? 0}/${ev.expected_work_days ?? 22} ngày</div></div>
            <div><span style="color:#64748B;">Đi muộn / Quên out</span><div style="font-weight:700;color:${(ev.chargeable_lates || ev.missed_checkout_count) ? '#DC2626' : '#047857'};font-variant-numeric:tabular-nums;">${ev.late_count ?? 0} trễ · ${ev.missed_checkout_count ?? 0} quên out</div></div>
            <div><span style="color:#64748B;">Task hoàn thành</span><div style="font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;">${ev.tasks_done ?? 0}/${ev.tasks_total ?? 0} task</div></div>
            <div><span style="color:#64748B;">Đúng hạn / Trễ hạn</span><div style="font-weight:700;color:${(ev.tasks_late || 0) >= 3 ? '#DC2626' : '#047857'};font-variant-numeric:tabular-nums;">${ev.tasks_on_time ?? 0} đúng · ${ev.tasks_late ?? 0} trễ</div></div>
          </div>

          ${row.reward_suggestion ? `<div style="padding:8px 11px;border-radius:8px;background:#ECFDF5;border:1px solid #A7F3D0;font-size:12px;color:#047857;"><strong>Đề xuất thưởng:</strong> ${esc(row.reward_suggestion)}</div>` : ''}
          ${row.penalty_suggestion ? `<div style="padding:8px 11px;border-radius:8px;background:#FEF2F2;border:1px solid #FECACA;font-size:12px;color:#B91C1C;"><strong>Cảnh báo / Đề xuất phạt:</strong> ${esc(row.penalty_suggestion)}</div>` : ''}

          <div style="padding:10px 12px;border-radius:10px;background:#fff;border:1px solid #E2E8F0;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <span style="font-size:11.5px;font-weight:700;color:#334155;text-transform:uppercase;">Nhận xét tổng hợp AI</span>
              <button type="button" id="btn-eval-gen-ai" class="btn-secondary btn-xs" style="height:26px;font-size:11.5px;">${icon('sparkles', 'xs')} <span>${row.ai_summary ? 'Viết lại AI' : 'Tạo nhận xét AI'}</span></button>
            </div>
            <div id="eval-ai-summary-box" style="font-size:12.5px;line-height:1.55;color:#334155;">${row.ai_summary ? esc(row.ai_summary) : '<span style="color:#94A3B8;">Bấm "Tạo nhận xét AI" để NetViet AI tổng hợp điểm mạnh &amp; điểm cần cải thiện từ dữ liệu chấm công &amp; task.</span>'}</div>
          </div>
        </div>
      </div>

      <div style="border:1px solid #E2E8F0;border-radius:10px;max-height:220px;overflow-y:auto;">
        <table style="width:100%;border-collapse:collapse;font-size:12px;text-align:left;">
          <thead>
            <tr style="background:#F8FAFC;color:#64748B;border-bottom:1px solid #E2E8F0;position:sticky;top:0;">
              <th style="padding:7px 10px;">Mã</th>
              <th style="padding:7px 10px;">Tiêu chí NetViet</th>
              <th style="padding:7px 10px;">Bằng chứng tự động</th>
              <th style="padding:7px 10px;text-align:right;">Điểm</th>
            </tr>
          </thead>
          <tbody>
            ${allCriteria.map(c => `
              <tr style="border-bottom:1px solid #F1F5F9;">
                <td style="padding:6px 10px;font-weight:600;color:#475569;">${esc(c.code)}</td>
                <td style="padding:6px 10px;font-weight:500;color:#0F172A;">${esc(c.name)}</td>
                <td style="padding:6px 10px;color:#64748B;">${esc(notes[c.code] || c.note || '—')}</td>
                <td style="padding:6px 10px;text-align:right;font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;">${scores[c.code] ?? 0}/${c.max}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div style="display:flex;justify-content:flex-end;">
        <button type="button" class="btn-primary btn-sm" id="btn-close-auto-eval">Đóng</button>
      </div>
    </div>
  `);

  document.getElementById('btn-close-auto-eval')?.addEventListener('click', closeModal);
  document.getElementById('btn-eval-gen-ai')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Đang phân tích...';
    try {
      const res = await api.previewEvaluationAutoScore({ user_id: row.user_id, month, year, ai: 1 });
      const box = document.getElementById('eval-ai-summary-box');
      if (res.ai_summary && box) {
        box.textContent = res.ai_summary;
        row.ai_summary = res.ai_summary;
        toast('Đã tạo nhận xét đánh giá AI!', 'success');
        onUpdated?.();
      } else {
        toast('AI tạm thời không phản hồi, vui lòng thử lại sau', 'warning');
      }
    } catch (err) {
      toast(err.message || 'Lỗi tạo nhận xét AI', 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${icon('sparkles', 'xs')} <span>Viết lại AI</span>`;
    }
  });
}

async function renderAutoEvaluationSection(container, me) {
  const now = new Date();
  let selMonth = now.getMonth() + 1;
  let selYear = now.getFullYear();
  let cachedRows = [];

  container.innerHTML = `
    <div class="card" style="padding:16px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
        <div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-size:15px;font-weight:700;color:#0F172A;">Chấm điểm Hiệu suất Tự động (Automation)</span>
            <span style="font-size:11px;font-weight:600;color:#EE4D2D;background:#FFF3F0;border:1px solid #FECACA;padding:2px 8px;border-radius:9999px;">D1 + Cron + n8n</span>
          </div>
          <div style="font-size:12.5px;color:#64748B;margin-top:2px;">Tổng hợp tự động từ Chấm công, Công việc/Deadline, OT &amp; KPI theo đúng 14 tiêu chí (100đ) của NetViet.</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <select id="auto-eval-month" class="input" style="height:34px;width:110px;">
            ${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${i + 1 === selMonth ? 'selected' : ''}>Tháng ${i + 1}</option>`).join('')}
          </select>
          <select id="auto-eval-year" class="input" style="height:34px;width:96px;">
            ${[selYear - 1, selYear, selYear + 1].map(y => `<option value="${y}" ${y === selYear ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
          <button type="button" id="btn-run-auto-eval" class="btn-primary btn-sm" style="height:34px;display:none;align-items:center;gap:6px;">
            ${icon('zap', 'xs')} <span>Tự động chấm điểm</span>
          </button>
        </div>
      </div>

      <div id="auto-eval-stats" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:14px;"></div>
      <div id="auto-eval-table-wrap">${loadingHTML()}</div>
    </div>
  `;

  const monthEl = document.getElementById('auto-eval-month');
  const yearEl = document.getElementById('auto-eval-year');
  const btnRun = document.getElementById('btn-run-auto-eval');
  const statsEl = document.getElementById('auto-eval-stats');
  const wrapEl = document.getElementById('auto-eval-table-wrap');

  async function loadAutoScores() {
    if (!wrapEl) return;
    wrapEl.innerHTML = loadingHTML();
    try {
      const res = await api.getEvaluationAutoScores({ month: selMonth, year: selYear });
      cachedRows = res.scores || [];
      if (btnRun) btnRun.style.display = res.can_run_batch ? 'inline-flex' : 'none';

      const avg = cachedRows.length ? (cachedRows.reduce((s, r) => s + Number(r.total_score || 0), 0) / cachedRows.length).toFixed(1) : '—';
      const highCnt = cachedRows.filter(r => Number(r.total_score) >= 80).length;
      const warnCnt = cachedRows.filter(r => Number(r.total_score) < 65).length;

      if (statsEl) {
        statsEl.innerHTML = `
          <div style="padding:11px 14px;border-radius:10px;border:1px solid #E2E8F0;background:#F8FAFC;">
            <div style="font-size:11.5px;color:#64748B;">Nhân sự đã chấm tự động</div>
            <div style="font-size:20px;font-weight:800;color:#0F172A;font-variant-numeric:tabular-nums;margin-top:2px;">${cachedRows.length}</div>
          </div>
          <div style="padding:11px 14px;border-radius:10px;border:1px solid #E2E8F0;background:#F8FAFC;">
            <div style="font-size:11.5px;color:#64748B;">Điểm trung bình kỳ</div>
            <div style="font-size:20px;font-weight:800;color:#EE4D2D;font-variant-numeric:tabular-nums;margin-top:2px;">${avg}</div>
          </div>
          <div style="padding:11px 14px;border-radius:10px;border:1px solid #E2E8F0;background:#F8FAFC;">
            <div style="font-size:11.5px;color:#64748B;">Xuất sắc / Tốt (≥80đ)</div>
            <div style="font-size:20px;font-weight:800;color:#047857;font-variant-numeric:tabular-nums;margin-top:2px;">${highCnt}</div>
          </div>
          <div style="padding:11px 14px;border-radius:10px;border:1px solid #E2E8F0;background:#F8FAFC;">
            <div style="font-size:11.5px;color:#64748B;">Cần lưu ý (&lt;65đ)</div>
            <div style="font-size:20px;font-weight:800;color:${warnCnt ? '#DC2626' : '#64748B'};font-variant-numeric:tabular-nums;margin-top:2px;">${warnCnt}</div>
          </div>
        `;
      }

      if (!cachedRows.length) {
        wrapEl.innerHTML = emptyHTML(
          'barChart3',
          `Chưa có bảng chấm tự động cho Tháng ${selMonth}/${selYear}`,
          res.can_run_batch
            ? 'Bấm "Tự động chấm điểm" ở góc trên bên phải để hệ thống tổng hợp dữ liệu Chấm công, Công việc & OT ngay lập tức.'
            : 'Phiếu đánh giá tự động sẽ hiển thị sau khi HCNS/Quản lý kích hoạt kỳ đánh giá tháng này.'
        );
        return;
      }

      wrapEl.innerHTML = `
        <div style="border:1px solid #E2E8F0;border-radius:10px;overflow-x:auto;background:#fff;">
          <table style="width:100%;border-collapse:collapse;font-size:12.5px;text-align:left;">
            <thead>
              <tr style="background:#F8FAFC;color:#64748B;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;border-bottom:1px solid #E2E8F0;">
                <th style="padding:10px 12px;">Nhân viên</th>
                <th style="padding:10px 10px;">Chuyên cần</th>
                <th style="padding:10px 10px;">Tiến độ Task</th>
                <th style="padding:10px 10px;">3 Nhóm (60/25/15)</th>
                <th style="padding:10px 10px;">Tổng &amp; Xếp loại</th>
                <th style="padding:10px 10px;">Đề xuất Thưởng/Phạt</th>
                <th style="padding:10px 12px;text-align:right;">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              ${cachedRows.map((r, idx) => {
                const ev = r.evidence || {};
                const propText = r.penalty_suggestion || r.reward_suggestion || 'Ổn định — không phát sinh';
                const propColor = r.penalty_suggestion ? '#B91C1C' : (r.reward_suggestion ? '#047857' : '#64748B');
                return `
                  <tr style="border-bottom:1px solid #F1F5F9;">
                    <td style="padding:10px 12px;">
                      <div style="font-weight:600;color:#0F172A;">${esc(r.full_name)}</div>
                      <div style="font-size:11.5px;color:#64748B;">${esc(r.employee_code || '')} · ${esc(r.department || '—')}</div>
                    </td>
                    <td style="padding:10px 10px;font-variant-numeric:tabular-nums;">
                      <div style="font-weight:600;color:#0F172A;">${ev.attendance_days ?? 0}/${ev.expected_work_days ?? 22} công</div>
                      <div style="font-size:11.5px;color:${(ev.chargeable_lates || ev.missed_checkout_count) ? '#DC2626' : '#64748B'};">${ev.late_count ?? 0} trễ · ${ev.missed_checkout_count ?? 0} quên out</div>
                    </td>
                    <td style="padding:10px 10px;font-variant-numeric:tabular-nums;">
                      <div style="font-weight:600;color:#0F172A;">${ev.tasks_done ?? 0}/${ev.tasks_total ?? 0} xong</div>
                      <div style="font-size:11.5px;color:${(ev.tasks_late || 0) >= 3 ? '#DC2626' : '#64748B'};">${ev.tasks_on_time ?? 0} đúng hạn · ${ev.tasks_late ?? 0} trễ</div>
                    </td>
                    <td style="padding:10px 10px;font-variant-numeric:tabular-nums;white-space:nowrap;">
                      <span style="color:#EE4D2D;font-weight:700;">${r.group1_score}</span> / <span style="color:#1D4ED8;font-weight:700;">${r.group2_score}</span> / <span style="color:#047857;font-weight:700;">${r.group3_score}</span>
                    </td>
                    <td style="padding:10px 10px;font-variant-numeric:tabular-nums;">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <strong style="font-size:14px;color:#0F172A;">${r.total_score}</strong>
                        ${evalRatingBadgeHTML(r.rating, r.total_score)}
                      </div>
                    </td>
                    <td style="padding:10px 10px;font-size:11.5px;color:${propColor};max-width:220px;">${esc(propText)}</td>
                    <td style="padding:10px 12px;text-align:right;white-space:nowrap;">
                      <button type="button" class="btn-secondary btn-xs btn-open-auto-eval" data-idx="${idx}" style="height:28px;padding:0 10px;font-size:12px;">Xem bằng chứng</button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;

      wrapEl.querySelectorAll('.btn-open-auto-eval').forEach(btn => {
        btn.addEventListener('click', () => {
          const row = cachedRows[Number(btn.dataset.idx)];
          if (row) openAutoEvalDetailModal(row, selMonth, selYear, loadAutoScores);
        });
      });
    } catch (err) {
      wrapEl.innerHTML = emptyHTML('triangleAlert', 'Không thể tải dữ liệu đánh giá tự động', err.message);
    }
  }

  monthEl?.addEventListener('change', () => { selMonth = parseInt(monthEl.value, 10); loadAutoScores(); });
  yearEl?.addEventListener('change', () => { selYear = parseInt(yearEl.value, 10); loadAutoScores(); });
  btnRun?.addEventListener('click', async () => {
    btnRun.disabled = true;
    const orig = btnRun.innerHTML;
    btnRun.textContent = 'Đang chấm toàn bộ...';
    try {
      const res = await api.runEvaluationAutoScoreBatch({ month: selMonth, year: selYear, notify_n8n: true });
      toast(`Đã chấm điểm tự động cho ${res.count} nhân sự kỳ Tháng ${selMonth}/${selYear}!`, 'success');
      await loadAutoScores();
    } catch (err) {
      toast(err.message || 'Lỗi chấm điểm tự động', 'error');
    } finally {
      btnRun.disabled = false;
      btnRun.innerHTML = orig;
    }
  });

  await loadAutoScores();
}
