// A post's edit history as the player's data, worked out at build time: the file in
// src/playback/ is replayed into whole versions, each is rendered by the posts' own Markdown
// pipeline, and the result is cut into blocks, so the browser needs no Markdown parser.
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import { type DefaultTreeAdapterTypes, parseFragment, serialize } from 'parse5';
import { formatDate, smartQuotes } from '../lib.ts';
import { markdown } from '../markdown.ts';
import type { Attrs, Tree } from './model.ts';

// The data file. An edit counts in words, each with the space around it: at word `at`,
// `delete` words go and the words of `insert` come.
export interface History {
  before?: { date: string; text: string }[];
  versions: {
    date: string;
    title?: boolean; // the text opens with the post's title and a blank line
    label?: string;
    edits: { at: number; delete: number; insert: string[] }[];
  }[];
}

// What the browser fetches. Most blocks are in many versions, so each is listed once, in
// `blocks`, and a version names its own by number.
export interface Playback {
  blocks: Tree[];
  before: { date: string; blocks: number[] }[];
  versions: { date: string; label?: string; title?: string; blocks: number[] }[];
}

const isCount = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;

function day(date: unknown, where: string): string {
  // The author's own day, whatever time or time zone follows it.
  const parsed = new Date(`${String(date).slice(0, 10)}T00:00:00Z`);
  if (typeof date !== 'string' || Number.isNaN(parsed.getTime())) {
    throw new Error(`${where} has no readable date`);
  }
  return formatDate(parsed);
}

// Each version's whole text. Throws, saying where, when the file does not replay.
export function replay(history: History): string[] {
  if (!Array.isArray(history?.versions) || !history.versions.length) {
    throw new Error('it has no versions');
  }
  const words: string[] = [];
  return history.versions.map((version, v) => {
    const where = `version ${v + 1}`;
    if (!Array.isArray(version.edits)) throw new Error(`${where} has no list of edits`);
    version.edits.forEach((edit, e) => {
      const text =
        Array.isArray(edit.insert) && edit.insert.every((word) => typeof word === 'string');
      if (!isCount(edit.at) || !isCount(edit.delete) || !text) {
        throw new Error(`${where}, edit ${e + 1} is malformed`);
      }
      if (edit.at + edit.delete > words.length) {
        throw new Error(
          `${where}, edit ${e + 1} reaches past the end of the text (${words.length} words)`,
        );
      }
      words.splice(edit.at, edit.delete, ...edit.insert);
    });
    return words.join('');
  });
}

// The data file for a post with `playback: true`, out of the files in src/playback/.
export async function historyOf(
  id: string,
  files: Record<string, () => Promise<unknown>>,
): Promise<History> {
  const file = Object.entries(files).find(([path]) => path.endsWith(`/${id}.json`));
  if (!file) {
    throw new Error(
      `The post "${id}" says "playback: true", but src/playback/${id}.json does not exist.`,
    );
  }
  return (await file[1]()) as History;
}

// What an old version may hold: what Markdown makes, and the plain text elements of HTML. Any
// other element leaves only its text, and those in `DROPPED` not even that.
const words = (list: string) => new Set(list.split(' '));
const TAGS = words(
  'a abbr b bdi bdo blockquote br caption cite code col colgroup dd del details dfn div dl dt em ' +
    'figcaption figure h1 h2 h3 h4 h5 h6 hr i img input ins kbd li mark ol p pre q rp rt ruby s samp ' +
    'section small span strong sub summary sup table tbody td tfoot th thead time tr u ul var wbr',
);
const DROPPED = words(
  'audio base button canvas datalist embed frame frameset iframe link math meta noembed noframes ' +
    'noscript object script select style svg template textarea title video',
);
const ATTRS = words(
  'align alt aria-describedby aria-hidden aria-label checked class colspan data-footnote-backref ' +
    'data-footnote-ref data-footnotes data-language data-still datetime dir disabled headers href id ' +
    'lang reversed rowspan scope src start style tabindex title type value',
);
const CLASSES = /^(still|sr-only|footnotes|data-footnote-backref|contains-task-list|task-list-item|language-[\w-]+|astro-code[\w-]*|github-dark|line)$/;
const STYLES = /^(color|background-color|font-style|font-weight|text-align|text-decoration|overflow-x)$/;

