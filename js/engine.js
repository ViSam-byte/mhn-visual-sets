/**
 * MHN Visual Sets — Modular, Audited Monster Hunter Now Damage Engine (v4)
 *
 * Phase 3 Audit Upgrades over v3:
 *  - Fixed ENHANCEMENT_NORMAL_AMMO placement (now applied in Step ② BEFORE effectiveRaw floor!)
 *  - Added JUST_CHARGE (Augenblicks-Aufladung / Timed Charger), POWER_BURST (Kombo-Meister),
 *    COALESCENCE (Verschmelzung), POWER_PROLONGER (Kraftverlängerung uptime),
 *    MULTI_ATTACK_BOOST (optional groupHunt flag in Mode 3)
 *  - Added documented 14-class weapon rotation models (charge/combo/counter/phial/shelling/ammo)
 *  - Exported fast pure-skill-vector evaluator `evaluateSkillVector()` for zero-allocation
 *    Branch-and-Bound upper-bound & global driftsmelt solving
 *  - Guaranteed deterministic calculations & zero premature rounding
 */

export const SLOT_ORDER = ['HEAD', 'CHEST', 'ARMS', 'WAIST', 'LEGS'];
export const ELEMENT_TYPES = ['FIRE', 'WATER', 'THUNDER', 'ICE', 'DRAGON'];
export const STATUS_TYPES = ['POISON', 'PARALYSIS', 'SLEEP', 'BLAST'];

// Official MHNowCalc Gunlance Shelling Grade Base Values (100 MV equivalent)
export const GUNLANCE_SHELL_BASE = {
  1: 100, 2: 144, 3: 207, 4: 299, 5: 430,
  6: 559, 7: 727, 8: 945, 9: 1228, 10: 1596,
};

// Official Gunlance Shelling Type Motion Values & Playstyle Split
export const GUNLANCE_SHELL_SPECS = {
  NORMAL: { mv: 42, shellShare: 0.45, chargeRatio: 0.10, chargedMult: 1.00, labelDe: 'Normal (Full-Burst)' },
  LONG:   { mv: 66, shellShare: 0.72, chargeRatio: 0.68, chargedMult: 1.85, labelDe: 'Lang (Geladener Schuss)' },
  WIDE:   { mv: 82, shellShare: 0.56, chargeRatio: 0.15, chargedMult: 1.15, labelDe: 'Streu (Schuss-Stoß)' },
};

export const ELEMENT_TO_ATTACK_SKILL = {
  FIRE: 'FIRE_ATTACK',
  WATER: 'WATER_ATTACK',
  THUNDER: 'THUNDER_ATTACK',
  ICE: 'ICE_ATTACK',
  DRAGON: 'DRAGON_ATTACK',
};

export const ELEMENT_TO_SECRET_SKILL = {
  FIRE: 'FIRE_ATTACK_BOOST_SECRET',
  WATER: 'WATER_ATTACK_BOOST_SECRET',
  THUNDER: 'THUNDER_ATTACK_BOOST_SECRET',
  ICE: 'ICE_ATTACK_BOOST_SECRET',
  DRAGON: 'DRAGON_ATTACK_BOOST_SECRET',
};

export const ELEMENT_TO_VITAL_SKILL = {
  FIRE: 'HIGH_PERFORMANCE_FIRE',
  WATER: 'HIGH_PERFORMANCE_WATER',
  THUNDER: 'HIGH_PERFORMANCE_THUNDER',
  ICE: 'HIGH_PERFORMANCE_ICE',
  DRAGON: 'HIGH_PERFORMANCE_DRAGON',
};

export const ELEMENT_TO_ELDER_SKILLS = {
  FIRE: [],
  WATER: ['AMATSU_CONVERSION', 'NAMIELLE_WAVE'],
  THUNDER: ['KIRIN_ROBE'],
  ICE: ['KUSHALA_BLESS', 'VELKHANA_ARMOR'],
  DRAGON: ['MALZENO_BLOOD'],
};

export const STATUS_TO_ATTACK_SKILL = {
  POISON: 'POISON_ATTACK',
  PARALYSIS: 'PARALYSIS_ATTACK',
  SLEEP: 'SLEEP_ATTACK',
  BLAST: 'BLAST_ATTACK',
};

export const STATUS_TO_EXPLOIT_SKILL = {
  POISON: 'PURSUIT_POISON',
  PARALYSIS: 'PURSUIT_PARALYSIS',
  BLAST: 'PURSUIT_BLAST',
  SLEEP: 'SLEEP_ENHANCEMENT',
};

// Verified Advanced/Secret skill prerequisites (Base skill MUST be Lv. 5!)
export const SECRET_PREREQS = {
  ATTACK_BOOST_SECRET: { base: 'ATTACK_BOOST', reqLevel: 5 },
  BURST_SECRET: { base: 'BURST', reqLevel: 5 },
  ARTILLERY_SECRET: { base: 'ARTILLERY', reqLevel: 5 },
  PART_BREAKER_SECRET: { base: 'PARTBREAKER', reqLevel: 5 },
  SP_MOVE_BOOST_SECRET: { base: 'SPECIAL_BOOST', reqLevel: 5 },
  FIRE_ATTACK_BOOST_SECRET: { base: 'FIRE_ATTACK', reqLevel: 5 },
  WATER_ATTACK_BOOST_SECRET: { base: 'WATER_ATTACK', reqLevel: 5 },
  THUNDER_ATTACK_BOOST_SECRET: { base: 'THUNDER_ATTACK', reqLevel: 5 },
  ICE_ATTACK_BOOST_SECRET: { base: 'ICE_ATTACK', reqLevel: 5 },
  DRAGON_ATTACK_BOOST_SECRET: { base: 'DRAGON_ATTACK', reqLevel: 5 },
};

/**
 * Documented weapon-class mechanical & rotation profiles for all 14 weapon classes.
 * NOTE: Exact frame-by-frame MV rotations depend on monster AI & player skill;
 * these transparent coefficients represent documented weapon-class characteristics.
 */
