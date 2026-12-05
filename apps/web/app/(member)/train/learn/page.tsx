'use client';
import { useState } from 'react';
import { PrepTab } from '@/components/app/alumni/PrepTab';
import { LearnPage } from '@/components/app/learning/Head';

// The club's learning roadmaps, kept by the CP Head and President (same editor as interview prep).
export default function Learn() {
  const [note, setNote] = useState<string | null>(null);
  return (
    <LearnPage at="/train/learn">
      {note && (
        <p className="label mb-3" role="status">
          {note}
        </p>
      )}
      <PrepTab kind="learn" onShowToast={setNote} />
    </LearnPage>
  );
}
