import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Clock,
  FastForward,
  Grid3X3,
  List,
  Search,
  Undo2,
  X,
} from 'lucide-react';
import { backend } from '../lib/api';
import { useApp } from '../contexts/AppContext';
import {
  RIDER_TYPE_STYLES,
  computeAge,
  formatPoints,
  getCountryFlag,
  getTeamColor,
} from '../lib/riderUtils';
import {
  getPickNumberForBoardCell,
  getSnakeTurn,
  getUpcomingSnakeTurns,
} from '../lib/snakeDraft';
import { RiderAvatar } from '../components/RiderAvatar';
import {
  RIDER_TYPES,
  type LeagueSnapshot,
  type OnlineMember,
  type Rider,
  type RiderType,
} from '../types/domain';

type SortKey = 'prevPoints' | 'currPoints' | 'ageAsc' | 'name';

export function DraftRoomPage() {
  const { leagueId } = useParams<{ leagueId: string }>();
  const { user, riders, ridersById, backendMode, openRiderDrawer } = useApp();
  const navigate = useNavigate();

  const [snapshot, setSnapshot] = useState<LeagueSnapshot | null>(null);
  const [onlineMembers, setOnlineMembers] = useState<OnlineMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [workspaceTab, setWorkspaceTab] = useState<'pool' | 'board'>('pool');
  const [sideTab, setSideTab] = useState<'roster' | 'queue'>('roster');

  // Pool filters
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<RiderType | 'ALL'>('ALL');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('prevPoints');

  // Live pick countdown timer (seconds remaining when pickTimerSeconds is configured)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    if (!leagueId) return;
    try {
      const snap = await backend.getLeagueSnapshot(leagueId);
      setSnapshot(snap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load draft room');
    } finally {
      setLoading(false);
    }
  }, [leagueId]);

  useEffect(() => {
    void refresh();
    if (!leagueId) return;
    return backend.subscribeToLeague(leagueId, () => {
      void refresh();
    });
  }, [leagueId, refresh]);

  useEffect(() => {
    if (!leagueId || !user) return;
    return backend.subscribeToPresence(leagueId, user, setOnlineMembers);
  }, [leagueId, user]);

  // Live timer countdown tick
  useEffect(() => {
    const timerSecs = snapshot?.league.pickTimerSeconds ?? null;
    const turnStartedAt = snapshot?.league.turnStartedAt ?? null;
    if (!timerSecs || !turnStartedAt || snapshot?.league.status !== 'drafting') {
      setSecondsLeft(null);
      return;
    }

    const updateTick = () => {
      const elapsed = Math.floor((Date.now() - new Date(turnStartedAt).getTime()) / 1000);
      setSecondsLeft(Math.max(0, timerSecs - elapsed));
    };
    updateTick();
    const id = window.setInterval(updateTick, 1000);
    return () => window.clearInterval(id);
  }, [
    snapshot?.league.pickTimerSeconds,
    snapshot?.league.turnStartedAt,
    snapshot?.league.status,
  ]);

  const draftedRiderIds = useMemo(() => {
    return new Set((snapshot?.picks ?? []).map((p) => p.riderId));
  }, [snapshot?.picks]);

  const picksByNumber = useMemo(() => {
    const map = new Map<number, LeagueSnapshot['picks'][number]>();
    for (const p of snapshot?.picks ?? []) map.set(p.pickNumber, p);
    return map;
  }, [snapshot?.picks]);

  const uniqueTeams = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of riders) map.set(r.teamCode, r.teamName);
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [riders]);

  const availableRiders = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = riders.filter((r) => {
      if (draftedRiderIds.has(r.id)) return false;
      if (typeFilter !== 'ALL' && r.riderType !== typeFilter) return false;
      if (teamFilter !== 'ALL' && r.teamCode !== teamFilter) return false;
      if (
        q &&
        !r.fullName.toLowerCase().includes(q) &&
        !r.teamName.toLowerCase().includes(q) &&
        !r.teamCode.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'prevPoints') return b.uciPointsPrevSeason - a.uciPointsPrevSeason;
      if (sortBy === 'currPoints') return b.uciPointsCurrentSeason - a.uciPointsCurrentSeason;
      if (sortBy === 'ageAsc') {
        const ageA = computeAge(a.birthdate) ?? 99;
        const ageB = computeAge(b.birthdate) ?? 99;
        return ageA - ageB;
      }
      return a.fullName.localeCompare(b.fullName);
    });
  }, [riders, draftedRiderIds, query, typeFilter, teamFilter, sortBy]);

  const currentTurn = useMemo(() => {
    if (!snapshot || snapshot.league.status !== 'drafting') return null;
    return getSnakeTurn(
      snapshot.league.currentPickNumber,
      snapshot.teams,
      snapshot.league.rosterSize,
    );
  }, [snapshot]);

  const upcomingTurns = useMemo(() => {
    if (!snapshot || snapshot.league.status !== 'drafting') return [];
    return getUpcomingSnakeTurns(
      snapshot.league.currentPickNumber,
      snapshot.teams,
      snapshot.league.rosterSize,
      10,
    );
  }, [snapshot]);

  const myTeam = useMemo(
    () => snapshot?.teams.find((t) => t.userId === user?.id) ?? null,
    [snapshot?.teams, user?.id],
  );

  const myPicks = useMemo(() => {
    if (!snapshot || !myTeam) return [];
    return snapshot.picks
      .filter((p) => p.teamId === myTeam.id)
      .sort((a, b) => a.pickNumber - b.pickNumber);
  }, [snapshot, myTeam]);

  const myRosterArchetypes = useMemo(() => {
    const counts = new Map<RiderType, number>();
    for (const p of myPicks) {
      const r = ridersById.get(p.riderId);
      if (r) counts.set(r.riderType, (counts.get(r.riderType) ?? 0) + 1);
    }
    return counts;
  }, [myPicks, ridersById]);

  const isCommissioner = Boolean(snapshot && user && snapshot.league.commissionerId === user.id);
  const isMyTurn = Boolean(currentTurn?.team && user && currentTurn.team.userId === user.id);
  const canPickNow = Boolean(
    snapshot?.league.status === 'drafting' && (isMyTurn || isCommissioner),
  );

  async function handleDraftRider(rider: Rider) {
    if (!leagueId || !canPickNow || busy) return;
    setBusy(true);
    setError(null);
    try {
      await backend.submitDraftPick(leagueId, rider.id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit pick');
    } finally {
      setBusy(false);
    }
  }

  async function handleUndoLastPick() {
    if (!leagueId || !isCommissioner || busy) return;
    setBusy(true);
    setError(null);
    try {
      await backend.undoLastPick(leagueId);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to undo pick');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleQueue(riderId: number) {
    if (!snapshot || !myTeam) return;
    const current = snapshot.myQueueRiderIds;
    const next = current.includes(riderId)
      ? current.filter((id) => id !== riderId)
      : [...current, riderId];
    await backend.setDraftQueue(myTeam.id, next);
    await refresh();
  }

  async function handleSimDemoPick() {
    if (!leagueId || !backend.autoDraftNextPickDemo || busy) return;
    setBusy(true);
    setError(null);
    try {
      await backend.autoDraftNextPickDemo(leagueId);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auto-pick failed');
    } finally {
      setBusy(false);
    }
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

  const { league, teams, picks, myQueueRiderIds } = snapshot;
  const totalPicks = teams.length * league.rosterSize;
  const isDraftComplete = league.status === 'active' || league.status === 'completed';

  return (
    <div className="space-y-5">
      {/* Top Breadcrumb + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/leagues"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#6B6860] hover:text-[#141413]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Leagues
          </Link>
          <span className="text-stone-300">/</span>
          <h1 className="font-editorial text-2xl sm:text-3xl font-medium text-[#141413]">
            {league.name}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDraftComplete && (
            <button
              type="button"
              onClick={() => navigate(`/leagues/${league.id}`)}
              className="rounded-xl bg-[#141413] px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800 transition"
            >
              Go to 2027 Standings →
            </button>
          )}
          {backendMode === 'demo' && !isDraftComplete && isCommissioner && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSimDemoPick()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100 transition"
              title="Simulate the current manager picking the top available rider"
            >
              <FastForward className="h-3.5 w-3.5" />
              Sim Next Pick
            </button>
          )}
          {isCommissioner && picks.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleUndoLastPick()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7E5E0] bg-white px-3 py-2 text-xs font-medium text-[#6B6860] hover:text-[#141413] transition"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Undo Pick
            </button>
          )}
        </div>
      </div>

      {/* On the Clock & Snake Ticker Strip */}
      <div className="rounded-2xl border border-[#E7E5E0] bg-white p-4 sm:p-5">
        {isDraftComplete ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                Draft Complete
              </div>
              <div className="mt-0.5 text-lg font-semibold text-[#141413]">
                All {totalPicks} WorldTour riders have been drafted!
              </div>
            </div>
            <Link
              to={`/leagues/${league.id}`}
              className="rounded-xl bg-[#141413] px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 transition"
            >
              Open 2027 Season Tracker
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div
                  className={`flex h-12 w-12 flex-col items-center justify-center rounded-xl border font-mono-num ${
                    isMyTurn
                      ? 'border-amber-400 bg-amber-50 text-amber-950'
                      : 'border-[#E7E5E0] bg-[#FAF9F6] text-[#141413]'
                  }`}
                >
                  <span className="text-[10px] uppercase leading-none text-[#6B6860]">Rd</span>
                  <span className="text-lg font-bold leading-tight">
                    {currentTurn?.roundNumber ?? 1}
                  </span>
                </div>

                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        isMyTurn
                          ? 'bg-amber-400/25 text-amber-950'
                          : 'bg-stone-100 text-[#6B6860]'
                      }`}
                    >
                      {isMyTurn ? 'You Are On the Clock' : 'On the Clock'}
                    </span>
                    <span className="font-mono-num text-xs text-[#6B6860]">
                      Pick #{league.currentPickNumber} of {totalPicks} ·{' '}
                      {currentTurn?.direction === 'forward' ? 'Snake →' : '← Snake'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-lg font-semibold text-[#141413]">
                    {currentTurn?.team?.teamName}{' '}
                    <span className="text-sm font-normal text-[#6B6860]">
                      ({currentTurn?.team?.managerName})
                    </span>
                    {!isMyTurn && isCommissioner && (
                      <span className="ml-2 text-xs font-normal text-amber-800">
                        · Commissioner proxy pick enabled
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Timer or Async Indicator */}
              <div className="flex items-center gap-2 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-4 py-2">
                <Clock
                  className={`h-4 w-4 ${
                    secondsLeft !== null && secondsLeft <= 15
                      ? 'text-rose-600 animate-pulse'
                      : 'text-[#6B6860]'
                  }`}
                />
                {secondsLeft !== null ? (
                  <span
                    className={`font-mono-num text-lg font-semibold ${
                      secondsLeft <= 15 ? 'text-rose-600' : 'text-[#141413]'
                    }`}
                  >
                    {Math.floor(secondsLeft / 60)}:
                    {String(secondsLeft % 60).padStart(2, '0')}
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-[#141413]">
                    Async Mode · No Clock
                  </span>
                )}
              </div>
            </div>

            {/* Upcoming Snake Sequence Strip */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {upcomingTurns.map((turn, idx) => {
                const isMine = turn.team?.userId === user?.id;
                return (
                  <div
                    key={turn.pickNumber}
                    className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-xs ${
                      idx === 0
                        ? 'border-[#141413] bg-[#141413] text-white'
                        : isMine
                          ? 'border-amber-300 bg-amber-50/80 text-amber-950'
                          : 'border-[#E7E5E0] bg-[#FAF9F6] text-[#6B6860]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-mono-num text-[10px] opacity-80">
                      <span>#{turn.pickNumber}</span>
                      <span>R{turn.roundNumber}</span>
                    </div>
                    <div className="max-w-28 truncate font-medium">
                      {turn.team?.teamName ?? `Slot ${turn.draftSlot}`}
                    </div>
                  </div>
                );
              })}
            </div>
            {/* Active Managers Presence Strip */}
            <div className="flex flex-wrap items-center gap-2 border-t border-[#F0EEE9] pt-3">
              <span className="text-[11px] font-medium text-[#6B6860] mr-1">
                Active ({teams.filter((t) => onlineMembers.some((m) => m.userId === t.userId)).length}/{teams.length}):
              </span>
              {teams.map((t) => {
                const isOnline = onlineMembers.some((m) => m.userId === t.userId);
                const isOnClock = currentTurn?.team?.id === t.id;
                return (
                  <span
                    key={t.id}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] ${
                      isOnClock
                        ? 'border-amber-300 bg-amber-50 font-medium text-amber-950'
                        : 'border-[#E7E5E0] bg-[#FAF9F6] text-[#6B6860]'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        isOnline ? 'bg-emerald-500' : 'bg-stone-300'
                      }`}
                    />
                    <span>{t.managerName}</span>
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Available Pool OR Full Snake Board */}
        <div className="lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl border border-[#E7E5E0] bg-white p-1">
              <button
                type="button"
                onClick={() => setWorkspaceTab('pool')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  workspaceTab === 'pool'
                    ? 'bg-[#141413] text-white'
                    : 'text-[#6B6860] hover:text-[#141413]'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                Available Riders ({availableRiders.length})
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceTab('board')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  workspaceTab === 'board'
                    ? 'bg-[#141413] text-white'
                    : 'text-[#6B6860] hover:text-[#141413]'
                }`}
              >
                <Grid3X3 className="h-3.5 w-3.5" />
                Snake Draft Board ({picks.length}/{totalPicks})
              </button>
            </div>
          </div>

          {workspaceTab === 'pool' ? (
            <div className="rounded-2xl border border-[#E7E5E0] bg-white overflow-hidden">
              {/* Filter Bar */}
              <div className="grid gap-2.5 border-b border-[#E7E5E0] bg-[#FAF9F6] p-3 sm:grid-cols-12">
                <div className="relative sm:col-span-5">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6860]" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search WorldTour riders or teams..."
                    className="w-full rounded-xl border border-[#E7E5E0] bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-[#141413]"
                  />
                </div>
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as RiderType | 'ALL')}
                  className="sm:col-span-3 rounded-xl border border-[#E7E5E0] bg-white px-3 py-2 text-xs outline-none focus:border-[#141413]"
                >
                  <option value="ALL">All Rider Types</option>
                  {RIDER_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <select
                  value={teamFilter}
                  onChange={(e) => setTeamFilter(e.target.value)}
                  className="sm:col-span-2 rounded-xl border border-[#E7E5E0] bg-white px-2.5 py-2 text-xs outline-none focus:border-[#141413]"
                >
                  <option value="ALL">All 18 WT</option>
                  {uniqueTeams.map(([code]) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  className="sm:col-span-2 rounded-xl border border-[#E7E5E0] bg-white px-2.5 py-2 text-xs outline-none focus:border-[#141413]"
                >
                  <option value="prevPoints">2026 UCI</option>
                  <option value="currPoints">2027 UCI</option>
                  <option value="ageAsc">Youngest</option>
                  <option value="name">Name A–Z</option>
                </select>
              </div>

              {/* Riders Table */}
              <div className="max-h-[620px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-[#E7E5E0] bg-white text-[10px] uppercase tracking-wider text-[#6B6860]">
                    <tr>
                      <th className="px-4 py-2.5">Rider</th>
                      <th className="px-2 py-2.5 hidden sm:table-cell">Type</th>
                      <th className="px-2 py-2.5 text-center hidden md:table-cell">Age / Wt</th>
                      <th className="px-2 py-2.5 text-right">2026 UCI</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EEE9]">
                    {availableRiders.map((rider) => {
                      const teamColor = getTeamColor(rider.teamCode);
                      const age = computeAge(rider.birthdate);
                      const isQueued = myQueueRiderIds.includes(rider.id);

                      return (
                        <tr
                          key={rider.id}
                          className="hover:bg-[#FAF9F6] transition"
                        >
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                openRiderDrawer(
                                  rider.id,
                                  canPickNow
                                    ? {
                                        label: `Draft ${rider.fullName} (Pick #${league.currentPickNumber})`,
                                        disabled: busy,
                                        onClick: () => void handleDraftRider(rider),
                                      }
                                    : undefined,
                                )
                              }
                              className="flex items-center gap-3 text-left group"
                            >
                              <RiderAvatar rider={rider} size="sm" />
                              <div>
                                <div className="flex items-center gap-1.5 font-semibold text-[#141413] group-hover:underline">
                                  <span>{getCountryFlag(rider.nationality)}</span>
                                  <span>{rider.fullName}</span>
                                </div>
                                <div className="mt-0.5 flex items-center gap-1.5">
                                  <span
                                    className="rounded px-1.5 py-0.2 text-[10px] font-semibold border"
                                    style={{
                                      backgroundColor: teamColor.bg,
                                      color: teamColor.text,
                                      borderColor: teamColor.border,
                                    }}
                                  >
                                    {rider.teamCode}
                                  </span>
                                  <span className="text-[11px] text-[#6B6860] truncate max-w-44">
                                    {rider.teamName}
                                  </span>
                                </div>
                              </div>
                            </button>
                          </td>
                          <td className="px-2 py-2.5 hidden sm:table-cell">
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium ${RIDER_TYPE_STYLES[rider.riderType]}`}
                            >
                              {rider.riderType}
                            </span>
                          </td>
                          <td className="px-2 py-2.5 text-center font-mono-num text-[11px] text-[#6B6860] hidden md:table-cell">
                            {age ?? '—'}y · {rider.weightKg ? `${rider.weightKg}kg` : '—'}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono-num font-semibold text-[#141413]">
                            {formatPoints(rider.uciPointsPrevSeason)}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {myTeam && (
                                <button
                                  type="button"
                                  onClick={() => void handleToggleQueue(rider.id)}
                                  className={`rounded-lg border p-1.5 transition ${
                                    isQueued
                                      ? 'border-amber-300 bg-amber-50 text-amber-800'
                                      : 'border-[#E7E5E0] bg-white text-[#6B6860] hover:text-[#141413]'
                                  }`}
                                  title={isQueued ? 'Remove from watchlist' : 'Add to watchlist'}
                                >
                                  {isQueued ? (
                                    <BookmarkCheck className="h-3.5 w-3.5" />
                                  ) : (
                                    <Bookmark className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={!canPickNow || busy}
                                onClick={() => void handleDraftRider(rider)}
                                className="rounded-lg bg-[#141413] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-400 transition"
                              >
                                Draft
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            /* Full 30-Round Snake Draft Board Grid */
            <div className="rounded-2xl border border-[#E7E5E0] bg-white overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E7E5E0] bg-[#FAF9F6]">
                    <th className="sticky left-0 z-10 bg-[#FAF9F6] px-3 py-2.5 font-mono-num text-[10px] uppercase text-[#6B6860] w-16">
                      Rd
                    </th>
                    {teams.map((t) => (
                      <th key={t.id} className="min-w-36 px-3 py-2.5">
                        <div className="font-semibold text-[#141413] truncate">{t.teamName}</div>
                        <div className="text-[10px] font-normal text-[#6B6860]">
                          Slot #{t.draftSlot} · {t.managerName}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EEE9]">
                  {Array.from({ length: league.rosterSize }, (_, idx) => {
                    const round = idx + 1;
                    const dir = round % 2 === 1 ? 'forward' : 'reverse';
                    return (
                      <tr key={round}>
                        <td className="sticky left-0 z-10 bg-white px-3 py-2 font-mono-num text-[11px] font-semibold text-[#6B6860] border-r border-[#F0EEE9]">
                          <div className="flex items-center gap-1">
                            <span>R{round}</span>
                            {dir === 'forward' ? (
                              <ArrowRight className="h-3 w-3 text-stone-400" />
                            ) : (
                              <ArrowLeft className="h-3 w-3 text-stone-400" />
                            )}
                          </div>
                        </td>
                        {teams.map((t) => {
                          const cellPickNum = getPickNumberForBoardCell(
                            round,
                            t.draftSlot,
                            teams.length,
                          );
                          const pick = picksByNumber.get(cellPickNum);
                          const rider = pick ? ridersById.get(pick.riderId) : null;
                          const isActiveCell =
                            league.status === 'drafting' &&
                            cellPickNum === league.currentPickNumber;

                          return (
                            <td
                              key={t.id}
                              className={`px-2.5 py-2 align-top border-r border-[#F5F3EE] last:border-r-0 ${
                                isActiveCell ? 'bg-amber-50 ring-1 ring-inset ring-amber-400' : ''
                              }`}
                            >
                              {rider ? (
                                <button
                                  type="button"
                                  onClick={() => openRiderDrawer(rider.id)}
                                  className="w-full text-left group"
                                >
                                  <div className="flex items-center justify-between gap-1 text-[10px] text-[#6B6860] font-mono-num">
                                    <span>#{cellPickNum}</span>
                                    <span>{rider.teamCode}</span>
                                  </div>
                                  <div className="mt-0.5 font-medium text-[#141413] truncate group-hover:underline">
                                    {rider.fullName}
                                  </div>
                                </button>
                              ) : (
                                <div className="py-1 font-mono-num text-[10px] text-stone-400">
                                  #{cellPickNum} {isActiveCell ? '· On Clock' : ''}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Rail: My Roster & Private Watchlist Queue */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-2xl border border-[#E7E5E0] bg-white overflow-hidden">
            <div className="flex border-b border-[#E7E5E0] bg-[#FAF9F6] p-1">
              <button
                type="button"
                onClick={() => setSideTab('roster')}
                className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
                  sideTab === 'roster'
                    ? 'bg-white text-[#141413] shadow-xs'
                    : 'text-[#6B6860] hover:text-[#141413]'
                }`}
              >
                My Squad ({myPicks.length}/{league.rosterSize})
              </button>
              <button
                type="button"
                onClick={() => setSideTab('queue')}
                className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
                  sideTab === 'queue'
                    ? 'bg-white text-[#141413] shadow-xs'
                    : 'text-[#6B6860] hover:text-[#141413]'
                }`}
              >
                Watchlist ({myQueueRiderIds.length})
              </button>
            </div>

            {sideTab === 'roster' ? (
              <div className="p-4 space-y-3">
                {/* Archetype Balance Summary */}
                <div className="flex flex-wrap gap-1.5">
                  {RIDER_TYPES.map((type) => {
                    const count = myRosterArchetypes.get(type) ?? 0;
                    if (count === 0) return null;
                    return (
                      <span
                        key={type}
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${RIDER_TYPE_STYLES[type]}`}
                      >
                        {type}: {count}
                      </span>
                    );
                  })}
                </div>

                {myPicks.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#6B6860]">No riders drafted yet.</p>
                ) : (
                  <div className="max-h-[480px] overflow-y-auto divide-y divide-[#F0EEE9]">
                    {myPicks.map((p) => {
                      const r = ridersById.get(p.riderId);
                      if (!r) return null;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => openRiderDrawer(r.id)}
                          className="flex w-full items-center justify-between py-2.5 text-left hover:bg-[#FAF9F6] px-1 rounded transition"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono-num text-[10px] text-[#6B6860] w-7">
                              R{p.roundNumber}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#141413] truncate">
                                {r.fullName}
                              </div>
                              <div className="text-[10px] text-[#6B6860]">
                                {r.teamCode} · {r.riderType}
                              </div>
                            </div>
                          </div>
                          <span className="font-mono-num text-xs font-medium text-[#141413]">
                            {formatPoints(r.uciPointsPrevSeason)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4">
                {myQueueRiderIds.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#6B6860]">
                    Watchlist is empty and private to you.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {myQueueRiderIds.map((rid, idx) => {
                      const r = ridersById.get(rid);
                      if (!r) return null;
                      return (
                        <div
                          key={rid}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2"
                        >
                          <button
                            type="button"
                            onClick={() => openRiderDrawer(r.id)}
                            className="flex items-center gap-2 min-w-0 text-left"
                          >
                            <span className="font-mono-num text-[11px] font-semibold text-[#6B6860]">
                              {idx + 1}.
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#141413] truncate">
                                {r.fullName}
                              </div>
                              <div className="text-[10px] text-[#6B6860]">
                                {r.teamCode} · {formatPoints(r.uciPointsPrevSeason)} pts
                              </div>
                            </div>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            {canPickNow && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDraftRider(r)}
                                className="rounded-lg bg-[#141413] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-stone-800"
                              >
                                Pick
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleToggleQueue(rid)}
                              className="rounded-lg p-1 text-[#6B6860] hover:bg-stone-200"
                              aria-label="Remove from watchlist"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Recent Picks Feed */}
          <div className="rounded-2xl border border-[#E7E5E0] bg-white p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B6860] mb-3">
              Recent Draft Picks
            </h3>
            {picks.length === 0 ? (
              <p className="text-xs text-[#6B6860]">No picks yet.</p>
            ) : (
              <div className="space-y-2">
                {[...picks]
                  .reverse()
                  .slice(0, 6)
                  .map((p) => {
                    const rider = ridersById.get(p.riderId);
                    const team = teams.find((t) => t.id === p.teamId);
                    if (!rider || !team) return null;
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between text-xs border-b border-[#F5F3EE] pb-1.5 last:border-b-0"
                      >
                        <div className="min-w-0">
                          <span className="font-mono-num text-[10px] text-[#6B6860] mr-1.5">
                            #{p.pickNumber}
                          </span>
                          <button
                            type="button"
                            onClick={() => openRiderDrawer(rider.id)}
                            className="font-semibold text-[#141413] hover:underline"
                          >
                            {rider.fullName}
                          </button>
                        </div>
                        <span className="text-[11px] text-[#6B6860] truncate max-w-28">
                          {team.teamName}
                        </span>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
