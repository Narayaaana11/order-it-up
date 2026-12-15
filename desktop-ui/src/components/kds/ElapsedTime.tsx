'use client';

import { useEffect, useState } from 'react';
import { parseDbTimestamp } from '@/lib/utils';

function formatElapsed(dateStr: string, nowMs: number): string {
  const timestamp = parseDbTimestamp(dateStr).getTime();
  if (!Number.isFinite(timestamp)) return '—';
  const totalSeconds = Math.max(0, Math.floor((nowMs - timestamp) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Renders elapsed time for an order with a local 1-second tick,
 * avoiding parent re-renders and SSR/CSR hydration mismatches. */
export function ElapsedTime({ dateStr }: { dateStr: string }) {
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  return <span>{nowMs === null ? '00:00' : formatElapsed(dateStr, nowMs)}</span>;
}
