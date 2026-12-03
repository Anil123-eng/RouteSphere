'use client';

import { Suspense } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { PublicTrackingView } from '@/components/PublicTrackingView';
import { Spinner } from '@/components/ui';

function TrackReference() {
  const params = useParams<{ reference: string }>();
  const search = useSearchParams();
  const phone = search.get('phone') ?? '';
  const reference = decodeURIComponent(params.reference ?? '');
  return (
    <PublicTrackingView
      initialReference={reference}
      initialPhone={phone}
      autoLoad={Boolean(phone)}
    />
  );
}

export default function TrackReferencePage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-10">
          <Spinner label="Loading tracking…" />
        </div>
      }
    >
      <TrackReference />
    </Suspense>
  );
}
