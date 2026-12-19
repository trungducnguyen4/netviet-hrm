// ════════════════════════════════════════════════════════════════════════════
//  Role Permission Matrix (#/permissions) — Nhóm quyền & Ma trận phân quyền
// ════════════════════════════════════════════════════════════════════════════
import { esc, toast } from '../utils.js?v=20261209-recruitment-v1';

const STORAGE_KEY = 'nv_role_matrix_v1';
const ACTIONS = [
  { key: 'view', label: 'Xem' },
  { key: 'create', label: 'Thêm' },
  { key: 'edit', label: 'Sửa' },
  { key: 'delete', label: 'Xóa' },
  { key: 'approve', label: 'Duyệt' },
];

const FEATURE_GROUPS = [
  {
    group: 'Hệ thống',
    items: [
      { key: 'settings', label: 'Cài đặt hệ thống' },
      { key: 'permissions', label: 'Phân quyền' },
      { key: 'audit_logs', label: 'Nhật ký kiểm toán' },
      { key: 'rag_control', label: 'Kiểm soát RAG AI' },
      { key: 'db_admin', label: 'Database Admin' },
    ],
  },
  {
    group: 'Nhân sự',
    items: [
      { key: 'attendance', label: 'Chấm công' },
      { key: 'leave', label: 'Nghỉ phép / WFH / OT' },
      { key: 'tasks', label: 'Công việc (Tasks)' },
      { key: 'payslip', label: 'Phiếu lương cá nhân' },
      { key: 'evaluation', label: 'Đánh giá hiệu suất' },
      { key: 'handover', label: 'Bàn giao dự án & tài khoản' },
    ],
  },
  {
    group: 'Quản lý công ty',
    items: [
      { key: 'users', label: 'Nhân viên' },
      { key: 'recruitment', label: 'Tuyển dụng (CV & JD)' },
      { key: 'payroll', label: 'Bảng lương công ty' },
      { key: 'locations', label: 'Địa điểm chấm công (GPS)' },
    ],
  },
];

function fullMatrix(val = true) {
  const m = {};
  for (const g of FEATURE_GROUPS) {
    for (const it of g.items) {
      m[it.key] = { view: val, create: val, edit: val, delete: val, approve: val };
    }
  }
  return m;
}

function defaultGroups() {
  const bgd = fullMatrix(false);
  ['attendance', 'leave', 'tasks', 'payslip', 'evaluation', 'handover', 'users', 'recruitment', 'payroll', 'locations', 'audit_logs', 'rag_control'].forEach(k => {
    bgd[k] = { view: true, create: false, edit: false, delete: false, approve: ['leave', 'evaluation', 'payroll', 'recruitment'].includes(k) };
  });

  const hcns = fullMatrix(false);
  ['attendance', 'leave', 'tasks', 'payslip', 'evaluation', 'handover', 'users', 'recruitment', 'payroll', 'locations'].forEach(k => {
    hcns[k] = { view: true, create: true, edit: true, delete: false, approve: ['attendance', 'leave', 'recruitment', 'handover'].includes(k) };
  });

  const mgr = fullMatrix(false);
  ['attendance', 'leave', 'tasks', 'payslip', 'evaluation', 'handover', 'recruitment'].forEach(k => {
    mgr[k] = { view: true, create: k === 'tasks', edit: k === 'tasks', delete: false, approve: ['leave', 'evaluation'].includes(k) };
  });

  const emp = fullMatrix(false);
  ['attendance', 'leave', 'tasks', 'payslip', 'evaluation', 'handover'].forEach(k => {
    emp[k] = { view: true, create: ['leave', 'handover'].includes(k), edit: false, delete: false, approve: false };
  });

  return [
    { id: 'admin', name: 'Quản trị viên (Admin)', code: 'Admin', matrix: fullMatrix(true) },
    { id: 'bgd', name: 'Ban Giám Đốc', code: 'BanGiamDoc', matrix: bgd },
    { id: 'hcns', name: 'HCNS', code: 'HCNS', matrix: hcns },
    { id: 'manager', name: 'Trưởng phòng / Quản lý', code: 'Manager', matrix: mgr },
    { id: 'employee', name: 'Nhân viên / TTS', code: 'NhanVien', matrix: emp },
  ];
}

