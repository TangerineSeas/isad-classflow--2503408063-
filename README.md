# isad-classflow--2503408063-

> 《信息系统分析与设计》期末上机考试 —— **面向真实课堂的 ClassFlow 系统优化与完善**
>
> - 姓名：周爱凡
> - 学号：2503408063
> - GitHub：<https://github.com/TangerineSeas>
> - 选题：**A1 名单导入健壮性 + A4 答题统计增强 + A5 课堂数据入仓**
> - 覆盖方向：**方向 1（过程化课堂数据保存在 GitHub 仓库）**、**方向 2（公平与智能）**

## 1. 这是什么

以课程仓库 `DSDH-ar/ISAD`（commit `e2ac5f5`）的 v1.0 静态站点为基线，保留原生 JavaScript / HTML / CSS 架构，完成三项增量优化：

| 改进 | 解决的问题 | 主要证据 |
| --- | --- | --- |
| **A1 名单导入健壮性** | 重复学号静默跳过、非法学号无提示、专业空、汇总缺跳过数 | `validateRoster()`、TC-01/03/04/05、两张导入截图 |
| **A4 答题统计增强** | 无占比/正确率/CSV/空状态；重复提交虚增正确率 | `computeStats()`、`statsCsv()`、TC-07/09/10 |
| **A5 课堂数据入仓** | 名单/考勤/弹幕/题目/答卷不入仓；换设备即丢 | `archive-core.js`、`tools/archive.js`、`data/2026-12-11-DEMO01/` |

另外完成了**上传保护**（`GH_REPO` 学生仓库 + `ghReady()`；个人化后指向实际仓库，仍拒绝占位符/生产仓库）和**375px 移动端适配**（真实视口测试，按钮 ≥40px）。

## 2. 快速运行

无需构建、无需安装依赖：

```bash
cd isad-classflow--2503408063-
python3 -m http.server 8765
# 浏览器打开：
# http://127.0.0.1:8765/html教材/index.html
```

页面右下角是 ClassFlow 悬浮条：**名单 / 互动 / 弹幕 / 练习 / 上传**。
首次打开时若名单为空，点「名单」可粘贴/选择文件导入；导入后自动生成 `选课名单.json` 并下载。

> 仓库**未包含**课程仓库的 `images/`（88 MB）、`media/`（64 MB）与 `2026作业空间/`（他人作业）。
> 因此教材章节页的配图/视频可能显示为空白，但页面结构、导航与 ClassFlow 功能不受影响；
> 完整教材资源见课程仓库 <https://github.com/DSDH-ar/ISAD>。

## 3. 测试与复核

```bash
# 1) 三个 JS 语法
node --check classflow.js
node --check classflow-cloud.js
node --check archive-core.js

# 2) 自动检查：语法 / 敏感信息 / FR 存在性 / 纯函数单测 / A5 单测
node test/check.js
# 期望：25 项 → 24 通过 / 1 警告（已知明文口令）/ 0 失败

# 3) 归档核心单测
node test/archive.test.js
# 期望：12 项断言通过

# 4) 归档 CLI（生成/校验 data/）
node tools/archive.js --dry-run
node tools/archive.js --input test/fixtures/classroom-snapshot.json --out data

# 5) 375×667 真实视口（需先起 8765 服务）
node test/mobile-cdp.js
```

浏览器演示页（可重复取证，均为本地 stub，不访问生产云端）：

```text
http://127.0.0.1:8765/test/demo/01-导入校验预览.html
http://127.0.0.1:8765/test/demo/02-确认导入汇总.html
http://127.0.0.1:8765/test/demo/03-答题统计.html
http://127.0.0.1:8765/test/demo/03-答题统计.html?empty=1
http://127.0.0.1:8765/test/demo/05-课堂数据归档.html
http://127.0.0.1:8765/test/demo/06-上传保护.html
http://127.0.0.1:8765/test/demo/07-五类入口回归.html
http://127.0.0.1:8765/test/demo/08-移动端375.html
```

