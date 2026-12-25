# CHANGELOG

> 格式：每次改动记录**改动文件 / 改动原因 / 验证命令 / 验证结果**四要素。
> 版本号遵循语义化版本。提交 hash 来自本机 `git log`；未 push 到 GitHub 前，hash 只在本地有效。

## [1.15.0] - 2026-12-25

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `projector/index.html` | 新增教材投影页：iframe 原教材 + MQTT 弹幕飘动层 + 课堂号输入/连接/暂停/清屏/全屏 |
| `teacher/index.html` | 顶部增加“投影”入口，自动带当前课堂号 |
| `classflow-pages/test/projector.test.js` | 2 项教材投影弹幕测试 |
| `README.md`、`classflow-pages/README.md` | 更新投影模式说明 |

### 改动原因

用户希望教师投影原教材时能看到新学生端发出的弹幕；此前原教材和 MQTT 页面是两套链路。

### 验证命令

```bash
node classflow-pages/test/projector.test.js
node classflow-pages/test/mqtt-ia.test.js
node test/check.js
```

### 说明

- 投影页只订阅 `classflow-pages/<课堂号>/public`，学生仍在新 `/student/` 发弹幕；
- 教师端“投影”会自动带当前课堂号，也可以手动输入课堂号；
- 教师页面仍需保持打开作为汇总端；
- 投影页不是修改原教材，原教材 `html教材/index.html` 保持原样；
- 支持暂停新弹幕、清屏和全屏。

## [1.14.0] - 2026-12-25

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `teacher/index.html` | 开课页每名学生增加出勤/迟到/早退/请假/病假/缺勤按钮和备注；无课次也可先点人工考勤；补 MQTT 重连状态提示；教材入口 |
| `student/index.html` | 顶部签到条始终显示且首次进入可签到；增加换设备按钮；弹幕飘动层；教材入口；修复改绑等待提示的变量顺序问题 |
| `classflow-pages/common.js` | 首次签到自动创建本次课堂；教师人工考勤接口；考勤动作记录课次；MQTT 断线重连/重新订阅；学生设备标识轮换 |
| `classflow-pages/style.css` | 弹幕飘动层样式 |
| `classflow-pages/test/mqtt-first-signin.test.js` | 4 项进入即签到测试 |
| `classflow-pages/test/mqtt-manual-attendance.test.js` | 5 项人工考勤/备注测试 |
| `classflow-pages/test/mqtt-rebind-button.test.js` | 4 项学生端改绑按钮测试 |
| 其他测试/文档 | 补充弹幕飘动、教材入口、动线说明 |

### 改动原因

用户指出：名单导入后没有出勤/缺勤/病假/备注按钮；弹幕应该飘动；最早的教学材料入口不见了；学生看不到签到按钮；学生不知道怎么换绑；MQTT 出现“已连接但发送提示尚未连接”。

### 验证命令

```bash
node classflow-pages/test/mqtt-first-signin.test.js
node classflow-pages/test/mqtt-manual-attendance.test.js
node classflow-pages/test/mqtt-rebind-button.test.js
node classflow-pages/test/mqtt-ia.test.js
node classflow-pages/test/mqtt-features.test.js
node test/check.js
```

### 说明

- 学生进入后顶部签到条始终显示；教师完全没有课次时，第一次签到自动创建“本次课堂”；
- 人工考勤按钮无需先创建课次，点击会自动创建本次课堂；
- “病假”按“请假”规则计分；“人工迟到”暂不自动触发累计两次迟到扣分；
- 弹幕在页面顶部飘动，同时保留弹幕列表；
- 学生可在“我的”里点“更换设备（申请改绑）”，或直接在新设备用同一学号姓名进入；
- 教材仍在 `html教材/index.html`，页面顶部新增“教材”入口；
- MQTT 断线后会等待重连、重新订阅并更新连接徽标；公共 broker 仍可能出现网络波动。

