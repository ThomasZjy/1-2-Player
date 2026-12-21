# ADR-0012：P4-3 S6 — `demo/tools` 历史探针归档与遗留目录评估

- 状态：**Accepted（已实施：S6-1 `82c353641e98682cf7addc0d069d6c83b9658ec5` 已合入 main；D1–D7 通过；已验收：用户 m14573 2026-12-22「S6 通过」；验证人：用户；未逐项实机——L3 纯文件归档，依据 D1–D7 证据与用户明确确认）**。评审历程：第一轮「需修改后再评审」（B1–B3、S1–S5）→ 已全部采纳修订 → 第二轮【可进入实现】（无阻断；S6–S8 已采纳；见 §9）。用户 m14129 2026-12-21「确认」→ 按本 ADR 实施 S6-1；实施记录见 §12。
- 日期：2026-12-21
- 关联：台账 T30；[P4 方案](../../计划评审-2026-12-20-P4体系与知识持续治理方案.md) §8 S6；ADR-0008–0011；[demo/tools/README.md](../../../demo/tools/README.md)
- 变更分级：L3（工程工具目录结构调整 + 文件移动；走 ADR + 独立设计评审 + 用户确认）
- 基线：`d9b0ac6024c16c838dfae2a81fc1fa1e2c584247`（2026-12-21，S3 验收与 CI 回填后，工作区干净）
- 实施基线：**S6_BASE = 实施提交 S6-1 的父提交（S6-1 提交前用 `git rev-parse HEAD` 记录）**。`d9b0ac6` 仅为 2026-12-21 清点基线；S6 方案 docs 会先合入 main，故实施父提交可能晚于 d9b0ac6。D1 的 `S6_BASE..S6-1` 范围断言与相对 `d9b0ac6` 的 blob 哈希比对分别核对；实施前须确认 `git diff --name-only d9b0ac6..S6_BASE -- demo/tools .tmp-scan` 为空（否则重新盘点并更新本 ADR）。

## 1. 决策摘要

1. **S6-1（用户 m14129 2026-12-21 确认后执行；已落盘）**：把 `demo/tools/` 顶层 **138 个**非入口/历史探针文件用 `git mv` **扁平移入** `demo/tools/archive/<同名>`；把根 `.tmp-scan/` 的 **14 个** tracked 历史探针 `git mv` 到 `demo/tools/archive/tmp-scan/`。**不删除任何文件、不修改被移动文件的内容**。实施后 `archive/` 顶层 tracked 为 **139**（138 候选 + `archive/README.md`），递归 **153**（139 + `tmp-scan/` 14）。
2. 顶层只保留 **33 个**文件：22 个 `e2e-registry.json` harness + 11 个当前入口/依赖（见 §3.2）；目录保留 `capture-app/`、`fixtures/`、`out/`（gitignored），新增 `archive/`。
3. 新增 `demo/tools/archive/README.md`：分组列出 138 + 14 个归档项、说明「历史存档、不是门禁/入口、不保证可直接复跑」、给出旧文档路径映射（`demo/tools/<name>` → `demo/tools/archive/<name>`）；清单与映射仅用行内 code span，**不写相对 markdown 链接**（`p4s3-links.mjs` 跳过 archive 目录，见 §7 D2）。同步更新 `demo/tools/README.md` 与 `docs/知识库/架构与代码目录索引.md` 等当前事实来源。历史台账/交接里的旧路径叙述**不改写**（仅历史记录）。
4. **`renderer/` 保留，不删不移**：实测 `main/main.js:608-612` 在 `PT_REACT=0` 时加载 `renderer/index.html`，根 `1-2-Player-P0兼容模式.cmd` 用 `PT_REACT=0` 启动；`docs/知识库/架构与代码目录索引.md:95` 旧描述「旧非 React 视图残留；源码/脚本中未检索到引用」**有误，本次更正**。
5. `.backup-profile-desktop/`（5 个 tracked 文件 / 本地 1260 文件）与 `.backup-i18n/`（本地 ignored 10 文件）**本轮不移动、不删除、不 untrack**；仅给出后续单独确认的建议（§3.4）。`tools/`、根 `.cmd` 活动入口不动。
6. 不改产品源码/行为/数据契约/IPC/能力矩阵/旧撤销/依赖/版本/CI/打包发布；**不 tag/Release**；不启动 S5、1a/1d、阶段 2/MMR/代理/外部工具。实施前需用户明确确认（已获用户 m14129 2026-12-21「确认」）。

## 2. 背景与目标

P4-3 S6 是结构治理的最后一块「低风险清理」：`demo/tools/` 顶层堆积 171 个 tracked 文件，其中只有 22 个是 `e2e-registry.json` 的正式 harness，其余历史探针与当前入口混放，容易被误当入口/门禁，也增加目录认知负担。S6 的目标是**把当前入口与历史证据分开**，同时不丢历史证据、不破坏任何当前引用。

- **目标**：顶层只留 registry harness 与活动入口/helper；历史探针集中到 `demo/tools/archive/` 并有索引；遗留目录给出基于引用/历史的评估；当前事实文档（README、目录索引）与仓库实际一致。
- **非目标**：不清理产品代码；不做 S5（`i18n.ts` 拆分另行 ADR）；不删除/丢弃任何历史证据；不修历史探针的陈旧/坏 import；不改 CI、registry、acceptance manifest、t25、parity/bench 基线；不处理本地 ignored 残留（dist/release/node_modules/tmp 等）。

