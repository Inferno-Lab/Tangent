import { z } from 'zod';
import { COUNTRIES, isCurrency, isLocale, isZone } from './locale.js';
import { fullPhone, phoneProblem } from './phones.js';
import { formatProblem } from './formats.js';
import { RESERVED_SLUGS, SLUG_RE } from './common.js';
import type { Limits, ModuleDates } from './config.js';
import { DEFAULT_SCHOOL_TYPE, TypeClass, type PackGiven } from './school-types.js';
import { SCHOOL_AUDIT_WORDS } from './audit-words.js';
import { isLanguage, localized, localizedLabels } from './i18n.js';

export const CONSOLE_ROLES = ['super_admin', 'implementation', 'support', 'release_manager', 'finance', 'compliance', 'auditor'] as const;
export const ConsoleRole = z.enum(CONSOLE_ROLES);
/** What each console role is called and what it is for, kept with the roles so every page says the same. */
export const CONSOLE_ROLE_INFO: Record<(typeof CONSOLE_ROLES)[number], { label: string; help: string }> = localized({
  super_admin: { label: 'Super admin', help: 'Everything, including the team and the rules for risky changes' },
  implementation: { label: 'Implementation', help: 'Set schools up: configuration, roles, imports and requests' },
  support: { label: 'Support', help: 'Look inside schools, read-only, in support sessions' },
  release_manager: { label: 'Release manager', help: 'Releases, database changes, app builds and flags' },
  finance: { label: 'Finance', help: 'Plans, prices, billing and invoices' },
  compliance: { label: 'Compliance', help: 'Agreements, breaches, erasure and data requests' },
  auditor: { label: 'Auditor', help: 'Read everything, change nothing' },
});
export type ConsoleRole = z.infer<typeof ConsoleRole>;

export const SchoolStatus = z.enum(['onboarding', 'live', 'suspended', 'moving', 'offboarding', 'archived']);
export type SchoolStatus = z.infer<typeof SchoolStatus>;

/** Where a cell runs. A cell has exactly one target; the blueprint steps are the same on every target. */
export const DeployTarget = z.enum(['local', 'free-test', 'aws-cell']);
/** What each place a school can run is called on every console page. */
export const DEPLOY_TARGET_LABELS: Record<z.infer<typeof DeployTarget>, string> = { local: 'This computer', 'free-test': 'Free test track', 'aws-cell': 'Cloud cell' };
export type DeployTarget = z.infer<typeof DeployTarget>;

export const Slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(SLUG_RE, 'Use 4 to 32 letters, numbers or dashes, starting with a letter')
  .refine((s) => !(RESERVED_SLUGS as readonly string[]).includes(s), 'That address is reserved');

export const STEP_KEYS = ['database', 'keys-storage', 'migrate-seed', 'domain', 'admin', 'build-profile', 'store-checklist'] as const;
export const StepKey = z.enum(STEP_KEYS);

/** What each setup step is called on screen. */
export const STEP_LABELS: Record<(typeof STEP_KEYS)[number], string> = localizedLabels({
  database: 'Database',
  'keys-storage': 'Keys and storage',
  'migrate-seed': 'Migrations and defaults',
  domain: 'Domain',
  admin: 'First admin',
  'build-profile': 'App build profile',
  'store-checklist': 'Store checklist',
});
export type StepKey = z.infer<typeof StepKey>;

export const BlueprintStep = z.object({
  key: StepKey,
  label: z.string().min(2).max(80),
  optional: z.boolean().default(false),
  enabled: z.boolean().default(true),
  params: z.record(z.string(), z.unknown()).default({}),
});
export type BlueprintStep = z.infer<typeof BlueprintStep>;

export const BlueprintInput = z.object({
  key: z.string().regex(/^[a-z][a-z0-9-]{2,40}$/),
  name: z.string().min(3).max(80),
  target: DeployTarget,
  plan: z.string().nullable().default(null),
  steps: z.array(BlueprintStep).min(1).max(20),
});
export type BlueprintInput = z.infer<typeof BlueprintInput>;

export interface BlueprintRow extends BlueprintInput {
  id: string;
  version: number;
  active: boolean;
  createdBy: string;
  createdAt: string;
}

/** The order the steps must keep. A blueprint may drop optional steps and change params, not reorder past this. */
export function stepOrderProblem(steps: { key: StepKey; enabled?: boolean }[]): string | null {
  let last = -1;
  for (const s of steps) {
    const at = STEP_KEYS.indexOf(s.key);
    if (at <= last) return `“${s.key}” is out of order. Steps must follow: ${STEP_KEYS.join(', ')}.`;
    last = at;
  }
  const keys = steps.map((s) => s.key);
  for (const required of ['database', 'migrate-seed', 'admin'] as StepKey[]) {
    const s = steps.find((x) => x.key === required);
    if (!s || !keys.includes(required)) return `The “${required}” step is required.`;
    if (s.enabled === false) return `The “${required}” step cannot be switched off.`;
  }
  return null;
}

export interface PlanRow {
  key: string;
  name: string;
  perStudentYear: number;
  modules: string[];
  /** Features this plan leaves out (false), like fees.onlinePayment on a starter plan. Applied when a school takes the plan. */
  features?: Record<string, boolean>;
  limits: Limits;
  /** Schools on this plan now. */
  schools?: number;
}

/** A plan as the console edits it: price per student a year, the modules it brings, features it leaves out, and its limits. */
export const PlanSave = z.object({
  key: z.string().trim().regex(/^[a-z][a-z0-9-]{1,23}$/, 'Use 2 to 24 lowercase letters, numbers or dashes, starting with a letter'),
  name: z.string().trim().min(2, 'Enter the plan’s name').max(40),
  perStudentYear: z.number().int().min(0, 'Enter a price, or 0 for free').max(1_000_000),
  modules: z.array(z.string()).min(1, 'Choose at least one module'),
  features: z.record(z.string(), z.boolean()).default({}),
  limits: z.object({
    students: z.number().int().min(1, 'At least 1').max(1_000_000),
    staff: z.number().int().min(0).max(100_000).optional(),
    storageGb: z.number().int().min(1, 'At least 1').max(100_000),
    smsPerMonth: z.number().int().min(0).max(10_000_000),
  }),
});
export type PlanSave = z.infer<typeof PlanSave>;

