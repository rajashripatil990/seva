document.addEventListener('DOMContentLoaded', async () => {
  const esc = window.SevaAPI.escapeHtml;

  const OFFICIAL_CATEGORIES = [
    {
      name: 'Food',
      code: '01 · Essential Nutrition',
      desc: 'Support for daily groceries, dry ration kits, vegetables, and emergency household food supplies.',
    },
    {
      name: 'Medical & Healthcare',
      code: '02 · Health & Care',
      desc: 'Assistance for prescribed medicines, diagnostic tests, hospital treatment support, and urgent care.',
    },
    {
      name: 'Education & Books',
      code: '03 · Student Learning',
      desc: 'Help with school textbooks, notebooks, stationery kits, tuition assistance, and learning supplies.',
    },
    {
      name: 'Civic & Financial Aid',
      code: '04 · Welfare & Documentation',
      desc: 'Guidance for welfare schemes, essential civic documentation, emergency financial support, and social aid.',
    },
  ];

  // Auth Elements
  const authView = document.getElementById('admin-auth-view');
  const authBanner = document.getElementById('auth-banner');
  const authLoading = document.getElementById('auth-loading');
  const setupPanel = document.getElementById('admin-setup-panel');
  const loginPanel = document.getElementById('admin-login-panel');
  const setupForm = document.getElementById('admin-setup-form');
  const loginForm = document.getElementById('admin-login-form');

  // Header & Workspace Elements
  const publicNav = document.getElementById('admin-public-nav');
  const headerControls = document.getElementById('admin-header-controls');
  const sidebarToggle = document.getElementById('admin-sidebar-toggle');
  const sidebar = document.getElementById('admin-sidebar');
  const workspace = document.getElementById('admin-workspace');
  const adminUserName = document.getElementById('admin-user-name');
  const adminUserEmail = document.getElementById('admin-user-email');
  const logoutBtn = document.getElementById('admin-logout-btn');

  // State
  let currentAdmin = null;
  let allRequests = [];
  let beneficiaries = [];
  let lastStats = null;

  function showAuthAlert(type, message) {
    if (!authBanner) return;
    authBanner.innerHTML = `<div class="alert-banner alert-${type}" role="alert"><div>${esc(message)}</div></div>`;
  }

  function clearAuthAlert() {
    if (authBanner) authBanner.innerHTML = '';
  }

  function showAuthGate(mode) {
    workspace.classList.add('hidden');
    headerControls.classList.add('hidden');
    sidebarToggle.classList.add('hidden');
    publicNav.classList.remove('hidden');
    authView.classList.remove('hidden');
    authLoading.classList.add('hidden');

    if (mode === 'setup') {
      setupPanel.classList.remove('hidden');
      loginPanel.classList.add('hidden');
    } else {
      loginPanel.classList.remove('hidden');
      setupPanel.classList.add('hidden');
    }
  }

  async function enterWorkspace(admin) {
    currentAdmin = admin;
    clearAuthAlert();
    authView.classList.add('hidden');
    publicNav.classList.add('hidden');
    headerControls.classList.remove('hidden');
    sidebarToggle.classList.remove('hidden');
    workspace.classList.remove('hidden');

    adminUserName.textContent = admin.full_name || 'Administrator';
    adminUserEmail.textContent = admin.email || 'Admin';

    await refreshAll();
  }

  async function checkSessionAndBoot() {
    authLoading.classList.remove('hidden');
    setupPanel.classList.add('hidden');
    loginPanel.classList.add('hidden');
    clearAuthAlert();

    try {
      const meRes = await window.SevaAPI.request('/api/admin/me');
      if (meRes?.data?.admin) {
        await enterWorkspace(meRes.data.admin);
        return;
      }
    } catch (err) {
      if (err?.status !== 401) {
        authLoading.classList.add('hidden');
        showAuthAlert('error', err?.message || 'Unable to verify administrator session.');
      }
    }

    try {
      const statusRes = await window.SevaAPI.request('/api/admin/setup-status');
      const needsSetup = Boolean(statusRes?.data?.needsSetup);
      showAuthGate(needsSetup ? 'setup' : 'login');
    } catch (err) {
      showAuthGate('login');
      showAuthAlert('error', err?.message || 'Unable to reach server.');
    }
  }

  // First-time Admin Setup Form
  if (setupForm) {
    setupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearAuthAlert();

      const full_name = document.getElementById('setup-name').value.trim();
      const email = document.getElementById('setup-email').value.trim();
      const password = document.getElementById('setup-password').value;
      const confirm = document.getElementById('setup-confirm').value;
      const submitBtn = document.getElementById('setup-submit-btn');

      if (full_name.length < 2) {
        showAuthAlert('error', 'Full name must be at least 2 characters.');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showAuthAlert('error', 'Please enter a valid administrator email address.');
        return;
      }
      if (password.length < 8) {
        showAuthAlert('error', 'Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirm) {
        showAuthAlert('error', 'Passwords do not match.');
        return;
      }

      submitBtn.disabled = true;
      const origText = submitBtn.textContent;
      submitBtn.textContent = 'Creating Account...';

      try {
        const res = await window.SevaAPI.request('/api/admin/setup', {
          method: 'POST',
          body: { full_name, email, password },
        });
        setupForm.reset();
        window.SevaAPI.showToast('Administrator account created.');
        await enterWorkspace(res.data.admin);
      } catch (err) {
        showAuthAlert('error', err?.message || 'Unable to create administrator account.');
        if (err?.status === 409) {
          showAuthGate('login');
          showAuthAlert('error', err.message);
        }
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = origText;
      }
    });
  }

  // Admin Sign In Form
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearAuthAlert();

      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      const submitBtn = document.getElementById('login-submit-btn');

      if (!email || !password) {
        showAuthAlert('error', 'Please enter both email address and password.');
        return;
      }

      submitBtn.disabled = true;
      const origText = submitBtn.textContent;
      submitBtn.textContent = 'Signing In...';

      try {
        const res = await window.SevaAPI.request('/api/admin/login', {
          method: 'POST',
          body: { email, password },
        });
        loginForm.reset();
        window.SevaAPI.showToast('Signed in to Admin Dashboard.');
        await enterWorkspace(res.data.admin);
      } catch (err) {
        showAuthAlert('error', err?.message || 'Invalid email or password.');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = origText;
      }
    });
  }

  // Sign Out
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      try {
        await window.SevaAPI.request('/api/admin/logout', { method: 'POST' });
      } catch {
        // Proceed to local state cleanup even if network errored
      }
      currentAdmin = null;
      allRequests = [];
      beneficiaries = [];
      lastStats = null;
      showAuthGate('login');
      showAuthAlert('success', 'You have been signed out.');
    });
  }

  // Sidebar & Modal Controls
  if (sidebarToggle && sidebar) {
    sidebarToggle.addEventListener('click', () => {
      const open = sidebar.classList.toggle('open');
      sidebarToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  function switchSection(sectionKey) {
    document.querySelectorAll('.admin-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `section-${sectionKey}`);
    });
    document.querySelectorAll('.sidebar-link[data-section]').forEach((btn) => {
      const isMatch = btn.dataset.section === sectionKey;
      btn.classList.toggle('active', isMatch);
      if (isMatch) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });
    if (sidebar && sidebar.classList.contains('open')) {
      sidebar.classList.remove('open');
      if (sidebarToggle) sidebarToggle.setAttribute('aria-expanded', 'false');
    }
  }

  document.querySelectorAll('.sidebar-link[data-section]').forEach((btn) => {
    btn.addEventListener('click', () => switchSection(btn.dataset.section));
  });

  document.querySelectorAll('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => switchSection(btn.dataset.jump));
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => window.SevaAPI.closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        backdrop.classList.remove('open');
      }
    });
  });

  function handleUnauthorized(err) {
    if (err?.status === 401) {
      currentAdmin = null;
      showAuthGate('login');
      showAuthAlert('error', 'Your administrator session expired. Please sign in again.');
      return true;
    }
    return false;
  }

  // ---------------- DATA LOADING ----------------
  async function loadStatsAndOverview() {
    try {
      const [statsRes, reqRes] = await Promise.all([
        window.SevaAPI.request('/api/admin/stats'),
        window.SevaAPI.request('/api/admin/requests'),
      ]);

      lastStats = statsRes.data || {};
      const recentRequests = reqRes.data || [];

      document.getElementById('kpi-total').textContent = lastStats.totalRequests ?? 0;
      document.getElementById('kpi-total-ben').textContent = `${lastStats.totalBeneficiaries ?? 0} beneficiaries`;
      document.getElementById('kpi-pending').textContent =
        Number(lastStats.pendingRequests || 0) + Number(lastStats.underReviewRequests || 0);
      document.getElementById('kpi-pending-meta').textContent =
        Number(lastStats.underReviewRequests || 0) > 0
          ? `${lastStats.pendingRequests || 0} Pending · ${lastStats.underReviewRequests} Under Review`
          : 'Awaiting review';
      document.getElementById('kpi-approved').textContent =
        Number(lastStats.approvedRequests || 0) + Number(lastStats.inProgressRequests || 0);
      document.getElementById('kpi-progress-meta').textContent =
        Number(lastStats.inProgressRequests || 0) > 0
          ? `${lastStats.approvedRequests || 0} Approved · ${lastStats.inProgressRequests} In Progress`
          : 'Verified cases';
      document.getElementById('kpi-completed').textContent = lastStats.completedRequests ?? 0;

      renderOverviewRecentRequests(recentRequests.slice(0, 6));
      renderCategoriesGrid();
    } catch (err) {
      if (handleUnauthorized(err)) return;
      window.SevaAPI.showErrorBanner('admin-page-banner', err);
    }
  }

  function renderOverviewRecentRequests(rows) {
    const wrap = document.getElementById('overview-recent-table');
    if (!rows.length) {
      wrap.innerHTML = `
        <div class="empty-state">
          <h3>No Help Requests Yet</h3>
          <p>Requests submitted on the Submit Help Request page will appear here immediately.</p>
        </div>
      `;
      return;
    }

    wrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Request ID</th>
            <th>Applicant</th>
            <th>Category</th>
            <th>Urgency</th>
            <th>Date</th>
            <th>Status</th>
            <th class="td-actions">Action</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (r) => `
            <tr>
              <td class="font-mono" style="font-weight:600;">${esc(r.request_code)}</td>
              <td>
                <strong>${esc(r.applicant_name)}</strong>
                <div class="font-mono" style="font-size:0.78rem;color:var(--text-muted);">${esc(r.mobile_number)}</div>
              </td>
              <td>${esc(r.category)}</td>
              <td>${window.SevaAPI.renderStatusTag(r.urgency || 'Medium')}</td>
              <td class="font-mono">${window.SevaAPI.formatDate(r.request_date)}</td>
              <td>${window.SevaAPI.renderStatusTag(r.status)}</td>
              <td class="td-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-view-req="${r.id}">View</button>
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('[data-view-req]').forEach((btn) => {
      btn.addEventListener('click', () => openRequestDetail(btn.dataset.viewReq));
    });
  }

  // ---------------- HELP REQUESTS MODULE ----------------
  async function loadRequests() {
    const wrap = document.getElementById('requests-table-wrap');
    wrap.innerHTML = '<div class="loading-state"><span class="spinner"></span><span>Loading help requests...</span></div>';

    const params = new URLSearchParams();
    const search = document.getElementById('req-search').value.trim();
    const category = document.getElementById('req-filter-category').value;
    const status = document.getElementById('req-filter-status').value;

    if (search) params.set('search', search);
    if (category) params.set('category', category);
    if (status) params.set('status', status);

    try {
      const res = await window.SevaAPI.request(`/api/admin/requests?${params.toString()}`);
      allRequests = res.data || [];
      renderRequestsTable();
    } catch (err) {
      if (handleUnauthorized(err)) return;
      window.SevaAPI.showErrorBanner('admin-page-banner', err);
      wrap.innerHTML = '<div class="empty-state"><p>Unable to load help requests.</p></div>';
    }
  }

  function renderRequestsTable() {
    const wrap = document.getElementById('requests-table-wrap');
    if (!allRequests.length) {
      wrap.innerHTML = `
        <div class="empty-state">
          <h3>No Matching Help Requests</h3>
          <p>Try clearing search keywords or filter selections.</p>
        </div>
      `;
      return;
    }

    wrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Request ID</th>
            <th>Applicant</th>
            <th>Category</th>
            <th>Urgency</th>
            <th>Date</th>
            <th>Status</th>
            <th class="td-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${allRequests
            .map(
              (r) => `
            <tr>
              <td class="font-mono" style="font-weight:600;">${esc(r.request_code)}</td>
              <td>
                <strong>${esc(r.applicant_name)}</strong>
                <div class="font-mono" style="font-size:0.78rem;color:var(--text-muted);">
                  ${esc(r.beneficiary_code)} · ${esc(r.mobile_number)}
                </div>
              </td>
              <td>${esc(r.category)}</td>
              <td>${window.SevaAPI.renderStatusTag(r.urgency || 'Medium')}</td>
              <td class="font-mono">${window.SevaAPI.formatDate(r.request_date)}</td>
              <td>${window.SevaAPI.renderStatusTag(r.status)}</td>
              <td class="td-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-view-req="${r.id}">View</button>
                <button type="button" class="btn btn-primary btn-sm" data-status-req="${r.id}">Update Status</button>
                <button type="button" class="btn btn-danger btn-sm" data-delete-req="${r.id}">Delete</button>
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('[data-view-req]').forEach((btn) => {
      btn.addEventListener('click', () => openRequestDetail(btn.dataset.viewReq));
    });
    wrap.querySelectorAll('[data-status-req]').forEach((btn) => {
      btn.addEventListener('click', () => openStatusModal(btn.dataset.statusReq));
    });
    wrap.querySelectorAll('[data-delete-req]').forEach((btn) => {
      btn.addEventListener('click', () => handleDeleteRequest(btn.dataset.deleteReq));
    });
  }

  async function openRequestDetail(id) {
    const bodyEl = document.getElementById('req-detail-body');
    const footerEl = document.getElementById('req-detail-footer');
    bodyEl.innerHTML = '<div class="loading-state"><span class="spinner"></span><span>Loading request details...</span></div>';
    footerEl.innerHTML = '<button type="button" class="btn btn-secondary" data-close-modal="request-detail-modal">Close</button>';
    footerEl.querySelector('[data-close-modal]').addEventListener('click', () => window.SevaAPI.closeModal('request-detail-modal'));
    window.SevaAPI.openModal('request-detail-modal');

    try {
      const res = await window.SevaAPI.request(`/api/admin/requests/${id}`);
      const r = res.data;
      const history = r.history || [];

      bodyEl.innerHTML = `
        <div class="detail-grid">
          <div>
            <div class="detail-label">Request ID</div>
            <div class="font-mono" style="font-weight:700;">${esc(r.request_code)}</div>
          </div>
          <div>
            <div class="detail-label">Current Status</div>
            <div>${window.SevaAPI.renderStatusTag(r.status)}</div>
          </div>
          <div>
            <div class="detail-label">Assistance Category</div>
            <strong>${esc(r.category)}</strong>
          </div>
          <div>
            <div class="detail-label">Urgency &amp; Date</div>
            <div>${window.SevaAPI.renderStatusTag(r.urgency || 'Medium')} · <span class="font-mono">${window.SevaAPI.formatDate(r.request_date)}</span></div>
          </div>
          <div>
            <div class="detail-label">Applicant Name</div>
            <strong>${esc(r.applicant_name)}</strong>
            <span class="font-mono" style="font-size:0.78rem;color:var(--text-muted);">(${esc(r.beneficiary_code)})</span>
          </div>
          <div>
            <div class="detail-label">Contact Details</div>
            <div class="font-mono">${esc(r.mobile_number)}</div>
            <div style="font-size:0.84rem;">${esc(r.email || '—')}</div>
          </div>
          <div style="grid-column:1/-1;">
            <div class="detail-label">Residential Address</div>
            <div>${esc(r.address || '—')}</div>
          </div>
          <div style="grid-column:1/-1;">
            <div class="detail-label">Need Description</div>
            <div style="white-space:pre-wrap;">${esc(r.description)}</div>
          </div>
        </div>
        <h3 style="font-size:1rem;margin-bottom:8px;">Status History (${history.length})</h3>
        ${
          history.length
            ? history
                .map(
                  (h) => `
              <div class="history-row">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                  <div>
                    ${h.previous_status ? `${window.SevaAPI.renderStatusTag(h.previous_status)} → ` : ''}
                    ${window.SevaAPI.renderStatusTag(h.new_status)}
                  </div>
                  <span class="font-mono" style="font-size:0.78rem;color:var(--text-muted);">${window.SevaAPI.formatDate(h.changed_at)}</span>
                </div>
                <div>${esc(h.note || 'Status recorded')}</div>
                <div style="font-size:0.78rem;color:var(--text-muted);">By: ${esc(h.changed_by_name || 'Public Portal')}</div>
              </div>`
                )
                .join('')
            : '<p style="color:var(--text-muted);font-size:0.88rem;">No status changes recorded yet.</p>'
        }
      `;

      footerEl.innerHTML = `
        <button type="button" class="btn btn-primary" id="modal-open-status-btn">Update Status</button>
        <button type="button" class="btn btn-danger" id="modal-delete-req-btn">Delete Request</button>
        <button type="button" class="btn btn-secondary" id="modal-close-req-btn">Close</button>
      `;

      document.getElementById('modal-close-req-btn').addEventListener('click', () => {
        window.SevaAPI.closeModal('request-detail-modal');
      });
      document.getElementById('modal-open-status-btn').addEventListener('click', () => {
        window.SevaAPI.closeModal('request-detail-modal');
        openStatusModal(r.id, r);
      });
      document.getElementById('modal-delete-req-btn').addEventListener('click', async () => {
        window.SevaAPI.closeModal('request-detail-modal');
        await handleDeleteRequest(r.id, r);
      });
    } catch (err) {
      if (handleUnauthorized(err)) return;
      bodyEl.innerHTML = `<div class="alert-banner alert-error">${esc(err.message)}</div>`;
    }
  }

  function openStatusModal(id, preloadedRecord) {
    const record = preloadedRecord || allRequests.find((item) => String(item.id) === String(id));
    if (!record) return;

    document.getElementById('status-req-id').value = record.id;
    document.getElementById('status-req-label').textContent = `${record.request_code} · ${record.applicant_name}`;
    document.getElementById('status-select').value = record.status;
    document.getElementById('status-note').value = '';
    window.SevaAPI.openModal('status-modal');
  }

  document.getElementById('status-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('status-req-id').value;
    const status = document.getElementById('status-select').value;
    const note = document.getElementById('status-note').value.trim();
    const saveBtn = document.getElementById('status-save-btn');

    saveBtn.disabled = true;
    const origText = saveBtn.textContent;
    saveBtn.textContent = 'Saving...';

    try {
      const res = await window.SevaAPI.request(`/api/admin/requests/${id}/status`, {
        method: 'PATCH',
        body: { status, note },
      });
      window.SevaAPI.closeModal('status-modal');
      window.SevaAPI.showToast(res.message || 'Status updated.');
      await refreshAll();
    } catch (err) {
      if (handleUnauthorized(err)) return;
      window.SevaAPI.showToast(err?.message || 'Unable to update status.', 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = origText;
    }
  });

  async function handleDeleteRequest(id, preloadedRecord) {
    const record = preloadedRecord || allRequests.find((item) => String(item.id) === String(id));
    const confirmed = await window.SevaAPI.confirmDialog({
      title: 'Delete Help Request',
      message: `Permanently delete help request ${record?.request_code || ''} for ${record?.applicant_name || 'this applicant'}? This cannot be undone.`,
      confirmLabel: 'Delete Request',
      danger: true,
    });
    if (!confirmed) return;

    try {
      const res = await window.SevaAPI.request(`/api/admin/requests/${id}`, {
        method: 'DELETE',
      });
      window.SevaAPI.showToast(res.message || 'Help request deleted.');
      await refreshAll();
    } catch (err) {
      if (handleUnauthorized(err)) return;
      window.SevaAPI.showToast(err?.message || 'Unable to delete help request.', 'error');
    }
  }

  // ---------------- BENEFICIARIES MODULE ----------------
  async function loadBeneficiaries() {
    const wrap = document.getElementById('beneficiaries-table-wrap');
    wrap.innerHTML = '<div class="loading-state"><span class="spinner"></span><span>Loading beneficiaries...</span></div>';

    const params = new URLSearchParams();
    const search = document.getElementById('ben-search').value.trim();
    if (search) params.set('search', search);

    try {
      const res = await window.SevaAPI.request(`/api/admin/beneficiaries?${params.toString()}`);
      beneficiaries = res.data || [];
      renderBeneficiariesTable();
    } catch (err) {
      if (handleUnauthorized(err)) return;
      window.SevaAPI.showErrorBanner('admin-page-banner', err);
      wrap.innerHTML = '<div class="empty-state"><p>Unable to load beneficiaries.</p></div>';
    }
  }

  function renderBeneficiariesTable() {
    const wrap = document.getElementById('beneficiaries-table-wrap');
    if (!beneficiaries.length) {
      wrap.innerHTML = `
        <div class="empty-state">
          <h3>No Beneficiaries Found</h3>
          <p>Click "+ Add Beneficiary" or submit a help request to register beneficiary records.</p>
        </div>
      `;
      return;
    }

    wrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Beneficiary ID</th>
            <th>Full Name</th>
            <th>Mobile</th>
            <th>Address</th>
            <th class="td-num">Family Size</th>
            <th class="td-num">Requests</th>
            <th>Registered</th>
            <th class="td-actions">Action</th>
          </tr>
        </thead>
        <tbody>
          ${beneficiaries
            .map(
              (b) => `
            <tr>
              <td class="font-mono" style="font-weight:600;">${esc(b.beneficiary_code)}</td>
              <td>
                <strong>${esc(b.full_name)}</strong>
                ${b.email ? `<div style="font-size:0.78rem;color:var(--text-muted);">${esc(b.email)}</div>` : ''}
              </td>
              <td class="font-mono">${esc(b.mobile_number)}</td>
              <td>${esc(b.address)}</td>
              <td class="td-num">${Number(b.family_size || 1)}</td>
              <td class="td-num">${Number(b.request_count || 0)}</td>
              <td class="font-mono">${window.SevaAPI.formatDate(b.registration_date)}</td>
              <td class="td-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-view-ben="${b.id}">View Profile</button>
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('[data-view-ben]').forEach((btn) => {
      btn.addEventListener('click', () => openBeneficiaryDetail(btn.dataset.viewBen));
    });
  }

  async function openBeneficiaryDetail(id) {
    const bodyEl = document.getElementById('view-ben-body');
    bodyEl.innerHTML = '<div class="loading-state"><span class="spinner"></span><span>Loading beneficiary profile...</span></div>';
    window.SevaAPI.openModal('view-beneficiary-modal');

    try {
      const res = await window.SevaAPI.request(`/api/admin/beneficiaries/${id}`);
      const b = res.data;
      const reqs = b.help_requests || [];

      bodyEl.innerHTML = `
        <div class="detail-grid">
          <div>
            <div class="detail-label">Beneficiary ID</div>
            <div class="font-mono" style="font-weight:700;">${esc(b.beneficiary_code)}</div>
          </div>
          <div>
            <div class="detail-label">Registered Date</div>
            <div class="font-mono">${window.SevaAPI.formatDate(b.registration_date)}</div>
          </div>
          <div>
            <div class="detail-label">Full Name</div>
            <strong>${esc(b.full_name)}</strong>
          </div>
          <div>
            <div class="detail-label">Mobile Number</div>
            <div class="font-mono">${esc(b.mobile_number)}</div>
          </div>
          <div>
            <div class="detail-label">Email Address</div>
            <div>${esc(b.email || '—')}</div>
          </div>
          <div>
            <div class="detail-label">Family Size</div>
            <div class="font-mono">${Number(b.family_size || 1)}</div>
          </div>
          <div style="grid-column:1/-1;">
            <div class="detail-label">Residential Address</div>
            <div>${esc(b.address)}</div>
          </div>
          ${
            b.notes
              ? `<div style="grid-column:1/-1;"><div class="detail-label">Notes</div><div>${esc(b.notes)}</div></div>`
              : ''
          }
        </div>
        <h3 style="font-size:1rem;margin-bottom:8px;">Linked Help Requests (${reqs.length})</h3>
        ${
          reqs.length
            ? reqs
                .map(
                  (r) => `
              <div class="history-row" style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
                <div>
                  <span class="font-mono" style="font-weight:600;">${esc(r.request_code)}</span>
                  · ${esc(r.category)}
                  · <span class="font-mono">${window.SevaAPI.formatDate(r.request_date)}</span>
                </div>
                ${window.SevaAPI.renderStatusTag(r.status)}
              </div>`
                )
                .join('')
            : '<p style="color:var(--text-muted);font-size:0.88rem;">No help requests linked to this beneficiary yet.</p>'
        }
      `;
    } catch (err) {
      if (handleUnauthorized(err)) return;
      bodyEl.innerHTML = `<div class="alert-banner alert-error">${esc(err.message)}</div>`;
    }
  }

  function openAddBeneficiaryModal() {
    document.getElementById('add-beneficiary-form').reset();
    document.getElementById('ben-family').value = '1';
    document.getElementById('add-ben-error').innerHTML = '';
    window.SevaAPI.openModal('add-beneficiary-modal');
  }

  document.getElementById('ben-add-btn').addEventListener('click', openAddBeneficiaryModal);
  document.getElementById('overview-add-ben-btn').addEventListener('click', openAddBeneficiaryModal);

  document.getElementById('add-beneficiary-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById('add-ben-error');
    errorEl.innerHTML = '';

    const full_name = document.getElementById('ben-name').value.trim();
    const mobile_number = document.getElementById('ben-mobile').value.trim();
    const email = document.getElementById('ben-email').value.trim();
    const family_size = Number.parseInt(document.getElementById('ben-family').value, 10);
    const address = document.getElementById('ben-address').value.trim();
    const notes = document.getElementById('ben-notes').value.trim();
    const saveBtn = document.getElementById('ben-save-btn');

    if (full_name.length < 2) {
      errorEl.innerHTML = '<div class="alert-banner alert-error">Full name must be at least 2 characters.</div>';
      return;
    }
    const mobileDigits = mobile_number.replace(/\D/g, '');
    if (mobileDigits.length < 7 || mobileDigits.length > 15) {
      errorEl.innerHTML = '<div class="alert-banner alert-error">Please enter a valid mobile number (7 to 15 digits).</div>';
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errorEl.innerHTML = '<div class="alert-banner alert-error">Please enter a valid email address.</div>';
      return;
    }
    if (!Number.isInteger(family_size) || family_size < 1 || family_size > 50) {
      errorEl.innerHTML = '<div class="alert-banner alert-error">Family size must be between 1 and 50.</div>';
      return;
    }
    if (address.length < 5) {
      errorEl.innerHTML = '<div class="alert-banner alert-error">Please enter the complete residential address.</div>';
      return;
    }

    saveBtn.disabled = true;
    const origText = saveBtn.textContent;
    saveBtn.textContent = 'Saving...';

    try {
      const res = await window.SevaAPI.request('/api/admin/beneficiaries', {
        method: 'POST',
        body: { full_name, mobile_number, email, family_size, address, notes },
      });
      window.SevaAPI.closeModal('add-beneficiary-modal');
      window.SevaAPI.showToast(res.message || 'Beneficiary saved.');
      await refreshAll();
    } catch (err) {
      if (handleUnauthorized(err)) return;
      errorEl.innerHTML = `<div class="alert-banner alert-error">${esc(err?.message || 'Unable to save beneficiary.')}</div>`;
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = origText;
    }
  });

  // ---------------- ASSISTANCE CATEGORIES MODULE ----------------
  function renderCategoriesGrid() {
    const grid = document.getElementById('admin-categories-grid');
    if (!grid) return;

    const categoryRows = lastStats?.categories || [];
    const byName = new Map(categoryRows.map((c) => [c.category, c]));

    grid.innerHTML = OFFICIAL_CATEGORIES.map((cat) => {
      const counts = byName.get(cat.name) || {};
      const total = Number(counts.total || 0);
      const pending = Number(counts.pending || 0);
      const active = Number(counts.active || 0);
      const completed = Number(counts.completed || 0);

      return `
        <article class="admin-cat-card">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;">
            <h2 class="card-title" style="font-size:1.18rem;">${esc(cat.name)}</h2>
            <span class="font-mono" style="font-size:0.78rem;color:var(--sky-blue);font-weight:600;">${esc(cat.code)}</span>
          </div>
          <p style="margin:0;color:var(--text-body);font-size:0.92rem;">${esc(cat.desc)}</p>
          <div class="admin-cat-stats">
            <div>
              <div class="admin-cat-num">${total}</div>
              <div class="admin-cat-lbl">Total</div>
            </div>
            <div>
              <div class="admin-cat-num">${pending}</div>
              <div class="admin-cat-lbl">Pending</div>
            </div>
            <div>
              <div class="admin-cat-num">${active}</div>
              <div class="admin-cat-lbl">Approved</div>
            </div>
            <div>
              <div class="admin-cat-num">${completed}</div>
              <div class="admin-cat-lbl">Completed</div>
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="btn btn-primary btn-sm" data-filter-cat="${esc(cat.name)}">
              View ${esc(cat.name)} Requests
            </button>
          </div>
        </article>
      `;
    }).join('');

    grid.querySelectorAll('[data-filter-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('req-search').value = '';
        document.getElementById('req-filter-status').value = '';
        document.getElementById('req-filter-category').value = btn.dataset.filterCat;
        switchSection('requests');
        loadRequests();
      });
    });
  }

  // ---------------- SEARCH & FILTER BINDINGS ----------------
  let reqTimer;
  document.getElementById('req-search').addEventListener('input', () => {
    clearTimeout(reqTimer);
    reqTimer = setTimeout(loadRequests, 200);
  });
  document.getElementById('req-filter-category').addEventListener('change', loadRequests);
  document.getElementById('req-filter-status').addEventListener('change', loadRequests);
  document.getElementById('req-reset-btn').addEventListener('click', () => {
    document.getElementById('req-search').value = '';
    document.getElementById('req-filter-category').value = '';
    document.getElementById('req-filter-status').value = '';
    loadRequests();
  });
  document.getElementById('req-refresh-btn').addEventListener('click', refreshAll);

  let benTimer;
  document.getElementById('ben-search').addEventListener('input', () => {
    clearTimeout(benTimer);
    benTimer = setTimeout(loadBeneficiaries, 200);
  });
  document.getElementById('ben-reset-btn').addEventListener('click', () => {
    document.getElementById('ben-search').value = '';
    loadBeneficiaries();
  });

  async function refreshAll() {
    window.SevaAPI.clearBanner('admin-page-banner');
    await Promise.all([loadStatsAndOverview(), loadRequests(), loadBeneficiaries()]);
  }

  // Boot auth flow
  await checkSessionAndBoot();
});
