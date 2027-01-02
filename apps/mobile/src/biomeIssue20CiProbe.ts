import { useEffect } from 'react';

async function loadProbe(): Promise<number> {
  return 1;
}

export function probeFloatingPromise(): void {
  loadProbe();
}

export function useProbeMissingDependency(value: number): void {
  useEffect(() => {
    console.log(value);
  }, []);
}
