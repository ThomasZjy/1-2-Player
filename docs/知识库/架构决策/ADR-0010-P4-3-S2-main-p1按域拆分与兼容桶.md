# ADR-0010：P4-3 S2——main/p1.js 按域拆分（CommonJS 兼容桶 + 三步迁移）

| 项目 | 内容 |
|---|---|
| 状态 | **Accepted（2026-12-21；用户 m11132「确认实施 S2」→ 按本 ADR/T28 三步实现并合入 main）**。S2 已实现、D1–D8 通过、**已验收（用户 m11611 2026-12-21「S2 通过，启动 S3」；验证人：用户；未逐项实机——L3 纯文件拆分）**。用户 m10710 2026-12-21「S4 通过，启动 S2」→ 记录 S4 验收并启动 S2 方案；独立设计评审通过【可进入实现】；方案 docs 提交 `200c172`（PR #18 校验 CI `50728104019`、main push CI `50728245741` success）；回填 `240b7b7`（PR #19 校验 CI `50728573066`、main push CI `50728746350` success）；实现/D 证据见 §9.1；S3/S5/S6、1a/1d 未启动；未 tag/Release；S2 docs 回填 `b0167ba`（PR #24 校验 CI `50740169569`、main push CI `50740305582` success）。；最终回填 `82feaa7`（PR #25 校验 CI `50740678957`、main push CI `50740866011` success）→ `9c19ed4`（PR #26 校验 CI `50741156374`、main push CI `50741340578` success）；后 S3 已实现、D1–D8 通过、已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移）（用户 m12352 2026-12-21「确认实施 S3」；[ADR-0011](ADR-0011-P4-3-S3-window-api收口到platform适配层.md) Accepted + T29；三步 `5d48908` → `6ee5cc9` → `cbf0024`） |
| 日期 | 2026-12-21 |
| 相关 | [ADR-0008（P4-3 总纲 + S1）](ADR-0008-P4-3-结构治理总纲与S1-shared声明契约.md)；[ADR-0009（S4）](ADR-0009-P4-3-S4-types域拆分与类型桶兼容.md)；[P4 体系与知识持续治理方案](../../计划评审-2026-12-20-P4体系与知识持续治理方案.md)；[架构与代码目录索引](../架构与代码目录索引.md)；[状态快照](../../状态快照.md)；[产品改造台账](../../产品改造台账.md) T28 执行卡；[项目边界与拒绝清单](../项目边界与拒绝清单.md)；[ADR-0003](ADR-0003-质量门禁工具链.md)；AGENTS.md 变更分级 L3 |

## 摘要（给决策者）

- **解决什么问题**：`main/p1.js` 是 1567 行的最热后端文件（55956 B，SHA-256 `1454edde…91a7`），把三类互不相同的域混在一起：**导入/探测**（视频/单图/音频/波形/序列提交，约 350 行）、**会话/工程缓存**（session 读写/迁移/派生缓存补建/TGA 代理，约 140 行）、**三种导出**（帧导出 + 导出计划、流导出、直通视频导出，约 930 行），外加 4 个共享小工具和 7 项模块级状态。改任一域都要在 1500+ 行里找边界、审 diff 噪声大、多人/多 agent 冲突面最大。
- **S2 做什么**：把 `main/p1.js` 原样拆到 `main/p1/` 下 6 个按域 CommonJS 模块（`common.js` / `imports.js` / `session.js` / `frameExport.js` / `streamExport.js` / `directExport.js`）；`main/p1.js` 保留为**只有 25 个键、顺序与基线一致的兼容桶**（`module.exports = { … }`）。`main/main.js:17` 的 `require('./p1')` 与全部 `p1.*` 调用 **0 改动**；preload、IPC channel/参数、渲染端、旧撤销、数据、导出行为都不变。新增**第 23 个单测** `tests/p1Split.test.js`：静态锁定 25 个导出与顺序、域归属、单写者状态、依赖 DAG，并带 ≥20 类负向变异自测（含值绑定、别名/getter、重名/多声明符，不 `require` `p1`/Electron，纯源码扫描）。
- **怎么做（2–3 小步，实际 3 步）**：S2-1 抽 `common.js` + 三个导出模块（`frameExport` / `streamExport` / `directExport`），`p1.js` 暂留 imports/session 并转出导出名；S2-2 抽 `imports.js`；S2-3 抽 `session.js`，`p1.js` 变为纯桶并加入 `tests/p1Split.test.js`。每步单独 commit、单独走受保护 main（临时分支 → PR → `verify` success → 快进）、可单独 revert；**每步合入前本地 `pnpm e2e:full` 22/22 + `pnpm verify` + 相关 harness**。
- **兼容保证**：`require('./p1')` 仍解析到 `main/p1.js`（不建 `main/p1/index.js`）；25 个导出名、顺序、取值与基线逐一相同（`main.js` 实际用了 24 个，`rehydrateProject` 仅桶内/内部使用）；`resolveSequenceExportPlan`、`parseVideoInfo`、`probeVideo`、`makeVideoDerivatives`、`hydrateCachedSource`、`sessionPath`、`timestamp` 与 4 个 common 工具**仍不对外导出**；不改任何函数体逻辑、错误文案/错误码、日志事件名、事件顺序。
- **成本/风险**：约 2–3 人日（含 3 轮全量 E2E 约 1 小时）；中—高风险（隐藏耦合、require 相对路径、状态归属、时序）。缓解：单写者状态审计 + 导出/桶结构快照 + 负向变异 + 对照基线 `3b174ca` 的纯搬迁等价审计（35 个函数 + 7 项初始化表达式逐字比对，含 SAFE_MODE）+ 构建哈希不变 + 每步全量 E2E 22/22。
- **不改什么**：不改 `main/main.js`、`main/preload.js`、其它 `main/*.js`、`shared/**`、`src-react/**`、`scripts/**`、`package.json`、`tsconfig.json`、`biome.json`、`.c8rc.json`、`.github/**`、打包/发布脚本、版本（仍 1.4.1）或已发布 tag/资产；不启动 S3/S5/S6、1a/1d、阶段 2/MMR/代理/外部工具；不做界面布局/功能区重分配。**L3 发布干跑不适用**：本切片不改打包/发布脚本、不打包、不发版、不 tag/Release；新 `main/p1/` 会被现有 `pack-1-2-Player.ps1:61` 的 `main` 目录递归复制纳入（只读核对），下次发版仍走完整发布门槛。
- **状态**：已实现（2026-12-21；用户 m11132「确认实施 S2」；三步 S2-1→S2-2→S2-3 已合入 main，D1–D8 通过，见 §9.1）；**已验收（用户 m11611 2026-12-21「S2 通过，启动 S3」；验证人：用户；未逐项实机——L3 纯文件拆分）**。后用户 m12352 2026-12-21「确认实施 S3」→ S3 已实现、D1–D8 通过、已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移）（[ADR-0011](ADR-0011-P4-3-S3-window-api收口到platform适配层.md) Accepted + T29；三步 `5d48908` → `6ee5cc9` → `cbf0024`）；S5/S6、1a/1d 未启动；未 tag/Release；S2 docs 回填 `b0167ba`（PR #24 校验 CI `50740169569`、main push CI `50740305582` success；最终回填 `82feaa7`（PR #25 校验 CI `50740678957`、main push CI `50740866011` success）→ `9c19ed4`（PR #26 校验 CI `50741156374`、main push CI `50741340578` success））。 后续进展（2026-12-21）：用户 m12352「确认实施 S3」→ S3 已实现、D1–D8 通过、已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移）（三步 S3-1 `5d48908` → S3-2 `6ee5cc9` → S3-3 `cbf0024`；[ADR-0011](ADR-0011-P4-3-S3-window-api收口到platform适配层.md) Accepted + T29；`window.api` platform 外 138/138→0，9 个 platform 模块 + 第 24 单测 `tests/windowApiBoundary.test.js`）；S5/S6、1a/1d 仍未启动；未 tag/Release。

