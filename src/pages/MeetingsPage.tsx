import React, { useState } from 'react';
import { Printer, Trash2 } from 'lucide-react';
import {
  Banner,
  Button,
  Card,
  CheckboxRow,
  EmptyState,
  Field,
  MeetingProgress,
  PageHeader,
  PrintLogo,
  ShareInviteCard,
  buttonClass,
  inputClass,
} from '../components/ui';
import { PROGRAMS } from '../lib/constants';
import {
  formatShortDate,
  formatWeekRange,
  isCoordinator,
  mondayOf,
  todayIso,
} from '../lib/format';
import { Link, navigate } from '../lib/router';
import { useStore } from '../lib/store';
import type { MeetingProgram } from '../lib/types';

export function MeetingsListPage() {
  const { state, access } = useStore();
  if (!access) return null;
  const isAdmin = access.kind === 'admin';
  const coord = isCoordinator(access);
  const myHouse = isAdmin && !coord ? access.profile.houseNumber : null;

  const lists = state.meetingLists.filter((l) =>
    isAdmin ? (myHouse === null ? true : l.houseNumber === myHouse) : l.residentId === access.residentId
  );

  return (
    <div>
      <PageHeader
        eyebrow="12-step"
        title="Attendance lists"
        lede={
          isAdmin
            ? 'Make a list for the week, then send the invite so they can join and fill it on their phone.'
            : 'Open your list at the meeting and fill the next line before you leave.'
        }
        action={
          isAdmin ? (
            <Link href="/meetings/new" className={buttonClass()}>
              New attendance list
            </Link>
          ) : null
        }
      />

      {lists.length === 0 ? (
        <Card>
          <EmptyState title="Nothing here yet.">
            {isAdmin
              ? 'No attendance lists yet. Add one and hand it to a resident, or let them fill it on their phone.'
              : 'Nothing is assigned to you yet.'}
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-3">
          {lists.map((l) => (
            <Card key={l.id} house={l.houseNumber}>
              <div className="mb-3 flex items-start justify-between gap-3">
                <Link href={`/meetings/${l.id}`} className="min-w-0 flex-1">
                  <p className="font-semibold">{isAdmin ? l.residentName : l.title}</p>
                  <p className="text-sm text-muted">
                    {isAdmin ? `House ${l.houseNumber} · ` : ''}
                    {formatWeekRange(l.weekStart)}
                  </p>
                </Link>
                <span className="shrink-0 text-xs font-semibold text-muted">
                  {l.status === 'submitted' ? 'Turned in' : 'Open'}
                </span>
              </div>
              <Link href={`/meetings/${l.id}`} className="block py-1">
                <MeetingProgress logged={l.entries.length} required={l.requiredCount} />
              </Link>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function NewMeetingListPage() {
  const { state, access, createMeetingLists } = useStore();
  const coord = isCoordinator(access);
  const myHouse = access?.kind === 'admin' && !coord ? access.profile.houseNumber : null;
  const residents = state.residents.filter(
    (r) => r.status === 'active' && (myHouse === null || r.houseNumber === myHouse)
  );

  const [weekStart, setWeekStart] = useState(() => mondayOf());
  const [requiredCount, setRequiredCount] = useState(5);
  const [title, setTitle] = useState('Weekly attendance list');
  const [selected, setSelected] = useState<number[]>(residents.length === 1 ? [residents[0].id] : []);
  const [error, setError] = useState<string | null>(null);

  if (!access || access.kind !== 'admin') {
    return <Banner tone="error">Only staff can assign meeting sheets.</Banner>;
  }

  function toggle(id: number) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (selected.length === 0) return setError('Pick at least one resident.');
    const created = createMeetingLists({
      residentIds: selected,
      weekStart,
      requiredCount: Number(requiredCount) || 5,
      title,
    });
    if (created.length === 1) navigate(`/meetings/${created[0].id}`);
    else navigate('/meetings');
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-4">
      <PageHeader
        eyebrow="12-step"
        title="New attendance list"
        lede="Assign a weekly sheet to one or more active residents."
      />
      <Card className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Week starting (Monday)">
            <input
              className={inputClass}
              type="date"
              value={weekStart}
              onChange={(e) => setWeekStart(mondayOf(e.target.value))}
              required
            />
          </Field>
          <Field label="Required meetings">
            <input
              className={inputClass}
              type="number"
              min={1}
              max={14}
              value={requiredCount}
              onChange={(e) => setRequiredCount(Number(e.target.value))}
              required
            />
          </Field>
        </div>
        <Field label="Title">
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold">Residents</span>
            <button
              type="button"
              className="text-xs font-semibold text-accent-ink underline cursor-pointer"
              onClick={() =>
                setSelected(selected.length === residents.length ? [] : residents.map((r) => r.id))
              }
            >
              {selected.length === residents.length ? 'Clear all' : 'Select all'}
            </button>
          </div>
          <div className="max-h-64 divide-y divide-line overflow-y-auto rounded-md border border-line px-3">
            {residents.map((r) => (
              <CheckboxRow
                key={r.id}
                label={`${r.displayName} · House ${r.houseNumber}`}
                checked={selected.includes(r.id)}
                onChange={() => toggle(r.id)}
              />
            ))}
          </div>
        </div>
      </Card>
      {error ? <Banner tone="error">{error}</Banner> : null}
      <div className="flex gap-2">
        <Button type="submit">Create attendance list</Button>
        <Link href="/meetings" className={buttonClass('quiet')}>
          Cancel
        </Link>
      </div>
    </form>
  );
}

export function MeetingDetailPage({ id }: { id: number }) {
  const { state, access, addMeetingEntry, removeMeetingEntry, setMeetingListStatus } = useStore();
  const list = state.meetingLists.find((l) => l.id === id);

  const [date, setDate] = useState(() => todayIso());
  const [program, setProgram] = useState<MeetingProgram>('AA');
  const [meetingName, setMeetingName] = useState('');
  const [location, setLocation] = useState('');
  const [chairInitials, setChairInitials] = useState('');
  const [notes, setNotes] = useState('');

  if (!access) return null;
  if (!list) return <Banner tone="error">Attendance list not found.</Banner>;
  const isAdmin = access.kind === 'admin';
  const resident = state.residents.find((r) => r.id === list.residentId);
  const canEdit = list.status === 'open' || isAdmin;

  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!meetingName.trim()) return;
    addMeetingEntry(list!.id, {
      date,
      program,
      meetingName: meetingName.trim(),
      location: location.trim(),
      chairInitials: chairInitials.trim().toUpperCase(),
      notes: notes.trim(),
    });
    setMeetingName('');
    setLocation('');
    setChairInitials('');
    setNotes('');
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="no-print flex flex-wrap gap-2">
        <Link href="/meetings" className={buttonClass('quiet', 'sm')}>
          All lists
        </Link>
        <Button tone="quiet" size="sm" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          Export PDF / Print
        </Button>
        {list.status === 'open' ? (
          <Button size="sm" onClick={() => setMeetingListStatus(list.id, 'submitted')}>
            Turn in sheet
          </Button>
        ) : isAdmin ? (
          <Button tone="quiet" size="sm" onClick={() => setMeetingListStatus(list.id, 'open')}>
            Reopen
          </Button>
        ) : null}
      </div>

      {isAdmin && resident ? (
        <ShareInviteCard code={resident.claimCode} next={`/meetings/${list.id}`} label="Share attendance list" />
      ) : null}

      <Card className="space-y-4 print:border-0 print:shadow-none">
        <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
          <PrintLogo className="h-14" />
          <div className="text-right">
            <p className="font-display text-xl">{list.title}</p>
            <p className="text-sm text-muted">
              {list.residentName} · House {list.houseNumber}
            </p>
            <p className="text-xs text-muted">{formatWeekRange(list.weekStart)}</p>
          </div>
        </div>

        <MeetingProgress logged={list.entries.length} required={list.requiredCount} />

        {list.entries.length === 0 ? (
          <p className="text-sm text-muted">No meetings logged yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {list.entries.map((e, i) => (
              <li key={e.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {i + 1}. {e.meetingName}{' '}
                    <span className="font-normal text-muted">· {e.program}</span>
                  </p>
                  <p className="text-xs text-muted">
                    {[formatShortDate(e.date), e.location, e.chairInitials && `Chair: ${e.chairInitials}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {e.notes ? <p className="mt-0.5 text-muted">{e.notes}</p> : null}
                </div>
                {canEdit ? (
                  <button
                    type="button"
                    aria-label="Remove meeting"
                    onClick={() => removeMeetingEntry(list.id, e.id)}
                    className="no-print grid size-9 shrink-0 place-items-center rounded text-muted hover:bg-danger-soft hover:text-danger-ink cursor-pointer"
                  >
                    <Trash2 className="size-4" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {canEdit ? (
        <Card className="no-print">
          <form onSubmit={add} className="space-y-3">
            <h2 className="text-xl">Log a meeting</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Date">
                <input className={inputClass} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </Field>
              <Field label="Program">
                <select className={inputClass} value={program} onChange={(e) => setProgram(e.target.value as MeetingProgram)}>
                  {PROGRAMS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Meeting name">
              <input className={inputClass} value={meetingName} onChange={(e) => setMeetingName(e.target.value)} placeholder="e.g. Noon Serenity" required />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Location">
                <input className={inputClass} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Wilmington" />
              </Field>
              <Field label="Chair initials">
                <input className={inputClass} value={chairInitials} onChange={(e) => setChairInitials(e.target.value)} placeholder="K.M." maxLength={12} />
              </Field>
            </div>
            <Field label="Notes (optional)">
              <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            <Button type="submit" className="w-full sm:w-auto">
              Add meeting
            </Button>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
