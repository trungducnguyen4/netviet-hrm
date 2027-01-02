import assert from 'node:assert/strict';
import { calculateCost } from '../server/services/ai-gateway.service.js';
import {
  redactLogPII,
  evaluateOnlineRetrieval,
  emitProductionAiLog,
  computePercentile,
} from '../server/services/ai-telemetry.service.js';
import { evaluateRetrieval } from './ai-evaluation/evaluators/retrieval-evaluator.js';
import { handleAiRoutes } from '../server/controllers/ai.controller.js';

// 1. Model pricing & token cost (including embedding tokens)
const c25 = calculateCost('gemini', 'gemini-2.5-flash', 1_000_000, 1_000_000, 1_000_000);
assert.equal(c25.pricingKey, 'gemini-2.5-flash');
assert.equal(c25.costUsd, 0.762); // 0.15 + 0.60 + 0.012
assert.ok(c25.costVnd > 19000);

const cDec = calculateCost('gemini', 'gemini-decision-2', 1_000_000, 500_000, 0);
assert.equal(cDec.pricingKey, 'gemini-decision-2');
assert.equal(cDec.costUsd, 0.1); // 0 output cost!

// 2. PII redaction for production stdout logs
const redacted = redactLogPII('Liên hệ ducnt@netviet.vn, SĐT 0912345678, CCCD 079200012345, STK: 1903456789012');
assert.ok(!redacted.includes('ducnt@netviet.vn'));
assert.ok(!redacted.includes('0912345678'));
assert.ok(!redacted.includes('079200012345'));
assert.ok(!redacted.includes('1903456789012'));

// 3. Online retrieval evaluation (ok / low_confidence / empty / skipped_non_rag)
const evOk = evaluateOnlineRetrieval({
  query: 'Chính sách đi trễ',
  retrievedChunks: [
    { docTitle: 'Nội quy lao động', section: 'Điều 5: Đi trễ', vectorScore: 0.85, keywordScore: 0.9 },
    { docTitle: 'Quy chế lương', section: 'Phụ cấp', vectorScore: 0.4, keywordScore: 0.2 },
  ],
  responseText: 'Theo [1] Nội quy lao động, nhân viên được miễn phạt 2 lần đi trễ/tháng.',
  isRagRequired: true,
});
assert.equal(evOk.retrievalStatus, 'ok');
assert.ok(evOk.topChunkScore >= 0.8);
assert.equal(evOk.citationMatched, 1);

const evLow = evaluateOnlineRetrieval({
  query: 'Quy định mới',
  retrievedChunks: [{ docTitle: 'Tài liệu A', section: 'Mục 1', vectorScore: 0.25, keywordScore: 0.2 }],
  responseText: 'Không có thông tin rõ ràng.',
  isRagRequired: true,
});
assert.equal(evLow.retrievalStatus, 'low_confidence');

const evEmpty = evaluateOnlineRetrieval({
  query: 'Chính sách chưa có',
  retrievedChunks: [],
  responseText: 'Không tìm thấy tài liệu.',
  isRagRequired: true,
});
assert.equal(evEmpty.retrievalStatus, 'empty');

const evNonRag = evaluateOnlineRetrieval({
  query: 'Danh sách nhân viên phòng IT',
  retrievedChunks: [],
  responseText: 'Phòng IT có 4 nhân viên.',
  isRagRequired: false,
});
assert.equal(evNonRag.retrievalStatus, 'skipped_non_rag');

