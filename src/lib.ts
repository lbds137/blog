import { retext } from 'retext';
import retextSmartypants from 'retext-smartypants';

// Prefixes a site-relative path with the project-site base (/blog/).
export function url(path = ''): string {
  return `${import.meta.env.BASE_URL.replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
}

export function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

const ORDINALS = new Intl.PluralRules('en-US', { type: 'ordinal' });
const SUFFIXES: Record<string, string> = { one: 'st', two: 'nd', few: 'rd', other: 'th' };

// "Tuesday the 29th": a post's date under its month's label, which gives the month and year.
export function formatDay(date: Date): string {
  const weekday = date.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const day = date.getUTCDate();
  return `${weekday} the ${day}${SUFFIXES[ORDINALS.select(day)]}`;
}

interface Dated {
  data: { date: Date };
}

// The index's years and the months in them, in the order the posts come in.
export function groupByMonth<T extends Dated>(
  posts: T[],
): { year: number; months: { month: string; posts: T[] }[] }[] {
  const years = new Map<number, Map<string, T[]>>();
  for (const post of posts) {
    const { date } = post.data;
    const year = date.getUTCFullYear();
    const month = date.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
    const months = years.get(year) ?? new Map<string, T[]>();
    years.set(year, months);
    months.set(month, [...(months.get(month) ?? []), post]);
  }
  return [...years].map(([year, months]) => ({
    year,
    months: [...months].map(([month, inMonth]) => ({ month, posts: inMonth })),
  }));
}

// A tag's address part: "time capsule" is at tags/time-capsule/.
export function tagSlug(tag: string): string {
  return tag
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
}

export function tagUrl(tag: string): string {
  return url(`tags/${tagSlug(tag)}/`);
}

export function postCount(count: number): string {
  return `${count} ${count === 1 ? 'post' : 'posts'}`;
}

// Every tag in use, in alphabetical order, with its posts. Two spellings of one tag would share
// an address and lose posts from it, so they stop the build.
export function groupByTag<T extends { data: { tags: string[] } }>(
  posts: T[],
): { tag: string; slug: string; posts: T[] }[] {
  const bySlug = new Map<string, { tag: string; slug: string; posts: T[] }>();
  for (const post of posts) {
    for (const tag of new Set(post.data.tags)) {
      const slug = tagSlug(tag);
      if (!slug) throw new Error(`The tag "${tag}" has no letters or digits to make an address of.`);
      const group = bySlug.get(slug) ?? { tag, slug, posts: [] };
      if (group.tag !== tag) {
        throw new Error(`The tags "${group.tag}" and "${tag}" are one tag spelled two ways: pick one.`);
      }
      group.posts.push(post);
      bySlug.set(slug, group);
    }
  }
  return [...bySlug.values()].sort((a, b) => a.tag.localeCompare(b.tag, 'en'));
}

// A link target, allowing one level of parentheses inside it (Wikipedia's `Foo_(bar)`).
const TARGET = String.raw`\((?:[^()]|\([^()]*\))*\)`;
const IMAGE = new RegExp(String.raw`!\[[^\]]*\]${TARGET}`, 'g');
const LINK = new RegExp(String.raw`\[([^\]]*)\]${TARGET}`, 'g');

function plainText(markdown: string): string {
  return markdown
    .replace(IMAGE, '')
    .replace(LINK, '$1')
    .replace(/^[>\s]*(?:#+|[-*+]|\d+\.)?\s+/gm, '')
    // Emphasis and code markers in pairs, so `snake_case` and `2*3` keep theirs.
    .replace(/(?<![\w*`])(\*\*|__|\*|_|`)(\S(?:.*?\S)?)\1(?![\w*`])/g, '$2')
    .replace(/\\(.)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

// A post's first paragraph with text in it, as plain text cut at a word boundary.
export function excerpt(body: string, max: number): string {
  const text = body.split(/\n\s*\n/).map(plainText).find((p) => p) ?? '';
  if (text.length <= max) return text;
  const cut = text.lastIndexOf(' ', max);
  return `${text.slice(0, cut > 0 ? cut : max).replace(/[,;:.]$/, '')}…`;
}

// Curly quotes, dashes and ellipses for front-matter text, by the same library and defaults
// Astro's Markdown uses (retext-smartypants), so it matches the post body.
const smartypants = retext().use(retextSmartypants);
export function smartQuotes(text: string): string {
  return String(smartypants.processSync(text));
}

// A post's title as every page, preview, card and the feed show it: curled like the body.
export function postTitle(post: { data: { title: string } }): string {
  return smartQuotes(post.data.title);
}

// The post's own front-matter description, trimmed and curled; undefined when it has none (or
// only whitespace). The index list shows just this; postDescription builds on it.
export function frontMatterDescription(post: {
  data: { description?: string };
}): string | undefined {
  const text = post.data.description?.trim();
  return text ? smartQuotes(text) : undefined;
}

// A post's summary for link previews, its Open Graph card and the feed: the front-matter
// description, else the opening excerpt (cut at `max`). One function, so they share the source
// and the curling; only the excerpt's length differs (the feed passes 300).
export function postDescription(
  post: { data: { description?: string }; body?: string },
  max = 160,
): string | undefined {
  const fromBody = excerpt(post.body ?? '', max);
  return frontMatterDescription(post) ?? (fromBody ? smartQuotes(fromBody) : undefined);
}

// Average adult silent reading speed for English non-fiction, in words per minute, from Brysbaert's meta-analysis.
const WORDS_PER_MINUTE = 238;

// Estimated whole minutes to read a post's body, at least 1. Counts the words a reader sees:
// link targets, captions, images and HTML tags are left out.
export function readingMinutes(body = ''): number {
  const text = plainText(body.replace(/<!--[\s\S]*?-->|<\/?[a-z][^>]*>/gi, ' '));
  const words = text.split(' ').filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

// Fewer sections than this and a post gets no list of them.
const LISTED_SECTIONS = 5;

// The headings in a post's "In this post" list: its h2s, or none when there are too few.
export function sectionList<T extends { depth: number }>(headings: T[]): T[] {
  const sections = headings.filter((heading) => heading.depth === 2);
  return sections.length >= LISTED_SECTIONS ? sections : [];
}
