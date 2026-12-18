export function openTranscoder(): Promise<{ ok: boolean; reused?: boolean }> | undefined {
  return window.api?.p1.openTranscoder();
}