## 3. 基线实测（`d9b0ac6`，2026-12-21）

只读盘点脚本（gitignored：`demo/tools/out/s6-inventory.mjs`、`s6-summary.mjs`、`s6-grep.mjs`、`s6-links.mjs`；输出 `out/s6-inventory.json`、`out/s6-candidates.json`）扫描 `git ls-files`、源码/文档引用与相对 import。

| 类别 | 数量 | 说明 |
|---|---|---|
| `demo/tools/` 顶层 tracked 文件 | **171** | 2026-12-21 实测 |
| 其中 `e2e-registry.json` harness | **22** | 全部保留 |
| 其中非 registry 但当前入口/helper | **11** | 见 §3.2，全部保留 |
| 归档候选 | **138** | 171 − 22 − 11；名单见 §11 / `out/s6-candidates.json` |
| `.tmp-scan/` tracked 探针 | **14** | 拟移入 `archive/tmp-scan/`（§3.4） |
| 本次拟移动文件合计 | **152** | 138 + 14；纯 rename，0 删除 |
| 保留目录 tracked | `capture-app/` 2、`fixtures/` 4 | `out/` 为 gitignored 证据目录（不入库） |
| 实施后 `archive/` tracked | 顶层 **139** / 递归 **153** | 138 候选 + `archive/README.md`（顶层）；`archive/tmp-scan/` 14（递归）；0 删除 |

### 3.1 保留的 22 个 registry harness

`e2e-registry.json` 列出的 22 个（21 个 Electron + `t25-verify` 静态/手册检查；t6…t25）全部留在顶层，且不改 registry 与 `scripts/run-e2e-*.mjs`。

### 3.2 保留的 11 个非 registry 顶层文件及依据

| 文件 | 保留依据（实测引用） |
|---|---|
| `README.md` | 开发者文档入口；仓库内指向 `demo/tools` 的 10 条 markdown 链接全部指向它 |
| `e2e-registry.json` | `scripts/run-e2e-*.mjs`、`run-e2e-full.*` 的唯一 harness 清单（22 项） |
| `acceptance-manifest.json` | `acceptance-run.mjs` 的验收映射数据 |
| `acceptance-run.mjs` | 验收自动化阶段 1 runner（`pnpm`/文档入口） |
| `check-manual-status.py` | `t25-verify.mjs` 手册状态检查依赖（13 项中的手册状态检查） |
| `p3a-parity.mjs` | P3a 渲染 parity 工具，`fixtures/p3a-parity-baseline.json` 配套 |
| `p3b-bench.mjs` | P3b 性能基准/门禁工具，`fixtures/p3b-bench-baseline.json` 配套 |
| `t19-win.ps1` | 被 `t19-verify.mjs` / `t20-verify.mjs` 调用（Win32 窗口/输入 helper） |
| `t24-dialog-win32.ps1` | 被 `t24-verify.mjs` 调用（原生对话框 helper） |
| `serve.js` | `demo/fbx/README.md:10,20` 与 `docs/FBX骨骼预研.md:55,100,103` 的 FBX demo 静态服务入口 |
| `capture-cdp.mjs` | 同上：FBX demo 截图/采集入口，与 `capture-app/` 配套 |

保留目录：`capture-app/`（2 tracked：`main.js` 3777 B、`package.json`；FBX demo 截图壳，baseline `849c42a` 即存在，采集 `__FBX_DEMO__`）、`fixtures/`（4 tracked：`p3a-parity-baseline.json`、`p3b-bench-baseline.json`、`p3b-bench-report-1.4.0.json` 等）、`out/`（gitignored 证据，不入库）、新建 `archive/`。

### 3.3 引用核对（138 个候选）

