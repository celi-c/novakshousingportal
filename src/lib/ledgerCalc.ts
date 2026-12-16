import { HOUSES } from './constants';
import { todayIso } from './format';
import type { LedgerMonth, LedgerRow } from './types';

export interface ParsedCell {
  raw: string;
  charged: boolean;
  coveredCents: number;
  kind: 'paid' | 'split' | 'empty' | 'x' | 'ahead' | 'owe' | 'aa' | 'scholarship' | 'rehab' | 'unknown';
  note: string;
}

export function parseLedgerCell(rawInput: string, weeklyRateCents: number, fridayIso: string, today = todayIso()): ParsedCell {
  const raw = (rawInput || '').trim();
  const isDue = fridayIso <= today;
  const lower = raw.toLowerCase();

  if (!raw) {
    return {
      raw,
      charged: isDue,
      coveredCents: 0,
      kind: 'empty',
      note: isDue ? 'Nothing paid' : 'Not due yet',
    };
  }
  if (lower === 'x' || lower === '-') {
    return { raw, charged: false, coveredCents: 0, kind: 'x', note: 'Not in the house' };
  }
  if (lower === 'rehab' || lower.startsWith('rehab ') || lower === 'treatment' || lower.startsWith('treatment ')) {
    return { raw, charged: false, coveredCents: 0, kind: 'rehab', note: 'Away at treatment' };
  }
  if (lower === 'ahead') {
    return { raw, charged: isDue, coveredCents: 0, kind: 'ahead', note: isDue ? 'From credit' : 'Paid ahead' };
  }
  if (lower === 'owe' || lower === 'owes') {
    return { raw, charged: true, coveredCents: 0, kind: 'owe', note: 'Nothing paid' };
  }
  if (lower === '0') {
    return { raw, charged: true, coveredCents: 0, kind: 'owe', note: 'Nothing paid' };
  }
  const aaMatch = /^aa\s*\$?(\d+(?:\.\d{1,2})?)?$/i.exec(raw);
  if (aaMatch) {
    const cents = aaMatch[1] ? Math.round(Number(aaMatch[1]) * 100) : weeklyRateCents;
    return { raw, charged: true, coveredCents: cents, kind: 'aa', note: 'Attack Addiction' };
  }
  if (/^(scholarship|sch|angels|afr)$/i.test(raw)) {
    return { raw, charged: true, coveredCents: weeklyRateCents, kind: 'scholarship', note: 'Scholarship' };
  }
  const schPrefix = /^(sch|angels|afr)\s*\$?(\d+(?:\.\d{1,2})?)$/i.exec(raw);
  if (schPrefix) {
    const cents = Math.round(Number(schPrefix[2]) * 100);
    return { raw, charged: true, coveredCents: cents, kind: 'scholarship', note: 'Scholarship' };
  }
  const schSuffix = /^\$?(\d+(?:\.\d{1,2})?)\s*(sch|scholarship|angels|afr)$/i.exec(raw);
  if (schSuffix) {
    const cents = Math.round(Number(schSuffix[1]) * 100);
    return { raw, charged: true, coveredCents: cents, kind: 'scholarship', note: 'Scholarship' };
  }
  const splitMatch = /^\$?(\d+(?:\.\d{1,2})?)\s*\/\s*\$?(\d+(?:\.\d{1,2})?)$/.exec(raw);
  if (splitMatch) {
    const a = Math.round(Number(splitMatch[1]) * 100);
    const b = Math.round(Number(splitMatch[2]) * 100);
    return { raw, charged: true, coveredCents: a + b, kind: 'split', note: `$${splitMatch[1]} + $${splitMatch[2]} credit` };
  }
  const numWithNote = /^\$?(\d+(?:\.\d{1,2})?)\s+(.+)$/.exec(raw);
  if (numWithNote) {
    const cents = Math.round(Number(numWithNote[1]) * 100);
    return { raw, charged: true, coveredCents: cents, kind: 'paid', note: `Paid (${numWithNote[2].trim()})` };
  }
  const numMatch = /^\$?(\d+(?:\.\d{1,2})?)$/.exec(raw);
  if (numMatch) {
    const cents = Math.round(Number(numMatch[1]) * 100);
    return { raw, charged: true, coveredCents: cents, kind: 'paid', note: 'Paid' };
  }
  return { raw, charged: isDue, coveredCents: 0, kind: 'unknown', note: 'Check wording' };
}

