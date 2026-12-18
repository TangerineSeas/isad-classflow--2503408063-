# 05 实施成果说明

> 阶段五｜25 分（A 项 16 + B 质量 5 + C 版本管理 4）
> 本目录是**实施说明与截图索引**；源文件在仓库根目录，可直接运行，不再复制一份到 `05-实施成果/`，避免两份代码不一致。

## 1. 文件清单（均在仓库根目录）

| 文件 | 行数 | 状态 | 说明 |
| --- | --- | --- | --- |
| `classflow.js` | 1807 | 修改 | A1 名单校验/预览/汇总；A4 统计/CSV/空状态；A5 归档入口；上传保护与 409 重试；375px 样式；`?room=` 预填 |
| `classflow-cloud.js` | 240 | 修改 | 新增 `fetchAnswerKey()`、`fetchQuestionsForArchive()`；保留原 8 个云端方法 |
| `archive-core.js` | 225 | 新增 | 归档核心：掩码、6 个 JSON、隐私门禁；浏览器/Node 共用 |
| `tools/archive.js` | 123 | 新增 | 归档 CLI：`--input` / `--from-bundle` / `--out` / `--dry-run` |
| `test/check.js` | 240 | 新增 | 语法、敏感信息、FR 存在性、纯函数单测、A5 单测 |
| `test/archive.test.js` | 110 | 新增 | A5 归档核心 12 条断言 |
| `test/mobile-cdp.js` | 144 | 新增 | 真实 375×667 视口测试（CDP，绕过 headless 500px 限制） |
| `test/demo/*.html` | 10 个页面 | 新增 | 可重复的浏览器演示/取证页（本地 stub，不访问生产） |
| `test/fixtures/classroom-snapshot.json` | — | 新增 | 虚构课堂快照（6 名假学生、5 弹幕、2 题、11 答卷） |
| `data/2026-12-11-DEMO01/` | 6 个 JSON | 新增 | 由 CLI 从 fixture 生成的真实归档产物 |
| `data/classroom-data.spec.md` | — | 新增 | 入仓字段、掩码、频率、隐私、复核命令 |

> 基线文件是 commit `eabcea8` 中的 `classflow.js`/`classflow-cloud.js`；当前实现是 commit `2e9a941`（含 `aca26af` 测试与 `5d16032` 的 A5 CLI 修复）。
> `style.css` 保持 v1.0 原样；375px 样式由 `classflow.js` 的 `ensureMobileStyles()` 注入，不修改全站 CSS。

## 2. A1 名单导入健壮性（8 分）

| 评分要求 | 实现位置 | 验证方式 | 状态 |
| --- | --- | --- | --- |
| 重复学号检测并高亮 | `validateRoster()`：`firstBySid` 记录首行；重复行 `_error`，首行 `_duplicate` | 两行均 `<tr class="cf-row-error">`；首行带“重复”标签 | ✅ |
| 学号 8–12 位、行号提示 | `STUDENT_ID_RE = /^\d{8,12}$/`；错误对象带 `line` | 7 位学号提示“第 5 行…” | ✅ |
| 专业为空填“未填写”并标注 | `validateRoster()`：专业为空时填“未填写”；`renderPreview()` 加 `cf-inferred` | 橙色虚线下划线 | ✅ |
| 汇总“成功 N / 跳过 M” | `confirmImport()` 按 `res.added/res.skipped/skippedExisting` 统计；`showImportSuccess()` 展示 | 6 行样例 → 成功 4 / 跳过 2（重复 1、格式 1） | ✅ |
| 误判正常数据 | 仅格式/重复触发；合法学号不标红 | `test/check.js` 断言原专业/合法行不被改写 | ✅ |

**修复的两个细节**

1. 原实现只高亮后出现的重复行，与 US-01“两行均高亮”不一致；现改为两行都标红，首行保留并打“重复”标签，后一行跳过。
2. 预览表头 `headRow1/headRow2` 都渲染“行”，出现重复列；现用 `rowspan=2`，只保留一个“行”表头，并把列映射下拉框包进 `<th>`（合法表格结构）。

**证据**

- `05-实施成果/screenshots/TC-03-04-05-导入校验预览.png`
- `05-实施成果/screenshots/TC-01-导入汇总成功与跳过.png`
- `test/check.js` 的 `validateRoster` 9 条断言
- `test/demo/01-导入校验预览.html`、`02-确认导入汇总.html`（headless 标题 `OK`）

## 3. A4 答题统计增强（8 分）