## 1. 背景与基线证据

1. **S1 已验收**（用户 m09985 2026-12-21）；**S4 已验收**（用户 m10710 2026-12-21「S4 通过，启动 S2」；验证人：用户；未逐项实机——L3 纯类型重构）。S2 是 ADR-0008 总纲推荐顺序 S1 → S4 → **S2** → S3 → S5 的第三片；用户 m10710 启动 S2 方案。
2. **基线**：本轮起点 `3b174ca`（`docs(p4-3): 回填 S4 文档提交与 CI 50660750015`，origin/main 同步，工作树干净）。`main/p1.js` 1567 行 / 55956 B / SHA-256 `1454edde909159282c56f24c2fbeb5a037999ebac1742608998a79835b7091a7`（与 1.4.1 `BUILD_INFO` 的 `main/p1.js sha256` 一致；目录索引旧口径「1568 行」为含末尾空行的读法）。
3. **对外出口**：`main/p1.js:1541-1567` 的 `module.exports` 是 25 个键的普通对象（顺序固定）：`VIDEO_EXTENSIONS, commitImages, sourceFromSequence, importVideo, importSingleImage, separateAudio, importAudio, waveform, saveSession, loadSession, clearSession, wasSessionActive, beginFrameExport, previewSequenceExport, beginStreamExport, directVideoExport, writeStreamFrame, writeStreamChunk, finishStreamExport, cancelStreamExport, writeFrame, finishFrameExport, cancelFrameExport, rehydrateProject, restoreImageProxies`。其中 **24 个函数 + 1 个常量**；`rehydrateProject` 只在内部 `loadSession` 调用但被导出；`resolveSequenceExportPlan` 为私有、不在出口。
4. **模块级状态（7 项）**：`SAFE_MODE`（L19，session 读 `process.argv/--safe-mode` 与 `PT_SAFE_MODE`）、`activeExports` Map（L20，仅帧导出）、`videoJobs` Map（L21，仅 imports）、`sessionActive` bool（L22，仅 session）、`VIDEO_EXTENSIONS`（L24，公开常量）、`waveformJobs` Map（L333，仅 imports/waveform）、`activeStreams` Map（L1096，仅流导出）。逐项核对**没有跨域共享的可变状态**；会话 `SAFE_MODE` 在模块加载时求值一次（启动时），拆分后仍由桶在启动时 eager require，求值时机不变。
5. **top-level 声明**：35 个函数声明（24 个公开函数 + 11 个内部/共享函数：`parseVideoInfo`、`probeVideo`、`makeVideoDerivatives`、`hydrateCachedSource`、`resolveSequenceExportPlan`、`sessionPath`、`timestamp`、`safeName`、`normalizeFsPath`、`assertWritableTarget`、`notify`）。`require('node:os')`（L6）**全文件未使用**（唯一清理项，非行为变化）。
6. **消费者只有 `main/main.js`**：`main/main.js:17` 的 `const p1 = require('./p1')`；其 `p1:*` IPC handlers 集中在 L1165–1358（`p1` 的所有 dialog、`plugins.emit`、`logger.error/formatDiagnostic` 包装、`p1:cacheStats/clearCache`、`p1:detectNaming`→`sequences.detect` 都在 main.js，不经 p1）；`main/main.js:815` 用 `p1.VIDEO_EXTENSIONS`、L1757 用 `p1.wasSessionActive()/clearSession()`。`p1.*` 出现的 24 个不同成员见基线审计。其它 `main/*.js`、`main/preload.js` 均不 `require('./p1')`。
7. **测试面**：`tests/` 22 个 Node 单测**没有一个 `require` `main/p1.js`**（直接从 `main/` 引入的仅 `projectFormat`、`outputPath`、`imageMeta`、`brushBounds`；`appBoundaries.test.js` 只做渲染层静态检查）。**不能在纯 Node 单测里 `require('./main/p1.js')` 或 `require('electron')`**：实测会挂起并派生 `node_modules/.pnpm/electron@44.7.0_supports-color@7.2.0/node_modules/electron/install.js`（已清理自身进程，无残留）→ 结构护栏只能用**静态源码扫描**；运行时等价由 E2E 负责。
8. **E2E 覆盖**：22 个活动 harness（`demo/tools/e2e-registry.json`）：`t24-verify`（schema 迁移/会话状态机/autosave/异常/旧工程打开保存/TGA 代理）、`t23-verify`（渲染计划迁移后真实预览/PNG/MOV 直通/带标注 MOV/审片边界）、`t19-verify`/`t20-verify`（画笔窗/橡皮擦/清空/导出相关）、`t7-verify`/`t8-verify`/`t14-verify`（序列帧导出落盘/逐像素与 MOV 直通守卫/PNG 导出与直通守卫）、`t13-verify`/`t22-verify`（导入摆放/平台适配后的导入编排）等；`t15-verify` 为 CI smoke（43 项）；`t25-verify` 为历史静态/手册检查。**没有任何单测纯函数覆盖 p1 的 25 个出口** → 必须每步全量回归 22/22。
9. **配置事实**：`biome.json` 的 `files.includes` 含 `main/**/*.js` 且仅排除 `main/main.js` → `main/p1.js` 与新增 `main/p1/*.js` 都在 Biome lint/format 范围（当前 Biome 计数 131，预计拆分后 131 + 6 新模块 + 1 新单测 = 138，以实测为准）；`tests/**/*.js` 也在范围。`pack-1-2-Player.ps1:61` 按目录复制 `main`（含子目录），`BUILD_INFO` 里 `main/p1.js sha256` 会随本切片改变——这只是下次发版的构建元数据，非契约。`tsconfig.json` 只 include `src-react`，不检查 `main/*.js`；其正确性靠 `node --check` + 运行/E2E。
10. **约束**：ADR-0008 要求每片单独 ADR 增量 + 独立评审 + 用户确认 + 单独提交 + 可 revert；上片 D 证据齐全再开下一片。用户 m10710 已启动 S2；按既定流程先方案 + 独立评审，**用户确认实施前不写代码**。

## 2. 目标与非目标

### 2.1 目标

