import {
  SLOT_ORDER,
  WEAPON_PROFILES,
  evaluateBuild,
  getWeaponAtGrade,
} from './engine.js';
import {
  OPTIMIZATION_MODES,
  optimizeBuilds,
  recommendWeaponsForTarget,
} from './optimizer.js';
import {
  VALID_VERIFICATION_STATUSES,
  TERMINATION_REASONS,
  assessBuildVerification,
} from './verification.js';
import {
  computeConfigHash,
  validateCheckpoint,
} from './checkpoint.js';
import { initHorizontalNav } from './hscroll.js';

const SLOT_LABELS = {
  WEAPON: { de: 'Waffe', en: 'Weapon' },
  HEAD: { de: 'Kopf', en: 'Head' },
  CHEST: { de: 'Brust', en: 'Chest' },
  ARMS: { de: 'Arme', en: 'Arms' },
  WAIST: { de: 'Taille', en: 'Waist' },
  LEGS: { de: 'Beine', en: 'Legs' },
};

const ELEMENT_META = {
  ALL: { de: 'Alle', en: 'All', color: '#e5b85b' },
  FIRE: { de: 'Feuer', en: 'Fire', color: '#fb923c' },
  WATER: { de: 'Wasser', en: 'Water', color: '#38bdf8' },
  THUNDER: { de: 'Donner', en: 'Thunder', color: '#facc15' },
  ICE: { de: 'Eis', en: 'Ice', color: '#67e8f9' },
  DRAGON: { de: 'Drache', en: 'Dragon', color: '#c084fc' },
  BLAST: { de: 'Explosion', en: 'Blast', color: '#fb7185' },
  POISON: { de: 'Gift', en: 'Poison', color: '#a855f7' },
  PARALYSIS: { de: 'Lähmung', en: 'Paralysis', color: '#fde047' },
  SLEEP: { de: 'Schlaf', en: 'Sleep', color: '#818cf8' },
  NO_ELEMENT: { de: 'Rohschaden', en: 'Raw', color: '#cbd5e1' },
};

const VERIFICATION_LABELS = {
  RECHNERISCH_OPTIMAL: { de: '✓ Rechnerisch optimal', en: '✓ Provably Optimal' },
  RECHNERISCH_GEPRUEFT: { de: '✓ Rechnerisch geprüft', en: '✓ Calculation Verified' },
  TEILWEISE_GEPRUEFT: { de: '◐ Teilweise geprüft', en: '◐ Partially Searched' },
  EXTERN_VALIDIERT: { de: '✓ Extern validiert', en: '✓ Externally Validated' },
  COMMUNITY_BESTAETIGT: { de: '✓ Community-bestätigt', en: '✓ Community Confirmed' },
  NICHT_GEPRUEFT: { de: '○ Nicht geprüft', en: '○ Unverified' },
  VERALTET: { de: '⚠ Veraltet', en: '⚠ Outdated' },
};

const state = {
  catalog: null,
  builds: [],
  syncLog: [],
  auditReport: null,
  tab: 'builds',
  bodyType: localStorage.getItem('mhn_bodyType') || 'm',
  lang: localStorage.getItem('mhn_lang') || 'de',
  onlyFavs: false,
  favs: new Set(JSON.parse(localStorage.getItem('mhn_favs') || '[]')),
  ownedArmors: new Set(JSON.parse(localStorage.getItem('mhn_ownedArmors') || '[]')),
  // Meta-Sets filters
  weaponCategory: 'ALL',
  modeFilter: 'ALL',
  elementFilter: 'ALL',
  verificationFilter: 'ALL',
  buildQuery: '',
  buildSort: 'default',
  // Optimizer state
  optCategory: 'LONG_SWORD',
  optMonster: '',
  optWeapon: '',
  optMode: 'REAL_DPS',
  optWeaponGrade: 10,
  optArmorGrade: 8,
  optDriftMode: 'none',
  optCustomDrifts: ['', '', '', '', ''],
  optLastResults: [],
  optWorker: null,
  optRunSeq: 0,
  optInterimResults: null,
  optCheckpoint: null,
  optRunning: false,
  optWeaponQuery: '',
  hscrollControllers: [],
  // Compare tray (up to 3 build snapshots)
  compareList: [],
  // Catalog filters
  catalogType: 'weapons',
  catalogSub: 'ALL',
  catalogMonster: 'ALL',
  catalogElement: 'ALL',
  catalogQuery: '',
  catalogLimit: 60,
  // Registry of rendered builds by key for modal/compare/share actions
  buildRegistry: new Map(),
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString(state.lang === 'en' ? 'en-US' : 'de-DE');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 2600);
}

function getDisplayNames(item) {
  if (state.lang === 'en') return { primary: item.nameEn, secondary: '' };
  if (state.lang === 'both') {
    return { primary: item.nameDe, secondary: item.nameEn !== item.nameDe ? item.nameEn : '' };
  }
  return { primary: item.nameDe, secondary: '' };
}

function getForgeName(weapon) {
  return state.lang === 'en' ? (weapon.forgeNameEn || '') : (weapon.forgeNameDe || '');
}

function getSkillName(skillId) {
  const sk = state.catalog?.skills?.[skillId];
  if (!sk) return skillId;
  return state.lang === 'en' ? sk.nameEn : sk.nameDe;
}

function getMonsterName(monsterId) {
  if (!monsterId) return '';
  const m = state.catalog?.monsters?.[monsterId];
  return m ? (state.lang === 'en' ? m.nameEn : m.nameDe) : '';
}

function getSlotLabel(slot) {
  return SLOT_LABELS[slot]?.[state.lang === 'en' ? 'en' : 'de'] || slot;
}

function getElementLabel(el) {
  return ELEMENT_META[el]?.[state.lang === 'en' ? 'en' : 'de'] || el;
}

function getArmorImage(armor) {
  return state.bodyType === 'f' ? (armor.fImageUrl || armor.mImageUrl) : (armor.mImageUrl || armor.fImageUrl);
}

function saveFavs() {
  localStorage.setItem('mhn_favs', JSON.stringify([...state.favs]));
  document.getElementById('favCount').textContent = state.favs.size;
}

function saveOwnedArmors() {
  localStorage.setItem('mhn_ownedArmors', JSON.stringify([...state.ownedArmors]));
  const lbl = document.getElementById('ownedCountLabel');
  if (lbl) lbl.textContent = state.ownedArmors.size;
}

function syncHeaderControls() {
  document.querySelectorAll('[data-body]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.body === state.bodyType);
  });
  document.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lang === state.lang);
  });
  const favBtn = document.getElementById('favToggleBtn');
  favBtn.classList.toggle('active', state.onlyFavs);
  favBtn.setAttribute('aria-pressed', String(state.onlyFavs));
  document.getElementById('favCount').textContent = state.favs.size;
  const lbl = document.getElementById('ownedCountLabel');
  if (lbl) lbl.textContent = state.ownedArmors.size;
}

// ==================== SHARED VISUAL TILE & BUILD CARD ====================
function renderGearTile({ type, item, slotLabel, isWeapon = false }) {
  const names = getDisplayNames(item);
  const imgUrl = isWeapon ? item.imageUrl : getArmorImage(item);
  const monster = item.monsterId ? state.catalog.monsters[item.monsterId] : null;
  const monsterName = monster
    ? (state.lang === 'en' ? monster.nameEn : monster.nameDe)
    : (state.lang === 'en' ? item.seriesEn : item.seriesDe);
  const forgeName = isWeapon ? getForgeName(item) : '';
  const elColor = isWeapon ? (ELEMENT_META[item.element]?.color || '#e5b85b') : '';
  const isOwned = !isWeapon && state.ownedArmors.has(item.id);

  return `
    <button type="button" class="gear-tile ${isWeapon ? 'is-weapon' : ''} ${isOwned ? 'is-owned' : ''}" data-inspect-type="${type}" data-inspect-id="${esc(item.id)}" ${isWeapon ? `style="border-color:${elColor}55"` : ''}>
      <div class="tile-top">
        <span class="slot-label">${esc(slotLabel)}</span>
        ${monster?.iconUrl ? `<img class="monster-mini" src="${esc(monster.iconUrl)}" alt="${esc(monsterName)}" loading="lazy" />` : ''}
      </div>
      <div class="tile-visual">
        <img src="${esc(imgUrl)}" alt="${esc(names.primary)}" loading="lazy" decoding="async" />
      </div>
      <div class="tile-name">${esc(names.primary)}</div>
      ${names.secondary ? `<div class="tile-name-alt">${esc(names.secondary)}</div>` : ''}
      ${forgeName ? `<div class="tile-forge">${state.lang === 'en' ? 'Forge:' : 'Schmieden:'} ${esc(forgeName)}</div>` : ''}
      <div class="tile-monster">${esc(monsterName || 'Monster Hunter Now')}</div>
    </button>
  `;
}

function getTierBadgeClass(tag) {
  const t = (tag || '').toUpperCase();
  if (t.includes('VERALTET') || t.includes('OUTDATED')) return 'outdated';
  if (t.includes('S+')) return '';
  if (t.startsWith('OPTIMAL')) return 'optimal';
  if (t.startsWith('KANDIDAT') || t.startsWith('CANDIDATE')) return 'candidate';
  if (t.startsWith('GEPRÜFT') || t.startsWith('CHECKED')) return 'checked';
  if (t.includes('FARM')) return 'farm';
  if (t.includes('COMFORT')) return 'comfort';
  if (t.includes('BEGINNER')) return 'beginner';
  if (t.includes('MAX DPS')) return 'maxdps';
  return 's';
}

function getVerificationBadgeClass(status) {
  if (status === 'RECHNERISCH_OPTIMAL' || status === 'EXTERN_VALIDIERT' || status === 'COMMUNITY_BESTAETIGT') return 'badge-verified';
  if (status === 'RECHNERISCH_GEPRUEFT') return 'badge-approx';
  if (status === 'TEILWEISE_GEPRUEFT') return 'badge-partial';
  if (status === 'VERALTET') return 'badge-outdated';
  return 'badge-meta-none';
}

