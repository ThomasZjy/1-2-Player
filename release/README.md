# Release 归档说明

本目录保存可交付安装包与校验文件。历史 beta 包保持原样，不再改名；从 **1.2.5** 起统一使用下面的命名规范。

## 命名规范（1.2.5 起）

- 安装包：`1-2-Player-<version>-win64.zip`
- 校验文件：`1-2-Player-<version>-win64.zip.sha256`
- 版本号不带 `v` 前缀（`v` 只用于 Git tag）
- 解压后顶层目录为 `1-2-Player/`，启动 `1-2-Player/1-2-Player.exe`

历史 beta（1.2.4-beta.16 ~ .48）使用 `1-2-Player-<version>-win64.7z` + `.sha256`，保留不迁移，避免破坏已有下载链接。

## 版本表（近期）

| 版本 | 日期 | Git tag | Commit | 安装包 | 大小 | SHA256 |
|---|---|---|---|---|---|---|
| 1.4.1（文档更正版；已发布 2026-12-20） | 2026-12-20 | `v1.4.1` | `5efd104`（tag 对象 `60ae2f…`） | `1-2-Player-1.4.1-win64.zip` | 198.36 MB | `32844ebbe388dab7244b62a53a99c2e1a394fce0849c132be54fd34dd27e4a93` |
| 1.4.0（上一发布；审片只读边界、旧工程自动升级与本地诊断包） | 2026-12-20 | `v1.4.0` | `5fd83a8` | `archive/1-2-Player-1.4.0-win64.zip` | 198.36 MB | `b0267c1257ae3685a53b7b6e0cb26cacd6aa4db056b156d0119594c6242d0645` |
| 1.3.3（画笔工具箱拖动跟手、独立窗可拖出主窗口修复，已归档，被 1.4.0 替代） | 2026-12-17 | `v1.3.3` | `5fe2e0f` | `archive/1-2-Player-1.3.3-win64.zip` | 195.16 MB | `14289d8034661999b72641d1a742af9c155d66d5113c522e55d991e90f78ccc9` |
| 1.3.2（审片恢复画笔与窄窗 Maya 按钮修复，已归档，被 1.3.3 替代） | 2026-12-17 | `v1.3.2` | `d599c2e` | `archive/1-2-Player-1.3.2-win64.zip` | 195.15 MB | `a172f614fad4be8fdfb26c34086e526fbe0b1ffc5233a5d88133f03bb65745a7` |
| 1.3.1（审片只读边界与导入修复，已归档，被 1.3.2 替代） | 2026-12-17 | `v1.3.1` | `4f1aa57` | `archive/1-2-Player-1.3.1-win64.zip` | 195 MB | `d3ba5241a9cb28171a9633c5eb204f5dc752ed9c316ab703be242df201fc0fef` |
| 1.3.0（开源反馈版，已归档，被 1.3.1 替代） | 2026-12-17 | `v1.3.0` | `76662a1` | `archive/1-2-Player-1.3.1-win64.zip` | 195 MB | `d3301d77fd2ce12584e30d4af43be7b3a7e939f7344c56eb288909f1ac2b140e` |
| 1.2.5-open（已归档，被 1.3.0 替代） | 2026-12-01 | `v1.2.5-open` | `f11e4ef` | `archive/1-2-Player-1.2.5-win64.zip` | 190 MB | `01806ba4c9ee0dbcb0ca8a33286f6cde878fca4d070af739b81c9c3db2b810ed` |
| 1.2.5（pre-open，归档） | 2026-12-01 | `v1.2.5` | `ac8df47` | `archive/1-2-Player-1.2.5-preopen-win64.zip` | 195 MB | `b316699d9d07a879aa0fe97b3591e16cc5a000cbea3c59a22480600d7dabe187` |
| 1.2.4-beta.48 | 2026-11-30 | `v1.2.4-beta.48` | `3f2035b` | `1-2-Player-1.2.4-beta.48-win64.7z` | 143 MB | `c4004bdaa5abecae44facc639251ff7fefe0a9bcc1e71047d53c244d11af56f6` |
| 1.2.4-beta.47 | 2026-11-30 | `v1.2.4-beta.47` | `040dcb5` | `1-2-Player-1.2.4-beta.47-win64.7z` | 143 MB | `18ff902d600c6257ece4084b98c03d44048b4c002b2644a57358d95131390a27` |
| 1.2.4-beta.46 | 2026-11-30 | `v1.2.4-beta.46` | `c9a7e92` | `1-2-Player-1.2.4-beta.46-win64.7z` | 143 MB | `881e75c1215ae07f479a849d16e0a1f92787ad0d425f2c9abb5a331dff1a2706` |
| 1.2.4-beta.45 | 2026-11-30 | `v1.2.4-beta.45` | `299d0d2` | `1-2-Player-1.2.4-beta.45-win64.7z` | 143 MB | `b1320bef91506aae44083cd27b55a63790f98aa4f4acc638a13267571f56c8d8` |
| 1.2.4-beta.44 | 2026-11-30 | `v1.2.4-beta.44` | `707e17b` | `1-2-Player-1.2.4-beta.44-win64.7z` | 143 MB | `95dd658bfd437de6ae0fd06657c96dc1f0eaa046ebaa07e55f99729e58c70424` |
| 1.2.4-beta.43 | 2026-11-29 | `v1.2.4-beta.43` | `e9fb3b7` | `1-2-Player-1.2.4-beta.43-win64.7z` | 132 MB | `d2569cf1c8b69b8efd63fa186a575ae3eb3a1be4fd8ec56d96e293fdf4961864` |

