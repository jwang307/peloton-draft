import { useState, type FormEvent } from 'react';
import { Trash2, X } from 'lucide-react';
import { backend } from '../lib/api';
import type { League, LeagueVisibility } from '../types/domain';
import { Select } from './Select';

const TIMER_OPTIONS = [
  { label: 'Async (no timer)', value: 'async' },
  { label: 'Live · 60s / pick', value: '60' },
  { label: 'Live · 90s / pick', value: '90' },
  { label: 'Live · 2m / pick', value: '120' },
  { label: 'Live · 5m / pick', value: '300' },
] as const;

interface LeagueSettingsModalProps {
  readonly league: League;
  readonly onClose: () => void;
  readonly onSaved: () => Promise<void> | void;
  readonly onDeleted: () => void;
}

export function LeagueSettingsModal({
  league,
  onClose,
  onSaved,
  onDeleted,
}: LeagueSettingsModalProps) {
  const [name, setName] = useState(league.name);
  const [visibility, setVisibility] = useState<LeagueVisibility>(league.visibility);
  const [timerChoice, setTimerChoice] = useState(
    league.pickTimerSeconds ? String(league.pickTimerSeconds) : 'async',
  );
  const [rosterSize, setRosterSize] = useState(league.rosterSize);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await backend.updateLeagueSettings(league.id, {
        name: name.trim(),
        visibility,
        pickTimerSeconds: timerChoice === 'async' ? null : Number(timerChoice),
        rosterSize: league.status === 'lobby' ? rosterSize : undefined,
      });
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    setBusy(true);
    setError(null);
    try {
      await backend.deleteLeague(league.id);
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete league');
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md rounded-2xl border border-[#E7E5E0] bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="font-editorial text-2xl font-medium text-[#141413]">League settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#6B6860] hover:bg-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#141413] mb-1">League name</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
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
                disabled={league.status !== 'lobby'}
                value={rosterSize}
                onChange={(e) => setRosterSize(Number(e.target.value))}
                className="w-full rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3.5 py-2.5 font-mono-num text-sm outline-none focus:border-[#141413] focus:bg-white disabled:opacity-50"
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
            <Select
              value={timerChoice}
              onChange={setTimerChoice}
              options={TIMER_OPTIONS}
              ariaLabel="Draft clock"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-[#141413] py-2.5 text-sm font-medium text-white hover:bg-stone-800 disabled:opacity-50 transition"
          >
            {busy ? 'Saving...' : 'Save changes'}
          </button>
        </form>

        <div className="mt-5 border-t border-[#E7E5E0] pt-4">
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete league
            </button>
          ) : (
            <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
              <span>Delete permanently?</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg px-2 py-1 text-rose-800 hover:bg-rose-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDelete()}
                  className="rounded-lg bg-rose-700 px-2.5 py-1 font-medium text-white hover:bg-rose-800"
                >
                  Confirm
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
