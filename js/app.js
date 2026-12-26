const SLOT_ORDER = ['HEAD', 'CHEST', 'ARMS', 'WAIST', 'LEGS'];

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
  NO_ELEMENT: { de: 'Rohschaden', en: 'Raw', color: '#cbd5e1' },
  FARM: { de: 'Teilezerstörer / Farm', en: 'Partbreaker / Farm', color: '#34d399' },
};

const state = {
  catalog: null,
  builds: [],
  tab: 'builds',
  bodyType: localStorage.getItem('mhn_bodyType') || 'm',
  lang: localStorage.getItem('mhn_lang') || 'de',
  onlyFavs: false,
  favs: new Set(JSON.parse(localStorage.getItem('mhn_favs') || '[]')),
  // Builds filters
  weaponCategory: 'ALL',
  elementFilter: 'ALL',
  buildQuery: '',
  // Catalog filters
  catalogType: 'weapons',
  catalogSub: 'ALL',
  catalogMonster: 'ALL',
  catalogElement: 'ALL',
  catalogQuery: '',
  catalogLimit: 60,
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getDisplayNames(item) {
  if (state.lang === 'en') return { primary: item.nameEn, secondary: '' };
  if (state.lang === 'both') {
    return {
      primary: item.nameDe,
      secondary: item.nameEn !== item.nameDe ? item.nameEn : '',
    };
  }
  return { primary: item.nameDe, secondary: '' };
}

function getForgeName(weapon) {
  if (state.lang === 'en') return weapon.forgeNameEn || '';
  return weapon.forgeNameDe || '';
}

function getSkillName(skillId) {
  const sk = state.catalog?.skills?.[skillId];
  if (!sk) return skillId;
  return state.lang === 'en' ? sk.nameEn : sk.nameDe;
}

function getMonsterName(monsterId) {
  if (!monsterId) return '';
  const m = state.catalog?.monsters?.[monsterId];
  if (!m) return '';
  return state.lang === 'en' ? m.nameEn : m.nameDe;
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
}

// ==================== BUILDS VIEW ====================
function renderWeaponCategoryStrip() {
  const strip = document.getElementById('weaponCategoryStrip');
  const cats = state.catalog.weaponCategories;
  const counts = {};
  for (const b of state.builds) {
    counts[b.category] = (counts[b.category] || 0) + 1;
  }

  const items = [
    { id: 'ALL', label: state.lang === 'en' ? 'All Weapons' : 'Alle Waffen', count: state.builds.length },
    ...Object.entries(cats).map(([id, meta]) => ({
      id,
      label: state.lang === 'en' ? meta.en : meta.de,
      count: counts[id] || 0,
    })),
  ];

  strip.innerHTML = items
    .map(
      (c) => `
      <button type="button" class="chip ${state.weaponCategory === c.id ? 'active' : ''}" data-cat="${esc(c.id)}">
        <span>${esc(c.label)}</span>
        <span class="chip-count">${c.count}</span>
      </button>
    `
    )
    .join('');
}

function renderElementFilterStrip() {
  const strip = document.getElementById('elementFilterStrip');
  const order = ['ALL', 'FIRE', 'WATER', 'THUNDER', 'ICE', 'DRAGON', 'BLAST', 'POISON', 'PARALYSIS', 'NO_ELEMENT', 'FARM'];
  strip.innerHTML = order
    .map((el) => {
      const m = ELEMENT_META[el];
      const label = state.lang === 'en' ? m.en : m.de;
      return `
        <button type="button" class="chip ${state.elementFilter === el ? 'active' : ''}" data-el="${esc(el)}">
          ${el !== 'ALL' ? `<span class="el-dot" style="background:${m.color}"></span>` : ''}
          <span>${esc(label)}</span>
        </button>
      `;
    })
    .join('');
}

function matchesBuildQuery(build, q) {
  if (!q) return true;
  const w = state.catalog.weapons[build.weapon];
  const parts = [
    build.titleDe,
    build.titleEn,
    build.focusDe,
    build.focusEn,
    w.nameDe,
    w.nameEn,
    w.forgeNameDe,
    w.forgeNameEn,
    getMonsterName(w.monsterId),
    state.catalog.weaponCategories[build.category]?.de,
    state.catalog.weaponCategories[build.category]?.en,
  ];
  for (const slot of SLOT_ORDER) {
    const a = state.catalog.armors[build.armor[slot]];
    parts.push(a.nameDe, a.nameEn, getMonsterName(a.monsterId));
  }
  for (const s of build.computedSkills) {
    const sk = state.catalog.skills[s.id];
    if (sk) parts.push(sk.nameDe, sk.nameEn);
  }
  return parts.join(' ').toLowerCase().includes(q);
}

function renderBuilds() {
  const grid = document.getElementById('buildsGrid');
  const q = state.buildQuery.trim().toLowerCase();

  const filtered = state.builds.filter((b) => {
    if (state.onlyFavs && !state.favs.has(b.id)) return false;
    if (state.weaponCategory !== 'ALL' && b.category !== state.weaponCategory) return false;
    if (state.elementFilter === 'FARM') {
      if (b.playstyle !== 'FARM') return false;
    } else if (state.elementFilter !== 'ALL' && b.element !== state.elementFilter) {
      return false;
    }
    return matchesBuildQuery(b, q);
  });

  const metaEl = document.getElementById('buildsResultMeta');
  metaEl.textContent =
    state.lang === 'en'
      ? `${filtered.length} of ${state.builds.length} Meta Sets`
      : `${filtered.length} von ${state.builds.length} Top-Sets`;

  if (!filtered.length) {
    grid.innerHTML = `
      <div class="empty-state">
        <strong>${state.lang === 'en' ? 'No matching sets found' : 'Keine passenden Sets gefunden'}</strong>
        <p>${state.lang === 'en' ? 'Try clearing a filter or search term.' : 'Filter zurücksetzen oder anderen Suchbegriff probieren.'}</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map((b) => renderBuildCard(b)).join('');
}

function renderGearTile({ type, item, slotLabel, isWeapon = false }) {
  const names = getDisplayNames(item);
  const imgUrl = isWeapon ? item.imageUrl : getArmorImage(item);
  const monster = item.monsterId ? state.catalog.monsters[item.monsterId] : null;
  const monsterName = monster ? (state.lang === 'en' ? monster.nameEn : monster.nameDe) : (state.lang === 'en' ? item.seriesEn : item.seriesDe);
  const forgeName = isWeapon ? getForgeName(item) : '';
  const elColor = isWeapon ? (ELEMENT_META[item.element]?.color || '#e5b85b') : '';

  return `
    <button type="button" class="gear-tile ${isWeapon ? 'is-weapon' : ''}" data-inspect-type="${type}" data-inspect-id="${esc(item.id)}" ${isWeapon ? `style="border-color:${elColor}55"` : ''}>
      <div class="tile-top">
        <span class="slot-label">${esc(slotLabel)}</span>
        ${monster?.iconUrl ? `<img class="monster-mini" src="${esc(monster.iconUrl)}" alt="${esc(monsterName)}" loading="lazy" />` : ''}
      </div>
      <div class="tile-visual">
        <img src="${esc(imgUrl)}" alt="${esc(names.primary)}" loading="lazy" />
      </div>
      <div class="tile-name">${esc(names.primary)}</div>
      ${names.secondary ? `<div class="tile-name-alt">${esc(names.secondary)}</div>` : ''}
      ${forgeName ? `<div class="tile-forge">${state.lang === 'en' ? 'Forge:' : 'Schmieden:'} ${esc(forgeName)}</div>` : ''}
      <div class="tile-monster">${esc(monsterName || 'Monster Hunter Now')}</div>
    </button>
  `;
}

function renderBuildCard(b) {
  const w = state.catalog.weapons[b.weapon];
  const catMeta = state.catalog.weaponCategories[b.category];
  const catName = state.lang === 'en' ? catMeta.en : catMeta.de;
  const elMeta = ELEMENT_META[b.element] || ELEMENT_META.NO_ELEMENT;
  const isFav = state.favs.has(b.id);
  const tierClass = b.tagDe.includes('FARM') ? 'farm' : b.tagDe.includes('S+') ? '' : 's';

  const weaponTile = renderGearTile({
    type: 'weapon',
    item: w,
    slotLabel: getSlotLabel('WEAPON'),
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

  const topSkills = b.computedSkills
    .slice(0, 7)
    .map((s) => {
      const sk = state.catalog.skills[s.id];
      const maxLvl = sk?.maxLevel || 5;
      const isMax = s.level >= maxLvl;
      return `
        <span class="skill-pill ${isMax ? 'is-max' : ''}">
          <span>${esc(getSkillName(s.id))}</span>
          <span class="skill-lvl">St. ${s.level}</span>
        </span>
      `;
    })
    .join('');

  return `
    <article class="build-card">
      <div class="build-header">
        <div class="build-title-wrap">
          <div class="build-badges">
            <span class="badge badge-tier ${tierClass}">${esc(b.tagDe)}</span>
            <span class="badge badge-cat">${esc(catName)}</span>
            <span class="badge badge-el">
              <span class="el-dot" style="background:${elMeta.color}"></span>
              ${esc(getElementLabel(b.element))}
            </span>
          </div>
          <h2 class="build-title">${esc(state.lang === 'en' ? b.titleEn : b.titleDe)}</h2>
          <p class="build-focus">${esc(state.lang === 'en' ? b.focusEn : b.focusDe)}</p>
        </div>
        <button type="button" class="build-fav-btn ${isFav ? 'active' : ''}" data-fav-id="${esc(b.id)}" aria-label="Als Favorit merken" title="Set merken">★</button>
      </div>
      <div class="gear-grid">
        ${weaponTile}
        ${armorTiles}
      </div>
      <div class="build-skills">
        ${topSkills}
      </div>
    </article>
  `;
}

// ==================== FULL VISUAL CATALOG VIEW ====================
function populateCatalogFilters() {
  const subSel = document.getElementById('catalogSubFilter');
  const monSel = document.getElementById('catalogMonsterFilter');
  const elSel = document.getElementById('catalogElementFilter');

  if (state.catalogType === 'weapons') {
    const opts = [
      `<option value="ALL">${state.lang === 'en' ? 'All Weapon Types' : 'Alle Waffenarten'}</option>`,
      ...Object.entries(state.catalog.weaponCategories).map(
        ([id, m]) => `<option value="${esc(id)}">${esc(state.lang === 'en' ? m.en : m.de)}</option>`
      ),
    ];
    subSel.innerHTML = opts.join('');
    elSel.classList.remove('hidden');
    elSel.innerHTML = ['ALL', 'FIRE', 'WATER', 'THUNDER', 'ICE', 'DRAGON', 'BLAST', 'POISON', 'PARALYSIS', 'SLEEP', 'NO_ELEMENT']
      .map((el) => {
        const label = el === 'ALL' ? (state.lang === 'en' ? 'All Elements' : 'Alle Elemente') : (ELEMENT_META[el]?.[state.lang === 'en' ? 'en' : 'de'] || el);
        return `<option value="${el}">${esc(label)}</option>`;
      })
      .join('');
  } else {
    subSel.innerHTML = [
      `<option value="ALL">${state.lang === 'en' ? 'All Armor Slots' : 'Alle Rüstungs-Slots'}</option>`,
      ...SLOT_ORDER.map((s) => `<option value="${s}">${esc(getSlotLabel(s))}</option>`),
    ].join('');
    elSel.classList.add('hidden');
  }
  subSel.value = state.catalogSub;
  if (state.catalogType === 'weapons') elSel.value = state.catalogElement;

  const monstersSorted = Object.values(state.catalog.monsters).sort((a, b) =>
    (state.lang === 'en' ? a.nameEn : a.nameDe).localeCompare(state.lang === 'en' ? b.nameEn : b.nameDe, 'de')
  );
  monSel.innerHTML = [
    `<option value="ALL">${state.lang === 'en' ? 'All Monsters' : 'Alle Monster'}</option>`,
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
      const hay = [
        item.nameDe,
        item.nameEn,
        item.forgeNameDe,
        item.forgeNameEn,
        item.seriesDe,
        item.seriesEn,
        getMonsterName(item.monsterId),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  document.getElementById('catalogResultMeta').textContent = `${filtered.length} ${isWeapons ? 'Waffen' : 'Rüstungsteile'}`;

  const visible = filtered.slice(0, state.catalogLimit);
  if (!visible.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">Keine Teile gefunden.</div>`;
  } else {
    grid.innerHTML = visible
      .map((item) =>
        renderGearTile({
          type: isWeapons ? 'weapon' : 'armor',
          item,
          slotLabel: isWeapons
            ? (state.catalog.weaponCategories[item.category]?.short || item.category)
            : getSlotLabel(item.slot),
          isWeapon: isWeapons,
        })
      )
      .join('');
  }

  const loadMoreBtn = document.getElementById('loadMoreCatalog');
  if (filtered.length > state.catalogLimit) {
    loadMoreBtn.classList.remove('hidden');
    loadMoreBtn.textContent = `Mehr anzeigen (${visible.length} / ${filtered.length})`;
  } else {
    loadMoreBtn.classList.add('hidden');
  }
}

// ==================== VISUAL ZOOM MODAL ====================
function openInspectModal(type, id) {
  const modal = document.getElementById('itemModal');
  const body = document.getElementById('modalBody');
  const isWeapon = type === 'weapon';
  const item = isWeapon ? state.catalog.weapons[id] : state.catalog.armors[id];
  if (!item) return;

  const monster = item.monsterId ? state.catalog.monsters[item.monsterId] : null;
  const monsterName = monster ? (state.lang === 'en' ? monster.nameEn : monster.nameDe) : (item.seriesDe || '');
  const visualsHtml = isWeapon
    ? `
      <div class="modal-img-card">
        <img src="${esc(item.imageUrl)}" alt="${esc(item.nameDe)}" />
        <div class="modal-img-cap">${esc(state.catalog.weaponCategories[item.category]?.de || item.category)}</div>
      </div>
    `
    : `
      <div class="modal-img-card">
        <img src="${esc(item.mImageUrl)}" alt="${esc(item.nameDe)} Typ A" />
        <div class="modal-img-cap">Typ A (♂)</div>
      </div>
      <div class="modal-img-card">
        <img src="${esc(item.fImageUrl)}" alt="${esc(item.nameDe)} Typ B" />
        <div class="modal-img-cap">Typ B (♀)</div>
      </div>
    `;

  const statsHtml = isWeapon
    ? `
      <span class="stat-chip">Angriff (G10.5): <strong>${item.attack}</strong></span>
      ${item.elementAttack ? `<span class="stat-chip">${esc(getElementLabel(item.element))}: <strong>${item.elementAttack}</strong></span>` : ''}
      <span class="stat-chip">Affinität: <strong>${item.critical > 0 ? '+' : ''}${item.critical}%</strong></span>
      <span class="stat-chip">Ab Grad: <strong>G${item.minGrade}</strong></span>
    `
    : `
      <span class="stat-chip">Slot: <strong>${esc(getSlotLabel(item.slot))}</strong></span>
      <span class="stat-chip">Verteidigung (Max): <strong>${item.maxDefense}</strong></span>
      <span class="stat-chip">Gleitschmelz-Plätze: <strong>${item.driftsmeltSlots}</strong></span>
      <span class="stat-chip">Ab Grad: <strong>G${item.minGrade}</strong></span>
    `;

  const skillsHtml = item.skills?.length
    ? item.skills
        .map((s) => `<span class="skill-pill"><span>${esc(getSkillName(s.id))}</span><span class="skill-lvl">St. ${s.level}</span></span>`)
        .join('')
    : `<span class="muted">Keine eingebauten Fähigkeiten</span>`;

  const matchingBuilds = state.builds.filter((b) =>
    isWeapon ? b.weapon === id : Object.values(b.armor).includes(id)
  );

  body.innerHTML = `
    <div class="modal-visuals">${visualsHtml}</div>
    <h2 class="modal-title" id="modalTitle">${esc(item.nameDe)}</h2>
    <div class="modal-subtitle">
      Englisch: ${esc(item.nameEn)}
      ${item.forgeNameDe ? ` · Schmiedename: ${esc(item.forgeNameDe)}` : ''}
    </div>
    ${
      monsterName
        ? `<div class="modal-monster-row">
            ${monster?.iconUrl ? `<img src="${esc(monster.iconUrl)}" alt="${esc(monsterName)}" />` : ''}
            <span>Monster / Set: ${esc(monsterName)}</span>
          </div>`
        : ''
    }
    <div class="modal-stats">${statsHtml}</div>
    <div class="modal-section-title">Fähigkeiten (Max-Grad)</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;">${skillsHtml}</div>
    ${
      matchingBuilds.length
        ? `<div class="modal-actions">
            <button type="button" class="btn-secondary" data-filter-item-name="${esc(item.nameDe)}">
              ${matchingBuilds.length} Top-Kombi${matchingBuilds.length > 1 ? 's' : ''} mit diesem Teil zeigen
            </button>
          </div>`
        : ''
    }
  `;

  modal.classList.remove('hidden');
}

function closeModal() {
  document.getElementById('itemModal').classList.add('hidden');
}

// ==================== SOURCES VIEW ====================
function renderSources() {
  const grid = document.getElementById('sourcesGrid');
  const sources = state.catalog.meta.communitySources || [];
  grid.innerHTML = sources
    .map(
      (s) => `
      <a class="source-item" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">
        <strong>${esc(s.name)}</strong>
        <span>${esc(s.url)}</span>
      </a>
    `
    )
    .join('');
}

// ==================== TAB SWITCHING ====================
function switchTab(tabName) {
  state.tab = tabName;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.view').forEach((v) => {
    v.classList.toggle('active', v.id === `view-${tabName}`);
  });
  if (tabName === 'catalog') {
    populateCatalogFilters();
    renderCatalog();
  }
}

