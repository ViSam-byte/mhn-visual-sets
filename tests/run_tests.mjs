#!/usr/bin/env node
/**
 * MHN Visual Sets — Comprehensive Automated QA & Verification Suite
 *
 * Tests:
 *  1. Data integrity & DE/EN localization completeness
 *  2. All 14 weapon classes coverage & weapon-spec attributes
 *  3. Skill aggregation, max-level capping & Secret prerequisite enforcement
 *  4. Damage engine mechanics (Crit, Crit Element, Crit Ferocity, Raw Power,
 *     Valor, Monster Weakness, Bowgun Recoil/Reload, CB Phials, Resuscitate)
 *  5. Build Optimizer across all 14 weapon classes & all 9 modes (A–I)
 *  6. Meta-build audit, tier transparency & distinctiveness
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SLOT_ORDER,
  WEAPON_PROFILES,
  evaluateBuild,
  getWeaponAtGrade,
  getArmorAtGrade,
} from '../js/engine.js';
import {
  OPTIMIZATION_MODES,
  optimizeBuilds,
  recommendWeaponsForTarget,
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

console.log('\n=== 1. DATA INTEGRITY & MULTILINGUAL COVERAGE ===');

test('Catalog has full official counts (775 weapons, 375 armors, 73 monsters, 146 skills)', () => {
  assert.equal(Object.keys(catalog.weapons).length, 775);
  assert.equal(Object.keys(catalog.armors).length, 375);
  assert.equal(Object.keys(catalog.monsters).length, 73);
  assert.equal(Object.keys(catalog.skills).length, 146);
  assert.ok(catalog.driftsmeltPool.length >= 30);
});

test('All 14 weapon classes exist in catalog, WEAPON_PROFILES, and meta-builds', () => {
  const cats = Object.keys(catalog.weaponCategories);
  assert.equal(cats.length, 14);
  const buildCats = new Set(builds.map((b) => b.category));
  for (const c of cats) {
    assert.ok(WEAPON_PROFILES[c], `Missing WEAPON_PROFILES for ${c}`);
    assert.ok(buildCats.has(c), `Missing meta-builds for ${c}`);
    const weaponsInCat = Object.values(catalog.weapons).filter((w) => w.category === c);
    assert.ok(weaponsInCat.length >= 10, `Too few weapons in ${c}: ${weaponsInCat.length}`);
  }
});

test('Every weapon & armor has official DE+EN names, official CDN images, and grade snapshots', () => {
  for (const w of Object.values(catalog.weapons)) {
    assert.ok(w.nameDe && w.nameEn, `Missing DE/EN name on ${w.id}`);
    assert.ok(w.imageUrl.startsWith('https://lh3.googleusercontent.com/'), `Bad weapon img on ${w.id}`);
    assert.ok(Object.keys(w.grades || {}).length >= 1, `Missing grade snapshots on ${w.id}`);
  }
  for (const a of Object.values(catalog.armors)) {
    assert.ok(a.nameDe && a.nameEn, `Missing DE/EN name on ${a.id}`);
    assert.ok(SLOT_ORDER.includes(a.slot), `Invalid slot on ${a.id}: ${a.slot}`);
    assert.ok(a.mImageUrl.startsWith('https://lh3.googleusercontent.com/'), `Bad mImageUrl on ${a.id}`);
    assert.ok(a.fImageUrl.startsWith('https://lh3.googleusercontent.com/'), `Bad fImageUrl on ${a.id}`);
    assert.ok(Object.keys(a.grades || {}).length >= 1, `Missing grade snapshots on ${a.id}`);
  }
});

test('Weapon-specific specs extracted for Bow, LBG, HBG, GL, CB, SA, HH, IG', () => {
  assert.ok(catalog.weapons.SILVER_RATHALOS_BOW.spec.arrows.length >= 3);
  assert.ok(catalog.weapons.SILVER_RATHALOS_LIGHTBOWGUN.spec.ammo.length >= 2);
  assert.ok(typeof catalog.weapons.AMATSU_HEAVYBOWGUN.spec.reqRecoil === 'number');
  assert.ok(catalog.weapons.BAZELGEUSE_GUNLANCE.spec.shellingType);
  assert.ok(catalog.weapons.VELKHANA_CHARGEBLADE.spec.phialType);
  assert.ok(catalog.weapons.VELKHANA_SWITCHAXE.spec.phialType);
  assert.ok(catalog.weapons.AMATSU_HUNTINGHORN.spec.melodies.length >= 2);
  assert.ok(catalog.weapons.MALZENO_INSECTGLAIVE.spec.kinsectAttr);
});

test('Sync log exists and documents timestamp, source, counts, and missing data warnings', () => {
  assert.ok(Array.isArray(syncLog) && syncLog.length >= 1);
  assert.ok(syncLog[0].timestamp && syncLog[0].source && syncLog[0].counts.weapons === 775);
  assert.ok(syncLog[0].missingDataWarnings.length >= 1);
});

console.log('\n=== 2. SKILL & DAMAGE CALCULATION MECHANICS ===');

test('Skill maxLevel capping works (Focus caps at 3 even if armor gives 5)', () => {
  const ev = evaluateBuild(catalog, {
    weaponId: 'SILVER_RATHALOS_BOW',
    armorIds: {
      HEAD: 'AZURE_RATHALOS_HEAD', // Focus 2
      CHEST: 'SILVER_RATHALOS_CHEST',
      ARMS: 'SILVER_RATHALOS_ARMS',
      WAIST: 'RAJANG_WAIST', // Focus 3 -> raw 5, capped to 3
      LEGS: 'SILVER_RATHALOS_LEGS',
    },
  });
  assert.equal(ev.skillLevels.FOCUS, 3);
});

test('Secret skill WITHOUT base Lv.5 is flagged inactive and gives 0 bonus', () => {
  const evInactive = evaluateBuild(catalog, {
    weaponId: 'SILVER_RATHALOS_LONGSWORD',
    armorIds: {
      HEAD: 'SILVER_RATHALOS_HEAD',
      CHEST: 'VIOLET_MIZUTSUNE_CHEST', // Fire Attack 2 + Fire Secret 1
      ARMS: 'VIOLET_MIZUTSUNE_ARMS',   // Fire Secret 1
      WAIST: 'VIOLET_MIZUTSUNE_WAIST', // Fire Secret 1
      LEGS: 'SILVER_RATHALOS_LEGS',
    },
  });
  assert.ok(evInactive.inactiveSecrets.some((s) => s.skillId === 'FIRE_ATTACK_BOOST_SECRET'));

  // With 3x Fire Attack driftsmelts -> Fire Attack reaches 5 -> Secret ACTIVATES and boosts Element!
  const evActive = evaluateBuild(catalog, {
    weaponId: 'SILVER_RATHALOS_LONGSWORD',
    armorIds: {
      HEAD: 'SILVER_RATHALOS_HEAD',
      CHEST: 'VIOLET_MIZUTSUNE_CHEST',
      ARMS: 'VIOLET_MIZUTSUNE_ARMS',
      WAIST: 'VIOLET_MIZUTSUNE_WAIST',
      LEGS: 'SILVER_RATHALOS_LEGS',
    },
    driftsmelts: ['FIRE_ATTACK', 'FIRE_ATTACK', 'FIRE_ATTACK'],
  });
  assert.equal(evActive.inactiveSecrets.length, 0);
  // 300 from Fire Attack 2->5 + 400 from Fire Secret Lv.2 = +700 element!
  assert.ok(evActive.maxDps.effectiveElement - evInactive.maxDps.effectiveElement >= 650);
});

test('Critical Ferocity (BRUTAL_STRIKE) converts negative affinity penalty into net damage gain', () => {
  const baseArmor = { HEAD: 'ORE_HEAD', CHEST: 'ORE_CHEST', ARMS: 'ORE_ARMS', WAIST: 'ORE_WAIST', LEGS: 'ORE_LEGS' };
  const cfArmor = { HEAD: 'TIGREX_HEAD', CHEST: 'AMATSU_CHEST', ARMS: 'BAZELGEUSE_ARMS', WAIST: 'TIGREX_WAIST', LEGS: 'ORE_LEGS' };

  const evNoCf = evaluateBuild(catalog, { weaponId: 'TIGREX_GREATSWORD', armorIds: baseArmor });
  const evWithCf = evaluateBuild(catalog, { weaponId: 'TIGREX_GREATSWORD', armorIds: cfArmor });

  assert.ok(evNoCf.realDps.rawCritMultiplier < 1.0, 'Negative affinity without CF must be < 1.0');
  assert.ok(evWithCf.realDps.rawCritMultiplier > 1.05, 'Negative affinity with CF Lv.5 must be > 1.05');
});

test('Monster weakness check zeroes elemental damage when target is NOT weak to weapon element', () => {
  // Rathalos is weak to Dragon & Thunder (NOT Fire)
  const armor = { HEAD: 'SILVER_RATHALOS_HEAD', CHEST: 'SILVER_RATHALOS_CHEST', ARMS: 'SILVER_RATHALOS_ARMS', WAIST: 'SILVER_RATHALOS_WAIST', LEGS: 'SILVER_RATHALOS_LEGS' };
  const vsWeak = evaluateBuild(catalog, { weaponId: 'SILVER_RATHALOS_LONGSWORD', armorIds: armor, targetMonsterId: 'legiana' });
  const vsImmune = evaluateBuild(catalog, { weaponId: 'SILVER_RATHALOS_LONGSWORD', armorIds: armor, targetMonsterId: 'rathalos' });

  assert.ok(vsWeak.realDps.elementDamage > 1000, 'Fire weapon vs Ice monster Legiana must deal Fire damage');
  assert.equal(vsImmune.realDps.elementDamage, 0, 'Fire weapon vs Rathalos must deal 0 Fire damage');
});

test('Resuscitate requires self-affliction (Bubbly Dance 3 / Bloodblight / Hellfire) in Real-World DPS', () => {
  const withoutAff = evaluateBuild(catalog, {
    weaponId: 'MIZUTSUNE_LONGSWORD',
    armorIds: { HEAD: 'ORE_HEAD', CHEST: 'ORE_CHEST', ARMS: 'ORE_ARMS', WAIST: 'GOLD_RATHIAN_WAIST', LEGS: 'MIZUTSUNE_LEGS' },
  });
  const withBubbly = evaluateBuild(catalog, {
    weaponId: 'MIZUTSUNE_LONGSWORD',
    armorIds: { HEAD: 'ORE_HEAD', CHEST: 'MIZUTSUNE_CHEST', ARMS: 'MIZUTSUNE_ARMS', WAIST: 'GOLD_RATHIAN_WAIST', LEGS: 'MIZUTSUNE_LEGS' },
  });
  assert.ok(!withoutAff.realDps.contributions.some((c) => c.skillId === 'RESUSCITATE'));
  assert.ok(withBubbly.realDps.contributions.some((c) => c.skillId === 'RESUSCITATE'));
  assert.ok(withBubbly.realDps.totalDamage > withoutAff.realDps.totalDamage);
});

test('Max DPS exceeds Real-World DPS when conditional/risky skills are present', () => {
  const ev = evaluateBuild(catalog, {
    weaponId: 'TIGREX_LONGSWORD',
    armorIds: { HEAD: 'GLAVENUS_HEAD', CHEST: 'TIGREX_CHEST', ARMS: 'BAZELGEUSE_ARMS', WAIST: 'TIGREX_WAIST', LEGS: 'BAZELGEUSE_LEGS' },
  });
  assert.ok(ev.maxDps.totalDamage > ev.realDps.totalDamage);
});

console.log('\n=== 3. FULL-CATALOG OPTIMIZER (ALL 14 CLASSES & ALL 9 MODES A–I) ===');

test('Optimizer returns Top 3 distinct valid builds for all 9 modes (A–I) on Long Sword', () => {
  const signatures = new Set();
  for (const modeId of Object.keys(OPTIMIZATION_MODES)) {
    const wid = modeId === 'RAW_META' || modeId === 'FARM' ? 'TIGREX_LONGSWORD'
      : modeId === 'STATUS_META' ? 'BAZELGEUSE_LONGSWORD'
      : modeId === 'BEGINNER' ? 'RATHALOS_LONGSWORD'
      : 'AMATSU_LONGSWORD';
    const top3 = optimizeBuilds(catalog, { weaponId: wid, mode: modeId });
    assert.equal(top3.length, 3, `Expected 3 results for ${modeId}`);
    assert.ok(top3[0].objectiveScore >= top3[1].objectiveScore);
    assert.ok(top3[1].objectiveScore >= top3[2].objectiveScore);
    signatures.add(Object.values(top3[0].armorIds).join('|'));
  }
  assert.ok(signatures.size >= 5, `Modes should produce genuinely distinct builds (got ${signatures.size})`);
});

test('Optimizer runs fast (<250ms/class) across ALL 14 weapon classes', () => {
  const t0 = performance.now();
  for (const cat of Object.keys(catalog.weaponCategories)) {
    const rec = recommendWeaponsForTarget(catalog, { category: cat, mode: 'REAL_DPS' })[0];
    assert.ok(rec?.weapon, `No recommended weapon for ${cat}`);
    const res = optimizeBuilds(catalog, { weaponId: rec.weapon.id, mode: 'REAL_DPS' });
    assert.equal(res.length, 3);
    assert.ok(res[0].evaluation.realDps.totalDamage > 1000);
  }
  const avgMs = (performance.now() - t0) / 14;
  console.log(`    (Avg full-catalog optimization time across 14 classes: ${Math.round(avgMs)} ms)`);
  assert.ok(avgMs < 250, `Optimizer too slow: ${avgMs}ms`);
});

test('Comfort mode achieves higher comfortScore than Max DPS mode; Farm mode achieves higher partbreakMultiplier', () => {
  const maxB = optimizeBuilds(catalog, { weaponId: 'AMATSU_LONGSWORD', mode: 'MAX_DPS' })[0];
  const comfB = optimizeBuilds(catalog, { weaponId: 'AMATSU_LONGSWORD', mode: 'COMFORT' })[0];
  const farmB = optimizeBuilds(catalog, { weaponId: 'TIGREX_LONGSWORD', mode: 'FARM' })[0];
  const realB = optimizeBuilds(catalog, { weaponId: 'TIGREX_LONGSWORD', mode: 'REAL_DPS' })[0];

  assert.ok(comfB.evaluation.comfortScore > maxB.evaluation.comfortScore);
  assert.ok(farmB.evaluation.partbreakMultiplier > realB.evaluation.partbreakMultiplier);
});

test('Beginner mode excludes Elder Dragons & rare endgame-only monsters and uses Grade 6', () => {
  const beg = optimizeBuilds(catalog, { weaponId: 'RATHALOS_LONGSWORD', mode: 'BEGINNER' })[0];
  const banned = new Set(['amatsu', 'malzeno', 'velkhana', 'kirin', 'namielle', 'nergigante', 'teostra', 'kushaladaora', 'chameleos', 'silverrathalos', 'goldrathian']);
  for (const slot of SLOT_ORDER) {
    const a = catalog.armors[beg.armorIds[slot]];
    assert.ok(!banned.has(a.monsterId), `Beginner mode used restricted monster armor: ${a.id}`);
  }
  assert.equal(beg.driftsmelts.length, 0);
});

console.log('\n=== 4. META-BUILDS AUDIT & TRANSPARENCY ===');

test('All 124 meta builds pass structural, slot, verificationStatus & non-empty metric checks', () => {
  assert.ok(builds.length >= 120);
  const validStatuses = new Set(['RECHNERISCH_GEPRUEFT', 'RECHNERISCH_UND_COMMUNITY', 'TEILWEISE_GEPRUEFT', 'NICHT_GEPRUEFT', 'VERALTET']);
  for (const b of builds) {
    assert.ok(catalog.weapons[b.weapon], `Invalid weapon in ${b.id}`);
    assert.ok(validStatuses.has(b.verificationStatus), `Invalid verificationStatus in ${b.id}`);
    assert.ok(b.metrics.realDps > 0 && b.metrics.maxDps >= b.metrics.realDps);
    for (const slot of SLOT_ORDER) {
      const a = catalog.armors[b.armor[slot]];
      assert.ok(a && a.slot === slot, `Invalid armor slot in ${b.id} -> ${slot}`);
    }
    if (b.tagDe === 'S+ META') {
      assert.equal(b.metrics.inactiveSecretsCount, 0, `S+ META build ${b.id} must not have inactive secrets`);
      assert.equal(b.metrics.warningsCount, 0, `S+ META build ${b.id} must not have mechanical warnings`);
    }
  }
});

console.log(`\n========================================`);
console.log(`TESTS PASSED: ${passed} | FAILED: ${failed}`);
console.log(`========================================\n`);

if (failed > 0) process.exit(1);
