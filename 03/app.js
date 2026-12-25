(() => {
  const STORAGE_KEYS = {
    BOOKMARKS: "bmc_yt_bookmarks",
    WATCHED: "bmc_yt_watched",
    CUSTOM_VIDEOS: "bmc_yt_custom_videos",
    API_KEY: "bmc_yt_api_key",
    THEME: "bmc_yt_theme"
  };

  const CATEGORY_LABELS = {
    all: "전체",
    unreal: "언리얼 엔진",
    unity: "유니티",
    external: "강의 · 외부",
    other: "자동화 · 기타",
    bookmarked: "북마크"
  };

  const state = {
    videos: [],
    filtered: [],
    category: "all",
    search: "",
    sort: "newest",
    bookmarks: new Set(loadJson(STORAGE_KEYS.BOOKMARKS, [])),
    watched: new Set(loadJson(STORAGE_KEYS.WATCHED, [])),
    currentVideoId: null
  };

  const el = {
    videoGrid: document.getElementById("videoGrid"),
    emptyState: document.getElementById("emptyState"),
    searchInput: document.getElementById("searchInput"),
    clearSearchBtn: document.getElementById("clearSearchBtn"),
    categoryTabs: document.getElementById("categoryTabs"),
    sortSelect: document.getElementById("sortSelect"),
    statTotal: document.getElementById("statTotal"),
    statFiltered: document.getElementById("statFiltered"),
    statBookmarks: document.getElementById("statBookmarks"),
    dataSourcePill: document.getElementById("dataSourcePill"),
    themeToggleBtn: document.getElementById("themeToggleBtn"),
    resetFiltersBrand: document.getElementById("resetFiltersBrand"),
    resetEmptyBtn: document.getElementById("resetEmptyBtn"),

    playerModal: document.getElementById("playerModal"),
    youtubeIframe: document.getElementById("youtubeIframe"),
    modalCategory: document.getElementById("modalCategory"),
    modalTitle: document.getElementById("modalTitle"),
    modalChannel: document.getElementById("modalChannel"),
    modalDate: document.getElementById("modalDate"),
    modalViews: document.getElementById("modalViews"),
    modalDescription: document.getElementById("modalDescription"),
    modalBookmarkBtn: document.getElementById("modalBookmarkBtn"),
    modalCopyBtn: document.getElementById("modalCopyBtn"),
    modalYoutubeLink: document.getElementById("modalYoutubeLink"),
    modalPrevBtn: document.getElementById("modalPrevBtn"),
    modalNextBtn: document.getElementById("modalNextBtn"),

    openAddModalBtn: document.getElementById("openAddModalBtn"),
    addModal: document.getElementById("addModal"),
    addVideoForm: document.getElementById("addVideoForm"),
    addUrlInput: document.getElementById("addUrlInput"),
    addTitleInput: document.getElementById("addTitleInput"),
    addChannelInput: document.getElementById("addChannelInput"),
    addCategorySelect: document.getElementById("addCategorySelect"),
    addSubmitBtn: document.getElementById("addSubmitBtn"),

    openApiModalBtn: document.getElementById("openApiModalBtn"),
    apiModal: document.getElementById("apiModal"),
    apiSyncForm: document.getElementById("apiSyncForm"),
    apiKeyInput: document.getElementById("apiKeyInput"),
    apiQueryInput: document.getElementById("apiQueryInput"),
    apiStatusMsg: document.getElementById("apiStatusMsg"),
    clearApiKeyBtn: document.getElementById("clearApiKeyBtn"),
    apiSyncSubmitBtn: document.getElementById("apiSyncSubmitBtn"),

    toast: document.getElementById("toast")
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function mergeVideos(baseList, extraList) {
    const map = new Map();
    for (const v of baseList) map.set(v.id, v);
    for (const v of extraList) map.set(v.id, { ...map.get(v.id), ...v });
    return Array.from(map.values());
  }

  function initTheme() {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME) || "dark";
    applyTheme(saved);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    el.themeToggleBtn.textContent = theme === "dark" ? "🌙" : "☀️";
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
  }

  function formatViews(views) {
    if (views === null || views === undefined || Number.isNaN(Number(views))) {
      return "조회수 정보 없음";
    }
    const n = Number(views);
    if (n >= 10000) {
      return `조회수 ${(n / 10000).toFixed(1).replace(/\.0$/, "")}만회`;
    }
    return `조회수 ${n.toLocaleString("ko-KR")}회`;
  }

  function formatDate(dateStr) {
    if (!dateStr) return "";
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function linkifyDescription(text) {
    const safe = escapeHtml(text || "설명이 없습니다.");
    return safe.replace(
      /(https?:\/\/[^\s<]+)/g,
      '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>'
    );
  }

  function showToast(message) {
    el.toast.textContent = message;
    el.toast.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      el.toast.classList.add("hidden");
    }, 2400);
  }

  function applyFiltersAndRender() {
    const q = state.search.trim().toLowerCase();

    let list = state.videos.filter((v) => {
      if (state.category === "bookmarked") {
        if (!state.bookmarks.has(v.id)) return false;
      } else if (state.category !== "all") {
        if (v.category !== state.category) return false;
      }

      if (!q) return true;
      const haystack = [
        v.title,
        v.channel,
        v.description || "",
        ...(v.tags || [])
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });

    list.sort((a, b) => {
      if (state.sort === "newest") {
        return new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0);
      }
      if (state.sort === "oldest") {
        return new Date(a.publishedAt || 0) - new Date(b.publishedAt || 0);
      }
      if (state.sort === "views") {
        return (b.views || 0) - (a.views || 0);
      }
      if (state.sort === "title") {
        return a.title.localeCompare(b.title, "ko");
      }
      return 0;
    });

    state.filtered = list;
    renderStats();
    renderGrid();
  }

  function renderStats() {
    el.statTotal.textContent = state.videos.length;
    el.statFiltered.textContent = state.filtered.length;
    el.statBookmarks.textContent = state.bookmarks.size;
  }

  function renderGrid() {
    if (state.filtered.length === 0) {
      el.videoGrid.innerHTML = "";
      el.emptyState.classList.remove("hidden");
      return;
    }

    el.emptyState.classList.add("hidden");
    const fragment = document.createDocumentFragment();

    for (const video of state.filtered) {
      const card = document.createElement("article");
      card.className = "video-card";
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.setAttribute("aria-label", `${video.title} 재생`);

      const isBookmarked = state.bookmarks.has(video.id);
      const isWatched = state.watched.has(video.id);
      const catLabel = CATEGORY_LABELS[video.category] || "기타";

      card.innerHTML = `
        <div class="thumb-wrap">
          <img
            src="https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/hqdefault.jpg"
            alt="${escapeHtml(video.title)}"
            loading="lazy"
            onerror="this.onerror=null;this.src='https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/mqdefault.jpg';"
          />
          <div class="play-overlay">
            <span class="play-circle" aria-hidden="true">▶</span>
          </div>
          ${isWatched ? '<span class="watched-badge">시청함</span>' : ""}
          ${video.duration ? `<span class="duration-badge">${escapeHtml(video.duration)}</span>` : ""}
        </div>
        <div class="card-body">
          <div class="card-top-row">
            <span class="cat-tag ${video.category === "external" ? "external" : ""}">${escapeHtml(catLabel)}</span>
            <button
              type="button"
              class="bookmark-btn ${isBookmarked ? "active" : ""}"
              title="${isBookmarked ? "북마크 해제" : "북마크 추가"}"
              aria-label="북마크 토글"
            >${isBookmarked ? "★" : "☆"}</button>
          </div>
          <h3 class="card-title">${escapeHtml(video.title)}</h3>
          <div class="card-meta">
            <span class="card-channel">${escapeHtml(video.channel)}</span>
            <span>${formatViews(video.views)} · ${formatDate(video.publishedAt)}</span>
          </div>
        </div>
      `;

      const bookmarkBtn = card.querySelector(".bookmark-btn");
      bookmarkBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleBookmark(video.id);
      });

      card.addEventListener("click", () => openPlayer(video.id));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openPlayer(video.id);
        }
      });

      fragment.appendChild(card);
    }

    el.videoGrid.innerHTML = "";
    el.videoGrid.appendChild(fragment);
  }

  function toggleBookmark(videoId) {
    if (state.bookmarks.has(videoId)) {
      state.bookmarks.delete(videoId);
      showToast("북마크에서 제거했습니다.");
    } else {
      state.bookmarks.add(videoId);
      showToast("북마크에 추가했습니다.");
    }
    saveJson(STORAGE_KEYS.BOOKMARKS, Array.from(state.bookmarks));
    if (state.currentVideoId === videoId) {
      updateModalBookmarkBtn(videoId);
    }
    applyFiltersAndRender();
  }

  function updateModalBookmarkBtn(videoId) {
    const active = state.bookmarks.has(videoId);
    el.modalBookmarkBtn.textContent = active ? "★ 북마크됨" : "☆ 북마크";
  }

  function openPlayer(videoId) {
    const video = state.videos.find((v) => v.id === videoId);
    if (!video) return;

    state.currentVideoId = videoId;
    state.watched.add(videoId);
    saveJson(STORAGE_KEYS.WATCHED, Array.from(state.watched));

    el.modalCategory.textContent = CATEGORY_LABELS[video.category] || "기타";
    el.modalTitle.textContent = video.title;
    el.modalChannel.textContent = video.channel;
    el.modalDate.textContent = formatDate(video.publishedAt);
    el.modalViews.textContent = formatViews(video.views);
    el.modalDescription.innerHTML = linkifyDescription(video.description);
    el.modalYoutubeLink.href = `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`;
    updateModalBookmarkBtn(video.id);

    el.youtubeIframe.src = `https://www.youtube.com/embed/${encodeURIComponent(video.id)}?autoplay=1&rel=0`;

    const idx = state.filtered.findIndex((v) => v.id === videoId);
    el.modalPrevBtn.disabled = idx <= 0;
    el.modalNextBtn.disabled = idx === -1 || idx >= state.filtered.length - 1;

    openModal(el.playerModal);
    applyFiltersAndRender();
  }

  function navigatePlayer(step) {
    if (!state.currentVideoId) return;
    const idx = state.filtered.findIndex((v) => v.id === state.currentVideoId);
    if (idx === -1) return;
    const next = state.filtered[idx + step];
    if (next) openPlayer(next.id);
  }

  function openModal(modalEl) {
    modalEl.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeModal(modalEl) {
    modalEl.classList.add("hidden");
    if (modalEl === el.playerModal) {
      el.youtubeIframe.src = "";
      state.currentVideoId = null;
    }
    const anyOpen = document.querySelector(".modal:not(.hidden)");
    if (!anyOpen) {
      document.body.style.overflow = "";
    }
  }

  function extractYouTubeId(input) {
    const trimmed = input.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
    try {
      const url = new URL(trimmed);
      if (url.hostname.includes("youtu.be")) {
        return url.pathname.replace("/", "").slice(0, 11);
      }
      if (url.searchParams.has("v")) {
        return url.searchParams.get("v").slice(0, 11);
      }
      const match = url.pathname.match(/\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})/);
      if (match) return match[1];
    } catch {
      return null;
    }
    return null;
  }

  async function fetchNoembedMeta(videoId) {
    try {
      const res = await fetch(`https://noembed.com/embed?url=https://www.youtube.com/watch?v=${videoId}`);
      if (!res.ok) return null;
      const data = await res.json();
      if (data.error) return null;
      return {
        title: data.title || "",
        channel: data.author_name || ""
      };
    } catch {
      return null;
    }
  }

  function parseIsoDuration(iso) {
    if (!iso) return "";
    const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!match) return "";
    const h = Number(match[1] || 0);
    const m = Number(match[2] || 0);
    const s = Number(match[3] || 0);
    if (h > 0) {
      return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function inferCategory(title, channel) {
    const text = `${title} ${channel}`.toLowerCase();
    if (channel !== "배민천" && (text.includes("coloso") || text.includes("콜로소") || text.includes("강의"))) {
      return "external";
    }
    if (text.includes("unreal") || text.includes("ue5") || text.includes("ue4") || text.includes("언리얼")) {
      return "unreal";
    }
    if (text.includes("unity") || text.includes("유니티")) {
      return "unity";
    }
    return channel === "배민천" ? "other" : "external";
  }

  async function syncWithYouTubeApi(apiKey, query) {
    const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
    searchUrl.searchParams.set("part", "snippet");
    searchUrl.searchParams.set("q", query);
    searchUrl.searchParams.set("type", "video");
    searchUrl.searchParams.set("maxResults", "25");
    searchUrl.searchParams.set("key", apiKey);

    const searchRes = await fetch(searchUrl);
    if (!searchRes.ok) {
      const errData = await searchRes.json().catch(() => ({}));
      throw new Error(errData.error?.message || `YouTube API 오류 (${searchRes.status})`);
    }
    const searchData = await searchRes.json();
    const ids = (searchData.items || []).map((item) => item.id?.videoId).filter(Boolean);
    if (ids.length === 0) return [];

    const videosUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
    videosUrl.searchParams.set("part", "snippet,statistics,contentDetails");
    videosUrl.searchParams.set("id", ids.join(","));
    videosUrl.searchParams.set("key", apiKey);

    const videosRes = await fetch(videosUrl);
    if (!videosRes.ok) {
      throw new Error(`영상 상세 조회 실패 (${videosRes.status})`);
    }
    const videosData = await videosRes.json();

    return (videosData.items || []).map((item) => {
      const title = item.snippet?.title || "제목 없음";
      const channel = item.snippet?.channelTitle || "알 수 없음";
      return {
        id: item.id,
        title,
        channel,
        category: inferCategory(title, channel),
        publishedAt: (item.snippet?.publishedAt || "").slice(0, 10),
        views: Number(item.statistics?.viewCount || 0),
        duration: parseIsoDuration(item.contentDetails?.duration),
        description: item.snippet?.description || "",
        tags: [query, channel]
      };
    });
  }

  function resetAllFilters() {
    state.category = "all";
    state.search = "";
    state.sort = "newest";
    el.searchInput.value = "";
    el.clearSearchBtn.classList.add("hidden");
    el.sortSelect.value = "newest";
    el.categoryTabs.querySelectorAll(".tab").forEach((t) => {
      const active = t.dataset.category === "all";
      t.classList.toggle("active", active);
      t.setAttribute("aria-selected", String(active));
    });
    applyFiltersAndRender();
  }

  function bindEvents() {
    el.themeToggleBtn.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme");
      applyTheme(current === "dark" ? "light" : "dark");
    });

    el.searchInput.addEventListener("input", (e) => {
      state.search = e.target.value;
      el.clearSearchBtn.classList.toggle("hidden", !state.search);
      applyFiltersAndRender();
    });

    el.clearSearchBtn.addEventListener("click", () => {
      state.search = "";
      el.searchInput.value = "";
      el.clearSearchBtn.classList.add("hidden");
      el.searchInput.focus();
      applyFiltersAndRender();
    });

    el.categoryTabs.addEventListener("click", (e) => {
      const btn = e.target.closest(".tab");
      if (!btn) return;
      state.category = btn.dataset.category;
      el.categoryTabs.querySelectorAll(".tab").forEach((t) => {
        const active = t === btn;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", String(active));
      });
      applyFiltersAndRender();
    });

    el.sortSelect.addEventListener("change", (e) => {
      state.sort = e.target.value;
      applyFiltersAndRender();
    });

    el.resetFiltersBrand.addEventListener("click", (e) => {
      e.preventDefault();
      resetAllFilters();
    });

    el.resetEmptyBtn.addEventListener("click", resetAllFilters);

    document.querySelectorAll("[data-close]").forEach((node) => {
      node.addEventListener("click", () => {
        const modal = document.getElementById(node.dataset.close);
        if (modal) closeModal(modal);
      });
    });

    el.modalBookmarkBtn.addEventListener("click", () => {
      if (state.currentVideoId) toggleBookmark(state.currentVideoId);
    });

    el.modalCopyBtn.addEventListener("click", async () => {
      if (!state.currentVideoId) return;
      const url = `https://www.youtube.com/watch?v=${state.currentVideoId}`;
      try {
        await navigator.clipboard.writeText(url);
        showToast("유튜브 링크를 복사했습니다.");
      } catch {
        showToast(url);
      }
    });

    el.modalPrevBtn.addEventListener("click", () => navigatePlayer(-1));
    el.modalNextBtn.addEventListener("click", () => navigatePlayer(1));

    el.openAddModalBtn.addEventListener("click", () => {
      el.addVideoForm.reset();
      openModal(el.addModal);
      el.addUrlInput.focus();
    });

    el.addVideoForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const videoId = extractYouTubeId(el.addUrlInput.value);
      if (!videoId) {
        showToast("올바른 YouTube URL 또는 11자리 Video ID를 입력하세요.");
        return;
      }

      el.addSubmitBtn.disabled = true;
      el.addSubmitBtn.textContent = "확인 중...";

      let title = el.addTitleInput.value.trim();
      let channel = el.addChannelInput.value.trim();

      if (!title || !channel) {
        const meta = await fetchNoembedMeta(videoId);
        if (meta) {
          title = title || meta.title;
          channel = channel || meta.channel;
        }
      }

      const newVideo = {
        id: videoId,
        title: title || `YouTube Video (${videoId})`,
        channel: channel || "사용자 추가",
        category: el.addCategorySelect.value,
        publishedAt: new Date().toISOString().slice(0, 10),
        views: null,
        duration: "",
        description: "사용자가 직접 추가한 유튜브 영상입니다.",
        tags: ["배민천", "사용자추가"]
      };

      const customVideos = loadJson(STORAGE_KEYS.CUSTOM_VIDEOS, []);
      const updatedCustom = mergeVideos(customVideos, [newVideo]);
      saveJson(STORAGE_KEYS.CUSTOM_VIDEOS, updatedCustom);

      state.videos = mergeVideos(state.videos, [newVideo]);
      el.addSubmitBtn.disabled = false;
      el.addSubmitBtn.textContent = "추가하기";
      closeModal(el.addModal);
      applyFiltersAndRender();
      showToast("영상이 목록에 추가되었습니다.");
    });

    el.openApiModalBtn.addEventListener("click", () => {
      el.apiKeyInput.value = localStorage.getItem(STORAGE_KEYS.API_KEY) || "";
      el.apiStatusMsg.classList.add("hidden");
      openModal(el.apiModal);
    });

    el.clearApiKeyBtn.addEventListener("click", () => {
      localStorage.removeItem(STORAGE_KEYS.API_KEY);
      el.apiKeyInput.value = "";
      el.apiStatusMsg.textContent = "저장된 API 키를 삭제했습니다.";
      el.apiStatusMsg.className = "api-status";
      el.apiStatusMsg.classList.remove("hidden");
    });

    el.apiSyncForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const apiKey = el.apiKeyInput.value.trim();
      const query = el.apiQueryInput.value.trim() || "배민천";

      if (!apiKey) {
        el.apiStatusMsg.textContent = "YouTube Data API v3 키를 입력해 주세요.";
        el.apiStatusMsg.className = "api-status error";
        el.apiStatusMsg.classList.remove("hidden");
        return;
      }

      localStorage.setItem(STORAGE_KEYS.API_KEY, apiKey);
      el.apiSyncSubmitBtn.disabled = true;
      el.apiSyncSubmitBtn.textContent = "불러오는 중...";
      el.apiStatusMsg.classList.add("hidden");

      try {
        const fetched = await syncWithYouTubeApi(apiKey, query);
        const customVideos = loadJson(STORAGE_KEYS.CUSTOM_VIDEOS, []);
        const mergedCustom = mergeVideos(customVideos, fetched);
        saveJson(STORAGE_KEYS.CUSTOM_VIDEOS, mergedCustom);

        state.videos = mergeVideos(state.videos, fetched);
        el.dataSourcePill.textContent = "YouTube API 실시간 동기화됨";
        el.apiStatusMsg.textContent = `성공! ${fetched.length}개의 영상을 불러와 목록에 병합했습니다.`;
        el.apiStatusMsg.className = "api-status success";
        el.apiStatusMsg.classList.remove("hidden");
        applyFiltersAndRender();
      } catch (err) {
        el.apiStatusMsg.textContent = err.message || "API 호출 중 오류가 발생했습니다.";
        el.apiStatusMsg.className = "api-status error";
        el.apiStatusMsg.classList.remove("hidden");
      } finally {
        el.apiSyncSubmitBtn.disabled = false;
        el.apiSyncSubmitBtn.textContent = "실시간 불러오기";
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const openModals = document.querySelectorAll(".modal:not(.hidden)");
        openModals.forEach((m) => closeModal(m));
        return;
      }

      if (!el.playerModal.classList.contains("hidden")) {
        if (e.key === "ArrowLeft") navigatePlayer(-1);
        if (e.key === "ArrowRight") navigatePlayer(1);
        return;
      }

      if (
        e.key === "/" &&
        document.activeElement.tagName !== "INPUT" &&
        document.activeElement.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        el.searchInput.focus();
      }
    });
  }

  function init() {
    initTheme();
    const customVideos = loadJson(STORAGE_KEYS.CUSTOM_VIDEOS, []);
    state.videos = mergeVideos(window.INITIAL_VIDEOS || [], customVideos);
    bindEvents();
    applyFiltersAndRender();
  }

  init();
})();