## [1.13.0] - 2026-12-25

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `student/index.html` | 学生进入后顶部始终显示签到/签退条；教师未建课次时首次签到可自动开课；已有课次但不在时间窗时禁用并说明 |
| `classflow-pages/common.js` | 首次签到且教师没有任何课次时自动创建“本次课堂” |
| `teacher/index.html` | 未导入名单时也显示出勤记录 |
| `classflow-pages/test/mqtt-first-signin.test.js` | 4 项首次进入立即签到测试 |
| `classflow-pages/README.md` | 更新学生端签到动线 |

### 改动原因

用户指出学生进入后看不到签到/签退按钮，先要寻找入口。原因是顶部考勤条只在已有当前课次时显示。现改为学生进入后始终显示；教师未开课时允许第一次签到自动创建本次课堂。

### 验证命令

```bash
node classflow-pages/test/mqtt-first-signin.test.js
node classflow-pages/test/mqtt-ia.test.js
node classflow-pages/test/mqtt-features.test.js
node test/check.js
```

### 说明

- 已有课次但不在签到时间窗时不会自动再开课，按钮会禁用；
- 教师已创建课次后仍按原有课次/时间窗规则执行；
- 自动创建的课次名为“本次课堂”，教师端可在“开课”看到。

## [1.12.0] - 2026-12-25

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `teacher/index.html` | 标签重排为“开课/互动/弹幕/记录”；互动合并发题、统计、弹幕问答；记录包含规则/排行/流水；新增统计 CSV、记录 CSV |
| `student/index.html` | 标签改为“答题/弹幕/我的”；签到/签退移到顶部课次条；问答提示移到弹幕；隐藏设备编号，未填学号时不再把姓名当学号 |
| `classflow-pages/style.css` | 保持顶部签到条/移动端布局 |
| `classflow-pages/test/mqtt-ia.test.js` | 9 项教师端/学生端动线测试 |
| `README.md`、`classflow-pages/README.md` | 更新动线、导出和演示说明 |

### 改动原因

按评审意见调整课堂动线：教师先开课再互动，学生有课次时顶部直接签到，积分/记录不再混入弹幕问答；补统计 CSV 和记录 CSV；同时去掉学生端设备编号显示，并清理独立演示页的 WorkBuddy 文案。

### 验证命令

```bash
node classflow-pages/test/mqtt-ia.test.js
node classflow-pages/test/mqtt-features.test.js
node classflow-pages/test/mqtt-course.test.js
node classflow-pages/test/mqtt-roster-upload.test.js
node test/check.js
```

### 说明

- 教师端默认进入“开课”；
- 学生端签到/签退按钮在顶部，只有存在当前课次时出现；
- 统计 CSV 和记录 CSV 都在教师端；
- 独立页面已不再显示 WorkBuddy；正式 A1/A4/A5 的 WorkBuddy 基线只在根 README 的正式交付部分保留说明。

## [1.11.0] - 2026-12-25

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `teacher/index.html` | 新增教师端名单文件上传：Excel / CSV / TSV / TXT / JSON；自动识别表头并保存；Excel 组件按需加载 |
| `classflow-pages/common.js` | GitHub Pages 上旧链接带 `backend=local` 时自动切回公共 MQTT；默认后端改为 MQTT；清理界面上的 WorkBuddy 文案 |
| `classflow-pages/test/mqtt-roster-upload.test.js` | 3 项名单文件上传测试（CSV + XLSX） |
| `classflow-pages/README.md`、`README.md` | 更新名单上传和 CDN 缓存说明 |

### 改动原因

用户反馈教师端不能像老师代码一样上传名单文件，且旧链接仍停留在 `backend=local` 导致页面打不开。补上教师端文件上传，并让 GitHub Pages 不再被旧 local 参数锁住。

### 验证命令

```bash
node classflow-pages/test/mqtt-roster-upload.test.js
node classflow-pages/test/mqtt-course.test.js
node classflow-pages/test/pages-ui.test.js
node classflow-pages/test/mqtt-features.test.js
node test/check.js
```

