import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  DEFAULT_HOUSE_KEY,
  exportAppStateBackup,
  fetchBundledBackupState,
  generateHouseKey,
} from './backup';
import {
  BOOTSTRAP_COORDINATOR_EMAILS,
  OperationType,
  auth,
  claimInviteInFirestore,
  claimResidentWithCodeInFirestore,
  db,
  diffAndSyncStateToFirestore,
  fetchUidRole,
  fetchWorkspaceMeta,
  handleFirestoreError,
  joinStaffWithHouseKeyInFirestore,
  loadWorkspaceFromFirestore,
  pushFullStateToFirestore,
  registerBootstrapCoordinatorRole,
  type UidRoleDoc,
} from './firebase';
import {
  formatInvoiceDueLabel,
  formatWeekRange,
  getFridaysInMonth,
  invoiceBalance,
  isHouse4Theme,
  makeClaimCode,
  nextMonth,
  todayIso,
} from './format';
import { computeLedgerRow } from './ledgerCalc';
import { createSeedState } from './seed';
import type {
  Access,
  Account,
  AccountPolicy,
  AccountRole,
  AppState,
  BackRentInvoice,
  BehavioralContract,
  FormerResident,
  HouseMinutes,
  Invoice,
  InvoiceDiscount,
  InvoiceStatus,
  LedgerRow,
  LetterContactRole,
  MeetingEntry,
  MeetingList,
  Pronoun,
  Resident,
  ScholarshipApplication,
  ScholarshipSource,
  SheetSyncConfig,
  StaffTitle,
  VisitStatus,
  VisitorRequest,
  WaitlistPerson,
  WaitlistStatus,
  WelcomeLetter,
} from './types';
import { googleSignOut } from './googleAuth';
import type { ParsedLedgerSheet, ParsedResidentsSheet } from './sheetSync';

const STORAGE_KEY = 'novaks_house_state_v1';

export const DEFAULT_ACCOUNT_POLICY: AccountPolicy = {
  houseKey: DEFAULT_HOUSE_KEY,
  staffSignupMode: 'house_key',
  maxAccounts: 100,
};

export interface CloudSyncStatus {
  active: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  error: string | null;
}

export type GoogleSignInResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'disabled' | 'needs_key_or_code' | 'limit_reached' | 'missing_email';
      email: string;
      displayName: string;
      error: string;
    };

function getNextClientNumber(
  residents: Pick<Resident, 'clientNumber'>[],
  formerResidents: Pick<FormerResident, 'clientNumber'>[] = []
): number {
  let max = 0;
  for (const r of residents) {
    if (typeof r.clientNumber === 'number' && Number.isFinite(r.clientNumber) && r.clientNumber > max) {
      max = r.clientNumber;
    }
  }
  for (const f of formerResidents) {
    if (typeof f.clientNumber === 'number' && Number.isFinite(f.clientNumber) && f.clientNumber > max) {
      max = f.clientNumber;
    }
  }
  return max + 1;
}

function normalizeLoadedState(raw: AppState): AppState {
  const mode = raw.accountPolicy?.staffSignupMode;
  const normalizedMode: AccountPolicy['staffSignupMode'] =
    mode === 'coordinator_only' || mode === 'open_up_to_limit' || mode === 'house_key'
      ? mode
      : 'house_key';

  const usedNumbers = new Set<number>();
  for (const r of raw.residents || []) {
    const n = (r as Partial<Resident>).clientNumber;
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) {
      usedNumbers.add(n);
    }
  }
  let fallbackNext = 1;
  const allocFallback = () => {
    while (usedNumbers.has(fallbackNext)) fallbackNext++;
    usedNumbers.add(fallbackNext);
    return fallbackNext++;
  };

  const normalizedResidents: Resident[] = [...(raw.residents || [])]
    .sort((a, b) => (a.clientNumber ?? a.id) - (b.clientNumber ?? b.id))
    .map((r) => {
      const existingNum = (r as Partial<Resident>).clientNumber;
      const clientNumber =
        typeof existingNum === 'number' && Number.isFinite(existingNum) && existingNum > 0
          ? existingNum
          : allocFallback();
      return { ...r, clientNumber };
    });

  const resNumById = new Map(normalizedResidents.map((r) => [r.id, r.clientNumber]));
  const normalizedFormer: FormerResident[] = (raw.formerResidents || []).map((f) => {
    if (typeof f.clientNumber === 'number' && f.clientNumber > 0) return f;
    const linkedNum = f.residentId !== null ? resNumById.get(f.residentId) ?? null : null;
    return linkedNum ? { ...f, clientNumber: linkedNum } : f;
  });

  return {
    ...raw,
    residents: normalizedResidents,
    formerResidents: normalizedFormer,
    accountPolicy: {
      houseKey: (raw.accountPolicy?.houseKey || DEFAULT_HOUSE_KEY).trim(),
      staffSignupMode: normalizedMode,
      maxAccounts: Number(raw.accountPolicy?.maxAccounts) || 100,
      ...(raw.accountPolicy?.staffDomain ? { staffDomain: raw.accountPolicy.staffDomain } : {}),
    },
  };
}

function loadState(): AppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeLoadedState(createSeedState());
    const parsed = JSON.parse(raw) as AppState;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.accounts)) {
      return normalizeLoadedState(createSeedState());
    }
    return normalizeLoadedState(parsed);
  } catch {
    return normalizeLoadedState(createSeedState());
  }
}

interface StoreContextValue {
  state: AppState;
  currentUser: Account | null;
  access: Access | null;
  cloudSync: CloudSyncStatus;
  pendingInviteCode: string;
  pendingNextPath: string;
  setPendingInvite: (code: string, nextPath?: string) => void;
  clearPendingInvite: () => void;

