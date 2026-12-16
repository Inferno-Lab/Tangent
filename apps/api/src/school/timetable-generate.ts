/**
 * Makes a timetable (one-shot plan §6.5): places each class's lessons of the week in free periods so that no class, teacher
 * or room is in two places at once, no teacher teaches more than `maxInARow` periods running, and a subject is spread over
 * the week (at most `maxADay` of it a day, unless the week needs more). Pure: the service reads the school and writes the draft.
 *
 * Greedy with restarts: the hardest lessons first (the busiest teachers), each in the free period that spreads the class's
 * week best; the run that leaves the fewest lessons out wins.
 * A lesson that finds no free period moves one lesson already placed out of its way, when that one has somewhere else to go.
 * shortcut: one move deep; chains of moves (A moves B, B moves C) if schools with tight weeks still see lessons left over.
 */

export interface GenLesson { classId: string; subjectId: string; teacherId: string; room: string | null; count: number }
/** A lesson already in the timetable that stays where it is. */
export interface GenBusy { classId: string; subjectId: string; teacherId: string | null; room: string | null; day: number; period: number }
export interface GenInput {
  /** The days of the cycle, each with the periods taught that day in the order of the day. */
  days: { day: number; periods: number[] }[];
  busy: GenBusy[];
  lessons: GenLesson[];
  maxInARow: number;
  maxADay: number;
  seed?: number;
  tries?: number;
}
export interface GenPlaced { classId: string; subjectId: string; teacherId: string; room: string | null; day: number; period: number }
export interface GenResult { placed: GenPlaced[]; left: { classId: string; subjectId: string; teacherId: string; n: number }[] }

