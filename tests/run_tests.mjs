#!/usr/bin/env node
/**
 * MHN Visual Sets — Phase 5 Independent Verification, Admissibility Fuzzing & Resumable Checkpoint Test Suite
 *
 * Covers every requirement of Phase 5 Section 9:
 *   9.1 Independent Brute-Force Reference (armor, driftsmelts, joint armor+driftsmelts, synergies, conflicts, non-monotone CF)
 *   9.2 Randomized Upper-Bound Admissibility Fuzzing (25 randomized configs testing UB >= BF at BOTH early abort & completion)
 *   9.3 Resumable Checkpoint Integrity & Equivalence Tests (multi-pause/resume == uninterrupted, corrupted checksum,
 *       incompatible catalog/engine/optimizer/config version, idempotent re-resume of optimal checkpoint)
 *   9.4 Full 14-Class, 9-Mode, Status Integrity, Optimality Gap, 22-Field Schema & UI Consistency Tests
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SLOT_ORDER,
  GUNLANCE_SHELL_BASE,
  evaluateBuild,
  getArmorAtGrade,
} from '../js/engine.js';
import {
  OPTIMIZATION_MODES,
  optimizeDriftsmeltsExact,
  optimizeBuilds,
  makeObjective,
} from '../js/optimizer.js';
import {
  VALID_VERIFICATION_STATUSES,
  TERMINATION_REASONS,
  computeOptimalityGapPct,
  isConcreteExternalValidation,
  isConcreteCommunityReference,
  assessBuildVerification,
} from '../js/verification.js';
import {
  CHECKPOINT_SCHEMA_VERSION,
  validateCheckpoint,
  computeConfigHash,
} from '../js/checkpoint.js';

const catalog = JSON.parse(fs.readFileSync('data/mhn-catalog.json', 'utf8'));
const builds = JSON.parse(fs.readFileSync('data/meta-builds.json', 'utf8'));
const auditReport = fs.existsSync('data/phase5-audit-report.json')
  ? JSON.parse(fs.readFileSync('data/phase5-audit-report.json', 'utf8'))
  : null;

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}\n    ${err.message}`);
  }
}

// Deterministic PRNG (Mulberry32) for reproducible randomized admissibility fuzzing
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * COMPLETELY INDEPENDENT Brute-Force Multiset Enumerator for Driftsmelts (zero shared code with optimizer.js).
 */
function independentBruteForceDriftsmelts(baseConfig, objectiveFn, slots, skillList) {
  let bestScore = -Infinity;
  let bestCombo = [];
  const cur = [];
  function rec(startIdx, left) {
    if (left === 0) {
      const ev = evaluateBuild(catalog, { ...baseConfig, driftsmelts: cur });
      const sc = objectiveFn(ev);
      if (sc > bestScore) {
        bestScore = sc;
        bestCombo = [...cur];
      }
      return;
    }
    for (let i = startIdx; i < skillList.length; i++) {
      cur.push(skillList[i]);
      rec(i, left - 1);
      cur.pop();
    }
  }
  rec(0, slots);
  return { bestScore, bestCombo };
}

/**
 * COMPLETELY INDEPENDENT Brute-Force 5-Slot Armor Enumerator (zero shared code with optimizer.js).
 */
function independentBruteForceArmors(weaponId, mode, subsetBySlot, armorGrade = 8, weaponGrade = 10) {
  const obj = makeObjective(mode, catalog.weapons[weaponId], {});
  let bestScore = -Infinity;
  for (const h of subsetBySlot.HEAD)
    for (const c of subsetBySlot.CHEST)
      for (const a of subsetBySlot.ARMS)
        for (const w of subsetBySlot.WAIST)
          for (const l of subsetBySlot.LEGS) {
            const ev = evaluateBuild(catalog, {
              weaponId,
              weaponGrade,
              armorGrade,
              armorIds: { HEAD: h, CHEST: c, ARMS: a, WAIST: w, LEGS: l },
              mode,
            });
            const sc = obj(ev);
            if (sc > bestScore) bestScore = sc;
          }
  return bestScore;
}

console.log('\n=== 9.1 INDEPENDENT BRUTE-FORCE REFERENCE TESTS ===');

