import { formatWeekRange } from './format';
import { HOUSES, PROGRAMS } from './constants';
import { computeLedgerRow } from './ledgerCalc';
import type {
  Account,
  AppState,
  AuditEntry,
  BehavioralContract,
  FormerResident,
  HouseMinutes,
  Invoice,
  InvoicePayment,
  InvoiceStatus,
  LedgerMonth,
  LedgerRow,
  LetterContactRole,
  MeetingEntry,
  MeetingList,
  MeetingProgram,
  MinutesLine,
  Notice,
  Pronoun,
  Resident,
  SavedGuest,
  ScholarshipApplication,
  ScholarshipSource,
  ScholarshipStatus,
  VisitorRequest,
  VisitStatus,
  WaitlistPerson,
  WaitlistStatus,
  WelcomeLetter,
} from './types';

export const BUNDLED_BACKUP_URL =
  '/assets/aistudio/Copy_of_novak-house-backup-2026-12-14-0324_f401522b.json';

export const DEFAULT_HOUSE_KEY = '9623-QY4D-36EK-U5CU';

interface RawBackupTable {
  columns: string[];
  rows: unknown[][];
}

interface RawNovakBackup {
  format?: string;
  version?: number;
  madeAt?: string;
  madeBy?: string;
  data?: Record<string, RawBackupTable>;
}

export interface BackupImportSummary {
  residents: number;
  accounts: number;
  invoices: number;
  ledgerMonths: number;
  ledgerRows: number;
  meetingLists: number;
  contracts: number;
  minutes: number;
  letters: number;
  formerResidents: number;
  houseKey: string;
}

function tableToObjects(table?: RawBackupTable): Record<string, unknown>[] {
  if (!table || !Array.isArray(table.columns) || !Array.isArray(table.rows)) return [];
  const cols = table.columns;
  return table.rows.map((row) => {
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < cols.length; i++) {
      obj[cols[i]] = row[i];
    }
    return obj;
  });
}

function safeJson<T>(val: unknown, fallback: T): T {
  if (typeof val !== 'string' || !val.trim()) return fallback;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function normalizePronoun(val: unknown): Pronoun {
  if (val === 'he' || val === 'they' || val === 'she') return val;
  return 'she';
}

function normalizeProgram(val: unknown): MeetingProgram {
  const str = String(val || '').trim();
  if ((PROGRAMS as string[]).includes(str)) return str as MeetingProgram;
  return 'Other';
}

function normalizeInvoiceStatus(val: unknown): InvoiceStatus {
  const s = String(val || '');
  if (
    s === 'open' ||
    s === 'signed' ||
    s === 'partial' ||
    s === 'overdue' ||
    s === 'paid' ||
    s === 'carried' ||
    s === 'void'
  ) {
    return s;
  }
  return 'open';
}

function parseBalanceCell(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  const raw = String(val).trim();
  if (!raw) return null;
  const credit = raw.match(/^\(\+?([0-9]+(?:\.[0-9]+)?)\)$/);
  if (credit) {
    return -Math.round(Number(credit[1]) * 100);
  }
  const num = Number(raw.replace(/[^0-9.-]/g, ''));
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100);
}

export function generateHouseKey(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const group = () =>
    Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `${group()}-${group()}-${group()}-${group()}`;
}