> 1.2.5 是 beta.48 之后的正式版；没有发布 1.2.4 正式版，避免补造历史 tag。
>
> **1.4.1 是文档更正版（2026-12-20 已发布；已验收）**：仅修 DEF-005（1.4.0 手册 5/68 页候选阶段状态文案），功能/工程格式/导出与 1.4.0 相同；候选 D 通过（T25 20/20、verify exit0、smoke 43/43、全量 e2e 22/22、打包干跑 + 解压真实冒烟 13/13、acceptance T25 7/0/2）；WorkBuddy 独立复核 96/96、42 图；异常 A（manifest allowedPaths 漏 `release/README.md`）由 `098bb38` 修复（CI 50629760196 success），异常 B 经复核为 WorkBuddy 启动环境限制（同包正常冒烟 13/13）；修复后干净重跑 7/0/2（`out/acceptance/T25-20261220-212414/summary.md`）；回填 `5ebec28` CI 50631364846 success；用户 m08336/m08358 验收 U1–U9 全部通过并同意发布。**已发布**：annotated tag `v1.4.1`（对象 `60ae2f243efe0a7f5df2ada50a6ce8642c111a97` → commit `5efd10453470afc4517d379c9d638ee1a3479ded`）、GitHub Release **490077525**（https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.4.1 ，published_at `2026-12-20T14:05:37Z`）、zip `1-2-Player-1.4.1-win64.zip` **207,999,046 B** / SHA256 `32844ebbe388dab7244b62a53a99c2e1a394fce0849c132be54fd34dd27e4a93`（asset id `910949230`）与 `.sha256` 93 B（asset id `910952041`，sha256 `356919cf…5dcf`）；tag 工作树正式打包（launcher `5689B536…D4733A`、app `EE8DE7FC…E1434`、manual `ACEE8ADD…`）；终包解压真实任务冒烟 **13/13**（`out/release-dryrun-141/final-release/smoke-141-result.json`，端口 9542，残留 0）；验收提交 `5efd104` CI 50634591968 success。发布回填提交 `b9d4795`（`docs(release): 回填 1.4.1 正式发布记录与产物`）已推送 origin/main，CI run **50635603030** success（2026-12-20T14:10:33Z→14:11:47Z）。**1.4.0 为上一发布，tag/Release/资产未动。**
>
> **1.4.0 是审片只读边界、旧工程自动升级与本地诊断包版**（2026-12-20 已发布，统一收口内部 1.3.4 与 P2a→P2b→P3a→P3b；用户 m07037 回复「同意」→ 同意发布，未逐项实机验收（U 验收待补；2026-12-20 按用户 m07394 反馈更正原「已验收」记录））：annotated tag `v1.4.0` → commit `5fd83a8b01537393e7288b7245c85e21f3c48fda`（tag 对象 `1cba2de7837da7b606721b17b74f67e76843bb1a`）；GitHub Release：https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.4.0（id `489362770`，published_at `2026-12-19T19:02:45Z`；zip 资产 id `907309053`，207,995,010 B，SHA256 `b0267c1257ae3685a53b7b6e0cb26cacd6aa4db056b156d0119594c6242d0645`；`.sha256` 资产 id `907311908`，93 B，sha256 `61dfc0dc025f40c2090fd282d5a9b70c5a67db5a8e22afe6db64da31ea5458b8`；两项 state 均 uploaded，服务器 digest 与本地一致）。`release/archive/1-2-Player-1.4.0-win64.zip` 已归档（被 1.4.1 替代）；1.4.1 为当前推荐下载；1.3.3 包已归档 `release/archive/`。从 tag 工作树正式打包；终包解压真实任务冒烟 12/12（`demo/tools/out/release-dryrun-140/final/smoke-140-result.json`）。
>
> **1.3.3 是画笔工具箱拖动跟手、独立窗可拖出主窗口修复版**：修复 1.3.2 实机反馈 DEF-003（应用内画笔工具箱拖动 1:1 跟手并保持松手位置、左右缘吸附不变；「独立」原生置顶画笔工具箱按住可见标题区可拖出主窗口，工具可点、关闭回到应用内）。只改 2 个 UI 源文件，不改数据/权限/导出/主进程窗口参数。源码 tag `v1.3.3`（commit `5fe2e0f6c91abede0515bab064137813fff24ad4`）；GitHub Release：https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.3.3（id `486483966`；zip 资产 id `896153756`，204,638,938 B，SHA256 `14289d8034661999b72641d1a742af9c155d66d5113c522e55d991e90f78ccc9`；`.sha256` 资产 id `896156521`，92 B；两项 state 均 uploaded，服务器 digest 与本地一致）。`release/1-2-Player-1.3.3-win64.zip` 已归档 `release/archive/`（被 1.4.0 替代）；1.3.2 与 1.3.1 包已归档 `release/archive/`。
>
> **1.3.2 是审片恢复画笔与窄窗 Maya 按钮修复版**：修复 1.3.1 实机反馈 DEF-001（T11 审片隐藏画笔，恢复画笔按钮/浮动画笔工具箱/画面标注；性能/FBX 仍隐藏）与 DEF-002（≤1120px Orbit 顶栏不再隐藏 Maya 连接按钮，左键开关双向桥/右键 Maya 设置保留）。源码 tag `v1.3.2`（commit `d599c2e344781ac4418f351d1c7e06aafe678f21`）；GitHub Release：https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.3.2（id `486369139`；zip 资产 id `895831746`，204,634,332 B，SHA256 `a172f614fad4be8fdfb26c34086e526fbe0b1ffc5233a5d88133f03bb65745a7`；`.sha256` 资产 id `895833991`，92 B；两项 state 均 uploaded，服务器 digest 与本地一致）。`release/1-2-Player-1.3.2-win64.zip` 已归档 `release/archive/`（被 1.3.3 替代）；1.3.1 包已归档 `release/archive/`。
>
> **1.3.1 是审片只读边界与导入修复版**（GitHub Release：https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.3.1；资产 `1-2-Player-1.3.1-win64.zip` 204,631,906 B / SHA256 `d3ba5241a9cb28171a9633c5eb204f5dc752ed9c316ab703be242df201fc0fef` 与 `.sha256`）：修复审片模式拖入/导入素材被拦并丢队列的问题，收口审片写入口；按用户实机复核反馈修订审片导入交互、2/4→1 单视口恢复、顶栏 + 菜单遮挡、入轨按钮文字。源码 tag `v1.3.1`（commit `4f1aa57`）。包已归档 `release/archive/1-2-Player-1.3.1-win64.zip`，被 1.3.2 替代。
>
> **1.3.0 是开源反馈版**（GitHub Release：https://github.com/ThomasZjy/1-2-Player/releases/tag/v1.3.0；资产 `1-2-Player-1.3.1-win64.zip` 204,623,616 B 与 `.sha256`）：完成 T6–T15（夜间模式、顶栏 +/转、视口快捷键、M/S、循环、Maya 对齐导出、画面镜像、秒+帧、启动加速、审片 dock/沉浸、查看器对比、素材库与导入摆放、超级键抠像、批量改名）。源码 tag `v1.3.0`（commit `76662a1`），由该 tag 工作树打包；`release/1-2-Player-1.3.1-win64.zip` 为当前推荐下载。
>
> 1.2.5-open 是 1.2.5 的合规重打包：功能代码与 v1.2.5 相同，新增 GPL/FFmpeg/community 文档并重新打包；源码 tag 为 `v1.2.5-open`（commit `f11e4ef`）。旧 1.3.0、1.3.1、1.2.5 与 1.2.5-open 历史包均已移入 `archive/`，不再作为推荐下载。

## 校验

```bash
cd release
sha256sum -c 1-2-Player-1.4.0-win64.zip.sha256
```

Windows 可用：

```powershell
Get-FileHash .\1-2-Player-1.4.0-win64.zip -Algorithm SHA256
```

## 发版检查

1. `package.json` 版本与 `BUILD_INFO.txt` 一致
2. `dist/1-2-Player` 打包版实机启动、恢复会话、导入/导出各 1 次
3. 生成 zip 后校验顶层为 `1-2-Player/`，且包含 `1-2-Player.exe`、`1-2-Player-app.exe`、`resources/app`、`BUILD_INFO.txt`
4. 生成 `.sha256`，在本表补一行
5. 更新 `docs/知识库/` 手册版本与变更章节
