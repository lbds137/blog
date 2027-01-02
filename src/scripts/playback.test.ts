// @vitest-environment happy-dom
// Opening and closing the player, and the browser's history around it. happy-dom has no layout,
// so nothing here is about where things are.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Playback } from '../player/data.ts';

// The published post: one paragraph with a link to a still, as the build writes it.
const LINK = { href: '/blog/stills/p/door.jpg', title: 'A red door', class: 'still', 'data-still': '' };
const DATA: Playback = {
  blocks: [
    { t: 'p', c: ['A first draft.'] },
    { t: 'p', c: ['See ', { t: 'a', a: LINK, c: ['the door'] }, '.'] },
  ],
  before: [],
  versions: [
    { date: 'March 1, 2031', blocks: [0] },
    { date: 'March 2, 2031', blocks: [1] },
  ],
};

const PAGE = `
  <article>
    <h1>A title</h1>
    <p class="post-meta"><time>March 3, 2031</time></p>
    <div class="playback-intro"><button class="playback-start" data-src="/playback.json">Watch</button
      ><span class="playback-problem"></span></div>
    <div class="post-body"><p>See <a href="/blog/stills/p/door.jpg" title="A red door" class="still" data-still="">the door</a>.</p></div>
  </article>
  <div class="playback-bar" hidden>
    <p class="playback-status"></p>
    <div class="playback-lengths" hidden><button data-length="quick">Quick <span></span></button
      ><button data-length="full">Full <span></span></button></div>
    <input type="range" class="playback-slider">
    <button class="playback-previous"></button><button class="playback-play"></button>
    <button class="playback-next"></button><label><select class="playback-speed"><option>0.25</option><option selected>1</option></select></label>
    <button class="playback-follow" hidden></button><button class="playback-close"></button>
  </div>
  <dialog class="lightbox">
    <span class="lightbox-count"></span><button class="lightbox-close"></button>
    <div class="lightbox-stage"><img alt=""><p class="lightbox-error"><a href="">Open</a></p></div>
    <button class="lightbox-prev"></button><p class="lightbox-caption"></p><button class="lightbox-next"></button>
  </dialog>`;

const find = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector(selector) as unknown as T;
const bar = () => find('.playback-bar');
const opener = () => find<HTMLButtonElement>('.playback-start');

async function player({ lightboxFirst = false, updated = '' } = {}) {
  document.body.innerHTML = PAGE;
  if (updated) find('.post-meta').insertAdjacentHTML('beforeend', `<time class="updated">${updated}</time>`);
  const body = find('.post-body');
  if (lightboxFirst) await import('./lightbox.ts');
  await import('./playback.ts');
  return { body };
}

async function open() {
  opener().click();
  await vi.waitFor(() => expect(bar().hidden).toBe(false));
}

function expectClosed(body: Element) {
  expect(bar().hidden).toBe(true);
  expect(find('.post-body')).toBe(body);
  expect(document.documentElement.classList.contains('playback-open')).toBe(false);
  expect(document.activeElement).toBe(opener());
}

beforeEach(() => {
  // Each test gets a player of its own, at a history entry of its own.
  vi.resetModules();
  history.pushState(null, '');
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(DATA)));
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('visualViewport', undefined); // happy-dom has none; the lightbox asks
});
// Closed, so that an earlier test's player has nothing left to answer to.
afterEach(async () => {
  find<HTMLButtonElement>('.playback-close').click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  vi.unstubAllGlobals();
});

describe('opening the player', () => {
  it('puts the playing text in the post’s place, under an entry of its own in the history', async () => {
    const { body } = await player();
    const entries = history.length;
    await open();
    expect(body.isConnected).toBe(false);
    expect(find('.post-body').classList.contains('playback-text')).toBe(true);
    expect(history.state).toEqual({ playback: true });
    expect(history.length).toBe(entries + 1);
    expect(document.activeElement).toBe(find('.playback-play'));
  });

  it('says so when the history does not load, and leaves the post', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    const { body } = await player();
    opener().click();
    await vi.waitFor(() => expect(find('.playback-problem').textContent).toContain('didn’t load'));
    expect(bar().hidden).toBe(true);
    expect(find('.post-body')).toBe(body);
  });

  it.each([false, true])(
    'ends on the last version when that is the post, lightbox script first: %s',
    async (lightboxFirst) => {
      await player({ lightboxFirst });
      await open();
      // A link that read differently here would add "The published post" as one more step.
      expect(find<HTMLInputElement>('.playback-slider').max).toBe('2');
    },
  );
});