### 说明

- 支持 `.xlsx / .xls / .csv / .tsv / .txt / .json`；Excel 解析使用仓库已有 `vendor/xlsx.full.min.js`，仅在需要时加载；
- 名单文件在浏览器本地解析，上传后只取学号、姓名、请假状态；
- GitHub Pages 上的 `backend=local` 自动降级为 MQTT；localhost/127.0.0.1 保留本地模式；
- 若浏览器仍缓存旧 HTML，需重新打开或使用带 `?v=...` 的新 URL；
- 独立演示页不再显示 WorkBuddy 字样；原项目主站的 A1/A4/A5 正式 WorkBuddy 链路仍保留在根 README 的正式交付说明中。

## [1.10.0] - 2026-12-25

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `classflow-pages/common.js` | 增加课次、名单、考勤、设备绑定数据模型；结算接口；本地备份；积分规则增加早退/请假/缺勤/连续迟到；签到/签退改为课次时间窗 |
| `teacher/index.html` | 新增“课程”标签页：名单、课次、出勤、设备改绑、JSON 导出/导入；积分规则增加早退/请假/缺勤/连续迟到 |
| `student/index.html` | 加入学号、设备绑定状态、当前课次/我的考勤；签到/签退改为课次时间窗；显示设备改绑等待/已绑定状态 |
| `classflow-pages/test/mqtt-course.test.js` | 9 项名单/课次/缺勤请假/本地备份测试 |
| `classflow-pages/test/mqtt-device.test.js` | 6 项设备绑定与改绑测试 |
| `classflow-pages/test/mqtt-attendance.test.js` | 4 项迟到/早退时间窗测试 |
| `classflow-pages/README.md`、`README.md` | 更新考勤、名单、设备绑定和本地持久化说明 |

### 改动原因

用户确认在公共 MQTT 架构下继续实现老师代码的第 1–4 项核心功能：课次时间窗、迟到/早退/请假/缺勤结算、学号名单/设备绑定（演示级）、本地持久化；不迁移“相同内容前20%热门组加分”算法。

### 验证命令

```bash
node --check classflow-pages/common.js
node classflow-pages/test/common.test.js
node classflow-pages/test/pages-ui.test.js
node classflow-pages/test/local-fallback-ui.test.js
node classflow-pages/test/mqtt-ui.test.js
node classflow-pages/test/mqtt-features.test.js
node classflow-pages/test/mqtt-rules-stats.test.js
node classflow-pages/test/mqtt-course.test.js
node classflow-pages/test/mqtt-device.test.js
node classflow-pages/test/mqtt-attendance.test.js
node test/check.js
```

### 验证结果

- 现有适配层 mock、页面 mock、本地回退、MQTT 基础、在线/积分/问答/颜色、规则配置/有效弹幕统计继续通过；
- 名单/课次/考勤/本地备份 9 项通过；
- 设备绑定/改绑 6 项通过；
- 迟到/早退 4 项通过；
- 根检查结果见本次最终运行。

### 说明

- 课次结束5分钟后由教师页自动结算；教师页关闭时下次打开补结算；
- 设备绑定/教师审批只是演示级，公共 MQTT 无鉴权，不能作为真实考勤或防代签；
- 本地持久化是教师浏览器 localStorage + JSON 导出/导入，不是服务器数据库；
- 未做教师代签退/批量签退、平时分上限/勋章、课程名称/校历；
- 未迁移老师代码的“相同内容前20%热门组加分”算法；关键词问答和有效弹幕统计保留。

