import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Search,
  Send,
  Upload,
  X,
} from 'lucide-react';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import {
  Banner,
  Button,
  Card,
  CheckboxRow,
  EmptyState,
  Field,
  PageHeader,
  buttonClass,
  inputClass,
} from '../components/ui';
import { HOUSES } from '../lib/constants';
import {
  cn,
  formatMoney,
  formatMonth,
  formatShortDate,
  formatTimestamp,
  isCoordinator,
} from '../lib/format';
import {
  getGoogleAccessToken,
  googleSignIn,
  googleSignOut,
  initGoogleAuth,
} from '../lib/googleAuth';
import { Link, navigate } from '../lib/router';
import {
  APP_PAYMENTS_DEDUPE_APPS_SCRIPT,
  GoogleAuthExpiredError,
  appendSheetRows,
  buildPendingAppPayments,
  downloadDriveCsv,
  getSheetValues,
  getSpreadsheetMetadata,
  inspectSheetGrid,
  listDriveSpreadsheets,
  listSharedDrives,
  parseCsvText,
  quoteSheetTitle,
  updateSheetCellsBatch,
  type DriveSpreadsheetFile,
  type InspectedSheet,
  type PendingAppPaymentRow,
  type SharedDriveInfo,
  type SpreadsheetMetadata,
} from '../lib/sheetSync';
import { useStore } from '../lib/store';

interface CellWriteOp {
  rowLabel: string;
  house: number;
  fridayIso: string;
  range: string;
  oldVal: string;
  newVal: string;
}

type ConfirmAction =
  | {
      kind: 'append_payments';
      spreadsheetId: string;
      spreadsheetName: string;
      tabTitle: string;
      rows: PendingAppPaymentRow[];
      hasHeader: boolean;
    }
  | {
      kind: 'update_ledger_cells';
      spreadsheetId: string;
      spreadsheetName: string;
      tabTitle: string;
      ops: CellWriteOp[];
    };

