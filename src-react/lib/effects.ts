import type { Clip, ClipTransform, EffectPreset, Keyframe } from '../types';

export interface EffectPresetDef {
  id: EffectPreset;
  label: string;
  hint: string;
}

export const EFFECT_PRESETS: EffectPresetDef[] = [
  { id: 'none', label: '无效果', hint: '恢复基础参数，不改变片段时长与位置' },
  { id: 'fadeIn', label: '淡入', hint: '从透明渐显到当前不透明度' },
  { id: 'fadeOut', label: '淡出', hint: '在片段末尾渐隐到透明' },
  { id: 'fadeInOut', label: '淡入淡出', hint: '两端渐显/渐隐，中间保持' },
  { id: 'popIn', label: '弹入', hint: '从略小、透明弹到正常大小' },
  { id: 'pushIn', label: '推近', hint: '从略大回落到正常比例' },
  { id: 'slideUp', label: '上滑', hint: '从下方轻微滑入到位' },
  { id: 'darken', label: '压暗', hint: '整体降低不透明度，不做动画' },
  { id: 'blur', label: '模糊', hint: '按强度柔化画面，适合做景深/过渡' },
  { id: 'grayscale', label: '去色', hint: '按强度去除色彩，保留明暗' },
  { id: 'sepia', label: '暖褐', hint: '按强度叠加旧胶片暖褐色调' },
];

export const DEFAULT_TRANSFORM: ClipTransform = { scale: 1, x: 0, y: 0, rotation: 0 };

export type MirrorAxis = 'x' | 'y';

export function mirrorKey(axis: MirrorAxis): 'flipX' | 'flipY' {
  return axis === 'x' ? 'flipX' : 'flipY';
}

/** 只取镜像开关；旧工程没有这两个字段时返回空对象。 */
export function mirrorFlags(transform: ClipTransform | undefined): Pick<ClipTransform, 'flipX' | 'flipY'> {
  const flags: Pick<ClipTransform, 'flipX' | 'flipY'> = {};
  if (transform?.flipX) flags.flipX = true;
  if (transform?.flipY) flags.flipY = true;
  return flags;
}

/** 保留缩放/位置/旋转，只改水平或垂直镜像开关。 */
export function setMirror(transform: ClipTransform | undefined, axis: MirrorAxis, on: boolean): ClipTransform {
  const next: ClipTransform = { ...DEFAULT_TRANSFORM, ...(transform || {}) };
  if (axis === 'x') next.flipX = on;
  else next.flipY = on;
  return next;
}

function effectKeyframes(clip: Clip, preset: EffectPreset, strength: number, makeId: () => string): Keyframe[] {
  const k = Math.max(0, Math.min(1, strength / 100));
  if (
    k <= 0 ||
    preset === 'none' ||
    preset === 'darken' ||
    preset === 'blur' ||
    preset === 'grayscale' ||
    preset === 'sepia' ||
    clip.duration < 2
  )
    return [];
  const start = clip.start;
  const end = clip.start + clip.duration - 1;
  const span = Math.max(1, Math.min(clip.duration - 1, Math.round(8 + 24 * k)));
  const mid = Math.min(end, start + span);
  const frames: Keyframe[] = [];
  const push = (frame: number, patch: Omit<Keyframe, 'id' | 'frame' | 'easing'>) => {
    frames.push({ id: makeId(), frame, easing: 'easeOut', ...patch });
  };
  if (preset === 'fadeIn') {
    push(start, { opacity: 0 });
    push(mid, { opacity: 1 });
  } else if (preset === 'fadeOut') {
    const from = Math.max(start, end - span);
    push(from, { opacity: 1 });
    push(end, { opacity: 0 });
  } else if (preset === 'fadeInOut') {
    const out = Math.max(start + 1, end - span);
    push(start, { opacity: 0 });
    push(mid, { opacity: 1 });
    if (out > mid) push(out, { opacity: 1 });
    push(end, { opacity: 0 });
  } else if (preset === 'popIn') {
    push(start, { opacity: 0.15, scale: 1 - 0.25 * k });
    push(mid, { opacity: 1, scale: 1 });
  } else if (preset === 'pushIn') {
    push(start, { scale: 1 + 0.15 * k });
    push(mid, { scale: 1 });
  } else if (preset === 'slideUp') {
    push(start, { y: 18 * k });
    push(mid, { y: 0 });
  }
  return frames;
}

/** 返回需要写回片段的效果字段；不改时长、start、in/out 或音频。 */
export function buildEffectPatch(
  clip: Clip,
  preset: EffectPreset,
  strength: number,
  makeId: () => string,
): Partial<Clip> {
  const k = Math.max(0, Math.min(1, strength / 100));
  const previous = new Set(clip.effectKeyframeIds || []);
  const kept = (clip.keyframes || []).filter((item) => !previous.has(item.id));
  const generated = effectKeyframes(clip, preset, strength, makeId);
  const opacity = preset === 'darken' ? Math.max(0.05, 1 - 0.6 * k) : 1;
  const base: Partial<Clip> = {
    opacity,
    // 预设只重置缩放/位置/旋转；镜像独立开关，切换或重置预设都不改变它。
    transform: { ...DEFAULT_TRANSFORM, ...mirrorFlags(clip.transform) },
    effectPreset: preset === 'none' ? undefined : preset,
    effectStrength: preset === 'none' ? 0 : Math.round(strength),
    effectKeyframeIds: generated.map((item) => item.id),
    keyframes: [...kept, ...generated].sort((a, b) => a.frame - b.frame),
  };
  return base;
}

export function resetEffectPatch(clip: Clip): Partial<Clip> {
  const previous = new Set(clip.effectKeyframeIds || []);
  return {
    opacity: 1,
    transform: { ...DEFAULT_TRANSFORM, ...mirrorFlags(clip.transform) },
    effectPreset: undefined,
    effectStrength: 0,
    effectKeyframeIds: undefined,
    keyframes: (clip.keyframes || []).filter((item) => !previous.has(item.id)),
  };
}
