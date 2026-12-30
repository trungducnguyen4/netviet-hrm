// ════════════════════════════════════════════════════════════════════════════
//  Internal Recruitment Module (#/recruitment) — ATS + Public Jobs + Gmail/n8n
// ════════════════════════════════════════════════════════════════════════════
import { api, getToken } from '../api.js?v=20261209-recruitment-v1';
import { EventBus } from '../event-bus.js';
import {
  esc, toast, openModal, closeModal, loadingHTML, emptyHTML,
  DEPARTMENTS, filterBySearch, filterByDepartment, paginateRows,
  paginationHTML, bindPagination, canManageAllRecruitment,
  sortVietnameseNames, fmtDate,
} from '../utils.js?v=20261209-recruitment-v1';
import { icon } from '../icons.js';
import { openCandidateDrawer } from './recruitment-drawer.js?v=20261210-drawer-v2';
import { richTextFieldHTML, bindRichTextEditors } from '../utils/rich-text.js';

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

const SOURCES = ['Trang tuyển dụng NetViet', 'LinkedIn', 'Facebook', 'Giới thiệu', 'Website', 'TopCV', 'VietnamWorks', 'Khác'];
const DEPT_LIST = DEPARTMENTS;

function stageInfo(key) {
  if (key === 'hired') return { key: 'hired', label: 'Đã tuyển ✓', color: '#10B981', bg: '#D1FAE5' };
  const norm = normalizeStageKey(key);
  return STAGES.find(s => s.key === norm) || STAGES[0];
}

function emailBadgeHTML(status) {
  if (status === 'sent') {
    return `<span class="rc-meta-inline" style="color:#047857;">${icon('mail', 'xs')} <span>Đã gửi Gmail</span></span>`;
  }
  if (status === 'failed') {
    return `<span class="rc-meta-inline" style="color:#DC2626;">${icon('triangleAlert', 'xs')} <span>Lỗi gửi mail</span></span>`;
  }
  if (status === 'skipped') {
    return `<span class="rc-meta-inline" style="color:#64748B;">${icon('clock', 'xs')} <span>Chưa bật auto-mail</span></span>`;
  }
  return '';
}

function aiFitBadgeHTML(score, recommendation) {
  if (score === null || score === undefined || score === '') return '';
  const n = Number(score);
  const variant = n >= 75 ? 'rc-badge-success' : n >= 50 ? 'rc-badge-warning' : 'rc-badge-secondary';
  return `<span class="rc-badge ${variant}" style="font-variant-numeric:tabular-nums;">${icon('sparkles', 'xs')} <span>AI Fit ${n}/100${recommendation ? ` · ${esc(recommendation)}` : ''}</span></span>`;
}

function formatDisqualificationReason(code) {
  const map = {
    current_student: 'Sinh viên đang học',
    no_hands_on_experience: 'Chưa đủ KN thực chiến',
    low_ai_fit: 'Điểm AI dưới ngưỡng',
  };
  return map[code] || code;
}

function parseDisqualificationReasons(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return String(raw).split(',').map(s => s.trim()).filter(Boolean);
  }
}

function formatTimeUntil(isoStr) {
  if (!isoStr) return '';
  const diffMs = new Date(isoStr).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Sắp xóa';
  const hrs = Math.ceil(diffMs / 3600_000);
  if (hrs >= 24) return `còn ${Math.round(hrs / 24)} ngày`;
  return `còn ${hrs}h`;
}

function duplicateMatchLabel(matchType, count) {
  if (!count || count <= 1) return '';
  if (matchType === 'both') return `Trùng Email & SĐT (${count})`;
  if (matchType === 'email') return `Trùng Email (${count})`;
  if (matchType === 'phone') return `Trùng SĐT (${count})`;
  return `Trùng lặp (${count})`;
}

function shortlistMetaHTML(c) {
  const status = c.shortlist_status || '';
  if (status === 'shortlisted') {
    return `<span class="rc-meta-inline" style="color:#047857;">${icon('badgeCheck', 'xs')} <span>Shortlisted</span></span>`;
  }
  if (status === 'auto_reject_pending') {
    const reasons = parseDisqualificationReasons(c.disqualification_reasons).map(formatDisqualificationReason);
    const remain = formatTimeUntil(c.reject_scheduled_at);
    const title = reasons.length ? `Lý do tự động loại: ${reasons.join(', ')}` : 'Đang chờ n8n Wait gửi mail từ chối & xóa';
    return `<div style="display:flex;flex-direction:column;gap:3px;align-items:flex-start;">
      <span class="rc-badge rc-badge-danger" title="${esc(title)}">${icon('clock', 'xs')} <span>Chờ từ chối${remain ? ` · ${remain}` : ''}</span></span>
      ${reasons.length ? `<span style="font-size:11px;color:#B91C1C;">${esc(reasons.join(' · '))}</span>` : ''}
    </div>`;
  }
  if (status === 'manual_override') {
    return `<span class="rc-badge rc-badge-outline">Đã giữ lại (HR)</span>`;
  }
  return '';
}

function publicApplyUrl(slug = '') {
  const base = `${location.origin}${location.pathname}`;
  return slug ? `${base}#/apply/${encodeURIComponent(slug)}` : `${base}#/apply`;
}

async function copyText(text, label = 'Đã sao chép liên kết') {
  try {
    await navigator.clipboard.writeText(text);
    toast(label, 'success');
  } catch (_) {
    toast(text, 'info');
  }
}