function renderBuildCard(b, opts = {}) {
  const key = b.registryKey || b.id;
  state.buildRegistry.set(key, b);

  const w = state.catalog.weapons[b.weapon];
  const catMeta = state.catalog.weaponCategories[b.category];
  const catName = state.lang === 'en' ? catMeta.en : catMeta.de;
  const elMeta = ELEMENT_META[b.element] || ELEMENT_META.NO_ELEMENT;
  const isFav = state.favs.has(b.id);
  const inCompare = state.compareList.some((x) => x.key === key);

  const ev = b._eval || evaluateBuild(state.catalog, {
    weaponId: b.weapon,
    armorIds: b.armor,
    weaponGrade: b.weaponGrade || 10,
    armorGrade: b.armorGrade || 8,
    driftsmelts: b.driftsmelts || [],
    targetMonsterId: b.targetMonsterId || null,
    styleAttackBonus: b.styleAttackBonus || 0,
    styleElementBonus: b.styleElementBonus || 0,
    styleAffinityBonus: b.styleAffinityBonus || 0,
  });
  b._eval = ev;

  const status = VALID_VERIFICATION_STATUSES.includes(b.verificationStatus) ? b.verificationStatus : 'NICHT_GEPRUEFT';
  const verLabel = VERIFICATION_LABELS[status]?.[state.lang === 'en' ? 'en' : 'de'] || status;
  const isOptimal = status === 'RECHNERISCH_OPTIMAL' && b.isProvablyOptimal === true && b.optimalityGapPct === 0;
  const gapVal = typeof b.optimalityGapPct === 'number' ? b.optimalityGapPct : b.searchMeta?.optimalityGapPct;
  const gapSuffix = isOptimal
    ? (state.lang === 'en' ? ' · Gap 0.00%' : ' · Lücke 0,00 %')
    : (typeof gapVal === 'number'
      ? (state.lang === 'en' ? ` · Gap ≤ ${gapVal.toFixed(2)}%` : ` · Lücke ≤ ${gapVal.toFixed(2)} %`)
      : (status === 'TEILWEISE_GEPRUEFT' ? (state.lang === 'en' ? ' · Gap open' : ' · Lücke offen') : ''));

  const displayTag = state.lang === 'en' ? (b.tagEn || b.tagDe) : b.tagDe;
  const certaintyText = state.lang === 'en'
    ? (b.certaintyStatementEn || (isOptimal
        ? 'Mathematically optimal within the documented search space and calculation conditions.'
        : 'Best result found so far – optimality not yet proven.'))
    : (b.certaintyStatementDe || (isOptimal
        ? 'Mathematisch optimal innerhalb des dokumentierten Suchraums und der verwendeten Berechnungsbedingungen.'
        : 'Bestes bisher gefundenes Ergebnis – Optimalität noch nicht nachgewiesen.'));

  const hasExtVal = Boolean(b.validationFlags?.externallyValidated);
  const metaStatus = b.metaEvidence?.status || 'NICHT_NACHGEWIESEN';
  const inactiveSet = new Set(ev.inactiveSecrets.map((x) => x.skillId));

  const weaponTile = renderGearTile({
    type: 'weapon',
    item: w,
    slotLabel: `${getSlotLabel('WEAPON')} G${ev.weaponGrade}`,
    isWeapon: true,
  });

  const armorTiles = SLOT_ORDER.map((slot) =>
    renderGearTile({
      type: 'armor',
      item: state.catalog.armors[b.armor[slot]],
      slotLabel: getSlotLabel(slot),
      isWeapon: false,
    })
  ).join('');

  const topSkills = ev.skills
    .slice(0, 8)
    .map((s) => {
      const isMax = s.level >= s.maxLevel;
      const isInactive = inactiveSet.has(s.id);
      return `
        <span class="skill-pill ${isInactive ? 'is-inactive' : isMax ? 'is-max' : ''}" title="${isInactive ? 'Basis-Skill Stufe 5 fehlt' : ''}">
          <span>${esc(getSkillName(s.id))}</span>
          <span class="skill-lvl">St. ${s.level}</span>
        </span>
      `;
    })
    .join('');

  const driftCounts = {};
  for (const d of ev.appliedDriftsmelts) driftCounts[d] = (driftCounts[d] || 0) + 1;
  const driftPills = Object.entries(driftCounts)
    .map(([id, cnt]) => `<span class="skill-pill is-drift">💎 ${esc(getSkillName(id))} ×${cnt}</span>`)
    .join('');

  return `
    <article class="build-card ${opts.rank === 1 ? 'is-rank-1' : ''}" data-verification-status="${esc(status)}">
      <div class="build-header">
        <div class="build-title-wrap">
          <div class="build-badges">
            <span class="badge badge-tier ${getTierBadgeClass(displayTag)}">${esc(displayTag)}</span>
            <span class="badge badge-cat">${esc(catName)}</span>
            <span class="badge badge-el">
              <span class="el-dot" style="background:${elMeta.color}"></span>
              ${esc(getElementLabel(b.element))}
            </span>
            <span class="badge ${getVerificationBadgeClass(status)}">${esc(verLabel + gapSuffix)}</span>
            ${hasExtVal ? `<span class="badge badge-verified">✓ Extern validiert</span>` : ''}
            ${metaStatus === 'NICHT_NACHGEWIESEN' ? `<span class="badge badge-meta-none" title="Kein unabhängiger externer Community-META-Nachweis hinterlegt">${state.lang === 'en' ? 'No ext. META proof' : 'Kein ext. META-Nachweis'}</span>` : ''}
            ${ev.inactiveSecrets.length ? `<span class="badge badge-warn">⚠ ${ev.inactiveSecrets.length} inakt. Geheimnis</span>` : ''}
            ${ev.blockedSkills?.length ? `<span class="badge badge-warn">⚠ ${ev.blockedSkills.length} Skill-Konflikt</span>` : ''}
          </div>
          <h2 class="build-title">${esc(state.lang === 'en' ? b.titleEn : b.titleDe)}</h2>
          <p class="build-focus">${esc(state.lang === 'en' ? b.focusEn : b.focusDe)}</p>
          <p class="build-certainty ${isOptimal ? 'is-optimal' : 'is-partial'}">${esc(certaintyText)}</p>
        </div>
        <button type="button" class="build-fav-btn ${isFav ? 'active' : ''}" data-fav-id="${esc(b.id)}" aria-label="Als Favorit merken" title="Set merken">★</button>
      </div>

      <div class="build-metrics-bar">
        <span class="metric-chip metric-real" title="Modellierter Praxis-DPS (kein gemessener DPS)">Praxis-DPS (mod.): <strong>${fmtNum(ev.customDps ? ev.customDps.totalDamage : ev.realDps.totalDamage)}</strong></span>
        <span class="metric-chip metric-max" title="Theoretischer Maximaler DPS">Max-DPS (theor.): <strong>${fmtNum(ev.maxDps.totalDamage)}</strong></span>
        <span class="metric-chip">Affinität: <strong>${ev.realDps.affinity > 0 ? '+' : ''}${ev.realDps.affinity}%</strong></span>
        <span class="metric-chip metric-comfort">Komfort: <strong>${ev.comfortScore}/100</strong></span>
        ${b.categoryMode === 'FARM' ? `<span class="metric-chip">Teilebruch: <strong>×${ev.partbreakMultiplier.toFixed(2)}</strong></span>` : ''}
        ${typeof opts.diffRealPct === 'number' && opts.rank > 1 ? `<span class="metric-chip metric-delta">vs #1: <strong>${opts.diffRealPct > 0 ? '+' : ''}${opts.diffRealPct}%</strong></span>` : ''}
        <div class="build-actions">
          <button type="button" class="btn-ghost" data-analyze-key="${esc(key)}">📊 Analyse</button>
          <button type="button" class="btn-ghost ${inCompare ? 'active' : ''}" data-compare-key="${esc(key)}">⚖️ ${inCompare ? 'Im Vergleich' : 'Vergleich'}</button>
          <button type="button" class="btn-ghost" data-share-key="${esc(key)}">🔗 Teilen</button>
        </div>
      </div>

      <div class="gear-grid">
        ${weaponTile}
        ${armorTiles}
      </div>

      <div class="build-skills">
        ${topSkills}
        ${driftPills}
      </div>
    </article>
  `;
}

function initAllHorizontalNavs() {
  for (const ctrl of state.hscrollControllers) ctrl.destroy();
  state.hscrollControllers = [];
  for (const id of ['mainTabsWrap', 'weaponCategoryWrap', 'modeFilterWrap', 'elementFilterWrap', 'verificationFilterWrap']) {
    const el = document.getElementById(id);
    if (el) state.hscrollControllers.push(initHorizontalNav(el, { itemSelector: 'button.chip, button.tab-btn' }));
  }
}

function updateAllHorizontalNavs() {
  for (const ctrl of state.hscrollControllers) ctrl.update();
}

function syncStripSelection(stripId, dataAttr, activeValue) {
  const strip = document.getElementById(stripId);
  if (!strip) return;
  strip.querySelectorAll('button.chip').forEach((btn) => {
    const isSel = btn.dataset[dataAttr] === activeValue;
    btn.classList.toggle('active', isSel);
    btn.setAttribute('aria-selected', String(isSel));
    btn.setAttribute('tabindex', isSel ? '0' : '-1');
  });
}

// ==================== TAB 1: META-SETS ====================
function renderWeaponCategoryStrip() {
  const strip = document.getElementById('weaponCategoryStrip');
  const cats = state.catalog.weaponCategories;
  const counts = {};
  for (const b of state.builds) counts[b.category] = (counts[b.category] || 0) + 1;

  const items = [
    { id: 'ALL', label: state.lang === 'en' ? 'All 14 Classes' : 'Alle 14 Klassen', count: state.builds.length },
    ...Object.entries(cats).map(([id, meta]) => ({
      id,
      label: state.lang === 'en' ? meta.en : meta.de,
      count: counts[id] || 0,
    })),
  ];

  const prevScroll = strip.scrollLeft;
  strip.innerHTML = items
    .map((c) => {
      const isAct = state.weaponCategory === c.id;
      return `
        <button type="button" class="chip ${isAct ? 'active' : ''}" data-cat="${esc(c.id)}" role="tab" aria-selected="${isAct}" tabindex="${isAct ? '0' : '-1'}">
          <span>${esc(c.label)}</span>
          <span class="chip-count">${c.count}</span>
        </button>
      `;
    })
    .join('');
  strip.scrollLeft = prevScroll;
  updateAllHorizontalNavs();
}

function renderModeFilterStrip() {
  const strip = document.getElementById('modeFilterStrip');
  const counts = {};
  for (const b of state.builds) counts[b.categoryMode] = (counts[b.categoryMode] || 0) + 1;

  const items = [
    { id: 'ALL', label: state.lang === 'en' ? 'All Categories' : 'Alle Kategorien', count: state.builds.length },
    ...Object.values(OPTIMIZATION_MODES).map((m) => ({
      id: m.id,
      label: `${m.code}. ${state.lang === 'en' ? m.nameEn : m.nameDe}`,
      count: counts[m.id] || 0,
    })),
  ];

  const prevScroll = strip.scrollLeft;
  strip.innerHTML = items
    .map((m) => {
      const isAct = state.modeFilter === m.id;
      return `
        <button type="button" class="chip ${isAct ? 'active' : ''}" data-mode="${esc(m.id)}" role="tab" aria-selected="${isAct}" tabindex="${isAct ? '0' : '-1'}">
          <span>${esc(m.label)}</span>
          <span class="chip-count">${m.count}</span>
        </button>
      `;
    })
    .join('');
  strip.scrollLeft = prevScroll;
  updateAllHorizontalNavs();
}

function renderElementFilterStrip() {
  const strip = document.getElementById('elementFilterStrip');
  const order = ['ALL', 'FIRE', 'WATER', 'THUNDER', 'ICE', 'DRAGON', 'BLAST', 'POISON', 'PARALYSIS', 'NO_ELEMENT'];
  const prevScroll = strip.scrollLeft;
  strip.innerHTML = order
    .map((el) => {
      const m = ELEMENT_META[el];
      const isAct = state.elementFilter === el;
      return `
        <button type="button" class="chip ${isAct ? 'active' : ''}" data-el="${esc(el)}" role="tab" aria-selected="${isAct}" tabindex="${isAct ? '0' : '-1'}">
          ${el !== 'ALL' ? `<span class="el-dot" style="background:${m.color}" aria-hidden="true"></span>` : ''}
          <span>${esc(state.lang === 'en' ? m.en : m.de)}</span>
        </button>
      `;
    })
    .join('');
  strip.scrollLeft = prevScroll;
  updateAllHorizontalNavs();
}

function renderVerificationFilterStrip() {
  const strip = document.getElementById('verificationFilterStrip');
  if (!strip) return;
  const counts = {};
  for (const b of state.builds) {
    const st = b.verificationStatus || 'NICHT_GEPRUEFT';
    counts[st] = (counts[st] || 0) + 1;
  }
  const items = [
    { id: 'ALL', label: state.lang === 'en' ? 'All Statuses' : 'Alle Status', count: state.builds.length },
    ...VALID_VERIFICATION_STATUSES
      .filter((st) => (counts[st] || 0) > 0 || st === 'RECHNERISCH_OPTIMAL' || st === 'TEILWEISE_GEPRUEFT')
      .map((st) => ({
        id: st,
        label: VERIFICATION_LABELS[st]?.[state.lang === 'en' ? 'en' : 'de'] || st,
        count: counts[st] || 0,
      })),
  ];
  const prevScroll = strip.scrollLeft;
  strip.innerHTML = items
    .map((x) => {
      const isAct = state.verificationFilter === x.id;
      return `
        <button type="button" class="chip ${isAct ? 'active' : ''}" data-ver="${esc(x.id)}" role="tab" aria-selected="${isAct}" tabindex="${isAct ? '0' : '-1'}">
          <span>${esc(x.label)}</span>
          <span class="chip-count">${x.count}</span>
        </button>
      `;
    })
    .join('');
  strip.scrollLeft = prevScroll;
  updateAllHorizontalNavs();
}

function matchesBuildQuery(build, q) {
  if (!q) return true;
  const w = state.catalog.weapons[build.weapon];
  const parts = [
    build.titleDe, build.titleEn, build.focusDe, build.focusEn, build.tagDe,
    w.nameDe, w.nameEn, w.forgeNameDe, w.forgeNameEn,
    getMonsterName(w.monsterId),
    state.catalog.weaponCategories[build.category]?.de,
    state.catalog.weaponCategories[build.category]?.en,
  ];
  for (const slot of SLOT_ORDER) {
    const a = state.catalog.armors[build.armor[slot]];
    parts.push(a.nameDe, a.nameEn, getMonsterName(a.monsterId));
  }
  for (const s of build.computedSkills || []) {
    const sk = state.catalog.skills[s.id];
    if (sk) parts.push(sk.nameDe, sk.nameEn);
  }
  return parts.join(' ').toLowerCase().includes(q);
}

function computeGlobalBuildStats(builds) {
  const counts = {};
  for (const st of VALID_VERIFICATION_STATUSES) counts[st] = 0;
  const gaps = [];
  let totalComputeMs = 0;
  let resumedCount = 0;
  let completedCount = 0;
  let extValCount = 0;
  let commConfCount = 0;

  for (const b of builds) {
    const st = VALID_VERIFICATION_STATUSES.includes(b.verificationStatus) ? b.verificationStatus : 'NICHT_GEPRUEFT';
    counts[st]++;
    if (typeof b.optimalityGapPct === 'number') gaps.push(b.optimalityGapPct);
    totalComputeMs += b.searchDurationMs || b.searchMeta?.cumulativeDurationMs || b.searchMeta?.elapsedMs || 0;
    if ((b.resumeCount || b.searchMeta?.resumeCount || 0) > 0) resumedCount++;
    if (b.searchCompleted) completedCount++;
    if (b.validationFlags?.externallyValidated) extValCount++;
    if (b.validationFlags?.communityConfirmed) commConfCount++;
  }

  gaps.sort((a, b) => a - b);
  const avgGap = gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 100) / 100 : null;
  const medianGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : null;
  return {
    total: builds.length,
    counts,
    extValCount,
    commConfCount,
    completedCount,
    resumedCount,
    totalComputeMs,
    minGap: gaps[0] ?? null,
    medianGap,
    avgGap,
    maxGap: gaps[gaps.length - 1] ?? null,
  };
}

function renderGlobalSummaryBar() {
  const bar = document.getElementById('buildsGlobalSummary');
  if (!bar || !state.builds.length) return;
  const s = computeGlobalBuildStats(state.builds);
  bar.innerHTML = `
    <span><strong>${s.total}</strong> Builds gesamt</span>
    <span class="stat-pill-ok">✓ Optimal (0,00 %): <strong>${s.counts.RECHNERISCH_OPTIMAL}</strong></span>
    <span class="stat-pill-partial">◐ Teilweise geprüft: <strong>${s.counts.TEILWEISE_GEPRUEFT}</strong></span>
    <span>✓ Geprüft: <strong>${s.counts.RECHNERISCH_GEPRUEFT}</strong></span>
    <span>Extern / Community: <strong>${s.extValCount} / ${s.commConfCount}</strong></span>
    <span>Lücke: Ø <strong>${s.avgGap != null ? `${s.avgGap.toFixed(2)} %` : '—'}</strong> · Median <strong>${s.medianGap != null ? `${s.medianGap.toFixed(2)} %` : '—'}</strong></span>
    <span>Fortgesetzt: <strong>${s.resumedCount}</strong> · Rechenzeit: <strong>${(s.totalComputeMs / 1000).toFixed(1)} s</strong></span>
  `;
}

function renderBuilds() {
  const grid = document.getElementById('buildsGrid');
  const q = state.buildQuery.trim().toLowerCase();

  let filtered = state.builds.filter((b) => {
    if (state.onlyFavs && !state.favs.has(b.id)) return false;
    if (state.weaponCategory !== 'ALL' && b.category !== state.weaponCategory) return false;
    if (state.modeFilter !== 'ALL' && b.categoryMode !== state.modeFilter) return false;
    if (state.elementFilter !== 'ALL' && b.element !== state.elementFilter) return false;
    if (state.verificationFilter !== 'ALL' && (b.verificationStatus || 'NICHT_GEPRUEFT') !== state.verificationFilter) return false;
    return matchesBuildQuery(b, q);
  });

  if (state.buildSort === 'realDps') filtered = [...filtered].sort((a, b) => (b.metrics?.realDps || 0) - (a.metrics?.realDps || 0));
  else if (state.buildSort === 'maxDps') filtered = [...filtered].sort((a, b) => (b.metrics?.maxDps || 0) - (a.metrics?.maxDps || 0));
  else if (state.buildSort === 'comfort') filtered = [...filtered].sort((a, b) => (b.metrics?.comfortScore || 0) - (a.metrics?.comfortScore || 0));
  else if (state.buildSort === 'farm') filtered = [...filtered].sort((a, b) => (b.metrics?.farmScore || 0) - (a.metrics?.farmScore || 0));

  const hasAnyFilter =
    state.onlyFavs ||
    state.weaponCategory !== 'ALL' ||
    state.modeFilter !== 'ALL' ||
    state.elementFilter !== 'ALL' ||
    state.verificationFilter !== 'ALL' ||
    Boolean(q);
  const resetBtn = document.getElementById('resetFiltersBtn');
  if (resetBtn) resetBtn.classList.toggle('hidden', !hasAnyFilter);

  document.getElementById('buildsResultMeta').textContent =
    state.lang === 'en'
      ? `${filtered.length} of ${state.builds.length} Verified Sets`
      : `${filtered.length} von ${state.builds.length} geprüften Sets`;

  if (!filtered.length) {
    grid.innerHTML = `<div class="empty-state"><strong>Keine passenden Sets gefunden</strong><p>Filter zurücksetzen oder im Tab „Build-Optimizer“ dein individuelles Wunsch-Set berechnen.</p></div>`;
    return;
  }

  // Render first 40 cleanly for instant mobile FPS (with button to reveal rest if ALL selected)
  const cap = state.weaponCategory === 'ALL' && state.modeFilter === 'ALL' && !q ? 36 : filtered.length;
  const visible = filtered.slice(0, cap);
  let html = visible.map((b) => renderBuildCard(b)).join('');
  if (filtered.length > cap) {
    html += `<div class="load-more-wrap"><button type="button" class="btn-secondary" id="showAllBuildsBtn">Alle ${filtered.length} Sets anzeigen</button></div>`;
  }
  grid.innerHTML = html;

  const showAll = document.getElementById('showAllBuildsBtn');
  if (showAll) {
    showAll.addEventListener('click', () => {
      grid.innerHTML = filtered.map((b) => renderBuildCard(b)).join('');
    });
  }
}

// ==================== TAB 2: INTERACTIVE BUILD OPTIMIZER ====================
function initOptimizerControls() {
  const catSel = document.getElementById('optCategory');
  const monSel = document.getElementById('optMonster');
  const modeSel = document.getElementById('optMode');

  catSel.innerHTML = Object.entries(state.catalog.weaponCategories)
    .map(([id, m]) => `<option value="${esc(id)}">${esc(state.lang === 'en' ? m.en : m.de)}</option>`)
    .join('');
  catSel.value = state.optCategory;

  const monstersSorted = Object.values(state.catalog.monsters).sort((a, b) =>
    (state.lang === 'en' ? a.nameEn : a.nameDe).localeCompare(state.lang === 'en' ? b.nameEn : b.nameDe, 'de')
  );
  monSel.innerHTML = [
    `<option value="">Allgemein (Elementschwäche angenommen)</option>`,
    ...monstersSorted.map((m) => `<option value="${esc(m.id)}">${esc(state.lang === 'en' ? m.nameEn : m.nameDe)} (Schwäche: ${m.weakness.map(getElementLabel).join(', ') || '–'})</option>`),
  ].join('');
  monSel.value = state.optMonster;

  modeSel.innerHTML = Object.values(OPTIMIZATION_MODES)
    .map((m) => `<option value="${esc(m.id)}">${m.code}. ${esc(state.lang === 'en' ? m.nameEn : m.nameDe)}</option>`)
    .join('');
  modeSel.value = state.optMode;

  // Custom driftsmelt dropdowns (5 slots)
  const driftRow = document.getElementById('optCustomDriftsRow');
  const driftOpts = [
    `<option value="">— Leer —</option>`,
    ...state.catalog.driftsmeltPool.map((skId) => `<option value="${esc(skId)}">${esc(getSkillName(skId))}</option>`),
  ].join('');
  driftRow.innerHTML = [0, 1, 2, 3, 4]
    .map((i) => `<select data-drift-slot="${i}" aria-label="Driftsmelt Slot ${i + 1}">${driftOpts}</select>`)
    .join('');

  populateOptimizerWeapons();
  updateOptimizerHints();
}

function populateOptimizerWeapons() {
  const wSel = document.getElementById('optWeapon');
  const targetM = state.optMonster ? state.catalog.monsters[state.optMonster] : null;
  const q = (state.optWeaponQuery || '').trim().toLowerCase();
  const list = Object.values(state.catalog.weapons)
    .filter((w) => {
      if (w.category !== state.optCategory) return false;
      if (!q) return true;
      const hay = [w.nameDe, w.nameEn, w.forgeNameDe, w.forgeNameEn, getElementLabel(w.element), getMonsterName(w.monsterId)].join(' ').toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) => {
      const aWeak = targetM && targetM.weakness.includes(a.element) ? 1 : 0;
      const bWeak = targetM && targetM.weakness.includes(b.element) ? 1 : 0;
      if (aWeak !== bWeak) return bWeak - aWeak;
      return (b.attack + b.elementAttack) - (a.attack + a.elementAttack);
    });

  wSel.innerHTML = list.length
    ? list
        .map((w) => {
          const elLbl = getElementLabel(w.element);
          const star = targetM && targetM.weakness.includes(w.element) ? '★ ' : '';
          const name = state.lang === 'en' ? w.nameEn : w.nameDe;
          return `<option value="${esc(w.id)}">${star}${esc(name)} [${esc(elLbl)} · ATK ${w.attack}${w.elementAttack ? ` + ${w.elementAttack}` : ''} · ${w.critical}%]</option>`;
        })
        .join('')
    : `<option value="">Keine passenden Waffen gefunden</option>`;

  if (list.some((w) => w.id === state.optWeapon)) {
    wSel.value = state.optWeapon;
  } else if (list.length) {
    state.optWeapon = list[0].id;
    wSel.value = state.optWeapon;
  }
  updateOptimizerHints();
}

function updateOptimizerHints() {
  const m = state.optMonster ? state.catalog.monsters[state.optMonster] : null;
  document.getElementById('optMonsterInfo').textContent = m
    ? `Schwächen: ${m.weakness.map(getElementLabel).join(', ') || 'Keine'} · Zerstörbare Teile: ${(m.breakableParts || []).map((p) => p.name).join(', ') || 'Standard'}`
    : 'Wenn kein Monster gewählt ist, wird passende Elementschwäche angenommen.';

  const w = state.catalog.weapons[state.optWeapon];
  if (w) {
    const specParts = [];
    if (w.spec?.shellingType) specParts.push(`Schusstyp: ${w.spec.shellingType}`);
    if (w.spec?.phialType) specParts.push(`Phiole: ${w.spec.phialType}`);
    if (w.spec?.arrows) specParts.push(`Pfeile: ${w.spec.arrows.join(' → ')}`);
    if (w.spec?.ammo) specParts.push(`Empf. Rückstoß ${w.spec.reqRecoil} / Nachladen ${w.spec.reqReload}`);
    if (w.styleCustomizable) specParts.push('Waffenstil anpassbar');
    document.getElementById('optWeaponInfo').textContent =
      `${WEAPON_PROFILES[w.category]?.noteDe || ''}${specParts.length ? ` · ${specParts.join(' · ')}` : ''}`;
  }

  const modeMeta = OPTIMIZATION_MODES[state.optMode];
  document.getElementById('optModeHint').textContent = modeMeta ? (state.lang === 'en' ? modeMeta.descEn : modeMeta.descDe) : '';
}

function renderOptimizerResults(top3, sm, ctx) {
  const out = document.getElementById('optimizerResults');
  state.optLastResults = top3;
  const w = state.catalog.weapons[ctx.weaponId];
  const modeMeta = OPTIMIZATION_MODES[ctx.mode];

  const gapText = typeof sm.optimalityGapPct === 'number' ? `${sm.optimalityGapPct.toFixed(2)} %` : 'offen (abgebrochen)';
  const gapBadge = sm.isProvablyOptimal && sm.searchCompleted
    ? `<span class="badge badge-verified">✓ Rechnerisch optimal · Lücke 0,00 %</span>`
    : `<span class="badge badge-partial">◐ Teilweise geprüft · Lücke ${typeof sm.optimalityGapPct === 'number' ? `≤ ${sm.optimalityGapPct.toFixed(2)} %` : 'offen (abgebrochen)'}</span>`;

  const metaBanner = sm
    ? `<div class="info-box" style="margin-top:0">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px">
          <h3 style="margin:0">Mathematische Suchdiagnostik</h3>
          ${gapBadge}
        </div>
        <p>
          <strong>Aussage:</strong> ${esc(sm.isProvablyOptimal && sm.searchCompleted ? 'Mathematisch optimal innerhalb des dokumentierten Suchraums und der verwendeten Berechnungsbedingungen.' : 'Bestes bisher gefundenes Ergebnis – Optimalität noch nicht nachgewiesen.')}<br/>
          <strong>Verfahren:</strong> ${esc(sm.strategy)} · <strong>Abbruchgrund:</strong> ${esc(sm.terminationReason || (sm.isProvablyOptimal ? 'PROVEN_OPTIMAL' : 'TIME_LIMIT'))}<br/>
          <strong>Roh-Suchraum:</strong> ${fmtNum(sm.rawSpace)} → <strong>Verlustfreier Pareto-Raum:</strong> ${fmtNum(sm.paretoSpace)} →
          <strong>Bewertet:</strong> ${fmtNum(sm.evaluatedCount)} · <strong>Verlustfrei verworfen (B&amp;B):</strong> ${fmtNum(sm.prunedByBoundCount || 0)} · <strong>Offene Knoten:</strong> ${fmtNum(sm.openNodeCount ?? 0)}<br/>
          <strong>Untere Schranke (LB):</strong> ${fmtNum(sm.lowerBound)} · <strong>Obere Schranke (UB):</strong> ${sm.upperBound != null ? fmtNum(sm.upperBound) : '—'} ·
          <strong>Optimalitätslücke:</strong> ${gapText} · <strong>Kum. Rechenzeit:</strong> ${fmtNum(sm.cumulativeDurationMs ?? sm.elapsedMs)} ms · <strong>Fortsetzungen:</strong> ${sm.resumeCount ?? 0}
          ${ctx.useCustomCond ? ' · <strong>Modus 3 aktiv</strong>' : ''}
        </p>
      </div>`
    : '';

  const cardsHtml = top3
    .map((res) => {
      const ev = res.evaluation;
      const key = `opt-${res.rank}-${w.id}-${ctx.mode}`;
      const ver = assessBuildVerification({
        catalog: state.catalog,
        weaponId: w.id,
        armorIds: res.armorIds,
        driftsmelts: res.driftsmelts,
        mode: ctx.mode,
        evaluation: ev,
        searchMeta: res.rank === 1 ? sm : null,
      });
      const bObj = {
        id: key,
        registryKey: key,
        titleDe: `#${res.rank} ${ver.isProvablyOptimal ? 'Optimum' : 'Kandidat'} · ${w.nameDe}`,
        titleEn: `#${res.rank} ${ver.isProvablyOptimal ? 'Optimal' : 'Candidate'} · ${w.nameEn}`,
        tagDe: res.rank === 1 ? ver.tagDe : `#${res.rank} Alternative`,
        tagEn: res.rank === 1 ? ver.tagEn : `#${res.rank} Alternative`,
        categoryMode: ctx.mode,
        focusDe: `${modeMeta.nameDe} · Score: ${fmtNum(res.objectiveScore)}${res.rank > 1 ? ` (${res.diffRealPct}% Praxis-DPS vs #1)` : ''}`,
        focusEn: `${modeMeta.nameEn} · Score: ${fmtNum(res.objectiveScore)}`,
        weapon: w.id,
        category: w.category,
        element: w.element,
        weaponGrade: ctx.weaponGrade,
        armorGrade: ctx.armorGrade,
        armor: res.armorIds,
        driftsmelts: res.driftsmelts,
        targetMonsterId: ctx.targetMonsterId,
        styleAttackBonus: ctx.styleAttackBonus,
        styleElementBonus: ctx.styleElementBonus,
        styleAffinityBonus: ctx.styleAffinityBonus,
        ...ver,
        searchMeta: sm,
        _eval: ev,
      };
      return renderBuildCard(bObj, { rank: res.rank, diffRealPct: res.diffRealPct });
    })
    .join('');

  out.innerHTML = cardsHtml ? (metaBanner + cardsHtml) : `<div class="empty-state">Keine gültige Kombination für diese Einschränkungen gefunden.</div>`;
}