| 评分要求 | 实现位置 | 验证方式 | 状态 |
| --- | --- | --- | --- |
| 各选项人数 + 占比 | `computeStats()`：按昵称去重、计数、最大余数法 `pct` | 10 人 A6/B2/C1/D1 → 60/20/10/10，合计 100.0 | ✅ |
| 正确率 | `computeStats()` + `fetchAnswerKey()`；失败回退本机 `answerKeys` 缓存 | 正确答案 A → 60.0%（6/10） | ✅ |
| CSV 导出 | `statsCsv()` + `downloadText()`；`\uFEFF` BOM | headless 捕获 Blob，含表头/60.0/“是”，无 `undefined` | ✅ |
| 空状态 | `showStats()`：`stats.total === 0` 渲染 `.cf-empty-state` | 0 作答标题 `OK: 空状态已渲染`，无报错 | ✅ |
| 重复作答口径 | `computeStats()` 按 `display_name` 取 `id` 最大的一次；界面显示“重复 N 份” | 2 条同名 → 1 人、重复 1；纯函数断言 | ✅ |

**关键设计**

- 正确率所需 `answer_index` **不放进 `fetchQuestions()` 的 select**；新增 `fetchAnswerKey(qid)`，仅前端 `role==="teacher"` 时调用。
- 这是**前端层**限制，不是服务端安全边界；答案键失败时显示“答案键未获取”，不伪造正确率（D4 §4.3）。
- 占比用最大余数法，解决原 `Math.round` 在 3 人等分时合计 99% 的问题；分母为去重后的有效作答人数。

**证据**

- `TC-07-答题统计.png`、`TC-08-答题统计空状态.png`
- `test/check.js` 的 `computeStats/statsCsv` 12 条断言
- `test/demo/03-答题统计.html`（headless 标题 `OK: 统计与 CSV 已渲染` / `OK: 空状态已渲染`）

## 4. A5 课堂数据入仓（8 分）

| 评分要求 | 实现位置 | 验证方式 | 状态 |
| --- | --- | --- | --- |
| 名单/弹幕/题目/答卷入仓 | `archive-core.js` / `buildArchive()`；6 个 JSON | `data/2026-12-11-DEMO01/` 实际存在 | ✅ |
| 路径/字段/频率/冲突/隐私规范 | `data/classroom-data.spec.md` | 目录、字段、Git 覆盖策略、掩码、门禁 | ✅ |
| 可运行脚本 + 实测输出 | `tools/archive.js` | `node tools/archive.js --dry-run` 输出计数/门禁 PASS | ✅ |
| 浏览器入口 | 教师端「归档本堂课」→ 预览/写目录/下载包 | `TC-11` 截图；headless 标题 `OK: 归档预览与下载包已生成` | ✅ |
| 学号脱敏 | `maskStudentId()` / `maskName()` | `99******01` / `张*`；`validateNoFullIds()` PASS | ✅ |
| 答案键不入公开仓库 | `normalizeQuestions()` 不写 `answer_index` | `grep answer_index data/.../questions.json` 无输出 | ✅ |
| 失败兜底 | 目录写入失败 → 下载归档包；CLI `--from-bundle` | 演示页捕获归档包；CLI 支持 `--from-bundle` | ✅ |
| CLI 文件安全 | `tools/archive.js` 只允许 6 个固定文件名，拒绝 `../` | 恶意 bundle 退出 1，未写出目标目录 | ✅ |

**数据流**：教师端读取云端 → `buildArchive()` 掩码/生成 → 写本地 `data/<课堂>/` 或下载包 → `git add/commit`。归档不经过 GitHub Contents API，因此不需要 PAT。

**证据**

- `TC-11-课堂数据归档预览.png`
- `data/2026-12-11-DEMO01/` 6 个 JSON
- `test/archive.test.js` 12 条断言
- `node tools/archive.js --from-bundle` 可复现（见 D6 TC-15）
- 恶意文件名/完整学号 bundle 被拒绝（见 D6 TC-23/TC-24）

## 5. B 成果质量与兼容性（5 分）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 三个 JS 语法 | `node --check classflow.js && node --check classflow-cloud.js && node --check archive-core.js` | 通过，退出码 0 |
| 自动检查 | `node test/check.js` | 25 项：24 通过 / 1 警告（遗留明文口令）/ 0 失败 |
| A5 单测 | `node test/archive.test.js` | 12 项断言通过 |
| 375px | `node test/mobile-cdp.js` | 375×667，按钮 40.0px，无横向溢出，PASS |
| 无 `console.log` | `test/check.js` 第 4 项 | 0 命中（允许 `console.warn/error`） |
| 五类入口回归 | `test/demo/07-五类入口回归.html` | headless 标题 `OK: 五类入口均可打开` |
| 原五类数据功能 | 名单导入（A1 demo）、考勤（代码未改状态事件）、上传（保护路径）、弹幕/练习（入口回归） | 入口级通过；**真实云端互动/真实 GitHub 上传未测**（见 §7） |

