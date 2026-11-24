# 设计方案：整体开源（GPLv3）— 1-2-Player

> 状态：设计稿，未落代码。拍板后按「阶段 1 → 阶段 4」推进，每阶段可单独发布。
> 决策来源：2026-11-24 用户选择「开源方案 A：整体 GPLv3 开源」。

## 1. 为什么选 A

| 方案 | 许可风险 | 收费/专利 | 成本 |
|---|---|---|---|
| A 整体 GPLv3 开源 | 归零（源码即合规） | 基本放弃「卖闭源软件」，专利仍可申请但难主张 | 低 |
| B 开源核心 + 闭源服务端 | 中（开源边界要长期维护） | 天花板上限高 | 中高 |
| C 免费闭源 | 高（仍属分发，仍要换 LGPL 构建） | 无法收费 | 中 |
| D 收费 + LGPL 构建 | 低 | 可收费 | 4–6 人时 + 长期合规维护 |

关键事实：GPL 只约束「分发给别人」，与收不收费无关；内测包已发给含外包/外部的群，**已构成分发**。选 A 后，随包提供源码即完全合规，不必再换 LGPL 构建（`libx264` 软编是当前唯一 GPL 暴露面，开着也没关系）。

## 2. 开源范围

- **整个应用仓库开源**：`main/`、`src-react/`、`shared/`、`maya/`、`docs/`、构建脚本。
- **不包含**：`runtime/`（Electron 运行时）、`release/`（打包产物）、`dist/`、内测素材、`%APPDATA%` 用户数据、`D:\Work` 项目素材。用 `.gitignore` + 发布清单双重保证。
- **第三方组件**：Electron/Chromium（MIT/BSD）、FFmpeg（GPLv3，gyan.dev 构建）、字体与图标（核对来源）。`dist` 根已有 `LICENSE.electron.txt`、`LICENSES.chromium.html`、7zip 许可；需补一份汇总 `THIRD-PARTY.md`。

## 3. 仓库与文件

新增文件：

| 文件 | 内容 |
|---|---|
| `LICENSE` | GPL-3.0 全文（英文原文，不翻译，避免法律歧义） |
| `NOTICE` | 版权人、年份、项目名；说明「本程序包含 FFmpeg（GPLv3，gyan.dev 构建）」及源码获取地址 |
| `THIRD-PARTY.md` | 依赖清单 + 许可类型 + 链接（npm 依赖用 `pnpm licenses list` 生成后人工核对） |
| `CONTRIBUTING.md` | 提交规范、DCO 声明（`Signed-off-by`）、禁止提交素材/凭证、中文注释约定 |
| `.github/ISSUE_TEMPLATE/*` | bug / feature / question 三档模板；bug 模板要求附「诊断包 + 三句话」 |
| `SECURITY.md` | 私密报告渠道（邮箱），说明不要公开贴诊断包里的路径 |

修改文件：

- `README.md` 顶部加许可徽标与「如何获取源码」两行；
- `package.json` 增加 `"license": "GPL-3.0-only"`；
- `pack-1-2-Player.ps1` 在 dist 根写入 `LICENSE` + `NOTICE` + `源码获取.txt`（指向 release 页）；
- `docs/manual/使用说明.html` 第 12 章许可段落改写为「本程序以 GPLv3 开源，源码见 …」。

## 4. 发布流程（源码与二进制对齐）

1. 每个版本先打源码 tag（如 `v1.2.3-beta.5`），推送到公开仓库；
2. 再用**同一 commit** 构建二进制，7z 包内 `BUILD_INFO.txt` 记录 `commit` 与 `tag`；
3. release 说明里给「对应源码 tag 链接」；
4. 任何二进制补丁必须对应一个新 tag，不改旧 tag（与现有纪律一致）。

自动化：`pack-release.ps1` 末尾校验 `BUILD_INFO.txt` 里的 commit 与 `git rev-parse HEAD` 一致，不一致直接报错退出——避免「二进制与源码对不上」这类最容易被追问的问题。

## 5. 专利与商业化（与开源并行，不冲突）

- **专利**：技术方案随源码公开，属于「已公开」。国内发明专利要求新颖性，公开后自己再申请会被自己的公开破坏（除非在 6 个月宽限期内且属于规定情形）。结论：**若坚持申请专利，必须在公开前提交**；否则走「防御性公开」（公开即阻止他人用同样方案申请）。
- 建议顺序：先提交 2 件（「预览/导出资源隔离 + 呈现帧校验」「Maya 双向同步防回声」），再开源；或直接放弃专利、靠开源 + 服务收费。
- **收费路径**（选 A 之后）：软件本身免费开源；收入来自定制开发、内部部署支持、培训、云端协作/渲染服务（若做，单独闭源服务端，走 B 的边界）。
- **商标**：名称与 Logo 注册商标，防止他人用同名分发改版（这与 GPL 允许 fork 不冲突，GPL 不授权商标）。

## 6. 分阶段与工作量

| 阶段 | 内容 | 估时 | 产出 |
|---|---|---|---|
| 1 | 许可文件（LICENSE/NOTICE/THIRD-PARTY）+ package.json + README + 打包脚本写入 | 2–3 小时 | 合规闭环，可继续内测分发 |
| 2 | 仓库公开准备：清历史敏感信息（路径、内网地址、素材）、补 CONTRIBUTING/ISSUE/SECURITY、CI 只跑 typecheck+test | 4–6 小时 | 可公开的仓库 |
| 3 | 发布流程自动化（tag 对齐校验、release 说明模板） | 2 小时 | 每版本可重复 |
| 4 | 社区运营（首帖、README 英文版、示例工程） | 1–2 天 | 可接受外部 issue |

## 7. 风险与对策

| 风险 | 对策 |
|---|---|
| 历史 commit 里出现过本机路径/内网信息 | 公开前 `git log -p` 全量扫一遍；必要时用新仓库（`git init` + 单次 squash 提交）代替推历史 |
| 用户素材/工程被误提交 | `.gitignore` 覆盖 `demo/`、`release/`、`dist/`、`*.mov/*.png` 等；公开前跑一次 `git ls-files | grep -E '\.(mov\|mp4\|png\|psd)$'` 人工确认 |
| 开源后被 fork 商用 | GPL 允许，但 fork 也必须开源；商标与「官方版本」标识区分 |
| 专利与开源顺序搞反 | **先专利、后开源**；或明确放弃专利 |
| 内测群已拿到旧包 | 旧包继续可用；新版本附源码链接即合规 |

## 8. 验收标准

- [ ] `LICENSE`/`NOTICE`/`THIRD-PARTY.md` 齐备，`package.json` license 字段正确；
- [ ] 打出的 7z 根目录含 `LICENSE`、`NOTICE`、`源码获取.txt`；
- [ ] `BUILD_INFO.txt` 的 commit 与 tag 能被脚本校验；
- [ ] 公开仓库 `git ls-files` 内无素材、无 `%APPDATA%`、无内网地址；
- [ ] 使用说明第 12 章与实际许可一致；
- [ ] （若做专利）申请日早于首次公开日。