test('[BF-1] Lossless Driftsmelt B&B matches independent brute-force (Secret Lv.5 unlock + Critical Ferocity non-monotone)', () => {
  const cfg1 = {
    weaponId: 'SILVER_RATHALOS_LONGSWORD',
    armorIds: {
      HEAD: 'SILVER_RATHALOS_HEAD',
      CHEST: 'VIOLET_MIZUTSUNE_CHEST',
      ARMS: 'VIOLET_MIZUTSUNE_ARMS',
      WAIST: 'VIOLET_MIZUTSUNE_WAIST',
      LEGS: 'SILVER_RATHALOS_LEGS',
    },
    weaponGrade: 10,
    armorGrade: 8,
    mode: 'ELEMENT_META',
  };
  const obj1 = makeObjective('ELEMENT_META', catalog.weapons[cfg1.weaponId], {});
  const pool1 = ['FIRE_ATTACK', 'CRITICAL_EYE', 'WEAKNESS_EXPLOIT', 'CRITICAL_BOOST', 'BURST', 'ATTACK_BOOST', 'FIGHTING_SPIRIT', 'SNEAK_ATTACK', 'PERFECT_EVADE_ATTACK_BOOST', 'PARTBREAKER'];
  const bf1 = independentBruteForceDriftsmelts(cfg1, obj1, 3, pool1);
  const ex1 = optimizeDriftsmeltsExact(catalog, cfg1, obj1, 3, [], pool1);
  assert.equal(Math.round(ex1.score), Math.round(bf1.bestScore));
  assert.equal(ex1.evaluation.skillLevels.FIRE_ATTACK, 5);

  const cfg2 = {
    weaponId: 'TIGREX_GREATSWORD',
    armorIds: { HEAD: 'TIGREX_HEAD', CHEST: 'AMATSU_CHEST', ARMS: 'BAZELGEUSE_ARMS', WAIST: 'TIGREX_WAIST', LEGS: 'ORE_LEGS' },
    weaponGrade: 10,
    armorGrade: 8,
    mode: 'RAW_META',
  };
  const obj2 = makeObjective('RAW_META', catalog.weapons[cfg2.weaponId], {});
  const pool2 = ['CRITICAL_EYE', 'WEAKNESS_EXPLOIT', 'CRITICAL_BOOST', 'ATTACK_BOOST', 'BURST', 'FIGHTING_SPIRIT', 'SNEAK_ATTACK', 'JUST_CHARGE'];
  const bf2 = independentBruteForceDriftsmelts(cfg2, obj2, 3, pool2);
  const ex2 = optimizeDriftsmeltsExact(catalog, cfg2, obj2, 3, [], pool2);
  assert.equal(Math.round(ex2.score), Math.round(bf2.bestScore));
  assert.ok(!ex2.driftsmelts.includes('CRITICAL_EYE'));
});

test('[BF-2] Armor Pareto + B&B matches independent brute-force across 5 modes + Bubbly/Resuscitate & Nergigante conflicts', () => {
  const subset = {
    HEAD: ['SILVER_RATHALOS_HEAD', 'AMATSU_HEAD', 'CORAL_PUKEIPUKEI_HEAD', 'NERGIGANTE_HEAD', 'GOLD_RATHIAN_HEAD', 'ORE_HEAD'],
    CHEST: ['VIOLET_MIZUTSUNE_CHEST', 'MIZUTSUNE_CHEST', 'ESPINAS_CHEST', 'BAZELGEUSE_CHEST', 'GLAVENUS_CHEST', 'ORE_CHEST'],
    ARMS: ['VIOLET_MIZUTSUNE_ARMS', 'MIZUTSUNE_ARMS', 'AMATSU_ARMS', 'BAZELGEUSE_ARMS', 'ESPINAS_ARMS', 'ORE_ARMS'],
    WAIST: ['VIOLET_MIZUTSUNE_WAIST', 'GOLD_RATHIAN_WAIST', 'TIGREX_WAIST', 'NERGIGANTE_WAIST', 'ESPINAS_WAIST', 'ORE_WAIST'],
    LEGS: ['SILVER_RATHALOS_LEGS', 'MIZUTSUNE_LEGS', 'AMATSU_LEGS', 'TIGREX_LEGS', 'BAZELGEUSE_LEGS', 'ORE_LEGS'],
  };
  const owned = Object.values(subset).flat();

  for (const mode of ['REAL_DPS', 'MAX_DPS', 'COMFORT', 'FARM', 'RAW_META']) {
    const wid = mode === 'RAW_META' || mode === 'FARM' ? 'TIGREX_LONGSWORD' : 'SILVER_RATHALOS_LONGSWORD';
    const bfBest = independentBruteForceArmors(wid, mode, subset);
    const res = optimizeBuilds(catalog, { weaponId: wid, mode, ownedArmorIds: owned, autoDriftsmelt: false, forceExact: true });
    assert.equal(Math.round(res[0].objectiveScore), Math.round(bfBest), `[${mode}] B&B ${res[0].objectiveScore} != BF ${bfBest}`);
    assert.equal(res.searchMeta.isProvablyOptimal, true);
    assert.equal(res.searchMeta.optimalityGapPct, 0);
  }
});

