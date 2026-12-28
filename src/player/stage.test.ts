// @vitest-environment happy-dom
// happy-dom has the elements but no layout, which is all these need: what is in the page, not
// where.
import { describe, expect, it, vi } from 'vitest';
import type { Tree } from './model.ts';
import { type Play, type Step, caretAt, schedule } from './schedule.ts';
import { Stage, toTree } from './stage.ts';

const p = (...c: Tree[]): Tree => ({ t: 'p', c });

const html = (tree: Tree): string => {
  if (typeof tree === 'string') return tree;
  const attrs = Object.entries(tree.a ?? {}).map(([name, value]) => ` ${name}="${value}"`);
  const inside = (tree.c ?? []).map(html).join('');
  return `<${tree.t}${attrs.join('')}>${['br', 'hr'].includes(tree.t) ? '' : `${inside}</${tree.t}>`}`;
};

// What a reader has in front of them: without what is hidden, and without the player's own marks.
function seen(root: HTMLElement): string {
  const copy = root.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('[hidden], .playback-ghost, .playback-caret').forEach((el) => el.remove());
  copy.querySelectorAll('.playback-run, .playback-here').forEach((el) => el.replaceWith(...el.childNodes));
  return copy.innerHTML;
}
// The words alone, with a space where a block or a line begins or ends.
const words = (markup: string): string => {
  const root = document.createElement('div');
  root.innerHTML = markup;
  root.querySelectorAll('br, p, li, ul, h2, blockquote').forEach((el) => {
    el.before(' ');
    el.after(' ');
  });
  return root.textContent.replace(/\s+/g, ' ').trim();
};

function stageFor(versions: Tree[][]) {
  const [title, body] = [document.createElement('h1'), document.createElement('div')];
  document.body.replaceChildren(title, body);
  const stage = new Stage(title, body);
  title.replaceWith(stage.title);
  body.replaceWith(stage.body);
  return { stage, steps: schedule(versions.map((blocks) => ({ title: 'A title', blocks }))) };
}

const whole = (step: Step) => ({ t: step.length, done: true });

