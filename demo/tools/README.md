# demo/tools — 验证、验收与基准工具说明

> 2026-12-20 P4 第一批 L0 新增；2026-12-21 P4-3 S6-1 更新目录事实（历史探针已归档到 `archive/`）。这里是**开发/验收工具**，不是产品运行时代码；产品入口仍是 `src-react/` + `main/`。
> 活动 harness 的权威清单是 [`demo/tools/e2e-registry.json`](e2e-registry.json)（当前 22 个：21 个 Electron harness + `t25-verify` 静态/手册检查）。`out/` 是 gitignored 的本地证据目录，不入库。

## 1. 目录里有什么

当前 `demo/tools/` 顶层有 **33 个 tracked 文件** = 22 个 registry harness + 11 个入口/helper（`README.md`、`e2e-registry.json`、`acceptance-manifest.json`、`acceptance-run.mjs`、`check-manual-status.py`、`p3a-parity.mjs`、`p3b-bench.mjs`、`t19-win.ps1`、`t24-dialog-win32.ps1`、`serve.js`、`capture-cdp.mjs`）。目录保留 `capture-app/`、`fixtures/`、`out/`（ignored）并新增 `archive/`。

| 路径 | 说明 |
|---|---|
| `e2e-registry.json` | 活动 E2E harness 登记（name / file / defaultPort / suites）；`run-e2e-full` 与 `run-e2e-smoke` 都读它 |
| `t6-verify.mjs` … `t25-verify.mjs` | 22 个活动 E2E harness（见 §3）：21 个启动 Electron（各自启应用、隔离 userData、动态/默认端口），`t25-verify` 只做静态/手册检查、不启 Electron 也不占端口；结果写 `out/` |
| `acceptance-run.mjs` | 验收自动化阶段 1 runner（用户 m05864 选①批准）：按 `acceptance-manifest.json` 取证并汇总 |
| `acceptance-manifest.json` | T→U 项/断言/截图映射；当前 targets：`T23`（归档）、`T25`（v1.4.1，5 个 harness，96 条断言，9 个 U 项） |
| `check-manual-status.py` | 手册状态文案/版本/归档只读检查（t25-verify 调用；bundled Python + pypdf） |
| `p3a-parity.mjs` | P3a 渲染计划迁移的旧/新实现像素 parity（65 场景，对照 `fixtures/p3a-parity-baseline.json`） |
| `p3b-bench.mjs` | P3b 性能基准/门禁（配套 `fixtures/` 下 perf 基线/预算/归档报告；只读基线） |
| `fixtures/` | 测试夹具（parity 基线、性能基线/预算/报告）；测试/基准只读，不覆盖原件 |
| `capture-app/`、`serve.js`、`capture-cdp.mjs` | FBX demo 截图壳与静态服务/采集入口（`demo/fbx/README.md`、`docs/FBX骨骼预研.md` 用） |
| `t19-win.ps1`、`t24-dialog-win32.ps1` | 活动 harness 的窗口/输入与原生对话框 helper（t19/t20、t24 调用；不是历史探针） |
| `archive/` | **历史探针存档（2026-12-21 P4-3 S6-1）**：顶层 138 个历史探针 + `archive/tmp-scan/` 14 个（原 `.tmp-scan/`），共 152 个文件只 `git mv`、不删除、内容零改；`archive/README.md` 有分组清单与旧路径映射（`demo/tools/<name>` → `demo/tools/archive/<name>`）。**历史存档、不是入口或门禁、不保证可直接复跑**；`archive/` 顶层 tracked 139（含 README）、递归 153 |
| `out/` | gitignored：日志、result JSON、截图、acceptance 证据、干跑/解包/基准产物；`out/` 下文件名/目录可覆盖，但**已归档的验收证据不要改** |
## 2. 常用命令

先确保已构建渲染端（`pnpm build:react` 或直接 `pnpm verify`）；本地 E2E 需要 `runtime/playbacktool.exe` 与 Electron 环境（见仓库 README/状态快照；CI 环境回退到 devDependency）。运行前确认没有其他 E2E 或桌面操作在跑。

