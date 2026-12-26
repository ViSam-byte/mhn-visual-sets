#!/usr/bin/env node
/**
 * Phase 4 Verified Build Generator & Auditor
 *
 * Re-computes and audits all 124 builds in data/meta-builds.json across ALL 14 weapon classes
 * and ALL 9 optimization modes (A–I) using:
 *  - Audited MHN damage engine (v4.1.0)
 *  - Exact Pareto Dominance + Zero-Loophole Bucket-Capped Best-First Branch-and-Bound
 *  - Adaptive search budgets (generous budget on small Beginner spaces to prove 0.00% optimality;
 *    honest bounded search with TEILWEISE_GEPRUEFT on large spaces when time/node limit is reached)
 *  - Single-source-of-truth `assessBuildVerification()` (ZERO automatic S+ META / S META promotion!)
 */

import fs from 'node:fs';
import { ELEMENT_TYPES, STATUS_TYPES } from '../js/engine.js';
import { optimizeBuilds, recommendWeaponsForTarget, OPTIMIZATION_MODES } from '../js/optimizer.js';
import { assessBuildVerification, ENGINE_VERSION, OPTIMIZER_VERSION } from '../js/verification.js';

const catalog = JSON.parse(fs.readFileSync('data/mhn-catalog.json', 'utf8'));
const previousBuilds = fs.existsSync('data/meta-builds.json')
  ? JSON.parse(fs.readFileSync('data/meta-builds.json', 'utf8'))
  : [];

const previousTagCounts = {};
for (const b of previousBuilds) {
  previousTagCounts[b.tagDe] = (previousTagCounts[b.tagDe] || 0) + 1;
}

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
 * Adaptive B&B search budget:
 *  - BEGINNER (smaller Grade-6 Pareto space, ~500k–1.8M): generous budget to genuinely close to 0.00%
 *  - RAW_META / FARM (medium space, ~9M–30M, no auto-drift): solid B&B budget
 *  - Full Endgame/Element/Max/Comfort/Status spaces: bounded B&B with honest TEILWEISE_GEPRUEFT reporting
 */
function getAdaptiveBudget(spec) {
  if (spec.mode === 'BEGINNER') {
    return { maxBnbNodes: 90_000, maxBnbMs: 6500 };
  }
  if (spec.mode === 'RAW_META' || spec.mode === 'FARM') {
    return { maxBnbNodes: 14_000, maxBnbMs: 1100 };
  }
  return { maxBnbNodes: 8_000, maxBnbMs: 750 };
}

const specs = buildBlueprintList();
const builds = [];
const nowIso = new Date().toISOString().slice(0, 10);
const t0 = performance.now();

