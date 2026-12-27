import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Crown,
  ExternalLink,
  Grid3X3,
  HeartPulse,
  Settings,
  Trophy,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { backend } from '../lib/api';
import { useApp } from '../contexts/AppContext';
import { LeagueSettingsModal } from '../components/LeagueSettingsModal';
import {
  CHART_PALETTE,
  formatPoints,
  getCountryFlag,
  getTeamColor,
} from '../lib/riderUtils';
import {
  RIDER_TYPES,
  type LeagueSnapshot,
  type LeagueTeam,
  type Rider,
  type RiderInjuryStatus,
  type RiderType,
} from '../types/domain';

interface RankedTeamRow {
  readonly team: LeagueTeam;
  readonly roster: Rider[];
  readonly points2027: number;
  readonly points2026: number;
  readonly topScorer: Rider | null;
  readonly color: string;
}

interface ScoringFeedEntry {
  readonly id: string;
  readonly date: string;
  readonly raceName: string;
  readonly raceClass: string;
  readonly rider: Rider;
  readonly fantasyTeam: LeagueTeam;
  readonly teamColor: string;
  readonly headlinePosition: string;
  readonly totalPoints: number;
}

const ARCHETYPE_COLORS: Readonly<Record<RiderType, string>> = {
  GC: '#D97706',
  Climber: '#E11D48',
  Sprinter: '#059669',
  Classics: '#0284C7',
  'Time Trialist': '#4F46E5',
  Puncheur: '#EA580C',
  'All-Rounder': '#78716C',
};

