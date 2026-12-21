export const EVENT_CHANNELS = [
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
  'p1:brush-state',
  'p1:brush-command',
  'p1:crop-payload',
  'p1:montage-payload',
  'p1:paint-payload',
  'p1:transcode-progress',
  'p1:transcode-done',
] as const;

export type EventChannel = (typeof EVENT_CHANNELS)[number];

export function on(channel: EventChannel, handler: (payload: unknown) => void): () => void {
  return window.api?.on(channel, handler) ?? (() => {});
}