- **G1 按域拆分**：`main/p1/` 下 6 个域模块 + `main/p1.js` 兼容桶；每个域只含自己域的函数/状态。
- **G2 出口不变**：`main/p1.js` 的 25 个导出名、顺序、取值与基线完全一致；`main/main.js`、`main/preload.js` 0 改动；`require('./p1')` 仍解析 `main/p1.js`（不建 `main/p1/index.js`）；不新增公开 API（内部函数/工具不导出）。
- **G3 行为不变**：函数体、校验顺序、错误文案/错误码、日志事件与字段、`notify` 广播时机、导出/会话时序、旧撤销与渲染交互均不变；纯搬迁（允许改 require 路径/导出装配/文件头注释，删除未用的 `os` require）。
- **G4 可持续护栏**：新增第 23 个 Node 单测 `tests/p1Split.test.js`（纯静态，不启 Electron）：出口快照/顺序、域归属、单写者状态、require DAG/路径、barrel 纯净度，带 ≥14 类负向变异自测；不新增测试框架/依赖。
- **G5 可逆**：拆成 S2-1 / S2-2 / S2-3 三个可独立回归、独立合入、独立 revert 的 commit；最终 revert 即回到单文件 p1.js。
- **G6 边界清晰**：依赖只允许 `桶 → 5 域 → common` 与各域对既有外部模块的显式白名单；域之间不得互相 require；`common` 不 require 业务模块；无环。

### 2.2 非目标（S2 不做）

- 不改任何函数逻辑/参数/默认值/错误文案/日志/事件/时序；不修旧 bug、不重排 await、不改缓存 key/目录名/临时文件名/导出文件格式。
- 不新增/删除/改名公开导出；不把内部函数或 common 工具公开；不改 `main/main.js` 的 IPC 注册结构（`p1:*` handler 不拆走）；不改 preload API/渲染端/平台层/能力表/数据模型/旧撤销。
- 不改 `main/main.js`、`main/preload.js`、其它 `main/*.js`、`shared/**`、`src-react/**`、`scripts/**`、`package.json`、`tsconfig.json`、`biome.json`、`.c8rc.json`、`.github/**`、`pack-1-2-Player.ps1`、`release/**`、版本号。
- 不做 1d 的 10–20 行职责头注释（未批准）；域文件只加 1–2 行中文来源说明（与 S4 域文件同风格）。
- 不做 S3/S5/S6、阶段 2/MMR/代理/外部工具/远程沙箱/hooks/1000 行硬门禁；不做界面布局/功能区重分配。
- 不打包、不发布、不打 tag/Release；**L3 发布干跑不适用**（见 §1.9 与 §5 D5）。

## 3. 文件布局与导出归属

目标布局（`main/p1.js` 仍为文件，`main/p1/` 为目录；**目录内不建 `index.js`**）：

```text
main/
  p1.js                 # 兼容桶：仅 require 5 个域模块 + module.exports（25 键，原顺序）
  p1/
    common.js           # 共享小工具（不对外导出）
    imports.js          # 导入/探测：8 个公开导出
    session.js          # 会话/缓存/代理：6 个公开导出
    frameExport.js      # 导出计划 + 帧导出：5 个公开导出
    streamExport.js     # 流导出：5 个公开导出
    directExport.js     # 直通视频导出：1 个公开导出
```

### 3.1 归属表（公开导出 25 / 工具 4 / 内部 11）

| 模块 | 公开导出（经桶再导出） | 内部（不导出） | 模块级状态 / 常量 | 允许的外部 require（原样） | 允许的相对 require |
|---|---|---|---|---|---|
| `main/p1/common.js` | —（不对外；导出 4 个工具：`normalizeFsPath`、`safeName`、`assertWritableTarget`、`notify`） | — | 无 | `node:fs`、`node:path`、`electron`（BrowserWindow） | 无 |
| `main/p1/imports.js` | `VIDEO_EXTENSIONS`、`commitImages`、`sourceFromSequence`、`importVideo`、`importSingleImage`、`separateAudio`、`importAudio`、`waveform`（8） | `parseVideoInfo`、`probeVideo`、`makeVideoDerivatives`；状态 `videoJobs`、`waveformJobs` | `videoJobs` Map、`waveformJobs` Map、`VIDEO_EXTENSIONS` | `node:fs`、`node:path`、`node:crypto`、`node:child_process`、`electron`（app）、`../ffmpeg`、`../media`、`../sequences`、`../proxy`、`../cache`、`../settings`、`../logger` | `./common`（`notify`、`normalizeFsPath`、`safeName`） |
| `main/p1/session.js` | `saveSession`、`loadSession`、`clearSession`、`wasSessionActive`、`rehydrateProject`、`restoreImageProxies`（6） | `hydrateCachedSource`、`sessionPath`；状态 `SAFE_MODE`、`sessionActive` | `SAFE_MODE`（加载时求值）、`sessionActive` bool | `node:fs`、`node:path`、`electron`（app）、`../media`、`../proxy`、`../cache`、`../settings`、`../projectFormat` | `./common`（`notify`） |
| `main/p1/frameExport.js` | `beginFrameExport`、`previewSequenceExport`、`writeFrame`、`finishFrameExport`、`cancelFrameExport`（5） | `resolveSequenceExportPlan`、`timestamp`；状态 `activeExports` | `activeExports` Map | `node:fs`、`node:path`、`node:crypto`、`../ffmpeg`、`../cache`、`../logger`、`../../shared/sequenceNaming` | `./common`（`safeName`、`assertWritableTarget`） |
| `main/p1/streamExport.js` | `beginStreamExport`、`writeStreamFrame`、`writeStreamChunk`、`finishStreamExport`、`cancelStreamExport`（5） | 状态 `activeStreams` | `activeStreams` Map | `node:fs`、`node:path`、`node:crypto`、`../ffmpeg`、`../cache`、`../logger` | `./common`（`safeName`、`assertWritableTarget`） |
| `main/p1/directExport.js` | `directVideoExport`（1） | — | 无 | `node:fs`、`../ffmpeg`、`../logger` | `./common`（`assertWritableTarget`） |
| `main/p1.js`（桶） | 25 个，顺序见 §3.2 | — | **无状态、无函数、无常量**（仅 require 绑定与导出对象） | 无 | `./p1/imports`、`./p1/session`、`./p1/frameExport`、`./p1/streamExport`、`./p1/directExport` |

- 合计公开 **8 + 6 + 5 + 5 + 1 = 25**，与基线完全一致；工具 4 个只在 `common.js` 导出；内部函数 7 个（`parseVideoInfo`、`probeVideo`、`makeVideoDerivatives`、`hydrateCachedSource`、`resolveSequenceExportPlan`、`sessionPath`、`timestamp`）保持私有。`resolveSequenceExportPlan` 不在任何 `module.exports` 中。
- **重要路径变化**：模块深入 `main/p1/` 一层，原 `./ffmpeg` 等改为 `../ffmpeg`，原 `../shared/sequenceNaming` 改为 `../../shared/sequenceNaming`；`../shared` 的层级错位是本次最易犯的静默错误，由 D2 的静态解析 + D5 全量 E2E 兜底。
- **eager require**：桶在加载时按 `imports`、`session`、`frameExport`、`streamExport`、`directExport` 顺序 require 全部域（`common` 由域 require）；与基线「一个文件一次加载」一致，保持 `SAFE_MODE` 求值时机与各 Map 初始化时机；**不引入**惰性 require / `getter` / 动态加载。
- **文件头**：每个域加 1–2 行中文来源/域说明（如「导入/探测域（从 main/p1.js 拆出；公开出口经 ../p1.js 桶）——P4-3 S2」）；不写 1d 的大段职责注释。桶头注明「兼容入口；新增/移动导出请同步 tests/p1Split.test.js」。
- **`os` 清理**：删除未使用的 `const os = require('node:os')`（仅 require 行删除，不进入搬迁等价比对；不改变行为）。

