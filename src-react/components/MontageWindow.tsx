import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  centroid,
  MONTAGE_PRESETS,
  type MontagePresetId,
  makeLine,
  type Point,
  pointInPolygon,
  polygonPoints,
  presetLines,
  rebuildRegions,
  snapToBorder,
  splitRect,
} from '../lib/montage';
import * as eventsApi from '../platform/events';
import * as toolsApi from '../platform/tools';
import type {
  Montage,
  MontageLine,
  MontageMode,
  MontagePip,
  MontageRegion,
  MontageWindowClip,
  MontageWindowPayload,
} from '../types';

type Drag =
  | { kind: 'new'; line: MontageLine; start: Point }
  | { kind: 'endpoint'; lineId: string; end: 1 | 2 }
  | { kind: 'line'; lineId: string; start: Point; original: MontageLine }
  | null;

const EMPTY_PIP: MontagePip = {
  clipId: null,
  x: 0.68,
  y: 0.66,
  w: 0.28,
  h: 0.28,
  radius: 8,
  border: true,
  shadow: true,
};

export default function MontageWindow() {
  const [payload, setPayload] = useState<MontageWindowPayload | null>(null);
  const [mode, setMode] = useState<MontageMode>('split');
  const [lines, setLines] = useState<MontageLine[]>([]);
  const [regions, setRegions] = useState<MontageRegion[]>([]);
  const [baseClipId, setBaseClipId] = useState<string | null>(null);
  const [pip, setPip] = useState<MontagePip>(EMPTY_PIP);
  const [selectedRegion, setSelectedRegion] = useState(0);
  const [selectedLine, setSelectedLine] = useState<string | null>(null);
  const [tool, setTool] = useState<'select' | 'line'>('select');
  const [legacy, setLegacy] = useState(false);
  const [drag, setDrag] = useState<Drag>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<Drag>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRef = useRef<Map<string, HTMLImageElement | HTMLVideoElement>>(new Map());

  useEffect(() => {
    if (!payload) return;
    const map = mediaRef.current;
    map.clear();
    const frame = payload.frame || 0;
    const fps = payload.fpsValue || 24;
    for (const clip of payload.clips) {
      if (!clip.url) continue;
      if (clip.type === 'video') {
        const video = document.createElement('video');
        video.src = clip.url;
        video.muted = true;
        video.preload = 'auto';
        video.playsInline = true;
        const seek = () => {
          const local = (clip.inFrame || 0) + Math.max(0, frame - clip.start);
          try {
            video.currentTime = local / fps;
          } catch {}
        };
        video.addEventListener('loadedmetadata', seek, { once: true });
        video.load();
        map.set(clip.id, video);
      } else {
        const image = new Image();
        image.src = clip.url;
        map.set(clip.id, image);
      }
    }
    return () => {
      for (const item of map.values()) {
        if (item instanceof HTMLVideoElement) {
          item.pause();
          item.removeAttribute('src');
          item.load();
        }
      }
      map.clear();
    };
  }, [payload]);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const canvas = previewCanvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || !payload) {
        raf = requestAnimationFrame(draw);
        return;
      }
      const W = canvas.width,
        H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#101216';
      ctx.fillRect(0, 0, W, H);
      const drawClip = (clipId: string | null | undefined, box: { x: number; y: number; w: number; h: number }) => {
        const clip = clipId ? clipById.get(clipId) : null;
        const media = clip ? mediaRef.current.get(clip.id) : null;
        if (!media) return;
        const iw = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
        const ih = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
        if (!iw || !ih) return;
        const scale = Math.min(box.w / iw, box.h / ih);
        const dw = iw * scale,
          dh = ih * scale;
        try {
          ctx.drawImage(media, box.x + (box.w - dw) / 2, box.y + (box.h - dh) / 2, dw, dh);
        } catch {}
      };
      const full = { x: 0, y: 0, w: W, h: H };
      if (mode === 'single') {
        drawClip(baseClipId, full);
      } else if (mode === 'pip') {
        drawClip(baseClipId, full);
        const box = { x: pip.x * W, y: pip.y * H, w: pip.w * W, h: pip.h * H };
        ctx.save();
        const radius = Math.max(0, (pip.radius || 0) * (W / 960));
        ctx.beginPath();
        ctx.moveTo(box.x + radius, box.y);
        ctx.arcTo(box.x + box.w, box.y, box.x + box.w, box.y + box.h, radius);
        ctx.arcTo(box.x + box.w, box.y + box.h, box.x, box.y + box.h, radius);
        ctx.arcTo(box.x, box.y + box.h, box.x, box.y, radius);
        ctx.arcTo(box.x, box.y, box.x + box.w, box.y, radius);
        ctx.closePath();
        ctx.clip();
        drawClip(pip.clipId, box);
        ctx.restore();
        if (pip.border !== false) {
          ctx.strokeStyle = 'rgba(255,255,255,.85)';
          ctx.lineWidth = 3;
          ctx.strokeRect(box.x, box.y, box.w, box.h);
        }
      } else {
        const polys = splitRect(lines);
        regions.forEach((region) => {
          const poly = polys.find((points) => pointInPolygon(region.anchor, points));
          if (!poly || poly.length < 3) return;
          ctx.save();
          ctx.beginPath();
          poly.forEach((point, index) => {
            const x = point.x * W,
              y = point.y * H;
            if (index === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.closePath();
          ctx.clip();
          drawClip(region.clipId, full);
          ctx.restore();
        });
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.lineWidth = 2;
        for (const line of lines) {
          ctx.beginPath();
          ctx.moveTo(line.x1 * W, line.y1 * H);
          ctx.lineTo(line.x2 * W, line.y2 * H);
          ctx.stroke();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [mode, lines, regions, pip, baseClipId, payload]);

  const initFrom = useCallback((data: MontageWindowPayload) => {
    setPayload(data);
    document.title = `多画面构图 · ${data.projectName}`;
    const ids = data.clips.map((clip) => clip.id);
    const montage = data.montage;
    if (montage?.mode) {
      setMode(montage.mode);
      setLines(montage.lines || []);
      setRegions(montage.regions || []);
      setBaseClipId(montage.baseClipId || ids[0] || null);
      setPip(montage.pip || { ...EMPTY_PIP, clipId: ids[1] || null });
      setLegacy(false);
      return;
    }
    setMode('split');
    const nextLines = presetLines('threeSlash');
    const built = rebuildRegions(nextLines, [], ids);
    const legacySlots = montage?.slots || [];
    const mapped = built.regions.map((region, index) => ({
      ...region,
      clipId: legacySlots[index] || region.clipId || ids[index] || null,
    }));
    setLines(nextLines);
    setRegions(mapped);
    setBaseClipId(ids[0] || null);
    setPip({ ...EMPTY_PIP, clipId: ids[1] || null });
    setLegacy(!!montage);
  }, []);

  useEffect(() => {
    const off = eventsApi.on('p1:montage-payload', (data) => initFrom(data as MontageWindowPayload));
    return () => {
      off?.();
    };
  }, [initFrom]);

  const polygons = useMemo(() => splitRect(lines), [lines]);
  const regionForPolygon = (index: number) =>
    regions.find((region) => polygons[index] && pointInPolygon(region.anchor, polygons[index])) || regions[index];
  const clipById = useMemo(() => new Map((payload?.clips || []).map((clip) => [clip.id, clip])), [payload]);
  const regionClip = (region: MontageRegion | undefined) => (region?.clipId ? clipById.get(region.clipId) : undefined);
  const pointsFor = (poly: Point[]) => polygonPoints(poly, 100, 100);

  const applyLines = (next: MontageLine[]) => {
    setLines(next);
    const ids = (payload?.clips || []).map((clip) => clip.id);
    const built = rebuildRegions(next, regions, ids);
    setRegions(built.regions);
    setSelectedRegion((current) => Math.min(current, Math.max(0, built.regions.length - 1)));
  };

  const addPreset = (id: MontagePresetId) => {
    setMode('split');
    const next = presetLines(id);
    setLines(next);
    const ids = (payload?.clips || []).map((clip) => clip.id);
    const built = rebuildRegions(next, [], ids);
    setRegions(
      built.regions.map((region, index) => ({
        ...region,
        clipId: id === 'radial' ? ids[index % Math.max(1, ids.length)] : ids[index] || region.clipId,
      })),
    );
    setSelectedLine(null);
    setSelectedRegion(0);
    setLegacy(false);
  };

  const pointFromEvent = (event: React.PointerEvent): Point => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    };
  };

  const beginDrag = (event: React.PointerEvent) => {
    const target = event.target as Element;
    const point = pointFromEvent(event);
    const endpointOwner = target.closest('[data-endpoint]');
    if (endpointOwner && selectedLine) {
      const end = Number(endpointOwner.getAttribute('data-endpoint')) === 1 ? 1 : 2;
      const next: Drag = { kind: 'endpoint', lineId: selectedLine, end };
      dragRef.current = next;
      setDrag(next);
      return;
    }
    const lineOwner = target.closest('[data-line]');
    if (lineOwner) {
      const lineId = lineOwner.getAttribute('data-line') || '';
      const original = lines.find((line) => line.id === lineId);
      if (original) {
        setSelectedLine(lineId);
        const next: Drag = { kind: 'line', lineId, start: point, original };
        dragRef.current = next;
        setDrag(next);
        return;
      }
    }
    if (tool === 'line') {
      const draft = makeLine(point.x, point.y, point.x, point.y);
      const next: Drag = { kind: 'new', line: draft, start: point };
      dragRef.current = next;
      setDrag(next);
      return;
    }
    const regionEl = target.closest('[data-region]');
    if (regionEl) setSelectedRegion(Number(regionEl.getAttribute('data-region')) || 0);
  };

  const moveDrag = (event: React.PointerEvent) => {
    const current = dragRef.current;
    if (!current) return;
    const point = pointFromEvent(event);
    if (current.kind === 'new') {
      current.line = { ...current.line, x2: point.x, y2: point.y };
      setLines((items) => [...items.filter((line) => line.id !== current.line.id), current.line]);
      return;
    }
    if (current.kind === 'endpoint') {
      setLines((items) =>
        items.map((line) => {
          if (line.id !== current.lineId) return line;
          return current.end === 1 ? { ...line, x1: point.x, y1: point.y } : { ...line, x2: point.x, y2: point.y };
        }),
      );
      return;
    }
    const dx = point.x - current.start.x;
    const dy = point.y - current.start.y;
    setLines((items) =>
      items.map((line) => {
        if (line.id !== current.lineId) return line;
        const original = current.original;
        return {
          ...line,
          x1: Math.max(0, Math.min(1, original.x1 + dx)),
          y1: Math.max(0, Math.min(1, original.y1 + dy)),
          x2: Math.max(0, Math.min(1, original.x2 + dx)),
          y2: Math.max(0, Math.min(1, original.y2 + dy)),
        };
      }),
    );
  };

  const endDrag = () => {
    const current = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!current) return;
    if (current.kind === 'new') {
      const a = snapToBorder({ x: current.line.x1, y: current.line.y1 });
      const b = snapToBorder({ x: current.line.x2, y: current.line.y2 });
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      setLines((items) => items.filter((line) => line.id !== current.line.id));
      if (length > 0.05) {
        const line = makeLine(a.x, a.y, b.x, b.y);
        applyLines([...lines.filter((item) => item.id !== current.line.id), line].slice(0, 4));
        setSelectedLine(line.id);
        setTool('select');
      }
      return;
    }
    if (current.kind === 'endpoint') {
      setLines((items) =>
        items.map((line) => {
          if (line.id !== current.lineId) return line;
          const a = snapToBorder({ x: line.x1, y: line.y1 });
          const b = snapToBorder({ x: line.x2, y: line.y2 });
          return { ...line, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
        }),
      );
    }
    const next = lines.map((line) => {
      const a = snapToBorder({ x: line.x1, y: line.y1 });
      const b = snapToBorder({ x: line.x2, y: line.y2 });
      return { ...line, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    });
    applyLines(next);
  };

  const selectedClip = selectedRegion >= 0 ? regionClip(regions[selectedRegion]) : undefined;
  const updateMode = (next: MontageMode) => {
    setMode(next);
    if (next === 'split' && lines.length === 0) addPreset('threeSlash');
    if (next === 'single' && !baseClipId) setBaseClipId(payload?.clips[0]?.id || null);
  };

  const apply = () => {
    const montage: Montage =
      mode === 'split'
        ? { mode, lines, regions, baseClipId: null }
        : mode === 'pip'
          ? { mode, baseClipId, pip, lines: [], regions: [] }
          : { mode, baseClipId, lines: [], regions: [] };
    toolsApi.applyMontageWindow(montage);
  };

  const dragPip = (event: React.PointerEvent, resizing = false) => {
    event.stopPropagation();
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const original = { ...pip };
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;
      if (resizing) {
        setPip({
          ...original,
          w: Math.max(0.08, Math.min(1 - original.x, original.w + dx)),
          h: Math.max(0.08, Math.min(1 - original.y, original.h + dy)),
        });
      } else {
        setPip({
          ...original,
          x: Math.max(0, Math.min(1 - original.w, original.x + dx)),
          y: Math.max(0, Math.min(1 - original.h, original.y + dy)),
        });
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  if (!payload)
    return (
      <div className="montage-window-root">
        <div className="montage-loading">正在读取工程…</div>
      </div>
    );

  return (
    <div className="montage-window-root">
      <header className="montage-head">
        <div>
          <b>多画面构图</b>
          <span className="muted small">
            {payload.projectName} · {payload.width}×{payload.height} · {payload.fps} fps
          </span>
        </div>
        <div className="montage-head-actions">
          <button className="mini-btn" onClick={() => toolsApi.cancelMontageWindow()}>
            取消
          </button>
          <button className="mini-btn" onClick={apply}>
            应用构图
          </button>
        </div>
      </header>
      <div className="montage-body">
        <aside className="montage-left">
          <div className="montage-section-title">模式</div>
          <div className="montage-modes">
            {(['single', 'split', 'pip'] as MontageMode[]).map((item) => (
              <button
                key={item}
                className={`mini-btn${mode === item ? ' active' : ''}`}
                onClick={() => updateMode(item)}
              >
                {item === 'single' ? '单画面' : item === 'split' ? '自由分割' : '画中画'}
              </button>
            ))}
          </div>
          <div className="montage-note">左右/上下属于自由分割的快捷预设；画中画为独立模式。</div>

          {mode === 'split' && (
            <>
              <div className="montage-section-title">预设</div>
              <div className="montage-presets">
                {MONTAGE_PRESETS.map((preset) => (
                  <button key={preset.id} className="mini-btn" onClick={() => addPreset(preset.id)}>
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="montage-section-title">直线</div>
              <div className="montage-line-actions">
                <button
                  className={`mini-btn${tool === 'line' ? ' active' : ''}`}
                  onClick={() => setTool(tool === 'line' ? 'select' : 'line')}
                >
                  {tool === 'line' ? '在画面拖出直线…' : '添加直线'}
                </button>
                <button
                  className="mini-btn"
                  disabled={!selectedLine}
                  onClick={() => {
                    if (!selectedLine) return;
                    setSelectedLine(null);
                    applyLines(lines.filter((line) => line.id !== selectedLine));
                  }}
                >
                  删除线
                </button>
              </div>
              <div className="montage-note">端点自动落在画面边框；最多 4 条线。拖动线身平移，拖端点改方向。</div>
              <div className="montage-region-list">
                {regions.map((region, index) => (
                  <button
                    key={region.id}
                    className={`montage-region-row${selectedRegion === index ? ' active' : ''}`}
                    onClick={() => setSelectedRegion(index)}
                  >
                    <span>区域 {index + 1}</span>
                    <span>{regionClip(region)?.name || '未绑定'}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {mode === 'single' && (
            <label className="montage-field">
              画面片段
              <select value={baseClipId || ''} onChange={(event) => setBaseClipId(event.target.value || null)}>
                <option value="">留空</option>
                {payload.clips.map((clip) => (
                  <option key={clip.id} value={clip.id}>
                    {clip.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {mode === 'pip' && (
            <>
              <label className="montage-field">
                底图片段
                <select value={baseClipId || ''} onChange={(event) => setBaseClipId(event.target.value || null)}>
                  <option value="">留空</option>
                  {payload.clips.map((clip) => (
                    <option key={clip.id} value={clip.id}>
                      {clip.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="montage-field">
                小窗片段
                <select
                  value={pip.clipId || ''}
                  onChange={(event) => setPip({ ...pip, clipId: event.target.value || null })}
                >
                  <option value="">留空</option>
                  {payload.clips.map((clip) => (
                    <option key={clip.id} value={clip.id}>
                      {clip.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="montage-field inline">
                圆角
                <input
                  type="number"
                  min={0}
                  max={64}
                  value={pip.radius || 0}
                  onChange={(event) =>
                    setPip({ ...pip, radius: Math.max(0, Math.min(64, Number(event.target.value) || 0)) })
                  }
                />
              </label>
              <label className="montage-check">
                <input
                  type="checkbox"
                  checked={pip.border !== false}
                  onChange={(event) => setPip({ ...pip, border: event.target.checked })}
                />{' '}
                细边框
              </label>
              <label className="montage-check">
                <input
                  type="checkbox"
                  checked={pip.shadow !== false}
                  onChange={(event) => setPip({ ...pip, shadow: event.target.checked })}
                />{' '}
                投影
              </label>
            </>
          )}
        </aside>

        <main className="montage-stage">
          {legacy && <div className="montage-legacy">这是旧版预设布局；应用后将替换为新的自由分割/画中画构图。</div>}
          <div className="montage-canvas-wrap">
            <div className="montage-preview" aria-hidden="true">
              <canvas ref={previewCanvasRef} width={960} height={540} className="montage-preview-canvas" />
            </div>
            <svg
              ref={svgRef}
              className={`montage-canvas${tool === 'line' ? ' drawing' : ''}`}
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              onPointerDown={beginDrag}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerLeave={endDrag}
            >
              {mode === 'split' &&
                regions.map((region, index) => {
                  const clip = regionClip(regionForPolygon(index));
                  return (
                    <polygon
                      key={`hit-${region.id}`}
                      data-region={index}
                      points={polygons[index] ? pointsFor(polygons[index]) : ''}
                      fill={selectedRegion === index ? 'rgba(240,194,125,.08)' : 'transparent'}
                      stroke="transparent"
                    />
                  );
                })}
              {mode === 'split' &&
                regions.map((region, index) => {
                  const clip = regionClip(regionForPolygon(index));
                  return (
                    <polygon
                      key={`outline-${region.id}`}
                      points={polygons[index] ? pointsFor(polygons[index]) : ''}
                      fill="transparent"
                      stroke={selectedRegion === index ? 'rgba(240,194,125,.9)' : 'rgba(255,255,255,.28)'}
                      strokeWidth="0.35"
                      style={{ pointerEvents: 'none' }}
                    />
                  );
                })}
              {mode === 'split' &&
                lines.map((line) => (
                  <g key={line.id}>
                    <line
                      data-line={line.id}
                      x1={line.x1 * 100}
                      y1={line.y1 * 100}
                      x2={line.x2 * 100}
                      y2={line.y2 * 100}
                      stroke={selectedLine === line.id ? '#ffcf6e' : 'rgba(255,255,255,.85)'}
                      strokeWidth="0.45"
                      style={{ cursor: 'move' }}
                    />
                    {selectedLine === line.id && (
                      <>
                        <circle
                          data-endpoint="1"
                          cx={line.x1 * 100}
                          cy={line.y1 * 100}
                          r="1.5"
                          fill="#ffcf6e"
                          style={{ cursor: 'crosshair' }}
                        />
                        <circle
                          data-endpoint="2"
                          cx={line.x2 * 100}
                          cy={line.y2 * 100}
                          r="1.5"
                          fill="#ffcf6e"
                          style={{ cursor: 'crosshair' }}
                        />
                      </>
                    )}
                  </g>
                ))}
            </svg>
            {mode === 'pip' && (
              <div
                className="montage-pip"
                style={{
                  left: `${pip.x * 100}%`,
                  top: `${pip.y * 100}%`,
                  width: `${pip.w * 100}%`,
                  height: `${pip.h * 100}%`,
                  borderRadius: `${pip.radius || 0}px`,
                  border: pip.border !== false ? '2px solid rgba(255,255,255,.85)' : 'none',
                  boxShadow: pip.shadow !== false ? '0 8px 28px rgba(0,0,0,.55)' : 'none',
                }}
                onPointerDown={(event) => dragPip(event)}
              >
                <i className="montage-pip-resize" onPointerDown={(event) => dragPip(event, true)} />
              </div>
            )}
          </div>
          <div className="montage-hint">
            预览为当前帧低清实时合成；拖动分割线/小窗会即时更新，应用后主界面和导出按真实画面渲染。
          </div>
        </main>

        <aside className="montage-right">
          <div className="montage-section-title">绑定</div>
          {mode === 'split' ? (
            <>
              <label className="montage-field">
                区域 {selectedRegion + 1}
                <select
                  value={regions[selectedRegion]?.clipId || ''}
                  onChange={(event) => {
                    const value = event.target.value || null;
                    setRegions((items) =>
                      items.map((item, index) => (index === selectedRegion ? { ...item, clipId: value } : item)),
                    );
                  }}
                >
                  <option value="">未绑定</option>
                  {payload.clips.map((clip) => (
                    <option key={clip.id} value={clip.id}>
                      {clip.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="montage-region-info">
                锚点{' '}
                {regions[selectedRegion]
                  ? `${Math.round(regions[selectedRegion].anchor.x * 100)}%, ${Math.round(regions[selectedRegion].anchor.y * 100)}%`
                  : '—'}
              </div>
              {selectedClip && (
                <div className="montage-clip-info">
                  {selectedClip.name} · {selectedClip.duration} 帧
                </div>
              )}
            </>
          ) : mode === 'pip' ? (
            <div className="montage-region-info">底图 + 小窗；小窗可拖动右下角缩放，位置会随工程保存。</div>
          ) : (
            <div className="montage-region-info">单画面直接输出所选片段。</div>
          )}
          <div className="montage-section-title">画面列表</div>
          <div className="montage-clip-list">
            {payload.clips.map((clip: MontageWindowClip) => (
              <div key={clip.id} className="montage-clip-item">
                <span>{clip.name}</span>
                <small>
                  {clip.type === 'video' ? '视频' : clip.type === 'sequence' ? '嵌套' : '图片'} · {clip.duration}f
                </small>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
