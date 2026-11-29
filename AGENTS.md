# 项目规则

## 硬规则
- 先给技术选型方案和风险清单，确认后再写代码
- 按需求文档的分阶段顺序推进，不要一次做完所有功能
- 有争议或暂不可实现的功能，一律放入设置面板，灰显并配小字说明
- 每次完成任务后，更新需求文档中的阶段状态
- 开工前先读 `docs/产品改造台账.md`，回复中引用台账 ID（T1/T2…）
- 没有运行证据不得写“完成”；浏览、弹窗、占位、设计稿不得标“已实现”
- 用户否决项写入台账“不可回退的红线”，不得改文案复活

## 技术约束
- Electron + Web 前端
- 大文件（PSD/CLIP、2K/4K 序列）不得全量预加载
- Maya 通信需兼容 2018（Python 2.7）到 2024（Python 3）

## 风格
- 界面全中文
- 回复用中文
## 多 agent 协作约定

- 接手任务前先读 `docs/状态快照.md`（含当前版本、构建命令、热点文件、已知坑），不要重读历史会话。
- 同时读 `docs/产品改造台账.md`；优先按台账未完成项推进，不凭记忆接活。
- 提交前必须：`pnpm typecheck` 0 错 + `pnpm test` 通过；改动涉及界面时补截图到 `demo/tools/out/`（该目录被 gitignore）。
- 热点文件同一时间只允许一个 agent 改：`src-react/App.tsx`、`src-react/lib/compositor.ts`、`main/main.js`、`main/p1.js`。并行开发用 `git worktree add ../pt-<任务名>` 另开目录，改完再合并。
- 不要提交 `release/` 下的产物、`dist/`、`node_modules/`、`demo/tools/out/`；发版只由一人执行 `pack-release.ps1`。
- 提交信息格式：`fix(模块): 一句话` / `feat(模块): 一句话` / `docs: 一句话`；完成后更新 `CHANGELOG.md`、`需求文档.md`、`夜间开发报告.md` 对应小节。
- 已发出的 tag 不改；修复走新版本号（beta 版继续 `1.2.3-beta.N`，正式版 `1.2.4` 起）。
