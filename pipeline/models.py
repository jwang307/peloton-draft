"""Normalized cycling domain models shared across all data providers."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Literal

RiderType = Literal[
    "GC",
    "Climber",
    "Sprinter",
    "Classics",
    "Time Trialist",
    "Puncheur",
    "All-Rounder",
]


@dataclass(slots=True)
class SpecialtyScores:
    oneDay: int = 0
    gc: int = 0
    tt: int = 0
    sprint: int = 0
    climber: int = 0

    def derive_rider_type(self) -> RiderType:
        """Derive a clean human-readable archetype from PCS-style specialty scores."""
        scores = {
            "Classics": self.oneDay,
            "GC": self.gc,
            "Time Trialist": self.tt,
            "Sprinter": self.sprint,
            "Climber": self.climber,
        }
        total = sum(scores.values())
        if total == 0:
            return "All-Rounder"

        ranked = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
        top_type, top_val = ranked[0]
        second_type, second_val = ranked[1]

        # Puncheur heuristic: strong in both one-day classics and climbing without pure GC dominance
        if (
            {top_type, second_type} == {"Classics", "Climber"}
            and second_val >= top_val * 0.65
            and self.gc < top_val * 0.85
        ):
            return "Puncheur"

        # If balanced across 3+ disciplines, classify as All-Rounder
        if top_val / total < 0.30:
            return "All-Rounder"

        return top_type  # type: ignore[return-value]


@dataclass(slots=True)
class RaceResultRecord:
    rider_pcs_slug: str
    season: int
    race_date: str  # YYYY-MM-DD
    race_name: str
    race_class: str  # e.g. 1.UWT, 2.UWT, 1.Pro, WC
    stage_label: str  # e.g. GC, Stage 14, One-day
    position: str  # e.g. "1", "2", "12"
    uci_points: int
    external_key: str


@dataclass(slots=True)
class UpcomingRaceRecord:
    rider_pcs_slug: str
    race_date: str  # YYYY-MM-DD
    race_name: str
    race_class: str
    confirmed: bool = False


@dataclass(slots=True)
class PointsSnapshotRecord:
    rider_pcs_slug: str
    season: int
    snapshot_date: str  # YYYY-MM-DD
    cumulative_uci_points: int


@dataclass(slots=True)
class RiderRecord:
    pcs_slug: str
    full_name: str
    nationality: str  # ISO 3166-1 alpha-2 uppercase
    team_name: str
    team_code: str
    team_division: Literal["WT", "PRT"] = "WT"
    firstcycling_id: int | None = None
    uci_id: str | None = None
    birthdate: str | None = None  # YYYY-MM-DD
    weight_kg: float | None = None
    height_cm: int | None = None
    photo_url: str | None = None
    rider_type: RiderType = "All-Rounder"
    specialty_scores: SpecialtyScores = field(default_factory=SpecialtyScores)
    uci_points_current_season: int = 0
    uci_points_prev_season: int = 0
    uci_rank: int | None = None
    active: bool = True

    def to_supabase_row(self) -> dict:
        row = asdict(self)
        row["specialty_scores"] = asdict(self.specialty_scores)
        return row