function ensureOptimizerWorker() {
  if (typeof Worker === 'undefined') return null;
  if (!state.optWorker) {
    try {
      state.optWorker = new Worker('./js/optimizer.worker.js', { type: 'module' });
      state.optWorker.postMessage({ type: 'INIT', catalog: state.catalog });
    } catch {
      state.optWorker = null;
    }
  }
  return state.optWorker;
}

function saveBrowserCheckpoint(cp) {
  state.optCheckpoint = cp || null;
  if (!cp) {
    try { localStorage.removeItem('mhn_opt_checkpoint_v5'); } catch {}
    return;
  }
  try {
    const serialized = JSON.stringify(cp);
    // Avoid exceeding localStorage 5MB quota on very large open heaps (still kept in-memory for session resume!)
    if (serialized.length < 2_200_000) {
      localStorage.setItem('mhn_opt_checkpoint_v5', serialized);
    }
  } catch {
    // Quota exceeded: in-memory state.optCheckpoint remains fully resumable!
  }
}

function loadBrowserCheckpoint() {
  if (state.optCheckpoint) return state.optCheckpoint;
  try {
    const raw = localStorage.getItem('mhn_opt_checkpoint_v5');
    if (raw) {
      state.optCheckpoint = JSON.parse(raw);
      return state.optCheckpoint;
    }
  } catch {}
  return null;
}

