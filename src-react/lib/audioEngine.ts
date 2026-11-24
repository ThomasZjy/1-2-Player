import type { AudioClip, AudioSource, Project } from '../types';

interface AudioEntry {
  element: HTMLAudioElement;
  url: string;
  gain: GainNode | null;
  sourceNode: MediaElementAudioSourceNode | null;
}

function fadeFactor(clip: { start: number; duration: number; fadeIn?: number; fadeOut?: number }, frame: number): number {
  const local = frame - clip.start;
  let factor = 1;
  if (clip.fadeIn && clip.fadeIn > 0) factor = Math.min(factor, Math.max(0, (local + 1) / clip.fadeIn));
  if (clip.fadeOut && clip.fadeOut > 0) factor = Math.min(factor, Math.max(0, (clip.duration - local) / clip.fadeOut));
  return Math.max(0, Math.min(1, factor));
}

/**
 * 预览音频引擎：
 * - 音频轨走 WebAudio：master → 每个片段 gain；
 * - 任一轨 Solo 时非 Solo 轨静音，Mute 优先；
 * - 片段 fadeIn/fadeOut 按帧包络，30ms 斜坡避免爆音；
 * - 视频素材自带音频由 Compositor 的 video 元素播放，音量同样受 Solo/Mute/淡入淡出影响。
 */
export class AudioEngine {
  private entries = new Map<string, AudioEntry>();
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private levelBuffer: Float32Array<ArrayBuffer> | null = null;
  private lastMaster = 100;
  private lastMuted = false;

  constructor() {
    try {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      this.context = AudioCtor ? new AudioCtor() : null;
      if (this.context) {
        this.masterGain = this.context.createGain();
        this.analyser = this.context.createAnalyser();
        this.analyser.fftSize = 1024;
        this.analyser.smoothingTimeConstant = 0.6;
        this.masterGain.connect(this.analyser);
        this.analyser.connect(this.context.destination);
        this.levelBuffer = new Float32Array(this.analyser.fftSize);
      }
    } catch {
      this.context = null;
    }
  }

  private ensure(clip: AudioClip, source: AudioSource): AudioEntry {
    const existing = this.entries.get(clip.id);
    if (existing && existing.url === source.url) return existing;
    if (existing) this.disposeEntry(existing);
    const element = document.createElement('audio');
    element.src = source.url;
    element.preload = 'auto';
    element.crossOrigin = 'anonymous';
    element.style.display = 'none';
    document.body.appendChild(element);
    let gain: GainNode | null = null;
    let sourceNode: MediaElementAudioSourceNode | null = null;
    if (this.context) {
      try {
        sourceNode = this.context.createMediaElementSource(element);
        gain = this.context.createGain();
        sourceNode.connect(gain);
        if (this.masterGain) gain.connect(this.masterGain);
        else gain.connect(this.context.destination);
      } catch {
        gain = null;
        sourceNode = null;
      }
    }
    const entry: AudioEntry = { element, url: source.url, gain, sourceNode };
    this.entries.set(clip.id, entry);
    return entry;
  }

  private disposeEntry(entry: AudioEntry): void {
    try { entry.element.pause(); } catch {}
    try { entry.element.remove(); } catch {}
    try { entry.sourceNode?.disconnect(); } catch {}
    try { entry.gain?.disconnect(); } catch {}
  }

  /** 当前主输出电平（0–1），用于右侧音频标签页的电平表。 */
  level(): number {
    if (!this.analyser || !this.levelBuffer) return 0;
    this.analyser.getFloatTimeDomainData(this.levelBuffer);
    let sum = 0;
    for (let i = 0; i < this.levelBuffer.length; i++) sum += this.levelBuffer[i] * this.levelBuffer[i];
    return Math.sqrt(sum / this.levelBuffer.length);
  }

  sync(project: Project, frame: number, playing: boolean, rate: number, masterVolume: number, muted: boolean): void {
    const anySolo = project.tracks.some((track) => track.solo);
    const master = muted ? 0 : Math.max(0, Math.min(100, masterVolume)) / 100;
    if (this.masterGain && this.context) {
      const now = this.context.currentTime;
      this.masterGain.gain.setTargetAtTime(master, now, 0.03);
    }
    const active = new Set<string>();
    for (const track of project.tracks) {
      if (track.type !== 'audio') continue;
      for (const clip of track.clips) {
        if (clip.type !== 'audio') continue;
        if (clip.disabled) continue;
        if (frame < clip.start || frame >= clip.start + clip.duration) continue;
        const source = project.sources.find((item) => item.id === clip.sourceId);
        if (!source || source.type !== 'audio') continue;
        active.add(clip.id);
        const entry = this.ensure(clip, source);
        const target = (clip.inFrame + (frame - clip.start)) / Math.max(1, project.fpsValue);
        const silenced = muted || track.muted || (anySolo && !track.solo);
        const factor = silenced ? 0 : fadeFactor(clip, frame);
        const gainValue = factor * (Math.max(0, Math.min(200, track.volume ?? 100)) / 100);
        if (entry.gain && this.context) {
          entry.gain.gain.setTargetAtTime(Math.max(0, Math.min(2, gainValue)), this.context.currentTime, 0.03);
        } else if (entry.element) {
          entry.element.volume = Math.max(0, Math.min(1, gainValue));
        }
        const delta = Math.abs(entry.element.currentTime - target);
        if (playing) {
          if (this.context && this.context.state === 'suspended') void this.context.resume().catch(() => undefined);
          if (delta > 0.2) {
            try { entry.element.currentTime = Math.max(0, target); } catch {}
          }
          entry.element.playbackRate = Math.max(0.25, Math.min(4, rate || 1));
          if (entry.element.paused) entry.element.play().catch(() => undefined);
        } else {
          if (!entry.element.paused) entry.element.pause();
          if (delta > 0.04) {
            try { entry.element.currentTime = Math.max(0, target); } catch {}
          }
        }
      }
    }
    // 串播/跳转时提前把「即将开始」的音频片段挂上 preload，避免切段瞬间的空档。
    if (playing) {
      const fps = Math.max(1, project.fpsValue || 24);
      const lookahead = frame + Math.round(fps * 1.5);
      for (const track of project.tracks) {
        if (track.type !== 'audio' || track.muted) continue;
        for (const clip of track.clips) {
          if (clip.type !== 'audio' || clip.disabled) continue;
          if (clip.start <= frame || clip.start > lookahead) continue;
          const source = project.sources.find((item) => item.id === clip.sourceId);
          if (source && source.type === 'audio') this.ensure(clip, source);
        }
      }
    }
    for (const [clipId, entry] of this.entries) {
      if (!active.has(clipId)) {
        if (!entry.element.paused) entry.element.pause();
      }
    }
    this.lastMaster = masterVolume;
    this.lastMuted = muted;
  }

  refresh(): void {
    if (this.context && this.context.state === 'suspended' && !this.lastMuted) {
      void this.context.resume().catch(() => undefined);
    }
  }

  dispose(): void {
    for (const entry of this.entries.values()) this.disposeEntry(entry);
    this.entries.clear();
    if (this.context) void this.context.close().catch(() => undefined);
    this.context = null;
    this.masterGain = null;
    this.analyser = null;
  }
}
