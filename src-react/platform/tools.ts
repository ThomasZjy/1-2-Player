import type {
  AnnotationPoint,
  AnnotationTool,
  CropRect,
  CropWindowPayload,
  Montage,
  MontageWindowPayload,
} from '../types';

/** 工具窗/画笔域适配器：S3-3 新增。全部保持原 `window.api?.p1.*` 可选语义；画笔三个方法保留方法级可选（旧桥可能缺方法）。 */

export function openCropWindow(payload: CropWindowPayload) {
  return window.api?.p1.openCropWindow(payload);
}

export function cropPreview(payload: { clipId: string; crop: CropRect }) {
  return window.api?.p1.cropPreview(payload);
}

export function applyCropWindow(payload: { clipId: string; crop: CropRect }) {
  return window.api?.p1.applyCropWindow(payload);
}

export function cancelCropWindow() {
  return window.api?.p1.cancelCropWindow();
}

export function openMontageWindow(payload: MontageWindowPayload) {
  return window.api?.p1.openMontageWindow(payload);
}

export function applyMontageWindow(payload: Montage) {
  return window.api?.p1.applyMontageWindow(payload);
}

export function cancelMontageWindow() {
  return window.api?.p1.cancelMontageWindow();
}

export function brushToggle() {
  return window.api?.p1.brushToggle?.();
}

export function brushClose(): Promise<void> | undefined {
  const closing = window.api?.p1.brushClose?.();
  if (!closing) return undefined;
  return closing.then(() => undefined);
}

export function getBrushState() {
  return window.api?.p1.getBrushState?.();
}

/** 仅对象级可选，与基线一致；`ipcRenderer.send` 返回 void（不是 Promise），不写方法级 `?.`。 */
export function sendBrushCommand(command: { type: string; value?: unknown }): void {
  window.api?.p1.sendBrushCommand(command);
}

export function applyPaintWindow(payload: {
  tool: AnnotationTool;
  color: string;
  width: number;
  frame: number;
  duration: number;
  points: AnnotationPoint[];
}) {
  return window.api?.p1.applyPaintWindow(payload);
}

export function cancelPaintWindow() {
  return window.api?.p1.cancelPaintWindow();
}
