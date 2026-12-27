"""Open CC0 Wikidata SPARQL enrichment for canonical cycling IDs and Wikimedia portraits."""

from __future__ import annotations

import logging
from dataclasses import dataclass

import requests

logger = logging.getLogger(__name__)

WIKIDATA_SPARQL_URL = "https://query.wikidata.org/sparql"

SPARQL_WORLDTOUR_RIDERS = """
SELECT ?pcsId ?uciId ?fcId ?image ?birthdate WHERE {
  ?rider wdt:P31 wd:Q5;
         wdt:P106 wd:Q938108;
         wdt:P1664 ?pcsId.
  OPTIONAL { ?rider wdt:P11020 ?uciId. }
  OPTIONAL { ?rider wdt:P10902 ?fcId. }
  OPTIONAL { ?rider wdt:P18 ?image. }
  OPTIONAL { ?rider wdt:P569 ?birthdate. }
  ?rider p:P54 ?membership.
  ?membership ps:P54 ?team.
  ?team wdt:P31 wd:Q6154783.
  FILTER NOT EXISTS { ?membership pq:P582 ?ended. FILTER(YEAR(?ended) < 2026) }
}
LIMIT 1200
"""


@dataclass(slots=True)
class WikidataEnrichment:
    pcs_slug: str
    uci_id: str | None
    firstcycling_id: int | None
    commons_image_url: str | None
    birthdate: str | None


def fetch_wikidata_enrichment() -> dict[str, WikidataEnrichment]:
    """Query Wikidata SPARQL (free, open, no API key) to enrich PCS slugs with IDs & portraits."""
    resp = requests.get(
        WIKIDATA_SPARQL_URL,
        params={"query": SPARQL_WORLDTOUR_RIDERS, "format": "json"},
        headers={
            "Accept": "application/sparql-results+json",
            "User-Agent": "PelotonDraftFantasySync/1.0 (https://github.com/peloton-draft)",
        },
        timeout=30,
    )
    resp.raise_for_status()
    bindings = resp.json().get("results", {}).get("bindings", [])

    enriched: dict[str, WikidataEnrichment] = {}
    for row in bindings:
        pcs_slug = row.get("pcsId", {}).get("value")
        if not pcs_slug:
            continue
        fc_raw = row.get("fcId", {}).get("value")
        fc_id = int(fc_raw) if fc_raw and fc_raw.isdigit() else None
        bday_raw = row.get("birthdate", {}).get("value")
        bday = bday_raw[:10] if bday_raw and len(bday_raw) >= 10 else None
        enriched[pcs_slug] = WikidataEnrichment(
            pcs_slug=pcs_slug,
            uci_id=row.get("uciId", {}).get("value"),
            firstcycling_id=fc_id,
            commons_image_url=row.get("image", {}).get("value"),
            birthdate=bday,
        )

    logger.info("Enriched %d WorldTour riders via Wikidata SPARQL", len(enriched))
    return enriched