### 3.2 兼容桶 `main/p1.js`（目标形态）

`main/p1.js` 只允许：`'use strict';`、5 个 `const <绑定> = require('./p1/<域>');`、一个 `module.exports = { … }`。**不使用 spread / 计算属性 / 动态键**；键顺序严格等于基线 25 项：

```text
VIDEO_EXTENSIONS, commitImages, sourceFromSequence, importVideo, importSingleImage, separateAudio, importAudio, waveform,
saveSession, loadSession, clearSession, wasSessionActive,
beginFrameExport, previewSequenceExport, beginStreamExport, directVideoExport, writeStreamFrame, writeStreamChunk,
finishStreamExport, cancelStreamExport, writeFrame, finishFrameExport, cancelFrameExport, rehydrateProject, restoreImageProxies
```

- 每个键**显式从归属域取值**（如 `commitImages: imports.commitImages,`），不使用 `...imports`（否则键顺序/集合会被隐式改变，结构测试也禁止）。
- 桶**不得**再导出 common 的 4 个工具或任何内部函数；`Object.keys(require('./p1'))` 恰好 25 项且顺序一致。
- 不建 `main/p1/index.js`；Node 解析 `require('./p1')` 先命中 `main/p1.js`（LOAD_AS_FILE 先于 LOAD_AS_DIRECTORY）；D2 以 `require.resolve` 复核。
- 中间步骤（S2-1/S2-2）允许 `p1.js` 暂时仍承载未迁出的域；但导出键顺序始终为基线 25 项且行为不变；S2-3 后必须满足「桶只含 require + module.exports」。

## 4. 设计不变量与检查方案

### 4.1 兼容性与状态不变量

1. **出口契约**：25 个导出名/顺序/类型（24 函数 + 1 数组常量）；`main.js` 用到的 24 个成员不变；`rehydrateProject` 仍可导出。
2. **单写者状态**：每项可变状态只属于一个模块（§3.1）；没有跨域读写；拆出后不增加新的模块级可变变量；`p1.js`、`common.js` 无状态。`VIDEO_EXTENSIONS` 仍是同一个数组内容（新引用可以，内容/顺序不变；`main.js:815` 只读）。
3. **求值时序**：桶 eager require 全部域；`SAFE_MODE` 仍是启动时读一次 argv/env；无顶层异步/副作用；FFmpeg/子进程只在函数调用时产生。
4. **失败语义**：所有 `throw new Error(…)`、`error.code`、`logger.*` 事件名/字段、`notify(channel,payload)` 的调用点与 payload 原样移动；`assertWritableTarget` 先写探针再回滚的流程不变。
5. **旧撤销/渲染**：不触 `src-react/**`；导出/会话行为由同一批函数执行，旧撤销与标注路径无改动。
6. **目录解析**：`require('./p1')` → `main/p1.js`；`require('./p1/imports')` → `main/p1/imports.js`；无 `main/p1/index.js`。
7. **打包**：`pack-1-2-Player.ps1:61` 递归复制 `main`，新目录会入包（只读核对）；本切片不实际打包/不发版，`BUILD_INFO` 的 `main/p1.js sha256` 下次发版时按新文件计算。

### 4.2 新单测 `tests/p1Split.test.js`（第 23 个 Node 单测）

纯 Node（`node:test` + `node:assert` + `node:fs/path`），**不 `require` `main/p1.js`、不 `require('electron')`、不启 Electron、不写磁盘/`out`**；由现有 `scripts/run-unit.mjs` 自动发现并进入 `pnpm test`/CI。与 S4 的 `tests/typesSplit.test.js` 同思路（去注释 + 轻量源码扫描 + 内存负向变异），断言：

1. **文件集合**：`main/p1.js` 存在；`main/p1/` 恰好 6 个 `.js` 文件（common/imports/session/frameExport/streamExport/directExport），无 `index.js`、无别的文件；不允许 `.mjs`/`.cjs`/子目录。
2. **桶快照与顺序**：去注释后 `main/p1.js` 只允许 `'use strict'`、5 条 `const <id> = require('./p1/<域>')`（目标集合固定）、一个 `module.exports = { … }`；解析对象字面量键顺序，严格等于 25 项 `EXPECTED_PUBLIC`；**逐键断言值精确绑定到归属域的 `同名` 成员**（如 `VIDEO_EXTENSIONS: imports.VIDEO_EXTENSIONS`、`finishFrameExport: frameExport.finishFrameExport`），不接受别名/getter；拒绝重复键、spread、计算键、字符串键、`export`/`function`/状态声明、多余 require。
3. **域导出快照**：每个域模块 `module.exports = { … }` 的键集合严格等于 `EXPECTED_DOMAIN_EXPORTS[域]`（无漏、无多、无重复、无别名/spread/`export *`）；`common.js` 恰好导出 4 个工具；域导出必须为同名本地标识符（不得别名/getter）；禁止任何域导出 `parseVideoInfo`/`probeVideo`/`makeVideoDerivatives`/`hydrateCachedSource`/`resolveSequenceExportPlan`/`sessionPath`/`timestamp` 或别的域的名字。
4. **顶层语句全集**：先归一 CRLF 再 `stripComments`；扫描**全部顶层语句**（`function`/`async function`/`const`/`let`/`var`/`class`/顶层表达式/IIFE），名字/语句集合严格等于每模块的 `EXPECTED_DECLARATIONS` 白名单（25 个导出 + 11 个内部/工具 + 状态/常量）；拒绝 `exports.x =`、第二处 `module.exports`、`Object.assign(module.exports…)`、一行多声明符（`const a=1,b=2`）、重复同名声明、`__proto__` 键；防止残留行为代码或悄悄加新顶层语句。
5. **状态单写者**：`videoJobs`、`waveformJobs`、`activeExports`、`activeStreams`、`sessionActive`、`SAFE_MODE` 在各文件中只能出现在归属模块；`p1.js`/`common.js` 无顶层 `let`/`new Map`/`new Set`；`VIDEO_EXTENSIONS` 只在 `imports.js` 声明、在桶中只被引用。
6. **require 图与 DAG**：收集 7 个文件中所有 `require('…')` 字面量调用；任何非字面量 `require(` / `import(` 直接报错；`p1.js` 的 require 目标必须恰为 5 个域模块；域模块相对 require 只能是 `./common`；`common.js` 不得 require 任何本地模块；域间不得互相 require、不得 require 桶/`../main` 等；外部的 require 必须 ⊆ §3.1 每模块允许表（多余即报错）；DFS 断言无环；禁止 `module.exports = require(...)` 式转发。
7. **负向自测（写死变异，≥20 类；断言命中预期错误码/关键词，不只断言抛错）**：原 17 类（桶漏/多/重复/交换顺序、桶导出内部工具、桶含函数/状态声明、域漏公开导出、域多导出内部函数、域导出他域名字、跨域 require、域 require 桶、common require 域（环）、状态移到错误模块、`index.js` 存在、动态 require/`import(`、外部 require 超出白名单、`module.exports` spread）+ 值互换（如对调 `finishFrameExport`/`cancelFrameExport`）、别名或 getter、重名声明、多声明符/`var`/顶层表达式/`exports.x=`/`__proto__`。真实源码未变异时审计 0 错误。
8. **边界**：单测只证明**结构/出口/归属/DAG/状态单写者**；不证明运行时语义等价（由 D3 纯搬迁审计 + D4/D5 实际运行证明）；所有扫描器只读源码文本，不执行 `main/**`。

