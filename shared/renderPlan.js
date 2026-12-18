/**
 * P3a/T22 统一渲染计划（纯函数，唯一实现）。
 * 渲染决策全部在此：裁剪/可见层/转场窗口/多画面/嵌套序列/音频百分比/对比拆分/FFmpeg 直通判定/几何。
 * 无 DOM、无 window、无时间/随机依赖；Canvas / WebCodecs / FFmpeg 只是执行端。
 * 迁移自 compositor.ts / exporter.ts / timeline.ts / montage.ts / viewerCompare.ts 的既有实现，行为逐字保持。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RenderPlan = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var COMPARE_OVERLAY_ALPHA = 0.5;
  var COMPARE_DIFF_GAIN = 4;
  var COMPARE_MAX_SIDE = 1280;

  function activeClips(tracks, frame) {
    var result = [];
    for (var i = tracks.length - 1; i >= 0; i--) {
      var track = tracks[i];
      if (track.type !== 'video' || track.muted) continue;
      for (var j = 0; j < track.clips.length; j++) {
        var clip = track.clips[j];
        if (clip.disabled) continue;
        if (frame >= clip.start && frame < clip.start + clip.duration) result.push({ track: track, clip: clip });
      }
    }
    return result;
  }

  function cropSize(project) {
    var c = project.crop;
    var left = Math.max(0, Math.min(0.95, c.left));
    var right = Math.max(0, Math.min(0.95, c.right));
    var top = Math.max(0, Math.min(0.95, c.top));
    var bottom = Math.max(0, Math.min(0.95, c.bottom));
    if (left + right > 0.98) {
      var scale = 0.98 / (left + right);
      left *= scale;
      right *= scale;
    }
    if (top + bottom > 0.98) {
      var scaleY = 0.98 / (top + bottom);
      top *= scaleY;
      bottom *= scaleY;
    }
    var x = Math.round(project.width * left);
    var y = Math.round(project.height * top);
    var even = function (value) {
      return Math.max(2, Math.round(value / 2) * 2);
    };
    var width = even(project.width * (1 - left - right));
    var height = even(project.height * (1 - top - bottom));
    return { x: x, y: y, width: width, height: height };
  }

  function montageBoxes(preset, width, height, boxes) {
    if (preset === 'radial') return [];
    if (boxes && boxes.length > 0) {
      return boxes.map(function (box) {
        return box
          ? {
              x: Math.round(box.x * width),
              y: Math.round(box.y * height),
              w: Math.round(box.w * width),
              h: Math.round(box.h * height),
            }
          : { x: 0, y: 0, w: 0, h: 0 };
      });
    }
    var gap = 10;
    var halfW = Math.round((width - gap) / 2);
    var halfH = Math.round((height - gap) / 2);
    if (preset === '2x2') {
      return [
        { x: 0, y: 0, w: halfW, h: halfH },
        { x: halfW + gap, y: 0, w: width - halfW - gap, h: halfH },
        { x: 0, y: halfH + gap, w: halfW, h: height - halfH - gap },
        { x: halfW + gap, y: halfH + gap, w: width - halfW - gap, h: height - halfH - gap },
      ];
    }
    var bigW = Math.round(width * 0.66);
    if (preset === '1+2') {
      var rightW = width - bigW - gap;
      var topH = Math.round((height - gap) / 2);
      return [
        { x: 0, y: 0, w: bigW, h: height },
        { x: bigW + gap, y: 0, w: rightW, h: topH },
        { x: bigW + gap, y: topH + gap, w: rightW, h: height - topH - gap },
      ];
    }
    if (preset === '1+3') {
      var rightW3 = width - bigW - gap;
      var rowH = Math.round((height - gap * 2) / 3);
      return [
        { x: 0, y: 0, w: bigW, h: height },
        { x: bigW + gap, y: 0, w: rightW3, h: rowH },
        { x: bigW + gap, y: rowH + gap, w: rightW3, h: rowH },
        { x: bigW + gap, y: (rowH + gap) * 2, w: rightW3, h: height - (rowH + gap) * 2 },
      ];
    }
    var centerW = Math.round(width * 0.54);
    var centerH = Math.round(height * 0.56);
    var cx = Math.round((width - centerW) / 2);
    var cy = Math.round((height - centerH) / 2);
    var smallW = Math.round(width * 0.22);
    var smallH = Math.round(height * 0.24);
    var margin = 18;
    return [
      { x: cx, y: cy, w: centerW, h: centerH },
      { x: margin, y: margin, w: smallW, h: smallH },
      { x: width - smallW - margin, y: margin, w: smallW, h: smallH },
      { x: margin, y: height - smallH - margin, w: smallW, h: smallH },
      { x: width - smallW - margin, y: height - smallH - margin, w: smallW, h: smallH },
    ];
  }

  function sideOf(line, point) {
    return (point.x - line.x1) * (line.y2 - line.y1) - (point.y - line.y1) * (line.x2 - line.x1);
  }

  function intersect(a, b, line) {
    var da = sideOf(line, a);
    var db = sideOf(line, b);
    var t = Math.abs(da - db) < 1e-9 ? 0 : da / (da - db);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  function clipPolygon(poly, line, keepPositive) {
    var result = [];
    for (var i = 0; i < poly.length; i += 1) {
      var current = poly[i];
      var next = poly[(i + 1) % poly.length];
      var dc = sideOf(line, current);
      var dn = sideOf(line, next);
      var insideCurrent = keepPositive ? dc >= -1e-9 : dc <= 1e-9;
      var insideNext = keepPositive ? dn >= -1e-9 : dn <= 1e-9;
      if (insideCurrent) result.push(current);
      if (insideCurrent !== insideNext) result.push(intersect(current, next, line));
    }
    return result;
  }

  function area(poly) {
    var sum = 0;
    for (var i = 0; i < poly.length; i += 1) {
      var a = poly[i];
      var b = poly[(i + 1) % poly.length];
      sum += a.x * b.y - b.x * a.y;
    }
    return Math.abs(sum) / 2;
  }

  function splitRect(lines) {
    var polys = [
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
    ];
    var limit = lines.slice(0, 4);
    for (var i = 0; i < limit.length; i += 1) {
      var line = limit[i];
      var next = [];
      for (var j = 0; j < polys.length; j += 1) {
        var poly = polys[j];
        var positive = clipPolygon(poly, line, true);
        var negative = clipPolygon(poly, line, false);
        if (positive.length >= 3 && area(positive) > 0.0004) next.push(positive);
        if (negative.length >= 3 && area(negative) > 0.0004) next.push(negative);
      }
      if (next.length > 0) polys = next;
    }
    return polys;
  }

  function centroid(poly) {
    var x = 0;
    var y = 0;
    var total = 0;
    for (var i = 0; i < poly.length; i += 1) {
      var a = poly[i];
      var b = poly[(i + 1) % poly.length];
      var cross = a.x * b.y - b.x * a.y;
      total += cross;
      x += (a.x + b.x) * cross;
      y += (a.y + b.y) * cross;
    }
    if (Math.abs(total) < 1e-9) return { x: 0.5, y: 0.5 };
    return { x: x / (3 * total), y: y / (3 * total) };
  }

  function pointInPolygon(point, polygon) {
    var inside = false;
    for (var i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
      var a = polygon[i];
      var b = polygon[j];
      var hit =
        a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y || 1e-9) + a.x;
      if (hit) inside = !inside;
    }
    return inside;
  }

  function buildComparePlan(project, frame, mode) {
    if (!project || mode === 'off') return null;
    // 多画面拼接是另一套合成路径，临时对比不与之叠加，避免误把拼接结果当成单层。
    if (project.montage) return null;
    var active = [];
    for (var i = project.tracks.length - 1; i >= 0; i -= 1) {
      var track = project.tracks[i];
      if (track.type !== 'video' || track.muted) continue;
      for (var j = 0; j < track.clips.length; j += 1) {
        var clip = track.clips[j];
        if (clip.disabled || clip.type === 'fbx') continue;
        if (frame >= clip.start && frame < clip.start + clip.duration) active.push({ track: track, clip: clip });
      }
    }
    if (active.length < 2) return null;
    var top = active[active.length - 1];
    var others = active.slice(0, -1);
    var base = Object.assign({}, project, {
      montage: undefined,
      reviewSequence: undefined,
      playQueue: undefined,
      queueEnabled: false,
    });
    var topTrack = Object.assign({}, top.track, { muted: false, clips: [top.clip] });
    var bottomTracks = [];
    for (var k = 0; k < project.tracks.length; k += 1) {
      var trackItem = project.tracks[k];
      var clips = others
        .filter(function (item) {
          return item.track.id === trackItem.id;
        })
        .map(function (item) {
          return item.clip;
        });
      if (clips.length > 0) bottomTracks.push(Object.assign({}, trackItem, { muted: false, clips: clips }));
    }
    var belowTop = others[others.length - 1];
    return {
      mode: mode === 'overlay' ? 'overlay' : 'difference',
      layerCount: active.length,
      topLabel: top.track.name + ' · ' + top.clip.name,
      bottomLabel:
        others.length === 1 && belowTop
          ? belowTop.track.name + ' · ' + belowTop.clip.name
          : '其余 ' + others.length + ' 层合成',
      topProject: Object.assign({}, base, { tracks: [topTrack] }),
      bottomProject: Object.assign({}, base, { tracks: bottomTracks }),
    };
  }

  function sourceAlignment(project, clip) {
    var source = project.sources.find(function (item) {
      return item.id === clip.sourceId;
    });
    return source && 'alignment' in source ? source.alignment : 'automatic';
  }

  function buildDirectVideoPlan(project, startFrame, endFrame, options, runtime) {
    options = options || {};
    runtime = runtime || {};
    if (project.reviewSequence && project.reviewSequence.length) return null;
    if (options.format !== 'mov' || (options.burnIn && options.burnIn !== 'none')) return null;
    if (runtime.disableDirect) return null;
    if (project.montage || (project.annotations && project.annotations.length)) return null;
    var crop = cropSize(project);
    if (crop.width <= 0 || crop.height <= 0) return null;
    var pc = project.crop;
    if (pc && (pc.left || pc.top || pc.right || pc.bottom)) return null;
    var videoTracks = project.tracks.filter(function (track) {
      return track.type === 'video';
    });
    var nonEmpty = videoTracks.filter(function (track) {
      return track.clips.length;
    });
    if (nonEmpty.length !== 1 || nonEmpty[0].clips.length !== 1) return null;
    if (
      project.tracks.some(function (track) {
        return track.type === 'audio' && track.clips.length;
      })
    )
      return null;
    var track = nonEmpty[0];
    var clip = track.clips[0];
    if (clip.type !== 'video' || clip.disabled) return null;
    if (clip.start > startFrame || clip.start + clip.duration < endFrame) return null;
    if (clip.transitionIn || clip.fadeIn || clip.fadeOut) return null;
    if (clip.keyframes && clip.keyframes.length) return null;
    if (clip.opacity !== 1 || (clip.crop && (clip.crop.left || clip.crop.top || clip.crop.right || clip.crop.bottom)))
      return null;
    var transform = clip.transform;
    if (
      transform &&
      (transform.scale !== 1 || transform.x || transform.y || transform.rotation || transform.flipX || transform.flipY)
    )
      return null;
    // 超级键必须逐帧色键合成，不能走 FFmpeg 单视频直通（否则会丢抠像）。
    if (clip.chromaKey && clip.chromaKey.enabled) return null;
    if (clip.reverse || clip.freezeFrame) return null;
    if ((clip.alignment || sourceAlignment(project, clip)) !== 'automatic') return null;
    if (track.muted || track.solo) return null;
    if ((track.volume == null ? 100 : track.volume) !== 100) return null;
    if ((options.masterVolume == null ? 100 : options.masterVolume) !== 100 || options.muted) return null;
    var source = project.sources.find(function (item) {
      return item.id === clip.sourceId;
    });
    if (!source || source.type !== 'video' || !source.path) return null;
    if (source.audioDetached && options.includeAudio !== false) return null;
    var fps = project.fpsValue || 24;
    var startSeconds = Math.max(0, (clip.inFrame + (startFrame - clip.start)) / fps);
    var durationSeconds = Math.max(0.001, (endFrame - startFrame) / fps);
    return {
      source: source.path,
      startSeconds: startSeconds,
      durationSeconds: durationSeconds,
      width: crop.width,
      height: crop.height,
      fpsValue: fps,
      crf: options.crf,
      preset: options.preset,
      includeAudio: options.includeAudio !== false,
      volume: 1,
    };
  }

  function findClipInTracks(tracks, clipId) {
    if (!tracks) return null;
    for (var i = 0; i < tracks.length; i += 1) {
      var track = tracks[i];
      if (!track || !track.clips) continue;
      for (var j = 0; j < track.clips.length; j += 1) {
        if (track.clips[j].id === clipId) return { clip: track.clips[j], track: track };
      }
    }
    return null;
  }

  function findSequence(project, sequenceId) {
    var list = project.sequences || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].id === sequenceId) return list[i];
    return null;
  }

  function findSource(project, sourceId) {
    var list = project.sources || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].id === sourceId) return list[i];
    return null;
  }

  function previousClip(track, clip) {
    var best = null;
    for (var i = 0; i < track.clips.length; i += 1) {
      var candidate = track.clips[i];
      if (candidate.id === clip.id || candidate.disabled) continue;
      var end = candidate.start + candidate.duration;
      if (candidate.start >= clip.start) continue;
      if (end > clip.start) continue;
      if (!best || end > best.start + best.duration) best = candidate;
    }
    return best;
  }

  function trackAudioPercent(audioScopeTracks, track, clip, frame) {
    if (clip.disabled || track.muted) return 0;
    var anySolo = audioScopeTracks.some(function (item) {
      return item.solo;
    });
    if (anySolo && !track.solo) return 0;
    var local = frame - clip.start;
    var factor = 1;
    if (clip.fadeIn && clip.fadeIn > 0) factor = Math.min(factor, Math.max(0, (local + 1) / clip.fadeIn));
    if (clip.fadeOut && clip.fadeOut > 0)
      factor = Math.min(factor, Math.max(0, (clip.duration - local) / clip.fadeOut));
    return Math.max(0, Math.min(200, (track.volume == null ? 100 : track.volume) * Math.max(0, Math.min(1, factor))));
  }

  function buildSequenceSubplan(project, sequence, localFrame, parentAudioScopeTracks, purpose) {
    if (sequence.montage) {
      var synthetic = Object.assign({}, project, { tracks: sequence.tracks, montage: sequence.montage });
      return buildPlan(synthetic, localFrame, {
        purpose: purpose,
        context: 'sequence',
        sequenceMontage: true,
        includeAnnotations: false,
        currentTracks: synthetic.tracks,
        audioScopeTracks: synthetic.tracks,
      });
    }
    return buildPlan(project, localFrame, {
      purpose: purpose,
      context: 'sequence',
      sequenceMontage: false,
      includeAnnotations: false,
      currentTracks: sequence.tracks,
      audioScopeTracks: parentAudioScopeTracks,
    });
  }

  function makeSequenceLayer(project, item, frame, audioScopeTracks, purpose, box) {
    var clip = item.clip;
    var sequence = findSequence(project, clip.sequenceId);
    if (!sequence) return null;
    var localFrame = clip.inFrame + Math.max(0, frame - clip.start);
    var layer = { clipId: clip.id, trackId: item.track.id };
    if (box) layer.box = box;
    layer.subplan = buildSequenceSubplan(project, sequence, localFrame, audioScopeTracks, purpose);
    return layer;
  }

  function simpleLayer(project, item, frame, audioScopeTracks, opts) {
    var clip = item.clip;
    if (clip.type === 'sequence')
      return makeSequenceLayer(project, item, frame, audioScopeTracks, opts.purpose, opts.box);
    var source = findSource(project, clip.sourceId);
    if (!source) return null;
    var layer = { clipId: clip.id, trackId: item.track.id };
    if (opts.box) layer.box = opts.box;
    if (source.type === 'fbx' && clip.type === 'fbx') {
      if (!opts.allowFbx) return null;
      layer.passBoxToFbx = !!opts.passBoxToFbx;
      return layer;
    }
    if (source.type === 'images' && clip.type === 'images') return layer;
    if (source.type === 'video' && clip.type === 'video') {
      layer.audioPercent = trackAudioPercent(audioScopeTracks, item.track, clip, frame);
      return layer;
    }
    return null;
  }

  function pushNormalLayers(project, frame, tracks, audioScopeTracks, purpose, layers) {
    var active = activeClips(tracks, frame);
    for (var i = 0; i < active.length; i += 1) {
      var item = active[i];
      var clip = item.clip;
      if (clip.type === 'sequence') {
        var sequenceLayer = makeSequenceLayer(project, item, frame, audioScopeTracks, purpose, undefined);
        if (sequenceLayer) layers.push(sequenceLayer);
        continue;
      }
      var source = findSource(project, clip.sourceId);
      if (!source) continue;
      if (source.type === 'fbx' && clip.type === 'fbx') {
        layers.push({ clipId: clip.id, trackId: item.track.id, passBoxToFbx: false });
        continue;
      }
      var transition = clip.transitionIn;
      var transitionActive =
        !!transition && transition.duration > 0 && frame >= clip.start && frame < clip.start + transition.duration;
      var previous = transitionActive ? previousClip(item.track, clip) : null;
      if (previous) {
        var previousSource = findSource(project, previous.sourceId);
        if (previousSource) {
          layers.push({
            clipId: clip.id,
            trackId: item.track.id,
            transition: { previousClipId: previous.id },
            audioPercent: trackAudioPercent(audioScopeTracks, item.track, clip, frame),
          });
          continue;
        }
      }
      if (source.type === 'images' && clip.type === 'images') {
        layers.push({ clipId: clip.id, trackId: item.track.id });
      } else if (source.type === 'video' && clip.type === 'video') {
        layers.push({
          clipId: clip.id,
          trackId: item.track.id,
          audioPercent: trackAudioPercent(audioScopeTracks, item.track, clip, frame),
        });
      }
    }
  }

  function pushSequenceLayers(project, frame, tracks, audioScopeTracks, purpose, layers) {
    var active = activeClips(tracks, frame);
    for (var i = 0; i < active.length; i += 1) {
      var item = active[i];
      var clip = item.clip;
      if (clip.type === 'sequence') {
        var sequenceLayer = makeSequenceLayer(project, item, frame, audioScopeTracks, purpose, undefined);
        if (sequenceLayer) layers.push(sequenceLayer);
        continue;
      }
      var source = findSource(project, clip.sourceId);
      if (!source) continue;
      if (source.type === 'images' && clip.type === 'images') {
        layers.push({ clipId: clip.id, trackId: item.track.id });
      } else if (source.type === 'video' && clip.type === 'video') {
        layers.push({
          clipId: clip.id,
          trackId: item.track.id,
          audioPercent: trackAudioPercent(audioScopeTracks, item.track, clip, frame),
        });
      }
    }
  }

  function pushMontageNewLayers(project, frame, montage, width, height, audioScopeTracks, purpose, layers) {
    var find = function (id) {
      return id ? findClipInTracks(project.tracks, id) : null;
    };
    var active = function (item) {
      return !!item && !item.clip.disabled && frame >= item.clip.start && frame < item.clip.start + item.clip.duration;
    };
    var opts = { allowFbx: true, passBoxToFbx: true, purpose: purpose, box: undefined };
    if (montage.mode === 'single') {
      var base = find(montage.baseClipId);
      if (active(base)) {
        var baseLayer = simpleLayer(project, base, frame, audioScopeTracks, opts);
        if (baseLayer) layers.push(baseLayer);
      }
      return;
    }
    if (montage.mode === 'pip') {
      var pipBase = find(montage.baseClipId);
      if (active(pipBase)) {
        var pipBaseLayer = simpleLayer(project, pipBase, frame, audioScopeTracks, opts);
        if (pipBaseLayer) layers.push(pipBaseLayer);
      }
      var pip = montage.pip;
      var pipItem = find(pip && pip.clipId);
      if (!pip || !active(pipItem)) return;
      var x = Math.round(pip.x * width);
      var y = Math.round(pip.y * height);
      var w = Math.max(2, Math.round(pip.w * width));
      var h = Math.max(2, Math.round(pip.h * height));
      var pipLayer = simpleLayer(
        project,
        pipItem,
        frame,
        audioScopeTracks,
        Object.assign({}, opts, { box: { x: x, y: y, w: w, h: h } }),
      );
      if (!pipLayer) return;
      pipLayer.pip = {
        x: x,
        y: y,
        w: w,
        h: h,
        radius: Math.max(0, Math.min(pip.radius || 0, Math.min(w, h) / 2)),
        shadow: pip.shadow !== false,
        border: pip.border !== false,
        shadowBlur: Math.max(6, Math.round(width * 0.012)),
        shadowOffsetY: Math.max(2, Math.round(height * 0.006)),
        borderWidth: Math.max(2, Math.round(width * 0.002)),
      };
      layers.push(pipLayer);
      return;
    }
    var polys = splitRect(montage.lines || []);
    var regions = montage.regions || [];
    for (var index = 0; index < polys.length; index += 1) {
      var poly = polys[index];
      var region =
        regions.find(function (item) {
          return pointInPolygon(item.anchor, poly);
        }) || regions[index];
      var item = find(region && region.clipId);
      if (!active(item)) continue;
      var maskLayer = simpleLayer(project, item, frame, audioScopeTracks, opts);
      if (!maskLayer) continue;
      maskLayer.mask = {
        kind: 'polygon',
        points: poly.map(function (point) {
          return { x: point.x * width, y: point.y * height };
        }),
      };
      layers.push(maskLayer);
    }
  }

  function legacyMontageItems(project, montage) {
    return (montage.slots || []).map(function (clipId) {
      return clipId ? findClipInTracks(project.tracks, clipId) : null;
    });
  }

  function isLegacyActive(item, frame) {
    return !!item && !item.clip.disabled && frame >= item.clip.start && frame < item.clip.start + item.clip.duration;
  }

  function pushLegacyRadialLayers(project, frame, montage, width, height, audioScopeTracks, purpose, plan) {
    var montageItems = legacyMontageItems(project, montage);
    var cx = width / 2;
    var cy = height / 2;
    var corners = [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ];
    for (var index = 0; index < 4; index += 1) {
      var item = montageItems[index];
      if (!isLegacyActive(item, frame)) continue;
      var layer = simpleLayer(project, item, frame, audioScopeTracks, {
        allowFbx: true,
        passBoxToFbx: true,
        purpose: purpose,
        box: undefined,
      });
      if (!layer) continue;
      layer.mask = {
        kind: 'polygon',
        points: [{ x: cx, y: cy }, corners[index], corners[(index + 1) % 4]],
      };
      plan.layers.push(layer);
    }
    plan.decorations = [{ kind: 'radial-separators', cx: cx, cy: cy, corners: corners }];
  }

  function pushLegacyGridLayers(project, frame, montage, width, height, audioScopeTracks, purpose, plan) {
    var preset = montage.preset || '2x2';
    var montageItems = legacyMontageItems(project, montage);
    var boxes = montageBoxes(preset, width, height, montage.boxes);
    var order =
      preset === 'center'
        ? [1, 2, 3, 4, 0]
        : boxes.map(function (_, index) {
            return index;
          });
    for (var oi = 0; oi < order.length; oi += 1) {
      var index = order[oi];
      var item = montageItems[index];
      if (!isLegacyActive(item, frame)) continue;
      var box = boxes[index];
      if (!box) continue;
      if (item.clip.type === 'sequence') {
        var sequenceLayer = makeSequenceLayer(project, item, frame, audioScopeTracks, purpose, box);
        if (sequenceLayer) plan.layers.push(sequenceLayer);
        continue;
      }
      var source = findSource(project, item.clip.sourceId);
      if (!source) continue;
      if (source.type === 'images' && item.clip.type === 'images') {
        plan.layers.push({ clipId: item.clip.id, trackId: item.track.id, box: box });
      } else if (source.type === 'fbx' && item.clip.type === 'fbx') {
        plan.layers.push({ clipId: item.clip.id, trackId: item.track.id, box: box, passBoxToFbx: false });
      } else if (source.type === 'video' && item.clip.type === 'video') {
        plan.layers.push({
          clipId: item.clip.id,
          trackId: item.track.id,
          box: box,
          audioPercent: trackAudioPercent(audioScopeTracks, item.track, item.clip, frame),
        });
      }
    }
  }

  function buildPlan(project, frame, opts) {
    var width = Math.max(2, project.width);
    var height = Math.max(2, project.height);
    var context = opts.context;
    var montage = context === 'root' ? project.montage : opts.sequenceMontage ? project.montage : undefined;
    var plan = {
      version: 1,
      purpose: opts.purpose,
      frame: frame,
      context: context,
      canvas: { width: width, height: height },
      crop: cropSize(project),
      mode: 'normal',
      layers: [],
      decorations: [],
      annotations: {
        include:
          context === 'root' &&
          opts.includeAnnotations !== false &&
          !!(project.annotations && project.annotations.length),
      },
    };
    if (context === 'sequence') {
      if (montage) {
        plan.mode = 'sequence-montage';
        pushMontageNewLayers(project, frame, montage, width, height, opts.audioScopeTracks, opts.purpose, plan.layers);
      } else {
        plan.mode = 'sequence';
        pushSequenceLayers(project, frame, opts.currentTracks, opts.audioScopeTracks, opts.purpose, plan.layers);
      }
      return plan;
    }
    if (!montage) {
      plan.mode = 'normal';
      pushNormalLayers(project, frame, opts.currentTracks, opts.audioScopeTracks, opts.purpose, plan.layers);
      return plan;
    }
    if (montage.mode) {
      plan.mode = 'montage-new';
      pushMontageNewLayers(project, frame, montage, width, height, opts.audioScopeTracks, opts.purpose, plan.layers);
      return plan;
    }
    if (montage.preset === 'radial') {
      plan.mode = 'montage-legacy-radial';
      pushLegacyRadialLayers(project, frame, montage, width, height, opts.audioScopeTracks, opts.purpose, plan);
      return plan;
    }
    plan.mode = 'montage-legacy-grid';
    pushLegacyGridLayers(project, frame, montage, width, height, opts.audioScopeTracks, opts.purpose, plan);
    return plan;
  }

  function buildRenderPlan(project, frame, options) {
    options = options || {};
    var purpose = options.purpose === 'export' ? 'export' : 'preview';
    var context = options.context === 'sequence' ? 'sequence' : 'root';
    var includeAnnotations = options.includeAnnotations !== false;
    return buildPlan(project, frame, {
      purpose: purpose,
      context: context,
      sequenceMontage: false,
      includeAnnotations: includeAnnotations,
      currentTracks: project.tracks,
      audioScopeTracks: project.tracks,
    });
  }

  return {
    COMPARE_OVERLAY_ALPHA: COMPARE_OVERLAY_ALPHA,
    COMPARE_DIFF_GAIN: COMPARE_DIFF_GAIN,
    COMPARE_MAX_SIDE: COMPARE_MAX_SIDE,
    activeClips: activeClips,
    cropSize: cropSize,
    montageBoxes: montageBoxes,
    splitRect: splitRect,
    pointInPolygon: pointInPolygon,
    centroid: centroid,
    buildComparePlan: buildComparePlan,
    buildDirectVideoPlan: buildDirectVideoPlan,
    buildRenderPlan: buildRenderPlan,
  };
});
