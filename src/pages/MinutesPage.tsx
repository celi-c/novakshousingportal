import React, { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  PrintLogo,
  buttonClass,
  inputClass,
} from '../components/ui';
import { HOUSES } from '../lib/constants';
import { addDays, formatTimestamp, formatWeekRange, isCoordinator, mondayOf } from '../lib/format';
import { Link, navigate } from '../lib/router';
import { useStore } from '../lib/store';

export function MinutesListPage() {
  const { state, access, openMinutesWeek } = useStore();
  const coord = isCoordinator(access);
  const myHouse = access?.kind === 'admin' && !coord ? access.profile.houseNumber ?? 4 : 4;

  const weeks = useMemo(() => {
    const thisMon = mondayOf();
    return [thisMon, addDays(thisMon, -7), addDays(thisMon, -14), addDays(thisMon, -21), addDays(thisMon, 7)];
  }, []);

  const [house, setHouse] = useState(myHouse);
  const [weekStart, setWeekStart] = useState(weeks[0]);

  if (!access || access.kind !== 'admin') {
    return <Banner tone="error">Only staff can open house minutes.</Banner>;
  }

  const list = state.minutes
    .filter((m) => (coord ? true : m.houseNumber === access.profile.houseNumber))
    .sort((a, b) => b.weekStart.localeCompare(a.weekStart));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="House meeting"
        title="House meeting minutes"
        lede="Open the week, send each person a check-in, then write what the meeting was about."
      />

      <Card className="space-y-3">
        {coord ? (
          <Field label="House">
            <select className={inputClass} value={house} onChange={(e) => setHouse(Number(e.target.value))}>
              {HOUSES.map((h) => (
                <option key={h.id} value={h.id}>
                  House {h.id} · {h.street}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label="Week">
          <select className={inputClass} value={weekStart} onChange={(e) => setWeekStart(e.target.value)}>
            {weeks.map((w) => (
              <option key={w} value={w}>
                {formatWeekRange(w)}
              </option>
            ))}
          </select>
        </Field>
        <Button
          className="w-full"
          onClick={() => {
            const sheet = openMinutesWeek(coord ? house : myHouse, weekStart);
            navigate(`/minutes/${sheet.id}`);
          }}
        >
          Open this week
        </Button>
      </Card>

      {list.length === 0 ? (
        <Card>
          <EmptyState title="No minutes yet.">Notes from house meetings show up here.</EmptyState>
        </Card>
      ) : (
        <div className="space-y-3">
          {list.map((m) => (
            <Link key={m.id} href={`/minutes/${m.id}`} className="block">
              <Card house={m.houseNumber} className="transition-colors hover:border-accent-deep">
                <p className="font-semibold">{formatWeekRange(m.weekStart)}</p>
                <p className="text-sm text-muted">
                  {coord ? `House ${m.houseNumber} · ` : ''}
                  {m.lines.length} people on the sheet
                </p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function MinutesDetailPage({ id }: { id: number }) {
  const { state, access, saveMinutes, saveMyMinutesCheckin } = useStore();
  const sheet = state.minutes.find((m) => m.id === id);
  const [notes, setNotes] = useState(sheet?.notes ?? '');
  const [lines, setLines] = useState(sheet?.lines ?? []);
  const [saved, setSaved] = useState(false);

  if (!access) return null;
  if (!sheet) return <Banner tone="error">Minutes sheet not found.</Banner>;

  if (access.kind === 'client') {
    const mine = sheet.lines.find((l) => l.residentId === access.residentId);
    if (!mine) return <Banner tone="error">Your check-in is not on this sheet.</Banner>;
    return (
      <ResidentCheckinForm
        sheetId={sheet.id}
        weekLabel={formatWeekRange(sheet.weekStart)}
        line={mine}
        onSave={(patch) => saveMyMinutesCheckin(sheet.id, access.residentId, patch)}
      />
    );
  }

  function updateLine(residentId: number, patch: Partial<(typeof lines)[number]>) {
    setLines((prev) => prev.map((l) => (l.residentId === residentId ? { ...l, ...patch } : l)));
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    saveMinutes(sheet!.id, notes, lines);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2000);
  }

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="no-print flex flex-wrap gap-2">
        <Link href="/minutes" className={buttonClass('quiet', 'sm')}>
          All minutes
        </Link>
        <Button tone="quiet" size="sm" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          Export PDF / Print
        </Button>
      </div>

      <Card house={sheet.houseNumber} className="space-y-4 print:border-0 print:shadow-none">
        <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
          <PrintLogo className="h-14" />
          <div className="text-right">
            <p className="font-display text-xl">House meeting minutes</p>
            <p className="text-sm text-muted">
              House {sheet.houseNumber} · {formatWeekRange(sheet.weekStart)}
            </p>
          </div>
        </div>

        <Field label="Meeting notes">
          <textarea
            className={`${inputClass} py-2`}
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Announcements, house issues, decisions made…"
          />
        </Field>
      </Card>

      <div className="space-y-3">
        {lines.map((l) => (
          <Card key={l.residentId} className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold">{l.residentName}</p>
              <span className="text-xs text-muted">
                {l.submittedAt ? `Checked in ${formatTimestamp(l.submittedAt)}` : 'Not checked in yet'}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Sponsor">
                <input className={inputClass} value={l.sponsor} onChange={(e) => updateLine(l.residentId, { sponsor: e.target.value })} />
              </Field>
              <Field label="Meetings this week">
                <input className={inputClass} value={l.meetingCount} onChange={(e) => updateLine(l.residentId, { meetingCount: e.target.value })} />
              </Field>
              <Field label="Step work">
                <input className={inputClass} value={l.stepwork} onChange={(e) => updateLine(l.residentId, { stepwork: e.target.value })} />
              </Field>
              <Field label="Chores">
                <input className={inputClass} value={l.chores} onChange={(e) => updateLine(l.residentId, { chores: e.target.value })} />
              </Field>
            </div>
            <Field label="Anything to talk about">
              <input className={inputClass} value={l.talkAbout} onChange={(e) => updateLine(l.residentId, { talkAbout: e.target.value })} />
            </Field>
          </Card>
        ))}
      </div>

      {saved ? <Banner tone="ok">Minutes saved.</Banner> : null}
      <Button type="submit" className="no-print">
        Save minutes
      </Button>
    </form>
  );
}

function ResidentCheckinForm({
  weekLabel,
  line,
  onSave,
}: {
  sheetId: number;
  weekLabel: string;
  line: {
    sponsor: string;
    meetingCount: string;
    stepwork: string;
    chores: string;
    talkAbout: string;
  };
  onSave: (patch: typeof line) => void;
}) {
  const [sponsor, setSponsor] = useState(line.sponsor);
  const [meetingCount, setMeetingCount] = useState(line.meetingCount);
  const [stepwork, setStepwork] = useState(line.stepwork);
  const [chores, setChores] = useState(line.chores);
  const [talkAbout, setTalkAbout] = useState(line.talkAbout);
  const [saved, setSaved] = useState(false);

  return (
    <form
      className="mx-auto max-w-2xl space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ sponsor, meetingCount, stepwork, chores, talkAbout });
        setSaved(true);
      }}
    >
      <PageHeader eyebrow="House meeting" title="Weekly check-in" lede={weekLabel} />
      <Card className="space-y-4">
        <Field label="Sponsor">
          <input className={inputClass} value={sponsor} onChange={(e) => setSponsor(e.target.value)} />
        </Field>
        <Field label="How many meetings did you attend?">
          <input className={inputClass} value={meetingCount} onChange={(e) => setMeetingCount(e.target.value)} />
        </Field>
        <Field label="Step work">
          <input className={inputClass} value={stepwork} onChange={(e) => setStepwork(e.target.value)} />
        </Field>
        <Field label="Chores">
          <input className={inputClass} value={chores} onChange={(e) => setChores(e.target.value)} />
        </Field>
        <Field label="Anything you want to talk about">
          <textarea className={`${inputClass} py-2`} rows={3} value={talkAbout} onChange={(e) => setTalkAbout(e.target.value)} />
        </Field>
      </Card>
      {saved ? <Banner tone="ok">Check-in saved. Thank you.</Banner> : null}
      <Button type="submit" className="w-full">
        Save check-in
      </Button>
    </form>
  );
}
