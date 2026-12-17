# 贡献指南

感谢你参与 1-2-Player。提交代码、文档、测试素材或问题前，请先确认：

- 项目以 GPL-3.0-only 发布；提交即表示你同意以同一许可提供你的贡献。
- 不接受从其他项目复制、来源不明或带有限制性许可的代码/素材。
- 不提交客户素材、个人路径、密钥、Token、许可证文件或安装包。

## 开发流程

1. Fork 仓库，从 `main` 建分支（`fix/...`、`feat/...`、`docs/...`）。
2. 安装依赖：`pnpm install --frozen-lockfile`（Node.js ≥22.12、pnpm 11.28.5，`packageManager`/`engines` 已固定）。
3. 提交前运行 `pnpm verify`（Biome lint + format:check + typecheck + test + 覆盖率门槛 + Vite build）；涉及界面/核心流程的改动再运行 `pnpm e2e:smoke`；合并/发版前用 `pnpm e2e:full`（本地全量 16 个 Electron harness，动态端口）。格式化用 `pnpm format`；lint 选型/存量规则基线与覆盖率阈值见 `docs/知识库/架构决策/ADR-0003-质量门禁工具链.md` 与 `docs/质量/P1-质量门禁基线-2026-12-18.md`。
   涉及 UI 的改动请附真实界面截图（不要用设计稿代替实现截图）。
4. PR 描述写清：问题、方案、风险、验证命令、截图/录屏。
5. 每个 commit 使用 `git commit -s` 添加 `Signed-off-by`（DCO 1.1）。

## 代码约定

- 主进程：`main/`；渲染层：`src-react/`；共享模型：`shared/`。
- 不引入新的原生依赖，除非同时给出 Windows 打包/卸载与许可影响。
- 不在渲染层直接读文件；走 `preload` 暴露的 `window.p1`。
- 大文件（PSD/CLIP、2K/4K 序列）不得全量预加载。
- 新增功能必须同步更新 `需求文档.md` 与 `docs/知识库/` 手册；删除/改名的功能也要同步删除文档，不能留旧说明。
- 界面文案全中文；错误提示必须给可执行的下一步。

## 问题报告

使用 `.github/ISSUE_TEMPLATE/bug.yml`，提供：版本、Windows 版本、复现步骤、期望/实际、日志（`%APPDATA%\1-2-Player\logs`）、是否可稳定复现。截图请先遮挡客户素材与个人信息。

## 安全问题

不要公开提 issue，按 `SECURITY.md` 私下报告。