/** The boards a school can follow: the one list the wizard and a school's details offer. */
/** The curricula a school can start from (packs.ts sets each one's grading); kept as the registry's `board`. */
// india-pack: the curricula the onboarding offers, India's among them (their grading is in packs.ts).
export const SCHOOL_BOARDS = ['CBSE', 'ICSE', 'State', 'British', 'Cambridge', 'IB', 'American', 'International', 'Other'] as const;

/** What Tangent keeps about a school beside its own settings: the contact for Tangent, tax number and board. */
/**
 * What a school is billed under (D13): its currency (empty: Tangent's price list's), how many of it one unit of the price
 * list is worth (fixed in the contract; needed for another currency), and the prices agreed with this school per student a year,
 * in that currency: the plan's (null: the price list's) and each added module's (left out: the price list's).
 */
export const SchoolContract = z.object({
  currency: z.string().trim().toUpperCase().refine((c) => c === '' || isCurrency(c), 'Write a currency code like USD').default(''),
  rate: z.number().positive().max(1_000_000).nullable().default(null),
  perStudentYear: z.number().min(0).max(10_000_000).nullable().default(null),
  modules: z.record(z.string(), z.number().min(0).max(10_000_000)).default({}),
  /** When the contract ends (renewals), and how many days before it either side must give notice. */
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day').nullable().default(null),
  noticeDays: z.number().int().min(0).max(365).default(60),
});
export type SchoolContract = z.infer<typeof SchoolContract>;
/** What a school pays, changed on its own (the school → Plan → Price). */
export const SchoolPrice = SchoolContract.pick({ currency: true, rate: true, perStudentYear: true, modules: true });
export type SchoolPrice = z.infer<typeof SchoolPrice>;

export const SchoolDetailsPatch = z.object({
  contact: z.object({ name: z.string().trim().min(2, 'Enter the contact’s name').max(80), phone: z.string().trim().min(8, 'Enter a phone number').max(24), email: z.string().trim().email('Enter a valid email') }),
  taxNumber: z.string().trim().max(20).default(''),
  board: z.enum(SCHOOL_BOARDS),
  /** Left out: as it was. Its prices are changed by SchoolPrice. */
  contract: SchoolContract.pick({ endsOn: true, noticeDays: true }).optional(),
  /** The region (a cell's region) the school's data must stay in; empty: anywhere. */
  residency: z.string().trim().max(40).default(''),
  /** The owner's group of schools, by name: schools of one group see each other in Branches. Empty: none. */
  group: z.string().trim().max(60).default(''),
  /** The name the school is opened by (/s/<name>) when it is not its slug. Empty: the slug; left out: as it was. */
  webAddress: z.string().trim().toLowerCase().refine((s) => !s || Slug.safeParse(s).success, 'Use 4 to 32 letters, numbers or dashes, starting with a letter').optional(),
});
export type SchoolDetailsPatch = z.infer<typeof SchoolDetailsPatch>;

export const WizardBasics = z.object({
  /** What kind of school it is (school-types.ts): fills in the steps after it. */
  schoolType: z.string().min(1, 'Choose what kind of school it is').max(24).default(DEFAULT_SCHOOL_TYPE),
  name: z.string().trim().min(3, 'Enter the school’s full name').max(80),
  shortName: z.string().trim().min(2, 'Enter a short name').max(20),
  slug: Slug,
  board: z.enum(SCHOOL_BOARDS).default('Other'),
  address: z.string().trim().max(240).default(''),
  city: z.string().trim().max(60).default(''),
  contactName: z.string().trim().min(2).max(80),
  contactPhone: z.string().trim().min(8).max(20),
  contactEmail: z.string().trim().email('Enter a valid email'),
  taxNumber: z.string().trim().max(20).default(''),
  // Any language Tangent has (the wizard offers every one).
  language: z.string().refine(isLanguage, 'Choose a language').default('en'),
  // Where the school is (locale.ts): its rules, its clock, its way of writing numbers and its currency.
  country: z.string().refine((c) => COUNTRIES.includes(c), 'Choose the school’s country'),
  timezone: z.string().refine(isZone, 'Choose a time zone'),
  locale: z.string().refine(isLocale, 'Choose how dates and numbers are written'),
  currency: z.string().trim().toUpperCase().refine(isCurrency, 'Write a currency code like USD'),
}).superRefine((b, ctx) => {
  // A phone is checked against the school's own country: its length and its calling code.
  const bad = b.contactPhone && phoneProblem(b.contactPhone, b.country);
  if (bad) ctx.addIssue({ code: 'custom', path: ['contactPhone'], message: bad });
  // So is the tax registration, where the country has a known shape for one.
  const tax = formatProblem('taxNumber', b.taxNumber, b.country);
  if (tax) ctx.addIssue({ code: 'custom', path: ['taxNumber'], message: tax });
});

export const WizardPlan = z.object({
  plan: z.string().min(1, 'Choose a plan'),
  modules: z.array(z.string()).min(1, 'Switch on at least one module'),
  /** Features switched on or off for this school, over the plan's. */
  features: z.record(z.string(), z.boolean()).default({}),
  locks: z.array(z.string()).default([]),
  students: z.number().int().min(1).max(20000).default(500),
  /** The price agreed with this school per student a year, in the price list's currency; null: the plan's. */
  perStudentYear: z.number().min(0).max(10_000_000).nullable().default(null),
});

/** The classes it opens with, each with how many sections (0: not opened). */
export const WizardClasses = z.object({ rows: z.array(TypeClass).max(30).default([]) });

