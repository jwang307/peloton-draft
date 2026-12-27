# Peloton Draft — 2027 UCI WorldTour Fantasy Cycling

Free fantasy road cycling draft and 2027 UCI points tracker built for GitHub Pages + Supabase.

## Data Sources
- **Rankings, WorldTour rosters & race-by-race UCI points**: Official [UCI DataRide](https://dataride.uci.ch/iframe/Rankings/10) (`dataride.uci.ch`, Men Elite Road).
  - `2026 UCI` column: Final 2026 UCI World Ranking points (`SeasonId=464`, computation date `2026-10-17`).
  - `2027 UCI` column: Cumulative official UCI points earned in races held in calendar year 2027 (`0` until the 2027 season starts in January 2027).
  - Every rider drawer links directly to their official UCI DataRide page and ProCyclingStats profile for verification.
- **Rider portraits, weights & heights**: Open [Wikipedia API](https://en.wikipedia.org/w/api.php) / Wikimedia Commons thumbnails.
- **Upcoming 2027 startlists**: Populated when confirmed startlists are published (optional local PCS sync via `pipeline/providers/pcs.py`).

## Local Preview

```bash
cd web
npm install
npm run dev
```

## Refresh Live Official UCI Data

```bash
python3 pipeline/sync.py \
  --mode uci-sync \
  --season 2027 \
  --results-top-n 120 \
  --export-json web/public/data/riders-catalog.json
```

## Free Deployment (GitHub Pages + Supabase)

1. Create a free Supabase project and run the 3 SQL migrations in `supabase/migrations/`.
2. Push this repository to GitHub and enable **Settings → Pages → GitHub Actions**.
3. Add repository secrets under **Settings → Secrets and variables → Actions**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (used only by `.github/workflows/sync-cycling-data.yml`)
4. Run the daily workflow (`.github/workflows/sync-cycling-data.yml`) once manually to seed Supabase with all official UCI WorldTour riders.
