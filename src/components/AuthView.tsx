import React, { useEffect, useState } from 'react';
import { googleSignIn } from '../lib/googleAuth';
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
    signIn,
    signInDemo,
    signInWithGoogleAccount,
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
  const [claimCode, setClaimCode] = useState(pendingInviteCode);
  const [forgot, setForgot] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  useEffect(() => {
    if (pendingInviteCode) {
      setMode('up');
      setKind('resident');
      setClaimCode(pendingInviteCode);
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
      const res = signUp({ name, email, password, kind, staffTitle, houseNumber, claimCode });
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

  const demoAccounts = [
    { id: 1, title: 'Housing coordinator', sub: 'All 6 houses · Hannah Cole' },
    { id: 2, title: 'House manager · House 4', sub: 'Pink star theme · Nadia Alvarez' },
    { id: 4, title: 'Resident · House 4', sub: 'Samira Patel · balance & sign' },
    { id: 5, title: 'Resident · House 1', sub: 'Marcus Reid · partial invoice' },
  ];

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
              <SegmentTab on={kind === 'staff'} onClick={() => setKind('staff')}>
                Staff
              </SegmentTab>
              <SegmentTab on={kind === 'resident'} onClick={() => setKind('resident')}>
                Resident
              </SegmentTab>
            </div>
            <Field label="Name">
              <input
                className={inputClass}
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                required
              />
            </Field>
          </>
        ) : null}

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
          <Field label="Resident code" hint="The code your coordinator gave you (demo: NH-3M7Y2K).">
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

        {error ? <Banner tone="error">{error}</Banner> : null}

        <Button type="submit" className="w-full">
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

        <div className="border-t border-line pt-4 space-y-3">
          <div>
            <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">
              Staff Google Shared Drive &amp; Sheets
            </p>
            <GoogleSignInButton
              className="w-full"
              disabled={googleBusy}
              onClick={async () => {
                setError(null);
                setGoogleBusy(true);
                try {
                  const res = await googleSignIn();
                  signInWithGoogleAccount({
                    email: res.user.email,
                    displayName: res.user.displayName,
                  });
                  finishAndRoute();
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

          <div className="pt-1">
            <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">
              Quick sign-in (demo data)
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
