# ADR-0011：P4-3 S3 —— `window.api` 收口到 `src-react/platform` 适配层

> 状态：**Accepted（2026-12-21 用户 m12352「确认实施 S3」；已按本 ADR/T29 三步 S3-1→S3-3 实现并合入 main，D1–D8 通过；后于 2026-12-21 用户 m13387「通过，下一步我们计划是什么」→ 已验收（验证人：用户；未逐项实机——L3 纯结构迁移，依据 D1–D8 证据与用户明确确认））** · 日期：2026-12-21 · 依据：用户 m11611「S2 通过，启动 S3」；`docs/计划评审-2026-12-20-P4体系与知识持续治理方案.md` §8 S3；ADR-0008/0009/0010。用户 m11611「S2 通过，启动 S3」→ 四轮独立设计评审通过【可进入实现】→ 用户 m12352「确认实施 S3」→ 已实现、D1–D8 通过；后于 2026-12-21 用户 m13387「通过，下一步我们计划是什么」→ 已验收（验证人：用户；未逐项实机——L3 纯结构迁移；见 §9.5、§9.6）。
> 关联：台账 T29；基线 `9c19ed40f1069d692e24d4f58a7d597025bdc8f3`（S2 最终回填，S2 已验收）。

## 1. 背景与问题

- P2b/T21 建立了 `src-react/platform/*` 适配层（files/settings/window/maya/transcode/storage），把 App/hooks 的 `localStorage` 与大部分 `window.api` 迁入；但 1.4.x 期间新增的导出、导入、转码、工具窗等调用仍直接访问 `window.api`，平台边界只完成了一部分。
- 2026-12-21 对 `src-react/**/*.{ts,tsx}` 实测（occurrence 计数；raw 文本含 1 条注释）：**24 个文件 / 174 处 `window.api`**；其中 `src-react/platform` 共 6 个文件、**5 个文件含 36 处**（`files.ts` 23 含 L3 注释 1 条即代码 22、`window.ts` 8、`maya.ts` 2、`settings.ts` 2、`transcode.ts` 1；`storage.ts` 0），**platform 外 19 文件 / 138 处**（含 `window.api?.`、`window.api!`、`const api = window.api` 别名）。去注释后的代码 occurrence 为 173（platform 35、platform 外 138）；逐行计数 170（`SettingsDialog.tsx:78` 3 次、`ExportDialog.tsx:149` 2 次、`:720` 2 次同行多 occurrence）。
- 影响：① 界面/逻辑组件与 preload 桥直接耦合，难测试、难替换；② 同一方法在可选/严格两种语义间混用；③ 事件订阅 channel 是散落字符串，无统一类型/清单；④ S3 是 P4-3 既定顺序（S1→S4→S2→**S3**→S5）的下一片，用户已确认启动方案阶段。
- 目标不是“消灭 `window.api`”，而是把直接访问集中到 `src-react/platform/` 的域适配器，`platform` 之外 0 处；**不改任何产品行为、文案、布局或数据契约**。

## 2. 目标与非目标

**目标**

1. `src-react/platform` 之外 0 处 `window.api`（含 `window.api?.`、`window.api!`、别名与 `window["api"]`）；`src-react/platform` 是唯一直接访问 preload 桥的地方。
2. 新增 3 个适配器：`platform/export.ts`（导出域）、`platform/events.ts`（19 个事件 channel 的类型化订阅）、`platform/tools.ts`（工具窗/画笔命令）；扩展现有 5 个适配器（files/settings/maya/window/transcode）。最终共 **9 个** platform 模块，**不建** `platform/index.ts` 桶。
3. 保持原调用点的**可选/严格语义**：`window.api?.` 仍为可选（`T | undefined`）；`window.api!` 或 `if (!window.api) return;` 守卫后的调用仍为严格（桥缺失时按原样抛错/早退），不静默吞掉。
4. 事件统一经 `events.ts`：19 个 channel 的联合类型 + `on(channel, cb): () => void`（无桥返回 noop disposer）；所有调用点的 channel 必须在该集合内。
5. 第 24 个 Node 单测 `tests/windowApiBoundary.test.js`（纯静态）锁边界、platform 模块清单、channel 清单与负向样例；同步更新 `tests/appBoundaries.test.js` 的 App/platform 断言。
6. 因渲染源码变化，Vite 构建哈希会变：`demo/tools/t25-verify.mjs` 的“manifest T25 构建与当前 dist 相同”改为“与冻结的 1.4.1 常量相同”（保持 check ID 与 T25 manifest 不变）；新构建哈希在 D4 如实记录。

**非目标（S3 不做）**

- 不改 `main/**`、`main/preload.js`、`main/p1.js`/`main/p1/*`、`shared/**`、IPC 名称与参数、数据契约、导出格式、能力矩阵；不改 `src-react/types.ts`/`types/*` 的导出；不改旧撤销（`history`/undo-redo 逻辑）。
- 不改 UI 布局、组件可见行为、交互流程、文案（迁移只替换桥的获取方式；错误分支/提示保持原字句）。不改 `package.json` 版本（仍 1.4.1）、依赖、脚本、`biome.json`、`tsconfig.json`、`.c8rc.json`、`.github/workflows/ci.yml`、打包/发布脚本、`release/**`。
- 不新增功能/入口/组件/状态；不“顺手修 bug”；不碰 `window.api` 之外的 P2b 平台模块职责划分；不引入 UI 框架/布局系统。
- 不启动 S5（大文件逐拆）/S6、1a/1d、验收自动化阶段 2、MMR/代理、外部工具、远程沙箱/hooks、1000 行硬门禁；不改 v1.4.0/v1.4.1 tag 与资产；不 tag/Release。
- 不把 S3 加入 `demo/tools/acceptance-manifest.json`，不改 T23/T25 的 `expected.build`（它们是历史验收目标）。`acceptance-run --target T23/T25` 在基线 `9c19ed4` **已被 S1/S2 的产品 diff 阻断**（实测 T23 25 个、T25 22 个产品文件 diff；见 §4.5），S3 后继续阻断并额外叠加构建哈希不匹配；属预期，不是回归；S3 以 `pnpm verify` + E2E 为证据。

## 3. 基线事实（2026-12-21，HEAD `9c19ed4` = origin/main）

### 3.1 `window.api` 分布（实测，按 `window\.api` 出现次数）

| 批次 | 文件 | 处数 | 备注 |
|---|---|---:|---|
| S3-1 | `src-react/lib/exporter.ts` | 21 | 全部 `window.api!`（严格） |
| S3-1 | `src-react/components/SettingsDialog.tsx` | 20 | 大部分可选；`updateSettings`/`reconnectMaya`/`getMayaStatus` 有严格调用 |
| S3-1 | `src-react/components/ExportDialog.tsx` | 17 | 全部可选（`window.api?.` 或 guarded） |
| S3-1 | `src-react/main.tsx` | 1 | `window.api?.logRendererEvent?.(...)`（可选） |
| S3-1 | `src-react/store/editorStore.ts` | 1 | `void window.api?.updateSettings(...)`（可选） |
| S3-2 | `src-react/components/TranscoderWindow.tsx` | 17 | 16 处可选 + `const api = window.api`（`getPathForFile`，严格） |
| S3-2 | `src-react/lib/clipActions.ts` | 10 | 5 处可选 pick* + 5 处 `window.api!`（separateAudio/importVideo/importAudio×2/importSingleImage） |
| S3-2 | `src-react/components/ImportDialog.tsx` | 6 | 3 处可选 + 3 处严格（analyzeImages/`if (!window.api) return;` 后 detectNaming/commitImages） |
| S3-2 | `src-react/lib/seqProvider.ts` | 4 | `window.api as unknown as {...}`（顶层 seqOpen/seqNext/seqClose；前两者严格 + seqClose 可选） |
| S3-2 | `src-react/components/MaterialLibrary.tsx` | 2 | `if (!window.api || …) return;` + 严格 separateAudio |
| S3-2 | `src-react/lib/fbx.ts` | 1 | 严格 `window.api!.p1.readFbx` |
| S3-2 | `src-react/lib/waveform.ts` | 1 | 严格 `window.api!.p1.waveform` |
| S3-3 | `src-react/App.tsx` | 13 | 1 个 `if (!window.api) return;` + 12 个 `window.api.on(...)` |
| S3-3 | `src-react/components/Inspector.tsx` | 7 | 6 处可选 + 1 处守卫后严格 separateAudio |
| S3-3 | `src-react/components/Viewer.tsx` | 5 | `window.api?.p1` 别名 + 2 事件 + getBrushState/setMayaFrame 可选 |
| S3-3 | `src-react/components/CropWindow.tsx` | 4 | 1 事件 + 3 可选方法 |
| S3-3 | `src-react/components/MontageWindow.tsx` | 3 | 1 事件 + 2 可选方法 |
| S3-3 | `src-react/components/PaintWindow.tsx` | 3 | `const api = window.api; if (!api) return;` + api.on + 2 可选方法 |
| S3-3 | `src-react/components/BrushToolboxWindow.tsx` | 2 | 全部可选 |
| — | **platform 外合计** | **138 / 19 文件** | 另有 platform 6 个文件中 5 个含 36 处（`files.ts` 23 含 L3 注释 1 条、`window.ts` 8、`maya.ts` 2、`settings.ts` 2、`transcode.ts` 1；`storage.ts` 0）；总计 **174 / 24 文件**（24 = platform 外 19 + platform 内 5）；去注释代码 occurrence 173（platform 35） |

