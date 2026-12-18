# CHANGELOG

> 格式：每次改动记录**改动文件 / 改动原因 / 验证命令 / 验证结果**四要素。
> 版本号遵循语义化版本。提交 hash 来自本机 `git log`；未 push 到 GitHub 前，hash 只在本地有效。

## [1.5.0] - 2026-12-18

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `tools/archive.js` | `--from-bundle` 只允许 6 个固定归档文件名，拒绝路径穿越 |
| `archive-core.js` | 修正学号掩码注释示例（行为未改） |
| `classflow.js` | 个人化：`GH_REPO` 指向学生仓库；`ghReady()` 仍保留占位符/生产仓库保护 |
| `test/demo/03`、`test/demo/05` | 新增 `?real=1` 真实下载模式；自动模式仍捕获 Blob |
| `test/demo/03`、`test/demo/05` | A4/A5 异常分支与 Blob 捕获轮询，修复 headless 假失败 |
| `test/check.js` | 敏感信息检查注释改为 NFR-07；FR-09/10 误标修正为 FR-10/11 |
| D1–D8、README、D7/D8 | 个人化、D7 时间日志、D8 原始 Web 截图与审查记录 |

### 改动原因

A5 CLI 归档包文件名可路径穿越；个人化后需要把 `GH_REPO` 指向学生仓库；A4/A5 演示页默认拦截下载，手动验收需真实下载；自动化脚本的 FR 编号与 D2 不一致；D7/D8 补齐个人时间日志与 4 张原始 Web 对话关键截图。

### 验证命令

```bash
node --check classflow.js
node --check classflow-cloud.js
node --check archive-core.js
node test/check.js
node test/archive.test.js
node test/mobile-cdp.js
# 03-答题统计.html?real=1 / 05-课堂数据归档.html?real=1 / 06-上传保护.html
```

### 验证结果

- `node test/check.js`：25 项 → 24 通过 / 0 失败 / 1 已知 WARN；
- `node test/archive.test.js`：12 项通过；
- `node test/mobile-cdp.js`：375×667、40.0px、PASS；
- `03?real=1`/`05?real=1` 标题为“已请求真实下载”；`06` 个人化后为“已配置学生仓库，未提交”；
- 恶意归档包退出 1、完整学号包退出 2；合法 bundle `diff -r` 一致。

### 对应提交

`5d16032`、`aca26af`、`2e9a941`、`ae6ba12`，`e3560d2 docs: 完成个人化、D7/D8 证据与审查修正`。

## [1.4.0] - 2026-12-11

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `classflow.js` | 上传 409 重取 sha 重试一次（`uploadWithRetry`）；`putOnline` 错误带 `status` |
| `classflow.js` | 375px 移动端样式（`ensureMobileStyles`）：`.cf-btn`/`.cf-modal-close` ≥40px，`.cf-tool` 44px |
| `classflow.js` | `urlRoom()` 读取 `?room=` 并预填课堂号 |
| `test/mobile-cdp.js` | 新增 CDP 真实 375×667 视口测试（绕过 headless 最小 500px） |
| `test/demo/06`、`07`、`08`、`09`、`10`、`11` | 上传保护、五类入口回归、移动端、500 行性能、课堂号预填、考勤持久化 |

### 改动原因

对应 D2 FR-14、NFR-05、D4 §2.1 的失败重试、D6 兼容/安全用例。原上传遇 409 直接失败；375px 用 `--window-size` 是假测试（实际 `innerWidth=500`）；课堂号只能手填。

### 验证命令

```bash
node --check classflow.js
node test/check.js
node test/mobile-cdp.js
# 浏览器：test/demo/06/07/08/09/10/11
```

### 验证结果

- `node test/check.js`：25 项 → 24 通过 / 0 失败 / 1 警告（遗留明文口令）。
- `node test/mobile-cdp.js`：375×667、按钮 40.0px、`scrollWidth=375`，PASS。
- 演示标题：06 `OK: 上传保护已生效（未配置有效学生仓库）`；07 `OK: 五类入口均可打开`；09 `OK: 500 行 <0.1ms`；10 `OK: ?room 已预填 DEMO01`；11 `OK: 刷新后仍为缺勤`。
- 409 重试：代码已加，**未真实触发**（无测试仓库/PAT）。

### 对应提交

`cf8ed87 feat(classflow): 增加上传 409 重试、375px 适配与 ?room 预填`

