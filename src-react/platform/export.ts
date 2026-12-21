/** 导出域适配器：S3-1 新增。严格方法保持原 `window.api!.p1.*` 语义（桥缺失照旧抛错），可选方法保持 `window.api?.` 语义。 */

export function beginExport(payload: unknown) {
  return window.api!.p1.beginExport(payload);
}

export function writeFrame(jobId: string, index: number, buffer: ArrayBuffer) {
  return window.api!.p1.writeFrame(jobId, index, buffer);
}

export function finishExport(jobId: string, count: number) {
  return window.api!.p1.finishExport(jobId, count);
}

export function cancelExport(jobId: string) {
  return window.api!.p1.cancelExport(jobId);
}

export function beginStreamExport(payload: unknown) {
  return window.api!.p1.beginStreamExport(payload);
}

export function writeStreamFrame(jobId: string, index: number, buffer: ArrayBuffer) {
  return window.api!.p1.writeStreamFrame(jobId, index, buffer);
}

export function writeStreamChunk(jobId: string, buffer: ArrayBuffer | Uint8Array) {
  return window.api!.p1.writeStreamChunk(jobId, buffer);
}

export function finishStreamExport(jobId: string, count: number, diagnostics?: { seekMisses?: number }) {
  return window.api!.p1.finishStreamExport(jobId, count, diagnostics);
}

export function cancelStreamExport(jobId: string) {
  return window.api!.p1.cancelStreamExport(jobId);
}

export function directVideoExport(payload: unknown) {
  return window.api!.p1.directVideoExport(payload);
}

export function previewSequenceExport(payload: unknown) {
  return window.api?.p1.previewSequenceExport(payload);
}

export function defaultMovPath(defaultName: string) {
  return window.api?.defaultMovPath(defaultName);
}

export function defaultPngDir() {
  return window.api?.defaultPngDir();
}

export function chooseMovPath(defaultName: string) {
  return window.api?.chooseMovPath(defaultName);
}

export function chooseDir() {
  return window.api?.chooseDir();
}

export function saveMarkersCsv(payload: { name: string; fps: number; markers: { frame: number; note: string }[] }) {
  return window.api?.p1.saveMarkersCsv(payload);
}
