/* ===========================================================
   ClassFlow · 《信息系统分析与设计》课堂悬浮条
   功能：名单导入 / 考勤状态标记 / 选课名单.json 生成 · 弹幕 · 练习入口
   依赖：无（原生 JS）；样式见 style.css 末尾 ClassFlow 段
   =========================================================== */
(function(){
  "use strict";

  /* 当前脚本地址：用于按需加载同目录的 archive-core.js（A5） */
  var SELF_SRC = (document.currentScript && document.currentScript.src) || "";
  var STORE_KEY  = "isad_classflow_roster_v1";
  var SESSION_KEY = "isad_classflow_prompted_v1";
  var ROSTER_URL = "../%E9%80%89%E8%AF%BE%E5%90%8D%E5%8D%95.json";
  var REPO_FILE = "选课名单.json";
  var XLSX_LIB = "../vendor/xlsx.full.min.js";
  var DB_NAME = "isad-classflow";
  /* 学生仓库：替换为 <GitHub账号>/isad-classflow-<学号>；未替换时上传被禁用，绝不写课程生产仓库 */
  var GH_REPO = "TangerineSeas/isad-classflow--2503408063-";
  var GH_API = "https://api.github.com/repos/" + GH_REPO;
  var GH_BRANCH = "main";
  var GH_TOKEN_KEY = "isad_classflow_github_token_v1";
  var STATUS = ["正常", "请假", "缺勤", "迟到", "早退", "其他"];
  var STATUS_CODE = {"正常":"normal", "请假":"leave", "缺勤":"absent", "迟到":"late", "早退":"early", "其他":"other"};
  var SEEDS = [
    "欢迎来到《信息系统分析与设计》课堂",
    "ClassFlow 弹幕已开启，请文明发言",
    "有疑问可以课后在课程仓库提 Issue",
    "第 1—9 章实验共用同一项目主线",
    "记得保存学习进度与练习证据"
  ];

  var state = {
    roster: {课程:"信息系统分析与设计", 更新时间:"", 学生:[]},
    modal: null,
    lastFocus: null,
    toastTimer: null,
    danmakuOn: false,
    danmakuTimer: null,
    rosterView: {filter:"全部", keyword:""},
    xlsxPromise: null,
    githubToken: "",
    archivePromise: null,
    archive: null,
    live: {dmStop:null, qStop:null, lastDm:0, lastQ:0, currentQ:0, dmList:[], answerKeys:{}, qMeta:{}, stats:null, endedShown:false}
  };

  function cloud(){ return window.ClassFlowCloud || null; }
  function pad2(n){ return n < 10 ? "0" + n : String(n); }
  function urlRoom(){
    try { return new URLSearchParams(location.search).get("room") || ""; }
    catch(e){ return ""; }
  }

  /* ---------------- 通用工具 ---------------- */
  function esc(v){
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function trim(v){ return String(v == null ? "" : v).trim(); }
  function byId(id){ return document.getElementById(id); }
  function baseHref(){
    try { return decodeURIComponent(location.pathname).indexOf("html教材") > -1 ? "" : "../html教材/"; }
    catch(e){ return ""; }
  }
  function isHomepage(){
    return /index\.html$/.test(location.pathname) && decodeURIComponentSafe(location.pathname).indexOf("html教材") > -1;
  }
  function decodeURIComponentSafe(s){
    try { return decodeURIComponent(s); } catch(e){ return s; }
  }
  function toast(msg, type){
    var t = byId("cfToast");
    if(!t){
      t = document.createElement("div");
      t.id = "cfToast";
      t.className = "cf-toast";
      t.setAttribute("role", "status");
      t.setAttribute("aria-live", "polite");
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.className = "cf-toast show" + (type ? " " + type : "");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function(){ t.className = "cf-toast"; }, 3200);
  }

  /* ---------------- 名单解析 ---------------- */
  function detectDelimiter(line){
    var s = String(line || "");
    var tabs = (s.match(/\t/g) || []).length;
    var commas = (s.match(/,/g) || []).length;
    var cn = (s.match(/，/g) || []).length;
    var semi = (s.match(/;/g) || []).length;
    var best = null, max = 0;
    if(tabs > max){ best = "\t"; max = tabs; }
    if(commas > max){ best = ","; max = commas; }
    if(cn > max){ best = "，"; max = cn; }
    if(semi > max){ best = ";"; max = semi; }
    return best;
  }
  function parseCsvLine(line){
    var out = [], cur = "", quoted = false;
    for(var i = 0; i < line.length; i++){
      var c = line.charAt(i);
      if(c === '"'){
        if(quoted && line.charAt(i + 1) === '"'){ cur += '"'; i++; }
        else quoted = !quoted;
      }else if(c === "," && !quoted){
        out.push(cur.trim()); cur = "";
      }else cur += c;
    }
    out.push(cur.trim());
    return out;
  }
  function splitLine(line, delim){
    if(delim === null) return line.trim().split(/\s{2,}/).map(trim);
    if(delim === ",") return parseCsvLine(line);
    return line.split(delim).map(trim);
  }
  function pick(o, keys){
    for(var i = 0; i < keys.length; i++){
      var v = o[keys[i]];
      if(v !== undefined && v !== null && v !== "") return v;
    }
    return "";
  }
  function normalizeData(data){
    var arr = Array.isArray(data) ? data : ((data && (data.学生 || data.students || data.data)) || []);
    if(!Array.isArray(arr)) return [];
    return arr.map(function(o){
      return {
        序号: pick(o, ["序号", "no", "NO", "index", "order"]),
        学号: pick(o, ["学号", "studentId", "student_id", "sid", "id", "ID"]),
        姓名: pick(o, ["姓名", "name", "Name"]),
        专业: pick(o, ["专业", "major", "Major", "院系"]),
        状态: pick(o, ["状态", "status", "statusText"]),
        备注: pick(o, ["备注", "note", "remark"])
      };
    });
  }
  function parseRosterText(text){
    var t = String(text || "").trim();
    if(!t) return {header:[], rows:[], hasHeader:false};
    if(t.charAt(0) === "[" || t.charAt(0) === "{"){
      var data;
      try { data = JSON.parse(t); }
      catch(e){ throw new Error("JSON 解析失败：" + e.message); }
      var arr = normalizeData(data);
      if(!arr.length) throw new Error("JSON 中没有读到学生记录");
      var keys = ["序号", "学号", "姓名", "专业", "状态", "备注"];
      return {
        header: keys,
        rows: arr.map(function(s){ return keys.map(function(k){ return s[k] || ""; }); }),
        hasHeader: true,
        json: true
      };
    }
    var lines = t.split(/\r?\n/).filter(function(l){ return l.trim(); });
    var delim = detectDelimiter(lines[0]);
    var matrix = lines.map(function(l){ return splitLine(l, delim); });
    var width = 0;
    matrix.forEach(function(r){ if(r.length > width) width = r.length; });
    if(width > 12) width = 12;
    matrix.forEach(function(r){ while(r.length < width) r.push(""); });
    var hasHeader = matrix[0].some(function(c){
      return /学号|姓名|专业|序号|student|name|major|^id$|^no\.?$/i.test(trim(c));
    });
    var header = hasHeader ? matrix[0].slice(0, width) : [];
    if(!hasHeader){ for(var i = 0; i < width; i++) header.push("第" + (i + 1) + "列"); }
    var rows = hasHeader ? matrix.slice(1) : matrix;
    return {header:header, rows:rows, hasHeader:hasHeader, delimiter:delim};
  }
  function guessMapping(parsed){
    var g = {};
    var patterns = {
      学号: /学号|student\s*id|^id$|^sno$|^no\./i,
      姓名: /姓名|名字|^name$/i,
      专业: /专业|major|院系/i,
      状态: /状态|考勤|status/i,
      备注: /备注|说明|note|remark/i,
      序号: /序号|^no\.?$|编号|index|序/i
    };
    ["学号", "姓名", "专业", "状态", "备注", "序号"].forEach(function(k){
      for(var i = 0; i < parsed.header.length; i++){
        if(g[k] === undefined && patterns[k].test(trim(parsed.header[i]))) g[k] = i;
      }
    });
    if(!parsed.hasHeader){
      if(parsed.header.length >= 4){ g.序号 = 0; g.学号 = 1; g.姓名 = 2; g.专业 = 3; }
      else if(parsed.header.length === 3){ g.学号 = 0; g.姓名 = 1; g.专业 = 2; }
      else if(parsed.header.length === 2){ g.学号 = 0; g.姓名 = 1; }
    }
    return g;
  }

  /* ===== @testable:start 纯函数区（test/check.js 抽取执行，禁止依赖 DOM） ===== */
  var STUDENT_ID_RE = /^\d{8,12}$/;
  var CF_STATUS = ["正常", "请假", "缺勤", "迟到", "早退", "其他"];

  function _cfTrim(v){ return String(v == null ? "" : v).trim(); }

  /**
   * 名单校验（A1 核心）
   * @param {Array<Array>|Array<Object>} rows 解析后的数据行
   * @param {{mapping?:Object, lineOffset?:number}} options
   *        mapping: {学号: 列下标, 姓名: 列下标, ...}；lineOffset: 首条数据对应的原始行号
   * @returns {{all:Array, rows:Array, errors:Array, warnings:Array, added:number, skipped:number, byType:Object}}
   *          all=全部可见行（含异常行，供高亮）；rows=可导入行（专业已补「未填写」）
   */
  function validateRoster(rows, options){
    options = options || {};
    var mapping = options.mapping || null;
    var lineOffset = typeof options.lineOffset === "number" ? options.lineOffset : 1;
    var out = {
      all: [], rows: [], errors: [], warnings: [],
      added: 0, skipped: 0,
      byType: {duplicate: 0, format: 0, missingId: 0}
    };
    var firstBySid = Object.create(null);

    (rows || []).forEach(function(row, i){
      var line = lineOffset + i;
      function cell(key){
        if(Array.isArray(row)){
          if(!mapping) return "";
          var idx = mapping[key];
          return (idx === undefined || idx === null || idx < 0) ? "" : _cfTrim(row[idx]);
        }
        return _cfTrim(row[key]);
      }

      var sid = cell("学号"), name = cell("姓名");
      if(!sid && !name) return;                  // 整行为空，静默忽略

      var major = cell("专业");
      var rawStatus = cell("状态");
      var item = {
        _line: line,
        _index: i,
        _cells: Array.isArray(row) ? row.slice() : [],
        _sid: sid,
        _noId: !sid,
        _inferredMajor: !major,
        _error: null,
        _warning: null,
        序号: cell("序号"),
        学号: sid || "（缺学号）",
        姓名: name || "（未填）",
        专业: major || "未填写",
        状态: CF_STATUS.indexOf(rawStatus) > -1 ? rawStatus : "正常",
        备注: cell("备注")
      };

      if(sid){
        if(!STUDENT_ID_RE.test(sid)){
          item._error = {line: line, type: "format",
            message: "第 " + line + " 行学号「" + sid + "」不是 8–12 位数字，已跳过"};
        } else if(firstBySid[sid]){
          var first = firstBySid[sid];
          item._error = {line: line, type: "duplicate", firstLine: first._line,
            message: "第 " + line + " 行学号 " + sid + " 与第 " + first._line + " 行重复，已跳过"};
          /* 两行都标红：首行保留并提示，后出现的行跳过（US-01） */
          item._dupOf = first._line;
          first._duplicate = true;
          first._duplicateLines = (first._duplicateLines || []).concat([line]);
        } else {
          firstBySid[sid] = item;
        }
      } else {
        item._warning = {line: line, type: "missingId",
          message: "第 " + line + " 行缺少学号，已保留并自动编号"};
        out.warnings.push(item._warning);
        out.byType.missingId++;
      }

      out.all.push(item);
      if(item._error){
        out.errors.push(item._error);
        out.byType[item._error.type]++;
        out.skipped++;
        return;
      }
      out.rows.push(item);
      out.added++;
    });
    return out;
  }

  /* ---- A4 统计纯函数（可在 Node 中单测，不依赖 DOM） ---- */
  function _cfPctTenths(counts, total){
    var zeros = counts.map(function(){ return 0; });
    if(!total) return zeros;
    var raw = counts.map(function(c){ return c * 1000 / total; });
    var floors = raw.map(function(v){ return Math.floor(v); });
    var used = floors.reduce(function(a, b){ return a + b; }, 0);
    var left = 1000 - used;
    var order = raw.map(function(v, i){ return {i:i, frac:v - Math.floor(v)}; })
      .sort(function(a, b){ return (b.frac - a.frac) || (a.i - b.i); });
    for(var k = 0; k < left; k++){ floors[order[k % order.length].i] += 1; }
    return floors.map(function(v){ return v / 10; });
  }

  /**
   * 答题统计（A4 核心）
   * @param {Array} answers [{id, display_name, choice}]
   * @param {number} answerIndex 正确选项下标；-1 表示未取到答案
   * @param {number} optionCount 选项个数
   * @returns {{total:number, rawTotal:number, duplicates:number, counts:number[],
   *            pct:number[], invalid:number, answerIndex:number, correctCount:number|null,
   *            correctRate:number|null, sumPct:number}}
   * 口径：同一 display_name 只计最后一次（按 id 最大者），占比用最大余数法保证合计 100.0%。
   */
  function computeStats(answers, answerIndex, optionCount){
    answers = answers || [];
    var n = Math.max(parseInt(optionCount, 10) || 4, 1);
    var byName = Object.create(null);
    answers.forEach(function(r){
      var key = _cfTrim(r && r.display_name);
      if(!key) return;
      var prev = byName[key];
      var rid = parseInt(r.id, 10) || 0;
      var pid = prev ? (parseInt(prev.id, 10) || 0) : -1;
      if(!prev || rid >= pid) byName[key] = r;
    });
    var uniq = Object.keys(byName).map(function(k){ return byName[k]; });
    var total = uniq.length;
    var counts = [], invalid = 0;
    for(var i = 0; i < n; i++) counts.push(0);
    uniq.forEach(function(r){
      var c = parseInt(r.choice, 10);
      if(c >= 0 && c < n) counts[c] += 1;
      else invalid += 1;
    });
    var validTotal = total - invalid;
    var pct = _cfPctTenths(counts, validTotal);
    var ai = parseInt(answerIndex, 10);
    var hasKey = ai >= 0 && ai < n;
    var correctCount = hasKey ? counts[ai] : null;
    var correctRate = (hasKey && validTotal) ? (correctCount * 100 / validTotal) : null;
    return {
      total: total, rawTotal: answers.length,
      duplicates: Math.max(0, answers.length - total),
      counts: counts, pct: pct, invalid: invalid, answerIndex: hasKey ? ai : -1,
      correctCount: correctCount, correctRate: correctRate,
      sumPct: Math.round(pct.reduce(function(a, b){ return a + b; }, 0) * 10) / 10
    };
  }

  function _cfCsvCell(v){
    var s = String(v == null ? "" : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /** 生成答题统计 CSV（UTF-8 BOM，Excel 打开中文不乱码） */
  function statsCsv(question, stats){
    question = question || {};
    var opts = question.options || [];
    var n = opts.length || stats.counts.length;
    var rows = [["题目编号", "题干", "选项", "人数", "占比(%)", "是否正确答案", "有效作答人数", "正确率(%)"]];
    var rate = stats.correctRate == null ? "答案未获取" : stats.correctRate.toFixed(1);
    var qid = question.id == null ? "" : question.id;
    var stem = question.stem || "";
    for(var i = 0; i < n; i++){
      rows.push([qid, stem, String.fromCharCode(65 + i) + ". " + (opts[i] || ""),
        stats.counts[i], stats.pct[i].toFixed(1), i === stats.answerIndex ? "是" : "否",
        stats.total - stats.invalid, rate]);
    }
    if(stats.invalid){
      rows.push([qid, stem, "无效选项", stats.invalid, "", "否", stats.total - stats.invalid, rate]);
    }
    return "\uFEFF" + rows.map(function(r){
      return r.map(_cfCsvCell).join(",");
    }).join("\r\n") + "\r\n";
  }
  /* ===== @testable:end ===== */

  /* ---------------- 存取与 JSON ---------------- */
  function loadLocal(){
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var data = raw ? JSON.parse(raw) : null;
      return data && Array.isArray(data.学生) ? data : null;
    } catch(e){ return null; }
  }
  function saveLocal(){
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state.roster));
      return true;
    } catch(e){
      toast("本机存储不可用，状态可能无法保留", "warn");
      return false;
    }
  }
  function hasRoster(){ return state.roster.学生.length > 0; }
  function rosterJson(){
    return JSON.stringify({
      课程: state.roster.课程 || "信息系统分析与设计",
      更新时间: state.roster.更新时间 || "",
      学生: state.roster.学生.map(function(s){
        return {
          序号: Number(s.序号) || 0,
          学号: String(s.学号 || ""),
          姓名: String(s.姓名 || ""),
          专业: String(s.专业 || ""),
          状态: STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常",
          备注: String(s.备注 || "")
        };
      })
    }, null, 2);
  }
  function downloadJson(text){
    try {
      var blob = new Blob([text], {type:"application/json;charset=utf-8"});
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "选课名单.json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
      return true;
    } catch(e){ return false; }
  }
  /* ---- 导出到仓库：绑定目录后可一键写入 ---- */
  function openDb(){
    return new Promise(function(resolve, reject){
      if(!window.indexedDB){ reject(new Error("浏览器不支持目录记忆")); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function(){ req.result.createObjectStore("settings"); };
      req.onsuccess = function(){ resolve(req.result); };
      req.onerror = function(){ reject(req.error || new Error("数据库打开失败")); };
    });
  }
  function getRepoHandle(){
    return openDb().then(function(db){
      return new Promise(function(resolve, reject){
        var req = db.transaction("settings", "readonly").objectStore("settings").get("repoDir");
        req.onsuccess = function(){ resolve(req.result || null); };
        req.onerror = function(){ reject(req.error); };
      });
    }).catch(function(){ return null; });
  }
  function setRepoHandle(handle){
    return openDb().then(function(db){
      return new Promise(function(resolve, reject){
        var tx = db.transaction("settings", "readwrite");
        tx.objectStore("settings").put(handle, "repoDir");
        tx.oncomplete = function(){ resolve(true); };
        tx.onerror = function(){ reject(tx.error); };
      });
    }).catch(function(){ return false; });
  }
  function canWrite(handle){
    if(!handle || !handle.queryPermission) return Promise.resolve(false);
    return handle.queryPermission({mode:"readwrite"}).then(function(p){ return p === "granted"; }).catch(function(){ return false; });
  }
  function askWrite(handle){
    if(!handle || !handle.requestPermission) return Promise.resolve(false);
    return handle.requestPermission({mode:"readwrite"}).then(function(p){ return p === "granted"; }).catch(function(){ return false; });
  }
  function writeToDir(handle, text){
    return handle.getFileHandle(REPO_FILE, {create:true})
      .then(function(fh){ return fh.createWritable(); })
      .then(function(w){ return w.write(text).then(function(){ return w.close(); }); });
  }
  function updateRepoState(){
    var el = byId("cfRepoState");
    if(!el) return;
    if(!window.showDirectoryPicker){ el.textContent = "本地目录：当前浏览器不支持直接写入，可使用下载方式。"; return; }
    getRepoHandle().then(function(h){
      if(!h){ el.textContent = "本地目录：尚未绑定，点「写入本地目录」时选择 ISAD 仓库根目录。"; return; }
      canWrite(h).then(function(ok){
        el.textContent = ok ? "本地目录：已绑定，可一键写入 " + REPO_FILE + "。" : "本地目录：已绑定，写入时会请求重新授权。";
      });
    });
  }
  function saveToRepo(forcePick){
    var text = rosterJson();
    if(!hasRoster()){ openImport(); return; }
    if(!window.showDirectoryPicker){
      downloadJson(text);
      toast("当前浏览器不支持直接写入目录，已下载 " + REPO_FILE);
      return;
    }
    getRepoHandle().then(function(handle){
      if(forcePick || !handle) return null;
      return canWrite(handle).then(function(ok){
        if(ok) return handle;
        return askWrite(handle).then(function(ok2){ return ok2 ? handle : null; });
      });
    }).then(function(handle){
      if(handle) return handle;
      return window.showDirectoryPicker({id:"isad-repo", mode:"readwrite"}).then(function(picked){
        return setRepoHandle(picked).then(function(){ return picked; });
      });
    }).then(function(handle){
      if(!handle) return;
      return writeToDir(handle, text).then(function(){
        toast("已写入仓库目录：" + REPO_FILE);
        updateRepoState();
      });
    }).catch(function(e){
      if(e && e.name === "AbortError"){ toast("已取消导出", "warn"); return; }
      downloadJson(text);
      toast("直接写入失败，已改为下载 JSON", "warn");
    });
  }
  function loadXlsxLib(){
    if(window.XLSX) return Promise.resolve(window.XLSX);
    if(state.xlsxPromise) return state.xlsxPromise;
    state.xlsxPromise = new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = XLSX_LIB;
      s.onload = function(){ window.XLSX ? resolve(window.XLSX) : reject(new Error("解析库未就绪")); };
      s.onerror = function(){ state.xlsxPromise = null; reject(new Error("解析库加载失败")); };
      document.head.appendChild(s);
    });
    return state.xlsxPromise;
  }
  function loadFromRepo(silent){
    return fetch(ROSTER_URL + "?t=" + Date.now(), {cache:"no-store"})
      .then(function(r){ if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function(data){
        var arr = normalizeData(data);
        if(!arr.length) throw new Error("仓库名单为空");
        state.roster.学生 = arr.map(function(s, i){
          return {
            序号: s.序号 || (i + 1),
            学号: trim(s.学号),
            姓名: trim(s.姓名),
            专业: trim(s.专业),
            状态: STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常",
            备注: trim(s.备注)
          };
        });
        state.roster.更新时间 = (data && data.更新时间) || new Date().toLocaleString("zh-CN");
        saveLocal();
        refreshRosterRows();
        if(!silent) toast("已从仓库载入 " + arr.length + " 人");
        return arr.length;
      })
      .catch(function(e){
        if(!silent) toast("读取仓库名单失败：" + e.message, "warn");
        throw e;
      });
  }

  /* ---------------- 上传到线上仓库（GitHub Contents API） ---------------- */
  function toBase64(str){
    if(window.TextEncoder){
      var bytes = new TextEncoder().encode(str), bin = "";
      for(var i = 0; i < bytes.length; i += 0x8000){
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    }
    return btoa(unescape(encodeURIComponent(str)));
  }
  function ghHeaders(token){
    return {
      "Authorization": "Bearer " + token,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json"
    };
  }
  function ghPath(){ return encodeURIComponent(REPO_FILE); }
  var BLOCKED_REPOS = ["DSDH-Python/ISAD", "DSDH-ar/ISAD"];
  function ghReady(){
    /* 必须是 owner/repo 形式，不能保留占位符，且不能指向课程生产仓库 */
    return !!GH_REPO &&
      GH_REPO.indexOf("{{") < 0 &&
      BLOCKED_REPOS.indexOf(GH_REPO) < 0 &&
      /^[0-9A-Za-z_.-]+\/[0-9A-Za-z_.-]+$/.test(GH_REPO);
  }
  function getOnlineSha(token){
    if(!ghReady()) return Promise.reject(new Error("尚未配置学生仓库，已阻止读取生产仓库"));
    return fetch(GH_API + "/contents/" + ghPath() + "?ref=" + GH_BRANCH, {headers:ghHeaders(token)})
      .then(function(r){
        if(r.status === 200) return r.json().then(function(j){ return j.sha || null; });
        if(r.status === 404) return null;
        if(r.status === 401) throw new Error("令牌无效或已过期");
        if(r.status === 403) throw new Error("没有访问权限或请求过于频繁");
        throw new Error("HTTP " + r.status);
      });
  }
  function putOnline(token, text, sha){
    if(!ghReady()) return Promise.reject(new Error("尚未配置学生仓库，已阻止写入生产仓库"));
    var payload = {message:"ClassFlow: 更新选课名单", content:toBase64(text), branch:GH_BRANCH};
    if(sha) payload.sha = sha;
    return fetch(GH_API + "/contents/" + ghPath(), {
      method:"PUT", headers:ghHeaders(token), body:JSON.stringify(payload)
    }).then(function(r){
      return r.json().then(function(j){
        var failed = (typeof r.status === "number") ? (r.status >= 400) : !r.ok;
        if(failed){
          var err = new Error(j.message || ("HTTP " + (r.status || "")));
          err.status = r.status;
          throw err;
        }
        return j;
      });
    });
  }
  /* 409 表示文件在读取 sha 后被改动：重取 sha 再试一次；其他错误直接抛出 */
  function uploadWithRetry(token, text){
    function attempt(){
      return getOnlineSha(token).then(function(sha){ return putOnline(token, text, sha); });
    }
    return attempt().catch(function(err){
      if(err && err.status === 409) return attempt();
      throw err;
    });
  }
  function getToken(){
    if(state.githubToken) return state.githubToken;
    try { return sessionStorage.getItem(GH_TOKEN_KEY) || ""; } catch(e){ return ""; }
  }
  function openUploadModal(){
    if(!ghReady()){
      openModal("上传到线上仓库",
        '<p class="cf-sub" style="color:#b45309"><b>当前代码尚未配置有效的学生仓库，上传已禁用。</b></p>' +
        '<p>为防止误写课程生产分支，<code>classflow.js</code> 的 <code>GH_REPO</code> 不能是占位符或课程仓库：' +
          '<code>' + esc(GH_REPO) + '</code>。</p>' +
        '<p class="cf-sub">请把它替换为你的仓库（如 <code>你的账号/isad-classflow-你的学号</code>），或运行 <code>tools/personalize.py</code> 后再使用。' +
          '本次上传不会发出任何网络请求。</p>',
        '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>');
      return;
    }
    var token = getToken();
    var body =
      '<p class="cf-sub">将当前名单直接提交到学生仓库 <code>' + esc(GH_REPO) + '</code> → <code>' + REPO_FILE + '</code>（<code>' + GH_BRANCH + '</code> 分支）。</p>' +
      '<label class="cf-field"><span>GitHub Personal Access Token</span>' +
        '<input type="password" id="cfToken" autocomplete="off" spellcheck="false" placeholder="ghp_… 或 github_pat_…" value="' + esc(token) + '">' +
      '</label>' +
      '<label class="cf-check"><input type="checkbox" id="cfRememberToken"' + (token ? " checked" : "") + '> 本次会话记住令牌（只存于浏览器会话，不写入本地文件）</label>' +
      '<p class="cf-sub">令牌需对该仓库有 Contents 写权限：经典 token 勾选 <code>repo</code>；fine-grained token 授予该仓库 <code>Contents: write</code>。' +
        '<a href="https://github.com/settings/tokens/new?scopes=repo&description=ISAD%20ClassFlow" target="_blank" rel="noopener noreferrer">创建令牌 →</a></p>' +
      '<p class="cf-sub" id="cfUploadStatus">令牌只用于调用 GitHub API，不会随名单内容上传。</p>';
    var foot =
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="doUpload">上传并提交</button>';
    openModal("上传到线上仓库", body, foot);
  }
  function performUpload(){
    if(!ghReady()){ toast("尚未配置学生仓库，已阻止上传", "warn"); return; }
    var input = byId("cfToken");
    var token = input ? input.value.trim() : "";
    if(!token){ toast("请输入 GitHub 令牌", "warn"); return; }
    state.githubToken = token;
    try {
      if(byId("cfRememberToken").checked) sessionStorage.setItem(GH_TOKEN_KEY, token);
      else sessionStorage.removeItem(GH_TOKEN_KEY);
    } catch(e){}
    var status = byId("cfUploadStatus");
    status.textContent = "正在检查线上文件…";
    var text = rosterJson();
    status.textContent = "正在提交到 GitHub…";
    uploadWithRetry(token, text).then(function(res){
      var url = res.html_url || ("https://github.com/" + GH_REPO + "/blob/" + GH_BRANCH + "/" + ghPath());
      status.innerHTML = '✓ 已上传并提交 · <a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">查看线上文件 →</a>';
      status.className = "cf-sub cf-ok-inline";
      toast("已上传到线上仓库");
    }).catch(function(e){
      var msg = (e && e.message) || "未知错误";
      if(msg.indexOf("fetch") > -1 || msg.indexOf("Failed") > -1) msg = "网络请求失败，请检查网络后重试";
      status.textContent = "上传失败：" + msg;
      status.className = "cf-sub";
      toast("上传失败：" + msg, "warn");
    });
  }

  /* ---------------- 悬浮条 ---------------- */
  function ensureMobileStyles(){
    if(byId("cfMobileStyles")) return;
    var st = document.createElement("style");
    st.id = "cfMobileStyles";
    st.textContent =
      "@media (max-width:480px){" +
        ".cf-btn{min-height:40px;padding-top:.55em;padding-bottom:.55em;}" +
        ".cf-modal-foot .cf-btn{min-height:40px;}" +
        ".cf-modal-close{min-width:40px;min-height:40px;}" +
        ".cf-tool{min-width:44px;min-height:44px;}" +
        ".cf-modal-card{max-width:calc(100vw - 16px);}" +
        ".cf-modal-body{padding-left:12px;padding-right:12px;}" +
      "}";
    document.head.appendChild(st);
  }
  function initDock(){
    ensureMobileStyles();
    if(byId("cfDock")) return;
    var dock = document.createElement("aside");
    dock.id = "cfDock";
    dock.className = "cf-dock";
    dock.setAttribute("aria-label", "ClassFlow 课堂工具");
    dock.innerHTML =
      '<div class="cf-tools" id="cfTools" hidden>' +
        '<button type="button" class="cf-tool" data-cf="roster"><span class="cf-ico">名</span><span>名单</span></button>' +
        '<button type="button" class="cf-tool" data-cf="live"><span class="cf-ico">互</span><span>互动</span></button>' +
        '<button type="button" class="cf-tool" data-cf="danmaku" aria-pressed="false"><span class="cf-ico">弹</span><span>弹幕</span></button>' +
        '<button type="button" class="cf-tool" data-cf="practice"><span class="cf-ico">练</span><span>练习</span></button>' +
        '<button type="button" class="cf-tool" data-cf="export" title="上传到线上仓库（GitHub）"><span class="cf-ico">云</span><span>上传</span></button>' +
      '</div>' +
      '<button type="button" class="cf-toggle" id="cfToggle" aria-expanded="false" aria-controls="cfTools" aria-label="展开 ClassFlow 课堂工具">' +
        '<span class="cf-mark">CF</span><span class="cf-name">ClassFlow</span><span class="cf-arrow" aria-hidden="true">›</span>' +
      '</button>';
    document.body.appendChild(dock);

    byId("cfToggle").addEventListener("click", function(){
      var tools = byId("cfTools");
      var open = tools.hidden;
      tools.hidden = !open;
      dock.classList.toggle("open", open);
      this.setAttribute("aria-expanded", String(open));
      this.setAttribute("aria-label", (open ? "收起" : "展开") + " ClassFlow 课堂工具");
      if(open && !hasRoster() && isHomepage()){
        var prompted = false;
        try { prompted = sessionStorage.getItem(SESSION_KEY) === "1"; } catch(e){}
        if(!prompted){
          try { sessionStorage.setItem(SESSION_KEY, "1"); } catch(e){}
          openImport();
        }
      }
    });

    dock.addEventListener("click", function(e){
      var btn = e.target.closest ? e.target.closest(".cf-tool") : null;
      if(!btn) return;
      var action = btn.getAttribute("data-cf");
      if(action === "roster"){ hasRoster() ? openRoster() : openImport(); }
      else if(action === "live") openLiveEntry();
      else if(action === "danmaku") toggleDanmaku(btn);
      else if(action === "practice") openPractice();
      else if(action === "export") openUploadModal();
    });
  }

  /* ---------------- 弹窗 ---------------- */
  function ensureModal(){
    if(state.modal) return state.modal;
    var m = document.createElement("div");
    m.className = "cf-modal";
    m.id = "cfModal";
    m.hidden = true;
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-labelledby", "cfModalTitle");
    m.innerHTML =
      '<div class="cf-modal-card">' +
        '<header class="cf-modal-head"><h3 class="cf-modal-title" id="cfModalTitle"></h3>' +
        '<button type="button" class="cf-modal-close" data-cf-modal="close" aria-label="关闭弹窗">×</button></header>' +
        '<div class="cf-modal-body"></div><footer class="cf-modal-foot"></footer>' +
      '</div>';
    document.body.appendChild(m);
    state.modal = m;
    m.addEventListener("click", function(e){
      if(e.target === m) closeModal();
    });
    m.querySelector(".cf-modal-close").addEventListener("click", closeModal);
    document.addEventListener("keydown", function(e){
      if(!state.modal || state.modal.hidden) return;
      if(e.key === "Escape"){ closeModal(); return; }
      if(e.key !== "Tab") return;
      var f = state.modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]');
      if(!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
      else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
    });
    return m;
  }
  function wireFoot(){
    var foot = state.modal.querySelector(".cf-modal-foot");
    function handle(e){
      var b = e.target.closest ? e.target.closest("[data-cf-modal]") : null;
      if(!b) return;
      var a = b.getAttribute("data-cf-modal");
      if(a === "close") closeModal();
      else if(a === "liveEnter") enterLive();
      else if(a === "liveSwitch"){ cloud().clearIdentity(); stopLiveSync(); closeModal(); openLiveEntry(); }
      else if(a === "livePublish"){
        var stem = byId("cfQStem"), opts = byId("cfQOpts"), ans = byId("cfQAnswer");
        if(!stem || !stem.value.trim()){ toast("请输入题干", "warn"); return; }
        var list = opts.value.split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean);
        if(list.length < 2){ toast("至少填写两个选项", "warn"); return; }
        cloud().publishQuestion({stem:stem.value, options:list, answer_index:ans.value}).then(function(res){
          var row = res && res[0];
          /* 教师本机缓存答案键：fetchAnswerKey 不可用时仍能算正确率 */
          if(row && row.id) state.live.answerKeys[row.id] = parseInt(ans.value, 10);
          toast("题目已发布给学生端"); stem.value = ""; opts.value = ""; refreshTeacherList();
        }).catch(function(err){ toast(err.message, "warn"); });
      }
      else if(a === "liveSend") sendLive();
      else if(a === "liveBack") openTeacherPanel(liveIdentity());
      else if(a === "endClass" && typeof cloud().endClass === "function"){
        if(!confirm("结束本课堂？结束后学生端不能再提交答案或弹幕，并会看到课堂汇总。")) return;
        cloud().endClass().then(function(summary){
          showClassSummary(summary);
        }).catch(function(err){ toast((err && err.message) || "结束课堂失败", "warn"); });
      }
      else if(a === "archiveOpen") openArchiveModal();
      else if(a === "archivePreview"){
        ensureArchivePreview().catch(function(err){ toast((err && err.message) || "归档预览失败", "warn"); });
      }
      else if(a === "archiveLocal"){
        ensureArchivePreview().then(function(result){
          return writeFilesToRepo(result).then(function(written){
            if(written === false) downloadArchiveBundle(result);
          });
        }).catch(function(err){ toast((err && err.message) || "归档失败", "warn"); });
      }
      else if(a === "archiveDownload"){
        ensureArchivePreview().then(downloadArchiveBundle).catch(function(err){
          toast((err && err.message) || "归档失败", "warn");
        });
      }
      else if(a === "save") openUploadModal();
      else if(a === "doUpload") performUpload();
      else if(a === "localSave") saveToRepo();
      else if(a === "download"){ downloadJson(rosterJson()); toast("已下载 选课名单.json"); }
      else if(a === "roster") openRoster();
      else if(a === "import") openImport();
      else if(a === "reload") loadFromRepo(false).catch(function(){});
      else if(a === "rebind") saveToRepo(true);  /* 本地目录备用路径 */
      else if(a === "send"){
        var input = byId("cfDanmakuText");
        if(input && input.value.trim()){ shoot(input.value.trim()); input.value = ""; input.focus(); }
        else toast("请输入弹幕内容", "warn");
      }
      else if(a === "stop"){
        var dockBtn = document.querySelector('#cfDock [data-cf="danmaku"]');
        closeModal();
        toggleDanmaku(dockBtn);
      }
      else if(a === "clear"){
        if(confirm("确定清空本机名单吗？仓库中的 JSON 文件不会被删除。")){
          state.roster.学生 = [];
          state.roster.更新时间 = "";
          saveLocal();
          closeModal();
          toast("名单已清空");
        }
      }
    }
    foot.onclick = handle;
    var mb = state.modal.querySelector(".cf-modal-body");
    if(mb) mb.addEventListener("click", handle);
  }
  function openModal(title, bodyHtml, footHtml){
    var m = ensureModal();
    state.lastFocus = document.activeElement;
    m.querySelector(".cf-modal-title").textContent = title;
    var oldBody = m.querySelector(".cf-modal-body");
    var freshBody = oldBody.cloneNode(false);
    oldBody.parentNode.replaceChild(freshBody, oldBody);
    freshBody.innerHTML = bodyHtml;
    m.querySelector(".cf-modal-foot").innerHTML = footHtml || "";
    m.hidden = false;
    document.body.classList.add("cf-lock");
    wireFoot();
    var f = m.querySelector(".cf-modal-body button, .cf-modal-body input, .cf-modal-body textarea, .cf-modal-body select");
    if(f) f.focus();
    return m;
  }
  function closeModal(){
    if(!state.modal || state.modal.hidden) return;
    state.modal.hidden = true;
    document.body.classList.remove("cf-lock");
    if(state.lastFocus && typeof state.lastFocus.focus === "function") state.lastFocus.focus();
    state.lastFocus = null;
  }

  /* ---------------- 导入名单 ---------------- */
  function openImport(){
    var body =
      '<p class="cf-sub">支持 Excel 复制粘贴（制表符分隔）、<b>.xls / .xlsx</b> 工作簿、CSV / TSV / TXT / JSON 文件；首行可以是表头。导入后生成 <code>选课名单.json</code>。</p>' +
      '<label class="cf-field"><span>粘贴名单</span><textarea id="cfInput" rows="8" spellcheck="false" placeholder="序号,学号,姓名,专业&#10;1,2503408001,张三,信息资源管理&#10;2,2503408002,李四,图书馆学"></textarea></label>' +
      '<label class="cf-field"><span>或选择文件（.xls / .xlsx / .csv / .tsv / .txt / .json）</span><input type="file" id="cfFile" accept=".xls,.xlsx,.csv,.tsv,.txt,.json,text/csv,application/json,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>' +
      '<p class="cf-sub" id="cfRepoState"></p>' +
      '<div id="cfPreview" class="cf-preview" hidden></div>';
    var foot =
      '<label class="cf-check"><input type="radio" name="cfMode" value="replace" checked> 替换现有名单</label>' +
      '<label class="cf-check"><input type="radio" name="cfMode" value="append"' + (hasRoster() ? "" : " disabled") + '> 追加到现有名单</label>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" id="cfParse">解析并预览</button>';
    var m = openModal("导入选课名单", body, foot);
    updateRepoState();

    byId("cfFile").addEventListener("change", function(e){
      var file = e.target.files && e.target.files[0];
      if(!file) return;
      var name = file.name.toLowerCase();
      var reader = new FileReader();
      if(/\.(xls|xlsx)$/.test(name)){
        reader.onload = function(){
          loadXlsxLib().then(function(XLSX){
            var wb = XLSX.read(new Uint8Array(reader.result), {type:"array"});
            var sheet = wb.SheetNames[0];
            if(!sheet) throw new Error("工作簿中没有工作表");
            var csv = XLSX.utils.sheet_to_csv(wb.Sheets[sheet], {blankrows:false});
            byId("cfInput").value = csv;
            toast("已读取工作表“" + sheet + "”，请点击“解析并预览”");
          }).catch(function(err){
            toast("Excel 读取失败：" + err.message + "；可另存为 CSV 后导入", "warn");
          });
        };
        reader.onerror = function(){ toast("文件读取失败", "warn"); };
        reader.readAsArrayBuffer(file);
        return;
      }
      reader.onload = function(){ byId("cfInput").value = String(reader.result || ""); toast("文件已读入，请点击“解析并预览”"); };
      reader.onerror = function(){ toast("文件读取失败", "warn"); };
      reader.readAsText(file, "UTF-8");
    });
    byId("cfParse").addEventListener("click", function(){
      var text = byId("cfInput").value;
      if(!text.trim()){ toast("请先粘贴名单或选择文件", "warn"); return; }
      var parsed;
      try { parsed = parseRosterText(text); }
      catch(err){ toast(err.message, "warn"); return; }
      if(!parsed.rows.length){ toast("没有读到数据行", "warn"); return; }
      renderPreview(parsed);
    });
  }
  function ensureA1Styles(){
    if(byId("cfA1Styles")) return;
    var st = document.createElement("style");
    st.id = "cfA1Styles";
    st.textContent =
      ".cf-row-error>td{background:#fff1f0;}" +
      ".cf-cell-error{color:#c0392b;font-weight:600;}" +
      ".cf-issues{margin:.5em 0;padding-left:1.2em;color:#c0392b;font-size:.92em;}" +
      ".cf-issues li{margin:.15em 0;}" +
      ".cf-inferred{color:#b9770e;border-bottom:1px dashed #b9770e;}" +
      ".cf-summary-warn{color:#c0392b;font-weight:600;}" +
      ".cf-preview-table th.cf-preview-line{width:3em;}" +
      ".cf-dup-tag{display:inline-block;margin-left:.35em;padding:0 .3em;border-radius:3px;background:#c0392b;color:#fff;font-size:.75em;line-height:1.5;vertical-align:middle;}";
    document.head.appendChild(st);
  }
  function previewLineOffset(parsed){
    if(parsed.json) return 1;
    return parsed.hasHeader ? 2 : 1;
  }
  function previewMapping(){
    var mapping = {};
    var sels = byId("cfPreview").querySelectorAll("select[data-col]");
    Array.prototype.forEach.call(sels, function(s){
      if(s.value) mapping[s.value] = parseInt(s.getAttribute("data-col"), 10);
    });
    return mapping;
  }
  function renderPreview(parsed){
    var box = byId("cfPreview");
    if(!box) return;
    ensureA1Styles();
    var guess = guessMapping(parsed);
    var keys = ["序号", "学号", "姓名", "专业", "状态", "备注"];
    var selects = parsed.header.map(function(h, i){
      return "<th>" + '<select data-col="' + i + '" aria-label="第' + (i + 1) + '列映射">' +
        '<option value="">不使用</option>' +
        keys.map(function(k){ return '<option value="' + k + '"' + (guess[k] === i ? " selected" : "") + '>' + k + "</option>"; }).join("") +
        "</select></th>";
    }).join("");
    var headRow1 = '<tr><th class="cf-preview-line" rowspan="2">行</th>' + selects + "</tr>";
    var headRow2 = "<tr>" +
      parsed.header.map(function(h){ return "<th>" + esc(h) + "</th>"; }).join("") + "</tr>";
    box.innerHTML =
      '<div class="cf-preview-head" id="cfPreviewSummary">识别到 ' + parsed.rows.length + " 行 · 请在第一行下拉框确认列对应关系</div>" +
      '<div class="cf-table-scroll"><table class="cf-table cf-preview-table"><thead>' + headRow1 + headRow2 +
        '</thead><tbody id="cfPreviewBody"></tbody></table></div>' +
      '<div id="cfPreviewIssues"></div>' +
      '<button type="button" class="cf-btn" id="cfConfirm">确认导入</button>';
    box.hidden = false;

    function paint(){
      var mapping = previewMapping();
      var res = validateRoster(parsed.rows, {mapping: mapping, lineOffset: previewLineOffset(parsed)});
      state.preview = res;
      var body = res.all.slice(0, 30).map(function(it){
        var cells = (it._cells || []).map(function(c, j){
          var cls = "", text = esc(c), extra = "";
          if(mapping.学号 === j && (it._error || it._duplicate)){
            cls = "cf-cell-error";
            if(it._duplicate) extra = '<span class="cf-dup-tag">重复</span>';
          }
          if(mapping.专业 === j && !String(c == null ? "" : c).trim()){
            text = "未填写";
            cls = "cf-inferred";
          }
          return '<td class="' + cls + '">' + text + extra + "</td>";
        }).join("");
        var title = it._duplicate
          ? ' title="本行与第 ' + it._duplicateLines.join("、") + ' 行学号重复；保留本行，跳过后续重复行"'
          : (it._error ? ' title="' + esc(it._error.message) + '"' : "");
        return '<tr class="' + ((it._error || it._duplicate) ? "cf-row-error" : "") + '"' + title + ">" +
          "<td>" + it._line + "</td>" + cells +
        "</tr>";
      }).join("");
      byId("cfPreviewBody").innerHTML = body ||
        '<tr><td colspan="' + (parsed.header.length + 1) + '" class="cf-empty">没有可预览的行</td></tr>';

      var msg = "识别到 " + parsed.rows.length + " 行 · 成功 " + res.added + " 行 / 跳过 " + res.skipped + " 行";
      if(res.skipped) msg += "（学号重复 " + res.byType.duplicate + "、格式非法 " + res.byType.format + "）";
      if(res.byType.missingId) msg += " · 缺学号 " + res.byType.missingId + " 行已保留";
      byId("cfPreviewSummary").innerHTML = res.skipped
        ? '<span class="cf-summary-warn">' + esc(msg) + "</span>"
        : esc(msg);

      var issues = byId("cfPreviewIssues");
      issues.innerHTML = res.errors.length
        ? '<ul class="cf-issues">' + res.errors.slice(0, 10).map(function(e){
            return "<li>" + esc(e.message) + "</li>";
          }).join("") + "</ul>"
        : "";
    }

    box.onchange = function(e){
      if(e.target && e.target.matches && e.target.matches("select[data-col]")) paint();
    };
    byId("cfConfirm").addEventListener("click", function(){ confirmImport(parsed); });
    paint();
    box.scrollIntoView({behavior:"smooth", block:"nearest"});
  }
  function confirmImport(parsed){
    var mapping = previewMapping();
    if(mapping.学号 === undefined && mapping.姓名 === undefined){
      toast("请至少指定“学号”或“姓名”列", "warn"); return;
    }
    var res = validateRoster(parsed.rows, {mapping: mapping, lineOffset: previewLineOffset(parsed)});
    if(!res.added){ toast("没有可导入的有效行，请检查列映射", "warn"); return; }

    var mode = "replace";
    var checked = document.querySelector('input[name="cfMode"]:checked');
    if(checked) mode = checked.value;
    if(mode === "append" && !hasRoster()) mode = "replace";

    var list = mode === "append" ? state.roster.学生.slice() : [];
    var seen = Object.create(null);
    list.forEach(function(s){ if(s.学号) seen[String(s.学号)] = true; });

    var added = 0, skippedExisting = 0;
    res.rows.forEach(function(r){
      var sid = trim(r._sid);
      if(sid && seen[sid]){ skippedExisting++; return; }
      if(sid) seen[sid] = true;
      list.push({
        序号: list.length + 1,
        学号: sid || ("—" + (list.length + 1)),
        姓名: r.姓名 || "（未填）",
        专业: r.专业 || "未填写",
        状态: r.状态,
        备注: r.备注
      });
      added++;
    });
    if(!added){ toast("没有可导入的有效行，请检查列映射", "warn"); return; }
    list.forEach(function(s, i){ s.序号 = i + 1; });
    state.roster.学生 = list;
    state.roster.更新时间 = new Date().toLocaleString("zh-CN");
    saveLocal();
    var json = rosterJson();
    downloadJson(json);
    showImportSuccess(added, res, skippedExisting, json);
  }
  function showImportSuccess(added, res, skippedExisting, json){
    var m = state.modal;
    var skippedTotal = res.skipped + skippedExisting;
    var detail = [];
    if(res.byType.duplicate) detail.push("学号重复 " + res.byType.duplicate + " 行");
    if(res.byType.format) detail.push("学号格式非法 " + res.byType.format + " 行");
    if(skippedExisting) detail.push("与已有名单重复 " + skippedExisting + " 行");
    if(res.byType.missingId) detail.push("缺学号已保留 " + res.byType.missingId + " 行");
    m.querySelector(".cf-modal-title").textContent = "导入完成";
    m.querySelector(".cf-modal-body").innerHTML =
      '<div class="cf-ok"><b>✓ 成功 ' + added + " 行 / 跳过 " + skippedTotal + " 行</b>" +
      (detail.length ? '<p class="cf-sub">' + esc(detail.join("；")) + "</p>" : "") +
      (res.errors.length ? '<ul class="cf-issues">' + res.errors.slice(0, 8).map(function(e){
        return "<li>" + esc(e.message) + "</li>";
      }).join("") + "</ul>" : "") +
      "<p>已生成 <code>选课名单.json</code>，包含序号、学号、姓名、专业（另含状态、备注），并自动下载了一份。</p>" +
      '<p class="cf-sub">点击下方「上传到线上仓库」，用有写权限的 GitHub 令牌即可把 <code>选课名单.json</code> 直接提交到线上仓库；也可写入本地目录或下载后手动提交。</p></div>' +
      '<pre class="cf-json-preview">' + esc(json.slice(0, 1200)) + (json.length > 1200 ? "\n…" : "") + "</pre>";
    m.querySelector(".cf-modal-foot").innerHTML =
      '<button type="button" class="cf-btn" data-cf-modal="save">上传到线上仓库</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="localSave">写入本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="download">重新下载 JSON</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="roster">查看全班名单</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';
    wireFoot();
  }

  /* ---------------- 全班名单与考勤状态 ---------------- */
  function statsHtml(){
    var c = {全部:state.roster.学生.length};
    STATUS.forEach(function(s){ c[s] = 0; });
    state.roster.学生.forEach(function(s){
      var k = STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常";
      c[k]++;
    });
    var keys = ["全部"].concat(STATUS);
    return '<div class="cf-stats">' + keys.map(function(k){
      return '<span class="cf-stat">' + k + " <b>" + c[k] + "</b></span>";
    }).join("") + "</div>";
  }
  function rowsHtml(){
    var kw = state.rosterView.keyword.toLowerCase();
    var filter = state.rosterView.filter;
    var rows = [];
    state.roster.学生.forEach(function(s, i){
      if(filter !== "全部" && (STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常") !== filter) return;
      var hay = [s.序号, s.学号, s.姓名, s.专业, s.备注].join(" ").toLowerCase();
      if(kw && hay.indexOf(kw) < 0) return;
      rows.push({i:i, s:s});
    });
    if(!rows.length) return '<tr><td colspan="6" class="cf-empty">没有符合条件的学生</td></tr>';
    return rows.map(function(r){
      var s = r.s, st = STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常";
      return "<tr>" +
        "<td>" + esc(s.序号) + "</td>" +
        "<td>" + esc(s.学号) + "</td>" +
        "<td><b>" + esc(s.姓名) + "</b></td>" +
        "<td>" + esc(s.专业) + "</td>" +
        '<td><select class="cf-status cf-s-' + STATUS_CODE[st] + '" data-status="' + r.i + '" aria-label="' + esc(s.姓名) + '的考勤状态">' +
          STATUS.map(function(k){ return '<option value="' + k + '"' + (k === st ? " selected" : "") + ">" + k + "</option>"; }).join("") +
        "</select></td>" +
        '<td><input class="cf-remark" data-remark="' + r.i + '" value="' + esc(s.备注) + '" placeholder="备注" aria-label="' + esc(s.姓名) + '的备注"></td>' +
      "</tr>";
    }).join("");
  }
  function refreshRosterRows(){
    var m = state.modal;
    if(!m || m.hidden) return;
    var body = m.querySelector(".cf-modal-body");
    var tbody = byId("cfRosterRows");
    if(!body || !tbody) return;
    tbody.innerHTML = rowsHtml();
    var stats = byId("cfStats");
    if(stats) stats.innerHTML = statsHtml();
    Array.prototype.forEach.call(body.querySelectorAll(".cf-chip"), function(chip){
      chip.classList.toggle("on", chip.getAttribute("data-filter") === state.rosterView.filter);
    });
  }
  function openRoster(){
    state.rosterView = {filter:"全部", keyword:""};
    var body =
      '<div id="cfStats">' + statsHtml() + "</div>" +
      '<div class="cf-toolbar"><input id="cfSearch" class="cf-search" type="search" placeholder="搜索学号 / 姓名 / 专业" aria-label="搜索名单">' +
      '<div class="cf-chips">' + ["全部"].concat(STATUS).map(function(k){
        return '<button type="button" class="cf-chip' + (k === "全部" ? " on" : "") + '" data-filter="' + k + '">' + k + "</button>";
      }).join("") + "</div></div>" +
      '<div class="cf-table-scroll"><table class="cf-table"><thead><tr>' +
        "<th>序号</th><th>学号</th><th>姓名</th><th>专业</th><th>状态</th><th>备注</th>" +
      "</tr></thead><tbody id=\"cfRosterRows\">" + rowsHtml() + "</tbody></table></div>" +
      '<p class="cf-sub" id="cfRepoState"></p>' +
      '<p class="cf-sub">状态与备注保存在本机浏览器；上传到线上仓库后全班可见。更新时间：' + esc(state.roster.更新时间 || "—") + "</p>";
    var foot =
      '<button type="button" class="cf-btn" data-cf-modal="save">上传到线上仓库</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="localSave">写入本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="download">下载 JSON</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="rebind">换本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="reload">从仓库载入</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="import">重新导入</button>' +
      '<button type="button" class="cf-btn danger" data-cf-modal="clear">清空名单</button>';
    var m = openModal("全班名单 · 考勤标记", body, foot);
    updateRepoState();
    var mb = m.querySelector(".cf-modal-body");
    mb.addEventListener("input", function(e){
      if(e.target.id === "cfSearch"){
        state.rosterView.keyword = e.target.value.trim();
        refreshRosterRows();
      }
      if(e.target.matches && e.target.matches("[data-remark]")){
        var i = parseInt(e.target.getAttribute("data-remark"), 10);
        if(state.roster.学生[i]){
          state.roster.学生[i].备注 = e.target.value;
          state.roster.更新时间 = new Date().toLocaleString("zh-CN");
          saveLocal();
        }
      }
    });
    mb.addEventListener("change", function(e){
      if(!e.target.matches || !e.target.matches("[data-status]")) return;
      var i = parseInt(e.target.getAttribute("data-status"), 10);
      var s = state.roster.学生[i];
      if(!s) return;
      s.状态 = e.target.value;
      s.备注 = s.备注 || "";
      state.roster.更新时间 = new Date().toLocaleString("zh-CN");
      saveLocal();
      e.target.className = "cf-status cf-s-" + (STATUS_CODE[s.状态] || "other");
      refreshRosterRows();
      toast(s.姓名 + " 已标记为“" + s.状态 + "”");
    });
    mb.addEventListener("click", function(e){
      var chip = e.target.closest ? e.target.closest("[data-filter]") : null;
      if(!chip) return;
      state.rosterView.filter = chip.getAttribute("data-filter");
      refreshRosterRows();
    });
  }

  /* ---------------- 云端师生互动 ---------------- */
  function hasCloud(){ return !!cloud(); }
  function liveIdentity(){ return hasCloud() ? cloud().getIdentity() : null; }

  function openLiveEntry(){
    if(!hasCloud()){ toast("互动模块未加载", "warn"); return; }
    var id = liveIdentity();
    if(id){ openLivePanel(); return; }
    var body =
      '<p class="cf-sub">输入课堂号与昵称即可进入；同一课堂号内学生弹幕与答题实时汇聚到教师端（约 2 秒同步）。</p>' +
      '<label class="cf-field"><span>身份</span><select id="cfLiveRole">' +
        '<option value="student">学生（发弹幕 / 答题）</option>' +
        '<option value="teacher">教师（发布题目 / 管理弹幕）</option>' +
      '</select></label>' +
      '<label class="cf-field"><span>课堂号</span><input id="cfLiveRoom" type="text" maxlength="24" value="' + esc(urlRoom() || cloud().config.defaultRoom) + '" placeholder="ISAD"></label>' +
      '<label class="cf-field"><span>昵称 / 姓名</span><input id="cfLiveName" type="text" maxlength="40" placeholder="例如：张三"></label>' +
      '<div id="cfTeacherGate" hidden><label class="cf-field"><span>教师口令</span><input id="cfTeacherCode" type="password" autocomplete="off" placeholder="教师演示口令"></label>' +
      '<p class="cf-sub">教师口令仅用于本机切换演示角色，不写入云端、不作安全鉴权。</p></div>';
    var foot =
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="liveEnter">进入课堂</button>';
    openModal("进入课堂互动", body, foot);
    var role = byId("cfLiveRole");
    role.addEventListener("change", function(){ byId("cfTeacherGate").hidden = role.value !== "teacher"; });
  }
  function enterLive(){
    var role = byId("cfLiveRole").value;
    var room = byId("cfLiveRoom").value.trim();
    var name = byId("cfLiveName").value.trim();
    if(!name){ toast("请输入昵称", "warn"); return; }
    if(role === "teacher" && !cloud().checkTeacherCode(byId("cfTeacherCode").value)){
      toast("教师口令不正确", "warn"); return;
    }
    cloud().setIdentity(role, room, name);
    startLiveSync();
    openLivePanel();
    toast("已进入课堂：" + (room || cloud().config.defaultRoom));
  }
  function stopLiveSync(){
    if(state.live.dmStop){ state.live.dmStop(); state.live.dmStop = null; }
    if(state.live.qStop){ state.live.qStop(); state.live.qStop = null; }
  }
  function startLiveSync(){
    stopLiveSync();
    var id = liveIdentity();
    if(!id || !hasCloud()) return;
    state.live.lastDm = 0;
    state.live.lastQ = 0;
    state.live.endedShown = false;
    state.live.dmStop = cloud().poll(function(){
      return cloud().fetchDanmaku(state.live.lastDm).then(function(rows){
        if(!rows.length) return;
        rows.forEach(function(r){
          state.live.lastDm = Math.max(state.live.lastDm, r.id);
          if(r.visible !== false && (id.role === "teacher" || r.nickname !== id.nickname)) shoot(r.content);
        });
        if(id.role === "teacher") refreshTeacherList();
      });
    });
    state.live.qStop = cloud().poll(function(){
      if(cloud().config && cloud().config.local && typeof cloud().getClassStatus === "function"){
        cloud().getClassStatus().then(function(st){
          if(st && st.ended) showClassEnded();
        }).catch(function(){});
      }
      return cloud().fetchQuestions(state.live.lastQ).then(function(rows){
        if(!rows.length) return;
        rows.forEach(function(r){ state.live.lastQ = Math.max(state.live.lastQ, r.id); });
        if(id.role === "student") showIncomingQuestion(rows[rows.length - 1]);
        else refreshTeacherList();
      });
    });
  }
  function refreshTeacherList(){
    var m = state.modal;
    if(!m || m.hidden) return;
    var box = byId("cfLiveDmList");
    if(box){
      cloud().fetchDanmaku(0, 100).then(function(rows){
        box.innerHTML = rows.length ? rows.slice().reverse().map(function(r){
          return '<div class="cf-dm-row"><span class="cf-dm-nick">' + esc(r.nickname) + "</span>" +
            '<span class="cf-dm-text">' + esc(r.content) + "</span>" +
            (r.visible !== false ? '<button type="button" class="cf-dm-hide" data-hide="' + r.id + '">隐藏</button>' : '<span class="cf-dm-hidden">已隐藏</span>') +
            "</div>";
        }).join("") : '<div class="cf-empty">暂无弹幕</div>';
      }).catch(function(){});
    }
    var qbox = byId("cfLiveQuestionList");
    if(qbox){
      cloud().fetchQuestions(0).then(function(rows){
        qbox.innerHTML = rows.length ? rows.slice().reverse().map(function(r){
          var opts = parseOptions(r.options);
          state.live.qMeta[r.id] = {id:r.id, stem:r.stem, options:opts};
          return '<div class="cf-q-row"><b>#' + r.id + " " + esc(r.stem) + "</b>" +
            '<span class="cf-sub">' + opts.map(function(o, i){ return "ABCD"[i] + ". " + esc(o); }).join(" · ") + "</span>" +
            '<button type="button" class="cf-btn ghost" data-stats="' + r.id + '">答题统计</button>' +
            '<button type="button" class="cf-btn ghost" data-withdraw="' + r.id + '">撤回</button></div>';
        }).join("") : '<div class="cf-empty">暂无已发布题目</div>';
      }).catch(function(){});
    }
  }
  function parseOptions(raw){
    if(Array.isArray(raw)) return raw;
    try { var a = JSON.parse(raw || "[]"); return Array.isArray(a) ? a : []; } catch(e){ return []; }
  }
  function openLivePanel(){
    var id = liveIdentity();
    if(!id) return openLiveEntry();
    if(id.role === "teacher") openTeacherPanel(id);
    else openStudentPanel(id);
  }
  function openTeacherPanel(id){
    var body =
      '<div class="cf-live-head"><span class="cf-badge teacher">教师端</span> 课堂 ' + esc(id.room || cloud().config.defaultRoom) + ' · ' + esc(id.nickname) +
      ' <button type="button" class="cf-btn ghost" data-cf-modal="liveSwitch">切换身份</button></div>' +
      '<h4 class="cf-h4">发布随堂题</h4>' +
      '<label class="cf-field"><span>题干</span><textarea id="cfQStem" rows="2" maxlength="500" placeholder="例如：需求分析阶段的核心产出是什么？"></textarea></label>' +
      '<label class="cf-field"><span>选项（每行一个，A/B/C/D）</span><textarea id="cfQOpts" rows="4" placeholder="需求规格说明书&#10;项目计划&#10;测试报告&#10;用户手册"></textarea></label>' +
      '<label class="cf-field"><span>正确答案</span><select id="cfQAnswer"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></label>' +
      '<button type="button" class="cf-btn" data-cf-modal="livePublish">发布题目</button>' +
      '<h4 class="cf-h4">弹幕管理</h4><div id="cfLiveDmList" class="cf-live-list"><div class="cf-empty">加载中…</div></div>' +
      '<h4 class="cf-h4">已发布题目</h4><div id="cfLiveQuestionList" class="cf-live-list"><div class="cf-empty">加载中…</div></div>';
    var endBtn = (cloud().config && cloud().config.local && typeof cloud().endClass === "function")
      ? '<button type="button" class="cf-btn danger" data-cf-modal="endClass">结束课堂</button>' : '';
    var foot = endBtn +
      '<button type="button" class="cf-btn" data-cf-modal="archiveOpen">归档本堂课</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';
    openModal("课堂互动 · 教师端", body, foot);
    refreshTeacherList();
    var mb = state.modal.querySelector(".cf-modal-body");
    mb.addEventListener("click", function(e){
      var t = e.target;
      if(t.matches && t.matches("[data-hide]")){
        cloud().hideDanmaku(t.getAttribute("data-hide")).then(function(){ toast("已隐藏该弹幕"); refreshTeacherList(); }).catch(function(err){ toast(err.message, "warn"); });
      }
      if(t.matches && t.matches("[data-withdraw]")){
        cloud().withdrawQuestion(t.getAttribute("data-withdraw")).then(function(){ toast("题目已撤回"); refreshTeacherList(); }).catch(function(err){ toast(err.message, "warn"); });
      }
      if(t.matches && t.matches("[data-stats]")){
        var sid = t.getAttribute("data-stats");
        showStats(sid, state.live.qMeta[sid]);
      }
    });
  }
  function ensureA4Styles(){
    if(byId("cfA4Styles")) return;
    var st = document.createElement("style");
    st.id = "cfA4Styles";
    st.textContent =
      ".cf-stats-head{margin:.2em 0 .8em;}" +
      ".cf-stats-stem{font-weight:600;margin-bottom:.3em;}" +
      ".cf-stats-meta{color:#4b5563;font-size:.92em;}" +
      ".cf-stats-warn{color:#b45309;}" +
      ".cf-stats-rate{margin-top:.35em;font-size:1.05em;}" +
      ".cf-stats-rate b{color:#0f766e;}" +
      ".cf-stat-table{width:100%;border-collapse:collapse;margin:.4em 0;}" +
      ".cf-stat-table th,.cf-stat-table td{padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:left;font-size:.95em;}" +
      ".cf-stat-table th{color:#6b7280;font-weight:500;}" +
      ".cf-stat-bar{height:8px;background:#e5e7eb;border-radius:4px;overflow:hidden;min-width:80px;}" +
      ".cf-stat-bar>i{display:block;height:100%;background:#0f766e;}" +
      ".cf-stat-correct{background:#f0fdfa;}" +
      ".cf-tag{display:inline-block;padding:0 .35em;border-radius:3px;background:#0f766e;color:#fff;font-size:.75em;}" +
      ".cf-empty-state{padding:28px 16px;text-align:center;color:#4b5563;border:1px dashed #d1d5db;border-radius:8px;}" +
      ".cf-empty-state b{font-size:1.1em;color:#111827;}";
    document.head.appendChild(st);
  }
  function downloadText(filename, text, mime){
    try {
      var blob = new Blob([text], {type: mime || "text/plain;charset=utf-8"});
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
      return true;
    } catch(e){ return false; }
  }
  function showStats(qid, meta){
    meta = meta || state.live.qMeta[qid] || {};
    var rawOpts = meta.options;
    if(typeof rawOpts === "string") rawOpts = parseOptions(rawOpts);
    var labels = (rawOpts && rawOpts.length) ? rawOpts.slice() : ["选项 A", "选项 B", "选项 C", "选项 D"];
    var n = labels.length;
    var keyP;
    if(hasCloud() && typeof cloud().fetchAnswerKey === "function"){
      keyP = cloud().fetchAnswerKey(qid).then(function(rows){
        return rows && rows[0] ? parseInt(rows[0].answer_index, 10) : -1;
      }).catch(function(){
        return typeof state.live.answerKeys[qid] === "number" ? state.live.answerKeys[qid] : -1;
      });
    } else {
      keyP = Promise.resolve(typeof state.live.answerKeys[qid] === "number" ? state.live.answerKeys[qid] : -1);
    }
    Promise.all([cloud().fetchAnswers(qid), keyP]).then(function(res){
      var rows = res[0] || [];
      var ai = res[1];
      var stats = computeStats(rows, ai, n);
      state.live.stats = {qid:qid, meta:meta, stats:stats};
      ensureA4Styles();
      var valid = stats.total - stats.invalid;
      var body;
      if(!stats.total){
        body = '<div class="cf-empty-state"><b>暂无作答</b>' +
          '<p>学生尚未提交本题。可稍后点击“刷新”。</p>' +
          '<p class="cf-sub">刷新于 ' + esc(new Date().toLocaleTimeString("zh-CN")) + '</p></div>';
      } else {
        var rateText;
        if(stats.correctRate == null){
          rateText = valid
            ? '<span class="cf-stats-warn">答案键未获取（请检查教师端答案接口）</span>'
            : '<span class="cf-stats-warn">无有效作答</span>';
        } else {
          rateText = '<b>' + stats.correctRate.toFixed(1) + '%</b>（' + stats.correctCount + '/' + valid + '）';
        }
        body =
          '<div class="cf-stats-head">' +
            '<div class="cf-stats-stem">#' + esc(qid) + ' ' + esc(meta.stem || "（未获取题干）") + '</div>' +
            '<div class="cf-stats-meta">有效作答 <b>' + valid + '</b> 人 · 原始 ' + stats.rawTotal + ' 份' +
              (stats.duplicates ? ' · <span class="cf-stats-warn">重复 ' + stats.duplicates + ' 份，已按同一昵称最后一次作答去重</span>' : '') +
              (stats.invalid ? ' · <span class="cf-stats-warn">无效选项 ' + stats.invalid + ' 份</span>' : '') +
            '</div>' +
            '<div class="cf-stats-rate">正确率 ' + rateText + '</div>' +
          '</div>' +
          '<table class="cf-stat-table"><thead><tr><th>选项</th><th>人数</th><th>占比</th><th>分布</th></tr></thead><tbody>' +
          labels.map(function(o, i){
            return '<tr class="' + (i === stats.answerIndex ? "cf-stat-correct" : "") + '">' +
              '<td><b>' + String.fromCharCode(65 + i) + '</b> ' + esc(o) +
                (i === stats.answerIndex ? ' <span class="cf-tag">正确答案</span>' : '') + '</td>' +
              '<td>' + stats.counts[i] + ' 人</td>' +
              '<td>' + stats.pct[i].toFixed(1) + '%</td>' +
              '<td><div class="cf-stat-bar"><i style="width:' + Math.min(100, stats.pct[i]) + '%"></i></div></td>' +
            '</tr>';
          }).join("") +
          '</tbody></table>' +
          '<p class="cf-sub">占比合计 <b>' + stats.sumPct.toFixed(1) + '%</b>（最大余数法，误差为 0）；分母 = 去重后的有效作答人数。</p>';
      }
      var foot = '<button type="button" class="cf-btn ghost" id="cfStatsRefresh">刷新</button>' +
        (stats.total ? '<button type="button" class="cf-btn" id="cfStatsCsv">导出 CSV</button>' : '') +
        '<button type="button" class="cf-btn ghost" data-cf-modal="liveBack">返回教师端</button>';
      openModal("答题统计 · 题目 #" + qid, body, foot);
      byId("cfStatsRefresh").onclick = function(){ showStats(qid, meta); };
      if(stats.total){
        byId("cfStatsCsv").onclick = function(){
          var csv = statsCsv({id:qid, stem:meta.stem || "", options:labels}, stats);
          if(downloadText("答题统计-题目" + qid + ".csv", csv, "text/csv;charset=utf-8")) toast("已导出 CSV");
          else toast("CSV 导出失败，请检查浏览器下载权限", "warn");
        };
      }
    }).catch(function(err){ toast((err && err.message) || "统计加载失败", "warn"); });
  }

  /* ---------------- A5 课堂数据归档 ---------------- */
  function loadArchiveCore(){
    if(window.ClassFlowArchive) return Promise.resolve(window.ClassFlowArchive);
    if(state.archivePromise) return state.archivePromise;
    var src = SELF_SRC
      ? SELF_SRC.replace(/classflow\.js(?:\?.*)?$/, "archive-core.js")
      : "archive-core.js";
    state.archivePromise = new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = src;
      s.onload = function(){
        if(window.ClassFlowArchive){ resolve(window.ClassFlowArchive); return; }
        state.archivePromise = null;
        reject(new Error("archive-core.js 未导出 ClassFlowArchive"));
      };
      s.onerror = function(){
        state.archivePromise = null;
        reject(new Error("archive-core.js 加载失败：" + src));
      };
      document.head.appendChild(s);
    });
    return state.archivePromise;
  }

  function fetchAllDanmaku(){
    var all = [], last = 0;
    function next(){
      return cloud().fetchDanmaku(last, 100).then(function(rows){
        rows = rows || [];
        if(!rows.length) return all;
        all = all.concat(rows);
        last = rows[rows.length - 1].id;
        return rows.length < 100 ? all : next();
      });
    }
    return next();
  }

  function gatherArchiveSnapshot(){
    var id = liveIdentity();
    if(!hasCloud() || !id) return Promise.reject(new Error("请先进入课堂"));
    if(id.role !== "teacher") return Promise.reject(new Error("仅教师可归档课堂数据"));
    var qP = typeof cloud().fetchQuestionsForArchive === "function"
      ? cloud().fetchQuestionsForArchive()
      : cloud().fetchQuestions(0);
    return qP.then(function(questions){
      questions = questions || [];
      var dmP = fetchAllDanmaku().then(function(list){ return list; }, function(err){
        throw new Error("弹幕读取失败：" + ((err && err.message) || err));
      });
      var answerPs = questions.map(function(q){
        return cloud().fetchAnswers(q.id).then(function(list){ return list || []; }, function(err){
          throw new Error("答卷读取失败（题目 #" + q.id + "）：" + ((err && err.message) || err));
        });
      });
      return Promise.all([dmP, Promise.all(answerPs)]).then(function(res){
        var answers = [];
        res[1].forEach(function(list){ answers = answers.concat(list); });
        var now = new Date();
        var room = id.room || cloud().config.defaultRoom;
        return {
          classroomId: now.getFullYear() + "-" + pad2(now.getMonth() + 1) + "-" + pad2(now.getDate()) + "-" + room,
          roomCode: room,
          title: "ClassFlow 课堂 " + room,
          teacher: id.nickname,
          startedAt: "",
          endedAt: now.toISOString(),
          generatedAt: now.toISOString(),
          roster: state.roster.学生.slice(),
          danmaku: res[0],
          questions: questions,
          answers: answers
        };
      });
    });
  }

  function renderArchivePreview(result){
    var c = result.manifest.counts;
    var rows = [
      ["名单", c.roster, "roster.json"],
      ["考勤", c.attendance, "attendance.json"],
      ["弹幕", c.danmaku, "danmaku.json"],
      ["题目", c.questions, "questions.json"],
      ["答卷", c.answers, "answers.json"],
      ["索引", 1, "manifest.json"]
    ];
    var box = byId("cfArchivePreview");
    if(box){
      box.innerHTML = '<table class="cf-table"><thead><tr><th>类别</th><th>条数</th><th>文件</th></tr></thead><tbody>' +
        rows.map(function(r){
          return "<tr><td>" + r[0] + "</td><td>" + r[1] + "</td><td><code>" + r[2] + "</code></td></tr>";
        }).join("") + "</tbody></table>" +
        '<p class="cf-sub">目录：<code>' + esc(result.directory) + '</code> · 答案键：<b>不写入公开仓库</b> · 隐私门禁：PASS</p>';
    }
    var status = byId("cfArchiveStatus");
    if(status){
      status.textContent = "预览已生成：名单 " + c.roster + "、弹幕 " + c.danmaku +
        "、题目 " + c.questions + "、答卷 " + c.answers + "。确认后写入目录或下载归档包。";
    }
  }

  function ensureArchivePreview(){
    var field = byId("cfArchiveId");
    var custom = field ? field.value.trim() : "";
    var status = byId("cfArchiveStatus");
    if(status) status.textContent = "正在读取云端数据…";
    return loadArchiveCore().then(function(A){
      return gatherArchiveSnapshot().then(function(snap){
        if(custom) snap.classroomId = custom;
        var result = A.buildArchive(snap);
        var privacy = A.validateNoFullIds(result.files);
        if(!privacy.ok){
          throw new Error("隐私门禁失败：输出中仍有完整学号（" +
            privacy.hits.map(function(h){ return h.file; }).join("、") + "）");
        }
        state.archive = result;
        renderArchivePreview(result);
        return result;
      });
    }).catch(function(err){
      if(status) status.textContent = "生成失败：" + ((err && err.message) || err);
      throw err;
    });
  }

  function ensureRootDir(){
    return getRepoHandle().then(function(handle){
      if(!handle) return null;
      return canWrite(handle).then(function(ok){
        if(ok) return handle;
        return askWrite(handle).then(function(ok2){ return ok2 ? handle : null; });
      });
    }).then(function(handle){
      if(handle) return handle;
      if(!window.showDirectoryPicker) return null;
      return window.showDirectoryPicker({id:"isad-repo", mode:"readwrite"}).then(function(picked){
        return setRepoHandle(picked).then(function(){ return picked; });
      });
    });
  }

  function ensureDirHandle(root, parts){
    var p = Promise.resolve(root);
    parts.forEach(function(name){
      p = p.then(function(dir){ return dir.getDirectoryHandle(name, {create:true}); });
    });
    return p;
  }

  function writeFileToDir(root, relPath, text){
    var parts = String(relPath).split("/");
    var fileName = parts.pop();
    return ensureDirHandle(root, parts).then(function(dir){
      return dir.getFileHandle(fileName, {create:true});
    }).then(function(fh){
      return fh.createWritable();
    }).then(function(w){
      return w.write(text).then(function(){ return w.close(); });
    });
  }

  function writeFilesToRepo(result){
    return ensureRootDir().then(function(root){
      if(!root) return false;
      var names = Object.keys(result.files);
      return names.reduce(function(p, name){
        return p.then(function(){
          return writeFileToDir(root, result.directory + "/" + name, result.files[name]);
        });
      }, Promise.resolve()).then(function(){
        var status = byId("cfArchiveStatus");
        if(status){
          status.innerHTML = "✓ 已写入 <code>" + esc(result.directory) + "/</code>（" + names.length + " 个文件）。" +
            "请在仓库根目录执行 <code>git add " + esc(result.directory) + "</code> 并提交，形成可追溯记录。";
        }
        toast("已写入 " + result.directory + "/");
        return true;
      });
    }).catch(function(err){
      if(err && (err.name === "AbortError" || err.name === "NotAllowedError")){
        toast("已取消选择目录", "warn");
        return "cancelled";
      }
      throw err;
    });
  }

  function downloadArchiveBundle(result){
    var bundle = {classroomId: result.classroomId, files: result.files};
    var ok = downloadText("archive-" + result.classroomId + ".json",
      JSON.stringify(bundle, null, 2), "application/json;charset=utf-8");
    if(!ok){ toast("归档包下载失败", "warn"); return; }
    var status = byId("cfArchiveStatus");
    if(status){
      status.innerHTML = "已下载归档包。若浏览器不支持直接写目录，可在仓库根目录执行：" +
        "<code>node tools/archive.js --from-bundle archive-" + esc(result.classroomId) + ".json</code>";
    }
    toast("已下载归档包");
  }

  function openArchiveModal(){
    var id = liveIdentity();
    if(!id || id.role !== "teacher"){ toast("仅教师可归档课堂数据", "warn"); return; }
    var room = id.room || cloud().config.defaultRoom;
    var now = new Date();
    var defaultId = now.getFullYear() + "-" + pad2(now.getMonth() + 1) + "-" + pad2(now.getDate()) + "-" + room;
    var body =
      '<p class="cf-sub">归档本堂课的名单与考勤、弹幕、题目、答卷，脱敏后写入 <code>data/&lt;课堂目录&gt;/</code>。' +
        '正确答案不会写入公开仓库；写入后请用 Git 提交，形成可追溯的课堂记录。</p>' +
      '<label class="cf-field"><span>课堂目录名</span><input id="cfArchiveId" type="text" maxlength="60" value="' + esc(defaultId) + '"></label>' +
      '<p class="cf-sub" id="cfArchiveStatus">尚未生成。建议先点“生成预览”，确认条数与文件名。</p>' +
      '<div id="cfArchivePreview"></div>';
    var foot =
      '<button type="button" class="cf-btn ghost" data-cf-modal="archivePreview">生成预览</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="archiveLocal">写入本地 data/ 目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="archiveDownload">下载归档包</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="liveBack">返回教师端</button>';
    openModal("归档本堂课", body, foot);
  }

  function openStudentPanel(id){
    var body =
      '<div class="cf-live-head"><span class="cf-badge">学生端</span> 课堂 ' + esc(id.room || cloud().config.defaultRoom) + ' · ' + esc(id.nickname) +
      ' <button type="button" class="cf-btn ghost" data-cf-modal="liveSwitch">切换身份</button></div>' +
      '<label class="cf-field"><span>发送弹幕到教师端</span><input id="cfLiveDmText" type="text" maxlength="200" placeholder="输入弹幕，回车发送"></label>' +
      '<button type="button" class="cf-btn" data-cf-modal="liveSend">发送弹幕</button>' +
      '<h4 class="cf-h4">当前题目</h4><div id="cfLiveQuestion" class="cf-q-card"><div class="cf-empty">等待教师发布题目…</div></div>' +
      '<p class="cf-sub">弹幕与题目每 2 秒自动同步；无需刷新页面。</p>';
    openModal("课堂互动 · 学生端", body, '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>');
    var f = byId("cfLiveDmText");
    f.addEventListener("keydown", function(e){ if(e.key === "Enter"){ e.preventDefault(); sendLive(); } });
  }
  function sendLive(){
    var f = byId("cfLiveDmText");
    if(!f || !f.value.trim()){ toast("请输入弹幕内容", "warn"); return; }
    var text = f.value.trim();
    cloud().sendDanmaku(text).then(function(){ f.value = ""; shoot(text); f.focus(); }).catch(function(err){ toast(err.message, "warn"); });
  }
  function showClassSummary(summary){
    summary = summary || {};
    var qs = Array.isArray(summary.questions) ? summary.questions : [];
    var body = '<div class="cf-stats-head">' +
      '<div class="cf-stats-meta">课堂学生 <b>' + (summary.totalStudents || 0) + '</b> 人 · 题目 <b>' +
      (summary.totalQuestions || 0) + '</b> 道 · 作答 <b>' + (summary.totalAnswers || 0) +
      '</b> 份 · 弹幕 <b>' + (summary.totalDanmaku || 0) + '</b> 条</div></div>';
    if(!qs.length){
      body += '<div class="cf-empty">本课堂没有已发布题目。</div>';
    }else{
      body += qs.map(function(q){
        var st = q.stats || {counts: [], total: 0, correctRate: null, answers: []};
        var opts = (q.options || []).map(function(o, i){
          var count = st.counts[i] || 0;
          var pct = st.total ? (count * 100 / st.total).toFixed(1) : "0.0";
          return '<tr><td><b>' + "ABCD"[i] + '</b> ' + esc(o) +
            (i === q.answerIndex ? ' <span class="cf-tag">正确答案</span>' : "") +
            '</td><td>' + count + '</td><td>' + pct + '%</td></tr>';
        }).join("");
        var answerText = (st.answers || []).map(function(a){
          return esc(a.nickname) + " → " + "ABCD"[a.choice];
        }).join("；");
        return '<div class="cf-q-row"><b>#' + q.id + " " + esc(q.stem) + "</b>" +
          '<p class="cf-sub">提交 ' + (st.total || 0) + " 人；正确率 " +
            (st.correctRate == null ? "暂无有效作答" : st.correctRate.toFixed(1) + "%") + "</p>" +
          '<table class="cf-table"><thead><tr><th>选项</th><th>人数</th><th>占比</th></tr></thead><tbody>' +
          opts + '</tbody></table>' +
          (answerText ? '<p class="cf-sub">学生答案：' + answerText + "</p>" : "") +
          "</div>";
      }).join("");
    }
    var dm = (summary.danmaku || []).slice(-20).reverse().map(function(d){
      return '<div class="cf-dm-row"><span class="cf-dm-nick">' + esc(d.nickname) + "</span>" +
        '<span class="cf-dm-text">' + esc(d.text) + "</span></div>";
    }).join("");
    body += '<h4 class="cf-h4">弹幕摘要</h4>' +
      (dm ? '<div class="cf-live-list">' + dm + "</div>" : '<div class="cf-empty">本课堂没有弹幕。</div>');
    openModal("课堂汇总", body, '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>');
  }

  function showClassEnded(){
    if(state.live.endedShown) return;
    state.live.endedShown = true;
    var box = byId("cfLiveQuestion");
    if(box) box.innerHTML = '<div class="cf-empty">课堂已结束，感谢参与。</div>';
  }

  function showIncomingQuestion(q){
    var box = byId("cfLiveQuestion");
    if(!box) return;
    if(state.live.currentQ === q.id) return;
    state.live.currentQ = q.id;
    state.live.endedShown = false;
    var opts = parseOptions(q.options);
    var local = !!(cloud().config && cloud().config.local);
    var selected = null;

    function paint(){
      box.innerHTML = '<div class="cf-q-stem">#' + q.id + " " + esc(q.stem) + "</div>" +
        opts.map(function(o, i){
          return '<button type="button" class="cf-q-opt' + (selected === i ? " picked" : "") +
            '" data-answer="' + q.id + ":" + i + '">' + "ABCD"[i] + ". " + esc(o) + "</button>";
        }).join("") +
        (local ? '<div class="cf-row" style="margin-top:8px">' +
          '<button type="button" class="cf-btn" data-answer-confirm="1"' +
          (selected == null ? " disabled" : "") + '>确认提交</button>' +
          '<span class="cf-sub">先选择选项，再点确认提交；确认前可改选</span></div>' : "");
    }
    paint();
    var mb = state.modal && state.modal.querySelector(".cf-modal-body");
    if(!mb) return;
    if(local){
      mb.onclick = function(e){
        var opt = e.target.closest ? e.target.closest("[data-answer]") : null;
        if(opt){
          var parts = opt.getAttribute("data-answer").split(":");
          selected = parseInt(parts[1], 10);
          paint();
          return;
        }
        var conf = e.target.closest ? e.target.closest("[data-answer-confirm]") : null;
        if(!conf || selected == null) return;
        cloud().submitAnswer(q.id, selected).then(function(){
          toast("已提交答案 " + "ABCD"[selected]);
          paint();
        }).catch(function(err){ toast(err.message, "warn"); });
      };
    }else{
      mb.onclick = function(e){
        var b = e.target.closest ? e.target.closest("[data-answer]") : null;
        if(!b) return;
        var parts = b.getAttribute("data-answer").split(":");
        cloud().submitAnswer(parts[0], parts[1]).then(function(){
          toast("已提交答案 " + "ABCD"[parseInt(parts[1], 10)]);
          Array.prototype.forEach.call(box.querySelectorAll(".cf-q-opt"), function(x){ x.classList.remove("picked"); });
          b.classList.add("picked");
        }).catch(function(err){ toast(err.message, "warn"); });
      };
    }
  }

  /* ---------------- 弹幕 ---------------- */
  function shoot(text){
    var layer = byId("cfDanmaku");
    if(!layer || layer.hidden || !text) return;
    var item = document.createElement("span");
    item.className = "cf-danmaku-item";
    item.textContent = text;
    item.style.top = (6 + Math.random() * 76) + "%";
    item.style.animationDuration = (10 + Math.random() * 5) + "s";
    layer.appendChild(item);
    item.addEventListener("animationend", function(){ item.remove(); });
  }
  function toggleDanmaku(btn){
    state.danmakuOn = !state.danmakuOn;
    var layer = byId("cfDanmaku");
    if(!layer){
      layer = document.createElement("div");
      layer.id = "cfDanmaku";
      layer.className = "cf-danmaku";
      layer.hidden = true;
      layer.setAttribute("aria-hidden", "true");
      document.body.appendChild(layer);
    }
    layer.hidden = !state.danmakuOn;
    if(btn){
      btn.classList.toggle("on", state.danmakuOn);
      btn.setAttribute("aria-pressed", String(state.danmakuOn));
    }
    if(state.danmakuOn){
      shoot("ClassFlow 弹幕已开启");
      state.danmakuTimer = setInterval(function(){
        shoot(SEEDS[Math.floor(Math.random() * SEEDS.length)]);
      }, 2800);
      openDanmakuInput();
    }else{
      clearInterval(state.danmakuTimer);
      state.danmakuTimer = null;
      layer.innerHTML = "";
      toast("弹幕已关闭");
    }
  }
  function openDanmakuInput(){
    var body =
      '<p class="cf-sub">弹幕仅在本机显示，不上传、不共享。输入内容后点击发送。</p>' +
      '<label class="cf-field"><span>弹幕内容</span><input id="cfDanmakuText" type="text" maxlength="60" placeholder="例如：这道题我选 B，对吗？"></label>';
    var foot =
      '<button type="button" class="cf-btn" data-cf-modal="send">发送弹幕</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="stop">关闭弹幕</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭面板</button>';
    openModal("课堂弹幕", body, foot);
    var f = byId("cfDanmakuText");
    f.addEventListener("keydown", function(e){
      if(e.key === "Enter"){
        e.preventDefault();
        if(f.value.trim()){ shoot(f.value.trim()); f.value = ""; f.focus(); }
        else toast("请输入弹幕内容", "warn");
      }
    });
  }

  /* ---------------- 练习入口 ---------------- */
  function openPractice(){
    var titles = [
      "信息系统与智能体概述", "规划与可行性", "需求分析", "总体设计与架构",
      "知识库与提示词", "记忆与多模态", "工作流与多智能体", "低代码与 AI 编程", "实施测试与项目管理"
    ];
    var cards = titles.map(function(t, i){
      var n = i + 1 < 10 ? "0" + (i + 1) : String(i + 1);
      return '<a class="cf-practice-card" href="' + baseHref() + 'ch' + n + '.html"><b>第 ' + n + " 章</b>" + esc(t) + "</a>";
    }).join("");
    var body =
      '<p class="cf-sub">九章练习与实验入口均来自教材现有页面，点击即可打开。</p>' +
      '<div class="cf-practice-grid">' + cards +
        '<a class="cf-practice-card" href="' + baseHref() + 'lab-redesign.html"><b>实验体系</b>抗 AI 代做四机制</a>' +
        '<a class="cf-practice-card" href="' + baseHref() + 'project-packs.html"><b>场景项目包</b>三套贯穿式项目</a>' +
        '<a class="cf-practice-card" href="' + baseHref() + '课程实验环境.html"><b>实验环境</b>平台与工具说明</a>' +
      "</div>";
    openModal("练习入口", body, '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>');
  }

  /* ---------------- 启动 ---------------- */
  function initClassFlowPage(){
    var local = loadLocal();
    if(local) state.roster = local;
    else loadFromRepo(true).catch(function(){});
    initDock();
    if(cloud() && cloud().getIdentity()){
      cloud().ready().then(startLiveSync).catch(function(){});
    }
  }
  if(document.readyState === "loading"){
    document.addEventListener("DOMContentLoaded", initClassFlowPage);
  }else{
    /* 主站点 ?live=local 会动态插入 classflow.js；此时 DOMContentLoaded 可能已经触发。 */
    initClassFlowPage();
  }

  /* 供自动化检查使用 */
  window.ClassFlow = {
    parseText: parseRosterText,
    guessMapping: guessMapping,
    validateRoster: validateRoster,
    computeStats: computeStats,
    statsCsv: statsCsv,
    rosterJson: rosterJson,
    getRoster: function(){ return state.roster; }
  };
})();