// An attribute's value as far as it may stay; undefined drops it.
function allowed(name: string, value: string): string | undefined {
  if (!ATTRS.has(name)) return undefined;
  if (name === 'href' || name === 'src') {
    // Browsers read an address without its control characters and spaces.
    const scheme = value.replace(/[\0- ]/g, '').match(/^([^/?#:]*):/)?.[1].toLowerCase();
    return scheme === undefined || ['http', 'https', 'mailto'].includes(scheme) ? value : undefined;
  }
  if (name === 'class') {
    return value.split(/\s+/).filter((one) => CLASSES.test(one)).join(' ') || undefined;
  }
  if (name === 'style') {
    const fine = value.split(';').filter((rule) => {
      // All of what follows the first colon: a second one fails the test below.
      const [property, ...setting] = rule.split(':');
      return STYLES.test(property.trim()) && /^[\w\s#%.,-]+$/.test(setting.join(':'));
    });
    return fine.length === value.split(';').filter((rule) => rule.trim()).length
      ? value
      : fine.join(';') || undefined;
  }
  return value;
}

const isText = (node: DefaultTreeAdapterTypes.ChildNode) => node.nodeName === '#text';
const isBlank = (tree: Tree) => typeof tree === 'string' && !tree.trim();

// Parsed HTML as plain nodes. `image` turns an image's attributes into a node, or into
// nothing; an element left empty by that goes too, and so does a figure left with a caption.
function toTrees(
  nodes: DefaultTreeAdapterTypes.ChildNode[],
  image: (attrs: Attrs) => Tree | undefined,
): Tree[] {
  return nodes.flatMap((node): Tree[] => {
    if ('value' in node && isText(node)) return [node.value];
    if (!('attrs' in node) || DROPPED.has(node.tagName)) return [];
    if (!TAGS.has(node.tagName)) return toTrees(node.childNodes, image);
    // A task list's box is the only control Markdown makes.
    const type = node.attrs.find(({ name }) => name === 'type')?.value;
    if (node.tagName === 'input' && type !== 'checkbox') return [];
    const a = Object.fromEntries(
      node.attrs.flatMap(({ name, value }) => {
        const kept = allowed(name, value);
        return kept === undefined ? [] : [[name, kept]];
      }),
    );
    if (node.tagName === 'img') {
      const found = image(a);
      return found === undefined ? [] : [found];
    }
    const c = toTrees(node.childNodes, image);
    if (c.every(isBlank) && node.childNodes.some((kid) => !isText(kid))) return [];
    const captionOnly = c.every((kid) => isBlank(kid) || (typeof kid !== 'string' && kid.t === 'figcaption'));
    if (node.tagName === 'figure' && captionOnly) return [];
    return [Object.keys(a).length ? { t: node.tagName, a, c } : { t: node.tagName, c }];
  });
}

const renderer = createMarkdownProcessor(markdown);

// Markdown as the post pages render it, except that an image keeps its written address: Astro
// puts in the resized files' later, as it builds the page.
export async function renderPost(text: string): Promise<string> {
  return (await (await renderer).render(text.trim())).code;
}

// Rendered HTML with its images bare, for comparing: Astro resizes the page's.
export function withoutImages(html: string): string {
  const root = parseFragment(html);
  const strip = (nodes: DefaultTreeAdapterTypes.ChildNode[]): void => {
    for (const node of nodes) {
      if (!('attrs' in node)) continue;
      if (node.tagName === 'img') node.attrs = [];
      strip(node.childNodes);
    }
  };
  strip(root.childNodes);
  return serialize(root);
}

// The addresses of the images in rendered HTML, in page order.
function imagesIn(html: string): string[] {
  const found: string[] = [];
  toTrees(parseFragment(html).childNodes, ({ src }) => {
    found.push(src);
    return undefined;
  });
  return found;
}

// The player's data for a post with this body. An old version may name an image the site does
// not have, so it keeps only those the published post shows too, by their place in it (`n`):
// the browser copies them from the page, which has the resized files.
export async function buildPlayback(id: string, body: string, history: History): Promise<Playback> {
  try {
    const images = imagesIn(await renderPost(body));
    const blocks: Tree[] = [];
    const known = new Map<string, number>();
    const cut = async (text: string) => {
      const used = new Map<string, number>();
      const trees = toTrees(parseFragment(await renderPost(text)).childNodes, ({ src }) => {
        // A picture shown twice is its first showing, then its second.
        const places = images.flatMap((one, place) => (one === src ? [place] : []));
        const time = used.get(src) ?? 0;
        used.set(src, time + 1);
        const n = places[time] ?? places.at(-1) ?? -1;
        return n < 0 ? undefined : { t: 'img', a: { n: String(n) } };
      });
      return trees.map((tree) => {
        const key = JSON.stringify(tree);
        if (!known.has(key)) known.set(key, blocks.push(tree) - 1);
        return known.get(key)!;
      });
    };

    const texts = replay(history);
    const versions: Playback['versions'] = [];
    for (const [i, { date, label, title: titled }] of history.versions.entries()) {
      const parts = titled ? texts[i].match(/^(.*?)(?:\n[^\S\n]*\n(.*))?$/s) : null;
      versions.push({
        date: day(date, `version ${i + 1}`),
        label: label ? smartQuotes(label) : undefined,
        title: parts ? smartQuotes(parts[1].replace(/\s+/g, ' ').trim()) : undefined,
        blocks: await cut(parts ? (parts[2] ?? '') : texts[i]),
      });
    }
    const before: Playback['before'] = [];
    for (const [i, note] of (history.before ?? []).entries()) {
      if (typeof note.text !== 'string' || !note.text.trim()) {
        throw new Error(`note ${i + 1} has no text`);
      }
      before.push({ date: day(note.date, `note ${i + 1}`), blocks: await cut(note.text) });
    }
    return { blocks, before, versions };
  } catch (error) {
    const reason = (error as Error).message;
    throw new Error(`src/playback/${id}.json does not play: ${reason}.`, { cause: error });
  }
}
