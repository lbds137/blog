// Opens a post's still links (a[data-still]) in the dialog from Lightbox.astro.
const dialog = document.querySelector<HTMLDialogElement>('dialog.lightbox')!;
const find = <T extends HTMLElement>(name: string) => dialog.querySelector<T>(name)!;
const stage = find('.lightbox-stage');
const img = find<HTMLImageElement>('img');
const error = find('.lightbox-error');
const caption = find('.lightbox-caption');
const count = find('.lightbox-count');
const prev = find('.lightbox-prev');
const next = find('.lightbox-next');
const links = [...document.querySelectorAll<HTMLAnchorElement>('a[data-still]')];
let index = 0;
let opener: HTMLElement | undefined;
let pressed: EventTarget | null = null;

for (const link of links) {
  link.setAttribute('aria-haspopup', 'dialog');
  // The caption: a tooltip as well only for readers without this script.
  link.dataset.caption = link.title;
  link.removeAttribute('title');
}

function show(i: number) {
  index = (i + links.length) % links.length;
  const link = links[index];
  const text = link.dataset.caption!;
  error.hidden = true;
  error.querySelector('a')!.href = link.href;
  img.hidden = false;
  // Invisible until loaded, when the picture's proportions are known.
  img.classList.add('loading');
  img.alt = text || link.textContent.trim();
  img.src = link.href;
  count.textContent = links.length > 1 ? `${index + 1} of ${links.length}` : '';
  // One live region says both; the count in it is for screen readers alone.
  const said = document.createElement('span');
  said.className = 'sr-only';
  said.textContent = count.textContent && `${count.textContent}. `;
  caption.replaceChildren(said, text);
}

img.addEventListener('load', () => {
  img.style.setProperty('--ratio', String(img.naturalWidth / img.naturalHeight));
  img.classList.remove('loading');
  // The ones on either side, so that they're there when asked for.
  for (const i of [index - 1, index + 1]) {
    new Image().src = links[(i + links.length) % links.length].href;
  }
});
img.addEventListener('error', () => {
  img.hidden = true;
  error.hidden = false;
});

document.addEventListener('click', (event) => {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-still]');
  if (!link || event.button !== 0) return;
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  opener = link;
  show(links.indexOf(link));
  dialog.showModal();
});

prev.hidden = next.hidden = links.length < 2;
prev.addEventListener('click', () => show(index - 1));
next.addEventListener('click', () => show(index + 1));
find('.lightbox-close').addEventListener('click', () => dialog.close());

dialog.addEventListener('keydown', (event) => {
  if (links.length < 2 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!step) return;
  event.preventDefault();
  show(index + step);
});

// One finger sideways: left for the next still, right for the previous. The picture follows the
// finger, then slides off as the other comes in, or back when the drag was short.
const SWIPE = 40; // px, the shortest that counts
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let from: { x: number; y: number } | undefined;
let dragging = false;
let across = 0;
let leaving: HTMLElement | undefined; // the last picture, on its way out

function endSwipe() {
  from = undefined;
  dragging = false;
  across = 0;
  img.style.translate = '';
  img.getAnimations().forEach((animation) => animation.cancel());
  leaving?.remove();
  leaving = undefined;
}

const slide = (el: HTMLElement, start: number, end: number) =>
  el.animate(
    { translate: [`${start}px`, `${end}px`] },
    { duration: reduced.matches ? 0 : 220, easing: 'ease-out', fill: 'forwards' },
  );

// In a zoomed-in page a drag moves the page, as it does everywhere else.
const zoomed = () => (visualViewport?.scale ?? 1) > 1.01;
const setTouchAction = () => {
  stage.style.touchAction = zoomed() ? 'auto' : '';
};
setTouchAction();
visualViewport?.addEventListener('resize', setTouchAction);

stage.addEventListener('touchstart', (event) => {
  endSwipe();
  if (links.length < 2 || event.touches.length > 1 || zoomed()) return;
  from = { x: event.touches[0].clientX, y: event.touches[0].clientY };
}, { passive: true });
stage.addEventListener('touchmove', (event) => {
  if (!from) return;
  const { clientX: x, clientY: y } = event.touches[0];
  if (!dragging) {
    if (Math.abs(x - from.x) <= Math.abs(y - from.y)) return;
    // Counted from here: the browser holds back a touch's first few pixels, and the picture
    // would jump by them.
    dragging = true;
    from.x = x;
  }
  across = x - from.x;
  img.style.translate = `${across}px`;
}, { passive: true });
stage.addEventListener('touchend', () => {
  const by = across;
  const old = img.cloneNode() as HTMLElement;
  endSwipe();
  if (!by) return;
  if (Math.abs(by) < SWIPE) {
    slide(img, by, 0);
    return;
  }
  const width = Math.sign(by) * stage.clientWidth;
  leaving = old;
  leaving.classList.add('leaving');
  leaving.setAttribute('aria-hidden', 'true');
  stage.append(leaving);
  slide(leaving, by, width).onfinish = () => old.remove();
  show(index - Math.sign(by));
  slide(img, by - width, 0);
});
stage.addEventListener('touchcancel', endSwipe);
dialog.addEventListener('close', endSwipe);

// The backdrop is whatever isn't the picture, the caption or a control. The press has to start
// there too, so a drag that leaves the picture doesn't close it.
const isBackdrop = (el: EventTarget | null) =>
  el === dialog || el === stage || (el instanceof Element && el.parentElement === dialog);
dialog.addEventListener('pointerdown', (event) => {
  pressed = event.target;
});
dialog.addEventListener('click', (event) => {
  if (isBackdrop(event.target) && isBackdrop(pressed)) dialog.close();
});

dialog.addEventListener('close', () => {
  pressed = null;
  opener?.focus({ preventScroll: true });
});

// Makes this file a module, with names of its own.
export {};