  // Auth
  accountPolicy: AccountPolicy;
  signIn: (email: string, password: string) => { ok: true } | { ok: false; error: string };
  signInDemo: (accountId: number) => void;
  signInWithGoogleAccount: (input: {
    email: string | null;
    displayName: string | null;
    firebaseUser?: User | null;
  }) => Promise<GoogleSignInResult>;
  joinStaffWithHouseKey: (input: {
    email: string;
    name: string;
    role: StaffTitle;
    houseNumber?: number | null;
    houseKey: string;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  claimResidentWithGoogle: (input: {
    email: string;
    name: string;
    claimCode: string;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  signUp: (input: {
    name: string;
    email: string;
    password: string;
    kind: 'staff' | 'resident';
    staffTitle?: StaffTitle;
    houseNumber?: number;
    houseKey?: string;
    claimCode?: string;
  }) => { ok: true } | { ok: false; error: string };
  requestPasswordReset: (email: string) => void;
  resetPasswordWithToken: (token: string, newPassword: string) => { ok: true } | { ok: false; error: string };
  signOut: () => void;
  resetDemoData: () => void;
  updateHouseKey: (newKey: string) => { ok: true; key: string } | { ok: false; error: string };
  rotateHouseKey: () => string;
  importBackupData: (nextState: AppState, sourceLabel: string) => Promise<void>;
  restoreBundledBackup: () => Promise<boolean>;
  exportBackupJson: () => string;

  // Notices
  dismissNotice: (id: number) => void;

  // Residents
  createResident: (input: {
    displayName: string;
    pronoun: Pronoun;
    houseNumber: number;
    weeklyRentCents: number;
    moveInDate: string;
    notes?: string;
    clientNumber?: number;
  }) => Resident;
  updateResident: (id: number, patch: Partial<Pick<Resident, 'clientNumber' | 'displayName' | 'pronoun' | 'houseNumber' | 'weeklyRentCents' | 'moveInDate' | 'notes'>>) => void;
  regenerateClaimCode: (id: number) => string;
  moveOutResident: (id: number, input: {
    moveOutDate: string;
    owedCents: number;
    ban: 'no' | 'yes';
    banReason: string;
    notes: string;
  }) => FormerResident;

  // Former residents
  updateFormerResident: (id: number, patch: Partial<Pick<FormerResident, 'ban' | 'banReason' | 'needsReview' | 'notes' | 'removed'>>) => void;
  addFormerPayment: (id: number, amountCents: number, method: string, note: string, paidDate?: string) => void;

  // Invoices
  createInvoice: (input: {
    residentId: number;
    weekStarts: string[];
    dueDate: string;
    rateCents: number;
    discounts: InvoiceDiscount[];
    pastDueCents: number;
    notes: string;
    recordsOnly?: boolean;
    initialPayment?: { amountCents: number; method: string; paidDate: string; note?: string } | null;
  }) => Invoice;
  signInvoice: (id: number, signedName: string, signatureData: string | null) => void;
  addInvoicePayment: (id: number, input: { amountCents: number; method: string; paidDate?: string; note: string; proofDataUrl?: string | null; proofName?: string | null }) => void;
  removeInvoicePayment: (invoiceId: number, paymentId: number) => void;
  setInvoiceStatus: (id: number, status: InvoiceStatus) => void;
  setInvoiceRecordsOnly: (id: number, recordsOnly: boolean) => void;
  setInvoiceUnableNote: (id: number, note: string) => void;
  setInvoicePastDue: (id: number, pastDueCents: number) => void;
  createBackRentInvoice: (input: { formerEntryId: number; amountCents: number; dueDate: string; note: string }) => BackRentInvoice;
  addBackRentPayment: (id: number, amountCents: number, method: string, note: string, paidDate?: string) => void;

  // Ledger & Google Sheets Sync
  updateLedgerRow: (month: string, rowId: number, patch: Partial<LedgerRow>) => void;
  addLedgerRow: (month: string, house: number, label: string, residentId?: number | null) => void;
  removeLedgerRow: (month: string, rowId: number) => void;
  startNextLedgerMonth: () => string;
  importLedgerFromSheet: (input: {
    month: string;
    fridays: string[];
    rows: ParsedLedgerSheet['rows'];
    createMissingResidents: boolean;
    sourceLabel: string;
  }) => { importedRows: number; createdResidents: number };
  importResidentsFromSheet: (entries: ParsedResidentsSheet['entries'], sourceLabel: string) => {
    addedActive: number;
    addedFormer: number;
  };
  updateSheetSyncConfig: (patch: Partial<SheetSyncConfig>) => void;
  markPaymentsSyncedToSheet: (keys: string[]) => void;

  // Beds & Waitlist
  setBedCount: (house: number, count: number) => void;
  addWaitlistPerson: (input: Omit<WaitlistPerson, 'id' | 'order' | 'status'>) => void;
  updateWaitlistStatus: (id: number, status: WaitlistStatus) => void;
  moveWaitlistPerson: (id: number, direction: 'up' | 'down') => void;
  moveInWaitlistPerson: (id: number, houseNumber: number, weeklyRentCents: number) => Resident | null;

  // Meetings
  createMeetingLists: (input: { residentIds: number[]; weekStart: string; requiredCount: number; title: string }) => MeetingList[];
  addMeetingEntry: (listId: number, entry: Omit<MeetingEntry, 'id'>) => void;
  removeMeetingEntry: (listId: number, entryId: number) => void;
  setMeetingListStatus: (listId: number, status: 'open' | 'submitted') => void;

  // Contracts
  createContract: (input: Omit<BehavioralContract, 'id' | 'number' | 'residentName' | 'houseNumber' | 'status' | 'createdAt'>) => BehavioralContract;
  updateContract: (id: number, patch: Partial<Pick<BehavioralContract, 'meetingRequired' | 'meetingCount' | 'blackoutNoOvernights' | 'blackoutEssentialOnly' | 'blackoutWithHousemate' | 'medsLocked' | 'customTerms' | 'expiresOn'>>) => void;
  signContract: (id: number, signedName: string, signatureData: string | null) => void;
  voidContract: (id: number) => void;

  // Minutes
  openMinutesWeek: (houseNumber: number, weekStart: string) => HouseMinutes;
  saveMinutes: (id: number, notes: string, lines: HouseMinutes['lines']) => void;
  saveMyMinutesCheckin: (id: number, residentId: number, patch: Partial<Omit<HouseMinutes['lines'][number], 'residentId' | 'residentName'>>) => void;

  // Letters
  createWelcomeLetter: (input: {
    residentId: number;
    houseNumber: number;
    intake: boolean;
    clientName: string;
    weeklyRentCents: number;
    moveInDate: string;
    contacts: Record<LetterContactRole, string>;
  }) => WelcomeLetter;
  signWelcomeLetter: (id: number, signedName: string, signatureData: string | null) => void;
  voidWelcomeLetter: (id: number) => void;

  // Visitors
  createVisitorRequest: (input: Omit<VisitorRequest, 'id' | 'residentName' | 'houseNumber' | 'staffNote' | 'createdAt'> & { saveGuest?: boolean }) => VisitorRequest;
  decideVisitor: (id: number, status: VisitStatus, staffNote: string) => void;

  // Scholarships
  saveScholarshipApp: (input: Partial<ScholarshipApplication> & { residentId: number; sourceId: number }) => ScholarshipApplication;
  markScholarshipFollowedUp: (id: number) => void;
  removeScholarshipApp: (id: number) => void;
  saveScholarshipSource: (input: Partial<ScholarshipSource> & { name: string }) => void;
  toggleRetireSource: (id: number) => void;

  // Accounts
  createStaffAccount: (input: {
    name: string;
    email: string;
    password?: string;
    role: StaffTitle;
    houseNumber?: number | null;
    ownHouse?: number | null;
  }) => { ok: true } | { ok: false; error: string };
  updateAccountPolicy: (patch: Partial<AccountPolicy>) => void;
  updateAccount: (id: number, patch: { role?: AccountRole; houseNumber?: number | null; ownHouse?: number | null; status?: 'active' | 'disabled' }) => void;
  generateResetLink: (id: number) => string;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(() => loadState());
  const stateRef = useRef<AppState>(state);
  const [cloudSession, setCloudSession] = useState<{ uid: string; roleDoc: UidRoleDoc } | null>(null);
  const activeRoleRef = useRef<{ uid: string; role: AccountRole; actor: string } | null>(null);
  const manualAuthLockRef = useRef(false);
  const lastResolvedUidRef = useRef<string | null>(null);
  const lastLocalPushAtRef = useRef<number>(0);
  const [cloudSync, setCloudSync] = useState<CloudSyncStatus>({
    active: false,
    syncing: false,
    lastSyncedAt: null,
    error: null,
  });
  const [pendingInviteCode, setPendingInviteCode] = useState('');
  const [pendingNextPath, setPendingNextPath] = useState('');

  const applyExternalState = useCallback((next: AppState) => {
    const normalized = normalizeLoadedState(next);
    stateRef.current = normalized;
    setState(normalized);
  }, []);

  useEffect(() => {
    stateRef.current = state;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  // Automatically preload the Dec 14 Novak House backup on first launch before sign-in
  useEffect(() => {
    let cancelled = false;
    const cur = stateRef.current;
    if (!cur.seededFromBackupAt && cur.currentAccountId === null) {
      void fetchBundledBackupState().then((res) => {
        if (!res || cancelled) return;
        const latest = stateRef.current;
        if (!latest.seededFromBackupAt && latest.currentAccountId === null) {
          applyExternalState(res.state);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [applyExternalState]);

  const currentUser = useMemo(
    () => state.accounts.find((a) => a.id === state.currentAccountId) ?? null,
    [state.accounts, state.currentAccountId]
  );

  const access = useMemo<Access | null>(() => {
    if (!currentUser || currentUser.status === 'disabled') return null;
    if (currentUser.role === 'Resident') {
      const res = state.residents.find((r) => r.id === currentUser.residentId);
      if (!res) return null;
      return {
        kind: 'client',
        accountId: currentUser.id,
        residentId: res.id,
        residentName: res.displayName,
        houseNumber: res.houseNumber,
        profile: { mustChangePassword: false },
      };
    }
    return {
      kind: 'admin',
      accountId: currentUser.id,
      profile: {
        staffTitle: currentUser.staffTitle ?? (currentUser.role === 'House manager' ? 'House manager' : 'Housing coordinator'),
        houseNumber: currentUser.houseNumber,
        ownHouse: currentUser.ownHouse,
        mustChangePassword: false,
      },
    };
  }, [currentUser, state.residents]);

  // Apply House 4 pink theme dynamically
  useEffect(() => {
    const pink = isHouse4Theme(access);
    if (pink) {
      document.documentElement.setAttribute('data-house', '4');
    } else {
      document.documentElement.removeAttribute('data-house');
    }
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (icon) {
      icon.href = pink ? '/novaks-house-4-icon-512.png' : '/novaks-house-icon-512.png';
    }
  }, [access]);

  const actorName = currentUser?.name || currentUser?.email || 'Staff';

  const mutate = useCallback((fn: (prev: AppState) => AppState) => {
    const prev = stateRef.current;
    const next = normalizeLoadedState(fn(prev));
    stateRef.current = next;
    setState(next);

    const active = activeRoleRef.current;
    if (active && auth.currentUser && auth.currentUser.uid === active.uid) {
      lastLocalPushAtRef.current = Date.now();
      const who =
        next.accounts.find((a) => a.id === next.currentAccountId)?.name || active.actor || 'Staff';
      setCloudSync((c) => ({ ...c, syncing: true, error: null }));
      void diffAndSyncStateToFirestore(prev, next, active.role, who)
        .then(() => {
          lastLocalPushAtRef.current = Date.now();
          setCloudSync({
            active: true,
            syncing: false,
            lastSyncedAt: new Date().toISOString(),
            error: null,
          });
        })
        .catch((err) => {
          setCloudSync((c) => ({
            ...c,
            syncing: false,
            error: err instanceof Error ? err.message : String(err),
          }));
        });
    }
  }, []);

  const withAudit = (prev: AppState, action: string, subject: string, detail: string, actor: string): AppState['auditLog'] => [
    {
      id: prev.nextId,
      action,
      subject,
      detail,
      actorName: actor,
      createdAt: new Date().toISOString(),
    },
    ...prev.auditLog,
  ];

  const accountPolicy = useMemo<AccountPolicy>(
    () => ({
      houseKey: (state.accountPolicy?.houseKey || DEFAULT_ACCOUNT_POLICY.houseKey).trim(),
      staffSignupMode: state.accountPolicy?.staffSignupMode || DEFAULT_ACCOUNT_POLICY.staffSignupMode,
      maxAccounts: Number(state.accountPolicy?.maxAccounts) || DEFAULT_ACCOUNT_POLICY.maxAccounts,
      ...(state.accountPolicy?.staffDomain ? { staffDomain: state.accountPolicy.staffDomain } : {}),
    }),
    [state.accountPolicy]
  );

  const resolveAndLoadCloudForUser = useCallback(
    async (fbUser: User): Promise<GoogleSignInResult> => {
      const email = (fbUser.email || '').trim().toLowerCase();
      const displayName = (fbUser.displayName || '').trim() || email.split('@')[0] || 'Member';
      if (!email) {
        return {
          ok: false,
          reason: 'missing_email',
          email: '',
          displayName,
          error: 'Google did not return an email address for this account.',
        };
      }

      let roleDoc = await fetchUidRole(fbUser.uid);
      if (!roleDoc) {
        if (BOOTSTRAP_COORDINATOR_EMAILS.has(email)) {
          const existingAcc = stateRef.current.accounts.find(
            (a) => a.email.toLowerCase() === email
          );
          roleDoc = await registerBootstrapCoordinatorRole(fbUser, existingAcc);
        } else {
          roleDoc = await claimInviteInFirestore(fbUser);
        }
      }

      if (!roleDoc) {
        return {
          ok: false,
          reason: 'needs_key_or_code',
          email,
          displayName,
          error: `${email} is not registered yet. Enter the staff House Key or your resident code below.`,
        };
      }

      if (roleDoc.status === 'disabled') {
        return {
          ok: false,
          reason: 'disabled',
          email,
          displayName,
          error: 'This account is turned off. Ask the housing coordinator for help.',
        };
      }

      const isCoord =
        roleDoc.role === 'Housing coordinator' || BOOTSTRAP_COORDINATOR_EMAILS.has(email);

      // Seed Cloud Firestore once when the coordinator connects for the first time
      const meta = await fetchWorkspaceMeta();
      if (!meta && isCoord) {
        let baseState = stateRef.current;
        if (!baseState.seededFromBackupAt) {
          const bundled = await fetchBundledBackupState();
          if (bundled) baseState = bundled.state;
        }
        const hasEmailAcc = baseState.accounts.some((a) => a.email.toLowerCase() === email);
        let seedToPush = baseState;
        if (!hasEmailAcc) {
          const newId = baseState.nextId;
          const coordAcc: Account = {
            id: newId,
            name: displayName,
            email,
            password: '',
            role: 'Housing coordinator',
            staffTitle: 'Housing coordinator',
            houseNumber: null,
            ownHouse: null,
            residentId: null,
            status: 'active',
            createdAt: new Date().toISOString(),
            lastSignInAt: new Date().toISOString(),
          };
          seedToPush = {
            ...baseState,
            nextId: newId + 1,
            accounts: [...baseState.accounts, coordAcc],
          };
        }
        await pushFullStateToFirestore(seedToPush, displayName, true);
      }

      let loaded = await loadWorkspaceFromFirestore(roleDoc, stateRef.current);
      const existingLoadedAcc = loaded.accounts.find((a) => a.email.toLowerCase() === email);
      if (!existingLoadedAcc && isCoord) {
        const newId = loaded.nextId;
        const coordAcc: Account = {
          id: newId,
          name: displayName,
          email,
          password: '',
          role: 'Housing coordinator',
          staffTitle: 'Housing coordinator',
          houseNumber: null,
          ownHouse: null,
          residentId: null,
          status: 'active',
          createdAt: new Date().toISOString(),
          lastSignInAt: new Date().toISOString(),
        };
        const updated: AppState = {
          ...loaded,
          nextId: newId + 1,
          accounts: [...loaded.accounts, coordAcc],
          currentAccountId: newId,
        };
        await diffAndSyncStateToFirestore(loaded, updated, 'Housing coordinator', displayName);
        loaded = updated;
      } else if (existingLoadedAcc) {
        loaded = {
          ...loaded,
          currentAccountId: existingLoadedAcc.id,
          accounts: loaded.accounts.map((a) =>
            a.id === existingLoadedAcc.id
              ? { ...a, lastSignInAt: new Date().toISOString() }
              : a
          ),
        };
      }

      activeRoleRef.current = { uid: fbUser.uid, role: roleDoc.role, actor: displayName };
      lastResolvedUidRef.current = fbUser.uid;
      lastLocalPushAtRef.current = Date.now();
      setCloudSession({ uid: fbUser.uid, roleDoc });
      applyExternalState(loaded);
      setCloudSync({
        active: true,
        syncing: false,
        lastSyncedAt: new Date().toISOString(),
        error: null,
      });

      return { ok: true };
    },
    [applyExternalState]
  );

  // Restore Firebase Auth + Cloud Firestore session on reload
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (!fbUser) {
        lastResolvedUidRef.current = null;
        activeRoleRef.current = null;
        setCloudSession(null);
        setCloudSync({ active: false, syncing: false, lastSyncedAt: null, error: null });
        return;
      }
      if (manualAuthLockRef.current || lastResolvedUidRef.current === fbUser.uid) {
        return;
      }
      setCloudSync((c) => ({ ...c, syncing: true }));
      void resolveAndLoadCloudForUser(fbUser)
        .then((res) => {
          if (!res.ok) {
            setCloudSync((c) => ({ ...c, syncing: false }));
          }
        })
        .catch((err) => {
          setCloudSync({
            active: false,
            syncing: false,
            lastSyncedAt: null,
            error: err instanceof Error ? err.message : String(err),
          });
        });
    });
    return () => unsub();
  }, [resolveAndLoadCloudForUser]);

  // Live listener on workspace_meta/config when authenticated in Cloud Firestore
  useEffect(() => {
    if (!cloudSession || !auth.currentUser) return;
    let firstSnap = true;
    const unsub = onSnapshot(
      doc(db, 'workspace_meta', 'config'),
      (snap) => {
        if (firstSnap) {
          firstSnap = false;
          return;
        }
        if (!snap.exists()) return;
        if (Date.now() - lastLocalPushAtRef.current < 2500) return;
        void loadWorkspaceFromFirestore(cloudSession.roleDoc, stateRef.current)
          .then((fresh) => {
            const curEmail = auth.currentUser?.email?.toLowerCase();
            const matched = curEmail
              ? fresh.accounts.find((a) => a.email.toLowerCase() === curEmail)
              : null;
            applyExternalState({
              ...fresh,
              currentAccountId: matched?.id ?? stateRef.current.currentAccountId,
            });
            setCloudSync((c) => ({
              ...c,
              active: true,
              syncing: false,
              lastSyncedAt: new Date().toISOString(),
            }));
          })
          .catch(() => {
            // Transient snapshot refresh failures are non-fatal
          });
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, 'workspace_meta/config');
      }
    );
    return () => unsub();
  }, [cloudSession, applyExternalState]);

  const signIn = useCallback(
    (email: string, password: string) => {
      const norm = email.trim().toLowerCase();
      const found = state.accounts.find((a) => a.email.toLowerCase() === norm);
      if (!found) {
        return { ok: false as const, error: 'That email and password did not match an account.' };
      }
      if (found.status === 'disabled') {
        return { ok: false as const, error: 'This account is turned off. Ask the housing coordinator for help.' };
      }
      if (!found.password) {
        return {
          ok: false as const,
          error: 'This account uses Google Sign-In. Click "Continue with Google" below or ask for a password reset link.',
        };
      }
      if (found.password !== password) {
        return { ok: false as const, error: 'That email and password did not match an account.' };
      }
      mutate((prev) => ({
        ...prev,
        currentAccountId: found.id,
        accounts: prev.accounts.map((a) => (a.id === found.id ? { ...a, lastSignInAt: new Date().toISOString() } : a)),
      }));
      return { ok: true as const };
    },
    [state.accounts, mutate]
  );

  const signInDemo = useCallback(
    (accountId: number) => {
      mutate((prev) => ({
        ...prev,
        currentAccountId: accountId,
        accounts: prev.accounts.map((a) => (a.id === accountId ? { ...a, lastSignInAt: new Date().toISOString() } : a)),
      }));
    },
    [mutate]
  );

  const signUp = useCallback(
    (input: {
      name: string;
      email: string;
      password: string;
      kind: 'staff' | 'resident';
      staffTitle?: StaffTitle;
      houseNumber?: number;
      houseKey?: string;
      claimCode?: string;
    }) => {
      const email = input.email.trim().toLowerCase();
      if (!input.name.trim()) return { ok: false as const, error: 'Enter your name.' };
      if (!email.includes('@')) return { ok: false as const, error: 'Enter a valid email address.' };
      if (input.password.length < 8) return { ok: false as const, error: 'Use at least 8 characters for the password.' };
      if (state.accounts.some((a) => a.email.toLowerCase() === email)) {
        return { ok: false as const, error: 'An account with that email already exists. Try signing in.' };
      }
      if (state.accounts.length >= accountPolicy.maxAccounts) {
        return {
          ok: false as const,
          error: `This portal has reached the ${accountPolicy.maxAccounts}-account limit. Ask the housing coordinator to free a slot.`,
        };
      }

      if (input.kind === 'resident') {
        const code = (input.claimCode || '').trim().toUpperCase();
        const res = state.residents.find((r) => r.status === 'active' && r.claimCode.toUpperCase() === code);
        if (!res) {
          return {
            ok: false as const,
            error: 'That resident code was not found. Check with your house manager (example: 2K5NE6BV).',
          };
        }
        mutate((prev) => {
          const id = prev.nextId;
          const acc: Account = {
            id,
            name: input.name.trim(),
            email,
            password: input.password,
            role: 'Resident',
            houseNumber: res.houseNumber,
            ownHouse: null,
            residentId: res.id,
            status: 'active',
            createdAt: new Date().toISOString(),
            lastSignInAt: new Date().toISOString(),
          };
          return {
            ...prev,
            nextId: id + 1,
            accounts: [...prev.accounts, acc],
            currentAccountId: id,
          };
        });
        return { ok: true as const };
      }

      if (accountPolicy.staffSignupMode === 'coordinator_only') {
        return {
          ok: false as const,
          error:
            'Staff accounts are created by the housing coordinator right now. Ask the coordinator to add your email, or use the Resident tab with a resident code.',
        };
      }

      if (accountPolicy.staffSignupMode === 'house_key') {
        const entered = (input.houseKey || '').trim();
        if (!entered) {
          return { ok: false as const, error: 'Enter the House Key from the housing coordinator.' };
        }
        if (entered !== accountPolicy.houseKey.trim()) {
          return {
            ok: false as const,
            error: 'That House Key did not match. Ask the housing coordinator for the current House Key.',
          };
        }
      }

      const title: StaffTitle = input.staffTitle === 'Housing coordinator' ? 'Housing coordinator' : 'House manager';
      const houseNum = title === 'House manager' ? input.houseNumber ?? 4 : null;
      mutate((prev) => {
        const id = prev.nextId;
        const acc: Account = {
          id,
          name: input.name.trim(),
          email,
          password: input.password,
          role: title,
          staffTitle: title,
          houseNumber: houseNum,
          ownHouse: null,
          residentId: null,
          status: 'active',
          createdAt: new Date().toISOString(),
          lastSignInAt: new Date().toISOString(),
        };
        return {
          ...prev,
          nextId: id + 1,
          accounts: [...prev.accounts, acc],
          currentAccountId: id,
        };
      });
      return { ok: true as const };
    },
    [state.accounts, state.residents, accountPolicy, mutate]
  );

  const requestPasswordReset = useCallback(
    (email: string) => {
      const norm = email.trim().toLowerCase();
      mutate((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) =>
          a.email.toLowerCase() === norm
            ? { ...a, resetRequestedAt: new Date().toISOString(), resetToken: `rst-${prev.nextId}` }
            : a
        ),
        nextId: prev.nextId + 1,
      }));
    },
    [mutate]
  );

  const resetPasswordWithToken = useCallback(
    (token: string, newPassword: string) => {
      if (newPassword.length < 8) return { ok: false as const, error: 'Use at least 8 characters for the password.' };
      const acc = state.accounts.find((a) => a.resetToken === token);
      if (!acc) return { ok: false as const, error: 'That reset link is missing or expired. Ask for a new one.' };
      mutate((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) =>
          a.id === acc.id ? { ...a, password: newPassword, resetToken: null, resetRequestedAt: null } : a
        ),
      }));
      return { ok: true as const };
    },
    [state.accounts, mutate]
  );

