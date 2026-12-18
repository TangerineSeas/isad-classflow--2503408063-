/* ClassFlow 独立教师/学生页面：共享工具与 WorkBuddy Cloud 适配层
   默认不连接 local-live；所有数据通过 classflow-cloud.js 访问 WorkBuddy。
   身份按浏览器标签页保存在 sessionStorage；进入课堂时才写入 WorkBuddy 身份。 */
(function () {
  "use strict";

  var ID_KEY = "classflow_pages_identity_v1";
  var identity = null;
  var pageParams = new URLSearchParams(location.search);
  var backendMode = pageParams.get("backend") || window.CLASSFLOW_PAGES_BACKEND || "workbuddy";
  var localApiBase = pageParams.get("api") || window.CLASSFLOW_PAGES_API_BASE || "";
  if (backendMode === "local" && !localApiBase &&
      (location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    localApiBase = "http://127.0.0.1:8787";
  }
  var isLocal = backendMode === "local";

  function trim(v) { return String(v == null ? "" : v).trim(); }
  function cloud() {
    if (!window.ClassFlowCloud) throw new Error("WorkBuddy 数据层未加载");
    return window.ClassFlowCloud;
  }
  function localApi(path, body) {
    if (!localApiBase) return Promise.reject(new Error("未配置本地演示后端地址（请在 URL 中加 ?backend=local&api=https://...）"));
    var opts = { method: body ? "POST" : "GET", headers: { "Bypass-Tunnel-Reminder": "true" } };
    if (body) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    return fetch(String(localApiBase).replace(/\/$/, "") + path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || !data || data.ok === false) {
          throw new Error((data && data.error) || ("HTTP " + res.status));
        }
        return data;
      });
    });
  }
  function loadIdentity() {
    try {
      var raw = sessionStorage.getItem(ID_KEY);
      var obj = raw ? JSON.parse(raw) : null;
      return obj && obj.role && obj.room && obj.nickname ? obj : null;
    } catch (e) { return null; }
  }
  identity = loadIdentity();

  function setIdentity(role, room, nickname) {
    role = role === "teacher" ? "teacher" : "student";
    room = trim(room);
    nickname = trim(nickname) || "同学";
    if (!room) throw new Error("请先填写课堂号");
    if (role === "teacher" && !nickname) nickname = "教师";
    if (!isLocal) {
      var c = cloud();
      c.setIdentity(role, room, nickname);
    }
    identity = { role: role, room: room, nickname: nickname };
    try { sessionStorage.setItem(ID_KEY, JSON.stringify(identity)); } catch (e) {}
    return identity;
  }
  function clearIdentity() {
    identity = null;
    try { sessionStorage.removeItem(ID_KEY); } catch (e) {}
    if (!isLocal && window.ClassFlowCloud) {
      try { window.ClassFlowCloud.clearIdentity(); } catch (e) {}
    }
  }
  function getIdentity() { return identity; }
  function checkTeacherCode(code) {
    if (isLocal) return trim(code) === "isad-teacher-2026";
    return cloud().checkTeacherCode(trim(code));
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function timeText(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleTimeString("zh-CN", { hour12: false });
  }
  function roomFromQuery(fallback) {
    try {
      return new URLSearchParams(location.search).get("room") || fallback || "";
    } catch (e) { return fallback || ""; }
  }
  function byId(id) { return document.getElementById(id); }

  function parseOptions(value) {
    if (Array.isArray(value)) return value;
    try {
      var arr = JSON.parse(value || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function computeStats(options, rows, answerIndex) {
    var opts = options || [];
    var byName = new Map();
    (rows || []).forEach(function (r) {
      var name = trim(r.display_name);
      if (!name) return;
      var prev = byName.get(name);
      if (!prev || Number(r.id) > Number(prev.id)) byName.set(name, r);
    });
    var unique = Array.from(byName.values());
    var counts = opts.map(function () { return 0; });
    var invalid = 0;
    unique.forEach(function (r) {
      var c = parseInt(r.choice, 10);
      if (c >= 0 && c < opts.length) counts[c]++;
      else invalid++;
    });
    var valid = unique.length - invalid;
    var keyKnown = answerIndex != null && !isNaN(answerIndex);
    var correctCount = keyKnown ? (counts[answerIndex] || 0) : 0;
    return {
      total: unique.length,
      valid: valid,
      invalid: invalid,
      counts: counts,
      correctCount: correctCount,
      correctRate: (keyKnown && valid) ? correctCount * 100 / valid : null,
      answers: unique.map(function (r) {
        return {
          nickname: trim(r.display_name),
          choice: parseInt(r.choice, 10),
          updatedAt: r.created_at || ""
        };
      })
    };
  }

  function mapDanmaku(rows, visibleOnly) {
    return (rows || []).filter(function (r) {
      return !visibleOnly || r.visible !== false;
    }).map(function (r) {
      return {
        id: r.id,
        nickname: r.nickname,
        text: r.content,
        visible: r.visible !== false,
        createdAt: r.created_at || ""
      };
    });
  }

  async function buildState(role) {
    var c = cloud();
    var questions = await c.fetchQuestions(0);
    var latest = questions.length ? questions[questions.length - 1] : null;
    var danmaku = await c.fetchDanmaku(0, 100);
    var opts = latest ? parseOptions(latest.options) : [];
    var answerIndex = null;
    var stats = null;

    if (latest && role === "teacher") {
      var results = await Promise.all([
        c.fetchAnswers(latest.id),
        c.fetchAnswerKey(latest.id)
      ]);
      var answers = results[0] || [];
      var keys = results[1] || [];
      answerIndex = keys.length ? parseInt(keys[0].answer_index, 10) : null;
      if (isNaN(answerIndex)) answerIndex = null;
      stats = computeStats(opts, answers, answerIndex);
    }

    return {
      ok: true,
      room: identity.room,
      role: role,
      ended: false,
      question: latest ? {
        id: latest.id,
        stem: latest.stem,
        options: opts,
        answerIndex: role === "teacher" ? answerIndex : undefined,
        createdAt: latest.created_at || ""
      } : null,
      stats: role === "teacher" ? stats : undefined,
      myAnswer: null,
      danmaku: mapDanmaku(danmaku, role === "student"),
      online: []
    };
  }

  async function api(path, body) {
    if (!identity) throw new Error("请先进入课堂");
    if (isLocal) return localApi(path, body);
    var c = cloud();
    var pathname = String(path).split("?")[0];

    if (pathname === "/api/state") return buildState(identity.role);

    if (pathname === "/api/publish") {
      if (identity.role !== "teacher") throw new Error("仅教师可发布题目");
      await c.publishQuestion({
        stem: body.stem,
        options: body.options,
        answer_index: body.answerIndex
      });
      return { ok: true };
    }
    if (pathname === "/api/withdraw") {
      if (identity.role !== "teacher") throw new Error("仅教师可撤回题目");
      var qs = await c.fetchQuestions(0);
      if (qs.length) await c.withdrawQuestion(qs[qs.length - 1].id);
      return { ok: true };
    }
    if (pathname === "/api/danmaku/hide") {
      if (identity.role !== "teacher") throw new Error("仅教师可隐藏弹幕");
      await c.hideDanmaku(body.id);
      return { ok: true };
    }
    if (pathname === "/api/answer") {
      if (identity.role !== "student") throw new Error("仅学生可提交答案");
      await c.submitAnswer(body.questionId, body.choice);
      return { ok: true };
    }
    if (pathname === "/api/danmaku") {
      await c.sendDanmaku(body.text);
      return { ok: true };
    }
    if (pathname === "/api/end" || pathname === "/api/reset") {
      throw new Error("WorkBuddy 云端模式不支持该操作");
    }
    throw new Error("未知接口：" + pathname);
  }

  function studentUrl() {
    var url = new URL("../student/", location.href);
    if (identity) url.searchParams.set("room", identity.room);
    if (isLocal) {
      url.searchParams.set("backend", "local");
      if (localApiBase) url.searchParams.set("api", localApiBase);
    }
    return url.toString();
  }

  /* 页面恢复 session 身份时，把同一个身份同步给 WorkBuddy 数据层。 */
  if (identity && !isLocal && window.ClassFlowCloud) {
    try { window.ClassFlowCloud.setIdentity(identity.role, identity.room, identity.nickname); }
    catch (e) {}
  }

  window.ClassFlowLive = {
    config: { pollMs: 2000 },
    mode: isLocal ? "local" : "workbuddy",
    apiBase: localApiBase,
    esc: esc,
    api: api,
    timeText: timeText,
    roomFromQuery: roomFromQuery,
    byId: byId,
    setIdentity: setIdentity,
    getIdentity: getIdentity,
    clearIdentity: clearIdentity,
    checkTeacherCode: checkTeacherCode,
    studentUrl: studentUrl,
    parseOptions: parseOptions,
    computeStats: computeStats
  };
})();
