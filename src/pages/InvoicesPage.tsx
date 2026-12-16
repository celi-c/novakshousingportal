import React, { useMemo, useState } from 'react';
import { Printer, Trash2, Upload } from 'lucide-react';
import { SignatureDisplay, SignaturePad } from '../components/SignaturePad';
import {
  Banner,
  Button,
  Card,
  CheckboxRow,
  ConfirmBox,
  EmptyState,
  Field,
  InvoiceStatusBadge,
  PageHeader,
  PrintLogo,
  ShareInviteCard,
  SquarePayBlock,
  buttonClass,
  inputClass,
} from '../components/ui';
import {
  INVOICE_FILTERS,
  INVOICE_STATUS_LABEL,
  ORG,
  PAYMENT_METHODS,
  STANDARD_DISCOUNTS,
  discountLabel,
} from '../lib/constants';
import {
  addDays,
  cn,
  effectiveInvoiceStatus,
  formatDiscount,
  formatMediumDate,
  formatMoney,
  formatShortDate,
  formatTimestamp,
  invoiceBalance,
  isCoordinator,
  mondayOf,
  todayIso,
} from '../lib/format';
import { Link, navigate } from '../lib/router';
import { useStore } from '../lib/store';
import type { DiscountKind, InvoiceDiscount, InvoiceStatus } from '../lib/types';

