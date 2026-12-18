/** 同步薄包装：直接转调 localStorage，保留原始字符串与异常语义；不做 JSON 解析或兜底。 */
export function getItem(key: string): string | null {
  return window.localStorage.getItem(key);
}

export function setItem(key: string, value: string): void {
  window.localStorage.setItem(key, value);
}

export function removeItem(key: string): void {
  window.localStorage.removeItem(key);
}
