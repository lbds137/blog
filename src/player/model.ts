// The edit player's text model, free of the DOM and of Astro: a version is a list of blocks,
// a block's text is a list of words with their formatting, and two versions merge into one
// tree in which every word is kept, new or gone. Showing that tree at a moment in time
// (`treeAt`) is what plays; before its first edit it reads as the old version, after its last
// it is the new one, exactly.

export type Attrs = Record<string, string>;
// A rendered node: text, or an element with its attributes and children.
export type Tree = string | { t: string; a?: Attrs; c?: Tree[] };

// Kept, new in this version, or gone from it.
export type State = 0 | 1 | -1;

export interface Mark {
  t: string;
  a?: Attrs;
}

// A word with the space after it, or an inline element taken whole (an image, a line break).
export interface Unit {
  text: string;
  atom?: Tree;
  marks: Mark[]; // the inline elements around it, outermost first
  key: string; // equal keys, same word in the same formatting
  state: State;
  old?: string; // a kept word's text in the old version, where its space differs
  from: number; // when a new word is typed or an old one erased (schedule.ts)
  to: number;
  swap: number; // when its edit's old words give up their place and the new ones take theirs
}

interface Placed {
  a?: Attrs;
  state: State;
  key: string;
  from: number;
  to: number;
  swap: number;
}
// A paragraph-like element, or (no `t`) text sitting directly between blocks.
export interface Leaf extends Placed {
  kind: 'leaf';
  t?: string;
  units: Unit[];
}
export interface Box extends Placed {
  kind: 'box';
  t: string;
  kids: Block[];
}
export type Block = Leaf | Box;

const BLOCKS = new Set(
  ('address article aside blockquote caption center dd details div dl dt figcaption figure footer ' +
    'form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table tbody td tfoot ' +
    'th thead tr ul').split(' '),
);
const ATOMS = new Set('audio canvas math picture select svg textarea video'.split(' '));

const isBlock = (node: Tree) => typeof node !== 'string' && BLOCKS.has(node.t);
const holdsBlock = (node: Tree): boolean =>
  typeof node !== 'string' && (node.c ?? []).some((kid) => isBlock(kid) || holdsBlock(kid));

const placed = (key: string) => ({ state: 0 as State, key, from: 0, to: 0, swap: 0 });

function unit(text: string, marks: Mark[], atom?: Tree): Unit {
  const word = atom === undefined ? text.trim() || (text && ' ') : JSON.stringify(atom);
  const key = JSON.stringify([marks, word, atom !== undefined]);
  return { text, atom, marks, key, state: 0, from: 0, to: 0, swap: 0 };
}

function units(nodes: Tree[], marks: Mark[] = []): Unit[] {
  return nodes.flatMap((node) => {
    if (typeof node === 'string') {
      return (node.match(/\S+\s*|\s+/g) ?? []).map((text) => unit(text, marks));
    }
    if (!node.c?.length || ATOMS.has(node.t) || holdsBlock(node)) return [unit('', marks, node)];
    return units(node.c, [...marks, node.a ? { t: node.t, a: node.a } : { t: node.t }]);
  });
}

function leaf(words: Unit[], t?: string, a?: Attrs): Leaf {
  // Never without a word, so an empty element has a moment to appear.
  const list = words.length ? words : [unit('', [])];
  const text = list.map((u) => [u.key, u.text]);
  return { kind: 'leaf', t, a, units: list, ...placed(JSON.stringify([t, a, text])) };
}

// Rendered nodes as blocks. Space between blocks shows nowhere and is dropped.
export function toBlocks(nodes: Tree[]): Block[] {
  const out: Block[] = [];
  let run: Tree[] = [];
  const flush = () => {
    if (run.some((node) => typeof node !== 'string' || node.trim())) out.push(leaf(units(run)));
    run = [];
  };
  for (const node of nodes) {
    if (typeof node === 'string' || !isBlock(node)) {
      run.push(node);
      continue;
    }
    flush();
    if (node.t === 'hr') {
      out.push(leaf([unit('', [], node)]));
    } else if (node.c?.some(isBlock)) {
      const kids = toBlocks(node.c);
      const key = JSON.stringify([node.t, node.a, kids.map((kid) => kid.key)]);
      out.push({ kind: 'box', t: node.t, a: node.a, kids, ...placed(key) });
    } else {
      out.push(leaf(units(node.c ?? []), node.t, node.a));
    }
  }
  flush();
  return out;
}

