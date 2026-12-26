#!/usr/bin/env node
/**
 * MHN Visual Sets — Phase 6 Automated Data Sync, Validation, Idempotency & New-Content Integration Tests
 *
 * Tests `scripts/sync_official_data.py` end-to-end in isolated temporary directories:
 *  1. New content simulation (new Monster, Skill, Weapon, Armor) -> detected, validated,
 *     written to catalog, loaded by engine.js, optimized by optimizer.js, and checked by verification.js.
 *  2. Idempotency check (`--skip-if-unchanged`) -> zero file modifications / zero noise commits.
 *  3. Fail-safe abort & preservation of last-good catalog on:
 *     - Empty HTML file
 *     - Changed/broken HTML format without <root-island>
 *     - Missing required weapon field (attack <= 0)
 *     - Invalid skill reference on armor
 *     - Sudden >15% data drop
 *  4. Clean recovery on subsequent valid sync run after a failure.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { evaluateBuild } from '../js/engine.js';
import { optimizeBuilds, recommendWeaponsForTarget } from '../js/optimizer.js';
import { assessBuildVerification } from '../js/verification.js';

const PYTHON = fs.existsSync('/usr/local/bin/python3') ? '/usr/local/bin/python3' : 'python3';
const SYNC_SCRIPT = path.resolve('scripts/sync_official_data.py');
const PROD_CATALOG = JSON.parse(fs.readFileSync('data/mhn-catalog.json', 'utf8'));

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
 * Build a valid official-format `pages.json` fixture directly from our verified catalog so tests run
 * 100% deterministically offline in CI AND locally!
 */
function buildBaselinePagesFixture() {
  const trDe = {};
  const trEn = {};
  const monsters = {};
  for (const [mid, m] of Object.entries(PROD_CATALOG.monsters)) {
    trDe[`MONSTER_NAME_${mid.toUpperCase()}`] = m.nameDe;
    trEn[`MONSTER_NAME_${mid.toUpperCase()}`] = m.nameEn;
    monsters[mid] = {
      fieldIconUrl: m.iconUrl,
      weakness: m.weakness,
      element: m.element,
      minGrade: m.minGrade,
      breakableParts: (m.breakableParts || []).map((p) => ({ name: p.name, breakType: p.type })),
    };
  }

  const skills = {};
  for (const [sid, s] of Object.entries(PROD_CATALOG.skills)) {
    trDe[sid] = s.nameDe;
    trEn[sid] = s.nameEn;
    skills[sid] = {
      name: sid,
      maxLevel: s.maxLevel,
      category: s.category,
      levels: (s.effects || []).map((eff) => ({ effectAmount: eff })),
    };
  }

  const slotReverse = { HEAD: 'HEAD', CHEST: 'CHEST', ARMS: 'ARMS', WAIST: 'TORSO', LEGS: 'LEGS' };
  const armor = {};
  for (const [aid, a] of Object.entries(PROD_CATALOG.armors)) {
    const gKey = `ARMOR_NAME_${aid}`;
    trDe[gKey] = a.nameDe;
    trEn[gKey] = a.nameEn;
    armor[aid] = {
      category: slotReverse[a.slot] || a.slot,
      series: a.monsterId ? `SERIES_${a.monsterId.toUpperCase()}` : '',
      seriesId: aid,
      mImageUrl: a.mImageUrl,
      fImageUrl: a.fImageUrl,
      grades: Object.entries(a.grades || {}).map(([g, snap]) => ({
        grade: Number(g),
        name: gKey,
        defense: [snap.def],
        driftsmeltSlots: snap.slots,
        skills: (snap.skills || []).map((sk) => ({ kind: sk.id, level: sk.level })),
      })),
    };
  }

  const weapons = {};
  for (const [wid, w] of Object.entries(PROD_CATALOG.weapons)) {
    const gKey = `WEAPON_NAME_${wid}`;
    trDe[gKey] = w.nameDe;
    trEn[gKey] = w.nameEn;
    weapons[wid] = {
      enabled: true,
      category: w.category,
      element: w.element,
      series: w.monsterId ? `SERIES_${w.monsterId.toUpperCase()}` : '',
      seriesId: wid,
      customizationSpec: { customizable: w.styleCustomizable, styleSelectable: w.styleSelectable },
      grades: Object.entries(w.grades || {}).map(([g, snap]) => ({
        grade: Number(g),
        name: gKey,
        imageUrl: w.imageUrl,
        levels: [{ attack: snap.atk, elementAttack: snap.ele, critical: snap.crit }],
        skills: (snap.skills || []).map((sk) => ({ kind: sk.id, level: sk.level })),
      })),
    };
  }

  return {
    'mhn_armor_de.html': { monsters, skills, armor, guideTranslations: trDe },
    'mhn_armor_en.html': { guideTranslations: trEn },
    'mhn_weapons_de.html': { weapons, guideTranslations: trDe },
    'mhn_weapons_en.html': { guideTranslations: trEn },
  };
}

