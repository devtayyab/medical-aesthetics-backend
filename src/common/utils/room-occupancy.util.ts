/**
 * Treatment rooms in use AT THE SAME MOMENT inside [start, end).
 *
 * Counting every item that overlaps the window is wrong for multi-room clinics: two
 * appointments one after the other in the same room (11:30-12:00 and 13:30-14:30) both overlap
 * a 11:45-13:45 window, but they never need two rooms at once. The peak is what matters.
 */
export function peakRoomsInUse(
  items: Array<{ startTime: Date | string; endTime: Date | string }>,
  start: Date | string,
  end: Date | string,
): number {
  const from = new Date(start).getTime();
  const to = new Date(end).getTime();
  const events: Array<[number, number]> = [];
  for (const item of items) {
    const s = Math.max(new Date(item.startTime).getTime(), from);
    const e = Math.min(new Date(item.endTime).getTime(), to);
    if (!(e > s)) continue; // does not overlap the window
    events.push([s, 1], [e, -1]);
  }
  // At the same instant an ending item frees its room before the next one takes it.
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let inUse = 0;
  let peak = 0;
  for (const [, delta] of events) {
    inUse += delta;
    if (inUse > peak) peak = inUse;
  }
  return peak;
}
