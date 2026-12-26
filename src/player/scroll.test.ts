import { describe, expect, it } from 'vitest';
import { type Drift, type Gap, CALM, SLOWEST, addGap, drift, landing, pushes, turn } from './scroll.ts';

const view = { room: 700, most: 20_000 };

// How a value moves over time: the signs of its changes, repeats left out.
const directions = (values: number[]) =>
  values
    .slice(1)
    .map((value, i) => Math.sign(value - values[i]))
    .filter((sign, i, all) => sign && sign !== all.slice(0, i).findLast(Boolean));

describe('moving to an edit', () => {
  it('stays when the edit is in the window', () => {
    expect(landing({ top: 1200, bottom: 1240 }, [], 1000, view)).toBe(1000);
  });

  it('puts one outside it above the middle, never past the ends of the page', () => {
    expect(landing({ top: 5000, bottom: 5030 }, [], 1000, view)).toBe(5000 - 238);
    expect(landing({ top: 100, bottom: 130 }, [], 1000, view)).toBe(0);
    expect(landing({ top: 20_600, bottom: 20_630 }, [], 1000, view)).toBe(20_000);
  });

  it('shows as much as it can of a long passage about to go', () => {
    const y = landing({ top: 5000, bottom: 5600 }, [], 1000, view);
    expect(5000 - y).toBeGreaterThan(0);
    expect(5600 - y).toBeLessThanOrEqual(view.room);
  });

  it('makes one move for edits that fit in the window together', () => {
    const [here, near, far] = [5000, 5350, 9000].map((top) => ({ top, bottom: top + 32 }));
    const y = landing(here, [near, far], 1000, view);
    expect(landing(near, [far], y, view)).toBe(y);
    expect(landing(far, [], y, view)).not.toBe(y);
  });
});

describe('turning round', () => {
  it('waits until a moment after the last movement, and only then', () => {
    expect(turn(-200, 40, 200)).toBe(CALM - 200);
    expect(turn(200, -40, CALM + 1)).toBe(0);
    expect(turn(200, 40, 0)).toBe(0);
    expect(turn(0, 40, 0)).toBe(0);
  });
});

describe('following the typing', () => {
  // Typing `lines` lines in `seconds`, 60 frames a second.
  function type(lines: number, seconds: number) {
    const [top, line, frames] = [5000, 32, seconds * 60];
    const end = top + lines * line;
    let page: Drift = { y: landing({ top, bottom: top }, [{ top, bottom: end }], 0, view), speed: 0 };
    const seen: { y: number; caret: number }[] = [];
    for (let f = 0; f <= frames; f++) {
      const caret = top + Math.ceil((f / frames) * lines) * line;
      page = drift(page, 1000 / 60, caret, end, ((frames - f) / 60) * 1000, view);
      seen.push({ y: Math.round(page.y), caret });
    }
    return seen;
  }

  it.each([[4, 3], [30, 20], [60, 8], [200, 12]])(
    'keeps %i lines in %i s in the window, moving one way only', (lines, seconds) => {
      const seen = type(lines, seconds);
      expect(directions(seen.map(({ y }) => y)).filter((sign) => sign < 0)).toEqual([]);
      for (const { y, caret } of seen) {
        expect(caret - y).toBeGreaterThan(0);
        expect(caret - y).toBeLessThanOrEqual(view.room);
      }
    },
  );

  it('does not stutter: a moving page moves in every frame', () => {
    expect(SLOWEST / 60).toBeGreaterThan(1);
    const ys = type(30, 20).map(({ y }) => y);
    const starts = ys.filter((y, i) => i > 1 && y !== ys[i - 1] && ys[i - 1] === ys[i - 2]);
    expect(starts.length).toBeLessThanOrEqual(4);
  });
});

describe('the room under an edit', () => {
  // The text's height through a step whose plays change it by `grows`, one play a second or so.
  function heights(grows: number[], every: number) {
    const plays = grows.map((by, i) => ({ by, start: i * every, swap: i * every + every * 0.6 }));
    const length = grows.length * every + 900;
    let gaps: Gap<(typeof plays)[number]>[] = [];
    const out: number[] = [];
    let known = -1;
    for (let t = 0; t <= length; t += 10) {
      const now = plays.findLastIndex(({ start }) => start <= t);
      if (now !== known) {
        const [play, next] = [plays[now], plays[now + 1]];
        gaps = addGap(gaps, {
          under: play, grows: play.by, start: play.start, swap: play.swap, space: 260, length,
          next: next && { grows: next.by, swap: next.swap },
        });
        known = now;
      }
      const text = plays.reduce((sum, { by, swap }) => sum + (t > swap ? by : 0), 0);
      const room = [...pushes(gaps, t, ({ swap }) => t > swap).values()].reduce((a, b) => a + b, 0);
      out.push(Math.round((text + room) * 1000) / 1000);
    }
    return out;
  }

  it('changes the height once, with no jump', () => {
    for (const by of [64, -64]) {
      const list = heights([by], 1000);
      expect(directions(list)).toEqual([Math.sign(by)]);
      expect(Math.max(...list.slice(1).map((h, i) => Math.abs(h - list[i])))).toBeLessThan(8);
      expect(list.at(-1)).toBe(by);
    }
  });

  it('makes one movement of a shorter text and then a longer one', () => {
    expect(directions(heights([-32, 64], 700))).toEqual([1]);
    expect(directions(heights([-64, 32], 700))).toEqual([-1]);
  });

  it('waits a second before closing up what follows a longer text', () => {
    const list = heights([32, -32], 700);
    const grown = list.findIndex((h) => h === 32);
    const shrinks = list.findIndex((h, i) => i > grown && h < 32);
    expect((shrinks - grown) * 10).toBeGreaterThanOrEqual(900);
    expect(list.at(-1)).toBe(0);
  });
});