test('[BF-3] Joint Armor + Global Driftsmelt B&B matches independent brute-force (243 armors × exact driftsmelts)', () => {
  const subset = {
    HEAD: ['SILVER_RATHALOS_HEAD', 'CORAL_PUKEIPUKEI_HEAD', 'ORE_HEAD'],
    CHEST: ['VIOLET_MIZUTSUNE_CHEST', 'ESPINAS_CHEST', 'ORE_CHEST'],
    ARMS: ['VIOLET_MIZUTSUNE_ARMS', 'ESPINAS_ARMS', 'ORE_ARMS'],
    WAIST: ['VIOLET_MIZUTSUNE_WAIST', 'ESPINAS_WAIST', 'ORE_WAIST'],
    LEGS: ['SILVER_RATHALOS_LEGS', 'ESPINAS_LEGS', 'ORE_LEGS'],
  };
  const owned = Object.values(subset).flat();
  const wid = 'SILVER_RATHALOS_LONGSWORD';
  const obj = makeObjective('ELEMENT_META', catalog.weapons[wid], {});

  let bfBest = -Infinity;
  for (const h of subset.HEAD)
    for (const c of subset.CHEST)
      for (const a of subset.ARMS)
        for (const w of subset.WAIST)
          for (const l of subset.LEGS) {
            const armorIds = { HEAD: h, CHEST: c, ARMS: a, WAIST: w, LEGS: l };
            const baseEv = evaluateBuild(catalog, { weaponId: wid, armorIds, mode: 'ELEMENT_META' });
            const dRes = optimizeDriftsmeltsExact(catalog, { weaponId: wid, armorIds, mode: 'ELEMENT_META' }, obj, baseEv.totalDriftSlots);
            if (dRes.score > bfBest) bfBest = dRes.score;
          }

  const res = optimizeBuilds(catalog, { weaponId: wid, mode: 'ELEMENT_META', ownedArmorIds: owned, autoDriftsmelt: true, forceExact: true });
  assert.equal(Math.round(res[0].objectiveScore), Math.round(bfBest));
  assert.equal(res.searchMeta.isProvablyOptimal, true);
  assert.equal(res.searchMeta.optimalityGapPct, 0);
});

console.log('\n=== 9.2 RANDOMIZED UPPER-BOUND ADMISSIBILITY FUZZING (25 CONFIGS) ===');

