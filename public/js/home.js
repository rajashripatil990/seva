document.addEventListener('DOMContentLoaded', async () => {
  const loggedEl = document.getElementById('stat-logged');
  const pendingEl = document.getElementById('stat-pending');
  const approvedEl = document.getElementById('stat-approved');
  const completedEl = document.getElementById('stat-completed');

  if (!loggedEl || !pendingEl || !approvedEl || !completedEl) return;

  try {
    const res = await window.SevaAPI.request('/api/public/overview');
    const stats = res?.data?.requestStats || {};
    loggedEl.textContent = Number(stats.totalLogged || 0);
    pendingEl.textContent = Number(stats.pendingReview || 0);
    approvedEl.textContent = Number(stats.approved || 0) + Number(stats.inProgress || 0);
    completedEl.textContent = Number(stats.completed || 0);
  } catch {
    loggedEl.textContent = '0';
    pendingEl.textContent = '0';
    approvedEl.textContent = '0';
    completedEl.textContent = '0';
  }
});