```powershell
pnpm verify                       # Biome lint + format:check + typecheck + 单测 + c8 覆盖率 + Vite build
pnpm e2e:smoke                    # CI 冒烟：仅 t15（43 项），动态端口，约 12s
pnpm e2e:full                     # 全量 22 harness 顺序跑（约 19.5 分钟；输出 out/e2e-full-summary.log）
node scripts/run-e2e-full.mjs t25-verify t24-verify   # 只跑指定 harness（名称须在 registry）
node demo/tools/acceptance-run.mjs --target T25        # 验收自动化重新取证（隔离 userData，约 3–4 分钟）
node demo/tools/acceptance-run.mjs --target T25 --archive [<dir>]   # 只读汇总已有归档证据（不重跑）
node demo/tools/acceptance-run.mjs --help             # 完整用法/退出码
node demo/tools/t25-verify.mjs    # 手册状态检查 + 静态断言（不启动 Electron；约几秒）
node demo/tools/p3a-parity.mjs    # 渲染 parity（只读基线；--write 仅旧实现可写）
node demo/tools/p3b-bench.mjs     # 性能基准/门禁（用法见 --help；报告写 out/）
```

说明：

- `pnpm e2e:full` 是本地发版前回归（约 19.5 分钟）；CI 只跑 `pnpm e2e:smoke`（见 `.github/workflows/ci.yml`）。
- `scripts/run-e2e-full.mjs` 可接受 harness 名称参数，只跑指定项（实际清单以 registry 为准；头注释数字已由 P4-1e 校正为 22）。
- `acceptance-run` 有版本守卫：**阻断未提交的产品代码/配置改动**（`docs/`、`demo/tools/`、`tests/` 等非产品改动仅告警；目标可另加 `package.json` 等允许项），待验构建哈希须匹配 manifest；只写 `demo/tools/out/acceptance/<T>-<stamp>/`（`summary.md` + `result.json` + 证据副本）；不碰真实 `dist/1-2-Player/.user-data`、不杀非自身进程、不写“已验收”。`auto-pass` 只代表自动断言通过，仍需用户点选验收；`--archive` 的汇总不等于新的运行。

## 3. 活动 harness（22 个，来自 `e2e-registry.json`）

| harness | 文件 | 默认端口 | suites |
|---|---|---:|---|
| `t6-verify` | `demo/tools/t6-verify.mjs` | 9383 | full |
| `t6b-verify` | `demo/tools/t6b-verify.mjs` | 9386 | full |
| `t6c-verify` | `demo/tools/t6c-verify.mjs` | 9387 | full |
| `t7-verify` | `demo/tools/t7-verify.mjs` | 9388 | full |
| `t8-verify` | `demo/tools/t8-verify.mjs` | 9389 | full |
| `t9-verify` | `demo/tools/t9-verify.mjs` | 9392 | full |
| `t10-verify` | `demo/tools/t10-verify.mjs` | 9420 | full |
| `t11-verify` | `demo/tools/t11-verify.mjs` | 9430 | full |
| `t12-verify` | `demo/tools/t12-verify.mjs` | 9440 | full |
| `t13-verify` | `demo/tools/t13-verify.mjs` | 9450 | full |
| `t14-verify` | `demo/tools/t14-verify.mjs` | 9460 | full |
| `t15-verify` | `demo/tools/t15-verify.mjs` | 9431 | smoke, full |
| `t16-verify` | `demo/tools/t16-verify.mjs` | 9470 | full |
| `t17-verify` | `demo/tools/t17-verify.mjs` | 9471 | full |
| `t18-verify` | `demo/tools/t18-verify.mjs` | 9480 | full |
| `t19-verify` | `demo/tools/t19-verify.mjs` | 9490 | full |
| `t20-verify` | `demo/tools/t20-verify.mjs` | 9492 | full |
| `t21-verify` | `demo/tools/t21-verify.mjs` | 9494 | full |
| `t22-verify` | `demo/tools/t22-verify.mjs` | 9495 | full |
| `t23-verify` | `demo/tools/t23-verify.mjs` | 9496 | full |
| `t24-verify` | `demo/tools/t24-verify.mjs` | 9497 | full |
| `t25-verify` | `demo/tools/t25-verify.mjs` | 9498 | full |

