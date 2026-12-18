# 课堂过程数据入仓规范

> 对应 FR-09 / FR-10，被 `04-详细设计.md` §1.3 与 `07-部署交付.md` 引用。
> 一句话：**云端是工作区，仓库是账本**——课堂上用云端实时同步，课后把全过程脱敏后写入仓库。
> 实现：`archive-core.js`（浏览器与 Node 共用）、`tools/archive.js`（命令行）、教师端「归档本堂课」。

## 1. 目录结构

```
data/
└── <YYYY-MM-DD>-<课堂号>/
    ├── manifest.json      # 索引：课堂元信息、条数、文件字节数、隐私声明
    ├── roster.json        # 名单（学号、姓名已脱敏）
    ├── attendance.json    # 考勤状态与备注
    ├── danmaku.json       # 弹幕（含 visible 状态）
    ├── questions.json     # 题目（不含 answer_index）
    └── answers.json       # 答卷（作答人已脱敏）
```

- **一课堂一目录**，由教师端「归档本堂课」或 `node tools/archive.js` 生成。
- 同一课堂重复归档会**覆盖同名文件**；历史版本由 Git commit 保留，可用 `git log -p -- data/<课堂目录>` 追溯。
- 如需保留并行版本，把课堂目录名改为 `<日期>-<课堂号>-v2` 再归档。
- 公开仓库中，`data/` 内**不得出现完整学号、完整姓名与答案键**。

## 2. 字段规范

### 2.1 manifest.json

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `schema_version` | string | 字段版本，当前 `"1.0"` |
| `classroom_id` | string | `<YYYY-MM-DD>-<课堂号>`，经 `safeClassroomId()` 过滤 |
| `room_code` | string | 课堂号 |
| `title` | string | 课堂标题，可为空 |
| `teacher` | string | 教师昵称，按姓名规则脱敏（如 `测***`） |
| `started_at` / `ended_at` | string | ISO 8601；当前由归档时刻生成，`started_at` 可为空 |
| `generated_at` | string | 归档时间 |
| `generator` | string | `classflow-archive/1.0.0` |
| `counts` | object | `{roster, attendance, danmaku, questions, answers}` 条数 |
| `files` | object | 文件名 → `{bytes}`；文件 sha 由 Git commit 记录，不重复写 |
| `privacy` | object | `{student_id:"masked", name:"masked", answer_key:"excluded"}` |

### 2.2 roster.json

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `student_id_masked` | string | 掩码学号，保留前 2 后 2，长度不变；如 `9900000001` → `99******01` |
| `name` | string | 姓名掩码，保留首字；如 `张三` → `张*` |
| `major` | string | 专业，缺失时为 `"未填写"` |
| `row_no` | number | 名单中的序号（从 1 开始） |

### 2.3 attendance.json

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `student_id_masked` | string | 同上 |
| `status` | enum | `正常 / 请假 / 缺勤 / 迟到 / 早退 / 其他` |
| `remark` | string | 备注；不得写入身份证号、手机号等额外个人信息 |
| `marked_at` | string | 归档时统一写入的时间（当前实现不逐人记录点击时刻） |
| `row_no` | number | 名单序号 |

### 2.4 danmaku.json

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | number | 云端主键，用于排序与去重 |
| `nickname` | string | 昵称，按姓名规则脱敏 |
| `content` | string | 内容，≤200 字 |
| `visible` | boolean | 是否被教师隐藏 |
| `created_at` | string | ISO 8601 |

### 2.5 questions.json

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | number | 题目主键 |
| `stem` | string | 题干 ≤500 字 |
| `options` | string[] | 选项数组 |
| `published` | boolean | 是否仍在投放；已撤回题目也会归档 |
| `created_at` | string | ISO 8601 |

> **刻意不写 `answer_index`**：学生仓库是公开的，答案键一旦入仓，后续课堂的学生可直接从仓库反查。正确率只在教师端 `showStats()` 中计算，答案键由教师专用 `fetchAnswerKey()` 或本机缓存提供。
>
> 残余风险：`fetchAnswerKey()` 的角色判断在前端完成，不是服务端安全边界；详见 D4 §4。

### 2.6 answers.json

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `question_id` | number | 外键 → questions.id |
| `display_name` | string | 作答人昵称，按姓名规则脱敏 |
| `choice` | number | 选项下标 |
| `created_at` | string | ISO 8601 |

> 同一昵称的多次提交会**原样保留**在 `answers.json`（过程数据）；统计时由 `computeStats()` 按昵称去重取最后一次，并在界面显示重复份数。两者口径不同，文档中必须分别说明。

## 3. 生成方式、频率与冲突处理

| 项 | 约定 |
| --- | --- |
| 浏览器入口 | 教师端「互动」→「归档本堂课」→「写入本地 data/ 目录」或「下载归档包」 |
| 命令行 | `node tools/archive.js --input <快照.json> --out data` |
| 浏览器下载包 | `node tools/archive.js --from-bundle archive-<课堂号>.json --out data` |
| 触发频率 | 每堂课 ≥1 次；课中可多次，覆盖同名文件，Git 历史保留每次版本 |
| 提交方式 | 归档后 `git add data/<课堂目录> && git commit -m "chore(data): archive <课堂目录>"` |
| 冲突处理 | 不使用 GitHub Contents API 写归档；由 Git 的提交/合并处理，避免 PAT 进入前端 |
| 失败兜底 | 浏览器写入目录失败时自动改为下载归档包；本地文件不会丢 |
| 隐私门禁 | `archive-core.js` 的 `validateNoFullIds()` 扫描输出，命中 8–12 位连续数字即拒绝写入 |

## 4. 隐私边界

| 规则 | 说明 |
| --- | --- |
| 学号掩码 | 保留前 2 后 2，中间 `*`，长度不变；非标准学号统一 `***` |
| 姓名 / 昵称 | 保留首字，其余 `*` |
| 答案键 | 不写入公开仓库 |
| 最小必要 | 只归档统计与追溯必需字段，不采集 IP、设备指纹、地理位置 |
| 备注字段 | 教师手动填写；不得把身份证号、手机号、家庭住址等写入备注 |
| 删除权 | 当前未实现自动删除；如需删除，删除对应 `data/<课堂目录>` 并提交，Git 历史仍可追溯（需在课程规则允许范围内） |

## 5. 判卷人复核方式

```bash
# 1) 目录与文件（应为 6 个）
ls data/2026-12-11-DEMO01/

# 2) 隐私：应无 8–12 位连续数字
grep -oE '[0-9]{8,12}' data/2026-12-11-DEMO01/*.json

# 3) 答案键：应无输出
grep -n "answer_index" data/2026-12-11-DEMO01/questions.json

# 4) 版本可追溯
git log --oneline -- data/2026-12-11-DEMO01

# 5) 重新生成并与仓库文件比对
node tools/archive.js --input test/fixtures/classroom-snapshot.json --out /tmp/cf-archive-check
diff -r /tmp/cf-archive-check/2026-12-11-DEMO01 data/2026-12-11-DEMO01
```
