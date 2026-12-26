#!/usr/bin/env python3
"""
Monster Hunter Now — Hardened Official Data Sync, Schema Validation & Changelog Pipeline (0 € / Free)

Reads official equipment, weapon, monster, skill, weapon-spec, grade-progression,
and image data from https://monsterhunternow.com (DE + EN), validates schema, uniqueness,
referential integrity & plausibility, detects additions/updates/removals, and atomically updates:
  - data/mhn-catalog.json
  - data/sync-log.json

Usage:
  python3 scripts/sync_official_data.py --fetch [--skip-if-unchanged]
  python3 scripts/sync_official_data.py --from-dir /path/to/html_dir [--skip-if-unchanged]
  python3 scripts/sync_official_data.py --from-json /path/to/pages.json [--data-dir /tmp/test]

Exit codes:
  0 — Sync succeeded (prints SYNC_STATUS=UPDATED or SYNC_STATUS=NO_CHANGES)
  1 — Fetch, parse, or validation failed (last known good catalog preserved untouched!)
"""

import argparse
import datetime
import hashlib
import html as html_lib
import json
import os
import pathlib
import re
import sys
import time
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = ROOT / "data"

OFFICIAL_URLS = {
    "mhn_armor_de.html": "https://monsterhunternow.com/de/armor",
    "mhn_armor_en.html": "https://monsterhunternow.com/en/armor",
    "mhn_weapons_de.html": "https://monsterhunternow.com/de/weapons",
    "mhn_weapons_en.html": "https://monsterhunternow.com/en/weapons",
}

WEAPON_CATEGORY_NAMES = {
    "GREAT_SWORD": {"de": "Großschwert", "en": "Great Sword", "short": "GS"},
    "LONG_SWORD": {"de": "Langschwert", "en": "Long Sword", "short": "LS"},
    "SWORD_SHIELD": {"de": "Schwert & Schild", "en": "Sword & Shield", "short": "S&S"},
    "DUAL_BLADES": {"de": "Doppelklingen", "en": "Dual Blades", "short": "DB"},
    "HAMMER": {"de": "Hammer", "en": "Hammer", "short": "Hammer"},
    "HUNTING_HORN": {"de": "Jagdhorn", "en": "Hunting Horn", "short": "HH"},
    "LANCE": {"de": "Lanze", "en": "Lance", "short": "Lanze"},
    "GUNLANCE": {"de": "Gewehrlanze", "en": "Gunlance", "short": "GL"},
    "SWITCH_AXE": {"de": "Morph-Axt", "en": "Switch Axe", "short": "SA"},
    "CHARGE_BLADE": {"de": "Energieklinge", "en": "Charge Blade", "short": "CB"},
    "INSECT_GLAIVE": {"de": "Insektenglefe", "en": "Insect Glaive", "short": "IG"},
    "LIGHT_BOWGUN": {"de": "Leichtes Bogengewehr", "en": "Light Bowgun", "short": "LBG"},
    "HEAVY_BOWGUN": {"de": "Schweres Bogengewehr", "en": "Heavy Bowgun", "short": "HBG"},
    "BOW": {"de": "Bogen", "en": "Bow", "short": "Bogen"},
}

VALID_SLOTS = {"HEAD", "CHEST", "ARMS", "WAIST", "LEGS"}

SLOT_MAP = {
    "HEAD": "HEAD",
    "CHEST": "CHEST",
    "ARMS": "ARMS",
    "TORSO": "WAIST",
    "LEGS": "LEGS",
}

RECOIL_NEED = {
    "RECOIL_SMALL": 0,
    "RECOIL_MEDIUM": 1,
    "RECOIL_LARGE": 2,
    "RECOIL_EXTRALARGE": 3,
    "RECOIL_VERY_LARGE": 3,
}

RELOAD_NEED = {
    "RELOAD_FAST": 0,
    "RELOAD_VERY_FAST": 0,
    "RELOAD_MEDIUM": 1,
    "RELOAD_SLOW": 2,
    "RELOAD_VERY_SLOW": 3,
    "RELOAD_VERYSLOW": 3,
}

