# Maya 端接入（commandPort）

兼容 Maya 2018（Python 2.7）到 Maya 2024/2027（Python 3）。脚本只使用标准库和 `maya.cmds` / `maya.utils` 的通用接口。

## 启动

在 Maya 的 **Python 脚本编辑器**（不是 MEL 标签页）中运行：

```python
import sys
sys.path.append(r"D:\dsh-bin\playbacktool\maya")
import playbacktool_bridge
playbacktool_bridge.start(17890)
```

看到 `[PlaybackTool] commandPort listening on 127.0.0.1:17890` 即成功。

然后在播放器“设置 → Maya 同步”：

- 勾选“启用 Maya 同步”
- 主机 `127.0.0.1`
- 端口 `17890`（与启动命令一致）
- 帧号偏移默认 `0`，表示播放器第 1 帧对应 Maya 第 1 帧
- 点“保存并测试连接”

## 停止

```python
import playbacktool_bridge
playbacktool_bridge.stop(17890)
```

或直接关闭 Maya。

## 实现方式

- 使用 Maya 官方 `commandPort`，绑定 `:17890`（建议只在本机使用）。
- 播放器发送固定的一行：

  ```python
  import playbacktool_bridge; playbacktool_bridge.set_frame(123)
  ```

  `commandPort` 在 Maya 主线程执行它，内部调用：

  ```python
  cmds.currentTime(123, edit=True, update=True)
  ```

- 播放器以 30Hz 左右节流，只保留最新帧；Maya 未开时不影响播放器。
- P0 只做单向同步，不修改 Maya 的播放范围/帧率，也不回传 Maya 状态，因此没有循环触发问题。

## 双向同步（可选，播放器 0.2+）

commandPort 之外，播放器还会监听 JSON Lines 桥（默认 `127.0.0.1:17891`）。在 Maya 中追加：

```python
import sys
sys.path.append(r"D:\dsh-bin\playbacktool\maya")
import p12_bridge
p12_bridge.start(port=17891)
```

- `scriptJob(timeChanged)` 把 Maya 当前帧推给播放器；播放器拖帧会发 `goto`，桥用 `maya.utils.executeDeferred` 在主线程跳帧。
- 收到 `goto` 后 250ms 内不回声，避免循环；断线每 2 秒重连。
- 播放器“设置 → Maya 同步”可勾选“启用双向接收”并改端口。
- 协议：一行一个 JSON，`{"type":"hello"}` / `{"type":"frame","frame":42,"playing":false}` / `{"type":"goto","frame":65}` / `{"type":"welcome","app":"1-2-Player"}`。
- 尚未在真实 Maya 内做 `scriptJob` 联调；播放器侧已用 mock TCP 验证双向与帧偏移。

## 安全说明

`commandPort` 是 Maya 官方调试端口，能执行任意 Python 代码。请仅在本机使用，不要暴露到公网；不用时执行 `stop()` 关闭。播放器只发送固定格式的 `set_frame` 调用，不发送用户输入。

## 已验证

- Maya 2018：`set_frame` / `currentTime` 在隔离实例中通过；`imagePlane(fileName=..., quickTime=True)` 可创建导出的 H.264 MOV 图像平面（实际画面播放建议再肉眼确认）。
- Maya 2023、2027：`py_compile` 通过；`set_frame(42)` 在 `mayapy` 中通过。
- 2019–2023 未逐版本实机验收，按“代码兼容”处理。
