(function initContactPage() {
  const form = document.getElementById('contactForm');
  const statusEl = document.getElementById('contactStatus');
  const submitBtn = document.getElementById('contactSubmitBtn');
  const spinner = document.getElementById('contactSpinner');

  if (!form) return;

  function setStatus(message, type) {
    if (!statusEl) return;
    if (!message) {
      statusEl.className = 'status-alert';
      statusEl.textContent = '';
      return;
    }
    statusEl.className = `status-alert status-alert--${type} is-visible`;
    statusEl.textContent = message;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setStatus('', 'info');

    const payload = {
      name: form.name.value.trim(),
      email: form.email.value.trim(),
      category: form.category.value,
      subject: form.subject.value.trim(),
      relatedUrl: form.relatedUrl.value.trim(),
      message: form.message.value.trim(),
    };

    if (payload.name.length < 2) {
      setStatus('Please enter your name (at least 2 characters).', 'error');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(payload.email)) {
      setStatus('Please enter a valid email address.', 'error');
      return;
    }

    if (payload.subject.length < 3 || payload.message.length < 10) {
      setStatus('Please enter a clear subject and a message of at least 10 characters.', 'error');
      return;
    }

    submitBtn.disabled = true;
    if (spinner) spinner.hidden = false;

    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setStatus(data.message || 'Unable to submit your message right now.', 'error');
        window.MohiSaveUI.toast(data.message || 'Contact submission failed.', 'error');
        return;
      }

      setStatus(data.message, 'success');
      window.MohiSaveUI.toast('Message sent successfully!', 'success');
      form.reset();
    } catch {
      setStatus('Network error while sending message. Please try again.', 'error');
    } finally {
      submitBtn.disabled = false;
      if (spinner) spinner.hidden = true;
    }
  });
})();
