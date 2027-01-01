/**
 * Pure Client-Side In-Memory PDF Text Extractor & Word/Space Counter
 * - Zero external API or network requests.
 * - Operates strictly on ArrayBuffer / Uint8Array in browser RAM.
 */
(() => {
  const HORIZONTAL_SPACE_REGEX = /[ \t\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
  const HORIZONTAL_SPACE_RUN_REGEX = /[ \t\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]+/g;
  const LINE_BREAK_REGEX = /\n/g;
  const ANY_WHITESPACE_REGEX = /\s/g;
  const PUNCT_ONLY_REGEX = /^[\p{P}\p{S}]+$/u;

  /**
   * Reconstructs readable text from pdf.js getTextContent().items,
   * preserving real spaces and line breaks while avoiding phantom spaces
   * between split glyphs inside the same word.
   */
  function reconstructPageText(items) {
    if (!Array.isArray(items) || items.length === 0) return "";

    let result = "";
    let prevEndX = null;
    let prevY = null;
    let prevFontSize = 12;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || typeof item.str !== "string") continue;

      const str = item.str;
      const transform = Array.isArray(item.transform) ? item.transform : null;
      const x = transform ? transform[4] : null;
      const y = transform ? transform[5] : null;
      const fontSize = transform
        ? Math.max(Math.hypot(transform[0], transform[1]), Math.hypot(transform[2], transform[3]), 1)
        : prevFontSize;
      const width = typeof item.width === "number" ? item.width : 0;

      if (str.length === 0) {
        if (item.hasEOL) {
          result += "\n";
          prevEndX = null;
          prevY = null;
        }
        continue;
      }

      if (result.length > 0 && !result.endsWith("\n")) {
        const yChanged =
          prevY !== null && y !== null && Math.abs(y - prevY) > Math.max(prevFontSize, fontSize) * 0.45;

        if (yChanged) {
          result += "\n";
        } else if (prevEndX !== null && x !== null) {
          const gap = x - prevEndX;
          const prevEndsWithSpace = /[ \t\u00A0\u3000]$/.test(result);
          const currStartsWithSpace = /^[ \t\u00A0\u3000]/.test(str);

          // Insert a single space when there is a clear horizontal gap between tokens
          if (!prevEndsWithSpace && !currStartsWithSpace && gap > fontSize * 0.22) {
            result += " ";
          }
        }
      }

      result += str;

      if (item.hasEOL) {
        result += "\n";
        prevEndX = null;
        prevY = null;
      } else {
        prevEndX = x !== null ? x + width : null;
        prevY = y;
        prevFontSize = fontSize;
      }
    }

    // Normalize CRLF / CR to LF and trim trailing newline added by final EOL
    return result.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  }

  /**
   * Computes word, space, character, and line statistics for a text string.
   */
  function countTextStats(text, options = {}) {
    const {
      includeNewlinesInSpaces = false,
      excludePunctuationOnly = true,
      collapseConsecutiveSpaces = false
    } = options;

    const safeText = typeof text === "string" ? text : "";
    if (!safeText) {
      return {
        words: 0,
        spaces: 0,
        horizontalSpaces: 0,
        lineBreaks: 0,
        charsWithSpaces: 0,
        charsWithoutSpaces: 0,
        lines: 0,
        spaceRatio: 0,
        readingMinutes: 0
      };
    }

    const rawHorizontalMatches = safeText.match(HORIZONTAL_SPACE_REGEX);
    const collapsedHorizontalMatches = safeText.match(HORIZONTAL_SPACE_RUN_REGEX);
    const horizontalSpaces = collapseConsecutiveSpaces
      ? (collapsedHorizontalMatches ? collapsedHorizontalMatches.length : 0)
      : (rawHorizontalMatches ? rawHorizontalMatches.length : 0);

    const lineBreakMatches = safeText.match(LINE_BREAK_REGEX);
    const lineBreaks = lineBreakMatches ? lineBreakMatches.length : 0;

    const spaces = includeNewlinesInSpaces
      ? horizontalSpaces + lineBreaks
      : horizontalSpaces;

    // Word counting: split on whitespace
    const tokens = safeText.trim().split(/\s+/).filter(Boolean);
    let words = 0;
    if (excludePunctuationOnly) {
      for (let i = 0; i < tokens.length; i++) {
        if (!PUNCT_ONLY_REGEX.test(tokens[i])) {
          words++;
        }
      }
    } else {
      words = tokens.length;
    }

    const charsWithSpaces = safeText.length;
    const allWsMatches = safeText.match(ANY_WHITESPACE_REGEX);
    const totalWhitespaceChars = allWsMatches ? allWsMatches.length : 0;
    const charsWithoutSpaces = charsWithSpaces - totalWhitespaceChars;

    const lines = safeText
      .split("\n")
      .filter((line) => line.trim().length > 0).length;

    const spaceRatio =
      charsWithSpaces > 0 ? (spaces / charsWithSpaces) * 100 : 0;

    const readingMinutes = words > 0 ? words / 250 : 0;

    return {
      words,
      spaces,
      horizontalSpaces,
      lineBreaks,
      charsWithSpaces,
      charsWithoutSpaces,
      lines,
      spaceRatio,
      readingMinutes
    };
  }

  /**
   * Aggregates stats across all pages of a PDF.
   */
  function aggregatePages(pages, options = {}) {
    const pageResults = pages.map((page) => ({
      pageNumber: page.pageNumber,
      text: page.text,
      stats: countTextStats(page.text, options)
    }));

    const totals = {
      words: 0,
      spaces: 0,
      horizontalSpaces: 0,
      lineBreaks: 0,
      charsWithSpaces: 0,
      charsWithoutSpaces: 0,
      lines: 0,
      spaceRatio: 0,
      readingMinutes: 0
    };

    for (const p of pageResults) {
      totals.words += p.stats.words;
      totals.spaces += p.stats.spaces;
      totals.horizontalSpaces += p.stats.horizontalSpaces;
      totals.lineBreaks += p.stats.lineBreaks;
      totals.charsWithSpaces += p.stats.charsWithSpaces;
      totals.charsWithoutSpaces += p.stats.charsWithoutSpaces;
      totals.lines += p.stats.lines;
    }

    totals.spaceRatio =
      totals.charsWithSpaces > 0
        ? (totals.spaces / totals.charsWithSpaces) * 100
        : 0;
    totals.readingMinutes = totals.words > 0 ? totals.words / 250 : 0;

    return {
      totals,
      pages: pageResults
    };
  }

  /**
   * Extracts text from a PDF File strictly inside browser memory.
   */
  async function extractPdfPages(file, onProgress) {
    if (typeof window.pdfjsLib === "undefined") {
      throw new Error("로컬 PDF 분석 엔진(pdf.js)을 불러오지 못했습니다.");
    }

    const isFileProtocol = window.location.protocol === "file:";
    if (!isFileProtocol) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.min.js";
    }

    if (typeof onProgress === "function") {
      onProgress(5, "파일을 브라우저 메모리로 읽는 중...");
    }

    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);

    // Quick header sanity check
    const header = String.fromCharCode(...bytes.slice(0, 5));
    if (header !== "%PDF-") {
      throw new Error("올바른 PDF 파일 형식이 아닙니다.");
    }

    const loadingTask = window.pdfjsLib.getDocument({
      data: bytes,
      disableWorker: isFileProtocol,
      isEvalSupported: false,
      useSystemFonts: true
    });

    const pdfDoc = await loadingTask.promise;
    const numPages = pdfDoc.numPages;
    const pages = [];

    try {
      for (let pageNum = 1; pageNum <= numPages; pageNum++) {
        const page = await pdfDoc.getPage(pageNum);
        const textContent = await page.getTextContent({
          normalizeWhitespace: false,
          disableCombineTextItems: false
        });

        const pageText = reconstructPageText(textContent.items);
        pages.push({
          pageNumber: pageNum,
          text: pageText
        });

        if (typeof page.cleanup === "function") {
          page.cleanup();
        }

        if (typeof onProgress === "function") {
          const pct = Math.round(10 + (pageNum / numPages) * 90);
          onProgress(pct, `페이지 분석 중... (${pageNum} / ${numPages})`);
        }
      }
    } finally {
      await pdfDoc.destroy();
      // Zero out raw PDF bytes in memory if the buffer wasn't detached by worker transfer
      if (bytes.buffer && bytes.buffer.byteLength > 0) {
        bytes.fill(0);
      }
    }

    return {
      numPages,
      pages
    };
  }

  window.PdfAnalyzer = {
    extractPdfPages,
    countTextStats,
    aggregatePages
  };
})();
