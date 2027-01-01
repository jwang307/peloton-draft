"""Official UCI DataRide (dataride.uci.ch) + Wikipedia open-data provider.

Pulls verifiable, official UCI Men Elite road rankings, 18 UCI WorldTeam rosters,
official race-by-race UCI points (IndividualEventRankings), and One-Day / Stage-Race
UCI ranking splits with zero Cloudflare issues. Enriches rider portraits, heights,
and weights via the open Wikipedia Action API (batched, no API key required).
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import json
import logging
import re
import threading
import time
import unicodedata
import urllib.parse
import urllib.request
from typing import Any

import requests

logger = logging.getLogger(__name__)

DATARIDE_BASE = "https://dataride.uci.ch"
WIKIPEDIA_API = "https://en.wikipedia.org/w/api.php"
USER_AGENT = "PelotonDraft/1.0 (+https://github.com/peloton-draft)"

# Official 18 UCI WorldTeams (2026-2028 UCI WorldTour cycle codes on dataride.uci.ch)
UCI_WORLDTEAM_CODES: dict[str, str] = {
    "APT": "Alpecin-Premier Tech",
    "DCT": "Decathlon CMA CGM Team",
    "EFE": "EF Education - EasyPost",
    "GFC": "Groupama-FDJ United",
    "JAY": "Team Jayco AlUla",
    "LOI": "Lotto Intermarché",
    "LTK": "Lidl-Trek",
    "MOV": "Movistar Team",
    "NCI": "Netcompany INEOS",
    "NSN": "NSN Cycling Team",
    "RBH": "Red Bull - BORA - hansgrohe",
    "SOQ": "Soudal Quick-Step",
    "TBV": "Bahrain Victorious",
    "TPP": "Team Picnic PostNL",
    "TVL": "Team Visma | Lease a Bike",
    "UEX": "UAE Team Emirates XRG",
    "UXM": "Uno-X Mobility",
    "XAT": "XDS Astana Team",
}

# UCI Discipline/Category constants for Road Men Elite
ROAD_DISCIPLINE_ID = 10
MEN_ELITE_CATEGORY_ID = 22
RANKING_WORLD_INDIVIDUAL = 1
RANKING_STAGE_RACE = 236
RANKING_ONE_DAY = 237


_thread_local = threading.local()


def _get_session() -> requests.Session:
    sess = getattr(_thread_local, "session", None)
    if sess is None:
        sess = requests.Session()
        sess.headers.update({"User-Agent": USER_AGENT})
        _thread_local.session = sess
    return sess


def _http_get_json(url: str, timeout: int = 25, retries: int = 3) -> Any:
    sess = _get_session()
    last_exc: Exception | None = None
    for attempt in range(retries):
        try:
            resp = sess.get(url, timeout=timeout)
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                time.sleep(1.5 * (2**attempt))
                continue
            resp.raise_for_status()
            return resp.json()
        except Exception as exc:
            last_exc = exc
            if attempt < retries - 1:
                time.sleep(1.5 * (2**attempt))
    raise last_exc  # type: ignore[misc]


def _http_post_json(path: str, payload: dict[str, Any], timeout: int = 25, retries: int = 3) -> Any:
    sess = _get_session()
    url = DATARIDE_BASE + path
    headers = {"Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"}
    last_exc: Exception | None = None
    for attempt in range(retries):
        try:
            resp = sess.post(url, data=payload, headers=headers, timeout=timeout)
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                time.sleep(1.5 * (2**attempt))
                continue
            resp.raise_for_status()
            return resp.json()
        except Exception as exc:
            last_exc = exc
            if attempt < retries - 1:
                time.sleep(1.5 * (2**attempt))
    raise last_exc  # type: ignore[misc]


def _parse_dotnet_date(raw: str | None) -> str | None:
    if not raw:
        return None
    m = re.search(r"/Date\((-?\d+)\)/", raw)
    if not m:
        return None
    ms = int(m.group(1))
    if ms < -2208988800000:  # Ignore sentinel /Date(-62135596800000)/
        return None
    d = dt.datetime.fromtimestamp(ms / 1000.0, tz=dt.timezone.utc).date()
    return d.isoformat()


def _format_uci_display_name(display_name: str) -> str:
    """Convert UCI 'POGAČAR Tadej' or 'VAN DER POEL Mathieu' -> 'Tadej Pogačar' / 'Mathieu van der Poel'."""
    tokens = display_name.strip().split()
    if len(tokens) < 2:
        return display_name.strip().title()

    # UCI lists LASTNAME(S) in ALL CAPS followed by Firstname(s) in Title Case
    surname_parts: list[str] = []
    given_parts: list[str] = []
    in_surname = True
    for tok in tokens:
        if in_surname and tok == tok.upper() and any(ch.isalpha() for ch in tok):
            surname_parts.append(tok)
        else:
            in_surname = False
            given_parts.append(tok)

    if not given_parts and len(tokens) >= 2:
        # If the entire name was in ALL CAPS (e.g. "BARRENETXEA GOLZARRI JON"),
        # treat the last token as the given name and preceding tokens as surname.
        surname_parts = tokens[:-1]
        given_parts = [tokens[-1].title()]
    elif not given_parts or not surname_parts:
        return display_name.strip()

    particles = {"van", "der", "den", "de", "la", "le", "di", "da", "del", "della", "du", "ten", "ter", "dos", "das"}
    formatted_surname: list[str] = []
    for idx, part in enumerate(surname_parts):
        low = part.lower()
        if low in particles and idx < len(surname_parts) - 1:
            formatted_surname.append(low)
        elif "-" in part:
            formatted_surname.append("-".join(seg.capitalize() for seg in part.split("-")))
        elif "'" in part:
            segs = part.split("'")
            formatted_surname.append("'".join(s.capitalize() for s in segs))
        else:
            formatted_surname.append(part.capitalize())

    return f"{' '.join(given_parts)} {' '.join(formatted_surname)}"


def _slugify(name: str) -> str:
    replacements = {
        "č": "c", "ć": "c", "ž": "z", "š": "s", "ã": "a", "á": "a", "à": "a", "ä": "a", "å": "a",
        "é": "e", "è": "e", "ê": "e", "ë": "e", "í": "i", "ì": "i", "î": "i", "ï": "i",
        "ó": "o", "ò": "o", "ô": "o", "ø": "o", "ö": "o", "ú": "u", "ù": "u", "ü": "u",
        "ñ": "n", "ł": "l", "ņ": "n", "æ": "ae", "ý": "y", "ř": "r", "ě": "e", "ů": "u",
        "ď": "d", "ť": "t", "ň": "n", "đ": "d", "ğ": "g", "ş": "s", "ı": "i", "'": "",
    }
    s = name.lower()
    for src, dst in replacements.items():
        s = s.replace(src, dst)
    s = re.sub(r"[^a-z0-9\s-]", "", s)
    return "-".join(s.split())


def get_road_seasons() -> dict[int, int]:
    """Return mapping of calendar year (e.g. 2026, 2027) -> UCI DisciplineSeasonId."""
    rows = _http_get_json(f"{DATARIDE_BASE}/iframe/GetDisciplineSeasons/?disciplineId={ROAD_DISCIPLINE_ID}")
    return {int(r["Year"]): int(r["Id"]) for r in rows if r.get("Year") and r.get("Id")}


def get_ranking_moments(season_id: int) -> dict[int, tuple[int, str | None]]:
    """Return mapping of rankingId -> (momentId, computation_date_iso) for Men Elite Road."""
    groups = _http_post_json(
        "/iframe/RankingsDiscipline/",
        {
            "disciplineId": ROAD_DISCIPLINE_ID,
            "take": 40,
            "skip": 0,
            "page": 1,
            "pageSize": 40,
            "filter[filters][0][field]": "RaceTypeId",
            "filter[filters][0][value]": 0,
            "filter[filters][1][field]": "CategoryId",
            "filter[filters][1][value]": MEN_ELITE_CATEGORY_ID,
            "filter[filters][2][field]": "SeasonId",
            "filter[filters][2][value]": season_id,
        },
    )
    out: dict[int, tuple[int, str | None]] = {}
    for g in groups:
        for r in g.get("Rankings", []):
            rid = int(r["Id"])
            mid = int(r["MomentId"])
            comp_date = None
            objs = r.get("ObjectRankings") or []
            if objs:
                comp_date = _parse_dotnet_date(objs[0].get("ComputationDate"))
            out[rid] = (mid, comp_date)
    return out


def fetch_all_ranked_riders(
    ranking_id: int,
    season_id: int,
    moment_id: int,
    page_size: int = 1000,
) -> list[dict[str, Any]]:
    """Fetch all rows from UCI DataRide ObjectRankings for a given ranking/season/moment."""
    rows: list[dict[str, Any]] = []
    skip = 0
    page = 1
    while True:
        res = _http_post_json(
            "/iframe/ObjectRankings/",
            {
                "rankingId": ranking_id,
                "disciplineId": ROAD_DISCIPLINE_ID,
                "rankingTypeId": 1,
                "take": page_size,
                "skip": skip,
                "page": page,
                "pageSize": page_size,
                "filter[filters][0][field]": "RaceTypeId",
                "filter[filters][0][value]": 0,
                "filter[filters][1][field]": "CategoryId",
                "filter[filters][1][value]": MEN_ELITE_CATEGORY_ID,
                "filter[filters][2][field]": "SeasonId",
                "filter[filters][2][value]": season_id,
                "filter[filters][3][field]": "MomentId",
                "filter[filters][3][value]": moment_id,
            },
        )
        batch = res.get("data") or []
        rows.extend(batch)
        total = int(res.get("total") or 0)
        if not batch or len(rows) >= total:
            break
        skip += page_size
        page += 1
    return rows


def fetch_rider_uci_results(
    object_id: int,
    season_id: int,
    moment_id: int,
    take: int = 80,
) -> list[dict[str, Any]]:
    """Fetch official race-by-race UCI points and aggregate per (season, raceName, stageLabel).

    UCI DataRide returns separate rows when a rider earns multiple bonuses on the same stage
    (e.g., Stage Classification +180 and Stage General Classification leader jersey +20).
    We merge rows sharing the same event/stage so each stage appears once with summed points.
    """
    res = _http_post_json(
        "/iframe/IndividualEventRankings/",
        {
            "individualId": object_id,
            "rankingId": RANKING_WORLD_INDIVIDUAL,
            "momentId": moment_id,
            "groupId": 1,
            "baseRankingTypeId": 1,
            "disciplineSeasonId": season_id,
            "disciplineId": ROAD_DISCIPLINE_ID,
            "categoryId": MEN_ELITE_CATEGORY_ID,
            "raceTypeId": 0,
            "countryId": 0,
            "teamId": 0,
            "take": take,
            "skip": 0,
            "page": 1,
            "pageSize": take,
        },
    )
    items = res.get("data") or []
    grouped: dict[tuple[int, str, str], dict[str, Any]] = {}

    for item in items:
        pts_raw = item.get("Points")
        pts = int(round(float(pts_raw))) if pts_raw is not None else 0
        if pts <= 0:
            continue
        race_date = _parse_dotnet_date(item.get("StartDate")) or "2026-01-01"
        season_yr = int(race_date[:4])
        comp_name = str(item.get("CompetitionName") or item.get("Name") or "UCI Race").strip()
        race_name = str(item.get("RaceName") or "").strip()
        event_name = str(item.get("EventName") or "").strip()
        class_name = str(item.get("ClassName") or "").strip()

        if "final" in race_name.lower() or "final" in event_name.lower():
            stage_label = "Final Classification"
        elif race_name and race_name.lower() != comp_name.lower():
            stage_label = race_name
        elif "general" in event_name.lower():
            stage_label = "GC"
        elif "one day" in class_name.lower():
            stage_label = "One-day"
        else:
            stage_label = event_name or "Race"

        rank_str = str(item.get("Rank") or "-")
        is_leader_bonus = "stage general" in event_name.lower()
        key = (season_yr, comp_name, stage_label)

        existing = grouped.get(key)
        if existing is None:
            grouped[key] = {
                "season": season_yr,
                "raceDate": race_date,
                "raceName": comp_name,
                "raceClass": str(item.get("ClassCode") or "UCI").strip(),
                "stageLabel": stage_label,
                "position": rank_str,
                "uciPoints": pts,
                "externalKey": f"uci:{season_yr}:{comp_name}:{stage_label}",
                "_isLeaderOnly": is_leader_bonus,
                "_primaryPts": 0 if is_leader_bonus else pts,
            }
        else:
            existing["uciPoints"] += pts
            if race_date > existing["raceDate"]:
                existing["raceDate"] = race_date
            # Prefer the actual stage/GC finish position over a leader-jersey daily bonus rank
            if not is_leader_bonus and (existing["_isLeaderOnly"] or pts > existing["_primaryPts"]):
                existing["position"] = rank_str
                existing["_isLeaderOnly"] = False
                existing["_primaryPts"] = pts

    results: list[dict[str, Any]] = []
    for entry in grouped.values():
        entry.pop("_isLeaderOnly", None)
        entry.pop("_primaryPts", None)
        results.append(entry)

    results.sort(key=lambda r: (r["raceDate"], r["uciPoints"]), reverse=True)
    return results


def _parse_infobox_metric(wikitext: str, field: str, unit_kind: str) -> float | None:
    """Parse weight (kg) or height (cm) from Wikipedia cyclist infoboxes.

    Handles {{convert|66|kg|...}}, {{cvt|1.76|m|...}}, plain '66 kg', '66&nbsp;kg',
    '66{{nbsp}}kg', and imperial-first '146 lb (66 kg)' / '5 ft 9 in (1.76 m)'.
    """
    m = re.search(rf"^\s*\|\s*{field}\s*=\s*([^\n]+)", wikitext, flags=re.IGNORECASE | re.MULTILINE)
    if not m:
        return None
    line = m.group(1)
    # Strip wiki comments & ref tags
    line = re.sub(r"<!--.*?-->", "", line)
    line = re.sub(r"<ref[^>]*>.*?</ref>", "", line, flags=re.IGNORECASE)
    line = re.sub(r"<ref[^/>]*/>", "", line, flags=re.IGNORECASE)
    # Normalize nbsp templates & HTML entities
    line = line.replace("&nbsp;", " ").replace("{{nbsp}}", " ").replace("\u00a0", " ")

    if unit_kind == "kg":
        # 1. {{convert|66|kg|...}} or {{cvt|66|kg|...}}
        c = re.search(r"\{\{\s*(?:convert|cvt)\s*\|\s*(\d+(?:\.\d+)?)\s*\|\s*kg\b", line, flags=re.IGNORECASE)
        if c:
            return float(c.group(1))
        # 2. {{convert|145|lb|kg...}}
        c = re.search(r"\{\{\s*(?:convert|cvt)\s*\|\s*(\d+(?:\.\d+)?)\s*\|\s*lb\b", line, flags=re.IGNORECASE)
        if c:
            return round(float(c.group(1)) * 0.45359237, 1)
        # 3. Direct '66 kg' anywhere on the line (including inside parentheses)
        c = re.search(r"(\d+(?:\.\d+)?)\s*kg\b", line, flags=re.IGNORECASE)
        if c:
            return float(c.group(1))
        # 4. Direct '145 lb' fallback
        c = re.search(r"(\d+(?:\.\d+)?)\s*lbs?\b", line, flags=re.IGNORECASE)
        if c:
            return round(float(c.group(1)) * 0.45359237, 1)
        return None

    if unit_kind == "cm":
        # 1. {{convert|1.76|m|...}} or {{convert|176|cm|...}}
        c = re.search(r"\{\{\s*(?:convert|cvt)\s*\|\s*(\d+(?:\.\d+)?)\s*\|\s*m\b", line, flags=re.IGNORECASE)
        if c:
            return round(float(c.group(1)) * 100.0)
        c = re.search(r"\{\{\s*(?:convert|cvt)\s*\|\s*(\d+(?:\.\d+)?)\s*\|\s*cm\b", line, flags=re.IGNORECASE)
        if c:
            return round(float(c.group(1)))
        # 2. {{convert|5|ft|9|in|...}}
        c = re.search(r"\{\{\s*(?:convert|cvt)\s*\|\s*(\d+)\s*\|\s*ft\s*\|\s*(\d+(?:\.\d+)?)\s*\|\s*in\b", line, flags=re.IGNORECASE)
        if c:
            return round((int(c.group(1)) * 12 + float(c.group(2))) * 2.54)
        # 3. Direct '1.76 m' or '176 cm'
        c = re.search(r"(\d+(?:\.\d+)?)\s*cm\b", line, flags=re.IGNORECASE)
        if c:
            return round(float(c.group(1)))
        c = re.search(r"(\d\.\d{1,2})\s*m\b", line, flags=re.IGNORECASE)
        if c:
            return round(float(c.group(1)) * 100.0)
        return None

    return None


def enrich_from_wikipedia(names: list[str]) -> dict[str, dict[str, Any]]:
    """Batch-fetch Wikimedia Commons portraits + height/weight from Wikipedia infoboxes."""
    enriched: dict[str, dict[str, Any]] = {}
    batch_size = 35
    for i in range(0, len(names), batch_size):
        batch = names[i : i + batch_size]
        params = {
            "action": "query",
            "titles": "|".join(batch),
            "prop": "pageimages|revisions",
            "pithumbsize": 240,
            "rvprop": "content",
            "rvslots": "main",
            "rvsection": 0,
            "redirects": 1,
            "format": "json",
            "formatversion": 2,
        }
        url = f"{WIKIPEDIA_API}?{urllib.parse.urlencode(params)}"
        try:
            data = _http_get_json(url, timeout=25)
        except Exception as exc:
            logger.warning("Wikipedia batch %d skipped: %s", i // batch_size, exc)
            continue

        query = data.get("query") or {}
        # Map redirects & normalizations back to requested name
        alias_to_canonical: dict[str, str] = {}
        for norm in query.get("normalized") or []:
            alias_to_canonical[norm["from"]] = norm["to"]
        for redir in query.get("redirects") or []:
            alias_to_canonical[redir["from"]] = redir["to"]

        pages_by_title: dict[str, dict[str, Any]] = {}
        for page in query.get("pages") or []:
            if page.get("missing"):
                continue
            thumb = (page.get("thumbnail") or {}).get("source")
            revs = page.get("revisions") or []
            wikitext = ""
            if revs:
                wikitext = (revs[0].get("slots", {}).get("main", {}) or {}).get("content", "")

            # Only accept cyclist pages to avoid homonym collisions
            if wikitext and not any(
                kw in wikitext.lower()
                for kw in ("cyclist", "cycling", "worldtour", "proteam", "uci", "pro cycling", "bicycle")
            ):
                continue

            weight_kg = _parse_infobox_metric(wikitext, "weight", "kg")
            height_cm = _parse_infobox_metric(wikitext, "height", "cm")
            if weight_kg is not None and not (45 <= weight_kg <= 105):
                weight_kg = None
            if height_cm is not None and not (150 <= height_cm <= 210):
                height_cm = None

            pages_by_title[page["title"]] = {
                "photoUrl": thumb,
                "weightKg": round(weight_kg, 1) if weight_kg is not None else None,
                "heightCm": int(round(height_cm)) if height_cm is not None else None,
                "riderType": _parse_wiki_rider_type(wikitext),
            }

        for req_name in batch:
            t = alias_to_canonical.get(req_name, req_name)
            t = alias_to_canonical.get(t, t)
            if t in pages_by_title:
                enriched[req_name] = pages_by_title[t]

        time.sleep(0.15)

    # Second pass for multi-surname riders (e.g. "Jonas Vingegaard Hansen" -> "Jonas Vingegaard")
    fallback_map: dict[str, str] = {}
    for full in names:
        if full in enriched:
            continue
        parts = full.split()
        if len(parts) >= 3:
            short = f"{parts[0]} {parts[1]}"
            fallback_map[short] = full
    if fallback_map:
        short_list = list(fallback_map.keys())
        for i in range(0, len(short_list), batch_size):
            batch = short_list[i : i + batch_size]
            params = {
                "action": "query",
                "titles": "|".join(batch),
                "prop": "pageimages|revisions",
                "pithumbsize": 240,
                "rvprop": "content",
                "rvslots": "main",
                "rvsection": 0,
                "redirects": 1,
                "format": "json",
                "formatversion": 2,
            }
            try:
                data = _http_get_json(f"{WIKIPEDIA_API}?{urllib.parse.urlencode(params)}", timeout=25)
            except Exception:
                continue
            query = data.get("query") or {}
            alias_to_canonical = {}
            for norm in query.get("normalized") or []:
                alias_to_canonical[norm["from"]] = norm["to"]
            for redir in query.get("redirects") or []:
                alias_to_canonical[redir["from"]] = redir["to"]
            pages_by_title = {}
            for page in query.get("pages") or []:
                if page.get("missing"):
                    continue
                revs = page.get("revisions") or []
                wikitext = (revs[0].get("slots", {}).get("main", {}) or {}).get("content", "") if revs else ""
                if wikitext and not any(
                    kw in wikitext.lower()
                    for kw in ("cyclist", "cycling", "worldtour", "proteam", "uci", "pro cycling", "bicycle")
                ):
                    continue
                w = _parse_infobox_metric(wikitext, "weight", "kg")
                h = _parse_infobox_metric(wikitext, "height", "cm")
                pages_by_title[page["title"]] = {
                    "photoUrl": (page.get("thumbnail") or {}).get("source"),
                    "weightKg": round(w, 1) if w is not None and 45 <= w <= 105 else None,
                    "heightCm": int(round(h)) if h is not None and 150 <= h <= 210 else None,
                    "riderType": _parse_wiki_rider_type(wikitext),
                }
            for short_name in batch:
                t = alias_to_canonical.get(short_name, short_name)
                t = alias_to_canonical.get(t, t)
                if t in pages_by_title:
                    enriched[fallback_map[short_name]] = pages_by_title[t]
            time.sleep(0.15)

    # Third pass for disambiguated pages (e.g. "Matthew Brennan" ->
    # "Matthew Brennan (cyclist)"), which the plain-name query misses entirely.
    # Plain-name queries can also land on a disambiguation page (which mentions
    # "cyclist" and passes the filter) yielding an all-null entry; retry those too.
    missing = [
        full
        for full in names
        if full not in enriched or not any(enriched[full].values())
    ]
    for i in range(0, len(missing), batch_size):
        batch = missing[i : i + batch_size]
        params = {
            "action": "query",
            "titles": "|".join(f"{full} (cyclist)" for full in batch),
            "prop": "pageimages|revisions",
            "pithumbsize": 240,
            "rvprop": "content",
            "rvslots": "main",
            "rvsection": 0,
            "redirects": 1,
            "format": "json",
            "formatversion": 2,
        }
        try:
            data = _http_get_json(f"{WIKIPEDIA_API}?{urllib.parse.urlencode(params)}", timeout=25)
        except Exception:
            continue
        query = data.get("query") or {}
        alias_to_canonical = {}
        for norm in query.get("normalized") or []:
            alias_to_canonical[norm["from"]] = norm["to"]
        for redir in query.get("redirects") or []:
            alias_to_canonical[redir["from"]] = redir["to"]
        pages_by_title = {}
        for page in query.get("pages") or []:
            if page.get("missing"):
                continue
            revs = page.get("revisions") or []
            wikitext = (revs[0].get("slots", {}).get("main", {}) or {}).get("content", "") if revs else ""
            if wikitext and not any(
                kw in wikitext.lower()
                for kw in ("cyclist", "cycling", "worldtour", "proteam", "uci", "pro cycling", "bicycle")
            ):
                continue
            w = _parse_infobox_metric(wikitext, "weight", "kg")
            h = _parse_infobox_metric(wikitext, "height", "cm")
            pages_by_title[page["title"]] = {
                "photoUrl": (page.get("thumbnail") or {}).get("source"),
                "weightKg": round(w, 1) if w is not None and 45 <= w <= 105 else None,
                "heightCm": int(round(h)) if h is not None and 150 <= h <= 210 else None,
                "riderType": _parse_wiki_rider_type(wikitext),
            }
        for full in batch:
            t = alias_to_canonical.get(f"{full} (cyclist)", f"{full} (cyclist)")
            t = alias_to_canonical.get(t, t)
            if t in pages_by_title:
                enriched[full] = pages_by_title[t]
        time.sleep(0.15)


    # Fourth pass: name-format variants (dropped middle names, hyphenated
    # surnames, capitalized particles, Mc/O' casing, surname-first) plus a
    # Wikipedia search fallback for accented titles (e.g. "Ivan Romeo" ->
    # "Iván Romeo"). Search hits are accepted only when the accent-folded
    # title tokens are a subset of the rider's name tokens (or vice versa)
    # and the page carries a cyclist infobox, to avoid wrong-person matches.
    def _fold_tokens(text: str) -> set[str]:
        folded = unicodedata.normalize("NFKD", text)
        folded = "".join(c for c in folded if not unicodedata.combining(c))
        return set(re.findall(r"[a-z]+", folded.lower()))

    def _name_variants(full: str) -> list[str]:
        parts = full.split()
        out = [full]
        if len(parts) >= 3:
            out += [
                f"{parts[0]} {parts[-1]}",
                f"{parts[0]} {parts[1]}",
                " ".join(parts[:-1]),
                f"{parts[0]} {'-'.join(parts[1:])}",
            ]
        if len(parts) == 2:
            out += [f"{full} (cyclist)", f"{parts[1]} {parts[0]}"]
        out.append(re.sub(r"\b(van|de|der|den)\b", lambda m: m.group(1).capitalize(), full))
        out.append(re.sub(r"\b(Mc|Mac)([a-z])", lambda m: m.group(1) + m.group(2).upper(), full))
        out.append(re.sub(r"O[\u2019']([a-z])", lambda m: "O'" + m.group(1).upper(), full))
        return list(dict.fromkeys(out))

    def _fetch_cyclist_pages(titles: list[str]) -> dict[str, dict[str, Any]]:
        """Batch-fetch pages by title; keep only cyclist-infobox pages."""
        pages: dict[str, dict[str, Any]] = {}
        alias: dict[str, str] = {}
        for i in range(0, len(titles), batch_size):
            batch = titles[i : i + batch_size]
            params = {
                "action": "query",
                "titles": "|".join(batch),
                "prop": "pageimages|revisions",
                "pithumbsize": 240,
                "rvprop": "content",
                "rvslots": "main",
                "rvsection": 0,
                "redirects": 1,
                "format": "json",
                "formatversion": 2,
            }
            try:
                data = _http_get_json(f"{WIKIPEDIA_API}?{urllib.parse.urlencode(params)}", timeout=25)
            except Exception:
                continue
            query = data.get("query") or {}
            for norm in query.get("normalized") or []:
                alias[norm["from"]] = norm["to"]
            for redir in query.get("redirects") or []:
                alias[redir["from"]] = redir["to"]
            for page in query.get("pages") or []:
                if page.get("missing"):
                    continue
                revs = page.get("revisions") or []
                wikitext = (revs[0].get("slots", {}).get("main", {}) or {}).get("content", "") if revs else ""
                if "Infobox cyclist" not in wikitext:
                    continue
                w = _parse_infobox_metric(wikitext, "weight", "kg")
                h = _parse_infobox_metric(wikitext, "height", "cm")
                pages[page["title"]] = {
                    "photoUrl": (page.get("thumbnail") or {}).get("source"),
                    "weightKg": round(w, 1) if w is not None and 45 <= w <= 105 else None,
                    "heightCm": int(round(h)) if h is not None and 150 <= h <= 210 else None,
                    "riderType": _parse_wiki_rider_type(wikitext),
                }
            time.sleep(0.15)
        # Resolve requested titles through normalization/redirects.
        resolved: dict[str, dict[str, Any]] = {}
        for title in titles:
            t = alias.get(title, title)
            t = alias.get(t, t)
            if t in pages:
                resolved[title] = pages[t]
        return resolved

    still_missing = [
        full for full in names if full not in enriched or not any(enriched[full].values())
    ]
    variant_to_full: dict[str, list[str]] = {}
    for full in still_missing:
        for variant in _name_variants(full):
            variant_to_full.setdefault(variant, []).append(full)
    for variant, entry in _fetch_cyclist_pages(list(variant_to_full)).items():
        for full in variant_to_full[variant]:
            if full not in enriched or not any(enriched[full].values()):
                enriched[full] = entry

    still_missing = [
        full for full in names if full not in enriched or not any(enriched[full].values())
    ]
    search_titles: dict[str, str] = {}
    for full in still_missing:
        params = {
            "action": "query",
            "list": "search",
            "srsearch": f"{full} cyclist",
            "srlimit": 5,
            "format": "json",
            "formatversion": 2,
        }
        try:
            data = _http_get_json(f"{WIKIPEDIA_API}?{urllib.parse.urlencode(params)}", timeout=25)
        except Exception:
            continue
        name_tokens = _fold_tokens(full)
        for hit in (data.get("query") or {}).get("search") or []:
            title = hit.get("title") or ""
            title_tokens = _fold_tokens(re.sub(r"\(.*\)", "", title))
            if len(title_tokens) >= 2 and (title_tokens <= name_tokens or name_tokens <= title_tokens):
                search_titles[title] = full
                break
        time.sleep(0.1)
    for title, entry in _fetch_cyclist_pages(list(search_titles)).items():
        full = search_titles[title]
        if full not in enriched or not any(enriched[full].values()):
            enriched[full] = entry

    return enriched


def _parse_wiki_rider_type(wikitext: str) -> str | None:
    """Extract human-curated rider type from Wikipedia cyclist infobox (`rider_type` / `role`)."""
    raw_chunks: list[str] = []
    for field in ("rider_type", "role"):
        m = re.search(rf"^\s*\|\s*{field}\s*=\s*([^\n]+)", wikitext, flags=re.IGNORECASE | re.MULTILINE)
        if m:
            raw_chunks.append(m.group(1).lower())
    blob = " ".join(raw_chunks)
    if not blob.strip():
        return None

    # Order prioritizes most specific discipline before generic all-rounder
    if "sprinter" in blob:
        return "Sprinter"
    if "time trial" in blob or "rouleur" in blob:
        if "grand tour" in blob or "general classification" in blob or "all-rounder" in blob:
            return "GC"
        return "Time Trialist"
    if "grand tour" in blob or "general classification" in blob or "stage race" in blob:
        return "GC"
    if "puncheur" in blob:
        return "Puncheur"
    if "climber" in blob or "climbing" in blob:
        return "Climber"
    if "classic" in blob or "cobble" in blob or "one-day" in blob:
        return "Classics"
    if "all-rounder" in blob or "all rounder" in blob:
        return "All-Rounder"
    return None


def compute_uci_breakdown_and_type(
    one_day_pts: float,
    stage_race_pts: float,
    wiki_rider_type: str | None,
    results: list[dict[str, Any]],
    weight_kg: float | None = None,
) -> tuple[str, dict[str, int]]:
    """Build 100% verifiable official UCI points breakdown + principled rider type.

    Rider type priority (principled from official 2026 UCI points + role):
      1. GC: Major Grand Tour / WT Stage Race GC scorer (e.g., Pogacar, Evenepoel,
         Vingegaard, Del Toro, Almeida, Ayuso, Gall, Onley, Roglic, Lipowitz).
      2. Sprinter: Confirmed sprinter (without Grand Tour GC contender totals).
      3. Time Trialist: Confirmed TT specialist / high Championships & ITT UCI share.
      4. Classics: Official UCI One-Day Ranking (#237) clearly exceeds Stage Race (#236).
      5. Climber: Confirmed climber or lightweight stage-race climber.
      6. All-Rounder: Balanced UCI points across stage & one-day races (or low-point domestiques).
    """
    stage_official = int(round(stage_race_pts))
    oneday_official = int(round(one_day_pts))

    grand_tours = 0
    grand_tour_gc_pts = 0
    wt_stage_gc_pts = 0
    wt_one_day = 0
    championships_tt = 0
    pro_and_other = 0

    for r in results:
        if r["season"] != 2026:
            continue
        pts = int(r["uciPoints"])
        cls = r["raceClass"].upper()
        stage_low = r["stageLabel"].lower()
        name_low = (r["raceName"] + " " + stage_low).lower()
        is_gc_result = "final" in stage_low or stage_low == "gc"

        if any(gt in name_low for gt in ("tour de france", "giro d'italia", "vuelta ciclista a españa", "vuelta a españa")):
            grand_tours += pts
            if is_gc_result:
                grand_tour_gc_pts += pts
        elif cls in ("CM", "CC", "CN", "WC", "JO") or "championship" in name_low or "time trial" in name_low or "itt" in name_low:
            championships_tt += pts
        elif cls == "1.UWT":
            wt_one_day += pts
        elif cls == "2.UWT":
            if is_gc_result:
                wt_stage_gc_pts += pts
        else:
            pro_and_other += pts

    total = stage_official + oneday_official
    stage_share = (stage_official / total) if total > 0 else 0.5
    oneday_share = (oneday_official / total) if total > 0 else 0.5

    # Principled classification grounded in official 2026 UCI points
    if (
        grand_tour_gc_pts >= 350
        or (grand_tour_gc_pts + wt_stage_gc_pts >= 600 and stage_official >= 1200)
        or (stage_official >= 2200 and stage_share >= 0.55 and wiki_rider_type != "Sprinter")
    ):
        rider_type = "GC"
    elif total >= 1500 and oneday_share >= 0.58 and wt_one_day >= 1200:
        rider_type = "Classics"
    elif wiki_rider_type == "Sprinter":
        rider_type = "Sprinter"
    elif wiki_rider_type == "Time Trialist" or (total >= 300 and championships_tt >= total * 0.35):
        rider_type = "Time Trialist"
    elif total >= 250 and oneday_share >= 0.58:
        rider_type = "Puncheur" if wiki_rider_type == "Puncheur" else "Classics"
    elif wiki_rider_type == "Climber" or (
        total >= 250 and stage_share >= 0.65 and weight_kg is not None and weight_kg <= 64.0
    ):
        rider_type = "Climber"
    elif total >= 250 and stage_share >= 0.68:
        rider_type = "GC"
    elif wiki_rider_type in ("Classics", "Puncheur"):
        rider_type = wiki_rider_type
    else:
        rider_type = "All-Rounder"

    return rider_type, {
        "stageRaces": stage_official,
        "oneDayRaces": oneday_official,
        "grandTours": grand_tours,
        "worldTourOneDay": wt_one_day,
        "championshipsAndTt": championships_tt,
        "proSeriesAndOther": pro_and_other,
    }


def build_verified_worldtour_catalog(
    target_season: int = 2027,
    results_top_n: int = 180,
) -> dict[str, Any]:
    """Fetch 100% real UCI WorldTour riders & verifiable UCI points from dataride.uci.ch + Wikipedia."""
    seasons = get_road_seasons()
    prev_season_yr = target_season - 1
    prev_season_id = seasons[prev_season_yr]
    curr_season_id = seasons.get(target_season, prev_season_id)

    prev_moments = get_ranking_moments(prev_season_id)
    curr_moments = get_ranking_moments(curr_season_id)

    prev_world_moment, prev_comp_date = prev_moments[RANKING_WORLD_INDIVIDUAL]
    curr_world_moment, curr_comp_date = curr_moments[RANKING_WORLD_INDIVIDUAL]
    one_day_moment, _ = prev_moments[RANKING_ONE_DAY]
    stage_race_moment, _ = prev_moments[RANKING_STAGE_RACE]

    logger.info(
        "UCI DataRide moments: %d World=%d (%s), %d World=%d (%s)",
        prev_season_yr,
        prev_world_moment,
        prev_comp_date,
        target_season,
        curr_world_moment,
        curr_comp_date,
    )

    # Pull official rankings in parallel
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        f_curr = pool.submit(fetch_all_ranked_riders, RANKING_WORLD_INDIVIDUAL, curr_season_id, curr_world_moment)
        f_prev = pool.submit(fetch_all_ranked_riders, RANKING_WORLD_INDIVIDUAL, prev_season_id, prev_world_moment)
        f_oneday = pool.submit(fetch_all_ranked_riders, RANKING_ONE_DAY, prev_season_id, one_day_moment)
        f_stage = pool.submit(fetch_all_ranked_riders, RANKING_STAGE_RACE, prev_season_id, stage_race_moment)

        curr_rows = f_curr.result()
        prev_rows = f_prev.result()
        oneday_rows = f_oneday.result()
        stage_rows = f_stage.result()

    prev_by_uci = {str(r["UciId"]): r for r in prev_rows if r.get("UciId")}
    oneday_by_uci = {str(r["UciId"]): float(r.get("Points") or 0) for r in oneday_rows if r.get("UciId")}
    stage_by_uci = {str(r["UciId"]): float(r.get("Points") or 0) for r in stage_rows if r.get("UciId")}

    # Keep strictly riders currently registered on the 18 UCI WorldTeams
    wt_rows = [
        r
        for r in curr_rows
        if str(r.get("TeamCode") or "").strip() in UCI_WORLDTEAM_CODES
    ]
    # Sort by final 2026 UCI World Ranking points descending (ties broken by current UCI rank)
    wt_rows.sort(
        key=lambda r: (
            -float((prev_by_uci.get(str(r["UciId"])) or r).get("Points") or 0),
            int(r.get("Rank") or 9999),
        )
    )
    logger.info("Found %d official UCI WorldTour riders across %d WorldTeams", len(wt_rows), len(UCI_WORLDTEAM_CODES))

    # Fetch real official race-by-race UCI results for the top N WorldTour riders
    results_by_obj_id: dict[int, list[dict[str, Any]]] = {}
    top_targets = wt_rows[:results_top_n]
    logger.info("Fetching official UCI race-by-race results for top %d WorldTour riders...", len(top_targets))

    failed_fetches = 0

    def _fetch_one(args: tuple[int, dict[str, Any]]) -> tuple[int, list[dict[str, Any]], bool]:
        pos, row = args
        obj_id = int(row["ObjectId"])
        had_error = False
        try:
            r2026 = fetch_rider_uci_results(obj_id, prev_season_id, prev_world_moment, take=35)
        except Exception as exc:
            logger.warning("Skipping 2026 results for %s (%s)", row.get("DisplayName"), exc)
            r2026 = []
            had_error = True

        r2027: list[dict[str, Any]] = []
        if dt.date.today().year >= target_season:
            try:
                r2027_all = fetch_rider_uci_results(obj_id, curr_season_id, curr_world_moment, take=35)
                r2027 = [x for x in r2027_all if x["season"] >= target_season]
            except Exception as exc:
                logger.warning("Skipping %d results for %s (%s)", target_season, row.get("DisplayName"), exc)
                had_error = True

        seen_keys = set()
        merged: list[dict[str, Any]] = []
        for item in r2027 + r2026:
            if item["externalKey"] not in seen_keys:
                seen_keys.add(item["externalKey"])
                merged.append(item)
        if pos % 30 == 0:
            logger.info("Fetched official UCI results for %d / %d riders", pos, len(top_targets))
        return obj_id, merged, had_error

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for obj_id, res_list, had_error in pool.map(_fetch_one, enumerate(top_targets, start=1)):
            results_by_obj_id[obj_id] = res_list
            if had_error:
                failed_fetches += 1

    if top_targets and failed_fetches > len(top_targets) * 0.5:
        raise RuntimeError(
            f"UCI DataRide results fetch failed for {failed_fetches}/{len(top_targets)} riders; aborting to avoid pushing incomplete data."
        )

    # Enrich portraits, heights, and weights via Wikipedia Action API
    formatted_names = [_format_uci_display_name(str(r["DisplayName"])) for r in wt_rows]
    logger.info("Enriching rider portraits, heights & weights via Wikipedia API...")
    wiki_data = enrich_from_wikipedia(formatted_names)
    logger.info("Matched %d / %d riders on Wikipedia", len(wiki_data), len(wt_rows))

    riders_out: list[dict[str, Any]] = []
    seen_slugs: set[str] = set()
    today_iso = dt.date.today().isoformat()

    for idx, row in enumerate(wt_rows, start=1):
        uci_id = str(row.get("UciId") or "")
        obj_id = int(row["ObjectId"])
        team_code = str(row["TeamCode"]).strip()
        full_name = _format_uci_display_name(str(row["DisplayName"]))
        base_slug = _slugify(full_name)
        slug = base_slug if base_slug not in seen_slugs else f"{base_slug}-{uci_id[-4:]}"
        seen_slugs.add(slug)

        prev_row = prev_by_uci.get(uci_id)
        prev_uci_points = int(round(float((prev_row or row).get("Points") or 0)))

        # Strictly real calendar-year 2027 UCI points (0 until real 2027 races occur!)
        rider_results = results_by_obj_id.get(obj_id, [])
        curr_2027_points = sum(r["uciPoints"] for r in rider_results if r["season"] >= target_season)

        wiki = wiki_data.get(full_name, {})
        weight_kg = wiki.get("weightKg")
        height_cm = wiki.get("heightCm")
        photo_url = wiki.get("photoUrl")

        one_day_pts = oneday_by_uci.get(uci_id, 0.0)
        stage_race_pts = stage_by_uci.get(uci_id, 0.0)
        rider_type, uci_breakdown = compute_uci_breakdown_and_type(
            one_day_pts, stage_race_pts, wiki.get("riderType"), rider_results, weight_kg
        )

        # Direct official UCI DataRide verification link for this rider
        uci_url = (
            f"{DATARIDE_BASE}/iframe/RiderRankingDetails/{obj_id}"
            f"?rankingId={RANKING_WORLD_INDIVIDUAL}&groupId=1&momentId={prev_world_moment}"
            f"&baseRankingTypeId=1&disciplineSeasonId={prev_season_id}&disciplineId={ROAD_DISCIPLINE_ID}"
            f"&categoryId={MEN_ELITE_CATEGORY_ID}&raceTypeId=0&countryId=0&teamId=0"
        )

        points_history = (
            [{"date": today_iso, "points": curr_2027_points}]
            if curr_2027_points > 0
            else []
        )

        riders_out.append(
            {
                "id": idx,
                "pcsSlug": slug,
                "uciId": uci_id,
                "uciObjectId": obj_id,
                "uciProfileUrl": uci_url,
                "fullName": full_name,
                "nationality": str(row.get("CountryIsoCode2") or "XX").upper()[:2],
                "teamName": UCI_WORLDTEAM_CODES[team_code],
                "teamCode": team_code,
                "teamDivision": "WT",
                "birthdate": _parse_dotnet_date(row.get("BirthDate")),
                "weightKg": weight_kg,
                "heightCm": height_cm,
                "photoUrl": photo_url,
                "riderType": rider_type,
                "uciBreakdown": uci_breakdown,
                "specialtyScores": {
                    "oneDay": min(100, int(round(oneday_by_uci.get(uci_id, 0.0) / 50))) if False else 0,
                    "gc": 0,
                    "tt": 0,
                    "sprint": 0,
                    "climber": 0,
                },
                "uciPointsCurrentSeason": curr_2027_points,
                "uciPointsPrevSeason": prev_uci_points,
                "uciRank": int(row.get("Rank") or idx),
                "results": rider_results,
                "upcomingRaces": [],
                "pointsHistory": points_history,
            }
        )

    return {
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "season": target_season,
        "dataSource": {
            "rankings": "Official UCI DataRide (dataride.uci.ch)",
            "prevSeasonRankingDate": prev_comp_date,
            "currentRankingDate": curr_comp_date,
            "biometricsAndPhotos": "Wikipedia / Wikimedia Commons API",
            "note": (
                f"{target_season} UCI points count only official UCI races held in {target_season} "
                f"(currently 0 until the {target_season} WorldTour begins in January)."
            ),
        },
        "worldTeams": UCI_WORLDTEAM_CODES,
        "riders": riders_out,
    }
