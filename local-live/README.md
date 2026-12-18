# ClassFlow 本地互动演示

> **用途**：没有测试课堂号时，用于老师现场验收“教师发题 → 学生端看到 → 学生答题 → 教师看统计 → 学生弹幕 → 教师看弹幕”。
>
> **边界**：这是本地演示服务器，可通过 `?live=local` 接入原主站点；**不连接 WorkBuddy Cloud，不写生产数据，不替换正式 D1–D8 架构**。数据只在服务器内存，重启即清空。

## 启动

在仓库根目录执行：

```bash
node local-live/server.js
```

默认监听 `0.0.0.0:8787`。终端会打印：

```text
本机教师端： http://localhost:8787/teacher.html?room=LOCAL01
本机学生端： http://localhost:8787/student.html?room=LOCAL01
局域网教师端：http://<你的局域网IP>:8787/teacher.html?room=LOCAL01
局域网学生端：http://<你的局域网IP>:8787/student.html?room=LOCAL01
```

如果 8787 被占用：

```bash
PORT=8788 node local-live/server.js
```

## 原主站点本地模式（推荐）

原 `html教材/index.html` 正常打开仍连接 WorkBuddy；加 `?live=local` 后，保留原 ClassFlow 悬浮条和原教师/学生面板，但数据层切到本服务器：

```text
http://localhost:8787/html教材/index.html?live=local&room=LOCAL01
```

局域网：

```text
http://<你的局域网IP>:8787/html教材/index.html?live=local&room=LOCAL01
```

使用方式与正常主站点完全一样：

1. 打开上面的地址；
2. 点右下角 `CF ClassFlow`；
3. 教师 tab：`互动 → 教师 → 同一课堂号 → 昵称 → 教师口令 isad-teacher-2026`；
4. 学生 tab：`互动 → 学生 → 同一课堂号 → 昵称`；
5. 教师发布题目，学生端约 1 秒内看到；学生先选择选项，再点“确认提交”，确认前可改选；学生发弹幕，教师端看到；
6. 教师点“结束课堂”，学生端显示“课堂已结束”，教师端立即显示整堂课的题目、作答、正确率和弹幕汇总。

> 该模式同样只走本机服务器、不连接 WorkBuddy；正式打开主站点不带 `?live=local` 时仍是原云端模式。

## 演示步骤（独立页面）

### 教师端

1. 打开本机教师端地址；
2. 确认课堂号，例如 `LOCAL01`；
3. 填写题干、选项 A/B（至少两个），选择正确答案；
4. 点“发布题目”；
5. 学生端约 1 秒内看到题目；
6. 学生答题后，教师端“当前题目 / 学生作答”会显示提交人数、选项统计、正确率和学生答案；
7. 学生发弹幕，教师端“弹幕管理”约 1 秒内出现，可点“隐藏”。

### 学生端

1. 打开学生端地址（同一课堂号）；
2. 输入昵称，例如“张三”，点“进入课堂”；
3. 等待教师发布题目；
4. 点 A/B/C/D 提交答案；
5. 在“发送弹幕”输入内容并发送。

### 多台设备

- 学生设备必须和运行服务器的电脑连接**同一个 Wi‑Fi/局域网**；
- 不能用 `127.0.0.1` 或 `localhost` 给别的设备；
- 使用终端打印的**局域网 IP**；
- 如果打不开，检查 macOS 防火墙、路由器 AP 隔离；
- 多台设备使用**同一个课堂号**。

## 多学生验证

同一台电脑可以打开多个学生浏览器窗口/配置文件：

- Chrome 普通窗口 + 另一个 Chrome 用户配置；
- 或 Chrome + Safari；
- 每个窗口输入不同昵称；
- 都应看到同一道题，教师端应看到多个学生答案和弹幕。

> 同一个浏览器普通窗口的多个标签页可能共享部分存储；如果发现身份混乱，换一个浏览器配置文件或另一台设备。

## 自动测试

先启动本地服务器（或测试会自己启一个服务器）：

```bash
node local-live/test/api.test.js
node local-live/test/ui.test.js
```

- `api.test.js`：28 项，覆盖发题、学生看到、答案键隔离、答题、改选、统计、弹幕、隐藏、撤回、结束课堂/汇总、课堂隔离、重置、非法请求；
- `ui.test.js`：4 项，使用两个独立 Chrome 实例，验证独立页面的发题/看到、答题/统计、弹幕、结束课堂/汇总；
- `main-ui.test.js`：4 项，使用两个独立 Chrome 实例打开原主站点 `?live=local`，验证同样的四条链路。

UI 测试依赖本机 Chrome 和已启动的 `http://127.0.0.1:8787`；如端口不同，设置：

```bash
CF_LOCAL_BASE=http://127.0.0.1:8788 node local-live/test/ui.test.js
```

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/state?room=...&role=teacher\|student&nickname=...` | 轮询课堂状态 |
| POST | `/api/publish` | 教师发布题目 |
| POST | `/api/withdraw` | 教师撤回当前题目 |
| POST | `/api/answer` | 学生提交/改选答案 |
| POST | `/api/danmaku` | 学生发送弹幕 |
| POST | `/api/danmaku/hide` | 教师隐藏弹幕 |
| POST | `/api/end` | 教师结束课堂并返回整堂课汇总 |
| POST | `/api/reset` | 教师清空本课堂 |
| GET | `/api/info` | 局域网地址/端口信息 |

## 限制

- 没有登录鉴权：教师端页面就是教师端，不要暴露到公网；
- 没有持久化：重启服务器/清空课堂会丢失数据；
- 没有 HTTPS：本地局域网演示；
- 需要运行 Node 服务，不是纯静态页面；
- 它**不能**证明真实 WorkBuddy Cloud 的 RLS/42501/多设备云同步；那仍需要测试课堂号；
- 它不改变正式 D1–D8 的 WorkBuddy 架构设计。

## 文件

```text
local-live/
├── server.js          # Node 原生 HTTP + 内存状态 + 主站点静态文件
├── cloud-adapter.js   # 主站点 ?live=local 使用的 ClassFlowCloud 适配器
├── index.html         # 入口
├── teacher.html       # 教师端
├── student.html       # 学生端
├── common.js          # 页面公共工具
├── style.css          # 样式
├── README.md
└── test/
    ├── api.test.js
    ├── ui.test.js
    └── main-ui.test.js
```
