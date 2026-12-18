/** P2a 统一命令入口的渲染进程类型与目录再导出（唯一声明源：shared/commands.js）。 */
import type { Capability } from '../../shared/capabilities.js';
import { COMMAND_LIST, COMMANDS, authorizeCommand } from '../../shared/commands.js';

export type { Capability };
export { COMMAND_LIST, COMMANDS, authorizeCommand };

/** 命令执行结果：成功带旧 action 的返回值；失败带分类与下一步中文原因。 */
export type CommandResult<T = unknown> =
  | { ok: true; value: T }
  | { ok: false; reason: 'forbidden' | 'invalid' | 'failed'; capability?: Capability; message: string };

/** 最近一次失败的命令提示（内存 UI 状态，不持久化）；seq 递增用于同文案重复触发。 */
export interface CommandErrorState {
  seq: number;
  message: string;
}

/** 传给 executeCommand 的命令对象：type 为目录中的命令类型，其余字段名取目录 args。 */
export interface ProjectCommand {
  type: string;
  [key: string]: unknown;
}
