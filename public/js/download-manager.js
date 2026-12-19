(function initDownloadManager() {
  const section = document.getElementById('downloadManagerSection');
  const listEl = document.getElementById('downloadList');
  const clearCompletedBtn = document.getElementById('clearFinishedDownloadsBtn');

  if (!section || !listEl) return;

  const tasks = new Map();
  let taskCounter = 0;

  function triggerBlobSave(blob, filename) {
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
  }

  function formatEta(remainingBytes, speedBytesPerSec) {
    if (!Number.isFinite(remainingBytes) || !Number.isFinite(speedBytesPerSec) || speedBytesPerSec <= 0) {
      return '';
    }
    const secs = Math.max(1, Math.round(remainingBytes / speedBytesPerSec));
    if (secs < 60) return `~${secs}s left`;
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `~${mins}m ${rem}s left`;
  }

  function renderTask(task) {
    let row = document.getElementById(`dm-task-${task.id}`);
    if (!row) {
      row = document.createElement('article');
      row.id = `dm-task-${task.id}`;
      row.className = 'dm-item';
      listEl.prepend(row);
    }

    const totalKnown = Number.isFinite(task.totalBytes) && task.totalBytes > 0;
    const pct = totalKnown
      ? Math.min(100, Math.round((task.downloadedBytes / task.totalBytes) * 100))
      : task.status === 'completed'
        ? 100
        : 0;

    const statusMap = {
      downloading: { text: 'Downloading', cls: '' },
      paused: { text: 'Paused', cls: 'is-paused' },
      completed: { text: 'Completed', cls: 'is-completed' },
      failed: { text: 'Failed', cls: 'is-failed' },
      cancelled: { text: 'Cancelled', cls: 'is-paused' },
    };
    const st = statusMap[task.status] || statusMap.downloading;

    row.innerHTML = '';

    const top = document.createElement('div');
    top.className = 'dm-item__top';

    const nameEl = document.createElement('div');
    nameEl.className = 'dm-item__name';
    nameEl.textContent = `${task.filename} (${task.qualityLabel})`;

    const badge = document.createElement('span');
    badge.className = `dm-item__status ${st.cls}`;
    badge.textContent = st.text;

    top.append(nameEl, badge);

    const track = document.createElement('div');
    track.className = 'progress-track';
    const fill = document.createElement('div');
    fill.className = 'progress-fill';
    fill.style.width = `${pct}%`;
    track.appendChild(fill);

    const stats = document.createElement('div');
    stats.className = 'dm-item__stats';

    const progressText = document.createElement('span');
    const downloadedStr = window.MohiSaveUI.formatBytes(task.downloadedBytes) || '0 B';
    const totalStr = totalKnown ? window.MohiSaveUI.formatBytes(task.totalBytes) : 'Streaming';
    progressText.textContent = totalKnown
      ? `${pct}% • ${downloadedStr} / ${totalStr}`
      : `${downloadedStr} downloaded`;

    const speedText = document.createElement('span');
    if (task.status === 'downloading') {
      const eta = totalKnown
        ? formatEta(Math.max(0, task.totalBytes - task.downloadedBytes), task.speedBytesPerSec)
        : '';
      const speedLabel = window.MohiSaveUI.formatSpeed(task.speedBytesPerSec);
      speedText.textContent = eta ? `Speed: ${speedLabel} • ${eta}` : `Speed: ${speedLabel}`;
    } else if (task.status === 'failed') {
      speedText.textContent = task.errorMessage || 'Network interruption';
    } else if (task.status === 'paused') {
      speedText.textContent = task.supportsResume
        ? 'Paused cleanly — ready to resume'
        : 'Paused';
    } else if (task.status === 'completed') {
      speedText.textContent = 'Saved cleanly to device';
    } else {
      speedText.textContent = '';
    }

    stats.append(progressText, speedText);

    const controls = document.createElement('div');
    controls.className = 'dm-item__controls';

    if (task.status === 'downloading') {
      if (task.supportsResume) {
        const pauseBtn = document.createElement('button');
        pauseBtn.type = 'button';
        pauseBtn.className = 'btn btn-glass btn-sm';
        pauseBtn.textContent = 'Pause';
        pauseBtn.addEventListener('click', () => pauseDownload(task.id));
        controls.appendChild(pauseBtn);
      }
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-danger btn-sm';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => cancelDownload(task.id));
      controls.appendChild(cancelBtn);
    } else if (task.status === 'paused') {
      const resumeBtn = document.createElement('button');
      resumeBtn.type = 'button';
      resumeBtn.className = 'btn btn-primary btn-sm';
      resumeBtn.textContent = 'Resume';
      resumeBtn.addEventListener('click', () => resumeDownload(task.id));
      controls.appendChild(resumeBtn);

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-danger btn-sm';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => cancelDownload(task.id));
      controls.appendChild(cancelBtn);
    } else if (task.status === 'failed' || task.status === 'cancelled') {
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'btn btn-primary btn-sm';
      retryBtn.textContent = 'Retry';
      retryBtn.addEventListener('click', () => retryDownload(task.id));
      controls.appendChild(retryBtn);
    } else if (task.status === 'completed' && task.blob) {
      const saveAgainBtn = document.createElement('button');
      saveAgainBtn.type = 'button';
      saveAgainBtn.className = 'btn btn-primary btn-sm';
      saveAgainBtn.textContent = 'Save File Again';
      saveAgainBtn.addEventListener('click', () => triggerBlobSave(task.blob, task.filename));
      controls.appendChild(saveAgainBtn);
    }

    row.append(top, track, stats, controls);
    section.classList.add('is-visible');
  }

  async function pumpTask(task) {
    task.status = 'downloading';
    task.errorMessage = '';
    task.controller = new AbortController();
    renderTask(task);

    const headers = {};
    const resuming = task.supportsResume && task.downloadedBytes > 0;
    if (resuming) {
      headers.Range = `bytes=${task.downloadedBytes}-`;
    } else {
      task.chunks = [];
      task.downloadedBytes = 0;
    }

    try {
      const response = await fetch(task.downloadUrl, {
        headers,
        signal: task.controller.signal,
      });

      if (!response.ok && response.status !== 206) {
        let errText = `Server returned HTTP ${response.status}`;
        try {
          const errJson = await response.json();
          if (errJson?.message) errText = errJson.message;
        } catch {
          // ignore non-json
        }
        throw new Error(errText);
      }

      // If server returned 200 instead of 206 when resuming, reset buffer cleanly
      if (resuming && response.status !== 206) {
        task.chunks = [];
        task.downloadedBytes = 0;
      }

      const contentRange = response.headers.get('content-range');
      if (contentRange) {
        const match = contentRange.match(/\/(\d+)$/);
        if (match) {
          task.totalBytes = Number.parseInt(match[1], 10);
        }
      } else if (!task.totalBytes) {
        const len = Number.parseInt(response.headers.get('content-length') || '', 10);
        if (Number.isFinite(len) && len > 0) {
          task.totalBytes = len;
        }
      }

      const acceptRanges = response.headers.get('accept-ranges') || '';
      if (acceptRanges.toLowerCase().includes('bytes')) {
        task.supportsResume = true;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        const blob = await response.blob();
        task.downloadedBytes = blob.size;
        task.totalBytes = blob.size;
        task.blob = blob;
        task.status = 'completed';
        renderTask(task);
        triggerBlobSave(blob, task.filename);
        task.onComplete?.(task);
        return;
      }

      let windowStart = performance.now();
      let windowBytes = 0;
      let lastUiUpdate = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          task.chunks.push(value);
          task.downloadedBytes += value.byteLength;
          windowBytes += value.byteLength;

          const now = performance.now();
          const elapsedSec = (now - windowStart) / 1000;
          if (elapsedSec >= 0.4) {
            task.speedBytesPerSec = windowBytes / elapsedSec;
            windowStart = now;
            windowBytes = 0;
          }

          if (now - lastUiUpdate >= 120) {
            lastUiUpdate = now;
            renderTask(task);
          }
        }
      }

      task.blob = new Blob(task.chunks, { type: task.mimeType || 'video/mp4' });
      task.chunks = [];
      task.status = 'completed';
      task.speedBytesPerSec = 0;
      renderTask(task);
      triggerBlobSave(task.blob, task.filename);
      window.MohiSaveUI.toast(`Downloaded ${task.filename}`, 'success');
      task.onComplete?.(task);
    } catch (err) {
      if (err && err.name === 'AbortError') {
        if (task.pendingAction === 'pause') {
          task.status = 'paused';
        } else {
          task.status = 'cancelled';
          task.chunks = [];
          task.downloadedBytes = 0;
        }
        task.pendingAction = null;
        renderTask(task);
        return;
      }

      task.status = 'failed';
      task.errorMessage = err?.message || 'Download failed.';
      task.speedBytesPerSec = 0;
      renderTask(task);
      window.MohiSaveUI.toast(task.errorMessage, 'error');
    }
  }

  function startDownload(options) {
    taskCounter += 1;
    const task = {
      id: taskCounter,
      downloadUrl: options.downloadUrl,
      filename: options.filename || 'mohisave-video.mp4',
      qualityLabel: options.qualityLabel || 'Original Quality',
      mimeType: options.mimeType || 'video/mp4',
      totalBytes: Number.isFinite(options.sizeBytes) ? options.sizeBytes : null,
      supportsResume: Boolean(options.supportsResume),
      downloadedBytes: 0,
      speedBytesPerSec: 0,
      chunks: [],
      blob: null,
      status: 'downloading',
      errorMessage: '',
      controller: null,
      pendingAction: null,
      onComplete: options.onComplete,
    };

    tasks.set(task.id, task);
    pumpTask(task);
    section.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return task.id;
  }

  function pauseDownload(id) {
    const task = tasks.get(id);
    if (!task || task.status !== 'downloading') return;
    task.pendingAction = 'pause';
    task.controller?.abort();
  }

  function resumeDownload(id) {
    const task = tasks.get(id);
    if (!task || task.status !== 'paused') return;
    pumpTask(task);
  }

  function retryDownload(id) {
    const task = tasks.get(id);
    if (!task) return;
    if (!task.supportsResume) {
      task.chunks = [];
      task.downloadedBytes = 0;
    }
    pumpTask(task);
  }

  function cancelDownload(id) {
    const task = tasks.get(id);
    if (!task) return;
    if (task.status === 'downloading') {
      task.pendingAction = 'cancel';
      task.controller?.abort();
    } else {
      task.status = 'cancelled';
      task.chunks = [];
      task.downloadedBytes = 0;
      renderTask(task);
    }
  }

  clearCompletedBtn?.addEventListener('click', () => {
    for (const [id, task] of tasks.entries()) {
      if (task.status === 'completed' || task.status === 'cancelled') {
        tasks.delete(id);
        document.getElementById(`dm-task-${id}`)?.remove();
      }
    }
    if (tasks.size === 0) {
      section.classList.remove('is-visible');
    }
  });

  window.MohiSaveDownloader = {
    startDownload,
    pauseDownload,
    resumeDownload,
    retryDownload,
    cancelDownload,
  };
})();
