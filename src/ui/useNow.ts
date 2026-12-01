import { useEffect, useState } from 'react';

/** Ora curentă, reîmprospătată periodic (ziua se schimbă corect după miezul nopții). */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