### 4.3 不改清单

- 不改：`main/main.js`、`main/preload.js`、其它 `main/*.js`（`project.js`/`exporter.js`/`transcoder.js`/`compositor` 等）、`shared/**`、`src-react/**`、`scripts/**`、`tests/**`（仅新增 `tests/p1Split.test.js`）、`package.json`、`tsconfig.json`、`biome.json`、`.c8rc.json`、`.github/**`、`pack-1-2-Player.ps1`、`release/**`、`runtime/**`、`version`（仍 1.4.1）。
- 允许改：`main/p1.js`；新增 `main/p1/*.js` 6 文件；新增 `tests/p1Split.test.js`；docs（ADR-0010、台账 T28、状态快照/交接/P4 方案/目录索引/知识库 README 等回填与测试计数 22→23）。
- 不新增依赖/不删依赖；不新增 npm script；不改 CI workflow（`pnpm verify` 自动发现第 23 个单测）。

## 5. 验证设计（D1–D8，实施后取证）

| 编号 | 验证 | 通过标准 |
|---|---|---|
| D1 | 新结构单测：`node tests/p1Split.test.js`；全量 `pnpm test` | 结构审计 0 错（含**每键值绑定 `<owner>.<同名>`**、顶层语句全集、重名/多声明检查）、≥20 类负向变异全部命中预期规则；`UNIT_SUMMARY files=23 failed=0` |
| D2 | 静态解析：`node --check` 7 个文件；`require.resolve('./main/p1')` → `main/p1.js`；所有字面量 require 的静态解析；`pnpm typecheck` | 语法全过；解析到桶（无 index.js 歧义）；所有 `../*`/`../../shared/*`/外部模块路径可解析；`pnpm typecheck` exit0 且 `SHARED_TYPES_OK modules=16 declarations=16 valueExports=105 tsc=0 program=ok`；`biome check` 仅对本次变更文件通过（`pnpm verify` 的 `biome lint .` + `biome format .` 是基线门禁；`biome check .` 基线不干净）；`require.resolve` 以仓库根为 cwd |
| D3 | 纯搬迁等价审计（gitignored 脚本，对照 `git show 3b174ca:main/p1.js`） | 35 个函数声明（24 公开 + 7 内部 + 4 common 工具）规范化后与基线逐字一致；**7 项顶层初始化表达式逐字一致**（5 个可变状态初值 + `VIDEO_EXTENSIONS` 字面值 + `SAFE_MODE` 的 `process.argv.includes('--safe-mode') || process.env.PT_SAFE_MODE === '1'`）；25 导出键顺序与归属一致（值绑定）；除 `os` 未用 require 与路径外无改写；输出 `P1_EQUIVALENCE functions=35 exported=25 mismatch=0 …` |
| D4 | `pnpm verify`；`pnpm e2e:smoke` | exit0：Biome（预计 138 = 131 + 6 域 + 1 测试，以实测为准）、tsc、unit 23、c8 门槛、Vite build 哈希与 1.4.1 一致（JS `76fe8535…` / CSS `2b9a0cd6…`）；smoke 43/43 仅附加 |
| D5 | **L3 全量回归（每步合入前必需）**：本地 `pnpm e2e:full`；每步另跑相关 harness | **每步** `pnpm e2e:full` **22/22 exit0**（21 Electron + t25 静态；记录 START/DONE/`bad=0`/`totalSec`/日志；约 19–20 分钟/次，期间不并行 E2E/构建/键鼠）；S2-1 附加重点 `t24`/`t23`/`t19`/`t20`/`t7`/`t8`/`t14`；S2-2 重点 `t24`/`t23`/`t19`/`t20`/`t13`/`t22`；S2-3 重点 `t24`/`t23`/`t19`/`t20` + 最终全量。子集不能替代全量。**L3 发布干跑不适用**：不改打包/发布脚本、不打包、不发版、不 tag/Release；`main/p1/` 入包范围以只读核对 `pack-1-2-Player.ps1:61` 为据（见 §6 风险）。 |
| D6 | 文档：`git diff --check`、相对链接扫描、`t25-verify` 20/20 | 0 whitespace 错；docs 相对链接 0 死链（计数记录）；`t25-verify` 20/20 exit0（其历史边界固定为 `07d0640..v1.4.1^{commit}`，不受 S2 影响） |
| D7 | 变更范围核对 | 相对起点 `3b174ca` 的 `git diff --name-status` 中代码仅 `M main/p1.js`、`A main/p1/*.js`（6）、`A tests/p1Split.test.js`（+ docs）；`git diff -- main/main.js main/preload.js shared src-react scripts package.json biome.json tsconfig.json .github pack-1-2-Player.ps1 release` 为空；留实跑输出 |
| D8 | 提交/CI 链（每步） | 每步单独 commit → 临时分支 → PR → 同 sha `verify` success → 快进 main → 临时分支删 → main push CI success；记录 PR 号/CI run；第 3 步后台账/状态快照/ADR 回填；未写用户验收 |

**验收口径**：D 证据通过 ≠ 已验收。实施前须用户明确确认（预计问题：「确认实施 S2」/「暂不实施」）；实施后请用户验收 S2 并确认是否启动 S3。未确认前台账不写「已验收」。S2 不改用户可见流程（纯后端重构），如实记录「用户验收依据 D 证据/是否逐项实机」由用户决定；如用户要求可抽查启动/导出/会话。

### 5.1 三步实施与每步门槛

| 步骤 | 内容 | 完成后状态 | 每步必过 |
|---|---|---|---|
| **S2-1** | 抽 `common.js` + `frameExport.js` + `streamExport.js` + `directExport.js`；`p1.js` 暂保留 imports/session 并转出导出 | 桶仍 25 键同序；3 个导出域已分；`p1.js` 约 650 行 | `node --check`；`pnpm verify`；smoke；`e2e:full` 22/22；**中间态 D3 部分核对含：已搬迁函数逐字 + 桶 25 键顺序 + 全部静态 require 目标解析（含相对路径改写）**；commit/PR/CI |
| **S2-2** | 抽 `imports.js`；`p1.js` 只剩 session（+ 转导出） | 桶仍 25 键同序；`p1.js` 约 180 行 | 同上（全量 22/22，重点导入/会话/画笔 harness；中间态 D3 部分核对同上） |
| **S2-3** | 抽 `session.js`；`p1.js` 变为纯桶；新增 `tests/p1Split.test.js`（第 23 单测）；完成 D3 全量等价审计、D7 范围 | 目标布局达成；D1–D8 全绿；提单请用户验收 S2 | `pnpm test` 23 文件；`pnpm verify`（Biome 预计 138）；smoke；**`e2e:full` 22/22**；D3/D6/D7 |

