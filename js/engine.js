/**
 * MHN Visual Sets — Real-Mechanics Damage & Build Evaluation Engine
 *
 * Implements Monster Hunter Now damage mechanics based on official monsterhunternow.com
 * skill effect tables and MHNowCalc / mhn.quest calculation models.
 *
 * Works in both Browser ES Modules and Node.js (for automated verification & audits).
 */

export const SLOT_ORDER = ['HEAD', 'CHEST', 'ARMS', 'WAIST', 'LEGS'];

export const ELEMENT_TYPES = ['FIRE', 'WATER', 'THUNDER', 'ICE', 'DRAGON'];
export const STATUS_TYPES = ['POISON', 'PARALYSIS', 'SLEEP', 'BLAST'];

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
 * Documented weapon-class mechanical profiles.
 * Because exact frame-by-frame motion-value rotations vary by player and monster,
 * these transparent profiles capture real weapon-class skill interactions.
 */
export const WEAPON_PROFILES = {
  GREAT_SWORD: {
    ranged: false, needsLockOn: true, burstUptime: 0.12, chargeRatio: 0.72,
    morphShare: 0, guardUptime: 0.05, aerialShare: 0, bluntShare: 0,
    spShare: 0.16, evadeCounterRate: 0.35, elementFactor: 0.92, statusProcRate: 0.25,
    noteDe: 'Lade-Fokus (Fokus/Aufladungsmeister stark; Salve kaum nutzbar)',
    noteEn: 'Charge-focused (Focus/Charge Master strong; Burst low uptime)',
  },
  LONG_SWORD: {
    ranged: false, needsLockOn: true, burstUptime: 0.62, chargeRatio: 0.05,
    morphShare: 0, guardUptime: 0, aerialShare: 0.10, bluntShare: 0,
    spShare: 0.18, evadeCounterRate: 0.45, elementFactor: 1.0, statusProcRate: 0.33,
    noteDe: 'Konter- & Spirit-Gauge-Waffe (hohe Ausweich-/Konter-Nutzung)',
    noteEn: 'Counter & Spirit Gauge melee (high counter/evade uptime)',
  },
  SWORD_SHIELD: {
    ranged: false, needsLockOn: true, burstUptime: 0.84, chargeRatio: 0.05,
    morphShare: 0, guardUptime: 0.22, aerialShare: 0.22, bluntShare: 0.22,
    spShare: 0.16, evadeCounterRate: 0.35, elementFactor: 1.04, statusProcRate: 0.36,
    noteDe: 'Hohe Schlagfrequenz (Salve, Element & Status-Aufbau sehr stark)',
    noteEn: 'High hit-rate melee (Burst, Element & Status buildup very strong)',
  },
  DUAL_BLADES: {
    ranged: false, needsLockOn: true, burstUptime: 0.92, chargeRatio: 0,
    morphShare: 0, guardUptime: 0, aerialShare: 0.08, bluntShare: 0,
    spShare: 0.20, evadeCounterRate: 0.42, elementFactor: 1.06, statusProcRate: 0.38,
    noteDe: 'Maximale Schlagfrequenz (Salve, Element & Kraftverlängerung top)',
    noteEn: 'Highest hit frequency (Burst, Element & Power Prolonger top-tier)',
  },
  HAMMER: {
    ranged: false, needsLockOn: true, burstUptime: 0.28, chargeRatio: 0.48,
    morphShare: 0, guardUptime: 0, aerialShare: 0.05, bluntShare: 1.0,
    spShare: 0.16, evadeCounterRate: 0.30, elementFactor: 0.96, statusProcRate: 0.30,
    noteDe: 'Stumpfer Kopf-Fokus (Fokus, Stumpfe Gewalt & Lähmer stark)',
    noteEn: 'Blunt head-focus (Focus, Charge Up & Slugger strong)',
  },
  HUNTING_HORN: {
    ranged: false, needsLockOn: true, burstUptime: 0.48, chargeRatio: 0,
    morphShare: 0, guardUptime: 0, aerialShare: 0, bluntShare: 0.85,
    spShare: 0.16, evadeCounterRate: 0.28, elementFactor: 0.98, statusProcRate: 0.32,
    noteDe: 'Stumpfe Melodie-Angriffe & Team-Buffs (Stumpfe Gewalt & Roh/Element)',
    noteEn: 'Blunt melody combos & buffs (Charge Up & Raw/Element)',
  },
  LANCE: {
    ranged: false, needsLockOn: true, burstUptime: 0.65, chargeRatio: 0,
    morphShare: 0, guardUptime: 0.78, aerialShare: 0, bluntShare: 0,
    spShare: 0.14, evadeCounterRate: 0.15, elementFactor: 1.0, statusProcRate: 0.33,
    noteDe: 'Konter-Block-Waffe (Offensive Abwehr & Wache extrem stark)',
    noteEn: 'Counter-guard weapon (Offensive Guard & Guard very strong)',
  },
  GUNLANCE: {
    ranged: false, needsLockOn: true, burstUptime: 0.32, chargeRatio: 0.45,
    morphShare: 0, guardUptime: 0.42, aerialShare: 0, bluntShare: 0,
    spShare: 0.15, evadeCounterRate: 0.20, elementFactor: 0.72, statusProcRate: 0.24,
    noteDe: 'Artillerie- & Schusstyp-abhängig (Lang = geladene Schüsse + Fokus)',
    noteEn: 'Artillery & shelling-type dependent (Long = charged shelling + Focus)',
  },
  SWITCH_AXE: {
    ranged: false, needsLockOn: true, burstUptime: 0.72, chargeRatio: 0.05,
    morphShare: 0.42, guardUptime: 0, aerialShare: 0, bluntShare: 0,
    spShare: 0.18, evadeCounterRate: 0.32, elementFactor: 1.02, statusProcRate: 0.34,
    noteDe: 'Morph-Kombo & Amped-State (Morph-Boost & Kraftverlängerung stark)',
    noteEn: 'Morph combos & Amped state (Morph Boost & Power Prolonger strong)',
  },
  CHARGE_BLADE: {
    ranged: false, needsLockOn: true, burstUptime: 0.55, chargeRatio: 0.15,
    morphShare: 0.28, guardUptime: 0.52, aerialShare: 0, bluntShare: 0,
    spShare: 0.18, evadeCounterRate: 0.18, elementFactor: 1.02, statusProcRate: 0.30,
    noteDe: 'Phiolen-Typ entscheidend (Schlag = Artillerie; Element = Element-Skalierung)',
    noteEn: 'Phial-type critical (Impact = Artillery; Element = Element scaling)',
  },
  INSECT_GLAIVE: {
    ranged: false, needsLockOn: true, burstUptime: 0.80, chargeRatio: 0,
    morphShare: 0, guardUptime: 0, aerialShare: 0.38, bluntShare: 0,
    spShare: 0.16, evadeCounterRate: 0.35, elementFactor: 1.03, statusProcRate: 0.35,
    noteDe: 'Schnelle Boden-/Luft-Kombos (Salve, Himmelsstürmer & Kraftverlängerung)',
    noteEn: 'Fast ground/aerial combos (Burst, Airborne & Power Prolonger)',
  },
  LIGHT_BOWGUN: {
    ranged: true, needsLockOn: false, burstUptime: 0.78, chargeRatio: 0,
    morphShare: 0, guardUptime: 0, aerialShare: 0, bluntShare: 0,
    spShare: 0.14, evadeCounterRate: 0.35, elementFactor: 1.04, statusProcRate: 0.35,
    noteDe: 'Munitions-Rückstoß & Nachladetempo entscheidend (aus offiziellen Ammo-Specs)',
    noteEn: 'Ammo Recoil & Reload critical (computed from official ammo specs)',
  },
  HEAVY_BOWGUN: {
    ranged: true, needsLockOn: false, burstUptime: 0.60, chargeRatio: 0,
    morphShare: 0, guardUptime: 0.35, aerialShare: 0, bluntShare: 0,
    spShare: 0.18, evadeCounterRate: 0.15, elementFactor: 1.04, statusProcRate: 0.35,
    noteDe: 'Hoher Munitions-Burst + Schild (Rückstoß/Nachladen & Defensives Laden)',
    noteEn: 'High ammo burst + shield (Recoil/Reload & Guarding Reload)',
  },
  BOW: {
    ranged: true, needsLockOn: false, burstUptime: 0.68, chargeRatio: 0.88,
    morphShare: 0, guardUptime: 0, aerialShare: 0, bluntShare: 0,
    spShare: 0.14, evadeCounterRate: 0.42, elementFactor: 1.02, statusProcRate: 0.34,
    noteDe: 'Lade-Waffe (Fokus St. 3 reduziert Ladezeit um 30 %, Kritische Reichweite)',
    noteEn: 'Charge weapon (Focus Lv.3 cuts charge time by 30%, Critical Range)',
  },
};

