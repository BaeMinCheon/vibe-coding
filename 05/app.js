(() => {
  const state = {
    // Strictly in-memory store: [{ id, name, size, numPages, pages }]
    files: [],
    activeFileId: null,
    activeTab: "pages",
    previewPage: "all",
    toastTimer: null
  };

  // DOM References
  const dropZone = document.getElementById("dropZone");
  const fileInput = document.getElementById("fileInput");
  const pickFileBtn = document.getElementById("pickFileBtn");

  const includeNewlinesCheck = document.getElementById("includeNewlinesInSpaces");
  const excludePunctCheck = document.getElementById("excludePunctuationOnly");
  const collapseSpacesCheck = document.getElementById("collapseConsecutiveSpaces");

  const fileListCard = document.getElementById("fileListCard");
  const fileCountEl = document.getElementById("fileCount");
  const fileListEl = document.getElementById("fileList");
  const multiFileTotalEl = document.getElementById("multiFileTotal");
  const clearAllBtn = document.getElementById("clearAllBtn");

  const emptyState = document.getElementById("emptyState");
  const progressCard = document.getElementById("progressCard");
  const progressTitle = document.getElementById("progressTitle");
  const progressPercent = document.getElementById("progressPercent");
  const progressBar = document.getElementById("progressBar");
  const progressDetail = document.getElementById("progressDetail");

  const reportContainer = document.getElementById("reportContainer");
  const activeFileNameEl = document.getElementById("activeFileName");
  const activeFileMetaEl = document.getElementById("activeFileMeta");
  const scannedWarningEl = document.getElementById("scannedWarning");

  const statWordsEl = document.getElementById("statWords");
  const statWordsSubEl = document.getElementById("statWordsSub");
  const statSpacesLabelEl = document.getElementById("statSpacesLabel");
  const statSpacesEl = document.getElementById("statSpaces");
  const statSpacesSubEl = document.getElementById("statSpacesSub");
  const statCharsWithSpacesEl = document.getElementById("statCharsWithSpaces");
  const statCharsWithoutSpacesEl = document.getElementById("statCharsWithoutSpaces");
  const statPagesEl = document.getElementById("statPages");
  const statLinesEl = document.getElementById("statLines");
  const statSpaceRatioEl = document.getElementById("statSpaceRatio");
  const statReadTimeEl = document.getElementById("statReadTime");

  const copySummaryBtn = document.getElementById("copySummaryBtn");
  const downloadCsvBtn = document.getElementById("downloadCsvBtn");

  const tabButtons = Array.from(document.querySelectorAll(".tab"));
  const tabPagesEl = document.getElementById("tabPages");
  const tabPreviewEl = document.getElementById("tabPreview");
  const pageTableBody = document.getElementById("pageTableBody");

  const previewControls = document.getElementById("previewControls");
  const previewPageSelect = document.getElementById("previewPageSelect");
  const visualizeSpacesCheck = document.getElementById("visualizeSpacesCheck");
  const previewMeta = document.getElementById("previewMeta");
  const textPreview = document.getElementById("textPreview");

  const toastEl = document.getElementById("toast");

  function getOptions() {
    return {
      includeNewlinesInSpaces: includeNewlinesCheck.checked,
      excludePunctuationOnly: excludePunctCheck.checked,
      collapseConsecutiveSpaces: collapseSpacesCheck.checked
    };
  }

  function formatNumber(n) {
    return Number(n || 0).toLocaleString("ko-KR");
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatReadingTime(minutes) {
    if (!minutes || minutes < 1) return "1분 미만";
    if (minutes < 60) return `약 ${Math.ceil(minutes)}분`;
    const h = Math.floor(minutes / 60);
    const m = Math.ceil(minutes % 60);
    return `약 ${h}시간 ${m}분`;
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.remove("hidden");
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      toastEl.classList.add("hidden");
    }, 2600);
  }

  function setProgress(visible, title = "", pct = 0, detail = "") {
    if (!visible) {
      progressCard.classList.add("hidden");
      return;
    }
    progressCard.classList.remove("hidden");
    progressTitle.textContent = title;
    progressPercent.textContent = `${pct}%`;
    progressBar.style.width = `${pct}%`;
    progressDetail.textContent = detail;
  }

  function getActiveFile() {
    return state.files.find((f) => f.id === state.activeFileId) || null;
  }

  function renderFileList() {
    const options = getOptions();
    fileCountEl.textContent = String(state.files.length);

    if (state.files.length === 0) {
      fileListCard.classList.add("hidden");
      fileListEl.innerHTML = "";
      multiFileTotalEl.classList.add("hidden");
      return;
    }

    fileListCard.classList.remove("hidden");
    fileListEl.innerHTML = "";

    let combinedWords = 0;
    let combinedSpaces = 0;
    let combinedPages = 0;

    for (const item of state.files) {
      const agg = window.PdfAnalyzer.aggregatePages(item.pages, options);
      combinedWords += agg.totals.words;
      combinedSpaces += agg.totals.spaces;
      combinedPages += item.numPages;

      const li = document.createElement("li");
      li.className = `file-item${item.id === state.activeFileId ? " active" : ""}`;
      li.tabIndex = 0;

      const info = document.createElement("div");
      info.className = "file-item-info";

      const nameEl = document.createElement("span");
      nameEl.className = "file-item-name";
      nameEl.textContent = item.name;

      const subEl = document.createElement("span");
      subEl.className = "file-item-sub";
      subEl.textContent = `단어 ${formatNumber(agg.totals.words)} · 공백 ${formatNumber(agg.totals.spaces)} · ${item.numPages}p`;

      info.appendChild(nameEl);
      info.appendChild(subEl);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "file-remove-btn";
      removeBtn.title = "메모리에서 제거";
      removeBtn.setAttribute("aria-label", `${item.name} 제거`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        removeFile(item.id);
      });

      li.appendChild(info);
      li.appendChild(removeBtn);

      const selectThis = () => {
        state.activeFileId = item.id;
        state.previewPage = "all";
        renderAll();
      };
      li.addEventListener("click", selectThis);
      li.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectThis();
        }
      });

      fileListEl.appendChild(li);
    }

    if (state.files.length > 1) {
      multiFileTotalEl.classList.remove("hidden");
      multiFileTotalEl.innerHTML =
        `전체 합계 (${state.files.length}개 파일 · ${formatNumber(combinedPages)}p): ` +
        `<strong>단어 ${formatNumber(combinedWords)}</strong> · ` +
        `<strong>공백 ${formatNumber(combinedSpaces)}</strong>`;
    } else {
      multiFileTotalEl.classList.add("hidden");
    }
  }

  function renderReport() {
    const active = getActiveFile();
    if (!active) {
      emptyState.classList.remove("hidden");
      reportContainer.classList.add("hidden");
      return;
    }

    emptyState.classList.add("hidden");
    reportContainer.classList.remove("hidden");

    const options = getOptions();
    const { totals, pages } = window.PdfAnalyzer.aggregatePages(active.pages, options);

    activeFileNameEl.textContent = active.name;
    activeFileMetaEl.textContent = `${formatBytes(active.size)} · 총 ${formatNumber(active.numPages)}페이지 · 로컬 메모리 분석 완료`;

    if (totals.charsWithoutSpaces === 0) {
      scannedWarningEl.classList.remove("hidden");
    } else {
      scannedWarningEl.classList.add("hidden");
    }

    statWordsEl.textContent = formatNumber(totals.words);
    statWordsSubEl.textContent = options.excludePunctuationOnly
      ? "공백 기준 어절 (단독 기호 제외)"
      : "공백 기준 전체 토큰";

    statSpacesLabelEl.textContent = options.includeNewlinesInSpaces
      ? "총 공백 수 (줄바꿈 포함)"
      : "총 공백 수 (띄어쓰기·탭)";
    statSpacesEl.textContent = formatNumber(totals.spaces);
    statSpacesSubEl.textContent = `가로 공백 ${formatNumber(totals.horizontalSpaces)} · 줄바꿈 ${formatNumber(totals.lineBreaks)}`;

    statCharsWithSpacesEl.textContent = formatNumber(totals.charsWithSpaces);
    statCharsWithoutSpacesEl.textContent = formatNumber(totals.charsWithoutSpaces);
    statPagesEl.textContent = formatNumber(active.numPages);
    statLinesEl.textContent = formatNumber(totals.lines);
    statSpaceRatioEl.textContent = `${totals.spaceRatio.toFixed(1)}%`;
    statReadTimeEl.textContent = formatReadingTime(totals.readingMinutes);

    renderPageTable(pages);
    populatePreviewSelect(active.numPages);
    renderPreview(pages);
  }

  function renderPageTable(pages) {
    pageTableBody.innerHTML = "";

    for (const p of pages) {
      const tr = document.createElement("tr");

      const tdPage = document.createElement("td");
      tdPage.textContent = `${p.pageNumber}페이지`;

      const tdWords = document.createElement("td");
      tdWords.className = "num";
      tdWords.textContent = formatNumber(p.stats.words);

      const tdSpaces = document.createElement("td");
      tdSpaces.className = "num";
      tdSpaces.textContent = formatNumber(p.stats.spaces);

      const tdCharsWith = document.createElement("td");
      tdCharsWith.className = "num";
      tdCharsWith.textContent = formatNumber(p.stats.charsWithSpaces);

      const tdCharsWithout = document.createElement("td");
      tdCharsWithout.className = "num";
      tdCharsWithout.textContent = formatNumber(p.stats.charsWithoutSpaces);

      const tdAction = document.createElement("td");
      tdAction.className = "action-col";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn-link";
      btn.textContent = "보기";
      btn.addEventListener("click", () => {
        state.previewPage = String(p.pageNumber);
        setActiveTab("preview");
      });
      tdAction.appendChild(btn);

      tr.append(tdPage, tdWords, tdSpaces, tdCharsWith, tdCharsWithout, tdAction);
      pageTableBody.appendChild(tr);
    }
  }

  function populatePreviewSelect(numPages) {
    const current = state.previewPage;
    previewPageSelect.innerHTML = "";

    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = `전체 페이지 (1~${numPages})`;
    previewPageSelect.appendChild(allOpt);

    for (let i = 1; i <= numPages; i++) {
      const opt = document.createElement("option");
      opt.value = String(i);
      opt.textContent = `${i}페이지`;
      previewPageSelect.appendChild(opt);
    }

    previewPageSelect.value =
      current === "all" || Number(current) <= numPages ? current : "all";
  }

  function renderPreview(pages) {
    const selected = previewPageSelect.value;
    let rawText = "";

    if (selected === "all") {
      rawText = pages
        .map((p) =>
          pages.length > 1 ? `--- [${p.pageNumber}페이지] ---\n${p.text}` : p.text
        )
        .join("\n\n");
      previewMeta.textContent = `전체 ${pages.length}페이지의 추출 텍스트를 표시 중입니다.`;
    } else {
      const pageNum = Number(selected);
      const found = pages.find((p) => p.pageNumber === pageNum);
      rawText = found ? found.text : "";
      if (found) {
        previewMeta.textContent =
          `${pageNum}페이지 · 단어 ${formatNumber(found.stats.words)}개 · 공백 ${formatNumber(found.stats.spaces)}개`;
      }
    }

    if (!rawText.trim()) {
      textPreview.textContent = "(추출된 텍스트가 없습니다)";
      return;
    }

    if (visualizeSpacesCheck.checked) {
      const escaped = escapeHtml(rawText)
        .replace(/[ \u00A0\u3000]/g, '<span class="ws-space">·</span>')
        .replace(/\t/g, '<span class="ws-space">→</span>')
        .replace(/\n/g, '<span class="ws-newline">↵</span>\n');
      textPreview.innerHTML = escaped;
    } else {
      textPreview.textContent = rawText;
    }
  }

  function setActiveTab(tabName) {
    state.activeTab = tabName;
    for (const btn of tabButtons) {
      const isActive = btn.dataset.tab === tabName;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
    }

    const isPreview = tabName === "preview";
    tabPagesEl.classList.toggle("hidden", isPreview);
    tabPreviewEl.classList.toggle("hidden", !isPreview);
    previewControls.classList.toggle("hidden", !isPreview);

    if (isPreview) {
      const active = getActiveFile();
      if (active) {
        const { pages } = window.PdfAnalyzer.aggregatePages(active.pages, getOptions());
        populatePreviewSelect(active.numPages);
        renderPreview(pages);
      }
    }
  }

  function renderAll() {
    renderFileList();
    renderReport();
  }

  function removeFile(id) {
    state.files = state.files.filter((f) => f.id !== id);
    if (state.activeFileId === id) {
      state.activeFileId = state.files.length > 0 ? state.files[0].id : null;
      state.previewPage = "all";
    }
    renderAll();
    showToast("해당 파일 데이터를 메모리에서 제거했습니다.");
  }

  function clearAllMemory() {
    state.files = [];
    state.activeFileId = null;
    state.previewPage = "all";
    fileInput.value = "";
    renderAll();
    showToast("모든 PDF 데이터를 메모리에서 완전히 비웠습니다.");
  }

  async function handleFiles(fileList) {
    const incoming = Array.from(fileList || []).filter(
      (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
    );

    if (incoming.length === 0) {
      showToast("PDF(.pdf) 파일만 업로드할 수 있습니다.");
      return;
    }

    emptyState.classList.add("hidden");

    let successCount = 0;
    for (let i = 0; i < incoming.length; i++) {
      const file = incoming[i];
      setProgress(
        true,
        `분석 중 (${i + 1}/${incoming.length}): ${file.name}`,
        5,
        "브라우저 메모리로 파일 읽는 중..."
      );

      try {
        const extracted = await window.PdfAnalyzer.extractPdfPages(
          file,
          (pct, detail) => {
            setProgress(
              true,
              `분석 중 (${i + 1}/${incoming.length}): ${file.name}`,
              pct,
              detail
            );
          }
        );

        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        state.files.unshift({
          id,
          name: file.name,
          size: file.size,
          numPages: extracted.numPages,
          pages: extracted.pages
        });
        state.activeFileId = id;
        state.previewPage = "all";
        successCount++;
      } catch (err) {
        console.error(err);
        showToast(`"${file.name}" 분석 실패: ${err.message || "지원하지 않는 PDF"}`);
      }
    }

    setProgress(false);
    fileInput.value = "";
    renderAll();

    if (successCount > 0) {
      showToast(
        successCount === 1
          ? "PDF 분석을 완료했습니다. (메모리 내 처리)"
          : `${successCount}개 PDF 분석을 완료했습니다. (메모리 내 처리)`
      );
    }
  }

  function copySummary() {
    const active = getActiveFile();
    if (!active) return;

    const options = getOptions();
    const { totals } = window.PdfAnalyzer.aggregatePages(active.pages, options);
    const lines = [
      `[PDF 단어·공백 분석 요약]`,
      `파일명: ${active.name}`,
      `페이지 수: ${formatNumber(active.numPages)}페이지`,
      `총 단어 수: ${formatNumber(totals.words)}`,
      `총 공백 수: ${formatNumber(totals.spaces)} (가로 공백 ${formatNumber(totals.horizontalSpaces)}, 줄바꿈 ${formatNumber(totals.lineBreaks)})`,
      `글자 수 (공백 포함): ${formatNumber(totals.charsWithSpaces)}`,
      `글자 수 (공백 제외): ${formatNumber(totals.charsWithoutSpaces)}`
    ].join("\n");

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lines).then(
        () => showToast("요약 결과를 클립보드에 복사했습니다."),
        () => showToast("클립보드 복사에 실패했습니다.")
      );
    } else {
      showToast("이 브라우저에서는 클립보드 복사를 지원하지 않습니다.");
    }
  }

  function downloadCsv() {
    const active = getActiveFile();
    if (!active) return;

    const options = getOptions();
    const { totals, pages } = window.PdfAnalyzer.aggregatePages(active.pages, options);

    const rows = [
      ["페이지", "단어 수", "공백 수", "가로 공백", "줄바꿈", "글자 수(공백 포함)", "글자 수(공백 제외)"]
    ];

    for (const p of pages) {
      rows.push([
        p.pageNumber,
        p.stats.words,
        p.stats.spaces,
        p.stats.horizontalSpaces,
        p.stats.lineBreaks,
        p.stats.charsWithSpaces,
        p.stats.charsWithoutSpaces
      ]);
    }

    rows.push([
      "합계",
      totals.words,
      totals.spaces,
      totals.horizontalSpaces,
      totals.lineBreaks,
      totals.charsWithSpaces,
      totals.charsWithoutSpaces
    ]);

    const csv = "\uFEFF" + rows.map((r) => r.join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    a.download = `${active.name.replace(/\.pdf$/i, "")}_word_space_stats.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("CSV 파일을 로컬에서 생성해 저장했습니다.");
  }

  // Event Listeners
  pickFileBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    fileInput.click();
  });

  dropZone.addEventListener("click", () => fileInput.click());
  dropZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });

  fileInput.addEventListener("change", (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files);
    }
  });

  ["dragenter", "dragover"].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.classList.add("drag-over");
    });
  });

  ["dragleave", "drop"].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.classList.remove("drag-over");
    });
  });

  dropZone.addEventListener("drop", (e) => {
    if (e.dataTransfer && e.dataTransfer.files) {
      handleFiles(e.dataTransfer.files);
    }
  });

  [includeNewlinesCheck, excludePunctCheck, collapseSpacesCheck].forEach((el) => {
    el.addEventListener("change", () => renderAll());
  });

  clearAllBtn.addEventListener("click", clearAllMemory);
  copySummaryBtn.addEventListener("click", copySummary);
  downloadCsvBtn.addEventListener("click", downloadCsv);

  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => setActiveTab(btn.dataset.tab));
  });

  previewPageSelect.addEventListener("change", () => {
    state.previewPage = previewPageSelect.value;
    const active = getActiveFile();
    if (active) {
      const { pages } = window.PdfAnalyzer.aggregatePages(active.pages, getOptions());
      renderPreview(pages);
    }
  });

  visualizeSpacesCheck.addEventListener("change", () => {
    const active = getActiveFile();
    if (active) {
      const { pages } = window.PdfAnalyzer.aggregatePages(active.pages, getOptions());
      renderPreview(pages);
    }
  });
})();
