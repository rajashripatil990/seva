window.SevaAPI = (() => {
  async function parseHttpResponse(response) {
    const rawText = await response.text();
    const contentType = String(response.headers.get('content-type') || '').toLowerCase();

    if (response.status === 204 || !rawText.trim()) {
      if (response.ok) {
        return { success: true, status: response.status, data: null };
      }
      throw Object.assign(new Error(`Server returned empty error response (HTTP ${response.status}).`), {
        status: response.status,
      });
    }

    if (!contentType.includes('application/json')) {
      throw Object.assign(
        new Error(
          `Unexpected server response format (${contentType || 'unknown'}, HTTP ${response.status}).`
        ),
        { status: response.status, code: 'INVALID_RESPONSE_FORMAT' }
      );
    }

    let payload;
    try {
      payload = JSON.parse(rawText);
    } catch {
      throw Object.assign(
        new Error(`Malformed JSON received from server (HTTP ${response.status}).`),
        { status: response.status, code: 'INVALID_JSON' }
      );
    }

    if (!response.ok || payload?.success === false) {
      const err = new Error(payload?.message || `Request failed with HTTP status ${response.status}.`);
      err.status = response.status;
      err.code = payload?.code;
      err.payload = payload;
      throw err;
    }

    return payload;
  }

  async function request(url, options = {}) {
    const config = {
      method: options.method || 'GET',
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    };

    let response;
    try {
      response = await fetch(url, config);
    } catch {
      const err = new Error('Network error: unable to reach the Seva Foundation server.');
      err.status = 0;
      err.code = 'NETWORK_ERROR';
      throw err;
    }

    return parseHttpResponse(response);
  }

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDate(dateStr) {
    if (!dateStr) return '—';
    const raw = String(dateStr).slice(0, 10);
    const parts = raw.split('-');
    if (parts.length !== 3) return escapeHtml(dateStr);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mIdx = Number(parts[1]) - 1;
    if (mIdx < 0 || mIdx > 11) return escapeHtml(raw);
    return `${parts[2]} ${months[mIdx]} ${parts[0]}`;
  }

  function todayIso() {
    return new Date().toISOString().slice(0, 10);
  }

  function statusClass(status) {
    const map = {
      Completed: 'status-success',
      Approved: 'status-success',
      Low: 'status-neutral',
      Medium: 'status-info',
      High: 'status-warning',
      Urgent: 'status-danger',
      Pending: 'status-warning',
      'Under Review': 'status-info',
      'In Progress': 'status-info',
      Rejected: 'status-danger',
    };
    return map[status] || 'status-neutral';
  }

  function renderStatusTag(status) {
    return `<span class="status-tag ${statusClass(status)}">${escapeHtml(status)}</span>`;
  }

  function showToast(message, type = 'success') {
    let region = document.getElementById('seva-toast-region');
    if (!region) {
      region = document.createElement('div');
      region.id = 'seva-toast-region';
      region.className = 'toast-region';
      region.setAttribute('aria-live', 'polite');
      document.body.appendChild(region);
    }

    const toast = document.createElement('div');
    toast.className = `toast ${type === 'error' ? 'error' : 'success'}`;
    toast.innerHTML = `<span>${escapeHtml(message)}</span>`;
    region.appendChild(toast);

    setTimeout(() => {
      toast.remove();
    }, 4000);
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
  }

  function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = true }) {
    return new Promise((resolve) => {
      let backdrop = document.getElementById('seva-confirm-modal');
      if (!backdrop) {
        backdrop = document.createElement('div');
        backdrop.id = 'seva-confirm-modal';
        backdrop.className = 'modal-backdrop';
        backdrop.innerHTML = `
          <div class="modal-dialog modal-sm" role="dialog" aria-modal="true" aria-labelledby="seva-confirm-title">
            <div class="modal-header">
              <h2 class="modal-title" id="seva-confirm-title"></h2>
              <button type="button" class="modal-close" id="seva-confirm-x" aria-label="Close">&times;</button>
            </div>
            <p id="seva-confirm-message" style="margin:0;color:var(--text-body);"></p>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" id="seva-confirm-cancel">Cancel</button>
              <button type="button" class="btn" id="seva-confirm-ok"></button>
            </div>
          </div>
        `;
        document.body.appendChild(backdrop);
      }

      document.getElementById('seva-confirm-title').textContent = title || 'Confirm Action';
      document.getElementById('seva-confirm-message').textContent = message || 'Are you sure?';
      const okBtn = document.getElementById('seva-confirm-ok');
      okBtn.textContent = confirmLabel;
      okBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;

      const cleanup = (result) => {
        backdrop.classList.remove('open');
        okBtn.onclick = null;
        document.getElementById('seva-confirm-cancel').onclick = null;
        document.getElementById('seva-confirm-x').onclick = null;
        backdrop.onclick = null;
        resolve(result);
      };

      okBtn.onclick = () => cleanup(true);
      document.getElementById('seva-confirm-cancel').onclick = () => cleanup(false);
      document.getElementById('seva-confirm-x').onclick = () => cleanup(false);
      backdrop.onclick = (event) => {
        if (event.target === backdrop) cleanup(false);
      };

      backdrop.classList.add('open');
    });
  }

  function showErrorBanner(containerId, error) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = `
      <div class="alert-banner alert-error" role="alert">
        <div>
          <strong>Error</strong>
          <div>${escapeHtml(error?.message || 'An unexpected error occurred.')}</div>
        </div>
      </div>
    `;
  }

  function clearBanner(containerId) {
    const el = document.getElementById(containerId);
    if (el) el.innerHTML = '';
  }

  return {
    request,
    escapeHtml,
    formatDate,
    todayIso,
    renderStatusTag,
    showToast,
    openModal,
    closeModal,
    confirmDialog,
    showErrorBanner,
    clearBanner,
  };
})();
