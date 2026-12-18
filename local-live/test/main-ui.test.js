#!/usr/bin/env node
/* Main-site integration UI test: html教材/index.html?live=local with local adapter */
"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_LOCAL_BASE || "http://127.0.0.1:8787";
const T_PORT = 9451;
const S_PORT = 9452;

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
  fs.mkdirSync("/tmp/cf-local-live-main-ui", { recursive: true });
  const room = "MAIN-" + Date.now();
  const suffix = "?live=local&room=" + encodeURIComponent(room);
  const url = BASE + "/html%E6%95%99%E6%9D%90/index.html" + suffix;
  const teacher = await openPage(T_PORT, "/tmp/cf-local-live-main-ui/teacher-" + Date.now(), url);
  const student = await openPage(S_PORT, "/tmp/cf-local-live-main-ui/student-" + Date.now(), url);
  let passed = 0;
  function check(name, cond, detail) {
    if (!cond) throw new Error(name + (detail ? "：" + detail : ""));
    passed++;
    console.log("  PASS  " + name);
  }

  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('cfToggle')"), 15000, "教师主站 ClassFlow 加载");
    await waitFor(() => student.evaluate("!!document.getElementById('cfToggle')"), 15000, "学生主站 ClassFlow 加载");

    // 教师进入本地课堂
    await teacher.evaluate("document.getElementById('cfToggle').click(); true");
    await waitFor(() => teacher.evaluate("!!document.querySelector('[data-cf=\"live\"]')"), 5000, "教师互动入口");
    await teacher.evaluate("document.querySelector('[data-cf=\"live\"]').click(); true");
    await waitFor(() => teacher.evaluate("!!document.getElementById('cfLiveRole')"), 5000, "教师身份弹窗");
    await teacher.evaluate("document.getElementById('cfLiveRole').value='teacher';" +
      "document.getElementById('cfLiveRoom').value='" + room + "';" +
      "document.getElementById('cfLiveName').value='主站教师';" +
      "document.getElementById('cfTeacherCode').value='isad-teacher-2026';" +
      "document.querySelector('[data-cf-modal=\"liveEnter\"]').click(); true");
    await waitFor(() => teacher.evaluate("!!document.getElementById('cfQStem')"), 8000, "教师端面板");

    // 学生进入同一本地课堂
    await student.evaluate("document.getElementById('cfToggle').click(); true");
    await waitFor(() => student.evaluate("!!document.querySelector('[data-cf=\"live\"]')"), 5000, "学生互动入口");
    await student.evaluate("document.querySelector('[data-cf=\"live\"]').click(); true");
    await waitFor(() => student.evaluate("!!document.getElementById('cfLiveRole')"), 5000, "学生身份弹窗");
    await student.evaluate("document.getElementById('cfLiveRole').value='student';" +
      "document.getElementById('cfLiveRoom').value='" + room + "';" +
      "document.getElementById('cfLiveName').value='主站学生';" +
      "document.querySelector('[data-cf-modal=\"liveEnter\"]').click(); true");
    await waitFor(() => student.evaluate("!!document.getElementById('cfLiveQuestion')"), 8000, "学生端面板");

    // 教师发题
    await teacher.evaluate("document.getElementById('cfQStem').value='主站本地模式测试题';" +
      "document.getElementById('cfQOpts').value='选项一\\n选项二';" +
      "document.getElementById('cfQAnswer').value='0';" +
      "document.querySelector('[data-cf-modal=\"livePublish\"]').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('cfLiveQuestionList').textContent.indexOf('主站本地模式测试题') >= 0"), 8000, "教师端显示已发布题目");
    await waitFor(() => student.evaluate("document.getElementById('cfLiveQuestion').textContent.indexOf('主站本地模式测试题') >= 0"), 10000, "学生端看到教师题目");

    // 学生发弹幕
    await student.evaluate("document.getElementById('cfLiveDmText').value='主站本地模式弹幕';" +
      "document.querySelector('[data-cf-modal=\"liveSend\"]').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('cfLiveDmList').textContent.indexOf('主站本地模式弹幕') >= 0"), 10000, "教师端看到学生弹幕");

    // 学生答题
    await student.evaluate("document.querySelector('[data-answer]').click(); true");
    await waitFor(() => student.evaluate("!!document.querySelector('[data-answer-confirm]')"), 5000, "学生出现确认按钮");
    await student.evaluate("document.querySelector('[data-answer-confirm]').click(); true");
    await sleep(1200);
    await teacher.evaluate("document.querySelector('[data-stats]').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('cfModal') && !document.getElementById('cfModal').hidden && document.getElementById('cfModal').textContent.indexOf('正确率') >= 0"), 10000, "教师端答题统计");
    await waitFor(() => teacher.evaluate("document.getElementById('cfModal').textContent.indexOf('100.0%') >= 0"), 5000, "教师端正确率 100.0%");

    // 关闭统计，重新打开教师面板，结束课堂
    await teacher.evaluate("document.querySelector('#cfModal [data-cf-modal=\"close\"]').click(); true");
    await waitFor(() => teacher.evaluate("!!document.getElementById('cfToggle')"), 5000, "教师主页面");
    await teacher.evaluate("document.querySelector('[data-cf=\"live\"]').click(); true");
    await waitFor(() => teacher.evaluate("!!document.querySelector('[data-cf-modal=\"endClass\"]')"), 8000, "教师结束课堂按钮");
    await teacher.evaluate("window.confirm=()=>true; document.querySelector('[data-cf-modal=\"endClass\"]').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('cfModal') && document.getElementById('cfModal').textContent.indexOf('课堂汇总') >= 0"), 8000, "教师端课堂汇总");
    await waitFor(() => student.evaluate("document.getElementById('cfLiveQuestion').textContent.indexOf('课堂已结束') >= 0"), 10000, "学生端显示课堂结束");

    check("主站本地模式：教师发题 → 学生端看到", true);
    check("主站本地模式：学生发弹幕 → 教师端看到", true);
    check("主站本地模式：学生答题 → 教师端统计", true);
    check("主站本地模式：教师结束课堂 → 教师汇总、学生端结束", true);
    console.log("\n主站本地模式浏览器测试：通过 " + passed + " 项\n");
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
  console.error("\n主站本地模式浏览器测试失败：" + err.message + "\n");
  process.exit(1);
});
