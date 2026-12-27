import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Calendar, Check, Pencil } from 'lucide-react';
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
import { RIDER_TYPES, type LeagueSnapshot, type Rider, type RiderType } from '../types/domain';

export function TeamDetailPage() {
  const { leagueId, teamId } = useParams<{ leagueId: string; teamId: string }>();
  const { user, ridersById, openRiderDrawer } = useApp();

  const [snapshot, setSnapshot] = useState<LeagueSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');

  const refresh = useCallback(async () => {
    if (!leagueId) return;
    try {
      const snap = await backend.getLeagueSnapshot(leagueId);
      setSnapshot(snap);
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
      .sort((a, b) => b.rider.uciPointsCurrentSeason - a.rider.uciPointsCurrentSeason);
  }, [snapshot, team, ridersById]);

  const totalSeasonPoints = useMemo(
    () => rosterRows.reduce((s, r) => s + r.rider.uciPointsCurrentSeason, 0),
    [rosterRows],
  );

  const archetypeCounts = useMemo(() => {
    const map = new Map<RiderType, number>();
    for (const { rider } of rosterRows) {
      map.set(rider.riderType, (map.get(rider.riderType) ?? 0) + 1);
    }
    return map;
  }, [rosterRows]);

  const upcomingFeed = useMemo(() => {
    const items: { date: string; raceName: string; raceClass: string; riders: Rider[] }[] = [];
    const byRace = new Map<string, { date: string; raceName: string; raceClass: string; riders: Rider[] }>();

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
    for (const v of byRace.values()) items.push(v);
    return items.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 12);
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

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link
            to={`/leagues/${snapshot.league.id}`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B6860] hover:text-[#141413]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to {snapshot.league.name}
          </Link>

          <div className="mt-2 flex items-center gap-3">
            {editingName ? (
              <form onSubmit={handleRenameSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="rounded-xl border border-[#141413] bg-white px-3 py-1.5 font-editorial text-3xl outline-none"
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
                <h1 className="font-editorial text-4xl sm:text-5xl tracking-tight text-[#141413]">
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
                    title="Rename your team"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            )}
          </div>
          <p className="mt-1 text-sm text-[#6B6860]">
            Managed by <strong className="text-[#141413]">{team.managerName}</strong> · Draft Slot
            #{team.draftSlot} · {rosterRows.length} / {snapshot.league.rosterSize} WorldTour Riders
          </p>
        </div>

        <div className="rounded-2xl border border-[#E7E5E0] bg-white px-5 py-3 text-right">
          <div className="text-[11px] uppercase tracking-wider text-[#6B6860]">
            Total 2027 UCI Points
          </div>
          <div className="font-mono-num text-3xl font-bold text-[#141413]">
            {formatPoints(totalSeasonPoints)}
          </div>
        </div>
      </div>

      {/* Archetype Composition Bar */}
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

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Full 30-Rider Roster Table */}
        <div className="lg:col-span-8 rounded-2xl border border-[#E7E5E0] bg-white overflow-hidden">
          <div className="border-b border-[#E7E5E0] bg-[#FAF9F6] px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-[#6B6860]">
            Squad Roster (Sorted by 2027 UCI Points)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E7E5E0] text-[10px] uppercase tracking-wider text-[#6B6860]">
                <tr>
                  <th className="px-4 py-2.5">Rider</th>
                  <th className="px-2 py-2.5 hidden sm:table-cell">Type</th>
                  <th className="px-2 py-2.5 text-center hidden md:table-cell">Drafted</th>
                  <th className="px-2 py-2.5 text-center hidden md:table-cell">Age / Wt</th>
                  <th className="px-4 py-2.5 text-right">2027 UCI Pts</th>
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
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <RiderAvatar rider={rider} size="sm" />
                          <div>
                            <div className="font-semibold text-[#141413]">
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
                              <span className="text-[11px] text-[#6B6860]">{rider.teamName}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-3 hidden sm:table-cell">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${RIDER_TYPE_STYLES[rider.riderType]}`}
                        >
                          {rider.riderType}
                        </span>
                      </td>
                      <td className="px-2 py-3 text-center font-mono-num text-[11px] text-[#6B6860] hidden md:table-cell">
                        R{pick.roundNumber} (#{pick.pickNumber})
                      </td>
                      <td className="px-2 py-3 text-center font-mono-num text-[11px] text-[#6B6860] hidden md:table-cell">
                        {age ?? '—'}y · {rider.weightKg ? `${rider.weightKg}kg` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-sm font-semibold text-[#141413]">
                        {formatPoints(rider.uciPointsCurrentSeason)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Squad Upcoming 2027 Race Calendar */}
        <div className="lg:col-span-4 rounded-2xl border border-[#E7E5E0] bg-white p-5 h-fit space-y-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#6B6860]">
            <Calendar className="h-3.5 w-3.5" />
            Upcoming 2027 startlists
          </div>

          {upcomingFeed.length === 0 ? (
            <p className="text-xs text-[#6B6860]">
              No confirmed 2027 startlists published yet.
            </p>
          ) : (
            <div className="space-y-3">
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
        </div>
      </div>
    </div>
  );
}