# Verified standard + mysterious driftstone pool in MHN (2025/2026)
DRIFTSMELT_POOL = [
    "FIRE_ATTACK",
    "WATER_ATTACK",
    "THUNDER_ATTACK",
    "ICE_ATTACK",
    "DRAGON_ATTACK",
    "CRITICAL_EYE",
    "WEAKNESS_EXPLOIT",
    "CRITICAL_BOOST",
    "BURST",
    "ATTACK_BOOST",
    "PERFECT_EVADE_ATTACK_BOOST",
    "SNEAK_ATTACK",
    "FIGHTING_SPIRIT",
    "OFFENSIVE_GUARD",
    "PARTBREAKER",
    "BUILDUP_BOOST",
    "MORPH_BOOST",
    "CRITICAL_RANGE_BOOST",
    "JUST_CHARGE",
    "SPECIAL_BOOST",
    "HEAD_ON_FIGHT",
    "MOVE_FORWARD_STRENGTHEN",
    "RESUSCITATE",
    "AIRBORNE",
    "SLUGGER",
    "POISON_ATTACK",
    "PARALYSIS_ATTACK",
    "SLEEP_ATTACK",
    "BLAST_ATTACK",
    "GUARD",
    "DIVINE_BLESSING",
    "HEALTH_BOOST",
    "GUTS",
    "EVADE_EXTENDER",
    "ARTFUL_DODGER",
    "EARPLUGS",
]


def clean_name(s: str) -> str:
    return re.sub(r"[\s\u00a0]+\d+$", "", s or "").strip()


def extract_island(raw_html: str) -> dict:
    if not raw_html or not raw_html.strip():
        raise ValueError("Empty HTML payload received from data source.")
    m = re.search(r'<root-island\s+component="([^"]+)"\s+props="([^"]+)"', raw_html)
    if not m:
        raise ValueError("Could not find <root-island> payload in official HTML (upstream format may have changed).")
    payload = json.loads(html_lib.unescape(m.group(2)))
    if not isinstance(payload, dict) or not payload:
        raise ValueError("Parsed <root-island> payload is empty or not a JSON object.")
    return payload


def fetch_html(url: str, retries: int = 3) -> str:
    last_err = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(
                url,
                headers={"User-Agent": "Mozilla/5.0 (compatible; MHN-Visual-Sets-Sync/6.0)"},
            )
            with urllib.request.urlopen(req, timeout=30) as resp:
                status = getattr(resp, "status", 200)
                if status != 200:
                    raise RuntimeError(f"HTTP {status} for {url}")
                text = resp.read().decode("utf-8", errors="ignore")
                if len(text) < 1000:
                    raise RuntimeError(f"Suspiciously short response ({len(text)} bytes) for {url}")
                return text
        except Exception as err:
            last_err = err
            if attempt < retries:
                time.sleep(2 * attempt)
    raise RuntimeError(f"Failed to fetch {url} after {retries} attempts: {last_err}")


def load_official_pages(from_dir: pathlib.Path | None, from_json: pathlib.Path | None) -> dict:
    if from_json:
        raw = json.loads(from_json.read_text(encoding="utf-8"))
        for fname in OFFICIAL_URLS:
            if fname not in raw or not isinstance(raw[fname], dict):
                raise ValueError(f"Missing required page payload '{fname}' in {from_json}")
        return raw

    pages = {}
    for fname, url in OFFICIAL_URLS.items():
        if from_dir:
            fpath = from_dir / fname
            if not fpath.exists():
                raise FileNotFoundError(f"Expected HTML file missing: {fpath}")
            raw = fpath.read_text(encoding="utf-8", errors="ignore")
        else:
            print(f"Fetching {url} ...")
            raw = fetch_html(url)
        pages[fname] = extract_island(raw)
    return pages


def map_series_to_monster(series_key: str, monster_keys: set[str]) -> str | None:
    if not series_key:
        return None
    norm = series_key.replace("SERIES_", "").replace("_", "").lower()
    if norm in monster_keys:
        return norm
    aliases = {
        "coral": "coralpukeipukei",
        "azure": "azurerathalos",
        "pink": "pinkrathian",
        "blackdiablos": "blackdiablos",
        "silverrathalos": "silverrathalos",
        "goldrathian": "goldrathian",
        "brutetigrex": "brutetigrex",
        "stygianzinogre": "stygianzinogre",
        "violetmizutsune": "violetmizutsune",
        "acidicglavenus": "acidicglavenus",
        "fulguranjanath": "fulguranjanath",
        "ebonyodogaron": "ebonyodogaron",
        "aurorasomnacanth": "aurorasomnacanth",
        "vipertobikadachi": "vipertobikadachi",
        "nightshadepaolumu": "nightshadepaolumu",
    }
    if norm in aliases and aliases[norm] in monster_keys:
        return aliases[norm]
    return None


