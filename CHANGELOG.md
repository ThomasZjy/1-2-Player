# 1.4.1（2026-12-20；已发布）

> **状态：已发布（2026-12-20）。** 用户 m07516 2026-12-20「按你的建议和计划进行」批准 v1.4.1 文档更正补丁。用户 m08336 2026-12-20「其他的都通过了」→ U1–U3、U5–U8 通过；用户 m08358 2026-12-20「U4 通过，U9 同意沿用」→ U4 凭 t24 自动证据确认、U9 同意沿用方案 B/30 样本/基线 eabd2be；**U1–U9 全部通过（验证人：用户）**。用户 m08358 按前一条明示流程确认发布。仅修正 1.4.0 手册中 5/68 页残留的候选阶段发布状态文案（DEF-005），同步版本号与发布文档；**不改产品源码、工程格式、导出或旧撤销**；DEF-005 随 v1.4.1 发布关闭。**已发布（2026-12-20）**：annotated tag `v1.4.1`（对象 `60ae2f243efe0a7f5df2ada50a6ce8642c111a97` → commit `5efd10453470afc4517d379c9d638ee1a3479ded`）、[GitHub Release 490077525](https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.4.1)、zip `1-2-Player-1.4.1-win64.zip` 207,999,046 B / SHA256 `32844ebbe388dab7244b62a53a99c2e1a394fce0849c132be54fd34dd27e4a93`；对外最新发布为 1.4.1，上一发布 [1.4.0](docs/更新公告/1.4.0-release-notes.md) 保留不变。

## 变更（仅文档/版本号 + 验收工具）

- **DEF-005 文档状态文案修正（手册 v1.4.1）**：`manual-head.html` / `manual-tail.html` 修正封面、4.1 版本与兼容、21.14、21.15 状态句与末页/页脚：由“1.4.0 候选版 / 尚未打 tag、未上传 Release / 对外最新发布仍为 v1.3.3”改为“1.4.1 文档更正版（功能同 1.4.0）/ 1.4.0 已发布功能 / 发布与下载以 GitHub Releases 页面为准”；重新生成 21 章 / 68 页 HTML+PDF，旧 1.4.0 手册归档 `docs/知识库/archive/`。功能与操作内容不变。
- **版本号**：`package.json` 1.4.0 → 1.4.1；产品源码相对 1.4.0 基线 `07d0640` 零改动（T25 检查断言 `src-react/main/shared/tests/scripts/runtime` 无差异）。
- **验收自动化覆盖（T25）**：新增 `demo/tools/t25-verify.mjs` + `demo/tools/check-manual-status.py`；`demo/tools/acceptance-manifest.json` 增加 T25 target（9 个 U 项；t25/t24/t23/t19/t20 harness 映射）；`node demo/tools/acceptance-run.mjs --target T25` 生成一页 summary + result；**不自动写“已验收”**，仍由用户点选。
- **未改**：不改 v1.4.0 tag 与已发布资产；不重开 T17–T23 与 DEF-001/002/003；不改旧撤销；不启动 P4、验收自动化阶段 2、MMR/代理 spike 或外部工具。

## 验证（开发 D 证据）

- **T25 验收自动化**：`node demo/tools/t25-verify.mjs` → `T25_RESULT {"checks":20,"failed":0,"problems":0,"shots":1,"fatal":false}`（20/20；`check-manual-status.py` 12 项全 PASS）。`node demo/tools/acceptance-run.mjs --target T25` → `auto-pass` exit 0，**自动取证 7 通过 / 0 失败 / 2 需人工（U8 真实包启动+手册、U9 性能预算沿用）**；96 条断言一次映射、未映射 0；摘要 `demo/tools/out/acceptance/T25-20261220-212414/summary.md`（最新干净重跑；早先 `T25-20261220-114634` 亦保留；gitignored；不写「已验收」）。首次 harness 映射错误（0/7/2）与自动项误挂人工清单（1/0/8）已由 `847cdb5`、`3391955` 修正，历史证据保留。
- **质量门禁**：`pnpm verify` exit 0（Biome 121、tsc 0、单测 21 文件 0 失败、c8 过、Vite build 同哈希 `index-ClhHrtkQ.js` 645.77 kB / `index-CDSPAsY6.css` 134.10 kB；`out/verify-141.log`）；`pnpm e2e:smoke` 43/43（`out/smoke-141.log`）；全量 `pnpm e2e:full` **22/22 exit 0**（`DONE 2026-12-20T03:37:44.658Z scripts=22 bad=0 totalSec=1171.6`，`out/e2e-full-summary.log`；t25 为第 22 个加入 registry）。
- **打包干跑与解压真实任务冒烟**：`pack-1-2-Player.ps1 -OutDir demo/tools/out/release-dryrun-141 -SourceTag v1.4.1-candidate -SkipBuild` → exit 0，464 MB；`BUILD_INFO.txt` version 1.4.1 / source_tag v1.4.1-candidate / source_commit `0b93fdfc3e7ef83b22d1027b45d24795ef681699` / manual_pdf `1-2-Player-使用手册-1.4.1.pdf` sha256 `ACEE8ADD…`；launcher sha256 `1D5EC736FB1EAFA3E9250C079E22227C5028E403BCAA652E9BB610C02B79D43E`、app sha256 `EE8DE7FC71549072678B593BF3ECB911BD3EFB638EA21E4408F7D8DA111E1434`；候选占位 zip `demo/tools/out/release-dryrun-141/1-2-Player-1.4.1-candidate-win64.zip` **207,997,452 B**，SHA256 `b437ca27e7d9d2cfec8224c44f9636bb5d4fe08d1f773c50039fce4360420836`（gitignored 占位包，**不是 Release 资产**）；解压后启动真实 `1-2-Player.exe` 冒烟 **13/13 通过**（`out/release-dryrun-141/final/smoke-141-result.json`，端口 9541，2 图，残留进程 0；含包内 1.4.1 手册同 sha 且无旧状态词、`BUILD_INFO`/exe 1.4.1、React 壳、仅审片/剪辑、画笔窗、诊断包）。
- **候选提交与 CI**：`e327275`（v1.4.1 文档更正候选与 T25 验收自动化）→ `0b93fdf`（manifest 指向候选）→ `847cdb5`（修正 T25 断言 harness 映射）→ `3391955`（自动 U 项不再挂人工清单）已推送 origin/main；CI：`0b93fdf` run 50574955917 success、`847cdb5` run 50577043703 success、`3391955` run 50577583115 success（`e327275` 无独立 run，同次 push 只触发 head）。**以上为候选阶段记录（当时未验收/未发布）**；文档回填提交 `7a579d3` 已推送，CI run 50577802230 success；后续回填 `5ebec28` CI 50631364846 success、`819f9c2` CI 50631642025 success；**验收提交 `5efd104`（`docs(release): 记录 1.4.1 用户验收与发布同意`）CI run 50634591968 success**；用户 m08336/m08358 验收 U1–U9 全部通过并同意发布，随后正式发布。
- **独立复核与干净重跑（2026-12-20）**：WorkBuddy 独立重跑 5 harness **96/96 checks、0 failed、42 图**；真实候选包 F8 一次打开画笔窗（上轮 ERR_FAILED 未复现）；异常 A（T25 allowedPaths 漏 `release/README.md`）由 `098bb38` 修复，CI 50629760196 success；异常 B（WorkBuddy 启动环境目录探测回退 → 诊断包 EPERM）经同包正常环境冒烟 13/13 与 t24 诊断 PASS 复核为非候选回归、不登记产品缺陷。修复后干净重跑 `acceptance-run --target T25` → `auto-pass` 7 通过 / 0 失败 / 2 需人工（U8/U9），T25 20 / T24 19 / T23 11 / T19 34 / T20 12、`ACCEPTANCE_EXIT=0`，摘要 `demo/tools/out/acceptance/T25-20261220-212414/summary.md`；回填提交 `5ebec28` CI 50631364846 success。（以上为候选阶段记录；之后用户 m08336/m08358 验收 U1–U9 全部通过并同意发布，见下。）

## 正式发布（2026-12-20）

- **tag/commit**：annotated tag `v1.4.1` 对象 `60ae2f243efe0a7f5df2ada50a6ce8642c111a97` → commit `5efd10453470afc4517d379c9d638ee1a3479ded`（验收提交 `docs(release): 记录 1.4.1 用户验收与发布同意`；已推送 origin/main；CI run **50634591968** success）。
- **正式打包（tag 工作树）**：`pack-1-2-Player.ps1 -SourceTag v1.4.1 -SkipBuild` → exit 0，464 MB（`out/release-141-pack.log`）；BUILD_INFO：built_at `2026-12-20 22:04:05`、version `1.4.1`、source_tag `v1.4.1`、source_commit `5efd104…`、electron `44.7.0`、renderer_bundle `index-ClhHrtkQ.js`、manual_pdf sha256 `ACEE8ADD4403A33A3BC2DDE3D150DD780386E575A9877984F78480DF93A37969`；launcher.exe sha256 `5689B5360D919FE84057CAE1E33EF3AC5137E3B484700348868C7AD7D9D4733A`、electron-app.exe sha256 `EE8DE7FC71549072678B593BF3ECB911BD3EFB638EA21E4408F7D8DA111E1434`；exe FileVersion/ProductVersion `1.4.1`。
- **zip / SHA256**：`release/1-2-Player-1.4.1-win64.zip` **207,999,046 B**（134 entries、badTop 0、forbidden 0），SHA256 `32844ebbe388dab7244b62a53a99c2e1a394fce0849c132be54fd34dd27e4a93`；`release/1-2-Player-1.4.1-win64.zip.sha256` 93 B（文件自 hash `356919cfeac1692c577d07fd931047fd2a1de1c2f8203e8a26ca057055ab5dcf`）；旧 1.4.0 zip/sha 已移入 `release/archive/`。
- **GitHub Release**：id **490077525**，https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.4.1 ，name `1-2-Player 1.4.1 — 文档更正版（修复手册状态文案，DEF-005）`，published_at `2026-12-20T14:05:37Z`，draft=false、prerelease=false；资产 `1-2-Player-1.4.1-win64.zip` id `910949230`（digest `sha256:32844ebe…4a93`）与 `.sha256` id `910952041`（93 B，digest `sha256:356919cf…5dcf`），state 均 uploaded，服务器 digest 与本地一致。Release body 已用最终 release notes PATCH 并核对：`body_length=12110`、`body_matches_final_notes=True`、资产 digest 未变。
- **终包解压真实任务冒烟**：zip 解压到 `out/release-dryrun-141/unzip-release/1-2-Player/`，启动真实 launcher（端口 9542）→ **13/13 通过**（`SMOKE_141_RESULT {"ok":true,"checks":13,"failed":0,"fatal":false,"shots":2}`、`SMOKE_EXIT=0`、残留进程 0）；证据 `out/release-dryrun-141/final-release/smoke-141-result.json`（started `2026-12-20T14:05:12.193Z`→`14:05:19.814Z`；exeSha256 `5689b536…4733a`；2 图）；覆盖包内 1.4.1 手册同 sha/68 页无旧状态词、BUILD_INFO 1.4.1/v1.4.1/5efd104、React 壳、仅审片/剪辑、bridge、画笔窗开/渲染/关、诊断包生成与脱敏/无媒体。
- **发布回填提交与 CI**：`b9d4795`（`docs(release): 回填 1.4.1 正式发布记录与产物`，12 docs）已推送 origin/main，CI run **50635603030** success（2026-12-20T14:10:33Z→14:11:47Z）；Release body 最终版 PATCH 已核对。
- **边界**：不改 v1.4.0 tag/资产/正文；不创建其它 tag/Release；未启动 P4/阶段2/MMR/代理/外部工具；未重开 T17–T23/DEF-001–003；未改旧撤销；DEF-005 已随 1.4.1 用户验收关闭。

# 1.4.0（2026-12-20）

> 内部候选：用户 m01777/m01814 明确“不再对外发小版本，全部架构计划完成后统一发布 1.4.0”，因此本条目只记录内部小版本验证，不创建公开 tag 或 GitHub Release，对外最新发布仍为 v1.3.3。本条目含两项 L2：T17 唯一独立置顶画笔窗（用户 m01529/m01541/m01623 确认方向；执行卡见 `docs/产品改造台账.md`《T17 执行卡》）与 T19 画笔一键清除 + 局部橡皮擦（用户 m03222 提出、m03375 明确旧撤销逻辑不改与两清空都要、m03406 确认最终范围；执行卡见同文件《T19 执行卡》）。T19 不改权限/能力矩阵、时间线结构、视频合成、导出或工程格式。同批含 **P2a 权限入口试点**（L3 架构；用户 m00310「确认」启动；执行卡见同文件《T20 执行卡》，决策与遗留见 `docs/知识库/架构决策/ADR-0004-P2a-能力命令入口与分域迁移.md`）：统一命令入口并按能力矩阵收口全部写 Project 路径；不改界面布局、工程格式或旧撤销语义，不做 P2b/P3。开发自测通过；已由用户 m01503 于 2026-12-18 实机验收通过（“P2a/T20 通过”；验证人：用户）。 同批含 **P2b 编排抽取与平台适配**（T21，L3 架构；用户 m01761 2026-12-18「确认 T21；暂时不考虑workbuuudy了」确认启动；执行卡见同文件《T21 执行卡》，决策与遗留见 `docs/知识库/架构决策/ADR-0005-P2b-编排抽取与平台适配.md`）：只做边界整理，不改行为/UI/文案/快捷键/旧撤销/schema；App 内 `window.api` 74→13、`window.localStorage` 44→0；导入/摆放编排抽到 `useImportPlacement` + `shared/importRules.js`，App 直连收口到 `platform/` 薄适配。开发自测 D 通过；已由用户 m02327 于 2026-12-18 实机验收通过（“通过，继续”；验证人：用户）→ 已验收。 同批含 **P3a 统一渲染计划与消费方迁移**（T22，L3 架构；用户 m02433 2026-12-18「确认 T22」确认启动；执行卡见同文件《T22 执行卡》，决策与遗留见 `docs/知识库/架构决策/ADR-0006-P3a-渲染计划与消费方迁移.md`）：把「某帧画什么/哪些层/裁剪/多画面/直通导出条件」提炼为纯函数渲染计划与直通计划，compositor/exporter 按计划执行、共享几何与比较 helper 单一实现；不改 schema、UI、旧撤销或导出结果（65 场景像素字节全等）。开发自测 D 通过；**用户 m03425 2026-12-19「懒得测了，直接通过」→ 已验收（验证人：用户；未逐项实机操作）**；同批含 **P3b 数据契约 v2、legacy 清理与可观测性**（T23，L3 架构；用户 m03534 2026-12-19「确认t23」确认启动；执行卡见同文件《T23 执行卡》，决策与遗留见 `docs/知识库/架构决策/ADR-0007-P3b-数据契约遗留清理与可观测性.md`）：`Project.schemaVersion:2` + `migrateProject`/`projectFormat` 迁移与严格校验；删除旧 queue/version 与 effects 角色/死 UI；派生缓存只读探测与 TGA/TIF 代理补建；诊断包递归脱敏；性能基准/预算门禁（预算方案 B 已由用户 m05404 确认）。开发自测 D 通过；用户在 WorkBuddy 自动取证、复测与自测「刚刚试了一下画笔能正常打开」后于 2026-12-19「凭证据 + 我的复测直接通过」→ **已验收（验证人：用户；未逐项实机操作；未取得独立实现复审二次签字）**；预算方案 B（启动 20% + 30 样本，预览/4K 保持 10%）已确认，新基线 `eabd2be` + 归档报告 + 门禁三连 PASS；提交 `592a96c`/`eabd2be`；P4/MMR/代理 spike 未启动；验收自动化阶段1（工具，非产品行为）已按用户 m05864 2026-12-19 选①实现并自检通过（归档 9/0/3、隔离复跑 9/0/3；阶段2未批准未实施；见 `docs/计划评审-2026-12-19-验收自动化与证据流程.md` §7；提交 `821893c` 已推送 origin/main，CI run 50451786918 success；回填 `df678d9` CI run 50452050047 success）；当时未 tag/Release（2026-12-20 已随 1.4.0 统一发布，见下方「1.4.0 正式发布记录」）。

> **发布状态**：1.4.0 已于 2026-12-20 发布（annotated tag `v1.4.0` → commit `5fd83a8`；[GitHub Release 489362770](https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.4.0)；`release/1-2-Player-1.4.0-win64.zip` 207,995,010 B，SHA256 `b0267c1257ae3685a53b7b6e0cb26cacd6aa4db056b156d0119594c6242d0645`）。不创建 v1.3.4 tag/Release；1.4.0 现为上一发布（由 1.4.1 文档更正版替代；[1.4.0 release notes](docs/更新公告/1.4.0-release-notes.md) 保留为历史）。

> **发布同意与记录更正（2026-12-20）**：用户 m07037 对「对 1.4.0 候选的实机验收与明确发布同意」回复「同意」→ 仅记为同意发布；**未逐项实机验收（U 验收待补）**。2026-12-20 用户 m07394 指出发布前未让其实际操作为验收；按 AGENTS.md「已验收只用于用户实际逐项点过并确认」，已将原「已验收」记录更正为「同意发布、未逐项实机验收」。正式发布记录见下方「1.4.0 正式发布记录」、release notes 与台账。

## 1.4.0 收口新增 / 面向用户的最终变化

- **审片只读边界与统一命令入口（T20）**：审片（review）不改时间线结构、裁剪、嵌套、PSD 写层或素材库入轨；审片可播放/逐帧/范围/视口/对比/标注/段间转场编辑/按 `media.stage` 仅存素材库；剪辑拥有完整编辑能力。所有写 Project 操作经由 `executeCommand`/Result（91 条命令），失败返回原因并保留未提交数据；与前端 `shared/commands.js` 一致。旧 action 名与参数保持兼容。
- **编排抽取与平台适配（T21）**：`src-react/platform/` 薄适配、导入摆放 hook 与共享规则；App 直连 `window.api` 74→13，localStorage 直用 44→0；用户可见流程与旧撤销语义不变。
- **统一渲染计划（T22）**：`shared/renderPlan.js` 纯函数统一预览/导出/审片/对比的渲染与直通决策，compositor/exporter 消费计划；65 场景 RGBA 与旧实现逐字节全等（SHA-256 一致），不改像素结果。
- **数据契约 v2 与旧工程自动升级（T23）**：`Project.schemaVersion:2`、`migrateProject`（幂等、不改输入）；1.2.5 / 1.3.0 旧工程可打开→编辑→另存→重开，提示升级与未找到的素材；旧 `version/playQueue/queueEnabled` 与旧 effects 角色/浮层等已清理；过新或损坏的工程文件被拒绝打开且当前工程保持不变。
- **会话保护与诊断（T23）**：旧 v1 会话自动迁移后继续撤销/重做与自动保存；来自更新版本或损坏的会话不会静默覆盖，先中文提示「上次会话来自更新版本／已损坏，未恢复（原文件已保留）」，只有显式「忽略并继续（覆盖旧会话）」或「丢弃旧会话」才写/删。设置 → 工程/关于 → 反馈与诊断 →「生成诊断包」（或 Ctrl+Shift+D）生成仅本地的 zip：路径/用户名递归脱敏但保留素材文件名等工程元数据，不含媒体文件，不上传。带回退代理的旧工程 TGA/TIF 重开可正常补建并起播（派生缓存只读探测；唯一新 IPC `p1:restoreImageProxies`）。
- **性能预算门禁（T23 收口）**：`shared/perfGate.js` 环境指纹/脚本与夹具哈希/基线 sha256/祖先/干净树/构建哈希不符即不可比；绝对预算 + 相对回退上限双约束；用户确认方案 B：启动 20%、预览/4K 10%，启动样本 30；基线 `eabd2be`（归档报告 + 两次只读复跑三连 PASS）。仅内部工程门禁，不改变用户流程。
- **画笔（T17/T19 已验收，纳入 1.4.0）**：唯一独立置顶画笔工具箱窗口（F8/画笔按钮开关，不再有应用内浮动面板与「独立」按钮）；「清空全部标注」「清空当前帧」与局部橡皮擦（固定 24 屏幕 px、矢量遮罩、不改原笔画 points/id）；旧「撤销上一笔」/主窗撤销语义不变。

> 下面保留内部 1.3.4 候选期的详细变更与证据（供追溯，历史口径写明「内部候选 / 未对外发布」；1.4.0 候选继承其全部已验收改动）。

## 变更

