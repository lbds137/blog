import { describe, expect, it } from 'vitest';
import {
  excerpt,
  formatDay,
  frontMatterDescription,
  groupByMonth,
  groupByTag,
  postCount,
  postDescription,
  postTitle,
  readingMinutes,
  sectionList,
  smartQuotes,
} from './lib';

describe('excerpt', () => {
  it('takes the first paragraph that has text, as plain text', () => {
    const body = '![cover](img.png)\n\nSee [the *film*](https://x.test/a_(b)) and `code`.\n\nLater.';
    expect(excerpt(body, 300)).toBe('See the film and code.');
  });

  it('strips heading, list and blockquote markers', () => {
    expect(excerpt('# Title', 300)).toBe('Title');
    expect(excerpt('- one\n- two', 300)).toBe('one two');
    expect(excerpt('1. first', 300)).toBe('first');
    expect(excerpt('> quoted', 300)).toBe('quoted');
  });

  it('unwraps strong emphasis and backslash escapes', () => {
    expect(excerpt('**bold** and __also__ and 3\\*4', 300)).toBe('bold and also and 3*4');
  });

  it('keeps markers that are not paired emphasis', () => {
    expect(excerpt('a snake_case name and 2*3', 300)).toBe('a snake_case name and 2*3');
  });

  it('cuts at a word boundary and adds an ellipsis', () => {
    expect(excerpt('one two three four', 9)).toBe('one two…');
  });

  it.each([',', '.', ';', ':'])('drops a trailing "%s" before the ellipsis', (mark) => {
    expect(excerpt(`one two${mark} three four`, 9)).toBe('one two…');
  });

  it('cuts mid-word when there is no space to cut at', () => {
    expect(excerpt('abcdefghijkl', 5)).toBe('abcde…');
  });

  it('returns short text whole', () => {
    expect(excerpt('short', 9)).toBe('short');
  });
});

describe('smartQuotes', () => {
  it('curls quotes and apostrophes', () => {
    expect(smartQuotes(`It's "here"`)).toBe('It’s “here”');
  });
});

describe('postTitle', () => {
  it('curls the front-matter title', () => {
    expect(postTitle({ data: { title: "The One Thing It Can't Do" } })).toBe(
      'The One Thing It Can’t Do',
    );
  });
});

describe('frontMatterDescription', () => {
  it('trims and curls the description', () => {
    expect(frontMatterDescription({ data: { description: `  A post's summary  ` } })).toBe(
      'A post’s summary',
    );
  });

  it('is undefined when missing or whitespace-only (never falls back to the body)', () => {
    expect(frontMatterDescription({ data: {} })).toBeUndefined();
    expect(frontMatterDescription({ data: { description: '   ' } })).toBeUndefined();
  });
});

describe('postDescription', () => {
  // 253 characters: over the 160 default, under the feed's 300.
  const longBody = `${'word '.repeat(50)}end`;

  it('prefers the front-matter description, trimmed and curled', () => {
    const post = { data: { description: `  A post's summary  ` }, body: 'ignored' };
    expect(postDescription(post)).toBe('A post’s summary');
  });

  it('falls back to the excerpt, cut at 160 by default', () => {
    expect(postDescription({ data: {}, body: longBody })).toBe(`${'word '.repeat(31)}word…`);
  });

  it('uses the given max instead (the feed passes 300, which keeps this body whole)', () => {
    expect(postDescription({ data: {}, body: longBody }, 300)).toBe(longBody);
  });

  it('returns undefined when there is no text at all', () => {
    expect(postDescription({ data: { description: '   ' }, body: '' })).toBeUndefined();
  });
});

describe('groupByMonth', () => {
  const post = (id: string, date: string) => ({ id, data: { date: new Date(date) } });

  it('groups posts by year and month, keeping their order', () => {
    const groups = groupByMonth([
      post('d', '2026-12-29'),
      post('c', '2026-12-01'),
      post('b', '2026-10-31'),
      post('a', '2025-12-31'),
    ]);
    expect(
      groups.map(({ year, months }) => [
        year,
        months.map(({ month, posts }) => [month, posts.map(({ id }) => id)]),
      ]),
    ).toEqual([
      [2026, [['December', ['d', 'c']], ['October', ['b']]]],
      [2025, [['December', ['a']]]],
    ]);
  });

  it('reads the date in UTC, so the first of a month stays in it', () => {
    const date = new Date('2026-12-01T00:00:00Z');
    expect(groupByMonth([{ data: { date } }])[0]?.months[0]?.month).toBe('December');
    expect(formatDay(date)).toBe('Tuesday the 1st');
  });

  it('gives nothing for no posts', () => {
    expect(groupByMonth([])).toEqual([]);
  });
});

