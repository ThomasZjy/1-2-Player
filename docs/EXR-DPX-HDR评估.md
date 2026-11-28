# EXR / DPX HDR 链路评估（2026-11-28）

## 结论

暂不直接把 EXR / DPX 改成 HDR 全链路。当前工程是 8 位 SDR 预览与导出，HDR 需要同时改导入代理、渲染画布、合成器、显示、导出编码和色彩管理；只改其中一段会造成“预览与成片不一致”，风险高于收益。建议先做可验证的分阶段 spike，再决定是否进入正式排期。

2026-11-28 决策：采用方案 A，维持 8 位 SDR WebP 代理与现有合成器；浮点合成器与离线 HDR 导出暂不投入正式排期。`demo/hdr/` 保留为隔离验证与未来评估资产，不进入主程序。

## 现状链路

1. 导入：`imageMeta` 读取 EXR / DPX 尺寸；`p1.js` 用 FFmpeg 生成 WebP 代理，最长边默认 1920，8 位 SDR。
2. 预览：图片代理解码到 `<img>` / Canvas 2D，画布为 8 位 RGBA；合成器 `compositor.ts` 全部按 8 位 Canvas 绘制。
3. 时间线 / 调色：变换、Crop、不透明度、效果关键帧均在 8 位 Canvas 上完成。
4. 导出：PNG 序列可写 16 位，但从 8 位画布上采样；H.264 为 8 位 4:2:0；ProRes 422 为 10 位像素格式，但源像素仍是 8 位。
5. 显示：无 ACES / OCIO 视图变换，默认按 sRGB 显示；EXR 的线性值与高光在转代理时已被压缩。

## 数据损失点

- 代理转码：高位深 / 线性 / 负值 / 超白被压到 8 位 sRGB。
- Canvas 合成：中间结果 8 位，叠加与调色会产生 banding。
- 导出：即使容器/编码支持 10 位，源画布没有真实 10 位信息。
- 显示：缺少 OCIO 视图变换，HDR 高光无法正确映射到 SDR 屏幕。

## 方案对比

| 方案 | 内容 | 成本 | 风险 |
| --- | --- | --- | --- |
| A 维持现状 | 明确标注 8 位 SDR 代理，不承诺 HDR | 0.5 天文档 | 用户可能误以为 EXR 保留 HDR |
| B 预览 HDR 化 | WebGL2 / WebGPU 浮点渲染目标 + EXR 浮点解码 worker + OCIO 视图变换 + 10/16 位导出 | 2–4 周 | 需要重写合成器、图片缓存与导出像素格式，回归面大 |
| C 离线 HDR 导出 | 预览仍 8 位代理，导出走 FFmpeg / OCIO 离线链路 | 1–2 周 | 预览与成片不一致，参数映射复杂 |

## 建议的 spike 顺序

1. 选一张 16 位线性 EXR，验证 Electron 内可用的浮点 EXR 解码器与显存格式。
2. 用 WebGL2 离屏浮点纹理做单张图片的 HDR 预览，接入 OCIO 的 ACES → sRGB 视图变换。
3. 验证 10 位 ProRes 4444 或 16 位 PNG/EXR 序列导出，逐帧比对高光与色偏。
4. 再评估把时间线合成器从 Canvas 2D 迁到 WebGL/WebGPU 的代价；在此之前不改主链路。

## 验收标准（若进入实现）

- 同一 EXR 在预览与导出中的高光、色相、黑位一致。
- 10 位/16 位输出可被 FFmpeg 与 Nuke/After Effects 正确读取。
- 关闭 HDR 时退回当前 8 位代理，不影响现有工程。
- 代理生成失败时有明确错误，不静默变黑。

## Spike 实测（2026-11-28）

隔离验证代码在 `demo/hdr/`，不进入主程序。

1. 测试图：`testdata/hdr/hdr-highlight.exr`，320×180，`gbrpf32le` 线性 EXR；包含 16.0 超白窗、4.0 高光、0.18 中灰、-0.2 负值块与 0.5→16.0 高光渐变。
2. 解码：`demo/hdr/convert-exr.mjs` 用 FFmpeg 输出 `gbrpf32le` 裸平面，Node 按 G/B/R 平面交织为 RGBA32F；统计得最大值 16.0、最小值 -0.2、超白像素 12400/57600、负值像素 2200。
3. 预览：`demo/hdr/index.html` 上传 RGBA32F 纹理；本机 WebGL2 的 `EXT_color_buffer_float` 与 `OES_texture_float_linear` 均可用。
4. 视图变换：Narkowicz ACES 近似 + sRGB 传递函数；0–1 截断把 16.0 高光压成纯白并丢掉层次，测试图加入 0.5→16.0 高光 ramp 后，0–1 截断只留下白块，降低曝光后 ACES 能显示完整渐变，伪色模式标出超白红块与负值蓝块。
5. 导出：`demo/hdr/export-spike.mjs` 从 RGBA32F 出发，CPU 做 ACES+sRGB，输出 16 位 PNG、ProRes 4444 与 ProRes 422 HQ。
6. 结论不变：HDR 需要浮点代理/解码、浮点合成器、OCIO 视图变换与 10/16 位导出一起改；仅把 WebP 代理换成 16 位 PNG 不能解决问题。

### 16 位 PNG / ProRes 实测

- 16 位 PNG：IHDR `bitDepth=16`、`colorType=2`，实际 `rgb48be`，120149 B；uniqueR 388，低 8 位非零比例 0.8481，确认不是 8 位上采样。
- ProRes 4444：实际编码 `yuva444p12le`，profile 4444，20049 B，uniqueY 463。
- ProRes 422 HQ：实际编码 `yuv422p10le`，profile HQ，16717 B，uniqueY 465。
- 注意：这些都是从 CPU 生成的 SDR 色调映射帧编码，不是 HDR 母版；主合成器仍是 8 位 Canvas 2D。

尚未验证：16 位 half EXR 单独样本、OCIO 官方 ACES 配置与色度元数据、主合成器迁移成本。