for (let i = 0; i < specs.length; i++) {
  const spec = specs[i];
  const budget = getAdaptiveBudget(spec);

  const results = optimizeBuilds(catalog, {
    weaponId: spec.weaponId,
    mode: spec.mode,
    weaponGrade: spec.weaponGrade,
    armorGrade: spec.armorGrade,
    autoDriftsmelt: spec.autoDriftsmelt,
    maxBnbNodes: budget.maxBnbNodes,
    maxBnbMs: budget.maxBnbMs,
  });

  const best = results[0];
  const ev = best.evaluation;
  const sm = best.searchMeta;
  const w = catalog.weapons[spec.weaponId];
  const modeMeta = OPTIMIZATION_MODES[spec.mode];

  // Single-source-of-truth Phase-4 verification & honest rating (ZERO automatic S+ META!)
  const verification = assessBuildVerification({
    catalog,
    weaponId: w.id,
    armorIds: best.armorIds,
    driftsmelts: best.driftsmelts,
    mode: spec.mode,
    evaluation: ev,
    searchMeta: sm,
    externalValidations: [], // No per-build external validation claimed without concrete comparison record!
    communityReferences: [], // No community build confirmation claimed without concrete build reference!
    verificationDate: nowIso,
  });

  const topSkillsDe = ev.skills.slice(0, 3).map((s) => `${catalog.skills[s.id]?.nameDe || s.id} St. ${s.level}`).join(' · ');
  const topSkillsEn = ev.skills.slice(0, 3).map((s) => `${catalog.skills[s.id]?.nameEn || s.id} Lv.${s.level}`).join(' · ');

  builds.push({
    id: spec.id,
    titleDe: spec.titleDe,
    titleEn: spec.titleEn,
    tagDe: verification.tagDe,
    tagEn: verification.tagEn,
    categoryMode: spec.mode,
    playstyle: spec.mode === 'FARM' ? 'FARM' : spec.mode === 'COMFORT' ? 'COMFORT' : spec.mode === 'BEGINNER' ? 'BEGINNER' : ELEMENT_TYPES.includes(w.element) ? 'ELEMENT' : STATUS_TYPES.includes(w.element) ? 'STATUS' : 'RAW',
    focusDe: `${modeMeta.nameDe} · ${topSkillsDe}`,
    focusEn: `${modeMeta.nameEn} · ${topSkillsEn}`,
    weapon: w.id,
    category: w.category,
    element: w.element,
    weaponGrade: spec.weaponGrade,
    armorGrade: spec.armorGrade,
    armor: best.armorIds,
    driftsmelts: best.driftsmelts,
    computedSkills: ev.skills.map((s) => ({ id: s.id, level: s.level, rawLevel: s.rawLevel })),

    // === ALL 22 REQUIRED PHASE-4 VERIFICATION & DIAGNOSTIC FIELDS ===
    verificationStatus: verification.verificationStatus,
    verificationDate: verification.verificationDate,
    validationFlags: verification.validationFlags,
    catalogVersion: verification.catalogVersion,
    engineVersion: verification.engineVersion,
    optimizerVersion: verification.optimizerVersion,
    searchStrategy: verification.searchStrategy,
    searchCompleted: verification.searchCompleted,
    isProvablyOptimal: verification.isProvablyOptimal,
    optimalityGapPct: verification.optimalityGapPct,
    lowerBound: verification.lowerBound,
    upperBound: verification.upperBound,
    rawSpace: verification.rawSpace,
    paretoSpace: verification.paretoSpace,
    evaluatedCount: verification.evaluatedCount,
    prunedByBoundCount: verification.prunedByBoundCount,
    searchDurationMs: verification.searchDurationMs,
    terminationReason: verification.terminationReason,
    validationSources: verification.validationSources,
    validationNotes: verification.validationNotes,
    warnings: verification.warnings,
    buildQuality: verification.buildQuality,
    metaEvidence: verification.metaEvidence,
    certaintyStatementDe: verification.certaintyStatementDe,
    certaintyStatementEn: verification.certaintyStatementEn,

    // Backwards-compatible convenience blocks for UI rendering
    verifiedAt: verification.verificationDate,
    searchMeta: {
      strategy: verification.searchStrategy,
      searchCompleted: verification.searchCompleted,
      terminationReason: verification.terminationReason,
      isProvablyOptimal: verification.isProvablyOptimal,
      proofLabelDe: sm.proofLabelDe,
      rawSpace: verification.rawSpace,
      paretoSpace: verification.paretoSpace,
      evaluatedCount: verification.evaluatedCount,
      prunedByBoundCount: verification.prunedByBoundCount,
      bnbNodesExpanded: sm.bnbNodesExpanded,
      lowerBound: verification.lowerBound,
      upperBound: verification.upperBound,
      optimalityGapPct: verification.optimalityGapPct,
      elapsedMs: verification.searchDurationMs,
    },
    metrics: {
      realDps: ev.realDps.totalDamage,
      maxDps: ev.maxDps.totalDamage,
      rawDamage: ev.realDps.rawDamage,
      elementDamage: ev.realDps.elementDamage,
      affinity: ev.realDps.affinity,
      comfortScore: ev.comfortScore,
      farmScore: ev.farmScore,
      statusValue: ev.statusValue,
      partbreakMultiplier: ev.partbreakMultiplier,
      inactiveSecretsCount: ev.inactiveSecrets.length,
      blockedSkillsCount: ev.blockedSkills.length,
      warningsCount: verification.warnings.length,
    },
    alternatives: results.slice(1).map((alt) => ({
      rank: alt.rank,
      armor: alt.armorIds,
      driftsmelts: alt.driftsmelts,
      realDps: alt.evaluation.realDps.totalDamage,
      maxDps: alt.evaluation.maxDps.totalDamage,
      diffRealPct: alt.diffRealPct,
    })),
    sources: spec.sources,
  });

  if ((i + 1) % 20 === 0 || i === specs.length - 1) {
    const optSoFar = builds.filter((b) => b.isProvablyOptimal).length;
    console.log(`Progress: ${i + 1}/${specs.length} builds evaluated (provably optimal so far: ${optSoFar})`);
  }
}