export function LeagueStandingsPage() {
  const { leagueId } = useParams<{ leagueId: string }>();
  const { user, ridersById, openRiderDrawer } = useApp();
  const navigate = useNavigate();

  const [snapshot, setSnapshot] = useState<LeagueSnapshot | null>(null);
  const [injuries, setInjuries] = useState<RiderInjuryStatus[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hiddenTeamIds, setHiddenTeamIds] = useState<Set<string>>(new Set());
  const [metric, setMetric] = useState<'2027' | '2026'>('2027');
  const [feedFilter, setFeedFilter] = useState<'all' | 'mine'>('all');

  const refresh = useCallback(async () => {
    if (!leagueId) return;
    try {
      const [snap, statusList] = await Promise.all([
        backend.getLeagueSnapshot(leagueId),
        backend.getRiderInjuryStatuses(),
      ]);
      setSnapshot(snap);
      setInjuries(statusList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load standings');
    } finally {
      setLoading(false);
    }
  }, [leagueId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const rankedTeams: RankedTeamRow[] = useMemo(() => {
    if (!snapshot) return [];
    const rows = snapshot.teams.map((team, idx) => {
      const roster = snapshot.picks
        .filter((p) => p.teamId === team.id)
        .map((p) => ridersById.get(p.riderId))
        .filter((r): r is Rider => Boolean(r));

      const points2027 = roster.reduce((sum, r) => sum + r.uciPointsCurrentSeason, 0);
      const points2026 = roster.reduce((sum, r) => sum + r.uciPointsPrevSeason, 0);

      const sortedRoster = [...roster].sort((a, b) =>
        metric === '2027'
          ? b.uciPointsCurrentSeason - a.uciPointsCurrentSeason
          : b.uciPointsPrevSeason - a.uciPointsPrevSeason,
      );

      return {
        team,
        roster: sortedRoster,
        points2027,
        points2026,
        topScorer: sortedRoster[0] ?? null,
        color: CHART_PALETTE[idx % CHART_PALETTE.length] ?? '#141413',
      };
    });

    return rows.sort((a, b) =>
      metric === '2027' ? b.points2027 - a.points2027 : b.points2026 - a.points2026,
    );
  }, [snapshot, ridersById, metric]);

  const teamByRiderId = useMemo(() => {
    const map = new Map<number, { team: LeagueTeam; color: string }>();
    for (const row of rankedTeams) {
      for (const r of row.roster) {
        map.set(r.id, { team: row.team, color: row.color });
      }
    }
    return map;
  }, [rankedTeams]);

  // Roll up scoring feed strictly 1 row per (rider, raceEvent) for the selected season
  const scoringFeed: ScoringFeedEntry[] = useMemo(() => {
    const targetSeason = metric === '2027' ? 2027 : 2026;
    const entries: ScoringFeedEntry[] = [];

    for (const row of rankedTeams) {
      for (const rider of row.roster) {
        const byEvent = new Map<
          string,
          { date: string; raceName: string; raceClass: string; pts: number; pos: string; topPts: number }
        >();
        for (const res of rider.results) {
          if (res.season !== targetSeason || res.uciPoints <= 0) continue;
          const prev = byEvent.get(res.raceName);
          if (!prev) {
            byEvent.set(res.raceName, {
              date: res.raceDate,
              raceName: res.raceName,
              raceClass: res.raceClass,
              pts: res.uciPoints,
              pos: res.position,
              topPts: res.uciPoints,
            });
          } else {
            prev.pts += res.uciPoints;
            if (res.raceDate > prev.date) prev.date = res.raceDate;
            if (res.uciPoints > prev.topPts) {
              prev.pos = res.position;
              prev.topPts = res.uciPoints;
            }
          }
        }
        for (const ev of byEvent.values()) {
          entries.push({
            id: `${rider.id}:${ev.raceName}:${targetSeason}`,
            date: ev.date,
            raceName: ev.raceName,
            raceClass: ev.raceClass,
            rider,
            fantasyTeam: row.team,
            teamColor: row.color,
            headlinePosition: ev.pos,
            totalPoints: ev.pts,
          });
        }
      }
    }

    return entries.sort(
      (a, b) => b.date.localeCompare(a.date) || b.totalPoints - a.totalPoints,
    );
  }, [rankedTeams, metric]);

  const filteredFeed = useMemo(() => {
    const list =
      feedFilter === 'mine'
        ? scoringFeed.filter((e) => e.fantasyTeam.userId === user?.id)
        : scoringFeed;
    return list.slice(0, 25);
  }, [scoringFeed, feedFilter, user?.id]);

  // Cumulative UCI Points Over Time (uses real snapshots in 2027, or real 2026 race-date curves in 2026 Baseline)
  const chartData = useMemo(() => {
    if (rankedTeams.length === 0) return [];

    if (metric === '2027') {
      const dateSet = new Set<string>();
      for (const row of rankedTeams) {
        for (const r of row.roster) {
          for (const pt of r.pointsHistory) dateSet.add(pt.date);
        }
      }
      const sortedDates = Array.from(dateSet).sort();
      return sortedDates.map((date) => {
        const entry: Record<string, string | number> = {
          date,
          label: new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            timeZone: 'UTC',
          }),
        };
        for (const row of rankedTeams) {
          let sum = 0;
          for (const r of row.roster) {
            let riderVal = 0;
            for (const h of r.pointsHistory) {
              if (h.date <= date) riderVal = h.points;
              else break;
            }
            sum += riderVal;
          }
          entry[row.team.id] = sum;
        }
        return entry;
      });
    }

    // 2026 Baseline: build real monthly cumulative progression from official 2026 UCI race results
    const months = [
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
      '2026-06-30',
      '2026-07-31',
      '2026-08-31',
      '2026-09-30',
      '2026-10-31',
    ];
    return months.map((cutoff) => {
      const entry: Record<string, string | number> = {
        date: cutoff,
        label: new Date(`${cutoff}T00:00:00Z`).toLocaleDateString('en-US', {
          month: 'short',
          timeZone: 'UTC',
        }),
      };
      for (const row of rankedTeams) {
        let sum = 0;
        for (const r of row.roster) {
          for (const res of r.results) {
            if (res.season === 2026 && res.raceDate <= cutoff) {
              sum += res.uciPoints;
            }
          }
        }
        entry[row.team.id] = sum;
      }
      return entry;
    });
  }, [rankedTeams, metric]);

  // Stacked points by rider archetype per fantasy team
  const archetypeChartData = useMemo(() => {
    return rankedTeams.map((row) => {
      const item: Record<string, string | number> = {
        teamName: row.team.teamName,
      };
      for (const type of RIDER_TYPES) item[type] = 0;
      for (const r of row.roster) {
        const pts = metric === '2027' ? r.uciPointsCurrentSeason : r.uciPointsPrevSeason;
        item[r.riderType] = Number(item[r.riderType] ?? 0) + pts;
      }
      return item;
    });
  }, [rankedTeams, metric]);

  const leagueInjuries = useMemo(() => {
    return injuries
      .map((inj) => {
        const rider = ridersById.get(inj.riderId);
        const owner = teamByRiderId.get(inj.riderId);
        if (!rider || !owner) return null;
        return { ...inj, rider, owner };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [injuries, ridersById, teamByRiderId]);

  function toggleTeamLine(teamId: string) {
    setHiddenTeamIds((prev) => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
  }

  if (loading) {
    return <div className="h-96 animate-pulse rounded-2xl border border-[#E7E5E0] bg-white" />;
  }

  if (!snapshot) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        {error ?? 'League not found.'}
      </div>
    );
  }

  const { league } = snapshot;
  const activeValue = (row: RankedTeamRow) => (metric === '2027' ? row.points2027 : row.points2026);
  const leader = rankedTeams[0] ?? null;
  const runnerUp = rankedTeams[1] ?? null;
  const leaderPoints = leader ? activeValue(leader) : 0;
  const leadMargin = leader && runnerUp ? activeValue(leader) - activeValue(runnerUp) : 0;
  const myTeam = snapshot.teams.find((t) => t.userId === user?.id);

  // Highest scoring drafted rider & single-event score across league
  const topDraftedRider = useMemo(() => {
    let best: { rider: Rider; team: LeagueTeam; pts: number } | null = null;
    for (const row of rankedTeams) {
      for (const r of row.roster) {
        const pts = metric === '2027' ? r.uciPointsCurrentSeason : r.uciPointsPrevSeason;
        if (!best || pts > best.pts) best = { rider: r, team: row.team, pts };
      }
    }
    return best && best.pts > 0 ? best : null;
  }, [rankedTeams, metric]);

  const biggestEventHit = useMemo(() => {
    if (scoringFeed.length === 0) return null;
    return scoringFeed.reduce((best, cur) => (cur.totalPoints > best.totalPoints ? cur : best));
  }, [scoringFeed]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link
            to="/leagues"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B6860] hover:text-[#141413]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Leagues
          </Link>
          <h1 className="mt-1 font-editorial text-3xl sm:text-4xl font-medium text-[#141413]">
            {league.name}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#E7E5E0] bg-white p-1">
            <button
              type="button"
              onClick={() => setMetric('2027')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                metric === '2027' ? 'bg-[#141413] text-white' : 'text-[#6B6860] hover:text-[#141413]'
              }`}
            >
              2027 Live
            </button>
            <button
              type="button"
              onClick={() => setMetric('2026')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                metric === '2026' ? 'bg-[#141413] text-white' : 'text-[#6B6860] hover:text-[#141413]'
              }`}
            >
              2026 Baseline
            </button>
          </div>

          {myTeam && (
            <Link
              to={`/leagues/${league.id}/teams/${myTeam.id}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#141413] px-3.5 py-2 text-xs font-medium text-white hover:bg-stone-800 transition"
            >
              My team <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          <Link
            to={`/leagues/${league.id}/draft`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7E5E0] bg-white px-3.5 py-2 text-xs font-medium text-[#141413] hover:bg-stone-50 transition"
          >
            <Grid3X3 className="h-3.5 w-3.5 text-[#6B6860]" />
            Draft board
          </Link>
          {user?.id === league.commissionerId && (
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7E5E0] bg-white px-3.5 py-2 text-xs font-medium text-[#141413] hover:bg-stone-50 transition"
            >
              <Settings className="h-3.5 w-3.5 text-[#6B6860]" />
              Settings
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-[#E7E5E0] bg-white p-4">
          <div className="text-[11px] text-[#6B6860]">League leader</div>
          <div className="mt-1 text-sm font-semibold text-[#141413] truncate">
            {leader && leaderPoints > 0 ? leader.team.teamName : 'Season starts Jan 2027'}
          </div>
          <div className="mt-0.5 font-mono-num text-xs text-[#6B6860]">
            {leaderPoints > 0
              ? `${formatPoints(leaderPoints)} pts (+${formatPoints(leadMargin)})`
              : '0 UCI pts'}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E7E5E0] bg-white p-4">
          <div className="text-[11px] text-[#6B6860]">Top drafted rider</div>
          {topDraftedRider ? (
            <button
              type="button"
              onClick={() => openRiderDrawer(topDraftedRider.rider.id)}
              className="mt-1 text-left w-full group"
            >
              <div className="text-sm font-semibold text-[#141413] truncate group-hover:underline">
                {topDraftedRider.rider.fullName}
              </div>
              <div className="mt-0.5 font-mono-num text-xs text-[#6B6860] truncate">
                {formatPoints(topDraftedRider.pts)} pts · {topDraftedRider.team.teamName}
              </div>
            </button>
          ) : (
            <div className="mt-1 text-sm text-[#6B6860]">—</div>
          )}
        </div>

        <div className="rounded-2xl border border-[#E7E5E0] bg-white p-4">
          <div className="text-[11px] text-[#6B6860]">Biggest single event</div>
          {biggestEventHit ? (
            <button
              type="button"
              onClick={() => openRiderDrawer(biggestEventHit.rider.id)}
              className="mt-1 text-left w-full group"
            >
              <div className="text-sm font-semibold text-[#141413] truncate group-hover:underline">
                +{formatPoints(biggestEventHit.totalPoints)} · {biggestEventHit.rider.fullName}
              </div>
              <div className="mt-0.5 text-xs text-[#6B6860] truncate">
                {biggestEventHit.raceName}
              </div>
            </button>
          ) : (
            <div className="mt-1 text-sm text-[#6B6860]">No races scored yet</div>
          )}
        </div>

        <div className="rounded-2xl border border-[#E7E5E0] bg-white p-4">
          <div className="flex items-center gap-1 text-[11px] text-[#6B6860]">
            <HeartPulse className="h-3 w-3" /> Injury wire
          </div>
          <div className="mt-1 font-mono-num text-sm font-semibold text-[#141413]">
            {leagueInjuries.length === 0
              ? 'All clear'
              : `${leagueInjuries.length} flagged`}
          </div>
          <div className="mt-0.5 text-xs text-[#6B6860]">
            {snapshot.picks.length} drafted riders tracked
          </div>
        </div>
      </div>

      {/* Standings Table */}
      <section className="rounded-2xl border border-[#E7E5E0] bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E7E5E0] bg-[#FAF9F6] text-[11px] uppercase tracking-wider text-[#6B6860]">
              <tr>
                <th className="px-5 py-3 w-14">#</th>
                <th className="px-4 py-3">Team</th>
                <th className="px-4 py-3 hidden md:table-cell">Top rider</th>
                <th className="px-4 py-3 text-right">Gap</th>
                <th className="px-5 py-3 text-right">
                  {metric === '2027' ? '2027 UCI pts' : '2026 UCI pts'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EEE9]">
              {rankedTeams.map((row, idx) => {
                const pts = activeValue(row);
                const isLeader = idx === 0 && pts > 0;
                const isMine = row.team.userId === user?.id;
                const gap = leaderPoints - pts;

                return (
                  <tr
                    key={row.team.id}
                    className={`hover:bg-[#FAF9F6] transition ${isMine ? 'bg-amber-50/35' : ''}`}
                  >
                    <td className="px-5 py-3.5">
                      {isLeader ? (
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-amber-950">
                          <Crown className="h-3.5 w-3.5" />
                        </span>
                      ) : (
                        <span className="font-mono-num text-xs text-[#6B6860]">{idx + 1}</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <Link
                        to={`/leagues/${league.id}/teams/${row.team.id}`}
                        className="group block"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: row.color }}
                          />
                          <span className="font-semibold text-[#141413] group-hover:underline">
                            {row.team.teamName}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-[#6B6860]">
                          {row.team.managerName} · {row.roster.length} riders
                        </div>
                      </Link>
                    </td>
                    <td className="px-4 py-3.5 hidden md:table-cell">
                      {row.topScorer ? (
                        <button
                          type="button"
                          onClick={() => openRiderDrawer(row.topScorer!.id)}
                          className="text-left hover:underline"
                        >
                          <div className="text-xs font-medium text-[#141413]">
                            {row.topScorer.fullName}
                          </div>
                          <div className="font-mono-num text-[11px] text-[#6B6860]">
                            {formatPoints(
                              metric === '2027'
                                ? row.topScorer.uciPointsCurrentSeason
                                : row.topScorer.uciPointsPrevSeason,
                            )}{' '}
                            pts
                          </div>
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono-num text-xs text-[#6B6860]">
                      {gap === 0 ? '—' : `-${formatPoints(gap)}`}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono-num text-base font-semibold text-[#141413]">
                      {formatPoints(pts)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Cumulative Points Progression Chart */}
      <section className="rounded-2xl border border-[#E7E5E0] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-editorial text-2xl font-medium text-[#141413]">
              {metric === '2027' ? '2027 UCI points over time' : '2026 baseline points over time'}
            </h2>
          </div>

          {chartData.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {rankedTeams.map((row) => {
                const hidden = hiddenTeamIds.has(row.team.id);
                return (
                  <button
                    key={row.team.id}
                    type="button"
                    onClick={() => toggleTeamLine(row.team.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
                      hidden
                        ? 'border-[#E7E5E0] bg-stone-50 text-stone-400 line-through'
                        : 'border-[#E7E5E0] bg-white text-[#141413]'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: hidden ? '#D6D3D1' : row.color }}
                    />
                    {row.team.teamName}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {chartData.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D6D3CB] bg-[#FAF9F6] py-10 px-4 text-center space-y-2">
            <p className="text-sm text-[#6B6860]">
              2027 UCI WorldTour races begin in January 2027. Daily cumulative team totals will plot
              here automatically.
            </p>
            <button
              type="button"
              onClick={() => setMetric('2026')}
              className="text-xs font-medium text-[#141413] underline"
            >
              Preview layout with official 2026 baseline results
            </button>
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 10, right: 16, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#6B6860' }}
                  axisLine={{ stroke: '#E7E5E0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#6B6860' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E7E5E0',
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                  formatter={(value: number, name: string) => {
                    const found = rankedTeams.find((r) => r.team.id === name);
                    return [`${formatPoints(Number(value))} pts`, found?.team.teamName ?? name];
                  }}
                />
                {rankedTeams.map((row) =>
                  hiddenTeamIds.has(row.team.id) ? null : (
                    <Line
                      key={row.team.id}
                      type="monotone"
                      dataKey={row.team.id}
                      name={row.team.id}
                      stroke={row.color}
                      strokeWidth={row.team.userId === user?.id ? 3 : 2}
                      dot={false}
                    />
                  ),
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Bottom Grid: League Scoring Feed + Archetype Breakdown & Injury Wire */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Live League Scoring Feed */}
        <section className="lg:col-span-7 rounded-2xl border border-[#E7E5E0] bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#E7E5E0] bg-[#FAF9F6] px-5 py-3.5">
            <div className="flex items-center gap-2 text-xs font-medium text-[#141413]">
              <Trophy className="h-3.5 w-3.5 text-[#6B6860]" />
              Race scoring feed ({metric})
            </div>
            <div className="inline-flex rounded-lg border border-[#E7E5E0] bg-white p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setFeedFilter('all')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  feedFilter === 'all' ? 'bg-[#141413] text-white' : 'text-[#6B6860]'
                }`}
              >
                All teams
              </button>
              <button
                type="button"
                onClick={() => setFeedFilter('mine')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  feedFilter === 'mine' ? 'bg-[#141413] text-white' : 'text-[#6B6860]'
                }`}
              >
                My team
              </button>
            </div>
          </div>

          {filteredFeed.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#6B6860]">
              {metric === '2027'
                ? 'No 2027 race results scored yet. Switch to 2026 Baseline above to preview the live feed.'
                : 'No scoring events found for this filter.'}
            </div>
          ) : (
            <div className="divide-y divide-[#F0EEE9] max-h-[460px] overflow-y-auto">
              {filteredFeed.map((ev) => {
                const wtColor = getTeamColor(ev.rider.teamCode);
                return (
                  <div
                    key={ev.id}
                    onClick={() => openRiderDrawer(ev.rider.id)}
                    className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-[#FAF9F6] cursor-pointer transition"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num text-[11px] text-[#6B6860]">
                          {ev.date}
                        </span>
                        <span className="text-xs font-medium text-[#141413] truncate">
                          {ev.raceName}
                        </span>
                        <span className="text-[10px] text-[#6B6860] hidden sm:inline">
                          {ev.raceClass}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-[#141413]">
                          {getCountryFlag(ev.rider.nationality)} {ev.rider.fullName}
                        </span>
                        <span
                          className="rounded px-1.5 text-[10px] font-semibold border"
                          style={{
                            backgroundColor: wtColor.bg,
                            color: wtColor.text,
                            borderColor: wtColor.border,
                          }}
                        >
                          {ev.rider.teamCode}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#6B6860]">
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: ev.teamColor }}
                          />
                          {ev.fantasyTeam.teamName}
                        </span>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="font-mono-num text-sm font-semibold text-[#141413]">
                        +{formatPoints(ev.totalPoints)}
                      </div>
                      <div className="font-mono-num text-[10px] text-[#6B6860]">
                        Pos {ev.headlinePosition}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Column: Archetype Breakdown + Injury Wire */}
        <div className="lg:col-span-5 space-y-6">
          {/* Points by Rider Archetype */}
          <section className="rounded-2xl border border-[#E7E5E0] bg-white p-5 space-y-4">
            <div className="flex items-center gap-2 text-xs font-medium text-[#141413]">
              <Activity className="h-3.5 w-3.5 text-[#6B6860]" />
              Points by rider type ({metric})
            </div>

            {leaderPoints === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D6D3CB] bg-[#FAF9F6] py-8 px-4 text-center text-xs text-[#6B6860]">
                Archetype breakdown populates once 2027 UCI points accrue.
              </div>
            ) : (
              <>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={archetypeChartData}
                      layout="vertical"
                      margin={{ top: 0, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" horizontal={false} />
                      <XAxis
                        type="number"
                        tick={{ fontSize: 10, fill: '#6B6860' }}
                        tickFormatter={(v: number) =>
                          v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)
                        }
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="teamName"
                        width={105}
                        tick={{ fontSize: 11, fill: '#141413' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          border: '1px solid #E7E5E0',
                          borderRadius: '10px',
                          fontSize: '11px',
                        }}
                      />
                      {RIDER_TYPES.map((type) => (
                        <Bar
                          key={type}
                          dataKey={type}
                          stackId="a"
                          fill={ARCHETYPE_COLORS[type]}
                          barSize={16}
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex flex-wrap gap-2 text-[10px] text-[#6B6860]">
                  {RIDER_TYPES.map((type) => (
                    <span key={type} className="inline-flex items-center gap-1">
                      <span
                        className="h-2 w-2 rounded-xs"
                        style={{ backgroundColor: ARCHETYPE_COLORS[type] }}
                      />
                      {type}
                    </span>
                  ))}
                </div>
              </>
            )}
          </section>

          {/* Injury & Availability Wire */}
          <section className="rounded-2xl border border-[#E7E5E0] bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-medium text-[#141413]">
                <HeartPulse className="h-3.5 w-3.5 text-[#6B6860]" />
                Injury &amp; DNS wire
              </div>
              <span className="font-mono-num text-[11px] text-[#6B6860]">
                {leagueInjuries.length} active
              </span>
            </div>

            {leagueInjuries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D6D3CB] bg-[#FAF9F6] p-4 text-xs text-[#6B6860]">
                No injuries or withdrawals reported for drafted riders in this league.
              </div>
            ) : (
              <div className="space-y-2.5">
                {leagueInjuries.map((item) => (
                  <div
                    key={item.riderId}
                    className="rounded-xl border border-rose-200 bg-rose-50/40 p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openRiderDrawer(item.rider.id)}
                        className="font-semibold text-[#141413] hover:underline"
                      >
                        {item.rider.fullName}
                      </button>
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-rose-800">
                        {item.status}
                      </span>
                    </div>
                    <p className="text-[#141413]">{item.headline}</p>
                    <div className="flex items-center justify-between text-[11px] text-[#6B6860]">
                      <span>{item.owner.team.teamName}</span>
                      {item.sourceUrl && (
                        <a
                          href={item.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 hover:text-[#141413]"
                        >
                          {item.sourceName ?? 'Source'} <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {showSettings && (
        <LeagueSettingsModal
          league={league}
          onClose={() => setShowSettings(false)}
          onSaved={refresh}
          onDeleted={() => navigate('/leagues')}
        />
      )}
    </div>
  );
}
