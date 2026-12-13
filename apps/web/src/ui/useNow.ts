import { useEffect, useState } from "react";

/** Текущее время, которое обновляется с заданным шагом, пока active. */
export function useNow(stepMs: number, { active = true, clock = Date.now }: { active?: boolean; clock?: () => number } = {}): number {
  const [now, setNow] = useState(clock);
  useEffect(() => {
    if (!active) return;
    setNow(clock());
    const timer = setInterval(() => setNow(clock()), stepMs);
    return () => clearInterval(timer);
  }, [active, clock, stepMs]);
  return now;
}