  const signInWithGoogleAccount = useCallback(
    async (input: {
      email: string | null;
      displayName: string | null;
      firebaseUser?: User | null;
    }): Promise<GoogleSignInResult> => {
      const fbUser = input.firebaseUser ?? auth.currentUser;
      if (fbUser) {
        manualAuthLockRef.current = true;
        try {
          return await resolveAndLoadCloudForUser(fbUser);
        } finally {
          manualAuthLockRef.current = false;
        }
      }

      const email = (input.email || '').trim().toLowerCase();
      const displayName = (input.displayName || '').trim() || email.split('@')[0] || 'Member';
      if (!email) {
        return {
          ok: false,
          reason: 'missing_email',
          email: '',
          displayName,
          error: 'Google did not return an email address for this account.',
        };
      }

      const existing = stateRef.current.accounts.find((a) => a.email.toLowerCase() === email);
      if (existing) {
        if (existing.status === 'disabled') {
          return {
            ok: false,
            reason: 'disabled',
            email,
            displayName,
            error: 'This account is turned off. Ask the housing coordinator for help.',
          };
        }
        mutate((prev) => ({
          ...prev,
          currentAccountId: existing.id,
          accounts: prev.accounts.map((a) =>
            a.id === existing.id ? { ...a, lastSignInAt: new Date().toISOString() } : a
          ),
        }));
        return { ok: true };
      }

      if (stateRef.current.accounts.length >= accountPolicy.maxAccounts) {
        return {
          ok: false,
          reason: 'limit_reached',
          email,
          displayName,
          error: `This portal has reached its ${accountPolicy.maxAccounts}-account limit. Ask the housing coordinator to free a slot.`,
        };
      }

      return {
        ok: false,
        reason: 'needs_key_or_code',
        email,
        displayName,
        error: `${email} is not registered yet. Enter the staff House Key or your resident code below.`,
      };
    },
    [resolveAndLoadCloudForUser, accountPolicy.maxAccounts, mutate]
  );

  const joinStaffWithHouseKey = useCallback(
    async (input: {
      email: string;
      name: string;
      role: StaffTitle;
      houseNumber?: number | null;
      houseKey: string;
    }) => {
      const email = input.email.trim().toLowerCase();
      const name = input.name.trim() || email.split('@')[0] || 'Staff';
      const key = input.houseKey.trim();
      if (!email.includes('@')) return { ok: false as const, error: 'Missing Google email address.' };
      if (!key) return { ok: false as const, error: 'Enter the House Key from the housing coordinator.' };
      if (accountPolicy.staffSignupMode === 'coordinator_only') {
        return {
          ok: false as const,
          error: 'Staff self sign-up is turned off right now. Ask the housing coordinator to add your email.',
        };
      }
      if (stateRef.current.accounts.length >= accountPolicy.maxAccounts) {
        return {
          ok: false as const,
          error: `This portal has reached the ${accountPolicy.maxAccounts}-account limit.`,
        };
      }

      if (auth.currentUser) {
        manualAuthLockRef.current = true;
        try {
          const res = await joinStaffWithHouseKeyInFirestore({
            user: auth.currentUser,
            accountId: stateRef.current.nextId,
            name,
            role: input.role,
            houseNumber: input.role === 'House manager' ? input.houseNumber ?? 4 : null,
            houseKey: key,
          });
          if (!res.ok) return res;
          await resolveAndLoadCloudForUser(auth.currentUser);
          return { ok: true as const };
        } finally {
          manualAuthLockRef.current = false;
        }
      }

      if (key !== accountPolicy.houseKey.trim()) {
        return {
          ok: false as const,
          error: 'That House Key did not match. Check with the housing coordinator.',
        };
      }

      mutate((prev) => {
        const id = prev.nextId;
        const acc: Account = {
          id,
          name,
          email,
          password: '',
          role: input.role,
          staffTitle: input.role,
          houseNumber: input.role === 'House manager' ? input.houseNumber ?? 4 : null,
          ownHouse: null,
          residentId: null,
          status: 'active',
          createdAt: new Date().toISOString(),
          lastSignInAt: new Date().toISOString(),
        };
        return {
          ...prev,
          nextId: id + 1,
          accounts: [...prev.accounts, acc],
          currentAccountId: id,
        };
      });
      return { ok: true as const };
    },
    [accountPolicy.houseKey, accountPolicy.maxAccounts, accountPolicy.staffSignupMode, mutate, resolveAndLoadCloudForUser]
  );

