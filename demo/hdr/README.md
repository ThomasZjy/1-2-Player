# EXR HDR 浮点预览 Spike

这是隔离验证，不接入 1-2-Player 主链路。

## 结论

- FFmpeg 可以把 `gbrpf32le` EXR 解成浮点平面，Node 重新交织为 `RGBA32F`，保留超白 `16.0`、负值 `-0.2` 与中灰 `0.18`。
- Electron/Chromium 的 WebGL2 可直接上传 `RGBA32F` 纹理；本机 `EXT_color_buffer_float` 与 `OES_texture_float_linear` 均可用。
- 0–1 截断会把 16.0 高光压成纯白并丢掉层次；降低曝光后 ACES 仍能保留高光层次；负值在 ACES 前被钳到 0，只能在伪色模式看到。
- 这证明 HDR 预览需要“浮点解码 + 视图变换 + 浮点合成”，只换代理格式不够。

## 复现

```bash
# 1. 生成带超白/负值的线性 EXR（需要 numpy 与项目内置 ffmpeg）
python demo/hdr/gen-test-exr.py

# 2. EXR -> RGBA32F 裸数据 + 统计 JSON
node demo/hdr/convert-exr.mjs testdata/hdr/hdr-highlight.exr testdata/hdr/hdr-highlight

# 3. 启静态服务
node demo/hdr/serve.mjs . 53210

# 4. 浏览器打开
# http://127.0.0.1:53210/demo/hdr/index.html
# 可选参数：?mode=split|clip|aces|false&ev=1.5
```

无头截图示例：

```bash
msedge --headless=new --enable-unsafe-swiftshader --window-size=1280,960 \
  --virtual-time-budget=8000 \
  --screenshot=demo/tools/out/hdr-spike.png \
  'http://127.0.0.1:53210/demo/hdr/index.html?ev=-4'
```

## 实测数据

| 项目 | 值 |
| --- | --- |
| 测试图 | 320 × 180，`gbrpf32le` 线性 EXR |
| 线性最大值 | 16.0 |
| 最小负值 | -0.2 |
| 超白像素 | 12400 / 57600，21.53% |
| 负值像素 | 2200 |
| RGBA32F 体积 | 921600 B |
| WebGL2 扩展 | `EXT_color_buffer_float`、`OES_texture_float_linear` 均可用 |
| 视图变换 | Narkowicz ACES fitted，约 1 行 GLSL |
| 高光渐变 | 0.5→16.0 横向 ramp，用于验证 clip 与 ACES 的层次差异 |

## 尚未验证

- 32 位浮点源，未单独测试 16 位 half EXR；FFmpeg 解码两者都会转 float。
- 未接 OCIO/ACES 官方配置，也没有色度坐标/色彩空间元数据。
- 未接 OCIO 官方配置与色度元数据；主合成器仍是 8 位 Canvas 2D。

## 16 位 PNG / ProRes 导出（spike 3）

```bash
node demo/hdr/export-spike.mjs
tee demo/tools/out/hdr-export/stats.json
```

| 输出 | 实际格式 | 大小 | 备注 |
| --- | --- | --- | --- |
| 16 位 PNG | `rgb48be`，IHDR 16 位 | 120149 B | uniqueR 388，低 8 位非零比例 0.8481 |
| ProRes 4444 | `yuva444p12le`，profile 4444 | 20049 B | uniqueY 463 |
| ProRes 422 HQ | `yuv422p10le`，profile HQ | 16717 B | uniqueY 465 |

这三项证明编码链路能承载 10/12/16 位，但输入仍是 CPU 生成的 SDR 色调映射帧，不是 HDR 母版。