页面标题会变成 `OK: ...` 或 `FAIL: ...`；无头命令见 `test/demo/README.md`。

## 4. 目录结构

```
.
├── 01-规划与可行性.md          # D1
├── 02-需求分析.md              # D2
├── 03-总体设计.md              # D3
├── 04-详细设计.md              # D4
├── 05-实施成果/                # D5：说明 + screenshots/
├── 06-测试报告.md              # D6
├── 07-部署交付.md              # D7
├── 08-AI交互过程证明.md        # D8 正文
├── 08-AI交互过程证明/          # D8 原始会话记录
├── CHANGELOG.md
├── html教材/ pages/            # 课程数字教材页面（最小运行集）
├── app.js style.css            # 课程原有样式/交互
├── vendor/                     # 本地 xlsx 解析库 + WorkBuddy SDK
├── classflow.js                # 悬浮条主逻辑（A1/A4/A5/上传保护）
├── classflow-cloud.js          # 云端数据层（新增答案键/归档查询）
├── archive-core.js             # 归档核心（浏览器/Node 共用）
├── tools/
│   ├── archive.js              # 归档 CLI
│   └── personalize.py          # 本地替换学号/姓名/GitHub 账号
├── data/
│   ├── classroom-data.spec.md  # 入仓字段规范
│   └── 2026-12-11-DEMO01/      # 虚构课堂的 6 个归档 JSON（证据）
└── test/
    ├── check.js                # 自动检查
    ├── archive.test.js         # 归档单测
    ├── mobile-cdp.js           # 375px 真实视口测试
    ├── fixtures/               # 虚构课堂快照
    └── demo/                   # 浏览器演示/取证页
```

## 5. 课堂数据如何进入仓库

1. 教师端「互动」→「归档本堂课」；
2. 「生成预览」确认名单/考勤/弹幕/题目/答卷条数与目录；
3. 「写入本地 data/ 目录」（选择仓库根目录）或「下载归档包」；
4. 在仓库根目录提交：

```bash
git add data/2026-12-11-DEMO01
git commit -m "chore(data): archive 2026-12-11-DEMO01"
```

- 路径：`data/<YYYY-MM-DD>-<课堂号>/`
- 文件：`manifest / roster / attendance / danmaku / questions / answers`（6 个）
- 隐私：学号 `99******01`、姓名 `张*`、答案键**不写入**公开仓库、`validateNoFullIds()` 门禁
- 版本：同一课堂重复归档覆盖同名文件，Git 历史保留
- 详细字段见 [`data/classroom-data.spec.md`](data/classroom-data.spec.md)

## 6. 当前状态（如实）

| 项 | 状态 |
| --- | --- |
| A1/A4/A5 代码与浏览器演示 | **已完成**，本机实测 |
| 自动检查 / 归档单测 / 375px | **已完成**，有运行输出 |
| Git 基线 + 功能 commit | **本地已完成**（含 `eabcea8`…`e3560d2` 及合并/状态 commit；远端为网页上传（`96120f6` 及后续状态更新），两侧历史不一致） |
| 文档 D1–D8 | **已完成并本地提交**（`e3560d2`；已网页上传） |
| AI 记录 D8 | **会话 02/03 + 4 张原始 Web 截图已记录**；完整导出待补；现场演示记录待补 |
| GitHub 建仓、push、Issue 提交 | 仓库已创建/Public 并网页上传；**正式 git push、现场演示、Issue 待完成** |
| 课堂现场演示与验证 | **待你完成**（D7 有清单） |
| 真实 PAT 上传 / 真实云端 RLS / Edge | **未验证**（避免凭据与生产风险） |
| A3 教师身份 | **未实施**（明文口令仍在，D6 D-05 登记） |
| PPT / 数字教材嵌入 | **未实施** |

> 不要在没有你确认的情况下把“待完成”改成“已完成”。D8 会记录哪些操作是 AI 助手在本机执行、哪些需要你本人完成。

## 7. 个人化

已完成个人化：姓名周爱凡、学号 2503408063、GitHub `TangerineSeas`、仓库 `https://github.com/TangerineSeas/isad-classflow--2503408063-`。