export interface ComputedLedgerRow {
  row: LedgerRow;
  chargedWeeks: number;
  chargedCents: number;
  coveredCents: number;
  computedBalanceCents: number;
  mismatch: boolean;
  isOpenBed: boolean;
  unknownCells: string[];
  parsedByFriday: Record<string, ParsedCell>;
}

export function computeLedgerRow(row: LedgerRow, fridays: string[], today = todayIso()): ComputedLedgerRow {
  const normLabel = row.label.trim().toLowerCase();
  const isOpenBed = !row.crossedOut && (normLabel === 'open' || normLabel === 'open bed' || normLabel === 'opem');
  const parsedByFriday: Record<string, ParsedCell> = {};
  let chargedWeeks = 0;
  let coveredCents = 0;
  const unknownCells: string[] = [];

  for (const fri of fridays) {
    const p = parseLedgerCell(row.cells[fri] ?? '', row.weeklyRateCents, fri, today);
    parsedByFriday[fri] = p;
    if (!isOpenBed && !row.crossedOut) {
      if (p.charged) chargedWeeks += 1;
      coveredCents += p.coveredCents;
      if (p.kind === 'unknown') unknownCells.push(fri);
    }
  }

  const chargedCents = chargedWeeks * row.weeklyRateCents;
  const computedBalanceCents = isOpenBed
    ? 0
    : row.priorBalanceCents + chargedCents - coveredCents;
  const mismatch =
    !row.looksRight &&
    row.typedBalanceCents !== null &&
    row.typedBalanceCents !== computedBalanceCents;

  return {
    row,
    chargedWeeks,
    chargedCents,
    coveredCents,
    computedBalanceCents,
    mismatch,
    isOpenBed,
    unknownCells,
    parsedByFriday,
  };
}

export interface HouseBedsSummary {
  house: number;
  beds: number | null;
  filled: number;
  open: number | null;
}

export function computeBedsOverview(months: LedgerMonth[], bedCounts: Record<number, number>): {
  month: string | null;
  houses: HouseBedsSummary[];
  totalOpen: number | null;
  unknownHouses: number[];
} {
  const sorted = [...months].sort((a, b) => a.month.localeCompare(b.month));
  const latest = sorted[sorted.length - 1] ?? null;
  const houses: HouseBedsSummary[] = [];
  const unknownHouses: number[] = [];
  let totalOpen = 0;
  let anyKnown = false;

  for (const hInfo of HOUSES) {
    const h = hInfo.id;
    const rows = latest ? latest.rows.filter((r) => r.house === h) : [];
    const isOpenLabel = (lbl: string) => {
      const n = lbl.trim().toLowerCase();
      return n === 'open' || n === 'open bed' || n === 'opem';
    };
    const filled = rows.filter((r) => !r.crossedOut && r.label.trim() !== '' && !isOpenLabel(r.label)).length;
    const explicitOpen = rows.filter((r) => !r.crossedOut && isOpenLabel(r.label)).length;
    const configured = bedCounts[h];
    const beds = typeof configured === 'number' && configured > 0 ? configured : rows.length > 0 ? filled + explicitOpen : null;
    const open = beds === null ? null : Math.max(0, beds - filled);
    if (beds === null) unknownHouses.push(h);
    else {
      anyKnown = true;
      totalOpen += open ?? 0;
    }
    houses.push({ house: h, beds, filled, open });
  }

  return {
    month: latest?.month ?? null,
    houses,
    totalOpen: latest && anyKnown ? totalOpen : null,
    unknownHouses,
  };
}

