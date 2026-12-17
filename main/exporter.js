'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ffmpeg = require('./ffmpeg');
const sequences = require('./sequences');
const model = require('../shared/model');
const cache = require('./cache');

const active = new Map();

function sanitize(name) {
  return (
    String(name)
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 80) || 'sequence'
  );
}

function timestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return (
    d.getFullYear() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    '_' +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds())
  );
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function even(n) {
  return Math.max(2, Math.round(Number(n) / 2) * 2);
}

async function makeBlackPng(filePath, width, height) {
  await ffmpeg.run([
    '-f',
    'lavfi',
    '-i',
    'color=c=black:s=' + width + 'x' + height + ':r=1',
    '-frames:v',
    '1',
    '-c:v',
    'png',
    '-pix_fmt',
    'rgb24',
    filePath,
  ]);
}

function buildList(filePath, plan, fps, blackPath) {
  const lines = ['ffconcat version 1.0'];
  const duration = (1 / fps.value).toFixed(9);
  for (const item of plan) {
    const source = item.asset && fs.existsSync(item.asset.path) ? item.asset.path : blackPath;
    lines.push("file '" + model.escapeConcatPath(source) + "'");
    lines.push('duration ' + duration);
  }
  fs.writeFileSync(filePath, lines.join('\n') + '\n', 'utf8');
}

