import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  setDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { DEFAULT_HOUSE_KEY } from './backup';
import type {
  Account,
  AccountPolicy,
  AccountRole,
  AppState,
  AuditEntry,
  BackRentInvoice,
  BehavioralContract,
  FormerResident,
  HouseMinutes,
  Invoice,
  LedgerMonth,
  MeetingList,
  Notice,
  Resident,
  SavedGuest,
  ScholarshipApplication,
  ScholarshipSource,
  StaffTitle,
  VisitorRequest,
  WaitlistPerson,
  WelcomeLetter,
} from './types';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export const BOOTSTRAP_COORDINATOR_EMAILS = new Set([
  'celi@novaksrecoveryhousing.com',
  'ccabazza@novaksrecoveryhousing.com',
]);

export interface UidRoleDoc {
  uid: string;
  accountId?: number;
  email: string;
  role: AccountRole;
  houseNumber: number | null;
  ownHouse: number | null;
  residentId: number | null;
  status: 'active' | 'disabled';
  houseKeyInput?: string;
  claimCodeInput?: string;
  createdAt?: string;
  lastSignInAt?: string;
}

function cleanId(v: string | number): string {
  return String(v).replace(/[^a-zA-Z0-9_\-@.]/g, '_');
}

function stripUndefined<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