export function InvoicesListPage() {
  const { state, access } = useStore();
  const [filter, setFilter] = useState<'current' | InvoiceStatus>('current');
  if (!access) return null;

  const isAdmin = access.kind === 'admin';
  const coord = isCoordinator(access);
  const myHouse = isAdmin && !coord ? access.profile.houseNumber : null;
  const today = todayIso();

  const all = state.invoices.filter((inv) => {
    if (!isAdmin) return inv.residentId === access.residentId;
    return myHouse === null ? true : inv.houseNumber === myHouse;
  });

  const shown = all.filter((inv) => {
    if (filter === 'current') return inv.status !== 'carried';
    if (filter === 'overdue') return effectiveInvoiceStatus(inv, today) === 'overdue';
    return inv.status === filter;
  });

  const carriedHidden = filter === 'current' ? all.length - shown.length : 0;

  const groups: { label: string; items: typeof shown }[] = [];
  for (const inv of shown) {
    const last = groups[groups.length - 1];
    if (last && last.label === inv.periodLabel) last.items.push(inv);
    else groups.push({ label: inv.periodLabel, items: [inv] });
  }

  return (
    <div>
      <PageHeader
        eyebrow="Ledger"
        title="Invoices"
        lede={
          isAdmin
            ? 'Only you can create these. Residents can view and sign theirs.'
            : 'Review what you owe, then sign.'
        }
        action={
          isAdmin ? (
            <Link href="/invoices/new" className={buttonClass()}>
              New invoice
            </Link>
          ) : (
            <Link href={`/residents/${access.residentId}/master-invoice`} className={buttonClass('quiet')}>
              Master invoice
            </Link>
          )
        }
      />

      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {INVOICE_FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            className={cn(
              'min-h-11 shrink-0 rounded-full px-3 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap',
              filter === f
                ? 'bg-accent text-on-accent'
                : 'border border-line bg-card text-muted hover:text-ink'
            )}
          >
            {f === 'current' ? 'Current' : INVOICE_STATUS_LABEL[f]}
          </button>
        ))}
      </div>

      {isAdmin ? (
        <p className="mb-4 text-sm text-muted">
          Bills for people who moved out are under{' '}
          <Link href="/invoices/back-rent" className="font-semibold text-ink underline underline-offset-2">
            Back rent invoices
          </Link>
          .
        </p>
      ) : null}

      {shown.length === 0 ? (
        <Card>
          <EmptyState
            title={all.length === 0 ? 'No invoices yet. Nice and quiet.' : 'Nothing in this view.'}
          >
            {all.length === 0
              ? isAdmin
                ? 'Bills show up here once they are written.'
                : 'When a bill is ready for you, it shows up here.'
              : isAdmin
                ? 'No invoices in this view yet.'
                : 'You don’t have an invoice in this view.'}
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.label}>
              <h2 className="mb-2 text-xl">{g.label}</h2>
              <div className="space-y-3">
                {g.items.map((inv) => (
                  <Link key={inv.id} href={`/invoices/${inv.id}`} className="block">
                    <Card house={inv.houseNumber} className="transition-colors hover:border-accent-deep">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs text-muted">{inv.number}</p>
                          <p className="truncate font-semibold">{inv.residentName}</p>
                          <p className="text-sm text-muted">
                            {inv.dueDate ? `Due ${formatMediumDate(inv.dueDate)}` : 'Due Friday'}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5 text-right">
                          <p className="font-display text-xl tabular-nums">
                            {formatMoney(inv.amountCents)}
                          </p>
                          <InvoiceStatusBadge invoice={inv} />
                        </div>
                      </div>
                    </Card>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {carriedHidden > 0 ? (
        <p className="mt-4 text-sm text-muted">
          {carriedHidden === 1
            ? '1 carried-forward invoice is under '
            : `${carriedHidden} carried-forward invoices are under `}
          <button
            type="button"
            className="font-semibold text-ink underline underline-offset-2 cursor-pointer"
            onClick={() => setFilter('carried')}
          >
            Carried forward
          </button>
          .
        </p>
      ) : null}
    </div>
  );
}

interface WeekDiscountDraft {
  php_cash: boolean;
  redemption_clean: boolean;
  aa_quarter: boolean;
  aa_final_week: boolean;
  other: boolean;
  otherText: string;
  otherNote: string;
}

const emptyDraft: WeekDiscountDraft = {
  php_cash: false,
  redemption_clean: false,
  aa_quarter: false,
  aa_final_week: false,
  other: false,
  otherText: '',
  otherNote: '',
};

export function NewInvoicePage({ initialResidentId }: { initialResidentId?: number }) {
  const { state, access, createInvoice } = useStore();
  const isAdmin = access?.kind === 'admin';
  const coord = isCoordinator(access);
  const myHouse = isAdmin && !coord ? access.profile.houseNumber : null;
  const residents = isAdmin
    ? state.residents.filter(
        (r) => r.status === 'active' && (myHouse === null || r.houseNumber === myHouse)
      )
    : [];

  const defaultRes = residents.find((r) => r.id === initialResidentId) ?? residents[0];
  const [residentId, setResidentId] = useState(defaultRes?.id ?? 0);
  const [rateText, setRateText] = useState(
    String(((defaultRes?.weeklyRentCents ?? ORG.weeklyRentCents) / 100).toFixed(0))
  );
  const [firstWeek, setFirstWeek] = useState(() => mondayOf());
  const [weekCount, setWeekCount] = useState(1);
  const [dueDate, setDueDate] = useState(() => addDays(mondayOf(), 4));
  const [pastDueText, setPastDueText] = useState('');
  const [notes, setNotes] = useState('');
  const [drafts, setDrafts] = useState<Record<string, WeekDiscountDraft>>({});
  const [error, setError] = useState<string | null>(null);

  const weekStarts = useMemo(
    () => Array.from({ length: weekCount }, (_, i) => addDays(firstWeek, i * 7)),
    [firstWeek, weekCount]
  );

  if (!isAdmin) {
    return <Banner tone="error">Only staff can create invoices.</Banner>;
  }

  const rateCents = Math.max(0, Math.round((Number(rateText) || 0) * 100));
  const pastDueCents = Math.max(0, Math.round((Number(pastDueText) || 0) * 100));

  function updateDraft(ws: string, patch: Partial<WeekDiscountDraft>) {
    setDrafts((prev) => ({ ...prev, [ws]: { ...(prev[ws] ?? emptyDraft), ...patch } }));
  }

  function handleResidentChange(id: number) {
    setResidentId(id);
    const r = residents.find((x) => x.id === id);
    if (r) setRateText((r.weeklyRentCents / 100).toFixed(0));
  }

  function collectDiscounts(): { discounts: InvoiceDiscount[]; totalCents: number; error: string | null } {
    const out: InvoiceDiscount[] = [];
    for (let i = 0; i < weekStarts.length; i++) {
      const ws = weekStarts[i];
      const d = drafts[ws] ?? emptyDraft;
      let weekDisc = 0;
      for (const sd of STANDARD_DISCOUNTS) {
        if (d[sd.kind]) {
          out.push({ week: i, kind: sd.kind, cents: sd.cents });
          weekDisc += sd.cents;
        }
      }
      if (d.other) {
        const c = Math.round(Number(d.otherText) * 100);
        if (!Number.isFinite(c) || c <= 0) {
          return { discounts: out, totalCents: 0, error: `Enter the other approved amount for week of ${formatShortDate(ws)}.` };
        }
        if (d.otherNote.trim().length < 2) {
          return { discounts: out, totalCents: 0, error: `Write who approved the other amount for week of ${formatShortDate(ws)}.` };
        }
        out.push({ week: i, kind: 'other', cents: c, note: d.otherNote.trim() });
        weekDisc += c;
      }
      if (weekDisc > rateCents) {
        return {
          discounts: out,
          totalCents: 0,
          error: `Discounts on the week of ${formatShortDate(ws)} exceed the weekly rent.`,
        };
      }
    }
    return { discounts: out, totalCents: out.reduce((s, x) => s + x.cents, 0), error: null };
  }

  const calc = collectDiscounts();
  const totalCents = Math.max(0, weekStarts.length * rateCents - calc.totalCents + pastDueCents);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!residentId) {
      setError('Choose a resident.');
      return;
    }
    if (calc.error) {
      setError(calc.error);
      return;
    }
    const inv = createInvoice({
      residentId,
      weekStarts,
      dueDate,
      rateCents,
      discounts: calc.discounts,
      pastDueCents,
      notes,
    });
    navigate(`/invoices/${inv.id}`);
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-5">
      <PageHeader
        eyebrow="New bill"
        title="New invoice"
        lede="Pick the resident, the weeks, and any approved discounts. Rent is due Friday."
      />

      {residents.length === 0 ? (
        <Card>
          <p className="text-sm">Add a resident before writing an invoice.</p>
          <Link href="/residents" className={buttonClass('primary', 'md', 'mt-3')}>
            Add a resident
          </Link>
        </Card>
      ) : (
        <>
          <Card className="space-y-4">
            <Field label="Resident">
              <select
                className={inputClass}
                value={residentId}
                onChange={(e) => handleResidentChange(Number(e.target.value))}
                required
              >
                {residents.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.displayName} · House {r.houseNumber}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="First Monday">
                <input
                  className={inputClass}
                  type="date"
                  value={firstWeek}
                  onChange={(e) => {
                    const m = mondayOf(e.target.value);
                    setFirstWeek(m);
                    setDueDate(addDays(m, 4));
                  }}
                  required
                />
              </Field>
              <Field label="Number of weeks">
                <select
                  className={inputClass}
                  value={weekCount}
                  onChange={(e) => setWeekCount(Number(e.target.value))}
                >
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? 'week' : 'weeks'}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Weekly rent ($)">
                <input
                  className={inputClass}
                  type="number"
                  min={0}
                  step="0.01"
                  value={rateText}
                  onChange={(e) => setRateText(e.target.value)}
                  required
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Due date">
                <input
                  className={inputClass}
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  required
                />
              </Field>
              <Field label="Past due carried in ($)" hint="Optional. Adds to this invoice total.">
                <input
                  className={inputClass}
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="0.00"
                  value={pastDueText}
                  onChange={(e) => setPastDueText(e.target.value)}
                />
              </Field>
            </div>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-xl">Weeks and discounts</h2>
            <ul className="space-y-3">
              {weekStarts.map((ws) => {
                const d = drafts[ws] ?? emptyDraft;
                const weekDisc =
                  STANDARD_DISCOUNTS.reduce((s, sd) => s + (d[sd.kind] ? sd.cents : 0), 0) +
                  (d.other && Number(d.otherText) > 0 ? Math.round(Number(d.otherText) * 100) : 0);
                const weekNet = Math.max(0, rateCents - weekDisc);
                return (
                  <li key={ws} className="rounded-md border border-line bg-page p-3 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold">
                          {formatShortDate(ws)} – {formatShortDate(addDays(ws, 6))}
                        </p>
                        <p className="text-xs text-muted">
                          Rate {formatMoney(rateCents)}
                          {weekDisc > 0 ? ` · discounts ${formatDiscount(weekDisc)}` : ''}
                        </p>
                      </div>
                      <p className="font-display text-lg tabular-nums">{formatMoney(weekNet)}</p>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {STANDARD_DISCOUNTS.map((sd) => {
                        const on = d[sd.kind];
                        return (
                          <label
                            key={sd.kind}
                            className={cn(
                              'flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm',
                              on ? 'border-accent-deep bg-accent-soft' : 'border-line bg-card'
                            )}
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                className="size-4 accent-[rgb(var(--accent-deep))]"
                                checked={on}
                                onChange={(e) =>
                                  updateDraft(ws, { [sd.kind as DiscountKind]: e.target.checked })
                                }
                              />
                              <span>{sd.label}</span>
                            </span>
                            <span className="text-xs font-semibold tabular-nums text-muted">
                              {formatDiscount(sd.cents)}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    <label
                      className={cn(
                        'flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm',
                        d.other ? 'border-accent-deep bg-accent-soft' : 'border-line bg-card'
                      )}
                    >
                      <input
                        type="checkbox"
                        className="size-4 accent-[rgb(var(--accent-deep))]"
                        checked={d.other}
                        onChange={(e) => updateDraft(ws, { other: e.target.checked })}
                      />
                      <span>Other approved amount</span>
                    </label>
                    {d.other ? (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          className={inputClass}
                          type="number"
                          min={0}
                          step="0.01"
                          placeholder="Amount ($)"
                          value={d.otherText}
                          onChange={(e) => updateDraft(ws, { otherText: e.target.value })}
                        />
                        <input
                          className={inputClass}
                          placeholder="Who approved it or reason"
                          value={d.otherNote}
                          onChange={(e) => updateDraft(ws, { otherNote: e.target.value })}
                        />
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card className="space-y-4">
            <Field label="Note (optional)">
              <textarea
                className={`${inputClass} py-2`}
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Shown on the invoice"
              />
            </Field>
            <div className="flex items-center justify-between border-t border-line pt-3">
              <span className="text-sm font-semibold text-muted">Invoice total</span>
              <span className="font-display text-3xl tabular-nums">{formatMoney(totalCents)}</span>
            </div>
          </Card>

          {error ? <Banner tone="error">{error}</Banner> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit">Create invoice</Button>
            <Link href="/invoices" className={buttonClass('quiet')}>
              Cancel
            </Link>
          </div>
        </>
      )}
    </form>
  );
}

export function InvoiceDetailPage({ id }: { id: number }) {
  const {
    state,
    access,
    signInvoice,
    addInvoicePayment,
    removeInvoicePayment,
    setInvoiceStatus,
    setInvoiceUnableNote,
    setInvoicePastDue,
  } = useStore();

  const inv = state.invoices.find((i) => i.id === id);
  const [signName, setSignName] = useState('');
  const [sigData, setSigData] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  const [signErr, setSignErr] = useState<string | null>(null);

  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Square');
  const [payNote, setPayNote] = useState('');
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [proofName, setProofName] = useState<string | null>(null);
  const [payErr, setPayErr] = useState<string | null>(null);

  const [unableOpen, setUnableOpen] = useState(false);
  const [unableText, setUnableText] = useState(inv?.unableNote ?? '');
  const [pastDueOpen, setPastDueOpen] = useState(false);
  const [pastDueText, setPastDueText] = useState(inv ? (inv.pastDueCents / 100).toFixed(2) : '');
  const [voidConfirm, setVoidConfirm] = useState(false);

  if (!access) return null;
  if (!inv) return <Banner tone="error">Invoice not found.</Banner>;

  const isAdmin = access.kind === 'admin';
  const resident = state.residents.find((r) => r.id === inv.residentId);
  const bal = invoiceBalance(inv);
  const effectiveName = signName || (access.kind === 'client' ? access.residentName : '');
  const closed = inv.status === 'void' || inv.status === 'carried';
  const canSign = access.kind === 'client' && inv.status === 'open';

  function handleSign() {
    setSignErr(null);
    if (!sigData) {
      setSignErr('Draw your signature, or use your name.');
      return;
    }
    if (!agree) {
      setSignErr('Check the box so we know you have read the amount.');
      return;
    }
    signInvoice(inv!.id, effectiveName.trim() || inv!.residentName, sigData);
  }

  function handleProofFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setProofName(file.name);
    const reader = new FileReader();
    reader.onload = () => setProofUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  }

  function handleAddPayment(e: React.FormEvent) {
    e.preventDefault();
    setPayErr(null);
    const cents = Math.round(Number(payAmount) * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      setPayErr('Enter an amount greater than $0.');
      return;
    }
    addInvoicePayment(inv!.id, {
      amountCents: cents,
      method: payMethod,
      note: payNote,
      proofDataUrl: proofUrl,
      proofName,
    });
    setPayAmount('');
    setPayNote('');
    setProofUrl(null);
    setProofName(null);
  }

  return (
    <article className="mx-auto max-w-2xl space-y-4">
      <div className="no-print flex flex-wrap gap-2">
        <Link href="/invoices" className={buttonClass('quiet', 'sm')}>
          All invoices
        </Link>
        <Button tone="quiet" size="sm" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          Export PDF / Print
        </Button>
        {isAdmin && inv.status !== 'void' ? (
          <>
            <Button tone="quiet" size="sm" onClick={() => setPastDueOpen((v) => !v)}>
              Edit past due
            </Button>
            {inv.status !== 'carried' ? (
              <Button tone="quiet" size="sm" onClick={() => setInvoiceStatus(inv.id, 'carried')}>
                Mark carried forward
              </Button>
            ) : null}
            <Button tone="danger" size="sm" onClick={() => setVoidConfirm(true)}>
              Void
            </Button>
          </>
        ) : null}
        {isAdmin && inv.status === 'void' ? (
          <Button tone="quiet" size="sm" onClick={() => setInvoiceStatus(inv.id, 'open')}>
            Unvoid
          </Button>
        ) : null}
      </div>

      {voidConfirm ? (
        <ConfirmBox
          question="Void this invoice? It stays on record in the audit log."
          confirmLabel="Void invoice"
          onConfirm={() => {
            setInvoiceStatus(inv.id, 'void');
            setVoidConfirm(false);
          }}
          onCancel={() => setVoidConfirm(false)}
        />
      ) : null}

      {pastDueOpen && isAdmin ? (
        <Card className="no-print space-y-3">
          <Field label="Past due amount ($)">
            <input
              className={inputClass}
              type="number"
              min={0}
              step="0.01"
              value={pastDueText}
              onChange={(e) => setPastDueText(e.target.value)}
            />
          </Field>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                setInvoicePastDue(inv.id, Math.round((Number(pastDueText) || 0) * 100));
                setPastDueOpen(false);
              }}
            >
              Save
            </Button>
            <Button tone="quiet" size="sm" onClick={() => setPastDueOpen(false)}>
              Cancel
            </Button>
          </div>
        </Card>
      ) : null}

      {isAdmin && resident && !closed ? (
        <ShareInviteCard code={resident.claimCode} next={`/invoices/${inv.id}`} label="Share invoice" />
      ) : null}

      <div className="rounded-lg border border-line bg-card p-5 shadow-sm print:border-0 print:shadow-none">
        <div className="flex items-start justify-between gap-4 border-b border-line pb-4">
          <div>
            <PrintLogo className="h-20" />
            <p className="mt-2 text-xs text-muted">{ORG.legal}</p>
            <p className="text-xs text-muted">
              {ORG.street}, {ORG.city}
            </p>
          </div>
          <div className="text-right">
            <p className="font-display text-2xl leading-none">Invoice</p>
            <p className="mt-2 text-sm text-muted">{inv.number}</p>
            <div className="mt-2 flex justify-end">
              <InvoiceStatusBadge invoice={inv} />
            </div>
          </div>
        </div>

        <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">Bill to</p>
            <p className="mt-1 font-semibold">{inv.residentName}</p>
            <p className="text-muted">Novak’s House {inv.houseNumber}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">Period</p>
            <p className="mt-1 font-semibold">{inv.periodLabel}</p>
            <p className="text-muted">Due {formatMediumDate(inv.dueDate)}</p>
          </div>
        </div>

        <table className="mt-5 w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted uppercase">
              <th className="py-2 font-semibold">Line item</th>
              <th className="py-2 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {inv.weekStarts.map((ws, idx) => {
              const weekDiscounts = inv.discounts.filter((d) => d.week === idx);
              return (
                <React.Fragment key={ws}>
                  <tr>
                    <td className="py-2.5">
                      Weekly rent ({formatShortDate(ws)} – {formatShortDate(addDays(ws, 6))})
                    </td>
                    <td className="py-2.5 text-right tabular-nums">{formatMoney(inv.rateCents)}</td>
                  </tr>
                  {weekDiscounts.map((d, di) => (
                    <tr key={`${ws}-${di}`} className="text-ok-ink">
                      <td className="py-1.5 pl-4 text-xs">{discountLabel(d.kind, d.note)}</td>
                      <td className="py-1.5 text-right text-xs tabular-nums">
                        {formatDiscount(d.cents)}
                      </td>
                    </tr>
                  ))}
                </React.Fragment>
              );
            })}
            {inv.pastDueCents > 0 ? (
              <tr>
                <td className="py-2.5 font-medium text-danger-ink">Past due balance carried in</td>
                <td className="py-2.5 text-right tabular-nums text-danger-ink">
                  {formatMoney(inv.pastDueCents)}
                </td>
              </tr>
            ) : null}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-ink font-semibold">
              <td className="pt-3">Total</td>
              <td className="pt-3 text-right tabular-nums">{formatMoney(inv.amountCents)}</td>
            </tr>
            {inv.paidCents > 0 ? (
              <tr className="text-ok-ink">
                <td className="pt-1">Paid</td>
                <td className="pt-1 text-right tabular-nums">{formatDiscount(inv.paidCents)}</td>
              </tr>
            ) : null}
            <tr>
              <td className="pt-2 font-display text-lg">Balance due</td>
              <td
                className={cn(
                  'pt-2 text-right font-display text-2xl tabular-nums',
                  bal > 0 && !closed ? 'text-danger' : 'text-ok-deep'
                )}
              >
                {formatMoney(bal)}
              </td>
            </tr>
          </tfoot>
        </table>

        {inv.notes ? <p className="mt-4 text-sm text-muted">Note: {inv.notes}</p> : null}
        {inv.unableNote ? (
          <div className="mt-4 rounded-md bg-warn-soft px-3 py-2.5 text-sm text-warn-ink">
            <p className="font-semibold">Payment note</p>
            <p className="mt-0.5">{inv.unableNote}</p>
          </div>
        ) : null}

        {bal > 0 && !closed ? (
          <div className="mt-5 border-t border-line pt-4">
            <p className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">How to pay</p>
            <SquarePayBlock amount={formatMoney(bal)} />
          </div>
        ) : null}

        <SignatureDisplay
          signedName={inv.signedName}
          signedAt={inv.signedAt}
          signatureData={inv.signatureData}
        />
      </div>

      {canSign ? (
        <Card className="no-print space-y-4">
          <h2 className="text-2xl">Sign this invoice</h2>
          <p className="text-sm text-muted">
            Signing means you have seen the amount due. It does not charge a card.
          </p>
          <Field label="Name">
            <input
              className={inputClass}
              value={effectiveName}
              onChange={(e) => setSignName(e.target.value)}
            />
          </Field>
          <SignaturePad name={effectiveName} onChange={setSigData} />
          <CheckboxRow
            label={`I have reviewed this invoice for ${formatMoney(inv.amountCents)}.`}
            checked={agree}
            onChange={setAgree}
          />
          {signErr ? <Banner tone="error">{signErr}</Banner> : null}
          <Button className="w-full" onClick={handleSign}>
            Sign invoice
          </Button>
        </Card>
      ) : null}

      {!closed ? (
        <Card className="no-print space-y-4">
          <h2 className="text-xl">{isAdmin ? 'Record a payment' : 'Upload a payment receipt'}</h2>
          <form onSubmit={handleAddPayment} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount ($)">
                <input
                  className={inputClass}
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder={(bal / 100).toFixed(2)}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  required
                />
              </Field>
              <Field label="Method">
                <select
                  className={inputClass}
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Note (optional)">
              <input
                className={inputClass}
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="Receipt #, check #, or short note"
              />
            </Field>
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-dashed border-field px-3 py-2 text-sm font-semibold hover:bg-page">
              <Upload className="size-4" aria-hidden="true" />
              <span>{proofName ? `Attached: ${proofName}` : 'Attach receipt photo (optional)'}</span>
              <input type="file" accept="image/*" className="sr-only" onChange={handleProofFile} />
            </label>
            {payErr ? <Banner tone="error">{payErr}</Banner> : null}
            <Button type="submit" className="w-full sm:w-auto">
              {isAdmin ? 'Save payment' : 'Submit payment & receipt'}
            </Button>
          </form>

          {!isAdmin && bal > 0 ? (
            <div className="border-t border-line pt-3">
              <button
                type="button"
                className="text-sm font-semibold text-accent-ink underline underline-offset-4 cursor-pointer"
                onClick={() => {
                  setUnableText(inv.unableNote ?? '');
                  setUnableOpen((v) => !v);
                }}
              >
                {unableOpen ? 'Hide note' : "Can't pay right now? Leave a note for staff"}
              </button>
              {unableOpen ? (
                <div className="mt-3 space-y-2">
                  <textarea
                    className={`${inputClass} py-2`}
                    rows={2}
                    value={unableText}
                    onChange={(e) => setUnableText(e.target.value)}
                    placeholder="Let your coordinator know when you expect to pay"
                  />
                  <Button
                    tone="quiet"
                    size="sm"
                    onClick={() => {
                      setInvoiceUnableNote(inv.id, unableText);
                      setUnableOpen(false);
                    }}
                  >
                    Save note
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </Card>
      ) : null}

      <Card className="space-y-3">
        <h2 className="text-xl">Payments</h2>
        {inv.payments.length === 0 ? (
          <p className="text-sm text-muted">No payments recorded on this invoice yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {inv.payments.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {formatMoney(p.amountCents)} · {p.method}
                  </p>
                  <p className="text-xs text-muted">
                    {formatTimestamp(p.createdAt)} · recorded by {p.recordedBy}
                  </p>
                  {p.note ? <p className="mt-1 text-sm">{p.note}</p> : null}
                  {p.proofDataUrl ? (
                    <img
                      src={p.proofDataUrl}
                      alt={p.proofName || 'Payment receipt'}
                      className="mt-2 max-h-40 rounded border border-line object-contain"
                    />
                  ) : null}
                </div>
                {isAdmin ? (
                  <button
                    type="button"
                    aria-label="Remove payment"
                    onClick={() => removeInvoicePayment(inv.id, p.id)}
                    className="no-print grid size-10 shrink-0 place-items-center rounded-md text-muted hover:bg-danger-soft hover:text-danger-ink cursor-pointer"
                  >
                    <Trash2 className="size-4" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </article>
  );
}

export function BackRentListPage() {
  const { state, access, createBackRentInvoice } = useStore();
  const [open, setOpen] = useState(false);
  const former = state.formerResidents.filter((f) => !f.removed);
  const [formerId, setFormerId] = useState(former[0]?.id ?? 0);
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(() => addDays(todayIso(), 14));
  const [note, setNote] = useState('');

  if (!access || access.kind !== 'admin') return <Banner tone="error">Only staff can view back rent invoices.</Banner>;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const cents = Math.round(Number(amount) * 100);
    if (!formerId || !Number.isFinite(cents) || cents <= 0) return;
    const inv = createBackRentInvoice({ formerEntryId: formerId, amountCents: cents, dueDate, note });
    setOpen(false);
    navigate(`/invoices/back-rent/${inv.id}`);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Former residents"
        title="Back rent invoices"
        lede="Bills for people who have moved out."
        action={
          <Button onClick={() => setOpen((v) => !v)}>{open ? 'Close' : 'New back rent bill'}</Button>
        }
      />

      {open ? (
        <Card>
          <form onSubmit={submit} className="space-y-3">
            <Field label="Former resident">
              <select className={inputClass} value={formerId} onChange={(e) => setFormerId(Number(e.target.value))}>
                {former.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} · House {f.houseNumber}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount ($)">
                <input className={inputClass} type="number" step="0.01" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} required />
              </Field>
              <Field label="Due date">
                <input className={inputClass} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
              </Field>
            </div>
            <Field label="Note">
              <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <Button type="submit">Create back rent invoice</Button>
          </form>
        </Card>
      ) : null}

      {state.backRentInvoices.length === 0 ? (
        <Card>
          <EmptyState title="No back rent invoices yet." />
        </Card>
      ) : (
        <div className="space-y-3">
          {state.backRentInvoices.map((b) => {
            const bal = Math.max(0, b.amountCents - b.paidCents);
            return (
              <Link key={b.id} href={`/invoices/back-rent/${b.id}`} className="block">
                <Card className="transition-colors hover:border-accent-deep">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-muted">{b.number}</p>
                      <p className="font-semibold">{b.residentName}</p>
                      <p className="text-sm text-muted">House {b.houseNumber} · Due {formatMediumDate(b.dueDate)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-display text-xl tabular-nums">{formatMoney(bal)}</p>
                      <p className={cn('text-xs font-semibold', bal > 0 ? 'text-danger-ink' : 'text-ok-ink')}>
                        {bal > 0 ? 'Still owed' : 'Paid'}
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

export function BackRentDetailPage({ id }: { id: number }) {
  const { state, access, addBackRentPayment } = useStore();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('Square');
  const [note, setNote] = useState('');
  if (!access || access.kind !== 'admin') return <Banner tone="error">Only staff can view this page.</Banner>;
  const inv = state.backRentInvoices.find((b) => b.id === id);
  if (!inv) return <Banner tone="error">Back rent invoice not found.</Banner>;
  const bal = Math.max(0, inv.amountCents - inv.paidCents);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="no-print flex gap-2">
        <Link href="/invoices/back-rent" className={buttonClass('quiet', 'sm')}>
          Back rent invoices
        </Link>
        <Button tone="quiet" size="sm" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          Print / PDF
        </Button>
      </div>
      <Card className="space-y-4">
        <PrintLogo className="h-16" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-display text-2xl">Back rent invoice</p>
            <p className="text-sm text-muted">{inv.number} · {inv.residentName}</p>
          </div>
          <p className="font-display text-2xl tabular-nums">{formatMoney(bal)}</p>
        </div>
        <p className="text-sm text-muted">
          Total {formatMoney(inv.amountCents)} · Paid {formatMoney(inv.paidCents)} · Due {formatMediumDate(inv.dueDate)}
        </p>
        {inv.note ? <p className="text-sm">{inv.note}</p> : null}
        {bal > 0 ? <SquarePayBlock amount={formatMoney(bal)} /> : null}
      </Card>
      {bal > 0 ? (
        <Card className="no-print space-y-3">
          <h2 className="text-xl">Record payment</h2>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const c = Math.round(Number(amount) * 100);
              if (c > 0) {
                addBackRentPayment(inv.id, c, method, note);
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
        </Card>
      ) : null}
      <Card className="space-y-2">
        <h2 className="text-xl">Payments</h2>
        {inv.payments.length === 0 ? (
          <p className="text-sm text-muted">No payments yet.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {inv.payments.map((p) => (
              <li key={p.id} className="flex justify-between py-2">
                <span>{p.method}{p.note ? ` · ${p.note}` : ''}</span>
                <span className="font-semibold tabular-nums">{formatMoney(p.amountCents)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export function MasterInvoicePage({ residentId }: { residentId: number }) {
  const { state, access } = useStore();
  if (!access) return null;
  if (access.kind === 'client' && access.residentId !== residentId) {
    return <Banner tone="error">You can only open your own master invoice.</Banner>;
  }
  const res = state.residents.find((r) => r.id === residentId);
  if (!res) return <Banner tone="error">Resident not found.</Banner>;
  const list = state.invoices
    .filter((i) => i.residentId === residentId && i.status !== 'void')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const totalBilled = list.reduce((s, i) => s + i.amountCents, 0);
  const totalPaid = list.reduce((s, i) => s + i.paidCents, 0);
  const totalDue = list.reduce((s, i) => s + invoiceBalance(i), 0);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="no-print flex gap-2">
        <Button tone="quiet" size="sm" onClick={() => window.history.back()}>
          Back
        </Button>
        <Button tone="quiet" size="sm" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          Export PDF / Print
        </Button>
      </div>
      <Card className="space-y-4 print:border-0 print:shadow-none">
        <div className="flex items-start justify-between gap-4 border-b border-line pb-4">
          <PrintLogo className="h-16" />
          <div className="text-right">
            <p className="font-display text-2xl">Master invoice</p>
            <p className="text-sm text-muted">{res.displayName} · House {res.houseNumber}</p>
          </div>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted uppercase">
              <th className="py-2">Invoice</th>
              <th className="py-2">Period</th>
              <th className="py-2 text-right">Billed</th>
              <th className="py-2 text-right">Paid</th>
              <th className="py-2 text-right">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.map((i) => (
              <tr key={i.id}>
                <td className="py-2 font-medium">{i.number}</td>
                <td className="py-2 text-muted">{i.periodLabel}</td>
                <td className="py-2 text-right tabular-nums">{formatMoney(i.amountCents)}</td>
                <td className="py-2 text-right tabular-nums text-ok-ink">{formatMoney(i.paidCents)}</td>
                <td className="py-2 text-right tabular-nums font-semibold">{formatMoney(invoiceBalance(i))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-ink font-semibold">
              <td colSpan={2} className="pt-3">Total</td>
              <td className="pt-3 text-right tabular-nums">{formatMoney(totalBilled)}</td>
              <td className="pt-3 text-right tabular-nums text-ok-ink">{formatMoney(totalPaid)}</td>
              <td className="pt-3 text-right font-display text-xl tabular-nums">{formatMoney(totalDue)}</td>
            </tr>
          </tfoot>
        </table>
      </Card>
    </div>
  );
}
