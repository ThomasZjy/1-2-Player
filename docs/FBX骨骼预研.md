# FBX 骨骼动作预览预研（2026-11-21）

> 结论先行：**可行，推荐 three.js（r187）+ 官方 FBXLoader**。已完成四视口技术 Demo，实测 3.5 MB 二进制 FBX（104 骨骼 / 55,320 三角面 / 18.2 s 动作）解析约 0.34 s，四视口稳定 60 fps 渲染。
> 本文是选型与风险清单，Demo 代码在 `demo/fbx/`，复现命令见第 7 节。方案确认后再并入主程序（建议列为 P4）。

## 1. 目标与边界

- 在现有 Electron + React 播放器里直接读取 FBX，预览网格、蒙皮、骨骼与内置动作（Take）。
- 复用已有 1/2/4 多视口与时间线：播放头驱动动作，多机位共享同一份几何。
- 本期只做“只读预览 + 技术验证”，不做导入绑定、不做动画编辑、不做重定向。
- 大文件原则不变：不整包预加载到内存，按需解析、可释放。

## 2. 选型对比

| 方案 | 优点 | 缺点 | 结论 |
| --- | --- | --- | --- |
| **three.js + FBXLoader** | MIT；直接读二进制/ASCII FBX；自带 `AnimationMixer`、`Skeleton`、`SkinnedMesh`；与现有 WebGL/Canvas 预览同栈；可按需只引入 5 个文件 | 仅覆盖 FBX 7.x 常见节点；贴图需自行处理路径；透明材质排序需调 | **推荐** |
| FBX → glTF 离线转换（FBX2glTF） | 运行时更轻、加载更快、格式更稳 | 多一个外部二进制与转换步骤；转换失败要回退；无法即拖即看 | 可作为二期“导入缓存”方案 |
| Assimp（wasm） | 格式覆盖最广 | wasm 体积大、解析慢、绑定与动画兼容性参差、维护成本高 | 不采用 |
| Babylon.js | 动画/骨骼能力成熟 | 引擎重、与现有 React/Canvas 合成器重复建设 | 不采用 |

选择 three.js 的核心理由：**现有预览、导出、多视口都基于 2D Canvas/WebGL，three.js 只增加一个渲染分支，不引入第二套场景图体系**；且 r187 的 `FBXLoader` 已能覆盖 Mixamo/Blender/Maya 导出的主流 FBX。

## 3. 实测数据

样例：`Samba Dancing.fbx`（three.js 官方 examples，3,681,360 B，`Kaydara FBX Binary`）。

| 指标 | 实测值 |
| --- | --- |
| 解析 + 建场景耗时 | 约 342 ms（Edge headless / SwiftShader，桌面 GPU 会更快） |
| 网格数 | 2 |
| 三角面 | 55,320 |
| 骨骼数 | 104 |
| 动画 Take | 2（`mixamo.com` 18.20 s；`Take 001` 0.00 s） |
| 四视口渲染 | 单 `WebGLRenderer` + `setScissor` 四次绘制，几何只上传一份 |
| 视口 | 透视 / 前视 / 右视 / 顶视，正交机位自动按包围盒取景 |

实测发现的两个坑（Demo 已处理）：

1. **0 时长空 Take**：FBX 常带一个 0 秒的 `Take 001`，若直接进时间轴会把最大帧数设成 0。Demo 过滤 `duration <= 0.01` 的片段。
2. **蒙皮网格剔除**：骨骼动画后包围盒不更新，`frustumCulled` 会导致模型突然消失。Demo 对蒙皮网格关闭视锥剔除。

## 4. Demo 实现要点

路径：`demo/fbx/`

- `index.html`：importmap 把 `three` 映射到 `vendor/three.module.js`，完全本地化、无 CDN。
- `vendor/`：three.module.js、three.core.js、loaders/FBXLoader.js、curves/NURBSCurve.js、curves/NURBSUtils.js、libs/fflate.module.js、controls/OrbitControls.js（约 2.4 MB，MIT，附 LICENSE）。
- `main.js`：
  - 单 `Scene` + 四相机（透视 + 三个正交），`setViewport/setScissor` 分屏；
  - 正交机位按包围盒自动取景，透视机位用 `OrbitControls`；
  - `AnimationMixer` 驱动动作，时间线可拖动、可暂停、可 0.25×–2× 变速；
  - `SkeletonHelper` 开关显示骨骼；
  - 支持“打开 FBX”与拖拽文件解析（`loader.parse(ArrayBuffer)`）。