export async function fetchUidRole(uid: string): Promise<UidRoleDoc | null> {
  const path = `uid_roles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'uid_roles', uid));
    return snap.exists() ? (snap.data() as UidRoleDoc) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchWorkspaceMeta(): Promise<Record<string, unknown> | null> {
  const path = 'workspace_meta/config';
  try {
    const snap = await getDoc(doc(db, 'workspace_meta', 'config'));
    return snap.exists() ? (snap.data() as Record<string, unknown>) : null;
  } catch (err) {
    // Unregistered users before role assignment may be rejected cleanly by rules
    if (err instanceof Error && err.message.toLowerCase().includes('permission')) {
      return null;
    }
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchHouseKeySecret(): Promise<string | null> {
  const path = 'workspace_secrets/house_key';
  try {
    const snap = await getDoc(doc(db, 'workspace_secrets', 'house_key'));
    if (!snap.exists()) return null;
    const data = snap.data() as { key?: string };
    return typeof data.key === 'string' ? data.key : null;
  } catch {
    return null;
  }
}

export async function saveHouseKeySecret(key: string, updatedBy: string): Promise<void> {
  const path = 'workspace_secrets/house_key';
  try {
    await setDoc(doc(db, 'workspace_secrets', 'house_key'), {
      key: key.trim(),
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy.slice(0, 120) || 'Coordinator',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function registerBootstrapCoordinatorRole(user: User, existingAccount?: Account): Promise<UidRoleDoc> {
  const email = (user.email || '').trim().toLowerCase();
  const payload: UidRoleDoc = {
    uid: user.uid,
    ...(existingAccount ? { accountId: existingAccount.id } : {}),
    email,
    role: 'Housing coordinator',
    houseNumber: existingAccount?.houseNumber ?? null,
    ownHouse: existingAccount?.ownHouse ?? null,
    residentId: null,
    status: 'active',
    createdAt: new Date().toISOString(),
    lastSignInAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'uid_roles', user.uid), stripUndefined(payload));
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `uid_roles/${user.uid}`);
  }
}

export async function claimInviteInFirestore(user: User): Promise<UidRoleDoc | null> {
  const email = (user.email || '').trim().toLowerCase();
  if (!email) return null;
  const invitePath = `account_invites/${email}`;
  try {
    const inviteSnap = await getDoc(doc(db, 'account_invites', email));
    if (!inviteSnap.exists()) return null;
    const inv = inviteSnap.data() as {
      accountId: number;
      email: string;
      role: AccountRole;
      houseNumber: number | null;
      ownHouse: number | null;
      residentId: number | null;
      status: 'active' | 'disabled';
    };
    if (inv.status !== 'active') return null;

    const uidRole: UidRoleDoc = {
      uid: user.uid,
      accountId: inv.accountId,
      email,
      role: inv.role,
      houseNumber: inv.houseNumber ?? null,
      ownHouse: inv.ownHouse ?? null,
      residentId: inv.residentId ?? null,
      status: 'active',
      createdAt: new Date().toISOString(),
      lastSignInAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'uid_roles', user.uid), stripUndefined(uidRole));
    return uidRole;
  } catch (err) {
    if (err instanceof Error && err.message.toLowerCase().includes('permission')) {
      return null;
    }
    handleFirestoreError(err, OperationType.GET, invitePath);
  }
}

export async function joinStaffWithHouseKeyInFirestore(input: {
  user: User;
  accountId: number;
  name: string;
  role: StaffTitle;
  houseNumber: number | null;
  houseKey: string;
}): Promise<{ ok: true; uidRole: UidRoleDoc; account: Account } | { ok: false; error: string }> {
  const email = (input.user.email || '').trim().toLowerCase();
  const key = input.houseKey.trim();
  const now = new Date().toISOString();

  const uidRole: UidRoleDoc = {
    uid: input.user.uid,
    accountId: input.accountId,
    email,
    role: input.role,
    houseNumber: input.role === 'House manager' ? input.houseNumber ?? 4 : null,
    ownHouse: null,
    residentId: null,
    status: 'active',
    houseKeyInput: key,
    createdAt: now,
    lastSignInAt: now,
  };

  const account: Account = {
    id: input.accountId,
    name: input.name.trim() || email.split('@')[0] || 'Staff',
    email,
    password: '',
    role: input.role,
    staffTitle: input.role,
    houseNumber: uidRole.houseNumber,
    ownHouse: null,
    residentId: null,
    status: 'active',
    createdAt: now,
    lastSignInAt: now,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'uid_roles', input.user.uid), stripUndefined(uidRole));
    batch.set(doc(db, 'accounts', cleanId(account.id)), stripUndefined({ ...account, uid: input.user.uid }));
    await batch.commit();
    return { ok: true, uidRole, account };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      return {
        ok: false,
        error: 'That House Key did not match the coordinator’s key. Check with the housing coordinator.',
      };
    }
    handleFirestoreError(err, OperationType.WRITE, `uid_roles/${input.user.uid}`);
  }
}

export async function claimResidentWithCodeInFirestore(input: {
  user: User;
  accountId: number;
  name: string;
  claimCode: string;
}): Promise<{ ok: true; uidRole: UidRoleDoc; account: Account } | { ok: false; error: string }> {
  const email = (input.user.email || '').trim().toLowerCase();
  const code = input.claimCode.trim().toUpperCase();
  if (!code) return { ok: false, error: 'Enter your resident code.' };

  let codeSnap;
  try {
    codeSnap = await getDoc(doc(db, 'resident_codes', code));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      return { ok: false, error: 'Could not verify resident code. Sign in with Google first.' };
    }
    handleFirestoreError(err, OperationType.GET, `resident_codes/${code}`);
  }

  if (!codeSnap.exists()) {
    return { ok: false, error: 'That resident code was not found. Check with your house manager.' };
  }
  const codeData = codeSnap.data() as { residentId: number; houseNumber: number; active: boolean };
  if (!codeData.active) {
    return { ok: false, error: 'That resident code is no longer active.' };
  }

  const now = new Date().toISOString();
  const uidRole: UidRoleDoc = {
    uid: input.user.uid,
    accountId: input.accountId,
    email,
    role: 'Resident',
    houseNumber: codeData.houseNumber,
    ownHouse: null,
    residentId: codeData.residentId,
    status: 'active',
    claimCodeInput: code,
    createdAt: now,
    lastSignInAt: now,
  };

  const account: Account = {
    id: input.accountId,
    name: input.name.trim() || email.split('@')[0] || 'Resident',
    email,
    password: '',
    role: 'Resident',
    houseNumber: codeData.houseNumber,
    ownHouse: null,
    residentId: codeData.residentId,
    status: 'active',
    createdAt: now,
    lastSignInAt: now,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'uid_roles', input.user.uid), stripUndefined(uidRole));
    batch.set(doc(db, 'accounts', cleanId(account.id)), stripUndefined({ ...account, uid: input.user.uid }));
    await batch.commit();
    return { ok: true, uidRole, account };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `uid_roles/${input.user.uid}`);
  }
}

async function fetchCol<T>(
  colName: string,
  constraints: QueryConstraint[]
): Promise<T[]> {
  try {
    const q = query(collection(db, colName), ...constraints);
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as T);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      return [];
    }
    handleFirestoreError(err, OperationType.LIST, colName);
  }
}

export async function loadWorkspaceFromFirestore(
  roleDoc: UidRoleDoc,
  fallbackBase: AppState
): Promise<AppState> {
  const isCoord =
    roleDoc.role === 'Housing coordinator' ||
    BOOTSTRAP_COORDINATOR_EMAILS.has(roleDoc.email.toLowerCase());
  const isMgr = roleDoc.role === 'House manager';
  const isRes = roleDoc.role === 'Resident' && typeof roleDoc.residentId === 'number';

  const meta = await fetchWorkspaceMeta();
  const houseKey = isCoord ? (await fetchHouseKeySecret()) || DEFAULT_HOUSE_KEY : fallbackBase.accountPolicy?.houseKey || DEFAULT_HOUSE_KEY;

  const houseConstraint = (house: number | null) =>
    isCoord
      ? [limit(500)]
      : isMgr && house
        ? [where('houseNumber', '==', house), limit(500)]
        : isRes && roleDoc.residentId
          ? [where('residentId', '==', roleDoc.residentId), limit(250)]
          : [limit(100)];

  const houseNum = roleDoc.houseNumber ?? null;

  const [
    accounts,
    residents,
    formerResidents,
    invoices,
    backRentInvoices,
    ledgerMonths,
    waitlist,
    meetingLists,
    contracts,
    minutes,
    letters,
    savedGuests,
    visitors,
    scholarshipSources,
    scholarshipApps,
    notices,
    auditLog,
  ] = await Promise.all([
    isCoord
      ? fetchCol<Account>('accounts', [limit(120)])
      : fetchCol<Account>('accounts', [where('email', '==', roleDoc.email.toLowerCase()), limit(5)]),
    isCoord
      ? fetchCol<Resident>('residents', [limit(200)])
      : isMgr && houseNum
        ? fetchCol<Resident>('residents', [where('houseNumber', '==', houseNum), limit(100)])
        : isRes && roleDoc.residentId
          ? fetchCol<Resident>('residents', [where('id', '==', roleDoc.residentId), limit(5)])
          : Promise.resolve([]),
    isCoord || (isMgr && houseNum)
      ? fetchCol<FormerResident>('former_residents', houseConstraint(houseNum))
      : Promise.resolve([]),
    fetchCol<Invoice>('invoices', houseConstraint(houseNum)),
    isCoord || (isMgr && houseNum)
      ? fetchCol<BackRentInvoice>('back_rent_invoices', houseConstraint(houseNum))
      : Promise.resolve([]),
    isCoord || isMgr ? fetchCol<LedgerMonth>('ledger_months', [limit(36)]) : Promise.resolve([]),
    isCoord || isMgr ? fetchCol<WaitlistPerson>('waitlist', [limit(150)]) : Promise.resolve([]),
    fetchCol<MeetingList>('meeting_lists', houseConstraint(houseNum)),
    fetchCol<BehavioralContract>('contracts', houseConstraint(houseNum)),
    isCoord
      ? fetchCol<HouseMinutes>('house_minutes', [limit(150)])
      : houseNum
        ? fetchCol<HouseMinutes>('house_minutes', [where('houseNumber', '==', houseNum), limit(100)])
        : Promise.resolve([]),
    fetchCol<WelcomeLetter>('welcome_letters', houseConstraint(houseNum)),
    isCoord || isMgr
      ? fetchCol<SavedGuest>('saved_guests', [limit(200)])
      : isRes && roleDoc.residentId
        ? fetchCol<SavedGuest>('saved_guests', [where('residentId', '==', roleDoc.residentId), limit(50)])
        : Promise.resolve([]),
    fetchCol<VisitorRequest>('visitors', houseConstraint(houseNum)),
    fetchCol<ScholarshipSource>('scholarship_sources', [limit(100)]),
    fetchCol<ScholarshipApplication>('scholarship_applications', houseConstraint(houseNum)),
    isCoord
      ? fetchCol<Notice>('notices', [limit(100)])
      : isMgr && houseNum
        ? fetchCol<Notice>('notices', [where('houseNumber', '==', houseNum), limit(50)])
        : Promise.resolve([]),
    isCoord || isMgr ? fetchCol<AuditEntry>('audit_log', [limit(250)]) : Promise.resolve([]),
  ]);

  const policyFromMeta = (meta?.accountPolicy as Partial<AccountPolicy> | undefined) ?? {};
  const accountPolicy: AccountPolicy = {
    houseKey,
    staffSignupMode: policyFromMeta.staffSignupMode || 'house_key',
    maxAccounts: Number(meta?.maxAccounts ?? policyFromMeta.maxAccounts ?? 100) || 100,
    staffDomain: policyFromMeta.staffDomain,
  };

  const matchedAccount = accounts.find((a) => a.email.toLowerCase() === roleDoc.email.toLowerCase());

  return {
    ...fallbackBase,
    nextId: Number(meta?.nextId ?? fallbackBase.nextId) || fallbackBase.nextId,
    bedCounts: (meta?.bedCounts as Record<number, number>) ?? fallbackBase.bedCounts,
    sheetSync: (meta?.sheetSync as AppState['sheetSync']) ?? fallbackBase.sheetSync,
    seededFromBackupAt: (meta?.seededFromBackupAt as string | null) ?? fallbackBase.seededFromBackupAt,
    accountPolicy,
    accounts: accounts.length ? accounts.sort((a, b) => a.id - b.id) : fallbackBase.accounts,
    currentAccountId: matchedAccount?.id ?? roleDoc.accountId ?? fallbackBase.currentAccountId,
    residents: residents
      .sort((a, b) => (a.clientNumber ?? a.id) - (b.clientNumber ?? b.id))
      .map((r, idx) => ({
        ...r,
        clientNumber: typeof r.clientNumber === 'number' && r.clientNumber > 0 ? r.clientNumber : idx + 1,
      })),
    formerResidents: formerResidents.sort((a, b) => (a.clientNumber ?? a.id) - (b.clientNumber ?? b.id)),
    invoices: invoices.sort((a, b) => b.id - a.id),
    backRentInvoices: backRentInvoices.sort((a, b) => b.id - a.id),
    ledgerMonths: ledgerMonths.sort((a, b) => a.month.localeCompare(b.month)),
    waitlist: waitlist.sort((a, b) => a.order - b.order),
    meetingLists: meetingLists.sort((a, b) => b.id - a.id),
    contracts: contracts.sort((a, b) => b.id - a.id),
    minutes: minutes.sort((a, b) => b.id - a.id),
    letters: letters.sort((a, b) => b.id - a.id),
    savedGuests: savedGuests.sort((a, b) => a.id - b.id),
    visitors: visitors.sort((a, b) => b.id - a.id),
    scholarshipSources: scholarshipSources.sort((a, b) => a.id - b.id),
    scholarshipApps: scholarshipApps.sort((a, b) => b.id - a.id),
    notices: notices.sort((a, b) => b.id - a.id),
    auditLog: auditLog.sort((a, b) => b.id - a.id),
  };
}

interface BatchOp {
  type: 'set' | 'delete';
  col: string;
  id: string;
  data?: Record<string, unknown>;
}

async function commitBatchOps(ops: BatchOp[]): Promise<void> {
  if (!ops.length) return;
  const CHUNK = 350;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const slice = ops.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const op of slice) {
      const ref = doc(db, op.col, cleanId(op.id));
      if (op.type === 'delete') {
        batch.delete(ref);
      } else {
        batch.set(ref, stripUndefined(op.data ?? {}));
      }
    }
    try {
      await batch.commit();
    } catch (err) {
      const first = slice[0];
      handleFirestoreError(err, OperationType.WRITE, `${first.col}/${first.id}`);
    }
  }
}

export async function pushFullStateToFirestore(
  state: AppState,
  actorName: string,
  includeSecretsAndAccounts: boolean
): Promise<void> {
  const ops: BatchOp[] = [];
  const houseKey = (state.accountPolicy?.houseKey || DEFAULT_HOUSE_KEY).trim();

  if (includeSecretsAndAccounts) {
    ops.push({
      type: 'set',
      col: 'workspace_secrets',
      id: 'house_key',
      data: {
        key: houseKey,
        updatedAt: new Date().toISOString(),
        updatedBy: actorName.slice(0, 120) || 'Coordinator',
      },
    });
  }

  ops.push({
    type: 'set',
    col: 'workspace_meta',
    id: 'config',
    data: {
      version: state.version,
      nextId: state.nextId,
      maxAccounts: state.accountPolicy?.maxAccounts ?? 100,
      allowHouseKeyStaffSignup: (state.accountPolicy?.staffSignupMode ?? 'house_key') !== 'coordinator_only',
      accountPolicy: {
        staffSignupMode: state.accountPolicy?.staffSignupMode ?? 'house_key',
        maxAccounts: state.accountPolicy?.maxAccounts ?? 100,
        staffDomain: state.accountPolicy?.staffDomain ?? '',
      },
      seededFromBackupAt: state.seededFromBackupAt || new Date().toISOString(),
      bedCounts: state.bedCounts,
      sheetSync: state.sheetSync ?? null,
    },
  });

  if (includeSecretsAndAccounts) {
    for (const a of state.accounts) {
      const safeAcc = { ...a, password: '' };
      ops.push({ type: 'set', col: 'accounts', id: String(a.id), data: safeAcc });
      const emailKey = a.email.trim().toLowerCase();
      if (emailKey) {
        ops.push({
          type: 'set',
          col: 'account_invites',
          id: emailKey,
          data: {
            accountId: a.id,
            email: emailKey,
            role: a.role,
            houseNumber: a.houseNumber ?? null,
            ownHouse: a.ownHouse ?? null,
            residentId: a.residentId ?? null,
            status: a.status,
          },
        });
      }
    }
  }

  for (const r of state.residents) {
    ops.push({ type: 'set', col: 'residents', id: String(r.id), data: r as unknown as Record<string, unknown> });
    const code = r.claimCode.trim().toUpperCase();
    if (code) {
      ops.push({
        type: 'set',
        col: 'resident_codes',
        id: code,
        data: {
          code,
          residentId: r.id,
          houseNumber: r.houseNumber,
          active: r.status === 'active',
        },
      });
    }
  }

  const mapList = <T extends { id: string | number }>(colName: string, items: T[]) => {
    for (const item of items) {
      ops.push({ type: 'set', col: colName, id: String(item.id), data: item as unknown as Record<string, unknown> });
    }
  };

  mapList('former_residents', state.formerResidents);
  mapList('invoices', state.invoices);
  mapList('back_rent_invoices', state.backRentInvoices);
  for (const m of state.ledgerMonths) {
    ops.push({ type: 'set', col: 'ledger_months', id: m.month, data: m as unknown as Record<string, unknown> });
  }
  mapList('waitlist', state.waitlist);
  mapList('meeting_lists', state.meetingLists);
  mapList('contracts', state.contracts);
  mapList('house_minutes', state.minutes);
  mapList('welcome_letters', state.letters);
  mapList('saved_guests', state.savedGuests);
  mapList('visitors', state.visitors);
  mapList('scholarship_sources', state.scholarshipSources);
  mapList('scholarship_applications', state.scholarshipApps);
  mapList('notices', state.notices);
  mapList('audit_log', state.auditLog);

  await commitBatchOps(ops);
}

export async function diffAndSyncStateToFirestore(
  prev: AppState,
  next: AppState,
  role: AccountRole,
  actorName: string
): Promise<void> {
  const ops: BatchOp[] = [];
  const isCoord = role === 'Housing coordinator';
  const isStaff = isCoord || role === 'House manager';

  if (
    prev.accountPolicy?.houseKey !== next.accountPolicy?.houseKey &&
    isCoord &&
    next.accountPolicy?.houseKey
  ) {
    ops.push({
      type: 'set',
      col: 'workspace_secrets',
      id: 'house_key',
      data: {
        key: next.accountPolicy.houseKey.trim(),
        updatedAt: new Date().toISOString(),
        updatedBy: actorName.slice(0, 120) || 'Coordinator',
      },
    });
  }

  if (
    isStaff &&
    (prev.nextId !== next.nextId ||
      prev.bedCounts !== next.bedCounts ||
      prev.sheetSync !== next.sheetSync ||
      prev.accountPolicy?.staffSignupMode !== next.accountPolicy?.staffSignupMode ||
      prev.accountPolicy?.maxAccounts !== next.accountPolicy?.maxAccounts ||
      prev.seededFromBackupAt !== next.seededFromBackupAt)
  ) {
    ops.push({
      type: 'set',
      col: 'workspace_meta',
      id: 'config',
      data: {
        version: next.version,
        nextId: next.nextId,
        maxAccounts: next.accountPolicy?.maxAccounts ?? 100,
        allowHouseKeyStaffSignup: (next.accountPolicy?.staffSignupMode ?? 'house_key') !== 'coordinator_only',
        accountPolicy: {
          staffSignupMode: next.accountPolicy?.staffSignupMode ?? 'house_key',
          maxAccounts: next.accountPolicy?.maxAccounts ?? 100,
          staffDomain: next.accountPolicy?.staffDomain ?? '',
        },
        seededFromBackupAt: next.seededFromBackupAt ?? null,
        bedCounts: next.bedCounts,
        sheetSync: next.sheetSync ?? null,
      },
    });
  }

  const diffCollection = <T extends { id: number }>(
    colName: string,
    before: T[],
    after: T[],
    allowWrite: boolean,
    transform?: (item: T) => Record<string, unknown>
  ) => {
    if (!allowWrite || before === after) return;
    const prevMap = new Map(before.map((item) => [item.id, item]));
    const nextMap = new Map(after.map((item) => [item.id, item]));

    for (const item of after) {
      const old = prevMap.get(item.id);
      if (!old || JSON.stringify(old) !== JSON.stringify(item)) {
        ops.push({
          type: 'set',
          col: colName,
          id: String(item.id),
          data: transform ? transform(item) : (item as unknown as Record<string, unknown>),
        });
      }
    }
    if (isCoord) {
      for (const old of before) {
        if (!nextMap.has(old.id)) {
          ops.push({ type: 'delete', col: colName, id: String(old.id) });
        }
      }
    }
  };

  if (isCoord && prev.accounts !== next.accounts) {
    diffCollection('accounts', prev.accounts, next.accounts, true, (a) => ({ ...a, password: '' }));
    const prevAccMap = new Map(prev.accounts.map((a) => [a.id, a]));
    for (const a of next.accounts) {
      const old = prevAccMap.get(a.id);
      if (!old || JSON.stringify(old) !== JSON.stringify(a)) {
        const emailKey = a.email.trim().toLowerCase();
        if (emailKey) {
          ops.push({
            type: 'set',
            col: 'account_invites',
            id: emailKey,
            data: {
              accountId: a.id,
              email: emailKey,
              role: a.role,
              houseNumber: a.houseNumber ?? null,
              ownHouse: a.ownHouse ?? null,
              residentId: a.residentId ?? null,
              status: a.status,
            },
          });
        }
      }
    }
  }

  if (isStaff && prev.residents !== next.residents) {
    diffCollection('residents', prev.residents, next.residents, true);
    const prevResMap = new Map(prev.residents.map((r) => [r.id, r]));
    for (const r of next.residents) {
      const old = prevResMap.get(r.id);
      const code = r.claimCode.trim().toUpperCase();
      if (code && (!old || old.claimCode !== r.claimCode || old.status !== r.status || old.houseNumber !== r.houseNumber)) {
        ops.push({
          type: 'set',
          col: 'resident_codes',
          id: code,
          data: {
            code,
            residentId: r.id,
            houseNumber: r.houseNumber,
            active: r.status === 'active',
          },
        });
      }
    }
  }

  diffCollection('former_residents', prev.formerResidents, next.formerResidents, isStaff);
  diffCollection('invoices', prev.invoices, next.invoices, true);
  diffCollection('back_rent_invoices', prev.backRentInvoices, next.backRentInvoices, isStaff);

  if (isStaff && prev.ledgerMonths !== next.ledgerMonths) {
    const prevMonthMap = new Map(prev.ledgerMonths.map((m) => [m.month, m]));
    for (const m of next.ledgerMonths) {
      const old = prevMonthMap.get(m.month);
      if (!old || JSON.stringify(old) !== JSON.stringify(m)) {
        ops.push({
          type: 'set',
          col: 'ledger_months',
          id: m.month,
          data: m as unknown as Record<string, unknown>,
        });
      }
    }
  }

  diffCollection('waitlist', prev.waitlist, next.waitlist, isStaff);
  diffCollection('meeting_lists', prev.meetingLists, next.meetingLists, true);
  diffCollection('contracts', prev.contracts, next.contracts, true);
  diffCollection('house_minutes', prev.minutes, next.minutes, true);
  diffCollection('welcome_letters', prev.letters, next.letters, true);
  diffCollection('saved_guests', prev.savedGuests, next.savedGuests, true);
  diffCollection('visitors', prev.visitors, next.visitors, true);
  diffCollection('scholarship_sources', prev.scholarshipSources, next.scholarshipSources, isStaff);
  diffCollection('scholarship_applications', prev.scholarshipApps, next.scholarshipApps, isStaff);
  diffCollection('notices', prev.notices, next.notices, isStaff);

  if (isStaff && prev.auditLog !== next.auditLog) {
    const prevAuditIds = new Set(prev.auditLog.map((a) => a.id));
    for (const entry of next.auditLog) {
      if (!prevAuditIds.has(entry.id)) {
        ops.push({
          type: 'set',
          col: 'audit_log',
          id: String(entry.id),
          data: entry as unknown as Record<string, unknown>,
        });
      }
    }
  }

  await commitBatchOps(ops);
}
