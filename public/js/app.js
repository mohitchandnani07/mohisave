(function initMohiSaveApp() {
  const THEME_KEY = 'mohisave_theme';
  const INSTALL_DISMISSED_KEY = 'mohisave_install_dismissed';
  let deferredInstallPrompt = null;

  function applyTheme(theme) {
    const resolved = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', resolved);
    localStorage.setItem(THEME_KEY, resolved);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', resolved === 'dark' ? '#090b16' : '#8B5CF6');
    }
    const toggleBtn = document.getElementById('themeToggleBtn');
    if (toggleBtn) {
      toggleBtn.setAttribute(
        'aria-label',
        resolved === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'
      );
      toggleBtn.innerHTML =
        resolved === 'dark'
          ? '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/></svg>'
          : '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>';
    }
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') {
      applyTheme(saved);
    } else {
      const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)').matches;
      applyTheme(prefersLight ? 'light' : 'dark');
    }

    const btn = document.getElementById('themeToggleBtn');
    btn?.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-6px)';
      toast.style.transition = 'opacity 180ms ease, transform 180ms ease';
      setTimeout(() => toast.remove(), 200);
    }, 3600);
  }

  async function copyText(text, successMsg = 'Copied to clipboard!') {
    if (!text) return false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(successMsg, 'success');
      return true;
    } catch {
      showToast('Could not access clipboard automatically.', 'error');
      return false;
    }
  }

  async function shareUrl(url = window.location.origin, title = 'MohiSave – Instagram Video Downloader') {
    const shareData = {
      title,
      text: 'MohiSave — Save Your Moments, Your Way.',
      url,
    };

    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    await copyText(url, 'Link copied so you can share it anywhere!');
  }

  function initSplash() {
    const splash = document.getElementById('appSplash');
    if (!splash) return;
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;

    if (isStandalone) {
      splash.classList.remove('is-hidden');
      setTimeout(() => {
        splash.classList.add('is-hidden');
      }, 450);
    }
  }

  function initPWA() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
      });
    }

    const headerInstallBtn = document.getElementById('installAppBtnHeader');
    const banner = document.getElementById('installBanner');
    const bannerInstallBtn = document.getElementById('installAppBtnBanner');
    const dismissBtn = document.getElementById('dismissInstallBtn');
    const bannerDesc = banner?.querySelector('.install-banner__desc');

    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;

    if (isIos && !isStandalone && banner && localStorage.getItem(INSTALL_DISMISSED_KEY) !== '1') {
      if (bannerDesc) {
        bannerDesc.textContent = 'On iPhone/iPad: tap Share in Safari, then "Add to Home Screen".';
      }
      if (bannerInstallBtn) {
        bannerInstallBtn.textContent = 'How to Add';
        bannerInstallBtn.addEventListener('click', () => {
          showToast('Tap the Safari Share icon at the bottom, then choose "Add to Home Screen".', 'info');
        });
      }
      banner.classList.add('is-visible');
    }

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      if (headerInstallBtn) headerInstallBtn.hidden = false;
      if (banner && localStorage.getItem(INSTALL_DISMISSED_KEY) !== '1') {
        banner.classList.add('is-visible');
      }
    });

    async function triggerInstall() {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      if (outcome === 'accepted') {
        showToast('MohiSave installed! Launch it from your Home Screen.', 'success');
        if (banner) banner.classList.remove('is-visible');
        if (headerInstallBtn) headerInstallBtn.hidden = true;
      }
      deferredInstallPrompt = null;
    }

    headerInstallBtn?.addEventListener('click', triggerInstall);
    bannerInstallBtn?.addEventListener('click', triggerInstall);
    dismissBtn?.addEventListener('click', () => {
      banner?.classList.remove('is-visible');
      localStorage.setItem(INSTALL_DISMISSED_KEY, '1');
    });

    window.addEventListener('appinstalled', () => {
      if (banner) banner.classList.remove('is-visible');
      if (headerInstallBtn) headerInstallBtn.hidden = true;
      deferredInstallPrompt = null;
    });
  }

  function initNavigationAndSharing() {
    document.querySelectorAll('.js-year').forEach((el) => {
      el.textContent = String(new Date().getFullYear());
    });

    document.getElementById('shareSiteBtn')?.addEventListener('click', () => {
      shareUrl(window.location.origin, 'MohiSave – Instagram Video Downloader');
    });

    document.querySelectorAll('.js-share-site').forEach((btn) => {
      btn.addEventListener('click', () => {
        shareUrl(window.location.origin, 'MohiSave – Instagram Video Downloader');
      });
    });

    document.querySelectorAll('.js-copy-site').forEach((btn) => {
      btn.addEventListener('click', () => {
        copyText(window.location.origin, 'MohiSave website link copied!');
      });
    });

    document.getElementById('copySiteLinkInline')?.addEventListener('click', () => {
      copyText(window.location.origin, 'MohiSave website link copied!');
    });

    const moreBtn = document.getElementById('mobileMoreBtn');
    const sheet = document.getElementById('mobileMoreSheet');
    const closeSheetBtn = document.getElementById('closeMoreSheetBtn');

    moreBtn?.addEventListener('click', () => {
      sheet?.classList.add('is-open');
    });

    closeSheetBtn?.addEventListener('click', () => {
      sheet?.classList.remove('is-open');
    });

    sheet?.addEventListener('click', (event) => {
      if (event.target === sheet) {
        sheet.classList.remove('is-open');
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        sheet?.classList.remove('is-open');
      }
      if (
        event.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        const urlBox = document.getElementById('urlInput');
        if (urlBox) {
          event.preventDefault();
          urlBox.focus();
        }
      }
    });
  }

  function getNetworkProfile() {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) {
      return { saveData: false, effectiveType: null, constrained: false };
    }
    const effectiveType = conn.effectiveType || null;
    const saveData = Boolean(conn.saveData);
    const constrained = saveData || effectiveType === 'slow-2g' || effectiveType === '2g' || effectiveType === '3g';
    return { saveData, effectiveType, constrained };
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return 'Unknown size';
    if (bytes < 1024) return `${bytes} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
    const mb = kb / 1024;
    if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 1 : 2)} MB`;
    return `${(mb / 1024).toFixed(2)} GB`;
  }

  function formatSpeed(bytesPerSecond) {
    if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '—';
    return `${formatBytes(bytesPerSecond)}/s`;
  }

  initTheme();
  initSplash();
  initPWA();
  initNavigationAndSharing();

  window.MohiSaveUI = {
    toast: showToast,
    copyText,
    shareUrl,
    formatBytes,
    formatSpeed,
    getNetworkProfile,
  };
})();
