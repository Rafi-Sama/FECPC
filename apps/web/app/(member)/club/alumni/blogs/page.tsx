import { serverQuery } from '@/lib/api.ts';
import { AlumniPage } from '@/components/app/alumni/AlumniPage';
import { BLOGS_FIRST } from '@/components/app/alumni/list';

/** Blogs, with its first page rendered on the server. */
export default async function Blogs() {
  return <AlumniPage seed={[BLOGS_FIRST, await serverQuery('alumni', BLOGS_FIRST)]} />;
}