- 每步 commit 可单独 revert；不改 main 合并策略（受保护 main：临时分支 → PR → `verify` success → `PATCH` 快进 → 删临时分支，沿用 `demo/tools/out/gh-upload-commits.mjs` → `gh-protected-push.mjs`）。
- 如果 S2-1 或 S2-2 出现环境性 E2E 失败：保留失败证据、按状态快照已知坑判定并重跑（不掩盖）；产品回归则停下报告，不继续下一步。

## 6. 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| 隐藏耦合/跨域状态（例如 waveform 与 imports、frame 与 stream 共享 job） | 拆分后状态不同步、任务取消失效、内存残留 | 已逐项核对 7 项状态无跨域共享；单测锁状态单写者；函数体逐字比对；全量 E2E 覆盖导出/取消/会话/代理 |
| 相对 require 路径层级变化（`./x`→`../x`、`../shared/sequenceNaming`→`../../shared/sequenceNaming`） | 启动即 `MODULE_NOT_FOUND` 或加载错文件 | 路径表 §3.1 + D2 静态解析（逐字面量 require 解析目标存在）+ `node --check` + D5 实际启动/全量 E2E |
| `require('./p1')` 解析歧义 / 新 `index.js` | 主进程加载错误入口或递归 | 不建 `main/p1/index.js`；单测断言不存在；D2 `require.resolve` |
| 导出漏/多/乱序 / 内部函数变公开 | `main.js` 某 IPC 变 undefined；新增意外公共面 | 桶顺序快照 + 域导出集合 + 顶层声明白名单 + 负向变异 + D3 对照基线 |
| 搬迁时误改逻辑/错误文案/await/日志 | 静默行为回归，E2E 未必全覆盖 | 原样搬移；D3 35 函数逐字比对；不改清单 + D7 范围；全量 E2E；构建哈希不变 |
| `SAFE_MODE` 求值时机改变（惰性 require） | 安全模式失效/时序不同 | 桶 eager require 全域；不引入惰性；D3 检查入口 require 均为顶层静态 |
| 全量 E2E 约 20 分钟 × 3 + 环境干扰（前台游戏/画笔 CDP 超时/隐藏桌面） | 周期长、误报 | 每步先确认桌面空闲；失败保留证据并区分环境/产品；不并行键鼠/构建；不可用子集替代 |
| Biome 格式化把搬移文本改动 | 审阅 diff 噪声/形式变化 | 新文件落盘先 `pnpm exec biome check --write main/p1.js main/p1 tests/p1Split.test.js`；D3 允许空白归一化但逻辑逐字；D4 实测计数 |
| 打包遗漏 `main/p1/` | 下次发版启动失败 | `pack-1-2-Player.ps1:61` 按目录递归复制 `main`（只读核对）；不发版；下次发版干跑/解冒烟会实际验证 |
| 范围膨胀（顺手修 bug、动 main.js/1d 注释/加新公共 API） | 回归/审阅成本，违反 P4 切片 | 不改清单 + D7；任何扩项另立 ADR/用户确认 |
| 用户把 S2 当作功能区/布局改造 | 期待落空 | 明确 S2 仅后端文件组织，不改 UI/布局/功能；布局需求另行立项 |

## 7. 回滚

- 按步回滚：revert 对应 commit（S2-3 → S2-2 → S2-1）；若三步都已合入，可整体 revert 三个 commit 回到单文件；无数据迁移/无兼容层/无发布资产改动。
- 文档提交单独 revert。不改已发布 v1.4.0/v1.4.1 tag/资产；不新增 tag/Release。

## 8. 实施步骤（仅在设计评审通过 + 用户明确确认后）

1. 记录用户确认；创建分支/工作树按 S2-1 → S2-2 → S2-3 顺序落盘（每步独立 commit，不混 docs）。
2. S2-1：建 `main/p1/common.js` 与三个导出模块（逐字搬移）；改 `main/p1.js` 的 requires/模块边界与导出装配；`node --check`、`pnpm exec biome check --write main/p1.js main/p1`；跑 D4/D5 该步门槛；受保护 main 合入。
3. S2-2：建 `imports.js`；`p1.js` 收缩；同样门槛合入。
4. S2-3：建 `session.js`；`p1.js` 变纯桶；新增 `tests/p1Split.test.js`；`pnpm test` → 23 文件；D1–D8 全量取证（重点 D3 纯搬迁审计、D4 verify、D5 全量 22/22、D7 范围）；受保护 main 合入。
5. 回填台账 T28、状态快照、P4 方案、交接、目录索引、知识库 README、ADR §9.1；docs 提交（PR/CI）与 CI 回填；请用户验收 S2 并确认是否启动下一片 S3（`window.api` 收口到 `platform/`，另行 ADR/评审）。未确认前不启动 S3/S5/S6、1a/1d。

## 9. 独立设计评审记录