function buildCurrentOptimizerCtx() {
  const requiredSkills = {};
  document.querySelectorAll('#optComfortChecks input:checked').forEach((cb) => {
    const [id, lvl] = cb.value.split(':');
    requiredSkills[id] = Number(lvl);
  });

  const driftsmelts = state.optDriftMode === 'custom'
    ? [...document.querySelectorAll('[data-drift-slot]')].map((s) => s.value).filter(Boolean)
    : [];

  const useOwnedOnly = document.getElementById('optUseOwnedOnly').checked && state.ownedArmors.size >= 5;
  const styleAttackBonus = Number(document.getElementById('optStyleAtk').value) || 0;
  const styleElementBonus = Number(document.getElementById('optStyleEle').value) || 0;
  const styleAffinityBonus = Number(document.getElementById('optStyleAff').value) || 0;

  const useCustomCond = document.getElementById('optUseCustomCond')?.checked;
  const customConditions = useCustomCond
    ? {
        weakspotRate: (Number(document.getElementById('optCondWeakspot').value) || 75) / 100,
        skillUptimeScale: (Number(document.getElementById('optCondUptime').value) || 100) / 100,
        fightDurationSec: Number(document.getElementById('optCondTime').value) || 75,
        remainingHpPct: Number(document.getElementById('optCondHp').value) || 85,
        partBreakTimeSec: Number(document.getElementById('optCondBreak').value) || 32,
        statusProcs: Number(document.getElementById('optCondStatus').value) || 1,
        monsterRoars: Boolean(document.getElementById('optCondRoar').checked),
      }
    : null;

  const budget = document.getElementById('optSearchBudget')?.value || 'deep';
  const maxBnbNodes = budget === 'fast' ? 4000 : budget === 'exact' ? 120_000 : 20_000;
  const maxBnbMs = budget === 'fast' ? 800 : budget === 'exact' ? 10_000 : 2500;

  return {
    weaponId: state.optWeapon,
    mode: state.optMode,
    weaponGrade: Number(state.optWeaponGrade),
    armorGrade: Number(state.optArmorGrade),
    targetMonsterId: state.optMonster || null,
    requiredSkills,
    driftsmelts,
    autoDriftsmelt: state.optDriftMode === 'auto',
    ownedArmorIds: useOwnedOnly ? [...state.ownedArmors] : null,
    styleAttackBonus,
    styleElementBonus,
    styleAffinityBonus,
    customConditions,
    useCustomCond,
    maxBnbNodes,
    maxBnbMs,
  };
}

function updateResumeButtonVisibility() {
  const btn = document.getElementById('resumeOptimizerBtn');
  if (!btn || !state.catalog || !state.optWeapon) return;
  const cp = loadBrowserCheckpoint();
  if (!cp || cp.searchCompleted || !cp.openNodeCount) {
    btn.classList.add('hidden');
    return;
  }
  const ctx = buildCurrentOptimizerCtx();
  const w = state.catalog.weapons?.[ctx.weaponId];
  const req = { ...ctx.requiredSkills };
  if (w && (w.category === 'LIGHT_BOWGUN' || w.category === 'HEAVY_BOWGUN') && ctx.mode !== 'MAX_DPS') {
    const reqRec = w.spec?.reqRecoil ?? 0;
    const reqRel = w.spec?.reqReload ?? 0;
    if (reqRec > 0 && !req.RECOIL_DOWN) req.RECOIL_DOWN = Math.min(reqRec, ctx.armorGrade <= 6 ? 2 : reqRec);
    if (reqRel > 0 && !req.RELOAD_SPEED) req.RELOAD_SPEED = Math.min(reqRel, ctx.armorGrade <= 6 ? 2 : reqRel);
  }
  const hash = computeConfigHash({ ...ctx, requiredSkills: req });
  const check = validateCheckpoint(cp, {
    weaponId: ctx.weaponId,
    mode: ctx.mode,
    catalogVersion: state.catalog.meta?.updatedAt || null,
    configHash: hash,
  });
  if (check.valid) {
    btn.classList.remove('hidden');
    btn.textContent = `▶ Suche fortsetzen (${fmtNum(cp.openNodeCount)} offene Knoten · Lücke ≤ ${cp.optimalityGapPct != null ? cp.optimalityGapPct.toFixed(2) : '?'} %)`;
  } else {
    btn.classList.add('hidden');
  }
}

function runOptimizerUI(useResume = false) {
  if (!state.optWeapon) return;

  const ctx = buildCurrentOptimizerCtx();
  const existingCp = useResume ? loadBrowserCheckpoint() : null;
  if (existingCp) ctx.resumeCheckpoint = existingCp;

  const progressBox = document.getElementById('optProgressBox');
  const progressText = document.getElementById('optProgressText');
  const progressSub = document.getElementById('optProgressSub');

  const worker = ensureOptimizerWorker();
  if (!worker) {
    const top3 = optimizeBuilds(state.catalog, ctx);
    if (top3.checkpoint) saveBrowserCheckpoint(top3.checkpoint);
    renderOptimizerResults(top3, top3.searchMeta, ctx);
    updateResumeButtonVisibility();
    return;
  }

  const runId = ++state.optRunSeq;
  state.optInterimResults = null;
  state.optRunning = true;
  progressBox.classList.remove('hidden');
  progressText.textContent = useResume
    ? `Setze gespeicherten Checkpoint fort (${fmtNum(existingCp?.openNodeCount || 0)} offene Knoten)…`
    : 'Starte verlustfreie Pareto-Dominanz & Best-First Branch-and-Bound Suche…';
  if (progressSub) {
    progressSub.textContent = 'Hinweis: Kein künstlicher Fortschritts-Prozentwert ohne definierten Nenner — angezeigt werden echte Suchknoten und mathematische Schranken.';
  }

  worker.onmessage = (ev) => {
    const msg = ev.data;
    if (!msg || msg.runId !== state.optRunSeq) return;
    if (msg.type === 'PROGRESS') {
      const p = msg.progress;
      if (msg.checkpoint) saveBrowserCheckpoint(msg.checkpoint);
      if (p.phase === 'warm_start' && p.interimTop3?.length) {
        state.optInterimResults = { top3: p.interimTop3, ctx };
        progressText.textContent = `Zwischenergebnis (LB ${fmtNum(p.lowerBound)}) bereit · verfeinere mathematische Schranken (B&B)…`;
      } else {
        const gapStr = typeof p.optimalityGapPct === 'number' ? `≤ ${p.optimalityGapPct.toFixed(2)} %` : 'offen';
        progressText.textContent = `B&B aktiv: ${fmtNum(p.evaluatedCount)} bewertet · ${fmtNum(p.prunedByBoundCount)} verworfen · ${fmtNum(p.openNodeCount ?? 0)} offene Knoten · LB ${fmtNum(p.lowerBound)} / UB ${p.upperBound != null ? fmtNum(p.upperBound) : '—'} (Lücke ${gapStr})`;
        if (progressSub) {
          progressSub.textContent = `Kumulative Rechenzeit: ${((p.cumulativeDurationMs || p.elapsedMs || 0) / 1000).toFixed(2)} s · Fortsetzungen: ${p.resumeCount || 0}`;
        }
      }
    } else if (msg.type === 'PAUSED') {
      state.optRunning = false;
      progressBox.classList.add('hidden');
      if (msg.checkpoint) saveBrowserCheckpoint(msg.checkpoint);
      if (msg.results?.length) {
        renderOptimizerResults(msg.results, msg.searchMeta, ctx);
      }
      updateResumeButtonVisibility();
      showToast('Suche pausiert – Checkpoint verlustfrei gespeichert.');
    } else if (msg.type === 'DONE') {
      state.optRunning = false;
      progressBox.classList.add('hidden');
      if (msg.checkpoint) saveBrowserCheckpoint(msg.checkpoint);
      renderOptimizerResults(msg.results, msg.searchMeta, ctx);
      updateResumeButtonVisibility();
    } else if (msg.type === 'ERROR') {
      state.optRunning = false;
      progressBox.classList.add('hidden');
      showToast('Optimizer-Fehler: ' + msg.error);
    }
  };

  worker.postMessage({ type: 'RUN', runId, options: ctx });
}

