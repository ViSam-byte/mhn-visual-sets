/**
 * MHN Visual Sets — Full-Catalog Build Optimizer (All 375 Armors, All 14 Weapon Classes)
 *
 * Uses a two-stage synergy-aware exact-pruned Beam Search over all 375 armor pieces
 * across all 9 optimization modes (A–I):
 *   MAX_DPS, REAL_DPS, ELEMENT_META, RAW_META, STATUS_META,
 *   COMFORT, FARM, BEGINNER, ENDGAME
 */

import {
  SLOT_ORDER,
  ELEMENT_TYPES,
  STATUS_TYPES,
  ELEMENT_TO_ATTACK_SKILL,
  ELEMENT_TO_SECRET_SKILL,
  ELEMENT_TO_VITAL_SKILL,
  ELEMENT_TO_ELDER_SKILLS,
  STATUS_TO_ATTACK_SKILL,
  STATUS_TO_EXPLOIT_SKILL,
  WEAPON_PROFILES,
  getWeaponAtGrade,
  getArmorAtGrade,
  evaluateBuild,
} from './engine.js';

export const OPTIMIZATION_MODES = {
  MAX_DPS: {
    id: 'MAX_DPS',
    code: 'A',
    nameDe: 'Max DPS (Theoretisch)',
    nameEn: 'Max DPS (Theoretical)',
    descDe: 'Maximaler theoretischer Schaden bei voller Skill-Aktivierung inkl. optimaler Driftsmelts.',
    descEn: 'Peak theoretical damage under full conditional uptimes with optimal driftsmelts.',
    defaultWeaponGrade: 10,
    defaultArmorGrade: 8,
    autoDriftsmelt: true,
  },
  REAL_DPS: {
    id: 'REAL_DPS',
    code: 'B',
    nameDe: 'Real-World DPS',
    nameEn: 'Real-World DPS',
    descDe: 'Praxisorientierter Erwartungsschaden mit realistischen Aktivierungsraten & Fixieren/Rückstoß.',
    descEn: 'Practical expected DPS with realistic uptimes, melee Lock-On & bowgun Recoil/Reload.',
    defaultWeaponGrade: 10,
    defaultArmorGrade: 8,
    autoDriftsmelt: false,
  },
  ELEMENT_META: {
    id: 'ELEMENT_META',
    code: 'C',
    nameDe: 'Element Meta',
    nameEn: 'Element Meta',
    descDe: 'Optimiert Elementarschaden, Kritisches Element & Element-Geheimnisse gegen das Zielmonster.',
    descEn: 'Optimizes Elemental Attack, Critical Element & Element Secrets against the target monster.',
    defaultWeaponGrade: 10,
    defaultArmorGrade: 8,
    autoDriftsmelt: true,
  },
  RAW_META: {
    id: 'RAW_META',
    code: 'D',
    nameDe: 'Raw Meta (Rohschaden)',
    nameEn: 'Raw Meta',
    descDe: 'Optimiert reinen Rohschaden, Kritische Wildheit, Rohe Kraft & Angriffseffizienz.',
    descEn: 'Optimizes pure Raw, Critical Ferocity, Raw Power & Powerhouse scaling.',
    defaultWeaponGrade: 10,
    defaultArmorGrade: 8,
    autoDriftsmelt: true,
  },
  STATUS_META: {
    id: 'STATUS_META',
    code: 'E',
    nameDe: 'Status Meta',
    nameEn: 'Status Meta',
    descDe: 'Optimiert Gift, Lähmung, Explosion oder Schlaf inkl. Status-Vorteil & Ansammlungsboost.',
    descEn: 'Optimizes Poison, Paralysis, Blast or Sleep buildup + Status Exploit + Buildup Boost.',
    defaultWeaponGrade: 10,
    defaultArmorGrade: 8,
    autoDriftsmelt: true,
  },
  COMFORT: {
    id: 'COMFORT',
    code: 'F',
    nameDe: 'Comfort Build',
    nameEn: 'Comfort Build',
    descDe: 'Hoher Praxisschaden kombiniert mit Überlebensfähigkeit, Ausweichen & Spielkomfort.',
    descEn: 'High practical damage balanced with survivability, evasion & hunting comfort.',
    defaultWeaponGrade: 10,
    defaultArmorGrade: 8,
    autoDriftsmelt: false,
  },
  FARM: {
    id: 'FARM',
    code: 'G',
    nameDe: 'Farm / Teilezerstörer',
    nameEn: 'Farm / Partbreaker',
    descDe: 'Maximiert Teilezerstörung & Zusatz-Drops (Teilezerstörer + Verfolgung + Fixieren).',
    descEn: 'Maximizes part breaks & extra material drops (Partbreaker + Pursuit + Lock-On).',
    defaultWeaponGrade: 10,
    defaultArmorGrade: 8,
    autoDriftsmelt: false,
  },
  BEGINNER: {
    id: 'BEGINNER',
    code: 'H',
    nameDe: 'Beginner (Grad 5–6)',
    nameEn: 'Beginner (Grade 5–6)',
    descDe: 'Leicht farmbare Basis-Monster (ohne Ältestendrachen / seltene Unterarten, 0 Driftsmelts).',
    descEn: 'Accessible early/midgame monsters (no Elder Dragons or rare variants, 0 driftsmelts).',
    defaultWeaponGrade: 6,
    defaultArmorGrade: 6,
    autoDriftsmelt: false,
  },
  ENDGAME: {
    id: 'ENDGAME',
    code: 'I',
    nameDe: 'Endgame (G10.5 + Driftsmelt)',
    nameEn: 'Endgame (G10.5 + Driftsmelt)',
    descDe: 'Voller Endgame-Katalog (G10.5 Waffe, G8+ Rüstung, optimale Gleitschmelz-Fähigkeiten).',
    descEn: 'Full endgame catalog (G10.5 weapon, G8+ armor, optimal driftsmelts).',
    defaultWeaponGrade: 10,
    defaultArmorGrade: 8,
    autoDriftsmelt: true,
  },
};

