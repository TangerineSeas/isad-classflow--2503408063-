#!/usr/bin/env node
/* MQTT course test: roster, session attendance, settlement, local backup. */
"use strict";

const { spawn } = require("node:child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const T_PORT = 9521;
const S1_PORT = 9522;
const S2_PORT = 9523;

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
  const room = "COURSE-" + Date.now();
  const teacher = await openPage(T_PORT, "/tmp/cf-course/teacher-" + Date.now(), BASE + "/teacher/?room=" + encodeURIComponent(room));
  const s1 = await openPage(S1_PORT, "/tmp/cf-course/s1-" + Date.now(), BASE + "/student/?room=" + encodeURIComponent(room));
  const s2 = await openPage(S2_PORT, "/tmp/cf-course/s2-" + Date.now(), BASE + "/student/?room=" + encodeURIComponent(room));
  let passed = 0;
  function check(name, cond) { if (!cond) throw new Error(name); passed++; console.log("  PASS  " + name); }
  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('enterTeacher')"), 10000, "教师页");
    await teacher.evaluate("document.getElementById('loginRoom').value='" + room + "';" +
      "document.getElementById('teacherName').value='考勤教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 10000, "教师进入");
    check("教师端显示课程标签页", await teacher.evaluate("!document.getElementById('courseTab').hidden"));
    await teacher.evaluate("document.querySelector('[data-tab=\"course\"]').click(); true");
    await teacher.evaluate("document.getElementById('rosterText').value='S001,学生甲\\nS002,学生乙,请假';" +
      "document.getElementById('saveRoster').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('courseMsg').textContent.indexOf('名单已保存') >= 0"), 15000, "保存名单");
    check("学号名单可保存", true);

    for (const [page, sid, name] of [[s1, "S001", "学生甲"], [s2, "S002", "学生乙"]]) {
      await waitFor(() => page.evaluate("!!document.getElementById('studentId')"), 10000, name + "页");
      await page.evaluate("document.getElementById('room').value='" + room + "';" +
        "document.getElementById('studentId').value='" + sid + "';" +
        "document.getElementById('nickname').value='" + name + "';" +
        "document.getElementById('join').click(); true");
    }
    await waitFor(() => teacher.evaluate("document.getElementById('onlineCount').textContent === '2'"), 30000, "名单学生上线");
    check("名单模式学生可在线", true);

    // 创建已结束的课次：学生甲缺勤 -1；学生乙名单请假 +0.5
    await teacher.evaluate("(function(){" +
      "function p(n){return (n<10?'0':'')+n;}" +
      "function f(d){return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes());}" +
      "document.getElementById('sessionName').value='历史课次';" +
      "document.getElementById('sessionStart').value=f(new Date(Date.now()-15*60000));" +
      "document.getElementById('sessionEnd').value=f(new Date(Date.now()-10*60000));" +
      "document.getElementById('createSession').click();return true;})()");
    await waitFor(() => teacher.evaluate("document.getElementById('attendanceBox').textContent.indexOf('缺勤') >= 0 && document.getElementById('attendanceBox').textContent.indexOf('请假') >= 0"), 30000, "缺勤/请假结算");
    check("课次自动结算：缺勤与名单请假", true);
    await waitFor(() => s1.evaluate("document.getElementById('myPoints').textContent === '-1.0'"), 20000, "甲缺勤 -1.0");
    await waitFor(() => s2.evaluate("document.getElementById('myPoints').textContent === '0.5'"), 20000, "乙请假 +0.5");
    check("缺勤/请假积分写入", true);

    // 即时课次：学生甲正常签到、签退
    await teacher.evaluate("document.getElementById('quickSession').click(); true");
    await waitFor(() => s1.evaluate("document.getElementById('sessionBox').textContent.indexOf('即时课次') >= 0"), 20000, "即时课次");
    await s1.evaluate("document.getElementById('signInBtn').click(); true");
    await waitFor(() => s1.evaluate("document.getElementById('myPoints').textContent === '-0.5'"), 20000, "甲签到 +0.5");
    check("课次时间窗内可签到", true);
    await s1.evaluate("window.confirm=()=>true; document.getElementById('signOutBtn').click(); true");
    await waitFor(() => s1.evaluate("document.getElementById('myPoints').textContent === '0.0'"), 20000, "甲签退 +0.5");
    check("正常签退 +0.5", true);
    await waitFor(() => teacher.evaluate("document.getElementById('onlineCount').textContent === '1'"), 20000, "签退移出在线");
    check("签退移出在线人数", true);

    // 本地持久化
    const backup = await teacher.evaluate("localStorage.getItem('classflow_pages_teacher_backup_v1:" + room + "')");
    check("教师浏览器保存本地备份", !!backup && backup.indexOf("S001") >= 0 && backup.indexOf("即时课次") >= 0);
  } finally {
    await teacher.close(); await s1.close(); await s2.close();
  }
  console.log("\nClassFlow 课次/名单/考勤/本地持久化测试：通过 " + passed + " 项\n");
}
main().catch((err) => { console.error("\nClassFlow 课次/名单/考勤/本地持久化测试失败：" + err.message + "\n"); process.exit(1); });
