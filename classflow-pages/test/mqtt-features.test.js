#!/usr/bin/env node
/* MQTT feature test: presence/online, sign-in/out points, answer points, Q&A top 20%, colors. */
"use strict";

const { spawn } = require("node:child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const T_PORT = 9491;
const S1_PORT = 9492;
const S2_PORT = 9493;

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
  const room = "FEAT-" + Date.now();
  const teacher = await openPage(T_PORT, "/tmp/cf-mqtt-features/teacher-" + Date.now(), BASE + "/teacher/?room=" + encodeURIComponent(room));
  const s1 = await openPage(S1_PORT, "/tmp/cf-mqtt-features/s1-" + Date.now(), BASE + "/student/?room=" + encodeURIComponent(room));
  const s2 = await openPage(S2_PORT, "/tmp/cf-mqtt-features/s2-" + Date.now(), BASE + "/student/?room=" + encodeURIComponent(room));
  let passed = 0;
  function check(name, cond) {
    if (!cond) throw new Error(name);
    passed++;
    console.log("  PASS  " + name);
  }

  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('enterTeacher')"), 10000, "教师页");
    await teacher.evaluate("document.getElementById('loginRoom').value='" + room + "';" +
      "document.getElementById('teacherName').value='积分教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 10000, "教师进入");
    await teacher.evaluate("document.getElementById('quickSession').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('sessionMsg').textContent.indexOf('即时课次已创建') >= 0"), 15000, "创建即时课次");

    for (const [page, name] of [[s1, "学生甲"], [s2, "学生乙"]]) {
      await waitFor(() => page.evaluate("!!document.getElementById('nickname')"), 10000, name + "页");
      await page.evaluate("document.getElementById('room').value='" + room + "';" +
        "document.getElementById('nickname').value='" + name + "';" +
        "document.getElementById('join').click(); true");
    }
    await waitFor(() => teacher.evaluate("document.getElementById('onlineCount').textContent === '2'"), 30000, "在线人数 2");
    check("教师端实时显示在线人数 2", true);
    check("学生端显示公开规则", await s1.evaluate("document.getElementById('rulesBox').textContent.indexOf('签到') >= 0 && document.getElementById('rulesBox').textContent.indexOf('前') >= 0"));
    await waitFor(() => s1.evaluate("document.getElementById('sessionBox').textContent.indexOf('即时课次') >= 0"), 15000, "学生看到当前课次");

    await s1.evaluate("document.getElementById('signInBtn').click(); true");
    await waitFor(() => s1.evaluate("document.getElementById('myPoints').textContent === '0.5'"), 15000, "学生甲签到 0.5");
    await waitFor(() => teacher.evaluate("document.getElementById('leaderboardBox').textContent.indexOf('学生甲') >= 0"), 15000, "教师排行榜");
    check("签到 +0.5 且排行榜公开", true);

    // 教师发题
    await teacher.evaluate("document.getElementById('stem').value='积分测试题';" +
      "document.getElementById('optA').value='正确';" +
      "document.getElementById('optB').value='错误';" +
      "document.getElementById('optC').value='';" +
      "document.getElementById('optD').value='';" +
      "document.getElementById('answerIndex').value='0';" +
      "document.getElementById('publish').click(); true");
    await waitFor(() => s1.evaluate("document.getElementById('questionBox').textContent.indexOf('积分测试题') >= 0"), 20000, "学生甲看到题目");
    await waitFor(() => s1.evaluate("!!document.querySelector('[data-choice=\"0\"]')"), 10000, "学生甲选项");
    await s1.evaluate("document.querySelector('[data-choice=\"0\"]').click(); true");
    await waitFor(() => s1.evaluate("!!document.querySelector('[data-confirm-answer]')"), 10000, "确认按钮");
    await s1.evaluate("document.querySelector('[data-confirm-answer]').click(); true");
    await waitFor(() => s2.evaluate("!!document.querySelector('[data-choice=\"1\"]')"), 10000, "学生乙选项");
    await s2.evaluate("document.querySelector('[data-choice=\"1\"]').click(); true");
    await waitFor(() => s2.evaluate("!!document.querySelector('[data-confirm-answer]')"), 10000, "确认按钮2");
    await s2.evaluate("document.querySelector('[data-confirm-answer]').click(); true");
    await waitFor(() => s1.evaluate("document.getElementById('myPoints').textContent === '1.5'"), 15000, "学生甲答题 +1 后 1.5");
    check("正确答题 +1.0，错误不加分", await s2.evaluate("document.getElementById('myPoints').textContent === '0.0' || document.getElementById('myPoints').textContent === '0'") );

    // 弹幕问答：2 人命中，ceil(2*20%)=1，甲先命中应得 +1
    await teacher.evaluate("document.getElementById('roundQuestion').value='核心产出是什么';" +
      "document.getElementById('roundKeywords').value='需求规格说明书,需求分析';" +
      "document.getElementById('startRound').click(); true");
    await waitFor(() => s1.evaluate("document.getElementById('roundBox').textContent.indexOf('核心产出是什么') >= 0"), 15000, "学生看到问答");
    await s1.evaluate("document.getElementById('danmaku').value='需求分析的核心产出是需求规格说明书';" +
      "document.getElementById('send').click(); true");
    await sleep(1200);
    await s2.evaluate("document.getElementById('danmaku').value='需求规格说明书，来自需求分析';" +
      "document.getElementById('send').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('roundBox').textContent.indexOf('命中 2 人') >= 0"), 15000, "教师看到 2 人命中");
    check("弹幕按全部关键词命中", true);
    check("弹幕带颜色与命中标记", await teacher.evaluate("document.getElementById('danmakuBox').querySelector('.dm-dot') !== null && document.getElementById('danmakuBox').textContent.indexOf('问答命中') >= 0"));
    await waitFor(() => teacher.evaluate("!!document.querySelector('#danmakuStage .dm-bullet')"), 10000, "弹幕飘动层");
    check("新弹幕进入飘动层", true);
    await teacher.evaluate("window.confirm=()=>true; document.getElementById('endRound').click(); true");
    await waitFor(() => s1.evaluate("document.getElementById('myPoints').textContent === '2.5'"), 20000, "前20%结算给先命中的甲");
    check("前20%按首次命中时间结算", await s2.evaluate("document.getElementById('myPoints').textContent === '0.0' || document.getElementById('myPoints').textContent === '0'"));
    check("问答结果和流水公开", await teacher.evaluate("document.getElementById('ledgerBox').textContent.indexOf('弹幕问答前20%') >= 0") && await s1.evaluate("document.getElementById('ledgerBox').textContent.indexOf('弹幕问答前20%') >= 0"));

    // 签退：移出在线人数，+0.5
    await s1.evaluate("window.confirm=()=>true; document.getElementById('signOutBtn').click(); true");
    await waitFor(() => teacher.evaluate("document.getElementById('onlineCount').textContent === '1'"), 20000, "签退后在线人数 1");
    await waitFor(() => s1.evaluate("document.getElementById('myPoints').textContent === '3.0'"), 15000, "签退 +0.5");
    check("签退 +0.5 并移出在线人数", true);
    check("教师端仍显示完整流水与积分", await teacher.evaluate("document.getElementById('leaderboardBox').textContent.indexOf('学生甲') >= 0 && document.getElementById('onlineBox').textContent.indexOf('学生乙') >= 0 && document.getElementById('onlineBox').textContent.indexOf('学生甲') < 0"));

    console.log("\nClassFlow 实时在线与积分功能：通过 " + passed + " 项\n");
  } finally {
    await teacher.close();
    await s1.close();
    await s2.close();
  }
}

main().catch((err) => {
  console.error("\nClassFlow 实时在线与积分功能测试失败：" + err.message + "\n");
  process.exit(1);
});