- **硬代码引用只剩活动 helper**：`t19-win.ps1`（t19/t20）、`t24-dialog-win32.ps1`（t24）、`serve.js`/`capture-cdp.mjs`（FBX demo 文档）、manifest/registry/acceptance/check-manual/p3a/p3b/README 均保留。候选内无任何被 registry、`scripts/`、`main/`、`shared/`、`src-react/`、`tests/`、CI 或 `t25-verify` 直接引用的文件。
- **docs 提及**：19 个候选被 docs 文字提及——18 个当前 docs 加 1 个历史档 `docs/知识库/archive/状态快照历史-2026-12-20.md:133` 的 `p4-mixed-test.mjs`（按 basename 口径；排除 `out/` 下 `dnxhr-test.mxf`、`packaged-p2.png` 之类假阳性）：`audio-test.mjs`、`b-paint-test.mjs`、`bc-smoke.mjs`、`beta41-smoke.mjs`、`i18n-dialogs.mjs`、`i18n-test.mjs`、`marker-test.mjs`、`maya-python-test.py`、`multiview-audio.mjs`、`packaged-marker.mjs`、`paint-window-test.mjs`、`t10-bench.mjs`、`t1b-layer-test.mjs`、`t1b-test.mjs`、`t2-track-test.mjs`、`t3-multilevel-paused.mjs`、`t3-multilevel10.mjs`、`t4-audio-test.mjs`、`p4-mixed-test.mjs`；其中 4 个另有根级文档提及（`p4-mixed-test.mjs`、`t10-bench.mjs`、`t2-track-test.mjs`、`t3-multilevel-paused.mjs`）。多为台账/交接/需求/CHANGELOG 的历史证据叙述，非可执行入口。**不改写这些历史记录**；统一在 `demo/tools/README.md` + `archive/README.md` 说明「2026-12-21 S6 起，历史文档中的 `demo/tools/<name>` 对应 `demo/tools/archive/<name>`，仅为历史证据」。
- **markdown 链接**：指向 `demo/tools` 的链接共 10 条，全部指向 `demo/tools/README.md`；无任何文档直接链接候选脚本 → 移动不会产生相对链接死链（实施后用链接扫描复核）。
- **候选内相对 import 仅 1 条**：`demo/tools/batch3-test.mjs:9` → `./make-img-src.mjs`（`.catch` 吞掉）；该目标在基线及全历史均**不存在**（基线既有缺失，不是被移文件）→ 归档不新增断点，S6 不修复。`i18n-codemod.mjs:48`/`i18n-regex.mjs:17` 的 `../lib/i18n`/`./lib/i18n` 是生成给 `src-react` 的 import 字符串，**不是脚本自身 import**，不计入。其余候选多用 `ROOT=path.resolve(dirname(import.meta.url), '../..')` 或 `process.cwd()`：归档后深度变化，**不保证可直接复跑**（见 §8；只作存档）。
- **工具链范围**：`biome.json` 的 includes 只含 `main/shared/src-react/tests/scripts`（不含 `demo/tools`）；移动不影响 lint/format/build/typecheck。`.github/CODEOWNERS` 有 `/demo/tools/...` 显式条目；S6-1 **必做**追加 `/demo/tools/archive/ @ThomasZjy`（`M .github/CODEOWNERS`，仅所有权元数据，不是 CI workflow，不违反不改 CI）。

### 3.4 遗留目录评估（实测）

| 路径 | 现状 | 证据 | 结论 |
|---|---|---|---|
| `renderer/` | 3 tracked：`app.js`（99.5 KB）、`index.html`、`styles.css`；仅 baseline `849c42a` 一次提交 | `main/main.js:608-612`：`if (process.env.PT_REACT !== '0' && fs.existsSync(reactEntry)) { win.loadFile(reactEntry); } else { win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html')); }`；`1-2-Player-P0兼容模式.cmd:5` 设 `PT_REACT=0` 并启动 `runtime/playbacktool.exe`；`README.md:189` 说明 P0 原生 Web 兼容界面 | **不是死代码，保留**；更正目录索引 L95 的旧描述 |
| `.tmp-scan/` | 14 tracked 探针（zstd/帧/元数据/截图等一次性分析脚本，366–2755 B，baseline 引入；`.gitignore:23` 已列但先被 tracked；0 引用） | 盘点脚本 0 refs；`git ls-files .tmp-scan` = 14 | **`git mv .tmp-scan demo/tools/archive/tmp-scan`**（保留不删）；`.gitignore` 的 `.tmp-scan/` 可保留以忽略以后本地残留 |
| `.backup-profile-desktop/` | 本地 1260 文件；仅 5 tracked：`cordis.patch.yml`、`cordis.yml`、`package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`；DSH profile 备份；baseline；0 引用；`.gitignore:22` 的 `.backup-*/` 因 tracked 未生效 | `git ls-files .backup-profile-desktop` 实测 | **本轮不动、不删、不 untrack**；建议后续单独确认 `git rm --cached` 仅取消 5 文件跟踪（本地保留）或继续保留；不并入 S6-1 自动动作 |
| `.backup-i18n/` | 本地未跟踪 ignored 10 个旧组件副本（`.gitignore:9`）；0 引用 | 盘点脚本 | **保持本地不动**；本轮不删（用户可自行决定） |
| 其他根目录（`.user-data/`、`tmp/`、`coverage/`、`dist/`、`dist-dryrun/`、`dist-react/`、`release/`、`runtime/`、`node_modules/`、`%SystemDrive%/`、`CON/`、`NVIDIA Corporation/` 等） | 本地 ignored 环境/构建残留，不入库 | `.gitignore` + `git status` | S6 不处理 |
| `tools/`（5 tracked：`backup.ps1`、`feedback-triage.cjs`、`feedback-watch.*`、`preflight.ps1`） | 活动脚本，被 docs/反馈/发布前检查引用 | 盘点 | **不是遗留，保留** |
| 根 `.cmd` / `.ps1`：`1-2-Player.cmd`（10 refs）、`pack-1-2-Player.ps1`（30）、`pack-release.ps1`（11） | 活动入口 | 盘点 | 保留（注意 `1-2-Player.cmd` 优先旧 dist 包，验收/测试不要用） |
| `强制重启修复版.cmd`、`migrate-dsh-workspace.cmd` | 0 refs；前者先试 dist 包再 dev `PT_REACT=1` 启动，后者一次性 DSH 迁移工具 | 盘点 | 不在 S6 移动范围；保留现状，仅在方案注明 |

## 4. 方案对比与选择

