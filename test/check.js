#!/usr/bin/env node
/**
 * ClassFlow 自动化检查脚本
 * 对应加分项「自动化测试脚本」；对应 NFR-03 / NFR-04 / NFR-06。
 *
 * 用法：
 *   node test/check.js                 # 检查仓库根目录（站点根）
 *   CF_SRC=/path/to/repo node test/check.js   # 检查任意目录
 *
 * 退出码：0 = 全部通过；1 = 有 FAIL。
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const SRC = process.env.CF_SRC || path.join(__dirname, "..");
const CF = path.join(SRC, "classflow.js");
const CLOUD = path.join(SRC, "classflow-cloud.js");
const ARCHIVE = path.join(SRC, "archive-core.js");

const results = [];
function check(name, fn, opts) {
  const soft = !!(opts && opts.soft);
  try {
    const detail = fn();
    results.push({ name, ok: true, soft, detail: detail || "" });
  } catch (e) {
    results.push({ name, ok: false, soft, detail: e.message });
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
function read(p) {
  assert(fs.existsSync(p), `文件不存在：${p}`);
  return fs.readFileSync(p, "utf8");
}

/* ---------- 1. 文件存在 ---------- */
["classflow.js", "classflow-cloud.js", "archive-core.js"].forEach((f) => {
  check(`文件存在 ${f}`, () => {
    const p = path.join(SRC, f);
    assert(fs.existsSync(p), `缺少 ${p}`);
    return `${(fs.statSync(p).size / 1024).toFixed(1)} KB`;
  });
});

/* ---------- 2. 语法检查（NFR-06） ---------- */
[CF, CLOUD, ARCHIVE].forEach((p) => {
  check(`node --check ${path.basename(p)}`, () => {
    if (!fs.existsSync(p)) throw new Error("文件不存在，跳过");
    const r = spawnSync(process.execPath, ["--check", p], { encoding: "utf8" });
    assert(r.status === 0, (r.stderr || "").trim().split("\n")[0] || "语法错误");
    return "通过";
  });
});

