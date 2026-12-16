/**
 * Seats a sitting's students in rooms, filled in the order given. Mixed, the classes take turns seat by seat (neighbours sit
 * different papers); otherwise each class sits together. Each class's list comes in roll order. Null: the rooms seat too few.
 */
export function seat<S>(classes: S[][], rooms: { id: string; capacity: number }[], mix: boolean): { roomId: string; seat: number; student: S }[] | null {
  const order: S[] = [];
  if (mix) for (let i = 0; i < Math.max(0, ...classes.map((c) => c.length)); i++) for (const c of classes) { if (i < c.length) order.push(c[i]!); }
  else for (const c of classes) order.push(...c);
  if (rooms.reduce((n, r) => n + r.capacity, 0) < order.length) return null;
  const out: { roomId: string; seat: number; student: S }[] = [];
  let at = 0;
  for (const r of rooms) for (let s = 1; s <= r.capacity && at < order.length; s++) out.push({ roomId: r.id, seat: s, student: order[at++]! });
  return out;
}