- 启动 Electron 的 21 个 harness 支持 `PT_E2E_PORT` 动态端口；默认端口仅单独运行时回退使用，不要共享端口并行。`t25-verify` 不启 Electron、不读 `PT_E2E_PORT`。
- `t15-verify` 是唯一 smoke（CI 跑）；其余为 full（本地合并/发版前跑）。
- 新增/调整 harness：改 registry，必要时更新 `acceptance-manifest.json` 的 U 项/断言映射，并在提交说明/台账记录。

## 4. 约定与红线（写测试前先看）

- 一次只跑一个 E2E/验收；运行期间不要操作键鼠、不要同时改 `dist-react/` 或重新 build。
- 每个 harness 使用自己的临时/隔离 userData 与 out 目录；**不要修改真实 `dist/1-2-Player/.user-data`**，也不要用会优先启动旧 dist 包的根 `1-2-Player.cmd` 做验收（dev 启动用 `scripts/launch-test-build.*`，候选/正式包用各自解压后的 `1-2-Player.exe`）。
- 夹具只读：`tests/fixtures/`、`demo/tools/fixtures/` 不被测试覆盖；需要改夹具先说明并另备证据。
- 证据保留：失败/超时/过期证据不覆盖，重新运行生成新目录/新文件；归档证据只读。
- 退出码 0 + 自动断言通过 ≠ 用户验收；不要自动写验收记录或关闭缺陷；P0/P1 停止开新功能。
- 优先复用已有 harness/seam；新增测试先证明现有实体无法覆盖，避免为一次性检查新增依赖/框架。

## 5. 已知环境坑（简要）

- 前台全屏游戏/高负载可能让焦点类/画笔窗 CDP 等待超时（t19/t20 曾出现 `BRUSH_CDP_TIMEOUT`）；先确认前台无游戏、关闭其他 E2E，再重跑并保留失败证据；不要当作用户验收通过。
- `t24` 除隔离 out 外还会用系统临时目录（runner 会设 TEMP/TMP 到证据目录）；`t23` 使用隔离 userData/assets/export。
- 直连 `git push` 可能超时；提交/推送/CI 以实际结果为准（发布/回填记录见台账）。
- 需要 bundled Node 时用状态快照/交接里的绝对路径；不要把 `ELECTRON_RUN_AS_NODE` 带进 Electron 启动环境。

## 6. 历史与维护

- **2026-12-21 P4-3 S6-1 归档（[ADR-0012](../../docs/知识库/架构决策/ADR-0012-P4-3-S6-demo-tools归档与遗留目录评估.md) / 台账 T30；用户 m13611 选定先 S6 再 S5-i18n，m14129 确认实施）**：S6 清点基线 `d9b0ac6` 时顶层 171 = 22 registry harness + 11 入口/helper + 138 历史探针；138 个探针 `git mv` 扁平移入 `demo/tools/archive/`，根 `.tmp-scan/` 14 个移入 `demo/tools/archive/tmp-scan/`，不删除、不改内容（R100）；`renderer/` 经核实是 `PT_REACT=0` P0 兼容模式仍用、保留；`.backup-profile-desktop/`、`.backup-i18n/` 本轮不动；历史台账/交接里的旧 `demo/tools/<name>` 路径叙述不改写，由 `archive/README.md` 的映射覆盖。
- 现在顶层只保留活动 harness 与 11 个入口/helper；不要在顶层堆一次性探针。新增/移动归档项须同步更新本页、`demo/tools/archive/README.md`、[架构与代码目录索引](../../docs/知识库/架构与代码目录索引.md) 与 ADR/T30，并重跑 S6 只读自检（`out/` 下脚本与证据，gitignored）；删除需另行确认。
- 本目录说明属 P4 第一批 L0；目录/入口变化时更新本页，并在 `docs/README.md` 的知识库/工具索引中保持可发现。
