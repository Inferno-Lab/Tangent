import { fmtDate, fmtMoney, formatMessage, localizedLabels, rawOf, tx, type ApprovalKind } from '@tangent/contracts';

/**
 * A request's title and second line are kept in English and read in each person's language: whoever decides may not read the
 * language of whoever asked. The days come from the payload.
 */
const TEXT = localizedLabels({
  photo: 'New photo of {name}', sentBy: 'Sent by {name}', leave: 'Leave for {name}', cancelInvoice: 'Cancel {title} for {name}', waive: 'Waive {amount} of {title} for {name}',
  cancelReceipt: 'Cancel receipt {number} ({amount}) for {name}', writtenBy: 'Written by {name}', writtenByFor: 'Written by {name}, to go out {when}', changedBy: 'Changed by {name}',
  staffLeave: '{name}: {type}', setting: 'Change a setting: {labels}', second: 'A second person confirms this change before it applies.',
  visitor: 'Visitor: {name}', invitedBy: 'invited by {name}', gatePass: '{name} leaves early', certificate: '{type} for {name}', fee: 'Fee {amount}', leaves: '{reason} (last day {day})', duplicate: 'A duplicate of the one already given',
  results: '{exam} results for {class}', publishedBy: 'Sent to be checked by {name}', recheck: 'Recheck {subject} for {name}', reevaluate: 'Mark {name}’s {subject} paper again', recheckOf: '{exam}, {marks}', recheckWhy: '{exam}, {marks}: {reason}', condonation: 'Excuse {name}’s attendance ({pct}%)', correctName: 'Correct {name}’s name', correctNameLocal: 'Correct {name}’s name in the second script', correctDob: 'Correct {name}’s date of birth', correctBloodGroup: 'Correct {name}’s blood group', correctTo: '“{from}” to “{to}”', correctToWhy: '“{from}” to “{to}”: {reason}', payroll: 'Pay for {month}', payrollWho: 'Payslips: {n} · to pay: {net}', syllabus: 'The plan for {class}, {subject}', syllabusWho: 'Topics: {n} · from {name}', condonationWhy: 'Below the {min}% to sit the finals: {reason}',
});
type Key = keyof typeof TEXT;
/** Which texts each kind's two lines can be, the closest fit first. */
const LINES: Partial<Record<ApprovalKind, { title?: Key[]; subtitle?: Key[] }>> = {
  photo: { title: ['photo'], subtitle: ['sentBy'] }, leave: { title: ['leave'] }, fee_waiver: { title: ['waive', 'cancelInvoice'] }, receipt_cancel: { title: ['cancelReceipt'] },
  notice: { subtitle: ['writtenByFor', 'writtenBy', 'changedBy'] }, staff_leave: { title: ['staffLeave'] }, settings: { title: ['setting'], subtitle: ['second'] },
  visitor: { title: ['visitor'], subtitle: ['invitedBy'] }, gate_pass: { title: ['gatePass'] }, certificate: { title: ['certificate'], subtitle: ['leaves', 'duplicate', 'fee'] },
  results: { title: ['results'], subtitle: ['publishedBy'] }, recheck: { title: ['recheck', 'reevaluate'], subtitle: ['recheckWhy', 'recheckOf'] }, condonation: { title: ['condonation'], subtitle: ['condonationWhy'] },
  payroll: { title: ['payroll'], subtitle: ['payrollWho'] }, correction: { title: ['correctName', 'correctNameLocal', 'correctDob', 'correctBloodGroup'], subtitle: ['correctToWhy', 'correctTo'] }, syllabus: { title: ['syllabus'], subtitle: ['syllabusWho'] },
};

/** The English kept in the database. */
export const keep = (key: Key, params: Record<string, string> = {}): string => formatMessage(rawOf(TEXT)[key], params);

function read(line: string, keys: Key[] = []): string {
  for (const k of keys) {
    const english = rawOf(TEXT)[k];
    const names = [...english.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
    const m = new RegExp(`^${english.split(/\{\w+\}/).map((s) => s.replace(/[.()]/g, '\\$&')).join('(.+)')}$`, 's').exec(line);
    if (!m) continue;
    // A value the school did not write itself (a leave type, a setting, a certificate) reads in their language too.
    return formatMessage(TEXT[k], Object.fromEntries(names.map((n, i) => [n, ['type', 'title'].includes(n) ? tx(m[i + 1]!) : n === 'day' ? fmtDate(m[i + 1]!) : n === 'month' ? fmtDate(`${m[i + 1]!}-01`, 'month') : n === 'net' ? fmtMoney(Number(m[i + 1])) : n === 'labels' ? m[i + 1]!.split(', ').map((x) => tx(x)).join(', ') : m[i + 1]!])));
  }
  return line;
}

export const leaveWhen = (from: string, to: string, halfDay?: string | null): string =>
  halfDay ? `${fmtDate(from)}, ${halfDay === 'am' ? tx('morning') : tx('afternoon')}` : from === to ? fmtDate(from) : `${fmtDate(from)} – ${fmtDate(to)}`;

export function approvalText(r: { kind: ApprovalKind; title: string; subtitle: string; payload: unknown }): { title: string; subtitle: string } {
  const p = (r.payload ?? {}) as { from?: string; to?: string; halfDay?: string | null; days?: number; leaveAt?: string; expectedOn?: string };
  const at = r.subtitle.indexOf(' · ');
  const rest = at < 0 ? '' : r.subtitle.slice(at + 3);
  const when = r.kind === 'visitor' ? p.expectedOn && fmtDate(p.expectedOn) : r.kind === 'gate_pass' ? p.leaveAt && fmtDate(p.leaveAt, 'stamp')
    : (r.kind === 'leave' || r.kind === 'staff_leave') && p.from && p.to ? leaveWhen(p.from, p.to, p.halfDay) : undefined;
  const lines = LINES[r.kind];
  const tail = r.kind === 'staff_leave' && p.days ? tx('{n, plural, one {# day} other {# days}}', { n: p.days }) : r.kind === 'leave' ? tx(rest) : read(rest, lines?.subtitle);
  return { title: read(r.title, lines?.title), subtitle: when ? [when, tail].filter(Boolean).join(' · ') : read(r.subtitle, lines?.subtitle) };
}
