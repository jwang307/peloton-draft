import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Globe,
  Lock,
  Pencil,
  Play,
  Settings,
  Shuffle,
} from 'lucide-react';
import { backend } from '../lib/api';
import { useApp } from '../contexts/AppContext';
import { LeagueSettingsModal } from '../components/LeagueSettingsModal';
import type { LeagueSnapshot, OnlineMember } from '../types/domain';

export function LeagueLobbyPage() {
  const { leagueId } = useParams<{ leagueId: string }>();
  const { user } = useApp();
  const navigate = useNavigate();

  const [snapshot, setSnapshot] = useState<LeagueSnapshot | null>(null);
  const [onlineMembers, setOnlineMembers] = useState<OnlineMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [draftTeamName, setDraftTeamName] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!leagueId) return;
    try {
      const snap = await backend.getLeagueSnapshot(leagueId);
      setSnapshot(snap);
      if (snap.league.status === 'drafting') {
        navigate(`/leagues/${leagueId}/draft`, { replace: true });
      } else if (snap.league.status === 'active') {
        navigate(`/leagues/${leagueId}`, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load lobby');
    } finally {
      setLoading(false);
    }
  }, [leagueId, navigate]);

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

  async function handleCopyCode() {
    if (!snapshot) return;
    await navigator.clipboard.writeText(snapshot.league.inviteCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleRandomize() {
    if (!leagueId) return;
    setBusy(true);
    setError(null);
    try {
      await backend.randomizeDraftOrder(leagueId);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not randomize order');
    } finally {
      setBusy(false);
    }
  }

  async function handleStartDraft() {
    if (!leagueId) return;
    setBusy(true);
    setError(null);
    try {
      await backend.startDraft(leagueId);
      navigate(`/leagues/${leagueId}/draft`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start draft');
    } finally {
      setBusy(false);
    }
  }

  async function handleLeaveLeague() {
    if (!leagueId) return;
    setBusy(true);
    try {
      await backend.leaveLeague(leagueId);
      navigate('/leagues');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not leave league');
      setBusy(false);
    }
  }

  async function handleRenameTeam(e: FormEvent, teamId: string) {
    e.preventDefault();
    if (!draftTeamName.trim()) return;
    setBusy(true);
    try {
      await backend.renameMyTeam(teamId, draftTeamName.trim());
      setEditingTeamId(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename team');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <div className="h-64 animate-pulse rounded-2xl border border-[#E7E5E0] bg-white" />;
  }

  if (!snapshot) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        {error ?? 'League not found.'}
      </div>
    );
  }

  const { league, teams } = snapshot;
  const isCommissioner = user?.id === league.commissionerId;
  const onlineUserIds = new Set(onlineMembers.map((m) => m.userId));
  const onlineTeamCount = teams.filter((t) => onlineUserIds.has(t.userId)).length;

  return (
    <div className="space-y-6">
      <Link
        to="/leagues"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B6860] hover:text-[#141413]"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Leagues
      </Link>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B6860]">
            <span>{league.seasonYear} WorldTour</span>
            <span>·</span>
            <span>{league.rosterSize} riders</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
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
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {league.pickTimerSeconds ? `${league.pickTimerSeconds}s clock` : 'Async'}
            </span>
          </div>
          <h1 className="mt-1 font-editorial text-3xl sm:text-4xl font-medium text-[#141413]">
            {league.name}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isCommissioner && (
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7E5E0] bg-white px-3.5 py-2.5 text-xs font-medium text-[#141413] hover:border-stone-300 transition"
            >
              <Settings className="h-3.5 w-3.5 text-[#6B6860]" />
              Settings
            </button>
          )}

          <div className="flex items-center gap-2 rounded-xl border border-[#E7E5E0] bg-white px-4 py-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#6B6860]">Invite code</div>
              <div className="font-mono-num text-base font-semibold tracking-wider text-[#141413]">
                {league.inviteCode}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="ml-2 rounded-lg border border-[#E7E5E0] p-1.5 text-[#6B6860] hover:text-[#141413]"
              title="Copy invite code"
            >
              {copied ? (
                <Check className="h-4 w-4 text-emerald-600" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8 rounded-2xl border border-[#E7E5E0] bg-white p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <h2 className="text-xs font-medium uppercase tracking-wider text-[#6B6860]">
                Draft order ({teams.length})
              </h2>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {onlineTeamCount}/{teams.length} active
              </span>
            </div>

            {isCommissioner && teams.length >= 2 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRandomize()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E5E0] px-3 py-1.5 text-xs font-medium text-[#141413] hover:bg-stone-50"
              >
                <Shuffle className="h-3.5 w-3.5" />
                Shuffle
              </button>
            )}
          </div>

          <div className="divide-y divide-[#F0EEE9]">
            {teams.map((t) => {
              const isOnline = onlineUserIds.has(t.userId);
              const isMine = t.userId === user?.id;
              return (
                <div key={t.id} className="flex items-center justify-between py-3 gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FAF9F6] border border-[#E7E5E0] font-mono-num text-xs font-semibold text-[#141413]">
                      {t.draftSlot}
                    </span>
                    <div className="min-w-0">
                      {editingTeamId === t.id ? (
                        <form
                          onSubmit={(e) => void handleRenameTeam(e, t.id)}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={60}
                            value={draftTeamName}
                            onChange={(e) => setDraftTeamName(e.target.value)}
                            className="rounded-lg border border-[#141413] bg-white px-2.5 py-1 text-sm outline-none"
                            autoFocus
                          />
                          <button
                            type="submit"
                            disabled={busy}
                            className="rounded-lg bg-[#141413] p-1.5 text-white hover:bg-stone-800"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-2 text-sm font-medium text-[#141413]">
                          <span className="truncate">{t.teamName}</span>
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              isOnline ? 'bg-emerald-500' : 'bg-stone-300'
                            }`}
                            title={isOnline ? 'Online in lobby' : 'Offline'}
                          />
                          {isMine && (
                            <button
                              type="button"
                              onClick={() => {
                                setDraftTeamName(t.teamName);
                                setEditingTeamId(t.id);
                              }}
                              className="rounded p-1 text-[#6B6860] hover:bg-stone-100 hover:text-[#141413]"
                              title="Rename your team"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                      <div className="text-xs text-[#6B6860]">
                        {t.managerName} · {isOnline ? 'Online' : 'Offline'}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono-num text-xs text-[#6B6860] shrink-0">
                    Pick #{t.draftSlot}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-2xl border border-[#E7E5E0] bg-white p-5 space-y-3">
            {isCommissioner ? (
              <button
                type="button"
                disabled={busy || teams.length < 2}
                onClick={() => void handleStartDraft()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#141413] px-4 py-3 text-sm font-medium text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-300 transition"
              >
                <Play className="h-4 w-4" />
                {teams.length < 2 ? 'Need at least 2 teams' : 'Start snake draft'}
              </button>
            ) : (
              <>
                <p className="text-xs text-[#6B6860]">
                  Waiting for commissioner to start the draft.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleLeaveLeague()}
                  className="w-full rounded-xl border border-[#E7E5E0] py-2 text-xs font-medium text-[#6B6860] hover:text-rose-700 hover:border-rose-200 transition"
                >
                  Leave lobby
                </button>
              </>
            )}
          </div>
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