## [1.9.0] - 2026-12-25

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `teacher/index.html`、`student/index.html` | 合并用户提供的标签页新版界面（课堂栏、复制学生链接、答题/弹幕/积分标签、移动端样式）并接回在线人数、积分、问答和颜色功能 |
| `classflow-pages/common.js` | 增加教师端规则保存接口 `/api/rules`；规则版本化；保留旧动作规则版本；增加老师规则的有效弹幕统计函数 |
| `classflow-pages/style.css` | 合并新版界面样式；恢复积分、颜色、规则编辑样式 |
| `teacher/index.html` | 教师端新增“积分”标签页、规则编辑、弹幕问答、排行榜、流水；弹幕标签页新增有效弹幕统计 |
| `student/index.html` | 学生端新增“积分”标签页（在线、签到/签退、规则、问答、排行榜、流水） |
| `classflow-pages/test/mqtt-rules-stats.test.js` | 6 项规则配置/有效弹幕统计测试 |
| `classflow-pages/README.md`、`README.md` | 更新界面、规则编辑、有效弹幕统计和限制说明 |

### 改动原因

用户提供了自己改版的标签页 UI，并要求继续“公共 MQTT + 保留新功能 + 部分模仿老师核心业务”。本次保留用户 UI，恢复功能，并模仿老师代码的“可编辑积分规则”和“有效弹幕统计（m 分钟 / n 名不同学生 / 同内容）”。

### 验证命令

```bash
node --check classflow-pages/common.js
node classflow-pages/test/common.test.js
node classflow-pages/test/pages-ui.test.js
node classflow-pages/test/local-fallback-ui.test.js
node classflow-pages/test/mqtt-ui.test.js
node classflow-pages/test/mqtt-features.test.js
node classflow-pages/test/mqtt-rules-stats.test.js
node test/check.js
```

### 验证结果

- 适配层 mock：10 项通过；
- WorkBuddy 页面 mock：4 项通过；
- 本地回退 UI：4 项通过；
- MQTT 基础流程：3 项通过；
- 在线/积分/问答/颜色：10 项通过；
- 规则配置/有效弹幕统计：6 项通过；
- 根检查：24 通过 / 1 已知 WARN / 0 失败。

### 说明

- 仍未移植老师代码的课次时间窗、迟到/早退/请假/缺勤、学号名单/设备绑定和持久化数据库；
- 老师代码的“相同内容前20%加分”没有替换我们保留的关键词弹幕问答；有效弹幕统计作为独立教师统计；
- 公共 MQTT 仍无鉴权、数据公开，仅演示使用。

## [1.8.0] - 2026-12-25

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `classflow-pages/common.js` | MQTT 演示后端增加在线心跳、公开积分规则、成员积分、操作流水、签到/签退、弹幕问答轮次、前20%结算和弹幕颜色 |
| `classflow-pages/runtime-config.js` | 默认后端切换为公共 MQTT；无测试课堂也可跨设备演示 |
| `classflow-pages/mqtt.min.js` | 内置 MQTT 浏览器客户端 |
| `teacher/index.html` | 教师端增加在线人数、规则、排行榜、流水、弹幕问答控制和命中结算 |
| `student/index.html` | 学生端增加在线人数、签到/签退、规则、积分、流水、问答提示、彩色弹幕 |
| `classflow-pages/style.css` | 积分、弹幕颜色点等样式 |
| `classflow-pages/test/mqtt-ui.test.js` | 3 项 MQTT 基础流程测试 |
| `classflow-pages/test/mqtt-features.test.js` | 10 项在线/积分/问答/颜色测试 |
| `classflow-pages/README.md`、`README.md` | 更新演示后端、规则、限制和测试说明 |

### 改动原因

老师要求实时在线人数、学生行为统计、公开操作/积分规则、签到签退、弹幕问答前20%加分和弹幕颜色区分；且确认没有 WorkBuddy 测试课堂。因此默认改用公共 MQTT 演示后端，不依赖测试课堂、本机服务器或临时隧道。

### 验证命令

```bash
node --check classflow-pages/common.js
node classflow-pages/test/common.test.js
node classflow-pages/test/pages-ui.test.js
node classflow-pages/test/local-fallback-ui.test.js
node classflow-pages/test/mqtt-ui.test.js
node classflow-pages/test/mqtt-features.test.js
node test/check.js
```

