# ADR-0009：P4-3 S4——src-react/types.ts 按域拆分（类型桶保持兼容）

| 项目 | 内容 |
|---|---|
| 状态 | **Accepted（2026-12-21 用户 m10336「确认实施 S4」；S4 已实现并合入 main，D1–D7 通过，已验收——用户 m10710 2026-12-21「S4 通过，启动 S2」）**：用户 m09985 2026-12-21「s1通过，启动下一片s4」→ 记录 S1 验收并启动 S4 方案；独立设计评审 `p4s4-design-reviewer`（只读）结论【可进入实现】（无阻断；3 处基线事实/口径已按评审 S1–S3、S6 修订，见 §9），**历史：用户确认实施前不写 S4 实现代码；后于 2026-12-21 用户 m10336「确认实施 S4」确认实施并落地，见 §9.1**。用户 m10710 2026-12-21「S4 通过，启动 S2」→ S4 已验收（验证人：用户；未逐项实机——L3 纯类型重构）；S2 已实现并 D1–D8 通过（用户 m11132 2026-12-21「确认实施 S2」；[ADR-0010](ADR-0010-P4-3-S2-main-p1按域拆分与兼容桶.md) Accepted + T28；三步 S2-1 `0aa5b39` → S2-2 `51d925f` → S2-3 `12cddcc`；PR #21/#22/#23 校验 CI `50732816262`/`50735815025`/`50738812450`，main push CI `50732995609`/`50735977082`/`50738978666` success；D1–D8 通过；**已验收（用户 m11611 2026-12-21「S2 通过，启动 S3」；验证人：用户；未逐项实机——L3 纯文件拆分）**）；S3/S5/S6、1a/1d 未启动未确认。设计评审/docs 提交 `746b3e7`（PR #12 校验 CI `50655111747`、main push CI `50655228615` success）；回填 `a49fc9f`（PR #13 校验 CI `50655494987`、main push CI `50655614888` success）。实现提交 `8c97f00`（PR #15 校验 CI `50659797222`、main push CI `50659931536` success）；文档回填提交 `919852d`（PR #16 校验 CI `50660621219`、main push CI `50660750015` success）；D1–D7 见 §9.1；S2 docs 回填 `b0167ba`（PR #24 校验 CI `50740169569`、main push CI `50740305582` success）。；最终回填 `82feaa7`（PR #25 校验 CI `50740678957`、main push CI `50740866011` success）→ `9c19ed4`（PR #26 校验 CI `50741156374`、main push CI `50741340578` success）；后 S3 已实现、D1–D8 通过、已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移）（用户 m12352 2026-12-21「确认实施 S3」；[ADR-0011](ADR-0011-P4-3-S3-window-api收口到platform适配层.md) Accepted + T29；三步 `5d48908` → `6ee5cc9` → `cbf0024`） |
| 日期 | 2026-12-21 |
| 相关 | [ADR-0008（P4-3 总纲 + S1）](ADR-0008-P4-3-结构治理总纲与S1-shared声明契约.md)；[P4 体系与知识持续治理方案](../../计划评审-2026-12-20-P4体系与知识持续治理方案.md)；[架构与代码目录索引](../架构与代码目录索引.md)；[状态快照](../../状态快照.md)；[产品改造台账](../../产品改造台账.md) T27 执行卡；[项目边界与拒绝清单](../项目边界与拒绝清单.md)；[ADR-0003](ADR-0003-质量门禁工具链.md)；AGENTS.md 变更分级 L3 |

## 摘要（给决策者）

- **解决什么问题**：`src-react/types.ts` 一个文件 703 行、66 个导出、另有 1 个文件内私有接口 `ClipBase`，把素材/片段/时间线、多画面、标注、审片、扫描、工程、设置与 Maya/应用集成 8 个领域的类型混在一起；改一种类型的 diff 噪声大、审查者要通读全文件。它是 `src-react` 与 `shared/*.d.ts` 的类型总入口。
- **S4 做什么**：把类型声明**原样**拆到 `src-react/types/` 下 8 个按域文件（sources / timeline / montage / annotation / review / scan / project / app）；`src-react/types.ts` 保留为**类型桶**，只做 `export type { … } from './types/<域>'`；新增第 22 个单测 `tests/typesSplit.test.js` 锁定 66 个导出归属、无运行时导出、依赖无环、桶无遗漏/重复，并带负向自测。**不改类型定义语义、不改 43 个导入方、不改运行时/数据/UI**。
- **兼容保证**：所有现有 `./types`、`../types`、`../src-react/types` 导入原样可用；66 个导出名字与归属兼容（导出顺序无语义后果，不承诺与原文件顺序一致）；`ClipBase` 仍保持私有、不新增导出；构建产物哈希应与 1.4.1 完全相同。
- **成本/风险**：约 0.75–1 人日；低—中风险（纯类型重构，`tsc` 可验证）。主要风险：漏导出/重复导出、`types.ts` 与 `types/` 目录解析歧义、移动时误改语义、循环依赖 → 用「结构快照单测 + 负向自测 + 严格 `tsc`/`typecheck` + 基线纯搬迁移校验 + 构建哈希 + 全量 E2E」缓解。
- **不改什么**：不改运行时 JS/TSX、样式、行为、数据模型、能力矩阵、IPC、导出格式、依赖、版本（仍 1.4.1）、发布脚本或已发布 tag/资产；不启动 S2/S3/S5/S6/1a/1d、阶段 2/MMR/代理/外部工具；不做界面布局/功能区重分配（那是另行立项的产品需求，与 S4 无关）。
- **状态**：已落地（用户 m10336 2026-12-21「确认实施 S4」后实施）；设计评审【可进入实现】见 §9；实现与 D1–D7 证据见 §9.1；**用户 m10710 2026-12-21「S4 通过，启动 S2」→ S4 已验收（验证人：用户；未逐项实机——L3 纯类型重构）**；用户 m11132 2026-12-21「确认实施 S2」→ S2 已按 [ADR-0010](ADR-0010-P4-3-S2-main-p1按域拆分与兼容桶.md)（Accepted）+ T28 三步实现并合入 main（S2-1 `0aa5b39` → S2-2 `51d925f` → S2-3 `12cddcc`；PR #21/#22/#23 校验 CI `50732816262`/`50735815025`/`50738812450`，main push CI `50732995609`/`50735977082`/`50738978666` success；D1–D8 通过；**已验收（用户 m11611 2026-12-21「S2 通过，启动 S3」；验证人：用户；未逐项实机——L3 纯文件拆分）**）。后 S3 已实现、D1–D8 通过、已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移）（用户 m12352 2026-12-21「确认实施 S3」；[ADR-0011](ADR-0011-P4-3-S3-window-api收口到platform适配层.md) Accepted + T29；三步 `5d48908` → `6ee5cc9` → `cbf0024`）；S5/S6、1a/1d 未启动。

