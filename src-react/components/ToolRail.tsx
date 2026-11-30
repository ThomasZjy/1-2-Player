type ToolId = 'select' | 'crop' | 'view' | 'paint';

interface ToolRailProps {
  active: ToolId;
  canCrop: boolean;
  onSelect: () => void;
  onCrop: () => void;
  onView: () => void;
  onPaint: () => void;
  onFit: () => void;
}

function RailIcon({ name }: { name: ToolId | 'fit' }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (name === 'select') {
    return <svg {...common}><path d="M5 3l14 8-6.2 1.4L10 20 5 3Z" /></svg>;
  }
  if (name === 'crop') {
    return <svg {...common}><path d="M6 2v14a2 2 0 0 0 2 2h14" /><path d="M2 6h14a2 2 0 0 1 2 2v14" /></svg>;
  }
  if (name === 'view') {
    return <svg {...common}><path d="M4 9V4h5" /><path d="M20 15v5h-5" /><path d="M15 4h5v5" /><path d="M9 20H4v-5" /><circle cx="12" cy="12" r="2.2" /></svg>;
  }
  if (name === 'paint') {
    return <svg {...common}><path d="M4 20l4.2-1 10.4-10.4a2.1 2.1 0 0 0-3-3L5.2 16 4 20Z" /><path d="M13.5 7.5l3 3" /></svg>;
  }
  return <svg {...common}><path d="M4 9V4h5" /><path d="M20 9V4h-5" /><path d="M4 15v5h5" /><path d="M20 15v5h-5" /></svg>;
}

export default function ToolRail({ active, canCrop, onSelect, onCrop, onView, onPaint, onFit }: ToolRailProps) {
  const button = (id: ToolId, label: string, handler: () => void, disabled = false) => (
    <button
      type="button"
      className={`tool-rail-btn${active === id ? ' active' : ''}`}
      title={label}
      aria-label={label}
      aria-pressed={active === id}
      onClick={handler}
      disabled={disabled}
    >
      <RailIcon name={id} />
    </button>
  );

  return (
    <nav className="tool-rail" aria-label="工具">
      {button('select', '选择工具', onSelect)}
      {button('crop', canCrop ? '裁剪工具' : '裁剪（当前片段不支持）', onCrop, !canCrop)}
      {button('view', '平移/缩放视图', onView)}
      {button('paint', '画笔标注', onPaint)}
      <span className="tool-rail-sep" />
      <button type="button" className="tool-rail-btn" title="适配并重置视图" aria-label="适配并重置视图" onClick={onFit}>
        <RailIcon name="fit" />
      </button>
    </nav>
  );
}
