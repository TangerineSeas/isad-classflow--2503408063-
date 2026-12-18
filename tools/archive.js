#!/usr/bin/env node
/**
 * A5 课堂过程数据入仓 CLI
 *
 * 用法：
 *   node tools/archive.js
 *   node tools/archive.js --input test/fixtures/classroom-snapshot.json --out data
 *   node tools/archive.js --dry-run
 *   node tools/archive.js --from-bundle archive-2026-12-11-DEMO01.json --out data
 *
 * 设计：与浏览器端共用根目录 archive-core.js，保证两条路径产物一致。
 */
"use strict";

const fs = require("fs");
const path = require("path");
const archive = require("../archive-core.js");

function usage(){
  console.log([
    "ClassFlow 课堂数据归档 CLI",
    "",
    "  node tools/archive.js [选项]",
    "",
    "选项：",
    "  --input <file>       原始课堂快照 JSON（默认 test/fixtures/classroom-snapshot.json）",
    "  --from-bundle <file> 读取浏览器导出的归档包 {classroomId, files}",
    "  --out <dir>          输出根目录（默认 data）",
    "  --dry-run            只校验与打印，不写文件",
    "  --help               显示本帮助",
    "",
    "输出：<out>/<classroomId>/{manifest,roster,attendance,danmaku,questions,answers}.json",
    "隐私：学号保留前 2 后 2；姓名保留首字；正确答案不写入公开仓库。"
  ].join("\n"));
}

function parseArgs(argv){
  const out = {};
  for(let i = 0; i < argv.length; i++){
    const a = argv[i];
    if(a === "--help" || a === "-h") out.help = true;
    else if(a === "--dry-run") out.dryRun = true;
    else if(a === "--input") out.input = argv[++i];
    else if(a === "--from-bundle") out.bundle = argv[++i];
    else if(a === "--out") out.out = argv[++i];
    else throw new Error("未知参数：" + a);
  }
  return out;
}

function readJson(file){
  if(!file) throw new Error("缺少输入文件");
  if(!fs.existsSync(file)) throw new Error("文件不存在：" + file);
  try { return JSON.parse(fs.readFileSync(file, "utf8")); }
  catch(e){ throw new Error("JSON 解析失败：" + file + " → " + e.message); }
}

function main(){
  let args;
  try { args = parseArgs(process.argv.slice(2)); }
  catch(e){ console.error(e.message); usage(); process.exit(1); }
  if(args.help){ usage(); return; }

  let result;
  let sourceLabel;
  if(args.bundle){
    const bundle = readJson(args.bundle);
    if(!bundle.classroomId || !bundle.files || typeof bundle.files !== "object"){
      throw new Error("归档包格式应为 {classroomId, files}");
    }
    result = {
      classroomId: archive.safeClassroomId(bundle.classroomId),
      directory: "data/" + archive.safeClassroomId(bundle.classroomId),
      files: bundle.files,
      manifest: bundle.files["manifest.json"] ? JSON.parse(bundle.files["manifest.json"]) : {}
    };
    sourceLabel = args.bundle;
  }else{
    const input = args.input || path.join(__dirname, "..", "test", "fixtures", "classroom-snapshot.json");
    result = archive.buildArchive(readJson(input));
    sourceLabel = input;
  }

  const privacy = archive.validateNoFullIds(result.files);
  const outRoot = path.resolve(args.out || "data");
  const target = path.resolve(outRoot, result.classroomId);
  if(target !== outRoot && !target.startsWith(outRoot + path.sep)){
    throw new Error("拒绝写入输出目录之外的路径：" + target);
  }

  const names = Object.keys(result.files).sort();
  /* 只允许 6 个固定文件名，防止恶意/损坏的归档包借文件名做路径穿越 */
  const ALLOWED_FILES = new Set([
    "manifest.json", "roster.json", "attendance.json",
    "danmaku.json", "questions.json", "answers.json"
  ]);
  const invalidNames = names.filter((n) => !ALLOWED_FILES.has(n) || path.basename(n) !== n);
  if(invalidNames.length){
    throw new Error("归档包包含非法文件名：" + invalidNames.join(", "));
  }
  const bytes = names.reduce((sum, n) => sum + Buffer.byteLength(result.files[n], "utf8"), 0);

  console.log("\nClassFlow 课堂数据归档");
  console.log("  输入      ：" + sourceLabel);
  console.log("  课堂      ：" + result.classroomId);
  console.log("  输出目录  ：" + path.relative(process.cwd(), target) + (args.dryRun ? "（dry-run，不写入）" : ""));
  if(result.manifest && result.manifest.counts){
    const c = result.manifest.counts;
    console.log("  数据计数  ：名单 " + c.roster + " / 考勤 " + c.attendance +
      " / 弹幕 " + c.danmaku + " / 题目 " + c.questions + " / 答卷 " + c.answers);
  }
  names.forEach((n) => {
    console.log("    - " + n + "  " + (Buffer.byteLength(result.files[n], "utf8") / 1024).toFixed(2) + " KB");
  });
  console.log("  合计      ：" + (bytes / 1024).toFixed(2) + " KB");
  console.log("  隐私门禁  ：" + (privacy.ok ? "PASS（无 8–12 位连续数字）" : "FAIL"));
  console.log("  答案键    ：未写入（excluded）");

  if(!privacy.ok){
    console.error("\n隐私门禁失败，命中：");
    privacy.hits.forEach((h) => console.error("  " + h.file + " → " + h.match));
    process.exit(2);
  }

  if(args.dryRun) return;
  fs.mkdirSync(target, { recursive: true });
  names.forEach((n) => fs.writeFileSync(path.join(target, n), result.files[n], "utf8"));
  console.log("  结果      ：已写入 " + names.length + " 个文件\n");
}

try { main(); }
catch(e){ console.error("\n归档失败：" + e.message + "\n"); process.exit(1); }
