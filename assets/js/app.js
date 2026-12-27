(function () {
  "use strict";

  const BANK = window.QUESTION_BANK;
  const ROUTE = window.APP_ROUTE || { basePath: "./", lockedProgram: null, lockedSet: null };
  const LETTERS = ["A", "B", "C", "D", "E", "F"];

  const state = {
    view: "hub", // 'hub' | 'program' | 'intro' | 'exam' | 'result'
    programId: null,
    setId: null,
    shuffleOptions: true,

    // Active exam state
    examQuestions: [],
    answers: {}, // index -> selectedOptionIndex
    flagged: {}, // index -> boolean
    startedAt: null,
    endTime: null,
    remainingSec: 0,
    timerId: null,

    // Result state
    result: null,
    reviewFilter: "all", // 'all' | 'wrong' | 'correct'
    reviewModule: "all",
    showSubmitModal: false,
    autoSubmitted: false
  };

  /* -------------------- Utilities -------------------- */

  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function randomInt(maxExclusive) {
    if (maxExclusive <= 1) return 0;
    if (window.crypto && window.crypto.getRandomValues) {
      const arr = new Uint32Array(1);
      const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
      let val;
      do {
        window.crypto.getRandomValues(arr);
        val = arr[0];
      } while (val >= limit);
      return val % maxExclusive;
    }
    return Math.floor(Math.random() * maxExclusive);
  }

  function shuffleArray(input) {
    const arr = input.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function formatTime(totalSeconds) {
    const sec = Math.max(0, Math.floor(totalSeconds));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function formatDurationText(totalSeconds) {
    const sec = Math.max(1, Math.floor(totalSeconds));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m === 0) return s + " giây";
    return m + " phút " + String(s).padStart(2, "0") + " giây";
  }

  function normalizeProgramParam(raw) {
    if (!raw) return null;
    const v = raw.trim().toLowerCase();
    if (v === "co-ban" || v === "cb" || v === "coban") return "co-ban";
    if (v === "nang-cao" || v === "nc" || v === "nangcao") return "nang-cao";
    return BANK && BANK.programs && BANK.programs[v] ? v : null;
  }

  function normalizeSetParam(raw) {
    if (!raw) return null;
    const v = raw.trim().toLowerCase();
    if (v === "1" || v === "de-1" || v === "de1" || v === "v1") return "de-1";
    if (v === "2" || v === "de-2" || v === "de2" || v === "v2") return "de-2";
    return v;
  }

  function isFileProtocol() {
    return window.location.protocol === "file:";
  }

  function buildHref(subPath) {
    // subPath examples: "", "co-ban/", "co-ban/de-1/", "quan-ly-de.html"
    const base = ROUTE.basePath || "./";
    if (!subPath) {
      return isFileProtocol() ? base + "index.html" : base;
    }
    if (subPath.endsWith(".html")) {
      return base + subPath;
    }
    const clean = subPath.replace(/^\/+/, "").replace(/\/+$/, "");
    return isFileProtocol() ? base + clean + "/index.html" : base + clean + "/";
  }

  function buildShareableUrl(subPath) {
    const href = buildHref(subPath);
    try {
      return new URL(href, window.location.href).href;
    } catch (_) {
      return href;
    }
  }

  function showToast(msg) {
    let el = document.getElementById("app-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "app-toast";
      el.className = "toast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._tid);
    showToast._tid = setTimeout(function () {
      el.classList.remove("show");
    }, 2600);
  }

  function copyText(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast("Đã sao chép đường link " + (label || ""));
      }).catch(function () {
        fallbackCopy(text, label);
      });
    } else {
      fallbackCopy(text, label);
    }
  }

  function fallbackCopy(text, label) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      showToast("Đã sao chép đường link " + (label || ""));
    } catch (_) {
      window.prompt("Sao chép đường link dưới đây:", text);
    }
    document.body.removeChild(ta);
  }

  /* -------------------- Seen History & Attempt History -------------------- */

  function getSeenMap(programId, setId) {
    try {
      const raw = localStorage.getItem("thnc_seen_" + programId + "_" + setId);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function saveSeenMap(programId, setId, map) {
    try {
      localStorage.setItem("thnc_seen_" + programId + "_" + setId, JSON.stringify(map));
    } catch (_) {}
  }

  function getAttemptHistory(programId, setId) {
    try {
      const raw = localStorage.getItem("thnc_hist_" + programId + "_" + setId);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  function saveAttemptRecord(programId, setId, record) {
    try {
      const list = getAttemptHistory(programId, setId);
      list.unshift(record);
      if (list.length > 10) list.length = 10;
      localStorage.setItem("thnc_hist_" + programId + "_" + setId, JSON.stringify(list));
    } catch (_) {}
  }

  /* -------------------- Stratified Random Question Generator -------------------- */

  function hasPositionalReference(options) {
    const re = /(cả\s+[abc]\b|tất\s+cả\s+(các\s+)?(ý|đáp\s+án|phương\s+án|câu)|đều\s+(đúng|sai)|\b[abc]\s+và\s+[abc]\b)/i;
    return options.some(function (opt) { return re.test(opt); });
  }

  function computeModuleQuotas(setObj, targetTotal) {
    const questions = setObj.questions || [];
    const totalNeeded = Math.min(targetTotal, questions.length);

    // Group questions by moduleCode preserving module declaration order
    const moduleCodes = [];
    const byModule = {};

    (setObj.modules || []).forEach(function (m) {
      if (!byModule[m.code]) {
        byModule[m.code] = [];
        moduleCodes.push(m.code);
      }
    });

    questions.forEach(function (q) {
      const code = q.moduleCode || "CHUNG";
      if (!byModule[code]) {
        byModule[code] = [];
        moduleCodes.push(code);
      }
      byModule[code].push(q);
    });

    const activeModules = moduleCodes.filter(function (c) { return byModule[c].length > 0; });
    const mCount = activeModules.length;
    if (mCount === 0) return { activeModules: [], byModule: {}, quotas: {} };

    const base = Math.floor(totalNeeded / mCount);
    let remainder = totalNeeded % mCount;
    const quotas = {};

    // Shuffle which modules receive +1 if totalNeeded is not divisible by mCount
    const bonusOrder = shuffleArray(activeModules);
    activeModules.forEach(function (c) {
      quotas[c] = base;
    });
    for (let i = 0; i < bonusOrder.length && remainder > 0; i++) {
      quotas[bonusOrder[i]] += 1;
      remainder -= 1;
    }

    // Cap by available questions in each module and redistribute deficit if any
    let deficit = 0;
    activeModules.forEach(function (c) {
      if (quotas[c] > byModule[c].length) {
        deficit += quotas[c] - byModule[c].length;
        quotas[c] = byModule[c].length;
      }
    });

    while (deficit > 0) {
      const candidates = shuffleArray(activeModules.filter(function (c) {
        return quotas[c] < byModule[c].length;
      }));
      if (candidates.length === 0) break;
      for (let i = 0; i < candidates.length && deficit > 0; i++) {
        quotas[candidates[i]] += 1;
        deficit -= 1;
      }
    }

    return { activeModules: activeModules, byModule: byModule, quotas: quotas };
  }

  function generateExamQuestions(programId, setObj, shouldShuffleOptions) {
    const targetTotal = setObj.examCount || (BANK.examConfig && BANK.examConfig.questionsPerExam) || 30;
    const plan = computeModuleQuotas(setObj, targetTotal);
    const seenMap = getSeenMap(programId, setObj.id);
    const selected = [];

    plan.activeModules.forEach(function (mCode) {
      const pool = plan.byModule[mCode];
      const quota = plan.quotas[mCode] || 0;
      if (quota <= 0) return;

      // Shuffle completely first via cryptographic Fisher-Yates, then prioritize less-seen questions
      const shuffledPool = shuffleArray(pool).map(function (q, idx) {
        return { q: q, seen: seenMap[q.id] || 0, tie: idx };
      });

      shuffledPool.sort(function (a, b) {
        if (a.seen !== b.seen) return a.seen - b.seen;
        return a.tie - b.tie;
      });

      const pickedForModule = shuffleArray(
        shuffledPool.slice(0, quota).map(function (item) { return item.q; })
      );

      pickedForModule.forEach(function (q) {
        seenMap[q.id] = (seenMap[q.id] || 0) + 1;
        selected.push(q);
      });
    });

    saveSeenMap(programId, setObj.id, seenMap);

    // Shuffle option order safely if enabled
    return selected.map(function (q, idx) {
      const rawOptions = (q.options || []).slice();
      let displayOptions;
      let correctIndex = q.correctIndex;

      if (shouldShuffleOptions && !hasPositionalReference(rawOptions)) {
        const indexed = rawOptions.map(function (text, origIdx) {
          return { text: text, isCorrect: origIdx === q.correctIndex };
        });
        const mixed = shuffleArray(indexed);
        displayOptions = mixed.map(function (o) { return o.text; });
        correctIndex = mixed.findIndex(function (o) { return o.isCorrect; });
      } else {
        displayOptions = rawOptions;
      }

      return {
        examIndex: idx + 1,
        id: q.id,
        sourceNumber: q.number,
        moduleNumber: q.moduleNumber,
        moduleCode: q.moduleCode,
        moduleTitle: q.moduleTitle,
        question: q.question,
        options: displayOptions,
        correctIndex: correctIndex
      };
    });
  }

  /* -------------------- Routing Initialization -------------------- */

  function initRoute() {
    if (!BANK || !BANK.programs) {
      document.getElementById("app").innerHTML =
        '<div class="container" style="padding:48px 20px"><div class="card"><h2>Không tải được ngân hàng câu hỏi</h2><p>Vui lòng kiểm tra file <code>assets/data/question-bank.js</code>.</p></div></div>';
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const qProgram = normalizeProgramParam(params.get("ct") || params.get("program"));
    const qSet = normalizeSetParam(params.get("de") || params.get("set"));

    const progId = ROUTE.lockedProgram || qProgram;
    const setId = ROUTE.lockedSet || qSet;

    if (progId && BANK.programs[progId]) {
      state.programId = progId;
      if (setId && BANK.programs[progId].sets[setId]) {
        state.setId = setId;
        state.view = "intro";
      } else {
        state.view = "program";
      }
    } else {
      state.view = "hub";
    }

    render();
  }

  /* -------------------- Exam Lifecycle -------------------- */

  function startExam(programId, setId) {
    const prog = BANK.programs[programId];
    const setObj = prog && prog.sets[setId];
    if (!setObj || !setObj.available || !setObj.questions || setObj.questions.length === 0) {
      showToast("Bộ đề này hiện đang được cập nhật!");
      return;
    }

    stopTimer();
    const durationMin = setObj.durationMinutes || (BANK.examConfig && BANK.examConfig.durationMinutes) || 30;
    const questions = generateExamQuestions(programId, setObj, state.shuffleOptions);

    state.programId = programId;
    state.setId = setId;
    state.examQuestions = questions;
    state.answers = {};
    state.flagged = {};
    state.startedAt = Date.now();
    state.endTime = state.startedAt + durationMin * 60 * 1000;
    state.remainingSec = durationMin * 60;
    state.result = null;
    state.showSubmitModal = false;
    state.autoSubmitted = false;
    state.view = "exam";

    render();
    window.scrollTo({ top: 0, behavior: "smooth" });

    state.timerId = setInterval(function () {
      const left = Math.max(0, Math.ceil((state.endTime - Date.now()) / 1000));
      state.remainingSec = left;
      updateTimerDom();
      if (left <= 0) {
        stopTimer();
        state.autoSubmitted = true;
        finalizeExam();
        showToast("Đã hết thời gian 30 phút! Hệ thống tự động nộp bài.");
      }
    }, 500);
  }

  function stopTimer() {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function updateTimerDom() {
    const pill = document.getElementById("exam-timer-pill");
    const text = document.getElementById("exam-timer-text");
    if (!pill || !text) return;
    text.textContent = formatTime(state.remainingSec);
    pill.classList.remove("warn", "danger");
    if (state.remainingSec <= 60) {
      pill.classList.add("danger");
    } else if (state.remainingSec <= 300) {
      pill.classList.add("warn");
    }
  }

  function selectOption(qIdx, optIdx) {
    if (state.view !== "exam") return;
    state.answers[qIdx] = optIdx;

    // Targeted DOM update for instant responsiveness without losing scroll position
    const card = document.getElementById("q-card-" + qIdx);
    if (card) {
      card.classList.add("answered");
      const btns = card.querySelectorAll(".option-item");
      btns.forEach(function (b, idx) {
        b.classList.toggle("selected", idx === optIdx);
      });
    }
    const pBtn = document.getElementById("palette-btn-" + qIdx);
    if (pBtn) {
      pBtn.classList.add("answered");
    }
    const answeredCount = Object.keys(state.answers).length;
    const total = state.examQuestions.length;
    const counterEls = document.querySelectorAll(".js-answered-count");
    counterEls.forEach(function (el) {
      el.textContent = answeredCount + "/" + total;
    });
  }

  function toggleFlag(qIdx) {
    if (state.view !== "exam") return;
    state.flagged[qIdx] = !state.flagged[qIdx];
    const isFlagged = !!state.flagged[qIdx];

    const card = document.getElementById("q-card-" + qIdx);
    if (card) {
      card.classList.toggle("flagged", isFlagged);
      const fBtn = card.querySelector(".flag-btn");
      if (fBtn) {
        fBtn.classList.toggle("active", isFlagged);
        fBtn.textContent = isFlagged ? "★ Đã đánh dấu" : "☆ Đánh dấu";
      }
    }
    const pBtn = document.getElementById("palette-btn-" + qIdx);
    if (pBtn) {
      pBtn.classList.toggle("flagged", isFlagged);
    }
  }

  function requestSubmitExam() {
    if (state.view !== "exam") return;
    state.showSubmitModal = true;
    renderModalOnly();
  }

  function closeSubmitModal() {
    state.showSubmitModal = false;
    const existing = document.getElementById("submit-modal-root");
    if (existing) existing.remove();
  }

  function finalizeExam() {
    stopTimer();
    closeSubmitModal();

    const total = state.examQuestions.length;
    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    const moduleStats = {};
    const moduleOrder = [];

    state.examQuestions.forEach(function (q, idx) {
      if (!moduleStats[q.moduleCode]) {
        moduleStats[q.moduleCode] = {
          code: q.moduleCode,
          title: q.moduleTitle,
          correct: 0,
          total: 0
        };
        moduleOrder.push(q.moduleCode);
      }
      moduleStats[q.moduleCode].total += 1;

      const chosen = state.answers[idx];
      if (chosen === undefined || chosen === null) {
        skipped += 1;
      } else if (chosen === q.correctIndex) {
        correct += 1;
        moduleStats[q.moduleCode].correct += 1;
      } else {
        wrong += 1;
      }
    });

    const maxScore = (BANK.examConfig && BANK.examConfig.maxScore) || 10;
    const passScore = (BANK.examConfig && BANK.examConfig.passScore) || 5;
    const rawScore = total > 0 ? (correct / total) * maxScore : 0;
    const scoreRounded = Math.round(rawScore * 100) / 100;
    const elapsedSec = Math.max(1, Math.round((Date.now() - state.startedAt) / 1000));

    state.result = {
      score: scoreRounded,
      scoreText: scoreRounded.toFixed(2).replace(/\.00$/, ""),
      maxScore: maxScore,
      passed: scoreRounded >= passScore,
      correct: correct,
      wrong: wrong,
      skipped: skipped,
      total: total,
      elapsedSec: elapsedSec,
      finishedAt: new Date().toLocaleString("vi-VN"),
      moduleList: moduleOrder.map(function (c) { return moduleStats[c]; })
    };

    saveAttemptRecord(state.programId, state.setId, {
      scoreText: state.result.scoreText,
      correct: correct,
      total: total,
      passed: state.result.passed,
      durationText: formatDurationText(elapsedSec),
      finishedAt: state.result.finishedAt
    });

    state.reviewFilter = "all";
    state.reviewModule = "all";
    state.view = "result";
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  window.addEventListener("beforeunload", function (e) {
    if (state.view === "exam") {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  /* -------------------- View Renderers -------------------- */

  function renderHeader() {
    const prog = state.programId ? BANK.programs[state.programId] : null;
    const isNc = state.programId === "nang-cao";
    const logoClass = isNc ? "brand-logo theme-nc" : "brand-logo";
    const logoText = isNc ? "NC" : (state.programId === "co-ban" ? "CB" : "IT");
    const titleMain = prog ? prog.fullName : "Hệ thống Thi Trắc nghiệm CNTT";
    const titleSub = "Trung tâm Ngoại ngữ - Tin học";

    let rightHtml = "";
    if (state.view === "exam") {
      const answeredCount = Object.keys(state.answers).length;
      const total = state.examQuestions.length;
      const timerClass = state.remainingSec <= 60 ? "timer-pill danger" : (state.remainingSec <= 300 ? "timer-pill warn" : "timer-pill");
      rightHtml =
        '<div class="exam-toolbar">' +
          '<span class="progress-pill">Đã làm: <strong class="js-answered-count">' + answeredCount + "/" + total + '</strong></span>' +
          '<span id="exam-timer-pill" class="' + timerClass + '" title="Thời gian còn lại">' +
            '<span>⏱</span> <span id="exam-timer-text">' + formatTime(state.remainingSec) + '</span>' +
          '</span>' +
          '<button type="button" class="btn btn-success" data-action="request-submit">Nộp bài</button>' +
        '</div>';
    } else if (!ROUTE.lockedProgram) {
      rightHtml =
        '<div class="exam-toolbar">' +
          '<a class="btn btn-ghost btn-sm" href="' + escapeHtml(buildHref("")) + '">Trang chủ</a>' +
          '<a class="btn btn-outline btn-sm" href="' + escapeHtml(buildHref("quan-ly-de.html")) + '">Quản lý bộ đề (.docx)</a>' +
        '</div>';
    } else if (ROUTE.lockedProgram && !ROUTE.lockedSet && state.view !== "program") {
      rightHtml =
        '<div class="exam-toolbar">' +
          '<button type="button" class="btn btn-outline btn-sm" data-action="back-to-program">← Danh sách bộ đề</button>' +
        '</div>';
    }

    let brandHref = buildHref("");
    if (ROUTE.lockedProgram) {
      brandHref = ROUTE.lockedSet ? buildHref(ROUTE.lockedProgram + "/" + ROUTE.lockedSet + "/") : buildHref(ROUTE.lockedProgram + "/");
    }

    return (
      '<header class="site-header">' +
        '<div class="container header-inner">' +
          '<a class="brand" href="' + escapeHtml(brandHref) + '" data-action="brand-click">' +
            '<span class="' + logoClass + '">' + logoText + '</span>' +
            '<span>' +
              '<span class="brand-text-sub">' + escapeHtml(titleSub) + '</span>' +
              '<span class="brand-text-main">' + escapeHtml(titleMain) + '</span>' +
            '</span>' +
          '</a>' +
          rightHtml +
        '</div>' +
      '</header>'
    );
  }

  function renderProgramCard(prog) {
    const isNc = prog.id === "nang-cao";
    const tagClass = isNc ? "program-tag nc" : "program-tag";
    const btnClass = isNc ? "btn btn-nc btn-sm" : "btn btn-primary btn-sm";
    const progUrl = buildShareableUrl(prog.id + "/");

    const setsHtml = Object.keys(prog.sets).map(function (sKey) {
      const s = prog.sets[sKey];
      const setPath = prog.id + "/" + s.id + "/";
      const setUrl = buildShareableUrl(setPath);

      if (s.available) {
        const modCount = (s.modules || []).length;
        const perMod = modCount > 0 ? Math.floor(s.examCount / modCount) : s.examCount;
        return (
          '<div class="set-item available">' +
            '<div class="set-info">' +
              '<h4>' + escapeHtml(s.name) + ' <span class="status-badge ready">Sẵn sàng</span></h4>' +
              '<div class="set-meta">Ngân hàng ' + s.totalQuestions + ' câu (' + modCount + ' Module) • Thi ' + s.examCount + ' câu (' + perMod + ' câu/Module) • ' + s.durationMinutes + ' phút</div>' +
            '</div>' +
            '<div class="set-actions">' +
              '<button type="button" class="btn btn-outline btn-sm" data-copy-url="' + escapeHtml(setUrl) + '" data-copy-label="' + escapeHtml(prog.name + " - " + s.name) + '" title="Sao chép đường link bộ đề này">Copy link</button>' +
              '<a class="' + btnClass + '" href="' + escapeHtml(buildHref(setPath)) + '">Vào thi →</a>' +
            '</div>' +
          '</div>'
        );
      } else {
        return (
          '<div class="set-item">' +
            '<div class="set-info">' +
              '<h4>' + escapeHtml(s.name) + ' <span class="status-badge pending">Đang cập nhật</span></h4>' +
              '<div class="set-meta">Chưa có dữ liệu câu hỏi cho bộ đề này (sẽ tự mở khi thêm file Word Bộ đề 2).</div>' +
            '</div>' +
            '<div class="set-actions">' +
              '<button type="button" class="btn btn-outline btn-sm" data-copy-url="' + escapeHtml(setUrl) + '" data-copy-label="' + escapeHtml(prog.name + " - " + s.name) + '">Copy link</button>' +
              '<button type="button" class="btn btn-outline btn-sm" disabled>Chưa mở</button>' +
            '</div>' +
          '</div>'
        );
      }
    }).join("");

    return (
      '<section class="card program-card">' +
        '<div class="program-card-header">' +
          '<div>' +
            '<span class="' + tagClass + '">' + escapeHtml(prog.badge) + '</span>' +
            '<h2 class="program-title">' + escapeHtml(prog.fullName) + '</h2>' +
            '<p class="program-desc">' + escapeHtml(prog.description) + '</p>' +
          '</div>' +
        '</div>' +
        '<div class="sets-list">' + setsHtml + '</div>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:6px;border-top:1px dashed var(--border)">' +
          '<a href="' + escapeHtml(buildHref(prog.id + "/")) + '" style="font-size:13.5px;font-weight:600">Mở trang riêng ' + escapeHtml(prog.name) + ' ↗</a>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-copy-url="' + escapeHtml(progUrl) + '" data-copy-label="' + escapeHtml("Chương trình " + prog.name) + '">🔗 Sao chép link chương trình</button>' +
        '</div>' +
      '</section>'
    );
  }

  function renderHubView() {
    const cb = BANK.programs["co-ban"];
    const nc = BANK.programs["nang-cao"];

    const linkItems = [
      { label: "Link riêng Tin học Cơ bản (Tất cả bộ đề)", badge: "Cơ bản", path: "co-ban/", ready: true },
      { label: "Tin học Cơ bản — Bộ đề số 1", badge: "Sẵn sàng", path: "co-ban/de-1/", ready: cb.sets["de-1"].available },
      { label: "Tin học Cơ bản — Bộ đề số 2", badge: cb.sets["de-2"].available ? "Sẵn sàng" : "Chờ đề 2", path: "co-ban/de-2/", ready: cb.sets["de-2"].available },
      { label: "Link riêng Tin học Nâng cao (Tất cả bộ đề)", badge: "Nâng cao", path: "nang-cao/", ready: true },
      { label: "Tin học Nâng cao — Bộ đề số 1", badge: "Sẵn sàng", path: "nang-cao/de-1/", ready: nc.sets["de-1"].available },
      { label: "Tin học Nâng cao — Bộ đề số 2", badge: nc.sets["de-2"].available ? "Sẵn sàng" : "Chờ đề 2", path: "nang-cao/de-2/", ready: nc.sets["de-2"].available }
    ];

    const linksTableHtml = linkItems.map(function (item) {
      const fullUrl = buildShareableUrl(item.path);
      return (
        '<div class="link-row">' +
          '<div class="link-row-label">' +
            '<span>' + escapeHtml(item.label) + '</span>' +
            '<span class="status-badge ' + (item.ready ? "ready" : "pending") + '">' + escapeHtml(item.badge) + '</span>' +
          '</div>' +
          '<div class="link-row-url" title="' + escapeHtml(fullUrl) + '">' + escapeHtml(fullUrl) + '</div>' +
          '<div style="display:flex;gap:6px">' +
            '<button type="button" class="btn btn-outline btn-sm" data-copy-url="' + escapeHtml(fullUrl) + '" data-copy-label="' + escapeHtml(item.label) + '">Sao chép link</button>' +
            '<a class="btn btn-ghost btn-sm" href="' + escapeHtml(buildHref(item.path)) + '">Mở</a>' +
          '</div>' +
        '</div>'
      );
    }).join("");

    return (
      '<div class="container">' +
        '<div class="hero-banner">' +
          '<span class="hero-badge">🎓 Phần mềm Ôn tập &amp; Thi thử Trắc nghiệm</span>' +
          '<h1>Hệ thống Thi Chuẩn Kỹ năng Sử dụng CNTT</h1>' +
          '<p>Gồm 2 chương trình <strong>Tin học Cơ bản</strong> và <strong>Tin học Nâng cao</strong>. Mỗi lượt thi rút ngẫu nhiên <strong>30 câu hỏi chia đều theo từng Module</strong>, thời gian làm bài 30 phút, chấm điểm tự động và hiển thị chi tiết đáp án để ôn tập.</p>' +
        '</div>' +
        '<div class="programs-grid">' +
          renderProgramCard(cb) +
          renderProgramCard(nc) +
        '</div>' +
        '<section class="card link-share-section">' +
          '<div class="link-share-header">' +
            '<div>' +
              '<h3>🔗 Danh sách đường link gửi cho học viên</h3>' +
              '<div style="font-size:13.5px;color:var(--text-muted);margin-top:2px">Gửi đường link theo từng chương trình riêng biệt hoặc gửi thẳng vào bộ đề cụ thể.</div>' +
            '</div>' +
          '</div>' +
          '<div class="link-table">' + linksTableHtml + '</div>' +
        '</section>' +
      '</div>'
    );
  }

  function renderProgramView() {
    const prog = BANK.programs[state.programId];
    const isNc = prog.id === "nang-cao";
    const bannerClass = isNc ? "hero-banner theme-nc" : "hero-banner";
    const btnClass = isNc ? "btn btn-nc" : "btn btn-primary";

    const setsCardsHtml = Object.keys(prog.sets).map(function (sKey) {
      const s = prog.sets[sKey];
      const setPath = prog.id + "/" + s.id + "/";
      const setUrl = buildShareableUrl(setPath);
      const modCount = (s.modules || []).length;
      const perMod = modCount > 0 ? Math.floor(s.examCount / modCount) : s.examCount;

      if (s.available) {
        const modListHtml = (s.modules || []).map(function (m) {
          return '<div class="module-chip"><span><span class="module-chip-code">' + escapeHtml(m.code) + ':</span> ' + escapeHtml(m.title) + '</span><span class="module-chip-quota">' + perMod + ' / ' + m.count + ' câu</span></div>';
        }).join("");

        return (
          '<div class="card" style="display:flex;flex-direction:column;justify-content:space-between;gap:18px">' +
            '<div>' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">' +
                '<span class="status-badge ready">Đang mở thi</span>' +
                '<span style="font-size:12.5px;color:var(--text-muted)">Ngân hàng: ' + s.totalQuestions + ' câu</span>' +
              '</div>' +
              '<h3 style="margin:0 0 6px;font-size:21px">' + escapeHtml(s.name) + '</h3>' +
              '<p style="margin:0 0 14px;font-size:14px;color:var(--text-secondary)">Đề thi gồm <strong>' + s.examCount + ' câu trắc nghiệm</strong> rút ngẫu nhiên chia đều từ ' + modCount + ' Module (' + perMod + ' câu/Module). Thời gian làm bài <strong>' + s.durationMinutes + ' phút</strong>.</p>' +
              '<div class="module-chips" style="margin:0">' + modListHtml + '</div>' +
            '</div>' +
            '<div style="display:flex;gap:10px;flex-wrap:wrap">' +
              '<a class="' + btnClass + '" style="flex:1" href="' + escapeHtml(buildHref(setPath)) + '">Vào phòng thi ' + escapeHtml(s.name) + ' →</a>' +
              '<button type="button" class="btn btn-outline" data-copy-url="' + escapeHtml(setUrl) + '" data-copy-label="' + escapeHtml(prog.name + " - " + s.name) + '">Copy link</button>' +
            '</div>' +
          '</div>'
        );
      } else {
        return (
          '<div class="card" style="display:flex;flex-direction:column;justify-content:space-between;gap:18px;background:var(--surface-alt)">' +
            '<div>' +
              '<div style="margin-bottom:8px"><span class="status-badge pending">Đang cập nhật</span></div>' +
              '<h3 style="margin:0 0 6px;font-size:21px;color:var(--text-secondary)">' + escapeHtml(s.name) + '</h3>' +
              '<p style="margin:0;font-size:14px;color:var(--text-muted)">Bộ đề số 2 hiện chưa phát hành. Vui lòng chọn <strong>Bộ đề số 1</strong> để ôn tập và thi thử.</p>' +
            '</div>' +
            '<div style="display:flex;gap:10px">' +
              '<button type="button" class="btn btn-outline" style="flex:1" disabled>Chưa mở thi</button>' +
              '<button type="button" class="btn btn-outline" data-copy-url="' + escapeHtml(setUrl) + '" data-copy-label="' + escapeHtml(prog.name + " - " + s.name) + '">Copy link</button>' +
            '</div>' +
          '</div>'
        );
      }
    }).join("");

    const breadcrumbHtml = !ROUTE.lockedProgram
      ? '<nav class="breadcrumb"><a href="' + escapeHtml(buildHref("")) + '">Trang chủ</a> <span>/</span> <span>' + escapeHtml(prog.fullName) + '</span></nav>'
      : "";

    return (
      '<div class="container">' +
        breadcrumbHtml +
        '<div class="' + bannerClass + '">' +
          '<span class="hero-badge">Chương trình ' + escapeHtml(prog.name) + ' (' + escapeHtml(prog.badge) + ')</span>' +
          '<h1>' + escapeHtml(prog.fullName) + '</h1>' +
          '<p>' + escapeHtml(prog.description) + '</p>' +
        '</div>' +
        '<div class="programs-grid">' + setsCardsHtml + '</div>' +
      '</div>'
    );
  }

  function renderIntroView() {
    const prog = BANK.programs[state.programId];
    const setObj = prog.sets[state.setId];
    const isNc = prog.id === "nang-cao";
    const startBtnClass = isNc ? "btn btn-nc btn-lg" : "btn btn-primary btn-lg";
    const progHref = buildHref(prog.id + "/");

    let breadcrumbHtml = "";
    if (!ROUTE.lockedProgram) {
      breadcrumbHtml =
        '<nav class="breadcrumb">' +
          '<a href="' + escapeHtml(buildHref("")) + '">Trang chủ</a> <span>/</span> ' +
          '<a href="' + escapeHtml(progHref) + '">' + escapeHtml(prog.name) + '</a> <span>/</span> ' +
          '<span>' + escapeHtml(setObj.name) + '</span>' +
        '</nav>';
    } else if (!ROUTE.lockedSet) {
      breadcrumbHtml =
        '<nav class="breadcrumb">' +
          '<a href="' + escapeHtml(progHref) + '">' + escapeHtml(prog.fullName) + '</a> <span>/</span> ' +
          '<span>' + escapeHtml(setObj.name) + '</span>' +
        '</nav>';
    } else {
      breadcrumbHtml =
        '<nav class="breadcrumb">' +
          '<a href="' + escapeHtml(progHref) + '">← Xem các bộ đề ' + escapeHtml(prog.name) + '</a>' +
        '</nav>';
    }

    if (!setObj.available) {
      const set1Href = buildHref(prog.id + "/de-1/");
      return (
        '<div class="container">' +
          '<div class="intro-wrapper">' +
            breadcrumbHtml +
            '<div class="card" style="text-align:center;padding:42px 24px">' +
              '<span class="status-badge pending" style="margin-bottom:12px">Đang cập nhật dữ liệu</span>' +
              '<h1 style="margin:0 0 10px;font-size:24px">' + escapeHtml(prog.fullName) + ' — ' + escapeHtml(setObj.name) + '</h1>' +
              '<p style="color:var(--text-secondary);max-width:520px;margin:0 auto 24px">Ngân hàng câu hỏi cho <strong>' + escapeHtml(setObj.name) + '</strong> hiện đang được cập nhật. Bạn vui lòng chuyển sang luyện tập tại <strong>Bộ đề số 1</strong>.</p>' +
              '<div style="display:flex;justify-content:center;gap:12px;flex-wrap:wrap">' +
                '<a class="' + startBtnClass + '" href="' + escapeHtml(set1Href) + '">Chuyển sang Bộ đề số 1 →</a>' +
                '<a class="btn btn-outline btn-lg" href="' + escapeHtml(progHref) + '">Quay lại ' + escapeHtml(prog.name) + '</a>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }

    const modCount = (setObj.modules || []).length;
    const perMod = modCount > 0 ? Math.floor(setObj.examCount / modCount) : setObj.examCount;
    const modulesHtml = (setObj.modules || []).map(function (m) {
      return (
        '<div class="module-chip">' +
          '<span><span class="module-chip-code">' + escapeHtml(m.code) + ':</span> ' + escapeHtml(m.title) + '</span>' +
          '<span class="module-chip-quota">Lấy ngẫu nhiên ' + perMod + ' / ' + m.count + ' câu</span>' +
        '</div>'
      );
    }).join("");

    const history = getAttemptHistory(prog.id, setObj.id);
    let historyHtml = "";
    if (history.length > 0) {
      const rows = history.slice(0, 5).map(function (h, i) {
        const badge = h.passed
          ? '<span class="status-badge ready">Đạt (' + escapeHtml(h.scoreText) + '/10)</span>'
          : '<span class="status-badge" style="background:var(--danger-bg);color:var(--danger);border:1px solid var(--danger-border)">Chưa đạt (' + escapeHtml(h.scoreText) + '/10)</span>';
        return (
          '<div class="history-row">' +
            '<span><strong>Lần gần đây #' + (i + 1) + '</strong> • ' + escapeHtml(h.finishedAt) + '</span>' +
            '<span>Đúng <strong>' + h.correct + '/' + h.total + '</strong> câu (' + escapeHtml(h.durationText) + ') ' + badge + '</span>' +
          '</div>'
        );
      }).join("");
      historyHtml =
        '<div class="history-box">' +
          '<h4 style="margin:0;font-size:14.5px;color:var(--text-secondary)">Lịch sử làm bài gần đây trên trình duyệt này</h4>' +
          '<div class="history-list">' + rows + '</div>' +
        '</div>';
    }

    const shareUrl = buildShareableUrl(prog.id + "/" + setObj.id + "/");

    return (
      '<div class="container">' +
        '<div class="intro-wrapper">' +
          breadcrumbHtml +
          '<div class="card">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px">' +
              '<span class="program-tag ' + (isNc ? "nc" : "") + '">' + escapeHtml(prog.fullName) + '</span>' +
              '<button type="button" class="btn btn-ghost btn-sm" data-copy-url="' + escapeHtml(shareUrl) + '" data-copy-label="' + escapeHtml(prog.name + " - " + setObj.name) + '">🔗 Sao chép link đề thi</button>' +
            '</div>' +
            '<h1 style="margin:4px 0 8px;font-size:26px">' + escapeHtml(setObj.name) + ' — Đề thi Trắc nghiệm</h1>' +
            '<p style="margin:0;color:var(--text-secondary);font-size:15px">Mỗi lượt làm bài hệ thống tự động rút ngẫu nhiên <strong>30 câu hỏi mới</strong> từ ngân hàng ' + setObj.totalQuestions + ' câu theo đúng cấu trúc phân bổ đều các Module dưới đây.</p>' +

            '<div class="specs-grid">' +
              '<div class="spec-box"><div class="spec-label">Số lượng câu hỏi</div><div class="spec-value">' + setObj.examCount + ' câu</div></div>' +
              '<div class="spec-box"><div class="spec-label">Thời gian làm bài</div><div class="spec-value">' + setObj.durationMinutes + ' phút</div></div>' +
              '<div class="spec-box"><div class="spec-label">Thang điểm</div><div class="spec-value">10 điểm</div></div>' +
              '<div class="spec-box"><div class="spec-label">Ngân hàng đề</div><div class="spec-value">' + setObj.totalQuestions + ' câu</div></div>' +
            '</div>' +

            '<h4 style="margin:0 0 8px;font-size:14.5px">Cấu trúc phân bổ câu hỏi theo Module:</h4>' +
            '<div class="module-chips">' + modulesHtml + '</div>' +

            '<div class="exam-options-bar">' +
              '<label class="checkbox-label">' +
                '<input type="checkbox" id="toggle-shuffle-options" ' + (state.shuffleOptions ? "checked" : "") + ' />' +
                '<span>Đảo ngẫu nhiên thứ tự đáp án A, B, C, D khi tạo đề</span>' +
              '</label>' +
              '<span style="font-size:12.5px;color:var(--text-muted)">Xem điểm &amp; đáp án ngay sau khi nộp bài</span>' +
            '</div>' +

            '<div style="display:flex;gap:12px;flex-wrap:wrap">' +
              '<button type="button" class="' + startBtnClass + '" style="flex:1" data-action="start-exam">Bắt đầu làm bài (30 câu ngẫu nhiên) →</button>' +
            '</div>' +

            historyHtml +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function renderExamView() {
    const prog = BANK.programs[state.programId];
    const setObj = prog.sets[state.setId];
    const total = state.examQuestions.length;
    const answeredCount = Object.keys(state.answers).length;

    const questionsHtml = state.examQuestions.map(function (q, idx) {
      const selected = state.answers[idx];
      const isAnswered = selected !== undefined && selected !== null;
      const isFlagged = !!state.flagged[idx];
      const cardClasses = ["question-card"];
      if (isAnswered) cardClasses.push("answered");
      if (isFlagged) cardClasses.push("flagged");

      const optsHtml = q.options.map(function (optText, optIdx) {
        const isSel = selected === optIdx;
        return (
          '<button type="button" class="option-item' + (isSel ? " selected" : "") + '" data-action="select-option" data-q="' + idx + '" data-opt="' + optIdx + '">' +
            '<span class="option-letter">' + LETTERS[optIdx] + '</span>' +
            '<span class="option-content">' + escapeHtml(optText) + '</span>' +
          '</button>'
        );
      }).join("");

      return (
        '<article id="q-card-' + idx + '" class="' + cardClasses.join(" ") + '">' +
          '<div class="question-top">' +
            '<div class="question-num-group">' +
              '<span class="question-badge">Câu ' + q.examIndex + '</span>' +
              '<span class="question-module-tag">' + escapeHtml(q.moduleCode + ": " + q.moduleTitle) + '</span>' +
            '</div>' +
            '<button type="button" class="flag-btn' + (isFlagged ? " active" : "") + '" data-action="toggle-flag" data-q="' + idx + '">' +
              (isFlagged ? "★ Đã đánh dấu" : "☆ Đánh dấu") +
            '</button>' +
          '</div>' +
          '<p class="question-text">' + escapeHtml(q.question) + '</p>' +
          '<div class="options-group">' + optsHtml + '</div>' +
        '</article>'
      );
    }).join("");

    const paletteHtml = state.examQuestions.map(function (q, idx) {
      const isAnswered = state.answers[idx] !== undefined && state.answers[idx] !== null;
      const isFlagged = !!state.flagged[idx];
      const cls = ["palette-btn"];
      if (isAnswered) cls.push("answered");
      if (isFlagged) cls.push("flagged");
      return '<button type="button" id="palette-btn-' + idx + '" class="' + cls.join(" ") + '" data-action="jump-q" data-q="' + idx + '">' + q.examIndex + '</button>';
    }).join("");

    return (
      '<div class="container">' +
        '<div style="margin-bottom:16px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">' +
          '<div>' +
            '<strong style="font-size:17px">' + escapeHtml(prog.fullName) + ' — ' + escapeHtml(setObj.name) + '</strong>' +
            '<div style="font-size:13px;color:var(--text-muted)">Chọn 1 phương án đúng nhất cho mỗi câu hỏi. Nhấn "Nộp bài" khi hoàn thành.</div>' +
          '</div>' +
        '</div>' +
        '<div class="exam-layout">' +
          '<div class="questions-list">' +
            questionsHtml +
            '<div class="card" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:14px">' +
              '<div>' +
                '<strong>Đã hoàn thành <span class="js-answered-count">' + answeredCount + "/" + total + '</span> câu hỏi</strong>' +
                '<div style="font-size:13px;color:var(--text-muted)">Kiểm tra kỹ các câu chưa làm hoặc đang đánh dấu trước khi nộp bài.</div>' +
              '</div>' +
              '<button type="button" class="btn btn-success btn-lg" data-action="request-submit">Nộp bài &amp; Xem kết quả</button>' +
            '</div>' +
          '</div>' +
          '<aside class="exam-sidebar">' +
            '<h3 class="sidebar-title"><span>Bảng câu hỏi</span> <span class="js-answered-count" style="color:var(--primary)">' + answeredCount + "/" + total + '</span></h3>' +
            '<div class="palette-grid">' + paletteHtml + '</div>' +
            '<div class="palette-legend">' +
              '<span class="legend-item"><span class="legend-dot answered"></span> Đã trả lời</span>' +
              '<span class="legend-item"><span class="legend-dot"></span> Chưa làm</span>' +
              '<span class="legend-item"><span class="legend-dot flagged"></span> Đánh dấu</span>' +
            '</div>' +
            '<button type="button" class="btn btn-success" style="width:100%" data-action="request-submit">Nộp bài thi</button>' +
          '</aside>' +
        '</div>' +
      '</div>'
    );
  }

  function renderResultView() {
    const prog = BANK.programs[state.programId];
    const setObj = prog.sets[state.setId];
    const res = state.result;
    const isNc = prog.id === "nang-cao";
    const retryBtnClass = isNc ? "btn btn-nc" : "btn btn-primary";

    const modBarsHtml = res.moduleList.map(function (m) {
      const pct = m.total > 0 ? Math.round((m.correct / m.total) * 100) : 0;
      return (
        '<div class="mod-bar-item">' +
          '<div class="mod-bar-top">' +
            '<span>' + escapeHtml(m.code + ": " + m.title) + '</span>' +
            '<span>' + m.correct + '/' + m.total + ' câu (' + pct + '%)</span>' +
          '</div>' +
          '<div class="mod-bar-track"><div class="mod-bar-fill" style="width:' + pct + '%"></div></div>' +
        '</div>'
      );
    }).join("");

    const wrongOrSkippedCount = res.wrong + res.skipped;

    const moduleFilterOptions = ['<option value="all">Tất cả Module</option>'].concat(
      res.moduleList.map(function (m) {
        const sel = state.reviewModule === m.code ? " selected" : "";
        return '<option value="' + escapeHtml(m.code) + '"' + sel + '>' + escapeHtml(m.code + " - " + m.title) + ' (' + m.correct + '/' + m.total + ')</option>';
      })
    ).join("");

    const filteredQuestions = state.examQuestions.map(function (q, idx) {
      const chosen = state.answers[idx];
      const isSkipped = chosen === undefined || chosen === null;
      const isCorrect = !isSkipped && chosen === q.correctIndex;
      return { q: q, idx: idx, chosen: chosen, isSkipped: isSkipped, isCorrect: isCorrect };
    }).filter(function (item) {
      if (state.reviewFilter === "wrong" && item.isCorrect) return false;
      if (state.reviewFilter === "correct" && !item.isCorrect) return false;
      if (state.reviewModule !== "all" && item.q.moduleCode !== state.reviewModule) return false;
      return true;
    });

    const reviewCardsHtml = filteredQuestions.length === 0
      ? '<div class="card" style="text-align:center;color:var(--text-muted);padding:32px">Không có câu hỏi nào trong bộ lọc này.</div>'
      : filteredQuestions.map(function (item) {
          const q = item.q;
          let statusPill = "";
          if (item.isCorrect) {
            statusPill = '<span class="review-status-pill correct">✓ Trả lời đúng</span>';
          } else if (item.isSkipped) {
            statusPill = '<span class="review-status-pill skipped">! Chưa trả lời</span>';
          } else {
            statusPill = '<span class="review-status-pill wrong">✕ Trả lời sai</span>';
          }

          const optsHtml = q.options.map(function (optText, optIdx) {
            const isRightAnswer = optIdx === q.correctIndex;
            const isUserPick = item.chosen === optIdx;
            const cls = ["option-item", "readonly"];
            let tag = "";

            if (isRightAnswer) {
              cls.push("review-correct");
              tag = '<span class="option-tag correct">' + (isUserPick ? "✓ Bạn chọn đúng" : "✓ Đáp án đúng") + '</span>';
            } else if (isUserPick) {
              cls.push("review-wrong");
              tag = '<span class="option-tag wrong">✕ Bạn đã chọn</span>';
            }

            return (
              '<div class="' + cls.join(" ") + '">' +
                '<span class="option-letter">' + LETTERS[optIdx] + '</span>' +
                '<span class="option-content">' + escapeHtml(optText) + '</span>' +
                tag +
              '</div>'
            );
          }).join("");

          const correctLetter = LETTERS[q.correctIndex] || "";
          const summaryNote = item.isCorrect
            ? ""
            : '<div style="margin-top:12px;padding:10px 14px;border-radius:8px;background:var(--success-bg);border:1px solid var(--success-border);font-size:13.5px;color:var(--success)">' +
                '<strong>Đáp án đúng là ' + correctLetter + ':</strong> ' + escapeHtml(q.options[q.correctIndex]) +
              '</div>';

          return (
            '<article id="review-card-' + item.idx + '" class="question-card">' +
              '<div class="question-top">' +
                '<div class="question-num-group">' +
                  '<span class="question-badge">Câu ' + q.examIndex + '</span>' +
                  '<span class="question-module-tag">' + escapeHtml(q.moduleCode + " • Câu " + q.moduleNumber + " gốc") + '</span>' +
                '</div>' +
                statusPill +
              '</div>' +
              '<p class="question-text">' + escapeHtml(q.question) + '</p>' +
              '<div class="options-group">' + optsHtml + '</div>' +
              summaryNote +
            '</article>'
          );
        }).join("");

    const paletteHtml = state.examQuestions.map(function (q, idx) {
      const chosen = state.answers[idx];
      const isSkipped = chosen === undefined || chosen === null;
      const isCorrect = !isSkipped && chosen === q.correctIndex;
      const cls = isCorrect ? "palette-btn res-correct" : (isSkipped ? "palette-btn res-skipped" : "palette-btn res-wrong");
      return '<button type="button" class="' + cls + '" data-action="jump-review" data-q="' + idx + '">' + q.examIndex + '</button>';
    }).join("");

    return (
      '<div class="container">' +
        '<section class="result-banner">' +
          '<div class="result-top">' +
            '<div class="score-circle-wrap">' +
              '<div class="score-circle' + (res.passed ? "" : " fail") + '">' +
                '<span class="score-number">' + escapeHtml(res.scoreText) + '</span>' +
                '<span class="score-scale">/' + res.maxScore + ' điểm</span>' +
              '</div>' +
              '<div>' +
                '<span class="status-badge ' + (res.passed ? "ready" : "") + '" style="' + (res.passed ? "" : "background:var(--danger-bg);color:var(--danger);border:1px solid var(--danger-border)") + '">' +
                  (res.passed ? "ĐẠT YÊU CẦU" : "CHƯA ĐẠT (< 5.0 điểm)") +
                '</span>' +
                '<h1 style="margin:6px 0 4px;font-size:23px">Kết quả bài thi: ' + escapeHtml(prog.name) + ' (' + escapeHtml(setObj.name) + ')</h1>' +
                '<div style="font-size:13.5px;color:var(--text-muted)">Hoàn thành lúc ' + escapeHtml(res.finishedAt) + (state.autoSubmitted ? " • Tự động nộp khi hết giờ" : "") + '</div>' +
              '</div>' +
            '</div>' +
            '<div style="display:flex;gap:10px;flex-wrap:wrap">' +
              '<button type="button" class="' + retryBtnClass + '" data-action="retry-exam">🔄 Thi lại đề mới (30 câu khác)</button>' +
              '<button type="button" class="btn btn-outline" data-action="back-intro">Chi tiết bộ đề</button>' +
            '</div>' +
          '</div>' +

          '<div class="result-stats">' +
            '<div class="stat-tile"><div class="stat-tile-label">Số câu đúng</div><div class="stat-tile-val" style="color:var(--success)">' + res.correct + ' / ' + res.total + '</div></div>' +
            '<div class="stat-tile"><div class="stat-tile-label">Số câu sai</div><div class="stat-tile-val" style="color:var(--danger)">' + res.wrong + ' câu</div></div>' +
            '<div class="stat-tile"><div class="stat-tile-label">Chưa trả lời</div><div class="stat-tile-val" style="color:var(--warning)">' + res.skipped + ' câu</div></div>' +
            '<div class="stat-tile"><div class="stat-tile-label">Thời gian làm bài</div><div class="stat-tile-val">' + escapeHtml(formatDurationText(res.elapsedSec)) + '</div></div>' +
          '</div>' +

          '<div class="module-breakdown">' +
            '<h4>Phân tích kết quả theo từng Module kiến thức:</h4>' +
            '<div class="module-bars">' + modBarsHtml + '</div>' +
          '</div>' +
        '</section>' +

        '<div class="filter-bar">' +
          '<div class="filter-tabs">' +
            '<button type="button" class="filter-tab' + (state.reviewFilter === "all" ? " active" : "") + '" data-action="filter-review" data-filter="all">Tất cả (' + res.total + ')</button>' +
            '<button type="button" class="filter-tab' + (state.reviewFilter === "wrong" ? " active" : "") + '" data-action="filter-review" data-filter="wrong">Câu sai / Chưa làm (' + wrongOrSkippedCount + ')</button>' +
            '<button type="button" class="filter-tab' + (state.reviewFilter === "correct" ? " active" : "") + '" data-action="filter-review" data-filter="correct">Câu đúng (' + res.correct + ')</button>' +
          '</div>' +
          '<div>' +
            '<select id="review-module-select" style="padding:8px 12px;border-radius:8px;border:1px solid var(--border-strong);background:var(--surface);font-size:13.5px;font-weight:600">' +
              moduleFilterOptions +
            '</select>' +
          '</div>' +
        '</div>' +

        '<div class="exam-layout">' +
          '<div class="questions-list">' +
            reviewCardsHtml +
            '<div class="card" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px">' +
              '<span style="font-weight:600">Bạn đã xem xong đáp án? Bắt đầu lượt thi mới với 30 câu hỏi ngẫu nhiên khác để ghi nhớ kiến thức!</span>' +
              '<button type="button" class="' + retryBtnClass + '" data-action="retry-exam">🔄 Thi lại đề mới</button>' +
            '</div>' +
          '</div>' +
          '<aside class="exam-sidebar">' +
            '<h3 class="sidebar-title"><span>Tổng quan 30 câu</span></h3>' +
            '<div class="palette-grid">' + paletteHtml + '</div>' +
            '<div class="palette-legend">' +
              '<span class="legend-item"><span class="legend-dot" style="background:var(--success-bg);border-color:var(--success)"></span> Đúng (' + res.correct + ')</span>' +
              '<span class="legend-item"><span class="legend-dot" style="background:var(--danger-bg);border-color:var(--danger)"></span> Sai (' + res.wrong + ')</span>' +
              '<span class="legend-item"><span class="legend-dot" style="background:var(--warning-bg);border-color:var(--warning)"></span> Bỏ trống (' + res.skipped + ')</span>' +
            '</div>' +
            '<button type="button" class="' + retryBtnClass + '" style="width:100%" data-action="retry-exam">🔄 Thi lại đề mới</button>' +
          '</aside>' +
        '</div>' +
      '</div>'
    );
  }

  function renderModalOnly() {
    const existing = document.getElementById("submit-modal-root");
    if (existing) existing.remove();
    if (!state.showSubmitModal) return;

    const total = state.examQuestions.length;
    const answered = Object.keys(state.answers).length;
    const unanswered = total - answered;
    const flaggedCount = Object.keys(state.flagged).filter(function (k) { return state.flagged[k]; }).length;

    let warningMsg = "Bạn đã trả lời đầy đủ <strong>" + total + "/" + total + "</strong> câu hỏi.";
    if (unanswered > 0) {
      warningMsg = "Bạn còn <strong style=\"color:var(--danger)\">" + unanswered + " câu chưa chọn đáp án</strong> (đã làm " + answered + "/" + total + " câu).";
    }
    if (flaggedCount > 0) {
      warningMsg += " Có <strong>" + flaggedCount + " câu</strong> đang được đánh dấu xem lại.";
    }

    const wrapper = document.createElement("div");
    wrapper.id = "submit-modal-root";
    wrapper.className = "modal-backdrop";
    wrapper.innerHTML =
      '<div class="modal-card" role="dialog" aria-modal="true">' +
        '<h3>Xác nhận nộp bài thi?</h3>' +
        '<p>' + warningMsg + ' Sau khi nộp bài, hệ thống sẽ chấm điểm và hiển thị toàn bộ đáp án.</p>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-outline" data-action="cancel-submit">Tiếp tục làm bài</button>' +
          '<button type="button" class="btn btn-success" data-action="confirm-submit">Nộp bài ngay</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrapper);
  }

  function render() {
    const root = document.getElementById("app");
    if (!root) return;

    let bodyHtml = "";
    if (state.view === "hub") {
      bodyHtml = renderHubView();
    } else if (state.view === "program") {
      bodyHtml = renderProgramView();
    } else if (state.view === "intro") {
      bodyHtml = renderIntroView();
    } else if (state.view === "exam") {
      bodyHtml = renderExamView();
    } else if (state.view === "result") {
      bodyHtml = renderResultView();
    }

    root.innerHTML =
      renderHeader() +
      '<main>' + bodyHtml + '</main>' +
      '<footer class="site-footer">' +
        '<div class="container">Hệ thống Ôn tập &amp; Thi Trắc nghiệm Chuẩn Kỹ năng Sử dụng CNTT (Cơ bản &amp; Nâng cao)</div>' +
      '</footer>';

    if (state.showSubmitModal) {
      renderModalOnly();
    }
  }

  /* -------------------- Event Delegation -------------------- */

  document.addEventListener("click", function (e) {
    const copyBtn = e.target.closest("[data-copy-url]");
    if (copyBtn) {
      e.preventDefault();
      copyText(copyBtn.getAttribute("data-copy-url"), copyBtn.getAttribute("data-copy-label"));
      return;
    }

    const actionEl = e.target.closest("[data-action]");
    if (!actionEl) {
      if (e.target.id === "submit-modal-root") {
        closeSubmitModal();
      }
      return;
    }

    const action = actionEl.getAttribute("data-action");

    if (action === "brand-click") {
      if (state.view === "exam") {
        e.preventDefault();
        showToast("Bạn đang trong thời gian làm bài. Hãy nộp bài trước khi rời phòng thi.");
      }
      return;
    }

    if (action === "start-exam") {
      e.preventDefault();
      startExam(state.programId, state.setId);
      return;
    }

    if (action === "select-option") {
      e.preventDefault();
      const qIdx = parseInt(actionEl.getAttribute("data-q"), 10);
      const optIdx = parseInt(actionEl.getAttribute("data-opt"), 10);
      selectOption(qIdx, optIdx);
      return;
    }

    if (action === "toggle-flag") {
      e.preventDefault();
      const qIdx = parseInt(actionEl.getAttribute("data-q"), 10);
      toggleFlag(qIdx);
      return;
    }

    if (action === "jump-q") {
      e.preventDefault();
      const qIdx = parseInt(actionEl.getAttribute("data-q"), 10);
      const target = document.getElementById("q-card-" + qIdx);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    if (action === "jump-review") {
      e.preventDefault();
      const qIdx = parseInt(actionEl.getAttribute("data-q"), 10);
      if (state.reviewFilter !== "all" || state.reviewModule !== "all") {
        state.reviewFilter = "all";
        state.reviewModule = "all";
        render();
      }
      const target = document.getElementById("review-card-" + qIdx);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    if (action === "request-submit") {
      e.preventDefault();
      requestSubmitExam();
      return;
    }

    if (action === "cancel-submit") {
      e.preventDefault();
      closeSubmitModal();
      return;
    }

    if (action === "confirm-submit") {
      e.preventDefault();
      finalizeExam();
      return;
    }

    if (action === "retry-exam") {
      e.preventDefault();
      startExam(state.programId, state.setId);
      return;
    }

    if (action === "back-intro") {
      e.preventDefault();
      state.view = "intro";
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (action === "back-to-program") {
      e.preventDefault();
      state.view = "program";
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (action === "filter-review") {
      e.preventDefault();
      state.reviewFilter = actionEl.getAttribute("data-filter") || "all";
      render();
      return;
    }
  });

  document.addEventListener("change", function (e) {
    if (e.target && e.target.id === "toggle-shuffle-options") {
      state.shuffleOptions = !!e.target.checked;
    }
    if (e.target && e.target.id === "review-module-select") {
      state.reviewModule = e.target.value || "all";
      render();
    }
  });

  initRoute();
})();