### 验证结果

- 适配层 mock：10 项通过；
- WorkBuddy 页面 mock：4 项通过；
- 本地回退 UI：4 项通过；
- MQTT 基础流程：3 项通过；
- 在线/积分/问答/颜色：10 项通过；
- 根检查：24 通过 / 1 已知 WARN / 0 失败；
- **真实 WorkBuddy 云端仍未验证**（没有测试课堂）。

### 规则默认值

- 签到 +0.5（每堂课一次）
- 签退 +0.5（每堂课一次，移出在线名单）
- 答题正确 +1.0（每题一次，改选差额入流水）
- 弹幕问答：全部关键词命中、每轮首次命中、按首次命中时间排序，`ceil(命中人数 × 20%)` 至少 1 人，+1.0，轮次结束后结算
- 普通弹幕 0 分，仍记录和上墙
- 弹幕按昵称固定颜色；命中问答有标签；隐藏弹幕不显示
- 积分规则固定为 `DEFAULT_RULES`，本次没有教师端在线改规则 UI

### 说明

- 公共 MQTT broker 无鉴权、数据公开；不要放真实个人信息；
- 教师页作为汇总端，关闭后在线/积分/问答停止汇总；
- 不做“结束课堂”和整堂课汇总；
- 页面上传后需要重新打开/强刷；GitHub Pages 开关已确认开启。

## [1.7.0] - 2026-12-18

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `teacher/index.html` | 独立教师页面：教师口令/课堂号进入、发题、看当前题统计与答案、看/隐藏弹幕、撤回、学生链接 |
| `student/index.html` | 独立学生页面：加入课堂、看题、先选择再确认提交、发弹幕 |
| `classflow-pages/common.js` | WorkBuddy Cloud 适配层：session 身份、状态/统计映射、发题/答题/弹幕/隐藏/撤回 |
| `classflow-pages/style.css` | 页面样式 |
| `classflow-pages/README.md` | A 方案部署、限制、未验证清单 |
| `classflow-pages/runtime-config.js` | 临时回退配置：默认本地演示后端 HTTPS 隧道 |
| `classflow-pages/test/common.test.js` | 10 项适配层 mock 测试（非真实 WorkBuddy） |
| `classflow-pages/test/pages-ui.test.js` | 4 项页面 UI mock 测试（真实云脚本被拦截，非真实 WorkBuddy） |
| `classflow-pages/test/local-fallback-ui.test.js` | 4 项本地后端回退 UI 测试（不连接 WorkBuddy） |

### 改动原因

验收老师要求把教师端、学生端分为独立 GitHub Pages 前端，并以 WorkBuddy Cloud 作为通信后端。按方案 A 增加 `/teacher/`、`/student/` 两个静态页面。由于确认没有 WorkBuddy 测试课堂，无法验证 WorkBuddy 通信；增加不依赖 WorkBuddy 的本地后端回退模式（HTTPS 隧道），页面默认走本地后端，WorkBuddy 保留为 `?backend=workbuddy` 可选。根据后续确认，不做“结束课堂”。

### 验证命令

```bash
node --check classflow-pages/common.js
node classflow-pages/test/common.test.js
node classflow-pages/test/pages-ui.test.js
node classflow-pages/test/local-fallback-ui.test.js
```

### 验证结果

- WorkBuddy SDK 可从本地静态预览初始化（`ClassFlowCloud.ready()` 返回 READY；未读取/写入任何云端表）；
- 页面读取失败时会把错误显示在“当前题目/弹幕”卡片，不再只停留在“正在读取…”；
- 适配层 mock：10 项通过（空课堂号、教师口令、发题、学生看不到答案键、统计、改选、弹幕、隐藏、拒绝结束接口、退出后拒绝读取）；
- 页面 UI mock：4 项通过（教师登录/发题、学生加入/看到、学生选择后确认提交、学生链接指向 `/student/`）；
- 页面静态加载：教师端/学生端在本地静态服务器返回正常；
- 本地后端回退 UI：4 项通过（真实 local-live API，通过本地/HTTPS 隧道）；
- **真实 WorkBuddy 云端：未验证**（没有测试课堂号，未向生产数据写入）。