  const claimResidentWithGoogle = useCallback(
    async (input: { email: string; name: string; claimCode: string }) => {
      const email = input.email.trim().toLowerCase();
      const name = input.name.trim() || email.split('@')[0] || 'Resident';
      const code = input.claimCode.trim().toUpperCase();
      if (!email.includes('@')) return { ok: false as const, error: 'Missing Google email address.' };
      if (stateRef.current.accounts.some((a) => a.email.toLowerCase() === email)) {
        return { ok: false as const, error: 'That email already has an account.' };
      }
      if (stateRef.current.accounts.length >= accountPolicy.maxAccounts) {
        return {
          ok: false as const,
          error: `This portal has reached the ${accountPolicy.maxAccounts}-account limit.`,
        };
      }

      if (auth.currentUser) {
        manualAuthLockRef.current = true;
        try {
          const res = await claimResidentWithCodeInFirestore({
            user: auth.currentUser,
            accountId: stateRef.current.nextId,
            name,
            claimCode: code,
          });
          if (!res.ok) return res;
          await resolveAndLoadCloudForUser(auth.currentUser);
          return { ok: true as const };
        } finally {
          manualAuthLockRef.current = false;
        }
      }

      const res = stateRef.current.residents.find((r) => r.status === 'active' && r.claimCode.toUpperCase() === code);
      if (!res) {
        return {
          ok: false as const,
          error: 'That resident code was not found. Check with your house manager (example: 2K5NE6BV).',
        };
      }
      mutate((prev) => {
        const id = prev.nextId;
        const acc: Account = {
          id,
          name,
          email,
          password: '',
          role: 'Resident',
          houseNumber: res.houseNumber,
          ownHouse: null,
          residentId: res.id,
          status: 'active',
          createdAt: new Date().toISOString(),
          lastSignInAt: new Date().toISOString(),
        };
        return {
          ...prev,
          nextId: id + 1,
          accounts: [...prev.accounts, acc],
          currentAccountId: id,
        };
      });
      return { ok: true as const };
    },
    [accountPolicy.maxAccounts, mutate, resolveAndLoadCloudForUser]
  );

  const signOut = useCallback(() => {
    lastResolvedUidRef.current = null;
    activeRoleRef.current = null;
    setCloudSession(null);
    setCloudSync({ active: false, syncing: false, lastSyncedAt: null, error: null });
    void googleSignOut().catch(() => {});
    const cur = stateRef.current;
    const next = { ...cur, currentAccountId: null };
    stateRef.current = next;
    setState(next);
  }, []);

  const resetDemoData = useCallback(() => {
    const fresh = normalizeLoadedState(createSeedState());
    applyExternalState(fresh);
  }, [applyExternalState]);

  const dismissNotice = useCallback(
    (id: number) => {
      mutate((prev) => ({
        ...prev,
        notices: prev.notices.map((n) => (n.id === id ? { ...n, dismissed: true } : n)),
      }));
    },
    [mutate]
  );

  const createResident = useCallback(
    (input: { displayName: string; pronoun: Pronoun; houseNumber: number; weeklyRentCents: number; moveInDate: string; notes?: string; clientNumber?: number }) => {
      const id = state.nextId;
      const clientNumber =
        input.clientNumber && input.clientNumber > 0
          ? Math.round(input.clientNumber)
          : getNextClientNumber(state.residents, state.formerResidents);
      const res: Resident = {
        id,
        clientNumber,
        displayName: input.displayName.trim(),
        pronoun: input.pronoun,
        houseNumber: input.houseNumber,
        weeklyRentCents: Math.max(0, Math.round(input.weeklyRentCents)),
        moveInDate: input.moveInDate || todayIso(),
        status: 'active',
        claimCode: makeClaimCode(),
        notes: (input.notes || '').trim(),
        createdAt: new Date().toISOString(),
      };
      mutate((prev) => ({
        ...prev,
        nextId: id + 2,
        residents: [...prev.residents, res],
        auditLog: withAudit(
          { ...prev, nextId: id + 1 },
          'Resident added',
          `#${res.clientNumber} ${res.displayName} · House ${res.houseNumber}`,
          `Weekly rent $${(res.weeklyRentCents / 100).toFixed(2)}.`,
          actorName
        ),
      }));
      return res;
    },
    [state.nextId, state.residents, state.formerResidents, mutate, actorName]
  );

  const updateResident = useCallback(
    (id: number, patch: Partial<Pick<Resident, 'clientNumber' | 'displayName' | 'pronoun' | 'houseNumber' | 'weeklyRentCents' | 'moveInDate' | 'notes'>>) => {
      mutate((prev) => ({
        ...prev,
        residents: prev.residents.map((r) => (r.id === id ? { ...r, ...patch } : r)),
        formerResidents:
          typeof patch.clientNumber === 'number'
            ? prev.formerResidents.map((f) => (f.residentId === id ? { ...f, clientNumber: patch.clientNumber } : f))
            : prev.formerResidents,
        invoices: patch.displayName
          ? prev.invoices.map((inv) => (inv.residentId === id ? { ...inv, residentName: patch.displayName! } : inv))
          : prev.invoices,
      }));
    },
    [mutate]
  );

  const regenerateClaimCode = useCallback(
    (id: number) => {
      const code = makeClaimCode();
      mutate((prev) => ({
        ...prev,
        residents: prev.residents.map((r) => (r.id === id ? { ...r, claimCode: code } : r)),
      }));
      return code;
    },
    [mutate]
  );

  const moveOutResident = useCallback(
    (id: number, input: { moveOutDate: string; owedCents: number; ban: 'no' | 'yes'; banReason: string; notes: string }) => {
      const res = state.residents.find((r) => r.id === id)!;
      const entryId = state.nextId;
      const entry: FormerResident = {
        id: entryId,
        residentId: res.id,
        clientNumber: res.clientNumber,
        name: res.displayName,
        houseNumber: res.houseNumber,
        moveInDate: res.moveInDate,
        moveOutDate: input.moveOutDate || todayIso(),
        owedAtMoveOutCents: input.owedCents,
        paidSinceCents: 0,
        stillOwesCents: input.owedCents,
        ban: input.ban,
        banReason: input.banReason.trim(),
        needsReview: false,
        removed: false,
        notes: input.notes.trim(),
        payments: [],
        createdAt: new Date().toISOString(),
      };
      mutate((prev) => ({
        ...prev,
        nextId: entryId + 2,
        residents: prev.residents.map((r) => (r.id === id ? { ...r, status: 'moved_out' } : r)),
        formerResidents: [entry, ...prev.formerResidents],
        auditLog: withAudit(
          { ...prev, nextId: entryId + 1 },
          'Moved out',
          `#${res.clientNumber} ${res.displayName} · House ${res.houseNumber}`,
          `Moved to Former residents with $${(input.owedCents / 100).toFixed(2)} owed.${input.ban === 'yes' ? ' Marked do not re-admit.' : ''}`,
          actorName
        ),
      }));
      return entry;
    },
    [state.residents, state.nextId, mutate, actorName]
  );

  const updateFormerResident = useCallback(
    (id: number, patch: Partial<Pick<FormerResident, 'ban' | 'banReason' | 'needsReview' | 'notes' | 'removed'>>) => {
      mutate((prev) => ({
        ...prev,
        formerResidents: prev.formerResidents.map((f) => (f.id === id ? { ...f, ...patch } : f)),
      }));
    },
    [mutate]
  );

  const addFormerPayment = useCallback(
    (id: number, amountCents: number, method: string, note: string, paidDate?: string) => {
      const effectivePaidDate = paidDate?.trim() || todayIso();
      mutate((prev) => ({
        ...prev,
        nextId: prev.nextId + 1,
        formerResidents: prev.formerResidents.map((f) => {
          if (f.id !== id) return f;
          const paidSince = f.paidSinceCents + amountCents;
          const still = f.owedAtMoveOutCents === null ? null : Math.max(0, f.owedAtMoveOutCents - paidSince);
          return {
            ...f,
            paidSinceCents: paidSince,
            stillOwesCents: still,
            payments: [
              { id: prev.nextId, amountCents, method, paidDate: effectivePaidDate, note, createdAt: new Date().toISOString() },
              ...f.payments,
            ],
          };
        }),
      }));
    },
    [mutate]
  );

  const createInvoice = useCallback(
    (input: {
      residentId: number;
      weekStarts: string[];
      dueDate: string;
      rateCents: number;
      discounts: InvoiceDiscount[];
      pastDueCents: number;
      notes: string;
      recordsOnly?: boolean;
      initialPayment?: { amountCents: number; method: string; paidDate: string; note?: string } | null;
    }) => {
      const res = state.residents.find((r) => r.id === input.residentId)!;
      const id = state.nextId;
      const year = (input.dueDate || todayIso()).slice(0, 4);
      const seq = String(state.invoices.length + 47).padStart(3, '0');
      const discountTotal = input.discounts.reduce((s, d) => s + d.cents, 0);
      const subtotal = Math.max(0, input.weekStarts.length * input.rateCents - discountTotal);
      const amountCents = Math.max(0, subtotal + input.pastDueCents);
      const sortedWeeks = [...input.weekStarts].sort();
      const periodLabel = formatInvoiceDueLabel(input.dueDate, sortedWeeks.length);
      const initPay =
        input.initialPayment && input.initialPayment.amountCents > 0
          ? {
              id: id + 1,
              invoiceId: id,
              amountCents: input.initialPayment.amountCents,
              method: input.initialPayment.method || 'Other',
              paidDate: input.initialPayment.paidDate || input.dueDate || todayIso(),
              note: (input.initialPayment.note || '').trim(),
              recordedBy: actorName,
              proofDataUrl: null,
              proofName: null,
              createdAt: new Date().toISOString(),
            }
          : null;
      const paidCents = initPay ? initPay.amountCents : 0;
      const status: InvoiceStatus =
        amountCents === 0 || paidCents >= amountCents
          ? 'paid'
          : paidCents > 0
            ? 'partial'
            : 'open';
      const inv: Invoice = {
        id,
        number: `INV-${year}-${seq}`,
        residentId: res.id,
        residentName: res.displayName,
        houseNumber: res.houseNumber,
        weekStarts: sortedWeeks,
        periodLabel,
        dueDate: input.dueDate,
        rateCents: input.rateCents,
        discounts: input.discounts,
        pastDueCents: input.pastDueCents,
        amountCents,
        paidCents,
        status,
        notes: input.notes.trim(),
        recordsOnly: Boolean(input.recordsOnly),
        payments: initPay ? [initPay] : [],
        createdAt: new Date().toISOString(),
        createdBy: actorName,
      };
      mutate((prev) => ({
        ...prev,
        nextId: id + (initPay ? 2 : 1),
        invoices: [inv, ...prev.invoices],
      }));
      return inv;
    },
    [state.residents, state.nextId, state.invoices.length, actorName, mutate]
  );

  const signInvoice = useCallback(
    (id: number, signedName: string, signatureData: string | null) => {
      mutate((prev) => ({
        ...prev,
        invoices: prev.invoices.map((inv) => {
          if (inv.id !== id) return inv;
          const nextStatus: InvoiceStatus = inv.paidCents >= inv.amountCents ? 'paid' : inv.paidCents > 0 ? 'partial' : 'signed';
          return {
            ...inv,
            signedName,
            signatureData,
            signedAt: new Date().toISOString(),
            status: nextStatus,
          };
        }),
      }));
    },
    [mutate]
  );