def extract_weapon_spec(wobj: dict) -> dict | None:
    cat = wobj.get("category")
    if cat == "BOW" and wobj.get("bowSpec"):
        arrows = [a.replace("ARROW_", "") for a in wobj["bowSpec"].get("arrows", [])]
        return {"arrows": arrows}
    if cat in ("LIGHT_BOWGUN", "HEAVY_BOWGUN") and wobj.get("bowgunSpec"):
        ammo_list = []
        req_recoil = 0
        req_reload = 0
        for a in wobj["bowgunSpec"].get("ammo", []):
            rec = a.get("recoil", "RECOIL_SMALL")
            rel = a.get("reload", "RELOAD_FAST")
            req_recoil = max(req_recoil, RECOIL_NEED.get(rec, 1))
            req_reload = max(req_reload, RELOAD_NEED.get(rel, 1))
            ammo_list.append({
                "type": (a.get("type") or {}).get("type", "NORMAL"),
                "element": (a.get("type") or {}).get("element", "NO_ELEMENT"),
                "cap": int(a.get("capacity") or 0),
                "recoil": rec.replace("RECOIL_", ""),
                "reload": rel.replace("RELOAD_", ""),
            })
        return {"ammo": ammo_list, "reqRecoil": min(req_recoil, 3), "reqReload": min(req_reload, 3)}
    if cat == "GUNLANCE" and wobj.get("gunlanceSpec"):
        st = wobj["gunlanceSpec"].get("shellingType", "").replace("SHELLING_", "")
        return {"shellingType": st}
    if cat == "CHARGE_BLADE" and wobj.get("chargeBladeSpec"):
        pt = wobj["chargeBladeSpec"].get("phialType", "").replace("PHIAL_", "")
        return {"phialType": pt}
    if cat == "SWITCH_AXE" and wobj.get("switchAxeSpec"):
        pt = wobj["switchAxeSpec"].get("phialType", "").replace("PHIAL_", "")
        return {
            "phialType": pt,
            "swordElement": wobj["switchAxeSpec"].get("swordModeElementAttack", 0),
        }
    if cat == "HUNTING_HORN" and wobj.get("huntingHornSpec"):
        mels = [m.replace("MELODY_", "") for m in wobj["huntingHornSpec"].get("melody", [])]
        return {"melodies": mels}
    if cat == "INSECT_GLAIVE" and wobj.get("insectGlaiveSpec"):
        ig = wobj["insectGlaiveSpec"]
        return {
            "kinsectAttr": (ig.get("attackAttribute") or "").replace("ATTACK_ATTRIBUTE_", ""),
            "kinsectParam": (ig.get("parameterType") or "").replace("PARAMETER_TYPE_", ""),
        }
    return None


def pick_grade_snapshot(grades: list[dict], target_grade: int) -> dict | None:
    eligible = [g for g in grades if g.get("grade", 0) <= target_grade]
    if eligible:
        return eligible[-1]
    return None


