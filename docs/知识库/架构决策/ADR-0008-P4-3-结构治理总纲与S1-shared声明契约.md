# ADR-0008：P4-3 结构治理总纲与 S1——shared 声明契约与一致性门禁

| 项目 | 内容 |
|---|---|
| 状态 | **Accepted（2026-12-21 用户 m09681「确认实施s1」；S1 已实现并 D1–D6 通过，已验收——用户 m09985 2026-12-21「s1通过，启动下一片s4」）**。设计阶段：首轮「需修改后再评审」→ 按 B1/B2/S1–S7 修订 → 二轮定向复核【可进入实现】。实现提交 `f103600`（PR #8 校验 CI `50649725099`、main push CI `50649869847` success）；D 证据见 §5.1。用户 m09282 2026-12-20 批准先出 ADR + 独立设计评审；用户 m09681 2026-12-21「确认实施s1」确认实施。P4-3 下一片 S4 已实现、D1–D7 通过并经用户 m10710 2026-12-21「S4 通过，启动 S2」验收：用户 m10336 2026-12-21「确认实施 S4」→ [ADR-0009](ADR-0009-P4-3-S4-types域拆分与类型桶兼容.md) Accepted，C1 `8c97f00`（PR #15 校验 CI `50659797222`、main push CI `50659931536` success）；S4 文档回填 `919852d`（PR #16 校验 CI `50660621219`、main push CI `50660750015` success）；S2 已实现并 D1–D8 通过（用户 m11132 2026-12-21「确认实施 S2」；[ADR-0010](ADR-0010-P4-3-S2-main-p1按域拆分与兼容桶.md) Accepted + T28；三步 S2-1 `0aa5b39` → S2-2 `51d925f` → S2-3 `12cddcc`；PR #21/#22/#23 校验 CI `50732816262`/`50735815025`/`50738812450`，main push CI `50732995609`/`50735977082`/`50738978666` success；**已验收（用户 m11611 2026-12-21「S2 通过，启动 S3」；验证人：用户；未逐项实机——L3 纯文件拆分）**）；S3 已实现、D1–D8 通过、已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移）（[ADR-0011](ADR-0011-P4-3-S3-window-api收口到platform适配层.md) Accepted + T29；用户 m12352 2026-12-21「确认实施 S3」；三步 S3-1 `5d48908` → S3-2 `6ee5cc9` → S3-3 `cbf0024`；`window.api` platform 外 138/138→0）；S5/S6 未启动、未确认；S2 docs 回填 `b0167ba`（PR #24 校验 CI `50740169569`、main push CI `50740305582` success）；最终回填 `82feaa7`（PR #25 校验 CI `50740678957`、main push CI `50740866011` success）→ `9c19ed4`（PR #26 校验 CI `50741156374`、main push CI `50741340578` success）→ S3 实现见 [ADR-0011](ADR-0011-P4-3-S3-window-api收口到platform适配层.md) §9.5/T29 |
| 日期 | 2026-12-20 |
| 相关 | [P4 体系与知识持续治理方案](../../计划评审-2026-12-20-P4体系与知识持续治理方案.md)；[架构与代码目录索引](../架构与代码目录索引.md)；[状态快照](../../状态快照.md)；[产品改造台账](../../产品改造台账.md) T26 执行卡；[项目边界与拒绝清单](../项目边界与拒绝清单.md)；[ADR-0003](ADR-0003-质量门禁工具链.md)；[ADR-0007](ADR-0007-P3b-数据契约遗留清理与可观测性.md)；AGENTS.md 变更分级 L3 |

## 摘要（给决策者）

