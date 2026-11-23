# 给外部 agent 的派活说明（workbuddy / 豆包桌面版 等）

> 这些工具读不到 DSH 的对话历史，只能读**工作区文件**。所以派活时要把「上下文 + 约束 + 验收」一次性写在提示里。
> 下面第一段可以原样粘给任何外部 agent；第二段是任务模板；第三段是一个已填好的示例。

---

## 一、通用前置（每条派活都粘这一段）

```
你在 D:\dsh-bin\playbacktool 这个 Electron + React 项目里工作，只改我指定的文件。

先读这两个文件，再动手：
- docs/状态快照.md（当前版本、构建命令、热点文件、已知坑）
- AGENTS.md（硬规则与技术约束）

硬性约束：
1. 界面文案全中文；回复用中文。
2. 不新增第三方依赖；不改 package.json 的现有依赖版本。
3. 不执行 git commit / git tag / git push，改完告诉我改了哪些文件即可（提交由我统一做）。
4. 不动 release/、dist/、node_modules/、demo/tools/out/。
5. 保持文件原有换行符（CRLF，.md/.ts/.tsx 都是），不要整体格式化、不要跑 prettier，diff 越小越好。
6. 只改约定的文件，不顺手重构别的模块。

本机环境：
- Node 24 在 D:\tools\node，命令行里跑 pnpm 前要执行：
  export PATH="/d/tools/node:$PATH"
- 校验三件套：
  pnpm typecheck   （必须 0 错）
  pnpm test        （35 项，必须全过）
  pnpm build:react （能出 dist-react 即可）
```

## 二、任务模板

```
## 任务：<一句话>
## 目标行为
<用户能看到/测到的现象>
## 允许改的文件
- <path>
- <path>
## 禁止改的文件
- <path>
## 已知相关信息
- <关键函数/行号/日志关键字/复现步骤>
## 验收标准
1. <可客观判断的条目>
2. pnpm typecheck 0 错、pnpm test 全过
## 交付
改完列出：改了哪些文件、每处改动一句话、需要我怎么验证。
```

## 三、示例（Maya 桥接日志）

```
## 任务：给 Maya 桥接加日志，便于排查「连上又断开」循环
## 目标行为
Maya 端与播放器连接状态变化（连接建立、断开、收到帧、发送帧失败、端口选择）都会写进
%APPDATA%\1-2-Player\logs\error.log，一行一条 JSON，带 event 与关键字段；
不影响现有解析逻辑，也不改变推帧性能（不要每帧写日志）。
## 允许改的文件
- main/mayaBridge.js
- main/maya.js
## 禁止改的文件
- src-react/**（界面层这轮不动）
- maya/*.py（Maya 端脚本另立任务）
## 已知相关信息
- 现象：Maya 脚本编辑器反复打印 connected to 127.0.0.1:17891 / disconnected。
- main/mayaBridge.js 目前完全不写日志，只有 emit。
- main/main.js 里已有 logger（logger.info / logger.error）与 maya.frame.rate、maya.goto.rate 两类统计日志，风格照它来。
- 收到帧的处理在 handleLine()；连接与断开分别在 socket 'connect'/'close'/'error'。
## 验收标准
1. 连接、断开、error 三种事件各写一条日志（含 peer 端口、连接数）。
2. 每 5 秒写一条统计（收到帧数、发送帧数、当前连接数），不要每帧写。
3. 断线重连不超过每 2 秒一次，重连时也写日志。
4. pnpm typecheck 0 错、pnpm test 全过。
## 交付
列出改动点、日志 event 名称与字段，并给一条真实日志样例。
```

## 四、各工具怎么用

- **workbuddy**（能读写工作区、能跑命令）：直接按上面三段派活；它跑命令前记得让它先 `export PATH="/d/tools/node:$PATH"`。适合「实现类」任务。
- **豆包桌面版**（强在阅读、截图理解、文字）：适合做**审阅与文案**——把 `docs/状态快照.md` + 具体文件贴给它，让它找问题、写群公告、写使用说明段落；**不要**让它直接批量改代码，它对项目约定不熟，容易引入格式化噪声。要它改代码时，让它只输出 patch/整段替换，由我或 DSH 落盘。

## 五、交接流程（避免互相踩）

1. 派活前先在本仓库 `git status` 确认干净，然后 `git worktree add ../pt-<任务名>` 给外部 agent 单独目录；或者约定它只改独占文件。
2. 外部 agent 改完 → 你先跑 `pnpm typecheck` + `pnpm test` → 再 `git diff` 过一眼 → 由 DSH 这边统一提交。
3. 发版（`pack-release.ps1`、tag、CHANGELOG）只在一处做，别让外部 agent 碰。
