# demo/tools/archive — 历史探针存档

> 2026-12-21 P4-3 S6-1（ADR-0012 / 台账 T30）建立。**历史存档，不是活动入口或门禁**：这里的脚本/探针只保留作历史证据，不保证可直接复跑，也不在 `e2e-registry.json`、验收 manifest 或任何门禁中。

## 1. 这是什么

- 来源：S6 清点基线 `d9b0ac6` 时 `demo/tools/` 顶层的 138 个非入口/历史探针，以及根 `.tmp-scan/` 的 14 个 tracked 历史探针。
- 做法：只 `git mv` 移动、**不删除、不修改内容**（R100）。扁平映射：`demo/tools/<name>` → `demo/tools/archive/<name>`；`.tmp-scan/<name>` → `demo/tools/archive/tmp-scan/<name>`。
- 计数：`demo/tools/archive/` 顶层 tracked **139**（138 个归档项 + 本 README），递归 **153**（139 + `archive/tmp-scan/` 14）；`demo/tools/` 顶层保留 **33** 个 tracked 文件（22 个 registry harness + 11 个入口/helper）。
- 历史文档（台账、交接、需求、CHANGELOG 等）里的旧路径 `demo/tools/<name>` 都是历史记录，未改写；按 §3 的映射阅读。活动入口与当前计数以 `demo/tools/README.md` 为准。
- 取回旧文件：`git show d9b0ac6:demo/tools/<name>`（清点基线路径），或从本目录直接读当前文件；如需回迁，用 `git mv` 并同步 README/映射，不要直接删除。
- 复跑提示：归档后相对路径深度变化；候选自身唯一的相对 import `batch3-test.mjs:9 -> ./make-img-src.mjs` 目标在基线及全历史本就不存在（`.catch` 吞掉），S6 不修也不新增断点；`i18n-codemod.mjs`/`i18n-regex.mjs` 中的 `../lib/i18n` 等是生成给 `src-react` 的 import 字符串，不是脚本自身 import。
- 同时保留、未移动：`demo/tools/capture-app/`、`demo/tools/fixtures/`、`demo/tools/out/`（gitignored）；仓库根的 `renderer/`（`PT_REACT=0` P0 兼容模式仍在用）、`tools/`、根 `.cmd`/`.ps1`；`.backup-profile-desktop/` 与 `.backup-i18n/` 本轮不动。详见 ADR-0012 §3.4。

## 2. 归档清单（138 个，按主题分组）

### A. 导出、转码、序列、流媒体与性能（28）

- `audio-crossfade-preview.mjs`
- `audio-crossfade-test.mjs`
- `burn-test.mjs`
- `composite-audio-test.mjs`
- `dnxhr-test.mjs`
- `export-audio-test.mjs`
- `export-audit.mjs`
- `export-i18n.mjs`
- `export-mp4-test.mjs`
- `export-seq-test.mjs`
- `export-shot.mjs`
- `flicker5.mjs`
- `flicker6.mjs`
- `p2-shortcut-perf-test.mjs`
- `png-export-test.mjs`
- `prores-test.mjs`
- `seq-bench.mjs`
- `seq-multi.mjs`
- `speed-edge-test.mjs`
- `speed-long-test.mjs`
- `speed-test.mjs`
- `speed-video-test.mjs`
- `stream-bench-500.mjs`
- `stream-bench-7988.mjs`
- `stream-export-test.mjs`
- `t10-bench.mjs`
- `transcoder-shot.mjs`
- `video-test.mjs`

### B. 审片、标注、画笔、PSD 与 Maya（15）

- `app-shot.mjs`
- `b-paint-test.mjs`
- `black-test.mjs`
- `cdp-drive.mjs`
- `inspect-ui.mjs`
- `marker-test.mjs`
- `maya-bridge-test.mjs`
- `maya-python-test.py`
- `paint-window-test.mjs`
- `psd-test.mjs`
- `review-edit-test.mjs`
- `review-export-test.mjs`
- `review-layout-test.mjs`
- `white-test.mjs`
- `wipeLeft-test.mjs`