- **解决什么问题**：`shared/` 有 16 个运行时 JS 模块，但只有 13 个 `.d.ts`；`markerCsv`、`model`、`namingDetect` 没有类型声明，IDE/TS 调用方只能当 `any`。同时主 `tsconfig` 只检查 `src-react/`，现有 13 份声明也没有任何自动检查——声明和运行时导出可以悄悄漂移。
- **S1 做什么**：给缺的 3 个模块补 `.d.ts`；加一份最小类型契约测试；加一个只读检查脚本 `scripts/check-shared-types.mjs`，核对「每个 shared JS 都有同名声明」「声明具名值导出 == 运行时导出」「契约文件存在，且全部 shared/*.d.ts 与契约文件真正进入 tsc 程序（`--listFilesOnly` 覆盖 + tsconfig strict/skipLibCheck/include 校验）」「声明能通过严格 tsc 契约检查」；把它接到现有 `pnpm typecheck`（因此现有 CI `verify` 自动执行，不改 workflow）。
- **不改什么**：不改任何运行时 JS、产品界面、数据模型、能力矩阵、IPC、导出格式、依赖、发布脚本或已发布 tag/资产；不改现有 13 份 `.d.ts` 和主 `tsconfig.json`。
- **成本/风险**：约 0.5 人日；低风险（纯类型/检查器/测试）；可单 commit revert。主要风险是声明不精确或漏检 → 用「运行时键一致性 + 严格 tsc 契约 + 契约/声明进程序覆盖校验 + 负向自检」缓解。
- **状态**：本 ADR 原为方案；S1 已于 2026-12-21 经用户 m09681「确认实施s1」确认实施并落地，实现/D 证据见 §5.1；用户 m09985 2026-12-21「s1通过，启动下一片s4」→ **S1 已验收（验证人：用户）**；S4 已实现、D1–D7 通过并合入 main（用户 m10336 2026-12-21「确认实施 S4」；C1 `8c97f00`；[ADR-0009](ADR-0009-P4-3-S4-types域拆分与类型桶兼容.md) Accepted），用户 m10710 2026-12-21「S4 通过，启动 S2」验收；S4 文档回填 `919852d`（PR #16 校验 CI `50660621219`、main push CI `50660750015` success）；S2 已实现并 D1–D8 通过（用户 m11132 2026-12-21「确认实施 S2」；[ADR-0010](ADR-0010-P4-3-S2-main-p1按域拆分与兼容桶.md) Accepted + T28；三步 S2-1 `0aa5b39` → S2-2 `51d925f` → S2-3 `12cddcc`；PR #21/#22/#23 校验 CI `50732816262`/`50735815025`/`50738812450`，main push CI `50732995609`/`50735977082`/`50738978666` success；**已验收（用户 m11611 2026-12-21「S2 通过，启动 S3」；验证人：用户；未逐项实机——L3 纯文件拆分）**）；S2 docs 回填 `b0167ba`（PR #24 校验 CI `50740169569`、main push CI `50740305582` success）；最终回填 `82feaa7`（PR #25 校验 CI `50740678957`、main push CI `50740866011` success）→ `9c19ed4`（PR #26 校验 CI `50741156374`、main push CI `50741340578` success））。 后续进展（2026-12-21）：用户 m12352「确认实施 S3」→ S3 已实现、D1–D8 通过、已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移）（三步 S3-1 `5d48908` → S3-2 `6ee5cc9` → S3-3 `cbf0024`；[ADR-0011](ADR-0011-P4-3-S3-window-api收口到platform适配层.md) Accepted + T29；`window.api` platform 外 138/138→0，9 个 platform 模块 + 第 24 单测 `tests/windowApiBoundary.test.js`）；S5/S6、1a/1d 仍未启动；未 tag/Release。

## 1. 背景与问题

1. **缺声明**：`shared/` 16 个 JS / 13 个 `.d.ts`；缺 `markerCsv.d.ts`、`model.d.ts`、`namingDetect.d.ts`。`src-react` 目前没有直接引用这三个模块，但 `main/sequences.js`、`main/exporter.js`、`main/proxy.js`、`main/main.js` 在用；任何新 TS 消费方、测试或编辑器跳转都没有契约。
2. **声明没有门禁**：主 `tsconfig.json` 的 `include` 只有 `src-react`，不检查 `shared` 的声明/JS；`skipLibCheck: true`。13 份既有声明只能靠人工维护，新增 shared 模块漏写 `.d.ts` 或导出名对不上不会被任何命令拦住。
3. **P4-3 起点**：P4 方案把 S1 列为结构治理的首个低风险切片（补 3 个 `.d.ts` + 一致性检查），后续 S4（types 拆）、S2（p1.js 按域拆）、S3（window.api 收口）、S5（大文件）都依赖更可靠的共享类型边界。
4. **约束**：用户 m09282 只批准先出方案与独立评审；S1 随后于 2026-12-21 经用户 m09681「确认实施s1」确认实施。本文同时作为 P4-3 总纲（切片顺序/边界）与 S1 的详细设计；S2–S6 仍需各自的设计确认。

## 2. 目标与非目标

### 2.1 目标

- **G1 补齐声明**：`shared/markerCsv.d.ts`、`shared/model.d.ts`、`shared/namingDetect.d.ts` 覆盖各自全部运行时具名值导出，并与运行时契约一致。
- **G2 自动门禁**：`node scripts/check-shared-types.mjs` 检查文件配对、具名值导出两端一致、严格类型契约；接入 `pnpm typecheck`（CI `verify` 已执行 `pnpm typecheck`，无需改 workflow）。
- **G3 可维护**：检查失败报中文可行动原因；门禁自身可被负向用例证明会失败；不新增依赖，不改变运行时行为。
- **G4 可回滚**：全部为新增声明/测试/脚本 + 少量配置；单 commit 可 revert，无迁移。

### 2.2 非目标（S1 不做）

- 不改 `shared/*.js` 运行时实现；不改 `src-react`、`main`、preload、IPC、能力矩阵、schema、导出格式。
- 不改既有 13 个 `.d.ts` 的语义（若严格 tsc 暴露其既有错误，先停下来评估，不在 S1 顺手扩范围）；不改主 `tsconfig.json`、不启用 `checkJs`、不引入 JSDoc 全量标注。
- 不做 S2（`main/p1.js` 按域拆）、S3（`window.api` 收口）、S4（`types.ts` 拆）、S5（大文件逐拆）、S6（`demo/tools` 归整）。
- 不新增外部工具/插件/依赖、不启动阶段 2/MMR/代理/外部工具/远程沙箱/hooks/1000 行硬门禁；不发版、不动 tag/Release。
- 不把「类型通过」当成运行时行为正确的证明；运行时回归仍由单测/E2E 负责。

## 3. P4-3 总纲（切片与边界）

- **顺序**：S1 → S4 → S2 → S3 → S5（逐文件）；S6 可穿插。（历史顺序；2026-12-21 用户 m13611 已选先 S6，再 S5-i18n；见 ADR-0012/T30）每个切片单独设计说明/ADR 增量、独立评审、用户确认、单独提交、可单独 revert；上一片 D 证据齐全再开下一片。
- **原则**：行为保持优先（先 characterization 测试/基线，再搬迁）；不改数据模型/公开 API/导出格式；不夹带新功能；奥卡姆——不新增实体，优先复用已有类型/模块边界。
- **本 ADR 的授权范围仅到 S1**；S1 已经独立设计评审通过 + 用户 m09681 2026-12-21「确认实施s1」确认并落盘实现。S2–S6 未确认、未启动。
- **边界**：不重开 T17–T23/DEF-001–003/005；不改旧撤销；不动 v1.4.0/v1.4.1 tag 与资产；不启动阶段 2/MMR/代理/外部工具；不新增订阅/服务。

## 4. S1 设计

### 4.1 声明策略

- **运行时是真相**：`.d.ts` 只描述 `shared/*.js` 已经存在的具名导出与入参/返回形状，不发明新 API。
- **复用已有类型**：`namingDetect.detect` 返回 `src-react/types.ts` 的 `NamingDetection`（用 `import type` 引用，不复制接口、不产生运行时 import/循环）。
- **泛型保留调用方类型**：`model` 的 `parseWithRule` / `analyzeFiles` / `findGroup` / `buildTimeline` / `resolveRange` / `buildExportPlan` 用 `<T extends ModelFile>` / `<A extends TimelineAsset>` 保留 `file`/`asset` 的具体类型；`readonly` 输入不强制调用方可变数组。
- **如实不隐藏失败**：未知 `mode`、空时间线、无效循环/选择时 `resolveRange` 返回 `{ error }`（声明为 `ResolvedRange | RangeError`）；`summarize(sequence, timeline)` 的 `sequence` 运行时未使用，声明为 `unknown`；`buildExportPlan` 的 `slot` 对有效非空时间线非空——空时间线时 `slotAt` 返回 null、随后读取 `slot.asset` 会抛 TypeError（不返回空数组），JSDoc 明确要求调用方先取得有效 `resolveRange` 区间，声明不把 `slot` 伪装为可空；`slotAt(NaN)` 实测返回 undefined，声明为 `TimelineSlot<A> | null | undefined`。
- **命名模式回传边界**：`NamingDetection.mode` 在段序号 ≥2 时可为 `'run'`，而 `NamingDetectMode` 只接受 `number | 'last' | 'secondLast'`；再次检测请传数字 `detection.segmentIndex`（或 `'last'`/`'secondLast'`），不要把 `detection.mode` 直接回传（`'run'` 与未知字符串在 `detect` 中按段 0 处理，语义会变）；`namingDetect.d.ts` 的 JSDoc 写明。
- **不引入 `any`**：未知入参用 `unknown`（如 `escapeCell(value: unknown)`），错误/缺省用可选与联合类型表达。
- **文件头部注释**：每份 `.d.ts` 用一行中文说明对应运行时文件；关键参数/边界用简短 JSDoc，不复述实现。

### 4.2 新声明文件与导出清单

| 文件 | 运行时具名值导出（须完全一致） | 类型要点 |
|---|---|---|
| `shared/markerCsv.d.ts` | `build`、`timecode`、`escapeCell`（3） | `MarkerRow{frame:number; note?:string\|null}`；`escapeCell(value:unknown):string`；`timecode(frame:number, fps?:number\|null):string`；`build(rows?:readonly MarkerRow[]\|null, fps?:number\|null):string` |
| `shared/namingDetect.d.ts` | `detect`、`digitRuns`、`baseOf`（3） | 复用 `NamingDetection`；`DigitRun{start;end;text}`；`NamingDetectInput=string\|{name?:string\|null}\|null\|undefined`；`NamingDetectMode=number\|'last'\|'secondLast'`；`baseOf(name:string):string`；`digitRuns(text:string):DigitRun[]`；`detect(files:readonly NamingDetectInput[], mode?:NamingDetectMode\|null):NamingDetection`（返回值 `mode` 可为 `'run'`；回传用 `segmentIndex`，见 4.1） |
| `shared/model.d.ts` | `SUPPORTED_EXTENSIONS`、`NAMING_RULES`、`extOf`、`baseOf`、`parseWithRule`、`analyzeFiles`、`findGroup`、`parseFps`、`buildTimeline`、`resolveRange`、`buildExportPlan`、`summarize`、`escapeConcatPath`、`formatFrame`（14） | 见下方完整签名 |

`shared/model.d.ts` 关键形状（完整声明以实现落盘为准，评审可对照 `demo/tools/out/p4s1-probe/shared/model.d.ts` 原型）：

```ts
export interface ModelFile { name: string; }
export interface NamingRulePattern { regex: string; prefixGroup?: number; frameGroup?: number; }
export interface NamingRule extends NamingRulePattern { id: string; label: string; }
export const SUPPORTED_EXTENSIONS: string[];
export const NAMING_RULES: readonly NamingRule[];
export function extOf(name: string): string;
export function baseOf(name: string): string;
export interface ParsedFile<T extends ModelFile = ModelFile> {
  matched: true; file: T; prefix: string; frameNumber: number; frameText: string;
}
export interface UnmatchedFile { matched: false; error?: string; }
export type ParseResult<T extends ModelFile = ModelFile> = ParsedFile<T> | UnmatchedFile;
export function parseWithRule<T extends ModelFile>(file: T, rule: NamingRulePattern): ParseResult<T>;
export interface FileGroup<T extends ModelFile = ModelFile> {
  prefix: string; entries: ParsedFile<T>[]; files: T[]; count: number;
  firstFrame: number; lastFrame: number; span: number;
  missingFrames: number[]; missingCount: number; duplicates: number[]; tooLarge: boolean;
}
export interface FileAnalysis<T extends ModelFile = ModelFile> {
  groups: FileGroup<T>[]; unmatched: T[]; warnings: string[]; rule: NamingRulePattern;
}
export function analyzeFiles<T extends ModelFile>(files: readonly T[], rule: NamingRulePattern): FileAnalysis<T>;
export function findGroup<T extends ModelFile>(groups: readonly FileGroup<T>[], prefix: string): FileGroup<T> | null;
export interface FpsInfo { num: number; den: number; value: number; arg: string; }
export function parseFps(value?: number | string | null): FpsInfo;
export interface TimelineAsset { id: string; frameNumber: number; }
export interface TimelineSequence<A extends TimelineAsset = TimelineAsset> {
  firstFrame: number; lastFrame: number; defaultHold?: number | null; assets?: readonly A[] | null;
}
export interface TimelineSlot<A extends TimelineAsset = TimelineAsset> {
  index: number; frameNumber: number; assetId: string | null; asset: A | null;
  missing: boolean; hold: number; start: number; end: number;
}
export interface SequenceTimeline<A extends TimelineAsset = TimelineAsset> {
  sequence: TimelineSequence<A>; slots: TimelineSlot<A>[]; imageSlots: TimelineSlot<A>[];
  totalFrames: number; frameToSlot: number[];
  /** 帧 → slot；空时间线返回 null；非有限帧（如 NaN）实际返回 undefined。 */
  slotAt(frame: number): TimelineSlot<A> | null | undefined;
  nextImageStart(frame: number): number | null;
  prevImageStart(frame: number): number | null;
  nearestPreviousAsset(frame: number): TimelineSlot<A> | null;
  assetStartFrame(assetId: string): number | null;
}
export function buildTimeline<A extends TimelineAsset>(
  sequence: TimelineSequence<A>,
  holds?: Record<string, number | string | null | undefined> | null,
): SequenceTimeline<A>;
export type RangeMode = 'all' | 'loop' | 'selection';
export interface LoopRange { in?: number | null; out?: number | null; }
export interface ResolveRangeOptions { loop?: LoopRange | null; selection?: ReadonlySet<string> | null; }
export interface ResolvedRange { start: number; end: number; total: number; }
export interface RangeError { error: string; }
export function resolveRange<A extends TimelineAsset>(
  mode: RangeMode | (string & {}),
  timeline: SequenceTimeline<A>,
  options?: ResolveRangeOptions | null,
): ResolvedRange | RangeError;
export interface ExportRange { start: number; end: number; }
export interface ExportFramePlan<A extends TimelineAsset = TimelineAsset> {
  timelineFrame: number; slot: TimelineSlot<A>; asset: A | null; missing: boolean;
}
/** 要求 timeline 非空且 range 来自有效 `resolveRange`（或等价合法区间）；空 timeline 时读取 slot.asset 会抛 TypeError（不返回空数组）。 */
export function buildExportPlan<A extends TimelineAsset>(
  timeline: SequenceTimeline<A>, range: ExportRange,
): ExportFramePlan<A>[];
export interface TimelineSummary { sourceFrames: number; missingFrames: number; images: number; totalFrames: number; }
export function summarize<A extends TimelineAsset>(sequence: unknown, timeline: SequenceTimeline<A>): TimelineSummary;
export function escapeConcatPath(filePath: string): string;
export function formatFrame(n: number): string;
```

新增 3 份 + 既有 13 份合计：**16 个 shared JS / 16 份 `.d.ts` / 105 个具名值导出**（原型实测；既有 13 份已核对与 `Object.keys(require(shared/x.js))` 完全一致）。

### 4.3 类型契约测试（只编译不运行）

- `tests/types/tsconfig.json`：独立配置——`target: ES2022`、`lib: [ES2022]`、`module: ESNext`、`moduleResolution: Bundler`、`strict: true`、`noEmit: true`、`skipLibCheck: false`、`types: []`；`include: ["./shared-contracts.ts", "../../shared/**/*.d.ts"]`。不继承主 `tsconfig.json`，不依赖 DOM/vite 类型。
- `tests/types/shared-contracts.ts`：以实际 `import * as markerCsv from '../../shared/markerCsv.js'` 等值导入（ESNext/Bundler；`noEmit` 只编译不执行，不产生运行时行为）静态引用 3 个新模块，正向使用**全部**新增导出（含 `model.baseOf('A0001.PNG')`、`model.SUPPORTED_EXTENSIONS: string[]`、`namingDetect.baseOf('A0001.png')`、`detected.segmentIndex: number`、`timeline.slotAt(Number.NaN): TimelineSlot<A> | null | undefined`、泛型保留具体 `file.id`/`asset.id`、`resolveRange` 判别联合、`@ts-expect-error` 负向 7 条：帧号传 string、mode 传 `'first'`、`NamingRule` 缺 id/label、`parseFps` 当 number、selection 用 `Set<number>`、`TimelineAsset` 缺 id、`formatFrame` 当 number）。
- 新增 `tests/types/` 不在 `tests/*.test.js` 自动发现范围，不新增单测框架；`scripts/run-unit.mjs`、`.c8rc.json` 不变。
- 该独立 tsc 会检查 `shared/**/*.d.ts` 全量（含既有 13 份），并沿既有 `import type` 拉入 `src-react/types.ts` 与 `src-react/lib/importPlacement.ts`（两者无 DOM 依赖；设计探针已验证 `tsc` exit 0）。`tests/types/*.ts` 不在 `biome.json` 的 includes（仅 `tests/**/*.js`），如实接受：由严格 tsc 校验，不改 `biome.json`；新增 `scripts/check-shared-types.mjs` 在 Biome 范围内，落盘后先 `pnpm exec biome format --write scripts/check-shared-types.mjs`。

### 4.4 一致性检查 `scripts/check-shared-types.mjs`

只读脚本（纯 Node 标准库 + 已安装 `typescript` 的 `tsc` 可执行入口；不新增依赖，不联网，不写文件），默认检查仓库根，支持 `--root <dir>` 仅用于临时副本负向自检。

1. **文件配对**：枚举 `shared/*.js` 与 `shared/*.d.ts`（顶层）；每个 JS 必须有同名 `.d.ts`，不得有孤儿 `.d.ts`；缺失/孤儿逐一列中文原因。
2. **具名值导出对账**：对每个配对读 `.d.ts`，去块注释后按**顶层行首**解析：
   - 允许的值声明：`export [declare] [abstract] [async] (function|const|let|var|class|enum) Name` → 记入声明集合（一行仅允许一个声明）；
   - 允许的类型声明：`export [declare] (interface|type) Name` → 不计入值导出；
   - 其它任何 `export` 写法（`export default`、`export =`、`export *`、`export { ... }`、`export type { ... }`、`namespace` 等）→ **直接失败**（不静默跳过）；
   - **缩进 export**、**一行多个 export**、**一行多声明**（如 `export const A: X, B: Y`；用声明名后的顶层逗号检测，忽略 `<>`/`()`/`[]`/`{}` 内的逗号）、`declare module`/namespace、`export as namespace` → 一律按不支持写法失败；
   - 运行时集合 = `Object.keys(require(shared/Name.js))`（现有 shared 均为纯 UMD/Node 可加载、无 Electron/DOM 副作用）；两端按排序集合完全相等；不一致列出「.d.ts 漏声明/多声明」。即使发现不支持写法，仍继续做运行时 key 对账并同时报告两类错误（不因前一项跳过 key 对比）。
3. **契约文件与 tsconfig 自证**（防止「契约/声明没真正进 tsc 也全绿」）：
   - 断言 `tests/types/shared-contracts.ts` 存在、`tests/types/tsconfig.json` 存在且为合法 JSON；
   - 校验 tsconfig 显式 `strict: true`、`skipLibCheck: false`、`noEmit: true`；`include` 必须含 `./shared-contracts.ts` 与 `../../shared/**/*.d.ts`；未满足则逐条失败（若改用 `extends`/`files` 等，先修订本 ADR/检查器，不静默放宽）；
   - 运行 `tsc -p tests/types/tsconfig.json --listFilesOnly`（退出码必须 0），解析输出路径并断言程序文件集合覆盖：全部 `shared/*.d.ts`（16 份）与 `tests/types/shared-contracts.ts`；缺失逐条列明并失败。删除契约文件、从 include 删契约/收窄 shared、或用 `exclude` 把契约/声明挡在程序外都会被本步拦截（负向已实测）。
4. **严格 tsc 契约**：`spawnSync(process.execPath, [<tsc Bin>, '-p', tests/types/tsconfig.json, '--noEmit'])`；非 0 时输出 tsc 原文并按失败返回。
5. **退出码/输出**：成功一行 `SHARED_TYPES_OK modules=16 declarations=16 valueExports=105 tsc=0 program=ok`；检查失败 `SHARED_TYPES_FAIL ...` + 逐条原因，exit 1；参数错误 exit 2。
6. **为何不用 TS compiler API**：仓库 `typescript@7.0.2` 包根仅导出 `version`（`require('typescript')` 无经典 `createProgram`/`TypeChecker`，见 `node_modules/typescript/package.json` exports），其 `unstable/*` 非稳定 API；因此采用「静态行扫描 + 独立 `tsc` 子进程（`--listFilesOnly` + `--noEmit`）」组合。
7. **边界（如实）**：扫描器只识别顶层行首、单行单声明的显式具名值/类型导出；**已识别为不支持的写法一律失败**（缩进 export、一行多 export、一行多声明、`export default`/重导出、`declare module`/namespace 等）。`--listFilesOnly` 保证全部声明与契约文件确实进入 tsc 程序。运行时 key 对账不验证函数签名/行为；签名由严格 tsc 契约与后续消费测试覆盖。不声称「所有未知语法都能被识别」；新增/特殊声明写法须走评审并可扩充负向用例。

### 4.5 门禁接入

- `package.json` scripts：新增 `"check:shared-types": "node scripts/check-shared-types.mjs"`；把 `"typecheck"` 改为 `"tsc --noEmit && node scripts/check-shared-types.mjs"`。CI `.github/workflows/ci.yml` 的 `typecheck` 步骤已运行 `pnpm typecheck`，**不改 workflow**。
- `.github/CODEOWNERS`：只新增 `/scripts/check-shared-types.mjs` 一条（已有 `/tests/` 覆盖 `tests/types/`，不重复加；**不**把 `package.json` 纳入——因此 CODEOWNERS 只路由检查器/契约/测试，不覆盖 `package.json` 的 typecheck 接线，也不宣称「门禁受完全保护」；当前 CODEOWNERS 仅为所有权/评审路由，不强制审批）。
- `package.json` 的 `version` 保持 `1.4.1`（S1 不是发版，不 bump 版本；避免触发手册/发布文档一致性检查）。

### 4.6 拟新增/修改文件

| 路径 | 动作 | 说明 |
|---|---|---|
| `shared/markerCsv.d.ts`、`shared/model.d.ts`、`shared/namingDetect.d.ts` | 新增 | 仅类型声明 |
| `tests/types/tsconfig.json`、`tests/types/shared-contracts.ts` | 新增 | 类型契约（只编译；含 7 条 `@ts-expect-error` 负向） |
| `scripts/check-shared-types.mjs` | 新增 | 一致性门禁脚本 |
| `package.json` | 修改 | 新增 `check:shared-types`；`typecheck` 追加门禁；version 不变 |
| `.github/CODEOWNERS` | 修改 | 只增 `/scripts/check-shared-types.mjs`（`/tests/` 已覆盖 `tests/types/`） |
| 文档（ADR、台账 T26、状态快照、P4 方案、交接、目录索引/知识库 README） | 修改 | 设计/证据回填 |

**明确不改**：`shared/*.js`、既有 13 个 `.d.ts`、`src-react/**`、`main/**`、`preload`、`tests/*.test.js`、`tsconfig.json`、`biome.json`、`.c8rc.json`、`.github/workflows/ci.yml`、打包/发布脚本、tag/Release。

### 4.7 设计可行性探针（未入库，仅证明设计可落地）

在 gitignored `demo/tools/out/p4s1-probe/` 复制 `shared/` + 所需两个 `src-react` 类型文件并放候选 3 份 `.d.ts`、契约与检查器：

- `tsc -p .../tests/types/tsconfig.json --noEmit` → exit 0（7 条 `@ts-expect-error` 均触发，无 unused 报错）。
- 增强后检查器对探针副本 → `SHARED_TYPES_OK modules=16 declarations=16 valueExports=105 tsc=0 program=ok`（exit 0）；耗时亚秒级（探针实测约 0.3s，含 `--listFilesOnly` 与 `--noEmit` 两次 tsc 调用）。
- **16 个负向临时副本 → 全部 exit 1** 且给出对应中文原因：缺 `.d.ts`、孤儿 `.d.ts`、多声明、漏声明、契约类型错、`export default` 不支持写法、缩进 export、`declare module`、一行多声明、缺契约文件、include 删契约、include 收窄、`exclude` 契约（由 `--listFilesOnly` 覆盖校验拦截）、`exclude` shared（同上）、`skipLibCheck: true`、`strict: false`。
- 这些是**设计原型证据，不是实现/提交证据**；S1 实现后以仓库内真实文件和命令重新取证。

### 4.8 验证与验收（实现后应取得的 D 证据）

| 编号 | 验证 | 通过标准 |
|---|---|---|
| D1 | `node scripts/check-shared-types.mjs` | `SHARED_TYPES_OK modules=16 declarations=16 valueExports=105 tsc=0 program=ok`，exit 0 |
| D2 | 负向自检（`--root` 临时副本，至少 16 项） | 缺声明/孤儿/多声明/漏声明/`export default`/缩进 export/`declare module`/一行多声明/契约类型错/缺契约文件/include 删契约/include 收窄/`exclude` 契约（listFilesOnly）/`exclude` shared（listFilesOnly）/`skipLibCheck:true`/`strict:false` 全部 exit 1 且信息可行动 |
| D3 | `pnpm typecheck`、`pnpm verify` | 均 exit 0；Biome/format/tsc/单测 21/c8/build 通过；构建哈希保持 1.4.1 `index-ClhHrtkQ.js` `76fe8535…` / `index-CDSPAsy6.css` `2b9a0cd6…`（不期望字节变化） |
| D4 | **全量回归（L3 必需）**：合入前本地 `pnpm e2e:full`；附加快速回归 `pnpm e2e:smoke` | `pnpm e2e:full` **22/22 exit 0**（21 个 Electron + t25 静态/手册检查），记录起止时间、`bad=0`、`totalSec` 与日志路径（改前基线约 1171.6s；参考 1.4.1 的 22/22）；`pnpm e2e:smoke` 43/43 exit 0 仅作附加快速回归，**不替代**全量。**L3「发布干跑」不适用**：S1 不改打包/发布脚本、产物、版本号，不建 tag/Release，不是发版；若未来涉及打包/发布变更需另按发布流程，不含在本切片。 |
| D5 | `git diff --check`、相对链接扫描、`t25-verify` 20/20 | 文档链接 0 死链；无 whitespace 错误；T25 历史/发布检查不回归（`t25-verify` 固定比较 `07d0640..v1.4.1^{commit}` 并校验 version 仍为 1.4.1，S1 不改 version，故仍 20/20） |
| D6 | 变更范围核对 | `git diff --name-only` 仅限 4.6 表；`git diff -- shared/*.js src-react main` 为空 |

**验收口径**：D 证据通过 ≠ 已验收。S1 是 L3 类型/门禁改动；实现后由独立评审复核 + 用户确认；台账 T26 在用户确认前不写「已验收」。不涉及用户可见流程变化，不要求用户做界面实机验收（如用户要求可按清单抽查）。

### 4.9 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| 声明与运行时行为不符（签名对但语义错） | TS 调用方被误导 | 以 JS 实际分支为准逐条对照（含空值/错误联合）；契约测试覆盖全部导出 + 负向；行为仍由既有单测/E2E 负责；后续 S2/S3 消费方编译会再校验 |
| 检查器漏检（新写法/换行/注释） | 假安心 | 未支持 `export` 写法直接失败（含缩进/一行多声明/一行多 export/`declare module`）；`--listFilesOnly` 证明全部声明与契约进入 tsc；tsconfig strict/skipLibCheck/include 显式校验；16 项负向自检；CODEOWNERS 路由检查器（不强制审批） |
| 声明/契约没被 tsc 真正加载 | 门禁假绿 | 契约文件存在性 + include 必需项 + `--listFilesOnly` 程序文件覆盖（全部 16 份 d.ts + 契约）+ 严格 `--noEmit`；D2 用 6 类加载破坏负向证明 exit1 |
| 现有 13 份声明在 `skipLibCheck:false` 下暴露错误 | `pnpm typecheck` 变红 | 探针已实测全 16 份 + 相关 src-react 类型文件 tsc 0；若实现时真实仓库有差异，先停下来报告，不擅自修改既有声明 |
| 独立 tsc 拉入 `src-react/types.ts` / `importPlacement.ts` | 与 src-react 耦合、未来可能因 DOM 类型失败 | 仅类型 import；当前两者无 DOM 依赖；配置 `types: []` 已验；失败则显式处理，不静默放宽 `skipLibCheck` |
| 未来 shared 模块依赖 Electron/DOM，无法 `require` | 门禁误失败 | 这是有意的失败闭合：共享纯模块保持可在 Node 加载；若确需例外，先修订 ADR/检查器并经评审，不静默跳过 |
| 接入 `typecheck` 使本地/CI 变慢或受 tsc 版本影响 | 轻微 | 仅额外 2 次 tsc 子进程调用（探针约 0.3s）+ 16 模块 require；无新依赖；`pnpm typecheck` 本已依赖同一 tsc |
| 范围膨胀（顺手改 JS/重构） | 回归风险 | 4.6 明确不改清单；D6 范围核对；任何扩项另立 ADR/确认 |
| 全量 E2E 约 20 分钟/轮 | 时间成本、可能遇环境干扰 | L3 合入前必须本地 `pnpm e2e:full` 22/22 并保留日志；若失败先判断环境/产品并如实记录，不把失败当通过；不并行操作键鼠；smoke 仅作快速附加 |
| CODEOWNERS 只做评审路由、不覆盖 `package.json` 的 typecheck 接线 | 门禁接线缺 owner 保护 | 如实说明；不宣称完全保护；是否把 `package.json` 纳入或强制 Code Owner 审批另行确认（P4-2 可选项） |
| 新增契约/声明文件不在 Biome include | 格式不由 biome 管 | 接受：`tests/types/*.ts` 由严格 tsc 校验；新增 `scripts/check-shared-types.mjs` 在 Biome include，落盘先 `pnpm exec biome format --write` 并过 lint；不擅自改 `biome.json` |

### 4.10 回滚

- 单 commit revert：删除新增 3 个 `.d.ts`、`tests/types/`、`scripts/check-shared-types.mjs`，恢复 `package.json`/`.github/CODEOWNERS` 即可回到 S1 前。无数据迁移/兼容层/发布资产，无 tag 改动。

### 4.11 实施步骤（仅在设计评审 + 用户确认后）

1. 按 4.2–4.5 落盘：3 份 `.d.ts` + `tests/types/*` + `scripts/check-shared-types.mjs` + `package.json`/CODEOWNERS；先 `pnpm exec biome format --write scripts/check-shared-types.mjs`（`tests/types/*.ts` 不在 Biome includes，如实接受）。
2. 运行 D1–D6，**含合入前本地 `pnpm e2e:full` 22/22**（记录起止/bad/totalSec/日志；约 20 分钟，期间不并行其它 E2E/构建/键鼠操作）与 `pnpm e2e:smoke` 43/43 附加；记录命令/输出/构建哈希；确认 `git diff --name-only` 范围。
3. 提交（建议单 commit：`feat(types): 补齐 shared 声明与一致性门禁`）；经临时分支 → PR → `verify` success → 快进 main（受保护 main 流程，沿用 P4-2 工具）。
4. 文档回填 D 证据（台账 T26、状态快照、P4 方案、交接、目录索引）；请用户确认 S1 验收与下一片 S4 是否启动；未确认前不启动 S4，不发版。

## 5. 独立设计评审与修订记录（首轮：需修改后再评审 → 已修订待二轮）

首轮由只读独立评审 `p4s1-design-reviewer` 审阅（未参与实现，先读原文/验收口径；结论：**需修改后再评审**）。已修订项：

| 编号 | 首轮问题 | 修订落点 |
|---|---|---|
| B1 | D4「不强制全量 E2E」与 L3/AGENTS/P4 DoD 冲突；未交代发布干跑 | 4.8 D4 改为 L3 必需 `pnpm e2e:full` 22/22（记录起止/bad/totalSec/日志），smoke 仅附加；明确 L3 发布干跑不适用（不改打包/发布/版本/不 tag/Release，非发版）；4.9/4.11 同步 |
| B2 | 门禁无法自证契约/声明真正进入 tsc；缩进假 export 漏检 | 4.4 第 2 步收紧扫描（缩进/一行多 export/一行多声明/`declare module` 等直接失败；不支持仍继续 key 对账）；第 3 步新增契约文件存在 + tsconfig strict/skipLibCheck/noEmit/include 校验 + `tsc --listFilesOnly` 程序覆盖全部 16 份 d.ts + 契约；D2 增补缺契约/include 删契约/include 收窄/exclude 契约/exclude shared/skipLibCheck:true/strict:false 负向（探针 16/16 exit 1） |
| S1 | 契约未正向使用 `model.baseOf`、`model.SUPPORTED_EXTENSIONS`、`namingDetect.baseOf`；`import type` 措辞不准 | 4.3 改为实际 `import * as` 值导入（noEmit 不执行）并补 3 项正向使用 |
| S2 | `slotAt(NaN)` 返回 undefined；`buildExportPlan` 空时间线抛 TypeError | 4.1 声明/ JSDoc：`slotAt` 加宽为 `TimelineSlot<A> \| null \| undefined`；`buildExportPlan` JSDoc 明确要求非空 timeline 与有效 range，不把 `slot` 伪装可空 |
| S3 | `NamingDetection.mode` 可为 `'run'`，不能直接回传 `detect` | 4.1/4.2 与声明 JSDoc：回传用数字 `detection.segmentIndex`（或 last/secondLast/数字），不要把 `detection.mode` 直接回传 |
| S4 | 扫描边界「失败而非误过」表述绝对；unsupported 时跳过 key 对比 | 4.4 第 2/7 步如实写边界并收紧；unsupported 仍继续运行时 key 对账；不声称识别所有未知语法 |
| S5 | 探针检查器 Biome 格式不过；`tests/types` 不在 Biome includes | 4.3/4.9/4.11：落盘先 `biome format --write scripts/check-shared-types.mjs`；`tests/types/*.ts` 不在 Biome includes 如实接受；不改 `biome.json` |
| S6 | `/tests/` 已覆盖 tests/types；`package.json` 接线无 CODEOWNERS 覆盖 | 4.5/4.6/4.9：CODEOWNERS 只加 `/scripts/check-shared-types.mjs`，不重复 `/tests/`，不纳入 `package.json`，不宣称完全保护；是否纳入或强制审批另行确认 |
| S7 | 「毫秒级」不准；D5 t25 依据需写清 | 4.7 改亚秒级（约 0.3s）；4.8 D5 写 t25 固定比较 `07d0640..v1.4.1^{commit}` + version 1.4.1 |

确认无误项：16 模块 / 105 值导出、3 份声明与 JS 返回形状/错误联合一致；不用 compiler API 的理由成立；独立 tsconfig 拉入 `types.ts`/`importPlacement.ts` 可接受；`--root` 边界可接受；现有 dist-react 哈希一致；文档未提前宣称已实现。

**提交/CI（2026-12-20）**：文档提交 `5483a3a`（`docs: P4-3 S1 ADR-0008 方案与两轮独立设计评审`）经受保护 main 的临时分支 PR #5 校验（`50646131540` success）后快进 main；main push CI `50646247677` success；回填提交 `c5e1b26`（回填上述提交与 CI）PR #6 校验 CI `50646450350` success、main push CI `50646594432` success。

**二轮定向复核（p4s1-design-reviewer，2026-12-20 23:47）**：结论 **【可进入实现】**——B1、B2 闭合，S1–S7 全部闭合，无新阻断项；复核确认基线 `SHARED_TYPES_OK modules=16 declarations=16 valueExports=105 tsc=0 program=ok`（实测 272ms）、16 项负向 `total=16 bad=0`、状态口径未提前宣称实现/验收。**本报告只代表设计评审通过，不代表实现或验收通过；仍须用户确认 S1 实施后才落盘代码**。

**二轮残余建议（非阻断，落地时处理/如实记录）**：
- **S8 tsconfig 自证边界**：`noCheck: true` 或契约里 `@ts-nocheck` 仍可绕过（当前拟提交配置不含这些项）；落地前检查器宜拒绝 `noCheck`/显式放宽 `strict` 家族，扫描契约中 `@ts-nocheck`/`@ts-ignore`，或如实声明边界。
- **S9 扫描器误报**：合法箭头类型函数参数 `export function pair(cb: () => void, x: number): void;` 被 `hasTopLevelCommaAfter` 误判（`=>` 的 `>` 被当闭角）；现有 16 份不触发；落地时跳过 `=>` 并补 arrow-type 正例。
- **S10 D2 覆盖/留档**：补「一行多 export」负向项（D2 变 17 项）；`run-negatives.mjs` 在 gitignored 探针内，落地时在台账记录 D2 复现命令与日志（或把最小负向脚本纳入 tests/scripts 由用户确认范围）。
- **S11 流程措辞**：P4 方案「用户确认后才合入/进入下一片」与 4.11 的「先合入 main、再请用户确认验收」需区分「实施前确认」与「验收确认」；本 ADR 的「用户确认」指 **实施前确认**（4.11 第 3 步合入后，第 4 步再请用户确认验收/下一片）。
- **S12**：`--listFilesOnly` 缺失路径在 Windows 显示反斜杠，仅可读性；落地时可统一为 `/`。

### 5.1 实现与验证（2026-12-21；用户 m09681「确认实施s1」）

- **实现提交**：`f103600` `feat(types): 补齐 shared 声明与一致性门禁`（8 files +594/−1）经受保护 main 流程（PR #8 校验 CI `50649725099` success → 快进 main、自动 merged/删临时分支）；main push CI `50649869847` success（2026-12-20T16:23:40Z→16:24:37Z，即本地 2026-12-21 00:23–00:24）。改动范围与 4.6 一致：新增 `shared/{markerCsv,model,namingDetect}.d.ts`、`tests/types/{tsconfig.json,shared-contracts.ts}`、`scripts/check-shared-types.mjs`；改 `package.json`（`typecheck` 接门禁 + `check:shared-types`）、`.github/CODEOWNERS`（只加检查器脚本）；version 仍 `1.4.1`。
- **文档回填提交**：`46e5a90` `docs(p4-3): 回填 S1 实现与 D 证据`（8 files +70/−45；PR #9 校验 CI `50650399545` success → 快进 main、自动 merged/删临时分支；main push CI `50650536336` success，2026-12-20T16:29:52Z→16:31:20Z）；最终回填 `48b40f9`（PR #10 校验 CI `50650874655`、main push CI `50651020763` success，2026-12-20T16:34:15Z→16:35:22Z）。D5 本轮实测：`git diff --check` 0；64 个 md / 227 个相对链接（去重）/ 0 死链；`t25-verify` 20/20 exit 0。
- **D1**：`node scripts/check-shared-types.mjs` → `SHARED_TYPES_OK modules=16 declarations=16 valueExports=105 tsc=0 program=ok`，exit 0。
- **D2**：`node demo/tools/out/p4s1-negatives.mjs`（gitignored；用 `--root` 在 `out/p4s1-negatives/<case>` 临时副本上运行仓库检查器）→ **23 个负向全部 exit 1 + 1 个正例 `arrow-type-positive` exit 0（valueExports=106）**；`D2_NEGATIVES total=23 bad=0 positiveArrow=pass`。23 项 = 首轮 16 项（缺声明/孤儿/多声明/漏声明/`export default`/缩进 export/`declare module`/一行多声明/契约类型错/缺契约文件/include 删契约/include 收窄/exclude 契约/exclude shared/`skipLibCheck:true`/`strict:false`）+ `multi-export-one-line`、`nocheck-true`、`strictNullChecks-false`、`contract-ts-nocheck`、`dts-ts-ignore`、`extends-tsconfig`、`files-tsconfig`。日志 `demo/tools/out/p4s1-negatives.log`、`demo/tools/out/p4s1-d2-negatives.log`（最后一行 `D2_EXIT=0`）。
- **D3**：`pnpm typecheck` exit 0；`pnpm verify` exit 0（`out/verify-p4-s1.log` 末行 `VERIFY_EXIT=0`；Biome Checked 122 files；`SHARED_TYPES_OK...`；`UNIT_SUMMARY files=21 failed=0`；c8 通过；Vite build 同 1.4.1 哈希：`index-ClhHrtkQ.js` `76FE8535…` 645.77 kB、`index-CDSPAsy6.css` `2B9A0CD6…` 134.10 kB）。`pnpm e2e:smoke` 43/43（附加）：`out/smoke-p4-s1.log`（seconds 13.4，port 6118，shots 12，problems 0）。
- **D4（L3 全量回归）**：合入前本地 `pnpm e2e:full` → **`DONE 2026-12-20T16:21:54.697Z scripts=22 bad=0 totalSec=1170.3`**（START 16:02:24.356Z；22 个 harness 全部 exit 0：21 个 Electron + t25 静态/手册检查；日志 `demo/tools/out/e2e-full-141-s1.log`、`out/e2e-full-summary.log`，`FULL_E2E_EXIT=0`）。L3 发布干跑不适用（未改打包/发布/产物/版本，未 tag/Release，非发版）。
- **D5**：`git diff --check` 0；相对链接扫描（docs + 根 README/AGENTS/CHANGELOG + demo/tools/README；含归档）0 死链；`t25-verify` 20/20 exit 0。
- **D6 范围核对**：相对 1.4.1 基线 `7819582`，实现提交仅 4.6 清单的 8 个文件；未改 `shared/*.js`、既有 13 个 `.d.ts`、`src-react/**`、`main/**`、`tests/*.test.js`、主 `tsconfig.json`、`biome.json`、`.c8rc.json`、`.github/workflows/ci.yml`、打包/发布脚本。
- **S8–S12 落地处理**：S8 拒绝 `noCheck:true`、显式放宽 `strict` 家族、`extends`/`files`/`references`，并扫描 d.ts 与契约中的 `@ts-nocheck`/`@ts-ignore`；S9 跳过 `=>` 并补 arrow-type 正例；S10 D2 增补「一行多 export」等负向（共 23 项，脚本/日志在 gitignored `demo/tools/out/`，台账 T26 留档）；S11 区分实施前确认（m09681）与验收确认（待用户）；S12 `--listFilesOnly` 缺失路径统一 `/`。
- **验收与下一片**：用户 m09985 2026-12-21「s1通过，启动下一片s4」→ ① **S1 已验收（验证人：用户；未逐项实机——L3 类型/门禁改动无用户可见流程）**；② 下一片 S4：用户 m10336 2026-12-21「确认实施 S4」→ 已实现并合入 main（C1 `8c97f00`，PR #15 校验 CI `50659797222`、main push CI `50659931536` success；D1–D7 通过；[ADR-0009](ADR-0009-P4-3-S4-types域拆分与类型桶兼容.md) Accepted）+ 台账 T27；**用户 m10710 2026-12-21「S4 通过，启动 S2」验收（验证人：用户；未逐项实机——L3 纯类型重构）并启动 S2 方案阶段**；用户 m11132 2026-12-21「确认实施 S2」→ S2 已按 [ADR-0010](ADR-0010-P4-3-S2-main-p1按域拆分与兼容桶.md)（Accepted）+ T28 三步实现并合入 main（S2-1 `0aa5b39` → S2-2 `51d925f` → S2-3 `12cddcc`；PR #21/#22/#23 校验 CI `50732816262`/`50735815025`/`50738812450`，main push CI `50732995609`/`50735977082`/`50738978666` success；D1–D8 通过；**已验收（用户 m11611 2026-12-21「S2 通过，启动 S3」；验证人：用户；未逐项实机——L3 纯文件拆分）**）；S4 文档回填 `919852d`（PR #16 校验 CI `50660621219`、main push CI `50660750015` success）；S2 方案 docs 提交 `200c172`（PR #18 校验 CI `50728104019`、main push CI `50728245741` success）；回填 `240b7b7`（PR #19 校验 CI `50728573066`、main push CI `50728746350` success）；S3/S5/S6 仍未启动；S2 docs 回填 `b0167ba`（PR #24 校验 CI `50740169569`、main push CI `50740305582` success；最终回填 `82feaa7`（PR #25 校验 CI `50740678957`、main push CI `50740866011` success）→ `9c19ed4`（PR #26 校验 CI `50741156374`、main push CI `50741340578` success））。 后续进展（2026-12-21）：用户 m12352「确认实施 S3」→ S3 已实现、D1–D8 通过、已验收（用户 m13387 2026-12-21「通过，下一步我们计划是什么」；验证人：用户；未逐项实机——L3 纯结构迁移）（三步 S3-1 `5d48908` → S3-2 `6ee5cc9` → S3-3 `cbf0024`；[ADR-0011](ADR-0011-P4-3-S3-window-api收口到platform适配层.md) Accepted + T29；`window.api` platform 外 138/138→0，9 个 platform 模块 + 第 24 单测 `tests/windowApiBoundary.test.js`）；S5/S6、1a/1d 仍未启动；未 tag/Release。

## 6. 参考

- [P4 体系与知识持续治理方案](../../计划评审-2026-12-20-P4体系与知识持续治理方案.md) §8（P4-3 切片与推荐顺序）
- [架构与代码目录索引](../架构与代码目录索引.md)（shared 目录/类型缺口）
- [状态快照](../../状态快照.md)、[产品改造台账](../../产品改造台账.md) T26 执行卡
- [ADR-0003 质量门禁工具链](ADR-0003-质量门禁工具链.md)、[ADR-0007 P3b 数据契约](ADR-0007-P3b-数据契约遗留清理与可观测性.md)

> **后续进展（2026-12-21）**：用户 m13611 选择「先 S6，再 S5 的 i18n.ts」→ **S6 已验收（用户 m14573 2026-12-22「S6 通过」；验证人：用户；未逐项实机——L3 纯文件归档）；S6-1 已实施、D1–D7 通过**（[ADR-0012](ADR-0012-P4-3-S6-demo-tools归档与遗留目录评估.md) Accepted + 台账 T30；用户 m14129 2026-12-21「确认」；138 候选 + `.tmp-scan/` 14 已 `git mv` 归档、内容零改）；S5-1 已实现（2026-12-22；[ADR-0013](ADR-0013-P4-3-S5-i18n按域拆分与兼容桶.md) Accepted + T31；用户 m15223「确认」；`1f97f67`，D1–D6 通过、已验收（用户 m15830 2026-12-22「S5 通过」；验证人：用户；未逐项实机——L3 纯结构迁移，依据 D1–D6 证据与用户明确确认））；1a/1d 仍未批准；未 tag/Release。
