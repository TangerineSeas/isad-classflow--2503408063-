#!/usr/bin/env node
/* MQTT attendance windows: late check-in and early check-out. */
"use strict";

const { spawn } = require("node:child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const T_PORT = 9541;
const S_PORT = 9542;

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
  const room = "ATTEND-" + Date.now();
  const teacher = await openPage(T_PORT, "/tmp/cf-attend/teacher-" + Date.now(), BASE + "/teacher/?room=" + encodeURIComponent(room));
  const s = await openPage(S_PORT, "/tmp/cf-attend/s-" + Date.now(), BASE + "/student/?room=" + encodeURIComponent(room));
  let passed = 0;
  function check(name, cond) { if (!cond) throw new Error(name); passed++; console.log("  PASS  " + name); }
  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('enterTeacher')"), 10000, "教师页");
    await teacher.evaluate("document.getElementById('loginRoom').value='" + room + "';" +
      "document.getElementById('teacherName').value='时间教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 10000, "教师进入");
    await teacher.evaluate("document.querySelector('[data-tab=\"course\"]').click(); true");
    await teacher.evaluate("document.getElementById('rosterText').value='S001,学生甲';" +
      "document.getElementById('saveRoster').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('courseMsg').textContent.indexOf('名单已保存') >= 0"), 15000, "保存名单");
    await waitFor(() => s.evaluate("!!document.getElementById('studentId')"), 10000, "学生页");
    await s.evaluate("document.getElementById('room').value='" + room + "';" +
      "document.getElementById('studentId').value='S001';" +
      "document.getElementById('nickname').value='学生甲';" +
      "document.getElementById('join').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('onlineCount').textContent === '1'"), 30000, "学生上线");

    // 已开始 10 分钟：签到迟到；距离结束还有 15 分钟：签退属于早退
    await teacher.evaluate("(function(){" +
      "function p(n){return (n<10?'0':'')+n;}" +
      "function f(d){return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes());}" +
      "document.getElementById('sessionName').value='迟到早退课次';" +
      "document.getElementById('sessionStart').value=f(new Date(Date.now()-10*60000));" +
      "document.getElementById('sessionEnd').value=f(new Date(Date.now()+15*60000));" +
      "document.getElementById('createSession').click();return true;})()");
    await waitFor(() => s.evaluate("document.getElementById('sessionBox').textContent.indexOf('迟到早退课次') >= 0"), 20000, "课次显示");
    await s.evaluate("document.getElementById('signInBtn').click(); true");
    await waitFor(() => s.evaluate("document.getElementById('myPoints').textContent === '0.5'"), 20000, "迟到签到 +0.5");
    check("迟到签到按规则加分", true);
    check("考勤状态记录为迟到", await s.evaluate("document.getElementById('myAttendanceBox').textContent.indexOf('迟到') >= 0"));
    await s.evaluate("window.confirm=()=>true; document.getElementById('signOutBtn').click(); true");
    await waitFor(() => s.evaluate("document.getElementById('myPoints').textContent === '0.0'"), 20000, "早退扣 0.5");
    check("提前签退按早退规则扣分", true);
    check("考勤状态记录为早退", await s.evaluate("document.getElementById('myAttendanceBox').textContent.indexOf('早退') >= 0"));
  } finally {
    await teacher.close(); await s.close();
  }
  console.log("\nClassFlow 迟到/早退时间窗测试：通过 " + passed + " 项\n");
}
main().catch((err) => { console.error("\nClassFlow 迟到/早退时间窗测试失败：" + err.message + "\n"); process.exit(1); });
