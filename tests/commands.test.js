'use strict';
const assert = require('node:assert');
const { test } = require('node:test');
const { CAPABILITIES, CAPABILITY_IDS, can, roleOf } = require('../shared/capabilities.js');
const { COMMAND_LIST, COMMANDS, isHistory, capabilityFor, authorizeCommand } = require('../shared/commands.js');

test('命令目录结构完整：type 唯一、字段合法、覆盖全部能力域', () => {
  assert.strictEqual(COMMAND_LIST.length, 91);
  assert.strictEqual(Object.keys(COMMANDS).length, COMMAND_LIST.length);
  const domains = new Set();
  for (const def of COMMAND_LIST) {
    assert.strictEqual(COMMANDS[def.type], def);
    assert.ok(def.action && typeof def.action === 'string', def.type + ' action');
    assert.ok(def.label && typeof def.label === 'string', def.type + ' label');
    assert.ok(Array.isArray(def.args), def.type + ' args');
    assert.strictEqual(new Set(def.args).size, def.args.length, def.type + ' 参数名重复');
    domains.add(def.domain);
    if (def.dynamic === 'history') {
      assert.strictEqual(def.capability, null, def.type + ' 历史命令能力必须动态');
      assert.strictEqual(isHistory(def.type), true);
      assert.deepStrictEqual(def.args, []);
    } else {
      assert.strictEqual(def.dynamic, undefined);
      assert.ok(CAPABILITY_IDS.includes(def.capability), def.type + ' 能力未登记：' + def.capability);
      assert.strictEqual(isHistory(def.type), false);
    }
  }
  for (const domain of [
    'project',
    'media',
    'timeline',
    'effect',
    'review',
    'view',
    'export',
    'annotation',
    'history',
  ]) {
    assert.ok(domains.has(domain), '缺少域 ' + domain);
  }
});

test('仅导入落位是双命令：素材库（media.stage）与摆放（timeline.edit）分开声明', () => {
  const byAction = new Map();
  for (const def of COMMAND_LIST) {
    if (!byAction.has(def.action)) byAction.set(def.action, []);
    byAction.get(def.action).push(def);
  }
  const duplicates = [...byAction.entries()].filter(([, list]) => list.length > 1);
  assert.strictEqual(duplicates.length, 1);
  assert.strictEqual(duplicates[0][0], 'placeImportedSources');
  assert.deepStrictEqual(duplicates[0][1].map((d) => d.capability).sort(), ['media.stage', 'timeline.edit']);
  assert.deepStrictEqual(COMMANDS['media.placeImportedSources'].args, ['sources', 'options']);
  assert.deepStrictEqual(COMMANDS['timeline.placeImportedSources'].args, ['sources', 'options']);
});

test('权限矩阵：review 仅允许能力表中的命令，timeline.edit / effect.edit 全部拒绝并返回原因', () => {
  let forbidden = 0;
  for (const def of COMMAND_LIST) {
    if (isHistory(def.type)) continue;
    const res = authorizeCommand('review', def.type, {}, {}, can);
    const expected = CAPABILITIES.review.includes(def.capability);
    assert.strictEqual(res.ok, expected, 'review ' + def.type);
    if (expected) {
      assert.strictEqual(res.capability, def.capability);
    } else {
      forbidden++;
      assert.strictEqual(res.reason, 'forbidden');
      assert.strictEqual(res.capability, def.capability);
      assert.ok(res.message.includes(def.label), '原因含中文动作名');
      assert.ok(res.message.includes(def.capability), '原因含所需能力');
      assert.ok(res.message.includes('请切换到有权限的模式后重试'), '原因含下一步');
    }
  }
  const timeline = COMMAND_LIST.filter((d) => d.capability === 'timeline.edit');
  const effect = COMMAND_LIST.filter((d) => d.capability === 'effect.edit');
  assert.strictEqual(timeline.length, 28);
  assert.strictEqual(effect.length, 23);
  assert.strictEqual(forbidden, timeline.length + effect.length);
});

test('权限矩阵：edit 全部允许；effects 允许 effect/review/annotation/media/export 且拒绝 timeline.edit', () => {
  for (const def of COMMAND_LIST) {
    if (isHistory(def.type)) continue;
    assert.strictEqual(authorizeCommand('edit', def.type, {}, {}, can).ok, true, 'edit ' + def.type);
    const res = authorizeCommand('effects', def.type, {}, {}, can);
    assert.strictEqual(res.ok, can('effects', def.capability), 'effects ' + def.type);
    if (!res.ok) {
      assert.strictEqual(def.capability, 'timeline.edit');
      assert.strictEqual(res.reason, 'forbidden');
    }
  }
  assert.strictEqual(roleOf('unknown-mode'), 'edit');
  assert.strictEqual(authorizeCommand('unknown-mode', 'timeline.addTrack', {}, {}, can).ok, true);
});

