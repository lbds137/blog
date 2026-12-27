import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Vitest runs from the repo root. Posts write `/stills/...` or `/blog/stills/...`.
const posts = 'src/content/posts';
const links = (markdown: string) =>
  [...markdown.matchAll(/\]\((?:\/blog)?(\/stills\/[^\s)]+)/g)].map(([, path]) => decodeURI(path));
const linked = readdirSync(posts, { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.mdx?$/.test(name))
  .map((name) => ({ name, paths: links(readFileSync(`${posts}/${name}`, 'utf8')) }))
  .filter(({ paths }) => paths.length > 0);

describe('the stills posts link to', () => {
  it('finds links in both written forms', () => {
    expect(links('[a](/stills/p/a.jpg "A") [b](/blog/stills/p/b%20c.jpg)')).toEqual([
      '/stills/p/a.jpg',
      '/stills/p/b c.jpg',
    ]);
    expect(linked).not.toEqual([]);
  });

  it.each(linked)('are all in public/: $name', ({ paths }) => {
    expect(paths.filter((path) => !existsSync(`public${path}`))).toEqual([]);
  });
});
