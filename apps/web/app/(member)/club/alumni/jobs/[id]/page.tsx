import type { AlumniJob } from '@fecpc/contracts';
import { serverQuery } from '@/lib/api.ts';
import { AlumniPage } from '@/components/app/alumni/AlumniPage';
import { JOBS_FIRST } from '@/components/app/alumni/list';

/** One job, open over the Jobs list: both rendered on the server, so a shared link paints at once. */
export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const [list, one] = await Promise.all([
    serverQuery('alumni', JOBS_FIRST),
    Number.isSafeInteger(id)
      ? serverQuery<{ jobs: AlumniJob[] }>('alumni', { action: 'listAlumniJobs', id })
      : null,
  ]);
  return <AlumniPage seed={[JOBS_FIRST, list]} job={one?.jobs[0] ?? null} />;
}
