'use client';
import './shared.styles.css';
import dynamic from 'next/dynamic';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { useStore } from '@/components/app/Store';

const ProfileModal = dynamic(() =>
  import('@/components/app/members/ProfileModal').then((m) => m.ProfileModal),
);

const Ctx = createContext<(userId: string, trigger?: HTMLElement | null) => void>(() => {});

/** A member's profile, opened in place from anywhere in the member area; focus returns to what opened it. */
export function ProfileProvider({ children }: { children: ReactNode }) {
  const [id, setId] = useState<string | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const { s } = useStore();
  const open = useCallback((userId: string, from?: HTMLElement | null) => {
    trigger.current = from ?? (document.activeElement as HTMLElement | null);
    setId(userId);
  }, []);
  return (
    <Ctx.Provider value={open}>
      {children}
      {/* Mounted above the page area, so it carries the theme itself (its colours come from t-b / t-d). */}
      {id && (
        <div className={`contents t-${s.flags.dark ? 'd' : 'b'}`}>
          <ProfileModal
            userId={id}
            onClose={() => {
              setId(null);
              requestAnimationFrame(() => trigger.current?.focus());
            }}
            onMutated={() => {}}
          />
        </div>
      )}
    </Ctx.Provider>
  );
}

/** `openProfile(userId, event.currentTarget)`. */
export const useOpenProfile = () => useContext(Ctx);

/** A member's face and/or name that opens their profile pop-up in place. Stops the click there, so it can sit
 *  inside a clickable row or card. */
export function ProfileLink({
  id,
  name,
  className = '',
  title,
  children,
}: {
  id: string;
  name: string;
  className?: string;
  /** Hover text; defaults to the name. */
  title?: string;
  children: ReactNode;
}) {
  const open = useOpenProfile();
  return (
    <button
      type="button"
      className={`plink ${className}`}
      aria-label={`Open ${name}'s profile`}
      title={title ?? name}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        open(id, e.currentTarget);
      }}
    >
      {children}
    </button>
  );
}