### 3.2 现有 platform 模块（`src-react/platform`，6 文件 / 162 行）

| 文件 | 行数 | 当前导出（摘要） |
|---|---:|---|
| `files.ts` | 92 | `hasApi()`、pickImageFolder/pickImages/pickVideo/pickSingleImage/pickAudio/pickFbx/pickPsd/pickExposureCsv、scanImages、readPsd、writePsdLayer、importVideo、importSingleImage、getImageSource、getPathForFile、saveProject、openProject、loadSession、saveSession、clearSession、restoreImageProxies（21 个） |
| `settings.ts` | 9 | getSettings、updateSettings |
| `window.ts` | 37 | WindowStateInfo、toggleFullscreen、setAlwaysOnTop、getWindowState、onToggleFullscreenShortcut、setZoom、windowControl、createDiagnostics、logRendererEvent |
| `maya.ts` | 9 | getMayaStatus、getMayaBridgeStatus |
| `transcode.ts` | 3 | openTranscoder |
| `storage.ts` | 12 | getItem、setItem、removeItem |

### 3.3 事件 channel（19 个，当前散落 6 个文件）

`proxy:updates`、`proxy:progress`、`proxy:error`、`video:derivative`、`maya:status`、`maya:bridge`、`p1:maya-frame`、`p1:safe-mode`、`p1:crop-apply`、`p1:paint-apply`、`p1:montage-apply`、`p1:open-psd`（App 12 个）；`p1:brush-state`、`p1:brush-command`（Viewer）；`p1:crop-payload`（CropWindow）；`p1:montage-payload`（MontageWindow）；`p1:paint-payload`（PaintWindow）；`p1:transcode-progress`、`p1:transcode-done`（TranscoderWindow）。

### 3.4 约束与既有测试

- `tests/appBoundaries.test.js`（226 行）当前断言：App 的 `window.api` 恰 13 处（12 个 `const offX = window.api.on(` + 1 个 `if (!window.api) return;`）；platform 六模块导出名清单；若干 `?.` 可选 Promise 语义；`!/window\.api\??\.?p1/.test(app)` 等。S3-3 必须把 App 断言改到新形态（0 个 `window.api`、12 个 `eventsApi.on(`、`if (!filesApi.hasApi()) return;`），同时保留其余断言（hooks 无 window.api/localStorage、9 个 `fileBridge.hasApi()` 等）。
- `src-react/vite-env.d.ts` 声明了 `Window.api?: { … p1: P1Api; … }`；本次不修改该声明。`seqOpen/seqNext/seqClose` 位于 `window.api` 顶层（不在 `p1` 下），`seqProvider` 目前用 `as unknown as` 强转。
- `src-react/main.tsx` 仍按 query 选择主窗/裁切窗/集合窗/画笔工具窗/转码窗；S3 只迁 `logRendererEvent` 调用，不改路由。
- 构建基线（1.4.1）：`dist-react/assets/index-ClhHrtkQ.js` sha256 `76fe8535…fabb`、`index-CDSPAsy6.css` sha256 `2b9a0cd6…ed64`；`demo/tools/acceptance-manifest.json` 的 T23/T25 `expected.build` 指向该哈希；`t25-verify` 的 `t25-acceptance-manifest-t25-target-complete` 当前校验 manifest 哈希 == 当前 dist；本 ADR 把它改为只校验 manifest 与冻结 1.4.1 常量相等、不再读取当前 dist（原因见 §4.4/§4.5）。S3 改 `src-react` 后构建文件名/哈希预期变化（见 §4.5）。

## 4. 设计

### 4.1 最终 `src-react/platform/` 结构（9 模块；无 index 桶）

| 模块 | 变更 | 职责 / 新增导出（S3 后） |
|---|---|---|
| `files.ts` | 扩展 | 保留现有 21 导出；新增 `hasSeqApi()`（**truthy 等价**：`Boolean(window.api?.seqOpen && window.api?.seqNext && window.api?.seqClose)`，见 §4.2 特殊点③）、可选 `cacheStats`、`clearCache`、`seqClose`；**严格** `seqOpen`、`seqNext`、`importAudio`、`separateAudio`、`analyzeImages`、`detectNaming`、`commitImages`、`readFbx`、`waveform`；以及混合方法的严格变体 `importVideoStrict`、`importSingleImageStrict`、`getPathForFileStrict`（见 §4.2）。`seqOpen/seqNext/seqClose` 直接使用 `Window.api` 顶层**已有声明**（`src-react/vite-env.d.ts:160-162,192-202`，required）：`hasSeqApi` 与可选的 `seqClose` 用 `window.api?.seq*`；**严格的 `seqOpen`/`seqNext` 用 `window.api!.seqOpen(...)` / `window.api!.seqNext(...)`**（规则 2：桥缺失须抛错/rejection，不得用 `?.` 静默返回 `undefined`）；**不需要 `SeqApi` 局部类型，也不需要 `window.api as unknown as` 强转**（`window.api` 强转 0 处；基线另有 9 处与 `window.api` 无关的合法 `as unknown as` 不在 S3 范围；B5/B8 修订） |
| `settings.ts` | 扩展 | + 可选 `getAppInfo`；+ 严格 `updateSettingsStrict`（`window.api!.updateSettings`，专供原严格调用点） |
| `window.ts` | 扩展 | + 可选 `openPath`、`showItemInFolder`、`openLog`、`getRecentLog`、`openUserGuide` |
| `maya.ts` | 扩展 | + 严格 `reconnectMaya`、`getMayaStatusStrict`；+ 可选 `disconnectMayaBridge`、`probeMayaBridge`、`setMayaFrame` |
| `transcode.ts` | 扩展 | + 可选 `transcodePlan`、`pickTranscodeSource`、`pickTranscodeImages`、`pickTranscodeOutput`、`pickTranscodeFolder`、`startImageConvert`、`startTranscode`、`cancelTranscode`、`renamePickFiles`、`renamePickFolder`、`renamePickOutputDir`、`renameCheckTargets`、`renameExecute` |
| `export.ts` | **新增** | 严格（`window.api!.p1.*`）：`beginExport`、`writeFrame`、`finishExport`、`cancelExport`、`beginStreamExport`、`writeStreamFrame`、`writeStreamChunk`、`finishStreamExport`、`cancelStreamExport`、`directVideoExport`；可选：`previewSequenceExport`、`defaultMovPath`、`defaultPngDir`、`chooseMovPath`、`chooseDir`、`saveMarkersCsv` |
| `events.ts` | **新增** | `EVENT_CHANNELS`（19 个，as const）、`EventChannel` 联合类型、`on(channel: EventChannel, handler: (payload: unknown) => void): () => void`（`window.api?.on(...) ?? (() => {})`）；**回调 payload 用 `unknown`**，不收紧为每 channel 映射，保留调用方既有解构/判空/`as` 断言（S4 采纳） |
| `tools.ts` | **新增** | 可选（`window.api?.p1?.…`）：`openCropWindow`、`cropPreview`、`applyCropWindow`、`cancelCropWindow`、`openMontageWindow`、`applyMontageWindow`、`cancelMontageWindow`、`brushToggle`、`brushClose`、`getBrushState`、`sendBrushCommand`、`applyPaintWindow`、`cancelPaintWindow`。其中 `brushToggle`/`brushClose`/`getBrushState` 保留**方法级可选**（`?.method?.(...)`）；`sendBrushCommand` 与基线一致**仅对象级可选**（实现 `window.api?.p1.sendBrushCommand(command)`，不写 `?.sendBrushCommand`），返回 `void`（`ipcRenderer.send`，不是 Promise）；`brushClose` 返回 `Promise<void> | undefined`（见 §4.2；S13 修订） |
| `storage.ts` | 不变 | localStorage 封装（不涉及 `window.api`） |

- **不建** `platform/index.ts`；调用方按域从具体模块导入，保持 tree-shaking/可读性，避免新桶。
- `events.ts` 的 `on` 返回 disposer 一律为函数（无桥为 noop）；原 `window.api?.on(...)` 返回 `undefined` 时各调用点的 cleanup（`off?.()` / `if (off) off()`）仍需兼容。回调里不改变原有 payload 解构/断言/错误分支。

### 4.2 适配器语义规则（保真，逐调用点）