export function SheetsSyncPage() {
  const {
    state,
    access,
    importLedgerFromSheet,
    importResidentsFromSheet,
    updateSheetSyncConfig,
    markPaymentsSyncedToSheet,
  } = useStore();

  // Google Workspace Auth state
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [token, setToken] = useState<string | null>(() => getGoogleAccessToken());
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Shared Drive & File browsing state
  const [drives, setDrives] = useState<SharedDriveInfo[]>([]);
  const [selectedDriveId, setSelectedDriveId] = useState<string>(
    state.sheetSync?.driveId || 'ALL'
  );
  const [fileQuery, setFileQuery] = useState('');
  const [files, setFiles] = useState<DriveSpreadsheetFile[]>([]);
  const [loadingDrives, setLoadingDrives] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Active Spreadsheet & Tab state
  const [activeMeta, setActiveMeta] = useState<SpreadsheetMetadata | null>(null);
  const [selectedTab, setSelectedTab] = useState<string>(state.sheetSync?.ledgerTab || '');
  const [appPaymentsTab, setAppPaymentsTab] = useState<string>(
    state.sheetSync?.appPaymentsTab || 'App payments'
  );
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [inspected, setInspected] = useState<InspectedSheet | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>('');

  // App payments tab live check
  const [existingPaymentKeys, setExistingPaymentKeys] = useState<Set<string>>(new Set());
  const [appPaymentsHasHeader, setAppPaymentsHasHeader] = useState(true);

  // Import & confirmation controls
  const [createMissingRes, setCreateMissingRes] = useState(true);
  const [statusBanner, setStatusBanner] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [isWriting, setIsWriting] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  useEffect(() => {
    const existing = getGoogleAccessToken();
    if (existing) {
      setToken(existing);
      setNeedsAuth(false);
    }
    const unsub = initGoogleAuth(
      (u, t) => {
        setGoogleUser(u);
        setToken(t);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setGoogleUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsub;
  }, []);

  const handleAuthExpired = useCallback((err: unknown): boolean => {
    if (err instanceof GoogleAuthExpiredError) {
      setToken(null);
      setNeedsAuth(true);
      setAuthNotice(err.message);
      return true;
    }
    return false;
  }, []);

  const loadDrivesAndFiles = useCallback(
    async (accessToken: string, driveId: string, q: string) => {
      setLoadingDrives(true);
      setLoadingFiles(true);
      setDriveError(null);
      try {
        const [driveList, fileList] = await Promise.all([
          listSharedDrives(accessToken),
          listDriveSpreadsheets(accessToken, { driveId, query: q }),
        ]);
        setDrives(driveList);
        setFiles(fileList);
      } catch (err) {
        if (!handleAuthExpired(err)) {
          setDriveError(err instanceof Error ? err.message : 'Could not load Google Drive files.');
        }
      } finally {
        setLoadingDrives(false);
        setLoadingFiles(false);
      }
    },
    [handleAuthExpired]
  );

  const refreshFilesOnly = useCallback(
    async (accessToken: string, driveId: string, q: string) => {
      setLoadingFiles(true);
      setDriveError(null);
      try {
        const fileList = await listDriveSpreadsheets(accessToken, { driveId, query: q });
        setFiles(fileList);
      } catch (err) {
        if (!handleAuthExpired(err)) {
          setDriveError(err instanceof Error ? err.message : 'Could not list spreadsheets.');
        }
      } finally {
        setLoadingFiles(false);
      }
    },
    [handleAuthExpired]
  );

  useEffect(() => {
    if (token && !needsAuth) {
      void loadDrivesAndFiles(token, selectedDriveId, '');
    }
  }, [token, needsAuth]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleGoogleConnect = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const res = await googleSignIn();
      setGoogleUser(res.user);
      setToken(res.accessToken);
      setNeedsAuth(false);
    } catch (err) {
      setAuthNotice(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or blocked. Allow pop-ups and try again.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleDisconnect = async () => {
    await googleSignOut();
    setToken(null);
    setGoogleUser(null);
    setNeedsAuth(true);
    setActiveMeta(null);
    setInspected(null);
    setDrives([]);
    setFiles([]);
  };

  const inspectTab = useCallback(
    async (accessToken: string, meta: SpreadsheetMetadata, tabTitle: string) => {
      setSelectedTab(tabTitle);
      setLoadingSheet(true);
      setSheetError(null);
      try {
        const values = await getSheetValues(accessToken, meta.spreadsheetId, tabTitle);
        const parsed = inspectSheetGrid(values, {
          tabName: tabTitle,
          fileName: meta.title,
          residents: state.residents,
        });
        setInspected(parsed);
        setSourceLabel(`${meta.title} · ${tabTitle}`);
        updateSheetSyncConfig({
          spreadsheetId: meta.spreadsheetId,
          spreadsheetName: meta.title,
          ledgerTab: tabTitle,
        });
      } catch (err) {
        if (!handleAuthExpired(err)) {
          setSheetError(err instanceof Error ? err.message : 'Could not read that sheet tab.');
        }
      } finally {
        setLoadingSheet(false);
      }
    },
    [state.residents, updateSheetSyncConfig, handleAuthExpired]
  );

  const loadAppPaymentsKeys = useCallback(
    async (accessToken: string, meta: SpreadsheetMetadata, preferredTab?: string) => {
      const candidate =
        preferredTab ||
        meta.sheets.find((s) => s.title.toLowerCase() === 'app payments')?.title ||
        meta.sheets.find((s) => s.title.toLowerCase().includes('app payment'))?.title ||
        '';
      if (!candidate) {
        setAppPaymentsTab('');
        setExistingPaymentKeys(new Set());
        return;
      }
      setAppPaymentsTab(candidate);
      updateSheetSyncConfig({ appPaymentsTab: candidate });
      try {
        const grid = await getSheetValues(accessToken, meta.spreadsheetId, candidate, 'A:H');
        setAppPaymentsHasHeader(grid.length > 0 && (grid[0]?.[0] || '').trim() !== '');
        const parsed = inspectSheetGrid(grid, { tabName: candidate });
        if (parsed.kind === 'app_payments') {
          setExistingPaymentKeys(parsed.existingKeys);
        } else {
          setExistingPaymentKeys(new Set());
        }
      } catch {
        setExistingPaymentKeys(new Set());
      }
    },
    [updateSheetSyncConfig]
  );

  const openDriveFile = useCallback(
    async (file: DriveSpreadsheetFile) => {
      if (!token) return;
      setLoadingSheet(true);
      setSheetError(null);
      setStatusBanner(null);

      try {
        if (file.mimeType === 'text/csv') {
          const text = await downloadDriveCsv(token, file.id);
          const grid = parseCsvText(text);
          const parsed = inspectSheetGrid(grid, {
            fileName: file.name,
            residents: state.residents,
          });
          setActiveMeta(null);
          setInspected(parsed);
          setSourceLabel(file.name);
          setLoadingSheet(false);
          return;
        }

        const meta = await getSpreadsheetMetadata(token, file.id);
        setActiveMeta(meta);
        const driveObj = drives.find((d) => d.id === selectedDriveId);
        updateSheetSyncConfig({
          driveId: selectedDriveId,
          driveName: driveObj?.name || (selectedDriveId === 'MY_DRIVE' ? 'My Drive' : 'Shared Drives'),
          spreadsheetId: meta.spreadsheetId,
          spreadsheetName: meta.title,
        });

        await loadAppPaymentsKeys(token, meta);

        // Pick best default monthly/ledger tab (skip Instructions/Dashboard if monthly tab exists)
        const monthTab =
          meta.sheets.find((s) => s.title === state.sheetSync?.ledgerTab) ||
          meta.sheets.find((s) =>
            /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{4})/i.test(s.title)
          ) ||
          meta.sheets[0];

        if (monthTab) {
          await inspectTab(token, meta, monthTab.title);
        }
      } catch (err) {
        if (!handleAuthExpired(err)) {
          setSheetError(err instanceof Error ? err.message : 'Could not open spreadsheet.');
        }
      } finally {
        setLoadingSheet(false);
      }
    },
    [
      token,
      drives,
      selectedDriveId,
      state.residents,
      state.sheetSync?.ledgerTab,
      updateSheetSyncConfig,
      loadAppPaymentsKeys,
      inspectTab,
      handleAuthExpired,
    ]
  );

  // Auto-open saved spreadsheet once signed in
  useEffect(() => {
    if (token && !needsAuth && state.sheetSync?.spreadsheetId && !activeMeta && !inspected) {
      const savedId = state.sheetSync.spreadsheetId;
      void (async () => {
        try {
          const meta = await getSpreadsheetMetadata(token, savedId);
          setActiveMeta(meta);
          await loadAppPaymentsKeys(token, meta, state.sheetSync?.appPaymentsTab);
          const tab =
            meta.sheets.find((s) => s.title === state.sheetSync?.ledgerTab)?.title ||
            meta.sheets[0]?.title;
          if (tab) await inspectTab(token, meta, tab);
        } catch {
          // Ignore stale saved spreadsheet; user can pick from browser
        }
      })();
    }
  }, [token, needsAuth]); // eslint-disable-line react-hooks/exhaustive-deps

  const pendingPayments = useMemo(
    () =>
      buildPendingAppPayments(
        state.invoices,
        existingPaymentKeys,
        state.sheetSync?.syncedPaymentKeys ?? []
      ),
    [state.invoices, existingPaymentKeys, state.sheetSync?.syncedPaymentKeys]
  );

  // Compare app's local ledger edits against currently loaded monthly Google Sheet tab
  const pendingCellWriteOps = useMemo<CellWriteOp[]>(() => {
    if (!activeMeta || !inspected || inspected.kind !== 'ledger') return [];
    const appMonth = state.ledgerMonths.find((m) => m.month === inspected.month);
    if (!appMonth) return [];

    const ops: CellWriteOp[] = [];
    for (const sheetRow of inspected.rows) {
      if (sheetRow.label === 'Open') continue;
      const appRow = appMonth.rows.find(
        (r) =>
          r.house === sheetRow.house &&
          r.label.trim().toLowerCase() === sheetRow.label.trim().toLowerCase()
      );
      if (!appRow) continue;
      for (const fri of inspected.fridays) {
        const colLetter = inspected.fridayColumnLetters[fri];
        if (!colLetter) continue;
        const oldVal = (sheetRow.cells[fri] ?? '').trim();
        const newVal = (appRow.cells[fri] ?? '').trim();
        if (oldVal !== newVal) {
          ops.push({
            rowLabel: sheetRow.label,
            house: sheetRow.house,
            fridayIso: fri,
            range: `${quoteSheetTitle(selectedTab)}!${colLetter}${sheetRow.sheetRowIndex}`,
            oldVal,
            newVal,
          });
        }
      }
    }
    return ops;
  }, [activeMeta, inspected, state.ledgerMonths, selectedTab]);

  if (!access || access.kind !== 'admin') {
    return <Banner tone="error">Only staff can open Google Drive & Sheets sync.</Banner>;
  }

  const coord = isCoordinator(access);

  async function executeConfirmedWrite() {
    if (!confirmAction || !token) return;
    setIsWriting(true);
    setStatusBanner(null);

    try {
      if (confirmAction.kind === 'append_payments') {
        // Re-check live keys in the sheet right before appending to prevent race-condition duplicates
        const liveGrid = await getSheetValues(
          token,
          confirmAction.spreadsheetId,
          confirmAction.tabTitle,
          'A:H'
        ).catch(() => [] as string[][]);
        const liveHasHeader =
          liveGrid.length > 0 ? (liveGrid[0]?.[0] || '').trim() !== '' : confirmAction.hasHeader;
        const liveParsed = inspectSheetGrid(liveGrid, { tabName: confirmAction.tabTitle });
        const liveKeys =
          liveParsed.kind === 'app_payments' ? liveParsed.existingKeys : new Set<string>();

        const alreadyPresent = confirmAction.rows.filter((r) => liveKeys.has(r.key));
        const toUpload = confirmAction.rows.filter((r) => !liveKeys.has(r.key));

        if (alreadyPresent.length > 0) {
          const dupKeys = alreadyPresent.map((r) => r.key);
          markPaymentsSyncedToSheet(dupKeys);
          setExistingPaymentKeys((prev) => new Set([...prev, ...dupKeys]));
        }

        if (toUpload.length === 0) {
          setStatusBanner({
            tone: 'ok',
            text: `All ${confirmAction.rows.length} payment(s) were already in "${confirmAction.tabTitle}", so no duplicates were added.`,
          });
          setConfirmAction(null);
          return;
        }

        const rowsToAppend: (string | number)[][] = [];
        if (!liveHasHeader) {
          rowsToAppend.push([
            'Date',
            'Resident',
            'House',
            'Amount',
            'Method',
            'Received by',
            'Invoice',
            'Key',
          ]);
        }
        for (const p of toUpload) {
          rowsToAppend.push([
            p.date,
            p.residentName,
            p.houseLabel,
            Number(p.amountDollars),
            p.method,
            p.receivedBy,
            p.invoiceNumber,
            p.key,
          ]);
        }
        await appendSheetRows(
          token,
          confirmAction.spreadsheetId,
          confirmAction.tabTitle,
          rowsToAppend
        );
        const addedKeys = toUpload.map((r) => r.key);
        markPaymentsSyncedToSheet(addedKeys);
        setExistingPaymentKeys((prev) => new Set([...prev, ...addedKeys]));
        setStatusBanner({
          tone: 'ok',
          text: `Appended ${toUpload.length} payment row(s) to "${confirmAction.tabTitle}" in ${confirmAction.spreadsheetName}${
            alreadyPresent.length > 0
              ? ` (skipped ${alreadyPresent.length} already in sheet)`
              : ''
          }.`,
        });
      } else if (confirmAction.kind === 'update_ledger_cells') {
        await updateSheetCellsBatch(
          token,
          confirmAction.spreadsheetId,
          confirmAction.ops.map((op) => ({
            range: op.range,
            values: [[op.newVal]],
          }))
        );
        updateSheetSyncConfig({ lastSyncedAt: new Date().toISOString() });
        setStatusBanner({
          tone: 'ok',
          text: `Updated ${confirmAction.ops.length} Friday cell(s) in "${confirmAction.tabTitle}".`,
        });
        if (activeMeta) {
          await inspectTab(token, activeMeta, confirmAction.tabTitle);
        }
      }
      setConfirmAction(null);
    } catch (err) {
      if (!handleAuthExpired(err)) {
        setStatusBanner({
          tone: 'error',
          text: err instanceof Error ? err.message : 'Could not write to Google Sheets.',
        });
      }
      setConfirmAction(null);
    } finally {
      setIsWriting(false);
    }
  }

  function handleCsvFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const grid = parseCsvText(text);
      const parsed = inspectSheetGrid(grid, {
        fileName: file.name,
        residents: state.residents,
      });
      setActiveMeta(null);
      setInspected(parsed);
      setSourceLabel(file.name);
      setStatusBanner({
        tone: 'ok',
        text: `Loaded "${file.name}". Review the preview below and click Import when ready.`,
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  async function handleLoadAttached2026Csv() {
    try {
      const res = await fetch('/assets/aistudio/Payment_Tracking_2026_79fed699');
      if (!res.ok) throw new Error('Could not read uploaded Payment Tracking 2026 file.');
      const text = await res.text();
      const grid = parseCsvText(text);
      const parsed = inspectSheetGrid(grid, {
        fileName: 'Payment Tracking 2026.csv',
        residents: state.residents,
      });
      setActiveMeta(null);
      setInspected(parsed);
      setSourceLabel('Payment Tracking 2026 (uploaded CSV)');
      setStatusBanner({
        tone: 'ok',
        text: 'Loaded your uploaded Payment Tracking 2026 spreadsheet. Review below and click Import.',
      });
    } catch (err) {
      setStatusBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Could not load uploaded CSV.',
      });
    }
  }

  function handleImportInspected() {
    if (!inspected) return;
    if (inspected.kind === 'ledger') {
      const res = importLedgerFromSheet({
        month: inspected.month,
        fridays: inspected.fridays,
        rows: inspected.rows,
        createMissingResidents: createMissingRes,
        sourceLabel: sourceLabel || 'Google Sheet',
      });
      setStatusBanner({
        tone: 'ok',
        text: `Imported ${res.importedRows} ledger line(s) into ${formatMonth(inspected.month)}${
          res.createdResidents > 0 ? ` and added ${res.createdResidents} active resident(s)` : ''
        }.`,
      });
    } else if (inspected.kind === 'residents') {
      const res = importResidentsFromSheet(inspected.entries, sourceLabel || 'Google Sheet');
      setStatusBanner({
        tone: 'ok',
        text: `Imported ${res.addedActive} active resident(s) and ${res.addedFormer} former resident(s).`,
      });
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Google Workspace"
        title="Shared Drive & Sheets"
        lede="Connect your Shared Drive to import Payment Tracking tabs into the Rent Ledger and log recorded payments to App payments."
        action={
          <Link href="/ledger" className={buttonClass('quiet')}>
            Open Rent ledger
          </Link>
        }
      />

      {statusBanner ? <Banner tone={statusBanner.tone}>{statusBanner.text}</Banner> : null}

      {/* Google Workspace Auth Gate / Connection Card */}
      {isCheckingAuth ? (
        <Card className="space-y-3">
          <div className="h-5 w-48 animate-pulse rounded bg-line" />
          <div className="h-4 w-72 animate-pulse rounded bg-line" />
          <div className="h-11 w-44 animate-pulse rounded-md bg-line" />
        </Card>
      ) : needsAuth || !token ? (
        <Card className="space-y-4">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-ink">
              <HardDrive className="size-6" />
            </span>
            <div>
              <h2 className="text-xl">Connect your Google Shared Drive</h2>
              <p className="mt-1 text-sm text-muted">
                Sign in with Google to browse your existing Shared Drive, read your Payment Tracking
                2026 or 2027 spreadsheets directly into the Rent Ledger and Residents list, and—with
                your confirmation—append invoice payments to the{' '}
                <span className="font-semibold text-ink">App payments</span> tab.
              </p>
            </div>
          </div>

          {authNotice ? <Banner tone="warn">{authNotice}</Banner> : null}

          <div className="flex flex-wrap items-center gap-3">
            <GoogleSignInButton onClick={handleGoogleConnect} disabled={isLoggingIn} />
            <span className="text-xs text-muted">
              Uses Google Drive &amp; Google Sheets with your permission.
            </span>
          </div>
        </Card>
      ) : (
        <div className="space-y-5">
          {/* Connected header */}
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {googleUser?.photoURL ? (
                <img
                  src={googleUser.photoURL}
                  alt=""
                  className="size-10 rounded-full border border-line object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="grid size-10 place-items-center rounded-full bg-ok-soft text-ok-ink">
                  <CheckCircle2 className="size-5" />
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate font-semibold">
                  {googleUser?.displayName || googleUser?.email || 'Connected to Google'}
                </p>
                <p className="truncate text-xs text-muted">
                  {googleUser?.email}
                  {state.sheetSync?.lastSyncedAt
                    ? ` · Last synced ${formatTimestamp(state.sheetSync.lastSyncedAt)}`
                    : ''}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                tone="quiet"
                size="sm"
                onClick={() => void loadDrivesAndFiles(token, selectedDriveId, fileQuery)}
                disabled={loadingFiles}
              >
                <RefreshCw className={cn('size-4', loadingFiles && 'animate-spin')} />
                Refresh Drive
              </Button>
              <Button tone="quiet" size="sm" onClick={handleGoogleDisconnect}>
                Disconnect Google
              </Button>
            </div>
          </Card>

          {/* Shared Drive Browser */}
          <Card className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-xl">1. Pick a spreadsheet from your Shared Drive</h2>
                <p className="text-sm text-muted">
                  Includes Shared Drives and My Drive spreadsheets.
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Drive location">
                <select
                  className={inputClass}
                  value={selectedDriveId}
                  disabled={loadingDrives}
                  onChange={(e) => {
                    const nextDrive = e.target.value;
                    setSelectedDriveId(nextDrive);
                    void refreshFilesOnly(token, nextDrive, fileQuery);
                  }}
                >
                  <option value="ALL">All Shared Drives &amp; My Drive</option>
                  {drives.map((d) => (
                    <option key={d.id} value={d.id}>
                      Shared Drive: {d.name}
                    </option>
                  ))}
                  <option value="MY_DRIVE">My Drive only</option>
                </select>
              </Field>

              <Field label="Filter by file name">
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void refreshFilesOnly(token, selectedDriveId, fileQuery);
                  }}
                >
                  <input
                    className={inputClass}
                    placeholder="Payment Tracking..."
                    value={fileQuery}
                    onChange={(e) => setFileQuery(e.target.value)}
                  />
                  <Button type="submit" tone="quiet" aria-label="Search Drive">
                    <Search className="size-4" />
                  </Button>
                </form>
              </Field>
            </div>

            {driveError ? (
              <Banner tone="error">
                {driveError}{' '}
                <button
                  type="button"
                  className="ml-2 underline cursor-pointer"
                  onClick={() => void loadDrivesAndFiles(token, selectedDriveId, fileQuery)}
                >
                  Retry
                </button>
              </Banner>
            ) : null}

            {loadingFiles ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-14 animate-pulse rounded-md bg-page" />
                ))}
              </div>
            ) : files.length === 0 ? (
              <EmptyState icon={FolderOpen} title="No spreadsheets found here.">
                Try switching the Drive location above or clearing the search filter.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-line rounded-md border border-line">
                {files.slice(0, 15).map((f) => {
                  const isActive = activeMeta?.spreadsheetId === f.id;
                  return (
                    <li
                      key={f.id}
                      className={cn(
                        'flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm',
                        isActive && 'bg-accent-soft/50'
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <FileSpreadsheet
                          className={cn(
                            'size-5 shrink-0',
                            f.mimeType === 'text/csv' ? 'text-muted' : 'text-ok-deep'
                          )}
                        />
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{f.name}</p>
                          <p className="text-xs text-muted">
                            {f.mimeType === 'text/csv' ? 'CSV file' : 'Google Sheet'}
                            {f.modifiedTime ? ` · updated ${formatTimestamp(f.modifiedTime)}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {f.webViewLink ? (
                          <a
                            href={f.webViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={buttonClass('quiet', 'sm', 'min-h-9 px-2.5 text-xs')}
                          >
                            <ExternalLink className="size-3.5" />
                            Open
                          </a>
                        ) : null}
                        <Button
                          size="sm"
                          tone={isActive ? 'primary' : 'quiet'}
                          className="min-h-9 px-3 text-xs"
                          onClick={() => void openDriveFile(f)}
                        >
                          {isActive ? 'Loaded' : 'Select'}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {/* Active Google Spreadsheet Controls & Two-Way Sync */}
          {activeMeta ? (
            <div className="grid gap-5 lg:grid-cols-2">
              {/* Tab selector & import */}
              <Card className="space-y-4">
                <div>
                  <p className="text-xs font-bold tracking-wide text-accent-ink uppercase">
                    Selected spreadsheet
                  </p>
                  <h2 className="text-xl">{activeMeta.title}</h2>
                </div>

                <Field label="2. Choose sheet tab to inspect & import">
                  <select
                    className={inputClass}
                    value={selectedTab}
                    disabled={loadingSheet}
                    onChange={(e) => void inspectTab(token, activeMeta, e.target.value)}
                  >
                    {activeMeta.sheets.map((s) => (
                      <option key={s.sheetId} value={s.title}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </Field>

                {sheetError ? <Banner tone="error">{sheetError}</Banner> : null}

                {pendingCellWriteOps.length > 0 && coord ? (
                  <div className="rounded-md border border-warn/40 bg-warn-soft/60 p-3 text-sm space-y-2">
                    <p className="font-semibold text-warn-ink">
                      {pendingCellWriteOps.length} cell edit(s) in the app’s{' '}
                      {formatMonth(
                        inspected?.kind === 'ledger' ? inspected.month : ''
                      )}{' '}
                      ledger differ from this sheet tab.
                    </p>
                    <Button
                      size="sm"
                      onClick={() =>
                        setConfirmAction({
                          kind: 'update_ledger_cells',
                          spreadsheetId: activeMeta.spreadsheetId,
                          spreadsheetName: activeMeta.title,
                          tabTitle: selectedTab,
                          ops: pendingCellWriteOps,
                        })
                      }
                    >
                      <Send className="size-3.5" />
                      Write {pendingCellWriteOps.length} edit(s) back to Google Sheet
                    </Button>
                  </div>
                ) : null}
              </Card>

              {/* App payments tab push */}
              <Card className="space-y-4">
                <div>
                  <p className="text-xs font-bold tracking-wide text-accent-ink uppercase">
                    App payments integration
                  </p>
                  <h2 className="text-xl">Push invoice payments to Sheet</h2>
                  <p className="mt-1 text-sm text-muted">
                    Appends recorded invoice payments to your{' '}
                    <span className="font-semibold text-ink">App payments</span> tab using the{' '}
                    <span className="font-mono text-xs">Key</span> column so duplicates are never
                    added.
                  </p>
                </div>

                <Field label="Target tab name">
                  <select
                    className={inputClass}
                    value={appPaymentsTab}
                    onChange={(e) => void loadAppPaymentsKeys(token, activeMeta, e.target.value)}
                  >
                    <option value="">No App payments tab selected</option>
                    {activeMeta.sheets.map((s) => (
                      <option key={s.sheetId} value={s.title}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </Field>

                {appPaymentsTab ? (
                  pendingPayments.length === 0 ? (
                    <Banner tone="ok">
                      All recorded invoice payments are already synced to "{appPaymentsTab}".
                    </Banner>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-sm font-semibold">
                        {pendingPayments.length} new payment(s) ready to append:
                      </p>
                      <ul className="max-h-36 divide-y divide-line overflow-y-auto rounded-md border border-line text-xs">
                        {pendingPayments.map((p) => (
                          <li key={p.key} className="flex items-center justify-between gap-2 px-3 py-1.5">
                            <span className="truncate">
                              {p.date} · <span className="font-semibold">{p.residentName}</span> ({p.invoiceNumber})
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums">
                              ${p.amountDollars} · {p.method}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <Button
                        onClick={() =>
                          setConfirmAction({
                            kind: 'append_payments',
                            spreadsheetId: activeMeta.spreadsheetId,
                            spreadsheetName: activeMeta.title,
                            tabTitle: appPaymentsTab,
                            rows: pendingPayments,
                            hasHeader: appPaymentsHasHeader,
                          })
                        }
                      >
                        <Send className="size-4" />
                        Push {pendingPayments.length} payment(s) to {appPaymentsTab}
                      </Button>
                    </div>
                  )
                ) : (
                  <p className="text-xs text-muted">
                    Pick your "App payments" tab above (from the 2027 Payment Tracking template) to
                    append invoice payments.
                  </p>
                )}

                <details className="rounded-md border border-line bg-page p-3 text-xs">
                  <summary className="cursor-pointer font-semibold text-ink">
                    Google Sheets duplicate-guard Apps Script
                  </summary>
                  <div className="mt-2.5 space-y-2 text-muted">
                    <p>
                      Paste this script into <span className="font-semibold text-ink">Extensions → Apps Script</span>{' '}
                      in your Google Sheet, save, reload the sheet, and click{' '}
                      <span className="font-semibold text-ink">Novak House → Enable auto duplicate guard</span>.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        tone="quiet"
                        onClick={() => {
                          void navigator.clipboard.writeText(APP_PAYMENTS_DEDUPE_APPS_SCRIPT);
                          setCopiedScript(true);
                          window.setTimeout(() => setCopiedScript(false), 2500);
                        }}
                      >
                        {copiedScript ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                        {copiedScript ? 'Copied script' : 'Copy Apps Script'}
                      </Button>
                    </div>
                  </div>
                </details>
              </Card>
            </div>
          ) : null}
        </div>
      )}

      {/* CSV Upload & Attached Payment Tracking 2026 Quick Import */}
      <Card className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl">Or import a CSV export directly</h2>
            <p className="text-sm text-muted">
              Upload a CSV export from Google Sheets, or load the Payment Tracking 2026 CSV you
              shared in this session.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className={buttonClass('quiet', 'sm')}>
              <Upload className="size-4" />
              Upload .csv file
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={handleCsvFileUpload} />
            </label>
            <Button tone="quiet" size="sm" onClick={() => void handleLoadAttached2026Csv()}>
              <FileSpreadsheet className="size-4" />
              Load attached 2026 CSV
            </Button>
          </div>
        </div>
      </Card>

      {/* Live Preview of Inspected Tab / CSV */}
      {loadingSheet ? (
        <Card className="space-y-3">
          <div className="h-5 w-56 animate-pulse rounded bg-line" />
          <div className="h-32 w-full animate-pulse rounded bg-page" />
        </Card>
      ) : inspected ? (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold tracking-wide text-accent-ink uppercase">
                Sheet preview
              </p>
              <h2 className="text-xl">{sourceLabel || 'Spreadsheet data'}</h2>
            </div>
            {inspected.kind === 'ledger' || inspected.kind === 'residents' ? (
              <Button onClick={handleImportInspected}>
                Import into Novak House Manager
              </Button>
            ) : null}
          </div>

          {inspected.kind === 'ledger' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-page p-3 text-sm">
                <div>
                  <p className="font-semibold">
                    Monthly ledger detected: {formatMonth(inspected.month)}
                  </p>
                  <p className="text-xs text-muted">
                    {inspected.fridays.length} Friday columns (
                    {inspected.fridays.map(formatShortDate).join(', ')}) ·{' '}
                    {inspected.rows.filter((r) => r.label !== 'Open').length} resident rows ·{' '}
                    {inspected.rows.filter((r) => r.label === 'Open').length} open beds
                  </p>
                </div>
                <CheckboxRow
                  label="Add missing residents to Residents list"
                  checked={createMissingRes}
                  onChange={setCreateMissingRes}
                />
              </div>

              <div className="max-h-96 overflow-auto rounded-md border border-line">
                <table className="w-full min-w-[640px] text-xs">
                  <thead className="sticky top-0 bg-page text-left text-muted uppercase">
                    <tr className="border-b border-line">
                      <th className="px-3 py-2">House</th>
                      <th className="px-3 py-2">Resident</th>
                      <th className="px-2 py-2 text-right">Rate</th>
                      {inspected.fridays.map((fri) => (
                        <th key={fri} className="px-2 py-2 text-center">
                          {formatShortDate(fri)}
                        </th>
                      ))}
                      <th className="px-3 py-2 text-right">Sheet Bal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {inspected.rows.map((r, i) => {
                      const hInfo = HOUSES.find((h) => h.id === r.house);
                      return (
                        <tr key={`${r.house}-${r.slot}-${i}`} className={r.label === 'Open' ? 'text-muted italic' : ''}>
                          <td className="px-3 py-1.5 whitespace-nowrap">
                            H{r.house} {hInfo ? `(${hInfo.street.split(' ')[0]})` : ''}
                          </td>
                          <td className="px-3 py-1.5 font-semibold">
                            {r.label}
                            {r.matchedResidentName ? (
                              <span className="ml-1.5 text-[10px] font-semibold text-ok-ink">
                                ✓ linked
                              </span>
                            ) : null}
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {formatMoney(r.weeklyRateCents)}
                          </td>
                          {inspected.fridays.map((fri) => (
                            <td key={fri} className="px-2 py-1.5 text-center tabular-nums">
                              {r.cells[fri] || '—'}
                            </td>
                          ))}
                          <td className="px-3 py-1.5 text-right font-semibold tabular-nums">
                            {r.typedBalanceCents === null ? '—' : formatMoney(r.typedBalanceCents)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => {
                    handleImportInspected();
                    navigate(`/ledger?month=${inspected.month}`);
                  }}
                >
                  Import &amp; open {formatMonth(inspected.month)} Rent ledger
                </Button>
              </div>
            </div>
          ) : inspected.kind === 'residents' ? (
            <div className="space-y-3">
              <p className="text-sm text-muted">
                Found {inspected.entries.length} entries (
                {inspected.entries.filter((e) => e.status === 'active').length} active,{' '}
                {inspected.entries.filter((e) => e.status === 'moved_out').length} moved out).
              </p>
              <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-md border border-line text-sm">
                {inspected.entries.slice(0, 50).map((e, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 truncate">
                      {e.clientNumber ? (
                        <span className="mr-2 font-mono text-xs font-semibold text-muted tabular-nums">
                          #{e.clientNumber}
                        </span>
                      ) : null}
                      <span className="font-semibold">{e.name}</span> · House {e.houseNumber}
                      {e.ban === 'yes' ? <span className="ml-2 text-xs font-semibold text-danger-ink">Ban</span> : null}
                    </span>
                    <span className="shrink-0 text-xs text-muted tabular-nums">
                      {e.status === 'active'
                        ? `${formatMoney(e.weeklyRentCents)}/wk`
                        : `Moved out${e.stillOwesCents ? ` · owes ${formatMoney(e.stillOwesCents)}` : ''}`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : inspected.kind === 'instructions' ? (
            <div className="space-y-2">
              <p className="font-semibold">{inspected.title}</p>
              <dl className="divide-y divide-line rounded-md border border-line text-sm">
                {inspected.rules.map((rule, idx) => (
                  <div key={idx} className="grid gap-2 px-3 py-2 sm:grid-cols-3">
                    <dt className="font-semibold">{rule.label}</dt>
                    <dd className="text-muted sm:col-span-2">{rule.description}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : inspected.kind === 'app_payments' ? (
            <div className="space-y-2">
              <p className="text-sm text-muted">
                {inspected.rows.length - 1} payment row(s) already recorded in this tab ({inspected.existingKeys.size} unique keys).
              </p>
              <div className="max-h-72 overflow-auto rounded-md border border-line">
                <table className="w-full text-xs">
                  <tbody>
                    {inspected.rows.slice(0, 40).map((r, ri) => (
                      <tr key={ri} className={ri === 0 ? 'bg-page font-semibold' : 'border-t border-line'}>
                        {r.map((c, ci) => (
                          <td key={ci} className="px-2.5 py-1.5 whitespace-nowrap">
                            {c}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="max-h-72 overflow-auto rounded-md border border-line">
              <table className="w-full text-xs">
                <tbody>
                  {inspected.rows.slice(0, 40).map((r, ri) => (
                    <tr key={ri} className={ri === 0 ? 'bg-page font-semibold' : 'border-t border-line'}>
                      {r.slice(0, 12).map((c, ci) => (
                        <td key={ci} className="px-2.5 py-1.5 whitespace-nowrap">
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {/* Mandatory Explicit Confirmation Dialog for Mutating / Appending Google Sheets */}
      {confirmAction ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 fade-in"
          onClick={() => !isWriting && setConfirmAction(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Google Sheets update"
            className="w-full max-w-lg rounded-xl bg-card p-5 shadow-md space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 size-5 shrink-0 text-warn-ink" />
                <div>
                  <h2 className="text-xl">
                    {confirmAction.kind === 'append_payments'
                      ? `Add ${confirmAction.rows.length} payment row(s) to Google Sheets?`
                      : `Update ${confirmAction.ops.length} cell(s) in Google Sheets?`}
                  </h2>
                  <p className="mt-1 text-xs text-muted">
                    {confirmAction.spreadsheetName} · Tab "{confirmAction.tabTitle}"
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Cancel"
                disabled={isWriting}
                onClick={() => setConfirmAction(null)}
                className="grid size-9 place-items-center rounded-md text-muted hover:bg-page cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            {confirmAction.kind === 'append_payments' ? (
              <div className="space-y-2 text-sm">
                <p>
                  This will append {confirmAction.rows.length} new row(s) at the bottom of{' '}
                  <span className="font-semibold">{confirmAction.tabTitle}</span>:
                </p>
                <ul className="max-h-48 divide-y divide-line overflow-y-auto rounded-md border border-line bg-page text-xs">
                  {confirmAction.rows.map((r) => (
                    <li key={r.key} className="flex items-center justify-between gap-2 px-3 py-2">
                      <span>
                        {r.date} · <span className="font-semibold">{r.residentName}</span> · {r.invoiceNumber}
                      </span>
                      <span className="font-semibold tabular-nums">
                        ${r.amountDollars} ({r.method})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="space-y-2 text-sm">
                <p>
                  This will overwrite {confirmAction.ops.length} Friday cell(s) on{' '}
                  <span className="font-semibold">{confirmAction.tabTitle}</span>:
                </p>
                <ul className="max-h-48 divide-y divide-line overflow-y-auto rounded-md border border-line bg-page text-xs">
                  {confirmAction.ops.map((op, i) => (
                    <li key={i} className="flex items-center justify-between gap-2 px-3 py-2">
                      <span>
                        <span className="font-semibold">{op.rowLabel}</span> ({formatShortDate(op.fridayIso)})
                      </span>
                      <span className="tabular-nums">
                        {op.oldVal || 'empty'} → <span className="font-semibold">{op.newVal || 'empty'}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button tone="quiet" disabled={isWriting} onClick={() => setConfirmAction(null)}>
                Cancel
              </Button>
              <Button disabled={isWriting} onClick={() => void executeConfirmedWrite()}>
                {isWriting ? 'Updating sheet…' : 'Confirm & update sheet'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
