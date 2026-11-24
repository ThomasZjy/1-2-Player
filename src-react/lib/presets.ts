import { useEffect, useMemo, useRef } from 'react';
import type { AppSettings } from '../types';

/**
 * 界面预设（方案 4）。
 *
 * 硬约束：
 * 1. 预设只改「配置值」，任何组件里都不允许按 preset 写分支；
 * 2. 冲突逻辑用互斥枚举（如 timelineHeight: 'auto' | 'manual'），不要用多个 boolean；
 * 3. 预设只提供默认值，用户在设置里单独改过的项仍然以用户设置为准（本文件只负责解析与默认值）。
 */
export type PresetId = 'basic' | 'standard' | 'pro' | 'custom';

export interface PresetSurface {
  /** always=时间线常显；auto=没有素材时收起。 */
  timeline: 'always' | 'auto';
  inspector: boolean;
  viewports: 1 | 2 | 4;
  paintPalette: 'docked' | 'floating';
}

export interface PresetValues {
  /** 互斥枚举：时间线高度是自动跟随还是手动拖拽后固定。 */
  timelineHeight: 'auto' | 'manual';
  trackHeight: number;
  proxyPolicy: 'auto' | 'all' | 'off';
  defaultHold: number;
  exportPipeline: 'auto' | 'webcodecs' | 'jpeg';
}

export interface UiPreset {
  id: PresetId;
  name: string;
  desc: string;
  surface: PresetSurface;
  values: PresetValues;
}

export const PRESETS: Record<Exclude<PresetId, 'custom'>, UiPreset> = {
  basic: {
    id: 'basic',
    name: '入门',
    desc: '面板收起、吸附关闭、删除有二次确认，适合第一次上手。',
    surface: { timeline: 'auto', inspector: false, viewports: 1, paintPalette: 'docked' },
    values: { timelineHeight: 'auto', trackHeight: 44, proxyPolicy: 'auto', defaultHold: 1, exportPipeline: 'auto' },
  },
  standard: {
    id: 'standard',
    name: '标准',
    desc: '默认布局：时间线常显、检查器打开、边缘吸附。',
    surface: { timeline: 'always', inspector: true, viewports: 2, paintPalette: 'docked' },
    values: { timelineHeight: 'auto', trackHeight: 56, proxyPolicy: 'auto', defaultHold: 2, exportPipeline: 'auto' },
  },
  pro: {
    id: 'pro',
    name: '专业',
    desc: '四视口、手动时间线高度、全部代理、默认一拍二。',
    surface: { timeline: 'always', inspector: true, viewports: 4, paintPalette: 'floating' },
    values: { timelineHeight: 'manual', trackHeight: 56, proxyPolicy: 'all', defaultHold: 2, exportPipeline: 'auto' },
  },
};

export const PRESET_OPTIONS: { id: PresetId; name: string }[] = [
  { id: 'basic', name: PRESETS.basic.name },
  { id: 'standard', name: PRESETS.standard.name },
  { id: 'pro', name: PRESETS.pro.name },
  { id: 'custom', name: '自定义' },
];

export function isPresetId(value: unknown): value is PresetId {
  return value === 'basic' || value === 'standard' || value === 'pro' || value === 'custom';
}

export function resolvePreset(settings: AppSettings | null): UiPreset {
  const raw = settings?.ui?.preset;
  const id: PresetId = isPresetId(raw) ? raw : 'standard';
  if (id === 'custom') {
    // 「自定义」以标准档为底，用户在设置里单独改过的项生效。
    return { ...PRESETS.standard, id: 'custom', name: '自定义', desc: '以标准档为底，保留你手动改过的项。' };
  }
  return PRESETS[id];
}

/**
 * 预设变化时把「值」灌进各处默认值。
 *
 * 只在预设 id 真正变化时执行（切档），避免每次设置保存都覆盖用户手动调整。
 * custom 档不主动改任何东西。
 */
export function useApplyPreset(
  settings: AppSettings | null,
  apply: (values: PresetValues, surface: PresetSurface, previous?: PresetValues) => void,
) {
  const preset = useMemo(() => resolvePreset(settings), [settings?.ui?.preset]);
  const applied = useRef<PresetId | null>(null);
  const lastValues = useRef<PresetValues | null>(null);
  useEffect(() => {
    if (!settings) return;
    if (preset.id === 'custom') {
      applied.current = preset.id;
      return;
    }
    // 首次载入不覆盖用户手动设置；只有真正「切档」时才应用。
    if (applied.current === null) {
      applied.current = preset.id;
      lastValues.current = preset.values;
      return;
    }
    if (applied.current === preset.id) return;
    applied.current = preset.id;
    const previous = lastValues.current || undefined;
    lastValues.current = preset.values;
    apply(preset.values, preset.surface, previous);
  }, [preset.id, settings?.ui?.preset]);
  return preset;
}
