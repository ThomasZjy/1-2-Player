/* 素材引用统计：根轨 + 可达嵌套序列共用；孤儿序列不算引用。主进程/渲染层/单测共用。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SourceUsage = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function tracksOf(value) {
    return Array.isArray(value) ? value : [];
  }
  function clipsOf(track) {
    return track && Array.isArray(track.clips) ? track.clips : [];
  }

  /** 从根轨出发，递归收集真正被 sequence 片段引用到的序列 id；不扫孤儿序列。 */
  function collectReachableSequenceIds(project) {
    var reachable = new Set();
    if (!project) return reachable;
    var byId = new Map();
    var sequences = Array.isArray(project.sequences) ? project.sequences : [];
    for (var s = 0; s < sequences.length; s += 1) {
      var seqItem = sequences[s];
      if (seqItem && seqItem.id) byId.set(seqItem.id, seqItem);
    }
    var pending = [tracksOf(project.tracks)];
    while (pending.length) {
      var tracks = pending.pop();
      for (var t = 0; t < tracks.length; t += 1) {
        var clips = clipsOf(tracks[t]);
        for (var c = 0; c < clips.length; c += 1) {
          var clip = clips[c];
          if (!clip || clip.type !== 'sequence' || !clip.sequenceId) continue;
          if (reachable.has(clip.sequenceId)) continue;
          reachable.add(clip.sequenceId);
          var sequence = byId.get(clip.sequenceId);
          if (sequence) pending.push(tracksOf(sequence.tracks));
        }
      }
    }
    return reachable;
  }

  /** 被根轨或任一可达嵌套序列里的片段引用到的 sourceId 集合。 */
  function collectUsedSourceIds(project) {
    var used = new Set();
    if (!project) return used;
    var addTracks = function (tracks) {
      for (var t = 0; t < tracks.length; t += 1) {
        var clips = clipsOf(tracks[t]);
        for (var c = 0; c < clips.length; c += 1) {
          var clip = clips[c];
          if (clip && clip.sourceId) used.add(clip.sourceId);
        }
      }
    };
    addTracks(tracksOf(project.tracks));
    var reachable = collectReachableSequenceIds(project);
    var sequences = Array.isArray(project.sequences) ? project.sequences : [];
    for (var s = 0; s < sequences.length; s += 1) {
      var sequence = sequences[s];
      if (sequence && reachable.has(sequence.id)) addTracks(tracksOf(sequence.tracks));
    }
    return used;
  }

  return { collectReachableSequenceIds: collectReachableSequenceIds, collectUsedSourceIds: collectUsedSourceIds };
});