- **评审人**：`p4s2-design-reviewer`（未参与本设计的独立只读 subagent；只写 gitignored 探针 `demo/tools/out/p4s2-review/`，未改仓库文件、未运行构建/E2E、未 `require` 真实 `main/p1.js`/Electron；完整报告 `demo/tools/out/p4s2-review/REVIEW.md`）。
- **日期**：2026-12-21（首轮，只读设计评审）；快照基线 `3b174ca`、`main/p1.js` 1567 行 / 55,956 B / SHA-256 `1454EDDE…91A7`、ADR-0010（评审时 205 行，SHA-256 `C7D54203…`）与基线一致。
- **结论**：**【可进入实现】**——无阻断项（B：无）；S1–S5 为实现期加固建议，**已全部采纳并写入 §4/§5**（见下）。评审通过 ≠ 实现/验收；本评审未运行 `pnpm verify`/构建/E2E，运行时结论来自独立 sim 副本；**实现前仍需用户明确确认**。
- **已核对为正确/可行的关键事实**：基线 hash/行数一致；25 个导出键顺序与 §3.2 完全一致，35 函数 = 24 公开 + 7 内部 + 4 common 工具（25 个 `function` + 10 个 `async function`，无嵌套），42 个顶层声明（35 函数 + 7 状态）按 §3.1 映射无遗漏/重复；除 4 个 common 工具外无跨域引用；7 状态各行只属本域；15 条 require 仅 `node:os` 未使用；全文件仅 L1541 一处 `module.exports`；无 `__dirname/__filename/require.resolve/module.id/process.cwd`；`require('./p1')` 全仓唯一消费者在 `main/main.js:17`（使用 24 个成员；`rehydrateProject` 未用）；其余 main/preload/tests/scripts/harness 无 p1 路径引用。
- **独立模拟**（gitignored `sim`/`sim-stages`，仅副本 + stubs）：最终态 7 文件 `node --check` 0 失败；49 条静态 require 全解析；`require.resolve('./main/p1')` → `main/p1.js` 且无 `index.js`；运行时 25 键同序、类型全对（24 function + 1 array）、6 域键数 4/8/6/5/5/1 全匹配、7 模块 eager 加载、桶与域成员同一引用；默认 `SAFE_MODE` 下 `saveSession` 走通。中间态 S2-1 = 5 文件 / `p1.js` 560 行，S2-2 = 6 文件 / `p1.js` 219 行，均 `node --check` 0 失败且 25 键同序类型正确（「三步中间态始终 25 键兼容」结构上可实现，每步可 revert 成立）。
- **路径/打包/门禁**：需改写 `./x→../x`、`../shared/sequenceNaming→../../shared/sequenceNaming`，模拟后全解析，无 `__dirname` 下移一层安全；`pack-1-2-Player.ps1:61-65` 对 `main` 目录 robocopy /E → `main/p1/` 自动入包，L159 只对打包后 `main/p1.js` 算 sha；现有 22 个 `*.test.js`、`run-unit.mjs` 自动发现 → 加 `tests/p1Split.test.js` 即 23，`.c8rc.json` 不含 p1 覆盖率门槛不变；`biome.json` 含 `main/**/*.js`（仅排除 main/main.js）与 `tests/**/*.js`，Biome 131 + 6 + 1 = 138 成立；`biome check .` 基线不干净（既有 31 个 assist/organizeImports），而 `pnpm verify` 走 `biome lint .` + `biome format .`（基线 131 files 通过）；`biome check --write` 在 sim 副本只清 EOF 空行、不重排连续 CJS require，与纯搬迁不冲突；D5 每步全量 22/22 与重点 harness 合理，22 harness 均存在。
- **S1–S5 采纳（实现时必须满足）**：
  - **S1 值绑定**：§4.2.2 已要求桶每个键值必须精确绑定归属域的同名成员（如 `VIDEO_EXTENSIONS: imports.VIDEO_EXTENSIONS`、`finishFrameExport: frameExport.finishFrameExport`）并逐键断言；域导出须为同名本地标识符；负向补「值互换」「别名/getter」（否则键序对、值对调可漏检）。
  - **S2 顶层语句全集**：§4.2.4 已升级为 `function/async function/const/let/var/class`/顶层表达式/IIFE 全集白名单，拒绝 `exports.x=`、第二处 `module.exports`、`Object.assign(module.exports…)`、多声明符、重复同名声明、`__proto__` 键；`stripComments` 前先归一 CRLF；负向 ≥20 类。
  - **S3 SAFE_MODE 初值**：§5 D3 已改为 7 项顶层初始化表达式逐字一致（含 `SAFE_MODE` 的 argv/env 表达式）；已核对除 `main.js` 外无 argv/env 写入，求值时机风险可接受。
  - **S4 中间态核对**：§5.1 已要求 S2-1/S2-2 每步含 `node --check`、桶 25 键顺序、全部静态 require 目标解析（含相对路径改写）；`VIDEO_EXTENSIONS` 为 `const`，`module.exports` 放声明之后（文件尾）。
  - **S5 命令口径**：D2 已收窄为 `biome check` 仅变更文件通过（基线门禁仍 `pnpm verify`）；`require.resolve` 在仓库根 cwd 执行。
- **未阻断/未纳入**：无阻断项；评审未要求改设计。S1–S5 均只需在实现/单测/审计脚本中落实，不改变分域方案与三步顺序。

## 9.1 实现与验证记录（2026-12-21；用户 m11132「确认实施 S2」）

- **状态**：**S2 已实现、D1–D8 通过并合入 main；2026-12-21 用户 m11611「S2 通过，启动 S3」→ 已验收（验证人：用户；未逐项实机——L3 纯文件拆分）；S3 进入方案阶段（ADR-0011/T29）；后用户 m12352 2026-12-21「确认实施 S3」→ **S3 已实现、D1–D8 通过并合入 main，已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移）**（[ADR-0011](ADR-0011-P4-3-S3-window-api收口到platform适配层.md) Accepted + T29；三步 S3-1 `5d48908` → S3-2 `6ee5cc9` → S3-3 `cbf0024`）**（开发/D 证据不是用户验收）。用户 m11132 2026-12-21「确认实施 S2」→ 按本 ADR/T28 三步落盘；每步单独 commit、单独经受保护 main（临时分支 → PR → 同一 commit `verify` success → 快进 main → 临时分支删除 → main push CI success），每步合入前本地 `pnpm verify` + `pnpm e2e:smoke` + `pnpm e2e:full` 22/22。 文档回填提交 `b0167ba`（PR #24 校验 CI `50740169569`、main push CI `50740305582` success；最终回填 `82feaa7`（PR #25 校验 CI `50740678957`、main push CI `50740866011` success）→ `9c19ed4`（PR #26 校验 CI `50741156374`、main push CI `50741340578` success））。 后续进展（2026-12-21）：用户 m12352「确认实施 S3」→ S3 已实现、D1–D8 通过、已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移）（三步 S3-1 `5d48908` → S3-2 `6ee5cc9` → S3-3 `cbf0024`；[ADR-0011](ADR-0011-P4-3-S3-window-api收口到platform适配层.md) Accepted + T29；`window.api` platform 外 138/138→0，9 个 platform 模块 + 第 24 单测 `tests/windowApiBoundary.test.js`）；S5/S6、1a/1d 仍未启动；未 tag/Release。
- **实现与提交（三步）**：
  - **S2-1** `0aa5b39fbe369db4d2dc52405f121faff4ae6a5e`（`refactor(p1): 拆分帧/流/直通导出与共享工具（S2-1）`，5 files +1112/−1046）：新增 `main/p1/common.js`（69 行）、`directExport.js`（133 行）、`frameExport.js`（527 行）、`streamExport.js`（344 行）；`main/p1.js` 531 行暂留 imports/session 并转出；PR **#21** 校验 CI `50732816262` success → main push CI `50732995609` success；`pnpm verify` exit0（Biome 135、unit 22、c8、build 同 1.4.1）；smoke 43/43；本地 `e2e:full` 22/22 exit0（START `2026-12-21T04:47:26.040Z` → DONE `2026-12-21T05:06:54.780Z`，scripts=22 bad=0 totalSec=1168.7，`out/p4s2-impl/e2e-full-s21.log`）；阶段等价审计 mismatch=0。
  - **S2-2** `51d925feba262f0c7880ec6c3bbcba79f8e71e40`（`refactor(p1): 抽出导入域模块 imports.js（S2-2）`，2 files +377/−352）：新增 `main/p1/imports.js`（366 行）；`main/p1.js` 204 行仅剩 session；PR **#22** 校验 CI `50735815025` success → main push CI `50735977082` success；`pnpm verify` exit0（Biome 136、unit 22、build 同 1.4.1）；smoke 43/43；本地 `e2e:full` 22/22 exit0（START `2026-12-21T05:11:08.689Z` → DONE `2026-12-21T05:30:37.027Z`，bad=0 totalSec=1168.3，`out/p4s2-impl/e2e-full-s22.log`）。
  - **S2-3** `12cddcc994c3808bdaf5a839a7e4077b1ece4656`（`refactor(p1): 抽出会话域并改为兼容桶（S2-3）`，3 files +1414/−189）：新增 `main/p1/session.js`（194 行）；`main/p1.js` 改为 35 行 / 1591 B 纯兼容桶（仅 `'use strict'`、5 条 eager require、25 键显式映射同序）；新增 `tests/p1Split.test.js`（1212 行，第 23 个单测）；PR **#23** 校验 CI `50738812450` success → main push CI `50738978666` success；`pnpm verify` exit0（Biome 138、unit 23、c8、build 同 1.4.1）；smoke 43/43；本地 `e2e:full` 22/22 exit0（START `2026-12-21T05:34:57.941Z` → DONE `2026-12-21T05:54:27.016Z`，bad=0 totalSec=1169.0，`out/p4s2-impl/e2e-full-final.log`）。