1. **可选**：原代码 `window.api?.x(...)`、`window.api?.p1.x(...)`（含跨行、别名后可选）→ 适配器返回 `Promise<T | undefined>`（或 `T | undefined`），实现用 `window.api?.`；桥缺失时得到 `undefined`，**可选链贯穿**：原式 `window.api?.x().then/.catch/.finally(...)` 的 `?.` 短路整条 Promise 链；迁移后必须保留贯穿链，写成 `adapter.x()?.then(...)` / `?.catch(...)` / `?.finally(...)`（或先取局部变量判空），不得把 `?.then` 改成裸 `.then`（TS18048 / 运行时 TypeError）。18 处链点：`SettingsDialog.tsx` 88 cacheStats、567 probeMayaBridge、648 getMayaBridgeStatus、938/944/963 setZoom、1060 createDiagnostics；`ExportDialog.tsx` 162 getSettings、188 getAppInfo、206 previewSequenceExport、227/231 updateSettings、305/313 getRecentLog；`ImportDialog.tsx` 348 getSettings、434 updateSettings；`Viewer.tsx` 372 getBrushState、748 setMayaFrame。已有守卫的原式（`SettingsDialog` L78 Promise.all、`ExportDialog` L349-350、`TranscoderWindow` L145 `if (!request)`）保持原样，不强加 `?.`。
2. **严格**：原 `window.api!.x(...)`、或经 `if (!window.api) return;` 守卫后的 `window.api.x(...)` → 适配器实现用 `window.api!.x(...)`（非空断言）；若桥缺失，保持与原先相同的抛错/rejection（不返回 `undefined` 静默成功）。守卫点改为 `if (!filesApi.hasApi()) return;`（不改变早退语义）：6 处为 `App.tsx` L832、`Inspector.tsx` L479、`ImportDialog.tsx` L385、`MaterialLibrary.tsx` L105、`PaintWindow.tsx` L36、`seqProvider.ts` L53 hasSeqApi；另 `SettingsDialog.tsx` L142/L148/L151 三处原 `!` 严格点用 Strict 变体。
3. **同一方法混合调用**（既有可选又有严格）：保留原可选适配器不变；新增带 `Strict` 后缀的严格适配器专供严格调用点，例如 `settingsApi.updateSettings`（可选，ExportDialog/ImportDialog/editorStore 继续用）与 `settingsApi.updateSettingsStrict`（SettingsDialog L142）；`mayaApi.getMayaStatus` 与 `mayaApi.getMayaStatusStrict`（SettingsDialog L151）；`filesApi.importVideo` 与 `filesApi.importVideoStrict`（clipActions L63）；`filesApi.importSingleImage` 与 `filesApi.importSingleImageStrict`（clipActions L71）；`filesApi.getPathForFile` 与 `filesApi.getPathForFileStrict`（TranscoderWindow L485/489；后者必须保留原 try/catch，见特殊点⑤）。
4. **仅严格用的新方法**（`importAudio`、`separateAudio`、`analyzeImages`、`detectNaming`、`commitImages`、`readFbx`、`waveform`、`reconnectMaya`、`seqOpen`、`seqNext`、`export.ts` 的 10 个导出方法）直接用严格实现；**仅可选用的新方法**（transcode 13 个、tools 13 个、window 5 个、events、export 的可选方法，其中 `saveMarkersCsv` 归 `exportApi`）用可选实现。**方法级可选**（桥对象在、方法可能不在）：`toolsApi.brushToggle`、`toolsApi.brushClose`、`toolsApi.getBrushState`、`mayaApi.probeMayaBridge`、`windowApi.logRendererEvent`（5 个，不含 `sendBrushCommand`）必须写成 `adapter.method?.(...)`（或实现内显式 presence 检查），缺失时返回 `undefined`，不得变成严格/裸调。`toolsApi.sendBrushCommand` 与基线一致仅对象级可选（`window.api?.p1.sendBrushCommand(command)`），调用侧直接调用（S13 修订）。
5. **特殊点**：① `Viewer.togglePaint` 原为 `const api = window.api?.p1; if (!api?.brushToggle) { setBrushError(原句); return; } api.brushToggle().then(...).catch(...)` → `const request = toolsApi.brushToggle?.(); if (!request) { 同原错误提示; return; } request.then(...).catch(...)`（方法级可选；缺失时仍给原提示）；② `BrushToolboxWindow` 的 `if (api?.brushClose) void api.brushClose(); else window.close();` → `const closing = toolsApi.brushClose?.(); if (closing) void closing; else window.close();`（保留“无 brushClose 时 window.close()”回退）；`sendBrushCommand` 保持基线对象级可选：`toolsApi.sendBrushCommand(command)`（实现 `window.api?.p1.sendBrushCommand(command)`，void，不写方法级 `?.`）；③ `seqProvider`：`hasSeqApi()` 替代 `!api?.seqOpen || !api.seqNext || !api.seqClose` 的前置检查，按原 **truthy** 语义（`Boolean(window.api?.seqOpen && window.api?.seqNext && window.api?.seqClose)`，不改成 `typeof === 'function'`）；`seqOpen`/`seqNext` 严格（原强转后直接调用），实现分别用 `window.api!.seqOpen(...)` / `window.api!.seqNext(...)`（规则 2）；`seqClose` 可选，实现用 `window.api?.seqClose(...)`；`hasSeqApi` 用 `window.api?.seq*` 检测；**无 `SeqApi` 局部类型、无 `window.api as unknown as` 强转**（B5/B8 修订）；④ `PaintWindow`：`const api = window.api; if (!api) return;` → `if (!filesApi.hasApi()) return;` 后 `eventsApi.on(...)`；⑤ `TranscoderWindow` 的 `const api = window.api` 仅用于 `api.getPathForFile(file)` → `filesApi.getPathForFileStrict(file)`，**保留原 try/catch 与 `if (!full) continue`**（桥/方法缺失被捕获为 `full=''` → 跳过；不得去掉 try/catch 让其抛错）；⑥ 事件订阅：App 保留 `if (!filesApi.hasApi()) return;` 后用 `eventsApi.on`；Viewer/Crop/Montage/Transcoder 的可选订阅改为 `eventsApi.on`（无桥 noop，等价于无事件；cleanup 仍是 `off?.()` 或 `off()`）；⑦ `Inspector` 的 `window.api?.p1.saveMarkersCsv(...)` → `exportApi.saveMarkersCsv(...)`（`pickExposureCsv` 仍走 `filesApi`，见 §4.3）；⑧ `SettingsDialog.probeMayaBridge` 保留原链式可选——方法缺失时 `probing` 停在 `true` 是旧行为，本次不修；`Viewer.getBrushState?.()` 同理叠加 `?.then/?.catch`。
6. **不改变**任何业务逻辑、条件、提示文案、参数/返回值类型断言；只替换“从哪里拿桥调用”。类型断言（`as Source`/`as AppSettings` 等）与错误处理保留。

### 4.3 调用点 → 适配器映射（按批次）

**S3-1（60 处 / 5 文件 → 0）**

- `lib/exporter.ts`（21）：`exportApi.beginStreamExport/writeStreamChunk/finishStreamExport/cancelStreamExport/directVideoExport/beginExport/writeStreamFrame/writeFrame/finishExport/cancelExport`（均严格）。
- `components/SettingsDialog.tsx`（20）：`settingsApi.getSettings`（可选）、`settingsApi.getAppInfo`（可选）、`mayaApi.getMayaStatus`（可选 L78）/`mayaApi.getMayaStatusStrict`（严格 L151）、`filesApi.cacheStats`（可选）、`filesApi.clearCache`（可选）、`settingsApi.updateSettingsStrict`（L142）、`mayaApi.reconnectMaya`（L148）、`mayaApi.probeMayaBridge`（可选）、`mayaApi.disconnectMayaBridge`（可选）、`mayaApi.getMayaBridgeStatus`（可选）、`windowApi.setZoom/openPath/openLog/createDiagnostics/showItemInFolder/openUserGuide`（可选）。
- `components/ExportDialog.tsx`（17）：`windowApi.defaultMovPath/defaultPngDir/chooseMovPath/chooseDir/getRecentLog/openLog/openPath/showItemInFolder`、`settingsApi.getSettings/getAppInfo/updateSettings`、`exportApi.previewSequenceExport`（全部可选）。
- `main.tsx`（1）：`windowApi.logRendererEvent`（可选）。
- `store/editorStore.ts`（1）：`settingsApi.updateSettings`（可选）。
- 另：`demo/tools/t25-verify.mjs` 适配冻结常量（B1；见 §4.4/§4.5）。

**S3-2（41 处 / 7 文件 → 0）**

- `lib/clipActions.ts`（10）：`filesApi.pickVideo/pickAudio/pickSingleImage`（可选）；`filesApi.separateAudio/importVideoStrict/importAudio/importSingleImageStrict`（严格）。
- `components/ImportDialog.tsx`（6）：`settingsApi.getSettings/updateSettings`（可选）；`filesApi.analyzeImages/commitImages`（严格）；`detectNaming` 前 `if (!filesApi.hasApi()) return;` 后调用严格 `filesApi.detectNaming`。
- `components/MaterialLibrary.tsx`（2）：`if (!filesApi.hasApi() || source.type !== 'video') return;` + 严格 `filesApi.separateAudio`。
- `components/TranscoderWindow.tsx`（17）：`eventsApi.on('p1:transcode-progress'/'p1:transcode-done')`；`transcodeApi.transcodePlan/pickTranscodeSource/pickTranscodeImages/pickTranscodeOutput/pickTranscodeFolder/startImageConvert/startTranscode/cancelTranscode/renamePickFiles/renamePickFolder/renamePickOutputDir/renameCheckTargets/renameExecute`（可选）；`windowApi.openPath`（可选）；`filesApi.getPathForFileStrict`（严格，原 L485/489）。
- `lib/fbx.ts`（1）：`filesApi.readFbx`（严格）。`lib/waveform.ts`（1）：`filesApi.waveform`（严格）。
- `lib/seqProvider.ts`（4）：`filesApi.hasSeqApi()` 早退 + `filesApi.seqOpen`（严格，实现 `window.api!.seqOpen(...)`）/`filesApi.seqNext`（严格，实现 `window.api!.seqNext(...)`）/`filesApi.seqClose`（可选，实现 `window.api?.seqClose(...)`）；`hasSeqApi` 用 `window.api?.seq*` 检测；`platform` 外删 4 处 `window.api as unknown as` 强转、`files.ts` 不再有 `SeqApi`，`Window.api` 顶层已有 seq* 声明（B5/B8）。

