import React, { useEffect, useState } from 'react';
import {
  BedDouble,
  BookOpen,
  ClipboardCheck,
  ClipboardList,
  FileSignature,
  FileSpreadsheet,
  GraduationCap,
  History,
  Home,
  LogOut,
  Mail,
  MoreHorizontal,
  Receipt,
  ShieldCheck,
  UserCheck,
  UserMinus,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { HOUSES, ORG } from '../lib/constants';
import {
  canSeeVisitors,
  cn,
  isCoordinator,
  isHouse4Theme,
  ownHouseOf,
} from '../lib/format';
import { Link, useHashLocation } from '../lib/router';
import { useStore } from '../lib/store';
import { BrandLogo } from './ui';

interface NavPlace {
  to: string;
  label: string;
  icon: LucideIcon;
}

function useIsDesktop(): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setMatches(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return matches;
}

function activeNavTarget(path: string, places: NavPlace[]): string | null {
  let best: string | null = null;
  let bestLen = -1;
  for (const p of places) {
    const base = p.to.split('?')[0];
    const hit = base === '/' ? path === '/' : path === base || path.startsWith(`${base}/`);
    if (hit && base.length > bestLen) {
      best = p.to;
      bestLen = base.length;
    }
  }
  return best;
}

function roleLabel(staffTitle: string | undefined, houseNumber: number | null): string {
  if ((staffTitle || 'Housing coordinator') === 'House manager' && houseNumber) {
    const h = HOUSES.find((x) => x.id === houseNumber);
    return h ? `House manager · House ${h.id}` : 'House manager';
  }
  return 'Housing coordinator · All houses';
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { currentUser, access, state, signOut } = useStore();
  const { path } = useHashLocation();
  const isDesktop = useIsDesktop();
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    setMoreOpen(false);
  }, [path, isDesktop]);

  if (!currentUser || !access) return null;

  const isAdmin = access.kind === 'admin';
  const coord = isCoordinator(access);
  const ownHouse = ownHouseOf(access);
  const pink = isHouse4Theme(access);

  const visibleNotices = isAdmin
    ? state.notices.filter(
        (n) =>
          !n.dismissed &&
          (coord ? true : n.houseNumber === access.profile.houseNumber)
      )
    : [];
  const hasNotices = visibleNotices.length > 0;

  const pHome: NavPlace = { to: '/', label: 'Home', icon: Home };
  const pInvoices: NavPlace = { to: '/invoices', label: 'Invoices', icon: Receipt };
  const pMeetings: NavPlace = { to: '/meetings', label: 'Meetings', icon: ClipboardCheck };
  const pContracts: NavPlace = { to: '/contracts', label: 'Contract', icon: FileSignature };
  const pMinutes: NavPlace = { to: '/minutes', label: 'Minutes', icon: ClipboardList };
  const pResidents: NavPlace = { to: '/residents', label: 'Residents', icon: Users };
  const pLedger: NavPlace = { to: '/ledger', label: 'Ledger', icon: BookOpen };
  const pSheets: NavPlace = { to: '/sheets', label: 'Drive & Sheets', icon: FileSpreadsheet };
  const pBeds: NavPlace = { to: '/beds', label: 'Beds', icon: BedDouble };
  const pScholarships: NavPlace = { to: '/scholarships', label: 'Scholarships', icon: GraduationCap };
  const pFormer: NavPlace = { to: '/residents/former', label: 'Former residents', icon: UserMinus };
  const pVisitors: NavPlace = { to: '/visitors', label: 'Visitors', icon: UserCheck };
  const pLetters: NavPlace = { to: '/letters?resident=0', label: 'Welcome letter', icon: Mail };
  const pAudit: NavPlace = { to: '/audit', label: 'Audit log', icon: History };
  const pAccounts: NavPlace = { to: '/accounts', label: 'Accounts', icon: ShieldCheck };

  const visitorList = canSeeVisitors(access) ? [pVisitors] : [];
  const primaryTabs: NavPlace[] = isAdmin
    ? [pHome, pInvoices, pResidents, pLedger]
    : [pHome, pInvoices, pMeetings, pContracts];

  const morePlaces: NavPlace[] = isAdmin
    ? [pSheets, pMeetings, pContracts, pMinutes, pBeds, pScholarships, pFormer, ...visitorList, pLetters, pAudit, ...(coord ? [pAccounts] : [])]
    : [pVisitors, pLetters];

  const groups: { title: string; places: NavPlace[] }[] = isAdmin
    ? [
        { title: 'Money', places: [pHome, pInvoices, pLedger, pSheets, pScholarships] },
        { title: 'People', places: [pResidents, pBeds, pFormer, ...visitorList] },
        { title: 'Paperwork', places: [pMeetings, pContracts, pMinutes, pLetters, pAudit, ...(coord ? [pAccounts] : [])] },
      ]
    : [{ title: '', places: [pHome, pInvoices, pMeetings, pContracts, pVisitors, pLetters] }];

  const allPlaces = [...primaryTabs, ...morePlaces];
  const active = activeNavTarget(path, allPlaces);
  const inMore = !!active && morePlaces.some((p) => p.to === active);

  const displayName = currentUser.name || currentUser.email;
  const subLabel = isAdmin
    ? roleLabel(access.profile.staffTitle, access.profile.houseNumber)
    : `House ${access.houseNumber}`;
  const sameAsResident =
    !isAdmin && displayName.trim().toLowerCase() === access.residentName.trim().toLowerCase();

  const tabCls =
    'relative flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 px-0.5 text-[0.75rem] leading-none font-semibold';
  const tabBar = 'absolute top-0 left-1/2 h-1 w-10 -translate-x-1/2 rounded-b-full bg-accent';

  return (
    <div className="min-h-screen bg-page text-ink">
      <header className="on-chrome no-print sticky top-0 z-30 bg-chrome pt-[var(--safe-top)] text-chrome-ink">
        <div className="flex h-16 items-center justify-between gap-3 pr-[max(1rem,var(--safe-right))] pl-[max(1rem,var(--safe-left))] lg:px-5">
          <Link href="/" className="flex min-h-11 shrink-0 items-center gap-3 rounded-md">
            <BrandLogo pink={pink} className={pink ? 'h-14' : 'h-12'} />
            <span className="hidden text-sm font-semibold tracking-wide text-chrome-muted sm:block whitespace-nowrap">
              {ORG.appName}
            </span>
          </Link>
          <div className="min-w-0 text-right leading-tight">
            {isAdmin ? (
              <>
                <p className="truncate text-sm font-semibold">{displayName}</p>
                <p className="truncate text-xs text-chrome-muted">
                  <span>{subLabel}</span>
                  {ownHouse !== null ? (
                    <span className="hidden lg:inline"> · manages House {ownHouse}</span>
                  ) : null}
                </p>
              </>
            ) : (
              <>
                <p className="truncate text-sm font-semibold">{access.residentName}</p>
                <p className="truncate text-xs text-chrome-muted">
                  <span>{subLabel}</span>
                  {!sameAsResident ? <span> · {displayName}</span> : null}
                </p>
              </>
            )}
          </div>
        </div>
        <div className="h-1 bg-accent" aria-hidden="true" />
      </header>

      {isDesktop ? (
        <aside className="no-print fixed top-[calc(4.25rem+var(--safe-top))] bottom-0 left-0 z-20 flex w-60 flex-col overflow-y-auto border-r border-line bg-card px-3 py-4">
          <nav aria-label="Main" className="space-y-4">
            {groups.map((g) => (
              <div key={g.title || 'main'}>
                {g.title ? (
                  <p className="mb-1 px-3 text-xs font-bold tracking-wider text-muted uppercase">
                    {g.title}
                  </p>
                ) : null}
                <ul className="space-y-0.5">
                  {g.places.map((pl) => {
                    const isAct = active === pl.to;
                    const Icon = pl.icon;
                    return (
                      <li key={pl.to}>
                        <Link
                          href={pl.to}
                          aria-current={isAct ? 'page' : undefined}
                          className={cn(
                            'relative flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-semibold transition-colors',
                            isAct ? 'bg-accent-soft text-accent-ink' : 'text-ink hover:bg-page'
                          )}
                        >
                          {isAct ? (
                            <span className="absolute inset-y-2 left-0 w-1 rounded-full bg-accent" aria-hidden="true" />
                          ) : null}
                          <Icon
                            className={cn('size-5 shrink-0', !isAct && 'text-muted')}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1 truncate">{pl.label}</span>
                          {pl.to === '/' && hasNotices ? (
                            <span
                              className="text-xs font-bold text-danger-ink tabular-nums"
                              aria-label={`${visibleNotices.length} items to review`}
                            >
                              {visibleNotices.length}
                            </span>
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
          <div className="mt-auto border-t border-line pt-3">
            <button
              type="button"
              onClick={signOut}
              className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-sm font-semibold text-ink transition-colors hover:bg-page cursor-pointer"
            >
              <LogOut className="size-5 shrink-0 text-muted" strokeWidth={1.75} aria-hidden="true" />
              Sign out
            </button>
          </div>
        </aside>
      ) : null}

      <div className="app-content lg:pl-60">
        <main className="app-main mx-auto w-full max-w-5xl pt-6 pr-[max(1rem,var(--safe-right))] pl-[max(1rem,var(--safe-left))] lg:px-8 lg:pt-8">
          {children}
        </main>
      </div>

      {!isDesktop ? (
        <nav
          className="no-print fixed inset-x-0 bottom-0 z-50 border-t border-line bg-card shadow-up"
          aria-label="Main"
        >
          <div className="mx-auto flex max-w-2xl pr-[var(--safe-right)] pb-[var(--safe-bottom)] pl-[var(--safe-left)]">
            {primaryTabs.map((pl) => {
              const isAct = active === pl.to;
              const Icon = pl.icon;
              return (
                <Link
                  key={pl.to}
                  href={pl.to}
                  aria-current={isAct ? 'page' : undefined}
                  className={cn(tabCls, isAct ? 'text-accent-ink' : 'text-muted')}
                >
                  {isAct ? <span className={tabBar} aria-hidden="true" /> : null}
                  <Icon className="size-6" strokeWidth={isAct ? 2.25 : 1.75} aria-hidden="true" />
                  <span className="truncate">{pl.label}</span>
                </Link>
              );
            })}
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
              className={cn(tabCls, moreOpen || inMore ? 'text-accent-ink' : 'text-muted', 'cursor-pointer')}
            >
              {moreOpen || inMore ? <span className={tabBar} aria-hidden="true" /> : null}
              <MoreHorizontal className="size-6" strokeWidth={moreOpen || inMore ? 2.25 : 1.75} aria-hidden="true" />
              More
            </button>
          </div>
        </nav>
      ) : null}

      {!isDesktop && moreOpen ? (
        <div className="no-print fixed inset-0 z-40 flex items-end bg-black/45 fade-in" onClick={() => setMoreOpen(false)}>
          <div
            role="dialog"
            aria-label="More pages"
            className="sheet-up max-h-[80vh] w-full overflow-y-auto rounded-t-2xl bg-card p-4 pb-[calc(5.5rem+var(--safe-bottom))] shadow-md"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="font-semibold">More</p>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMoreOpen(false)}
                className="grid size-11 place-items-center rounded-md text-muted hover:bg-page hover:text-ink cursor-pointer"
              >
                <X className="size-5" />
              </button>
            </div>
            <ul className="grid grid-cols-2 gap-2">
              {morePlaces.map((pl) => {
                const isAct = active === pl.to;
                const Icon = pl.icon;
                return (
                  <li key={pl.to}>
                    <Link
                      href={pl.to}
                      onClick={() => setMoreOpen(false)}
                      aria-current={isAct ? 'page' : undefined}
                      className={cn(
                        'flex min-h-14 items-center gap-3 rounded-lg border px-3 text-sm leading-tight font-semibold',
                        isAct ? 'border-accent-deep bg-accent-soft text-accent-ink' : 'border-line bg-card text-ink'
                      )}
                    >
                      <Icon className={cn('size-5 shrink-0', !isAct && 'text-muted')} strokeWidth={1.75} aria-hidden="true" />
                      <span className="truncate">{pl.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 rounded-lg bg-page p-2">
              <p className="px-3 pt-1 text-xs text-muted">Signed in as</p>
              <p className="px-3 pb-1 text-sm font-semibold break-words">
                {displayName}
                <span className="block font-normal text-muted">
                  {subLabel}
                  {ownHouse !== null ? ` · manages House ${ownHouse}` : ''}
                </span>
              </p>
              <button
                type="button"
                onClick={signOut}
                className="mt-1 flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-sm font-semibold text-ink hover:bg-card cursor-pointer"
              >
                <LogOut className="size-5 text-muted" aria-hidden="true" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