- 验证脚本：`demo/tools/serve.js`（本地静态服务）、`demo/tools/capture-cdp.mjs`（用本机 Edge headless + CDP 截图并读取 `window.__FBX_DEMO__` 状态）。

四视口只用一个 renderer、一份几何，这点对后续接入 4 分屏很关键：**不会因为视口数量翻倍而重复上传显存**。

## 5. 并入主程序的方案（建议 P4）

### P4a 预览接入（低风险）

1. `Source` 增加 `kind: 'fbx'`，导入时只记录路径与文件大小，不解析。
2. `Viewer` 的多视口容器里挂一个 three.js 渲染层：主格渲染 FBX，其他格可继续显示 2D 序列（或同样渲染）。
3. 播放头 → `mixer.setTime(t)`；暂停/倍速/循环沿用现有 `playback` 状态，避免第二套时钟。
4. 释放策略：切走片段或关闭工程时 `dispose()` 几何、材质、贴图、renderer 资源。

### P4b 导入选项（中风险）

- 单位/缩放（FBX 常见 cm/m 混用）：按包围盒自动归一 + 手动倍率。
- 动作选择：多 Take 列表、默认选时长最长的一个。
- 材质：内嵌贴图直接用；外链贴图按相对路径找，缺失时用占位材质并在检查器提示。
- 骨骼显示、线框、网格统计放入设置面板。

### P4c 与 Maya 联动（中风险）

- 播放器 → Maya：当前帧、当前 Take 名、播放状态（沿用现有 socket 协议扩字段）。
- Maya → 播放器：相机/动作切换（P2 双向同步时一起做）。

## 6. 风险清单

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| FBX 版本/编码差异（2014–2020、ASCII/Binary、加密） | 解析失败或丢节点 | 失败时中文提示并建议“导出 FBX 2014/2016 Binary”；保留原始错误码与日志 |
| 单位与轴向（cm/m、Y-up/Z-up） | 模型过大/过小/躺倒 | 按包围盒自动缩放 + 导入选项手动倍率；提供“重置变换” |
| 外链贴图丢失 | 材质变黑/变灰 | 相对路径查找；缺失时用棋盘占位并在检查器列出缺失文件 |
| 0 时长 Take / 空动画 | 时间轴卡在 0 | 已实测并过滤 |
| 蒙皮包围盒不更新 | 模型被视锥剔除而消失 | 蒙皮网格关闭 `frustumCulled`（Demo 已处理） |
| 骨骼/蒙皮数量过大 | 显存与 uniform 压力 | 单网格骨骼上限提示（如 256），超限降级为静态网格预览 |
| 透明/双面材质排序 | 前后穿插 | 按材质 `transparent` 分组排序；必要时提供“强制双面/单面”开关 |
| 大文件内存峰值 | 4K 序列 + FBX 同时驻留 | 解析放到 Web Worker 或空闲时执行；LRU 释放；限制同时预览的 FBX 数量 |
| three.js 版本升级 | API 变动导致回归 | vendor 锁定 r187，升级前跑 Demo 回归与截图对比 |
| 打包体积 | vendor 约 2.4 MB | 只保留实际用到的模块；不打包示例模型 |
| 安全 | 恶意 FBX | 只做数据解析，不执行脚本；限制文件大小与解析超时 |

## 7. 复现与验证

```powershell
# 1) 起本地静态服务（端口可改）
node demo/tools/serve.js demo/fbx 53123

# 2) 用本机 Edge headless 渲染并截图（会输出 demo/tools/out/fbx-demo*.png）
node demo/tools/capture-cdp.mjs http://127.0.0.1:53123/index.html
```

已验证的三张截图：

- `demo/tools/out/fbx-demo.png`：默认四视口；
- `demo/tools/out/fbx-demo-skeleton.png`：骨骼叠加；
- `demo/tools/out/fbx-demo-mid.png`：时间轴拖到中段，姿态随动。

`capture-cdp.mjs` 会读取 `window.__FBX_DEMO__` 的 `status / bones / meshes / triangles / clips / duration / loadMs`，可直接作为 CI 冒烟断言。

## 8. 结论

- 技术路径成立，性能余量充足，四视口方案可无损复用到现有界面。
- 主要成本不在渲染，而在**导入兼容性（版本/单位/贴图）与资源释放**；建议先做 P4a 只读预览，把导入选项和 Maya 联动放到后续批次。
- 待确认：是否允许把 FBX 作为“片段类型”参与时间线剪辑（会牵动合成器与导出），还是仅作为独立预览窗口。这决定 P4a 的接入深度。
