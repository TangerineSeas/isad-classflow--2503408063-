# ClassFlow 独立教师端 / 学生端（WorkBuddy Cloud / 本地回退）

本目录和 `teacher/`、`student/` 是验收方案 A 的两个独立前端页面：

- 教师端：`/teacher/`
- 学生端：`/student/`
- 默认后端：**本机 `local-live` 后端**（通过 HTTPS 隧道），因为目前没有 WorkBuddy 测试课堂；
- 可选后端：**WorkBuddy Cloud**，加 `?backend=workbuddy` 或修改 `runtime-config.js`。

> ⚠️ 当前没有 WorkBuddy 测试课堂，所以**真实 WorkBuddy 云端通信未验证**。
> 已做的是：
> - 本地后端回退页面 UI 测试（教师发题、学生看到并确认提交）；
> - WorkBuddy 适配层和页面 UI 的 mock 测试；
> - 页面静态加载。
>
> 不能用这份说明声称“教师发题与学生看到已在 WorkBuddy 云端通过”。

## 默认本地后端（当前可演示）

`runtime-config.js` 默认：

```js
window.CLASSFLOW_PAGES_BACKEND = "local";
window.CLASSFLOW_PAGES_API_BASE = "https://two-turtles-exist.loca.lt";
```

- 该地址由 localtunnel 临时生成，**不是生产后端**；
- 需要本机运行 `node local-live/server.js` 和隧道进程；
- 数据只在内存，重启清空；
- 隧道 URL 重启后会变，需要改 `runtime-config.js`；
- 页面会显示“本地演示后端”。

GitHub Pages 直接打开也会走这个回退后端：

```text
https://<用户名>.github.io/<仓库名>/teacher/
https://<用户名>.github.io/<仓库名>/student/
```

## 切回 WorkBuddy Cloud

拿到 WorkBuddy 测试课堂后：

```text
https://<用户名>.github.io/<仓库名>/teacher/?backend=workbuddy
```

或把 `classflow-pages/runtime-config.js` 改成 `workbuddy` 并清空 `apiBase`。
WorkBuddy 模式仍需要真实测试课堂验证。

## 部署到 GitHub Pages

仓库根目录发布 Pages 后访问：

```text
https://<用户名>.github.io/<仓库名>/teacher/
https://<用户名>.github.io/<仓库名>/student/
```

本仓库结构：

```text
teacher/index.html
student/index.html
classflow-pages/
  style.css
  common.js
  runtime-config.js
  test/common.test.js
  test/pages-ui.test.js
  test/local-fallback-ui.test.js
```

两个页面使用相对路径加载：

- `../classflow-pages/runtime-config.js`
- `../classflow-cloud.js`
- `../classflow-pages/common.js`
- `../classflow-pages/style.css`
- `../vendor/workbuddy-cloud-sdk.global.js`

因此放在同一个 GitHub Pages 仓库的子目录下即可；不需要单独为教师/学生各建一个仓库。两页同源，但跨设备通信由所选后端完成。

## 使用

### 教师端

1. 打开 `/teacher/`；
2. 填写课堂号（本地回退可用 `LOCAL01`；WorkBuddy 模式需测试课堂号）、教师昵称、教师口令；
3. 进入后可：
   - 发布题目（2–4 个选项，选择正确答案）；
   - 查看当前题目的选项统计、正确率、答案键；
   - 查看学生答案；
   - 查看/隐藏弹幕；
   - 撤回当前题目；
   - 查看学生端链接。

教师口令是前端校验；WorkBuddy 模式的真实权限仍取决于 WorkBuddy Cloud 的 RLS/列级权限，本地回退模式没有服务端鉴权。

### 学生端

1. 打开 `/student/`（或教师端里的学生链接）；
2. 填写同一个课堂号、昵称；
3. 等待题目出现；
4. 点击选项只是选中；
5. 点“确认提交”才提交；
6. 确认前可改选，提交后也可重新选择再确认；
7. 可发送弹幕。

学生页不会显示答案键和教师统计。

## 已经明确不做的功能

- **结束课堂**：WorkBuddy Cloud 现有三张表 `cf_questions` / `cf_answers` / `cf_danmaku` 没有课堂结束状态或字段；A 方案不实现“结束课堂”。教师端也没有“清空本课堂/重置”。
- **在线学生列表**：现有云端不提供在线状态，本页不展示在线人数。
- **历史课堂汇总**：当前教师页只展示当前题目的统计和答案；不存储/展示整堂课历史汇总。
- **学生答案回显**：WorkBuddy Cloud 的公开读取没有直接返回“我的答案”；刷新后学生页不会自动回显之前的选项；教师端统计会按昵称去重。

## 测试

适配层 mock 测试（不连接真实云）：

```bash
node classflow-pages/test/common.test.js
node classflow-pages/test/pages-ui.test.js
node classflow-pages/test/local-fallback-ui.test.js
```

`pages-ui.test.js` 会启动本地静态服务器上的 `/teacher/`、`/student/`，注入本地 mock `ClassFlowCloud` 并拦截真实云端脚本，只验证页面接线，**不验证真实 WorkBuddy**。需要本机 Chrome 和 `http://127.0.0.1:8770` 静态服务。

`local-fallback-ui.test.js` 使用 `?backend=local` 连接真实的 `http://127.0.0.1:8787` 本地后端，验证教师发题、学生看到/确认提交；也可以通过 `CF_LOCAL_API` 指向 HTTPS 隧道。

覆盖：

- 空课堂号拒绝；
- 教师口令；
- 教师发题；
- 学生端看不到答案键；
- 多学生答题统计；
- 同昵称改选只按最后一条统计；
- 弹幕发送/教师看到/隐藏；
- 云端模式拒绝“结束课堂”接口；
- 退出后拒绝读取。

## 待真实云端测试的清单

拿到 WorkBuddy 测试课堂后必须验证：

1. 教师口令 + 测试课堂号进入；
2. 教师发题后学生端能看到；
3. 学生提交/改选答案后教师统计正确；
4. 学生弹幕教师端能看到；
5. 教师隐藏弹幕；
6. 教师撤回题目；
7. 学生读取答卷/题目时 RLS 是否返回 42501；
8. 两个真实设备（不同浏览器配置）同时在线。

在上述完成前，本页只能标为**未验证真实云端**，不能标为验收通过。

## 安全说明

- 不要把真实 PAT、WorkBuddy 密钥、云端私钥写入前端；
- 教师口令是前端可见的 UI 校验，不是服务端强制鉴权；
- 页面是公开 GitHub Pages，任何拿到地址的人都能打开教师页面；
- 不要在默认生产课堂 `ISAD` 上做发题测试；应使用老师提供的测试课堂。