### 说明

- 当前没有测试课堂，不能声称“教师发题 → 学生端看到”已在云端通过；
- 不做结束课堂：WorkBuddy 现有三表没有课堂结束状态；
- 仍待测试：教师口令 + 测试课堂、题目/答卷/弹幕的云端 RLS、两个真实设备；
- 教师口令仍是前端校验，不是服务端鉴权；不要把 PAT/密钥写进前端。

## [1.6.0] - 2026-12-18

### 改动文件

| 文件 | 改动摘要 |
| --- | --- |
| `local-live/teacher.html` | 教师端：发布题目、查看学生答案与统计、查看/隐藏弹幕、撤回、结束课堂并显示汇总、清空、学生链接 |
| `local-live/student.html` | 学生端：加入课堂、查看题目、选择后确认提交、发送弹幕、显示课堂结束 |
| `local-live/cloud-adapter.js` | 主站点 `?live=local` 的 ClassFlowCloud 适配器 |
| `local-live/index.html` | 本地演示入口与局域网地址 |
| `html教材/index.html` | 按 `?live=local` 动态加载本地适配器/原云端脚本 |
| `classflow.js` | 兼容动态加载：DOM 已就绪时立即初始化 ClassFlow |
| `local-live/server.js` | Node 原生 HTTP 本地互动服务器；内存课堂状态；同源托管原主站点静态文件；打印本地模式地址 |
| `local-live/test/main-ui.test.js` | 4 项原主站点本地模式双 Chrome 测试 |
| `local-live/common.js`、`local-live/style.css` | 页面公共工具与样式 |
| `local-live/test/api.test.js` | 28 项 API 集成断言（含结束课堂/汇总） |
| `local-live/test/ui.test.js` | 4 项双 Chrome 界面测试（含确认选择、结束课堂） |
| `local-live/README.md` | 启动、使用、局域网、测试与限制说明 |

### 改动原因

老师要求本地虚拟服务器演示；没有测试课堂号时，不能使用真实 WorkBuddy 生产数据。新增独立的本地演示模块，并支持原主站点通过 `?live=local` 切换本地适配器；教师端发布题目后所有学生端约 1 秒内看到；学生答案/弹幕教师端能看到。该模块不连接 WorkBuddy、不写生产数据、不替换正式 D1–D8 架构。

### 验证命令

```bash
node --check local-live/server.js
node --check local-live/common.js
node local-live/test/api.test.js
node local-live/test/ui.test.js
node local-live/test/main-ui.test.js
```

### 验证结果

- API 测试：28 项通过（发题、学生看到、答案键隔离、答题/改选、统计、弹幕、隐藏、撤回、结束课堂/汇总、课堂隔离、重置、非法请求）；
- UI 独立页面测试：4 项通过（发题→学生看到、答题→教师看到、弹幕→教师看到、结束课堂→汇总/学生结束）；
- 原主站点本地模式测试：4 项通过（`?live=local` 下同样的四条链路）；
- 学生端状态中不包含答案键，教师端包含统计和答案；
- 学生选择后必须先点“确认提交”；确认前可改选；教师“结束课堂”后学生端显示结束，教师端立即看到整堂课汇总。

### 说明

- 本地演示模块仅用于老师现场验收，**不是正式云端架构**；
- 原主站点本地模式地址：`http://localhost:8787/html教材/index.html?live=local&room=LOCAL01`；
- 数据只在内存，重启即清空；无生产级鉴权；
- 真实云端 RLS/42501、真实多设备云端同步仍需测试课堂号验证。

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