/** A logo image as the console sends it: PNG or JPEG, base64, at most 2 MB once decoded. */
/** An image Tangent keeps for a school: its logo, or the head's signature for documents. */
export const SCHOOL_IMAGES = ['brand.logoFileId', 'documents.signatureFileId'] as const;
export type SchoolImage = (typeof SCHOOL_IMAGES)[number];
export const LogoUpload = z.object({ name: z.string().min(1).max(120), mime: z.enum(['image/png', 'image/jpeg']), data: z.string().min(10).max(3_000_000),
  setting: z.enum(SCHOOL_IMAGES).default('brand.logoFileId') });
export type LogoUpload = z.infer<typeof LogoUpload>;

export const WizardBranding = z.object({
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #6A4CF5'),
  logoText: z.string().trim().min(1).max(2),
  appName: z.string().trim().min(2).max(30),
  tagline: z.string().trim().max(120).default(''),
  /** Stored in the school's storage once set-up has made it. */
  logo: LogoUpload.nullable().default(null),
});

export const WizardPlacement = z.object({
  target: DeployTarget,
  cell: z.string().min(1),
  customDomain: z.string().trim().max(120).default(''),
});

export const WizardAdmin = z.object({
  name: z.string().trim().min(2, 'Enter the admin’s name').max(80),
  email: z.string().trim().email('Enter a valid email'),
  phone: z.string().trim().min(8, 'Enter a phone number').max(20),
  /** How they are written in the staff list; empty: the school type's. */
  designation: z.string().trim().max(40).default(''),
  department: z.string().trim().max(40).default(''),
  invite: z.enum(['sms', 'email', 'both']).default('both'),
  roles: z.array(z.string()).default(['principal']),
});

export const WizardData = z.object({ start: z.enum(['empty', 'import']).default('empty') });

export const WizardPayload = z.object({
  basics: WizardBasics,
  plan: WizardPlan,
  classes: WizardClasses.default({ rows: [] }),
  branding: WizardBranding,
  placement: WizardPlacement,
  admin: WizardAdmin,
  data: WizardData,
  /** What the starter packs set that this school starts without or with another value, chosen on the review page. */
  settings: z.record(z.string(), z.unknown()).default({}),
}).superRefine((p, ctx) => {
  const bad = p.admin.phone && phoneProblem(p.admin.phone, p.basics.country);
  if (bad) ctx.addIssue({ code: 'custom', path: ['admin', 'phone'], message: bad });
}).transform((p) => ({ ...p,
  // Both numbers in full, as their fields say: the first admin's is texted the invite.
  basics: { ...p.basics, contactPhone: fullPhone(p.basics.contactPhone, p.basics.country) },
  admin: { ...p.admin, phone: fullPhone(p.admin.phone, p.basics.country) },
}));
export type WizardPayload = z.infer<typeof WizardPayload>;

export const WIZARD_STEPS = ['basics', 'plan', 'classes', 'branding', 'placement', 'admin', 'data'] as const;
export type WizardStepKey = (typeof WIZARD_STEPS)[number];

/** A wizard draft as it is saved, part way through: its own name, the step reached and what is typed so far. */
export const WizardDraftSave = z.object({
  name: z.string().trim().max(120).optional(),
  step: z.number().int().min(0).max(WIZARD_STEPS.length).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
});
export type WizardDraftSave = z.infer<typeof WizardDraftSave>;

export interface WizardDraftRow {
  id: string;
  name: string;
  step: number;
  data: Partial<Record<WizardStepKey | 'settings', unknown>>;
  updatedBy: string;
  updatedAt: string;
}

export interface ReviewItem {
  label: string;
  detail: string;
}
export interface WizardReview {
  summary: ReviewItem[];
  willDo: { key: StepKey; label: string; detail: string; optional: boolean }[];
  capacity: { cell: string; schools: number; max: number; ok: boolean };
  needsApproval: boolean;
  problems: string[];
}

export type StepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';
export interface RunStepRow {
  key: StepKey;
  label: string;
  status: StepStatus;
  optional: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  log: { at: string; level: 'info' | 'warn' | 'error'; text: string }[];
  error: string | null;
}
export interface ProvisionRunRow {
  id: string;
  schoolId: string;
  schoolName: string;
  blueprintKey: string;
  blueprintVersion: number;
  target: DeployTarget;
  dryRun: boolean;
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  startedAt: string;
  finishedAt: string | null;
  steps: RunStepRow[];
}

export interface SchoolRow {
  id: string;
  slug: string;
  name: string;
  shortName: string;
  color: string;
  logoText: string;
  status: SchoolStatus;
  plan: string;
  cell: string;
  target: DeployTarget;
  region: string;
  /** The school's country (ISO 3166-1), copied from its settings. */
  country: string;
  /** The kind of school it was set up as (school-types.ts). */
  schoolType: string;
  versions: { api: string; admin: string; app: string };
  configVersion: number;
  students: number;
  health: 'ok' | 'degraded' | 'down' | 'unknown';
  healthMs: number | null;
  onboarding: { done: number; total: number };
  lastIncident: string | null;
  adminUrl: string;
  createdAt: string;
  /** When Tangent pressed Go live; null while the school is still moving in. */
  wentLiveAt: string | null;
}

export interface SchoolDetail extends SchoolRow {
  /** The name it is opened by when that is not its slug; empty: the slug. */
  webAddress: string;
  contact: { name: string; phone: string; email: string };
  taxNumber: string;
  board: string;
  contract: SchoolContract;
  residency: string;
  /** The owner's group and the other schools in it. */
  group: { name: string; schools: string[] };
  entitlement: {
    plan: string;
    /** As granted (with what they need), before dates are applied. */
    modules: string[];
    /** What the school has today: within dates. */
    active: string[];
    features: Record<string, boolean>;
    dates: Record<string, ModuleDates>;
    trialUntil: string | null;
    limits: Limits;
    locks: string[];
    version: number;
  };
  usage: { students: number; storageGb: number; sms: number; staff: number };
  checklist: { key: string; label: string; state: 'done' | 'waiting' | 'todo'; by: string | null; at: string | null }[];
  runs: ProvisionRunRow[];
  builds: BuildRow[];
}