export async function renderRecruitment(el, me) {
  const canManageAll = canManageAllRecruitment(me);
  let activeTab = 'candidates';
  let allCandidates = [];
  let currentPage = 1;

  el.innerHTML = `
    <div class="page-header" style="flex-wrap:wrap;gap:12px;">
      <div class="page-header-left">
        <div class="page-title">${icon('userPlus', 'lg')} <span>Tuyển dụng &amp; Tự động hóa Gmail</span></div>
        <div class="page-sub">${canManageAll ? 'Quản lý tin tuyển dụng công khai, hồ sơ ứng viên và tự động gửi Gmail qua n8n / Apps Script' : `Phạm vi quản lý: Phòng ${esc(me.department || '—')}`}</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <button id="btn-copy-apply-link" class="btn-secondary btn-sm" type="button" style="display:inline-flex;align-items:center;gap:6px;">${icon('link', 'xs')} <span>Copy link ứng tuyển</span></button>
        <a href="#/apply" target="_blank" rel="noopener" class="btn-secondary btn-sm" style="text-decoration:none;display:inline-flex;align-items:center;gap:6px;">${icon('externalLink', 'xs')} <span>Xem trang nộp đơn</span></a>
        <button id="btn-bulk-cv-test" class="btn-secondary btn-sm" type="button" style="display:inline-flex;align-items:center;gap:6px;">${icon('upload', 'xs')} <span>Nhập hàng loạt CV</span></button>
        ${canManageAll ? `<button id="btn-clear-all-cv" class="btn-secondary btn-sm" type="button" style="display:inline-flex;align-items:center;gap:6px;color:#B91C1C;border-color:#FECACA;background:#FEF2F2;" title="Xóa toàn bộ hồ sơ CV & lịch sử email để reset test">${icon('trash', 'xs')} <span>Xóa toàn bộ CV</span></button>` : ''}
        <button id="btn-new-cand" class="btn-primary btn-sm" type="button">${icon('plus', 'xs')} <span>Thêm ứng viên</span></button>
      </div>
    </div>

    <!-- Navigation Tabs -->
    <div id="recruit-tabs" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;border-bottom:1px solid var(--border,#e2e8f0);padding-bottom:10px;">
      <button type="button" class="filter-chip active" data-tab="candidates" style="display:inline-flex;align-items:center;gap:6px;">${icon('clipboardList', 'xs')} <span>Hồ sơ ứng viên</span></button>
      <button type="button" class="filter-chip" data-tab="jobs" style="display:inline-flex;align-items:center;gap:6px;">${icon('briefcaseBusiness', 'xs')} <span>Vị trí đang tuyển</span></button>
      ${canManageAll ? `<button type="button" class="filter-chip" data-tab="automation" style="display:inline-flex;align-items:center;gap:6px;">${icon('zap', 'xs')} <span>Tự động hóa Gmail &amp; n8n</span></button>` : ''}
    </div>

    <div style="display:flex;align-items:flex-start;gap:10px;padding:10px 14px;border-radius:10px;background:#FFFBEB;border:1px solid #FDE68A;color:#92400E;font-size:12.5px;line-height:1.5;margin-bottom:16px;">
      <span style="flex-shrink:0;margin-top:2px;color:#D97706;">${icon('triangleAlert', 'sm')}</span>
      <div>
        <strong>Chế độ An toàn Demo (Email Sandbox):</strong> Toàn bộ email tự động (xác nhận, mời phỏng vấn, Offer, từ chối) đang được <strong>chuyển hướng mặc định về <code>trungductwice@gmail.com</code></strong> để tránh gửi nhầm tới người thật do dữ liệu CV thử nghiệm có thể bị trùng địa chỉ email.
      </div>
    </div>

    <div id="recruit-tab-body">${loadingHTML()}</div>
  `;

  document.getElementById('btn-copy-apply-link')?.addEventListener('click', () => {
    copyText(publicApplyUrl(), 'Đã sao chép link trang ứng tuyển công khai!');
  });

  document.getElementById('btn-bulk-cv-test')?.addEventListener('click', () => {
    openBulkCvImportModal(me, () => {
      allCandidates = [];
      if (activeTab === 'candidates') loadCandidates(true);
    });
  });

  document.getElementById('btn-clear-all-cv')?.addEventListener('click', async () => {
    const cnt = allCandidates.length;
    if (!confirm(`Xác nhận XÓA TOÀN BỘ ${cnt || 'tất cả'} hồ sơ CV ứng viên và lịch sử gửi email để reset test?\n\nHành động này không thể hoàn tác!`)) return;
    const btn = document.getElementById('btn-clear-all-cv');
    if (btn) { btn.disabled = true; btn.textContent = 'Đang xóa...'; }
    try {
      const res = await api.clearAllCandidates();
      toast(`Đã xóa toàn bộ ${res.deleted ?? cnt} hồ sơ CV ứng viên!`, 'success');
      allCandidates = [];
      if (activeTab === 'candidates') await loadCandidates(true);
    } catch (err) {
      toast(err.message || 'Lỗi khi xóa toàn bộ CV', 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `${icon('trash', 'xs')} <span>Xóa toàn bộ CV</span>`;
      }
    }
  });

  document.getElementById('btn-new-cand')?.addEventListener('click', () => {
    openCandidateForm(null, me, canManageAll, () => {
      allCandidates = [];
      if (activeTab === 'candidates') renderCandidatesTab();
    });
  });

  document.getElementById('recruit-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    const nextTab = btn.dataset.tab;
    if (nextTab === activeTab) return;
    activeTab = nextTab;
    document.querySelectorAll('#recruit-tabs [data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === activeTab));
    renderActiveTab();
  });

  async function renderActiveTab() {
    if (activeTab === 'candidates') await renderCandidatesTab();
    else if (activeTab === 'jobs') await renderJobsTab();
    else if (activeTab === 'automation' && canManageAll) await renderAutomationTab();
  }

  // ════════════════════════════════════════════════════════════════════════
  //  TAB 1: CANDIDATES PIPELINE
  // ════════════════════════════════════════════════════════════════════════
  async function renderCandidatesTab() {
    const bodyEl = document.getElementById('recruit-tab-body');
    if (!bodyEl) return;

    bodyEl.innerHTML = `
      <div id="recruit-stats" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:18px;">${loadingHTML()}</div>

      <div class="filter-bar" id="recruit-filter">
        <span class="filter-chip active" data-stage="">Tất cả</span>
        ${STAGES.map(s => `<span class="filter-chip" data-stage="${s.key}" style="--chip-color:${s.color}">${s.label}</span>`).join('')}
      </div>

      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:14px;">
        <div class="search-bar" style="flex:1;min-width:220px;margin-bottom:0;">
          <span class="search-icon">${icon('search', 'sm')}</span>
          <input type="text" id="recruit-search" placeholder="Tìm tên, mã APP, email, SĐT, vị trí..."/>
        </div>
        <div id="recruit-smart-filters" style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <button type="button" class="rc-filter-dashed" data-smart="duplicates" id="sf-duplicates" style="display:inline-flex;align-items:center;gap:5px;height:34px;padding:0 10px;border-radius:8px;border:1px dashed #CBD5E1;background:#fff;color:#475569;font-size:12px;font-weight:500;cursor:pointer;">${icon('users', 'xs')} <span>Trùng lặp</span> <span class="sf-cnt" style="font-variant-numeric:tabular-nums;font-weight:600;">0</span></button>
          <button type="button" class="rc-filter-dashed" data-smart="shortlisted" id="sf-shortlisted" style="display:inline-flex;align-items:center;gap:5px;height:34px;padding:0 10px;border-radius:8px;border:1px dashed #CBD5E1;background:#fff;color:#475569;font-size:12px;font-weight:500;cursor:pointer;">${icon('badgeCheck', 'xs')} <span>Shortlisted</span> <span class="sf-cnt" style="font-variant-numeric:tabular-nums;font-weight:600;">0</span></button>
          <button type="button" class="rc-filter-dashed" data-smart="auto_reject_pending" id="sf-pending-reject" style="display:inline-flex;align-items:center;gap:5px;height:34px;padding:0 10px;border-radius:8px;border:1px dashed #CBD5E1;background:#fff;color:#475569;font-size:12px;font-weight:500;cursor:pointer;">${icon('clock', 'xs')} <span>Chờ từ chối</span> <span class="sf-cnt" style="font-variant-numeric:tabular-nums;font-weight:600;">0</span></button>
        </div>
        ${canManageAll ? `<select id="recruit-dept-filter" class="input" style="max-width:210px;min-width:160px;"><option value="">Tất cả phòng ban</option>${DEPT_LIST.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('')}</select>` : ''}
      </div>

      <div id="recruit-list">${loadingHTML()}</div>
    `;

    let activeSmartFilter = '';
    const updateSmartFilterUI = () => {
      document.querySelectorAll('#recruit-smart-filters [data-smart]').forEach(btn => {
        const isActive = btn.dataset.smart === activeSmartFilter;
        btn.style.borderStyle = isActive ? 'solid' : 'dashed';
        btn.style.borderColor = isActive ? '#0F172A' : '#CBD5E1';
        btn.style.background = isActive ? '#F1F5F9' : '#FFFFFF';
        btn.style.color = isActive ? '#0F172A' : '#475569';
      });
    };

    document.getElementById('recruit-smart-filters')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-smart]');
      if (!btn) return;
      activeSmartFilter = activeSmartFilter === btn.dataset.smart ? '' : btn.dataset.smart;
      updateSmartFilterUI();
      currentPage = 1;
      loadCandidates(false, activeSmartFilter);
    });

    document.getElementById('recruit-filter').addEventListener('click', (e) => {
      const chip = e.target.closest('.filter-chip');
      if (!chip) return;
      document.querySelectorAll('#recruit-filter .filter-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      currentPage = 1;
      loadCandidates(false, activeSmartFilter);
    });
    document.getElementById('recruit-search').addEventListener('input', () => { currentPage = 1; loadCandidates(false, activeSmartFilter); });
    document.getElementById('recruit-dept-filter')?.addEventListener('change', () => { currentPage = 1; loadCandidates(false, activeSmartFilter); });

    await loadCandidates(true, activeSmartFilter);
  }

  async function loadCandidates(forceFetch = true, smartFilter = '') {
    const listEl = document.getElementById('recruit-list');
    if (!listEl) return;

    try {
      if (forceFetch || !allCandidates.length) {
        listEl.innerHTML = loadingHTML();
        const res = await api.getCandidates();
        allCandidates = res.candidates || [];

        const statsEl = document.getElementById('recruit-stats');
        if (statsEl) {
          const total = allCandidates.length || 1;
          const stageCounts = STAGES.map(s => ({
            ...s,
            count: allCandidates.filter(c => normalizeStageKey(c.stage) === s.key).length,
          }));
          const circumference = 2 * Math.PI * 34;
          let offsetAcc = 0;
          const donutSegments = stageCounts.filter(s => s.count > 0).map(s => {
            const len = (s.count / total) * circumference;
            const seg = `<circle cx="44" cy="44" r="34" fill="none" stroke="${s.color}" stroke-width="11" stroke-dasharray="${len.toFixed(1)} ${(circumference - len).toFixed(1)}" stroke-dashoffset="${(-offsetAcc).toFixed(1)}" transform="rotate(-90 44 44)" />`;
            offsetAcc += len;
            return seg;
          }).join('');

          const scored = allCandidates.filter(c => c.ai_fit_score !== null && c.ai_fit_score !== undefined && c.ai_fit_score !== '');
          const fitHigh = scored.filter(c => Number(c.ai_fit_score) >= 75).length;
          const fitMid = scored.filter(c => Number(c.ai_fit_score) >= 55 && Number(c.ai_fit_score) < 75).length;
          const fitLow = scored.filter(c => Number(c.ai_fit_score) < 55).length;
          const fitNone = allCandidates.length - scored.length;
          const fitBars = [
            { label: 'Phù hợp (≥75%)', count: fitHigh, color: '#10B981' },
            { label: 'Cân nhắc (55–74%)', count: fitMid, color: '#F59E0B' },
            { label: 'Chưa đạt (<55%)', count: fitLow, color: '#EF4444' },
            { label: 'Chưa chấm AI', count: fitNone, color: '#CBD5E1' },
          ];

          const mailedCount = allCandidates.filter(c => String(c.email_status || '').toLowerCase() === 'sent').length;
          const avgAi = scored.length ? Math.round(scored.reduce((s, c) => s + Number(c.ai_fit_score || 0), 0) / scored.length) : 0;
          const progressRows = [
            { label: 'Đã chấm điểm AI', val: scored.length, pct: Math.round((scored.length / total) * 100), color: '#EE4D2D' },
            { label: 'Đã gửi Auto-Mail', val: mailedCount, pct: Math.round((mailedCount / total) * 100), color: '#2563EB' },
            { label: 'Điểm AI trung bình', val: `${avgAi}/100`, pct: avgAi, color: avgAi >= 70 ? '#10B981' : avgAi >= 50 ? '#F59E0B' : '#EF4444' },
          ];

          statsEl.style.display = 'grid';
          statsEl.style.gridTemplateColumns = 'repeat(auto-fit, minmax(260px, 1fr))';
          statsEl.style.gap = '12px';
          statsEl.innerHTML = `
            <div class="card" style="padding:12px 14px;border:1px solid #E2E8F0;border-radius:10px;background:#fff;">
              <div style="font-size:11.5px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;">
                <span>Tỉ lệ trạng thái CV</span><span style="color:#0F172A;font-variant-numeric:tabular-nums;">${allCandidates.length} hồ sơ</span>
              </div>
              <div style="display:flex;align-items:center;gap:14px;">
                <svg width="88" height="88" viewBox="0 0 88 88" style="flex-shrink:0;">
                  <circle cx="44" cy="44" r="34" fill="none" stroke="#F1F5F9" stroke-width="11" />
                  ${donutSegments}
                  <text x="44" y="42" text-anchor="middle" font-size="14" font-weight="800" fill="#0F172A">${allCandidates.length}</text>
                  <text x="44" y="55" text-anchor="middle" font-size="9" font-weight="600" fill="#64748B">CV</text>
                </svg>
                <div style="display:grid;gap:4px;flex:1;min-width:0;">
                  ${stageCounts.map(s => `
                    <div style="display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:#334155;">
                      <span style="display:inline-flex;align-items:center;gap:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><span style="width:8px;height:8px;border-radius:50%;background:${s.color};flex-shrink:0;"></span>${esc(s.label)}</span>
                      <span style="font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;">${s.count} (${Math.round((s.count / total) * 100)}%)</span>
                    </div>
                  `).join('')}
                </div>
              </div>
            </div>

            <div class="card" style="padding:12px 14px;border:1px solid #E2E8F0;border-radius:10px;background:#fff;">
              <div style="font-size:11.5px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;">
                <span>Phân bố điểm AI</span><span style="color:#64748B;font-variant-numeric:tabular-nums;">${scored.length}/${allCandidates.length} đã chấm</span>
              </div>
              <div style="display:grid;gap:8px;">
                ${fitBars.map(b => {
                  const pct = Math.round((b.count / total) * 100);
                  return `
                    <div>
                      <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:3px;color:#334155;">
                        <span>${esc(b.label)}</span>
                        <span style="font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;">${b.count} · ${pct}%</span>
                      </div>
                      <div style="height:7px;border-radius:999px;background:#F1F5F9;overflow:hidden;">
                        <div style="width:${pct}%;height:100%;border-radius:999px;background:${b.color};transition:width .25s ease;"></div>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>

            <div class="card" style="padding:12px 14px;border:1px solid #E2E8F0;border-radius:10px;background:#fff;">
              <div style="font-size:11.5px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;">
                <span>Tiến độ xử lý tự động</span><span style="color:#EE4D2D;font-weight:700;">Live</span>
              </div>
              <div style="display:grid;gap:11px;">
                ${progressRows.map(p => `
                  <div>
                    <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:4px;color:#334155;">
                      <span>${esc(p.label)}</span>
                      <span style="font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;">${p.val} (${p.pct}%)</span>
                    </div>
                    <div style="height:8px;border-radius:999px;background:#F1F5F9;overflow:hidden;">
                      <div style="width:${Math.min(100, Math.max(0, p.pct))}%;height:100%;border-radius:999px;background:${p.color};transition:width .25s ease;"></div>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          `;
        }
      }

      // Update smart filter counters
      const dupCnt = allCandidates.filter(c => Number(c.duplicate_count) > 1).length;
      const slCnt = allCandidates.filter(c => c.shortlist_status === 'shortlisted').length;
      const prCnt = allCandidates.filter(c => c.shortlist_status === 'auto_reject_pending').length;
      const setCnt = (id, val) => { const el = document.querySelector(`#${id} .sf-cnt`); if (el) el.textContent = String(val); };
      setCnt('sf-duplicates', dupCnt);
      setCnt('sf-shortlisted', slCnt);
      setCnt('sf-pending-reject', prCnt);

      const stageFilter = document.querySelector('#recruit-filter .filter-chip.active')?.dataset.stage || '';
      const searchFilter = (document.getElementById('recruit-search')?.value || '').toLowerCase();
      const deptFilter = document.getElementById('recruit-dept-filter')?.value || '';

      let filtered = allCandidates;
      if (stageFilter) filtered = filtered.filter(c => normalizeStageKey(c.stage) === stageFilter);
      if (smartFilter === 'duplicates') filtered = filtered.filter(c => Number(c.duplicate_count) > 1);
      else if (smartFilter === 'shortlisted') filtered = filtered.filter(c => c.shortlist_status === 'shortlisted');
      else if (smartFilter === 'auto_reject_pending') filtered = filtered.filter(c => c.shortlist_status === 'auto_reject_pending');
      filtered = filterBySearch(filtered, searchFilter, ['name', 'application_code', 'position', 'email', 'phone']);
      if (deptFilter) filtered = filterByDepartment(filtered, deptFilter, ['department']);
      // Preserve duplicate cluster adjacency: only sort by name when no duplicate clusters exist
      const hasDupClusters = filtered.some(c => Number(c.duplicate_count) > 1);
      if (!hasDupClusters) {
        filtered = sortVietnameseNames(filtered, 'name');
      }

      const pageData = paginateRows(filtered, currentPage);
      currentPage = pageData.page;

      if (!filtered.length) {
        listEl.innerHTML = emptyHTML('target', 'Chưa có hồ sơ ứng viên nào', 'Chia sẻ link trang ứng tuyển công khai (#/apply) hoặc bấm "Thêm ứng viên" để bắt đầu.');
        return;
      }

      listEl.innerHTML = `
        <style>
          .recruit-table-wrap { background:#fff; border:1px solid #E2E8F0; border-radius:12px; overflow:hidden; }
          .recruit-grid-table { width:100%; border-collapse:collapse; text-align:left; font-size:13px; }
          .recruit-grid-table thead th { background:#F8FAFC; color:#64748B; font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:0.04em; padding:10px 10px; border-bottom:1px solid #E2E8F0; white-space:nowrap; }
          .recruit-grid-table tbody tr { border-bottom:1px solid #F1F5F9; transition:background 0.12s ease; }
          .recruit-grid-table tbody tr:last-child { border-bottom:none; }
          .recruit-grid-table tbody tr:hover { background:#F8FAFC; }
          .recruit-grid-table tbody tr.rc-row-dup { background:#FFFBEB; }
          .recruit-grid-table tbody tr.rc-row-dup:hover { background:#FEF3C7; }
          .recruit-grid-table tbody tr.rc-row-dup td:first-child { box-shadow:inset 3px 0 0 #F59E0B; }
          .recruit-grid-table tbody tr.rc-row-dup-sub { border-top:1px dashed #FDE68A; }
          .recruit-grid-table tbody tr.rc-row-dup-sub td:first-child { padding-left:22px; }
          .recruit-grid-table tbody tr.rc-row-auto-reject { background:#FEF2F2; }
          .recruit-grid-table tbody tr.rc-row-auto-reject:hover { background:#FEE2E2; }
          .recruit-grid-table tbody tr.rc-row-auto-reject td:first-child { box-shadow:inset 3px 0 0 #EF4444; }
          .recruit-grid-table tbody td { padding:8px 10px; vertical-align:middle; }
          .rc-badge { display:inline-flex; align-items:center; gap:4px; height:20px; padding:0 8px; border-radius:9999px; font-size:11px; font-weight:600; line-height:1; white-space:nowrap; border:1px solid transparent; }
          .rc-badge .app-icon { width:12px; height:12px; flex-shrink:0; }
          .rc-badge-outline { background:#FFFFFF; color:#334155; border-color:#E2E8F0; }
          .rc-badge-secondary { background:#F1F5F9; color:#475569; border-color:#E2E8F0; }
          .rc-badge-success { background:#ECFDF5; color:#047857; border-color:#D1FAE5; }
          .rc-badge-warning { background:#FFFBEB; color:#B45309; border-color:#FDE68A; }
          .rc-badge-danger { background:#FEF2F2; color:#B91C1C; border-color:#FECACA; }
          .rc-meta-inline { display:inline-flex; align-items:center; flex-wrap:wrap; gap:4px 5px; font-size:11.5px; font-weight:500; line-height:1.35; }
          .rc-meta-inline .app-icon { width:13px; height:13px; flex-shrink:0; }
          .rc-dot { width:6px; height:6px; border-radius:9999px; flex-shrink:0; display:inline-block; }
          .rc-cv-link { display:inline-flex; align-items:center; gap:5px; height:24px; padding:0 8px; border-radius:6px; border:1px solid #E2E8F0; background:#F8FAFC; color:#334155; font-size:11.5px; font-weight:500; text-decoration:none; max-width:180px; transition:background 0.12s, border-color 0.12s, color 0.12s; }
          .rc-cv-link:hover { background:#FFFFFF; border-color:#CBD5E1; color:#0F172A; }
          .rc-cv-link span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
          .rc-ai-trigger { border:none; background:none; padding:0; cursor:pointer; display:inline-flex; align-items:center; border-radius:9999px; transition:opacity 0.12s; }
          .rc-ai-trigger:hover { opacity:0.82; }
          .rc-ai-summary { font-size:12px; color:#64748B; line-height:1.45; max-width:270px; overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; cursor:pointer; transition:color 0.12s; }
          .rc-ai-summary:hover { color:#0F172A; }
          .rc-btn-outline { height:30px; padding:0 11px; border-radius:7px; border:1px solid #E2E8F0; background:#FFFFFF; color:#0F172A; font-size:12.5px; font-weight:500; display:inline-flex; align-items:center; gap:5px; cursor:pointer; transition:background 0.12s, border-color 0.12s; white-space:nowrap; }
          .rc-btn-outline:hover { background:#F8FAFC; border-color:#CBD5E1; }
          .rc-btn-outline-xs { height:24px; padding:0 8px; border-radius:6px; border:1px solid #E2E8F0; background:#FFFFFF; color:#334155; font-size:11.5px; font-weight:500; display:inline-flex; align-items:center; gap:4px; cursor:pointer; transition:background 0.12s, border-color 0.12s; white-space:nowrap; }
          .rc-btn-outline-xs:hover { background:#F8FAFC; border-color:#CBD5E1; color:#0F172A; }
          .rc-btn-ghost-icon { width:30px; height:30px; border-radius:7px; border:1px solid transparent; background:transparent; color:#64748B; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; transition:background 0.12s, color 0.12s; }
          .rc-btn-ghost-icon:hover, .rc-btn-ghost-icon[aria-expanded="true"] { background:#F1F5F9; color:#0F172A; }
          .rc-dropdown-menu { position:fixed; z-index:1200; min-width:188px; padding:4px; border-radius:8px; background:#FFFFFF; border:1px solid #E2E8F0; box-shadow:0 10px 25px -5px rgba(15,23,42,0.12), 0 4px 10px -4px rgba(15,23,42,0.06); }
          .rc-menu-item { width:100%; height:32px; padding:0 8px; border:none; border-radius:5px; background:transparent; color:#0F172A; font-size:13px; font-weight:500; display:flex; align-items:center; gap:8px; cursor:pointer; text-align:left; text-decoration:none; transition:background 0.1s; box-sizing:border-box; }
          .rc-menu-item:hover:not(:disabled) { background:#F1F5F9; }
          .rc-menu-item:disabled { opacity:0.45; cursor:not-allowed; }
          .rc-menu-item .app-icon { width:14px; height:14px; color:#64748B; flex-shrink:0; }
          .rc-menu-item-danger { color:#DC2626; }
          .rc-menu-item-danger .app-icon { color:#DC2626; }
          .rc-menu-item-danger:hover:not(:disabled) { background:#FEF2F2; }
          .rc-menu-sep { height:1px; background:#F1F5F9; margin:4px -4px; }
          .recruit-mobile-cards { display:none; }
          .rc-clickable-row { cursor:pointer; transition:background 0.12s ease; }
          .rc-clickable-row:hover td { background:#F8FAFC; }
          .rc-charts-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:12px; margin-bottom:14px; }
          .rc-chart-card { background:#fff; border:1px solid #E2E8F0; border-radius:10px; padding:12px 14px; }
          .rc-chart-title { font-size:11.5px; font-weight:700; color:#475569; text-transform:uppercase; letter-spacing:0.04em; margin-bottom:10px; display:flex; align-items:center; justify-content:space-between; }
          @media (max-width: 900px) {
            .recruit-table-wrap { display:none; }
            .recruit-mobile-cards { display:grid; gap:10px; }
          }
        </style>
        <div class="recruit-table-wrap">
          <div style="overflow-x:auto;">
            <table class="recruit-grid-table">
              <thead>
                <tr>
                  <th style="width:24%;">Ứng viên</th>
                  <th style="width:17%;">Vị trí &amp; CV</th>
                  <th style="width:13%;">Kinh nghiệm &amp; Lương</th>
                  <th style="width:14%;">Điểm AI (/100)</th>
                  <th style="width:12%;">Trạng thái &amp; Gmail</th>
                  <th style="width:10%;">Ngày nộp / PV</th>
                  <th style="width:10%;text-align:right;">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                ${(pageData.rows || []).map(c => {
                  const st = stageInfo(c.stage);
                  const initials = String(c.name || '?').trim().split(/\s+/).slice(-2).map(w => w[0]?.toUpperCase() || '').join('').slice(0, 2);
                  const cvHref = c.cv_storage_key ? `/api/candidates/${c.id}/cv` : (c.cv_url || '');
                  const cvLabel = c.cv_original_filename ? c.cv_original_filename.slice(0, 22) : 'Xem CV';
                  const hasSalary = Boolean(String(c.expected_salary || '').trim());
                  const overBudget = Number(c.salary_over_budget) === 1;
                  const budgetLineHTML = overBudget
                    ? `<span class="rc-meta-inline" style="color:#B45309;"><span class="rc-dot" style="background:#F59E0B;"></span><span>Vượt trần BGĐ</span>${hasSalary ? `<span style="color:#94A3B8;">·</span><span style="color:#334155;font-variant-numeric:tabular-nums;">Kỳ vọng: <strong>${esc(c.expected_salary)}</strong></span>` : ''}</span>`
                    : (hasSalary
                      ? `<span class="rc-meta-inline" style="color:#047857;"><span class="rc-dot" style="background:#10B981;"></span><span>Trong ngân sách</span><span style="color:#94A3B8;">·</span><span style="color:#334155;font-variant-numeric:tabular-nums;">Kỳ vọng: <strong>${esc(c.expected_salary)}</strong></span></span>`
                      : `<span class="rc-meta-inline" style="color:#94A3B8;"><span>Lương thỏa thuận</span></span>`);
                  const aiHasScore = c.ai_fit_score !== null && c.ai_fit_score !== undefined && c.ai_fit_score !== '';
                  const aiHasError = c.ai_score_status === 'error' || Boolean(String(c.ai_score_error || '').trim());
                  const aiStatusHTML = aiHasScore
                    ? `<button type="button" class="rc-ai-trigger btn-view-ai-detail" data-id="${c.id}" title="Bấm để xem chi tiết đánh giá AI">${aiFitBadgeHTML(c.ai_fit_score, c.ai_recommendation)}</button>`
                    : aiHasError
                      ? `<span class="rc-badge rc-badge-danger">${icon('triangleAlert', 'xs')} <span>Lỗi Gemini</span></span> <button type="button" class="rc-btn-outline-xs btn-ai-score" data-id="${c.id}">${icon('refreshCw', 'xs')} <span>Thử lại</span></button>`
                      : `<span class="rc-badge rc-badge-secondary">Chưa chấm AI</span> <button type="button" class="rc-btn-outline-xs btn-ai-score" data-id="${c.id}">${icon('sparkles', 'xs')} <span>Chấm AI</span></button>`;
                  const isDup = Number(c.duplicate_count) > 1;
                  const isDupSub = isDup && !c.is_primary_in_cluster;
                  const isPendingReject = c.shortlist_status === 'auto_reject_pending';
                  const rowClasses = [
                    isDup ? 'rc-row-dup' : '',
                    isDupSub ? 'rc-row-dup-sub' : '',
                    !isDup && isPendingReject ? 'rc-row-auto-reject' : '',
                  ].filter(Boolean).join(' ');
                  const dupBadge = isDup && c.is_primary_in_cluster
                    ? `<span class="rc-badge rc-badge-warning" title="Phát hiện ${c.duplicate_count} hồ sơ có cùng Email hoặc SĐT — được gom cụm liên tiếp">${icon('users', 'xs')} <span>${esc(duplicateMatchLabel(c.duplicate_match_type, c.duplicate_count))}</span></span>`
                    : (isDupSub ? `<span class="rc-badge rc-badge-outline" style="color:#B45309;border-color:#FDE68A;">Cùng cụm</span>` : '');
                  return `
                    <tr class="rc-clickable-row ${rowClasses}" data-id="${c.id}" title="Bấm vào dòng để xem & xử lý hồ sơ">
                      <td>
                        <div style="display:flex;align-items:flex-start;gap:10px;">
                          <div style="width:34px;height:34px;border-radius:9px;background:${isDup ? '#FEF3C7' : '#F8FAFC'};border:1px solid ${isDup ? '#FCD34D' : '#E2E8F0'};color:${isDup ? '#B45309' : '#334155'};font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:1px;">${esc(initials)}</div>
                          <div style="min-width:0;">
                            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                              <span style="font-weight:600;color:#0F172A;font-size:13.5px;">${esc(c.name)}</span>
                              ${c.application_code ? `<span class="rc-badge rc-badge-outline" style="font-variant-numeric:tabular-nums;">${esc(c.application_code)}</span>` : ''}
                              ${dupBadge}
                            </div>
                            <div style="font-size:12px;color:#64748B;margin-top:3px;display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;">
                              ${c.email ? `<span style="display:inline-flex;align-items:center;gap:4px;overflow:hidden;text-overflow:ellipsis;">${icon('mail', 'xs')} <span>${esc(c.email)}</span></span>` : ''}
                              ${c.phone ? `<span style="display:inline-flex;align-items:center;gap:4px;font-variant-numeric:tabular-nums;">${icon('phone', 'xs')} <span>${esc(c.phone)}</span></span>` : ''}
                            </div>
                            ${c.notes ? `<div style="margin-top:4px;font-size:11.5px;color:#64748B;font-style:italic;max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(c.notes)}">Ghi chú: ${esc(c.notes)}</div>` : ''}
                          </div>
                        </div>
                      </td>
                      <td>
                        <div style="font-weight:600;color:#0F172A;line-height:1.35;">${esc(c.position || 'Chưa rõ vị trí')}</div>
                        <div style="font-size:12px;color:#64748B;margin-top:2px;">${esc(c.department || '—')}</div>
                        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;align-items:center;">
                          ${cvHref
                            ? `<a href="${esc(cvHref)}" target="_blank" rel="noopener" class="rc-cv-link" title="${esc(c.cv_original_filename || 'Xem CV')}">${icon('fileText', 'xs')} <span>${esc(cvLabel)}</span></a>`
                            : `<span style="font-size:11.5px;color:#94A3B8;">Chưa có CV</span>`}
                        </div>
                      </td>
                      <td>
                        <div style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:#334155;">
                          <span style="display:inline-flex;align-items:center;gap:5px;color:${c.experience_years ? '#334155' : '#94A3B8'};">${icon('briefcase', 'xs')} <span>${esc(c.experience_years || '—')}</span></span>
                          <span style="display:inline-flex;align-items:center;gap:5px;color:${hasSalary ? (overBudget ? '#B45309' : '#334155') : '#94A3B8'};font-variant-numeric:tabular-nums;">${icon('wallet', 'xs')} <span>${esc(hasSalary ? c.expected_salary : 'Thỏa thuận')}</span></span>
                        </div>
                      </td>
                      <td>
                        ${aiHasScore ? (() => {
                          const sc = Math.max(0, Math.min(100, Math.round(Number(c.ai_fit_score))));
                          const barColor = sc >= 75 ? '#10B981' : sc >= 55 ? '#F59E0B' : '#EF4444';
                          const textColor = sc >= 75 ? '#047857' : sc >= 55 ? '#B45309' : '#B91C1C';
                          return `
                            <button type="button" class="btn-view-ai-detail" data-id="${c.id}" title="Bấm để mở Đánh giá AI & Soi CV trong bảng Xử lý" style="width:100%;max-width:155px;background:transparent;border:none;padding:0;text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:4px;">
                              <div style="display:flex;align-items:baseline;justify-content:space-between;gap:6px;">
                                <span style="font-size:13px;font-weight:700;color:${textColor};font-variant-numeric:tabular-nums;">${sc}%<span style="font-size:11px;font-weight:500;color:#94A3B8;"> /100</span></span>
                                <span style="font-size:10.5px;font-weight:600;color:${textColor};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:84px;">${esc(c.ai_recommendation || (sc >= 75 ? 'Phù hợp' : sc >= 55 ? 'Cân nhắc' : 'Chưa đạt'))}</span>
                              </div>
                              <div style="width:100%;height:6px;border-radius:999px;background:#F1F5F9;overflow:hidden;">
                                <div style="width:${sc}%;height:100%;border-radius:999px;background:${barColor};transition:width .25s ease;"></div>
                              </div>
                            </button>
                          `;
                        })() : `
                          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                            ${aiHasError
                              ? `<span class="rc-badge rc-badge-danger">${icon('triangleAlert', 'xs')} <span>Lỗi AI</span></span> <button type="button" class="rc-btn-outline-xs btn-ai-score" data-id="${c.id}">Thử lại</button>`
                              : `<span style="font-size:11.5px;color:#94A3B8;">Chưa chấm</span> <button type="button" class="rc-btn-outline-xs btn-ai-score" data-id="${c.id}">${icon('sparkles', 'xs')} <span>Chấm AI</span></button>`}
                          </div>
                        `}
                      </td>
                      <td>
                        <div style="display:flex;flex-direction:column;align-items:flex-start;gap:6px;">
                          <span class="rc-badge" style="background:${st.bg};color:${st.color};"><span class="rc-dot" style="background:${st.color};"></span><span>${esc(st.label)}</span></span>
                          ${emailBadgeHTML(c.email_status)}
                        </div>
                      </td>
                      <td style="font-size:12px;color:#475569;font-variant-numeric:tabular-nums;">
                        ${c.apply_date ? `<div style="font-weight:500;color:#0F172A;">${fmtDate(c.apply_date)}</div>` : '<div>—</div>'}
                        ${c.interview_at ? `<div style="margin-top:3px;color:#C2410C;font-weight:600;">PV: ${esc(c.interview_at)}</div>` : ''}
                        ${c.source ? `<div style="margin-top:2px;color:#64748B;font-size:11.5px;">${esc(c.source)}</div>` : ''}
                      </td>
                      <td style="text-align:right;white-space:nowrap;">
                        <div style="display:inline-flex;align-items:center;gap:4px;justify-content:flex-end;">
                          <button type="button" class="rc-btn-outline btn-edit-cand" data-id="${c.id}">Xử lý</button>
                          <button type="button" class="rc-btn-ghost-icon btn-row-menu" data-id="${c.id}" aria-label="Thao tác khác" aria-haspopup="menu" aria-expanded="false" title="Thao tác khác">${icon('moreHorizontal', 'sm')}</button>
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
        <div class="recruit-mobile-cards">
          ${(pageData.rows || []).map(c => {
            const st = stageInfo(c.stage);
            return `
              <div class="card rc-clickable-row" data-id="${c.id}" style="padding:14px;border-left:4px solid ${st.color};">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:6px;">
                  <div>
                    <div style="font-weight:700;font-size:14px;color:#0F172A;">${esc(c.name)}</div>
                    <div style="font-size:12px;color:#64748B;">${esc(c.position || '—')} · ${esc(c.department || '—')}</div>
                  </div>
                  <span style="padding:2px 8px;border-radius:999px;background:${st.bg};color:${st.color};font-size:11px;font-weight:700;white-space:nowrap;">${esc(st.label)}</span>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
                  ${c.application_code ? `<span style="padding:1px 6px;border-radius:5px;background:#FFF3F0;color:#EE4D2D;font-size:11px;font-weight:700;">${esc(c.application_code)}</span>` : ''}
                  ${emailBadgeHTML(c.email_status)}
                  ${c.ai_fit_score !== null && c.ai_fit_score !== undefined && c.ai_fit_score !== ''
                    ? `<button type="button" class="rc-ai-trigger btn-view-ai-detail" data-id="${c.id}" title="Xem chi tiết highlight CV">${aiFitBadgeHTML(c.ai_fit_score, c.ai_recommendation)}</button>`
                    : (c.ai_score_status === 'error' || c.ai_score_error
                      ? `<span style="padding:2px 7px;border-radius:999px;background:#FEF2F2;color:#DC2626;border:1px solid #FECACA;font-size:11px;font-weight:700;">⚠ Lỗi Gemini</span>`
                      : `<button type="button" class="btn-ai-score" data-id="${c.id}" style="padding:2px 8px;border-radius:6px;border:1px solid #FED7AA;background:#FFF7ED;color:#C2410C;font-size:11px;font-weight:700;cursor:pointer;">✨ Chấm Gemini</button>`)}
                </div>
                ${(c.ai_score_status === 'error' || c.ai_score_error) ? `<div style="font-size:11px;color:#B91C1C;background:#FEF2F2;border:1px solid #FECACA;border-radius:6px;padding:5px 8px;margin-bottom:8px;">${esc(c.ai_score_error || 'Lỗi kết nối Gemini AI')} <button type="button" class="btn-ai-score" data-id="${c.id}" style="margin-left:6px;padding:1px 6px;border-radius:4px;border:1px solid #FECACA;background:#fff;color:#B91C1C;font-size:10.5px;font-weight:700;cursor:pointer;">Thử lại</button></div>` : ''}
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button type="button" class="btn-secondary btn-sm btn-resend-mail" data-id="${c.id}" style="display:inline-flex;align-items:center;gap:4px;" ${!c.email ? 'disabled' : ''}>${icon('mail', 'xs')} <span>Gmail</span></button>
                  ${canManageAll ? `<button type="button" class="btn-secondary btn-sm btn-del-cand" data-id="${c.id}" style="color:#DC2626;display:inline-flex;align-items:center;">${icon('trash2', 'xs')}</button>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` + paginationHTML(pageData);

      bindPagination(listEl, (p) => { currentPage = p; loadCandidates(false); });

      const runResendMail = async (id, triggerEl = null) => {
        const origHtml = triggerEl?.innerHTML;
        if (triggerEl) {
          triggerEl.disabled = true;
          triggerEl.textContent = 'Đang gửi...';
        }
        try {
          const res = await api.resendCandidateEmail(id);
          toast(res.ok ? 'Đã gửi Gmail cho ứng viên thành công!' : (res.error || 'Chưa gửi được Gmail'), res.ok ? 'success' : 'warning');
          allCandidates = [];
          await loadCandidates(true);
        } catch (err) {
          toast(err.message || 'Lỗi gửi Gmail', 'error');
          if (triggerEl) {
            triggerEl.disabled = false;
            triggerEl.innerHTML = origHtml || `${icon('mail', 'xs')} <span>Gửi Gmail</span>`;
          }
        }
      };

      const runAiScore = async (id, triggerEl = null) => {
        const origHtml = triggerEl?.innerHTML;
        if (triggerEl) {
          triggerEl.disabled = true;
          triggerEl.textContent = 'Đang chấm...';
        } else {
          toast('Đang chấm điểm AI bằng Gemini...', 'info');
        }
        try {
          const res = await api.scoreCandidateAi(id);
          if (res.ok) {
            toast(`Gemini đã chấm xong: ${res.ai_fit_score}/100 (${res.ai_recommendation})`, 'success');
          } else {
            toast(`Lỗi Gemini: ${res.ai_score_error || res.error || 'Không thể chấm điểm'}`, 'error');
          }
          allCandidates = [];
          await loadCandidates(true);
        } catch (err) {
          toast(`Lỗi chấm điểm Gemini: ${err.message || 'Không rõ nguyên nhân'}`, 'error');
          if (triggerEl) {
            triggerEl.disabled = false;
            triggerEl.innerHTML = origHtml;
          }
        }
      };

      const runDeleteCandidate = async (id) => {
        if (!confirm('Xác nhận xóa hồ sơ ứng viên này?')) return;
        try {
          await api.deleteCandidate(id);
          toast('Đã xóa hồ sơ ứng viên', 'success');
          allCandidates = [];
          await loadCandidates(true);
        } catch (err) {
          toast(err.message, 'error');
        }
      };

      let activeMenuEl = null;
      let activeMenuBtn = null;
      const closeRowMenu = () => {
        if (activeMenuEl) {
          activeMenuEl.remove();
          activeMenuEl = null;
        }
        if (activeMenuBtn) {
          activeMenuBtn.setAttribute('aria-expanded', 'false');
          activeMenuBtn = null;
        }
        document.removeEventListener('click', onDocClickCloseMenu);
        document.removeEventListener('keydown', onEscCloseMenu);
        window.removeEventListener('scroll', closeRowMenu, true);
        window.removeEventListener('resize', closeRowMenu);
      };
      const onDocClickCloseMenu = (ev) => {
        if (activeMenuEl && !activeMenuEl.contains(ev.target) && activeMenuBtn && !activeMenuBtn.contains(ev.target)) {
          closeRowMenu();
        }
      };
      const onEscCloseMenu = (ev) => {
        if (ev.key === 'Escape') closeRowMenu();
      };

      listEl.querySelectorAll('.btn-row-menu').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const cand = allCandidates.find(x => Number(x.id) === Number(btn.dataset.id));
          if (!cand) return;
          if (activeMenuBtn === btn) {
            closeRowMenu();
            return;
          }
          closeRowMenu();

          const aiHasScore = cand.ai_fit_score !== null && cand.ai_fit_score !== undefined && cand.ai_fit_score !== '';
          const cvHref = cand.cv_storage_key ? `/api/candidates/${cand.id}/cv` : (cand.cv_url || '');
          const menu = document.createElement('div');
          menu.className = 'rc-dropdown-menu';
          menu.setAttribute('role', 'menu');
          menu.innerHTML = `
            ${cand.shortlist_status === 'auto_reject_pending' ? `<button type="button" class="rc-menu-item" data-action="override-keep" role="menuitem" style="color:#047857;">${icon('badgeCheck', 'xs')} <span>Giữ lại (Hủy tự động loại)</span></button>` : ''}
            ${aiHasScore ? `<button type="button" class="rc-menu-item" data-action="ai-detail" role="menuitem">${icon('eye', 'xs')} <span>Xem chi tiết AI</span></button>` : ''}
            <button type="button" class="rc-menu-item" data-action="ai-score" role="menuitem">${icon(aiHasScore ? 'refreshCw' : 'sparkles', 'xs')} <span>${aiHasScore ? 'Chấm lại AI' : 'Chấm điểm AI'}</span></button>
            <button type="button" class="rc-menu-item" data-action="resend-mail" role="menuitem" ${!cand.email ? 'disabled' : ''}>${icon('mail', 'xs')} <span>Gửi lại Gmail</span></button>
            ${cvHref ? `<a href="${esc(cvHref)}" target="_blank" rel="noopener" class="rc-menu-item" data-action="open-cv" role="menuitem">${icon('externalLink', 'xs')} <span>Mở file CV</span></a>` : ''}
            ${canManageAll ? `<div class="rc-menu-sep" role="separator"></div><button type="button" class="rc-menu-item rc-menu-item-danger" data-action="delete" role="menuitem">${icon('trash2', 'xs')} <span>Xóa hồ sơ</span></button>` : ''}
          `;
          document.body.appendChild(menu);

          const rect = btn.getBoundingClientRect();
          const mw = menu.offsetWidth || 188;
          const mh = menu.offsetHeight || 160;
          const left = Math.max(8, Math.min(window.innerWidth - mw - 8, rect.right - mw));
          const spaceBelow = window.innerHeight - rect.bottom;
          const top = spaceBelow >= mh + 8 ? rect.bottom + 4 : Math.max(8, rect.top - mh - 4);
          menu.style.left = `${left}px`;
          menu.style.top = `${top}px`;

          activeMenuEl = menu;
          activeMenuBtn = btn;
          btn.setAttribute('aria-expanded', 'true');

          menu.addEventListener('click', async (ev) => {
            const item = ev.target.closest('[data-action]');
            if (!item || item.disabled) return;
            const action = item.dataset.action;
            closeRowMenu();
            if (action === 'override-keep') {
              try {
                await api.overrideCandidateShortlist(cand.id);
                toast(`Đã giữ lại hồ sơ ${cand.name} và hủy lịch từ chối tự động`, 'success');
                allCandidates = [];
                await loadCandidates(true, smartFilter);
              } catch (err) {
                toast(err.message || 'Lỗi giữ lại hồ sơ', 'error');
              }
            } else if (action === 'ai-detail') {
              openCandidateDrawer(cand, me, canManageAll, () => { allCandidates = []; loadCandidates(true); }, { initialRightTab: 'ai' });
            } else if (action === 'ai-score') {
              runAiScore(cand.id);
            } else if (action === 'resend-mail') {
              runResendMail(cand.id);
            } else if (action === 'delete') {
              runDeleteCandidate(cand.id);
            }
          });

          setTimeout(() => {
            document.addEventListener('click', onDocClickCloseMenu);
            document.addEventListener('keydown', onEscCloseMenu);
            window.addEventListener('scroll', closeRowMenu, true);
            window.addEventListener('resize', closeRowMenu);
          }, 0);
        });
      });

      listEl.querySelectorAll('.rc-clickable-row').forEach(row => {
        row.addEventListener('click', (e) => {
          if (e.target.closest('button, a, input, select, .rc-row-menu')) return;
          closeRowMenu();
          const cand = allCandidates.find(x => Number(x.id) === Number(row.dataset.id));
          if (cand) openCandidateDrawer(cand, me, canManageAll, () => { allCandidates = []; loadCandidates(true); });
        });
      });

      listEl.querySelectorAll('.btn-edit-cand').forEach(btn => {
        btn.addEventListener('click', () => {
          closeRowMenu();
          const cand = allCandidates.find(x => Number(x.id) === Number(btn.dataset.id));
          if (cand) openCandidateDrawer(cand, me, canManageAll, () => { allCandidates = []; loadCandidates(true); });
        });
      });

      listEl.querySelectorAll('.btn-resend-mail').forEach(btn => {
        btn.addEventListener('click', () => runResendMail(Number(btn.dataset.id), btn));
      });

      listEl.querySelectorAll('.btn-view-ai-detail').forEach(btn => {
        btn.addEventListener('click', () => {
          closeRowMenu();
          const cand = allCandidates.find(x => Number(x.id) === Number(btn.dataset.id));
          if (cand) openCandidateDrawer(cand, me, canManageAll, () => { allCandidates = []; loadCandidates(true); }, { initialRightTab: 'ai' });
        });
      });

      listEl.querySelectorAll('.btn-ai-score').forEach(btn => {
        btn.addEventListener('click', () => runAiScore(Number(btn.dataset.id), btn));
      });

      listEl.querySelectorAll('.btn-del-cand').forEach(btn => {
        btn.addEventListener('click', () => runDeleteCandidate(Number(btn.dataset.id)));
      });
    } catch (err) {
      listEl.innerHTML = emptyHTML('triangleAlert', 'Không thể tải danh sách ứng viên', err.message);
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  //  TAB 2: PUBLIC JOB OPENINGS
  // ════════════════════════════════════════════════════════════════════════
  async function renderJobsTab() {
    const bodyEl = document.getElementById('recruit-tab-body');
    if (!bodyEl) return;
    bodyEl.innerHTML = loadingHTML();

    try {
      const { jobs = [] } = await api.getRecruitmentJobs();
      bodyEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px;flex-wrap:wrap;">
          <div>
            <div style="font-size:15px;font-weight:700;">Danh sách vị trí hiển thị trên Trang ứng tuyển công khai</div>
            <div style="font-size:13px;color:#64748B;">Các vị trí ở trạng thái "Đang mở" sẽ tự động hiện tại <a href="#/apply" target="_blank" style="color:#EE4D2D;font-weight:600;">#/apply</a>.</div>
          </div>
          ${canManageAll ? `<button id="btn-new-job" class="btn-primary btn-sm" type="button">+ Đăng vị trí mới</button>` : ''}
        </div>
        <div style="display:grid;gap:12px;">
          ${jobs.length ? jobs.map(j => `
            <div class="card" style="padding:16px;">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
                <div style="flex:1;min-width:240px;">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                    <span style="font-size:15px;font-weight:700;">${esc(j.title)}</span>
                    <span style="padding:2px 8px;border-radius:999px;font-size:11.5px;font-weight:700;background:${j.status === 'open' ? '#ECFDF5' : '#F1F5F9'};color:${j.status === 'open' ? '#047857' : '#64748B'};">
                      ${j.status === 'open' ? 'Đang mở tuyển' : 'Đã đóng'}
                    </span>
                  </div>
                  <div style="font-size:13px;color:#64748B;display:flex;flex-wrap:wrap;gap:12px;margin-bottom:6px;">
                    <span style="display:inline-flex;align-items:center;gap:4px;">${icon('building2', 'xs')} ${esc(j.department)}</span>
                    <span style="display:inline-flex;align-items:center;gap:4px;">${icon('mapPin', 'xs')} ${esc(j.location)}</span>
                    <span style="display:inline-flex;align-items:center;gap:4px;">${icon('banknote', 'xs')} ${esc(j.salary_range)}</span>
                    <span style="display:inline-flex;align-items:center;gap:4px;">${icon('clock3', 'xs')} ${esc(j.employment_type)}</span>
                  </div>
                  <div style="font-size:12px;color:#475569;">Link riêng: <code style="background:#F1F5F9;padding:2px 6px;border-radius:4px;">#/apply/${esc(j.slug)}</code></div>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button type="button" class="btn-secondary btn-sm btn-copy-job-link" data-slug="${esc(j.slug)}" style="display:inline-flex;align-items:center;gap:5px;">${icon('link', 'xs')} <span>Copy link</span></button>
                  ${canManageAll ? `
                    <button type="button" class="btn-secondary btn-sm btn-edit-job" data-id="${j.id}" style="display:inline-flex;align-items:center;gap:4px;">${icon('pencil', 'xs')} <span>Sửa</span></button>
                    <button type="button" class="btn-secondary btn-sm btn-toggle-job" data-id="${j.id}" data-status="${j.status === 'open' ? 'closed' : 'open'}">${j.status === 'open' ? 'Đóng tin' : 'Mở lại'}</button>
                    <button type="button" class="btn-secondary btn-sm btn-del-job" data-id="${j.id}" style="color:#DC2626;display:inline-flex;align-items:center;" title="Xóa tin">${icon('trash2', 'xs')}</button>
                  ` : ''}
                </div>
              </div>
            </div>
          `).join('') : emptyHTML('briefcase', 'Chưa có vị trí tuyển dụng nào', 'Bấm "Đăng vị trí mới" để tạo tin tuyển dụng công khai.')}
        </div>
      `;

      document.getElementById('btn-new-job')?.addEventListener('click', () => openJobForm(renderJobsTab));
      bodyEl.querySelectorAll('.btn-edit-job').forEach(btn => {
        btn.addEventListener('click', () => {
          const job = jobs.find(x => Number(x.id) === Number(btn.dataset.id));
          if (job) openJobForm(renderJobsTab, job);
        });
      });
      bodyEl.querySelectorAll('.btn-copy-job-link').forEach(btn => {
        btn.addEventListener('click', () => copyText(publicApplyUrl(btn.dataset.slug), 'Đã sao chép link ứng tuyển riêng cho vị trí này!'));
      });
      bodyEl.querySelectorAll('.btn-toggle-job').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            await api.updateRecruitmentJob(Number(btn.dataset.id), { status: btn.dataset.status });
            toast('Đã cập nhật trạng thái tin tuyển dụng', 'success');
            renderJobsTab();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      });
      bodyEl.querySelectorAll('.btn-del-job').forEach(btn => {
        btn.addEventListener('click', async () => {
          if (!confirm('Xóa vị trí tuyển dụng này?')) return;
          try {
            await api.deleteRecruitmentJob(Number(btn.dataset.id));
            toast('Đã xóa vị trí tuyển dụng', 'success');
            renderJobsTab();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      });
    } catch (err) {
      bodyEl.innerHTML = emptyHTML('triangleAlert', 'Lỗi tải tin tuyển dụng', err.message);
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  //  TAB 3: GMAIL & N8N AUTOMATION CONTROL CENTER (Admin/HCNS/BGD only)
  // ════════════════════════════════════════════════════════════════════════
  async function renderAutomationTab() {
    const bodyEl = document.getElementById('recruit-tab-body');
    if (!bodyEl) return;
    bodyEl.innerHTML = loadingHTML();

    try {
      const [{ settings }, { logs = [] }] = await Promise.all([
        api.getRecruitmentAutomation(),
        api.getRecruitmentLogs(30),
      ]);

      bodyEl.innerHTML = `
        <div style="display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,0.9fr);gap:18px;align-items:start;" class="recruit-auto-grid">
          <!-- Config Form -->
          <form id="auto-settings-form" class="card" style="padding:20px;display:flex;flex-direction:column;gap:14px;">
            <div>
              <div style="font-size:16px;font-weight:700;">Cấu hình Tự động gửi Gmail khi Ứng viên nộp đơn</div>
              <div style="font-size:13px;color:#64748B;margin-top:2px;">Hỗ trợ kết nối qua <strong>n8n Webhook + Node Gmail</strong> (khuyên dùng, dễ nối thêm Zalo/Telegram) hoặc <strong>Google Apps Script Gmail</strong> (miễn phí 100%).</div>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              <div>
                <label class="field-label">Kênh gửi Gmail tự động</label>
                <select id="auto-provider" class="input" style="width:100%;">
                  <option value="n8n_webhook" ${settings.provider === 'n8n_webhook' ? 'selected' : ''}>n8n Webhook → Gmail (Khuyên dùng)</option>
                  <option value="apps_script_gmail" ${settings.provider === 'apps_script_gmail' ? 'selected' : ''}>Google Apps Script → Gmail cá nhân/công ty</option>
                  <option value="resend" ${settings.provider === 'resend' ? 'selected' : ''}>Resend Email API</option>
                  <option value="disabled" ${settings.provider === 'disabled' ? 'selected' : ''}>Tạm tắt gửi tự động</option>
                </select>
              </div>
              <div>
                <label class="field-label">Tên người gửi hiển thị</label>
                <input id="auto-sender-name" class="input" type="text" value="${esc(settings.sender_name || '')}" style="width:100%;"/>
              </div>
            </div>

            <div id="auto-webhook-wrap">
              <label class="field-label">Webhook URL (n8n Production/Test URL hoặc Google Apps Script Web App URL)</label>
              <input id="auto-webhook-url" class="input" type="url" value="${esc(settings.webhook_url || '')}" placeholder="https://n8n.tencongty.vn/webhook/netviet-recruitment-gmail" style="width:100%;"/>
              <div style="font-size:12px;color:#64748B;margin-top:4px;">Import sẵn file <code>integrations/n8n/recruitment-gmail-auto-reply.json</code> vào n8n rồi dán URL vào đây.</div>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              <div>
                <label class="field-label">Webhook Secret (HMAC-SHA256) ${settings.has_webhook_secret ? `<span style="color:#10B981;font-weight:600;">(Đã lưu: ${esc(settings.webhook_secret_masked)})</span>` : ''}</label>
                <input id="auto-webhook-secret" class="input" type="password" placeholder="Để trống nếu giữ nguyên" style="width:100%;"/>
              </div>
              <div>
                <label class="field-label">Email nhận phản hồi (Reply-To)</label>
                <input id="auto-reply-to" class="input" type="email" value="${esc(settings.reply_to_email || '')}" placeholder="hr@netviet.vn" style="width:100%;"/>
              </div>
            </div>

            <div id="auto-resend-wrap" style="display:${settings.provider === 'resend' ? 'block' : 'none'};">
              <label class="field-label">Resend API Key ${settings.has_resend_api_key ? `<span style="color:#10B981;">(Đã lưu: ${esc(settings.resend_api_key_masked)})</span>` : ''}</label>
              <input id="auto-resend-key" class="input" type="password" placeholder="re_xxxxxxxxx" style="width:100%;"/>
            </div>

            <div style="padding:10px 12px;background:#F8FAFC;border-radius:10px;border:1px solid #E2E8F0;">
              <label class="field-label" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <span>Gemini API Key (Chấm điểm Fit Score ứng viên)</span>
                ${settings.has_gemini_api_key
                  ? `<span style="padding:2px 8px;border-radius:999px;background:#ECFDF5;color:#047857;font-size:11px;font-weight:700;">Đã kết nối (${settings.gemini_api_key_source === 'settings' ? `Cài đặt: ${esc(settings.gemini_api_key_masked)}` : 'Worker Env'})</span>`
                  : `<span style="padding:2px 8px;border-radius:999px;background:#FEF2F2;color:#DC2626;font-size:11px;font-weight:700;">⚠ Chưa cấu hình — Gemini sẽ báo lỗi</span>`}
              </label>
              <input id="auto-gemini-key" class="input" type="password" placeholder="AIzaSy... (Để trống nếu giữ nguyên hoặc dùng GEMINI_API_KEY của Worker)" style="width:100%;margin-top:4px;"/>

              <div style="margin-top:10px;padding-top:10px;border-top:1px solid #E2E8F0;display:grid;gap:8px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <span style="font-size:12px;font-weight:700;color:#334155;">Chế độ chấm CV bằng <code>gemini-decision-2</code> (Decisions API)</span>
                  <span id="cv-scoring-mode-badge" style="font-size:11px;font-weight:600;color:#64748B;">${settings.cv_scoring_mode === 'decision_hybrid' ? 'Đang bật: Phương án A (Hybrid)' : settings.cv_scoring_mode === 'decision_pure' ? 'Đang bật: Phương án B (Pure)' : 'Mặc định: Chế độ cũ'}</span>
                </div>
                <label class="rc-switch-row" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 10px;border-radius:8px;border:1px solid ${settings.cv_scoring_mode === 'decision_hybrid' ? '#FDBA74' : '#E2E8F0'};background:${settings.cv_scoring_mode === 'decision_hybrid' ? '#FFF7ED' : '#FFFFFF'};cursor:pointer;">
                  <div style="min-width:0;">
                    <div style="font-size:12.5px;font-weight:700;color:#0F172A;">Phương án A — Hybrid (Decision-2 + Generative AI)</div>
                    <div style="font-size:11.5px;color:#64748B;">Chấm điểm &amp; 8 tiêu chí bằng <code>gemini-decision-2</code>, bổ sung nhận xét/highlight bằng Gemini/Cloudflare AI.</div>
                  </div>
                  <input id="toggle-decision-hybrid" type="checkbox" role="switch" ${settings.cv_scoring_mode === 'decision_hybrid' ? 'checked' : ''} style="width:18px;height:18px;accent-color:#EE4D2D;flex-shrink:0;cursor:pointer;"/>
                </label>
                <label class="rc-switch-row" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 10px;border-radius:8px;border:1px solid ${settings.cv_scoring_mode === 'decision_pure' ? '#FDBA74' : '#E2E8F0'};background:${settings.cv_scoring_mode === 'decision_pure' ? '#FFF7ED' : '#FFFFFF'};cursor:pointer;">
                  <div style="min-width:0;">
                    <div style="font-size:12.5px;font-weight:700;color:#0F172A;">Phương án B — Pure Decision-2 (Siêu nhanh, 0 output tokens)</div>
                    <div style="font-size:11.5px;color:#64748B;">Chỉ gọi <code>gemini-decision-2</code> (~150ms), tự tạo tóm tắt tiếng Việt từ điểm &amp; xác suất (tối ưu bulk CV).</div>
                  </div>
                  <input id="toggle-decision-pure" type="checkbox" role="switch" ${settings.cv_scoring_mode === 'decision_pure' ? 'checked' : ''} style="width:18px;height:18px;accent-color:#EE4D2D;flex-shrink:0;cursor:pointer;"/>
                </label>
              </div>
            </div>

            <div style="display:flex;gap:18px;flex-wrap:wrap;padding:10px 12px;background:#F8FAFC;border-radius:10px;border:1px solid #E2E8F0;">
              <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
                <input id="auto-reply-enabled" type="checkbox" ${settings.auto_reply_enabled ? 'checked' : ''}/>
                Tự động gửi Gmail ngay khi ứng viên nộp đơn
              </label>
              <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
                <input id="auto-stage-enabled" type="checkbox" ${settings.auto_stage_email_enabled ? 'checked' : ''}/>
                Tự động gửi Gmail khi đổi sang Mời PV / Offer / Từ chối
              </label>
            </div>

            <div style="border-top:1px solid #E2E8F0;padding-top:12px;">
              <div style="font-size:13.5px;font-weight:700;margin-bottom:6px;">Mẫu Gmail xác nhận khi nộp đơn (Biến hỗ trợ: <code>{{name}}</code>, <code>{{position}}</code>, <code>{{application_code}}</code>, <code>{{company_name}}</code>)</div>
              <input id="auto-subject-applied" class="input" type="text" value="${esc(settings.subject_applied || '')}" style="width:100%;margin-bottom:8px;" placeholder="Tiêu đề email"/>
              <textarea id="auto-body-applied" class="input" rows="5" style="width:100%;font-family:inherit;">${esc(settings.body_applied || '')}</textarea>
            </div>

            <div style="display:flex;justify-content:flex-end;gap:10px;">
              <button type="submit" id="btn-save-auto" class="btn-primary btn-sm" style="display:inline-flex;align-items:center;gap:6px;">${icon('save', 'xs')} <span>Lưu cấu hình Automation</span></button>
            </div>
          </form>

          <!-- Right column: Inbound Gmail AI + Test Email + Delivery Logs -->
          <div style="display:flex;flex-direction:column;gap:16px;">
            <div class="card" style="padding:18px;border-left:4px solid #EE4D2D;">
              <div style="display:flex;align-items:center;gap:6px;font-size:15px;font-weight:700;margin-bottom:4px;">${icon('brain', 'sm')} <span>Nhận CV từ Gmail + AI Scan (Inbound API)</span></div>
              <div style="font-size:12.5px;color:#64748B;margin-bottom:10px;">Import <code>integrations/n8n/recruitment-gmail-inbound-ai.json</code> vào n8n rồi dán URL &amp; Key này vào node HTTP Request:</div>
              <div style="font-size:12px;font-weight:600;color:#334155;margin-bottom:4px;">Inbound Endpoint URL (POST)</div>
              <div style="display:flex;gap:6px;margin-bottom:10px;">
                <input class="input" type="text" readonly value="${esc(location.origin + '/api/integrations/n8n/candidates/inbound')}" style="flex:1;font-size:12px;background:#F8FAFC;"/>
                <button type="button" id="btn-copy-inbound-url" class="btn-secondary btn-sm" style="display:inline-flex;align-items:center;gap:4px;">${icon('copy', 'xs')} <span>Copy</span></button>
              </div>
              <div style="font-size:12px;font-weight:600;color:#334155;margin-bottom:4px;">Header <code>X-NetViet-Inbound-Key</code></div>
              <div style="display:flex;gap:6px;">
                <input id="inbound-api-key-val" class="input" type="text" readonly value="${esc(settings.inbound_api_key || '')}" style="flex:1;font-size:12px;background:#F8FAFC;font-family:monospace;"/>
                <button type="button" id="btn-copy-inbound-key" class="btn-secondary btn-sm" style="display:inline-flex;align-items:center;gap:4px;">${icon('copy', 'xs')} <span>Copy</span></button>
                <button type="button" id="btn-rotate-inbound-key" class="btn-secondary btn-sm" style="display:inline-flex;align-items:center;gap:4px;" title="Tạo lại API Key">${icon('refreshCw', 'xs')}</button>
              </div>
            </div>

            <div class="card" style="padding:18px;">
              <div style="font-size:15px;font-weight:700;margin-bottom:4px;">Kiểm thử kết nối gửi Gmail</div>
              <div style="font-size:12.5px;color:#64748B;margin-bottom:12px;">Bắn ngay 1 sự kiện <code>candidate.applied</code> mẫu sang n8n / Apps Script để xác nhận Gmail gửi thành công.</div>
              <div style="display:flex;gap:8px;">
                <input id="test-email-input" class="input" type="email" value="${esc(me.email || '')}" placeholder="email-cua-ban@gmail.com" style="flex:1;"/>
                <button type="button" id="btn-test-auto" class="btn-primary btn-sm" style="display:inline-flex;align-items:center;gap:6px;">${icon('send', 'xs')} <span>Gửi thử</span></button>
              </div>
              <div id="test-auto-result" style="margin-top:10px;font-size:12.5px;display:none;"></div>
            </div>

            <div class="card" style="padding:18px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                <div style="font-size:15px;font-weight:700;">Lịch sử bắn Gmail / Webhook</div>
                <span style="font-size:12px;color:#64748B;font-variant-numeric:tabular-nums;">${logs.length} lượt gần nhất</span>
              </div>
              ${logs.length ? `
                <div style="display:flex;flex-direction:column;gap:8px;max-height:420px;overflow-y:auto;">
                  ${logs.map(l => `
                    <div style="padding:10px;border-radius:10px;border:1px solid #E2E8F0;background:#F8FAFC;font-size:12px;">
                      <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;">
                        <strong style="color:#0F172A;">${esc(l.recipient_email || '—')}</strong>
                        ${emailBadgeHTML(l.status)}
                      </div>
                      <div style="color:#475569;margin-bottom:2px;">${esc(l.event_type)} · <code>${esc(l.application_code || '')}</code> · HTTP ${l.http_status || 0}</div>
                      ${l.error_message ? `<div style="color:#B91C1C;margin-top:2px;">${esc(l.error_message)}</div>` : ''}
                      <div style="color:#94A3B8;font-size:11px;margin-top:2px;">${esc(l.created_at || '')}</div>
                    </div>
                  `).join('')}
                </div>
              ` : `<div style="font-size:13px;color:#64748B;text-align:center;padding:18px;">Chưa có lịch sử gửi Gmail nào.</div>`}
            </div>
          </div>
        </div>
        <style>
          @media (max-width: 960px) { .recruit-auto-grid { grid-template-columns: 1fr !important; } }
        </style>
      `;

      const providerSel = document.getElementById('auto-provider');
      providerSel?.addEventListener('change', () => {
        document.getElementById('auto-resend-wrap').style.display = providerSel.value === 'resend' ? 'block' : 'none';
      });

      document.getElementById('btn-copy-inbound-url')?.addEventListener('click', () => {
        copyText(`${location.origin}/api/integrations/n8n/candidates/inbound`, 'Đã sao chép Inbound Endpoint URL!');
      });
      document.getElementById('btn-copy-inbound-key')?.addEventListener('click', () => {
        copyText(document.getElementById('inbound-api-key-val')?.value || '', 'Đã sao chép X-NetViet-Inbound-Key!');
      });
      document.getElementById('btn-rotate-inbound-key')?.addEventListener('click', async () => {
        if (!confirm('Tạo lại Inbound API Key sẽ vô hiệu hóa key cũ đang dùng trên n8n. Tiếp tục?')) return;
        try {
          const r = await api.rotateRecruitmentInboundKey();
          const input = document.getElementById('inbound-api-key-val');
          if (input && r.inbound_api_key) input.value = r.inbound_api_key;
          toast('Đã tạo lại X-NetViet-Inbound-Key mới!', 'success');
        } catch (err) {
          toast(err.message || 'Lỗi tạo lại key', 'error');
        }
      });

      const toggleHybrid = document.getElementById('toggle-decision-hybrid');
      const togglePure = document.getElementById('toggle-decision-pure');
      const syncDecisionToggleUI = () => {
        const badge = document.getElementById('cv-scoring-mode-badge');
        const hOn = Boolean(toggleHybrid?.checked);
        const pOn = Boolean(togglePure?.checked);
        const hRow = toggleHybrid?.closest('label');
        const pRow = togglePure?.closest('label');
        if (hRow) {
          hRow.style.borderColor = hOn ? '#FDBA74' : '#E2E8F0';
          hRow.style.background = hOn ? '#FFF7ED' : '#FFFFFF';
        }
        if (pRow) {
          pRow.style.borderColor = pOn ? '#FDBA74' : '#E2E8F0';
          pRow.style.background = pOn ? '#FFF7ED' : '#FFFFFF';
        }
        if (badge) {
          badge.textContent = hOn
            ? 'Đang bật: Phương án A (Hybrid)'
            : pOn
              ? 'Đang bật: Phương án B (Pure)'
              : 'Mặc định: Chế độ cũ';
        }
      };
      toggleHybrid?.addEventListener('change', () => {
        if (toggleHybrid.checked && togglePure) togglePure.checked = false;
        syncDecisionToggleUI();
      });
      togglePure?.addEventListener('change', () => {
        if (togglePure.checked && toggleHybrid) toggleHybrid.checked = false;
        syncDecisionToggleUI();
      });

      document.getElementById('auto-settings-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('btn-save-auto');
        btn.disabled = true;
        const cvScoringMode = toggleHybrid?.checked
          ? 'decision_hybrid'
          : togglePure?.checked
            ? 'decision_pure'
            : 'legacy_generative';
        try {
          await api.updateRecruitmentAutomation({
            provider: document.getElementById('auto-provider').value,
            sender_name: document.getElementById('auto-sender-name').value.trim(),
            webhook_url: document.getElementById('auto-webhook-url').value.trim(),
            webhook_secret: document.getElementById('auto-webhook-secret').value.trim(),
            reply_to_email: document.getElementById('auto-reply-to').value.trim(),
            resend_api_key: document.getElementById('auto-resend-key')?.value.trim() || '',
            gemini_api_key: document.getElementById('auto-gemini-key')?.value.trim() || '',
            cv_scoring_mode: cvScoringMode,
            auto_reply_enabled: document.getElementById('auto-reply-enabled').checked,
            auto_stage_email_enabled: document.getElementById('auto-stage-enabled').checked,
            subject_applied: document.getElementById('auto-subject-applied').value,
            body_applied: document.getElementById('auto-body-applied').value,
          });
          toast('Đã lưu cấu hình tự động gửi Gmail!', 'success');
          renderAutomationTab();
        } catch (err) {
          toast(err.message || 'Lỗi lưu cấu hình', 'error');
        } finally {
          btn.disabled = false;
        }
      });

      document.getElementById('btn-test-auto')?.addEventListener('click', async () => {
        const email = document.getElementById('test-email-input').value.trim();
        const resEl = document.getElementById('test-auto-result');
        const btn = document.getElementById('btn-test-auto');
        btn.disabled = true;
        btn.textContent = 'Đang gửi...';
        try {
          const r = await api.testRecruitmentAutomation({ recipient_email: email });
          resEl.style.display = 'block';
          resEl.style.color = r.ok ? '#047857' : '#B91C1C';
          resEl.textContent = r.ok
            ? `✓ Thành công (HTTP ${r.http_status}) — Đã gửi tới ${email}.`
            : `✗ Thất bại: ${r.error || 'Kiểm tra lại Webhook URL / API key'}`;
          renderAutomationTab();
        } catch (err) {
          resEl.style.display = 'block';
          resEl.style.color = '#B91C1C';
          resEl.textContent = `✗ ${err.message}`;
        } finally {
          btn.disabled = false;
          btn.innerHTML = `${icon('send', 'xs')} <span>Gửi thử</span>`;
        }
      });
    } catch (err) {
      bodyEl.innerHTML = emptyHTML('triangleAlert', 'Không thể tải cấu hình Automation', err.message);
    }
  }

  EventBus.bindView(el, 'recruitment', () => { allCandidates = []; if (activeTab === 'candidates') loadCandidates(true); });
  EventBus.bindView(el, 'recruitment:*', () => { allCandidates = []; if (activeTab === 'candidates') loadCandidates(true); });

  await renderActiveTab();
}

function openCandidateForm(cand, me, canManageAll, onSaved) {
  const isEdit = Boolean(cand);

  if (!isEdit) {
    // Mode thêm ứng viên mới thủ công
    openModal('Thêm ứng viên mới', `
      <form id="cand-modal-form" style="display:flex;flex-direction:column;gap:12px;">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <label class="field-label">Họ và tên *</label>
            <input id="cf-name" class="input" required style="width:100%;"/>
          </div>
          <div>
            <label class="field-label">Vị trí ứng tuyển *</label>
            <select id="cf-pos" class="input" required style="width:100%;">
              <option value="">Đang tải danh sách vị trí...</option>
            </select>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <label class="field-label">Email</label>
            <input id="cf-email" class="input" type="email" style="width:100%;"/>
          </div>
          <div>
            <label class="field-label">Số điện thoại / Zalo</label>
            <input id="cf-phone" class="input" style="width:100%;"/>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <label class="field-label">Phòng ban</label>
            <select id="cf-dept" class="input" style="width:100%;" ${!canManageAll ? 'disabled' : ''}>
              ${DEPT_LIST.map(d => `<option value="${esc(d)}" ${me.department === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Nguồn ứng tuyển</label>
            <select id="cf-source" class="input" style="width:100%;">
              ${SOURCES.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div>
          <label class="field-label">Tải CV từ máy tính (PDF / Ảnh)</label>
          <input id="cf-cv-file" class="input" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" style="width:100%;padding:6px 8px;"/>
        </div>
        <div>
          <label class="field-label">Hoặc Link CV / Portfolio</label>
          <input id="cf-cv" class="input" type="url" placeholder="https://..." style="width:100%;"/>
        </div>
        <div>
          <label class="field-label">Ghi chú nội bộ HCNS <span style="font-weight:400;color:#64748B;">(KHÔNG gửi cho ứng viên)</span></label>
          <textarea id="cf-notes" class="input" rows="2" style="width:100%;"></textarea>
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
          <input id="cf-send-email" type="checkbox" checked/>
          Tự động gửi Gmail xác nhận tiếp nhận hồ sơ ngay
        </label>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px;">
          <button type="button" class="btn-secondary btn-sm" id="cf-cancel">Hủy</button>
          <button type="submit" class="btn-primary btn-sm">Tạo hồ sơ</button>
        </div>
      </form>
    `);
    document.getElementById('cf-cancel')?.addEventListener('click', closeModal);
    // Load existing job openings into #cf-pos dropdown
    (async () => {
      const posSel = document.getElementById('cf-pos');
      if (!posSel) return;
      try {
        const res = await (api.getJobOpenings ? api.getJobOpenings() : api.get('/api/job-openings'));
        const jobs = res?.jobs || res?.openings || (Array.isArray(res) ? res : []);
        if (!jobs.length) {
          posSel.innerHTML = '<option value="">-- Chọn hoặc nhập vị trí --</option>';
          return;
        }
        posSel.innerHTML = [
          '<option value="">-- Chọn vị trí đang tuyển --</option>',
          ...jobs.map(j => `<option value="${esc(j.title)}" data-dept="${esc(j.department || '')}" data-job-id="${esc(j.id || '')}">${esc(j.title)}${j.department ? ` (${esc(j.department)})` : ''}</option>`),
        ].join('');
        posSel.addEventListener('change', () => {
          const opt = posSel.selectedOptions?.[0];
          const deptVal = opt?.dataset?.dept;
          const deptSel = document.getElementById('cf-dept');
          if (deptVal && deptSel && !deptSel.disabled) deptSel.value = deptVal;
        });
      } catch (_) {
        posSel.innerHTML = '<option value="">-- Không tải được danh sách vị trí --</option>';
      }
    })();

    document.getElementById('cand-modal-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const posSel = document.getElementById('cf-pos');
        const selectedJobId = posSel?.selectedOptions?.[0]?.dataset?.jobId || '';
        const fileInput = document.getElementById('cf-cv-file');
        const file = fileInput?.files?.[0] || null;
        let cvPayload = {};
        if (file) {
          const base64Data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const s = String(reader.result || '');
              resolve(s.includes(',') ? s.split(',')[1] : s);
            };
            reader.onerror = () => reject(new Error('Không đọc được file CV'));
            reader.readAsDataURL(file);
          });
          cvPayload = {
            cv_base64: base64Data,
            cv_original_filename: file.name,
            cv_content_type: file.type || 'application/pdf',
          };
        }
        await api.createCandidate({
          name: document.getElementById('cf-name').value.trim(),
          position: document.getElementById('cf-pos').value.trim(),
          job_opening_id: selectedJobId ? Number(selectedJobId) : undefined,
          email: document.getElementById('cf-email').value.trim(),
          phone: document.getElementById('cf-phone').value.trim(),
          department: document.getElementById('cf-dept').value,
          stage: 'received',
          source: document.getElementById('cf-source').value,
          cv_url: document.getElementById('cf-cv').value.trim(),
          ...cvPayload,
          notes: document.getElementById('cf-notes').value.trim(),
          send_auto_email: document.getElementById('cf-send-email').checked,
        });
        toast('Đã thêm ứng viên mới', 'success');
        closeModal();
        onSaved?.();
      } catch (err) {
        toast(err.message || 'Lỗi tạo hồ sơ', 'error');
      }
    });
    return;
  }

  // Mode Xử lý hồ sơ (Summary dạng text + Combo box Trạng thái + Follow-up box theo từng case)
  const appCode = cand.application_code || `APP-${cand.id}`;
  openModal(`Xử lý hồ sơ — ${esc(cand.name)}`, `
    <form id="cand-modal-form" style="display:flex;flex-direction:column;gap:14px;">
      <!-- 1. Thông tin ứng viên dạng text gọn gàng -->
      <div style="padding:14px 16px;border-radius:12px;background:#F8FAFC;border:1px solid #E2E8F0;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px;">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:15px;color:#0F172A;">${esc(cand.name)}</strong>
              <span style="font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:999px;background:#FFF3F0;color:#EE4D2D;">${esc(appCode)}</span>
            </div>
            <div style="font-size:13px;color:#334155;margin-top:3px;">
              <strong>${esc(cand.position || '—')}</strong> · <span>${esc(cand.department || '—')}</span>
            </div>
          </div>
          <button type="button" id="btn-toggle-edit-info" class="btn-secondary btn-sm" style="font-size:12px;padding:4px 10px;">Sửa thông tin</button>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:12.5px;color:#475569;">
          ${cand.email ? `<span>Email: <strong>${esc(cand.email)}</strong></span>` : ''}
          ${cand.phone ? `<span>SĐT/Zalo: <strong>${esc(cand.phone)}</strong></span>` : ''}
          <span>Nguồn: <strong>${esc(cand.source || 'Trang tuyển dụng NetViet')}</strong></span>
          ${cand.cv_url ? `<a href="${esc(cand.cv_url)}" target="_blank" rel="noopener" style="color:#EE4D2D;font-weight:600;text-decoration:none;">Xem CV &rarr;</a>` : ''}
        </div>
      </div>

      <!-- Optional collapsible edit info panel -->
      <div id="cf-edit-info-panel" style="display:none;flex-direction:column;gap:10px;padding:12px;border-radius:10px;border:1px dashed #CBD5E1;background:#FFFFFF;">
        <div style="font-size:12px;font-weight:700;color:#475569;">Chỉnh sửa thông tin gốc của ứng viên</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <label class="field-label">Họ và tên *</label>
            <input id="cf-name" class="input" required value="${esc(cand.name || '')}" style="width:100%;"/>
          </div>
          <div>
            <label class="field-label">Vị trí ứng tuyển *</label>
            <input id="cf-pos" class="input" required value="${esc(cand.position || '')}" style="width:100%;"/>
          </div>
          <div>
            <label class="field-label">Email</label>
            <input id="cf-email" class="input" type="email" value="${esc(cand.email || '')}" style="width:100%;"/>
          </div>
          <div>
            <label class="field-label">Số điện thoại / Zalo</label>
            <input id="cf-phone" class="input" value="${esc(cand.phone || '')}" style="width:100%;"/>
          </div>
          <div>
            <label class="field-label">Phòng ban</label>
            <select id="cf-dept" class="input" style="width:100%;" ${!canManageAll ? 'disabled' : ''}>
              ${DEPT_LIST.map(d => `<option value="${esc(d)}" ${(cand.department || me.department) === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Nguồn ứng tuyển</label>
            <select id="cf-source" class="input" style="width:100%;">
              ${SOURCES.map(s => `<option value="${esc(s)}" ${(cand.source || 'Trang tuyển dụng NetViet') === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div>
          <label class="field-label">Link CV / Portfolio</label>
          <input id="cf-cv" class="input" type="url" value="${esc(cand.cv_url || '')}" placeholder="https://..." style="width:100%;"/>
        </div>
      </div>

      <!-- 2. Combo box Trạng thái ứng tuyển -->
      <div>
        <label class="field-label" style="font-size:13px;font-weight:700;color:#0F172A;">Trạng thái ứng tuyển</label>
        <select id="cf-stage" class="input" style="width:100%;font-weight:600;">
          ${STAGES.map(s => `<option value="${s.key}" ${(cand.stage || 'received') === s.key ? 'selected' : ''}>${s.label}</option>`).join('')}
        </select>
      </div>

      <!-- 3A. Follow-up box: Phỏng vấn vòng 1 / vòng 2 -->
      <div id="cf-case-interview" style="display:none;flex-direction:column;gap:10px;padding:12px 14px;border-radius:10px;background:#FFF7F5;border:1px solid #FED7AA;">
        <div style="font-size:12.5px;font-weight:700;color:#C2410C;">Lịch hẹn phỏng vấn (sẽ đưa vào Thư mời phỏng vấn gửi ứng viên)</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <label class="field-label">Ngày giờ phỏng vấn <span style="color:#DC2626;">*</span></label>
            <input id="cf-interview" class="input" type="datetime-local" value="${esc(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(cand.interview_at || '') ? cand.interview_at.slice(0, 16) : '')}" style="width:100%;"/>
          </div>
          <div>
            <label class="field-label">Hình thức phỏng vấn</label>
            <select id="cf-interview-mode" class="input" style="width:100%;">
              <option value="google_meet" ${(cand.interview_mode || 'google_meet') === 'google_meet' || cand.interview_mode === 'online' ? 'selected' : ''}>Online — Google Meet</option>
              <option value="zoom" ${cand.interview_mode === 'zoom' ? 'selected' : ''}>Online — Zoom</option>
              <option value="offline" ${cand.interview_mode === 'offline' ? 'selected' : ''}>Offline — Tại văn phòng</option>
            </select>
          </div>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap;">
            <label class="field-label" id="cf-interview-loc-label" style="margin:0;">Link phòng Google Meet / Zoom</label>
            <div id="cf-online-actions" style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" id="btn-open-gmeet" class="btn-secondary btn-sm" style="font-size:11px;padding:3px 8px;">+ Tạo lịch Google Meet</button>
              <button type="button" id="btn-open-zoom" class="btn-secondary btn-sm" style="font-size:11px;padding:3px 8px;">+ Tạo phòng Zoom</button>
            </div>
          </div>
          <input id="cf-interview-loc" class="input" placeholder="Dán link https://meet.google.com/... hoặc https://zoom.us/j/..." value="${esc(cand.interview_location || '')}" style="width:100%;"/>
        </div>
      </div>

      <!-- 3B. Follow-up box: Đề xuất (Offer Letter) -->
      <div id="cf-case-offer" style="display:none;flex-direction:column;gap:10px;padding:12px 14px;border-radius:10px;background:#F0FDF4;border:1px solid #BBF7D0;">
        <div style="font-size:12.5px;font-weight:700;color:#166534;">Thông tin Thư mời nhận việc (Offer Letter — tự động tạo file PDF chuẩn BLLĐ 2019 đính kèm Gmail)</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <label class="field-label">Ngày dự kiến nhận việc</label>
            <input id="cf-offer-start" class="input" type="date" value="${esc(/^\d{4}-\d{2}-\d{2}$/.test(cand.offer_start_date || '') ? cand.offer_start_date : '')}" style="width:100%;"/>
          </div>
          <div>
            <label class="field-label">Mức lương đề xuất (Gross/Net)</label>
            <input id="cf-offer-salary" class="input" placeholder="VD: 18.000.000 VNĐ/tháng (Gross)" value="${esc(cand.offer_salary || cand.expected_salary || '')}" style="width:100%;"/>
          </div>
          <div>
            <label class="field-label">Thời gian thử việc (Điều 25 BLLĐ 2019)</label>
            <input id="cf-offer-probation" class="input" placeholder="VD: Tối đa 60 ngày (85% lương)" value="${esc(cand.offer_probation || 'Tối đa 60 ngày (85% lương chính thức — Điều 25–26 BLLĐ 2019)')}" style="width:100%;"/>
          </div>
          <div>
            <label class="field-label">Hạn xác nhận Offer</label>
            <input id="cf-offer-deadline" class="input" type="datetime-local" value="${esc(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(cand.offer_deadline || '') ? cand.offer_deadline.slice(0, 16) : '')}" style="width:100%;"/>
          </div>
        </div>
      </div>

      <!-- 3C. Follow-up box: Đã tuyển -->
      <div id="cf-case-hired" style="display:none;padding:12px 14px;border-radius:10px;background:#EFF6FF;border:1px solid #BFDBFE;font-size:12.5px;color:#1E40AF;">
        <strong>Chúc mừng tuyển dụng thành công!</strong> Sau khi lưu, bạn có thể sang mục <strong>Nhân viên</strong> để khởi tạo tài khoản onboarding cho ứng viên này.
      </div>

      <!-- 3D. Follow-up box: Từ chối -->
      <div id="cf-case-rejected" style="display:none;padding:12px 14px;border-radius:10px;background:#FEF2F2;border:1px solid #FECACA;font-size:12.5px;color:#991B1B;">
        Hệ thống sẽ gửi <strong>Thư cảm ơn &amp; phản hồi lịch sự</strong> (hoàn toàn <strong>không</strong> kèm ghi chú nội bộ HCNS).
      </div>

      <!-- 4. Ghi chú nội bộ HCNS -->
      <div>
        <label class="field-label" id="cf-notes-label">Ghi chú nội bộ HCNS <span style="font-weight:400;color:#64748B;">(chỉ lưu nội bộ — KHÔNG gửi cho ứng viên)</span></label>
        <textarea id="cf-notes" class="input" rows="3" placeholder="Nhập nhận xét phỏng vấn hoặc ghi chú nội bộ..." style="width:100%;">${esc(cand.notes || '')}</textarea>
      </div>

      <div id="cf-send-email-wrap" style="font-size:12px;color:#64748B;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:8px 10px;">
        <span id="cf-send-email-text">Chọn <strong>Cập nhật</strong> để chỉ lưu dữ liệu, hoặc <strong>Cập nhật &amp; Gửi Gmail</strong> để gửi email thông báo ngay cho ứng viên.</span>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px;flex-wrap:wrap;">
        <button type="button" class="btn-secondary btn-sm" id="cf-cancel">Hủy</button>
        <button type="button" class="btn-secondary btn-sm" id="cf-btn-update-only" style="display:inline-flex;align-items:center;gap:5px;">${icon('save', 'xs')} <span>Cập nhật</span></button>
        <button type="button" class="btn-primary btn-sm" id="cf-btn-update-send" style="display:inline-flex;align-items:center;gap:5px;">${icon('send', 'xs')} <span>Cập nhật &amp; Gửi Gmail</span></button>
      </div>
    </form>
  `);

  const stageEl = document.getElementById('cf-stage');
  const interviewInput = document.getElementById('cf-interview');
  const modeEl = document.getElementById('cf-interview-mode');
  const locInput = document.getElementById('cf-interview-loc');
  const locLabel = document.getElementById('cf-interview-loc-label');
  const onlineActions = document.getElementById('cf-online-actions');
  const caseInterview = document.getElementById('cf-case-interview');
  const caseOffer = document.getElementById('cf-case-offer');
  const caseHired = document.getElementById('cf-case-hired');
  const caseRejected = document.getElementById('cf-case-rejected');
  const sendEmailWrap = document.getElementById('cf-send-email-wrap');
  const sendEmailText = document.getElementById('cf-send-email-text');

  function syncInterviewMode() {
    const m = modeEl?.value || 'google_meet';
    const isOffline = m === 'offline';
    if (onlineActions) onlineActions.style.display = isOffline ? 'none' : 'flex';
    if (locLabel) {
      locLabel.textContent = isOffline
        ? 'Địa chỉ văn phòng phỏng vấn'
        : (m === 'zoom' ? 'Link phòng họp Zoom' : 'Link phòng họp Google Meet');
    }
    if (locInput) {
      locInput.placeholder = isOffline
        ? 'VD: Văn phòng NetViet HCM (Tòa nhà UNIASIA)'
        : (m === 'zoom' ? 'Dán link https://zoom.us/j/...' : 'Dán link https://meet.google.com/...');
      if (isOffline && !locInput.value.trim()) {
        locInput.value = 'Văn phòng NetViet HCM (Tòa nhà UNIASIA)';
      }
    }
  }
  modeEl?.addEventListener('change', syncInterviewMode);
  syncInterviewMode();

  document.getElementById('btn-open-gmeet')?.addEventListener('click', () => {
    const dt = interviewInput?.value || '';
    const title = encodeURIComponent(`Phỏng vấn ${cand.position || ''} — ${cand.name || ''}`);
    const details = encodeURIComponent(`Buổi phỏng vấn tuyển dụng NetViet Marketing Pro (${cand.application_code || ''}).`);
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
    window.open(`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&details=${details}${guest}${datesParam}`, '_blank', 'noopener');
    toast('Đã mở Google Calendar — tạo link Google Meet rồi dán vào ô Link nhé!', 'info');
  });

  document.getElementById('btn-open-zoom')?.addEventListener('click', () => {
    if (modeEl) modeEl.value = 'zoom';
    syncInterviewMode();
    window.open('https://zoom.us/start/videomeeting', '_blank', 'noopener');
    toast('Đã mở Zoom — sao chép link phòng họp rồi dán vào ô Link nhé!', 'info');
  });

  document.getElementById('btn-toggle-edit-info')?.addEventListener('click', () => {
    const panel = document.getElementById('cf-edit-info-panel');
    if (panel) panel.style.display = panel.style.display === 'none' ? 'flex' : 'none';
  });

  function syncStageFields() {
    const st = stageEl?.value || '';
    const isInterview = st === 'interview1' || st === 'interview2';
    const isOffer = st === 'offer';
    const isHired = st === 'hired';
    const isRejected = st === 'rejected';

    if (caseInterview) caseInterview.style.display = isInterview ? 'flex' : 'none';
    if (caseOffer) caseOffer.style.display = isOffer ? 'flex' : 'none';
    if (caseHired) caseHired.style.display = isHired ? 'block' : 'none';
    if (caseRejected) caseRejected.style.display = isRejected ? 'block' : 'none';
    if (interviewInput) interviewInput.required = isInterview;

    const sendsEmail = isInterview || isOffer || isRejected;
    const btnSend = document.getElementById('cf-btn-update-send');
    if (sendEmailWrap) sendEmailWrap.style.display = sendsEmail ? 'block' : 'none';
    if (btnSend) btnSend.style.display = sendsEmail ? 'inline-flex' : 'none';
    if (sendEmailText) {
      if (isInterview) sendEmailText.textContent = 'Bấm "Cập nhật & Gửi Gmail" để gửi Thư mời phỏng vấn ngay, hoặc "Cập nhật" để chỉ lưu.';
      else if (isOffer) sendEmailText.textContent = 'Bấm "Cập nhật & Gửi Gmail" để gửi kèm file PDF Thư mời nhận việc, hoặc "Cập nhật" để chỉ lưu.';
      else if (isRejected) sendEmailText.textContent = 'Bấm "Cập nhật & Gửi Gmail" để gửi Thư cảm ơn lịch sự, hoặc "Cập nhật" để chỉ lưu.';
    }
  }
  stageEl?.addEventListener('change', syncStageFields);
  syncStageFields();

  const submitCandidateModal = async (sendEmail) => {
    const stageVal = document.getElementById('cf-stage').value;
    const interviewVal = document.getElementById('cf-interview').value.trim();
    if ((stageVal === 'interview1' || stageVal === 'interview2') && !interviewVal) {
      toast('Vui lòng nhập Ngày giờ phỏng vấn trước khi chuyển sang Phỏng vấn vòng 1 / vòng 2!', 'error');
      document.getElementById('cf-interview')?.focus();
      return;
    }
    const btnOnly = document.getElementById('cf-btn-update-only');
    const btnSend = document.getElementById('cf-btn-update-send');
    if (btnOnly) btnOnly.disabled = true;
    if (btnSend) btnSend.disabled = true;
    const payload = {
      name: document.getElementById('cf-name').value.trim(),
      position: document.getElementById('cf-pos').value.trim(),
      email: document.getElementById('cf-email').value.trim(),
      phone: document.getElementById('cf-phone').value.trim(),
      department: document.getElementById('cf-dept').value,
      stage: stageVal,
      interview_at: interviewVal,
      interview_mode: document.getElementById('cf-interview-mode')?.value || 'google_meet',
      interview_location: document.getElementById('cf-interview-loc').value.trim(),
      offer_start_date: document.getElementById('cf-offer-start').value.trim(),
      offer_salary: document.getElementById('cf-offer-salary').value.trim(),
      offer_probation: document.getElementById('cf-offer-probation').value.trim(),
      offer_deadline: document.getElementById('cf-offer-deadline').value.trim(),
      source: document.getElementById('cf-source').value,
      cv_url: document.getElementById('cf-cv').value.trim(),
      notes: document.getElementById('cf-notes').value.trim(),
      send_stage_email: Boolean(sendEmail),
    };
    try {
      const r = await api.updateCandidate(cand.id, payload);
      toast(
        sendEmail
          ? (r.email_result?.ok ? 'Đã cập nhật hồ sơ & gửi Gmail thành công!' : (r.email_result?.error || 'Đã cập nhật (chưa gửi được Gmail)'))
          : 'Đã cập nhật hồ sơ ứng viên!',
        sendEmail && !r.email_result?.ok ? 'warning' : 'success'
      );
      closeModal();
      onSaved?.();
    } catch (err) {
      toast(err.message || 'Lỗi lưu hồ sơ', 'error');
      if (btnOnly) btnOnly.disabled = false;
      if (btnSend) btnSend.disabled = false;
    }
  };

  document.getElementById('cf-cancel')?.addEventListener('click', closeModal);
  document.getElementById('cf-btn-update-only')?.addEventListener('click', () => submitCandidateModal(false));
  document.getElementById('cf-btn-update-send')?.addEventListener('click', () => submitCandidateModal(true));
  document.getElementById('cand-modal-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    submitCandidateModal(false);
  });
}

function openBulkCvImportModal(me, onCompleted) {
  openModal('Nhập hàng loạt CV & Kiểm thử hiệu năng (Bulk Test)', `
    <div id="bulk-cv-root" style="display:flex;flex-direction:column;gap:14px;">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;align-items:end;">
        <div>
          <label class="field-label" style="font-size:12px;">Vị trí ứng tuyển áp dụng</label>
          <select id="bulk-job-select" class="input" style="width:100%;height:36px;">
            <option value="">Đang tải danh sách vị trí...</option>
          </select>
        </div>
        <div>
          <label class="field-label" style="font-size:12px;">Luồng chạy song song</label>
          <select id="bulk-concurrency" class="input" style="width:100%;height:36px;">
            <option value="1">1 luồng (Tuần tự)</option>
            <option value="3" selected>3 luồng (Khuyên dùng)</option>
            <option value="5">5 luồng (Stress test)</option>
          </select>
        </div>
      </div>

      <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:8px 12px;border-radius:8px;background:#F8FAFC;border:1px solid #E2E8F0;font-size:12.5px;color:#334155;">
        <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-weight:500;">
          <input type="checkbox" id="bulk-run-ai" checked/>
          <span>Chấm điểm AI + Sàng lọc tự động ngay khi tải lên</span>
        </label>
        <span style="color:#64748B;font-size:11.5px;">(Chế độ Bulk Test mặc định không gửi Gmail thật để tránh spam)</span>
      </div>

      <div id="bulk-dropzone" style="border:1.5px dashed #CBD5E1;border-radius:10px;padding:18px 16px;text-align:center;background:#F8FAFC;cursor:pointer;transition:border-color 0.15s, background 0.15s;">
        <input id="bulk-file-input" type="file" multiple accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,application/pdf,image/*" style="display:none;"/>
        <div style="display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:9px;background:#FFFFFF;border:1px solid #E2E8F0;color:#334155;margin-bottom:8px;">${icon('upload', 'sm')}</div>
        <div style="font-size:13.5px;font-weight:600;color:#0F172A;">Kéo thả nhiều tệp CV vào đây hoặc bấm để chọn (PDF, DOC, DOCX, PNG, JPG)</div>
        <div style="font-size:12px;color:#64748B;margin-top:3px;">Hỗ trợ chọn cùng lúc 24+ tệp CV (kể cả ảnh chụp CV cho AI Vision đọc) · Tối đa 10 MB / tệp</div>
      </div>

      <div id="bulk-telemetry" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(115px,1fr));gap:8px;">
        <div style="padding:10px 12px;border-radius:8px;border:1px solid #E2E8F0;background:#fff;">
          <div style="font-size:11px;color:#64748B;font-weight:500;">Tiến độ</div>
          <div id="bt-progress-text" style="font-size:16px;font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;margin-top:2px;">0 / 0</div>
        </div>
        <div style="padding:10px 12px;border-radius:8px;border:1px solid #E2E8F0;background:#fff;">
          <div style="font-size:11px;color:#64748B;font-weight:500;">Tổng thời gian</div>
          <div id="bt-elapsed" style="font-size:16px;font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;margin-top:2px;">0.00s</div>
        </div>
        <div style="padding:10px 12px;border-radius:8px;border:1px solid #E2E8F0;background:#fff;">
          <div style="font-size:11px;color:#64748B;font-weight:500;">Tốc độ TB / CV</div>
          <div id="bt-avg" style="font-size:16px;font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;margin-top:2px;">—</div>
        </div>
        <div style="padding:10px 12px;border-radius:8px;border:1px solid #E2E8F0;background:#fff;">
          <div style="font-size:11px;color:#64748B;font-weight:500;">Kết quả</div>
          <div id="bt-counts" style="font-size:14px;font-weight:700;color:#047857;font-variant-numeric:tabular-nums;margin-top:4px;">0 OK · 0 Lỗi</div>
        </div>
      </div>

      <div style="height:6px;border-radius:9999px;background:#F1F5F9;overflow:hidden;">
        <div id="bt-bar" style="height:100%;width:0%;background:#EE4D2D;transition:width 0.18s ease;"></div>
      </div>

      <div id="bulk-file-table-wrap" style="border:1px solid #E2E8F0;border-radius:8px;max-height:240px;overflow-y:auto;background:#fff;">
        <table style="width:100%;border-collapse:collapse;font-size:12px;text-align:left;">
          <thead>
            <tr style="background:#F8FAFC;color:#64748B;border-bottom:1px solid #E2E8F0;position:sticky;top:0;">
              <th style="padding:7px 10px;font-weight:600;">Tệp CV</th>
              <th style="padding:7px 8px;font-weight:600;width:72px;">Size</th>
              <th style="padding:7px 8px;font-weight:600;width:82px;">Upload</th>
              <th style="padding:7px 8px;font-weight:600;width:82px;">AI</th>
              <th style="padding:7px 10px;font-weight:600;width:140px;text-align:right;">Trạng thái</th>
            </tr>
          </thead>
          <tbody id="bulk-file-tbody">
            <tr><td colspan="5" style="padding:18px;text-align:center;color:#94A3B8;">Chưa chọn tệp CV nào. Hãy kéo thả hoặc bấm vào khung bên trên.</td></tr>
          </tbody>
        </table>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding-top:4px;">
        <button type="button" id="btn-bulk-clear" class="btn-secondary btn-sm" style="height:32px;">Xóa danh sách</button>
        <div style="display:flex;align-items:center;gap:8px;">
          <button type="button" id="btn-bulk-stop" class="btn-secondary btn-sm" style="height:32px;display:none;color:#DC2626;">Dừng</button>
          <button type="button" id="btn-bulk-close" class="btn-secondary btn-sm" style="height:32px;">Đóng</button>
          <button type="button" id="btn-bulk-start" class="btn-primary btn-sm" style="height:32px;" disabled>Bắt đầu test (0 CV)</button>
        </div>
      </div>
    </div>
  `);

  let selectedFiles = [];
  let running = false;
  let stopRequested = false;
  let finishedAny = false;

  const jobSelect = document.getElementById('bulk-job-select');
  const dropzone = document.getElementById('bulk-dropzone');
  const fileInput = document.getElementById('bulk-file-input');
  const tbody = document.getElementById('bulk-file-tbody');
  const btnStart = document.getElementById('btn-bulk-start');
  const btnStop = document.getElementById('btn-bulk-stop');
  const btnClear = document.getElementById('btn-bulk-clear');
  const btnClose = document.getElementById('btn-bulk-close');
  const progressText = document.getElementById('bt-progress-text');
  const elapsedEl = document.getElementById('bt-elapsed');
  const avgEl = document.getElementById('bt-avg');
  const countsEl = document.getElementById('bt-counts');
  const barEl = document.getElementById('bt-bar');

  api.getRecruitmentJobs().then(({ jobs = [] }) => {
    if (!jobSelect) return;
    if (!jobs.length) {
      jobSelect.innerHTML = '<option value="">Mặc định (Chưa có tin tuyển dụng)</option>';
      return;
    }
    jobSelect.innerHTML = jobs.map(j => `<option value="${j.id}">${esc(j.title)} — ${esc(j.department || '')}</option>`).join('');
  }).catch(() => {
    if (jobSelect) jobSelect.innerHTML = '<option value="">Mặc định</option>';
  });

  const fmtKb = (b) => b >= 1024 * 1024 ? `${(b / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;

  const renderFileRows = () => {
    if (!tbody) return;
    if (!selectedFiles.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="padding:18px;text-align:center;color:#94A3B8;">Chưa chọn tệp CV nào. Hãy kéo thả hoặc bấm vào khung bên trên.</td></tr>';
      if (btnStart) { btnStart.disabled = true; btnStart.textContent = 'Bắt đầu test (0 CV)'; }
      if (progressText) progressText.textContent = '0 / 0';
      if (barEl) barEl.style.width = '0%';
      return;
    }
    tbody.innerHTML = selectedFiles.map((f, idx) => `
      <tr id="bf-row-${idx}" style="border-bottom:1px solid #F1F5F9;">
        <td style="padding:7px 10px;font-weight:500;color:#0F172A;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(f.name)}">${esc(f.name)}</td>
        <td style="padding:7px 8px;color:#64748B;font-variant-numeric:tabular-nums;">${fmtKb(f.size)}</td>
        <td id="bf-up-${idx}" style="padding:7px 8px;color:#64748B;font-variant-numeric:tabular-nums;">—</td>
        <td id="bf-ai-${idx}" style="padding:7px 8px;color:#64748B;font-variant-numeric:tabular-nums;">—</td>
        <td id="bf-st-${idx}" style="padding:7px 10px;text-align:right;color:#64748B;">Chờ xử lý</td>
      </tr>
    `).join('');
    if (btnStart) {
      btnStart.disabled = running;
      btnStart.textContent = `Bắt đầu test (${selectedFiles.length} CV)`;
    }
    if (progressText) progressText.textContent = `0 / ${selectedFiles.length}`;
  };

  const addFiles = (fileList) => {
    if (running) return;
    const valid = Array.from(fileList || []).filter(f => /\.(pdf|doc|docx|png|jpg|jpeg|webp)$/i.test(f.name));
    if (!valid.length) {
      toast('Chỉ hỗ trợ định dạng PDF, DOC, DOCX, PNG, JPG hoặc WEBP', 'warning');
      return;
    }
    selectedFiles = [...selectedFiles, ...valid];
    renderFileRows();
  };

  dropzone?.addEventListener('click', () => { if (!running) fileInput?.click(); });
  fileInput?.addEventListener('change', (e) => { addFiles(e.target.files); fileInput.value = ''; });
  dropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (!running) { dropzone.style.borderColor = '#EE4D2D'; dropzone.style.background = '#FFF7F5'; }
  });
  dropzone?.addEventListener('dragleave', () => {
    dropzone.style.borderColor = '#CBD5E1'; dropzone.style.background = '#F8FAFC';
  });
  dropzone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.style.borderColor = '#CBD5E1'; dropzone.style.background = '#F8FAFC';
    addFiles(e.dataTransfer?.files);
  });

  btnClear?.addEventListener('click', () => {
    if (running) return;
    selectedFiles = [];
    renderFileRows();
  });

  btnStop?.addEventListener('click', () => {
    stopRequested = true;
    btnStop.disabled = true;
    btnStop.textContent = 'Đang dừng...';
  });

  btnClose?.addEventListener('click', () => {
    stopRequested = true;
    closeModal();
    if (finishedAny) onCompleted?.();
  });

  btnStart?.addEventListener('click', async () => {
    if (running || !selectedFiles.length) return;
    running = true;
    stopRequested = false;
    finishedAny = true;
    btnStart.disabled = true;
    btnClear.disabled = true;
    btnStop.style.display = 'inline-flex';
    btnStop.disabled = false;
    btnStop.textContent = 'Dừng';

    const concurrency = Math.max(1, Math.min(5, parseInt(document.getElementById('bulk-concurrency')?.value || '3', 10) || 3));
    const runAi = document.getElementById('bulk-run-ai')?.checked ? '1' : '0';
    const jobId = jobSelect?.value || '';
    const total = selectedFiles.length;
    let done = 0;
    let okCount = 0;
    let errCount = 0;
    let sumTotalMs = 0;
    let nextIdx = 0;
    const tStart = performance.now();

    const timer = setInterval(() => {
      if (elapsedEl) elapsedEl.textContent = `${((performance.now() - tStart) / 1000).toFixed(2)}s`;
    }, 100);

    const updateTelemetry = () => {
      if (progressText) progressText.textContent = `${done} / ${total}`;
      if (barEl) barEl.style.width = `${Math.round((done / total) * 100)}%`;
      if (avgEl) avgEl.textContent = done > 0 ? `${Math.round(sumTotalMs / done)} ms` : '—';
      if (countsEl) {
        countsEl.innerHTML = `<span style="color:#047857;">${okCount} OK</span> · <span style="color:${errCount ? '#DC2626' : '#64748B'};">${errCount} Lỗi</span>`;
      }
    };

    const worker = async () => {
      while (!stopRequested) {
        const idx = nextIdx++;
        if (idx >= total) break;
        const file = selectedFiles[idx];
        const stCell = document.getElementById(`bf-st-${idx}`);
        const upCell = document.getElementById(`bf-up-${idx}`);
        const aiCell = document.getElementById(`bf-ai-${idx}`);
        if (stCell) stCell.innerHTML = '<span style="color:#2563EB;font-weight:600;">Đang xử lý...</span>';

        const fd = new FormData();
        fd.append('cv_file', file);
        if (jobId) fd.append('job_opening_id', jobId);
        fd.append('run_ai_score', runAi);
        fd.append('source', 'Bulk CV Perf Test');

        const tItem = performance.now();
        try {
          const res = await api.bulkUploadCandidateCv(fd);
          const itemMs = Math.round(performance.now() - tItem);
          sumTotalMs += itemMs;
          okCount += 1;
          if (upCell) upCell.textContent = `${res.upload_ms ?? itemMs} ms`;
          if (aiCell) aiCell.textContent = runAi === '1' ? `${res.ai_ms ?? 0} ms` : 'Tắt';
          const aiScore = res.ai_result?.ai_fit_score;
          const aiBadge = aiScore !== undefined && aiScore !== null
            ? `<span style="color:#047857;font-weight:600;">✓ ${aiScore}/100</span>`
            : `<span style="color:#047857;font-weight:600;">✓ ${esc(res.application_code || 'OK')}</span>`;
          if (stCell) stCell.innerHTML = aiBadge;
        } catch (err) {
          sumTotalMs += Math.round(performance.now() - tItem);
          errCount += 1;
          if (stCell) stCell.innerHTML = `<span style="color:#DC2626;font-weight:600;" title="${esc(err?.message || 'Lỗi')}">✕ Lỗi</span>`;
        } finally {
          done += 1;
          updateTelemetry();
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));
    clearInterval(timer);
    if (elapsedEl) elapsedEl.textContent = `${((performance.now() - tStart) / 1000).toFixed(2)}s`;
    running = false;
    btnStop.style.display = 'none';
    btnClear.disabled = false;
    btnStart.disabled = false;
    btnStart.textContent = `Chạy lại (${total} CV)`;
    btnClose.textContent = 'Đóng & Xem bảng ứng viên';
    toast(`Hoàn tất Bulk Test: ${okCount}/${total} CV thành công trong ${((performance.now() - tStart) / 1000).toFixed(2)}s`, errCount ? 'warning' : 'success');
  });
}

function buildAiMatchingRadarSVG(overallScore, axisItems) {
  const size = 300;
  const cx = 150;
  const cy = 150;
  const maxR = 86;
  const rings = [25, 50, 75, 100];
  const n = axisItems.length;

  const pt = (idx, pct, extraR = 0) => {
    const angle = (-Math.PI / 2) + (idx * 2 * Math.PI) / n;
    const r = (maxR * Math.max(8, Math.min(100, pct))) / 100 + extraR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  // Sharp octagonal spider web rings (distinct NetViet Enterprise style)
  const webPolygons = rings.map((pct, idx) => {
    const pts = axisItems.map((_, i) => pt(i, pct).map(v => v.toFixed(1)).join(',')).join(' ');
    return `<polygon points="${pts}" fill="${idx === 3 ? '#FFF7F5' : 'none'}" fill-opacity="0.65" stroke="#E2E8F0" stroke-width="${idx === 3 ? '1.3' : '1'}" stroke-dasharray="${idx === 3 ? 'none' : '2 2'}"/>`;
  }).join('');

  const dataPoints = axisItems.map((it, i) => pt(i, it.score));
  const polyPoints = dataPoints.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ');

  const spokesAndLabels = axisItems.map((it, i) => {
    const [xEnd, yEnd] = pt(i, 100);
    const [xLbl, yLbl] = pt(i, 100, 24);
    const [vx, vy] = dataPoints[i];
    const matched = it.score >= 60;
    const anchor = Math.abs(xLbl - cx) < 12 ? 'middle' : (xLbl > cx ? 'start' : 'end');
    const dy = yLbl < cy - 70 ? '-3' : (yLbl > cy + 70 ? '11' : '4');
    return `
      <line x1="${cx}" y1="${cy}" x2="${xEnd.toFixed(1)}" y2="${yEnd.toFixed(1)}" stroke="#E2E8F0" stroke-width="1"/>
      <circle cx="${vx.toFixed(1)}" cy="${vy.toFixed(1)}" r="3.6" fill="${matched ? '#EE4D2D' : '#94A3B8'}" stroke="#FFFFFF" stroke-width="1.5"/>
      <text x="${xLbl.toFixed(1)}" y="${yLbl.toFixed(1)}" dy="${dy}" text-anchor="${anchor}" font-size="10.5" font-weight="600" fill="#334155">${esc(it.label)}</text>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${size} ${size}" style="width:100%;max-width:296px;height:auto;display:block;margin:0 auto;overflow:visible;" role="img" aria-label="Biểu đồ năng lực ứng viên ${overallScore}/100">
      ${webPolygons}
      <polygon points="${polyPoints}" fill="#EE4D2D" fill-opacity="0.18" stroke="#EE4D2D" stroke-width="2" stroke-linejoin="round"/>
      ${spokesAndLabels}
      <circle cx="${cx}" cy="${cy}" r="22" fill="#FFFFFF" stroke="#EE4D2D" stroke-width="2.2"/>
      <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="13" font-weight="800" fill="#EE4D2D" style="font-variant-numeric:tabular-nums;">${overallScore}%</text>
    </svg>
  `;
}

const normalizePdfHighlightText = (value) => String(value || '')
  .normalize('NFKC')
  .replace(/\s+/g, ' ')
  .trim()
  .toLocaleLowerCase('vi');

async function renderPdfCvHighlights(containerId, cvHref, evidenceHighlights, candName) {
  const container = document.getElementById(containerId);
  if (!container || !cvHref) return false;

  try {
    const headers = {};
    if (getToken()) headers['X-Auth-Token'] = getToken();
    const response = await fetch(cvHref, { headers, credentials: 'same-origin' });
    if (!response.ok) throw new Error(`Không thể tải PDF CV (HTTP ${response.status})`);

    const pdfjs = await import('/src/vendor/pdfjs/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/src/vendor/pdfjs/pdf.worker.mjs';
    const data = new Uint8Array(await response.arrayBuffer());
    const loadingTask = pdfjs.getDocument({
      data,
      cMapUrl: '/src/vendor/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/src/vendor/pdfjs/standard_fonts/',
    });
    const pdf = await loadingTask.promise;

    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;font-size:11.5px;color:#64748B;">
        <span>${esc(candName)} · ${pdf.numPages} trang</span>
        <span>Highlight trích dẫn trực tiếp trên PDF</span>
      </div>
      <div id="ai-pdf-pages" style="display:flex;flex-direction:column;align-items:center;gap:10px;"></div>
    `;
    const pagesContainer = container.querySelector('#ai-pdf-pages');

    let textMatches = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.min(1.45, 620 / baseViewport.width);
      const viewport = page.getViewport({ scale });
      const pageWrap = document.createElement('div');
      pageWrap.style.cssText = `position:relative;width:${viewport.width}px;height:${viewport.height}px;background:#fff;border:1px solid #CBD5E1;border-radius:6px;box-shadow:0 2px 8px rgba(15,23,42,0.08);overflow:hidden;`;
      pageWrap.dataset.pdfPage = String(pageNumber);

      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width * (globalThis.devicePixelRatio || 1));
      canvas.height = Math.ceil(viewport.height * (globalThis.devicePixelRatio || 1));
      canvas.style.cssText = `width:${viewport.width}px;height:${viewport.height}px;display:block;`;
      const context = canvas.getContext('2d', { alpha: false });
      context.setTransform((globalThis.devicePixelRatio || 1), 0, 0, (globalThis.devicePixelRatio || 1), 0, 0);
      await page.render({ canvasContext: context, viewport }).promise;
      pageWrap.appendChild(canvas);

      const textContent = await page.getTextContent();
      const items = (textContent.items || []).filter(item => typeof item.str === 'string');

      for (const highlight of evidenceHighlights) {
        const quote = normalizePdfHighlightText(highlight.quote);
        if (!quote) continue;
        let matchedItems = items.filter(item => normalizePdfHighlightText(item.str).includes(quote));

        if (!matchedItems.length && quote.length >= 12) {
          let combined = '';
          const itemRanges = [];
          items.forEach((item, index) => {
            const before = combined.length;
            combined += (combined ? ' ' : '') + normalizePdfHighlightText(item.str);
            itemRanges[index] = [before, combined.length];
          });
          const matchStart = combined.indexOf(quote);
          if (matchStart >= 0) {
            const matchEnd = matchStart + quote.length;
            matchedItems = items.filter((_, index) => {
              const [start, end] = itemRanges[index];
              return end >= matchStart && start <= matchEnd;
            });
          }
        }

        const st = ['gap', 'warning'].includes(highlight.sentiment)
          ? (highlight.sentiment === 'gap'
            ? { bg: 'rgba(239,68,68,0.28)', border: '#EF4444' }
            : { bg: 'rgba(245,158,11,0.28)', border: '#F59E0B' })
          : { bg: 'rgba(16,185,129,0.24)', border: '#10B981' };

        matchedItems.forEach(item => {
          const tx = pdfjs.Util.transform(viewport.transform, item.transform);
          const itemHeight = Math.max(6, Math.abs(tx[3]) || item.height || 10);
          const itemWidth = Math.max(8, item.width || 20);
          const p1 = viewport.convertToViewportPoint(tx[4], tx[5]);
          const p2 = viewport.convertToViewportPoint(tx[4] + itemWidth, tx[5] + itemHeight);
          const left = Math.min(p1[0], p2[0]);
          const top = Math.min(p1[1], p2[1]);
          const width = Math.abs(p2[0] - p1[0]);
          const height = Math.abs(p2[1] - p1[1]);
          const overlay = document.createElement('div');
          overlay.className = 'ai-pdf-highlight';
          overlay.dataset.evId = highlight.id;
          overlay.title = `${highlight.criterion}: ${highlight.note || highlight.quote}`;
          overlay.style.cssText = `position:absolute;left:${left.toFixed(2)}px;top:${top.toFixed(2)}px;width:${width.toFixed(2)}px;height:${height.toFixed(2)}px;background:${st.bg};border-bottom:2px solid ${st.border};border-radius:2px;cursor:pointer;pointer-events:auto;z-index:5;`;
          overlay.addEventListener('mouseenter', () => {
            document.querySelectorAll('.ai-pdf-highlight, .ai-ev-card').forEach(el => el.classList.toggle('active', el.dataset.evId === highlight.id));
          });
          overlay.addEventListener('click', () => {
            document.querySelector(`.ai-ev-card[data-ev-id="${highlight.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          });
          pageWrap.appendChild(overlay);
          textMatches++;
        });
      }

      if (pageNumber === 1) {
        evidenceHighlights.forEach((highlight, index) => {
          if (!Array.isArray(highlight.bbox) || highlight.bbox.length !== 4) return;
          if (pageWrap.querySelector(`.ai-pdf-highlight[data-ev-id="${highlight.id}"]`)) return;
          const [ymin, xmin, ymax, xmax] = highlight.bbox.map(Number);
          if (![ymin, xmin, ymax, xmax].every(Number.isFinite)) return;
          const left = xmin / 10;
          const top = ymin / 10;
          const width = Math.max(4, xmax / 10 - left);
          const height = Math.max(2, ymax / 10 - top);
          const st = highlight.sentiment === 'gap'
            ? { bg: 'rgba(239,68,68,0.18)', border: '#EF4444' }
            : highlight.sentiment === 'warning'
              ? { bg: 'rgba(245,158,11,0.18)', border: '#F59E0B' }
              : { bg: 'rgba(16,185,129,0.18)', border: '#10B981' };
          const overlay = document.createElement('div');
          overlay.className = 'ai-pdf-highlight';
          overlay.dataset.evId = highlight.id;
          overlay.title = `${highlight.criterion}: ${highlight.note || highlight.quote}`;
          overlay.style.cssText = `position:absolute;left:${left}%;top:${top}%;width:${width}%;height:${height}%;background:${st.bg};border-bottom:2px solid ${st.border};border-radius:2px;cursor:pointer;z-index:5;`;
          pageWrap.appendChild(overlay);
          textMatches++;
        });
      }

      pagesContainer.appendChild(pageWrap);
    }

    return true;
  } catch (err) {
    container.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:8px;">
        <div style="padding:8px 10px;border-radius:8px;background:#FEF2F2;border:1px solid #FECACA;color:#991B1B;font-size:11.5px;line-height:1.45;">
          Không thể dựng highlight trực tiếp trên PDF: ${esc(err.message || 'Lỗi không xác định')}
        </div>
        <iframe src="${esc(cvHref)}" style="width:100%;height:440px;border:1px solid #E2E8F0;border-radius:6px;background:#fff;" title="CV ${esc(candName)}"></iframe>
      </div>
    `;
    return false;
  }
}

function openAiEvaluationModal(cand, onRescored, { initialTab = 'scorecard' } = {}) {
  const score = Number(cand.ai_fit_score ?? 0);
  const skills = String(cand.ai_skills || '').split(',').map(s => s.trim()).filter(Boolean);
  const overBudget = Number(cand.salary_over_budget) === 1;
  const cvHref = cand.cv_storage_key ? `/api/candidates/${cand.id}/cv` : (cand.cv_url || '');
  const cvDisplayName = cand.cv_original_filename || (cand.cv_url ? 'Link CV đính kèm' : 'Chưa đính kèm tệp CV');

  let parsedCriteria = null;
  if (cand.ai_criteria_json) {
    try { parsedCriteria = JSON.parse(cand.ai_criteria_json); } catch (_) {}
  }
  const s = parsedCriteria?.scores || {};
  const handsOn = cand.hands_on_months !== null && cand.hands_on_months !== undefined && cand.hands_on_months !== '' ? Number(cand.hands_on_months) : null;
  const eduMap = { student: 'Đang là sinh viên', fresh_grad: 'Mới tốt nghiệp', graduated: 'Đã tốt nghiệp ĐH/CĐ', unknown: 'Chưa khai báo rõ' };
  const eduLabel = eduMap[String(cand.education_status || 'unknown').toLowerCase()] || 'Chưa khai báo rõ';

  const axisItems = [
    { key: 'skills', label: 'Kỹ năng lõi', score: Number(s.skills ?? score) },
    { key: 'relevant_experience', label: 'Thực chiến', score: Number(s.relevant_experience ?? (cand.has_relevant_experience === 0 ? 25 : score)) },
    { key: 'experience_years', label: 'Thâm niên', score: Number(s.experience_years ?? (handsOn !== null ? Math.min(100, handsOn * 6) : Math.max(25, score - 10))) },
    { key: 'industry', label: 'Chuyên môn', score: Number(s.industry ?? score) },
    { key: 'job_title', label: 'Khớp vị trí', score: Number(s.job_title ?? score) },
    { key: 'salary', label: 'Ngân sách', score: Number(s.salary ?? (overBudget ? 35 : 90)) },
    { key: 'education', label: 'Học vấn', score: Number(s.education ?? (cand.education_status === 'student' ? 45 : 80)) },
    { key: 'location', label: 'Khu vực', score: Number(s.location ?? 85) },
  ];

  const missingSkills = Array.isArray(parsedCriteria?.missing_skills) ? parsedCriteria.missing_skills : [];
  const evidenceHighlights = Array.isArray(parsedCriteria?.evidence_highlights) ? parsedCriteria.evidence_highlights : [];
  const isImageCv = Boolean(
    cvHref && (
      String(cand.cv_content_type || '').toLowerCase().startsWith('image/') ||
      /\.(png|jpg|jpeg|webp)$/i.test(String(cand.cv_original_filename || cand.cv_url || ''))
    )
  );
  const isPdfCv = Boolean(
    cvHref && (
      String(cand.cv_content_type || '').toLowerCase() === 'application/pdf' ||
      /\.pdf(?:$|[?#])/i.test(String(cand.cv_original_filename || cand.cv_url || ''))
    )
  );
  const sentimentStyle = (sent) => {
    if (sent === 'gap') return { color: '#DC2626', bg: 'rgba(239,68,68,0.16)', cardBg: '#FEF2F2', border: '#EF4444', label: 'Thiếu / Rủi ro' };
    if (sent === 'warning') return { color: '#D97706', bg: 'rgba(245,158,11,0.18)', cardBg: '#FFFBEB', border: '#F59E0B', label: 'Cần kiểm chứng' };
    return { color: '#059669', bg: 'rgba(16,185,129,0.18)', cardBg: '#ECFDF5', border: '#10B981', label: 'Khớp JD' };
  };
  const locationLabel = parsedCriteria?.location_label || 'TP. Hồ Chí Minh';
  const verdictTone = score >= 75
    ? { bg: '#ECFDF5', border: '#A7F3D0', color: '#047857', label: cand.ai_recommendation || 'Đề xuất phỏng vấn' }
    : score >= 50
      ? { bg: '#FFFBEB', border: '#FDE68A', color: '#B45309', label: cand.ai_recommendation || 'Cần cân nhắc thêm' }
      : { bg: '#FEF2F2', border: '#FECACA', color: '#DC2626', label: cand.ai_recommendation || 'Chưa đạt yêu cầu' };

  const metricBar = (label, valueText, pct, warn = false) => {
    const barColor = warn ? '#EF4444' : (pct >= 75 ? '#10B981' : pct >= 50 ? '#F59E0B' : '#94A3B8');
    return `
      <div style="display:flex;flex-direction:column;gap:4px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;">
          <span style="color:#475569;font-weight:500;">${label}</span>
          <span style="color:#0F172A;font-weight:600;font-variant-numeric:tabular-nums;">${valueText}</span>
        </div>
        <div style="height:5px;border-radius:9999px;background:#F1F5F9;overflow:hidden;">
          <div style="height:100%;width:${Math.max(4, Math.min(100, pct))}%;background:${barColor};border-radius:9999px;"></div>
        </div>
      </div>
    `;
  };

  openModal(`Phiếu Sàng lọc Năng lực AI — ${cand.name}`, `
    <style>
      .ai-ev-box { position:absolute; border-radius:3px; cursor:pointer; transition:all 0.15s ease; box-sizing:border-box; box-shadow:inset 0 -2px 0 rgba(15,23,42,0.12); }
      .ai-ev-box:hover, .ai-ev-box.active { z-index:15; outline:2px solid #0F172A; outline-offset:2px; filter:saturate(1.18); }
      .ai-ev-num { position:absolute; top:-9px; left:-9px; width:18px; height:18px; border-radius:9999px; color:#fff; font-size:10px; font-weight:800; display:inline-flex; align-items:center; justify-content:center; box-shadow:0 1px 4px rgba(15,23,42,0.25); }
      .ai-ev-card { padding:10px 12px; border-radius:9px; border:1px solid #E2E8F0; background:#fff; cursor:pointer; transition:border-color 0.15s, background 0.15s, box-shadow 0.15s; }
      .ai-ev-card:hover, .ai-ev-card.active { border-color:#94A3B8; background:#F8FAFC; box-shadow:0 0 0 2px rgba(148,163,184,0.16); }
      .ai-pdf-highlight { transition:filter 0.12s ease, outline 0.12s ease; }
      .ai-pdf-highlight:hover, .ai-pdf-highlight.active { filter:saturate(1.35); outline:2px solid #0F172A; outline-offset:1px; z-index:12 !important; }
      .ai-text-highlight { border-radius:4px; box-decoration-break:clone; -webkit-box-decoration-break:clone; padding:1px 3px; }
      .ai-modal-tab { height:32px; padding:0 12px; border-radius:7px; border:1px solid transparent; background:transparent; color:#475569; font-size:12.5px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; gap:6px; transition:all 0.12s; }
      .ai-modal-tab.active { background:#FFFFFF; color:#0F172A; border-color:#E2E8F0; box-shadow:0 1px 2px rgba(15,23,42,0.06); }
    </style>
    <div style="display:flex;flex-direction:column;gap:14px;">
      <!-- Top HR Summary Strip + 2-Tab Switcher -->
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 12px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;">
        <div style="display:inline-flex;align-items:center;gap:4px;padding:3px;border-radius:9px;background:#F1F5F9;">
          <button type="button" class="ai-modal-tab active" data-ai-tab="scorecard">${icon('barChart3', 'xs')} <span>Bản đồ năng lực &amp; Tiêu chí</span></button>
          <button type="button" class="ai-modal-tab" data-ai-tab="highlighter">${icon('eye', 'xs')} <span>Soi CV &amp; Highlight bằng chứng (${evidenceHighlights.length})</span></button>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 10px;border-radius:9999px;background:${verdictTone.bg};border:1px solid ${verdictTone.border};color:${verdictTone.color};font-size:12px;font-weight:700;">
            ${icon('sparkles', 'xs')} <span>${esc(verdictTone.label)} (${score}%)</span>
          </span>
          <span style="font-size:11.5px;color:#64748B;font-variant-numeric:tabular-nums;">${cand.application_code ? esc(cand.application_code) : ''}</span>
        </div>
      </div>

      <!-- TAB 1: SCORECARD & OCTAGONAL RADAR -->
      <div id="ai-tab-scorecard" style="display:flex;flex-direction:column;gap:14px;">

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(275px,1fr));gap:16px;align-items:start;">
        <!-- Left: NetViet Octagonal Talent Radar -->
        <div style="padding:16px;border-radius:12px;background:#FFFFFF;border:1px solid #E2E8F0;display:flex;flex-direction:column;align-items:center;gap:10px;">
          <div style="width:100%;display:flex;align-items:center;justify-content:space-between;">
            <span style="font-size:11.5px;font-weight:700;color:#0F172A;text-transform:uppercase;letter-spacing:0.04em;">Bản đồ năng lực (8 tiêu chí)</span>
            <span style="font-size:11px;font-weight:600;color:#EE4D2D;background:#FFF3F0;border:1px solid #FECACA;padding:1px 7px;border-radius:9999px;">NetViet AI</span>
          </div>
          ${buildAiMatchingRadarSVG(score, axisItems)}
          <div style="width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:8px;border-top:1px solid #F1F5F9;">
            <span style="font-size:11.5px;color:#64748B;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(cvDisplayName)}">${icon('fileText', 'xs')} ${esc(cvDisplayName)}</span>
            <button type="button" id="btn-modal-rescore-ai" class="rc-btn-outline" style="height:28px;font-size:12px;padding:0 10px;flex-shrink:0;">
              ${icon('refreshCw', 'xs')} <span>Chấm lại AI</span>
            </button>
          </div>
        </div>

        <!-- Right: HR Decision Scorecard -->
        <div style="display:flex;flex-direction:column;gap:12px;max-height:400px;overflow-y:auto;padding-right:4px;">
          <div style="font-size:11.5px;font-weight:700;color:#0F172A;text-transform:uppercase;letter-spacing:0.04em;padding-bottom:6px;border-bottom:1px solid #E2E8F0;">
            Tiêu chí sàng lọc HCNS &amp; Trưởng phòng
          </div>

          <div style="display:flex;flex-direction:column;gap:9px;">
            ${metricBar('Kỹ năng lõi theo JD', `${axisItems[0].score}%`, axisItems[0].score)}
            ${metricBar('Kinh nghiệm thực chiến', cand.has_relevant_experience === 1 ? 'Đáp ứng' : cand.has_relevant_experience === 0 ? 'Chưa có' : `${axisItems[1].score}%`, axisItems[1].score, cand.has_relevant_experience === 0)}
            ${metricBar('Ngân sách & Lương kỳ vọng', `${overBudget ? 'Vượt trần BGĐ' : 'Trong ngân sách'}${cand.expected_salary ? ` (${esc(cand.expected_salary)})` : ''}`, axisItems[5].score, overBudget)}
            ${metricBar('Trình độ học vấn', esc(eduLabel), axisItems[6].score, cand.education_status === 'student')}
            ${metricBar('Khu vực làm việc', esc(locationLabel), axisItems[7].score)}
          </div>

          ${skills.length ? `
            <div style="display:flex;flex-direction:column;gap:6px;padding-top:8px;border-top:1px solid #F1F5F9;">
              <div style="font-size:11px;font-weight:700;color:#047857;text-transform:uppercase;letter-spacing:0.04em;">Điểm mạnh đáp ứng JD (${skills.length})</div>
              <div style="display:flex;flex-wrap:wrap;gap:5px;">
                ${skills.map(sk => `<span class="rc-badge rc-badge-success">${esc(sk)}</span>`).join('')}
              </div>
            </div>
          ` : ''}

          ${missingSkills.length ? `
            <div style="display:flex;flex-direction:column;gap:6px;padding-top:8px;border-top:1px solid #F1F5F9;">
              <div style="font-size:11px;font-weight:700;color:#B45309;text-transform:uppercase;letter-spacing:0.04em;">Điểm cần kiểm chứng khi phỏng vấn (${missingSkills.length})</div>
              <div style="display:flex;flex-wrap:wrap;gap:5px;">
                ${missingSkills.map(sk => `<span class="rc-badge rc-badge-outline" style="color:#B45309;border-color:#FDE68A;background:#FFFBEB;">${esc(sk)}</span>`).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      </div>

      <div style="padding:11px 14px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;">
        <div style="font-size:11.5px;font-weight:700;color:#334155;text-transform:uppercase;margin-bottom:4px;">Nhận xét &amp; Khuyến nghị cho nhà tuyển dụng</div>
        <div style="font-size:13px;line-height:1.6;color:#1E293B;white-space:pre-line;">${esc(cand.ai_summary || 'Chưa có tóm tắt chi tiết.')}</div>
      </div>

      ${cand.alt_position_suggested ? `
        <div style="padding:9px 12px;border-radius:8px;background:#FFF7F5;border:1px solid #FECACA;font-size:12.5px;color:#9A3412;">
          <strong>Đề xuất điều chuyển vị trí phù hợp hơn:</strong> ${esc(cand.alt_position_suggested)}
        </div>
      ` : ''}
      </div>

      <!-- TAB 2: TURNITIN-STYLE CV EVIDENCE HIGHLIGHTER -->
      <div id="ai-tab-highlighter" style="display:none;">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px;align-items:start;">
          <!-- Left: Live CV Document with Bounding Box Overlays -->
          <div style="border:1px solid #E2E8F0;border-radius:10px;background:#F8FAFC;padding:10px;max-height:470px;overflow-y:auto;">
            ${cvHref
              ? (isImageCv
                ? `<div id="ai-cv-stage" style="position:relative;width:100%;display:inline-block;border-radius:6px;overflow:hidden;border:1px solid #E2E8F0;background:#fff;">
                     <img src="${esc(cvHref)}" alt="CV ${esc(cand.name)}" style="width:100%;height:auto;display:block;"/>
                     ${evidenceHighlights.map((h, i) => {
                       if (!Array.isArray(h.bbox) || h.bbox.length !== 4) return '';
                       const st = sentimentStyle(h.sentiment);
                       const [ymin, xmin, ymax, xmax] = h.bbox;
                       const top = (ymin / 10).toFixed(2);
                       const left = (xmin / 10).toFixed(2);
                       const height = Math.max(2, (ymax - ymin) / 10).toFixed(2);
                       const width = Math.max(4, (xmax - xmin) / 10).toFixed(2);
                       return `
                         <div class="ai-ev-box" data-ev-id="${esc(h.id)}" title="${esc(h.criterion)}: ${esc(h.note)}"
                              style="top:${top}%;left:${left}%;width:${width}%;height:${height}%;background:${st.bg};border:none;">
                           <span class="ai-ev-num" style="background:${st.border};">${i + 1}</span>
                         </div>
                       `;
                     }).join('')}
                   </div>`
                : (isPdfCv
                  ? `<div id="ai-pdf-cv-stage" style="width:100%;max-height:470px;overflow:auto;border:1px solid #E2E8F0;border-radius:10px;background:#F1F5F9;padding:10px;">
                       <div style="padding:24px 12px;text-align:center;color:#64748B;font-size:12.5px;">Đang dựng PDF và highlight bằng chứng...</div>
                     </div>`
                  : `<iframe src="${esc(cvHref)}" style="width:100%;height:440px;border:1px solid #E2E8F0;border-radius:6px;background:#fff;" title="CV ${esc(cand.name)}"></iframe>`))
              : `<div style="padding:36px 16px;text-align:center;color:#94A3B8;font-size:13px;">Ứng viên chưa đính kèm tệp CV để soi trực tiếp.</div>`}
          </div>

          <!-- Right: Synchronized AI Evidence Findings Sidebar -->
          <div style="display:flex;flex-direction:column;gap:8px;max-height:470px;overflow-y:auto;padding-right:2px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:6px;border-bottom:1px solid #E2E8F0;">
              <span style="font-size:11.5px;font-weight:700;color:#0F172A;text-transform:uppercase;letter-spacing:0.04em;">Dẫn chứng AI trích xuất từ CV</span>
              <span style="font-size:11px;color:#64748B;">${isImageCv || isPdfCv ? 'Di chuột / bấm để soi vị trí trực tiếp trên CV' : 'Xem bằng chứng bên dưới'}</span>
            </div>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:2px 0 4px;">
              <span style="display:inline-flex;align-items:center;gap:5px;font-size:10.5px;color:#475569;"><span style="width:10px;height:10px;border-radius:3px;background:#10B98133;border:1px solid #10B981;"></span>Khớp JD</span>
              <span style="display:inline-flex;align-items:center;gap:5px;font-size:10.5px;color:#475569;"><span style="width:10px;height:10px;border-radius:3px;background:#F59E0B33;border:1px solid #F59E0B;"></span>Cần kiểm chứng</span>
              <span style="display:inline-flex;align-items:center;gap:5px;font-size:10.5px;color:#475569;"><span style="width:10px;height:10px;border-radius:3px;background:#EF444433;border:1px solid #EF4444;"></span>Thiếu / Rủi ro</span>
            </div>
            ${evidenceHighlights.length
              ? evidenceHighlights.map((h, i) => {
                  const st = sentimentStyle(h.sentiment);
                  return `
                    <div class="ai-ev-card" data-ev-id="${esc(h.id)}">
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px;">
                        <div style="display:inline-flex;align-items:center;gap:6px;">
                          <span style="width:18px;height:18px;border-radius:9999px;background:${st.border};color:#fff;font-size:10.5px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;">${i + 1}</span>
                          <span style="font-size:12px;font-weight:700;color:#0F172A;">${esc(h.criterion)}</span>
                        </div>
                        <span style="font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:9999px;background:${st.cardBg};color:${st.color};border:1px solid ${st.border}44;">${st.label}</span>
                      </div>
                      ${h.quote ? `<div style="font-size:11.5px;line-height:1.55;color:#334155;margin-bottom:5px;">"<mark class="ai-text-highlight" style="background:${st.bg};color:#1E293B;border-bottom:1.5px solid ${st.border};">${esc(h.quote)}</mark>"</div>` : ''}
                      ${h.note ? `<div style="font-size:12px;color:#475569;line-height:1.45;">${esc(h.note)}</div>` : ''}
                    </div>
                  `;
                }).join('')
              : `<div style="padding:20px 14px;border-radius:10px;border:1px dashed #CBD5E1;background:#F8FAFC;text-align:center;display:flex;flex-direction:column;align-items:center;gap:10px;">
                   <div style="font-size:12.5px;color:#475569;line-height:1.5;">Hồ sơ này được chấm trước khi bật tính năng <strong>Highlight tọa độ CV</strong>. Bấm nút bên dưới để Gemini Vision quét và khoanh vùng trực tiếp trên CV!</div>
                   <button type="button" id="btn-scan-highlights" class="btn-primary btn-sm" style="height:32px;">${icon('sparkles', 'xs')} <span>Quét &amp; Highlight CV bằng AI</span></button>
                 </div>`}
          </div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding-top:6px;border-top:1px solid #E2E8F0;">
        <div>
          ${cvHref
            ? `<a href="${esc(cvHref)}" target="_blank" rel="noopener" class="btn-secondary btn-sm" style="text-decoration:none;display:inline-flex;align-items:center;gap:5px;">${icon('fileText', 'xs')} <span>Mở file CV gốc</span></a>`
            : `<span style="font-size:12px;color:#94A3B8;">Ứng viên chưa đính kèm tệp CV</span>`}
        </div>
        <button type="button" class="btn-primary btn-sm" id="btn-close-ai-detail">Đóng</button>
      </div>
    </div>
  `);

  document.getElementById('btn-close-ai-detail')?.addEventListener('click', closeModal);
  if (isPdfCv) {
    requestAnimationFrame(() => {
      renderPdfCvHighlights('ai-pdf-cv-stage', cvHref, evidenceHighlights, cand.name);
    });
  }

  // Switch between Scorecard tab & Turnitin-style CV Evidence Highlighter tab
  document.querySelectorAll('.ai-modal-tab').forEach(tabBtn => {
    tabBtn.addEventListener('click', () => {
      const target = tabBtn.dataset.aiTab;
      document.querySelectorAll('.ai-modal-tab').forEach(b => b.classList.toggle('active', b === tabBtn));
      const scEl = document.getElementById('ai-tab-scorecard');
      const hlEl = document.getElementById('ai-tab-highlighter');
      if (scEl) scEl.style.display = target === 'scorecard' ? 'flex' : 'none';
      if (hlEl) hlEl.style.display = target === 'highlighter' ? 'block' : 'none';
    });
  });
  if (initialTab === 'highlighter') {
    document.querySelector('.ai-modal-tab[data-ai-tab="highlighter"]')?.click();
  }

  // Two-way synchronized highlighting between CV bounding boxes & Evidence cards
  const setActiveEvidence = (evId, scrollTarget = null) => {
    document.querySelectorAll('.ai-ev-box, .ai-pdf-highlight, .ai-ev-card').forEach(el => {
      el.classList.toggle('active', el.dataset.evId === evId);
    });
    if (scrollTarget === 'box') {
      (document.querySelector(`.ai-pdf-highlight[data-ev-id="${evId}"]`) ||
        document.querySelector(`.ai-ev-box[data-ev-id="${evId}"]`))?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (scrollTarget === 'card') {
      document.querySelector(`.ai-ev-card[data-ev-id="${evId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };
  document.querySelectorAll('.ai-ev-card').forEach(card => {
    card.addEventListener('mouseenter', () => setActiveEvidence(card.dataset.evId));
    card.addEventListener('click', () => setActiveEvidence(card.dataset.evId, 'box'));
  });
  document.querySelectorAll('.ai-ev-box').forEach(box => {
    box.addEventListener('mouseenter', () => setActiveEvidence(box.dataset.evId));
    box.addEventListener('click', () => setActiveEvidence(box.dataset.evId, 'card'));
  });

  const triggerRescore = async (btn, defaultHtml, targetTab = 'scorecard') => {
    btn.disabled = true;
    btn.textContent = 'Đang quét AI...';
    try {
      const res = await api.scoreCandidateAi(cand.id);
      if (res.ok) {
        toast(`Đã chấm & trích xuất ${res.ai_criteria?.evidence_highlights?.length || 0} vùng highlight CV (${res.ai_fit_score}/100)`, 'success');
        const updatedCand = {
          ...cand,
          ai_fit_score: res.ai_fit_score ?? cand.ai_fit_score,
          ai_recommendation: res.ai_recommendation ?? cand.ai_recommendation,
          ai_summary: res.ai_summary ?? cand.ai_summary,
          ai_skills: res.ai_skills ?? cand.ai_skills,
          ai_criteria: res.ai_criteria ?? cand.ai_criteria,
          ai_criteria_json: res.ai_criteria ? JSON.stringify(res.ai_criteria) : cand.ai_criteria_json,
          alt_position_suggested: res.alt_position_suggested ?? cand.alt_position_suggested,
          salary_over_budget: res.salary_over_budget ?? cand.salary_over_budget,
          education_status: res.education_status ?? cand.education_status,
          hands_on_months: res.hands_on_months ?? cand.hands_on_months,
          has_relevant_experience: res.has_relevant_experience ?? cand.has_relevant_experience,
          shortlist_status: res.shortlist_status ?? cand.shortlist_status,
        };
        onRescored?.();
        openAiEvaluationModal(updatedCand, onRescored, { initialTab: targetTab });
      } else {
        toast(`Lỗi chấm lại: ${res.ai_score_error || res.error}`, 'error');
        btn.disabled = false;
        btn.innerHTML = defaultHtml;
      }
    } catch (err) {
      toast(err.message || 'Lỗi chấm lại AI', 'error');
      btn.disabled = false;
      btn.innerHTML = defaultHtml;
    }
  };

  document.getElementById('btn-modal-rescore-ai')?.addEventListener('click', (e) => {
    triggerRescore(e.currentTarget, `${icon('refreshCw', 'xs')} <span>Chấm lại AI</span>`, 'scorecard');
  });
  document.getElementById('btn-scan-highlights')?.addEventListener('click', (e) => {
    triggerRescore(e.currentTarget, `${icon('sparkles', 'xs')} <span>Quét &amp; Highlight CV bằng AI</span>`, 'highlighter');
  });
}

function openJobForm(onSaved, existingJob = null) {
  const isEdit = Boolean(existingJob && existingJob.id);
  openModal(isEdit ? `Chỉnh sửa vị trí — ${existingJob.title}` : 'Đăng vị trí tuyển dụng công khai', `
    <form id="job-modal-form" style="display:flex;flex-direction:column;gap:12px;">
      <div>
        <label class="field-label">Tên vị trí *</label>
        <input id="jf-title" class="input" required value="${esc(existingJob?.title || '')}" placeholder="VD: Chuyên viên SEO & Content Marketing" style="width:100%;"/>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <div>
          <label class="field-label">Phòng ban</label>
          <select id="jf-dept" class="input" style="width:100%;">
            ${DEPT_LIST.map(d => `<option value="${esc(d)}" ${existingJob?.department === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="field-label">Mức lương</label>
          <input id="jf-salary" class="input" value="${esc(existingJob?.salary_range || '15 – 22 triệu')}" style="width:100%;"/>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <div>
          <label class="field-label">Địa điểm làm việc</label>
          <input id="jf-location" class="input" value="${esc(existingJob?.location || 'TP. Hồ Chí Minh (Văn phòng)')}" style="width:100%;"/>
        </div>
        <div>
          <label class="field-label">Hình thức</label>
          <input id="jf-type" class="input" value="${esc(existingJob?.employment_type || 'Toàn thời gian')}" style="width:100%;"/>
        </div>
      </div>
      <div>
        <label class="field-label">Mô tả công việc</label>
        ${richTextFieldHTML({
          id: 'jf-desc',
          placeholder: 'Dùng thanh định dạng bên trên (**in đậm**, - danh sách, ### tiêu đề) hoặc bấm + Mẫu nhanh...',
          value: existingJob?.description || '',
          rows: 4,
          preset: 'desc',
        })}
      </div>
      <div>
        <label class="field-label">Yêu cầu ứng viên</label>
        ${richTextFieldHTML({
          id: 'jf-req',
          placeholder: 'Nhập yêu cầu kỹ năng, kinh nghiệm & quyền lợi. Bấm Xem trước để kiểm tra hiển thị...',
          value: existingJob?.requirements || '',
          rows: 4,
          preset: 'req',
        })}
      </div>
      <div style="border:1px solid #E2E8F0;border-radius:10px;padding:12px 14px;background:#F8FAFC;display:flex;flex-direction:column;gap:10px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div>
            <div style="font-size:13px;font-weight:600;color:#0F172A;">Sàng lọc tự động &amp; Hẹn giờ từ chối (n8n Wait)</div>
            <div style="font-size:11.5px;color:#64748B;">Tự động gắn nhãn Shortlisted hoặc hẹn giờ gửi mail từ chối &amp; xóa cứng qua n8n Wait node.</div>
          </div>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:500;color:#0F172A;cursor:pointer;">
            <input type="checkbox" id="jf-auto-screen" ${(existingJob?.auto_screen_enabled ?? 1) ? 'checked' : ''}/>
            <span>Bật sàng lọc</span>
          </label>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:#334155;cursor:pointer;padding:6px 8px;border-radius:7px;background:#fff;border:1px solid #E2E8F0;">
            <input type="checkbox" id="jf-reject-students" ${Number(existingJob?.reject_current_students || 0) === 1 ? 'checked' : ''}/>
            <span>Loại sinh viên đang đi học</span>
          </label>
          <div>
            <label class="field-label" style="font-size:11.5px;">KN thực chiến tối thiểu (tháng)</label>
            <input id="jf-min-months" type="number" min="0" max="120" class="input" value="${Number(existingJob?.min_hands_on_months ?? 0)}" style="width:100%;height:34px;"/>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;">
          <div>
            <label class="field-label" style="font-size:11.5px;">Shortlist khi AI Fit ≥</label>
            <input id="jf-min-ai" type="number" min="0" max="100" class="input" value="${Number(existingJob?.min_ai_fit_shortlist ?? 75)}" style="width:100%;height:34px;"/>
          </div>
          <div>
            <label class="field-label" style="font-size:11.5px;">Tự động loại khi AI Fit &lt;</label>
            <input id="jf-max-reject" type="number" min="0" max="100" class="input" value="${Number(existingJob?.max_ai_fit_auto_reject ?? 40)}" style="width:100%;height:34px;"/>
          </div>
          <div>
            <label class="field-label" style="font-size:11.5px;">Hẹn giờ từ chối (giờ)</label>
            <input id="jf-delay-hours" type="number" min="0" max="168" class="input" value="${Number(existingJob?.auto_reject_delay_hours ?? 24)}" style="width:100%;height:34px;"/>
          </div>
        </div>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn-secondary btn-sm" id="jf-cancel">Hủy</button>
        <button type="submit" class="btn-primary btn-sm">${isEdit ? 'Lưu thay đổi' : 'Đăng tin tuyển dụng'}</button>
      </div>
    </form>
  `, 'lg');
  const formEl = document.getElementById('job-modal-form');
  if (formEl) bindRichTextEditors(formEl);
  document.getElementById('jf-cancel')?.addEventListener('click', closeModal);
  formEl?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      title: document.getElementById('jf-title').value.trim(),
      department: document.getElementById('jf-dept').value,
      salary_range: document.getElementById('jf-salary').value.trim(),
      location: document.getElementById('jf-location').value.trim(),
      employment_type: document.getElementById('jf-type').value.trim(),
      description: document.getElementById('jf-desc').value.trim(),
      requirements: document.getElementById('jf-req').value.trim(),
      status: existingJob?.status || 'open',
      auto_screen_enabled: document.getElementById('jf-auto-screen')?.checked ? 1 : 0,
      reject_current_students: document.getElementById('jf-reject-students')?.checked ? 1 : 0,
      min_hands_on_months: Math.max(0, parseInt(document.getElementById('jf-min-months')?.value || '0', 10) || 0),
      min_ai_fit_shortlist: Math.min(100, Math.max(0, parseInt(document.getElementById('jf-min-ai')?.value || '75', 10) || 75)),
      max_ai_fit_auto_reject: Math.min(100, Math.max(0, parseInt(document.getElementById('jf-max-reject')?.value || '40', 10) || 40)),
      auto_reject_delay_hours: Math.max(0, parseInt(document.getElementById('jf-delay-hours')?.value || '24', 10) || 0),
    };
    try {
      if (isEdit) {
        await api.updateRecruitmentJob(existingJob.id, payload);
        toast('Đã cập nhật vị trí tuyển dụng!', 'success');
      } else {
        await api.createRecruitmentJob(payload);
        toast('Đã đăng vị trí tuyển dụng lên trang công khai!', 'success');
      }
      closeModal();
      onSaved?.();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
