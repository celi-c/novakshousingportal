import React, { useMemo, useState } from 'react';
import {
  Banner,
  Button,
  Card,
  CheckboxRow,
  EmptyState,
  Field,
  HouseSelect,
  InvoiceStatusBadge,
  PageHeader,
  PronounPicker,
  ShareInviteCard,
  buttonClass,
  inputClass,
} from '../components/ui';
import { HOUSES, PAYMENT_METHODS } from '../lib/constants';
import {
  cn,
  formatInvoiceDueLabel,
  formatMediumDate,
  formatMoney,
  invoiceRentUrgency,
  isCoordinator,
  liveLedgerInvoiceBalance,
  todayIso,
} from '../lib/format';
import { Link, navigate } from '../lib/router';
import { useStore } from '../lib/store';
import type { Pronoun } from '../lib/types';

function normName(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function csvCell(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function ResidentsListPage() {
  const { state, access, createResident } = useStore();
  const [showAdd, setShowAdd] = useState(false);
  const [search, setSearch] = useState('');
  const [houseFilter, setHouseFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'moved_out'>('all');
  const [sortBy, setSortBy] = useState<'number' | 'house' | 'name'>('number');

  const coord = isCoordinator(access);
  const myHouse = access?.kind === 'admin' ? access.profile.houseNumber : null;

  const nextClientNumber = useMemo(() => {
    let max = 0;
    for (const r of state.residents) {
      if (r.clientNumber > max) max = r.clientNumber;
    }
    for (const f of state.formerResidents) {
      if ((f.clientNumber ?? 0) > max) max = f.clientNumber ?? 0;
    }
    return max + 1;
  }, [state.residents, state.formerResidents]);

  const [name, setName] = useState('');
  const [clientNumberInput, setClientNumberInput] = useState('');
  const [pronoun, setPronoun] = useState<Pronoun>('they');
  const [weeklyRent, setWeeklyRent] = useState('190');
  const [moveIn, setMoveIn] = useState(() => todayIso());
  const [house, setHouse] = useState(myHouse ?? 4);
  const [ackFormer, setAckFormer] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const formerByResidentId = useMemo(() => {
    const map = new Map<number, (typeof state.formerResidents)[number]>();
    for (const f of state.formerResidents) {
      if (f.residentId !== null && !map.has(f.residentId)) {
        map.set(f.residentId, f);
      }
    }
    return map;
  }, [state.formerResidents]);

  const formerMatches = useMemo(() => {
    const n = normName(name);
    if (n.length < 3) return [];
    return state.formerResidents.filter((f) => !f.removed && normName(f.name) === n);
  }, [name, state.formerResidents]);

  if (!access || access.kind !== 'admin') {
    return <Banner tone="error">Residents are only listed for staff.</Banner>;
  }

  const scoped = state.residents.filter((r) => coord || r.houseNumber === myHouse);
  const activeCount = scoped.filter((r) => r.status === 'active').length;
  const movedOutCount = scoped.filter((r) => r.status === 'moved_out').length;

  const q = normName(search);
  const qNum = q.startsWith('#') ? q.slice(1).trim() : q;
  const shown = scoped
    .filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (houseFilter !== 'all' && r.houseNumber !== Number(houseFilter)) return false;
      if (!q) return true;
      return (
        normName(r.displayName).includes(q) ||
        String(r.clientNumber).includes(qNum)
      );
    })
    .sort((a, b) => {
      if (sortBy === 'house') {
        return a.houseNumber - b.houseNumber || a.clientNumber - b.clientNumber;
      }
      if (sortBy === 'name') {
        return a.displayName.localeCompare(b.displayName) || a.clientNumber - b.clientNumber;
      }
      return a.clientNumber - b.clientNumber || a.id - b.id;
    });

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return;
    if (formerMatches.length > 0 && !ackFormer) {
      setError('This name is on the Former residents list. Read the warning, then tick the box.');
      return;
    }
    const parsedNum = Number(clientNumberInput);
    const res = createResident({
      displayName: name.trim(),
      pronoun,
      houseNumber: coord ? house : myHouse ?? 4,
      weeklyRentCents: Math.round((Number(weeklyRent) || 0) * 100),
      moveInDate: moveIn,
      ...(Number.isFinite(parsedNum) && parsedNum > 0 ? { clientNumber: Math.round(parsedNum) } : {}),
    });
    setName('');
    setClientNumberInput('');
    setAckFormer(false);
    setShowAdd(false);
    navigate(`/residents/${res.id}`);
  }

  function handleExportCsv() {
    const header = [
      'No.',
      'Name',
      'House',
      'Status',
      'Weekly Rent',
      'Move In',
      'Move Out',
      'What They Owed',
      'Still Owes',
      'Ban?',
      'Why',
      'Notes',
    ];
    const rows = [...scoped]
      .sort((a, b) => a.clientNumber - b.clientNumber || a.id - b.id)
      .map((r) => {
        const former = formerByResidentId.get(r.id);
        const invOwed = state.invoices
          .filter((i) => i.residentId === r.id)
          .reduce((s, i) => s + liveLedgerInvoiceBalance(i), 0);
        const owedDisplay =
          r.status === 'moved_out'
            ? former?.owedAtMoveOutCents !== null && former?.owedAtMoveOutCents !== undefined
              ? (former.owedAtMoveOutCents / 100).toFixed(2)
              : ''
            : invOwed > 0
              ? (invOwed / 100).toFixed(2)
              : '0.00';
        const stillOwesDisplay =
          r.status === 'moved_out'
            ? former?.stillOwesCents !== null && former?.stillOwesCents !== undefined
              ? (former.stillOwesCents / 100).toFixed(2)
              : ''
            : invOwed > 0
              ? (invOwed / 100).toFixed(2)
              : '0.00';
        return [
          r.clientNumber,
          r.displayName,
          `House ${r.houseNumber}`,
          r.status === 'moved_out' ? 'Moved out' : 'Active',
          (r.weeklyRentCents / 100).toFixed(2),
          r.moveInDate,
          former?.moveOutDate || '',
          owedDisplay,
          stillOwesDisplay,
          former?.ban === 'yes' ? 'Yes' : 'No',
          former?.banReason || '',
          [r.notes, former?.notes].filter(Boolean).join(' · '),
        ].map(csvCell).join(',');
      });
    const csv = [header.map(csvCell).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `novak-house-residents-master-${todayIso()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Master list"
        title="Residents"
        lede="Everyone who lives here or has lived here, numbered in order (#1, #2, #3…). New move-ins get the next number automatically."
        action={
          <div className="flex flex-wrap gap-2">
            <Button tone="quiet" onClick={handleExportCsv}>
              Export CSV
            </Button>
            <Link href="/residents/former" className={buttonClass('quiet')}>
              Former &amp; bans
            </Link>
            <Button onClick={() => setShowAdd((v) => !v)}>
              {showAdd ? 'Close' : 'Add resident'}
            </Button>
          </div>
        }
      />

      {showAdd ? (
        <form onSubmit={handleCreate}>
          <Card className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Client #" hint={`Next is #${nextClientNumber}`}>
                <input
                  className={cn(inputClass, 'font-mono tabular-nums')}
                  type="number"
                  min={1}
                  placeholder={String(nextClientNumber)}
                  value={clientNumberInput}
                  onChange={(e) => setClientNumberInput(e.target.value)}
                />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Name">
                  <input
                    className={inputClass}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setAckFormer(false);
                    }}
                    required
                  />
                </Field>
              </div>
            </div>
            <PronounPicker value={pronoun} onChange={setPronoun} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Weekly rent">
                <input
                  className={inputClass}
                  type="number"
                  min={0}
                  step="0.01"
                  value={weeklyRent}
                  onChange={(e) => setWeeklyRent(e.target.value)}
                />
              </Field>
              <Field label="Move-in">
                <input
                  className={inputClass}
                  type="date"
                  value={moveIn}
                  onChange={(e) => setMoveIn(e.target.value)}
                />
              </Field>
            </div>
            <Field
              label="House"
              hint={coord ? 'Every resident belongs to one house.' : 'New residents go to your house.'}
            >
              <HouseSelect value={coord ? house : myHouse ?? 4} onChange={setHouse} locked={!coord} />
            </Field>

            {formerMatches.length > 0 ? (
              <div className="rounded-md border border-danger/40 bg-danger-soft p-3 text-sm space-y-2">
                <p className="font-semibold text-danger-ink">
                  This name matches a former resident:
                </p>
                {formerMatches.map((f) => (
                  <p key={f.id}>
                    {f.clientNumber ? `#${f.clientNumber} ` : ''}
                    {f.name} · House {f.houseNumber} · moved out {formatMediumDate(f.moveOutDate)}
                    {f.stillOwesCents ? ` · still owes ${formatMoney(f.stillOwesCents)}` : ''}
                    {f.ban === 'yes' ? ` · DO NOT RE-ADMIT (${f.banReason || 'no reason noted'})` : ''}
                  </p>
                ))}
                <CheckboxRow
                  label="I read this and still want to add them."
                  checked={ackFormer}
                  onChange={setAckFormer}
                />
              </div>
            ) : null}

            {error ? <Banner tone="error">{error}</Banner> : null}
            <Button type="submit" className="w-full">
              Add as #{Number(clientNumberInput) > 0 ? Math.round(Number(clientNumberInput)) : nextClientNumber}
            </Button>
          </Card>
        </form>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border border-line bg-surface p-0.5 text-sm">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={cn(
              'rounded px-3 py-1 font-medium transition-colors tabular-nums',
              statusFilter === 'all' ? 'bg-accent text-white' : 'text-muted hover:text-ink'
            )}
          >
            Master list ({scoped.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('active')}
            className={cn(
              'rounded px-3 py-1 font-medium transition-colors tabular-nums',
              statusFilter === 'active' ? 'bg-accent text-white' : 'text-muted hover:text-ink'
            )}
          >
            Active ({activeCount})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('moved_out')}
            className={cn(
              'rounded px-3 py-1 font-medium transition-colors tabular-nums',
              statusFilter === 'moved_out' ? 'bg-accent text-white' : 'text-muted hover:text-ink'
            )}
          >
            Moved out ({movedOutCount})
          </button>
        </div>
      </div>

      <div className={cn('grid gap-3', coord ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
        <Field label="Search">
          <input
            className={inputClass}
            placeholder="Name or #number"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </Field>
        {coord ? (
          <Field label="House">
            <select
              className={inputClass}
              value={houseFilter}
              onChange={(e) => setHouseFilter(e.target.value)}
            >
              <option value="all">All houses</option>
              {HOUSES.map((h) => (
                <option key={h.id} value={h.id}>
                  House {h.id} · {h.street}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label="Order">
          <select
            className={inputClass}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'number' | 'house' | 'name')}
          >
            <option value="number">Client # (1, 2, 3…)</option>
            <option value="house">House &amp; Client #</option>
            <option value="name">Name (A–Z)</option>
          </select>
        </Field>
      </div>

      {shown.length === 0 ? (
        <Card>
          <EmptyState title="No residents match." />
        </Card>
      ) : (
        <div className="space-y-3">
          {shown.map((r) => {
            const resInvoices = state.invoices.filter((i) => i.residentId === r.id);
            const invOwed = resInvoices.reduce((s, i) => s + liveLedgerInvoiceBalance(i), 0);
            const hasPastDue = resInvoices.some((i) => invoiceRentUrgency(i) === 'past_due');
            const former = formerByResidentId.get(r.id);
            const isMovedOut = r.status === 'moved_out';
            const displayOwed = isMovedOut
              ? (former?.stillOwesCents ?? invOwed)
              : invOwed;
            const isRed = displayOwed > 0 && (isMovedOut || hasPastDue);
            const isOrange = displayOwed > 0 && !isRed;
            return (
              <Link key={r.id} href={`/residents/${r.id}`} className="block">
                <Card
                  house={r.houseNumber}
                  className={cn(
                    'transition-colors hover:border-accent-deep',
                    isMovedOut && 'opacity-90'
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="mt-0.5 shrink-0 font-mono text-sm font-semibold text-muted tabular-nums">
                        #{r.clientNumber}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold">
                          {r.displayName}
                          {isMovedOut ? (
                            <span className="ml-2 text-xs font-normal text-muted">
                              Moved out{former?.moveOutDate ? ` ${formatMediumDate(former.moveOutDate)}` : ''}
                            </span>
                          ) : null}
                          {former?.ban === 'yes' ? (
                            <span className="ml-2 text-xs font-semibold text-danger-ink">
                              · Do not re-admit
                            </span>
                          ) : null}
                        </p>
                        <p className="text-sm text-muted">
                          House {r.houseNumber} · {formatMoney(r.weeklyRentCents)}/wk
                          {r.moveInDate ? ` · moved in ${formatMediumDate(r.moveInDate)}` : ''}
                        </p>
                        {former?.ban === 'yes' && former.banReason ? (
                          <p className="mt-0.5 text-xs text-danger-ink">Why: {former.banReason}</p>
                        ) : null}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p
                        className={cn(
                          'font-display text-lg tabular-nums',
                          isRed && 'text-danger',
                          isOrange && 'text-due'
                        )}
                      >
                        {isMovedOut && former?.stillOwesCents === null && invOwed === 0
                          ? '—'
                          : formatMoney(displayOwed)}
                      </p>
                      <p
                        className={cn(
                          'text-xs font-semibold',
                          isRed
                            ? 'text-danger-ink'
                            : isOrange
                              ? 'text-due-ink'
                              : 'text-ok-ink'
                        )}
                      >
                        {isMovedOut
                          ? displayOwed > 0
                            ? 'Still owes'
                            : 'Moved out'
                          : isRed
                            ? 'Past due'
                            : isOrange
                              ? 'Due Friday'
                              : 'Paid up'}
                      </p>
                    </div>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ResidentDetailPage({ id }: { id: number }) {
  const { state, access, updateResident, regenerateClaimCode, moveOutResident } = useStore();
  const res = state.residents.find((r) => r.id === id);
  const [clientNumber, setClientNumber] = useState(String(res?.clientNumber ?? id));
  const [name, setName] = useState(res?.displayName ?? '');
  const [pronoun, setPronoun] = useState<Pronoun>(res?.pronoun ?? 'they');
  const [house, setHouse] = useState(res?.houseNumber ?? 4);
  const [rent, setRent] = useState(res ? (res.weeklyRentCents / 100).toFixed(2) : '190');
  const [moveIn, setMoveIn] = useState(res?.moveInDate ?? '');
  const [notes, setNotes] = useState(res?.notes ?? '');
  const [saved, setSaved] = useState(false);

  const [moveOutOpen, setMoveOutOpen] = useState(false);
  const [moveOutDate, setMoveOutDate] = useState(() => todayIso());
  const [ban, setBan] = useState<'no' | 'yes'>('no');
  const [banReason, setBanReason] = useState('');
  const [moveOutNotes, setMoveOutNotes] = useState('');

  if (!access || access.kind !== 'admin') return <Banner tone="error">Only staff can open resident files.</Banner>;
  if (!res) return <Banner tone="error">Resident not found.</Banner>;

  const coord = isCoordinator(access);
  const invoices = state.invoices.filter((i) => i.residentId === res.id);
  const owedCents = invoices.reduce((s, i) => s + liveLedgerInvoiceBalance(i), 0);
  const hasPastDue = invoices.some((i) => invoiceRentUrgency(i) === 'past_due');

  function save(e: React.FormEvent) {
    e.preventDefault();
    const parsedNum = Number(clientNumber);
    updateResident(res!.id, {
      ...(Number.isFinite(parsedNum) && parsedNum > 0 ? { clientNumber: Math.round(parsedNum) } : {}),
      displayName: name.trim() || res!.displayName,
      pronoun,
      houseNumber: house,
      weeklyRentCents: Math.round((Number(rent) || 0) * 100),
      moveInDate: moveIn,
      notes,
    });
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2000);
  }

  function handleMoveOut() {
    const entry = moveOutResident(res!.id, {
      moveOutDate,
      owedCents,
      ban,
      banReason,
      notes: moveOutNotes,
    });
    navigate(`/residents/former/${entry.id}`);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader
        eyebrow={`Client #${res.clientNumber} · House ${res.houseNumber}${res.status === 'moved_out' ? ' · Moved out' : ''}`}
        title={res.displayName}
        action={
          <Link href="/residents" className={buttonClass('quiet')}>
            All residents
          </Link>
        }
      />

      {res.status === 'active' ? (
        <div className="space-y-3">
          <ShareInviteCard code={res.claimCode} next="/" label="Resident sign-in invite" />
          <div className="flex flex-wrap gap-2">
            <Link href={`/invoices/new?resident=${res.id}`} className={buttonClass('primary', 'sm')}>
              New invoice
            </Link>
            <Link href={`/residents/${res.id}/master-invoice`} className={buttonClass('quiet', 'sm')}>
              Master invoice
            </Link>
            <Link href={`/letters?resident=${res.id}`} className={buttonClass('quiet', 'sm')}>
              Welcome letter
            </Link>
            <Button tone="quiet" size="sm" onClick={() => regenerateClaimCode(res.id)}>
              New invite code
            </Button>
          </div>
        </div>
      ) : null}

      <Card house={res.houseNumber}>
        <form onSubmit={save} className="space-y-4">
          <h2 className="text-xl">Details</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Client #">
              <input
                className={cn(inputClass, 'font-mono tabular-nums')}
                type="number"
                min={1}
                value={clientNumber}
                onChange={(e) => setClientNumber(e.target.value)}
                required
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Name">
                <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
              </Field>
            </div>
          </div>
          <PronounPicker value={pronoun} onChange={setPronoun} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Weekly rent ($)">
              <input className={inputClass} type="number" step="0.01" min={0} value={rent} onChange={(e) => setRent(e.target.value)} />
            </Field>
            <Field label="Move-in date">
              <input className={inputClass} type="date" value={moveIn} onChange={(e) => setMoveIn(e.target.value)} />
            </Field>
          </div>
          <Field label="House">
            <HouseSelect value={house} onChange={setHouse} locked={!coord} />
          </Field>
          <Field label="Staff notes">
            <textarea className={`${inputClass} py-2`} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {saved ? <Banner tone="ok">Saved.</Banner> : null}
          <Button type="submit">Save changes</Button>
        </form>
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xl">Invoices</h2>
          <span
            className={cn(
              'font-display text-lg tabular-nums',
              owedCents > 0 ? (hasPastDue ? 'text-danger' : 'text-due') : 'text-ok-deep'
            )}
          >
            {formatMoney(owedCents)} {hasPastDue ? 'past due' : owedCents > 0 ? 'due' : 'owed'}
          </span>
        </div>
        {invoices.length === 0 ? (
          <p className="text-sm text-muted">No invoices yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {invoices.map((inv) => (
              <li key={inv.id} className="py-2.5 first:pt-0 last:pb-0">
                <Link href={`/invoices/${inv.id}`} className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {formatInvoiceDueLabel(inv.dueDate, inv.weekStarts.length)}
                    </p>
                    <p className="text-xs text-muted">
                      {inv.number}
                      {inv.recordsOnly ? ' · For records only (do not deduct from ledger)' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums">{formatMoney(inv.amountCents)}</span>
                    <InvoiceStatusBadge invoice={inv} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {res.status === 'active' ? (
        <Card className="border-danger/30 space-y-3">
          <h2 className="text-xl">Move out</h2>
          <p className="text-sm text-muted">
            Takes {res.displayName} off the active house list and adds them to Former residents with{' '}
            <span className="font-semibold text-ink">{formatMoney(owedCents)}</span> owed.
          </p>
          {!moveOutOpen ? (
            <Button tone="danger" size="sm" onClick={() => setMoveOutOpen(true)}>
              Move out
            </Button>
          ) : (
            <div className="space-y-3 rounded-md bg-page p-3">
              <Field label="Move-out date">
                <input className={inputClass} type="date" value={moveOutDate} onChange={(e) => setMoveOutDate(e.target.value)} />
              </Field>
              <Field label="Can they return?">
                <select className={inputClass} value={ban} onChange={(e) => setBan(e.target.value as 'no' | 'yes')}>
                  <option value="no">Eligible to return</option>
                  <option value="yes">Do not re-admit</option>
                </select>
              </Field>
              {ban === 'yes' ? (
                <Field label="Reason">
                  <input className={inputClass} value={banReason} onChange={(e) => setBanReason(e.target.value)} />
                </Field>
              ) : null}
              <Field label="Notes">
                <textarea className={`${inputClass} py-2`} rows={2} value={moveOutNotes} onChange={(e) => setMoveOutNotes(e.target.value)} />
              </Field>
              <div className="flex gap-2">
                <Button tone="danger" size="sm" onClick={handleMoveOut}>
                  Confirm move out
                </Button>
                <Button tone="quiet" size="sm" onClick={() => setMoveOutOpen(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </Card>
      ) : null}
    </div>
  );
}

export function FormerResidentsListPage() {
  const { state, access } = useStore();
  const [search, setSearch] = useState('');
  const [onlyOwes, setOnlyOwes] = useState(false);
  const [onlyBanned, setOnlyBanned] = useState(false);

  if (!access || access.kind !== 'admin') return <Banner tone="error">Former residents are only listed for staff.</Banner>;
  const coord = isCoordinator(access);
  const myHouse = !coord ? access.profile.houseNumber : null;

  const list = state.formerResidents.filter(
    (f) => !f.removed && (myHouse === null || f.houseNumber === myHouse)
  );
  const q = normName(search);
  const shown = list.filter(
    (f) =>
      (!q || normName(f.name).includes(q)) &&
      (!onlyOwes || (f.stillOwesCents ?? 0) > 0) &&
      (!onlyBanned || f.ban === 'yes')
  );
  const totalOwed = list.reduce((s, f) => s + Math.max(0, f.stillOwesCents ?? 0), 0);
  const owesCount = list.filter((f) => (f.stillOwesCents ?? 0) > 0).length;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="House"
        title="Former residents"
        lede="Everyone who moved out: what they owed when they left, what they have paid since, and what they still owe."
        action={
          <Link href="/residents" className={buttonClass('quiet')}>
            Residents
          </Link>
        }
      />

      <Card>
        <p className="text-xs text-muted">Still owed by former residents</p>
        <p className="font-display text-4xl tabular-nums">{formatMoney(totalOwed)}</p>
        <p className="mt-1 text-sm text-muted">
          {owesCount} of {list.length} still {owesCount === 1 ? 'owes' : 'owe'}
        </p>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <input
          className={cn(inputClass, 'max-w-xs')}
          placeholder="Search name"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button tone={onlyOwes ? 'primary' : 'quiet'} size="sm" onClick={() => setOnlyOwes((v) => !v)}>
          Still owes
        </Button>
        <Button tone={onlyBanned ? 'primary' : 'quiet'} size="sm" onClick={() => setOnlyBanned((v) => !v)}>
          Do not re-admit
        </Button>
      </div>

      {shown.length === 0 ? (
        <Card>
          <EmptyState title="No former residents match." />
        </Card>
      ) : (
        <div className="space-y-3">
          {shown.map((f) => (
            <Link key={f.id} href={`/residents/former/${f.id}`} className="block">
              <Card house={f.houseNumber} className="transition-colors hover:border-accent-deep">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {f.clientNumber ? (
                        <span className="mr-2 font-mono text-sm font-semibold text-muted tabular-nums">
                          #{f.clientNumber}
                        </span>
                      ) : null}
                      {f.name}
                    </p>
                    <p className="text-sm text-muted">
                      House {f.houseNumber} · left {formatMediumDate(f.moveOutDate)}
                      {f.ban === 'yes' ? ' · Do not re-admit' : ''}
                    </p>
                  </div>
                  <p className={cn('font-display text-xl tabular-nums', (f.stillOwesCents ?? 0) > 0 && 'text-danger')}>
                    {f.stillOwesCents === null ? '—' : formatMoney(f.stillOwesCents)}
                  </p>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function FormerResidentDetailPage({ id }: { id: number }) {
  const { state, access, updateFormerResident, addFormerPayment } = useStore();
  const entry = state.formerResidents.find((f) => f.id === id);
  const [amount, setAmount] = useState('');
  const [payDate, setPayDate] = useState(() => todayIso());
  const [method, setMethod] = useState('Square');
  const [note, setNote] = useState('');
  const [notes, setNotes] = useState(entry?.notes ?? '');
  const [ban, setBan] = useState<'no' | 'yes'>(entry?.ban ?? 'no');
  const [banReason, setBanReason] = useState(entry?.banReason ?? '');
  const [saved, setSaved] = useState(false);

  if (!access || access.kind !== 'admin') return <Banner tone="error">Only staff can view this page.</Banner>;
  if (!entry) return <Banner tone="error">Former resident not found.</Banner>;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader
        eyebrow={`${entry.clientNumber ? `Client #${entry.clientNumber} · ` : ''}House ${entry.houseNumber} · Former resident`}
        title={entry.name}
        action={
          <Link href="/residents/former" className={buttonClass('quiet')}>
            Former residents
          </Link>
        }
      />

      <Card className="grid grid-cols-3 gap-3 text-center">
        <div>
          <p className="text-xs text-muted">Owed at leave</p>
          <p className="font-display text-xl tabular-nums">
            {entry.owedAtMoveOutCents === null ? '—' : formatMoney(entry.owedAtMoveOutCents)}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted">Paid since</p>
          <p className="font-display text-xl tabular-nums text-ok-deep">
            {formatMoney(entry.paidSinceCents)}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted">Still owes</p>
          <p className={cn('font-display text-xl tabular-nums', (entry.stillOwesCents ?? 0) > 0 && 'text-danger')}>
            {entry.stillOwesCents === null ? '—' : formatMoney(entry.stillOwesCents)}
          </p>
        </div>
      </Card>

      <Card className="space-y-3">
        <h2 className="text-xl">Record payment</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const c = Math.round(Number(amount) * 100);
            if (c > 0 && payDate) {
              addFormerPayment(entry.id, c, method, note, payDate);
              setAmount('');
              setPayDate(todayIso());
              setNote('');
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Amount ($)">
              <input className={inputClass} type="number" step="0.01" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} required />
            </Field>
            <Field label="Payment date">
              <input className={inputClass} type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} required />
            </Field>
            <Field label="Method">
              <select className={inputClass} value={method} onChange={(e) => setMethod(e.target.value)}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Note">
            <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <Button type="submit">Save payment</Button>
        </form>
        {entry.payments.length > 0 ? (
          <ul className="divide-y divide-line border-t border-line pt-2 text-sm">
            {entry.payments.map((p) => (
              <li key={p.id} className="flex justify-between py-2">
                <span>
                  {p.paidDate ? `${formatMediumDate(p.paidDate)} · ` : ''}
                  {p.method}{p.note ? ` · ${p.note}` : ''}
                </span>
                <span className="font-semibold tabular-nums">{formatMoney(p.amountCents)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      <Card className="space-y-3">
        <h2 className="text-xl">Status and notes</h2>
        <Field label="Re-entry">
          <select className={inputClass} value={ban} onChange={(e) => setBan(e.target.value as 'no' | 'yes')}>
            <option value="no">Eligible to return</option>
            <option value="yes">Do not re-admit</option>
          </select>
        </Field>
        {ban === 'yes' ? (
          <Field label="Reason">
            <input className={inputClass} value={banReason} onChange={(e) => setBanReason(e.target.value)} />
          </Field>
        ) : null}
        <Field label="Notes">
          <textarea className={`${inputClass} py-2`} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {saved ? <Banner tone="ok">Saved.</Banner> : null}
        <Button
          onClick={() => {
            updateFormerResident(entry.id, { ban, banReason, notes });
            setSaved(true);
            window.setTimeout(() => setSaved(false), 2000);
          }}
        >
          Save changes
        </Button>
      </Card>
    </div>
  );
}
