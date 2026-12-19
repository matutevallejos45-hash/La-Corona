import { ATTRIBUTES, LEVEL_MAX, LEVEL_MIN, STAT_MAX, STAT_MIN, type Attribute } from '../constants/game';

export type Rank = 'S' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';

export const RANK_TABLE: ReadonlyArray<{ rank: Rank; min: number; max: number }> = [
  { rank: 'S', min: 90, max: 100 },
  { rank: 'A', min: 80, max: 89 },
  { rank: 'B', min: 70, max: 79 },
  { rank: 'C', min: 60, max: 69 },
  { rank: 'D', min: 50, max: 59 },
  { rank: 'E', min: 40, max: 49 },
  { rank: 'F', min: 30, max: 39 },
  { rank: 'G', min: 0, max: 29 },
];

export function clampStat(value: number): number {
  if (!Number.isFinite(value)) return STAT_MIN;
  return Math.min(STAT_MAX, Math.max(STAT_MIN, Math.round(value)));
}

export function clampLevel(level: number): number {
  if (!Number.isFinite(level)) return LEVEL_MIN;
  return Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, Math.round(level)));
}

export function rankFor(value: number): Rank {
  for (const row of RANK_TABLE) if (value >= row.min) return row.rank;
  return 'G';
}

/** 0–9 → -3, 10–19 → -2 … 90–100 → +6. */
export function modifierFor(value: number): number {
  const v = Math.min(100, Math.max(0, Math.floor(value)));
  return Math.min(9, Math.floor(v / 10)) - 3;
}

/** 1–4 +2, 5–8 +3, 9–12 +4, 13–16 +5, 17–20 +6. */
export function proficiencyBonus(level: number): number {
  return 2 + Math.floor((clampLevel(level) - 1) / 4);
}

export function formatBonus(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

export type StatValues = Record<Attribute, number>;

export interface StatLine {
  attribute: Attribute;
  value: number;
  rank: Rank;
  modifier: number;
}

export function statLines(stats: StatValues): StatLine[] {
  return ATTRIBUTES.map((a) => ({ attribute: a, value: stats[a], rank: rankFor(stats[a]), modifier: modifierFor(stats[a]) }));
}
