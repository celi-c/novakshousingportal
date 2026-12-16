import React, { useMemo, useRef, useState } from 'react';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  HouseSelect,
  PageHeader,
  inputClass,
} from '../components/ui';
import { parseBackupJson, type BackupImportSummary } from '../lib/backup';
import { HOUSES } from '../lib/constants';
import { cn, formatTimestamp, isCoordinator } from '../lib/format';
import { useStore } from '../lib/store';
import type { AccountRole, AppState, StaffSignupMode, StaffTitle } from '../lib/types';

function maskHouseKey(key: string): string {
  if (!key) return '••••-••••-••••-••••';
  if (key.length <= 4) return '••••';
  return `${'•'.repeat(Math.max(4, key.length - 4))}${key.slice(-4)}`;
}

export function AccountsPage() {
  const {
    state,
    access,
    cloudSync,
    accountPolicy,
    createStaffAccount,
    updateAccountPolicy,
    updateHouseKey,
    rotateHouseKey,
    updateAccount,
    generateResetLink,
    importBackupData,
    restoreBundledBackup,
    exportBackupJson,
    resetDemoData,
  } = useStore();

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('any');
  const [houseFilter, setHouseFilter] = useState('any');
  const [resetMsg, setResetMsg] = useState<string | null>(null);

  // House key state
  const [keyRevealed, setKeyRevealed] = useState(false);
  const [keyEditing, setKeyEditing] = useState(false);
  const [keyDraft, setKeyDraft] = useState(accountPolicy.houseKey);
  const [keyMsg, setKeyMsg] = useState<string | null>(null);
  const [keyErr, setKeyErr] = useState<string | null>(null);

  // Policy draft inputs
  const [maxDraft, setMaxDraft] = useState(String(accountPolicy.maxAccounts));
  const [policySaved, setPolicySaved] = useState(false);

  // New staff account form
  const [showNewStaff, setShowNewStaff] = useState(false);
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState<StaffTitle>('House manager');
  const [staffHouse, setStaffHouse] = useState<number>(4);
  const [staffOwnHouse, setStaffOwnHouse] = useState<number | ''>('');
  const [staffFormError, setStaffFormError] = useState<string | null>(null);
  const [staffFormOk, setStaffFormOk] = useState<string | null>(null);

  // Backup import/export state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupPreview, setBackupPreview] = useState<{
    fileName: string;
    state: AppState;
    summary: BackupImportSummary;
  } | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupOk, setBackupOk] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  const uncoveredHouses = useMemo(() => {
    const active = state.accounts.filter((a) => a.status === 'active');
    const covered = new Set<number>();
    for (const a of active) {
      if (a.role === 'House manager' && a.houseNumber) covered.add(a.houseNumber);
      if (a.role === 'Housing coordinator' && a.ownHouse) covered.add(a.ownHouse);
    }
    const resMap = new Map(
      state.residents.filter((r) => r.status === 'active').map((r) => [r.id, r.houseNumber])
    );
    const missing = new Set<number>();
    for (const a of active) {
      if (a.role === 'Resident' && a.residentId) {
        const h = resMap.get(a.residentId);
        if (h && !covered.has(h)) missing.add(h);
      }
    }
    return Array.from(missing).sort((a, b) => a - b);
  }, [state.accounts, state.residents]);

  if (!access || !isCoordinator(access)) {
    return <Banner tone="error">Only the housing coordinator can open Accounts.</Banner>;
  }

  const totalAccounts = state.accounts.length;
  const activeCount = state.accounts.filter((a) => a.status === 'active').length;
  const remainingSlots = Math.max(0, accountPolicy.maxAccounts - totalAccounts);
  const usagePct = Math.min(
    100,
    Math.round((totalAccounts / Math.max(1, accountPolicy.maxAccounts)) * 100)
  );

  function handleSaveKey(e: React.FormEvent) {
    e.preventDefault();
    setKeyErr(null);
    setKeyMsg(null);
    const res = updateHouseKey(keyDraft);
    if (!res.ok) {
      setKeyErr(res.error);
      return;
    }
    setKeyEditing(false);
    setKeyMsg('House Key updated and synced.');
  }

  function handleRotateKey() {
    setKeyErr(null);
    const next = rotateHouseKey();
    setKeyDraft(next);
    setKeyRevealed(true);
    setKeyEditing(false);
    setKeyMsg('Generated a new House Key. Share the new key only with staff.');
  }

  function handleSavePolicy(e: React.FormEvent) {
    e.preventDefault();
    updateAccountPolicy({
      maxAccounts: Number(maxDraft) || 100,
    });
    setPolicySaved(true);
    window.setTimeout(() => setPolicySaved(false), 2500);
  }

  function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    setStaffFormError(null);
    setStaffFormOk(null);
    const res = createStaffAccount({
      name: staffName,
      email: staffEmail,
      password: staffPassword,
      role: staffRole,
      houseNumber: staffRole === 'House manager' ? staffHouse : null,
      ownHouse:
        staffRole === 'Housing coordinator' && staffOwnHouse !== ''
          ? Number(staffOwnHouse)
          : null,
    });
    if (!res.ok) {
      setStaffFormError(res.error);
      return;
    }
    setStaffFormOk(
      `Added staff account for ${staffName.trim()} (${staffEmail.trim().toLowerCase()}).`
    );
    setStaffName('');
    setStaffEmail('');
    setStaffPassword('');
    setShowNewStaff(false);
  }

  function handleDownloadBackup() {
    const json = exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `novak-house-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupOk('Backup JSON downloaded.');
  }

  function handleBackupFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setBackupError(null);
    setBackupOk(null);
    setBackupPreview(null);
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseBackupJson(text);
      if (!parsed.ok) {
        setBackupError(parsed.error);
        return;
      }
      setBackupPreview({ fileName: file.name, state: parsed.state, summary: parsed.summary });
    };
    reader.onerror = () => setBackupError('Could not read the selected file.');
    reader.readAsText(file);
  }

  async function handleConfirmBackupImport() {
    if (!backupPreview) return;
    setBackupBusy(true);
    setBackupError(null);
    try {
      await importBackupData(backupPreview.state, backupPreview.fileName);
      setBackupOk(
        `Imported ${backupPreview.summary.residents} residents, ${backupPreview.summary.invoices} invoices, and ${backupPreview.summary.ledgerRows} ledger rows from ${backupPreview.fileName}.`
      );
      setBackupPreview(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Failed to import backup.');
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleRestoreBundled() {
    setBackupBusy(true);
    setBackupError(null);
    setBackupOk(null);
    try {
      const ok = await restoreBundledBackup();
      if (ok) {
        setBackupOk('Loaded the Dec 14 Novak House backup.');
      } else {
        setBackupError('Could not load the bundled Novak House backup file.');
      }
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Failed to load backup.');
    } finally {
      setBackupBusy(false);
    }
  }

  const q = search.trim().toLowerCase();
  const filtered = state.accounts.filter((a) => {
    if (q && !a.name.toLowerCase().includes(q) && !a.email.toLowerCase().includes(q)) return false;
    if (roleFilter !== 'any' && a.role !== roleFilter) return false;
    if (houseFilter !== 'any') {
      const h = Number(houseFilter);
      if (a.houseNumber !== h && a.ownHouse !== h) return false;
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Housing coordinator"
        title="Accounts & House Key"
        lede="Hold the House Key for staff sign-ups, manage resident portal logins, and keep backups synced across devices."
        action={
          <Button
            tone={showNewStaff ? 'quiet' : 'primary'}
            onClick={() => {
              setShowNewStaff((v) => !v);
              setStaffFormError(null);
            }}
          >
            {showNewStaff ? 'Close staff form' : '+ Add staff email'}
          </Button>
        }
      />

      {resetMsg ? <Banner tone="ok">{resetMsg}</Banner> : null}
      {staffFormOk ? <Banner tone="ok">{staffFormOk}</Banner> : null}

      {/* Coordinator House Key Card */}
      <Card className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg">Coordinator House Key</h2>
            <p className="mt-0.5 text-sm text-muted">
              Staff sign up with their own personal emails (Gmail, iCloud, etc.) by entering this House Key. Residents never use this key—they use their personal email and resident code.
            </p>
          </div>
          <div className="rounded-lg border border-line bg-page px-3 py-2 font-mono text-sm font-semibold tracking-wider text-ink tabular-nums">
            {keyRevealed ? accountPolicy.houseKey : maskHouseKey(accountPolicy.houseKey)}
          </div>
        </div>

        {keyMsg ? <Banner tone="ok">{keyMsg}</Banner> : null}
        {keyErr ? <Banner tone="error">{keyErr}</Banner> : null}

        {keyEditing ? (
          <form onSubmit={handleSaveKey} className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
            <div className="min-w-56 flex-1">
              <Field label="Custom House Key" hint="4 to 64 characters">
                <input
                  className={inputClass}
                  value={keyDraft}
                  onChange={(e) => setKeyDraft(e.target.value)}
                  placeholder="9623-QY4D-36EK-U5CU"
                  required
                />
              </Field>
            </div>
            <Button type="submit" size="sm">
              Save House Key
            </Button>
            <Button
              type="button"
              tone="quiet"
              size="sm"
              onClick={() => {
                setKeyEditing(false);
                setKeyErr(null);
              }}
            >
              Cancel
            </Button>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              tone="quiet"
              size="sm"
              onClick={() => {
                setKeyRevealed((v) => !v);
                setKeyMsg(null);
              }}
            >
              {keyRevealed ? 'Hide key' : 'Reveal key'}
            </Button>
            <Button
              type="button"
              tone="quiet"
              size="sm"
              onClick={() => {
                navigator.clipboard?.writeText(accountPolicy.houseKey).catch(() => {});
                setKeyMsg('House Key copied to clipboard.');
              }}
            >
              Copy key
            </Button>
            <Button
              type="button"
              tone="quiet"
              size="sm"
              onClick={() => {
                setKeyDraft(accountPolicy.houseKey);
                setKeyEditing(true);
                setKeyMsg(null);
                setKeyErr(null);
              }}
            >
              Change key
            </Button>
            <Button type="button" tone="quiet" size="sm" onClick={handleRotateKey}>
              Rotate new key
            </Button>
          </div>
        )}
      </Card>

      {showNewStaff ? (
        <Card className="space-y-4">
          <div>
            <h2 className="font-display text-lg">Pre-register staff account</h2>
            <p className="mt-1 text-sm text-muted">
              Staff can use their own personal email or work email. When you add their email here, signing in with Google grants staff access automatically without asking for the House Key.
            </p>
          </div>
          <form onSubmit={handleCreateStaff} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Full name">
                <input
                  className={inputClass}
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="Jordan Rivera"
                  required
                />
              </Field>
              <Field label="Staff email (personal or work)">
                <input
                  className={inputClass}
                  type="email"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="staff@gmail.com"
                  required
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Role">
                <select
                  className={inputClass}
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as StaffTitle)}
                >
                  <option value="House manager">House manager</option>
                  <option value="Housing coordinator">Housing coordinator</option>
                </select>
              </Field>
              {staffRole === 'House manager' ? (
                <Field label="Assigned house">
                  <HouseSelect value={staffHouse} onChange={setStaffHouse} />
                </Field>
              ) : (
                <Field label="Also manages house">
                  <select
                    className={inputClass}
                    value={staffOwnHouse}
                    onChange={(e) =>
                      setStaffOwnHouse(e.target.value ? Number(e.target.value) : '')
                    }
                  >
                    <option value="">None (all houses)</option>
                    {HOUSES.map((h) => (
                      <option key={h.id} value={h.id}>
                        House {h.id}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Password (optional)" hint="Leave blank for Google Sign-In">
                <input
                  className={inputClass}
                  type="password"
                  value={staffPassword}
                  onChange={(e) => setStaffPassword(e.target.value)}
                  placeholder="Min 8 chars or leave blank"
                />
              </Field>
            </div>
            {staffFormError ? <Banner tone="error">{staffFormError}</Banner> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit">Add staff account</Button>
              <Button
                type="button"
                tone="quiet"
                onClick={() => {
                  setShowNewStaff(false);
                  setStaffFormError(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg">Sign-up &amp; access mode</h2>
            <p className="mt-0.5 text-sm text-muted">
              Control how new staff and residents register up to your {accountPolicy.maxAccounts}-account cap.
            </p>
          </div>
          <div className="text-right tabular-nums">
            <p className="text-sm font-semibold">
              {totalAccounts} / {accountPolicy.maxAccounts} accounts
            </p>
            <p className="text-xs text-muted">
              {activeCount} active · {remainingSlots} slots left
            </p>
          </div>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-page">
          <div
            className={cn(
              'h-full transition-all',
              usagePct >= 90 ? 'bg-danger' : 'bg-accent-deep'
            )}
            style={{ width: `${usagePct}%` }}
          />
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          {(
            [
              {
                id: 'house_key' as StaffSignupMode,
                title: 'Staff enter House Key',
                desc: 'Staff use their own personal emails + House Key. Residents use personal emails + resident codes.',
              },
              {
                id: 'coordinator_only' as StaffSignupMode,
                title: 'Coordinator adds staff only',
                desc: 'Only pre-registered staff emails can sign in. Residents still join with personal email + code.',
              },
              {
                id: 'open_up_to_limit' as StaffSignupMode,
                title: `Open up to ${accountPolicy.maxAccounts} accounts`,
                desc: `Anyone can register up to ${accountPolicy.maxAccounts} total accounts without needing the House Key.`,
              },
            ]
          ).map((opt) => {
            const selected = accountPolicy.staffSignupMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateAccountPolicy({ staffSignupMode: opt.id })}
                className={cn(
                  'rounded-lg border p-3 text-left transition-colors cursor-pointer',
                  selected
                    ? 'border-accent-deep bg-accent-soft/70'
                    : 'border-line bg-page hover:border-accent-deep/50'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">{opt.title}</span>
                  <span
                    className={cn(
                      'shrink-0 text-xs font-semibold',
                      selected ? 'text-accent-ink' : 'text-muted'
                    )}
                  >
                    {selected ? 'Active' : 'Select'}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-muted">{opt.desc}</p>
              </button>
            );
          })}
        </div>

        <form
          onSubmit={handleSavePolicy}
          className="flex flex-wrap items-end gap-3 border-t border-line pt-3"
        >
          <div className="w-40">
            <Field label="Account limit">
              <input
                className={inputClass}
                type="number"
                min={1}
                max={1000}
                value={maxDraft}
                onChange={(e) => setMaxDraft(e.target.value)}
              />
            </Field>
          </div>
          <div className="flex items-center gap-2">
            <Button type="submit" tone="quiet">
              Save limit
            </Button>
            {policySaved ? <span className="text-xs font-medium text-ok-ink">Saved</span> : null}
          </div>
        </form>
      </Card>

      {uncoveredHouses.length > 0 ? (
        <div role="status" className="rounded-md bg-warn-soft px-4 py-3 text-sm text-warn-ink">
          <p className="font-semibold">
            Visitor requests from {uncoveredHouses.map((h) => `House ${h}`).join(', ')} reach nobody right now.
          </p>
          <p className="mt-1">
            Residents there have accounts, but no house manager is set for{' '}
            {uncoveredHouses.length === 1 ? 'that house' : 'those houses'}. Add a house manager, or
            open a housing coordinator’s account below and set “Also manages house”.
          </p>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Search">
          <input
            className={inputClass}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name or email"
          />
        </Field>
        <Field label="Role">
          <select
            className={inputClass}
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
          >
            <option value="any">Any role</option>
            <option value="Housing coordinator">Housing coordinator</option>
            <option value="House manager">House manager</option>
            <option value="Resident">Resident</option>
          </select>
        </Field>
        <Field label="House">
          <select
            className={inputClass}
            value={houseFilter}
            onChange={(e) => setHouseFilter(e.target.value)}
          >
            <option value="any">Any house</option>
            {HOUSES.map((h) => (
              <option key={h.id} value={h.id}>
                House {h.id}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="space-y-3">
        {filtered.map((a) => (
          <Card
            key={a.id}
            house={a.houseNumber}
            className={cn('space-y-3 text-sm', a.status === 'disabled' && 'opacity-65')}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{a.name}</p>
                <p className="text-muted">{a.email}</p>
                <p className="text-xs text-muted">
                  {a.role}
                  {a.houseNumber
                    ? ` · House ${a.houseNumber}`
                    : a.role === 'Housing coordinator'
                      ? ' · All houses'
                      : ''}
                  {a.ownHouse ? ` · also manages House ${a.ownHouse}` : ''}
                  {!a.password ? ' · Google sign-in' : ''}
                  {a.lastSignInAt ? ` · last sign-in ${formatTimestamp(a.lastSignInAt)}` : ''}
                </p>
              </div>
              <span
                className={cn(
                  'text-xs font-semibold',
                  a.status === 'active' ? 'text-ok-ink' : 'text-muted'
                )}
              >
                {a.status === 'active' ? 'Active' : 'Disabled'}
              </span>
            </div>

            {a.resetRequestedAt ? (
              <p className="rounded bg-warn-soft px-2.5 py-1.5 text-xs font-medium text-warn-ink">
                Password reset requested {formatTimestamp(a.resetRequestedAt)}.
              </p>
            ) : null}

            <div className="grid gap-3 border-t border-line pt-3 sm:grid-cols-2">
              <Field label="Role">
                <select
                  className={inputClass}
                  value={a.role}
                  disabled={a.id === access.accountId}
                  onChange={(e) =>
                    updateAccount(a.id, {
                      role: e.target.value as AccountRole,
                      houseNumber:
                        e.target.value === 'House manager'
                          ? a.houseNumber ?? 4
                          : e.target.value === 'Housing coordinator'
                            ? null
                            : a.houseNumber,
                    })
                  }
                >
                  <option value="Housing coordinator">Housing coordinator</option>
                  <option value="House manager">House manager</option>
                  <option value="Resident">Resident</option>
                </select>
              </Field>
              {a.role === 'Housing coordinator' ? (
                <Field label="Also manages house">
                  <select
                    className={inputClass}
                    value={a.ownHouse ?? ''}
                    onChange={(e) =>
                      updateAccount(a.id, {
                        ownHouse: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                  >
                    <option value="">None</option>
                    {HOUSES.map((h) => (
                      <option key={h.id} value={h.id}>
                        House {h.id}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : a.role === 'House manager' ? (
                <Field label="House">
                  <select
                    className={inputClass}
                    value={a.houseNumber ?? 4}
                    onChange={(e) => updateAccount(a.id, { houseNumber: Number(e.target.value) })}
                  >
                    {HOUSES.map((h) => (
                      <option key={h.id} value={h.id}>
                        House {h.id}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                tone="quiet"
                size="sm"
                onClick={() => {
                  const link = generateResetLink(a.id);
                  navigator.clipboard?.writeText(link).catch(() => {});
                  setResetMsg(`Reset link copied for ${a.name}: ${link}`);
                }}
              >
                Copy reset link
              </Button>
              {a.id !== access.accountId ? (
                <Button
                  tone={a.status === 'active' ? 'danger' : 'quiet'}
                  size="sm"
                  onClick={() =>
                    updateAccount(a.id, { status: a.status === 'active' ? 'disabled' : 'active' })
                  }
                >
                  {a.status === 'active' ? 'Disable account' : 'Re-enable account'}
                </Button>
              ) : null}
            </div>
          </Card>
        ))}
      </div>

      {/* Backup & Cloud Sync Card */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg">Backup &amp; Cloud Firestore sync</h2>
            <p className="mt-0.5 text-sm text-muted">
              {cloudSync.active
                ? `Cloud Firestore sync is active${cloudSync.lastSyncedAt ? ` · last saved ${formatTimestamp(cloudSync.lastSyncedAt)}` : ''}.`
                : 'Sign in with Google to sync accounts, residents, invoices, and ledger changes across devices.'}
            </p>
          </div>
          <p className="text-xs text-muted tabular-nums">
            {state.residents.length} residents · {state.invoices.length} invoices ·{' '}
            {state.ledgerMonths.length} ledger months
          </p>
        </div>

        {cloudSync.error ? <Banner tone="error">{cloudSync.error}</Banner> : null}
        {backupError ? <Banner tone="error">{backupError}</Banner> : null}
        {backupOk ? <Banner tone="ok">{backupOk}</Banner> : null}

        {backupPreview ? (
          <div className="space-y-3 rounded-lg border border-accent-deep/40 bg-accent-soft/50 p-3 text-sm">
            <p className="font-semibold text-ink">Ready to import {backupPreview.fileName}</p>
            <p className="text-muted tabular-nums">
              {backupPreview.summary.residents} residents · {backupPreview.summary.invoices} invoices ·{' '}
              {backupPreview.summary.ledgerMonths} ledger months ({backupPreview.summary.ledgerRows}{' '}
              rows) · {backupPreview.summary.meetingLists} meeting lists ·{' '}
              {backupPreview.summary.accounts} accounts
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={backupBusy}
                onClick={handleConfirmBackupImport}
              >
                {backupBusy ? 'Importing…' : 'Confirm & replace workspace'}
              </Button>
              <Button
                type="button"
                tone="quiet"
                size="sm"
                onClick={() => {
                  setBackupPreview(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" tone="quiet" size="sm" onClick={handleDownloadBackup}>
            Download backup JSON
          </Button>
          <label className="inline-flex min-h-9 cursor-pointer items-center rounded-md border border-line bg-page px-3 text-xs font-semibold text-ink hover:border-accent-deep">
            Import backup JSON
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={handleBackupFileChange}
            />
          </label>
          <Button
            type="button"
            tone="quiet"
            size="sm"
            disabled={backupBusy}
            onClick={handleRestoreBundled}
          >
            Reload Dec 14 backup
          </Button>
          <Button type="button" tone="quiet" size="sm" onClick={resetDemoData}>
            Reset starter sample
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function AuditLogPage() {
  const { state, access } = useStore();
  if (!access || access.kind !== 'admin') {
    return <Banner tone="error">Only staff can open the audit log.</Banner>;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="House record"
        title="Audit log"
        lede="Who moved someone out, voided a bill, or removed a meeting. This list is not deleted."
      />

      {state.auditLog.length === 0 ? (
        <Card>
          <EmptyState title="Nothing has been removed yet.">Nice and quiet.</EmptyState>
        </Card>
      ) : (
        <div className="space-y-3">
          {state.auditLog.map((entry) => (
            <Card key={entry.id}>
              <p className="text-xs font-semibold tracking-wide text-warn-ink uppercase">
                {entry.action}
              </p>
              <p className="mt-1 font-semibold">{entry.subject}</p>
              {entry.detail ? <p className="mt-1 text-sm text-muted">{entry.detail}</p> : null}
              <p className="mt-2 text-sm">
                {entry.actorName}
                {entry.createdAt ? ` · ${formatTimestamp(entry.createdAt)}` : ''}
              </p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
