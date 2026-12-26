#!/usr/bin/env node
/**
 * MHN Visual Sets — Phase 5 Resumable Multi-Worker Build Optimizer & Auditor CLI
 *
 * Usage:
 *   node scripts/resume_builds.mjs                         # Run or resume all 124 builds with adaptive budgets
 *   node scripts/resume_builds.mjs --workers=8             # Specify worker thread count (default: min(8, cpus-1))
 *   node scripts/resume_builds.mjs --budget-scale=2.0      # Multiply time/node budget per build
 *   node scripts/resume_builds.mjs --fresh                 # Ignore old checkpoints and start fresh
 *   node scripts/resume_builds.mjs --only-mode=BEGINNER    # Resume only builds of one mode (preserves all other 124)
 *
 * Persists checksummed, version-verified checkpoints under `data/checkpoints/<buildId>.json` so
 * interrupted or bounded runs can be resumed arbitrarily many times without losing work.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { recommendWeaponsForTarget } from '../js/optimizer.js';
import { ENGINE_VERSION, OPTIMIZER_VERSION } from '../js/verification.js';
import { CHECKPOINT_SCHEMA_VERSION } from '../js/checkpoint.js';

const ROOT = process.cwd();
const CATALOG_PATH = path.join(ROOT, 'data/mhn-catalog.json');
const BUILDS_PATH = path.join(ROOT, 'data/meta-builds.json');
const CHECKPOINT_DIR = path.join(ROOT, 'data/checkpoints');
const CHECKPOINT_INDEX_PATH = path.join(ROOT, 'data/checkpoint-index.json');
const REPORT_PATH = path.join(ROOT, 'data/phase5-audit-report.json');
const PHASE4_REPORT_PATH = path.join(ROOT, 'data/phase4-audit-report.json');

const args = process.argv.slice(2);
const getArg = (name, def) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=')[1] : def;
};
const hasFlag = (name) => args.includes(`--${name}`);

const WORKERS = Math.max(1, Math.min(os.cpus().length, Number(getArg('workers', Math.min(8, Math.max(1, os.cpus().length - 1))))));
const BUDGET_SCALE = Math.max(0.2, Number(getArg('budget-scale', 1.0)));
const FRESH = hasFlag('fresh');
const ONLY_MODE = getArg('only-mode', null);

fs.mkdirSync(CHECKPOINT_DIR, { recursive: true });
if (FRESH) {
  for (const f of fs.readdirSync(CHECKPOINT_DIR)) {
    if (f.endsWith('.json')) fs.unlinkSync(path.join(CHECKPOINT_DIR, f));
  }
}

const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
const previousBuilds = fs.existsSync(BUILDS_PATH) ? JSON.parse(fs.readFileSync(BUILDS_PATH, 'utf8')) : [];
const prevById = new Map(previousBuilds.map((b) => [b.id, b]));
const phase4Baseline = fs.existsSync(PHASE4_REPORT_PATH) ? JSON.parse(fs.readFileSync(PHASE4_REPORT_PATH, 'utf8')) : null;

const ELEMENT_DE = {
  FIRE: 'Feuer', WATER: 'Wasser', THUNDER: 'Donner', ICE: 'Eis', DRAGON: 'Drache',
  BLAST: 'Explosion', POISON: 'Gift', PARALYSIS: 'Lähmung', SLEEP: 'Schlaf', NO_ELEMENT: 'Rohschaden',
};

const ALL_CATEGORIES = Object.keys(catalog.weaponCategories);

function buildBlueprintList() {
  const specs = [];
  for (const cat of ALL_CATEGORIES) {
    const catDe = catalog.weaponCategories[cat].de;
    const catEn = catalog.weaponCategories[cat].en;

    const topFire = recommendWeaponsForTarget(catalog, { category: cat, element: 'FIRE', mode: 'ELEMENT_META' })[0]?.weapon;
    const topWater = recommendWeaponsForTarget(catalog, { category: cat, element: 'WATER', mode: 'ELEMENT_META' })[0]?.weapon;
    const topIce = recommendWeaponsForTarget(catalog, { category: cat, element: 'ICE', mode: 'ELEMENT_META' })[0]?.weapon;
    const topThunder = recommendWeaponsForTarget(catalog, { category: cat, element: 'THUNDER', mode: 'ELEMENT_META' })[0]?.weapon;
    const topDragon = recommendWeaponsForTarget(catalog, { category: cat, element: 'DRAGON', mode: 'ELEMENT_META' })[0]?.weapon;
    const topRaw = recommendWeaponsForTarget(catalog, { category: cat, mode: 'RAW_META' })[0]?.weapon;
    const topStatus = recommendWeaponsForTarget(catalog, { category: cat, mode: 'STATUS_META' })[0]?.weapon;
    const topBeginner = recommendWeaponsForTarget(catalog, { category: cat, mode: 'BEGINNER', weaponGrade: 6 })[0]?.weapon;

    const primaryRealW = topWater || topIce || topFire;
    if (primaryRealW) {
      specs.push({
        id: `${cat.toLowerCase()}-real-dps`, mode: 'REAL_DPS', weaponId: primaryRealW.id,
        weaponGrade: 10, armorGrade: 8, autoDriftsmelt: false,
        titleDe: `${ELEMENT_DE[primaryRealW.element]} Praxis-DPS (${primaryRealW.nameDe})`,
        titleEn: `${primaryRealW.element} Practice DPS (${primaryRealW.nameEn})`,
        sources: ['monsterhunternow.com', 'mhnowcalc.com', 'mhn.quest'],
      });
    }

    const endgameW = topIce || topFire;
    if (endgameW) {
      specs.push({
        id: `${cat.toLowerCase()}-endgame-ice`, mode: 'ENDGAME', weaponId: endgameW.id,
        weaponGrade: 10, armorGrade: 8, autoDriftsmelt: true,
        titleDe: `Endgame ${ELEMENT_DE[endgameW.element]} + Driftsmelt (${endgameW.nameDe})`,
        titleEn: `Endgame ${endgameW.element} + Driftsmelt (${endgameW.nameEn})`,
        sources: ['monsterhunternow.com', 'mhnowcalc.com', 'mhn.quest', 'mhnow.me'],
      });
    }

    const elemChoices = [topFire, topThunder, topDragon].filter(Boolean);
    const chosenElem = elemChoices[ALL_CATEGORIES.indexOf(cat) % elemChoices.length];
    if (chosenElem) {
      specs.push({
        id: `${cat.toLowerCase()}-elem-${chosenElem.element.toLowerCase()}`, mode: 'ELEMENT_META', weaponId: chosenElem.id,
        weaponGrade: 10, armorGrade: 8, autoDriftsmelt: true,
        titleDe: `${ELEMENT_DE[chosenElem.element]} Element-Meta (${chosenElem.nameDe})`,
        titleEn: `${chosenElem.element} Element Meta (${chosenElem.nameEn})`,
        sources: ['monsterhunternow.com', 'mhnowcalc.com', 'mhn.quest'],
      });
    }

    const maxW = topDragon || topWater || topFire;
    if (maxW) {
      specs.push({
        id: `${cat.toLowerCase()}-max-dps`, mode: 'MAX_DPS', weaponId: maxW.id,
        weaponGrade: 10, armorGrade: 8, autoDriftsmelt: true,
        titleDe: `Max DPS Ceiling · ${ELEMENT_DE[maxW.element]} (${maxW.nameDe})`,
        titleEn: `Max DPS Ceiling · ${maxW.element} (${maxW.nameEn})`,
        sources: ['monsterhunternow.com', 'mhnowcalc.com'],
      });
    }

    if (topRaw) {
      specs.push({
        id: `${cat.toLowerCase()}-raw-meta`, mode: 'RAW_META', weaponId: topRaw.id,
        weaponGrade: 10, armorGrade: 8, autoDriftsmelt: false,
        titleDe: `Rohschaden Allround-Meta (${topRaw.nameDe})`,
        titleEn: `Raw All-Purpose Meta (${topRaw.nameEn})`,
        sources: ['monsterhunternow.com', 'mhnowcalc.com', 'mhnow.me'],
      });
    }

    if (topStatus) {
      specs.push({
        id: `${cat.toLowerCase()}-status-meta`, mode: 'STATUS_META', weaponId: topStatus.id,
        weaponGrade: 10, armorGrade: 8, autoDriftsmelt: false,
        titleDe: `${ELEMENT_DE[topStatus.element]} Status-Meta (${topStatus.nameDe})`,
        titleEn: `${topStatus.element} Status Meta (${topStatus.nameEn})`,
        sources: ['monsterhunternow.com', 'mhnowcalc.com', 'mhn.quest'],
      });
    }

    const comfortW = topThunder || topWater || topRaw;
    if (comfortW) {
      specs.push({
        id: `${cat.toLowerCase()}-comfort`, mode: 'COMFORT', weaponId: comfortW.id,
        weaponGrade: 10, armorGrade: 8, autoDriftsmelt: false,
        titleDe: `Komfort & Überleben · ${catDe} (${comfortW.nameDe})`,
        titleEn: `Comfort & Survival · ${catEn} (${comfortW.nameEn})`,
        sources: ['monsterhunternow.com', 'mhnowcalc.com', 'mhnow.me'],
      });
    }

    const farmW = topRaw || topFire || topWater;
    if (farmW) {
      specs.push({
        id: `${cat.toLowerCase()}-farm`, mode: 'FARM', weaponId: farmW.id,
        weaponGrade: 10, armorGrade: 8, autoDriftsmelt: false,
        titleDe: `Teilezerstörer Farm-Set (${farmW.nameDe})`,
        titleEn: `Partbreaker Farm Set (${farmW.nameEn})`,
        sources: ['monsterhunternow.com', 'mhnowcalc.com', 'mhn.quest'],
      });
    }

    if (topBeginner) {
      specs.push({
        id: `${cat.toLowerCase()}-beginner`, mode: 'BEGINNER', weaponId: topBeginner.id,
        weaponGrade: 6, armorGrade: 6, autoDriftsmelt: false,
        titleDe: `Einsteiger-Set Grad 6 (${topBeginner.nameDe})`,
        titleEn: `Beginner Set Grade 6 (${topBeginner.nameEn})`,
        sources: ['monsterhunternow.com', 'mhnowcalc.com'],
      });
    }
  }
  return specs;
}

/**
 * Adaptive per-pass budget:
 *  - BEGINNER (small Grade-6 spaces): large budget to prove 0.00% mathematical optimality across all 14 classes!
 *  - RAW_META / FARM (medium spaces): substantial B&B budget per pass
 *  - Large Endgame / Element / Real / Max / Comfort / Status spaces: bounded resumable passes with memory guard
 */
