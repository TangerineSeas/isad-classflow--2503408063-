#!/usr/bin/env node
/* Teacher roster file upload: CSV with header and real .xlsx workbook. */
"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const XLSX = require("../../vendor/xlsx.full.min.js");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.CF_PAGES_BASE || "http://127.0.0.1:8770";
const T_PORT = 9551;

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
  const room = "UPLOAD-" + Date.now();
  const teacher = await openPage(T_PORT, "/tmp/cf-upload/teacher-" + Date.now(), BASE + "/teacher/?room=" + encodeURIComponent(room));
  let passed = 0;
  function check(name, cond) { if (!cond) throw new Error(name); passed++; console.log("  PASS  " + name); }
  try {
    await waitFor(() => teacher.evaluate("!!document.getElementById('enterTeacher')"), 10000, "教师页");
    await teacher.evaluate("document.getElementById('loginRoom').value='" + room + "';" +
      "document.getElementById('teacherName').value='上传教师';" +
      "document.getElementById('teacherCode').value='isad-teacher-2026';" +
      "document.getElementById('enterTeacher').click(); true");
    await waitFor(() => teacher.evaluate("!document.getElementById('teacherApp').hidden"), 10000, "教师进入");
    await teacher.evaluate("document.querySelector('[data-tab=\"course\"]').click(); true");
    check("教师端有名单文件上传控件", await teacher.evaluate("!!document.getElementById('rosterFile')"));
    // CSV：老师实际表格常见的 4 列（序号、学号、姓名、专业）
    await teacher.evaluate("(function(){" +
      "var text='序号,学号,姓名,专业,状态\\n1,S001,张三,信息资源管理,正常\\n2,S002,李四,图书馆学,请假';" +
      "var f=new File([text],'名单.csv',{type:'text/csv'});" +
      "var dt=new DataTransfer();dt.items.add(f);" +
      "var input=document.getElementById('rosterFile');input.files=dt.files;" +
      "input.dispatchEvent(new Event('change',{bubbles:true}));return true;})()");
    await waitFor(() => teacher.evaluate("document.getElementById('courseMsg').textContent.indexOf('已上传并保存名单') >= 0"), 20000, "CSV 名单上传");
    await waitFor(() => teacher.evaluate("document.getElementById('rosterText').value.indexOf('S001,张三') >= 0 && document.getElementById('rosterText').value.indexOf('S002,李四,请假') >= 0"), 10000, "CSV 名单内容");
    check("CSV 可上传并自动保存", true);

    // XLSX：真实工作簿文件（测试侧生成后以 base64 注入，页面会懒加载 SheetJS 并解析）
    const ws = XLSX.utils.aoa_to_sheet([["序号", "学号", "姓名", "专业"], [1, "S101", "王五", "档案学"], [2, "S102", "赵六", "信息管理"]]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "名单");
    const xlsxPath = "/tmp/classflow-roster-" + Date.now() + ".xlsx";
    const xlsxBuffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    fs.writeFileSync(xlsxPath, xlsxBuffer);
    const xlsxB64 = fs.readFileSync(xlsxPath).toString("base64");
    await teacher.evaluate("(function(){" +
      "var b64='" + xlsxB64 + "';" +
      "var bin=atob(b64),bytes=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);" +
      "var f=new File([bytes],'名单.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});" +
      "var dt=new DataTransfer();dt.items.add(f);" +
      "var input=document.getElementById('rosterFile');input.files=dt.files;" +
      "input.dispatchEvent(new Event('change',{bubbles:true}));return true;})()");
    await waitFor(() => teacher.evaluate("document.getElementById('courseMsg').textContent.indexOf('已上传并保存名单') >= 0 && document.getElementById('rosterText').value.indexOf('S101,王五') >= 0"), 20000, "XLSX 名单上传");
    check("XLSX 可上传并正确映射学号/姓名", await teacher.evaluate("document.getElementById('rosterText').value.indexOf('S102,赵六') >= 0"));
  } finally {
    await teacher.close();
  }
  console.log("\nClassFlow 教师端名单文件上传测试：通过 " + passed + " 项\n");
}
main().catch((err) => { console.error("\nClassFlow 教师端名单文件上传测试失败：" + err.message + "\n"); process.exit(1); });
