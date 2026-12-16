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
  | 'segmentNext'
  | 'viewport1'
  | 'viewport2'
  | 'viewport4';

export type ShortcutScope = 'playback' | 'view' | 'edit' | 'segment';

export const SHORTCUT_SCOPES: { id: ShortcutScope; label: string; desc: string }[] = [
  { id: 'playback', label: '播放控制', desc: '任何时候可用，输入框里不触发。' },
  { id: 'view', label: '视图切换', desc: '编辑 / 审片 / 沉浸下可用；输入框、输入法组合中不触发。' },
  { id: 'edit', label: '剪辑操作', desc: '需要时间线有选中片段时生效。' },
  { id: 'segment', label: '串播跳段', desc: '仅在「串播」开启时生效。' },
];

export interface ShortcutDefinition {
  id: ShortcutAction;
  label: string;
  defaultKey: string;
  hint: string;
  scope: ShortcutScope;
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  { id: 'playPause', label: '播放 / 暂停', defaultKey: 'Space', hint: 'K 也可暂停', scope: 'playback' },
  { id: 'framePrev', label: '上一帧', defaultKey: 'ArrowLeft', hint: '长按连续步进', scope: 'playback' },
  { id: 'frameNext', label: '下一帧', defaultKey: 'ArrowRight', hint: '长按连续步进', scope: 'playback' },
  { id: 'secondPrev', label: '后退 1 秒', defaultKey: 'Shift+ArrowLeft', hint: '步长可在设置调整', scope: 'playback' },
  { id: 'secondNext', label: '前进 1 秒', defaultKey: 'Shift+ArrowRight', hint: '步长可在设置调整', scope: 'playback' },
  { id: 'jumpStart', label: '跳到序列头', defaultKey: 'Home', hint: '配合 End 到序列尾', scope: 'playback' },
  { id: 'jumpEnd', label: '跳到序列尾', defaultKey: 'End', hint: '', scope: 'playback' },
  { id: 'reverse', label: '倒放 / 倒放加速', defaultKey: 'J', hint: '图片序列完整支持；视频逐帧降级', scope: 'playback' },
  { id: 'forward', label: '正放 / 正放加速', defaultKey: 'L', hint: '连续按可 1× / 2× / 4×', scope: 'playback' },
  { id: 'pause', label: '暂停', defaultKey: 'K', hint: 'J/K/L 中的 K', scope: 'playback' },
  { id: 'mute', label: '静音切换', defaultKey: 'M', hint: '与音量滑杆联动', scope: 'playback' },
  { id: 'keyframe', label: 'K 关键帧', defaultKey: 'S', hint: '按设置中的 K 帧属性写入', scope: 'edit' },
  { id: 'split', label: '分割片段', defaultKey: 'B', hint: '单键 B；Ctrl+B 也可用', scope: 'edit' },
  { id: 'deleteClip', label: '删除片段', defaultKey: 'Delete', hint: '', scope: 'edit' },
  { id: 'segmentPrev', label: '上一段（串播）', defaultKey: 'Alt+ArrowLeft', hint: '跳到上一段的起点', scope: 'segment' },
  { id: 'segmentNext', label: '下一段（串播）', defaultKey: 'Alt+ArrowRight', hint: '跳到下一段的起点', scope: 'segment' },
  // 视口快捷键放在定义末尾：旧用户若把 1/2/4 绑给已有动作，按键解析仍优先保留旧绑定（设置页会提示冲突）。
  { id: 'viewport1', label: '单视口', defaultKey: '1', hint: '一个画面（编辑 / 审片 / 沉浸可用）', scope: 'view' },
  { id: 'viewport2', label: '双视口', defaultKey: '2', hint: '左右两个画面', scope: 'view' },
  { id: 'viewport4', label: '四视口', defaultKey: '4', hint: '2×2 四个画面', scope: 'view' },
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

/** 按作用域分组，供设置页归类展示。 */
export function shortcutsByScope(): Record<ShortcutScope, ShortcutDefinition[]> {
  const grouped: Record<ShortcutScope, ShortcutDefinition[]> = { playback: [], view: [], edit: [], segment: [] };
  for (const definition of SHORTCUT_DEFINITIONS) grouped[definition.scope].push(definition);
  return grouped;
}