### C. 多画面、合成、布局、导航、时间线与裁剪（32）

- `b-montage-test.mjs`
- `checkbox-test.mjs`
- `composite-test.mjs`
- `crop-memory-test.mjs`
- `crop-test.mjs`
- `crop-window-test.mjs`
- `delete-check.mjs`
- `four-view-test.mjs`
- `grid-test.mjs`
- `grid3-test.mjs`
- `header-test.mjs`
- `montage-layout-test.mjs`
- `montage-test.mjs`
- `montage-window-test.mjs`
- `multiview-audio.mjs`
- `nav-test.mjs`
- `nav-test2.mjs`
- `nav-test3.mjs`
- `nav-test4.mjs`
- `nested-test.mjs`
- `nested-trim-test.mjs`
- `pr-trim-test.mjs`
- `t2-track-test.mjs`
- `t3-multilevel-paused.mjs`
- `t3-multilevel-test.mjs`
- `t3-multilevel10.mjs`
- `t3-scope-test.mjs`
- `t3-tab-test.mjs`
- `t4-color-test.mjs`
- `t4-montage-test.mjs`
- `tl-feature-test.mjs`
- `transition-test.mjs`

### D. i18n、手册与文案（11）

- `i18n-codemod.mjs`
- `i18n-dialogs.mjs`
- `i18n-regex.mjs`
- `i18n-regex2.mjs`
- `i18n-regex3.mjs`
- `i18n-regex4.mjs`
- `i18n-test.mjs`
- `update_manual_125.py`
- `zh-all.mjs`
- `zh-extract.mjs`
- `zh-missing.mjs`

### E. packaged 打包冒烟（21）

- `packaged-a-ui.mjs`
- `packaged-ab.mjs`
- `packaged-audio.mjs`
- `packaged-batch2.mjs`
- `packaged-check.mjs`
- `packaged-crop.mjs`
- `packaged-csv.mjs`
- `packaged-final.mjs`
- `packaged-flicker.mjs`
- `packaged-i18n.mjs`
- `packaged-marker.mjs`
- `packaged-maya-ui.mjs`
- `packaged-maya.mjs`
- `packaged-media-check.mjs`
- `packaged-montage.mjs`
- `packaged-multiview-audio.mjs`
- `packaged-nested.mjs`
- `packaged-p2.mjs`
- `packaged-probe.mjs`
- `packaged-psd.mjs`
- `packaged-transition.mjs`

### F. 批量、阶段性与一次性验证（31）

- `a-batch-ui.mjs`
- `audio-test.mjs`
- `batch2-check.mjs`
- `batch2-test.mjs`
- `batch3-probe.mjs`
- `batch3-test.mjs`
- `batch4-test.mjs`
- `batch5-test.mjs`
- `batch5b-test.mjs`
- `bc-smoke.mjs`
- `beta35-test.cjs`
- `beta41-smoke.mjs`
- `c-cache-test.mjs`
- `csv-test.mjs`
- `effects-pkg-test.mjs`
- `effects-test.mjs`
- `final-check.mjs`
- `p4-mixed-test.mjs`
- `phase-a-test.mjs`
- `phase-b-test.mjs`
- `probe2.mjs`
- `probe3.mjs`
- `probe4.mjs`
- `probe5.mjs`
- `t1b-layer-test.mjs`
- `t1b-test.mjs`
- `t4-audio-mute-export.mjs`
- `t4-audio-test.mjs`
- `verify-fixes.mjs`
- `verify-interactions.mjs`
- `verify-paste.mjs`

## 3. `.tmp-scan/` 归档清单（14 个）

- `check.js`
- `compare.js`
- `frames.js`
- `frames2.js`
- `head.js`
- `meta.js`
- `refs.js`
- `repair.js`
- `s5.js`
- `s5b.js`
- `scan.js`
- `stream.js`
- `tail.js`
- `titles.js`

### 旧路径映射（152 条）

#### 顶层候选（138 条：`demo/tools/<name>` → `demo/tools/archive/<name>`）

