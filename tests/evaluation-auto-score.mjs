// ════════════════════════════════════════════════════════════════════════════
//  Unit & Integration Tests: Automated Performance Evaluation Engine (14 Criteria)
// ════════════════════════════════════════════════════════════════════════════
import assert from 'node:assert/strict';
import {
  calculateScoresFromSignals,
  resetEvaluationAutoSchemaCache,
} from '../server/services/evaluation-auto-score.service.js';
import { handleEvaluationRoutes } from '../server/controllers/evaluations.controller.js';

// 1. Excellent performer: 100% tasks on time, 0 late, 22/22 days, approved OT + handover
const excellent = calculateScoresFromSignals({
  kpiGroup1Score: 58,
  tasksTotal: 15,
  tasksDone: 15,
  tasksOnTime: 15,
  tasksLate: 0,
  highPriorityTotal: 5,
  highPriorityDone: 5,
  selfInitiatedDone: 3,
  attendanceDays: 22,
  expectedWorkDays: 22,
  lateCount: 0,
  missedCheckoutCount: 0,
  unapprovedGeofenceCount: 0,
  approvedOtCount: 2,
  handoverCount: 2,
  taskUpdatesCount: 12,
});
assert.ok(excellent.total_score >= 90, `Expected >= 90, got ${excellent.total_score}`);
assert.ok(excellent.group_scores.group1 > 50 && excellent.group_scores.group2 > 20 && excellent.group_scores.group3 > 10);
assert.equal(Math.round((excellent.group_scores.group1 + excellent.group_scores.group2 + excellent.group_scores.group3) * 10) / 10, excellent.total_score);
assert.equal(excellent.rating, 'Xuất sắc');
assert.equal(excellent.scores.VH03, 6);
assert.ok(excellent.reward_suggestion.includes('1.000.000'));
assert.equal(excellent.penalty_suggestion, '');
console.log('  ok excellent performer (>=90, Xuất sắc, reward suggestion)');

// 2. Grace period check: 2 lates/month MUST NOT incur penalty or VH03 deduction
const grace = calculateScoresFromSignals({
  tasksTotal: 10,
  tasksDone: 9,
  tasksOnTime: 9,
  tasksLate: 0,
  attendanceDays: 21,
  expectedWorkDays: 22,
  lateCount: 2,
  missedCheckoutCount: 0,
});
assert.equal(grace.scores.VH03, 6);
assert.equal(grace.evidence.chargeable_lates, 0);
assert.equal(grace.penalty_suggestion, '');
console.log('  ok NetViet 2-late grace policy (VH03 = 6/6, 0 penalty)');

// 3. Discipline & deadline violations: 5 lates (3 chargeable = 60k), 1 missed checkout (50k), 4 late tasks
const violator = calculateScoresFromSignals({
  tasksTotal: 10,
  tasksDone: 5,
  tasksOnTime: 1,
  tasksLate: 4,
  attendanceDays: 16,
  expectedWorkDays: 22,
  lateCount: 5,
  missedCheckoutCount: 1,
  unapprovedGeofenceCount: 1,
});
assert.equal(violator.evidence.chargeable_lates, 3);
assert.equal(violator.scores.VH03, 1.5); // 6 - 3*1 - 1*1 - 1*0.5 = 1.5
assert.ok(violator.scores.HS03 <= 2);
assert.ok(violator.penalty_suggestion.includes('60.000đ'));
assert.ok(violator.penalty_suggestion.includes('50.000đ'));
assert.ok(violator.penalty_suggestion.includes('Trễ deadline 4 lần'));
console.log('  ok discipline & deadline penalty calculation (VH03, HS03, 60k + 50k proposals)');

// 4. Role Matrix guard: regular employee gets 403 on POST /api/evaluations/auto-score-batch
resetEvaluationAutoSchemaCache();
const dummyEnv = {
  DB: {
    prepare() {
      return {
        bind() { return this; },
        async first() { return null; },
        async all() { return { results: [] }; },
        async run() { return { meta: { changes: 0 } }; },
      };
    },
  },
};
const empReq = new Request('https://demo.local/api/evaluations/auto-score-batch', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ month: 12, year: 2026 }),
});
const empRes = await handleEvaluationRoutes(
  empReq,
  dummyEnv,
  { id: 9, role: 'employee', department: 'Phòng Marketing', full_name: 'NV Thường' },
  '/api/evaluations/auto-score-batch',
  new URL(empReq.url),
  { isAdmin: false, isManager: false, isHcns: () => false }
);
assert.equal(empRes.status, 403);
console.log('  ok Role Matrix blocks regular employee from running batch auto-score (403)');

console.log('✅ All Automated Performance Evaluation Engine tests PASSED!');