export const titleBlock = (title: string): Block => leaf(units([title]), 'h1');

// A copy with every word in one state; copies, so a version's blocks can sit in two merges.
function copy(block: Block, state: State): Block {
  if (block.kind === 'box') {
    return { ...block, state, kids: block.kids.map((kid) => copy(kid, state)) };
  }
  return { ...block, state, units: block.units.map((u) => ({ ...u, state })) };
}

type Pair = [number, number];

// The longest run of matches between two lists, in order, each match worth `score` (0: none).
function align(n: number, m: number, score: (i: number, j: number) => number): Pair[] {
  const width = m + 1;
  // Scores are counts of words or blocks, so whole numbers: half the bytes of floating point.
  const best = new Uint32Array((n + 1) * width);
  const worth = new Uint32Array(n * m);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const s = score(i, j);
      worth[i * m + j] = s;
      best[i * width + j] = Math.max(
        best[(i + 1) * width + j],
        best[i * width + j + 1],
        s ? s + best[(i + 1) * width + j + 1] : 0,
      );
    }
  }
  const pairs: Pair[] = [];
  for (let i = 0, j = 0; i < n && j < m; ) {
    const s = worth[i * m + j];
    if (s && best[i * width + j] === s + best[(i + 1) * width + j + 1]) pairs.push([i++, j++]);
    else if (best[i * width + j] === best[(i + 1) * width + j]) i++;
    else j++;
  }
  return pairs;
}

// Equal items of two lists, in order: shared ends first, so the table stays small.
function equal(a: { key: string }[], b: { key: string }[]): Pair[] {
  const shorter = Math.min(a.length, b.length);
  let head = 0;
  while (head < shorter && a[head].key === b[head].key) head++;
  let tail = 0;
  while (tail < shorter - head && a.at(-1 - tail)!.key === b.at(-1 - tail)!.key) tail++;
  const [n, m] = [a.length - head - tail, b.length - head - tail];
  // Two rewritten chapters of one paragraph: not worth a table this size, it is all new.
  const middle =
    n * m > 6e6 ? [] : align(n, m, (i, j) => (a[head + i].key === b[head + j].key ? 1 : 0));
  return [
    ...Array.from({ length: head }, (_, i): Pair => [i, i]),
    ...middle.map(([i, j]): Pair => [head + i, head + j]),
    ...Array.from({ length: tail }, (_, i): Pair => [a.length - tail + i, b.length - tail + i]),
  ];
}

const counted = new WeakMap<Block, Map<string, number>>();
function wordCounts(block: Block): Map<string, number> {
  let counts = counted.get(block);
  if (counts) return counts;
  counts = new Map();
  const count = (b: Block): void => {
    if (b.kind === 'box') return b.kids.forEach(count);
    for (const { text } of b.units) {
      const word = text.trim();
      if (word) counts!.set(word, (counts!.get(word) ?? 0) + 1);
    }
  };
  count(block);
  counted.set(block, counts);
  return counts;
}

// How many words two blocks share, or 0 when one is not a rewording of the other.
function likeness(a: Block, b: Block): number {
  if (a.kind !== b.kind || a.t !== b.t) return 0;
  const [left, right] = [wordCounts(a), wordCounts(b)];
  let shared = 0;
  for (const [word, n] of left) shared += Math.min(n, right.get(word) ?? 0);
  const size = (counts: Map<string, number>) => [...counts.values()].reduce((x, y) => x + y, 0);
  const [n, m] = [size(left), size(right)];
  const grown = shared >= 4 && shared >= 0.75 * Math.min(n, m);
  return grown || shared >= 0.35 * ((n + m) / 2) ? shared : 0;
}

// The old and new lists as one, matched items merged; before each match, first what is gone,
// then what is new.
function weave<T, U>(a: T[], b: T[], pairs: Pair[], one: (item: T, state: State) => U, both: (x: T, y: T) => U): U[] {
  const out: U[] = [];
  let [i, j] = [0, 0];
  for (const [x, y] of [...pairs, [a.length, b.length] as Pair]) {
    out.push(...a.slice(i, x).map((item) => one(item, -1)));
    out.push(...b.slice(j, y).map((item) => one(item, 1)));
    if (x < a.length) out.push(both(a[x], b[y]));
    [i, j] = [x + 1, y + 1];
  }
  return out;
}

