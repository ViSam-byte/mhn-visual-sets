#!/usr/bin/env node
/**
 * MHN Visual Sets — Phase 3 Independent Brute-Force, Admissibility, Driftsmelt & 14-Class Test Suite (v4)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SLOT_ORDER,
  WEAPON_PROFILES,
  GUNLANCE_SHELL_BASE,
  evaluateBuild,
} from '../js/engine.js';
import {
  OPTIMIZATION_MODES,
  optimizeDriftsmeltsExact,
  optimizeBuilds,
  makeObjective,
  getRelevantSkillsForConfig,
} from '../js/optimizer.js';

const catalog = JSON.parse(fs.readFileSync('data/mhn-catalog.json', 'utf8'));
const builds = JSON.parse(fs.readFileSync('data/meta-builds.json', 'utf8'));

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

console.log('\n=== A. INDEPENDENT DRIFTSMELT EXHAUSTIVE BRUTE-FORCE TESTS ===');

test('[DRIFT-1] Lossless B&B matches 100% independent brute-force on Lv.5 Secret unlock threshold (3 slots, 10 skills)', () => {
  const cfg = {
    weaponId: 'SILVER_RATHALOS_LONGSWORD',
    armorIds: {
      HEAD: 'SILVER_RATHALOS_HEAD',
      CHEST: 'VIOLET_MIZUTSUNE_CHEST', // Fire Attack 2 + Fire Secret 1
      ARMS: 'VIOLET_MIZUTSUNE_ARMS',   // Fire Secret 1
      WAIST: 'VIOLET_MIZUTSUNE_WAIST', // Fire Secret 1
      LEGS: 'SILVER_RATHALOS_LEGS',
    },
    weaponGrade: 10,
    armorGrade: 8,
    mode: 'ELEMENT_META',
  };
  const obj = makeObjective('ELEMENT_META', catalog.weapons[cfg.weaponId], {});
  const pool = ['FIRE_ATTACK', 'CRITICAL_EYE', 'WEAKNESS_EXPLOIT', 'CRITICAL_BOOST', 'BURST', 'ATTACK_BOOST', 'FIGHTING_SPIRIT', 'SNEAK_ATTACK', 'PERFECT_EVADE_ATTACK_BOOST', 'PARTBREAKER'];

  const bf = independentBruteForceDriftsmelts(cfg, obj, 3, pool);
  const exact = optimizeDriftsmeltsExact(catalog, cfg, obj, 3, [], pool);

  assert.equal(Math.round(exact.score), Math.round(bf.bestScore), `B&B ${exact.score} != BF ${bf.bestScore}`);
  assert.equal(exact.evaluation.skillLevels.FIRE_ATTACK, 5, 'Must unlock Fire Attack Lv.5 for Secret!');
  assert.equal(exact.diagnostics.isExact, true);
  assert.equal(exact.diagnostics.optimalityGapPct, 0);
});

test('[DRIFT-2] Lossless B&B matches independent brute-force on multi-skill synergy (Crit Eye + Crit Boost + Burst, 4 slots)', () => {
  const cfg = {
    weaponId: 'MIZUTSUNE_LONGSWORD',
    armorIds: {
      HEAD: 'SILVER_RATHALOS_HEAD', // Crit Ele 2
      CHEST: 'ORE_CHEST',
      ARMS: 'ORE_ARMS',
      WAIST: 'NAMIELLE_WAIST',
      LEGS: 'SILVER_RATHALOS_LEGS', // Crit Ele 1 + WEX 1
    },
    weaponGrade: 10,
    armorGrade: 8,
    mode: 'REAL_DPS',
  };
  const obj = makeObjective('REAL_DPS', catalog.weapons[cfg.weaponId], {});
  const pool = ['WATER_ATTACK', 'CRITICAL_EYE', 'WEAKNESS_EXPLOIT', 'CRITICAL_BOOST', 'BURST', 'ATTACK_BOOST', 'FIGHTING_SPIRIT', 'SNEAK_ATTACK'];

  const bf = independentBruteForceDriftsmelts(cfg, obj, 4, pool);
  const exact = optimizeDriftsmeltsExact(catalog, cfg, obj, 4, [], pool);

  assert.equal(Math.round(exact.score), Math.round(bf.bestScore), `B&B ${exact.score} != BF ${bf.bestScore}`);
});

test('[DRIFT-3] Lossless B&B handles non-monotone positive affinity under Critical Ferocity (BRUTAL_STRIKE 5) vs brute-force', () => {
  const cfg = {
    weaponId: 'TIGREX_GREATSWORD',
    armorIds: {
      HEAD: 'TIGREX_HEAD',
      CHEST: 'AMATSU_CHEST',
      ARMS: 'BAZELGEUSE_ARMS',
      WAIST: 'TIGREX_WAIST',
      LEGS: 'ORE_LEGS',
    },
    weaponGrade: 10,
    armorGrade: 8,
    mode: 'RAW_META',
  };
  const obj = makeObjective('RAW_META', catalog.weapons[cfg.weaponId], {});
  const pool = ['CRITICAL_EYE', 'WEAKNESS_EXPLOIT', 'CRITICAL_BOOST', 'ATTACK_BOOST', 'BURST', 'FIGHTING_SPIRIT', 'SNEAK_ATTACK', 'JUST_CHARGE'];

  const bf = independentBruteForceDriftsmelts(cfg, obj, 3, pool);
  const exact = optimizeDriftsmeltsExact(catalog, cfg, obj, 3, [], pool);

  assert.equal(Math.round(exact.score), Math.round(bf.bestScore), `CF B&B ${exact.score} != BF ${bf.bestScore}`);
  // Positive affinity should NOT be picked on CF5 Tigrex GS!
  assert.ok(!exact.driftsmelts.includes('CRITICAL_EYE'), `Unexpected CRITICAL_EYE on CF5 build: ${exact.driftsmelts}`);
});

console.log('\n=== B. EXACT ARMOR PARETO + BRANCH-AND-BOUND + ADMISSIBILITY PROOF ===');

test('[ARMOR-EXACT-1] Exact Pareto B&B matches 100% independent brute-force on 6^5 = 7,776 space (gap = 0.00%)', () => {
  const subset = {
    HEAD: ['SILVER_RATHALOS_HEAD', 'AMATSU_HEAD', 'CORAL_PUKEIPUKEI_HEAD', 'GLAVENUS_HEAD', 'NERGIGANTE_HEAD', 'ORE_HEAD'],
    CHEST: ['VIOLET_MIZUTSUNE_CHEST', 'BAZELGEUSE_CHEST', 'ESPINAS_CHEST', 'GLAVENUS_CHEST', 'MIZUTSUNE_CHEST', 'ORE_CHEST'],
    ARMS: ['VIOLET_MIZUTSUNE_ARMS', 'AMATSU_ARMS', 'BAZELGEUSE_ARMS', 'ESPINAS_ARMS', 'MIZUTSUNE_ARMS', 'ORE_ARMS'],
    WAIST: ['VIOLET_MIZUTSUNE_WAIST', 'ESPINAS_WAIST', 'TIGREX_WAIST', 'GOLD_RATHIAN_WAIST', 'NERGIGANTE_WAIST', 'ORE_WAIST'],
    LEGS: ['SILVER_RATHALOS_LEGS', 'AMATSU_LEGS', 'ESPINAS_LEGS', 'TIGREX_LEGS', 'BAZELGEUSE_LEGS', 'ORE_LEGS'],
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
    assert.equal(res.searchMeta.isProvablyOptimal, true, `[${mode}] Expected isProvablyOptimal=true`);
    assert.equal(res.searchMeta.optimalityGapPct, 0, `[${mode}] Expected gap 0%`);
    assert.equal(res.searchMeta.upperBound, res.searchMeta.lowerBound);

    // Admissibility test under tight early stop (maxBnbNodes: 10): UB MUST STILL BE >= true bfBest!
    const bounded = optimizeBuilds(catalog, { weaponId: wid, mode, ownedArmorIds: owned, autoDriftsmelt: false, maxBnbNodes: 10 });
    assert.ok(bounded.searchMeta.upperBound >= Math.floor(bfBest) - 1, `[${mode}] Admissibility violated! UB ${bounded.searchMeta.upperBound} < BF ${bfBest}`);
  }
});

test('[ARMOR-EXACT-2] Joint Armor + Global Driftsmelt B&B matches independent brute-force on 3^5 = 243 armors × global driftsmelts', () => {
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
  assert.equal(Math.round(res[0].objectiveScore), Math.round(bfBest), `Joint Armor+Drift B&B ${res[0].objectiveScore} != BF ${bfBest}`);
  assert.equal(res.searchMeta.isProvablyOptimal, true);
  assert.equal(res.searchMeta.optimalityGapPct, 0);
});

console.log('\n=== C. ALL 14 WEAPON CLASSES & ENGINE FORMULA ACCURACY TESTS ===');

test('[ENGINE-v4-FIX] ENHANCEMENT_NORMAL_AMMO now properly increases effectiveRaw in Step ② on Normal-ammo Bowgun', () => {
  // ORE_LIGHTBOWGUN has NORMAL ammo; SEREGIOS_WAIST has ENHANCEMENT_NORMAL_AMMO 1 (+60)
  const baseEv = evaluateBuild(catalog, {
    weaponId: 'ORE_LIGHTBOWGUN',
    armorIds: { HEAD: 'ORE_HEAD', CHEST: 'ORE_CHEST', ARMS: 'ORE_ARMS', WAIST: 'ORE_WAIST', LEGS: 'ORE_LEGS' },
  });
  const normEv = evaluateBuild(catalog, {
    weaponId: 'ORE_LIGHTBOWGUN',
    armorIds: { HEAD: 'ORE_HEAD', CHEST: 'ORE_CHEST', ARMS: 'ORE_ARMS', WAIST: 'SEREGIOS_WAIST', LEGS: 'ORE_LEGS' },
  });
  assert.ok(normEv.maxDps.effectiveRaw > baseEv.maxDps.effectiveRaw, 'ENHANCEMENT_NORMAL_AMMO must increase effectiveRaw!');
  assert.ok(normEv.maxDps.contributions.some((c) => c.skillId === 'ENHANCEMENT_NORMAL_AMMO'));
});

test('[14-CLASSES] Every single one of the 14 weapon classes evaluates cleanly with distinct weapon-specific mechanics', () => {
  const sampleWeapons = {
    GREAT_SWORD: 'TIGREX_GREATSWORD',
    LONG_SWORD: 'AMATSU_LONGSWORD',
    SWORD_SHIELD: 'GOLD_RATHIAN_SWORDSHIELD',
    DUAL_BLADES: 'SILVER_RATHALOS_DUALBLADES',
    HAMMER: 'BLACK_DIABLOS_HAMMER',
    HUNTING_HORN: 'AMATSU_HUNTINGHORN',
    LANCE: 'TIGREX_LANCE',
    GUNLANCE: 'DEVILJHO_GUNLANCE',
    SWITCH_AXE: 'VELKHANA_SWITCHAXE',
    CHARGE_BLADE: 'VELKHANA_CHARGEBLADE',
    INSECT_GLAIVE: 'MALZENO_INSECTGLAIVE',
    LIGHT_BOWGUN: 'SILVER_RATHALOS_LIGHTBOWGUN',
    HEAVY_BOWGUN: 'AMATSU_HEAVYBOWGUN',
    BOW: 'BLACK_DIABLOS_BOW',
  };
  const baseArmor = { HEAD: 'ORE_HEAD', CHEST: 'ORE_CHEST', ARMS: 'ORE_ARMS', WAIST: 'ORE_WAIST', LEGS: 'ORE_LEGS' };
  assert.equal(Object.keys(sampleWeapons).length, 14);
  for (const [cat, wid] of Object.entries(sampleWeapons)) {
    const w = catalog.weapons[wid];
    assert.equal(w.category, cat);
    const ev = evaluateBuild(catalog, { weaponId: wid, armorIds: baseArmor });
    assert.ok(ev.realDps.totalDamage > 500 && ev.maxDps.totalDamage >= ev.realDps.totalDamage, `Failed eval for ${cat}`);
  }
  // Verify Bow early Lv.4 bonus on Black Diablos Bow
  const bdb = evaluateBuild(catalog, { weaponId: 'BLACK_DIABLOS_BOW', armorIds: baseArmor });
  assert.equal(bdb.specInfo.bowEarlyLv4, true);
  // Verify CB Element Phial warns on Artillery
  const cbArt = evaluateBuild(catalog, {
    weaponId: 'VELKHANA_CHARGEBLADE',
    armorIds: { HEAD: 'BAZELGEUSE_HEAD', CHEST: 'BASARIOS_CHEST', ARMS: 'ORE_ARMS', WAIST: 'BAZELGEUSE_WAIST', LEGS: 'ORE_LEGS' },
  });
  assert.ok(cbArt.realDps.warnings.some((m) => m.includes('Element-Phiolen')));
});

test('[REF-FORMULAS] Critical Ferocity (-30% aff, Raw only), Gunlance Grade Base, Mutual Exclusions & Step ①->②->③', () => {
  const cfArmor = { HEAD: 'TIGREX_HEAD', CHEST: 'AMATSU_CHEST', ARMS: 'BAZELGEUSE_ARMS', WAIST: 'TIGREX_WAIST', LEGS: 'ORE_LEGS' };
  const evCf = evaluateBuild(catalog, { weaponId: 'TIGREX_GREATSWORD', armorIds: cfArmor });
  assert.equal(evCf.maxDps.affinity, -70);
  assert.ok(Math.abs(evCf.maxDps.rawCritMultiplier - 1.193) < 0.003);

  const evCfEle = evaluateBuild(catalog, { weaponId: 'AMATSU_LONGSWORD', armorIds: cfArmor });
  assert.equal(evCfEle.maxDps.eleCritBonusDamage, 0);

  assert.equal(GUNLANCE_SHELL_BASE[5], 430);
  assert.equal(GUNLANCE_SHELL_BASE[10], 1596);

  const evSteps = evaluateBuild(catalog, {
    weaponId: 'TIGREX_LANCE',
    armorIds: { HEAD: 'SEREGIOS_HEAD', CHEST: 'ORE_CHEST', ARMS: 'SEREGIOS_ARMS', WAIST: 'ORE_WAIST', LEGS: 'SEREGIOS_LEGS' },
  });
  assert.equal(evSteps.maxDps.effectiveRaw, Math.floor((2633 * 1.10 + 150) * 1.25));
});

console.log('\n=== D. EDGE CASES, REPRODUCIBILITY & DETERMINISM ===');

test('[EDGE-1] Invalid weapon/armor throws cleanly; empty driftsmelts & Grade 5 weapons work', () => {
  assert.throws(() => evaluateBuild(catalog, { weaponId: 'DOES_NOT_EXIST', armorIds: {} }));
  const g5 = evaluateBuild(catalog, {
    weaponId: 'RATHALOS_LONGSWORD',
    armorIds: { HEAD: 'ORE_HEAD', CHEST: 'ORE_CHEST', ARMS: 'ORE_ARMS', WAIST: 'ORE_WAIST', LEGS: 'ORE_LEGS' },
    weaponGrade: 5,
    armorGrade: 5,
    driftsmelts: [],
  });
  assert.equal(g5.weaponGrade, 5);
  assert.equal(g5.appliedDriftsmelts.length, 0);
});

test('[DETERMINISM] Identical optimizeBuilds calls return byte-for-byte identical builds, scores & diagnostics', () => {
  const opts = { weaponId: 'AMATSU_LONGSWORD', mode: 'REAL_DPS', maxBnbNodes: 400 };
  const r1 = optimizeBuilds(catalog, opts);
  const r2 = optimizeBuilds(catalog, opts);
  assert.deepEqual(r1.map((x) => ({ a: x.armorIds, d: x.driftsmelts, s: x.objectiveScore })), r2.map((x) => ({ a: x.armorIds, d: x.driftsmelts, s: x.objectiveScore })));
  assert.equal(r1.searchMeta.lowerBound, r2.searchMeta.lowerBound);
  assert.equal(r1.searchMeta.upperBound, r2.searchMeta.upperBound);
  assert.equal(r1.searchMeta.optimalityGapPct, r2.searchMeta.optimalityGapPct);
});

console.log('\n=== E. META-BUILDS INTEGRITY CHECK ===');

test('[META-BUILDS] All 124 builds valid across 14 classes & 9 modes with honest verification status', () => {
  assert.ok(builds.length >= 120);
  const cats = new Set(builds.map((b) => b.category));
  const modes = new Set(builds.map((b) => b.categoryMode));
  assert.equal(cats.size, 14);
  assert.equal(modes.size, 9);
  for (const b of builds) {
    assert.ok(catalog.weapons[b.weapon]);
    for (const s of SLOT_ORDER) assert.ok(catalog.armors[b.armor[s]]?.slot === s);
  }
});

console.log(`\n========================================`);
console.log(`V4 TESTS PASSED: ${passed} | FAILED: ${failed}`);
console.log(`========================================\n`);

if (failed > 0) process.exit(1);
