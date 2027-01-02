// When each edit plays. There are two lengths to choose from. Quick gives the whole playback a
// time budget whatever the number of versions: small edits keep a readable pace while they can,
// and long insertions share out what is left. Full has no budget: every post plays at the same
// pace, for as long as that takes.
import { type Block, type Tree, type Unit, merge, mergeTitle, toBlocks } from './model.ts';

export interface Version {
  title: string;
  blocks: Tree[];
  note?: boolean; // a note from before the first draft: shown whole, not typed
}

// Edits that play together, the caret on the first.
export interface Play {
  start: number; // the caret sets off
  arrive: number; // the first letter erased, or the first typed when nothing is
  swap: number; // the old words are gone and the new ones get their place: the one moment the
  // layout changes
  end: number;
  words: Unit[]; // the first edit's words, in playing order
  below: number; // the block under the last one it touches, counted in the step's blocks
}

// One version arriving: the old and new text merged (the title first), and its edits. Times
// are milliseconds at 1x from the step's own start.
export interface Step {
  blocks: Block[];
  plays: Play[];
  length: number;
}

export type Length = 'quick' | 'full';

// Full is only worth offering when it takes at least this many times as long as Quick.
export const WORTH = 1.25;

export const PACE = {
  most: 170_000, // the whole playback, at most
  waits: 10_000, // what the player may add to that at 1x, waiting before the page turns round
  least: 120_000, // and what a longer history is stretched to
  stretch: 1.5, // but never to more than this many times its natural length
  travel: 500, // the caret's way to an edit
  settle: 250, // and a beat there before it types
  letter: 38, // typing one letter of a small edit
  small: 40, // letters typed at that pace, before a longer insertion speeds up
  erase: 14, // erasing one letter
  space: 260, // the text below an edit making room for it, or closing up after it
  rest: 1050, // the finished version, before the next: a moment's quiet, however long the history
  rests: 0.35, // unless they would take more than this part of `most`
  note: 2500, // a note from before the first draft: this, and time to read each word
  word: 250,
  long: 56, // how much time a long insertion wants (see `wanted`)
  fixed: 0.85, // the part of `most` small edits may take before they speed up too
};

const TINY = 24; // letters in a fix that may play together with others
const NEAR = 60; // words between such fixes: about what one phone screen holds
const TOGETHER = 5;

interface Edit {
  gone: Unit[]; // in erasing order: backwards from the end
  fresh: Unit[];
  after: number; // kept words between the edit before and this one
  block: number; // the last block it touches
}

const weight = (u: Unit) => (u.atom === undefined ? Math.max(1, u.text.length) : 8);
const letters = (words: Unit[]) => words.reduce((sum, u) => sum + weight(u), 0);
const beyond = (n: number, limit: number) => Math.max(0, n - limit);
const wanted = (n: number) => n ** 0.75; // longer goes faster per letter

// How long a note stands. Reading doesn't speed up with a long history, so this is left out of
// the budget's squeezing, and many or long notes can push the whole past `most`.
function reading(blocks: Block[]): number {
  const words = (block: Block): number =>
    block.kind === 'box'
      ? block.kids.reduce((sum, kid) => sum + words(kid), 0)
      : block.units.filter((u) => u.text.trim()).length;
  return PACE.note + PACE.word * blocks.reduce((sum, block) => sum + words(block), 0);
}

// Every unbroken run of changed words, across paragraphs too.
function edits(blocks: Block[]): Edit[] {
  const out: Edit[] = [];
  let open: Edit | undefined;
  let kept = 0;
  const visit = (block: Block, i: number): void => {
    if (block.kind === 'box') return block.kids.forEach((kid) => visit(kid, i));
    for (const u of block.units) {
      if (u.state === 0) {
        if (u.atom === undefined && !u.text.trim()) continue;
        kept++;
        open = undefined;
        continue;
      }
      if (!open) out.push((open = { gone: [], fresh: [], after: kept, block: i }));
      open.block = i;
      kept = 0;
      if (u.state === 1) open.fresh.push(u);
      else open.gone.unshift(u);
    }
  };
  for (const [i, block] of blocks.entries()) {
    visit(block, i);
    if (i === 0) open = undefined; // the title is an edit of its own
  }
  return out;
}

