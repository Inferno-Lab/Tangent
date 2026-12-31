import { newId } from '@tangent/db';
import { billParts, concessionOn, fmtDate, roundMoney, schoolToday, tx, type Concession, type FeePlan } from '@tangent/contracts';
import { ApiError } from '@tangent/nest-kit';
import { cataloguedLanguages } from '@tangent/tenancy';
import type { TenantCtx } from '../tenancy/tenant.js';
import type { SettingsService } from './support.js';

type Fee = { id: string; head: string; title: string; amount: number; due_on: string; grade: number | null; category: string | null; choice_id: string | null; plan: string | null; year_id: string | null; starts_on: string | null; label: string | null; status: string | null; at_joining: boolean };
const FEES = `select f.id, f.head, f.title, f.amount::float8 amount, f.due_on::text, f.grade, f.category, f.choice_id, f.plan, f.year_id, y.starts_on::text, y.label, y.status, f.at_joining from fee_structures f left join academic_years y on y.id = f.year_id`;

/**
 * Who a fee is for, among the students of its grade: a category's own fee only for that category; the everyone fee for the rest,
 * and for a category's students only where the category has no fee of its own for that head that year; a fee for one choice only
 * for those who chose it; a fee charged at admission only for those admitted in its year.
 */
const FOR = `s.status = 'active' and (f.grade is null or c.grade = f.grade)
  and (not f.at_joining or s.admitted_on >= coalesce((select starts_on from academic_years where id = f.year_id), (select starts_on from academic_years where current), current_date))
  and (f.choice_id is null or exists (select 1 from student_options so where so.student_id = s.id and so.choice_id = f.choice_id))
  and (case when f.category is not null then s.fee_category = f.category
       else s.fee_category is null or not exists (select 1 from fee_structures o where o.category = s.fee_category and o.head = f.head and o.year_id is not distinct from f.year_id and (o.grade is null or o.grade = c.grade)) end)`;

/** The ids of a student's brothers and sisters (any status): sharing a guardian, or linked by hand. `who` is a SQL value (a column or a parameter). */
export const SIBLINGS_SQL = (who: string) => `select b.student_id from student_guardians a join student_guardians b on b.guardian_id = a.guardian_id and b.student_id <> a.student_id where a.student_id = ${who}
  union select l.other_id from sibling_links l where l.student_id = ${who}`;

/** Each student as the concession rules see them. A child is the family's second when an elder brother or sister is at the school too. */
async function payers(t: TenantCtx, ids: string[]) {
  const { rows } = await t.pool.query<{ id: string; grade: number; category: string | null; child: number; staff: boolean; given: string[] }>(
    `select s.id, c.grade, s.fee_category category,
       1 + (select count(*) from students o join classes oc on oc.id = o.class_id
            where o.status = 'active' and o.id in (${SIBLINGS_SQL('s.id')}) and (oc.grade > c.grade or (oc.grade = c.grade and (coalesce(o.dob, '9999-12-31'), o.id) < (coalesce(s.dob, '9999-12-31'), s.id))))::int child,
       exists (select 1 from student_guardians a join guardians g on g.id = a.guardian_id join users u on u.kind = 'staff' and u.status = 'active'
                 and (u.id = g.user_id or (u.phone is not null and u.phone = g.phone) or (u.email is not null and lower(u.email) = lower(g.email))) where a.student_id = s.id) staff,
       array(select concession from student_concessions x where x.student_id = s.id) given
     from students s join classes c on c.id = s.class_id where s.id = any($1)`, [ids]);
  return new Map(rows.map((r) => [r.id, r]));
}

async function rules(t: TenantCtx, settings: SettingsService) {
  const on = (await settings.effective(t)).features.includes('fees.concessions');
  return {
    list: on ? await settings.value<Concession[]>(t, 'fees.concessions', []) : [], together: await settings.value<boolean>(t, 'fees.concessionsAddUp', false),
    plans: await settings.value<FeePlan[]>(t, 'fees.plans', []), heads: new Map((await t.pool.query<{ key: string; concession: boolean }>('select key, concession from fee_heads')).rows.map((h) => [h.key, h])),
  };
}