| 方案 | 做法 | 优点 | 风险/缺点 | 结论 |
|---|---|---|---|---|
| A 保持现状 | 仅更新 README 说明 | 0 风险 | 171 个顶层文件仍混放，问题未解 | 不选 |
| B 删除候选 | `git rm` 历史探针 | 目录最干净 | 丢历史证据（台账/交接仍引用）；不可逆感强 | 不选（S6 明确规定移动不删除；删除需另行确认） |
| **C 扁平归档（选定）** | 138 候选 → `archive/<同名>`；`.tmp-scan` → `archive/tmp-scan`；README 索引；不删不改内容 | 保留全部历史与 blame；顶层只留当前入口；映射稳定（`<name>` 一一对应）、最小不变量、可整体 `git revert` | 历史文档路径需映射说明；归档脚本深度变化不保证复跑；分类需靠 README 分组 | **采用** |
| D 按主题分子目录归档 | archive/i18n、archive/export … | 分类清晰 | 增加映射层级与移动路径数、更易出错；映射不再是 `<name>` 一一对应 | 不选（分类改由 archive/README 分组 + 文件名前缀体现） |

选择 C 的理由：映射稳定（`<name>` 一一对应）、最小化可验证不变量（`git diff -M` 全 R100、内容哈希逐个相等、`--diff-filter=D` 为空）、便于整体 revert 与保留旧文档/旧 commit 的可回溯性；分类检索通过 `archive/README.md` 的分组清单完成。（候选内仅 1 条相对 import 且目标在基线及全历史本就不存在，不作为方案选择依据。）

## 5. 范围

**范围内（S6-1，单个实现提交）**：`demo/tools/` 138 个顶层候选文件 `git mv` 至 `demo/tools/archive/`；`.tmp-scan/` 14 个 tracked 文件 `git mv` 至 `demo/tools/archive/tmp-scan/`；新增 `demo/tools/archive/README.md`；更新 `demo/tools/README.md`；**更新 `.github/CODEOWNERS` 追加 `/demo/tools/archive/ @ThomasZjy`**；更新当前事实 docs（`docs/知识库/架构与代码目录索引.md` 含 renderer 更正、`docs/状态快照.md`、`docs/README.md`、`docs/知识库/README.md`、P4 方案、交接、ADR-0008–0011 进展句、ADR-0012、台账 T30/变更记录）。**以上全部包含在同一个 S6-1 实现提交**（`refactor(p4-3): S6-1 ...`）；合入 main 后另起 docs CI 回填提交。

**范围外（不做）**：删除或修改任何归档文件内容；改任何活动脚本/registry/manifest/t25/parity/bench 基线；改 `main/**`、`shared/**`、`src-react/**`、`tests/**`、`scripts/**`、`package.json`、依赖、CI、发布/打包脚本、版本；改旧撤销/能力矩阵/IPC/导出格式；移动 `renderer/`、`tools/`、根 `.cmd/.ps1`；处理 `.backup-profile-desktop/`（只评估）、`.backup-i18n/`（只记录）或 ignored 本地残留；修复历史探针的坏 import；S5 及任何后续切片；tag/Release。

## 6. 实施步骤（S6-1，确认后执行）

1. 确认基线：`git status --porcelain` 为空；记录 **`S6_BASE=$(git rev-parse HEAD)`**（S6-1 的父提交；可能是晚于 d9b0ac6 的 main）。确认 `git diff --name-only d9b0ac6..S6_BASE -- demo/tools .tmp-scan` 为空（否则重新盘点并先更新本 ADR/清单）；`d9b0ac6` 仅作清点与 blob 比对基线。
2. 用盘点脚本重新生成 138 候选与 14 `.tmp-scan` 名单；核对 `171 = 22 + 11 + 138`、保留集合 33、候选/保留无交集、无遗漏；记录 32 个保留 blob（`demo/tools/README.md` 除外）与待更新 README。
3. `git mv <138 个候选> demo/tools/archive/`（逐文件；`archive/` 先建）；`git mv .tmp-scan demo/tools/archive/tmp-scan`。
4. 新增 `demo/tools/archive/README.md`：说明（历史存档、不是入口/门禁、不保证可复跑、内容未改）；138 个文件的**分组清单**与 14 个 `.tmp-scan` 清单；旧路径映射；清单/映射**只用行内 code span，不写相对 markdown 链接**；如需复跑用 `git show d9b0ac6:<path>` 或回迁。
5. 更新 `demo/tools/README.md`：修正旧文案（L4「本页表由 registry 生成」、L18 `t*-win.ps1`（实际仅 `t19-win.ps1`/`t24-dialog-win32.ps1`）、L19/L94「约 170 个顶层文件」、L42 头注释「16 个」、L94 S6 说明），并写入口/目录表与计数（顶层 33 tracked 文件 = 22 harness + 11 入口/helper；`archive/` 138 候选 + 14 `.tmp-scan` + README 索引；`capture-app/`、`serve.js`、`capture-cdp.mjs` 的 FBX demo 用途；历史路径映射说明）；`.github/CODEOWNERS` **必做**追加 `/demo/tools/archive/ @ThomasZjy`。
6. 更新当前事实 docs（目录索引 L83/L95 renderer 更正与 tools 计数、状态快照、docs/README、知识库 README、P4 方案、交接 §20、ADR-0008–0011 进展句、ADR-0012 状态、T30 状态/变更记录）；历史台账/交接中旧 `demo/tools/<name>` 叙述不改写（由 mapping 说明覆盖）。
7. 先在本地完成 **S6-1 单个实现提交**（`refactor(p4-3): S6-1 ...`，含移动 + archive README + 顶层 README + CODEOWNERS + docs 回填）并记录其 SHA；再以该提交为对象运行 D1/D5（`$S6_BASE..S6-1`）与 D2–D4（移动后工作树），证据写 gitignored `demo/tools/out/`；全部通过后推送 S6-1 → 受保护 main PR/CI 快进 → 另起 docs CI 回填提交/CI。若验证失败，修订后重新提交并重跑，最终证据必须对应最终 S6-1 SHA；未提交脏树不作为 D1/D5 的提交证据。

