'use strict';

const fs = require('node:fs');
const path = require('node:path');
const cache = require('./cache');
const ffmpeg = require('./ffmpeg');
const media = require('./media');
const sequences = require('./sequences');
const model = require('../shared/model');

const jobs = new Map();
const CHUNK = 20;

function isLarge(asset, maxEdge) {
  if (['tga', 'tif', 'tiff', 'exr', 'dpx'].includes(asset.ext)) return true;
  if (asset.size > 8 * 1024 * 1024) return true;
  if (asset.width && asset.height && (asset.width > maxEdge || asset.height > maxEdge)) return true;
  return false;
}

function webpScale(maxEdge) {
  return "scale=w='min(" + maxEdge + ",iw)':h='min(" + maxEdge + ",ih)':force_original_aspect_ratio=decrease";
}

function chunk(array, size) {
  const out = [];
  for (let i = 0; i < array.length; i += size) out.push(array.slice(i, i + size));
  return out;
}

function writeConcat(filePath, files) {
  const lines = ['ffconcat version 1.0'];
  for (const file of files) {
    lines.push("file '" + model.escapeConcatPath(file) + "'");
    lines.push('duration 0.04');
  }
  fs.writeFileSync(filePath, lines.join('\n') + '\n', 'utf8');
}

function outputExt(caps) {
  return caps.libwebp ? 'webp' : 'png';
}

function codecArgs(caps, quality) {
  if (caps.libwebp) {
    return ['-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '4', '-pix_fmt', 'yuva420p'];
  }
  return ['-c:v', 'png', '-pix_fmt', 'rgba'];
}

async function runGroup(job, stage, assets, sourcePaths, outDir, prefix, vf, caps, quality) {
  if (!assets.length) return;
  const ext = outputExt(caps);
  const pattern = path.join(outDir, prefix + '_%06d.' + ext);
  const listPath = path.join(job.tmpDir, prefix + '_' + Date.now() + '.txt');
  const useConcat = assets.length > 1;
  const args = ['-filter_threads', '1'];
  if (useConcat) {
    writeConcat(listPath, sourcePaths);
    args.push('-f', 'concat', '-safe', '0', '-i', listPath);
  } else {
    args.push('-i', sourcePaths[0]);
  }
  args.push('-fps_mode', 'vfr', '-vf', vf, '-frames:v', String(assets.length));
  args.push('-threads', '2');
  args.push.apply(args, codecArgs(caps, quality));
  args.push('-f', 'image2', pattern);
  try {
    await ffmpeg.start(args, {
      id: job.id + ':' + stage,
      onStderr: () => {},
    }).promise;
  } finally {
    try {
      fs.unlinkSync(listPath);
    } catch {}
  }
  const files = fs
    .readdirSync(outDir)
    .filter((name) => name.startsWith(prefix + '_') && name.endsWith('.' + ext))
    .sort();
  if (files.length !== assets.length) {
    throw new Error('FFmpeg 生成代理帧数不符：期望 ' + assets.length + '，实际 ' + files.length);
  }
  for (let i = 0; i < assets.length; i++) {
    const asset = assets[i];
    const target = path.join(outDir, asset.id + '.' + ext);
    fs.renameSync(path.join(outDir, files[i]), target);
  }
}

function groupBySource(assets, sourceFor) {
  const groups = new Map();
  for (const asset of assets) {
    const source = sourceFor(asset);
    const dims = asset.width && asset.height ? asset.width + 'x' + asset.height : 'unknown-' + asset.id;
    const key = [dims, source.kind].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ asset, source });
  }
  return [...groups.values()];
}

async function generate(job, assets, sourceFor, stage, vf, quality, caps, onProgress) {
  const ext = outputExt(caps);
  const outDir = stage === 'proxy' ? job.proxyDir : job.thumbDir;
  const prefix = stage === 'proxy' ? 'p' : 't';
  const groups = groupBySource(assets, sourceFor);
  for (const group of groups) {
    const first = group[0] && group[0].asset;
    const large =
      first &&
      (['tga', 'tif', 'tiff', 'exr', 'dpx'].includes(first.ext) ||
        (first.width && first.height && (first.width > 1920 || first.height > 1920)) ||
        Number(first.size) > 8 * 1024 * 1024);
    const chunks = chunk(group, large ? 4 : Math.min(CHUNK, 10));
    for (const part of chunks) {
      if (job.cancelled) throw Object.assign(new Error('已取消'), { code: 'CANCELLED' });
      const partAssets = part.map((x) => x.asset);
      const partSources = part.map((x) => x.source.path);
      const tag = stage + '_' + partAssets[0].id.slice(0, 8);
      await runGroup(job, stage, partAssets, partSources, outDir, tag, vf, caps, quality);
      for (const asset of partAssets) {
        const filePath = path.join(outDir, asset.id + '.' + ext);
        const url = media.registerFile(filePath).url;
        const fields =
          stage === 'proxy' ? { proxyUrl: url, proxyPath: filePath } : { thumbUrl: url, thumbPath: filePath };
        const update = sequences.setAssetUrls(job.sequence.id, asset.id, fields);
        // B6/B8：未注册的临时序列（如旧工程重开补建代理）不在 sequences 表里，仍上报同形更新，由 App 按 source.id 回填。
        onProgress(update || { assetId: asset.id, ...fields });
      }
    }
  }
}

