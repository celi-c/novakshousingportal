import React, { useState } from 'react';
import {
  Banner,
  Button,
  Card,
  CheckboxRow,
  EmptyState,
  Field,
  PageHeader,
  inputClass,
} from '../components/ui';
import {
  GUEST_RULES,
  RECOVERY_OPTIONS,
  VISIT_STATUS_LABEL,
  getHouse,
} from '../lib/constants';
import {
  cn,
  formatShortDate,
  formatTime12,
  isCoordinator,
  ownHouseOf,
  todayIso,
} from '../lib/format';
import { useStore } from '../lib/store';
import type { RecoveryStatus, VisitStatus, VisitorRequest } from '../lib/types';

const STATUS_CLS: Record<VisitStatus, string> = {
  pending: 'bg-warn-soft text-warn-ink',
  approved: 'bg-ok-soft text-ok-ink',
  denied: 'bg-danger-soft text-danger-ink',
  done: 'bg-line text-muted',
  discharged: 'bg-danger-soft text-danger-ink',
};

const pillOn = 'min-h-11 rounded-full bg-accent px-3 text-sm font-semibold text-on-accent cursor-pointer';
const pillOff = 'min-h-11 rounded-full border border-line bg-card px-3 text-sm font-semibold cursor-pointer';

export function VisitorsPage() {
  const { state, access, createVisitorRequest, decideVisitor } = useStore();

  const isStaff = access?.kind === 'admin';
  const coord = isCoordinator(access);
  const managedHouse = !access
    ? null
    : access.kind === 'admin'
      ? coord
        ? ownHouseOf(access)
        : access.profile.houseNumber
      : access.houseNumber;

  const houseResidents = isStaff
    ? state.residents.filter((r) => r.status === 'active' && (managedHouse === null || r.houseNumber === managedHouse))
    : [];

  const [residentId, setResidentId] = useState(
    !access ? 0 : access.kind === 'admin' ? houseResidents[0]?.id ?? 0 : access.residentId
  );
  const [guestName, setGuestName] = useState('');
  const [gender, setGender] = useState<'female' | 'male' | ''>('');
  const [recovery, setRecovery] = useState<RecoveryStatus | ''>('');
  const [visitDate, setVisitDate] = useState(() => todayIso());
  const [arriveTime, setArriveTime] = useState('');
  const [leaveTime, setLeaveTime] = useState('');
  const [stayLength, setStayLength] = useState('');
  const [livesIn, setLivesIn] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [basement, setBasement] = useState(false);
  const [commonArea, setCommonArea] = useState(true);
  const [upstairs, setUpstairs] = useState(false);
  const [toldGroup, setToldGroup] = useState(false);
  const [overnight, setOvernight] = useState(false);
  const [note, setNote] = useState('');
  const [textedGroup, setTextedGroup] = useState(false);
  const [saveGuest, setSaveGuest] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  if (!access) return null;

  const visits = state.visitors.filter((v) =>
    isStaff ? (managedHouse === null ? true : v.houseNumber === managedHouse) : v.residentId === access.residentId
  );

  const savedGuests = state.savedGuests.filter((g) => g.residentId === residentId);

  function applySaved(id: number) {
    const g = savedGuests.find((x) => x.id === id);
    if (!g) return;
    setGuestName(g.guestName);
    setGender(g.gender);
    setRecovery(g.recovery);
    setLivesIn(g.livesIn);
    setEmergencyContact(g.emergencyContact);
  }

  function submit(initialStatus: 'pending' | 'approved') {
    setError(null);
    setOk(null);
    if (!residentId) return setError('Choose a resident.');
    if (!guestName.trim()) return setError('Enter the guest’s name.');
    if (!gender) return setError('Choose male or female.');
    if (!recovery) return setError('Choose whether they are in recovery.');
    if (!agreed) return setError('Confirm you read the guest rules.');
    if (upstairs && !toldGroup) return setError('Confirm you will tell the group before going upstairs.');

    createVisitorRequest({
      residentId,
      guestName: guestName.trim(),
      gender,
      recovery,
      visitDate,
      arriveTime,
      leaveTime,
      stayLength: stayLength.trim(),
      livesIn: livesIn.trim(),
      emergencyContact: emergencyContact.trim(),
      basement,
      commonArea,
      upstairs,
      toldGroup,
      overnight,
      note: note.trim(),
      textedGroup,
      status: initialStatus,
      saveGuest,
    });
    setGuestName('');
    setGender('');
    setRecovery('');
    setArriveTime('');
    setLeaveTime('');
    setStayLength('');
    setLivesIn('');
    setEmergencyContact('');
    setBasement(false);
    setCommonArea(true);
    setUpstairs(false);
    setToldGroup(false);
    setOvernight(false);
    setNote('');
    setTextedGroup(false);
    setSaveGuest(false);
    setAgreed(false);
    setOk(
      initialStatus === 'approved'
        ? 'Allowed. The house has it.'
        : isStaff
          ? 'Saved. It is waiting for an answer.'
          : 'Sent. Your house manager has it. Text the group chat if you have not yet.'
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        eyebrow={managedHouse ? `House ${managedHouse}` : 'Visitors'}
        title="Visitors"
        lede={
          isStaff
            ? 'Review guest requests for your house or log a visit someone asked about in person.'
            : 'Read the guest rules and send a request before anyone comes over.'
        }
      />

      <section className="space-y-3">
        <h2 className="text-xl">{isStaff ? 'Requests and visits' : 'Your visits'}</h2>
        {visits.length === 0 ? (
          <Card>
            <EmptyState title="No visitor requests yet." />
          </Card>
        ) : (
          visits.map((v) => (
            <VisitCard key={v.id} row={v} staff={isStaff} onDecide={decideVisitor} />
          ))
        )}
      </section>

      <Card>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit('pending');
          }}
          className="space-y-4"
        >
          <div>
            <h2 className="text-2xl">{isStaff ? 'Log a visit' : 'Ask to have a visitor'}</h2>
            <p className="mt-1 text-sm text-muted">
              {isStaff
                ? 'Use this when someone asks you in person. The rules stay with the request.'
                : 'This goes to your house manager as a request. They can allow it or say it is not approved, and write the reason.'}
            </p>
          </div>

          <details className="rounded-md border border-line bg-page p-3 text-sm" open>
            <summary className="cursor-pointer font-semibold">House guest rules</summary>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm">
              {GUEST_RULES.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ol>
          </details>

          {isStaff ? (
            <Field label="Resident">
              <select
                className={inputClass}
                value={residentId}
                onChange={(e) => setResidentId(Number(e.target.value))}
              >
                {houseResidents.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.displayName}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          <p className="rounded-md bg-accent-soft px-3 py-2 text-sm text-accent-ink">
            Text the group chat before they come. Tell them someone is visiting, whether the guest is
            male or female, and about how long they will stay.
          </p>

          {savedGuests.length > 0 ? (
            <Field label="Saved guest">
              <select
                className={inputClass}
                defaultValue=""
                onChange={(e) => applySaved(Number(e.target.value))}
              >
                <option value="">Pick someone you have had over before</option>
                {savedGuests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.guestName}
                    {g.livesIn ? ` · ${g.livesIn}` : ''}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          <Field label="Guest’s name">
            <input
              className={inputClass}
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              placeholder="First and last name"
              required
            />
          </Field>

          <div>
            <span className="mb-1.5 block text-sm font-semibold">Male or female</span>
            <div className="flex flex-wrap gap-2">
              {(['female', 'male'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGender(g)}
                  aria-pressed={gender === g}
                  className={gender === g ? pillOn : pillOff}
                >
                  {g === 'female' ? 'Female' : 'Male'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-semibold">Are they in recovery?</span>
            <div className="flex flex-wrap gap-2">
              {RECOVERY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRecovery(opt.id)}
                  aria-pressed={recovery === opt.id}
                  className={recovery === opt.id ? pillOn : pillOff}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Day">
              <input className={inputClass} type="date" value={visitDate} onChange={(e) => setVisitDate(e.target.value)} required />
            </Field>
            <Field label="Arrives" hint="Leave blank if not sure.">
              <input className={inputClass} type="time" value={arriveTime} onChange={(e) => setArriveTime(e.target.value)} />
            </Field>
            <Field label="Leaves">
              <input className={inputClass} type="time" value={leaveTime} onChange={(e) => setLeaveTime(e.target.value)} />
            </Field>
          </div>

          <Field label="About how long" hint="A couple of hours, the afternoon, or overnight.">
            <input className={inputClass} value={stayLength} onChange={(e) => setStayLength(e.target.value)} placeholder="About 2 hours" />
          </Field>

          <Field label="Where they live">
            <input className={inputClass} value={livesIn} onChange={(e) => setLivesIn(e.target.value)} placeholder="City, or the street they live on" />
          </Field>

          <Field label="Emergency contact" hint="Name, phone, and how you know them.">
            <textarea className={`${inputClass} py-2`} rows={2} value={emergencyContact} onChange={(e) => setEmergencyContact(e.target.value)} placeholder="Mom, Jane Doe, (302) 555-0101" />
          </Field>

          <div className="space-y-1">
            <span className="block text-sm font-semibold">Where they can be</span>
            <CheckboxRow label="Basement" checked={basement} onChange={setBasement} />
            <CheckboxRow label="Common area" checked={commonArea} onChange={setCommonArea} />
            <CheckboxRow
              label="Upstairs"
              checked={upstairs}
              onChange={(v) => {
                setUpstairs(v);
                if (!v) setToldGroup(false);
              }}
            />
            {upstairs ? (
              <CheckboxRow label="I will tell the group before we go upstairs." checked={toldGroup} onChange={setToldGroup} />
            ) : null}
            <CheckboxRow label="Overnight stay" checked={overnight} onChange={setOvernight} />
          </div>

          <Field label="Note, if you need one">
            <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Coming for dinner, or picking up a bag" />
          </Field>

          <div className="space-y-1 border-t border-line pt-2">
            <CheckboxRow
              label="I will text the group chat that someone is coming, whether they are male or female, and about how long they will stay."
              checked={textedGroup}
              onChange={setTextedGroup}
            />
            <CheckboxRow
              label="Save this guest so I can use them again next time."
              checked={saveGuest}
              onChange={setSaveGuest}
            />
            <CheckboxRow
              label="I read the guest rules, and I will tell my guest before they come."
              checked={agreed}
              onChange={setAgreed}
            />
          </div>

          {error ? <Banner tone="error">{error}</Banner> : null}
          {ok ? <Banner tone="ok">{ok}</Banner> : null}

          {isStaff ? (
            <div className="flex flex-wrap gap-2">
              <Button type="submit">Save request</Button>
              <Button tone="quiet" onClick={() => submit('approved')}>
                Allow the visit
              </Button>
            </div>
          ) : (
            <Button type="submit" className="w-full">
              Send request
            </Button>
          )}
        </form>
      </Card>
    </div>
  );
}

function VisitCard({
  row,
  staff,
  onDecide,
}: {
  row: VisitorRequest;
  staff: boolean;
  onDecide: (id: number, status: VisitStatus, staffNote: string) => void;
}) {
  const [reason, setReason] = useState(row.staffNote);
  const [err, setErr] = useState<string | null>(null);
  const house = getHouse(row.houseNumber);
  const areas = [
    row.basement && 'Basement',
    row.commonArea && 'Common area',
    row.upstairs && 'Upstairs',
  ]
    .filter(Boolean)
    .join(', ');
  const recLabel = RECOVERY_OPTIONS.find((o) => o.id === row.recovery)?.label ?? '';
  const when = [
    formatShortDate(row.visitDate),
    row.arriveTime && formatTime12(row.arriveTime),
    row.leaveTime && `– ${formatTime12(row.leaveTime)}`,
  ]
    .filter(Boolean)
    .join(' ');

  function decide(status: VisitStatus) {
    setErr(null);
    if (status === 'denied' && !reason.trim()) {
      setErr('Write a reason before saying a visit is not approved.');
      return;
    }
    onDecide(row.id, status, reason);
  }

  return (
    <Card house={row.houseNumber} className="space-y-2.5 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{row.guestName}</p>
          <p className="text-muted">{staff ? `${row.residentName} · ${house.street}` : 'Your guest'}</p>
        </div>
        <span className={cn('shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold', STATUS_CLS[row.status])}>
          {VISIT_STATUS_LABEL[row.status]}
        </span>
      </div>
      <p>
        {when}
        {row.stayLength ? ` · staying ${row.stayLength}` : ''}
      </p>
      <p className={row.recovery === 'neither' ? 'font-semibold text-danger-ink' : ''}>
        {[row.gender === 'female' ? 'Female' : 'Male', recLabel, row.overnight && 'Overnight']
          .filter(Boolean)
          .join(' · ')}
      </p>
      {row.livesIn ? <p>Lives in {row.livesIn}</p> : null}
      {row.emergencyContact ? <p>Emergency: {row.emergencyContact}</p> : null}
      {areas ? <p className="text-muted">Areas: {areas}</p> : null}
      <p className={row.textedGroup ? 'text-muted' : 'font-semibold text-danger-ink'}>
        {row.textedGroup ? 'Group chat told' : 'Group chat not confirmed'}
      </p>
      {row.note ? <p>{row.note}</p> : null}
      {row.staffNote ? <p className="font-medium">Reason: {row.staffNote}</p> : null}

      {staff && (row.status === 'pending' || row.status === 'approved') ? (
        <div className="space-y-2 border-t border-line pt-3">
          <Field label="Reason" hint="The resident sees this. Required if not approved.">
            <textarea
              className={`${inputClass} py-2`}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          {err ? <Banner tone="error">{err}</Banner> : null}
          <div className="flex flex-wrap gap-2">
            {row.status === 'pending' ? (
              <>
                <Button size="sm" onClick={() => decide('approved')}>
                  Allow
                </Button>
                <Button tone="danger" size="sm" onClick={() => decide('denied')}>
                  Not approved
                </Button>
              </>
            ) : (
              <>
                <Button tone="quiet" size="sm" onClick={() => decide('done')}>
                  Mark visit over
                </Button>
                <Button tone="danger" size="sm" onClick={() => decide('discharged')}>
                  Asked to leave
                </Button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
