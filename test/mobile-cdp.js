#!/usr/bin/env node
/**
 * 375×667 真实视口测试（Chrome DevTools Protocol）
 *
 * 背景：headless Chrome 的 --window-size 有最小 500px 限制，直接传 375 会得到
 * window.innerWidth=500 的缩放结果。本脚本通过 Emulation.setDeviceMetricsOverride
 * 强制 375×667 CSS 视口，再读取页面标题与按钮尺寸。
 *
 * 用法：
 *   python3 -m http.server 8765          # 先起站点
 *   node test/mobile-cdp.js
 *   node test/mobile-cdp.js --url http://127.0.0.1:8765/test/demo/08-移动端375.html
 *
 * 前置：本机安装 Google Chrome；可用 CHROME 环境变量指定路径。
 * 输出：05-实施成果/screenshots/TC-13-375px移动端.png
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const URL = process.env.CF_URL || "http://127.0.0.1:8765/test/demo/08-移动端375.html";
const SHOT = process.env.CF_SHOT || path.join(__dirname, "..", "05-实施成果", "screenshots", "TC-13-375px移动端.png");
const PORT = parseInt(process.env.CF_CDP_PORT || "9333", 10);
const WIDTH = 375, HEIGHT = 667;

function sleep(ms){ return new Promise((r) => setTimeout(r, ms)); }

async function waitFor(fn, timeoutMs, label){
  const start = Date.now();
  while(Date.now() - start < timeoutMs){
    try { const v = await fn(); if(v) return v; } catch(e){}
    await sleep(200);
  }
  throw new Error("等待超时：" + label);
}

async function main(){
  if(!fs.existsSync(CHROME)) throw new Error("找不到 Chrome：" + CHROME);
  const userDir = "/tmp/cf-cdp-" + Date.now();
  const chrome = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu",
    "--disable-crash-reporter", "--disable-breakpad",
    "--hide-scrollbars",
    "--remote-debugging-port=" + PORT,
    "--user-data-dir=" + userDir,
    "about:blank"
  ], { stdio: "ignore" });

  let ws;
  try {
    const version = await waitFor(async () => {
      const r = await fetch("http://127.0.0.1:" + PORT + "/json/version");
      return r.ok ? r.json() : null;
    }, 10000, "Chrome 调试端口");
    void version;

    const targets = await waitFor(async () => {
      const r = await fetch("http://127.0.0.1:" + PORT + "/json/list");
      return r.ok ? r.json() : null;
    }, 5000, "页面 target");
    const page = targets.find((t) => t.type === "page");
    if(!page) throw new Error("没有 page target");

    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error("CDP WebSocket 连接失败"));
    });

    let seq = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch(e){ return; }
      if(msg.id && pending.has(msg.id)){
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if(msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      }
    };
    function send(method, params){
      return new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params: params || {} }));
      });
    }

    await send("Page.enable");
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", {
      width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: true
    });
    await send("Page.navigate", { url: URL });
    await sleep(2500);

    let measured = null;
    await waitFor(async () => {
      const r = await send("Runtime.evaluate", {
        expression: "JSON.stringify({title:document.title,iw:window.innerWidth,sw:document.documentElement.scrollWidth})",
        returnByValue: true
      });
      const v = JSON.parse(r.result.value);
      if(/^(OK|FAIL)/.test(v.title)){ measured = v; return true; }
      return false;
    }, 12000, "页面自动测试标题");

    const detail = await send("Runtime.evaluate", {
      expression: `(function(){
        var btns = Array.prototype.slice.call(document.querySelectorAll("#cfModal button"))
          .filter(function(b){ return b.offsetParent !== null; });
        var min = btns.reduce(function(m,b){ return Math.min(m, b.getBoundingClientRect().height); }, 999);
        return JSON.stringify({min:min, count:btns.length});
      })()`,
      returnByValue: true
    });
    const size = JSON.parse(detail.result.value);

    const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.mkdirSync(path.dirname(SHOT), { recursive: true });
    fs.writeFileSync(SHOT, Buffer.from(shot.data, "base64"));

    console.log("\n375×667 真实视口测试");
    console.log("  URL    ：" + URL);
    console.log("  视口   ：innerWidth=" + measured.iw + "，scrollWidth=" + measured.sw);
    console.log("  按钮   ：可见 " + size.count + " 个，最小高度 " + size.min.toFixed(1) + "px");
    console.log("  页面   ：" + measured.title);
    console.log("  截图   ：" + path.relative(process.cwd(), SHOT));
    console.log("  结果   ：" + (measured.title.indexOf("OK") === 0 && size.min >= 40 && measured.sw <= measured.iw + 1 ? "PASS" : "FAIL") + "\n");

    if(measured.title.indexOf("OK") !== 0 || size.min < 40 || measured.sw > measured.iw + 1){
      process.exitCode = 1;
    }
  } finally {
    if(ws) try { ws.close(); } catch(e){}
    chrome.kill("SIGTERM");
  }
}

main().catch((e) => { console.error("\n移动端测试失败：" + e.message + "\n"); process.exit(1); });
