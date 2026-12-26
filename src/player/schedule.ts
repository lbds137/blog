// When each edit plays. The whole playback gets a time budget whatever the number of versions:
// small edits keep a readable pace, and long insertions share out what is left.
import { type Block, type Tree, type Unit, merge, mergeTitle, toBlocks } from './model.ts';

export interface Version {
  title: string;
  blocks: Tree[];
  note?: boolean; // a note from before the first draft: shown whole, not typed
}

// Edits that play together, the caret on the first.
export interface Play {
  start: number; // the caret sets off
  arrive: number; // the first letter
  end: number;
  words: Unit[]; // the first edit's words, in playing order
}

// One version arriving: the old and new text merged (the title first), and its edits. Times
// are milliseconds at 1x from the step's own start.
export interface Step {
  blocks: Block[];
  plays: Play[];
  length: number;
}

export const PACE = {
  most: 170_000, // the whole playback, at most
  least: 120_000, // and what a longer history is stretched to
  stretch: 1.5, // but never to more than this many times its natural length
  travel: 500, // the caret's way to an edit
  settle: 250, // and a beat there before it types
  letter: 38, // typing one letter of a small edit
  small: 40, // letters typed at that pace, before a longer insertion speeds up
  erase: 14, // erasing one letter
  rest: 900, // the finished version, before the next
  note: 3500, // a note from before the first draft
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
}

const weight = (u: Unit) => (u.atom === undefined ? Math.max(1, u.text.length) : 8);
const letters = (words: Unit[]) => words.reduce((sum, u) => sum + weight(u), 0);
const beyond = (n: number, limit: number) => Math.max(0, n - limit);
const wanted = (n: number) => n ** 0.75; // longer goes faster per letter

// Every unbroken run of changed words, across paragraphs too.
function edits(blocks: Block[]): Edit[] {
  const out: Edit[] = [];
  let open: Edit | undefined;
  let kept = 0;
  const visit = (block: Block): void => {
    if (block.kind === 'box') return block.kids.forEach(visit);
    for (const u of block.units) {
      if (u.state === 0) {
        if (u.atom === undefined && !u.text.trim()) continue;
        kept++;
        open = undefined;
        continue;
      }
      if (!open) out.push((open = { gone: [], fresh: [], after: kept }));
      kept = 0;
      if (u.state === 1) open.fresh.push(u);
      else open.gone.unshift(u);
    }
  };
  for (const [i, block] of blocks.entries()) {
    visit(block);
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
  erase: number;
  type: number; // at the small pace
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
  block.from = Math.min(...parts.map((p) => ('ready' in p ? p.ready : undefined) ?? p.from));
  block.to = Math.max(...parts.map((p) => p.to));
}

export function schedule(versions: Version[]): Step[] {
  let before: Version = { title: '', blocks: [] };
  const drafts = versions.map((version) => {
    // A note stands alone: nothing is typed from it or to it.
    const from = version.note ? version : before.note ? { title: '', blocks: [] } : before;
    before = version;
    const blocks = [mergeTitle(from.title, version.title), ...merge(toBlocks(from.blocks), toBlocks(version.blocks))];
    const plays = together(edits(blocks)).map((group) => ({ group, costs: group.map(cost) }));
    return { blocks, plays, rest: version.note ? PACE.note : PACE.rest };
  });

  const plays = drafts.flatMap((draft) => draft.plays);
  const longest = (costs: Cost[], long: number) =>
    Math.max(...costs.map((c) => c.erase + c.type + further(c.more, long)));
  const fixed =
    drafts.reduce((sum, draft) => sum + draft.rest, 0) +
    plays.reduce((sum, { costs }) => sum + PACE.travel + PACE.settle + longest(costs, 0), 0);
  const total = (long: number, pace: number) =>
    fixed * pace +
    plays.reduce((sum, { costs }) => sum + longest(costs, long) - longest(costs, 0), 0);

  const natural = total(PACE.long, 1);
  const budget = Math.min(PACE.most, Math.max(natural, Math.min(PACE.least, natural * PACE.stretch)));
  let pace = Math.min(1, (budget * PACE.fixed) / fixed);
  // `total` only grows with `long`, so halving finds the value that fills the budget.
  let [low, long] = [0, 1000];
  if (total(long, pace) > budget) {
    for (let i = 0; i < 40; i++) {
      const middle = (low + long) / 2;
      if (total(middle, pace) > budget) long = middle;
      else low = middle;
    }
  }
  // Nothing long left to stretch or squeeze: the small edits take up the difference.
  const spare = budget - total(long, pace);
  if (Math.abs(spare) > 1) pace += spare / fixed;

  return drafts.map(({ blocks, plays: groups, rest }) => {
    let t = 0;
    const placed = groups.map(({ group, costs }): Play => {
      const start = t;
      const arrive = start + (PACE.travel + PACE.settle) * pace;
      group.forEach((edit, i) => {
        const erased = arrive + costs[i].erase * pace;
        const quick = letters(edit.gone) > PACE.small ? 0.4 : 1;
        place(edit.gone, arrive, (erased - arrive) * quick, (erased - arrive) * (1 - quick));
        place(edit.fresh, erased, costs[i].type * pace, further(costs[i].more, long));
        // The first new words' element stands ready for the caret.
        if (edit.fresh.length && !edit.gone.length) edit.fresh[0].ready = start;
        t = Math.max(t, erased + costs[i].type * pace + further(costs[i].more, long));
      });
      return { start, arrive, end: t, words: [...group[0].gone, ...group[0].fresh] };
    });
    blocks.forEach(settle);
    return { blocks, plays: placed, length: t + rest * pace };
  });
}

export const totalTime = (steps: Step[]): number => steps.reduce((sum, step) => sum + step.length, 0);

// The word the caret stands behind: the one being typed or erased, or the next edit's first.
export function caretAt(step: Step, t: number): Unit | undefined {
  const play = step.plays.findLast((p) => p.start <= t) ?? step.plays[0];
  if (!play) return undefined;
  if (t < play.arrive) return play.words[0];
  return play.words.findLast((u) => u.from <= t) ?? play.words[0];
}