/**
 * Bills fees to the students they are for: every part once, by its title, each with what the school's concessions take off. Last
 * year's bill of the same name does not count as this year's; one typed or moved in with no fee behind it counts when it is this year's.
 */
async function bill(t: TenantCtx, settings: SettingsService, fees: Fee[], o: { studentId?: string; from?: string } = {}): Promise<number> {
  const r = await rules(t, settings), lang = await settings.value<string>(t, 'school.language', 'en');
  let n = 0;
  for (const fee of fees) {
    const { rows } = await t.pool.query<{ id: string }>(`select s.id from fee_structures f join students s on ($2::text is null or s.id = $2) join classes c on c.id = s.class_id where f.id = $1 and ${FOR}`, [fee.id, o.studentId ?? null]);
    const who = await payers(t, rows.map((x) => x.id));
    const plan = r.plans.find((p) => p.key === fee.plan) ?? null;
    // A plan dropped before fees kept their plans: the office is told when it bills; a child joining is never held up by it.
    if (fee.plan && !plan && o.studentId) continue;
    if (fee.plan && !plan) throw new ApiError('conflict', tx('The way “{title}” is paid in parts is no longer in the school’s list. Choose another on the fee first.', { title: fee.title }));
    for (const p of billParts({ title: fee.title, amount: fee.amount, dueOn: fee.due_on }, plan, fee.starts_on ?? fee.due_on)) {
      // A fee charged at admission is due when the student joins, never before.
      if (fee.at_joining && o.from && p.dueOn < o.from) p.dueOn = o.from;
      else if (o.from && p.dueOn < o.from) continue;
      // The month is in the school's language, and a bill named in another one counts as this one: by title alone, billing again in
      // another language charged the family twice.
      const named = (lang: string) => p.title.replaceAll('{ay}', fee.label ?? '').replaceAll('{month}', fmtDate(p.dueOn, 'month', lang));
      const title = named(lang), known = p.title.includes('{month}') ? [title, ...['en', ...cataloguedLanguages('text')].map(named)] : [title];
      const full = await settings.billed(t, fee.head, p.amount);
      const lines = [...who.values()].map((s) => {
        const c = concessionOn(r.list, s, r.heads.get(fee.head) ?? { key: fee.head, concession: false }, full, r.together);
        return { id: newId('inv'), student: s.id, amount: roundMoney(full - c.off), full: c.off ? full : null, concession: c.names.join(', ') };
      });
      if (!lines.length) continue;
      const done = await t.pool.query(
        `insert into fee_invoices (id, student_id, head, title, amount, due_on, structure_id, full_amount, concession)
         select x.id, x.student, $2, $3, x.amount, $4, $5, x."full", x.concession from jsonb_to_recordset($1::jsonb) as x(id text, student text, amount numeric, "full" numeric, concession text)
         where not exists (select 1 from fee_invoices i left join fee_structures o on o.id = i.structure_id where i.student_id = x.student and lower(i.title) in (select lower(x) from unnest($8::text[]) x)
           and case when o.id is null then i.due_on >= $6::date - 60 else o.year_id is not distinct from $7 end)`,
        [JSON.stringify(lines), fee.head, title, p.dueOn, fee.id, fee.starts_on ?? '1970-03-02', fee.year_id, known]);
      n += done.rowCount ?? 0;
    }
  }
  return n;
}

type Q = { query: (q: string, p?: unknown[]) => Promise<{ rows: any[] }> };

/** The heads the server bills on its own, each added to the school's list the first time it is used, after the school's own. */
const OWN_HEADS = { transport: ['Transport', 800], library: ['Library', 900], certificates: ['Certificates', 910], fine: ['Fines', 920], exams: ['Exams', 930], daycare: ['Daycare', 940], kit: ['Kits and uniforms', 950] } as const;
export async function ownHead(db: Q, key: keyof typeof OWN_HEADS): Promise<void> {
  await db.query('insert into fee_heads (key, name, sort, concession) values ($1, $2, $3, false) on conflict (key) do nothing', [key, ...OWN_HEADS[key]]);
}

