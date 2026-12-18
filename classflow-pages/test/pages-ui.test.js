#!/usr/bin/env node
/* Browser UI smoke test for the WorkBuddy teacher/student pages.
   The real cloud script is blocked; a local mock ClassFlowCloud is injected.
   This verifies page wiring, NOT real WorkBuddy Cloud communication. */
"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const T_PORT = 9461;
const S_PORT = 9462;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function waitFor(fn, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const v = await fn(); if (v) return v; } catch (e) {}
    await sleep(150);
  }
  throw new Error("等待超时：" + label);
}

function mockCloudSource(initialQuestions) {
  return `(function () {
    var db = {
      identity: null,
      questions: ${JSON.stringify(initialQuestions || [])},
      answers: [], danmaku: [],
      nextQ: 2, nextA: 1, nextD: 1
    };
    function now() { return new Date().toISOString(); }
    function room() { return db.identity && db.identity.room; }
    window.ClassFlowCloud = {
      setIdentity: function (role, roomName, nickname) { db.identity = { role: role, room: roomName, nickname: nickname }; },
      getIdentity: function () { return db.identity; },
      clearIdentity: function () { db.identity = null; },
      checkTeacherCode: function (code) { return code === "isad-teacher-2026"; },
      publishQuestion: function (q) {
        var row = { id: db.nextQ++, room: room(), stem: q.stem, options: JSON.stringify(q.options), published: true, answer_index: q.answer_index, created_at: now() };
        db.questions.push(row);
        return Promise.resolve([row]);
      },
      fetchQuestions: function (sinceId) {
        return Promise.resolve(db.questions.filter(function (q) {
          return q.room === room() && q.published && q.id > (sinceId || 0);
        }).map(function (q) {
          return { id: q.id, room: q.room, stem: q.stem, options: q.options, published: true, created_at: q.created_at };
        }));
      },
      fetchQuestionsForArchive: function () {
        return Promise.resolve(db.questions.filter(function (q) { return q.room === room(); }));
      },
      withdrawQuestion: function (id) {
        db.questions.forEach(function (q) { if (q.id === id) q.published = false; });
        return Promise.resolve([]);
      },
      submitAnswer: function (questionId, choice) {
        var row = { id: db.nextA++, question_id: questionId, room: room(), display_name: db.identity.nickname, choice: choice, created_at: now() };
        db.answers.push(row);
        return Promise.resolve([row]);
      },
      fetchAnswers: function (questionId) {
        return Promise.resolve(db.answers.filter(function (a) { return a.room === room() && a.question_id === questionId; }));
      },
      fetchAnswerKey: function (questionId) {
        var q = db.questions.filter(function (x) { return x.id === questionId; })[0];
        return Promise.resolve(q ? [{ id: q.id, answer_index: q.answer_index }] : []);
      },
      sendDanmaku: function (text) {
        var row = { id: db.nextD++, room: room(), content: text, nickname: db.identity.nickname, visible: true, created_at: now() };
        db.danmaku.push(row);
        return Promise.resolve([row]);
      },
      fetchDanmaku: function () { return Promise.resolve(db.danmaku.filter(function (d) { return d.room === room(); })); },
      hideDanmaku: function (id) {
        db.danmaku.forEach(function (d) { if (d.id === id) d.visible = false; });
        return Promise.resolve([]);
      }
    };
  })();`;
}

async function openPage(port, userDir, url, mockSource) {
  const chrome = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu",
    "--disable-crash-reporter", "--disable-breakpad",
    "--hide-scrollbars",
    "--remote-debugging-port=" + port,
    "--user-data-dir=" + userDir,
    "about:blank"
  ], { stdio: "ignore" });

  const target = await waitFor(async () => {
    const r = await fetch("http://127.0.0.1:" + port + "/json/list");
    const list = r.ok ? await r.json() : null;
    return list && list.find((t) => t.type === "page");
  }, 10000, "Chrome 调试页面");

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error("CDP WebSocket 连接失败"));
  });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
    }
  };
  function send(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  async function evaluate(expression) {
    const res = await send("Runtime.evaluate", { expression, returnByValue: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || "页面脚本异常");
    return res.result ? res.result.value : undefined;
  }
  async function close() {
    try { ws.close(); } catch (e) {}
    try { chrome.kill("SIGTERM"); } catch (e) {}
  }

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: mockSource });
  await send("Network.setBlockedURLs", { urls: ["*classflow-cloud.js*"] });
  await send("Page.navigate", { url });
  return { evaluate, close, send };
}

async function main() {
  fs.mkdirSync("/tmp/cf-cloud-pages-ui", { recursive: true });
  const teacher = await openPage(T_PORT, "/tmp/cf-cloud-pages-ui/teacher-" + Date.now(),
    BASE + "/teacher/?backend=workbuddy", mockCloudSource([]));
  const student = await openPage(S_PORT, "/tmp/cf-cloud-pages-ui/student-" + Date.now(),
    BASE + "/student/?backend=workbuddy", mockCloudSource([{
      id: 1, room: "MOCKCLASS", stem: "学生端模拟测试题",
      options: JSON.stringify(["选项甲", "选项乙"]), published: true,
      answer_index: 0, created_at: new Date().toISOString()
    }]));

  let passed = 0;
  function check(name, cond, detail) {
    if (!cond) throw new Error(name + (detail ? "：" + detail : ""));
    passed++;
    console.log("  PASS  " + name);
  }

  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('loginRoom')"), 8000, "教师页加载");
    await teacher.evaluate("document.getElementById('loginRoom').value='MOCKCLASS';" +
      "document.getElementById('teacherName').value='模拟教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 8000, "教师进入课堂");
    await teacher.evaluate("document.getElementById('stem').value='教师端模拟测试题';" +
      "document.getElementById('optA').value='选项甲';" +
      "document.getElementById('optB').value='选项乙';" +
      "document.getElementById('optC').value='';" +
      "document.getElementById('optD').value='';" +
      "document.getElementById('answerIndex').value='0';" +
      "document.getElementById('publish').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('questionBox').textContent.indexOf('教师端模拟测试题') >= 0"), 10000, "教师端题目显示");
    check("教师端登录并发布题目", true);
    check("学生端链接指向 /student/", await teacher.evaluate("document.getElementById('links').textContent.indexOf('/student/') >= 0"));

    await waitFor(() => student.evaluate("!!document.getElementById('nickname')"), 8000, "学生页加载");
    await student.evaluate("document.getElementById('room').value='MOCKCLASS';" +
      "document.getElementById('nickname').value='模拟学生';" +
      "document.getElementById('join').click(); true");
    await waitFor(() => student.evaluate("document.getElementById('questionBox').textContent.indexOf('学生端模拟测试题') >= 0"), 10000, "学生端看到题目");
    check("学生端加入并看到题目", true);
    await student.evaluate("document.querySelector('[data-choice=\"0\"]').click(); true");
    await waitFor(() => student.evaluate("!!document.querySelector('[data-confirm-answer]')"), 5000, "学生确认按钮");
    await student.evaluate("document.querySelector('[data-confirm-answer]').click(); true");
    await waitFor(() => student.evaluate("document.getElementById('answerMsg').textContent.indexOf('已提交答案') >= 0"), 8000, "学生确认提交");
    check("学生先选择再确认提交", true);

    console.log("\nClassFlow 独立页面 UI mock 测试：通过 " + passed + " 项（非真实 WorkBuddy）\n");
  } finally {
    await teacher.close();
    await student.close();
  }
}

main().catch((err) => {
  console.error("\nClassFlow 独立页面 UI mock 测试失败：" + err.message + "\n");
  process.exit(1);
});
