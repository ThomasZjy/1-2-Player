import type { AudioSource, Clip, Source } from '../types';
import { useEditorStore } from '../store/editorStore';
import { canEditTimeline } from './modePermissions';

function findClip(clipId: string): Clip | null {
  return (
    useEditorStore
      .getState()
      .project.tracks.flatMap((track) => track.clips)
      .find((clip) => clip.id === clipId) || null
  );
}

export async function separateClipAudio(clipId: string): Promise<string> {
  const state = useEditorStore.getState();
  if (!canEditTimeline(state.editorMode)) throw new Error('审片模式不改时间线；请切到「剪辑」后再分离音频');
  const clip = findClip(clipId);
  if (!clip || clip.type !== 'video') throw new Error('只有视频片段可以分离音频');
  const source = state.project.sources.find((item) => item.id === clip.sourceId);
  if (!source || source.type !== 'video') throw new Error('视频素材不存在');
  if (source.audioDetached) return '该视频已经分离过音频';
  const result = (await window.api!.p1.separateAudio({
    sourceId: source.id,
    path: source.path,
    duration: source.duration,
    fps: state.project.fpsValue,
  })) as {
    ok: boolean;
    source?: AudioSource;
    error?: { message: string; stderr?: string };
    log?: { path: string; text: string };
  };
  if (!result.ok || !result.source) {
    const detail = [result.error?.message || '分离音频失败', result.error?.stderr].filter(Boolean).join('\n');
    throw new Error(detail);
  }
  const audio = result.source;
  state.updateSource(source.id, { audioDetached: true });
  state.addSource(audio);
  const audioClipId = state.addClip(audio.id, undefined, clip.start, {
    duration: clip.duration,
    inFrame: clip.inFrame,
  });
  if (!audioClipId) {
    // P2a：多步写入必须原子——模式在分离等待期间切到审片时，addClip 被拒，回滚已置的标记与素材，不报成功。
    state.updateSource(source.id, { audioDetached: false });
    state.removeSource(audio.id);
    throw new Error('未能把分离出的音频放入音频轨（当前模式不改时间线）；请切到「剪辑」后重试');
  }
  state.linkClips([clipId, audioClipId]);
  return '已分离音频：' + audio.name;
}

export async function replaceClipMedia(clipId: string): Promise<string> {
  const state = useEditorStore.getState();
  if (!canEditTimeline(state.editorMode)) throw new Error('审片模式不改时间线；请切到「剪辑」后再替换片段素材');
  const clip = findClip(clipId);
  if (!clip) throw new Error('片段不存在');
  let imported: Source | null = null;
  if (clip.type === 'video') {
    const file = await window.api?.p1.pickVideo();
    if (!file) return '';
    imported = (await window.api!.p1.importVideo(file)) as Source;
  } else if (clip.type === 'audio') {
    const file = await window.api?.p1.pickAudio();
    if (!file) return '';
    imported = (await window.api!.p1.importAudio({ path: file, fps: state.project.fpsValue })) as Source;
  } else {
    const file = await window.api?.p1.pickSingleImage();
    if (!file) return '';
    imported = (await window.api!.p1.importSingleImage(file)) as Source;
  }
  if (!imported) return '';
  state.addSource(imported);
  state.replaceClipSource(clip.id, imported.id);
  if (findClip(clip.id)?.sourceId !== imported.id) {
    // P2a：等待选文件期间模式切换导致替换被拒时，撤掉刚入库的素材，不报成功。
    state.removeSource(imported.id);
    throw new Error('未能替换片段素材（当前模式不改时间线）；请切到「剪辑」后重试');
  }
  return '已替换片段素材：' + imported.name;
}

export async function importAudioFromPath(filePath: string): Promise<AudioSource> {
  const state = useEditorStore.getState();
  if (!canEditTimeline(state.editorMode)) throw new Error('审片模式不改时间线；请切到「剪辑」后再导入音频');
  const audio = (await window.api!.p1.importAudio({ path: filePath, fps: state.project.fpsValue })) as AudioSource;
  state.addSource(audio);
  const audioClipId = state.addClip(audio.id);
  if (!audioClipId) {
    state.removeSource(audio.id);
    throw new Error('未能把音频加入音频轨（当前模式不改时间线）；请切到「剪辑」后重试');
  }
  return audio;
}

/** T13：只读取音频素材，不直接入轨（由导入摆放面板决定落位或仅入库）。 */
export async function loadAudioFromPath(filePath: string): Promise<AudioSource> {
  const state = useEditorStore.getState();
  return (await window.api!.p1.importAudio({ path: filePath, fps: state.project.fpsValue })) as AudioSource;
}

export async function pickAndImportAudio(): Promise<AudioSource | null> {
  const file = await window.api?.p1.pickAudio();
  if (!file) return null;
  return importAudioFromPath(file);
}
