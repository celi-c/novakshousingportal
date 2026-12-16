import React, { useEffect, useState } from 'react';
import { googleSignInBasic } from '../lib/googleAuth';
import { LOGIN_LEDE, ORG } from '../lib/constants';
import { safeNextPath } from '../lib/format';
import { navigate } from '../lib/router';
import { useStore } from '../lib/store';
import type { StaffTitle } from '../lib/types';
import { GoogleSignInButton } from './GoogleSignInButton';
import { Banner, BrandLogo, Button, Field, HouseSelect, SegmentTab, inputClass } from './ui';

export function AuthFrame({ lede, children }: { lede?: string; children: React.ReactNode }) {
  const linkCls =
    'inline-flex min-h-11 items-center rounded-sm px-0.5 underline decoration-chrome-muted/50 underline-offset-4 hover:text-chrome-ink';
  return (
    <div className="grip-bg on-chrome min-h-screen text-chrome-ink">
      <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center pr-[max(1rem,var(--safe-right))] pl-[max(1rem,var(--safe-left))] pt-[calc(2rem+var(--safe-top))] pb-[calc(1.5rem+var(--safe-bottom))]">
        <div className="mb-6 text-center">
          <BrandLogo className="mx-auto h-40 sm:h-44" />
          <p className="mt-4 font-display text-2xl leading-tight">Be the Change You Seek.</p>
          {lede ? <p className="mx-auto mt-2 max-w-xs text-base text-chrome-muted">{lede}</p> : null}
        </div>
        <div className="on-card rounded-xl bg-card p-5 text-ink shadow-md">{children}</div>
        <footer className="mt-5 text-center text-sm text-chrome-muted">
          <nav
            aria-label="About this app"
            className="flex flex-wrap items-center justify-center gap-x-1.5 text-[0.9375rem]"
          >
            {[
              ['about', 'About'],
              ['privacy', 'Privacy'],
              ['terms', 'Terms'],
            ].map(([slug, label]) => (
              <span key={slug} className="inline-flex items-center gap-x-1.5">
                <a href={`/${slug}.html`} target="_blank" rel="noopener noreferrer" className={linkCls}>
                  {label}
                </a>
                <span aria-hidden="true">·</span>
              </span>
            ))}
            <a href={ORG.phoneHref} className={`${linkCls} whitespace-nowrap tabular-nums`}>
              {ORG.letterPhone}
            </a>
          </nav>
          <p className="mt-1 text-xs">In partnership with Redemption Addiction Treatment Center</p>
        </footer>
      </main>
    </div>
  );
}

function describeDestination(path: string): string {
  if (path.startsWith('/meetings/')) return 'your attendance list';
  if (path.startsWith('/contracts/')) return 'the contract';
  if (path.startsWith('/minutes/')) return 'your house meeting check-in';
  if (path.startsWith('/letters/')) return 'your welcome letter';
  if (path.startsWith('/invoices/')) return 'the invoice';
  return 'your ledger';
}