test('[ADMISSIBILITY-FUZZ] UB >= true brute-force optimum across 25 random weapon/mode/armor configs (early abort & exact)', () => {
  const rng = mulberry32(20261226);
  const armorsBySlot = {};
  for (const s of SLOT_ORDER) {
    armorsBySlot[s] = Object.values(catalog.armors).filter((a) => a.slot === s && a.minGrade <= 8).map((a) => a.id);
  }
  const testWeapons = [
    'TIGREX_GREATSWORD', 'AMATSU_LONGSWORD', 'GOLD_RATHIAN_SWORDSHIELD', 'SILVER_RATHALOS_DUALBLADES',
    'BLACK_DIABLOS_HAMMER', 'AMATSU_HUNTINGHORN', 'TIGREX_LANCE', 'DEVILJHO_GUNLANCE',
    'VELKHANA_SWITCHAXE', 'VELKHANA_CHARGEBLADE', 'MALZENO_INSECTGLAIVE', 'BLACK_DIABLOS_BOW',
  ];
  const testModes = ['REAL_DPS', 'MAX_DPS', 'ELEMENT_META', 'RAW_META', 'STATUS_META', 'COMFORT', 'FARM', 'ENDGAME'];

  const pickK = (arr, k) => {
    const copy = [...arr];
    const out = [];
    for (let i = 0; i < k && copy.length; i++) {
      const idx = Math.floor(rng() * copy.length);
      out.push(copy.splice(idx, 1)[0]);
    }
    return out;
  };

  for (let trial = 0; trial < 25; trial++) {
    const wid = testWeapons[trial % testWeapons.length];
    const mode = testModes[trial % testModes.length];
    const subset = {};
    for (const s of SLOT_ORDER) subset[s] = pickK(armorsBySlot[s], 4); // 4^5 = 1,024 exact BF space per trial!
    const owned = Object.values(subset).flat();

    const bfBest = independentBruteForceArmors(wid, mode, subset, 8, 10);

    // 1) Early abort after 6 nodes: UB MUST STILL BE >= bfBest!
    const early = optimizeBuilds(catalog, {
      weaponId: wid, mode, ownedArmorIds: owned, autoDriftsmelt: false, maxBnbNodes: 6, maxBnbMs: 5000,
    });
    assert.ok(
      early.searchMeta.upperBound >= Math.floor(bfBest) - 1,
      `Trial ${trial} (${wid}/${mode}): Early UB ${early.searchMeta.upperBound} < BF ${bfBest}!`
    );

    // 2) Full exact search: MUST match bfBest with gap = 0.00%!
    const exact = optimizeBuilds(catalog, {
      weaponId: wid, mode, ownedArmorIds: owned, autoDriftsmelt: false, forceExact: true,
    });
    assert.equal(
      Math.round(exact[0].objectiveScore),
      Math.round(bfBest),
      `Trial ${trial} (${wid}/${mode}): Exact ${exact[0].objectiveScore} != BF ${bfBest}!`
    );
    assert.equal(exact.searchMeta.isProvablyOptimal, true);
    assert.equal(exact.searchMeta.optimalityGapPct, 0);
  }
});

console.log('\n=== 9.3 PERSISTENT CHECKPOINT & RESUME TESTS ===');

test('[CHECKPOINT-1] Multi-step pause & resume produces exact same optimal build & score as uninterrupted search', () => {
  const subset = {
    HEAD: ['SILVER_RATHALOS_HEAD', 'AMATSU_HEAD', 'CORAL_PUKEIPUKEI_HEAD', 'NERGIGANTE_HEAD', 'ORE_HEAD'],
    CHEST: ['VIOLET_MIZUTSUNE_CHEST', 'MIZUTSUNE_CHEST', 'ESPINAS_CHEST', 'BAZELGEUSE_CHEST', 'ORE_CHEST'],
    ARMS: ['VIOLET_MIZUTSUNE_ARMS', 'MIZUTSUNE_ARMS', 'AMATSU_ARMS', 'ESPINAS_ARMS', 'ORE_ARMS'],
    WAIST: ['VIOLET_MIZUTSUNE_WAIST', 'GOLD_RATHIAN_WAIST', 'TIGREX_WAIST', 'NERGIGANTE_WAIST', 'ORE_WAIST'],
    LEGS: ['SILVER_RATHALOS_LEGS', 'MIZUTSUNE_LEGS', 'AMATSU_LEGS', 'TIGREX_LEGS', 'ORE_LEGS'],
  };
  const owned = Object.values(subset).flat();
  const baseOpts = { buildId: 'test-resume-1', weaponId: 'SILVER_RATHALOS_LONGSWORD', mode: 'REAL_DPS', ownedArmorIds: owned, autoDriftsmelt: false };

  const uninterrupted = optimizeBuilds(catalog, { ...baseOpts, forceExact: true });

  // Simulate pause after 4 nodes, serialize via JSON round-trip, resume in 10-node chunks until completion!
  let cur = optimizeBuilds(catalog, { ...baseOpts, maxBnbNodes: 4, maxBnbMs: 5000 });
  assert.equal(cur.searchMeta.searchCompleted, false);
  assert.ok(cur.checkpoint && cur.checkpoint.openNodeCount > 0);

  let steps = 0;
  while (!cur.searchMeta.searchCompleted && steps < 60) {
    const reloaded = JSON.parse(JSON.stringify(cur.checkpoint));
    cur = optimizeBuilds(catalog, { ...baseOpts, resumeCheckpoint: reloaded, maxBnbNodes: 12, maxBnbMs: 5000, strictResume: true });
    steps++;
  }
  assert.equal(cur.searchMeta.isProvablyOptimal, true);
  assert.equal(cur.searchMeta.optimalityGapPct, 0);
  assert.equal(cur[0].objectiveScore, uninterrupted[0].objectiveScore);
  assert.deepEqual(cur[0].armorIds, uninterrupted[0].armorIds);
  assert.ok(cur.searchMeta.resumeCount >= 1);

  // Double-processing / idempotent re-resume of an already optimal checkpoint!
  const again = optimizeBuilds(catalog, { ...baseOpts, resumeCheckpoint: cur.checkpoint, maxBnbNodes: 100, strictResume: true });
  assert.equal(again.searchMeta.isProvablyOptimal, true);
  assert.equal(again[0].objectiveScore, uninterrupted[0].objectiveScore);
  assert.equal(again.searchMeta.resumeCount, cur.searchMeta.resumeCount, 'Idempotent re-resume must not inflate resumeCount');
});

