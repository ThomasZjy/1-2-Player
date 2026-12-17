import { useEffect, useState } from 'react';
import type { Compositor } from '../lib/compositor';
import { readPerfStats, type PerfSnapshot } from '../lib/perfStats';
import { useEditorStore } from '../store/editorStore';

export default function PerfOverlay({ compositor, onClose }: { compositor: Compositor; onClose?: () => void }) {
  const project = useEditorStore((state) => state.project);
  const playing = useEditorStore((state) => state.playing);
  const [snap, setSnap] = useState<PerfSnapshot>(() => readPerfStats(24));
  const [videos, setVideos] = useState({ total: 0, ready: 0 });
  useEffect(() => {
    const timer = window.setInterval(() => {
      setSnap(readPerfStats(project.fpsValue || 24));
      setVideos(compositor.videoStats());
    }, 400);
    return () => window.clearInterval(timer);
  }, [compositor, project.fpsValue]);
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  const heap = memory ? Math.round(memory.usedJSHeapSize / 1048576) : null;
  return (
    <div className="perf-panel">
      {onClose && (
        <button type="button" className="perf-close" title="关闭性能面板" onClick={onClose}>
          ×
        </button>
      )}
      <div className="perf-row">
        <span>FPS</span>
        <b>{playing && !snap.idle ? snap.fps.toFixed(1) : '—'}</b>
      </div>
      <div className="perf-row">
        <span>Frame p50 / p95</span>
        <b>
          {snap.p50.toFixed(1)} / {snap.p95.toFixed(1)} ms
        </b>
      </div>
      <div className="perf-row">
        <span>Max</span>
        <b>{snap.max.toFixed(1)} ms</b>
      </div>
      <div className="perf-row">
        <span>Dropped</span>
        <b>{snap.dropped}</b>
      </div>
      <div className="perf-row">
        <span>Canvas</span>
        <b>
          {project.width}×{project.height}
        </b>
      </div>
      <div className="perf-row">
        <span>Video</span>
        <b>
          {videos.ready}/{videos.total} ready
        </b>
      </div>
      {heap != null && (
        <div className="perf-row">
          <span>JS heap</span>
          <b>{heap} MB</b>
        </div>
      )}
    </div>
  );
}
