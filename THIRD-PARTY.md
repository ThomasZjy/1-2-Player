1-2-Player 第三方组件与许可清单
更新日期：2026-12-01（版本 1.2.5）

本程序以 GPLv3 发布（见 LICENSE）。以下列出随程序分发的第三方组件、
其许可与用途。除特别注明外，下列 JavaScript 库均已随渲染层打包进
`resources/app/dist-react` 的 bundle 中，源码可通过 `pnpm install` 还原。

## 一、运行时（随包分发）

| 组件 | 版本 | 许可 | 用途 |
| --- | --- | --- | --- |
| Electron | 44.7.0 | MIT（内含 Chromium，BSD 类） | 桌面应用运行时、窗口与 IPC |
| Chromium | 152.0.7977.130 | BSD 3-Clause 及多个第三方许可 | 渲染引擎（随 Electron 提供） |
| FFmpeg | 6.1.1（gyan.dev full build） | GPLv3 | 音视频解码/编码/封装/转码，独立进程调用 |
| React | 19.3.1 | MIT | 界面框架 |
| React DOM | 19.3.1 | MIT | 界面渲染 |
| scheduler | 0.28.x | MIT | React 调度器（React DOM 依赖） |
| three.js | 0.187.0 | MIT | FBX 预览的 3D 渲染 |
| zustand | 5.1.0 | MIT | 应用状态管理 |
| ag-psd | 34.2.2 | MIT | PSD 工程读取 |
| fast-png | 8.0.0 | MIT | PNG 编码/解码 |
| base64-js | 1.5.1 | MIT | ag-psd 依赖 |
| pako | 2.1.0 | MIT（zlib） | ag-psd 依赖 |
| fflate | 0.8.x | MIT | fast-png 依赖 |
| iobuffer | 6.0.x | MIT | fast-png 依赖 |

Electron 与 Chromium 的完整许可文本随包提供：
`LICENSE.electron.txt`、`LICENSES.chromium.html`。

## 二、构建期工具（不随包分发）

TypeScript、Vite、@vitejs/plugin-react、@types/*、rcedit —— 均 MIT 或 Apache-2.0，
只在开发机编译打包时使用，不进入发布包。

## 三、FFmpeg 说明（重要）

- 使用的构建为 gyan.dev 的 `ffmpeg-6.1.1-full_build`，其 `configuration` 含
  `--enable-gpl --enable-version3`，因此该二进制受 GPLv3 约束。
- 本程序通过独立进程调用 `resources/ffmpeg/ffmpeg.exe`（命令行 + stdin/stdout），
  未把 FFmpeg 代码链接进本程序；但按 GPL 的聚合分发要求，仍随包提供
  许可文本与源码获取方式（见 NOTICE 与 `源码获取.txt`）。
- 本包随附的 FFmpeg 为 `6.1.1-full_build-www.gyan.dev`，SHA256 为
  `232c00349ca49ee34ae4d99403930fa81b76b67b37e11b7eec4c566174ba269d`；
  完整 configuration、源码/构建脚本/libx264 来源见随包 `FFMPEG-BUILD-INFO.txt`。
- 源码对应：<https://ffmpeg.org/releases/ffmpeg-6.1.1.tar.xz>（tag `n6.1.1`）；
  构建脚本 <https://github.com/GyanD/codexffmpeg>；
  libx264 <https://code.videolan.org/videolan/x264>。
- 二进制按 GPLv3 分发；未包含 `--enable-nonfree`。H.264 专利许可不由本程序授予，
  分发者应自行评估。
- 程序自身的视频导出主路径使用系统硬件编码（WebCodecs / NVENC），
  FFmpeg 主要用于封装（`-c:v copy`）、转码与序列合成。

## 四、其他

- 7-Zip（仅用于生成发布压缩包，不随程序分发）：LGPL 许可。
- 内置图标、字体与界面文案均为本项目自制，界面字体使用系统字体。
- 若发现遗漏的第三方组件，请反馈，我们会在下个版本补全清单。

## 五、示例素材与测试数据

- `demo/fbx/Samba Dancing.fbx`：来自 three.js 官方示例
  `examples/models/fbx/Samba Dancing.fbx`，按 three.js 仓库的 CC0 公共领域声明使用；
  `demo/fbx/vendor/` 下 three.js 文件为 MIT，详见 `demo/fbx/LICENSE-three.txt`。
- `testdata/` 下视频/图片/PSD 均为本项目生成或合成的测试数据，不含客户素材；
  若将来加入第三方素材，必须在本节补充来源与许可。
