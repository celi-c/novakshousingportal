import { HOUSES, ORG } from './constants';
import { getFridaysInMonth, todayIso } from './format';
import { clearGoogleAccessToken } from './googleAuth';
import type { Invoice, LedgerRow, Resident } from './types';

export class GoogleAuthExpiredError extends Error {
  constructor(message = 'Your Google connection expired. Please sign in with Google again.') {
    super(message);
    this.name = 'GoogleAuthExpiredError';
  }
}

export interface SharedDriveInfo {
  id: string;
  name: string;
}

export interface DriveSpreadsheetFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
  driveId?: string;
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
  rowCount?: number;
  columnCount?: number;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  sheets: SheetTabInfo[];
}

async function googleFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401) {
    clearGoogleAccessToken();
    throw new GoogleAuthExpiredError();
  }
  if (!res.ok) {
    let msg = `Google API request failed (${res.status})`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json?.error?.message) msg = json.error.message;
    } catch {
      // ignore json parse failure
    }
    throw new Error(msg);
  }
  return res;
}

export async function listSharedDrives(token: string): Promise<SharedDriveInfo[]> {
  const url = 'https://www.googleapis.com/drive/v3/drives?pageSize=50&fields=drives(id,name)';
  const res = await googleFetch(url, token);
  const data = (await res.json()) as { drives?: SharedDriveInfo[] };
  return (data.drives ?? []).sort((a, b) => a.name.localeCompare(b.name));
}

export async function listDriveSpreadsheets(
  token: string,
  opts: { driveId?: string; query?: string }
): Promise<DriveSpreadsheetFile[]> {
  const qParts = [
    'trashed = false',
    "(mimeType = 'application/vnd.google-apps.spreadsheet' or mimeType = 'text/csv')",
  ];
  if (opts.query?.trim()) {
    const safeQ = opts.query.trim().replace(/'/g, "\\'");
    qParts.push(`name contains '${safeQ}'`);
  }

  const params = new URLSearchParams({
    q: qParts.join(' and '),
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink,driveId)',
    orderBy: 'modifiedTime desc',
    pageSize: '50',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  if (opts.driveId && opts.driveId !== 'ALL' && opts.driveId !== 'MY_DRIVE') {
    params.set('corpora', 'drive');
    params.set('driveId', opts.driveId);
  } else if (opts.driveId === 'MY_DRIVE') {
    params.set('corpora', 'user');
  } else {
    params.set('corpora', 'allDrives');
  }

  const res = await googleFetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, token);
  const data = (await res.json()) as { files?: DriveSpreadsheetFile[] };
  return data.files ?? [];
}

export async function downloadDriveCsv(token: string, fileId: string): Promise<string> {
  const res = await googleFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    token
  );
  return res.text();
}

export async function getSpreadsheetMetadata(
  token: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=spreadsheetId,properties.title,sheets(properties(sheetId,title,gridProperties))`;
  const res = await googleFetch(url, token);
  const data = (await res.json()) as {
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: { properties?: { sheetId?: number; title?: string; gridProperties?: { rowCount?: number; columnCount?: number } } }[];
  };
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Untitled spreadsheet',
    sheets: (data.sheets ?? []).map((s, idx) => ({
      sheetId: s.properties?.sheetId ?? idx,
      title: s.properties?.title || `Tab ${idx + 1}`,
      rowCount: s.properties?.gridProperties?.rowCount,
      columnCount: s.properties?.gridProperties?.columnCount,
    })),
  };
}

export function quoteSheetTitle(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

export async function getSheetValues(
  token: string,
  spreadsheetId: string,
  sheetTitle: string,
  rangeSuffix = 'A1:AD250'
): Promise<string[][]> {
  const range = `${quoteSheetTitle(sheetTitle)}!${rangeSuffix}`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`;
  const res = await googleFetch(url, token);
  const data = (await res.json()) as { values?: string[][] };
  return data.values ?? [];
}

export async function appendSheetRows(
  token: string,
  spreadsheetId: string,
  sheetTitle: string,
  rows: (string | number)[][]
): Promise<number> {
  const range = `${quoteSheetTitle(sheetTitle)}!A1`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
  const res = await googleFetch(url, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ values: rows }),
  });
  const data = (await res.json()) as { updates?: { updatedRows?: number } };
  return data.updates?.updatedRows ?? rows.length;
}

