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
import { ORG, buildContractTerms } from '../lib/constants';
import {
  addDays,
  contractStatusLabel,
  formatMediumDate,
  formatTimestamp,
  isCoordinator,
  todayIso,
} from '../lib/format';
import { Link, navigate } from '../lib/router';
import { useStore } from '../lib/store';

export function ContractsListPage() {
  const { state, access } = useStore();
  if (!access) return null;
  const isAdmin = access.kind === 'admin';
  const coord = isCoordinator(access);
  const myHouse = isAdmin && !coord ? access.profile.houseNumber : null;

  const list = state.contracts.filter((c) =>
    isAdmin ? (myHouse === null ? true : c.houseNumber === myHouse) : c.residentId === access.residentId
  );

  return (
    <div>
      <PageHeader
        eyebrow="House agreement"
        title="Contracts"
        lede={
          isAdmin
            ? 'Pick the terms, then send the link so the resident can sign.'
            : 'Read the terms. Sign only if you agree to live by them.'
        }
        action={
          isAdmin ? (
            <Link href="/contracts/new" className={buttonClass()}>
              New contract
            </Link>
          ) : null
        }
      />

      {list.length === 0 ? (
        <Card>
          <EmptyState title={isAdmin ? 'No contracts yet.' : 'Nothing has been sent to you yet.'}>
            {isAdmin ? 'Nice and quiet.' : 'When a contract is ready for you, it shows up here.'}
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-3">
          {list.map((c) => (
            <Link key={c.id} href={`/contracts/${c.id}`} className="block">
              <Card house={c.houseNumber} className="transition-colors hover:border-accent-deep">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-muted">{c.number}</p>
                    <p className="font-semibold">
                      {isAdmin ? c.residentName : 'Behavioral contract'}
                    </p>
                    <p className="text-sm text-muted">
                      {c.expiresOn ? `Ends ${formatMediumDate(c.expiresOn)}` : formatTimestamp(c.createdAt)}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-muted">
                    {contractStatusLabel(c.status, c.expiresOn)}
                  </span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function NewContractPage() {
  const { state, access, createContract } = useStore();
  const coord = isCoordinator(access);
  const myHouse = access?.kind === 'admin' && !coord ? access.profile.houseNumber : null;
  const residents = state.residents.filter(
    (r) => r.status === 'active' && (myHouse === null || r.houseNumber === myHouse)
  );

  const [residentId, setResidentId] = useState(residents[0]?.id ?? 0);
  const [meetingRequired, setMeetingRequired] = useState(true);
  const [meetingCount, setMeetingCount] = useState(5);
  const [b1, setB1] = useState(false);
  const [b2, setB2] = useState(false);
  const [b3, setB3] = useState(false);
  const [medsLocked, setMedsLocked] = useState(false);
  const [customText, setCustomText] = useState('');
  const [expiresOn, setExpiresOn] = useState(() => addDays(todayIso(), 30));

  if (!access || access.kind !== 'admin') {
    return <Banner tone="error">Only staff can write a contract.</Banner>;
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!residentId) return;
    const customTerms = customText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const c = createContract({
      residentId,
      meetingRequired,
      meetingCount: Number(meetingCount) || 5,
      blackoutNoOvernights: b1,
      blackoutEssentialOnly: b2,
      blackoutWithHousemate: b3,
      medsLocked,
      customTerms,
      expiresOn,
    });
    navigate(`/contracts/${c.id}`);
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-4">
      <PageHeader
        eyebrow="New agreement"
        title="Behavioral contract"
        lede="Turn on the terms that apply. The resident reads this and signs it."
      />
      <Card className="space-y-4">
        <Field label="Resident">
          <select className={inputClass} value={residentId} onChange={(e) => setResidentId(Number(e.target.value))} required>
            {residents.map((r) => (
              <option key={r.id} value={r.id}>
                {r.displayName} · House {r.houseNumber}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Ends on">
          <input className={inputClass} type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
        </Field>
        <div className="space-y-1 border-t border-line pt-3">
          <CheckboxRow label="Weekly 12-step meetings required" checked={meetingRequired} onChange={setMeetingRequired} />
          {meetingRequired ? (
            <div className="pl-8 pb-2">
              <Field label="Meetings per week">
                <input className={inputClass} type="number" min={1} max={14} value={meetingCount} onChange={(e) => setMeetingCount(Number(e.target.value))} />
              </Field>
            </div>
          ) : null}
          <CheckboxRow label="Blackout, level 1 — no overnights away from the house" checked={b1} onChange={setB1} />
          <CheckboxRow label="Blackout, level 2 — leave only for meetings, work, and treatment" checked={b2} onChange={setB2} />
          <CheckboxRow label="Blackout, level 3 — leave only with a house mate" checked={b3} onChange={setB3} />
          <CheckboxRow label="Medications kept locked and subject to counting" checked={medsLocked} onChange={setMedsLocked} />
        </div>
        <Field label="Additional terms (one per line)">
          <textarea className={`${inputClass} py-2`} rows={3} value={customText} onChange={(e) => setCustomText(e.target.value)} placeholder="Any extra agreed expectations" />
        </Field>
      </Card>
      <div className="flex gap-2">
        <Button type="submit">Create contract</Button>
        <Link href="/contracts" className={buttonClass('quiet')}>
          Cancel
        </Link>
      </div>
    </form>
  );
}

export function ContractDetailPage({ id }: { id: number }) {
  const { state, access, signContract, voidContract } = useStore();
  const c = state.contracts.find((x) => x.id === id);
  const [name, setName] = useState('');
  const [sigData, setSigData] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmVoid, setConfirmVoid] = useState(false);

  if (!access) return null;
  if (!c) return <Banner tone="error">Contract not found.</Banner>;

  const isAdmin = access.kind === 'admin';
  const resident = state.residents.find((r) => r.id === c.residentId);
  const terms = buildContractTerms(c);
  const canSign = access.kind === 'client' && c.status === 'open';
  const effectiveName = name || (access.kind === 'client' ? access.residentName : '');

  function handleSign() {
    setErr(null);
    if (!sigData) return setErr('Draw your signature, or use your name.');
    if (!agree) return setErr('Check the box after you read the terms.');
    signContract(c!.id, effectiveName.trim() || c!.residentName, sigData);
  }

  return (
    <article className="mx-auto max-w-2xl space-y-4">
      <div className="no-print flex flex-wrap gap-2">
        <Link href="/contracts" className={buttonClass('quiet', 'sm')}>
          All contracts
        </Link>
        <Button tone="quiet" size="sm" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          Export PDF / Print
        </Button>
        {isAdmin && c.status === 'open' ? (
          <Button tone="danger" size="sm" onClick={() => setConfirmVoid(true)}>
            Void
          </Button>
        ) : null}
      </div>

      {confirmVoid ? (
        <ConfirmBox
          question="Void this contract?"
          confirmLabel="Void contract"
          onConfirm={() => {
            voidContract(c.id);
            setConfirmVoid(false);
          }}
          onCancel={() => setConfirmVoid(false)}
        />
      ) : null}

      {isAdmin && resident && c.status !== 'void' ? (
        <ShareInviteCard code={resident.claimCode} next={`/contracts/${c.id}`} label="Share behavioral contract" />
      ) : null}

      <div className="rounded-lg border border-line bg-card p-5 shadow-sm print:border-0 print:shadow-none">
        <PrintLogo className="h-24" />
        <p className="mt-3 text-xs text-muted">{ORG.street}</p>
        <p className="text-xs text-muted">{ORG.city}</p>
        <div className="mt-4 flex items-start justify-between gap-3">
          <div>
            <p className="font-display text-3xl leading-none">Behavioral contract</p>
            <p className="mt-2 text-sm text-muted">{c.number}</p>
          </div>
          <p className="text-sm font-semibold text-muted">
            {contractStatusLabel(c.status, c.expiresOn)}
          </p>
        </div>

        <p className="mt-4 text-sm">
          For <span className="font-semibold">{c.residentName}</span> (House {c.houseNumber})
        </p>
        <p className="mt-3 text-sm">
          I agree to these terms while I live at Novaks House
          {c.expiresOn ? ` through ${formatMediumDate(c.expiresOn)}` : ''}:
        </p>

        <ol className="mt-4 space-y-3 border-t border-line pt-4">
          {terms.map((t, i) => (
            <li key={i} className="text-sm">
              <p className="font-semibold">{t.heading}</p>
              <p className="text-muted">{t.body}</p>
            </li>
          ))}
        </ol>

        <p className="mt-5 text-xs text-muted">
          Not following the terms of this contract is grounds for discharge at the house manager’s
          discretion.
        </p>

        <SignatureDisplay signedName={c.signedName} signedAt={c.signedAt} signatureData={c.signatureData} />
      </div>

      {canSign ? (
        <Card className="no-print space-y-4">
          <h2 className="text-2xl">Sign this contract</h2>
          <Field label="Name">
            <input className={inputClass} value={effectiveName} onChange={(e) => setName(e.target.value)} />
          </Field>
          <SignaturePad name={effectiveName} onChange={setSigData} />
          <CheckboxRow
            label="I have read these terms and I agree to live by them."
            checked={agree}
            onChange={setAgree}
          />
          {err ? <Banner tone="error">{err}</Banner> : null}
          <Button className="w-full" onClick={handleSign}>
            Sign contract
          </Button>
        </Card>
      ) : null}
    </article>
  );
}