function runSync(args) {
  return spawnSync(PYTHON, [SYNC_SCRIPT, ...args], { encoding: 'utf8' });
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mhn-sync-test-'));
const dataDir = path.join(tmpRoot, 'data');
const basePages = buildBaselinePagesFixture();
const basePagesFile = path.join(tmpRoot, 'base_pages.json');
fs.writeFileSync(basePagesFile, JSON.stringify(basePages), 'utf8');

console.log('\n=== PHASE 6 UPDATE & SYNC PIPELINE TESTS ===');

try {
  test('[SYNC-1] Baseline sync succeeds, validates schema & writes catalog + sync-log', () => {
    const res = runSync(['--from-json', basePagesFile, '--data-dir', dataDir]);
    assert.equal(res.status, 0, `Sync failed: ${res.stderr}`);
    assert.ok(res.stdout.includes('SYNC_STATUS=UPDATED'));
    const cat = JSON.parse(fs.readFileSync(path.join(dataDir, 'mhn-catalog.json'), 'utf8'));
    assert.equal(cat.meta.validationStatus, 'PASSED');
    assert.equal(cat.meta.weaponCount, Object.keys(PROD_CATALOG.weapons).length);
    assert.ok(cat.meta.contentHash && cat.meta.contentHash.length === 16);
  });

  test('[SYNC-2] Idempotency: unchanged data with --skip-if-unchanged exits 0 with NO_CHANGES & zero file writes', () => {
    const catPath = path.join(dataDir, 'mhn-catalog.json');
    const logPath = path.join(dataDir, 'sync-log.json');
    const prevCatStat = fs.statSync(catPath).mtimeMs;
    const prevLogLen = JSON.parse(fs.readFileSync(logPath, 'utf8')).length;

    const res = runSync(['--from-json', basePagesFile, '--data-dir', dataDir, '--skip-if-unchanged']);
    assert.equal(res.status, 0, `Idempotent sync failed: ${res.stderr}`);
    assert.ok(res.stdout.includes('SYNC_STATUS=NO_CHANGES'), `Expected NO_CHANGES, got: ${res.stdout}`);
    assert.equal(fs.statSync(catPath).mtimeMs, prevCatStat, 'Catalog file must not be rewritten when unchanged');
    assert.equal(JSON.parse(fs.readFileSync(logPath, 'utf8')).length, prevLogLen, 'Sync log must not grow when unchanged');
  });

  test('[SYNC-3] New Monster, Skill, Weapon & Armor are detected, validated & integrated into Engine + Optimizer', () => {
    const updPages = JSON.parse(JSON.stringify(basePages));
    // Add new monster
    updPages['mhn_armor_de.html'].monsters.testwyvern = {
      fieldIconUrl: '', weakness: ['FIRE'], element: ['ICE'], minGrade: 8, breakableParts: [{ name: 'Head', breakType: 'BREAK' }],
    };
    updPages['mhn_armor_de.html'].guideTranslations.MONSTER_NAME_TESTWYVERN = 'Test-Wyvern';
    updPages['mhn_armor_en.html'].guideTranslations.MONSTER_NAME_TESTWYVERN = 'Test Wyvern';

    // Add new skill
    updPages['mhn_armor_de.html'].skills.TEST_WYVERN_POWER = {
      name: 'TEST_WYVERN_POWER', maxLevel: 3, category: 'ATTACK', levels: [{ effectAmount: [50] }, { effectAmount: [100] }, { effectAmount: [180] }],
    };
    updPages['mhn_armor_de.html'].guideTranslations.TEST_WYVERN_POWER = 'Test-Wyvern-Kraft';
    updPages['mhn_armor_en.html'].guideTranslations.TEST_WYVERN_POWER = 'Test Wyvern Power';

    // Add new armor (Head with Fire Attack 3 + WEX 2 + 1 drift slot -> super strong fire piece!)
    updPages['mhn_armor_de.html'].guideTranslations.ARMOR_NAME_TESTWYVERN_HEAD = 'Test-Wyvern-Helm';
    updPages['mhn_armor_en.html'].guideTranslations.ARMOR_NAME_TESTWYVERN_HEAD = 'Test Wyvern Helm';
    updPages['mhn_armor_de.html'].armor.TESTWYVERN_HEAD = {
      category: 'HEAD', series: 'SERIES_TESTWYVERN', seriesId: 'TESTWYVERN', mImageUrl: '', fImageUrl: '',
      grades: [
        { grade: 8, name: 'ARMOR_NAME_TESTWYVERN_HEAD', defense: [160], driftsmeltSlots: 1, skills: [{ kind: 'FIRE_ATTACK', level: 3 }, { kind: 'WEAKNESS_EXPLOIT', level: 2 }, { kind: 'TEST_WYVERN_POWER', level: 1 }] },
      ],
    };

    // Add new weapon (Fire Long Sword with high stats)
    updPages['mhn_weapons_de.html'].guideTranslations.WEAPON_NAME_TESTWYVERN_LS = 'Test-Wyvern-Klinge';
    updPages['mhn_weapons_en.html'].guideTranslations.WEAPON_NAME_TESTWYVERN_LS = 'Test Wyvern Blade';
    updPages['mhn_weapons_de.html'].weapons.TESTWYVERN_LONGSWORD = {
      enabled: true, category: 'LONG_SWORD', element: 'FIRE', series: 'SERIES_TESTWYVERN', seriesId: 'TESTWYVERN',
      customizationSpec: { customizable: true, styleSelectable: false },
      grades: [
        { grade: 10, name: 'WEAPON_NAME_TESTWYVERN_LS', imageUrl: '', levels: [{ attack: 2600, elementAttack: 1850, critical: 15 }], skills: [{ kind: 'FIRE_ATTACK', level: 2 }] },
      ],
    };

    const updFile = path.join(tmpRoot, 'updated_pages.json');
    fs.writeFileSync(updFile, JSON.stringify(updPages), 'utf8');

    const res = runSync(['--from-json', updFile, '--data-dir', dataDir, '--skip-if-unchanged']);
    assert.equal(res.status, 0, `Updated sync failed: ${res.stderr}`);
    assert.ok(res.stdout.includes('SYNC_STATUS=UPDATED'));

    const updatedCat = JSON.parse(fs.readFileSync(path.join(dataDir, 'mhn-catalog.json'), 'utf8'));
    const syncLog = JSON.parse(fs.readFileSync(path.join(dataDir, 'sync-log.json'), 'utf8'));
    assert.ok(syncLog[0].diff.weaponsAdded.includes('TESTWYVERN_LONGSWORD'));
    assert.ok(syncLog[0].diff.armorsAdded.includes('TESTWYVERN_HEAD'));
    assert.ok(syncLog[0].diff.monstersAdded.includes('testwyvern'));
    assert.ok(syncLog[0].diff.skillsAdded.includes('TEST_WYVERN_POWER'));

    // Verify new weapon is recommended for new Fire-weak monster!
    const recs = recommendWeaponsForTarget(updatedCat, { category: 'LONG_SWORD', targetMonsterId: 'testwyvern', mode: 'ELEMENT_META' });
    assert.equal(recs[0].weapon.id, 'TESTWYVERN_LONGSWORD', 'New weapon must be ranked #1 against new monster!');

    // Verify new weapon & armor work cleanly in engine.js & optimizer.js AND do NOT auto-promote to S+ META!
    const owned = [
      'TESTWYVERN_HEAD', 'ORE_HEAD',
      'VIOLET_MIZUTSUNE_CHEST', 'ORE_CHEST',
      'VIOLET_MIZUTSUNE_ARMS', 'ORE_ARMS',
      'VIOLET_MIZUTSUNE_WAIST', 'ORE_WAIST',
      'SILVER_RATHALOS_LEGS', 'ORE_LEGS',
    ];
    const opt = optimizeBuilds(updatedCat, {
      weaponId: 'TESTWYVERN_LONGSWORD',
      targetMonsterId: 'testwyvern',
      mode: 'ELEMENT_META',
      ownedArmorIds: owned,
      autoDriftsmelt: false,
      forceExact: true,
    });
    assert.equal(opt[0].armorIds.HEAD, 'TESTWYVERN_HEAD', 'Optimizer must pick the strong new armor piece!');
    assert.equal(opt.searchMeta.isProvablyOptimal, true);
    const ev = evaluateBuild(updatedCat, { weaponId: 'TESTWYVERN_LONGSWORD', armorIds: opt[0].armorIds, targetMonsterId: 'testwyvern' });
    assert.equal(ev.skillLevels.FIRE_ATTACK, 5);
    assert.ok(ev.unmodeledSkills.some((u) => u.skillId === 'TEST_WYVERN_POWER'), 'Unmodeled new skill must be transparently flagged in engine.js!');
    const ver = assessBuildVerification({
      catalog: updatedCat, weaponId: 'TESTWYVERN_LONGSWORD', armorIds: opt[0].armorIds, mode: 'ELEMENT_META', evaluation: ev, searchMeta: opt.searchMeta,
    });
    assert.equal(ver.verificationStatus, 'RECHNERISCH_OPTIMAL');
    assert.notEqual(ver.tagDe, 'S+ META', 'New unvalidated content must never be auto-labeled S+ META');
  });

  test('[SYNC-4] Fail-safe aborts & preserves last-good catalog on empty HTML, broken HTML, invalid refs, bad attack & >15% drop', () => {
    const catPath = path.join(dataDir, 'mhn-catalog.json');
    const lastGoodRaw = fs.readFileSync(catPath, 'utf8');

    // 4a. Empty HTML directory
    const emptyDir = path.join(tmpRoot, 'empty_html');
    fs.mkdirSync(emptyDir, { recursive: true });
    for (const f of ['mhn_armor_de.html', 'mhn_armor_en.html', 'mhn_weapons_de.html', 'mhn_weapons_en.html']) {
      fs.writeFileSync(path.join(emptyDir, f), '', 'utf8');
    }
    const rEmpty = runSync(['--from-dir', emptyDir, '--data-dir', dataDir]);
    assert.notEqual(rEmpty.status, 0, 'Empty HTML must fail');
    assert.equal(fs.readFileSync(catPath, 'utf8'), lastGoodRaw, 'Last good catalog must remain intact');

    // 4b. Broken HTML (no <root-island>)
    const brokenDir = path.join(tmpRoot, 'broken_html');
    fs.mkdirSync(brokenDir, { recursive: true });
    for (const f of ['mhn_armor_de.html', 'mhn_armor_en.html', 'mhn_weapons_de.html', 'mhn_weapons_en.html']) {
      fs.writeFileSync(path.join(brokenDir, f), '<html><body>Maintenance page</body></html>', 'utf8');
    }
    const rBroken = runSync(['--from-dir', brokenDir, '--data-dir', dataDir]);
    assert.notEqual(rBroken.status, 0, 'HTML without <root-island> must fail');
    assert.equal(fs.readFileSync(catPath, 'utf8'), lastGoodRaw);

    // 4c. Invalid skill reference on armor
    const badRefPages = JSON.parse(JSON.stringify(basePages));
    badRefPages['mhn_armor_de.html'].armor.ORE_HEAD.grades[0].skills.push({ kind: 'NON_EXISTENT_SKILL_XYZ', level: 1 });
    const badRefFile = path.join(tmpRoot, 'bad_ref.json');
    fs.writeFileSync(badRefFile, JSON.stringify(badRefPages), 'utf8');
    const rBadRef = runSync(['--from-json', badRefFile, '--data-dir', dataDir]);
    assert.notEqual(rBadRef.status, 0, 'Unknown skill reference must fail validation');
    assert.equal(fs.readFileSync(catPath, 'utf8'), lastGoodRaw);

    // 4d. Missing/invalid required weapon attack (attack = 0)
    const badAtkPages = JSON.parse(JSON.stringify(basePages));
    const firstWid = Object.keys(badAtkPages['mhn_weapons_de.html'].weapons)[0];
    badAtkPages['mhn_weapons_de.html'].weapons[firstWid].grades.forEach((g) => { g.levels = [{ attack: 0, elementAttack: 0, critical: 0 }]; });
    const badAtkFile = path.join(tmpRoot, 'bad_atk.json');
    fs.writeFileSync(badAtkFile, JSON.stringify(badAtkPages), 'utf8');
    const rBadAtk = runSync(['--from-json', badAtkFile, '--data-dir', dataDir]);
    assert.notEqual(rBadAtk.status, 0, 'Weapon with attack=0 must fail validation');
    assert.equal(fs.readFileSync(catPath, 'utf8'), lastGoodRaw);

    // 4e. Sudden >15% data drop (only 520 weapons left out of 776)
    const dropPages = JSON.parse(JSON.stringify(basePages));
    const wKeys = Object.keys(dropPages['mhn_weapons_de.html'].weapons);
    for (const k of wKeys.slice(520)) delete dropPages['mhn_weapons_de.html'].weapons[k];
    const dropFile = path.join(tmpRoot, 'drop_pages.json');
    fs.writeFileSync(dropFile, JSON.stringify(dropPages), 'utf8');
    const rDrop = runSync(['--from-json', dropFile, '--data-dir', dataDir]);
    assert.notEqual(rDrop.status, 0, '>15% weapon drop must be aborted');
    assert.equal(fs.readFileSync(catPath, 'utf8'), lastGoodRaw);
  });

  test('[SYNC-5] Clean recovery: subsequent valid sync succeeds immediately after prior failures', () => {
    const res = runSync(['--from-json', basePagesFile, '--data-dir', dataDir, '--skip-if-unchanged']);
    assert.equal(res.status, 0, `Recovery sync failed: ${res.stderr}`);
    const cat = JSON.parse(fs.readFileSync(path.join(dataDir, 'mhn-catalog.json'), 'utf8'));
    assert.equal(cat.meta.validationStatus, 'PASSED');
  });

  test('[SYNC-6] Modified existing entries (weapons/armors/monsters/skillsUpdated) and small legal removal (<15%) tracked cleanly', () => {
    const modPages = JSON.parse(JSON.stringify(basePages));
    // Modify an existing weapon's attack, an existing armor's defense, an existing monster's weakness, and remove 1 weapon
    const wKeys = Object.keys(modPages['mhn_weapons_de.html'].weapons);
    const modWid = wKeys[0];
    const remWid = wKeys[wKeys.length - 1];
    modPages['mhn_weapons_de.html'].weapons[modWid].grades.at(-1).levels[0].attack += 55;
    delete modPages['mhn_weapons_de.html'].weapons[remWid];

    const aKeys = Object.keys(modPages['mhn_armor_de.html'].armor);
    modPages['mhn_armor_de.html'].armor[aKeys[0]].grades.at(-1).defense = [999];

    const mKeys = Object.keys(modPages['mhn_armor_de.html'].monsters);
    modPages['mhn_armor_de.html'].monsters[mKeys[0]].weakness = ['FIRE', 'ICE'];

    const modFile = path.join(tmpRoot, 'mod_pages.json');
    fs.writeFileSync(modFile, JSON.stringify(modPages), 'utf8');
    const res = runSync(['--from-json', modFile, '--data-dir', dataDir, '--skip-if-unchanged']);
    assert.equal(res.status, 0, `Modified sync failed: ${res.stderr}`);
    const log = JSON.parse(fs.readFileSync(path.join(dataDir, 'sync-log.json'), 'utf8'));
    assert.ok(log[0].diff.weaponsUpdated.includes(modWid), 'Updated weapon must appear in weaponsUpdated');
    assert.ok(log[0].diff.weaponsRemoved.includes(remWid), 'Removed weapon must appear in weaponsRemoved');
    assert.ok(log[0].diff.armorsUpdated.includes(aKeys[0]), 'Updated armor must appear in armorsUpdated');
    assert.ok(log[0].diff.monstersUpdated.includes(mKeys[0]), 'Updated monster must appear in monstersUpdated');
  });

  test('[SYNC-7] Unreachable source / missing input directory aborts cleanly without altering last-good catalog', () => {
    const catPath = path.join(dataDir, 'mhn-catalog.json');
    const lastGood = fs.readFileSync(catPath, 'utf8');
    const rMissing = runSync(['--from-dir', path.join(tmpRoot, 'does_not_exist'), '--data-dir', dataDir]);
    assert.notEqual(rMissing.status, 0, 'Missing source directory must fail');
    assert.equal(fs.readFileSync(catPath, 'utf8'), lastGood, 'Last good catalog must remain intact on unreachable source');
  });
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

console.log(`\n========================================`);
console.log(`SYNC PIPELINE TESTS PASSED: ${passed} | FAILED: ${failed}`);
console.log(`========================================\n`);

if (failed > 0) process.exit(1);