## 7. D 验证计划（实施后取证）

- **D1 归档不变量**：记录 `S6_BASE`（S6-1 父提交）与 `S6-1`（实现提交）。顶层 tracked 恰 33（22 registry + 11 入口/helper，其中 32 个 blob 与 `d9b0ac6` 相同、`demo/tools/README.md` 为白名单 M）；`archive/` 顶层恰 **139**（138 + `archive/README.md`）、递归恰 **153**（139 + `archive/tmp-scan/` 14）；`archive/tmp-scan/` 恰 14；根 `.tmp-scan` tracked 0。用 `git -c core.quotepath=false -c diff.renameLimit=0 diff -M --name-status $S6_BASE..S6-1`：152 条 **R100**，`--diff-filter=D` 为空（0 删除）；非 R 条目恰等于白名单（`A demo/tools/archive/README.md`、`M demo/tools/README.md`、`M .github/CODEOWNERS`、`docs/**` 的 M/A）。逐文件 `git rev-parse d9b0ac6:<old>` 与移动后 `git hash-object <new>` 相等（152 个）；32 个保留 blob 相等。脚本写 `out/s6-d1-*.json/.md`。
- **D2 文档/引用**：`git diff --check` 0；`node demo/tools/out/p4s3-links.mjs` → **71 md / 450 links / dead=0（S6-1 实施树实测；S6 方案树时为 443 links；该脚本跳过 archive 目录，不用于验证 archive/README.md）**；新增专用只读自检 `demo/tools/out/s6-check.mjs`：解析 `demo/tools/archive/README.md` 的 138 + 14 文件清单与 mapping，逐条核对实际存在、无重无漏、与 ADR §11 名单一致、README 计数一致，并断言 archive README 不含相对 markdown 链接（仅 code span）；`t25-verify` 20/20；`demo/tools/README.md` 计数与目录/实际一致。`acceptance-run --target T25 --archive` 仅只读尝试：基线已因产品 diff 被版本守卫阻断属预期；如仍 blocked 如实记录；不修改 manifest、不作为 S6 验收命令。
- **D3 静态/构建**：`pnpm verify` exit0（Biome 142 文件、typecheck、unit 24、c8、Vite build；因无源码改动，预期构建产物哈希与 `d9b0ac6` 相同，实测记录）。
- **D4 运行回归**：`pnpm e2e:smoke` 43/43 + 本地 `pnpm e2e:full` 22/22（约 19–20 分钟；CI 只跑 smoke；证明 registry harness 及其 `t19-win.ps1`/`t24-dialog-win32.ps1`/fixtures/check-manual 等 helper 引用未受移动影响；未跑完不得写通过）。
- **D5 范围审计**：对 `S6_BASE..S6-1` 用 `git -c core.quotepath=false -c diff.renameLimit=0 diff --name-status -M`：非白名单 0；即只允许 152 个 R100（138 `demo/tools/<name>` → `demo/tools/archive/<name>`、14 `.tmp-scan/<name>` → `demo/tools/archive/tmp-scan/<name>`）、`A demo/tools/archive/README.md`、`M demo/tools/README.md`、`M .github/CODEOWNERS`、`docs/**` 的 M/A；无 `main/shared/src-react/tests/scripts/package.json/.github/workflows/release` 等改动；`--diff-filter=D` 空；未 tag/Release；`git status --porcelain` 干净；S6-1 后的 docs CI 回填提交只允许 docs/。
- **D6 证据**：上述命令日志与 JSON 写入 `demo/tools/out/s6-*`（gitignored）；记录实测数字（无运行证据不得写通过）。
- **D7 提交/CI**：S6-1 实现提交经受保护 main PR 校验 + main push CI success；随后 docs CI 回填提交/CI 按前例；记录 run id。

## 8. 风险与回滚

