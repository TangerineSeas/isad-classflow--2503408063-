/* ClassFlow 独立教师/学生页面：共享工具与后端适配层
   可选后端：WorkBuddy Cloud、公共 MQTT 演示后端、本地 local-live 后端。
   身份按浏览器标签页保存在 sessionStorage。 */
(function () {
  "use strict";

  var ID_KEY = "classflow_pages_identity_v1";
  var identity = null;
  var pageParams = new URLSearchParams(location.search);
  var backendMode = pageParams.get("backend") || window.CLASSFLOW_PAGES_BACKEND || "mqtt";
  var localApiBase = pageParams.get("api") || window.CLASSFLOW_PAGES_API_BASE || "";
  /* GitHub Pages 上旧链接/旧缓存里可能还带 backend=local&api=...；这种模式在 Pages 上没有可用后端。
     自动回到公共 MQTT，避免教师端被锁在“本地演示后端”且看不到课程/积分。 */
  if (/\.github\.io$/i.test(location.hostname) && backendMode === "local") {
    backendMode = "mqtt";
    localApiBase = "";
  }
  var mqttBroker = pageParams.get("broker") || window.CLASSFLOW_PAGES_BROKER || "wss://broker.emqx.io:8084/mqtt";
  if (backendMode === "local" && !localApiBase &&
      (location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    localApiBase = "http://127.0.0.1:8787";
  }
  var isLocal = backendMode === "local";
  var isMqtt = backendMode === "mqtt";
  var mqttClient = null;
  var mqttReady = null;
  var mqttConnected = false;
  var mqttInitialConnectDone = false;
  var mqttTopics = null;
  function notifyMqttState(connected) {
    try {
      if (window && typeof window.dispatchEvent === "function" && typeof window.CustomEvent === "function") {
        window.dispatchEvent(new window.CustomEvent("classflow-mqtt-state", { detail: { connected: !!connected } }));
      }
    } catch (e) {}
  }
  var teacherStore = null;
  var publicStore = null;
  var teacherReceivedRetained = false;

  function trim(v) { return String(v == null ? "" : v).trim(); }
  function cloud() {
    if (!window.ClassFlowCloud) throw new Error("云端数据层未加载");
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

  var DEVICE_KEY = "classflow_pages_device_v1";
  function makeDeviceId() {
    var bytes = new Uint8Array(12);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return "dev-" + Array.prototype.map.call(bytes, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  function getDeviceId() {
    try {
      var old = localStorage.getItem(DEVICE_KEY);
      if (old) return old;
      var id = makeDeviceId();
      localStorage.setItem(DEVICE_KEY, id);
      return id;
    } catch (e) { return "dev-local"; }
  }
  function rotateDeviceId() {
    var id = makeDeviceId();
    try { localStorage.setItem(DEVICE_KEY, id); } catch (e) {}
    if (identity && identity.role === "student") {
      identity.deviceId = id;
      try { sessionStorage.setItem(ID_KEY, JSON.stringify(identity)); } catch (e) {}
    }
    return id;
  }
  function setIdentity(role, room, nickname, studentId, deviceId) {
    role = role === "teacher" ? "teacher" : "student";
    room = trim(room);
    nickname = trim(nickname) || "同学";
    if (!room) throw new Error("请先填写课堂号");
    if (role === "teacher" && !nickname) nickname = "教师";
    if (!isLocal && !isMqtt) {
      var c = cloud();
      c.setIdentity(role, room, nickname);
    }
    identity = {
      role: role, room: room, nickname: nickname,
      studentId: trim(studentId), deviceId: trim(deviceId) || (role === "student" ? getDeviceId() : "")
    };
    try { sessionStorage.setItem(ID_KEY, JSON.stringify(identity)); } catch (e) {}
    return identity;
  }
  function clearIdentity() {
    identity = null;
    try { sessionStorage.removeItem(ID_KEY); } catch (e) {}
    if (!isLocal && !isMqtt && window.ClassFlowCloud) {
      try { window.ClassFlowCloud.clearIdentity(); } catch (e) {}
    }
    if (mqttClient) {
      try { mqttClient.end(true); } catch (e) {}
      mqttClient = null; mqttReady = null; mqttConnected = false; mqttTopics = null;
    }
  }
  function getIdentity() { return identity; }
  function checkTeacherCode(code) {
    if (isLocal || isMqtt) return trim(code) === "isad-teacher-2026";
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
      var name = trim(r.display_name || r.nickname);
      if (!name) return;
      var prev = byName.get(name);
      if (!prev || Number(r.id || 0) > Number(prev.id || 0)) byName.set(name, r);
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
          nickname: trim(r.display_name || r.nickname),
          choice: parseInt(r.choice, 10),
          updatedAt: r.created_at || r.updatedAt || ""
        };
      })
    };
  }

  function studentEvent(identity, extra) {
    var out = {
      nickname: identity.nickname, studentId: identity.studentId || "",
      deviceId: identity.deviceId || ""
    };
    if (extra) Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
    return out;
  }

  function effectiveDanmakuStats(rows, m, n) {
    var win = Math.max(1, parseInt(m, 10) || 0) * 60000;
    var need = Math.max(1, parseInt(n, 10) || 0);
    var list = [];
    (rows || []).forEach(function (r) {
      if (!r || r.visible === false) return;
      var text = trim(r.text || r.content);
      var name = trim(r.nickname) || "匿名";
      var t = Date.parse(r.createdAt || r.created_at);
      if (!text || isNaN(t)) return;
      list.push({ t: t, name: name, content: text });
    });
    list.sort(function (a, b) { return a.t - b.t; });
    if (!list.length) return [];
    var base = list[0].t;
    var groups = {}, counts = {};
    list.forEach(function (x) {
      var idx = Math.floor((x.t - base) / win);
      var key = idx + "\u0001" + x.content;
      if (!groups[key]) groups[key] = {};
      groups[key][x.name] = true;
      if (!counts[x.name]) counts[x.name] = { name: x.name, valid: 0, total: 0 };
      counts[x.name].total++;
    });
    Object.keys(groups).forEach(function (key) {
      var names = Object.keys(groups[key]);
      if (names.length >= need) {
        names.forEach(function (nm) { if (counts[nm]) counts[nm].valid++; });
      }
    });
    return Object.keys(counts).map(function (k) { return counts[k]; }).sort(function (a, b) {
      if (b.valid !== a.valid) return b.valid - a.valid;
      if (b.total !== a.total) return b.total - a.total;
      return a.name.localeCompare(b.name, "zh");
    });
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

  var DEFAULT_RULES = {
    version: "1",
    signIn: 0.5,
    signOut: 0.5,
    answerCorrect: 1,
    danmakuAward: 1,
    danmakuPercent: 20,
    early: -0.5,
    leave: 0.5,
    absence: -1,
    latePair: -1
  };
  var DM_COLORS = ["#0f766e", "#b45309", "#7c3aed", "#be123c", "#0369a1", "#4d7c0f", "#a21caf", "#c2410c", "#1d4ed8", "#475569"];
  var ONLINE_TTL_MS = 15000;
  function copyRules(source) {
    source = source || DEFAULT_RULES;
    return {
      version: String(source.version || DEFAULT_RULES.version),
      signIn: Number(source.signIn), signOut: Number(source.signOut),
      answerCorrect: Number(source.answerCorrect), danmakuAward: Number(source.danmakuAward),
      danmakuPercent: Number(source.danmakuPercent),
      early: isFinite(Number(source.early)) ? Number(source.early) : DEFAULT_RULES.early,
      leave: isFinite(Number(source.leave)) ? Number(source.leave) : DEFAULT_RULES.leave,
      absence: isFinite(Number(source.absence)) ? Number(source.absence) : DEFAULT_RULES.absence,
      latePair: isFinite(Number(source.latePair)) ? Number(source.latePair) : DEFAULT_RULES.latePair
    };
  }
  function colorFor(name) {
    var str = String(name || "");
    var hash = 0;
    for (var i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    return DM_COLORS[hash % DM_COLORS.length];
  }
  function normalizeForMatch(value) {
    return String(value || "").toLowerCase().replace(/[\s,，。.!！?？:：;；、"'“”‘’()（）\[\]【】]/g, "");
  }
  function matchesRound(text, keywords) {
    var normalized = normalizeForMatch(text);
    if (!Array.isArray(keywords) || !keywords.length) return false;
    return keywords.every(function (k) { return normalized.indexOf(normalizeForMatch(k)) >= 0; });
  }
  function ensureMember(name) {
    name = trim(name) || "同学";
    if (!teacherStore.members) teacherStore.members = {};
    if (!teacherStore.members[name]) {
      teacherStore.members[name] = {
        nickname: name, color: colorFor(name), points: 0,
        signedIn: false, signedOut: false
      };
    } else if (!teacherStore.members[name].color) {
      teacherStore.members[name].color = colorFor(name);
    }
    return teacherStore.members[name];
  }
  function addAction(nickname, type, label, detail, delta, sessionId) {
    var name = trim(nickname) || "系统";
    var deltaNum = Number(delta) || 0;
    var member = null;
    if (name !== "系统") member = ensureMember(name);
    if (member) member.points = Math.round(((Number(member.points) || 0) + deltaNum) * 100) / 100;
    var action = {
      id: teacherStore.nextActionId++,
      time: new Date().toISOString(),
      nickname: name,
      type: type,
      label: label,
      detail: trim(detail),
      delta: deltaNum,
      total: member ? member.points : null,
      ruleVersion: teacherStore.rules ? teacherStore.rules.version : DEFAULT_RULES.version,
      sessionId: sessionId == null ? "" : String(sessionId)
    };
    teacherStore.actions.push(action);
    if (teacherStore.actions.length > 600) teacherStore.actions.splice(0, teacherStore.actions.length - 600);
    return action;
  }
  function buildLeaderboard() {
    return Object.keys(teacherStore.members || {}).map(function (name) {
      var m = teacherStore.members[name];
      return {
        nickname: name, color: m.color || colorFor(name),
        points: Number(m.points) || 0, signedIn: !!m.signedIn, signedOut: !!m.signedOut
      };
    }).sort(function (a, b) {
      return b.points - a.points || a.nickname.localeCompare(b.nickname, "zh");
    });
  }
  function pruneOnline() {
    if (!teacherStore || !teacherStore.online) return false;
    var now = Date.now();
    var changed = false;
    Object.keys(teacherStore.online).forEach(function (name) {
      var entry = teacherStore.online[name];
      if (!entry || now - Number(entry.lastSeen || 0) > ONLINE_TTL_MS) {
        delete teacherStore.online[name];
        addAction(name, "leave", "离开课堂", "在线心跳超时", 0);
        changed = true;
      }
    });
    return changed;
  }
  function roundPublic(r) {
    if (!r) return null;
    var out = {
      id: r.id, question: r.question, status: r.status,
      percent: r.percent, points: r.points, startedAt: r.startedAt,
      endedAt: r.endedAt || null,
      matches: (r.matches || []).map(function (m) {
        return { nickname: m.nickname, text: m.text, at: m.at };
      }),
      awards: (r.awards || []).map(function (a) {
        return { nickname: a.nickname, rank: a.rank, delta: a.delta, at: a.at };
      })
    };
    if (r.status === "ended") out.keywords = (r.keywords || []).slice();
    return out;
  }
  function sessionWindow(session, now, forCheckout) {
    var start = Date.parse(session && session.startAt), end = Date.parse(session && session.endAt);
    if (!isFinite(start) || !isFinite(end) || end <= start) return null;
    now = now == null ? Date.now() : now;
    if (forCheckout) {
      if (now < start || now > end + 5 * 60000) return null;
      return { start: start, end: end, early: now < end - 5 * 60000 };
    }
    if (now < start - 5 * 60000 || now > end) return null;
    return { start: start, end: end, late: now > start + 5 * 60000 };
  }
  function currentSessionForStore(now) {
    if (!teacherStore) return null;
    now = now == null ? Date.now() : now;
    var list = (teacherStore.sessions || []).filter(function (s) {
      return !s.settled && (sessionWindow(s, now, false) || sessionWindow(s, now, true));
    }).sort(function (a, b) { return Date.parse(b.startAt) - Date.parse(a.startAt); });
    return list[0] || null;
  }
  function attendanceFor(sessionId, name) {
    return (teacherStore.attendance || []).filter(function (a) {
      return String(a.sessionId) === String(sessionId) && a.name === name;
    })[0] || null;
  }
  var ATT_LABELS = { present: "出勤", late: "迟到", early: "早退", leave: "请假", sick: "病假", absent: "缺勤" };
  function attendancePoints(status) {
    var r = teacherStore.rules;
    if (status === "present" || status === "late") return Number(r.signIn) || 0;
    if (status === "early") return (Number(r.signIn) || 0) + (Number(r.early) || 0);
    if (status === "leave" || status === "sick") return Number(r.leave) || 0;
    if (status === "absent") return Number(r.absence) || 0;
    return 0;
  }
  function sessionAttendancePoints(name, sessionId) {
    return (teacherStore.actions || []).filter(function (a) {
      return a.nickname === name && a.sessionId && String(a.sessionId) === String(sessionId);
    }).reduce(function (sum, a) { return sum + (Number(a.delta) || 0); }, 0);
  }
  function settleSessions(now) {
    if (!teacherStore) return false;
    now = now == null ? Date.now() : now;
    var changed = false;
    var roster = teacherStore.roster || [];
    (teacherStore.sessions || []).forEach(function (session) {
      if (session.settled) return;
      var end = Date.parse(session.endAt);
      if (!isFinite(end) || now <= end + 5 * 60000) return;
      roster.forEach(function (student) {
        if (attendanceFor(session.id, student.name)) return;
        var isLeave = student.status === "请假" || student.leave === true;
        var status = isLeave ? "leave" : "absent";
        var label = isLeave ? "请假" : "缺勤";
        teacherStore.attendance.push({
          id: teacherStore.nextAttendanceId++, sessionId: session.id,
          studentId: student.studentId || "", name: student.name, status: status,
          checkinAt: "", checkoutAt: "", manualCheckout: false, createdAt: new Date().toISOString()
        });
        ensureMember(student.name);
        addAction(student.name, status, label, session.name + "自动结算", isLeave ? teacherStore.rules.leave : teacherStore.rules.absence, session.id);
      });
      session.settled = true;
      session.settledAt = new Date().toISOString();
      addAction("系统", "session_settle", "课次结算", session.name + " 已结算", 0);
      changed = true;
    });
    return changed;
  }
  function resolveStudentEvent(ev) {
    var name = trim(ev && ev.nickname);
    var sid = trim(ev && ev.studentId);
    if (!name) return null;
    var roster = teacherStore.roster || [];
    if (roster.length) {
      var matched = roster.filter(function (s) {
        return String(s.studentId) === sid && String(s.name) === name;
      })[0];
      if (!matched) return null;
    } else if (!sid) {
      sid = name;
    }
    var device = trim(ev && ev.deviceId);
    if (!teacherStore.bindings) teacherStore.bindings = {};
    var binding = teacherStore.bindings[sid];
    if (!binding) {
      teacherStore.bindings[sid] = { studentId: sid, name: name, deviceId: device, updatedAt: new Date().toISOString() };
    } else if (device && binding.deviceId && binding.deviceId !== device) {
      if (Array.isArray(binding.revokedDeviceIds) && binding.revokedDeviceIds.indexOf(device) >= 0) return null;
      if (!teacherStore.rebindRequests) teacherStore.rebindRequests = [];
      var pending = teacherStore.rebindRequests.filter(function (r) {
        return r.studentId === sid && r.deviceId === device && r.status === "pending";
      })[0];
      if (!pending) {
        teacherStore.rebindRequests.push({
          id: teacherStore.nextRebindId++, studentId: sid, name: name,
          deviceId: device, status: "pending", createdAt: new Date().toISOString()
        });
      }
      publishMqtt().catch(function () {});
      return null;
    }
    ensureMember(name);
    return { studentId: sid, name: name };
  }
  function makeTeacherStore() {
    return {
      ok: true, room: identity.room, role: "teacher", ended: false,
      question: null, answers: [], stats: null, danmaku: [],
      nextQuestionId: 1, nextDanmakuId: 1, nextActionId: 1, nextRoundId: 1,
      courseName: identity.room || "", roster: [], sessions: [], attendance: [],
      bindings: {}, rebindRequests: [],
      nextSessionId: 1, nextAttendanceId: 1, nextRebindId: 1,
      updatedAt: Date.now(),
      rules: copyRules(), members: {}, online: {}, actions: [], rounds: [], activeRoundId: null
    };
  }
  function makePublicStore() {
    return {
      ok: true, room: identity ? identity.room : "", role: "student",
      ended: false, question: null, myAnswer: null, danmaku: [],
      courseName: "", roster: [], sessions: [], attendance: [], currentSession: null,
      bindings: {}, rebindRequests: [],
      rules: copyRules(), members: {}, leaderboard: [], actions: [],
      rounds: [], activeRound: null, online: [], onlineCount: 0
    };
  }
  function publicFromTeacher() {
    var out = makePublicStore();
    if (teacherStore && teacherStore.question) {
      var q = teacherStore.question;
      out.question = {
        id: q.id, stem: q.stem,
        options: parseOptions(q.options),
        createdAt: q.createdAt
      };
    }
    if (teacherStore && Array.isArray(teacherStore.danmaku)) {
      out.danmaku = teacherStore.danmaku.filter(function (d) {
        return d.visible !== false;
      }).map(function (d) {
        return {
          id: d.id, nickname: d.nickname, text: d.text, visible: true,
          color: d.color || colorFor(d.nickname),
          matched: !!d.matched, roundId: d.roundId || null,
          createdAt: d.createdAt
        };
      });
    }
    if (teacherStore) {
      out.rules = copyRules(teacherStore.rules);
      out.courseName = teacherStore.courseName || identity.room || "";
      out.roster = JSON.parse(JSON.stringify(teacherStore.roster || []));
      out.sessions = JSON.parse(JSON.stringify(teacherStore.sessions || []));
      out.attendance = JSON.parse(JSON.stringify(teacherStore.attendance || []));
      out.currentSession = currentSessionForStore();
      out.bindings = JSON.parse(JSON.stringify(teacherStore.bindings || {}));
      out.rebindRequests = JSON.parse(JSON.stringify(teacherStore.rebindRequests || []));
      out.members = JSON.parse(JSON.stringify(teacherStore.members || {}));
      out.leaderboard = buildLeaderboard();
      out.actions = (teacherStore.actions || []).slice(-200);
      out.online = Object.keys(teacherStore.online || {}).sort();
      out.onlineCount = out.online.length;
      out.rounds = (teacherStore.rounds || []).slice(-20).map(roundPublic);
      var active = (teacherStore.rounds || []).filter(function (r) {
        return r.id === teacherStore.activeRoundId;
      })[0];
      out.activeRound = roundPublic(active);
    }
    return out;
  }
  function mqttTopicsFor(room) {
    var safe = encodeURIComponent(room);
    return {
      room: room,
      teacher: "classflow-pages/" + safe + "/teacher",
      public: "classflow-pages/" + safe + "/public",
      events: "classflow-pages/" + safe + "/events"
    };
  }
  function normalizeTeacherState(data) {
    var base = makeTeacherStore();
    if (!data || typeof data !== "object") return base;
    base.question = data.question || null;
    base.answers = Array.isArray(data.answers) ? data.answers : [];
    base.danmaku = Array.isArray(data.danmaku) ? data.danmaku : [];
    base.nextQuestionId = parseInt(data.nextQuestionId, 10) || 1;
    base.nextDanmakuId = parseInt(data.nextDanmakuId, 10) || 1;
    base.nextActionId = parseInt(data.nextActionId, 10) || 1;
    base.nextRoundId = parseInt(data.nextRoundId, 10) || 1;
    base.rules = copyRules(data.rules && typeof data.rules === "object" ? data.rules : null);
    base.courseName = trim(data.courseName) || identity.room || "";
    base.roster = Array.isArray(data.roster) ? data.roster : [];
    base.sessions = Array.isArray(data.sessions) ? data.sessions : [];
    base.attendance = Array.isArray(data.attendance) ? data.attendance : [];
    base.bindings = data.bindings && typeof data.bindings === "object" ? data.bindings : {};
    base.rebindRequests = Array.isArray(data.rebindRequests) ? data.rebindRequests : [];
    base.nextSessionId = parseInt(data.nextSessionId, 10) || 1;
    base.nextAttendanceId = parseInt(data.nextAttendanceId, 10) || 1;
    base.nextRebindId = parseInt(data.nextRebindId, 10) || 1;
    base.updatedAt = Number(data.updatedAt) || 0;
    base.members = data.members && typeof data.members === "object" ? data.members : {};
    base.online = data.online && typeof data.online === "object" ? data.online : {};
    base.actions = Array.isArray(data.actions) ? data.actions : [];
    base.rounds = Array.isArray(data.rounds) ? data.rounds : [];
    base.activeRoundId = data.activeRoundId == null ? null : data.activeRoundId;
    if (base.question) {
      base.answers.forEach(function (a) {
        if (a.questionId == null) a.questionId = base.question.id;
      });
    }
    Object.keys(base.members).forEach(function (name) {
      if (!base.members[name].color) base.members[name].color = colorFor(name);
      if (base.members[name].signedIn == null) base.members[name].signedIn = false;
      if (base.members[name].signedOut == null) base.members[name].signedOut = false;
    });
    base.danmaku.forEach(function (d) {
      if (!d.color) d.color = colorFor(d.nickname);
    });
    if (base.question) {
      var opts = parseOptions(base.question.options);
      var activeAnswers = base.answers.filter(function (a) {
        return Number(a.questionId) === Number(base.question.id);
      });
      base.stats = computeStats(opts, activeAnswers, parseInt(base.question.answerIndex, 10));
    } else {
      base.stats = null;
    }
    return base;
  }
  function teacherBackupKey(room) { return "classflow_pages_teacher_backup_v1:" + room; }
  function loadTeacherBackup(room) {
    try {
      var raw = localStorage.getItem(teacherBackupKey(room));
      var obj = raw ? JSON.parse(raw) : null;
      return obj && typeof obj === "object" ? obj : null;
    } catch (e) { return null; }
  }
  function saveTeacherBackup() {
    if (!teacherStore || !identity || identity.role !== "teacher") return;
    try {
      localStorage.setItem(teacherBackupKey(identity.room), JSON.stringify(teacherStore));
    } catch (e) {}
  }
  function publishMqtt() {
    if (!mqttClient || !mqttConnected || !mqttTopics) {
      return Promise.reject(new Error("MQTT 尚未连接"));
    }
    if (teacherStore) teacherStore.updatedAt = Date.now();
    var teacherPayload = JSON.stringify(teacherStore);
    var publicPayload = JSON.stringify(publicFromTeacher());
    mqttClient.publish(mqttTopics.teacher, teacherPayload, { qos: 1, retain: true });
    mqttClient.publish(mqttTopics.public, publicPayload, { qos: 1, retain: true });
    saveTeacherBackup();
    return Promise.resolve();
  }
  function handleMqttEvent(ev) {
    if (!identity || identity.role !== "teacher" || !ev || !ev.type) return;
    if (!teacherStore) teacherStore = makeTeacherStore();
    if (!teacherStore.members) teacherStore.members = {};
    if (!teacherStore.online) teacherStore.online = {};
    if (!teacherStore.actions) teacherStore.actions = [];
    if (!teacherStore.rounds) teacherStore.rounds = [];
    if (!teacherStore.rules) teacherStore.rules = copyRules();

    if (ev.type === "sync") {
      publishMqtt().catch(function () {});
      return;
    }
    if (ev.type === "presence") {
      var st = resolveStudentEvent(ev);
      if (!st) return;
      var pname = st.name;
      var existingOnline = teacherStore.online[pname];
      if (!existingOnline) {
        teacherStore.online[pname] = { nickname: pname, lastSeen: Date.now(), color: colorFor(pname) };
        addAction(pname, "join", "进入课堂", "打开课堂页面", 0);
        publishMqtt().catch(function () {});
      } else {
        existingOnline.lastSeen = Date.now();
      }
      return;
    }
    if (ev.type === "leave") {
      var lname = trim(ev.nickname);
      if (lname && teacherStore.online[lname]) {
        delete teacherStore.online[lname];
        addAction(lname, "leave", "离开课堂", "主动离开", 0);
        publishMqtt().catch(function () {});
      }
      return;
    }
    if (ev.type === "checkin") {
      var cst = resolveStudentEvent(ev);
      if (!cst) return;
      var csession = currentSessionForStore();
      if (!csession) {
        if ((teacherStore.sessions || []).length) return;
        var autoNow = Date.now();
        csession = {
          id: teacherStore.nextSessionId++, name: "本次课堂",
          startAt: new Date(autoNow - 60000).toISOString(),
          endAt: new Date(autoNow + 45 * 60000).toISOString(),
          settled: false, settledAt: null, createdAt: new Date().toISOString()
        };
        teacherStore.sessions.push(csession);
        addAction("系统", "session_create", "自动创建课次", "学生首次签到时创建", 0);
      }
      if (attendanceFor(csession.id, cst.name)) return;
      var cwin = sessionWindow(csession, Date.now(), false);
      if (!cwin) return;
      var cstatus = cwin.late ? "late" : "present";
      var cid = cst.studentId || "";
      teacherStore.attendance.push({
        id: teacherStore.nextAttendanceId++, sessionId: csession.id,
        studentId: cid, name: cst.name, status: cstatus,
        checkinAt: new Date().toISOString(), checkoutAt: "", manualCheckout: false
      });
      var cm = ensureMember(cst.name);
      cm.signedIn = true; cm.signedOut = false;
      addAction(cst.name, "checkin", "签到", csession.name + (cstatus === "late" ? "（迟到）" : "（正常）"), teacherStore.rules.signIn, csession.id);
      if (cstatus === "late") {
        var lateCount = teacherStore.attendance.filter(function (a) {
          return a.name === cst.name && a.status === "late";
        }).length;
        if (lateCount % 2 === 0) {
          addAction(cst.name, "late_pair", "迟到累计", "第 " + lateCount + " 次迟到，按每两次扣分", teacherStore.rules.latePair, csession.id);
        }
      }
      publishMqtt().catch(function () {});
      return;
    }
    if (ev.type === "checkout") {
      var ost = resolveStudentEvent(ev);
      if (!ost) return;
      var now = Date.now();
      var osession = (teacherStore.sessions || []).filter(function (s) {
        return !s.settled && sessionWindow(s, now, true);
      }).sort(function (a, b) { return Date.parse(b.startAt) - Date.parse(a.startAt); })[0];
      if (!osession) return;
      var orec = attendanceFor(osession.id, ost.name);
      if (!orec || orec.checkoutAt) return;
      var owin = sessionWindow(osession, now, true);
      if (!owin) return;
      orec.checkoutAt = new Date().toISOString();
      orec.manualCheckout = false;
      if (owin.early) orec.status = "early";
      var om = ensureMember(ost.name);
      om.signedOut = true;
      delete teacherStore.online[ost.name];
      if (owin.early) {
        addAction(ost.name, "early", "早退", osession.name + " 提前签退", teacherStore.rules.early, osession.id);
      } else {
        addAction(ost.name, "checkout", "签退", osession.name + "（正常）", teacherStore.rules.signOut, osession.id);
      }
      publishMqtt().catch(function () {});
      return;
    }
    if (ev.type === "answer" && teacherStore.question && Number(ev.questionId) === Number(teacherStore.question.id)) {
      var ast = resolveStudentEvent(ev);
      var name = ast && ast.name;
      if (!name) return;
      var q = teacherStore.question;
      var choice = parseInt(ev.choice, 10);
      if (isNaN(choice)) return;
      var record = teacherStore.answers.filter(function (a) {
        return a.nickname === name && Number(a.questionId) === Number(q.id);
      })[0];
      var oldAward = record ? Number(record.awarded) || 0 : 0;
      var correct = choice === Number(q.answerIndex);
      var newAward = correct ? teacherStore.rules.answerCorrect : 0;
      if (record) {
        record.choice = choice;
        record.updatedAt = ev.createdAt || new Date().toISOString();
        record.correct = correct;
        record.awarded = newAward;
      } else {
        teacherStore.answers.push({
          questionId: q.id, nickname: name, choice: choice,
          correct: correct, awarded: newAward,
          updatedAt: ev.createdAt || new Date().toISOString()
        });
      }
      teacherStore.stats = computeStats(
        parseOptions(q.options),
        teacherStore.answers.filter(function (a) { return Number(a.questionId) === Number(q.id); }),
        parseInt(q.answerIndex, 10)
      );
      addAction(name, record ? "answer_change" : "answer", record ? "改选答案" : "答题",
        "题目 #" + q.id + " 选择 " + ("ABCD".charAt(choice) || "?") + (correct ? "（正确）" : "（错误）"),
        newAward - oldAward);
      publishMqtt().catch(function () {});
      return;
    }
    if (ev.type === "danmaku") {
      var dst = resolveStudentEvent(ev);
      var dname = dst && dst.name;
      if (!dname) return;
      var text = trim(ev.text).slice(0, 200);
      if (!text) return;
      ensureMember(dname);
      var round = (teacherStore.rounds || []).filter(function (r) {
        return r.id === teacherStore.activeRoundId;
      })[0];
      var matched = false;
      if (round && !(round.matches || []).some(function (m) { return m.nickname === dname; }) &&
          matchesRound(text, round.keywords)) {
        matched = true;
        round.matches.push({ nickname: dname, text: text, at: new Date().toISOString() });
      }
      teacherStore.danmaku.push({
        id: teacherStore.nextDanmakuId++,
        nickname: dname, text: text, color: colorFor(dname), visible: true,
        roundId: round && matched ? round.id : null, matched: matched,
        createdAt: ev.createdAt || new Date().toISOString()
      });
      addAction(dname, "danmaku", matched ? "弹幕（问答命中，待结算）" : "弹幕", text, 0);
      publishMqtt().catch(function () {});
    }
  }
  function onMqttMessage(topic, payload) {
    if (!mqttTopics || !identity) return;
    var data;
    try { data = JSON.parse(payload.toString()); } catch (e) { return; }
    if (topic === mqttTopics.teacher && identity.role === "teacher") {
      teacherReceivedRetained = true;
      var incoming = normalizeTeacherState(data);
      var backup = loadTeacherBackup(identity.room);
      if (backup && Number(backup.updatedAt || 0) > Number(incoming.updatedAt || 0)) {
        teacherStore = normalizeTeacherState(backup);
        publishMqtt().catch(function () {});
      } else {
        teacherStore = incoming;
        saveTeacherBackup();
      }
    } else if (topic === mqttTopics.public && identity.role === "student") {
      publicStore = data;
    } else if (topic === mqttTopics.events && identity.role === "teacher") {
      handleMqttEvent(data);
    }
  }
  function ensureMqtt() {
    if (!isMqtt) return Promise.resolve();
    if (!identity) return Promise.reject(new Error("请先进入课堂"));
    if (!window.mqtt) return Promise.reject(new Error("MQTT 客户端未加载"));
    if (mqttClient && mqttTopics && mqttTopics.room === identity.room) {
      if (mqttConnected || mqttClient.connected) {
        mqttConnected = true;
        return Promise.resolve();
      }
      if (!mqttInitialConnectDone && mqttReady) return mqttReady;
      return new Promise(function (resolve, reject) {
        var done = false;
        var timer = setTimeout(function () {
          if (!done) { done = true; reject(new Error("MQTT 尚未连接，正在重连")); }
        }, 8000);
        function onConnect() {
          if (done) return;
          done = true; clearTimeout(timer);
          try { mqttClient.removeListener("connect", onConnect); } catch (e) {}
          resolve();
        }
        mqttClient.once("connect", onConnect);
      });
    }
    if (mqttClient) {
      try { mqttClient.end(true); } catch (e) {}
    }
    mqttTopics = mqttTopicsFor(identity.room);
    mqttConnected = false;
    mqttInitialConnectDone = false;
    teacherReceivedRetained = false;
    if (identity.role === "teacher" && !teacherStore) {
      var localBackup = loadTeacherBackup(identity.room);
      if (localBackup) teacherStore = normalizeTeacherState(localBackup);
    }
    var clientId = "cfpages-" + Math.random().toString(36).slice(2, 10) + "-" + identity.role;
    mqttClient = window.mqtt.connect(mqttBroker, {
      clientId: clientId, clean: true, reconnectPeriod: 2000, connectTimeout: 15000,
      resubscribe: true
    });
    mqttReady = new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        if (!settled) { settled = true; reject(new Error("MQTT 连接超时")); }
      }, 20000);
      mqttClient.once("connect", function () {
        mqttConnected = true;
        notifyMqttState(true);
        var subs = identity.role === "teacher"
          ? [mqttTopics.teacher, mqttTopics.events]
          : [mqttTopics.public];
        mqttClient.subscribe(subs, { qos: 1 }, function (err) {
          if (err) {
            if (!settled) { settled = true; clearTimeout(timer); reject(err); }
            return;
          }
          if (identity.role === "student") {
            mqttClient.publish(mqttTopics.events, JSON.stringify({
              type: "sync", nickname: identity.nickname,
              studentId: identity.studentId || "", deviceId: identity.deviceId || "",
              createdAt: new Date().toISOString()
            }), { qos: 1 });
          }
          mqttInitialConnectDone = true;
          if (identity.role === "teacher" && teacherStore && teacherStore.updatedAt) {
            setTimeout(function () {
              if (identity && identity.role === "teacher" && !teacherReceivedRetained) {
                publishMqtt().catch(function () {});
              }
            }, 900);
          }
          if (!settled) { settled = true; clearTimeout(timer); resolve(); }
        });
      });
      mqttClient.once("error", function (err) {
        mqttInitialConnectDone = true;
        if (!settled) { settled = true; clearTimeout(timer); reject(err); }
      });
    });
    mqttClient.on("message", onMqttMessage);
    mqttClient.on("connect", function () {
      mqttConnected = true;
      notifyMqttState(true);
      if (!mqttInitialConnectDone) return;
      var reconnectSubs = identity.role === "teacher"
        ? [mqttTopics.teacher, mqttTopics.events]
        : [mqttTopics.public];
      mqttClient.subscribe(reconnectSubs, { qos: 1 });
      if (identity.role === "student") {
        mqttClient.publish(mqttTopics.events, JSON.stringify({
          type: "sync", nickname: identity.nickname,
          studentId: identity.studentId || "", deviceId: identity.deviceId || "",
          createdAt: new Date().toISOString()
        }), { qos: 1 });
      } else if (identity.role === "teacher" && teacherStore) {
        setTimeout(function () { publishMqtt().catch(function () {}); }, 400);
      }
    });
    mqttClient.on("close", function () { mqttConnected = false; notifyMqttState(false); });
    return mqttReady;
  }
  async function apiMqtt(path, body) {
    await ensureMqtt();
    var pathname = String(path).split("?")[0];
    if (!teacherStore) teacherStore = makeTeacherStore();
    if (!publicStore) publicStore = makePublicStore();

    if (pathname === "/api/state") {
      if (identity.role === "teacher") {
        var changed = settleSessions(Date.now());
        if (pruneOnline()) changed = true;
        if (changed) await publishMqtt();
        teacherStore.currentSession = currentSessionForStore();
        return teacherStore;
      }
      return publicStore;
    }
    if (pathname === "/api/publish") {
      if (identity.role !== "teacher") throw new Error("仅教师可发布题目");
      var q = {
        id: teacherStore.nextQuestionId++,
        stem: body.stem,
        options: body.options,
        answerIndex: parseInt(body.answerIndex, 10),
        createdAt: new Date().toISOString()
      };
      teacherStore.question = q;
      teacherStore.stats = computeStats(q.options, [], q.answerIndex);
      addAction("系统", "publish", "发布题目", "题目 #" + q.id + "：" + q.stem, 0);
      await publishMqtt();
      return { ok: true };
    }
    if (pathname === "/api/withdraw") {
      if (identity.role !== "teacher") throw new Error("仅教师可撤回题目");
      teacherStore.question = null;
      teacherStore.stats = null;
      addAction("系统", "withdraw", "撤回题目", "当前题目已撤回", 0);
      await publishMqtt();
      return { ok: true };
    }
    if (pathname === "/api/danmaku/hide") {
      if (identity.role !== "teacher") throw new Error("仅教师可隐藏弹幕");
      (teacherStore.danmaku || []).forEach(function (d) {
        if (Number(d.id) === Number(body.id)) d.visible = false;
      });
      addAction("系统", "hide_danmaku", "隐藏弹幕", "弹幕 #" + body.id, 0);
      await publishMqtt();
      return { ok: true };
    }
    if (pathname === "/api/roster") {
      if (identity.role !== "teacher") throw new Error("仅教师可设置名单");
      var students = Array.isArray(body.students) ? body.students : [];
      var seenIds = {}, seenNames = {};
      var clean = students.map(function (row) {
        var sid = trim(row && row.studentId), name = trim(row && row.name);
        var status = trim(row && row.status) === "请假" ? "请假" : "正常";
        if (!sid || !name) throw new Error("名单每一行都需要学号和姓名");
        if (seenIds[sid]) throw new Error("学号重复：" + sid);
        if (seenNames[name]) throw new Error("姓名重复：" + name);
        seenIds[sid] = true; seenNames[name] = true;
        return { studentId: sid, name: name, status: status };
      });
      teacherStore.roster = clean;
      addAction("系统", "roster", "更新名单", "共 " + clean.length + " 名学生", 0);
      await publishMqtt();
      return { ok: true, roster: clean };
    }
    if (pathname === "/api/sessions") {
      if (identity.role !== "teacher") throw new Error("仅教师可创建课次");
      var start = Date.parse(body.startAt), end = Date.parse(body.endAt);
      if (!isFinite(start) || !isFinite(end) || end <= start) throw new Error("课次结束时间必须晚于开始时间");
      var session = {
        id: teacherStore.nextSessionId++,
        name: trim(body.name) || ("第 " + teacherStore.nextSessionId + " 次课"),
        startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString(),
        settled: false, settledAt: null, createdAt: new Date().toISOString()
      };
      teacherStore.sessions.push(session);
      Object.keys(teacherStore.members || {}).forEach(function (n) {
        teacherStore.members[n].signedIn = false;
        teacherStore.members[n].signedOut = false;
      });
      addAction("系统", "session_create", "创建课次", session.name + "（" + new Date(start).toLocaleString("zh-CN") + "）", 0);
      await publishMqtt();
      return { ok: true, session: session };
    }
    if (pathname === "/api/rebind/approve" || pathname === "/api/rebind/reject") {
      if (identity.role !== "teacher") throw new Error("仅教师可处理设备改绑");
      var rid = Number(body.id);
      var req = (teacherStore.rebindRequests || []).filter(function (r) {
        return Number(r.id) === rid && r.status === "pending";
      })[0];
      if (!req) throw new Error("改绑申请不存在或已处理");
      req.status = pathname === "/api/rebind/approve" ? "approved" : "rejected";
      req.resolvedAt = new Date().toISOString();
      if (req.status === "approved") {
        var oldBinding = teacherStore.bindings[req.studentId] || {};
        var revoked = Array.isArray(oldBinding.revokedDeviceIds) ? oldBinding.revokedDeviceIds.slice() : [];
        if (oldBinding.deviceId && oldBinding.deviceId !== req.deviceId && revoked.indexOf(oldBinding.deviceId) < 0) {
          revoked.push(oldBinding.deviceId);
        }
        teacherStore.bindings[req.studentId] = {
          studentId: req.studentId, name: req.name, deviceId: req.deviceId,
          revokedDeviceIds: revoked, updatedAt: new Date().toISOString()
        };
      }
      addAction("系统", "rebind", req.status === "approved" ? "批准设备改绑" : "拒绝设备改绑",
        req.name + "（" + req.studentId + "）", 0);
      await publishMqtt();
      return { ok: true };
    }
    if (pathname === "/api/settle") {
      if (identity.role !== "teacher") throw new Error("仅教师可结算课次");
      var settledNow = settleSessions(Date.now());
      if (settledNow) await publishMqtt();
      return { ok: true, changed: settledNow };
    }
    if (pathname === "/api/attendance/mark") {
      if (identity.role !== "teacher") throw new Error("仅教师可标记考勤");
      var markSession = body.sessionId ? (teacherStore.sessions || []).filter(function (x) {
        return String(x.id) === String(body.sessionId);
      })[0] : null;
      if (!markSession && !body.sessionId && !(teacherStore.sessions || []).length) {
        var markNow = Date.now();
        markSession = {
          id: teacherStore.nextSessionId++, name: "本次课堂",
          startAt: new Date(markNow - 60000).toISOString(),
          endAt: new Date(markNow + 45 * 60000).toISOString(),
          settled: false, settledAt: null, createdAt: new Date().toISOString()
        };
        teacherStore.sessions.push(markSession);
        addAction("系统", "session_create", "自动创建课次", "教师人工考勤时创建", 0);
      }
      if (!markSession) throw new Error("课次不存在");
      var markStudent = (teacherStore.roster || []).filter(function (x) {
        return String(x.studentId) === String(body.studentId) && x.name === body.name;
      })[0];
      if (!markStudent) throw new Error("学生不在当前名单中");
      var markStatus = trim(body.status);
      if (markStatus && !ATT_LABELS[markStatus]) throw new Error("不支持的考勤状态");
      var markRec = attendanceFor(markSession.id, markStudent.name);
      if (!markRec && !markStatus) throw new Error("请先点击一个考勤状态");
      if (!markRec) {
        markRec = {
          id: teacherStore.nextAttendanceId++, sessionId: markSession.id,
          studentId: markStudent.studentId || "", name: markStudent.name,
          status: markStatus, checkinAt: "", checkoutAt: "", manualCheckout: false, createdAt: new Date().toISOString()
        };
        teacherStore.attendance.push(markRec);
      } else if (markStatus) {
        markRec.status = markStatus;
      }
      markRec.manual = true;
      markRec.note = trim(body.note).slice(0, 200);
      if (markRec.status === "early" && !markRec.checkoutAt) markRec.checkoutAt = new Date().toISOString();
      var markTarget = attendancePoints(markRec.status);
      var markCurrent = sessionAttendancePoints(markStudent.name, markSession.id);
      var markDelta = markStatus ? Math.round((markTarget - markCurrent) * 100) / 100 : 0;
      var markDetail = markSession.name + " 人工标记为" + ATT_LABELS[markRec.status] + (markRec.note ? "；备注：" + markRec.note : "");
      addAction(markStudent.name, markDelta ? "attendance_manual" : "attendance_note",
        markDelta ? "人工考勤" : "考勤备注", markDetail, markDelta, markSession.id);
      await publishMqtt();
      return { ok: true, attendance: markRec };
    }
    if (pathname === "/api/import") {
      if (identity.role !== "teacher") throw new Error("仅教师可导入数据");
      var imported = normalizeTeacherState(body && body.data ? body.data : body);
      teacherStore = imported;
      addAction("系统", "import", "导入课堂数据", "从本地备份导入", 0);
      await publishMqtt();
      return { ok: true };
    }
    if (pathname === "/api/round/start") {
      if (identity.role !== "teacher") throw new Error("仅教师可发起弹幕问答");
      var active = (teacherStore.rounds || []).filter(function (r) {
        return r.id === teacherStore.activeRoundId;
      })[0];
      if (active) throw new Error("请先结束当前弹幕问答轮次");
      var kw = Array.isArray(body.keywords) ? body.keywords : String(body.keywords || "").split(/[,，\n]/);
      kw = kw.map(trim).filter(Boolean);
      if (!body.question || !trim(body.question)) throw new Error("请输入弹幕问答的问题");
      if (!kw.length) throw new Error("请至少填写一个参考关键词");
      var round = {
        id: teacherStore.nextRoundId++, question: trim(body.question),
        keywords: kw, percent: teacherStore.rules.danmakuPercent,
        points: teacherStore.rules.danmakuAward, status: "active",
        startedAt: new Date().toISOString(), endedAt: null,
        matches: [], awards: []
      };
      teacherStore.rounds.push(round);
      teacherStore.activeRoundId = round.id;
      addAction("系统", "round_start", "发起弹幕问答", round.question, 0);
      await publishMqtt();
      return { ok: true };
    }
    if (pathname === "/api/round/end") {
      if (identity.role !== "teacher") throw new Error("仅教师可结束弹幕问答");
      var r = (teacherStore.rounds || []).filter(function (x) {
        return x.id === teacherStore.activeRoundId;
      })[0];
      if (!r) throw new Error("当前没有进行中的弹幕问答");
      var ordered = (r.matches || []).slice().sort(function (a, b) {
        return String(a.at).localeCompare(String(b.at));
      });
      var awardCount = ordered.length ? Math.max(1, Math.ceil(ordered.length * Number(r.percent) / 100)) : 0;
      r.awards = [];
      for (var i = 0; i < awardCount; i++) {
        var mname = ordered[i].nickname;
        addAction(mname, "round_award", "弹幕问答前20%",
          "第 " + (i + 1) + " 名命中，按首次命中时间结算", r.points);
        r.awards.push({ nickname: mname, rank: i + 1, delta: r.points, at: ordered[i].at });
      }
      r.status = "ended";
      r.endedAt = new Date().toISOString();
      teacherStore.activeRoundId = null;
      addAction("系统", "round_end", "结束弹幕问答",
        "命中 " + ordered.length + " 人，前" + r.percent + "% 结算 " + awardCount + " 人", 0);
      await publishMqtt();
      return { ok: true, awardCount: awardCount };
    }
    if (pathname === "/api/rules") {
      if (identity.role !== "teacher") throw new Error("仅教师可修改积分规则");
      var nextRules = {
        version: String((parseInt(teacherStore.rules && teacherStore.rules.version, 10) || 1) + 1),
        signIn: Number(body.signIn),
        signOut: Number(body.signOut),
        answerCorrect: Number(body.answerCorrect),
        danmakuAward: Number(body.danmakuAward),
        danmakuPercent: Number(body.danmakuPercent),
        early: body.early == null ? Number(teacherStore.rules.early) : Number(body.early),
        leave: body.leave == null ? Number(teacherStore.rules.leave) : Number(body.leave),
        absence: body.absence == null ? Number(teacherStore.rules.absence) : Number(body.absence),
        latePair: body.latePair == null ? Number(teacherStore.rules.latePair) : Number(body.latePair)
      };
      [nextRules.signIn, nextRules.signOut, nextRules.answerCorrect, nextRules.danmakuAward,
        nextRules.early, nextRules.leave, nextRules.absence, nextRules.latePair].forEach(function (v) {
        if (!isFinite(v) || Math.abs(v) > 1000) throw new Error("积分值必须是 -1000 到 1000 的数字");
      });
      if (!isFinite(nextRules.danmakuPercent) || nextRules.danmakuPercent < 1 || nextRules.danmakuPercent > 100) {
        throw new Error("前百分比必须在 1 到 100 之间");
      }
      teacherStore.rules = nextRules;
      addAction("系统", "rules", "更新积分规则", "规则版本 v" + nextRules.version, 0);
      await publishMqtt();
      return { ok: true, rules: nextRules };
    }
    if (pathname === "/api/answer") {
      if (identity.role !== "student") throw new Error("仅学生可提交答案");
      if (!mqttConnected) throw new Error("MQTT 尚未连接");
      mqttClient.publish(mqttTopics.events, JSON.stringify(studentEvent(identity, {
        type: "answer", questionId: body.questionId, choice: body.choice,
        createdAt: new Date().toISOString()
      })), { qos: 1 });
      return { ok: true };
    }
    if (pathname === "/api/danmaku") {
      if (identity.role !== "student") throw new Error("仅学生可发送弹幕");
      if (!mqttConnected) throw new Error("MQTT 尚未连接");
      mqttClient.publish(mqttTopics.events, JSON.stringify(studentEvent(identity, {
        type: "danmaku", text: body.text, createdAt: new Date().toISOString()
      })), { qos: 1 });
      return { ok: true };
    }
    if (pathname === "/api/presence" || pathname === "/api/leave" ||
        pathname === "/api/checkin" || pathname === "/api/checkout") {
      if (identity.role !== "student") throw new Error("仅学生可执行该操作");
      if (!mqttConnected) throw new Error("MQTT 尚未连接");
      var type = pathname.slice("/api/".length);
      mqttClient.publish(mqttTopics.events, JSON.stringify(studentEvent(identity, {
        type: type, createdAt: new Date().toISOString()
      })), { qos: 1 });
      return { ok: true };
    }
    if (pathname === "/api/end" || pathname === "/api/reset") {
      throw new Error("MQTT 演示模式不支持该操作");
    }
    throw new Error("未知接口：" + pathname);
  }

  async function api(path, body) {
    if (!identity) throw new Error("请先进入课堂");
    if (isMqtt) return apiMqtt(path, body);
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
      throw new Error("当前后端模式不支持该操作");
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
    if (isMqtt) {
      url.searchParams.set("backend", "mqtt");
      if (mqttBroker !== "wss://broker.emqx.io:8084/mqtt") url.searchParams.set("broker", mqttBroker);
    }
    return url.toString();
  }

  /* 页面恢复 session 身份时，把同一个身份同步给 WorkBuddy 数据层。 */
  if (identity && !isLocal && !isMqtt && window.ClassFlowCloud) {
    try { window.ClassFlowCloud.setIdentity(identity.role, identity.room, identity.nickname); }
    catch (e) {}
  }

  window.ClassFlowLive = {
    config: { pollMs: 2000 },
    mode: isMqtt ? "mqtt" : (isLocal ? "local" : "workbuddy"),
    apiBase: localApiBase,
    mqttBroker: mqttBroker,
    esc: esc,
    api: api,
    timeText: timeText,
    roomFromQuery: roomFromQuery,
    byId: byId,
    setIdentity: setIdentity,
    getIdentity: getIdentity,
    clearIdentity: clearIdentity,
    getDeviceId: getDeviceId,
    rotateDeviceId: rotateDeviceId,
    checkTeacherCode: checkTeacherCode,
    studentUrl: studentUrl,
    parseOptions: parseOptions,
    computeStats: computeStats,
    effectiveDanmakuStats: effectiveDanmakuStats
  };
})();
