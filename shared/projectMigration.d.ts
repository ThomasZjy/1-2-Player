import type { Project } from '../src-react/types';

export const PROJECT_SCHEMA_VERSION: 2;
export type ProjectMigrationErrorCode = 'PROJECT_INVALID' | 'PROJECT_TOO_NEW';
export interface ProjectMigrationError extends Error {
  code: ProjectMigrationErrorCode;
}
export function projectSchemaVersion(raw: unknown): number;
export function migrateProject(raw: unknown): Project;
