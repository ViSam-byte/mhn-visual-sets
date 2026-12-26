#!/usr/bin/env python3
"""
Monster Hunter Now — Official Data Sync, Changelog & Build Validator (0 € / Free)

Reads official equipment, weapon, monster, skill, weapon-spec, grade-progression,
and image data from https://monsterhunternow.com (DE + EN) and generates:
  - data/mhn-catalog.json
  - data/sync-log.json

Usage:
  python3 scripts/sync_official_data.py --fetch
  python3 scripts/sync_official_data.py --from-dir /path/to/html_dir
"""

import argparse
import datetime
import html as html_lib
import json
import pathlib
import re
import sys
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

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
    m = re.search(r'<root-island\s+component="([^"]+)"\s+props="([^"]+)"', raw_html)
    if not m:
        raise ValueError("Could not find <root-island> payload in official HTML.")
    return json.loads(html_lib.unescape(m.group(2)))


def fetch_html(url: str) -> str:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read().decode("utf-8", errors="ignore")


def load_official_pages(from_dir: pathlib.Path | None) -> dict:
    pages = {}
    for fname, url in OFFICIAL_URLS.items():
        if from_dir:
            raw = (from_dir / fname).read_text(encoding="utf-8", errors="ignore")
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
    """Return the highest grade <= target_grade, or the lowest available if minGrade > target_grade."""
    eligible = [g for g in grades if g.get("grade", 0) <= target_grade]
    if eligible:
        return eligible[-1]
    return None


def build_catalog(pages: dict) -> dict:
    ade = pages["mhn_armor_de.html"]
    aen = pages["mhn_armor_en.html"]
    wde = pages["mhn_weapons_de.html"]
    wen = pages["mhn_weapons_en.html"]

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
        name_de = next((clean_name(tr_de[g["name"]]) for g in grades if g["name"] in tr_de), aid)
        name_en = next((clean_name(tr_en[g["name"]]) for g in grades if g["name"] in tr_en), aid)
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
        names_de = [clean_name(tr_de[g["name"]]) for g in grades if g["name"] in tr_de]
        names_en = [clean_name(tr_en[g["name"]]) for g in grades if g["name"] in tr_en]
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

    return {
        "meta": {
            "updatedAt": datetime.date.today().isoformat(),
            "schemaVersion": 2,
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


def write_sync_log(new_catalog: dict, old_catalog: dict | None, mode: str) -> dict:
    old_w = set((old_catalog or {}).get("weapons", {}).keys())
    new_w = set(new_catalog["weapons"].keys())
    old_a = set((old_catalog or {}).get("armors", {}).keys())
    new_a = set(new_catalog["armors"].keys())
    old_s = set((old_catalog or {}).get("skills", {}).keys())
    new_s = set(new_catalog["skills"].keys())
    old_m = set((old_catalog or {}).get("monsters", {}).keys())
    new_m = set(new_catalog["monsters"].keys())

    entry = {
        "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "mode": mode,
        "source": "https://monsterhunternow.com (DE + EN)",
        "counts": {
            "weapons": len(new_w),
            "armors": len(new_a),
            "monsters": len(new_m),
            "skills": len(new_s),
        },
        "diff": {
            "weaponsAdded": sorted(new_w - old_w),
            "weaponsRemoved": sorted(old_w - new_w),
            "armorsAdded": sorted(new_a - old_a),
            "armorsRemoved": sorted(old_a - new_a),
            "monstersAdded": sorted(new_m - old_m),
            "skillsAdded": sorted(new_s - old_s),
        },
        "missingDataWarnings": [
            "Monster-HZV-Tabellen (pro Körperteil) nicht im offiziellen JSON enthalten",
            "Individuelle Style-Customization-Zusatzwerte nicht im offiziellen JSON enthalten (Flag vorhanden)",
        ],
    }

    log_path = DATA_DIR / "sync-log.json"
    history = []
    if log_path.exists():
        try:
            history = json.loads(log_path.read_text(encoding="utf-8"))
        except Exception:
            history = []
    history.insert(0, entry)
    history = history[:20]
    log_path.write_text(json.dumps(history, ensure_ascii=False, indent=2), encoding="utf-8")
    return entry


def main():
    parser = argparse.ArgumentParser(description="Sync official Monster Hunter Now catalog & log changes.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--fetch", action="store_true", help="Fetch fresh HTML from monsterhunternow.com")
    group.add_argument("--from-dir", type=pathlib.Path, help="Read pre-downloaded official HTML files from directory")
    args = parser.parse_args()

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    catalog_path = DATA_DIR / "mhn-catalog.json"
    old_catalog = None
    if catalog_path.exists():
        try:
            old_catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
        except Exception:
            old_catalog = None

    pages = load_official_pages(args.from_dir if not args.fetch else None)
    catalog = build_catalog(pages)

    catalog_path.write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    log_entry = write_sync_log(catalog, old_catalog, "live-fetch" if args.fetch else "cached-official-html")

    print(f"OK! Wrote {catalog_path.name} ({catalog_path.stat().st_size / 1024:.1f} KB, schema v2)")
    print(f"    Weapons: {catalog['meta']['weaponCount']} | Armors: {catalog['meta']['armorCount']} | Monsters: {catalog['meta']['monsterCount']} | Skills: {catalog['meta']['skillCount']}")
    print(f"    Driftsmelt pool: {len(catalog['driftsmeltPool'])} verified skills")
    print(f"    Sync logged at {log_entry['timestamp']}")


if __name__ == "__main__":
    main()
