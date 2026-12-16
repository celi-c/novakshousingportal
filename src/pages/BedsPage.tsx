import React, { useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  HouseSelect,
  PageHeader,
  buttonClass,
  inputClass,
} from '../components/ui';
import { HOUSES, ORG } from '../lib/constants';
import {
  cn,
  formatMediumDate,
  formatMonth,
  isCoordinator,
  pluralize,
  todayIso,
} from '../lib/format';
import { computeBedsOverview } from '../lib/ledgerCalc';
import { Link, navigate } from '../lib/router';
import { useStore } from '../lib/store';

export function BedsPage() {
  const {
    state,
    access,
    setBedCount,
    addWaitlistPerson,
    updateWaitlistStatus,
    moveWaitlistPerson,
    moveInWaitlistPerson,
  } = useStore();

  const [editingHouse, setEditingHouse] = useState<number | null>(null);
  const [bedInput, setBedInput] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [sortBy, setSortBy] = useState<'order' | 'date'>('order');
  const [movingId, setMovingId] = useState<number | null>(null);
  const [moveHouse, setMoveHouse] = useState(4);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [preferredHouse, setPreferredHouse] = useState<string>('');
  const [source, setSource] = useState('');
  const [notes, setNotes] = useState('');

  if (!access || access.kind !== 'admin') {
    return <Banner tone="error">Only staff can open this page.</Banner>;
  }

  const coord = isCoordinator(access);
  const overview = computeBedsOverview(state.ledgerMonths, state.bedCounts);
  const activeWait = state.waitlist.filter((w) => w.status === 'waiting' || w.status === 'offered');
  const pastWait = state.waitlist.filter((w) => w.status === 'moved_in' || w.status === 'closed');
  const sortedWait =
    sortBy === 'order'
      ? [...activeWait].sort((a, b) => a.order - b.order)
      : [...activeWait].sort((a, b) => a.addedOn.localeCompare(b.addedOn));

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    addWaitlistPerson({
      name: name.trim(),
      phone: phone.trim(),
      preferredHouse: preferredHouse ? Number(preferredHouse) : null,
      source: source.trim(),
      addedOn: todayIso(),
      notes: notes.trim(),
    });
    setName('');
    setPhone('');
    setPreferredHouse('');
    setSource('');
    setNotes('');
    setShowAdd(false);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Houses"
        title="Open beds"
        lede="How many beds are open in each house, read from the rent ledger, and the people waiting for one."
      />

      <Card>
        <p className="text-xs text-muted">Open beds, all houses</p>
        <p className="font-display text-4xl tabular-nums">
          {overview.totalOpen === null ? 'Not known yet' : overview.totalOpen}
        </p>
        {overview.month ? (
          <p className="mt-1 text-sm text-muted">
            Read from the {formatMonth(overview.month)} rent ledger.
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted">
            No rent ledger month has been loaded yet.
          </p>
        )}
        <p className="mt-2 text-sm">
          <span className="font-semibold tabular-nums">
            {pluralize(activeWait.length, 'person', 'people')}
          </span>{' '}
          waiting for a bed.
        </p>
      </Card>

      <section className="space-y-3" aria-label="Open beds by house">
        <h2 className="text-2xl">By house</h2>
        <Card className="divide-y divide-line p-0 sm:p-0 overflow-hidden">
          {overview.houses.map((bh) => {
            const info = HOUSES.find((x) => x.id === bh.house)!;
            const isH4 = bh.house === 4;
            const isEditing = editingHouse === bh.house;
            return (
              <div
                key={bh.house}
                className={cn(
                  'flex flex-wrap items-center justify-between gap-3 px-4 py-3',
                  isH4 && 'bg-h4-soft/25'
                )}
              >
                <div className="min-w-0">
                  <p className="font-semibold">
                    House {bh.house}{' '}
                    <span className="text-sm font-normal text-muted">· {info.street}</span>
                  </p>
                  <p className="text-sm text-muted">
                    {bh.beds === null
                      ? 'Not on the rent ledger yet'
                      : `${bh.filled} of ${bh.beds} beds filled`}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {isEditing ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        className="min-h-10 w-20 rounded-md border border-field bg-card px-2 text-sm tabular-nums"
                        type="number"
                        min={0}
                        value={bedInput}
                        onChange={(e) => setBedInput(e.target.value)}
                        aria-label={`Bed count for House ${bh.house}`}
                      />
                      <Button
                        size="sm"
                        className="min-h-10 px-3"
                        onClick={() => {
                          setBedCount(bh.house, Number(bedInput) || 0);
                          setEditingHouse(null);
                        }}
                      >
                        Save
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="text-right">
                        <p
                          className={cn(
                            'font-display text-2xl leading-none tabular-nums',
                            (bh.open ?? 0) > 0 ? 'text-ok-deep' : 'text-muted'
                          )}
                        >
                          {bh.open === null ? '—' : bh.open}
                        </p>
                        <p className="text-xs text-muted">open</p>
                      </div>
                      {coord ? (
                        <Button
                          tone="quiet"
                          size="sm"
                          className="min-h-10 px-2.5 text-xs"
                          onClick={() => {
                            setEditingHouse(bh.house);
                            setBedInput(String(bh.beds ?? bh.filled));
                          }}
                        >
                          Set beds
                        </Button>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </Card>
        <p className="text-xs text-muted">
          A line with a name on the rent ledger is a filled bed. A line marked Open is an open bed. A
          crossed-out line is someone who left and is not counted. Change it on the{' '}
          <Link href="/ledger" className="font-semibold text-accent-ink underline underline-offset-4">
            rent ledger
          </Link>
          {coord ? ' or set the house’s bed count.' : '.'}
        </p>
      </section>

      <section id="waiting-list" className="space-y-3" aria-label="Waiting list">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-2xl">Waiting list</h2>
            <div className="flex gap-1 rounded-md border border-line bg-card p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setSortBy('order')}
                className={cn(
                  'min-h-8 rounded px-2.5 cursor-pointer',
                  sortBy === 'order' ? 'bg-accent text-on-accent' : 'text-muted'
                )}
              >
                Order
              </button>
              <button
                type="button"
                onClick={() => setSortBy('date')}
                className={cn(
                  'min-h-8 rounded px-2.5 cursor-pointer',
                  sortBy === 'date' ? 'bg-accent text-on-accent' : 'text-muted'
                )}
              >
                Date added
              </button>
            </div>
          </div>
          <Button onClick={() => setShowAdd((v) => !v)}>
            {showAdd ? 'Close' : 'Add a person'}
          </Button>
        </div>

        {showAdd ? (
          <Card>
            <form onSubmit={handleAdd} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Name">
                  <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
                </Field>
                <Field label="Phone">
                  <input className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(302) 555-0100" />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Preferred house">
                  <select className={inputClass} value={preferredHouse} onChange={(e) => setPreferredHouse(e.target.value)}>
                    <option value="">Any house</option>
                    {HOUSES.map((h) => (
                      <option key={h.id} value={h.id}>
                        House {h.id} · {h.street}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Referral source">
                  <input className={inputClass} value={source} onChange={(e) => setSource(e.target.value)} placeholder="Redemption, self, case manager" />
                </Field>
              </div>
              <Field label="Notes">
                <textarea className={`${inputClass} py-2`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
              <Button type="submit">Add to waiting list</Button>
            </form>
          </Card>
        ) : null}

        {sortedWait.length === 0 ? (
          <Card>
            <EmptyState title="No one is waiting right now." />
          </Card>
        ) : (
          <div className="space-y-3">
            {sortedWait.map((w, idx) => (
              <Card key={w.id} house={w.preferredHouse} className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {sortBy === 'order' ? `${idx + 1}. ` : ''}
                      {w.name}
                    </p>
                    <p className="text-sm text-muted">
                      {[
                        w.preferredHouse ? `House ${w.preferredHouse}` : 'Any house',
                        w.source,
                        w.phone,
                        `Added ${formatMediumDate(w.addedOn)}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold',
                      w.status === 'offered' ? 'bg-ok-soft text-ok-ink' : 'bg-warn-soft text-warn-ink'
                    )}
                  >
                    {w.status === 'offered' ? 'Bed offered' : 'Waiting'}
                  </span>
                </div>
                {w.notes ? <p className="text-sm">{w.notes}</p> : null}

                {movingId === w.id ? (
                  <div className="flex flex-wrap items-end gap-2 rounded-md bg-page p-3">
                    <div className="min-w-48 flex-1">
                      <Field label="Move into house">
                        <HouseSelect value={moveHouse} onChange={setMoveHouse} />
                      </Field>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => {
                        const res = moveInWaitlistPerson(w.id, moveHouse, ORG.weeklyRentCents);
                        setMovingId(null);
                        if (res) navigate(`/residents/${res.id}`);
                      }}
                    >
                      Confirm move-in
                    </Button>
                    <Button tone="quiet" size="sm" onClick={() => setMovingId(null)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {w.status === 'waiting' ? (
                      <Button tone="quiet" size="sm" onClick={() => updateWaitlistStatus(w.id, 'offered')}>
                        Offer bed
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      onClick={() => {
                        setMoveHouse(w.preferredHouse ?? (access.profile.houseNumber || 4));
                        setMovingId(w.id);
                      }}
                    >
                      Move in
                    </Button>
                    <Button tone="quiet" size="sm" onClick={() => updateWaitlistStatus(w.id, 'closed')}>
                      Close
                    </Button>
                    {sortBy === 'order' ? (
                      <div className="ml-auto flex gap-1">
                        <button
                          type="button"
                          aria-label="Move up"
                          disabled={idx === 0}
                          onClick={() => moveWaitlistPerson(w.id, 'up')}
                          className={buttonClass('quiet', 'sm', 'min-h-10 px-2.5')}
                        >
                          <ArrowUp className="size-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Move down"
                          disabled={idx === sortedWait.length - 1}
                          onClick={() => moveWaitlistPerson(w.id, 'down')}
                          className={buttonClass('quiet', 'sm', 'min-h-10 px-2.5')}
                        >
                          <ArrowDown className="size-4" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}

        {pastWait.length > 0 ? (
          <details className="rounded-lg border border-line bg-card p-4 text-sm">
            <summary className="cursor-pointer font-semibold">
              Moved in or closed ({pastWait.length})
            </summary>
            <ul className="mt-3 divide-y divide-line">
              {pastWait.map((w) => (
                <li key={w.id} className="flex items-center justify-between py-2">
                  <span>{w.name}</span>
                  <span className="text-xs text-muted capitalize">{w.status.replace('_', ' ')}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
    </div>
  );
}