export interface BuildRow {
  id: string;
  schoolId: string;
  platform: 'android' | 'ios';
  version: string;
  status: 'queued' | 'building' | 'done' | 'failed' | 'unavailable';
  url: string | null;
  note: string;
  createdAt: string;
}

export const ACTIONS = ['school.golive', 'school.suspend', 'school.resume', 'school.erase', 'entitlements.push', 'migration.run', 'domain.set', 'build.app', 'backup.take', 'backup.restore', 'school.move', 'config.apply', 'integration.live', 'integration.mode', 'pack.apply', 'retention.erase',
  'school.export', 'staff.authenticator', 'policy.change', 'team.grant'] as const;
/** What each action is called on every console page (approvals, rules for risky changes, history). */
export const ACTION_LABELS: Record<(typeof ACTIONS)[number], string> = localizedLabels({
  'school.golive': 'Take a school live', 'school.suspend': 'Pause a school', 'school.resume': 'Bring a school back', 'school.erase': 'Erase a school',
  'entitlements.push': 'Change a school’s plan and modules', 'migration.run': 'Run database changes', 'domain.set': 'Change a school’s address',
  'build.app': 'Build a school’s app', 'backup.take': 'Take a backup', 'backup.restore': 'Restore a backup', 'school.move': 'Move a school to another cell',
  'config.apply': 'Change a risky setting', 'pack.apply': 'Re-apply part of a starter pack', 'integration.live': 'Take a connection live', 'integration.mode': 'Switch the platform to live messages',
  'retention.erase': 'Erase leavers past retention', 'school.export': 'Download every record of a school', 'staff.authenticator': 'Reset a school staff member’s authenticator',
  'policy.change': 'Loosen the rules for risky changes', 'team.grant': 'Change who is a super admin',
});
export const ActionKey = z.enum(ACTIONS);
/**
 * Always a second person, whatever the rules say: re-applying a pack overwrites the school's choices, and loosening the rules or
 * changing who is a super admin is how one person would otherwise get past every other rule.
 */
export const ALWAYS_SECOND_PERSON: readonly ActionKey[] = ['pack.apply', 'policy.change', 'team.grant'];
/** Actions about no one school. */
export const FLEET_ACTIONS: readonly ActionKey[] = ['integration.live', 'integration.mode', 'policy.change', 'team.grant'];
/** Asked for only through their own pages (which check what is asked), never as a bare action. */
export const OWN_PAGE_ACTIONS: readonly ActionKey[] = ['school.export', 'staff.authenticator', 'policy.change', 'team.grant'];
/** Who may approve an action: the roles its rule names (Console settings), and only super admins for what is always a second person's. */
export function approverRoles(action: string, rule: { roles: ConsoleRole[] } | undefined): ConsoleRole[] {
  if ((ALWAYS_SECOND_PERSON as readonly string[]).includes(action)) return ['super_admin'];
  // An auditor reads everything and changes nothing, so never approves.
  return (rule?.roles.length ? rule.roles : (['super_admin'] as ConsoleRole[])).filter((r) => r !== 'auditor');
}

/** One part (a module's or a school-wide group's settings) of a starter pack, and what re-applying it would change. */
/** `own`: the school changed it since a pack gave it, so a re-apply leaves it alone unless it is asked to replace it. */
export interface PackPart { group: string; label: string; changes: { key: string; label: string; before: unknown; after: unknown; own: boolean }[] }
export const PackApply = z.object({
  country: z.string().regex(/^[A-Z]{2}$/),
  curriculum: z.string().max(40).default(''),
  /** The kind of school (school-types.ts); empty: as it is now. */
  type: z.string().max(24).default(''),
  groups: z.array(z.string().min(1).max(40)).min(1, 'Choose a part to re-apply').max(40),
  /** The settings the school changed itself that are to be replaced too; every other one it changed is left as it is. */
  replace: z.array(z.string().min(1).max(80)).max(400).default([]),
  note: z.string().trim().max(300).default(''),
});
export type PackApply = z.infer<typeof PackApply>;
export type ActionKey = z.infer<typeof ActionKey>;

export const ActionRequest = z.object({
  action: ActionKey,
  /** Every action is about one school, except taking an integration live, which may serve them all. */
  schoolId: z.string().optional(),
  params: z.record(z.string(), z.unknown()).default({}),
  dryRun: z.boolean().default(false),
  /** Danger actions need the school code typed exactly. */
  confirmCode: z.string().optional(),
});
export type ActionRequest = z.infer<typeof ActionRequest>;

export interface ActionRow {
  id: string;
  action: ActionKey;
  schoolId: string | null;
  schoolName: string | null;
  status: 'pending_approval' | 'running' | 'done' | 'failed' | 'rejected';
  requestedBy: string;
  approvedBy: string | null;
  dryRun: boolean;
  /** The result once it ran (or what was asked, before). */
  summary: string;
  /** What was asked for, in words. */
  asked: string;
  /** Settings it changes, from what they are now to what they become. */
  changes: { key: string; before: unknown; after: unknown }[];
  /** The requester's note, and why it was rejected. */
  note: string;
  decisionNote: string;
  createdAt: string;
  finishedAt: string | null;
}

export interface PolicyDoc {
  approvals: Record<string, { needed: boolean; roles: ConsoleRole[] }>;
  waves: { name: string; matches: 'internal' | 'pilot' | 'rest'; batch: number }[];
  halt: { errorRatePct: number; p95Ms: number };
  freeze: boolean;
  /** Why changes are frozen, shown on every console page while they are. */
  freezeReason: string;
  naming: { slugPattern: string; bundlePrefix: string };
  maintenanceWindow: string;
}