/**
 * Get weapon stats & built-in skills at a target grade (5, 6, 8, or 10).
 */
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
  // Fallback if weapon minGrade > targetGrade: return lowest available grade & flag unavailable at targetGrade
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

/**
 * Get armor stats, driftsmelt slots & skills at a target grade (5, 6, 8, or 10).
 */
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

/**
 * Lookup official effectAmount array for skill at level (1-indexed).
 */
export function getSkillEffect(catalog, skillId, level) {
  if (!level || level <= 0) return null;
  const sk = catalog.skills?.[skillId];
  if (!sk?.effects?.length) return null;
  const idx = Math.min(level, sk.effects.length) - 1;
  return sk.effects[idx];
}

/**
 * Aggregate all skills from weapon + 5 armor pieces + driftsmelts,
 * capping at official maxLevel and checking Secret skill prerequisites.
 */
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

  const levels = {};
  const list = [];
  for (const [id, rawLvl] of Object.entries(rawTotals)) {
    const maxLvl = catalog.skills?.[id]?.maxLevel || 5;
    const capped = Math.min(rawLvl, maxLvl);
    levels[id] = capped;
    list.push({ id, level: capped, rawLevel: rawLvl, maxLevel: maxLvl });
  }

  // Check Secret / Advanced skill prerequisites!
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

  list.sort((a, b) => b.level - a.level || a.id.localeCompare(b.id));
  return { levels, list, totalDriftSlots, appliedDriftsmelts, totalDefense, inactiveSecrets };
}

/**
 * Evaluate a single scenario ('max' or 'real') and return full transparent breakdown.
 */