async function exportMov(job, sequence, plan, fps, outputPath, options, send) {
  const width = even(sequence.width || 1920);
  const height = even(sequence.height || 1080);
  const tmpDir = ensureDir(path.join(cache.root(), 'export', job.id));
  const blackPath = path.join(tmpDir, 'black.png');
  const listPath = path.join(tmpDir, 'frames.txt');
  const partPath = outputPath + '.part.mov';
  await makeBlackPng(blackPath, width, height);
  buildList(listPath, plan, fps, blackPath);
  const crf = Math.max(0, Math.min(51, Number(options.crf) || 18));
  const preset = [
    'ultrafast',
    'superfast',
    'veryfast',
    'faster',
    'fast',
    'medium',
    'slow',
    'slower',
    'veryslow',
  ].includes(options.preset)
    ? options.preset
    : 'medium';
  const filter =
    '[0:v]scale=' +
    width +
    ':' +
    height +
    ':force_original_aspect_ratio=decrease,' +
    'pad=' +
    width +
    ':' +
    height +
    ':(ow-iw)/2:(oh-ih)/2:color=black@0,format=rgba[fg];' +
    '[1:v][fg]overlay=format=auto,format=yuv420p[v]';
  const args = [
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    listPath,
    '-f',
    'lavfi',
    '-i',
    'color=c=black:s=' + width + 'x' + height + ':r=' + fps.arg,
    '-filter_complex',
    filter,
    '-map',
    '[v]',
    '-c:v',
    'libx264',
    '-preset',
    preset,
    '-crf',
    String(crf),
    '-r',
    fps.arg,
    '-fps_mode',
    'cfr',
    '-frames:v',
    String(plan.length),
    '-movflags',
    '+faststart',
    '-an',
    '-tag:v',
    'avc1',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-f',
    'mov',
    partPath,
  ];
  try {
    const ffJob = ffmpeg.start(args, {
      id: job.id,
      onProgress: (p) => {
        if (p.frame != null)
          send('export:progress', {
            jobId: job.id,
            frame: p.frame,
            total: plan.length,
            percent: Math.min(100, Math.round((p.frame / plan.length) * 100)),
          });
      },
    });
    await ffJob.promise;
    if (job.cancelled) throw Object.assign(new Error('已取消'), { code: 'CANCELLED' });
    if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
    fs.renameSync(partPath, outputPath);
    const count = await ffmpeg.countFrames(outputPath);
    send('export:done', {
      jobId: job.id,
      format: 'mov',
      outputPath,
      frames: count,
      expected: plan.length,
      warning:
        count != null && count !== plan.length
          ? '导出帧数与时间线不一致：期望 ' + plan.length + '，实际 ' + count
          : null,
    });
  } catch (err) {
    try {
      fs.unlinkSync(partPath);
    } catch {}
    throw err;
  } finally {
    try {
      fs.unlinkSync(listPath);
    } catch {}
    try {
      fs.unlinkSync(blackPath);
    } catch {}
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

function targetName(item, index, plan, used) {
  const slot = item.slot;
  let base;
  if (item.missing || !item.asset) {
    base = 'missing_' + String(slot.frameNumber).padStart(4, '0');
  } else {
    base = model.baseOf(item.asset.name);
    if (slot.hold > 1) base += '_f' + String(item.timelineFrame).padStart(6, '0');
  }
  let name = base + '.png';
  if (used.has(name)) {
    let i = 2;
    while (used.has(base + '_' + i + '.png')) i++;
    name = base + '_' + i + '.png';
  }
  used.add(name);
  return name;
}

async function exportPng(job, sequence, plan, fps, outputPath, options, send) {
  const width = even(sequence.width || 1920);
  const height = even(sequence.height || 1080);
  const baseDir = ensureDir(outputPath);
  const outDir = ensureDir(path.join(baseDir, 'PNG_' + sanitize(sequence.name) + '_' + timestamp()));
  const tmpDir = ensureDir(path.join(cache.root(), 'export', job.id));
  const blackPath = path.join(tmpDir, 'black.png');
  const listPath = path.join(tmpDir, 'frames.txt');
  await makeBlackPng(blackPath, width, height);
  buildList(listPath, plan, fps, blackPath);
  const startNumber = plan.length ? plan[0].timelineFrame : 1;
  const pattern = path.join(outDir, 'frame_%06d.png');
  const args = [
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    listPath,
    '-fps_mode',
    'passthrough',
    '-frames:v',
    String(plan.length),
    '-c:v',
    'png',
    '-pix_fmt',
    'rgba',
    '-f',
    'image2',
    '-start_number',
    String(startNumber),
    pattern,
  ];
  try {
    const ffJob = ffmpeg.start(args, {
      id: job.id,
      onProgress: (p) => {
        if (p.frame != null)
          send('export:progress', {
            jobId: job.id,
            frame: p.frame,
            total: plan.length,
            percent: Math.min(100, Math.round((p.frame / plan.length) * 100)),
          });
      },
    });
    await ffJob.promise;
    if (job.cancelled) throw Object.assign(new Error('已取消'), { code: 'CANCELLED' });
    let files = fs
      .readdirSync(outDir)
      .filter((n) => /^frame_\d+\.png$/.test(n))
      .sort();
    if (files.length !== plan.length) {
      throw new Error('PNG 导出帧数不符：期望 ' + plan.length + '，实际 ' + files.length);
    }
    const manifest = ['输出文件,时间线帧,源文件,源帧号,持续帧数'];
    if (options.naming === 'original') {
      const used = new Set();
      for (let i = 0; i < files.length; i++) {
        const item = plan[i];
        const to = targetName(item, i, plan, used);
        fs.renameSync(path.join(outDir, files[i]), path.join(outDir, to));
        manifest.push(
          [
            to,
            item.timelineFrame,
            item.asset ? item.asset.name : '（缺帧）',
            item.slot.frameNumber,
            item.slot.hold,
          ].join(','),
        );
      }
    } else {
      for (let i = 0; i < files.length; i++) {
        const item = plan[i];
        manifest.push(
          [
            files[i],
            item.timelineFrame,
            item.asset ? item.asset.name : '（缺帧）',
            item.slot.frameNumber,
            item.slot.hold,
          ].join(','),
        );
      }
    }
    const manifestPath = path.join(outDir, 'frame_map.csv');
    fs.writeFileSync(manifestPath, '\ufeff' + manifest.join('\r\n') + '\r\n', 'utf8');
    send('export:done', {
      jobId: job.id,
      format: 'png',
      outputPath: outDir,
      frames: files.length,
      expected: plan.length,
      warning: null,
    });
  } finally {
    try {
      fs.unlinkSync(listPath);
    } catch {}
    try {
      fs.unlinkSync(blackPath);
    } catch {}
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

function start(payload, send) {
  const sequence = sequences.get(payload.sequenceId);
  if (!sequence) return { error: '序列不存在，请重新导入' };
  const fps = model.parseFps(payload.fps || sequence.fps);
  const timeline = model.buildTimeline(sequence, payload.holds || {});
  const range = model.resolveRange(payload.rangeMode || 'all', timeline, {
    loop: payload.loop,
    selection: new Set(payload.selection || []),
  });
  if (range.error) return { error: range.error };
  const plan = model.buildExportPlan(timeline, range);
  if (!plan.length) return { error: '导出范围为 0 帧' };
  const jobId = crypto.randomUUID();
  const job = { id: jobId, cancelled: false, sequenceId: sequence.id };
  active.set(jobId, job);
  const options = payload.options || {};
  const outputPath = path.resolve(String(payload.outputPath || ''));
  if (!outputPath) return { error: '请选择导出路径' };

  (async () => {
    try {
      if (payload.format === 'png') {
        await exportPng(job, sequence, plan, fps, outputPath, options, send);
      } else {
        let movPath = outputPath;
        if (!/\.mov$/i.test(movPath)) movPath += '.mov';
        ensureDir(path.dirname(movPath));
        await exportMov(job, sequence, plan, fps, movPath, options, send);
      }
    } catch (err) {
      if (job.cancelled || err.code === 'CANCELLED') {
        send('export:cancelled', { jobId });
      } else {
        send('export:error', { jobId, message: err.message || '导出失败' });
      }
    } finally {
      active.delete(jobId);
    }
  })();

  return { jobId, total: plan.length, start: range.start, end: range.end };
}

function cancel(jobId) {
  const job = active.get(jobId);
  if (!job) return;
  job.cancelled = true;
  ffmpeg.cancel(jobId);
}

module.exports = { start, cancel };
