import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import * as windowApi from './platform/window';
import './styles.css';
import './orbit.css';

// T10：裁剪/拼接/画笔/转码等独立工具窗口按路由懒加载，主窗口启动不再解析这些窗口的代码。
const CropWindow = lazy(() => import('./components/CropWindow'));
const MontageWindow = lazy(() => import('./components/MontageWindow'));
const PaintWindow = lazy(() => import('./components/PaintWindow'));
const BrushToolboxWindow = lazy(() => import('./components/BrushToolboxWindow'));
const TranscoderWindow = lazy(() => import('./components/TranscoderWindow'));
const routeQuery = new URLSearchParams(window.location.search);
const ToolWindow =
  routeQuery.get('crop') === '1'
    ? CropWindow
    : routeQuery.get('montage') === '1'
      ? MontageWindow
      : routeQuery.get('brush') === '1'
        ? BrushToolboxWindow
        : routeQuery.get('paint') === '1'
          ? PaintWindow
          : routeQuery.get('transcode') === '1'
            ? TranscoderWindow
            : null;
// 启动计时：经既有 rendererLog 通道写入主进程日志，供“先量后改”的性能回归使用。
const bootMark = (operation: string, extra: Record<string, unknown> = {}) => {
  try {
    windowApi.logRendererEvent(operation, { ms: Math.round(performance.now()), ...extra });
  } catch {
    /* 计时失败不影响启动 */
  }
};
bootMark('renderer.moduleEval', { scripts: document.scripts.length });

const root = createRoot(document.getElementById('root')!);
root.render(
  <StrictMode>
    {ToolWindow ? (
      <Suspense fallback={null}>
        <ToolWindow />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);

// 首帧绘制后记录（双 rAF 等样式与首屏绘制提交）。
requestAnimationFrame(() =>
  requestAnimationFrame(() => bootMark('renderer.firstPaint', { readyState: document.readyState })),
);
