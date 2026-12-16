import React from 'react';
import {
  AlertCircle,
  BedDouble,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  DollarSign,
  Receipt,
  Users,
  X,
} from 'lucide-react';
import {
  Card,
  EmptyState,
  InvoiceStatusBadge,
  MeetingProgress,
  PageHeader,
  StatTile,
  buttonClass,
  houseBorder,
} from '../components/ui';
import { HOUSES } from '../lib/constants';
import {
  addDays,
  canSeeVisitors,
  cn,
  firstName,
  formatInvoiceDueLabel,
  formatMediumDate,
  formatMoney,
  formatTimestamp,
  formatWeekRange,
  formatWeekdayDate,
  invoiceRentUrgency,
  isCoordinator,
  liveLedgerInvoiceBalance,
  mondayOf,
  todayIso,
} from '../lib/format';
import { computeBedsOverview } from '../lib/ledgerCalc';
import { Link } from '../lib/router';
import { useStore } from '../lib/store';

export function HomePage() {
  const { access } = useStore();
  if (!access) return null;
  if (access.kind === 'client') return <ResidentHome />;
  return <StaffHome />;
}

function QuickAction({ to, label }: { to: string; label: string }) {
  return (
    <Link href={to} className={buttonClass('quiet', 'sm')}>
      {label}
    </Link>
  );
}

