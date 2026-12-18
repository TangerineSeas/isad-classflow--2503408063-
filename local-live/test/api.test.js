#!/usr/bin/env node
/* API-level integration test for the local-live server */
"use strict";

const assert = require("node:assert/strict");
const http = require("node:http");
const { createLocalLiveServer, resetAllRooms } = require("../server.js");

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

async function main() {
  resetAllRooms();
  const server = createLocalLiveServer();
  const port = await listen(server);
  const base = "http://127.0.0.1:" + port;
  const room = "TESTROOM";
  let passed = 0;

  async function json(path, options) {
    const res = await fetch(base + path, options);
    let data = {};
    try { data = await res.json(); } catch (e) {}
    return { status: res.status, data };
  }

  function check(name, cond, detail) {
    if (!cond) throw new Error(name + (detail ? "：" + detail : ""));
    passed++;
    console.log("  PASS  " + name);
  }

  try {
    const health = await json("/api/health");
    check("服务器健康检查", health.status === 200 && health.data.ok === true);

    let state = await json("/api/state?room=" + room + "&role=student&nickname=Alice");
    check("初始无题目", state.status === 200 && state.data.question === null);

    let pub = await json("/api/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        room, stem: "需求分析阶段的核心产出是什么？",
        options: ["需求规格说明书", "项目计划", "测试报告", "用户手册"],
        answerIndex: 0
      })
    });
    check("教师发布题目", pub.status === 200 && pub.data.ok === true && pub.data.questionId === 1);

    state = await json("/api/state?room=" + room + "&role=student&nickname=Alice");
    check("学生端看到题目", state.status === 200 && state.data.question &&
      state.data.question.stem === "需求分析阶段的核心产出是什么？" &&
      state.data.question.options.length === 4);
    check("学生端看不到答案键", state.data.question.answerIndex === undefined &&
      state.data.stats === undefined && state.data.myAnswer === null);

    const teacher0 = await json("/api/state?room=" + room + "&role=teacher");
    check("教师端看到答案键", teacher0.status === 200 &&
      teacher0.data.question && teacher0.data.question.answerIndex === 0);

    let ans = await json("/api/answer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, nickname: "Alice", questionId: 1, choice: 0 })
    });
    check("Alice 提交答案", ans.status === 200 && ans.data.ok === true &&
      ans.data.state.myAnswer && ans.data.state.myAnswer.choice === 0);

    ans = await json("/api/answer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, nickname: "Bob", questionId: 1, choice: 1 })
    });
    check("Bob 提交答案", ans.status === 200 && ans.data.ok === true);

    let teacher = await json("/api/state?room=" + room + "&role=teacher");
    check("教师端统计 2 人", teacher.data.stats.total === 2 &&
      teacher.data.stats.counts[0] === 1 && teacher.data.stats.counts[1] === 1 &&
      teacher.data.stats.correctRate === 50);
    check("教师端看到学生答案", teacher.data.stats.answers.length === 2);

    ans = await json("/api/answer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, nickname: "Alice", questionId: 1, choice: 1 })
    });
    teacher = await json("/api/state?room=" + room + "&role=teacher");
    check("同一昵称改选只计最后一次",
      ans.data.state.myAnswer.choice === 1 &&
      teacher.data.stats.total === 2 &&
      teacher.data.stats.counts[0] === 0 && teacher.data.stats.counts[1] === 2);

    let dm = await json("/api/danmaku", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, nickname: "Alice", text: "老师，这道题我选 B" })
    });
    check("学生发送弹幕", dm.status === 200 && dm.data.ok === true && dm.data.danmaku.id === 1);

    teacher = await json("/api/state?room=" + room + "&role=teacher");
    check("教师端看到弹幕", teacher.data.danmaku.length === 1 &&
      teacher.data.danmaku[0].text === "老师，这道题我选 B");

    const student = await json("/api/state?room=" + room + "&role=student&nickname=Alice");
    check("学生端看到弹幕", student.data.danmaku.length === 1);

    let hide = await json("/api/danmaku/hide", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, id: 1 })
    });
    check("教师隐藏弹幕", hide.status === 200 && hide.data.ok === true);
    teacher = await json("/api/state?room=" + room + "&role=teacher");
    const studentAfterHide = await json("/api/state?room=" + room + "&role=student&nickname=Alice");
    check("隐藏后教师看到标记、学生看不到",
      teacher.data.danmaku[0].visible === false && studentAfterHide.data.danmaku.length === 0);

    let wd = await json("/api/withdraw", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room })
    });
    check("教师撤回题目", wd.status === 200 && wd.data.ok === true);
    teacher = await json("/api/state?room=" + room + "&role=teacher");
    const afterWithdraw = await json("/api/state?room=" + room + "&role=student&nickname=Alice");
    check("撤回后学生端不再显示题目", teacher.data.question === null && afterWithdraw.data.question === null);

    const other = await json("/api/state?room=OTHER&role=teacher");
    check("不同课堂号隔离", other.status === 200 && other.data.question === null && other.data.danmaku.length === 0);

    const badPublish = await json("/api/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, stem: "坏题目", options: ["只有一个"], answerIndex: 0 })
    });
    check("非法选项数量被拒绝", badPublish.status === 400 && badPublish.data.ok === false);

    const badAnswer = await json("/api/answer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, nickname: "Alice", questionId: 1, choice: 0 })
    });
    check("无题目时拒绝答题", badAnswer.status === 400 && badAnswer.data.ok === false);

    let pub2 = await json("/api/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, stem: "结束课堂测试题", options: ["A1", "B2"], answerIndex: 1 })
    });
    check("可发布第二题", pub2.status === 200 && pub2.data.questionId === 2);
    await json("/api/answer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, nickname: "Alice", questionId: 2, choice: 1 })
    });
    const endRes = await json("/api/end", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room })
    });
    check("教师结束课堂并返回汇总", endRes.status === 200 && endRes.data.state.ended === true &&
      endRes.data.state.summary && endRes.data.state.summary.totalQuestions === 2 &&
      endRes.data.state.summary.totalAnswers === 3);
    teacher = await json("/api/state?room=" + room + "&role=teacher");
    check("结束后教师看到汇总", teacher.data.ended === true &&
      teacher.data.summary.questions.length === 2 && teacher.data.question === null);
    const studentEnded = await json("/api/state?room=" + room + "&role=student&nickname=Alice");
    check("结束后学生端显示已结束", studentEnded.data.ended === true && studentEnded.data.question === null);
    const afterEnd = await json("/api/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, stem: "结束后不能发布", options: ["A", "B"], answerIndex: 0 })
    });
    check("结束后拒绝继续发题", afterEnd.status === 400 && afterEnd.data.ok === false);

    let reset = await json("/api/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room })
    });
    check("清空课堂", reset.status === 200 && reset.data.ok === true);
    teacher = await json("/api/state?room=" + room + "&role=teacher");
    check("清空后无题目/弹幕、结束状态被重置", teacher.data.question === null &&
      teacher.data.danmaku.length === 0 && teacher.data.ended === false);

    console.log("\n本地互动 API 测试：通过 " + passed + " 项\n");
  } finally {
    await close(server);
    resetAllRooms();
  }
}

main().catch((err) => {
  console.error("\n本地互动 API 测试失败：" + err.message + "\n");
  process.exit(1);
});
