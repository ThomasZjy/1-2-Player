'use strict';

// P4-3 S2：导出计划与帧导出域（从 main/p1.js 拆出；公开出口经 ../p1.js 桶）。

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ffmpeg = require('../ffmpeg');
const cache = require('../cache');
const logger = require('../logger');
const sequenceNaming = require('../../shared/sequenceNaming');

const { safeName, assertWritableTarget } = require('./common');

const activeExports = new Map();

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

function resolveSequenceExportPlan(payload) {
  const format = payload.format === 'exr' ? 'exr' : payload.format === 'tiff' ? 'tiff' : 'png';
  const originalNames = Array.isArray(payload.names) ? payload.names.map((name) => String(name)) : [];
  const count = Math.max(1, Math.floor(Number(payload.totalFrames) || 0) || originalNames.length || 1);
  const naming = payload.sequenceNaming
    ? sequenceNaming.normalizeSequenceNaming(payload.sequenceNaming)
    : originalNames.length
      ? 'original'
      : 'legacy';
  const base = sequenceNaming.safeSequenceBase(payload.base || payload.name || '');
  const names = sequenceNaming.buildSequenceFilenames({ mode: naming, base, originalNames, count, format });
  const layout = payload.sequenceLayout === 'subfolder' ? 'subfolder' : 'direct';
  const baseDir = path.resolve(String(payload.outputPath || ''));
  const outDir =
    layout === 'subfolder'
      ? path.join(
          baseDir,
          sequenceNaming.sequenceFolderName({
            format,
            projectName: payload.name || 'sequence',
            stamp: payload.folderStamp ? String(payload.folderStamp) : timestamp(),
          }),
        )
      : baseDir;
  const conflicts = names.filter((name) => fs.existsSync(path.join(outDir, name)));
  return { format, naming, layout, base, names, count, outDir, conflicts, writeCsv: payload.sequenceCsv === true };
}

function previewSequenceExport(payload) {
  const plan = resolveSequenceExportPlan(payload || {});
  return {
    outDir: plan.outDir,
    layout: plan.layout,
    naming: plan.naming,
    count: plan.count,
    first: plan.names[0] || '',
    last: plan.names[plan.names.length - 1] || '',
    conflictCount: plan.conflicts.length,
    conflicts: plan.conflicts.slice(0, 20),
    csv: plan.writeCsv,
    csvName: plan.writeCsv ? 'frame_map.csv' : '',
  };
}

function beginFrameExport(payload) {
  const id = crypto.randomUUID();
  const sequence = payload.format === 'png' || payload.format === 'exr' || payload.format === 'tiff';
  const format = sequence
    ? payload.format
    : payload.format === 'mp4'
      ? 'mp4'
      : payload.format === 'dnxhr'
        ? 'dnxhr'
        : 'mov';
  const outputPath = assertWritableTarget(payload.outputPath, sequence);
  let plan = null;
  if (sequence) {
    plan = resolveSequenceExportPlan({ ...payload, outputPath });
    if (plan.conflicts.length) {
      const error = new Error(
        '目标目录已存在 ' +
          plan.conflicts.length +
          ' 个同名序列帧（例如 ' +
          plan.conflicts[0] +
          '）。为避免覆盖已取消，请更换目录、命名方式或改用“新建子文件夹”。',
      );
      error.code = 'SEQUENCE_CONFLICT';
      throw error;
    }
  }
  const dir = cache.ensure(path.join('p1-export', id));
  const framesDir = path.join(dir, 'frames');
  fs.rmSync(framesDir, { recursive: true, force: true });
  fs.mkdirSync(framesDir, { recursive: true });
  logger.info('export.begin', {
    jobId: id,
    format,
    outputPath,
    sequenceNaming: plan ? plan.naming : undefined,
    sequenceLayout: plan ? plan.layout : undefined,
    sequenceOutDir: plan ? plan.outDir : undefined,
    sequenceCsv: plan ? plan.writeCsv : undefined,
    width: Number(payload.width) || 1920,
    height: Number(payload.height) || 1080,
    fps: payload.fps || '24',
    audioItems: Array.isArray(payload.audioPlan)
      ? payload.audioPlan.map((item) => ({
          path: item.path,
          kind: item.kind,
          delay: item.delaySeconds,
          duration: item.durationSeconds,
          start: item.sourceStartSeconds,
          gain: item.gain,
        }))
      : [],
  });
  activeExports.set(id, {
    id,
    dir,
    framesDir,
    width: Number(payload.width) || 1920,
    height: Number(payload.height) || 1080,
    fps: payload.fps || '24',
    fpsValue: Math.max(1, Number(payload.fpsValue) || 24),
    audioPlan: Array.isArray(payload.audioPlan) ? payload.audioPlan : [],
    crf: Math.max(0, Math.min(51, Number(payload.crf) || 18)),
    preset: String(payload.preset || 'medium'),
    codec: payload.codec === 'prores' ? 'prores' : payload.codec === 'dnxhr' ? 'dnxhr' : 'h264',
    proresProfile: String(payload.proresProfile || 'hq'),
    includeAudio: payload.includeAudio !== false,
    names: Array.isArray(payload.names) ? payload.names.map((name) => String(name)) : null,
    format,
    outputPath,
    name: safeName(payload.name),
    sequenceNaming: plan ? plan.naming : null,
    sequenceLayout: plan ? plan.layout : null,
    sequenceOutDir: plan ? plan.outDir : null,
    sequenceNames: plan ? plan.names : null,
    sequenceCsv: plan ? plan.writeCsv : false,
    sequenceBase: plan ? plan.base : null,
    startedAt: Date.now(),
  });
  return { jobId: id };
}

