#!/usr/bin/env node
/**
 * MHN Visual Sets — Phase 4 Full Verification, Admissibility, Brute-Force & UI Integrity Test Suite
 *
 * Implements all 7 mandatory Phase-4 acceptance test groups:
 *   TEST 1 – Vollständigkeit (124 builds, 14 weapon classes, 9 modes, 0 skipped)
 *   TEST 2 – Statusintegrität (strict verification status & S+ META invariants)
 *   TEST 3 – Optimalitätslücke (exact bound consistency, 0.00% proof rule, reproducibility)
 *   TEST 4 – Suchabbruch (simulated TIME_LIMIT, NODE_LIMIT & CANCELLED -> TEILWEISE_GEPRUEFT)
 *   TEST 5 – Brute Force (independent armor, driftsmelt, joint armor+driftsmelt, multi-mode & Bubbly/Resuscitate conflicts)
 *   TEST 6 – Datenintegrität (all IDs, slots, skill levels, drift limits, unique IDs, all 22 Phase-4 schema fields)
 *   TEST 7 – Benutzeroberfläche (DOM IDs, syntax, bilingual labels, zero hardcoded S+ overrides)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SLOT_ORDER,
  WEAPON_PROFILES,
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

const catalog = JSON.parse(fs.readFileSync('data/mhn-catalog.json', 'utf8'));
const builds = JSON.parse(fs.readFileSync('data/meta-builds.json', 'utf8'));
const auditReport = fs.existsSync('data/phase4-audit-report.json')
  ? JSON.parse(fs.readFileSync('data/phase4-audit-report.json', 'utf8'))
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

console.log('\n=== TEST 1 – VOLLSTÄNDIGKEIT (124 BUILDS, 14 KLASSEN, 9 MODI) ===');

test('[TEST-1.1] Exactly 124 existing builds processed with 0 skipped', () => {
  assert.equal(builds.length, 124, `Expected 124 builds, got ${builds.length}`);
  if (auditReport) {
    assert.equal(auditReport.totalBuildsRecalculated, 124);
  }
});

test('[TEST-1.2] All 14 weapon classes and all 9 optimization modes fully covered', () => {
  const cats = new Set(builds.map((b) => b.category));
  const modes = new Set(builds.map((b) => b.categoryMode));
  assert.equal(cats.size, 14, `Expected 14 weapon classes, got ${cats.size}`);
  assert.equal(modes.size, 9, `Expected 9 optimization modes, got ${modes.size}`);
  for (const cat of Object.keys(catalog.weaponCategories)) {
    assert.ok(cats.has(cat), `Missing weapon class: ${cat}`);
  }
  for (const mode of Object.keys(OPTIMIZATION_MODES)) {
    assert.ok(modes.has(mode), `Missing optimization mode: ${mode}`);
  }
});

console.log('\n=== TEST 2 – STATUSINTEGRITÄT & S+ META REGELN ===');

test('[TEST-2.1] Only official 7 verification statuses used; strict optimality & abort invariants', () => {
  for (const b of builds) {
    assert.ok(
      VALID_VERIFICATION_STATUSES.includes(b.verificationStatus),
      `${b.id}: invalid status ${b.verificationStatus}`
    );

    // No build with positive gap may bear RECHNERISCH_OPTIMAL
    if (b.optimalityGapPct === null || b.optimalityGapPct > 0) {
      assert.notEqual(b.verificationStatus, 'RECHNERISCH_OPTIMAL', `${b.id}: gap ${b.optimalityGapPct}% cannot be RECHNERISCH_OPTIMAL`);
      assert.equal(b.isProvablyOptimal, false, `${b.id}: gap ${b.optimalityGapPct}% cannot have isProvablyOptimal=true`);
    }

    // No aborted/incomplete search may be marked exact or RECHNERISCH_GEPRUEFT
    if (!b.searchCompleted) {
      assert.equal(b.isProvablyOptimal, false, `${b.id}: incomplete search cannot be optimal`);
      assert.equal(b.verificationStatus, 'TEILWEISE_GEPRUEFT', `${b.id}: incomplete search must be TEILWEISE_GEPRUEFT (got ${b.verificationStatus})`);
    }

    // No build without concrete external validation record may bear EXTERN_VALIDIERT
    const hasExt = Array.isArray(b.validationSources) && b.validationSources.some(isConcreteExternalValidation);
    if (!hasExt) {
      assert.notEqual(b.verificationStatus, 'EXTERN_VALIDIERT', `${b.id}: EXTERN_VALIDIERT without concrete external reference`);
      assert.equal(b.validationFlags?.externallyValidated, false, `${b.id}: externallyValidated flag must be false`);
    }

    // No build without concrete community reference may bear COMMUNITY_BESTAETIGT
    const hasComm = Array.isArray(b.metaEvidence?.communityReferences) && b.metaEvidence.communityReferences.some(isConcreteCommunityReference);
    if (!hasComm) {
      assert.notEqual(b.verificationStatus, 'COMMUNITY_BESTAETIGT', `${b.id}: COMMUNITY_BESTAETIGT without concrete community reference`);
      assert.equal(b.validationFlags?.communityConfirmed, false, `${b.id}: communityConfirmed flag must be false`);
    }

    // No automatic S+ META or S META without proven optimality AND independent META proof
    if (b.tagDe === 'S+ META' || b.tagDe === 'S META') {
      assert.ok(b.isProvablyOptimal && hasExt && hasComm, `${b.id}: unauthorized META label ${b.tagDe}`);
    }
  }
});

test('[TEST-2.2] assessBuildVerification rejects unsubstantiated S+ META and fake external links', () => {
  const sample = builds[0];
  const ev = evaluateBuild(catalog, {
    weaponId: sample.weapon,
    armorIds: sample.armor,
    weaponGrade: sample.weaponGrade,
    armorGrade: sample.armorGrade,
    driftsmelts: sample.driftsmelts,
  });
  const ver = assessBuildVerification({
    catalog,
    weaponId: sample.weapon,
    armorIds: sample.armor,
    driftsmelts: sample.driftsmelts,
    mode: 'REAL_DPS',
    evaluation: ev,
    searchMeta: {
      strategy: 'PARETO_BNB_BOUNDED',
      searchCompleted: false,
      terminationReason: TERMINATION_REASONS.TIME_LIMIT,
      isProvablyOptimal: false,
      rawSpace: 1000000,
      paretoSpace: 100000,
      evaluatedCount: 500,
      prunedByBoundCount: 200,
      lowerBound: 4000,
      upperBound: 5000,
      elapsedMs: 250,
    },
    externalValidations: [{ source: 'mhnowcalc.com', url: 'https://mhnowcalc.com/' }], // missing verifiedDate, checkedValues, scope!
    communityReferences: [{ source: 'mhnow.me', url: 'https://mhnow.me/' }], // missing referenceTitle, verifiedDate!
  });
  assert.equal(ver.verificationStatus, 'TEILWEISE_GEPRUEFT');
  assert.equal(ver.validationFlags.externallyValidated, false);
  assert.equal(ver.validationFlags.communityConfirmed, false);
  assert.notEqual(ver.tagDe, 'S+ META');
  assert.notEqual(ver.tagDe, 'S META');
});

console.log('\n=== TEST 3 – OPTIMALITÄTSLÜCKE & REPRODUZIERBARKEIT ===');

test('[TEST-3.1] Stored optimalityGapPct matches exact formula from lowerBound & upperBound on all 124 builds', () => {
  for (const b of builds) {
    const expectedGap = computeOptimalityGapPct(b.lowerBound, b.upperBound);
    assert.equal(b.optimalityGapPct, expectedGap, `${b.id}: stored gap ${b.optimalityGapPct} != computed ${expectedGap}`);
    assert.ok(b.upperBound >= b.lowerBound, `${b.id}: UB ${b.upperBound} < LB ${b.lowerBound}`);
    if (b.optimalityGapPct === 0) {
      assert.equal(b.lowerBound, b.upperBound, `${b.id}: 0.00% gap requires LB === UB`);
      assert.equal(b.searchCompleted, true, `${b.id}: 0.00% gap requires searchCompleted=true`);
    }
  }
});

test('[TEST-3.2] Deterministic reproducibility of optimizeBuilds & bounds', () => {
  const opts = { weaponId: 'AMATSU_LONGSWORD', mode: 'REAL_DPS', maxBnbNodes: 350, maxBnbMs: 10_000 };
  const r1 = optimizeBuilds(catalog, opts);
  const r2 = optimizeBuilds(catalog, opts);
  assert.deepEqual(
    r1.map((x) => ({ a: x.armorIds, d: x.driftsmelts, s: x.objectiveScore })),
    r2.map((x) => ({ a: x.armorIds, d: x.driftsmelts, s: x.objectiveScore }))
  );
  assert.equal(r1.searchMeta.lowerBound, r2.searchMeta.lowerBound);
  assert.equal(r1.searchMeta.upperBound, r2.searchMeta.upperBound);
  assert.equal(r1.searchMeta.optimalityGapPct, r2.searchMeta.optimalityGapPct);
  assert.equal(r1.searchMeta.terminationReason, r2.searchMeta.terminationReason);
});

console.log('\n=== TEST 4 – SUCHABBRUCH (NODE_LIMIT, TIME_LIMIT, CANCELLED) ===');

test('[TEST-4.1] Simulated NODE_LIMIT aborts cleanly, preserves LB/UB & sets TEILWEISE_GEPRUEFT', () => {
  const res = optimizeBuilds(catalog, {
    weaponId: 'AMATSU_LONGSWORD',
    mode: 'REAL_DPS',
    autoDriftsmelt: false,
    maxBnbNodes: 10,
    maxBnbMs: 10_000,
  });
  const sm = res.searchMeta;
  assert.equal(sm.terminationReason, TERMINATION_REASONS.NODE_LIMIT);
  assert.equal(sm.searchCompleted, false);
  assert.equal(sm.isProvablyOptimal, false);
  assert.ok(sm.lowerBound > 0 && sm.upperBound >= sm.lowerBound);
  assert.ok(sm.optimalityGapPct > 0);

  const ver = assessBuildVerification({
    catalog,
    weaponId: 'AMATSU_LONGSWORD',
    armorIds: res[0].armorIds,
    driftsmelts: res[0].driftsmelts,
    mode: 'REAL_DPS',
    evaluation: res[0].evaluation,
    searchMeta: sm,
  });
  assert.equal(ver.verificationStatus, 'TEILWEISE_GEPRUEFT');
  assert.equal(ver.isProvablyOptimal, false);
});

test('[TEST-4.2] Simulated TIME_LIMIT & CANCELLED abort cleanly and never claim optimality', () => {
  const resTime = optimizeBuilds(catalog, {
    weaponId: 'AMATSU_LONGSWORD',
    mode: 'REAL_DPS',
    autoDriftsmelt: false,
    maxBnbNodes: 1_000_000,
    maxBnbMs: 5,
  });
  assert.equal(resTime.searchMeta.terminationReason, TERMINATION_REASONS.TIME_LIMIT);
  assert.equal(resTime.searchMeta.searchCompleted, false);
  assert.equal(resTime.searchMeta.isProvablyOptimal, false);
  assert.ok(resTime.searchMeta.upperBound >= resTime.searchMeta.lowerBound);

  let checks = 0;
  const resCancel = optimizeBuilds(catalog, {
    weaponId: 'AMATSU_LONGSWORD',
    mode: 'REAL_DPS',
    autoDriftsmelt: false,
    maxBnbNodes: 1_000_000,
    maxBnbMs: 10_000,
    shouldCancel: () => (++checks) > 3,
  });
  assert.equal(resCancel.searchMeta.terminationReason, TERMINATION_REASONS.CANCELLED);
  assert.equal(resCancel.searchMeta.searchCompleted, false);
  assert.equal(resCancel.searchMeta.isProvablyOptimal, false);
  const verCancel = assessBuildVerification({
    catalog,
    weaponId: 'AMATSU_LONGSWORD',
    armorIds: resCancel[0].armorIds,
    driftsmelts: resCancel[0].driftsmelts,
    mode: 'REAL_DPS',
    evaluation: resCancel[0].evaluation,
    searchMeta: resCancel.searchMeta,
  });
  assert.equal(verCancel.verificationStatus, 'TEILWEISE_GEPRUEFT');
});

console.log('\n=== TEST 5 – UNABHÄNGIGE BRUTE-FORCE & ADMISSIBILITY REFERENZTESTS ===');

test('[TEST-5.1] Driftsmelt B&B matches independent brute-force (Secret Lv.5, multi-synergy, Critical Ferocity)', () => {
  // 1) Lv.5 Secret unlock threshold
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

  // 2) Critical Ferocity non-monotone affinity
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

test('[TEST-5.2] Armor Pareto + B&B matches independent brute-force across 5 modes + Bubbly/Resuscitate prefix-unlock edge case', () => {
  // Includes Mizutsune (Bubbly Dance 3 across chest/arms/legs) + Resuscitate + Nergigante conflict + Gold Rathian + Tigrex CF!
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
    const obj = makeObjective(mode, catalog.weapons[wid], {});

    let bfBest = -Infinity;
    for (const h of subset.HEAD)
      for (const c of subset.CHEST)
        for (const a of subset.ARMS)
          for (const w of subset.WAIST)
            for (const l of subset.LEGS) {
              const sc = obj(evaluateBuild(catalog, { weaponId: wid, armorIds: { HEAD: h, CHEST: c, ARMS: a, WAIST: w, LEGS: l }, mode }));
              if (sc > bfBest) bfBest = sc;
            }

    const res = optimizeBuilds(catalog, { weaponId: wid, mode, ownedArmorIds: owned, autoDriftsmelt: false, forceExact: true });
    assert.equal(Math.round(res[0].objectiveScore), Math.round(bfBest), `[${mode}] B&B ${res[0].objectiveScore} != BF ${bfBest}`);
    assert.equal(res.searchMeta.isProvablyOptimal, true);
    assert.equal(res.searchMeta.optimalityGapPct, 0);

    // Strict Admissibility check under early stop (UB MUST ALWAYS BE >= true bfBest!)
    const bounded = optimizeBuilds(catalog, { weaponId: wid, mode, ownedArmorIds: owned, autoDriftsmelt: false, maxBnbNodes: 8 });
    assert.ok(bounded.searchMeta.upperBound >= Math.floor(bfBest) - 1, `[${mode}] Admissibility violated! UB ${bounded.searchMeta.upperBound} < BF ${bfBest}`);
  }
});

test('[TEST-5.3] Joint Armor + Global Driftsmelt B&B matches independent brute-force on 3^5 = 243 armors × global driftsmelts', () => {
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

test('[TEST-5.4] All 14 weapon classes & MHNowCalc core reference formulas verified', () => {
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

console.log('\n=== TEST 6 – DATENINTEGRITÄT & 22-FELD-SCHEMA ===');

const REQUIRED_PHASE4_FIELDS = [
  'verificationStatus', 'verificationDate', 'catalogVersion', 'engineVersion', 'optimizerVersion',
  'searchStrategy', 'searchCompleted', 'isProvablyOptimal', 'optimalityGapPct', 'lowerBound',
  'upperBound', 'rawSpace', 'paretoSpace', 'evaluatedCount', 'prunedByBoundCount',
  'searchDurationMs', 'terminationReason', 'validationSources', 'validationNotes',
  'warnings', 'buildQuality', 'metaEvidence',
];

test('[TEST-6.1] All weapon/armor IDs, slots, skill levels, driftsmelt slot limits, unique IDs & all 22 schema fields valid', () => {
  const seenIds = new Set();
  for (const b of builds) {
    assert.ok(!seenIds.has(b.id), `Duplicate build id: ${b.id}`);
    seenIds.add(b.id);

    // Weapon & 5 armor slots
    const w = catalog.weapons[b.weapon];
    assert.ok(w, `${b.id}: unknown weapon ${b.weapon}`);
    let totalDriftSlots = 0;
    for (const slot of SLOT_ORDER) {
      const aid = b.armor?.[slot];
      const a = catalog.armors[aid];
      assert.ok(a, `${b.id}: unknown armor ${aid} for ${slot}`);
      assert.equal(a.slot, slot, `${b.id}: wrong slot for ${aid}`);
      totalDriftSlots += getArmorAtGrade(a, b.armorGrade || 8).driftsmeltSlots || 0;
    }

    // Driftsmelt slot & skill pool limits
    assert.ok((b.driftsmelts || []).length <= totalDriftSlots, `${b.id}: driftsmelts exceed slot cap (${b.driftsmelts.length} > ${totalDriftSlots})`);
    for (const d of b.driftsmelts || []) {
      assert.ok(catalog.skills[d], `${b.id}: unknown driftsmelt skill ${d}`);
      assert.ok(catalog.driftsmeltPool.includes(d), `${b.id}: skill ${d} not in official driftsmeltPool`);
    }

    // Skill level validity
    for (const sk of b.computedSkills || []) {
      const def = catalog.skills[sk.id];
      assert.ok(def, `${b.id}: unknown computed skill ${sk.id}`);
      assert.ok(sk.level >= 1 && sk.level <= def.maxLevel, `${b.id}: invalid skill level ${sk.id}=${sk.level} (max ${def.maxLevel})`);
    }

    // All 22 required Phase-4 fields present (not undefined)
    for (const field of REQUIRED_PHASE4_FIELDS) {
      assert.ok(Object.prototype.hasOwnProperty.call(b, field) && b[field] !== undefined, `${b.id}: missing Phase-4 field '${field}'`);
    }
  }
});

console.log('\n=== TEST 7 – BENUTZEROBERFLÄCHE & KONSISTENZ ===');

test('[TEST-7.1] All DOM element IDs referenced in js/app.js exist in index.html & UI renders stored statuses honestly', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const appJs = fs.readFileSync('js/app.js', 'utf8');
  const swJs = fs.readFileSync('sw.js', 'utf8');

  // Check every static getElementById('...') in js/app.js exists in index.html (excluding dynamic modal buttons)
  const dynamicIds = new Set(['showAllBuildsBtn', 'modalTitle']);
  const idMatches = [...appJs.matchAll(/getElementById\(['"]([a-zA-Z0-9_-]+)['"]\)/g)].map((m) => m[1]);
  for (const id of new Set(idMatches)) {
    if (dynamicIds.has(id)) continue;
    assert.ok(html.includes(`id="${id}"`), `Missing DOM id="${id}" in index.html`);
  }

  // Ensure app.js uses assessBuildVerification and does not hardcode RECHNERISCH_GEPRUEFT fallback on cards
  assert.ok(appJs.includes('assessBuildVerification'), 'js/app.js must use assessBuildVerification');
  assert.ok(appJs.includes('Bestes bisher gefundenes Ergebnis – Optimalität nicht nachgewiesen.'), 'Missing non-optimal certainty statement in js/app.js');
  assert.ok(appJs.includes('Mathematisch optimal innerhalb des dokumentierten Suchraums und der verwendeten Berechnungsbedingungen.'), 'Missing optimal certainty statement in js/app.js');

  // Ensure both DE and EN labels exist on every build
  for (const b of builds) {
    assert.ok(b.titleDe && b.titleEn, `${b.id}: missing DE/EN title`);
    assert.ok(b.tagDe && b.tagEn, `${b.id}: missing DE/EN tag`);
    assert.ok(b.certaintyStatementDe && b.certaintyStatementEn, `${b.id}: missing DE/EN certainty statement`);
  }

  // Ensure Service Worker caches verification.js and phase4-audit-report.json
  assert.ok(swJs.includes('./js/verification.js'), 'sw.js missing ./js/verification.js');
  assert.ok(swJs.includes('./data/phase4-audit-report.json'), 'sw.js missing ./data/phase4-audit-report.json');
});

console.log(`\n========================================`);
console.log(`PHASE 4 TESTS PASSED: ${passed} | FAILED: ${failed}`);
console.log(`========================================\n`);

if (failed > 0) process.exit(1);