## 1. 背景与基线证据

1. **S1 已验收**：用户 m09985 2026-12-21「s1通过，启动下一片s4」确认 S1 验收；S1 的 `shared/*.d.ts` 16/16、`pnpm typecheck` 中的 `scripts/check-shared-types.mjs` 与 `tests/types` 契约已合入 main（`f103600`，回填 `46e5a90` → `48b40f9` → `1115396`）。S4 是 ADR-0008 总纲推荐顺序 S1 → S4 的第二片。
2. **当前文件**：`src-react/types.ts` 703 行、66 个 `export interface/type`、1 个非导出 `interface ClipBase`（201–238 行）；无 import、无值导出。
3. **导入面（2026-12-21 实测，排除 out/node_modules/dist/.backup 等）**：43 个文件、43 条类型导入，全部是 `import type`，无值导入、无深路径导入（无 `types/xxx` 直接引用）。其中 `src-react` 39 个（含 `vite-env.d.ts`）、`shared/*.d.ts` 4 个（diagnostics / namingDetect / projectMigration / renderPlan）；说明符只有 `./types`、`../types`、`../src-react/types`。43 条声明式 `import type` 之外另有 25 处内联类型查询 `import('../types').X`（5 文件：App.tsx 3、Inspector.tsx 2、Timeline.tsx 2、editorStore.ts 11、vite-env.d.ts 7），故直接引用 60 个名字、仅经桶导出 6 个（ImageAsset、CropWindowSource、ReviewCompositeLayout、ExportProgress、MayaState、MayaBridgeClient）；所以「桶导出 66 个一个不少」不能只靠 tsc，需结构快照测试。
4. **门禁依赖**：`shared/namingDetect.d.ts` 从 `../src-react/types` 取 `NamingDetection`；`tests/types/tsconfig.json` include `../../shared/**/*.d.ts`；S1 的 `check-shared-types.mjs` 用 `--listFilesOnly` 要求 16 份 d.ts + 契约进入 tsc 程序。S4 后该 import 经桶 → `types/scan.ts` 解析，S1 门禁输出必须保持 `SHARED_TYPES_OK modules=16 declarations=16 valueExports=105 tsc=0 program=ok`。
5. **配置事实**：主 `tsconfig.json`：`include: ["src-react"]`（新 `src-react/types/*.ts` 自动纳入）、`strict: true`、`isolatedModules: true`、`noEmit: true`、`skipLibCheck: true`、`moduleResolution: "Bundler"`。`skipLibCheck` 只跳过 `.d.ts`，新域文件是 `.ts`，仍会被主 tsc 检查。Biome includes 含 `src-react/**/*.ts`，新文件自动在 lint/format 范围；`tests/**/*.js` 同理。
6. **文件/目录同名解析探针**（gitignored `demo/tools/out/p4s4-probe/`）：TS 7.0.2、`--moduleResolution Bundler --traceResolution` 下，`import type { A } from './types'` 在同时存在 `types.ts` 与 `types/sources.ts` 时解析到 `types.ts`（`File '.../types.ts' exists - use it as a name resolution result`）；`./types/sources` 解析到目录文件。设计**不创建** `src-react/types/index.ts`，避免桶歧义；D2 再以真实仓库 `--traceResolution` / `--listFilesOnly` 复核。
7. **约束**：ADR-0008 要求每片单独 ADR 增量 + 独立评审 + 用户确认 + 单独提交 + 可 revert；进入下一片前上一片 D 证据齐全。用户 m09985 已验收 S1 并要求启动 S4；按既定流程先方案评审，实施前再请用户确认。

## 2. 目标与非目标

### 2.1 目标

