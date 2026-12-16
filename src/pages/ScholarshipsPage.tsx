import React, { useState } from 'react';
import {
  Banner,
  Button,
  Card,
  ConfirmBox,
  EmptyState,
  Field,
  MiniStat,
  PageHeader,
  buttonClass,
  inputClass,
} from '../components/ui';
import { SCHOLARSHIP_STATUSES, SCHOLARSHIP_STATUS_LABEL } from '../lib/constants';
import {
  cn,
  formatMoney,
  formatShortDate,
  formatTimestamp,
  isCoordinator,
  todayIso,
} from '../lib/format';
import { Link, navigate } from '../lib/router';
import { useStore } from '../lib/store';
import type { ScholarshipApplication, ScholarshipStatus } from '../lib/types';

const STATUS_STYLE: Record<ScholarshipStatus, string> = {
  planning: 'bg-line text-muted',
  applied: 'bg-warn-soft text-warn-ink',
  approved: 'bg-ok-soft text-ok-ink',
  denied: 'bg-danger-soft text-danger-ink',
  paid: 'bg-accent text-on-accent',
};

function isFollowUpDue(app: ScholarshipApplication): boolean {
  if (!app.followUpOn) return false;
  if (app.status === 'paid' || app.status === 'denied') return false;
  return app.followUpOn <= todayIso();
}