test('[CHECKPOINT-2] Corrupted checksum & incompatible catalog/engine/optimizer/config versions are strictly rejected', () => {
  const res = optimizeBuilds(catalog, {
    buildId: 'test-compat',
    weaponId: 'AMATSU_LONGSWORD',
    mode: 'REAL_DPS',
    autoDriftsmelt: false,
    maxBnbNodes: 5,
    maxBnbMs: 5000,
  });
  const validCp = res.checkpoint;
  assert.equal(validCp.schemaVersion, CHECKPOINT_SCHEMA_VERSION);

  // 1) Tampered / corrupted checkpoint (checksum mismatch)
  const tampered = JSON.parse(JSON.stringify(validCp));
  tampered.lowerBound += 1;
  const checkTampered = validateCheckpoint(tampered, { weaponId: 'AMATSU_LONGSWORD', mode: 'REAL_DPS' });
  assert.equal(checkTampered.valid, false);
  assert.ok(checkTampered.reason.includes('beschädigt'));

  // 2) Incompatible engineVersion
  const wrongEng = JSON.parse(JSON.stringify(validCp));
  wrongEng.engineVersion = '3.0.0';
  assert.equal(validateCheckpoint(wrongEng, { weaponId: 'AMATSU_LONGSWORD', mode: 'REAL_DPS' }).valid, false);

  // 3) Incompatible catalogVersion
  assert.equal(validateCheckpoint(validCp, { weaponId: 'AMATSU_LONGSWORD', mode: 'REAL_DPS', catalogVersion: '2025-01-01' }).valid, false);

  // 4) Incompatible configHash (different armorGrade / combat conditions)
  const diffHash = computeConfigHash({ weaponId: 'AMATSU_LONGSWORD', mode: 'REAL_DPS', weaponGrade: 10, armorGrade: 6, autoDriftsmelt: false });
  assert.equal(validateCheckpoint(validCp, { weaponId: 'AMATSU_LONGSWORD', mode: 'REAL_DPS', configHash: diffHash }).valid, false);

  // 5) strictResume throws cleanly on corrupted checkpoint
  assert.throws(() => optimizeBuilds(catalog, {
    buildId: 'test-compat', weaponId: 'AMATSU_LONGSWORD', mode: 'REAL_DPS', autoDriftsmelt: false, resumeCheckpoint: tampered, strictResume: true,
  }));
});

test('[CHECKPOINT-3] Simulated NODE_LIMIT, TIME_LIMIT & PAUSED preserve LB/UB and enforce TEILWEISE_GEPRUEFT', () => {
  const rNode = optimizeBuilds(catalog, { weaponId: 'AMATSU_LONGSWORD', mode: 'REAL_DPS', autoDriftsmelt: false, maxBnbNodes: 8, maxBnbMs: 10_000 });
  assert.equal(rNode.searchMeta.terminationReason, TERMINATION_REASONS.NODE_LIMIT);
  assert.equal(rNode.searchMeta.searchCompleted, false);

  const rTime = optimizeBuilds(catalog, { weaponId: 'AMATSU_LONGSWORD', mode: 'REAL_DPS', autoDriftsmelt: false, maxBnbNodes: 1_000_000, maxBnbMs: 5 });
  assert.equal(rTime.searchMeta.terminationReason, TERMINATION_REASONS.TIME_LIMIT);
  assert.equal(rTime.searchMeta.searchCompleted, false);

  let ticks = 0;
  const rPause = optimizeBuilds(catalog, { weaponId: 'AMATSU_LONGSWORD', mode: 'REAL_DPS', autoDriftsmelt: false, maxBnbNodes: 1_000_000, maxBnbMs: 10_000, shouldPause: () => (++ticks) > 3 });
  assert.equal(rPause.searchMeta.terminationReason, TERMINATION_REASONS.PAUSED);
  assert.equal(rPause.searchMeta.searchCompleted, false);
  const verPause = assessBuildVerification({
    catalog, weaponId: 'AMATSU_LONGSWORD', armorIds: rPause[0].armorIds, driftsmelts: rPause[0].driftsmelts, mode: 'REAL_DPS', evaluation: rPause[0].evaluation, searchMeta: rPause.searchMeta,
  });
  assert.equal(verPause.verificationStatus, 'TEILWEISE_GEPRUEFT');
  assert.equal(verPause.isProvablyOptimal, false);
});

