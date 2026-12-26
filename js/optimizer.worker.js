/**
 * MHN Visual Sets — Resumable, Time-Sliced ES Module Web Worker (Phase 5)
 *
 * Keeps the browser UI responsive at 60fps while supporting:
 *   - Fresh runs AND exact resumption from a checksummed checkpoint (`options.resumeCheckpoint`)
 *   - Cooperative time-sliced chunking (~300 ms per slice) so `PAUSE` / `STOP` produces a
 *     lossless resumable checkpoint without losing a single expanded node!
 *   - Real-time honest diagnostics (evaluated count, pruned count, openNodeCount, LB, UB, gap %)
 */

import { optimizeBuilds } from './optimizer.js';

let cachedCatalog = null;
let activeJob = null;

function stepActiveJob() {
  if (!activeJob) return;
  const { runId, options, totalBudgetMs, totalBudgetNodes } = activeJob;

  if (activeJob.pauseRequested) {
    const res = activeJob.lastResults;
    const cp = activeJob.checkpoint;
    activeJob = null;
    self.postMessage({
      type: 'PAUSED',
      runId,
      results: res,
      searchMeta: res?.searchMeta || null,
      checkpoint: cp,
    });
    return;
  }

  const remainingMs = Math.max(0, totalBudgetMs - activeJob.spentMs);
  const remainingNodes = Math.max(0, totalBudgetNodes - activeJob.spentNodes);
  const sliceMs = Math.min(320, remainingMs > 0 ? remainingMs : 320);
  const sliceNodes = Math.min(2500, remainingNodes > 0 ? remainingNodes : 2500);

  try {
    const tSlice0 = performance.now();
    const res = optimizeBuilds(cachedCatalog, {
      ...options,
      resumeCheckpoint: activeJob.checkpoint || options.resumeCheckpoint || null,
      maxBnbMs: sliceMs,
      maxBnbNodes: sliceNodes,
      returnCheckpoint: true,
      onProgress: (progress) => {
        self.postMessage({ type: 'PROGRESS', runId, progress });
      },
    });
    const sliceElapsed = Math.round(performance.now() - tSlice0);

    activeJob.checkpoint = res.checkpoint;
    activeJob.lastResults = res;
    activeJob.spentMs += sliceElapsed;
    activeJob.spentNodes += sliceNodes;

    const sm = res.searchMeta;
    const hitBudget = activeJob.spentMs >= totalBudgetMs || activeJob.spentNodes >= totalBudgetNodes;
    const isFinished = sm.searchCompleted || sm.terminationReason === 'MEMORY_LIMIT' || hitBudget || activeJob.pauseRequested;

    self.postMessage({
      type: 'PROGRESS',
      runId,
      progress: {
        phase: 'bnb_searching',
        evaluatedCount: sm.evaluatedCount,
        prunedByBoundCount: sm.prunedByBoundCount,
        openNodeCount: sm.openNodeCount,
        lowerBound: sm.lowerBound,
        upperBound: sm.upperBound,
        optimalityGapPct: sm.optimalityGapPct,
        elapsedMs: activeJob.spentMs,
        cumulativeDurationMs: sm.cumulativeDurationMs,
        resumeCount: sm.resumeCount,
      },
      checkpoint: res.checkpoint,
    });

    if (isFinished) {
      const wasPaused = activeJob.pauseRequested && !sm.searchCompleted;
      activeJob = null;
      self.postMessage({
        type: wasPaused ? 'PAUSED' : 'DONE',
        runId,
        results: res,
        searchMeta: sm,
        checkpoint: res.checkpoint,
      });
    } else {
      setTimeout(stepActiveJob, 0);
    }
  } catch (err) {
    activeJob = null;
    self.postMessage({
      type: 'ERROR',
      runId,
      error: err?.message || String(err),
    });
  }
}

self.onmessage = (event) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'INIT') {
    cachedCatalog = msg.catalog;
    self.postMessage({ type: 'READY' });
    return;
  }

  if (msg.type === 'PAUSE') {
    if (activeJob && (!msg.runId || activeJob.runId === msg.runId)) {
      activeJob.pauseRequested = true;
    }
    return;
  }

  if (msg.type === 'RUN') {
    if (msg.catalog) cachedCatalog = msg.catalog;
    if (!cachedCatalog) {
      self.postMessage({ type: 'ERROR', runId: msg.runId, error: 'Catalog not initialized in worker.' });
      return;
    }

    activeJob = {
      runId: msg.runId,
      options: msg.options || {},
      checkpoint: msg.options?.resumeCheckpoint || null,
      lastResults: null,
      totalBudgetMs: msg.options?.maxBnbMs ?? 2000,
      totalBudgetNodes: msg.options?.maxBnbNodes ?? 15_000,
      spentMs: 0,
      spentNodes: 0,
      pauseRequested: false,
    };
    setTimeout(stepActiveJob, 0);
  }
};
