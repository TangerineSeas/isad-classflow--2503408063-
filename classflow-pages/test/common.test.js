#!/usr/bin/env node
/* Unit tests for the WorkBuddy-backed teacher/student page adapter.
   This uses an in-memory ClassFlowCloud mock; it does NOT prove real WorkBuddy Cloud access. */
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function makeCloud() {
  const db = { identity: null, questions: [], answers: [], danmaku: [], nextQ: 1, nextA: 1, nextD: 1 };
  const now = () => new Date().toISOString();
  const room = () => db.identity && db.identity.room;
  return {
    db,
    setIdentity(role, roomName, nickname) { db.identity = { role, room: roomName, nickname }; },
    getIdentity() { return db.identity; },
    clearIdentity() { db.identity = null; },
    checkTeacherCode(code) { return code === "isad-teacher-2026"; },
    async publishQuestion(q) {
      const row = {
        id: db.nextQ++, room: room(), stem: q.stem,
        options: JSON.stringify(q.options), published: true,
        answer_index: q.answer_index, created_at: now()
      };
      db.questions.push(row);
      return [row];
    },
    async fetchQuestions(sinceId) {
      return db.questions.filter((q) => q.room === room() && q.published && q.id > sinceId)
        .map((q) => ({ id: q.id, room: q.room, stem: q.stem, options: q.options, published: true, created_at: q.created_at }));
    },
    async fetchQuestionsForArchive() {
      return db.questions.filter((q) => q.room === room());
    },
    async withdrawQuestion(id) {
      const q = db.questions.find((x) => x.id === id);
      if (q) q.published = false;
      return q ? [q] : [];
    },
    async submitAnswer(questionId, choice) {
      const row = {
        id: db.nextA++, question_id: questionId, room: room(),
        display_name: db.identity.nickname, choice: choice, created_at: now()
      };
      db.answers.push(row);
      return [row];
    },
    async fetchAnswers(questionId) {
      return db.answers.filter((a) => a.room === room() && a.question_id === questionId);
    },
    async fetchAnswerKey(questionId) {
      const q = db.questions.find((x) => x.id === questionId);
      return q ? [{ id: q.id, answer_index: q.answer_index }] : [];
    },
    async sendDanmaku(text) {
      const row = { id: db.nextD++, room: room(), content: text, nickname: db.identity.nickname, visible: true, created_at: now() };
      db.danmaku.push(row);
      return [row];
    },
    async fetchDanmaku(sinceId, limit) {
      return db.danmaku.filter((d) => d.room === room() && d.id > sinceId)
        .slice(0, limit || 50).map((d) => ({ ...d }));
    },
    async hideDanmaku(id) {
      const d = db.danmaku.find((x) => x.id === id);
      if (d) d.visible = false;
      return d ? [{ id: d.id, visible: false }] : [];
    }
  };
}

async function main() {
  const cloud = makeCloud();
  const session = new Map();
  const context = {
    window: { ClassFlowCloud: cloud, CLASSFLOW_PAGES_BACKEND: "workbuddy" },
    sessionStorage: {
      getItem: (k) => (session.has(k) ? session.get(k) : null),
      setItem: (k, v) => session.set(k, String(v)),
      removeItem: (k) => session.delete(k)
    },
    location: { search: "" },
    URLSearchParams,
    console
  };
  vm.createContext(context);
  const code = fs.readFileSync(path.join(__dirname, "..", "common.js"), "utf8");
  vm.runInContext(code, context, { filename: "classflow-pages/common.js" });
  const live = context.window.ClassFlowLive;
  let passed = 0;
  function check(name, cond) {
    if (!cond) throw new Error(name);
    passed++;
    console.log("  PASS  " + name);
  }

  check("空课堂号被拒绝", (() => {
    try { live.setIdentity("teacher", "", "老师"); return false; } catch (e) { return true; }
  })());
  check("教师口令校验", live.checkTeacherCode("isad-teacher-2026") === true && live.checkTeacherCode("wrong") === false);

  live.setIdentity("teacher", "TESTROOM", "老师");
  await live.api("/api/publish", {
    room: "TESTROOM", stem: "需求分析的核心产出？",
    options: ["需求规格说明书", "项目计划", "测试报告"], answerIndex: 0
  });
  let state = await live.api("/api/state?room=TESTROOM&role=teacher");
  check("教师端能从云端适配器读到题目", state.question && state.question.stem === "需求分析的核心产出？" && state.question.answerIndex === 0);

  live.setIdentity("student", "TESTROOM", "学生A");
  state = await live.api("/api/state?room=TESTROOM&role=student&nickname=学生A");
  check("学生端看不到答案键和教师统计", state.question && state.question.answerIndex === undefined && state.stats === undefined);
  await live.api("/api/answer", { room: "TESTROOM", nickname: "学生A", questionId: state.question.id, choice: 0 });
  live.setIdentity("student", "TESTROOM", "学生B");
  await live.api("/api/answer", { room: "TESTROOM", nickname: "学生B", questionId: state.question.id, choice: 1 });
  live.setIdentity("teacher", "TESTROOM", "老师");
  state = await live.api("/api/state?room=TESTROOM&role=teacher");
  check("教师端统计 2 人、正确率 50%", state.stats.total === 2 && state.stats.valid === 2 && state.stats.correctRate === 50);

  live.setIdentity("student", "TESTROOM", "学生A");
  await live.api("/api/answer", { room: "TESTROOM", nickname: "学生A", questionId: state.question.id, choice: 1 });
  live.setIdentity("teacher", "TESTROOM", "老师");
  state = await live.api("/api/state?room=TESTROOM&role=teacher");
  check("同一昵称改选按最后一条答案统计", state.stats.total === 2 && state.stats.counts[0] === 0 && state.stats.counts[1] === 2);

  live.setIdentity("student", "TESTROOM", "学生A");
  await live.api("/api/danmaku", { room: "TESTROOM", nickname: "学生A", text: "老师，我选 B" });
  live.setIdentity("teacher", "TESTROOM", "老师");
  state = await live.api("/api/state?room=TESTROOM&role=teacher");
  check("教师端能看到弹幕", state.danmaku.length === 1 && state.danmaku[0].text === "老师，我选 B");
  await live.api("/api/danmaku/hide", { room: "TESTROOM", id: state.danmaku[0].id });
  live.setIdentity("student", "TESTROOM", "学生A");
  state = await live.api("/api/state?room=TESTROOM&role=student&nickname=学生A");
  check("隐藏弹幕后学生端看不到", state.danmaku.length === 0);

  check("云端模式拒绝结束课堂接口", await (async () => {
    try { await live.api("/api/end", { room: "TESTROOM" }); return false; } catch (e) { return true; }
  })());

  live.clearIdentity();
  check("退出后拒绝读取课堂", await (async () => {
    try { await live.api("/api/state?room=TESTROOM&role=student"); return false; } catch (e) { return true; }
  })());

  console.log("\nClassFlow 独立页面云端适配器 mock 测试：通过 " + passed + " 项（非真实 WorkBuddy）\n");
}

main().catch((err) => {
  console.error("\nClassFlow 独立页面适配器测试失败：" + err.message + "\n");
  process.exit(1);
});