function together(all: Edit[]): Edit[][] {
  const plays: Edit[][] = [];
  const tiny = (e: Edit) => letters(e.gone) + letters(e.fresh) <= TINY;
  for (const edit of all) {
    const last = plays.at(-1);
    const joins =
      all.length >= 4 && last && last.length < TOGETHER && edit.after <= NEAR && tiny(edit) && last.every(tiny);
    if (joins) last.push(edit);
    else plays.push([edit]);
  }
  return plays;
}

interface Cost {
  erase: number; // the edits of a play erase together, then type together
  type: number; // the typing at the small pace
  more: number; // letters past it
}

function cost(edit: Edit): Cost {
  const [gone, fresh] = [letters(edit.gone), letters(edit.fresh)];
  return {
    erase: Math.min(gone, PACE.small) * PACE.erase + wanted(beyond(gone, PACE.small)) * PACE.erase * 0.5,
    type: Math.min(fresh, PACE.small) * PACE.letter,
    more: beyond(fresh, PACE.small),
  };
}

// The time for a long insertion's further letters, never slower than the small pace.
const further = (more: number, long: number) => Math.min(wanted(more) * long, more * PACE.letter);

// A play's time from its first letter, with the pace of its fixed parts.
const erasing = (costs: Cost[]) => Math.max(...costs.map((c) => c.erase));
const typing = (costs: Cost[], long: number, pace = 1) =>
  Math.max(PACE.space * pace, ...costs.map((c) => c.type * pace + further(c.more, long)));

// Gives each word its moment. The first letters go at the small pace, the rest evenly faster.
function place(words: Unit[], from: number, first: number, rest: number): void {
  const total = letters(words);
  const slow = Math.min(total, PACE.small);
  const at = (n: number) =>
    from + (n <= slow ? (n / slow) * first : first + ((n - slow) / (total - slow)) * rest);
  let n = 0;
  for (const u of words) {
    u.from = at(n);
    n += weight(u);
    u.to = at(n);
  }
}

// An element appears with the first of its words and goes with the last.
function settle(block: Block): void {
  if (block.kind === 'box') block.kids.forEach(settle);
  const parts = block.kind === 'box' ? block.kids : block.units;
  if (!block.state) return;
  block.from = Math.min(...parts.map((p) => p.from));
  block.to = Math.max(...parts.map((p) => p.to));
  block.swap = Math.max(...parts.map((p) => p.swap));
}

// A step before its edits have their times.
export interface Draft {
  blocks: Block[];
  plays: { group: Edit[]; costs: Cost[] }[];
  rest: number;
  note: number;
}

// The slow part, and the same for both lengths.
export function compare(versions: Version[]): Draft[] {
  let before: Version = { title: '', blocks: [] };
  return versions.map((version) => {
    // A note stands alone: nothing is typed from it or to it.
    const from = version.note ? version : before.note ? { title: '', blocks: [] } : before;
    before = version;
    const blocks = [mergeTitle(from.title, version.title), ...merge(toBlocks(from.blocks), toBlocks(version.blocks))];
    const plays = together(edits(blocks)).map((group) => ({ group, costs: group.map(cost) }));
    return { blocks, plays, rest: version.note ? 0 : PACE.rest, note: version.note ? reading(blocks) : 0 };
  });
}

