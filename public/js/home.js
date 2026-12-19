(function initHomePage() {
  const HISTORY_KEY = 'mohisave_history';
  const MAX_HISTORY_ITEMS = 15;

  const analyzeForm = document.getElementById('analyzeForm');
  const urlInput = document.getElementById('urlInput');
  const pasteBtn = document.getElementById('pasteBtn');
  const clearBtn = document.getElementById('clearBtn');
  const analyzeBtn = document.getElementById('analyzeBtn');
  const analyzeBtnText = document.getElementById('analyzeBtnText');
  const analyzeSpinner = document.getElementById('analyzeSpinner');
  const statusAlert = document.getElementById('statusAlert');

  const authStatusTitle = document.getElementById('authStatusTitle');
  const authStatusDesc = document.getElementById('authStatusDesc');
  const oauthConnectBtn = document.getElementById('oauthConnectBtn');
  const toggleTokenBtn = document.getElementById('toggleTokenBtn');
  const loadMyMediaBtn = document.getElementById('loadMyMediaBtn');
  const logoutBtn = document.getElementById('logoutBtn');
  const tokenForm = document.getElementById('tokenForm');
  const graphTokenInput = document.getElementById('graphTokenInput');

  const skeletonSection = document.getElementById('skeletonSection');
  const resultSection = document.getElementById('resultSection');
  const previewMediaBox = document.getElementById('previewMediaBox');
  const mediaBadges = document.getElementById('mediaBadges');
  const mediaTitle = document.getElementById('mediaTitle');
  const mediaSub = document.getElementById('mediaSub');
  const copySourceUrlBtn = document.getElementById('copySourceUrlBtn');
  const shareResultBtn = document.getElementById('shareResultBtn');
  const oembedContainer = document.getElementById('oembedContainer');
  const resultNotice = document.getElementById('resultNotice');
  const qualitiesWrapper = document.getElementById('qualitiesWrapper');
  const qualityCountBadge = document.getElementById('qualityCountBadge');
  const queueAllClipsBtn = document.getElementById('queueAllClipsBtn');
  const qualityGrid = document.getElementById('qualityGrid');

  const myMediaSection = document.getElementById('myMediaSection');
  const myMediaGrid = document.getElementById('myMediaGrid');
  const closeMyMediaBtn = document.getElementById('closeMyMediaBtn');

  const historyList = document.getElementById('historyList');
  const clearHistoryBtn = document.getElementById('clearHistoryBtn');

  let currentCanonicalUrl = '';
  let currentCarouselQualities = [];

  function showAlert(target, message, type = 'info') {
    if (!target) return;
    if (!message) {
      target.className = 'status-alert';
      target.textContent = '';
      return;
    }
    target.className = `status-alert status-alert--${type} is-visible`;
    target.textContent = message;
  }

  function setAnalyzing(loading) {
    if (analyzeBtn) analyzeBtn.disabled = loading;
    if (analyzeSpinner) analyzeSpinner.hidden = !loading;
    if (analyzeBtnText) analyzeBtnText.textContent = loading ? 'Analyzing...' : 'Analyze Video';
    if (skeletonSection) {
      skeletonSection.classList.toggle('is-visible', loading);
    }
  }

  function readHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeHistory(items) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS)));
    } catch {
      // Ignore storage quota issues
    }
  }

  function addToHistory(entry) {
    const items = readHistory().filter((item) => item.url !== entry.url || item.quality !== entry.quality);
    items.unshift({
      id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      url: entry.url,
      title: entry.title || 'Instagram Video',
      quality: entry.quality || 'Analyzed',
      size: entry.size || '',
      savedAt: new Date().toISOString(),
    });
    writeHistory(items);
    renderHistory();
  }

  function renderHistory() {
    if (!historyList) return;
    const items = readHistory();
    historyList.innerHTML = '';

    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No recent downloads yet. Analyzed and saved videos will appear here locally.';
      historyList.appendChild(empty);
      return;
    }

    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'history-item';

      const info = document.createElement('div');
      info.className = 'history-item__info';

      const title = document.createElement('div');
      title.className = 'history-item__title';
      title.textContent = item.title;

      const meta = document.createElement('div');
      meta.className = 'history-item__meta';
      const dateStr = new Date(item.savedAt).toLocaleString();
      meta.textContent = [item.quality, item.size, dateStr].filter(Boolean).join(' • ');

      info.append(title, meta);

      const actions = document.createElement('div');
      actions.className = 'history-item__actions';

      const reanalyzeBtn = document.createElement('button');
      reanalyzeBtn.type = 'button';
      reanalyzeBtn.className = 'btn btn-glass btn-sm';
      reanalyzeBtn.textContent = 'Load';
      reanalyzeBtn.addEventListener('click', () => {
        urlInput.value = item.url;
        urlInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
        analyzeUrl(item.url);
      });

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn-glass btn-sm';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', () => {
        window.MohiSaveUI.copyText(item.url, 'Instagram URL copied!');
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-ghost btn-sm';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', () => {
        const next = readHistory().filter((h) => h.id !== item.id);
        writeHistory(next);
        renderHistory();
      });

      actions.append(reanalyzeBtn, copyBtn, removeBtn);
      row.append(info, actions);
      historyList.appendChild(row);
    }
  }

  async function refreshAuthStatus() {
    try {
      const res = await fetch('/api/auth/status');
      const data = await res.json();
      if (!res.ok || !data.ok) return;

      const caps = data.capabilities || {};
      if (oauthConnectBtn) {
        oauthConnectBtn.hidden = !caps.instagramOAuth || data.connected;
      }
      if (toggleTokenBtn) {
        toggleTokenBtn.hidden = !caps.userGraphToken || data.connected;
      }
      if (loadMyMediaBtn) {
        loadMyMediaBtn.hidden = !data.connected;
      }
      if (logoutBtn) {
        logoutBtn.hidden = !data.connected;
      }

      if (data.connected && data.user) {
        authStatusTitle.textContent = `Connected as @${data.user.username}`;
        authStatusDesc.textContent = `Authorized Instagram ${data.user.accountType} session active. Paste any of your Reel/video links or tap "My Instagram Videos".`;
      } else {
        authStatusTitle.textContent = 'Authorization & Source Status';
        const activeParts = [];
        if (caps.instagramOAuth) activeParts.push('Official Instagram Login');
        if (caps.userGraphToken) activeParts.push('Graph API Token');
        if (caps.authorizedMediaApi) activeParts.push('Authorized Media API');
        if (caps.metaOEmbed) activeParts.push('Meta oEmbed Preview');
        authStatusDesc.textContent = activeParts.length
          ? `Available authorized paths: ${activeParts.join(' • ')}.`
          : 'Configure Instagram OAuth, Graph API Token, or Meta oEmbed to authorize downloads.';
      }
    } catch {
      authStatusDesc.textContent = 'Could not check server capabilities right now.';
    }
  }

  function renderResult(payload) {
    resultSection.classList.add('is-visible');
    const media = payload.media || {};
    const qualities = Array.isArray(payload.qualities) ? payload.qualities : [];
    currentCanonicalUrl = media.canonicalUrl || '';

    // Badges
    mediaBadges.innerHTML = '';
    const kindPill = document.createElement('span');
    kindPill.className = 'pill';
    kindPill.textContent = (media.kind || 'video').toUpperCase();
    mediaBadges.appendChild(kindPill);

    if (payload.sourceLabel) {
      const srcPill = document.createElement('span');
      srcPill.className = 'pill pill--success';
      srcPill.textContent = payload.sourceLabel;
      mediaBadges.appendChild(srcPill);
    }

    if (media.formattedDuration || media.durationSeconds) {
      const durPill = document.createElement('span');
      durPill.className = 'pill pill--info';
      durPill.textContent = media.formattedDuration || `${media.durationSeconds}s`;
      mediaBadges.appendChild(durPill);
    }

    if (media.aspectRatioLabel) {
      const ratioPill = document.createElement('span');
      ratioPill.className = 'pill';
      ratioPill.textContent = media.aspectRatioLabel;
      mediaBadges.appendChild(ratioPill);
    }

    mediaTitle.textContent = media.title || `Instagram ${media.kind || 'Media'} (${media.shortcode || ''})`;
    mediaSub.textContent = media.author
      ? `Creator: @${media.author} • ${media.canonicalUrl}`
      : media.canonicalUrl || '';

    // Preview box
    previewMediaBox.innerHTML = '';
    if (media.previewAllowed && media.previewVideoUrl) {
      const net = window.MohiSaveUI.getNetworkProfile?.() || { constrained: false };
      const video = document.createElement('video');
      video.controls = true;
      video.playsInline = true;
      video.preload = net.constrained ? 'none' : 'metadata';
      if (media.thumbnailUrl) video.poster = media.thumbnailUrl;
      video.src = media.previewVideoUrl;
      previewMediaBox.appendChild(video);
    } else if (media.previewAllowed && media.thumbnailUrl) {
      const img = document.createElement('img');
      img.src = media.thumbnailUrl;
      img.alt = mediaTitle.textContent;
      previewMediaBox.appendChild(img);
    } else {
      const placeholder = document.createElement('div');
      placeholder.className = 'preview-placeholder';
      placeholder.textContent =
        payload.status === 'preview_only'
          ? 'Authorized public embed preview displayed alongside.'
          : 'No video preview is shown until an authorized media source is verified.';
      previewMediaBox.appendChild(placeholder);
    }

    // Optional Meta oEmbed preview HTML (sanitized official Instagram blockquote)
    oembedContainer.innerHTML = '';
    if (media.embedHtml) {
      oembedContainer.hidden = false;
      const embedNote = document.createElement('div');
      embedNote.className = 'auth-panel__sub';
      embedNote.style.marginBottom = '8px';
      embedNote.textContent = 'Verified Public Instagram Embed Metadata:';
      const wrapper = document.createElement('div');
      const doc = new DOMParser().parseFromString(String(media.embedHtml), 'text/html');
      doc.querySelectorAll('script, iframe, object, embed').forEach((el) => el.remove());
      doc.body.querySelectorAll('*').forEach((el) => {
        for (const attr of Array.from(el.attributes)) {
          if (attr.name.toLowerCase().startsWith('on')) {
            el.removeAttribute(attr.name);
          }
        }
      });
      while (doc.body.firstChild) {
        wrapper.appendChild(document.importNode(doc.body.firstChild, true));
      }
      oembedContainer.append(embedNote, wrapper);
    } else {
      oembedContainer.hidden = true;
    }

    // Notice banner inside result card
    if (payload.notice) {
      showAlert(
        resultNotice,
        payload.notice,
        payload.status === 'preview_only' ? 'info' : 'warning'
      );
    } else {
      showAlert(resultNotice, '', 'info');
    }

    // Quality cards (ONLY when actually available from authorized source)
    qualityGrid.innerHTML = '';
    currentCarouselQualities = [];
    if (queueAllClipsBtn) queueAllClipsBtn.hidden = true;

    if (qualities.length > 0) {
      qualitiesWrapper.hidden = false;
      qualityCountBadge.textContent = `${qualities.length} verified option${qualities.length > 1 ? 's' : ''}`;

      const isMultiClipCarousel =
        qualities.length > 1 && qualities.every((item) => /^Clip \d+/i.test(item.label || ''));
      if (isMultiClipCarousel && queueAllClipsBtn) {
        currentCarouselQualities = qualities;
        queueAllClipsBtn.hidden = false;
      }

      for (const q of qualities) {
        const card = document.createElement('article');
        card.className = 'quality-card';

        const top = document.createElement('div');
        top.className = 'quality-card__top';

        const labelWrap = document.createElement('div');
        const label = document.createElement('div');
        label.className = 'quality-card__label';
        label.textContent = q.label;

        const specs = document.createElement('div');
        specs.className = 'quality-card__specs';

        const specItems = [q.resolution, q.format, q.formattedSize];
        if (q.videoCodec) specItems.push(q.videoCodec);
        if (q.supportsResume) specItems.push('Resume Ready');
        for (const text of specItems) {
          if (!text) continue;
          const sp = document.createElement('span');
          sp.className = 'quality-card__spec';
          sp.textContent = text;
          specs.appendChild(sp);
        }

        labelWrap.append(label, specs);
        top.appendChild(labelWrap);

        const actions = document.createElement('div');
        actions.className = 'quality-card__actions';

        const smartBtn = document.createElement('button');
        smartBtn.type = 'button';
        smartBtn.className = 'btn btn-primary btn-sm';
        smartBtn.textContent = 'Download';
        smartBtn.addEventListener('click', () => {
          window.MohiSaveDownloader.startDownload({
            downloadUrl: q.downloadUrl,
            filename: q.filename,
            qualityLabel: q.label,
            mimeType: q.mimeType,
            sizeBytes: q.sizeBytes,
            supportsResume: q.supportsResume,
            onComplete: () => {
              addToHistory({
                url: media.canonicalUrl,
                title: mediaTitle.textContent,
                quality: `${q.label} (${q.resolution})`,
                size: q.formattedSize,
              });
            },
          });
        });

        const directLink = document.createElement('a');
        directLink.href = q.downloadUrl;
        directLink.download = q.filename;
        directLink.className = 'btn btn-glass btn-sm';
        directLink.textContent = 'Direct';
        directLink.title = 'Save using browser native downloader';
        directLink.addEventListener('click', () => {
          addToHistory({
            url: media.canonicalUrl,
            title: mediaTitle.textContent,
            quality: `${q.label} (${q.resolution})`,
            size: q.formattedSize,
          });
        });

        actions.append(smartBtn, directLink);
        card.append(top, actions);
        qualityGrid.appendChild(card);
      }
    } else {
      qualitiesWrapper.hidden = true;
    }

    resultSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function analyzeUrl(rawUrl) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) {
      showAlert(statusAlert, 'Please paste an Instagram Reel, Post, or Video URL first.', 'error');
      urlInput.focus();
      return;
    }

    showAlert(statusAlert, '', 'info');
    resultSection.classList.remove('is-visible');
    setAnalyzing(true);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.ok) {
        const msg = data.message || 'Unable to analyze this Instagram link.';
        showAlert(statusAlert, msg, 'error');
        window.MohiSaveUI.toast(msg, 'error');
        return;
      }

      if (data.status === 'authorized_download') {
        showAlert(statusAlert, 'Authorized video verified! Choose an available quality below.', 'success');
        window.MohiSaveUI.toast('Video ready to save!', 'success');
      } else if (data.status === 'preview_only') {
        showAlert(statusAlert, 'Public post verified via Meta oEmbed (Preview Only).', 'info');
      } else {
        showAlert(
          statusAlert,
          'URL is valid, but an authorized download source is needed to retrieve video files.',
          'warning'
        );
      }

      renderResult(data);
    } catch {
      showAlert(statusAlert, 'Network error while analyzing URL. Please check your connection.', 'error');
      window.MohiSaveUI.toast('Network error while contacting server.', 'error');
    } finally {
      setAnalyzing(false);
    }
  }

  analyzeForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    analyzeUrl(urlInput.value);
  });

  pasteBtn?.addEventListener('click', async () => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        const text = await navigator.clipboard.readText();
        if (text) {
          urlInput.value = text.trim();
          window.MohiSaveUI.toast('URL pasted from clipboard!', 'success');
          urlInput.focus();
          return;
        }
      }
      window.MohiSaveUI.toast('Clipboard empty or permission denied — paste directly in the box.', 'info');
      urlInput.focus();
    } catch {
      window.MohiSaveUI.toast('Tap and hold in the URL box to paste on this browser.', 'info');
      urlInput.focus();
    }
  });

  clearBtn?.addEventListener('click', () => {
    urlInput.value = '';
    currentCanonicalUrl = '';
    showAlert(statusAlert, '', 'info');
    resultSection.classList.remove('is-visible');
    urlInput.focus();
  });

  copySourceUrlBtn?.addEventListener('click', () => {
    if (currentCanonicalUrl) {
      window.MohiSaveUI.copyText(currentCanonicalUrl, 'Instagram link copied!');
    }
  });

  shareResultBtn?.addEventListener('click', () => {
    window.MohiSaveUI.shareUrl(
      currentCanonicalUrl || window.location.href,
      mediaTitle.textContent || 'MohiSave Video'
    );
  });

  toggleTokenBtn?.addEventListener('click', () => {
    tokenForm.classList.toggle('is-open');
    if (tokenForm.classList.contains('is-open')) {
      graphTokenInput.focus();
    }
  });

  tokenForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const token = graphTokenInput.value.trim();
    if (!token) {
      window.MohiSaveUI.toast('Please paste your official Instagram Graph API token.', 'error');
      return;
    }

    try {
      const res = await fetch('/api/auth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: token }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        window.MohiSaveUI.toast(data.message || 'Token validation failed.', 'error');
        return;
      }

      graphTokenInput.value = '';
      tokenForm.classList.remove('is-open');
      window.MohiSaveUI.toast(`Connected as @${data.user.username}!`, 'success');
      await refreshAuthStatus();
    } catch {
      window.MohiSaveUI.toast('Failed to validate Instagram token.', 'error');
    }
  });

  logoutBtn?.addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    myMediaSection.classList.remove('is-visible');
    myMediaGrid.innerHTML = '';
    window.MohiSaveUI.toast('Instagram account disconnected.', 'info');
    await refreshAuthStatus();
  });

  loadMyMediaBtn?.addEventListener('click', async () => {
    try {
      myMediaGrid.innerHTML = '<div class="empty-state">Loading your authorized videos...</div>';
      myMediaSection.classList.add('is-visible');
      const res = await fetch('/api/auth/my-media');
      const data = await res.json();
      if (!res.ok || !data.ok) {
        myMediaGrid.innerHTML = '';
        window.MohiSaveUI.toast(data.message || 'Could not load your videos.', 'error');
        return;
      }

      myMediaGrid.innerHTML = '';
      if (!data.items || data.items.length === 0) {
        myMediaGrid.innerHTML = '<div class="empty-state">No Reels or video posts found on this account yet.</div>';
        return;
      }

      for (const item of data.items) {
        const card = document.createElement('div');
        card.className = 'my-media-card';

        if (item.thumbnailUrl) {
          const img = document.createElement('img');
          img.src = item.thumbnailUrl;
          img.alt = item.caption || 'Instagram Reel thumbnail';
          img.loading = 'lazy';
          card.appendChild(img);
        }

        const cap = document.createElement('div');
        cap.className = 'my-media-card__caption';
        cap.textContent = item.caption || `${item.mediaProductType || item.mediaType}`;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-primary btn-sm';
        btn.textContent = 'Select Video';
        btn.addEventListener('click', () => {
          if (item.permalink) {
            urlInput.value = item.permalink;
            analyzeUrl(item.permalink);
          }
        });

        card.append(cap, btn);
        myMediaGrid.appendChild(card);
      }
    } catch {
      window.MohiSaveUI.toast('Failed to fetch your Instagram media.', 'error');
    }
  });

  closeMyMediaBtn?.addEventListener('click', () => {
    myMediaSection.classList.remove('is-visible');
  });

  clearHistoryBtn?.addEventListener('click', () => {
    writeHistory([]);
    renderHistory();
    window.MohiSaveUI.toast('Local download history cleared.', 'info');
  });

  queueAllClipsBtn?.addEventListener('click', () => {
    if (!currentCarouselQualities.length) return;
    currentCarouselQualities.forEach((q) => {
      window.MohiSaveDownloader.startDownload({
        downloadUrl: q.downloadUrl,
        filename: q.filename,
        qualityLabel: q.label,
        mimeType: q.mimeType,
        sizeBytes: q.sizeBytes,
        supportsResume: q.supportsResume,
        onComplete: () => {
          addToHistory({
            url: currentCanonicalUrl,
            title: mediaTitle.textContent,
            quality: `${q.label} (${q.resolution})`,
            size: q.formattedSize,
          });
        },
      });
    });
    window.MohiSaveUI.toast(
      `Queued ${currentCarouselQualities.length} clips in Smart Download Manager.`,
      'success'
    );
  });

  // Handle OAuth redirect feedback
  const params = new URLSearchParams(window.location.search);
  if (params.get('auth_connected') === '1') {
    window.MohiSaveUI.toast('Instagram account connected successfully!', 'success');
    window.history.replaceState({}, '', window.location.pathname);
  } else if (params.get('auth_error')) {
    const errCode = params.get('auth_error');
    const readable =
      errCode === 'oauth_not_configured'
        ? 'Instagram OAuth is not configured on this server yet. Add INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET in .env or use a Graph API Token.'
        : `Instagram connection was not completed (${errCode}).`;
    showAlert(statusAlert, readable, 'warning');
    window.history.replaceState({}, '', window.location.pathname);
  }

  renderHistory();
  refreshAuthStatus();
})();
