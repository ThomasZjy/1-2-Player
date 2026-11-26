#!/usr/bin/env node
'use strict';

/**
 * 内测反馈分诊：扫描 inbox 里的诊断包（zip），解出 manifest/日志/设置，
 * 生成一份中文问题清单写到 out/ 下，方便开发者直接看和回复用户。
 *
 * 用法：
 *   node tools/feedback-triage.mjs                 # 处理 inbox 全部新包
 *   node tools/feedback-triage.mjs --all           # 连同已处理过的再生成一次
 *   node tools/feedback-triage.mjs <zip 路径>      # 只处理指定包
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const FEEDBACK_DIR = process.env.PT_FEEDBACK_DIR || 'D:\\dsh-bin\\feedback';
const INBOX = path.join(FEEDBACK_DIR, 'inbox');
const OUT = path.join(FEEDBACK_DIR, 'out');
const STATE = path.join(FEEDBACK_DIR, 'processed.json');

// 首次运行时自动建目录，避免新机器上找不到路径
fs.mkdirSync(INBOX, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

function readZipEntries(buffer) {
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('不是有效的 zip（找不到 EOCD）');
  const total = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries = [];
  for (let i = 0; i < total; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.slice(offset + 46, offset + 46 + nameLength).toString('utf8');
    entries.push({ name, method, compressedSize, localOffset });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  for (const entry of entries) {
    const nameLength = buffer.readUInt16LE(entry.localOffset + 26);
    const extraLength = buffer.readUInt16LE(entry.localOffset + 28);
    const start = entry.localOffset + 30 + nameLength + extraLength;
    const body = buffer.slice(start, start + entry.compressedSize);
    entry.data = entry.method === 8 ? zlib.inflateRawSync(body) : body;
  }
  return entries;
}

function parseJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE, 'utf8'));
  } catch {
    return { processed: {} };
  }
}

function saveState(state) {
  fs.mkdirSync(FEEDBACK_DIR, { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
}

function shortPath(text) {
  return String(text).replace(/\\\\/g, '\\');
}

function analyzeArchive(file) {
  const buffer = fs.readFileSync(file);
  const entries = readZipEntries(buffer);
  const byName = new Map(entries.map((entry) => [entry.name.replace(/\\/g, '/'), entry]));
  const manifest = parseJson(byName.get('manifest.json')?.data.toString('utf8'));
  const settings = parseJson(byName.get('settings.json')?.data.toString('utf8'));
  const project = parseJson(byName.get('project.json')?.data.toString('utf8'));
  const logText = byName.get('logs/error.log')?.data.toString('utf8') || '';
  const lines = logText.split(/\r?\n/).filter(Boolean);
  const errors = [];
  const warnings = [];
  for (const line of lines) {
    let record = null;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (record.level === 'error') errors.push(record);
    else if (record.level === 'warn') warnings.push(record);
  }
  return { file, entries, manifest, settings, project, errors, warnings, logLines: lines.length };
}

function describeError(record) {
  const detail = record.error && (record.error.message || record.error.stack)
    ? String(record.error.message || record.error.stack).split('\n')[0]
    : '';
  const extra = record.message ? ` ${record.message}` : '';
  const code = record.code || record.error?.code;
  return `${record.operation || record.operation === '' ? record.operation : '?'}${code ? ` [${code}]` : ''}${extra}${detail ? ` — ${detail}` : ''}（${record.time}）`;
}

function renderReport(items) {
  const lines = [];
  lines.push('# 内测反馈分诊');
  lines.push('');
  lines.push(`生成时间：${new Date().toISOString()}`);
  lines.push(`诊断包：${items.length} 个`);
  lines.push('');
  items.forEach((item, index) => {
    const { manifest, settings, project, errors, warnings } = item.analysis;
    lines.push(`## ${index + 1}. ${path.basename(item.file)}`);
    lines.push('');
    if (manifest) {
      lines.push(`- 版本：${manifest.app?.version || '?'}（packaged=${manifest.app?.packaged}，Electron ${manifest.app?.electron}）`);
      lines.push(`- 系统：Windows ${manifest.system?.osVersion} / ${manifest.system?.arch} / CPU ${(manifest.system?.cpu || '').trim()} / 内存 ${manifest.system?.memoryGB} GB`);
      const gpu = manifest.gpu?.devices?.map((device) => `0x${Number(device.vendor).toString(16)}:0x${Number(device.device).toString(16)}`).join(', ');
      lines.push(`- GPU：${gpu || '未知'}`);
      lines.push(`- FFmpeg：${manifest.ffmpeg?.nvenc ? 'NVENC 可用' : 'NVENC 不可用'} / ${(manifest.ffmpeg?.version || '').split('\n')[0] || '?'}`);
      if (manifest.display) lines.push(`- 窗口：${manifest.display.width}×${manifest.display.height} @${manifest.display.dpr || 1}x`);
    } else {
      lines.push('- 缺少 manifest.json（可能不是本程序生成的诊断包）');
    }
    if (project) {
      lines.push(`- 工程：${project.fps || '?'} fps / ${project.size || '?'} / ${project.duration || 0} 帧 / 轨道 ${(project.tracks || []).length} 条`);
      const clipTypes = (project.clips || []).reduce((acc, clip) => {
        acc[clip.type] = (acc[clip.type] || 0) + 1;
        return acc;
      }, {});
      lines.push(`- 片段：${Object.entries(clipTypes).map(([type, count]) => `${type}×${count}`).join('，') || '无'}`);
    }
    if (settings) {
      lines.push(`- 关键设置：语言 ${settings.language} / 导出管线 ${settings.export?.pipeline || 'auto'} / MOV CRF ${settings.export?.movCrf ?? '-'} / Maya ${settings.maya?.enabled ? '开启' : '关闭'}`);
    }
    lines.push(`- 日志：${item.analysis.logLines} 行，错误 ${errors.length} 条，警告 ${warnings.length} 条`);
    if (errors.length) {
      lines.push('');
      lines.push('### 错误（最近 12 条）');
      for (const record of errors.slice(-12)) lines.push(`- ${describeError(record)}`);
    }
    lines.push('');
  });
  return lines.join('\n');
}

function main() {
  fs.mkdirSync(INBOX, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  const state = loadState();
  const args = process.argv.slice(2);
  const explicit = args.find((arg) => !arg.startsWith('--'));
  const reprocess = args.includes('--all');

  let files = [];
  if (explicit) {
    files = [path.resolve(explicit)];
  } else {
    files = fs
      .readdirSync(INBOX)
      .filter((name) => /\.zip$/i.test(name))
      .map((name) => path.join(INBOX, name))
      .filter((file) => reprocess || !state.processed[path.basename(file)]);
  }

  if (!files.length) {
    console.log('inbox 里没有新的诊断包。');
    return;
  }

  const items = [];
  for (const file of files) {
    try {
      items.push({ file, analysis: analyzeArchive(file) });
    } catch (error) {
      console.log(`跳过 ${path.basename(file)}：${error.message}`);
    }
  }
  const report = renderReport(items);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '-').slice(0, 19);
  const reportFile = path.join(OUT, `反馈清单-${stamp}.md`);
  fs.writeFileSync(reportFile, report);
  for (const item of items) state.processed[path.basename(item.file)] = new Date().toISOString();
  saveState(state);

  console.log(`已处理 ${items.length} 个诊断包`);
  console.log(`清单：${reportFile}`);
  for (const item of items) {
    const { manifest, errors } = item.analysis;
    console.log(`- ${path.basename(item.file)}：版本 ${manifest?.app?.version || '?'}，错误 ${errors.length} 条`);
  }
}

main();
