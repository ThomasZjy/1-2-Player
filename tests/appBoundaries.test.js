'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('App 内 window.api 归零：12 个事件订阅经 eventsApi.on，hasApi 守卫 1 处', () => {
  const app = read('src-react/App.tsx');
  assert.strictEqual((app.match(/window\.api/g) || []).length, 0);
  const channels = [...app.matchAll(/eventsApi\.on\('([^']+)'/g)].map((match) => match[1]);
  assert.strictEqual(channels.length, 12);
  assert.deepStrictEqual(
    new Set(channels),
    new Set([
      'proxy:updates',
      'proxy:progress',
      'proxy:error',
      'video:derivative',
      'maya:status',
      'maya:bridge',
      'p1:maya-frame',
      'p1:safe-mode',
      'p1:crop-apply',
      'p1:paint-apply',
      'p1:montage-apply',
      'p1:open-psd',
    ]),
  );
  assert.strictEqual((app.match(/if \(!filesApi\.hasApi\(\)\) return;/g) || []).length, 1);
  assert.match(app, /import \* as eventsApi from '\.\/platform\/events';/);
  assert.ok(!/if \(!window\.api\) return;/.test(app));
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

test('platform 九模块与 shared/importRules 文件、导出符号齐全', () => {
  for (const name of ['files', 'settings', 'window', 'maya', 'transcode', 'storage', 'export', 'events', 'tools']) {
    assert.ok(fs.existsSync(path.join(ROOT, `src-react/platform/${name}.ts`)), '缺少 platform/' + name + '.ts');
  }
  assert.ok(!fs.existsSync(path.join(ROOT, 'src-react/platform/index.ts')), 'platform 不建 index 桶');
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
    'getPathForFileStrict',
    'importVideoStrict',
    'importSingleImageStrict',
    'importAudio',
    'separateAudio',
    'analyzeImages',
    'detectNaming',
    'commitImages',
    'readFbx',
    'waveform',
    'hasSeqApi',
    'seqOpen',
    'seqNext',
    'seqClose',
    'saveProject',
    'openProject',
    'loadSession',
    'saveSession',
    'clearSession',
    'restoreImageProxies',
    'cacheStats',
    'clearCache',
  ]) {
    assert.match(files, new RegExp(`export (?:async )?function ${name}\\b`), 'files.ts 缺少 ' + name);
  }
  assert.match(files, /export function hasApi\(\): boolean/);
  assert.match(files, /export function hasSeqApi\(\): boolean/);
  const settingsTs = read('src-react/platform/settings.ts');
  for (const name of ['getSettings', 'updateSettings', 'getAppInfo', 'updateSettingsStrict'])
    assert.match(settingsTs, new RegExp(`export function ${name}\\b`), 'settings.ts 缺少 ' + name);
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
    'openPath',
    'showItemInFolder',
    'openLog',
    'getRecentLog',
    'openUserGuide',
    'defaultMovPath',
    'defaultPngDir',
    'chooseMovPath',
    'chooseDir',
  ])
    assert.match(windowTs, new RegExp(`export function ${name}\\b`), 'window.ts 缺少 ' + name);
  assert.match(
    windowTs,
    /export interface WindowStateInfo \{[\s\S]*?fullscreen: boolean;[\s\S]*?alwaysOnTop: boolean;/,
  );
  const mayaTs = read('src-react/platform/maya.ts');
  for (const name of [
    'setMayaFrame',
    'getMayaStatus',
    'getMayaBridgeStatus',
    'reconnectMaya',
    'getMayaStatusStrict',
    'disconnectMayaBridge',
    'probeMayaBridge',
  ])
    assert.match(mayaTs, new RegExp(`export function ${name}\\b`), 'maya.ts 缺少 ' + name);
  const transcodeTs = read('src-react/platform/transcode.ts');
  for (const name of [
    'openTranscoder',
    'transcodePlan',
    'pickTranscodeSource',
    'pickTranscodeImages',
    'pickTranscodeOutput',
    'pickTranscodeFolder',
    'startImageConvert',
    'startTranscode',
    'cancelTranscode',
    'renamePickFiles',
    'renamePickFolder',
    'renamePickOutputDir',
    'renameCheckTargets',
    'renameExecute',
  ])
    assert.match(transcodeTs, new RegExp(`export function ${name}\\b`), 'transcode.ts 缺少 ' + name);
  const exportTs = read('src-react/platform/export.ts');
  for (const name of [
    'beginExport',
    'writeFrame',
    'finishExport',
    'cancelExport',
    'beginStreamExport',
    'writeStreamFrame',
    'writeStreamChunk',
    'finishStreamExport',
    'cancelStreamExport',
    'directVideoExport',
    'previewSequenceExport',
    'defaultMovPath',
    'defaultPngDir',
    'chooseMovPath',
    'chooseDir',
    'saveMarkersCsv',
  ])
    assert.match(exportTs, new RegExp(`export function ${name}\\b`), 'export.ts 缺少 ' + name);
  const eventsTs = read('src-react/platform/events.ts');
  assert.match(eventsTs, /export const EVENT_CHANNELS = \[/);
  assert.match(eventsTs, /export function on\(/);
  const toolsTs = read('src-react/platform/tools.ts');
  for (const name of [
    'openCropWindow',
    'cropPreview',
    'applyCropWindow',
    'cancelCropWindow',
    'openMontageWindow',
    'applyMontageWindow',
    'cancelMontageWindow',
    'brushToggle',
    'brushClose',
    'getBrushState',
    'sendBrushCommand',
    'applyPaintWindow',
    'cancelPaintWindow',
  ])
    assert.match(toolsTs, new RegExp(`export function ${name}\\b`), 'tools.ts 缺少 ' + name);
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
