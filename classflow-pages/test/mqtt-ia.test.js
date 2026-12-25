#!/usr/bin/env node
/* UI information architecture: teacher order, student top sign-in, tabs and CSV/export controls. */
"use strict";

const { spawn } = require("node:child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const T_PORT = 9561;
const S_PORT = 9562;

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
  const room = "IA-" + Date.now();
  const teacher = await openPage(T_PORT, "/tmp/cf-ia/teacher-" + Date.now(), BASE + "/teacher/?room=" + encodeURIComponent(room));
  const s = await openPage(S_PORT, "/tmp/cf-ia/student-" + Date.now(), BASE + "/student/?room=" + encodeURIComponent(room));
  let passed = 0;
  function check(name, cond) { if (!cond) throw new Error(name); passed++; console.log("  PASS  " + name); }
  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('enterTeacher')"), 15000, "教师页");
    await teacher.evaluate("document.getElementById('loginRoom').value='" + room + "';" +
      "document.getElementById('teacherName').value='动线教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 15000, "教师进入");
    const tabs = await teacher.evaluate("Array.from(document.querySelectorAll('#teacherApp [data-tab]')).filter(function(b){return !b.hidden;}).map(function(b){var c=b.cloneNode(true);Array.from(c.querySelectorAll('.count-pill')).forEach(function(x){x.remove();});return c.textContent.trim();})");
    check("教师端动线顺序：开课/互动/弹幕/记录", tabs.join("/") === "开课/互动/弹幕/记录" || tabs.join("/") === "开课/互动/弹幕/记录");
    check("教师端默认停在开课页", await teacher.evaluate("!document.getElementById('coursePanel').hidden"));
    check("教师端有统计 CSV 和记录 CSV 按钮", await teacher.evaluate("!!document.getElementById('exportStatsCsv') && !!document.getElementById('exportLedgerCsv')"));
    check("教师端保留教材入口", await teacher.evaluate("!!document.querySelector('a[href*=\"html教材\"]')"));
    check("教师端有当前课堂的教材投影入口", await teacher.evaluate("(function(){var a=document.getElementById('projectorLink');return a && a.href.indexOf('room=')>=0;})()"));

    await teacher.evaluate("document.getElementById('quickSession').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('sessionMsg').textContent.indexOf('即时课次已创建') >= 0"), 15000, "创建课次");
    await waitFor(() => s.evaluate("!!document.getElementById('studentId')"), 15000, "学生页");
    await s.evaluate("document.getElementById('room').value='" + room + "';" +
      "document.getElementById('studentId').value='';" +
      "document.getElementById('nickname').value='不填学号学生';" +
      "document.getElementById('join').click(); true");
    await waitFor(() => s.evaluate("!document.getElementById('sessionBar').hidden && document.getElementById('signInBtn').getBoundingClientRect().height > 0"), 30000, "学生顶部签到条");
    check("学生端有课次时顶部直接出现签到按钮", true);
    await waitFor(() => s.evaluate("document.getElementById('deviceBox').textContent.indexOf('设备已绑定') >= 0"), 20000, "设备绑定");
    check("学生端不显示设备编号", await s.evaluate("document.getElementById('deviceBox').textContent.indexOf('dev-') < 0"));
    check("不填学号时不把姓名当学号显示", await s.evaluate("document.getElementById('deviceBox').textContent.indexOf('学号') < 0"));
    const studentTabs = await s.evaluate("Array.from(document.querySelectorAll('#studentTabs [data-tab]')).filter(function(b){return !b.hidden;}).map(function(b){var c=b.cloneNode(true);Array.from(c.querySelectorAll('.count-pill')).forEach(function(x){x.remove();});return c.textContent.trim();})");
    check("学生端标签：答题/弹幕/我的", studentTabs.join("/") === "答题/弹幕/我的");
    check("弹幕问答移到弹幕标签内", await s.evaluate("!!document.querySelector('[data-panel=\"dm\"] #roundBox')"));
    await s.evaluate("document.getElementById('signInBtn').click(); true");
    await waitFor(() => s.evaluate("document.getElementById('myPoints').textContent === '0.5'"), 20000, "顶部签到");
    check("顶部签到按钮可直接签到", true);
  } finally {
    await teacher.close(); await s.close();
  }
  console.log("\nClassFlow 课堂动线/交互结构测试：通过 " + passed + " 项\n");
}
main().catch((err) => { console.error("\nClassFlow 课堂动线/交互结构测试失败：" + err.message + "\n"); process.exit(1); });