fs.writeFileSync('data/meta-builds.json', JSON.stringify(builds, null, 2), 'utf8');

// Compute comprehensive Phase-4 audit statistics
const statusCounts = {};
const tagCounts = {};
const terminationCounts = {};
const byMode = {};
const gaps = [];

for (const b of builds) {
  statusCounts[b.verificationStatus] = (statusCounts[b.verificationStatus] || 0) + 1;
  tagCounts[b.tagDe] = (tagCounts[b.tagDe] || 0) + 1;
  terminationCounts[b.terminationReason] = (terminationCounts[b.terminationReason] || 0) + 1;
  if (typeof b.optimalityGapPct === 'number') gaps.push(b.optimalityGapPct);

  if (!byMode[b.categoryMode]) {
    byMode[b.categoryMode] = { count: 0, optimal: 0, partial: 0, gaps: [] };
  }
  byMode[b.categoryMode].count++;
  if (b.isProvablyOptimal) byMode[b.categoryMode].optimal++;
  else byMode[b.categoryMode].partial++;
  if (typeof b.optimalityGapPct === 'number') byMode[b.categoryMode].gaps.push(b.optimalityGapPct);
}

gaps.sort((a, b) => a - b);
const avgGap = gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 100) / 100 : null;
const medianGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : null;
const minGap = gaps.length ? gaps[0] : null;
const maxGap = gaps.length ? gaps[gaps.length - 1] : null;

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

const totalElapsedMs = Math.round(performance.now() - t0);
const auditReport = {
  generatedAt: new Date().toISOString(),
  catalogVersion: catalog.meta?.updatedAt || null,
  engineVersion: ENGINE_VERSION,
  optimizerVersion: OPTIMIZER_VERSION,
  totalBuildsOriginallyAudited: previousBuilds.length,
  totalBuildsRecalculated: builds.length,
  previousTagCounts,
  newTagCounts: tagCounts,
  correctedSPlusMetaCount: (previousTagCounts['S+ META'] || 0) - (tagCounts['S+ META'] || 0),
  correctedSMetaCount: (previousTagCounts['S META'] || 0) - (tagCounts['S META'] || 0),
  statusCounts,
  terminationCounts,
  provablyOptimalCount: builds.filter((b) => b.isProvablyOptimal).length,
  abortedSearchCount: builds.filter((b) => !b.searchCompleted).length,
  externallyValidatedCount: builds.filter((b) => b.validationFlags.externallyValidated).length,
  communityConfirmedCount: builds.filter((b) => b.validationFlags.communityConfirmed).length,
  outdatedOrUncheckedCount: builds.filter((b) => b.verificationStatus === 'VERALTET' || b.verificationStatus === 'NICHT_GEPRUEFT').length,
  optimalityGapStats: {
    minPct: minGap,
    medianPct: medianGap,
    avgPct: avgGap,
    maxPct: maxGap,
  },
  byMode: byModeSummary,
  totalDurationMs: totalElapsedMs,
};

fs.writeFileSync('data/phase4-audit-report.json', JSON.stringify(auditReport, null, 2), 'utf8');

console.log('\n=== PHASE 4 BUILD RE-VERIFICATION SUMMARY ===');
console.log(`Total builds: ${builds.length} in ${(totalElapsedMs / 1000).toFixed(1)}s`);
console.log('Status counts:', statusCounts);
console.log('Termination counts:', terminationCounts);
console.log('Optimality gaps (%):', auditReport.optimalityGapStats);
console.log('Corrected S+ META tags:', auditReport.correctedSPlusMetaCount, '| Corrected S META tags:', auditReport.correctedSMetaCount);
console.log('By mode:', JSON.stringify(byModeSummary, null, 2));
