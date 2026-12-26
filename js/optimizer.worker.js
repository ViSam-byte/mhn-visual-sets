/**
 * MHN Visual Sets — ES Module Web Worker for Non-Blocking Exact Pareto B&B Optimization
 *
 * Keeps the UI 60fps responsive on desktop & mobile while streaming:
 *   1. Immediate warm-start preview (Pareto-Beam + 1-Slot & 2-Slot refinement)
 *   2. Real-time Best-First Branch-and-Bound progress (LB, UB, Optimality Gap %, pruned states)
 *   3. Final verified Top 3 builds with exact search diagnostics
 */

import { optimizeBuilds } from './optimizer.js';

let cachedCatalog = null;

self.onmessage = (event) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'INIT') {
    cachedCatalog = msg.catalog;
    self.postMessage({ type: 'READY' });
    return;
  }

  if (msg.type === 'RUN') {
    const catalog = msg.catalog || cachedCatalog;
    if (!catalog) {
      self.postMessage({ type: 'ERROR', runId: msg.runId, error: 'Catalog not initialized in worker.' });
      return;
    }

    try {
      const results = optimizeBuilds(catalog, {
        ...msg.options,
        onProgress: (progress) => {
          self.postMessage({ type: 'PROGRESS', runId: msg.runId, progress });
        },
      });

      self.postMessage({
        type: 'DONE',
        runId: msg.runId,
        results,
        searchMeta: results.searchMeta,
      });
    } catch (err) {
      self.postMessage({
        type: 'ERROR',
        runId: msg.runId,
        error: err?.message || String(err),
      });
    }
  }
};
