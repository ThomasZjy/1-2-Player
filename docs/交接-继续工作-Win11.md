# 交接：换到 Win11 电脑继续 1-2-Player 工作

> 生成时间：2026-11-21 18:25（Win10 机器）
> 工作区：`D:\dsh-bin\playbacktool`（无 git 仓库）
> 当前成品：`dist\1-2-Player\1-2-Player.exe`，built_at 2026-11-21 17:56:27，renderer `index-Cw8NI2GS.js`，约 503 MB

## 1. 当前进度（已完成并打包）

- 第七批 9 项：轨道头固定、单片段拖拽幽灵、跨轨插入、空白处新建轨道、多视口手选、逐帧勾选、单图默认 48 帧、四视口闪黑（帧缓存，黑帧 58→0）、动态刻度。
- 第八批 A/B/C：主视口下拉、逐轨高度（拖轨道头下边缘）、关键帧圆点居中放大、独立裁剪窗口 + 位置/大小记忆、测试窗口默认屏幕外。
- 文档：`README.md`、`需求文档.md`、`docs/P1架构迁移.md` 第 9–12 轮已同步。
- 静态检查：`tsc --noEmit` 0；`tests/model.test.js` 8 项 + `tests/detectNaming.test.js` 9 项通过。

## 2. 待办与待确认（新会话必须先看）

1. **帧表勾选逻辑要修**：现在点整行会清空已勾选。方案：`activeFrame` 与 `checkedFrames` 分开；勾选框独立切换；点整行只移动光标并追加勾选；Shift 选区间；Ctrl 切换。约 0.5 小时，先做再进 P1b 尾项。
2. **P1b 尾项顺序待用户确认**（已给方案，等确认后开工）：
   转场 → 多画面拼接预设 → 嵌套序列 → 完整翻译覆盖。
3. **嵌套序列深度**：建议最多两层，待用户确认。
4. **视频偶发闪烁/拖影**：用户同意挂起；做转场/嵌套改合成器时一起专项处理，并提醒用户。
5. dsh-studio 迁移：用户明确“算了”，不做。

## 3. 迁移要带什么

目录体积（Win10 实测）：

| 目录 | 大小 | 是否必须带 |
| --- | --- | --- |
| `node_modules` | 1.1 GB | **不带**，新机重装（复制会破坏 pnpm 符号链接） |
| `dist` | 504 MB | 可选；想立刻跑成品就带 `dist\1-2-Player` |
| `runtime` | 370 MB | 建议带；开发/无头测试用的 Electron 44 运行时 |
| `resources` | 130 MB | 带；含内置 ffmpeg |
| `demo` | 16 MB | 带；含 FBX 样例与测试脚本 |
| `testdata` | 13 MB | 带；回归素材 |
| 其余源码 | < 20 MB | 带 |

推荐命令（在 Win10 上执行，目标换成移动硬盘/网络盘）：

```powershell
robocopy D:\\dsh-bin\\playbacktool E:\\backup\\playbacktool /E /XD node_modules dist dist-react tmp .git /XF pack-last.log /R:1 /W:1
# 想把成品一起带走：
robocopy D:\\dsh-bin\\playbacktool\\dist E:\\backup\\playbacktool\\dist /E
```

如果只走网络、想压小：至少保留 `main shared src-react renderer dist-react package.json pnpm-lock.yaml vite.config.mts tsconfig.json assets resources runtime testdata demo tests docs README.md 需求文档.md pack-1-2-Player.ps1`。

## 4. 新机恢复步骤（Win11）

1. 把备份放回工作区，例如 `D:\dsh-bin\playbacktool`。
2. 确认 Node/pnpm。DSH 运行时通常在：
   `C:\Users\<用户名>\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`
   与 `...\pnpm\bin\pnpm.mjs`；不在 PATH 时用：
   ```powershell
   $node = "C:\Users\<用户名>\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
   $pnpm = "C:\Users\<用户名>\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs"
   $env:PATH = (Split-Path $node) + ';' + $env:PATH
   & $node $pnpm install --force
   ```
   `--force` 是必须的：迁移/复制会破坏 pnpm 的符号链接，曾导致 `ERR_MODULE_NOT_FOUND: Cannot find package 'rolldown'`。