export async function render(el) {
  let groups = defaultGroups();
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (Array.isArray(saved) && saved.length) groups = saved;
  } catch (_) {}

  let selectedId = groups[0]?.id || 'admin';
  let dirty = false;

  const saveAll = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(groups)); } catch (_) {}
    dirty = false;
  };

  function draw() {
    const active = groups.find(g => g.id === selectedId) || groups[0];
    el.innerHTML = `
      <div style="display:grid;grid-template-columns:280px 1fr;gap:16px;align-items:start;">
        <!-- LEFT: Nhóm quyền -->
        <div class="card" style="padding:14px;border:1px solid #E2E8F0;border-radius:12px;background:#fff;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
            <span style="font-size:15px;font-weight:700;color:#0F172A;">Nhóm quyền</span>
            <button type="button" id="btn-perm-add-group" class="btn-primary btn-sm" style="height:28px;padding:0 10px;font-size:12px;">Tạo nhóm</button>
          </div>
          <div style="display:grid;gap:6px;">
            ${groups.map(g => `
              <button type="button" class="perm-group-btn" data-id="${esc(g.id)}" style="width:100%;text-align:left;padding:10px 12px;border-radius:9px;border:1px solid ${g.id === active.id ? '#BFDBFE' : '#F1F5F9'};background:${g.id === active.id ? '#EFF6FF' : '#fff'};cursor:pointer;display:flex;align-items:center;justify-content:space-between;">
                <div>
                  <div style="font-size:13px;font-weight:700;color:#0F172A;">${esc(g.name)}</div>
                  <div style="font-size:11.5px;color:#64748B;">${esc(g.code)}</div>
                </div>
              </button>
            `).join('')}
          </div>
        </div>

        <!-- RIGHT: Ma trận phân quyền -->
        <div class="card" style="padding:16px;border:1px solid #E2E8F0;border-radius:12px;background:#fff;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
            <div>
              <span style="font-size:15px;font-weight:700;color:#0F172A;">Ma trận phân quyền</span>
              <span style="font-size:12px;color:#64748B;margin-left:8px;">(${esc(active.name)})</span>
            </div>
            <button type="button" id="btn-perm-save" class="btn-primary btn-sm" style="height:32px;padding:0 16px;" ${dirty ? '' : 'disabled'}>Lưu</button>
          </div>

          <div style="display:grid;gap:16px;">
            ${FEATURE_GROUPS.map(fg => `
              <div>
                <div style="font-size:12.5px;font-weight:700;color:#334155;margin-bottom:6px;">${esc(fg.group)}</div>
                <div style="border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;">
                  <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
                    <thead>
                      <tr style="background:#F8FAFC;border-bottom:1px solid #E2E8F0;">
                        <th style="text-align:left;padding:9px 12px;font-weight:700;color:#334155;">Chức năng</th>
                        ${ACTIONS.map(a => `<th style="text-align:center;padding:9px 8px;width:72px;font-weight:700;color:#334155;">${esc(a.label)}</th>`).join('')}
                      </tr>
                    </thead>
                    <tbody>
                      ${fg.items.map(it => {
                        const rowPerm = active.matrix[it.key] || {};
                        return `
                          <tr style="border-bottom:1px solid #F1F5F9;">
                            <td style="padding:9px 12px;color:#0F172A;font-weight:500;">${esc(it.label)}</td>
                            ${ACTIONS.map(a => `
                              <td style="text-align:center;padding:9px 8px;">
                                <input type="checkbox" class="perm-chk" data-feature="${esc(it.key)}" data-action="${esc(a.key)}" ${rowPerm[a.key] ? 'checked' : ''} style="width:15px;height:15px;accent-color:#2563EB;cursor:pointer;" />
                              </td>
                            `).join('')}
                          </tr>
                        `;
                      }).join('')}
                    </tbody>
                  </table>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    el.querySelectorAll('.perm-group-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        selectedId = btn.dataset.id;
        draw();
      });
    });

    el.querySelectorAll('.perm-chk').forEach(chk => {
      chk.addEventListener('change', () => {
        const { feature, action } = chk.dataset;
        if (!active.matrix[feature]) active.matrix[feature] = {};
        active.matrix[feature][action] = chk.checked;
        dirty = true;
        const saveBtn = el.querySelector('#btn-perm-save');
        if (saveBtn) saveBtn.disabled = false;
      });
    });

    el.querySelector('#btn-perm-save')?.addEventListener('click', () => {
      saveAll();
      toast(`Đã lưu ma trận phân quyền cho nhóm "${active.name}"`, 'success');
      draw();
    });

    el.querySelector('#btn-perm-add-group')?.addEventListener('click', () => {
      const name = prompt('Nhập tên nhóm quyền mới (VD: Trưởng nhóm Marketing):');
      if (!name || !name.trim()) return;
      const code = name.trim().replace(/\s+/g, '').slice(0, 20);
      const id = `grp-${Date.now()}`;
      groups.push({ id, name: name.trim(), code, matrix: fullMatrix(false) });
      selectedId = id;
      saveAll();
      toast(`Đã tạo nhóm quyền "${name.trim()}"`, 'success');
      draw();
    });
  }

  draw();
}

export const renderPermissions = render;