**S3-3（37 处 / 7 文件 → 0）**

- `components/Inspector.tsx`（7）：`toolsApi.openMontageWindow/openCropWindow`、`filesApi.pickExposureCsv`、`exportApi.saveMarkersCsv`、`windowApi.openLog`、`filesApi.separateAudio`（L479 守卫改 `if (!filesApi.hasApi()) return;` 后严格）。
- `components/Viewer.tsx`（5）：`eventsApi.on('p1:brush-state'/'p1:brush-command')`（可选）、`toolsApi.brushToggle`（方法级可选，保留 `!request` 错误提示）、`toolsApi.getBrushState`（方法级可选）、`mayaApi.setMayaFrame`（可选）。
- `components/CropWindow.tsx`（4）：`eventsApi.on('p1:crop-payload')`、`toolsApi.cancelCropWindow/cropPreview/applyCropWindow`（可选）。
- `components/MontageWindow.tsx`（3）：`eventsApi.on('p1:montage-payload')`、`toolsApi.applyMontageWindow/cancelMontageWindow`（可选）。
- `components/PaintWindow.tsx`（3）：`if (!filesApi.hasApi()) return;`、`eventsApi.on('p1:paint-payload')`、`toolsApi.applyPaintWindow/cancelPaintWindow`（可选）。
- `components/BrushToolboxWindow.tsx`（2）：`toolsApi.sendBrushCommand`（仅对象级可选，直接调用，与基线一致）、`toolsApi.brushClose`（方法级可选；`const closing = toolsApi.brushClose?.(); if (closing) void closing; else window.close();`）。
- `App.tsx`（13）：`if (!filesApi.hasApi()) return;` + 12 个 `eventsApi.on(...)`（全部原 channel，不增不减）。

### 4.4 单测与门禁（D1）

**新增 `tests/windowApiBoundary.test.js`（第 24 个单测；纯静态、不 require Electron/main）**，至少覆盖：

- **扫描器**：先规范化带引号的 bracket 成员（`window["api"]`/`window [ 'api' ]` → `window.api`，保留行号），再剥注释与字符串字面量后检测（raw 命中 174 含 `files.ts:3` 注释 1 条，代码 173）；支持 `window.api`、`window?.api`、`window["api"]`、`window [ 'api' ]` 等成员形式。`vite-env.d.ts` 的 interface 不计。解构别名（`const { api } = window` / `const { api: x } = window`）纳入边界检测（基线 0 处）与 D1-F 负向类（S17）。
- **D1-A 边界归零**：`src-react/**/*.{ts,tsx}` 中 `src-react/platform/` 外 `window.api` 出现 0 次（含 `window?.api`、`window['api']` 与解构别名）；App 的 `eventsApi.on(` 恰 12 处且 channel 集合与基线 12 个相等。
- **D1-B 模块集合**：`src-react/platform/` 文件恰 9 个（files/settings/window/maya/transcode/storage/export/events/tools）；不存在 `platform/index.ts`（不建桶）。
- **D1-C platform 内白名单**：`window.api` 仅允许 `window.api?.`、`window.api!`、`files.ts` 的 `Boolean(window.api)`/`typeof window.api`（值访问，无成员点）三类；`src-react` **全仓不存在 `SeqApi`，且不存在 `window.api as unknown as` 强转（迁移后 0 处；B5/B8 修订）**；与 `window.api` 无关的既有合法 `as unknown as`（基线 9 处/8 文件：`App.tsx:1383`、`editorStore.ts:3167,3266`、`audioEngine.ts:52`、`exporter.ts:401`、`compositor.ts:760`、`fbx.ts:64`、`psd.ts:36`、`seqProvider.ts:37`）**不在本断言范围，不得顺手改**；其余 `window.api.` 裸成员访问（含 `window?.api.`）0 次。白名单按「文件+形态+计数」精确断言。
- **D1-D 适配器调用解析**：按 import specifier 建 local binding → (module, export) 表，支持命名空间别名（`windowAdapter/fileBridge/transcodeApi`）、命名导入与换名导入（`as`）及跨行；只解析到 `src-react/platform/<module>.ts` 的引用才算，避免把同名局部对象误判；所有 `*Api.method(` 在对应 `platform/<module>.ts` 有导出，无悬空调用。
- **D1-E channel 集合**：`events.ts` 的 `EVENT_CHANNELS`/channel 联合 = §3.3 的 19 个；`src-react` 所有 `eventsApi.on('…')` 订阅**字面量总数恰 19**，分文件为 App 12 / Viewer 2 / Crop 1 / Montage 1 / Paint 1 / Transcoder 2；所有字面量 ∈ 集合；每个 channel 至少被订阅一次；App 的 12 个恰为基线集合（不重不漏，S16）。
- **D1-F 负向自测 ≥18 类（用真实 detector 跑内存字符串/临时副本，逐类断言被命中）**：platform 外 `window.api`；`window?.api`；`window["api"]`；`window [ 'api' ]`；未知 channel；缺一个 channel（App 少一个订阅）；App 重复 channel；非 App 重复订阅同一 channel（订阅字面量总数 20）；多一个 platform 文件；`platform/index.ts`；platform 内裸 `window.api.`；别名 `unknownMethod`；`fileBridge.getImageSource` 假别名；命名导入未知方法；跨行调用；`platform` 外 `window.api as unknown as` 强转或 `SeqApi`（负向样本只针对 `window.api` 强转，不用裸 `as unknown as` 误伤合法强转）；`const { api } = window` 解构别名；可选链裸链（D1-G）。正例 ≥12（含 `adapter.cacheStats()?.then(...)`、`Promise.all` 守卫原形、注释/字符串中的 `window.api`/`window["api"]` 不误报、命名空间/命名/换名/跨行解析）。
- **D1-G 可选链贯穿（B6 修订，必测）**：同一真实 detector 增链检测——`*Api.<method>(...)` 调用闭合后**直接续接** `.then`/`.catch`/`.finally` 且无 `?.` → 报错（跨行同样命中）；18 处链点逐点断言为 `?.then`/`?.catch`/`?.finally` 形态（9 同线 + 9 跨行：`SettingsDialog` 88/567/648/938/944/963/1060、`ExportDialog` 162/188/206/227/231/305/313、`ImportDialog` 348/434、`Viewer` 372/748）；既有 3 个守卫处按「文件+形态」豁免、保留原写法：`SettingsDialog.tsx` L78 `Promise.all([...可选调用...]).then`、`ExportDialog.tsx` L348–357 `const request = …; if (request) void request.then(...)`、`TranscoderWindow.tsx` L145–147 `const request = …; if (!request) return; request.then(...)`；负向 fixture：`adapter.cacheStats().then(...)`、`adapter.cacheStats().catch(...)`、`adapter.cacheStats().finally(...)` 与跨行 `adapter.x()\n  .then(...)` 均被命中；正例：`adapter.cacheStats()?.then(...)`、`adapter.x()?.catch(...)` 通过。18 点之外若出现「可选调用存局部变量未判空即 `.then`」不纳入 D1-G 的脆弱正则判定（易误报），由 **D3 逐点对照**基线 18 点 + 3 守卫确认没有新增（否定结果写入 D3 证据）；D1-G 的自动负向只覆盖「`*Api.method(...)` 闭合后直接续接裸 `.then/.catch/.finally`」与跨行形态（B6/S19 修订）。

**`tests/appBoundaries.test.js` 更新**：App `window.api` 13→0；`eventsApi.on(` 12 个 channel 集合；`filesApi.hasApi()` 守卫 1 处；platform 导出清单加入新导出（files/settings/window/maya/transcode + export/events/tools 的导出名）；保留原 hooks/storage/localStorage/9 个 `fileBridge.hasApi()`/可选 Promise 语义断言。

**`demo/tools/t25-verify.mjs` 适配（B1）**：`t25-acceptance-manifest-t25-target-complete` 保持 ID 与名称不变；只断言 `manifest.targets.T25.expected.build` 与**冻结 1.4.1 常量**（`index-ClhHrtkQ.js` / `76FE8535…fabb` / `index-CDSPAsy6.css` / `2B9A0CD6…ed64`）相等；**删除任何读取当前 `dist-react/assets` 或要求 dist 仍存在 1.4.1 同哈希文件的断言**（`vite build` emptyOutDir 后仍须 20/20）。该 check 语义收窄为「T25 manifest 历史事实防漂移」；新 dist 哈希只作 D4 证据回填，不回写 manifest。