- **G1 按域拆分**：`src-react/types/` 下 8 个域文件，每个文件只含一个域的类型声明；`ClipBase` 留在 `timeline.ts` 且保持私有。
- **G2 桶兼容**：`src-react/types.ts` 仅 `export type { … } from './types/<域>'`，导出名字集合 = 当前 66 个，每个一次，无新增/删除/改名；所有现有导入不改一行。
- **G3 零运行时变化**：只用 `import type` / `export type`；不改运行时代码；Vite 构建产物哈希与 1.4.1 相同（`index-ClhHrtkQ.js` `76fe8535…`、`index-CDSPAsy6.css` `2b9a0cd6…`），全量 E2E 22/22 通过。
- **G4 可持续护栏**：新增 `tests/typesSplit.test.js`（第 22 个单测）锁定导出归属/类型桶/DAG/私有接口/文件集合，并含负向变异自测；纳入现有 `pnpm test`/CI，不改测试框架/CI。
- **G5 可逆**：实现为单 commit；revert 它即回到单文件，无需数据迁移/兼容层/发布资产变更。

### 2.2 非目标（S4 不做）

- 不改任何类型字段、联合成员、可选性、注释语义；不删/加/改名导出；不把 `ClipBase` 公开；不迁移 `src-react/types.ts` 的调用方到子路径（导入方继续经桶）；不新增 `index.ts`。
- 不改运行时 `src-react/**/*.tsx` / `src-react/lib/**`、`main/**`、`shared/*.js`、`shared/*.d.ts`、`tests/types/**`、`scripts/check-shared-types.mjs`。
- 不改 `tsconfig.json`、`biome.json`、`.c8rc.json`、`package.json`、`.github/workflows/ci.yml`、`.github/CODEOWNERS`、打包/发布脚本。
- 不做 S2（`main/p1.js`）、S3（`window.api`）、S5（大文件）、S6（`demo/tools`）；不做 1a/1d；不启动阶段 2/MMR/代理/外部工具/远程沙箱/hooks/1000 行硬门禁。
- 不涉及界面布局/功能区重分配、产品行为、数据模型、能力矩阵、IPC、导出格式；不改版本号、不 tag/Release。

## 3. 文件布局与导出归属

目标布局（`src-react/types.ts` 仍为文件，`src-react/types/` 为目录，目录内无 `index.ts`）：

```text
src-react/
  types.ts            # 类型桶：仅 8 条 export type { … } from './types/<域>'
  types/
    sources.ts        # 7 个导出
    timeline.ts       # 19 个导出 + 私有 ClipBase
    montage.ts        # 8 个导出
    annotation.ts     # 7 个导出
    review.ts         # 5 个导出
    scan.ts           # 4 个导出
    project.ts        # 6 个导出
    app.ts            # 10 个导出
```

| 域文件 | 导出（数量；顺序无语义要求） | 允许的 `import type`（源） | 分组理由 |
|---|---|---|---|
| `types/sources.ts` | AlignmentMode、ImageAsset、ImageSource、VideoSource、AudioSource、FbxSource、Source（7） | 无 | 素材与对齐模式；被 timeline/project 依赖 |
| `types/timeline.ts` | EasingMode、ClipTransform、BlendMode、ChromaKeySettings、Keyframe、EffectPreset、KeyframeProperty、TransitionType、TransitionIn、CropRect、ImageClip、VideoClip、AudioClip、FbxCamera、FbxDisplay、FbxClip、SequenceClip、Clip、Track（19） | `./sources` → AlignmentMode | 片段/关键帧/转场/轨道；连同文件内私有 `interface ClipBase`（不导出）。`Clip` 联合与 `Track` 仍在同文件，无需导出 `ClipBase` |
| `types/montage.ts` | MontagePreset、MontageMode、MontageLine、MontageRegion、MontagePip、Montage、MontageWindowClip、MontageWindowPayload（8） | 无 | 多画面拼接与独立多画面窗口载荷，自包含 |
| `types/annotation.ts` | AnnotationTool、AnnotationLayer、BrushTool、AnnotationView、AnnotationPoint、AnnotationErasure、Annotation（7） | 无 | 画笔/标注/橡皮擦遮罩，自包含 |
| `types/review.ts` | ReviewTransition、ReviewCompositeLayout、ReviewCompositeCell、ReviewComposite、ReviewSegment（5） | 无 | 审片序列/集合构图/转场，自包含 |
| `types/scan.ts` | ScanGroup、ScanRule、NamingDetection、ScanResult（4） | 无 | 导入扫描与命名识别；`NamingDetection` 仍由桶供 `shared/namingDetect.d.ts` |
| `types/project.ts` | Project、Sequence、PsdLayerInput、Marker、CropWindowSource、CropWindowPayload（6） | `./timeline` → Clip、CropRect、Track；`./sources` → Source；`./montage` → Montage；`./annotation` → Annotation、AnnotationView；`./review` → ReviewSegment | 工程聚合 + 嵌套序列 + 标注/裁切窗载荷；位于依赖 DAG 顶层 |
| `types/app.ts` | EditorMode、TimeDisplay、ExportProgress、AppSettings、MayaState、MayaStatus、MayaBridgeClient、MayaBridgeStatus、AppInfo、TranscodePlan（10） | 无 | 编辑器/设置/导出进度/Maya/应用信息/转码计划，自包含 |

- 合计 7+19+8+7+5+4+6+10 = **66**，与现文件一致；位置调整只发生在声明所属文件，声明文本（含 JSDoc）不变；域文件内导出顺序不承诺与原文件一致，单测桶快照按集合语义、不锁顺序。
- `src-react/types.ts` 目标内容形态（8 条，每条列出该域全部导出）：