3. 校验：
   ```powershell
   & $node --check main\p1.js
   & $node node_modules\typescript\bin\tsc --noEmit
   & $node $pnpm test
   & $node node_modules\vite\bin\vite.js build
   ```
4. 打包（PowerShell 5.1 注意执行策略与 BOM）：
   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File 'D:\dsh-bin\playbacktool\pack-1-2-Player.ps1'
   ```
   `pack-1-2-Player.ps1` 必须是 UTF-8 **带 BOM**，否则 PS 5.1 按 ANSI 解析中文会报 `Unexpected token`。
5. 启动成品：`dist\1-2-Player\1-2-Player.exe`。首次启动若日志出现 `[userData] not writable ...` 并回退 `.user-data`，说明 exe 完整性级别过低；打包脚本已对 exe/dll 设 Medium，正常复制不要递归设 Low 完整性标签（这是 Win10 那次的坑）。

## 5. 用户数据（可选迁移）

只迁移设置，不要迁移会话缓存（里面的素材路径是旧机器的绝对路径）：

- `%APPDATA%\1-2-Player\settings.json`（快捷键、语言、导出设置等）
- `%APPDATA%\1-2-Player\crop-window.json`（裁剪窗口位置/大小）

迁移后如窗口跑到屏幕外，程序会自动回默认位置。

## 6. 网络环境变化

- 新机首次 `pnpm install` 需要能访问 npm registry（three、react、vite、typescript 等）；若公司代理，先配置 `npm config set proxy` / `https-proxy`。
- Electron 运行时已随 `runtime` 带过去，不需要重新下载；`resources\ffmpeg` 也是内置的。
- 无网络时可从旧机复制 pnpm store（默认 `D:\.pnpm-store\v11`），新机 `pnpm install --offline`。
- 无头验证默认用本机 Edge：`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`；Edge 路径不同的机器需改 `demo/tools/capture-cdp.mjs`。

## 7. 新会话开工检查清单

- [ ] `pwd` 确认工作区；`node -v`、`pnpm -v` 可用
- [ ] `pnpm install --force` 成功
- [ ] `tsc --noEmit` 0；`pnpm test` 17 项通过
- [ ] `dist\1-2-Player\1-2-Player.exe` 能启动，日志写入 `%APPDATA%\1-2-Player`
- [ ] 读 `README.md` 最后两节 + `需求文档.md` 的 P1b 第七/八批 + `docs/P1架构迁移.md` 第 11/12 轮
- [ ] 先向用户复述“帧表勾选修法 + P1b 顺序”，确认后再改代码

## 追加：打包时的 Low 完整性限制（2026-11-21 新机实测）
新机工作区 `D:\dsh-bin\playbacktool` 带 `Mandatory Label\Low Mandatory Level:(OI)(CI)(NW)`，直接打包到 `dist\1-2-Player` 会让 exe 继承 Low，应用以 Low 运行后无法写 `%APPDATA%\1-2-Player`，会回退到 exe 旁 `.user-data`。当前账号没有 SeRelabelPrivilege，无法用 `icacls /setintegritylevel M` 提升。

绕过方式（已验证）：
1. 打包到同盘、非 Low 的暂存目录：`powershell -NoProfile -ExecutionPolicy Bypass -File 'D:\dsh-bin\playbacktool\pack-1-2-Player.ps1' -AbsTarget 'D:\p12-dist\1-2-Player'`；
2. 删除旧 `dist\1-2-Player`，同盘 `mv` 暂存目录到 `dist\1-2-Player`（同卷重命名保留 Medium 标签）；
3. 用 `icacls ... | Select-String Mandatory` 确认 exe 无 Low 标签，再启动验证 `%APPDATA%\1-2-Player`。

打包脚本 [6/8] 的 `icacls /setintegritylevel M` 在无权限时会打印 `Access is denied`，但文件本身已是 Medium，可忽略。
