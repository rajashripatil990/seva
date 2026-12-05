document.addEventListener('DOMContentLoaded', async () => {
  const loadingEl = document.getElementById('confirmation-loading');
  const successEl = document.getElementById('confirmation-success');
  const errorEl = document.getElementById('confirmation-error');
  const errorTextEl = document.getElementById('confirmation-error-text');
  const reqIdEl = document.getElementById('conf-request-id');
  const categoryEl = document.getElementById('conf-category');
  const statusEl = document.getElementById('conf-status');

  function showError(message) {
    if (loadingEl) loadingEl.classList.add('hidden');
    if (successEl) successEl.classList.add('hidden');
    if (errorTextEl) {
      errorTextEl.textContent = message || 'We could not verify a submitted help request for this link.';
    }
    if (errorEl) errorEl.classList.remove('hidden');
  }

  const params = new URLSearchParams(window.location.search);
  const token = (params.get('token') || '').trim();

  if (!token) {
    showError('No submitted request confirmation token was provided.');
    return;
  }

  try {
    const res = await window.SevaAPI.request(
      `/api/requests/confirmation?token=${encodeURIComponent(token)}`
    );
    const data = res?.data;

    if (!res?.success || !data?.request_code || !data?.category || !data?.status) {
      throw new Error('Request confirmation record could not be verified.');
    }

    reqIdEl.textContent = data.request_code;
    categoryEl.textContent = data.category;
    statusEl.innerHTML = window.SevaAPI.renderStatusTag(data.status);

    if (loadingEl) loadingEl.classList.add('hidden');
    if (errorEl) errorEl.classList.add('hidden');
    if (successEl) successEl.classList.remove('hidden');
  } catch (err) {
    showError(err?.message || 'Unable to load request confirmation details.');
  }
});
