#!/usr/bin/env node
/* MQTT core-imitation test: editable point rules + teacher effective-danmaku statistics. */
"use strict";

const { spawn } = require("node:child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const T_PORT = 9501;
const S1_PORT = 9502;
const S2_PORT = 9503;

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
  const room = "RULES-" + Date.now();
  const teacher = await openPage(T_PORT, "/tmp/cf-rules/teacher-" + Date.now(), BASE + "/teacher/?room=" + encodeURIComponent(room));
  const s1 = await openPage(S1_PORT, "/tmp/cf-rules/s1-" + Date.now(), BASE + "/student/?room=" + encodeURIComponent(room));
  const s2 = await openPage(S2_PORT, "/tmp/cf-rules/s2-" + Date.now(), BASE + "/student/?room=" + encodeURIComponent(room));
  let passed = 0;
  function check(name, cond) { if (!cond) throw new Error(name); passed++; console.log("  PASS  " + name); }
  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('enterTeacher')"), 10000, "教师页");
    await teacher.evaluate("document.getElementById('loginRoom').value='" + room + "';" +
      "document.getElementById('teacherName').value='规则教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 10000, "教师进入");
    await teacher.evaluate("document.getElementById('quickSession').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('sessionMsg').textContent.indexOf('即时课次已创建') >= 0"), 15000, "创建即时课次");
    check("教师端显示积分标签页", await teacher.evaluate("!document.getElementById('pointsTab').hidden"));
    await teacher.evaluate("document.querySelector('[data-tab=\"points\"]').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('pointsPanel').hidden"), 5000, "积分面板");
    await teacher.evaluate("document.getElementById('ruleSignIn').value='1';" +
      "document.getElementById('ruleSignOut').value='1.5';" +
      "document.getElementById('ruleAnswerCorrect').value='2';" +
      "document.getElementById('ruleDanmakuAward').value='2';" +
      "document.getElementById('ruleDanmakuPercent').value='50';" +
      "document.getElementById('saveRules').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('rulesMsg').textContent.indexOf('规则已保存') >= 0"), 15000, "规则保存");
    await waitFor(() => teacher.evaluate("document.getElementById('ruleVersion').textContent === 'v2'"), 10000, "规则版本 2");
    check("规则可编辑并公开版本", true);

    for (const [page, name] of [[s1, "学生甲"], [s2, "学生乙"]]) {
      await waitFor(() => page.evaluate("!!document.getElementById('nickname')"), 10000, name + "页");
      await page.evaluate("document.getElementById('room').value='" + room + "';" +
        "document.getElementById('nickname').value='" + name + "';" +
        "document.getElementById('join').click(); true");
    }
    await s1.evaluate("document.querySelector('[data-tab=\"points\"]').click(); true");
    await waitFor(() => s1.evaluate("document.getElementById('rulesBox').textContent.indexOf('签到：+1') >= 0 && document.getElementById('rulesBox').textContent.indexOf('前') >= 0"), 20000, "学生看到新规则");
    check("学生端同步公开积分规则", true);
    await waitFor(() => s1.evaluate("document.getElementById('sessionBox').textContent.indexOf('即时课次') >= 0"), 15000, "学生看到当前课次");
    await s1.evaluate("document.getElementById('signInBtn').click(); true");
    await waitFor(() => s1.evaluate("document.getElementById('myPoints').textContent === '1.0'"), 15000, "按新规则签到 1.0");
    check("修改后的规则对之后行为生效", true);

    // 两位学生发送相同弹幕，验证老师规则：5 分钟内至少 2 名不同学生同内容 -> 各 +1 有效弹幕
    await teacher.evaluate("document.getElementById('dmStatM').value='5';document.getElementById('dmStatN').value='2';true");
    for (const [page, name] of [[s1, "学生甲"], [s2, "学生乙"]]) {
      await page.evaluate("document.getElementById('danmaku').value='同样的弹幕内容';" +
        "document.getElementById('send').click(); true");
    }
    await waitFor(() => teacher.evaluate("document.getElementById('dmStatsBox').textContent.indexOf('学生甲') >= 0 && document.getElementById('dmStatsBox').textContent.indexOf('学生乙') >= 0"), 20000, "有效弹幕统计");
    check("老师规则的有效弹幕统计（同内容不同学生达标）", await teacher.evaluate("document.getElementById('dmStatsBox').textContent.indexOf('有效 1') >= 0"));
    await teacher.evaluate("document.querySelector('[data-tab=\"dm\"]').click(); true");
    check("教师端弹幕标签页可切换", await teacher.evaluate("!document.querySelector('[data-panel=\"dm\"]').hidden"));
  } finally {
    await teacher.close(); await s1.close(); await s2.close();
  }
  console.log("\nClassFlow 规则配置/有效弹幕统计测试：通过 " + passed + " 项\n");
}
main().catch((err) => { console.error("\nClassFlow 规则配置/有效弹幕统计测试失败：" + err.message + "\n"); process.exit(1); });
