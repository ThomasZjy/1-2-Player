# 1-2-Player 知识库

本目录存放 1-2-Player 的正式使用手册、截图和可维护源文件。手册按**当前交付版本**编写，不沿用旧版说明。

## 当前版本

| 项目 | 内容 |
|---|---|
| 产品版本 | `v1.2.5` |
| 构建日期 | 2026-12-01 |
| 适用平台 | Windows 10 22H2+ / Windows 11 x64 |
| 手册版本 | 20 章，43 页 |
| 正式 PDF | [`1-2-Player-使用手册-1.2.5.pdf`](1-2-Player-使用手册-1.2.5.pdf) |
| 可打印 HTML | [`1-2-Player-使用手册-1.2.5.html`](1-2-Player-使用手册-1.2.5.html) |
| 截图目录 | [`assets/`](assets/) |

## 文件说明

| 文件 | 用途 |
|---|---|
| `manual-head.html` | 封面、目录、第 1–3 章 |
| `manual-body1.html` | 第 4–7 章 |
| `manual-body2.html` | 第 8–11 章 |
| `manual-tail.html` | 第 12–20 章 |
| `manual.css` | 手册排版、封面、表格、打印样式 |
| `1-2-Player-使用手册-1.2.5.html` | 由上面四段拼接出的完整可打印 HTML，**不要直接改这个文件** |
| `1-2-Player-使用手册-1.2.5.pdf` | 由完整 HTML 打印出的正式 PDF |
| `assets/01-main-ui.png` … `12-transcoder.png` | 手册插图；当前 18 张（含 1.2.5 新增截图） |

## 历史手册

旧版 `1.2.4-beta.48` 的 HTML/PDF 已归档在 [`archive/`](archive/)，仅用于追溯，不再随当前版本维护。

## 手册目录

1. 产品概览与两种模式
2. 安装、启动与数据目录
3. 主界面与窗口
4. 工程、序列与设置
5. 素材导入与命名识别
6. 时间线基础
7. 片段编辑
8. 裁剪、变换与关键帧
9. 效果库
10. 音频
11. 转场与多画面
12. 审片队列
13. 集合单轨（嵌套）
14. 标注与画笔
15. FBX 骨骼动画层
16. 导出影片与图片序列
17. 格式转换
18. Maya 双向同步
19. 快捷键总表
20. 缓存、故障与限制

## 重新生成 HTML / PDF

在仓库根目录执行：

```bash
cd docs/知识库
cat manual-head.html manual-body1.html manual-body2.html manual-tail.html \
  > "1-2-Player-使用手册-1.2.5.html"
```

用 Edge/Chromium 打印为 PDF（`<Edge>` 替换为本机 Edge 路径）：

```bash
"<Edge>" --headless=new --disable-gpu --no-pdf-header-footer \
  --run-all-compositor-stages-before-draw --virtual-time-budget=20000 \
  --print-to-pdf="1-2-Player-使用手册-1.2.5.pdf" \
  "file:///<repo>/docs/知识库/1-2-Player-使用手册-1.2.5.html"
```

生成后至少检查：

- PDF 能打开，页数约 43 页；
- 封面标题为“使用手册”，版本号与产品版本一致；
- 每章首屏、表格、截图没有被截断；
- 图片路径全部为 `assets/...`，没有本机绝对路径；
- 旧版手册内容没有被直接覆盖成“只改颜色/布局”的说明。

## 维护规则（重要）

**任何用户可见的功能、操作、快捷键、格式、限制变化，都必须同批更新本手册。** 不要等发版后再补。

每次功能变更按以下顺序做：

1. 改对应章节的 `manual-*.html`，并在需要时补 `assets/` 截图；
2. 更新 `manual-head.html` 封面上的版本号、构建日期和“适用版本”；
3. 重新拼接完整 HTML，重新生成 PDF；
4. 更新本 README 的“当前版本”；
5. 在 `docs/推送前检查.md` 的手册同步项打勾。

禁止：

- 只改 PDF 不改 HTML；
- 只改完整 HTML 不改四段源文件（下次重新拼接会丢）；
- 用旧截图冒充当前界面；
- 在手册里写“将会支持/预计支持”而不注明状态。

## 相关文档

- 功能清单与打包说明：根目录 [`README.md`](../../README.md)
- 发版前检查：[`docs/推送前检查.md`](../推送前检查.md)
- 设计规范：[`docs/设计系统-v1.md`](../设计系统-v1.md)
- 需求与阶段状态：[`需求文档.md`](../../需求文档.md)
