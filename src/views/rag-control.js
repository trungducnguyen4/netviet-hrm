// ════════════════════════════════════════════════════════════════════════════
//  RAG Chatbot Control Center (#/rag-control) — 8-Stage Architecture Tree
// ════════════════════════════════════════════════════════════════════════════
import { api } from '../api.js?v=20261209-recruitment-v1';
import { esc, toast } from '../utils.js?v=20261209-recruitment-v1';
import { icon } from '../icons.js';

const RAG_STAGES = [
  {
    id: 'stage-1',
    num: 1,
    title: '1. DATA SOURCES & LOADERS',
    headerBg: '#1E3A8A',
    headerColor: '#FFFFFF',
    items: [
      {
        id: 'pdfs-docs',
        label: 'PDFs / Docs',
        active: true,
        color: '#DC2626',
        badge: 'CF AI.toMarkdown + PDF.js',
        desc: 'Đọc quy chế công ty, nội quy lao động & CV ứng viên (PDF.js + Tesseract.js OCR + Cloudflare AI.toMarkdown miễn phí cho PDF CV).',
        file: 'src/utils/cv-ocr.js · server/services/rag.service.js',
      },
      {
        id: 'web-pages',
        label: 'Web Pages',
        active: false,
        color: '#2563EB',
        desc: 'Chưa kích hoạt crawler thu thập trang web bên ngoài trong hệ thống nội bộ NetViet.',
      },
      {
        id: 'sql-apis',
        label: 'SQL / APIs',
        active: true,
        color: '#0284C7',
        badge: 'D1 SQL (85+ bảng)',
        desc: 'Truy vấn trực tiếp Cloudflare D1 Database (nhân sự, chấm công, nghỉ phép, tuyển dụng, bảng lương) có phân quyền RBAC.',
        file: 'server/services/ai-assistant.service.js',
      },
    ],
  },
  {
    id: 'stage-2',
    num: 2,
    title: '2. PARSING & CHUNKING',
    headerBg: '#4D7C0F',
    headerColor: '#FFFFFF',
    items: [
      {
        id: 'unstructured',
        label: 'Unstructured',
        active: true,
        color: '#0F766E',
        badge: 'Semantic ~400 tok',
        desc: 'chunkMarkdownDocument(): tách theo regex tiêu đề (#, ##, ###, Điều X, Chương Y, Phần Z); tự ngắt khi >= 400 tokens (giữ nguyên section_title); lọc đoạn ngắn (<=30 ký tự / cuối file <=20 ký tự); gắn ACL (visibility, allowed_roles, target_department).',
        file: 'server/services/rag.service.js',
      },
      {
        id: 'docling',
        label: 'Docling',
        active: false,
        color: '#475569',
        desc: 'Không sử dụng Python Docling server (hệ thống tối ưu thuần Edge trên Cloudflare Workers).',
      },
      {
        id: 'llamaindex',
        label: 'LlamaIndex',
        active: false,
        color: '#1E293B',
        desc: 'Không dùng framework LlamaIndex; sử dụng pipeline TypeScript/JS nhẹ không phụ thuộc ngoài.',
      },
    ],
  },
  {
    id: 'stage-3',
    num: 3,
    title: '3. EMBEDDINGS',
    headerBg: '#DDD6FE',
    headerColor: '#4C1D95',
    items: [
      { id: 'openai-emb', label: 'OpenAI', active: false, color: '#10A37F', desc: 'Không sử dụng OpenAI text-embedding API.' },
      { id: 'cohere-emb', label: 'Cohere', active: false, color: '#39594D', desc: 'Không sử dụng Cohere Embed.' },
      { id: 'voyage-ai', label: 'Voyage AI', active: false, color: '#6366F1', desc: 'Không sử dụng Voyage AI Embeddings.' },
      {
        id: 'bge',
        label: 'BGE',
        active: true,
        color: '#0D9488',
        badge: 'Workers AI BGE',
        desc: 'Sử dụng BAAI BGE Embeddings trên Cloudflare Workers AI kết hợp biểu diễn từ khóa tiếng Việt.',
        file: 'server/services/rag-knowledge.service.js',
      },
      { id: 'jina-emb', label: 'Jina', active: false, color: '#0891B2', desc: 'Không sử dụng Jina Embeddings.' },
    ],
  },
  {
    id: 'stage-4',
    num: 4,
    title: '4. VECTOR STORE',
    headerBg: '#A7F3D0',
    headerColor: '#065F46',
    items: [
      { id: 'pinecone', label: 'Pinecone', active: false, color: '#0F172A', desc: 'Không dùng Pinecone external cloud.' },
      { id: 'qdrant', label: 'Qdrant', active: false, color: '#DC2626', desc: 'Không dùng Qdrant cluster.' },
      { id: 'weaviate', label: 'Weaviate', active: false, color: '#65A30D', desc: 'Không dùng Weaviate.' },
      {
        id: 'pgvector',
        label: 'D1 SQL Vector',
        subLabel: '(SQLite / pgvector)',
        active: true,
        color: '#2563EB',
        badge: 'Cloudflare D1',
        desc: 'Lưu trữ chunk & chỉ mục tìm kiếm ngay trong Cloudflare D1 SQLite (tương đương mô hình SQL Vector như pgvector), độ trễ thấp tại Edge.',
        file: 'server/services/rag-knowledge.service.js',
      },
    ],
  },
  {
    id: 'stage-5',
    num: 5,
    title: '5. RETRIEVAL & RERANKING',
    headerBg: '#FDE68A',
    headerColor: '#92400E',
    items: [
      {
        id: 'hybrid-search',
        label: 'Hybrid Search',
        active: true,
        color: '#D97706',
        badge: 'Semantic + Lexical',
        desc: 'Hàm hybridSearch kết hợp điểm ngữ nghĩa + khớp từ khóa chính xác điều khoản nội quy & nhân sự.',
        file: 'server/services/rag-knowledge.service.js',
      },
      {
        id: 'bm25',
        label: 'BM25',
        active: true,
        color: '#1E293B',
        badge: 'VN BM25 / TF-IDF',
        desc: 'Chấm điểm BM25 / TF-IDF chuẩn hóa dấu tiếng Việt giúp bắt chính xác mã nhân viên, điều khoản phạt đi muộn, nghỉ phép.',
        file: 'server/services/rag-knowledge.service.js',
      },
      { id: 'hyde', label: 'HyDE', active: false, color: '#4F46E5', desc: 'Chưa bật Hypothetical Document Embeddings (HyDE).' },
      { id: 'jina-reranker', label: 'Jina Reranker', active: false, color: '#0891B2', desc: 'Không dùng Jina Reranker API ngoài.' },
    ],
  },
  {
    id: 'stage-6',
    num: 6,
    title: '6. GENERATION (LLM)',
    headerBg: '#E9D5FF',
    headerColor: '#581C87',
    items: [
      { id: 'claude', label: 'Claude', active: false, color: '#D97706', desc: 'Không dùng Anthropic Claude.' },
      { id: 'gpt', label: 'GPT', active: false, color: '#10A37F', desc: 'Không dùng OpenAI GPT.' },
      {
        id: 'gemini',
        label: 'Gemini',
        active: true,
        color: '#2563EB',
        badge: 'Primary LLM',
        desc: 'Google Gemini 2.5 Flash / 2.0 Flash — mô hình chính cho Director Insights, chấm CV Vision & hỏi đáp HR.',
        file: 'server/services/ai-gateway.service.js',
      },
      {
        id: 'llama',
        label: 'Llama',
        active: true,
        color: '#0284C7',
        badge: 'Edge Fallback',
        desc: 'Meta Llama 3.2 / 3.3 chạy trực tiếp trên Cloudflare Workers AI làm lớp dự phòng tự động miễn phí.',
        file: 'server/services/ai-gateway.service.js',
      },
    ],
  },
  {
    id: 'stage-7',
    num: 7,
    title: '7. EVALS, GUARDRAILS & OBSERVABILITY',
    headerBg: '#BBF7D0',
    headerColor: '#14532D',
    items: [
      { id: 'langfuse', label: 'Langfuse', active: false, color: '#DC2626', desc: 'Không dùng Langfuse cloud.' },
      { id: 'arize-phoenix', label: 'Arize Phoenix', active: false, color: '#EA580C', desc: 'Không dùng Arize Phoenix.' },
      {
        id: 'guardrails-ai',
        label: 'Guardrails AI',
        active: true,
        color: '#16A34A',
        badge: 'Anti-Hallucination',
        desc: 'verifyFactualGrounding chặn bịa đặt số liệu/nhân viên + 5-Tier RBAC Guard + bộ kiểm thử tự động 9/9 Q&A Audit (npm run test:ai-qa).',
        file: 'server/services/ai-assistant.service.js · tests/ai-rag-qa-audit.mjs',
      },
      { id: 'ragas', label: 'Ragas', active: false, color: '#CA8A04', desc: 'Không dùng Python Ragas.' },
      { id: 'deepeval', label: 'DeepEval', active: false, color: '#334155', desc: 'Không dùng DeepEval.' },
    ],
  },
  {
    id: 'stage-8',
    num: 8,
    title: '8. DEPLOYMENT',
    headerBg: '#FEF08A',
    headerColor: '#854D0E',
    items: [
      { id: 'docker', label: 'Docker', active: false, color: '#0284C7', desc: 'Không dùng Docker container.' },
      { id: 'kubernetes', label: 'Kubernetes', active: false, color: '#2563EB', desc: 'Không dùng Kubernetes cluster.' },
      {
        id: 'cloudflare',
        label: 'Cloudflare',
        active: true,
        color: '#F38020',
        badge: 'Workers + D1 + DO',
        desc: 'Triển khai toàn bộ hệ thống trên Cloudflare Workers Edge, D1 Database, Durable Objects & Workers AI.',
        file: 'wrangler.toml · worker.js',
      },
      { id: 'aws-bedrock', label: 'AWS Bedrock', active: false, color: '#059669', desc: 'Không dùng AWS Bedrock.' },
      { id: 'modal', label: 'Modal', active: false, color: '#22C55E', desc: 'Không dùng Modal serverless GPU.' },
    ],
  },
];

