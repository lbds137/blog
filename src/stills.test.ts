import type { Element, Root } from 'hast';
import { describe, expect, it } from 'vitest';
import { rehypeStills } from './stills';

function run(properties: Element['properties'], base = '/blog') {
  const a: Element = { type: 'element', tagName: 'a', properties, children: [] };
  const tree: Root = { type: 'root', children: [a] };
  const file: Parameters<ReturnType<typeof rehypeStills>>[1] = { data: {} };
  rehypeStills({ base })(tree, file);
  return { properties: a.properties, data: file.data };
}

const href = '/blog/stills/a-post/frame.jpg';

describe('rehypeStills', () => {
  it('marks a still link and keeps its title, the caption', () => {
    const { properties, data } = run({ href, title: 'A caption' });
    expect(properties).toEqual({
      href,
      className: ['still'],
      dataStill: '',
      title: 'A caption',
    });
    expect(data.astro).toEqual({ frontmatter: { hasStills: true } });
  });

  it('marks a link with no title, without a caption', () => {
    expect(run({ href }).properties).toEqual({ href, className: ['still'], dataStill: '' });
  });

  it('takes a file name Markdown had to percent-encode', () => {
    const written = '/stills/a-post/caf%C3%A9%20door.jpg';
    expect(run({ href: written }).properties).toEqual({
      href: `/blog${written}`,
      className: ['still'],
      dataStill: '',
    });
  });

  it('keeps the classes a link already has', () => {
    expect(run({ href, className: ['x'] }).properties.className).toEqual(['x', 'still']);
  });

  it('takes the base with or without its trailing slash, and any image extension', () => {
    expect(run({ href: '/blog/stills/p/a.WEBP' }, '/blog/').properties.dataStill).toBe('');
  });

  it.each(['/blog', '/blog/'])('puts the base (%s) in front of a link written without it', (base) => {
    const { properties, data } = run({ href: '/stills/a-post/frame.jpg', title: 'A caption' }, base);
    expect(properties).toEqual({
      href,
      className: ['still'],
      dataStill: '',
      title: 'A caption',
    });
    expect(data.astro).toEqual({ frontmatter: { hasStills: true } });
  });

  it.each([
    'https://example.com/blog/stills/p/a.jpg',
    '//example.com/blog/stills/p/a.jpg',
    '/blog/stills/../a.jpg',
    '/blog/stills/p/%2e%2e/%2E%2E/a.jpg',
    '/blog/stills/p/a.jpg?x=1',
    '/blog/stills/p/notes.html',
    '/blog/other/a.jpg',
    '/stills/../a.jpg',
    '/stills/p/notes.html',
    '/stillsome/p/a.jpg',
  ])('leaves %s alone', (other) => {
    const { properties, data } = run({ href: other, title: 't' });
    expect(properties).toEqual({ href: other, title: 't' });
    expect(data.astro).toBeUndefined();
  });
});
