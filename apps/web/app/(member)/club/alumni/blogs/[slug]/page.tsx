import type { BlogPost } from '@fecpc/contracts';
import { serverQuery } from '@/lib/api.ts';
import { AlumniPage } from '@/components/app/alumni/AlumniPage';
import { BLOGS_FIRST } from '@/components/app/alumni/list';

/** One blog post, open over the Blogs list: both rendered on the server, so a shared link paints at once. */
export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [list, post] = await Promise.all([
    serverQuery('alumni', BLOGS_FIRST),
    serverQuery<BlogPost>('alumni', { action: 'getBlogPost', slug }),
  ]);
  return <AlumniPage seed={[BLOGS_FIRST, list]} post={post} />;
}
