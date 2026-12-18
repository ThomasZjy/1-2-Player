/* 工程数据版本与迁移：渲染层 normalize / 主进程读写 / 单测共用（P3b/T23，ADR-0007）。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ProjectMigration = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PROJECT_SCHEMA_VERSION = 2;

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function migrationError(code, message) {
    var error = new Error(message);
    error.code = code;
    return error;
  }

  /** 读取原始 schemaVersion：缺省（旧工程）按 1；显式值必须是 >=1 的整数。 */
  function projectSchemaVersion(raw) {
    if (!isPlainObject(raw)) {
      throw migrationError('PROJECT_INVALID', '工程数据格式不正确，无法读取。');
    }
    var value = raw.schemaVersion;
    if (value === undefined) return 1;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
      throw migrationError('PROJECT_INVALID', '工程数据格式损坏（schemaVersion 无效），无法读取。');
    }
    return value;
  }

  /**
   * 迁移到当前工程 schema。所有版本都深拷贝后剥掉已删除的旧字段（含 v2 混合形状），不改输入、幂等。
   * v1 -> v2：只增 schemaVersion、移除 version/playQueue/queueEnabled；未知字段保留。
   */
  function migrateProject(raw) {
    var from = projectSchemaVersion(raw);
    if (from > PROJECT_SCHEMA_VERSION) {
      throw migrationError(
        'PROJECT_TOO_NEW',
        '工程数据来自更新版本（schemaVersion ' +
          from +
          '；当前支持 ' +
          PROJECT_SCHEMA_VERSION +
          '），请升级 1-2-Player 后再打开。',
      );
    }
    var next = JSON.parse(JSON.stringify(raw));
    delete next.version;
    delete next.playQueue;
    delete next.queueEnabled;
    next.schemaVersion = PROJECT_SCHEMA_VERSION;
    return next;
  }

  return {
    PROJECT_SCHEMA_VERSION: PROJECT_SCHEMA_VERSION,
    projectSchemaVersion: projectSchemaVersion,
    migrateProject: migrateProject,
  };
});
