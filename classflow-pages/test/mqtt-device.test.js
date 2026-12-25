#!/usr/bin/env node
/* MQTT device-binding demo test: first device binds, new device requests teacher approval. */
"use strict";

const { spawn } = require("node:child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const T_PORT = 9531;
const S1_PORT = 9532;
const S2_PORT = 9533;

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
  const room = "DEVICE-" + Date.now();
  const teacher = await openPage(T_PORT, "/tmp/cf-device/teacher-" + Date.now(), BASE + "/teacher/?room=" + encodeURIComponent(room));
  const s1 = await openPage(S1_PORT, "/tmp/cf-device/s1-" + Date.now(), BASE + "/student/?room=" + encodeURIComponent(room));
  const s2 = await openPage(S2_PORT, "/tmp/cf-device/s2-" + Date.now(), BASE + "/student/?room=" + encodeURIComponent(room));
  let passed = 0;
  function check(name, cond) { if (!cond) throw new Error(name); passed++; console.log("  PASS  " + name); }
  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('enterTeacher')"), 10000, "教师页");
    await teacher.evaluate("document.getElementById('loginRoom').value='" + room + "';" +
      "document.getElementById('teacherName').value='绑定教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 10000, "教师进入");
    await teacher.evaluate("document.querySelector('[data-tab=\"course\"]').click(); true");
    await teacher.evaluate("document.getElementById('rosterText').value='S001,学生甲';" +
      "document.getElementById('saveRoster').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('courseMsg').textContent.indexOf('名单已保存') >= 0"), 15000, "保存名单");

    for (const page of [s1, s2]) {
      await waitFor(() => page.evaluate("!!document.getElementById('studentId')"), 10000, "学生页");
      await page.evaluate("document.getElementById('room').value='" + room + "';" +
        "document.getElementById('studentId').value='S001';" +
        "document.getElementById('nickname').value='学生甲';" +
        "document.getElementById('join').click(); true");
    }
    await waitFor(() => teacher.evaluate("document.getElementById('onlineCount').textContent === '1'"), 30000, "第一设备上线");
    check("首次设备自动绑定并上线", true);
    await waitFor(() => teacher.evaluate("document.getElementById('rebindBox').textContent.indexOf('学生甲') >= 0"), 20000, "新设备改绑申请");
    check("新设备生成教师改绑申请", true);
    await waitFor(() => s2.evaluate("document.getElementById('deviceBox').textContent.indexOf('等待教师批准') >= 0"), 20000, "新设备等待教师批准");
    check("新设备显示等待教师批准", true);

    // 关闭旧设备，避免旧设备继续心跳把绑定改回去
    await s1.close();
    await teacher.evaluate("document.querySelector('[data-rebind-approve]').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('onlineCount').textContent === '1'"), 30000, "批准后新设备上线");
    check("教师批准后新设备上线", true);
    await waitFor(() => s2.evaluate("document.getElementById('deviceBox').textContent.indexOf('设备已绑定') >= 0"), 30000, "新设备已绑定");
    check("新设备显示已绑定", true);
    await waitFor(() => teacher.evaluate("document.getElementById('rebindBox').textContent.indexOf('学生甲') < 0"), 15000, "申请已清空");
    check("改绑申请处理完毕", true);
  } finally {
    await teacher.close(); await s2.close();
  }
  console.log("\nClassFlow 名单/设备绑定演示测试：通过 " + passed + " 项\n");
}
main().catch((err) => { console.error("\nClassFlow 名单/设备绑定演示测试失败：" + err.message + "\n"); process.exit(1); });
