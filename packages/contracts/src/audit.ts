// The audit log's sections. The API tags every entry with one (see `areaOf` and the `audit_area` SQL
// fallback in the schema); the admin panel groups and filters by them.
import type { Post, Role } from './roles.ts';
export const AUDIT_AREAS = [
  'Recruitment',
  'Members & roles',
  'Finance',
  'Events',
  'Community',
  'Workspace',
  'Training',
  'Alumni',
  'Email',
  'Security & settings',
  'Other',
] as const;
export type AuditArea = (typeof AUDIT_AREAS)[number];
export type AuditEntry = {
  id: string;
  at: string;
  /** The name at the time. */
  who: string;
  /** Which account: names repeat, emails do not. Sent to the Super Admin only; null for system lines. */
  email: string | null;
  what: string;
  area: AuditArea;
};
export type AuditPage = {
  rows: AuditEntry[];
  /** Entries per section, for the whole log. */
  counts: Partial<Record<AuditArea, number>>;
  /** Every account with an entry, most recent first, with the role and post held today. */
  actors: { id: string; name: string; role: Role; post: Post | null }[];
  /** Pass the last row's id as `before` for the next page. */
  more: boolean;
};
