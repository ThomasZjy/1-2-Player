import type { ImageSource, ScanResult, Source } from '../types';

/** 极薄可用性探针：仅供 hook 在导入入口保留原 `if (!window.api) return` 行为；不缓存、不写状态。 */
export function hasApi(): boolean {
  return typeof window !== 'undefined' && Boolean(window.api);
}

export function pickImageFolder() {
  return window.api?.p1.pickImageFolder();
}

export function pickImages() {
  return window.api?.p1.pickImages();
}

export function pickVideo() {
  return window.api?.p1.pickVideo();
}

export function pickSingleImage() {
  return window.api?.p1.pickSingleImage();
}

export function pickAudio() {
  return window.api?.p1.pickAudio();
}

export function pickFbx() {
  return window.api?.p1.pickFbx();
}

export function pickPsd() {
  return window.api?.p1.pickPsd();
}

export function pickExposureCsv() {
  return window.api?.p1.pickExposureCsv();
}

export function scanImages(paths: string[]): Promise<ScanResult> | undefined {
  return window.api?.p1.scanImages(paths);
}

export function readPsd(filePath: string): Promise<{ name: string; data: Uint8Array }> | undefined {
  return window.api?.p1.readPsd(filePath);
}

export function writePsdLayer(dataUrl: string): Promise<string> | undefined {
  return window.api?.p1.writePsdLayer(dataUrl);
}

export async function importVideo(filePath: string): Promise<Source | undefined> {
  const source = await window.api?.p1.importVideo(filePath);
  return source as Source | undefined;
}

export async function importSingleImage(filePath: string): Promise<Source | undefined> {
  const source = await window.api?.p1.importSingleImage(filePath);
  return source as Source | undefined;
}

export function getImageSource(sequenceId: string): Promise<ImageSource> | undefined {
  return window.api?.p1.getImageSource(sequenceId) as Promise<ImageSource> | undefined;
}

export function getPathForFile(file: File): string | undefined {
  return window.api?.getPathForFile(file);
}

export function getPathForFileStrict(file: File): string {
  return window.api!.getPathForFile(file);
}

export function importVideoStrict(filePath: string) {
  return window.api!.p1.importVideo(filePath);
}

export function importSingleImageStrict(filePath: string) {
  return window.api!.p1.importSingleImage(filePath);
}

export function importAudio(payload: { path: string; fps: number }) {
  return window.api!.p1.importAudio(payload);
}

export function separateAudio(payload: unknown) {
  return window.api!.p1.separateAudio(payload);
}

export function analyzeImages(sessionId: string, rule: unknown) {
  return window.api!.p1.analyzeImages(sessionId, rule);
}

export function detectNaming(sessionId: string, mode: 'last' | 'secondLast' | number) {
  return window.api!.p1.detectNaming(sessionId, mode);
}

export function commitImages(payload: unknown) {
  return window.api!.p1.commitImages(payload);
}

export function readFbx(filePath: string) {
  return window.api!.p1.readFbx(filePath);
}

export function waveform(filePath: string) {
  return window.api!.p1.waveform(filePath);
}

export function hasSeqApi(): boolean {
  // TS2774：声明为必选方法时 `&&` 条件恒真；数组 `.every(Boolean)` 保留原 truthy 语义。
  return [window.api?.seqOpen, window.api?.seqNext, window.api?.seqClose].every(Boolean);
}

export function seqOpen(payload: {
  source: string;
  startSec: number;
  count: number;
  fps: number;
  quality?: number;
  width?: number;
  height?: number;
}) {
  return window.api!.seqOpen(payload);
}

export function seqNext(id: string) {
  return window.api!.seqNext(id);
}

export function seqClose(id: string) {
  return window.api?.seqClose(id);
}

export function saveProject(project: unknown) {
  return window.api?.saveProject(project);
}

export function openProject() {
  return window.api?.openProject();
}

export function loadSession() {
  return window.api?.p1.loadSession();
}

export function saveSession(project: unknown) {
  return window.api?.p1.saveSession(project);
}

export function clearSession() {
  return window.api?.p1.clearSession();
}

export function restoreImageProxies(project: unknown) {
  return window.api?.p1.restoreImageProxies(project);
}

export function cacheStats() {
  return window.api?.p1.cacheStats();
}

export function clearCache(keys: string[]) {
  return window.api?.p1.clearCache(keys);
}
