import { Injectable, type OnModuleInit } from '@nestjs/common';
import { addDays, schoolToday, type BirthdayRow } from '@tangent/contracts';
import type { Job } from '@tangent/db';
import { TenantService, type TenantCtx } from '../tenancy/tenant.js';
import { HubService } from './hub.service.js';
import { Messenger, SettingsService, classScope } from './support.js';

const leap = (y: number) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);

/** The day a birthday is kept in `year`: its own date, or 28 February for one born on 29 February when the year has none. */
export function birthdayIn(dob: string, year: number): string {
  const md = dob.slice(5, 10);
  return `${year}-${md === '02-29' && !leap(year) ? '02-28' : md}`;
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const weekday = (iso: string) => DAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]!;

/**
 * Students' birthdays: who has one today and in the coming days, for the people who teach them (a teacher's classes, the whole
 * school for the office), and one wish from the school to the family that morning (the school turns it off in Messaging). Only
 * names and the day are shared, never a birth date or an age.
 */
@Injectable()
export class BirthdaysService implements OnModuleInit {
  constructor(
    private readonly hubs: HubService,
    private readonly tenants: TenantService,
    private readonly messenger: Messenger,
    private readonly settings: SettingsService,
  ) {}

  onModuleInit(): void {
    this.hubs.handle('students.birthdays', async (job: Job) => {
      const s = await this.hubs.schoolPool(job.schoolId ?? '');
      return s ? this.wish(await this.tenants.resolve(s.slug), (job.payload as { day?: string }).day ?? schoolToday()) : 'School not found.';
    });
  }

  /**
   * Birthdays from today to `days` days on, and the ones since the last school day that fell on a day the school was shut
   * (a Sunday's birthday shows on Monday), in the classes this person sees; soonest first.
   */
  async upcoming(t: TenantCtx, user: { id: string; permissions: readonly string[] }, days = 7, today = schoolToday(), only?: string[]): Promise<BirthdayRow[]> {
    // A family's own children (`only`), else the classes this person sees.
    const scope = only ? null : await classScope(t, user);
    if ((scope && !scope.length) || (only && !only.length)) return [];
    const off = new Set(await this.settings.value<string[]>(t, 'calendar.weeklyOff', ['sun']));
    let since = today;
    for (let i = 0; i < 3 && off.has(weekday(addDays(since, -1))); i++) since = addDays(since, -1);
    const until = addDays(today, days - 1);
    const { rows } = await t.pool.query<{ id: string; name: string; class_id: string | null; class_name: string | null; dob: string }>(
      `select s.id, s.name, s.class_id, c.name class_name, s.dob::text dob from students s left join classes c on c.id = s.class_id
       where s.status = 'active' and ($1::text[] is null or s.class_id = any($1)) and ($2::text[] is null or s.id = any($2))`, [scope, only ?? null]);
    const year = Number(today.slice(0, 4));
    const out: BirthdayRow[] = [];
    for (const r of rows) {
      // This year's day, or next year's when this year's has passed (a birthday on 2 January seen on 30 December).
      const day = [birthdayIn(r.dob, year - 1), birthdayIn(r.dob, year), birthdayIn(r.dob, year + 1)].find((d) => d >= since && d <= until);
      if (day) out.push({ studentId: r.id, name: r.name, classId: r.class_id, className: r.class_name ?? '', date: day, today: day === today, past: day < today });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  }

  /** The morning's wishes: each child whose birthday is today, to the family members who get the school's messages. */
  async wish(t: TenantCtx, day: string): Promise<string> {
    const year = Number(day.slice(0, 4));
    const { rows } = await t.pool.query<{ id: string; name: string; dob: string }>("select id, name, dob::text dob from students where status = 'active'");
    const born = rows.filter((r) => birthdayIn(r.dob, year) === day);
    if (!born.length) return 'no birthdays today';
    const fams = (await t.pool.query<{ student_id: string; phone: string | null; email: string | null }>(
      'select sg.student_id, g.phone, g.email from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.gets_messages and sg.student_id = any($1)', [born.map((b) => b.id)])).rows;
    const school = String((await this.settings.value<string>(t, 'school.shortName', '')) || t.info.shortName);
    // The first name, as a friend would say it.
    const sent = await this.messenger.notify(t, 'student.birthday', born.flatMap((b) => fams.filter((f) => f.student_id === b.id && (f.phone || f.email)).map((f) => ({
      to: f.phone ?? '', email: f.email, vars: { student: b.name.split(/\s+/)[0] ?? b.name, school },
    }))));
    return `${born.length} birthdays, ${sent} wished`;
  }
}