export const WEAPON_PROFILES = {
  GREAT_SWORD: {
    ranged: false, needsLockOn: true, burstUptime: 0.10, chargeRatio: 0.74,
    timedChargeShare: 0.55, morphShare: 0, guardUptime: 0.05, aerialShare: 0,
    bluntShare: 0, gaugeBonus: 0, spShare: 0.16, evadeCounterRate: 0.34,
    elementFactor: 0.90, statusProcRate: 0.24,
    noteDe: 'Lade-Rotation (TCS/Strong Charge: Fokus, Aufladungsmeister & Augenblicks-Aufladung stark; Salve kaum nutzbar)',
    noteEn: 'Charge rotation (TCS/Strong Charge: Focus, Charge Master & Timed Charger strong; Burst minimal)',
  },
  LONG_SWORD: {
    ranged: false, needsLockOn: true, burstUptime: 0.62, chargeRatio: 0.04,
    timedChargeShare: 0, morphShare: 0, guardUptime: 0, aerialShare: 0.10,
    bluntShare: 0, gaugeBonus: 0.05, spShare: 0.18, evadeCounterRate: 0.45,
    elementFactor: 1.00, statusProcRate: 0.33,
    noteDe: 'Konter- & Spirit-Gauge-Rotation (Iai-Konter + Helmbrecher: hohe Ausweich-/Konter-Nutzung)',
    noteEn: 'Counter & Spirit Gauge rotation (Iai Counter + Helmbreaker: high counter uptime)',
  },
  SWORD_SHIELD: {
    ranged: false, needsLockOn: true, burstUptime: 0.84, chargeRatio: 0.04,
    timedChargeShare: 0, morphShare: 0, guardUptime: 0.20, aerialShare: 0.20,
    bluntShare: 0.20, gaugeBonus: 0, spShare: 0.16, evadeCounterRate: 0.35,
    elementFactor: 1.04, statusProcRate: 0.35,
    noteDe: 'Schnelle Boden-/Backhop-Kombo (Salve, Element & Status-Aufbau sehr stark)',
    noteEn: 'Fast ground/backhop combo (Burst, Element & Status buildup very strong)',
  },
  DUAL_BLADES: {
    ranged: false, needsLockOn: true, burstUptime: 0.92, chargeRatio: 0,
    timedChargeShare: 0, morphShare: 0, guardUptime: 0, aerialShare: 0.08,
    bluntShare: 0, gaugeBonus: 0.10, spShare: 0.20, evadeCounterRate: 0.42,
    elementFactor: 1.06, statusProcRate: 0.37,
    noteDe: 'Dämonenmodus-Dauerfeuer (Salve, Element & Kraftverlängerung maximal effektiv)',
    noteEn: 'Demon Mode rapid hits (Burst, Element & Power Prolonger peak efficiency)',
  },
  HAMMER: {
    ranged: false, needsLockOn: true, burstUptime: 0.26, chargeRatio: 0.48,
    timedChargeShare: 0.35, morphShare: 0, guardUptime: 0, aerialShare: 0.04,
    bluntShare: 1.00, gaugeBonus: 0, spShare: 0.16, evadeCounterRate: 0.30,
    elementFactor: 0.95, statusProcRate: 0.28,
    noteDe: 'Stumpfe Kopf-Rotation (C2/C3 + Golfswing: Fokus, Stumpfe Gewalt & Lähmer stark)',
    noteEn: 'Blunt head rotation (C2/C3 + Golfswing: Focus, Charge Up & Slugger strong)',
  },
  HUNTING_HORN: {
    ranged: false, needsLockOn: true, burstUptime: 0.48, chargeRatio: 0,
    timedChargeShare: 0, morphShare: 0, guardUptime: 0, aerialShare: 0,
    bluntShare: 0.85, gaugeBonus: 0, spShare: 0.16, evadeCounterRate: 0.26,
    elementFactor: 0.98, statusProcRate: 0.31,
    noteDe: 'Stumpfe Melodie-Rotation + individuelle Waffen-Melodien (aus huntingHornSpec)',
    noteEn: 'Blunt melody rotation + per-weapon melodies (from huntingHornSpec)',
  },
  LANCE: {
    ranged: false, needsLockOn: true, burstUptime: 0.65, chargeRatio: 0,
    timedChargeShare: 0, morphShare: 0, guardUptime: 0.78, aerialShare: 0,
    bluntShare: 0, gaugeBonus: 0, spShare: 0.14, evadeCounterRate: 0.15,
    elementFactor: 1.00, statusProcRate: 0.33,
    noteDe: 'Konter-Stoß-Rotation (Offensive Abwehr & Wache mit höchster Uptime)',
    noteEn: 'Counter-thrust rotation (Offensive Guard & Guard with peak uptime)',
  },
  GUNLANCE: {
    ranged: false, needsLockOn: true, burstUptime: 0.30, chargeRatio: 0.45,
    timedChargeShare: 0.25, morphShare: 0, guardUptime: 0.42, aerialShare: 0,
    bluntShare: 0, gaugeBonus: 0, spShare: 0.15, evadeCounterRate: 0.18,
    elementFactor: 0.70, statusProcRate: 0.22,
    noteDe: 'Feste Schuss-Basiswerte je Grad (MHNowCalc) + individueller Schusstyp (Normal/Lang/Streu)',
    noteEn: 'Fixed grade shelling base (MHNowCalc) + per-weapon shelling type (Normal/Long/Wide)',
  },
  SWITCH_AXE: {
    ranged: false, needsLockOn: true, burstUptime: 0.72, chargeRatio: 0.04,
    timedChargeShare: 0, morphShare: 0.42, guardUptime: 0, aerialShare: 0,
    bluntShare: 0, gaugeBonus: 0.10, spShare: 0.18, evadeCounterRate: 0.32,
    elementFactor: 1.02, statusProcRate: 0.33,
    noteDe: 'Morph- & Amped-Sword-Rotation (Morph-Boost, Kraftverlängerung & Phiolentyp)',
    noteEn: 'Morph & Amped Sword rotation (Morph Boost, Power Prolonger & phial type)',
  },
  CHARGE_BLADE: {
    ranged: false, needsLockOn: true, burstUptime: 0.55, chargeRatio: 0.15,
    timedChargeShare: 0, morphShare: 0.28, guardUptime: 0.52, aerialShare: 0,
    bluntShare: 0, gaugeBonus: 0.08, spShare: 0.18, evadeCounterRate: 0.18,
    elementFactor: 1.02, statusProcRate: 0.28,
    noteDe: 'GP-Konter & AED/SAED-Rotation (Schlag-Phiole = Artillerie; Element-Phiole = Element)',
    noteEn: 'GP Counter & AED/SAED rotation (Impact = Artillery; Element = Element scaling)',
  },
  INSECT_GLAIVE: {
    ranged: false, needsLockOn: true, burstUptime: 0.80, chargeRatio: 0,
    timedChargeShare: 0, morphShare: 0, guardUptime: 0, aerialShare: 0.36,
    bluntShare: 0, gaugeBonus: 0.09, spShare: 0.16, evadeCounterRate: 0.35,
    elementFactor: 1.03, statusProcRate: 0.34,
    noteDe: 'Extrakt-Boden-/Luft-Rotation (Salve, Himmelsstürmer & Kraftverlängerung)',
    noteEn: 'Extract ground/aerial rotation (Burst, Airborne & Power Prolonger)',
  },
  LIGHT_BOWGUN: {
    ranged: true, needsLockOn: false, burstUptime: 0.78, chargeRatio: 0,
    timedChargeShare: 0, morphShare: 0, guardUptime: 0, aerialShare: 0,
    bluntShare: 0, gaugeBonus: 0, spShare: 0.14, evadeCounterRate: 0.35,
    elementFactor: 1.04, statusProcRate: 0.34,
    noteDe: 'Individuelle Munitions-Rotation (Rückstoß, Nachladen & Magazin-Anteile aus bowgunSpec)',
    noteEn: 'Per-weapon ammo rotation (Recoil, Reload & ammo magazine weights from bowgunSpec)',
  },
  HEAVY_BOWGUN: {
    ranged: true, needsLockOn: false, burstUptime: 0.58, chargeRatio: 0,
    timedChargeShare: 0, morphShare: 0, guardUptime: 0.35, aerialShare: 0,
    bluntShare: 0, gaugeBonus: 0, spShare: 0.18, evadeCounterRate: 0.14,
    elementFactor: 1.04, statusProcRate: 0.34,
    noteDe: 'Individuelle Munitions-Rotation + Schild (Rückstoß/Nachladen & Defensives Laden)',
    noteEn: 'Per-weapon ammo rotation + shield (Recoil/Reload & Guarding Reload)',
  },
  BOW: {
    ranged: true, needsLockOn: false, burstUptime: 0.65, chargeRatio: 0.88,
    timedChargeShare: 0.35, morphShare: 0, guardUptime: 0, aerialShare: 0,
    bluntShare: 0, gaugeBonus: 0, spShare: 0.14, evadeCounterRate: 0.42,
    elementFactor: 1.02, statusProcRate: 0.33,
    noteDe: 'Lade-Dash-Rotation (Pfeiltypen aus bowSpec, Fokus St. 3, Kritische Reichweite)',
    noteEn: 'Charge-dash rotation (arrow specs from bowSpec, Focus Lv.3, Critical Range)',
  },
};

export const DEFAULT_CUSTOM_CONDITIONS = {
  weakspotRate: 0.75,
  skillUptimeScale: 1.0,
  fightDurationSec: 75,
  remainingHpPct: 85,
  monsterRoars: true,
  partBreakTimeSec: 32,
  statusProcs: 1,
  groupHunt: false,
};

export function getWeaponAtGrade(weapon, targetGrade = 10) {
  const gKey = String(targetGrade);
  const snap = weapon.grades?.[gKey];
  if (snap) {
    return {
      grade: targetGrade,
      attack: snap.atk,
      elementAttack: snap.ele,
      critical: snap.crit,
      skills: snap.skills || [],
      available: true,
    };
  }
  const availKeys = Object.keys(weapon.grades || {}).map(Number).sort((a, b) => a - b);
  if (availKeys.length) {
    const low = weapon.grades[String(availKeys[0])];
    return {
      grade: availKeys[0],
      attack: low.atk,
      elementAttack: low.ele,
      critical: low.crit,
      skills: low.skills || [],
      available: weapon.minGrade <= targetGrade,
    };
  }
  return {
    grade: 10,
    attack: weapon.attack,
    elementAttack: weapon.elementAttack,
    critical: weapon.critical,
    skills: weapon.skills || [],
    available: weapon.minGrade <= targetGrade,
  };
}

export function getArmorAtGrade(armor, targetGrade = 8) {
  const gKey = String(targetGrade);
  const snap = armor.grades?.[gKey];
  if (snap) {
    return {
      grade: targetGrade,
      defense: snap.def,
      driftsmeltSlots: snap.slots,
      skills: snap.skills || [],
      available: true,
    };
  }
  const availKeys = Object.keys(armor.grades || {}).map(Number).sort((a, b) => a - b);
  if (availKeys.length) {
    const low = armor.grades[String(availKeys[0])];
    return {
      grade: availKeys[0],
      defense: low.def,
      driftsmeltSlots: low.slots,
      skills: low.skills || [],
      available: armor.minGrade <= targetGrade,
    };
  }
  return {
    grade: 8,
    defense: armor.maxDefense,
    driftsmeltSlots: armor.driftsmeltSlots,
    skills: armor.skills || [],
    available: armor.minGrade <= targetGrade,
  };
}

export function getSkillEffect(catalog, skillId, level) {
  if (!level || level <= 0) return null;
  const sk = catalog.skills?.[skillId];
  if (!sk?.effects?.length) return null;
  const idx = Math.min(level, sk.effects.length) - 1;
  return sk.effects[idx];
}

/**
 * Build an aggregated skill structure directly from a raw skill-level map.
 * Used both by full build evaluation and by mathematically admissible Branch-and-Bound upper bounds.
 */
export function buildSkillAggregateFromMap(catalog, rawTotals, meta = {}) {
  const isFast = Boolean(meta.fast);
  const levels = {};
  const list = isFast ? null : [];
  for (const [id, rawLvl] of Object.entries(rawTotals)) {
    if (!rawLvl || rawLvl <= 0) continue;
    const maxLvl = catalog.skills?.[id]?.maxLevel || 5;
    const capped = Math.min(rawLvl, maxLvl);
    levels[id] = capped;
    if (!isFast) list.push({ id, level: capped, rawLevel: rawLvl, maxLevel: maxLvl });
  }

  const inactiveSecrets = [];
  for (const [secId, req] of Object.entries(SECRET_PREREQS)) {
    if ((levels[secId] || 0) > 0 && (levels[req.base] || 0) < req.reqLevel) {
      inactiveSecrets.push({
        skillId: secId,
        level: levels[secId],
        requiresSkillId: req.base,
        requiredLevel: req.reqLevel,
        actualLevel: levels[req.base] || 0,
      });
    }
  }

  const blockedSkills = [];
  if (!meta.ignoreConflicts) {
    if ((levels.NERGIGANTE_GREED || 0) >= 1) {
      for (const spSk of ['FIGHTING_SPIRIT', 'SPECIAL_BOOST', 'SP_MOVE_BOOST_SECRET', 'SP_OVERDRIVE', 'PART_BREAK_SPECIAL_BOOST']) {
        if ((levels[spSk] || 0) > 0) {
          blockedSkills.push({
            skillId: spSk,
            blockedBy: 'NERGIGANTE_GREED',
            reasonDe: 'Deaktiviert durch Nergigante-Habsucht (Spezialleiste lädt nicht durch Angriffe)',
          });
        }
      }
    }
    if ((levels.DISABLE_PERFECT_EVADE || 0) >= 1) {
      for (const evSk of ['PERFECT_EVADE_ATTACK_BOOST', 'BURST_DODGER', 'EVASIVE_RELOAD', 'AUTO_JUST_DODGE', 'PERFECT_EVADE_SP_CHARGE']) {
        if ((levels[evSk] || 0) > 0) {
          blockedSkills.push({
            skillId: evSk,
            blockedBy: 'DISABLE_PERFECT_EVADE',
            reasonDe: 'Deaktiviert durch Waghalsig (Perfektes Ausweichen deaktiviert)',
          });
        }
      }
    }
  }

  if (!isFast) list.sort((a, b) => b.level - a.level || a.id.localeCompare(b.id));
  return {
    levels,
    list: list || [],
    totalDriftSlots: meta.totalDriftSlots ?? 0,
    appliedDriftsmelts: meta.appliedDriftsmelts ?? [],
    totalDefense: meta.totalDefense ?? 0,
    inactiveSecrets,
    blockedSkills,
  };
}

