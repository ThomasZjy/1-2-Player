'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('App 内 window.api 仅剩 12 个事件订阅 + 1 个守卫，并可静态核对计数', () => {
  const app = read('src-react/App.tsx');
  const total = (app.match(/window\.api/g) || []).length;
  assert.ok(total <= 30, 'App window.api 数应 <=30，实际 ' + total);
  const lines = app.split(/\r?\n/).filter((line) => line.includes('window.api'));
  for (const line of lines) {
    assert.match(line, /^\s*(if \(!window\.api\) return;|const off\w+ = window\.api\.on\()/, line);
  }
  assert.strictEqual((app.match(/window\.api\.on\(/g) || []).length, 12);
  assert.strictEqual((app.match(/if \(!window\.api\) return;/g) || []).length, 1);
  assert.strictEqual(total, 13);
  assert.ok(app.includes("window.api.on('p1:open-psd'"));
});

test('App 内 window.localStorage / 裸 localStorage 归零，存储走 platform/storage', () => {
  const app = read('src-react/App.tsx');
  assert.strictEqual((app.match(/window\.localStorage/g) || []).length, 0);
  assert.strictEqual((app.match(/\blocalStorage\b/g) || []).length, 0);
  assert.match(app, /import \* as storage from '\.\/platform\/storage';/);
  assert.match(app, /function storedNumber[\s\S]*?storage\.getItem\(key\)/);
  assert.match(app, /function readEditLayoutSnapshot[\s\S]*?storage\.getItem\(EDIT_LAYOUT_KEY\)/);
  for (const key of [
    'p12.fbxVisible',
    'p12.timelineManual',
    'p12.workspace',
    'p12.showTimeline',
    'p12.showInspector',
    'p12.reviewDockCollapsed',
    'p12.inspectorWidth',
    'p12.inspectorRatio',
    'p12.timelineHeight',
    'p12.orbitMigrated',
    'p12.timeDisplay',
    'p12.orbitInspectorApplied',
  ]) {
    assert.ok(app.includes(`'${key}'`), '缺少存储 key ' + key);
  }
  assert.ok(app.includes('EDIT_LAYOUT_KEY'));
});

