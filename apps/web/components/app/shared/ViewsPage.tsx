'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { foldAt, Page } from '../Shell';

/** A section split over several routes: its title and a segmented switch between them (Contests, Learn). */
export function ViewsPage({
  title,
  views,
  at,
  className,
  children,
}: {
  title: string;
  views: readonly (readonly [href: string, label: string])[];
  at: string;
  className?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const i = views.findIndex(([h]) => h === at);
  const fold = foldAt(views.map(([, l]) => l));
  return (
    <Page
      title={
        <>
          {title}
          <span className="acc">.</span>
        </>
      }
      aside={
        <>
          {fold && (
            <select
              className={`input sm ${fold[0]}`}
              aria-label={`${title} views`}
              value={at}
              onChange={(e) => router.push(e.target.value)}
            >
              {views.map(([href, label]) => (
                <option key={href} value={href}>
                  {label}
                </option>
              ))}
            </select>
          )}
          <nav className={`shx-seg ${fold?.[1] ?? ''}`} aria-label={`${title} views`}>
            <span
              className="shx-seg-ind"
              style={{
                width: `calc((100% - 6px) / ${views.length})`,
                transform: `translateX(${i * 100}%)`,
              }}
              aria-hidden
            />
            {views.map(([href, label]) => (
              <Link
                key={href}
                href={href}
                className={href === at ? 'on' : ''}
                aria-current={href === at ? 'page' : undefined}
              >
                {label}
              </Link>
            ))}
          </nav>
        </>
      }
    >
      <div className={className}>{children}</div>
    </Page>
  );
}
