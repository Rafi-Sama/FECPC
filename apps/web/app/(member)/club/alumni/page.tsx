import { serverQuery } from '@/lib/api.ts';
import { AlumniPage } from '@/components/app/alumni/AlumniPage';
import { ALUMNI_FIRST, type AlumniList } from '@/components/app/alumni/list';

/** Alumni, with the first page of alumni rendered on the server. The Jobs and Blogs routes skip it. */
export default async function Alumni() {
  return <AlumniPage initial={await serverQuery<AlumniList>('alumni', ALUMNI_FIRST)} />;
}