// A word or two left standing inside a rewritten phrase only makes the caret jump about, so
// they are rewritten with it.
function smooth(pairs: Pair[], n: number, m: number): Pair[] {
  const runs: Pair[][] = [];
  for (const pair of pairs) {
    const last = runs.at(-1)?.at(-1);
    if (last && pair[0] === last[0] + 1 && pair[1] === last[1] + 1) runs.at(-1)!.push(pair);
    else runs.push([pair]);
  }
  const changed = (from: Pair, to: Pair) => Math.max(to[0] - from[0], to[1] - from[1]) - 1;
  return runs
    .filter((run, i) => {
      if (run.length > 2) return true;
      const before = changed(runs[i - 1]?.at(-1) ?? [-1, -1], run[0]);
      const after = changed(run.at(-1)!, runs[i + 1]?.[0] ?? [n, m]);
      return before < 3 || after < 3;
    })
    .flat();
}

function mergePair(a: Block, b: Block): Block {
  if (a.kind === 'box' && b.kind === 'box') return { ...b, kids: merge(a.kids, b.kids) };
  if (a.kind !== 'leaf' || b.kind !== 'leaf') throw new Error('unlike blocks');
  const words = weave<Unit, Unit>(
    a.units,
    b.units,
    smooth(equal(a.units, b.units), a.units.length, b.units.length),
    (u, state) => ({ ...u, state }),
    (x, y) => (x.text === y.text ? { ...y } : { ...y, old: x.text }),
  );
  return { ...b, units: words };
}

// One tree holding the old blocks and the new.
export function merge(a: Block[], b: Block[]): Block[] {
  const same = equal(a, b);
  const pairs: Pair[] = [];
  let [i, j] = [0, 0];
  for (const [x, y] of [...same, [a.length, b.length] as Pair]) {
    const [n, m] = [x - i, y - j];
    // One short block in place of another is that block reworded, whatever the words.
    const swap = (p: Block, q: Block) =>
      n === 1 && m === 1 && p.kind === 'leaf' && q.kind === 'leaf' && p.t === q.t &&
      Math.max(p.units.length, q.units.length) <= 12 ? 1 : 0;
    const found = align(n, m, (p, q) =>
      likeness(a[i + p], b[j + q]) || swap(a[i + p], b[j + q]));
    pairs.push(...found.map(([p, q]): Pair => [i + p, j + q]));
    if (x < a.length) pairs.push([x, y]);
    [i, j] = [x + 1, y + 1];
  }
  return weave(a, b, pairs, copy, (x, y) => (x.key === y.key ? y : mergePair(x, y)));
}

// The title is always one line reworded, never one heading taken out and another put in.
export const mergeTitle = (a: string, b: string): Block => {
  const [x, y] = [titleBlock(a), titleBlock(b)];
  return x.key === y.key ? y : mergePair(x, y);
};

// Whether anything in the block changes in this step.
export function changes(block: Block): boolean {
  if (block.state) return true;
  return block.kind === 'box'
    ? block.kids.some(changes)
    : block.units.some((u) => u.state !== 0 || u.old !== undefined);
}

// ---- Showing the merged tree at a moment.

// Text that has its place in the layout and is not seen yet, or no longer. Words are laid out
// whole, so typing one never changes where a line breaks.
const GHOST: Mark = { t: 'span', a: { class: 'playback-ghost' } };

export interface Moment {
  t: number;
  done: boolean; // the step is over: the new version, exactly
  caret?: Unit; // the word the caret is in: it gets an element of its own (`HERE`)
  marked?: boolean; // reduced motion: show old and new together, marked
}

const HERE: Mark = { t: 'span', a: { class: 'playback-here' } };

// Whether a word or a block has a place in the layout. An edit's old words keep theirs until
// the last is erased; then the new ones get theirs, all at once.
export function laid({ state, swap }: Unit | Block, { t, done, marked }: Moment): boolean {
  if (marked || state === 0) return true;
  if (done) return state === 1;
  return state === 1 ? t > swap : t <= swap;
}