| 风险 | 可能性/影响 | 缓解 |
|---|---|---|
| 历史文档里的 `demo/tools/<name>` 路径失效 | 中 / 低（只影响回溯阅读） | 不改写历史叙述；README + archive/README 统一 mapping；旧 commit 仍可按路径取回 |
| 漏掉某个活动 helper 引用导致 E2E 红 | 低 / 中 | 只读引用扫描（仅 t19-win/t24-win/serve/capture-cdp 被引且已保留）+ D4 全量 e2e:full 22/22；失败则 `git mv` 回迁 |
| 归档脚本被误当入口运行（且因目录深度变化失败） | 中 / 低 | archive/README 顶部显著声明「历史存档、不是门禁/入口、不保证可复跑」；顶层 README 不再列出它们；名称不变但目录变化明显 |
| `batch3-test.mjs -> ./make-img-src.mjs` 既有缺失 import | 低 / 低（历史脚本） | 基线本就缺失、`.catch` 吞掉；S6 不修复、不新增断点；不保证归档脚本可复跑 |
| archive/README 的清单/mapping 与真实文件不一致或出现未扫描的相对链接 | 中 / 低 | README 清单由脚本生成；`out/s6-check.mjs` 校验 138+14 一一对应与实际存在；清单/映射只用 code span，不写相对 markdown 链接（`p4s3-links.mjs` 跳过 archive） |
| `.tmp-scan` 移动后 `.gitignore` 行为 | 低 / 低 | `.gitignore` 的 `.tmp-scan/` 保留（忽略根旧路径）；`archive/tmp-scan` 已 tracked；不新增忽略 |
| `.backup-profile-desktop` 仍被 tracked、本地 1260 文件 | 已知 / 低 | 本轮明确不动；后续单独提案 `git rm --cached`（本地保留）或保持；不混入 S6-1 |
| README 清单与真实文件不一致 | 中 / 低 | archive/README 名单由脚本生成并 D1 校验 138/14；计数断言 |
| 触及产品/构建/版本 | 低 / 高 | 范围仅 demo/tools(+.tmp-scan) 与 docs/CODEOWNERS；D5 审计 + D3 verify 确认 build 哈希不变；不 tag/Release |

**回滚**：单个实现提交 `git revert <S6-1 sha>` 即可完整恢复（rename + archive README + 顶层 README/CODEOWNERS/docs 回填，无数据迁移/资产变动）；`.tmp-scan` 随 revert 回根；`renderer/`/`.backup-*` 从未改动；如已另起 docs CI 回填提交可一并 revert。

## 9. 独立设计评审记录

- 评审人：`p4s6-design-reviewer`（只读、未参与设计；只写 gitignored `demo/tools/out/p4s6-review/`，不改仓库、不运行构建/E2E）。
- **第一轮（2026-12-21）**：结论 **【需修改后再评审】**；报告 `demo/tools/out/p4s6-review/REVIEW.md`（113 行）。独立复测通过：171=22+11+138、名单三处一致、`.tmp-scan` 14、无活动引用被打断、保留 11 依据充分、10 条 md 链接全指 README、`renderer/` 保留证据成立、范围无越界。
  - **B1（已采纳修订）**：`archive/` 顶层应为 139（138 + README）、递归 153；保留 32 blob 不变 + `demo/tools/README.md` 白名单 M；实施基线记 `S6_BASE`（非写死 d9b0ac6）；S6-1 单个实现提交含移动+README+CODEOWNERS+docs，另起 CI 回填；回滚单 commit。见 §1/§5/§6/§7/§8。
  - **B2（已采纳修订）**：采用方案 B——archive README 不写相对 md 链接（仅 code span），`p4s3-links` 只作 71 md/443 links 基线（S6 方案 docs 树实测；实施后按实测记录）；新增 `out/s6-check.mjs` 专项校验；不宣称链接扫描覆盖 archive README。
  - **B3（已采纳修订）**：候选相对 import 仅 1 条（`batch3-test.mjs:9 -> ./make-img-src.mjs`，目标基线及全历史缺失、`.catch` 吞掉）；i18n 两处是生成 import 字符串；删除「5 条/3 文件」「2 条基线失效」「扁平仍可解析」与「会拆散」等错误表述；C 选理由改为映射稳定/最小不变量/可整体 revert。
  - **S1–S5 已全部采纳**：S1 docs 提及 19 个候选（18 当前 + 历史档 `p4-mixed-test.mjs`）、4 个根级提及（§3.3）；S2 修正状态快照「S5/S6 未启动」与目录索引「无 CODEOWNERS」；S3 明确 `demo/tools/README.md` 需覆盖的旧文案（L4/L18/L19/L42/L94）；S4 定死 CODEOWNERS 纳入 S6-1（`M .github/CODEOWNERS` 加 `/demo/tools/archive/ @ThomasZjy`）；S5 D1/D5 用 `-c core.quotepath=false -c diff.renameLimit=0`，D4 注明约 19–20 分钟且未跑不得写通过。
- **第二轮（2026-12-21）**：结论 **【可进入实现】**（无阻断 0 项）；报告 `demo/tools/out/p4s6-review/REVIEW-round2.md`。B1–B3 全部闭合、S1–S5 实质落实（独立复测：171=22+11+138、`.tmp-scan` 14、138 三方一致；当前链接扫描 71 md/443 links/dead=0；`batch3-test.mjs:9` 唯一候选自身 import、目标全历史缺失；未改 tracked/未构建/E2E）。非阻断建议 S6–S8 已采纳：S6 清理 `docs/状态快照.md:4` 历史/当前混写及 `docs/知识库/项目边界与拒绝清单.md:38`/`ADR-0008:43` 历史顺序措辞；S7 §6 第 7 步明写「先本地 S6-1 提交，再以该 sha 跑 D1/D5 与 D2–D4，全部通过后推送，最终证据对应最终 S6-1 SHA」；S8 `acceptance-run --archive` 补全 `--target T25 --archive`。
- 当前状态（方案/评审阶段历史）：第二轮【可进入实现】（无阻断；S6–S8 已采纳）；随后用户 m14129 2026-12-21「确认」→ 已实施，见 §12。

