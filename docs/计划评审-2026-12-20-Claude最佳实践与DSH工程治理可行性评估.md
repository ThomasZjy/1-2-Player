# 计划评审：Claude Code 最佳实践文章、DSH 可行性对照与本项目落地评估（2026-12-20）

> 状态：**只读调研与 L0 文档建议；未安装任何插件/依赖，未修改 AGENTS.md、权限、沙箱、CI、分支保护或产品代码，未启动 P4/MMR/代理 spike，未发 tag/Release**。提交 `176e173` 已推送 origin/main（CI run 50509685103 success）。
> 来源：用户 m06205 分享 [Rethinking Claude Code best practices（Lydia Hallie，claude.dev，2026-12-16）](https://claude.dev/blog/rethinking-claude-code-best-practices/) 及其后的 DSH 逐项可行性摘要；用户 m06206/m06207 分享两张手机截图（「AI 自动化测试最佳实践来了」麦小／「七、我对 AI 自动化测试的一点思考」小麦；长截图被压成 144×2560，只读到概览标题与结构，不据此引用细节）。
> 相关基线：`docs/产品改造台账.md` T1–T23、验收自动化阶段1（用户 m05864 选①，提交 `c2e1b4c`）、`docs/知识库/playbacktool-结构与流程-思维导图-2026-12-19.md`、`docs/计划评审-2026-12-19-外部方案对比与可行性评估.md`、`docs/计划评审-2026-12-19-验收自动化与证据流程.md`、AGENTS.md 变更分级。取证时间 2026-12-20；仓库 HEAD `c2e1b4c`（origin/main 同步）。

## 0. 先说结论

1. **方向认同，但不能全盘照搬。** 这篇文章最有价值的不是 Claude Code 的某个配置，而是四条工程原则：软指令与硬约束分离、生成与验证分离、按风险分配人工审查、确定性门禁守住不可逆动作。这与播放工具现有体系（分级确认、独立评审、验收不自判、发布干跑、质量门禁、验收自动化阶段1）同向，无需推倒重来。
2. **对 playbacktool 有直接价值的补强只有 4 项**：① 给验收/回归机制本身加保护（CODEOWNERS、分支保护、CI 必过、验证脚本不随功能单一起改）；② 区分「用户批准范围」与「可逆动作」——发布、强制推送、删除数据仍须另行确认；③ 验收自动化阶段2 前先做「故意失败测试」自证；④ 给 AGENTS.md 定期去重瘦身（但当前不是紧急事项，不在本轮修改）。
3. **DSH 可行性大方向成立，但原摘要有两处需要校正**：①「DSH 没有模型分类器型 Auto Mode」就默认 DSH 来说没问题；但社区插件「dsh-permission-rules」的 README 自称规则可配置为模型评审未知项（是第三方插件、非正式发布能力）；不能把「规则引擎」和「有 LLM 评审」写成互斥。② DSH 的官方桥接是真实存在的（`@deepseek-ai/dsh-hooks-claude-code`、`@deepseek-ai/dsh-hooks-codex`，位于 `packages/experimental/`），Stop 可阻断续一步，但官方 README 自己标注是部分支持：如 Codex 桥 `stop_hook_active` 恒为 false、`last_assistant_message` 恒为 null、`{continue: false}` 不生效；Claude Code 桥只覆盖其 30 个事件中的 7 个；不能当成 Claude Code 的 1:1 Stop 等价物。
4. **Windows 本地沙箱是实际限制**：官方进程沙箱章节写明 Windows ACL 受限令牌后端部分强制执行（read-only 不授予可写根、workspace-write 允许工作区+临时区），而且**网络与进程可见性不在该模式定义范围**。远程沙箱（如 `@neevcloud/dsh-sandbox`，gVisor）才真正把执行世界搬走，但需要外部服务凭据与规则随行分发；这不是本项目当前该启动的事。
5. **文章里最该实际使用的是「先能失败」**。当前 CI 只跑 smoke（约 43 项），全量 21 个 E2E harness（约 19 分钟）和小版本发布依赖本地人工执行；验收自动化阶段1 已验证「自动失败 → exit 1 / 版本守卫 exit 2」，但没有端到端地在真实仓库上故意破坏一次，仍在自检范围之外（见 §5、§7）。
6. **不启动 P4、不加新框架插件、不把验收自动化阶段1 扩为阶段2、不改旧撤销、不重开 T17/T18/DEF-001/002/003、不发 tag/Release。** 用户如果认可，优先处置是 L0 文档（一页边界摘要、AGENTS.md 适当去重）与仓库平台的保护设置；任何代码/流程/CI/规则改动另行确认。

## 1. 文章事实核查（先看事实，再谈照搬）

我拉取了原文页面（HTML 可读，约 4.4 万字去标签文本；引用均来自公开网页）。以下只列与本项目决策相关的要点：

| 原文要点 | 核对结果 | 备注 |
|---|---|---|
| 作者 Lydia Hallie，Playbooks，2026-12-16，38 分钟阅读 | 属实（页面元数据一致；首页也列出） | 原文链接：[Rethinking Claude Code best practices](https://claude.dev/blog/rethinking-claude-code-best-practices/) |
| 四个部分：Steering / Approving / Environment / Checking；另讲 coordinator 编排 | 属实（TREE 章节可见：Remove unnecessary instructions / Let auto mode approve commands / Set deny rules for what you can't undo / Run commands in a sandbox / Run long sessions in the cloud / Add checks Claude has to pass / Run your checks in a hook / Run the same CI on every PR / Let Claude review every PR first / Let one session start the others / Give Claude a bigger task） | 与用户摘要结构一致 |
| `/doctor prompt-audit`、`/context` 用于提示词审计 | 原文出现两者；原文明确 prompt-audit 只审查、不自动修改 | 属于 Claude Code 产品命令，**不是 DSH 命令**，不能在 DSH 里照抄 |
| Auto Mode 由独立分类器模型判断；旧 allow rule 如 `Bash(git push *)` 会连 `--force` 一起放行 | 原文有；文章引用 Claude 内部测试 1,053 名付费测试者中仅约 14% 的人拦下故意植入的危险命令，Auto Mode 拦下 89%，但文章明确说这不代表真实会话逃逸率 | 数字是文章引用，未经我复核 |
| Stop Hook 退出码：0 通过可停；2 反馈后继续；1/其他被视作 hook 自身坏了 | 原文明确写出；失败测试通常 exit 1，需要显式转 2 并把失败输出送 stderr | 任何「Stop 强制检查」必须理解这一语义差异 |
| CODEOWNERS 保护测试、hook、CI 配置；默认分支要求 PR、CI、reviewer | 原文有；并提到 Claude 以你的身份推送时，管理员也要受限 | GitHub 分支保护/CODEOWNERS 是真实平台能力；官方说明还有「保护者不足时可让 PR 由 CI 必须通过、但不依赖自我审批」的变体 |
| 云端会话规则/钩子不一定完整加载；deny rules 不覆盖内置 GitHub 工具；你以自己身份推代码 | 原文有；并说 repo 的 `.claude/settings.json` 可能放宽设置，克隆前要看 | 与 DSH 云/远程沙箱规则分发问题同构 |

**用户摘要与原文的差异（不影响结论）**：摘要说「所有 PR 运行同一套 CI，CI 才是统一关卡」——原文更像「你希望同一个 `scripts/check.sh` 在每次结束和每个 PR 都跑」，属于实践建议而非工具强制保证。摘要中的「/context、/doctor prompt-audit 先运行」在 Claude Code 内成立；在 DSH 里没有这些命令，对应能力要用 DSH 自己的配置检查/只读审计方式代替。摘要的良好之处是把「软指令 vs 硬约束」讲透了，但不要据此认为 DSH 也有同名按钮。

## 2. DSH 可行性：对照官方来源与社区事实

> 说明：当前会话是 DeepSeek Harness 0.3 系列（本机 `D:/dsh-bin/resources/app.asar/dsh`，Web GUI 127.0.0.1:9107）；官方 README 自述 developer preview、会有破坏性变更。以下「官方」指 `deepseek-ai/deepseek-harness` 仓库/官方文档站；「社区」是第三方 npm/仓库，成熟度需自行评估，本会话未安装。

| 文章机制 | DSH 中对应现实 | 可行性 | 对 playbacktool 是否值得现在做 |
|---|---|---|---|
| CLAUDE.md 精简 | DSH 有按工作区隔离的记忆/规则机制；本会话实际加载的是仓库根 `AGENTS.md`（用户消息中注入），不是 Claude Code 的命令；DSH 不必依赖 Claude Code 的兼容 preset | 可行 | **暂缓**。AGENTS.md 现在约 4K 字符级别，含硬规则+变更分级+文档真相+技术约束，难以直接删；可做「保留原因/删重复流水段落」的 L0 清理，1.4.0 后另议 |
| Auto Mode 模型审批 | DSH 默认是权限模式/规则审批：本会话环境为 danger-full-access（仅用于此工作区任务），审批提示关闭。默认没有 Claude Code 同名的 `autoMode` 分类器 | 部分可行 | 不引入第三方权限插件；继续用「变更分级 + 默认审批 + 不可逆动作显式确认」 |
| deny/allow/ask 规则 | 社区 `PerryLink/dsh-permission-rules` README（0.10.2，自述核验 DSH 0.3.0-rc.4，本会话检索到）：YAML 规则、工具/路径/argv 匹配、项目 `.dsh/rules.yaml` 默认 restrict-only、部分内置 deny/ask 不可被项目覆盖；README 还写「规则裁决已知，评审模型裁决未知」及网络策略/本地代理。**属第三方、未在本工作区安装验证** | 第三方可行，但规则≠语义分类器 | 不安装、不新增规则层。风险：规则文本匹配可被等价写法/嵌套 shell/脚本副作用绕过（原摘要也承认），继续以沙箱/最小权限/显式确认兜底 |
| 沙箱 | 官方 `dsh-sandbox`（[进程沙箱文档](https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/sandbox.md)）：`read-only` / `workspace-write` / `danger-full-access`；Linux bwrap/Landlock、macOS Seatbelt、**Windows ACL 受限令牌**；只管控文件系统效果，明确写「网络与进程可见性不在此词汇」；Windows 子进程忽略额外可写根授权、部分强制执行 | 本地可行但平台有限；远程可更高隔离 | 不切开发环境。继续遵守「不打印 token/不读凭据」；任何远程沙箱要单独方案 |
| 云端独立环境 | 社区/第三方 `@neevcloud/dsh-sandbox` 自述把 files/Bash/PTY/LSP 移入 gVisor 临时 Linux 沙箱；需要 npm 安装与服务凭据；规则/插件不会自动随机器走 | 可行，但引入外部服务与分发成本 | **暂缓/P4 之后按需**；若要用，先做治理三件事：凭据最小化、规则注入校验、产物回收路径 |
| Stop Hook 必过检查 | 官方 `@deepseek-ai/dsh-hooks-claude-code` 与 `@deepseek-ai/dsh-hooks-codex`（均在 `packages/experimental/`，[Claude 桥 README](https://github.com/deepseek-ai/deepseek-harness/tree/master/packages/experimental/hooks-claude-code)、[Codex 桥 README](https://github.com/deepseek-ai/deepseek-harness/tree/master/packages/experimental/hooks-codex)）：在 `agent/turn-stopping` 上 blocking 结果经 `steer()` 让模型再走一步。**部分支持**：Claude 桥覆盖 30 个事件中的 7 个；Codex 桥 Stop 阻断可用但 `stop_hook_active` 恒 false、`last_assistant_message` 恒 null、`continue:false` 不生效；只跑 command hook | 协议桥可用，但不等价于原文的 Stop 完整语义；`experimental/` 因版本可变动 | **不装、不写钩子**。我们的验证仍是 verify + smoke + 全量 E2E + 验收；stop 钩子若以后要试，先只做只读提示，绝不自动提交/合并 |
| Goal / `/goal` 状态机 | DSH 有 `create_goal` / `get_goal` / `update_goal`、max_goal_rounds、blocked 门槛等（本会话工具描述可见）；官方文档 [tool-catalog](https://deepseek-harness.github.io/deepseek-harness/reference/tool-catalog.md)。它不是自动调用测试的验证器；完成仍由调用方诚实声明 | 有对应能力，但不能替代 CI | 不用 Goal 替代验收。会话内 goal 仅在长任务时辅助，不改变「完成/验收」规则 |
| Subagent 独立评审 | DSH subagent 可新上下文评审，本轮上份评估的结论：同会话派生的只读 reviewer 不是独立 reviewer；无共享上下文的干净 reviewer 仍是强补强 | 可行 | 已在做（如 p3b 四轮只读评审）；跨模型/多 reviewer 留到 1.4.0 后 |
| CI / CODEOWNERS / 分支保护 | 与 DSH 无关，是 GitHub 平台能力。本仓库当前 `.github/workflows/ci.yml`：push main + PR 跑 verify（lint、format、typecheck、unit、coverage、build、smoke），**分支保护设置尚未核验**；仓库内无 `.github/CODEOWNERS` 文件 | 平台可行 | **值得评估**（仅建议，不改平台设置）：先加 CODEOWNERS（覆盖验收 harness、acceptance manifest、perf baseline、CI 配置），再请仓库所有者决定是否开分支保护 |

**对原摘要的校正小结**：（a）官方确实提供了两个 hooks 桥，但「全部五种 handler」是第三方 `dsh-cc-hooks` 的宣称；official 桥只跑 command hook 且部分支持，Windows 上也不要依赖裸 exit code 2；（b）第三方 permission-rules 有可选「评审模型」环节，不是纯规则；（c）Windows 沙箱是 ACL 受限令牌、部分强制，不能说「高度可行甚至比 Claude Code 更成熟」；需要更强隔离应选远程一次性环境，而不是把本地 ACL 当强边界。

## 3. 与本体系逐项对照（含验收自动化阶段1 与阶段2）

| 外部建议 | playbacktool 现状 | 缺口/风险 | 建议 |
|---|---|---|---|
| 用工程环境代替提示词堆叠 | AGENTS.md：硬规则、L0–L3 变更分级、文档真相、多 agent 写范围、提交/验收/发布门槛；`docs/状态快照.md` 与交接是短入口；每 L2/L3 都有执行卡 | AGENTS.md 较长，但内容多是有原因的约束（变更分级源自评估 v1.1）；规则之间偶有措辞重复 | 不重写规则。可在 1.4.0 后作 L0「按来源合并重复句」；保持每句写原因 |
| 先写验收测试再改代码 | T 卡 U（用户任务级）+ D（开发/回归），单测/覆盖率门槛 + E2E harness + parity 65 场景（重渲染基线 RGBA SHA-256 全等）+ perfGate 预算 B | E2E 全量本地约 19 分钟，CI 只 smoke；新 L2 卡通常先有实现再补 harness（如 t24 随后） | 不新增规则；下个 L2 在开工前把验收断言写进卡（当前卡已有 U 项）；必要时先写失败断言再实现 |
| 让模型真跑应用 | `e2e:smoke`（真实 Electron+CDP 动态端口）、全量 21 harness、t24 原生对话框 Win32、t19/t20 画笔窗/橡皮筋、真实导出 MOV/PNG、WorkBuddy 实机截图 | 需要真实桌面窗口/键鼠的项自动化脆弱（t18/t19 CDP 偶发超时、UC-04 画笔窗一次环境性失败） | 保持隔离 userData；自动化结果标「自动取证/需人工」，环境瞬态失败保留证据、不静默吞 |
| 统一测试入口/CI | `pnpm verify`（lint/format/typecheck/unit/coverage/build）、`pnpm e2e:smoke`、合并/发版前 `e2e:full`；CI `verify` job 在 windows-latest | CI 不跑全量 E2E；本地 verify 与 CI 命令不完全同一（CI 多一步 smoke）；脚本可被功能提交一起改 | 保持；若开分支保护，建议把 `verify` 设为 required check；合并窗口仍由集成者复跑全量 |
| 保护验证机制本身 | 验收卡、harness、基线在仓库内；当前没有 CODEOWNERS；分支保护状态未核验 | Agent 可同时改测试和实现（历史上只在流程上要求独立评审） | 建议新增 `.github/CODEOWNERS`（待用户确认）；平台级保护由仓库所有者设置，不假称已完成 |
| 独立 reviewer | `p3a-design-reviewer`、`p3b-design-reviewer` 四轮独立评审；实现者不主持验收；用户 U 验收记录原话与日期 | 独立 reviewer 与实现者可用同一模型；跨模型/第二人审查成本与收益未定量 | 继续按 L2/L3 执行；不把「模型独立」等同「责任转移」。高影响版本（1.4.0）建议用户或外部人再核一次 |
| 按风险分配人工审查 | 变更分级 L0 直接改 / L1 3–5 行方案+条件 / L2 方案确认+U+D / L3 ADR+迁移+回滚+设计评审 | P0/P1 stop-the-line；但「凭证据直接通过」允许不逐项实机（用户明确授权） | 保持；对外发布/不可逆动作按 L2/L3 口径**不由 agent 代替确认** |
| 不可逆动作硬拒绝 | 发布须干跑+用户确认；已推 tag 不改；不删用户真实 userData/不杀非自身进程（验收 runner 明示）；P2a 命令层权限门禁+能力矩阵 | DSH 会话本身是 danger-full-access 管理工具，文件/进程层并非技术不可越（靠行为约束）；本机沙箱约束不被当作安全边界 | 不为了「技术硬」而草率装规则插件。可在未来用审批为发布/force-push/删除类动作独立拦截（P2a 之外另行） |
| 故意失败自证门禁 | 验收自动化阶段1 自检：守卫反例 exit 2、失败反例 exit 1；perfGate 单测含 BLOCK；T23 归档只读 | **尚未做过**「在真实仓库故意弄坏验证脚本/测试，确认 CI/hook/保护挡住」的演练；且阶段2 未批准 | 阶段2 的验收条件之一请加「故意失败」演练；本轮不执行（避免制造失败变更） |
| 验收自动化（阶段1 已做） | `demo/tools/acceptance-run.mjs` + manifest T23：12 U/30 断言/5 图；隔离 userData 复跑、版本守卫、只读归档；输出六段 summary+result.json，绝不写已验收；自检 9/0/3 | 只覆盖 T23；阶段2 未做；人仍需看摘要点选 | 继续保持阶段1 边界。文章的「独立 reviewer 先审查 PR」与阶段2 的跨模型 reviewer 是同一补强项，列 1.4.0 后另批 |
| 文档/流程不要无限膨胀 | 当前 55 篇 docs markdown 约 1.06MB；本轮再增评估文档本身也是负担；此前已提出文档真相/执行卡/链接检查 | docs 体量在过去一周快速增长，重复叙述（大段历史状态在快照、台账、交接三处重复） | 本评估保持简短可操作；不新增第二真相源。以后把长篇「已完成历史」移到归档，入口文件只保留当前状态+链接（L0，另协商） |
| 成本/合并零碎提交 | 本周期提交较细；文章建议小步可回滚 + 成本监控 | 我们无成本仪表盘；但预算 B/性能基线不是成本 | 不做成本监控。保持一次提交单一主题（方便 revert），合并不硬性要求 |

## 4. 验收自动化与本评估的关系（不扩阶段）

- **阶段1（已做）解决「证据收集与结论把关」**：自动跑 t24/t23，生成一页六段摘要 + result.json；版本守卫拒绝错构建；不自动写已验收；用户点选通过/有问题/需人工。
- **文章提供的是「验证机制本身的可信度」**：测试能改、CI 仅 smoke、没有 CODEOWNERS/分支保护时，自动化摘要可能基于被改松的断言。**因此阶段2（HTML 墙、截图差异、自动选 harness、重试、CI artifact、跨模型复核）暂不建议此时扩**；优先级应是把阶段1 的 harness/manifest/基线保护好，并做一次故意失败自证。
- 可选的低成本增强（**仅提案，不写码**）：在已有 manifest/result 增加「本轮断言由哪个 harness 版本/哈希执行」字段（类似 perfGate 的 scriptHash 做法，已有先例）；把验收脚本哈希写进摘要环境头。它属于阶段2 或单独小改动，需另批。

## 5. 建议的落地顺序（与文章建议的区别）

**现在（无需代码，L0/平台设置）**
1. 读这份评估，确认是否接受「不装插件、不照搬 DSH 配置」的结论。
2. 用户/仓库所有者决定是否加 `.github/CODEOWNERS` 并启用 `main` 分支保护（要求 `verify` 通过；若只有一名人工，可先只要求 CI，不要求自我审批）。本轮没有改这些。
3. 可以在 1.4.0 候选验收时做一次**只读演练**：在临时分支故意让一条测试失败，观察本地 `pnpm verify` 与 PR CI 是否变红——不合并、不留红灯在 main。
**1.4.0 之后（各有独立确认）**
4. AGENTS.md 的 L0 去重（合并重复句、把历史流水移出入口；不改规则）。
5. 验收自动化阶段2 仅在做完故意失败自证、并确认 1.4.0 U 验收之后另议；跨模型/干净上下文 reviewer 作为其中一项补强。
6. 如以后要远程沙箱/自动钩子：先列凭据、网络、规则注入、回归成本，再起小范围 spike；不直接放入主流程。

**明确不做**：不在 DSH 里照抄 `/auto-mode-setup`、`/doctor prompt-audit`；不装 `dsh-permission-rules`/`dsh-cc-hooks`/远程沙箱；不靠 Stop Hook 或 Goal 替代人工验收；不自动提交、合并、发布；不启动 P4/MMR/代理 spike；不重开 T17/T18 与 DEF-001/002/003；不改旧撤销；不发 tag/Release。

## 6. 与上一轮外部方案对比的差异

- 上一轮（m05665）结论「不装任何工具、不改规则/流程；VISION 延后；验收自动化仍推荐①」仍成立；① 已在 m05864 选后实现为阶段1 且自检通过。
- 本轮新增的可用线索只有平台层：CODEOWNERS/分支保护/required check，以及「故意失败一次」的演练；全是平台/操作动作，不是新依赖。
- 两张手机截图来自社交媒体文章（非官方文档）。按可读部分，其观点（AI 测试需留下可复用的用例/脚本/规则/Skill，测试全绿≠方向对，人的业务理解与测试思维更重要）与本评估一致；正文长图分辨率太低，未引用其具体数字或案例。

## 7. 需要用户拍板的事（不默认执行）

| 事项 | 建议 | 未确认时状态 |
|---|---|---|
| 是否在仓库加 `.github/CODEOWNERS` 保护验收工具/基线/CI 配置？ | 可做（纯文本配置，不改产品） | 未做 |
| 是否开启 GitHub `main` 分支保护（required check: `verify`）？ | 请仓库所有者评估；若单人维护可只要求 CI 通过 | 未核验/未改 |
| 是否 1.4.0 前做「故意失败→门禁变红」演练？ | 可做，用临时分支/临时副本，不污染 main | 未做 |
| 是否 1.4.0 后瘦身 AGENTS.md？ | 可做 L0，保持规则不变 | 未做 |
| 是否批准验收自动化阶段2？ | 建议暂缓，优先保护验证机制 | 未批准、未实施 |
| 是否启动 P4/远程沙箱/钩子实验？ | 不建议；各自需单独方案与确认 | 未启动 |

## 8. 限制

- 原文为 2026-12-16 发布的 Claude Code 实践；Claude Code 产品命令/配置随时间变化，文中示例不能直接套到 DSH。
- 第三方插件信息来自其 README/索引页和搜索结果，未在本机安装运行；版本号与 DSH 兼容性可能变。
- 官方 hooks 桥路径为 `packages/experimental/`，属于实验性包；其 README 所述限制会随版本变动。
- 本次没有验证 GitHub 分支保护实际设置（需仓库所有者在网页确认）；也没有制造失败提交来实测 CI。
- 一切仍以 `docs/产品改造台账.md` 为状态真相源；本文不改变任何 T 状态或验收记录。