test('App 不再内嵌导入函数声明，调用 hook 并保留 __p1Test 四入口与 ImportDialog 接线', () => {
  const app = read('src-react/App.tsx');
  const moved = [
    'importSequenceFolder',
    'importSequenceFiles',
    'importVideo',
    'importAudio',
    'loadFbxSource',
    'applyFbxBonesIfNeeded',
    'importFbx',
    'importPsd',
    'importExposureCsv',
    'importSingleImageFile',
    'importSingleImage',
    'refreshImageSource',
    'handleDrop',
    'onImportedSource',
    'confirmPlacement',
    'cancelPlacement',
    'dispatchMaterialImport',
  ];
  for (const name of moved) {
    assert.ok(!new RegExp(`(?:const|function)\\s+${name}\\s*[=(]`).test(app), 'App 仍有内嵌声明 ' + name);
  }
  assert.match(app, /import \{ useImportPlacement \} from '\.\/hooks\/useImportPlacement';/);
  assert.match(app, /=\s*useImportPlacement\(\{/);
  for (const marker of [
    'queueSources:',
    'openImport:',
    'importFbx:',
    'importVideo:',
    'onImported={onImportedSource}',
    'onPlace={confirmPlacement}',
    'onClose={cancelPlacement}',
    'placementDefaults(',
  ]) {
    assert.ok(app.includes(marker), 'App 接线缺少 ' + marker);
  }
});

test('hook 无 window.api/localStorage 直连；9 个入口保留 hasApi 守卫；经 platform 调文件/转码', () => {
  const hook = read('src-react/hooks/useImportPlacement.ts');
  assert.strictEqual((hook.match(/window\.api/g) || []).length, 0);
  assert.strictEqual((hook.match(/\blocalStorage\b/g) || []).length, 0);
  assert.match(hook, /export function useImportPlacement\(/);
  assert.match(hook, /import \* as fileBridge from '\.\.\/platform\/files';/);
  assert.match(hook, /import \* as transcodeApi from '\.\.\/platform\/transcode';/);
  assert.strictEqual((hook.match(/if \(!fileBridge\.hasApi\(\)\) return;/g) || []).length, 9);
  assert.match(hook, /useEditorStore\.getState\(\)\.placeImportedSources\(/);
  assert.match(hook, /transcodeApi\.openTranscoder\(\)/);
  assert.match(hook, /classifyDroppedPaths\(paths\)/);
  assert.match(hook, /placementDialogDefaults\(\{/);
  assert.ok(hook.includes('importPsdRef.current = (path) => {'));
  assert.ok(!hook.includes('export function refreshImageSource'));
  for (const key of [
    'scan',
    'setScan',
    'pendingQueue',
    'setPendingQueue',
    'importIntentRef',
    'busyText',
    'dragging',
    'setDragging',
    'importSequenceFolder',
    'importSequenceFiles',
    'importSingleImage',
    'importVideo',
    'importAudio',
    'importFbx',
    'importPsd',
    'importExposureCsv',
    'handleDrop',
    'onImportedSource',
    'confirmPlacement',
    'cancelPlacement',
    'dispatchMaterialImport',
    'placementDefaults',
  ]) {
    assert.match(hook, new RegExp(`\\b${key}\\b`), 'hook 返回缺少 ' + key);
  }
});

test('platform 六模块与 shared/importRules 文件、导出符号齐全', () => {
  const files = read('src-react/platform/files.ts');
  for (const name of [
    'hasApi',
    'pickImageFolder',
    'pickImages',
    'pickVideo',
    'pickSingleImage',
    'pickAudio',
    'pickFbx',
    'pickPsd',
    'pickExposureCsv',
    'scanImages',
    'readPsd',
    'writePsdLayer',
    'importVideo',
    'importSingleImage',
    'getImageSource',
    'getPathForFile',
    'saveProject',
    'openProject',
    'loadSession',
    'saveSession',
    'clearSession',
  ]) {
    assert.match(files, new RegExp(`export (?:async )?function ${name}\\b`), 'files.ts 缺少 ' + name);
  }
  assert.match(files, /export function hasApi\(\): boolean/);
  for (const name of ['getSettings', 'updateSettings'])
    assert.match(read('src-react/platform/settings.ts'), new RegExp(`export function ${name}\\b`));
  const windowTs = read('src-react/platform/window.ts');
  for (const name of [
    'toggleFullscreen',
    'setAlwaysOnTop',
    'getWindowState',
    'onToggleFullscreenShortcut',
    'setZoom',
    'windowControl',
    'createDiagnostics',
    'logRendererEvent',
  ])
    assert.match(windowTs, new RegExp(`export function ${name}\\b`), 'window.ts 缺少 ' + name);
  assert.match(
    windowTs,
    /export interface WindowStateInfo \{[\s\S]*?fullscreen: boolean;[\s\S]*?alwaysOnTop: boolean;/,
  );
  for (const name of ['getMayaStatus', 'getMayaBridgeStatus'])
    assert.match(read('src-react/platform/maya.ts'), new RegExp(`export function ${name}\\b`));
  assert.match(read('src-react/platform/transcode.ts'), /export function openTranscoder\b/);
  for (const name of ['getItem', 'setItem', 'removeItem'])
    assert.match(read('src-react/platform/storage.ts'), new RegExp(`export function ${name}\\b`));
  const shared = read('shared/importRules.js');
  for (const name of [
    'VIDEO_EXTENSIONS',
    'AUDIO_EXTENSIONS',
    'FBX_EXTENSIONS',
    'PSD_EXTENSIONS',
    'IMAGE_EXTENSIONS',
    'isVideoPath',
    'isAudioPath',
    'isFbxPath',
    'isPsdPath',
    'isImagePath',
    'classifyDroppedPaths',
    'placementDialogDefaults',
  ])
    assert.ok(shared.includes(name), 'importRules 缺少 ' + name);
  assert.ok(fs.existsSync(path.join(ROOT, 'shared/importRules.d.ts')));
  assert.ok(fs.existsSync(path.join(ROOT, 'tests/importRules.test.js')));
});

test('可选 Promise 语义：链式 then/catch 前保留可选链；createDiagnostics/getImageSource/缺 API 不误触发', () => {
  const app = read('src-react/App.tsx');
  const hook = read('src-react/hooks/useImportPlacement.ts');
  const patterns = [
    ['App getSettings', app, /settingsApi\.getSettings\(\)\?\.then/],
    ['App getWindowState', app, /windowAdapter\s*\.\s*getWindowState\(\)\s*\?\.then/],
    ['App toggleFullscreen', app, /windowAdapter\s*\.\s*toggleFullscreen\(\)\s*\?\.then/],
    ['App setAlwaysOnTop', app, /windowAdapter\s*\.\s*setAlwaysOnTop\(!winState\.alwaysOnTop\)\s*\?\.then/],
    ['App createDiagnostics', app, /windowAdapter\s*\.\s*createDiagnostics\([\s\S]*?\)\s*\?\.then/],
    ['App setZoom', app, /windowAdapter\.setZoom\(scale\)\?\.catch/],
    ['App loadSession', app, /filesApi\s*\.\s*loadSession\(\)\s*\?\.then/],
    ['App saveSession', app, /filesApi\.saveSession\(projectRef\.current\)\?\.catch/],
    ['App clearSession', app, /filesApi\.clearSession\(\)\?\.catch/],
    ['App updateSettings catch', app, /settingsApi\.updateSettings\([^\n]*\)\?\.catch/],
    ['App getMayaStatus', app, /mayaApi\s*\.\s*getMayaStatus\(\)\s*\?\.then/],
    ['App getMayaBridgeStatus', app, /mayaApi\s*\.\s*getMayaBridgeStatus\(\)\s*\?\.then/],
    ['Hook getImageSource', hook, /fileBridge\s*\.\s*getImageSource\(sourceId\)\s*\?\.then/],
  ];
  for (const [name, source, re] of patterns) assert.match(source, re, name);
  const bareChain =
    /(?:filesApi|settingsApi|windowAdapter|mayaApi|transcodeApi|fileBridge)\.[A-Za-z0-9_]+\([^\n;]*\)\.(?:then|catch)\b/;
  assert.ok(!bareChain.test(app), 'App 存在不带可选链的 adapter().then/.catch');
  assert.ok(!bareChain.test(hook), 'hook 存在不带可选链的 adapter().then/.catch');
  assert.ok(!/window\.api\??\.?p1/.test(app));
});