- **T17 唯一独立置顶画笔窗（DEF-001/DEF-003 的根治方向）**：删除 `src-react/components/BrushToolbox.tsx` 与旧 `.brush-toolbox/.brush-head/.brush-title/.brush-toggle` 等应用内浮层样式、`brushDetached`/`onDetach` 分支与旧 `p12.brushToolbox` 状态；只保留 `?brush=1` 的 `BrushToolboxWindow`。审片与剪辑的「画笔」按钮、主窗 F8 都调用 `p1:brushToggle`：关→开只出现独立系统窗，主窗不再显示应用内浮动工具箱或「独立」按钮；关闭窗口/标题「关闭」/「退出画笔」/画笔窗聚焦按 F8 都退出本次绘制并保留标注。
- **主进程唯一状态机与生命周期**：`main/main.js` 以 `want/phase/win/gen` + 串行队列管理画笔窗；`p1:brushToggle`/`p1:brushClose` 在 IPC 到达时立即翻转/记录 `want`，opening 期间再次点击/关闭会取消尚未完成的加载，不会先闪开再关。只有加载成功才广播 `active`；加载完成后仅在主窗未销毁、未最小化且可见时 show/focus，否则保持隐藏，主窗恢复时再显示（仍置顶、不抢焦点）。失败返回 `{ok:false, code, message}` 并回滚状态且不点亮 overlay（主窗 toast「画笔工具箱未能打开：…；可重试」）。旧窗迟到 closed 由 win/gen 守卫，不会清掉新窗或留下重复窗；常规最小化/隐藏时画笔窗隐藏、恢复时显示；主窗关闭或应用退出先销毁画笔窗，无孤窗。
- **位置/大小记忆与可拖出主窗**：窗口标题改为「画笔工具箱」；新增 `main/brushBounds.js` 纯函数（`fitBrushBounds`/`defaultBrushBounds`）把位置尺寸写入 `userData/brush-window.json`（move/resize 300ms 防抖 + 关闭落盘），损坏/负坐标/离屏自动夹回可见工作区，首次默认优先贴主窗右侧 12px（宽屏且主窗未最大化时不挡画面；主窗最大化/全屏或空间不足时改贴工作区右侧，可能覆盖主窗右缘，但始终完整可见）；保留 DEF-003 的可见标题区拖动（可移出主窗/换屏）。主窗 F8、画笔窗聚焦 F8/Ctrl+Z、标题关闭/退出画笔/撤销按钮、洋葱/粗细/不透明/持续等同步继续可用，修复了洋葱开关与洋葱帧数命令互相覆盖的问题。
- **反馈状态**：DEF-002 已由用户 m00754 验收关闭。**DEF-001、DEF-003 经用户 m03222 于 2026-12-18 实机复验 T17 U1–U6 全部通过，确认可关闭；已记录为已验收/关闭（验证人：用户）。** 独立复核 t17-reviewer-2（不共享上下文、只读）完成：无 P0/P1；3 个中等已修并回归。未取得 reviewer 对修正的二次复审签字。
- **非目标**：不启动 P1 质量门禁（须另行用户确认）；不改 Crop/Montage/PaintWindow/Transcoder、不新增停靠/云同步；不创建新 tag/Release。
- **T19 画笔一键清除 + 局部橡皮擦（L2；用户 m03406 确认）**：画笔窗底部改为 2×2 四按钮「撤销上一笔」「清空全部标注」「清空当前帧」「退出画笔」；「清空全部标注」沿用既有全部清空，一次清空所有帧/前景+背景全部 `project.annotations`；「清空当前帧」按 `frameNow` 只清此刻可见的全部画笔标注（含背景常显与 `frame <= frameNow < frame+duration` 的跨帧持续前景笔，不可见帧的笔保留）；两者均不弹确认、各记一条既有历史，可用主窗既有撤销/重做整体恢复。工具区新增第 6 个工具「橡皮擦」：24 屏幕 px（按 zoom 换算）拖动轨迹只擦当前层当前帧可见标注的一段，原笔画其余段保留；`BrushTool` 增加 `eraser`；`Annotation.erasures?: AnnotationErasure[]` 为可选矢量遮罩（旧工程兼容，归一化夹紧 ≤200 段）；`eraseAnnotations(frame,layer,points,width)` 单次 `mutate('橡皮擦标注')` 仅对当前层当前帧可见且包围盒近邻的标注追加 mask，不改原 points/id、不新建 Annotation；`compositor.drawAnnotations` 对含 erasures 的标注在隔离 scratch canvas 画原笔→`destination-out` 挖空→按原 alpha 合成，不改视频，预览/洋葱/导出共用。
- **T19 旧撤销语义不变**：`undoAnnotationAtFrame`、主窗撤销、画笔窗「撤销上一笔」/聚焦 Ctrl+Z 保持原样；不声称画笔窗 Ctrl+Z 可恢复擦除，清空/擦除的恢复走主窗既有历史撤销/重做。
- **T19 已知限制 / 非目标**：橡皮擦直径固定 24 屏幕 px，无大小滑块；局部擦是矢量遮罩而非栅格涂抹；包围盒预筛对极端交叉/外扩箭头边界可能不完美；两个清空按钮不弹确认。T19 未启动 P2a，不改权限/能力矩阵、时间线结构、旧撤销逻辑或工程格式。
- **P2a 权限入口试点（T20 · L3 架构；用户 m00310 确认启动）**：新增唯一命令目录 `shared/commands.js`（UMD/CJS，91 条命令：project 2 / media 6 / timeline 28 / effect 23 / review 4 / view 14 / export 1 / annotation 11 / history 2；同名 `shared/commands.d.ts` 供 strict TS）与 `src-react/lib/commands.ts` 类型；`useEditorStore.executeCommand(command)` 统一读取当前 `editorMode`、按 `shared/capabilities.js` 同一能力表授权、校验入参并执行，返回 `{ok:true,value}` 或 `{ok:false,reason:'forbidden'|'invalid'|'failed',capability?,message}`；失败写入内存 `commandError:{seq,message}`，由 `App.tsx` 既有 toast 提示中文原因（动作名 + 所需能力 + 切模式下一步），同一失败只提示一次，`confirmPlacement` 等更具体文案不被通用提示覆盖。
- **P2a 权限收口与审片边界**：`editorStore.mutate` 旧的中文 label 子串门禁（`STRUCTURE_ACTIONS`/`EFFECT_ACTIONS` 数组与拦截）已移除，全部写 Project 路径改为经命令 facade（含 `addSource`/`updateSource`/视口/多画面/待播序列/直接 push 历史的粘贴/摆放/加片段）；`rawActions` 仅在 store 闭包内，不进入 zustand state 或 `window.__p1Test.store`。审片与 effects 下所有 `timeline.edit`（28 条）与 `effect.edit`（23 条）命令统一拒绝并不写工程/历史、不改变选择/剪贴板/待摆队列；此前因旧门禁漏拦的转场、片段 Crop、多画面集合、批量持续帧等现也被正确拒绝。审片仍可标注/清空/局部橡皮擦（annotation.edit 11）、待播/轨道混音（review.edit 4）、视口/多画面查看（review.edit 14）、导出范围（export 1）、素材库管理与仅入库（project 2 + media 6），以及撤销/重做自己能力范围内的历史条目；未新增或扩大能力值。
- **P2a 兼容、历史与多步失败**：旧 action 名与参数保持，失败时返回值按旧约定兜底（`addClip`/`nestClips`/`createMontageCollection` → `null`，`removeSource`/`removeTrack`/`dissolveNestedSequence` → `false`，`cleanupUnusedSources` → `0`，`addAnnotation`/`addMarker` → `''`，`placeImportedSources` 仍返回 `PlacementOutcome`，其余 `undefined`）；`HistoryEntry` 增加仅运行时的可选 `capability`，`mutate` 与 4 处直接 push 历史都写入当前命令能力，`undo/redo` 按被撤销/重做条目的 capability 授权并原样带到新历史条目，无 capability 的条目直接拒绝不 fallback；旧撤销语义与 `undoAnnotationAtFrame` 不改。`addSource` 改为画布中立（不再因首素材改工程名/帧率/尺寸），首素材跟随画布仅由非 library 的 `timeline.placeImportedSources` 负责；视频/FBX/单图旧直通导入统一走 `placeImportedSources`。分离音频/替换片段素材/导入音频等多步写入在等待期间模式切换等导致子步骤被拒时回滚标记与新素材并报错，不误报成功。
- **P2a 非目标 / 已知限制**：不改 `Project`/`Annotation` 持久化 schema，不换 Zustand、不引入 DI/Redux；不做 P2b/P3；不改界面布局/不新增界面、不改旧撤销逻辑、不做文件保存/导出 IPC/画笔窗 IPC；`updateSource` 仍为泛 `Partial<Source>` 直接 set 且不入历史，审片按 `media.stage` 可重命名/源对齐/移除未用/清理；`resetProject`/`setProject` 仍属 `media.stage`（审片可新建/清空工程）；视口/多画面原不入撤销、轨道高度仍走 mutate 入历史；`window.__p1Test.store` 仍暴露 `setState`（既有测试钩子）；详见 ADR-0004「已知遗留」。
- **P2b 编排抽取与平台适配（T21 · L3 架构；用户 m01761 确认启动）**：新增 `src-react/platform/{files,settings,window,maya,transcode,storage}.ts` 薄适配（无状态、不 notify、不做业务、不吞 reject；`files.hasApi()` 可用性探针；缺 `window.api` 保持等价 no-op/undefined，链式调用点保留 `?.then/?.catch` 可选链；`WindowStateInfo` 在 `platform/window.ts` 本地定义，不改 `vite-env.d.ts`；storage 同步包装保留原始字符串/异常语义）。App 的 `window.api` 从 74 处降至 **13 处**（仅余 12 个事件 `.on` 订阅 + 1 个事件 effect 守卫），`window.localStorage` 从 44 处降至 **0**；`bootMark`/Maya scrub 日志也走 window 适配器。导入/摆放编排（L1355–1738）与 `scan`/`pendingQueue`/`importIntentRef`/`busyText`/`dragging` 机械搬入 `src-react/hooks/useImportPlacement.ts`（472 行；注入 `notify`/`restoreEditLayout`/`workspace`/`setShowTimeline`/`singleImageHold` 与共享 refs；`__p1Test` 的 `queueSources`/`openImport`/`importFbx`/`importVideo` 行为与调用时机不变；`confirmPlacement` 仍取最新待摆队列，失败保留队列与具体 toast 去重、`refreshImageSource` 800ms 行为保持）。新增 `shared/importRules.js`(+`.d.ts`) 导出扩展名/`isXPath`/`classifyDroppedPaths`（按原顺序/重复项，PSD 同时入 `psds` 与 `images`，保留旧缺陷不修）/`placementDialogDefaults`（镜像 App 4 参数；审片默认 library 仍由 `ImportDialog.tsx:82` `reviewOnly` 保持，未改 ImportDialog）。
- **P2b 边界与不变项**：不改 `Project`/`Annotation` schema、不换 Zustand、不引入 DI/依赖/测试框架；不改 UI 布局、按钮、文案、快捷键或旧撤销逻辑；`editorStore.ts`/`clipActions.ts`/`MaterialLibrary.tsx`/`Inspector.tsx`/`ImportDialog.tsx`/`types.ts`/`main/*`/preload 均未改；不修旧 bug（拖入 PSD 归类、`importPsdLayers` 未检结果、`refreshImageSource` timer 无清理、`updateSource` 泛 Partial）；不做 P3a/P3b/P4；不发小版本 tag/Release。App 行数 2371→1992。
- **P2b 已知遗留**：`lib/clipActions.ts` 的 `loadAudioFromPath` 与 `lib/fbx.ts` 的 `parseFbx` 仍内部直连 `window.api!`（hook 入口 `hasApi()` 守卫保证无 API 时不触达，不在无 API 收口内）；其他文件约 199 处 `window.api`（exporter、SettingsDialog、TranscoderWindow、ExportDialog 等）不在本轮退出计数，留待后续阶段；无 preload 的真实浏览器自动化验证未纳入本轮（仅静态断言与设计保证，需 U 与后续补充）；详见 ADR-0005。
- **P3a 渲染计划与消费方迁移（T22 · L3 架构；用户 m02433 确认启动）**：新增 `shared/renderPlan.js`（UMD/CJS 纯函数，无 DOM/Canvas 状态；同名 `.d.ts`），统一导出 `cropSize`、`activeClips`、`montageBoxes`、`splitRect`、`centroid`、`pointInPolygon`、`buildComparePlan`、`buildRenderPlan(project, frame, options?)`、`buildDirectVideoPlan(project, startFrame, endFrame, options, runtime?)`；`timeline.ts`/`montage.ts`/`viewerCompare.ts` 从 shared 再导出、原实现删除，无第二份实现。`buildRenderPlan` 按当前 `project` 上下文与 `context: 'root'|'sequence'` 产出 `{version,purpose,frame,context,canvas,crop,mode,layers,decorations,annotations}`：mode 分派保持旧语义（normal / montage-new / montage-legacy-grid / montage-legacy-radial / sequence-montage / sequence）；layer 带 `clipId/trackId`、可选 `box`/`mask`/`pip`/`transition(previousClipId)`/`passBoxToFbx`/`audioPercent`/`subplan`；`audioPercent` 在计划阶段按旧 `trackAudioPercent` 计算（含 solo/muted/音量/fade，sequence.montage 用合成项目上下文），执行器不再自行算音量。
- **P3a 执行与直通**：`compositor.renderFull` 保留 prepare/上次帧/pending 视频检测/背景透明/暂停清理/captureLastFrame/drawAnnotations，旧 montage/normal 大分支改为 `buildRenderPlan` + 执行（drawSequence 吃 subplan；逐字保留 legacy radial/grid、montage-new、transition、pip 的绘制顺序/取整/边框投影/裁剪/混合/音频路由）；`drawPreview` 的 compare 与 `buildComparePlan` 不变。`exporter.ts` 的直通判定改消费 `buildDirectVideoPlan`（`runtime.disableDirect` 取代读 `window.__PT_DISABLE_DIRECT`；条件/返回字段逐字保持）；WebCodecs/逐帧导出路径不变。**不变项**：不改 `Project`/`Annotation` schema、不换 Zustand、不加依赖/DI、不改 UI 文案/快捷键/旧撤销、不改导出编码参数，不做 P3b/P4；新增 `demo/tools/t23-verify.mjs`（默认端口 9496，`demo/tools/e2e-registry.json` → 20 harness）覆盖真实预览/PNG/直通 MOV/审片边界。

- **P3b 数据契约 v2 与迁移（T23 · L3 架构；用户 m03534「确认t23」确认启动）**：`Project` 改 `schemaVersion:2`、删旧 `version/playQueue/queueEnabled`；新增 `shared/projectMigration.js`(+`.d.ts`)（`PROJECT_SCHEMA_VERSION=2`、`projectSchemaVersion`、`migrateProject`：深拷贝、不改输入、幂等、所有版本无条件剥旧三字段、未知字段保真、过新/损坏带 `code` 中文错误）；新增 `main/projectFormat.js`：`.ptproj` 信封 `{format,formatVersion:1,schemaVersion:2,savedAt,project}`、`parseProjectFileText` 校验矩阵（空/截断/非 JSON/BOM/根或 project 非对象/format/formatVersion/schemaVersion 各非法/根与 project 不一致/过新/fromVersion 缺省）、旧 v1 自动迁移并返回 `migrated`、session 信封与 `prepareSessionProject`/`parseSessionData`、`proxyPath/thumbPath/waveformPath` 等运行态路径剥离与重水合、`probeCachedDerived` 只读探测（`cache.candidateRoots()` 不 mkdir）；`normalizeProject` 首步迁移；1.2.5/1.3.0 脱敏 fixtures 打开→改→存→重开往返。旧队列整体删除：`buildReviewPlan(project)` 单参只认 `reviewSequence`，store/Viewer/App/ExportDialog/exporter 同步、不再读写 `p12.playQueue`/`p12.queueEnabled`（不主动删旧 localStorage）；`app:saveProject` 直走 `projectStore.save`。
- **P3b 会话拒绝状态机与代理补建**：`loadSession` 区分 `empty`/成功/`rejected`（too-new/invalid/unknown），被拒时不置 `sessionActive`、App 抑制 autosave 并中文提示「上次会话来自更新版本/已损坏，未恢复（原文件已保留）」，仅显式「忽略并继续（覆盖旧会话）」或「丢弃旧会话」后才写/删；`.catch` 同走 rejected(unknown)。新增唯一 IPC `p1:restoreImageProxies(project)`（preload/`vite-env.d.ts`/`platform/files.ts`/main handler）：工程成功应用（`setProject` 后 `commandError.seq` 未变）才由 App 触发缺代理的 TGA/TIF 序列补建（open/load 不提前启动）；`proxy.generate` 对未注册 sequence 自造同形 update；`proxy:error` 记 `proxyFailures`，播放守卫不再挂起 pendingPlay 并中文提示，成功/重开清除失败态。
- **P3b legacy 清理与诊断包**：`EditorMode='review'|'edit'`，删 `CAPABILITIES.effects` 与旧 `effects` role（旧值归 edit）、`Inspector` 的 `.effect-strip`/死选择器与 dead exports（`canEditStructure`/`modeLabel`/`modeHint`）、`orbit.css` 死样式、`p2-mode-test.mjs`、renderPlan 死断言；保留 EffectsPanel/抠像与 `effect.edit`。新增 `shared/diagnostics.js`(+`.d.ts`)：`sanitize/sanitizeDeep/sanitizeLogText` 覆盖含空格、正/反斜杠盘符、POSIX、UNC、JSON 转义（不误伤相对路径/时间戳/URL），manifest/settings/logs/project.json 全量脱敏；`manifest.privacy{localOnly:true,uploaded:false,includesMedia:false}`、`app.projectSchemaVersion:2`；README 如实说明不含素材/不上传/素材文件名与会保留的元数据；Ctrl+Shift+D 与设置页共用摘要/文案；无网络/上传。
- **P3b 性能基准与门禁**：新增 `shared/perfGate.js`(+`.d.ts`)（`evaluatePerfGate`/`stableStringify`；环境指纹、脚本/夹具哈希、基线 sha256、祖先、dirty、buildHash 任一不匹配 → `incomparable` 不比较数值；绝对预算 + 相对基线回退上限双约束（全局 10%，逐指标 `maxRegressionRatio` 可覆盖；用户 m05404 2026-12-19 选方案 B：启动类 20%）；`p50`/`p95` 按指标指定）；`demo/tools/p3b-bench.mjs`（真实 Electron+CDP、独立临时 userData、仅自身 PID 清理；启动 1 预热+30 冷启 gate 用 p50（用户 m05404 方案 B）；1080p 四轨预览与 4K 单帧抠像 2 预热+30 采样，分 `*SubmitMs`（提交）与 `*PresentedMs`（两次 rAF 栅栏）口径，gate 用 presented p95；`normalizeProjectMs` 1000 次与内存只报告；`--write-baseline` 须干净工作区、`--gate` 严格只读、exit 2 并打印 `P3B_BENCH_BLOCK_RELEASE`）；`demo/tools/fixtures/p3b-perf-budget.json`（`approval: user-confirmed-2026-12-19`，用户 m05404 选方案 B；历史草案值为 `proposed-pending-user-confirmation`）、`p3b-perf-baseline.json`（30 样本新基线 `eabd2be`，base `592a96c`；历史 pre-P3b 基线 `7b1d137`）、`p3b-bench-report-1.4.0.json` 与 [`docs/质量/性能基准-1.4.0.md`](docs/质量/性能基准-1.4.0.md)。
- **P3b 非目标 / 已知限制**：不做 P4、MMR/代理 spike（另立 T）；不改 P3a 渲染决策/parity 期望、不改旧撤销语义、不改导出/FFmpeg 行为、不新增依赖/测试框架/上传/遥测、不重开 T17–T22/DEF-001–003；不清理 `Montage.preset/slots/boxes`、`Annotation.erasures?`、`pngNaming='legacy'`、`formatVersion:1`、旧 session 信封读取兼容、旧 workspace 值读取兼容、`__p1Test.store`；不承诺完整 4K/大序列支持；启动基准样本已按方案 B 增至 n=30；预算经用户 m05404 2026-12-19 确认（`approval:user-confirmed-2026-12-19`），绝对阈值仍为本机护栏。

## 验证（开发自测 D，内部 1.3.4 构建）

