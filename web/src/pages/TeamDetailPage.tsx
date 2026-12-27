import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Check,
  ExternalLink,
  HeartPulse,
  Pencil,
  Trophy,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { backend } from '../lib/api';
import { useApp } from '../contexts/AppContext';
import {
  RIDER_TYPE_STYLES,
  computeAge,
  formatPoints,
  getCountryFlag,
  getTeamColor,
} from '../lib/riderUtils';
import { RiderAvatar } from '../components/RiderAvatar';
import {
  RIDER_TYPES,
  type LeagueSnapshot,
  type Rider,
  type RiderInjuryStatus,
  type RiderType,
} from '../types/domain';

export function TeamDetailPage() {
  const { leagueId, teamId } = useParams<{ leagueId: string; teamId: string }>();
  const { user, ridersById, openRiderDrawer } = useApp();

  const [snapshot, setSnapshot] = useState<LeagueSnapshot | null>(null);
  const [injuries, setInjuries] = useState<RiderInjuryStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [metric, setMetric] = useState<'2027' | '2026'>('2027');

  const refresh = useCallback(async () => {
    if (!leagueId) return;
    try {
      const [snap, statusList] = await Promise.all([
        backend.getLeagueSnapshot(leagueId),
        backend.getRiderInjuryStatuses(),
      ]);
      setSnapshot(snap);
      setInjuries(statusList);
    } finally {
      setLoading(false);
    }
  }, [leagueId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const team = useMemo(
    () => snapshot?.teams.find((t) => t.id === teamId) ?? null,
    [snapshot?.teams, teamId],
  );

  const rosterRows = useMemo(() => {
    if (!snapshot || !team) return [];
    return snapshot.picks
      .filter((p) => p.teamId === team.id)
      .map((p) => ({ pick: p, rider: ridersById.get(p.riderId) }))
      .filter((x): x is { pick: LeagueSnapshot['picks'][number]; rider: Rider } => Boolean(x.rider))
      .sort((a, b) =>
        metric === '2027'
          ? b.rider.uciPointsCurrentSeason - a.rider.uciPointsCurrentSeason
          : b.rider.uciPointsPrevSeason - a.rider.uciPointsPrevSeason,
      );
  }, [snapshot, team, ridersById, metric]);

  const getPts = useCallback(
    (r: Rider) => (metric === '2027' ? r.uciPointsCurrentSeason : r.uciPointsPrevSeason),
    [metric],
  );

  const totalPoints = useMemo(
    () => rosterRows.reduce((s, r) => s + getPts(r.rider), 0),
    [rosterRows, getPts],
  );

  const leagueRankInfo = useMemo(() => {
    if (!snapshot || !team) return { rank: 1, totalTeams: 1, gap: 0 };
    const totals = snapshot.teams.map((t) => {
      const sum = snapshot.picks
        .filter((p) => p.teamId === t.id)
        .reduce((acc, p) => {
          const r = ridersById.get(p.riderId);
          return acc + (r ? getPts(r) : 0);
        }, 0);
      return { id: t.id, sum };
    });
    totals.sort((a, b) => b.sum - a.sum);
    const idx = totals.findIndex((x) => x.id === team.id);
    const leaderSum = totals[0]?.sum ?? 0;
    const mySum = idx >= 0 ? totals[idx]!.sum : 0;
    return {
      rank: idx >= 0 ? idx + 1 : 1,
      totalTeams: totals.length,
      gap: leaderSum - mySum,
    };
  }, [snapshot, team, ridersById, getPts]);

  const archetypeCounts = useMemo(() => {
    const map = new Map<RiderType, number>();
    for (const { rider } of rosterRows) {
      map.set(rider.riderType, (map.get(rider.riderType) ?? 0) + 1);
    }
    return map;
  }, [rosterRows]);

  const topContributorsChart = useMemo(() => {
    return rosterRows
      .slice(0, 10)
      .map(({ rider }) => ({
        name: rider.fullName.split(' ').slice(-1)[0] ?? rider.fullName,
        fullName: rider.fullName,
        points: getPts(rider),
      }))
      .filter((x) => x.points > 0);
  }, [rosterRows, getPts]);

  const teamScoringFeed = useMemo(() => {
    const targetSeason = metric === '2027' ? 2027 : 2026;
    const entries: {
      id: string;
      date: string;
      raceName: string;
      raceClass: string;
      rider: Rider;
      pos: string;
      points: number;
    }[] = [];

    for (const { rider } of rosterRows) {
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
          id: `${rider.id}:${ev.raceName}`,
          date: ev.date,
          raceName: ev.raceName,
          raceClass: ev.raceClass,
          rider,
          pos: ev.pos,
          points: ev.pts,
        });
      }
    }

    return entries
      .sort((a, b) => b.date.localeCompare(a.date) || b.points - a.points)
      .slice(0, 20);
  }, [rosterRows, metric]);

  const squadInjuries = useMemo(() => {
    const squadIds = new Set(rosterRows.map((r) => r.rider.id));
    return injuries
      .filter((i) => squadIds.has(i.riderId))
      .map((i) => ({ ...i, rider: ridersById.get(i.riderId)! }))
      .filter((i) => Boolean(i.rider));
  }, [injuries, rosterRows, ridersById]);

  const upcomingFeed = useMemo(() => {
    const byRace = new Map<
      string,
      { date: string; raceName: string; raceClass: string; riders: Rider[] }
    >();
    for (const { rider } of rosterRows) {
      for (const upc of rider.upcomingRaces) {
        const key = `${upc.raceDate}:${upc.raceName}`;
        const existing = byRace.get(key) ?? {
          date: upc.raceDate,
          raceName: upc.raceName,
          raceClass: upc.raceClass,
          riders: [],
        };
        existing.riders.push(rider);
        byRace.set(key, existing);
      }
    }
    return Array.from(byRace.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 10);
  }, [rosterRows]);

  async function handleRenameSubmit(e: FormEvent) {
    e.preventDefault();
    if (!team || !draftName.trim()) return;
    await backend.renameMyTeam(team.id, draftName.trim());
    setEditingName(false);
    await refresh();
  }

  if (loading) {
    return <div className="h-96 animate-pulse rounded-2xl border border-[#E7E5E0] bg-white" />;
  }

  if (!snapshot || !team) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        Team not found.
      </div>
    );
  }

  const isMine = team.userId === user?.id;
  const topRider = rosterRows[0]?.rider ?? null;
  const topRiderPts = topRider ? getPts(topRider) : 0;
  const topSharePct = totalPoints > 0 ? Math.round((topRiderPts / totalPoints) * 100) : 0;
  const scoringDepth = rosterRows.filter((r) => getPts(r.rider) > 0).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link
            to={`/leagues/${snapshot.league.id}`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B6860] hover:text-[#141413]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> {snapshot.league.name}
          </Link>

          <div className="mt-1.5 flex items-center gap-2.5">
            {editingName ? (
              <form onSubmit={handleRenameSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="rounded-xl border border-[#141413] bg-white px-3 py-1 font-editorial text-2xl outline-none"
                  autoFocus
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#141413] p-2 text-white hover:bg-stone-800"
                >
                  <Check className="h-4 w-4" />
                </button>
              </form>
            ) : (
              <>
                <h1 className="font-editorial text-3xl sm:text-4xl font-medium text-[#141413]">
                  {team.teamName}
                </h1>
                {isMine && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftName(team.teamName);
                      setEditingName(true);
                    }}
                    className="rounded-lg border border-[#E7E5E0] bg-white p-1.5 text-[#6B6860] hover:text-[#141413]"
                    title="Rename team"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#6B6860]">
            {team.managerName} · Slot #{team.draftSlot} · {rosterRows.length} /{' '}
            {snapshot.league.rosterSize} riders
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-[#E7E5E0] bg-white p-1 self-start sm:self-auto">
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
      </div>

      {/* Team Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-[#E7E5E0] bg-white p-4">
          <div className="text-[11px] text-[#6B6860]">{metric} UCI points</div>
          <div className="mt-1 font-mono-num text-xl font-semibold text-[#141413]">
            {formatPoints(totalPoints)}
          </div>
          <div className="mt-0.5 font-mono-num text-xs text-[#6B6860]">
            Rank #{leagueRankInfo.rank} of {leagueRankInfo.totalTeams}
            {leagueRankInfo.gap > 0 ? ` (-${formatPoints(leagueRankInfo.gap)})` : ''}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E7E5E0] bg-white p-4">
          <div className="text-[11px] text-[#6B6860]">Top contributor</div>
          {topRider && topRiderPts > 0 ? (
            <button
              type="button"
              onClick={() => openRiderDrawer(topRider.id)}
              className="mt-1 text-left w-full group"
            >
              <div className="text-sm font-semibold text-[#141413] truncate group-hover:underline">
                {topRider.fullName}
              </div>
              <div className="mt-0.5 font-mono-num text-xs text-[#6B6860]">
                {formatPoints(topRiderPts)} pts ({topSharePct}% of squad)
              </div>
            </button>
          ) : (
            <div className="mt-1 text-sm text-[#6B6860]">—</div>
          )}
        </div>

        <div className="rounded-2xl border border-[#E7E5E0] bg-white p-4">
          <div className="text-[11px] text-[#6B6860]">Scoring depth</div>
          <div className="mt-1 font-mono-num text-xl font-semibold text-[#141413]">
            {scoringDepth} / {rosterRows.length}
          </div>
          <div className="mt-0.5 text-xs text-[#6B6860]">riders with UCI points</div>
        </div>

        <div className="rounded-2xl border border-[#E7E5E0] bg-white p-4">
          <div className="flex items-center gap-1 text-[11px] text-[#6B6860]">
            <HeartPulse className="h-3 w-3" /> Squad health
          </div>
          <div className="mt-1 font-mono-num text-xl font-semibold text-[#141413]">
            {rosterRows.length - squadInjuries.length} / {rosterRows.length}
          </div>
          <div className="mt-0.5 text-xs text-[#6B6860]">
            {squadInjuries.length === 0 ? 'No injuries reported' : `${squadInjuries.length} flagged`}
          </div>
        </div>
      </div>

      {/* Archetype Composition */}
      <div className="flex flex-wrap items-center gap-2">
        {RIDER_TYPES.map((type) => {
          const count = archetypeCounts.get(type) ?? 0;
          if (count === 0) return null;
          return (
            <span
              key={type}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${RIDER_TYPE_STYLES[type]}`}
            >
              {type}: <span className="font-mono-num font-semibold">{count}</span>
            </span>
          );
        })}
      </div>

      {/* Top Contributors Chart (when points exist) */}
      {topContributorsChart.length > 0 && (
        <section className="rounded-2xl border border-[#E7E5E0] bg-white p-5 space-y-3">
          <h2 className="font-editorial text-xl font-medium text-[#141413]">
            Top 10 squad contributors ({metric})
          </h2>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={topContributorsChart}
                margin={{ top: 6, right: 12, left: 0, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" vertical={false} />
                <XAxis
                  dataKey="name"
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
                    borderRadius: '10px',
                    fontSize: '12px',
                  }}
                  formatter={(value: number, _name: string, props: { payload?: { fullName?: string } }) => [
                    `${formatPoints(Number(value))} UCI pts`,
                    props.payload?.fullName ?? 'Rider',
                  ]}
                />
                <Bar dataKey="points" fill="#141413" radius={[6, 6, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Main Split: 30-Rider Roster + Team Scoring Feed / Injuries / Schedule */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Roster Table */}
        <div className="lg:col-span-7 rounded-2xl border border-[#E7E5E0] bg-white overflow-hidden">
          <div className="border-b border-[#E7E5E0] bg-[#FAF9F6] px-5 py-3 text-xs font-medium text-[#6B6860]">
            Squad roster ({rosterRows.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E7E5E0] text-[10px] uppercase tracking-wider text-[#6B6860]">
                <tr>
                  <th className="px-4 py-2.5">Rider</th>
                  <th className="px-2 py-2.5 hidden sm:table-cell">Type</th>
                  <th className="px-2 py-2.5 text-center hidden md:table-cell">Draft</th>
                  <th className="px-2 py-2.5 text-center hidden md:table-cell">Age / Wt</th>
                  <th className="px-4 py-2.5 text-right">{metric} UCI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EEE9]">
                {rosterRows.map(({ pick, rider }) => {
                  const tc = getTeamColor(rider.teamCode);
                  const age = computeAge(rider.birthdate);
                  return (
                    <tr
                      key={rider.id}
                      onClick={() => openRiderDrawer(rider.id)}
                      className="cursor-pointer hover:bg-[#FAF9F6] transition"
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <RiderAvatar rider={rider} size="sm" />
                          <div>
                            <div className="font-medium text-[#141413]">
                              {getCountryFlag(rider.nationality)} {rider.fullName}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5">
                              <span
                                className="rounded px-1.5 text-[10px] font-semibold border"
                                style={{
                                  backgroundColor: tc.bg,
                                  color: tc.text,
                                  borderColor: tc.border,
                                }}
                              >
                                {rider.teamCode}
                              </span>
                              <span className="text-[11px] text-[#6B6860] truncate max-w-36">
                                {rider.teamName}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 hidden sm:table-cell">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${RIDER_TYPE_STYLES[rider.riderType]}`}
                        >
                          {rider.riderType}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-center font-mono-num text-[11px] text-[#6B6860] hidden md:table-cell">
                        R{pick.roundNumber}
                      </td>
                      <td className="px-2 py-2.5 text-center font-mono-num text-[11px] text-[#6B6860] hidden md:table-cell">
                        {age ?? '—'}y · {rider.weightKg ? `${rider.weightKg}kg` : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num text-sm font-semibold text-[#141413]">
                        {formatPoints(getPts(rider))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Rail: Team Scoring Feed + Injury Watch + Upcoming Startlists */}
        <div className="lg:col-span-5 space-y-5">
          {/* Team Scoring Feed */}
          <section className="rounded-2xl border border-[#E7E5E0] bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#E7E5E0] bg-[#FAF9F6] px-4 py-3 text-xs font-medium text-[#141413]">
              <span className="inline-flex items-center gap-1.5">
                <Trophy className="h-3.5 w-3.5 text-[#6B6860]" />
                Team scoring feed ({metric})
              </span>
            </div>

            {teamScoringFeed.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#6B6860]">
                {metric === '2027'
                  ? 'No 2027 results scored yet. Switch to 2026 Baseline to preview.'
                  : 'No scoring races recorded.'}
              </div>
            ) : (
              <div className="divide-y divide-[#F0EEE9] max-h-80 overflow-y-auto">
                {teamScoringFeed.map((ev) => (
                  <div
                    key={ev.id}
                    onClick={() => openRiderDrawer(ev.rider.id)}
                    className="flex items-center justify-between gap-2 px-4 py-2.5 hover:bg-[#FAF9F6] cursor-pointer transition"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#141413] truncate">
                        {ev.rider.fullName}
                      </div>
                      <div className="text-[11px] text-[#6B6860] truncate">
                        <span className="font-mono-num">{ev.date}</span> · {ev.raceName}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono-num text-xs font-semibold text-[#141413]">
                        +{formatPoints(ev.points)}
                      </div>
                      <div className="font-mono-num text-[10px] text-[#6B6860]">Pos {ev.pos}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Squad Injury Watch */}
          <section className="rounded-2xl border border-[#E7E5E0] bg-white p-4 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#141413]">
              <HeartPulse className="h-3.5 w-3.5 text-[#6B6860]" />
              Squad injury watch
            </div>
            {squadInjuries.length === 0 ? (
              <p className="text-xs text-[#6B6860]">All drafted riders currently active.</p>
            ) : (
              <div className="space-y-2">
                {squadInjuries.map((inj) => (
                  <div
                    key={inj.riderId}
                    className="rounded-xl border border-rose-200 bg-rose-50/40 p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => openRiderDrawer(inj.rider.id)}
                        className="font-semibold text-[#141413] hover:underline"
                      >
                        {inj.rider.fullName}
                      </button>
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-rose-800">
                        {inj.status}
                      </span>
                    </div>
                    <p className="text-[#141413]">{inj.headline}</p>
                    {inj.sourceUrl && (
                      <a
                        href={inj.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-[#6B6860] hover:text-[#141413]"
                      >
                        {inj.sourceName ?? 'Source'} <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Upcoming Startlists */}
          <section className="rounded-2xl border border-[#E7E5E0] bg-white p-4 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#141413]">
              <Calendar className="h-3.5 w-3.5 text-[#6B6860]" />
              Upcoming 2027 startlists
            </div>

            {upcomingFeed.length === 0 ? (
              <p className="text-xs text-[#6B6860]">
                No confirmed 2027 startlists published yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {upcomingFeed.map((ev) => (
                  <div
                    key={`${ev.date}-${ev.raceName}`}
                    className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#141413]">{ev.raceName}</span>
                      <span className="font-mono-num text-[10px] text-[#6B6860]">{ev.date}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {ev.riders.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => openRiderDrawer(r.id)}
                          className="rounded-md border border-[#E7E5E0] bg-white px-2 py-0.5 text-[11px] font-medium text-[#141413] hover:border-[#141413] transition"
                        >
                          {r.fullName}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
