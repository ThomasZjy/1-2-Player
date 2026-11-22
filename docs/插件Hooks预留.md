# 插件 Hooks 预留（P3）

当前版本**不加载任何第三方插件代码**，只预留主进程事件总线，避免未来插件直接耦合 UI 或内部 store。

## 位置

```text
main/plugins.js
```

## API

```js
const plugins = require('./plugins');

const off = plugins.on('media:import', async (payload, context) => {
  // payload.type: video | images | audio
  // payload.source: 导入后的 source 对象
}, { name: 'my-plugin' });

plugins.emit('media:import', { type: 'video', source });
plugins.list();
```

- 所有 handler 的异常会被 `logger` 记录，不会打断导入/导出主流程。
- `on()` 返回取消订阅函数。
- 每个 hook 有稳定 id 和 meta，便于未来插件管理 UI。

## 当前事件

| 事件 | 触发时机 | payload |
|---|---|---|
| `media:import` | 视频/单图/音频导入后 | `{ type, source }` |
| `export:before` | 开始导出前 | `{ payload }` |
| `export:after` | 导出成功 | `{ jobId, result }` |
| `project:save` | 会话保存后 | `{ project }` |
| `project:load` | 会话加载后 | `{ result }` |
| `maya:status` | Maya 状态变化（预留） | `{ status }` |

## 未来接入点

1. 插件清单/版本/权限声明；
2. 主进程 `plugins:list` / `plugins:reload` IPC；
3. 插件只能在 Hooks 中拿到序列化数据，不能直接访问 BrowserWindow/WebContents；
4. 导入逻辑、Shotgun 同步、自定义命名规则等通过 `media:import` / `project:*` 扩展；
5. UI 只显示插件状态，不执行插件代码。

## 设置

设置 → 工程/关于 → “插件系统（预留）” 只显示已接入事件，不提供第三方加载入口。