// Monsters restricted from Beginner mode (Elder Dragons & rare/high-grade-only variants)
const ENDGAME_ONLY_MONSTERS = new Set([
  'kushaladaora', 'teostra', 'nergigante', 'kirin', 'chameleos',
  'namielle', 'malzeno', 'velkhana', 'amatsu',
  'silverrathalos', 'goldrathian', 'violetmizutsune', 'stygianzinogre',
  'brutetigrex', 'acidicglavenus', 'seregios', 'brachydios', 'espinas',
  'astalos', 'bazelgeuse', 'rajang', 'deviljho', 'blackdiablos',
  'azurerathalos', 'pinkrathian', 'coralpukeipukei', 'ebonyodogaron',
  'fulguranjanath', 'nightshadepaolumu',
]);

/**
 * Pick the best driftsmelt skills greedily for a given armor set & objective function.
 */
export function optimizeDriftsmelts(catalog, baseConfig, objectiveFn, maxSlots, forcedDriftsmelts = []) {
  const chosen = [...forcedDriftsmelts.filter(Boolean)].slice(0, maxSlots);
  const remaining = maxSlots - chosen.length;
  if (remaining <= 0) return chosen;

  const weapon = catalog.weapons[baseConfig.weaponId];
  // Candidate pool: relevant verified driftstone skills only for blazing speed
  const pool = new Set([
    'CRITICAL_EYE', 'WEAKNESS_EXPLOIT', 'CRITICAL_BOOST', 'BURST',
    'ATTACK_BOOST', 'FIGHTING_SPIRIT', 'SNEAK_ATTACK', 'PERFECT_EVADE_ATTACK_BOOST',
  ]);
  if (ELEMENT_TO_ATTACK_SKILL[weapon.element]) pool.add(ELEMENT_TO_ATTACK_SKILL[weapon.element]);
  if (STATUS_TYPES.includes(weapon.element)) {
    pool.add('BUILDUP_BOOST');
    if (STATUS_TO_ATTACK_SKILL[weapon.element]) pool.add(STATUS_TO_ATTACK_SKILL[weapon.element]);
  }
  if (baseConfig.mode === 'FARM') pool.add('PARTBREAKER');
  if (baseConfig.mode === 'COMFORT') {
    pool.add('DIVINE_BLESSING');
    pool.add('HEALTH_BOOST');
    pool.add('EVADE_EXTENDER');
  }
  if (weapon.category === 'LANCE' || weapon.category === 'CHARGE_BLADE') pool.add('OFFENSIVE_GUARD');
  if (weapon.category === 'SWITCH_AXE' || weapon.category === 'CHARGE_BLADE') pool.add('MORPH_BOOST');
  if (WEAPON_PROFILES[weapon.category]?.ranged) pool.add('CRITICAL_RANGE_BOOST');
  if (weapon.category === 'GREAT_SWORD' || weapon.category === 'HAMMER') pool.add('JUST_CHARGE');

  const candidates = [...pool].filter((id) => catalog.driftsmeltPool.includes(id));

  for (let i = 0; i < remaining; i++) {
    let bestSk = null;
    let bestVal = -Infinity;
    for (const skId of candidates) {
      const ev = evaluateBuild(catalog, { ...baseConfig, driftsmelts: [...chosen, skId] });
      const val = objectiveFn(ev);
      if (val > bestVal) {
        bestVal = val;
        bestSk = skId;
      }
    }
    if (bestSk) chosen.push(bestSk);
  }
  return chosen;
}