describe('formatDay', () => {
  it.each([
    ['2026-12-01', 'Tuesday the 1st'],
    ['2026-12-02', 'Wednesday the 2nd'],
    ['2026-12-03', 'Thursday the 3rd'],
    ['2026-12-04', 'Friday the 4th'],
    ['2026-12-11', 'Friday the 11th'],
    ['2026-12-12', 'Saturday the 12th'],
    ['2026-12-13', 'Sunday the 13th'],
    ['2026-12-21', 'Monday the 21st'],
    ['2026-12-22', 'Tuesday the 22nd'],
    ['2026-12-23', 'Wednesday the 23rd'],
  ])('writes %s as "%s"', (date, text) => {
    expect(formatDay(new Date(date))).toBe(text);
  });
});

describe('groupByTag', () => {
  const post = (id: string, tags: string[]) => ({ id, data: { tags } });

  it('lists each tag once, alphabetically, with its posts in order', () => {
    const groups = groupByTag([
      post('c', ['film', 'time capsule']),
      post('b', []),
      post('a', ['ai', 'film', 'film']),
    ]);
    expect(groups.map(({ tag, slug, posts }) => [tag, slug, posts.map(({ id }) => id)])).toEqual([
      ['ai', 'ai', ['a']],
      ['film', 'film', ['c', 'a']],
      ['time capsule', 'time-capsule', ['c']],
    ]);
  });

  it('stops on two spellings of one tag', () => {
    expect(() => groupByTag([post('a', ['AI']), post('b', ['ai'])])).toThrow('spelled two ways');
  });

  it('stops on a tag that makes no address', () => {
    expect(() => groupByTag([post('a', ['?!'])])).toThrow('no letters or digits');
  });
});

describe('postCount', () => {
  it('says one post, but two posts', () => {
    expect([postCount(1), postCount(2)]).toEqual(['1 post', '2 posts']);
  });
});

describe('readingMinutes', () => {
  const words = (count: number) => Array(count).fill('word').join(' ');

  it('divides the words by 238 a minute and rounds', () => {
    expect(readingMinutes(words(238 * 5))).toBe(5);
    expect(readingMinutes(words(238 * 5 + 118))).toBe(5);
    expect(readingMinutes(words(238 * 5 + 120))).toBe(6);
  });

  it('is never less than a minute', () => {
    expect(readingMinutes('Two words.')).toBe(1);
    expect(readingMinutes('')).toBe(1);
    expect(readingMinutes(undefined)).toBe(1);
  });

  it('counts a link by its text, not its target or caption', () => {
    expect(readingMinutes(`[seen](/stills/a.jpg "${words(1000)}")`)).toBe(1);
  });

  it('leaves out images, HTML tags, comments and bare punctuation', () => {
    expect(readingMinutes(`![${words(1000)}](a.png)`)).toBe(1);
    expect(readingMinutes(`<img alt="${words(1000)}">`)).toBe(1);
    expect(readingMinutes(`<!-- ${words(1000)} -->`)).toBe(1);
    expect(readingMinutes('— '.repeat(1000))).toBe(1);
  });
});

describe('sectionList', () => {
  const heading = (depth: number, slug: string) => ({ depth, slug });
  const four = ['a', 'b', 'c', 'd'].map((slug) => heading(2, slug));

  it('lists nothing under five h2 headings, whatever other headings there are', () => {
    expect(sectionList([])).toEqual([]);
    expect(sectionList([...four, heading(3, 'x'), heading(1, 'y')])).toEqual([]);
  });

  it('lists the h2 headings alone, in order, from five', () => {
    const five = [...four, heading(2, 'e')];
    expect(sectionList([heading(3, 'x'), ...five, heading(3, 'y')])).toEqual(five);
  });
});
