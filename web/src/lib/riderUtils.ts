import type { Rider, RiderType } from '../types/domain';

export const TEAM_COLORS: Readonly<Record<string, { bg: string; text: string; border: string }>> = {
  UEX: { bg: '#F7F5EE', text: '#1F1E1A', border: '#D4CFC0' },
  TVL: { bg: '#FEF9C3', text: '#854D0E', border: '#FDE047' },
  RBH: { bg: '#E0F2FE', text: '#0C4A6E', border: '#7DD3FC' },
  LTK: { bg: '#FEE2E2', text: '#991B1B', border: '#FCA5A5' },
  SOQ: { bg: '#DBEAFE', text: '#1E3A8A', border: '#93C5FD' },
  APT: { bg: '#EDE9FE', text: '#4C1D95', border: '#C4B5FD' },
  NCI: { bg: '#FFE4E6', text: '#881337', border: '#FDA4AF' },
  DCT: { bg: '#E0E7FF', text: '#312E81', border: '#A5B4FC' },
  TBV: { bg: '#FFEDD5', text: '#9A3412', border: '#FDBA74' },
  EFE: { bg: '#FCE7F3', text: '#9D174D', border: '#F9A8D4' },
  GFC: { bg: '#EFF6FF', text: '#1D4ED8', border: '#BFDBFE' },
  MOV: { bg: '#ECFEFF', text: '#155E75', border: '#67E8F9' },
  JAY: { bg: '#F3E8FF', text: '#581C87', border: '#D8B4FE' },
  TPP: { bg: '#FFF7ED', text: '#9A3412', border: '#FED7AA' },
  XAT: { bg: '#CFFAFE', text: '#0E7490', border: '#67E8F9' },
  LOI: { bg: '#FEF2F2', text: '#B91C1C', border: '#FECACA' },
  NSN: { bg: '#ECFCCB', text: '#3F6212', border: '#BEF264' },
  UXM: { bg: '#FEF3C7', text: '#92400E', border: '#FCD34D' },
};

export const RIDER_TYPE_STYLES: Readonly<Record<RiderType, string>> = {
  GC: 'bg-amber-50 text-amber-900 border-amber-200',
  Climber: 'bg-rose-50 text-rose-900 border-rose-200',
  Sprinter: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  Classics: 'bg-sky-50 text-sky-900 border-sky-200',
  'Time Trialist': 'bg-indigo-50 text-indigo-900 border-indigo-200',
  Puncheur: 'bg-orange-50 text-orange-900 border-orange-200',
  'All-Rounder': 'bg-stone-100 text-stone-800 border-stone-200',
};

export const CHART_PALETTE = [
  '#141413',
  '#D97706',
  '#0284C7',
  '#DC2626',
  '#059669',
  '#7C3AED',
  '#DB2777',
  '#0D9488',
  '#EA580C',
  '#4F46E5',
] as const;

export function getCountryFlag(iso2: string): string {
  const code = iso2.trim().toUpperCase();
  if (code.length !== 2) return '';
  const A = 0x1f1e6;
  const first = code.charCodeAt(0) - 65;
  const second = code.charCodeAt(1) - 65;
  if (first < 0 || first > 25 || second < 0 || second > 25) return code;
  return String.fromCodePoint(A + first, A + second);
}

export function computeAge(birthdate: string | null): number | null {
  if (!birthdate) return null;
  const [yStr, mStr, dStr] = birthdate.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  const now = new Date();
  let age = now.getFullYear() - y;
  const hasHadBirthday =
    now.getMonth() + 1 > m || (now.getMonth() + 1 === m && now.getDate() >= d);
  if (!hasHadBirthday) age -= 1;
  return age;
}

export function getRiderInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 0) return '??';
  if (parts.length === 1) return (parts[0] ?? '??').slice(0, 2).toUpperCase();
  return `${(parts[0] ?? '')[0] ?? ''}${(parts[parts.length - 1] ?? '')[0] ?? ''}`.toUpperCase();
}

export function formatPoints(pts: number): string {
  return pts.toLocaleString('en-US');
}

export function getTeamColor(teamCode: string): { bg: string; text: string; border: string } {
  return TEAM_COLORS[teamCode] ?? { bg: '#F5F5F4', text: '#292524', border: '#D6D3D1' };
}

export function getRiderAvatarAccent(rider: Rider): string {
  const accents = [
    'from-stone-800 to-stone-700',
    'from-amber-700 to-amber-600',
    'from-sky-800 to-sky-700',
    'from-emerald-800 to-emerald-700',
    'from-rose-800 to-rose-700',
    'from-indigo-800 to-indigo-700',
  ] as const;
  return accents[rider.id % accents.length] ?? 'from-stone-800 to-stone-700';
}