## [1.4.1] - 2026-12-11

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `classflow.js` | `ghReady()` 增加生产仓库黑名单 `DSDH-Python/ISAD`、`DSDH-ar/ISAD`；即使误填也不放行 |
| `classflow.js` | 上传保护文案改为“未配置有效的学生仓库”，同时覆盖占位符与生产仓库两种情况 |
| `test/demo/06-上传保护.html` | 自适应两种状态：未配置 → 检查禁用/无请求；已配置 → 检查学生仓库/未提交 |
| `test/demo/11-考勤持久化.html` | 新增 v1.0 考勤刷新回归 |

### 改动原因

`personalize.py` 替换 `GH_REPO` 后，原来的 demo 06 仍假设“未配置”，会误报失败；同时 `ghReady()` 只检查 `owner/repo` 格式，若误填生产仓库仍会放行。本提交补黑名单与自适应测试，确保“配置后仍不写生产”。

### 验证命令

```bash
node --check classflow.js
node test/check.js
# 未配置状态：test/demo/06
# 已配置状态（临时副本 + personalize.py）：test/demo/06
# 考勤：test/demo/11
```

### 验证结果

- 未配置：headless 标题 `OK: 上传保护已生效（未配置有效学生仓库）`。
- 已配置（临时副本，`zhangsan/isad-classflow-2503408001`）：标题 `OK: 已配置学生仓库，未提交`；弹窗无生产仓库。
- 考勤：headless 标题 `OK: 刷新后仍为缺勤`。
- `node test/check.js`：24 通过 / 1 已知 WARN / 0 失败。

### 对应提交

`f182362 fix(classflow): 上传保护拒绝生产仓库并补考勤回归页`

## [1.3.0] - 2026-12-11

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `archive-core.js` | 新增归档核心：`maskStudentId`、`maskName`、`safeClassroomId`、`buildArchive`、`validateNoFullIds` |
| `tools/archive.js` | 新增 CLI：`--input` / `--from-bundle` / `--out` / `--dry-run`；输出 6 个 JSON；隐私门禁失败非 0 退出 |
| `classflow.js` | 教师端新增「归档本堂课」：读取云端 → 预览 → 写本地 `data/` / 下载归档包；动态加载 `archive-core.js` |
| `classflow-cloud.js` | 新增 `fetchQuestionsForArchive()`（含已撤回、无答案键） |
| `data/2026-12-11-DEMO01/*.json` | 用虚构 fixture 生成的 6 个归档文件 |
| `data/classroom-data.spec.md` | 入仓规范：目录、字段、频率、覆盖策略、隐私、复核命令 |
| `test/archive.test.js`、`test/demo/05` | 归档核心单测 + 浏览器预览 |

### 改动原因

对应 D1 P1、D2 FR-10～FR-12、D4 §1.3/§2。原系统名单/考勤只存 `localStorage`，课堂过程数据不入仓。A5 把名单/考勤/弹幕/题目/答卷脱敏后写成 6 个 JSON，走本地目录 + Git，避免 PAT 进前端；同时用 `validateNoFullIds()` 阻止完整学号进入公开仓库。答案键**不写入公开仓库**，避免后续课堂反查。

### 验证命令

```bash
node --check archive-core.js
node test/archive.test.js
node tools/archive.js --input test/fixtures/classroom-snapshot.json --out data
node test/check.js
```

### 验证结果

- `node test/archive.test.js`：12 项断言通过（掩码、目录安全、6 文件、无答案键、隐私门禁、可复现）。
- `node tools/archive.js`：名单 6 / 考勤 6 / 弹幕 5 / 题目 2 / 答卷 11；6 个文件共 5.02 KB；隐私门禁 PASS；答案键 excluded。
- `node test/check.js`：FR-10/FR-11 从 FAIL 转为 PASS；总 24 通过 / 1 警告。
- 浏览器演示 `05-课堂数据归档.html`：标题 `OK: 归档预览与下载包已生成`；归档包 6 个文件、无 `answer_index`、学号 `99******01`。
- 截图：`TC-11-课堂数据归档预览.png`。

### 对应提交

`d838872 feat(classflow): 完成 A1 名单校验、A4 统计增强与 A5 课堂数据归档`
（A1/A4/A5 在同一功能 commit 中，便于现场一次演示；CHANGELOG 按版本拆分记录。）

### 复核补充（2026-12-11，A5）

