/** P2a 统一命令目录与纯授权判定的类型声明（实现见 shared/commands.js）。 */
import type { Capability } from './capabilities.js';

export type CommandDomain = 'project' | 'media' | 'timeline' | 'effect' | 'review' | 'view' | 'export' | 'annotation' | 'history';

export interface CommandDefinition {
  type: string;
  action: string;
  domain: CommandDomain;
  capability: Capability | null;
  dynamic?: 'history';
  label: string;
  args: readonly string[];
}

export type CommandFailureReason = 'forbidden' | 'invalid';

export type AuthorizeResult =
  | { ok: true; capability: Capability }
  | { ok: false; reason: CommandFailureReason; capability: Capability | null; message: string };

export interface AuthorizeContext {
  historyCapability?: Capability | null;
}

export const COMMAND_LIST: readonly CommandDefinition[];
export const COMMANDS: Readonly<Record<string, CommandDefinition>>;
export function isHistory(type: string): boolean;
export function capabilityFor(
  type: string,
  payload: unknown,
  context: AuthorizeContext | null | undefined,
): Capability | null;
export function authorizeCommand(
  mode: unknown,
  type: string,
  payload: unknown,
  context: AuthorizeContext | null | undefined,
  can: ((mode: unknown, capability: string) => boolean) | null | undefined,
): AuthorizeResult;