export function LoginView() {
  const {
    state,
    accountPolicy,
    signIn,
    signInDemo,
    signInWithGoogleAccount,
    joinStaffWithHouseKey,
    claimResidentWithGoogle,
    signUp,
    requestPasswordReset,
    pendingInviteCode,
    pendingNextPath,
    clearPendingInvite,
  } = useStore();

  const [mode, setMode] = useState<'in' | 'up'>(pendingInviteCode ? 'up' : 'in');
  const [kind, setKind] = useState<'staff' | 'resident'>('resident');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [staffTitle, setStaffTitle] = useState<StaffTitle>('House manager');
  const [houseNumber, setHouseNumber] = useState(4);
  const [houseKeyInput, setHouseKeyInput] = useState('');
  const [claimCode, setClaimCode] = useState(pendingInviteCode);
  const [forgot, setForgot] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [pendingGoogleLink, setPendingGoogleLink] = useState<{
    email: string;
    displayName: string;
  } | null>(null);
  const [googleLinkTab, setGoogleLinkTab] = useState<'staff' | 'resident'>('staff');
  const [googleStaffRole, setGoogleStaffRole] = useState<StaffTitle>('House manager');
  const [googleStaffHouse, setGoogleStaffHouse] = useState(4);
  const [googleHouseKey, setGoogleHouseKey] = useState('');
  const [googleClaimCode, setGoogleClaimCode] = useState(pendingInviteCode);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  useEffect(() => {
    if (pendingInviteCode) {
      setMode('up');
      setKind('resident');
      setClaimCode(pendingInviteCode);
      setGoogleClaimCode(pendingInviteCode);
      setGoogleLinkTab('resident');
    }
  }, [pendingInviteCode]);

  function finishAndRoute() {
    const dest = safeNextPath(pendingNextPath);
    clearPendingInvite();
    navigate(dest || '/', { replace: true });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOk(null);
    if (mode === 'in') {
      const res = signIn(email, password);
      if (res.ok) finishAndRoute();
      else setError(res.error);
    } else {
      const res = signUp({
        name,
        email,
        password,
        kind,
        staffTitle,
        houseNumber,
        houseKey: houseKeyInput,
        claimCode,
      });
      if (res.ok) finishAndRoute();
      else setError(res.error);
    }
  }

  function handleForgot(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    requestPasswordReset(email);
    setOk(
      'If that email has an account, the housing coordinator has been asked to send you a reset link.'
    );
  }

  if (forgot) {
    return (
      <AuthFrame lede={LOGIN_LEDE}>
        <form onSubmit={handleForgot} className="space-y-4">
          <div>
            <h1 className="font-display text-2xl leading-tight">Reset password</h1>
            <p className="mt-2 text-sm text-muted">
              Enter the email on the account. The housing coordinator gets the request and sends you
              a link that works once and expires in an hour.
            </p>
          </div>
          <Field label="Email">
            <input
              className={inputClass}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </Field>
          {error ? <Banner tone="error">{error}</Banner> : null}
          {ok ? <Banner tone="ok">{ok}</Banner> : null}
          <Button type="submit" className="w-full">
            Ask for a link
          </Button>
          <button
            type="button"
            className="min-h-11 w-full rounded-md text-sm font-semibold text-accent-ink underline decoration-accent-deep/40 underline-offset-4 hover:decoration-accent-deep cursor-pointer"
            onClick={() => {
              setForgot(false);
              setError(null);
              setOk(null);
            }}
          >
            Back to sign in
          </button>
        </form>
      </AuthFrame>
    );
  }

  const showSampleDemo = !state.seededFromBackupAt;
  const demoAccounts = [
    { id: 1, title: 'Housing coordinator', sub: 'All 6 houses · Hannah Cole' },
    { id: 2, title: 'House manager · House 4', sub: 'Pink star theme · Nadia Alvarez' },
    { id: 4, title: 'Resident · House 4', sub: 'Samira Patel · balance & sign' },
    { id: 5, title: 'Resident · House 1', sub: 'Marcus Reid · partial invoice' },
  ];

  const totalAccounts = state.accounts.length;
  const remainingSlots = Math.max(0, accountPolicy.maxAccounts - totalAccounts);
  const atLimit = totalAccounts >= accountPolicy.maxAccounts;
  const staffRestricted =
    mode === 'up' && kind === 'staff' && accountPolicy.staffSignupMode === 'coordinator_only';

  return (
    <AuthFrame lede={LOGIN_LEDE}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {pendingInviteCode ? (
          <p className="text-sm text-muted">
            This link is your invite. Create an account and you’ll open{' '}
            {describeDestination(pendingNextPath)}.
          </p>
        ) : null}

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-page p-1">
          <SegmentTab
            on={mode === 'in'}
            onClick={() => {
              setMode('in');
              setError(null);
            }}
          >
            Sign in
          </SegmentTab>
          <SegmentTab
            on={mode === 'up'}
            onClick={() => {
              setMode('up');
              setError(null);
            }}
          >
            New account
          </SegmentTab>
        </div>

        {mode === 'up' ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <SegmentTab
                on={kind === 'resident'}
                onClick={() => {
                  setKind('resident');
                  setError(null);
                }}
              >
                Resident
              </SegmentTab>
              <SegmentTab
                on={kind === 'staff'}
                onClick={() => {
                  setKind('staff');
                  setError(null);
                }}
              >
                Staff
              </SegmentTab>
            </div>

            {atLimit ? (
              <Banner tone="warn">
                This portal has reached its {accountPolicy.maxAccounts}-account limit. Ask the
                housing coordinator to free a slot, or sign in with an existing account.
              </Banner>
            ) : (
              <p className="text-xs text-muted tabular-nums">
                {kind === 'staff' && accountPolicy.staffSignupMode === 'house_key'
                  ? `Staff register with any personal email and the coordinator’s House Key (${remainingSlots} of ${accountPolicy.maxAccounts} slots left).`
                  : kind === 'staff' && accountPolicy.staffSignupMode === 'coordinator_only'
                    ? 'Staff accounts are managed by the housing coordinator right now.'
                    : `Use your personal email and ${kind === 'resident' ? 'resident code' : 'details'} (${remainingSlots} of ${accountPolicy.maxAccounts} slots left).`}
              </p>
            )}
          </>
        ) : null}

        {staffRestricted ? (
          <div className="space-y-3 rounded-lg border border-line bg-page p-3 text-sm">
            <p className="font-semibold text-ink">Staff accounts are added by the coordinator</p>
            <p className="text-muted">
              Ask the housing coordinator to pre-register your email in Accounts, then click
              Continue with Google below.
            </p>
            <Button
              type="button"
              tone="quiet"
              size="sm"
              onClick={() => setKind('resident')}
            >
              I’m a resident · use resident code
            </Button>
          </div>
        ) : (
          <>
            {mode === 'up' ? (
              <Field label="Name">
                <input
                  className={inputClass}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  required
                />
              </Field>
            ) : null}

            <Field
              label={mode === 'up' ? 'Personal email' : 'Email'}
              hint={
                mode === 'up'
                  ? 'Use your own personal email (e.g. Gmail, iCloud, Outlook).'
                  : undefined
              }
            >
              <input
                className={inputClass}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={mode === 'up' ? 'you@gmail.com' : undefined}
                autoComplete="email"
                required
              />
            </Field>

            <Field label="Password">
              <input
                className={inputClass}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                required
              />
            </Field>

            {mode === 'up' && kind === 'staff' ? (
              <div className="space-y-3">
                {accountPolicy.staffSignupMode === 'house_key' ? (
                  <Field
                    label="House Key"
                    hint="Get the House Key from the housing coordinator."
                  >
                    <input
                      className={inputClass}
                      value={houseKeyInput}
                      onChange={(e) => setHouseKeyInput(e.target.value)}
                      placeholder="XXXX-XXXX-XXXX-XXXX"
                      autoComplete="off"
                      required
                    />
                  </Field>
                ) : null}
                <Field label="Role">
                  <select
                    className={inputClass}
                    value={staffTitle}
                    onChange={(e) => setStaffTitle(e.target.value as StaffTitle)}
                  >
                    <option value="House manager">House manager</option>
                    <option value="Housing coordinator">Housing coordinator</option>
                  </select>
                </Field>
                {staffTitle === 'House manager' ? (
                  <Field label="House">
                    <HouseSelect value={houseNumber} onChange={setHouseNumber} />
                  </Field>
                ) : null}
              </div>
            ) : null}

            {mode === 'up' && kind === 'resident' ? (
              <Field
                label="Resident code"
                hint="The code from your house manager or coordinator."
              >
                <input
                  className={inputClass}
                  value={claimCode}
                  onChange={(e) => setClaimCode(e.target.value)}
                  autoCapitalize="characters"
                  autoComplete="off"
                  required
                />
              </Field>
            ) : null}

            {error && !pendingGoogleLink ? <Banner tone="error">{error}</Banner> : null}

            <Button type="submit" className="w-full" disabled={mode === 'up' && atLimit}>
              {mode === 'in' ? 'Sign in' : 'Create account'}
            </Button>

            {mode === 'in' ? (
              <button
                type="button"
                className="min-h-11 w-full rounded-md text-sm font-semibold text-accent-ink underline decoration-accent-deep/40 underline-offset-4 hover:decoration-accent-deep cursor-pointer"
                onClick={() => {
                  setForgot(true);
                  setError(null);
                }}
              >
                Forgot password?
              </button>
            ) : null}
          </>
        )}

        <div className="border-t border-line pt-4 space-y-3">
          {pendingGoogleLink ? (
            <div className="space-y-3 rounded-lg border border-accent-deep/40 bg-accent-soft/50 p-3">
              <div>
                <p className="text-sm font-semibold text-ink">
                  Finish setup for {pendingGoogleLink.email}
                </p>
                <p className="mt-1 text-xs text-muted">
                  Enter the coordinator’s House Key to join as staff, or enter your resident code to open your client portal.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-page p-1">
                <SegmentTab
                  on={googleLinkTab === 'staff'}
                  onClick={() => {
                    setGoogleLinkTab('staff');
                    setError(null);
                  }}
                >
                  Staff (House Key)
                </SegmentTab>
                <SegmentTab
                  on={googleLinkTab === 'resident'}
                  onClick={() => {
                    setGoogleLinkTab('resident');
                    setError(null);
                  }}
                >
                  Resident (Code)
                </SegmentTab>
              </div>

              {googleLinkTab === 'staff' ? (
                accountPolicy.staffSignupMode === 'coordinator_only' ? (
                  <p className="text-xs text-muted">
                    Self sign-up with a House Key is paused. Ask the housing coordinator to add{' '}
                    {pendingGoogleLink.email} in Accounts, or switch to the Resident tab.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <Field label="House Key" hint="Provided by the housing coordinator">
                      <input
                        className={inputClass}
                        value={googleHouseKey}
                        onChange={(e) => setGoogleHouseKey(e.target.value)}
                        placeholder="XXXX-XXXX-XXXX-XXXX"
                        autoComplete="off"
                      />
                    </Field>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Field label="Role">
                        <select
                          className={inputClass}
                          value={googleStaffRole}
                          onChange={(e) => setGoogleStaffRole(e.target.value as StaffTitle)}
                        >
                          <option value="House manager">House manager</option>
                          <option value="Housing coordinator">Housing coordinator</option>
                        </select>
                      </Field>
                      {googleStaffRole === 'House manager' ? (
                        <Field label="Assigned house">
                          <HouseSelect value={googleStaffHouse} onChange={setGoogleStaffHouse} />
                        </Field>
                      ) : null}
                    </div>
                  </div>
                )
              ) : (
                <Field label="Resident code" hint="From your house manager">
                  <input
                    className={inputClass}
                    value={googleClaimCode}
                    onChange={(e) => setGoogleClaimCode(e.target.value)}
                    autoCapitalize="characters"
                    autoComplete="off"
                  />
                </Field>
              )}

              {error ? <Banner tone="error">{error}</Banner> : null}

              <div className="flex flex-wrap gap-2">
                {googleLinkTab === 'staff' ? (
                  accountPolicy.staffSignupMode !== 'coordinator_only' ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={googleBusy}
                      onClick={async () => {
                        setError(null);
                        setGoogleBusy(true);
                        try {
                          const joined = await joinStaffWithHouseKey({
                            email: pendingGoogleLink.email,
                            name: pendingGoogleLink.displayName,
                            role: googleStaffRole,
                            houseNumber: googleStaffRole === 'House manager' ? googleStaffHouse : null,
                            houseKey: googleHouseKey,
                          });
                          if (joined.ok) {
                            setPendingGoogleLink(null);
                            finishAndRoute();
                          } else {
                            setError(joined.error);
                          }
                        } finally {
                          setGoogleBusy(false);
                        }
                      }}
                    >
                      {googleBusy ? 'Verifying…' : 'Join as staff'}
                    </Button>
                  ) : null
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={googleBusy}
                    onClick={async () => {
                      setError(null);
                      setGoogleBusy(true);
                      try {
                        const claimed = await claimResidentWithGoogle({
                          email: pendingGoogleLink.email,
                          name: pendingGoogleLink.displayName,
                          claimCode: googleClaimCode,
                        });
                        if (claimed.ok) {
                          setPendingGoogleLink(null);
                          finishAndRoute();
                        } else {
                          setError(claimed.error);
                        }
                      } finally {
                        setGoogleBusy(false);
                      }
                    }}
                  >
                    {googleBusy ? 'Opening…' : 'Open client portal'}
                  </Button>
                )}
                <Button
                  type="button"
                  tone="quiet"
                  size="sm"
                  onClick={() => {
                    setPendingGoogleLink(null);
                    setError(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div>
              <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">
                Google Sign-In (Personal or work email)
              </p>
              <GoogleSignInButton
                className="w-full"
                disabled={googleBusy}
                onClick={async () => {
                  setError(null);
                  setGoogleBusy(true);
                  try {
                    const res = await googleSignInBasic();
                    const gRes = await signInWithGoogleAccount({
                      email: res.user.email,
                      displayName: res.user.displayName,
                      firebaseUser: res.user,
                    });
                    if (gRes.ok) {
                      finishAndRoute();
                    } else if (gRes.reason === 'needs_key_or_code') {
                      setPendingGoogleLink({
                        email: gRes.email,
                        displayName: gRes.displayName,
                      });
                    } else {
                      setError(gRes.error);
                    }
                  } catch (err) {
                    setError(
                      err instanceof Error
                        ? err.message
                        : 'Google sign-in was cancelled or blocked.'
                    );
                  } finally {
                    setGoogleBusy(false);
                  }
                }}
              />
            </div>
          )}

          {showSampleDemo ? (
            <div className="pt-1">
              <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">
                Quick sign-in (demo sample)
              </p>
              <div className="grid gap-1.5">
                {demoAccounts.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      signInDemo(d.id);
                      finishAndRoute();
                    }}
                    className="flex min-h-11 items-center justify-between gap-2 rounded-md border border-line bg-page px-3 py-2 text-left text-sm transition-colors hover:border-accent-deep hover:bg-accent-soft cursor-pointer"
                  >
                    <span className="font-semibold text-ink">{d.title}</span>
                    <span className="truncate text-xs text-muted">{d.sub}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </form>
    </AuthFrame>
  );
}

export function ResetPasswordView({ token }: { token: string }) {
  const { resetPasswordWithToken } = useStore();
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!token) {
      setError('This reset link is missing. Ask for a new one from the sign-in page.');
      return;
    }
    if (pw.length < 8) {
      setError('Use at least 8 characters for the password.');
      return;
    }
    if (pw !== confirm) {
      setError("Those passwords don't match.");
      return;
    }
    const res = resetPasswordWithToken(token, pw);
    if (res.ok) setDone(true);
    else setError(res.error);
  }

  return (
    <AuthFrame>
      {done ? (
        <div className="space-y-4">
          <h1 className="font-display text-2xl leading-tight">Password saved</h1>
          <Banner tone="ok">Your new password is set. Sign in with it now.</Banner>
          <Button className="w-full" onClick={() => navigate('/', { replace: true })}>
            Go to sign in
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div>
            <h1 className="font-display text-2xl leading-tight">Set new password</h1>
            <p className="mt-2 text-sm text-muted">
              Use at least 8 characters and type it twice. This signs you out of other devices.
            </p>
          </div>
          {!token ? (
            <Banner tone="error">This reset link is missing. Ask for a new one from the sign-in page.</Banner>
          ) : null}
          <Field label="New password">
            <input
              className={inputClass}
              type="password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              required
            />
          </Field>
          <Field label="Type it again">
            <input
              className={inputClass}
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
          </Field>
          {error ? <Banner tone="error">{error}</Banner> : null}
          <Button type="submit" className="w-full" disabled={!token}>
            Save password
          </Button>
        </form>
      )}
    </AuthFrame>
  );
}
