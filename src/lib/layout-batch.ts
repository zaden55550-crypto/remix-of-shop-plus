// One measuring pass for many text fitters (2026-11-30). Each Dashboard fitter used to reset its size, measure and set it by itself,
// and every measure after a reset forced the browser to restyle the whole page (~0.4 s on the big stylesheet), so a busy sample
// business froze Chrome. Jobs queued in the same moment now run together: every reset, then every measurement, then every write,
// which costs one restyle for all of them.
export type FitJob = {
  /** Writes that undo the previous fit (run for every job first). */
  reset?: () => void;
  /** Reads only; returns the writes to apply, if any. */
  measure: () => (() => void) | void;
};

const jobs = new Map<object, FitJob>();
let queued = false;

function run() {
  queued = false;
  const list = [...jobs.values()];
  jobs.clear();
  list.forEach((j) => j.reset?.());
  const writes = list.map((j) => { try { return j.measure(); } catch { return undefined; } });
  writes.forEach((w) => w?.());
}

/** Queues a fit for `key` (the latest job per key wins); everything queued before the microtask runs is measured together. */
export function batchFit(key: object, job: FitJob) {
  jobs.set(key, job);
  if (!queued) { queued = true; queueMicrotask(run); }
}