/**
 * Objective score function tailored to each of the 9 optimization modes (A–I)
 * plus optional user-requested comfort skills.
 */
function makeObjective(mode, weapon, requiredSkills = {}) {
  const profile = WEAPON_PROFILES[weapon.category] || WEAPON_PROFILES.LONG_SWORD;

  return (ev) => {
    let penalty = 0;

    // Enforce user-requested comfort/utility minimums strongly
    for (const [skId, minLvl] of Object.entries(requiredSkills)) {
      const have = ev.skillLevels[skId] || 0;
      if (have < minLvl) penalty += (minLvl - have) * 1800;
    }

    // Penalize wasted inactive Secret skills mildly so builds stay clean & mechanically valid
    if (ev.inactiveSecrets.length > 0) {
      penalty += ev.inactiveSecrets.length * 140;
    }

    let base = ev.realDps.totalDamage;

    switch (mode) {
      case 'MAX_DPS':
        base = ev.maxDps.totalDamage;
        break;
      case 'REAL_DPS':
        base = ev.realDps.totalDamage;
        if (profile.needsLockOn && !(ev.skillLevels.LOCK_ON >= 1)) penalty += 220;
        break;
      case 'ELEMENT_META':
        base = ev.realDps.totalDamage + ev.realDps.elementDamage * 0.25;
        break;
      case 'RAW_META':
        base = ev.realDps.rawDamage * 1.15 + ev.realDps.totalDamage * 0.2;
        break;
      case 'STATUS_META':
        base = ev.statusScore;
        break;
      case 'COMFORT':
        base = ev.realDps.totalDamage * (0.72 + (ev.comfortScore / 100) * 0.48);
        if (ev.comfortScore < 35) penalty += (35 - ev.comfortScore) * 35;
        break;
      case 'FARM':
        base = ev.farmScore;
        if (profile.needsLockOn && !(ev.skillLevels.LOCK_ON >= 1)) penalty += 450;
        break;
      case 'BEGINNER':
        base = ev.realDps.totalDamage;
        if (profile.needsLockOn && !(ev.skillLevels.LOCK_ON >= 1)) penalty += 200;
        break;
      case 'ENDGAME':
        base = ev.realDps.totalDamage * 0.75 + ev.maxDps.totalDamage * 0.25;
        break;
      default:
        base = ev.realDps.totalDamage;
    }

    return base - penalty;
  };
}

/**
 * Pre-score individual armor pieces for fast, synergy-preserving slot pruning
 * across all 375 pieces in the catalog.
 */
