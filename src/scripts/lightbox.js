// Opens a post's still links (a[data-still]) in the dialog from Lightbox.astro.
const dialog = document.querySelector('dialog.lightbox');
const find = (name) => dialog.querySelector(name);
const stage = find('.lightbox-stage');
const img = find('img');
const error = find('.lightbox-error');
const caption = find('.lightbox-caption');
const count = find('.lightbox-count');
const prev = find('.lightbox-prev');
const next = find('.lightbox-next');
const links = [...document.querySelectorAll('a[data-still]')];
let index = 0;
let opener;
let pressed;

function show(i) {
  index = (i + links.length) % links.length;
  const link = links[index];
  const text = link.dataset.caption ?? '';
  error.hidden = true;
  error.querySelector('a').href = link.href;
  img.hidden = false;
  // Invisible until loaded, when the picture's proportions are known.
  img.classList.add('loading');
  img.alt = text || link.textContent.trim();
  img.src = link.href;
  caption.textContent = text;
  count.textContent = links.length > 1 ? `${index + 1} of ${links.length}` : '';
}

img.addEventListener('load', () => {
  img.style.setProperty('--ratio', img.naturalWidth / img.naturalHeight);
  img.classList.remove('loading');
});
img.addEventListener('error', () => {
  img.hidden = true;
  error.hidden = false;
});

document.addEventListener('click', (event) => {
  const link = event.target.closest('a[data-still]');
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

// The backdrop is whatever isn't the picture, the caption or a control. The press has to start
// there too, so a drag that leaves the picture doesn't close it.
const isBackdrop = (el) => el === dialog || el === stage || el.parentElement === dialog;
dialog.addEventListener('pointerdown', (event) => {
  pressed = event.target;
});
dialog.addEventListener('click', (event) => {
  if (isBackdrop(event.target) && pressed && isBackdrop(pressed)) dialog.close();
});

dialog.addEventListener('close', () => {
  pressed = undefined;
  opener?.focus({ preventScroll: true });
});