| 项 | 内容 |
| --- | --- |
| 改动文件 | `tools/archive.js`：`--from-bundle` 只允许 6 个固定文件名，拒绝 `../` 等路径穿越；`archive-core.js`：修正学号掩码注释示例；`test/demo/05-课堂数据归档.html`：固定 800ms 捕获改为轮询（仅测试页） |
| 改动原因 | 归档包可能来自下载文件，原 CLI 直接 `path.join(target, n)` 写文件名，恶意/损坏包可写出目标目录；注释 `2503408001 → 25****01` 与实际长度不符；演示页固定等待在 headless 下有竞态 |
| 验证命令 | `node --check tools/archive.js`；`node tools/archive.js --dry-run`；恶意 bundle / 完整学号 bundle / 合法 bundle 三组 CLI；`node test/archive.test.js`；`node test/check.js`；`05-课堂数据归档.html` |
| 验证结果 | 合法 dry-run PASS；恶意文件名 `../evil.json` 退出 1 且未创建文件；含完整学号 bundle 退出 2 且未写入；合法 bundle `diff -r` 与 `data/2026-12-11-DEMO01` 一致；浏览器标题 `OK: 归档预览与下载包已生成`；单测 12 项通过；`test/check.js` 24 通过 / 1 已知 WARN / 0 失败 |
| 建议提交 | `fix(archive): 校验归档包文件名并修正脱敏注释`（生产代码改动）；`test(a5): 增加归档包异常捕获轮询`（仅测试页） |

## [1.2.0] - 2026-12-11

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `classflow.js` | 新增 `computeStats()`、`statsCsv()`、`showStats()` 重写、`ensureA4Styles()`、`downloadText()` |
| `classflow-cloud.js` | 新增 `fetchAnswerKey(questionId)`（教师端；select `id, answer_index`） |
| `classflow.js` | 发布题目时缓存 `answerKeys[id]`；统计页显示重复份数、正确率、合计 100.0%、空状态 |
| `test/check.js` | 新增 `computeStats/statsCsv` 12 条断言；FR-05～FR-08 检查 |
| `test/demo/03-答题统计.html` | 10 人 stub 数据；CSV Blob 捕获；空状态 query |

### 改动原因

对应 D1 P4、D2 FR-05～FR-08。原 `showStats()` 硬编码 4 个选项、用 `Math.round`（3 人等分时 99%）、无正确率/CSV/空状态，且分母取行数，重复提交会虚增正确率。A4 用最大余数法保证合计 100.0%，按昵称去重取最后一次，正确率只在教师端读取答案键；CSV 带 BOM 防 Excel 乱码。

### 验证命令

```bash
node --check classflow.js
node test/check.js
# 浏览器（需先 python3 -m http.server 8765）
# 03-答题统计.html / ?empty=1
```

### 验证结果

- `test/check.js`：`computeStats/statsCsv` 12 条断言通过；FR-05～FR-08 PASS。
- 10 人 A6/B2/C1/D1、正确答案 A：界面显示 60/20/10/10、正确率 60.0%（6/10）、合计 100.0%；headless 标题 `OK: 统计与 CSV 已渲染`。
- 空状态：headless 标题 `OK: 空状态已渲染`，无报错。
- CSV：Blob 捕获到 `题目编号`、`60.0`、`是`，无 `undefined`。
- 截图：`TC-07-答题统计.png`、`TC-08-答题统计空状态.png`。

### 对应提交

`d838872 feat(classflow): 完成 A1 名单校验、A4 统计增强与 A5 课堂数据归档`

### 复核补充（2026-12-11，仅测试页）

| 项 | 内容 |
| --- | --- |
| 改动文件 | `test/demo/03-答题统计.html`（**生产代码 `classflow.js`/`classflow-cloud.js` 未改**） |
| 改动原因 | 原演示页固定等待 400ms 捕获 CSV Blob，headless 下存在竞态，会出现假失败 `FAIL: CSV 内容不完整`；同时补答案键缺失、统计接口失败两个异常分支 |
| 验证命令 | `node test/check.js`；浏览器打开 `03-答题统计.html`、`?empty=1`、`?nokey=1`、`?fail=1` |
| 验证结果 | 四个标题均通过：`OK: 统计与 CSV 已渲染`、`OK: 空状态已渲染`、`OK: 答案键缺失已提示`、`OK: 统计接口失败已提示`；`test/check.js` 24 通过 / 1 已知 WARN / 0 失败 |
| 手动下载 | `03`/`05` 默认拦截 Blob 捕获；新增 `?real=1` 放行真实 CSV/归档包下载。手动验收用 `03-答题统计.html?real=1`、`05-课堂数据归档.html?real=1`；自动测试仍用无参数模式 |
| 对应提交 | `test(demo): 增加真实下载模式`（hash 见 git log） |