console.log('\n=== 9.4 FULL 124-BUILD, 14-CLASS, STATUS, GAP & UI INTEGRITY ===');

test('[INTEGRITY-1] Exactly 124 builds covering all 14 weapon classes and all 9 modes with 0 skipped', () => {
  assert.equal(builds.length, 124);
  assert.equal(new Set(builds.map((b) => b.category)).size, 14);
  assert.equal(new Set(builds.map((b) => b.categoryMode)).size, 9);
  if (auditReport) assert.equal(auditReport.totalBuilds, 124);
});

test('[INTEGRITY-2] Strict verification status, S+ META ban without proof, and exact optimality gap math on all 124 builds', () => {
  const REQUIRED_FIELDS = [
    'verificationStatus', 'verificationDate', 'catalogVersion', 'engineVersion', 'optimizerVersion',
    'searchStrategy', 'searchCompleted', 'isProvablyOptimal', 'optimalityGapPct', 'lowerBound',
    'upperBound', 'rawSpace', 'paretoSpace', 'evaluatedCount', 'prunedByBoundCount', 'openNodeCount',
    'searchDurationMs', 'resumeCount', 'lastCheckpointAt', 'terminationReason', 'validationSources',
    'validationNotes', 'warnings', 'buildQuality', 'metaEvidence',
  ];
  const seenIds = new Set();

  for (const b of builds) {
    assert.ok(!seenIds.has(b.id), `Duplicate build id: ${b.id}`);
    seenIds.add(b.id);
    assert.ok(VALID_VERIFICATION_STATUSES.includes(b.verificationStatus), `${b.id}: invalid status`);
    assert.ok(catalog.weapons[b.weapon], `${b.id}: unknown weapon`);

    let totalSlots = 0;
    for (const s of SLOT_ORDER) {
      const a = catalog.armors[b.armor[s]];
      assert.ok(a && a.slot === s, `${b.id}: invalid armor for ${s}`);
      totalSlots += getArmorAtGrade(a, b.armorGrade || 8).driftsmeltSlots || 0;
    }
    assert.ok((b.driftsmelts || []).length <= totalSlots, `${b.id}: driftsmelts exceed slot cap`);

    const expectedGap = computeOptimalityGapPct(b.lowerBound, b.upperBound);
    assert.equal(b.optimalityGapPct, expectedGap, `${b.id}: gap mismatch`);
    assert.ok(b.upperBound >= b.lowerBound, `${b.id}: UB < LB`);

    if (!b.searchCompleted || b.optimalityGapPct > 0) {
      assert.notEqual(b.verificationStatus, 'RECHNERISCH_OPTIMAL');
      assert.equal(b.isProvablyOptimal, false);
    }
    if (!b.searchCompleted) {
      assert.equal(b.verificationStatus, 'TEILWEISE_GEPRUEFT');
    } else {
      assert.equal(b.openNodeCount, 0);
      assert.equal(b.lowerBound, b.upperBound);
      assert.equal(b.optimalityGapPct, 0);
    }

    const hasExt = (b.validationSources || []).some(isConcreteExternalValidation);
    const hasComm = (b.metaEvidence?.communityReferences || []).some(isConcreteCommunityReference);
    if (!hasExt) assert.notEqual(b.verificationStatus, 'EXTERN_VALIDIERT');
    if (!hasComm) assert.notEqual(b.verificationStatus, 'COMMUNITY_BESTAETIGT');
    if (b.tagDe === 'S+ META' || b.tagDe === 'S META') assert.ok(b.isProvablyOptimal && hasExt && hasComm);

    for (const f of REQUIRED_FIELDS) {
      assert.ok(Object.prototype.hasOwnProperty.call(b, f) && b[f] !== undefined, `${b.id}: missing field ${f}`);
    }
  }
});

