#!/usr/bin/env node
/* Student can sign in immediately; first sign-in auto-creates a default session. */
"use strict";

const { spawn } = require("node:child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const T_PORT = 9571;
const S_PORT = 9572;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function waitFor(fn, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const v = await fn(); if (v) return v; } catch (e) {}
    await sleep(250);
  }
  throw new Error("等待超时：" + label);
}
async function openPage(port, userDir, url) {
  const chrome = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-crash-reporter", "--disable-breakpad",
    "--hide-scrollbars", "--remote-debugging-port=" + port, "--user-data-dir=" + userDir, url
  ], { stdio: "ignore" });
  const target = await waitFor(async () => {
    const r = await fetch("http://127.0.0.1:" + port + "/json/list");
    const list = r.ok ? await r.json() : null;
    return list && list.find((t) => t.type === "page");
  }, 10000, "Chrome 调试页面");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error("CDP 失败")); });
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
      const id = ++seq; pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  async function evaluate(expression) {
    const res = await send("Runtime.evaluate", { expression, returnByValue: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || "页面脚本异常");
    return res.result ? res.result.value : undefined;
  }
  await send("Runtime.enable");
  return {
    evaluate,
    close: function () { try { ws.close(); } catch (e) {} try { chrome.kill("SIGTERM"); } catch (e) {} }
  };
}

async function main() {
  const room = "FIRST-" + Date.now();
  const teacher = await openPage(T_PORT, "/tmp/cf-first/teacher-" + Date.now(), BASE + "/teacher/?room=" + encodeURIComponent(room));
  const s = await openPage(S_PORT, "/tmp/cf-first/s-" + Date.now(), BASE + "/student/?room=" + encodeURIComponent(room));
  let passed = 0;
  function check(name, cond) { if (!cond) throw new Error(name); passed++; console.log("  PASS  " + name); }
  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('enterTeacher')"), 15000, "教师页");
    await teacher.evaluate("document.getElementById('loginRoom').value='" + room + "';" +
      "document.getElementById('teacherName').value='首签教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 15000, "教师进入");
    await waitFor(() => s.evaluate("!!document.getElementById('nickname')"), 15000, "学生页");
    await s.evaluate("document.getElementById('room').value='" + room + "';" +
      "document.getElementById('nickname').value='首签学生';" +
      "document.getElementById('join').click(); true");
    await waitFor(() => s.evaluate("!document.getElementById('sessionBar').hidden && !document.getElementById('signInBtn').disabled && document.getElementById('signInBtn').getBoundingClientRect().height > 0"), 30000, "进入即显示可签到");
    check("学生一进入就有可点的签到按钮", true);
    await waitFor(() => teacher.evaluate("document.getElementById('onlineCount').textContent === '1'"), 30000, "学生上线");
    await s.evaluate("document.getElementById('signInBtn').click(); true");
    await waitFor(() => s.evaluate("document.getElementById('myPoints').textContent === '0.5'"), 20000, "首次签到成功");
    check("教师未建课次时首次签到自动开始本次课堂", true);
    await waitFor(() => teacher.evaluate("document.getElementById('sessionsBox').textContent.indexOf('本次课堂') >= 0"), 20000, "教师看到自动课次");
    check("教师端出现自动创建的本次课堂", true);
    await waitFor(() => s.evaluate("document.getElementById('sessionBox').textContent.indexOf('本次课堂') >= 0"), 15000, "学生看到课次");
    check("签到后学生看到当前课次", true);
  } finally {
    await teacher.close(); await s.close();
  }
  console.log("\nClassFlow 首次进入立即签到测试：通过 " + passed + " 项\n");
}
main().catch((err) => { console.error("\nClassFlow 首次进入立即签到测试失败：" + err.message + "\n"); process.exit(1); });
