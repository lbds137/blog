// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest';

const still = (name: string, caption: string) =>
  `<a href="/blog/stills/p/${name}.jpg" title="${caption}" class="still" data-still="">${name}</a>`;

const find = <T extends Element>(selector: string) => document.querySelector(selector) as unknown as T;

describe('the lightbox', () => {
  beforeAll(async () => {
    document.body.innerHTML = `
      <p>${still('door', 'A red door')} and ${still('hill', 'A green hill')}</p>
      <dialog class="lightbox">
        <span class="lightbox-count"></span><button class="lightbox-close"></button>
        <div class="lightbox-stage"><img alt=""><p class="lightbox-error" hidden><a href="">Open</a></p></div>
        <button class="lightbox-prev"></button><p class="lightbox-caption"></p><button class="lightbox-next"></button>
      </dialog>`;
    vi.stubGlobal('visualViewport', undefined); // happy-dom has none
    await import('./lightbox.ts');
  });

  it('moves each caption off the tooltip and says the link opens a dialog', () => {
    const links = [...document.querySelectorAll('a[data-still]')];
    expect(links.map((link) => link.getAttribute('title'))).toEqual([null, null]);
    expect(links.map((link) => link.getAttribute('data-caption'))).toEqual(['A red door', 'A green hill']);
    expect(links.map((link) => link.getAttribute('aria-haspopup'))).toEqual(['dialog', 'dialog']);
  });

  it('shows the moved caption with the picture, and gives the focus back on closing', () => {
    const [first] = document.querySelectorAll<HTMLAnchorElement>('a[data-still]');
    const dialog = find<HTMLDialogElement>('dialog');
    first.click();
    expect(dialog.open).toBe(true);
    expect(find<HTMLImageElement>('dialog img').alt).toBe('A red door');
    expect(find('.lightbox-caption').textContent).toBe('1 of 2. A red door');
    find<HTMLButtonElement>('.lightbox-next').click();
    expect(find('.lightbox-caption').textContent).toBe('2 of 2. A green hill');
    find<HTMLButtonElement>('.lightbox-close').click();
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(first);
  });
});
