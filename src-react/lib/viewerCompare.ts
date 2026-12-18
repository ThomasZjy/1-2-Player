/** T12：查看器临时对比（RV 式叠画面 / 差值）。
 * 只在 Viewer 的预览管线里使用，不写入工程、不改变片段混合模式、不进入 renderFull / 导出。
 * A = 当前帧绘制顺序最上层的可见画面（不含 FBX）；B = 其余可见画面层的合成。
 * P3a/T22：对比计划与共享常量已迁至 shared/renderPlan.js（唯一实现），本文件仅保留展示文案并再导出。 */
import type { CompareMode } from '../../shared/renderPlan.js';

export {
  COMPARE_DIFF_GAIN,
  COMPARE_MAX_SIDE,
  COMPARE_OVERLAY_ALPHA,
  buildComparePlan,
  type CompareMode,
  type ComparePlan,
} from '../../shared/renderPlan.js';

export function compareModeLabel(mode: CompareMode): string {
  if (mode === 'overlay') return '叠画面 50%';
  if (mode === 'difference') return '差值 ×4';
  return '关闭';
}
