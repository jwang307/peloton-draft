"""Polite FirstCycling fallback provider for UCI season rankings and rider race results."""

from __future__ import annotations

import logging
import random
import re
import time

import requests
from bs4 import BeautifulSoup

from models import RaceResultRecord

logger = logging.getLogger(__name__)

FC_BASE_URL = "https://firstcycling.com/"
HEADERS = {
    "User-Agent": "PelotonDraftFantasySync/1.0 (polite-cycling-etl)",
    "Accept-Language": "en-US,en;q=0.9",
}


class FirstCyclingProvider:
    """Fallback parser targeting FirstCycling UCI season tables & rider results."""

    def __init__(self, min_delay: float = 2.5, max_delay: float = 4.0) -> None:
        self.min_delay = min_delay
        self.max_delay = max_delay
        self.session = requests.Session()
        self.session.headers.update(HEADERS)

    def _get(self, path: str) -> str:
        time.sleep(random.uniform(self.min_delay, self.max_delay))
        resp = self.session.get(FC_BASE_URL + path.lstrip("/"), timeout=25)
        resp.raise_for_status()
        return resp.text

    def fetch_uci_season_ranking(
        self, season: int, max_pages: int = 8
    ) -> dict[int, tuple[str, int, int]]:
        """Fetch FirstCycling UCI season ranking pages.

        Returns mapping `firstcycling_id -> (rider_name, rank, uci_season_points)`.
        """
        results: dict[int, tuple[str, int, int]] = {}
        for page in range(1, max_pages + 1):
            html = self._get(f"ranking.php?h=1&rank=1&y={season}&page={page}")
            soup = BeautifulSoup(html, "lxml")
            table = soup.select_one("table.tablesorter")
            if not table:
                break
            rows = table.select("tbody tr")
            if not rows:
                break
            for row in rows:
                link = row.select_one("a[href*='rider.php?r=']")
                if not link:
                    continue
                m = re.search(r"r=(\d+)", str(link.get("href", "")))
                if not m:
                    continue
                fc_id = int(m.group(1))
                cells = [td.get_text(" ", strip=True) for td in row.select("td")]
                if len(cells) < 5:
                    continue
                try:
                    rank = int(cells[0])
                    pts = int(cells[-1].replace(",", "").replace(".", ""))
                except ValueError:
                    continue
                results[fc_id] = (link.get_text(" ", strip=True), rank, pts)
        logger.info("Fetched %d FirstCycling ranking rows for %d", len(results), season)
        return results

    def fetch_rider_year_results(
        self, fc_id: int, pcs_slug: str, season: int
    ) -> list[RaceResultRecord]:
        """Parse UCI point-earning results for a single rider on FirstCycling."""
        html = self._get(f"rider.php?r={fc_id}&y={season}")
        soup = BeautifulSoup(html, "lxml")
        out: list[RaceResultRecord] = []

        for row in soup.select("table.sortTabell tbody tr"):
            cells = [td.get_text(" ", strip=True) for td in row.select("td")]
            if len(cells) < 6:
                continue
            date_str, pos, race_name, race_class, uci_raw = (
                cells[0],
                cells[1],
                cells[2],
                cells[3],
                cells[-1],
            )
            try:
                uci_pts = int(uci_raw) if uci_raw.isdigit() else 0
            except ValueError:
                uci_pts = 0
            if uci_pts <= 0:
                continue
            ext_key = f"fc:{season}:{date_str}:{race_name[:40]}:{pos}"
            out.append(
                RaceResultRecord(
                    rider_pcs_slug=pcs_slug,
                    season=season,
                    race_date=date_str,
                    race_name=race_name,
                    race_class=race_class or "UWT",
                    stage_label="Race",
                    position=pos,
                    uci_points=uci_pts,
                    external_key=ext_key,
                )
            )
        return out
