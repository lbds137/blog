// Where the page stands while the text types itself. It moves to an edit once, before the edit
// starts, and stays there; only typing that runs down the window takes the page along, in one
// direction and at one speed. Lengths are pixels, `y` the page's scroll position.

// Heights in the window, as parts of the room above the bar.
const LINE = {
  high: 0.08, // an edit already between here and `low` needs no move
  low: 0.6,
  land: 0.34, // where a move puts it
  full: 0.9, // what is to be erased should end above here
  start: 0.62, // typing that comes down to here starts the page moving
  end: 0.78, // where the last line may end up: the page is at rest before the typing is
  stop: 0.38, // and up to here, on a page faster than the typing, lets it rest
};
// Slower than this, a page moving by whole pixels would stutter.
export const SLOWEST = 90; // pixels a second

export interface Room {
  room: number; // the window's height above the bar
  most: number; // the furthest the page scrolls
}

const within = (y: number, most: number) => Math.max(0, Math.min(Math.round(y), most));

// Between two movements in opposite directions, or the page seems to shake.
export const CALM = 1100;

// How long to hold still before a movement of `by` px, `since` ms after one of `moved` px.
export function turn(by: number, moved: number, since: number): number {
  return by * moved < 0 ? Math.max(0, CALM - since) : 0;
}

export interface Span {
  top: number;
  bottom: number;
}

// Where the page should be for an edit; `y` when it is fine there. A move is made for the edits
// after it too, as far as they fit in the window with it.
export function landing(edit: Span, after: Span[], y: number, { room, most }: Room): number {
  const { top, bottom } = edit;
  const [from, to] = [(top - y) / room, (bottom - y) / room];
  if (from >= LINE.high && (to <= LINE.end || (from <= LINE.low && to <= LINE.full))) return y;
  const all = { top, bottom };
  for (const next of after) {
    const wider = { top: Math.min(all.top, next.top), bottom: Math.max(all.bottom, next.bottom) };
    if (wider.bottom - wider.top > room * (LINE.end - LINE.high)) break;
    Object.assign(all, wider);
  }
  // Where the edit itself is too long, its start is what shows.
  const above = Math.min(room * LINE.land, room * LINE.end - (all.bottom - all.top));
  return within(all.top - Math.max(room * LINE.high, above), most);
}

// From one value to the other as `part` goes from 0 to 1, never past it.
export function glide(from: number, to: number, part: number): number {
  const p = Math.min(1, Math.max(0, part));
  return from + (to - from) * p * p * (3 - 2 * p);
}

// Room under an edit, over a stretch of the step's time: opening before its new words need it,
// or closing after its old ones are gone.
export interface Gap<T> {
  under: T;
  size: number; // the room when it is fully open
  from: number;
  to: number;
  opens: boolean;
}


// Adds a play's gap to those of the step so far. An edit that shortens the text just before one
// that lengthens it keeps its room until then, so the two make one movement.
export function addGap<T>(
  gaps: Gap<T>[],
  { under, grows, start, swap, space, next, length }: {
    under: T;
    grows: number; // how much taller the play makes the text
    start: number;
    swap: number;
    space: number; // how long opening or closing takes
    next?: { grows: number; swap: number }; // the next play to change the height
    length: number; // of the step
  },
): Gap<T>[] {
  const opening = { from: Math.max(start, swap - space), to: swap };
  if (grows > 0) {
    const held = gaps.map((gap) => (gap.opens || gap.from <= start ? gap : { ...gap, ...opening }));
    return [...held, { under, size: grows, ...opening, opens: true }];
  }
  if (!grows) return gaps;
  const grew = Math.max(-Infinity, ...gaps.filter((gap) => gap.opens).map((gap) => gap.to));
  const alone = Math.max(swap, Math.min(grew + CALM, length - space));
  // Where the two merge, the later play's gap sets the time.
  const merges = next && next.grows > 0 && next.swap - space < alone + space + CALM;
  const from = merges ? next.swap : alone;
  return [...gaps, { under, size: -grows, from, to: from + space, opens: false }];
}

// How far each gap pushes the text below it at a moment. An opened one is text by then.
export function pushes<T>(gaps: Gap<T>[], t: number, swapped: (under: T) => boolean): Map<T, number> {
  const out = new Map<T, number>();
  for (const { under, size, from, to, opens } of gaps) {
    if (opens === swapped(under)) continue;
    const part = (t - from) / (to - from);
    const push = opens ? glide(0, size, part) : glide(size, 0, part);
    if (push > 0) out.set(under, push);
  }
  return out;
}

export interface Drift {
  y: number;
  speed: number; // pixels a second; 0 at rest
}

// The page `ms` later, with the caret at `caret` and the typing to end at `end` in `left` ms.
export function drift(
  { y, speed }: Drift, ms: number, caret: number, end: number, left: number, { room, most }: Room,
): Drift {
  const target = within(end - room * LINE.end, most);
  if (y >= target) return { y, speed: 0 };
  const needed = left > 0 ? ((end - caret) / left) * 1000 : 0;
  if (!speed) {
    if (caret - y <= room * LINE.start) return { y, speed };
    speed = Math.max(SLOWEST, needed);
  } else if (caret - y < room * LINE.stop) {
    return { y, speed: 0 };
  } else if (caret - y > room * 0.8) {
    // The typing got ahead: a picture, or a run of short lines.
    speed = Math.max(speed, needed * 1.3);
  }
  return { y: Math.min(target, y + (speed * ms) / 1000), speed };
}
