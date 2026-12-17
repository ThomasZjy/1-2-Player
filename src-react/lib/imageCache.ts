interface QueueTask {
  url: string;
  priority: boolean;
  resolve: (bitmap: ImageBitmap) => void;
  reject: (error: Error) => void;
}

export class ImageCache {
  private map = new Map<string, ImageBitmap>();
  private inflight = new Map<string, Promise<ImageBitmap>>();
  private queue: QueueTask[] = [];
  private active = 0;
  private maxConcurrent = 2;
  private maxBytes = 512 * 1024 * 1024;
  private bytes = 0;
  private pinned = new Set<string>();

  setMaxBytes(bytes: number): void {
    this.maxBytes = Math.max(64 * 1024 * 1024, bytes);
    this.trim();
  }

  has(url: string): boolean {
    return this.map.has(url);
  }

  peek(url: string): ImageBitmap | undefined {
    return this.map.get(url);
  }

  pin(url: string | null): void {
    this.pinned.clear();
    if (url) this.pinned.add(url);
  }

  load(url: string, priority = false): Promise<ImageBitmap> {
    if (!url) return Promise.reject(new Error('没有图片地址'));
    const cached = this.map.get(url);
    if (cached) {
      this.map.delete(url);
      this.map.set(url, cached);
      return Promise.resolve(cached);
    }
    const running = this.inflight.get(url);
    if (running) return running;
    const promise = new Promise<ImageBitmap>((resolve, reject) => {
      this.queue.push({ url, priority, resolve, reject });
      this.queue.sort((a, b) => Number(b.priority) - Number(a.priority));
      this.pump();
    });
    this.inflight.set(url, promise);
    return promise;
  }

  private pump(): void {
    while (this.active < this.maxConcurrent && this.queue.length) {
      const task = this.queue.shift();
      if (!task) break;
      this.active++;
      this.decode(task.url)
        .then((bitmap) => {
          this.map.set(task.url, bitmap);
          this.bytes += bitmap.width * bitmap.height * 4;
          task.resolve(bitmap);
        })
        .catch((error: unknown) => {
          task.reject(error instanceof Error ? error : new Error(String(error)));
        })
        .finally(() => {
          this.active--;
          this.inflight.delete(task.url);
          this.trim();
          this.pump();
        });
    }
  }

  dropQueued(): void {
    const pending = this.queue.splice(0);
    for (const task of pending) {
      this.inflight.delete(task.url);
      task.reject(new Error('已取消排队'));
    }
  }

  private async decode(url: string): Promise<ImageBitmap> {
    const response = await fetch(url);
    if (!response.ok) throw new Error('图片读取失败：' + response.status);
    const blob = await response.blob();
    return createImageBitmap(blob);
  }

  private trim(): void {
    while (this.bytes > this.maxBytes && this.map.size > 0) {
      let keyToDelete: string | null = null;
      for (const key of this.map.keys()) {
        if (!this.pinned.has(key)) {
          keyToDelete = key;
          break;
        }
      }
      if (!keyToDelete) break;
      const bitmap = this.map.get(keyToDelete);
      if (!bitmap) break;
      this.map.delete(keyToDelete);
      this.bytes -= bitmap.width * bitmap.height * 4;
      bitmap.close();
    }
  }

  clear(): void {
    for (const bitmap of this.map.values()) bitmap.close();
    this.map.clear();
    this.dropQueued();
    this.bytes = 0;
    this.pinned.clear();
  }
}