/** The rules as a person saves them (Console settings, Releases → Rollout rules, Mobile builds → Build settings). */
export const PolicyPut = z.object({
  approvals: z.record(z.string(), z.object({ needed: z.boolean(), roles: z.array(ConsoleRole).max(CONSOLE_ROLES.length) })),
  waves: z.array(z.object({ name: z.string().trim().min(1, 'Each wave needs a name').max(60), matches: z.enum(['internal', 'pilot', 'rest']), batch: z.number().int().min(1).max(100_000) })).min(1).max(12),
  halt: z.object({ errorRatePct: z.number().min(0).max(100), p95Ms: z.number().int().min(100).max(120_000) }),
  freeze: z.boolean(),
  freezeReason: z.string().max(200).default(''),
  naming: z.object({ slugPattern: z.string().min(1).max(200), bundlePrefix: z.string().trim().min(1, 'The app bundle prefix cannot be empty.').max(80) }),
  maintenanceWindow: z.string().max(80).default(''),
}) satisfies z.ZodType<PolicyDoc, unknown>;
/** Saving the rules: applied at once, or (a loosening) waiting for a second super admin. */
export type PolicySaved = PolicyDoc | { pending: true; actionId: string };

export interface ReleaseRow {
  id: string;
  version: string;
  notes: string;
  status: 'draft' | 'rolling' | 'paused' | 'halted' | 'done' | 'rolled_back';
  createdBy: string;
  createdAt: string;
  waves: {
    name: string;
    status: 'pending' | 'rolling' | 'done' | 'halted';
    schools: { id: string; name: string; state: 'pending' | 'rolling' | 'done' | 'failed' | 'rolled_back'; prev?: string }[];
  }[];
  haltReason: string | null;
}

export interface MigrationRow {
  tag: string;
  kind: 'expand' | 'backfill' | 'contract';
  schools: { id: string; name: string; state: 'pending' | 'applied' | 'failed'; ms: number | null; error: string | null }[];
}

export interface FleetSummary {
  schools: number;
  live: number;
  onboarding: number;
  healthy: number;
  degraded: number;
  /** Average requests per minute in each hour of the day, today and the day before. */
  requests24h: { hour: number; value: number; previous: number }[];
  p95Ms: number;
  cells: { key: string; target: DeployTarget; schools: number; max: number; region: string }[];
  incident: { id: string; title: string; body: string; state: 'open' | 'resolved'; startedAt: string; schoolId: string | null; schoolName: string | null } | null;
  /** When the last request numbers were read (null before the first). */
  readingAt: string | null;
  upcoming: { name: string; id: string }[];
  release: ReleaseRow | null;
}

export interface SandboxMessage {
  id: string;
  schoolSlug: string;
  channel: 'sms' | 'email' | 'whatsapp' | 'push';
  to: string;
  subject: string | null;
  body: string;
  /** An email as it would arrive, for the Test inbox to show. */
  html?: string;
  createdAt: string;
}

/** What a walk of the console's history found: whether it is whole, how long it is, its latest fingerprint, and the first line that is not. */
export interface AuditCheck { ok: boolean; entries: number; head: string | null; headAt: string | null; brokenAt: { id: string; at: string; why: 'changed' | 'missing-before' } | null }

/**
 * What a change to the team answered: done, or waiting for a second super admin (`pending`); an invitation says whether its email
 * went, and carries the link only on a test track or when the email could not go.
 */
export interface TeamAnswer { pending?: true; actionId?: string; sent?: boolean; link?: string }

export interface ConsoleUserRow {
  id: string;
  name: string;
  email: string;
  roles: ConsoleRole[];
  status: 'active' | 'invited' | 'disabled';
  lastSeenAt: string | null;
  /** Has set up an authenticator app for the second sign-in step. */
  authenticator: boolean;
}

export interface ConsoleSession {
  id: string;
  name: string;
  email: string;
  initials: string;
  roles: ConsoleRole[];
}

/** Turning a flag on or off, for every school or one. */
export const FlagSet = z.object({
  enabled: z.boolean(),
  schoolId: z.string().min(1).max(40).nullable().optional(),
  label: z.string().trim().max(80).optional(),
});
export type FlagSet = z.infer<typeof FlagSet>;

export interface FlagRow {
  key: string;
  label: string;
  scope: 'fleet' | 'school';
  schoolId: string | null;
  enabled: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface SupportSessionRow {
  id: string;
  schoolId: string;
  schoolName: string;
  reason: string;
  status: 'requested' | 'active' | 'ended' | 'expired';
  expiresAt: string | null;
  startedBy: string;
}

/** One school's row in the console's module grid. */
export interface EntitlementRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  plan: string;
  /** As granted, and what the school has today (within dates). */
  modules: string[];
  active: string[];
  features: Record<string, boolean>;
  dates: Record<string, ModuleDates>;
  trialUntil: string | null;
  limits: Limits;
  locks: string[];
}

export interface InvoiceRowC {
  id: string;
  schoolId: string;
  schoolName: string;
  period: string;
  amount: number;
  /** The currency it was made in (the school's contract's). */
  currency: string;
  /** How the amount was worked out: the plan, then each module added on top of it. */
  lines: { label: string; amount: number }[];
  /** Worked out: overdue is sent and not paid by the due date; part is partly paid; cancelled has a credit note. */
  status: 'draft' | 'sent' | 'part' | 'paid' | 'overdue' | 'cancelled';
  paid: number;
  left: number;
  payments: { id: string; amount: number; paidOn: string; reference: string; by: string }[];
  dispute: string | null;
  cancelNote: string | null;
  reminders: { stage: string; at: string }[];
  /** Fifteen days after the month ends. */
  dueOn: string;
  sentAt: string | null;
  sentTo: string | null;
  paidOn: string | null;
  paidRef: string | null;
}

