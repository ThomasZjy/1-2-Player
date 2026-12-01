# FBX 骨骼动作预研 Demo

单场景 + 四视口（透视 / 前视 / 右视 / 顶视），用 three.js r187 的 `FBXLoader` 读取二进制 FBX，
播放骨骼动画并叠加 `SkeletonHelper`。

## 运行

```powershell
# 在仓库根目录
node demo/tools/serve.js
# 浏览器打开 http://127.0.0.1:53123/index.html
```

`server` 只是为了给 ES module 和 .fbx 提供正确的 MIME；直接双击 `index.html` 会被浏览器的
file:// 模块限制拦住。

## 无头验证

```powershell
node demo/tools/capture-cdp.mjs http://127.0.0.1:53123/index.html
```

脚本会启动本机 Edge headless，等待 `window.__FBX_DEMO__` 就绪，输出四视口截图、
开启骨骼后的截图、时间轴中段截图，并写 `demo/tools/out/verify.json`。

## 实测数据（Samba Dancing.fbx，3.5 MB）

| 项 | 值 |
| --- | --- |
| 网格 / 三角面 | 2 / 55,320 |
| 骨骼 | 104 |
| 动作片段 | 1（另一个 `Take 001` 时长为 0，已过滤） |
| 时长 | 18.20 s |
| 解析 + 首帧 | ≈ 330 ms |
| 四视口渲染 | 单 Scene + 4 相机 + scissor，GPU 只上传一份几何 |

## 依赖

`vendor/` 下是 three.js r187 的最小文件集（MIT，见 `LICENSE-three.txt`）：

- `three.module.js` / `three.core.js`
- `loaders/FBXLoader.js`、`curves/NURBSCurve.js`、`curves/NURBSUtils.js`
- `libs/fflate.module.js`（FBXLoader 解压二进制块）
- `controls/OrbitControls.js`（只控制透视视口）

`index.html` 用 importmap 把裸模块名 `three` 指到 `./vendor/three.module.js`，所以目录结构必须保持
`loaders/`、`curves/`、`libs/`、`controls/` 的相对位置。

## 已知限制

- 只验证了标准二进制 FBX；ASCII FBX、加密文件、非标准节点会走到错误分支并提示。
- 超大骨骼数（> 500）或单文件 > 50 MB 时的解析耗时尚未压测。
- 贴图路径按 FBX 内嵌相对路径解析，找不到时退化为纯色材质。

## 素材许可

- `Samba Dancing.fbx` 来自 three.js 官方示例仓库
  `examples/models/fbx/Samba Dancing.fbx`；three.js 示例模型按 CC0 1.0
  公共领域声明提供，本仓库仅用于功能验证。
- `vendor/` 下 three.js r187 文件为 MIT，许可全文见 `LICENSE-three.txt`。
- 该 FBX 仅用于 Demo/测试，不随主程序安装包分发；若后续并入安装包，
  必须重新确认模型许可并在 `THIRD-PARTY.md` 补录。