```ts
export type { AlignmentMode, ImageAsset, ImageSource, VideoSource, AudioSource, FbxSource, Source } from './types/sources';
export type {
  EasingMode, ClipTransform, BlendMode, ChromaKeySettings, Keyframe, EffectPreset, KeyframeProperty,
  TransitionType, TransitionIn, CropRect, ImageClip, VideoClip, AudioClip, FbxCamera, FbxDisplay, FbxClip,
  SequenceClip, Clip, Track,
} from './types/timeline';
// …montage / annotation / review / scan / project / app 同形（最终格式以 biome format 为准）
```

- **依赖 DAG**：`sources ← timeline ← project`，`montage ← project`，`annotation ← project`，`review ← project`，`sources ← project`；`scan`、`app` 独立。只允许 `import type`；无环；子文件之间不 re-export（由桶唯一转发）。
- **名称不冲突**：66 个导出名在域文件间唯一、在桶中唯一；无 `export *`、无默认导出、无别名 `as`。
- **ClipBase**：仅 `timeline.ts` 内非导出定义；不进桶；不新增公开导出。
- **文档/注释**：类型自身注释原样随声明移动；每个域文件加一行中文文件头注释（如「片段、关键帧、转场与轨道类型（从 src-react/types.ts 拆出，经 types.ts 桶导出）。」）；桶头注释说明「兼容入口；新增/移动类型请同步 tests/typesSplit.test.js」。

## 4. 设计不变量与检查方案

### 4.1 兼容性

- 路径兼容：`src-react/types.ts` 仍存在；43 个导入方 0 改动（含 25 处内联 `import('../types').X`）；`shared/*.d.ts`、`vite-env.d.ts`、`tests/types/` 照常经桶解析。
- 符号兼容：66 个原名全部可从桶导入（含 6 个仅经桶导出的名字）；`ClipBase` 仍不可从桶导入。
- 运行时兼容：桶与域文件只含类型语法（`export interface` / `export type` / `import type` / `export type { … } from`）；`isolatedModules: true` 下用显式 type-only 写法；esbuild/Vite 不产生任何运行时模块/语句，构建哈希不变。
- 分辨率兼容：不建 `src-react/types/index.ts`；探针与 D2 证明 `./types` 解析到 `types.ts`。

### 4.2 新单测 tests/typesSplit.test.js（第 22 个 Node 单测）

纯 Node（`node:test` + `node:assert` + `fs`/`path`），不启 Electron、不依赖新包；由现有 `scripts/run-unit.mjs` 自动发现并进入 `pnpm test` / CI。断言：

1. **文件集合**：`src-react/types/` 恰好 8 个 `.ts` 文件（sources/timeline/montage/annotation/review/scan/project/app），无 `index.ts`、无额外文件；`src-react/types.ts` 存在。
2. **桶快照**：去注释后，`types.ts` 只含 `export type { … } from './types/<域>';` 语句；每条名字集合严格等于 `EXPECTED[域]`；8 个域 × 66 名，无漏、无多、无重复、无别名/默认/`export *`/值导出/import。`EXPECTED` 是 66 个名字与当前归属的快照（未来有意增删导出须在同一提交更新测试并走评审，不能悄然改动）。
3. **域文件结构**：去注释后用小型声明扫描器确认每个域只含允许的顶层声明（`export interface/type`；`timeline.ts` 额外允许 1 个非导出 `interface ClipBase`），其余任何语句（值导出、import 非 type、顶层表达式、`export default`、`require` 等）报错；导出名字集合严格等于 `EXPECTED[域]`，无重复。
4. **ClipBase 私有**：恰好 1 次定义于 `timeline.ts` 且非导出；不出现在任何域导出或桶中。
5. **依赖图**：解析 `import type { … } from './<域>'`，每条目标存在、导入名在目标域导出集中；实际边集 ⊆ 允许边集（§3 DAG）；DFS 断言无环；禁止 `import` 非 type、`export … from` 转发、`export *`、动态 import / `require`。
6. **负向自测（写死变异，≥10 类）**：对真实源码做内存变异并调用同一审计函数，要求全部报错且命中预期规则（断言错误码/关键词，不只断言抛错，避免解析器崩溃被当成「捕获」）：桶漏一名、桶重复一名、域多一个导出、域值导出（`export const`）、`export default`、值 import、循环 import、`ClipBase` 被导出、多一个域文件、导出归属错位、`export *`。域文件禁止动态 import / `require`，避免 `import('./x').Y` 绕过 DAG 边扫描。真实源码未变异时审计 0 错误。负向在测试进程内完成，不写仓库、不落 out。
7. **边界**：该单测只证明**结构/归属/类型桶**；不能证明语义等价（由 D3 纯搬迁比对 + tsc/E2E/构建哈希证明）。测试读源码做静态解析，不替代 tsc。

### 4.3 不改清单