/* ---------- 3. 敏感信息（NFR-07，一票否决项） ---------- */
const SENSITIVE = [
  { name: "教师明文口令 isad-teacher-2026", re: /isad-teacher-2026/ },
  { name: "GitHub 经典 PAT", re: /ghp_[A-Za-z0-9]{20,}/ },
  { name: "GitHub fine-grained PAT", re: /github_pat_[A-Za-z0-9_]{20,}/ },
  { name: "私钥块", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];
SENSITIVE.forEach(({ name, re }) => {
  // 教师明文口令对应 A3（本期不选），按 WARN 处理；其余凭据泄漏为硬性失败
  const soft = name.includes("教师明文口令");
  check(`敏感信息扫描：${name}`, () => {
    const hits = [];
    [CF, CLOUD, ARCHIVE].forEach((p) => {
      if (!fs.existsSync(p)) return;
      fs.readFileSync(p, "utf8").split("\n").forEach((line, i) => {
        if (re.test(line)) hits.push(`${path.basename(p)}:${i + 1}`);
      });
    });
    assert(hits.length === 0, `命中 ${hits.length} 处：${hits.slice(0, 3).join(", ")}`);
    return "0 命中";
  }, { soft });
});

/* ---------- 4. 调试残留 ---------- */
check("无 console.log 调试残留", () => {
  const hits = [];
  [CF, CLOUD, ARCHIVE].forEach((p) => {
    if (!fs.existsSync(p)) return;
    fs.readFileSync(p, "utf8").split("\n").forEach((line, i) => {
      // 允许 console.warn / console.error；禁止裸 console.log
      if (/\bconsole\.log\s*\(/.test(line) && !/^\s*(\/\/|\*)/.test(line)) {
        hits.push(`${path.basename(p)}:${i + 1}`);
      }
    });
  });
  assert(hits.length === 0, `命中 ${hits.length} 处：${hits.slice(0, 3).join(", ")}`);
  return "0 命中";
});

/* ---------- 5. 功能点存在性（对应 FR-01~FR-08、FR-10、FR-11；FR-09/12/13/14 由浏览器/CLI/移动端用例覆盖） ---------- */
const FEATURES = [
  { fr: "FR-01", name: "重复学号检测", test: (s) => /学号重复|duplicate/i.test(s) },
  { fr: "FR-02", name: "学号 8–12 位格式校验", test: (s) => /8\s*[-–]\s*12|\\d\{8,12\}/.test(s) },
  { fr: "FR-03", name: "专业缺省「未填写」", test: (s) => s.includes("未填写") },
  { fr: "FR-04", name: "导入汇总 成功/跳过", test: (s) => /跳过/.test(s) && /成功/.test(s) },
  { fr: "FR-05", name: "选项人数与占比", test: (s) => /占比|toFixed\(1\)/.test(s) },
  { fr: "FR-06", name: "正确率", test: (s) => s.includes("正确率") },
  { fr: "FR-07", name: "CSV 导出", test: (s) => /exportStatsCsv|导出\s*CSV|uFEFF/.test(s) },
  { fr: "FR-08", name: "空状态", test: (s) => /暂无作答/.test(s) },
  { fr: "FR-10", name: "课堂数据归档", test: (s) => /archiveClassroom|归档/.test(s) },
  { fr: "FR-11", name: "学号脱敏", test: (s) => /脱敏|maskStudentId|maskId/.test(s) },
];
FEATURES.forEach(({ fr, name, test }) => {
  check(`${fr} ${name}`, () => {
    assert(fs.existsSync(CF), "classflow.js 不存在");
    const src = [CF, ARCHIVE, CLOUD]
      .filter((p) => fs.existsSync(p))
      .map((p) => fs.readFileSync(p, "utf8"))
      .join("\n");
    assert(test(src), "未找到对应实现");
    return "已实现";
  });
});

/* ---------- 6. 文档与规范文件 ---------- */
check("数据入仓规范存在", () => {
  const p = path.join(__dirname, "..", "data", "classroom-data.spec.md");
  assert(fs.existsSync(p), "缺少 data/classroom-data.spec.md");
  const spec = fs.readFileSync(p, "utf8");
  ["目录结构", "字段", "频率", "隐私"].forEach((k) => {
    assert(spec.includes(k), `规范缺少「${k}」说明`);
  });
  return "四要素齐全";
});

/* ---------- 7. 纯函数单元测试（从 classflow.js 的 @testable 块抽取） ---------- */
check("纯函数单元测试 validateRoster", () => {
  assert(fs.existsSync(CF), "classflow.js 不存在");
  const src = fs.readFileSync(CF, "utf8");
  const m = src.match(
    /\/\* ===== @testable:start[\s\S]*?\*\/([\s\S]*?)\/\* ===== @testable:end ===== \*\//
  );
  assert(m, "未找到 @testable 标记块");
  const factory = new Function(m[1] + "\nreturn { validateRoster, STUDENT_ID_RE };");
  const { validateRoster } = factory();

  const res = validateRoster([
    { 学号: "2503408001", 姓名: "张三", 专业: "档案学" },
    { 学号: "2503408001", 姓名: "李四", 专业: "档案学" }, // 重复
    { 学号: "2503404", 姓名: "王五", 专业: "" },          // 位数非法
    { 学号: "2503408010", 姓名: "赵六", 专业: "" },        // 合法，专业空
  ]);

  assert(res.errors.length === 2, `应检出 2 个错误，实际 ${res.errors.length}`);
  assert(res.byType.duplicate === 1, "重复计数应为 1");
  assert(res.byType.format === 1, "格式错误计数应为 1");
  assert(res.added === 2 && res.skipped === 2, "成功 2 / 跳过 2");
  assert(
    res.rows.some((x) => x.专业 === "未填写"),
    "专业空值应填「未填写」"
  );
  assert(res.rows[0].专业 === "档案学", "原专业不应被改写");
  assert(res.all.length === 4, "异常行也应出现在 all 中供高亮");
  assert(res.all[0]._duplicate === true, "重复学号的首行也应标红");
  assert(res.all[1]._error && res.all[1]._error.firstLine === res.all[0]._line, "重复提示应指向首行行号");
  return "9 条断言通过";
});

/* ---------- 7b. 纯函数单元测试：A4 统计 ---------- */
check("纯函数单元测试 computeStats / statsCsv", () => {
  assert(fs.existsSync(CF), "classflow.js 不存在");
  const src = fs.readFileSync(CF, "utf8");
  const m = src.match(
    /\/\* ===== @testable:start[\s\S]*?\*\/([\s\S]*?)\/\* ===== @testable:end ===== \*\//
  );
  assert(m, "未找到 @testable 标记块");
  const factory = new Function(m[1] + "\nreturn { computeStats, statsCsv };");
  const { computeStats, statsCsv } = factory();

  const answers = [];
  for (let i = 0; i < 10; i++) {
    answers.push({ id: i + 1, display_name: "学生" + i, choice: i < 5 ? 0 : i < 7 ? 1 : i < 8 ? 2 : 3 });
  }
  const s = computeStats(answers, 0, 4);
  assert(s.total === 10, "10 人应计入 total");
  assert(JSON.stringify(s.counts) === "[5,2,1,2]", "计数应为 5/2/1/2");
  assert(JSON.stringify(s.pct) === "[50,20,10,20]", "占比应为 50/20/10/20");
  assert(s.correctRate === 50 && s.correctCount === 5, "正确率应为 50%（5/10）");
  assert(s.sumPct === 100, "占比合计必须为 100.0");

  const three = computeStats([
    { id: 1, display_name: "甲", choice: 0 },
    { id: 2, display_name: "乙", choice: 1 },
    { id: 3, display_name: "丙", choice: 2 },
  ], 0, 3);
  assert(JSON.stringify(three.pct) === "[33.4,33.3,33.3]", "3 人各 1 票应为 33.4/33.3/33.3（最大余数法）");
  assert(three.sumPct === 100, "占比合计必须为 100.0");

  const dup = computeStats([
    { id: 1, display_name: "张三", choice: 0 },
    { id: 2, display_name: "张三", choice: 1 },
  ], 1, 4);
  assert(dup.total === 1 && dup.duplicates === 1, "同一昵称应去重为 1 人、重复 1 份");
  assert(dup.counts[1] === 1 && dup.counts[0] === 0, "应取最后一次作答");

  const empty = computeStats([], 0, 4);
  assert(empty.total === 0 && empty.correctRate === null, "空作答不得报错，正确率应为 null");

  const csv = statsCsv({ id: 12, stem: "测试题干", options: ["甲", "乙", "丙", "丁"] }, s);
  assert(csv.charCodeAt(0) === 0xfeff, "CSV 应带 UTF-8 BOM");
  assert(csv.includes("题目编号") && csv.includes("50.0") && csv.includes("是"), "CSV 应含表头、占比与正确标记");
  assert(!csv.includes("undefined"), "CSV 不得出现 undefined");
  return "12 条断言通过";
});

/* ---------- 7c. A5 归档核心单测（独立脚本） ---------- */
check("A5 归档核心单测", () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, "archive.test.js")], { encoding: "utf8" });
  assert(r.status === 0, ((r.stderr || r.stdout || "").trim().split("\n").slice(-3).join(" ")) || "archive.test.js 失败");
  return "12 项断言通过";
});

/* ---------- 输出 ---------- */
const pad = (s, n) => s + " ".repeat(Math.max(0, n - [...s].reduce((a, c) => a + (c.charCodeAt(0) > 127 ? 2 : 1), 0)));
console.log(`\nClassFlow 自动化检查  →  目标目录：${SRC}\n`);
results.forEach((r) => {
  const label = r.ok ? "PASS" : r.soft ? "WARN" : "FAIL";
  console.log(`  ${label}  ${pad(r.name, 34)} ${r.detail}`);
});
const failed = results.filter((r) => !r.ok && !r.soft);
const warned = results.filter((r) => !r.ok && r.soft);
console.log(
  `\n合计 ${results.length} 项：通过 ${results.filter((r) => r.ok).length}，失败 ${failed.length}，警告 ${warned.length}\n`
);
if (failed.length) {
  console.log("失败项对应评分点，逐条修复后重跑。\n");
  process.exit(1);
}
if (warned.length) {
  console.log("警告项：本期未选该改进方向时可忽略，但需在文档中如实说明。\n");
}
