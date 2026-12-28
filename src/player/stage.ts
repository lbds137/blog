// The playing text in the page: builds each step's elements once, then redraws only the
// paragraphs whose words change. A block an edit does not touch keeps its element.
import {
  type Block, type Moment, type Tree,
  changes, contentAt, laid, lettersOf, seen, treeAt,
} from './model.ts';
import type { Play, Step } from './schedule.ts';

const SVG = 'http://www.w3.org/2000/svg';

// Attributes in one order: blocks are compared by their text form, and the page's and the data
// file's need not list them alike.
export const ordered = (a: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(a).sort(([x], [y]) => (x < y ? -1 : 1)));

// The page's nodes as the post was built. A script ran when the page loaded and is left out, so
// that it cannot run again. What the lightbox script changes on a still's link is undone, so it
// does not matter which of the two scripts ran first.
export function toTree(node: Node): Tree | undefined {
  if (node instanceof Text) return node.data;
  if (!(node instanceof Element) || node.localName === 'script') return undefined;
  const a = Object.fromEntries(
    node.getAttributeNames().map((name) => [name, node.getAttribute(name) ?? '']),
  );
  if ('data-still' in a && 'data-caption' in a) {
    if (a['data-caption']) a.title = a['data-caption'];
    delete a['data-caption'];
    delete a['aria-haspopup'];
  }
  const c = [...node.childNodes].map(toTree).filter((kid) => kid !== undefined);
  const t = node.localName;
  return Object.keys(a).length ? { t, a: ordered(a), c } : { t, c };
}

function element(t: string, a: Record<string, string> = {}, parent?: string | null): Element {
  const el = parent === SVG || t === 'svg' ? document.createElementNS(SVG, t) : document.createElement(t);
  for (const [name, value] of Object.entries(a)) el.setAttribute(name, value);
  // Redrawn elements show the picture at once instead of an empty frame first.
  if (el instanceof HTMLImageElement) [el.loading, el.decoding] = ['eager', 'sync'];
  return el;
}

function toNode(tree: Tree, parent?: string | null): Node {
  if (typeof tree === 'string') return document.createTextNode(tree);
  const el = element(tree.t, tree.a, parent);
  el.append(...(tree.c ?? []).map((kid) => toNode(kid, el.namespaceURI)));
  return el;
}

// A changing element and what redrawing it needs. A leaf is redrawn between its first word's
// moment and its last.
interface Part {
  block: Block;
  el: HTMLElement;
  from: number;
  to: number;
  drawn?: string;
  images: Map<Tree, Node>; // made once and moved, not made again for each letter beside them
  change?: 'new' | 'gone'; // for reduced motion's marks, on the outermost element only
}

export class Stage {
  // Stand-ins for the title and the body, hidden from screen readers and out of reach of clicks
  // and the Tab key: the links in them belong to an old version.
  title: HTMLElement;
  readonly body: HTMLElement;
  private parts: Part[] = [];
  private shown = new Map<Element, string>(); // each whole block's element and key
  private finished = false;
  private step?: Step;
  private tops: HTMLElement[] = []; // the element of each of the step's blocks, the title first
  private spaced: HTMLElement[] = []; // the elements pushed down by `space`
  // The gap over a pushed element, and the element it was measured from. Measuring lays the
  // page out, and `space` runs on every frame of a play.
  private gaps = new WeakMap<Element, { above?: Element; gap: number }>();
  private caret = element('span', { class: 'playback-caret' }) as HTMLElement;

  constructor(private liveTitle: HTMLElement, liveBody: HTMLElement) {
    this.title = this.hide(liveTitle.cloneNode(false) as HTMLElement);
    this.body = this.hide(liveBody.cloneNode(false) as HTMLElement);
  }

  private hide(el: HTMLElement): HTMLElement {
    el.inert = true;
    el.ariaHidden = 'true';
    el.classList.add('playback-text');
    return el;
  }

