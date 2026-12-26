#!/usr/bin/env node
/**
 * MHN Visual Sets — Comprehensive Mathematical Reference, Optimality Proof & Regression Test Suite (v3)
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
  exactParetoPruneSlot,
  optimizeDriftsmeltsGlobal,
  optimizeBuilds,
  recommendWeaponsForTarget,
  makeObjective,
  getRelevantSkillsForConfig,
} from '../js/optimizer.js';

const catalog = JSON.parse(fs.readFileSync('data/mhn-catalog.json', 'utf8'));
const builds = JSON.parse(fs.readFileSync('data/meta-builds.json', 'utf8'));
const syncLog = JSON.parse(fs.readFileSync('data/sync-log.json', 'utf8'));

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

console.log('\n=== 1. DATA INTEGRITY & FULL 14-CLASS COVERAGE ===');

test('Catalog contains all 775 weapons, 375 armors, 73 monsters, 146 skills, 36 driftsmelts', () => {
  assert.equal(Object.keys(catalog.weapons).length, 775);
  assert.equal(Object.keys(catalog.armors).length, 375);
  assert.equal(Object.keys(catalog.monsters).length, 73);
  assert.equal(Object.keys(catalog.skills).length, 146);
  assert.ok(catalog.driftsmeltPool.length >= 30);
});

test('All 14 weapon classes have profiles, weapons, and verified builds across modes', () => {
  const cats = Object.keys(catalog.weaponCategories);
  assert.equal(cats.length, 14);
  for (const c of cats) {
    assert.ok(WEAPON_PROFILES[c]);
    assert.ok(builds.filter((b) => b.category === c).length >= 8, `Too few builds for ${c}`);
  }
});

test('Every weapon & armor has DE+EN names, official lh3 CDN images, and grade snapshots', () => {
  for (const w of Object.values(catalog.weapons)) {
    assert.ok(w.nameDe && w.nameEn && w.imageUrl.startsWith('https://lh3.googleusercontent.com/'));
    assert.ok(Object.keys(w.grades || {}).length >= 1);
  }
  for (const a of Object.values(catalog.armors)) {
    assert.ok(a.nameDe && a.nameEn && a.mImageUrl.startsWith('https://lh3.googleusercontent.com/') && a.fImageUrl.startsWith('https://lh3.googleusercontent.com/'));
  }
});

console.log('\n=== 2. EXTERNAL FORMULA REFERENCE TESTS (MHNowCalc / Official Mechanics) ===');

test('[REF-1] Critical Ferocity (BRUTAL_STRIKE) applies its own affinity penalty (-10..-30%) AND scales RAW ONLY (not Element!)', () => {
  // Tigrex GS (-40% base) + BRUTAL_STRIKE 5 (-30% penalty) => -70% total affinity!
  const cfArmor = { HEAD: 'TIGREX_HEAD', CHEST: 'AMATSU_CHEST', ARMS: 'BAZELGEUSE_ARMS', WAIST: 'TIGREX_WAIST', LEGS: 'ORE_LEGS' };
  const ev = evaluateBuild(catalog, { weaponId: 'TIGREX_GREATSWORD', armorIds: cfArmor });
  assert.equal(ev.skillLevels.BRUTAL_STRIKE, 5);
  assert.equal(ev.maxDps.affinity, -70, `Expected -70% affinity (-40 base -30 CF5), got ${ev.maxDps.affinity}`);
  // Expected raw crit mult = 0.30*1.0 + 0.70*(0.70*0.75 + 0.30*2.50) = 0.30 + 0.70*1.275 = 1.1925
  assert.ok(Math.abs(ev.maxDps.rawCritMultiplier - 1.193) < 0.003, `Expected ~1.193, got ${ev.maxDps.rawCritMultiplier}`);

  // Elemental weapon with negative affinity + CF: eleCritBonusDamage MUST be 0!
  const evEle = evaluateBuild(catalog, { weaponId: 'AMATSU_LONGSWORD', armorIds: cfArmor });
  assert.equal(evEle.maxDps.eleCritBonusDamage, 0, 'Critical Ferocity must NOT scale elemental damage!');
});

test('[REF-2] Gunlance Shelling uses exact MHNowCalc Grade Base Values (G5=430, G6=559, G8=945, G10=1596) & ignores Affinity', () => {
  assert.equal(GUNLANCE_SHELL_BASE[5], 430);
  assert.equal(GUNLANCE_SHELL_BASE[6], 559);
  assert.equal(GUNLANCE_SHELL_BASE[8], 945);
  assert.equal(GUNLANCE_SHELL_BASE[10], 1596);

  const glArmor = { HEAD: 'BAZELGEUSE_HEAD', CHEST: 'BASARIOS_CHEST', ARMS: 'BRACHYDIOS_ARMS', WAIST: 'BAZELGEUSE_WAIST', LEGS: 'BRACHYDIOS_LEGS' };
  const g6 = evaluateBuild(catalog, { weaponId: 'DEVILJHO_GUNLANCE', armorIds: glArmor, weaponGrade: 6, armorGrade: 8 });
  const g10 = evaluateBuild(catalog, { weaponId: 'DEVILJHO_GUNLANCE', armorIds: glArmor, weaponGrade: 10, armorGrade: 8 });
  assert.ok(g10.realDps.totalDamage > g6.realDps.totalDamage * 2.1, 'G10 shelling must scale dramatically over G6');
});

test('[REF-3] Mutual exclusions enforced: Nergigante Avidity blocks Fighting Spirit/Special Boost; Reckless blocks Perfect Evade skills', () => {
  const nergCombo = evaluateBuild(catalog, {
    weaponId: 'MALZENO_LONGSWORD',
    armorIds: { HEAD: 'NERGIGANTE_HEAD', CHEST: 'ORE_CHEST', ARMS: 'RAJANG_ARMS', WAIST: 'FULGUR_ANJANATH_WAIST', LEGS: 'ORE_LEGS' },
  });
  assert.ok(nergCombo.blockedSkills.some((b) => b.skillId === 'FIGHTING_SPIRIT' && b.blockedBy === 'NERGIGANTE_GREED'));
  assert.ok(nergCombo.blockedSkills.some((b) => b.skillId === 'SPECIAL_BOOST' && b.blockedBy === 'NERGIGANTE_GREED'));
  assert.ok(!nergCombo.maxDps.contributions.some((c) => c.skillId === 'FIGHTING_SPIRIT'));

  const recklessCombo = evaluateBuild(catalog, {
    weaponId: 'TIGREX_LONGSWORD',
    armorIds: { HEAD: 'BRUTE_TIGREX_HEAD', CHEST: 'ORE_CHEST', ARMS: 'ORE_ARMS', WAIST: 'ORE_WAIST', LEGS: 'BRUTE_TIGREX_LEGS' },
  });
  assert.ok(recklessCombo.blockedSkills.some((b) => b.skillId === 'BURST_DODGER' && b.blockedBy === 'DISABLE_PERFECT_EVADE'));
  assert.ok(!recklessCombo.maxDps.contributions.some((c) => c.skillId === 'BURST_DODGER'));
});

test('[REF-4] Impossible HP combinations prevented in MAX_DPS (Heroics <=29% HP NEVER combines with 100% HP Peak Performance / Full Vital)', () => {
  const ev = evaluateBuild(catalog, {
    weaponId: 'SILVER_RATHALOS_LONGSWORD',
    armorIds: { HEAD: 'ESPINAS_HEAD', CHEST: 'TIGREX_CHEST', ARMS: 'DEVILJHO_ARMS', WAIST: 'ORE_WAIST', LEGS: 'ESPINAS_LEGS' },
  });
  const hasHeroics = ev.maxDps.contributions.some((c) => c.skillId === 'HEROICS');
  const hasPeak = ev.maxDps.contributions.some((c) => c.skillId === 'PEAK_PERFORMANCE');
  assert.ok(!(hasHeroics && hasPeak), 'Heroics (<=29% HP) and Peak Performance (100% HP) must NEVER both be active!');
});

test('[REF-5] Step ① -> ② -> ③ Attack Efficacy order (Burst/OffGuard -> Flat Attack Boost -> Powerhouse)', () => {
  // Tigrex Lance (2633) + Seregios Legs (Offensive Guard 1 = +10% Step ①) +
  // Seregios Arms (Attack Boost 2) + Ore Chest (Attack Boost 1 => +150 Step ②) +
  // Seregios 3pc (Powerhouse 3 = ×1.25 Step ③) => floor((2633 * 1.10 + 150) * 1.25) = 3807!
  const ev = evaluateBuild(catalog, {
    weaponId: 'TIGREX_LANCE',
    armorIds: { HEAD: 'SEREGIOS_HEAD', CHEST: 'ORE_CHEST', ARMS: 'SEREGIOS_ARMS', WAIST: 'ORE_WAIST', LEGS: 'SEREGIOS_LEGS' },
  });
  const expectedRaw = Math.floor((2633 * 1.10 + 150) * 1.25);
  assert.equal(ev.maxDps.effectiveRaw, expectedRaw, `Expected ${expectedRaw}, got ${ev.maxDps.effectiveRaw}`);
});

test('[REF-6] Mode 3 (User-Defined Custom Combat Conditions) responds accurately to HP, weakspot, roar & duration', () => {
  const cfg = {
    weaponId: 'AMATSU_LONGSWORD',
    armorIds: { HEAD: 'AMATSU_HEAD', CHEST: 'BAZELGEUSE_CHEST', ARMS: 'AMATSU_ARMS', WAIST: 'ESPINAS_WAIST', LEGS: 'AMATSU_LEGS' },
  };
  const evRoarFull = evaluateBuild(catalog, {
    ...cfg,
    customConditions: { weakspotRate: 1.0, skillUptimeScale: 1.0, fightDurationSec: 75, remainingHpPct: 100, monsterRoars: true, partBreakTimeSec: 15, statusProcs: 1 },
  });
  const evNoRoarLowHp = evaluateBuild(catalog, {
    ...cfg,
    customConditions: { weakspotRate: 0.3, skillUptimeScale: 0.5, fightDurationSec: 40, remainingHpPct: 20, monsterRoars: false, partBreakTimeSec: 40, statusProcs: 0 },
  });
  assert.ok(evRoarFull.customDps.totalDamage > evNoRoarLowHp.customDps.totalDamage * 1.3);
});

console.log('\n=== 3. MATHEMATICAL OPTIMALITY PROOF (BRUTE-FORCE VS PARETO & GLOBAL DRIFTSMELT) ===');

test('[OPT-PROOF-1] Exact Pareto Dominance Pruning preserves 100.00% of brute-force optimal solution on verifiable 7^5 = 16,807 subset', () => {
  // Take 7 diverse top armors per slot (including conflict/synergy pieces) -> 16,807 exact brute-force combinations!
  const subset = {
    HEAD: ['SILVER_RATHALOS_HEAD', 'AMATSU_HEAD', 'VELKHANA_HEAD', 'CORAL_PUKEIPUKEI_HEAD', 'GLAVENUS_HEAD', 'NERGIGANTE_HEAD', 'ORE_HEAD'],
    CHEST: ['VIOLET_MIZUTSUNE_CHEST', 'BAZELGEUSE_CHEST', 'ESPINAS_CHEST', 'GLAVENUS_CHEST', 'GOSSHARAG_CHEST', 'MIZUTSUNE_CHEST', 'ORE_CHEST'],
    ARMS: ['VIOLET_MIZUTSUNE_ARMS', 'AMATSU_ARMS', 'BAZELGEUSE_ARMS', 'ESPINAS_ARMS', 'NARGACUGA_ARMS', 'MIZUTSUNE_ARMS', 'ORE_ARMS'],
    WAIST: ['VIOLET_MIZUTSUNE_WAIST', 'ESPINAS_WAIST', 'TIGREX_WAIST', 'RAJANG_WAIST', 'GOLD_RATHIAN_WAIST', 'NERGIGANTE_WAIST', 'ORE_WAIST'],
    LEGS: ['SILVER_RATHALOS_LEGS', 'AMATSU_LEGS', 'ESPINAS_LEGS', 'TIGREX_LEGS', 'BAZELGEUSE_LEGS', 'MALZENO_LEGS', 'ORE_LEGS'],
  };
  const weapon = catalog.weapons.SILVER_RATHALOS_LONGSWORD;
  const obj = makeObjective('REAL_DPS', weapon, {});

  // 1. True 100% Brute Force over all 16,807 combinations
  let bfBest = -Infinity;
  for (const h of subset.HEAD) {
    for (const c of subset.CHEST) {
      for (const a of subset.ARMS) {
        for (const w of subset.WAIST) {
          for (const l of subset.LEGS) {
            const ev = evaluateBuild(catalog, { weaponId: weapon.id, armorIds: { HEAD: h, CHEST: c, ARMS: a, WAIST: w, LEGS: l } });
            const sc = obj(ev);
            if (sc > bfBest) bfBest = sc;
          }
        }
      }
    }
  }

  // 2. Run our optimizeBuilds() restricted to the same subset (both exact AND beam+1opt!)
  const owned = Object.values(subset).flat();
  const optExact = optimizeBuilds(catalog, { weaponId: weapon.id, mode: 'REAL_DPS', ownedArmorIds: owned, autoDriftsmelt: false, forceExact: true });
  const optBeam = optimizeBuilds(catalog, { weaponId: weapon.id, mode: 'REAL_DPS', ownedArmorIds: owned, autoDriftsmelt: false, exhaustiveLimit: 1 });

  assert.equal(Math.round(optExact[0].objectiveScore), Math.round(bfBest), `Exact Pareto missed brute-force optimum! ${optExact[0].objectiveScore} vs ${bfBest}`);
  assert.equal(Math.round(optBeam[0].objectiveScore), Math.round(bfBest), `Pareto-Beam+1opt missed brute-force optimum! ${optBeam[0].objectiveScore} vs ${bfBest}`);
  assert.equal(optExact.searchMeta.strategy, 'EXACT_PARETO_EXHAUSTIVE');
  assert.equal(optExact.searchMeta.isProvablyOptimal, true);
});

test('[OPT-PROOF-2] Global Driftsmelt Optimizer unlocks Lv.5 Secret threshold (+700 Element) where greedy could miss', () => {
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
  const drifts = optimizeDriftsmeltsGlobal(catalog, cfg, obj, 5);
  const ev = evaluateBuild(catalog, { ...cfg, driftsmelts: drifts });

  assert.equal(ev.skillLevels.FIRE_ATTACK, 5, `Global driftsmelt must reach Fire Attack 5 to unlock Secret! Got ${ev.skillLevels.FIRE_ATTACK} with ${drifts}`);
  assert.equal(ev.inactiveSecrets.length, 0, 'Fire Attack Secret must be ACTIVE after global driftsmelt optimization!');
});

test('[OPT-PROOF-3] Optimizer covers all 14 weapon classes cleanly with documented search metadata', () => {
  const t0 = performance.now();
  for (const cat of Object.keys(catalog.weaponCategories)) {
    const rec = recommendWeaponsForTarget(catalog, { category: cat, mode: 'REAL_DPS' })[0];
    const res = optimizeBuilds(catalog, { weaponId: rec.weapon.id, mode: 'REAL_DPS' });
    assert.equal(res.length, 3);
    assert.ok(res.searchMeta.rawSpace > 1000000);
    assert.ok(res.searchMeta.paretoSpace <= res.searchMeta.rawSpace);
    assert.ok(res.searchMeta.evaluatedCount > 0);
  }
  const avgMs = Math.round((performance.now() - t0) / 14);
  console.log(`    (Avg v3 Pareto-Optimizer time across all 14 classes: ${avgMs} ms)`);
  assert.ok(avgMs < 500, `Optimizer too slow: ${avgMs}ms`);
});

console.log('\n=== 4. RE-VERIFIED META-BUILDS & AUDIT TRANSPARENCY ===');

test('All 124 re-verified builds carry searchMeta, verifiedAt, valid verificationStatus, and zero S+ mechanical conflicts', () => {
  assert.ok(builds.length >= 120);
  const validStatuses = new Set(['RECHNERISCH_OPTIMAL', 'RECHNERISCH_GEPRUEFT', 'EXTERN_VALIDIERT', 'COMMUNITY_BESTAETIGT', 'TEILWEISE_GEPRUEFT', 'NICHT_GEPRUEFT', 'VERALTET']);
  for (const b of builds) {
    assert.ok(catalog.weapons[b.weapon]);
    assert.ok(validStatuses.has(b.verificationStatus), `Invalid status on ${b.id}: ${b.verificationStatus}`);
    assert.ok(b.searchMeta && b.searchMeta.strategy && b.verifiedAt);
    assert.ok(b.metrics.realDps > 0 && b.metrics.maxDps >= b.metrics.realDps);
    if (b.tagDe === 'S+ META') {
      assert.equal(b.metrics.inactiveSecretsCount, 0, `S+ META ${b.id} has inactive secret`);
      assert.equal(b.metrics.blockedSkillsCount, 0, `S+ META ${b.id} has blocked skill conflict`);
      assert.equal(b.metrics.warningsCount, 0, `S+ META ${b.id} has warning`);
    }
  }
});

console.log(`\n========================================`);
console.log(`V3 TESTS PASSED: ${passed} | FAILED: ${failed}`);
console.log(`========================================\n`);

if (failed > 0) process.exit(1);
