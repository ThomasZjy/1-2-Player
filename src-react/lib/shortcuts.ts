export type ShortcutAction =
  | 'playPause'
  | 'framePrev'
  | 'frameNext'
  | 'secondPrev'
  | 'secondNext'
  | 'jumpStart'
  | 'jumpEnd'
  | 'reverse'
  | 'forward'
  | 'pause'
  | 'mute'
  | 'keyframe'
  | 'split'
  | 'deleteClip'
  | 'segmentPrev'
  | 'segmentNext';

export interface ShortcutDefinition {
  id: ShortcutAction;
  label: string;
  defaultKey: string;
  hint: string;
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  { id: 'playPause', label: '播放 / 暂停', defaultKey: 'Space', hint: 'K 也可暂停' },
  { id: 'framePrev', label: '上一帧', defaultKey: 'ArrowLeft', hint: '长按连续步进' },
  { id: 'frameNext', label: '下一帧', defaultKey: 'ArrowRight', hint: '长按连续步进' },
  { id: 'secondPrev', label: '后退 1 秒', defaultKey: 'Shift+ArrowLeft', hint: '步长可在设置调整' },
  { id: 'secondNext', label: '前进 1 秒', defaultKey: 'Shift+ArrowRight', hint: '步长可在设置调整' },
  { id: 'jumpStart', label: '跳到序列头', defaultKey: 'Home', hint: '配合 End 到序列尾' },
  { id: 'jumpEnd', label: '跳到序列尾', defaultKey: 'End', hint: '' },
  { id: 'reverse', label: '倒放 / 倒放加速', defaultKey: 'J', hint: '图片序列完整支持；视频逐帧降级' },
  { id: 'forward', label: '正放 / 正放加速', defaultKey: 'L', hint: '连续按可 1× / 2× / 4×' },
  { id: 'pause', label: '暂停', defaultKey: 'K', hint: 'J/K/L 中的 K' },
  { id: 'mute', label: '静音切换', defaultKey: 'M', hint: '与音量滑杆联动' },
  { id: 'keyframe', label: 'K 关键帧', defaultKey: 'S', hint: '按设置中的 K 帧属性写入' },
  { id: 'split', label: '分割片段', defaultKey: 'Ctrl+B', hint: '原 S 改为 K 帧' },
  { id: 'deleteClip', label: '删除片段', defaultKey: 'Delete', hint: '' },
  { id: 'segmentPrev', label: '上一段（串播）', defaultKey: 'Alt+ArrowLeft', hint: '跳到上一段的起点' },
  { id: 'segmentNext', label: '下一段（串播）', defaultKey: 'Alt+ArrowRight', hint: '跳到下一段的起点' },
];

export const DEFAULT_SHORTCUTS: Record<ShortcutAction, string> = SHORTCUT_DEFINITIONS.reduce(
  (map, item) => ({ ...map, [item.id]: item.defaultKey }),
  {} as Record<ShortcutAction, string>,
);

export function normalizeCombo(event: KeyboardEvent): string | null {
  const key = event.key;
  if (!key || ['Control', 'Shift', 'Alt', 'Meta', 'CapsLock', 'Dead'].includes(key)) return null;
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  let name = key;
  if (key === ' ') name = 'Space';
  else if (key.length === 1) name = key.toUpperCase();
  parts.push(name);
  return parts.join('+');
}

export function comboLabel(combo: string): string {
  if (!combo) return '未设置';
  return combo
    .replace(/ArrowLeft/g, '←')
    .replace(/ArrowRight/g, '→')
    .replace(/ArrowUp/g, '↑')
    .replace(/ArrowDown/g, '↓')
    .replace(/Space/g, '空格')
    .replace(/\+/g, ' + ');
}

export function isEditableTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  const tag = element.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (element as HTMLInputElement).type;
    return !['checkbox', 'radio', 'range', 'button'].includes(type);
  }
  return element.isContentEditable;
}


/** 找出与 combo 冲突的其他动作（用于设置页冲突检测）。 */
export function findShortcutConflict(
  shortcuts: Partial<Record<ShortcutAction, string>>,
  actionId: ShortcutAction,
  combo: string,
): ShortcutAction | null {
  const target = combo.trim().toLowerCase();
  if (!target) return null;
  for (const definition of SHORTCUT_DEFINITIONS) {
    if (definition.id === actionId) continue;
    if ((shortcuts[definition.id] || '').trim().toLowerCase() === target) return definition.id;
  }
  return null;
}

/** 列出当前所有重复绑定（旧配置可能已有冲突）。 */
export function listShortcutConflicts(shortcuts: Partial<Record<ShortcutAction, string>>): { combo: string; actions: ShortcutAction[] }[] {
  const map = new Map<string, ShortcutAction[]>();
  for (const definition of SHORTCUT_DEFINITIONS) {
    const combo = (shortcuts[definition.id] || '').trim();
    if (!combo) continue;
    const key = combo.toLowerCase();
    map.set(key, [...(map.get(key) || []), definition.id]);
  }
  return [...map.entries()]
    .filter(([, actions]) => actions.length > 1)
    .map(([combo, actions]) => ({ combo, actions }));
}