  const addInvoicePayment = useCallback(
    (id: number, input: { amountCents: number; method: string; paidDate?: string; note: string; proofDataUrl?: string | null; proofName?: string | null }) => {
      const effectivePaidDate = input.paidDate?.trim() || todayIso();
      mutate((prev) => {
        const payId = prev.nextId;
        const target = prev.invoices.find((i) => i.id === id);
        return {
          ...prev,
          nextId: payId + 2,
          invoices: prev.invoices.map((inv) => {
            if (inv.id !== id) return inv;
            const payment = {
              id: payId,
              invoiceId: id,
              amountCents: input.amountCents,
              method: input.method,
              paidDate: effectivePaidDate,
              note: input.note.trim(),
              recordedBy: actorName,
              proofDataUrl: input.proofDataUrl ?? null,
              proofName: input.proofName ?? null,
              createdAt: new Date().toISOString(),
            };
            const paidCents = inv.paidCents + input.amountCents;
            const status: InvoiceStatus =
              paidCents >= inv.amountCents ? 'paid' : paidCents > 0 ? 'partial' : inv.status;
            return { ...inv, paidCents, status, payments: [payment, ...inv.payments] };
          }),
          auditLog: target
            ? withAudit(
                { ...prev, nextId: payId + 1 },
                'Payment recorded',
                `${target.number} · ${target.residentName}`,
                `$${(input.amountCents / 100).toFixed(2)} via ${input.method} on ${effectivePaidDate}.`,
                actorName
              )
            : prev.auditLog,
        };
      });
    },
    [actorName, mutate]
  );

  const removeInvoicePayment = useCallback(
    (invoiceId: number, paymentId: number) => {
      mutate((prev) => {
        const target = prev.invoices.find((i) => i.id === invoiceId);
        const pay = target?.payments.find((p) => p.id === paymentId);
        return {
          ...prev,
          nextId: prev.nextId + 1,
          invoices: prev.invoices.map((inv) => {
            if (inv.id !== invoiceId) return inv;
            const remaining = inv.payments.filter((p) => p.id !== paymentId);
            const paidCents = remaining.reduce((s, p) => s + p.amountCents, 0);
            const status: InvoiceStatus =
              paidCents >= inv.amountCents
                ? 'paid'
                : paidCents > 0
                  ? 'partial'
                  : inv.signedAt
                    ? 'signed'
                    : 'open';
            return { ...inv, paidCents, status, payments: remaining };
          }),
          auditLog:
            target && pay
              ? withAudit(prev, 'Payment removed', `${target.number} · ${target.residentName}`, `Removed $${(pay.amountCents / 100).toFixed(2)} (${pay.method}).`, actorName)
              : prev.auditLog,
        };
      });
    },
    [actorName, mutate]
  );

  const setInvoiceStatus = useCallback(
    (id: number, status: InvoiceStatus) => {
      mutate((prev) => {
        const target = prev.invoices.find((i) => i.id === id);
        return {
          ...prev,
          nextId: prev.nextId + 1,
          invoices: prev.invoices.map((inv) => (inv.id === id ? { ...inv, status } : inv)),
          auditLog:
            target && (status === 'void' || target.status === 'void' || status === 'carried')
              ? withAudit(prev, `Invoice ${status}`, `${target.number} · ${target.residentName}`, `Changed from ${target.status} to ${status}.`, actorName)
              : prev.auditLog,
        };
      });
    },
    [actorName, mutate]
  );

  const setInvoiceRecordsOnly = useCallback(
    (id: number, recordsOnly: boolean) => {
      mutate((prev) => {
        const target = prev.invoices.find((i) => i.id === id);
        return {
          ...prev,
          nextId: prev.nextId + 1,
          invoices: prev.invoices.map((inv) => (inv.id === id ? { ...inv, recordsOnly } : inv)),
          auditLog: target
            ? withAudit(
                prev,
                recordsOnly ? 'Invoice marked records-only' : 'Invoice added to ledger',
                `${target.number} · ${target.residentName}`,
                recordsOnly
                  ? 'Marked as "For records only — do not deduct from ledger".'
                  : 'Included in live ledger and balance calculations.',
                actorName
              )
            : prev.auditLog,
        };
      });
    },
    [actorName, mutate]
  );

  const setInvoiceUnableNote = useCallback(
    (id: number, note: string) => {
      mutate((prev) => ({
        ...prev,
        invoices: prev.invoices.map((inv) => (inv.id === id ? { ...inv, unableNote: note.trim() || null } : inv)),
      }));
    },
    [mutate]
  );

  const setInvoicePastDue = useCallback(
    (id: number, pastDueCents: number) => {
      mutate((prev) => ({
        ...prev,
        invoices: prev.invoices.map((inv) => {
          if (inv.id !== id) return inv;
          const discountTotal = inv.discounts.reduce((s, d) => s + d.cents, 0);
          const subtotal = Math.max(0, inv.weekStarts.length * inv.rateCents - discountTotal);
          const amountCents = Math.max(0, subtotal + Math.max(0, pastDueCents));
          const status: InvoiceStatus =
            inv.status === 'void' || inv.status === 'carried'
              ? inv.status
              : inv.paidCents >= amountCents
                ? 'paid'
                : inv.paidCents > 0
                  ? 'partial'
                  : inv.signedAt
                    ? 'signed'
                    : 'open';
          return { ...inv, pastDueCents: Math.max(0, pastDueCents), amountCents, status };
        }),
      }));
    },
    [mutate]
  );

  const createBackRentInvoice = useCallback(
    (input: { formerEntryId: number; amountCents: number; dueDate: string; note: string }) => {
      const f = state.formerResidents.find((x) => x.id === input.formerEntryId)!;
      const id = state.nextId;
      const inv: BackRentInvoice = {
        id,
        number: `BR-${todayIso().slice(0, 4)}-${String(state.backRentInvoices.length + 10).padStart(3, '0')}`,
        formerEntryId: f.id,
        residentName: f.name,
        houseNumber: f.houseNumber,
        amountCents: input.amountCents,
        paidCents: 0,
        dueDate: input.dueDate,
        note: input.note.trim(),
        payments: [],
        createdAt: new Date().toISOString(),
      };
      mutate((prev) => ({
        ...prev,
        nextId: id + 1,
        backRentInvoices: [inv, ...prev.backRentInvoices],
      }));
      return inv;
    },
    [state.formerResidents, state.nextId, state.backRentInvoices.length, mutate]
  );

  const addBackRentPayment = useCallback(
    (id: number, amountCents: number, method: string, note: string, paidDate?: string) => {
      const effectivePaidDate = paidDate?.trim() || todayIso();
      mutate((prev) => ({
        ...prev,
        nextId: prev.nextId + 1,
        backRentInvoices: prev.backRentInvoices.map((inv) =>
          inv.id === id
            ? {
                ...inv,
                paidCents: inv.paidCents + amountCents,
                payments: [
                  { id: prev.nextId, amountCents, method, paidDate: effectivePaidDate, note, createdAt: new Date().toISOString() },
                  ...inv.payments,
                ],
              }
            : inv
        ),
      }));
    },
    [mutate]
  );

