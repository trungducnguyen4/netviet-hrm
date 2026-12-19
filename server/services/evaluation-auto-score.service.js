// ════════════════════════════════════════════════════════════════════════════
//  Automated Performance Evaluation Engine (NetViet 14 Criteria / 100 Points)
//  Aggregates real D1 metrics from Attendance, Tasks, Leave/OT & KPIs
// ════════════════════════════════════════════════════════════════════════════
import { EVAL_CRITERIA_MAX, evalTotal, groupScores, ratingFor, group1Total } from './evaluations.service.js';
import { getAutomationSettings, signWebhookPayload } from './recruitment-automation.service.js';
import { chatCompletion } from './ai-gateway.service.js';
import { recordAuditEvent } from './audit-log.service.js';
import { deptNormKey } from './departments.service.js';

let _evalAutoSchemaReady = false;

export function resetEvaluationAutoSchemaCache() {
  _evalAutoSchemaReady = false;
}

export async function ensureEvaluationAutoSchema(env) {
  if (_evalAutoSchemaReady || !env?.DB) return;

  try {
    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS evaluation_auto_scores (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        month INTEGER NOT NULL,
        year INTEGER NOT NULL,
        total_score REAL NOT NULL DEFAULT 0,
        group1_score REAL NOT NULL DEFAULT 0,
        group2_score REAL NOT NULL DEFAULT 0,
        group3_score REAL NOT NULL DEFAULT 0,
        rating TEXT NOT NULL DEFAULT 'Đạt',
        scores_json TEXT NOT NULL DEFAULT '{}',
        evidence_json TEXT NOT NULL DEFAULT '{}',
        ai_summary TEXT DEFAULT '',
        reward_suggestion TEXT DEFAULT '',
        penalty_suggestion TEXT DEFAULT '',
        computed_by INTEGER,
        computed_by_name TEXT DEFAULT 'Auto-Evaluation Engine',
        computed_at TEXT DEFAULT (datetime('now','localtime')),
        UNIQUE(user_id, month, year)
      )
    `).run();
  } catch (_) {}

  try {
    await env.DB.prepare(
      'CREATE INDEX IF NOT EXISTS idx_eval_auto_scores_period ON evaluation_auto_scores(year, month)'
    ).run();
  } catch (_) {}

  _evalAutoSchemaReady = true;
}

function round1(val) {
  return Math.round(Number(val || 0) * 10) / 10;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function monthRange(month, year) {
  const mm = String(month).padStart(2, '0');
  const start = `${year}-${mm}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const end = `${year}-${mm}-${String(lastDay).padStart(2, '0')}`;
  return { start, end, ym: `${year}-${mm}` };
}

/**
 * Chỉ tự động chấm 4 tiêu chí có dữ liệu định lượng rõ ràng: HS01, HS03, VH01, VH03.
 * 10 tiêu chí còn lại để trống (null) cho Sếp tổng / BGĐ chấm thủ công.
 */
export const AUTO_SCORED_CRITERIA = ['HS01', 'HS03', 'VH01', 'VH03'];
export const BOSS_REVIEW_CRITERIA = ['HS02', 'HS04', 'HS05', 'HS06', 'VH02', 'VH04', 'SK01', 'SK02', 'SK03', 'SK04'];

const CRITERION_MAX = {
  HS01: 15, HS02: 10, HS03: 10, HS04: 10, HS05: 10, HS06: 5,
  VH01: 7, VH02: 6, VH03: 6, VH04: 6,
  SK01: 5, SK02: 4, SK03: 3, SK04: 3,
};

/**
 * Merges Boss/Director manual overrides on top of AI-suggested scores and
 * recalculates group1, group2, group3, total, and rating cleanly.
 */
export function applyBossOverrides(scores = {}, overrides = {}) {
  const merged = { ...scores };
  const applied = {};
  for (const code of BOSS_REVIEW_CRITERIA) {
    const raw = overrides?.[code];
    if (raw === undefined || raw === null || raw === '') continue;
    const num = Number(raw);
    if (!Number.isFinite(num)) continue;
    const clamped = clamp(round1(num), 0, CRITERION_MAX[code] ?? 10);
    merged[code] = clamped;
    applied[code] = clamped;
  }
  const group1 = round1((merged.HS01 || 0) + (merged.HS02 || 0) + (merged.HS03 || 0) + (merged.HS04 || 0) + (merged.HS05 || 0) + (merged.HS06 || 0));
  const group2 = round1((merged.VH01 || 0) + (merged.VH02 || 0) + (merged.VH03 || 0) + (merged.VH04 || 0));
  const group3 = round1((merged.SK01 || 0) + (merged.SK02 || 0) + (merged.SK03 || 0) + (merged.SK04 || 0));
  const total = round1(group1 + group2 + group3);
  const ratingObj = ratingFor(total);
  const rating = typeof ratingObj === 'string' ? ratingObj : (ratingObj?.label || 'Đạt');
  return {
    scores: merged,
    group_scores: { group1, group2, group3 },
    total_score: total,
    rating,
    boss_overrides: applied,
    boss_review_criteria: BOSS_REVIEW_CRITERIA,
  };
}

/**
 * Pure scoring function that converts raw monthly operational signals into
 * NetViet's exact 14-criterion (100-point) scorecard + transparent evidence trail.
 */
export function calculateScoresFromSignals(signals = {}) {
  const {
    kpiGroup1Score = null,
    tasksTotal = 0,
    tasksDone = 0,
    tasksOnTime = 0,
    tasksLate = 0,
    highPriorityTotal = 0,
    highPriorityDone = 0,
    selfInitiatedDone = 0,
    attendanceDays = 0,
    expectedWorkDays = 22,
    lateCount = 0,
    missedCheckoutCount = 0,
    unapprovedGeofenceCount = 0,
    approvedOtCount = 0,
    handoverCount = 0,
    taskUpdatesCount = 0,
  } = signals;

  const taskDoneRatio = tasksTotal > 0 ? tasksDone / tasksTotal : 0.85;
  const onTimeRatio = tasksDone > 0 ? tasksOnTime / tasksDone : (tasksTotal > 0 ? 0.6 : 0.85);
  const highPriRatio = highPriorityTotal > 0 ? highPriorityDone / highPriorityTotal : taskDoneRatio;
  const attRatio = expectedWorkDays > 0 ? Math.min(1, attendanceDays / expectedWorkDays) : 0.9;

  // ── NHÓM 1: KẾT QUẢ & NĂNG LỰC THỰC HIỆN CÔNG VIỆC (60đ) ──
  // HS01 (15đ): Hoàn thành KPI / Mục tiêu tháng
  let hs01 = kpiGroup1Score !== null && Number.isFinite(Number(kpiGroup1Score))
    ? clamp(round1((Number(kpiGroup1Score) / 60) * 15), 0, 15)
    : clamp(round1(taskDoneRatio * 15), 0, 15);

  // HS02 (10đ): Chất lượng sản phẩm / đầu ra (baseline từ tỷ lệ hoàn thành & đúng hạn)
  const hs02 = clamp(round1((taskDoneRatio * 0.65 + onTimeRatio * 0.35) * 10), 0, 10);

  // HS03 (10đ): Quản lý tiến độ & deadline (NetViet rule: trễ >=3 lần/tháng cảnh báo trừ điểm)
  let hs03 = round1(onTimeRatio * 10);
  if (tasksLate >= 3) hs03 = Math.max(0, hs03 - 3);
  else if (tasksTotal > 0 && tasksLate === 0 && tasksDone === tasksTotal) hs03 = Math.min(10, hs03 + 1);
  hs03 = clamp(round1(hs03), 0, 10);

  // HS04 (10đ): Năng lực giải quyết vấn đề (ưu tiên task High/Urgent)
  const hs04 = clamp(round1((highPriRatio * 0.7 + taskDoneRatio * 0.3) * 10), 0, 10);

  // HS05 (10đ): Chuyên môn & kỹ thuật (baseline trung bình hiệu suất Nhóm 1)
  const hs05 = clamp(round1(((hs01 / 15) * 0.4 + (hs02 / 10) * 0.3 + (hs04 / 10) * 0.3) * 10), 0, 10);

  // HS06 (5đ): Hiệu quả làm việc độc lập
  const hs06 = clamp(round1((onTimeRatio * 0.6 + Math.min(1, (selfInitiatedDone + 1) / 3) * 0.4) * 5), 0, 5);

  // ── NHÓM 2: VĂN HÓA, THÁI ĐỘ, KỶ LUẬT (25đ) ──
  // VH01 (7đ): Tinh thần trách nhiệm (chuyên cần + hoàn thành task + OT)
  const otBonus = approvedOtCount > 0 ? 0.5 : 0;
  const vh01 = clamp(round1((attRatio * 0.5 + taskDoneRatio * 0.5) * 7 + otBonus), 0, 7);

  // VH02 (6đ): Phối hợp & hỗ trợ đồng nghiệp
  const collabBoost = Math.min(1.5, handoverCount * 0.75 + (taskUpdatesCount >= 5 ? 0.5 : 0));
  const vh02 = clamp(round1(4.2 + collabBoost), 0, 6);

  // VH03 (6đ): Tuân thủ nội quy, quy trình & kỷ luật (100% từ Chấm công)
  // Chính sách NetViet: miễn 2 lần đi trễ/tháng; từ lần thứ 3 trừ điểm & đề xuất phạt 20k/lần
  const chargeableLates = Math.max(0, lateCount - 2);
  let vh03 = 6 - chargeableLates * 1.0 - missedCheckoutCount * 1.0 - unapprovedGeofenceCount * 0.5;
  vh03 = clamp(round1(vh03), 0, 6);

  // VH04 (6đ): Giao tiếp, báo cáo & thực hiện cam kết
  const vh04 = clamp(round1((onTimeRatio * 0.7 + (taskUpdatesCount > 0 ? 0.3 : 0.2)) * 6), 0, 6);

  // ── NHÓM 3: SÁNG TẠO, CẢI TIẾN, CHỦ ĐỘNG (15đ) ──
  // SK01 (5đ), SK02 (4đ), SK03 (3đ): Baseline công bằng để Quản lý cộng thêm theo minh chứng
  const sk01 = clamp(round1(3.0 + Math.min(2, selfInitiatedDone * 0.5)), 0, 5);
  const sk02 = 3.0;
  const sk03 = 2.0;
  // SK04 (3đ): Tinh thần chủ động & tạo giá trị gia tăng
  const sk04 = clamp(round1(1.5 + Math.min(1.5, selfInitiatedDone * 0.5 + (approvedOtCount > 0 ? 0.5 : 0))), 0, 3);

  const scores = {
    HS01: hs01, HS02: null, HS03: hs03, HS04: null, HS05: null, HS06: null,
    VH01: vh01, VH02: null, VH03: vh03, VH04: null,
    SK01: null, SK02: null, SK03: null, SK04: null,
  };

  const group1 = round1(hs01 + hs03);
  const group2 = round1(vh01 + vh03);
  const group3 = 0;
  const total = round1(group1 + group2 + group3);
  const ratingObj = ratingFor(total);
  const rating = typeof ratingObj === 'string' ? ratingObj : (ratingObj?.label || 'Đạt');

  // Đề xuất Thưởng / Phạt theo chính sách NetViet (chỉ mang tính đề xuất, HCNS xác nhận)
  const rewards = [];
  if (total >= 90) rewards.push('Đề xuất thưởng 1.000.000 – 2.000.000đ (Xuất sắc ≥90đ)');
  else if (total >= 80) rewards.push('Đề xuất thưởng 500.000đ (Tốt 80–89đ)');
  if (tasksTotal > 0 && tasksLate === 0 && tasksDone === tasksTotal) {
    rewards.push('Không vi phạm deadline cả tháng (+2đ ghi nhận)');
  }

  const penalties = [];
  if (chargeableLates > 0) {
    penalties.push(`Đi trễ ${lateCount} lần (vượt ${chargeableLates} lần miễn) → Đề xuất phạt ${(chargeableLates * 20000).toLocaleString('vi-VN')}đ`);
  }
  if (missedCheckoutCount > 0) {
    penalties.push(`Quên check-out ${missedCheckoutCount} lần → Đề xuất phạt ${(missedCheckoutCount * 50000).toLocaleString('vi-VN')}đ`);
  }
  if (tasksLate >= 3) {
    penalties.push(`Trễ deadline ${tasksLate} lần trong tháng (cảnh báo -5đ theo quy định)`);
  }
  const hasPendingBossScores = BOSS_REVIEW_CRITERIA.some(code => scores[code] === null || scores[code] === undefined);
  if (!hasPendingBossScores && total < 50) {
    penalties.push('Tổng điểm dưới 50đ — Đề xuất HCNS/BGĐ xem xét trao đổi trực tiếp');
  }

  const criterionNotes = {
    HS01: kpiGroup1Score !== null
      ? `Từ KPI đã duyệt (${kpiGroup1Score}/60đ Nhóm 1)`
      : (tasksTotal > 0 ? `Hoàn thành ${tasksDone}/${tasksTotal} task (${Math.round(taskDoneRatio * 100)}%)` : 'Chưa có dữ liệu task/KPI tháng này (mức cơ sở)'),
    HS03: tasksTotal > 0
      ? `Đúng hạn ${tasksOnTime}/${tasksDone || tasksTotal} task · Trễ hạn ${tasksLate} lần`
      : 'Chưa phát sinh task có hạn trong tháng',
    VH01: `Chuyên cần ${attendanceDays}/${expectedWorkDays} ngày công · ${approvedOtCount} lần OT đã duyệt`,
    VH02: `Nhận bàn giao ${handoverCount} lần · ${taskUpdatesCount} lượt cập nhật công việc`,
    VH03: `Đi muộn ${lateCount} lần (miễn 2) · Quên check-out ${missedCheckoutCount} lần · Vi phạm GPS ${unapprovedGeofenceCount} lần`,
    SK04: `Tự khởi tạo & hoàn thành ${selfInitiatedDone} công việc chủ động`,
  };

  return {
    scores,
    group_scores: {
      group1,
      group2,
      group3,
    },
    total_score: total,
    rating,
    reward_suggestion: rewards.join(' · '),
    penalty_suggestion: penalties.join(' · '),
    evidence: {
      kpi_group1_score: kpiGroup1Score,
      tasks_total: tasksTotal,
      tasks_done: tasksDone,
      tasks_on_time: tasksOnTime,
      tasks_late: tasksLate,
      high_priority_total: highPriorityTotal,
      high_priority_done: highPriorityDone,
      self_initiated_done: selfInitiatedDone,
      attendance_days: attendanceDays,
      expected_work_days: expectedWorkDays,
      late_count: lateCount,
      chargeable_lates: chargeableLates,
      missed_checkout_count: missedCheckoutCount,
      unapproved_geofence_count: unapprovedGeofenceCount,
      approved_ot_count: approvedOtCount,
      handover_count: handoverCount,
      criterion_notes: criterionNotes,
    },
  };
}

/**
 * Queries real D1 operational tables for a specific employee & month and computes
 * their automated NetViet 14-criterion scorecard (with optional AI summary).
 */
export async function computeEmployeeAutoEvaluation(env, userId, { month, year, includeAiSummary = false } = {}) {
  await ensureEvaluationAutoSchema(env);
  const now = new Date();
  const m = parseInt(month || String(now.getMonth() + 1), 10);
  const y = parseInt(year || String(now.getFullYear()), 10);
  const { start, end, ym } = monthRange(m, y);

  const user = await env.DB.prepare(
    'SELECT id, employee_code, full_name, department, position, role, email FROM users WHERE id = ?'
  ).bind(userId).first();
  if (!user) return { ok: false, error: 'Không tìm thấy nhân viên', status: 404 };

  // 1. Attendance signals (use real D1 column `checkin_review_status`, not `location_review_status`)
  const { results: attRows = [] } = await env.DB.prepare(
    'SELECT id, date, checkin_time, checkout_time, status, late_minutes, work_type, checkin_review_status FROM attendance WHERE user_id = ? AND date >= ? AND date <= ?'
  ).bind(userId, start, end).all().catch((err) => {
    console.warn('[auto-eval] attendance query failed:', err?.message || err);
    return { results: [] };
  });

  const attendanceDays = attRows.filter(r => r.checkin_time || ['leave', 'wfh', 'present'].includes(String(r.status || '').toLowerCase())).length;
  const lateCount = attRows.filter(r => Number(r.late_minutes || 0) > 0 || String(r.status || '').toLowerCase() === 'late').length;
  const todayIso = new Date().toISOString().slice(0, 10);
  const missedCheckoutCount = attRows.filter(r => r.checkin_time && !r.checkout_time && String(r.date || '') < todayIso && !['leave', 'wfh'].includes(String(r.status || '').toLowerCase())).length;
  const unapprovedGeofenceCount = attRows.filter(r => String(r.checkin_review_status || '').toLowerCase() === 'pending').length;

  // 2. Tasks signals
  const { results: taskRows = [] } = await env.DB.prepare(
    'SELECT id, title, status, priority, due_date, assigned_by, assigned_to, created_at, updated_at FROM tasks WHERE assigned_to = ? AND (substr(COALESCE(due_date, date, created_at), 1, 7) = ?)'
  ).bind(userId, ym).all().catch(() => ({ results: [] }));

  const tasksTotal = taskRows.length;
  const isDone = (t) => ['done', 'completed', 'approved'].includes(String(t.status || '').toLowerCase());
  const tasksDone = taskRows.filter(isDone).length;
  const tasksLate = taskRows.filter(t => {
    const due = String(t.due_date || '').slice(0, 10);
    if (!due) return false;
    if (isDone(t)) {
      const doneAt = String(t.updated_at || '').slice(0, 10);
      return Boolean(doneAt && doneAt > due);
    }
    return due < todayIso;
  }).length;
  const tasksOnTime = Math.max(0, tasksDone - taskRows.filter(t => {
    const due = String(t.due_date || '').slice(0, 10);
    const doneAt = String(t.updated_at || '').slice(0, 10);
    return isDone(t) && due && doneAt && doneAt > due;
  }).length);
  const highPriorityRows = taskRows.filter(t => ['high', 'urgent'].includes(String(t.priority || '').toLowerCase()));
  const highPriorityTotal = highPriorityRows.length;
  const highPriorityDone = highPriorityRows.filter(isDone).length;
  const selfInitiatedDone = taskRows.filter(t => Number(t.assigned_by) === Number(userId) && isDone(t)).length;
  const taskUpdatesCount = taskRows.filter(t => t.updated_at && t.updated_at !== t.created_at).length;

  // 3. Overtime & Leave handover signals
  const otRow = await env.DB.prepare(
    "SELECT COUNT(*) AS cnt FROM overtime_requests WHERE user_id = ? AND status = 'approved' AND substr(created_at, 1, 7) = ?"
  ).bind(userId, ym).first().catch(() => ({ cnt: 0 }));
  const approvedOtCount = Number(otRow?.cnt || 0);

  const handoverRow = await env.DB.prepare(
    "SELECT COUNT(*) AS cnt FROM leave_requests WHERE handover_user_id = ? AND status = 'approved' AND substr(start_date, 1, 7) = ?"
  ).bind(userId, ym).first().catch(() => ({ cnt: 0 }));
  const handoverCount = Number(handoverRow?.cnt || 0);

  // 4. Approved KPI plan (if exists)
  let kpiGroup1Score = null;
  try {
    const kpiPlan = await env.DB.prepare(
      "SELECT id FROM employee_kpi_plans WHERE employee_id = ? AND month = ? AND year = ? AND status = 'APPROVED'"
    ).bind(userId, m, y).first();
    if (kpiPlan?.id) {
      const { results: kpiItems = [] } = await env.DB.prepare(
        'SELECT * FROM employee_kpi_items WHERE plan_id = ?'
      ).bind(kpiPlan.id).all();
      if (kpiItems.length) kpiGroup1Score = group1Total(kpiItems);
    }
  } catch (_) {}

  const computed = calculateScoresFromSignals({
    kpiGroup1Score,
    tasksTotal,
    tasksDone,
    tasksOnTime,
    tasksLate,
    highPriorityTotal,
    highPriorityDone,
    selfInitiatedDone,
    attendanceDays,
    expectedWorkDays: 22,
    lateCount,
    missedCheckoutCount,
    unapprovedGeofenceCount,
    approvedOtCount,
    handoverCount,
    taskUpdatesCount,
  });

  let aiSummary = '';
  if (includeAiSummary) {
    try {
      const prompt = [
        `Hãy viết nhận xét đánh giá hiệu suất ngắn gọn 2–3 câu bằng tiếng Việt cho nhân sự ${user.full_name} (${user.position || 'Nhân viên'}, ${user.department || '—'}) kỳ tháng ${m}/${y}.`,
        `Số liệu thực tế: Tổng điểm tự động ${computed.total_score}/100 (${computed.rating}). Nhóm 1 (Kết quả): ${computed.group_scores.group1}/60, Nhóm 2 (Kỷ luật): ${computed.group_scores.group2}/25, Nhóm 3 (Chủ động): ${computed.group_scores.group3}/15.`,
        `Chấm công: ${attendanceDays} ngày công, đi muộn ${lateCount} lần, quên check-out ${missedCheckoutCount} lần.`,
        `Công việc: Hoàn thành ${tasksDone}/${tasksTotal} task, đúng hạn ${tasksOnTime}, trễ hạn ${tasksLate}.`,
        'Yêu cầu: khách quan, chuyên nghiệp cho HCNS & Trưởng phòng tham khảo; nêu 1 điểm mạnh nổi bật và 1 điểm cần cải thiện.',
      ].join('\n');
      const gw = await chatCompletion(env, {
        systemPrompt: 'Bạn là trợ lý HR chuyên nghiệp của NetViet Marketing Pro. Trả lời súc tích bằng tiếng Việt, không dùng markdown phức tạp.',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.3,
        maxTokens: 220,
      });
      if (gw?.content) aiSummary = String(gw.content).trim().slice(0, 600);
    } catch (_) {}
  }

  return {
    ok: true,
    user_id: user.id,
    employee_code: user.employee_code,
    full_name: user.full_name,
    department: user.department,
    position: user.position,
    month: m,
    year: y,
    ...computed,
    ai_summary: aiSummary,
  };
}

/**
 * Runs automated evaluation for all active employees (or a single department),
 * persists snapshots into `evaluation_auto_scores`, and optionally dispatches
 * `evaluation.draft_ready` to n8n to notify department managers to review.
 */
export async function runBatchAutoEvaluation(env, {
  month,
  year,
  department = '',
  actor = null,
  includeAiSummary = false,
  notifyN8n = true,
  fetchImpl = fetch,
} = {}) {
  await ensureEvaluationAutoSchema(env);
  const now = new Date();
  const m = parseInt(month || String(now.getMonth() + 1), 10);
  const y = parseInt(year || String(now.getFullYear()), 10);

  const { results: allUsers = [] } = await env.DB.prepare(
    'SELECT id, employee_code, full_name, department, position, role, email FROM users WHERE is_active = 1 ORDER BY full_name'
  ).all();

  const targetDeptKey = department ? deptNormKey(department) : '';
  const targets = targetDeptKey
    ? allUsers.filter(u => deptNormKey(u.department || '') === targetDeptKey)
    : allUsers;

  const rows = [];
  for (const u of targets) {
    const res = await computeEmployeeAutoEvaluation(env, u.id, { month: m, year: y, includeAiSummary });
    if (!res.ok) continue;

    await env.DB.prepare(`
      INSERT INTO evaluation_auto_scores (
        user_id, month, year, total_score, group1_score, group2_score, group3_score,
        rating, scores_json, evidence_json, ai_summary, reward_suggestion, penalty_suggestion,
        computed_by, computed_by_name, computed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))
      ON CONFLICT(user_id, month, year) DO UPDATE SET
        total_score = excluded.total_score,
        group1_score = excluded.group1_score,
        group2_score = excluded.group2_score,
        group3_score = excluded.group3_score,
        rating = excluded.rating,
        scores_json = excluded.scores_json,
        evidence_json = excluded.evidence_json,
        ai_summary = CASE WHEN excluded.ai_summary != '' THEN excluded.ai_summary ELSE evaluation_auto_scores.ai_summary END,
        reward_suggestion = excluded.reward_suggestion,
        penalty_suggestion = excluded.penalty_suggestion,
        computed_by = excluded.computed_by,
        computed_by_name = excluded.computed_by_name,
        computed_at = datetime('now','localtime')
    `).bind(
      u.id, m, y,
      res.total_score, res.group_scores.group1, res.group_scores.group2, res.group_scores.group3,
      res.rating,
      JSON.stringify(res.scores),
      JSON.stringify(res.evidence),
      res.ai_summary || '',
      res.reward_suggestion || '',
      res.penalty_suggestion || '',
      actor?.id || null,
      actor?.full_name || 'Auto-Evaluation Engine'
    ).run();

    rows.push(res);
  }

  let webhookStatus = 'skipped';
  if (notifyN8n && rows.length > 0) {
    try {
      const settings = await getAutomationSettings(env).catch(() => null);
      const webhookUrl = String(settings?.webhook_url || '').trim();
      if (webhookUrl) {
        const payload = JSON.stringify({
          event: 'evaluation.draft_ready',
          event_type: 'evaluation.draft_ready',
          timestamp: new Date().toISOString(),
          period: { month: m, year: y },
          department: department || 'Toàn công ty',
          summary: {
            total_employees: rows.length,
            avg_score: round1(rows.reduce((s, r) => s + r.total_score, 0) / rows.length),
            excellent_count: rows.filter(r => r.total_score >= 90).length,
            needs_attention_count: rows.filter(r => r.total_score < 65).length,
          },
        });
        const sig = await signWebhookPayload(settings.webhook_secret || '', payload);
        const headers = { 'Content-Type': 'application/json', 'X-NetViet-Event': 'evaluation.draft_ready' };
        if (sig) headers['X-NetViet-Signature'] = `sha256=${sig}`;
        const r = await fetchImpl(webhookUrl, { method: 'POST', headers, body: payload });
        webhookStatus = r.ok ? 'sent' : 'failed';
      }
    } catch (_) {
      webhookStatus = 'failed';
    }
  }

  try {
    await recordAuditEvent(env, {
      category: 'evaluation',
      action: 'evaluation.auto_score_batch',
      severity: 'info',
      status: 'success',
      actor: actor || { id: null, full_name: 'Auto-Evaluation Cron', role: 'system' },
      target_type: 'evaluation_period',
      target_id: `${y}-${String(m).padStart(2, '0')}`,
      target_label: `Chấm điểm tự động tháng ${m}/${y}`,
      summary: `Tự động chấm điểm 14 tiêu chí cho ${rows.length} nhân sự kỳ ${m}/${y} (n8n: ${webhookStatus})`,
      after: { count: rows.length, month: m, year: y, department: department || 'ALL', webhookStatus },
    });
  } catch (_) {}

  return {
    ok: true,
    month: m,
    year: y,
    count: rows.length,
    webhook_status: webhookStatus,
    rows,
  };
}
