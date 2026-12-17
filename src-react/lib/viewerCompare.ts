/** T12：查看器临时对比（RV 式叠画面 / 差值）。
 * 只在 Viewer 的预览管线里使用，不写入工程、不改变片段混合模式、不进入 renderFull / 导出。
 * A = 当前帧绘制顺序最上层的可见画面（不含 FBX）；B = 其余可见画面层的合成。 */
import type { Clip, Project, Track } from '../types';

export type CompareMode = 'off' | 'overlay' | 'difference';

/** 叠画面：上层 A 与下层合成 B 各占 50%。 */
export const COMPARE_OVERLAY_ALPHA = 0.5;
/** 差值：|A − B| × 4，放大细微差异；相等处为纯黑。 */
export const COMPARE_DIFF_GAIN = 4;
/** 对比合成的最长边上限：4K 工程只在 1280 级别做逐像素运算，避免查看器被对比拖垮。 */
export const COMPARE_MAX_SIDE = 1280;

export interface ComparePlan {
  mode: Exclude<CompareMode, 'off'>;
  /** 参与对比的可见画面层数（≥2）。 */
  layerCount: number;
  /** 画面层名称（给状态徽标用）：上层轨名 · 片段名。 */
  topLabel: string;
  bottomLabel: string;
  topProject: Project;
  bottomProject: Project;
}

export function compareModeLabel(mode: CompareMode): string {
  if (mode === 'overlay') return '叠画面 50%';
  if (mode === 'difference') return '差值 ×4';
  return '关闭';
}

export function buildComparePlan(project: Project, frame: number, mode: CompareMode): ComparePlan | null {
  if (!project || mode === 'off') return null;
  // 多画面拼接是另一套合成路径，临时对比不与之叠加，避免误把拼接结果当成单层。
  if (project.montage) return null;
  const active: { track: Track; clip: Clip }[] = [];
  for (let i = project.tracks.length - 1; i >= 0; i -= 1) {
    const track = project.tracks[i];
    if (track.type !== 'video' || track.muted) continue;
    for (const clip of track.clips) {
      if (clip.disabled || clip.type === 'fbx') continue;
      if (frame >= clip.start && frame < clip.start + clip.duration) active.push({ track, clip });
    }
  }
  if (active.length < 2) return null;
  const top = active[active.length - 1];
  const others = active.slice(0, -1);
  const base: Project = {
    ...project,
    montage: undefined,
    reviewSequence: undefined,
    playQueue: undefined,
    queueEnabled: false,
  };
  const topTrack: Track = { ...top.track, muted: false, clips: [top.clip] };
  const bottomTracks: Track[] = [];
  for (const track of project.tracks) {
    const clips = others.filter((item) => item.track.id === track.id).map((item) => item.clip);
    if (clips.length > 0) bottomTracks.push({ ...track, muted: false, clips });
  }
  const belowTop = others[others.length - 1];
  return {
    mode: mode === 'overlay' ? 'overlay' : 'difference',
    layerCount: active.length,
    topLabel: `${top.track.name} · ${top.clip.name}`,
    bottomLabel:
      others.length === 1 && belowTop
        ? `${belowTop.track.name} · ${belowTop.clip.name}`
        : `其余 ${others.length} 层合成`,
    topProject: { ...base, tracks: [topTrack] },
    bottomProject: { ...base, tracks: bottomTracks },
  };
}