export function aggregateSkills(catalog, weaponSnap, armorSnaps, driftsmelts = []) {
  const rawTotals = {};
  const add = (id, lvl) => {
    rawTotals[id] = (rawTotals[id] || 0) + lvl;
  };

  for (const s of weaponSnap.skills || []) add(s.id, s.level);

  let totalDriftSlots = 0;
  let totalDefense = 0;
  for (const aSnap of armorSnaps) {
    totalDriftSlots += aSnap.driftsmeltSlots || 0;
    totalDefense += aSnap.defense || 0;
    for (const s of aSnap.skills || []) add(s.id, s.level);
  }

  const appliedDriftsmelts = driftsmelts.filter(Boolean).slice(0, totalDriftSlots);
  for (const skId of appliedDriftsmelts) add(skId, 1);

  return buildSkillAggregateFromMap(catalog, rawTotals, { totalDriftSlots, appliedDriftsmelts, totalDefense });
}

export function analyzeWeaponSpec(weapon) {
  const spec = weapon.spec || {};
  const info = {
    hhAttackMult: 0,
    hhAffinityBonus: 0,
    hhElementMult: 0,
    hhComfortBonus: 0,
    bowChargeFactor: 1.0,
    bowEarlyLv4: false,
    ammoShares: { normal: 0, slicing: 0, stickyCluster: 0, totalCap: 0 },
    saSwordRawBonus: 0,
    saSwordEleBonus: 0,
    saSwordStatusEle: 0,
  };

  if (weapon.category === 'HUNTING_HORN' && Array.isArray(spec.melodies)) {
    for (const m of spec.melodies) {
      if (m === 'ATTACK_BOOST') info.hhAttackMult = Math.max(info.hhAttackMult, 0.15);
      else if (m === 'ATTACK_BOOST_S') info.hhAttackMult = Math.max(info.hhAttackMult, 0.10);
      if (m === 'AFFINITY_BOOST') info.hhAffinityBonus = Math.max(info.hhAffinityBonus, 15);
      else if (m === 'AFFINITY_BOOST_S') info.hhAffinityBonus = Math.max(info.hhAffinityBonus, 10);
      if (m === 'ELEMENT_ATTACK_BOOST' || m === `ELEMENT_ATTACK_BOOST_${weapon.element}`) {
        info.hhElementMult = Math.max(info.hhElementMult, 0.15);
      } else if (m === 'ELEMENT_ATTACK_BOOST_S') {
        info.hhElementMult = Math.max(info.hhElementMult, 0.10);
      }
      if (m === 'EARPLUGS_L' || m === 'DIVINE_PROTECTION' || m === 'SUPER_ARMOR') info.hhComfortBonus += 8;
    }
  }

  if (weapon.category === 'BOW' && Array.isArray(spec.arrows) && spec.arrows.length >= 3) {
    const c3 = spec.arrows[2] || '';
    const c4 = spec.arrows[3] || c3;
    if (c3.endsWith('_04')) {
      info.bowEarlyLv4 = true;
      info.bowChargeFactor = 1.09;
    } else if (c4.endsWith('_04')) {
      info.bowChargeFactor = 1.02;
    } else {
      info.bowChargeFactor = 0.96;
    }
  }

  if ((weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') && Array.isArray(spec.ammo)) {
    let total = 0;
    let normal = 0;
    let slicing = 0;
    let stickyCluster = 0;
    for (const a of spec.ammo) {
      const c = a.cap || 1;
      total += c;
      if (a.type === 'NORMAL') normal += c;
      if (a.type === 'SLICING') slicing += c;
      if (a.type === 'STICKY' || a.type === 'CLUSTER' || a.type === 'WYVERN') stickyCluster += c;
    }
    if (total > 0) {
      info.ammoShares = {
        normal: normal / total,
        slicing: slicing / total,
        stickyCluster: stickyCluster / total,
        totalCap: total,
      };
    }
  }

  if (weapon.category === 'SWITCH_AXE' && spec.phialType) {
    if (spec.phialType === 'POWER') info.saSwordRawBonus = 0.15 * 0.55;
    else if (spec.phialType === 'POWER_ELEMENT') info.saSwordEleBonus = 0.25 * 0.55;
    else if (spec.swordElement) info.saSwordStatusEle = spec.swordElement;
  }

  return info;
}

function computeWithConditions(catalog, weapon, weaponSnap, agg, profile, specInfo, options, cond) {
  const L = agg.levels;
  const eff = (id) => getSkillEffect(catalog, id, L[id] || 0);
  const inactiveSet = new Set(agg.inactiveSecrets.map((x) => x.skillId));
  const blockedSet = new Set(agg.blockedSkills.map((x) => x.skillId));
  const activeLvl = (id) => (inactiveSet.has(id) || blockedSet.has(id) ? 0 : (L[id] || 0));

  const targetMonster = options.targetMonsterId ? catalog.monsters?.[options.targetMonsterId] : null;
  const styleAtk = weapon.styleCustomizable ? (Number(options.styleAttackBonus) || 0) : 0;
  const styleEle = weapon.styleCustomizable ? (Number(options.styleElementBonus) || 0) : 0;
  const styleAff = weapon.styleCustomizable ? (Number(options.styleAffinityBonus) || 0) : 0;

  const isElemWeapon = ELEMENT_TYPES.includes(weapon.element);
  const isStatusWeapon = STATUS_TYPES.includes(weapon.element);
  const elementMatchesTarget = !isElemWeapon || !targetMonster || (targetMonster.weakness || []).includes(weapon.element);

  const isMax = cond.kind === 'THEORETICAL_MAX';
  const upScale = cond.skillUptimeScale ?? 1.0;
  const fightSec = Math.max(15, Math.min(75, cond.fightDurationSec ?? 75));
  const hpPct = Math.max(1, Math.min(100, cond.remainingHpPct ?? 85));
  const hasLockOn = (L.LOCK_ON || 0) >= 1;
  const weakspotUptime = cond.weakspotRate;

  const isFast = Boolean(options._fast);
  const contributions = isFast ? null : [];
  const pushBonus = isFast
    ? () => {}
    : (skillId, label, amount, uptime, stage) => {
        if (!amount) return;
        contributions.push({
          skillId,
          level: L[skillId] || 0,
          label,
          amount: Math.round(amount * 100) / 100,
          uptime: Math.round(uptime * 1000) / 1000,
          stage,
        });
      };

  // ==================== STAGE A & B: PHYSICAL ATTACK (Steps ① -> ② -> ③) ====================
  const baseRaw = weaponSnap.attack + styleAtk;
  let mult1 = 0;
  let flatRaw = 0;
  let efficacyMult = 1.0;

  // Step ①: % Base Weapon Attack
  if (specInfo.hhAttackMult > 0) {
    const up = isMax ? 1.0 : 0.80 * upScale;
    mult1 += specInfo.hhAttackMult * up;
    pushBonus('MELODY_ATTACK', `Jagdhorn-Melodie +${Math.round(specInfo.hhAttackMult * 100)}% Roh`, specInfo.hhAttackMult * up * 100, up, 'rawMult1');
  }
  if (specInfo.saSwordRawBonus > 0) {
    mult1 += specInfo.saSwordRawBonus;
    pushBonus('PHIAL_POWER', `Kraft-Phiole +${Math.round(specInfo.saSwordRawBonus * 100)}% Roh`, specInfo.saSwordRawBonus * 100, 0.55, 'rawMult1');
  }

  if (activeLvl('BURST')) {
    const pct = (eff('BURST')[2] || 0) / 100;
    const secPct = activeLvl('BURST_SECRET') ? (eff('BURST_SECRET')[0] || 0) / 100 : 0;
    const up = isMax ? 1.0 : Math.min(1, profile.burstUptime * upScale);
    mult1 += (pct + secPct) * up;
    pushBonus('BURST', `+${Math.round((pct + secPct) * 100)}% Basis-Roh`, (pct + secPct) * up * 100, up, 'rawMult1');
  }

  if (activeLvl('OFFENSIVE_GUARD') && profile.guardUptime > 0) {
    const pct = (eff('OFFENSIVE_GUARD')[0] || 0) / 100;
    const up = isMax ? 1.0 : Math.min(1, profile.guardUptime * upScale);
    mult1 += pct * up;
    pushBonus('OFFENSIVE_GUARD', `+${Math.round(pct * 100)}% Basis-Roh (Block)`, pct * up * 100, up, 'rawMult1');
  }

  if (activeLvl('HEROICS') && hpPct <= 29) {
    const pct = (eff('HEROICS')[0] || 0) / 100;
    mult1 += pct;
    pushBonus('HEROICS', `+${Math.round(pct * 100)}% Basis-Roh (≤29% LP)`, pct * 100, 1.0, 'rawMult1');
  }

  if (activeLvl('RESENTMENT')) {
    const pct = (eff('RESENTMENT')[1] || 0) / 100;
    const up = isMax ? (hpPct < 100 ? 1.0 : 0) : Math.min(1, 0.18 * upScale);
    if (up > 0) {
      mult1 += pct * up;
      pushBonus('RESENTMENT', `+${Math.round(pct * 100)}% Basis-Roh (nach Treffer)`, pct * up * 100, up, 'rawMult1');
    }
  }

  if (activeLvl('BUILDUP_BOOST') && isStatusWeapon) {
    const pct = (eff('BUILDUP_BOOST')[0] || 0) / 100;
    const ssaBonus = activeLvl('ABNORMAL_STATUS_ENHANCEMENT') ? (eff('ABNORMAL_STATUS_ENHANCEMENT')[0] || 0) / 100 : 0;
    const procChance = isMax ? Math.min(1.0, 0.33 + ssaBonus * 0.67) : Math.min(0.95, profile.statusProcRate + ssaBonus * 0.45);
    mult1 += pct * procChance;
    pushBonus('BUILDUP_BOOST', `+${Math.round(pct * 100)}% Basis-Roh (Status-Hit)`, pct * procChance * 100, procChance, 'rawMult1');
  }

  if (activeLvl('HEAD_ON_FIGHT')) {
    const pct = (eff('HEAD_ON_FIGHT')[0] || 0) / 100;
    const up = isMax ? 1.0 : Math.min(1, 0.35 * upScale);
    mult1 += pct * up;
    pushBonus('HEAD_ON_FIGHT', `+${Math.round(pct * 100)}% Basis-Roh`, pct * up * 100, up, 'rawMult1');
  }

  if (activeLvl('MOVE_FORWARD_STRENGTHEN')) {
    const pct = (eff('MOVE_FORWARD_STRENGTHEN')[0] || 0) / 100;
    const up = isMax ? 1.0 : Math.min(1, 0.42 * upScale);
    mult1 += pct * up;
    pushBonus('MOVE_FORWARD_STRENGTHEN', `+${Math.round(pct * 100)}% Basis-Roh`, pct * up * 100, up, 'rawMult1');
  }

  // Step ②: Flat Attack Up (applied strictly BEFORE Step ③ Powerhouse & floor!)
  if (activeLvl('ATTACK_BOOST')) {
    const v = eff('ATTACK_BOOST')[0];
    flatRaw += v;
    pushBonus('ATTACK_BOOST', `+${v} Roh`, v, 1.0, 'flatRaw');
  }
  if (activeLvl('ATTACK_BOOST_SECRET')) {
    const v = eff('ATTACK_BOOST_SECRET')[0];
    flatRaw += v;
    pushBonus('ATTACK_BOOST_SECRET', `+${v} Roh (Erw.)`, v, 1.0, 'flatRaw');
  }

  // FIXED in v4: ENHANCEMENT_NORMAL_AMMO now placed in Step ② BEFORE effectiveRaw floor!
  if ((weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') && activeLvl('ENHANCEMENT_NORMAL_AMMO') && specInfo.ammoShares.normal > 0) {
    const add = eff('ENHANCEMENT_NORMAL_AMMO')[0] || 0;
    const effAdd = add * specInfo.ammoShares.normal;
    flatRaw += effAdd;
    pushBonus('ENHANCEMENT_NORMAL_AMMO', `+${Math.round(add)} Normal-Munition (${Math.round(specInfo.ammoShares.normal * 100)}% Anteil)`, effAdd, specInfo.ammoShares.normal, 'flatRaw');
  }

  if (activeLvl('MULTI_ATTACK_BOOST') && cond.groupHunt) {
    const v = eff('MULTI_ATTACK_BOOST')[0] || 0;
    flatRaw += v;
    pushBonus('MULTI_ATTACK_BOOST', `+${v} Roh (Gruppenjagd)`, v, 1.0, 'flatRaw');
  }

  let rawPowerAffPenalty = 0;
  if (activeLvl('ATTACK_UP_CRITICAL_DOWN')) {
    const e = eff('ATTACK_UP_CRITICAL_DOWN');
    flatRaw += e[0];
    rawPowerAffPenalty = -(e[2] || 0);
    pushBonus('ATTACK_UP_CRITICAL_DOWN', `+${e[0]} Roh / ${rawPowerAffPenalty}% Aff.`, e[0], 1.0, 'flatRaw');
  }

  if (activeLvl('BRAVERY') && cond.monsterRoars) {
    const v = eff('BRAVERY')[0];
    const up = isMax ? 1.0 : Math.max(0, (fightSec - 18) / fightSec) * upScale;
    flatRaw += v * up;
    pushBonus('BRAVERY', `+${v} Roh (nach Gebrüll)`, v * up, up, 'flatRaw');
  }

  if (activeLvl('PEAK_PERFORMANCE')) {
    const up = isMax ? (hpPct >= 100 ? 1.0 : 0) : (hpPct >= 100 ? 0.65 * upScale : 0);
    if (up > 0) {
      const v = eff('PEAK_PERFORMANCE')[0];
      flatRaw += v * up;
      pushBonus('PEAK_PERFORMANCE', `+${v} Roh (100% LP)`, v * up, up, 'flatRaw');
    }
  }

  if (activeLvl('RISING_TIDE')) {
    const v = eff('RISING_TIDE')[0];
    const avgFactor = fightSec <= 25 ? 0.25 : fightSec <= 50 ? 0.55 : 0.72;
    const up = isMax ? 1.0 : avgFactor;
    flatRaw += v * up;
    pushBonus('RISING_TIDE', `+${v} Roh (Zeit-Skalierung)`, v * up, up, 'flatRaw');
  }

  if (activeLvl('HELLFIRE_CLOAK')) {
    const v = eff('HELLFIRE_CLOAK')[0] || 0;
    if (v > 0) {
      const up = isMax ? 1.0 : 0.50 * upScale;
      flatRaw += v * up;
      pushBonus('HELLFIRE_CLOAK', `+${v} Roh (Höllenfeuer)`, v * up, up, 'flatRaw');
    }
  }

  if (activeLvl('PARALYTIC_SURGE') && weapon.element === 'PARALYSIS') {
    const v = eff('PARALYTIC_SURGE')[0] || 0;
    const up = isMax ? 1.0 : Math.min(1, 0.50 * upScale);
    flatRaw += v * up;
    pushBonus('PARALYTIC_SURGE', `+${v} Roh (Lähmung)`, v * up, up, 'flatRaw');
  }

  // Step ③: Attack Efficacy (Powerhouse)
  if (activeLvl('POWERHOUSE')) {
    const pct = (eff('POWERHOUSE')[0] || 0) / 100;
    const up = isMax ? 1.0 : Math.min(1, 0.72 * upScale);
    efficacyMult += pct * up;
    pushBonus('POWERHOUSE', `×${(1 + pct).toFixed(2)} Angriffseffizienz`, pct * up * 100, up, 'rawEfficacy');
  }

  const effectiveRaw = Math.floor((baseRaw * (1 + mult1) + flatRaw) * efficacyMult);

  // ==================== STAGE C: ELEMENTAL ATTACK (Step ④) ====================
  const baseEle = isElemWeapon && elementMatchesTarget ? (weaponSnap.elementAttack + styleEle) : 0;
  let elePct = 0;
  let flatEle = 0;

  if (baseEle > 0) {
    if (specInfo.hhElementMult > 0) {
      const up = isMax ? 1.0 : 0.80 * upScale;
      elePct += specInfo.hhElementMult * up;
      pushBonus('MELODY_ELE', `Jagdhorn-Melodie +${Math.round(specInfo.hhElementMult * 100)}% Ele`, specInfo.hhElementMult * up * 100, up, 'elePct');
    }
    if (specInfo.saSwordEleBonus > 0) {
      elePct += specInfo.saSwordEleBonus;
      pushBonus('PHIAL_ELEMENT', `Element-Phiole +${Math.round(specInfo.saSwordEleBonus * 100)}% Ele`, specInfo.saSwordEleBonus * 100, 0.55, 'elePct');
    }

    const atkSk = ELEMENT_TO_ATTACK_SKILL[weapon.element];
    if (atkSk && activeLvl(atkSk)) {
      const v = eff(atkSk)[0];
      flatEle += v;
      pushBonus(atkSk, `+${v} Element`, v, 1.0, 'flatEle');
    }
    const secSk = ELEMENT_TO_SECRET_SKILL[weapon.element];
    if (secSk && activeLvl(secSk)) {
      const v = eff(secSk)[1] || eff(secSk)[0] || 0;
      flatEle += v;
      pushBonus(secSk, `+${v} Element (Erw.)`, v, 1.0, 'flatEle');
    }

    const vitalSk = ELEMENT_TO_VITAL_SKILL[weapon.element];
    if (vitalSk && activeLvl(vitalSk)) {
      const perHp = eff(vitalSk)[1] || 0;
      const maxHp = 100 + (activeLvl('HEALTH_BOOST') ? (eff('HEALTH_BOOST')[0] || 0) : 0);
      const currentHp = Math.round(maxHp * (hpPct / 100));
      const v = perHp * currentHp;
      flatEle += v;
      pushBonus(vitalSk, `+${v} Element (${currentHp}/${maxHp} LP)`, v, hpPct / 100, 'flatEle');
    }

    for (const eldSk of ELEMENT_TO_ELDER_SKILLS[weapon.element] || []) {
      if (activeLvl(eldSk)) {
        const pct = (eff(eldSk)[0] || 0) / 100;
        elePct += pct;
        pushBonus(eldSk, `+${Math.round(pct * 100)}% Element`, pct * 100, 1.0, 'elePct');
      }
    }

    if (activeLvl('CHARGE_MASTER') && profile.chargeRatio > 0) {
      const pct = (eff('CHARGE_MASTER')[0] || 0) / 100;
      const up = isMax ? Math.min(1.0, profile.chargeRatio + 0.12) : profile.chargeRatio;
      elePct += pct * up;
      pushBonus('CHARGE_MASTER', `+${Math.round(pct * 100)}% Lade-Element`, pct * up * 100, up, 'elePct');
    }
  }

  const effectiveElement = baseEle > 0 ? Math.floor(baseEle * (1 + elePct) + flatEle) : 0;

  // ==================== STAGE E: AFFINITY & CRITICAL MATH (Step ⑩) ====================
  let cfAffPenalty = 0;
  if (activeLvl('BRUTAL_STRIKE')) cfAffPenalty = -(eff('BRUTAL_STRIKE')[0] || 0);

  let affinity = weaponSnap.critical + styleAff + rawPowerAffPenalty + cfAffPenalty;

  if (specInfo.hhAffinityBonus > 0) {
    const up = isMax ? 1.0 : 0.80 * upScale;
    affinity += specInfo.hhAffinityBonus * up;
    pushBonus('MELODY_AFF', `Jagdhorn-Melodie +${specInfo.hhAffinityBonus}% Aff.`, specInfo.hhAffinityBonus * up, up, 'affinity');
  }
  if (activeLvl('CRITICAL_EYE')) {
    const a = eff('CRITICAL_EYE')[0];
    affinity += a;
    pushBonus('CRITICAL_EYE', `+${a}% Aff.`, a, 1.0, 'affinity');
  }
  if (activeLvl('WEAKNESS_EXPLOIT')) {
    const a = eff('WEAKNESS_EXPLOIT')[0];
    affinity += a * weakspotUptime;
    pushBonus('WEAKNESS_EXPLOIT', `+${a}% Schwachst.-Aff.`, a * weakspotUptime, weakspotUptime, 'affinity');
  }
  if (activeLvl('LATENT_POWER')) {
    const a = eff('LATENT_POWER')[0];
    const hasSecret = activeLvl('LATENT_POWER_SECRET') > 0;
    const triggerSec = hasSecret ? 25 : 38;
    const up = isMax ? 1.0 : Math.max(0, (fightSec - triggerSec) / fightSec) * upScale;
    affinity += a * up;
    pushBonus('LATENT_POWER', `+${a}% Aff. (Latent)`, a * up, up, 'affinity');
  }
  if (activeLvl('POWERHOUSE_CRITICAL') && activeLvl('POWERHOUSE')) {
    const a = eff('POWERHOUSE_CRITICAL')[0] || 8;
    affinity += a;
    pushBonus('POWERHOUSE_CRITICAL', `+${a}% Aff.`, a, 1.0, 'affinity');
  }
  if (activeLvl('BLOODBLIGHT_CLOAK')) {
    const a = eff('BLOODBLIGHT_CLOAK')[3] || 0;
    if (a > 0) {
      const up = isMax ? 1.0 : 0.65 * upScale;
      affinity += a * up;
      pushBonus('BLOODBLIGHT_CLOAK', `+${a}% Aff. (Blut-Umhang)`, a * up, up, 'affinity');
    }
  }

  // Optional Upper-Bound Override / Admissible Positive-Affinity Cap
  if (cond._overrideAffinity === undefined && cond._maxAffinityCap !== undefined && !activeLvl('BRUTAL_STRIKE')) {
    affinity = Math.min(affinity, cond._maxAffinityCap);
  }
  const clampedAffinity = cond._overrideAffinity !== undefined
    ? Math.max(-100, Math.min(100, cond._overrideAffinity))
    : Math.max(-100, Math.min(100, affinity));

  let rawCritMultiplier = 1.0;
  let eleCritBonusDamage = 0;

  if (clampedAffinity > 0) {
    const pCrit = clampedAffinity / 100;
    const critMultRaw = activeLvl('CRITICAL_BOOST') ? (eff('CRITICAL_BOOST')[1] / 100) : 1.25;
    rawCritMultiplier = 1 + pCrit * (critMultRaw - 1);
    if (activeLvl('CRITICAL_BOOST')) {
      pushBonus('CRITICAL_BOOST', `Crit ×${critMultRaw.toFixed(2)}`, (critMultRaw - 1.25) * 100, pCrit, 'crit');
    }
    if (activeLvl('CRITICAL_ELEMENT') && baseEle > 0) {
      const cePct = (eff('CRITICAL_ELEMENT')[0] || 0) / 100;
      eleCritBonusDamage = Math.round(pCrit * baseEle * cePct);
      pushBonus('CRITICAL_ELEMENT', `+${Math.round(cePct * 100)}% Basis-Element bei Crit`, eleCritBonusDamage, pCrit, 'critEle');
    }
  } else if (clampedAffinity < 0) {
    const pNeg = Math.abs(clampedAffinity) / 100;
    if (activeLvl('BRUTAL_STRIKE')) {
      const e = eff('BRUTAL_STRIKE');
      const procChance = (e[1] || 30) / 100;
      const superMult = (e[3] || 150) / 100;
      const avgNegMult = (1 - procChance) * 0.75 + procChance * superMult;
      rawCritMultiplier = (1 - pNeg) * 1.0 + pNeg * avgNegMult;
      pushBonus('BRUTAL_STRIKE', `${cfAffPenalty}% Aff. · ${Math.round(procChance * 100)}% ×${superMult.toFixed(2)} Roh`, (rawCritMultiplier - (1 - pNeg * 0.25)) * 100, pNeg, 'crit');
    } else {
      rawCritMultiplier = 1 - pNeg * 0.25;
    }
  }

  // ==================== STAGE F: GLOBAL DAMAGE MULTIPLIERS (Step ⑧) ====================
  let globalMult = 1.0;
  const hasSelfAffliction = activeLvl('BUBBLY_DANCE') >= 3 || activeLvl('BLOODBLIGHT_CLOAK') >= 1 || activeLvl('HELLFIRE_CLOAK') >= 1;

  if (activeLvl('RESUSCITATE') && hasSelfAffliction) {
    const pct = (eff('RESUSCITATE')[0] || 0) / 100;
    const up = isMax ? 1.0 : Math.min(1, 0.85 * upScale);
    globalMult += pct * up;
    pushBonus('RESUSCITATE', `+${Math.round(pct * 100)}% Schaden (Status aktiv)`, pct * up * 100, up, 'global');
  }

  if (activeLvl('COALESCENCE') && hasSelfAffliction) {
    const pct = (eff('COALESCENCE')[0] || 0) / 100;
    const up = isMax ? 0.60 : Math.min(1, 0.30 * upScale);
    globalMult += pct * up;
    pushBonus('COALESCENCE', `+${Math.round(pct * 100)}% nach Status-Ende`, pct * up * 100, up, 'global');
  }

  if (activeLvl('BREAK_ATTACK_BOOST')) {
    const pct = (eff('BREAK_ATTACK_BOOST')[0] || 0) / 100;
    const pbSec = Math.min(fightSec, cond.partBreakTimeSec ?? 32);
    const up = isMax ? 1.0 : Math.max(0, (fightSec - pbSec) / fightSec) * upScale;
    globalMult += pct * up;
    pushBonus('BREAK_ATTACK_BOOST', `+${Math.round(pct * 100)}% nach Teilebruch`, pct * up * 100, up, 'global');
  }

  if (activeLvl('FIGHTING_SPIRIT')) {
    const pct = (eff('FIGHTING_SPIRIT')[0] || 0) / 100;
    const up = isMax ? 1.0 : Math.min(1, (20 / fightSec) * 1.35 * upScale);
    globalMult += pct * up;
    pushBonus('FIGHTING_SPIRIT', `+${Math.round(pct * 100)}% (Spezial voll)`, pct * up * 100, up, 'global');
  }

  if (activeLvl('NERGIGANTE_GREED')) {
    const pct = (eff('NERGIGANTE_GREED')[0] || 0) / 100;
    globalMult += pct;
    pushBonus('NERGIGANTE_GREED', `+${Math.round(pct * 100)}% (kein SP-Aufbau)`, pct * 100, 1.0, 'global');
  }

  if (activeLvl('DISABLE_PERFECT_EVADE')) {
    const pct = (eff('DISABLE_PERFECT_EVADE')[0] || 0) / 100;
    globalMult += pct;
    pushBonus('DISABLE_PERFECT_EVADE', `+${Math.round(pct * 100)}% (kein Perf.-Ausw.)`, pct * 100, 1.0, 'global');
  }

  if (activeLvl('AMATSU_STORM_EDGE')) {
    const pct = (eff('AMATSU_STORM_EDGE')[0] || 20) / 100;
    const up = isMax ? 1.0 : Math.min(1, 0.70 * upScale);
    globalMult += pct * up;
    pushBonus('AMATSU_STORM_EDGE', `+${Math.round(pct * 100)}% Amatsu-Sturmklinge`, pct * up * 100, up, 'global');
  }

  if (activeLvl('SNEAK_ATTACK')) {
    const pct = (eff('SNEAK_ATTACK')[0] || 0) / 100;
    const up = isMax ? 1.0 : Math.min(1, 0.30 * upScale);
    globalMult += pct * up;
    pushBonus('SNEAK_ATTACK', `+${Math.round(pct * 100)}% von hinten`, pct * up * 100, up, 'global');
  }

  if (activeLvl('PERFECT_EVADE_ATTACK_BOOST')) {
    const pct = (eff('PERFECT_EVADE_ATTACK_BOOST')[0] || 0) / 100;
    const up = isMax ? 0.50 : Math.min(1, profile.evadeCounterRate * 0.40 * upScale);
    globalMult += pct * up;
    pushBonus('PERFECT_EVADE_ATTACK_BOOST', `+${Math.round(pct * 100)}% nach Perf.-Ausw.`, pct * up * 100, up, 'global');
  }

  if (activeLvl('BURST_DODGER')) {
    const pct = (eff('BURST_DODGER')[0] || 0) / 100;
    const up = isMax ? 1.0 : Math.min(1, profile.evadeCounterRate * upScale);
    globalMult += pct * up;
    pushBonus('BURST_DODGER', `+${Math.round(pct * 100)}% Offensiver Ausw.`, pct * up * 100, up, 'global');
  }

  if (activeLvl('SP_UNDERCURRENT')) {
    const pct = (eff('SP_UNDERCURRENT')[0] || 0) / 100;
    const up = isMax ? 1.0 : Math.min(1, 0.62 * upScale);
    globalMult += pct * up;
    pushBonus('SP_UNDERCURRENT', `+${Math.round(pct * 100)}% Meditation`, pct * up * 100, up, 'global');
  }

  if (activeLvl('POWER_BURST')) {
    const pct = (eff('POWER_BURST')[0] || 0) / 100;
    const up = isMax ? 0.80 : Math.min(1, 0.35 * upScale);
    globalMult += pct * up;
    pushBonus('POWER_BURST', `+${Math.round(pct * 100)}% Kombo-Meister`, pct * up * 100, up, 'global');
  }

  if (activeLvl('JUST_CHARGE') && profile.timedChargeShare > 0) {
    const pct = (eff('JUST_CHARGE')[0] || 0) / 100;
    const up = isMax ? profile.timedChargeShare : profile.timedChargeShare * 0.55 * upScale;
    globalMult += pct * up;
    pushBonus('JUST_CHARGE', `+${Math.round(pct * 100)}% Augenblicks-Aufladung`, pct * up * 100, up, 'global');
  }

  if (activeLvl('BLOODBLIGHT_CLOAK')) {
    const pct = (eff('BLOODBLIGHT_CLOAK')[0] || 0) / 100;
    if (pct > 0) {
      const up = isMax ? 1.0 : Math.min(1, 0.65 * upScale);
      globalMult += pct * up;
      pushBonus('BLOODBLIGHT_CLOAK', `+${Math.round(pct * 100)}% Blut-Umhang`, pct * up * 100, up, 'global');
    }
  }

  if (activeLvl('SPECIAL_BOOST')) {
    const pct = (eff('SPECIAL_BOOST')[0] || 0) / 100 + (activeLvl('SP_MOVE_BOOST_SECRET') ? (eff('SP_MOVE_BOOST_SECRET')[0] || 0) / 100 : 0);
    globalMult += pct * profile.spShare;
    pushBonus('SPECIAL_BOOST', `+${Math.round(pct * 100)}% Spezial`, pct * profile.spShare * 100, profile.spShare, 'global');
  }

  if (activeLvl('CRITICAL_RANGE_BOOST') && profile.ranged) {
    const pct = (eff('CRITICAL_RANGE_BOOST')[0] || 0) / 100;
    const up = isMax ? 1.0 : Math.min(1, 0.78 * upScale);
    globalMult += pct * up;
    pushBonus('CRITICAL_RANGE_BOOST', `+${Math.round(pct * 100)}% Krit.-Reichweite`, pct * up * 100, up, 'global');
  }

  if (activeLvl('MORPH_BOOST') && profile.morphShare > 0) {
    const pct = (eff('MORPH_BOOST')[1] || 0) / 100;
    const up = isMax ? 1.0 : Math.min(1, 0.75 * upScale);
    globalMult += pct * up;
    pushBonus('MORPH_BOOST', `+${Math.round(pct * 100)}% Morph-Boost`, pct * up * 100, up, 'global');
  }

  if (activeLvl('MORPH_ATTACK_BOOST') && profile.morphShare > 0) {
    const pct = (eff('MORPH_ATTACK_BOOST')[0] || 0) / 100;
    globalMult += pct * profile.morphShare;
    pushBonus('MORPH_ATTACK_BOOST', `+${Math.round(pct * 100)}% Morph-Angriffe`, pct * profile.morphShare * 100, profile.morphShare, 'global');
  }

  if (activeLvl('AIRBORNE') && profile.aerialShare > 0) {
    const pct = (eff('AIRBORNE')[0] || 0) / 100;
    globalMult += pct * profile.aerialShare;
    pushBonus('AIRBORNE', `+${Math.round(pct * 100)}% Luftangriffe`, pct * profile.aerialShare * 100, profile.aerialShare, 'global');
  }

  if (activeLvl('CHARGE_UP') && profile.bluntShare > 0) {
    const pct = (eff('CHARGE_UP')[0] || 0) / 100;
    const up = isMax ? profile.bluntShare : profile.bluntShare * 0.48 * upScale;
    globalMult += pct * up;
    pushBonus('CHARGE_UP', `+${Math.round(pct * 100)}% Stumpfe Gewalt`, pct * up * 100, up, 'global');
  }

  if (activeLvl('LOCK_ON_ENHANCEMENT') && hasLockOn) {
    const pct = 0.08 * weakspotUptime;
    globalMult += pct;
    pushBonus('LOCK_ON_ENHANCEMENT', '+8% Fixieren-Schwachstelle', pct * 100, weakspotUptime, 'global');
  }

  const exploitSk = isStatusWeapon ? STATUS_TO_EXPLOIT_SKILL[weapon.element] : null;
  if (exploitSk && activeLvl(exploitSk) && (cond.statusProcs ?? 1) > 0) {
    const pct = (eff(exploitSk)[0] || 0) / 100;
    const procScale = Math.min(1.5, (cond.statusProcs ?? 1));
    const baseUp = weapon.element === 'POISON' ? (isMax ? 0.68 : 0.38)
      : weapon.element === 'PARALYSIS' ? (isMax ? 0.30 : 0.16)
      : weapon.element === 'BLAST' ? (isMax ? 0.25 : 0.14)
      : (isMax ? 0.22 : 0.10);
    const up = Math.min(1.0, baseUp * procScale);
    globalMult += pct * up;
    pushBonus(exploitSk, `+${Math.round(pct * 100)}% Status-Vorteil`, pct * up * 100, up, 'global');
  }

  // ==================== STAGE G: WEAPON-SPECIFIC MECHANICS & TEMPO ====================
  let tempoMult = 1.0;
  const warnings = [];

  if (weapon.category === 'BOW') tempoMult *= specInfo.bowChargeFactor;

  if (activeLvl('POWER_PROLONGER') && profile.gaugeBonus > 0) {
    const lvl = activeLvl('POWER_PROLONGER');
    const gain = profile.gaugeBonus * (lvl / 3);
    tempoMult *= (1 + gain);
    pushBonus('POWER_PROLONGER', `+${Math.round(gain * 100)}% Gauge-Uptime`, gain * 100, 1.0, 'tempo');
  }

  let effectiveChargeRatio = profile.chargeRatio;
  if (weapon.category === 'GUNLANCE') {
    const glSpec = GUNLANCE_SHELL_SPECS[weapon.spec?.shellingType || 'NORMAL'] || GUNLANCE_SHELL_SPECS.NORMAL;
    effectiveChargeRatio = glSpec.chargeRatio;
  }
  if (activeLvl('FOCUS') && effectiveChargeRatio > 0) {
    const red = (eff('FOCUS')[0] || 0) / 100;
    const speedGain = (1 / (1 - red * effectiveChargeRatio)) - 1;
    const gain = Math.min(0.32, speedGain * 0.78);
    tempoMult *= (1 + gain);
    pushBonus('FOCUS', `-${Math.round(red * 100)}% Ladezeit`, gain * 100, effectiveChargeRatio, 'tempo');
  }

  if (weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') {
    const reqRec = weapon.spec?.reqRecoil ?? 2;
    const reqRel = weapon.spec?.reqReload ?? 2;
    const haveRec = activeLvl('RECOIL_DOWN');
    const haveRel = activeLvl('RELOAD_SPEED');
    const missRec = Math.max(0, reqRec - haveRec);
    const missRel = Math.max(0, reqRel - haveRel);

    if (missRec > 0) {
      tempoMult *= Math.pow(0.89, missRec);
      warnings.push(`Rückstoßdämpfer St. ${haveRec}/${reqRec} (unter Munitionsbedarf)`);
    }
    if (missRel > 0) {
      const evOffset = activeLvl('EVASIVE_RELOAD') ? Math.min(missRel, activeLvl('EVASIVE_RELOAD') * 0.45) : 0;
      tempoMult *= Math.pow(0.90, Math.max(0, missRel - evOffset));
      if (missRel - evOffset > 0.4) {
        warnings.push(`Nachladetempo St. ${haveRel}/${reqRel} (unter Munitionsbedarf)`);
      }
    }
    if (activeLvl('SPARE_SHOT')) {
      const pct = (eff('SPARE_SHOT')[0] || 0) / 100;
      tempoMult *= (1 + pct * 0.35);
      pushBonus('SPARE_SHOT', `${Math.round(pct * 100)}% Extraschuss`, pct * 35, 1.0, 'tempo');
    }
    if (activeLvl('ENDING_SHOT')) {
      const pct = (eff('ENDING_SHOT')[0] || 0) / 100;
      const share = Math.min(0.35, 1 / Math.max(3, specInfo.ammoShares.totalCap / Math.max(1, (weapon.spec?.ammo || []).length)));
      globalMult += pct * share;
      pushBonus('ENDING_SHOT', `+${Math.round(pct * 100)}% Letzter Schuss`, pct * share * 100, share, 'global');
    }
    if (activeLvl('ENHANCEMENT_SLICING_AMMO') && specInfo.ammoShares.slicing > 0) {
      const pct = (eff('ENHANCEMENT_SLICING_AMMO')[0] || 0) / 100;
      globalMult += pct * specInfo.ammoShares.slicing;
      pushBonus('ENHANCEMENT_SLICING_AMMO', `+${Math.round(pct * 100)}% Schnittmunition`, pct * specInfo.ammoShares.slicing * 100, specInfo.ammoShares.slicing, 'global');
    }
  }

  const artPct = activeLvl('ARTILLERY') ? (eff('ARTILLERY')[0] || 0) / 100 : 0;
  const artSecPct = activeLvl('ARTILLERY_SECRET') ? (eff('ARTILLERY_SECRET')[0] || 0) / 100 : 0;
  const totalArtBonus = artPct + artSecPct;

  const hitzoneFactor = isMax ? 1.0 : (0.78 + 0.22 * weakspotUptime);
  let rawFinal = effectiveRaw * rawCritMultiplier * globalMult * tempoMult * hitzoneFactor;
  let eleFinal = (effectiveElement + eleCritBonusDamage) * profile.elementFactor * globalMult * tempoMult * hitzoneFactor;

  if (weapon.category === 'GUNLANCE') {
    const glType = weapon.spec?.shellingType || 'NORMAL';
    const glSpec = GUNLANCE_SHELL_SPECS[glType] || GUNLANCE_SHELL_SPECS.NORMAL;
    const gradeBase = GUNLANCE_SHELL_BASE[weaponSnap.grade] || GUNLANCE_SHELL_BASE[10];
    const shellPerCycle = gradeBase * (glSpec.mv / 100) * glSpec.chargedMult * (1 + totalArtBonus) * ((activeLvl('ARTILLERY') >= 3) ? 1.08 : 1.0);
    const shellDpsPart = shellPerCycle * 2.2 * globalMult * tempoMult;
    rawFinal = (1 - glSpec.shellShare) * rawFinal + glSpec.shellShare * shellDpsPart;
    eleFinal = (1 - glSpec.shellShare) * eleFinal;
    if (totalArtBonus > 0) {
      pushBonus('ARTILLERY', `+${Math.round(totalArtBonus * 100)}% feste Schüsse (G${weaponSnap.grade} Basis ${gradeBase}, ${glSpec.labelDe})`, totalArtBonus * glSpec.shellShare * 100, glSpec.shellShare, 'shelling');
    }
  } else if (weapon.category === 'CHARGE_BLADE') {
    const pt = weapon.spec?.phialType || 'IMPACT';
    if (pt === 'IMPACT') {
      const phialShare = 0.30;
      const phialPart = effectiveRaw * (1 + totalArtBonus) * globalMult * tempoMult;
      rawFinal = (1 - phialShare) * rawFinal + phialShare * phialPart;
      if (totalArtBonus > 0) {
        pushBonus('ARTILLERY', `+${Math.round(totalArtBonus * 100)}% Schlag-Phiolen (ignoriert HZV)`, totalArtBonus * phialShare * 100, phialShare, 'phial');
      }
    } else if (pt.startsWith('ELEMENT') && totalArtBonus > 0) {
      warnings.push('Artillerie wirkt NICHT auf Element-Phiolen (nur Schlag-Phiolen)');
    }
  } else if ((weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') && totalArtBonus > 0) {
    if (specInfo.ammoShares.stickyCluster > 0) {
      const share = specInfo.ammoShares.stickyCluster;
      rawFinal *= (1 + totalArtBonus * share);
      pushBonus('ARTILLERY', `+${Math.round(totalArtBonus * 100)}% Haft-/Cluster-Munition`, totalArtBonus * share * 100, share, 'ammo');
    } else {
      warnings.push('Artillerie wirkt nur auf Haft-/Cluster-/Wyvern-Munition (bei dieser Waffe nicht vorhanden)');
    }
  }

  if (!isMax && profile.needsLockOn && !hasLockOn) {
    warnings.push('Kein Fixieren (Lock-On) – geringere Schwachstellen-Trefferquote im Nahkampf');
  }
  if (isElemWeapon && !elementMatchesTarget) {
    warnings.push(`Zielmonster ist nicht anfällig gegen ${weapon.element} (Elementschaden = 0)`);
  }
  if (activeLvl('RESUSCITATE') && !hasSelfAffliction) {
    warnings.push('Wiederbelebung inaktiv: kein Selbst-Status (Blasentanz St. 3 / Blut-Umhang / Höllenfeuer)');
  }
  for (const bl of agg.blockedSkills) warnings.push(`${bl.skillId}: ${bl.reasonDe}`);

  const rawDamage = Math.ceil(rawFinal);
  const elementDamage = Math.ceil(eleFinal);
  const totalDamage = rawDamage + elementDamage;

  return {
    mode: cond.kind,
    totalDamage,
    rawDamage,
    elementDamage,
    effectiveRaw,
    effectiveElement,
    affinity: Math.round(clampedAffinity * 10) / 10,
    rawCritMultiplier: Math.round(rawCritMultiplier * 1000) / 1000,
    eleCritBonusDamage,
    globalMultiplier: Math.round(globalMult * 1000) / 1000,
    tempoMultiplier: Math.round(tempoMult * 1000) / 1000,
    hitzoneFactor: Math.round(hitzoneFactor * 1000) / 1000,
    weakspotUptime: Math.round(weakspotUptime * 100),
    hpPct,
    fightDurationSec: fightSec,
    elementMatchesTarget,
    contributions: contributions ? contributions.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)) : [],
    warnings,
  };
}

/**
 * Evaluate a build directly from an aggregated skill object (used by both evaluateBuild & exact B&B upper bounds).
 */
export const MODELED_SKILL_IDS = new Set([
  'BURST', 'BURST_SECRET', 'OFFENSIVE_GUARD', 'HEROICS', 'RESENTMENT', 'BUILDUP_BOOST',
  'HEAD_ON_FIGHT', 'MOVE_FORWARD_STRENGTHEN', 'ATTACK_BOOST', 'ATTACK_BOOST_SECRET',
  'ENHANCEMENT_NORMAL_AMMO', 'MULTI_ATTACK_BOOST', 'ATTACK_UP_CRITICAL_DOWN', 'BRAVERY',
  'PEAK_PERFORMANCE', 'RISING_TIDE', 'HELLFIRE_CLOAK', 'PARALYTIC_SURGE', 'POWERHOUSE',
  'FIRE_ATTACK', 'WATER_ATTACK', 'THUNDER_ATTACK', 'ICE_ATTACK', 'DRAGON_ATTACK',
  'FIRE_ATTACK_BOOST_SECRET', 'WATER_ATTACK_BOOST_SECRET', 'THUNDER_ATTACK_BOOST_SECRET',
  'ICE_ATTACK_BOOST_SECRET', 'DRAGON_ATTACK_BOOST_SECRET',
  'HIGH_PERFORMANCE_FIRE', 'HIGH_PERFORMANCE_WATER', 'HIGH_PERFORMANCE_THUNDER',
  'HIGH_PERFORMANCE_ICE', 'HIGH_PERFORMANCE_DRAGON', 'HEALTH_BOOST',
  'AMATSU_CONVERSION', 'NAMIELLE_WAVE', 'KIRIN_ROBE', 'KUSHALA_BLESS', 'VELKHANA_ARMOR', 'MALZENO_BLOOD',
  'CHARGE_MASTER', 'BRUTAL_STRIKE', 'CRITICAL_EYE', 'WEAKNESS_EXPLOIT', 'LATENT_POWER',
  'LATENT_POWER_SECRET', 'POWERHOUSE_CRITICAL', 'BLOODBLIGHT_CLOAK', 'CRITICAL_BOOST',
  'CRITICAL_ELEMENT', 'BUBBLY_DANCE', 'RESUSCITATE', 'COALESCENCE', 'BREAK_ATTACK_BOOST',
  'FIGHTING_SPIRIT', 'NERGIGANTE_GREED', 'DISABLE_PERFECT_EVADE', 'AMATSU_STORM_EDGE',
  'SNEAK_ATTACK', 'PERFECT_EVADE_ATTACK_BOOST', 'BURST_DODGER', 'SP_UNDERCURRENT',
  'POWER_BURST', 'JUST_CHARGE', 'SPECIAL_BOOST', 'SP_MOVE_BOOST_SECRET',
  'CRITICAL_RANGE_BOOST', 'MORPH_BOOST', 'MORPH_ATTACK_BOOST', 'AIRBORNE', 'CHARGE_UP',
  'LOCK_ON', 'LOCK_ON_ENHANCEMENT', 'PURSUIT_POISON', 'PURSUIT_PARALYSIS', 'PURSUIT_BLAST',
  'SLEEP_ENHANCEMENT', 'POWER_PROLONGER', 'FOCUS', 'RECOIL_DOWN', 'RELOAD_SPEED',
  'EVASIVE_RELOAD', 'SPARE_SHOT', 'ENDING_SHOT', 'ENHANCEMENT_SLICING_AMMO',
  'ARTILLERY', 'ARTILLERY_SECRET', 'DIVINE_BLESSING', 'GUTS', 'EARPLUGS',
  'EVADE_EXTENDER', 'ARTFUL_DODGER', 'GUARD', 'PARTBREAKER', 'PART_BREAKER_SECRET',
  'PART_BREAK_SPECIAL_BOOST', 'POISON_ATTACK', 'PARALYSIS_ATTACK', 'SLEEP_ATTACK',
  'BLAST_ATTACK', 'ABNORMAL_STATUS_ENHANCEMENT', 'TEOSTRA_BLESS', 'CHAMELEOS_POISON',
  'SP_OVERDRIVE', 'AUTO_JUST_DODGE', 'PERFECT_EVADE_SP_CHARGE',
]);

export function evaluateAggregatedBuild(catalog, weapon, weaponSnap, agg, config) {
  const profile = WEAPON_PROFILES[weapon.category] || WEAPON_PROFILES.LONG_SWORD;
  const specInfo = config._specInfo || analyzeWeaponSpec(weapon);
  const L = agg.levels;
  const eff = (id) => getSkillEffect(catalog, id, L[id] || 0);
  const inactiveSet = new Set(agg.inactiveSecrets.map((x) => x.skillId));
  const blockedSet = new Set(agg.blockedSkills.map((x) => x.skillId));

  const skipMax = Boolean(config._fast && config._skipMax);
  const skipReal = Boolean(config._fast && config._skipReal);

  let maxRes = null;
  if (!skipMax) {
    const maxFullHp = computeWithConditions(catalog, weapon, weaponSnap, agg, profile, specInfo, config, {
      kind: 'THEORETICAL_MAX',
      weakspotRate: 1.0,
      skillUptimeScale: 1.0,
      fightDurationSec: 75,
      remainingHpPct: 100,
      monsterRoars: true,
      partBreakTimeSec: 0,
      statusProcs: 2,
      groupHunt: Boolean(config.customConditions?.groupHunt),
      _overrideAffinity: config._overrideAffinity,
      _maxAffinityCap: config._maxAffinityCap,
    });
    maxRes = maxFullHp;
    if ((L.HEROICS || 0) > 0) {
      const maxLowHp = computeWithConditions(catalog, weapon, weaponSnap, agg, profile, specInfo, config, {
        kind: 'THEORETICAL_MAX',
        weakspotRate: 1.0,
        skillUptimeScale: 1.0,
        fightDurationSec: 75,
        remainingHpPct: 29,
        monsterRoars: true,
        partBreakTimeSec: 0,
        statusProcs: 2,
        groupHunt: Boolean(config.customConditions?.groupHunt),
        _overrideAffinity: config._overrideAffinity,
        _maxAffinityCap: config._maxAffinityCap,
      });
      if (maxLowHp.totalDamage > maxFullHp.totalDamage) maxRes = maxLowHp;
    }
  }

  let realRes = null;
  const hasLockOn = (L.LOCK_ON || 0) >= 1;
  if (!skipReal) {
    const realWeakspot = profile.needsLockOn ? (hasLockOn ? 0.78 : 0.48) : 0.72;
    realRes = computeWithConditions(catalog, weapon, weaponSnap, agg, profile, specInfo, config, {
      kind: 'MODELED_PRACTICE',
      weakspotRate: realWeakspot,
      skillUptimeScale: 1.0,
      fightDurationSec: 75,
      remainingHpPct: 80,
      monsterRoars: true,
      partBreakTimeSec: 32,
      statusProcs: 1,
      groupHunt: Boolean(config.customConditions?.groupHunt),
      _overrideAffinity: config._overrideAffinity,
      _maxAffinityCap: config._maxAffinityCap,
    });
  }
  if (!maxRes) maxRes = realRes;
  if (!realRes) realRes = maxRes;

  let customRes = null;
  if (config.customConditions) {
    const c = { ...DEFAULT_CUSTOM_CONDITIONS, ...config.customConditions };
    customRes = computeWithConditions(catalog, weapon, weaponSnap, agg, profile, specInfo, config, {
      kind: 'CUSTOM',
      weakspotRate: Math.max(0, Math.min(1, c.weakspotRate)),
      skillUptimeScale: Math.max(0, Math.min(1, c.skillUptimeScale)),
      fightDurationSec: c.fightDurationSec,
      remainingHpPct: c.remainingHpPct,
      monsterRoars: Boolean(c.monsterRoars),
      partBreakTimeSec: c.partBreakTimeSec,
      statusProcs: c.statusProcs,
      groupHunt: Boolean(c.groupHunt),
      _overrideAffinity: config._overrideAffinity,
      _maxAffinityCap: config._maxAffinityCap,
    });
  }

  // Comfort Score (0–100)
  let comfortPoints = specInfo.hhComfortBonus;
  if (profile.needsLockOn && hasLockOn) comfortPoints += 22;
  if (L.DIVINE_BLESSING) comfortPoints += L.DIVINE_BLESSING * 7;
  if (L.HEALTH_BOOST) comfortPoints += L.HEALTH_BOOST * 5;
  if (L.GUTS) comfortPoints += 12 + L.GUTS * 2;
  if (L.EARPLUGS) comfortPoints += L.EARPLUGS * 6;
  if (L.EVADE_EXTENDER) comfortPoints += L.EVADE_EXTENDER * 6;
  if (L.ARTFUL_DODGER) comfortPoints += L.ARTFUL_DODGER * 6;
  if ((L.BUBBLY_DANCE || 0) >= 3) comfortPoints += 18;
  if (L.GUARD && profile.guardUptime > 0) comfortPoints += L.GUARD * 5;
  if (L.BLOODBLIGHT_CLOAK) comfortPoints += 10;
  if (L.DISABLE_PERFECT_EVADE) comfortPoints -= 18;
  if (L.HEROICS) comfortPoints -= 14;
  if (weapon.category === 'BOW' && (L.FOCUS || 0) >= 3) comfortPoints += 20;
  if (weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') {
    const reqRec = weapon.spec?.reqRecoil ?? 2;
    const reqRel = weapon.spec?.reqReload ?? 2;
    if ((L.RECOIL_DOWN || 0) >= reqRec && (L.RELOAD_SPEED || 0) >= reqRel) comfortPoints += 25;
  }
  const comfortScore = Math.max(0, Math.min(100, comfortPoints));

  const pbPct = L.PARTBREAKER ? (eff('PARTBREAKER')[0] || 0) / 100 : 0;
  const pbSecPct = (!inactiveSet.has('PART_BREAKER_SECRET') && L.PART_BREAKER_SECRET) ? (eff('PART_BREAKER_SECRET')[0] || 0) / 100 : 0;
  const spPbPct = (!blockedSet.has('PART_BREAK_SPECIAL_BOOST') && L.PART_BREAK_SPECIAL_BOOST)
    ? ((eff('PART_BREAK_SPECIAL_BOOST')[0] || 0) / 100) * profile.spShare
    : 0;
  const lockOnPartFactor = (profile.needsLockOn && hasLockOn) ? 1.18 : 1.0;
  const partbreakMultiplier = Math.round((1 + pbPct + pbSecPct + spPbPct) * lockOnPartFactor * 1000) / 1000;
  const farmScore = Math.round(realRes.totalDamage * partbreakMultiplier);

  const activeStatusValue = STATUS_TYPES.includes(weapon.element)
    ? weaponSnap.elementAttack + ((STATUS_TO_ATTACK_SKILL[weapon.element] && L[STATUS_TO_ATTACK_SKILL[weapon.element]]) ? (eff(STATUS_TO_ATTACK_SKILL[weapon.element])[0] || 0) : 0)
    : (specInfo.saSwordStatusEle || 0);

  let statusScore = realRes.totalDamage;
  if (STATUS_TYPES.includes(weapon.element)) {
    const ssa = L.ABNORMAL_STATUS_ENHANCEMENT ? (eff('ABNORMAL_STATUS_ENHANCEMENT')[0] || 0) / 100 : 0;
    const elderBonus = (weapon.element === 'BLAST' && L.TEOSTRA_BLESS) ? (eff('TEOSTRA_BLESS')[0] || 0) / 100
      : (weapon.element === 'POISON' && L.CHAMELEOS_POISON) ? (eff('CHAMELEOS_POISON')[0] || 0) / 100
      : 0;
    const buildupRatio = activeStatusValue / Math.max(250, weaponSnap.elementAttack || 300);
    statusScore = Math.round(realRes.totalDamage * (0.85 + buildupRatio * 0.25 + ssa * 0.18 + elderBonus * 0.35));
  }

  // Transparently record any equipped offensive/new official skill not yet modeled in the DPS engine
  const unmodeledSkills = config._fast
    ? []
    : Object.entries(L)
        .filter(([skId, lvl]) => {
          if (!lvl || MODELED_SKILL_IDS.has(skId)) return false;
          const cat = catalog.skills?.[skId]?.category || '';
          return cat !== 'DEFENCE_BOOST' && cat !== 'BATTLE_ACTION';
        })
        .map(([skId, lvl]) => ({ skillId: skId, level: lvl }));

  return {
    weaponId: weapon.id,
    weaponCategory: weapon.category,
    weaponElement: weapon.element,
    weaponGrade: weaponSnap.grade,
    armorGrade: config.armorGrade ?? 8,
    profile,
    specInfo,
    skills: agg.list,
    skillLevels: agg.levels,
    totalDefense: agg.totalDefense,
    totalDriftSlots: agg.totalDriftSlots,
    appliedDriftsmelts: agg.appliedDriftsmelts,
    inactiveSecrets: agg.inactiveSecrets,
    blockedSkills: agg.blockedSkills,
    unmodeledSkills,
    maxDps: maxRes,
    realDps: realRes,
    customDps: customRes,
    comfortScore,
    partbreakMultiplier,
    farmScore,
    statusValue: activeStatusValue,
    statusScore,
    assumptions: {
      styleBonusApplied: weapon.styleCustomizable && Boolean(config.styleAttackBonus || config.styleElementBonus || config.styleAffinityBonus),
      hitzoneModel: 'Standard-Schwachstelle (Max: 100%, Modellierte Praxis: Waffen-/Lock-On-abhängig)',
      elementModel: maxRes.elementMatchesTarget ? 'Elementschwäche aktiv (100%)' : 'Keine Elementschwäche (0%)',
      practiceWindow: '75 s Jagdzeit · 80 % Ø LP · Gebrüll ab 18 s · 1. Teilebruch ab 32 s',
      driftsmeltCount: agg.appliedDriftsmelts.length,
    },
  };
}

export function evaluateBuild(catalog, config) {
  const weapon = catalog.weapons?.[config.weaponId];
  if (!weapon) throw new Error(`Unknown weaponId: ${config.weaponId}`);

  const weaponGrade = config.weaponGrade ?? 10;
  const armorGrade = config.armorGrade ?? 8;
  const weaponSnap = getWeaponAtGrade(weapon, weaponGrade);

  const armorSnaps = SLOT_ORDER.map((slot) => {
    const aid = config.armorIds?.[slot];
    const armor = catalog.armors?.[aid];
    if (!armor) throw new Error(`Unknown armor for ${slot}: ${aid}`);
    return getArmorAtGrade(armor, armorGrade);
  });

  const agg = aggregateSkills(catalog, weaponSnap, armorSnaps, config.driftsmelts || []);
  return evaluateAggregatedBuild(catalog, weapon, weaponSnap, agg, config);
}
