(function () {
  'use strict';

  const STORAGE_KEY = 'qr_generator_history_v1';
  const MAX_HISTORY = 8;

  const form = document.getElementById('qr-form');
  const urlInput = document.getElementById('url-input');
  const clearBtn = document.getElementById('clear-btn');
  const protocolHint = document.getElementById('protocol-hint');
  const addHttpsBtn = document.getElementById('add-https-btn');
  const errorMsg = document.getElementById('error-msg');
  const ecSelect = document.getElementById('ec-select');
  const sizeSelect = document.getElementById('size-select');
  const marginSelect = document.getElementById('margin-select');
  const fgColorInput = document.getElementById('fg-color');
  const bgColorInput = document.getElementById('bg-color');
  const fgHex = document.getElementById('fg-hex');
  const bgHex = document.getElementById('bg-hex');
  const segButtons = document.querySelectorAll('.seg-btn');
  const chips = document.querySelectorAll('.chip');
  const presetDots = document.querySelectorAll('.preset-dot');

  const canvas = document.getElementById('qr-canvas');
  const emptyState = document.getElementById('empty-state');
  const qrMeta = document.getElementById('qr-meta');
  const downloadPngBtn = document.getElementById('download-png');
  const downloadSvgBtn = document.getElementById('download-svg');
  const copyImgBtn = document.getElementById('copy-img');
  const historyList = document.getElementById('history-list');
  const clearHistoryBtn = document.getElementById('clear-history');
  const toastEl = document.getElementById('toast');

  let currentQR = null;
  let moduleStyle = 'square';
  let toastTimer = null;

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('show');
    }, 2200);
  }

  function showError(msg) {
    errorMsg.textContent = msg;
    errorMsg.classList.remove('hidden');
  }

  function clearError() {
    errorMsg.textContent = '';
    errorMsg.classList.add('hidden');
  }

  function updateProtocolHint(value) {
    const trimmed = value.trim();
    if (
      trimmed.length > 0 &&
      !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) &&
      trimmed.includes('.')
    ) {
      protocolHint.classList.remove('hidden');
    } else {
      protocolHint.classList.add('hidden');
    }
  }

  function setActionsEnabled(enabled) {
    downloadPngBtn.disabled = !enabled;
    downloadSvgBtn.disabled = !enabled;
    copyImgBtn.disabled = !enabled;
  }

  function renderCanvas(qr, targetCanvas, pixelSize) {
    const margin = parseInt(marginSelect.value, 10);
    const fg = fgColorInput.value;
    const bg = bgColorInput.value;
    const totalModules = qr.size + margin * 2;
    const cellSize = pixelSize / totalModules;

    targetCanvas.width = pixelSize;
    targetCanvas.height = pixelSize;

    const ctx = targetCanvas.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, pixelSize, pixelSize);
    ctx.fillStyle = fg;

    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (!qr.modules[r][c]) continue;
        const x = (c + margin) * cellSize;
        const y = (r + margin) * cellSize;

        if (moduleStyle === 'rounded') {
          const cx = x + cellSize / 2;
          const cy = y + cellSize / 2;
          const radius = cellSize * 0.42;
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Slight +0.35 overlap prevents hairline anti-aliasing gaps
          ctx.fillRect(
            Math.floor(x),
            Math.floor(y),
            Math.ceil(cellSize + 0.35),
            Math.ceil(cellSize + 0.35)
          );
        }
      }
    }
  }

  function generateQR(saveHistory) {
    const text = urlInput.value.trim();
    updateProtocolHint(text);
    clearError();

    if (!text) {
      currentQR = null;
      canvas.classList.add('hidden');
      emptyState.classList.remove('hidden');
      qrMeta.textContent = '대기 중';
      setActionsEnabled(false);
      return;
    }

    try {
      const qr = window.QRCodeEngine.generate(text, ecSelect.value);
      currentQR = { text, data: qr };
      canvas.classList.remove('hidden');
      emptyState.classList.add('hidden');
      renderCanvas(qr, canvas, 320);
      qrMeta.textContent = `버전 ${qr.version} · ${qr.size}×${qr.size} · 복원 ${qr.ecLevel}`;
      setActionsEnabled(true);

      if (saveHistory) {
        addHistory(text);
      }
    } catch (err) {
      currentQR = null;
      canvas.classList.add('hidden');
      emptyState.classList.remove('hidden');
      qrMeta.textContent = '오류';
      setActionsEnabled(false);
      showError(err.message || 'QR 코드를 생성할 수 없습니다.');
    }
  }

  function buildSVG(qr) {
    const margin = parseInt(marginSelect.value, 10);
    const fg = fgColorInput.value;
    const bg = bgColorInput.value;
    const total = qr.size + margin * 2;
    const parts = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">`,
      `<rect width="${total}" height="${total}" fill="${bg}" />`
    ];

    if (moduleStyle === 'rounded') {
      const circles = [];
      for (let r = 0; r < qr.size; r++) {
        for (let c = 0; c < qr.size; c++) {
          if (qr.modules[r][c]) {
            circles.push(`<circle cx="${c + margin + 0.5}" cy="${r + margin + 0.5}" r="0.42" />`);
          }
        }
      }
      parts.push(`<g fill="${fg}">${circles.join('')}</g>`);
    } else {
      let d = '';
      for (let r = 0; r < qr.size; r++) {
        for (let c = 0; c < qr.size; c++) {
          if (qr.modules[r][c]) {
            d += `M${c + margin},${r + margin}h1v1h-1z`;
          }
        }
      }
      parts.push(`<path d="${d}" fill="${fg}" />`);
    }

    parts.push('</svg>');
    return parts.join('');
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveHistoryList(items) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota / file:// restrictions if any
    }
  }

  function addHistory(url) {
    const items = loadHistory().filter((item) => item.url !== url);
    items.unshift({
      url,
      time: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })
    });
    saveHistoryList(items.slice(0, MAX_HISTORY));
    renderHistory();
  }

  function renderHistory() {
    const items = loadHistory();
    historyList.innerHTML = '';

    if (items.length === 0) {
      const li = document.createElement('li');
      li.className = 'history-empty';
      li.textContent = '아직 기록이 없습니다.';
      historyList.appendChild(li);
      return;
    }

    items.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'history-item';
      li.title = item.url;

      const urlSpan = document.createElement('span');
      urlSpan.className = 'history-url';
      urlSpan.textContent = item.url;

      const timeSpan = document.createElement('span');
      timeSpan.className = 'history-time';
      timeSpan.textContent = item.time;

      li.appendChild(urlSpan);
      li.appendChild(timeSpan);
      li.addEventListener('click', () => {
        urlInput.value = item.url;
        generateQR(false);
      });
      historyList.appendChild(li);
    });
  }

  // Event listeners
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    generateQR(true);
  });

  urlInput.addEventListener('input', () => {
    generateQR(false);
  });

  clearBtn.addEventListener('click', () => {
    urlInput.value = '';
    urlInput.focus();
    generateQR(false);
  });

  addHttpsBtn.addEventListener('click', () => {
    const val = urlInput.value.trim();
    if (val && !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(val)) {
      urlInput.value = 'https://' + val;
      generateQR(true);
    }
  });

  chips.forEach((chip) => {
    chip.addEventListener('click', () => {
      urlInput.value = chip.dataset.url;
      generateQR(true);
    });
  });

  ecSelect.addEventListener('change', () => generateQR(false));
  marginSelect.addEventListener('change', () => generateQR(false));

  segButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      segButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      moduleStyle = btn.dataset.style;
      generateQR(false);
    });
  });

  fgColorInput.addEventListener('input', () => {
    fgHex.textContent = fgColorInput.value.toUpperCase();
    generateQR(false);
  });

  bgColorInput.addEventListener('input', () => {
    bgHex.textContent = bgColorInput.value.toUpperCase();
    generateQR(false);
  });

  presetDots.forEach((dot) => {
    dot.addEventListener('click', () => {
      fgColorInput.value = dot.dataset.fg;
      bgColorInput.value = dot.dataset.bg;
      fgHex.textContent = dot.dataset.fg.toUpperCase();
      bgHex.textContent = dot.dataset.bg.toUpperCase();
      generateQR(false);
    });
  });

  downloadPngBtn.addEventListener('click', () => {
    if (!currentQR) return;
    const exportSize = parseInt(sizeSelect.value, 10);
    const offscreen = document.createElement('canvas');
    renderCanvas(currentQR.data, offscreen, exportSize);
    offscreen.toBlob((blob) => {
      if (blob) {
        downloadBlob(blob, 'qrcode.png');
        showToast(`PNG (${exportSize}px) 다운로드 완료`);
      }
    }, 'image/png');
  });

  downloadSvgBtn.addEventListener('click', () => {
    if (!currentQR) return;
    const svg = buildSVG(currentQR.data);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    downloadBlob(blob, 'qrcode.svg');
    showToast('SVG 다운로드 완료');
  });

  copyImgBtn.addEventListener('click', async () => {
    if (!currentQR) return;
    const exportSize = parseInt(sizeSelect.value, 10);
    const offscreen = document.createElement('canvas');
    renderCanvas(currentQR.data, offscreen, exportSize);

    try {
      const blob = await new Promise((resolve) => offscreen.toBlob(resolve, 'image/png'));
      if (navigator.clipboard && window.ClipboardItem && blob) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast('QR 코드 이미지가 클립보드에 복사되었습니다.');
      } else {
        showToast('이 브라우저 환경에서는 이미지 복사가 지원되지 않습니다. PNG 다운로드를 이용해 주세요.');
      }
    } catch {
      showToast('로컬 파일(file://) 보안 정책으로 복사가 제한될 수 있습니다. PNG 다운로드를 이용해 주세요.');
    }
  });

  clearHistoryBtn.addEventListener('click', () => {
    saveHistoryList([]);
    renderHistory();
    showToast('기록을 삭제했습니다.');
  });

  // Initial render
  renderHistory();
  generateQR(false);
})();
