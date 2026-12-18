// ════════════════════════════════════════════════════════════════════════════
//  Split-Screen Candidate Detail Drawer (85% Width) + Anti-Misclick Email Popup
// ════════════════════════════════════════════════════════════════════════════
import { api } from '../api.js?v=20261209-recruitment-v1';
import { esc, toast, fmtDate, openModal, closeModal } from '../utils.js?v=20261209-recruitment-v1';
import { icon } from '../icons.js';
import { renderPdfToCanvasPages, runTesseractOcr, matchEvidenceToOcrLines } from '../utils/cv-ocr.js?v=20261218-ocr-v1';

const DRAWER_ID = 'nv-recruit-drawer-root';
const CONFIRM_ID = 'nv-recruit-confirm-root';

const STAGES = [
  { key: 'received',   label: 'Mới tiếp nhận',   color: '#64748B', bg: '#F1F5F9' },
  { key: 'interview1', label: 'Phỏng vấn',       color: '#F59E0B', bg: '#FEF3C7' },
  { key: 'offer',      label: 'Đề xuất (Offer)', color: '#8B5CF6', bg: '#EDE9FE' },
  { key: 'rejected',   label: 'Từ chối',         color: '#EF4444', bg: '#FEE2E2' },
];

function normalizeStageKey(key) {
  if (key === 'screening') return 'received';
  if (key === 'interview2') return 'interview1';
  if (key === 'hired') return 'offer';
  return STAGES.some(s => s.key === key) ? key : 'received';
}

function stageMeta(key) {
  if (key === 'hired') return { key: 'hired', label: 'Đã tuyển', color: '#10B981', bg: '#D1FAE5' };
  const norm = normalizeStageKey(key);
  return STAGES.find(s => s.key === norm) || STAGES[0];
}

function toEmbedUrl(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  const driveMatch = s.match(/drive\.google\.com\/file\/d\/([^/]+)/i);
  if (driveMatch) return `https://drive.google.com/file/d/${driveMatch[1]}/preview`;
  return s;
}

function cleanZaloPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('84')) return '0' + digits.slice(2);
  return digits;
}

