import React, { useState } from 'react';
import { Printer } from 'lucide-react';
import { SignatureDisplay, SignaturePad } from '../components/SignaturePad';
import {
  Banner,
  Button,
  Card,
  CheckboxRow,
  ConfirmBox,
  EmptyState,
  Field,
  PageHeader,
  PrintLogo,
  ShareInviteCard,
  buttonClass,
  inputClass,
} from '../components/ui';
import {
  HOUSES,
  LETTER_CONTACT_ROLES,
  LOGO_REDEMPTION,
  ORG,
  STAFF_DIRECTORY,
  buildWelcomeLetterCopy,
  defaultLetterContacts,
  getHouse,
} from '../lib/constants';
import { formatLongDate, formatMoney, isCoordinator } from '../lib/format';
import { Link, navigate } from '../lib/router';
import { useStore } from '../lib/store';
import type { LetterContactRole } from '../lib/types';

function statusLabel(s: 'open' | 'signed' | 'void'): string {
  if (s === 'void') return 'Void';
  if (s === 'signed') return 'Signed';
  return 'Needs signature';
}

export function LettersListPage({ initialResidentId }: { initialResidentId?: number }) {
  const { state, access } = useStore();
  const [showNew, setShowNew] = useState(Boolean(initialResidentId && initialResidentId > 0));
  if (!access) return null;

  const isAdmin = access.kind === 'admin';
  const coord = isCoordinator(access);
  const myHouse = isAdmin && !coord ? access.profile.houseNumber : null;

  const list = state.letters.filter((l) =>
    isAdmin ? (myHouse === null ? true : l.houseNumber === myHouse) : l.residentId === access.residentId
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="For scholarships and agencies"
        title="Welcome letters"
        lede="Save the letter, send the invite, and the resident signs it. Then export the PDF."
        action={
          isAdmin ? (
            <Button onClick={() => setShowNew((v) => !v)}>
              {showNew ? 'Close' : 'New letter'}
            </Button>
          ) : undefined
        }
      />

      {showNew && isAdmin ? <NewLetterForm initialResidentId={initialResidentId || 0} /> : null}

      {list.length === 0 ? (
        <Card>
          <EmptyState title="No letters yet.">
            Welcome letters show up here once one is written.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-3">
          {list.map((l) => (
            <Link key={l.id} href={`/letters/${l.id}`} className="block">
              <Card house={l.houseNumber} className="transition-colors hover:border-accent-deep">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{l.clientName}</p>
                    <p className="text-sm text-muted">
                      House {l.houseNumber} · {l.intake ? 'Intake' : 'Housing only'} · {l.number}
                    </p>
                  </div>
                  <p className="text-sm font-semibold text-accent-ink">{statusLabel(l.status)}</p>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function NewLetterForm({ initialResidentId }: { initialResidentId: number }) {
  const { state, access, createWelcomeLetter } = useStore();
  const coord = isCoordinator(access);
  const myHouse = access?.kind === 'admin' && !coord ? access.profile.houseNumber : null;
  const residents = state.residents.filter(
    (r) => r.status === 'active' && (myHouse === null || r.houseNumber === myHouse)
  );
  const first = residents.find((r) => r.id === initialResidentId) ?? residents[0];
  const firstHouse = getHouse(first?.houseNumber || 4);

  const [residentId, setResidentId] = useState(first?.id ?? 0);
  const [houseNumber, setHouseNumber] = useState(firstHouse.id);
  const [kind, setKind] = useState<'intake' | 'housing'>(firstHouse.intake ? 'intake' : 'housing');
  const [clientName, setClientName] = useState(first?.displayName ?? '');
  const [moveInDate, setMoveInDate] = useState(first?.moveInDate ?? '');
  const [weeklyRent, setWeeklyRent] = useState(
    String(((first?.weeklyRentCents ?? ORG.weeklyRentCents) / 100).toFixed(0))
  );
  const [contacts, setContacts] = useState<Record<LetterContactRole, string>>(() =>
    defaultLetterContacts(firstHouse.id, firstHouse.intake)
  );

  if (residents.length === 0) {
    return (
      <Card>
        <p className="text-sm">Add a resident and assign their house before you write a letter.</p>
        <Link href="/residents" className={buttonClass('primary', 'md', 'mt-3')}>
          Add a resident
        </Link>
      </Card>
    );
  }

  const houseInfo = getHouse(houseNumber);
  const isIntake = houseInfo.intake && kind === 'intake';

  function pickResident(id: number) {
    setResidentId(id);
    const r = residents.find((x) => x.id === id);
    if (!r) return;
    const h = getHouse(r.houseNumber);
    setHouseNumber(h.id);
    setKind(h.intake ? 'intake' : 'housing');
    setClientName(r.displayName);
    setMoveInDate(r.moveInDate);
    setWeeklyRent(String(r.weeklyRentCents / 100));
    setContacts(defaultLetterContacts(h.id, h.intake));
  }

  function pickHouse(id: number) {
    const h = getHouse(id);
    setHouseNumber(h.id);
    setKind(h.intake ? 'intake' : 'housing');
    setContacts(defaultLetterContacts(h.id, h.intake));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const letter = createWelcomeLetter({
      residentId,
      houseNumber,
      intake: isIntake,
      clientName: clientName.trim(),
      weeklyRentCents: Math.round((Number(weeklyRent) || 0) * 100),
      moveInDate,
      contacts,
    });
    navigate(`/letters/${letter.id}`);
  }

  const onCls = 'min-h-11 rounded-md bg-accent px-2 text-sm font-semibold text-on-accent cursor-pointer';
  const offCls = 'min-h-11 rounded-md border border-line px-2 text-sm font-semibold text-muted cursor-pointer';

  return (
    <form onSubmit={submit} className="space-y-4">
      <Card className="space-y-4">
        <Field label="Resident">
          <select className={inputClass} value={residentId} onChange={(e) => pickResident(Number(e.target.value))}>
            {residents.map((r) => (
              <option key={r.id} value={r.id}>
                {r.displayName} · House {r.houseNumber}
              </option>
            ))}
          </select>
        </Field>
        <Field label="House">
          <select className={inputClass} value={houseNumber} onChange={(e) => pickHouse(Number(e.target.value))}>
            {HOUSES.map((h) => (
              <option key={h.id} value={h.id}>
                House {h.id} · {h.intake ? 'intake' : 'housing only'} — {h.street}, {h.city}
              </option>
            ))}
          </select>
        </Field>
        {houseInfo.intake ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setKind('intake');
                setContacts(defaultLetterContacts(houseInfo.id, true));
              }}
              className={kind === 'intake' ? onCls : offCls}
            >
              Intake client
            </button>
            <button
              type="button"
              onClick={() => {
                setKind('housing');
                setContacts(defaultLetterContacts(houseInfo.id, false));
              }}
              className={kind === 'housing' ? onCls : offCls}
            >
              Housing only
            </button>
          </div>
        ) : (
          <p className="text-sm text-muted">
            This house is not an intake house, so Redemption stays off the letter.
          </p>
        )}
        <Field label="Name on the letter">
          <input className={inputClass} value={clientName} onChange={(e) => setClientName(e.target.value)} required />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Move-in date">
            <input className={inputClass} type="date" value={moveInDate} onChange={(e) => setMoveInDate(e.target.value)} />
          </Field>
          <Field label="Weekly rent ($)">
            <input className={inputClass} type="number" min={0} step="1" value={weeklyRent} onChange={(e) => setWeeklyRent(e.target.value)} />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {LETTER_CONTACT_ROLES.map((role) => (
            <Field key={role.id} label={role.label}>
              <select
                className={inputClass}
                value={contacts[role.id]}
                onChange={(e) => setContacts((prev) => ({ ...prev, [role.id]: e.target.value }))}
              >
                <option value="">Leave off the letter</option>
                {STAFF_DIRECTORY.map((s) => (
                  <option key={s.id} value={s.id}>
                    {[s.name, s.phone].filter(Boolean).join(' · ')}
                  </option>
                ))}
              </select>
            </Field>
          ))}
        </div>
        <Button type="submit">Save welcome letter</Button>
      </Card>
    </form>
  );
}

export function LetterDetailPage({ id }: { id: number }) {
  const { state, access, signWelcomeLetter, voidWelcomeLetter } = useStore();
  const letter = state.letters.find((l) => l.id === id);
  const [name, setName] = useState('');
  const [sigData, setSigData] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmVoid, setConfirmVoid] = useState(false);

  if (!access) return null;
  if (!letter) return <Banner tone="error">Welcome letter not found.</Banner>;

  const isAdmin = access.kind === 'admin';
  const resident = state.residents.find((r) => r.id === letter.residentId);
  const house = getHouse(letter.houseNumber);
  const copy = buildWelcomeLetterCopy({
    clientName: letter.clientName,
    houseNumber: letter.houseNumber,
    intake: letter.intake,
    rent: formatMoney(letter.weeklyRentCents),
    moved: letter.moveInDate ? formatLongDate(letter.moveInDate) : '',
  });
  const canSign = access.kind === 'client' && letter.status === 'open';
  const effectiveName = name || letter.clientName;

  function handleSign() {
    setErr(null);
    if (!sigData) return setErr('Draw your signature, or use your name.');
    if (!agree) return setErr('Check the box after reading the letter.');
    signWelcomeLetter(letter!.id, effectiveName.trim(), sigData);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="no-print flex flex-wrap gap-2">
        <Link href="/letters?resident=0" className={buttonClass('quiet', 'sm')}>
          All letters
        </Link>
        <Button tone="quiet" size="sm" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          Export PDF / Print
        </Button>
        {isAdmin && letter.status !== 'void' ? (
          <Button tone="danger" size="sm" onClick={() => setConfirmVoid(true)}>
            Void
          </Button>
        ) : null}
      </div>

      {confirmVoid ? (
        <ConfirmBox
          question="Void this welcome letter?"
          confirmLabel="Void letter"
          onConfirm={() => {
            voidWelcomeLetter(letter.id);
            setConfirmVoid(false);
          }}
          onCancel={() => setConfirmVoid(false)}
        />
      ) : null}

      {isAdmin && resident && letter.status !== 'void' ? (
        <ShareInviteCard code={resident.claimCode} next={`/letters/${letter.id}`} label="Share welcome letter" />
      ) : null}

      <article className="rounded-lg border border-line bg-card p-5 shadow-sm print:border-0 print:shadow-none">
        <header className="border-b border-line pb-4">
          <div className={`flex items-center gap-4 ${letter.intake ? 'justify-between' : ''}`}>
            <PrintLogo className="h-20" />
            {letter.intake ? (
              <img
                src={LOGO_REDEMPTION}
                alt="Redemption Addiction Treatment"
                className="h-14 w-auto max-w-[55%] object-contain"
                referrerPolicy="no-referrer"
              />
            ) : null}
          </div>
          <p className="mt-3 text-sm font-semibold">Novak’s Recovery Housing</p>
          <p className="text-sm">Novak’s House {house.id}</p>
          <p className="text-sm text-muted">{house.street}</p>
          <p className="text-sm text-muted">{house.city}</p>
          <p className="mt-3 text-sm text-muted">
            {letter.number} · {statusLabel(letter.status)}
          </p>
        </header>

        <div className="mt-5 space-y-4 text-base leading-relaxed">
          <p>To whom it may concern,</p>
          <p>
            {copy.opening}
            <a
              href={ORG.scholarshipUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-accent-ink underline"
            >
              Attack Addiction housing scholarships
            </a>
            . It is the responsibility of the client to apply.
          </p>
          <p className="text-xs break-all text-muted">{ORG.scholarshipUrl}</p>
          <p>{copy.care}</p>
          <p>{copy.screens}</p>
          <p>{copy.blackout}</p>
          <p>
            {copy.rulesLead}
            <a
              href={ORG.oneStepUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-accent-ink underline"
            >
              One Step
            </a>
            {copy.rulesEnd}
          </p>
          <p className="text-xs break-all text-muted">{ORG.oneStepUrl}</p>
        </div>

        <div className="mt-6 grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
          <p className="text-xs font-semibold tracking-wide text-warn-ink uppercase sm:col-span-2">
            Contacts
          </p>
          {LETTER_CONTACT_ROLES.map((role) => {
            const person = STAFF_DIRECTORY.find((s) => s.id === letter.contacts[role.id]);
            if (!person) return null;
            return (
              <div key={role.id}>
                <p className="text-xs font-semibold tracking-wide text-muted uppercase">{role.label}</p>
                <p className="font-medium">{person.name}</p>
                <p className="text-sm tabular-nums">{person.phone}</p>
                {person.email ? <p className="text-sm text-muted">{person.email}</p> : null}
              </div>
            );
          })}
        </div>

        <SignatureDisplay
          signedName={letter.signedName}
          signedAt={letter.signedAt}
          signatureData={letter.signatureData}
          label="Client signature"
        />
      </article>

      {canSign ? (
        <Card className="no-print space-y-4">
          <h2 className="text-2xl">Sign this welcome letter</h2>
          <p className="text-sm text-muted">Signing means you have read this letter and it is true.</p>
          <Field label="Name">
            <input className={inputClass} value={effectiveName} onChange={(e) => setName(e.target.value)} />
          </Field>
          <SignaturePad name={effectiveName} onChange={setSigData} />
          <CheckboxRow
            label="I have read this welcome letter and I agree it is correct."
            checked={agree}
            onChange={setAgree}
          />
          {err ? <Banner tone="error">{err}</Banner> : null}
          <Button className="w-full" onClick={handleSign}>
            Sign welcome letter
          </Button>
        </Card>
      ) : null}
    </div>
  );
}
