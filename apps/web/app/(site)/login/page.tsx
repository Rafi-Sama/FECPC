import { redirect } from 'next/navigation';
import LoginForm from '@/components/site/LoginForm';
import { serverState } from '@/lib/api.ts';

export const metadata = { title: 'Sign in' };
export const dynamic = 'force-dynamic';

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string; error?: string }>;
}) {
  const { invite, error } = await searchParams;
  // A stale cookie is not a session: redirecting on cookie presence alone loops
  // between /login and /today, since the member area sends unauthenticated visitors back here.
  if (!invite && (await serverState())) redirect('/today');
  return (
    <main id="main" className="t-b" data-t="b">
      <section className="section page-head">
        <div className="wrap max-w-[520px]">
          <h1 className="h2 mb-7">{invite ? 'Set your password.' : 'Sign in.'}</h1>
          <LoginForm invite={invite?.slice(0, 100)} error={error?.slice(0, 200)} />
        </div>
      </section>
    </main>
  );
}