function getAdaptiveBudget(spec) {
  let base;
  if (spec.mode === 'BEGINNER') {
    base = { maxBnbNodes: 250_000, maxBnbMs: 14_000, maxOpenNodes: 250_000 };
  } else if (spec.mode === 'RAW_META' || spec.mode === 'FARM') {
    base = { maxBnbNodes: 35_000, maxBnbMs: 3200, maxOpenNodes: 180_000 };
  } else {
    base = { maxBnbNodes: 20_000, maxBnbMs: 2200, maxOpenNodes: 150_000 };
  }
  return {
    maxBnbNodes: Math.round(base.maxBnbNodes * BUDGET_SCALE),
    maxBnbMs: Math.round(base.maxBnbMs * BUDGET_SCALE),
    maxOpenNodes: base.maxOpenNodes,
  };
}

async function runPool(specs) {
  const nowIso = new Date().toISOString().slice(0, 10);
  const tStart = performance.now();

  // Prioritize smaller spaces / closer-to-optimal builds first
  const activeSpecs = ONLY_MODE ? specs.filter((s) => s.mode === ONLY_MODE) : specs;
  const queue = [...activeSpecs];
  const resultsById = new Map();
  const cpMetaById = new Map();

  // Pre-seed untouched builds when --only-mode is used
  for (const b of previousBuilds) {
    if (!activeSpecs.some((s) => s.id === b.id)) {
      resultsById.set(b.id, b);
    }
  }

  let completed = 0;
  const totalJobs = queue.length;
  console.log(`Starting Phase 5 resumable run: ${totalJobs} builds across ${WORKERS} workers (budgetScale=${BUDGET_SCALE}, fresh=${FRESH})`);

  const workerUrl = new URL('./resume_worker.mjs', import.meta.url);

  await new Promise((resolve, reject) => {
    const workers = [];
    let activeCount = 0;
    let failed = false;

    const dispatch = (worker) => {
      if (failed) return;
      if (queue.length === 0) {
        worker.terminate();
        if (activeCount === 0) resolve();
        return;
      }
      const spec = queue.shift();
      activeCount++;
      worker.postMessage({
        spec,
        budget: getAdaptiveBudget(spec),
        nowIso,
        skipOptimal: !FRESH,
      });
    };

    const numWorkers = Math.min(WORKERS, totalJobs);
    for (let i = 0; i < numWorkers; i++) {
      const w = new Worker(workerUrl, {
        workerData: { catalogPath: CATALOG_PATH, checkpointDir: CHECKPOINT_DIR },
      });
      w.on('message', (msg) => {
        activeCount--;
        if (!msg.ok) {
          failed = true;
          reject(new Error(`Worker failed on ${msg.id}: ${msg.error}`));
          return;
        }
        resultsById.set(msg.id, msg.buildRecord);
        if (msg.checkpointMeta) cpMetaById.set(msg.id, msg.checkpointMeta);
        completed++;
        if (completed % 16 === 0 || completed === totalJobs) {
          const optCount = [...resultsById.values()].filter((b) => b.isProvablyOptimal).length;
          console.log(`  Progress: ${completed}/${totalJobs} | Provably optimal: ${optCount}/${specs.length} | Elapsed: ${((performance.now() - tStart) / 1000).toFixed(1)}s`);
        }
        dispatch(w);
      });
      w.on('error', (err) => {
        failed = true;
        reject(err);
      });
      workers.push(w);
      dispatch(w);
    }
  });

  // Preserve exact canonical blueprint ordering across all 124 builds
  const orderedBuilds = specs.map((s) => resultsById.get(s.id)).filter(Boolean);
  fs.writeFileSync(BUILDS_PATH, JSON.stringify(orderedBuilds, null, 2), 'utf8');

  // Update checkpoint index (compact summary of all 124 checkpoints for web/audit inspection)
  const existingIdx = fs.existsSync(CHECKPOINT_INDEX_PATH)
    ? JSON.parse(fs.readFileSync(CHECKPOINT_INDEX_PATH, 'utf8'))
    : { checkpoints: {} };
  for (const [id, meta] of cpMetaById.entries()) {
    existingIdx.checkpoints[id] = meta;
  }
  const indexPayload = {
    schemaVersion: CHECKPOINT_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    catalogVersion: catalog.meta?.updatedAt || null,
    engineVersion: ENGINE_VERSION,
    optimizerVersion: OPTIMIZER_VERSION,
    totalCheckpoints: Object.keys(existingIdx.checkpoints).length,
    checkpoints: existingIdx.checkpoints,
  };
  fs.writeFileSync(CHECKPOINT_INDEX_PATH, JSON.stringify(indexPayload, null, 2), 'utf8');

  // Compute comprehensive Phase-5 Audit Report directly from actual build records
  const statusCounts = {};
  const terminationCounts = {};
  const byMode = {};
  const gaps = [];
  let totalComputeMs = 0;
  let totalResumedRuns = 0;
  let improvedLowerBounds = 0;
  let reducedUpperBounds = 0;

  for (const b of orderedBuilds) {
    statusCounts[b.verificationStatus] = (statusCounts[b.verificationStatus] || 0) + 1;
    terminationCounts[b.terminationReason] = (terminationCounts[b.terminationReason] || 0) + 1;
    if (typeof b.optimalityGapPct === 'number') gaps.push(b.optimalityGapPct);
    totalComputeMs += b.searchDurationMs || 0;
    if ((b.resumeCount || 0) > 0) totalResumedRuns++;

    const prev = prevById.get(b.id);
    if (prev) {
      if (typeof b.lowerBound === 'number' && typeof prev.lowerBound === 'number' && b.lowerBound > prev.lowerBound) {
        improvedLowerBounds++;
      }
      if (typeof b.upperBound === 'number' && typeof prev.upperBound === 'number' && b.upperBound < prev.upperBound) {
        reducedUpperBounds++;
      }
    }

    if (!byMode[b.categoryMode]) byMode[b.categoryMode] = { count: 0, optimal: 0, partial: 0, gaps: [] };
    byMode[b.categoryMode].count++;
    if (b.isProvablyOptimal) byMode[b.categoryMode].optimal++;
    else byMode[b.categoryMode].partial++;
    if (typeof b.optimalityGapPct === 'number') byMode[b.categoryMode].gaps.push(b.optimalityGapPct);
  }

  gaps.sort((a, b) => a - b);
  const avgGap = gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 100) / 100 : null;
  const medianGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : null;
  const byModeSummary = {};
  for (const [m, info] of Object.entries(byMode)) {
    info.gaps.sort((a, b) => a - b);
    byModeSummary[m] = {
      count: info.count,
      optimal: info.optimal,
      partial: info.partial,
      minGapPct: info.gaps[0],
      avgGapPct: Math.round((info.gaps.reduce((a, b) => a + b, 0) / info.gaps.length) * 100) / 100,
      maxGapPct: info.gaps[info.gaps.length - 1],
    };
  }

  const wallClockMs = Math.round(performance.now() - tStart);
  const report = {
    generatedAt: new Date().toISOString(),
    catalogVersion: catalog.meta?.updatedAt || null,
    engineVersion: ENGINE_VERSION,
    optimizerVersion: OPTIMIZER_VERSION,
    checkpointSchemaVersion: CHECKPOINT_SCHEMA_VERSION,
    totalBuilds: orderedBuilds.length,
    statusCounts,
    terminationCounts,
    provablyOptimalCount: orderedBuilds.filter((b) => b.isProvablyOptimal).length,
    partiallyVerifiedCount: statusCounts.TEILWEISE_GEPRUEFT || 0,
    externallyValidatedCount: orderedBuilds.filter((b) => b.validationFlags?.externallyValidated).length,
    communityConfirmedCount: orderedBuilds.filter((b) => b.validationFlags?.communityConfirmed).length,
    outdatedOrUncheckedCount: (statusCounts.VERALTET || 0) + (statusCounts.NICHT_GEPRUEFT || 0),
    resumedBuildsCount: totalResumedRuns,
    completedSearchesCount: orderedBuilds.filter((b) => b.searchCompleted).length,
    improvedLowerBoundsVsPrev: improvedLowerBounds,
    reducedUpperBoundsVsPrev: reducedUpperBounds,
    cumulativeComputeMs: totalComputeMs,
    lastRunWallClockMs: wallClockMs,
    optimalityGapStats: {
      minPct: gaps[0] ?? null,
      medianPct: medianGap,
      avgPct: avgGap,
      maxPct: gaps[gaps.length - 1] ?? null,
    },
    phase4BaselineGapStats: phase4Baseline?.optimalityGapStats || null,
    phase4BaselineOptimalCount: phase4Baseline?.provablyOptimalCount ?? null,
    byMode: byModeSummary,
  };

  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');

  console.log('\n=== PHASE 5 RESUMABLE VERIFICATION SUMMARY ===');
  console.log(`Total builds: ${orderedBuilds.length} | Wall clock: ${(wallClockMs / 1000).toFixed(1)}s | Cumulative CPU: ${(totalComputeMs / 1000).toFixed(1)}s`);
  console.log('Status counts:', statusCounts);
  console.log('Termination counts:', terminationCounts);
  console.log('Optimality gaps (%):', report.optimalityGapStats);
  console.log(`Resumed builds: ${totalResumedRuns} | Improved LB vs prev: ${improvedLowerBounds} | Reduced UB vs prev: ${reducedUpperBounds}`);
  console.log('By mode:', JSON.stringify(byModeSummary, null, 2));
}

const specs = buildBlueprintList();
runPool(specs).catch((err) => {
  console.error(err);
  process.exit(1);
});
