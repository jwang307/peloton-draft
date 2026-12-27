import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Scale,
  Trophy,
  User,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import {
  RIDER_TYPE_STYLES,
  computeAge,
  formatPoints,
  getCountryFlag,
  getTeamColor,
} from '../lib/riderUtils';
import type { RaceResult } from '../types/domain';
import { RiderAvatar } from './RiderAvatar';

const UCI_BREAKDOWN_PRIMARY = [
  { key: 'stageRaces', label: 'Stage races (UCI)' },
  { key: 'oneDayRaces', label: 'One-day races (UCI)' },
] as const;

const UCI_BREAKDOWN_TIERS = [
  { key: 'grandTours', label: 'Grand Tours' },
  { key: 'worldTourOneDay', label: 'WorldTour classics' },
  { key: 'championshipsAndTt', label: 'Championships & ITT' },
  { key: 'proSeriesAndOther', label: 'ProSeries & other' },
] as const;

interface AggregatedEvent {
  readonly key: string;
  readonly season: number;
  readonly latestDate: string;
  readonly raceName: string;
  readonly raceClass: string;
  readonly totalPoints: number;
  readonly headlinePosition: string;
  readonly stages: RaceResult[];
}

function aggregateResultsByEvent(results: readonly RaceResult[]): AggregatedEvent[] {
  // First deduplicate by (season, raceName, stageLabel) defensively, then roll up per (season, raceName)
  const stageMap = new Map<string, RaceResult>();
  for (const r of results) {
    const sKey = `${r.season}::${r.raceName}::${r.stageLabel}`;
    const prev = stageMap.get(sKey);
    if (!prev) {
      stageMap.set(sKey, { ...r });
    } else {
      stageMap.set(sKey, {
        ...prev,
        uciPoints: prev.uciPoints + r.uciPoints,
        raceDate: r.raceDate > prev.raceDate ? r.raceDate : prev.raceDate,
        position: r.uciPoints > prev.uciPoints ? r.position : prev.position,
      });
    }
  }

  const eventMap = new Map<string, { event: AggregatedEvent; stages: RaceResult[] }>();
  for (const stage of stageMap.values()) {
    const eKey = `${stage.season}::${stage.raceName}`;
    const existing = eventMap.get(eKey);
    if (!existing) {
      eventMap.set(eKey, {
        event: {
          key: eKey,
          season: stage.season,
          latestDate: stage.raceDate,
          raceName: stage.raceName,
          raceClass: stage.raceClass,
          totalPoints: stage.uciPoints,
          headlinePosition: stage.position,
          stages: [],
        },
        stages: [stage],
      });
    } else {
      existing.stages.push(stage);
      const latestDate =
        stage.raceDate > existing.event.latestDate ? stage.raceDate : existing.event.latestDate;
      existing.event = {
        ...existing.event,
        latestDate,
        totalPoints: existing.event.totalPoints + stage.uciPoints,
      };
    }
  }

  const out: AggregatedEvent[] = [];
  for (const { event, stages } of eventMap.values()) {
    stages.sort((a, b) => b.raceDate.localeCompare(a.raceDate) || b.uciPoints - a.uciPoints);
    const gcRow = stages.find(
      (s) =>
        s.stageLabel.toLowerCase().includes('final') ||
        s.stageLabel.toLowerCase() === 'gc' ||
        s.stageLabel.toLowerCase() === 'one-day',
    );
    const topStage = stages[0];
    out.push({
      ...event,
      headlinePosition: gcRow?.position ?? topStage?.position ?? '-',
      stages,
    });
  }

  return out.sort(
    (a, b) => b.latestDate.localeCompare(a.latestDate) || b.totalPoints - a.totalPoints,
  );
}

