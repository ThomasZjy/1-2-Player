/* 导入规则：扩展名判定、拖入归类与 ImportDialog 默认值；渲染层与 Node 单测共用，不依赖 DOM/Node。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ImportRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 与 App.tsx 原常量逐项一致；顺序不影响 includes 语义。
  const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'];
  const AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'];
  const FBX_EXTENSIONS = ['fbx'];
  const PSD_EXTENSIONS = ['psd'];
  const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'tga', 'tif', 'tiff', 'bmp', 'webp', 'exr', 'dpx'];

  /** 与 App.tsx 原 `path.split('.').pop()?.toLowerCase() || ''` 等价（仅用于字符串路径）。 */
  function extensionOf(path) {
    return String(path).split('.').pop().toLowerCase() || '';
  }

  function isVideoPath(path) {
    return VIDEO_EXTENSIONS.includes(extensionOf(path));
  }
  function isAudioPath(path) {
    return AUDIO_EXTENSIONS.includes(extensionOf(path));
  }
  function isFbxPath(path) {
    return FBX_EXTENSIONS.includes(extensionOf(path));
  }
  function isPsdPath(path) {
    return PSD_EXTENSIONS.includes(extensionOf(path));
  }
  function isImagePath(path) {
    return IMAGE_EXTENSIONS.includes(extensionOf(path));
  }

  /**
   * 拖入文件归类：严格保留旧行为——按原数组顺序/重复项过滤；images 排除 videos/audios/fbxes，
   * 但 PSD 与未知扩展名仍在 images（PSD 同时进入 psds 与 images）。
   */
  function classifyDroppedPaths(paths) {
    const list = Array.isArray(paths) ? paths : [];
    const videos = list.filter(isVideoPath);
    const audios = list.filter(isAudioPath);
    const fbxes = list.filter(isFbxPath);
    const psds = list.filter(isPsdPath);
    const images = list.filter((path) => !videos.includes(path) && !audios.includes(path) && !fbxes.includes(path));
    return { videos, audios, fbxes, psds, images };
  }

  /** 仅镜像 App 传给 ImportDialog 的 defaultMode/defaultTarget/defaultStart（审片默认 library 由 ImportDialog reviewOnly 负责）。 */
  function placementDialogDefaults(options) {
    const { intent, kind, sourceCount, currentFrame } = options;
    return {
      defaultMode: 'sequence',
      defaultTarget: intent === 'library' ? 'library' : sourceCount > 1 && kind !== 'audio' ? 'new' : 'auto',
      defaultStart: currentFrame,
    };
  }

  return {
    VIDEO_EXTENSIONS,
    AUDIO_EXTENSIONS,
    FBX_EXTENSIONS,
    PSD_EXTENSIONS,
    IMAGE_EXTENSIONS,
    isVideoPath,
    isAudioPath,
    isFbxPath,
    isPsdPath,
    isImagePath,
    classifyDroppedPaths,
    placementDialogDefaults,
  };
});
