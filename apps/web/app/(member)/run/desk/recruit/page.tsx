import type { Applicant } from '@fecpc/contracts';
import { serverQuery } from '@/lib/api.ts';
import Desk from '../client';

/** Recruit's applicants render with the page; on the other Desk tabs they load when Recruit opens. */
export default async function DeskRecruit() {
  const applicants = await serverQuery<Applicant[]>('members', { action: 'applicants' });
  return <Desk applicants={applicants ?? undefined} />;
}
