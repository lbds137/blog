// The playing text in the page: builds each step's elements once, then redraws only the
// paragraphs whose words change. A block an edit does not touch keeps its element.
import {
  type Block, type Moment, type Tree,
  changes, contentAt, shows, treeAt,
} from './model.ts';
import type { Step } from './schedule.ts';

const SVG = 'http://www.w3.org/2000/svg';

export function toTree(node: Node): Tree | undefined {
  if (node instanceof Text) return node.data;
  if (!(node instanceof Element)) return undefined;
  const names = node.getAttributeNames();
  const c = [...node.childNodes].map(toTree).filter((kid) => kid !== undefined);
  const t = node.localName;
  return names.length
    ? { t, a: Object.fromEntries(names.map((name) => [name, node.getAttribute(name) ?? ''])), c }
    : { t, c };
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
  // A script in the post ran when the page loaded; it must not run again.
  if (tree.t !== 'script') el.append(...(tree.c ?? []).map((kid) => toNode(kid, el.namespaceURI)));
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
    // The step before is over: its elements serve again, without the caret.
    if (this.finished) this.draw({ t: 0, done: true });
    // Elements to use again: those showing a whole block as some version has it.
    const pool = new Map<string, Element[]>();
    const changed = new Set<Element>(this.parts.map((part) => part.el));
    for (const [el, key] of this.shown) {
      if (!this.finished && changed.has(el)) continue;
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

    let next = this.body.firstChild;
    for (const block of blocks) {
      const el = (changes(block) ? undefined : pool.get(block.key)?.shift()) ?? this.build(block);
      this.shown.set(el, block.key);
      if (el === next) next = next.nextSibling;
      else this.body.insertBefore(el, next);
    }
    while (next) {
      const rest: ChildNode | null = next.nextSibling;
      next.remove();
      next = rest;
    }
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
      from: Math.min(...moving.map((u) => u.from)),
      to: Math.max(...moving.map((u) => u.to)),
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
      el.hidden = !shows(block, moment);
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
