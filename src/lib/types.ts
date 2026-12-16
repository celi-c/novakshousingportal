export type StaffTitle = 'Housing coordinator' | 'House manager';
export type AccountRole = 'Housing coordinator' | 'House manager' | 'Resident';
export type AccountStatus = 'active' | 'disabled';
export type Pronoun = 'she' | 'he' | 'they';

export interface HouseInfo {
  id: number;
  street: string;
  city: string;
  intake: boolean;
  managerId: string;
}

export interface StaffDirectoryEntry {
  id: string;
  name: string;
  phone: string;
  email?: string;
  note?: string;
}

export interface Account {
  id: number;
  name: string;
  email: string;
  password: string;
  role: AccountRole;
  staffTitle?: StaffTitle;
  houseNumber: number | null;
  ownHouse: number | null; // For coordinators who also manage a house
  residentId: number | null;
  status: AccountStatus;
  createdAt: string;
  lastSignInAt: string | null;
  resetRequestedAt?: string | null;
  resetToken?: string | null;
}

export type Access =
  | {
      kind: 'admin';
      accountId: number;
      profile: {
        staffTitle: StaffTitle;
        houseNumber: number | null;
        ownHouse: number | null;
        mustChangePassword: boolean;
      };
    }
  | {
      kind: 'client';
      accountId: number;
      residentId: number;
      residentName: string;
      houseNumber: number;
      profile: {
        mustChangePassword: boolean;
      };
    };

export interface Resident {
  id: number;
  clientNumber: number;
  displayName: string;
  pronoun: Pronoun;
  houseNumber: number;
  weeklyRentCents: number;
  moveInDate: string;
  status: 'active' | 'moved_out';
  claimCode: string;
  notes: string;
  createdAt: string;
}

export type InvoiceStatus =
  | 'open'
  | 'signed'
  | 'partial'
  | 'overdue'
  | 'paid'
  | 'carried'
  | 'void';

export type DiscountKind =
  | 'php_cash'
  | 'redemption_clean'
  | 'aa_quarter'
  | 'aa_final_week'
  | 'other';

export interface InvoiceDiscount {
  week: number;
  kind: DiscountKind;
  cents: number;
  note?: string;
}

export interface InvoicePayment {
  id: number;
  invoiceId: number;
  amountCents: number;
  method: string;
  paidDate?: string;
  note: string;
  recordedBy: string;
  proofDataUrl?: string | null;
  proofName?: string | null;
  createdAt: string;
}

export interface Invoice {
  id: number;
  number: string;
  residentId: number;
  residentName: string;
  houseNumber: number;
  weekStarts: string[]; // YYYY-MM-DD (Mondays)
  periodLabel: string;
  dueDate: string; // YYYY-MM-DD (Friday)
  rateCents: number;
  discounts: InvoiceDiscount[];
  pastDueCents: number;
  amountCents: number; // total including pastDue minus discounts
  paidCents: number;
  status: InvoiceStatus;
  signedName?: string | null;
  signedAt?: string | null;
  signatureData?: string | null;
  unableNote?: string | null;
  notes: string;
  recordsOnly?: boolean;
  payments: InvoicePayment[];
  createdAt: string;
  createdBy: string;
}

export interface BackRentInvoice {
  id: number;
  number: string;
  formerEntryId: number;
  residentName: string;
  houseNumber: number;
  amountCents: number;
  paidCents: number;
  dueDate: string;
  note: string;
  payments: {
    id: number;
    amountCents: number;
    method: string;
    paidDate?: string;
    note: string;
    createdAt: string;
  }[];
  createdAt: string;
}

export interface LedgerRow {
  id: number;
  house: number;
  slot: number; // bed line order
  label: string; // resident name, "Open", or crossed out
  residentId: number | null;
  crossedOut: boolean;
  priorBalanceCents: number;
  weeklyRateCents: number;
  cells: Record<string, string>; // key = Friday YYYY-MM-DD
  typedBalanceCents: number | null;
  looksRight: boolean;
  note: string;
}

export interface LedgerMonth {
  month: string; // YYYY-MM
  fridays: string[]; // YYYY-MM-DD
  rows: LedgerRow[];
}

export interface FormerResident {
  id: number;
  residentId: number | null;
  clientNumber?: number | null;
  name: string;
  houseNumber: number;
  moveInDate: string;
  moveOutDate: string;
  owedAtMoveOutCents: number | null;
  paidSinceCents: number;
  stillOwesCents: number | null;
  ban: 'no' | 'yes';
  banReason: string;
  needsReview: boolean;
  removed: boolean;
  notes: string;
  payments: {
    id: number;
    amountCents: number;
    method: string;
    paidDate?: string;
    note: string;
    createdAt: string;
  }[];
  createdAt: string;
}

export type WaitlistStatus = 'waiting' | 'offered' | 'moved_in' | 'closed';

export interface WaitlistPerson {
  id: number;
  name: string;
  phone: string;
  preferredHouse: number | null;
  source: string;
  addedOn: string;
  notes: string;
  status: WaitlistStatus;
  order: number;
}

export type MeetingProgram =
  | 'AA'
  | 'NA'
  | 'CA'
  | 'Celebrate Recovery'
  | 'Church'
  | 'Other';

export interface MeetingEntry {
  id: number;
  date: string;
  program: MeetingProgram;
  meetingName: string;
  location: string;
  chairInitials: string;
  notes: string;
}

