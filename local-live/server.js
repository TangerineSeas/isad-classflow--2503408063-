#!/usr/bin/env node
/*
 * ClassFlow 本地互动演示服务器
 * - Node.js 原生 http，无 npm 依赖
 * - 教师端发布题目，所有学生端轮询同一课堂状态
 * - 学生提交答案/弹幕，教师端轮询查看
 * - 数据只保存在内存，不连接 WorkBuddy / GitHub / 任何外部服务
 * - 仅用于本地课堂演示，不是正式生产架构
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");

const ROOT = __dirname;
const REPO_ROOT = path.resolve(__dirname, "..");
const DEFAULT_ROOM = "LOCAL01";
const HOST = process.env.HOST || "0.0.0.0";
const PORT = parseInt(process.env.PORT || "8787", 10);
const MAX_BODY = 128 * 1024;
const ONLINE_TTL_MS = 15 * 1000;

const rooms = new Map();

function nowIso() {
  return new Date().toISOString();
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function cleanText(value, max, label, allowEmpty) {
  const s = String(value == null ? "" : value).trim();
  if (!s && !allowEmpty) throw httpError(400, label + "不能为空");
  if (s.length > max) throw httpError(400, label + "不能超过 " + max + " 个字符");
  return s;
}

function normalizeRoom(raw, fallback) {
  const s = String(raw == null ? "" : raw).trim() || fallback || DEFAULT_ROOM;
  if (!/^[0-9A-Za-z_\-\u4e00-\u9fa5]{1,24}$/.test(s)) {
    throw httpError(400, "课堂号只能包含字母、数字、中文、下划线或短横线，最长 24 位");
  }
  return s;
}

function parseRole(raw) {
  const role = String(raw || "").trim();
  if (role !== "teacher" && role !== "student") throw httpError(400, "role 必须是 teacher 或 student");
  return role;
}

function getRoom(roomCode) {
  if (!rooms.has(roomCode)) {
    rooms.set(roomCode, {
      questions: [],
      answers: new Map(),
      danmaku: [],
      participants: new Map(),
      nextQuestionId: 1,
      nextDanmakuId: 1,
      activeQuestionId: null,
      endedAt: null
    });
  }
  return rooms.get(roomCode);
}

function activeQuestion(room) {
  if (!room.activeQuestionId) return null;
  return room.questions.find((q) => q.id === room.activeQuestionId) || null;
}

function answerKey(questionId, nickname) {
  return String(questionId) + "\u0000" + nickname;
}

function answersFor(room, questionId) {
  return Array.from(room.answers.values())
    .filter((a) => a.questionId === questionId)
    .sort((a, b) => a.updatedAt - b.updatedAt);
}

function teacherStats(room, question) {
  const answers = answersFor(room, question.id);
  const counts = question.options.map(() => 0);
  let invalid = 0;
  answers.forEach((a) => {
    if (Number.isInteger(a.choice) && a.choice >= 0 && a.choice < counts.length) counts[a.choice]++;
    else invalid++;
  });
  const total = answers.length;
  const valid = total - invalid;
  const correctCount = counts[question.answerIndex] || 0;
  return {
    total,
    valid,
    invalid,
    counts,
    correctCount,
    correctRate: valid ? (correctCount * 100) / valid : null,
    answers: answers.map((a) => ({
      nickname: a.nickname,
      choice: a.choice,
      updatedAt: a.updatedAt
    }))
  };
}

function buildSummary(room) {
  const questions = room.questions.map((q) => {
    const stats = teacherStats(room, q);
    return {
      id: q.id,
      stem: q.stem,
      options: q.options.slice(),
      answerIndex: q.answerIndex,
      createdAt: q.createdAt,
      stats
    };
  });
  const students = new Set();
  room.participants.forEach((_, name) => students.add(name));
  room.answers.forEach((a) => students.add(a.nickname));
  return {
    endedAt: room.endedAt,
    totalQuestions: questions.length,
    totalStudents: students.size,
    totalAnswers: questions.reduce((n, q) => n + q.stats.total, 0),
    totalDanmaku: room.danmaku.length,
    questions,
    danmaku: room.danmaku.map((d) => ({ ...d }))
  };
}

function stateFor(roomCode, role, nickname) {
  const room = getRoom(roomCode);
  const q = activeQuestion(room);
  const now = Date.now();
  const out = {
    ok: true,
    room: roomCode,
    role,
    now,
    ended: !!room.endedAt,
    endedAt: room.endedAt,
    question: null,
    danmaku: [],
    online: []
  };

  if (q && !room.endedAt) {
    if (role === "teacher") {
      out.question = {
        id: q.id, stem: q.stem, options: q.options.slice(),
        answerIndex: q.answerIndex, createdAt: q.createdAt
      };
      out.stats = teacherStats(room, q);
    } else {
      out.question = { id: q.id, stem: q.stem, options: q.options.slice(), createdAt: q.createdAt };
      const mine = nickname ? room.answers.get(answerKey(q.id, nickname)) : null;
      out.myAnswer = mine ? { choice: mine.choice, updatedAt: mine.updatedAt } : null;
    }
  }

  if (role === "teacher") {
    out.danmaku = room.danmaku.map((d) => ({ ...d }));
    out.summary = buildSummary(room);
    out.online = Array.from(room.participants.entries())
      .filter(([, t]) => now - t <= ONLINE_TTL_MS)
      .map(([name]) => name)
      .sort();
  } else {
    out.danmaku = room.danmaku.filter((d) => d.visible !== false).map((d) => ({ ...d }));
  }
  return out;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(httpError(413, "请求体过大"));
        req.destroy();
        return;
      }
      raw += chunk.toString("utf8");
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        const obj = JSON.parse(raw);
        if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("not object");
        resolve(obj);
      } catch (e) {
        reject(httpError(400, "请求体必须是 JSON 对象"));
      }
    });
    req.on("error", reject);
  });
}

function roomFromBody(body) {
  return normalizeRoom(body.room, DEFAULT_ROOM);
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;

  if (req.method === "GET" && pathname === "/api/health") {
    return sendJson(res, 200, { ok: true, time: Date.now() });
  }

  if (req.method === "GET" && pathname === "/api/info") {
    return sendJson(res, 200, {
      ok: true,
      defaultRoom: DEFAULT_ROOM,
      port: req.socket.localPort,
      addresses: lanAddresses(),
      data: "memory-only",
      mode: "local-demo"
    });
  }

  if (req.method === "GET" && pathname === "/api/state") {
    const room = normalizeRoom(url.searchParams.get("room"), DEFAULT_ROOM);
    const role = parseRole(url.searchParams.get("role"));
    const nickname = cleanText(url.searchParams.get("nickname"), 20, "昵称", true);
    if (role === "student" && !nickname) throw httpError(400, "学生端需要昵称");
    const r = getRoom(room);
    if (role === "student") r.participants.set(nickname, Date.now());
    return sendJson(res, 200, stateFor(room, role, nickname));
  }

  if (req.method !== "POST") throw httpError(405, "不支持的请求方法");
  const body = await readJson(req);

  if (pathname === "/api/publish") {
    const roomCode = roomFromBody(body);
    const room = getRoom(roomCode);
    if (room.endedAt) throw httpError(400, "课堂已结束，请先清空或重新开始");
    const stem = cleanText(body.stem, 300, "题干");
    if (!Array.isArray(body.options)) throw httpError(400, "options 必须是数组");
    const options = body.options.map((o) => cleanText(o, 120, "选项"));
    if (options.length < 2 || options.length > 4) throw httpError(400, "选项数量必须是 2–4 个");
    const answerIndex = parseInt(body.answerIndex, 10);
    if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex >= options.length) {
      throw httpError(400, "正确答案下标必须在选项范围内");
    }
    const q = {
      id: room.nextQuestionId++,
      stem,
      options,
      answerIndex,
      createdAt: nowIso()
    };
    room.questions.push(q);
    room.activeQuestionId = q.id;
    return sendJson(res, 200, { ok: true, questionId: q.id, state: stateFor(roomCode, "teacher", "") });
  }

  if (pathname === "/api/withdraw") {
    const roomCode = roomFromBody(body);
    const room = getRoom(roomCode);
    if (room.endedAt) throw httpError(400, "课堂已结束");
    room.activeQuestionId = null;
    return sendJson(res, 200, { ok: true, state: stateFor(roomCode, "teacher", "") });
  }

  if (pathname === "/api/answer") {
    const roomCode = roomFromBody(body);
    const room = getRoom(roomCode);
    if (room.endedAt) throw httpError(400, "课堂已结束，无法提交答案");
    const q = activeQuestion(room);
    if (!q) throw httpError(400, "当前没有已发布题目");
    const questionId = parseInt(body.questionId, 10);
    if (questionId !== q.id) throw httpError(400, "题目已撤回或已更新，请刷新");
    const nickname = cleanText(body.nickname, 20, "昵称");
    const choice = parseInt(body.choice, 10);
    if (!Number.isInteger(choice) || choice < 0 || choice >= q.options.length) {
      throw httpError(400, "选项无效");
    }
    room.answers.set(answerKey(q.id, nickname), {
      questionId: q.id, nickname, choice, updatedAt: Date.now()
    });
    return sendJson(res, 200, { ok: true, state: stateFor(roomCode, "student", nickname) });
  }

  if (pathname === "/api/danmaku") {
    const roomCode = roomFromBody(body);
    const room = getRoom(roomCode);
    if (room.endedAt) throw httpError(400, "课堂已结束，无法发送弹幕");
    const nickname = cleanText(body.nickname, 20, "昵称");
    const text = cleanText(body.text, 200, "弹幕");
    const d = { id: room.nextDanmakuId++, nickname, text, visible: true, createdAt: nowIso() };
    room.danmaku.push(d);
    return sendJson(res, 200, { ok: true, danmaku: d });
  }

  if (pathname === "/api/danmaku/hide") {
    const roomCode = roomFromBody(body);
    const room = getRoom(roomCode);
    const id = parseInt(body.id, 10);
    const d = room.danmaku.find((x) => x.id === id);
    if (!d) throw httpError(404, "弹幕不存在");
    d.visible = false;
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === "/api/end") {
    const roomCode = roomFromBody(body);
    const room = getRoom(roomCode);
    if (!room.endedAt) room.endedAt = nowIso();
    room.activeQuestionId = null;
    return sendJson(res, 200, { ok: true, state: stateFor(roomCode, "teacher", "") });
  }

  if (pathname === "/api/reset") {
    const roomCode = roomFromBody(body);
    rooms.delete(roomCode);
    return sendJson(res, 200, { ok: true });
  }

  throw httpError(404, "接口不存在");
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function sendStatic(req, res, url) {
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch (e) { pathname = url.pathname; }
  if (pathname === "/") pathname = "/index.html";
  if (pathname === "/teacher" || pathname === "/teacher/") pathname = "/teacher.html";
  if (pathname === "/student" || pathname === "/student/") pathname = "/student.html";
  const rel = pathname.replace(/^\/+/, "");
  if (!rel || rel.includes("..") || rel.includes("\\")) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }
  // 本地演示页（/teacher.html、/student.html、/）来自 local-live；
  // 主站点（/html教材/、/pages/、/vendor/、/local-live/*.js|css、根 JS/CSS）来自仓库根。
  var base = ROOT;
  var repoPrefixes = ["/html教材/", "/pages/", "/vendor/", "/local-live/"];
  var repoFiles = ["/classflow.js", "/classflow-cloud.js", "/app.js", "/style.css", "/archive-core.js", "/选课名单.json", "/index.html"];
  if (repoPrefixes.some((p) => pathname.startsWith(p)) || repoFiles.indexOf(pathname) >= 0) {
    base = REPO_ROOT;
  }
  const file = path.resolve(base, rel);
  if (!file.startsWith(base + path.sep) && file !== base && !file.startsWith(REPO_ROOT + path.sep)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }
  let stat;
  try { stat = fs.statSync(file); } catch (e) { stat = null; }
  if (!stat || !stat.isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  fs.createReadStream(file).pipe(res);
}

function lanAddresses() {
  const out = [];
  const interfaces = os.networkInterfaces();
  Object.keys(interfaces).forEach((name) => {
    (interfaces[name] || []).forEach((addr) => {
      if (addr && addr.family === "IPv4" && !addr.internal) out.push(addr.address);
    });
  });
  return Array.from(new Set(out));
}

function createLocalLiveServer() {
  return http.createServer((req, res) => {
    // 本地上课/隧道演示时，GitHub Pages 的独立 teacher/student 页面需要跨源调用 API。
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Bypass-Tunnel-Reminder");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    let url;
    try { url = new URL(req.url, "http://localhost"); } catch (e) {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bad request");
      return;
    }
    if (url.pathname.startsWith("/api/")) {
      handleApi(req, res, url).catch((err) => {
        if (!res.headersSent) {
          sendJson(res, err.status || 500, { ok: false, error: err.message || "服务器错误" });
        } else {
          try { res.end(); } catch (e) {}
        }
        if (!err.status || err.status >= 500) console.error("[api]", err);
      });
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method Not Allowed");
      return;
    }
    sendStatic(req, res, url);
  });
}

function resetAllRooms() {
  rooms.clear();
}

if (require.main === module) {
  const server = createLocalLiveServer();
  server.listen(PORT, HOST, () => {
    const port = server.address().port;
    const ips = lanAddresses();
    console.log("\nClassFlow 本地互动服务器已启动");
    console.log("数据：仅内存，不连接 WorkBuddy / GitHub");
    console.log("本机教师端： http://localhost:" + port + "/teacher.html?room=" + DEFAULT_ROOM);
    console.log("本机学生端： http://localhost:" + port + "/student.html?room=" + DEFAULT_ROOM);
    console.log("原主站点（本地模式）： http://localhost:" + port + "/html教材/index.html?live=local&room=" + DEFAULT_ROOM);
    ips.forEach((ip) => {
      console.log("局域网教师端：http://" + ip + ":" + port + "/teacher.html?room=" + DEFAULT_ROOM);
      console.log("局域网学生端：http://" + ip + ":" + port + "/student.html?room=" + DEFAULT_ROOM);
      console.log("局域网原主站点（本地模式）：http://" + ip + ":" + port + "/html教材/index.html?live=local&room=" + DEFAULT_ROOM);
    });
    console.log("\n学生设备需和这台电脑在同一 Wi-Fi/局域网；若打不开，检查防火墙/AP 隔离。Ctrl+C 停止。\n");
  });
  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error("端口 " + PORT + " 已被占用，请用 PORT=8788 node local-live/server.js 启动。");
    } else {
      console.error(err.message);
    }
    process.exit(1);
  });
}

module.exports = { createLocalLiveServer, resetAllRooms, DEFAULT_ROOM };