describe('Stage', () => {
  const [one, two, three] = [
    p('The first paragraph stays where it is.'),
    p('A second one, with some words of its own.'),
    p('The bell rings at seven every morning.'),
  ];

  it('keeps a paragraph that moved, in the versions after too', () => {
    const versions = [[one, three, two], [one, two, three], [one, two, three, p('An end.')]];
    const { stage, steps } = stageFor(versions);
    steps.forEach((step, i) => {
      for (const part of [0, 0.3, 0.6]) stage.load(step, { t: step.length * part, done: false });
      stage.load(step, whole(step));
      expect(seen(stage.body)).toBe(versions[i].map(html).join(''));
    });
  });

  it('leaves the element of an untouched block in place', () => {
    const { stage, steps } = stageFor([[one, two], [one, p('A second one, with other words of its own.')]]);
    stage.load(steps[0], whole(steps[0]));
    const [first] = stage.body.children;
    stage.load(steps[1], { t: 0, done: false });
    stage.load(steps[1], whole(steps[1]));
    expect(stage.body.children[0]).toBe(first);
  });

  it('lays a word out whole from its first letter', () => {
    const { stage, steps } = stageFor([[p('It rings.')], [p('It rings unmistakably.')]]);
    stage.load(steps[0], whole(steps[0]));
    const [play] = steps[1].plays;
    const t = (play.arrive + play.end) / 2;
    stage.load(steps[1], { t, done: false, caret: caretAt(steps[1], t) });
    expect(stage.body.textContent).toContain('unmistakably.');
  });

  it('plays any history to each of its versions, in order and out of it', () => {
    let seed = 7;
    const pick = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return Math.floor(seed / 65536) % n;
    };
    const some = 'the bell rings at seven every morning on a lane cook says kettle fog horn low water'.split(' ');
    const phrase = (n: number) => Array.from({ length: n }, () => some[pick(some.length)]).join(' ');
    const inline = (): Tree[] =>
      Array.from({ length: 1 + pick(3) }, (): Tree[] => {
        const text = `${phrase(1 + pick(6))} `;
        const link: Tree = { t: 'a', a: { href: `/x${pick(3)}` }, c: [text] };
        return [[text], [{ t: 'em', c: [text] }], [link], [text, { t: 'br' }, phrase(2), ' ']][pick(4)];
      }).flat();
    const list = (deep: number): Tree => ({
      t: 'ul',
      c: Array.from({ length: 1 + pick(3) }, (): Tree => ({
        t: 'li',
        c: deep && !pick(3) ? [...inline(), list(deep - 1)] : inline(),
      })),
    });
    const block = (): Tree =>
      [
        () => p(...inline()), () => p(...inline()), () => p(...inline()), () => list(2),
        () => ({ t: 'h2', a: { id: `h${pick(5)}` }, c: inline() }),
        () => ({ t: 'blockquote', c: [p(...inline()), p(...inline())] }),
        () => ({ t: 'hr' }), () => p(),
      ][pick(8)]();
    const change = (blocks: Tree[]): Tree[] => {
      const next = [...blocks];
      for (let i = 0; i <= pick(3); i++) {
        const [here, there] = [pick(next.length + 1), pick(next.length + 1)];
        const [taken] = pick(2) ? next.splice(here, 1) : [block()];
        if (taken && pick(4)) next.splice(there, 0, taken);
        if (!pick(3)) next.splice(there, 1, block());
      }
      return next;
    };

    for (let run = 0; run < 30; run++) {
      let blocks = Array.from({ length: 2 + pick(4) }, block);
      const versions = [blocks];
      for (let v = 0; v < 6; v++) versions.push((blocks = change(blocks)));
      const { stage, steps } = stageFor(versions);
      const jumps = Array.from({ length: 4 }, () => pick(steps.length));
      for (const n of [...steps.keys(), ...jumps]) {
        const step = steps[n];
        if (pick(3)) {
          stage.load(step, { t: 0, done: false, caret: caretAt(step, 0) });
          const before = (versions[n - 1] ?? []).map(html).join('');
          expect(words(seen(stage.body))).toBe(words(before));
          for (const part of [0.2, 0.5, 0.8]) {
            const t = step.length * part;
            stage.load(step, { t, done: false, caret: caretAt(step, t) });
          }
          stage.load(step, { t: step.length, done: false });
          expect(words(seen(stage.body))).toBe(words(versions[n].map(html).join('')));
        }
        stage.load(step, whole(step));
        expect(seen(stage.body)).toBe(versions[n].map(html).join(''));
      }
    }
  }, 30_000);
});

describe('toTree', () => {
  const read = (markup: string) => {
    const root = document.createElement('div');
    root.innerHTML = markup;
    return toTree(root);
  };

  it('leaves a script out, so that the player cannot run it again', () => {
    expect(read('<p>a</p><script src="/x.js"></script><p><script>x()</script>b</p>')).toEqual({
      t: 'div',
      c: [{ t: 'p', c: ['a'] }, { t: 'p', c: ['b'] }],
    });
  });

  it('reads a still link alike before and after the lightbox script has changed it', () => {
    const built = '<a href="/s.jpg" title="A door" class="still" data-still="">door</a>';
    const changed =
      '<a href="/s.jpg" class="still" data-still="" aria-haspopup="dialog" data-caption="A door">door</a>';
    expect(JSON.stringify(read(changed))).toBe(JSON.stringify(read(built)));
    const bare = '<a href="/s.jpg" data-still="">door</a>';
    const marked = '<a href="/s.jpg" data-still="" aria-haspopup="dialog" data-caption="">door</a>';
    expect(JSON.stringify(read(marked))).toBe(JSON.stringify(read(bare)));
  });
});

describe('Stage.space', () => {
  it('measures a gap once, however many frames ask for it', () => {
    const { stage, steps } = stageFor([[p('One.'), p('Two.')]]);
    stage.load(steps[0], whole(steps[0]));
    const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    const push = new Map([[{ below: 2 } as Play, 10]]);
    stage.space(push);
    const first = measure.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    for (let frame = 0; frame < 5; frame++) stage.space(push);
    expect(measure.mock.calls.length).toBe(first);
    stage.forgetGaps();
    stage.space(push);
    expect(measure.mock.calls.length).toBe(2 * first);
    expect(stage.body.querySelectorAll('p')[1].style.marginTop).toBe('10px');
    measure.mockRestore();
  });
});