export interface MeetingList {
  id: number;
  residentId: number;
  residentName: string;
  houseNumber: number;
  title: string;
  weekStart: string;
  requiredCount: number;
  status: 'open' | 'submitted';
  entries: MeetingEntry[];
  createdAt: string;
}

export interface BehavioralContract {
  id: number;
  number: string;
  residentId: number;
  residentName: string;
  houseNumber: number;
  meetingRequired: boolean;
  meetingCount: number;
  blackoutNoOvernights: boolean;
  blackoutEssentialOnly: boolean;
  blackoutWithHousemate: boolean;
  medsLocked: boolean;
  customTerms: string[];
  expiresOn: string;
  status: 'open' | 'signed' | 'void';
  signedName?: string | null;
  signedAt?: string | null;
  signatureData?: string | null;
  createdAt: string;
}

export interface MinutesLine {
  residentId: number;
  residentName: string;
  sponsor: string;
  meetingCount: string;
  stepwork: string;
  chores: string;
  talkAbout: string;
  submittedAt: string | null;
}

export interface HouseMinutes {
  id: number;
  houseNumber: number;
  weekStart: string;
  notes: string;
  lines: MinutesLine[];
  updatedAt: string;
}

export type LetterContactRole =
  | 'manager'
  | 'housing'
  | 'clinical'
  | 'outreach'
  | 'therapist'
  | 'case';

export interface WelcomeLetter {
  id: number;
  number: string;
  residentId: number;
  houseNumber: number;
  intake: boolean;
  clientName: string;
  weeklyRentCents: number;
  moveInDate: string;
  contacts: Record<LetterContactRole, string>;
  status: 'open' | 'signed' | 'void';
  signedName?: string | null;
  signedAt?: string | null;
  signatureData?: string | null;
  createdAt: string;
}

export type VisitStatus = 'pending' | 'approved' | 'denied' | 'done' | 'discharged';
export type RecoveryStatus = 'in_recovery' | 'sober' | 'neither';

export interface SavedGuest {
  id: number;
  residentId: number;
  guestName: string;
  gender: 'female' | 'male';
  recovery: RecoveryStatus;
  livesIn: string;
  emergencyContact: string;
}

export interface VisitorRequest {
  id: number;
  residentId: number;
  residentName: string;
  houseNumber: number;
  guestName: string;
  gender: 'female' | 'male';
  recovery: RecoveryStatus;
  visitDate: string;
  arriveTime: string;
  leaveTime: string;
  stayLength: string;
  livesIn: string;
  emergencyContact: string;
  basement: boolean;
  commonArea: boolean;
  upstairs: boolean;
  toldGroup: boolean;
  overnight: boolean;
  note: string;
  textedGroup: boolean;
  status: VisitStatus;
  staffNote: string;
  createdAt: string;
}

export type ScholarshipStatus = 'planning' | 'applied' | 'approved' | 'denied' | 'paid';

export interface ScholarshipSource {
  id: number;
  name: string;
  website: string;
  phone: string;
  email: string;
  covers: string;
  notes: string;
  retired: boolean;
}

export interface ScholarshipApplication {
  id: number;
  residentId: number;
  residentName: string;
  houseNumber: number;
  sourceId: number;
  status: ScholarshipStatus;
  appliedOn: string;
  followUpOn: string;
  decidedOn: string;
  amountCents: number | null;
  coversText: string;
  coversFrom: string;
  coversTo: string;
  denialReason: string;
  notes: string;
  createdBy: string;
  createdAt: string;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface Notice {
  id: number;
  title: string;
  body: string;
  href: string;
  houseNumber: number | null; // null = coordinator-wide
  createdAt: string;
  dismissed: boolean;
}

export interface AuditEntry {
  id: number;
  action: string;
  subject: string;
  detail: string;
  actorName: string;
  createdAt: string;
}

export interface SheetSyncConfig {
  driveId: string; // '' for My Drive or Shared Drive ID
  driveName: string;
  spreadsheetId: string;
  spreadsheetName: string;
  ledgerTab: string;
  appPaymentsTab: string;
  lastSyncedAt: string | null;
  syncedPaymentKeys: string[];
}

export type StaffSignupMode = 'house_key' | 'open_up_to_limit' | 'coordinator_only';

export interface AccountPolicy {
  houseKey: string;
  staffSignupMode: StaffSignupMode;
  maxAccounts: number;
  staffDomain?: string;
}

export interface AppState {
  version: number;
  nextId: number;
  accounts: Account[];
  currentAccountId: number | null;
  accountPolicy?: AccountPolicy;
  seededFromBackupAt?: string | null;
  bedCounts: Record<number, number>; // house -> total beds
  residents: Resident[];
  formerResidents: FormerResident[];
  invoices: Invoice[];
  backRentInvoices: BackRentInvoice[];
  ledgerMonths: LedgerMonth[];
  waitlist: WaitlistPerson[];
  meetingLists: MeetingList[];
  contracts: BehavioralContract[];
  minutes: HouseMinutes[];
  letters: WelcomeLetter[];
  savedGuests: SavedGuest[];
  visitors: VisitorRequest[];
  scholarshipSources: ScholarshipSource[];
  scholarshipApps: ScholarshipApplication[];
  notices: Notice[];
  auditLog: AuditEntry[];
  sheetSync?: SheetSyncConfig;
}