## 10. 用户确认记录

- 2026-12-21 用户 m13611：「先 S6，再 S5 的 i18n.ts 按你的建议」→ 选定顺序 S6 → S5-i18n；本 ADR/T30 为 S6 方案（当时尚未执行归档）。
- 2026-12-21 用户 m14129：「确认」→ 确认实施 S6，按本 ADR/T30 执行 S6-1（见 §12）；S5 另行 ADR、独立评审与确认。

## 11. 附录：138 个归档候选（按文件名排序）

```text
a-batch-ui.mjs app-shot.mjs audio-crossfade-preview.mjs audio-crossfade-test.mjs audio-test.mjs
b-montage-test.mjs b-paint-test.mjs batch2-check.mjs batch2-test.mjs batch3-probe.mjs batch3-test.mjs
batch4-test.mjs batch5-test.mjs batch5b-test.mjs bc-smoke.mjs beta35-test.cjs beta41-smoke.mjs black-test.mjs
burn-test.mjs c-cache-test.mjs cdp-drive.mjs checkbox-test.mjs composite-audio-test.mjs composite-test.mjs
crop-memory-test.mjs crop-test.mjs crop-window-test.mjs csv-test.mjs delete-check.mjs dnxhr-test.mjs
effects-pkg-test.mjs effects-test.mjs export-audio-test.mjs export-audit.mjs export-i18n.mjs
export-mp4-test.mjs export-seq-test.mjs export-shot.mjs final-check.mjs flicker5.mjs flicker6.mjs
four-view-test.mjs grid-test.mjs grid3-test.mjs header-test.mjs i18n-codemod.mjs i18n-dialogs.mjs
i18n-regex.mjs i18n-regex2.mjs i18n-regex3.mjs i18n-regex4.mjs i18n-test.mjs inspect-ui.mjs marker-test.mjs
maya-bridge-test.mjs maya-python-test.py montage-layout-test.mjs montage-test.mjs montage-window-test.mjs
multiview-audio.mjs nav-test.mjs nav-test2.mjs nav-test3.mjs nav-test4.mjs nested-test.mjs
nested-trim-test.mjs p2-shortcut-perf-test.mjs p4-mixed-test.mjs packaged-a-ui.mjs packaged-ab.mjs
packaged-audio.mjs packaged-batch2.mjs packaged-check.mjs packaged-crop.mjs packaged-csv.mjs
packaged-final.mjs packaged-flicker.mjs packaged-i18n.mjs packaged-marker.mjs packaged-maya-ui.mjs
packaged-maya.mjs packaged-media-check.mjs packaged-montage.mjs packaged-multiview-audio.mjs
packaged-nested.mjs packaged-p2.mjs packaged-probe.mjs packaged-psd.mjs packaged-transition.mjs
paint-window-test.mjs phase-a-test.mjs phase-b-test.mjs png-export-test.mjs pr-trim-test.mjs probe2.mjs
probe3.mjs probe4.mjs probe5.mjs prores-test.mjs psd-test.mjs review-edit-test.mjs review-export-test.mjs
review-layout-test.mjs seq-bench.mjs seq-multi.mjs speed-edge-test.mjs speed-long-test.mjs speed-test.mjs
speed-video-test.mjs stream-bench-500.mjs stream-bench-7988.mjs stream-export-test.mjs t10-bench.mjs
t1b-layer-test.mjs t1b-test.mjs t2-track-test.mjs t3-multilevel-paused.mjs t3-multilevel-test.mjs
t3-multilevel10.mjs t3-scope-test.mjs t3-tab-test.mjs t4-audio-mute-export.mjs t4-audio-test.mjs
t4-color-test.mjs t4-montage-test.mjs tl-feature-test.mjs transcoder-shot.mjs transition-test.mjs
update_manual_125.py verify-fixes.mjs verify-interactions.mjs verify-paste.mjs video-test.mjs white-test.mjs
wipeLeft-test.mjs zh-all.mjs zh-extract.mjs zh-missing.mjs
```

## 12. 实施记录（2026-12-21，用户 m14129「确认」）