export async function updateSheetCellsBatch(
  token: string,
  spreadsheetId: string,
  updates: { range: string; values: (string | number)[][] }[]
): Promise<number> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values:batchUpdate`;
  const res = await googleFetch(url, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: updates,
    }),
  });
  const data = (await res.json()) as { totalUpdatedCells?: number };
  return data.totalUpdatedCells ?? 0;
}

export function parseCsvText(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csv[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (csv[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export function matchHouseFromLabel(rawCell: string): number | null {
  const s = rawCell.trim().toLowerCase();
  if (!s) return null;
  if (s.startsWith('1211') || s === 'house 1' || s === 'h1') return 1;
  if (s.startsWith('1212') || s === 'house 2' || s === 'h2') return 2;
  if (s.startsWith('1300') || s === 'house 3' || s === 'h3') return 3;
  if (s.startsWith('200 n broom') || s === '200' || s === 'house 4' || s === 'h4') return 4;
  if (s.startsWith('2020 n washington') || s === '2020' || s === 'house 5' || s === 'h5') return 5;
  if (s.startsWith('231 n broom') || s === '231' || s === 'house 6' || s === 'h6') return 6;
  if (s.startsWith('4010 n ship') || s.startsWith('4010') || s === 'house 7' || s === 'h7') return 7;
  for (const h of HOUSES) {
    const streetPrefix = h.street.split(' ').slice(0, 2).join(' ').toLowerCase();
    if (s.startsWith(streetPrefix)) return h.id;
  }
  return null;
}

function inferYearFromContext(tabName?: string, fileName?: string): number {
  const combined = `${tabName || ''} ${fileName || ''}`;
  const m = /\b(202[4-9]|203\d)\b/.exec(combined);
  if (m) return Number(m[1]);
  return Number(todayIso().slice(0, 4));
}

function parseDateColumnHeader(raw: string, fallbackYear: number): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const mdy = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(s);
  if (!mdy) return null;
  const month = Number(mdy[1]);
  const day = Number(mdy[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  let year = fallbackYear;
  if (mdy[3]) {
    const y = Number(mdy[3]);
    year = y < 100 ? 2000 + y : y;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseSheetBalanceCents(rawInput: string): number | null {
  const s = (rawInput || '').trim();
  if (!s) return null;
  // Credit notation like (+20) or (+220) in 2026 sheet means resident has a credit -> negative balance owed
  const parenCredit = /^\(\s*\+?\$?\s*([\d,]+(?:\.\d{1,2})?)\s*\)$/.exec(s);
  if (parenCredit) {
    return -Math.round(Number(parenCredit[1].replace(/,/g, '')) * 100);
  }
  const clean = s.replace(/[$,\s]/g, '');
  if (/^-?\d+(?:\.\d{1,2})?$/.test(clean)) {
    return Math.round(Number(clean) * 100);
  }
  return null;
}

export interface ParsedLedgerSheet {
  kind: 'ledger';
  month: string;
  fridays: string[];
  rows: (Omit<LedgerRow, 'id' | 'residentId'> & {
    sheetRowIndex: number; // 1-indexed sheet row for writing back
    matchedResidentName: string | null;
    paymentMethodHint: string;
  })[];
  fridayColumnLetters: Record<string, string>; // YYYY-MM-DD -> col letter e.g. 'L'
}

export interface ParsedResidentsSheet {
  kind: 'residents';
  entries: {
    clientNumber?: number | null;
    name: string;
    houseNumber: number;
    status: 'active' | 'moved_out';
    weeklyRentCents: number;
    moveInDate: string;
    moveOutDate: string;
    owedCents?: number | null;
    stillOwesCents?: number | null;
    ban?: 'no' | 'yes';
    banReason?: string;
    notes: string;
  }[];
}

export interface ParsedAppPaymentsSheet {
  kind: 'app_payments';
  existingKeys: Set<string>;
  rows: string[][];
}

export interface ParsedInstructionsSheet {
  kind: 'instructions';
  title: string;
  rules: { label: string; description: string }[];
}

export type InspectedSheet =
  | ParsedLedgerSheet
  | ParsedResidentsSheet
  | ParsedAppPaymentsSheet
  | ParsedInstructionsSheet
  | { kind: 'raw'; rows: string[][] };

export function colIndexToLetter(index: number): string {
  let n = index;
  let s = '';
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

export function inspectSheetGrid(
  grid: string[][],
  opts?: { tabName?: string; fileName?: string; residents?: Resident[] }
): InspectedSheet {
  if (grid.length === 0) return { kind: 'raw', rows: [] };

  const firstCell = (grid[0]?.[0] || '').trim().toLowerCase();
  if (
    opts?.tabName?.toLowerCase().includes('instruction') ||
    firstCell.includes('payment tracking 2027') ||
    grid.some((r) => (r[0] || '').trim().toLowerCase() === 'what to type in a friday box')
  ) {
    const rules = grid
      .slice(1)
      .filter((r) => (r[0] || '').trim() && (r[1] || '').trim())
      .map((r) => ({ label: r[0].trim(), description: r[1].trim() }));
    return {
      kind: 'instructions',
      title: grid[0]?.[0]?.trim() || opts?.tabName || 'Sheet Instructions',
      rules,
    };
  }

  // Check if App payments tab
  const headerRow0 = (grid[0] ?? []).map((c) => c.trim().toLowerCase());
  if (
    opts?.tabName?.toLowerCase() === 'app payments' ||
    (headerRow0.includes('invoice') && headerRow0.includes('key') && headerRow0.includes('resident'))
  ) {
    const keyIdx = headerRow0.indexOf('key');
    const existingKeys = new Set<string>();
    if (keyIdx >= 0) {
      for (let r = 1; r < grid.length; r++) {
        const k = (grid[r]?.[keyIdx] || '').trim();
        if (k) existingKeys.add(k);
      }
    }
    return { kind: 'app_payments', existingKeys, rows: grid };
  }

  // Check if Residents master tab
  if (
    opts?.tabName?.toLowerCase() === 'residents' ||
    (headerRow0.includes('name') && headerRow0.includes('house') && headerRow0.includes('status'))
  ) {
    const numIdx = headerRow0.findIndex(
      (h) => h === 'no' || h === 'no.' || h === '#' || h === 'number' || h === 'client #' || h === 'client no' || h === 'id'
    );
    const nameIdx = headerRow0.findIndex((h) => h === 'name' || h === 'resident');
    const houseIdx = headerRow0.findIndex((h) => h.includes('house'));
    const statusIdx = headerRow0.findIndex((h) => h.includes('status'));
    const rateIdx = headerRow0.findIndex((h) => h.includes('rate') || h.includes('rent'));
    const moveInIdx = headerRow0.findIndex((h) => h.includes('move in') || h.includes('moved in'));
    const moveOutIdx = headerRow0.findIndex((h) => h.includes('move out') || h.includes('moved out') || h.includes('when they left'));
    const owedIdx = headerRow0.findIndex((h) => h.includes('what they owed') || h === 'owed' || h.includes('owed at'));
    const stillOwesIdx = headerRow0.findIndex((h) => h.includes('still owes') || h.includes('still owe'));
    const banIdx = headerRow0.findIndex((h) => h === 'ban' || h === 'ban?' || h.includes('do not re-admit'));
    const whyIdx = headerRow0.findIndex((h) => h === 'why' || h.includes('ban reason') || h === 'reason');
    const notesIdx = headerRow0.findIndex((h) => h.includes('note'));

    const entries: ParsedResidentsSheet['entries'] = [];
    for (let i = 1; i < grid.length; i++) {
      const r = grid[i] ?? [];
      const name = (r[nameIdx] || '').trim();
      if (!name) continue;
      const rawNum = numIdx >= 0 ? Number(String(r[numIdx] || '').replace(/[^0-9]/g, '')) : NaN;
      const clientNumber = Number.isFinite(rawNum) && rawNum > 0 ? rawNum : null;
      const houseRaw = r[houseIdx] || '';
      const houseNum =
        matchHouseFromLabel(houseRaw) ||
        (/^house\s*(\d+)/i.exec(houseRaw)?.[1] ? Number(/^house\s*(\d+)/i.exec(houseRaw)![1]) : Number(houseRaw) || 1);
      const statusRaw = (r[statusIdx] || '').trim().toLowerCase();
      const status: 'active' | 'moved_out' =
        statusRaw.includes('moved') || statusRaw.includes('out') || statusRaw.includes('former')
          ? 'moved_out'
          : 'active';
      const rateNum = Number((r[rateIdx] || '190').replace(/[^0-9.]/g, '')) || 190;
      const owedCents = owedIdx >= 0 ? parseSheetBalanceCents(r[owedIdx] || '') : null;
      const stillOwesCents = stillOwesIdx >= 0 ? parseSheetBalanceCents(r[stillOwesIdx] || '') : owedCents;
      const banRaw = (banIdx >= 0 ? r[banIdx] : '')?.trim().toLowerCase() || '';
      const ban: 'no' | 'yes' =
        banRaw === 'yes' || banRaw === 'y' || banRaw === 'true' || banRaw.includes('ban') ? 'yes' : 'no';
      const banReason = (whyIdx >= 0 ? r[whyIdx] : '')?.trim() || '';

      entries.push({
        clientNumber,
        name,
        houseNumber: houseNum,
        status,
        weeklyRentCents: Math.round(rateNum * 100),
        moveInDate: (moveInIdx >= 0 ? r[moveInIdx] : '')?.trim() || todayIso(),
        moveOutDate: (moveOutIdx >= 0 ? r[moveOutIdx] : '')?.trim() || '',
        owedCents,
        stillOwesCents,
        ban,
        banReason,
        notes: (notesIdx >= 0 ? r[notesIdx] : '')?.trim() || '',
      });
    }
    if (entries.length > 0) {
      return { kind: 'residents', entries };
    }
  }

  // Otherwise try parsing as a Monthly Payment Tracking sheet
  const fallbackYear = inferYearFromContext(opts?.tabName, opts?.fileName);
  let dateHeaderRowIdx = -1;
  let dateCols: { colIdx: number; iso: string }[] = [];

  for (let r = 0; r < Math.min(8, grid.length); r++) {
    const candidates: { colIdx: number; iso: string }[] = [];
    const row = grid[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      const iso = parseDateColumnHeader(row[c] || '', fallbackYear);
      if (iso) candidates.push({ colIdx: c, iso });
    }
    if (candidates.length >= 3) {
      dateHeaderRowIdx = r;
      dateCols = candidates;
      break;
    }
  }

  if (dateHeaderRowIdx === -1 || dateCols.length === 0) {
    return { kind: 'raw', rows: grid };
  }

  const firstFridayCol = dateCols[0].colIdx;
  const lastFridayCol = dateCols[dateCols.length - 1].colIdx;
  const monthKey = dateCols[0].iso.slice(0, 7);
  const fridays = dateCols.map((d) => d.iso);
  const fridayColumnLetters: Record<string, string> = {};
  for (const d of dateCols) {
    fridayColumnLetters[d.iso] = colIndexToLetter(d.colIdx);
  }

  // Detect optional BALANCE / PRIOR / NOTE columns on header row
  const hdr = (grid[dateHeaderRowIdx] ?? []).map((c) => c.trim().toLowerCase());
  let balanceCol = hdr.findIndex((h, idx) => idx > lastFridayCol && (h.includes('balance') || h === 'bal'));
  const priorCol = hdr.findIndex((h, idx) => idx < firstFridayCol && (h.includes('last month') || h.includes('prior') || h.includes('from 202')));
  if (balanceCol === -1) {
    // 2026 sheet leaves Balance header blank at column ~18 (about 3 columns after last Friday)
    // Scan resident rows after dateHeaderRowIdx for the numeric balance column
    const score = new Map<number, number>();
    for (let r = dateHeaderRowIdx + 1; r < grid.length; r++) {
      const row = grid[r] ?? [];
      if (!(row[1] || '').trim()) continue;
      for (let c = lastFridayCol + 1; c <= Math.min(row.length - 1, lastFridayCol + 5); c++) {
        const val = (row[c] || '').trim();
        if (val && parseSheetBalanceCents(val) !== null) {
          score.set(c, (score.get(c) ?? 0) + 1);
        }
      }
    }
    let bestC = -1;
    let bestCount = 0;
    for (const [c, cnt] of score.entries()) {
      if (cnt > bestCount) {
        bestC = c;
        bestCount = cnt;
      }
    }
    if (bestC !== -1) balanceCol = bestC;
  }

  let currentHouse = 1;
  const houseSlots = new Map<number, number>();
  const rows: ParsedLedgerSheet['rows'] = [];
  const resLookup = new Map((opts?.residents ?? []).map((r) => [r.displayName.trim().toLowerCase(), r]));

  for (let r = dateHeaderRowIdx + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const col0 = (row[0] || '').trim();
    const detectedHouse = matchHouseFromLabel(col0);
    if (detectedHouse !== null) {
      currentHouse = detectedHouse;
    }

    const rawName = (row[1] || '').trim();
    if (!rawName) continue;

    // Normalize "Opem", "open bed", "open" -> "Open"
    const lowerName = rawName.toLowerCase();
    const isOpen = lowerName === 'open' || lowerName === 'opem' || lowerName === 'open bed';
    const label = isOpen ? 'Open' : rawName;

    const rateNum = Number((row[2] || '').replace(/[^0-9.]/g, ''));
    const weeklyRateCents = rateNum > 0 ? Math.round(rateNum * 100) : ORG.weeklyRentCents;

    const cells: Record<string, string> = {};
    for (const dc of dateCols) {
      cells[dc.iso] = (row[dc.colIdx] || '').trim();
    }

    const rawBal = balanceCol >= 0 ? (row[balanceCol] || '').trim() : '';
    const typedBalanceCents = isOpen ? null : parseSheetBalanceCents(rawBal);
    const priorRaw = priorCol >= 0 ? (row[priorCol] || '').trim() : '';
    const priorBalanceCents = parseSheetBalanceCents(priorRaw) ?? 0;

    // Gather notes & payment method hints from columns after balanceCol (or after lastFridayCol + 1)
    const noteStart = balanceCol >= 0 ? balanceCol + 1 : lastFridayCol + 1;
    const extraParts = row
      .slice(noteStart)
      .map((c) => c.trim())
      .filter(Boolean);
    const methodMatch = extraParts.find((p) =>
      /^(auto\s*books|autbooks|money\s*order|square|check|cash|zelle|cash\s*app)$/i.test(p)
    );
    const noteText = extraParts.filter((p) => p !== methodMatch).join(' · ');
    const fullNote = [noteText, methodMatch ? `Method: ${methodMatch}` : ''].filter(Boolean).join(' · ');

    const slot = (houseSlots.get(currentHouse) ?? 0) + 1;
    houseSlots.set(currentHouse, slot);

    const matched = isOpen ? null : resLookup.get(label.toLowerCase()) ?? null;

    rows.push({
      house: currentHouse,
      slot,
      label,
      crossedOut: false,
      priorBalanceCents,
      weeklyRateCents,
      cells,
      typedBalanceCents,
      looksRight: typedBalanceCents !== null,
      note: fullNote,
      sheetRowIndex: r + 1,
      matchedResidentName: matched?.displayName ?? null,
      paymentMethodHint: methodMatch ?? '',
    });
  }

  return {
    kind: 'ledger',
    month: monthKey,
    fridays: fridays.length > 0 ? fridays : getFridaysInMonth(monthKey),
    rows,
    fridayColumnLetters,
  };
}

export interface PendingAppPaymentRow {
  key: string;
  date: string;
  residentName: string;
  houseLabel: string;
  amountDollars: string;
  method: string;
  receivedBy: string;
  invoiceNumber: string;
  note: string;
}

export function buildPendingAppPayments(
  invoices: Invoice[],
  existingKeys: Set<string>,
  localSyncedKeys: string[]
): PendingAppPaymentRow[] {
  const seen = new Set([...existingKeys, ...localSyncedKeys]);
  const pending: PendingAppPaymentRow[] = [];

  for (const inv of invoices) {
    if (inv.recordsOnly) continue;
    const houseInfo = HOUSES.find((h) => h.id === inv.houseNumber);
    const houseLabel = houseInfo ? `House ${houseInfo.id} (${houseInfo.street})` : `House ${inv.houseNumber}`;
    for (const p of inv.payments) {
      const key = `NH-PAY-${inv.number}-${p.id}`;
      if (seen.has(key)) continue;
      pending.push({
        key,
        date: p.paidDate || p.createdAt.slice(0, 10),
        residentName: inv.residentName,
        houseLabel,
        amountDollars: (p.amountCents / 100).toFixed(2),
        method: p.method,
        receivedBy: p.recordedBy,
        invoiceNumber: inv.number,
        note: p.note,
      });
    }
  }

  return pending.sort((a, b) => a.date.localeCompare(b.date));
}

export const APP_PAYMENTS_DEDUPE_APPS_SCRIPT = `/**
 * Novak House — Prevent Duplicate Payments in "App payments"
 * Setup:
 * 1. Open your Payment Tracking Google Sheet.
 * 2. Go to Extensions -> Apps Script, replace any starter code with this script, and Save.
 * 3. Reload the Google Sheet, then click menu:
 *    Novak House -> Enable auto duplicate guard
 */