function computeScenario(catalog, weapon, weaponSnap, agg, profile, options, scenario) {
  const isMax = scenario === 'max';
  const L = agg.levels;
  const eff = (id) => getSkillEffect(catalog, id, L[id] || 0);
  const inactiveSet = new Set(agg.inactiveSecrets.map((x) => x.skillId));
  const activeLvl = (id) => (inactiveSet.has(id) ? 0 : (L[id] || 0));

  const targetMonster = options.targetMonsterId ? catalog.monsters?.[options.targetMonsterId] : null;
  const styleAtk = weapon.styleCustomizable ? (Number(options.styleAttackBonus) || 0) : 0;
  const styleEle = weapon.styleCustomizable ? (Number(options.styleElementBonus) || 0) : 0;
  const styleAff = weapon.styleCustomizable ? (Number(options.styleAffinityBonus) || 0) : 0;

  const isElemWeapon = ELEMENT_TYPES.includes(weapon.element);
  const isStatusWeapon = STATUS_TYPES.includes(weapon.element);

  // Element effectiveness against target monster (in MHN, non-weak element deals 0 elemental damage)
  let elementMatchesTarget = true;
  if (isElemWeapon && targetMonster) {
    elementMatchesTarget = (targetMonster.weakness || []).includes(weapon.element);
  }

  // Weak-spot hit rate (Real-world melee relies on Lock-On for reliable weak-spot targeting)
  const hasLockOn = (L.LOCK_ON || 0) >= 1;
  const weakspotUptime = isMax
    ? 1.0
    : profile.needsLockOn
      ? (hasLockOn ? 0.78 : 0.48)
      : 0.72;

  const activeContributions = [];
  const pushBonus = (skillId, label, amount, uptime, kind) => {
    if (!amount) return;
    activeContributions.push({
      skillId,
      level: L[skillId] || 0,
      label,
      amount,
      uptime,
      kind,
    });
  };

  // ==================== 1. RAW ATTACK ====================
  const baseRaw = weaponSnap.attack + styleAtk;
  let rawPct = 0;
  let flatRaw = 0;

  // Flat Attack Boost + Secret
  if (L.ATTACK_BOOST) {
    const v = eff('ATTACK_BOOST')[0];
    flatRaw += v;
    pushBonus('ATTACK_BOOST', `+${v} Roh`, v, 1.0, 'flatRaw');
  }
  if (activeLvl('ATTACK_BOOST_SECRET')) {
    const v = eff('ATTACK_BOOST_SECRET')[0];
    flatRaw += v;
    pushBonus('ATTACK_BOOST_SECRET', `+${v} Roh (Erw.)`, v, 1.0, 'flatRaw');
  }

  // Raw Power (ATTACK_UP_CRITICAL_DOWN): [flatRaw, 0, negAffinity]
  let rawPowerAffPenalty = 0;
  if (L.ATTACK_UP_CRITICAL_DOWN) {
    const e = eff('ATTACK_UP_CRITICAL_DOWN');
    flatRaw += e[0];
    rawPowerAffPenalty = -(e[2] || 0);
    pushBonus('ATTACK_UP_CRITICAL_DOWN', `+${e[0]} Roh / ${rawPowerAffPenalty}% Aff.`, e[0], 1.0, 'flatRaw');
  }

  // Valor (BRAVERY): [flatRaw, spFill] after monster roar
  if (L.BRAVERY) {
    const v = eff('BRAVERY')[0];
    const up = isMax ? 1.0 : 0.58;
    flatRaw += v * up;
    pushBonus('BRAVERY', `+${v} Roh (nach Gebrüll)`, Math.round(v * up), up, 'flatRaw');
  }

  // Peak Performance
  if (L.PEAK_PERFORMANCE) {
    const v = eff('PEAK_PERFORMANCE')[0];
    const up = isMax ? 1.0 : 0.45;
    flatRaw += v * up;
    pushBonus('PEAK_PERFORMANCE', `+${v} Roh (100% LP)`, Math.round(v * up), up, 'flatRaw');
  }

  // Rising Tide
  if (L.RISING_TIDE) {
    const v = eff('RISING_TIDE')[0];
    const up = isMax ? 1.0 : 0.50;
    flatRaw += v * up;
    pushBonus('RISING_TIDE', `+${v} Roh (Zeitbonus)`, Math.round(v * up), up, 'flatRaw');
  }

  // Hellfire Cloak flat attack
  if (L.HELLFIRE_CLOAK) {
    const v = eff('HELLFIRE_CLOAK')[0] || 0;
    if (v > 0) {
      const up = isMax ? 1.0 : 0.50;
      flatRaw += v * up;
      pushBonus('HELLFIRE_CLOAK', `+${v} Roh (Höllenfeuer)`, Math.round(v * up), up, 'flatRaw');
    }
  }

  // Burst + Burst Secret (% Base Raw)
  if (L.BURST) {
    const pct = (eff('BURST')[2] || 0) / 100;
    const secPct = activeLvl('BURST_SECRET') ? (eff('BURST_SECRET')[0] || 0) / 100 : 0;
    const up = isMax ? 1.0 : profile.burstUptime;
    const tot = (pct + secPct) * up;
    rawPct += tot;
    pushBonus('BURST', `+${Math.round((pct + secPct) * 100)}% Roh`, Math.round(tot * 1000) / 10, up, 'rawPct');
  }

  // Offensive Guard (% Base Raw)
  if (L.OFFENSIVE_GUARD && profile.guardUptime > 0) {
    const pct = (eff('OFFENSIVE_GUARD')[0] || 0) / 100;
    const up = isMax ? 1.0 : profile.guardUptime;
    rawPct += pct * up;
    pushBonus('OFFENSIVE_GUARD', `+${Math.round(pct * 100)}% Roh (Block)`, Math.round(pct * up * 1000) / 10, up, 'rawPct');
  }

  // Powerhouse (Angriffseffizienz)
  if (L.POWERHOUSE) {
    const pct = (eff('POWERHOUSE')[0] || 0) / 100;
    const up = isMax ? 1.0 : 0.72;
    rawPct += pct * up;
    pushBonus('POWERHOUSE', `+${Math.round(pct * 100)}% Roh`, Math.round(pct * up * 1000) / 10, up, 'rawPct');
  }

  // Heroics (<30% HP — Max DPS only; almost never active in normal real-world hunts)
  if (L.HEROICS) {
    const pct = (eff('HEROICS')[0] || 0) / 100;
    const up = isMax ? 1.0 : 0.05;
    rawPct += pct * up;
    pushBonus('HEROICS', `+${Math.round(pct * 100)}% Roh (<30% LP)`, Math.round(pct * up * 1000) / 10, up, 'rawPct');
  }

  // Resentment (after taking damage)
  if (L.RESENTMENT) {
    const pct = (eff('RESENTMENT')[1] || 0) / 100;
    const up = isMax ? 1.0 : 0.20;
    rawPct += pct * up;
    pushBonus('RESENTMENT', `+${Math.round(pct * 100)}% Roh (nach Treffer)`, Math.round(pct * up * 1000) / 10, up, 'rawPct');
  }

  // Buildup Boost (status weapons only — activates on status-proc hits)
  if (L.BUILDUP_BOOST && isStatusWeapon) {
    const pct = (eff('BUILDUP_BOOST')[0] || 0) / 100;
    const ssaBonus = L.ABNORMAL_STATUS_ENHANCEMENT ? (eff('ABNORMAL_STATUS_ENHANCEMENT')[0] || 0) / 100 : 0;
    const procChance = isMax ? Math.min(1.0, 0.33 + ssaBonus * 0.67) : Math.min(0.95, profile.statusProcRate + ssaBonus * 0.45);
    rawPct += pct * procChance;
    pushBonus('BUILDUP_BOOST', `+${Math.round(pct * 100)}% Roh (Status-Treffer)`, Math.round(pct * procChance * 1000) / 10, procChance, 'rawPct');
  }

  // Paralytic Surge (PARALYTIC_SURGE: flat attack when paralysis weapon)
  if (L.PARALYTIC_SURGE && weapon.element === 'PARALYSIS') {
    const v = eff('PARALYTIC_SURGE')[0] || 0;
    const up = isMax ? 1.0 : 0.55;
    flatRaw += v * up;
    pushBonus('PARALYTIC_SURGE', `+${v} Roh (Lähmung)`, Math.round(v * up), up, 'flatRaw');
  }

  // Head-on Fight / Dauntless
  if (L.HEAD_ON_FIGHT) {
    const pct = (eff('HEAD_ON_FIGHT')[0] || 0) / 100;
    const up = isMax ? 1.0 : 0.35;
    rawPct += pct * up;
    pushBonus('HEAD_ON_FIGHT', `+${Math.round(pct * 100)}% Roh`, Math.round(pct * up * 1000) / 10, up, 'rawPct');
  }
  if (L.MOVE_FORWARD_STRENGTHEN) {
    const pct = (eff('MOVE_FORWARD_STRENGTHEN')[0] || 0) / 100;
    const up = isMax ? 1.0 : 0.45;
    rawPct += pct * up;
    pushBonus('MOVE_FORWARD_STRENGTHEN', `+${Math.round(pct * 100)}% Roh`, Math.round(pct * up * 1000) / 10, up, 'rawPct');
  }

  const effectiveRaw = Math.floor(baseRaw * (1 + rawPct) + flatRaw);

  // ==================== 2. ELEMENTAL ATTACK ====================
  const baseEle = isElemWeapon && elementMatchesTarget ? (weaponSnap.elementAttack + styleEle) : 0;
  let elePct = 0;
  let flatEle = 0;

  if (baseEle > 0) {
    const atkSk = ELEMENT_TO_ATTACK_SKILL[weapon.element];
    if (atkSk && L[atkSk]) {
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

    // Vital Element (HIGH_PERFORMANCE_<ELEM>): effectAmount[1] per remaining HP
    const vitalSk = ELEMENT_TO_VITAL_SKILL[weapon.element];
    if (vitalSk && L[vitalSk]) {
      const perHp = eff(vitalSk)[1] || 0;
      const hpBonus = L.HEALTH_BOOST ? (eff('HEALTH_BOOST')[0] || 0) : 0;
      const effHp = (100 + hpBonus) * (isMax ? 1.0 : 0.80);
      const v = Math.round(perHp * effHp);
      flatEle += v;
      pushBonus(vitalSk, `+${v} Element (${Math.round(effHp)} LP)`, v, isMax ? 1.0 : 0.80, 'flatEle');
    }

    // Elder Dragon Elemental % Blessings
    for (const eldSk of ELEMENT_TO_ELDER_SKILLS[weapon.element] || []) {
      if (L[eldSk]) {
        const pct = (eff(eldSk)[0] || 0) / 100;
        elePct += pct;
        pushBonus(eldSk, `+${Math.round(pct * 100)}% Element`, Math.round(pct * 100), 1.0, 'elePct');
      }
    }

    // Charge Master (% Element on charged attacks)
    if (L.CHARGE_MASTER && profile.chargeRatio > 0) {
      const pct = (eff('CHARGE_MASTER')[0] || 0) / 100;
      const up = isMax ? Math.min(1.0, profile.chargeRatio + 0.15) : profile.chargeRatio;
      elePct += pct * up;
      pushBonus('CHARGE_MASTER', `+${Math.round(pct * 100)}% Lade-Element`, Math.round(pct * up * 1000) / 10, up, 'elePct');
    }
  }

  const effectiveElement = baseEle > 0 ? Math.floor(baseEle * (1 + elePct) + flatEle) : 0;

  // ==================== 3. AFFINITY & CRITICAL MATH ====================
  let affinity = weaponSnap.critical + styleAff + rawPowerAffPenalty;

  if (L.CRITICAL_EYE) {
    const a = eff('CRITICAL_EYE')[0];
    affinity += a;
    pushBonus('CRITICAL_EYE', `+${a}% Aff.`, a, 1.0, 'affinity');
  }
  if (L.WEAKNESS_EXPLOIT) {
    const a = eff('WEAKNESS_EXPLOIT')[0];
    affinity += a * weakspotUptime;
    pushBonus('WEAKNESS_EXPLOIT', `+${a}% Schwachst.-Aff.`, Math.round(a * weakspotUptime * 10) / 10, weakspotUptime, 'affinity');
  }
  if (L.LATENT_POWER) {
    const a = eff('LATENT_POWER')[0];
    const hasSecret = (L.LATENT_POWER_SECRET || 0) > 0;
    const up = isMax ? 1.0 : (hasSecret ? 0.58 : 0.42);
    affinity += a * up;
    pushBonus('LATENT_POWER', `+${a}% Aff. (Latent)`, Math.round(a * up * 10) / 10, up, 'affinity');
  }
  if (L.POWERHOUSE_CRITICAL && L.POWERHOUSE) {
    const a = eff('POWERHOUSE_CRITICAL')[0] || 8;
    affinity += a;
    pushBonus('POWERHOUSE_CRITICAL', `+${a}% Aff.`, a, 1.0, 'affinity');
  }
  if (L.BLOODBLIGHT_CLOAK) {
    const a = eff('BLOODBLIGHT_CLOAK')[3] || 0;
    if (a > 0) {
      const up = isMax ? 1.0 : 0.65;
      affinity += a * up;
      pushBonus('BLOODBLIGHT_CLOAK', `+${a}% Aff. (Blut-Umhang)`, Math.round(a * up * 10) / 10, up, 'affinity');
    }
  }

  const clampedAffinity = Math.max(-100, Math.min(100, affinity));

  let rawCritMultiplier = 1.0;
  let eleCritBonusDamage = 0;
  let critMode = 'neutral';

  if (clampedAffinity > 0) {
    critMode = 'positive';
    const pCrit = clampedAffinity / 100;
    const critMultRaw = L.CRITICAL_BOOST ? (eff('CRITICAL_BOOST')[1] / 100) : 1.25;
    rawCritMultiplier = 1 + pCrit * (critMultRaw - 1);
    if (L.CRITICAL_BOOST) {
      pushBonus('CRITICAL_BOOST', `Crit ×${critMultRaw.toFixed(2)}`, Math.round((critMultRaw - 1.25) * 100), pCrit, 'crit');
    }
    if (L.CRITICAL_ELEMENT && baseEle > 0) {
      const cePct = (eff('CRITICAL_ELEMENT')[0] || 0) / 100;
      // Per MHNowCalc & official mechanics: Critical Element scales off base weapon element on crits
      eleCritBonusDamage = Math.round(pCrit * baseEle * cePct);
      pushBonus('CRITICAL_ELEMENT', `+${Math.round(cePct * 100)}% Basis-Element bei Crit`, eleCritBonusDamage, pCrit, 'critEle');
    }
  } else if (clampedAffinity < 0) {
    critMode = 'negative';
    const pNeg = Math.abs(clampedAffinity) / 100;
    if (L.BRUTAL_STRIKE) {
      // Critical Ferocity: 30% chance on negative crit to deal 1.50x..2.50x instead of 0.75x!
      const e = eff('BRUTAL_STRIKE');
      const procChance = (e[1] || 30) / 100;
      const superMult = (e[3] || 150) / 100;
      const avgNegMult = (1 - procChance) * 0.75 + procChance * superMult;
      rawCritMultiplier = (1 - pNeg) * 1.0 + pNeg * avgNegMult;
      // Negative super-crit also scales total hit damage (including element on that hit)
      if (effectiveElement > 0) {
        eleCritBonusDamage = Math.round(effectiveElement * (rawCritMultiplier - 1));
      }
      pushBonus('BRUTAL_STRIKE', `${Math.round(procChance * 100)}% ×${superMult.toFixed(2)} Neg.-Crit`, Math.round((rawCritMultiplier - (1 - pNeg * 0.25)) * 1000) / 10, pNeg, 'crit');
    } else {
      rawCritMultiplier = 1 - pNeg * 0.25;
    }
  }

  // ==================== 4. GLOBAL DAMAGE MULTIPLIERS ====================
  let globalMult = 1.0;

  // Resuscitate (ONLY active if self-afflicted by Bubbly Dance 3, Bloodblight Cloak, or Hellfire Cloak!)
  const hasSelfAffliction = (L.BUBBLY_DANCE || 0) >= 3 || (L.BLOODBLIGHT_CLOAK || 0) >= 1 || (L.HELLFIRE_CLOAK || 0) >= 1;
  if (L.RESUSCITATE && (hasSelfAffliction || isMax)) {
    const pct = (eff('RESUSCITATE')[0] || 0) / 100;
    const up = isMax ? 1.0 : (hasSelfAffliction ? 0.85 : 0);
    globalMult += pct * up;
    pushBonus('RESUSCITATE', `+${Math.round(pct * 100)}% Gesamtschaden`, Math.round(pct * up * 1000) / 10, up, 'global');
  }

  // Pursuit / Break Attack Boost (after part break)
  if (L.BREAK_ATTACK_BOOST) {
    const pct = (eff('BREAK_ATTACK_BOOST')[0] || 0) / 100;
    const up = isMax ? 1.0 : 0.55;
    globalMult += pct * up;
    pushBonus('BREAK_ATTACK_BOOST', `+${Math.round(pct * 100)}% nach Teilebruch`, Math.round(pct * up * 1000) / 10, up, 'global');
  }

  // Fighting Spirit
  if (L.FIGHTING_SPIRIT) {
    const pct = (eff('FIGHTING_SPIRIT')[0] || 0) / 100;
    const up = isMax ? 1.0 : 0.38;
    globalMult += pct * up;
    pushBonus('FIGHTING_SPIRIT', `+${Math.round(pct * 100)}% (Spezial voll)`, Math.round(pct * up * 1000) / 10, up, 'global');
  }

  // Nergigante Avidity (always active, blocks SP gauge)
  if (L.NERGIGANTE_GREED) {
    const pct = (eff('NERGIGANTE_GREED')[0] || 0) / 100;
    globalMult += pct;
    pushBonus('NERGIGANTE_GREED', `+${Math.round(pct * 100)}% (kein Spezial)`, Math.round(pct * 100), 1.0, 'global');
  }

  // Reckless (DISABLE_PERFECT_EVADE)
  if (L.DISABLE_PERFECT_EVADE) {
    const pct = (eff('DISABLE_PERFECT_EVADE')[0] || 0) / 100;
    globalMult += pct;
    pushBonus('DISABLE_PERFECT_EVADE', `+${Math.round(pct * 100)}% (kein Perf.-Ausw.)`, Math.round(pct * 100), 1.0, 'global');
  }

  // Amatsu Storm Edge (built-in Amatsu weapon skill)
  if (L.AMATSU_STORM_EDGE) {
    const pct = (eff('AMATSU_STORM_EDGE')[0] || 20) / 100;
    const up = isMax ? 1.0 : 0.70;
    globalMult += pct * up;
    pushBonus('AMATSU_STORM_EDGE', `+${Math.round(pct * 100)}% Amatsu-Sturmklinge`, Math.round(pct * up * 1000) / 10, up, 'global');
  }

  // Sneak Attack
  if (L.SNEAK_ATTACK) {
    const pct = (eff('SNEAK_ATTACK')[0] || 0) / 100;
    const up = isMax ? 1.0 : 0.32;
    globalMult += pct * up;
    pushBonus('SNEAK_ATTACK', `+${Math.round(pct * 100)}% von hinten`, Math.round(pct * up * 1000) / 10, up, 'global');
  }

  // Aggressive Dodger / Burst Dodger
  if (L.PERFECT_EVADE_ATTACK_BOOST) {
    const pct = (eff('PERFECT_EVADE_ATTACK_BOOST')[0] || 0) / 100;
    const up = isMax ? 0.50 : profile.evadeCounterRate * 0.45;
    globalMult += pct * up;
    pushBonus('PERFECT_EVADE_ATTACK_BOOST', `+${Math.round(pct * 100)}% Perf.-Ausw.`, Math.round(pct * up * 1000) / 10, up, 'global');
  }
  if (L.BURST_DODGER) {
    const pct = (eff('BURST_DODGER')[0] || 0) / 100;
    const up = isMax ? 1.0 : profile.evadeCounterRate;
    globalMult += pct * up;
    pushBonus('BURST_DODGER', `+${Math.round(pct * 100)}% nach Ausw.`, Math.round(pct * up * 1000) / 10, up, 'global');
  }

  // Meditation / SP Undercurrent
  if (L.SP_UNDERCURRENT) {
    const pct = (eff('SP_UNDERCURRENT')[0] || 0) / 100;
    const up = isMax ? 1.0 : 0.65;
    globalMult += pct * up;
    pushBonus('SP_UNDERCURRENT', `+${Math.round(pct * 100)}% Meditation`, Math.round(pct * up * 1000) / 10, up, 'global');
  }

  // Bloodblight Cloak damage bonus
  if (L.BLOODBLIGHT_CLOAK) {
    const pct = (eff('BLOODBLIGHT_CLOAK')[0] || 0) / 100;
    if (pct > 0) {
      const up = isMax ? 1.0 : 0.65;
      globalMult += pct * up;
      pushBonus('BLOODBLIGHT_CLOAK', `+${Math.round(pct * 100)}% Blut-Umhang`, Math.round(pct * up * 1000) / 10, up, 'global');
    }
  }

  // Special Boost + Secret (weighted by weapon SP share; 0 if Nergigante Avidity disables SP!)
  if (L.SPECIAL_BOOST && !L.NERGIGANTE_GREED) {
    const pct = (eff('SPECIAL_BOOST')[0] || 0) / 100 + (activeLvl('SP_MOVE_BOOST_SECRET') ? (eff('SP_MOVE_BOOST_SECRET')[0] || 0) / 100 : 0);
    globalMult += pct * profile.spShare;
    pushBonus('SPECIAL_BOOST', `+${Math.round(pct * 100)}% Spezial`, Math.round(pct * profile.spShare * 1000) / 10, profile.spShare, 'global');
  }

  // Critical Range Boost (ranged weapons only!)
  if (L.CRITICAL_RANGE_BOOST && profile.ranged) {
    const pct = (eff('CRITICAL_RANGE_BOOST')[0] || 0) / 100;
    const up = isMax ? 1.0 : 0.78;
    globalMult += pct * up;
    pushBonus('CRITICAL_RANGE_BOOST', `+${Math.round(pct * 100)}% Krit.-Reichweite`, Math.round(pct * up * 1000) / 10, up, 'global');
  }

  // Morph Boost & Morph Attack Boost (SA / CB only)
  if (L.MORPH_BOOST && profile.morphShare > 0) {
    const pct = (eff('MORPH_BOOST')[1] || 0) / 100;
    const up = isMax ? 1.0 : 0.75;
    globalMult += pct * up;
    pushBonus('MORPH_BOOST', `+${Math.round(pct * 100)}% Morph-Boost`, Math.round(pct * up * 1000) / 10, up, 'global');
  }
  if (L.MORPH_ATTACK_BOOST && profile.morphShare > 0) {
    const pct = (eff('MORPH_ATTACK_BOOST')[0] || 0) / 100;
    globalMult += pct * profile.morphShare;
    pushBonus('MORPH_ATTACK_BOOST', `+${Math.round(pct * 100)}% Morph-Angriffe`, Math.round(pct * profile.morphShare * 1000) / 10, profile.morphShare, 'global');
  }

  // Airborne (IG / SnS / LS)
  if (L.AIRBORNE && profile.aerialShare > 0) {
    const pct = (eff('AIRBORNE')[0] || 0) / 100;
    globalMult += pct * profile.aerialShare;
    pushBonus('AIRBORNE', `+${Math.round(pct * 100)}% Luftangriffe`, Math.round(pct * profile.aerialShare * 1000) / 10, profile.aerialShare, 'global');
  }

  // Blunt Charge Up (Hammer / HH / SnS)
  if (L.CHARGE_UP && profile.bluntShare > 0) {
    const pct = (eff('CHARGE_UP')[0] || 0) / 100;
    const up = isMax ? profile.bluntShare : profile.bluntShare * 0.50;
    globalMult += pct * up;
    pushBonus('CHARGE_UP', `+${Math.round(pct * 100)}% Stumpfe Gewalt`, Math.round(pct * up * 1000) / 10, up, 'global');
  }

  // Status Exploit skills (matching status weapon only!)
  const exploitSk = isStatusWeapon ? STATUS_TO_EXPLOIT_SKILL[weapon.element] : null;
  if (exploitSk && L[exploitSk]) {
    const pct = (eff(exploitSk)[0] || 0) / 100;
    const up = weapon.element === 'POISON' ? (isMax ? 0.70 : 0.42)
      : weapon.element === 'PARALYSIS' ? (isMax ? 0.35 : 0.20)
      : weapon.element === 'BLAST' ? (isMax ? 0.28 : 0.16)
      : (isMax ? 0.25 : 0.12);
    globalMult += pct * up;
    pushBonus(exploitSk, `+${Math.round(pct * 100)}% Status-Ausnutzung`, Math.round(pct * up * 1000) / 10, up, 'global');
  }

  // ==================== 5. WEAPON-SPECIFIC MECHANICS & FIRE-RATE ====================
  let tempoMult = 1.0;
  let mechanicsWarnings = [];

  // Focus (Bow, GS, Hammer, Long GL)
  let effectiveChargeRatio = profile.chargeRatio;
  if (weapon.category === 'GUNLANCE') {
    const st = weapon.spec?.shellingType || 'NORMAL';
    effectiveChargeRatio = st === 'LONG' ? 0.65 : st === 'WIDE' ? 0.15 : 0.10;
  }
  if (L.FOCUS && effectiveChargeRatio > 0) {
    const red = (eff('FOCUS')[0] || 0) / 100; // 10% / 20% / 30% faster charge
    const speedGain = (1 / (1 - red * effectiveChargeRatio)) - 1;
    // Cap realistic animation-loop speed gain cleanly
    const gain = Math.min(0.32, speedGain * 0.78);
    tempoMult *= (1 + gain);
    pushBonus('FOCUS', `-${Math.round(red * 100)}% Ladezeit`, Math.round(gain * 1000) / 10, effectiveChargeRatio, 'tempo');
  }

  // Bowguns: REAL Ammo Recoil & Reload Requirements from official bowgunSpec!
  if (weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') {
    const reqRec = weapon.spec?.reqRecoil ?? 2;
    const reqRel = weapon.spec?.reqReload ?? 2;
    const haveRec = L.RECOIL_DOWN || 0;
    const haveRel = L.RELOAD_SPEED || 0;
    const missRec = Math.max(0, reqRec - haveRec);
    const missRel = Math.max(0, reqRel - haveRel);

    if (missRec > 0) {
      tempoMult *= Math.pow(0.89, missRec);
      mechanicsWarnings.push(`Rückstoßdämpfer St. ${haveRec}/${reqRec} (empfohlen für diese Munition)`);
    }
    if (missRel > 0) {
      // Evasive Reload partially offsets reload penalty!
      const evOffset = L.EVASIVE_RELOAD ? Math.min(missRel, L.EVASIVE_RELOAD * 0.45) : 0;
      tempoMult *= Math.pow(0.90, Math.max(0, missRel - evOffset));
      if (missRel - evOffset > 0.4) {
        mechanicsWarnings.push(`Nachladetempo St. ${haveRel}/${reqRel} (empfohlen für diese Munition)`);
      }
    }
    if (L.SPARE_SHOT) {
      const pct = (eff('SPARE_SHOT')[0] || 0) / 100;
      tempoMult *= (1 + pct * 0.35);
      pushBonus('SPARE_SHOT', `${Math.round(pct * 100)}% Extraschuss`, Math.round(pct * 35), 1.0, 'tempo');
    }
    if (L.ENDING_SHOT) {
      const pct = (eff('ENDING_SHOT')[0] || 0) / 100;
      globalMult += pct * 0.20;
      pushBonus('ENDING_SHOT', `+${Math.round(pct * 100)}% Letzter Schuss`, Math.round(pct * 20), 0.20, 'global');
    }
  }

  // Gunlance Shelling & Charge Blade Phials (Artillery!)
  const artPct = L.ARTILLERY ? (eff('ARTILLERY')[0] || 0) / 100 : 0;
  const artSecPct = activeLvl('ARTILLERY_SECRET') ? (eff('ARTILLERY_SECRET')[0] || 0) / 100 : 0;
  const totalArtBonus = artPct + artSecPct;

  let finalRawDamage = effectiveRaw * rawCritMultiplier;
  let finalEleDamage = (effectiveElement + eleCritBonusDamage) * profile.elementFactor;

  if (weapon.category === 'GUNLANCE') {
    const st = weapon.spec?.shellingType || 'NORMAL';
    const shellShare = st === 'LONG' ? 0.72 : st === 'WIDE' ? 0.55 : 0.45;
    const meleeShare = 1 - shellShare;
    // Shelling ignores affinity & element, scales with weapon grade + Artillery!
    const shellBase = weaponSnap.attack * 1.18 * (1 + totalArtBonus);
    const ammoBonus = (L.ARTILLERY || 0) >= 3 ? 1.08 : 1.0;
    finalRawDamage = meleeShare * finalRawDamage + shellShare * shellBase * ammoBonus;
    finalEleDamage = meleeShare * finalEleDamage;
    if (totalArtBonus > 0) {
      pushBonus('ARTILLERY', `+${Math.round(totalArtBonus * 100)}% Schuss-Schaden (${st})`, Math.round(totalArtBonus * shellShare * 100), shellShare, 'global');
    }
  } else if (weapon.category === 'CHARGE_BLADE') {
    const pt = weapon.spec?.phialType || 'IMPACT';
    if (pt === 'IMPACT' && totalArtBonus > 0) {
      finalRawDamage = finalRawDamage * (1 + totalArtBonus * 0.32);
      pushBonus('ARTILLERY', `+${Math.round(totalArtBonus * 100)}% Schlag-Phiolen`, Math.round(totalArtBonus * 32), 0.32, 'global');
    } else if (pt === 'ELEMENT' && totalArtBonus > 0) {
      mechanicsWarnings.push('Artillerie wirkt nicht auf Element-Phiolen (nur Schlag-Phiolen)');
    }
  } else if ((weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') && totalArtBonus > 0) {
    const hasSticky = (weapon.spec?.ammo || []).some((a) => a.type === 'STICKY' || a.type === 'CLUSTER');
    if (hasSticky) {
      finalRawDamage *= (1 + totalArtBonus * 0.35);
      pushBonus('ARTILLERY', `+${Math.round(totalArtBonus * 100)}% Haft-/Cluster-Munition`, Math.round(totalArtBonus * 35), 0.35, 'global');
    }
  }

  // Real-World Hitzone efficiency (Melee without Lock-On misses weak spots more often)
  const hitzoneFactor = isMax ? 1.0 : (0.78 + 0.22 * weakspotUptime);
  if (!isMax && profile.needsLockOn && !hasLockOn) {
    mechanicsWarnings.push('Kein Fixieren (Lock-On) – geringere Schwachstellen-Trefferquote im Nahkampf');
  }
  if (isElemWeapon && !elementMatchesTarget) {
    mechanicsWarnings.push(`Zielmonster ist nicht anfällig gegen ${weapon.element} (Elementschaden = 0)`);
  }

  const rawPart = Math.round(finalRawDamage * globalMult * tempoMult * hitzoneFactor);
  const elePart = Math.round(finalEleDamage * globalMult * tempoMult * hitzoneFactor);
  const totalDamage = rawPart + elePart;

  return {
    scenario,
    totalDamage,
    rawDamage: rawPart,
    elementDamage: elePart,
    effectiveRaw,
    effectiveElement,
    affinity: Math.round(clampedAffinity * 10) / 10,
    critMode,
    rawCritMultiplier: Math.round(rawCritMultiplier * 1000) / 1000,
    eleCritBonusDamage,
    globalMultiplier: Math.round(globalMult * 1000) / 1000,
    tempoMultiplier: Math.round(tempoMult * 1000) / 1000,
    hitzoneFactor: Math.round(hitzoneFactor * 1000) / 1000,
    weakspotUptime: Math.round(weakspotUptime * 100),
    elementMatchesTarget,
    contributions: activeContributions.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)),
    warnings: mechanicsWarnings,
  };
}