export function convertNovakBackupToAppState(raw: RawNovakBackup): {
  state: AppState;
  summary: BackupImportSummary;
} {
  const d = raw.data || {};
  const settingsRows = tableToObjects(d.settings);
  const settingsMap = new Map<string, string>();
  for (const row of settingsRows) {
    settingsMap.set(String(row.key || ''), String(row.value || ''));
  }

  const houseKey = (settingsMap.get('house_key') || DEFAULT_HOUSE_KEY).trim();

  // Residents
  const residentRows = tableToObjects(d.residents);
  const residents: Resident[] = residentRows.map((r, idx) => {
    const id = Number(r.id);
    const rawNum = Number(r.client_number ?? r.sheet_number);
    const clientNumber =
      Number.isFinite(rawNum) && rawNum > 0
        ? rawNum
        : Number.isFinite(id) && id > 0
          ? id
          : idx + 1;
    return {
      id,
      clientNumber,
      displayName: String(r.display_name || 'Resident'),
      pronoun: normalizePronoun(r.pronoun),
      houseNumber: Number(r.house_number) || 4,
      weeklyRentCents: Number(r.weekly_rent_cents) || 19000,
      moveInDate: r.move_in_date ? String(r.move_in_date) : '',
      status: r.status === 'moved_out' ? 'moved_out' : 'active',
      claimCode: r.claim_code ? String(r.claim_code) : '',
      notes: String(r.notes || ''),
      createdAt: String(r.created_at || new Date().toISOString()),
    };
  });
  const residentMap = new Map(residents.map((r) => [r.id, r]));

  // Accounts (users + profiles)
  const userRows = tableToObjects(d.users);
  const profileRows = tableToObjects(d.profiles);
  const profileByUser = new Map<number, Record<string, unknown>>();
  for (const p of profileRows) {
    profileByUser.set(Number(p.user_id), p);
  }

  const accounts: Account[] = userRows.map((u) => {
    const id = Number(u.id);
    const prof = profileByUser.get(id);
    let role: Account['role'] = 'Resident';
    let staffTitle: Account['staffTitle'] = undefined;
    let houseNumber: number | null = null;
    let residentId: number | null = null;

    if (prof) {
      if (prof.kind === 'admin') {
        staffTitle =
          prof.staff_title === 'House manager' ? 'House manager' : 'Housing coordinator';
        role = staffTitle;
        houseNumber = prof.house_number !== null && prof.house_number !== undefined ? Number(prof.house_number) : null;
      } else {
        role = 'Resident';
        residentId = prof.resident_id !== null && prof.resident_id !== undefined ? Number(prof.resident_id) : null;
        const linked = residentId ? residentMap.get(residentId) : undefined;
        houseNumber = linked?.houseNumber ?? 4;
      }
    } else if (id === 1 || String(u.email || '').includes('@novaksrecoveryhousing.com')) {
      role = 'Housing coordinator';
      staffTitle = 'Housing coordinator';
    }

    const disabled = Number(u.disabled) === 1;
    const rawPw = String(u.password_hash || '');
    return {
      id,
      name: String(u.name || u.email || 'User'),
      email: String(u.email || '').trim().toLowerCase(),
      password: rawPw && !rawPw.startsWith('google$') && !rawPw.startsWith('scrypt$') ? rawPw : '',
      role,
      staffTitle,
      houseNumber,
      ownHouse: null,
      residentId,
      status: disabled ? 'disabled' : 'active',
      createdAt: String(u.created_at || new Date().toISOString()),
      lastSignInAt: u.last_sign_in ? String(u.last_sign_in) : null,
    };
  });

  // Invoices & Payments
  const paymentRows = tableToObjects(d.invoice_payments);
  const paymentsByInvoice = new Map<number, InvoicePayment[]>();
  for (const p of paymentRows) {
    const invId = Number(p.invoice_id);
    const list = paymentsByInvoice.get(invId) ?? [];
    list.push({
      id: Number(p.id),
      invoiceId: invId,
      amountCents: Number(p.amount_cents) || 0,
      method: String(p.method || 'Other'),
      note: String(p.note || ''),
      recordedBy: String(p.recorded_by || 'Staff'),
      proofDataUrl: p.receipt_data ? String(p.receipt_data) : null,
      proofName: p.receipt_name ? String(p.receipt_name) : null,
      createdAt: String(p.created_at || new Date().toISOString()),
    });
    paymentsByInvoice.set(invId, list);
  }

  const invoiceRows = tableToObjects(d.invoices);
  const invoices: Invoice[] = invoiceRows.map((inv) => {
    const id = Number(inv.id);
    const resId = Number(inv.resident_id);
    const res = residentMap.get(resId);
    const start = String(inv.period_start || '2026-10-26');
    const weeks = Math.max(1, Math.min(8, Number(inv.weeks) || 1));
    const weekStarts = Array.from({ length: weeks }, (_, idx) => addDaysIso(start, idx * 7));
    const rateCents = Number(inv.weekly_rent_cents) || res?.weeklyRentCents || 19000;
    const amountCents = Number(inv.amount_cents) || rateCents * weeks;
    const pastDueCents = Math.max(0, amountCents - rateCents * weeks);
    const periodLabel =
      weeks === 1
        ? formatWeekRange(start)
        : weeks === 2
          ? `Two weeks (${formatWeekRange(start)})`
          : `Month (${weeks} weeks from ${start})`;

    return {
      id,
      number: String(inv.legacy_number || `NH-2026-${String(id).padStart(3, '0')}`),
      residentId: resId,
      residentName: res?.displayName || `Resident #${resId}`,
      houseNumber: res?.houseNumber ?? 4,
      weekStarts,
      periodLabel,
      dueDate: String(inv.due_date || addDaysIso(start, 4)),
      rateCents,
      discounts: [],
      pastDueCents,
      amountCents,
      paidCents: Number(inv.paid_cents) || 0,
      status: normalizeInvoiceStatus(inv.status),
      signedName: inv.signed_name ? String(inv.signed_name) : null,
      signedAt: inv.signed_at ? String(inv.signed_at) : null,
      signatureData: inv.signature_data ? String(inv.signature_data) : null,
      unableNote: inv.unable_note ? String(inv.unable_note) : null,
      notes: String(inv.notes || ''),
      payments: paymentsByInvoice.get(id) ?? [],
      createdAt: String(inv.created_at || new Date().toISOString()),
      createdBy: String(inv.created_by || 'Staff'),
    };
  });

  // Former residents
  const formerRows = tableToObjects(d.former_entries);
  const formerPayments = tableToObjects(d.former_payments);
  const fpByEntry = new Map<number, FormerResident['payments']>();
  for (const fp of formerPayments) {
    const fid = Number(fp.entry_id || fp.former_entry_id);
    if (!Number.isFinite(fid)) continue;
    const arr = fpByEntry.get(fid) ?? [];
    arr.push({
      id: Number(fp.id),
      amountCents: Number(fp.amount_cents) || 0,
      method: String(fp.method || 'Other'),
      note: String(fp.note || ''),
      createdAt: String(fp.created_at || new Date().toISOString()),
    });
    fpByEntry.set(fid, arr);
  }
  const formerResidents: FormerResident[] = formerRows.map((f) => {
    const id = Number(f.id);
    const resId = f.resident_id !== null && f.resident_id !== undefined ? Number(f.resident_id) : null;
    const res = resId ? residentMap.get(resId) : undefined;
    const owed = f.owed_cents !== null && f.owed_cents !== undefined ? Number(f.owed_cents) : null;
    const pList = fpByEntry.get(id) ?? [];
    const paidSinceCents = pList.reduce((sum, p) => sum + p.amountCents, 0);
    const sheetNum =
      f.sheet_number !== null && f.sheet_number !== undefined && Number.isFinite(Number(f.sheet_number))
        ? Number(f.sheet_number)
        : null;
    return {
      id,
      residentId: resId,
      clientNumber: sheetNum ?? res?.clientNumber ?? null,
      name: String(f.name || res?.displayName || 'Former resident'),
      houseNumber: Number(f.house_number) || res?.houseNumber || 4,
      moveInDate: res?.moveInDate || '',
      moveOutDate: String(f.discharge_date || ''),
      owedAtMoveOutCents: owed,
      paidSinceCents,
      stillOwesCents: owed !== null ? Math.max(0, owed - paidSinceCents) : null,
      ban: f.ban === 'yes' ? 'yes' : 'no',
      banReason: String(f.ban_text || f.details || ''),
      needsReview: f.reviewed_at === null,
      removed: f.removed_at !== null,
      notes: [f.reason, f.details, f.suggestion].filter(Boolean).join(' · '),
      payments: pList,
      createdAt: String(f.created_at || new Date().toISOString()),
    };
  });

  // Beds
  const bedCounts: Record<number, number> = {};
  for (const h of HOUSES) bedCounts[h.id] = 8;
  for (const hb of tableToObjects(d.house_beds)) {
    const house = Number(hb.house);
    const beds = Number(hb.beds);
    if (Number.isFinite(house) && Number.isFinite(beds)) {
      bedCounts[house] = beds;
    }
  }

  // Ledger Months & Rows
  const rawMonths = tableToObjects(d.ledger_months);
  const rawLedgerRows = tableToObjects(d.ledger_rows);
  const rowsByMonth = new Map<string, Record<string, unknown>[]>();
  for (const lr of rawLedgerRows) {
    const m = String(lr.month || '');
    const arr = rowsByMonth.get(m) ?? [];
    arr.push(lr);
    rowsByMonth.set(m, arr);
  }

  const ledgerMonths: LedgerMonth[] = rawMonths
    .map((mRow) => {
      const month = String(mRow.month || '');
      const rawWeeks = safeJson<(string | null)[]>(mRow.weeks, []);
      const fridays = rawWeeks.filter((w): w is string => Boolean(w));
      const monthRowsRaw = rowsByMonth.get(month) ?? [];
      const rows: LedgerRow[] = monthRowsRaw.map((lr) => {
        const rawCells = safeJson<(string | null)[]>(lr.cells, []);
        const cells: Record<string, string> = {};
        rawWeeks.forEach((wk, idx) => {
          if (wk) {
            cells[wk] = String(rawCells[idx] ?? '');
          }
        });
        const weeklyRateCents = Number(lr.rent_cents) || 19000;
        const typedBalanceCents = parseBalanceCell(lr.balance);
        const baseRow: LedgerRow = {
          id: Number(lr.id),
          house: Number(lr.house) || 1,
          slot: Number(lr.position) || 1,
          label: String(lr.name || ''),
          residentId: lr.resident_id !== null && lr.resident_id !== undefined ? Number(lr.resident_id) : null,
          crossedOut: Number(lr.struck) === 1,
          priorBalanceCents: 0,
          weeklyRateCents,
          cells,
          typedBalanceCents,
          looksRight: true,
          note: String(lr.notes || ''),
        };
        const calc = computeLedgerRow(baseRow, fridays);
        const looksRight =
          typedBalanceCents === null
            ? true
            : Math.abs(typedBalanceCents - calc.computedBalanceCents) <= 50;
        return { ...baseRow, looksRight };
      });
      return { month, fridays, rows };
    })
    .sort((a, b) => a.month.localeCompare(b.month));

  // Meeting Lists & Entries
  const rawEntries = tableToObjects(d.meeting_entries);
  const entriesByList = new Map<number, MeetingEntry[]>();
  for (const e of rawEntries) {
    const listId = Number(e.list_id);
    const arr = entriesByList.get(listId) ?? [];
    arr.push({
      id: Number(e.id),
      date: String(e.meeting_date || ''),
      program: normalizeProgram(e.fellowship),
      meetingName: String(e.meeting_name || ''),
      location: String(e.location || ''),
      chairInitials: String(e.chair_name || ''),
      notes: [e.start_time, e.topic].filter(Boolean).join(' · '),
    });
    entriesByList.set(listId, arr);
  }
  const meetingLists: MeetingList[] = tableToObjects(d.meeting_lists).map((ml) => {
    const id = Number(ml.id);
    const resId = Number(ml.resident_id);
    const res = residentMap.get(resId);
    const weekStart = String(ml.week_start || '');
    return {
      id,
      residentId: resId,
      residentName: res?.displayName || `Resident #${resId}`,
      houseNumber: res?.houseNumber ?? 4,
      title: formatWeekRange(weekStart),
      weekStart,
      requiredCount: Number(ml.required_count) || 4,
      status: ml.status === 'submitted' ? 'submitted' : 'open',
      entries: entriesByList.get(id) ?? [],
      createdAt: String(ml.created_at || new Date().toISOString()),
    };
  });

  // Contracts
  const contracts: BehavioralContract[] = tableToObjects(d.contracts).map((c) => {
    const resId = Number(c.resident_id);
    const res = residentMap.get(resId);
    const id = Number(c.id);
    return {
      id,
      number: String(c.legacy_number || `BC-2026-${String(id).padStart(3, '0')}`),
      residentId: resId,
      residentName: res?.displayName || `Resident #${resId}`,
      houseNumber: res?.houseNumber ?? 4,
      meetingRequired: Number(c.meeting_required) === 1,
      meetingCount: Number(c.meeting_count) || 3,
      blackoutNoOvernights: Number(c.blackout_no_overnights) === 1,
      blackoutEssentialOnly: Number(c.blackout_essential_only) === 1,
      blackoutWithHousemate: Number(c.blackout_with_housemate) === 1,
      medsLocked: Number(c.meds_locked) === 1,
      customTerms: safeJson<string[]>(c.custom_terms, []),
      expiresOn: String(c.expires_on || ''),
      status: c.status === 'signed' ? 'signed' : c.status === 'void' ? 'void' : 'open',
      signedName: c.signed_name ? String(c.signed_name) : null,
      signedAt: c.signed_at ? String(c.signed_at) : null,
      signatureData: c.signature_data ? String(c.signature_data) : null,
      createdAt: String(c.created_at || new Date().toISOString()),
    };
  });

  // House Minutes
  const rawLines = tableToObjects(d.house_meeting_lines);
  const linesByMeeting = new Map<number, MinutesLine[]>();
  for (const l of rawLines) {
    const mid = Number(l.meeting_id);
    const resId = Number(l.resident_id);
    const res = residentMap.get(resId);
    const arr = linesByMeeting.get(mid) ?? [];
    arr.push({
      residentId: resId,
      residentName: res?.displayName || `Resident #${resId}`,
      sponsor: String(l.sponsor || ''),
      meetingCount: String(l.meeting_count ?? '0'),
      stepwork: String(l.stepwork || ''),
      chores: String(l.chores || ''),
      talkAbout: [l.talk_about, l.recovery].filter(Boolean).join(' · '),
      submittedAt: l.submitted_at ? String(l.submitted_at) : null,
    });
    linesByMeeting.set(mid, arr);
  }
  const minutes: HouseMinutes[] = tableToObjects(d.house_meetings).map((hm) => {
    const id = Number(hm.id);
    return {
      id,
      houseNumber: Number(hm.house_number) || 4,
      weekStart: String(hm.week_start || ''),
      notes: String(hm.notes || ''),
      lines: linesByMeeting.get(id) ?? [],
      updatedAt: String(hm.updated_at || hm.created_at || new Date().toISOString()),
    };
  });

  // Welcome Letters
  const letters: WelcomeLetter[] = tableToObjects(d.letters).map((l) => {
    const id = Number(l.id);
    const contactsRaw = safeJson<Record<string, string>>(l.contacts, {});
    const contacts: Record<LetterContactRole, string> = {
      manager: String(contactsRaw.manager || ''),
      housing: String(contactsRaw.housing || ''),
      clinical: String(contactsRaw.clinical || ''),
      outreach: String(contactsRaw.outreach || ''),
      therapist: String(contactsRaw.therapist || ''),
      case: String(contactsRaw.case || ''),
    };
    return {
      id,
      number: String(l.legacy_number || `LP-2026-${String(id).padStart(3, '0')}`),
      residentId: Number(l.resident_id),
      houseNumber: Number(l.house_number) || 4,
      intake: Number(l.intake) === 1,
      clientName: String(l.client_name || 'Resident'),
      weeklyRentCents: Number(l.weekly_rent_cents) || 19000,
      moveInDate: String(l.move_in_date || ''),
      contacts,
      status: l.status === 'signed' ? 'signed' : l.status === 'void' ? 'void' : 'open',
      signedName: l.signed_name ? String(l.signed_name) : null,
      signedAt: l.signed_at ? String(l.signed_at) : null,
      signatureData: l.signature_data ? String(l.signature_data) : null,
      createdAt: String(l.created_at || new Date().toISOString()),
    };
  });

  // Waitlist
  const waitlist: WaitlistPerson[] = tableToObjects(d.waitlist).map((w, idx) => ({
    id: Number(w.id),
    name: String(w.name || ''),
    phone: String(w.phone || ''),
    preferredHouse: w.preferred_house ? Number(w.preferred_house) : null,
    source: String(w.source || ''),
    addedOn: String(w.added_on || ''),
    notes: String(w.notes || ''),
    status: (w.status as WaitlistStatus) || 'waiting',
    order: Number(w.position) || idx + 1,
  }));

  // Saved Guests & Visitors
  const savedGuests: SavedGuest[] = tableToObjects(d.saved_guests).map((g) => ({
    id: Number(g.id),
    residentId: Number(g.resident_id),
    guestName: String(g.guest_name || ''),
    gender: g.gender === 'male' ? 'male' : 'female',
    recovery:
      g.recovery === 'sober' || g.recovery === 'neither' ? g.recovery : 'in_recovery',
    livesIn: String(g.lives_in || ''),
    emergencyContact: String(g.emergency_contact || ''),
  }));

  const visitors: VisitorRequest[] = tableToObjects(d.visits).map((v) => {
    const resId = Number(v.resident_id);
    const res = residentMap.get(resId);
    return {
      id: Number(v.id),
      residentId: resId,
      residentName: res?.displayName || `Resident #${resId}`,
      houseNumber: res?.houseNumber ?? 4,
      guestName: String(v.guest_name || ''),
      gender: v.gender === 'male' ? 'male' : 'female',
      recovery: v.recovery === 'sober' || v.recovery === 'neither' ? v.recovery : 'in_recovery',
      visitDate: String(v.visit_date || ''),
      arriveTime: String(v.arrive_time || ''),
      leaveTime: String(v.leave_time || ''),
      stayLength: String(v.stay_length || ''),
      livesIn: String(v.lives_in || ''),
      emergencyContact: String(v.emergency_contact || ''),
      basement: Number(v.basement) === 1,
      commonArea: Number(v.common_area) === 1,
      upstairs: Number(v.upstairs) === 1,
      toldGroup: Number(v.told_group) === 1,
      overnight: Number(v.overnight) === 1,
      note: String(v.note || ''),
      textedGroup: Number(v.texted_group) === 1,
      status: (v.status as VisitStatus) || 'pending',
      staffNote: String(v.staff_note || ''),
      createdAt: String(v.created_at || new Date().toISOString()),
    };
  });

  // Scholarships
  const scholarshipSources: ScholarshipSource[] = tableToObjects(d.scholarship_sources).map((s) => ({
    id: Number(s.id),
    name: String(s.name || ''),
    website: String(s.website || ''),
    phone: String(s.phone || ''),
    email: String(s.email || ''),
    covers: String(s.rules || ''),
    notes: String(s.notes || ''),
    retired: Boolean(s.retired_at),
  }));

  const scholarshipApps: ScholarshipApplication[] = tableToObjects(d.scholarship_applications).map((a) => {
    const resId = Number(a.resident_id);
    const res = residentMap.get(resId);
    return {
      id: Number(a.id),
      residentId: resId,
      residentName: res?.displayName || `Resident #${resId}`,
      houseNumber: res?.houseNumber ?? 4,
      sourceId: Number(a.source_id),
      status: (a.status as ScholarshipStatus) || 'planning',
      appliedOn: String(a.applied_on || ''),
      followUpOn: String(a.follow_up_on || ''),
      decidedOn: String(a.decided_on || ''),
      amountCents: a.amount_cents !== null && a.amount_cents !== undefined ? Number(a.amount_cents) : null,
      coversText: String(a.covers_text || ''),
      coversFrom: String(a.covers_from || ''),
      coversTo: String(a.covers_to || ''),
      denialReason: String(a.denial_reason || ''),
      notes: String(a.notes || ''),
      createdBy: String(a.created_by || 'Staff'),
      createdAt: String(a.created_at || new Date().toISOString()),
      updatedBy: a.updated_by ? String(a.updated_by) : null,
      updatedAt: a.updated_at ? String(a.updated_at) : null,
    };
  });

  // Notices & Audit log
  const notices: Notice[] = tableToObjects(d.notices).map((n) => ({
    id: Number(n.id),
    title: String(n.title || ''),
    body: String(n.body || ''),
    href: String(n.href || '/'),
    houseNumber: n.house_number !== null && n.house_number !== undefined ? Number(n.house_number) : null,
    createdAt: String(n.created_at || new Date().toISOString()),
    dismissed: Boolean(n.dismissed_at),
  }));

  const auditLog: AuditEntry[] = tableToObjects(d.audit_log)
    .map((a) => ({
      id: Number(a.id),
      action: String(a.action || ''),
      subject: String(a.subject || ''),
      detail: String(a.detail || ''),
      actorName: String(a.actor_name || ''),
      createdAt: String(a.created_at || new Date().toISOString()),
    }))
    .reverse();

  // Compute safe nextId above every existing numeric ID
  const allIds = [
    ...accounts.map((x) => x.id),
    ...residents.map((x) => x.id),
    ...formerResidents.map((x) => x.id),
    ...invoices.map((x) => x.id),
    ...meetingLists.map((x) => x.id),
    ...contracts.map((x) => x.id),
    ...minutes.map((x) => x.id),
    ...letters.map((x) => x.id),
    ...waitlist.map((x) => x.id),
    ...savedGuests.map((x) => x.id),
    ...visitors.map((x) => x.id),
    ...scholarshipSources.map((x) => x.id),
    ...scholarshipApps.map((x) => x.id),
    ...notices.map((x) => x.id),
    ...auditLog.map((x) => x.id),
    ...rawLedgerRows.map((x) => Number(x.id) || 0),
    ...paymentRows.map((x) => Number(x.id) || 0),
    ...rawEntries.map((x) => Number(x.id) || 0),
  ];
  const maxId = allIds.reduce((acc, n) => (Number.isFinite(n) && n > acc ? n : acc), 100);

  const state: AppState = {
    version: 1,
    nextId: maxId + 1,
    accounts,
    currentAccountId: null,
    accountPolicy: {
      houseKey,
      staffSignupMode: 'house_key',
      maxAccounts: 100,
    },
    seededFromBackupAt: raw.madeAt || new Date().toISOString(),
    bedCounts,
    residents,
    formerResidents,
    invoices,
    backRentInvoices: [],
    ledgerMonths,
    waitlist,
    meetingLists,
    contracts,
    minutes,
    letters,
    savedGuests,
    visitors,
    scholarshipSources,
    scholarshipApps,
    notices,
    auditLog,
  };

  const summary: BackupImportSummary = {
    residents: residents.length,
    accounts: accounts.length,
    invoices: invoices.length,
    ledgerMonths: ledgerMonths.length,
    ledgerRows: ledgerMonths.reduce((s, m) => s + m.rows.length, 0),
    meetingLists: meetingLists.length,
    contracts: contracts.length,
    minutes: minutes.length,
    letters: letters.length,
    formerResidents: formerResidents.length,
    houseKey,
  };

  return { state, summary };
}

