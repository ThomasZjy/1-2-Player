# 给外部 agent 的项目简报（1-2-Player）

> 把这一份文件 + 你的想法，一起交给 workbuddy。它的免费额度有限，所以**只让它做方案，不写代码、不读 dist/node_modules**。
> 它产出方案后，把结果贴回来（或存成 `docs/外部提案-日期.md`），由本仓库继续实现。

## 1. 这是什么

1-2-Player 是一个**本地运行的多轨审片工作台**，给公司内部动画/剪辑/审片同事用。解决的痛点：
- 多轨素材对齐看（多轨、逐帧、缩放、1/2/4 分屏对比）；
- 和 Maya 联动（Maya 拖时间轴 → 播放器跟随；播放器拖时间轴 → Maya 跟随）；
- 快速出片（导 H.264/ProRes、格式互转），不用开 AE/PR。

用户是 10 人左右的内测小组，Windows 10/11，多为美术和剪辑，**不是程序员**。

## 2. 技术形态

- Electron 44.7.0 + React 19 + TypeScript（渲染层 Vite 构建），本地桌面应用，无服务端。
- 主进程 Node，负责文件、FFmpeg（内置 6.1.1）、Maya 桥接、导出、转码。
- 状态管理 zustand（`src-react/store/editorStore.ts`），单一 `project` 对象 + UI 状态。
- 所有界面中文；无网络上传，全部本机处理。

## 3. 目录与关键文件

| 路径 | 职责 |
|---|---|
| `main/main.js`（1228 行） | 主进程入口、IPC、窗口、Maya 同步、日志、诊断包 |
| `main/p1.js`（977 行） | 导出管线（流式/直通/WebCodecs 收包）、图像序列、编码参数 |
| `main/transcoder.js`（424 行） | 格式转换：视频/音频/图片序列/图片格式 |
| `main/ffmpeg.js` | FFmpeg 封装、capabilities、NVENC 探测 |
| `main/proxy.js` | 代理文件（大图转 WebP）生成 |
| `main/maya.js` / `main/mayaBridge.js` | Maya commandPort 发送 / TCP 桥接收帧 |
| `main/diagnostics.js` + `main/zip.js` | 反馈诊断包（脱敏日志 + 清单，不含素材） |
| `src-react/App.tsx` | 主界面、播放循环、Maya 跟随、代理判定、导入入口 |
| `src-react/store/editorStore.ts`（1880 行） | 全部工程状态与编辑动作 |
| `src-react/lib/compositor.ts`（1207 行） | 画面合成、视频缓存与 seek、画笔叠加 |
| `src-react/lib/exporter.ts`（407 行） | 导出编解码：WebCodecs 硬编 / 经典 JPEG 两套 |
| `src-react/lib/webcodecsEncoder.ts` | H.264 VideoEncoder 封装（真快照 + 背压） |
| `src-react/components/` | Timeline / Viewer / Inspector / ExportDialog / TranscoderWindow / MontageWindow 等 |
| `src-react/types.ts`（548 行） | 全部数据模型定义 |
| `maya/playbacktool_bridge.py` | Maya 端脚本（兼容 Python 2.7–3.x） |
| `docs/状态快照.md` | 当前版本、构建命令、已知坑（**优先读这个**） |

## 4. 数据模型（详见 `src-react/types.ts`）

- `Project`：`width/height/fpsValue/duration/tracks/clips/sources/montage/annotations/markers/…`
- `Track`：类型 `video | audio`，可静音/隐藏/锁定/高度/音量
- `Clip = ImageClip | VideoClip | AudioClip | FbxClip | SequenceClip`，公共字段 `start/duration/inFrame/outFrame/opacity/transform/keyframes/freeze/reverse/holds/transitionIn/…`
- `Source = ImageSource | VideoSource | AudioSource | FbxSource`（图片序列用 ImageSource 的 frames 数组 + holds 实现「一拍 N」）
- `Montage`：多画面构图（preset 2x2 / 1+2 / 1+3 / center / radial，mode single / split / pip）
- `Annotation`：画笔（pen/line/arrow/rect/ellipse + 点序列 + 颜色/粗细）

## 5. 主要流程

