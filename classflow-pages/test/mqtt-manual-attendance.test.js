#!/usr/bin/env node
/* Teacher manual attendance buttons and note. */
"use strict";

const { spawn } = require("node:child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const T_PORT = 9591;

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
  const room = "MARK-" + Date.now();
  const teacher = await openPage(T_PORT, "/tmp/cf-mark/teacher-" + Date.now(), BASE + "/teacher/?room=" + encodeURIComponent(room));
  let passed = 0;
  function check(name, cond) { if (!cond) throw new Error(name); passed++; console.log("  PASS  " + name); }
  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('enterTeacher')"), 15000, "教师页");
    await teacher.evaluate("document.getElementById('loginRoom').value='" + room + "';" +
      "document.getElementById('teacherName').value='考勤教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 15000, "教师进入");
    await teacher.evaluate("document.querySelector('[data-tab=\"course\"]').click(); true");
    await teacher.evaluate("document.getElementById('rosterText').value='S001,学生甲';document.getElementById('saveRoster').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('courseMsg').textContent.indexOf('名单已保存') >= 0"), 15000, "保存名单");
    await waitFor(() => teacher.evaluate("!!document.querySelector('[data-att-status=\"absent\"]')"), 15000, "考勤按钮");
    check("导入名单后有出勤/迟到/早退/请假/病假/缺勤按钮", await teacher.evaluate("!!document.querySelector('[data-att-status=\"present\"]') && !!document.querySelector('[data-att-status=\"sick\"]') && !!document.querySelector('[data-att-status=\"absent\"]')"));
    await teacher.evaluate("document.querySelector('[data-att-status=\"absent\"]').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('attendanceBox').textContent.indexOf('缺勤') >= 0"), 15000, "标记缺勤");
    check("人工标记缺勤生效", true);
    await teacher.evaluate("document.querySelector('[data-att-status=\"sick\"]').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('attendanceBox').textContent.indexOf('病假') >= 0"), 15000, "标记病假");
    check("人工标记病假生效", true);
    await waitFor(() => teacher.evaluate("(function(){try{var d=JSON.parse(localStorage.getItem('classflow_pages_teacher_backup_v1:" + room + "'));var m=d.members&&d.members['学生甲'];return m&&Number(m.points)===0.5;}catch(e){return false}})()"), 20000, "人工考勤积分调整");
    check("人工考勤积分按规则调整", true);
    await waitFor(() => teacher.evaluate("!!document.querySelector('[data-att-note-save]:not([disabled])')"), 15000, "备注按钮可用");
    await teacher.evaluate("var i=document.querySelector('[data-att-note]');i.value='家长已说明';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-att-note-save]').click(); true");
    await waitFor(() => teacher.evaluate("(function(){try{var d=JSON.parse(localStorage.getItem('classflow_pages_teacher_backup_v1:" + room + "'));return (d.attendance||[]).some(function(a){return a.note==='家长已说明';});}catch(e){return false}})()"), 20000, "保存备注");
    check("考勤备注可保存", true);
  } finally {
    await teacher.close();
  }
  console.log("\nClassFlow 人工考勤按钮/备注测试：通过 " + passed + " 项\n");
}
main().catch((err) => { console.error("\nClassFlow 人工考勤按钮/备注测试失败：" + err.message + "\n"); process.exit(1); });
