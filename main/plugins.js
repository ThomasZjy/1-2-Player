'use strict';

const logger = require('./logger');

/**
 * 轻量插件 Hooks 预留。
 * 当前不加载任何第三方代码；未来插件只能通过这些事件接入，避免直接依赖 UI/内部模块。
 */
const handlers = new Map();

function on(event, handler, meta = {}) {
  if (typeof event !== 'string' || !event || typeof handler !== 'function') {
    throw new Error('无效的插件 hook');
  }
  const entry = { id: `${event}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`, handler, meta };
  const list = handlers.get(event) || [];
  list.push(entry);
  handlers.set(event, list);
  return () => off(event, entry.id);
}

function off(event, id) {
  const list = handlers.get(event);
  if (!list) return false;
  const next = list.filter((entry) => entry.id !== id);
  handlers.set(event, next);
  return next.length !== list.length;
}

async function emit(event, payload) {
  const list = handlers.get(event) || [];
  const results = [];
  for (const entry of list) {
    try {
      const value = entry.handler(payload, { event, meta: entry.meta });
      results.push(await Promise.resolve(value));
    } catch (error) {
      logger.error('plugin.hook', error instanceof Error ? error : new Error(String(error)), {
        event,
        hookId: entry.id,
      });
      results.push(null);
    }
  }
  return results;
}

function list() {
  return [...handlers.entries()].map(([event, entries]) => ({
    event,
    hooks: entries.map((entry) => ({ id: entry.id, meta: entry.meta })),
  }));
}

module.exports = {
  on,
  off,
  emit,
  list,
  events: [
    'media:import',
    'export:before',
    'export:after',
    'project:save',
    'project:load',
    'maya:status',
  ],
};
