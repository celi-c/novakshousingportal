import type {
  DiscountKind,
  HouseInfo,
  InvoiceStatus,
  LetterContactRole,
  MeetingProgram,
  RecoveryStatus,
  ScholarshipStatus,
  StaffDirectoryEntry,
  VisitStatus,
} from './types';

export const ORG = {
  appName: 'Novak House Manager',
  legal: 'Novaks House LLC',
  street: '200 N Broom St.',
  city: 'Wilmington, DE 19805',
  letterPhone: '(302) 433-6256',
  phoneHref: 'tel:+13024336256',
  mailStreet: '110 Windward Rd',
  mailCity: 'Greenville, DE 19807',
  squarePayUrl: 'https://square.link/u/OxrBjzCh',
  weeklyRentCents: 19000,
  scholarshipUrl: 'https://www.attackaddiction.org/housing#housing-scholarship',
  oneStepUrl: 'https://app.getonestepsoftware.com/form_submissions/new?form_token=Eamy-V0',
} as const;

export const LOGIN_LEDE =
  'Recovery housing in Wilmington, Delaware. Sign in to see your house.';

export const LOGO_WHITE = '/novaks-house-logo-white-transparent.png';
export const LOGO_HOUSE_4 = '/novaks-house-4-star-transparent.png';
export const LOGO_PRINT = '/novaks-logo-CV8Ydwc3.png';
export const LOGO_REDEMPTION = '/redemption-logo-s9DkwCbB.jpg';

export const HOUSES: HouseInfo[] = [
  { id: 1, street: '1211 W 8th Street', city: 'Wilmington, DE 19806', intake: true, managerId: 'mgr1' },
  { id: 2, street: '1212 W 8th Street', city: 'Wilmington, DE 19806', intake: true, managerId: '' },
  { id: 3, street: '1300 W 7th Street', city: 'Wilmington, DE 19806', intake: false, managerId: '' },
  { id: 4, street: '200 N Broom Street', city: 'Wilmington, DE 19805', intake: true, managerId: 'mgr4' },
  { id: 5, street: '2020 N Washington Street', city: 'Wilmington, DE 19802', intake: false, managerId: '' },
  { id: 6, street: '231 N Broom Street', city: 'Wilmington, DE 19805', intake: false, managerId: '' },
  { id: 7, street: '4010 N Ship', city: 'Wilmington, DE', intake: false, managerId: '' },
];

export function getHouse(id: number): HouseInfo {
  return HOUSES.find((h) => h.id === id) ?? HOUSES[3];
}

export const STAFF_DIRECTORY: StaffDirectoryEntry[] = [
  { id: 'mgr4', name: 'Hannah Cole', phone: '(302) 433-6256', email: 'coordinator@novaks-demo.org', note: 'Housing Coordinator · House 4' },
  { id: 'mgr1', name: 'Devon Brooks', phone: '(302) 555-0142', email: 'house1@novaks-demo.org', note: 'House 1 Manager' },
  { id: 'housing', name: 'Devon Brooks', phone: '(302) 555-0142', note: 'Housing Intake' },
  { id: 'clinical', name: 'Rachel Alvarez', phone: '(302) 555-0164', note: 'Redemption Clinical' },
  { id: 'outreach', name: 'Chris Mercer', phone: '(302) 555-0178', note: 'Outreach' },
  { id: 'therapist', name: 'Lauren Grant', phone: '(302) 555-0183', note: 'Primary Therapist' },
  { id: 'case', name: 'Andre Wallace', phone: '(302) 555-0191', note: 'Case Management' },
];

export const LETTER_CONTACT_ROLES: { id: LetterContactRole; label: string }[] = [
  { id: 'manager', label: 'House Manager' },
  { id: 'housing', label: 'Housing Intake Coordinator' },
  { id: 'clinical', label: 'Clinical Intake Coordinator' },
  { id: 'outreach', label: 'Outreach' },
  { id: 'therapist', label: 'Therapist' },
  { id: 'case', label: 'Case Manager' },
];

export function defaultLetterContacts(houseId: number, intake: boolean): Record<LetterContactRole, string> {
  return {
    manager: getHouse(houseId).managerId,
    housing: 'housing',
    clinical: intake ? 'clinical' : '',
    outreach: intake ? 'outreach' : '',
    therapist: intake ? 'therapist' : '',
    case: intake ? 'case' : '',
  };
}

export const PROGRAMS: MeetingProgram[] = [
  'AA',
  'NA',
  'CA',
  'Celebrate Recovery',
  'Church',
  'Other',
];

export const STANDARD_DISCOUNTS: { kind: Exclude<DiscountKind, 'other'>; label: string; cents: number }[] = [
  { kind: 'php_cash', label: 'PHP cash discount', cents: 10000 },
  { kind: 'redemption_clean', label: 'Redemption clean discount', cents: 4000 },
  { kind: 'aa_quarter', label: 'AA/4 discount', cents: 7750 },
  { kind: 'aa_final_week', label: 'AA final week discount', cents: 7000 },
];

export function discountLabel(kind: DiscountKind, note?: string): string {
  const found = STANDARD_DISCOUNTS.find((d) => d.kind === kind);
  if (found) return found.label;
  return note ? `Other approved amount (${note})` : 'Other approved amount';
}

