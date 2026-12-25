#!/usr/bin/env node
/* Textbook projector page: iframe textbook + live MQTT danmaku overlay. */
"use strict";

const { spawn } = require("node:child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const T_PORT = 9601;
const S_PORT = 9602;
const P_PORT = 9603;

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
  const room = "PROJECTOR-" + Date.now();
  const teacher = await openPage(T_PORT, "/tmp/cf-proj/teacher-" + Date.now(), BASE + "/teacher/?room=" + encodeURIComponent(room));
  const student = await openPage(S_PORT, "/tmp/cf-proj/student-" + Date.now(), BASE + "/student/?room=" + encodeURIComponent(room));
  const projector = await openPage(P_PORT, "/tmp/cf-proj/projector-" + Date.now(), BASE + "/projector/?room=" + encodeURIComponent(room));
  let passed = 0;
  function check(name, cond) { if (!cond) throw new Error(name); passed++; console.log("  PASS  " + name); }
  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('enterTeacher')"), 15000, "教师页");
    await teacher.evaluate("document.getElementById('loginRoom').value='" + room + "';" +
      "document.getElementById('teacherName').value='投影教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 15000, "教师进入");
    await waitFor(() => student.evaluate("!!document.getElementById('join')"), 15000, "学生页");
    await student.evaluate("document.getElementById('room').value='" + room + "';" +
      "document.getElementById('nickname').value='投影学生';" +
      "document.getElementById('join').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('onlineCount').textContent === '1'"), 30000, "学生上线");
    await waitFor(() => projector.evaluate("!!document.getElementById('bookFrame') && document.getElementById('conn').textContent === 'MQTT 已连接'"), 30000, "投影连接");
    check("投影页加载教材 iframe 并连接 MQTT", true);
    await waitFor(() => student.evaluate("!!document.getElementById('danmaku')"), 10000, "学生弹幕输入");
    await student.evaluate("document.getElementById('danmaku').value='投影弹幕测试';document.getElementById('send').click(); true");
    await waitFor(() => projector.evaluate("document.getElementById('dmLayer').textContent.indexOf('投影弹幕测试') >= 0"), 30000, "投影飘动弹幕");
    check("学生新弹幕飘到教材投影页", true);
  } finally {
    await teacher.close(); await student.close(); await projector.close();
  }
  console.log("\nClassFlow 教材投影弹幕测试：通过 " + passed + " 项\n");
}
main().catch((err) => { console.error("\nClassFlow 教材投影弹幕测试失败：" + err.message + "\n"); process.exit(1); });