- 不改：`src-react` 除 `types.ts` 与新增 `types/*` 外任何文件；`main/**`、`shared/**`、`tests/types/**`、`scripts/**`、`demo/**`、`package.json`、`tsconfig.json`、`biome.json`、`.c8rc.json`、`pack-1-2-Player.ps1`、`release/**`。
- 唯一新增运行外代码：`tests/typesSplit.test.js`；唯一修改的既有源码：`src-react/types.ts`；新增 8 个域类型文件。以及 docs（ADR-0009、台账 T27、状态快照/交接/P4 方案/目录索引/知识库 README 等回填）与测试文档计数（21→22 单测）。
- 版本仍 1.4.1；未 tag/Release。

## 5. 验证设计（D1–D7，实施后取证）

| 编号 | 验证 | 通过标准 |
|---|---|---|
| D1 | 新单测：`node tests/typesSplit.test.js`；全量 `pnpm test` | 结构审计 0 错、全部负向变异均被捕获；`UNIT_SUMMARY files=22 failed=0` |
| D2 | `pnpm typecheck`；`node scripts/check-shared-types.mjs`；`tsc --listFilesOnly`；一次性 `--traceResolution` | 均 exit 0；`SHARED_TYPES_OK modules=16 declarations=16 valueExports=105 tsc=0 program=ok`；程序文件含 `src-react/types.ts` + 8 个域文件（含 `types/scan.ts`，供 `NamingDetection`）；三种说明符 `./types`、`../types`、`../src-react/types` 均解析到 `src-react/types.ts` |
| D3 | 纯搬迁等价审计（gitignored 脚本，对比 `git show 1115396:src-react/types.ts`；1115396 为 S1 最终提交，其 `types.ts` 与实现前一致） | 66 个导出声明 + `ClipBase` 的声明体及随附 JSDoc/块注释（68 个）逐名规范化后完全一致（仅允许：新增文件头注释、`import type` 行、`ClipBase` 不加 export；空白/换行由 biome format 规范）；43 个导入方 0 改动（含 25 处内联 `import('../types').X`） |
| D4 | `pnpm verify` | exit 0：Biome lint/format（预计 Checked 131 = 现 122 + 8 域 + 1 测试，以实测为准）；tsc；`pnpm test` 22 files；c8 达门槛；Vite build 哈希**与 1.4.1 一致**（JS `76fe8535…` / CSS `2b9a0cd6…`） |
| D5 | **L3 全量回归（必需）**：合入前本地 `pnpm e2e:full`；附加 `pnpm e2e:smoke` | `pnpm e2e:full` **22/22 exit 0**（21 Electron + t25 静态/手册），记录 START/DONE、`bad=0`、`totalSec` 与日志；smoke 43/43 仅附加。**L3「发布干跑」不适用**：不改打包/发布/产物/版本，不 tag/Release，非发版。 |
| D6 | `git diff --check`、相对链接扫描、`t25-verify` 20/20 | 0 whitespace 错；文档 0 死链（计数记录）；T25 历史检查不回归（1.4.1 version 与固定边界不变） |
| D7 | 变更范围核对 | 相对实现前 main：仅 `M src-react/types.ts`、`A src-react/types/{sources,timeline,montage,annotation,review,scan,project,app}.ts`、`A tests/typesSplit.test.js`、docs；留 `git diff --name-status 1115396` 实跑输出为范围证据；`git diff -- src-react` 除 types 外为空；未改任何导入方与 4.3 不改清单 |

**验收口径**：D 证据通过 ≠ 已验收。S4 是 L3 类型重构；实现前须用户明确确认；实现合入后由独立评审/复核 + 用户确认验收，未确认前台账不写「已验收」。不涉及用户可见流程变化，不要求界面实机（如用户要求可抽查启动/审片）。

## 6. 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| 漏导出/重复导出/归属错位（尤其 6 个仅经桶导出的名字） | 某些类型无法从桶导入，未来编译失败或悄悄丢 API | 永久结构快照单测锁定 66 名与域归属；负向变异自测；D3 对照基线；tsc 检查 60 个被直接引用的名字 |
| `types.ts` 与 `types/` 目录解析歧义 | `./types` 解析到错误入口 | 不建 `types/index.ts`；单测断言不存在；探针 + D2 `--traceResolution` / `--listFilesOnly` 复核 |
| 搬迁时误改声明/注释/联合/可选性 | 类型语义变化 | 逐块原样搬移；D3 规范化比对全部 66 声明 + `ClipBase`；tsc + 全量 E2E + 构建哈希 |
| 循环依赖/运行时 import 残留 | 构建或运行时错误 | 域间只允许 DAG 中 6 条 `import type` 边（如出现 `import('./x')` 动态类型查询，按非法处理：直接报错/纳入边扫描）；桶只用 `export type`；单测禁止值 import/转发/export *；D4 构建哈希相同 |
| `skipLibCheck:true` 让域文件类型错误漏检 | 类型错误未被发现 | 域文件是 `.ts` 不受 `skipLibCheck` 豁免；主 tsc 检查；S1 的 tests/types 配置 `skipLibCheck:false` 也会经共享声明拉入这些域文件；D1/D2 验证 |
| 测试快照维护成本 / 固化 | 未来加导出要改测试+评审 | 这是有意的公共类型面变更提示；成本低（一处 EXPECTED + ADR/评审）；S4 不含增删导出 |
| Biome/格式造成逐行 diff 或失败 | 审阅困难/CI 红 | 落盘先 `pnpm exec biome check --write src-react/types.ts src-react/types tests/typesSplit.test.js`（含 organizeImports/格式）；格式只影响新文件/桶，不改其它源码；D4 处理 |
| 全量 E2E 约 20 分钟/环境干扰 | 周期长/可能失败 | L3 必须合入前本地 22/22 并留日志；失败先判环境/产品并如实记录，不把失败当通过；不并行操作键鼠 |
| 范围膨胀（顺手改类型/调用方/其它切片） | 回归/审阅成本 | 4.3 不改清单 + D7 范围核对；任何扩项另立 ADR/用户确认 |
| 用户真实目标（功能区重分配/布局）被误读为 S4 交付 | 期待落空 | 明确：S4 仅类型文件组织，不改 UI/布局；布局需求另行立项评估（见状态快照/此前答复） |

