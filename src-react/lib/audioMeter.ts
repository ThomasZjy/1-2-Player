export const audioMeter = { level: 0 };

export function setAudioMeterLevel(level: number): void {
  audioMeter.level = Math.max(0, Math.min(1, Number(level) || 0));
}
