#!/usr/bin/env node
/* Student-side device rebind button + teacher approval. */
"use strict";

const { spawn } = require("node:child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const T_PORT = 9581;
const S_PORT = 9582;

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
  const room = "REBINDUI-" + Date.now();
  const teacher = await openPage(T_PORT, "/tmp/cf-rebindui/teacher-" + Date.now(), BASE + "/teacher/?room=" + encodeURIComponent(room));
  const s = await openPage(S_PORT, "/tmp/cf-rebindui/s-" + Date.now(), BASE + "/student/?room=" + encodeURIComponent(room));
  let passed = 0;
  function check(name, cond) { if (!cond) throw new Error(name); passed++; console.log("  PASS  " + name); }
  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('enterTeacher')"), 15000, "教师页");
    await teacher.evaluate("document.getElementById('loginRoom').value='" + room + "';" +
      "document.getElementById('teacherName').value='换绑教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 15000, "教师进入");
    await waitFor(() => s.evaluate("!!document.getElementById('studentId')"), 15000, "学生页");
    await s.evaluate("document.getElementById('room').value='" + room + "';" +
      "document.getElementById('studentId').value='S001';" +
      "document.getElementById('nickname').value='换绑学生';" +
      "document.getElementById('join').click(); true");
    await waitFor(() => s.evaluate("!document.getElementById('rebindBtn').hidden"), 30000, "学生看到换设备按钮");
    check("学生端“我的”出现更换设备按钮", true);
    await s.evaluate("window.confirm=()=>true; document.getElementById('rebindBtn').click(); true");
    await waitFor(() => s.evaluate("document.getElementById('deviceBox').textContent.indexOf('等待教师批准') >= 0"), 20000, "学生等待批准");
    check("学生点击后显示等待教师批准", true);
    await waitFor(() => teacher.evaluate("document.getElementById('rebindBox').textContent.indexOf('换绑学生') >= 0"), 30000, "教师看到申请");
    check("教师端看到学生改绑申请", true);
    await teacher.evaluate("document.querySelector('[data-rebind-approve]').click(); true");
    await waitFor(() => s.evaluate("document.getElementById('deviceBox').textContent.indexOf('设备已绑定') >= 0"), 30000, "批准后学生已绑定");
    check("教师批准后学生端恢复已绑定", true);
  } finally {
    await teacher.close(); await s.close();
  }
  console.log("\nClassFlow 学生端换绑入口测试：通过 " + passed + " 项\n");
}
main().catch((err) => { console.error("\nClassFlow 学生端换绑入口测试失败：" + err.message + "\n"); process.exit(1); });
