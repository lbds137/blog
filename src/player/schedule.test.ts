import { describe, expect, it } from 'vitest';
import { buildPlayback, type History } from './data';
import { type Tree, type Unit, changes, treeAt } from './model';
import { PACE, type Version, caretAt, schedule, totalTime } from './schedule';
import long from './testdata/long.json';
import short from './testdata/short.json';

async function versionsOf(history: History): Promise<Version[]> {
  const { blocks, before, versions } = await buildPlayback('made-up', '', history);
  const body = (list: number[]) => list.map((n) => blocks[n]);
  return [
    ...before.map((note) => ({ title: '', blocks: body(note.blocks), note: true })),
    ...versions.map((v) => ({ title: v.title ?? '', blocks: body(v.blocks) })),
  ];
}

const p = (text: string): Tree => ({ t: 'p', c: [text] });
const words = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => `word${(from + i) % 977}`).join(' ');
const text = (trees: Tree[]): string =>
  trees.map((tree) => (typeof tree === 'string' ? tree : text(tree.c ?? []))).join('');
const perLetter = (list: Unit[]) =>
  (list.at(-1)!.to - list[0].from) / list.reduce((sum, u) => sum + u.text.length, 0);

// 60 versions: a paragraph more in each, and small fixes scattered over the rest.
const sixty: Version[] = Array.from({ length: 60 }, (_, v) => ({
  title: v < 30 ? 'A working title' : 'The title it kept',
  blocks: Array.from({ length: v + 1 }, (_, i) =>
    p(`${words(60, i * 60)} ${(v + i) % 15 ? 'plain' : 'mended'} ${words(20, i)}`),
  ),
}));

describe('the length of a playback', () => {
  it.each<[string, () => Version[] | Promise<Version[]>]>([
    ['the short sample', () => versionsOf(short)],
    ['thirty versions', () => versionsOf(long)],
    ['sixty versions', () => sixty],
  ])('is two to three minutes for %s', async (_, versions) => {
    const total = totalTime(schedule(await versions())) / 1000;
    expect(total).toBeGreaterThanOrEqual(120);
    expect(total).toBeLessThanOrEqual(180);
  });

  it('stays short for a post with little history', () => {
    const steps = schedule([
      { title: 'A title', blocks: [p(words(20))] },
      { title: 'A title', blocks: [p(`${words(20)} more`)] },
    ]);
    expect(totalTime(steps)).toBeLessThan(30_000);
  });

  it('holds when there is nothing but small fixes', () => {
    const fixes = Array.from({ length: 200 }, (_, v) => ({
      title: 'A title',
      blocks: [p(`${words(30)} fix${v}`)],
    }));
    expect(totalTime(schedule(fixes))).toBeLessThanOrEqual(PACE.most + 1);
  });
});

describe('notes from before the first draft', () => {
  const note = (n: number): Version => ({ title: '', blocks: [p(words(n))], note: true });

  it('stand long enough to be read, however long the history', () => {
    const [short, long] = schedule([note(4), note(120), ...sixty]);
    expect(short.length).toBeGreaterThanOrEqual(PACE.note);
    expect(long.length).toBeGreaterThanOrEqual(120 * PACE.word);
  });

  it('come out of the same time, and only when they are long add to it', () => {
    const plain = totalTime(schedule(sixty));
    expect(totalTime(schedule([note(20), ...sixty]))).toBeLessThanOrEqual(plain + 1);
    const wordy = [note(400), note(400)];
    const notes = totalTime(schedule(wordy));
    expect(totalTime(schedule([...wordy, ...sixty])) - notes).toBeLessThanOrEqual(PACE.most);
  });
});

describe('the pace', () => {
  const before = Array.from({ length: 8 }, (_, i) => p(`${words(30, i * 100)} plain ${words(10, i)}`));
  const after = before.map((_, i) => p(`${words(30, i * 100)} mended ${words(10, i)}`));
  const steps = schedule([
    { title: 'A title', blocks: before },
    { title: 'A title', blocks: after },
    { title: 'A title', blocks: [...after, p(words(400, 500))] },
  ]);

  it('types a long insertion faster per letter than a small fix', () => {
    const small = steps[1].plays[0].words.filter((u) => u.state === 1);
    expect(perLetter(steps[2].plays[0].words)).toBeLessThan(perLetter(small));
  });

  it('plays tiny fixes near each other together', () => {
    expect(steps[1].plays.length).toBeLessThan(8);
    expect(steps[2].plays).toHaveLength(1);
  });

  it('goes from each version to the next, and has arrived before the step ends', () => {
    let last = '';
    for (const step of steps) {
      expect(text(treeAt(step.blocks, { t: 0, done: false })).trim()).toBe(last.trim());
      last = text(treeAt(step.blocks, { t: step.length, done: false }));
      expect(last).toBe(text(treeAt(step.blocks, { t: 0, done: true })));
      expect(step.plays.at(-1)!.end).toBeLessThan(step.length);
    }
  });

  it('changes the layout once for each play', () => {
    for (const step of steps) {
      for (const play of step.plays) {
        const swaps = new Set(play.words.map((u) => u.swap));
        expect([...swaps]).toEqual([play.swap]);
        expect(play.words.every((u) => (u.state === 1 ? u.from >= play.swap : u.to <= play.swap + 0.001))).toBe(true);
      }
    }
  });

  it('keeps the caret in a paragraph that changes', () => {
    const step = steps[1];
    for (let t = 0; t < step.length; t += 50) {
      const caret = caretAt(step, t)!;
      const home = step.blocks.find((b) => b.kind === 'leaf' && b.units.includes(caret))!;
      expect(changes(home)).toBe(true);
    }
  });

  it('shows a note whole and types nothing from it', () => {
    const [note, first] = schedule([
      { title: '', blocks: [p('a thought')], note: true },
      { title: 'A title', blocks: [p('a thought again')] },
    ]);
    expect(note.plays).toEqual([]);
    expect(text(treeAt(first.blocks, { t: 0, done: false }))).toBe('');
  });
});
