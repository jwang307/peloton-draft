import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Crown, Grid3X3 } from 'lucide-react';
import {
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
import { CHART_PALETTE, formatPoints } from '../lib/riderUtils';
import type { LeagueSnapshot, LeagueTeam, Rider } from '../types/domain';

interface RankedTeamRow {
  readonly team: LeagueTeam;
  readonly roster: Rider[];
  readonly points2027: number;
  readonly points2026: number;
  readonly topScorer: Rider | null;
  readonly color: string;
}

export function LeagueStandingsPage() {
  const { leagueId } = useParams<{ leagueId: string }>();
  const { user, ridersById, openRiderDrawer } = useApp();

  const [snapshot, setSnapshot] = useState<LeagueSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hiddenTeamIds, setHiddenTeamIds] = useState<Set<string>>(new Set());
  const [metric, setMetric] = useState<'2027' | '2026'>('2027');

  const refresh = useCallback(async () => {
    if (!leagueId) return;
    try {
      const snap = await backend.getLeagueSnapshot(leagueId);
      setSnapshot(snap);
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

  const chartData = useMemo(() => {
    if (rankedTeams.length === 0) return [];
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
  }, [rankedTeams]);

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
  const leaderPoints = rankedTeams[0] ? activeValue(rankedTeams[0]) : 0;
  const myTeam = snapshot.teams.find((t) => t.userId === user?.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link
            to="/leagues"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B6860] hover:text-[#141413]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Leagues
          </Link>
          <h1 className="mt-1 font-editorial text-4xl tracking-tight text-[#141413]">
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

      {/* 2027 Season Progression Chart */}
      <section className="rounded-2xl border border-[#E7E5E0] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-editorial text-2xl text-[#141413]">2027 UCI points over time</h2>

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
          <div className="rounded-xl border border-dashed border-[#D6D3CB] bg-[#FAF9F6] py-12 px-4 text-center text-sm text-[#6B6860]">
            2027 UCI WorldTour races begin in January 2027. Daily team point totals will plot here
            as official UCI results publish on dataride.uci.ch.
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
    </div>
  );
}
