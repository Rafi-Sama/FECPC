import { notFound } from 'next/navigation';
import { serverState } from '@/lib/api.ts';

// Only alumni have a desk. The API checks each action on its own.
export default async function Gate({ children }: { children: React.ReactNode }) {
  const state = await serverState();
  if (state?.s.role !== 'alumni') notFound();
  return children;
}