export function RiderDrawer() {
  const { inspectedRider, inspectedAction, closeRiderDrawer } = useApp();
  const [tab, setTab] = useState<'results' | 'schedule'>('results');
  const [seasonFilter, setSeasonFilter] = useState<'2026' | '2027' | 'all'>('2026');
  const [expandedEvents, setExpandedEvents] = useState<Set<string>>(new Set());

  useEffect(() => {
    setTab('results');
    setSeasonFilter('2026');
    setExpandedEvents(new Set());
  }, [inspectedRider?.id]);

  useEffect(() => {
    if (!inspectedRider) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRiderDrawer();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedRider, closeRiderDrawer]);

  const aggregatedEvents = useMemo(() => {
    if (!inspectedRider) return [];
    const filtered = inspectedRider.results.filter((r) =>
      seasonFilter === 'all' ? true : String(r.season) === seasonFilter,
    );
    return aggregateResultsByEvent(filtered);
  }, [inspectedRider, seasonFilter]);

  function toggleEvent(key: string) {
    setExpandedEvents((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  if (!inspectedRider) return null;

  const age = computeAge(inspectedRider.birthdate);
  const teamColor = getTeamColor(inspectedRider.teamCode);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]">
      <div className="fixed inset-0" onClick={closeRiderDrawer} aria-hidden="true" />

      <aside className="relative z-10 flex h-full w-full max-w-lg flex-col bg-[#FAF9F6] shadow-2xl border-l border-[#E7E5E0]">
        <div className="uci-rainbow-bar h-1 w-full shrink-0" />

        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E7E5E0] bg-white px-6 py-5">
          <div className="flex items-center gap-4">
            <RiderAvatar rider={inspectedRider} size="lg" />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg" title={inspectedRider.nationality}>
                  {getCountryFlag(inspectedRider.nationality)}
                </span>
                <h2 className="font-editorial text-2xl font-medium leading-tight text-[#141413]">
                  {inspectedRider.fullName}
                </h2>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span
                  className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold tracking-wide border"
                  style={{
                    backgroundColor: teamColor.bg,
                    color: teamColor.text,
                    borderColor: teamColor.border,
                  }}
                >
                  {inspectedRider.teamCode}
                </span>
                <span className="text-xs text-[#6B6860]">{inspectedRider.teamName}</span>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${RIDER_TYPE_STYLES[inspectedRider.riderType]}`}
                >
                  {inspectedRider.riderType}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={closeRiderDrawer}
            className="rounded-lg p-1.5 text-[#6B6860] hover:bg-stone-100 hover:text-[#141413] transition"
            aria-label="Close rider details"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Biometrics & Official UCI Points */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[#E7E5E0] bg-white p-3">
              <div className="text-[11px] text-[#6B6860]">2027 UCI pts</div>
              <div className="mt-1 font-mono-num text-xl font-semibold text-[#141413]">
                {formatPoints(inspectedRider.uciPointsCurrentSeason)}
              </div>
            </div>
            <div className="rounded-xl border border-[#E7E5E0] bg-white p-3">
              <div className="text-[11px] text-[#6B6860]">2026 UCI pts</div>
              <div className="mt-1 font-mono-num text-xl font-semibold text-[#141413]">
                {formatPoints(inspectedRider.uciPointsPrevSeason)}
              </div>
              {inspectedRider.uciRank && (
                <div className="text-[10px] font-mono-num text-[#6B6860]">
                  UCI #{inspectedRider.uciRank}
                </div>
              )}
            </div>
            <div className="rounded-xl border border-[#E7E5E0] bg-white p-3">
              <div className="flex items-center gap-1 text-[11px] text-[#6B6860]">
                <User className="h-3 w-3" /> Age
              </div>
              <div className="mt-1 font-mono-num text-xl font-semibold text-[#141413]">
                {age ?? '—'}
              </div>
              {inspectedRider.birthdate && (
                <div className="text-[10px] font-mono-num text-[#6B6860]">
                  {inspectedRider.birthdate}
                </div>
              )}
            </div>
            <div className="rounded-xl border border-[#E7E5E0] bg-white p-3">
              <div className="flex items-center gap-1 text-[11px] text-[#6B6860]">
                <Scale className="h-3 w-3" /> Weight
              </div>
              <div className="mt-1 font-mono-num text-xl font-semibold text-[#141413]">
                {inspectedRider.weightKg ? `${inspectedRider.weightKg} kg` : '—'}
              </div>
              {inspectedRider.heightCm && (
                <div className="text-[10px] font-mono-num text-[#6B6860]">
                  {inspectedRider.heightCm} cm
                </div>
              )}
            </div>
          </div>

          {/* Official UCI Points Breakdown + Verification Links */}
          <section className="rounded-xl border border-[#E7E5E0] bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-xs font-medium text-[#6B6860]">
                Official 2026 UCI points breakdown
              </h3>
              <div className="flex items-center gap-3">
                {inspectedRider.uciProfileUrl && (
                  <a
                    href={inspectedRider.uciProfileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#141413] hover:underline"
                  >
                    UCI DataRide <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <a
                  href={`https://www.procyclingstats.com/rider/${inspectedRider.pcsSlug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#6B6860] hover:text-[#141413]"
                >
                  PCS <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            {inspectedRider.uciBreakdown ? (
              <div className="space-y-3">
                {/* Official UCI Stage Race (#236) vs One-Day (#237) split */}
                <div className="space-y-2">
                  {UCI_BREAKDOWN_PRIMARY.map(({ key, label }) => {
                    const pts = inspectedRider.uciBreakdown![key];
                    const total = Math.max(
                      1,
                      inspectedRider.uciBreakdown!.stageRaces +
                        inspectedRider.uciBreakdown!.oneDayRaces,
                    );
                    const pct = Math.round((pts / total) * 100);
                    return (
                      <div key={key} className="flex items-center gap-3">
                        <span className="w-36 text-xs text-[#6B6860]">{label}</span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-100">
                          <div
                            className="h-full rounded-full bg-[#141413]"
                            style={{ width: `${pts > 0 ? Math.max(3, pct) : 0}%` }}
                          />
                        </div>
                        <span className="w-20 text-right font-mono-num text-xs font-medium text-[#141413]">
                          {formatPoints(pts)} pts
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Competition tier breakdown when race-by-race results are synced */}
                {inspectedRider.results.some((r) => r.season === 2026) && (
                  <div className="border-t border-[#F0EEE9] pt-3 space-y-2">
                    {UCI_BREAKDOWN_TIERS.map(({ key, label }) => {
                      const pts = inspectedRider.uciBreakdown![key];
                      const denom = Math.max(1, inspectedRider.uciPointsPrevSeason);
                      const pct = Math.min(100, Math.round((pts / denom) * 100));
                      return (
                        <div key={key} className="flex items-center gap-3">
                          <span className="w-36 text-[11px] text-[#6B6860]">{label}</span>
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-100">
                            <div
                              className="h-full rounded-full bg-stone-500"
                              style={{ width: `${pts > 0 ? Math.max(2, pct) : 0}%` }}
                            />
                          </div>
                          <span className="w-20 text-right font-mono-num text-[11px] text-[#6B6860]">
                            {formatPoints(pts)} pts
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#6B6860]">
                Official UCI discipline breakdown will populate on the next sync.
              </p>
            )}
          </section>

          {/* Tabs: Results vs Upcoming Schedule */}
          <div>
            <div className="flex gap-5 border-b border-[#E7E5E0]">
              <button
                type="button"
                onClick={() => setTab('results')}
                className={`flex items-center gap-1.5 border-b-2 pb-2.5 text-sm font-medium transition ${
                  tab === 'results'
                    ? 'border-[#141413] text-[#141413]'
                    : 'border-transparent text-[#6B6860] hover:text-[#141413]'
                }`}
              >
                <Trophy className="h-3.5 w-3.5" />
                UCI results ({aggregatedEvents.length} events)
              </button>
              <button
                type="button"
                onClick={() => setTab('schedule')}
                className={`flex items-center gap-1.5 border-b-2 pb-2.5 text-sm font-medium transition ${
                  tab === 'schedule'
                    ? 'border-[#141413] text-[#141413]'
                    : 'border-transparent text-[#6B6860] hover:text-[#141413]'
                }`}
              >
                <Calendar className="h-3.5 w-3.5" />
                2027 schedule ({inspectedRider.upcomingRaces.length})
              </button>
            </div>

            {tab === 'results' ? (
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {(['2026', '2027', 'all'] as const).map((yr) => (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => setSeasonFilter(yr)}
                        className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                          seasonFilter === yr
                            ? 'bg-[#141413] text-white'
                            : 'bg-white border border-[#E7E5E0] text-[#6B6860] hover:text-[#141413]'
                        }`}
                      >
                        {yr === 'all' ? 'All' : yr}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] text-[#6B6860]">Summed per race event</span>
                </div>

                {aggregatedEvents.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#D6D3CB] bg-white p-5 text-center text-xs text-[#6B6860]">
                    {seasonFilter === '2027'
                      ? 'No 2027 UCI races completed yet.'
                      : 'No official UCI result rows synced for this rider yet.'}
                  </p>
                ) : (
                  <div className="overflow-hidden rounded-xl border border-[#E7E5E0] bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E7E5E0] bg-[#FAF9F6] text-[10px] uppercase tracking-wider text-[#6B6860]">
                        <tr>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Event</th>
                          <th className="px-3 py-2 text-center">Pos</th>
                          <th className="px-3 py-2 text-right">UCI</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0EEE9]">
                        {aggregatedEvents.map((ev) => {
                          const expandable = ev.stages.length > 1;
                          const isExpanded = expandedEvents.has(ev.key);
                          const posBadge =
                            ev.headlinePosition === '1'
                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                              : ev.headlinePosition === '2'
                                ? 'bg-stone-200 text-stone-800 border-stone-300'
                                : ev.headlinePosition === '3'
                                  ? 'bg-orange-100 text-orange-900 border-orange-300'
                                  : 'bg-stone-50 text-stone-700 border-stone-200';

                          return (
                            <Fragment key={ev.key}>
                              <tr
                                onClick={expandable ? () => toggleEvent(ev.key) : undefined}
                                className={`hover:bg-[#FAF9F6] ${expandable ? 'cursor-pointer' : ''}`}
                              >
                                <td className="px-3 py-2.5 font-mono-num text-[11px] text-[#6B6860] whitespace-nowrap">
                                  {ev.latestDate}
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="flex items-center gap-1 font-medium text-[#141413]">
                                    {expandable &&
                                      (isExpanded ? (
                                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#6B6860]" />
                                      ) : (
                                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#6B6860]" />
                                      ))}
                                    <span>{ev.raceName}</span>
                                  </div>
                                  <div className="text-[10px] text-[#6B6860]">
                                    {expandable
                                      ? `${ev.stages.length} scoring stages/classifications · ${ev.raceClass}`
                                      : `${ev.stages[0]?.stageLabel ?? 'Race'} · ${ev.raceClass}`}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 text-center">
                                  <span
                                    className={`inline-flex min-w-6 justify-center rounded border px-1.5 py-0.5 font-mono-num text-[11px] font-semibold ${posBadge}`}
                                  >
                                    {ev.headlinePosition}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono-num font-semibold text-[#141413]">
                                  +{formatPoints(ev.totalPoints)}
                                </td>
                              </tr>

                              {expandable &&
                                isExpanded &&
                                ev.stages.map((st) => (
                                  <tr
                                    key={`${ev.key}:${st.stageLabel}`}
                                    className="bg-[#FAF9F6]/80 text-[11px]"
                                  >
                                    <td className="px-3 py-1.5 font-mono-num text-[#6B6860]">
                                      {st.raceDate}
                                    </td>
                                    <td className="pl-7 pr-3 py-1.5 text-[#6B6860]">
                                      {st.stageLabel}
                                    </td>
                                    <td className="px-3 py-1.5 text-center font-mono-num text-[#6B6860]">
                                      {st.position}
                                    </td>
                                    <td className="px-3 py-1.5 text-right font-mono-num text-[#141413]">
                                      +{formatPoints(st.uciPoints)}
                                    </td>
                                  </tr>
                                ))}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-2">
                {inspectedRider.upcomingRaces.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#D6D3CB] bg-white p-5 text-center text-xs text-[#6B6860] space-y-2">
                    <p>No confirmed 2027 startlists published on UCI DataRide yet.</p>
                    <a
                      href={`https://www.procyclingstats.com/rider/${inspectedRider.pcsSlug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-[#141413] hover:underline"
                    >
                      Check provisional schedule on ProCyclingStats
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                ) : (
                  inspectedRider.upcomingRaces.map((u) => (
                    <div
                      key={`${u.raceDate}-${u.raceName}`}
                      className="flex items-center justify-between rounded-xl border border-[#E7E5E0] bg-white px-4 py-3"
                    >
                      <div>
                        <div className="text-sm font-medium text-[#141413]">{u.raceName}</div>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-[#6B6860]">
                          <span className="font-mono-num">{u.raceDate}</span>
                          <span>·</span>
                          <span>{u.raceClass}</span>
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                          u.confirmed
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-stone-100 text-stone-600 border border-stone-200'
                        }`}
                      >
                        {u.confirmed ? 'Startlist' : 'Provisional'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {inspectedAction && (
          <div className="border-t border-[#E7E5E0] bg-white px-6 py-4">
            <button
              type="button"
              disabled={inspectedAction.disabled}
              onClick={() => {
                inspectedAction.onClick();
                closeRiderDrawer();
              }}
              className="w-full rounded-xl bg-[#141413] px-4 py-3 text-sm font-semibold text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-300 transition"
            >
              {inspectedAction.label}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