test('审片可做：待播/静音/视口/多画面/跳帧/导出范围、素材入库与改元数据、全部标注命令', () => {
  const allowed = COMMAND_LIST.filter((d) => !isHistory(d.type) && CAPABILITIES.review.includes(d.capability)).map(
    (d) => d.type,
  );
  for (const type of [
    'review.setSequence',
    'review.toggleTrackMute',
    'review.toggleTrackSolo',
    'review.setTrackVolume',
    'view.setViewportLayout',
    'view.setViewportClip',
    'view.setViewportTransform',
    'view.swapViewportClips',
    'view.setMontage',
    'view.setMontageSlot',
    'view.setMontageBox',
    'view.setMontageConfig',
    'view.setTrackHeightOf',
    'view.resetTrackHeights',
    'view.setCurrentFrame',
    'view.stepImage',
    'view.enterSequence',
    'view.exitSequence',
    'export.setRange',
    'project.load',
    'project.reset',
    'media.addSource',
    'media.updateSource',
    'media.setSourceAlignment',
    'media.removeSource',
    'media.cleanupUnusedSources',
    'media.placeImportedSources',
    'annotation.add',
    'annotation.update',
    'annotation.remove',
    'annotation.clearAll',
    'annotation.clearFrame',
    'annotation.erase',
    'annotation.setView',
    'annotation.undoFrame',
    'annotation.addMarker',
    'annotation.updateMarker',
    'annotation.removeMarker',
  ]) {
    assert.ok(allowed.includes(type), 'review 应允许 ' + type);
  }
  assert.strictEqual(allowed.length, 38);
});

test('落位双命令按目标区分：仅入库审片允许，摆放审片拒绝', () => {
  const lib = authorizeCommand('review', 'media.placeImportedSources', {}, {}, can);
  assert.strictEqual(lib.ok, true);
  const place = authorizeCommand('review', 'timeline.placeImportedSources', {}, {}, can);
  assert.strictEqual(place.ok, false);
  assert.strictEqual(place.reason, 'forbidden');
  assert.strictEqual(place.capability, 'timeline.edit');
  assert.ok(place.message.includes('导入并摆放素材'));
  assert.strictEqual(authorizeCommand('effects', 'media.placeImportedSources', {}, {}, can).ok, true);
  assert.strictEqual(authorizeCommand('effects', 'timeline.placeImportedSources', {}, {}, can).ok, false);
  assert.strictEqual(authorizeCommand('edit', 'timeline.placeImportedSources', {}, {}, can).ok, true);
});

test('历史命令动态能力：审片可撤标注，不可撤结构/效果；edit 不限；缺上下文拒绝', () => {
  for (const type of ['history.undo', 'history.redo']) {
    assert.strictEqual(capabilityFor(type, {}, {}), null);
    assert.strictEqual(capabilityFor(type, {}, { historyCapability: 'annotation.edit' }), 'annotation.edit');
    assert.strictEqual(authorizeCommand('review', type, {}, { historyCapability: 'annotation.edit' }, can).ok, true);
    assert.strictEqual(authorizeCommand('review', type, {}, { historyCapability: 'review.edit' }, can).ok, true);
    assert.strictEqual(authorizeCommand('review', type, {}, { historyCapability: 'media.stage' }, can).ok, true);
    const bad = authorizeCommand('review', type, {}, { historyCapability: 'timeline.edit' }, can);
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.reason, 'forbidden');
    assert.strictEqual(bad.capability, 'timeline.edit');
    assert.ok(bad.message.includes('撤销') || bad.message.includes('重做'));
    assert.strictEqual(authorizeCommand('review', type, {}, { historyCapability: 'effect.edit' }, can).ok, false);
    assert.strictEqual(authorizeCommand('effects', type, {}, { historyCapability: 'effect.edit' }, can).ok, true);
    assert.strictEqual(authorizeCommand('effects', type, {}, { historyCapability: 'timeline.edit' }, can).ok, false);
    assert.strictEqual(authorizeCommand('edit', type, {}, { historyCapability: 'timeline.edit' }, can).ok, true);
    const missing = authorizeCommand('edit', type, {}, null, can);
    assert.strictEqual(missing.ok, false);
    assert.strictEqual(missing.reason, 'invalid');
  }
});

test('未知命令与非法输入：返回 invalid，不抛异常；can 缺失视为拒绝', () => {
  const unknown = authorizeCommand('edit', 'timeline.notACommand', {}, {}, can);
  assert.strictEqual(unknown.ok, false);
  assert.strictEqual(unknown.reason, 'invalid');
  assert.ok(unknown.message.includes('未知命令'));
  assert.strictEqual(authorizeCommand('edit', 'toString', {}, {}, can).ok, false);
  assert.strictEqual(authorizeCommand('edit', '__proto__', {}, {}, can).ok, false);
  for (const protoKey of ['toString', '__proto__', 'constructor', 'hasOwnProperty']) {
    const res = authorizeCommand('edit', protoKey, {}, {}, can);
    assert.strictEqual(res.ok, false, protoKey);
    assert.strictEqual(res.reason, 'invalid', protoKey);
    assert.ok(res.message.startsWith('未知命令：'), protoKey + ' 不应被当作目录命令');
    assert.strictEqual(isHistory(protoKey), false);
    assert.strictEqual(capabilityFor(protoKey, {}, { historyCapability: 'timeline.edit' }), null);
  }
  const noCan = authorizeCommand('edit', 'timeline.addTrack', {}, {}, null);
  assert.strictEqual(noCan.ok, false);
  assert.strictEqual(noCan.reason, 'forbidden');
});

test('能力表仍是唯一来源：命令能力全部来自 CAPABILITY_IDS，review 集合未扩大', () => {
  const used = new Set(COMMAND_LIST.map((d) => d.capability).filter(Boolean));
  for (const cap of used) assert.ok(CAPABILITY_IDS.includes(cap));
  assert.deepStrictEqual([...used].sort(), [
    'annotation.edit',
    'effect.edit',
    'export',
    'media.stage',
    'review.edit',
    'timeline.edit',
  ]);
  assert.deepStrictEqual(CAPABILITIES.review, ['media.stage', 'review.edit', 'annotation.edit', 'export']);
});