## [1.1.0] - 2026-12-11

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `classflow.js` | 新增 `validateRoster()` 纯函数区（`@testable` 标记块） |
| `classflow.js` | 重写 `renderPreview()`：逐行高亮异常行、显示行号与问题清单、两行重复都标红 |
| `classflow.js` | 重写 `confirmImport()`：先全量校验再写入，输出成功/跳过汇总 |
| `classflow.js` | 重写 `showImportSuccess()`：展示「成功 N 行 / 跳过 M 行」与分类明细 |
| `classflow.js` | 新增 `ensureA1Styles()`：样式自包含，不改动全站 `style.css` |
| `test/check.js` | 新增 `@testable` 块抽取式单元测试（9 条断言） |
| `test/demo/01`、`02` | 浏览器演示页，路径改为根目录 `../../classflow.js` |

### 改动原因

对应 D1 P5、D2 FR-01～FR-04。原实现存在三处静默失败：重复学号被 `confirmImport()` 直接 `return` 丢弃、专业为空保持空串、汇总只报成功数；且只高亮后出现的重复行，与 US-01“两行均高亮”不一致。A1 改为先全量校验 → 两行标红（首行保留、后一行跳过）→ 汇总分类。

### 验证命令

```bash
node --check classflow.js
node test/check.js
# 浏览器：test/demo/01-导入校验预览.html、02-确认导入汇总.html
```

### 验证结果

- `test/check.js`：`validateRoster` 9 条断言通过；FR-01～FR-04 PASS。
- 6 行样例 → 「识别到 6 行 · 成功 4 行 / 跳过 2 行（学号重复 1、格式非法 1）」；第 3、4 行均红，首行“重复”标签；第 5 行格式非法；第 6 行专业“未填写”。
- 预览表头只出现一个“行”（修复重复表头）。
- 截图：`TC-03-04-05-导入校验预览.png`、`TC-01-导入汇总成功与跳过.png`。

### 对应提交

`d838872 feat(classflow): 完成 A1 名单校验、A4 统计增强与 A5 课堂数据归档`

## [1.0.0] - 2026-12-11

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `html教材/`、`pages/`、`app.js`、`style.css`、`vendor/`、`index.html`、`选课名单.json` | 从课程仓库复制最小运行集（不含 `2026作业空间/`、`images/`、`media/`） |
| `classflow.js`、`classflow-cloud.js` | v1.0 原文件，作为基线 commit |

### 改动原因

建立可复核的 Git 基线；后续功能 commit 可直接 `git diff eabcea8..HEAD` 查看改动。

### 验证命令

```bash
git show eabcea8:classflow.js > /tmp/baseline-classflow.js
node --check /tmp/baseline-classflow.js
git show eabcea8:classflow-cloud.js > /tmp/baseline-classflow-cloud.js
node --check /tmp/baseline-classflow-cloud.js
```

### 验证结果

- 基线 `classflow.js` / `classflow-cloud.js` 经 `node --check` 通过（`BASELINE_SYNTAX_OK`）。
- 基线 commit `eabcea8` 成功创建；站点最小运行集 3.7 MB。
- 未复制他人作业目录 `2026作业空间/`、`images/` 88 MB、`media/` 64 MB；`html教材/` 页面可运行，配图缺失不影响 ClassFlow 功能（见 D7 §1.3）。

### 对应提交

`eabcea8 chore: 导入 ClassFlow v1.0 站点基线（不含他人作业与媒体资源）`

## [Unreleased]

### 待办（2026-12-18）

- [x] 已通过 GitHub 网页上传 100 个文件（`96120f6` 及后续状态更新）；**正式 git push、现场演示、Issue 仍待完成**
- [x] D8 4 张关键 Web 截图已补；完整导出仍待补（非完整）
- [ ] 真实 PAT 上传、真实云端 RLS/42501、Edge、File System Access 真目录（待验证）
- [ ] 演示时间/地点/验证人（待填）