### 4.5 构建哈希与历史验收目标

- S3 迁移改变 `src-react` 的 import 与调用代码，Vite 产物内容哈希**预期变化**（新 `index-*.js` / `index-*.css`）；D4 记录新文件名/大小/sha256，不承诺等于 1.4.1 哈希。
- `demo/tools/acceptance-manifest.json` 的 T23/T25 `expected.build` 保持 1.4.1 哈希不变（历史事实，0 行变更）；`t25-verify` 用冻结常量断言 manifest，仍 20/20。
- 影响说明（写入文档/交付）：S3 之前基线（9c19ed4）的 `acceptance-run --target T23/T25` 已因产品 diff 被版本守卫阻断（reports 显示 blocked），不是 S3 才阻断；S3 后仍预期阻断，不要用它作为 S3 的验收命令。S3 的 D 证据为 verify / smoke / e2e:full 22/22 / 新单测；如未来需要 S3/T29 的 acceptance 目标，另行确认，不混入本片。

## 5. 验证设计（D1–D8，实施后取证）

| 编号 | 验证 | 通过标准 |
|---|---|---|
| D1 | `node tests/windowApiBoundary.test.js`；全量 `pnpm test` | 新边界测试全过（≥12 正向 + ≥18 负向，真实 detector、别名解析、注释/字符串不误报、D1-G 可选链贯穿，见 §4.4）；`tests/appBoundaries.test.js` 更新后全过；`UNIT_SUMMARY files=24 failed=0`；`node --test` 两份文件均 0 fail |
| D2 | `pnpm typecheck`；`pnpm exec biome check --write` **仅变更文件**（不全局写）；`pnpm lint`；`pnpm format:check`；只读 `pnpm exec biome check .` | `tsc --noEmit` exit0 且 `SHARED_TYPES_OK modules=16 declarations=16 valueExports=105 tsc=0 program=ok`；变更文件 Biome 通过；`pnpm verify` 的 lint/format 是基线门禁；记录 Biome 计数（基线 138 文件，其中 31 个既有 assist errors 不属门禁；S3 预计 139/140/142，以实测为准） |
| D3 | 迁移等价审计（gitignored 脚本，从 `git show 9c19ed4:…` 基线源码重推分类，不依赖实现者摘要） | 基线 platform 外 `window.api` 138 处 / 19 文件全部有映射（138/138，0 遗漏）；必检 18 处可选链贯穿点（§4.2 规则 1 列表）、5 处方法级可选点（brushToggle/brushClose/getBrushState/probeMayaBridge/logRendererEvent）、19 channel 与 App 12 个订阅、6 处守卫（App L832、Inspector L479、ImportDialog L385、MaterialLibrary L105、PaintWindow L36、seqProvider L53）、SettingsDialog 3 处严格点（L142/148/151）、TranscoderWindow 的 try/catch 与 `if (!full) continue`、以及错误提示/文案分支逐项对照；归一化 diff（只允许 import/桥获取/局部变量替换）逐点表；可选/严格归类与 §4.2 一致；`S3_EQUIVALENCE … mismatch=0 problems=0`；`git diff` 不出现产品逻辑改动 |
| D4 | `pnpm verify`；`pnpm e2e:smoke` | exit0：Biome/tsc/unit 24/c8 门槛/Vite build；记录新构建文件与 sha256（**允许与 1.4.1 不同**，不回写 manifest/冻结常量）；smoke 43/43 仅附加 |
| D5 | **L3 全量回归（每步合入前）**：本地 `pnpm e2e:full` 22/22 | 每步 `DONE … scripts=22 bad=0 …` 且 `FULL_E2E_EXIT=0`（约 19–20 分钟/步；记录 START/DONE/totalSec/日志；期间不并行构建/E2E/键鼠）；S3-1 重点 `t23`/`t24`/`t19`/`t20`/`t7`/`t8`/`t14`；S3-2 重点 `t24`/`t23`/`t19`/`t20`/`t13`/`t22`；S3-3 重点 `t24`/`t23`/`t19`/`t20`/`t17`/`t18`；子集不替代全量。**L3 发布干跑不适用**：不改打包/发布脚本/版本，不打包、不 tag/Release。 |
| D6 | 文档/链接：`git diff --check`；相对链接扫描；`t25-verify` | 0 whitespace 错；相对链接 0 死链（记录 md 数/链接数）；`t25-verify` 20/20 exit0（冻结常量适配后，见 B1）；台账/状态快照/ADR 回填 |
| D7 | 范围核对 | 相对起点 `9c19ed4` 的 `git diff --name-status` 仅含：`M src-react/platform/{files,settings,maya,window,transcode}.ts`、`A src-react/platform/{export,events,tools}.ts`、19 个调用方文件 `M`（`lib/exporter.ts`、`components/SettingsDialog.tsx`、`components/ExportDialog.tsx`、`main.tsx`、`store/editorStore.ts`、`lib/clipActions.ts`、`lib/fbx.ts`、`lib/waveform.ts`、`lib/seqProvider.ts`、`components/ImportDialog.tsx`、`components/MaterialLibrary.tsx`、`components/TranscoderWindow.tsx`、`components/Inspector.tsx`、`components/Viewer.tsx`、`components/CropWindow.tsx`、`components/MontageWindow.tsx`、`components/PaintWindow.tsx`、`components/BrushToolboxWindow.tsx`、`App.tsx`）、`M tests/appBoundaries.test.js`、`A tests/windowApiBoundary.test.js`、`M demo/tools/t25-verify.mjs`、docs（docs 分开 commit）；`git diff -- main shared scripts package.json pnpm-lock.yaml biome.json tsconfig.json .c8rc.json .github pack-1-2-Player.ps1 release` 为空；`git status --porcelain`（含未跟踪）无清单外文件；`src-react/types.ts`、`src-react/types/**`、`src-react/lib/compositor.ts` 不改（`editorStore.ts` 仅 1 处 `updateSettings` 调用替换）；留 `git diff --stat` 输出。 |
| D8 | 提交/CI 链（每步） | 每步单独 commit → 临时分支 → PR → 同 sha `verify` success → 快进 main → 删临时分支 → main push CI success；记录 PR 号/CI run；第 3 步后台账/状态快照/ADR 回填；未写用户验收 |
**验收口径**：D 证据通过 ≠ 已验收。实施前须用户明确确认（「确认实施 S3」/「暂不实施」）；实施后请用户验收 S3 并确认是否启动 S5。未确认前台账不写「已验收」。S3 无新增用户可见流程（纯结构收口），如实记录「用户验收依据 D 证据/是否逐项实机」由用户决定；如用户要求可抽查启动/导出/画笔/转码等。

### 5.1 三步实施与每步门槛

| 步骤 | 内容 | 完成后状态 | 每步必过 |
|---|---|---|---|
| **S3-1** | 新增 `platform/export.ts`；扩 settings/maya/window/files；迁移 exporter.ts、ExportDialog.tsx、SettingsDialog.tsx、main.tsx、editorStore.ts；适配 t25-verify 冻结常量（见 §4.4/B1） | platform 外剩 78 处 / 14 文件；导出/设置/系统域完成 | `pnpm typecheck`；`pnpm verify`；smoke；**`e2e:full` 22/22**；D3 该步映射（60/60）；commit/PR/CI |
| **S3-2** | 扩 files/transcode；新增 `platform/events.ts`；迁移 clipActions.ts、fbx.ts、waveform.ts、seqProvider.ts、ImportDialog.tsx、MaterialLibrary.tsx、TranscoderWindow.tsx | platform 外剩 37 处 / 7 文件；媒体/导入/转码+事件完成 | 同上（`e2e:full` 22/22；D3 该步映射 41/41）；commit/PR/CI |
| **S3-3** | 新增 `platform/tools.ts`；扩 maya.setMayaFrame；迁移 Inspector、Viewer、CropWindow、MontageWindow、PaintWindow、BrushToolboxWindow、App；更新 appBoundaries；新增 `tests/windowApiBoundary.test.js` | platform 外 0 处；9 个 platform 模块；第 24 单测；D1–D8 全绿；提单请用户验收 S3 | `pnpm test` 24 文件；`pnpm verify`；smoke；**`e2e:full` 22/22**；D3 138/138；D6/D7；commit/PR/CI |

- 每步 commit 可单独 revert（S3-3 → S3-2 → S3-1）；每步均走受保护 main：`gh-upload-commits.mjs` → 临时分支 → PR → `verify` success → `gh-protected-push.mjs` 快进 → 删临时分支（见 `docs/状态快照.md` 推送流程）。
- 中间态每步 `window.api` 剩余处数按上表追踪（60→41→37 的递减）；每步 `pnpm test` 均不得失败（S3-3 才新增第 24 单测，S3-1/S3-2 仍 23 文件）。
- 如果某步出现环境性 E2E 失败：保留失败证据、按状态快照已知坑判定并重跑（不掩盖）；产品回归则停下报告，不继续下一步。