export const InvoicePaid = z.object({ paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the day it was paid'), reference: z.string().trim().min(2, 'Enter the payment reference').max(80) });
export type InvoicePaid = z.infer<typeof InvoicePaid>;

/** What each console role may do. The console hides what a role cannot use and the API refuses it. */
export const CONSOLE_PERMISSIONS = [
  'schools.read', 'schools.write', 'schools.danger', 'blueprints.write', 'releases.write', 'builds.write', 'flags.write',
  'support.access', 'billing.read', 'billing.write', 'team.write', 'audit.read', 'policy.write', 'sandbox.read', 'compliance.write',
  // Set up a school: its configuration, roles, who is in which role, and the requests schools send.
  'schools.configure',
  // Third parties: connections, routes, templates and the delivery log.
  'integrations.read', 'integrations.write',
  // Languages: translate, correct and approve the words of every surface (machine drafts included).
  'languages.write',
  // The vault of passwords, keys and secret files: super admins only (no other role lists it below).
  'vault.use',
] as const;
export type ConsolePermission = (typeof CONSOLE_PERMISSIONS)[number];

export const CONSOLE_ROLE_PERMISSIONS: Record<ConsoleRole, readonly ConsolePermission[]> = {
  super_admin: CONSOLE_PERMISSIONS,
  implementation: ['schools.read', 'schools.configure', 'sandbox.read', 'audit.read', 'integrations.read', 'integrations.write', 'languages.write'],
  support: ['schools.read', 'support.access', 'sandbox.read', 'audit.read', 'integrations.read'],
  release_manager: ['schools.read', 'releases.write', 'builds.write', 'flags.write', 'sandbox.read'],
  finance: ['schools.read', 'billing.read', 'billing.write'],
  compliance: ['schools.read', 'audit.read', 'billing.read', 'compliance.write'],
  auditor: ['schools.read', 'audit.read', 'billing.read', 'sandbox.read', 'integrations.read'],
};

export function consolePermissions(roles: readonly ConsoleRole[]): ConsolePermission[] {
  return [...new Set(roles.flatMap((r) => CONSOLE_ROLE_PERMISSIONS[r]))];
}

export interface ConsoleTokens {
  accessToken: string;
  /** Present for non-browser clients. The console website keeps the refresh token in an httpOnly cookie. */
  refreshToken?: string;
  expiresInSeconds: number;
  user: ConsoleSession & { permissions: ConsolePermission[] };
}

export type ConsoleLoginResponse =
  | {
    step: 'otp';
    challenge: {
      challengeId: string;
      /** email: we sent a code; app: the code is in the person's authenticator app. */
      channel: 'email' | 'app';
      maskedTo: string;
      expiresInSeconds: number;
      /** First sign-in without an authenticator: add this key to the app, then type its code. */
      enroll?: { secret: string; uri: string };
    };
  }
  | { step: 'done'; tokens: ConsoleTokens };

export interface SupportToken {
  token: string;
  adminUrl: string;
  expiresAt: string;
}

// Cells

export const CellCreate = z.object({
  key: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9-]{1,22}[a-z0-9]$/, 'Use 3 to 24 letters, numbers or dashes, starting with a letter'),
  target: DeployTarget,
  region: z.string().trim().min(2, 'Name the region').max(40),
  maxSchools: z.number().int().min(1, 'At least 1').max(500),
  /** The School databases connection (Integrations) that makes its schools' databases; needed on aws-cell. */
  connectionId: z.string().nullable().default(null),
}).refine((c) => c.target !== 'aws-cell' || !!c.connectionId, { message: 'A cell on AWS needs its School databases connection.', path: ['connectionId'] });
export type CellCreate = z.infer<typeof CellCreate>;

export const CellPatch = z.object({
  region: z.string().trim().min(2).max(40).optional(),
  maxSchools: z.number().int().min(1).max(500).optional(),
  accepting: z.boolean().optional(),
  connectionId: z.string().nullable().optional(),
});
export type CellPatch = z.infer<typeof CellPatch>;

// Compliance desk

/** Who else handles a school's data: worked out from the Hub's live connections, not a list kept by hand. */
export interface SubprocessorRow { name: string; purpose: string; serves: string; region: string }

/** The notice a school gets about a breach: shown to the person sending it first, then sent as is. */
export const breachNotice = (school: string, title: string, note: string) =>
  `Tangent has recorded an incident that may affect ${school}: ${title}. ${note}\nYou can use this to meet your 72-hour notification duty.`;

export const ComplianceCreate = z.object({
  schoolId: z.string().min(1, 'Choose a school'),
  kind: z.enum(['dpa', 'breach']),
  title: z.string().trim().min(3, 'Say what this is').max(120),
  note: z.string().trim().max(600).default(''),
});
export type ComplianceCreate = z.infer<typeof ComplianceCreate>;

export const ComplianceUpdate = z.object({
  status: z.enum(['open', 'signed', 'notified', 'closed']),
  note: z.string().trim().max(600).default(''),
  /** Signing: the day, who signed for the school, and the signed file (PDF or image, base64, up to 5 MB). */
  signedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  signedBy: z.string().trim().min(2).max(80).optional(),
  file: z.object({ name: z.string().min(1).max(120), data: z.string().min(10).max(7_000_000) }).optional(),
});
export type ComplianceUpdate = z.infer<typeof ComplianceUpdate>;

export interface ComplianceRow {
  id: string;
  schoolId: string;
  schoolName: string;
  kind: 'dpa' | 'breach';
  title: string;
  status: 'open' | 'signed' | 'notified' | 'closed';
  note: string;
  createdBy: string;
  createdAt: string;
  /** A breach must reach the school within 72 hours of being found. */
  deadlineAt: string | null;
  closedAt: string | null;
  signedOn: string | null;
  signedBy: string | null;
  fileName: string | null;
}

/** A family's or staff member's data request at any school, for the one list across schools. */
export interface DataRequestAcross { id: string; schoolId: string; schoolName: string; kind: string; subjectName: string; requestedBy: string; status: string; createdAt: string }

