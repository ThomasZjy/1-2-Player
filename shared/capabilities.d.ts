export type CapabilityRole = 'review' | 'edit' | 'effects';
export type Capability = 'media.stage' | 'timeline.edit' | 'effect.edit' | 'review.edit' | 'annotation.edit' | 'export' | 'project.save';
export const CAPABILITY_IDS: readonly Capability[];
export const CAPABILITIES: Record<CapabilityRole, readonly Capability[]>;
export function roleOf(mode: unknown): CapabilityRole;
export function can(mode: unknown, capability: string): boolean;