function rankSlotCandidates(catalog, slotArmors, weapon, armorGrade, mode, requiredSkills) {
  const profile = WEAPON_PROFILES[weapon.category] || WEAPON_PROFILES.LONG_SWORD;
  const isElem = ELEMENT_TYPES.includes(weapon.element);
  const isStatus = STATUS_TYPES.includes(weapon.element);
  const isNegCrit = weapon.critical < 0;

  const elemAtkSk = ELEMENT_TO_ATTACK_SKILL[weapon.element];
  const elemSecSk = ELEMENT_TO_SECRET_SKILL[weapon.element];
  const elemVitalSk = ELEMENT_TO_VITAL_SKILL[weapon.element];
  const elderSks = new Set(ELEMENT_TO_ELDER_SKILLS[weapon.element] || []);
  const statusAtkSk = STATUS_TO_ATTACK_SKILL[weapon.element];
  const statusExpSk = STATUS_TO_EXPLOIT_SKILL[weapon.element];

  const scored = [];
  for (const armor of slotArmors) {
    const snap = getArmorAtGrade(armor, armorGrade);
    if (!snap.available) continue;

    let s = snap.driftsmeltSlots * (OPTIMIZATION_MODES[mode]?.autoDriftsmelt ? 14 : 3);
    let hasRequired = false;

    for (const sk of snap.skills) {
      const id = sk.id;
      const lv = sk.level;
      if (requiredSkills[id]) {
        s += lv * 95;
        hasRequired = true;
      }

      // Universal DPS skills
      if (id === 'ATTACK_BOOST') s += lv * 14;
      if (id === 'ATTACK_BOOST_SECRET') s += lv * 22;
      if (id === 'BRAVERY') s += lv * (mode === 'MAX_DPS' ? 30 : 22);
      if (id === 'BURST') s += lv * (26 * Math.max(0.2, profile.burstUptime));
      if (id === 'BURST_SECRET') s += lv * (20 * profile.burstUptime);
      if (id === 'POWERHOUSE') s += lv * 24;
      if (id === 'POWERHOUSE_CRITICAL') s += lv * 16;
      if (id === 'BREAK_ATTACK_BOOST') s += lv * (mode === 'FARM' ? 32 : 22);
      if (id === 'FIGHTING_SPIRIT') s += lv * 18;
      if (id === 'NERGIGANTE_GREED') s += lv * 24;
      if (id === 'DISABLE_PERFECT_EVADE') s += lv * (mode === 'COMFORT' ? -20 : 18);
      if (id === 'SP_UNDERCURRENT') s += lv * 16;
      if (id === 'SNEAK_ATTACK') s += lv * 14;
      if (id === 'PEAK_PERFORMANCE') s += lv * (mode === 'MAX_DPS' ? 24 : 12);
      if (id === 'HEROICS') s += lv * (mode === 'MAX_DPS' ? 38 : 2);
      if (id === 'RESUSCITATE') s += lv * 20;
      if (id === 'BUBBLY_DANCE') s += lv * (mode === 'COMFORT' ? 26 : 16);
      if (id === 'BLOODBLIGHT_CLOAK') s += lv * 22;
      if (id === 'LOCK_ON') s += profile.needsLockOn ? 28 : 0;

      // Crit vs Negative Crit skills
      if (isNegCrit) {
        if (id === 'BRUTAL_STRIKE') s += lv * 36;
        if (id === 'ATTACK_UP_CRITICAL_DOWN') s += lv * 32;
      } else {
        if (id === 'CRITICAL_EYE') s += lv * 18;
        if (id === 'WEAKNESS_EXPLOIT') s += lv * 22;
        if (id === 'CRITICAL_BOOST') s += lv * 16;
        if (id === 'LATENT_POWER') s += lv * 18;
        if (id === 'CRITICAL_ELEMENT' && isElem) s += lv * 34;
      }

      // Element skills
      if (isElem) {
        if (id === elemAtkSk) s += lv * 26;
        if (id === elemSecSk) s += lv * 24;
        if (id === elemVitalSk) s += lv * 34;
        if (elderSks.has(id)) s += lv * 30;
        if (id === 'CHARGE_MASTER' && profile.chargeRatio > 0.3) s += lv * 20;
      }

      // Status skills
      if (isStatus) {
        if (id === statusAtkSk) s += lv * 18;
        if (id === statusExpSk) s += lv * 32;
        if (id === 'BUILDUP_BOOST') s += lv * 26;
        if (id === 'ABNORMAL_STATUS_ENHANCEMENT') s += lv * 18;
        if (id === 'PARALYTIC_SURGE' && weapon.element === 'PARALYSIS') s += lv * 30;
        if (id === 'TEOSTRA_BLESS' && weapon.element === 'BLAST') s += lv * 24;
        if (id === 'CHAMELEOS_POISON' && weapon.element === 'POISON') s += lv * 24;
      }

      // Weapon-specific mechanics
      if (id === 'FOCUS' && (profile.chargeRatio > 0.3 || weapon.spec?.shellingType === 'LONG')) s += lv * 34;
      if (id === 'ARTILLERY' && (weapon.category === 'GUNLANCE' || weapon.spec?.phialType === 'IMPACT')) s += lv * 34;
      if (id === 'ARTILLERY_SECRET' && (weapon.category === 'GUNLANCE' || weapon.spec?.phialType === 'IMPACT')) s += lv * 28;
      if ((id === 'RECOIL_DOWN' || id === 'RELOAD_SPEED') && (weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN')) s += lv * 42;
      if (id === 'EVASIVE_RELOAD' && (weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN')) s += lv * 20;
      if (id === 'CRITICAL_RANGE_BOOST' && profile.ranged) s += lv * 24;
      if (id === 'OFFENSIVE_GUARD' && profile.guardUptime >= 0.35) s += lv * 26;
      if ((id === 'MORPH_BOOST' || id === 'MORPH_ATTACK_BOOST') && profile.morphShare > 0) s += lv * 24;
      if (id === 'AIRBORNE' && profile.aerialShare > 0.2) s += lv * 20;
      if (id === 'CHARGE_UP' && profile.bluntShare > 0.5) s += lv * 24;

      // Farm & Comfort skills
      if (mode === 'FARM') {
        if (id === 'PARTBREAKER') s += lv * 40;
        if (id === 'PART_BREAKER_SECRET') s += lv * 34;
        if (id === 'PART_BREAK_SPECIAL_BOOST') s += lv * 26;
      }
      if (mode === 'COMFORT') {
        if (id === 'DIVINE_BLESSING') s += lv * 28;
        if (id === 'HEALTH_BOOST') s += lv * 20;
        if (id === 'GUTS') s += lv * 24;
        if (id === 'EARPLUGS') s += lv * 22;
        if (id === 'EVADE_EXTENDER' || id === 'ARTFUL_DODGER') s += lv * 22;
        if (id === 'GUARD' && profile.guardUptime > 0) s += lv * 22;
      }
    }

    scored.push({ armor, score: s, hasRequired });
  }

  scored.sort((a, b) => b.score - a.score);

  // Keep Top 14 by score + up to 4 additional required-skill providers if not already included
  const picked = scored.slice(0, 14).map((x) => x.armor);
  const pickedIds = new Set(picked.map((a) => a.id));
  for (const x of scored.slice(14)) {
    if (x.hasRequired && !pickedIds.has(x.armor.id)) {
      picked.push(x.armor);
      pickedIds.add(x.armor.id);
      if (picked.length >= 18) break;
    }
  }
  return picked;
}

/**
 * Find the Top 3 optimal builds across ALL 375 armors for a given weapon & configuration.
 */
export function optimizeBuilds(catalog, options) {
  const mode = options.mode || 'REAL_DPS';
  const modeMeta = OPTIMIZATION_MODES[mode] || OPTIMIZATION_MODES.REAL_DPS;
  const weapon = catalog.weapons?.[options.weaponId];
  if (!weapon) throw new Error(`Unknown weapon: ${options.weaponId}`);

  const weaponGrade = options.weaponGrade ?? modeMeta.defaultWeaponGrade;
  const armorGrade = options.armorGrade ?? modeMeta.defaultArmorGrade;
  const targetMonsterId = options.targetMonsterId || null;
  const requiredSkills = { ...(options.requiredSkills || {}) };
  const ownedArmorSet = options.ownedArmorIds?.length ? new Set(options.ownedArmorIds) : null;
  const userDriftsmelts = options.driftsmelts || [];
  const autoDriftsmelt = options.autoDriftsmelt ?? modeMeta.autoDriftsmelt;

  // Enforce mandatory bowgun Recoil/Reload hints in Real-World/Comfort/Endgame modes
  if ((weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') && mode !== 'MAX_DPS') {
    const reqRec = weapon.spec?.reqRecoil ?? 0;
    const reqRel = weapon.spec?.reqReload ?? 0;
    if (reqRec > 0 && !requiredSkills.RECOIL_DOWN) requiredSkills.RECOIL_DOWN = Math.min(reqRec, armorGrade <= 6 ? 2 : reqRec);
    if (reqRel > 0 && !requiredSkills.RELOAD_SPEED) requiredSkills.RELOAD_SPEED = Math.min(reqRel, armorGrade <= 6 ? 2 : reqRel);
  }

  // Filter eligible armors across the ENTIRE 375-piece catalog
  const bySlot = { HEAD: [], CHEST: [], ARMS: [], WAIST: [], LEGS: [] };
  for (const armor of Object.values(catalog.armors)) {
    if (!bySlot[armor.slot]) continue;
    if (armor.minGrade > armorGrade) continue;
    if (ownedArmorSet && !ownedArmorSet.has(armor.id)) continue;
    if (mode === 'BEGINNER' && armor.monsterId && ENDGAME_ONLY_MONSTERS.has(armor.monsterId)) continue;
    bySlot[armor.slot].push(armor);
  }

  // Fallback if user restricted owned armors too tightly
  const candidates = {};
  for (const slot of SLOT_ORDER) {
    const list = bySlot[slot].length ? bySlot[slot] : Object.values(catalog.armors).filter((a) => a.slot === slot);
    candidates[slot] = rankSlotCandidates(catalog, list, weapon, armorGrade, mode, requiredSkills);
  }

  const objective = makeObjective(mode, weapon, requiredSkills);
  const baseEvalCfg = {
    weaponId: weapon.id,
    weaponGrade,
    armorGrade,
    targetMonsterId,
    styleAttackBonus: options.styleAttackBonus || 0,
    styleElementBonus: options.styleElementBonus || 0,
    styleAffinityBonus: options.styleAffinityBonus || 0,
    mode,
  };

  // Beam search across the 5 slots using exact partial evaluation
  const BEAM_WIDTH = 55;
  // Start with a neutral dummy placeholder for unfilled slots during partial beam scoring
  const dummyBySlot = {};
  for (const slot of SLOT_ORDER) {
    // Pick lowest-impact armor in slot as placeholder during partial prefix search
    dummyBySlot[slot] = candidates[slot][candidates[slot].length - 1]?.id || Object.values(catalog.armors).find((a) => a.slot === slot).id;
  }

  let beam = [{ armorIds: {}, score: 0 }];

  for (let sIdx = 0; sIdx < SLOT_ORDER.length; sIdx++) {
    const slot = SLOT_ORDER[sIdx];
    const nextBeam = [];

    for (const partial of beam) {
      for (const armor of candidates[slot]) {
        const armorIds = { ...partial.armorIds, [slot]: armor.id };
        // Fill remaining slots with neutral placeholder to evaluate exact cumulative synergies
        const fullIds = { ...dummyBySlot, ...armorIds };
        const ev = evaluateBuild(catalog, { ...baseEvalCfg, armorIds: fullIds, driftsmelts: userDriftsmelts });
        const sc = objective(ev);
        nextBeam.push({ armorIds, score: sc, ev });
      }
    }

    nextBeam.sort((a, b) => b.score - a.score);
    beam = nextBeam.slice(0, BEAM_WIDTH);
  }

  // Final pass: if autoDriftsmelt is enabled, optimize driftsmelts for Top 12 candidates and re-rank!
  const finalPool = beam.slice(0, 12).map((item) => {
    let finalDrifts = userDriftsmelts;
    let finalEv = item.ev;
    if (autoDriftsmelt && item.ev.totalDriftSlots > userDriftsmelts.length) {
      finalDrifts = optimizeDriftsmelts(
        catalog,
        { ...baseEvalCfg, armorIds: item.armorIds },
        objective,
        item.ev.totalDriftSlots,
        userDriftsmelts
      );
      finalEv = evaluateBuild(catalog, { ...baseEvalCfg, armorIds: item.armorIds, driftsmelts: finalDrifts });
    }
    return {
      armorIds: item.armorIds,
      driftsmelts: finalDrifts,
      score: objective(finalEv),
      evaluation: finalEv,
    };
  });

  finalPool.sort((a, b) => b.score - a.score);

  // Pick Top 3 distinct builds (at least 1 differing armor piece from previous picks)
  const top3 = [];
  for (const cand of finalPool) {
    const isDuplicate = top3.some((prev) =>
      SLOT_ORDER.every((slot) => prev.armorIds[slot] === cand.armorIds[slot])
    );
    if (!isDuplicate) {
      top3.push(cand);
      if (top3.length >= 3) break;
    }
  }

  // Compute transparent comparison deltas vs #1
  const best = top3[0];
  return top3.map((entry, idx) => {
    const diffRealPct = best && best.evaluation.realDps.totalDamage > 0
      ? Math.round(((entry.evaluation.realDps.totalDamage - best.evaluation.realDps.totalDamage) / best.evaluation.realDps.totalDamage) * 1000) / 10
      : 0;
    const diffMaxPct = best && best.evaluation.maxDps.totalDamage > 0
      ? Math.round(((entry.evaluation.maxDps.totalDamage - best.evaluation.maxDps.totalDamage) / best.evaluation.maxDps.totalDamage) * 1000) / 10
      : 0;

    return {
      rank: idx + 1,
      weaponId: weapon.id,
      armorIds: entry.armorIds,
      driftsmelts: entry.driftsmelts,
      objectiveScore: Math.round(entry.score),
      diffRealPct,
      diffMaxPct,
      evaluation: entry.evaluation,
    };
  });
}

/**
 * Helper: pick the top candidate weapon(s) in a category for a target monster / mode.
 */
export function recommendWeaponsForTarget(catalog, { category, element = 'ALL', targetMonsterId = null, mode = 'REAL_DPS', weaponGrade = 10 }) {
  const targetMonster = targetMonsterId ? catalog.monsters?.[targetMonsterId] : null;
  const weaknesses = targetMonster ? targetMonster.weakness : [];

  const list = Object.values(catalog.weapons).filter((w) => {
    if (category && category !== 'ALL' && w.category !== category) return false;
    if (mode === 'BEGINNER' && w.monsterId && ENDGAME_ONLY_MONSTERS.has(w.monsterId)) return false;
    if (mode === 'RAW_META' && w.element !== 'NO_ELEMENT') return false;
    if (mode === 'STATUS_META' && !STATUS_TYPES.includes(w.element)) return false;
    if (mode === 'ELEMENT_META' && !ELEMENT_TYPES.includes(w.element)) return false;
    if (element && element !== 'ALL' && w.element !== element) return false;
    if (targetMonster && mode === 'ELEMENT_META' && !weaknesses.includes(w.element)) return false;
    return true;
  });

  return list
    .map((w) => {
      const snap = getWeaponAtGrade(w, weaponGrade);
      const eleActive = ELEMENT_TYPES.includes(w.element) && (!targetMonster || weaknesses.includes(w.element));
      const basePower = snap.attack + (eleActive ? snap.elementAttack * 1.05 : 0);
      // Slight adjustment for affinity (negative crit weapons shine with Crit Ferocity, positive with Crit Ele)
      const critFactor = snap.critical >= 0 ? (1 + (snap.critical / 100) * 0.25) : 0.96;
      return { weapon: w, snap, power: Math.round(basePower * critFactor) };
    })
    .sort((a, b) => b.power - a.power)
    .slice(0, 8);
}