/**
 * Credit taken back (its receipt cancelled or its cheque returned) that was already spent: the receipts that spent it are taken
 * back too, newest first, so their bills are owed again rather than the credit going below nothing.
 */
export async function settleCredit(db: Q, studentId: string, reason: string, from: string): Promise<void> {
  let left = -Number((await db.query('select coalesce(sum(amount), 0) n from fee_credits where student_id = $1', [studentId])).rows[0].n);
  if (left <= 0) return;
  const used = (await db.query(`select p.receipt_no, sum(p.amount)::float8 amount from payments p join fee_invoices i on i.id = p.invoice_id
    where i.student_id = $1 and p.method = 'credit' and p.cancelled_at is null group by p.receipt_no order by max(p.created_at) desc`, [studentId])).rows as { receipt_no: string; amount: number }[];
  for (const u of used) {
    if (left <= 0) break;
    await db.query('update payments set refunded = amount, cancelled_at = now(), cancel_reason = $2 where receipt_no = $1', [u.receipt_no, reason]);
    await db.query('insert into fee_credits (id, student_id, amount, receipt_no, note) values ($1,$2,$3,$4,$5)', [newId('fcr'), studentId, u.amount, u.receipt_no, `returned:${from}`]);
    left -= u.amount;
  }
}

/**
 * Students who leave get back what they paid on the school's refundable heads (a caution deposit) as credit: the office sets it
 * against what they still owe or pays it back (Fees: Pay back). Only money that has cleared counts.
 */
export async function returnDeposits(db: Q, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const paid = (await db.query(`select i.student_id, sum(p.amount - p.refunded)::float8 amount from payments p join fee_invoices i on i.id = p.invoice_id
    join fee_heads h on h.key = i.head and h.refundable where i.student_id = any($1) and p.cancelled_at is null and p.status = 'cleared' group by i.student_id`, [ids])).rows as { student_id: string; amount: number }[];
  for (const r of paid) if (r.amount > 0) await db.query("insert into fee_credits (id, student_id, amount, note) values ($1,$2,$3,'deposit')", [newId('fcr'), r.student_id, roundMoney(r.amount)]);
}

/** A leaver who comes back owes their deposit again: what is left of it in their credit is taken back. */
export async function takeBackDeposits(db: Q, ids: string[]): Promise<void> {
  for (const id of ids) {
    const r = (await db.query(`select coalesce(sum(amount) filter (where note in ('deposit','deposit back')), 0)::float8 deposit, coalesce(sum(amount), 0)::float8 balance
      from fee_credits where student_id = $1`, [id])).rows[0] as { deposit: number; balance: number };
    const back = roundMoney(Math.min(r.deposit, r.balance));
    if (back > 0) await db.query("insert into fee_credits (id, student_id, amount, note) values ($1,$2,$3,'deposit back')", [newId('fcr'), id, -back]);
  }
}

/** Undoes settleCredit for the receipt `from`: what it took back counts again. */
export async function unsettleCredit(db: Q, from: string): Promise<void> {
  const back = (await db.query('select receipt_no from fee_credits where note = $1', [`returned:${from}`])).rows as { receipt_no: string }[];
  for (const b of back) await db.query("update payments set refunded = 0, cancelled_at = null, cancel_reason = '' where receipt_no = $1", [b.receipt_no]);
  await db.query('delete from fee_credits where note = $1', [`returned:${from}`]);
}

export const feeOf = async (t: TenantCtx, id: string): Promise<Fee | undefined> => (await t.pool.query<Fee>(`${FEES} where f.id = $1`, [id])).rows[0];

export const billFee = (t: TenantCtx, settings: SettingsService, fee: Fee): Promise<number> => bill(t, settings, [fee]);