## 7. 回滚

- 单 commit revert 实现提交：恢复 `src-react/types.ts` 单文件、删除 `src-react/types/` 与 `tests/typesSplit.test.js`（及文档计数回退）。无运行时迁移/数据兼容层/发布资产改动；文档提交单独 revert。
- 不修改已发布 v1.4.0/v1.4.1 tag/资产；不新增 tag/Release。

## 8. 实施步骤（仅在设计评审通过 + 用户确认后）

1. 新建 `src-react/types/` 8 个域文件：按 §3 原样搬移声明；写域头注释与 `import type`；`ClipBase` 仍不导出；`types.ts` 改为 8 条 `export type` 桶（无 `index.ts`）。
2. 新增 `tests/typesSplit.test.js`（§4.2，含负向自测）。`pnpm exec biome check --write src-react/types.ts src-react/types tests/typesSplit.test.js`（评审模拟：未排序版本会被 biome check 报 3 个可自动修复项）。
3. 运行 D1–D7：单测、typecheck/S1 门禁、纯搬迁审计、`pnpm verify`、smoke、**合入前本地 `pnpm e2e:full` 22/22**（约 20 分钟，期间不并行 E2E/构建/键鼠操作）；记录命令/输出/哈希；确认 D7 范围。
4. 提交（建议单 commit：`refactor(types): 拆分 src-react/types.ts 为按域类型模块`），经临时分支 → PR → `verify` success → 快进 main（受保护 main 流程，沿用 `demo/tools/out/gh-upload-commits.mjs` → `gh-protected-push.mjs`）。
5. 回填 D 证据与提交/CI 到台账 T27、状态快照、P4 方案、交接、目录索引、知识库 README；请用户确认 S4 验收与是否启动下一片 S2（`main/p1.js` 按域拆，另行 ADR/评审）；未确认前不启动 S2/S3/S5/S6、1a/1d，不 tag/Release。

## 9. 独立设计评审记录

- **评审人**：`p4s4-design-reviewer`（未参与 S4 设计的独立只读 subagent；仅写 gitignored 探针 `demo/tools/out/p4s4-review/`，未改仓库文件）。
- **日期**：2026-12-21（首轮，只读设计评审）。
- **结论**：**【可进入实现】**（无阻断项）。设计评审通过 ≠ 实现/验收通过；仍须用户明确确认实施后才写 S4 代码。
- **核对为正确**：基线 `1115396`；`types.ts` 703 行/66 导出/1 私有 `ClipBase`（SHA256 `43C815D7…40DBA7` 与 `git show 1115396:src-react/types.ts` 字节一致）；66 名与 8 域并集完全相等；跨域引用仅 6 类允许边、无环、`ClipBase` 仅 timeline 内 5 个 Clip 接口使用；模拟拆分（`out/p4s4-review/sim/`）`tsc --noEmit` exit0、`tests/types/tsconfig.json --noEmit` exit0、Vite build 哈希与 1.4.1 字节相同；导入面 `FILES=43 DECL_IMPORTS=43 INLINE_IMPORTS=25 NON_TYPE=0`；新增第 22 单测自动发现、无需改框架；D1–D7 与 L3「发布干跑不适用」成立；文档状态一致未提前宣称已实现/验收。
- **评审发现（非阻断，已在本次回填按 S1–S6 修订，不改变设计、无需再次设计评审）**：
  - S1（统计，已改）：直接导入 57/9 应为 **60/6**（ImageAsset、CropWindowSource、ReviewCompositeLayout、ExportProgress、MayaState、MayaBridgeClient）——原统计漏计 25 处内联 `import('../types').X`；TransitionType、TransitionIn、AnnotationView 实际被直接引用。43 文件 / 43 条声明式 import / 全为 import type 仍正确。
  - S2（顺序，已改）：删除「顺序沿用原文件原顺序/顺序兼容」表述；单测桶快照只用集合语义、不锁顺序。
  - S3（验证补齐，已改）：D2 的 `--traceResolution` 列出 `./types`、`../types`、`../src-react/types` 三种说明符；D3 明确含 25 处内联导入并把 68 个 JSDoc 随声明搬迁纳入比对；D7 留 `git diff --name-status 1115396` 实跑输出。
  - S4（单测实现约束，已改）：负向变异断言命中预期规则（错误码/关键词），不只断言抛错；域文件出现 `import(`/`require` 视为非法或纳入 DAG 边扫描；桶快照不锁导出顺序/格式。
  - S5（格式工具，已改）：落盘用 `pnpm exec biome check --write src-react/types.ts src-react/types tests/typesSplit.test.js`（不只 format）。
  - S6（文档，已改）：`docs/知识库/README.md` 的「P4-3 仅 S1」旧口径改为「P4-3 先做 S1（S4 方案评审通过、待用户确认实施）」；本 ADR 与台账的残留旧口径同步修正（该口径为当时历史，后 S4 已实现，见 §9.1）。
  - S7（避免扩项）：不需要额外门禁脚本；D1–D7 已覆盖，维持 D7 范围。
