#!/usr/bin/env node
/* Browser UI smoke test for local-live: teacher publishes, student sees/answers, teacher sees danmaku */
"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_LOCAL_BASE || "http://127.0.0.1:8787";
const T_PORT = 9441;
const S_PORT = 9442;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function waitFor(fn, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {}
    await sleep(150);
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

  const targets = await waitFor(async () => {
    const r = await fetch("http://127.0.0.1:" + port + "/json/list");
    const list = r.ok ? await r.json() : null;
    return list && list.find((t) => t.type === "page");
  }, 10000, "Chrome 调试页面");

  const ws = new WebSocket(targets.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error("CDP WebSocket 连接失败"));
  });

  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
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
  return { chrome, ws, send, evaluate, close };
}

async function main() {
  fs.mkdirSync("/tmp/cf-local-live-ui", { recursive: true });
  const room = "UITEST-" + Date.now();
  const teacher = await openPage(T_PORT, "/tmp/cf-local-live-ui/teacher-" + Date.now(), BASE + "/teacher.html?room=" + encodeURIComponent(room));
  const student = await openPage(S_PORT, "/tmp/cf-local-live-ui/student-" + Date.now(), BASE + "/student.html?room=" + encodeURIComponent(room));
  let passed = 0;
  function check(name, cond, detail) {
    if (!cond) throw new Error(name + (detail ? "：" + detail : ""));
    passed++;
    console.log("  PASS  " + name);
  }

  try {
    await waitFor(() => student.evaluate("!!document.getElementById('nickname')"), 6000, "学生页加载");
    await student.evaluate("document.getElementById('nickname').value='学生UI'; document.getElementById('join').click(); true");
    await waitFor(() => student.evaluate("document.getElementById('conn').textContent.indexOf('已连接') >= 0"), 6000, "学生加入课堂");

    await teacher.evaluate("document.getElementById('stem').value='UI 自动化测试题';" +
      "document.getElementById('optA').value='选项一';" +
      "document.getElementById('optB').value='选项二';" +
      "document.getElementById('optC').value='';" +
      "document.getElementById('optD').value='';" +
      "document.getElementById('answerIndex').value='0';" +
      "document.getElementById('publish').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('publishMsg').textContent.indexOf('已发布') >= 0"), 6000, "教师发布");
    await waitFor(() => student.evaluate("document.getElementById('questionBox').textContent.indexOf('UI 自动化测试题') >= 0"), 8000, "学生看到教师题目");

    await student.evaluate("document.querySelector('[data-choice=\"0\"]').click(); true");
    await waitFor(() => student.evaluate("!!document.querySelector('[data-confirm-answer]')"), 4000, "学生出现确认按钮");
    await student.evaluate("document.querySelector('[data-confirm-answer]').click(); true");
    await waitFor(() => student.evaluate("document.getElementById('answerMsg').textContent.indexOf('已提交答案') >= 0"), 6000, "学生确认提交答案");
    await waitFor(() => teacher.evaluate("document.getElementById('questionBox').textContent.indexOf('学生UI') >= 0"), 8000, "教师看到学生答案");

    await student.evaluate("document.getElementById('danmaku').value='UI 自动化弹幕'; document.getElementById('send').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('danmakuBox').textContent.indexOf('UI 自动化弹幕') >= 0"), 8000, "教师看到学生弹幕");

    await teacher.evaluate("window.confirm=()=>true; document.getElementById('endClass').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('summaryCard').hidden && document.getElementById('summaryBox').textContent.indexOf('题目 #') >= 0"), 8000, "教师端课堂汇总");
    await waitFor(() => student.evaluate("document.getElementById('questionBox').textContent.indexOf('课堂已结束') >= 0"), 8000, "学生端显示课堂结束");

    check("教师发题 → 学生端看到", true);
    check("学生答题 → 教师端看到学生答案", true);
    check("学生弹幕 → 教师端看到弹幕", true);
    check("教师结束课堂 → 教师端汇总、学生端结束", true);
    console.log("\n本地互动浏览器测试：通过 " + passed + " 项\n");
  } finally {
    await teacher.close();
    await student.close();
    try {
      await fetch(BASE + "/api/reset", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ room })
      });
    } catch (e) {}
  }
}

main().catch((err) => {
  console.error("\n本地互动浏览器测试失败：" + err.message + "\n");
  process.exit(1);
});