def compute_content_hash(catalog: dict) -> str:
    """Deterministic SHA-256 hash over semantic game data (ignoring volatile dates/sync metadata)."""
    semantic = {
        "weaponCategories": catalog.get("weaponCategories", {}),
        "driftsmeltPool": catalog.get("driftsmeltPool", []),
        "monsters": catalog.get("monsters", {}),
        "skills": catalog.get("skills", {}),
        "armors": catalog.get("armors", {}),
        "weapons": catalog.get("weapons", {}),
    }
    blob = json.dumps(semantic, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(blob).hexdigest()[:16]


def compute_catalog_diff(new_catalog: dict, old_catalog: dict | None) -> dict:
    def diff_map(new_m: dict, old_m: dict):
        old_keys = set(old_m.keys())
        new_keys = set(new_m.keys())
        added = sorted(new_keys - old_keys)
        removed = sorted(old_keys - new_keys)
        updated = sorted(
            k for k in (new_keys & old_keys)
            if json.dumps(new_m[k], sort_keys=True) != json.dumps(old_m[k], sort_keys=True)
        )
        return added, removed, updated

    old_c = old_catalog or {}
    w_add, w_rem, w_upd = diff_map(new_catalog.get("weapons", {}), old_c.get("weapons", {}))
    a_add, a_rem, a_upd = diff_map(new_catalog.get("armors", {}), old_c.get("armors", {}))
    m_add, m_rem, m_upd = diff_map(new_catalog.get("monsters", {}), old_c.get("monsters", {}))
    s_add, s_rem, s_upd = diff_map(new_catalog.get("skills", {}), old_c.get("skills", {}))

    return {
        "weaponsAdded": w_add,
        "weaponsRemoved": w_rem,
        "weaponsUpdated": w_upd,
        "armorsAdded": a_add,
        "armorsRemoved": a_rem,
        "armorsUpdated": a_upd,
        "monstersAdded": m_add,
        "monstersRemoved": m_rem,
        "monstersUpdated": m_upd,
        "skillsAdded": s_add,
        "skillsRemoved": s_rem,
        "skillsUpdated": s_upd,
    }


def validate_catalog(catalog: dict, old_catalog: dict | None = None, allow_large_drop: bool = False, min_counts: dict | None = None) -> tuple[bool, list[str]]:
    """
    Strict pre-publish schema, uniqueness, referential-integrity & plausibility validator.
    Protects the live app against broken upstream HTML, empty payloads, missing required fields,
    invalid references, or sudden data drops.
    """
    errors = []
    floors = min_counts or {"weapons": 500, "armors": 250, "monsters": 50, "skills": 100, "driftsmeltPool": 20}

    for req_key in ("meta", "weaponCategories", "driftsmeltPool", "monsters", "skills", "armors", "weapons"):
        if req_key not in catalog or catalog[req_key] is None:
            errors.append(f"Missing required top-level key: {req_key}")
    if errors:
        return False, errors

    weapons = catalog["weapons"]
    armors = catalog["armors"]
    monsters = catalog["monsters"]
    skills = catalog["skills"]
    drift_pool = catalog["driftsmeltPool"]

    # 1. Plausibility count floors
    if len(weapons) < floors["weapons"]:
        errors.append(f"Too few weapons ({len(weapons)} < {floors['weapons']})")
    if len(armors) < floors["armors"]:
        errors.append(f"Too few armors ({len(armors)} < {floors['armors']})")
    if len(monsters) < floors["monsters"]:
        errors.append(f"Too few monsters ({len(monsters)} < {floors['monsters']})")
    if len(skills) < floors["skills"]:
        errors.append(f"Too few skills ({len(skills)} < {floors['skills']})")
    if len(drift_pool) < floors["driftsmeltPool"]:
        errors.append(f"Too few driftsmelt skills ({len(drift_pool)} < {floors['driftsmeltPool']})")

    # 2. Sudden-drop protection against previous known-good catalog
    if old_catalog and not allow_large_drop:
        for col in ("weapons", "armors", "monsters", "skills"):
            old_n = len(old_catalog.get(col, {}))
            new_n = len(catalog.get(col, {}))
            if old_n > 0 and new_n < int(old_n * 0.85):
                errors.append(f"Sudden data drop in '{col}': {old_n} -> {new_n} (>15% drop aborted)")

    # 3. Validate skills
    seen_skill_ids = set()
    for sk_key, sk in skills.items():
        sid = sk.get("id")
        if not sid or sid != sk_key:
            errors.append(f"Skill key/id mismatch: {sk_key} vs {sid}")
        if sid in seen_skill_ids:
            errors.append(f"Duplicate skill id: {sid}")
        seen_skill_ids.add(sid)
        if not sk.get("nameDe") or not sk.get("nameEn"):
            errors.append(f"Skill missing localized name: {sk_key}")
        if not isinstance(sk.get("maxLevel"), int) or sk["maxLevel"] < 1:
            errors.append(f"Skill invalid maxLevel: {sk_key}={sk.get('maxLevel')}")

    # 4. Validate monsters
    seen_monster_ids = set()
    for m_key, m in monsters.items():
        mid = m.get("id")
        if not mid or mid != m_key:
            errors.append(f"Monster key/id mismatch: {m_key} vs {mid}")
        if mid in seen_monster_ids:
            errors.append(f"Duplicate monster id: {mid}")
        seen_monster_ids.add(mid)
        if not m.get("nameDe") or not m.get("nameEn"):
            errors.append(f"Monster missing localized name: {m_key}")

    # 5. Validate driftsmelt pool references
    for dsk in drift_pool:
        if dsk not in skills:
            errors.append(f"Driftsmelt skill not in skills table: {dsk}")

    # 6. Validate armors (required fields, slot validity, skill & monster references)
    seen_armor_ids = set()
    slots_seen = set()
    for a_key, a in armors.items():
        aid = a.get("id")
        if not aid or aid != a_key:
            errors.append(f"Armor key/id mismatch: {a_key} vs {aid}")
        if aid in seen_armor_ids:
            errors.append(f"Duplicate armor id: {aid}")
        seen_armor_ids.add(aid)
        if a.get("slot") not in VALID_SLOTS:
            errors.append(f"Armor invalid slot: {a_key}={a.get('slot')}")
        else:
            slots_seen.add(a["slot"])
        if not a.get("nameDe") or not a.get("nameEn"):
            errors.append(f"Armor missing localized name: {a_key}")
        if not a.get("grades"):
            errors.append(f"Armor missing grades: {a_key}")
        if a.get("monsterId") and a["monsterId"] not in monsters:
            errors.append(f"Armor {a_key} references unknown monsterId: {a['monsterId']}")
        for sk in a.get("skills", []):
            if sk.get("id") not in skills:
                errors.append(f"Armor {a_key} references unknown skill: {sk.get('id')}")
        for g_key, g_snap in (a.get("grades") or {}).items():
            for sk in g_snap.get("skills", []):
                if sk.get("id") not in skills:
                    errors.append(f"Armor {a_key} (G{g_key}) references unknown skill: {sk.get('id')}")
    if slots_seen != VALID_SLOTS:
        errors.append(f"Missing armor slots: expected {sorted(VALID_SLOTS)}, got {sorted(slots_seen)}")

    # 7. Validate weapons (required fields, all 14 categories, attack > 0, references)
    seen_weapon_ids = set()
    cats_seen = set()
    for w_key, w in weapons.items():
        wid = w.get("id")
        if not wid or wid != w_key:
            errors.append(f"Weapon key/id mismatch: {w_key} vs {wid}")
        if wid in seen_weapon_ids:
            errors.append(f"Duplicate weapon id: {wid}")
        seen_weapon_ids.add(wid)
        cat = w.get("category")
        if cat not in WEAPON_CATEGORY_NAMES:
            errors.append(f"Weapon invalid category: {w_key}={cat}")
        else:
            cats_seen.add(cat)
        if not w.get("nameDe") or not w.get("nameEn"):
            errors.append(f"Weapon missing localized name: {w_key}")
        if not isinstance(w.get("attack"), (int, float)) or w["attack"] <= 0:
            errors.append(f"Weapon invalid attack: {w_key}={w.get('attack')}")
        if not w.get("grades"):
            errors.append(f"Weapon missing grades: {w_key}")
        if w.get("monsterId") and w["monsterId"] not in monsters:
            errors.append(f"Weapon {w_key} references unknown monsterId: {w['monsterId']}")
        for sk in w.get("skills", []):
            if sk.get("id") not in skills:
                errors.append(f"Weapon {w_key} references unknown skill: {sk.get('id')}")
        for g_key, g_snap in (w.get("grades") or {}).items():
            for sk in g_snap.get("skills", []):
                if sk.get("id") not in skills:
                    errors.append(f"Weapon {w_key} (G{g_key}) references unknown skill: {sk.get('id')}")
    if cats_seen != set(WEAPON_CATEGORY_NAMES.keys()):
        missing = sorted(set(WEAPON_CATEGORY_NAMES.keys()) - cats_seen)
        errors.append(f"Missing weapon categories: {missing}")

    return len(errors) == 0, errors


def build_catalog(pages: dict) -> dict:
    ade = pages["mhn_armor_de.html"]
    aen = pages["mhn_armor_en.html"]
    wde = pages["mhn_weapons_de.html"]
    wen = pages["mhn_weapons_en.html"]

    for name, pg, req in [
        ("mhn_armor_de.html", ade, ("monsters", "skills", "armor", "guideTranslations")),
        ("mhn_armor_en.html", aen, ("guideTranslations",)),
        ("mhn_weapons_de.html", wde, ("weapons", "guideTranslations")),
        ("mhn_weapons_en.html", wen, ("guideTranslations",)),
    ]:
        for rk in req:
            if rk not in pg or not isinstance(pg[rk], dict):
                raise ValueError(f"Page {name} missing required dictionary '{rk}'")

    tr_de = {**ade["guideTranslations"], **wde["guideTranslations"]}
    tr_en = {**aen["guideTranslations"], **wen["guideTranslations"]}

    # 1. Monsters (with breakable parts & weaknesses)
    monsters = {}
    monster_keys = set(ade["monsters"].keys())
    for mid, mobj in ade["monsters"].items():
        tkey = f"MONSTER_NAME_{mid.upper()}"
        parts = [
            {"name": p.get("name", ""), "type": p.get("breakType", "BREAK")}
            for p in mobj.get("breakableParts", [])
        ]
        monsters[mid] = {
            "id": mid,
            "nameDe": tr_de.get(tkey, mid.title()),
            "nameEn": tr_en.get(tkey, mid.title()),
            "iconUrl": mobj.get("fieldIconUrl", ""),
            "weakness": [w.upper() for w in mobj.get("weakness", [])],
            "element": [e.upper() for e in mobj.get("element", [])],
            "minGrade": mobj.get("minGrade", 1),
            "breakableParts": parts,
        }

    # 2. Skills (with exact official effectAmount per level!)
    skills = {}
    for sk_id, sk_obj in ade["skills"].items():
        name_key = sk_obj.get("name", sk_id)
        effects = [lvl.get("effectAmount", []) for lvl in sk_obj.get("levels", [])]
        skills[sk_id] = {
            "id": sk_id,
            "nameDe": tr_de.get(name_key, tr_de.get(sk_id, sk_id.replace("_", " ").title())),
            "nameEn": tr_en.get(name_key, tr_en.get(sk_id, sk_id.replace("_", " ").title())),
            "maxLevel": sk_obj.get("maxLevel", len(effects) or 5),
            "category": sk_obj.get("category", ""),
            "effects": effects,
        }

    # 3. Armors (with grade progression G5, G6, G8, Max!)
    armors = {}
    for aid, aobj in ade["armor"].items():
        slot = SLOT_MAP.get(aobj.get("category", ""), aobj.get("category", ""))
        grades = aobj.get("grades", [])
        if not grades:
            continue
        name_de = next((clean_name(tr_de[g["name"]]) for g in grades if g.get("name") in tr_de), aid)
        name_en = next((clean_name(tr_en[g["name"]]) for g in grades if g.get("name") in tr_en), aid)
        gmax = grades[-1]
        series_key = aobj.get("series", "")
        series_id = aobj.get("seriesId")
        mid = map_series_to_monster(series_key, monster_keys)

        grade_map = {}
        for tg in (5, 6, 8, 10):
            snap = pick_grade_snapshot(grades, tg)
            if snap:
                grade_map[str(tg)] = {
                    "def": (snap.get("defense") or [0])[-1],
                    "slots": snap.get("driftsmeltSlots", 0),
                    "skills": [{"id": s["kind"], "level": s["level"]} for s in snap.get("skills", [])],
                }

        armors[aid] = {
            "id": aid,
            "slot": slot,
            "nameDe": name_de,
            "nameEn": name_en,
            "seriesDe": tr_de.get(f"SERIES_NAME_{series_id}", ""),
            "seriesEn": tr_en.get(f"SERIES_NAME_{series_id}", ""),
            "monsterId": mid,
            "mImageUrl": aobj.get("mImageUrl", ""),
            "fImageUrl": aobj.get("fImageUrl", ""),
            "maxDefense": (gmax.get("defense") or [0])[-1],
            "driftsmeltSlots": gmax.get("driftsmeltSlots", 0),
            "minGrade": grades[0].get("grade", 1),
            "skills": [{"id": s["kind"], "level": s["level"]} for s in gmax.get("skills", [])],
            "grades": grade_map,
        }

    # 4. Weapons (with grade progression G5, G6, G8, G10 + weapon specs + customization flag)
    weapons = {}
    for wid, wobj in wde["weapons"].items():
        if not wobj.get("enabled", True):
            continue
        grades = wobj.get("grades", [])
        if not grades:
            continue
        names_de = [clean_name(tr_de[g["name"]]) for g in grades if g.get("name") in tr_de]
        names_en = [clean_name(tr_en[g["name"]]) for g in grades if g.get("name") in tr_en]
        forge_de = names_de[0] if names_de else wid
        max_de = names_de[-1] if names_de else wid
        forge_en = names_en[0] if names_en else wid
        max_en = names_en[-1] if names_en else wid
        gmax = grades[-1]
        lmax = (gmax.get("levels") or [{}])[-1]
        img_url = gmax.get("imageUrl") or next((g.get("imageUrl") for g in grades if g.get("imageUrl")), "")
        series_key = wobj.get("series", "")
        series_id = wobj.get("seriesId")
        mid = map_series_to_monster(series_key, monster_keys)

        grade_map = {}
        for tg in (5, 6, 8, 10):
            snap = pick_grade_snapshot(grades, tg)
            if snap:
                lv = (snap.get("levels") or [{}])[-1]
                grade_map[str(tg)] = {
                    "atk": lv.get("attack", 0),
                    "ele": lv.get("elementAttack", 0),
                    "crit": lv.get("critical", 0),
                    "skills": [{"id": s["kind"], "level": s["level"]} for s in snap.get("skills", [])],
                }

        cust = wobj.get("customizationSpec") or {}
        weapons[wid] = {
            "id": wid,
            "category": wobj.get("category", ""),
            "element": wobj.get("element", "NO_ELEMENT"),
            "nameDe": max_de,
            "nameEn": max_en,
            "forgeNameDe": forge_de if forge_de != max_de else "",
            "forgeNameEn": forge_en if forge_en != max_en else "",
            "seriesDe": tr_de.get(f"SERIES_NAME_{series_id}", ""),
            "seriesEn": tr_en.get(f"SERIES_NAME_{series_id}", ""),
            "monsterId": mid,
            "imageUrl": img_url,
            "attack": lmax.get("attack", 0),
            "elementAttack": lmax.get("elementAttack", 0),
            "critical": lmax.get("critical", 0),
            "minGrade": grades[0].get("grade", 1),
            "skills": [{"id": s["kind"], "level": s["level"]} for s in gmax.get("skills", [])],
            "grades": grade_map,
            "spec": extract_weapon_spec(wobj),
            "styleCustomizable": bool(cust.get("customizable")),
            "styleSelectable": bool(cust.get("styleSelectable")),
        }

    valid_drift_pool = [s for s in DRIFTSMELT_POOL if s in skills]

    catalog = {
        "meta": {
            "updatedAt": datetime.date.today().isoformat(),
            "schemaVersion": 2,
            "validationStatus": "PASSED",
            "officialSource": "https://monsterhunternow.com",
            "communitySources": [
                {"name": "Monster Hunter Now (Offiziell)", "role": "Offizielle Waffen, Rüstungen, Bilder, Skill-Werte & Specs", "url": "https://monsterhunternow.com/de/weapons"},
                {"name": "MHNowCalc", "role": "Schadensformeln & mathematische Vergleichslogik", "url": "https://mhnowcalc.com/"},
                {"name": "MHN.quest", "role": "Katalog-Abgleich, Driftsmelt-Pools & Optimizer-Referenz", "url": "https://mhn.quest/"},
                {"name": "MHNow.me", "role": "Community-Builds & Praxis-Orientierung", "url": "https://mhnow.me/"},
            ],
            "undocumentedNotes": [
                "Exakte Monster-Trefferzonen-Tabellen (HZV pro Körperteil) sind nicht in den offiziellen monsterhunternow.com-Daten enthalten; die Berechnung nutzt ein transparentes Standard-Trefferzonen-Modell (Schwachstelle vs. Standard) mit wählbarer Monster-Elementschwäche.",
                "Genaue Einzelwerte für Waffenstil-Anpassungen (Style Customization Upgrades) werden in den offiziellen Web-Daten nur als Flag (styleCustomizable) geführt und können daher im Optimizer transparent manuell zugeschaltet werden.",
                "Komplexe Waffen-Bewegungswerte (Motion Values pro Einzelangriff) werden als dokumentierte Waffenklassen-Profile (z. B. Angriffsfrequenz, Element-Gewichtung, Lade-/Munitionsanteil) abgebildet."
            ],
            "weaponCount": len(weapons),
            "armorCount": len(armors),
            "monsterCount": len(monsters),
            "skillCount": len(skills),
        },
        "weaponCategories": WEAPON_CATEGORY_NAMES,
        "driftsmeltPool": valid_drift_pool,
        "monsters": monsters,
        "skills": skills,
        "armors": armors,
        "weapons": weapons,
    }
    catalog["meta"]["contentHash"] = compute_content_hash(catalog)
    return catalog


def write_atomic_json(path: pathlib.Path, data: dict | list, compact: bool = False):
    tmp = path.with_suffix(path.suffix + f".tmp.{os.getpid()}")
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":")) if compact else json.dumps(data, ensure_ascii=False, indent=2)
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def write_sync_log(data_dir: pathlib.Path, new_catalog: dict, diff: dict, mode: str) -> dict:
    entry = {
        "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "mode": mode,
        "source": "https://monsterhunternow.com (DE + EN)",
        "validationStatus": "PASSED",
        "contentHash": new_catalog["meta"]["contentHash"],
        "counts": {
            "weapons": new_catalog["meta"]["weaponCount"],
            "armors": new_catalog["meta"]["armorCount"],
            "monsters": new_catalog["meta"]["monsterCount"],
            "skills": new_catalog["meta"]["skillCount"],
        },
        "diff": diff,
        "missingDataWarnings": [
            "Monster-HZV-Tabellen (pro Körperteil) nicht im offiziellen JSON enthalten",
            "Individuelle Style-Customization-Zusatzwerte nicht im offiziellen JSON enthalten (Flag vorhanden)",
        ],
    }

    log_path = data_dir / "sync-log.json"
    history = []
    if log_path.exists():
        try:
            history = json.loads(log_path.read_text(encoding="utf-8"))
        except Exception:
            history = []
    history.insert(0, entry)
    history = history[:25]
    write_atomic_json(log_path, history, compact=False)
    return entry


