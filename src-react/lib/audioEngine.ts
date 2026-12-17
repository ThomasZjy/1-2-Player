import type { AudioSource, Clip, Project, Sequence, Source, Track, VideoSource } from '../types';

interface AudioEntry {
  element: HTMLAudioElement;
  url: string;
  gain: GainNode | null;
  sourceNode: MediaElementAudioSourceNode | null;
}

interface AudioItem {
  key: string;
  clip: Clip;
  source: AudioSource | VideoSource;
  /** 相对片段起点的本段帧号。 */
  frame: number;
  start: number;
  duration: number;
  fadeIn: number;
  fadeOut: number;
  /** 轨道/格子音量，1 为原始音量。 */
  gain: number;
  silenced: boolean;
}

function fadeFactor(item: AudioItem): number {
  const local = item.frame - item.start;
  let factor = 1;
  if (item.fadeIn > 0) factor = Math.min(factor, Math.max(0, (local + 1) / item.fadeIn));
  if (item.fadeOut > 0) factor = Math.min(factor, Math.max(0, (item.duration - local) / item.fadeOut));
  return Math.max(0, Math.min(1, factor));
}

/**
 * 预览音频引擎：
 * - 音频轨与嵌套集合内的音频/视频片段都走 WebAudio；
 * - 任一轨 Solo 时非 Solo 轨静音，Mute 优先；
 * - 片段 fadeIn/fadeOut 按帧包络，30ms 斜坡避免爆音；
 * - 集合内每格音量与淡入淡出来自 MontageRegion；没有时回退到内部轨道/片段。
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
      const AudioCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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

  private ensure(key: string, url: string): AudioEntry {
    const existing = this.entries.get(key);
    if (existing && existing.url === url) return existing;
    if (existing) this.disposeEntry(existing);
    const element = document.createElement('audio');
    element.src = url;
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
    const entry: AudioEntry = { element, url, gain, sourceNode };
    this.entries.set(key, entry);
    return entry;
  }

  private disposeEntry(entry: AudioEntry): void {
    try {
      entry.element.pause();
    } catch {}
    try {
      entry.element.remove();
    } catch {}
    try {
      entry.sourceNode?.disconnect();
    } catch {}
    try {
      entry.gain?.disconnect();
    } catch {}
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
    const items: AudioItem[] = [];
    const addClip = (
      clip: Clip,
      source: Source,
      track: Track,
      localFrame: number,
      start: number,
      duration: number,
      gain: number,
      silenced: boolean,
      fadeIn: number,
      fadeOut: number,
      keyPrefix = '',
    ) => {
      if (clip.disabled) return;
      if (clip.type !== 'audio' && clip.type !== 'video') return;
      if (source.type !== 'audio' && source.type !== 'video') return;
      if (clip.type === 'audio' && source.type !== 'audio') return;
      if (clip.type === 'video' && (source.type !== 'video' || source.audioDetached)) return;
      if (localFrame < start || localFrame >= start + duration) return;
      if (!source.url) return;
      items.push({
        key: `${keyPrefix}${clip.id}`,
        clip,
        source,
        frame: localFrame,
        start,
        duration,
        fadeIn,
        fadeOut,
        gain,
        silenced,
      });
    };

    for (const track of project.tracks) {
      const trackSilenced = muted || track.muted || (anySolo && !track.solo);
      if (track.type === 'audio') {
        for (const clip of track.clips) {
          if (clip.type !== 'audio') continue;
          const source = project.sources.find((item) => item.id === clip.sourceId);
          if (!source) continue;
          addClip(
            clip,
            source,
            track,
            frame,
            clip.start,
            clip.duration,
            (track.volume ?? 100) / 100,
            trackSilenced,
            clip.fadeIn ?? 0,
            clip.fadeOut ?? 0,
          );
        }
      }
      const addSequence = (
        sequence: Sequence,
        localFrame: number,
        parentGain: number,
        parentSilenced: boolean,
        prefix: string,
      ) => {
        const seqSolo = sequence.tracks.some((item) => item.solo);
        for (const innerTrack of sequence.tracks) {
          const innerSilenced = parentSilenced || innerTrack.muted || (seqSolo && !innerTrack.solo);
          const trackGain = parentGain * ((innerTrack.volume ?? 100) / 100);
          for (const inner of innerTrack.clips) {
            if (inner.type === 'sequence') {
              const child = (project.sequences || []).find((item) => item.id === inner.sequenceId);
              if (!child) continue;
              if (localFrame < inner.start || localFrame >= inner.start + inner.duration) continue;
              addSequence(
                child,
                inner.inFrame + (localFrame - inner.start),
                trackGain,
                innerSilenced,
                `${prefix}${sequence.id}:`,
              );
              continue;
            }
            const source = project.sources.find((item) => item.id === inner.sourceId);
            if (!source) continue;
            const region = sequence.montage?.regions?.find((item) => item.clipId === inner.id);
            const gain = trackGain * ((region?.volume ?? 100) / 100);
            addClip(
              inner,
              source,
              innerTrack,
              localFrame,
              inner.start,
              inner.duration,
              gain,
              innerSilenced,
              region?.fadeIn ?? inner.fadeIn ?? 0,
              region?.fadeOut ?? inner.fadeOut ?? 0,
              `${prefix}${sequence.id}:`,
            );
          }
        }
      };
      for (const clip of track.clips) {
        if (clip.type !== 'sequence') continue;
        if (frame < clip.start || frame >= clip.start + clip.duration) continue;
        const sequence = (project.sequences || []).find((item) => item.id === clip.sequenceId);
        if (!sequence) continue;
        const local = clip.inFrame + (frame - clip.start);
        addSequence(sequence, local, (track.volume ?? 100) / 100, trackSilenced, '');
      }
    }

    const active = new Set<string>();
    const fps = Math.max(1, project.fpsValue || 24);
    for (const item of items) {
      active.add(item.key);
      const entry = this.ensure(item.key, item.source.url);
      const target = (('inFrame' in item.clip ? item.clip.inFrame : 0) + (item.frame - item.start)) / fps;
      const factor = item.silenced ? 0 : fadeFactor(item);
      const gainValue = factor * item.gain;
      if (entry.gain && this.context) {
        entry.gain.gain.setTargetAtTime(Math.max(0, Math.min(2, gainValue)), this.context.currentTime, 0.03);
      } else if (entry.element) {
        entry.element.volume = Math.max(0, Math.min(1, gainValue));
      }
      const delta = Math.abs(entry.element.currentTime - target);
      if (playing) {
        if (this.context && this.context.state === 'suspended') void this.context.resume().catch(() => undefined);
        if (delta > 0.2) {
          try {
            entry.element.currentTime = Math.max(0, target);
          } catch {}
        }
        entry.element.playbackRate = Math.max(0.25, Math.min(4, rate || 1));
        if (entry.element.paused) entry.element.play().catch(() => undefined);
      } else {
        if (!entry.element.paused) entry.element.pause();
        if (delta > 0.04) {
          try {
            entry.element.currentTime = Math.max(0, target);
          } catch {}
        }
      }
    }
    for (const [key, entry] of this.entries) {
      if (!active.has(key)) {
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