1. **导入**：`App.tsx` 的导入入口 → 视频/音频走 `importVideo`，序列帧走 `scanImages → commitImages → ImportDialog`（可选「一拍几」「帧率」），FBX 走 `importFbx`（只进视口，不进导出）。
2. **预览**：`App.tsx` 用 rAF 驱动 `project.currentFrame`，`compositor` 每帧合成：多轨叠加 → 变换/关键帧 → 裁剪 → 画笔标注；视频元素按需创建并 seek，代理就绪后切换低清源。
3. **导出**：`ExportDialog` → `exporter.exportTimeline`：
   - 能直通（单轨、无滤镜、无变速）→ FFmpeg `-c copy` 快路径；
   - 否则 WebCodecs 硬编（H.264 QP 来自 CRF）→ 主进程 `-c:v copy` 封装；
   - WebCodecs 不可用 → 经典逐帧 JPEG → FFmpeg 编码。
4. **格式转换**：`TranscoderWindow` → `transcoder.startTranscode / startImageConvert`；视频「处理方式」三选一（自动/直通/重编码），自动先比对编码与目标容器。
5. **Maya 双向**：Maya 脚本 `start()` 开 commandPort（冲突自动顺延 17890–17899 并写 `%TEMP%\playbacktool_commandport.txt`），桥接 17891；播放器侧有回声/心跳过滤，避免互相拽动。
6. **反馈闭环**：设置里一键生成诊断包 zip（版本、系统、GPU、脱敏日志、工程摘要），发群 → 维护者丢进 inbox 分诊。

## 6. 关键实现细节（影响方案可行性）

- **性能瓶颈**：导出瓶颈在读帧（视频源逐帧 seek+解码，1080p 约 85–183 ms/帧；7988 帧约 12–18 分钟），不在编码。序列帧工程约 30 ms/帧。根本优化方向是顺序解码（播放式捕获或 VideoDecoder + demux）。
- **代理**：仅 TGA/TIF 必须等代理；PNG/JPG 直接用原图播，代理后台生成后就绪切换。
- **画面一致性**：预览与导出必须用**各自的** `<video>` 元素，否则预览循环会覆盖导出 seek 位置（曾导致导出画面冻结）。
- **时间线渲染**：片段标签按缩放显示，`contentWidth` 留白 10% 便于拖到尾部。
- **大文件约束**：PSD/CLIP、2K/4K 序列**不得全量预加载**。

## 7. 红线（方案里不要提这些）

1. 不新增第三方依赖（除已经内置的：React、zustand、three、ag-psd、fast-png）。
2. 不改已发布的 tag、不动 `release/`、不碰 `dist/`、`node_modules/`。
3. Maya 脚本必须兼容 2018（Python 2.7）到 2024（Python 3.x）。
4. 界面全中文，术语与现有界面一致。
5. 现有数据模型（`types.ts`）改动要向前兼容，老工程要能打开。

## 8. 当前版本与已知局限

- 版本 `1.2.3-beta.3`（内测），已发 3 个 beta 包。
- 已知局限：Maya 快速来回拖会掉帧（Maya 端推帧率限制）；FBX 不进导出视频；图片序列不支持 EXR/DPX；视频导出耗时与时长成正比；内置 FFmpeg 无 AV1 硬编（显卡代际）。
- 待办候选：Maya 桥接日志与自检、顺序解码优化、FBX 进导出、EXR/DPX 支持、多机位对齐辅助、审片批注导出。

## 9. 你的任务（给 workbuddy 的指令）

```
我要给这个软件做一次升级。我的想法是：<在这里写你的想法，3–10 句，越具体越好：
想解决谁的问题、现在哪里不顺手、希望看到什么效果>。

请先读 docs/状态快照.md 和我贴的这份简报（必要时只读 src-react/types.ts、src-react/App.tsx、
src-react/lib/exporter.ts 这三个文件，不要读 dist/、node_modules/）。

然后按下面的格式给我方案，不要写完整代码（可以给关键伪代码/接口草案）：

## 一、问题复述
用两句话说清楚我到底要解决什么，以及我现在为什么做不到。

## 二、方案（2–3 个）
每个方案写：核心思路 / 改哪些文件（用上面的路径）/ 估工作量（人时）/ 主要风险
最后明确推荐一个，并说明为什么不是另外两个。

## 三、落地顺序
拆成 3–5 步，每步可独立验证（能单独测试、单独回滚）。

## 四、验收方式
每步怎么判断「做对了」：用户能看到的现象 + 可以直接跑的命令。

## 五、代价与取舍
会牺牲什么（性能/兼容性/体积/维护成本），哪些老工程或老用户可能受影响。
```

## 10. 建议阅读顺序（额度足够时）

1. `docs/状态快照.md`（必读，2 分钟）
2. 本文件（必读）
3. 按需：`src-react/types.ts` → `src-react/App.tsx`（播放与导入）→ `src-react/lib/exporter.ts`（导出）→ `main/p1.js`（服务端管线）
4. 不要读：`dist/`、`node_modules/`、`release/`、`.git/`
