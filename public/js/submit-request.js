document.addEventListener('DOMContentLoaded', () => {
  const esc = window.SevaAPI.escapeHtml;
  const ALLOWED_CATEGORIES = new Set([
    'Food',
    'Medical & Healthcare',
    'Education & Books',
    'Civic & Financial Aid',
  ]);
  const ALLOWED_URGENCY = new Set(['Low', 'Medium', 'High', 'Urgent']);

  const form = document.getElementById('help-request-form');
  const nameInput = document.getElementById('req-name');
  const mobileInput = document.getElementById('req-mobile');
  const emailInput = document.getElementById('req-email');
  const urgencySelect = document.getElementById('req-urgency');
  const addressInput = document.getElementById('req-address');
  const categorySelect = document.getElementById('req-category');
  const descriptionInput = document.getElementById('req-description');
  const bannerEl = document.getElementById('submit-status-banner');
  const submitBtn = document.getElementById('req-submit-btn');

  if (!form || !submitBtn) return;

  // Preselect category when navigated from Assistance Categories (?category=...)
  const params = new URLSearchParams(window.location.search);
  const preselectedCategory = params.get('category');
  if (preselectedCategory && ALLOWED_CATEGORIES.has(preselectedCategory) && categorySelect) {
    categorySelect.value = preselectedCategory;
  }

  let isSubmitting = false;

  function showBanner(type, html) {
    if (!bannerEl) return;
    bannerEl.innerHTML = `<div class="alert-banner alert-${type}" role="alert"><div>${html}</div></div>`;
    bannerEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isSubmitting) return;

    if (bannerEl) bannerEl.innerHTML = '';

    const applicant_name = nameInput ? nameInput.value.trim() : '';
    const mobile_number = mobileInput ? mobileInput.value.trim() : '';
    const email = emailInput ? emailInput.value.trim() : '';
    const urgency = urgencySelect ? urgencySelect.value : 'Medium';
    const address = addressInput ? addressInput.value.trim() : '';
    const category = categorySelect ? categorySelect.value : '';
    const description = descriptionInput ? descriptionInput.value.trim() : '';

    if (applicant_name.length < 2 || applicant_name.length > 120) {
      showBanner('error', '<strong>Validation Error:</strong> Please enter applicant name (2 to 120 characters).');
      if (nameInput) nameInput.focus();
      return;
    }

    const mobileDigits = mobile_number.replace(/\D/g, '');
    if (mobileDigits.length < 7 || mobileDigits.length > 15) {
      showBanner('error', '<strong>Validation Error:</strong> Please enter a valid mobile number (7 to 15 digits).');
      if (mobileInput) mobileInput.focus();
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showBanner('error', '<strong>Validation Error:</strong> Please enter a valid email address.');
      if (emailInput) emailInput.focus();
      return;
    }

    if (address.length < 5 || address.length > 300) {
      showBanner('error', '<strong>Validation Error:</strong> Please enter your complete residential address (at least 5 characters).');
      if (addressInput) addressInput.focus();
      return;
    }

    if (!ALLOWED_CATEGORIES.has(category)) {
      showBanner('error', '<strong>Validation Error:</strong> Please select an assistance category.');
      if (categorySelect) categorySelect.focus();
      return;
    }

    if (!ALLOWED_URGENCY.has(urgency)) {
      showBanner('error', '<strong>Validation Error:</strong> Please select a valid urgency level.');
      if (urgencySelect) urgencySelect.focus();
      return;
    }

    if (description.length < 5 || description.length > 2000) {
      showBanner('error', '<strong>Validation Error:</strong> Please describe your need in at least 5 characters.');
      if (descriptionInput) descriptionInput.focus();
      return;
    }

    isSubmitting = true;
    submitBtn.disabled = true;
    const originalLabel = submitBtn.textContent;
    submitBtn.textContent = 'Submitting Request...';

    try {
      const res = await window.SevaAPI.request('/api/requests', {
        method: 'POST',
        body: {
          applicant_name,
          mobile_number,
          email,
          address,
          category,
          urgency,
          description,
        },
      });

      const created = res?.data;
      if (!res?.success || !created?.request_code || !created?.confirmation_token) {
        throw new Error('Submission response could not confirm the saved request. Please try again.');
      }

      window.location.assign(
        `/request-submitted.html?token=${encodeURIComponent(created.confirmation_token)}`
      );
    } catch (err) {
      showBanner(
        'error',
        `<strong>Submission Failed:</strong> ${esc(err?.message || 'Unable to submit help request right now.')}`
      );
      isSubmitting = false;
      submitBtn.disabled = false;
      submitBtn.textContent = originalLabel;
    }
  });
});