async function start(sequence, settings, send) {
  if (jobs.has(sequence.id)) return jobs.get(sequence.id);
  const caps = await ffmpeg.capabilities().catch(() => null);
  if (!caps) {
    send('proxy:error', {
      sequenceId: sequence.id,
      message: '未找到可用 FFmpeg，缩略图/代理不可用；PNG/JPG 原图仍可播放。',
    });
    return null;
  }
  const base = cache.sequenceDir(sequence.id);
  const job = {
    id: 'proxy-' + sequence.id,
    sequence,
    cancelled: false,
    proxyDir: path.join(base, 'proxy'),
    thumbDir: path.join(base, 'thumb'),
    tmpDir: path.join(base, 'tmp'),
  };
  fs.rmSync(job.proxyDir, { recursive: true, force: true });
  fs.rmSync(job.thumbDir, { recursive: true, force: true });
  fs.rmSync(job.tmpDir, { recursive: true, force: true });
  fs.mkdirSync(job.proxyDir, { recursive: true });
  fs.mkdirSync(job.thumbDir, { recursive: true });
  fs.mkdirSync(job.tmpDir, { recursive: true });
  jobs.set(sequence.id, job);

  const mode = settings.performance.proxyMode || 'auto';
  const configuredEdge = Math.max(320, Number(settings.performance.proxyMaxEdge) || 1920);
  const maxEdge = configuredEdge;
  const quality = Math.max(1, Math.min(100, Number(settings.performance.proxyQuality) || 82));
  const assets = sequence.assets.slice();
  let proxyAssets;
  if (mode === 'all') proxyAssets = assets.slice();
  else if (mode === 'off') proxyAssets = [];
  else proxyAssets = assets.filter((a) => isLarge(a, maxEdge));

  const total = proxyAssets.length + assets.length;
  let done = 0;
  const updates = [];
  const flush = () => {
    if (updates.length) {
      send('proxy:updates', { sequenceId: sequence.id, updates: updates.splice(0) });
    }
  };
  const onProgress = (update) => {
    updates.push(update);
    done++;
    send('proxy:progress', { sequenceId: sequence.id, done, total });
    if (updates.length >= 8) flush();
  };

  send('proxy:progress', { sequenceId: sequence.id, done: 0, total });

  (async () => {
    try {
      if (proxyAssets.length) {
        await generate(
          job,
          proxyAssets,
          (asset) => ({ kind: 'original', path: asset.path }),
          'proxy',
          webpScale(maxEdge),
          quality,
          caps,
          onProgress,
        );
      }
      flush();
      const thumbAssets = assets;
      await generate(
        job,
        thumbAssets,
        (asset) => {
          const proxyName = asset.id + '.' + outputExt(caps);
          const proxyPath = path.join(job.proxyDir, proxyName);
          return fs.existsSync(proxyPath) ? { kind: 'proxy', path: proxyPath } : { kind: 'original', path: asset.path };
        },
        'thumb',
        "scale=w='min(240,iw)':h='min(240,ih)':force_original_aspect_ratio=decrease",
        75,
        caps,
        onProgress,
      );
      flush();
      if (!job.cancelled) send('proxy:done', { sequenceId: sequence.id, total, proxies: proxyAssets.length });
    } catch (err) {
      if (err.code === 'CANCELLED' || job.cancelled) {
        send('proxy:cancelled', { sequenceId: sequence.id });
      } else {
        send('proxy:error', { sequenceId: sequence.id, message: err.message || '代理生成失败' });
      }
    } finally {
      jobs.delete(sequence.id);
      try {
        fs.rmSync(job.tmpDir, { recursive: true, force: true });
      } catch {}
    }
  })();

  return job;
}

function cancel(sequenceId) {
  const job = jobs.get(sequenceId);
  if (!job) return;
  job.cancelled = true;
  ffmpeg.cancel(job.id + ':proxy');
  ffmpeg.cancel(job.id + ':thumb');
  jobs.delete(sequenceId);
}

module.exports = { start, cancel };