// 4. Structured production JSON log + percentile math
const logEntry = emitProductionAiLog({
  requestId: 'req_test_1',
  userId: 7,
  sessionRole: 'employee',
  provider: 'gemini',
  modelName: 'gemini-2.5-flash',
  retrievalLatencyMs: 65,
  ttftMs: 310,
  llmLatencyMs: 890,
  totalLatencyMs: 955,
  promptTokens: 1200,
  completionTokens: 250,
  embeddingTokens: 30,
  estimatedCostUsd: 0.00033,
  estimatedCostVnd: 8,
  retrievedChunkCount: 3,
  topChunkScore: 0.82,
  retrievalStatus: 'ok',
  citationMatched: 2,
  queryText: 'Email của tôi là test@abc.com hỏi về phép năm',
});
assert.equal(logEntry.event, 'hr_chatbot_request');
assert.ok(!logEntry.query_preview.includes('test@abc.com'));
assert.equal(computePercentile([100, 200, 300, 400, 1000], 50), 300);
assert.equal(computePercentile([100, 200, 300, 400, 1000], 95), 1000);

// 5. Offline retrieval evaluator (Recall, Precision, HitRate, MRR, nDCG, Section Match)
const off = evaluateRetrieval(['doc-002', 'doc-001', 'doc-003'], ['doc-001'], {
  expectedSections: ['Điều 5'],
  retrievedSections: ['Điều 1: Chung', 'Điều 5: Chấm công & Đi trễ'],
});
assert.equal(off.recallAt5, 1);
assert.equal(off.hitRateAt5, 1);
assert.equal(off.mrrAt10, 0.5);
assert.equal(off.precisionAt3, 0.3333);
assert.equal(off.sectionMatchRate, 1);

// 6. RBAC on Admin LLMOps endpoints (/api/ai/admin/telemetry-summary & retrieval-verdict)
const mockEnv = {
  DB: {
    async exec() { return { count: 1 }; },
    prepare() {
      return {
        bind() { return this; },
        async all() {
          return {
            results: [
              {
                provider: 'gemini',
                model_name: 'gemini-2.5-flash',
                prompt_tokens: 1000,
                completion_tokens: 200,
                embedding_tokens: 20,
                estimated_cost_usd: 0.00027,
                estimated_cost_vnd: 7,
                retrieval_latency_ms: 80,
                ttft_ms: 300,
                llm_latency_ms: 700,
                total_latency_ms: 780,
                top_chunk_score: 0.85,
                retrieved_chunk_count: 3,
                retrieval_status: 'ok',
                citation_matched: 2,
                admin_retrieval_verdict: 'relevant',
              },
            ],
          };
        },
        async run() { return { meta: { changes: 1 } }; },
      };
    },
  },
};

const empRes = await handleAiRoutes(
  new Request('https://hr.local/api/ai/admin/telemetry-summary?range=month'),
  mockEnv,
  { id: 10, role: 'employee', department: 'Phòng IT' },
  '/api/ai/admin/telemetry-summary',
  new URL('https://hr.local/api/ai/admin/telemetry-summary?range=month')
);
assert.equal(empRes.status, 403);

const admRes = await handleAiRoutes(
  new Request('https://hr.local/api/ai/admin/telemetry-summary?range=month'),
  mockEnv,
  { id: 1, role: 'admin', department: 'Ban Giám Đốc' },
  '/api/ai/admin/telemetry-summary',
  new URL('https://hr.local/api/ai/admin/telemetry-summary?range=month')
);
assert.equal(admRes.status, 200);
const admData = await admRes.json();
assert.equal(admData.summary.total_requests, 1);
assert.equal(admData.summary.retrieval.hit_rate_pct, 100);
assert.equal(admData.summary.retrieval.admin_accuracy_pct, 100);
assert.equal(admData.summary.latency.retrieval_p50_ms, 80);

const verdictRes = await handleAiRoutes(
  new Request('https://hr.local/api/ai/admin/chat-logs/req_1/retrieval-verdict', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ verdict: 'relevant', note: 'Đúng điều khoản' }),
  }),
  mockEnv,
  { id: 1, role: 'admin', department: 'Ban Giám Đốc' },
  '/api/ai/admin/chat-logs/req_1/retrieval-verdict',
  new URL('https://hr.local/api/ai/admin/chat-logs/req_1/retrieval-verdict')
);
assert.equal(verdictRes.status, 200);

console.log('✅ All HR Chatbot RAG Retrieval Eval, Cost, Latency & Production Telemetry tests PASSED!');