describe('the end', () => {
  const toTheEnd = async () => {
    await open();
    while (find('.playback-next').ariaDisabled !== 'true') find('.playback-next').click();
    return find('.playback-status').textContent;
  };

  it('gives the day the post was published', async () => {
    await player();
    expect(await toTheEnd()).toBe('The end: the post as published, March 3, 2031');
  });

  it('gives the day it was updated, when it was', async () => {
    await player({ updated: 'March 9, 2031' });
    expect(await toTheEnd()).toBe('The end: the post as updated, March 9, 2031');
  });
});

describe('the two lengths', () => {
  const button = (length: string) => find<HTMLButtonElement>(`[data-length="${length}"]`);
  const minutes = (length: string) => Number(button(length).textContent!.match(/(\d+) min/)![1]);
  // The same small change back and forth, often enough to need more than Quick's time.
  const openLong = async () => {
    const versions = Array.from({ length: 201 }, (_, i) => ({ date: 'March 1, 2031', blocks: [i % 2] }));
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ...DATA, versions })));
    await player();
    await open();
    expect(find('.playback-lengths').hidden).toBe(false);
  };

  it('are not offered when they would be about the same', async () => {
    await player();
    await open();
    expect(find('.playback-lengths').hidden).toBe(true);
  });

  it('say how long each takes, and changing them keeps the version', async () => {
    await openLong();
    expect(button('quick').ariaPressed).toBe('true');
    expect(button('quick').textContent).toBe('Quick 3 min');
    expect(minutes('full')).toBeGreaterThan(5);

    const slider = find<HTMLInputElement>('.playback-slider');
    slider.value = '40';
    slider.dispatchEvent(new Event('input'));
    button('full').click();
    expect(button('full').ariaPressed).toBe('true');
    expect(button('quick').ariaPressed).toBe('false');
    expect(slider.value).toBe('40');
    expect(find('.playback-status').textContent).toContain('Version 40 of');
  });

  it('say how long each takes at the chosen speed', async () => {
    await openLong();
    const full = minutes('full');
    const speed = find<HTMLSelectElement>('.playback-speed');
    speed.value = '0.25';
    speed.dispatchEvent(new Event('change'));
    expect(minutes('quick')).toBe(11);
    expect(minutes('full') / full).toBeCloseTo(4, 0);
  });

  it('can be changed at the end, which stays the end', async () => {
    await openLong();
    const slider = find<HTMLInputElement>('.playback-slider');
    slider.value = slider.max;
    slider.dispatchEvent(new Event('input'));
    find('.playback-next').click();
    const end = 'The end: the post as published, March 3, 2031';
    expect(find('.playback-status').textContent).toBe(end);
    for (const length of ['full', 'quick']) {
      button(length).click();
      expect(find('.playback-status').textContent).toBe(end);
      expect(find('.playback-next').ariaDisabled).toBe('true');
    }
  });
});

describe('closing the player', () => {
  it.each<[string, () => void]>([
    ['the Close button', () => find<HTMLButtonElement>('.playback-close').click()],
    ['Escape', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
  ])('by %s puts the post back and leaves the history entry', async (_, close) => {
    const { body } = await player();
    await open();
    const back = vi.spyOn(history, 'back');
    close();
    expectClosed(body);
    expect(back).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(history.state?.playback).toBeFalsy());
    back.mockRestore();
  });

  it('happens on the browser’s back button, without going back a second time', async () => {
    const { body } = await player();
    await open();
    const back = vi.spyOn(history, 'back');
    history.go(-1);
    await vi.waitFor(() => expect(bar().hidden).toBe(true));
    expectClosed(body);
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
  });

  it('opens again afterwards', async () => {
    await player();
    await open();
    find<HTMLButtonElement>('.playback-close').click();
    await open();
    expect(history.state).toEqual({ playback: true });
  });
});

describe('a page come back to with the player’s entry still current', () => {
  it('starts closed, and forgets that it was open', async () => {
    history.replaceState({ playback: true, other: 1 }, '');
    await player();
    expect(bar().hidden).toBe(true);
    expect(history.state).toEqual({ other: 1 });
  });
});
