export interface SourceUsageProject {
  tracks?: Array<{ clips?: Array<{ sourceId?: string; type?: string; sequenceId?: string }> }>;
  sequences?: Array<{ id?: string; tracks?: Array<{ clips?: Array<{ sourceId?: string; type?: string; sequenceId?: string }> }> }>;
}
export function collectReachableSequenceIds(project: SourceUsageProject | null | undefined): Set<string>;
export function collectUsedSourceIds(project: SourceUsageProject | null | undefined): Set<string>;