如需在其他环境重建，可运行：

```bash
python3 tools/personalize.py --id 你的学号 --name 你的姓名 --github 你的GitHub账号
```

然后按 D7 完成现场演示与 Issue（仓库已创建并网页上传，正式 Git push 仍待完成）。

## 7.1 本地互动演示（老师验收用，非正式云架构）

没有测试课堂号时，使用独立的本地演示服务器，不连接 WorkBuddy、不写生产数据：

```bash
node local-live/server.js
```

**原主站点本地模式（推荐）**：

```text
http://localhost:8787/html教材/index.html?live=local&room=LOCAL01
```

保留原 ClassFlow 悬浮条和教师/学生面板，只把数据层切到本地服务器；学生先选选项再“确认提交”，教师可“结束课堂”并查看整堂课汇总。独立教师/学生页面、局域网访问和测试方法见 [`local-live/README.md`](local-live/README.md)。

> 这个模块仅用于本地验收，**不替换正式 D1–D8 的 WorkBuddy 云端架构**；它也不能证明真实云端 RLS/42501 已验证。

## 7.2 独立教师端/学生端页面（公共 MQTT 演示后端）

为验收准备的独立静态页面：

```text
/teacher/   教师端
/student/   学生端
```

独立演示页默认使用公共 MQTT 演示 broker，不需要本机服务器或临时隧道。部署到 GitHub Pages 后地址为：

```text
https://<用户名>.github.io/<仓库名>/teacher/
https://<用户名>.github.io/<仓库名>/student/
```

页面说明、限制和 mock 测试见 [`classflow-pages/README.md`](classflow-pages/README.md)。

> 本独立演示页统一使用公共 MQTT 演示后端；已在本地验证 MQTT 流程、规则、名单/课次考勤、设备改绑和页面 UI。公开 broker 无鉴权，只适用于课堂演示。

当前 MQTT 演示页面已加入：在线人数与在线名单、公开规则/积分排行榜/操作流水、课次时间窗签到/签退、迟到/早退/请假/缺勤、教师端名单文件上传（Excel/CSV/JSON）、答题正确、弹幕问答（全部关键词、首次命中排序、前20%结算）、弹幕按昵称分色和命中标记。规则与限制见 [`classflow-pages/README.md`](classflow-pages/README.md)。

新增 `/projector/?room=...` 教材投影页：原教材 iframe + MQTT 学生弹幕飘动层；教师端顶部有“投影”入口。界面已按上课动线重排：教师端“开课/互动/弹幕/记录”，学生端“答题/弹幕/我的”；学生进入后顶部直接签到，首次签到可自动创建本次课堂；教师可手动标记出勤/迟到/早退/请假/病假/缺勤和备注；弹幕会飘动显示；学生可在“我的”发起换设备申请；页面顶部保留教材入口。按老师代码部分模仿了可编辑积分规则、课次时间窗考勤、名单/设备绑定（演示级）、教师浏览器本地持久化/JSON 备份和有效弹幕统计（m 分钟 / n 名不同学生 / 同内容）；“相同内容前20%热门组加分”未迁移。

## 8. AI 使用声明

本项目在代码、测试与文档撰写中使用了生成式 AI（DeepSeek Harness / `deepseek-flash`）辅助。
完整的提问原文、回复要点、人机分工、采纳/修改/弃用理由与核验记录见
[`08-AI交互过程证明.md`](08-AI交互过程证明.md) 与 `08-AI交互过程证明/` 原始记录。
**所有 AI 生成内容均需人工核验；未实际执行的操作在文档中标记为“待验证/未执行”。**

测试数据全部为虚构（学号 `9900000001`—`9900000006` 等），未使用真实学生名单；
未把真实名单、学号、PAT 或云端密钥输入公共 AI 服务。

## 9. 许可

课程页面、样式与教材内容的版权见根目录 [`LICENSE`](LICENSE)；本仓库仅用于课程考核，不构成对外发布。
