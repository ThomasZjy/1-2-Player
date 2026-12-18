/* 能力表：审片/剪辑共享内核的权限唯一来源（ADR-0001，P0 起）。渲染层 store 门禁与单测共用，不依赖 React/Electron。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Capabilities = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // P0（T16）实际接入：media.stage、timeline.edit；其余为已声明的目标能力，随 P2 迁移逐步接上。
  var CAPABILITY_IDS = [
    'media.stage',
    'timeline.edit',
    'effect.edit',
    'review.edit',
    'annotation.edit',
    'export',
    'project.save',
  ];
  var CAPABILITIES = {
    review: ['media.stage', 'review.edit', 'annotation.edit', 'export'],
    edit: ['media.stage', 'timeline.edit', 'effect.edit', 'review.edit', 'annotation.edit', 'export', 'project.save'],
  };

  /** 两模式（审片 / 剪辑）；旧 'effects' 等值按 edit 处理（T23 起效果能力合并进剪辑）。 */
  function roleOf(mode) {
    if (mode === 'review') return 'review';
    return 'edit';
  }

  function can(mode, capability) {
    var role = roleOf(mode);
    return CAPABILITIES[role].indexOf(capability) >= 0;
  }

  return { CAPABILITY_IDS: CAPABILITY_IDS, CAPABILITIES: CAPABILITIES, roleOf: roleOf, can: can };
});