function writeFrame(jobId, index, data) {
  const job = activeExports.get(jobId);
  if (!job) throw new Error('导出任务不存在');
  const file = path.join(job.framesDir, 'frame_' + String(index).padStart(6, '0') + '.png');
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
  if (!buffer.length) throw new Error('空帧数据');
  fs.writeFileSync(file, buffer);
  return true;
}

async function finishFrameExport(jobId, count) {
  const job = activeExports.get(jobId);
  if (!job) throw new Error('导出任务不存在');
  const frames = fs
    .readdirSync(job.framesDir)
    .filter((n) => /^frame_\d+\.png$/.test(n))
    .sort();
  if (!frames.length) throw new Error('没有收到任何帧');
  const total = Number(count) || frames.length;
  if (frames.length !== total) throw new Error('导出帧数不完整：期望 ' + total + '，实际 ' + frames.length);
  logger.info('export.finish.start', {
    jobId,
    total,
    format: job.format,
    outputPath: job.outputPath,
    audioItems: job.audioPlan.length,
  });
  try {
    if (job.format === 'mov' || job.format === 'mp4' || job.format === 'dnxhr') {
      let output = job.outputPath;
      if (!/\.(mov|mp4|mxf)$/i.test(output))
        output += job.format === 'mp4' ? '.mp4' : job.format === 'dnxhr' ? '.mxf' : '.mov';
      fs.mkdirSync(path.dirname(output), { recursive: true });
      // FFmpeg 写缓存目录会被 Windows 拦截；临时文件放到目标目录，成功后由 Node 改名。
      const partName = `.p12-tmp-${job.id}.${job.format === 'mp4' ? 'mp4' : job.format === 'dnxhr' ? 'mxf' : 'mov'}`;
      const part = path.join(path.dirname(output), partName);
      if (fs.existsSync(part)) fs.unlinkSync(part);
      const totalSeconds = Math.max(0.001, total / Math.max(1, job.fpsValue || 24));
      let audioPlan = Array.isArray(job.audioPlan) ? job.audioPlan.slice() : [];
      const checks = await Promise.all(
        audioPlan.map(async (item) => {
          if (!item.path || !fs.existsSync(item.path)) return false;
          if (item.kind === 'video') {
            const info = await ffmpeg.probe(item.path);
            return !!info.hasAudio;
          }
          return true;
        }),
      );
      audioPlan = audioPlan.filter((_, index) => checks[index]);

      const args = ['-framerate', String(job.fps), '-i', path.join(job.framesDir, 'frame_%06d.png')];
      if (!job.includeAudio) audioPlan = [];
      for (const item of audioPlan) args.push('-i', item.path);
      const silentInputIndex = audioPlan.length + 1;
      if (job.includeAudio && !audioPlan.length) {
        args.push(
          '-f',
          'lavfi',
          '-t',
          totalSeconds.toFixed(6),
          '-i',
          'anullsrc=channel_layout=stereo:sample_rate=48000',
        );
      }

      const prores = job.codec === 'prores';
      const dnxhr = job.codec === 'dnxhr';
      const pixelFormat = prores
        ? job.proresProfile === '4444'
          ? 'yuv444p10le'
          : 'yuv422p10le'
        : dnxhr
          ? 'yuv422p10le'
          : 'yuv420p';
      const filters = [`[0:v]pad=ceil(iw/2)*2:ceil(ih/2)*2,format=${pixelFormat}[v]`];
      const labels = [];
      let maxGain = 0;
      audioPlan.forEach((item, index) => {
        const input = index + 1;
        const sourceStart = Math.max(0, Number(item.sourceStartSeconds) || 0);
        const duration = Math.max(0.001, Number(item.durationSeconds) || 0);
        const delayMs = Math.max(0, Math.round((Number(item.delaySeconds) || 0) * 1000));
        const gain = Math.max(0, Number(item.gain) || 1);
        maxGain = Math.max(maxGain, gain);
        const sourceEnd = sourceStart + duration;
        const fadeIn = Math.max(0, Number(item.fadeInDuration) || 0);
        const fadeOut = Math.max(0, Number(item.fadeOutDuration) || 0);
        const fadeOutStart = Math.max(0, Number(item.fadeOutStart) || 0);
        let chain =
          `[${input}:a:0]atrim=start=${sourceStart.toFixed(6)}:end=${sourceEnd.toFixed(6)},` +
          'asetpts=PTS-STARTPTS,' +
          'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,' +
          `volume=${gain.toFixed(4)},`;
        if (fadeIn > 0.001)
          chain += `afade=t=in:st=0:d=${fadeIn.toFixed(6)}${item.fadeInCurve === 'qsin' ? ':curve=qsin' : ''},`;
        if (fadeOut > 0.001)
          chain += `afade=t=out:st=${fadeOutStart.toFixed(6)}:d=${fadeOut.toFixed(6)}${item.fadeOutCurve === 'qsin' ? ':curve=qsin' : ''},`;
        chain += `adelay=delays=${delayMs}:all=1[a${index}]`;
        filters.push(chain);
        labels.push(`[a${index}]`);
      });

      let audioOut = null;
      if (!job.includeAudio) {
        audioOut = null;
      } else if (!labels.length) {
        filters.push(`[${silentInputIndex}:a]atrim=0:${totalSeconds.toFixed(6)},asetpts=PTS-STARTPTS[aout]`);
        audioOut = '[aout]';
      } else if (labels.length === 1) {
        const head = maxGain > 1 ? `${labels[0]}alimiter=limit=0.95,` : labels[0];
        filters.push(`${head}apad=whole_dur=${totalSeconds.toFixed(6)},atrim=0:${totalSeconds.toFixed(6)}[aout]`);
        audioOut = '[aout]';
      } else {
        filters.push(
          `${labels.join('')}amix=inputs=${labels.length}:duration=longest:dropout_transition=0:normalize=0,` +
            `alimiter=limit=0.95,apad=whole_dur=${totalSeconds.toFixed(6)},atrim=0:${totalSeconds.toFixed(6)}[aout]`,
        );
        audioOut = '[aout]';
      }

      const audioArgs = job.includeAudio
        ? dnxhr
          ? ['-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2']
          : ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2']
        : ['-an'];
      const tagArgs = prores ? ['-vendor', 'apl0'] : dnxhr ? [] : ['-tag:v', 'avc1'];
      const caps = prores ? {} : await ffmpeg.capabilities().catch(() => ({}));
      const buildCodec = (useNvenc) => {
        if (dnxhr) {
          return ['-c:v', 'dnxhd', '-profile:v', 'dnxhr_hqx'];
        }
        if (prores) {
          return [
            '-c:v',
            'prores_ks',
            '-profile:v',
            job.proresProfile === 'proxy'
              ? '0'
              : job.proresProfile === 'lt'
                ? '1'
                : job.proresProfile === 'standard'
                  ? '2'
                  : job.proresProfile === '4444'
                    ? '4'
                    : '3',
          ];
        }
        if (useNvenc) {
          return [
            '-c:v',
            'h264_nvenc',
            '-preset',
            'p5',
            '-tune',
            'hq',
            '-rc',
            'vbr',
            '-cq',
            String(job.crf == null ? 18 : job.crf),
            '-b:v',
            '0',
            '-spatial-aq',
            '1',
            '-threads',
            '0',
          ];
        }
        return [
          '-c:v',
          'libx264',
          '-preset',
          job.preset || 'medium',
          '-crf',
          String(job.crf == null ? 18 : job.crf),
          '-threads',
          '0',
        ];
      };
      const runEncode = async (useNvenc) => {
        const encodedArgs = [
          ...args,
          '-filter_complex',
          filters.join(';'),
          '-map',
          '[v]',
          ...(audioOut ? ['-map', audioOut] : []),
          '-frames:v',
          String(total),
          '-t',
          totalSeconds.toFixed(6),
          ...buildCodec(useNvenc),
          '-pix_fmt',
          pixelFormat,
          ...(job.format === 'mov' || job.format === 'mp4' ? ['-movflags', '+faststart'] : []),
          ...audioArgs,
          ...tagArgs,
          '-colorspace',
          'bt709',
          '-color_primaries',
          'bt709',
          '-color_trc',
          'bt709',
          '-f',
          job.format === 'mp4' ? 'mp4' : job.format === 'dnxhr' ? 'mxf' : 'mov',
          part,
        ];
        await ffmpeg.run(encodedArgs, { id: 'p1-export-' + job.id });
      };
      let usedNvenc = !prores && !dnxhr && !!caps.h264_nvenc && process.env.PT_FORCE_LIBX264 !== '1';
      try {
        await runEncode(usedNvenc);
      } catch (err) {
        if (!usedNvenc) throw err;
        logger.info('export.nvenc.fallback', {
          jobId,
          reason: err && err.message ? String(err.message).slice(0, 400) : String(err),
        });
        try {
          fs.rmSync(part, { force: true });
        } catch {}
        usedNvenc = false;
        await runEncode(false);
      }
      logger.info('export.encoder', {
        jobId,
        codec: prores ? 'prores' : dnxhr ? 'dnxhr' : usedNvenc ? 'h264_nvenc' : 'libx264',
      });
      try {
        fs.copyFileSync(part, output);
        logger.info('export.copy.ok', { from: part, to: output });
      } catch (err) {
        const reason = err && err.code ? `${err.code}: ${err.message}` : String(err);
        logger.error('export.copy', err, { from: part, to: output });
        const error = new Error(
          `无法写入导出路径：${output}\n${reason}\n请确认目标文件夹可写；Windows“受控文件夹访问”可能拦截未签名程序，请允许 1-2-Player 或改存到文档/视频文件夹。`,
        );
        error.code = err && err.code ? err.code : 'COPY_FAILED';
        throw error;
      } finally {
        try {
          fs.unlinkSync(part);
        } catch {}
      }

      const actual = await ffmpeg.countFrames(output);
      const info = await ffmpeg.probe(output);
      const decodedAudio = await ffmpeg.audioDuration(output);
      const videoSeconds = total / Math.max(1, job.fpsValue || 24);
      const audioSeconds = decodedAudio == null ? info.duration || 0 : decodedAudio;
      const deltaSeconds = Math.abs(audioSeconds - videoSeconds);
      const tolerance = Math.max(0.12, 2 / Math.max(1, job.fpsValue || 24));
      // 工程本身没有可用音频（无音频源、全部静音或未勾选音频）时，导出无声视频是正常结果，不应判失败。
      const expectAudio = !!job.includeAudio && Array.isArray(job.audioPlan) && job.audioPlan.length > 0;
      const validation = {
        ok: !!info.hasVideo && actual === total && deltaSeconds <= tolerance && (!expectAudio || !!info.hasAudio),
        hasVideo: !!info.hasVideo,
        hasAudio: !!info.hasAudio,
        expectedAudio: expectAudio,
        videoFrames: actual == null ? 0 : actual,
        expectedFrames: total,
        videoSeconds,
        audioSeconds,
        deltaSeconds,
        audioCodec: info.audioCodec,
        sampleRate: info.sampleRate,
        channels: info.channels,
        message: !info.hasAudio
          ? expectAudio
            ? '缺少音频流'
            : '已导出无声视频（工程中没有可用音频）'
          : actual !== total
            ? `视频帧数 ${actual} ≠ ${total}`
            : deltaSeconds > tolerance
              ? `音视频时长差 ${deltaSeconds.toFixed(3)}s 超出容差 ${tolerance.toFixed(3)}s`
              : '音视频流、帧数与实际解码时长检查通过',
      };
      return { outputPath: output, frames: actual == null ? total : actual, expected: total, validation };
    }
    if (job.format === 'exr' || job.format === 'tiff') {
      const label = job.format === 'exr' ? 'EXR' : 'TIFF';
      const ext = job.format === 'exr' ? 'exr' : 'tif';
      const outDir = job.sequenceOutDir || job.outputPath;
      const converted = path.join(job.outputPath, '.p12-tmp-' + job.id);
      fs.mkdirSync(converted, { recursive: true });
      fs.mkdirSync(outDir, { recursive: true });
      const inputPattern = path.join(job.framesDir, 'frame_%06d.png').replace(/\\/g, '/');
      const outputPattern = path.join(converted, 'out_%06d.' + ext).replace(/\\/g, '/');
      const codec = job.format === 'exr' ? 'exr' : 'tiff';
      const pixFmt = job.format === 'exr' ? 'gbrpf32le' : 'rgb48le';
      await ffmpeg.run([
        '-framerate',
        String(job.fpsValue || 24),
        '-i',
        inputPattern,
        '-frames:v',
        String(frames.length),
        '-c:v',
        codec,
        '-pix_fmt',
        pixFmt,
        outputPattern,
      ]);
      try {
        const names = Array.isArray(job.sequenceNames) ? job.sequenceNames : [];
        if (names.length !== frames.length)
          throw new Error(
            '导出命名计划与帧数不一致：期望 ' + frames.length + ' 个文件名，实际 ' + names.length + ' 个',
          );
        for (let i = 0; i < frames.length; i++) {
          const from = path.join(converted, 'out_' + String(i + 1).padStart(6, '0') + '.' + ext);
          fs.copyFileSync(from, path.join(outDir, names[i]));
        }
        if (job.sequenceCsv)
          fs.writeFileSync(path.join(outDir, 'frame_map.csv'), sequenceNaming.buildSequenceManifest(names), 'utf8');
      } finally {
        try {
          fs.rmSync(converted, { recursive: true, force: true });
        } catch {}
      }
      return {
        outputPath: outDir,
        frames: frames.length,
        expected: total,
        naming: job.sequenceNaming,
        layout: job.sequenceLayout,
        csvWritten: !!job.sequenceCsv,
      };
    }
    const outDir = job.sequenceOutDir || job.outputPath;
    fs.mkdirSync(outDir, { recursive: true });
    const names = Array.isArray(job.sequenceNames) ? job.sequenceNames : [];
    if (names.length !== frames.length)
      throw new Error('导出命名计划与帧数不一致：期望 ' + frames.length + ' 个文件名，实际 ' + names.length + ' 个');
    for (let i = 0; i < frames.length; i++) {
      fs.copyFileSync(path.join(job.framesDir, frames[i]), path.join(outDir, names[i]));
    }
    if (job.sequenceCsv)
      fs.writeFileSync(path.join(outDir, 'frame_map.csv'), sequenceNaming.buildSequenceManifest(names), 'utf8');
    return {
      outputPath: outDir,
      frames: frames.length,
      expected: total,
      naming: job.sequenceNaming,
      layout: job.sequenceLayout,
      csvWritten: !!job.sequenceCsv,
    };
  } finally {
    activeExports.delete(jobId);
    try {
      fs.rmSync(job.dir, { recursive: true, force: true });
    } catch {}
  }
}

function cancelFrameExport(jobId) {
  const job = activeExports.get(jobId);
  if (!job) return false;
  activeExports.delete(jobId);
  try {
    fs.rmSync(job.dir, { recursive: true, force: true });
  } catch {}
  return true;
}

module.exports = {
  beginFrameExport,
  previewSequenceExport,
  writeFrame,
  finishFrameExport,
  cancelFrameExport,
};