function renderSpiderRadarSvg(axisItems, overallScore) {
  const cx = 140;
  const cy = 128;
  const maxR = 82;
  const n = axisItems.length || 8;
  const levels = [25, 50, 75, 100];
  const pt = (idx, pct) => {
    const angle = (-Math.PI / 2) + (idx * 2 * Math.PI) / n;
    const r = (maxR * Math.max(0, Math.min(100, Number(pct || 0)))) / 100;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };
  const gridPolys = levels.map(lv => {
    const pts = axisItems.map((_, i) => pt(i, lv).map(v => v.toFixed(1)).join(',')).join(' ');
    return `<polygon points="${pts}" fill="none" stroke="#E2E8F0" stroke-width="1"/>`;
  }).join('');
  const spokes = axisItems.map((_, i) => {
    const [x, y] = pt(i, 100);
    return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#E2E8F0" stroke-width="1"/>`;
  }).join('');
  const dataPts = axisItems.map((it, i) => pt(i, it.score).map(v => v.toFixed(1)).join(',')).join(' ');
  const dots = axisItems.map((it, i) => {
    const [x, y] = pt(i, it.score);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="#EE4D2D" stroke="#FFFFFF" stroke-width="1.5"/>`;
  }).join('');
  const labels = axisItems.map((it, i) => {
    const [x, y] = pt(i, 124);
    const anchor = x < cx - 12 ? 'end' : x > cx + 12 ? 'start' : 'middle';
    return `<text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="${anchor}" font-size="10" font-weight="600" fill="#475569">${esc(it.label)}</text>`;
  }).join('');
  const sc = overallScore !== null && overallScore !== undefined ? `${overallScore}%` : '—';
  return `
    <svg viewBox="0 0 280 256" style="width:100%;max-width:270px;height:auto;display:block;margin:0 auto;" aria-label="Biểu đồ năng lực AI 8 trục">
      ${gridPolys}
      ${spokes}
      <polygon points="${dataPts}" fill="rgba(238,77,45,0.18)" stroke="#EE4D2D" stroke-width="2" stroke-linejoin="round"/>
      ${dots}
      ${labels}
      <circle cx="${cx}" cy="${cy}" r="20" fill="#FFFFFF" stroke="#FED7CC" stroke-width="1.5"/>
      <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12" font-weight="800" fill="#EE4D2D">${sc}</text>
    </svg>
  `;
}

export function closeCandidateDrawer() {
  document.getElementById(DRAWER_ID)?.remove();
  document.getElementById(CONFIRM_ID)?.remove();
}

export async function openCandidateDrawer(candSummary, me, canManageAll, onUpdated, { initialRightTab = 'flow' } = {}) {
  closeCandidateDrawer();

  const root = document.createElement('div');
  root.id = DRAWER_ID;
  root.innerHTML = `
    <style>
      #${DRAWER_ID} { position:fixed; inset:0; z-index:10050; display:flex; justify-content:flex-end; background:rgba(15,23,42,0.48); backdrop-filter:blur(2px); }
      .nv-drawer-panel { width:min(85vw, 1280px); max-width:100vw; height:100vh; background:#FFFFFF; display:flex; flex-direction:column; box-shadow:-12px 0 40px rgba(15,23,42,0.2); animation:nvDrawerIn 0.18s ease-out; box-sizing:border-box; overflow:hidden; }
      .nv-drawer-panel *, .nv-drawer-panel *::before, .nv-drawer-panel *::after { box-sizing:border-box; }
      @keyframes nvDrawerIn { from { transform:translateX(36px); opacity:0.6; } to { transform:translateX(0); opacity:1; } }
      .nv-drawer-head { padding:14px 20px; border-bottom:1px solid #E2E8F0; background:#FFFFFF; flex-shrink:0; display:flex; flex-direction:column; gap:10px; }
      .nv-drawer-split { flex:1; min-height:0; display:grid; grid-template-columns:58% 42%; overflow:hidden; }
      .nv-drawer-left { border-right:1px solid #E2E8F0; display:flex; flex-direction:column; min-height:0; min-width:0; background:#F8FAFC; }
      .nv-drawer-right { display:flex; flex-direction:column; min-height:0; min-width:0; background:#FFFFFF; }
      .nv-cv-stage { position:relative; width:100%; border-radius:10px; border:1px solid #E2E8F0; background:#FFFFFF; overflow:hidden; }
      .nv-cv-stage img { display:block; width:100%; height:auto; }
      .nv-cv-pages-stage { display:flex; flex-direction:column; gap:12px; width:100%; }
      .nv-cv-page { position:relative; width:100%; border-radius:10px; border:1px solid #E2E8F0; background:#FFFFFF; overflow:hidden; box-shadow:0 1px 3px rgba(15,23,42,0.06); }
      .nv-cv-page canvas, .nv-cv-page img { display:block; width:100%; height:auto; }
      .nv-ev-box { position:absolute; border:2px solid; border-radius:4px; cursor:pointer; transition:all 0.15s ease; }
      .nv-ev-box.match { border-color:#10B981; background:rgba(16,185,129,0.14); }
      .nv-ev-box.warning { border-color:#F59E0B; background:rgba(245,158,11,0.16); }
      .nv-ev-box.gap { border-color:#EF4444; background:rgba(239,68,68,0.14); }
      .nv-ev-box.active { z-index:10; box-shadow:0 0 0 3px rgba(238,77,45,0.35); border-width:2.5px; }
      .nv-ev-num { position:absolute; top:-10px; left:-2px; width:18px; height:18px; border-radius:999px; color:#fff; font-size:10px; font-weight:700; display:flex; align-items:center; justify-content:center; box-shadow:0 1px 3px rgba(0,0,0,0.2); }
      .nv-ev-box.match .nv-ev-num { background:#10B981; }
      .nv-ev-box.warning .nv-ev-num { background:#F59E0B; }
      .nv-ev-box.gap .nv-ev-num { background:#EF4444; }
      .nv-ev-card { padding:10px 12px; border-radius:10px; border:1px solid #E2E8F0; background:#FFFFFF; cursor:pointer; transition:all 0.15s ease; }
      .nv-ev-card:hover, .nv-ev-card.active { border-color:#EE4D2D; background:#FFF8F6; box-shadow:0 2px 8px rgba(238,77,45,0.1); }
      .nv-drawer-tabs { display:flex; gap:4px; padding:10px 16px 0; border-bottom:1px solid #E2E8F0; background:#FFFFFF; flex-shrink:0; overflow-x:auto; }
      .nv-drawer-tab { border:none; background:transparent; padding:8px 12px; font-size:12.5px; font-weight:600; color:#64748B; border-bottom:2px solid transparent; cursor:pointer; display:inline-flex; align-items:center; gap:6px; white-space:nowrap; }
      .nv-drawer-tab.active { color:#EE4D2D; border-bottom-color:#EE4D2D; }
      .nv-drawer-scroll { flex:1; min-height:0; overflow-y:auto; overflow-x:hidden; padding:16px 18px; }
      .nv-drawer-grid-2 { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
      .nv-cv-iframe { width:100%; flex:1; min-height:540px; border:1px solid #CBD5E1; border-radius:10px; background:#FFFFFF; }
      @media (max-width: 960px) {
        .nv-drawer-panel { width:100vw; max-width:100vw; overflow-y:auto; overflow-x:hidden; }
        .nv-drawer-head { padding:12px 14px; }
        .nv-drawer-split { display:flex; flex-direction:column; overflow:visible; flex:none; }
        .nv-drawer-left { border-right:none; border-bottom:1px solid #E2E8F0; flex:none; min-height:0; }
        .nv-drawer-right { flex:none; min-height:0; }
        .nv-drawer-scroll { overflow:visible; padding:12px 14px; }
        .nv-cv-iframe { display:none; }
        .nv-drawer-grid-2 { grid-template-columns:1fr; }
      }
    </style>
    <div class="nv-drawer-panel" role="dialog" aria-modal="true">
      <div style="padding:32px;text-align:center;color:#64748B;font-size:13.5px;">Đang tải hồ sơ chi tiết...</div>
    </div>
  `;
  document.body.appendChild(root);

  root.addEventListener('click', (e) => {
    if (e.target === root) closeCandidateDrawer();
  });
  const onEsc = (e) => {
    if (e.key === 'Escape') {
      closeCandidateDrawer();
      window.removeEventListener('keydown', onEsc);
    }
  };
  window.addEventListener('keydown', onEsc);

  let detail = null;
  try {
    detail = await api.getCandidateDetail(candSummary.id);
  } catch (err) {
    toast(err.message || 'Không thể tải chi tiết ứng viên', 'error');
    closeCandidateDrawer();
    return;
  }

  let cand = detail.candidate || candSummary;
  const duplicates = detail.duplicates || [];
  let emailLogs = detail.email_logs || [];
  const interviewers = detail.interviewers || [];

  let leftTab = 'cv';
  let rightTab = ['flow', 'ai', 'logs'].includes(initialRightTab) ? initialRightTab : 'flow';
  let draftStage = normalizeStageKey(cand.stage);
  let showDupBox = false;
  let cachedPdfPages = null;
  let cachedOcrLines = [];
  let cachedOcrText = '';

  const panel = root.querySelector('.nv-drawer-panel');

  function renderDrawer() {
    const appCode = cand.application_code || `APP-${cand.id}`;
    const zaloPhone = cleanZaloPhone(cand.phone);
    const canOnboard = cand.stage === 'offer' || cand.stage === 'hired' || draftStage === 'offer';
    const isInterviewFlow = draftStage === 'interview1';
    const isOfferFlow = draftStage === 'offer';
    const isRejectedFlow = draftStage === 'rejected';
    const isReceivedFlow = draftStage === 'received';
    const sendsEmailForStage = isInterviewFlow || isOfferFlow || isRejectedFlow;
    const cvEmbed = cand.cv_storage_key
      ? `/api/candidates/${cand.id}/cv`
      : toEmbedUrl(cand.cv_url);
    const isImageCv = Boolean(
      cvEmbed && (
        String(cand.cv_content_type || '').toLowerCase().startsWith('image/') ||
        /\.(png|jpg|jpeg|webp)(\?|$)/i.test(String(cand.cv_original_filename || cand.cv_url || ''))
      )
    );
    let parsedCriteria = null;
    try {
      parsedCriteria = cand.ai_criteria || (cand.ai_criteria_json ? JSON.parse(cand.ai_criteria_json) : null);
    } catch (_) { parsedCriteria = null; }
    const rawEv = Array.isArray(parsedCriteria?.evidence_highlights) ? parsedCriteria.evidence_highlights : [];
    const aiHasScore = cand.ai_fit_score !== null && cand.ai_fit_score !== undefined && cand.ai_fit_score !== '';
    const aiScore = aiHasScore ? Math.max(0, Math.min(100, Math.round(Number(cand.ai_fit_score)))) : null;
    const aiSkills = String(cand.ai_skills || '').split(',').map(s => s.trim()).filter(s => s && !/^kỹ năng (đáp ứng|còn thiếu)\s*\d+$/i.test(s));
    const missingSkills = Array.isArray(parsedCriteria?.missing_skills)
      ? parsedCriteria.missing_skills.map(s => String(s || '').trim()).filter(s => s && !/^kỹ năng (đáp ứng|còn thiếu)\s*\d+$/i.test(s))
      : [];
    const evidenceHighlights = rawEv.length ? rawEv : (aiHasScore ? [
      {
        id: 'ev-1',
        criterion: 'Hồ sơ & Vị trí',
        sentiment: aiScore >= 70 ? 'match' : aiScore >= 50 ? 'warning' : 'gap',
        quote: `${cand.name || 'Ứng viên'} — Ứng tuyển ${cand.position || 'Vị trí tuyển dụng'}`,
        note: cand.ai_summary || `AI đánh giá độ phù hợp tổng thể đạt ${aiScore}/100.`,
        bbox: [100, 120, 235, 880],
      },
      ...(aiSkills.length ? [{
        id: 'ev-2',
        criterion: 'Kỹ năng khớp JD',
        sentiment: 'match',
        quote: `Kỹ năng nổi bật: ${aiSkills.slice(0, 5).join(', ')}`,
        note: 'Các từ khóa kỹ năng khớp trực tiếp với yêu cầu chuyên môn của vị trí.',
        bbox: [270, 120, 440, 880],
      }] : []),
      {
        id: `ev-${aiSkills.length ? 3 : 2}`,
        criterion: 'Kinh nghiệm & Thực chiến',
        sentiment: cand.has_relevant_experience === 1 ? 'match' : (cand.has_relevant_experience === 0 ? 'gap' : 'warning'),
        quote: `Kinh nghiệm: ${cand.experience_years || 'Chưa khai báo rõ'}`,
        note: cand.has_relevant_experience === 1
          ? 'Có kinh nghiệm thực tế liên quan, đủ nền tảng phỏng vấn chuyên sâu.'
          : 'Cần HCNS xác minh thêm dự án thực tế / thời gian làm việc đúng vai trò.',
        bbox: [470, 120, 675, 880],
      },
      ...(missingSkills.length ? [{
        id: `ev-${aiSkills.length ? 4 : 3}`,
        criterion: 'Khoảng trống kỹ năng',
        sentiment: 'gap',
        quote: `Còn thiếu so với JD: ${missingSkills.slice(0, 5).join(', ')}`,
        note: 'Điểm trừ trong bảng tiêu chí — nên kiểm tra thêm khi phỏng vấn.',
        bbox: [705, 120, 855, 880],
      }] : []),
    ] : []);
    const portfolioList = String(cand.portfolio_links || '')
      .split(/[\n,]+/)
      .map(s => s.trim())
      .filter(Boolean);

    panel.innerHTML = `
      <!-- FIXED HEADER -->
      <div class="nv-drawer-head">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
          <div style="min-width:0;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:17px;color:#0F172A;">${esc(cand.name)}</strong>
              <span style="padding:2px 8px;border-radius:6px;background:#FFF3F0;color:#EE4D2D;font-size:12px;font-weight:700;font-variant-numeric:tabular-nums;">${esc(appCode)}</span>
              ${duplicates.length ? `
                <button type="button" id="nv-btn-dup" style="border:1px solid #F59E0B;background:#FEF3C7;color:#92400E;padding:2px 8px;border-radius:999px;font-size:11.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:4px;">
                  ${icon('triangleAlert', 'xs')} <span>Trùng SĐT/Email: ${duplicates.length} hồ sơ cũ</span>
                </button>
              ` : ''}
            </div>
            <div style="font-size:13px;color:#475569;margin-top:4px;">
              Vị trí: <strong>${esc(cand.position || '—')}</strong> · <span>${esc(cand.department || '—')}</span> · Nguồn: <strong>${esc(cand.source || 'Trang tuyển dụng NetViet')}</strong>
            </div>
          </div>
          <button type="button" id="nv-drawer-close" class="btn-secondary btn-sm" style="padding:6px 8px;" title="Đóng (Esc)">${icon('x', 'sm')}</button>
        </div>

        ${showDupBox && duplicates.length ? `
          <div style="padding:10px 12px;border-radius:10px;background:#FFFBEB;border:1px solid #FDE68A;font-size:12.5px;color:#78350F;">
            <div style="font-weight:700;margin-bottom:6px;">Lịch sử ứng tuyển trùng khớp (${duplicates.length} hồ sơ):</div>
            <div style="display:flex;flex-direction:column;gap:5px;">
              ${duplicates.map(d => {
                const sm = stageMeta(d.stage);
                return `<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:5px 8px;background:#FFFFFF;border-radius:6px;border:1px solid #FEF3C7;">
                  <span><strong>${esc(d.application_code || '#' + d.id)}</strong> — ${esc(d.position || '—')} (${fmtDate(d.apply_date)})</span>
                  <span style="padding:1px 7px;border-radius:999px;background:${sm.bg};color:${sm.color};font-weight:700;font-size:11px;">${esc(sm.label)}</span>
                </div>`;
              }).join('')}
            </div>
          </div>
        ` : ''}

        ${(zaloPhone || cand.phone || cand.email) ? `
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${zaloPhone ? `<a href="https://zalo.me/${encodeURIComponent(zaloPhone)}" target="_blank" rel="noopener" class="btn-secondary btn-sm" style="text-decoration:none;display:inline-flex;align-items:center;gap:5px;">${icon('messageSquare', 'xs')} <span>Mở Zalo</span></a>` : ''}
            ${cand.phone ? `<a href="tel:${encodeURIComponent(cand.phone)}" class="btn-secondary btn-sm" style="text-decoration:none;display:inline-flex;align-items:center;gap:5px;font-variant-numeric:tabular-nums;">${icon('smartPhone', 'xs')} <span>${esc(cand.phone)}</span></a>` : ''}
            ${cand.email ? `<span style="font-size:12.5px;color:#475569;display:inline-flex;align-items:center;gap:5px;">${icon('mail', 'xs')} ${esc(cand.email)}</span>` : ''}
          </div>
        ` : ''}
      </div>

      <!-- SPLIT-SCREEN BODY (58% LEFT / 42% RIGHT) -->
      <div class="nv-drawer-split">
        <!-- LEFT COLUMN: CV PDF & PORTFOLIO -->
        <div class="nv-drawer-left">
          <div class="nv-drawer-tabs">
            <button type="button" class="nv-drawer-tab ${leftTab === 'cv' ? 'active' : ''}" data-left-tab="cv">${icon('fileText', 'xs')} <span>File CV (PDF)</span></button>
            <button type="button" class="nv-drawer-tab ${leftTab === 'portfolio' ? 'active' : ''}" data-left-tab="portfolio">${icon('link2', 'xs')} <span>Portfolio / Bài test</span></button>
          </div>
          <div class="nv-drawer-scroll" style="display:flex;flex-direction:column;gap:12px;">
            ${leftTab === 'cv' ? `
              ${cvEmbed ? `
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  <span id="nv-cv-ocr-status" style="font-size:12px;color:#64748B;">${evidenceHighlights.length ? `CV + ${evidenceHighlights.length} vùng highlight AI (cuộn mượt dính chặt dòng)` : 'Xem trực tiếp tài liệu CV ứng viên'}</span>
                  <a href="${esc(cand.cv_storage_key ? `/api/candidates/${cand.id}/cv?disposition=attachment` : cand.cv_url)}" target="_blank" rel="noopener" class="btn-secondary btn-sm" style="text-decoration:none;display:inline-flex;align-items:center;gap:4px;">${icon('externalLink', 'xs')} <span>Mở tab mới / Tải về</span></a>
                </div>
                <div id="nv-cv-pages-stage" class="nv-cv-pages-stage">
                  ${isImageCv ? `
                    <div class="nv-cv-page" data-page="1">
                      <img id="nv-cv-img-el" src="${esc(cvEmbed)}" alt="CV ${esc(cand.name)}" crossorigin="anonymous" />
                    </div>
                  ` : `
                    <div style="padding:28px;text-align:center;color:#64748B;font-size:12.5px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;">
                      Đang dựng trang PDF bằng PDF.js để ghim highlight cố định khi cuộn...
                    </div>
                  `}
                </div>
              ` : `
                <div style="padding:36px 20px;text-align:center;background:#FFFFFF;border:1px dashed #CBD5E1;border-radius:12px;color:#64748B;">
                  <div style="margin-bottom:8px;">${icon('fileText', 'lg')}</div>
                  <div style="font-weight:700;color:#334155;margin-bottom:4px;">Chưa có tệp CV hoặc Link PDF</div>
                  <div style="font-size:12.5px;">Ứng viên này chưa đính kèm file CV. Bạn có thể bổ sung Link CV / Portfolio ở tab bên cạnh.</div>
                </div>
              `}
            ` : `
              <form id="nv-portfolio-form" style="display:flex;flex-direction:column;gap:12px;">
                <div>
                  <label class="field-label">Link CV chính (PDF / Google Drive)</label>
                  <input id="nv-pf-cv" class="input" type="url" value="${esc(cand.cv_url || '')}" placeholder="https://drive.google.com/file/d/..." style="width:100%;"/>
                </div>
                <div>
                  <label class="field-label">Danh sách Link Portfolio / Video / Case Study (mỗi dòng 1 link)</label>
                  <textarea id="nv-pf-links" class="input" rows="4" placeholder="https://behance.net/...\nhttps://tiktok.com/..." style="width:100%;">${esc(cand.portfolio_links || '')}</textarea>
                </div>
                ${portfolioList.length ? `
                  <div style="display:flex;flex-direction:column;gap:6px;">
                    <div style="font-size:12px;font-weight:700;color:#334155;">Mở nhanh Portfolio:</div>
                    ${portfolioList.map((lk, idx) => `
                      <a href="${esc(lk)}" target="_blank" rel="noopener" style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;text-decoration:none;color:#0F172A;font-size:12.5px;">
                        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${idx + 1}. ${esc(lk)}</span>
                        <span style="color:#EE4D2D;font-weight:600;flex-shrink:0;margin-left:8px;">Mở &rarr;</span>
                      </a>
                    `).join('')}
                  </div>
                ` : ''}
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                  <div>
                    <label class="field-label">Trạng thái bài test</label>
                    <select id="nv-pf-test-status" class="input" style="width:100%;">
                      ${['', 'Chưa giao', 'Đã giao', 'Đã nộp', 'Đạt', 'Chưa đạt'].map(st => `<option value="${esc(st)}" ${(cand.test_status || '') === st ? 'selected' : ''}>${st || '— Chọn trạng thái —'}</option>`).join('')}
                    </select>
                  </div>
                  <div>
                    <label class="field-label">Link bài test ứng viên nộp</label>
                    <input id="nv-pf-test-url" class="input" type="url" value="${esc(cand.test_url || '')}" placeholder="https://..." style="width:100%;"/>
                  </div>
                </div>
                <div style="display:flex;justify-content:flex-end;">
                  <button type="submit" class="btn-primary btn-sm">Lưu Portfolio &amp; Bài test</button>
                </div>
              </form>
            `}
          </div>
        </div>

        <!-- RIGHT COLUMN: STAGE-DRIVEN FLOW / EMAIL LOGS -->
        <div class="nv-drawer-right">
          <div class="nv-drawer-tabs">
            <button type="button" class="nv-drawer-tab ${rightTab === 'flow' ? 'active' : ''}" data-right-tab="flow">${icon('clipboardCheck', 'xs')} <span>Xử lý</span></button>
            <button type="button" class="nv-drawer-tab ${rightTab === 'ai' ? 'active' : ''}" data-right-tab="ai">${icon('sparkles', 'xs')} <span>Đánh giá AI ${aiScore !== null ? `(${aiScore}%)` : ''}</span></button>
            <button type="button" class="nv-drawer-tab ${rightTab === 'logs' ? 'active' : ''}" data-right-tab="logs">${icon('mail', 'xs')} <span>Email (${emailLogs.length})</span></button>
          </div>
          <div class="nv-drawer-scroll">
            ${rightTab === 'flow' ? `
              <form id="nv-flow-form" style="display:flex;flex-direction:column;gap:14px;">
                <!-- Stage Stepper Indicator (4 Clear Stages) + Nhận việc -->
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${STAGES.map(s => {
                      const active = draftStage === s.key;
                      return `<button type="button" class="nv-stage-pill" data-stage="${s.key}" style="padding:5px 11px;border-radius:999px;font-size:12px;font-weight:700;cursor:pointer;border:1.5px solid ${active ? s.color : '#E2E8F0'};background:${active ? s.bg : '#FFFFFF'};color:${active ? s.color : '#64748B'};transition:all 0.15s;">${esc(s.label)}</button>`;
                    }).join('')}
                  </div>
                  ${canManageAll ? `
                    <button type="button" id="nv-btn-onboard" class="${canOnboard ? 'btn-primary' : 'btn-secondary'} btn-sm" style="display:inline-flex;align-items:center;gap:5px;${canOnboard ? 'background:#10B981;border-color:#10B981;' : 'opacity:0.55;'}" ${!canOnboard ? 'disabled title="Chuyển trạng thái sang Đề xuất (Offer) để tạo tài khoản Nhận việc"' : ''}>
                      ${icon('userPlus', 'xs')} <span>Nhận việc</span>
                    </button>
                  ` : ''}
                </div>

                ${isReceivedFlow ? `
                  <!-- FLOW 1: MỚI TIẾP NHẬN -->
                  ${cand.ai_summary ? `
                    <div style="padding:12px;border-radius:10px;background:#FFF8F6;border:1px solid #FED7CC;font-size:12.5px;color:#334155;">
                      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                        <span style="font-weight:700;color:#C8361A;display:inline-flex;align-items:center;gap:5px;">${icon('brain', 'xs')} Tóm tắt AI Scan CV</span>
                        ${cand.ai_fit_score !== null && cand.ai_fit_score !== undefined ? `<span style="padding:2px 8px;border-radius:999px;background:#EE4D2D;color:#FFFFFF;font-size:11px;font-weight:700;">Fit ${cand.ai_fit_score}/100</span>` : ''}
                      </div>
                      <div style="white-space:pre-line;line-height:1.55;">${esc(cand.ai_summary)}</div>
                    </div>
                  ` : ''}
                  <div class="nv-drawer-grid-2" style="padding:12px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;font-size:12.5px;">
                    <div><span style="color:#64748B;">Kinh nghiệm:</span><br/><strong>${esc(cand.experience_years || 'Chưa rõ')}</strong></div>
                    <div><span style="color:#64748B;">Lương mong muốn:</span><br/><strong>${esc(cand.expected_salary || 'Thỏa thuận')}</strong></div>
                    <div><span style="color:#64748B;">Ngày nộp hồ sơ:</span><br/><strong style="font-variant-numeric:tabular-nums;">${cand.apply_date ? fmtDate(cand.apply_date) : '—'}</strong></div>
                    <div><span style="color:#64748B;">Bài test:</span><br/><strong>${esc(cand.test_status || 'Chưa giao')}</strong> ${cand.test_url ? `<a href="${esc(cand.test_url)}" target="_blank" rel="noopener" style="color:#EE4D2D;margin-left:4px;">Xem</a>` : ''}</div>
                  </div>
                  <div style="padding:12px;border-radius:10px;background:#FFFFFF;border:1px solid #E2E8F0;display:flex;flex-direction:column;gap:10px;">
                    <div style="font-size:12px;font-weight:700;color:#0F172A;text-transform:uppercase;">Đánh giá sơ bộ của Leader / HCNS</div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                      ${[
                        { v: 'pass', label: 'Đạt', color: '#047857', bg: '#ECFDF5' },
                        { v: 'consider', label: 'Cân nhắc', color: '#B45309', bg: '#FFFBEB' },
                        { v: 'reject', label: 'Loại', color: '#B91C1C', bg: '#FEF2F2' },
                      ].map(opt => `
                        <label style="display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:8px;border:1px solid #E2E8F0;background:${cand.leader_verdict === opt.v ? opt.bg : '#FFFFFF'};color:${cand.leader_verdict === opt.v ? opt.color : '#334155'};font-size:12.5px;font-weight:600;cursor:pointer;">
                          <input type="radio" name="nv-verdict" value="${opt.v}" ${cand.leader_verdict === opt.v ? 'checked' : ''}/> ${opt.label}
                        </label>
                      `).join('')}
                    </div>
                    <div>
                      <label class="field-label">Lương đề xuất của Leader</label>
                      <input id="nv-eval-salary" class="input" value="${esc(cand.leader_proposed_salary || '')}" placeholder="VD: 18.000.000 VNĐ (Gross)" style="width:100%;"/>
                    </div>
                  </div>
                ` : isInterviewFlow ? `
                  <!-- FLOW 2: PHỎNG VẤN -->
                  <div style="padding:12px;border-radius:10px;background:#FFF7F5;border:1px solid #FED7AA;display:flex;flex-direction:column;gap:10px;">
                    <div style="font-size:12.5px;font-weight:700;color:#C2410C;">Box Lịch hẹn phỏng vấn (tự điền vào Thư mời phỏng vấn)</div>
                    <div>
                      <label class="field-label">Ngày giờ phỏng vấn <span style="color:#DC2626;">*</span></label>
                      <input id="nv-sch-at" type="datetime-local" class="input" value="${esc(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(cand.interview_at || '') ? cand.interview_at.slice(0, 16) : '')}" style="width:100%;"/>
                      ${cand.interview_at && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(cand.interview_at) ? `<div style="font-size:11px;color:#64748B;margin-top:3px;">Lịch cũ: ${esc(cand.interview_at)}</div>` : ''}
                    </div>
                    <div class="nv-drawer-grid-2">
                      <div>
                        <label class="field-label">Hình thức phỏng vấn</label>
                        <select id="nv-sch-mode" class="input" style="width:100%;">
                          <option value="google_meet" ${(cand.interview_mode || 'google_meet') === 'google_meet' || cand.interview_mode === 'online' ? 'selected' : ''}>Online — Google Meet</option>
                          <option value="zoom" ${cand.interview_mode === 'zoom' ? 'selected' : ''}>Online — Zoom</option>
                          <option value="offline" ${cand.interview_mode === 'offline' ? 'selected' : ''}>Offline — Tại văn phòng</option>
                        </select>
                      </div>
                      <div>
                        <label class="field-label">Người phỏng vấn</label>
                        <select id="nv-sch-interviewer" class="input" style="width:100%;">
                          <option value="">— Chọn Leader / HCNS —</option>
                          ${interviewers.map(u => `<option value="${esc(u.email || u.id)}" ${String(cand.interviewer_ids || '') === String(u.email || u.id) ? 'selected' : ''}>${esc(u.full_name)} (${esc(u.department || u.role)})</option>`).join('')}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label class="field-label">Địa điểm / Link Google Meet hoặc Zoom</label>
                      <input id="nv-sch-loc" class="input" value="${esc(cand.interview_location || '')}" placeholder="VD: https://meet.google.com/... hoặc Văn phòng HCM" style="width:100%;"/>
                    </div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                      <button type="button" id="nv-btn-open-meet" class="btn-secondary btn-sm" style="font-size:11.5px;padding:4px 9px;">+ Tạo lịch Google Meet</button>
                      <button type="button" id="nv-btn-open-zoom" class="btn-secondary btn-sm" style="font-size:11.5px;padding:4px 9px;">+ Tạo phòng Zoom</button>
                    </div>
                  </div>
                ` : isOfferFlow ? `
                  <!-- FLOW 3: ĐỀ XUẤT (OFFER) -->
                  <div style="padding:12px;border-radius:10px;background:#F0FDF4;border:1px solid #BBF7D0;display:flex;flex-direction:column;gap:10px;">
                    <div style="font-size:12.5px;font-weight:700;color:#166534;">Box Thư mời nhận việc (Tự xuất file PDF tiếng Việt chuẩn BLLĐ 2019)</div>
                    <div class="nv-drawer-grid-2">
                      <div>
                        <label class="field-label">Lương thử việc (≥ 85%)</label>
                        <input id="nv-off-prob-sal" class="input" value="${esc(cand.offer_probation_salary || '')}" placeholder="VD: 15.300.000 VNĐ (85%)" style="width:100%;"/>
                      </div>
                      <div>
                        <label class="field-label">Lương chính thức (Gross)</label>
                        <input id="nv-off-sal" class="input" value="${esc(cand.offer_salary || cand.leader_proposed_salary || '')}" placeholder="VD: 18.000.000 VNĐ" style="width:100%;"/>
                      </div>
                      <div>
                        <label class="field-label">Ngày nhận việc dự kiến</label>
                        <input id="nv-off-start" type="date" class="input" value="${esc(/^\d{4}-\d{2}-\d{2}$/.test(cand.offer_start_date || '') ? cand.offer_start_date : '')}" style="width:100%;"/>
                      </div>
                      <div>
                        <label class="field-label">Hạn xác nhận Offer</label>
                        <input id="nv-off-deadline" type="datetime-local" class="input" value="${esc(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(cand.offer_deadline || '') ? cand.offer_deadline.slice(0, 16) : '')}" style="width:100%;"/>
                      </div>
                    </div>
                    <div>
                      <label class="field-label">Thời gian thử việc (Điều 25 BLLĐ 2019)</label>
                      <input id="nv-off-prob" class="input" value="${esc(cand.offer_probation || '02 tháng (85% lương chính thức)')}" style="width:100%;"/>
                    </div>
                  </div>
                ` : `
                  <!-- FLOW 4: TỪ CHỐI -->
                  <div style="padding:12px 14px;border-radius:10px;background:#FEF2F2;border:1px solid #FECACA;font-size:12.5px;color:#991B1B;line-height:1.55;">
                    <strong>Box Thư cảm ơn &amp; từ chối lịch sự</strong><br/>
                    Khi bấm <strong>Cập nhật &amp; Gửi Gmail</strong>, hệ thống sẽ gửi thư cảm ơn lịch sự tới ứng viên (hoàn toàn <strong>không</strong> đính kèm ghi chú nội bộ HCNS).
                  </div>
                `}

                <!-- Ghi chú nội bộ HCNS (luôn tách biệt, không gửi ứng viên) -->
                <div>
                  <label class="field-label">Ghi chú nội bộ HCNS <span style="font-weight:400;color:#64748B;">(chỉ lưu nội bộ — KHÔNG gửi ứng viên)</span></label>
                  <textarea id="nv-eval-comment" class="input" rows="3" placeholder="Nhập nhận xét phỏng vấn hoặc ghi chú nội bộ..." style="width:100%;">${esc(cand.leader_comment || cand.notes || '')}</textarea>
                </div>

                <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;padding-bottom:24px;">
                  <button type="submit" id="nv-btn-save-only" class="btn-secondary btn-sm" style="display:inline-flex;align-items:center;gap:5px;">${icon('save', 'xs')} <span>Cập nhật</span></button>
                  ${sendsEmailForStage ? `
                    <button type="button" id="nv-btn-save-and-email" class="btn-primary btn-sm" style="display:inline-flex;align-items:center;gap:5px;" ${!cand.email ? 'title="Chế độ Demo Sandbox: tự động chuyển hướng tới trungductwice@gmail.com"' : ''}>${icon('send', 'xs')} <span>Cập nhật &amp; Gửi Gmail</span></button>
                  ` : ''}
                </div>
              </form>
            ` : rightTab === 'ai' ? `
              <div style="display:flex;flex-direction:column;gap:12px;padding-bottom:24px;">
                <div style="padding:12px 14px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;display:flex;flex-direction:column;gap:8px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                    <div>
                      <div style="font-size:11.5px;font-weight:700;color:#64748B;text-transform:uppercase;">Mức độ phù hợp JD (AI)</div>
                      <div style="font-size:22px;font-weight:800;color:${aiScore === null ? '#64748B' : aiScore >= 75 ? '#047857' : aiScore >= 55 ? '#B45309' : '#B91C1C'};font-variant-numeric:tabular-nums;">
                        ${aiScore !== null ? `${aiScore}% <span style="font-size:13px;font-weight:500;color:#94A3B8;">/ 100</span>` : 'Chưa chấm AI'}
                      </div>
                    </div>
                    <button type="button" id="nv-btn-rescore-ai" class="btn-primary btn-sm" style="display:inline-flex;align-items:center;gap:5px;">${icon('sparkles', 'xs')} <span>Quét &amp; Highlight AI</span></button>
                  </div>
                  ${aiScore !== null ? `
                    <div style="width:100%;height:7px;border-radius:999px;background:#E2E8F0;overflow:hidden;">
                      <div style="width:${aiScore}%;height:100%;border-radius:999px;background:${aiScore >= 75 ? '#10B981' : aiScore >= 55 ? '#F59E0B' : '#EF4444'};"></div>
                    </div>
                  ` : ''}
                  ${(() => {
                    const rawCs = parsedCriteria?.scores || {};
                    const rawVals = Object.values(rawCs).map(Number).filter(Number.isFinite);
                    const cs = (rawVals.length && rawVals.every(v => v <= 0) && (aiScore ?? 0) > 0) ? {} : rawCs;
                    const fb = aiScore ?? 0;
                    const overBud = Number(cand.salary_over_budget) === 1;
                    const handsOn = cand.hands_on_months !== null && cand.hands_on_months !== undefined && cand.hands_on_months !== '' ? Number(cand.hands_on_months) : null;
                    const eduSt = String(cand.education_status || 'unknown').toLowerCase();
                    const axisItems = [
                      { label: 'Kỹ năng', score: Number(cs.skills ?? fb) },
                      { label: 'Thực chiến', score: Number(cs.relevant_experience ?? (cand.has_relevant_experience === 0 ? Math.max(20, fb - 25) : fb)) },
                      { label: 'Thâm niên', score: Number(cs.experience_years ?? (handsOn !== null ? Math.min(100, Math.max(20, handsOn * 6)) : Math.max(20, fb - 10))) },
                      { label: 'Chuyên môn', score: Number(cs.industry ?? fb) },
                      { label: 'Vị trí', score: Number(cs.job_title ?? Math.max(20, fb - 5)) },
                      { label: 'Ngân sách', score: Number(cs.salary ?? (overBud ? 35 : Math.max(70, fb))) },
                      { label: 'Học vấn', score: Number(cs.education ?? (eduSt === 'student' ? 45 : 75)) },
                      { label: 'Khu vực', score: Number(cs.location ?? 85) },
                    ];
                    return `<div style="padding:4px 0;">${renderSpiderRadarSvg(axisItems, aiScore)}</div>`;
                  })()}
                  ${cand.ai_recommendation ? `<div style="font-size:12.5px;font-weight:700;color:#0F172A;">Khuyến nghị: <span style="color:#EE4D2D;">${esc(cand.ai_recommendation)}</span></div>` : ''}
                  ${cand.alt_position_suggested ? `<div style="font-size:12px;color:#6D28D9;font-weight:600;">Gợi ý vị trí phù hợp hơn: ${esc(cand.alt_position_suggested)}</div>` : ''}
                  ${cand.ai_summary ? `<div style="font-size:12.5px;color:#334155;line-height:1.55;">${esc(cand.ai_summary)}</div>` : ''}
                </div>

                ${aiSkills.length || missingSkills.length ? `
                  <div style="display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-radius:10px;border:1px solid #E2E8F0;background:#FFFFFF;">
                    ${aiSkills.length ? `
                      <div>
                        <div style="font-size:11px;font-weight:700;color:#047857;text-transform:uppercase;margin-bottom:5px;">Kỹ năng khớp JD</div>
                        <div style="display:flex;flex-wrap:wrap;gap:5px;">${aiSkills.map(sk => `<span style="padding:2px 8px;border-radius:999px;background:#ECFDF5;border:1px solid #A7F3D0;color:#065F46;font-size:11.5px;font-weight:600;">${esc(sk)}</span>`).join('')}</div>
                      </div>
                    ` : ''}
                    ${missingSkills.length ? `
                      <div>
                        <div style="font-size:11px;font-weight:700;color:#B91C1C;text-transform:uppercase;margin-bottom:5px;">Kỹ năng còn thiếu</div>
                        <div style="display:flex;flex-wrap:wrap;gap:5px;">${missingSkills.map(sk => `<span style="padding:2px 8px;border-radius:999px;background:#FEF2F2;border:1px solid #FECACA;color:#991B1B;font-size:11.5px;font-weight:600;">${esc(sk)}</span>`).join('')}</div>
                      </div>
                    ` : ''}
                  </div>
                ` : ''}

                <div style="display:flex;flex-direction:column;gap:8px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span style="font-size:11.5px;font-weight:700;color:#0F172A;text-transform:uppercase;">Dẫn chứng AI trích xuất từ CV (${evidenceHighlights.length})</span>
                    ${evidenceHighlights.length ? `<span style="font-size:11px;color:#64748B;">Di chuột / bấm để soi</span>` : ''}
                  </div>
                  ${evidenceHighlights.length ? evidenceHighlights.map((ev, idx) => {
                    const sent = ['match', 'warning', 'gap'].includes(ev.sentiment) ? ev.sentiment : 'match';
                    const sentBadge = sent === 'match'
                      ? `<span style="padding:1px 7px;border-radius:999px;background:#ECFDF5;color:#047857;font-size:11px;font-weight:700;">Khớp JD</span>`
                      : sent === 'warning'
                        ? `<span style="padding:1px 7px;border-radius:999px;background:#FFFBEB;color:#B45309;font-size:11px;font-weight:700;">Cần lưu ý</span>`
                        : `<span style="padding:1px 7px;border-radius:999px;background:#FEF2F2;color:#B91C1C;font-size:11px;font-weight:700;">Thiếu / Rủi ro</span>`;
                    const numBg = sent === 'match' ? '#10B981' : sent === 'warning' ? '#F59E0B' : '#EF4444';
                    return `
                      <div class="nv-ev-card" data-ev-id="${esc(ev.id || ('ev-' + (idx + 1)))}">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px;">
                          <div style="display:flex;align-items:center;gap:6px;">
                            <span style="width:18px;height:18px;border-radius:999px;background:${numBg};color:#fff;font-size:10.5px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;">${idx + 1}</span>
                            <strong style="font-size:12.5px;color:#0F172A;">${esc(ev.criterion || 'Tiêu chí JD')}</strong>
                          </div>
                          ${sentBadge}
                        </div>
                        ${ev.quote ? `<div style="font-size:12px;color:#334155;font-style:italic;padding-left:8px;border-left:2px solid ${numBg};margin-bottom:4px;">"${esc(ev.quote)}"</div>` : ''}
                        ${ev.note ? `<div style="font-size:12px;color:#475569;line-height:1.45;">${esc(ev.note)}</div>` : ''}
                      </div>
                    `;
                  }).join('') : `
                    <div style="padding:18px;border-radius:10px;border:1px dashed #CBD5E1;text-align:center;color:#64748B;font-size:12.5px;">
                      Chưa có vùng highlight bằng chứng. Bấm <strong>Quét &amp; Highlight AI</strong> ở trên để AI phân tích và khoanh vùng trực tiếp trên CV.
                    </div>
                  `}
                </div>
              </div>
            ` : `
              <div style="display:flex;flex-direction:column;gap:10px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span style="font-size:12.5px;font-weight:700;color:#0F172A;">Lịch sử gửi Email của ứng viên</span>
                  <button type="button" id="nv-btn-resend-in-drawer" class="btn-secondary btn-sm" style="display:inline-flex;align-items:center;gap:4px;" ${!cand.email ? 'title="Chế độ Demo Sandbox: tự động chuyển hướng tới trungductwice@gmail.com"' : ''}>${icon('send', 'xs')} <span>Gửi lại Gmail</span></button>
                </div>
                ${emailLogs.length ? emailLogs.map(l => {
                  const ok = l.status === 'sent';
                  return `
                    <div style="padding:10px 12px;border-radius:10px;border:1px solid ${ok ? '#BBF7D0' : '#FECACA'};background:${ok ? '#F0FDF4' : '#FEF2F2'};font-size:12.5px;">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                        <strong style="color:${ok ? '#166534' : '#991B1B'};">${ok ? 'Đã gửi Gmail' : 'Gửi lỗi / Chưa gửi'}</strong>
                        <span style="font-size:11px;color:#64748B;font-variant-numeric:tabular-nums;">${esc(l.created_at || '')}</span>
                      </div>
                      <div style="color:#334155;font-weight:600;margin-bottom:2px;">${esc(l.subject || l.event_type)}</div>
                      ${l.error_message ? `<div style="color:#B91C1C;font-size:11.5px;">${esc(l.error_message)}</div>` : ''}
                    </div>
                  `;
                }).join('') : `<div style="padding:24px;text-align:center;color:#64748B;font-size:13px;">Chưa có lịch sử gửi email nào cho ứng viên này.</div>`}
              </div>
            `}
          </div>
        </div>
      </div>
    `;

    // Bind events
    panel.querySelector('#nv-drawer-close')?.addEventListener('click', closeCandidateDrawer);
    panel.querySelector('#nv-btn-dup')?.addEventListener('click', () => {
      showDupBox = !showDupBox;
      renderDrawer();
    });
    panel.querySelectorAll('[data-left-tab]').forEach(btn => {
      btn.addEventListener('click', () => { leftTab = btn.dataset.leftTab; renderDrawer(); });
    });
    panel.querySelectorAll('[data-right-tab]').forEach(btn => {
      btn.addEventListener('click', () => { rightTab = btn.dataset.rightTab; renderDrawer(); });
    });

    // Stage change (header dropdown & 4-stage pills) -> immediately switch dynamic follow-up box
    const switchDraftStage = (nextStage) => {
      draftStage = normalizeStageKey(nextStage);
      rightTab = 'flow';
      renderDrawer();
    };
    panel.querySelector('#nv-drawer-stage')?.addEventListener('change', (e) => {
      switchDraftStage(e.currentTarget.value);
    });
    panel.querySelectorAll('.nv-stage-pill').forEach(btn => {
      btn.addEventListener('click', () => switchDraftStage(btn.dataset.stage));
    });

    // Two-way highlight sync between left CV bounding boxes & right AI evidence cards
    const setActiveEv = (evId, scrollTarget = null) => {
      panel.querySelectorAll('.nv-ev-box, .nv-ev-card').forEach(el => {
        el.classList.toggle('active', el.dataset.evId === evId);
      });
      if (scrollTarget === 'box') {
        panel.querySelector(`.nv-ev-box[data-ev-id="${evId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (scrollTarget === 'card') {
        panel.querySelector(`.nv-ev-card[data-ev-id="${evId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    };
    panel.querySelectorAll('.nv-ev-card').forEach(card => {
      card.addEventListener('mouseenter', () => setActiveEv(card.dataset.evId));
      card.addEventListener('click', () => setActiveEv(card.dataset.evId, 'box'));
    });
    panel.querySelectorAll('.nv-ev-box').forEach(box => {
      box.addEventListener('mouseenter', () => setActiveEv(box.dataset.evId));
      box.addEventListener('click', () => {
        if (rightTab !== 'ai') {
          rightTab = 'ai';
          renderDrawer();
          setTimeout(() => setActiveEv(box.dataset.evId, 'card'), 40);
        } else {
          setActiveEv(box.dataset.evId, 'card');
        }
      });
    });

    // Mount scroll-locked highlights directly inside each .nv-cv-page wrapper
    const mountPageHighlights = (items = []) => {
      panel.querySelectorAll('.nv-cv-page .nv-ev-box').forEach(el => el.remove());
      const snapped = cachedOcrLines.length ? matchEvidenceToOcrLines(items, cachedOcrLines) : items;
      snapped.forEach((ev, idx) => {
        if (!Array.isArray(ev.bbox) || ev.bbox.length !== 4) return;
        const pageNum = ev.page || 1;
        const pageEl = panel.querySelector(`.nv-cv-page[data-page="${pageNum}"]`) || panel.querySelector('.nv-cv-page');
        if (!pageEl) return;
        const [ymin, xmin, ymax, xmax] = ev.bbox;
        const top = (ymin / 10).toFixed(2);
        const left = (xmin / 10).toFixed(2);
        const height = Math.max(2.2, (ymax - ymin) / 10).toFixed(2);
        const width = Math.max(5, (xmax - xmin) / 10).toFixed(2);
        const sent = ['match', 'warning', 'gap'].includes(ev.sentiment) ? ev.sentiment : 'match';
        const box = document.createElement('div');
        box.className = `nv-ev-box ${sent}`;
        box.dataset.evId = ev.id || `ev-${idx + 1}`;
        box.style.cssText = `top:${top}%;left:${left}%;width:${width}%;height:${height}%;`;
        box.title = `${ev.criterion || ''}: ${ev.note || ''}`;
        box.innerHTML = `<span class="nv-ev-num">${idx + 1}</span>`;
        box.addEventListener('mouseenter', () => setActiveEv(box.dataset.evId));
        box.addEventListener('click', () => {
          if (rightTab !== 'ai') {
            rightTab = 'ai';
            renderDrawer();
            setTimeout(() => setActiveEv(box.dataset.evId, 'card'), 40);
          } else {
            setActiveEv(box.dataset.evId, 'card');
          }
        });
        pageEl.appendChild(box);
      });
    };

    // Render PDF pages via PDF.js canvas (scroll-locked) or mount highlights on Image CV
    if (leftTab === 'cv' && cvEmbed) {
      if (isImageCv) {
        mountPageHighlights(evidenceHighlights);
      } else {
        const stageEl = panel.querySelector('#nv-cv-pages-stage');
        if (stageEl) {
          if (cachedPdfPages && cachedPdfPages.canvases?.length) {
            stageEl.innerHTML = '';
            cachedPdfPages.canvases.forEach(c => stageEl.appendChild(c.pageWrap));
            mountPageHighlights(evidenceHighlights);
          } else {
            renderPdfToCanvasPages(stageEl, cvEmbed, { maxPages: 3, scale: 1.45 })
              .then((res) => {
                cachedPdfPages = res;
                if (res.nativeLines?.length && !cachedOcrLines.length) {
                  cachedOcrLines = res.nativeLines;
                  cachedOcrText = res.nativeLines.map(l => l.text).join('\n');
                }
                mountPageHighlights(evidenceHighlights);
              })
              .catch(() => {
                stageEl.innerHTML = `<iframe src="${esc(cvEmbed)}" class="nv-cv-iframe" title="CV Preview"></iframe>`;
              });
          }
        }
      }
    }

    // 1-click OCR (PDF.js / Tesseract.js) + AI Rescore & Highlight right inside the unified drawer
    panel.querySelector('#nv-btn-rescore-ai')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Đang đọc OCR...';
      try {
        // 1. Extract real CV text & line bounding boxes if not yet extracted
        if (!cachedOcrText || cachedOcrText.length < 40) {
          if (isImageCv) {
            const imgEl = panel.querySelector('#nv-cv-img-el');
            if (imgEl) {
              const ocrRes = await runTesseractOcr(
                [{ page: 1, source: imgEl, width: imgEl.naturalWidth || 1000, height: imgEl.naturalHeight || 1000 }],
                (msg) => { btn.textContent = msg; }
              );
              cachedOcrLines = ocrRes.lines || [];
              cachedOcrText = ocrRes.fullText || '';
            }
          } else if (cachedPdfPages?.canvases?.length) {
            const ocrRes = await runTesseractOcr(
              cachedPdfPages.canvases.map(c => ({ page: c.page, source: c.canvas, width: c.canvas.width, height: c.canvas.height })),
              (msg) => { btn.textContent = msg; }
            );
            cachedOcrLines = ocrRes.lines || [];
            cachedOcrText = ocrRes.fullText || '';
          }
        }

        btn.textContent = 'Đang chấm AI...';
        const res = await api.scoreCandidateAi(cand.id, { ocr_text: cachedOcrText || '' });
        if (res.ok) {
          const snappedCriteria = res.ai_criteria ? {
            ...res.ai_criteria,
            evidence_highlights: cachedOcrLines.length
              ? matchEvidenceToOcrLines(res.ai_criteria.evidence_highlights || [], cachedOcrLines)
              : (res.ai_criteria.evidence_highlights || []),
          } : cand.ai_criteria;
          cand = {
            ...cand,
            ai_fit_score: res.ai_fit_score ?? cand.ai_fit_score,
            ai_recommendation: res.ai_recommendation ?? cand.ai_recommendation,
            ai_summary: res.ai_summary ?? cand.ai_summary,
            ai_skills: res.ai_skills ?? cand.ai_skills,
            ai_criteria: snappedCriteria,
            ai_criteria_json: snappedCriteria ? JSON.stringify(snappedCriteria) : cand.ai_criteria_json,
            alt_position_suggested: res.alt_position_suggested ?? cand.alt_position_suggested,
            salary_over_budget: res.salary_over_budget ?? cand.salary_over_budget,
            education_status: res.education_status ?? cand.education_status,
            hands_on_months: res.hands_on_months ?? cand.hands_on_months,
            has_relevant_experience: res.has_relevant_experience ?? cand.has_relevant_experience,
            shortlist_status: res.shortlist_status ?? cand.shortlist_status,
          };
          toast(`Đã OCR (${cachedOcrLines.length} dòng) & chấm AI: ${res.ai_fit_score}/100`, 'success');
          onUpdated?.(cand);
          leftTab = 'cv';
          rightTab = 'ai';
          renderDrawer();
        } else {
          toast(`Lỗi chấm AI: ${res.ai_score_error || res.error}`, 'error');
          btn.disabled = false;
          btn.innerHTML = `${icon('sparkles', 'xs')} <span>Quét &amp; Highlight AI</span>`;
        }
      } catch (err) {
        toast(err.message || 'Lỗi OCR / chấm AI', 'error');
        btn.disabled = false;
        btn.innerHTML = `${icon('sparkles', 'xs')} <span>Quét &amp; Highlight AI</span>`;
      }
    });

    // Quick Meet / Zoom launchers inside Interview box
    panel.querySelector('#nv-btn-open-meet')?.addEventListener('click', () => {
      const modeSel = panel.querySelector('#nv-sch-mode');
      if (modeSel) modeSel.value = 'google_meet';
      const dt = panel.querySelector('#nv-sch-at')?.value || '';
      const title = encodeURIComponent(`Phỏng vấn ${cand.position || ''} — ${cand.name || ''}`);
      const guest = cand.email ? `&add=${encodeURIComponent(cand.email)}` : '';
      let datesParam = '';
      if (dt) {
        const start = new Date(dt);
        if (!Number.isNaN(start.getTime())) {
          const end = new Date(start.getTime() + 45 * 60 * 1000);
          const fmtCal = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
          datesParam = `&dates=${fmtCal(start)}/${fmtCal(end)}`;
        }
      }
      window.open(`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}${guest}${datesParam}`, '_blank', 'noopener');
      toast('Đã mở Google Calendar — tạo link Meet rồi dán vào ô Link nhé!', 'info');
    });
    panel.querySelector('#nv-btn-open-zoom')?.addEventListener('click', () => {
      const modeSel = panel.querySelector('#nv-sch-mode');
      if (modeSel) modeSel.value = 'zoom';
      window.open('https://zoom.us/start/videomeeting', '_blank', 'noopener');
      toast('Đã mở Zoom — sao chép link phòng họp rồi dán vào ô Link nhé!', 'info');
    });

    // Save Portfolio & Test
    panel.querySelector('#nv-portfolio-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await api.updateCandidate(cand.id, {
          cv_url: panel.querySelector('#nv-pf-cv').value.trim(),
          portfolio_links: panel.querySelector('#nv-pf-links').value.trim(),
          test_status: panel.querySelector('#nv-pf-test-status').value,
          test_url: panel.querySelector('#nv-pf-test-url').value.trim(),
          send_stage_email: false,
        });
        cand = r.candidate || cand;
        toast('Đã lưu Portfolio & Bài test!', 'success');
        renderDrawer();
        onUpdated?.();
      } catch (err) {
        toast(err.message || 'Lỗi lưu Portfolio', 'error');
      }
    });

    // Unified Stage-Driven Save ("Cập nhật" vs "Cập nhật & Gửi Gmail")
    const submitFlowForm = async (andSendEmail) => {
      const saveBtn = panel.querySelector('#nv-btn-save-only');
      const sendBtn = panel.querySelector('#nv-btn-save-and-email');
      const comment = panel.querySelector('#nv-eval-comment')?.value.trim() ?? (cand.leader_comment || cand.notes || '');
      const payload = {
        stage: draftStage,
        leader_comment: comment,
        notes: comment,
        send_stage_email: false,
      };

      if (draftStage === 'received') {
        const verdict = panel.querySelector('input[name="nv-verdict"]:checked')?.value || cand.leader_verdict || '';
        payload.leader_verdict = verdict;
        payload.leader_proposed_salary = panel.querySelector('#nv-eval-salary')?.value.trim() ?? (cand.leader_proposed_salary || '');
      } else if (draftStage === 'interview1') {
        const interviewVal = panel.querySelector('#nv-sch-at')?.value.trim() || cand.interview_at || '';
        if (!interviewVal) {
          toast('Vui lòng chọn Ngày giờ phỏng vấn trước khi cập nhật!', 'error');
          panel.querySelector('#nv-sch-at')?.focus();
          return;
        }
        payload.interview_at = interviewVal;
        payload.interview_mode = panel.querySelector('#nv-sch-mode')?.value || 'google_meet';
        payload.interviewer_ids = panel.querySelector('#nv-sch-interviewer')?.value || '';
        payload.interview_location = panel.querySelector('#nv-sch-loc')?.value.trim() || '';
      } else if (draftStage === 'offer') {
        payload.offer_probation_salary = panel.querySelector('#nv-off-prob-sal')?.value.trim() || '';
        payload.offer_salary = panel.querySelector('#nv-off-sal')?.value.trim() || '';
        payload.offer_start_date = panel.querySelector('#nv-off-start')?.value.trim() || cand.offer_start_date || '';
        payload.offer_deadline = panel.querySelector('#nv-off-deadline')?.value.trim() || cand.offer_deadline || '';
        payload.offer_probation = panel.querySelector('#nv-off-prob')?.value.trim() || '';
      }

      if (saveBtn) saveBtn.disabled = true;
      if (sendBtn) sendBtn.disabled = true;
      try {
        const r = await api.updateCandidate(cand.id, payload);
        cand = r.candidate || { ...cand, ...payload };
        draftStage = normalizeStageKey(cand.stage);
        if (andSendEmail) {
          const mailRes = await api.resendCandidateEmail(cand.id);
          toast(
            mailRes.ok ? 'Đã cập nhật & gửi Gmail cho ứng viên thành công!' : (mailRes.error || 'Đã cập nhật nhưng chưa gửi được Gmail'),
            mailRes.ok ? 'success' : 'warning'
          );
          const fresh = await api.getCandidateDetail(cand.id).catch(() => null);
          if (fresh?.email_logs) emailLogs = fresh.email_logs;
        } else {
          toast('Đã cập nhật hồ sơ ứng viên!', 'success');
        }
        renderDrawer();
        onUpdated?.();
      } catch (err) {
        toast(err.message || 'Lỗi cập nhật hồ sơ', 'error');
        if (saveBtn) saveBtn.disabled = false;
        if (sendBtn && cand.email) sendBtn.disabled = false;
      }
    };

    panel.querySelector('#nv-flow-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitFlowForm(false);
    });
    panel.querySelector('#nv-btn-save-and-email')?.addEventListener('click', () => {
      submitFlowForm(true);
    });

    // Resend email inside drawer
    panel.querySelector('#nv-btn-resend-in-drawer')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Đang gửi...';
      try {
        const res = await api.resendCandidateEmail(cand.id);
        toast(res.ok ? 'Đã gửi Gmail thành công!' : (res.error || 'Chưa gửi được Gmail'), res.ok ? 'success' : 'warning');
        const fresh = await api.getCandidateDetail(cand.id).catch(() => null);
        if (fresh) { cand = fresh.candidate || cand; emailLogs = fresh.email_logs || emailLogs; }
        renderDrawer();
        onUpdated?.();
      } catch (err) {
        toast(err.message || 'Lỗi gửi Gmail', 'error');
        renderDrawer();
      }
    });

    // One-click Onboarding button
    panel.querySelector('#nv-btn-onboard')?.addEventListener('click', async () => {
      if (!confirm(`Chuyển ứng viên "${cand.name}" sang Nhân viên mới (tự sinh mật khẩu tạm ngẫu nhiên & bắt buộc đổi lần đầu)?`)) return;
      try {
        const res = await api.onboardCandidate(cand.id, {
          full_name: cand.name,
          email: cand.email,
          phone: cand.phone,
          department: cand.department,
          position: cand.position,
          hire_date: cand.offer_start_date || '',
        });
        toast(res.message || 'Đã tạo tài khoản nhân viên mới!', 'success');
        onUpdated?.();
      } catch (err) {
        toast(err.message || 'Lỗi tạo hồ sơ nhân viên', 'error');
      }
    });
  }

  renderDrawer();
}

async function openEmailConfirmPopup(cand, nextStage, onConfirm, onCancel) {
  document.getElementById(CONFIRM_ID)?.remove();
  let preview = null;
  try {
    const r = await api.previewCandidateEmail(cand.id, { stage: nextStage });
    preview = r.preview;
  } catch (err) {
    toast(err.message || 'Không thể tạo bản xem trước email', 'error');
    onCancel?.();
    return;
  }

  const sm = stageMeta(nextStage);
  const overlay = document.createElement('div');
  overlay.id = CONFIRM_ID;
  overlay.style.cssText = 'position:fixed;inset:0;z-index:1300;background:rgba(15,23,42,0.55);display:flex;align-items:center;justify-content:center;padding:16px;';
  overlay.innerHTML = `
    <div style="width:min(680px, 100%);max-height:90vh;background:#FFFFFF;border-radius:14px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 60px rgba(15,23,42,0.28);">
      <div style="padding:14px 18px;border-bottom:1px solid #E2E8F0;display:flex;justify-content:space-between;align-items:center;">
        <div>
          <div style="font-size:15px;font-weight:700;color:#0F172A;">Xác nhận chuyển sang "${esc(sm.label)}" &amp; Gửi Gmail</div>
          <div style="font-size:12px;color:#64748B;">Kiểm tra nhanh nội dung email trước khi gửi để tránh click nhầm</div>
        </div>
        <button type="button" id="nv-cfm-x" class="btn-secondary btn-sm" style="padding:4px 8px;">${icon('x', 'xs')}</button>
      </div>
      <div style="padding:14px 18px;overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:10px;background:#F8FAFC;">
        <div style="font-size:12.5px;color:#334155;">
          <strong>Người nhận:</strong> ${esc(preview?.to || cand.email)}<br/>
          <strong>Tiêu đề:</strong> ${esc(preview?.subject || '')}
          ${preview?.has_offer_attachment ? `<div style="margin-top:4px;color:#166534;font-weight:600;">+ Tự động đính kèm file Thư mời nhận việc (Offer Letter)</div>` : ''}
        </div>
        <iframe id="nv-cfm-iframe" style="width:100%;height:340px;border:1px solid #CBD5E1;border-radius:10px;background:#FFFFFF;" title="Email Preview"></iframe>
      </div>
      <div style="padding:12px 18px;border-top:1px solid #E2E8F0;display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;background:#FFFFFF;">
        <button type="button" id="nv-cfm-cancel" class="btn-secondary btn-sm">Hủy</button>
        <button type="button" id="nv-cfm-nosend" class="btn-secondary btn-sm">Chỉ đổi trạng thái (Không gửi mail)</button>
        <button type="button" id="nv-cfm-send" class="btn-primary btn-sm" style="display:inline-flex;align-items:center;gap:5px;">${icon('send', 'xs')} <span>Lưu &amp; Gửi Gmail ngay</span></button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const iframe = overlay.querySelector('#nv-cfm-iframe');
  if (iframe && preview?.html) {
    iframe.srcdoc = preview.html;
  }

  const dismiss = () => { overlay.remove(); onCancel?.(); };
  overlay.querySelector('#nv-cfm-x')?.addEventListener('click', dismiss);
  overlay.querySelector('#nv-cfm-cancel')?.addEventListener('click', dismiss);
  overlay.querySelector('#nv-cfm-nosend')?.addEventListener('click', async () => {
    overlay.remove();
    await onConfirm(false);
  });
  overlay.querySelector('#nv-cfm-send')?.addEventListener('click', async () => {
    overlay.remove();
    await onConfirm(true);
  });
}
