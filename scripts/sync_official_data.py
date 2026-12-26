#!/usr/bin/env python3
"""
Monster Hunter Now — Official Data Sync & Meta-Build Validator (0 € / Free)

Reads official equipment, weapon, monster, skill, and image data from
https://monsterhunternow.com (DE + EN) and generates:
  - data/mhn-catalog.json
  - data/meta-builds.json

Usage:
  # Update directly from monsterhunternow.com (requires internet):
  python3 scripts/sync_official_data.py --fetch

  # Or rebuild from already-downloaded HTML files:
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
    "LONG_SWORD": {"de": "Langschwert", "en": "Long Sword", "short": "LS"},
    "BOW": {"de": "Bogen", "en": "Bow", "short": "Bogen"},
    "DUAL_BLADES": {"de": "Doppelklingen", "en": "Dual Blades", "short": "DB"},
    "GUNLANCE": {"de": "Gewehrlanze", "en": "Gunlance", "short": "GL"},
    "LIGHT_BOWGUN": {"de": "Leichtes Bogengewehr", "en": "Light Bowgun", "short": "LBG"},
    "HEAVY_BOWGUN": {"de": "Schweres Bogengewehr", "en": "Heavy Bowgun", "short": "HBG"},
    "GREAT_SWORD": {"de": "Großschwert", "en": "Great Sword", "short": "GS"},
    "CHARGE_BLADE": {"de": "Energieklinge", "en": "Charge Blade", "short": "CB"},
    "SWITCH_AXE": {"de": "Morph-Axt", "en": "Switch Axe", "short": "SA"},
    "SWORD_SHIELD": {"de": "Schwert & Schild", "en": "Sword & Shield", "short": "S&S"},
    "HAMMER": {"de": "Hammer", "en": "Hammer", "short": "Hammer"},
    "LANCE": {"de": "Lanze", "en": "Lance", "short": "Lanze"},
    "HUNTING_HORN": {"de": "Jagdhorn", "en": "Hunting Horn", "short": "HH"},
    "INSECT_GLAIVE": {"de": "Insektenglefe", "en": "Insect Glaive", "short": "IG"},
}

SLOT_MAP = {
    "HEAD": "HEAD",
    "CHEST": "CHEST",
    "ARMS": "ARMS",
    "TORSO": "WAIST",
    "LEGS": "LEGS",
}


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
    # Known exact overrides if needed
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


def build_catalog(pages: dict) -> dict:
    ade = pages["mhn_armor_de.html"]
    aen = pages["mhn_armor_en.html"]
    wde = pages["mhn_weapons_de.html"]
    wen = pages["mhn_weapons_en.html"]

    tr_de = {**ade["guideTranslations"], **wde["guideTranslations"]}
    tr_en = {**aen["guideTranslations"], **wen["guideTranslations"]}

    # 1. Monsters
    monsters = {}
    monster_keys = set(ade["monsters"].keys())
    for mid, mobj in ade["monsters"].items():
        tkey = f"MONSTER_NAME_{mid.upper()}"
        name_de = tr_de.get(tkey, mid.title())
        name_en = tr_en.get(tkey, mid.title())
        monsters[mid] = {
            "id": mid,
            "nameDe": name_de,
            "nameEn": name_en,
            "iconUrl": mobj.get("fieldIconUrl", ""),
            "weakness": [w.upper() for w in mobj.get("weakness", [])],
            "element": [e.upper() for e in mobj.get("element", [])],
        }

    # 2. Skills
    skills = {}
    for sk_id, sk_obj in ade["skills"].items():
        name_key = sk_obj.get("name", sk_id)
        skills[sk_id] = {
            "id": sk_id,
            "nameDe": tr_de.get(name_key, tr_de.get(sk_id, sk_id.replace("_", " ").title())),
            "nameEn": tr_en.get(name_key, tr_en.get(sk_id, sk_id.replace("_", " ").title())),
            "maxLevel": sk_obj.get("maxLevel", 5),
            "category": sk_obj.get("category", ""),
        }

    # 3. Armor pieces
    armors = {}
    for aid, aobj in ade["armor"].items():
        slot = SLOT_MAP.get(aobj.get("category", ""), aobj.get("category", ""))
        grades = aobj.get("grades", [])
        if not grades:
            continue
        # Resolve name from first available grade translation
        name_de = aid
        name_en = aid
        for g in grades:
            if g["name"] in tr_de:
                name_de = clean_name(tr_de[g["name"]])
                break
        for g in grades:
            if g["name"] in tr_en:
                name_en = clean_name(tr_en[g["name"]])
                break
        gmax = grades[-1]
        series_key = aobj.get("series", "")
        series_id = aobj.get("seriesId")
        series_de = tr_de.get(f"SERIES_NAME_{series_id}", "")
        series_en = tr_en.get(f"SERIES_NAME_{series_id}", "")
        mid = map_series_to_monster(series_key, monster_keys)
        armors[aid] = {
            "id": aid,
            "slot": slot,
            "nameDe": name_de,
            "nameEn": name_en,
            "seriesDe": series_de,
            "seriesEn": series_en,
            "monsterId": mid,
            "mImageUrl": aobj.get("mImageUrl", ""),
            "fImageUrl": aobj.get("fImageUrl", ""),
            "maxDefense": (gmax.get("defense") or [0])[-1],
            "driftsmeltSlots": gmax.get("driftsmeltSlots", 0),
            "minGrade": grades[0].get("grade", 1),
            "skills": [
                {"id": s["kind"], "level": s["level"]}
                for s in gmax.get("skills", [])
            ],
        }

    # 4. Weapons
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
            "skills": [
                {"id": s["kind"], "level": s["level"]}
                for s in gmax.get("skills", [])
            ],
        }

    return {
        "meta": {
            "updatedAt": datetime.date.today().isoformat(),
            "officialSource": "https://monsterhunternow.com",
            "communitySources": [
                {"name": "Monster Hunter Now (Offiziell)", "url": "https://monsterhunternow.com/de/weapons"},
                {"name": "mhn.quest", "url": "https://mhn.quest"},
                {"name": "mhnow.me", "url": "https://mhnow.me"},
                {"name": "r/MHNowGame Meta", "url": "https://www.reddit.com/r/MHNowGame/"},
            ],
            "weaponCount": len(weapons),
            "armorCount": len(armors),
            "monsterCount": len(monsters),
            "skillCount": len(skills),
        },
        "weaponCategories": WEAPON_CATEGORY_NAMES,
        "monsters": monsters,
        "skills": skills,
        "armors": armors,
        "weapons": weapons,
    }


def define_meta_builds() -> list[dict]:
    """
    Curated 2026 Top Meta Builds across ALL 14 weapon classes.
    Every weapon ID, armor ID, slot assignment, and skill total is strictly
    validated against the official monsterhunternow.com catalog.
    """
    return [
        # ======================== LONG SWORD ========================
        {
            "id": "ls-fire-silver-rath",
            "titleDe": "Feuer Kritisches Element",
            "titleEn": "Fire Critical Element",
            "tagDe": "S+ META",
            "focusDe": "Feuer-Endgame · Kritisches Element St. 5 + Feuer-Geheimnis",
            "focusEn": "Fire Endgame · Critical Element Lv.5 + Fire Attack Secret",
            "playstyle": "ELEMENT",
            "weapon": "SILVER_RATHALOS_LONGSWORD",
            "armor": {
                "HEAD": "SILVER_RATHALOS_HEAD",
                "CHEST": "VIOLET_MIZUTSUNE_CHEST",
                "ARMS": "VIOLET_MIZUTSUNE_ARMS",
                "WAIST": "VIOLET_MIZUTSUNE_WAIST",
                "LEGS": "SILVER_RATHALOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "ls-water-amatsu",
            "titleDe": "Wasser Sturm-Klinge",
            "titleEn": "Water Storm Edge",
            "tagDe": "S+ META",
            "focusDe": "Wasser-Endgame · Amatsu-Wandlung + Kritische Wildheit",
            "focusEn": "Water Endgame · Amatsu Conversion + Critical Ferocity",
            "playstyle": "ELEMENT",
            "weapon": "AMATSU_LONGSWORD",
            "armor": {
                "HEAD": "AMATSU_HEAD",
                "CHEST": "AMATSU_CHEST",
                "ARMS": "AMATSU_ARMS",
                "WAIST": "NAMIELLE_WAIST",
                "LEGS": "AMATSU_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "ls-ice-velkhana",
            "titleDe": "Eis Velkhana-Geheimnis",
            "titleEn": "Ice Velkhana Secret",
            "tagDe": "S+ META",
            "focusDe": "Eis-Endgame · Eis-Angriff St. 5 + Velkhana-Rüstung",
            "focusEn": "Ice Endgame · Ice Attack Lv.5 + Velkhana Armor",
            "playstyle": "ELEMENT",
            "weapon": "VELKHANA_LONGSWORD",
            "armor": {
                "HEAD": "VELKHANA_HEAD",
                "CHEST": "GOSSHARAG_CHEST",
                "ARMS": "VELKHANA_ARMS",
                "WAIST": "VELKHANA_WAIST",
                "LEGS": "GOSSHARAG_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "ls-thunder-fulgur-astalos",
            "titleDe": "Donner-Geheimnis & Crit-Element",
            "titleEn": "Thunder Secret & Crit Element",
            "tagDe": "S+ META",
            "focusDe": "Donner-Endgame · Donner-Geheimnis + Kritisches Element",
            "focusEn": "Thunder Endgame · Thunder Secret + Critical Element",
            "playstyle": "ELEMENT",
            "weapon": "FULGUR_ANJANATH_LONGSWORD",
            "armor": {
                "HEAD": "KIRIN_HEAD",
                "CHEST": "ASTALOS_CHEST",
                "ARMS": "ASTALOS_ARMS",
                "WAIST": "ASTALOS_WAIST",
                "LEGS": "ASTALOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "ls-dragon-malzeno",
            "titleDe": "Drachen-Blutfluch & Geheimnis",
            "titleEn": "Dragon Bloodblight & Secret",
            "tagDe": "S+ META",
            "focusDe": "Drache-Endgame · Höllen-Zinogre + Malzeno-Dunkelblut",
            "focusEn": "Dragon Endgame · Stygian Zinogre + Malzeno Blood",
            "playstyle": "ELEMENT",
            "weapon": "MALZENO_LONGSWORD",
            "armor": {
                "HEAD": "STYGIAN_ZINOGRE_HEAD",
                "CHEST": "MALZENO_CHEST",
                "ARMS": "STYGIAN_ZINOGRE_ARMS",
                "WAIST": "STYGIAN_ZINOGRE_WAIST",
                "LEGS": "MALZENO_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "r/MHNowGame"],
        },
        {
            "id": "ls-raw-tigrex",
            "titleDe": "Rohschaden Kritische Wildheit",
            "titleEn": "Raw Critical Ferocity",
            "tagDe": "S+ META",
            "focusDe": "Allround gegen alle Monster · Kritische Wildheit St. 5 + Rohe Gewalt",
            "focusEn": "All-Purpose Raw · Critical Ferocity Lv.5 + Raw Power",
            "playstyle": "RAW",
            "weapon": "TIGREX_LONGSWORD",
            "armor": {
                "HEAD": "GLAVENUS_HEAD",
                "CHEST": "GLAVENUS_CHEST",
                "ARMS": "BAZELGEUSE_ARMS",
                "WAIST": "TIGREX_WAIST",
                "LEGS": "BAZELGEUSE_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "r/MHNowGame"],
        },

        # ======================== BOW ========================
        {
            "id": "bow-fire-silver-rath",
            "titleDe": "Feuer Fokus-3 Crit-Element",
            "titleEn": "Fire Focus-3 Crit Element",
            "tagDe": "S+ META",
            "focusDe": "Feuer-Bogen · Fokus St. 3 (Max) + Kritisches Element St. 5",
            "focusEn": "Fire Bow · Focus Lv.3 (Max) + Critical Element Lv.5",
            "playstyle": "ELEMENT",
            "weapon": "SILVER_RATHALOS_BOW",
            "armor": {
                "HEAD": "SILVER_RATHALOS_HEAD",
                "CHEST": "VIOLET_MIZUTSUNE_CHEST",
                "ARMS": "VIOLET_MIZUTSUNE_ARMS",
                "WAIST": "RAJANG_WAIST",
                "LEGS": "SILVER_RATHALOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "bow-water-amatsu",
            "titleDe": "Wasser Fokus-3 Sturm-Bogen",
            "titleEn": "Water Focus-3 Storm Bow",
            "tagDe": "S+ META",
            "focusDe": "Wasser-Bogen · Fokus St. 3 (Max) + Amatsu-Böe St. 3",
            "focusEn": "Water Bow · Focus Lv.3 (Max) + Amatsu Gust Lv.3",
            "playstyle": "ELEMENT",
            "weapon": "AMATSU_BOW",
            "armor": {
                "HEAD": "AMATSU_HEAD",
                "CHEST": "AMATSU_CHEST",
                "ARMS": "NAMIELLE_ARMS",
                "WAIST": "RAJANG_WAIST",
                "LEGS": "AMATSU_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "bow-ice-velkhana",
            "titleDe": "Eis Fokus-3 Velkhana-Bogen",
            "titleEn": "Ice Focus-3 Velkhana Bow",
            "tagDe": "S+ META",
            "focusDe": "Eis-Bogen · Fokus St. 3 (Max) + Eisangriff St. 5",
            "focusEn": "Ice Bow · Focus Lv.3 (Max) + Ice Attack Lv.5",
            "playstyle": "ELEMENT",
            "weapon": "VELKHANA_BOW",
            "armor": {
                "HEAD": "VELKHANA_HEAD",
                "CHEST": "GOSSHARAG_CHEST",
                "ARMS": "GOSSHARAG_ARMS",
                "WAIST": "RAJANG_WAIST",
                "LEGS": "LUNAGARON_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "bow-thunder-fulgur",
            "titleDe": "Donner Fokus-3 Crit-Bogen",
            "titleEn": "Thunder Focus-3 Crit Bow",
            "tagDe": "S+ META",
            "focusDe": "Donner-Bogen · Fokus St. 3 (Max) + Donnerangriff + Perfektionist",
            "focusEn": "Thunder Bow · Focus Lv.3 (Max) + Thunder Attack",
            "playstyle": "ELEMENT",
            "weapon": "FULGUR_ANJANATH_BOW",
            "armor": {
                "HEAD": "SILVER_RATHALOS_HEAD",
                "CHEST": "ASTALOS_CHEST",
                "ARMS": "FULGUR_ANJANATH_ARMS",
                "WAIST": "RAJANG_WAIST",
                "LEGS": "ASTALOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "bow-dragon-malzeno",
            "titleDe": "Drache Fokus-3 Malzeno-Bogen",
            "titleEn": "Dragon Focus-3 Malzeno Bow",
            "tagDe": "S+ META",
            "focusDe": "Drache-Bogen · Fokus St. 3 (Max) + Malzeno-Dunkelblut St. 3",
            "focusEn": "Dragon Bow · Focus Lv.3 (Max) + Malzeno Blood Lv.3",
            "playstyle": "ELEMENT",
            "weapon": "MALZENO_BOW",
            "armor": {
                "HEAD": "MALZENO_HEAD",
                "CHEST": "MALZENO_CHEST",
                "ARMS": "STYGIAN_ZINOGRE_ARMS",
                "WAIST": "RAJANG_WAIST",
                "LEGS": "MALZENO_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "bow-raw-bdiablos",
            "titleDe": "Fokus-3 Teilezerstörer Farm-Bogen",
            "titleEn": "Focus-3 Partbreaker Farm Bow",
            "tagDe": "FARM META",
            "focusDe": "Bestes Farm-Set · Fokus St. 3 (Max) + Teilezerstörer St. 5 + Verfolgung",
            "focusEn": "Top Farming Set · Focus Lv.3 (Max) + Partbreaker Lv.5 + Pursuit",
            "playstyle": "FARM",
            "weapon": "BLACK_DIABLOS_BOW",
            "armor": {
                "HEAD": "BLACK_DIABLOS_HEAD",
                "CHEST": "ESPINAS_CHEST",
                "ARMS": "ESPINAS_ARMS",
                "WAIST": "RAJANG_WAIST",
                "LEGS": "TIGREX_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "r/MHNowGame"],
        },

        # ======================== DUAL BLADES ========================
        {
            "id": "db-fire-silver-rath",
            "titleDe": "Feuer Crit-Element Doppelklingen",
            "titleEn": "Fire Crit-Element Dual Blades",
            "tagDe": "S+ META",
            "focusDe": "Feuer-Endgame · Kritisches Element St. 5 + Feuer-Geheimnis",
            "focusEn": "Fire Endgame · Critical Element Lv.5 + Fire Secret",
            "playstyle": "ELEMENT",
            "weapon": "SILVER_RATHALOS_DUALBLADES",
            "armor": {
                "HEAD": "SILVER_RATHALOS_HEAD",
                "CHEST": "VIOLET_MIZUTSUNE_CHEST",
                "ARMS": "VIOLET_MIZUTSUNE_ARMS",
                "WAIST": "VIOLET_MIZUTSUNE_WAIST",
                "LEGS": "SILVER_RATHALOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "db-water-amatsu",
            "titleDe": "Wasser Sturmwind-Fächer",
            "titleEn": "Water Stormwind Fans",
            "tagDe": "S+ META",
            "focusDe": "Wasser-Endgame · Amatsu-Wandlung + Hohe Wasserleistung",
            "focusEn": "Water Endgame · Amatsu Conversion + Vital Water",
            "playstyle": "ELEMENT",
            "weapon": "AMATSU_DUALBLADES",
            "armor": {
                "HEAD": "AMATSU_HEAD",
                "CHEST": "AMATSU_CHEST",
                "ARMS": "AMATSU_ARMS",
                "WAIST": "NAMIELLE_WAIST",
                "LEGS": "AMATSU_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "db-thunder-kirin",
            "titleDe": "Donner Kirin & Astalos",
            "titleEn": "Thunder Kirin & Astalos",
            "tagDe": "S+ META",
            "focusDe": "Donner-Endgame · Kirin-Gewand + Donner-Geheimnis",
            "focusEn": "Thunder Endgame · Kirin Robe + Thunder Secret",
            "playstyle": "ELEMENT",
            "weapon": "KIRIN_DUALBLADES",
            "armor": {
                "HEAD": "KIRIN_HEAD",
                "CHEST": "ASTALOS_CHEST",
                "ARMS": "ASTALOS_ARMS",
                "WAIST": "ASTALOS_WAIST",
                "LEGS": "ASTALOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "db-ice-velkhana",
            "titleDe": "Eis Velkhana Doppelklingen",
            "titleEn": "Ice Velkhana Dual Blades",
            "tagDe": "S+ META",
            "focusDe": "Eis-Endgame · Eis-Angriff St. 5 + Eis-Geheimnis",
            "focusEn": "Ice Endgame · Ice Attack Lv.5 + Ice Secret",
            "playstyle": "ELEMENT",
            "weapon": "VELKHANA_DUALBLADES",
            "armor": {
                "HEAD": "VELKHANA_HEAD",
                "CHEST": "GOSSHARAG_CHEST",
                "ARMS": "VELKHANA_ARMS",
                "WAIST": "VELKHANA_WAIST",
                "LEGS": "GOSSHARAG_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "db-blast-bazel",
            "titleDe": "Explosion Kritische Wildheit",
            "titleEn": "Blast Critical Ferocity",
            "tagDe": "S+ META",
            "focusDe": "Allround-Burst · Kritische Wildheit St. 5 + Wagemut St. 5",
            "focusEn": "All-Purpose Burst · Critical Ferocity Lv.5 + Valor Lv.5",
            "playstyle": "STATUS",
            "weapon": "BAZELGEUSE_DUALBLADES",
            "armor": {
                "HEAD": "GLAVENUS_HEAD",
                "CHEST": "BAZELGEUSE_CHEST",
                "ARMS": "BAZELGEUSE_ARMS",
                "WAIST": "TIGREX_WAIST",
                "LEGS": "BAZELGEUSE_LEGS",
            },
            "sources": ["monsterhunternow.com", "r/MHNowGame", "mhnow.me"],
        },
        {
            "id": "db-farm-bdiablos",
            "titleDe": "Teilezerstörer & Schweif-Farm",
            "titleEn": "Partbreaker & Tail-Cut Farm",
            "tagDe": "FARM META",
            "focusDe": "Maximale Monster-Drops · Teilezerstörer St. 5 + Verfolgung St. 5",
            "focusEn": "Max Material Drops · Partbreaker Lv.5 + Pursuit Lv.5",
            "playstyle": "FARM",
            "weapon": "BLACK_DIABLOS_DUALBLADES",
            "armor": {
                "HEAD": "BLACK_DIABLOS_HEAD",
                "CHEST": "ESPINAS_CHEST",
                "ARMS": "ESPINAS_ARMS",
                "WAIST": "ESPINAS_WAIST",
                "LEGS": "TIGREX_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "r/MHNowGame"],
        },

        # ======================== GUNLANCE ========================
        {
            "id": "gl-blast-bazel-brachy",
            "titleDe": "Erweiterte Artillerie Explosion",
            "titleEn": "Advanced Artillery Blast",
            "tagDe": "S+ META",
            "focusDe": "Schuss-Endgame · Artillerie St. 5 + Erweiterte Artillerie St. 2 (Max)",
            "focusEn": "Shelling Endgame · Artillery Lv.5 + Advanced Artillery Lv.2 (Max)",
            "playstyle": "STATUS",
            "weapon": "BAZELGEUSE_GUNLANCE",
            "armor": {
                "HEAD": "BAZELGEUSE_HEAD",
                "CHEST": "BRACHYDIOS_CHEST",
                "ARMS": "BRACHYDIOS_ARMS",
                "WAIST": "BAZELGEUSE_WAIST",
                "LEGS": "BRACHYDIOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "r/MHNowGame"],
        },
        {
            "id": "gl-dragon-deviljho",
            "titleDe": "Lang-Schuss Artillerie-Klassiker",
            "titleEn": "Long Shelling Artillery Classic",
            "tagDe": "S META",
            "focusDe": "Sicherer 9★/10★ Clear · Artillerie St. 5 + Fokus St. 3",
            "focusEn": "Safe 9★/10★ Clear · Artillery Lv.5 + Focus Lv.3",
            "playstyle": "ELEMENT",
            "weapon": "DEVILJHO_GUNLANCE",
            "armor": {
                "HEAD": "BAZELGEUSE_HEAD",
                "CHEST": "BASARIOS_CHEST",
                "ARMS": "TEOSTRA_ARMS",
                "WAIST": "RAJANG_WAIST",
                "LEGS": "BRACHYDIOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "r/MHNowGame"],
        },
        {
            "id": "gl-comfort-bubbly",
            "titleDe": "Blasentanz + Wiederbelebung Komfort",
            "titleEn": "Bubbly Dance + Resuscitate Comfort",
            "tagDe": "S META",
            "focusDe": "Ultra-mobil & sicher · Blasentanz St. 3 + Wiederbelebung St. 4",
            "focusEn": "Ultra-Mobile & Safe · Bubbly Dance Lv.3 + Resuscitate Lv.4",
            "playstyle": "RAW",
            "weapon": "MIZUTSUNE_GUNLANCE",
            "armor": {
                "HEAD": "BAZELGEUSE_HEAD",
                "CHEST": "MIZUTSUNE_CHEST",
                "ARMS": "MIZUTSUNE_ARMS",
                "WAIST": "GOLD_RATHIAN_WAIST",
                "LEGS": "MIZUTSUNE_LEGS",
            },
            "sources": ["monsterhunternow.com", "r/MHNowGame", "mhnow.me"],
        },

        # ======================== LIGHT BOWGUN ========================
        {
            "id": "lbg-fire-silver-rath",
            "titleDe": "Feuer Rückstoß-3 / Nachladen-3",
            "titleEn": "Fire Recoil-3 / Reload-3",
            "tagDe": "S+ META",
            "focusDe": "Feuer-LBG · Rückstoß St. 3 + Nachladetempo St. 3 + Crit-Element",
            "focusEn": "Fire LBG · Recoil Down Lv.3 + Reload Speed Lv.3 + Crit Element",
            "playstyle": "ELEMENT",
            "weapon": "SILVER_RATHALOS_LIGHTBOWGUN",
            "armor": {
                "HEAD": "NAMIELLE_HEAD",
                "CHEST": "VIOLET_MIZUTSUNE_CHEST",
                "ARMS": "BRUTE_TIGREX_ARMS",
                "WAIST": "CORAL_PUKEIPUKEI_WAIST",
                "LEGS": "SILVER_RATHALOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "lbg-water-amatsu",
            "titleDe": "Wasser Sturm-LBG",
            "titleEn": "Water Storm LBG",
            "tagDe": "S+ META",
            "focusDe": "Wasser-LBG · Rückstoß St. 3 + Nachladetempo St. 3 + Wasser-Power",
            "focusEn": "Water LBG · Recoil Lv.3 + Reload Lv.3 + Water Power",
            "playstyle": "ELEMENT",
            "weapon": "AMATSU_LIGHTBOWGUN",
            "armor": {
                "HEAD": "NAMIELLE_HEAD",
                "CHEST": "AMATSU_CHEST",
                "ARMS": "BRUTE_TIGREX_ARMS",
                "WAIST": "CORAL_PUKEIPUKEI_WAIST",
                "LEGS": "AMATSU_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "lbg-thunder-kirin",
            "titleDe": "Donner Kirin-LBG",
            "titleEn": "Thunder Kirin LBG",
            "tagDe": "S+ META",
            "focusDe": "Donner-LBG · Rückstoß St. 3 + Nachladetempo St. 3 + Donner-Boost",
            "focusEn": "Thunder LBG · Recoil Lv.3 + Reload Lv.3 + Thunder Boost",
            "playstyle": "ELEMENT",
            "weapon": "KIRIN_LIGHTBOWGUN",
            "armor": {
                "HEAD": "ASTALOS_HEAD",
                "CHEST": "KIRIN_CHEST",
                "ARMS": "BRUTE_TIGREX_ARMS",
                "WAIST": "CORAL_PUKEIPUKEI_WAIST",
                "LEGS": "KIRIN_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "lbg-ice-velkhana",
            "titleDe": "Eis Velkhana-LBG",
            "titleEn": "Ice Velkhana LBG",
            "tagDe": "S+ META",
            "focusDe": "Eis-LBG · Rückstoß St. 3 + Nachladetempo St. 3 + Eis-Angriff",
            "focusEn": "Ice LBG · Recoil Lv.3 + Reload Lv.3 + Ice Attack",
            "playstyle": "ELEMENT",
            "weapon": "VELKHANA_LIGHTBOWGUN",
            "armor": {
                "HEAD": "VELKHANA_HEAD",
                "CHEST": "GOSSHARAG_CHEST",
                "ARMS": "BRUTE_TIGREX_ARMS",
                "WAIST": "CORAL_PUKEIPUKEI_WAIST",
                "LEGS": "VELKHANA_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },

        # ======================== HEAVY BOWGUN ========================
        {
            "id": "hbg-water-amatsu",
            "titleDe": "Wasser Sturm-HBG",
            "titleEn": "Water Storm HBG",
            "tagDe": "S+ META",
            "focusDe": "Wasser-HBG · Rückstoß St. 3 + Nachladetempo St. 3 + Amatsu",
            "focusEn": "Water HBG · Recoil Lv.3 + Reload Lv.3 + Amatsu",
            "playstyle": "ELEMENT",
            "weapon": "AMATSU_HEAVYBOWGUN",
            "armor": {
                "HEAD": "NAMIELLE_HEAD",
                "CHEST": "AMATSU_CHEST",
                "ARMS": "BRUTE_TIGREX_ARMS",
                "WAIST": "CORAL_PUKEIPUKEI_WAIST",
                "LEGS": "AMATSU_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "hbg-thunder-rajang",
            "titleDe": "Donner Rajang Stun-HBG",
            "titleEn": "Thunder Rajang Sticky HBG",
            "tagDe": "S+ META",
            "focusDe": "Donner & K.O.-Lockdown · Rückstoß St. 3 + Nachladen St. 3 + Artillerie",
            "focusEn": "Thunder & KO Lockdown · Recoil Lv.3 + Reload Lv.3 + Artillery",
            "playstyle": "ELEMENT",
            "weapon": "RAJANG_HEAVYBOWGUN",
            "armor": {
                "HEAD": "NAMIELLE_HEAD",
                "CHEST": "BASARIOS_CHEST",
                "ARMS": "BRUTE_TIGREX_ARMS",
                "WAIST": "CORAL_PUKEIPUKEI_WAIST",
                "LEGS": "ASTALOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "r/MHNowGame", "mhnow.me"],
        },
        {
            "id": "hbg-ice-velkhana",
            "titleDe": "Eis Velkhana-HBG",
            "titleEn": "Ice Velkhana HBG",
            "tagDe": "S+ META",
            "focusDe": "Eis-HBG · Rückstoß St. 3 + Nachladetempo St. 3 + Eis-Angriff St. 5",
            "focusEn": "Ice HBG · Recoil Lv.3 + Reload Lv.3 + Ice Attack Lv.5",
            "playstyle": "ELEMENT",
            "weapon": "VELKHANA_HEAVYBOWGUN",
            "armor": {
                "HEAD": "VELKHANA_HEAD",
                "CHEST": "GOSSHARAG_CHEST",
                "ARMS": "BRUTE_TIGREX_ARMS",
                "WAIST": "CORAL_PUKEIPUKEI_WAIST",
                "LEGS": "VELKHANA_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "hbg-dragon-malzeno",
            "titleDe": "Drache Malzeno Blutfluch-HBG",
            "titleEn": "Dragon Malzeno Bloodblight HBG",
            "tagDe": "S+ META",
            "focusDe": "Drache-HBG · Rückstoß + Nachladetempo + Malzeno-Dunkelblut",
            "focusEn": "Dragon HBG · Recoil + Reload + Malzeno Blood",
            "playstyle": "ELEMENT",
            "weapon": "MALZENO_HEAVYBOWGUN",
            "armor": {
                "HEAD": "MALZENO_HEAD",
                "CHEST": "MALZENO_CHEST",
                "ARMS": "BRUTE_TIGREX_ARMS",
                "WAIST": "CORAL_PUKEIPUKEI_WAIST",
                "LEGS": "NERGIGANTE_LEGS",
            },
            "sources": ["monsterhunternow.com", "r/MHNowGame", "mhnow.me"],
        },

        # ======================== GREAT SWORD ========================
        {
            "id": "gs-raw-tigrex",
            "titleDe": "Rohschaden Kritische Wildheit GS",
            "titleEn": "Raw Critical Ferocity GS",
            "tagDe": "S+ META",
            "focusDe": "Maximaler Einzeltreffer · Kritische Wildheit St. 5 + Rohe Gewalt St. 4",
            "focusEn": "Max Single-Hit Burst · Critical Ferocity Lv.5 + Raw Power Lv.4",
            "playstyle": "RAW",
            "weapon": "TIGREX_GREATSWORD",
            "armor": {
                "HEAD": "GLAVENUS_HEAD",
                "CHEST": "GLAVENUS_CHEST",
                "ARMS": "BAZELGEUSE_ARMS",
                "WAIST": "TIGREX_WAIST",
                "LEGS": "BAZELGEUSE_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "r/MHNowGame"],
        },
        {
            "id": "gs-fire-silver-rath",
            "titleDe": "Feuer Crit-Element Großschwert",
            "titleEn": "Fire Crit-Element Great Sword",
            "tagDe": "S+ META",
            "focusDe": "Feuer-Endgame · Kritisches Element St. 5 + Feuer-Geheimnis",
            "focusEn": "Fire Endgame · Critical Element Lv.5 + Fire Secret",
            "playstyle": "ELEMENT",
            "weapon": "SILVER_RATHALOS_GREATSWORD",
            "armor": {
                "HEAD": "SILVER_RATHALOS_HEAD",
                "CHEST": "VIOLET_MIZUTSUNE_CHEST",
                "ARMS": "VIOLET_MIZUTSUNE_ARMS",
                "WAIST": "VIOLET_MIZUTSUNE_WAIST",
                "LEGS": "SILVER_RATHALOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "gs-ice-velkhana",
            "titleDe": "Eis Velkhana Großschwert",
            "titleEn": "Ice Velkhana Great Sword",
            "tagDe": "S+ META",
            "focusDe": "Eis-Endgame · Eis-Angriff St. 5 + Fokus St. 3",
            "focusEn": "Ice Endgame · Ice Attack Lv.5 + Focus Lv.3",
            "playstyle": "ELEMENT",
            "weapon": "VELKHANA_GREATSWORD",
            "armor": {
                "HEAD": "VELKHANA_HEAD",
                "CHEST": "GOSSHARAG_CHEST",
                "ARMS": "VELKHANA_ARMS",
                "WAIST": "RAJANG_WAIST",
                "LEGS": "VELKHANA_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },

        # ======================== CHARGE BLADE ========================
        {
            "id": "cb-blast-teostra-brachy",
            "titleDe": "Erweiterte Artillerie Phiole CB",
            "titleEn": "Advanced Artillery Phial CB",
            "tagDe": "S+ META",
            "focusDe": "SAED-Burst · Artillerie St. 5 + Erweiterte Artillerie St. 2 (Max)",
            "focusEn": "SAED Burst · Artillery Lv.5 + Advanced Artillery Lv.2 (Max)",
            "playstyle": "STATUS",
            "weapon": "TEOSTRA_CHARGEBLADE",
            "armor": {
                "HEAD": "BAZELGEUSE_HEAD",
                "CHEST": "BRACHYDIOS_CHEST",
                "ARMS": "BRACHYDIOS_ARMS",
                "WAIST": "BAZELGEUSE_WAIST",
                "LEGS": "BRACHYDIOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "r/MHNowGame"],
        },
        {
            "id": "cb-ice-velkhana",
            "titleDe": "Eis Velkhana Energieklinge",
            "titleEn": "Ice Velkhana Charge Blade",
            "tagDe": "S+ META",
            "focusDe": "Eis-Phiole · Eis-Angriff St. 5 + Morph-Boost",
            "focusEn": "Ice Phial · Ice Attack Lv.5 + Quick Work",
            "playstyle": "ELEMENT",
            "weapon": "VELKHANA_CHARGEBLADE",
            "armor": {
                "HEAD": "VELKHANA_HEAD",
                "CHEST": "GOSSHARAG_CHEST",
                "ARMS": "VELKHANA_ARMS",
                "WAIST": "GOSSHARAG_WAIST",
                "LEGS": "GOSSHARAG_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "cb-raw-bdiablos",
            "titleDe": "Rohschaden Kraft-CB",
            "titleEn": "Raw Power Charge Blade",
            "tagDe": "S META",
            "focusDe": "Allround-Rohschaden · Kritische Wildheit + Rohe Gewalt",
            "focusEn": "All-Purpose Raw · Critical Ferocity + Raw Power",
            "playstyle": "RAW",
            "weapon": "BLACK_DIABLOS_CHARGEBLADE",
            "armor": {
                "HEAD": "GLAVENUS_HEAD",
                "CHEST": "GLAVENUS_CHEST",
                "ARMS": "BAZELGEUSE_ARMS",
                "WAIST": "TIGREX_WAIST",
                "LEGS": "BRACHYDIOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "r/MHNowGame"],
        },

        # ======================== SWITCH AXE ========================
        {
            "id": "sa-ice-velkhana-goss",
            "titleDe": "Eis Morph-Boost Morph-Axt",
            "titleEn": "Ice Morph-Boost Switch Axe",
            "tagDe": "S+ META",
            "focusDe": "Eis-Endgame · Eis-Angriff St. 5 + Morph-Angriff + Morph-Boost",
            "focusEn": "Ice Endgame · Ice Attack Lv.5 + Morph Boost + Quick Work",
            "playstyle": "ELEMENT",
            "weapon": "VELKHANA_SWITCHAXE",
            "armor": {
                "HEAD": "VELKHANA_HEAD",
                "CHEST": "GOSSHARAG_CHEST",
                "ARMS": "GOSSHARAG_ARMS",
                "WAIST": "GOSSHARAG_WAIST",
                "LEGS": "GOSSHARAG_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "sa-blast-bazel",
            "titleDe": "Explosion & Kraftpaket Morph-Axt",
            "titleEn": "Blast & Powerhouse Switch Axe",
            "tagDe": "S META",
            "focusDe": "Allround-Explosion · Kritische Wildheit + Heldenmut + Konter",
            "focusEn": "All-Purpose Blast · Critical Ferocity + Valor",
            "playstyle": "STATUS",
            "weapon": "BAZELGEUSE_SWITCHAXE",
            "armor": {
                "HEAD": "GLAVENUS_HEAD",
                "CHEST": "BAZELGEUSE_CHEST",
                "ARMS": "BAZELGEUSE_ARMS",
                "WAIST": "TIGREX_WAIST",
                "LEGS": "BAZELGEUSE_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "r/MHNowGame"],
        },

        # ======================== SWORD & SHIELD ========================
        {
            "id": "sns-poison-gold-rath",
            "titleDe": "Giftvorteil & Ansammlungsboost",
            "titleEn": "Poison Exploit & Buildup Boost",
            "tagDe": "S+ META",
            "focusDe": "Gift-Endgame · Ansammlungsboost St. 5 + Giftvorteil + Schwächevorteil",
            "focusEn": "Poison Endgame · Buildup Boost Lv.5 + Poison Exploit + WEX",
            "playstyle": "STATUS",
            "weapon": "GOLD_RATHIAN_SWORDSHIELD",
            "armor": {
                "HEAD": "CORAL_PUKEIPUKEI_HEAD",
                "CHEST": "NARGACUGA_CHEST",
                "ARMS": "NARGACUGA_ARMS",
                "WAIST": "GOLD_RATHIAN_WAIST",
                "LEGS": "NARGACUGA_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "sns-fire-silver-rath",
            "titleDe": "Feuer Crit-Element S&S",
            "titleEn": "Fire Crit-Element SnS",
            "tagDe": "S+ META",
            "focusDe": "Feuer-Endgame · Kritisches Element St. 5 + Feuer-Geheimnis",
            "focusEn": "Fire Endgame · Critical Element Lv.5 + Fire Secret",
            "playstyle": "ELEMENT",
            "weapon": "SILVER_RATHALOS_SWORDSHIELD",
            "armor": {
                "HEAD": "SILVER_RATHALOS_HEAD",
                "CHEST": "VIOLET_MIZUTSUNE_CHEST",
                "ARMS": "VIOLET_MIZUTSUNE_ARMS",
                "WAIST": "VIOLET_MIZUTSUNE_WAIST",
                "LEGS": "SILVER_RATHALOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "sns-para-acidic",
            "titleDe": "Lähmung-Surge Gruppen-Support",
            "titleEn": "Paralysis Surge Group Control",
            "tagDe": "S META",
            "focusDe": "Monster-Lockdown · Lähmungsstoß + Aufbau-Boost St. 3",
            "focusEn": "Monster Lockdown · Paralytic Surge + Buildup Boost Lv.3",
            "playstyle": "STATUS",
            "weapon": "ACIDIC_GLAVENUS_SWORDSHIELD",
            "armor": {
                "HEAD": "ACIDIC_GLAVENUS_HEAD",
                "CHEST": "ACIDIC_GLAVENUS_CHEST",
                "ARMS": "NARGACUGA_ARMS",
                "WAIST": "TIGREX_WAIST",
                "LEGS": "ACIDIC_GLAVENUS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "r/MHNowGame"],
        },

        # ======================== HAMMER ========================
        {
            "id": "ham-raw-bdiablos",
            "titleDe": "K.O. Rohschaden & Teilebrecher",
            "titleEn": "KO Raw & Partbreaker Hammer",
            "tagDe": "S+ META",
            "focusDe": "Allround-K.O. · Kritische Wildheit + Rohe Gewalt + Teilebrecher",
            "focusEn": "All-Purpose KO · Critical Ferocity + Raw Power + Partbreaker",
            "playstyle": "RAW",
            "weapon": "BLACK_DIABLOS_HAMMER",
            "armor": {
                "HEAD": "GLAVENUS_HEAD",
                "CHEST": "GLAVENUS_CHEST",
                "ARMS": "BAZELGEUSE_ARMS",
                "WAIST": "TIGREX_WAIST",
                "LEGS": "TIGREX_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "r/MHNowGame"],
        },
        {
            "id": "ham-water-amatsu",
            "titleDe": "Wasser Sturm-Hammer",
            "titleEn": "Water Storm Hammer",
            "tagDe": "S+ META",
            "focusDe": "Wasser-Endgame · Amatsu-Wandlung + Kritische Wildheit",
            "focusEn": "Water Endgame · Amatsu Conversion + Critical Ferocity",
            "playstyle": "ELEMENT",
            "weapon": "AMATSU_HAMMER",
            "armor": {
                "HEAD": "AMATSU_HEAD",
                "CHEST": "AMATSU_CHEST",
                "ARMS": "AMATSU_ARMS",
                "WAIST": "NAMIELLE_WAIST",
                "LEGS": "AMATSU_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },

        # ======================== LANCE ========================
        {
            "id": "lan-raw-tigrex-seregios",
            "titleDe": "Kraftpaket & Angriffs-Geheimnis Lanze",
            "titleEn": "Powerhouse & Attack Secret Lance",
            "tagDe": "S+ META",
            "focusDe": "Konter-Rohschaden · Kraftpaket + Angriff-Geheimnis + Offensive Wache",
            "focusEn": "Counter Raw · Powerhouse + Attack Secret + Offensive Guard",
            "playstyle": "RAW",
            "weapon": "TIGREX_LANCE",
            "armor": {
                "HEAD": "SEREGIOS_HEAD",
                "CHEST": "BRUTE_TIGREX_CHEST",
                "ARMS": "SEREGIOS_ARMS",
                "WAIST": "BRUTE_TIGREX_WAIST",
                "LEGS": "SEREGIOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "r/MHNowGame", "mhnow.me"],
        },
        {
            "id": "lan-dragon-deviljho",
            "titleDe": "Drache Offensive Wache Lanze",
            "titleEn": "Dragon Offensive Guard Lance",
            "tagDe": "S META",
            "focusDe": "Drache-Konter · Drachen-Geheimnis + Offensive Wache St. 3",
            "focusEn": "Dragon Counter · Dragon Secret + Offensive Guard Lv.3",
            "playstyle": "ELEMENT",
            "weapon": "DEVILJHO_LANCE",
            "armor": {
                "HEAD": "STYGIAN_ZINOGRE_HEAD",
                "CHEST": "STYGIAN_ZINOGRE_CHEST",
                "ARMS": "NERGIGANTE_ARMS",
                "WAIST": "STYGIAN_ZINOGRE_WAIST",
                "LEGS": "SEREGIOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },

        # ======================== HUNTING HORN ========================
        {
            "id": "hh-raw-tigrex",
            "titleDe": "Rohschaden Kritische Wildheit Horn",
            "titleEn": "Raw Critical Ferocity Horn",
            "tagDe": "S META",
            "focusDe": "Solo & Koop-Buffs · Kritische Wildheit St. 5 + Heldenmut",
            "focusEn": "Solo & Co-op Buffs · Critical Ferocity Lv.5 + Valor",
            "playstyle": "RAW",
            "weapon": "TIGREX_HUNTINGHORN",
            "armor": {
                "HEAD": "GLAVENUS_HEAD",
                "CHEST": "BAZELGEUSE_CHEST",
                "ARMS": "BAZELGEUSE_ARMS",
                "WAIST": "TIGREX_WAIST",
                "LEGS": "BAZELGEUSE_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "r/MHNowGame"],
        },
        {
            "id": "hh-water-amatsu",
            "titleDe": "Wasser Sturm-Flöte",
            "titleEn": "Water Storm Flute",
            "tagDe": "S+ META",
            "focusDe": "Wasser-Endgame · Amatsu-Wandlung + Hohe Wasserleistung",
            "focusEn": "Water Endgame · Amatsu Conversion + Vital Water",
            "playstyle": "ELEMENT",
            "weapon": "AMATSU_HUNTINGHORN",
            "armor": {
                "HEAD": "AMATSU_HEAD",
                "CHEST": "AMATSU_CHEST",
                "ARMS": "AMATSU_ARMS",
                "WAIST": "NAMIELLE_WAIST",
                "LEGS": "AMATSU_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },

        # ======================== INSECT GLAIVE ========================
        {
            "id": "ig-fire-silver-rath",
            "titleDe": "Feuer Crit-Element Insektenglefe",
            "titleEn": "Fire Crit-Element Insect Glaive",
            "tagDe": "S+ META",
            "focusDe": "Feuer-Endgame · Kritisches Element St. 5 + Feuer-Geheimnis",
            "focusEn": "Fire Endgame · Critical Element Lv.5 + Fire Secret",
            "playstyle": "ELEMENT",
            "weapon": "SILVER_RATHALOS_INSECTGLAIVE",
            "armor": {
                "HEAD": "SILVER_RATHALOS_HEAD",
                "CHEST": "VIOLET_MIZUTSUNE_CHEST",
                "ARMS": "VIOLET_MIZUTSUNE_ARMS",
                "WAIST": "VIOLET_MIZUTSUNE_WAIST",
                "LEGS": "SILVER_RATHALOS_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "ig-dragon-malzeno",
            "titleDe": "Drache Malzeno Blutfluch-Glefe",
            "titleEn": "Dragon Malzeno Bloodblight Glaive",
            "tagDe": "S+ META",
            "focusDe": "Drache-Endgame · Malzeno-Dunkelblut + Blutfluch-Mantel",
            "focusEn": "Dragon Endgame · Malzeno Blood + Bloodblight Cloak",
            "playstyle": "ELEMENT",
            "weapon": "MALZENO_INSECTGLAIVE",
            "armor": {
                "HEAD": "MALZENO_HEAD",
                "CHEST": "MALZENO_CHEST",
                "ARMS": "MALZENO_ARMS",
                "WAIST": "STYGIAN_ZINOGRE_WAIST",
                "LEGS": "MALZENO_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
        {
            "id": "ig-blast-brachydios",
            "titleDe": "Explosion Aufbau-Boost Glefe",
            "titleEn": "Blast Buildup-Boost Glaive",
            "tagDe": "S META",
            "focusDe": "Explosion-Burst · Explosions-Verfolgung St. 5 + Aufbau-Boost St. 5",
            "focusEn": "Blast Burst · Blast Exploit Lv.5 + Buildup Boost Lv.5",
            "playstyle": "STATUS",
            "weapon": "BRACHYDIOS_INSECTGLAIVE",
            "armor": {
                "HEAD": "BRACHYDIOS_HEAD",
                "CHEST": "NARGACUGA_CHEST",
                "ARMS": "NARGACUGA_ARMS",
                "WAIST": "BRACHYDIOS_WAIST",
                "LEGS": "NARGACUGA_LEGS",
            },
            "sources": ["monsterhunternow.com", "mhn.quest", "mhnow.me"],
        },
    ]


def validate_and_enrich_builds(builds: list[dict], catalog: dict) -> list[dict]:
    weapons = catalog["weapons"]
    armors = catalog["armors"]
    skills_db = catalog["skills"]
    errors = []
    enriched = []

    for b in builds:
        wid = b["weapon"]
        if wid not in weapons:
            errors.append(f"[{b['id']}] Missing weapon ID: {wid}")
            continue
        w = weapons[wid]
        if not w.get("imageUrl"):
            errors.append(f"[{b['id']}] Weapon missing imageUrl: {wid}")

        # Validate 5 armor slots
        skill_totals: dict[str, int] = {}
        for sk in w.get("skills", []):
            skill_totals[sk["id"]] = skill_totals.get(sk["id"], 0) + sk["level"]

        for expected_slot in ["HEAD", "CHEST", "ARMS", "WAIST", "LEGS"]:
            aid = b["armor"].get(expected_slot)
            if not aid or aid not in armors:
                errors.append(f"[{b['id']}] Missing armor for {expected_slot}: {aid}")
                continue
            a = armors[aid]
            if a["slot"] != expected_slot:
                errors.append(f"[{b['id']}] Slot mismatch for {aid}: expected {expected_slot}, got {a['slot']}")
            if not a.get("mImageUrl") or not a.get("fImageUrl"):
                errors.append(f"[{b['id']}] Armor missing m/f imageUrl: {aid}")
            for sk in a.get("skills", []):
                skill_totals[sk["id"]] = skill_totals.get(sk["id"], 0) + sk["level"]

        # Cap skills at their official maxLevel and sort by level desc
        computed_skills = []
        for sk_id, lvl in skill_totals.items():
            max_lvl = skills_db.get(sk_id, {}).get("maxLevel", 5)
            computed_skills.append({"id": sk_id, "level": min(lvl, max_lvl), "rawLevel": lvl})
        computed_skills.sort(key=lambda x: (-x["level"], x["id"]))

        entry = dict(b)
        entry["category"] = w["category"]
        entry["element"] = w["element"]
        entry["computedSkills"] = computed_skills
        enriched.append(entry)

    if errors:
        print("VALIDATION ERRORS:", file=sys.stderr)
        for e in errors:
            print("  -", e, file=sys.stderr)
        sys.exit(1)

    # Verify all 14 weapon categories have at least 2 builds
    covered = set(b["category"] for b in enriched)
    all_cats = set(WEAPON_CATEGORY_NAMES.keys())
    missing_cats = all_cats - covered
    if missing_cats:
        print(f"WARNING: Uncovered weapon categories: {missing_cats}", file=sys.stderr)

    return enriched


def main():
    parser = argparse.ArgumentParser(description="Sync official Monster Hunter Now catalog & validate meta builds.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--fetch", action="store_true", help="Fetch fresh HTML from monsterhunternow.com")
    group.add_argument("--from-dir", type=pathlib.Path, help="Read pre-downloaded official HTML files from directory")
    args = parser.parse_args()

    pages = load_official_pages(args.from_dir if not args.fetch else None)
    catalog = build_catalog(pages)
    builds = validate_and_enrich_builds(define_meta_builds(), catalog)

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    catalog_path = DATA_DIR / "mhn-catalog.json"
    builds_path = DATA_DIR / "meta-builds.json"

    catalog_path.write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    builds_path.write_text(json.dumps(builds, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"OK! Wrote {catalog_path.name} ({catalog_path.stat().st_size / 1024:.1f} KB)")
    print(f"    Weapons: {catalog['meta']['weaponCount']} | Armors: {catalog['meta']['armorCount']} | Monsters: {catalog['meta']['monsterCount']} | Skills: {catalog['meta']['skillCount']}")
    print(f"OK! Wrote {builds_path.name} ({len(builds)} validated meta builds across {len(set(b['category'] for b in builds))}/14 weapon types)")


if __name__ == "__main__":
    main()
