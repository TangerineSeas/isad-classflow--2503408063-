/* ===========================================================
   ClassFlow 本地数据适配器（主站点 ?live=local 时使用）
   在浏览器里实现原 ClassFlowCloud 的调用面，数据全部走
   local-live/server.js 的 /api/*，不连接 WorkBuddy。
   =========================================================== */
(function () {
  "use strict";

  var CFG = { defaultRoom: "LOCAL01", pollMs: 1000, local: true };
  var ID_KEY = "isad_classflow_local_identity_v1";
  var TEACHER_CODE = "isad-teacher-2026";
  var identity = null;

  function trim(v) { return String(v == null ? "" : v).trim(); }

  function loadIdentity() {
    try {
      var raw = sessionStorage.getItem(ID_KEY);
      var id = raw ? JSON.parse(raw) : null;
      return id && id.role && id.nickname ? id : null;
    } catch (e) { return null; }
  }

  try { identity = loadIdentity(); } catch (e) { identity = null; }

  function roomOf() {
    return (identity && identity.room) || CFG.defaultRoom;
  }

  function setIdentity(role, room, nickname) {
    identity = {
      role: role,
      room: trim(room) || CFG.defaultRoom,
      nickname: trim(nickname) || "同学"
    };
    try { sessionStorage.setItem(ID_KEY, JSON.stringify(identity)); } catch (e) {}
    return identity;
  }

  function clearIdentity() {
    identity = null;
    try { sessionStorage.removeItem(ID_KEY); } catch (e) {}
  }

  function getIdentity() { return identity; }

  function checkTeacherCode(code) {
    return trim(code) === TEACHER_CODE;
  }

  function api(path, body) {
    var opts = { method: body ? "POST" : "GET" };
    if (body) {
      opts.headers = { "Content-Type": "application/json" };
      opts.body = JSON.stringify(body);
    }
    return fetch(path, opts).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok || !data || data.ok === false) {
          throw new Error((data && data.error) || ("HTTP " + r.status));
        }
        return data;
      });
    });
  }

  function stateFor(role) {
    if (!identity) return Promise.reject(new Error("请先进入课堂"));
    var q = "/api/state?room=" + encodeURIComponent(roomOf()) + "&role=" + encodeURIComponent(role);
    if (role === "student") q += "&nickname=" + encodeURIComponent(identity.nickname);
    return api(q);
  }

  function questionRow(q) {
    if (!q) return null;
    return {
      id: q.id,
      room: identity ? identity.room : CFG.defaultRoom,
      stem: q.stem,
      options: JSON.stringify(q.options || []),
      published: true,
      created_at: q.createdAt || new Date().toISOString()
    };
  }

  function fetchDanmaku(sinceId, limit) {
    sinceId = parseInt(sinceId, 10) || 0;
    limit = parseInt(limit, 10) || 100;
    return stateFor(identity ? identity.role : "student").then(function (s) {
      var rows = (s.danmaku || []).filter(function (d) { return d.id > sinceId; });
      return rows.slice(0, limit).map(function (d) {
        return {
          id: d.id,
          room: s.room,
          content: d.text,
          nickname: d.nickname,
          visible: d.visible !== false,
          created_at: d.createdAt
        };
      });
    });
  }

  function sendDanmaku(text) {
    if (!identity) return Promise.reject(new Error("请先进入课堂"));
    return api("/api/danmaku", {
      room: roomOf(), nickname: identity.nickname, text: text
    }).then(function () { return []; });
  }

  function hideDanmaku(id) {
    if (!identity || identity.role !== "teacher") return Promise.reject(new Error("仅教师可隐藏弹幕"));
    return api("/api/danmaku/hide", { room: roomOf(), id: id }).then(function () { return []; });
  }

  function publishQuestion(q) {
    if (!identity || identity.role !== "teacher") return Promise.reject(new Error("仅教师可发布题目"));
    var options = Array.isArray(q.options) ? q.options.slice() : [];
    return api("/api/publish", {
      room: roomOf(),
      stem: q.stem,
      options: options,
      answerIndex: parseInt(q.answer_index, 10)
    }).then(function (res) {
      return res.state && res.state.question ? [questionRow(res.state.question)] : [];
    });
  }

  function fetchQuestions(sinceId) {
    sinceId = parseInt(sinceId, 10) || 0;
    return stateFor(identity ? identity.role : "student").then(function (s) {
      if (!s.question || s.question.id <= sinceId) return [];
      return [questionRow(s.question)];
    });
  }

  function withdrawQuestion() {
    if (!identity || identity.role !== "teacher") return Promise.reject(new Error("仅教师可撤回题目"));
    return api("/api/withdraw", { room: roomOf() }).then(function () { return []; });
  }

  function fetchQuestionsForArchive() {
    if (!identity || identity.role !== "teacher") return Promise.reject(new Error("仅教师可归档课堂数据"));
    // 本地演示只保留当前题目；归档可用于课堂当场演示，不保留历史题目。
    return fetchQuestions(0);
  }

  function submitAnswer(questionId, choice) {
    if (!identity) return Promise.reject(new Error("请先进入课堂"));
    return api("/api/answer", {
      room: roomOf(), nickname: identity.nickname,
      questionId: parseInt(questionId, 10), choice: parseInt(choice, 10)
    }).then(function () { return []; });
  }

  function fetchAnswers(questionId) {
    if (!identity || identity.role !== "teacher") return Promise.reject(new Error("仅教师可读取答卷"));
    var qid = parseInt(questionId, 10);
    return stateFor("teacher").then(function (s) {
      if (!s.question || s.question.id !== qid || !s.stats) return [];
      return (s.stats.answers || []).map(function (a, i) {
        return {
          id: i + 1,
          question_id: qid,
          display_name: a.nickname,
          choice: a.choice,
          created_at: new Date(a.updatedAt).toISOString()
        };
      });
    });
  }

  function fetchAnswerKey(questionId) {
    if (!identity || identity.role !== "teacher") return Promise.reject(new Error("仅教师可读取答案"));
    var qid = parseInt(questionId, 10);
    return stateFor("teacher").then(function (s) {
      if (!s.question || s.question.id !== qid) return [];
      return [{ id: qid, answer_index: s.question.answerIndex }];
    });
  }

  function getClassStatus() {
    return stateFor(identity ? identity.role : "student").then(function (s) {
      return { ended: !!s.ended, endedAt: s.endedAt || null, room: s.room };
    });
  }

  function endClass() {
    if (!identity || identity.role !== "teacher") return Promise.reject(new Error("仅教师可结束课堂"));
    return api("/api/end", { room: roomOf() }).then(function (res) {
      return res.state && res.state.summary ? res.state.summary : null;
    });
  }

  function poll(task, ms) {
    var timer = null;
    var stopped = false;
    function run() {
      if (stopped) return;
      Promise.resolve().then(task).catch(function () {});
    }
    run();
    timer = setInterval(run, ms || CFG.pollMs);
    return function () { stopped = true; clearInterval(timer); };
  }

  window.ClassFlowCloud = {
    config: CFG,
    ready: function () { return Promise.resolve(); },
    getIdentity: getIdentity,
    setIdentity: setIdentity,
    clearIdentity: clearIdentity,
    checkTeacherCode: checkTeacherCode,
    poll: poll,
    sendDanmaku: sendDanmaku,
    fetchDanmaku: fetchDanmaku,
    hideDanmaku: hideDanmaku,
    publishQuestion: publishQuestion,
    fetchQuestions: fetchQuestions,
    fetchQuestionsForArchive: fetchQuestionsForArchive,
    withdrawQuestion: withdrawQuestion,
    submitAnswer: submitAnswer,
    fetchAnswers: fetchAnswers,
    fetchAnswerKey: fetchAnswerKey,
    getClassStatus: getClassStatus,
    endClass: endClass
  };
})();
