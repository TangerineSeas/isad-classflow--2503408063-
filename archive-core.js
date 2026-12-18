/* ===========================================================
   ClassFlow Archive Core · 课堂过程数据入仓核心
   浏览器：window.ClassFlowArchive
   Node  ：require("./archive-core.js")
   设计原则：
   1) 只输出可读文本 JSON，一课堂一目录，不覆写历史；
   2) 学号、姓名、昵称、答卷人统一脱敏；
   3) 正确答案不进入公开仓库（避免学生从仓库反查答案）；
   4) 同一份代码供浏览器与 CLI 使用，保证两条路径产物一致。
   =========================================================== */
(function(root, factory){
  if(typeof module === "object" && module.exports){
    module.exports = factory();
  }else{
    root.ClassFlowArchive = factory();
  }
})(typeof self !== "undefined" ? self : this, function(){
  "use strict";

  var SCHEMA_VERSION = "1.0";
  var GENERATOR = "classflow-archive/1.0.0";

  function trim(v){ return String(v == null ? "" : v).trim(); }
  function asArray(v){ return Array.isArray(v) ? v : []; }
  function pick(o, keys){
    for(var i = 0; i < keys.length; i++){
      var v = o ? o[keys[i]] : undefined;
      if(v !== undefined && v !== null && v !== "") return v;
    }
    return "";
  }
  function pad(n){ return n < 10 ? "0" + n : String(n); }
  function localDate(d){
    d = d || new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  /** 学号掩码：保留前 2 后 2，中间替换为 *（如 2503408001 → 25******01） */
  function maskStudentId(id){
    var s = trim(id);
    if(!s) return "";
    if(/^\d{8,12}$/.test(s)){
      return s.slice(0, 2) + new Array(Math.max(1, s.length - 3)).join("*") + s.slice(-2);
    }
    /* 非标准学号（如 —3、含字母）不保留可识别片段 */
    return "***";
  }

  /** 姓名/昵称掩码：保留首字，其余替换为 *（如 张三 → 张*） */
  function maskName(name){
    var s = trim(name);
    if(!s) return "";
    if(s === "（未填）" || s === "未填写") return s;
    var chars = Array.from ? Array.from(s) : s.split("");
    if(chars.length <= 1) return chars[0] + "*";
    return chars[0] + new Array(chars.length).join("*");
  }

  /** 课堂目录名：只允许中英文、数字、下划线、短横线 */
  function safeClassroomId(value){
    var s = trim(value).replace(/[^0-9A-Za-z\u4e00-\u9fa5_-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
    return s.slice(0, 60) || "classroom";
  }

  function parseOptions(raw){
    if(Array.isArray(raw)) return raw.map(trim).filter(Boolean);
    try {
      var a = JSON.parse(raw || "[]");
      return Array.isArray(a) ? a.map(trim).filter(Boolean) : [];
    } catch(e){ return []; }
  }

  function normalizeRoster(roster){
    return asArray(roster).map(function(s, i){
      return {
        student_id_masked: maskStudentId(pick(s, ["学号", "student_id", "studentId", "sid"])),
        name: maskName(pick(s, ["姓名", "name"])),
        major: trim(pick(s, ["专业", "major"])) || "未填写",
        row_no: i + 1
      };
    });
  }

  function normalizeAttendance(roster, markedAt){
    return asArray(roster).map(function(s, i){
      var status = trim(pick(s, ["状态", "status"])) || "正常";
      return {
        student_id_masked: maskStudentId(pick(s, ["学号", "student_id", "studentId", "sid"])),
        status: ["正常", "请假", "缺勤", "迟到", "早退", "其他"].indexOf(status) > -1 ? status : "其他",
        remark: trim(pick(s, ["备注", "remark", "note"])),
        marked_at: markedAt,
        row_no: i + 1
      };
    });
  }

  function normalizeDanmaku(list){
    return asArray(list).map(function(d){
      return {
        id: parseInt(d.id, 10) || 0,
        nickname: maskName(pick(d, ["nickname", "display_name", "昵称"])),
        content: trim(d.content).slice(0, 200),
        visible: d.visible !== false,
        created_at: trim(d.created_at)
      };
    });
  }

  function normalizeQuestions(list){
    return asArray(list).map(function(q){
      return {
        id: parseInt(q.id, 10) || 0,
        stem: trim(q.stem).slice(0, 500),
        options: parseOptions(q.options),
        published: q.published !== false,
        created_at: trim(q.created_at)
        /* 刻意不写 answer_index：公开仓库不得出现答案键 */
      };
    });
  }

  function normalizeAnswers(list){
    return asArray(list).map(function(a){
      return {
        question_id: parseInt(a.question_id, 10) || 0,
        display_name: maskName(pick(a, ["display_name", "nickname", "姓名"])),
        choice: parseInt(a.choice, 10),
        created_at: trim(a.created_at)
      };
    });
  }

  function buildArchive(snapshot){
    snapshot = snapshot || {};
    var generatedAt = trim(snapshot.generatedAt) || new Date().toISOString();
    var roomCode = trim(snapshot.roomCode) || "ISAD";
    var classroomId = safeClassroomId(snapshot.classroomId || (localDate() + "-" + roomCode));
    var roster = asArray(snapshot.roster);
    var danmaku = asArray(snapshot.danmaku);
    var questions = asArray(snapshot.questions);
    var answers = asArray(snapshot.answers);

    var files = {
      "roster.json": normalizeRoster(roster),
      "attendance.json": normalizeAttendance(roster, trim(snapshot.markedAt) || generatedAt),
      "danmaku.json": normalizeDanmaku(danmaku),
      "questions.json": normalizeQuestions(questions),
      "answers.json": normalizeAnswers(answers)
    };

    var fileText = {};
    Object.keys(files).forEach(function(name){
      fileText[name] = JSON.stringify(files[name], null, 2) + "\n";
    });

    var manifest = {
      schema_version: SCHEMA_VERSION,
      classroom_id: classroomId,
      room_code: roomCode,
      title: trim(snapshot.title),
      teacher: maskName(snapshot.teacher),
      started_at: trim(snapshot.startedAt),
      ended_at: trim(snapshot.endedAt),
      generated_at: generatedAt,
      generator: GENERATOR,
      counts: {
        roster: files["roster.json"].length,
        attendance: files["attendance.json"].length,
        danmaku: files["danmaku.json"].length,
        questions: files["questions.json"].length,
        answers: files["answers.json"].length
      },
      files: {},
      privacy: {
        student_id: "masked",
        name: "masked",
        answer_key: "excluded"
      }
    };
    Object.keys(fileText).forEach(function(name){
      manifest.files[name] = { bytes: BufferByteLength(fileText[name]) };
    });
    fileText["manifest.json"] = JSON.stringify(manifest, null, 2) + "\n";

    return {
      classroomId: classroomId,
      directory: "data/" + classroomId,
      files: fileText,
      manifest: manifest
    };
  }

  /* 浏览器没有 Buffer；UTF-8 字节数用 TextEncoder 计算 */
  function BufferByteLength(text){
    if(typeof TextEncoder !== "undefined"){
      return new TextEncoder().encode(text).length;
    }
    return unescape(encodeURIComponent(text)).length;
  }

  /** 隐私门禁：扫描输出中是否残留 8–12 位连续数字（完整学号） */
  function validateNoFullIds(files){
    var hits = [];
    Object.keys(files || {}).forEach(function(name){
      var text = String(files[name] || "");
      var re = /\d{8,12}/g, m;
      while((m = re.exec(text))){
        hits.push({file: name, match: m[0]});
        if(hits.length >= 10) return;
      }
    });
    return {ok: hits.length === 0, hits: hits};
  }

  return {
    SCHEMA_VERSION: SCHEMA_VERSION,
    GENERATOR: GENERATOR,
    maskStudentId: maskStudentId,
    maskName: maskName,
    safeClassroomId: safeClassroomId,
    parseOptions: parseOptions,
    buildArchive: buildArchive,
    validateNoFullIds: validateNoFullIds
  };
});
