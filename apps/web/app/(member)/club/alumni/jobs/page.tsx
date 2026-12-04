import { serverQuery } from '@/lib/api.ts';
import { AlumniPage } from '@/components/app/alumni/AlumniPage';
import { JOBS_FIRST } from '@/components/app/alumni/list';

/** Jobs, with its first page rendered on the server. */
export default async function Jobs() {
  return <AlumniPage seed={[JOBS_FIRST, await serverQuery('alumni', JOBS_FIRST)]} />;
}
