import { notFound } from 'next/navigation';
import { serverState } from '@/lib/api.ts';
import { can } from '@fecpc/contracts';

// Hides the page from roles that neither check payments nor decide expenses. The API enforces each action on its own.
export default async function Gate({ children }: { children: React.ReactNode }) {
  const state = await serverState();
  if (!state || !(can(state.s.roles, 'payments.verify') || can(state.s.roles, 'expense.approve')))
    notFound();
  return children;
}