- **实施基线**：`S6_BASE = 19517aad41dd0c879f4f876f816c2870cd4c7275`（S6-1 父提交）；清点基线 `d9b0ac6024c16c838dfae2a81fc1fa1e2c584247`。实施前 `git status --porcelain` 为空，`git diff --name-only d9b0ac6..S6_BASE -- demo/tools .tmp-scan` 为空。
- **已落盘（S6-1 单提交，未推送时先本地提交再验证）**：138 个候选 `git mv` 扁平移入 `demo/tools/archive/`；`.tmp-scan/` 14 个 `git mv` 至 `demo/tools/archive/tmp-scan/`；新增 `demo/tools/archive/README.md`（分组清单 138 + 14 与 152 条旧路径映射，仅 code span，无 markdown 链接）；更新 `demo/tools/README.md`、`.github/CODEOWNERS`（追加 `/demo/tools/archive/ @ThomasZjy`）、`docs/知识库/架构与代码目录索引.md`、`docs/状态快照.md`、`docs/README.md`、`docs/知识库/README.md`、P4 方案、交接 §20、ADR-0008–0011 进展句、本 ADR 与台账 T30/变更记录。`renderer/`、`.backup-profile-desktop/`、`.backup-i18n/`、`tools/`、根 `.cmd`/`.ps1`、CI、registry、manifest、fixtures 均未动；0 删除。
- **D 验证**：D1–D7 通过。实施树预检（提交前）：`git diff --check` 0；`p4s3-links.mjs` → 71 md / 450 links / dead=0（`archive/README.md` 被跳过，其清单/映射由 `s6-check.mjs` 校验）；`t25-verify` 20/20；`s6-check.mjs` 通过（138 候选、14 tmp、152 映射、README 计数一致、archive README 0 markdown 链接）。**S6-1 提交/合入**：`82c353641e98682cf7addc0d069d6c83b9658ec5`（`refactor(p4-3): S6-1 归档 demo/tools 历史探针与遗留目录评估`；父 `19517aa`）→ `gh-upload-commits` 成功 → PR #40（https://github.com/ThomasZjy/1-2-Player/pull/40）校验 CI `50842496493` success → PATCH main 快进（merged 2026-12-21T16:10:57Z）→ 临时分支已删 → main push CI `50842760120` success。**D1**（`s6-d1-check.mjs`，`S6_D1 ok=true`）：`S6_BASE..S6-1` 152 条 R100、`--diff-filter=D` 空、移动后 blob 与 d9b0ac6 逐文件 152/152 相等、32 保留 blob 相等（仅 README M）、非 R 恰为 15（`A demo/tools/archive/README.md`、`M demo/tools/README.md`、`M .github/CODEOWNERS`、12 docs M）；impl 顶层 33 / archive 顶层 139 / archive 递归 153 / archive/tmp-scan 14 / 根 `.tmp-scan` tracked 0；`problems: []`。**D2**：`git diff --check` 0；`p4s3-links.mjs` 71 md / 450 links / dead=0；`s6-check.mjs` `S6_CHECK ok=true`（138/14/152/139/153/33/22/0；archive README 0 markdown 链接）；`t25-verify` 20/20；`acceptance-run --target T25 --archive` 只读 exit 2 blocked（基线 1.4.1 构建差异，预期，未改 manifest）。**D3**：`pnpm verify` exit0（Biome 142、SHARED_TYPES_OK modules=16 declarations=16 valueExports=105 tsc=0 program=ok、UNIT_SUMMARY files=24 failed=0、c8 95.27/83.89/93.25/95.27、build `index-B4uWrZ6t.js` 649.62 kB 同 1.4.1）。**D4**：`pnpm e2e:smoke` 43/43（12.1s，failed 0，problems 0）；`pnpm e2e:full` 22/22 exit0（`DONE 2026-12-21T16:04:12.821Z scripts=22 bad=0 totalSec=1169.0`）。**D5**：`$S6_BASE..S6-1` 范围审计 152 R100 + 15 非 R 白名单，无源码/测试/CI/workflows/发布改动；S6-1 后 docs 回填提交只允许 docs/。**D6**：证据 `demo/tools/out/s6-*`、`p4s6-*`、`p4s6-d1.log`、`s6-d1-result.json/.md`。**D7**：PR #40 校验 CI `50842496493`、main push CI `50842760120` success；docs 证据回填与 CI 回填另记变更记录。未 tag/Release；S5、1a/1d、阶段2/MMR/代理/外部工具未启动；旧撤销未改。

## 13. 用户验收与下一步（2026-12-22）

- **验收记录**：用户 m14573 2026-12-22「S6 通过」→ **S6 已验收（验证人：用户；未逐项实机——L3 纯文件归档，依据 D1–D7 证据与用户明确确认）**。验收前用户已按指引 `git pull` 核对本地 HEAD=`fc9177f6eec2a3cb00d25853abeb8a1f999fd9a8`、`git log --oneline -3` 与预期一致、`git status --short` 空；提交/PR/CI 链见 §12 与台账 T30。
- **下一步**：按用户 m13611 2026-12-21 选择，S6 后提交 S5 最小一片 `i18n.ts` 方案（另行 ADR-0013 + 台账 T31 + 独立评审 + 用户确认；确认前不写 S5 源码）；1a/1d 仍未批准；未改旧撤销；未 tag/Release。

> **后续进展（2026-12-22）**：S6 已验收后进入 S5 方案阶段（[ADR-0013](ADR-0013-P4-3-S5-i18n按域拆分与兼容桶.md) Proposed + T31；两轮评审通过、当时待用户确认实施）；用户 m15223 2026-12-22「确认」→ **S5-1 已实现**（ADR-0013 Accepted + T31；S5-1 `1f97f67`，基 `11fa702`；D1–D6 通过、已验收（用户 m15830 2026-12-22「S5 通过」；验证人：用户；未逐项实机——L3 纯结构迁移，依据 D1–D6 证据与用户明确确认））；S5 后续切片、1a/1d 仍未批准；未改旧撤销；未 tag/Release。