export function parseBackupJson(rawText: string):
  | { ok: true; state: AppState; summary: BackupImportSummary }
  | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'That file is not a valid JSON object.' };
    }
    if (parsed.format === 'novak-house-backup' && parsed.data) {
      const converted = convertNovakBackupToAppState(parsed as unknown as RawNovakBackup);
      return { ok: true, state: converted.state, summary: converted.summary };
    }
    if (parsed.version === 1 && Array.isArray(parsed.accounts) && Array.isArray(parsed.residents)) {
      const st = parsed as unknown as AppState;
      const ledgerRows = (st.ledgerMonths || []).reduce((s, m) => s + (m.rows?.length || 0), 0);
      return {
        ok: true,
        state: { ...st, currentAccountId: null },
        summary: {
          residents: st.residents.length,
          accounts: st.accounts.length,
          invoices: (st.invoices || []).length,
          ledgerMonths: (st.ledgerMonths || []).length,
          ledgerRows,
          meetingLists: (st.meetingLists || []).length,
          contracts: (st.contracts || []).length,
          minutes: (st.minutes || []).length,
          letters: (st.letters || []).length,
          formerResidents: (st.formerResidents || []).length,
          houseKey: st.accountPolicy?.houseKey || DEFAULT_HOUSE_KEY,
        },
      };
    }
    return {
      ok: false,
      error: 'Unrecognized backup format. Upload a Novak House backup JSON file.',
    };
  } catch {
    return { ok: false, error: 'Could not read that JSON file. Check that it is valid JSON.' };
  }
}

export async function fetchBundledBackupState(): Promise<
  { state: AppState; summary: BackupImportSummary } | null
> {
  try {
    const resp = await fetch(BUNDLED_BACKUP_URL);
    if (!resp.ok) return null;
    const text = await resp.text();
    const res = parseBackupJson(text);
    return res.ok ? { state: res.state, summary: res.summary } : null;
  } catch {
    return null;
  }
}

export function exportAppStateBackup(state: AppState, exportedBy: string): string {
  const safeSnapshot: AppState & { exportedAt: string; exportedBy: string } = {
    ...state,
    currentAccountId: null,
    exportedAt: new Date().toISOString(),
    exportedBy,
  };
  return JSON.stringify(safeSnapshot, null, 2);
}
