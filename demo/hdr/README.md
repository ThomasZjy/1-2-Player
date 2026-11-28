# EXR HDR 浮点预览 Spike

这是隔离验证，不接入 1-2-Player 主链路。

## 结论

- FFmpeg 可以把 `gbrpf32le` EXR 解成浮点平面，Node 重新交织为 `RGBA32F`，保留超白 `16.0`、负值 `-0.2` 与中灰 `0.18`。
- Electron/Chromium 的 WebGL2 可直接上传 `RGBA32F` 纹理；本机 `EXT_color_buffer_float` 与 `OES_texture_float_linear` 均可用。
- 0–1 截断会把 16.0 高光压成黑块；ACES 近似视图变换能恢复高光细节；负值只能在伪色模式看到。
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
  http://127.0.0.1:53210/demo/hdr/index.html
```

## 实测数据

| 项目 | 值 |
| --- | --- |
| 测试图 | 320 × 180，`gbrpf32le` 线性 EXR |
| 线性最大值 | 16.0 |
| 最小负值 | -0.2 |
| 超白像素 | 8050 / 57600，13.98% |
| 负值像素 | 2200 |
| RGBA32F 体积 | 921600 B |
| WebGL2 扩展 | `EXT_color_buffer_float`、`OES_texture_float_linear` 均可用 |
| 视图变换 | Narkowicz ACES fitted，约 1 行 GLSL |

## 尚未验证

- 32 位浮点源，未单独测试 16 位 half EXR；FFmpeg 解码两者都会转 float。
- 未接 OCIO/ACES 官方配置，也没有色度坐标/色彩空间元数据。
- 未验证 10 位 ProRes 4444 或 16 位 EXR 导出；主合成器仍是 8 位 Canvas 2D。
