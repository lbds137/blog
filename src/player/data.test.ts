import { type DefaultTreeAdapterTypes, parseFragment, serialize } from 'parse5';
import { describe, expect, it } from 'vitest';
import { buildPlayback, type History, historyOf, renderPost, replay } from './data';
import { type Tree, treeAt } from './model';
import { schedule } from './schedule';

const tokens = (text: string) => text.match(/\s*\S+\s*/g) ?? [];

// A history of whole texts: each version takes out all of the one before.
function historyFrom(texts: string[]): History {
  return {
    versions: texts.map((text, i) => ({
      date: `2031-03-0${i + 1}`,
      title: true,
      edits: [{ at: 0, delete: i ? tokens(texts[i - 1]).length : 0, insert: tokens(text) }],
    })),
  };
}

const ARTICLE = `Low note over the *water*,
cups on the **shelf** reply;
"home", says [the horn](https://example.com/horn "A horn").

## What the boat carries

- mail, in a *red **canvas*** sack
- flour
    - and oil

> The sea is only a road -- nothing more.

![The ferry](./ferry.png "The four o'clock boat")

Look at [the hill](/stills/a-post/hill.jpg "The hill"), then go home...`;

describe('the end of a playback', () => {
  it('is the article as the page renders it', async () => {
    const history = historyFrom([
      'Notes\n\nLow note over the water.\n\n![A sketch](./never-kept.png)',
      'Notes on a ferry\n\nLow note over the *water*,\ncups reply.\n\n- mail, in a sack\n- one goat\n\n> A road.',
      `The Horn\n\n${ARTICLE.replace('go home...', 'stay.')}`,
    ]);
    const { blocks, versions } = await buildPlayback('made-up', ARTICLE, history);
    const article = await renderPost(ARTICLE);
    for (const tag of ['<br>', '<em>', '<strong>', '<a href', '<h2', '<ul>', '<blockquote>', '<img']) {
      expect(article).toContain(tag);
    }

    // The page's own nodes, as the browser reads them.
    const page = (nodes: DefaultTreeAdapterTypes.ChildNode[]): Tree[] =>
      nodes.map((node) => {
        if ('value' in node) return node.value;
        if (!('attrs' in node)) throw new Error(node.nodeName);
        const a = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
        return { t: node.tagName, ...(node.attrs.length ? { a } : {}), c: page(node.childNodes) };
      });
    const steps = schedule([
      ...versions.map((v) => ({ title: v.title!, blocks: v.blocks.map((n) => blocks[n]) })),
      { title: 'The Horn', blocks: page(parseFragment(article).childNodes) },
    ]);

    const html = (trees: Tree[]): string =>
      trees
        .map((tree) => {
          if (typeof tree === 'string') return tree.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
          const attrs = Object.entries(tree.a ?? {}).map(([k, v]) => ` ${k}="${v.replaceAll('"', '&quot;')}"`);
          const open = `<${tree.t}${attrs.join('')}>`;
          return ['img', 'br', 'hr'].includes(tree.t) ? open : `${open}${html(tree.c ?? [])}</${tree.t}>`;
        })
        .join('');
    // Only the space between blocks, which shows nowhere, may differ.
    const tight = (text: string) =>
      serialize(parseFragment(text)).replace(
        /\s*(<\/?(?:p|h2|ul|li|blockquote|figure|figcaption)\b[^>]*>)\s*/g,
        '$1',
      );

    const last = steps.at(-1)!;
    const at = (t: number, done = false) => treeAt(last.blocks, { t, done });
    expect(html(at(last.length, true).slice(0, 1))).toBe('<h1>The Horn</h1>');
    expect(tight(html(at(last.length, true).slice(1)))).toBe(tight(article));
    // By typing alone, too, without the step being declared over; and from somewhere else.
    expect(tight(html(at(last.length).slice(1)))).toBe(tight(article));
    expect(tight(html(at(0).slice(1)))).not.toBe(tight(article));
  });
});

describe('buildPlayback', () => {
  const build = (text: string, body = '') => buildPlayback('made-up', body, historyFrom([text]));

  it('takes the title off the text and curls it as the page does', async () => {
    const { versions } = await build("The Baker's Bell\n\nIt rings.");
    expect(versions[0].title).toBe('The Baker’s Bell');
    expect(versions[0].date).toBe('March 1, 2031');
  });

  it('drops an image the post does not show, with whatever held only it', async () => {
    const { blocks } = await build(
      'T\n\n![x](./gone.png "Its caption")\n\n[![x](./gone.png)](https://example.com)\n\nText.',
    );
    expect(blocks.filter((b) => typeof b !== 'string')).toEqual([{ t: 'p', c: ['Text.'] }]);
  });

  it('names a kept image by its place in the post', async () => {
    const { blocks } = await build('T\n\n![old words](./b.png)', '![a](./a.png)\n\n![b](./b.png)');
    expect(blocks).toEqual([{ t: 'p', c: [{ t: 'img', a: { n: '1' } }] }]);
  });

  it('leaves out scripts and handlers an old version held', async () => {
    const { blocks } = await build('T\n\n<p onclick="x()">Hi</p><script>alert(1)</script><!-- a note -->');
    expect(JSON.stringify(blocks)).toContain('Hi');
    expect(JSON.stringify(blocks)).not.toMatch(/onclick|alert|a note/);
  });

  it('gives a still link its base, in old versions as in the post', async () => {
    const { blocks } = await build('T\n\n[one](/stills/p/a.jpg) [two](/blog/stills/p/b.jpg)');
    expect(JSON.stringify(blocks)).toContain('"href":"/blog/stills/p/a.jpg"');
    expect(JSON.stringify(blocks)).toContain('"href":"/blog/stills/p/b.jpg"');
  });
});

describe('the data file', () => {
  it('replays each edit on the text as the edits before it left it', () => {
    const versions = [
      { date: '2031-03-01', edits: [{ at: 0, delete: 0, insert: ['one ', 'two ', 'three'] }] },
      {
        date: '2031-03-02',
        edits: [
          { at: 0, delete: 1, insert: ['zero ', 'and '] },
          { at: 3, delete: 1, insert: [] },
        ],
      },
    ];
    expect(replay({ versions })).toEqual(['one two three', 'zero and two ']);
  });

  it('is asked for by name when it is missing', async () => {
    await expect(historyOf('a-post', { '../playback/other.json': async () => ({}) })).rejects.toThrow(
      'The post "a-post" says "playback: true", but src/playback/a-post.json does not exist.',
    );
  });

  const date = '2031-03-01';
  it.each<[string, unknown]>([
    ['it has no versions', { versions: [] }],
    ['version 1 has no list of edits', { versions: [{ date }] }],
    [
      'version 1, edit 1 is malformed',
      { versions: [{ date, edits: [{ at: -1, delete: 0, insert: [] }] }] },
    ],
    [
      'version 1, edit 1 reaches past the end of the text (0 words)',
      { versions: [{ date, edits: [{ at: 0, delete: 2, insert: ['x'] }] }] },
    ],
    ['version 1 has no readable date', { versions: [{ date: 'soon', edits: [] }] }],
  ])('stops the build when %s', async (reason, history) => {
    await expect(buildPlayback('a-post', '', history as History)).rejects.toThrow(
      `src/playback/a-post.json does not play: ${reason}.`,
    );
  });
});
