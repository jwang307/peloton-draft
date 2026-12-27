import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Clock,
  Globe,
  KeyRound,
  Lock,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { backend } from '../lib/api';
import { useApp } from '../contexts/AppContext';
import { formatPoints } from '../lib/riderUtils';
import type { LeagueSnapshot, LeagueVisibility } from '../types/domain';

const TIMER_OPTIONS = [
  { label: 'Async (no timer)', value: 'async' },
  { label: 'Live · 60s / pick', value: '60' },
  { label: 'Live · 90s / pick', value: '90' },
  { label: 'Live · 2m / pick', value: '120' },
  { label: 'Live · 5m / pick', value: '300' },
] as const;

export function LeaguesHubPage() {
  const { user, ridersById } = useApp();
  const navigate = useNavigate();

  const [tab, setTab] = useState<'mine' | 'public'>('mine');
  const [snapshots, setSnapshots] = useState<LeagueSnapshot[]>([]);
  const [publicLeagues, setPublicLeagues] = useState<LeagueSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [joiningPublicLeague, setJoiningPublicLeague] = useState<LeagueSnapshot | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [leagueName, setLeagueName] = useState('');
  const [teamName, setTeamName] = useState('');
  const [rosterSize, setRosterSize] = useState(30);
  const [timerChoice, setTimerChoice] = useState<string>('90');
  const [visibility, setVisibility] = useState<LeagueVisibility>('private');
  const [submitting, setSubmitting] = useState(false);

  const [inviteCode, setInviteCode] = useState('');
  const [joinTeamName, setJoinTeamName] = useState('');

  const loadLeagues = useCallback(async () => {
    setLoading(true);
    try {
      const [mine, pub] = await Promise.all([
        backend.listMyLeagues(),
        backend.listPublicLobbyLeagues(),
      ]);
      setSnapshots(mine);
      setPublicLeagues(pub);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load leagues');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLeagues();
  }, [loadLeagues]);

  async function handleCreateLeague(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const created = await backend.createLeague({
        name: leagueName,
        teamName,
        seasonYear: 2027,
        rosterSize,
        pickTimerSeconds: timerChoice === 'async' ? null : Number(timerChoice),
        visibility,
      });
      setShowCreate(false);
      setLeagueName('');
      setTeamName('');
      navigate(`/leagues/${created.id}/lobby`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create league');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleJoinLeague(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const joined = await backend.joinLeagueByCode(inviteCode, joinTeamName);
      setShowJoin(false);
      setInviteCode('');
      setJoinTeamName('');
      navigate(`/leagues/${joined.id}/lobby`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join league');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleJoinPublicSubmit(e: FormEvent) {
    e.preventDefault();
    if (!joiningPublicLeague) return;
    setSubmitting(true);
    setError(null);
    try {
      const joined = await backend.joinPublicLeague(joiningPublicLeague.league.id, joinTeamName);
      setJoiningPublicLeague(null);
      setJoinTeamName('');
      navigate(`/leagues/${joined.id}/lobby`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join public league');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteLeague(leagueId: string) {
    setError(null);
    try {
      await backend.deleteLeague(leagueId);
      setDeletingId(null);
      await loadLeagues();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete league');
    }
  }

  function getTeamSeasonPoints(snap: LeagueSnapshot, teamId: string): number {
    return snap.picks
      .filter((p) => p.teamId === teamId)
      .reduce((sum, p) => sum + (ridersById.get(p.riderId)?.uciPointsCurrentSeason ?? 0), 0);
  }

  const openPublicLeagues = publicLeagues.filter(
    (pub) => !snapshots.some((mine) => mine.league.id === pub.league.id),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <h1 className="font-editorial text-3xl sm:text-4xl font-medium text-[#141413]">
            Leagues
          </h1>

          <div className="inline-flex rounded-xl border border-[#E7E5E0] bg-white p-1">
            <button
              type="button"
              onClick={() => setTab('mine')}
              className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                tab === 'mine' ? 'bg-[#141413] text-white' : 'text-[#6B6860] hover:text-[#141413]'
              }`}
            >
              My leagues ({snapshots.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('public')}
              className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                tab === 'public' ? 'bg-[#141413] text-white' : 'text-[#6B6860] hover:text-[#141413]'
              }`}
            >
              Public ({openPublicLeagues.length})
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setShowJoin(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7E5E0] bg-white px-3.5 py-2 text-sm font-medium text-[#141413] hover:border-stone-300 transition"
          >
            <KeyRound className="h-4 w-4 text-[#6B6860]" />
            Join by code
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#141413] px-3.5 py-2 text-sm font-medium text-white hover:bg-stone-800 transition"
          >
            <Plus className="h-4 w-4" />
            New league
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-2xl border border-[#E7E5E0] bg-white" />
          ))}
        </div>
      ) : tab === 'public' ? (
        openPublicLeagues.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D6D3CB] bg-white p-10 text-center text-sm text-[#6B6860]">
            No open public lobbies right now. Create a public league to let anyone join.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {openPublicLeagues.map((snap) => (
              <div
                key={snap.league.id}
                className="flex flex-col justify-between rounded-2xl border border-[#E7E5E0] bg-white p-5"
              >
                <div>
                  <div className="flex items-center gap-2 text-[11px] text-[#6B6860]">
                    <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-medium text-sky-900">
                      <Globe className="h-3 w-3" /> Public lobby
                    </span>
                    <span className="font-mono-num">{snap.league.rosterSize} riders</span>
                  </div>
                  <h2 className="mt-2 font-editorial text-2xl font-medium text-[#141413]">
                    {snap.league.name}
                  </h2>
                  <div className="mt-2 flex items-center gap-4 text-xs text-[#6B6860]">
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" /> {snap.teams.length} teams
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {snap.league.pickTimerSeconds ? `${snap.league.pickTimerSeconds}s` : 'Async'}
                    </span>
                  </div>
                </div>

                <div className="mt-5 flex justify-end border-t border-[#F0EEE9] pt-3.5">
                  <button
                    type="button"
                    onClick={() => {
                      setJoinTeamName('');
                      setJoiningPublicLeague(snap);
                    }}
                    className="rounded-xl bg-[#141413] px-4 py-2 text-xs font-medium text-white hover:bg-stone-800 transition"
                  >
                    Join league
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : snapshots.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D6D3CB] bg-white p-10 text-center space-y-4">
          <p className="text-sm text-[#6B6860]">No leagues yet.</p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="rounded-xl bg-[#141413] px-4 py-2 text-sm font-medium text-white hover:bg-stone-800 transition"
          >
            Create league
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {snapshots.map((snap) => {
            const { league, teams, picks } = snap;
            const myTeam = teams.find((t) => t.userId === user?.id);
            const isCommissioner = user?.id === league.commissionerId;
            const totalPicks = teams.length * league.rosterSize;
            const myPoints = myTeam ? getTeamSeasonPoints(snap, myTeam.id) : 0;

            const targetUrl =
              league.status === 'lobby'
                ? `/leagues/${league.id}/lobby`
                : league.status === 'drafting'
                  ? `/leagues/${league.id}/draft`
                  : `/leagues/${league.id}`;

            const statusBadge =
              league.status === 'drafting'
                ? 'bg-amber-50 text-amber-900 border-amber-200'
                : league.status === 'active'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-stone-100 text-stone-700 border-stone-200';

            return (
              <div
                key={league.id}
                className="flex flex-col justify-between rounded-2xl border border-[#E7E5E0] bg-white p-5 hover:border-[#141413]/35 transition"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusBadge}`}
                        >
                          {league.status === 'drafting'
                            ? 'Drafting'
                            : league.status === 'active'
                              ? '2027 Season'
                              : 'Lobby'}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#6B6860]">
                          {league.visibility === 'public' ? (
                            <>
                              <Globe className="h-3 w-3" /> Public
                            </>
                          ) : (
                            <>
                              <Lock className="h-3 w-3" /> Private
                            </>
                          )}
                        </span>
                        <span className="font-mono-num text-[11px] text-[#6B6860]">
                          {league.rosterSize} riders
                        </span>
                      </div>
                      <Link to={targetUrl} className="block mt-2">
                        <h2 className="font-editorial text-2xl font-medium text-[#141413] hover:underline decoration-1 underline-offset-4">
                          {league.name}
                        </h2>
                      </Link>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="rounded-lg bg-[#FAF9F6] border border-[#E7E5E0] px-2 py-1 font-mono-num text-[11px] font-medium text-[#6B6860]">
                        {league.inviteCode}
                      </span>
                      {isCommissioner && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeletingId(deletingId === league.id ? null : league.id)
                          }
                          className="rounded-lg p-1.5 text-[#6B6860] hover:bg-rose-50 hover:text-rose-700 transition"
                          title="Delete league"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {deletingId === league.id && (
                    <div className="mt-3 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                      <span>Delete this league permanently?</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDeletingId(null)}
                          className="rounded-lg px-2 py-1 text-rose-800 hover:bg-rose-100"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteLeague(league.id)}
                          className="rounded-lg bg-rose-700 px-2.5 py-1 font-medium text-white hover:bg-rose-800"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-[#6B6860]">
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" />
                      {teams.length} teams
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {league.pickTimerSeconds ? `${league.pickTimerSeconds}s` : 'Async'}
                    </span>
                    {myTeam && <span className="text-[#141413] font-medium">{myTeam.teamName}</span>}
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[#F0EEE9] pt-3.5">
                  {league.status === 'active' ? (
                    <span className="font-mono-num text-sm font-semibold text-[#141413]">
                      {formatPoints(myPoints)}{' '}
                      <span className="text-xs font-normal text-[#6B6860]">2027 UCI pts</span>
                    </span>
                  ) : league.status === 'drafting' ? (
                    <span className="font-mono-num text-xs text-[#6B6860]">
                      Pick {picks.length} / {totalPicks}
                    </span>
                  ) : (
                    <span className="text-xs text-[#6B6860]">Lobby open</span>
                  )}

                  <Link
                    to={targetUrl}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#141413] hover:underline"
                  >
                    {league.status === 'drafting'
                      ? 'Draft'
                      : league.status === 'active'
                        ? 'Standings'
                        : 'Lobby'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create League Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-[#E7E5E0] bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-2xl font-medium text-[#141413]">New league</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg p-1 text-[#6B6860] hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateLeague} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">League name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={leagueName}
                  onChange={(e) => setLeagueName(e.target.value)}
                  placeholder="2027 WorldTour Draft"
                  className="w-full rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3.5 py-2.5 text-sm outline-none focus:border-[#141413] focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">
                  Your team name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="Ventoux CC"
                  className="w-full rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3.5 py-2.5 text-sm outline-none focus:border-[#141413] focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#141413] mb-1">
                    Riders / team
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={30}
                    value={rosterSize}
                    onChange={(e) => setRosterSize(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3.5 py-2.5 font-mono-num text-sm outline-none focus:border-[#141413] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#141413] mb-1">Visibility</label>
                  <div className="grid grid-cols-2 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-1">
                    <button
                      type="button"
                      onClick={() => setVisibility('private')}
                      className={`rounded-lg py-1.5 text-xs font-medium transition ${
                        visibility === 'private'
                          ? 'bg-white text-[#141413] shadow-xs'
                          : 'text-[#6B6860]'
                      }`}
                    >
                      Private
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisibility('public')}
                      className={`rounded-lg py-1.5 text-xs font-medium transition ${
                        visibility === 'public'
                          ? 'bg-white text-[#141413] shadow-xs'
                          : 'text-[#6B6860]'
                      }`}
                    >
                      Public
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">Draft clock</label>
                <select
                  value={timerChoice}
                  onChange={(e) => setTimerChoice(e.target.value)}
                  className="w-full rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3.5 py-2.5 text-sm outline-none focus:border-[#141413] focus:bg-white"
                >
                  {TIMER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#141413] py-2.5 text-sm font-medium text-white hover:bg-stone-800 disabled:opacity-50 transition"
              >
                {submitting ? 'Creating...' : 'Create league'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Join by Invite Code Modal */}
      {showJoin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-[#E7E5E0] bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-2xl font-medium text-[#141413]">Join league</h2>
              <button
                type="button"
                onClick={() => setShowJoin(false)}
                className="rounded-lg p-1 text-[#6B6860] hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleJoinLeague} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">Invite code</label>
                <input
                  type="text"
                  required
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="TOUR2027"
                  className="w-full rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3.5 py-2.5 font-mono-num text-sm uppercase tracking-wider outline-none focus:border-[#141413] focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">
                  Your team name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={joinTeamName}
                  onChange={(e) => setJoinTeamName(e.target.value)}
                  placeholder="Stelvio CC"
                  className="w-full rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3.5 py-2.5 text-sm outline-none focus:border-[#141413] focus:bg-white"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#141413] py-2.5 text-sm font-medium text-white hover:bg-stone-800 disabled:opacity-50 transition"
              >
                {submitting ? 'Joining...' : 'Join lobby'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Join Public League Modal */}
      {joiningPublicLeague && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-[#E7E5E0] bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-2xl font-medium text-[#141413]">
                Join {joiningPublicLeague.league.name}
              </h2>
              <button
                type="button"
                onClick={() => setJoiningPublicLeague(null)}
                className="rounded-lg p-1 text-[#6B6860] hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleJoinPublicSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">
                  Your team name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={joinTeamName}
                  onChange={(e) => setJoinTeamName(e.target.value)}
                  placeholder="Stelvio CC"
                  className="w-full rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3.5 py-2.5 text-sm outline-none focus:border-[#141413] focus:bg-white"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#141413] py-2.5 text-sm font-medium text-white hover:bg-stone-800 disabled:opacity-50 transition"
              >
                {submitting ? 'Joining...' : 'Join public lobby'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