- `demo/tools/a-batch-ui.mjs` → `demo/tools/archive/a-batch-ui.mjs`
- `demo/tools/app-shot.mjs` → `demo/tools/archive/app-shot.mjs`
- `demo/tools/audio-crossfade-preview.mjs` → `demo/tools/archive/audio-crossfade-preview.mjs`
- `demo/tools/audio-crossfade-test.mjs` → `demo/tools/archive/audio-crossfade-test.mjs`
- `demo/tools/audio-test.mjs` → `demo/tools/archive/audio-test.mjs`
- `demo/tools/b-montage-test.mjs` → `demo/tools/archive/b-montage-test.mjs`
- `demo/tools/b-paint-test.mjs` → `demo/tools/archive/b-paint-test.mjs`
- `demo/tools/batch2-check.mjs` → `demo/tools/archive/batch2-check.mjs`
- `demo/tools/batch2-test.mjs` → `demo/tools/archive/batch2-test.mjs`
- `demo/tools/batch3-probe.mjs` → `demo/tools/archive/batch3-probe.mjs`
- `demo/tools/batch3-test.mjs` → `demo/tools/archive/batch3-test.mjs`
- `demo/tools/batch4-test.mjs` → `demo/tools/archive/batch4-test.mjs`
- `demo/tools/batch5-test.mjs` → `demo/tools/archive/batch5-test.mjs`
- `demo/tools/batch5b-test.mjs` → `demo/tools/archive/batch5b-test.mjs`
- `demo/tools/bc-smoke.mjs` → `demo/tools/archive/bc-smoke.mjs`
- `demo/tools/beta35-test.cjs` → `demo/tools/archive/beta35-test.cjs`
- `demo/tools/beta41-smoke.mjs` → `demo/tools/archive/beta41-smoke.mjs`
- `demo/tools/black-test.mjs` → `demo/tools/archive/black-test.mjs`
- `demo/tools/burn-test.mjs` → `demo/tools/archive/burn-test.mjs`
- `demo/tools/c-cache-test.mjs` → `demo/tools/archive/c-cache-test.mjs`
- `demo/tools/cdp-drive.mjs` → `demo/tools/archive/cdp-drive.mjs`
- `demo/tools/checkbox-test.mjs` → `demo/tools/archive/checkbox-test.mjs`
- `demo/tools/composite-audio-test.mjs` → `demo/tools/archive/composite-audio-test.mjs`
- `demo/tools/composite-test.mjs` → `demo/tools/archive/composite-test.mjs`
- `demo/tools/crop-memory-test.mjs` → `demo/tools/archive/crop-memory-test.mjs`
- `demo/tools/crop-test.mjs` → `demo/tools/archive/crop-test.mjs`
- `demo/tools/crop-window-test.mjs` → `demo/tools/archive/crop-window-test.mjs`
- `demo/tools/csv-test.mjs` → `demo/tools/archive/csv-test.mjs`
- `demo/tools/delete-check.mjs` → `demo/tools/archive/delete-check.mjs`
- `demo/tools/dnxhr-test.mjs` → `demo/tools/archive/dnxhr-test.mjs`
- `demo/tools/effects-pkg-test.mjs` → `demo/tools/archive/effects-pkg-test.mjs`
- `demo/tools/effects-test.mjs` → `demo/tools/archive/effects-test.mjs`
- `demo/tools/export-audio-test.mjs` → `demo/tools/archive/export-audio-test.mjs`
- `demo/tools/export-audit.mjs` → `demo/tools/archive/export-audit.mjs`
- `demo/tools/export-i18n.mjs` → `demo/tools/archive/export-i18n.mjs`
- `demo/tools/export-mp4-test.mjs` → `demo/tools/archive/export-mp4-test.mjs`
- `demo/tools/export-seq-test.mjs` → `demo/tools/archive/export-seq-test.mjs`
- `demo/tools/export-shot.mjs` → `demo/tools/archive/export-shot.mjs`
- `demo/tools/final-check.mjs` → `demo/tools/archive/final-check.mjs`
- `demo/tools/flicker5.mjs` → `demo/tools/archive/flicker5.mjs`
- `demo/tools/flicker6.mjs` → `demo/tools/archive/flicker6.mjs`
- `demo/tools/four-view-test.mjs` → `demo/tools/archive/four-view-test.mjs`
- `demo/tools/grid-test.mjs` → `demo/tools/archive/grid-test.mjs`
- `demo/tools/grid3-test.mjs` → `demo/tools/archive/grid3-test.mjs`
- `demo/tools/header-test.mjs` → `demo/tools/archive/header-test.mjs`
- `demo/tools/i18n-codemod.mjs` → `demo/tools/archive/i18n-codemod.mjs`
- `demo/tools/i18n-dialogs.mjs` → `demo/tools/archive/i18n-dialogs.mjs`
- `demo/tools/i18n-regex.mjs` → `demo/tools/archive/i18n-regex.mjs`
- `demo/tools/i18n-regex2.mjs` → `demo/tools/archive/i18n-regex2.mjs`
- `demo/tools/i18n-regex3.mjs` → `demo/tools/archive/i18n-regex3.mjs`
- `demo/tools/i18n-regex4.mjs` → `demo/tools/archive/i18n-regex4.mjs`
- `demo/tools/i18n-test.mjs` → `demo/tools/archive/i18n-test.mjs`
- `demo/tools/inspect-ui.mjs` → `demo/tools/archive/inspect-ui.mjs`
- `demo/tools/marker-test.mjs` → `demo/tools/archive/marker-test.mjs`
- `demo/tools/maya-bridge-test.mjs` → `demo/tools/archive/maya-bridge-test.mjs`
- `demo/tools/maya-python-test.py` → `demo/tools/archive/maya-python-test.py`
- `demo/tools/montage-layout-test.mjs` → `demo/tools/archive/montage-layout-test.mjs`
- `demo/tools/montage-test.mjs` → `demo/tools/archive/montage-test.mjs`
- `demo/tools/montage-window-test.mjs` → `demo/tools/archive/montage-window-test.mjs`
- `demo/tools/multiview-audio.mjs` → `demo/tools/archive/multiview-audio.mjs`
- `demo/tools/nav-test.mjs` → `demo/tools/archive/nav-test.mjs`
- `demo/tools/nav-test2.mjs` → `demo/tools/archive/nav-test2.mjs`
- `demo/tools/nav-test3.mjs` → `demo/tools/archive/nav-test3.mjs`
- `demo/tools/nav-test4.mjs` → `demo/tools/archive/nav-test4.mjs`
- `demo/tools/nested-test.mjs` → `demo/tools/archive/nested-test.mjs`
- `demo/tools/nested-trim-test.mjs` → `demo/tools/archive/nested-trim-test.mjs`
- `demo/tools/p2-shortcut-perf-test.mjs` → `demo/tools/archive/p2-shortcut-perf-test.mjs`
- `demo/tools/p4-mixed-test.mjs` → `demo/tools/archive/p4-mixed-test.mjs`
- `demo/tools/packaged-a-ui.mjs` → `demo/tools/archive/packaged-a-ui.mjs`
- `demo/tools/packaged-ab.mjs` → `demo/tools/archive/packaged-ab.mjs`
- `demo/tools/packaged-audio.mjs` → `demo/tools/archive/packaged-audio.mjs`
- `demo/tools/packaged-batch2.mjs` → `demo/tools/archive/packaged-batch2.mjs`
- `demo/tools/packaged-check.mjs` → `demo/tools/archive/packaged-check.mjs`
- `demo/tools/packaged-crop.mjs` → `demo/tools/archive/packaged-crop.mjs`
- `demo/tools/packaged-csv.mjs` → `demo/tools/archive/packaged-csv.mjs`
- `demo/tools/packaged-final.mjs` → `demo/tools/archive/packaged-final.mjs`
- `demo/tools/packaged-flicker.mjs` → `demo/tools/archive/packaged-flicker.mjs`
- `demo/tools/packaged-i18n.mjs` → `demo/tools/archive/packaged-i18n.mjs`
- `demo/tools/packaged-marker.mjs` → `demo/tools/archive/packaged-marker.mjs`
- `demo/tools/packaged-maya-ui.mjs` → `demo/tools/archive/packaged-maya-ui.mjs`
- `demo/tools/packaged-maya.mjs` → `demo/tools/archive/packaged-maya.mjs`
- `demo/tools/packaged-media-check.mjs` → `demo/tools/archive/packaged-media-check.mjs`
- `demo/tools/packaged-montage.mjs` → `demo/tools/archive/packaged-montage.mjs`
- `demo/tools/packaged-multiview-audio.mjs` → `demo/tools/archive/packaged-multiview-audio.mjs`
- `demo/tools/packaged-nested.mjs` → `demo/tools/archive/packaged-nested.mjs`
- `demo/tools/packaged-p2.mjs` → `demo/tools/archive/packaged-p2.mjs`
- `demo/tools/packaged-probe.mjs` → `demo/tools/archive/packaged-probe.mjs`
- `demo/tools/packaged-psd.mjs` → `demo/tools/archive/packaged-psd.mjs`
- `demo/tools/packaged-transition.mjs` → `demo/tools/archive/packaged-transition.mjs`
- `demo/tools/paint-window-test.mjs` → `demo/tools/archive/paint-window-test.mjs`
- `demo/tools/phase-a-test.mjs` → `demo/tools/archive/phase-a-test.mjs`
- `demo/tools/phase-b-test.mjs` → `demo/tools/archive/phase-b-test.mjs`
- `demo/tools/png-export-test.mjs` → `demo/tools/archive/png-export-test.mjs`
- `demo/tools/pr-trim-test.mjs` → `demo/tools/archive/pr-trim-test.mjs`
- `demo/tools/probe2.mjs` → `demo/tools/archive/probe2.mjs`
- `demo/tools/probe3.mjs` → `demo/tools/archive/probe3.mjs`
- `demo/tools/probe4.mjs` → `demo/tools/archive/probe4.mjs`
- `demo/tools/probe5.mjs` → `demo/tools/archive/probe5.mjs`
- `demo/tools/prores-test.mjs` → `demo/tools/archive/prores-test.mjs`
- `demo/tools/psd-test.mjs` → `demo/tools/archive/psd-test.mjs`
- `demo/tools/review-edit-test.mjs` → `demo/tools/archive/review-edit-test.mjs`
- `demo/tools/review-export-test.mjs` → `demo/tools/archive/review-export-test.mjs`
- `demo/tools/review-layout-test.mjs` → `demo/tools/archive/review-layout-test.mjs`
- `demo/tools/seq-bench.mjs` → `demo/tools/archive/seq-bench.mjs`
- `demo/tools/seq-multi.mjs` → `demo/tools/archive/seq-multi.mjs`
- `demo/tools/speed-edge-test.mjs` → `demo/tools/archive/speed-edge-test.mjs`
- `demo/tools/speed-long-test.mjs` → `demo/tools/archive/speed-long-test.mjs`
- `demo/tools/speed-test.mjs` → `demo/tools/archive/speed-test.mjs`
- `demo/tools/speed-video-test.mjs` → `demo/tools/archive/speed-video-test.mjs`
- `demo/tools/stream-bench-500.mjs` → `demo/tools/archive/stream-bench-500.mjs`
- `demo/tools/stream-bench-7988.mjs` → `demo/tools/archive/stream-bench-7988.mjs`
- `demo/tools/stream-export-test.mjs` → `demo/tools/archive/stream-export-test.mjs`
- `demo/tools/t10-bench.mjs` → `demo/tools/archive/t10-bench.mjs`
- `demo/tools/t1b-layer-test.mjs` → `demo/tools/archive/t1b-layer-test.mjs`
- `demo/tools/t1b-test.mjs` → `demo/tools/archive/t1b-test.mjs`
- `demo/tools/t2-track-test.mjs` → `demo/tools/archive/t2-track-test.mjs`
- `demo/tools/t3-multilevel-paused.mjs` → `demo/tools/archive/t3-multilevel-paused.mjs`
- `demo/tools/t3-multilevel-test.mjs` → `demo/tools/archive/t3-multilevel-test.mjs`
- `demo/tools/t3-multilevel10.mjs` → `demo/tools/archive/t3-multilevel10.mjs`
- `demo/tools/t3-scope-test.mjs` → `demo/tools/archive/t3-scope-test.mjs`
- `demo/tools/t3-tab-test.mjs` → `demo/tools/archive/t3-tab-test.mjs`
- `demo/tools/t4-audio-mute-export.mjs` → `demo/tools/archive/t4-audio-mute-export.mjs`
- `demo/tools/t4-audio-test.mjs` → `demo/tools/archive/t4-audio-test.mjs`
- `demo/tools/t4-color-test.mjs` → `demo/tools/archive/t4-color-test.mjs`
- `demo/tools/t4-montage-test.mjs` → `demo/tools/archive/t4-montage-test.mjs`
- `demo/tools/tl-feature-test.mjs` → `demo/tools/archive/tl-feature-test.mjs`
- `demo/tools/transcoder-shot.mjs` → `demo/tools/archive/transcoder-shot.mjs`
- `demo/tools/transition-test.mjs` → `demo/tools/archive/transition-test.mjs`
- `demo/tools/update_manual_125.py` → `demo/tools/archive/update_manual_125.py`
- `demo/tools/verify-fixes.mjs` → `demo/tools/archive/verify-fixes.mjs`
- `demo/tools/verify-interactions.mjs` → `demo/tools/archive/verify-interactions.mjs`
- `demo/tools/verify-paste.mjs` → `demo/tools/archive/verify-paste.mjs`
- `demo/tools/video-test.mjs` → `demo/tools/archive/video-test.mjs`
- `demo/tools/white-test.mjs` → `demo/tools/archive/white-test.mjs`
- `demo/tools/wipeLeft-test.mjs` → `demo/tools/archive/wipeLeft-test.mjs`
- `demo/tools/zh-all.mjs` → `demo/tools/archive/zh-all.mjs`
- `demo/tools/zh-extract.mjs` → `demo/tools/archive/zh-extract.mjs`
- `demo/tools/zh-missing.mjs` → `demo/tools/archive/zh-missing.mjs`