var APP_PAYMENTS_TAB_NAME = 'App payments';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Novak House')
    .addItem('Remove duplicate payments now', 'dedupeAppPaymentsManual')
    .addItem('Enable auto duplicate guard', 'installDuplicateGuardTrigger')
    .addToUi();
}

function installDuplicateGuardTrigger() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'onSheetChangeGuard') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger('onSheetChangeGuard')
    .forSpreadsheet(ss)
    .onChange()
    .create();

  SpreadsheetApp.getUi().alert(
    'Auto duplicate guard is enabled. Any duplicate payment uploaded to "' +
      APP_PAYMENTS_TAB_NAME +
      '" will be automatically removed.'
  );
}

// Fires automatically when the app appends rows via the Sheets API
function onSheetChangeGuard(e) {
  dedupeAppPayments(false);
}

// Fires immediately when someone pastes or edits rows in the sheet
function onEdit(e) {
  if (!e || !e.range) return;
  var sheet = e.range.getSheet();
  if (sheet.getName().trim().toLowerCase() !== APP_PAYMENTS_TAB_NAME.toLowerCase()) return;
  dedupeAppPayments(true);
}

function dedupeAppPaymentsManual() {
  var removed = dedupeAppPayments(false);
  SpreadsheetApp.getUi().alert(
    removed === 0
      ? 'No duplicate payments found.'
      : 'Removed ' + removed + ' duplicate payment row(s).'
  );
}