- **最终文件**（相对 `3b174ca`）：`M main/p1.js`（35 行 / 1591 B 桶）；`A main/p1/common.js`（70 行 / 2320 B）、`imports.js`（367 行 / 11078 B）、`session.js`（195 行 / 7114 B）、`frameExport.js`（528 行 / 20098 B）、`streamExport.js`（345 行 / 12140 B）、`directExport.js`（134 行 / 4133 B）；`A tests/p1Split.test.js`（1212 行 / 37894 B）。不建 `main/p1/index.js`；桶 eager require 5 域（imports/session/frameExport/streamExport/directExport），common 不进桶。
- **D1（单测）**：`node --test tests/p1Split.test.js` → 44 tests / 44 pass / 0 fail（4 正向 + 40 类负向变异，每类命中预期错误码；`out/p4s2-impl/p1Split-test.log`）；`pnpm test` → `UNIT_SUMMARY files=23 failed=0`。
- **D2（静态/类型）**：`node --check` 7 文件全过；`require.resolve('./main/p1')` → `main/p1.js`（仓库根 cwd），`main/p1/index.js` 不存在；49 条顶层字面量 require 全部解析（`UNRESOLVED 0`，`out/p4s2-impl/d2-check.log`）；`pnpm typecheck` exit0 + `SHARED_TYPES_OK modules=16 declarations=16 valueExports=105 tsc=0 program=ok`。
- **D3（纯搬迁等价审计）**：`P1_EQUIVALENCE {"stage":"final","files":7,"functions":35,"exported":25,"states":7,"requires":49,"requireUnresolved":0,"mismatch":0,"problems":[]}`（`out/p4s2-impl/audit-final.log`）；35 函数、7 项顶层初始化表达式、25 导出键顺序与绑定对照 `3b174ca:main/p1.js` 逐字一致；mismatch=0、problems=[]。
- **D4（verify + smoke）**：`pnpm verify` exit0（`out/p4s2-impl/verify-final.log`：Biome 138、tsc 0、unit 23、c8 95.27/83.89/93.25/95.27、build `index-ClhHrtkQ.js` 645.77 kB / `index-CDSPAsy6.css` 134.10 kB，哈希同 1.4.1 `76FE8535…` / `2B9A0CD6…`）；`pnpm e2e:smoke` exit0（43/43，`out/p4s2-impl/smoke-final.log`，附加）。
- **D5（全量 E2E）**：三步每步合入前本地 `pnpm e2e:full` **22/22 exit0**，`FULL_E2E_EXIT=0`（记录见上：totalSec 1168.7 / 1168.3 / 1169.0；日志 `out/p4s2-impl/e2e-full-{s21,s22,final}.log`；21 个 Electron harness + t25 静态）。**L3 发布干跑不适用**：不改打包/发布脚本、产物或版本，不 tag/Release，非发版；只读核对 `pack-1-2-Player.ps1:61` 递归复制 main 目录，新 `main/p1/` 会入下次发版包。
- **D6（文档）**：`git diff --check` 0；相对链接扫描（docs + 根 README/AGENTS/CHANGELOG + demo/tools/README）66 md / 404 处 / 0 死链；`t25-verify` 20/20 exit0（`out/p4s2-impl/t25-final.log`）。
- **D7（范围）**：`git diff --name-status 3b174ca 12cddcc -- main src-react shared tests scripts package.json biome.json tsconfig.json .github release` → 仅 `M main/p1.js`、`A main/p1/*.js`（6）、`A tests/p1Split.test.js`；`main/main.js`、`main/preload.js`、其它 main、shared、src-react、scripts、package.json、biome/tsconfig、.github、release 0 改动（docs 回填另计）。
- **D8（PR/CI）**：三步 PR #21/#22/#23 校验 CI `50732816262` / `50735815025` / `50738812450` 与 main push CI `50732995609` / `50735977082` / `50738978666` 全 success；临时分支已删。
- **回滚**：按步或整体 revert（S2-3→S2-2→S2-1 或单 commit）；无迁移、无数据兼容层、无已发布资产/版本改动。
- **下一步**：用户 m12352 2026-12-21「确认实施 S3」→ S3 已实现、D1–D8 通过并合入 main；**S3 已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移）**；下一步待用户确认范围（P4-3 只剩 S5/S6；1a/1d 未启动须另行确认；不改旧撤销；未 tag/Release）。

## 10. 参考

- [ADR-0008：P4-3 总纲与 S1](ADR-0008-P4-3-结构治理总纲与S1-shared声明契约.md)
- [ADR-0009：P4-3 S4——types.ts 按域拆分](ADR-0009-P4-3-S4-types域拆分与类型桶兼容.md)
- [P4 体系与知识持续治理方案](../../计划评审-2026-12-20-P4体系与知识持续治理方案.md) §8（S2 条目与顺序）
- [架构与代码目录索引](../架构与代码目录索引.md)；[状态快照](../../状态快照.md)；[产品改造台账](../../产品改造台账.md) T27/T28；[项目边界与拒绝清单](../项目边界与拒绝清单.md)

> **后续进展（2026-12-21）**：用户 m13611 选择「先 S6，再 S5 的 i18n.ts」→ **S6 已验收（用户 m14573 2026-12-22「S6 通过」；验证人：用户；未逐项实机——L3 纯文件归档）；S6-1 已实施、D1–D7 通过**（[ADR-0012](ADR-0012-P4-3-S6-demo-tools归档与遗留目录评估.md) Accepted + 台账 T30；用户 m14129 2026-12-21「确认」；138 候选 + `.tmp-scan/` 14 已 `git mv` 归档、内容零改）；S5-1 已实现（2026-12-22；[ADR-0013](ADR-0013-P4-3-S5-i18n按域拆分与兼容桶.md) Accepted + T31；用户 m15223「确认」；`1f97f67`，D1–D6 通过、已验收（用户 m15830 2026-12-22「S5 通过」；验证人：用户；未逐项实机——L3 纯结构迁移，依据 D1–D6 证据与用户明确确认））；1a/1d 仍未批准；未 tag/Release。