/** A small seeded random number (mulberry32): the same school and seed make the same timetable. */
function random(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateTimetable(inp: GenInput): GenResult {
  let best: (GenResult & { out: number }) | null = null;
  for (let k = 0; k < (inp.tries ?? 30); k++) {
    const run = attempt(inp, random((inp.seed ?? 1) + k * 7919));
    const out = run.left.reduce((n, l) => n + l.n, 0);
    if (!best || out < best.out) best = { ...run, out };
    if (out === 0) break;
  }
  return { placed: best?.placed ?? [], left: best?.left ?? [] };
}

type Spot = { classId: string; subjectId: string; teacherId: string | null; room: string | null; day: number; period: number };

function attempt(inp: GenInput, r: () => number): GenResult {
  const at = (...k: (string | number)[]) => k.join('|');
  const taken = new Set<string>();
  const count = new Map<string, number>();
  const bump = (k: string, by = 1) => count.set(k, (count.get(k) ?? 0) + by);
  const teaching = new Map<string, Set<number>>(); // teacher|day → periods
  const mine = new Map<string, GenPlaced>(); // what this run placed, by the class, teacher or room it holds: these may move
  const keys = (b: Spot) => [at('c', b.classId, b.day, b.period), ...(b.teacherId ? [at('t', b.teacherId, b.day, b.period)] : []), ...(b.room ? [at('r', b.room.toLowerCase(), b.day, b.period)] : [])];
  const hold = (b: Spot, own?: GenPlaced) => {
    for (const k of keys(b)) { taken.add(k); if (own) mine.set(k, own); }
    if (b.teacherId) {
      const k = at(b.teacherId, b.day);
      if (!teaching.has(k)) teaching.set(k, new Set());
      teaching.get(k)!.add(b.period);
    }
    bump(at('s', b.classId, b.subjectId, b.day));
    bump(at('d', b.classId, b.day));
  };
  const release = (b: GenPlaced) => {
    for (const k of keys(b)) { taken.delete(k); mine.delete(k); }
    teaching.get(at(b.teacherId, b.day))?.delete(b.period);
    bump(at('s', b.classId, b.subjectId, b.day), -1);
    bump(at('d', b.classId, b.day), -1);
  };
  for (const b of inp.busy) hold(b);

  // A teacher's run of periods if they also taught `p`: the periods next to it in the day's order that they teach too.
  const runWith = (teacher: string, day: number, p: number): number => {
    const order = inp.days.find((d) => d.day === day)!.periods;
    const has = teaching.get(at(teacher, day)) ?? new Set<number>();
    const i = order.indexOf(p);
    let n = 1;
    for (let j = i - 1; j >= 0 && has.has(order[j]!); j--) n++;
    for (let j = i + 1; j < order.length && has.has(order[j]!); j++) n++;
    return n;
  };

  const demand = new Map<string, number>();
  for (const l of inp.lessons) demand.set(l.teacherId, (demand.get(l.teacherId) ?? 0) + l.count);
  const units = inp.lessons.flatMap((l) => Array.from({ length: l.count }, () => ({ l, w: (demand.get(l.teacherId) ?? 0) * 10 + l.count + r() })))
    .sort((a, b) => b.w - a.w).map((u) => u.l);

  // A subject's lessons in the week: those that stay and those to place.
  const week = new Map<string, number>();
  for (const b of inp.busy) week.set(at(b.classId, b.subjectId), (week.get(at(b.classId, b.subjectId)) ?? 0) + 1);
  for (const l of inp.lessons) week.set(at(l.classId, l.subjectId), (week.get(at(l.classId, l.subjectId)) ?? 0) + l.count);
  const days = inp.days.filter((d) => d.periods.length);
  const cap = (l: { classId: string; subjectId: string }) => Math.max(inp.maxADay, Math.ceil((week.get(at(l.classId, l.subjectId)) ?? 0) / Math.max(1, days.length)));
  const fits = (l: GenLesson | GenPlaced, day: number, p: number) =>
    !taken.has(at('c', l.classId, day, p)) && !taken.has(at('t', l.teacherId, day, p)) && !(l.room && taken.has(at('r', l.room.toLowerCase(), day, p)))
    && (count.get(at('s', l.classId, l.subjectId, day)) ?? 0) < cap(l) && runWith(l.teacherId, day, p) <= inp.maxInARow;
  // Spread the subject over the week first, then even out the class's days; chance breaks the ties.
  const best = (l: GenLesson | GenPlaced): { day: number; period: number } | null => {
    let pick: { day: number; period: number; score: number } | null = null;
    for (const d of days) for (const p of d.periods) {
      if (!fits(l, d.day, p)) continue;
      const score = (count.get(at('s', l.classId, l.subjectId, d.day)) ?? 0) * 100 + (count.get(at('d', l.classId, d.day)) ?? 0) * 3 + r();
      if (!pick || score < pick.score) pick = { day: d.day, period: p, score };
    }
    return pick;
  };
  const place = (l: GenLesson, day: number, period: number) => {
    const p: GenPlaced = { classId: l.classId, subjectId: l.subjectId, teacherId: l.teacherId, room: l.room, day, period };
    hold(p, p);
    placed.push(p);
  };
  // A lesson with no free period: a period where one lesson this run placed is all that is in the way, and that lesson has
  // another free period to go to.
  const repair = (l: GenLesson): boolean => {
    for (const d of days) for (const p of d.periods) {
      const k = [at('c', l.classId, d.day, p), at('t', l.teacherId, d.day, p), ...(l.room ? [at('r', l.room.toLowerCase(), d.day, p)] : [])].filter((x) => taken.has(x));
      const by = new Set(k.map((x) => mine.get(x)));
      if (!k.length || by.size !== 1 || by.has(undefined)) continue;
      const x = [...by][0]!;
      release(x);
      if (fits(l, d.day, p)) {
        place(l, d.day, p);
        const to = best(x);
        if (to) { x.day = to.day; x.period = to.period; hold(x, x); return true; }
        const me = placed.pop()!;
        release(me);
      }
      hold(x, x);
    }
    return false;
  };

  const placed: GenPlaced[] = [];
  const left = new Map<string, GenResult['left'][number]>();
  for (const l of units) {
    const pick = best(l);
    if (pick) { place(l, pick.day, pick.period); continue; }
    if (repair(l)) continue;
    const k = at(l.classId, l.subjectId);
    const x = left.get(k) ?? { classId: l.classId, subjectId: l.subjectId, teacherId: l.teacherId, n: 0 };
    x.n++;
    left.set(k, x);
  }
  return { placed, left: [...left.values()] };
}