function findAppPaymentsSheet_(ss) {
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (sheets[i].getName().trim().toLowerCase() === APP_PAYMENTS_TAB_NAME.toLowerCase()) {
      return sheets[i];
    }
  }
  return null;
}

function dedupeAppPayments(showToast) {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) return 0;

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = findAppPaymentsSheet_(ss);
    if (!sheet) return 0;

    var lastRow = sheet.getLastRow();
    var lastCol = sheet.getLastColumn();
    if (lastRow < 2 || lastCol < 1) return 0;

    var values = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
    var headers = values[0].map(function (h) {
      return String(h || '').trim().toLowerCase();
    });

    var keyCol = headers.indexOf('key');
    var dateCol = headers.indexOf('date');
    var resCol = headers.indexOf('resident');
    var amtCol = headers.indexOf('amount');
    var methodCol = headers.indexOf('method');
    var invCol = headers.indexOf('invoice');

    // Default A:H layout: Date, Resident, House, Amount, Method, Received by, Invoice, Key
    if (keyCol === -1 && lastCol >= 8) keyCol = 7;
    if (dateCol === -1) dateCol = 0;
    if (resCol === -1 && lastCol >= 2) resCol = 1;
    if (amtCol === -1 && lastCol >= 4) amtCol = 3;
    if (methodCol === -1 && lastCol >= 5) methodCol = 4;
    if (invCol === -1 && lastCol >= 7) invCol = 6;

    var seenKeys = {};
    var seenComposites = {};
    var rowsToDelete = [];

    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      var key = keyCol >= 0 ? String(row[keyCol] || '').trim() : '';

      if (key) {
        if (seenKeys[key]) {
          rowsToDelete.push(r + 1); // 1-indexed sheet row
          continue;
        }
        seenKeys[key] = true;
      } else {
        var d = dateCol >= 0 ? String(row[dateCol] || '').trim().toLowerCase() : '';
        var res = resCol >= 0 ? String(row[resCol] || '').trim().toLowerCase() : '';
        var amt = amtCol >= 0 ? String(row[amtCol] || '').trim().replace(/[$,\\s]/g, '') : '';
        var mth = methodCol >= 0 ? String(row[methodCol] || '').trim().toLowerCase() : '';
        var inv = invCol >= 0 ? String(row[invCol] || '').trim().toLowerCase() : '';

        if (!res && !amt) continue;

        var composite = [d, res, amt, mth, inv].join('|');
        if (seenComposites[composite]) {
          rowsToDelete.push(r + 1);
          continue;
        }
        seenComposites[composite] = true;
      }
    }

    // Delete bottom-up so row numbers do not shift
    for (var i = rowsToDelete.length - 1; i >= 0; i--) {
      sheet.deleteRow(rowsToDelete[i]);
    }

    if (showToast && rowsToDelete.length > 0) {
      ss.toast(
        'Removed ' + rowsToDelete.length + ' duplicate payment row(s).',
        'Novak House Duplicate Guard',
        5
      );
    }

    return rowsToDelete.length;
  } finally {
    lock.releaseLock();
  }
}`;