/**
 * Full transparent evaluation of a Monster Hunter Now build.
 * Computes BOTH Theoretical Max DPS and Real-World Expected DPS,
 * plus Comfort, Partbreak/Farm, and Status scores.
 */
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
  const profile = WEAPON_PROFILES[weapon.category] || WEAPON_PROFILES.LONG_SWORD;

  const maxRes = computeScenario(catalog, weapon, weaponSnap, agg, profile, config, 'max');
  const realRes = computeScenario(catalog, weapon, weaponSnap, agg, profile, config, 'real');

  const L = agg.levels;
  const eff = (id) => getSkillEffect(catalog, id, L[id] || 0);
  const inactiveSet = new Set(agg.inactiveSecrets.map((x) => x.skillId));

  // Comfort Score (0–100 scale, weapon-aware)
  let comfortPoints = 0;
  if (profile.needsLockOn && (L.LOCK_ON || 0) >= 1) comfortPoints += 22;
  if (L.DIVINE_BLESSING) comfortPoints += L.DIVINE_BLESSING * 7;
  if (L.HEALTH_BOOST) comfortPoints += L.HEALTH_BOOST * 5;
  if (L.GUTS) comfortPoints += 12 + L.GUTS * 2;
  if (L.EARPLUGS) comfortPoints += L.EARPLUGS * 6;
  if (L.EVADE_EXTENDER) comfortPoints += L.EVADE_EXTENDER * 6;
  if (L.ARTFUL_DODGER) comfortPoints += L.ARTFUL_DODGER * 6;
  if ((L.BUBBLY_DANCE || 0) >= 3) comfortPoints += 18;
  if (L.GUARD && profile.guardUptime > 0) comfortPoints += L.GUARD * 5;
  if (L.BLOODBLIGHT_CLOAK) comfortPoints += 10;
  if (L.DISABLE_PERFECT_EVADE) comfortPoints -= 16;
  if (L.HEROICS) comfortPoints -= 15;
  if (weapon.category === 'BOW' && (L.FOCUS || 0) >= 3) comfortPoints += 20;
  if (weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') {
    const reqRec = weapon.spec?.reqRecoil ?? 2;
    const reqRel = weapon.spec?.reqReload ?? 2;
    if ((L.RECOIL_DOWN || 0) >= reqRec && (L.RELOAD_SPEED || 0) >= reqRel) comfortPoints += 25;
  }
  const comfortScore = Math.max(0, Math.min(100, comfortPoints));

  // Partbreak / Farm Score
  const pbPct = L.PARTBREAKER ? (eff('PARTBREAKER')[0] || 0) / 100 : 0;
  const pbSecPct = (!inactiveSet.has('PART_BREAKER_SECRET') && L.PART_BREAKER_SECRET) ? (eff('PART_BREAKER_SECRET')[0] || 0) / 100 : 0;
  const spPbPct = L.PART_BREAK_SPECIAL_BOOST ? ((eff('PART_BREAK_SPECIAL_BOOST')[0] || 0) / 100) * profile.spShare : 0;
  const lockOnPartFactor = (profile.needsLockOn && (L.LOCK_ON || 0) >= 1) ? 1.18 : 1.0;
  const partbreakMultiplier = Math.round((1 + pbPct + pbSecPct + spPbPct) * lockOnPartFactor * 1000) / 1000;
  const farmScore = Math.round(realRes.totalDamage * partbreakMultiplier);

  // Status Score
  let statusScore = realRes.totalDamage;
  if (STATUS_TYPES.includes(weapon.element)) {
    const stAtkSk = STATUS_TO_ATTACK_SKILL[weapon.element];
    const stAdd = (stAtkSk && L[stAtkSk]) ? (eff(stAtkSk)[0] || 0) : 0;
    const ssa = L.ABNORMAL_STATUS_ENHANCEMENT ? (eff('ABNORMAL_STATUS_ENHANCEMENT')[0] || 0) / 100 : 0;
    const elderBonus = (weapon.element === 'BLAST' && L.TEOSTRA_BLESS) ? (eff('TEOSTRA_BLESS')[0] || 0) / 100
      : (weapon.element === 'POISON' && L.CHAMELEOS_POISON) ? (eff('CHAMELEOS_POISON')[0] || 0) / 100
      : 0;
    const buildupFactor = 1 + ((stAdd / Math.max(250, weaponSnap.elementAttack || 300)) * 0.25) + ssa * 0.18 + elderBonus * 0.35;
    statusScore = Math.round(realRes.totalDamage * buildupFactor);
  }

  return {
    weaponId: weapon.id,
    weaponCategory: weapon.category,
    weaponElement: weapon.element,
    weaponGrade: weaponSnap.grade,
    armorGrade,
    profile,
    skills: agg.list,
    skillLevels: agg.levels,
    totalDefense: agg.totalDefense,
    totalDriftSlots: agg.totalDriftSlots,
    appliedDriftsmelts: agg.appliedDriftsmelts,
    inactiveSecrets: agg.inactiveSecrets,
    maxDps: maxRes,
    realDps: realRes,
    comfortScore,
    partbreakMultiplier,
    farmScore,
    statusScore,
    assumptions: {
      styleBonusApplied: weapon.styleCustomizable && Boolean(config.styleAttackBonus || config.styleElementBonus || config.styleAffinityBonus),
      hitzoneModel: 'Standard-Schwachstelle (Max: 100%, Real: Waffen-/Lock-On-abhängig)',
      elementModel: maxRes.elementMatchesTarget ? 'Elementschwäche aktiv (100%)' : 'Keine Elementschwäche (0%)',
      driftsmeltCount: agg.appliedDriftsmelts.length,
    },
  };
}