## 6. 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| 可选/严格语义改错（如把 `window.api!` 换成返回 `undefined` 的可选适配器） | 桥缺失时错误被静默吞掉/空指针/错误提示消失 | §4.2 逐调用点规则 + 严格 `Strict` 变体 + D3 归类审计 + `pnpm typecheck`（`Promise|undefined` 在 strict 调用点会报错）+ E2E 错误分支 |
| **可选链贯穿**丢失：`window.api?.x().then(...)` 迁成 `adapter.x().then(...)` | 桥缺失时 `undefined.then` TypeError；TS18048 | §4.2 规则 1 列 18 处链点（SettingsDialog/ExportDialog/ImportDialog/Viewer），要求 `adapter.x()?.then(...)`；D1-G 真实 detector + 正负 fixture 静态断言（3 个既有局部守卫豁免）；D3 逐点对照；`pnpm typecheck` + 全量 E2E |
| 方法级可选（brushToggle/brushClose/getBrushState/probeMayaBridge/logRendererEvent）误改成严格/裸调 | 无桥或旧桥缺方法时抛错；画笔窗无法回退 `window.close()`；`probing` 卡死 | §4.2 规则 4/5 指定 `?.method?.(...)` 与调用点显式判空：`Viewer.togglePaint` 保留原错误提示；`BrushToolboxWindow` 保留 else 回退；`SettingsDialog.probeMayaBridge` 保留旧行为不修；`sendBrushCommand` 返回 void；D3 5 点对照 + `t19`/`t20` |
| 事件迁移导致订阅未注册/未清理（disposer 变 undefined、cleanup 抛错、channel 写错） | 代理进度/画笔/裁切/转码事件丢失，监听器泄漏 | `events.on` 永远返回 disposer；`EVENT_CHANNELS` 常量 + 单测 channel 集合/订阅字面量（总数 19；App 12、Viewer 2、Crop/Montage/Paint 各 1、Transcoder 2；App 集合与基线相等）；D3 对照 19 个 channel 与原 6 个文件；全量 E2E 覆盖导出/代理/画笔/转码；`appBoundaries` 保留 |
| 跨文件批量替换引入未用 import、Biome/tsc 报错或误删错误处理 | 构建失败或行为变化 | 每步 `pnpm typecheck` + 仅对变更文件 `biome check --write` + `pnpm verify`；逐文件小 diff 审阅；D3/D7 范围核对 |
| `seqProvider` 原用 `as unknown as` 访问顶层 `seqOpen/seqNext/seqClose`，适配后类型/缺失判定不等价 | 序列预览起播失败或行为变化 | `hasSeqApi()` 保持前置早退且按原 **truthy** 语义（`Boolean(window.api?.seqOpen && window.api?.seqNext && window.api?.seqClose)`，不改 `typeof === 'function'`）；`seqOpen/seqNext` 严格（`window.api!.seqOpen(...)`/`window.api!.seqNext(...)`）、`seqClose` 可选（`window.api?.seqClose(...)`）；`hasSeqApi` 与 `seqClose` 用 `window.api?.seq*`，**无 `SeqApi`、无 `window.api` 强转**（B5/B8）；`t13`/`t22` 全量覆盖 |
| 构建哈希变化 → t25-verify / acceptance 历史目标失败 | 误判回归/门禁红 | **B1**：只把 `t25-verify` 的 T25 构建比对改为「manifest == 冻结 1.4.1 常量」，删去读取当前 dist 的断言（emptyOutDir 后仍 20/20）；不改 manifest；acceptance-run 的 T23/T25 在基线 9c19ed4 已 blocked，非 S3 引入；文档写明；D4 记录新哈希作证据 |
| `TranscoderWindow` 的 `window.api` 别名、PaintWindow 早退、Viewer 画笔错误文案等特殊点漏改/改错 | 行为/文案细微回归 | 特殊点写入 §4.2 第 5 条，D3 逐项对照（含 `getPathForFileStrict` 保留 try/catch 与 `if (!full) continue`、PaintWindow `hasApi()` 早退、Inspector `saveMarkersCsv` → `exportApi`）；`t19`/`t20` 画笔 E2E + `t17`/`t18` 转码/工具窗 E2E + 全量 22/22 |
| 全量 E2E 约 20 分钟 × 3 + 环境干扰（前台游戏/画笔 CDP 超时/隐藏桌面） | 周期长/误报 | 每步先确认桌面空闲；失败保留证据并区分环境/产品；不并行键鼠/构建；不以下降为子集替代 |
| 范围膨胀（顺手改 UI/布局、修 bug、动 main/preload/类型、加依赖或脚本） | 超出 P4 切片/回归 | 不改清单 + D7 范围核对（`git status --porcelain` 含未跟踪；docs 分开 commit）+ 用户确认；布局/新功能另行立项 |
| `t25-verify` 冻结常量写错/漏改导致误红或掩盖 manifest 改动 | 门禁失真 | 常量来自 1.4.1 manifest 与 `v1.4.1` 构建记录；保留 T25 check ID/名称与 U 断言引用；只比对 manifest 值不读 dist；D6 复跑 20/20；manifest 0 行变更在 D7 留证 |
| 新增边界单测过拟合/漏检（只查 `window.api` 字面量、别名/换名/跨行漏解析、注释误报、裸链） | 边界回归未被发现 | 按 import specifier 建 local binding→(module, export) 表（命名空间别名/命名/换名/跨行；仅认 platform 模块）；先规范化 bracket 成员再剥注释/字符串；正例 ≥12、负向 ≥18 类（含假别名、`window [ 'api' ]`、解构别名、App/非 App 重复订阅、platform 外 `window.api as unknown as`/SeqApi、裸链、注释/字符串不误报）；与 `appBoundaries` 互补 |
## 7. 回滚

- 按步回滚：revert 对应 commit（S3-3 → S3-2 → S3-1）；每步只涉及 `src-react` 适配层与调用点、测试、t25-verify 冻结校验与 docs；无数据迁移/无 IPC 变更/无发布资产改动。
- 文档提交单独 revert。不改已发布 v1.4.0/v1.4.1 tag/资产；不新增 tag/Release。

## 8. 实施步骤（仅在设计评审通过 + 用户明确确认后）

1. 记录用户确认（如「确认实施 S3」）；按 S3-1 → S3-2 → S3-3 顺序落盘（每步独立 commit，不混 docs）。
2. S3-1：新增 `platform/export.ts`，扩 settings/maya/window/files；迁移 5 个调用方；改 `t25-verify` 冻结常量（B1：仅 manifest 对比、不读 dist）；保留 18 链点贯穿（D1-G）与 5 方法级可选（`sendBrushCommand` 仅对象级可选，B3/S13）；`pnpm typecheck`、`pnpm exec biome check --write` 变更文件、D3 该步映射；`pnpm verify`、smoke、`e2e:full` 22/22；受保护 main 合入。
3. S3-2：扩 files/transcode、新增 `platform/events.ts`；迁移 7 个调用方；同样门槛 + D3 41/41；受保护 main 合入。
4. S3-3：新增 `platform/tools.ts`；迁移 7 个调用方（含 App）；更新 `tests/appBoundaries.test.js`、新增 `tests/windowApiBoundary.test.js`（≥12 正例 + ≥18 负向，别名解析、D1-G 链贯穿）；D1–D8 全量取证（D3 全量 138/138、D4 新哈希、D5 全量 22/22、D6/D7）；受保护 main 合入。
5. 回填台账 T29、状态快照、P4 方案、交接、目录索引、知识库 README、ADR-0008/0009/0010/0011；docs 提交（PR/CI）与 CI 回填；请用户验收 S3 并确认是否启动 S5。未确认前不启动 S5/S6、1a/1d、阶段 2/MMR/外部工具。

## 9. 独立设计评审记录

### 9.1 第一轮（2026-12-21）