// ==================== DAMAGE BREAKDOWN MODAL ====================
function openDamageModal(buildKey) {
  const b = state.buildRegistry.get(buildKey);
  if (!b) return;
  const ev = b._eval || evaluateBuild(state.catalog, {
    weaponId: b.weapon,
    armorIds: b.armor,
    weaponGrade: b.weaponGrade || 10,
    armorGrade: b.armorGrade || 8,
    driftsmelts: b.driftsmelts || [],
    targetMonsterId: b.targetMonsterId || null,
  });
  const w = state.catalog.weapons[b.weapon];
  const modal = document.getElementById('itemModal');
  const sheet = document.getElementById('modalSheet');
  sheet.classList.add('wide');

  const realRawPct = ev.realDps.totalDamage > 0 ? Math.round((ev.realDps.rawDamage / ev.realDps.totalDamage) * 100) : 100;
  const realElePct = 100 - realRawPct;
  const maxRawPct = ev.maxDps.totalDamage > 0 ? Math.round((ev.maxDps.rawDamage / ev.maxDps.totalDamage) * 100) : 100;
  const maxElePct = 100 - maxRawPct;

  const contribRows = ev.realDps.contributions
    .map((c) => `
      <tr>
        <td><strong>${esc(getSkillName(c.skillId))}</strong> St. ${c.level}</td>
        <td>${esc(c.label)}</td>
        <td>${Math.round(c.uptime * 100)} %</td>
      </tr>
    `)
    .join('');

  const warningsHtml = [
    ...ev.inactiveSecrets.map((s) => `⚠ Inaktives Geheimnis: <strong>${esc(getSkillName(s.skillId))}</strong> benötigt <strong>${esc(getSkillName(s.requiresSkillId))} St. ${s.requiredLevel}</strong> (aktuell St. ${s.actualLevel}) → Bonus = 0.`),
    ...ev.realDps.warnings.map((msg) => `⚠ ${esc(msg)}`),
    ...(ev.unmodeledSkills || []).map((u) => `ℹ Nicht modellierter Offensiv-/Neu-Skill: <strong>${esc(getSkillName(u.skillId))} St. ${u.level}</strong> (im Katalog enthalten, in der Schadensformel aktuell transparent mit 0 gewertet).`),
  ];

  const altsHtml = (b.alternatives || []).length
    ? `
      <div class="modal-section-title">Vergleich mit Top-Alternativen (gleiche Waffe)</div>
      <table class="contrib-table">
        <thead><tr><th>Rang</th><th>Rüstungsteile</th><th>Real-DPS</th><th>Delta</th></tr></thead>
        <tbody>
          <tr>
            <td><strong>#1 (Aktiv)</strong></td>
            <td>${SLOT_ORDER.map((s) => esc(state.catalog.armors[b.armor[s]].nameDe)).join(', ')}</td>
            <td><strong>${fmtNum(ev.realDps.totalDamage)}</strong></td>
            <td>Basis</td>
          </tr>
          ${b.alternatives.map((a) => `
            <tr>
              <td>#${a.rank}</td>
              <td>${SLOT_ORDER.map((s) => esc(state.catalog.armors[a.armor[s]].nameDe)).join(', ')}</td>
              <td>${fmtNum(a.realDps)}</td>
              <td>${a.diffRealPct > 0 ? '+' : ''}${a.diffRealPct}%</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `
    : '';

  document.getElementById('modalBody').innerHTML = `
    <h2 class="modal-title" id="modalTitle">📊 Schadensanalyse: ${esc(state.lang === 'en' ? b.titleEn : b.titleDe)}</h2>
    <div class="modal-subtitle">${esc(w.nameDe)} (Grad ${ev.weaponGrade}) · Rüstung Grad ${ev.armorGrade} · Verteidigung ${ev.totalDefense}</div>

    <div class="dmg-compare-grid">
      <div class="dmg-box highlight">
        <div class="modal-section-title" style="margin-top:0">Real-World DPS (Praxis)</div>
        <div class="dmg-big">${fmtNum(ev.realDps.totalDamage)}</div>
        <div class="dmg-bar">
          <div class="dmg-bar-raw" style="width:${realRawPct}%" title="Rohschaden ${realRawPct}%"></div>
          <div class="dmg-bar-ele" style="width:${realElePct}%" title="Elementschaden ${realElePct}%"></div>
        </div>
        <div class="field-hint">
          Roh: <strong>${fmtNum(ev.realDps.rawDamage)}</strong> (${realRawPct}%) ·
          Element: <strong>${fmtNum(ev.realDps.elementDamage)}</strong> (${realElePct}%)<br/>
          Affinität: <strong>${ev.realDps.affinity}%</strong> (Crit-Faktor ×${ev.realDps.rawCritMultiplier}) ·
          Global ×${ev.realDps.globalMultiplier} · Tempo ×${ev.realDps.tempoMultiplier}<br/>
          Schwachstellen-Quote: <strong>${ev.realDps.weakspotUptime}%</strong>
        </div>
      </div>

      <div class="dmg-box">
        <div class="modal-section-title" style="margin-top:0">Max DPS (Theoretisch, 100% Uptime)</div>
        <div class="dmg-big" style="color:#fda4af">${fmtNum(ev.maxDps.totalDamage)}</div>
        <div class="dmg-bar">
          <div class="dmg-bar-raw" style="width:${maxRawPct}%"></div>
          <div class="dmg-bar-ele" style="width:${maxElePct}%"></div>
        </div>
        <div class="field-hint">
          Roh: <strong>${fmtNum(ev.maxDps.rawDamage)}</strong> (${maxRawPct}%) ·
          Element: <strong>${fmtNum(ev.maxDps.elementDamage)}</strong> (${maxElePct}%)<br/>
          Affinität: <strong>${ev.maxDps.affinity}%</strong> (Crit-Faktor ×${ev.maxDps.rawCritMultiplier}) ·
          Global ×${ev.maxDps.globalMultiplier} · Tempo ×${ev.maxDps.tempoMultiplier}<br/>
          Komfort: <strong>${ev.comfortScore}/100</strong> · Teilezerstörer-Multiplikator: <strong>×${ev.partbreakMultiplier.toFixed(2)}</strong>
        </div>
      </div>
    </div>

    ${warningsHtml.length ? `<div class="info-box warning-box"><h3>Mechanische Hinweise</h3><ul class="method-list">${warningsHtml.map((x) => `<li>${x}</li>`).join('')}</ul></div>` : ''}

    <div class="modal-section-title">Aktive Skill-Boni &amp; Aktivierungsraten (Real-World)</div>
    <table class="contrib-table">
      <thead><tr><th>Fähigkeit</th><th>Wirkung</th><th>Real-Uptime</th></tr></thead>
      <tbody>${contribRows || '<tr><td colspan="3">Nur Basis-Waffenwerte</td></tr>'}</tbody>
    </table>

    ${altsHtml}

    <div class="info-box" style="margin-top:14px">
      <h3>Verifikation, Suchdiagnostik &amp; Nachweise</h3>
      <div class="verif-banner ${b.isProvablyOptimal ? 'is-optimal' : 'is-partial'}">
        ${esc(state.lang === 'en' ? (b.certaintyStatementEn || 'Best result found so far – optimality not yet proven.') : (b.certaintyStatementDe || 'Bestes bisher gefundenes Ergebnis – Optimalität noch nicht nachgewiesen.'))}
      </div>
      <div class="verif-grid">
        <div class="verif-card">
          <h4>A. Berechnungsqualität &amp; Checkpoint</h4>
          <div><strong>Status:</strong> ${esc(b.verificationStatus || 'NICHT_GEPRUEFT')}</div>
          <div><strong>Verfahren:</strong> ${esc(b.searchStrategy || b.searchMeta?.strategy || 'DIRECT_EVALUATION')}</div>
          <div><strong>Abgeschlossen:</strong> ${b.searchCompleted ? 'Ja (vollständig)' : 'Nein (fortsetzbar)'}</div>
          <div><strong>Abbruchgrund:</strong> ${esc(b.terminationReason || b.searchMeta?.terminationReason || '—')}</div>
          <div><strong>Suchraum:</strong> ${b.rawSpace != null ? fmtNum(b.rawSpace) : '—'} → Pareto ${b.paretoSpace != null ? fmtNum(b.paretoSpace) : '—'}</div>
          <div><strong>Bewertet / Verworfen:</strong> ${fmtNum(b.evaluatedCount ?? b.searchMeta?.evaluatedCount ?? 1)} / ${fmtNum(b.prunedByBoundCount ?? b.searchMeta?.prunedByBoundCount ?? 0)}</div>
          <div><strong>Offene Suchknoten:</strong> ${fmtNum(b.openNodeCount ?? b.searchMeta?.openNodeCount ?? 0)}</div>
          <div><strong>Schranken (LB / UB):</strong> ${b.lowerBound != null ? fmtNum(b.lowerBound) : '—'} / ${b.upperBound != null ? fmtNum(b.upperBound) : '—'}</div>
          <div><strong>Optimalitätslücke:</strong> ${typeof b.optimalityGapPct === 'number' ? `${b.optimalityGapPct.toFixed(2)} %` : 'offen'}</div>
          <div><strong>Kum. Rechenzeit:</strong> ${b.searchDurationMs != null ? `${fmtNum(b.searchDurationMs)} ms` : '—'} · <strong>Fortsetzungen:</strong> ${b.resumeCount ?? b.searchMeta?.resumeCount ?? 0}</div>
          <div><strong>Letzter Checkpoint:</strong> ${esc((b.lastCheckpointAt || b.searchMeta?.lastCheckpointAt || '—').slice(0, 19).replace('T', ' '))}</div>
          ${(b.lastResumedAt || b.searchMeta?.lastResumedAt) ? `<div><strong>Zuletzt fortgesetzt:</strong> ${esc((b.lastResumedAt || b.searchMeta?.lastResumedAt).slice(0, 19).replace('T', ' '))}</div>` : ''}
        </div>
        <div class="verif-card">
          <h4>B. Build-Qualität</h4>
          <div><strong>Modus-Passung:</strong> ${esc(b.buildQuality?.modeFit || '—')}</div>
          <div><strong>Inaktive Geheimnisse:</strong> ${ev.inactiveSecrets.length}</div>
          <div><strong>Blockierte Konflikte:</strong> ${ev.blockedSkills?.length || 0}</div>
          <div><strong>Driftsmelts:</strong> ${ev.appliedDriftsmelts.length} / ${ev.totalDriftSlots} Slots</div>
          <div><strong>Hinweise / Warnungen:</strong> ${(b.warnings || warningsHtml).length}</div>
          <div><strong>Bewertung:</strong> ${esc(b.buildQuality?.summaryDe || '—')}</div>
        </div>
        <div class="verif-card">
          <h4>C. META- &amp; Externe Nachweise</h4>
          <div><strong>META-Nachweis:</strong> ${esc(b.metaEvidence?.status || 'NICHT_NACHGEWIESEN')}</div>
          <div><strong>Extern validiert:</strong> ${b.validationFlags?.externallyValidated ? `Ja (${(b.validationSources || []).length})` : 'Nein'}</div>
          <div><strong>Community-bestätigt:</strong> ${b.validationFlags?.communityConfirmed ? `Ja (${(b.metaEvidence?.communityReferences || []).length})` : 'Nein'}</div>
          <div><strong>Geprüft am:</strong> ${esc(b.verificationDate || b.verifiedAt || '—')}</div>
          <div><strong>Versionen:</strong> Katalog ${esc(b.catalogVersion || state.catalog.meta?.updatedAt || '—')} · Engine ${esc(b.engineVersion || '—')} · Opt ${esc(b.optimizerVersion || '—')}</div>
          <div style="margin-top:4px">${esc(b.metaEvidence?.notesDe || 'Rein interne Berechnung ohne externen Build-Nachweis.')}</div>
        </div>
      </div>
      <p style="margin-top:10px">
        <strong>Waffenprofil:</strong> ${esc(ev.profile.noteDe)}<br/>
        <strong>Trefferzonen-Modell:</strong> ${esc(ev.assumptions.hitzoneModel)} ·
        <strong>Element:</strong> ${esc(ev.assumptions.elementModel)} ·
        <strong>Zeitfenster:</strong> ${esc(ev.assumptions.practiceWindow)} ·
        <strong>Waffenstil-Bonus:</strong> ${ev.assumptions.styleBonusApplied ? 'Aktiv (benutzerdefiniert)' : '0 (Standard)'}
      </p>
    </div>
  `;

  modal.classList.remove('hidden');
}

// ==================== SIDE-BY-SIDE COMPARE TRAY & MODAL ====================
function toggleCompare(key) {
  const existing = state.compareList.findIndex((x) => x.key === key);
  if (existing >= 0) {
    state.compareList.splice(existing, 1);
  } else {
    if (state.compareList.length >= 3) {
      showToast('Maximal 3 Builds gleichzeitig vergleichbar.');
      return;
    }
    const b = state.buildRegistry.get(key);
    if (!b) return;
    state.compareList.push({ key, build: b });
  }
  renderCompareTray();
  document.querySelectorAll('[data-compare-key]').forEach((btn) => {
    const active = state.compareList.some((x) => x.key === btn.dataset.compareKey);
    btn.classList.toggle('active', active);
    btn.textContent = active ? '⚖️ Im Vergleich' : '⚖️ Vergleich';
  });
}

function renderCompareTray() {
  const tray = document.getElementById('compareTray');
  const items = document.getElementById('compareTrayItems');
  document.getElementById('compareCount').textContent = state.compareList.length;

  if (!state.compareList.length) {
    tray.classList.add('hidden');
    return;
  }
  tray.classList.remove('hidden');
  items.innerHTML = state.compareList
    .map((entry) => `
      <span class="compare-pill">
        <span>${esc(entry.build.titleDe)}</span>
        <button type="button" data-remove-compare="${esc(entry.key)}" aria-label="Entfernen">✕</button>
      </span>
    `)
    .join('');
}

function openCompareModal() {
  if (state.compareList.length < 2) {
    showToast('Bitte mindestens 2 Builds zum Vergleichen auswählen.');
    return;
  }
  const modal = document.getElementById('itemModal');
  const sheet = document.getElementById('modalSheet');
  sheet.classList.add('wide');

  const bestReal = Math.max(...state.compareList.map((e) => e.build._eval.realDps.totalDamage));

  const colsHtml = state.compareList
    .map(({ build }) => {
      const ev = build._eval;
      const w = state.catalog.weapons[build.weapon];
      const isWinner = ev.realDps.totalDamage === bestReal;
      const delta = bestReal > 0 ? Math.round(((ev.realDps.totalDamage - bestReal) / bestReal) * 1000) / 10 : 0;

      const miniGear = [
        `<div class="compare-mini-slot"><img src="${esc(w.imageUrl)}" alt="" /><span>${esc(w.nameDe)}</span></div>`,
        ...SLOT_ORDER.map((s) => {
          const a = state.catalog.armors[build.armor[s]];
          return `<div class="compare-mini-slot"><img src="${esc(getArmorImage(a))}" alt="" /><span>${esc(a.nameDe)}</span></div>`;
        }),
      ].join('');

      const skHtml = ev.skills
        .slice(0, 7)
        .map((s) => `<span class="skill-pill ${s.level >= s.maxLevel ? 'is-max' : ''}">${esc(getSkillName(s.id))} <strong>${s.level}</strong></span>`)
        .join('');

      return `
        <div class="compare-col ${isWinner ? 'winner' : ''}">
          <div class="build-badges">
            ${isWinner ? `<span class="badge badge-tier">🏆 Real-DPS Sieger</span>` : `<span class="badge badge-warn">${delta}% vs #1</span>`}
            <span class="badge badge-cat">${esc(build.tagDe)}</span>
          </div>
          <h3 style="margin:6px 0 4px;font-size:0.98rem">${esc(build.titleDe)}</h3>
          <div class="modal-stats" style="margin-top:8px">
            <span class="stat-chip">Real-DPS: <strong style="color:var(--gold)">${fmtNum(ev.realDps.totalDamage)}</strong></span>
            <span class="stat-chip">Max-DPS: <strong>${fmtNum(ev.maxDps.totalDamage)}</strong></span>
            <span class="stat-chip">Roh / Ele: <strong>${fmtNum(ev.realDps.rawDamage)} / ${fmtNum(ev.realDps.elementDamage)}</strong></span>
            <span class="stat-chip">Affinität: <strong>${ev.realDps.affinity}%</strong></span>
            <span class="stat-chip">Komfort: <strong>${ev.comfortScore}/100</strong></span>
            <span class="stat-chip">Farm: <strong>${fmtNum(ev.farmScore)}</strong></span>
          </div>
          <div class="compare-mini-gear">${miniGear}</div>
          <div style="display:flex;flex-wrap:wrap;gap:5px">${skHtml}</div>
        </div>
      `;
    })
    .join('');

  document.getElementById('modalBody').innerHTML = `
    <h2 class="modal-title" id="modalTitle">⚖️ Direkter Build-Vergleich (${state.compareList.length} Sets)</h2>
    <div class="compare-columns">${colsHtml}</div>
  `;
  modal.classList.remove('hidden');
}

// ==================== SHARE & COPY BUILD ====================
function shareBuild(key) {
  const b = state.buildRegistry.get(key);
  if (!b) return;
  const w = state.catalog.weapons[b.weapon];
  const ev = b._eval;

  const payload = {
    w: b.weapon,
    wg: b.weaponGrade || 10,
    ag: b.armorGrade || 8,
    a: SLOT_ORDER.map((s) => b.armor[s]),
    d: b.driftsmelts || [],
  };
  const hash = '#build=' + encodeURIComponent(btoa(JSON.stringify(payload)));
  const url = `${location.origin}${location.pathname}${hash}`;

  const lines = [
    `MHN Visual Sets – ${b.titleDe}`,
    `Waffe: ${w.nameDe} (G${ev.weaponGrade})`,
    ...SLOT_ORDER.map((s) => `${getSlotLabel(s)}: ${state.catalog.armors[b.armor[s]].nameDe}`),
    ev.appliedDriftsmelts.length ? `Driftsmelts: ${ev.appliedDriftsmelts.map(getSkillName).join(', ')}` : '',
    `Real-DPS: ${fmtNum(ev.realDps.totalDamage)} | Max-DPS: ${fmtNum(ev.maxDps.totalDamage)} | Komfort: ${ev.comfortScore}/100`,
    `Link: ${url}`,
  ].filter(Boolean);

  navigator.clipboard?.writeText(lines.join('\n')).then(
    () => showToast('Build & Direktlink in Zwischenablage kopiert!'),
    () => showToast('Link bereit: ' + url)
  );
  history.replaceState(null, '', hash);
}

function checkSharedBuildHash() {
  if (!location.hash.startsWith('#build=')) return;
  try {
    const raw = JSON.parse(atob(decodeURIComponent(location.hash.slice(7))));
    if (!raw?.w || !state.catalog.weapons[raw.w] || !Array.isArray(raw.a) || raw.a.length !== 5) return;
    const armor = {};
    SLOT_ORDER.forEach((s, i) => { armor[s] = raw.a[i]; });
    const w = state.catalog.weapons[raw.w];
    const sharedKey = 'shared-build';
    const sharedEv = evaluateBuild(state.catalog, {
      weaponId: w.id,
      armorIds: armor,
      weaponGrade: raw.wg || 10,
      armorGrade: raw.ag || 8,
      driftsmelts: raw.d || [],
    });
    const sharedVer = assessBuildVerification({
      catalog: state.catalog,
      weaponId: w.id,
      armorIds: armor,
      driftsmelts: raw.d || [],
      mode: 'REAL_DPS',
      evaluation: sharedEv,
      searchMeta: null,
    });
    const bObj = {
      id: sharedKey,
      registryKey: sharedKey,
      titleDe: `Geteiltes Build · ${w.nameDe}`,
      titleEn: `Shared Build · ${w.nameEn}`,
      categoryMode: 'REAL_DPS',
      focusDe: 'Per Direktlink geladenes Build',
      focusEn: 'Build loaded via direct link',
      weapon: w.id,
      category: w.category,
      element: w.element,
      weaponGrade: raw.wg || 10,
      armorGrade: raw.ag || 8,
      armor,
      driftsmelts: raw.d || [],
      ...sharedVer,
      tagDe: 'GETEILT',
      tagEn: 'SHARED',
      _eval: sharedEv,
    };
    state.buildRegistry.set(sharedKey, bObj);
    openDamageModal(sharedKey);
  } catch {
    // Ignore malformed hash
  }
}

// ==================== TAB 3: FULL VISUAL CATALOG ====================
function populateCatalogFilters() {
  const subSel = document.getElementById('catalogSubFilter');
  const monSel = document.getElementById('catalogMonsterFilter');
  const elSel = document.getElementById('catalogElementFilter');

  if (state.catalogType === 'weapons') {
    subSel.innerHTML = [
      `<option value="ALL">${state.lang === 'en' ? 'All 14 Weapon Types' : 'Alle 14 Waffenarten'}</option>`,
      ...Object.entries(state.catalog.weaponCategories).map(
        ([id, m]) => `<option value="${esc(id)}">${esc(state.lang === 'en' ? m.en : m.de)}</option>`
      ),
    ].join('');
    elSel.classList.remove('hidden');
    elSel.innerHTML = ['ALL', 'FIRE', 'WATER', 'THUNDER', 'ICE', 'DRAGON', 'BLAST', 'POISON', 'PARALYSIS', 'SLEEP', 'NO_ELEMENT']
      .map((el) => `<option value="${el}">${esc(el === 'ALL' ? (state.lang === 'en' ? 'All Elements' : 'Alle Elemente') : getElementLabel(el))}</option>`)
      .join('');
    elSel.value = state.catalogElement;
  } else {
    subSel.innerHTML = [
      `<option value="ALL">${state.lang === 'en' ? 'All Armor Slots' : 'Alle Rüstungs-Slots'}</option>`,
      ...SLOT_ORDER.map((s) => `<option value="${s}">${esc(getSlotLabel(s))}</option>`),
    ].join('');
    elSel.classList.add('hidden');
  }
  subSel.value = state.catalogSub;

  const monstersSorted = Object.values(state.catalog.monsters).sort((a, b) =>
    (state.lang === 'en' ? a.nameEn : a.nameDe).localeCompare(state.lang === 'en' ? b.nameEn : b.nameDe, 'de')
  );
  monSel.innerHTML = [
    `<option value="ALL">${state.lang === 'en' ? `All ${monstersSorted.length} Monsters` : `Alle ${monstersSorted.length} Monster`}</option>`,
    ...monstersSorted.map((m) => `<option value="${esc(m.id)}">${esc(state.lang === 'en' ? m.nameEn : m.nameDe)}</option>`),
  ].join('');
  monSel.value = state.catalogMonster;
}

function renderCatalog() {
  const grid = document.getElementById('catalogGrid');
  const q = state.catalogQuery.trim().toLowerCase();
  const isWeapons = state.catalogType === 'weapons';
  const source = Object.values(isWeapons ? state.catalog.weapons : state.catalog.armors);

  const filtered = source.filter((item) => {
    if (state.catalogSub !== 'ALL') {
      if (isWeapons && item.category !== state.catalogSub) return false;
      if (!isWeapons && item.slot !== state.catalogSub) return false;
    }
    if (state.catalogMonster !== 'ALL' && item.monsterId !== state.catalogMonster) return false;
    if (isWeapons && state.catalogElement !== 'ALL' && item.element !== state.catalogElement) return false;
    if (q) {
      const skNames = (item.skills || []).map((s) => `${getSkillName(s.id)} ${state.catalog.skills[s.id]?.nameEn || ''}`).join(' ');
      const hay = [item.nameDe, item.nameEn, item.forgeNameDe, item.forgeNameEn, item.seriesDe, item.seriesEn, getMonsterName(item.monsterId), skNames]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  document.getElementById('catalogResultMeta').textContent = `${filtered.length} ${isWeapons ? 'Waffen' : 'Rüstungsteile'}`;

  const visible = filtered.slice(0, state.catalogLimit);
  grid.innerHTML = visible.length
    ? visible
        .map((item) =>
          renderGearTile({
            type: isWeapons ? 'weapon' : 'armor',
            item,
            slotLabel: isWeapons ? (state.catalog.weaponCategories[item.category]?.short || item.category) : getSlotLabel(item.slot),
            isWeapon: isWeapons,
          })
        )
        .join('')
    : `<div class="empty-state" style="grid-column:1/-1">Keine Teile gefunden.</div>`;

  const loadMoreBtn = document.getElementById('loadMoreCatalog');
  if (filtered.length > state.catalogLimit) {
    loadMoreBtn.classList.remove('hidden');
    loadMoreBtn.textContent = `Mehr anzeigen (${visible.length} / ${filtered.length})`;
  } else {
    loadMoreBtn.classList.add('hidden');
  }
}

// ==================== ITEM ZOOM INSPECTOR MODAL ====================
function openInspectModal(type, id) {
  const modal = document.getElementById('itemModal');
  const sheet = document.getElementById('modalSheet');
  sheet.classList.remove('wide');

  const isWeapon = type === 'weapon';
  const item = isWeapon ? state.catalog.weapons[id] : state.catalog.armors[id];
  if (!item) return;

  const monster = item.monsterId ? state.catalog.monsters[item.monsterId] : null;
  const monsterName = monster ? (state.lang === 'en' ? monster.nameEn : monster.nameDe) : (item.seriesDe || '');

  const visualsHtml = isWeapon
    ? `<div class="modal-img-card"><img src="${esc(item.imageUrl)}" alt="${esc(item.nameDe)}" /><div class="modal-img-cap">${esc(state.catalog.weaponCategories[item.category]?.de || item.category)}</div></div>`
    : `<div class="modal-img-card"><img src="${esc(item.mImageUrl)}" alt="${esc(item.nameDe)} Typ A" /><div class="modal-img-cap">Typ A (♂)</div></div>
       <div class="modal-img-card"><img src="${esc(item.fImageUrl)}" alt="${esc(item.nameDe)} Typ B" /><div class="modal-img-cap">Typ B (♀)</div></div>`;

  const specItems = [];
  if (isWeapon && item.spec) {
    if (item.spec.shellingType) specItems.push(`Schusstyp: <strong>${esc(item.spec.shellingType)}</strong>`);
    if (item.spec.phialType) specItems.push(`Phiolentyp: <strong>${esc(item.spec.phialType)}</strong>`);
    if (item.spec.arrows) specItems.push(`Ladestufen: <strong>${esc(item.spec.arrows.join(' → '))}</strong>`);
    if (item.spec.ammo) specItems.push(`Munition: <strong>${item.spec.ammo.map((a) => `${a.type}(${a.cap})`).join(', ')}</strong> · Rückstoß ${item.spec.reqRecoil} / Nachladen ${item.spec.reqReload}`);
    if (item.spec.melodies) specItems.push(`Melodien: <strong>${esc(item.spec.melodies.join(', '))}</strong>`);
  }

  const gradeTableRows = Object.entries(item.grades || {})
    .map(([g, snap]) =>
      isWeapon
        ? `<tr><td>G${g}</td><td>${snap.atk}</td><td>${snap.ele || '–'}</td><td>${snap.crit}%</td></tr>`
        : `<tr><td>G${g}</td><td>${snap.def}</td><td>${snap.slots}</td><td>${(snap.skills || []).map((s) => `${esc(getSkillName(s.id))} ${s.level}`).join(', ')}</td></tr>`
    )
    .join('');

  const isOwned = !isWeapon && state.ownedArmors.has(id);

  document.getElementById('modalBody').innerHTML = `
    <div class="modal-visuals">${visualsHtml}</div>
    <h2 class="modal-title" id="modalTitle">${esc(item.nameDe)}</h2>
    <div class="modal-subtitle">
      Englisch: ${esc(item.nameEn)}
      ${item.forgeNameDe ? ` · Schmiedename: ${esc(item.forgeNameDe)}` : ''}
    </div>
    ${monsterName ? `<div class="modal-monster-row">${monster?.iconUrl ? `<img src="${esc(monster.iconUrl)}" alt="" />` : ''}<span>Monster / Set: ${esc(monsterName)}</span></div>` : ''}
    ${specItems.length ? `<div class="modal-stats">${specItems.map((s) => `<span class="stat-chip">${s}</span>`).join('')}</div>` : ''}
    <div class="modal-section-title">Grad-Fortschritt (Offizielle Werte)</div>
    <table class="contrib-table">
      <thead>${isWeapon ? '<tr><th>Grad</th><th>Angriff</th><th>Element</th><th>Affinität</th></tr>' : '<tr><th>Grad</th><th>Vert.</th><th>Slots</th><th>Fähigkeiten</th></tr>'}</thead>
      <tbody>${gradeTableRows}</tbody>
    </table>
    <div class="modal-actions">
      ${isWeapon ? `<button type="button" class="btn-primary" data-optimize-weapon="${esc(id)}">🧮 Mit dieser Waffe optimieren</button>` : `<button type="button" class="btn-secondary" data-toggle-owned="${esc(id)}">${isOwned ? '✓ Im eigenen Bestand (entfernen)' : '+ Zu meinem Bestand hinzufügen'}</button>`}
    </div>
  `;

  modal.classList.remove('hidden');
}

function closeModal() {
  document.getElementById('itemModal').classList.add('hidden');
}

// ==================== TAB 4: SOURCES & SYNC LOG ====================
function renderSources() {
  const grid = document.getElementById('sourcesGrid');
  grid.innerHTML = (state.catalog.meta.communitySources || [])
    .map((s) => `
      <a class="source-item" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">
        <strong>${esc(s.name)}</strong>
        <span class="src-role">${esc(s.role || '')}</span>
        <span>${esc(s.url)}</span>
      </a>
    `)
    .join('');

  document.getElementById('undocumentedList').innerHTML = (state.catalog.meta.undocumentedNotes || [])
    .map((n) => `<li>${esc(n)}</li>`)
    .join('');

  const auditBox = document.getElementById('phase4AuditSummary');
  if (auditBox && state.builds.length) {
    const s = computeGlobalBuildStats(state.builds);
    const r = state.auditReport;
    auditBox.innerHTML = `
      <div class="stats-grid-compact">
        <div class="stats-tile"><div class="st-label">Builds gesamt</div><div class="st-val">${s.total}</div></div>
        <div class="stats-tile"><div class="st-label">Rechnerisch optimal (0%)</div><div class="st-val" style="color:var(--green)">${s.counts.RECHNERISCH_OPTIMAL}</div></div>
        <div class="stats-tile"><div class="st-label">Rechnerisch geprüft</div><div class="st-val">${s.counts.RECHNERISCH_GEPRUEFT}</div></div>
        <div class="stats-tile"><div class="st-label">Teilweise geprüft</div><div class="st-val" style="color:#fcd34d">${s.counts.TEILWEISE_GEPRUEFT}</div></div>
        <div class="stats-tile"><div class="st-label">Nicht geprüft / Veraltet</div><div class="st-val">${s.counts.NICHT_GEPRUEFT} / ${s.counts.VERALTET}</div></div>
        <div class="stats-tile"><div class="st-label">Extern / Community</div><div class="st-val">${s.extValCount} / ${s.commConfCount}</div></div>
        <div class="stats-tile"><div class="st-label">Ø / Median Lücke</div><div class="st-val">${s.avgGap != null ? `${s.avgGap.toFixed(2)} %` : '—'} / ${s.medianGap != null ? `${s.medianGap.toFixed(2)} %` : '—'}</div></div>
        <div class="stats-tile"><div class="st-label">Min / Max Lücke</div><div class="st-val">${s.minGap != null ? `${s.minGap.toFixed(2)} %` : '—'} / ${s.maxGap != null ? `${s.maxGap.toFixed(2)} %` : '—'}</div></div>
        <div class="stats-tile"><div class="st-label">Abgeschlossen / Fortgesetzt</div><div class="st-val">${s.completedCount} / ${s.resumedCount}</div></div>
        <div class="stats-tile"><div class="st-label">Kumulative Rechenzeit</div><div class="st-val">${(s.totalComputeMs / 1000).toFixed(1)} s</div></div>
      </div>
      ${r ? `<div class="field-hint" style="margin-top:8px">Live aus <code>data/meta-builds.json</code> berechnet · Engine ${esc(r.engineVersion)} · Optimizer ${esc(r.optimizerVersion)} · Checkpoint-Schema ${esc(r.checkpointSchemaVersion || '5.0.0')}</div>` : ''}
    `;
  }

  const updBox = document.getElementById('updateStatusCard');
  if (updBox && state.catalog?.meta) {
    const m = state.catalog.meta;
    const latest = state.syncLog[0] || null;
    const diff = latest?.diff || {};
    const addedTotal = (diff.weaponsAdded?.length || 0) + (diff.armorsAdded?.length || 0) + (diff.monstersAdded?.length || 0) + (diff.skillsAdded?.length || 0);
    const updatedTotal = (diff.weaponsUpdated?.length || 0) + (diff.armorsUpdated?.length || 0) + (diff.monstersUpdated?.length || 0) + (diff.skillsUpdated?.length || 0);
    updBox.innerHTML = `
      <div class="sync-entry">
        <strong>Letzter erfolgreicher Sync:</strong> ${esc(latest?.timestamp || m.updatedAt || '—')} ·
        <strong>Katalog-Stand:</strong> ${esc(m.updatedAt || '—')} ·
        <strong>Validierung:</strong> <span style="color:var(--green);font-weight:700">${esc(m.validationStatus || 'PASSED')}</span><br/>
        <strong>Bestand:</strong> ${fmtNum(m.weaponCount)} Waffen · ${fmtNum(m.armorCount)} Rüstungen · ${fmtNum(m.monsterCount)} Monster · ${fmtNum(m.skillCount)} Skills · ${fmtNum((state.catalog.driftsmeltPool || []).length)} Driftsmelt-Skills<br/>
        <strong>Letztes erkanntes Update:</strong> +${addedTotal} neue Einträge, ${updatedTotal} geänderte Einträge ·
        <strong>Automatischer Zeitplan:</strong> Täglich 04:30 UTC + manuell via GitHub Actions (<code>auto-sync-data.yml</code>)
      </div>
    `;
  }

  const logBox = document.getElementById('syncLogContainer');
  if (!state.syncLog.length) {
    logBox.textContent = 'Noch kein Sync-Protokoll vorhanden.';
    return;
  }
  logBox.innerHTML = state.syncLog
    .slice(0, 5)
    .map((entry) => `
      <div class="sync-entry">
        <strong>${esc(entry.timestamp)}</strong> · Quelle: ${esc(entry.source)} (${esc(entry.mode)})<br/>
        Stand: ${entry.counts.weapons} Waffen · ${entry.counts.armors} Rüstungen · ${entry.counts.monsters} Monster · ${entry.counts.skills} Skills
      </div>
    `)
    .join('');
}

// ==================== TAB SWITCHING ====================
function switchTab(tabName) {
  state.tab = tabName;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const isAct = btn.dataset.tab === tabName;
    btn.classList.toggle('active', isAct);
    btn.setAttribute('aria-selected', String(isAct));
    btn.setAttribute('tabindex', isAct ? '0' : '-1');
  });
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${tabName}`));
  if (tabName === 'catalog') {
    populateCatalogFilters();
    renderCatalog();
  } else if (tabName === 'optimizer' && !state.optLastResults.length) {
    runOptimizerUI();
  } else if (tabName === 'builds') {
    updateAllHorizontalNavs();
  }
}

