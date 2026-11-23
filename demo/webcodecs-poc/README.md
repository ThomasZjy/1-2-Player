# WebCodecs 硬编 PoC

在隐藏窗口里跑「2K 三轨合成 + WebCodecs H.264 编码」，输出速度与 PSNR 结果，用于评估替换现有「Canvas → JPEG → IPC → FFmpeg」逐帧管线的可行性。

## 运行

```bash
cd D:/dsh-bin/playbacktool
unset ELECTRON_RUN_AS_NODE          # DSH 注入的变量会让 electron 变成 node 模式
# 临时把 runtime 的 app 指向本目录（弹窗/裸 exe 会优先加载 resources/app）
powershell -NoProfile -Command "Rename-Item runtime\\resources\\app app.__bak; New-Item -ItemType Junction -Path runtime\\resources\\app -Target (Resolve-Path demo\\webcodecs-poc) | Out-Null"
./runtime/playbacktool.exe --no-sandbox --out demo/webcodecs-poc/result.json
# 恢复
powershell -NoProfile -Command "[IO.Directory]::Delete((Resolve-Path runtime\\resources\\app)); Rename-Item runtime\\resources\\app.__bak app"
```

素材目录默认 `D:/Work/11/1123/playertest`（`index.html` 顶部的 `MATERIAL` 可改）：`106  bg.png`、`C106/C106 01.png`、`GC_10_C106/GC_10_C106.0001.png`。

## 结果（RTX 3060 / Electron 44.7.0 / Chromium 152，2560×1440@25）

| 项目 | 数值 |
| --- | --- |
| 纯合成 60 帧 | 1.08 ms/帧（924 fps） |
| 旧管线 JPEG q0.92 | 27.5 ms/帧，181 KB/帧，PSNR 上限 49.45 dB |
| WebCodecs 硬编（快照+背压） | 6.28 ms/帧（159 fps），PSNR 45.46 dB |
| 每帧 flush | 17.53 ms/帧，PSNR 45.50 dB |
| 软编 40 Mbps | 6.6 ms/帧（150 fps） |
| 7988 帧折算 | 约 50 秒（旧逐帧流约 17 分钟） |

编码器支持：H.264 High 5.1 硬/软、HEVC Main 硬编可用；AV1 不可用（Ampere 无 av1_nvenc）。

## 关键结论

- `new VideoFrame(canvas)` / `createImageBitmap(canvas)` 会懒读画布：队列积压时编码进去的是旧帧（PSNR 只有 33.9 dB，QP18/QP23 输出完全相同）。
- 必须用 `OffscreenCanvas.transferToImageBitmap()` 做真快照，并保留队列背压（`encodeQueueSize > 8` 时等待）。
- 该 Chromium 上 `bitrate` 参数被忽略（要 40/80 Mbps 实际都是 6 Mbps）；只有硬编支持 `bitrateMode:'quantizer'`，正式接入要么用固定 QP，要么把码率交给容器层控制。

## 文件

- `main.js`：Electron 主进程（隐藏窗口、IPC、`--out` 落盘、180s 超时）
- `index.html`：合成 / JPEG 参考 / WebCodecs 基准 / 解码校验 + PSNR
- `result.json`：一次完整运行的输出（含 support 矩阵）