- **评审人**：`p4s3-design-reviewer`（独立只读 subagent，未参与本设计/实现；只写 gitignored `demo/tools/out/p4s3-review/`；未改仓库、未跑构建/E2E；按第一性材料交叉核对基线 `9c19ed4` 源码与 ADR，不采信实现者摘要）。
- **评审对象**：ADR-0011（工作区版，评审时）+ 台账 T29 + 相关未提交 docs 改动。报告：`demo/tools/out/p4s3-review/REVIEW.md`（321 行）。
- **结论**：**需修改后再评审**。方案方向（138 处/19 文件收口到 9 个 platform 模块，分 3 步、无 index 桶、不改 IPC/main）与基线总体吻合；计数、channel 清单、三步剩余数、范围与 ADR 相容性均可复现；但有 4 个阻断项（B1–B4）与 12 条建议（S1–S12），未推翻整体设计。
- **独立复算核对事实**：`window.api` raw 174 处/24 文件（含 `files.ts:3` 注释 1 → 代码 173）；platform 6 文件中 5 个含 36 处（files 23 含注释 1 → 代码 22、window 8、maya 2、settings 2、transcode 1、storage 0）；platform 外 138 处/19 文件、逐行 170；19 channel / App 12；S3 三步剩余 78→37→0；`biome check .` **138 文件**（31 个既有 assist errors，非门禁；第二轮更正）；除 B2 外无第三处归属冲突。
- **阻断项与修订（B1–B4 采纳并修订；B3/B4 的静态断言缺口第二轮补为 B6，B2 的 seq 类型在第二轮按 B5 更正）**：
  - **B1**：t25-verify 旧方案要求 `dist-react/assets` 仍有 1.4.1 同哈希文件，与 `vite.config.mts` 的 `emptyOutDir: true` 矛盾（S3-1 首次 verify 后必红，D4→D5→D6 连锁）→ §4.4/§4.5/D6/§6/§8：只断言 `manifest.targets.T25.expected.build` == 冻结 1.4.1 常量，删除读取当前 dist 的断言；语义收窄为「T25 manifest 历史事实防漂移」；新 dist 哈希仅作 D4 证据；manifest 0 行变更。
  - **B2**：`saveMarkersCsv` 归属矛盾、`seqOpen/seqNext` 可选/严格分类矛盾 → §4.1/§4.3/§4.2：`saveMarkersCsv` 归 `exportApi`（Inspector 改 `exportApi.saveMarkersCsv`）；`seqOpen`/`seqNext` 严格、`seqClose` 可选；`hasSeqApi()` 按原 truthy（`Boolean(...)`）。**第二轮 B5 更正**：`seq*` 已在 `vite-env.d.ts:160-162,192-202` 顶层声明，改用 `window.api?.seq*` 可选访问，**删除 `SeqApi` 与强转**（强转 0 处）。
  - **B3**：18 处 `window.api?.x().then/.catch/.finally` 可选链贯穿整条 Promise 链、5 处方法级可选未入规则/断言 → §4.2 规则 1 列出 18 链点（`adapter.x()?.then(...)` 或局部判空）；规则 4/5 列 5 方法级可选（`brushToggle/brushClose/getBrushState/probeMayaBridge/logRendererEvent`）与 `TranscoderWindow` try/catch；D3 增必检清单；`sendBrushCommand` 返回 void、`brushClose` 返回 `Promise<void>|undefined`。
  - **B4**：D1 新测试以 `*Api.method(` 为口径、负向仅 8 类，覆盖不了真实别名/命名导入、未剥注释、未用真实 detector 自测 → §4.4 重写：按 import specifier 建 local binding→(module, export) 表（命名空间别名/命名/换名/跨行，仅认 platform 模块）；先剥注释/字符串；channel 总数 19、App 恰 12 且集合相等；正例 ≥10、负向 ≥12 类并由真实 detector 跑内存字符串/临时副本；强转白名单按文件+计数。
- **建议 S1–S12 采纳情况（均采纳；S1/S2/S9 的表述与计数在第二轮补正）**：S1 计数措辞/逐行 170 补入 §1/§3.1；S2 `hasSeqApi` truthy 补入 §4.2/§4.3（局部 cast 于第二轮按 B5 改为无强转）；S3 `TranscoderWindow` 保留 try/catch 与 `if (!full) continue` 补入 §4.2 规则 5/§6；S4 events payload 用 `unknown` 不收紧保留在 §4.3/§4.2 规则 6；S5 写明 acceptance-run 在基线 `9c19ed4` 已 blocked（非 S3 引入）→ §4.5；S6 D3 改为从 `git show 9c19ed4` 基线源码重推分类，必检 18+5+19/12+6 守卫+3 严格点+try/catch+文案分支+归一化 diff 逐点表 → §5 D3；S7 t25 语义收窄写明 → §4.4/§4.5/§6；S8 D7 用 `git status --porcelain`（含未跟踪）、docs 分开 commit、列 19 调用方 → §5 D7；S9 不全局 `biome check --write`，只读 `biome check .` 基线 **138**（第二轮更正，31 个既有 assist）→ §5 D2/§8；S10 保留 `e2e:full` 22/22 每步门槛（ADR-0008 先例）；S11 更新 `docs/知识库/架构与代码目录索引.md`（原 34–36/104 仍写 174/24）到 9 模块/0 残留与 `docs/README` 链接 → docs 回填；S12 `sendBrushCommand` 返回 void、`brushClose` 返回 `Promise<void>|undefined` → §4.2/§4.3。
- **后续**：第一轮修订后送第二轮只读复审（2026-12-21，见 §9.2）。

### 9.2 第二轮（2026-12-21）

- **评审人**：同 `p4s3-design-reviewer`（独立只读；报告 `demo/tools/out/p4s3-review/REVIEW-round2.md`，129 行；未改 tracked 文件、未构建/E2E/Electron）。
- **结论**：**需修改后再评审**；B1/B2/B4 已闭合，架构/计数/归属/D1–D8 成立、不返工；新增 2 个阻断（B5/B6）与 5 条建议（S13–S17）；B3 的断言部分未闭合 → B6。
  - **B5（阻断）**：`seq*` 已在 `src-react/vite-env.d.ts:160-162,192-202` 的 `Window.api` 顶层声明（required）；ADR 误称不在类型里；`hasSeqApi` 示例 `Boolean(window.api?.seqOpen && window.api.seqNext && window.api.seqClose)` 含 2 处裸 `window.api.`，照抄过不了 D1-C（裸 0、强转恰 1）。**采纳方案 B**：删除 `SeqApi`/强转，改用现有类型全可选访问 `Boolean(window.api?.seqOpen && window.api?.seqNext && window.api?.seqClose)`；§4.1/§4.2③/§4.3/§6/D1-C/T29 同步（强转 0 处）。
  - **B6（阻断，B3 未闭）**：D1 缺「18 链点 `?.` 贯穿」静态断言与裸链负向 fixture。**采纳**：§4.4 新增 D1-G（真实 detector 检测调用后直接续接裸 `.then/.catch/.finally`、跨行、18 点逐点断言、3 个既有守卫处按文件+形态豁免、正负 fixture）；D1-F 增裸链负向；§5 D1/D3、§6、T29 同步。
  - **S13**：方法级可选 5/6 口径不一致（`sendBrushCommand`；基线 `BrushToolboxWindow.tsx:68` 仅对象级 `window.api?.p1.sendBrushCommand(command)`）→ 统一：方法级可选 5 个（`brushToggle/brushClose/getBrushState/probeMayaBridge/logRendererEvent`）；`sendBrushCommand` 保持基线**仅对象级可选**（实现 `window.api?.p1.sendBrushCommand(command)`，返回 void，不写方法级 `?.`）；§4.1/§4.2/§4.3/§6 同步。
  - **S14**：`biome check .` 基线实为 **138** 文件（31 个既有 assist errors；非门禁），S3 后预计 139/140/142 → §5 D2、§9.1、T29 更正。
  - **S15**：T29 仍「36/6」等旧计数、S1 部分未改、「全部采纳」过强 → 统一为「5/6 文件含 36 处（files 23 含注释 1 → 代码 22、window 8、maya 2、settings 2、transcode 1、storage 0）」；如实记录两轮与 B5/B6 补修。
  - **S16**：D1-E 缺订阅字面量总数 → 补「恰 19」与分文件（App 12 / Viewer 2 / Crop 1 / Montage 1 / Paint 1 / Transcoder 2）。
  - **S17**：扫描器写明先规范化 `window["api"]`/`window [ 'api' ]` 再剥注释/字符串；`const { api } = window` 解构别名纳入边界与负向（基线 0 处）。
- **修订状态**：B5/B6 与 S13–S17 已按上修订 ADR/T29/相关 docs；第三轮结论见 §9.3。

### 9.3 第三轮（2026-12-21）

- **评审人**：同 `p4s3-design-reviewer`（独立只读；报告 `demo/tools/out/p4s3-review/REVIEW-round3.md`；探针 `round3-probe.mjs`；未改 tracked 文件、未构建/E2E/Electron）。
- **结论**：**需修改后再评审**；B5 主体已修，B6、S13–S17 已闭合，架构/计数/归属/D1–D8 不重开；新增 2 个阻断（B7/B8，均为 B5 修订引入的合同/断言范围矛盾）与 2 条非阻断建议（S18/S19）。
  - **B7（阻断）**：D1-C/D1-F 与 §4.1、§6、T29 把 `src-react` 全仓 `as unknown as` 断言为 0，与基线事实矛盾——基线共 13 处/8 文件，仅 `seqProvider.ts:48,92,100,117` 这 4 处是 `window.api as unknown as`（S3 会删）；迁移后仍余 9 处/8 文件与 `window.api` 无关的合法强转（`App.tsx:1383`、`editorStore.ts:3167,3266`、`audioEngine.ts:52`、`exporter.ts:401`、`compositor.ts:760`、`fbx.ts:64`、`psd.ts:36`、`seqProvider.ts:37`），动它们会越 D7 范围。**采纳**：断言/负向限定为 `SeqApi` 与 `window.api as unknown as` 强转（迁移后 0 处）；9 处无关强转不在断言范围、不得顺手改；§4.1/§4.4 D1-C/D1-F/§6/T29 文案同步。
  - **B8（阻断）**：§4.1 写「一律 `window.api?.seq*` 访问」、§4.2③/§4.3/§6 写「可选访问」，与规则 2「严格用 `window.api!.x(...)`」及「`seqOpen/seqNext` 严格」自相矛盾；基线 `seqProvider.ts:53` 守卫后 `:55/92/100` 是直接调用、仅 `:117` `seqClose?.()` 可选。**采纳**：写死——`hasSeqApi` 与 `seqClose` 用 `window.api?.seq*`；`seqOpen`/`seqNext` 用 `window.api!.seqOpen(...)`/`window.api!.seqNext(...)`；§4.1/§4.2③/§4.3/§6/T29 同步。
  - **S18（非阻断，已采纳）**：5 份 docs 仍写「platform 36 处/6 文件」简写 → 统一为「platform 5/6 文件含 36 处（storage 0）」并注明其余口径。
  - **S19（可选，已采纳）**：D1-G 不再用脆弱正则断言「18 点之外的局部变量链」，改为由 D3 逐点对照基线 18 点 + 3 守卫确认无新增（否定结果写入 D3 证据）；D1-G 自动负向只覆盖 `*Api.method(...)` 闭合后直接续接裸 `.then/.catch/.finally` 与跨行形态。