// Writes the times on the drafts' own words (a long history has too many to copy), so steps made
// from the same drafts before are no longer good.
export function timed(drafts: Draft[], length: Length): Step[] {
  const plays = drafts.flatMap((draft) => draft.plays);
  const fixed =
    plays.reduce((sum, { costs }) => sum + PACE.travel + PACE.settle + erasing(costs) + typing(costs, 0), 0);
  const total = (long: number, pace: number) =>
    plays.reduce((sum, { costs }) => sum + typing(costs, long, pace) - typing(costs, 0) * pace, fixed * pace);

  const notes = drafts.reduce((sum, draft) => sum + draft.note, 0);
  const wished = drafts.reduce((sum, draft) => sum + draft.rest, 0);
  // Full is these three as they are.
  let [ease, pace, long] = [1, 1, PACE.long];
  if (length === 'quick') {
    ease = Math.min(1, (PACE.most * PACE.rests) / (wished || 1));
    const rests = wished * ease;
    const natural = total(PACE.long, 1) + rests;
    const most = Math.max(PACE.most - notes, PACE.most * 0.75);
    const wanting = Math.max(natural, Math.min(PACE.least - notes, natural * PACE.stretch));
    const budget = Math.min(most, wanting) - rests;
    pace = Math.min(1, (budget * PACE.fixed) / (fixed || 1));
    // `total` only grows with `long`, so halving finds the value that fills the budget.
    let low = 0;
    long = 1000;
    if (total(long, pace) > budget) {
      for (let i = 0; i < 40; i++) {
        const middle = (low + long) / 2;
        if (total(middle, pace) > budget) long = middle;
        else low = middle;
      }
    }
    // Nothing long left to stretch or squeeze: the small edits take up the difference.
    const spare = budget - total(long, pace);
    if (Math.abs(spare) > 1) pace += spare / (fixed || 1);
  }

  return drafts.map(({ blocks, plays: groups, rest, note }) => {
    let t = 0;
    const placed = groups.map(({ group, costs }): Play => {
      const start = t;
      const arrive = start + (PACE.travel + PACE.settle) * pace;
      const old = group.some((edit) => edit.gone.length);
      // Nothing to erase: the place for the new words opens before the caret arrives.
      const swap = old ? arrive + erasing(costs) * pace : start + PACE.space * pace;
      const type = old ? swap : arrive;
      group.forEach((edit, i) => {
        const quick = letters(edit.gone) > PACE.small ? 0.4 : 1;
        const erase = costs[i].erase * pace;
        place(edit.gone, arrive, erase * quick, erase * (1 - quick));
        place(edit.fresh, type, costs[i].type * pace, further(costs[i].more, long));
        for (const u of [...edit.gone, ...edit.fresh]) u.swap = swap;
      });
      t = type + typing(costs, long, pace);
      return {
        start, arrive, swap, end: t,
        words: [...group[0].gone, ...group[0].fresh],
        below: Math.max(...group.map((edit) => edit.block)) + 1,
      };
    });
    blocks.forEach(settle);
    return { blocks, plays: placed, length: t + rest * ease + note };
  });
}

export const schedule = (versions: Version[], length: Length = 'quick'): Step[] =>
  timed(compare(versions), length);

export const totalTime = (steps: Step[]): number => steps.reduce((sum, step) => sum + step.length, 0);

// The moments in a step that it has at either length, in order.
export const marks = (step: Step): number[] =>
  [0, ...step.plays.flatMap((p) => [p.start, p.arrive, p.swap, p.end, ...p.words.map((u) => u.from)]), step.length]
    .sort((a, b) => a - b);

// The time at which the same word is being typed or erased as at `t`, from a step's marks at one
// length and at the other.
export function sameMoment(from: number[], to: number[], t: number): number {
  const i = from.findLastIndex((mark) => mark <= t);
  if (i === from.length - 1) return to[i];
  const part = (t - from[i]) / (from[i + 1] - from[i]);
  return to[i] + part * (to[i + 1] - to[i]);
}

export const playAt = (step: Step, t: number): Play | undefined =>
  step.plays.findLast((p) => p.start <= t) ?? step.plays[0];

// The word the caret is in: the one being typed or erased, or the next edit's first.
export function caretAt(step: Step, t: number): Unit | undefined {
  const play = playAt(step, t);
  if (!play) return undefined;
  if (t < play.arrive) return play.words[0];
  return play.words.findLast((u) => u.from <= t) ?? play.words[0];
}
