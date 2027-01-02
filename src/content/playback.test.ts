import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type History, replay } from '../player/data.ts';

// A post edited after its edit history was made needs the edit there too, as one more version.
// Vitest runs from the repo root.
const posts = 'src/content/posts';

// A post's file as the history tool reads it: the title, a blank line, the text.
function read(file: string) {
  const [, front, body] = file.match(/^---\n(.*?)\n---\n(.*)$/s)!;
  const field = (name: string) => front.match(new RegExp(`^${name}: *(.*?) *$`, 'm'))?.[1];
  const title = field('title')!;
  return {
    playback: field('playback') === 'true',
    date: field('date')!.slice(0, 10),
    updated: field('updated')?.slice(0, 10),
    text: `${title.startsWith('"') ? JSON.parse(title) : title}\n\n${body.trim()}`,
  };
}

const played = readdirSync(posts)
  .filter((name) => name.endsWith('.md'))
  .map((name) => ({ id: name.slice(0, -3), ...read(readFileSync(`${posts}/${name}`, 'utf8')) }))
  .filter(({ playback }) => playback);

describe('a post with an edit history', () => {
  it('is found', () => {
    expect(played).not.toEqual([]);
  });

  it.each(played)('$id: the last version is the post, and its day is on the page', (post) => {
    const file = `src/playback/${post.id}.json`;
    const history: History = JSON.parse(readFileSync(file, 'utf8'));
    expect(
      replay(history).at(-1) === post.text,
      `${file} does not end on the post's text: add the edit to it as a new version`,
    ).toBe(true);
    const last = history.versions.at(-1)!.date.slice(0, 10);
    expect(
      post.updated,
      `"updated" in the front matter is the last version's day when that is after "date"`,
    ).toBe(last > post.date ? last : undefined);
  });
});