- 构建：`tsc --noEmit` 0 错，`vite build` 成功（入口 `index-Dg50C7PS.js` 613,753 B、CSS `index-C0exFxR6.css` 134,478 B、`BrushToolboxWindow-CT9DiCva.js` 6,433 B；`demo/tools/out/build-134-review.log`）。13 个 node 单测脚本全过（原 12 个 + `tests/brushBounds.test.js` 6 条；含负坐标副屏/NaN/极小工作区/首开工作区回退断言；日志 `demo/tools/out/unit-134r-*.log`）。
- 新增 `demo/tools/t19-verify.mjs` + `t19-win.ps1`（真实 Electron + CDP 指针/键盘注入 + Win32 只读查 topmost/visible；画笔窗标题拖动用 `pointerType:pen`，主画面画线/按钮用默认 mouse pointer，不注入 OS 鼠标；独立 userData）：**34/34 checks、failed 0、problems []、21 张 `t19-*.png`**（`demo/tools/out/t19-verify-result.json`、`t19-after-review-pass-result.json`、`t19-pass-result.json`；日志 `t19-after-review2.log`）。覆盖：审片/剪辑唯一入口、无应用内工具箱/旧 API；开窗失败注入 toast 且不高亮→重试成功；工具/颜色/粗细/不透明/持续/洋葱同步；主画面画线写标注且时间线不变、画笔窗 Ctrl+Z、撤销按钮、背景层只撤当前层；关闭后标注保留；重开恢复设置；20 次快速 toggle 在 opening 阶段取消（watcher samples 257、`sawActive:false`、`maxVisible:0`、`maxAny:1`；CDP targets 最终 0，state closed/active false）；opening 期间主窗最小化→窗口对象 1 个但 `visible:false/topmost:true`、主窗 overlay/按钮 active；恢复主窗→画笔窗 visible/topmost 仍 true；标题拖动移出主窗仍置顶可点；改大小+移出主窗关闭重开/重启恢复；离屏/损坏 bounds 夹回；已打开后主窗最小化画笔隐藏、恢复显示；主窗关闭后无画笔目标/无孤窗；重启后恢复位置尺寸与设置；切回审片仍只画笔、无性能/FBX。
- 更新回归（评审修正后最终构建复跑）：`regression-134r` 16 个脚本中 15 个 exit 0；`t8` 首轮异常 `exit 3221225786 (0xC000013A)` 空输出（progress 停在 `window.__t8.combo()`，非断言失败，原因未明）→ **单独重跑 `t8-verify` exit0 277.8s、46/46、failed0、problems[]**（`demo/tools/out/regression-134r-t8-verify-rerun.log`、`t8-verify-result.json`）；`regression-134r-summary.log` 已追加 RERUN/FINAL all16 pass bad=0。计数：t6/t6b/t6c/t7 exit0、problems[]；t8 46/46、t9 23/23、t10 12/12、t11 46/46、t12 39/39、t13 76/76、t14 59/59、t15 43/43、t16 49/49、t17 28/28、t18 9/9、t19 34/34，failed 0、problems 全 []（日志 `demo/tools/out/regression-134r-*.log`）。
- T19 构建/静态：`tsc --noEmit` 0 错，Biome format/lint 通过，`vite build` 成功（入口 `index-CDpRr1V-.js` 616.92 kB、CSS `index-CaLiQjkS.css` 134.54 kB、`BrushToolboxWindow-D8kooeWv.js`）；13 个 node 单测全过，c8 覆盖率门槛通过。
- T19 新增 `demo/tools/t20-verify.mjs`（默认端口 9492，已加入 `demo/tools/e2e-registry.json` → 17 harness）：**T20 12/12 checks、failed 0、problems []、5 张 `t20-*.png`**（画笔窗 6 工具与底部 4 按钮、清空全部、清空当前帧只清此刻可见含背景/跨帧持续笔且其他帧保留、局部擦像素前后对比留其余段、层边界；`demo/tools/out/t20-verify-result.json`）；`t19` 复跑 **34/34** 全过。
- T19 全量回归：`node scripts/run-e2e-full.mjs` **17 harness 全部 exit0**，DONE `2026-12-18T07:01:33.335Z`，scripts=17，bad=0，totalSec=1061.9（`demo/tools/out/e2e-full-summary.log`）。
- 手册（内部候选）：v1.3.4，21 章 / 68 页，`docs/知识库/1-2-Player-使用手册-1.3.4.pdf`（4,736,778 B）与同名 HTML（125,182 B，四段源同源；`manual.css` 修正竖版截图按自然宽居中，避免 304×561 画笔窗图跨页拆分/越界）；T17 新增 21.14 与 `assets/31-brush-window-v134.png`、`32-brush-line-v134.png`；T19 新增 14.6、21.15 与 `assets/33-brush-window-t19-v134.png`（橡皮擦选中+清空按钮）、`34-eraser-partial-gap-v134.png`（局部擦留其余段实拍）；21.12/21.13 标历史；1.3.3 手册已移 archive。
- P2a 构建/静态：`pnpm verify` exit 0（Biome lint/format：Checked 101；`tsc --noEmit` 0 错；`node scripts/run-unit.mjs` UNIT_SUMMARY files=14 failed=0；c8 门槛 lines/stmts 93.83%、branches 78.72%、functions 89.42%，其中 `shared/commands.js` 99.87/92.59/100；`vite build` 成功：入口 `index-DQ6fUMHz.js` 635.43 kB、CSS `index-CaLiQjkS.css` 134.54 kB、`BrushToolboxWindow-DrB4Hn82.js` 6.84 kB、`dist-BK0FL_7B.js` 352.95 kB）。
- P2a 新增单测与 E2E：`tests/commands.test.js` 9 组（目录完整性、91 条命令/各角色矩阵、未知命令、动态历史能力等）全过；`demo/tools/t21-verify.mjs`（默认端口 9494，已加入 `demo/tools/e2e-registry.json` → 18 harness）：**28/28 checks、failed 0、problems []、2 张 `t21-*.png`**（`demo/tools/out/t21-verify-result.json`）。覆盖 store 形状/无 raw 闭包泄漏；审片 51 条（timeline 28 + effect 23）与 effects 28 条拒绝矩阵且拒绝时 project/history/selection/剪贴板/待摆队列不变、`commandError.seq` 逐次递增；允许正例；undo/redo 按条目 capability 动态授权（含审片撤标注/重做、审片撤效果被拒、缺 capability 条目拒绝且不 fallback、空栈幂等）；未知/原型/坏参数 invalid；`addSource` 画布中立；审片仅入库成功、auto 摆放被拒且不写；旧 facade 返回值/中文原因；审片允许 cleanup 并可撤销；空 place/空剪贴板；reset 后首次摆放跟随画布；toast 单次/去重/不重弹；会话持久化不含 capability/commandError/raw 键。
- P2a 全量回归：`node scripts/run-e2e-full.mjs` **18 harness 全部 exit 0**，DONE `2026-12-18T08:40:03.404Z`，scripts=18，bad=0，totalSec=1082.1（`demo/tools/out/e2e-full-summary.log`；t6/t6b/t6c/t7–t21 含 t15 smoke、t16 审片边界、t17/t19/t20 画笔、t21 新增均通过）。
- P2a CI（GitHub Actions，windows-latest）：提交 `fa97f1e`（含 `6234cd6` 实现、`71d352f` 测试、`fa97f1e` docs）推送后 [run 50260170537](https://github.com/ThomasZjy/1-2-Player/actions/runs/50260170537) 结论 **success**（2026-12-18 08:48:45Z–08:49:52Z，约 67s）；verify job 全步骤 success：install frozen、lint、format:check、typecheck、unit tests、coverage gate、build renderer、E2E smoke（真实 Electron + CDP，动态端口）、上传 artifact。
- P2b 构建/静态：`pnpm verify` exit 0（Biome lint Checked 111 files、format Checked 111；`tsc --noEmit` 0 错；`node scripts/run-unit.mjs` `UNIT_SUMMARY files=16 failed=0`；c8 门槛 All files stmts/lines 93.97%、branches 79.13%、functions 90.17%，`shared/importRules.js` 98.64/91.66/100；Vite build 成功：入口 `index-C8OzWfk1.js` 636.87 kB、CSS `index-CaLiQjkS.css` 134.54 kB、`BrushToolboxWindow-C2gOsM-C.js` 6.84 kB、`dist-BK0FL_7B.js` 352.95 kB；`demo/tools/out/p2b-verify.log`）。
- P2b 新增单测与 E2E：`tests/importRules.test.js` 5 test（扩展名表、大小写/隐藏/末尾点/目录含点、拖入归类表含 PSD 双桶与重复项、空/非法输入、`placementDialogDefaults` 矩阵）；`tests/appBoundaries.test.js` 6 test（App `window.api` 恰 13 且仅事件订阅+1 守卫、`localStorage` 归零含 `storedNumber`/`readEditLayoutSnapshot`、无内嵌导入函数声明与 `__p1Test`/Dialog 接线、hook 9 个 `hasApi` 守卫且无直连、platform/shared 导出、`.then/.catch` 可选链静态断言）。`demo/tools/t22-verify.mjs`（默认端口 9495，已加入 `demo/tools/e2e-registry.json` → 19 harness）：**13/13 checks、failed 0、problems 0、5 张 `t22-*.png`**（`demo/tools/out/t22-verify-result.json`）；`pnpm e2e:smoke` exit0（t15 43/43、11.9s、port6069）。t22 自建 PNG 序列/单图与 bundled ffmpeg 0.5s 视频夹具（不依赖 t8 输出），覆盖 direct 视频导入、待摆默认/取消/确认、edit intent=library、审片 reviewOnly 默认 library、审片选 auto 切剪辑摆放、失败注入保留队列且 commandError 不覆盖具体 toast、重试成功、真实 `scanImages`+`openImport` 取消/导入并摆放（含 `refreshImageSource` 800ms）。
- P2b 全量回归：`node scripts/run-e2e-full.mjs` 首轮 DONE `2026-12-18T12:02:33.974Z`，scripts=19，bad=5，totalSec=1021.0（t6/t6b/t6c/t7/t8/t9/t10/t13/t14/t15/t18/t20/t21/t22 通过；t11/t12/t16/t17 的 1000×640 窗口断言实际 inner 1280×800、t19 FATAL `WIN_CALL list status=null`，均因该次运行环境 PATH 缺 `WindowsPowerShell\v1.0` 使 `powershell`/`psWin`/`winCall` 无法启动，**非产品回归**；首轮记录 `demo/tools/out/e2e-full-summary-p2b-first-pass.log`）。补完整 PATH 后重跑 5 个失败 harness：DONE `2026-12-18T12:06:37.762Z`，scripts=5，**bad=0**，totalSec=208.3（t11 46/46、t12 39/39、t16 49/49、t17 28/28、t19 34/34；`demo/tools/out/e2e-full-summary.log`、`p2b-e2e-rerun.log`）。全部 19 个 harness 均有 exit0 通过记录（14 首轮 + 5 重跑）。
- P2b 独立设计评审：非实现者独立只读 headless 会话（新上下文 `session-18cd6c65-8064-451f-b1ed-abaa7285ed52`，先读 T21 执行卡/ADR/源码，未改文件/未跑构建/E2E/桌面）结论「需修改后再实现」；B1（无 API 可选链/守卫/undefined 返回值）、B2（行为保持清单遗漏）、S1–S6（placement 默认归属、hook 接口、计数与 WindowStateInfo、边界测试/ t22 可自动化范围、回滚逆序整组、确认状态回填）已并入 ADR-0005 与实现；续问结论「可进入实现」（原始报告 `demo/tools/out/p2b-review-2.txt`、`p2b-review-3.ndjson`，gitignored）。提交 `e098f60` feat(platform) → `3c9c68b` feat(import) → `fde78fa` test(p2b) → docs。**CI run 50292212600（5dbaa97）success（2026-12-18 12:09:09Z–12:10:17Z，约 68s）。用户 m02327 于 2026-12-18 实机验收通过（“通过，继续”；验证人：用户）→ P2b/T21 已验收；尚未取得独立实现复审二次签字（设计评审不等同实现复审），以用户实机验收为最终确认。978e77a CI run 50292823733 success（12:12:59Z–12:13:52Z）；用户验收回填 `37690d6` 已推送 origin/main，CI run 50323179536（37690d6）success（15:09:22Z–15:10:32Z）。**
- **P3a parity（迁移前基线 → 迁移后）**：`demo/tools/fixtures/p3a-parity-baseline.json`（schema 2，65 场景，旧实现 BASE_COMMIT `9c6a1de82be856e65b946f977bf6118455920187`、clean `src-react`/`shared`，`--write` 拒绝迁移后源码重写，check 不写基线）口径为 RGBA 原始字节 SHA-256 全等。迁移后 `node demo/tools/p3a-parity.mjs` 连续两次 `P3A_PARITY_OK {"baselineScenes":65,"checkedScenes":65,"observedScenes":65,"diffs":0,"problems":0}`（第二次 4346ms）：65/65 场景逐字节一致（覆盖 normal/转场窗口与边界/previousClip 并列与间隔/legacy grid 与 radial/center/single/pip/split/sequence.montage/嵌套音频 solo/静音轨/compare/onion/FBX/annotation/裁剪）。
- **P3a 单测与 t23**：`tests/renderPlan.test.js` **21 pass 0 fail**；c8 单文件 `shared/renderPlan.js` Stmts 98.64 / Branch 93.68 / Funcs 100 / Lines 98.64。`demo/tools/t23-verify.mjs`（默认端口 9496，registry → **20 harness**）：**11/11 checks、failed 0、problems 0、2 shots**（`demo/tools/out/t23-verify-result.json`）——真实 Electron/CDP 预览标注、溶解转场中间帧/结束帧、legacy 2×2 四象限预览与真实 UI 截图、PNG 导出带标注、真实 MOV 直通（同输出路径 `export.direct.begin` → `export.direct.finish` 且无 `fallback`，输出可解码为蓝视频）、带标注 MOV 绕过直通并烧录标注、审片 `timeline.edit` 仍 forbidden 且不改历史、返回剪辑模式。
- **P3a 构建/静态**：`pnpm verify` exit 0（Biome Checked 113 files lint/format；tsc 0 错；`UNIT_SUMMARY files=17 failed=0`；c8 All files stmts/lines 94.96%、branches 83.92%、functions 92.41%；Vite build 入口 `index-Bbiqkb19.js` 641.21 kB / gzip 202.10，CSS `index-CaLiQjkS.css` 134.54 kB，`BrushToolboxWindow-BMrfAy2n.js` 6.84 kB，`dist-BK0FL_7B.js` 352.95 kB；`demo/tools/out/p3a-verify.log`）；`pnpm e2e:smoke` 43/43（12.9s、port 2284）。
- **P3a 全量回归**：`node scripts/run-e2e-full.mjs` 首轮 16:11:07Z 启动，14 个 harness exit0（t6 67.3s、t6b 32.8、t6c 16.1、t7 47.6、t8 278.2、t9 92.3、t10 44.3、t11 42.0、t12 25.0、t13 34.8、t14 194.5、t15 12.2、t16 35.0、t17 27.4），t18（6 断言全过）、t19（22 检查中 4 项因后续输入超时未完成）均因 15s `BRUSH_CDP_TIMEOUT` 输入超时 exit1（无 failed/problem 断言），t20 19.5s、t21 26.2s exit0；runner 在 t22 截图收尾时被外部中断（未写 DONE；首轮记录备份 `demo/tools/out/e2e-full-summary-p3a-first-pass.log`、`e2e-full-run-p3a-first-pass.log`）。补跑：t19 85.0s **34/34 exit0**；t18 第一次重跑仍晚段 CDP 超时（checks8 failed0 problems0），第二次 **9/9 exit0**（14.6s）；t22 **13/13 exit0**（21.2s）；t23 **11/11 exit0**（16.2s）；日志 `demo/tools/out/e2e-full-rerun-t18-t19.log`、`e2e-full-rerun-t18-try2.log`、`e2e-full-rerun-t22-t23.log`，summary `e2e-full-summary.log` 最终 `DONE 2026-12-18T16:33:42Z scripts=2 bad=0`。**全部 20 个 harness 均有 exit0 通过记录（首轮 14 + 补跑/重跑 6 = 20/20 覆盖）**；t18/t19 的 CDP 输入超时非断言失败、非确定性，重跑通过，已如实保留首轮记录，无 P3a 功能回归证据。
- **P3a 独立设计评审与提交**：非实现者 `p3a-design-reviewer` 首轮（读 T22 执行卡/ADR v1/compositor/exporter/旧实现）结论「需修改后再实现」，B1–B5/S1–S5（转场窗口用 transition.duration、sequence.montage 音频上下文、pending 不派生、root montage 无 mode 分派、parity 覆盖/防重写/直通日志真实性等）已并入 ADR-0006 v2 与 parity 脚本/单测；第二轮定向复核「设计本体可进入实现」（4 项应修已并入）。尚未取得独立实现复审二次签字；用户 m03425 2026-12-19「懒得测了，直接通过」→ 已验收（验证人：用户；未逐项实机操作，以用户确认为准）。提交 `f41bf85`（实现）/`b3bb20a`（测试）/`4e0c685`（文档）；CI run 50340057563（4e0c685）success（Lint/Format/Typecheck/Unit/coverage/Build/smoke 全步骤通过）；最终 head `c4a8e4c` CI run 50340558000 success；验收回填 `ab158ff` CI run 50347679550 success。
- P2a 独立设计评审：非实现者 `design-reviewer-2` 先读原始需求/评估/ADR/源码，结论「需修改后再实现」；D1–D5（undo/redo capability、全写路径映射、`addSource` 画布中立与多步失败回滚、Result/校验/toast 去重、`commands.d.ts`/c8）已并入 ADR-0004 与实现。**用户 m01503 于 2026-12-18 实机验收通过（“P2a/T20 通过”；验证人：用户）→ P2a/T20 已验收。** 尚未取得对修正实现的独立复审二次签字（设计评审不等同实现复审），以用户实机验收为最终确认。
- **P3b 构建/静态**：`pnpm verify` exit 0（Biome Checked 121；tsc 0 错；`UNIT_SUMMARY files=21 failed=0`；c8 All files stmts/lines 95.26%、branches 83.83%、functions 93.25%，projectMigration 98.38/90.47/100、renderPlan 98.63/93.68/100、perfGate 97.89/87.95/100；Vite 入口 `index-ClhHrtkQ.js` 645.77 kB、CSS `index-CDSPAsY6.css` 134.10 kB、`exporter-CflG2Vo9.js` 17.84 kB、`BrushToolboxWindow-WABk7LSY.js` 6.84 kB）。`pnpm e2e:smoke` 43/43（11.8s，port 2345）。
- **P3b 单测与 E2E**：`tests/projectMigration.test.js` 9、`tests/projectFormat.test.js` 15（含 1.2.5/1.3.0 fixtures 往返）、`tests/perfGate.test.js` 12、`tests/diagnostics.test.js` 9 全过；`demo/tools/t24-verify.mjs`（默认端口 9497，registry → **21 harness**；含 `t24-dialog-win32.ps1` 原生对话框 Win32 控制）：**19/19 checks、failed 0、problems 0、3 shots**（effects 清理、旧 v1 session 迁移/undo/redo/autosave/重启、too-new/损坏会话不覆盖与忽略/丢弃、`.ptproj` 旧工程自动升级保存重开/过新/损坏、诊断 zip 隐私审计、TGA/TIF 缓存命中与缺代理补建起播）；t21 适配 P3b 后 **28/28**。
- **P3b 全量回归**：`node scripts/run-e2e-full.mjs` 首轮 DONE `2026-12-18T18:56:01.809Z`，scripts=21，bad=1，totalSec=1161.8（20 个 exit0；仅 t21 的旧 effects 拒绝矩阵过期——effects 角色已按设计删除、旧 effects 归 edit，非产品回归）；`demo/tools/t21-verify.mjs` 适配两模式后单独补跑 **28/28 exit0**（`demo/tools/out/e2e-full-rerun-t21.log`）→ **21/21 均有 exit0 记录**。
- **P3b 性能门禁（方案 B 后更新）**：历史（10 样本 / 10%）：4 轮 3 PASS、1 轮 Gate 2 噪声 BLOCK（启动 shell p50 442.79 > 431.398、raf 459.13 > 449.372）。用户 m05404 2026-12-19 选方案 B → `shared/perfGate.js` 支持逐指标 `maxRegressionRatio` 覆盖；`p3b-bench.mjs` 启动样本 10→30；`demo/tools/fixtures/p3b-perf-budget.json` approval=`user-confirmed-2026-12-19`、approvedBy 用户 m05404（全局 10%，启动 shell/raf 20%，绝对 1500/1600/50/60 不变）；提交 `592a96c` → 干净树 `--write-baseline` 重生成并提交 `eabd2be`（base `592a96c`，buildHash `74fa28ed…`，baselineSha256 `44ed8d6c…`，n=30：shell p50 403.69/p95 462.75、raf 429.53/479.35、preview p95 14.3、chroma p95 14.1）；归档报告 `p3b-bench-report-1.4.0.json`（head `eabd2be`，干净，gate pass；shell 403.03、raf 420.68、preview 14.0、chroma 14.0、normalize 22.9ms、memory main/total/heap 107.6/885.2/38.7MB）+ 两次 `--gate` 只读复跑 → **三连 PASS**（gate1 shell 406.36 ratio 1.007、preview 14.3 ratio 1.0、chroma 14.9 ratio 1.057；gate2 shell 403.04 ratio 0.998、preview 14.0 ratio 0.979、chroma 14.5 ratio 1.028）。数据/口径/预算表见 `docs/质量/性能基准-1.4.0.md`。
- **P3b 独立设计评审与提交**：非实现者 `p3b-design-reviewer` 四轮只读评审：首轮「需修改后再实现」（B1–B5/S1–S9：会话拒绝不被 autosave 覆盖、queue/effects 调用面、`.ptproj` 校验矩阵、诊断脱敏自证、bench 指纹/口径、迁移幂等/路径等）→ 第二轮 B6/B7 → 第三轮 B8（代理补建改渲染端显式触发）→ 第四轮 B9 关闭 → 【可进入实现】；相关修订均并入 ADR-0007 v4 与实现。提交 `4a94e34` docs / `7b1d137` bench / `3480bba` baseline / `0c10e27` feat(p3b)（合并原计划 feat(schema/legacy/perf)，因 App/store 同处混有；回滚整组 feat→test 逆序）/ `686224a` t24 / `d411c8e` t21 适配；docs 证据/CI 回填 `50ae074` 已推送 origin/main，CI run 50367495467（50ae074）success（verify 全步骤）；预算 B 改造 `592a96c` → 新基线 `eabd2be`；验收/预算 B 回填 `8a5ba57` 已推送 origin/main，CI run 50443533706（8a5ba57）success；回填 `8fd94e8` CI run 50443833510 success；尚未取得独立实现复审二次签字。
- **验收自动化阶段1（工具，非产品行为；用户 m05864 2026-12-19 选①）**：新增 `demo/tools/acceptance-manifest.json` + `demo/tools/acceptance-run.mjs`（无新依赖；不改产品代码/数据/依赖/旧撤销）；`--target T23` 隔离重跑、`--archive` 只读汇总、版本守卫（构建 SHA/commit/allowedPaths）不符即 exit 2 拒绝「通过」摘要；输出 `summary.md` 六段 + `result.json` 到 gitignored `demo/tools/out/acceptance/`，绝不写「已验收」。自检：归档 9/0/3、隔离复跑 9/0/3（t24 19/19、t23 11/11），守卫/失败反例通过；阶段 2 未批准未实施；P4/MMR/代理 spike 未启动；未 tag/Release；提交 `821893c` 已推送 origin/main，CI run 50451786918 success；回填 `df678d9` CI run 50452050047 success。
- **外部实践评估（L0 文档，只读调研）**：用户 m06205/m06206/m06207 分享的 Claude Code 最佳实践文章与 DSH 摘要 → 事实核查、DSH 插件/沙箱/Stop-Goal 对照、与本体系（含验收自动化阶段1）逐项比较、四类补强建议；结论：方向认同但不照搬，不装插件/不改规则/流程；CODEOWNERS/分支保护/故意失败演练/AGENTS 瘦身为待用户拍板建议。见 `docs/计划评审-2026-12-20-Claude最佳实践与DSH工程治理可行性评估.md`；无产品代码/依赖/旧撤销变动；P4/阶段2 未启动；未 tag/Release。
- 验收边界：以上为开发自测/自动化证据；**用户 m03222 于 2026-12-18 实机验收 T17 U1–U6 全部通过，T17 已验收（验证人：用户）；同日 T18/P1 验收通过**。独立复核 `t17-reviewer-2`（不共享上下文、只读）完成：未发现 P0/P1；3 个中等（首开位置口径、opening 取消、opening 时主窗最小化）已按评审修正并回归（见台账《T17 独立复核回填》）；**未取得 reviewer 对修正的二次复审签字**。内部打包干跑（评审修正后最终提交 `dc13b53`；仅内部验证，不创建 tag/Release/不对外发布）：`pack-1-2-Player.ps1 -AbsTarget .../release-dryrun-134/1-2-Player -SourceTag internal-1.3.4-dc13b53 -SkipBuild` exit 0（BUILD_INFO built_at 2026-12-18 02:41:39，source_commit `dc13b532e4d1e739626a969078fa547d0fb4a7c4`，renderer_bundle `index-Dg50C7PS.js`，main/main.js sha256 `DA889417693A2D1D158EC9D246AAF1948AF3A0871C2AC4EC86D685AEBBF6BB70`，launcher.exe sha256 `E68EBDEDF839F80A6445D054CF2D2FFDDEA684924DF85B21295875776C946026`）→ `demo/tools/out/dryrun-1.3.4.zip` 204,640,338 B / 121 entries / badTop 0 / forbidden 0 → 解压到 `demo/tools/out/release-unzip-dryrun-134/1-2-Player`（BUILD_INFO 一致）→ `release-smoke.mjs` **13/13 checks、failed 0、problems []、4 张截图**（`demo/tools/out/release-smoke-dryrun-134-final-result.json`）。 T19：用户 m00078 于 2026-12-18 实机验收通过（“通过，继续吧”；验证人：用户）→ **T19 已验收**；未取得独立 reviewer 二次复核签字，以用户实机验收为最终确认。T19 未重新内部打包（验收使用最新开发构建 runtime + `dist-react/index-CDpRr1V-.js`），未创建 tag/Release。 P2a：开发自测 D 通过、CI run 50260170537（fa97f1e）success；**用户 m01503 于 2026-12-18 实机验收通过（“P2a/T20 通过”；验证人：用户）→ T20 已验收**；未取得独立实现复审二次签字，以用户实机验收为最终确认；产品代码提交 `6234cd6`、测试提交 `71d352f`、docs 回填 `fa97f1e`（均已推送 origin/main）；未重新内部打包（复用开发 runtime 与上述构建），未创建 tag/Release；不改 schema，回滚可单独 revert 提交。 **P2b/T21：开发自测 D 通过（verify/t22 13/13/t15 smoke/全量 19 覆盖）；用户 m02327 于 2026-12-18 实机验收通过（“通过，继续”；验证人：用户）→ 已验收；未取得独立实现复审二次签字，以用户实机验收为最终确认；未 tag/Release；沿用内部 1.3.4 候选与最终 1.4.0 口径。** **P3a/T22：开发自测 D 通过（parity 65/65 两次、单测 21、t23 11/11、verify/smoke、全量 20/20 覆盖、CI run 50340057563（4e0c685）success、最终 head `c4a8e4c` CI run 50340558000 success；验收回填 `ab158ff` CI run 50347679550 success）；**用户 m03425 2026-12-19「懒得测了，直接通过」→ 已验收（验证人：用户；未逐项实机操作）**；未取得独立实现复审二次签字，以用户确认为最终确认；未 tag/Release；P3b/P4 未启动。** **P3b/T23：开发自测 D 通过（verify/t24 19/19/t21 28/28/全量 21 覆盖/bench 三连 PASS）；WorkBuddy 自动取证（t24 19/19、t23 11/11，UC-04 画笔窗因该次会话 GPU 异常失败）+ 5 组复测画笔均正常 + 用户自测画笔能正常打开；用户 m05404 2026-12-19「凭证据 + 我的复测直接通过」→ 已验收（验证人：用户；未逐项实机操作）；预算方案 B 已由用户 m05404 确认（启动 20% + 30 样本；`approval:user-confirmed-2026-12-19`）；新基线 `eabd2be`；未取得独立实现复审二次签字；未 tag/Release；P4 未启动；验收自动化阶段1（工具，非产品行为）已按用户 m05864 2026-12-19 选①实现并自检通过（阶段2未批准未实施）。**

## 1.4.0 正式发布记录（2026-12-20）

- 用户 m07037 2026-12-20 对「对 1.4.0 候选的实机验收与明确发布同意」回复「同意」→ **仅记为同意发布；未逐项实机验收（U 验收待补）**（2026-12-20 用户 m07394 反馈后更正原「已验收」记录）；发布同意记录提交 `5fd83a8` 已推送 origin/main（CI run 50526711965 success；commit 信息为历史原文）。
- 发布执行：annotated tag `v1.4.0`（对象 `1cba2de7837da7b606721b17b74f67e76843bb1a` → commit `5fd83a8b01537393e7288b7245c85e21f3c48fda`，已推送，tag 后文档回填不回写）；从 tag 工作树（HEAD `5fd83a8`，干净）正式打包 `dist/1-2-Player` 464 MB（`BUILD_INFO.txt` built_at 2026-12-20 03:01:03 / version 1.4.0 / source_tag v1.4.0 / source_commit `5fd83a8b…` / electron 44.7.0 / renderer_bundle `index-ClhHrtkQ.js` / manual_pdf `1-2-Player-使用手册-1.4.0.pdf` sha256 `F3C8BE6E…`；launcher exe sha256 `04AE3171…`、electron app exe sha256 `6BDAF510…`；exe FileVersion/ProductVersion 1.4.0）。
- 发布产物：`release/1-2-Player-1.4.0-win64.zip` 207,995,010 B，SHA256 `b0267c1257ae3685a53b7b6e0cb26cacd6aa4db056b156d0119594c6242d0645`（entries=134，badTop=0，forbidden=0）与 `release/1-2-Player-1.4.0-win64.zip.sha256` 93 B（sha256 `61dfc0dc025f40c2090fd282d5a9b70c5a67db5a8e22afe6db64da31ea5458b8`）；旧 1.3.3 zip/sha 移入 `release/archive/`。
- GitHub Release **489362770**：https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.4.0 ，名称「1-2-Player 1.4.0 — 审片只读边界、旧工程升级与本地诊断包」，draft=false / prerelease=false，published_at `2026-12-19T19:02:45Z`；资产 zip id `907309053`（207,995,010 B，digest `sha256:b0267c12…d0645`）、`.sha256` id `907311908`（93 B，digest `sha256:61dfc0dc…5458b8`），state 均 uploaded，与本地一致。
- 终包验证：zip 解压到独立目录 `demo/tools/out/release-dryrun-140/unzip-final/1-2-Player/` 后，启动解压出的真实 `1-2-Player.exe` 做任务冒烟 **12/12 通过**（`smoke-140-final.mjs`，端口 9538，2 张截图，残留进程 0；React 壳 `1-2-Player/1.4.0`、仅审片/剪辑、preload、画笔窗打开/渲染/关闭、诊断包本地 zip 无绝对路径/无媒体、包内手册 sha256 与 BUILD_INFO 项）。候选阶段门禁/干跑见下节与台账。
- 边界：未创建 v1.3.4 tag/Release，未启动 P4/验收自动化阶段 2/MMR/代理 spike，未重开 T17–T23 与 DEF-001–003，未改旧撤销。
- **已知问题（2026-12-20 发布后核对发现，DEF-005）**：1.4.0 包内/仓库同版手册（sha256 `F3C8BE6E…`）的封面、4.1、21.14、21.15、末页仍含候选阶段发布状态文案（5/68 页，如“尚未打 tag、未上传 Release，对外最新发布仍为 v1.3.3”）；功能与操作内容为 1.4.0，不影响功能/数据/导出。tag `v1.4.0` 与已发布资产冻结不改；待用户确认是否以 v1.4.1 文档补丁修正（未启动）。见台账缺陷队列 DEF-005。发布回填提交 `c715f0e`（11 docs）CI run 50527808944 success；Release body 已含「已知问题」。

## 1.4.0 候选收口验证（开发 D 证据，非用户验收；2026-12-20 回填）

- 版本标识：`package.json` 1.4.0（候选版本号）。手册 v1.4.0 候选版由四段源拼接、Edge 无头打印为 PDF（21 章 / 68 页 / 38 图；新增 4.4/4.6 诊断与旧工程/异常会话、12 章审片导航按实际只读与待播序列更正；无空文本页，无绝对路径）。
- 门禁（HEAD `7ac104c` 同构建；证据为 gitignored 的 `demo/tools/out/verify-140.log`、`smoke-140.log`、`e2e-full-summary.log`）：`pnpm verify` exit 0（Biome 121、tsc 0 错、单测、c8 覆盖率、Vite build `dist-react/assets/index-ClhHrtkQ.js` 645.77 kB / `index-CDSPAsY6.css` 134.10 kB）；`pnpm e2e:smoke` 43/43 通过（12 张截图、动态端口 8881、11.9s）；全量 `pnpm e2e:full` **21/21 harness 全部 exit 0**（`DONE 2026-12-19T18:02:50.014Z scripts=21 bad=0 totalSec=1161.0`，动态端口顺序运行）。
- 打包干跑：`pack-1-2-Player.ps1 -OutDir demo/tools/out/release-dryrun-140 -SourceTag v1.4.0-candidate -SkipBuild` exit 0；461 MB；`BUILD_INFO.txt` version 1.4.0、source_commit `7ac104ca3b7d3311783ec155c132b269e182714b`、electron 44.7.0、renderer_bundle `index-ClhHrtkQ.js`；exe FileVersion/ProductVersion=1.4.0。临时占位 zip 210,155,191 B sha256 `1869E202DCEFD64F3B3DBFC3C2ED0B3E0D75F4EA97C3A147F05F2ADEEB9AC4EA`（非 Release 资产）解压到独立目录后，启动解压出的真实 `1-2-Player.exe` 做任务冒烟：**10/10 通过**（React 壳 `1-2-Player/1.4.0 Chrome/152.0.7977.130`、仅审片/剪辑、preload bridge、画笔窗打开/渲染/关闭、诊断包生成本地 zip 并含 README.txt/manifest.json/project.json/logs/error.log 且无绝对路径/无媒体）。
- 观察项（已解决；用户 m06863「改用当前手册」/m06868「确认」）：干跑包内 `使用说明.pdf` 来自旧 `docs/manual/使用说明.pdf`（11 页，内部测试版 1.2.4-beta.4），与当前 v1.4.0 手册（`docs/知识库/1-2-Player-使用手册-1.4.0.pdf`，21 章 / 68 页）不同源；发布前是否让打包脚本改用当前手册需用户决定。
- 打包手册修正：`pack-1-2-Player.ps1` 改用当前版本手册并写入 BUILD_INFO（`manual_pdf`/sha256；缺失即失败），提交 `b66db4a`。重跑干跑 464 MB、包内 `使用说明.pdf` 与 `docs/知识库/1-2-Player-使用手册-1.4.0.pdf` 同 sha256（`F3C8BE6E…`，68 页）；新临时占位 zip 213,428,733 B sha256 `5846433EA382BA5697184B24861BC4AE2EE58E15BB38CA837FA89D246270DDA2`；解压后真实任务冒烟 **12/12 通过**（新增手册/BUILD_INFO 两项检查）；`pnpm verify` exit 0（`out/verify-140b.log`）。CI：`b66db4a` run 50522930302 success。
- 证据目录：`demo/tools/out/release-dryrun-140/`（构建信息、干跑与解压冒烟日志、截图）与台账「1.4.0 收口（候选）」小节；CI：候选提交 `7ac104c` 的 run 50519606242 success；回填文档提交 `02dfcea` 的 run 50521689489 success。
- 边界（候选阶段历史）：以上为开发 D 证据与干跑，不等于用户验收；当时未打 tag、未上传 Release。2026-12-20 已正式发布（见上「1.4.0 正式发布记录」）；P4、验收自动化阶段 2、MMR/代理 spike 未启动；不重开 T17–T23 与 DEF-001–003；不改旧撤销。

# 1.3.3（2026-12-17，画笔工具箱拖动跟手、独立窗可拖出主窗口修复）

> 修复版，基于 v1.3.2（commit `d599c2e`）；源码 tag `v1.3.3` → `5fe2e0f`（见 `release/README.md` 与 `docs/更新公告/1.3.3-release-notes.md`）。本补丁只修 1.3.2 实机复验的 DEF-003（P2，L1，用户 m00754 反馈），不改数据模型、能力矩阵、公共 API/IPC、导出格式、工程格式、主进程窗口参数或发布脚本；不动已发 `v1.3.1`/`v1.3.2` tag。

## 修复与变更

- **DEF-003 应用内浮动画笔工具箱拖动跟手**：用户反馈“画笔窗口拖动不跟手，在乱飞”。根因：`src-react/components/BrushToolbox.tsx` 的 `moveDrag` 每次把已经累加过的 `drag.left/top` 再加一遍从 pointerdown 起的累计位移，位移逐事件重复累加，指针只移动一点工具箱就冲到边缘。1.3.3 记录拖动起点的 `originLeft/originTop`（以及最近一次合法位置的 `lastLeft/lastTop`），每次用“起点 + 本次拖动总位移”经既有 `clampPosition` 限位后定位，松手按最后位置落点，原有左/右缘吸附与双击收起、关闭按钮、位置记忆保持。修复前 12 步指针 +60/+24px 时工具箱跑出 +390/+156px（误差 330px）；修复后每步 left/top 与指针位移一致（12 步最大误差 0px）。
- **DEF-003「独立」系统画笔窗口可拖出主窗口**：用户反馈“虽然独立，但是不能拖动出整个窗口之外”。根因：独立窗口（`BrushToolboxWindow.tsx`，320×600、置顶的原生系统窗口）的可见顶部标题区 `.brush-os-head` 没有拖动处理，此前只有很窄的原生标题栏可拖，按住显示“画笔工具箱”的标题区拖不动，看起来像被关在主窗口里。1.3.3 给该标题区增加指针捕获拖动（按屏幕坐标 `screenX/screenY` 计算位移并 `window.moveTo`），关闭按钮排除在拖动外、工具按钮仍可点击；仍不改 `main/main.js` 的窗口参数、IPC 或 preload。实测独立窗从屏幕 x=600 拖到 x=1400，整窗位于主窗口外（主窗外框右缘 1306），工具“直线”可点，关闭后回到应用内画笔工具箱；标题提示“按住拖动可移动独立窗口”。应用内浮动层仍按平台裁剪只能在主窗口内拖动；需要放在主窗口外并继续在播放画面上标注时请点「独立」使用系统窗口。
- **反馈复验状态**：DEF-002 窄窗 Maya 连接按钮经用户 1.3.2 实机复验“跟描述一致”（用户 m00754），已登记关闭（2026-12-17，用户验收）。DEF-001 审片画笔用户确认已恢复可用，但随后反馈画笔窗口拖动缺陷 DEF-003，**DEF-001/DEF-003 待用户实机复验最终确认，不关闭**。
- **回归与证据**：新增 `demo/tools/t18-verify.mjs`（应用内跟手/松手落点/边缘可再抓取/吸附/独立窗标题拖动可出主窗/工具可点/关闭回应用内）；T11、T17 及全量回归按 1.3.3 构建复跑；文档/手册同步；未开始 P1 质量门禁。

## 验证

- 单元测试：12 个 node 测试脚本全过（model、detectNaming、markerCsv、exposureCsv、outputPath、imageMeta、sourceUsage、sequenceNaming、timecode、renameRules、chromaKey、capabilities）；`tsc --noEmit` 0 错；`vite build` 成功（入口 `index-CfZNq0wJ.js` 620,534 B、CSS `index-DrKFRKAX.css` 138,267 B，CSS 未变）。
- T18 E2E（`demo/tools/t18-verify.mjs`，最终 1.3.3 构建）：**9/9 checks、failed 0、problems []、6 张 `t18-*.png`**：① 应用内 12 步拖动每步 left/top 等于起点+指针位移，最大误差 0；松手保持指针位置（left 72/top 140, dock float）；再拖到指针超出窗口仍可抓住（left 1228=1280−52），松手吸附右缘；从右缘拖回左缘吸附；② 独立窗按可见标题区用 CDP 指针拖动：20 步屏幕 x 640→1400、误差 0；拖动前 outer x600、320×600，拖动后 x1400，主窗口 outer [10,10] 1296×808（右缘 1306），整窗在主窗外；随后点工具“直线”生效且窗口不再移动，点关闭回到应用内工具箱。修复前基线：4 项失败（应用内跟手/落点/边缘/独立标题拖动）。
- T11 E2E：**46/46 checks、problems []、14 张 `t11-*.png`**；T17 E2E：**27/27 checks、problems []、10 张 `t17-*.png`**（审片画笔/撤销/F8、窄窗 Maya 可见/左右键、浅色/夜间等 1.3.2 修复回归保持）。
- 全量 Electron 回归（最终 1.3.3 构建，`demo/tools/out/regression-133-summary.log`）：15 个脚本依次全部 exit 0（`demo/tools/out/regression-133-summary.log`；t11/t12/t16 首轮因 harness 窗口句柄漂移失败，改为按标题 FindWindow 后 `regression-133-rerun2-summary.log` 复跑全过，产品代码未因此改）：t6/t6b/t6c/t7 exit 0；t8 46/46、t9 23/23、t10 12/12、t11 46/46、t12 39/39、t13 76/76、t14 59/59、t15 43/43、t16 49/49、t17 27/27、t18 9/9，failed 0、problems 全 []
- 打包：候选 docs 提交 `5fe2e0f` 干跑临时目录→解压冒烟 13/13（failed 0、problems []、4 张截图）→annotated tag `v1.3.3`（tag 对象 `ee3d735…`）→正式 pack/zip/sha256→解压终包冒烟 13/13（failed 0、problems []、4 张截图）→preflight 全过。干跑 BUILD_INFO built_at 2026-12-17 22:08:25、source_commit `5fe2e0f`、renderer_bundle `index-CfZNq0wJ.js`，干跑 zip `demo/tools/out/dryrun-1.3.3.zip` 204,639,073 B（120 entries）；正式 `dist/1-2-Player` built_at 22:12:40，zip `release/1-2-Player-1.3.3-win64.zip` 204,638,938 B（195.16 MB，120 entries，badTop 0，forbidden 0），SHA256 `14289d8034661999b72641d1a742af9c155d66d5113c522e55d991e90f78ccc9`。
- 验收状态：DEF-003 已由实现者开发自测（D）与自动化回归验证，**待用户实机复验**（U：应用内拖动画笔工具箱跟手、松手在原位；点「独立」后按住可见标题区拖动可移出主窗口）；实现者不自判关闭缺陷。DEF-002 已由用户 m00754 验收关闭；DEF-001 仍待最终复验。

## 已知限制 / 未改

- 本版只做 DEF-003 的 L1 补丁与文档/回归；P1 质量门禁、P2、P3、P4 路线未启动（P1 须另行用户确认）；无已知 P0/P1。
- 应用内浮动工具箱是渲染进程内的 `position: fixed` 面板，只能在主窗口内部移动，无法移出主窗口——这是既有设计和平台边界，不是本版新增限制；「独立」打开的是原生置顶系统窗口（320×600、alwaysOnTop、可调整大小），可按住可见标题区拖出主窗口，但不是在主窗口外独立复制一份画布，标注仍画在主播放画面的当前帧。
- 拖动验证使用 CDP 指针注入（应用内普通指针、独立窗 pen 指针），不是实体鼠标手测；仍需用户实机复验。独立窗标题为 Electron 默认文档标题（任务栏/标题栏显示 1-2-Player），未改窗口标题。
- 未改数据模型/能力矩阵/时间线/审片边界/导出；工程、设置兼容 1.3.2。无代码签名/自动更新；Maya 未做真实 2018–2024 连接实测；打包版未单独实测真实 4K 大序列。

### 1.3.3 发布产物

- 源码：tag `v1.3.3`（annotated，tag 对象 `ee3d735d6de7745edd37b8290257b21e6a548fe4`）指向发布提交 `5fe2e0f6c91abede0515bab064137813fff24ad4`；修复提交 `3826d90`；基于 `v1.3.2`（`d599c2e`）；不动已发 `v1.3.1`/`v1.3.2` tag。
- 发布产物：`release/1-2-Player-1.3.3-win64.zip`（204,638,938 B / 195.16 MB；SHA256 `14289d8034661999b72641d1a742af9c155d66d5113c522e55d991e90f78ccc9`；120 entries，badTop 0，forbidden 0）与同名 `.sha256`（92 B，文件 SHA256 `c366e706c624d0aecda8448b5f70392af5454a2c45febd32f3df481db664b20d`）。GitHub Release id `486483966`（https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.3.3）：zip asset id `896153756`（state uploaded，digest `sha256:14289d80…8ccc9`）、`.sha256` asset id `896156521`（state uploaded，digest `sha256:c366e706…4b20d`），均与本地一致。
- 手册：`docs/知识库/1-2-Player-使用手册-1.3.3.pdf`（21 章/65 页）。发布说明：`docs/更新公告/1.3.3-release-notes.md`。
- 验收状态：DEF-003 已修复·开发自测通过·**待用户实机复验**（不关闭）；DEF-001 待最终复验；DEF-002 已由用户 m00754 验收关闭。执行卡见 `docs/产品改造台账.md`《1.3.3 修复记录》。

# 1.3.2（2026-12-17，审片恢复画笔与窄窗 Maya 按钮修复）

> 修复版，基于 v1.3.1（commit `4f1aa57`）；源码 tag `v1.3.2`（发布提交见 `release/README.md` 与 `docs/更新公告/1.3.2-release-notes.md`）。本补丁只修 1.3.1 实机反馈的 DEF-001、DEF-002（均 P2，L1，用户 m00125 确认），不改数据模型、能力矩阵、公共 API/IPC、导出格式、工程格式或发布脚本；不动已发 `v1.3.1` tag。

## 修复与变更

- **DEF-001 审片恢复「画笔」**：用户反馈“画笔没有了”，确认发生在审片（“但是审片也需要画笔”）。根因：v1.3.0 T11（`3bc8df8`）在审片把「画笔」按钮、`BrushToolbox` 与 `PaintOverlay` 一起隐藏，属过度收口，与 ADR-0001 不变量 2（审片可编辑标注）及产品设计原则 4 冲突。1.3.2 只去掉这三处画笔的 `reviewMode` 门控（`src-react/components/Viewer.tsx`）：审片恢复画笔按钮、浮动画笔工具箱与画面标注；可在画面上直接画，F8 开关、Ctrl+Z 撤销；标注只写入标注层，不改时间线片段/轨道，审片仍不改时间线结构。「性能」「FBX」两个剪辑专用工具与性能浮层继续在审片隐藏；能力表（review 已含 `annotation.edit`）、store、合成器、导出未改。
- **DEF-002 窄窗恢复 Maya 连接按钮**：用户反馈“窗口宽度过窄时 Maya 连接按钮消失”。根因：v1.3.0 T11 的 `src-react/orbit.css` `@media (max-width:1120px)` 紧凑规则把 `.topbar .maya-badge` 与保存状态/fps 等一起 `display:none`，仅 Orbit 主题 ≤1120px 触发（非 1.3.1 回归）。1.3.2 只把 `.maya-badge` 移出隐藏组：≤1120px（含最小 1000×640）Maya 状态/连接按钮可见；保留左键 `toggleMayaBridge()` 开/关双向桥、右键“设置 → Maya 同步”、`title` commandPort/双向桥状态；浅色/夜间、1120px 边界与 1000×640 切回剪辑实测顶栏不横向溢出。其余次要项仍按紧凑规则收口。
- **回归与证据**：T11 旧断言（审片无画笔）按新规格更新；新增 `demo/tools/t17-verify.mjs` 覆盖审片落笔→标注写入→撤销、F8、1000×640/1120px、浅色/夜间、Maya 左键/右键及切回剪辑回归；文档/手册同步；未开始 P1 质量门禁。

## 验证

- 单元测试：`tests/capabilities.test.js` 4/4；12 个 node 测试脚本全过（model、detectNaming、markerCsv、exposureCsv、outputPath、imageMeta、sourceUsage、sequenceNaming、timecode、renameRules、chromaKey、capabilities）；`tsc --noEmit` 0 错；`vite build` 成功（入口 `index-DJ-PHiRl.js` 620,382 B、CSS `index-DrKFRKAX.css` 138,267 B）。
- T17 E2E：`demo/tools/t17-verify.mjs` **27/27 checks、problems []、10 张 `t17-*.png`**：审片画笔按钮/工具箱/笔刷层冷态与开启、CDP 真实拖拽落笔（拖拽中笔迹像素>0，松开后 `annotations=1`：tool pen/frame0/layer foreground/color #ff4d4f/width6/duration1/n9）、时间线/帧不变、Ctrl+Z 归零；F8 关/开；审片 1000×640 画笔与工具箱仍可用且工具条不溢出；浅色/夜间 Maya 状态按钮可见（88×28，topbar 978/978，无重叠）、1120×640 边界可见；左键 `settings.maya.enabled` true→false 且状态/title 变化、按钮仍可见；右键设置弹窗直开 Maya 同步页且内容已加载；切剪辑 1000×640 性能/画笔/FBX 全在且不挤。
- T11 E2E（按 DEF-001 新规格更新断言后）：`demo/tools/t11-verify.mjs` **46/46 checks、problems []、14 张 `t11-*.png`**：审片保留画笔、仍隐藏性能/FBX；冷态工具箱/笔刷层为 0；审片 dock/收起记忆、真沉浸、去套娃、1000×640 紧凑适配回归全过。
- 全量 Electron 回归（最终 1.3.2 构建，`demo/tools/out/regression-132-summary.log`）：t6、t6b、t6c、t7、t8、t9、t10、t11、t12、t13、t14、t15、t16、t17 共 14 个脚本依次全部 exit 0（20:29:08→20:45:11 DONE）；关键计数 t8 46/46、t9 23/23、t10 12/12、t11 46/46、t12 39/39、t13 76/76、t14 59/59、t15 43/43、t16 49/49、t17 27/27，problems 全 []。
- 打包：候选提交 `d599c2e` 干跑打包到 `demo/tools/out/release-dryrun-132/1-2-Player` → `dryrun-1.3.2.zip`（204,634,473 B、entries 120、badTop 0、forbidden 0）→ 解压到 `demo/tools/out/release-unzip-dryrun-132` 后真实任务冒烟 **13/13、failed 0、problems []、4 截图**；通过后才打 annotated tag `v1.3.2`（tag commit `d599c2e344781ac4418f351d1c7e06aafe678f21`）。从 tag 正式打包 `dist/1-2-Player`（BUILD_INFO version 1.3.2、source_tag v1.3.2、source_commit 同上、renderer `index-DJ-PHiRl.js`；launcher/electron-app 版本资源 1.3.2）→ `release/1-2-Player-1.3.2-win64.zip`（204,634,332 B、entries 120、badTop 0、forbidden 0，顶层仅 `1-2-Player/`）→ 解压到 `demo/tools/out/release-unzip-final-132` 后真实任务冒烟 **13/13、failed 0、problems []、4 截图**；`tools/preflight.ps1` 全过。
- 验收状态：两条缺陷已修复并经实现者开发自测（D）与独立自动化回归；**待用户实机复验**（U：审片点画笔可画/撤销；窄窗可见可点 Maya 按钮）；实现者不自判关闭缺陷。用户 1.3.1 实机复核修订点（T16 U1/U4/U7）仍待复验。

## 已知限制 / 未改

- 本版只做 DEF-001/002 两条 L1 补丁与文档/回归；P1 质量门禁、P2、P3、P4 路线未启动（P1 须另行用户确认）；无已知 P0/P1。
- 1000×640 审片打开浮动画笔工具箱时，工具箱可能暂时覆盖视口底部时间码/部分传输区（既有浮动工具箱行为，可拖动/收起或关闭画笔），未改布局。
- 审片可编辑标注但不改时间线结构；审片仍不可入轨/改片段/分离音频（T16 写入口收口保持）。
- Maya 验证为未连接 Maya 的本机状态、左键开关双向桥、右键设置页；未做真实 Maya 2018–2024 连接实测。打包版未单独实测真实 4K/EXR 大序列；无可视化验收视频/代码签名/自动更新。工程格式、设置、素材引用与 1.3.1 兼容。

### 1.3.2 发布产物

- 版本：源码 tag `v1.3.2`（annotated），commit `d599c2e344781ac4418f351d1c7e06aafe678f21`（基于 `v1.3.1`/`4f1aa57`；已发 tag 不改）；上一版 1.3.1 包已归档 `release/archive/`。
- 安装包：`release/1-2-Player-1.3.2-win64.zip`，**204,634,332 B（195.15 MB）**；SHA256 `a172f614fad4be8fdfb26c34086e526fbe0b1ffc5233a5d88133f03bb65745a7`；校验文件 `release/1-2-Player-1.3.2-win64.zip.sha256`；zip entries 120（badTop 0、forbidden 0，顶层仅 `1-2-Player/`）。
- GitHub Release：https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.3.2 （**id 486369139**；资产 `1-2-Player-1.3.2-win64.zip` id `895831746`，204,634,332 B，digest `sha256:a172f614fad4be8fdfb26c34086e526fbe0b1ffc5233a5d88133f03bb65745a7`；校验资产 `1-2-Player-1.3.2-win64.zip.sha256` id `895833991`，92 B，digest `sha256:bfd1c4a5b9e29e7fbaf88a3f46fc86af199a6e74016f78e421dbff74e25010e4`；两项 state 均 uploaded）。
- 手册：`docs/知识库/1-2-Player-使用手册-1.3.2.pdf`（21 章/62 页）与同名可打印 HTML；旧 1.3.1 手册归档 `docs/知识库/archive/`；CHANGELOG/发布说明/release README/开源发布清单/版本管理/推送前检查同源同步。
- 用户实机复验待用户确认；两条缺陷未关闭（实现者不自判）；P1 质量门禁未开工（须另行确认）。

# 1.3.1（2026-12-17，审片只读边界与导入修复）

> 修复版，基于 v1.3.0（commit `76662a1`）；源码 tag `v1.3.1`（本地发布提交）；zip/SHA256、commit 与 GitHub Release 链接见 `release/README.md` 与 `docs/更新公告/1.3.1-release-notes.md`（tag 后回填）。本补丁只修复审片导入与写入口收口并按用户实机复核反馈修订 UI，不改工程格式。

## 修复与变更

- **审片模式拖入/导入素材不再被拦、不再丢队列**：审片下从资源管理器拖入或“素材库 → + 导入素材”，导入弹窗默认选中「仅存入素材库」；保持默认确认后素材入库，时间线片段/轨道与画布尺寸/帧率/工程名不变，可一步撤销。弹窗不再只有一个选项。
- **切到剪辑并摆放**：审片弹窗也可直接选“自动落位/新建轨道/接续轨道/作为层”等落轨方式；主按钮变为「切到剪辑并摆放」，确认后自动切到剪辑（打开时间线）并执行摆放，素材不丢；落轨后即可在查看器/审片播放查看。仅入库则留在审片。
- **失败不丢素材**：`placeImportedSources` 返回带原因结果（`empty` / `forbidden-media-stage` / `need-timeline-edit`）；确认失败/权限拒绝时保留待摆队列、不重置意图，只有成功入库/摆放或用户主动取消才出队。
- **审片只读写入口收口**：新增共享能力表 `shared/capabilities.js`（审片 `media.stage` 可用、`timeline.edit` 不可；剪辑具备完整能力；legacy effects 保兼容），`modePermissions.ts` 统一派生；`placeImportedSources` 按 `target` 区分 `media.stage` / `timeline.edit`；`addClip`、`separateClipAudio`、`importAudioFromPath`、素材库双击/拖轨/分离音频、Timeline 审片落轨统一受门禁。审片下素材库搜索/筛选/重命名/清理未入轨仍可用，双击入轨等禁用并提示“切到剪辑后可…”。
- **U 实机复核反馈修复（2026-12-17）**：① 审片导入弹窗按上条改为全选项可用+一步“切到剪辑并摆放”；② 修复按 2/4 切多视口后再按 1 回单视口画面空白、必须拖进度条才显示（Viewer 仅在 canvas 尺寸真正变化时重设并 invalidation；实测切回即重绘）；③ 修复顶栏“+”导入菜单被查看器控件遮挡、只能看见第一项（`.topbar` 设层叠上下文 `z-index:60`；8 项全部可点）；④ 素材库卡片入轨按钮由 “+” 改为文字「入轨」，与顶部“+ 导入素材”区分。审片播放经实测正常（仅入库未落轨时自然没有新素材可播）。

- **流程落地**：AGENTS.md 写入变更分级（L0–L3，T16=L2 轻量）、独立复核、发布门槛（干跑+解压冒烟后才打 tag）、缺陷分级/stop-the-line、文档真相表等；ADR-0001 正式生效（Accepted），新增 ADR-0002（T16 A 方案范围）；台账新增结构化《T16 执行卡》。

## 验证

- 单元测试：12 个 node 脚本全过（新增 `tests/capabilities.test.js` 4 组）；`tsc --noEmit` 0 错；`vite build` 成功（入口 `index-BFDIVFVm.js` 620,422 B、CSS `index-BU_2JGqh.css` 138,306 B）。
- T16 E2E：`demo/tools/t16-verify.mjs` **49/49 checks、problems []、10 张截图、约 36s**（U1–U7 新交互、三处 UI 修复回归 + D1–D4；详见台账执行卡/结果 JSON）。
- 回归：U 反馈修订后的最新构建上 t6 67s、t6b 33s、t6c 15s、t7 48s、t8 46/46 278s、t9 23/23 93s、t10 12/12 44s、t11 46/46 44s、t12 39/39 24s、t13 76/76 35s、t14 59/59 194s、t15 43/43 12s、t16 49/49 36s 全过、problems []；12 个单测全过。
- 用户实机复核：2026-12-17 用户按旧版干跑包执行 U1–U6，六项均“与描述一致”；就 U1 弹窗仅一项、审片播放与 U4 三个 UI 问题提出意见 → 已修订并回归（见上）。修订点待用户复验；未参与实现的 agent reviewer 未派成（工具 auto-review 故障）。
- 发布：打包干跑 + 解压副本冒烟 → tag v1.3.1 → 正式 pack/zip/SHA256 → GitHub Release（发布时回填）。

## 已知限制

- 1.3.1 只落最小能力表（`media.stage`/`timeline.edit`）与 T16 范围；完整 `executeCommand`、统一写入口全迁移、`buildRenderPlan`、`schemaVersion` 等属 P2/P3，未在本版实施。
- 审片下“保存/另存工程”仍为既有行为（口径待定，本版不改）；素材库/待播/暂存概念命名未改。
- 未单独实测：打包版原生文件对话框、Maya 实机、真实 4K/EXR 大序列；无代码签名/自动更新。

### 1.3.1 发布产物

- 源码 tag `v1.3.1` → commit `4f1aa5721ba593d0ee6e2d591987d0d5a9522ec4`；远程 main 已推送至同一 commit。
- 发布包：`release/1-2-Player-1.3.1-win64.zip`（204,631,906 B / 195.14 MB），SHA256 `d3ba5241a9cb28171a9633c5eb204f5dc752ed9c316ab703be242df201fc0fef`；`.sha256` 同目录。
- GitHub Release：https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.3.1（id 485955806）；zip 资产 id 894483481（digest sha256:d3ba5241…），`.sha256` 资产 id 894493321。
- 手册：`1-2-Player-使用手册-1.3.1.pdf`（21 章 / 60 页）；旧 1.3.0 手册归档。

# 1.3.0（2026-12-17，开源反馈版）

> **已发布：1.3.0**。源码 tag `v1.3.0`，基线 1.2.5（`v1.2.5-open` / `f11e4ef`）。本版完成 T6–T15：用户 m00998 后 T6 视为验收通过；T6b/T6c 与 T7–T15 开发自测全部通过（T6–T15 合计 12 个 Electron 验证 harness、11 个单测脚本、typecheck 0、vite build 0），随 1.3.0 打包交付，待用户实机复测验收。用户 m00169 确认口径；用户 m01241 指示自主推进并中途自审；用户 m04083 指示「打包发版」。

- 发布产物：`release/1-2-Player-1.3.0-win64.zip`（195.14 MB / 204,623,616 B），SHA256 `d3301d77fd2ce12584e30d4af43be7b3a7e939f7344c56eb288909f1ac2b140e`；GitHub Release：https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.3.0（tag `v1.3.0`，资产 digest 与本地一致）；源码 tag `v1.3.0` = `76662a16525a85901a93ac9254a8f21e8be131dd`；打包版冒烟 13/13；手册 1.3.0（21 章 / 58 页）；发布说明见 `docs/更新公告/1.3.0-release-notes.md`。
- 主题：修复 `dark` 被白名单丢弃（实际回落 Orbit 浅色）。新增 `src-react/lib/theme.ts` 统一 `normalizeTheme`/`applyTheme`；夜间为 `data-theme="orbit"` + `data-tone="dark"`，设置页四主题与顶栏太阳按钮共用同一入口；顶栏太阳在“浅色 Orbit ↔ 夜间 Orbit”即时切换，从浅色/Maya 主题点击直达夜间；保存后重启保持。`index.html` 首帧前按 `p12.appliedTheme` 设 dataset，避免启动闪色。补齐 Orbit 深色的顶栏、导入菜单、检查器、时间线、轨道头、审片 dock、转码器等深蓝玻璃 token；调整 `SettingsDialog` 主题预览走 `applyTheme`。
- 轨道 M/S：恢复 Orbit 下被隐藏的静音/独奏按钮——视频轨只有 `M`（隐藏该轨画面并静音内嵌音频），音频轨 `S`+`M`；20×20 紧凑按钮、带状态 title/aria-pressed/muted 高亮，复用原 `toggleMute`/`toggleSolo` 可撤销；预览与导出的 muted/solo 语义未改（`activeClips`、`Compositor.trackAudioPercent`、`buildAudioPlan`）。
- 循环：恢复被 Orbit 隐藏的“导出范围（入点/全部/出点/清除）”；循环开启时播放头从范围外开始会先跳入导出范围，正放/倒放都在范围内回绕，整轨循环在尾部绕回且继续播放，关闭循环仍在尾部停住；🔁 按钮补齐 active 高亮与动态 title；`QueueDialog.play()` 前重置 `playDirection=forward`、`playbackRate=1`。
- 顶栏入口：导出左侧恢复 `+` 导入菜单（8 项：序列帧/批量图片/单张图片/视频/音频/FBX/PSD/律表 CSV）与独立 `转` 按钮（复用 `openTranscoder()` 打开或聚焦独立转码窗口），检查器素材 `+` 保留；移除重复的“格式转换…”菜单项；顶栏窄窗（1000×640）按钮/范围工具不溢出。
- 视口快捷键（T6b）：新增“视图切换”作用域与单视口 / 双视口 / 四视口（默认 `1` / `2` / `4`；`3` 空置并在设置页灰显小字说明）。编辑 / 审片 / 沉浸下生效；输入框、contenteditable、输入法组合（`isComposing`、`keyCode 229`）与 Ctrl 等修饰键组合不触发。快捷键设置可捕获改键、检测冲突（如空格已被“播放 / 暂停”占用）并恢复默认；`main/settings.js` 默认键补齐；旧用户自定义占用 1/2/4 的绑定按定义顺序优先，并由设置页冲突列表提示。
- 嵌套素材引用（T6c）：新增 `shared/sourceUsage.js`（+`.d.ts`、`tests/sourceUsage.test.js`）的 `collectUsedSourceIds` / `collectReachableSequenceIds`：从根轨出发递归可达嵌套序列、忽略孤儿序列；Inspector“未入轨”/“清理未入轨”/`removeSource` 三处共用。只被嵌套序列引用的素材不再标“未入轨”、`✕` 禁用、`removeSource` 返回 false；删掉内层片段后才变未入轨并可回收。
- PSD 覆盖确认（T6c）：`importPsd` 在读取/写层/清空工程前用 `window.confirm` 明确列出将被替换的素材、片段、嵌套/多画面序列、标注数量及会重置的轨道/审片序列/导出范围/撤销历史；取消时尚未解析、写层或 mutate，零副作用；确认后才重建 PSD 图层时间线。
- 剪辑布局/模式（T6c）：去掉 `custom` 作为持久模式；剪辑模式下方块开关只改 `showTimeline/showInspector`，不退出剪辑；进审片前把显隐/时间线高度/检查器宽度存到 `p12.editLayout` 快照，回剪辑（含刷新后）恢复；`applyWorkspace('edit')` 不再硬编码 400/318；旧 `custom/effects` 启动归一为 `edit`，审片模式刷新后保持且不被默认迁移把面板打开。
- 导出序列帧对齐 Maya（T7）：新增 `shared/sequenceNaming.js`（+`.d.ts`、`tests/sequenceNaming.test.js` 6 组）统一命名/帧映射表纯函数；`main/p1.js` 按计划落盘并新增 `previewSequenceExport` 预检、重名冲突在渲染前阻止（不再逐帧追加 `_002`），`main/main.js`/`preload.js`/`vite-env.d.ts` 暴露预检。
- 导出默认值（T7）：PNG/EXR/TIFF 默认 `<素材名>.0001.ext` 点号 4 位起（base 取最上层活动画面素材名，不是工程名；序列素材用集合名；无画面回退工程名），默认直接输出到所选目录第一层、不生成 CSV。旧 `numbered` 设置归一 `maya`；`legacy`（`frame_000001`）与 `original`（保留原图名）仍可在导出面板逐次选择；设置页“序列帧默认命名（PNG / EXR / TIFF）”三选一。
- 导出选项（T7）：`ExportDialog` 新增“序列命名 / 输出位置（直接目录，默认；新建子文件夹 `格式_工程名_时间戳`）/ 帧映射表（默认关闭，勾选才写 `frame_map.csv`，原 BOM+CRLF 两列格式）”，带预检“将写入：目录 · N 帧 · 首帧 → 末帧”与同名冲突红字、禁用开始；`folderStamp` 由面板生成并随预检/导出传递，确保子文件夹预览=实际目录；导出完成“打开”对序列打开目录；审片序列导出一并走该计划并统一 EXR/TIFF 的序列判定与 16 位深度。
- 画面镜像（T8）：`ClipTransform` 新增可选 `flipX/flipY`（旧工程缺省 false，不扩 `EffectPreset`）；`compositor.sampleClip/drawContain` 在平移+旋转后围绕画面中心 `scale(±1, ±1)`，预览、逐帧导出、审片分屏、嵌套、关键帧同源；单视频 MOV 直通守卫纳入镜像，带镜像自动回退逐帧合成。镜像独立于预设/重置（切换或重置效果不清镜像），每次切换单独入撤销栈。
- 画面镜像 UI（T8）：检查器“效果→画面”目标行下新增“画面镜像”水平/垂直两键（单击即切、不依赖选中预设；复用“自动/片段/整轨”目标；整轨=该轨所有非音频片段，全开→全关，否则全开；空轨/音频轨禁用）；Inspector“片段”页旋转字段下也提供同一对开关。整轨一次撤销/重做；提示随选择与目标切换清空。顺带修复 T6c 后 Orbit 剪辑模式下 effects/变换写操作被 `canEditEffects` 拦截、Inspector 变换控件全部 disabled 的回归（edit 与 effects 均可调效果参数，结构编辑仍仅 edit）。
- 效果页与深色走查（T8）：压缩 Orbit 效果页并隐藏与“效果”tab 重复的面板标题，10 张预设卡+镜像行+强度+提示+应用按钮在 1280×800 首屏完整可见（inspector 无滚动）；深色 Orbit 下序列帧片段（`.timeline-clip.images`）补深蓝底，不再出现亮白卡片；效果动作提示在切换选择/目标后清空。
- 时间线“秒+帧”（T9）：复用既有 `ui.timeDisplay` 新增第三值 `secondsFrames`（不新增设置入口、不改数据模型）；新增 `shared/timecode.js`（+`.d.ts`、`tests/timecode.test.js` 7 组）的 `formatFrames/formatSecondsFrames/formatSmpte/formatRulerLabel/pickRulerSteps/normalizeTimeDisplay`。设置→剪辑“时间码显示”三选项：纯帧数（Frame）/ 秒+帧（如 1s+12f，适合律表）/ 时间码（时:分:秒:帧）；时间线刻度与标注点提示共用格式化（24fps：36f→`1s+12f`、24f→`1s+00f`、0→`0s+00f`）。settings.json 与 localStorage 同步，启动时由设置恢复显示模式；旧 `frames`/`timecode` 行为保留，未知值回退 `frames`。
- 刻度步长自审修复（T9）：旧 `RULER_STEPS` 缺 3/4/6/8/15/20/30/40/60…，长序列半屏适配（120 帧 @ zoom≈4.87）时标签步长退化到 240，整条标尺只剩 0 一个标签；改为共享纯函数 `pickRulerSteps(zoom, minorPx=10, labelPx=56)`：标签步长取达到最小标签间距的最小候选、次刻度取能整除它的最大候选且达到最小次刻度间距。120 帧下每 12 帧一个标签（含 `1s+00f`、`1s+12f`）、每 6 帧一个次刻度；18 帧近景仍是每 2 帧标签/每帧次刻度；新增两组步长单测。
- 启动性能（T10）：反馈 1a「打开慢」先量后改。新增 `demo/tools/t10-bench.mjs`（1 次冷启预热 + 5 次中位数）与 renderer 分段埋点（`renderer.moduleEval/mount/firstPaint/settingsApplied/sessionChecked/sessionRestored`，走既有 `app:rendererLog`）。优化：`Viewer` 仅当工程含 FBX 片段时才 `lazy` 加载 `FbxLayer`（默认不再创建 three WebGLRenderer），`Compositor.fbxExport` 按需 `import("./fbxExport")`；`App` 的 Import/Export/Settings/Queue 四对话框与 `exportTimeline`/fbx/psd 改动态 import，`main.tsx` 五个工具窗入口 `lazy`（仅 URL 参数命中才加载）；`main.js` 将 `cache.cleanup` 从 `createWindow` 前移到 `did-finish-load` 后 1500ms 并写 `main.cacheCleanup {ms,budgetMB,remainingBytes}`。中位数（基线→优化后）：可交互 `.p1-shell` 466.1→421.7ms（−9.5%）、双 rAF 492.2→461.9ms（−6.2%）、`readyToShow` 339→307ms（−9.4%）、`renderer.mount` 270→240ms、`firstPaint` 280→251ms、`sessionChecked` 277→248ms；入口 JS 1,383,082→598,152 B（−57%），拆出 three.module 352.60 kB、fbx 280.30 kB、FbxLayer 25.13 kB、SettingsDialog 32.15 kB、ExportDialog 17.05 kB 等按需 chunk。
- 审片不挡画面（T11）：审片 dock 从 Viewer 内绝对定位浮层移出，改为 workspace 之后的独立一行（正常文档流，四视口不再压住下排画面/HUD）；`Viewer` 新增 `reviewMode`，审片时隐藏“性能/画笔/FBX”按钮、笔刷工具箱、绘制层与性能浮层，`viewer-hud` 去掉与 dock 重复的 `queue-hud`，画面工具条只留视口 1/2/4、视图开关、缩放、适配。dock 新增“收起/展开”：收起后只显示“审片 3/3 收尾 · 展开”紧凑胶囊，状态记本机 `p12.reviewDockCollapsed`（刷新保持），Alt+←/→ 切段仍可用。
- 真沉浸（T11）：Orbit `.immersive` 去掉外层 padding/圆角/边框/阴影/间隙，隐藏 `viewer-head` 与 `app-foot`，主监视器背景统一为 `#040a14`、画面区铺满；顶栏/传输条仍可鼠标贴屏幕顶/底边唤出、移开淡出，底部只唤出 scrub 拖动条，Esc 退出并恢复面板。自审修复沉浸时时间线/检查器已隐藏但 `splitter-v`/`splitter-h` 仍占 5px 导致画面右侧/底部有暗边的问题：隐藏两条拖柄，沉浸 shell 改 `position:fixed; inset:0`，并让 `html/body/#root` 在沉浸时 `overflow:hidden`。浅色/夜间沉浸均实测 1920×1080 满屏。
- 去“框套框”（T11）：浅色 Orbit 剪辑态主监视器改为一块深蓝“放映舱”——`viewer-pane` 用深色渐变/边框/阴影，`viewer-wrap` 融进舱内，标题、元信息、时间码、seekbar、播放键、速度/帧输入、hover 做深色适配；检查器与时间线仍是白玻璃卡，形成主画面优先的对比。夜间、审片与沉浸不重复套用。
- 1000×640 紧凑适配（T11）：`@media (max-width:1120px)` 下顶栏隐藏 Maya 状态/保存状态/fps/重复计数与分隔线、项目名限宽 128px、动作与窗口按钮收紧；传输条隐藏音量组、播放组/播放键/帧输入/速度下拉缩窄并禁止换行；HUD 不换行并隐藏编辑态 `queue-hud`。实测顶栏 978/978、传输条 623/623 无横向溢出，1280 宽布局不受影响。
- 查看器临时对比（T12）：反馈 10「RV 类似叠画面看不同处」，按 m00169 口径仅查看器临时看、不导出。新增 `src-react/lib/viewerCompare.ts`（`CompareMode='off'|'overlay'|'difference'`、`buildComparePlan`、`compareModeLabel`）；`Compositor.drawPreview` 仅在预览路径按计划取“当前帧最上层可见画面”与“其余可见层合成”：叠画面 50%=`round((上+下)/2)`、差值 ×4=`min(255,|上-下|×4)`；不改 `renderFull`/导出，不写 project/history/selection。至少两层才生效，单层自动回退普通画面；FBX、多画面拼合、标注暂不参与。
- 对比入口（T12）：`Viewer` 画面工具条“适配”后新增“对比”按钮（`data-compare-toggle`）与三项弹层（`data-compare-mode=off/overlay/difference`）+ 说明；开启后画面左上显示 `data-compare-badge`（对比·模式·上层 vs 其余层）。审片/深浅色保留，Esc 或点击外部关闭，沉浸隐藏。自审修复：1000×640 下弹层被 `.viewer-wrap overflow:hidden` 裁切、fixed 又被祖先 `backdrop-filter` 错位 → 改为 `createPortal(document.body)` + `position:fixed`，按按钮矩形定位并夹紧视口；1280×800/审片/深色样式不变。
- 素材与画布分离 + 导入摆放（T13）：反馈 6/14/11。Inspector 第 2 tab 改“画布”（只留画布/序列/裁剪，新增 `.library-entry` 卡片显示素材数/未入轨并可打开素材库）；素材管理统一到“素材库与待播”面板（顶栏“队列”改“素材库”；两 tab 素材库 / 待播序列，**不合并数据实体**，m00169 口径）。素材库支持搜索、类型筛选、仅未入轨、重命名、双击入轨、拖拽到时间线/轨道（类型不符拒绝）、清理未入轨；待播序列可上下移动/删除/按时间线重排（写 `reviewSequence`，一步撤销）。导入先入待播中转，再由 `ImportDialog` “导入摆放”确认：**作为序列**（按文件名自然排序，同一轨首尾相接）或**作为层**（每个素材一条新视频轨、同帧叠放，首项最上层）；落位支持**自动落位 / 新建轨道 / 接续到轨道 / 仅存入素材库**，带起始帧（1-based）与实时摘要；确认只记一步撤销，取消零副作用。自审修复：`placeImportedSources` 不再偷改画布——仅“未命名空工程首次入轨且非仅入库”才跟随首个素材尺寸/帧率，`library` 与已命名/有内容工程一律保持原画布。
- 超级键 / 色键抠像（T14）：反馈 4；m00169 确认=绿幕/蓝幕等色键抠像（类似 PR 超级键，非 AI 分割）。新增 `shared/chromaKey.js`（+`.d.ts`、`tests/chromaKey.test.js` 10 组）：绿 `#00B140`/蓝 `#0047BB`、容差（色距硬阈值）、柔边（smoothstep 半透明）、溢色抑制、自定义取色，4K 单测 56.5ms/帧。`ClipBase.chromaKey?`（可选，旧工程兼容，不进 EffectPreset）；`compositor.sampleClip/drawContain` 在统一绘制入口对 drawable 做 RGBA 色键，平移/旋转/镜像/裁剪/透明度/嵌套/模糊等效果后仍生效；`normalizeProject` 保留。Inspector 新增第 6 tab “抠像”（`ChromaKeyPanel.tsx`）：总开关、绿幕/蓝幕预设、自定义色、容差/柔边/溢色滑杆、清除抠像；复用“自动/片段/整轨”目标；整轨一次撤销；空音频轨空态说明。导出：PNG 等逐帧与预览同源（实测逐像素一致）；单视频 MOV 直通守卫纳入启用的 `chromaKey` → 回退逐帧合成；store 写入走 `canEditEffects` 门禁并可撤销。
- 批量改名（T15）：反馈 3；m00169 要求参考 zRenamer、做成跟转格式一样的独立功能。转码窗口新增第 5 个 tab “批量改名”（`TranscoderWindow.tsx` RenameView + `t15-rename.css`），与视频/音频/图片序列/图片格式并列。规则顺序：Maya 点号序列命名（`base.0001.ext`，位数可调；自动 base 去末尾数字/分隔符）→ 查找/替换（普通或正则、区分大小写，只作用主干）→ 大小写 → 加前缀/后缀 → 序号（起始/步长/位数/分隔符）→ 扩展名规范化；可重置。右侧实时预览（原文件名→新文件名、目标相对路径、逐项状态/原因、共 N 项/可执行/冲突）。默认**复制为新文件**（源不改），可选输出目录（保留目录结构）；冲突（Windows 保留字符、重复目标、目标已存在、同源、无变化、规则错、源丢失）默认阻止；可勾“跳过冲突项”只执行可执行项并提示跳过数；切换“直接重命名源文件”显示红色警示，执行前弹二次确认（列出旧→新，写明不保留原文件/不可撤销/不备份/不进回收站）。执行前主进程再次全量预检；复制用 `COPYFILE_EXCL` 不覆盖；失败逐项报告。纯函数在 `shared/renameRules.js`（`tests/renameRules.test.js` 29 项），主进程规划/执行在 `main/transcoder.js`，`preload.js` 5 API + `main.js` 5 个 IPC handle。
- 验证（T15）：`demo/tools/t15-verify.mjs`（PORT 9431，独立 userData/fixtures）→ `t15-verify-result.json`：**43/43 checks、failed 0、problems []、12s、12 张 `t15-rename-*.png`**；Maya 预览 `shot.0100/0101/0200.exr→shot.0001/0002/0003.exr`；非法前缀冲突红框阻止；复制到目录；1 冲突+1 跳过预览/执行；直接重命名红警示+确认弹窗；`node tests/renameRules.test.js` 29 项过。截图走查空态/预览/冲突/复制/跳过/警示/确认均正常。
- 验证（T14）：`demo/tools/t14-verify.mjs`（PORT 9460，userData `t14-userdata`、`t14-mov-userdata`，导出 `t14-export/{png,mov}`，素材 `t14-assets/`）→ `t14-verify-result.json`：**59/59 checks、failed 0、problems []、无 fatal、约 193s、10 张 `t14-*.png`**。绿幕预设后绿底→露底板 (30,80,220)，白/红/肤色保留，溢色块 spill 60→(180,184,120)；容差 25 使黄绿布显形；柔边 100 半透明；undo/redo；整轨一次撤销；音频轨空态无控件；蓝幕预设/清除；强杀恢复后抠像参数保留；PNG 导出 `green.0001.png/0002.png` 与预览 renderFull **maxDiff 0 / diffPixels 0**；MOV 基线走 direct（directBegin=1），带 key 回退 webcodecs 逐帧（ffmpeg 抽帧：绿条 [0,215,0]→[0,0,2]、红条保留 [253,0,0]）；`tests/chromaKey.test.js` 通过。
- 验证（T13）：`demo/tools/t13-verify.mjs`（PORT 9450，userData `t13-userdata`，素材 `t13-assets/`）→ `t13-verify-result.json`：**76/76 checks、failed 0、problems []、无 fatal、34s、12 张 `t13-*.png`**；真实 `importSingleImage` 入库；仅入库不改画布/轨道；作为层生成 2 新轨同帧叠放；接续轨落在所选轨末尾；作为序列按数字自然排序（seq_2 在 seq_10 前）首尾相接；素材库 5 卡/类型筛选/仅未入轨 2 卡/搜索/重命名/双击入轨/清理；拖放到错类型轨拒绝、拖入视频轨落在落点帧（start 25）；“素材库与待播”两 tab；待播重排写 reviewSequence 并可撤销；`library` / placement / 拖入后画布始终保持 640×360、24fps、名称不被素材名覆盖。
- 回归（T13/T14/T15 最终构建，2026-12-17）：11 个单测脚本全过（model、detectNaming、markerCsv、exposureCsv、outputPath、imageMeta、sourceUsage、sequenceNaming、timecode、renameRules、chromaKey）。在 T14/T15 最终构建上重跑全部 Electron harness：T6 67s、T6b 33s、T6c 16s、T7 48s、T8 276s（46/46）、T9 92s（23/23）、T10 44s（12/12）、T11 42s（46/46）、T12 23s（39/39）、T13 34s（76/76）、T15 12s（43/43）均 problems []；T14 193s（59/59）。
- 验证（T12）：`tsc --noEmit` 0；`node demo/tools/out/build-now.cjs`（vite）0（入口 `index-Crstp-A8.js` 604,332 B、`index-BPjPC4cP.css` 123,503 B、`dist-BK0FL_7B.js` 352,955 B，其余按需 chunks 带新 hash）；9 个单测脚本全过；`demo/tools/t12-verify.mjs`（PORT 9440）→ `t12-verify-result.json`（fatal 无、problems []，39/39 checks，13 张 `t12-*.png`）：4 纯色层种子（上层 A=(120,100,80)、中层 B opacity .5、下层 C、muted 洋红轨忽略）实测 preview 中心 5 点——基线 A、叠画面 (85,75,83)、差值 (255,200,20)；开对比/切换前后 project JSON、history、selection 不变；差值开启时真实导出 `top.0001.png/top.0002.png` 中心仍为 (120,100,80)（等于基线及 renderFull，不等于对比像素）；单层帧回退 A；审片保留且像素正确；深色 / 1000×640 弹层完整在视口内；对比全程无运行错误。回归 T6（66s）、T6b（33s）、T6c（14s）、T7（48s）、T9（93s，23/23）、T10（44s，12/12）problems []，T8（277s）46/46、T11（42s）46/46。
- 验证（T11）：`tsc --noEmit` 0；`vite build` 0（入口 `index-3LlvHDt0.js` 598,960 B、`index-DfS6z1Tl.css` 119,287 B）；9 个单测脚本全过；`demo/tools/t11-verify.mjs`（PORT 9430）→ `t11-verify-result.json`（fatal 无、problems []，46/46 checks，14 张 1280×800 / 1000×640 / 1920×1080 `t11-*.png`）：审片 dock 在 viewer 下方且与 HUD 无交叠、只留画面工具栏、无可视化编辑控件；收起→刷新保持→展开；四视口/双视口/单视口快捷键仍生效；Alt+→ 到 frame 48 中段 2/3、Alt+← 回 frame 0 开场 1/3；沉浸 1920×1080 wrap=innerW/H、无头/底/时间线/检查器/dock、背景 rgb(4,10,20)、贴边顶栏与底部 scrub 唤出、Esc 退出；深色沉浸 tone=dark 且贴边顶栏可辨；1000×640 编辑/审片 chrome 无溢出。T6/T6b/T6c/T7/T8/T9/T10 回归重跑全绿、problems []。
- 验证（T10）：`tsc --noEmit` 0；`vite build` 0（`index-D1VurIvo.js` 598.15 kB 入口、`index-DUC78xZO.css` 112.17 kB、`dist-BK0FL_7B.js` 352.96 kB）；9 个单测脚本全过；`demo/tools/t10-verify.mjs` → `t10-verify-result.json`（fatal 无、problems []，12/12 checks）：默认启动 `.fbx-layer` 为 0；设置/导出/队列弹窗懒加载可开关；`openTranscoder()` 独立窗正常；导入 `Samba Dancing.fbx` 后 `.fbx-layer` 延迟出现、`t10-fbx-lazy.png` 可见人物骨骼、FBX PNG 导出 2 帧 `Samba_Dancing.0001/0002.png` 成功；`main.cacheCleanup` 日志 `ms:3, budgetMB:4096, remainingBytes:0`。T6/T6b/T6c/T7/T9 回归重跑 problems []，T8 46/46 重跑全绿。
- 验证（T9）：`tsc --noEmit` 0；`vite build` 0（`index-EQAPVAKF.js` 1,382.31 kB、`index-DUC78xZO.css` 112.17 kB、`dist-Doif_Vn3.js` 352.94 kB）；9 个单测脚本全过；`demo/tools/t9-verify.mjs` → `t9-verify-result.json`（fatal 无、problems []，23/23 checks，7 张 1284×832 `t9-*.png`）：旧设置默认 `frames`（0f…120f）；设置里选秒+帧后刻度 `0s+00f、0s+12f、1s+00f、1s+12f…5s+00f`，标注提示 `1s+12f · 律表标注`/`1s+00f · 整秒`；store/localStorage/settings.json 三处同步；夜间深色刻度可读；切回时间码显示 `00:00:01:12` 旧行为；把 localStorage 改回 `frames` 后正常退出重启仍由 settings.json 恢复 `secondsFrames`。T6/T6b/T6c/T7 回归复跑全绿。
- 验证（T8）：`tsc --noEmit` 0；`vite build` 0（`index-r8yaAB0M.js` 1,380.52 kB、`index-DUC78xZO.css` 112.17 kB、`dist-B_iF4Udz.js` 352.94 kB）；8 个单测脚本全过。`demo/tools/t8-verify.mjs` → `t8-verify-result.json`（fatal 无、problems []，46/46 checks，12 张 `t8-*.png`）：四象限像素方向（基线/水平/垂直/双向）、整轨一次撤销与全开→全关、模糊/灰度/重置保留镜像、旋转180°+镜像、透明度 0.5、关键帧、仅外/仅内/内外嵌套镜像、保存→强杀→恢复保留、音频空轨禁用、PNG 导出 6 帧 `mirror-quad.XXXX.png` 直接目录无 CSV 且预览=导出 `maxDiff 0 / diffPixels 0`、MOV 基线直通 1 次而镜像回退 WebCodecs 逐帧（ffmpeg 抽帧：基线左红右青、镜像左青右红）、t6/t6b/t6c/t7 回归重跑无 fatal/problems。
- 验证（T7）：`tsc --noEmit` 0；8 个测试脚本（model、detectNaming、markerCsv、exposureCsv、outputPath、imageMeta、sourceUsage、sequenceNaming）全过；`vite build` 0（`index-DiDI18KB.js` 1,376.25 kB、`index-DEgeQnOl.css` 108.89 kB、`dist-BGQ_u0tE.js` 352.94 kB）。Electron+CDP `demo/tools/t7-verify.mjs` → `t7-verify-result.json`（fatal null、problems []，10 张 `t7-export-*.png`）：素材名 shot_010（工程名 T7 序列导出自测）直接目录仅 `shot_010.0001.png`…`.0006.png`（640×360，无子目录无 CSV）；勾选 CSV 后 6 帧+`frame_map.csv`（BOM、CRLF、`输出文件,时间线帧` 与 6 行映射）；冲突时禁用且原文件 mtime/size 不变；子文件夹仅一层 `PNG_T7_序列导出自测_20261217_003850` 内 6 帧无 CSV；legacy `frame_000001.png`…、original `shot_010_0001.png`…、EXR `shot_010.0001.exr`…均正确落盘；`t6/t6b/t6c` 回归 problems []。
- 验证（T6/T6b/T6c）：`tsc --noEmit` 0；`tests/model.test.js`、`detectNaming`、`markerCsv`、`exposureCsv`、`outputPath`、`imageMeta`、`sourceUsage` 全过；`vite build` 0。Electron+CDP 自测：`t6-verify.mjs`（mainError/restartError 空、problems []，含队列从 2× 倒放进入重置为正向 1.00×）、`t6b-verify.mjs`（error null、problems []；编辑/审片/沉浸 1/2/4，输入框/IME/Ctrl 不触发；空格冲突提示；双视口改 F2 后 F2→2、旧 2 不再切；10 次审片↔剪辑恢复 380 宽/两栏；审片刷新保持；light 主题时间线高 150→206 往返保留）、`t6c-verify.mjs`（嵌套引用保护/孤儿清理/内层删除后可回收；PSD 取消零副作用、确认导入 4 层；`sourceUsage` 单测 4 组）。结果在 `demo/tools/out/t6*-verify-result.json`，截图 `demo/tools/out/t6*.png`。
- 已知/未做（T7）：未打包（`dist/1-2-Player` 仍为旧 1.2.5 包）；T6b/T6c、T7 待用户验收；未在 Maya 实机导入（按 Maya 点号命名规则 + 落盘文件名断言）；TIFF 与审片序列导出未单独 E2E（与已测分支共用同一计划/落盘路径）；旧 `numbered` 磁盘值不主动回写，读取/保存时归一；依赖旧 CSV 的外部脚本需在导出面板勾选帧映射表。T6c：PSD 接受分支控制台残留 1 条 `ERR_FILE_NOT_FOUND` 日志（不影响 4 层导入/成功提示，原因待查）；审片模式循环回环与真实导出文件静音未单独实机验证。T8：1280×800 下 Inspector 片段页“镜像”行位于旋转字段下方，需检查器内滚动；裁剪框 overlay 原本不跟随缩放/旋转，未跟随镜像；FBX/审片四格镜像未单独 E2E；后台被遮挡窗口的 CDP 截图滚动后可能有残留像素；`t8-verify` 启动后用 PowerShell 置顶窗口并临时设为 1300×840（内容区 1284×832）强制重排重绘后截图一致清晰（最终 46/46 仍通过，12 张截图为 1284×832），非产品样式缺陷。T9 限制：Viewer 顶部/传输条的 SMPTE HUD 未改（本阶段仅时间线刻度与标注提示）；小数帧率秒+帧按四舍五入后的整数帧率切分（SMPTE 原逻辑不变）；未打包、未在打包版复测。T10 限制：基准为开发 runtime + 本机 SSD + 新鲜 userData 的 1 预热 + 5 次中位数（非 10 次 10 冷启 p50/p90）；未测打包版/冷盘/低配机；未关闭 sourcemap（开发验证需要）；新鲜缓存下 `cache.cleanup` 仅 3ms，延迟收益主要在大缓存/慢盘场景，本基准无法量化；`renderer.*` 为 `performance.now()` 相对值；未打包、未在打包版复测。T11 限制：去“框套框”与沉浸/窄窗紧凑规则仅覆盖 Orbit 主题；≤1120px 时隐藏传输条音量滑块、编辑态审片队列 HUD、顶栏 Maya/保存状态与 fps（静音可用快捷键或检查器音频页，审片段信息在审片 dock）；四视口未指定片段的槽位仍显示“无对应轨道”（沿用既有行为）；未在打包版复测。T12 限制：对比仅作用于主视口预览（多视口附加槽仍按原合成）；FBX、多画面拼合、标注不参与；至少两层可见画面才有叠/差效果；对比状态不持久化（刷新/重开恢复关闭）；查看器↔剪辑器边界沿用“审片=画面优先、剪辑=参数编辑”，不新增第二套查看器模式；未在打包版复测。T13 限制：统一面板为两 tab 不合并素材/待播实体；素材库按需打开，不再常驻右侧；导入先入待播中转，不确认摆放不会落轨；待播重排会重建 reviewSequence（原先手调的分屏/转场设置需重设）；窄窗（≤1120px）顶栏隐藏素材库入口（可经检查器画布 tab 打开）；仅验证拖放到时间线既有轨与类型拒绝，未做跨窗口系统文件管理器拖入的摆放确认（系统拖入仍走待播→点击/双击入轨）。T14 限制：色键为 CPU RGBA 逐像素（视频/嵌套等非图片每帧处理、不缓存；4K 单测 56.5ms/帧，未测真实 4K 视频端到端）；柔边过大（如 100）会使接近键色的主体/白色一起半透明，建议 10–30；键色为纯色距离模型，不含复杂溢色/边缘去污或多键叠加；E2E 覆盖序列帧合成与单视频 MOV 直通守卫，FBX/嵌套/审片四格未单独实测；带透明通道的 PNG 需配导出透明背景；无 Maya 实机验证。T15 限制：序号按当前列表顺序（非按文件名数字自动补零）；Maya 规则只自动去 base 末尾数字/分隔符，复杂命名需配合查找替换/前后缀；查找替换仅文件名主干、不支持多组/目录改名；直接改名仅同盘 rename（跨盘报错不迁移），不检测文件占用；改名列表无撤销、执行中不可取消；不备份/不进回收站；全部冲突且勾“跳过冲突项”时按钮为“没有可执行的项”（banner 仍为阻止文案，功能正确）；未在打包版复测。

# 1.2.5-open

- 合规发布：源代码固定为 `v1.2.5-open`（含 1.2.5 功能代码与本轮许可文件），二进制从该 tag 重新构建；`BUILD_INFO.txt` 增加 `source_tag`/`source_commit`。
- 许可统一为 GPL-3.0-only：`package.json`、`NOTICE`、README、安装包 `package.json` 一致；补充 H.264 专利提示与 7 天源码提供说明。
- FFmpeg 精确信息入包：`FFMPEG-BUILD-INFO.txt` 记录 6.1.1-full_build、完整 configuration、源码/构建脚本/libx264 链接与 ffmpeg.exe SHA256。
- 补齐 `CONTRIBUTING.md`、`SECURITY.md`、issue/PR 模板与 Windows CI；`THIRD-PARTY.md` 更新到 1.2.5，并登记 Samba Dancing.fbx 的 CC0 来源与测试数据说明。
- 无功能/交互变更；P1–P3 的 1.2.5 功能内容见下节。

# 1.2.5

- P1 可读性：工程名 chip 加完整 title/省略，顶栏中间区 138px；浅色系小字统一到 #5b7085（普通 5.12:1、浅灰底 4.63:1），深色 HUD 保持浅色。
- P2 交互：审查模式只保留播放器并新增底部审片 dock（段号/名称/上一段/下一段/队列），启动恢复不再覆盖用户刚选的模式；4 视口无轨道格只显示空态，修布局切换后主/对比画布不重绘。
- P2 信息：效果库 10 张卡说明/目标提示提升到 10.5px；效果目标恢复“自动/片段/整轨”三态显式覆盖，默认自动；导出编码器/编码管线收进“高级设置”，移除重复路径行；检查器增加底部滚动渐隐。
- P3 细节：去掉顶栏重复分隔线；焦点环统一为 2px 靛蓝；隐藏无效的 solo/mute；顶栏不再重复“导入”，保留检查器“素材 +”入口。
- 验证：`tsc --noEmit` 0；`tests/model.test.js` 8 项、`tests/detectNaming.test.js` 9 项通过；Vite build 0。

# 1.2.4-beta.48

- 顶栏按设计收尾：Maya 状态在前，打开/保存/已保存/主题切换/设置/队列/导出依次排列；置顶、最小化、最大化、全屏、关闭顺序修正。
- 主合成由下拉选择改为按钮；点击打开检查器工程页并滚动到“多画面拼接”，从右栏选择多画面。
- 素材导入从顶栏移到检查器“素材”标题的 +；菜单包含原有 9 种导入方式，支持点外部/Esc 关闭；顶栏保存后显示“已保存”。
- 项目标题改为状态点 + 名称 + 帧率的 chip；队列文案改为“队列”。
- 修复素材标题被 Orbit 隐藏规则误伤、导入菜单被检查器内容覆盖、检查器滚动落点被顶部 tabs 遮挡。

# 1.2.4-beta.47

- Orbit 精确时间线工具栏：吸附 / 撤销 / 分割 / 删除 / + 视频轨 / + 音频轨，右侧缩放。
- 同步恢复 Focus 固定布局：52 顶栏、20 查看器头、44 传输条、198 时间线、112 轨头、32 行高、24 片段、28 检查器顶栏、14 状态栏。
- 移除主监视器左侧工具轨与相关样式，恢复无 rail 的 stage + 318 检查器结构。
- Inspector 选中片段增加摘要卡，隐藏旧“所有片段”列表；Orbit 顶栏隐藏帧计数并对齐。

## 1.2.4-beta.46

- 撤销 beta45 误加的左侧工具轨：设计文件本身已隐藏 rail，Focus 变体又把它打开，属回归；产品删除 ToolRail 组件/样式/引用。
- 按设计固定骨架逐项恢复：app 10/8、top 52、viewer-head 20、transport 44、timeline 198、轨头 112、行高 32、clip 24、检查器顶栏 28、footer 14；默认窗口 1280×800。
- 顶栏动作右对齐并隐藏帧计数；时间线导出范围/冗余控件在 Orbit 下隐藏；片段摘要卡使用真实缩略图，视频无缩略图时保留类型占位。
- 已知：760 高度四轨仍需内部滚动；时间线工具栏保留产品动作（吸附/分割/删除等）；开发运行时启动崩溃仅影响 dev，packaged 正常。

## 1.2.4-beta.45

- 按 Glass Orbit 设计重做工作区结构，不再只是换色：新增 54px 左侧工具轨（选择/裁剪/视图/画笔/适配）、查看器卡头与卡内控制条、顶栏 brand→项目→模式→右侧动作→窗口重排。
- 检查器采用 Orbit 紧凑字段与片段摘要卡（真实缩略图/类型占位）；时间线改为 280px 卡、40px 行高、150px 轨头，Orbit 下隐藏导出范围与冗余工具，四轨可见。
- 顶栏隐藏帧计数、动作组右对齐；主合成选择改为深色胶囊；Orbit 下检查器加细滚动条。
- 已知：760 高度 4 轨以上仍需内部滚动；效果卡描述最多两行；开发运行时启动崩溃问题仍只影响 dev，packaged 正常。

## 1.2.4-beta.44

- 新默认主题 **Glass Orbit**：浅色玻璃工作区、48px 圆角顶栏、深色查看器、白色检查器/时间线卡片；保留暗黑/Maya 蓝灰/浅色主题。
- 顶栏只保留“审片/剪辑”两模式，移除重复的“保存布局”；Maya、置顶、全屏、最小化、最大化、关闭收进右侧窗口区；首次加载默认打开时间线与检查器（检查器宽 318）。
- 效果库整合进 Inspector“效果”页：10 个画面效果双列卡片；删除“片段/轨道”目标按钮，点片段即片段、点轨道头即整轨，单一“应用到片段/整轨”按钮；整轨应用一次撤销。
- 修复 Orbit 下导出按钮竖排、窗口按钮拥挤、pin 图标颜色、模式胶囊样式、空态文字对比度。
- 已知：1280×760 下 3 轨以上时间线需在内部滚动；效果卡描述最多两行。

## 1.2.4-beta.43

- 修复 T3 集合层级切换后查看器停在首帧黑：进入/退出集合时清空预览缓存键强制重绘；视频首帧就绪后再捕获；递归检查集合内视频 pending，避免把未就绪黑帧写入上一帧缓存。
- 修复时间线纵向滚动：恢复 8px 可见滚动条；3 轨以上可下滑，不再被隐藏滚动条卡住。
- 验证：`t3-multilevel-paused.mjs` 拖回首帧后 viewer 彩色、`problems:[]`；`t2-track-test.mjs` 滚动 `scrollHeight 242 > clientHeight 169`、`scrollTop 0→73` 可下滑。

## 1.2.4-beta.42

- T1b：标注分层（前景/背景）、每帧 Hold 持续帧、洋葱皮预览（仅暂停、导出不含）、每帧独立撤销；画笔工具箱与独立 OS 窗双向同步图层/不透明度/持续/洋葱。
- T2：画面效果新增模糊/去色/暖褐；效果库可作用于单个片段或整条轨道；轨道头/轨道空白支持拖放应用；音频轨批量淡入淡出；一次撤销整轨。
- T3：集合支持多层进入（第三层及以上），同一主时间线、同一套拖动/裁剪/分割/删除/加轨/缩放/吸附/撤销；标签栈显示路径。
- T4：多画面集合支持每格音量/淡入淡出并参与预览与导出；修复单路音频 filter 语法导致的导出流错误。
- 已知：T3 暂停在 frame0 偶发首帧黑、两轨以上纵向滚动受限；beta43 已修复，见上。

## 1.2.4-beta.41

- T1：画笔改为应用内浮动工具箱，支持左右停靠/自由拖动/收起/F8/位置记忆；直接在当前播放帧绘制，不再进入全屏画布再“应用”。
- T1b：新增真正独立 OS 画笔窗口（286×430、alwaysOnTop、`?brush=1`）；工具/颜色/粗细/撤销通过 IPC 同步，主画面直接落笔；关闭后应用内工具条恢复。前景/背景层、Hold、洋葱皮、每帧独立撤销仍未做。
- T2：效果库从 modal 改为检查器“效果”标签侧栏；查看器缩窄让位，画面/音频/转场分类、应用、拖拽保留，不再遮挡画面。
- T3：二级集合改为**同一主时间线**的 scope 切换，删除第二套嵌套编辑器；根/集合共用拖动、裁剪、分割、删除、加轨、缩放、吸附、右键、撤销；标签只负责 scope/面包屑。
- T4：多画面“用选中片段拼接…”支持生成集合单轨，集合内每条源片段独立轨道，双击进入同一主时间线编辑；2/3/4 段分屏预览/导出复用同一 compositor。
- T5：修复 DNxHR HQX MXF 导出权限问题；临时文件写输出目录，`dnxhr_hqx/yuv422p10le` + PCM 48k，实测 640×360/24fps/2s 可播放。
- 修正：beta40 所述“独立画笔窗口”实际是整窗背景画布+应用，不是 OS 浮动工具窗；本版 T1/T1b 才按 RV 的浮动工具 dock + 直接落笔方式重做。

## 1.2.4-beta.40

- 新增独立画笔窗口：可把当前帧作为背景，绘制画笔/直线/箭头/矩形/椭圆，应用到时间线；主窗口只保留入口与结果。
- 导出新增 EXR 16-bit 浮点序列、TIFF 16-bit 序列；输出目录内生成命名帧与 `frame_map.csv`。已知 DNxHR/MXF 在 FFmpeg 写缓存时被系统拒绝，本版不暴露入口，避免误选失败。
- 多画面构图支持“用选中片段拼接…”：至少选中两个片段后从检查器打开，构图窗口用选中片段作为可选区域来源；可选生成集合单轨仍未实现。
- 集合单轨支持双击进入内层浏览与面包屑导航，可解散当前集合；这是层级浏览，不是可拖拽编辑的二级时间线。
- 效果库支持把画面/音频效果卡拖到时间线片段上应用。

# 更新日志

## 1.2.4-beta.39

- 审片模式收敛为“播放画面为主”：隐藏时间线与检查器，播放进度与控制在窗口底部固定，不再随画面/面板伸缩。
- 时间线默认半宽适配（最长片段不超过可视宽度一半），预留右侧空位；保留“半宽/全宽”切换。
- 顶栏去掉 ⋯ 菜单，独立“保存布局”“效果库”；清理重复分隔与重复入口；效果模式并入效果库。
- 双击时间线高度条在 240/480 两档切换。
- 片段/轨道右键支持链接音视频、解除链接；音频轨白线可直接拖动调节轨道音量。
- 新增统一效果库（画面/音频/转场分类），支持选中片段应用与拖放。
- 集合单轨支持多层嵌套、右键合并/解散；新增内层轨道展开与选中。
- 导出新增 H.264 MP4 容器（MP4 走既有逐帧管线，编码仍为 H.264/AAC）。

# 更新日志

## 1.2.4-beta.38

- 转场音频改为真正的交叉淡化：转场窗口内同时播放上一段末尾 N 秒与下一段头部，使用等功率 qsin 曲线，消除切点音量凹陷。
- 预览与导出一致：预览按画面转场进度对两段视频音频做 cos/sin 增益；导出为上一段尾部复制一条 tail 音轨，与下一段头部重叠混音。
- 修复逐条音频先 apad/atrim 导致延迟后的 tail 被截短、听不到的问题；改为在最终混音后统一补静音到总时长。
- 验证：两段 440Hz/880Hz 素材 dissolve 12 帧，导出 2.50s；转场窗口 RMS 稳定在 0.093 左右，440 与 880 同时存在并此消彼长；复合音频 880/440 比仍为 0.498。
- 预览验证：转场期间两段视频音量按 cos/sin 包络从 1 到 0 / 0 到 1；转场结束后暂停 `__trans_` 克隆视频，避免残留音轨重复播放。

## 1.2.4-beta.37

- 分屏音频增强：每个分屏格可设音量 0–200%、淡入/淡出帧数；预览与导出共用同一份分屏工程，导出按格混音。
- 同一片段被放进多个分屏格时，只保留第一格的音频，避免同源叠加导致音量翻倍。
- 转场类型增加左滑、右滑、划像、白场；转场时音频在切点做淡出/淡入，减少爆音。
- 修复分屏格的音频参数在工程恢复时被丢弃的问题。

## 1.2.4-beta.36

- Maya 加固：启动时把 `p12_bridge.py` / `playbacktool_bridge.py` 自动复制到 `%APPDATA%\\1-2-Player\\maya`（内容变化才覆盖），设置页启动命令指向用户目录。
- 设置 → Maya 同步新增「脚本与诊断」：显示脚本路径、端口文件、拒绝连接次数、每个客户端的地址与空闲时间；提供「复制自检命令」「刷新诊断」。
- `p12_bridge.selfcheck()`：输出模块/脚本/Python/端口来源/实际端口/连接状态/Maya 版本/commandPort 列表，Py2.7/3 兼容。
- 修复日志器缺少 `warn` 导致的桥接拒绝分支异常。

## 1.2.4-beta.35

- 反馈 #14：把「时/查」开关从顶栏移到播放器下方传输条，紧挨导出按钮；顶栏只保留业务按钮。
- 反馈 #17：Maya 双向桥改为端口文件优先、单活连接（已有活跃连接时拒绝新连接并回执）、按 socket 独立 watchdog；脚本启动命令不再写死端口，避免旧脚本与自动顺延端口互相顶。
- 反馈 #19：视口工具栏新增 FBX 显示/隐藏开关，隐藏时暂停 FBX 渲染层，状态记忆到 localStorage。
- 修复日志器缺少 warn 导致桥接拒绝分支异常。

## 1.2.4-beta.34

- 修复窗口置顶按钮：移除 Windows 上不稳定的 screen-saver 层级，切换只设置/清除 topmost，并以系统实际状态回写设置；关闭置顶后不再出现「常驻最下层」。
- 顶部聚焦时仅在设置开启且当前未置顶时补一次，避免与手动关闭打架。

## 1.2.4-beta.33

- P4 混合回归：转场 + 左右分屏 + 四宫格 + 九宫格混排导出验证通过，总时长、顺序、颜色均正确。
- 分屏段与转场的边界统一：分屏段本身不参与转场，紧邻分屏段的前后普通段自动禁用转场；构建器禁用对应下拉，审片计划在生成时丢弃这类无效转场，避免“界面显示叠化、导出却硬切”的假承诺。
- 新增 `demo/tools/p4-mixed-test.mjs` 回归脚本，覆盖 1.5s 转场混合、2.6s 左右分屏、3.9s 四宫格、5.5s 收尾段。

## 1.2.4-beta.32

- 沉浸全屏浮层（反馈 #21）：沉浸态只保留画面，顶栏与传输条改为覆盖式浮层，不改变画面尺寸；鼠标贴顶 80ms 浮出顶栏，贴底只浮出细进度条（当前/总时间码 + 可拖动 seek），不再出现播放按钮列。
- 鼠标离开屏幕边缘 300ms 收起，贴边停留 1200ms 自动收起；Esc 仍可退出沉浸。
- 修复沉浸态底部仍会露出完整传输条的问题。

## 1.2.4-beta.31

- P4d 九宫格分屏：审片序列分屏构建器新增“九宫格（取前 9 段）”，自动取序列前 9 个非分屏片段；播放/导出按 3×3 网格合成，单格尺寸/水平/垂直调节继续生效。

## 1.2.4-beta.30

- P4c 四宫格分屏：审片序列分屏构建器新增“四宫格”，可选四个片段；播放/导出把四个格子放到左上/右上/左下/右下，单格调节沿用尺寸/水平/垂直。
- 分屏复合段现支持 h2/v2/grid2x2 三种布局。

## 1.2.4-beta.29

- P4b 分屏单格调节：审片序列的分屏段新增“调节”入口，可逐格改尺寸 10–200%、水平/垂直 -50–50，预览与导出实时生效。
- 修复 `setReviewSequence` 丢失 `composite/transition` 字段，QueueDialog 的转场选择与分屏数据现在能真正写入工程。

## 1.2.4-beta.28

- P4a 分屏对比：审片序列面板可用两个片段新建左右/上下分屏段；播放与导出把两格展开成独立轨道，按半幅缩放并排/上下合成，序列总时长取两段较短者。
- 分屏段沿用审片序列顺序、HUD 段计数与导出管线；转场按钮对分屏段禁用。
- 复合段数据支持每格 scale/x/y，当前界面用布局默认值，细调留待 P4b。

## 1.2.4-beta.27

- P3 段间转场：审片序列每段可设入点叠化/黑场与帧数，播放与导出共用同一过渡工程，序列总时长不变。
- 审片序列面板新增转场下拉与帧数输入；过渡预览使用双片段 transitionIn 合成。

## 1.2.4-beta.23

- P1 审片序列：工程级 reviewSequence，播放/预览/导出同源；HUD 显示段号、段内与序列进度。
- 审片序列面板取代旧串播：拖拽/上下重排、按时间线重排、失效段显式提示。
- 播放中 B 分割不暂停并同步拆分序列；Ctrl+B 备用；Alt+↑/↓ 重排当前段之后生效。
- 音视频链接（#22）：分离音频自动链接，移动/裁剪/分割/删除同步，可解除或重新链接。
- 逐帧快捷键改为 OS key-repeat，修复快速连按丢步/多跳；默认 B 分割、S 关键帧。

## 1.2.4-beta.22

- 时间线底部条改为 PR 语义的纯滚动条：滑块宽度和位置严格等于「可视帧数 / 总帧数」，去掉 10% 尾部与 1.12 适配余量。
- 拖滑块中间只平移；拖左端只改可视起点、拖右端只改可视终点，另一端帧号保持不动。
- 滚轮以鼠标帧为锚点缩放，缩放范围从「整条序列刚好铺满」到 64×，不再额外留白。
- 播放时按页跟随播放头（越过可视区 90% 翻页，倒退贴左）。
- 外观保持不变：仍为 22px 金色/深色条、中间握把与两端抓手，仅底层映射变化。

## 1.2.4-beta.21

- 修复：FBX 360° 环绕点开后拖拽无反应。根因是 .fbx-layer 默认 pointer-events:none，OrbitControls 收不到指针事件；进入环绕时给图层与 canvas 打开指针事件。
- 修复：环绕时滚轮冒泡到播放器速度/视口缩放。现在滚轮在 FBX 画布内由 OrbitControls 缩放，并阻止冒泡；实测拖拽改变相机角度、滚轮缩放，播放速度保持 1×。
- 兼容正交相机：环绕不再只接受透视相机。

## 1.2.4-beta.20

- 修复：FBX 的 360° 环绕按钮被视口右上角控件遮挡；按钮移到视口右下角，并且仅当当前帧有 FBX 片段时出现。
- 改进：检查器 FBX 说明补充“点右下角 360° 自由环绕、拖拽旋转、滚轮缩放”，同步更新使用手册的导出说明。
- 验证：FBX 会话中按钮位于视口右下角（x≈1226/y≈608），点击后拖拽可改变相机角度与缩放。

## 1.2.4-beta.19

- 新增：FBX 片段进入导出。导出时用独立离屏 WebGL 渲染器把 FBX 按当前帧/动作/摄像机/显示模式渲染为透明画布，再按片段裁剪、变换、不透明度与混合模式合成到 PNG/MOV。
- 修复：FBX 动作名称为空时未创建 AnimationAction，导致导出始终 T-pose；现在空名称回退到第一条有效动画。
- 验证：Samba Dancing（104 骨骼/2 网格）PNG 透明导出四角 alpha=0、中心角色像素可见；17.2s MOV 导出第 2s/8s 帧姿态不同，动画随帧推进。

## 1.2.4-beta.18

- 新增：图片序列支持 EXR / DPX。主进程解析 dataWindow（EXR）与 DPX 头尺寸，自动强制生成 WebP 代理；预览与导出都使用代理，解决浏览器无法解码专业格式的问题。
- 改进：EXR / DPX 的导出不再回退原始文件，导出 PNG/视频时按代理像素输出（8 位 SDR，代理最长边默认 1920，可在设置调整）。
- 新增：EXR / DPX 元数据单测（尺寸、alpha 标记）。
- 验证：EXR 320×180 与 DPX 320×180 序列恢复后主界面可见、导出 PNG 全画面非黑；代理 3 张/序列生成成功。

## 1.2.4-beta.17

- 新增：安全模式。启动时按住 `Shift`（或传 `--safe-mode`）关闭硬件加速、跳过会话恢复与 Maya 连接，用默认窗口启动，便于排查启动崩溃；界面左下角显示“安全模式”。
- 启动器日志记录 `safe=1/0`，便于反馈排查。

## 1.2.4-beta.16

- 新增：窗口位置/大小记忆（多屏越界自动回退到可见区域，最大化状态也会恢复）。
- 改进：右侧检查器宽度按窗口比例记忆，换分辨率或缩放窗口后保持相近屏占比；双击分隔条恢复默认。
- 新增：`Ctrl+Shift+D` 一键生成诊断包，完成后在界面提示保存路径。

## 1.2.4-beta.15

- 修复：沉浸全屏贴边唤出的顶栏/传输条改为覆盖式浮层，画面尺寸与视角不再跳动。
- 新增：Maya 双向桥记录连接生命周期日志（`maya.bridge.open` / `maya.bridge.close` / `maya.bridge.watchdog`），便于定位反复重连。

## 1.2.4-beta.14

- 改进：沉浸全屏支持鼠标贴边唤出（顶部浮出顶栏、底部浮出传输条，移开淡出），对齐 PotPlayer 习惯。
- 修复：窗口置顶改用 screen-saver 层级并在重新获焦时重申，减少「置顶后仍被压到下面」。

## 1.2.4-beta.13

- 新增：FBX 视口「360°」环绕查看开关（视口右上角，鼠标拖拽旋转/滚轮缩放，不影响动画播放）。

## 1.2.4-beta.12

- 改进：时间线/检查器开关改为常驻小图标键（导出按钮左侧），窄窗口下也不再消失。

## 1.2.4-beta.11

- 修复：F11 与右上角 ⛶ 现在走同一套逻辑（主进程转发给渲染层），不会再出现「进了全屏但界面不在」。

## 1.2.4-beta.10

- 修复：F11 进入的系统全屏，Esc 也能退出（此前只处理沉浸模式，Esc 无效导致窗口卡在全屏）。
- 修复：窗口全屏状态与界面状态不同步（改为定时同步主进程状态）。

## 1.2.4-beta.9

- 修复：退出沉浸全屏后窗口卡在最大化、回不到原尺寸（主进程与渲染层各处理一次 Esc 导致）。
- 说明：Esc 现在只由渲染层负责，F11 仍由主进程切换系统全屏。

## 1.2.4-beta.8

- 修复：沉浸全屏残留的底部时间码/进度条与合成下拉已隐藏。
- 修复：沉浸全屏按 Esc 不能退出的问题（改为独立监听，退出即恢复全部界面）。
- 修复：界面缩放输入框可自由输入数值（原来会被立刻夹到 80/150），回车或失焦生效。

## 1.2.4-beta.7

- 新增：沉浸全屏（只留画面，Esc 退出，系统最大化与它分开）。
- 导入素材不再自动展开时间线；时间线高度按轨道数自适应（上限 35% 视口）。
- 界面缩放支持直接输入数值（80–150，回车/失焦生效）。
- 画笔面板改为自由拖动小窗：默认贴视口右下角、可拖出窗口边界、位置记忆、半透明。

## 1.2.4-beta.6

- 修复：Maya 蓝灰 / 浅色主题在颜色令牌化后不可读（调色板被误改成自引用）。
- 修复：浅色主题下视口控件条、视窗标签、时间线工具条、原生下拉框的深色块。
- 新增：导出顺序帧加速（长区间 / 2K 以上自动启用，实测 2000 帧 2.9 倍，7988 帧约 75 秒）。

## 1.2.4-beta.5

- 顶栏：时间线/检查器提到一级，替换审片/剪辑工作区按钮（布局选项移入「⋯」）。
- 默认启动只显示播放界面（时间线与检查器默认收起，状态记忆）。
- 设置 / 导出 / 串播对话框统一圆角、标题栏与留白。

## 1.2.4-beta.4

- 默认窗口 1280×760（最小 1000×640），接近 RV 打开尺寸。
- 全屏按钮移到窗口控制区（最小化左侧）；设置、置顶回到一级图标。
- Maya 状态缩为「灯 + Maya」，单击直接开关双向桥，右键进设置。
- 视口工具条性能键移到画笔前；画笔工具条默认展开，可拖到画面外。
- 主进程加 `main.readyToShow` / `main.didFinishLoad` 启动计时（实测 302ms / 145ms）。

## 1.2.4-beta.3

- 顶栏：撤销/重做移回时间线工具栏；「界面缩放」与「保存布局」收进「⋯」菜单。
- 检查器：标签 5 → 4，「画笔标注」并入「标注」页。
- 观感：宽屏默认显示检查器；片段圆角卡片；轨道头留白与圆角。

## 1.2.4-beta.2

界面布局收敛（不涉及功能逻辑）：

- 顶栏：主操作只保留「打开 / 保存 / 工作区 / 串播 / 导入 / 导出」，设置、性能、时间线、检查器、置顶、全屏收进「⋯」菜单（带 ✓ 状态）。
- 传输条：去掉「范围 / 入点 / 出点 / 清除」，只留播放、帧、循环、速度、音量、导出；循环改为图标按钮。
- 时间线工具栏：新增「导出范围」组（入点 / 当前范围 / 出点 / 清除），并允许窄窗口自动换行。
- 检查器：审片工作区也常驻显示，窗口宽度 <1280 时自动收起。

## 1.2.4-beta.1（2026-11-25）

界面令牌化 + 串播可见性修复，本版**不改功能逻辑**。

### 界面（A 阶段：深灰琥珀、收刻度）
- 新增设计令牌层：16 个颜色令牌 + 字号/间距/圆角刻度（见 `docs/设计系统-v1.md`）。
- 202 处硬编码颜色（131 个不同色值）收敛到 23 个令牌，正文不再出现 `#rrggbb`。
- 字号 12 档 → 6 档、圆角 9 档 → 3 档、间距 25 种 → 7 档。
- 顶栏按「工程 / 同步 / 视图 / 工具 / 导出」加分组分隔线。

### 串播
- 视口 HUD 新增段指示「串播 2/5 · 片段名」，随时知道当前在第几段、放的是哪条序列。
- 修复「FBX 不能串播」：串播队列里残留其它工程的片段 id 时，分段为空导致播放不动；现在打开工程时清洗队列，队列全失效时回退时间线顺序。

## 1.2.3-beta.7（2026-11-25）

修复内测反馈的三个问题，并按需求补两个窗口功能：

### 修复
- **Maya 一直「拒绝连接」/ 端口来回切**：双向桥默认端口 17891 与 Maya 端 commandPort 自动选择区间（17890–17899）重叠，两边互相抢端口。
  - 双向桥遇占用自动顺延 17900–17910，并把实际端口写入 `%TEMP%\playbacktool_bridgeport.txt`；
  - `maya/p12_bridge.py` 每次重连都读该文件跟随端口，带 5 秒心跳；
  - `maya/playbacktool_bridge.py` 的 commandPort 候选排除 17891；
  - 双向桥新增空闲看门狗（静默 20 秒断开半开连接），状态栏会显示实际端口与连接数。
- **界面缩放拖动时闪屏**：缩放滑杆原先每次 `input` 都调用 `setZoomFactor`，导致反复重排重栅格化；改为拖动中只更新数值，停手 180ms 或松手时才真正应用。
- **顶栏拥挤**：帧数改为 `当前 / 总数 帧` 单行显示，去掉与底部重复的片段名，窄窗口不再折行。

### 新增
- **全屏播放**：顶栏「全屏」按钮或 `F11`，`Esc` 退出。
- **窗口置顶**：顶栏「置顶」按钮，`setAlwaysOnTop('floating')`，状态随设置持久化。
- **Maya 端口自检**：设置 → Maya 同步 → 「端口自检」，直接判断端口是否监听、Maya 是否连上。

# 更新日志

## 1.2.4-beta.26

- 审片/效果模式进一步锁定 Inspector 结构区块（Crop、转场、逐帧表、反转/定格），灰显并拦截指针；链接按钮禁用。
- P2 验收：效果预设/强度/关键帧、一键还原、三模式写权限与结构锁定完成。

## 1.2.4-beta.25

- 窄窗口顶栏使用“审片/剪辑/效果”下拉，1280 宽也能切换三模式；宽窗口保留按钮组。

## 1.2.4-beta.24

- P2 三模式：顶栏审片/剪辑/效果切换，编辑权限落库并隔离结构/参数写操作。
- 效果模式参数带：效果预设（淡入/淡出/弹入/推近/上滑/压暗）+ 强度 + 关键帧，一键还原。
- 审片与效果模式锁定时间线结构（分割/删除/轨道操作），非法写操作在 store 层拒绝。

## 1.2.3-beta.6（2026-11-24）

- 媒体池：删除片段后素材不再自动消失，未入轨素材在素材区标「未入轨」，可用 ✕ 单独移除或「清理未入轨」批量清理（不动磁盘文件）。
- 快捷键：按「播放控制 / 剪辑操作 / 串播跳段」分组显示，各自带生效条件；串播未开启时 Alt+←/→ 不再误触发跳段。
- 预设阶段 4：时间线高度、轨道高度并入设置（`ui.timelineHeight` / `ui.trackHeight`），与界面预设共用同一份来源。
- 开源材料：新增 `docs/开源发布清单.md` 与 `README.en.md`，明确「先提交 → 打 tag → 打包」的发版顺序。

# 更新记录

## 1.2.3-beta.5（2026-11-24）

- 工程文件：新增「保存工程 / 打开工程」，保存为 `.ptproj`（JSON）。素材路径同盘同目录时写成相对路径，换机器/挪目录后可自动重连；缺失素材会在打开时列出名字。
- 工程文件包含：轨道、片段、关键帧、裁剪、画笔标注、串播队列与开关、画布尺寸与帧率、素材引用路径。
- 预设：切换预设时，代理策略 / 导出管线 / 默认一拍几 会跟着变，但不会覆盖你手动改过的值。
- 许可：整体以 GPLv3 开源，随包提供 LICENSE / NOTICE / THIRD-PARTY.md 与「源码获取.txt」；使用说明许可章节同步改写。

## 1.2.3-beta.3（2026-11-23）

### 修复
- 2K 图片序列导入后不能立即播放：代理不再作为播放前置条件，PNG/JPG 直接播、代理后台生成后就绪切换；仅 TGA/TIF 需要等代理。
- 「代理模式=关闭」不生效导致死锁：渲染层现在真实读取该设置，关闭即永不拦截。
- Maya 启动命令端口报 10048（端口被占用）：自动顺延 17890–17899，并把实际端口写到临时文件，播放器自动跟随，无需手填。

### 新增
- 画布跟随素材尺寸：空工程首次导入时按素材宽高自动设置画布（奇数自动取偶）。
- 序列帧片段显示「张数 / 帧数 / 秒数」，检查器新增「张数」「时长」两行，避免一拍二换算误解。

### 文档
- 使用说明 PDF 与诊断包、内测群号、指纹核对步骤同步更新。

## 1.2.3-beta.2（2026-11-23）

- 使用说明补充：安装包 SHA256 指纹核对步骤、内测 QQ 群（1137451700）。
- 程序本身与 1.2.3-beta.1 一致，无代码变更。

## 1.2.3-beta.1（2026-11-23）内测首发

### 新增
- **导出质量面板**：CRF 0–51、9 档编码速度、编码器只读显示（GPU · NVENC / CPU · libx264）、编码管线选择（自动 / 强制 WebCodecs / 经典 JPEG）。
- **WebCodecs 硬编管线**：渲染层 `transferToImageBitmap` → `VideoEncoder`（H.264，硬编优先、失败回退软编）→ 主进程 `-c copy` 封装，序列工程导出约 3–5 倍提速；可在设置/导出对话框切回经典管线。
- **格式转换「智能直通」**：自动比对编码与目标容器，兼容时只换容器（几秒完成）；不兼容才重编码。新增「处理方式」三选一与中文规划说明。
- **图片格式转换**：单张或批量 PNG / JPG / WebP / TIFF / BMP / TGA 互转，可调质量，同名不覆盖源图。
- **图片序列转码加固**：自动识别父目录、尺寸一致性校验（点名具体文件）、奇数宽高自动修正、中文错误提示。
- **Maya 双向同步加固**：回声与心跳过滤、回推节流、按推帧节律驱动；修复“Maya 时间轴自己往右跑、不能归零”。
- **FBX 预览**：仅骨骼的 FBX 自动切「骨骼」显示并提示；骨架包围盒重算，解决切骨骼也看不见。
- **画笔工具条可拖动**：拖动移动、双击收起、位置记忆，默认停靠画面左下角。
- **反馈与诊断**：设置里一键生成诊断包（版本、系统、显卡、脱敏日志、设置、工程摘要，不含素材）。
- **使用说明 PDF 与许可说明**随包提供。

### 修复
- 导出画面与预览不一致：预览与导出共用 `<video>` 导致预览循环覆盖导出 seek 位置。
- 格式转换失败（退出码 -22）：输出路径无扩展名无法选择 muxer，现自动补全/纠正扩展名。
- 导出无声工程被误判为失败。
- 导出每帧重建 `<video>` 元素导致卡顿（长工程从 76–105 秒降到约 2 秒/10 帧）。
- `addClip` 未传 `inFrame` 时产生 NaN 帧号，导出逐帧空等 150ms。

### 优化
- 打包精简语言包（仅保留中文/英文），安装目录由 506MB 降到 458MB。
- 兼容 `AppInfo.nvenc` 实测探测，GPU 不可用自动回退 CPU。

### 已知局限
- Maya 快速来回拖动时播放器仍可能掉帧（Maya 端推帧率限制）。
- FBX 仅用于视口预览，不进入导出视频。
- 视频素材导出为逐帧解码，耗时与素材时长成正比（7988 帧约 12–18 分钟）。
- 图片序列不支持 EXR / DPX。
- 内置 FFmpeg 未包含 AV1 硬编（受显卡代际限制）。

## 1.2.2（2026-11-22）

- 流式导出、直通快路径、实时多画面拼接、独立转码器。