function StaffHome() {
  const { state, access, currentUser, dismissNotice } = useStore();
  if (!access || access.kind !== 'admin') return null;

  const coord = isCoordinator(access);
  const myHouse = !coord ? access.profile.houseNumber : null;
  const showVisitors = canSeeVisitors(access);
  const thisMon = mondayOf();
  const thisFri = addDays(thisMon, 4);
  const weekLabel = formatWeekRange(thisMon);

  const activeResidents = state.residents.filter(
    (r) => r.status === 'active' && (myHouse === null || r.houseNumber === myHouse)
  );
  const activeHouseMap = new Map(activeResidents.map((r) => [r.id, r.houseNumber]));

  const visibleInvoices = state.invoices.filter((inv) =>
    myHouse === null ? true : inv.houseNumber === myHouse
  );

  const today = todayIso();
  const owedByHouse = new Map<number, number>();
  const pastDueByHouse = new Map<number, number>();
  let totalOwed = 0;
  let unpaidCount = 0;
  let dueFridayCents = 0;
  let dueFridayCount = 0;
  let earlierOwedCents = 0;

  for (const inv of visibleInvoices) {
    const h = activeHouseMap.get(inv.residentId);
    const bal = liveLedgerInvoiceBalance(inv);
    if (h === undefined || bal <= 0) continue;
    totalOwed += bal;
    unpaidCount += 1;
    owedByHouse.set(h, (owedByHouse.get(h) ?? 0) + bal);
    const urgency = invoiceRentUrgency(inv, today);
    if (urgency === 'past_due') {
      earlierOwedCents += bal;
      pastDueByHouse.set(h, (pastDueByHouse.get(h) ?? 0) + bal);
    } else if (inv.dueDate <= thisFri) {
      dueFridayCents += bal;
      dueFridayCount += 1;
    }
  }

  let collectedWeekCents = 0;
  let collectedWeekCount = 0;
  for (const inv of visibleInvoices) {
    if (inv.recordsOnly) continue;
    for (const p of inv.payments) {
      const pDate = p.paidDate || p.createdAt.slice(0, 10);
      if (pDate >= thisMon) {
        collectedWeekCents += p.amountCents;
        collectedWeekCount += 1;
      }
    }
  }
  const collectedNote = `${collectedWeekCount} ${collectedWeekCount === 1 ? 'payment' : 'payments'} since Monday`;

  const beds = computeBedsOverview(state.ledgerMonths, state.bedCounts);
  const myBedInfo = myHouse !== null ? beds.houses.find((h) => h.house === myHouse) : null;

  const managersByHouse = new Map<number, string[]>();
  for (const acc of state.accounts) {
    if (acc.role === 'House manager' && acc.status === 'active' && acc.houseNumber) {
      managersByHouse.set(acc.houseNumber, [...(managersByHouse.get(acc.houseNumber) ?? []), acc.name]);
    }
  }

  const notices = state.notices.filter(
    (n) => !n.dismissed && (coord ? true : n.houseNumber === myHouse)
  );

  const recentInvoices = visibleInvoices.slice(0, 5);
  const weekLists = state.meetingLists.filter(
    (m) => m.weekStart === thisMon && (myHouse === null || m.houseNumber === myHouse)
  );

  const name = firstName(currentUser?.name);
  const houseInfo = myHouse ? HOUSES.find((h) => h.id === myHouse) : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={coord ? 'All houses' : houseInfo ? `House ${houseInfo.id} · ${houseInfo.street}` : undefined}
        title={name ? `Hi, ${name}` : 'Home'}
        lede={`This week: ${weekLabel}`}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {coord ? (
          <>
            <StatTile
              label="Collected this week"
              value={formatMoney(collectedWeekCents)}
              note={collectedNote}
              tone={collectedWeekCents > 0 ? 'good' : 'plain'}
              icon={DollarSign}
            />
            <StatTile
              label="Owed across all houses"
              value={formatMoney(totalOwed)}
              note={
                unpaidCount === 0 ? (
                  'Every invoice is paid'
                ) : (
                  <>
                    {earlierOwedCents > 0 ? (
                      <span className="font-semibold text-danger-ink">
                        {formatMoney(earlierOwedCents)} past due
                      </span>
                    ) : null}
                    {earlierOwedCents > 0 && dueFridayCents > 0 ? ' · ' : null}
                    {dueFridayCents > 0 ? (
                      <span className="font-semibold text-due-ink">
                        {formatMoney(dueFridayCents)} due Friday
                      </span>
                    ) : null}
                    {earlierOwedCents === 0 && dueFridayCents === 0
                      ? `${unpaidCount} ${unpaidCount === 1 ? 'invoice' : 'invoices'} not paid yet`
                      : null}
                  </>
                )
              }
              tone={earlierOwedCents > 0 ? 'owed' : totalOwed > 0 ? 'due' : 'plain'}
              icon={AlertCircle}
              href="#/invoices"
            />
            <StatTile
              label="Open beds"
              value={beds.totalOpen === null ? '—' : beds.totalOpen}
              note={`Across all ${HOUSES.length} houses`}
              icon={BedDouble}
              href="#/beds"
            />
            <StatTile
              label="Items to review"
              value={notices.length}
              note={notices.length === 0 ? 'Nothing waiting' : 'Listed below'}
              icon={Bell}
            />
          </>
        ) : (
          <>
            <StatTile
              label="Rent due this Friday"
              value={formatMoney(dueFridayCents)}
              note={
                <>
                  <span>
                    {formatWeekdayDate(thisFri)} · {dueFridayCount}{' '}
                    {dueFridayCount === 1 ? 'invoice' : 'invoices'}
                  </span>
                  {earlierOwedCents > 0 ? (
                    <span className="block font-semibold text-danger-ink">
                      Plus {formatMoney(earlierOwedCents)} past due
                    </span>
                  ) : null}
                </>
              }
              tone={dueFridayCents > 0 ? 'due' : 'plain'}
              icon={Calendar}
              href="#/invoices"
            />
            <StatTile
              label="Collected this week"
              value={formatMoney(collectedWeekCents)}
              note={collectedNote}
              tone={collectedWeekCents > 0 ? 'good' : 'plain'}
              icon={DollarSign}
            />
            <StatTile
              label="Residents"
              value={activeResidents.length}
              note={myHouse ? `Living in House ${myHouse}` : 'Living here'}
              icon={Users}
              href="#/residents"
            />
            <StatTile
              label="Open beds"
              value={myBedInfo?.open === null || myBedInfo?.open === undefined ? '—' : myBedInfo.open}
              note={myBedInfo?.beds ? `${myBedInfo.filled} of ${myBedInfo.beds} beds filled` : 'From rent ledger'}
              icon={BedDouble}
              href="#/beds"
            />
          </>
        )}
      </div>

      {notices.length > 0 ? (
        <section aria-labelledby="notices-title">
          <h2 id="notices-title" className="mb-3 text-xl">
            {coord ? 'Items to review' : 'Needs your OK'}
          </h2>
          <div className="space-y-2">
            {notices.map((n) => (
              <div
                key={n.id}
                className={cn(
                  'flex items-start justify-between gap-3 rounded-lg border border-warn/40 bg-warn-soft/70 px-4 py-3 text-sm',
                  houseBorder(n.houseNumber)
                )}
              >
                <Link href={n.href} className="min-w-0 flex-1">
                  <p className="font-semibold text-ink underline decoration-ink/30 underline-offset-2 hover:decoration-ink">
                    {n.title}
                  </p>
                  <p className="mt-0.5 text-muted">{n.body}</p>
                </Link>
                <button
                  type="button"
                  onClick={() => dismissNotice(n.id)}
                  aria-label="Dismiss notice"
                  className="grid size-9 shrink-0 place-items-center rounded-md text-muted hover:bg-card/70 hover:text-ink cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {coord ? (
        <section aria-labelledby="houses-title">
          <h2 id="houses-title" className="mb-3 text-xl">
            Houses
          </h2>
          <ul className="overflow-hidden rounded-lg border border-line bg-card shadow-sm">
            {beds.houses.map((bh) => {
              const owed = owedByHouse.get(bh.house) ?? 0;
              const pastDue = pastDueByHouse.get(bh.house) ?? 0;
              const mgrs = managersByHouse.get(bh.house);
              const isH4 = bh.house === 4;
              return (
                <li
                  key={bh.house}
                  className={cn(
                    'flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0',
                    isH4 && 'bg-h4-soft/25'
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-semibold">
                      <span>House {bh.house}</span>
                      {isH4 ? (
                        <span className="text-xs font-semibold text-h4-ink">· Women’s intake</span>
                      ) : null}
                    </p>
                    <p className="text-sm text-muted">
                      {mgrs && mgrs.length > 0 ? mgrs.join(', ') : 'No manager yet'} ·{' '}
                      {bh.beds === null
                        ? 'Not on the rent ledger yet'
                        : `${bh.filled} of ${bh.beds} beds filled`}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p
                      className={cn(
                        'font-display text-lg leading-tight tabular-nums',
                        pastDue > 0 ? 'text-danger' : owed > 0 && 'text-due'
                      )}
                    >
                      {formatMoney(owed)}
                    </p>
                    <p
                      className={cn(
                        'text-xs font-semibold',
                        pastDue > 0 ? 'text-danger-ink' : owed > 0 ? 'text-due-ink' : 'text-ok-ink'
                      )}
                    >
                      {pastDue > 0 ? 'Past due' : owed > 0 ? 'Due Friday' : 'Nothing owed'}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="quick-title">
        <h2 id="quick-title" className="mb-3 text-xl">
          Quick actions
        </h2>
        <div className="flex flex-wrap gap-2">
          <QuickAction to="/invoices/new" label="New invoice" />
          <QuickAction to="/sheets" label="Shared Drive & Sheets" />
          <QuickAction to="/meetings/new" label="New attendance list" />
          <QuickAction to="/contracts/new" label="New contract" />
          <QuickAction to="/minutes" label="House meeting minutes" />
          <QuickAction to="/residents" label="Residents" />
          <QuickAction to="/letters?resident=0" label="Welcome letter" />
          {showVisitors ? <QuickAction to="/visitors" label="Visitors" /> : null}
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-xl">Recent invoices</h2>
        {recentInvoices.length === 0 ? (
          <Card>
            <EmptyState icon={Receipt} title="No invoices yet. Nice and quiet.">
              Add a resident, then write this week’s bill. Rent is due Friday.
            </EmptyState>
          </Card>
        ) : (
          <div className="space-y-3">
            {recentInvoices.map((inv) => {
              const urgency = invoiceRentUrgency(inv, today);
              return (
                <Link key={inv.id} href={`/invoices/${inv.id}`} className="block">
                  <Card house={inv.houseNumber} className="transition-colors hover:border-accent-deep">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs text-muted">{inv.number}</p>
                        <p className="font-semibold break-words">{inv.residentName}</p>
                        <p className="text-sm text-muted">
                          {formatInvoiceDueLabel(inv.dueDate, inv.weekStarts.length)}
                        </p>
                        {inv.recordsOnly ? (
                          <p className="mt-0.5 text-xs font-semibold text-accent-ink">
                            For records only · do not deduct from ledger
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5 text-right">
                        <p
                          className={cn(
                            'font-display text-xl tabular-nums',
                            urgency === 'past_due' && 'text-danger',
                            urgency === 'due_friday' && 'text-due'
                          )}
                        >
                          {formatMoney(inv.amountCents)}
                        </p>
                        <InvoiceStatusBadge invoice={inv} />
                      </div>
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-1 text-xl">Meeting sheets this week</h2>
        <p className="mb-3 text-sm text-muted">{weekLabel}</p>
        {weekLists.length === 0 ? (
          <Card>
            <EmptyState icon={ClipboardCheck} title="No sheets this week yet.">
              No sheets assigned for {weekLabel}.
            </EmptyState>
          </Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {weekLists.map((sheet) => (
              <Link key={sheet.id} href={`/meetings/${sheet.id}`} className="block">
                <Card className="h-full transition-colors hover:border-accent-deep">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <p className="min-w-0 font-semibold break-words">{sheet.residentName}</p>
                    <span className="shrink-0 text-xs text-muted">
                      {sheet.status === 'submitted' ? 'Turned in' : 'Open'}
                    </span>
                  </div>
                  <MeetingProgress logged={sheet.entries.length} required={sheet.requiredCount} />
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function ResidentHome() {
  const { state, access } = useStore();
  if (!access || access.kind !== 'client') return null;

  const today = todayIso();
  const myInvoices = state.invoices.filter((i) => i.residentId === access.residentId);
  const toSign = myInvoices.filter((i) => i.status === 'open');
  const unpaid = myInvoices
    .filter((i) => liveLedgerInvoiceBalance(i) > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const totalOwed = unpaid.reduce((s, i) => s + liveLedgerInvoiceBalance(i), 0);
  const nextDue = unpaid[0];
  const isLate = !!nextDue && nextDue.dueDate < today;

  const recentPayments = myInvoices
    .flatMap((i) => i.payments)
    .sort((a, b) => (b.paidDate || b.createdAt).localeCompare(a.paidDate || a.createdAt))
    .slice(0, 5);

  const openContract = state.contracts.find(
    (c) => c.residentId === access.residentId && c.status === 'open'
  );
  const openLetter = state.letters.find(
    (l) => l.residentId === access.residentId && l.status === 'open'
  );
  const mySheet = state.meetingLists.find((m) => m.residentId === access.residentId);
  const latestMinutes = state.minutes.find(
    (m) => m.houseNumber === access.houseNumber && m.lines.some((l) => l.residentId === access.residentId)
  );

  const name = firstName(access.residentName);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow={`House ${access.houseNumber}`} title={name ? `Hi, ${name}` : 'Home'} />

      <section
        className="rounded-xl border border-line bg-card p-5 shadow-md sm:p-6"
        aria-live="polite"
      >
        {totalOwed > 0 && nextDue ? (
          <>
            <p className="text-sm font-semibold text-muted">You owe</p>
            <p
              className={cn(
                'mt-1 font-display text-5xl leading-none tabular-nums',
                isLate ? 'text-danger' : 'text-due'
              )}
            >
              {formatMoney(totalOwed)}
            </p>
            <p className={cn('mt-3 text-base font-semibold', isLate ? 'text-danger-ink' : 'text-due-ink')}>
              {isLate
                ? `Past due (was due ${formatWeekdayDate(nextDue.dueDate)})`
                : nextDue.dueDate === today
                  ? 'Due today'
                  : `Due ${formatWeekdayDate(nextDue.dueDate)}`}
            </p>
            <p className="mt-1 text-sm text-muted">
              {unpaid.length === 1
                ? formatInvoiceDueLabel(nextDue.dueDate, nextDue.weekStarts.length)
                : `${unpaid.length} invoices not paid yet`}
            </p>
            <Link
              href={`/invoices/${nextDue.id}`}
              className={buttonClass('primary', 'lg', 'mt-5 w-full')}
            >
              <CreditCard className="size-5" strokeWidth={2} aria-hidden="true" />
              Pay / Upload receipt
            </Link>
          </>
        ) : (
          <>
            <div className="flex items-center gap-4">
              <span className="grid size-14 shrink-0 place-items-center rounded-full bg-ok text-ink">
                <CheckCircle2 className="size-8" strokeWidth={2} aria-hidden="true" />
              </span>
              <div>
                <p className="font-display text-2xl leading-tight">You’re all paid up</p>
                <p className="mt-1 text-sm text-muted">Nothing is due right now. Nice work.</p>
              </div>
            </div>
            <Link href="/invoices" className={buttonClass('quiet', 'lg', 'mt-5 w-full')}>
              See my invoices
            </Link>
          </>
        )}
      </section>

      {openContract ? (
        <Card className="border-danger/40">
          <p className="text-xs font-bold tracking-wide text-danger-ink uppercase">
            Needs your signature
          </p>
          <h2 className="mt-1 text-xl">Behavioral contract</h2>
          <div className="mt-4">
            <Link href={`/contracts/${openContract.id}`} className={buttonClass('primary', 'md', 'w-full')}>
              Read and sign
            </Link>
          </div>
        </Card>
      ) : null}

      {openLetter ? (
        <Card className="border-danger/40">
          <p className="text-xs font-bold tracking-wide text-danger-ink uppercase">
            Needs your signature
          </p>
          <h2 className="mt-1 text-xl">Welcome letter</h2>
          <div className="mt-4">
            <Link href={`/letters/${openLetter.id}`} className={buttonClass('primary', 'md', 'w-full')}>
              Read and sign
            </Link>
          </div>
        </Card>
      ) : null}

      {toSign.length === 0 ? (
        <Card>
          <h2 className="text-xl">Nothing to sign</h2>
          <p className="mt-1 text-sm text-muted">When a new invoice is ready, it will show up here.</p>
        </Card>
      ) : (
        toSign.map((inv) => (
          <Card key={inv.id} className="border-danger/40">
            <p className="text-xs font-bold tracking-wide text-danger-ink uppercase">
              Needs your signature
            </p>
            <h2 className="mt-1 text-xl">{formatInvoiceDueLabel(inv.dueDate, inv.weekStarts.length)}</h2>
            <p className="mt-1 font-display text-3xl tabular-nums">{formatMoney(inv.amountCents)}</p>
            <div className="mt-4">
              <Link href={`/invoices/${inv.id}`} className={buttonClass('primary', 'md', 'w-full')}>
                Review and sign
              </Link>
            </div>
          </Card>
        ))
      )}

      <div className="flex flex-wrap gap-2">
        {mySheet ? <QuickAction to={`/meetings/${mySheet.id}`} label="Open attendance list" /> : null}
        {latestMinutes ? (
          <QuickAction to={`/minutes/${latestMinutes.id}`} label="House meeting check-in" />
        ) : null}
        <QuickAction to="/visitors" label="Ask to have a visitor" />
      </div>

      <section aria-labelledby="payments-title">
        <h2 id="payments-title" className="mb-3 text-xl">
          Recent payments
        </h2>
        {recentPayments.length === 0 ? (
          <Card>
            <EmptyState icon={Calendar} title="No payments yet.">
              After you pay, your payments show up here.
            </EmptyState>
          </Card>
        ) : (
          <ul className="overflow-hidden rounded-lg border border-line bg-card shadow-sm">
            {recentPayments.map((p) => (
              <li key={p.id} className="border-b border-line last:border-b-0">
                <Link
                  href={`/invoices/${p.invoiceId}`}
                  className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-page"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ok-soft text-ok-ink">
                    <CheckCircle2 className="size-5" strokeWidth={2} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{p.method || 'Payment'}</span>
                    <span className="block text-xs text-muted">
                      {p.paidDate ? formatMediumDate(p.paidDate) : formatTimestamp(p.createdAt)}
                    </span>
                  </span>
                  <span className="shrink-0 font-display text-lg tabular-nums">
                    {formatMoney(p.amountCents)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-center text-sm font-semibold text-accent-ink">
          Be the change you seek.
        </p>
      </section>
    </div>
  );
}