// Whether anything of a block that has its place is to be seen: a list item's bullet waits for
// the first letter.
export function seen(block: Block, { t, done, marked }: Moment): boolean {
  if (marked || done || block.state === 0) return true;
  return block.state === 1 ? t >= block.from : t < block.to;
}

// How many of a word's letters are showing.
export function lettersOf(u: Unit, { t, done, marked }: Moment): number {
  if (u.state === 0 || marked || done) return u.text.length;
  const share = u.to > u.from ? Math.min(1, Math.max(0, (t - u.from) / (u.to - u.from))) : Number(t >= u.to);
  const length = u.text.length;
  let cut = u.state === 1 ? Math.floor(length * share) : length - Math.floor(length * share);
  // Never half of a surrogate pair.
  if (/[\uD800-\uDBFF]/.test(u.text[cut - 1] ?? '')) cut++;
  return cut;
}

function showsAtom(u: Unit, { t, done, marked }: Moment): boolean {
  if (u.state === 0 || marked || done) return true;
  return u.state === 1 ? t >= u.to : t < u.from;
}

const INS: Mark = { t: 'ins' };
const DEL: Mark = { t: 'del' };
const REMOVED: Mark = { t: 'span', a: { class: 'playback-removed' } };

const isGhost = (tree: Tree) => typeof tree !== 'string' && tree.a?.class === GHOST.a!.class;

// An inline element with nothing to see in it is a ghost whole: no underline, no background.
function quiet(trees: Tree[]): Tree[] {
  return trees.map((tree) => {
    if (typeof tree === 'string' || isGhost(tree) || !tree.c?.length) return tree;
    const c = quiet(tree.c);
    return c.every(isGhost) ? { ...GHOST, c: [{ ...tree, c }] } : { ...tree, c };
  });
}

// A leaf's content at a moment: neighbouring words in the same inline element share it.
export function contentAt(block: Leaf, moment: Moment): Tree[] {
  type Open = { mark: Mark; kids: Tree[] };
  const root: Tree[] = [];
  let open: Open[] = [];
  const put = (marks: Mark[], node: Tree) => {
    let depth = 0;
    while (depth < open.length && open[depth].mark === marks[depth]) depth++;
    open = open.slice(0, depth);
    for (const mark of marks.slice(depth)) {
      const kids: Tree[] = [];
      (open.at(-1)?.kids ?? root).push(mark.a ? { t: mark.t, a: mark.a, c: kids } : { t: mark.t, c: kids });
      open.push({ mark, kids });
    }
    const kids = open.at(-1)?.kids ?? root;
    if (typeof node === 'string' && typeof kids.at(-1) === 'string') kids[kids.length - 1] += node;
    else kids.push(node);
  };
  for (const u of block.units) {
    // A block new or gone as a whole is marked as one (stage.ts), not word by word.
    const alone = moment.marked && u.state && !(block.state && block.t);
    const marks = alone ? [u.state === 1 ? INS : DEL, ...u.marks] : [...u.marks];
    if (!laid(u, moment)) continue;
    if (u === moment.caret) marks.push(HERE);
    if (u.atom !== undefined) {
      const picture = typeof u.atom !== 'string' && ['img', 'picture'].includes(u.atom.t);
      if (moment.marked && u.state === -1 && picture) {
        put([...marks, REMOVED], u.atom);
        put([...marks, REMOVED], 'Picture removed');
      } else put(showsAtom(u, moment) ? marks : [...marks, GHOST], u.atom);
      continue;
    }
    const text = !moment.done && u.old && u.old.length > u.text.length ? u.old : u.text;
    // The word being typed is laid out whole too; the page masks the rest of it (stage.ts).
    if (text || u === moment.caret) put(lettersOf(u, moment) || !text.trim() ? marks : [...marks, GHOST], text);
  }
  return moment.done || moment.marked ? root : quiet(root);
}

// The whole tree at a moment, as plain nodes.
export function treeAt(blocks: Block[], moment: Moment): Tree[] {
  return blocks.flatMap((block): Tree[] => {
    if (!laid(block, moment)) return [];
    const inside = block.kind === 'box' ? treeAt(block.kids, moment) : contentAt(block, moment);
    const c = seen(block, moment) ? inside : [{ ...GHOST, c: inside }];
    if (!block.t) return c;
    return [block.a ? { t: block.t, a: block.a, c } : { t: block.t, c }];
  });
}
