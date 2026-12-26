#!/usr/bin/env node
/**
 * Re-computes and audits data/meta-builds.json using the v3 audited damage engine
 * and exact Pareto dominance + global driftsmelt optimizer across ALL 14 weapon classes
 * and ALL 9 optimization modes (A–I).
 */

import fs from 'node:fs';
import { ELEMENT_TYPES, STATUS_TYPES } from '../js/engine.js';
import { optimizeBuilds, recommendWeaponsForTarget, OPTIMIZATION_MODES } from '../js/optimizer.js';

const catalog = JSON.parse(fs.readFileSync('data/mhn-catalog.json', 'utf8'));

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

const specs = buildBlueprintList();
const builds = [];
const nowIso = new Date().toISOString().slice(0, 10);
const t0 = performance.now();
let exactCount = 0;

for (const spec of specs) {
  const results = optimizeBuilds(catalog, {
    weaponId: spec.weaponId,
    mode: spec.mode,
    weaponGrade: spec.weaponGrade,
    armorGrade: spec.armorGrade,
    autoDriftsmelt: spec.autoDriftsmelt,
    maxBnbNodes: 1500,
    maxBnbMs: 250,
  });

  const best = results[0];
  const ev = best.evaluation;
  const sm = best.searchMeta;
  if (sm.isProvablyOptimal) exactCount++;
  const w = catalog.weapons[spec.weaponId];
  const modeMeta = OPTIMIZATION_MODES[spec.mode];

  let tagDe = 'S META';
  if (spec.mode === 'BEGINNER') tagDe = 'BEGINNER';
  else if (spec.mode === 'FARM') tagDe = 'FARM META';
  else if (spec.mode === 'COMFORT') tagDe = 'COMFORT';
  else if (spec.mode === 'MAX_DPS') tagDe = 'MAX DPS';
  else if (ev.inactiveSecrets.length === 0 && ev.blockedSkills.length === 0 && ev.realDps.warnings.length === 0) {
    tagDe = 'S+ META';
  }

  const verificationStatus = sm.isProvablyOptimal
    ? 'RECHNERISCH_OPTIMAL'
    : 'RECHNERISCH_GEPRUEFT';

  const topSkillsDe = ev.skills.slice(0, 3).map((s) => `${catalog.skills[s.id]?.nameDe || s.id} St. ${s.level}`).join(' · ');
  const topSkillsEn = ev.skills.slice(0, 3).map((s) => `${catalog.skills[s.id]?.nameEn || s.id} Lv.${s.level}`).join(' · ');

  builds.push({
    id: spec.id,
    titleDe: spec.titleDe,
    titleEn: spec.titleEn,
    tagDe,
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
    verificationStatus,
    verifiedAt: nowIso,
    searchMeta: {
      strategy: sm.strategy,
      isProvablyOptimal: sm.isProvablyOptimal,
      proofLabelDe: sm.proofLabelDe,
      rawSpace: sm.rawSpace,
      paretoSpace: sm.paretoSpace,
      evaluatedCount: sm.evaluatedCount,
      prunedByBoundCount: sm.prunedByBoundCount,
      lowerBound: sm.lowerBound,
      upperBound: sm.upperBound,
      optimalityGapPct: sm.optimalityGapPct,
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
      warningsCount: ev.realDps.warnings.length,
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
}

fs.writeFileSync('data/meta-builds.json', JSON.stringify(builds, null, 2), 'utf8');
const elapsed = Math.round(performance.now() - t0);
const blockedTotal = builds.reduce((a, b) => a + b.metrics.blockedSkillsCount, 0);
const inactiveTotal = builds.reduce((a, b) => a + b.metrics.inactiveSecretsCount, 0);
console.log(`Re-verified ${builds.length} builds in ${elapsed} ms (${Math.round(elapsed / builds.length)} ms/build)!`);
console.log(`Provably exact Pareto exhaustive builds: ${exactCount}/${builds.length}`);
console.log(`Total blocked-skill conflicts across all builds: ${blockedTotal}`);
console.log(`Total inactive secrets across all builds: ${inactiveTotal}`);