> **不能宣称“全部原功能已回归”**：D6 只把有运行证据的项写成通过；考勤数据级、真实云端、真实 PAT 上传仍为待验证。

## 6. C 版本管理与数据留存（4 分）

### 6.1 Git commit

```text
eabcea8 chore: 导入 ClassFlow v1.0 站点基线（不含他人作业与媒体资源）
d838872 feat(classflow): 完成 A1 名单校验、A4 统计增强与 A5 课堂数据归档
cf8ed87 feat(classflow): 增加上传 409 重试、375px 适配与 ?room 预填
f182362 fix(classflow): 上传保护拒绝生产仓库并补考勤回归页
5d16032 fix(archive): 校验归档包文件名并修正脱敏注释
aca26af test(a4,a5): 补充异常演示并修复捕获竞态
2e9a941 test(demo): 增加真实下载模式
ae6ba12 test(evidence): 补充学生浏览器截图与 CSV
e3560d2 docs: 完成个人化、D7/D8 证据与审查修正
```

- 基线 commit 只含课程站点最小运行集（`html教材/`、`pages/`、`app.js`、`style.css`、`vendor/`、v1.0 两个 JS）。
- 功能 commit 含三个 JS、测试、工具、归档样例、截图。
- 后续文档/部署 commit 见 `CHANGELOG.md` 与 `git log`。

### 6.2 课堂数据入仓

| 项 | 约定 |
| --- | --- |
| 路径 | `data/<YYYY-MM-DD>-<课堂号>/` |
| 文件 | `manifest / roster / attendance / danmaku / questions / answers` 共 6 个 |
| 格式 | UTF-8 JSON，2 空格缩进，`schema_version="1.0"` |
| 频率 | 每堂课 ≥1 次；课中可多次，覆盖同名文件，Git 历史保留版本 |
| 字段 | 见 `data/classroom-data.spec.md` §2 |
| 隐私 | 学号 `99******01`、姓名 `张*`、答案键排除、门禁扫描 |
| 提交 | `git add data/<课堂> && git commit -m "chore(data): archive <课堂>"` |

## 7. 未完成 / 不宣称的部分

| 项 | 状态 | 说明 |
| --- | --- | --- |
| A3 教师身份 | **未实施** | 明文口令仍在 `classflow-cloud.js:17`；D6 D-05 登记 |
| 云同步失败降级/可见性补拉 | **未实施** | D6 D-04；A2 不选 |
| 云端 `UNIQUE` 约束 | **仅设计** | 无 DDL 权限；统计层去重已实现 |
| 真实云端 RLS 42501 | **未复现** | 无云端写权限；D6 标记待真实课堂验证 |
| 真实 GitHub PAT 上传 | **未执行** | 避免凭据风险；`ghReady()` 保护路径已测；待用户仓库/测试 PAT |
| Edge 浏览器 | **未实测** | Chrome 158 实测；NFR-07 标“部分验证” |
| PPT / 数字教材嵌入 | **未实施** | 方向 3/4 未选 |

## 8. 截图索引

| 文件 | 对应 | 说明 |
| --- | --- | --- |
| `TC-00-数字教材运行.png` | 站点运行 | 真实 `html教材/index.html`，右下角 ClassFlow |
| `TC-01-导入汇总成功与跳过.png` | A1 汇总 | 6 行 → 成功 4 / 跳过 2 |
| `TC-03-04-05-导入校验预览.png` | A1 预览 | 两行重复均标红、格式非法、专业未填写 |
| `TC-06-500行性能.png` | 性能 | 500 行识别成功 |
| `TC-07-答题统计.png` | A4 统计 | 10 人、60.0%、合计 100.0%、CSV 按钮 |
| `TC-08-答题统计空状态.png` | A4 空状态 | “暂无作答” |
| `TC-11-课堂数据归档预览.png` | A5 预览 | 6 类计数、答案键排除、门禁 PASS |
| `TC-13-375px移动端.png` | 移动端 | 375×667 真实视口 |
| `TC-14-上传保护.png` | 上传保护（个人化前） | 未配置仓库时显示“上传已禁用”；个人化后 demo 06 为“已配置学生仓库，未提交” |
| `screenshots/student/`（12 张） | 学生实测 | 学生本人浏览器/终端截图，覆盖 TC-01/02/03/04/05/07/09/10/11/14/16/21/22/26 |
| `csv/答题统计-题目12.csv` | CSV 产物 | 学生用 `?real=1` 实际下载，WPS 打开截图见 `student-TC-26-CSV-WPS.png` |

> 前 9 张为 headless Chrome 实际渲染；`student/` 为学生本人实测截图，不是手绘/示意；命令见 `test/demo/README.md` 与 D6。
