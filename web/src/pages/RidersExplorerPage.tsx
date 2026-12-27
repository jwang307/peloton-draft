import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import {
  RIDER_TYPE_STYLES,
  computeAge,
  formatPoints,
  getCountryFlag,
  getTeamColor,
} from '../lib/riderUtils';
import { RiderAvatar } from '../components/RiderAvatar';
import { RIDER_TYPES, type RiderType } from '../types/domain';

export function RidersExplorerPage() {
  const { riders, dataSource, loadingRiders, openRiderDrawer } = useApp();
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<RiderType | 'ALL'>('ALL');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'prev' | 'curr' | 'age'>('prev');

  const teamsList = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of riders) map.set(r.teamCode, r.teamName);
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [riders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = riders.filter((r) => {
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
      if (sortBy === 'curr') return b.uciPointsCurrentSeason - a.uciPointsCurrentSeason;
      if (sortBy === 'age') return (computeAge(a.birthdate) ?? 99) - (computeAge(b.birthdate) ?? 99);
      return b.uciPointsPrevSeason - a.uciPointsPrevSeason;
    });
  }, [riders, query, typeFilter, teamFilter, sortBy]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-editorial text-4xl tracking-tight text-[#141413]">
          WorldTour Riders
        </h1>
        <div className="text-xs text-[#6B6860] font-mono-num">
          {filtered.length} riders · {teamsList.length} WorldTeams · Source:{' '}
          <a
            href="https://dataride.uci.ch/iframe/Rankings/10"
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-[#141413]"
          >
            UCI DataRide
          </a>
          {dataSource?.prevSeasonRankingDate ? ` (2026: ${dataSource.prevSeasonRankingDate})` : ''}
        </div>
      </div>

      {/* Filters */}
      <div className="grid gap-2.5 rounded-2xl border border-[#E7E5E0] bg-white p-3.5 sm:grid-cols-12">
        <div className="relative sm:col-span-5">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6860]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search rider or team..."
            className="w-full rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] py-2 pl-9 pr-3 text-sm outline-none focus:border-[#141413] focus:bg-white"
          />
        </div>
        <select
          value={teamFilter}
          onChange={(e) => setTeamFilter(e.target.value)}
          className="sm:col-span-3 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2 text-sm outline-none focus:border-[#141413] focus:bg-white"
        >
          <option value="ALL">All WorldTeams</option>
          {teamsList.map(([code, name]) => (
            <option key={code} value={code}>
              {code} · {name}
            </option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as RiderType | 'ALL')}
          className="sm:col-span-2 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2 text-sm outline-none focus:border-[#141413] focus:bg-white"
        >
          <option value="ALL">All types</option>
          {RIDER_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'curr' | 'prev' | 'age')}
          className="sm:col-span-2 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2 text-sm outline-none focus:border-[#141413] focus:bg-white"
        >
          <option value="prev">2026 UCI pts</option>
          <option value="curr">2027 UCI pts</option>
          <option value="age">Youngest</option>
        </select>
      </div>

      {/* Table */}
      {loadingRiders ? (
        <div className="h-96 animate-pulse rounded-2xl border border-[#E7E5E0] bg-white" />
      ) : (
        <div className="rounded-2xl border border-[#E7E5E0] bg-white overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E7E5E0] bg-[#FAF9F6] text-[10px] uppercase tracking-wider text-[#6B6860]">
              <tr>
                <th className="px-5 py-3">Rider</th>
                <th className="px-3 py-3">Team</th>
                <th className="px-3 py-3">Type</th>
                <th className="px-3 py-3 text-center">Age</th>
                <th className="px-3 py-3 text-center">Weight</th>
                <th className="px-3 py-3 text-right">2026 UCI</th>
                <th className="px-5 py-3 text-right">2027 UCI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EEE9]">
              {filtered.map((rider) => {
                const tc = getTeamColor(rider.teamCode);
                const age = computeAge(rider.birthdate);
                return (
                  <tr
                    key={rider.id}
                    onClick={() => openRiderDrawer(rider.id)}
                    className="cursor-pointer hover:bg-[#FAF9F6] transition"
                  >
                    <td className="px-5 py-2.5">
                      <div className="flex items-center gap-3">
                        <RiderAvatar rider={rider} size="sm" />
                        <span className="font-medium text-[#141413]">
                          {getCountryFlag(rider.nationality)} {rider.fullName}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold border mr-1.5"
                        style={{
                          backgroundColor: tc.bg,
                          color: tc.text,
                          borderColor: tc.border,
                        }}
                      >
                        {rider.teamCode}
                      </span>
                      <span className="text-[#6B6860] hidden lg:inline">{rider.teamName}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${RIDER_TYPE_STYLES[rider.riderType]}`}
                      >
                        {rider.riderType}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono-num text-[#6B6860]">
                      {age ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono-num text-[#6B6860]">
                      {rider.weightKg ? `${rider.weightKg} kg` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num font-semibold text-[#141413]">
                      {formatPoints(rider.uciPointsPrevSeason)}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono-num text-[#6B6860]">
                      {formatPoints(rider.uciPointsCurrentSeason)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
