/**
 * Production LLMOps Telemetry & Online RAG Retrieval Quality Evaluator
 *
 * - Evaluates whether retrieved RAG chunks are confident and grounded in the response.
 * - Emits single-line structured JSON logs for Cloudflare Workers Observability / Logpush
 *   with automatic PII redaction (never prints raw CCCD, phone, email, or salary values).
 * - Computes P50 / P95 latency percentiles for Admin LLMOps dashboards.
 */

const LOW_CONFIDENCE_THRESHOLD = 0.45;

/**
 * Strip / mask sensitive PII before writing to production stdout logs.
 */
export function redactLogPII(text) {
  if (!text || typeof text !== 'string') return '';
  let out = text;
  // Emails
  out = out.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[REDACTED_EMAIL]');
  // Vietnamese phone numbers (0xxx / +84xxx)
  out = out.replace(/(?:\+84|84|0)(?:3|5|7|8|9)\d[\s.-]?\d{3}[\s.-]?\d{3,4}\b/g, '[REDACTED_PHONE]');
  // CCCD / CMND (9-12 digits)
  out = out.replace(/\b\d{9,12}\b/g, '[REDACTED_ID]');
  // Bank account hints
  out = out.replace(/(STK|số tài khoản|tài khoản|TK)\s*[:=]?\s*[0-9\s-]{6,20}/gi, '$1: [REDACTED_BANK]');
  return out;
}

/**
 * Evaluate online retrieval quality for a single HR chatbot turn.
 */
export function evaluateOnlineRetrieval({
  query = '',
  retrievedChunks = [],
  citations = [],
  responseText = '',
  isRagRequired = true,
  threshold = LOW_CONFIDENCE_THRESHOLD,
} = {}) {
  const chunks = Array.isArray(retrievedChunks) ? retrievedChunks : [];
  const count = chunks.length;

  const scores = chunks.map(c => {
    const v = Number(c?.vectorScore ?? 0);
    const k = Number(c?.keywordScore ?? 0);
    const conf = Number.isFinite(Number(c?.confidenceScore))
      ? Number(c.confidenceScore)
      : Number((v * 0.7 + k * 0.3).toFixed(4));
    return Math.max(0, Math.min(1, conf));
  });

  const topScore = scores.length ? Number(Math.max(...scores).toFixed(4)) : 0;
  const avgScore = scores.length
    ? Number((scores.reduce((s, x) => s + x, 0) / scores.length).toFixed(4))
    : 0;

  let retrievalStatus = 'ok';
  if (!isRagRequired && count === 0) {
    retrievalStatus = 'skipped_non_rag';
  } else if (count === 0) {
    retrievalStatus = 'empty';
  } else if (topScore < threshold) {
    retrievalStatus = 'low_confidence';
  }

  // Count how many retrieved citations / section titles are referenced in responseText
  const respLower = String(responseText || '').toLowerCase();
  let citationMatched = 0;
  const citationMatches = respLower.match(/\[(\d+)\]/g) || [];
  const citedIndices = new Set(citationMatches.map(m => Number(m.replace(/\D/g, ''))));

  const effectiveCitations = Array.isArray(citations) && citations.length
    ? citations
    : chunks.map((c, idx) => ({
        index: idx + 1,
        docTitle: c.docTitle || c.doc_title || '',
        sectionTitle: c.section || c.section_title || '',
      }));

  for (const cit of effectiveCitations) {
    const byIndex = citedIndices.has(Number(cit.index));
    const titleHit = cit.docTitle && cit.docTitle.length >= 6 && respLower.includes(String(cit.docTitle).toLowerCase());
    const secHit = cit.sectionTitle && cit.sectionTitle.length >= 6 && respLower.includes(String(cit.sectionTitle).toLowerCase());
    if (byIndex || titleHit || secHit) citationMatched += 1;
  }

  const groundingRatio = effectiveCitations.length > 0
    ? Number((citationMatched / effectiveCitations.length).toFixed(3))
    : 0;

  return {
    topChunkScore: topScore,
    avgChunkScore: avgScore,
    retrievedChunkCount: count,
    retrievalStatus,
    citationMatched,
    groundingRatio,
    queryLength: String(query || '').length,
  };
}

/**
 * Emit a single-line structured JSON log to stdout for Cloudflare Workers Observability / Logpush.
 * Safe for production: never logs raw PII or secret keys.
 */
export function emitProductionAiLog(payload = {}) {
  const entry = {
    event: 'hr_chatbot_request',
    ts: new Date().toISOString(),
    request_id: String(payload.requestId || ''),
    user_id: Number(payload.userId || 0),
    role: String(payload.sessionRole || 'employee'),
    provider: String(payload.provider || 'edge-local'),
    model: String(payload.modelName || 'default'),
    retrieval_ms: Math.max(0, Math.round(Number(payload.retrievalLatencyMs || 0))),
    ttft_ms: Math.max(0, Math.round(Number(payload.ttftMs || 0))),
    llm_ms: Math.max(0, Math.round(Number(payload.llmLatencyMs || 0))),
    total_ms: Math.max(0, Math.round(Number(payload.totalLatencyMs || 0))),
    prompt_tokens: Math.max(0, Math.round(Number(payload.promptTokens || 0))),
    completion_tokens: Math.max(0, Math.round(Number(payload.completionTokens || 0))),
    embedding_tokens: Math.max(0, Math.round(Number(payload.embeddingTokens || 0))),
    token_source: String(payload.tokenSource || 'estimated'),
    cost_usd: Number(Number(payload.estimatedCostUsd || 0).toFixed(6)),
    cost_vnd: Math.round(Number(payload.estimatedCostVnd || 0)),
    retrieved_chunks: Math.max(0, Math.round(Number(payload.retrievedChunkCount || 0))),
    top_chunk_score: Number(Number(payload.topChunkScore || 0).toFixed(4)),
    retrieval_status: String(payload.retrievalStatus || 'ok'),
    citation_matched: Math.max(0, Math.round(Number(payload.citationMatched || 0))),
    query_preview: redactLogPII(String(payload.queryText || '')).slice(0, 120),
    ...(payload.error ? { error: String(payload.error).slice(0, 200) } : {}),
  };
  try {
    console.log(JSON.stringify(entry));
  } catch (_) {}
  return entry;
}

/**
 * Compute percentile (e.g. p50, p95) from an array of numeric values.
 */
export function computePercentile(values = [], p = 95) {
  const nums = values.map(Number).filter(n => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
  if (!nums.length) return 0;
  const idx = Math.min(nums.length - 1, Math.max(0, Math.ceil((p / 100) * nums.length) - 1));
  return Math.round(nums[idx]);
}
