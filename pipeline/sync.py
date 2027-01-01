"""Unified CLI for syncing official UCI DataRide WorldTour riders & 2027 UCI points.

Primary data source: Official UCI DataRide (dataride.uci.ch) + Wikipedia open API.
No Cloudflare issues, works directly inside GitHub Actions and locally.

Usage:
  # 1. Fetch live official UCI WorldTour riders + 2026 results + Wikipedia portraits/bios -> JSON
  python pipeline/sync.py --mode uci-sync --season 2027 --export-json web/public/data/riders-catalog.json

  # 2. Daily GitHub Actions sync -> push straight to Supabase AND update static JSON
  python pipeline/sync.py --mode uci-sync --season 2027 --push-supabase --export-json web/public/data/riders-catalog.json

  # 3. Push an existing catalog JSON file into a fresh Supabase project
  python pipeline/sync.py --mode import-json --input web/public/data/riders-catalog.json --push-supabase
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from pathlib import Path

from providers.uci_dataride import build_verified_worldtour_catalog

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("peloton.sync")


def get_supabase_client():
    from supabase import create_client

    url = os.environ.get("SUPABASE_URL") or os.environ.get("VITE_SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise RuntimeError(
            "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required when --push-supabase is set."
        )
    return create_client(url, key)


def push_payload_to_supabase(payload: dict) -> None:
    sb = get_supabase_client()
    riders_in = payload["riders"]

    # Match against existing riders in Supabase by uci_id / pcs_slug to preserve database IDs,
    # keep existing slugs stable, and avoid duplicate key constraint conflicts on uci_id.
    db_rows = sb.table("riders").select("id, pcs_slug, uci_id").execute().data or []
    uci_to_db = {str(row["uci_id"]): row for row in db_rows if row.get("uci_id")}
    slug_to_db = {row["pcs_slug"]: row for row in db_rows if row.get("pcs_slug")}

    rider_rows = []
    for r in riders_in:
        uci_id = str(r.get("uciId") or "")
        pcs_slug = r["pcsSlug"]
        existing = (uci_id and uci_to_db.get(uci_id)) or slug_to_db.get(pcs_slug)

        row = {
            "pcs_slug": existing["pcs_slug"] if existing else pcs_slug,
            "uci_id": uci_id or None,
            "full_name": r["fullName"],
            "nationality": r["nationality"],
            "team_name": r["teamName"],
            "team_code": r["teamCode"],
            "team_division": "WT",
            "birthdate": r.get("birthdate"),
            "weight_kg": r.get("weightKg"),
            "height_cm": r.get("heightCm"),
            "photo_url": r.get("photoUrl"),
            "rider_type": r["riderType"],
            "specialty_scores": r.get("uciBreakdown") or r["specialtyScores"],
            "uci_points_current_season": r["uciPointsCurrentSeason"],
            "uci_points_prev_season": r["uciPointsPrevSeason"],
            "uci_rank": r.get("uciRank"),
            "active": True,
        }
        if existing and "id" in existing:
            row["id"] = existing["id"]

        rider_rows.append(row)

    logger.info("Upserting %d official WorldTour riders into Supabase...", len(rider_rows))
    for i in range(0, len(rider_rows), 100):
        batch = rider_rows[i : i + 100]
        if all("id" in item for item in batch):
            sb.table("riders").upsert(batch, on_conflict="id").execute()
        else:
            sb.table("riders").upsert(batch, on_conflict="pcs_slug").execute()

    # Re-fetch id mappings to ensure result rows point to correct foreign key IDs
    fresh_db = sb.table("riders").select("id, pcs_slug, uci_id").execute().data or []
    slug_to_id = {row["pcs_slug"]: row["id"] for row in fresh_db}
    uci_to_id = {str(row["uci_id"]): row["id"] for row in fresh_db if row.get("uci_id")}

    result_rows = []
    upcoming_rows = []
    snapshot_rows = []
    season = int(payload.get("season", 2027))

    for r in riders_in:
        uci_str = str(r.get("uciId") or "")
        rid = (uci_str and uci_to_id.get(uci_str)) or slug_to_id.get(r["pcsSlug"])
        if not rid:
            continue
        for res in r.get("results", []):
            result_rows.append(
                {
                    "rider_id": rid,
                    "season": res["season"],
                    "race_date": res["raceDate"],
                    "race_name": res["raceName"],
                    "race_class": res["raceClass"],
                    "stage_label": res["stageLabel"],
                    "position": res["position"],
                    "uci_points": res["uciPoints"],
                    "external_key": res["externalKey"],
                }
            )
        for upc in r.get("upcomingRaces", []):
            upcoming_rows.append(
                {
                    "rider_id": rid,
                    "race_date": upc["raceDate"],
                    "race_name": upc["raceName"],
                    "race_class": upc["raceClass"],
                    "confirmed": bool(upc.get("confirmed", False)),
                }
            )
        for snap in r.get("pointsHistory", []):
            snapshot_rows.append(
                {
                    "rider_id": rid,
                    "season": season,
                    "snapshot_date": snap["date"],
                    "cumulative_uci_points": snap["points"],
                }
            )

    for i in range(0, len(result_rows), 200):
        sb.table("rider_results").upsert(
            result_rows[i : i + 200], on_conflict="rider_id,external_key"
        ).execute()
    for i in range(0, len(upcoming_rows), 200):
        sb.table("rider_upcoming_races").upsert(
            upcoming_rows[i : i + 200], on_conflict="rider_id,race_date,race_name"
        ).execute()
    for i in range(0, len(snapshot_rows), 300):
        sb.table("rider_points_history").upsert(
            snapshot_rows[i : i + 300], on_conflict="rider_id,season,snapshot_date"
        ).execute()

    logger.info(
        "Supabase sync complete: %d riders, %d results, %d upcoming, %d snapshots.",
        len(rider_rows),
        len(result_rows),
        len(upcoming_rows),
        len(snapshot_rows),
    )


def main() -> int:
    try:
        from dotenv import load_dotenv
        load_dotenv()
    except ImportError:
        pass

    parser = argparse.ArgumentParser(description="Peloton Draft Official UCI WorldTour ETL")
    parser.add_argument(
        "--mode",
        choices=["uci-sync", "import-json"],
        default="uci-sync",
        help="uci-sync = fetch live official UCI DataRide + Wikipedia; import-json = push local JSON",
    )
    parser.add_argument("--season", type=int, default=2027)
    parser.add_argument("--results-top-n", type=int, default=180)
    parser.add_argument("--input", type=Path, default=Path("web/public/data/riders-catalog.json"))
    parser.add_argument("--export-json", type=Path, default=None)
    parser.add_argument("--push-supabase", action="store_true")
    args = parser.parse_args()

    if args.mode == "uci-sync":
        payload = build_verified_worldtour_catalog(
            target_season=args.season,
            results_top_n=args.results_top_n,
        )
        if args.export_json:
            args.export_json.parent.mkdir(parents=True, exist_ok=True)
            args.export_json.write_text(
                json.dumps(payload, indent=2, ensure_ascii=False),
                encoding="utf-8",
            )
            logger.info("Wrote verified catalog (%d riders) to %s", len(payload["riders"]), args.export_json)
        if args.push_supabase:
            push_payload_to_supabase(payload)
    elif args.mode == "import-json":
        payload = json.loads(args.input.read_text(encoding="utf-8"))
        if args.push_supabase:
            push_payload_to_supabase(payload)
        else:
            logger.info("Validated %d riders from %s", len(payload["riders"]), args.input)

    return 0


if __name__ == "__main__":
    sys.exit(main())