// ==================== DELEGATED CARD ACTIONS ====================
function handleCardGridClick(e) {
  const fav = e.target.closest('[data-fav-id]');
  if (fav) {
    const id = fav.dataset.favId;
    if (state.favs.has(id)) state.favs.delete(id);
    else state.favs.add(id);
    saveFavs();
    renderBuilds();
    return;
  }
  const analyze = e.target.closest('[data-analyze-key]');
  if (analyze) {
    openDamageModal(analyze.dataset.analyzeKey);
    return;
  }
  const cmp = e.target.closest('[data-compare-key]');
  if (cmp) {
    toggleCompare(cmp.dataset.compareKey);
    return;
  }
  const share = e.target.closest('[data-share-key]');
  if (share) {
    shareBuild(share.dataset.shareKey);
    return;
  }
  const tile = e.target.closest('[data-inspect-id]');
  if (tile) openInspectModal(tile.dataset.inspectType, tile.dataset.inspectId);
}

// ==================== EVENTS & INIT ====================
function bindEvents() {
  document.querySelectorAll('[data-body]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.bodyType = btn.dataset.body;
      localStorage.setItem('mhn_bodyType', state.bodyType);
      syncHeaderControls();
      renderBuilds();
      if (state.tab === 'catalog') renderCatalog();
      if (state.tab === 'optimizer' && state.optLastResults.length) runOptimizerUI();
    });
  });

  document.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.lang = btn.dataset.lang;
      localStorage.setItem('mhn_lang', state.lang);
      syncHeaderControls();
      renderWeaponCategoryStrip();
      renderModeFilterStrip();
      renderElementFilterStrip();
      renderVerificationFilterStrip();
      renderBuilds();
      initOptimizerControls();
      if (state.tab === 'catalog') {
        populateCatalogFilters();
        renderCatalog();
      }
    });
  });

  document.getElementById('favToggleBtn').addEventListener('click', () => {
    state.onlyFavs = !state.onlyFavs;
    syncHeaderControls();
    if (state.tab !== 'builds') switchTab('builds');
    renderBuilds();
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

  document.getElementById('weaponCategoryStrip').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-cat]');
    if (!chip) return;
    state.weaponCategory = chip.dataset.cat;
    syncStripSelection('weaponCategoryStrip', 'cat', state.weaponCategory);
    renderBuilds();
  });

  document.getElementById('modeFilterStrip').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-mode]');
    if (!chip) return;
    state.modeFilter = chip.dataset.mode;
    syncStripSelection('modeFilterStrip', 'mode', state.modeFilter);
    renderBuilds();
  });

  document.getElementById('elementFilterStrip').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-el]');
    if (!chip) return;
    state.elementFilter = chip.dataset.el;
    syncStripSelection('elementFilterStrip', 'el', state.elementFilter);
    renderBuilds();
  });

  document.getElementById('verificationFilterStrip')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-ver]');
    if (!chip) return;
    state.verificationFilter = chip.dataset.ver;
    syncStripSelection('verificationFilterStrip', 'ver', state.verificationFilter);
    renderBuilds();
  });

  document.getElementById('resetFiltersBtn')?.addEventListener('click', () => {
    state.onlyFavs = false;
    state.weaponCategory = 'ALL';
    state.modeFilter = 'ALL';
    state.elementFilter = 'ALL';
    state.verificationFilter = 'ALL';
    state.buildQuery = '';
    const bs = document.getElementById('buildSearch');
    if (bs) bs.value = '';
    document.getElementById('clearBuildSearch')?.classList.add('hidden');
    syncHeaderControls();
    syncStripSelection('weaponCategoryStrip', 'cat', 'ALL');
    syncStripSelection('modeFilterStrip', 'mode', 'ALL');
    syncStripSelection('elementFilterStrip', 'el', 'ALL');
    syncStripSelection('verificationFilterStrip', 'ver', 'ALL');
    renderBuilds();
  });

  document.getElementById('optWeaponSearch')?.addEventListener('input', (e) => {
    state.optWeaponQuery = e.target.value;
    populateOptimizerWeapons();
  });

  const buildSearch = document.getElementById('buildSearch');
  const clearBtn = document.getElementById('clearBuildSearch');
  buildSearch.addEventListener('input', () => {
    state.buildQuery = buildSearch.value;
    clearBtn.classList.toggle('hidden', !state.buildQuery);
    renderBuilds();
  });
  clearBtn.addEventListener('click', () => {
    buildSearch.value = '';
    state.buildQuery = '';
    clearBtn.classList.add('hidden');
    renderBuilds();
  });

  document.getElementById('buildSortSelect').addEventListener('change', (e) => {
    state.buildSort = e.target.value;
    renderBuilds();
  });

  document.getElementById('buildsGrid').addEventListener('click', handleCardGridClick);
  document.getElementById('optimizerResults').addEventListener('click', handleCardGridClick);

  // Optimizer controls
  document.getElementById('optCategory').addEventListener('change', (e) => {
    state.optCategory = e.target.value;
    populateOptimizerWeapons();
    runOptimizerUI();
  });
  document.getElementById('optMonster').addEventListener('change', (e) => {
    state.optMonster = e.target.value;
    populateOptimizerWeapons();
    runOptimizerUI();
  });
  document.getElementById('optWeapon').addEventListener('change', (e) => {
    state.optWeapon = e.target.value;
    updateOptimizerHints();
    runOptimizerUI();
  });
  document.getElementById('optMode').addEventListener('change', (e) => {
    state.optMode = e.target.value;
    const m = OPTIMIZATION_MODES[state.optMode];
    if (m) {
      state.optWeaponGrade = m.defaultWeaponGrade;
      state.optArmorGrade = m.defaultArmorGrade;
      state.optDriftMode = m.autoDriftsmelt ? 'auto' : 'none';
      document.getElementById('optWeaponGrade').value = String(state.optWeaponGrade);
      document.getElementById('optArmorGrade').value = String(state.optArmorGrade);
      document.getElementById('optDriftMode').value = state.optDriftMode;
      document.getElementById('optCustomDriftsWrap').classList.add('hidden');
    }
    updateOptimizerHints();
    runOptimizerUI();
  });
  document.getElementById('optWeaponGrade').addEventListener('change', (e) => {
    state.optWeaponGrade = Number(e.target.value);
    runOptimizerUI();
  });
  document.getElementById('optArmorGrade').addEventListener('change', (e) => {
    state.optArmorGrade = Number(e.target.value);
    runOptimizerUI();
  });
  document.getElementById('optDriftMode').addEventListener('change', (e) => {
    state.optDriftMode = e.target.value;
    document.getElementById('optCustomDriftsWrap').classList.toggle('hidden', state.optDriftMode !== 'custom');
    runOptimizerUI();
  });
  document.getElementById('runOptimizerBtn').addEventListener('click', () => runOptimizerUI(false));
  document.getElementById('resumeOptimizerBtn')?.addEventListener('click', () => runOptimizerUI(true));
  document.getElementById('cancelOptimizerBtn')?.addEventListener('click', () => {
    if (state.optWorker && state.optRunning) {
      state.optWorker.postMessage({ type: 'PAUSE', runId: state.optRunSeq });
      const pt = document.getElementById('optProgressText');
      if (pt) pt.textContent = 'Pausiere & sichere Checkpoint nach aktuellem Rechenslice…';
    }
  });

  // Compare tray actions
  document.getElementById('compareTrayItems').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-remove-compare]');
    if (rm) toggleCompare(rm.dataset.removeCompare);
  });
  document.getElementById('openCompareBtn').addEventListener('click', openCompareModal);
  document.getElementById('clearCompareBtn').addEventListener('click', () => {
    state.compareList = [];
    renderCompareTray();
    renderBuilds();
  });

  // Catalog controls
  document.querySelectorAll('[data-cat-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-cat-type]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.catalogType = btn.dataset.catType;
      state.catalogSub = 'ALL';
      state.catalogElement = 'ALL';
      state.catalogLimit = 60;
      populateCatalogFilters();
      renderCatalog();
    });
  });
  document.getElementById('catalogSearch').addEventListener('input', (e) => { state.catalogQuery = e.target.value; state.catalogLimit = 60; renderCatalog(); });
  document.getElementById('catalogSubFilter').addEventListener('change', (e) => { state.catalogSub = e.target.value; state.catalogLimit = 60; renderCatalog(); });
  document.getElementById('catalogMonsterFilter').addEventListener('change', (e) => { state.catalogMonster = e.target.value; state.catalogLimit = 60; renderCatalog(); });
  document.getElementById('catalogElementFilter').addEventListener('change', (e) => { state.catalogElement = e.target.value; state.catalogLimit = 60; renderCatalog(); });
  document.getElementById('loadMoreCatalog').addEventListener('click', () => { state.catalogLimit += 60; renderCatalog(); });
  document.getElementById('catalogGrid').addEventListener('click', (e) => {
    const tile = e.target.closest('[data-inspect-id]');
    if (tile) openInspectModal(tile.dataset.inspectType, tile.dataset.inspectId);
  });

  // Modal actions
  document.getElementById('itemModal').addEventListener('click', (e) => {
    if (e.target.closest('[data-close-modal]')) { closeModal(); return; }
    const optW = e.target.closest('[data-optimize-weapon]');
    if (optW) {
      const wid = optW.dataset.optimizeWeapon;
      const w = state.catalog.weapons[wid];
      closeModal();
      state.optCategory = w.category;
      state.optWeapon = wid;
      document.getElementById('optCategory').value = w.category;
      populateOptimizerWeapons();
      switchTab('optimizer');
      runOptimizerUI();
      return;
    }
    const ownBtn = e.target.closest('[data-toggle-owned]');
    if (ownBtn) {
      const aid = ownBtn.dataset.toggleOwned;
      if (state.ownedArmors.has(aid)) state.ownedArmors.delete(aid);
      else state.ownedArmors.add(aid);
      saveOwnedArmors();
      openInspectModal('armor', aid);
      if (state.tab === 'catalog') renderCatalog();
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
}

async function init() {
  syncHeaderControls();
  bindEvents();

  try {
    const [catalogRes, buildsRes, logRes, auditRes] = await Promise.all([
      fetch('./data/mhn-catalog.json'),
      fetch('./data/meta-builds.json'),
      fetch('./data/sync-log.json').catch(() => null),
      fetch('./data/phase5-audit-report.json').catch(() => fetch('./data/phase4-audit-report.json').catch(() => null)),
    ]);
    state.catalog = await catalogRes.json();
    state.builds = await buildsRes.json();
    state.syncLog = logRes && logRes.ok ? await logRes.json() : [];
    state.auditReport = auditRes && auditRes.ok ? await auditRes.json() : null;

    const meta = state.catalog.meta;
    document.getElementById('dataStamp').textContent =
      `Offiziell (${meta.updatedAt}) · ${meta.weaponCount} Waffen · ${meta.armorCount} Rüstungen · Optimizer`;
    document.getElementById('tabBuildsCount').textContent = state.builds.length;
    document.getElementById('tabCatalogCount').textContent = (meta.weaponCount + meta.armorCount).toLocaleString('de-DE');
    document.getElementById('countWeapons').textContent = meta.weaponCount;
    document.getElementById('countArmors').textContent = meta.armorCount;
    const optWTotal = document.getElementById('optWeaponTotal');
    const optATotal = document.getElementById('optArmorTotal');
    if (optWTotal) optWTotal.textContent = meta.weaponCount;
    if (optATotal) optATotal.textContent = meta.armorCount;

    renderWeaponCategoryStrip();
    renderModeFilterStrip();
    renderElementFilterStrip();
    renderVerificationFilterStrip();
    initAllHorizontalNavs();
    renderGlobalSummaryBar();
    renderBuilds();
    initOptimizerControls();
    updateResumeButtonVisibility();
    renderSources();
    checkSharedBuildHash();
  } catch (err) {
    document.getElementById('buildsGrid').innerHTML = `
      <div class="empty-state">
        <strong>Fehler beim Laden der Daten</strong>
        <p>${esc(err.message)}</p>
      </div>
    `;
  }

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