def main():
    parser = argparse.ArgumentParser(description="Sync & strictly validate official Monster Hunter Now catalog.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--fetch", action="store_true", help="Fetch fresh HTML from monsterhunternow.com")
    group.add_argument("--from-dir", type=pathlib.Path, help="Read pre-downloaded official HTML files from directory")
    group.add_argument("--from-json", type=pathlib.Path, help="Read structured pages JSON (for automated testing)")
    parser.add_argument("--data-dir", type=pathlib.Path, default=DEFAULT_DATA_DIR, help="Output data directory")
    parser.add_argument("--skip-if-unchanged", action="store_true", help="Idempotent mode: do not write files if semantic content hash is unchanged")
    parser.add_argument("--allow-large-drop", action="store_true", help="Bypass >15%% drop guard")
    parser.add_argument("--check-only", action="store_true", help="Validate only without writing output files")
    args = parser.parse_args()

    data_dir = args.data_dir
    data_dir.mkdir(parents=True, exist_ok=True)
    catalog_path = data_dir / "mhn-catalog.json"

    old_catalog = None
    if catalog_path.exists():
        try:
            old_catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
        except Exception as err:
            print(f"WARN: Existing catalog could not be parsed ({err}); treating as baseline-free.", file=sys.stderr)

    try:
        pages = load_official_pages(args.from_dir, args.from_json)
        catalog = build_catalog(pages)
    except Exception as err:
        print(f"SYNC_ERROR: Failed to load or parse official data: {err}", file=sys.stderr)
        sys.exit(1)

    ok, errors = validate_catalog(catalog, old_catalog=old_catalog, allow_large_drop=args.allow_large_drop)
    if not ok:
        print(f"SYNC_VALIDATION_FAILED ({len(errors)} errors) — existing catalog preserved untouched:", file=sys.stderr)
        for e in errors[:20]:
            print(f"  - {e}", file=sys.stderr)
        sys.exit(1)

    old_hash = compute_content_hash(old_catalog) if old_catalog else None
    new_hash = catalog["meta"]["contentHash"]
    diff = compute_catalog_diff(catalog, old_catalog)

    if args.skip_if_unchanged and old_hash == new_hash:
        print(f"SYNC_STATUS=NO_CHANGES (hash={new_hash}, weapons={catalog['meta']['weaponCount']}, armors={catalog['meta']['armorCount']})")
        sys.exit(0)

    if args.check_only:
        print(f"SYNC_STATUS=VALID_DRY_RUN (hash={new_hash}, changed={old_hash != new_hash})")
        sys.exit(0)

    mode = "live-fetch" if args.fetch else ("json-test" if args.from_json else "cached-official-html")
    write_atomic_json(catalog_path, catalog, compact=True)
    log_entry = write_sync_log(data_dir, catalog, diff, mode)

    print(f"SYNC_STATUS=UPDATED (hash={new_hash})")
    print(f"OK! Wrote {catalog_path.name} ({catalog_path.stat().st_size / 1024:.1f} KB, schema v2)")
    print(f"    Weapons: {catalog['meta']['weaponCount']} (+{len(diff['weaponsAdded'])} / ~{len(diff['weaponsUpdated'])} / -{len(diff['weaponsRemoved'])})")
    print(f"    Armors:  {catalog['meta']['armorCount']} (+{len(diff['armorsAdded'])} / ~{len(diff['armorsUpdated'])} / -{len(diff['armorsRemoved'])})")
    print(f"    Monsters: {catalog['meta']['monsterCount']} (+{len(diff['monstersAdded'])}) | Skills: {catalog['meta']['skillCount']} (+{len(diff['skillsAdded'])})")
    print(f"    Sync logged at {log_entry['timestamp']}")


if __name__ == "__main__":
    main()