- **下一步**：用户 m10710 2026-12-21「S4 通过，启动 S2」→ S4 已验收（验证人：用户；未逐项实机——L3 纯类型重构）并启动 S2；用户 m11132 2026-12-21「确认实施 S2」→ S2 已实现并合入 main（S2-1 `0aa5b39` → S2-2 `51d925f` → S2-3 `12cddcc`；D1–D8 通过；**已验收（用户 m11611 2026-12-21「S2 通过，启动 S3」；验证人：用户；未逐项实机——L3 纯文件拆分）**；[ADR-0010](ADR-0010-P4-3-S2-main-p1按域拆分与兼容桶.md) Accepted + T28）；S3/S5/S6、1a/1d 未启动；未 tag/Release；S2 docs 回填 `b0167ba`（PR #24 校验 CI `50740169569`、main push CI `50740305582` success；最终回填 `82feaa7`（PR #25 校验 CI `50740678957`、main push CI `50740866011` success）→ `9c19ed4`（PR #26 校验 CI `50741156374`、main push CI `50741340578` success））。 后续进展（2026-12-21）：用户 m12352「确认实施 S3」→ S3 已实现、D1–D8 通过、已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移）（三步 S3-1 `5d48908` → S3-2 `6ee5cc9` → S3-3 `cbf0024`；[ADR-0011](ADR-0011-P4-3-S3-window-api收口到platform适配层.md) Accepted + T29；`window.api` platform 外 138/138→0，9 个 platform 模块 + 第 24 单测 `tests/windowApiBoundary.test.js`）；S5/S6、1a/1d 仍未启动；未 tag/Release。

## 9.1 实现与验证记录（2026-12-21；用户 m10336「确认实施 S4」）

