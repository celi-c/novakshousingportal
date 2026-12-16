import type { Access, Invoice, InvoiceStatus } from './types';

export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

const USD = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

export function formatMoney(cents: number): string {
  const neg = cents < 0;
  const str = USD.format(Math.abs(cents) / 100);
  return neg ? `−${str}` : str;
}

export function formatDiscount(cents: number): string {
  return `−${USD.format(Math.abs(cents) / 100)}`;
}

export function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function toIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(iso: string, days: number): string {
  const d = parseIso(iso);
  d.setDate(d.getDate() + days);
  return toIso(d);
}

export function mondayOf(iso: string = todayIso()): string {
  const d = parseIso(iso);
  const dow = d.getDay(); // 0 Sun, 1 Mon
  const diff = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + diff);
  return toIso(d);
}

export function fridayOf(iso: string = todayIso()): string {
  return addDays(mondayOf(iso), 4);
}

export function formatShortDate(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  return parseIso(iso.slice(0, 10)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function formatMediumDate(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  return parseIso(iso.slice(0, 10)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatLongDate(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  return parseIso(iso.slice(0, 10)).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatWeekdayDate(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  return parseIso(iso.slice(0, 10)).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatTimestamp(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return formatMediumDate(iso);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatWeekRange(mondayIso: string): string {
  const sun = addDays(mondayIso, 6);
  const a = parseIso(mondayIso);
  const b = parseIso(sun);
  if (a.getMonth() === b.getMonth()) {
    return `${a.toLocaleDateString('en-US', { month: 'short' })} ${a.getDate()} – ${b.getDate()}, ${b.getFullYear()}`;
  }
  return `${formatShortDate(mondayIso)} – ${formatMediumDate(sun)}`;
}

export function formatInvoiceDueLabel(dueDate: string, weekCount = 1): string {
  const formatted = formatMediumDate(dueDate);
  const base = formatted ? `Due ${formatted}` : 'No due date';
  return weekCount > 1 ? `${base} (${weekCount} weeks)` : base;
}

export function formatMonth(ym: string, style: 'long' | 'short' = 'long'): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, (m || 1) - 1, 1).toLocaleDateString('en-US', {
    month: style,
    ...(style === 'long' ? { year: 'numeric' } : {}),
  });
}

export function formatTime12(hhmm: string): string {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${ap}`;
}

export function getFridaysInMonth(ym: string): string[] {
  const [y, m] = ym.split('-').map(Number);
  const res: string[] = [];
  const d = new Date(y, m - 1, 1);
  while (d.getMonth() === m - 1) {
    if (d.getDay() === 5) res.push(toIso(d));
    d.setDate(d.getDate() + 1);
  }
  return res;
}

export function nextMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function firstName(full: string | null | undefined): string {
  if (!full) return '';
  return full.trim().split(/\s+/)[0] || '';
}

export function isCoordinator(access: Access | null): boolean {
  return !!access && access.kind === 'admin' && access.profile.staffTitle !== 'House manager';
}

export function ownHouseOf(access: Access | null): number | null {
  if (!isCoordinator(access) || !access || access.kind !== 'admin') return null;
  return access.profile.ownHouse;
}

export function canSeeVisitors(access: Access | null): boolean {
  if (!access || access.kind !== 'admin') return false;
  return !isCoordinator(access) || ownHouseOf(access) !== null;
}

export function isHouse4Theme(access: Access | null): boolean {
  if (!access) return false;
  if (access.kind === 'client') return access.houseNumber === 4;
  if (access.profile.staffTitle === 'House manager') return access.profile.houseNumber === 4;
  return false;
}

export function invoiceBalance(inv: Pick<Invoice, 'amountCents' | 'paidCents' | 'status'>): number {
  if (inv.status === 'void' || inv.status === 'carried') return 0;
  return Math.max(0, inv.amountCents - Math.max(0, inv.paidCents));
}

export function liveLedgerInvoiceBalance(
  inv: Pick<Invoice, 'amountCents' | 'paidCents' | 'status' | 'recordsOnly'>
): number {
  if (inv.recordsOnly) return 0;
  return invoiceBalance(inv);
}

export function isInvoiceOverdue(
  inv: Pick<Invoice, 'status' | 'dueDate' | 'amountCents' | 'paidCents' | 'recordsOnly'>,
  today = todayIso()
): boolean {
  if (inv.recordsOnly) return false;
  if (inv.status === 'paid' || inv.status === 'void' || inv.status === 'carried') return false;
  if (!inv.dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(inv.dueDate)) return false;
  return inv.dueDate < today && invoiceBalance(inv) > 0;
}

export function effectiveInvoiceStatus(
  inv: Pick<Invoice, 'status' | 'dueDate' | 'amountCents' | 'paidCents' | 'recordsOnly'>,
  today = todayIso()
): InvoiceStatus {
  if (inv.status === 'overdue' || isInvoiceOverdue(inv, today)) return 'overdue';
  return inv.status;
}

export type RentUrgency = 'paid' | 'due_friday' | 'past_due';

export function invoiceRentUrgency(
  inv: Pick<Invoice, 'status' | 'dueDate' | 'amountCents' | 'paidCents' | 'recordsOnly'>,
  today = todayIso()
): RentUrgency {
  if (inv.recordsOnly || liveLedgerInvoiceBalance(inv) <= 0) return 'paid';
  if (inv.status === 'overdue' || isInvoiceOverdue(inv, today)) return 'past_due';
  return 'due_friday';
}

export function pluralize(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function contractStatusLabel(status: 'open' | 'signed' | 'void', expiresOn?: string): string {
  if (status === 'void') return 'Void';
  if (status === 'open') return 'Needs signature';
  if (expiresOn && expiresOn < todayIso()) return 'Ended';
  return 'Signed';
}

export function makeClaimCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'NH-';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || raw.startsWith('/join')) {
    return '';
  }
  return raw;
}