/**
 * A student who joins after the school billed a fee gets the parts still to come (due today or later) exactly as everyone else was
 * billed; a part already due is the office's to decide (Fee structure: Add to students), so nobody pays for a term they missed
 * without someone choosing it. A fee charged at admission (a registration fee, a deposit) is billed to them whether or not anyone
 * else has it yet, due today at the earliest.
 */
export async function billJoiner(t: TenantCtx, settings: SettingsService, studentId: string): Promise<number> {
  const fees = (await t.pool.query<Fee>(`${FEES} where y.current is not false and (f.at_joining or exists (select 1 from fee_invoices x where x.student_id <> $1 and (x.structure_id = f.id or lower(x.title) = lower(f.title))))`, [studentId])).rows;
  return bill(t, settings, fees, { studentId, from: schoolToday() });
}

/**
 * After students' choices changed (a stream, or an extra the school charges for such as lunch): the fees of what they now choose
 * are billed from today on, as for a joiner, and a fee of a choice they gave up is taken off where nothing was paid on it and it is
 * not yet due.
 */
export async function billChoices(t: TenantCtx, settings: SettingsService, studentIds: string[]): Promise<number> {
  const fees = (await t.pool.query<Fee>(`${FEES} where f.choice_id is not null and y.current is not false`)).rows;
  let n = 0;
  for (const s of studentIds) n += await bill(t, settings, fees, { studentId: s, from: schoolToday() });
  const gone = await t.pool.query(
    `delete from fee_invoices i using fee_structures f where f.id = i.structure_id and f.choice_id is not null and i.student_id = any($1) and i.due_on >= $2
       and not exists (select 1 from student_options so where so.student_id = i.student_id and so.choice_id = f.choice_id)
       and not exists (select 1 from payments p where p.invoice_id = i.id) and i.waived_amount = 0
       and not exists (select 1 from payment_orders o where o.invoice_id = i.id or o.lines @> jsonb_build_array(jsonb_build_object('invoiceId', i.id)))`, [studentIds, schoolToday()]);
  return n + (gone.rowCount ?? 0);
}

/** A bill (`i`) whose family says it is paid by UPI and the office has not looked yet: no reminder, late fee or second payment meanwhile. */
export const BEING_CHECKED = "exists (select 1 from payment_orders o where o.status = 'checking' and o.lines @> jsonb_build_array(jsonb_build_object('invoiceId', i.id)))";

/** What a student is still to pay (bills not yet due, with nothing paid and no checkout open) is worked out again, after a concession was given or taken back or their category changed. */
export async function reprice(t: TenantCtx, settings: SettingsService, studentId: string): Promise<number> {
  const open = (await t.pool.query<{ id: string; head: string; title: string; structure_id: string; amount: number; full: number | null }>(
    `select i.id, i.head, i.title, i.structure_id, i.amount::float8 amount, i.full_amount::float8 "full" from fee_invoices i
     where i.student_id = $1 and i.structure_id is not null and i.waived_amount = 0 and i.due_on >= $2 and not exists (select 1 from payments p where p.invoice_id = i.id)
       and not exists (select 1 from payment_orders o where (o.invoice_id = i.id or o.lines @> jsonb_build_array(jsonb_build_object('invoiceId', i.id))) and (o.status = 'checking' or (o.status in ('created','review') and o.created_at > now() - interval '1 day')))`, [studentId, schoolToday()])).rows;
  if (!open.length) return 0;
  const r = await rules(t, settings), who = (await payers(t, [studentId])).get(studentId);
  if (!who) return 0;
  let n = 0;
  for (const i of open) {
    const full = i.full ?? i.amount;
    const c = concessionOn(r.list, who, r.heads.get(i.head) ?? { key: i.head, concession: false }, full, r.together);
    const amount = roundMoney(full - c.off);
    if (amount === i.amount) continue;
    await t.pool.query('update fee_invoices set amount = $2, full_amount = $3, concession = $4 where id = $1', [i.id, amount, c.off ? full : null, c.names.join(', ')]);
    n++;
  }
  return n;
}
