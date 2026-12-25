#!/usr/bin/env node
/* End-to-end UI test for the no-test-classroom MQTT fallback.
   Uses the public broker configured in runtime-config.js; no WorkBuddy, no local server. */
"use strict";

const { spawn } = require("node:child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PAGES_BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const T_PORT = 9481;
const S_PORT = 9482;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function waitFor(fn, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const v = await fn(); if (v) return v; } catch (e) {}
    await sleep(300);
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
  const room = "MQTT-" + Date.now();
  const teacher = await openPage(T_PORT, "/tmp/cf-mqtt-ui/teacher-" + Date.now(), PAGES_BASE + "/teacher/?room=" + encodeURIComponent(room));
  const student = await openPage(S_PORT, "/tmp/cf-mqtt-ui/student-" + Date.now(), PAGES_BASE + "/student/?room=" + encodeURIComponent(room));
  let passed = 0;
  function check(name, cond) {
    if (!cond) throw new Error(name);
    passed++;
    console.log("  PASS  " + name);
  }

  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('enterTeacher')"), 10000, "教师页");
    await teacher.evaluate("document.getElementById('loginRoom').value='" + room + "';" +
      "document.getElementById('teacherName').value='MQTT教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 10000, "教师进入教室");
    await waitFor(() => teacher.evaluate("document.getElementById('conn').textContent.indexOf('MQTT') >= 0 || document.getElementById('conn').textContent.indexOf('已连接') >= 0"), 30000, "教师 MQTT 连接");
    check("教师端显示 MQTT 后端", await teacher.evaluate("document.getElementById('backendSub').textContent.indexOf('MQTT') >= 0"));

    await teacher.evaluate("document.getElementById('stem').value='MQTT测试题';" +
      "document.getElementById('optA').value='甲';" +
      "document.getElementById('optB').value='乙';" +
      "document.getElementById('optC').value='';" +
      "document.getElementById('optD').value='';" +
      "document.getElementById('answerIndex').value='0';" +
      "document.getElementById('publish').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('questionBox').textContent.indexOf('MQTT测试题') >= 0"), 15000, "教师端题目");

    await waitFor(() => student.evaluate("!!document.getElementById('nickname')"), 10000, "学生页");
    await student.evaluate("document.getElementById('room').value='" + room + "';" +
      "document.getElementById('nickname').value='MQTT学生';" +
      "document.getElementById('join').click(); true");
    await waitFor(() => student.evaluate("document.getElementById('questionBox').textContent.indexOf('MQTT测试题') >= 0"), 20000, "学生端看到题目");
    await student.evaluate("document.querySelector('[data-choice=\"0\"]').click(); true");
    await waitFor(() => student.evaluate("!!document.querySelector('[data-confirm-answer]')"), 5000, "学生确认按钮");
    await student.evaluate("document.querySelector('[data-confirm-answer]').click(); true");
    await waitFor(() => student.evaluate("document.getElementById('answerMsg').textContent.indexOf('已提交答案') >= 0"), 10000, "学生确认提交");
    await waitFor(() => teacher.evaluate("document.getElementById('answersBox').textContent.indexOf('MQTT学生') >= 0"), 15000, "教师端看到学生答案");
    check("学生端通过 MQTT 看到题目并确认提交", true);
    check("教师端通过 MQTT 看到学生答案", true);

    console.log("\nClassFlow 独立页面 MQTT 演示后端：通过 " + passed + " 项（公共 broker，非真实 WorkBuddy）\n");
  } finally {
    await teacher.close();
    await student.close();
  }
}

main().catch((err) => {
  console.error("\nClassFlow 独立页面 MQTT 测试失败：" + err.message + "\n");
  process.exit(1);
});