export interface PublicStatus {
  updatedAt: string;
  state: 'ok' | 'degraded' | 'down';
  schools: { name: string; state: 'ok' | 'degraded' | 'down' }[];
  incidents: { id: string; title: string; open: boolean; startedAt: string; resolvedAt: string | null }[];
}

/** What the admin, the console and the app send when something breaks in the browser or on the phone. */
export const ClientError = z.object({
  source: z.enum(['admin', 'console', 'app']),
  message: z.string().trim().min(1).max(500),
  stack: z.string().max(4000).optional(),
  url: z.string().max(300).optional(),
  release: z.string().max(40).optional(),
});
export type ClientError = z.infer<typeof ClientError>;

export interface ErrorGroup {
  fingerprint: string;
  source: 'api' | 'console-api' | 'admin' | 'console' | 'app';
  schoolSlug: string | null;
  message: string;
  stack: string | null;
  url: string | null;
  release: string | null;
  count: number;
  firstAt: string;
  lastAt: string;
  /** Marked handled, and it has not happened since. */
  handledBy: string | null;
  handledAt: string | null;
}

export interface BackupRow {
  id: string;
  kind: 'daily' | 'manual';
  takenBy: string;
  bytes: number;
  takenAt: string;
}

/** A restore drill: one school's fresh backup put back into a scratch database and counted. */
export interface RestoreDrillRow {
  id: string;
  schoolName: string;
  ok: boolean;
  tables: number;
  rows: number;
  students: number;
  ms: number;
  error: string | null;
  by: string;
  at: string;
}

/** A school's configuration as the console edits it. */
export interface SchoolConfig {
  version: number;
  values: Record<string, unknown>;
  /** Modules the school has (its plan and dates): only their settings are shown. */
  entitled: string[];
  /** Features the school has inside those modules: roles only offer permissions for what the school has. */
  features: string[];
  roles: RoleDef[];
  classes: { id: string; name: string }[];
  /** The school's own fee heads (a list it keeps; fees.gstHeads picks from it). */
  feeHeads: { key: string; name: string }[];
  /** Each member of staff's roles (a person may hold several); `roleId` is the first. */
  staff: { id: string; name: string; designation: string; roleId: string | null; roleIds: string[] }[];
  versions: ConfigVersionRow[];
  /** The starter pack it was last given, and its version then (null: given before packs had versions). */
  pack?: PackGiven | null;
  /** Settings Tangent locked for this school, with the locked value and why. */
  locks: { key: string; value: unknown; note: string }[];
  /**
   * The saved logo, read back from the school's storage (a link valid an hour): null with no logo, `false` when the setting
   * names a logo that cannot be read, so the console says so instead of showing the letters.
   */
  logoUrl?: string | null | false;
  /** The head's signature, as logoUrl. */
  signatureUrl?: string | null | false;
}

/** Locks a setting for one school at a value (a floor for a tightened one), or lifts the lock. */
export const SettingLockPut = z.object({
  key: z.string().min(1).max(60),
  locked: z.boolean(),
  value: z.unknown().optional(),
  note: z.string().trim().max(200).default(''),
});
export type SettingLockPut = z.infer<typeof SettingLockPut>;

export interface RoleDef { id: string; key: string; name: string; description: string; permissions: string[]; locked: boolean; people: number }

export interface ConfigVersionRow { id: string; version: number; changes: { key: string; from: unknown; to: unknown }[]; note: string; by: string; at: string }

export const ConfigPatch = z.object({
  expectedVersion: z.number().int(),
  /** null puts a setting back to the platform default. */
  changes: z.record(z.string(), z.unknown()),
  note: z.string().trim().max(200).default(''),
});
export type ConfigPatch = z.infer<typeof ConfigPatch>;

export const RoleDefSave = z.object({
  name: z.string().trim().min(2, 'Give the role a name').max(40),
  description: z.string().trim().max(160).default(''),
  permissions: z.array(z.string()).max(200),
});
export type RoleDefSave = z.infer<typeof RoleDefSave>;

export interface ConfigTemplateRow { id: string; name: string; keys: number; roles: number; createdBy: string; createdAt: string }

/** What a school asks Tangent to change (the admin's "Ask Tangent to change this"). */
export const ChangeRequestCreate = z.object({
  area: z.string().trim().min(2).max(60),
  message: z.string().trim().min(5, 'Say what you would like changed').max(1000),
});
export type ChangeRequestCreate = z.infer<typeof ChangeRequestCreate>;

export interface ChangeRequestRow {
  id: string; schoolId: string; schoolSlug: string; schoolName: string; area: string; message: string; requestedBy: string;
  status: 'open' | 'done' | 'declined'; answer: string; answeredBy: string | null; createdAt: string; closedAt: string | null;
}

/** The store ID a school's app is listed under: the same package name on Android and bundle ID on iPhone. */
export const appIdFor = (slug: string, prefix = 'com.tangent.') => `${prefix.endsWith('.') ? prefix : `${prefix}.`}${slug.replace(/[^a-z0-9]/g, '')}`;

