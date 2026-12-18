#!/usr/bin/env node
/**
 * A5 归档核心单元测试（不依赖浏览器、不访问云端）
 * 运行：node test/archive.test.js
 */
"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const archive = require("../archive-core.js");

const fixturePath = path.join(__dirname, "fixtures", "classroom-snapshot.json");
const snapshot = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
const result = archive.buildArchive(snapshot);

let passed = 0;
function ok(name, fn){
  try {
    fn();
    passed++;
    console.log("  PASS  " + name);
  } catch(e){
    console.error("  FAIL  " + name + " → " + e.message);
    process.exitCode = 1;
  }
}

console.log("\nA5 归档核心单元测试\n");

ok("学号掩码保留前 2 后 2，且长度不变", () => {
  const masked = archive.maskStudentId("9900000001");
  assert.strictEqual(masked, "99******01");
  assert.strictEqual(masked.length, "9900000001".length);
  assert(!masked.includes("000000"));
});

ok("非标准学号不保留可识别片段", () => {
  assert.strictEqual(archive.maskStudentId("—3"), "***");
  assert.strictEqual(archive.maskStudentId(""), "");
});

ok("姓名掩码保留首字", () => {
  assert.strictEqual(archive.maskName("张三"), "张*");
  assert.strictEqual(archive.maskName("欧阳修"), "欧**");
  assert.strictEqual(archive.maskName(""), "");
});

ok("课堂目录名阻止路径穿越", () => {
  assert.strictEqual(archive.safeClassroomId("../../etc/passwd"), "etc-passwd");
  assert.strictEqual(archive.safeClassroomId("2026-12-11-DEMO01"), "2026-12-11-DEMO01");
});

ok("生成 6 个 JSON 文件", () => {
  const names = Object.keys(result.files).sort();
  assert.deepStrictEqual(names, [
    "answers.json", "attendance.json", "danmaku.json",
    "manifest.json", "questions.json", "roster.json"
  ]);
});

ok("清单包含版本、课堂号、计数与隐私声明", () => {
  assert.strictEqual(result.manifest.schema_version, "1.0");
  assert.strictEqual(result.manifest.classroom_id, "2026-12-11-DEMO01");
  assert.strictEqual(result.manifest.counts.roster, 6);
  assert.strictEqual(result.manifest.counts.answers, 11);
  assert.strictEqual(result.manifest.privacy.answer_key, "excluded");
});

ok("公开产物不含正确答案下标", () => {
  assert(!result.files["questions.json"].includes("answer_index"), "questions.json 不得含 answer_index");
  const q = JSON.parse(result.files["questions.json"]);
  assert.strictEqual(q[0].options.length, 4);
  assert.strictEqual(q[1].published, false, "已撤回题目也应归档");
});

ok("学号、姓名、答卷人全部脱敏", () => {
  const roster = JSON.parse(result.files["roster.json"]);
  assert.strictEqual(roster[0].student_id_masked, "99******01");
  assert.strictEqual(roster[0].name, "张*");
  assert.strictEqual(roster[3].major, "未填写");
  const answers = JSON.parse(result.files["answers.json"]);
  assert.strictEqual(answers[0].display_name, "张*");
});

ok("考勤状态与备注完整保留", () => {
  const attendance = JSON.parse(result.files["attendance.json"]);
  assert.strictEqual(attendance[1].status, "缺勤");
  assert.strictEqual(attendance[1].remark, "病假已报备");
  assert.strictEqual(attendance[2].status, "迟到");
});

ok("隐私门禁：输出中无 8–12 位连续数字", () => {
  const check = archive.validateNoFullIds(result.files);
  assert.strictEqual(check.ok, true, JSON.stringify(check.hits));
});

ok("隐私门禁能识别泄漏的完整学号", () => {
  const bad = archive.validateNoFullIds({ "bad.json": '{"sid":"9900000001"}' });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.hits[0].match, "9900000001");
});

ok("同一份快照重复生成结果稳定（不依赖当前时间）", () => {
  const a = archive.buildArchive(snapshot);
  const b = archive.buildArchive(snapshot);
  assert.strictEqual(a.files["manifest.json"], b.files["manifest.json"]);
});

console.log("\n合计 " + passed + " 项断言通过\n");