- **修订状态**：已按 B7/B8 修订并同步 S18/S19 与 T29/相关 docs；第四轮小幅 diff 复审结论见 §9.4。

### 9.4 第四轮（2026-12-21）

- **评审人**：同 `p4s3-design-reviewer`（独立只读；报告 `demo/tools/out/p4s3-review/REVIEW-round4.md`，55 行；未改 tracked 文件、未构建/E2E/Electron）。
- **结论**：**【可进入实现】**（无新阻断）。B7 闭合（断言已限定为无 `SeqApi` / 无 `window.api as unknown as`；9 处/8 文件无关合法强转不在断言范围、不得顺手改）；B8 闭合（`hasSeqApi`/`seqClose` 用 `window.api?.seq*`，`seqOpen`/`seqNext` 用 `window.api!.seq*` 严格）；S19 闭合（18 点外局部变量链交 D3 逐点）；S18 已改 5 份 docs，仅 `docs/知识库/README.md:122` 一处简写遗留（非阻断，已按建议顺手改为「platform 5/6 文件含 36 处（storage 0）、platform 外 138 处/19 文件」）。
- **非阻断备注**：§9.2/§9.3 的历史评审摘要保留当时表述（历史记录），以现行条文与本节为准；D3 逐点表将写明含 3 守卫与无新增结论。
- **边界（评审时点）**：评审通过 ≠ 实现/验收；当时未写 S3 源码；用户确认实施前不写 S3 代码。后于 2026-12-21 用户 m12352「确认实施 S3」→ 已实现并合入 main，见 §9.5。

### 9.5 实现与 D 证据（2026-12-21；用户 m12352「确认实施 S3」）

- **状态**：**Accepted / 已实现、D1–D8 通过并合入 main；后于 2026-12-21 用户 m13387「通过，下一步我们计划是什么」→ 已验收（验证人：用户；未逐项实机——L3 纯结构迁移，依据 D1–D8 证据与用户明确确认）**。用户 m12352 2026-12-21「确认实施 S3」→ 按本 ADR/T29 三步落盘（S3-1 60 处 → S3-2 41 处 → S3-3 37 处），最终 platform 外 `window.api` 0 处（138/138）、9 个 platform 模块（files/settings/window/maya/transcode/storage/export/events/tools，无 index 桶）；未改行为/文案/数据契约/旧撤销/版本；未 tag/Release。
- **实现提交/CI**：S3-1 `5d48908`（`feat(p4-3): S3-1 收口导出/设置/系统 window.api`；PR #29 校验 CI `50802769062`、main push CI `50803032050` success）→ S3-2 `6ee5cc9`（`refactor(p4-3): S3-2 媒体/导入/转码与事件适配器收口`；PR #30 校验 CI `50806944305`、main push CI `50807195691` success）→ S3-3 `cbf0024`（`refactor(p4-3): S3-3 window.api 收口到 events/tools 适配器与边界单测`；PR #31 校验 CI `50810828284`、main push CI `50811028564` success；PR 自动 merged、临时分支已删）。
- **实现注记（与设计文本的等价差异；不改语义）**：① `hasSeqApi` 因 TypeScript TS2774 对 `Boolean(window.api?.seqOpen && ...)` 报「函数恒定义」→ 实现为 `return [window.api?.seqOpen, window.api?.seqNext, window.api?.seqClose].every(Boolean);`（同为 truthy 语义、无强转；`seqOpen`/`seqNext` 仍严格 `window.api!.seq*`，`seqClose` 可选）；② D1-G 的可选链贯穿断言针对**可选返回适配器**；严格适配器 `src-react/lib/fbx.ts` 的 `filesApi.readFbx(filePath).then(...)`（实现内 `window.api!`）保留基线裸链并列入豁免；③ platform 实测白名单（剥注释/字符串后）optional 86 / nonNull 25 / value 1（`files.ts` `Boolean(window.api)`）/ bare 0，platform 外 0；`SeqApi` / `window.api as unknown as` 0 处，9 处无关 `as unknown as` 未动。
- **D 证据**：D1 `node --test tests/windowApiBoundary.test.js tests/appBoundaries.test.js` → 14/14 pass（`windowApiBoundary` 8 项 D1-A..G+正例：负向 23 类、正例 ≥12；`appBoundaries` 6 项；日志 `out/p4s3-d1-tests-s3-3.log`）；`pnpm test` → `UNIT_SUMMARY files=24 failed=0`。D2 `pnpm typecheck` exit0 + `SHARED_TYPES_OK modules=16 declarations=16 valueExports=105 tsc=0 program=ok`；仅变更文件 Biome；只读 `biome check .` 142 文件（既有 assist 非门禁）。D3 `S3_EQUIVALENCE step=S3-3 base=9c19ed4 mapped=78/78 priorS3-1=60/60 total=138/138 adapters=52/52 normalized=14/14 problems=0 baselineOutside=138 currentOutside=0`（`out/p4s3-d3-s3-3.json/.md`；18 链点/5 方法级点/19 channel+App 12/6 守卫/SettingsDialog 3 严格点/try-catch/文案分支逐点核对）。D4 `pnpm verify` exit0（`out/p4s3-verify-s3-3.log`：Biome 142、unit 24、c8、build `index-B4uWrZ6t.js` 649.62 kB / `index-CDSPAsy6.css` 134.10 kB；新构建哈希仅作 D4 证据，不回写 manifest）+ `pnpm e2e:smoke` 43/43（`out/p4s3-smoke-s3-3.log`，12.1s）。D5 每步合入前本地 `pnpm e2e:full` 22/22 exit0：S3-1 totalSec 1170.5、S3-2 1170.6、S3-3 DONE `2026-12-21T13:25:30.333Z` scripts=22 bad=0 totalSec=1168.9（`out/p4s3-e2e-full-s3-{1,2,3}.log`）；L3 发布干跑不适用（不改打包/发布/版本，不 tag/Release）。D6 diff check 0 / 相对链接 0 死链 / `t25-verify` 20/20。D7 范围：相对 `9c19ed4` 共 41 files（30 代码/测试/工具：`M demo/tools/t25-verify.mjs`；platform 5 修改 + 3 新增；19 调用方；`tests/appBoundaries.test.js` + `A tests/windowApiBoundary.test.js`；11 docs 回填另计），不改 `main/**`、`shared/**`、`main/preload.js`、IPC/数据契约/导出格式/能力矩阵/旧撤销/UI 布局与文案/依赖/版本/CI/打包发布脚本。
- **验收状态**：**已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移，依据 D1–D8 证据与用户明确确认）**。开发/D 证据不是用户验收；验收依据为用户在本轮明确确认（见 §9.6）。

### 9.6 用户验收与下一步（2026-12-21）

- 用户 m13387 2026-12-21「通过，下一步我们计划是什么」→ **S3 已验收（验证人：用户；未逐项实机——L3 纯结构迁移，依据 D1–D8 证据与用户明确确认）**。
- docs 回填 `9ff7367` → CI 回填 `cba0875`。
- 下一步待用户确认范围：P4-3 只剩 S5 与 S6；1a/1d 仍未批准；未 tag/Release。
- **后续（2026-12-21）**：用户 m13611 选择「先 S6，再 S5 的 i18n.ts」→ **S6 已验收（用户 m14573 2026-12-22「S6 通过」；验证人：用户；未逐项实机——L3 纯文件归档）；S6-1 已实施、D1–D7 通过**（[ADR-0012](ADR-0012-P4-3-S6-demo-tools归档与遗留目录评估.md) Accepted + 台账 T30；用户 m14129 2026-12-21「确认」；138 候选 + `.tmp-scan/` 14 已 `git mv` 归档、内容零改）；后于 2026-12-22 用户 m14573「S6 通过」→ S6 已验收；S5-1 已实现（2026-12-22；[ADR-0013](ADR-0013-P4-3-S5-i18n按域拆分与兼容桶.md) Accepted + T31；用户 m15223「确认」；`1f97f67`，D1–D6 通过、已验收（用户 m15830 2026-12-22「S5 通过」；验证人：用户；未逐项实机——L3 纯结构迁移，依据 D1–D6 证据与用户明确确认））。
