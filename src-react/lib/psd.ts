import type { PsdLayerInput } from '../types';

export interface ParsedPsd {
  width: number;
  height: number;
  layers: PsdLayerInput[];
  skipped: string[];
}

interface PsdLayerLike {
  name?: string;
  left?: number;
  top?: number;
  width?: number;
  height?: number;
  opacity?: number;
  hidden?: boolean;
  canvas?: HTMLCanvasElement;
  imageData?: ImageData;
  children?: PsdLayerLike[];
}

const MAX_SIDE = 8192;
const MAX_LAYERS = 60;

/**
 * 把 PSD 拆成“整幅画布 + 每层一张 PNG”的近似图层。
 * 只保留可见的像素层；组会递归展开并叠乘组不透明度。
 */
export async function parsePsd(buffer: ArrayBuffer, duration: number): Promise<ParsedPsd> {
  const { readPsd } = await import('ag-psd');
  const psd = readPsd(buffer, {
    skipThumbnail: true,
    skipCompositeImageData: true,
    skipLayerImageData: false,
  }) as unknown as PsdLayerLike & { width: number; height: number; children?: PsdLayerLike[] };
  const width = Math.max(1, Math.round(psd.width));
  const height = Math.max(1, Math.round(psd.height));
  if (width > MAX_SIDE || height > MAX_SIDE) {
    throw new Error(`PSD 尺寸 ${width}×${height} 超过上限 ${MAX_SIDE}×${MAX_SIDE}`);
  }
  const layers: PsdLayerInput[] = [];
  const skipped: string[] = [];

  const walk = (children: PsdLayerLike[] | undefined, inheritedOpacity: number) => {
    for (const layer of children || []) {
      const name = String(layer.name || '').trim();
      if (layer.children && layer.children.length) {
        walk(
          layer.children,
          inheritedOpacity *
            (typeof layer.opacity === 'number' ? (layer.opacity > 1 ? layer.opacity / 255 : layer.opacity) : 1),
        );
        continue;
      }
      if (layer.hidden) {
        skipped.push((name || '未命名图层') + '（隐藏）');
        continue;
      }
      if (layers.length >= MAX_LAYERS) {
        skipped.push((name || '未命名图层') + '（超过图层上限）');
        continue;
      }
      let source: CanvasImageSource | null = layer.canvas || null;
      if (!source && layer.imageData) {
        const temp = document.createElement('canvas');
        temp.width = layer.imageData.width;
        temp.height = layer.imageData.height;
        temp.getContext('2d')?.putImageData(layer.imageData, 0, 0);
        source = temp;
      }
      if (!source) {
        skipped.push((name || '未命名图层') + '（无像素数据）');
        continue;
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('无法创建画布');
      ctx.drawImage(source, Math.round(layer.left || 0), Math.round(layer.top || 0));
      layers.push({
        name: name || `图层 ${layers.length + 1}`,
        dataUrl: canvas.toDataURL('image/png'),
        width,
        height,
        opacity: Math.max(
          0,
          Math.min(
            1,
            (typeof layer.opacity === 'number' ? (layer.opacity > 1 ? layer.opacity / 255 : layer.opacity) : 1) *
              inheritedOpacity,
          ),
        ),
        duration: Math.max(1, Math.round(duration)),
      });
    }
  };

  walk(psd.children, 1);
  // ag-psd 的 children 按 PSD 存储顺序（自下而上），而工程的 track[0] 是最上层。
  layers.reverse();
  return { width, height, layers, skipped };
}