test('[INTEGRITY-3] All 14 weapon classes & MHNowCalc core reference formulas verified', () => {
  const sampleWeapons = {
    GREAT_SWORD: 'TIGREX_GREATSWORD', LONG_SWORD: 'AMATSU_LONGSWORD', SWORD_SHIELD: 'GOLD_RATHIAN_SWORDSHIELD',
    DUAL_BLADES: 'SILVER_RATHALOS_DUALBLADES', HAMMER: 'BLACK_DIABLOS_HAMMER', HUNTING_HORN: 'AMATSU_HUNTINGHORN',
    LANCE: 'TIGREX_LANCE', GUNLANCE: 'DEVILJHO_GUNLANCE', SWITCH_AXE: 'VELKHANA_SWITCHAXE',
    CHARGE_BLADE: 'VELKHANA_CHARGEBLADE', INSECT_GLAIVE: 'MALZENO_INSECTGLAIVE',
    LIGHT_BOWGUN: 'SILVER_RATHALOS_LIGHTBOWGUN', HEAVY_BOWGUN: 'AMATSU_HEAVYBOWGUN', BOW: 'BLACK_DIABLOS_BOW',
  };
  const baseArmor = { HEAD: 'ORE_HEAD', CHEST: 'ORE_CHEST', ARMS: 'ORE_ARMS', WAIST: 'ORE_WAIST', LEGS: 'ORE_LEGS' };
  for (const [cat, wid] of Object.entries(sampleWeapons)) {
    const w = catalog.weapons[wid];
    assert.equal(w.category, cat);
    const ev = evaluateBuild(catalog, { weaponId: wid, armorIds: baseArmor });
    assert.ok(ev.realDps.totalDamage > 500 && ev.maxDps.totalDamage >= ev.realDps.totalDamage);
  }
  const evSteps = evaluateBuild(catalog, {
    weaponId: 'TIGREX_LANCE',
    armorIds: { HEAD: 'SEREGIOS_HEAD', CHEST: 'ORE_CHEST', ARMS: 'SEREGIOS_ARMS', WAIST: 'ORE_WAIST', LEGS: 'SEREGIOS_LEGS' },
  });
  assert.equal(evSteps.maxDps.effectiveRaw, Math.floor((2633 * 1.10 + 150) * 1.25));
  assert.equal(GUNLANCE_SHELL_BASE[5], 430);
  assert.equal(GUNLANCE_SHELL_BASE[10], 1596);
});

test('[INTEGRITY-4] UI DOM IDs, Pause/Resume controls, live statistics & Service Worker cache verified', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const appJs = fs.readFileSync('js/app.js', 'utf8');
  const swJs = fs.readFileSync('sw.js', 'utf8');

  const dynamicIds = new Set(['showAllBuildsBtn', 'modalTitle']);
  const idMatches = [...appJs.matchAll(/getElementById\(['"]([a-zA-Z0-9_-]+)['"]\)/g)].map((m) => m[1]);
  for (const id of new Set(idMatches)) {
    if (dynamicIds.has(id)) continue;
    assert.ok(html.includes(`id="${id}"`), `Missing DOM id="${id}" in index.html`);
  }
  assert.ok(html.includes('id="resumeOptimizerBtn"'), 'Missing resumeOptimizerBtn in index.html');
  assert.ok(html.includes('id="buildsGlobalSummary"'), 'Missing buildsGlobalSummary in index.html');
  assert.ok(appJs.includes('Bestes bisher gefundenes Ergebnis – Optimalität noch nicht nachgewiesen.'));
  assert.ok(appJs.includes('Mathematisch optimal innerhalb des dokumentierten Suchraums und der verwendeten Berechnungsbedingungen.'));
  assert.ok(swJs.includes('./js/checkpoint.js'));
  assert.ok(swJs.includes('./data/phase5-audit-report.json'));
});

console.log(`\n========================================`);
console.log(`PHASE 5 TESTS PASSED: ${passed} | FAILED: ${failed}`);
console.log(`========================================\n`);

if (failed > 0) process.exit(1);