  load(step: Step, moment: Moment): void {
    if (step === this.step) return this.draw(moment);
    this.step = step;
    this.space();
    this.forgetGaps();
    const pointed = this.caret.isConnected;
    // The step before is over: its elements serve again, without the caret.
    if (this.finished) this.draw({ t: 0, done: true });
    // Elements to use again: those showing a whole block as some version has it.
    const pool = new Map<string, Element[]>();
    const changed = new Set<Element>(this.parts.map((part) => part.el));
    for (const [el, key] of this.shown) {
      // A block gone from the last version is still there, hidden and empty.
      if ((el as HTMLElement).hidden || (!this.finished && changed.has(el))) continue;
      pool.set(key, [...(pool.get(key) ?? []), el]);
    }
    this.parts = [];
    this.shown = new Map();

    const [title, ...blocks] = step.blocks;
    const heading = this.hide(this.build(title));
    for (const { name, value } of this.liveTitle.attributes) {
      if (name !== 'class') heading.setAttribute(name, value);
    }
    this.title.replaceWith(heading);
    this.title = heading;
    this.tops = [heading];

    let next = this.body.firstChild;
    for (const block of blocks) {
      const el = (changes(block) ? undefined : pool.get(block.key)?.shift()) ?? this.build(block);
      this.shown.set(el, block.key);
      this.tops.push(el as HTMLElement);
      if (el === next) next = next.nextSibling;
      else this.body.insertBefore(el, next);
    }
    while (next) {
      const rest: ChildNode | null = next.nextSibling;
      next.remove();
      next = rest;
    }
    // The old version still stands as it was, so the caret does too.
    if (pointed) this.body.append(this.caret);
    this.draw(moment);
  }

  private build(block: Block, parentState = 0): HTMLElement {
    // Text directly between blocks gets an element that lays out as if it weren't there.
    const el = (block.t ? element(block.t, block.a) : element('span', { class: 'playback-run' })) as HTMLElement;
    if (!changes(block)) {
      const whole = treeAt([block], { t: 0, done: true })[0];
      const kids = block.t && typeof whole !== 'string' ? (whole.c ?? []) : treeAt([block], { t: 0, done: true });
      el.append(...kids.map((kid) => toNode(kid, el.namespaceURI)));
      return el;
    }
    if (block.kind === 'box') el.append(...block.kids.map((kid) => this.build(kid, block.state)));
    const moving = block.kind === 'leaf' ? block.units.filter((u) => u.state) : [];
    this.parts.push({
      block,
      el,
      from: Math.min(...moving.map((u) => Math.min(u.from, u.swap))),
      to: Math.max(...moving.map((u) => Math.max(u.to, u.swap))) + 1,
      images: new Map(),
      change: block.state && !parentState ? (block.state === 1 ? 'new' : 'gone') : undefined,
    });
    return el;
  }

  draw(moment: Moment): void {
    this.finished = moment.done;
    this.body.classList.toggle('playback-marked', Boolean(moment.marked));
    this.title.classList.toggle('playback-marked', Boolean(moment.marked));
    for (const part of this.parts) {
      const { block, el, from, to } = part;
      el.hidden = !laid(block, moment);
      el.classList.toggle('playback-ghost', !seen(block, moment));
      if (!el.classList.length) el.removeAttribute('class');
      if (moment.marked && part.change) el.dataset.change = part.change;
      else delete el.dataset.change;
      if (block.kind === 'box') continue;
      const caret = moment.caret && block.units.includes(moment.caret) ? moment.caret : undefined;
      const t = Math.min(to, Math.max(from, moment.t));
      const drawn = JSON.stringify([t, moment.done, moment.marked, caret && block.units.indexOf(caret)]);
      if (drawn === part.drawn) continue;
      part.drawn = drawn;
      el.replaceChildren(...this.content(part, contentAt(block, { ...moment, caret })));
    }
    this.point(moment);
  }

