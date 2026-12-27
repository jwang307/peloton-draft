"""Polite ProCyclingStats (PCS) data provider adapter.

Uses the community `procyclingstats` parser with strict rate limiting and clean
error reporting when Cloudflare challenges datacenter IPs (so callers can fall
back to FirstCycling or local CLI execution).
"""

from __future__ import annotations

import logging
import random
import time
from typing import Iterable

import requests
from bs4 import BeautifulSoup

from models import (
    RaceResultRecord,
    RiderRecord,
    SpecialtyScores,
    UpcomingRaceRecord,
)

logger = logging.getLogger(__name__)

PCS_BASE_URL = "https://www.procyclingstats.com/"
DEFAULT_HEADERS = {
    "User-Agent": (
        "PelotonDraftFantasySync/1.0 (+https://github.com/peloton-draft; polite-etl)"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}


class CloudflareBlockedError(RuntimeError):
    """Raised when PCS returns an anti-bot challenge instead of page HTML."""


class PCSProvider:
    """Rate-limited ProCyclingStats parser for WorldTour rosters, bios, results, and UCI rankings."""

    def __init__(self, min_delay: float = 2.0, max_delay: float = 3.8) -> None:
        self.min_delay = min_delay
        self.max_delay = max_delay
        self.session = requests.Session()
        self.session.headers.update(DEFAULT_HEADERS)

    def _sleep(self) -> None:
        time.sleep(random.uniform(self.min_delay, self.max_delay))

    def fetch_html(self, relative_path: str) -> str:
        url = PCS_BASE_URL + relative_path.lstrip("/")
        self._sleep()
        resp = self.session.get(url, timeout=25)
        if resp.status_code in (403, 429, 503) or "Just a moment..." in resp.text:
            raise CloudflareBlockedError(
                f"PCS blocked request to {url} (HTTP {resp.status_code}). "
                "Run locally with `python pipeline/sync.py` or switch to `--provider firstcycling`."
            )
        resp.raise_for_status()
        return resp.text

    def fetch_worldtour_team_urls(self, season: int) -> list[tuple[str, str, str]]:
        """Return list of (team_relative_url, team_name, team_code) for all 18 UCI WorldTeams."""
        html = self.fetch_html(f"teams.php?year={season}&filter=Filter")
        soup = BeautifulSoup(html, "lxml")
        teams: list[tuple[str, str, str]] = []

        # PCS groups WorldTeams under the first major heading on teams.php
        for heading in soup.select("h3, h4"):
            if "WorldTeams" in heading.get_text(" ", strip=True):
                ul = heading.find_next("ul")
                if not ul:
                    continue
                for link in ul.select("li a[href^='team/']"):
                    href = str(link.get("href", "")).strip()
                    name = link.get_text(" ", strip=True)
                    code = name[:3].upper()
                    if href and name:
                        teams.append((href, name, code))
                break

        logger.info("Discovered %d WorldTour teams for %d on PCS", len(teams), season)
        return teams

    def fetch_team_rider_slugs(self, team_url: str) -> list[str]:
        """Return all rider slugs (e.g. 'tadej-pogacar') on a WorldTour team roster page."""
        html = self.fetch_html(team_url)
        soup = BeautifulSoup(html, "lxml")
        slugs: list[str] = []
        seen: set[str] = set()

        for a in soup.select("a[href^='rider/']"):
            href = str(a.get("href", "")).strip()
            parts = href.split("/")
            if len(parts) >= 2 and parts[0] == "rider":
                slug = parts[1]
                if slug and slug not in seen:
                    seen.add(slug)
                    slugs.append(slug)
        return slugs

    def fetch_rider_profile(
        self,
        pcs_slug: str,
        team_name: str,
        team_code: str,
    ) -> tuple[RiderRecord, list[UpcomingRaceRecord]]:
        """Parse bio, portrait, weight, specialty scores, and upcoming schedule for a rider."""
        from procyclingstats import Rider  # Lazy import so module stays testable without package

        html = self.fetch_html(f"rider/{pcs_slug}")
        pcs_rider = Rider(f"rider/{pcs_slug}", html=html, update_html=False)
        parsed = pcs_rider.parse()

        raw_spec = parsed.get("points_per_speciality") or {}
        specialties = SpecialtyScores(
            oneDay=int(raw_spec.get("one_day_races") or 0),
            gc=int(raw_spec.get("gc") or 0),
            tt=int(raw_spec.get("time_trial") or 0),
            sprint=int(raw_spec.get("sprint") or 0),
            climber=int(raw_spec.get("climber") or 0),
        )

        image_rel = parsed.get("image_url")
        photo_url = (
            (PCS_BASE_URL + image_rel.lstrip("/"))
            if image_rel and not str(image_rel).startswith("http")
            else image_rel
        )

        record = RiderRecord(
            pcs_slug=pcs_slug,
            full_name=str(parsed.get("name") or pcs_slug.replace("-", " ").title()),
            nationality=str(parsed.get("nationality") or "XX").upper()[:2],
            team_name=team_name,
            team_code=team_code,
            team_division="WT",
            birthdate=parsed.get("birthdate"),
            weight_kg=float(parsed["weight"]) if parsed.get("weight") else None,
            height_cm=int(round(float(parsed["height"]) * 100)) if parsed.get("height") else None,
            photo_url=photo_url,
            rider_type=specialties.derive_rider_type(),
            specialty_scores=specialties,
        )

        upcoming = self._parse_upcoming_races(pcs_slug, html)
        return record, upcoming

    def _parse_upcoming_races(self, pcs_slug: str, html: str) -> list[UpcomingRaceRecord]:
        """Extract upcoming race participations listed on a rider's PCS profile."""
        soup = BeautifulSoup(html, "lxml")
        records: list[UpcomingRaceRecord] = []

        for box in soup.select("div.rdr-upcoming, ul.list"):
            heading = box.find_previous(["h3", "h4"])
            if not heading or "upcoming" not in heading.get_text(" ", strip=True).lower():
                continue
            for li in box.select("li"):
                text_parts = [t.strip() for t in li.stripped_strings]
                if len(text_parts) >= 2:
                    race_date = text_parts[0]
                    race_name = text_parts[1]
                    race_class = text_parts[2] if len(text_parts) > 2 else "UWT"
                    records.append(
                        UpcomingRaceRecord(
                            rider_pcs_slug=pcs_slug,
                            race_date=race_date,
                            race_name=race_name,
                            race_class=race_class,
                            confirmed=True,
                        )
                    )
            break
        return records

    def fetch_rider_season_results(
        self, pcs_slug: str, season: int
    ) -> list[RaceResultRecord]:
        """Parse all UCI-point-scoring results for a rider in a given calendar season."""
        html = self.fetch_html(f"rider/{pcs_slug}/{season}")
        soup = BeautifulSoup(html, "lxml")
        results: list[RaceResultRecord] = []

        table = soup.select_one("table.rdrResults")
        if not table:
            return results

        for row in table.select("tbody tr"):
            cols = [td.get_text(" ", strip=True) for td in row.select("td")]
            if len(cols) < 7:
                continue
            raw_date, pos, race_name = cols[0], cols[1], cols[4]
            uci_raw = cols[6] if len(cols) > 6 else "0"
            try:
                uci_pts = int(float(uci_raw)) if uci_raw.replace(".", "", 1).isdigit() else 0
            except ValueError:
                uci_pts = 0

            # Keep podiums, top-10s, or any UCI-point-scoring result
            if uci_pts == 0 and pos not in {"1", "2", "3", "4", "5"}:
                continue

            iso_date = f"{season}-{raw_date.replace('.', '-')}" if "." in raw_date else f"{season}-01-01"
            ext_key = f"{season}:{iso_date}:{race_name[:40]}:{pos}"
            results.append(
                RaceResultRecord(
                    rider_pcs_slug=pcs_slug,
                    season=season,
                    race_date=iso_date,
                    race_name=race_name,
                    race_class="UWT",
                    stage_label="Stage" if "stage" in race_name.lower() else "Race",
                    position=pos,
                    uci_points=uci_pts,
                    external_key=ext_key,
                )
            )
        return results

    def fetch_uci_season_ranking(
        self, season: int, max_pages: int = 8
    ) -> dict[str, tuple[int, int]]:
        """Fast daily sync: fetch paginated UCI season individual rankings.

        Returns mapping of `pcs_slug -> (uci_rank, uci_season_points)` in ~8 requests
        instead of hitting 540 individual rider profiles every day.
        """
        rankings: dict[str, tuple[int, int]] = {}
        for page in range(max_pages):
            offset = page * 100
            html = self.fetch_html(
                f"rankings.php?date={season}-12-31&nation=&age=&zage=&page=smallerorequal"
                f"&team=&offset={offset}&teamlevel=&filter=Filter&p=me&s=uci-individual"
            )
            soup = BeautifulSoup(html, "lxml")
            rows = soup.select("table.basic tbody tr")
            if not rows:
                break
            for row in rows:
                link = row.select_one("a[href^='rider/']")
                if not link:
                    continue
                slug = str(link.get("href", "")).split("/")[1]
                cells = [td.get_text(" ", strip=True) for td in row.select("td")]
                if len(cells) < 5:
                    continue
                try:
                    rank = int(cells[0])
                    pts = int(float(cells[-1]))
                except ValueError:
                    continue
                rankings[slug] = (rank, pts)
        return rankings


def iter_unique(items: Iterable[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for x in items:
        if x not in seen:
            seen.add(x)
            out.append(x)
    return out
