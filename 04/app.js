(() => {
  const PRESETS = {
    balanced: {
      engineMode: "raster",
      quality: 0.65,
      scale: 1.2,
      grayscale: false,
      maxDim: 1600,
      recompressImages: true,
      compressStreams: true,
      stripMetadata: false
    },
    strong: {
      engineMode: "raster",
      quality: 0.4,
      scale: 0.85,
      grayscale: false,
      maxDim: 1100,
      recompressImages: true,
      compressStreams: true,
      stripMetadata: true
    },
    structural: {
      engineMode: "structural",
      quality: 0.7,
      scale: 1.2,
      grayscale: false,
      maxDim: 1400,
      recompressImages: true,
      compressStreams: true,
      stripMetadata: true
    }
  };

  const items = [];

  const el = {
    dropZone: document.getElementById("dropZone"),
    fileInput: document.getElementById("fileInput"),
    pickFileBtn: document.getElementById("pickFileBtn"),
    presetCards: document.querySelectorAll(".preset-card"),
    engineModeSelect: document.getElementById("engineModeSelect"),
    qualityRange: document.getElementById("qualityRange"),
    qualityValue: document.getElementById("qualityValue"),
    scaleRow: document.getElementById("scaleRow"),
    scaleRange: document.getElementById("scaleRange"),
    scaleValue: document.getElementById("scaleValue"),
    maxDimRow: document.getElementById("maxDimRow"),
    maxDimSelect: document.getElementById("maxDimSelect"),
    rasterCheckboxes: document.getElementById("rasterCheckboxes"),
    grayscaleCheck: document.getElementById("grayscaleCheck"),
    structuralCheckboxes: document.getElementById("structuralCheckboxes"),
    recompressImagesCheck: document.getElementById("recompressImagesCheck"),
    compressStreamsCheck: document.getElementById("compressStreamsCheck"),
    stripMetadataCheck: document.getElementById("stripMetadataCheck"),
    fileList: document.getElementById("fileList"),
    emptyResults: document.getElementById("emptyResults"),
    summaryText: document.getElementById("summaryText"),
    recompressAllBtn: document.getElementById("recompressAllBtn"),
    clearAllBtn: document.getElementById("clearAllBtn")
  };

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function updateModeVisibility() {
    const isRaster = el.engineModeSelect.value === "raster";
    el.scaleRow.classList.toggle("hidden", !isRaster);
    el.rasterCheckboxes.classList.toggle("hidden", !isRaster);
    el.maxDimRow.classList.toggle("hidden", isRaster);
    el.structuralCheckboxes.classList.toggle("hidden", isRaster);
  }

  function updateScaleLabel(val) {
    let hint = "보통";
    if (val >= 1.5) hint = "고화질";
    else if (val >= 1.1) hint = "권장";
    else if (val <= 0.9) hint = "최소 용량";
    el.scaleValue.textContent = `${val}x (${hint})`;
  }

  function getOptions() {
    return {
      engineMode: el.engineModeSelect.value,
      quality: Number(el.qualityRange.value) / 100,
      scale: Number(el.scaleRange.value),
      grayscale: el.grayscaleCheck.checked,
      maxDim: Number(el.maxDimSelect.value),
      recompressImages: el.recompressImagesCheck.checked,
      compressStreams: el.compressStreamsCheck.checked,
      stripMetadata: el.stripMetadataCheck.checked
    };
  }

  function setActivePreset(name) {
    el.presetCards.forEach((card) => {
      const active = card.dataset.preset === name;
      card.classList.toggle("active", active);
      const radio = card.querySelector("input[type='radio']");
      if (radio) radio.checked = active;
    });

    const p = PRESETS[name];
    if (p) {
      el.engineModeSelect.value = p.engineMode;
      el.qualityRange.value = Math.round(p.quality * 100);
      el.qualityValue.textContent = `${el.qualityRange.value}%`;
      el.scaleRange.value = String(p.scale);
      updateScaleLabel(p.scale);
      el.grayscaleCheck.checked = p.grayscale;
      el.maxDimSelect.value = String(p.maxDim);
      el.recompressImagesCheck.checked = p.recompressImages;
      el.compressStreamsCheck.checked = p.compressStreams;
      el.stripMetadataCheck.checked = p.stripMetadata;
      updateModeVisibility();
    }
  }

  function updateSummary() {
    if (items.length === 0) {
      el.emptyResults.classList.remove("hidden");
      el.recompressAllBtn.classList.add("hidden");
      el.clearAllBtn.classList.add("hidden");
      el.summaryText.textContent = "아직 업로드된 PDF가 없습니다.";
      return;
    }

    el.emptyResults.classList.add("hidden");
    el.recompressAllBtn.classList.remove("hidden");
    el.clearAllBtn.classList.remove("hidden");

    const doneItems = items.filter((it) => it.status === "done");
    const totalOrig = doneItems.reduce((acc, it) => acc + it.originalSize, 0);
    const totalComp = doneItems.reduce((acc, it) => acc + it.compressedSize, 0);
    const savedPct = totalOrig > 0 ? Math.max(0, ((totalOrig - totalComp) / totalOrig) * 100) : 0;

    el.summaryText.textContent =
      doneItems.length > 0
        ? `${items.length}개 파일 중 ${doneItems.length}개 완료 · 총 ${formatBytes(totalOrig)} → ${formatBytes(totalComp)} (-${savedPct.toFixed(1)}%)`
        : `${items.length}개 파일 처리 중...`;
  }

  function renderItem(item) {
    let card = document.getElementById(`item-${item.uid}`);
    if (!card) {
      card = document.createElement("div");
      card.className = "file-item";
      card.id = `item-${item.uid}`;
      el.fileList.prepend(card);
    }

    let statusText = "대기 중";
    let statusClass = "working";
    if (item.status === "working") statusText = item.progressMsg || "압축 중...";
    if (item.status === "done") {
      statusText = item.keptOriginal ? "이미 최적화됨" : "압축 완료";
      statusClass = item.keptOriginal ? "warn" : "done";
    }
    if (item.status === "error") {
      statusText = "오류";
      statusClass = "error";
    }

    const savedPct =
      item.status === "done" && item.originalSize > 0
        ? ((item.originalSize - item.compressedSize) / item.originalSize) * 100
        : 0;

    const detailParts = [];
    if (item.stats) {
      if (item.stats.mode === "raster") {
        detailParts.push(`페이지 이미지화 압축 (${item.stats.numPages}페이지 · ${item.stats.scale}x 배율)`);
      } else {
        if (item.stats.foundImages > 0) {
          detailParts.push(`이미지 ${item.stats.foundImages}개 중 ${item.stats.optimizedImages}개 재인코딩`);
        }
        if (item.stats.compressedStreams > 0) detailParts.push(`스트림 ${item.stats.compressedStreams}개 압축`);
        if (item.stats.strippedMeta > 0) detailParts.push(`메타데이터 ${item.stats.strippedMeta}개 정리`);
        const sr = item.stats.skipReasons;
        if (sr && item.stats.optimizedImages < item.stats.foundImages) {
          const reasons = [];
          if (sr.alreadySmaller) reasons.push(`이미 최적 ${sr.alreadySmaller}`);
          if (sr.unsupportedColorSpace) reasons.push(`미지원 색공간 ${sr.unsupportedColorSpace}`);
          if (sr.jpxDecode) reasons.push(`JPXDecode(JPEG2000) ${sr.jpxDecode}`);
          if (sr.ccittOrJbig2) reasons.push(`CCITT/JBIG2 ${sr.ccittOrJbig2}`);
          if (sr.otherFilter) reasons.push(`기타필터 ${sr.otherFilter}`);
          if (sr.jpegDecodeFail) reasons.push(`디코딩불가(CMYK등) ${sr.jpegDecodeFail}`);
          if (sr.inflateFail) reasons.push(`Flate해제실패 ${sr.inflateFail}`);
          if (sr.unfilterFail) reasons.push(`Predictor실패 ${sr.unfilterFail}`);
          if (reasons.length) detailParts.push(`건너뜀(${reasons.join(", ")})`);
        }
      }
    }

    card.innerHTML = `
      <div class="file-top">
        <div class="file-name">${escapeHtml(item.file.name)}</div>
        <span class="file-status ${statusClass}">${escapeHtml(statusText)}</span>
      </div>
      ${
        item.status === "working"
          ? `<div class="progress-bar"><div class="progress-fill" style="width:${item.progress || 0}%"></div></div>`
          : ""
      }
      ${
        item.status === "done"
          ? `
        <div class="file-metrics">
          <div class="size-compare">
            <span class="size-old">${formatBytes(item.originalSize)}</span>
            <span>→</span>
            <span class="size-new">${formatBytes(item.compressedSize)}</span>
            <span class="size-badge ${item.keptOriginal ? "neutral" : ""}">
              ${item.keptOriginal ? "(원본 유지)" : `(-${savedPct.toFixed(1)}%)`}
            </span>
          </div>
          <div class="file-actions">
            <button type="button" class="btn btn-success btn-sm" data-download="${item.uid}">⬇ 다운로드</button>
          </div>
        </div>
        <div class="file-detail">
          ${detailParts.length > 0 ? detailParts.join(" · ") : "추가 압축 가능한 항목이 없어 원본을 유지했습니다."}
        </div>
      `
          : ""
      }
      ${
        item.status === "error"
          ? `<div class="file-detail" style="color:#fca5a5;">${escapeHtml(item.errorMsg)}</div>`
          : ""
      }
    `;

    const dlBtn = card.querySelector(`[data-download="${item.uid}"]`);
    if (dlBtn) {
      dlBtn.addEventListener("click", () => downloadItem(item));
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function downloadItem(item) {
    if (!item.blobUrl) return;
    const a = document.createElement("a");
    const baseName = item.file.name.replace(/\.pdf$/i, "");
    a.href = item.blobUrl;
    a.download = `${baseName}_compressed.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function processItem(item) {
    if (item.blobUrl) {
      URL.revokeObjectURL(item.blobUrl);
      item.blobUrl = null;
    }

    item.status = "working";
    item.progress = 3;
    item.progressMsg = "메모리로 읽는 중...";
    renderItem(item);
    updateSummary();

    try {
      if (!item.arrayBuffer) {
        item.arrayBuffer = await item.file.arrayBuffer();
      }
      const options = getOptions();
      const runner =
        options.engineMode === "raster"
          ? window.compressPdfByRasterizing
          : window.compressPdfInMemory;

      const result = await runner(item.arrayBuffer, options, (pct, msg) => {
        item.progress = pct;
        item.progressMsg = msg;
        renderItem(item);
      });

      const outBlob = new Blob([result.bytes], { type: "application/pdf" });
      item.blobUrl = URL.createObjectURL(outBlob);
      item.originalSize = result.originalSize;
      item.compressedSize = result.compressedSize;
      item.keptOriginal = result.keptOriginal;
      item.stats = result.stats;
      item.status = "done";
    } catch (err) {
      item.status = "error";
      item.errorMsg = err?.message || "PDF 처리 중 오류가 발생했습니다.";
    }

    renderItem(item);
    updateSummary();
  }

  function handleFiles(fileList) {
    const pdfs = Array.from(fileList).filter(
      (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name)
    );
    if (pdfs.length === 0) return;

    for (const file of pdfs) {
      const item = {
        uid: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        arrayBuffer: null,
        blobUrl: null,
        status: "working",
        progress: 0,
        originalSize: file.size,
        compressedSize: file.size
      };
      items.push(item);
      processItem(item);
    }
  }

  function clearMemory() {
    for (const item of items) {
      if (item.blobUrl) URL.revokeObjectURL(item.blobUrl);
      item.arrayBuffer = null;
    }
    items.length = 0;
    el.fileList.innerHTML = "";
    el.fileInput.value = "";
    updateSummary();
  }

  // Events
  el.pickFileBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    el.fileInput.click();
  });

  el.dropZone.addEventListener("click", () => el.fileInput.click());
  el.dropZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      el.fileInput.click();
    }
  });

  el.fileInput.addEventListener("change", (e) => {
    handleFiles(e.target.files);
    el.fileInput.value = "";
  });

  el.dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    el.dropZone.classList.add("dragover");
  });

  el.dropZone.addEventListener("dragleave", () => {
    el.dropZone.classList.remove("dragover");
  });

  el.dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    el.dropZone.classList.remove("dragover");
    handleFiles(e.dataTransfer.files);
  });

  el.presetCards.forEach((card) => {
    card.addEventListener("click", () => setActivePreset(card.dataset.preset));
  });

  const markCustom = () => setActivePreset("custom");
  el.engineModeSelect.addEventListener("change", () => {
    updateModeVisibility();
    markCustom();
  });
  el.qualityRange.addEventListener("input", () => {
    el.qualityValue.textContent = `${el.qualityRange.value}%`;
    markCustom();
  });
  el.scaleRange.addEventListener("input", () => {
    updateScaleLabel(parseFloat(el.scaleRange.value));
    markCustom();
  });
  el.grayscaleCheck.addEventListener("change", markCustom);
  el.maxDimSelect.addEventListener("change", markCustom);
  el.recompressImagesCheck.addEventListener("change", markCustom);
  el.compressStreamsCheck.addEventListener("change", markCustom);
  el.stripMetadataCheck.addEventListener("change", markCustom);

  el.recompressAllBtn.addEventListener("click", () => {
    for (const item of items) {
      processItem(item);
    }
  });

  el.clearAllBtn.addEventListener("click", clearMemory);
  window.addEventListener("beforeunload", clearMemory);

  setActivePreset("balanced");
})();
