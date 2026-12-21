import { useSyncExternalStore } from 'react';
import { dictionaries, zh } from './dictionaries';
import type { Locale } from './locale';
import { phrases } from './phrases';

const LOCALE_KEY = 'p12.locale';
const listeners = new Set<() => void>();
let current: Locale = (() => {
  const stored = window.localStorage.getItem(LOCALE_KEY);
  return stored === 'en-US' || stored === 'ja-JP' ? stored : 'zh-CN';
})();

export function translatePhrase(text: string): string {
  if (current === 'zh-CN') return text;
  const entry = phrases[text];
  if (entry) return current === 'ja-JP' ? entry.ja : entry.en;
  const prefixes: [string, string, string][] = [
    ['已导入视频：', 'Imported video: ', '動画を読み込みました：'],
    ['已导入音频：', 'Imported audio: ', '音声を読み込みました：'],
    ['已导入单张图片：', 'Imported image: ', '画像を読み込みました：'],
    ['已加入轨道：', 'Added to timeline: ', 'タイムラインに追加：'],
    ['已分离音频并加入音频轨：', 'Audio separated: ', '音声を分離しました：'],
    ['正在读取视频…', 'Reading video…', '動画を読み込み中…'],
    ['正在读取音频…', 'Reading audio…', '音声を読み込み中…'],
    ['正在读取图片…', 'Reading image…', '画像を読み込み中…'],
    ['正在扫描序列…', 'Scanning sequence…', '連番をスキャン中…'],
  ];
  for (const [zhPrefix, enPrefix, jaPrefix] of prefixes) {
    if (text.startsWith(zhPrefix)) {
      return (current === 'ja-JP' ? jaPrefix : enPrefix) + text.slice(zhPrefix.length);
    }
  }
  const patterns: [RegExp, (m: RegExpExecArray) => string, (m: RegExpExecArray) => string][] = [
    [/^第 (\d+) \/ (\d+) 帧$/, (m) => `Frame ${m[1]} / ${m[2]}`, (m) => `フレーム ${m[1]} / ${m[2]}`],
    [/^第 (\d+) 帧$/, (m) => `Frame ${m[1]}`, (m) => `フレーム ${m[1]}`],
    [
      /^(\d+) 个片段 · (\d+) 帧$/,
      (m) => `${m[1]} clips · ${m[2]} ${m[2] === '1' ? 'frame' : 'frames'}`,
      (m) => `${m[1]} クリップ · ${m[2]} フレーム`,
    ],
    [
      /^(\d+) 个片段 · (\d+) 条轨$/,
      (m) => `${m[1]} clips · ${m[2]} tracks`,
      (m) => `${m[1]} クリップ · ${m[2]} トラック`,
    ],
    [/^缩放 ([\d.]+)×$/, (m) => `Zoom ${m[1]}×`, (m) => `ズーム ${m[1]}×`],
    [/^(\d+) 条轨$/, (m) => `${m[1]} tracks`, (m) => `${m[1]} トラック`],
    [/^输出 (\d+)×(\d+)$/, (m) => `Output ${m[1]}×${m[2]}`, (m) => `出力 ${m[1]}×${m[2]}`],
    [/^共 (\d+) 帧$/, (m) => `${m[1]} frames total`, (m) => `全 ${m[1]} フレーム`],
    [/^已选 (\d+) \/ (\d+) 张$/, (m) => `${m[1]} / ${m[2]} selected`, (m) => `${m[1]} / ${m[2]} 選択`],
    [/^(\d+) 张 · (\d+)×(\d+)$/, (m) => `${m[1]} images · ${m[2]}×${m[3]}`, (m) => `${m[1]} 枚 · ${m[2]}×${m[3]}`],
    [/^(\d+) 个图层组$/, (m) => `${m[1]} layer groups`, (m) => `${m[1]} レイヤーグループ`],
    [/^(\d+) 到 (\d+)$/, (m) => `${m[1]}–${m[2]}`, (m) => `${m[1]}–${m[2]}`],
    [/^倒(\d+)$/, (m) => `${m[1]} from end`, (m) => `末尾から${m[1]}`],
    [/^(\d+) 帧$/, (m) => `${m[1]} ${m[1] === '1' ? 'frame' : 'frames'}`, (m) => `${m[1]} フレーム`],
    [/^格子 (\d+)$/, (m) => `Cell ${m[1]}`, (m) => `セル ${m[1]}`],
    [/^自动 · (.+)$/, (m) => `Auto · ${m[1]}`, (m) => `自動 · ${m[1]}`],
    [/^视频 (\d+)$/, (m) => `Video ${m[1]}`, (m) => `ビデオ ${m[1]}`],
    [/^音频 (\d+)$/, (m) => `Audio ${m[1]}`, (m) => `オーディオ ${m[1]}`],
  ];
  for (const [re, en, ja] of patterns) {
    const m = re.exec(text);
    if (m) return current === 'ja-JP' ? ja(m) : en(m);
  }
  const count = /^已导入 (\d+) 个视频$/.exec(text);
  if (count) return current === 'ja-JP' ? `${count[1]} 本の動画を読み込みました` : `Imported ${count[1]} video(s)`;
  return text;
}

export function getLocale(): Locale {
  return current;
}

export function setLocale(locale: string | undefined | null): void {
  const next: Locale = locale === 'en-US' || locale === 'ja-JP' ? locale : 'zh-CN';
  if (next === current) return;
  current = next;
  window.localStorage.setItem(LOCALE_KEY, next);
  listeners.forEach((listener) => listener());
}

export function t(key: string, vars?: Record<string, string | number>): string {
  const template = dictionaries[current][key] || zh[key] || key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_match, name) => String(vars[name] ?? ''));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, getLocale);
}

export function useT(): (key: string, vars?: Record<string, string | number>) => string {
  useLocale();
  return t;
}