/** Console history in words: each entry's action key as people read it (every console page shows these, never the key). */
const AUDIT_WORDS: Record<string, string> = {
  'auth.authenticator_reset': 'Reset their authenticator', 'auth.password_changed': 'Changed their password',
  'billing.generated': 'Created the month’s invoices',
  'blueprint.activated': 'Switched a blueprint on', 'blueprint.saved': 'Saved a blueprint', 'build.requested': 'Asked for an app build', 'cell.changed': 'Changed a cell',
  'cell.created': 'Added a cell', 'cell.removed': 'Removed a cell', 'checklist.changed': 'Changed an app store step', 'config.changed': 'Changed settings', 'flag.removed': 'Removed a flag',
  'flag.set': 'Switched a flag', 'import.committed': 'Imported records', 'import.file_set_aside': 'Set a school’s file aside', 'import.sample_loaded': 'Loaded a test school',
  'import.undone': 'Undid an import', 'language.text': 'Translated or approved a text', 'language.draft': 'Drafted translations by machine', 'language.import': 'Brought in a translator’s sheet', 'integration.allowlist': 'Changed who gets real messages in test', 'integration.changed': 'Changed a connection',
  'integration.created': 'Added a connection', 'integration.deleted': 'Deleted a connection', 'integration.mode': 'Switched messages to live or test',
  'integration.retried': 'Sent a failed message again', 'integration.routed': 'Chose a school’s connection', 'integration.template': 'Saved an approved template',
  'integration.template.deleted': 'Deleted an approved template', 'integration.tested': 'Tested a connection', 'integration.unrouted': 'Put a school back on Tangent’s connection',
  'invoice.status': 'Changed an invoice', 'job.retried': 'Retried a background job', 'migration.readiness': 'Ticked a go-live item', 'plan.added': 'Added a plan',
  'plan.changed': 'Changed a plan', 'plan.removed': 'Removed a plan', 'policy.changed': 'Changed the rules for risky changes', 'provision.retried': 'Retried a set-up step',
  'provision.step_skipped': 'Skipped a set-up step', 'release.created': 'Created a release', 'release.done': 'Finished a release', 'release.halted': 'A release stopped by itself',
  'release.rolled_back': 'Marked a release rolled back', 'release.started': 'Started a release',
  'school.created': 'Created the school', 'school.details': 'Changed the school’s details', 'school.price': 'Changed what the school pays', 'school.logo': 'Changed the logo',
  'school.went_live': 'Took the school live', 'staff.role_set': 'Put a person into a role', 'staff.password_given': 'Made a school staff member’s password', 'support.ended': 'Ended a support session', 'support.started': 'Started a support session',
  'team.added': 'Added a team member', 'team.changed': 'Changed a team member', 'team.invited': 'Invited a team member', 'team.removed': 'Removed a team member', 'theme.changed': 'Changed the console colours',
  'request.done': 'Answered a request: done', 'request.declined': 'Answered a request: declined',
};
const PHASES: Record<string, string> = { requested: 'asked', rejected: 'rejected', finished: 'carried out', approved: 'approved' };

export function auditLabel(action: string): string {
  if (SCHOOL_AUDIT_WORDS[action]) return SCHOOL_AUDIT_WORDS[action]!;
  if (AUDIT_WORDS[action]) return AUDIT_WORDS[action]!;
  const m = /^action\.(.+)\.(requested|rejected|finished|approved)$/.exec(action);
  if (m && m[1]! in ACTION_LABELS) return `${ACTION_LABELS[m[1] as keyof typeof ACTION_LABELS]}: ${PHASES[m[2]!]}`;
  const c = /^compliance\.([a-z_]+)\.([a-z_]+)$/.exec(action);
  if (c) return `${c[1] === 'breach' ? 'Breach' : c[1] === 'agreement' ? 'Agreement' : 'Compliance item'} ${c[2]!.replace(/_/g, ' ')}`;
  return action.replace(/[._]/g, ' ').replace(/^./, (x) => x.toUpperCase());
}

/**
 * A school's settings as its own admin edits them: the values in force, which ones Tangent locked (with the value and why),
 * and the school's lists the editors pick from. Only the school's own settings can be changed from here (settingOwner).
 */
export interface SchoolSettingsView {
  version: number;
  /** Every setting as it applies now: defaults, the school's choices and Tangent's locks together. */
  values: Record<string, unknown>;
  locks: { key: string; value: unknown; note: string }[];
  entitled: string[];
  features: string[];
  classes: { id: string; name: string }[];
  feeHeads: { key: string; name: string }[];
  /** Who a step of a request can name (§3.6.1): the school's roles and its staff. */
  roles: { key: string; name: string }[];
  staff: { id: string; name: string }[];
  subjects: { id: string; name: string }[];
}

/** A change the school makes to its own settings; a risky one waits for a second person in Approvals. */
export const SchoolSettingsPatch = z.object({
  expectedVersion: z.number().int(),
  changes: z.record(z.string(), z.unknown()),
  note: z.string().trim().max(200).default(''),
});
export type SchoolSettingsPatch = z.infer<typeof SchoolSettingsPatch>;

// ── Languages (docs/one-shot-plan.md §3.5.9) ───────────────────────────────

/** The surfaces whose words are translated: the admin, the shared web parts, shared text (labels, errors) and the app. The console is
 *  English only (AGENTS.md), so it is never one of them. */
export const I18N_SURFACES = ['admin', 'ui', 'text', 'app'] as const;
export type I18nSurface = (typeof I18N_SURFACES)[number];
export const I18N_SURFACE_LABELS: Record<I18nSurface, string> = localizedLabels({
  admin: 'School admin', ui: 'Shared pieces', text: 'Labels, errors and messages', app: 'The app',
});

/** One language's progress: per surface, how many texts English has, how many are translated and how many a person approved. */
export interface LanguageSummary {
  code: string;
  surfaces: Record<I18nSurface, { total: number; translated: number; reviewed: number }>;
}

/** One text of a surface in a language. */
export interface TranslationRow {
  key: string;
  english: string;
  text: string;
  /** Approved by a person; a machine draft or a shipped file's text is shown until then but marked. */
  reviewed: boolean;
  /** Where the text came from: the repository's file, a machine draft or a person. */
  source: 'file' | 'machine' | 'person' | 'missing';
  updatedBy: string | null;
}

export const TranslationPut = z.object({ key: z.string().min(1).max(4000), text: z.string().max(4000), reviewed: z.boolean() });
export type TranslationPut = z.infer<typeof TranslationPut>;

/** Machine drafts for the texts a language is missing, a batch at a time (the Hub's translation connection). */
export const DraftRequest = z.object({ surface: z.enum(I18N_SURFACES), limit: z.number().int().min(1).max(400).default(200) });
export type DraftRequest = z.infer<typeof DraftRequest>;
export interface DraftResult { drafted: number; skipped: number; left: number }