  const updateLedgerRow = useCallback(
    (month: string, rowId: number, patch: Partial<LedgerRow>) => {
      mutate((prev) => ({
        ...prev,
        ledgerMonths: prev.ledgerMonths.map((m) =>
          m.month === month
            ? { ...m, rows: m.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)) }
            : m
        ),
      }));
    },
    [mutate]
  );

  const addLedgerRow = useCallback(
    (month: string, house: number, label: string, residentId: number | null = null) => {
      mutate((prev) => {
        const id = prev.nextId;
        return {
          ...prev,
          nextId: id + 1,
          ledgerMonths: prev.ledgerMonths.map((m) => {
            if (m.month !== month) return m;
            const cells: Record<string, string> = {};
            m.fridays.forEach((f) => (cells[f] = ''));
            const houseRows = m.rows.filter((r) => r.house === house);
            return {
              ...m,
              rows: [
                ...m.rows,
                {
                  id,
                  house,
                  slot: houseRows.length + 1,
                  label: label.trim() || 'Open',
                  residentId,
                  crossedOut: false,
                  priorBalanceCents: 0,
                  weeklyRateCents: 19000,
                  cells,
                  typedBalanceCents: null,
                  looksRight: false,
                  note: '',
                },
              ],
            };
          }),
        };
      });
    },
    [mutate]
  );

  const removeLedgerRow = useCallback(
    (month: string, rowId: number) => {
      mutate((prev) => ({
        ...prev,
        ledgerMonths: prev.ledgerMonths.map((m) =>
          m.month === month ? { ...m, rows: m.rows.filter((r) => r.id !== rowId) } : m
        ),
      }));
    },
    [mutate]
  );

  const startNextLedgerMonth = useCallback(() => {
    const sorted = [...state.ledgerMonths].sort((a, b) => a.month.localeCompare(b.month));
    const last = sorted[sorted.length - 1];
    const ym = last ? nextMonth(last.month) : todayIso().slice(0, 7);
    const fridays = getFridaysInMonth(ym);
    mutate((prev) => {
      let nid = prev.nextId;
      const rows: LedgerRow[] = last
        ? last.rows
            .filter((r) => !r.crossedOut)
            .map((r) => {
              const comp = computeLedgerRow(r, last.fridays);
              const cells: Record<string, string> = {};
              fridays.forEach((f) => (cells[f] = ''));
              return {
                ...r,
                id: nid++,
                priorBalanceCents: comp.computedBalanceCents,
                cells,
                typedBalanceCents: null,
                looksRight: false,
              };
            })
        : [];
      return {
        ...prev,
        nextId: nid,
        ledgerMonths: [...prev.ledgerMonths, { month: ym, fridays, rows }],
      };
    });
    return ym;
  }, [state.ledgerMonths, mutate]);

  const setBedCount = useCallback(
    (house: number, count: number) => {
      mutate((prev) => ({
        ...prev,
        bedCounts: { ...prev.bedCounts, [house]: Math.max(0, Math.round(count)) },
      }));
    },
    [mutate]
  );

  const addWaitlistPerson = useCallback(
    (input: Omit<WaitlistPerson, 'id' | 'order' | 'status'>) => {
      mutate((prev) => {
        const id = prev.nextId;
        const maxOrder = prev.waitlist.reduce((m, w) => Math.max(m, w.order), 0);
        return {
          ...prev,
          nextId: id + 1,
          waitlist: [...prev.waitlist, { ...input, id, order: maxOrder + 1, status: 'waiting' }],
        };
      });
    },
    [mutate]
  );

  const updateWaitlistStatus = useCallback(
    (id: number, status: WaitlistStatus) => {
      mutate((prev) => ({
        ...prev,
        waitlist: prev.waitlist.map((w) => (w.id === id ? { ...w, status } : w)),
      }));
    },
    [mutate]
  );

  const moveWaitlistPerson = useCallback(
    (id: number, direction: 'up' | 'down') => {
      mutate((prev) => {
        const active = prev.waitlist
          .filter((w) => w.status === 'waiting' || w.status === 'offered')
          .sort((a, b) => a.order - b.order);
        const idx = active.findIndex((w) => w.id === id);
        const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (idx === -1 || swapIdx < 0 || swapIdx >= active.length) return prev;
        const a = active[idx];
        const b = active[swapIdx];
        return {
          ...prev,
          waitlist: prev.waitlist.map((w) =>
            w.id === a.id ? { ...w, order: b.order } : w.id === b.id ? { ...w, order: a.order } : w
          ),
        };
      });
    },
    [mutate]
  );

  const moveInWaitlistPerson = useCallback(
    (id: number, houseNumber: number, weeklyRentCents: number) => {
      const person = state.waitlist.find((w) => w.id === id);
      if (!person) return null;
      const res = createResident({
        displayName: person.name,
        pronoun: 'they',
        houseNumber,
        weeklyRentCents,
        moveInDate: todayIso(),
        notes: person.notes,
      });
      updateWaitlistStatus(id, 'moved_in');
      return res;
    },
    [state.waitlist, createResident, updateWaitlistStatus]
  );

  const createMeetingLists = useCallback(
    (input: { residentIds: number[]; weekStart: string; requiredCount: number; title: string }) => {
      const created: MeetingList[] = [];
      let nid = state.nextId;
      for (const rid of input.residentIds) {
        const r = state.residents.find((x) => x.id === rid);
        if (!r) continue;
        created.push({
          id: nid++,
          residentId: r.id,
          residentName: r.displayName,
          houseNumber: r.houseNumber,
          title: input.title.trim() || 'Weekly attendance list',
          weekStart: input.weekStart,
          requiredCount: Math.max(1, input.requiredCount),
          status: 'open',
          entries: [],
          createdAt: new Date().toISOString(),
        });
      }
      mutate((prev) => ({
        ...prev,
        nextId: nid,
        meetingLists: [...created, ...prev.meetingLists],
      }));
      return created;
    },
    [state.nextId, state.residents, mutate]
  );

  const addMeetingEntry = useCallback(
    (listId: number, entry: Omit<MeetingEntry, 'id'>) => {
      mutate((prev) => ({
        ...prev,
        nextId: prev.nextId + 1,
        meetingLists: prev.meetingLists.map((l) =>
          l.id === listId ? { ...l, entries: [...l.entries, { ...entry, id: prev.nextId }] } : l
        ),
      }));
    },
    [mutate]
  );

  const removeMeetingEntry = useCallback(
    (listId: number, entryId: number) => {
      mutate((prev) => {
        const list = prev.meetingLists.find((l) => l.id === listId);
        const entry = list?.entries.find((e) => e.id === entryId);
        return {
          ...prev,
          nextId: prev.nextId + 1,
          meetingLists: prev.meetingLists.map((l) =>
            l.id === listId ? { ...l, entries: l.entries.filter((e) => e.id !== entryId) } : l
          ),
          auditLog:
            list && entry
              ? withAudit(prev, 'Meeting removed', `${list.residentName}`, `${entry.program} · ${entry.meetingName || entry.date}`, actorName)
              : prev.auditLog,
        };
      });
    },
    [actorName, mutate]
  );

  const setMeetingListStatus = useCallback(
    (listId: number, status: 'open' | 'submitted') => {
      mutate((prev) => ({
        ...prev,
        meetingLists: prev.meetingLists.map((l) => (l.id === listId ? { ...l, status } : l)),
      }));
    },
    [mutate]
  );

  const createContract = useCallback(
    (input: Omit<BehavioralContract, 'id' | 'number' | 'residentName' | 'houseNumber' | 'status' | 'createdAt'>) => {
      const r = state.residents.find((x) => x.id === input.residentId)!;
      const id = state.nextId;
      const c: BehavioralContract = {
        ...input,
        id,
        number: `CON-${todayIso().slice(0, 4)}-${String(state.contracts.length + 15).padStart(3, '0')}`,
        residentName: r.displayName,
        houseNumber: r.houseNumber,
        status: 'open',
        createdAt: new Date().toISOString(),
      };
      mutate((prev) => ({
        ...prev,
        nextId: id + 2,
        contracts: [c, ...prev.contracts],
        auditLog: withAudit({ ...prev, nextId: id + 1 }, 'Contract created', `${c.number} · ${r.displayName}`, '', actorName),
      }));
      return c;
    },
    [state.residents, state.nextId, state.contracts.length, actorName, mutate]
  );

  const updateContract = useCallback(
    (id: number, patch: Partial<Pick<BehavioralContract, 'meetingRequired' | 'meetingCount' | 'blackoutNoOvernights' | 'blackoutEssentialOnly' | 'blackoutWithHousemate' | 'medsLocked' | 'customTerms' | 'expiresOn'>>) => {
      mutate((prev) => ({
        ...prev,
        contracts: prev.contracts.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      }));
    },
    [mutate]
  );

  const signContract = useCallback(
    (id: number, signedName: string, signatureData: string | null) => {
      mutate((prev) => ({
        ...prev,
        contracts: prev.contracts.map((c) =>
          c.id === id ? { ...c, status: 'signed', signedName, signatureData, signedAt: new Date().toISOString() } : c
        ),
      }));
    },
    [mutate]
  );

  const voidContract = useCallback(
    (id: number) => {
      mutate((prev) => {
        const target = prev.contracts.find((c) => c.id === id);
        return {
          ...prev,
          nextId: prev.nextId + 1,
          contracts: prev.contracts.map((c) => (c.id === id ? { ...c, status: 'void' } : c)),
          auditLog: target ? withAudit(prev, 'Contract voided', `${target.number} · ${target.residentName}`, '', actorName) : prev.auditLog,
        };
      });
    },
    [actorName, mutate]
  );

  const openMinutesWeek = useCallback(
    (houseNumber: number, weekStart: string) => {
      const existing = state.minutes.find((m) => m.houseNumber === houseNumber && m.weekStart === weekStart);
      if (existing) return existing;
      const id = state.nextId;
      const houseResidents = state.residents.filter((r) => r.status === 'active' && r.houseNumber === houseNumber);
      const sheet: HouseMinutes = {
        id,
        houseNumber,
        weekStart,
        notes: '',
        lines: houseResidents.map((r) => ({
          residentId: r.id,
          residentName: r.displayName,
          sponsor: '',
          meetingCount: '',
          stepwork: '',
          chores: '',
          talkAbout: '',
          submittedAt: null,
        })),
        updatedAt: new Date().toISOString(),
      };
      mutate((prev) => ({
        ...prev,
        nextId: id + 1,
        minutes: [sheet, ...prev.minutes],
      }));
      return sheet;
    },
    [state.minutes, state.nextId, state.residents, mutate]
  );

  const saveMinutes = useCallback(
    (id: number, notes: string, lines: HouseMinutes['lines']) => {
      mutate((prev) => ({
        ...prev,
        minutes: prev.minutes.map((m) => (m.id === id ? { ...m, notes, lines, updatedAt: new Date().toISOString() } : m)),
      }));
    },
    [mutate]
  );

  const saveMyMinutesCheckin = useCallback(
    (id: number, residentId: number, patch: Partial<Omit<HouseMinutes['lines'][number], 'residentId' | 'residentName'>>) => {
      mutate((prev) => ({
        ...prev,
        minutes: prev.minutes.map((m) =>
          m.id === id
            ? {
                ...m,
                lines: m.lines.map((l) =>
                  l.residentId === residentId ? { ...l, ...patch, submittedAt: new Date().toISOString() } : l
                ),
                updatedAt: new Date().toISOString(),
              }
            : m
        ),
      }));
    },
    [mutate]
  );

  const createWelcomeLetter = useCallback(
    (input: {
      residentId: number;
      houseNumber: number;
      intake: boolean;
      clientName: string;
      weeklyRentCents: number;
      moveInDate: string;
      contacts: Record<LetterContactRole, string>;
    }) => {
      const id = state.nextId;
      const letter: WelcomeLetter = {
        ...input,
        id,
        number: `WL-${todayIso().slice(0, 4)}-${String(state.letters.length + 32).padStart(3, '0')}`,
        status: 'open',
        createdAt: new Date().toISOString(),
      };
      mutate((prev) => ({
        ...prev,
        nextId: id + 1,
        letters: [letter, ...prev.letters],
      }));
      return letter;
    },
    [state.nextId, state.letters.length, mutate]
  );

  const signWelcomeLetter = useCallback(
    (id: number, signedName: string, signatureData: string | null) => {
      mutate((prev) => ({
        ...prev,
        letters: prev.letters.map((l) =>
          l.id === id ? { ...l, status: 'signed', signedName, signatureData, signedAt: new Date().toISOString() } : l
        ),
      }));
    },
    [mutate]
  );

  const voidWelcomeLetter = useCallback(
    (id: number) => {
      mutate((prev) => {
        const target = prev.letters.find((l) => l.id === id);
        return {
          ...prev,
          nextId: prev.nextId + 1,
          letters: prev.letters.map((l) => (l.id === id ? { ...l, status: 'void' } : l)),
          auditLog: target ? withAudit(prev, 'Welcome letter voided', `${target.number} · ${target.clientName}`, '', actorName) : prev.auditLog,
        };
      });
    },
    [actorName, mutate]
  );

  const createVisitorRequest = useCallback(
    (input: Omit<VisitorRequest, 'id' | 'residentName' | 'houseNumber' | 'staffNote' | 'createdAt'> & { saveGuest?: boolean }) => {
      const r = state.residents.find((x) => x.id === input.residentId)!;
      const id = state.nextId;
      const { saveGuest, ...rest } = input;
      const req: VisitorRequest = {
        ...rest,
        id,
        residentName: r.displayName,
        houseNumber: r.houseNumber,
        staffNote: '',
        createdAt: new Date().toISOString(),
      };
      mutate((prev) => {
        let nid = id + 1;
        const saved =
          saveGuest && !prev.savedGuests.some((g) => g.residentId === r.id && g.guestName.toLowerCase() === req.guestName.toLowerCase())
            ? [
                ...prev.savedGuests,
                {
                  id: nid++,
                  residentId: r.id,
                  guestName: req.guestName,
                  gender: req.gender,
                  recovery: req.recovery,
                  livesIn: req.livesIn,
                  emergencyContact: req.emergencyContact,
                },
              ]
            : prev.savedGuests;
        const newNotices =
          req.status === 'pending'
            ? [
                {
                  id: nid++,
                  title: `Visitor request waiting · House ${r.houseNumber}`,
                  body: `${r.displayName} asked to have ${req.guestName} visit.`,
                  href: '/visitors',
                  houseNumber: r.houseNumber,
                  createdAt: new Date().toISOString(),
                  dismissed: false,
                },
                ...prev.notices,
              ]
            : prev.notices;
        return {
          ...prev,
          nextId: nid,
          visitors: [req, ...prev.visitors],
          savedGuests: saved,
          notices: newNotices,
        };
      });
      return req;
    },
    [state.residents, state.nextId, mutate]
  );

  const decideVisitor = useCallback(
    (id: number, status: VisitStatus, staffNote: string) => {
      mutate((prev) => ({
        ...prev,
        visitors: prev.visitors.map((v) => (v.id === id ? { ...v, status, staffNote: staffNote.trim() } : v)),
      }));
    },
    [mutate]
  );

  const saveScholarshipApp = useCallback(
    (input: Partial<ScholarshipApplication> & { residentId: number; sourceId: number }) => {
      const r = state.residents.find((x) => x.id === input.residentId)!;
      if (input.id) {
        let updated!: ScholarshipApplication;
        mutate((prev) => ({
          ...prev,
          scholarshipApps: prev.scholarshipApps.map((a) => {
            if (a.id !== input.id) return a;
            updated = {
              ...a,
              ...input,
              residentName: r.displayName,
              houseNumber: r.houseNumber,
              updatedBy: actorName,
              updatedAt: new Date().toISOString(),
            };
            return updated;
          }),
        }));
        return updated ?? ({ ...input, residentName: r.displayName, houseNumber: r.houseNumber } as ScholarshipApplication);
      }
      const id = state.nextId;
      const app: ScholarshipApplication = {
        id,
        residentId: r.id,
        residentName: r.displayName,
        houseNumber: r.houseNumber,
        sourceId: input.sourceId,
        status: input.status ?? 'planning',
        appliedOn: input.appliedOn ?? '',
        followUpOn: input.followUpOn ?? '',
        decidedOn: input.decidedOn ?? '',
        amountCents: input.amountCents ?? null,
        coversText: input.coversText ?? '',
        coversFrom: input.coversFrom ?? '',
        coversTo: input.coversTo ?? '',
        denialReason: input.denialReason ?? '',
        notes: input.notes ?? '',
        createdBy: actorName,
        createdAt: new Date().toISOString(),
        updatedBy: null,
        updatedAt: null,
      };
      mutate((prev) => ({
        ...prev,
        nextId: id + 1,
        scholarshipApps: [app, ...prev.scholarshipApps],
      }));
      return app;
    },
    [state.residents, state.nextId, actorName, mutate]
  );

  const markScholarshipFollowedUp = useCallback(
    (id: number) => {
      mutate((prev) => ({
        ...prev,
        scholarshipApps: prev.scholarshipApps.map((a) =>
          a.id === id ? { ...a, followUpOn: '', updatedBy: actorName, updatedAt: new Date().toISOString() } : a
        ),
      }));
    },
    [actorName, mutate]
  );

  const removeScholarshipApp = useCallback(
    (id: number) => {
      mutate((prev) => {
        const target = prev.scholarshipApps.find((a) => a.id === id);
        return {
          ...prev,
          nextId: prev.nextId + 1,
          scholarshipApps: prev.scholarshipApps.filter((a) => a.id !== id),
          auditLog: target ? withAudit(prev, 'Scholarship removed', `${target.residentName}`, '', actorName) : prev.auditLog,
        };
      });
    },
    [actorName, mutate]
  );

  const saveScholarshipSource = useCallback(
    (input: Partial<ScholarshipSource> & { name: string }) => {
      mutate((prev) => {
        if (input.id) {
          return {
            ...prev,
            scholarshipSources: prev.scholarshipSources.map((s) => (s.id === input.id ? { ...s, ...input } : s)),
          };
        }
        return {
          ...prev,
          nextId: prev.nextId + 1,
          scholarshipSources: [
            ...prev.scholarshipSources,
            {
              id: prev.nextId,
              name: input.name.trim(),
              website: (input.website || '').trim(),
              phone: (input.phone || '').trim(),
              email: (input.email || '').trim(),
              covers: (input.covers || '').trim(),
              notes: (input.notes || '').trim(),
              retired: false,
            },
          ],
        };
      });
    },
    [mutate]
  );

  const toggleRetireSource = useCallback(
    (id: number) => {
      mutate((prev) => ({
        ...prev,
        scholarshipSources: prev.scholarshipSources.map((s) => (s.id === id ? { ...s, retired: !s.retired } : s)),
      }));
    },
    [mutate]
  );

  const createStaffAccount = useCallback(
    (input: {
      name: string;
      email: string;
      password?: string;
      role: StaffTitle;
      houseNumber?: number | null;
      ownHouse?: number | null;
    }) => {
      const email = input.email.trim().toLowerCase();
      const name = input.name.trim();
      const pw = (input.password || '').trim();
      if (!name) return { ok: false as const, error: 'Enter the staff member name.' };
      if (!email.includes('@')) return { ok: false as const, error: 'Enter a valid email address.' };
      if (pw && pw.length < 8) return { ok: false as const, error: 'Password must be at least 8 characters (or leave blank for Google Sign-In).' };
      if (state.accounts.some((a) => a.email.toLowerCase() === email)) {
        return { ok: false as const, error: 'An account with that email already exists.' };
      }
      if (state.accounts.length >= accountPolicy.maxAccounts) {
        return {
          ok: false as const,
          error: `Reached the ${accountPolicy.maxAccounts}-account limit. Disable or remove an old slot or raise the limit first.`,
        };
      }
      mutate((prev) => {
        const id = prev.nextId;
        const acc: Account = {
          id,
          name,
          email,
          password: pw,
          role: input.role,
          staffTitle: input.role,
          houseNumber: input.role === 'House manager' ? input.houseNumber ?? 4 : null,
          ownHouse: input.role === 'Housing coordinator' ? input.ownHouse ?? null : null,
          residentId: null,
          status: 'active',
          createdAt: new Date().toISOString(),
          lastSignInAt: null,
        };
        return {
          ...prev,
          nextId: id + 1,
          accounts: [...prev.accounts, acc],
          auditLog: withAudit(
            prev,
            'Staff account created',
            `${name} (${email})`,
            `${input.role}${acc.houseNumber ? ` · House ${acc.houseNumber}` : ''}${pw ? ' · password set' : ' · Google Sign-In'}`,
            actorName
          ),
        };
      });
      return { ok: true as const };
    },
    [state.accounts, accountPolicy.maxAccounts, actorName, mutate]
  );

  const updateAccountPolicy = useCallback(
    (patch: Partial<AccountPolicy>) => {
      mutate((prev) => {
        const cur: AccountPolicy = {
          houseKey: (prev.accountPolicy?.houseKey || DEFAULT_ACCOUNT_POLICY.houseKey).trim(),
          staffSignupMode: prev.accountPolicy?.staffSignupMode || DEFAULT_ACCOUNT_POLICY.staffSignupMode,
          maxAccounts: Number(prev.accountPolicy?.maxAccounts) || DEFAULT_ACCOUNT_POLICY.maxAccounts,
        };
        const nextMax =
          patch.maxAccounts !== undefined
            ? Math.min(1000, Math.max(1, Math.round(Number(patch.maxAccounts) || DEFAULT_ACCOUNT_POLICY.maxAccounts)))
            : cur.maxAccounts;
        const nextKey = patch.houseKey !== undefined ? patch.houseKey.trim() : cur.houseKey;
        const nextMode = patch.staffSignupMode ?? cur.staffSignupMode;
        const modeSummary =
          nextMode === 'house_key'
            ? 'Staff enter House Key · Residents use personal email + code'
            : nextMode === 'coordinator_only'
              ? 'Coordinator creates staff · Residents use personal email + code'
              : `Anyone can sign up (up to ${nextMax})`;
        return {
          ...prev,
          nextId: prev.nextId + 1,
          accountPolicy: {
            houseKey: nextKey,
            staffSignupMode: nextMode,
            maxAccounts: nextMax,
          },
          auditLog: withAudit(
            prev,
            'Account policy updated',
            modeSummary,
            `Account limit: ${nextMax} accounts`,
            actorName
          ),
        };
      });
    },
    [actorName, mutate]
  );

  const updateHouseKey = useCallback(
    (newKey: string) => {
      const cleaned = newKey.trim();
      if (cleaned.length < 4 || cleaned.length > 64) {
        return { ok: false as const, error: 'Use 4 to 64 characters for the House Key.' };
      }
      mutate((prev) => {
        const cur = prev.accountPolicy ?? DEFAULT_ACCOUNT_POLICY;
        return {
          ...prev,
          nextId: prev.nextId + 1,
          accountPolicy: {
            ...cur,
            houseKey: cleaned,
          },
          auditLog: withAudit(
            prev,
            'House Key updated',
            'Staff sign-up key',
            'Updated coordinator House Key for staff sign-ups.',
            actorName
          ),
        };
      });
      return { ok: true as const, key: cleaned };
    },
    [actorName, mutate]
  );

  const rotateHouseKey = useCallback(() => {
    const nextKey = generateHouseKey();
    updateHouseKey(nextKey);
    return nextKey;
  }, [updateHouseKey]);

  const importBackupData = useCallback(
    async (nextState: AppState, sourceLabel: string) => {
      const cur = stateRef.current;
      const activeUser = cur.accounts.find((a) => a.id === cur.currentAccountId) ?? null;
      let accounts = [...nextState.accounts];
      let nextId = nextState.nextId;
      let currentAccountId: number | null = null;

      if (activeUser) {
        const match = accounts.find(
          (a) => a.email.toLowerCase() === activeUser.email.toLowerCase()
        );
        if (match) {
          currentAccountId = match.id;
        } else {
          const preserved: Account = { ...activeUser, id: nextId++ };
          accounts = [...accounts, preserved];
          currentAccountId = preserved.id;
        }
      }

      const merged: AppState = normalizeLoadedState({
        ...nextState,
        nextId: nextId + 1,
        accounts,
        currentAccountId,
        seededFromBackupAt: new Date().toISOString(),
        auditLog: [
          {
            id: nextId,
            action: 'Backup imported',
            subject: sourceLabel,
            detail: `${nextState.residents.length} residents · ${nextState.invoices.length} invoices · ${nextState.ledgerMonths.length} ledger months`,
            actorName,
            createdAt: new Date().toISOString(),
          },
          ...nextState.auditLog,
        ],
      });

      applyExternalState(merged);

      const active = activeRoleRef.current;
      if (active && active.role === 'Housing coordinator' && auth.currentUser) {
        lastLocalPushAtRef.current = Date.now();
        setCloudSync((c) => ({ ...c, syncing: true, error: null }));
        try {
          await pushFullStateToFirestore(merged, actorName, true);
          lastLocalPushAtRef.current = Date.now();
          setCloudSync({
            active: true,
            syncing: false,
            lastSyncedAt: new Date().toISOString(),
            error: null,
          });
        } catch (err) {
          setCloudSync((c) => ({
            ...c,
            syncing: false,
            error: err instanceof Error ? err.message : String(err),
          }));
        }
      }
    },
    [actorName, applyExternalState]
  );

  const restoreBundledBackup = useCallback(async () => {
    const res = await fetchBundledBackupState();
    if (!res) return false;
    await importBackupData(res.state, 'Novak House Dec 14 backup');
    return true;
  }, [importBackupData]);

  const exportBackupJson = useCallback(() => {
    return exportAppStateBackup(stateRef.current, actorName);
  }, [actorName]);

  const updateAccount = useCallback(
    (id: number, patch: { role?: AccountRole; houseNumber?: number | null; ownHouse?: number | null; status?: 'active' | 'disabled' }) => {
      mutate((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) => {
          if (a.id !== id) return a;
          const nextRole = patch.role ?? a.role;
          return {
            ...a,
            ...patch,
            staffTitle:
              nextRole === 'Resident'
                ? undefined
                : nextRole === 'House manager'
                  ? 'House manager'
                  : 'Housing coordinator',
          };
        }),
      }));
    },
    [mutate]
  );

  const generateResetLink = useCallback(
    (id: number) => {
      const token = `rst-${Date.now().toString(36)}`;
      mutate((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) => (a.id === id ? { ...a, resetToken: token } : a)),
      }));
      return `${window.location.origin}${window.location.pathname}#/reset-password?token=${token}`;
    },
    [mutate]
  );

  const importLedgerFromSheet = useCallback(
    (input: {
      month: string;
      fridays: string[];
      rows: ParsedLedgerSheet['rows'];
      createMissingResidents: boolean;
      sourceLabel: string;
    }) => {
      let importedRows = 0;
      let createdResidents = 0;
      mutate((prev) => {
        let nid = prev.nextId;
        let nextClientNum = getNextClientNumber(prev.residents, prev.formerResidents);
        const existingRes = [...prev.residents];
        const resByName = new Map(existingRes.map((r) => [r.displayName.trim().toLowerCase(), r]));
        const newResidents: Resident[] = [];
        const nextBedCounts = { ...prev.bedCounts };
        const rowsPerHouse = new Map<number, number>();

        const mappedRows: LedgerRow[] = input.rows.map((r) => {
          rowsPerHouse.set(r.house, (rowsPerHouse.get(r.house) ?? 0) + 1);
          const norm = r.label.trim().toLowerCase();
          const isOpen = norm === 'open' || norm === 'open bed' || norm === 'opem';
          let residentId: number | null = null;
          if (!isOpen && !r.crossedOut) {
            let matched = resByName.get(norm);
            if (!matched && input.createMissingResidents) {
              matched = {
                id: nid++,
                clientNumber: nextClientNum++,
                displayName: r.label.trim(),
                pronoun: r.house === 4 || r.house === 7 ? 'she' : 'they',
                houseNumber: r.house,
                weeklyRentCents: r.weeklyRateCents,
                moveInDate: todayIso(),
                status: 'active',
                claimCode: makeClaimCode(),
                notes: r.note || `Imported from ${input.sourceLabel}`,
                createdAt: new Date().toISOString(),
              };
              resByName.set(norm, matched);
              newResidents.push(matched);
              createdResidents++;
            }
            residentId = matched?.id ?? null;
          }
          importedRows++;
          return {
            id: nid++,
            house: r.house,
            slot: r.slot,
            label: r.label,
            residentId,
            crossedOut: r.crossedOut,
            priorBalanceCents: r.priorBalanceCents,
            weeklyRateCents: r.weeklyRateCents,
            cells: r.cells,
            typedBalanceCents: r.typedBalanceCents,
            looksRight: r.looksRight,
            note: r.note,
          };
        });

        for (const [house, count] of rowsPerHouse.entries()) {
          if (!nextBedCounts[house] || count > nextBedCounts[house]) {
            nextBedCounts[house] = count;
          }
        }

        const otherMonths = prev.ledgerMonths.filter((m) => m.month !== input.month);
        const nextLedgerMonths = [
          ...otherMonths,
          { month: input.month, fridays: input.fridays, rows: mappedRows },
        ].sort((a, b) => a.month.localeCompare(b.month));

        const auditNextId = nid;
        nid += 1;

        return {
          ...prev,
          nextId: nid,
          bedCounts: nextBedCounts,
          residents: [...prev.residents, ...newResidents],
          ledgerMonths: nextLedgerMonths,
          auditLog: withAudit(
            { ...prev, nextId: auditNextId },
            'Sheet imported',
            `${input.sourceLabel} · ${input.month}`,
            `${importedRows} ledger line(s) imported${createdResidents > 0 ? `, ${createdResidents} resident(s) added` : ''}.`,
            actorName
          ),
        };
      });
      return { importedRows, createdResidents };
    },
    [mutate, actorName]
  );

  const importResidentsFromSheet = useCallback(
    (entries: ParsedResidentsSheet['entries'], sourceLabel: string) => {
      let addedActive = 0;
      let addedFormer = 0;
      mutate((prev) => {
        let nid = prev.nextId;
        let nextNum = getNextClientNumber(prev.residents, prev.formerResidents);
        const usedNums = new Set(prev.residents.map((r) => r.clientNumber).filter((n) => n > 0));
        const allocNum = (preferred?: number | null): number => {
          if (preferred && preferred > 0 && !usedNums.has(preferred)) {
            usedNums.add(preferred);
            if (preferred >= nextNum) nextNum = preferred + 1;
            return preferred;
          }
          while (usedNums.has(nextNum)) nextNum++;
          usedNums.add(nextNum);
          return nextNum++;
        };

        const existingByNameStatus = new Set(
          prev.residents.map((r) => `${r.displayName.trim().toLowerCase()}::${r.houseNumber}::${r.status}`)
        );
        const activeNames = new Set(
          prev.residents.filter((r) => r.status === 'active').map((r) => r.displayName.trim().toLowerCase())
        );
        const formerNames = new Set(prev.formerResidents.map((f) => f.name.trim().toLowerCase()));
        const newResidents: Resident[] = [];
        const newFormer: FormerResident[] = [];

        for (const e of entries) {
          const norm = e.name.trim().toLowerCase();
          if (!norm || norm === 'open' || norm === 'open bed') continue;
          const exactKey = `${norm}::${e.houseNumber}::${e.status}`;
          const hasNum = typeof e.clientNumber === 'number' && e.clientNumber > 0 && usedNums.has(e.clientNumber);

          if (e.status === 'active') {
            if (hasNum || activeNames.has(norm)) continue;
            activeNames.add(norm);
            addedActive++;
            newResidents.push({
              id: nid++,
              clientNumber: allocNum(e.clientNumber),
              displayName: e.name.trim(),
              pronoun: e.houseNumber === 4 || e.houseNumber === 7 ? 'she' : 'they',
              houseNumber: e.houseNumber,
              weeklyRentCents: e.weeklyRentCents,
              moveInDate: e.moveInDate || todayIso(),
              status: 'active',
              claimCode: makeClaimCode(),
              notes: e.notes,
              createdAt: new Date().toISOString(),
            });
          } else {
            let linkedResId: number | null = null;
            let assignedNum = e.clientNumber ?? null;
            if (!hasNum && !existingByNameStatus.has(exactKey)) {
              existingByNameStatus.add(exactKey);
              const masterNum = allocNum(e.clientNumber);
              assignedNum = masterNum;
              const masterResId = nid++;
              linkedResId = masterResId;
              newResidents.push({
                id: masterResId,
                clientNumber: masterNum,
                displayName: e.name.trim(),
                pronoun: e.houseNumber === 4 || e.houseNumber === 7 ? 'she' : 'they',
                houseNumber: e.houseNumber,
                weeklyRentCents: e.weeklyRentCents,
                moveInDate: e.moveInDate || todayIso(),
                status: 'moved_out',
                claimCode: '',
                notes: e.notes,
                createdAt: new Date().toISOString(),
              });
            }
            if (!formerNames.has(norm) || (e.clientNumber && !prev.formerResidents.some((f) => f.clientNumber === e.clientNumber))) {
              formerNames.add(norm);
              addedFormer++;
              const owedCents = e.owedCents ?? e.stillOwesCents ?? null;
              const stillCents = e.stillOwesCents ?? owedCents;
              newFormer.push({
                id: nid++,
                residentId: linkedResId,
                clientNumber: assignedNum,
                name: e.name.trim(),
                houseNumber: e.houseNumber,
                moveInDate: e.moveInDate || todayIso(),
                moveOutDate: e.moveOutDate || todayIso(),
                owedAtMoveOutCents: owedCents,
                paidSinceCents:
                  owedCents !== null && stillCents !== null ? Math.max(0, owedCents - stillCents) : 0,
                stillOwesCents: stillCents,
                ban: e.ban === 'yes' ? 'yes' : 'no',
                banReason: e.banReason || '',
                needsReview: false,
                removed: false,
                notes: e.notes,
                payments: [],
                createdAt: new Date().toISOString(),
              });
            }
          }
        }

        const auditId = nid++;
        return {
          ...prev,
          nextId: nid,
          residents: [...prev.residents, ...newResidents],
          formerResidents: [...newFormer, ...prev.formerResidents],
          auditLog: withAudit(
            { ...prev, nextId: auditId },
            'Residents imported',
            sourceLabel,
            `${addedActive} active, ${addedFormer} former resident(s) added.`,
            actorName
          ),
        };
      });
      return { addedActive, addedFormer };
    },
    [mutate, actorName]
  );

  const updateSheetSyncConfig = useCallback(
    (patch: Partial<SheetSyncConfig>) => {
      mutate((prev) => ({
        ...prev,
        sheetSync: {
          driveId: prev.sheetSync?.driveId ?? 'ALL',
          driveName: prev.sheetSync?.driveName ?? 'Shared Drives',
          spreadsheetId: prev.sheetSync?.spreadsheetId ?? '',
          spreadsheetName: prev.sheetSync?.spreadsheetName ?? '',
          ledgerTab: prev.sheetSync?.ledgerTab ?? '',
          appPaymentsTab: prev.sheetSync?.appPaymentsTab ?? 'App payments',
          lastSyncedAt: prev.sheetSync?.lastSyncedAt ?? null,
          syncedPaymentKeys: prev.sheetSync?.syncedPaymentKeys ?? [],
          ...patch,
        },
      }));
    },
    [mutate]
  );

  const markPaymentsSyncedToSheet = useCallback(
    (keys: string[]) => {
      if (keys.length === 0) return;
      mutate((prev) => {
        const currentKeys = prev.sheetSync?.syncedPaymentKeys ?? [];
        const merged = Array.from(new Set([...currentKeys, ...keys]));
        return {
          ...prev,
          nextId: prev.nextId + 1,
          sheetSync: {
            driveId: prev.sheetSync?.driveId ?? 'ALL',
            driveName: prev.sheetSync?.driveName ?? 'Shared Drives',
            spreadsheetId: prev.sheetSync?.spreadsheetId ?? '',
            spreadsheetName: prev.sheetSync?.spreadsheetName ?? '',
            ledgerTab: prev.sheetSync?.ledgerTab ?? '',
            appPaymentsTab: prev.sheetSync?.appPaymentsTab ?? 'App payments',
            lastSyncedAt: new Date().toISOString(),
            syncedPaymentKeys: merged,
          },
          auditLog: withAudit(
            prev,
            'Synced to Google Sheets',
            prev.sheetSync?.spreadsheetName || 'App payments',
            `Added ${keys.length} payment(s) to ${prev.sheetSync?.appPaymentsTab || 'App payments'}.`,
            actorName
          ),
        };
      });
    },
    [mutate, actorName]
  );

  const setPendingInvite = useCallback((code: string, nextPath?: string) => {
    setPendingInviteCode(code);
    if (nextPath !== undefined) setPendingNextPath(nextPath);
  }, []);

  const clearPendingInvite = useCallback(() => {
    setPendingInviteCode('');
    setPendingNextPath('');
  }, []);

  // Avoid unused import warning
  void invoiceBalance;

  const value: StoreContextValue = {
    state,
    currentUser,
    access,
    cloudSync,
    pendingInviteCode,
    pendingNextPath,
    setPendingInvite,
    clearPendingInvite,
    accountPolicy,
    signIn,
    signInDemo,
    signInWithGoogleAccount,
    joinStaffWithHouseKey,
    claimResidentWithGoogle,
    signUp,
    requestPasswordReset,
    resetPasswordWithToken,
    signOut,
    resetDemoData,
    updateHouseKey,
    rotateHouseKey,
    importBackupData,
    restoreBundledBackup,
    exportBackupJson,
    dismissNotice,
    createResident,
    updateResident,
    regenerateClaimCode,
    moveOutResident,
    updateFormerResident,
    addFormerPayment,
    createInvoice,
    signInvoice,
    addInvoicePayment,
    removeInvoicePayment,
    setInvoiceStatus,
    setInvoiceRecordsOnly,
    setInvoiceUnableNote,
    setInvoicePastDue,
    createBackRentInvoice,
    addBackRentPayment,
    updateLedgerRow,
    addLedgerRow,
    removeLedgerRow,
    startNextLedgerMonth,
    importLedgerFromSheet,
    importResidentsFromSheet,
    updateSheetSyncConfig,
    markPaymentsSyncedToSheet,
    setBedCount,
    addWaitlistPerson,
    updateWaitlistStatus,
    moveWaitlistPerson,
    moveInWaitlistPerson,
    createMeetingLists,
    addMeetingEntry,
    removeMeetingEntry,
    setMeetingListStatus,
    createContract,
    updateContract,
    signContract,
    voidContract,
    openMinutesWeek,
    saveMinutes,
    saveMyMinutesCheckin,
    createWelcomeLetter,
    signWelcomeLetter,
    voidWelcomeLetter,
    createVisitorRequest,
    decideVisitor,
    saveScholarshipApp,
    markScholarshipFollowedUp,
    removeScholarshipApp,
    saveScholarshipSource,
    toggleRetireSource,
    createStaffAccount,
    updateAccountPolicy,
    updateAccount,
    generateResetLink,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