// ==================== INIT & EVENTS ====================
function bindEvents() {
  // Body type toggle (Typ A / Typ B)
  document.querySelectorAll('[data-body]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.bodyType = btn.dataset.body;
      localStorage.setItem('mhn_bodyType', state.bodyType);
      syncHeaderControls();
      renderBuilds();
      if (state.tab === 'catalog') renderCatalog();
    });
  });

  // Language toggle (DE / DE+EN / EN)
  document.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.lang = btn.dataset.lang;
      localStorage.setItem('mhn_lang', state.lang);
      syncHeaderControls();
      renderWeaponCategoryStrip();
      renderElementFilterStrip();
      renderBuilds();
      if (state.tab === 'catalog') {
        populateCatalogFilters();
        renderCatalog();
      }
    });
  });

  // Favorites filter toggle
  document.getElementById('favToggleBtn').addEventListener('click', () => {
    state.onlyFavs = !state.onlyFavs;
    syncHeaderControls();
    if (state.tab !== 'builds') switchTab('builds');
    renderBuilds();
  });

  // Main tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Weapon category chips
  document.getElementById('weaponCategoryStrip').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-cat]');
    if (!chip) return;
    state.weaponCategory = chip.dataset.cat;
    renderWeaponCategoryStrip();
    renderBuilds();
  });

  // Element filter chips
  document.getElementById('elementFilterStrip').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-el]');
    if (!chip) return;
    state.elementFilter = chip.dataset.el;
    renderElementFilterStrip();
    renderBuilds();
  });

  // Build search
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

  // Build cards delegated clicks (favorite + inspect tile)
  document.getElementById('buildsGrid').addEventListener('click', (e) => {
    const fav = e.target.closest('[data-fav-id]');
    if (fav) {
      const id = fav.dataset.favId;
      if (state.favs.has(id)) state.favs.delete(id);
      else state.favs.add(id);
      saveFavs();
      renderBuilds();
      return;
    }
    const tile = e.target.closest('[data-inspect-id]');
    if (tile) {
      openInspectModal(tile.dataset.inspectType, tile.dataset.inspectId);
    }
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

  document.getElementById('catalogSearch').addEventListener('input', (e) => {
    state.catalogQuery = e.target.value;
    state.catalogLimit = 60;
    renderCatalog();
  });

  document.getElementById('catalogSubFilter').addEventListener('change', (e) => {
    state.catalogSub = e.target.value;
    state.catalogLimit = 60;
    renderCatalog();
  });

  document.getElementById('catalogMonsterFilter').addEventListener('change', (e) => {
    state.catalogMonster = e.target.value;
    state.catalogLimit = 60;
    renderCatalog();
  });

  document.getElementById('catalogElementFilter').addEventListener('change', (e) => {
    state.catalogElement = e.target.value;
    state.catalogLimit = 60;
    renderCatalog();
  });

  document.getElementById('loadMoreCatalog').addEventListener('click', () => {
    state.catalogLimit += 60;
    renderCatalog();
  });

  document.getElementById('catalogGrid').addEventListener('click', (e) => {
    const tile = e.target.closest('[data-inspect-id]');
    if (tile) openInspectModal(tile.dataset.inspectType, tile.dataset.inspectId);
  });

  // Modal close & filter jump
  document.getElementById('itemModal').addEventListener('click', (e) => {
    if (e.target.closest('[data-close-modal]')) {
      closeModal();
      return;
    }
    const jump = e.target.closest('[data-filter-item-name]');
    if (jump) {
      const term = jump.dataset.filterItemName;
      closeModal();
      state.weaponCategory = 'ALL';
      state.elementFilter = 'ALL';
      state.onlyFavs = false;
      state.buildQuery = term;
      document.getElementById('buildSearch').value = term;
      document.getElementById('clearBuildSearch').classList.remove('hidden');
      syncHeaderControls();
      renderWeaponCategoryStrip();
      renderElementFilterStrip();
      switchTab('builds');
      renderBuilds();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });
}

async function init() {
  syncHeaderControls();
  bindEvents();

  try {
    const [catalogRes, buildsRes] = await Promise.all([
      fetch('./data/mhn-catalog.json'),
      fetch('./data/meta-builds.json'),
    ]);
    state.catalog = await catalogRes.json();
    state.builds = await buildsRes.json();

    const meta = state.catalog.meta;
    document.getElementById('dataStamp').textContent =
      `Offiziell (${meta.updatedAt}) · ${meta.weaponCount} Waffen · ${meta.armorCount} Rüstungen`;
    document.getElementById('tabBuildsCount').textContent = state.builds.length;
    document.getElementById('tabCatalogCount').textContent = (meta.weaponCount + meta.armorCount).toLocaleString('de-DE');
    document.getElementById('countWeapons').textContent = meta.weaponCount;
    document.getElementById('countArmors').textContent = meta.armorCount;

    renderWeaponCategoryStrip();
    renderElementFilterStrip();
    renderBuilds();
    renderSources();
  } catch (err) {
    document.getElementById('buildsGrid').innerHTML = `
      <div class="empty-state">
        <strong>Fehler beim Laden der Daten</strong>
        <p>${esc(err.message)}</p>
        <p>Starte die App über einen lokalen Webserver (z. B. <code>python3 -m http.server 8080</code>).</p>
      </div>
    `;
  }

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
