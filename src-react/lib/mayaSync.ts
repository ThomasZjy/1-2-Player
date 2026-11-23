'use strict';

// Maya 双向同步的「谁在驱动」判定。
//
// 背景：Maya 2018 的 timeChanged 回调不会带 playing 标志，而且玩家回的每条
// goto 都会让 Maya 的 timeChanged 再触发一次 → 播放器再回推，形成正反馈：
// Maya 时间轴自己往右跑、无法归零，也不能停在用户拖到的位置。
//
// 规则：
//   - Maya 推来的帧默认视为「Maya 在驱动」，之后一段时间内播放器只跟帧、绝不回推。
//   - 例外：如果这一帧正好等于我们刚推过去的那一帧（±2），那是我们自己 goto 的
//     回声，不当作人在拖动，否则播放时回推会被自己的回声打断。
//   - 本机播放时按 250ms 节流回推（Maya 时间轴跟着走，但不必逐帧）。
//   - 非播放时用户在本机拖时间轴/按方向键，帧一变就回推。

let lastInboundAt = -Infinity;
let inboundCount = 0;
let echoCount = 0;
let lastInboundFrame = -1;
let lastSeenFrame = -1;
let lastSeenAt = -Infinity;
let burstCount = 0;
let lastPushedFrame = -1;
let lastPushedAt = -Infinity;

export const MAYAN_DRIVING_HOLD_MS = 1200;
export const PUSH_THROTTLE_MS = 250;
const ECHO_TOLERANCE_FRAMES = 2;
const ECHO_WINDOW_MS = 800;

/** 返回 false 表示这一帧只是我们自己 goto 的回声，调用方应直接忽略（不跟帧、不暂停）。 */
export function noteMayaInbound(frame: number, currentFrame = -1, now = performance.now()): boolean {
  // 我们刚推过帧时到达的入站帧基本都是自己的回声（Maya timeChanged 回推）：
  // 直接忽略，既不跟帧也不暂停，否则播放/本机拖动会被自己的回声打断。
  if (now - lastPushedAt < ECHO_WINDOW_MS) {
    echoCount += 1;
    return false;
  }
  if (
    lastPushedFrame >= 0 &&
    Math.abs(frame - lastPushedFrame) <= ECHO_TOLERANCE_FRAMES &&
    now - lastPushedAt < ECHO_WINDOW_MS * 4
  ) {
    echoCount += 1;
    return false;
  }
  // 只有「连续成串」的入站帧才算人在拖 Maya：两次间隔 <500ms 视为同一串，
  // 单发的帧（Maya 停在原地的心跳、偶发 timeChanged）一律忽略，避免播放器被拽走。
  burstCount = now - lastSeenAt < 500 ? burstCount + 1 : 1;
  lastSeenFrame = frame;
  lastSeenAt = now;
  if (burstCount < 2 || frame === currentFrame) {
    return false;
  }
  inboundCount += 1;
  lastInboundFrame = frame;
  lastInboundAt = now;
  return true;
}

export function mayaIsDriving(now = performance.now()): boolean {
  return now - lastInboundAt < MAYAN_DRIVING_HOLD_MS;
}

export function shouldPushFrameToMaya(frame: number, now = performance.now()): boolean {
  if (mayaIsDriving(now)) return false;
  if (frame === lastPushedFrame) return false;
  if (now - lastPushedAt < PUSH_THROTTLE_MS) return false;
  return true;
}

export function notePushedFrame(frame: number, now = performance.now()): void {
  lastPushedFrame = frame;
  lastPushedAt = now;
}

/** 诊断用：返回当前同步状态，便于在控制台/测试里看谁在驱动。 */
export function mayaSyncDebug(now = performance.now()): {
  msSinceInbound: number;
  msSincePushed: number;
  lastPushedFrame: number;
  inboundCount: number;
  echoCount: number;
  lastInboundFrame: number;
  driving: boolean;
} {
  return {
    msSinceInbound: Math.round(now - lastInboundAt),
    msSincePushed: Math.round(now - lastPushedAt),
    lastPushedFrame,
    inboundCount,
    echoCount,
    lastInboundFrame,
    driving: mayaIsDriving(now),
  };
}

export function resetMayaSyncState(): void {
  lastInboundAt = -Infinity;
  lastSeenFrame = -1;
  lastSeenAt = -Infinity;
  lastPushedFrame = -1;
  lastPushedAt = -Infinity;
}
