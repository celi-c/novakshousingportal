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
  formatMediumDate,
  formatMoney,
  invoiceBalance,
  isCoordinator,
  todayIso,
} from '../lib/format';
import { Link, navigate } from '../lib/router';
import { useStore } from '../lib/store';
import type { Pronoun } from '../lib/types';

function normName(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function ResidentsListPage() {
  const { state, access, createResident } = useStore();
  const [showAdd, setShowAdd] = useState(false);
  const [search, setSearch] = useState('');
  const [houseFilter, setHouseFilter] = useState('all');

  const coord = isCoordinator(access);
  const myHouse = access?.kind === 'admin' ? access.profile.houseNumber : null;

  const [name, setName] = useState('');
  const [pronoun, setPronoun] = useState<Pronoun>('they');
  const [weeklyRent, setWeeklyRent] = useState('190');
  const [moveIn, setMoveIn] = useState(() => todayIso());
  const [house, setHouse] = useState(myHouse ?? 4);
  const [ackFormer, setAckFormer] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const formerMatches = useMemo(() => {
    const n = normName(name);
    if (n.length < 3) return [];
    return state.formerResidents.filter((f) => !f.removed && normName(f.name) === n);
  }, [name, state.formerResidents]);

  if (!access || access.kind !== 'admin') {
    return <Banner tone="error">Residents are only listed for staff.</Banner>;
  }

  const active = state.residents.filter(
    (r) => r.status === 'active' && (coord || r.houseNumber === myHouse)
  );
  const q = normName(search);
  const shown = active
    .filter((r) => (!q || normName(r.displayName).includes(q)) && (houseFilter === 'all' || r.houseNumber === Number(houseFilter)))
    .sort((a, b) => a.houseNumber - b.houseNumber || a.displayName.localeCompare(b.displayName));

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return;
    if (formerMatches.length > 0 && !ackFormer) {
      setError('This name is on the Former residents list. Read the warning, then tick the box.');
      return;
    }
    const res = createResident({
      displayName: name.trim(),
      pronoun,
      houseNumber: coord ? house : myHouse ?? 4,
      weeklyRentCents: Math.round((Number(weeklyRent) || 0) * 100),
      moveInDate: moveIn,
    });
    setName('');
    setAckFormer(false);
    setShowAdd(false);
    navigate(`/residents/${res.id}`);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="House"
        title="Residents"
        lede="Tap a name to open them. Move out takes them off the active house and puts them on the Former residents list. Invoices stay."
        action={
          <div className="flex flex-wrap gap-2">
            <Link href="/residents/former" className={buttonClass('quiet')}>
              Former residents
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
              Add resident
            </Button>
          </Card>
        </form>
      ) : null}

      <div className={cn('grid gap-3', coord ? 'sm:grid-cols-2' : '')}>
        <Field label="Search">
          <input
            className={inputClass}
            placeholder="Name"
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
      </div>

      {shown.length === 0 ? (
        <Card>
          <EmptyState title="No active residents match." />
        </Card>
      ) : (
        <div className="space-y-3">
          {shown.map((r) => {
            const owed = state.invoices
              .filter((i) => i.residentId === r.id)
              .reduce((s, i) => s + invoiceBalance(i), 0);
            return (
              <Link key={r.id} href={`/residents/${r.id}`} className="block">
                <Card house={r.houseNumber} className="transition-colors hover:border-accent-deep">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{r.displayName}</p>
                      <p className="text-sm text-muted">
                        House {r.houseNumber} · {formatMoney(r.weeklyRentCents)}/wk · moved in{' '}
                        {formatMediumDate(r.moveInDate)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={cn('font-display text-lg tabular-nums', owed > 0 && 'text-danger')}>
                        {formatMoney(owed)}
                      </p>
                      <p className={cn('text-xs font-semibold', owed > 0 ? 'text-danger-ink' : 'text-ok-ink')}>
                        {owed > 0 ? 'Owed' : 'Paid up'}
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
  const owedCents = invoices.reduce((s, i) => s + invoiceBalance(i), 0);

  function save(e: React.FormEvent) {
    e.preventDefault();
    updateResident(res!.id, {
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
        eyebrow={`House ${res.houseNumber}${res.status === 'moved_out' ? ' · Moved out' : ''}`}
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
          <Field label="Name">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>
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
          <span className={cn('font-display text-lg tabular-nums', owedCents > 0 ? 'text-danger' : 'text-ok-deep')}>
            {formatMoney(owedCents)} owed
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
                    <p className="font-semibold">{inv.periodLabel}</p>
                    <p className="text-xs text-muted">{inv.number}</p>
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
                    <p className="font-semibold">{f.name}</p>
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
        eyebrow={`House ${entry.houseNumber} · Former resident`}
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
            if (c > 0) {
              addFormerPayment(entry.id, c, method, note);
              setAmount('');
              setNote('');
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Amount ($)">
              <input className={inputClass} type="number" step="0.01" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} required />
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
                <span>{p.method}{p.note ? ` · ${p.note}` : ''}</span>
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