export function ScholarshipsPage({ tab }: { tab: 'applications' | 'directory' }) {
  const { state, access, saveScholarshipSource, toggleRetireSource } = useStore();
  const [statusFilter, setStatusFilter] = useState('all');
  const [houseFilter, setHouseFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');

  const [addingSource, setAddingSource] = useState(false);
  const [sName, setSName] = useState('');
  const [sWebsite, setSWebsite] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sCovers, setSCovers] = useState('');
  const [sNotes, setSNotes] = useState('');

  if (!access || access.kind !== 'admin') {
    return <Banner tone="error">Only staff can open this page.</Banner>;
  }

  const coord = isCoordinator(access);
  const myHouse = !coord ? access.profile.houseNumber : null;
  const year = todayIso().slice(0, 4);

  const apps = state.scholarshipApps.filter((a) => (coord ? true : a.houseNumber === myHouse));
  const yearApps = apps.filter((a) => (a.appliedOn || a.createdAt).startsWith(year));

  const totals = {
    applications: yearApps.length,
    approved: yearApps.filter((a) => a.status === 'approved' || a.status === 'paid').length,
    denied: yearApps.filter((a) => a.status === 'denied').length,
    approvedCents: yearApps
      .filter((a) => a.status === 'approved' || a.status === 'paid')
      .reduce((s, a) => s + (a.amountCents ?? 0), 0),
    receivedCents: yearApps
      .filter((a) => a.status === 'paid')
      .reduce((s, a) => s + (a.amountCents ?? 0), 0),
    followUpsDue: apps.filter(isFollowUpDue).length,
  };

  const housesPresent = Array.from(new Set(apps.map((a) => a.houseNumber))).sort((a, b) => a - b);
  const shown = apps.filter(
    (a) =>
      (statusFilter === 'all' || (statusFilter === 'due' ? isFollowUpDue(a) : a.status === statusFilter)) &&
      (houseFilter === 'all' || a.houseNumber === Number(houseFilter)) &&
      (sourceFilter === 'all' || a.sourceId === Number(sourceFilter))
  );

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Rent help"
        title="Scholarships"
        lede="Outside groups that pay some weeks of a resident’s rent, and the applications you help residents make."
        action={
          <Link href="/scholarships/new" className={buttonClass()}>
            Add an application
          </Link>
        }
      />

      <nav className="grid grid-cols-2 gap-1 rounded-md border border-line bg-card p-1" aria-label="Scholarship lists">
        <Link
          href="/scholarships"
          aria-current={tab === 'applications' ? 'page' : undefined}
          className={cn(
            'flex min-h-11 items-center justify-center rounded-md px-2 text-sm font-semibold',
            tab === 'applications' ? 'bg-accent text-on-accent' : 'text-muted'
          )}
        >
          Applications
        </Link>
        <Link
          href="/scholarships?tab=directory"
          aria-current={tab === 'directory' ? 'page' : undefined}
          className={cn(
            'flex min-h-11 items-center justify-center rounded-md px-2 text-sm font-semibold',
            tab === 'directory' ? 'bg-accent text-on-accent' : 'text-muted'
          )}
        >
          Directory
        </Link>
      </nav>

      {tab === 'applications' ? (
        <div className="space-y-5">
          <section aria-label={`Totals for ${year}`}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <MiniStat label={`Applications in ${year}`} value={String(totals.applications)} />
              <MiniStat label="Approved" value={String(totals.approved)} sub="Approved or paid" />
              <MiniStat label="Denied" value={String(totals.denied)} />
              <MiniStat label="Amount approved" value={formatMoney(totals.approvedCents)} />
              <MiniStat label="Amount received" value={formatMoney(totals.receivedCents)} sub="Marked Paid" />
              <MiniStat
                label="Follow-ups due"
                value={String(totals.followUpsDue)}
                sub="Today or earlier"
                alert={totals.followUpsDue > 0}
              />
            </div>
            <p className="mt-2 text-xs text-muted">
              {coord ? 'All houses.' : 'Your house only.'} Totals are for applications from {year}.
              Follow-ups due count every year.
            </p>
          </section>

          <section className="space-y-3">
            <div className={cn('grid gap-2', coord ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
              <Field label="Status">
                <select className={inputClass} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="all">All statuses</option>
                  <option value="due">Follow-up due</option>
                  {SCHOLARSHIP_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {SCHOLARSHIP_STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
              </Field>
              {coord ? (
                <Field label="House">
                  <select className={inputClass} value={houseFilter} onChange={(e) => setHouseFilter(e.target.value)}>
                    <option value="all">All houses</option>
                    {housesPresent.map((h) => (
                      <option key={h} value={h}>
                        House {h}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : null}
              <Field label="Scholarship">
                <select className={inputClass} value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                  <option value="all">All groups</option>
                  {state.scholarshipSources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {shown.length === 0 ? (
              <Card>
                <EmptyState title="No applications match." />
              </Card>
            ) : (
              <div className="space-y-3">
                {shown.map((a) => {
                  const src = state.scholarshipSources.find((s) => s.id === a.sourceId);
                  const due = isFollowUpDue(a);
                  return (
                    <Link key={a.id} href={`/scholarships/${a.id}`} className="block">
                      <Card house={a.houseNumber} className="transition-colors hover:border-accent-deep">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-semibold">
                              {a.residentName}{' '}
                              <span className="text-sm font-normal text-muted">· House {a.houseNumber}</span>
                            </p>
                            <p className="text-sm text-muted">{src?.name ?? 'Scholarship'}</p>
                            <p className="mt-1 text-xs text-muted">
                              {a.appliedOn ? `Applied ${formatShortDate(a.appliedOn)}` : 'No date applied yet'}
                              {a.amountCents !== null ? ` · ${formatMoney(a.amountCents)} approved` : ''}
                              {a.coversText ? ` · ${a.coversText}` : ''}
                            </p>
                            {due ? (
                              <p className="mt-1 text-xs font-semibold text-danger-ink">
                                Follow-up due {formatShortDate(a.followUpOn)}
                              </p>
                            ) : null}
                          </div>
                          <span className={cn('shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold', STATUS_STYLE[a.status])}>
                            {SCHOLARSHIP_STATUS_LABEL[a.status]}
                          </span>
                        </div>
                      </Card>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button tone="quiet" onClick={() => setAddingSource((v) => !v)}>
              {addingSource ? 'Close' : 'Add organization'}
            </Button>
          </div>
          {addingSource ? (
            <Card>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!sName.trim()) return;
                  saveScholarshipSource({ name: sName, website: sWebsite, phone: sPhone, email: sEmail, covers: sCovers, notes: sNotes });
                  setSName('');
                  setSWebsite('');
                  setSPhone('');
                  setSEmail('');
                  setSCovers('');
                  setSNotes('');
                  setAddingSource(false);
                }}
              >
                <Field label="Organization name">
                  <input className={inputClass} value={sName} onChange={(e) => setSName(e.target.value)} required />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Phone">
                    <input className={inputClass} value={sPhone} onChange={(e) => setSPhone(e.target.value)} />
                  </Field>
                  <Field label="Email">
                    <input className={inputClass} value={sEmail} onChange={(e) => setSEmail(e.target.value)} />
                  </Field>
                </div>
                <Field label="Website">
                  <input className={inputClass} value={sWebsite} onChange={(e) => setSWebsite(e.target.value)} placeholder="https://…" />
                </Field>
                <Field label="What they cover">
                  <input className={inputClass} value={sCovers} onChange={(e) => setSCovers(e.target.value)} />
                </Field>
                <Field label="Notes">
                  <textarea className={`${inputClass} py-2`} rows={2} value={sNotes} onChange={(e) => setSNotes(e.target.value)} />
                </Field>
                <Button type="submit">Save organization</Button>
              </form>
            </Card>
          ) : null}

          <div className="space-y-3">
            {state.scholarshipSources.map((s) => (
              <Card key={s.id} className={cn('space-y-1.5 text-sm', s.retired && 'opacity-60')}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {s.name}
                      {s.retired ? ' (retired)' : ''}
                    </p>
                    {s.covers ? <p className="text-muted">{s.covers}</p> : null}
                  </div>
                  <Button tone="quiet" size="sm" onClick={() => toggleRetireSource(s.id)}>
                    {s.retired ? 'Restore' : 'Retire'}
                  </Button>
                </div>
                <p className="text-xs text-muted">
                  {[s.phone, s.email].filter(Boolean).join(' · ')}
                </p>
                {s.website ? (
                  <a href={s.website} target="_blank" rel="noopener noreferrer" className="text-xs break-all text-accent-ink underline">
                    {s.website}
                  </a>
                ) : null}
                {s.notes ? <p className="pt-1 text-muted">{s.notes}</p> : null}
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function ScholarshipDetailPage({ idParam }: { idParam: string }) {
  const { state, access, saveScholarshipApp, markScholarshipFollowedUp, removeScholarshipApp } = useStore();
  const isNew = idParam === 'new';
  const existing = isNew ? null : state.scholarshipApps.find((a) => a.id === Number(idParam)) ?? null;

  const coord = isCoordinator(access);
  const myHouse = access?.kind === 'admin' && !coord ? access.profile.houseNumber : null;
  const residents = state.residents.filter((r) => r.status === 'active' && (myHouse === null || r.houseNumber === myHouse));

  const [residentId, setResidentId] = useState(existing?.residentId ?? residents[0]?.id ?? 0);
  const [sourceId, setSourceId] = useState(existing?.sourceId ?? state.scholarshipSources[0]?.id ?? 0);
  const [status, setStatus] = useState<ScholarshipStatus>(existing?.status ?? 'planning');
  const [appliedOn, setAppliedOn] = useState(existing?.appliedOn ?? '');
  const [followUpOn, setFollowUpOn] = useState(existing?.followUpOn ?? '');
  const [decidedOn, setDecidedOn] = useState(existing?.decidedOn ?? '');
  const [amountText, setAmountText] = useState(
    existing?.amountCents != null ? (existing.amountCents / 100).toFixed(2) : ''
  );
  const [coversText, setCoversText] = useState(existing?.coversText ?? '');
  const [coversFrom, setCoversFrom] = useState(existing?.coversFrom ?? '');
  const [coversTo, setCoversTo] = useState(existing?.coversTo ?? '');
  const [denialReason, setDenialReason] = useState(existing?.denialReason ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [saved, setSaved] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  if (!access || access.kind !== 'admin') return <Banner tone="error">Only staff can open this page.</Banner>;
  if (!isNew && !existing) return <Banner tone="error">Application not found.</Banner>;

  const decided = status === 'approved' || status === 'paid' || status === 'denied';
  const approvedOrPaid = status === 'approved' || status === 'paid';
  const due = existing ? isFollowUpDue(existing) : false;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!residentId || !sourceId) return;
    const cents = amountText.trim() === '' ? null : Math.round(Number(amountText) * 100);
    const savedApp = saveScholarshipApp({
      id: existing?.id,
      residentId,
      sourceId,
      status,
      appliedOn,
      followUpOn,
      decidedOn,
      amountCents: Number.isFinite(cents as number) ? cents : null,
      coversText,
      coversFrom,
      coversTo,
      denialReason,
      notes,
    });
    if (isNew) {
      navigate(`/scholarships/${savedApp.id}`, { replace: true });
    } else {
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2000);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-4">
      <PageHeader
        eyebrow="Scholarships"
        title={existing ? existing.residentName : 'New application'}
        action={
          <Link href="/scholarships" className={buttonClass('quiet')}>
            All applications
          </Link>
        }
      />

      {existing && due && existing.followUpOn ? (
        <div className="rounded-md border border-danger/40 bg-danger-soft px-4 py-3 text-sm">
          <p className="font-semibold text-danger-ink">
            Follow-up was due {formatShortDate(existing.followUpOn)}.
          </p>
          <p className="mt-1">
            When you have checked on it, tap Done, or set a new follow-up date below and save.
          </p>
          <div className="mt-2">
            <Button
              tone="quiet"
              size="sm"
              onClick={() => {
                markScholarshipFollowedUp(existing.id);
                setFollowUpOn('');
              }}
            >
              Done, followed up
            </Button>
          </div>
        </div>
      ) : null}

      <Card className="space-y-4">
        {!existing ? (
          <Field label="Resident" hint={coord ? 'Current residents in every house.' : 'Current residents in your house.'}>
            <select className={inputClass} value={residentId} onChange={(e) => setResidentId(Number(e.target.value))} required>
              {residents.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.displayName} · House {r.houseNumber}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label="Scholarship">
          <select className={inputClass} value={sourceId} onChange={(e) => setSourceId(Number(e.target.value))} required>
            {state.scholarshipSources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.retired ? ' (retired)' : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as ScholarshipStatus)}>
            {SCHOLARSHIP_STATUSES.map((s) => (
              <option key={s} value={s}>
                {SCHOLARSHIP_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date applied" hint={status === 'planning' ? 'Leave empty until it is sent.' : undefined}>
            <input className={inputClass} type="date" value={appliedOn} onChange={(e) => setAppliedOn(e.target.value)} />
          </Field>
          <Field label="Follow up on" hint="The day to check back. It shows as due on the list from that day.">
            <input className={inputClass} type="date" value={followUpOn} onChange={(e) => setFollowUpOn(e.target.value)} />
          </Field>
        </div>
      </Card>

      {!decided ? (
        <p className="px-1 text-sm text-muted">
          When you hear back, change the status to Approved or Denied. The boxes for the decision, the
          amount and the weeks covered appear then.
        </p>
      ) : (
        <Card className="space-y-4">
          <h2 className="text-xl">The decision</h2>
          <Field label="Date of the decision">
            <input className={inputClass} type="date" value={decidedOn} max={todayIso()} onChange={(e) => setDecidedOn(e.target.value)} />
          </Field>
          {approvedOrPaid ? (
            <>
              <Field label="Amount approved" hint="In dollars, for example 450.">
                <input className={inputClass} inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="0.00" />
              </Field>
              <Field label="Weeks covered" hint="In your own words, for example “3 weeks of rent”.">
                <input className={inputClass} value={coversText} onChange={(e) => setCoversText(e.target.value)} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="First day covered">
                  <input className={inputClass} type="date" value={coversFrom} onChange={(e) => setCoversFrom(e.target.value)} />
                </Field>
                <Field label="Last day covered">
                  <input className={inputClass} type="date" value={coversTo} onChange={(e) => setCoversTo(e.target.value)} />
                </Field>
              </div>
              {status === 'approved' ? (
                <p className="text-sm text-muted">
                  Change the status to Paid when the money arrives. Paid amounts are counted as received.
                </p>
              ) : null}
            </>
          ) : (
            <Field label="Reason it was denied" hint="What they told you, so the next application can avoid it.">
              <textarea className={`${inputClass} py-2`} rows={3} value={denialReason} onChange={(e) => setDenialReason(e.target.value)} />
            </Field>
          )}
        </Card>
      )}

      <Card className="space-y-3">
        <Field label="Notes" hint="Only staff see these.">
          <textarea className={`${inputClass} py-2`} rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {existing ? (
          <p className="text-xs text-muted">
            Added by {existing.createdBy}, {formatTimestamp(existing.createdAt)}
            {existing.updatedBy && existing.updatedAt
              ? ` · last changed by ${existing.updatedBy}, ${formatTimestamp(existing.updatedAt)}`
              : ''}
          </p>
        ) : null}
      </Card>

      {saved ? <Banner tone="ok">Saved.</Banner> : null}

      <div className="flex flex-wrap gap-2">
        <Button type="submit">{existing ? 'Save changes' : 'Add the application'}</Button>
        {existing ? (
          <Link href={`/residents/${existing.residentId}`} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-accent-ink underline">
            Open {existing.residentName}’s file
          </Link>
        ) : null}
      </div>

      {existing ? (
        <div className="border-t border-line pt-4">
          {confirmRemove ? (
            <ConfirmBox
              question="Remove this application from the list? It stays in the audit log."
              confirmLabel="Remove"
              onConfirm={() => {
                removeScholarshipApp(existing.id);
                navigate('/scholarships');
              }}
              onCancel={() => setConfirmRemove(false)}
            />
          ) : (
            <Button tone="danger" size="sm" onClick={() => setConfirmRemove(true)}>
              Remove this application
            </Button>
          )}
        </div>
      ) : null}
    </form>
  );
}