- **状态**：**已实现、D1–D7 通过，已合入 main；后于 2026-12-21 用户 m10710「S4 通过，启动 S2」验收（验证人：用户；未逐项实机——L3 纯类型重构）**（实现/D 证据本身不是用户验收）。
- **实现提交**：`8c97f00a4a4111fbfb33d87337b458306542aa4a`（`refactor(types): 拆分 src-react/types.ts 为按域类型模块`，10 files +1360/−703）：`M src-react/types.ts`；`A src-react/types/{annotation,app,montage,project,review,scan,sources,timeline}.ts`；`A tests/typesSplit.test.js`（547 行，第 22 个单测）。未改导入方、运行时、数据、UI、依赖、版本（仍 1.4.1）或发布脚本。
- **受保护 main 合入**：临时分支 `p4-3-s4-impl` → PR **#15**（https://github.com/ThomasZjy/1-2-Player/pull/15）→ PR 校验 CI run **50659797222 success**（17:56:35Z→17:57:50Z）→ `PATCH /git/refs/heads/main` 200 快进 → PR 自动 merged（`merged_at` 2026-12-20T17:57:54Z、`merge_commit_sha=8c97f00`）→ 临时分支 DELETE 204 → main push CI run **50659931536 success**（17:57:55Z→17:59:21Z）。
- **D1（单测）**：`tests/typesSplit.test.js` 24 tests pass；`pnpm test` → `UNIT_SUMMARY files=22 failed=0 seconds=1.4`（`out/p4s4-impl/unit-test.log`）；含结构快照/桶/域归属/DAG/私有 ClipBase 与负向变异自测。
- **D2（类型与门禁）**：`pnpm typecheck` exit0，`SHARED_TYPES_OK modules=16 declarations=16 valueExports=105 tsc=0 program=ok`；`tsc --listFilesOnly` 587 行含 `types.ts` 与 8 域（`out/p4s4-impl/tsc-listfiles.txt`）；`--traceResolution` 42 解析组，说明符仅 `./types`、`../types`、`../src-react/types`，全部解析到 `src-react/types.ts`，non-barrel=0（`out/p4s4-impl/trace-resolution.log`）。
- **D3（纯搬迁等价审计）**：`D3_EQUIVALENCE declarations=67 exported=66 clipBase=1 jsdocOriginal=68 jsdocDomains=68 bucketNames=66 domains=8 srcReactChanged=9 mismatch=0 problems=0`（`out/p4s4-impl/d3-equivalence.log`）；基线 `1115396:src-react/types.ts` 15944 chars/704 行 SHA256 `43C815D7…40DBA7`；相对 `1115396` 在 `src-react` 仅 9 文件变化（`types.ts` + 8 域；导入方 0 改动）。
- **D4（verify + smoke）**：`pnpm verify` exit0（`out/verify-p4-s4.log`，`VERIFY_EXIT=0`；Biome 131、tsc、unit 22、c8 通过、Vite build 同 1.4.1：`index-ClhHrtkQ.js` 645.77 kB `76FE8535…`；`index-CDSPAsy6.css` 134.10 kB `2B9A0CD6…`）；`pnpm e2e:smoke` exit0（43/43，`out/smoke-p4-s4.log`，附加）。
- **D5（全量 E2E）**：合入前本地 `pnpm e2e:full` **22/22 exit0**：START `2026-12-20T17:36:12.986Z` → DONE `2026-12-20T17:55:38.596Z`，`scripts=22 bad=0 totalSec=1165.6`，`FULL_E2E_EXIT=0`（`out/e2e-full-141-s4.log`、`out/e2e-full-summary.log`；21 个 Electron harness + t25 静态）。**L3 发布干跑不适用**：不改打包/发布脚本、产物或版本，不 tag/Release，非发版。
- **D6（文档）**：`git diff --check` 0；相对链接扫描（docs + 根 README/AGENTS/CHANGELOG + demo/tools/README，含归档）65 md / 356 处相对链接 / 79 unique / 0 死链；`t25-verify` 20/20 exit0（`T25_OUT=demo/tools/out`）；`pnpm verify` exit0。
- **D7（范围）**：`git -c core.quotepath=false diff --name-status 97cb4a0 HEAD` → 仅 10 文件（`M src-react/types.ts`；`A src-react/types/` 8 文件；`A tests/typesSplit.test.js`）；`git diff --check 97cb4a0 HEAD` 0。未改导入方/package/tsconfig/biome/.c8rc/.github/shared/main/scripts/pack/release。
- **文档回填提交（C2）**：`919852d8b80e86f64488844593fe60effa39fb1c`（`docs(p4-3): 回填 S4 实现与 D 证据`，9 files +69/−38）：经受保护 main 流程 PR **#16**（https://github.com/ThomasZjy/1-2-Player/pull/16）校验 CI `50660621219` success → 快进 main（PR 自动 merged，`merge_commit_sha=919852d`）→ 临时分支 DELETE → main push CI `50660750015` success；回填后链接扫描 65 md / 357 处 / 79 unique / 0 死链、`t25-verify` 20/20、`git diff --check` 0。
- **回滚**：单 commit revert 实现提交（恢复 `src-react/types.ts` 单文件、删除 `src-react/types/` 与 `tests/typesSplit.test.js`）；文档提交单独 revert；无迁移、无数据兼容层、无已发布资产改动。
- **验收记录（2026-12-21）**：用户 m10710「S4 通过，启动 S2」→ **S4 已验收（验证人：用户；未逐项实机——L3 纯类型重构）**；同日启动 S2；用户 m11132 2026-12-21「确认实施 S2」→ S2 已实现并 D1–D8 通过、**已验收（用户 m11611 2026-12-21「S2 通过，启动 S3」；验证人：用户；未逐项实机——L3 纯文件拆分）**（[ADR-0010](ADR-0010-P4-3-S2-main-p1按域拆分与兼容桶.md) Accepted + T28；三步 S2-1 `0aa5b39` → S2-2 `51d925f` → S2-3 `12cddcc`）；S3/S5/S6、1a/1d 未启动；未 tag/Release；S2 docs 回填 `b0167ba`（PR #24 校验 CI `50740169569`、main push CI `50740305582` success；最终回填 `82feaa7`（PR #25 校验 CI `50740678957`、main push CI `50740866011` success）→ `9c19ed4`（PR #26 校验 CI `50741156374`、main push CI `50741340578` success））。 后续进展（2026-12-21）：用户 m12352「确认实施 S3」→ S3 已实现、D1–D8 通过、已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移）（三步 S3-1 `5d48908` → S3-2 `6ee5cc9` → S3-3 `cbf0024`；[ADR-0011](ADR-0011-P4-3-S3-window-api收口到platform适配层.md) Accepted + T29；`window.api` platform 外 138/138→0，9 个 platform 模块 + 第 24 单测 `tests/windowApiBoundary.test.js`）；S5/S6、1a/1d 仍未启动；未 tag/Release。

## 10. 参考

- [ADR-0008：P4-3 总纲与 S1](ADR-0008-P4-3-结构治理总纲与S1-shared声明契约.md)
- [P4 体系与知识持续治理方案](../../计划评审-2026-12-20-P4体系与知识持续治理方案.md) §8（S4 条目与顺序）
- [架构与代码目录索引](../架构与代码目录索引.md)（`src-react/types.ts`、shared、tests）
- [状态快照](../../状态快照.md)、[产品改造台账](../../产品改造台账.md) T27、[项目边界与拒绝清单](../项目边界与拒绝清单.md)
- [ADR-0003：质量门禁工具链](ADR-0003-质量门禁工具链.md)

> **后续进展（2026-12-21）**：用户 m13611 选择「先 S6，再 S5 的 i18n.ts」→ **S6 已验收（用户 m14573 2026-12-22「S6 通过」；验证人：用户；未逐项实机——L3 纯文件归档）；S6-1 已实施、D1–D7 通过**（[ADR-0012](ADR-0012-P4-3-S6-demo-tools归档与遗留目录评估.md) Accepted + 台账 T30；用户 m14129 2026-12-21「确认」；138 候选 + `.tmp-scan/` 14 已 `git mv` 归档、内容零改）；S5-1 已实现（2026-12-22；[ADR-0013](ADR-0013-P4-3-S5-i18n按域拆分与兼容桶.md) Accepted + T31；用户 m15223「确认」；`1f97f67`，D1–D6 通过、已验收（用户 m15830 2026-12-22「S5 通过」；验证人：用户；未逐项实机——L3 纯结构迁移，依据 D1–D6 证据与用户明确确认））；1a/1d 仍未批准；未 tag/Release。