  // Shows the word's letters so far and stands the caret after them. The word itself is there
  // whole, under a mask, so it takes the same room from its first letter to its last.
  point({ caret, ...moment }: Moment): void {
    if (!caret) return this.caret.remove();
    const word =
      this.title.querySelector<HTMLElement>('.playback-here') ??
      this.body.querySelector<HTMLElement>('.playback-here');
    // Not there yet: the caret waits where it was.
    if (!word) return;
    const letters = lettersOf(caret, moment);
    const text = document.createTreeWalker(word, NodeFilter.SHOW_TEXT).nextNode() as Text | null;
    const range = document.createRange();
    const box = (from: number, to: number) => {
      range.setStart(text!, from);
      range.setEnd(text!, to);
      return [...range.getClientRects()];
    };
    const end = text?.data.trimEnd().length ?? 0;
    let at = word.getBoundingClientRect();
    let left = at.left;
    if (text && end) {
      const [first, last] = [box(0, 1)[0], box(end - 1, end).at(-1)];
      const next = letters < end ? box(letters, letters + 1)[0] : last;
      if (!first || !last || !next) return;
      const backwards = first.top === last.top && first.left > last.left; // right to left
      at = next;
      left = letters < end === backwards ? next.right : next.left;
      if (letters && letters < end) {
        const shown = box(0, letters).reduce((sum, { width }) => sum + width, 0);
        word.style.maskImage =
          `linear-gradient(to ${backwards ? 'left' : 'right'}, #000 ${shown}px, transparent ${shown}px)`;
      }
    }
    const home = this.body.getBoundingClientRect();
    this.caret.style.left = `${left - home.left}px`;
    this.caret.style.top = `${at.top - home.top}px`;
    this.caret.style.height = `${at.height}px`;
    this.body.append(this.caret);
  }

  // Draws other moments to measure them, between two paints, and leaves the caret where it was.
  // Draw the real moment after.
  ahead<T>(measure: () => T): T {
    const { cssText } = this.caret.style;
    const there = this.caret.isConnected;
    const found = measure();
    this.caret.style.cssText = cssText;
    if (there) this.body.append(this.caret);
    else this.caret.remove();
    return found;
  }

  // Where on the page the caret is at a moment.
  probe(moment: Moment): { top: number; bottom: number } | undefined {
    this.draw(moment);
    if (!this.caret.isConnected) return undefined;
    const { top, bottom } = this.caret.getBoundingClientRect();
    return { top: top + window.scrollY, bottom: bottom + window.scrollY };
  }

  height(): number {
    return this.body.parentElement!.getBoundingClientRect().height;
  }

  // For when the page's layout may have changed, as when the window's size does.
  forgetGaps(): void {
    this.gaps = new WeakMap();
  }

  // Pushes what follows an edit down, on top of the gap it has: for each play, by how much.
  space(pushes: Map<Play, number> = new Map()): void {
    for (const el of this.spaced) {
      el.style.marginTop = '';
      if (!el.getAttribute('style')) el.removeAttribute('style');
    }
    const margins = new Map<HTMLElement, number>();
    for (const [{ below }, push] of pushes) {
      const title = below === 1;
      const under = title ? undefined : this.tops.slice(below).find((el) => !el.hidden);
      const next = under ?? (title ? this.title : this.body).nextElementSibling;
      if (!(next instanceof HTMLElement)) continue;
      const above = title ? this.title : this.tops.slice(1, below).findLast((el) => !el.hidden);
      let found = this.gaps.get(next);
      if (!found || found.above !== above) {
        const gap = above
          ? next.getBoundingClientRect().top - above.getBoundingClientRect().bottom
          : parseFloat(getComputedStyle(next).marginTop);
        this.gaps.set(next, (found = { above, gap }));
      }
      margins.set(next, (margins.get(next) ?? found.gap) + push);
    }
    for (const [el, margin] of margins) el.style.marginTop = `${margin}px`;
    this.spaced = [...margins.keys()];
  }

  private content(part: Part, trees: Tree[]): Node[] {
    return trees.map((tree) => {
      if (typeof tree === 'string') return document.createTextNode(tree);
      if (tree.t === 'img') {
        if (!part.images.has(tree)) part.images.set(tree, toNode(tree));
        return part.images.get(tree)!;
      }
      const el = element(tree.t, tree.a);
      el.append(...this.content(part, tree.c ?? []));
      return el;
    });
  }
}
