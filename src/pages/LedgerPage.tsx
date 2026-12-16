import React, { useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import {
  Banner,
  Button,
  Card,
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
  isCoordinator,
  todayIso,
} from '../lib/format';
import { computeLedgerRow } from '../lib/ledgerCalc';
import { Link, navigate } from '../lib/router';
import { useStore } from '../lib/store';
import type { LedgerRow } from '../lib/types';

export function LedgerPage({ requestedMonth }: { requestedMonth?: string | null }) {
  const { state, access, updateLedgerRow, addLedgerRow, removeLedgerRow, startNextLedgerMonth } = useStore();
  const [inspectRowId, setInspectRowId] = useState<number | null>(null);
  const [addingHouse, setAddingHouse] = useState<number | null>(null);
  const [newLabel, setNewLabel] = useState('Open');

  if (!access || access.kind !== 'admin') {
    return <Banner tone="error">Only staff can open the rent ledger.</Banner>;
  }

  const coord = isCoordinator(access);
  const myHouse = !coord ? access.profile.houseNumber : null;
  const sortedMonths = [...state.ledgerMonths].sort((a, b) => a.month.localeCompare(b.month));
  const monthKeys = sortedMonths.map((m) => m.month);
  const currentYm = todayIso().slice(0, 7);
  const activeYm =
    requestedMonth && monthKeys.includes(requestedMonth)
      ? requestedMonth
      : monthKeys.includes(currentYm)
        ? currentYm
        : monthKeys[monthKeys.length - 1] ?? null;

  const activeMonth = sortedMonths.find((m) => m.month === activeYm) ?? null;

  // Count review items across latest month
  let unmatched = 0;
  let flags = 0;
  const latest = sortedMonths[sortedMonths.length - 1];
  if (latest) {
    for (const r of latest.rows) {
      if (myHouse !== null && r.house !== myHouse) continue;
      const comp = computeLedgerRow(r, latest.fridays);
      if (!r.crossedOut && !comp.isOpenBed && r.residentId === null) unmatched += 1;
      if (comp.mismatch || comp.unknownCells.length > 0) flags += 1;
    }
  }
  const reviewCount = unmatched + flags;

  const housesToShow = myHouse !== null ? HOUSES.filter((h) => h.id === myHouse) : HOUSES;

  const inspectedRow = activeMonth?.rows.find((r) => r.id === inspectRowId) ?? null;
  const inspectedComp =
    activeMonth && inspectedRow ? computeLedgerRow(inspectedRow, activeMonth.fridays) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Rent"
        title="Rent ledger"
        lede="The payment tracking sheet, month by month. Every cell keeps what was written on the sheet."
        action={
          <div className="flex flex-wrap gap-2">
            <Link href="/sheets" className={buttonClass('quiet')}>
              Sync Google Sheets
            </Link>
            {monthKeys.length > 0 ? (
              <>
                <Link href="/ledger/review" className={buttonClass(reviewCount > 0 ? 'primary' : 'quiet')}>
                  To review{reviewCount > 0 ? ` (${reviewCount})` : ''}
                </Link>
                {coord ? (
                  <Button
                    tone="quiet"
                    onClick={() => {
                      const ym = startNextLedgerMonth();
                      navigate(`/ledger?month=${ym}`);
                    }}
                  >
                    Start next month
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        }
      />

      {monthKeys.length === 0 ? (
        <Card className="space-y-3">
          <p className="text-sm text-muted">
            Nothing is in the ledger yet. Connect your Shared Drive or upload a Payment Tracking CSV to load your houses.
          </p>
          <Link href="/sheets" className={buttonClass('primary', 'sm')}>
            Connect Shared Drive &amp; Sheets
          </Link>
        </Card>
      ) : (
        <>
          <nav className="flex flex-wrap gap-1.5" aria-label="Months">
            {monthKeys.map((m) => (
              <Link
                key={m}
                href={`/ledger?month=${m}`}
                aria-current={m === activeYm ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center rounded-md px-3 text-sm font-semibold',
                  m === activeYm
                    ? 'bg-accent text-on-accent'
                    : 'border border-line bg-card text-ink hover:bg-page'
                )}
              >
                {formatMonth(m, 'short')}
                {monthKeys[0].slice(0, 4) !== monthKeys[monthKeys.length - 1].slice(0, 4)
                  ? ` ’${m.slice(2, 4)}`
                  : ''}
              </Link>
            ))}
          </nav>

          {activeMonth ? (
            <div className="space-y-5">
              {housesToShow.map((h) => {
                const rows = activeMonth.rows.filter((r) => r.house === h.id);
                const isH4 = h.id === 4;
                return (
                  <Card key={h.id} house={h.id} className="overflow-hidden p-0 sm:p-0">
                    <div
                      className={cn(
                        'flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3',
                        isH4 && 'bg-h4-soft/40'
                      )}
                    >
                      <div>
                        <h2 className="text-lg">
                          House {h.id}{' '}
                          <span className="text-sm font-normal text-muted">· {h.street}</span>
                        </h2>
                      </div>
                      <Button
                        tone="quiet"
                        size="sm"
                        className="min-h-9 px-2.5 text-xs"
                        onClick={() => {
                          setAddingHouse(addingHouse === h.id ? null : h.id);
                          setNewLabel('Open');
                        }}
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        Add line
                      </Button>
                    </div>

                    {addingHouse === h.id ? (
                      <div className="flex flex-wrap items-end gap-2 border-b border-line bg-page px-4 py-3">
                        <div className="min-w-44 flex-1">
                          <Field label="Line name (or “Open”)">
                            <input
                              className={inputClass}
                              value={newLabel}
                              onChange={(e) => setNewLabel(e.target.value)}
                            />
                          </Field>
                        </div>
                        <Button
                          size="sm"
                          onClick={() => {
                            const match = state.residents.find(
                              (r) =>
                                r.status === 'active' &&
                                r.displayName.toLowerCase() === newLabel.trim().toLowerCase()
                            );
                            addLedgerRow(activeMonth.month, h.id, newLabel, match?.id ?? null);
                            setAddingHouse(null);
                          }}
                        >
                          Add
                        </Button>
                      </div>
                    ) : null}

                    {rows.length === 0 ? (
                      <p className="px-4 py-4 text-sm text-muted">No lines on this month’s sheet yet.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[680px] text-sm">
                          <thead>
                            <tr className="border-b border-line bg-page/60 text-left text-xs text-muted uppercase">
                              <th className="px-3 py-2 font-semibold">Resident</th>
                              <th className="px-2 py-2 text-right font-semibold">Prior</th>
                              {activeMonth.fridays.map((fri) => (
                                <th key={fri} className="px-2 py-2 text-center font-semibold">
                                  {formatShortDate(fri)}
                                </th>
                              ))}
                              <th className="px-3 py-2 text-right font-semibold">Balance</th>
                              <th className="w-10 px-2 py-2" />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line">
                            {rows.map((r) => {
                              const comp = computeLedgerRow(r, activeMonth.fridays);
                              return (
                                <tr
                                  key={r.id}
                                  id={`ledger-row-${r.id}`}
                                  className={cn(r.crossedOut && 'bg-page/70 opacity-60')}
                                >
                                  <td className="px-3 py-2">
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        aria-label="Row name"
                                        className={cn(
                                          'w-36 rounded border border-transparent bg-transparent px-1.5 py-1 text-sm font-semibold focus:border-accent-deep focus:bg-card',
                                          r.crossedOut && 'line-through text-muted',
                                          comp.isOpenBed && 'text-muted italic font-normal'
                                        )}
                                        value={r.label}
                                        onChange={(e) =>
                                          updateLedgerRow(activeMonth.month, r.id, { label: e.target.value })
                                        }
                                      />
                                      {!r.crossedOut && !comp.isOpenBed && r.residentId === null ? (
                                        <span className="text-[11px] font-semibold text-warn-ink">
                                          Unmatched
                                        </span>
                                      ) : null}
                                    </div>
                                  </td>
                                  <td className="px-2 py-2 text-right tabular-nums text-xs text-muted">
                                    {r.priorBalanceCents === 0 ? '—' : formatMoney(r.priorBalanceCents)}
                                  </td>
                                  {activeMonth.fridays.map((fri) => {
                                    const val = r.cells[fri] ?? '';
                                    const parsed = comp.parsedByFriday[fri];
                                    return (
                                      <td key={fri} className="px-1.5 py-1.5 text-center">
                                        <input
                                          aria-label={`${r.label} ${formatShortDate(fri)}`}
                                          className={cn(
                                            'min-h-9 w-20 rounded border border-line bg-card px-1.5 text-center text-xs font-medium tabular-nums focus:border-accent-deep',
                                            parsed.kind === 'owe' && 'border-danger/50 bg-danger-soft/60 text-danger-ink',
                                            parsed.kind === 'aa' && 'bg-accent-soft/70 text-accent-ink',
                                            parsed.kind === 'scholarship' && 'bg-accent-soft/70 text-accent-ink',
                                            parsed.kind === 'ahead' && 'bg-page text-muted',
                                            parsed.kind === 'x' && 'bg-page text-muted',
                                            parsed.kind === 'unknown' && 'border-warn bg-warn-soft/70 text-warn-ink'
                                          )}
                                          value={val}
                                          onChange={(e) =>
                                            updateLedgerRow(activeMonth.month, r.id, {
                                              cells: { ...r.cells, [fri]: e.target.value },
                                            })
                                          }
                                        />
                                      </td>
                                    );
                                  })}
                                  <td className="px-3 py-2 text-right">
                                    <button
                                      type="button"
                                      onClick={() => setInspectRowId(r.id)}
                                      className={cn(
                                        'inline-flex flex-col items-end rounded px-1.5 py-0.5 text-right tabular-nums hover:bg-page cursor-pointer',
                                        comp.computedBalanceCents > 0
                                          ? 'font-semibold text-danger-ink'
                                          : 'font-semibold text-ok-ink'
                                      )}
                                    >
                                      <span>{formatMoney(comp.computedBalanceCents)}</span>
                                      {comp.mismatch ? (
                                        <span className="text-[11px] font-bold text-warn-ink">
                                          Check ({formatMoney(r.typedBalanceCents!)})
                                        </span>
                                      ) : null}
                                    </button>
                                  </td>
                                  <td className="px-2 py-2 text-right">
                                    <button
                                      type="button"
                                      aria-label="Remove row"
                                      onClick={() => removeLedgerRow(activeMonth.month, r.id)}
                                      className="grid size-8 place-items-center rounded text-muted hover:bg-danger-soft hover:text-danger-ink cursor-pointer"
                                    >
                                      <Trash2 className="size-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          ) : null}

          <details className="rounded-lg border border-line bg-card p-4 text-sm">
            <summary className="cursor-pointer font-semibold">What the marks mean</summary>
            <dl className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
              {[
                ['A number / 190 sq', 'What was paid that week (numbers with a word like check/sq count as that amount).'],
                ['0 or Empty', 'Nothing paid. Counts as a week owed once its Friday has come.'],
                ['X or -', 'Not in the house that week. No rent.'],
                ['Ahead', 'Paid ahead earlier. The week comes off the credit once its Friday has come.'],
                ['Owe or Owes', 'Nothing paid that week.'],
                ['150/40', '$150 paid plus a $40 cleaning credit.'],
                ['AA or AA450', 'Attack Addiction check covering rent.'],
                ['Sch270 / Scholarship', 'A scholarship paid ($270, or full week if unmarked). Angels and AFR work the same way.'],
                ['rehab / Treatment', 'Away at treatment. No rent.'],
                ['Other words', 'The app can’t read the box. It counts as a week with nothing paid.'],
              ].map(([k, v]) => (
                <div key={k} className="flex gap-2">
                  <dt className="w-28 shrink-0 font-medium">{k}</dt>
                  <dd className="text-muted">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-muted">
              The app works out each balance the way the sheet does: last month’s balance, plus a week
              of rent for every week charged, minus what the boxes cover. Tap a balance to see how it
              was worked out.
            </p>
          </details>
        </>
      )}

      {inspectedRow && inspectedComp && activeMonth ? (
        <RowInspectModal
          month={activeMonth.month}
          fridays={activeMonth.fridays}
          row={inspectedRow}
          onClose={() => setInspectRowId(null)}
          onUpdate={(patch) => updateLedgerRow(activeMonth.month, inspectedRow.id, patch)}
        />
      ) : null}
    </div>
  );
}

function RowInspectModal({
  month,
  fridays,
  row,
  onClose,
  onUpdate,
}: {
  month: string;
  fridays: string[];
  row: LedgerRow;
  onClose: () => void;
  onUpdate: (patch: Partial<LedgerRow>) => void;
}) {
  const { state } = useStore();
  const comp = computeLedgerRow(row, fridays);
  const [note, setNote] = useState(row.note);
  const [prior, setPrior] = useState((row.priorBalanceCents / 100).toFixed(2));
  const [typed, setTyped] = useState(
    row.typedBalanceCents === null ? '' : (row.typedBalanceCents / 100).toFixed(2)
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 fade-in" onClick={onClose}>
      <div
        role="dialog"
        aria-label={`Balance details for ${row.label}`}
        className="w-full max-w-md rounded-xl bg-card p-5 shadow-md space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-xl">{row.label}</h2>
            <p className="text-xs text-muted">House {row.house} · {formatMonth(month)}</p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="grid size-9 place-items-center rounded-md text-muted hover:bg-page cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <dl className="space-y-1.5 rounded-md bg-page p-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Prior balance</dt>
            <dd className="tabular-nums">{formatMoney(row.priorBalanceCents)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Weeks charged ({comp.chargedWeeks} × {formatMoney(row.weeklyRateCents)})</dt>
            <dd className="tabular-nums">{formatMoney(comp.chargedCents)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Covered by boxes</dt>
            <dd className="tabular-nums text-ok-ink">−{formatMoney(comp.coveredCents)}</dd>
          </div>
          <div className="flex justify-between border-t border-line pt-1.5 font-semibold">
            <dt>App balance</dt>
            <dd className="tabular-nums">{formatMoney(comp.computedBalanceCents)}</dd>
          </div>
        </dl>

        <Field label="Linked resident">
          <select
            className={inputClass}
            value={row.residentId ?? ''}
            onChange={(e) =>
              onUpdate({ residentId: e.target.value ? Number(e.target.value) : null })
            }
          >
            <option value="">Not linked</option>
            {state.residents
              .filter((r) => r.status === 'active')
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.displayName} · House {r.houseNumber}
                </option>
              ))}
          </select>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Prior balance ($)">
            <input className={inputClass} type="number" step="0.01" value={prior} onChange={(e) => setPrior(e.target.value)} />
          </Field>
          <Field label="Sheet balance ($)">
            <input className={inputClass} type="number" step="0.01" placeholder="Optional" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </Field>
        </div>

        <Field label="Note">
          <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>

        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            className="size-4 accent-[rgb(var(--accent-deep))]"
            checked={row.crossedOut}
            onChange={(e) => onUpdate({ crossedOut: e.target.checked })}
          />
          <span>Crossed out (person left, not counted as a filled bed)</span>
        </label>

        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              onUpdate({
                note,
                priorBalanceCents: Math.round((Number(prior) || 0) * 100),
                typedBalanceCents: typed.trim() === '' ? null : Math.round(Number(typed) * 100),
                looksRight: true,
              });
              onClose();
            }}
          >
            Save
          </Button>
          <Button tone="quiet" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}

export function LedgerReviewPage() {
  const { state, access, updateLedgerRow } = useStore();
  if (!access || access.kind !== 'admin') return <Banner tone="error">Only staff can open this page.</Banner>;
  const sorted = [...state.ledgerMonths].sort((a, b) => a.month.localeCompare(b.month));
  const latest = sorted[sorted.length - 1];
  if (!latest) return <Banner tone="warn">No ledger months loaded yet.</Banner>;

  const coord = isCoordinator(access);
  const myHouse = !coord ? access.profile.houseNumber : null;
  const rows = latest.rows.filter((r) => myHouse === null || r.house === myHouse);

  const items = rows
    .map((r) => ({ row: r, comp: computeLedgerRow(r, latest.fridays) }))
    .filter(
      ({ row, comp }) =>
        (!row.crossedOut && !comp.isOpenBed && row.residentId === null) ||
        comp.mismatch ||
        comp.unknownCells.length > 0
    );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={formatMonth(latest.month)}
        title="Ledger to review"
        lede="Unmatched names and lines where the sheet’s typed balance differs from the app’s total."
        action={
          <Link href="/ledger" className={buttonClass('quiet')}>
            Back to ledger
          </Link>
        }
      />

      {items.length === 0 ? (
        <Card>
          <EmptyState icon={Check} title="Everything matches.">
            No unmatched names or flagged lines on the {formatMonth(latest.month)} sheet.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map(({ row, comp }) => (
            <Card key={row.id} house={row.house} className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{row.label}</p>
                  <p className="text-sm text-muted">House {row.house}</p>
                </div>
                <div className="text-right text-sm">
                  <p className="font-semibold tabular-nums">App: {formatMoney(comp.computedBalanceCents)}</p>
                  {row.typedBalanceCents !== null ? (
                    <p className="text-xs text-muted tabular-nums">
                      Sheet: {formatMoney(row.typedBalanceCents)}
                    </p>
                  ) : null}
                </div>
              </div>
              {row.residentId === null && !comp.isOpenBed ? (
                <Field label="Link to resident">
                  <select
                    className={inputClass}
                    value=""
                    onChange={(e) => {
                      if (e.target.value) {
                        updateLedgerRow(latest.month, row.id, { residentId: Number(e.target.value) });
                      }
                    }}
                  >
                    <option value="">Choose a resident…</option>
                    {state.residents
                      .filter((r) => r.status === 'active')
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.displayName} · House {r.houseNumber}
                        </option>
                      ))}
                  </select>
                </Field>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {comp.mismatch ? (
                  <Button
                    size="sm"
                    onClick={() => updateLedgerRow(latest.month, row.id, { looksRight: true })}
                  >
                    Looks right
                  </Button>
                ) : null}
                <Link href={`/ledger?month=${latest.month}`} className={buttonClass('quiet', 'sm')}>
                  Open on sheet
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