#### 原 `.tmp-scan/`（14 条：`.tmp-scan/<name>` → `demo/tools/archive/tmp-scan/<name>`）

- `.tmp-scan/check.js` → `demo/tools/archive/tmp-scan/check.js`
- `.tmp-scan/compare.js` → `demo/tools/archive/tmp-scan/compare.js`
- `.tmp-scan/frames.js` → `demo/tools/archive/tmp-scan/frames.js`
- `.tmp-scan/frames2.js` → `demo/tools/archive/tmp-scan/frames2.js`
- `.tmp-scan/head.js` → `demo/tools/archive/tmp-scan/head.js`
- `.tmp-scan/meta.js` → `demo/tools/archive/tmp-scan/meta.js`
- `.tmp-scan/refs.js` → `demo/tools/archive/tmp-scan/refs.js`
- `.tmp-scan/repair.js` → `demo/tools/archive/tmp-scan/repair.js`
- `.tmp-scan/s5.js` → `demo/tools/archive/tmp-scan/s5.js`
- `.tmp-scan/s5b.js` → `demo/tools/archive/tmp-scan/s5b.js`
- `.tmp-scan/scan.js` → `demo/tools/archive/tmp-scan/scan.js`
- `.tmp-scan/stream.js` → `demo/tools/archive/tmp-scan/stream.js`
- `.tmp-scan/tail.js` → `demo/tools/archive/tmp-scan/tail.js`
- `.tmp-scan/titles.js` → `demo/tools/archive/tmp-scan/titles.js`

---

维护：本目录只增不改历史内容；新增/回迁归档项须同步本页清单与映射、`docs/知识库/架构决策/ADR-0012-P4-3-S6-demo-tools归档与遗留目录评估.md` 与 `demo/tools/README.md`，并重跑 S6 只读自检。
