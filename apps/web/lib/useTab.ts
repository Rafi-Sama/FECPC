'use client';
import { usePathname } from 'next/navigation';

/**
 * A page's tab, kept in the URL as the path segment after `base`: `{ Dashboard: '', 'Audit log': 'audit-log' }`
 * maps /run/admin to Dashboard and /run/admin/audit-log to Audit log. The tab whose slug is '' is the default.
 * Switching pushes the new path without a reload; each tab also has its own route folder so the URL loads directly.
 */
export function useTab<K extends string>(base: string, slugs: Record<K, string>) {
  const path = usePathname();
  const seg = path.startsWith(base) ? (path.slice(base.length).split('/')[1] ?? '') : '';
  const keys = Object.keys(slugs) as K[];
  const def = keys.find((k) => slugs[k] === '') ?? keys[0]!;
  const tab = keys.find((k) => slugs[k] === seg) ?? def;
  const set = (k: K) => {
    const to = slugs[k] ? `${base}/${slugs[k]}` : base;
    if (to !== location.pathname) history.pushState(null, '', to);
  };
  return [tab, set] as const;
}