export const INVOICE_FILTERS: ('current' | InvoiceStatus)[] = [
  'current',
  'open',
  'signed',
  'partial',
  'overdue',
  'paid',
  'carried',
  'void',
];

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  open: 'Needs signature',
  signed: 'Signed',
  paid: 'Paid',
  partial: 'Partially paid',
  overdue: 'Overdue',
  carried: 'Carried forward',
  void: 'Void',
};

export const PAYMENT_METHODS = [
  'Square',
  'Cash',
  'Check',
  'Money order',
  'Zelle',
  'Cash App',
  'Scholarship',
  'Attack Addiction',
  'Other',
];

export const GUEST_RULES: string[] = [
  'Give the guest’s name, whether they are male or female, and if they are in recovery, sober, or not in recovery.',
  'Text the group chat before they come. Say someone is visiting, whether they are male or female, and about how long they will stay.',
  'Write where the guest lives, and who to call in an emergency.',
  'Guests are allowed in the basement.',
  'Guests are allowed in the common area.',
  'Guests are not allowed upstairs unless the group has been told first.',
  'Guests must be respectful.',
  'If a resident has a problem with a guest, or a guest has a problem with a resident, the guest leaves the house immediately.',
  'No alcohol, drugs, or paraphernalia. A guest who is not sober does not come in.',
  'The guest stays with the resident who invited them and does not go into anyone else’s room.',
  'The visit ends when that resident leaves. An overnight stay is only allowed if the coordinator says yes.',
  'The resident who invited the guest is responsible for them the whole time they are in the house.',
  'Staff can ask a guest to leave at any time. The guest does not bring anyone who was not on this request.',
];

export const RECOVERY_OPTIONS: { id: RecoveryStatus; label: string }[] = [
  { id: 'in_recovery', label: 'In recovery' },
  { id: 'sober', label: 'Sober' },
  { id: 'neither', label: 'Not in recovery' },
];

export const VISIT_STATUS_LABEL: Record<VisitStatus, string> = {
  pending: 'Waiting',
  approved: 'Allowed',
  denied: 'Not approved',
  done: 'Visit over',
  discharged: 'Asked to leave',
};

export const SCHOLARSHIP_STATUSES: ScholarshipStatus[] = [
  'planning',
  'applied',
  'approved',
  'denied',
  'paid',
];

export const SCHOLARSHIP_STATUS_LABEL: Record<ScholarshipStatus, string> = {
  planning: 'Planning to apply',
  applied: 'Applied',
  approved: 'Approved',
  denied: 'Denied',
  paid: 'Paid',
};

export function buildWelcomeLetterCopy(params: {
  clientName: string;
  houseNumber: number;
  intake: boolean;
  rent: string;
  moved: string;
}) {
  const name = params.clientName.trim() || 'This client';
  return {
    opening: `${name} is a current client of Novak’s Recovery Housing. ${
      params.moved
        ? `${name} moved in on ${params.moved} and is currently residing in Novak’s House ${params.houseNumber}.`
        : `${name} is currently residing in Novak’s House ${params.houseNumber}.`
    } The weekly rent is ${params.rent} per week due every Friday. Limited financial aid is available for those who qualify. This house is FSARR certified and accepts `,
    care: params.intake
      ? 'This client must complete the full continuum of care at Redemption Addiction Treatment Center, attend regular recovery meetings, and actively work on finding a sponsor, working the 12 steps, and find gainful employment if able to work in order to maintain residence at Novak’s House.'
      : 'This client must attend regular recovery meetings, and actively work on finding a sponsor, working the 12 steps, and find gainful employment if able to work in order to maintain residence at Novak’s House.',
    screens:
      'Clients are subject to random drug screens which are documented, room and house audits, must do weekly chores, follow curfew, and must use sign in/out logs.',
    blackout:
      'All new clients are on a temporary blackout for 30 days or at the discretion of the house manager. Blackout level is determined by the house manager.',
    rulesLead: 'Any violation of the House Rules agreed to in ',
    rulesEnd: ' is grounds for discharge at the house manager’s discretion.',
  };
}

export function buildContractTerms(c: {
  meetingRequired: boolean;
  meetingCount: number;
  blackoutNoOvernights: boolean;
  blackoutEssentialOnly: boolean;
  blackoutWithHousemate: boolean;
  medsLocked: boolean;
  customTerms: string[];
}): { heading: string; body: string }[] {
  const list: { heading: string; body: string }[] = [];
  if (c.meetingRequired) {
    const n = Math.max(1, c.meetingCount);
    list.push({
      heading: 'Meetings',
      body: `I will attend ${n} 12-step meeting${n === 1 ? '' : 's'} each week and keep my attendance list filled out.`,
    });
  }
  if (c.blackoutNoOvernights) {
    list.push({
      heading: 'Blackout, level 1',
      body: 'No overnights away from the house.',
    });
  }
  if (c.blackoutEssentialOnly) {
    list.push({
      heading: 'Blackout, level 2',
      body: 'I leave the house only for meetings, work, and treatment.',
    });
  }
  if (c.blackoutWithHousemate) {
    list.push({
      heading: 'Blackout, level 3',
      body: 'I leave the house only with a house mate.',
    });
  }
  if (c.medsLocked) {
    list.push({
      heading: 'Medications',
      body: 'I will keep my medications locked. They are subject to counting.',
    });
  }
  for (const term of c.customTerms) {
    if (term.trim()) {
      list.push({ heading: 'Also agreed', body: term.trim() });
    }
  }
  return list;
}