function nodeIconHtml(item) {
  const map = {
    'pdfs-docs': 'fileText',
    'web-pages': 'globe',
    'sql-apis': 'database',
    'unstructured': 'layers',
    'docling': 'fileCode',
    'llamaindex': 'bookOpen',
    'bge': 'cpu',
    'pgvector': 'database',
    'hybrid-search': 'search',
    'bm25': 'filter',
    'gemini': 'sparkles',
    'llama': 'bot',
    'guardrails-ai': 'shieldCheck',
    'cloudflare': 'cloud',
  };
  const iconName = map[item.id] || 'box';
  return icon(iconName, 'sm');
}

export async function render(el, me) {
  let onlyActive = false;
  let selectedItem = RAG_STAGES[0].items[2]; // Default: SQL / APIs

  const allItems = RAG_STAGES.flatMap(s => s.items);
  const activeCount = allItems.filter(i => i.active).length;

  function renderTree() {
    const renderNode = (item) => {
      if (onlyActive && !item.active) return '';
      const isSel = selectedItem?.id === item.id;
      return `
        <button type="button"
          class="rag-node ${item.active ? 'rag-node-active' : 'rag-node-dim'} ${isSel ? 'rag-node-selected' : ''}"
          data-node-id="${esc(item.id)}"
          title="${esc(item.label)}: ${esc(item.desc || '')}">
          <span class="rag-node-icon" style="color:${item.active ? item.color : '#64748B'};background:${item.active ? item.color + '14' : '#F1F5F9'};">
            ${nodeIconHtml(item)}
          </span>
          <span class="rag-node-label">${esc(item.label)}</span>
          ${item.subLabel ? `<span class="rag-node-sub">${esc(item.subLabel)}</span>` : ''}
          ${item.active ? `<span class="rag-node-dot" title="Đang sử dụng"></span>` : ''}
        </button>
      `;
    };

    const renderStageBox = (stage) => `
      <div class="rag-stage-card">
        <div class="rag-stage-pill" style="background:${stage.headerBg};color:${stage.headerColor};">${esc(stage.title)}</div>
        <div class="rag-stage-branch-line"></div>
        <div class="rag-nodes-row">
          ${stage.items.map(renderNode).join('')}
        </div>
      </div>
    `;

    el.innerHTML = `
      <style>
        .rag-page { display:flex; flex-direction:column; gap:16px; }
        .rag-kpi-grid { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:12px; }
        @media (max-width: 900px) { .rag-kpi-grid { grid-template-columns:repeat(2, minmax(0, 1fr)); } }
        .rag-canvas { background:#FFFFFF; border:1px solid #E2E8F0; border-radius:14px; padding:22px 18px; display:flex; flex-direction:column; align-items:center; gap:0; overflow-x:auto; }
        .rag-title-main { font-size:20px; font-weight:800; color:#0F172A; letter-spacing:-0.02em; margin-bottom:14px; text-align:center; }
        .rag-root-goal { display:inline-flex; align-items:center; gap:8px; padding:8px 20px; border-radius:999px; background:#EFF6FF; border:1.5px solid #93C5FD; color:#1E3A8A; font-weight:700; font-size:13.5px; box-shadow:0 2px 6px rgba(37,99,235,0.1); }
        .rag-vline { width:2px; height:18px; background:#93C5FD; margin:0 auto; }
        .rag-row-2 { width:100%; max-width:980px; display:grid; grid-template-columns:1fr 1fr; gap:18px; position:relative; padding-top:14px; }
        .rag-row-2::before { content:''; position:absolute; top:0; left:25%; right:25%; height:2px; background:#93C5FD; }
        .rag-row-3 { width:100%; max-width:1080px; display:grid; grid-template-columns:1.1fr 0.95fr 1fr; gap:14px; position:relative; padding-top:14px; }
        .rag-row-3::before { content:''; position:absolute; top:0; left:16%; right:16%; height:2px; background:#93C5FD; }
        .rag-row-1 { width:100%; max-width:760px; display:flex; justify-content:center; padding-top:6px; }
        @media (max-width: 960px) {
          .rag-row-2, .rag-row-3 { grid-template-columns:1fr; }
          .rag-row-2::before, .rag-row-3::before { display:none; }
        }
        .rag-stage-card { display:flex; flex-direction:column; align-items:center; background:#F8FAFC; border:1px solid #E2E8F0; border-radius:12px; padding:12px 10px 14px; width:100%; }
        .rag-stage-pill { padding:5px 14px; border-radius:8px; font-size:11.5px; font-weight:800; letter-spacing:0.03em; text-align:center; box-shadow:0 1px 2px rgba(15,23,42,0.06); }
        .rag-stage-branch-line { width:2px; height:12px; background:#CBD5E1; }
        .rag-nodes-row { display:flex; flex-wrap:wrap; justify-content:center; gap:8px; width:100%; padding-top:6px; border-top:1.5px solid #CBD5E1; }
        .rag-node { position:relative; display:flex; flex-direction:column; align-items:center; gap:4px; min-width:74px; max-width:112px; padding:8px 8px; border-radius:10px; border:1.5px solid #E2E8F0; background:#FFFFFF; cursor:pointer; transition:all 0.16s ease; }
        .rag-node-active { border-color:#CBD5E1; box-shadow:0 2px 6px rgba(15,23,42,0.06); }
        .rag-node-active:hover { border-color:#EE4D2D; transform:translateY(-2px); box-shadow:0 4px 12px rgba(238,77,45,0.14); }
        .rag-node-selected { border-color:#EE4D2D !important; background:#FFF8F6 !important; box-shadow:0 0 0 3px rgba(238,77,45,0.18) !important; }
        .rag-node-dim { opacity:0.27; filter:grayscale(1); border-style:dashed; background:#F8FAFC; }
        .rag-node-dim:hover { opacity:0.65; filter:grayscale(0.3); }
        .rag-node-icon { width:34px; height:34px; border-radius:9px; display:flex; align-items:center; justify-content:center; }
        .rag-node-label { font-size:11.5px; font-weight:700; color:#0F172A; text-align:center; line-height:1.25; }
        .rag-node-sub { font-size:9.5px; color:#64748B; text-align:center; line-height:1.1; }
        .rag-node-dot { position:absolute; top:5px; right:5px; width:7px; height:7px; border-radius:999px; background:#10B981; box-shadow:0 0 0 2px #ECFDF5; }
        .rag-inspector { background:#FFFFFF; border:1px solid #E2E8F0; border-radius:12px; padding:14px 16px; display:flex; justify-content:space-between; align-items:flex-start; gap:14px; flex-wrap:wrap; }
      </style>

      <div class="rag-page">
        <div class="page-header" style="flex-wrap:wrap;gap:12px;">
          <div class="page-header-left">
            <div class="page-title">${icon('brain', 'lg')} <span>Kiểm soát Kiến trúc RAG Chatbot</span></div>
            <div class="page-sub">Bản đồ 8 tầng RAG Pipeline của NetViet HR AI — làm nổi bật tech stack đang chạy thực tế và làm mờ các công nghệ chưa sử dụng</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <button type="button" id="btn-rag-toggle-filter" class="btn-secondary btn-sm" style="display:inline-flex;align-items:center;gap:6px;">
              ${icon('filter', 'xs')} <span>${onlyActive ? 'Hiện tất cả (Làm mờ stack chưa dùng)' : 'Chỉ hiện stack đang dùng'}</span>
            </button>
          </div>
        </div>

        <div class="rag-kpi-grid">
          <div class="stat-card" style="--stat-color:#10B981;--stat-bg:#ECFDF5;padding:13px 14px;">
            <div class="stat-val" style="font-size:20px;font-variant-numeric:tabular-nums;">${activeCount} / ${allItems.length}</div>
            <div class="stat-label">Tech Stack đang kích hoạt</div>
          </div>
          <div class="stat-card" style="--stat-color:#EE4D2D;--stat-bg:#FFF3F0;padding:13px 14px;">
            <div class="stat-val" style="font-size:18px;">Gemini + Llama</div>
            <div class="stat-label">Lớp Generation (LLM)</div>
          </div>
          <div class="stat-card" style="--stat-color:#2563EB;--stat-bg:#EFF6FF;padding:13px 14px;">
            <div class="stat-val" style="font-size:18px;">Hybrid + BM25</div>
            <div class="stat-label">Lớp Retrieval &amp; Ranking</div>
          </div>
          <div class="stat-card" style="--stat-color:#059669;--stat-bg:#D1FAE5;padding:13px 14px;">
            <div class="stat-val" style="font-size:18px;">RBAC + Grounding</div>
            <div class="stat-label">Guardrails chống ảo giác</div>
          </div>
        </div>

        <!-- SELECTED NODE INSPECTOR -->
        ${selectedItem ? `
          <div class="rag-inspector">
            <div style="display:flex;align-items:flex-start;gap:12px;flex:1;min-width:260px;">
              <span class="rag-node-icon" style="width:40px;height:40px;flex-shrink:0;color:${selectedItem.active ? selectedItem.color : '#64748B'};background:${selectedItem.active ? selectedItem.color + '14' : '#F1F5F9'};">
                ${nodeIconHtml(selectedItem)}
              </span>
              <div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                  <strong style="font-size:14.5px;color:#0F172A;">${esc(selectedItem.label)}</strong>
                  ${selectedItem.active
                    ? `<span style="padding:2px 8px;border-radius:999px;background:#ECFDF5;color:#047857;border:1px solid #A7F3D0;font-size:11px;font-weight:700;">Đang hoạt động${selectedItem.badge ? ` · ${esc(selectedItem.badge)}` : ''}</span>`
                    : `<span style="padding:2px 8px;border-radius:999px;background:#F1F5F9;color:#64748B;border:1px solid #E2E8F0;font-size:11px;font-weight:600;">Không sử dụng (Đã làm mờ)</span>`}
                </div>
                <div style="font-size:12.5px;color:#334155;line-height:1.5;">${esc(selectedItem.desc || '')}</div>
                ${selectedItem.file ? `<div style="margin-top:4px;font-size:11.5px;color:#64748B;font-family:monospace;">Module: ${esc(selectedItem.file)}</div>` : ''}
              </div>
            </div>
          </div>
        ` : ''}

        <!-- 8-STAGE RAG PIPELINE ARCHITECTURE TREE -->
        <div class="rag-canvas">
          <div class="rag-title-main">RAG Pipeline Architecture — NetViet HR AI</div>
          <div class="rag-root-goal">
            ${icon('user', 'sm')} <span>User Goal (Câu hỏi Nhân sự / Ban Giám Đốc)</span>
          </div>
          <div class="rag-vline"></div>

          <!-- ROW 1: STAGE 1 & STAGE 2 -->
          <div class="rag-row-2">
            ${renderStageBox(RAG_STAGES[0])}
            ${renderStageBox(RAG_STAGES[1])}
          </div>
          <div class="rag-vline"></div>

          <!-- ROW 2: STAGE 3, 4, 5 -->
          <div class="rag-row-3">
            ${renderStageBox(RAG_STAGES[2])}
            ${renderStageBox(RAG_STAGES[3])}
            ${renderStageBox(RAG_STAGES[4])}
          </div>
          <div class="rag-vline"></div>

          <!-- ROW 3: STAGE 6 GENERATION -->
          <div class="rag-row-1">
            ${renderStageBox(RAG_STAGES[5])}
          </div>
          <div class="rag-vline"></div>

          <!-- ROW 4: STAGE 7 EVALS & GUARDRAILS -->
          <div class="rag-row-1">
            ${renderStageBox(RAG_STAGES[6])}
          </div>
          <div class="rag-vline"></div>

          <!-- ROW 5: STAGE 8 DEPLOYMENT -->
          <div class="rag-row-1">
            ${renderStageBox(RAG_STAGES[7])}
          </div>
        </div>
      </div>

      <!-- INTERACTIVE RAG CONFIG & KNOWLEDGE DOCUMENTS PANEL -->
      <div class="card" style="padding:16px;margin-top:16px;border:1px solid #E2E8F0;border-radius:12px;background:#fff;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
          <div>
            <div style="font-size:15px;font-weight:700;color:#0F172A;">Cấu hình RAG &amp; Tài liệu tri thức</div>
            <div style="font-size:12.5px;color:#64748B;">Bật/tắt các thành phần pipeline và quản lý nguồn tài liệu AI được phép truy xuất.</div>
          </div>
          <span style="font-size:11px;font-weight:700;color:#047857;background:#D1FAE5;padding:3px 10px;border-radius:999px;">Lưu tự động (UI Config)</span>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;margin-bottom:18px;" id="rag-module-toggles"></div>

        <div style="border-top:1px solid #F1F5F9;padding-top:14px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
            <span style="font-size:13px;font-weight:700;color:#0F172A;">Danh sách tài liệu đã nạp</span>
            <form id="rag-add-doc-form" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <input id="rag-doc-title" class="input" type="text" placeholder="Tên tài liệu (VD: Quy chế lương 2026)" style="height:32px;width:230px;font-size:12.5px;" required />
              <select id="rag-doc-type" class="input" style="height:32px;width:110px;font-size:12.5px;">
                <option value="PDF">PDF</option>
                <option value="Markdown">Markdown</option>
                <option value="SQL">SQL</option>
                <option value="Web">Web</option>
              </select>
              <button type="submit" class="btn-primary btn-sm" style="height:32px;">+ Thêm tài liệu</button>
            </form>
          </div>
          <div id="rag-docs-list" style="display:grid;gap:8px;"></div>
        </div>
      </div>

      <!-- ADMIN AI CHAT HISTORY TRACKER -->
      <div class="card" style="padding:16px;margin-top:16px;border:1px solid #E2E8F0;border-radius:12px;background:#fff;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px;">
          <div>
            <div style="font-size:15px;font-weight:700;color:#0F172A;">Lịch sử chat AI của nhân viên</div>
            <div style="font-size:12.5px;color:#64748B;">Chỉ Admin / Ban Giám Đốc xem được toàn bộ truy vấn, phản hồi AI, provider &amp; token từ bảng <code>ai_generation_logs</code>.</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <select id="rag-chat-range" class="input" style="height:32px;width:130px;font-size:12.5px;">
              <option value="all">Tất cả thời gian</option>
              <option value="today">Hôm nay</option>
              <option value="week">7 ngày qua</option>
              <option value="month">30 ngày qua</option>
            </select>
            <input id="rag-chat-search" class="input" type="text" placeholder="Tìm tên NV, mã NV, câu hỏi..." style="height:32px;width:230px;font-size:12.5px;" />
            <button type="button" id="btn-rag-chat-reload" class="btn-secondary btn-sm" style="height:32px;">Tải lại</button>
          </div>
        </div>
        <div id="rag-telemetry-kpis" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin-bottom:14px;">
          <div style="padding:10px 12px;border:1px solid #E2E8F0;border-radius:10px;background:#F8FAFC;font-size:12px;color:#64748B;">Đang tổng hợp LLMOps Telemetry...</div>
        </div>
        <div id="rag-chat-logs-wrap" style="overflow-x:auto;">
          <div style="font-size:12.5px;color:#94A3B8;padding:8px 0;">Đang tải lịch sử chat AI...</div>
        </div>
      </div>
    `;

    const STORAGE_KEY_MODULES = 'nv_rag_modules_cfg_v1';
    const STORAGE_KEY_DOCS = 'nv_rag_docs_cfg_v1';
    const defaultModules = [
      { id: 'pdf_ocr', label: 'PDF.js + Tesseract OCR', desc: 'Đọc PDF scan & hình ảnh CV', enabled: true },
      { id: 'cf_markdown', label: 'CF AI.toMarkdown()', desc: 'Chuyển PDF CV sang Markdown miễn phí', enabled: true },
      { id: 'sql_rbac', label: 'D1 SQL (RBAC)', desc: 'Truy vấn dữ liệu nhân sự theo quyền', enabled: true },
      { id: 'hybrid_search', label: 'Hybrid Search (BGE + BM25)', desc: 'Kết hợp ngữ nghĩa & từ khóa chính xác', enabled: true },
      { id: 'guardrails', label: 'Guardrails AI', desc: 'Chống ảo giác & lọc dữ liệu nhạy cảm', enabled: true },
    ];
    const defaultDocs = [
      { id: 'doc-1', title: 'Nội quy lao động NetViet', type: 'PDF', enabled: true },
      { id: 'doc-2', title: 'Quy chế chấm công & đi trễ (miễn 2 lần)', type: 'Markdown', enabled: true },
      { id: 'doc-3', title: 'Chính sách nghỉ phép năm & OT', type: 'PDF', enabled: true },
      { id: 'doc-4', title: 'Bảng vị trí tuyển dụng & JD (job_openings)', type: 'SQL', enabled: true },
    ];
    let modules = defaultModules;
    let docs = defaultDocs;
    try { const s = JSON.parse(localStorage.getItem(STORAGE_KEY_MODULES) || 'null'); if (Array.isArray(s) && s.length) modules = s; } catch (_) {}
    try { const d = JSON.parse(localStorage.getItem(STORAGE_KEY_DOCS) || 'null'); if (Array.isArray(d)) docs = d; } catch (_) {}

    const saveModules = () => { try { localStorage.setItem(STORAGE_KEY_MODULES, JSON.stringify(modules)); } catch (_) {} };
    const saveDocs = () => { try { localStorage.setItem(STORAGE_KEY_DOCS, JSON.stringify(docs)); } catch (_) {} };

    const modWrap = el.querySelector('#rag-module-toggles');
    const renderModules = () => {
      if (!modWrap) return;
      modWrap.innerHTML = modules.map(m => `
        <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid ${m.enabled ? '#BFDBFE' : '#E2E8F0'};background:${m.enabled ? '#F8FAFC' : '#fff'};border-radius:10px;cursor:pointer;">
          <div style="min-width:0;">
            <div style="font-size:12.5px;font-weight:700;color:#0F172A;">${esc(m.label)}</div>
            <div style="font-size:11.5px;color:#64748B;">${esc(m.desc)}</div>
          </div>
          <input type="checkbox" class="rag-mod-switch" data-id="${esc(m.id)}" ${m.enabled ? 'checked' : ''} style="width:16px;height:16px;accent-color:#EE4D2D;cursor:pointer;" />
        </label>
      `).join('');
      modWrap.querySelectorAll('.rag-mod-switch').forEach(chk => {
        chk.addEventListener('change', () => {
          const item = modules.find(x => x.id === chk.dataset.id);
          if (item) {
            item.enabled = chk.checked;
            saveModules();
            toast(`${item.enabled ? 'Đã bật' : 'Đã tắt'} ${item.label}`, 'success');
            renderModules();
          }
        });
      });
    };

    const docsWrap = el.querySelector('#rag-docs-list');
    const renderDocs = () => {
      if (!docsWrap) return;
      if (!docs.length) {
        docsWrap.innerHTML = '<div style="font-size:12.5px;color:#94A3B8;padding:10px 0;">Chưa có tài liệu nào. Hãy thêm tài liệu ở trên.</div>';
        return;
      }
      docsWrap.innerHTML = docs.map(d => `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;border:1px solid #E2E8F0;border-radius:9px;background:${d.enabled ? '#fff' : '#F8FAFC'};opacity:${d.enabled ? '1' : '0.65'};">
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            <input type="checkbox" class="rag-doc-switch" data-id="${esc(d.id)}" ${d.enabled ? 'checked' : ''} style="width:15px;height:15px;accent-color:#EE4D2D;cursor:pointer;" />
            <span style="font-size:13px;font-weight:600;color:#0F172A;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(d.title)}</span>
            <span style="font-size:10.5px;font-weight:700;padding:1px 7px;border-radius:999px;background:#F1F5F9;color:#475569;">${esc(d.type)}</span>
          </div>
          <button type="button" class="btn-secondary btn-sm rag-doc-del" data-id="${esc(d.id)}" style="height:26px;padding:0 8px;color:#DC2626;font-size:11.5px;">Xóa</button>
        </div>
      `).join('');
      docsWrap.querySelectorAll('.rag-doc-switch').forEach(chk => {
        chk.addEventListener('change', () => {
          const doc = docs.find(x => x.id === chk.dataset.id);
          if (doc) {
            doc.enabled = chk.checked;
            saveDocs();
            renderDocs();
          }
        });
      });
      docsWrap.querySelectorAll('.rag-doc-del').forEach(btn => {
        btn.addEventListener('click', () => {
          docs = docs.filter(x => x.id !== btn.dataset.id);
          saveDocs();
          toast('Đã xóa tài liệu khỏi danh sách RAG', 'success');
          renderDocs();
        });
      });
    };

    renderModules();
    renderDocs();

    const chatLogsWrap = el.querySelector('#rag-chat-logs-wrap');
    const telemetryKpisWrap = el.querySelector('#rag-telemetry-kpis');
    const chatSearchEl = el.querySelector('#rag-chat-search');
    const chatRangeEl = el.querySelector('#rag-chat-range');
    let chatPage = 1;
    const chatPageSize = 15;

    const loadTelemetrySummary = async () => {
      if (!telemetryKpisWrap) return;
      try {
        const range = String(chatRangeEl?.value || 'all');
        const res = await api.get(`/api/ai/admin/telemetry-summary?range=${encodeURIComponent(range)}`);
        const s = res?.summary;
        if (!s) return;
        const fmtNum = (n) => Number(n || 0).toLocaleString('vi-VN');
        const ret = s.retrieval || {};
        const lat = s.latency || {};
        const cost = s.cost || {};
        const tok = s.tokens || {};
        telemetryKpisWrap.innerHTML = `
          <div style="padding:11px 13px;border:1px solid #E2E8F0;border-radius:10px;background:#FFFFFF;">
            <div style="font-size:11px;font-weight:700;color:#64748B;text-transform:uppercase;letter-spacing:0.03em;">Chi phí Token (Production)</div>
            <div style="font-size:19px;font-weight:800;color:#0F172A;margin-top:4px;font-variant-numeric:tabular-nums;">${fmtNum(cost.vnd)} đ <span style="font-size:11.5px;font-weight:600;color:#64748B;">($${Number(cost.usd || 0).toFixed(4)})</span></div>
            <div style="font-size:11.5px;color:#64748B;margin-top:3px;font-variant-numeric:tabular-nums;">${fmtNum(tok.total)} tok (${fmtNum(tok.prompt)} in · ${fmtNum(tok.completion)} out · ${fmtNum(tok.embedding)} emb)</div>
          </div>
          <div style="padding:11px 13px;border:1px solid #E2E8F0;border-radius:10px;background:#FFFFFF;">
            <div style="font-size:11px;font-weight:700;color:#64748B;text-transform:uppercase;letter-spacing:0.03em;">Độ trễ P50 / P95</div>
            <div style="font-size:19px;font-weight:800;color:#0F172A;margin-top:4px;font-variant-numeric:tabular-nums;">${lat.total_p50_ms}ms <span style="font-size:12px;font-weight:600;color:#64748B;">/ P95 ${lat.total_p95_ms}ms</span></div>
            <div style="font-size:11.5px;color:#64748B;margin-top:3px;font-variant-numeric:tabular-nums;">RAG P50: ${lat.retrieval_p50_ms}ms · TTFT P50: ${lat.ttft_p50_ms}ms · ${fmtNum(s.total_requests)} lượt</div>
          </div>
          <div style="padding:11px 13px;border:1px solid #E2E8F0;border-radius:10px;background:#FFFFFF;">
            <div style="font-size:11px;font-weight:700;color:#64748B;text-transform:uppercase;letter-spacing:0.03em;">Độ chính xác Tài liệu RAG</div>
            <div style="font-size:19px;font-weight:800;color:${(ret.hit_rate_pct ?? 100) >= 85 ? '#047857' : '#B45309'};margin-top:4px;font-variant-numeric:tabular-nums;">${ret.hit_rate_pct ?? 100}% <span style="font-size:11.5px;font-weight:600;color:#64748B;">Hit Rate</span></div>
            <div style="font-size:11.5px;color:#64748B;margin-top:3px;font-variant-numeric:tabular-nums;">Yếu: ${ret.low_confidence_count || 0} · Rỗng: ${ret.empty_count || 0}${ret.admin_accuracy_pct !== null && ret.admin_accuracy_pct !== undefined ? ` · Admin chấm đúng: <strong>${ret.admin_accuracy_pct}%</strong> (${ret.admin_verified_count})` : ''}</div>
          </div>
        `;
      } catch (_) {
        telemetryKpisWrap.innerHTML = '';
      }
    };

    const loadAdminChatLogs = async () => {
      if (!chatLogsWrap) return;
      chatLogsWrap.innerHTML = '<div style="font-size:12.5px;color:#94A3B8;padding:8px 0;">Đang tải lịch sử chat AI...</div>';
      try {
        const q = String(chatSearchEl?.value || '').trim();
        const range = String(chatRangeEl?.value || 'all');
        const url = `/api/ai/admin/chat-logs?page=${chatPage}&page_size=${chatPageSize}&range=${encodeURIComponent(range)}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
        const [res] = await Promise.all([api.get(url), loadTelemetrySummary()]);
        const logs = res?.logs || [];
        const total = Number(res?.total || logs.length);
        const totalPages = Math.max(1, Number(res?.total_pages || 1));
        chatPage = Math.min(chatPage, totalPages);
        if (!logs.length) {
          chatLogsWrap.innerHTML = '<div style="font-size:12.5px;color:#94A3B8;padding:10px 0;">Chưa có lịch sử chat AI nào khớp bộ lọc.</div>';
          return;
        }
        const renderRetrievalBadge = (l) => {
          const st = String(l.retrieval_status || 'ok');
          const cnt = Number(l.retrieved_chunk_count || 0);
          const top = Number(l.top_chunk_score || 0);
          if (st === 'skipped_non_rag') return '<span style="padding:1px 7px;border-radius:999px;background:#F1F5F9;color:#64748B;font-size:10.5px;font-weight:600;">Non-RAG</span>';
          if (st === 'empty') return '<span style="padding:1px 7px;border-radius:999px;background:#FEF2F2;color:#DC2626;font-size:10.5px;font-weight:700;">0 chunks</span>';
          if (st === 'low_confidence') return `<span style="padding:1px 7px;border-radius:999px;background:#FFFBEB;color:#B45309;font-size:10.5px;font-weight:700;">Yếu · ${cnt}ch (${top.toFixed(2)})</span>`;
          return `<span style="padding:1px 7px;border-radius:999px;background:#ECFDF5;color:#047857;font-size:10.5px;font-weight:700;">${cnt}ch · top ${top.toFixed(2)}</span>`;
        };
        chatLogsWrap.innerHTML = `
          <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
            <thead>
              <tr style="background:#F8FAFC;border-bottom:1px solid #E2E8F0;text-align:left;">
                <th style="padding:8px 10px;white-space:nowrap;">Thời gian</th>
                <th style="padding:8px 10px;white-space:nowrap;">Nhân viên</th>
                <th style="padding:8px 10px;min-width:190px;">Câu hỏi</th>
                <th style="padding:8px 10px;min-width:220px;">Phản hồi AI</th>
                <th style="padding:8px 10px;white-space:nowrap;">Tài liệu RAG</th>
                <th style="padding:8px 10px;white-space:nowrap;">Token / Chi phí / Độ trễ</th>
              </tr>
            </thead>
            <tbody>
              ${logs.map(l => {
                const verdict = String(l.admin_retrieval_verdict || '');
                const totalTok = Number(l.prompt_tokens || 0) + Number(l.completion_tokens || 0) + Number(l.embedding_tokens || 0);
                const costVnd = Number(l.estimated_cost_vnd || 0);
                return `
                <tr style="border-bottom:1px solid #F1F5F9;vertical-align:top;">
                  <td style="padding:8px 10px;color:#64748B;white-space:nowrap;font-variant-numeric:tabular-nums;">${esc(String(l.created_at || '').slice(0, 19).replace('T', ' '))}</td>
                  <td style="padding:8px 10px;white-space:nowrap;">
                    <div style="font-weight:700;color:#0F172A;">${esc(l.full_name || `User #${l.user_id}`)}</div>
                    <div style="font-size:11px;color:#64748B;">${esc(l.employee_code || '—')} · ${esc(l.department || '—')}</div>
                  </td>
                  <td style="padding:8px 10px;color:#0F172A;max-width:240px;word-break:break-word;">${esc(String(l.query_text || '').slice(0, 260))}</td>
                  <td style="padding:8px 10px;color:#334155;max-width:300px;word-break:break-word;">${esc(String(l.response_text || '').slice(0, 260))}${String(l.response_text || '').length > 260 ? '…' : ''}</td>
                  <td style="padding:8px 10px;white-space:nowrap;">
                    <div style="margin-bottom:5px;">${renderRetrievalBadge(l)}</div>
                    <div style="display:inline-flex;gap:4px;">
                      <button type="button" class="btn-rag-verdict" data-id="${esc(l.id)}" data-verdict="relevant" style="height:22px;padding:0 7px;border-radius:6px;border:1px solid ${verdict === 'relevant' ? '#10B981' : '#E2E8F0'};background:${verdict === 'relevant' ? '#ECFDF5' : '#fff'};color:${verdict === 'relevant' ? '#047857' : '#475569'};font-size:11px;font-weight:600;cursor:pointer;">Đúng</button>
                      <button type="button" class="btn-rag-verdict" data-id="${esc(l.id)}" data-verdict="irrelevant" style="height:22px;padding:0 7px;border-radius:6px;border:1px solid ${verdict === 'irrelevant' ? '#EF4444' : '#E2E8F0'};background:${verdict === 'irrelevant' ? '#FEF2F2' : '#fff'};color:${verdict === 'irrelevant' ? '#DC2626' : '#475569'};font-size:11px;font-weight:600;cursor:pointer;">Sai</button>
                    </div>
                  </td>
                  <td style="padding:8px 10px;white-space:nowrap;color:#64748B;font-size:11.5px;font-variant-numeric:tabular-nums;">
                    <div><strong>${esc(l.provider || '—')}</strong> · ${esc(String(l.model_name || '').slice(0, 22))}</div>
                    <div>${totalTok.toLocaleString('vi-VN')} tok · <strong>${costVnd.toLocaleString('vi-VN')} đ</strong></div>
                    <div style="font-size:10.5px;color:#94A3B8;">RAG ${Number(l.retrieval_latency_ms || 0)}ms · TTFT ${Number(l.ttft_ms || 0)}ms · Total ${Number(l.total_latency_ms || 0)}ms</div>
                  </td>
                </tr>
              `;
              }).join('')}
            </tbody>
          </table>
          <div style="position:sticky;bottom:0;z-index:5;background:#fff;border-top:1px solid #E2E8F0;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 4px;margin-top:6px;font-size:12px;color:#64748B;">
            <span>Tổng <strong>${total}</strong> lượt chat · Trang <strong>${chatPage}/${totalPages}</strong></span>
            <div style="display:flex;gap:6px;">
              <button type="button" id="rag-chat-prev" class="btn-secondary btn-sm" style="height:28px;" ${chatPage <= 1 ? 'disabled' : ''}>← Trước</button>
              <button type="button" id="rag-chat-next" class="btn-secondary btn-sm" style="height:28px;" ${chatPage >= totalPages ? 'disabled' : ''}>Sau →</button>
            </div>
          </div>
        `;
        chatLogsWrap.querySelectorAll('.btn-rag-verdict').forEach(btn => {
          btn.addEventListener('click', async () => {
            const id = btn.dataset.id;
            const verdict = btn.dataset.verdict;
            try {
              await api.patch(`/api/ai/admin/chat-logs/${encodeURIComponent(id)}/retrieval-verdict`, { verdict });
              toast(verdict === 'relevant' ? 'Đã đánh dấu: Tài liệu RAG đúng' : 'Đã đánh dấu: Tài liệu RAG sai', 'success');
              loadAdminChatLogs();
            } catch (err) {
              toast(err?.message || 'Lỗi lưu đánh giá tài liệu', 'error');
            }
          });
        });
        chatLogsWrap.querySelector('#rag-chat-prev')?.addEventListener('click', () => { if (chatPage > 1) { chatPage -= 1; loadAdminChatLogs(); } });
        chatLogsWrap.querySelector('#rag-chat-next')?.addEventListener('click', () => { if (chatPage < totalPages) { chatPage += 1; loadAdminChatLogs(); } });
      } catch (err) {
        chatLogsWrap.innerHTML = `<div style="font-size:12.5px;color:#DC2626;padding:8px 0;">${esc(err?.message || 'Không thể tải lịch sử chat AI')}</div>`;
      }
    };
    loadAdminChatLogs();
    chatRangeEl?.addEventListener('change', () => { chatPage = 1; loadAdminChatLogs(); });
    el.querySelector('#btn-rag-chat-reload')?.addEventListener('click', () => { chatPage = 1; loadAdminChatLogs(); });
    chatSearchEl?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { chatPage = 1; loadAdminChatLogs(); } });

    el.querySelector('#rag-add-doc-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const titleEl = el.querySelector('#rag-doc-title');
      const typeEl = el.querySelector('#rag-doc-type');
      const title = String(titleEl?.value || '').trim();
      if (!title) return;
      docs.unshift({ id: `doc-${Date.now()}`, title, type: String(typeEl?.value || 'PDF'), enabled: true });
      saveDocs();
      if (titleEl) titleEl.value = '';
      toast(`Đã thêm "${title}" vào nguồn RAG`, 'success');
      renderDocs();
    });

    el.querySelector('#btn-rag-toggle-filter')?.addEventListener('click', () => {
      onlyActive = !onlyActive;
      renderTree();
    });

    el.querySelectorAll('.rag-node').forEach(btn => {
      btn.addEventListener('click', () => {
        const found = allItems.find(i => i.id === btn.dataset.nodeId);
        if (found) {
          selectedItem = found;
          renderTree();
        }
      });
    });
  }

  renderTree();
}

export const renderRagControl = render;
