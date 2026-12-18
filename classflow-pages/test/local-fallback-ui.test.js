#!/usr/bin/env node
/* UI test for the no-WorkBuddy fallback: teacher/student pages (static 8770)
   calling the local-live server on 8787 through ?backend=local&api=... */
"use strict";

const { spawn } = require("node:child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PAGES_BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const API_BASE = process.env.CF_LOCAL_API || "http://127.0.0.1:8787";
const T_PORT = 9471;
const S_PORT = 9472;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function waitFor(fn, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const v = await fn(); if (v) return v; } catch (e) {}
    await sleep(200);
  }
  throw new Error("等待超时：" + label);
}

async function openPage(port, userDir, url) {
  const chrome = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu",
    "--disable-crash-reporter", "--disable-breakpad",
    "--hide-scrollbars",
    "--remote-debugging-port=" + port,
    "--user-data-dir=" + userDir,
    url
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
  await send("Runtime.enable");
  return { evaluate, close };
}

async function main() {
  const room = "FALLBACK";
  const query = "?backend=local&api=" + encodeURIComponent(API_BASE) + "&room=" + room;
  const teacher = await openPage(T_PORT, "/tmp/cf-local-fallback/teacher-" + Date.now(), PAGES_BASE + "/teacher/" + query);
  const student = await openPage(S_PORT, "/tmp/cf-local-fallback/student-" + Date.now(), PAGES_BASE + "/student/" + query);
  let passed = 0;
  function check(name, cond) {
    if (!cond) throw new Error(name);
    passed++;
    console.log("  PASS  " + name);
  }

  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('enterTeacher')"), 8000, "教师页");
    await teacher.evaluate("document.getElementById('loginRoom').value='" + room + "';" +
      "document.getElementById('teacherName').value='回退教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 8000, "教师进入本地回退");
    await teacher.evaluate("document.getElementById('stem').value='本地回退测试题';" +
      "document.getElementById('optA').value='选项一';" +
      "document.getElementById('optB').value='选项二';" +
      "document.getElementById('optC').value='';" +
      "document.getElementById('optD').value='';" +
      "document.getElementById('answerIndex').value='0';" +
      "document.getElementById('publish').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('questionBox').textContent.indexOf('本地回退测试题') >= 0"), 8000, "教师端看到本地回退题目");
    check("教师端使用本地演示后端发题", true);
    check("教师端学生链接携带 backend=local", await teacher.evaluate("document.getElementById('links').textContent.indexOf('backend=local') >= 0"));
    check("教师端页面标识本地后端", await teacher.evaluate("document.getElementById('backendSub').textContent.indexOf('本地演示后端') >= 0"));

    await waitFor(() => student.evaluate("!!document.getElementById('nickname')"), 8000, "学生页");
    await student.evaluate("document.getElementById('room').value='" + room + "';" +
      "document.getElementById('nickname').value='回退学生';" +
      "document.getElementById('join').click(); true");
    await waitFor(() => student.evaluate("document.getElementById('questionBox').textContent.indexOf('本地回退测试题') >= 0"), 10000, "学生看到本地回退题目");
    await student.evaluate("document.querySelector('[data-choice=\"0\"]').click(); true");
    await waitFor(() => student.evaluate("!!document.querySelector('[data-confirm-answer]')"), 5000, "学生确认按钮");
    await student.evaluate("document.querySelector('[data-confirm-answer]').click(); true");
    await waitFor(() => student.evaluate("document.getElementById('answerMsg').textContent.indexOf('已提交答案') >= 0"), 8000, "学生确认提交");
    await waitFor(() => teacher.evaluate("document.getElementById('answersBox').textContent.indexOf('回退学生') >= 0"), 8000, "教师端看到回退学生答案");
    check("学生端看到题目并确认提交", true);

    console.log("\nClassFlow 独立页面本地回退 UI 测试：通过 " + passed + " 项（不连接 WorkBuddy）\n");
  } finally {
    await teacher.close();
    await student.close();
    try {
      await fetch(API_BASE + "/api/reset", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ room })
      });
    } catch (e) {}
  }
}

main().catch((err) => {
  console.error("\nClassFlow 独立页面本地回退 UI 测试失败：" + err.message + "\n");
  process.exit(1);
});
