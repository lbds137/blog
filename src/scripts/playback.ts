// Plays a post's edit history in the post's own place (Playback.astro has the button and the
// bar). The post's title and body are taken out of the page while it plays and the same nodes
// put back after.
import { type Moment, type Tree, toBlocks } from '../player/model.ts';
import type { Playback } from '../player/data.ts';
import { type Step, type Version, caretAt, schedule } from '../player/schedule.ts';
import { Stage, toTree } from '../player/stage.ts';

const find = <T extends HTMLElement>(selector: string, root: ParentNode = document) =>
  root.querySelector<T>(selector)!;

const opener = find<HTMLButtonElement>('.playback-start');
const problem = find('.playback-problem');
const bar = find('.playback-bar');
const status = find('.playback-status', bar);
const slider = find<HTMLInputElement>('.playback-slider', bar);
const playButton = find<HTMLButtonElement>('.playback-play', bar);
const previous = find<HTMLButtonElement>('.playback-previous', bar);
const next = find<HTMLButtonElement>('.playback-next', bar);
const speedButton = find<HTMLButtonElement>('.playback-speed', bar);
const followButton = find<HTMLButtonElement>('.playback-follow', bar);
const closeButton = find<HTMLButtonElement>('.playback-close', bar);
const liveBody = find('.post-body');
const liveTitle = find('article > h1');
const published = find('.post-meta time').textContent;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
// The post as it was built, read before the lightbox script (later in the page) changes its links.
const trees = (nodes: Iterable<Node>) => [...nodes].map(toTree).filter((tree) => tree !== undefined);
const live = trees(liveBody.childNodes);
const images = trees(liveBody.querySelectorAll('img'));

const SPEEDS = [1, 2, 4];

let steps: Step[] | undefined;
let names: string[] = []; // what the status line says at each step
let notes = 0; // the steps before version 1
let stage: Stage | undefined; // there while the player is open

let at = 0; // the step, and the time in it at 1x
let time = 0;
let playing = false;
let ended = false;
let speed = 1;
let frame = 0;
let last = 0;

let following = true;
let gliding = false;
let scrolledTo = 0; // where the player last left the page
let origin = 0; // where the reader was

// ---- The data

async function load(): Promise<Step[]> {
  const response = await fetch(opener.dataset.src!);
  if (!response.ok) throw new Error(String(response.status));
  const data: Playback = await response.json();

  // Images in old versions are the published post's.
  const filled = (tree: Tree): Tree => {
    if (typeof tree === 'string') return tree;
    if (tree.t === 'img') return images[Number(tree.a!.n)] ?? '';
    return { ...tree, c: tree.c?.map(filled) };
  };
  const blocks = data.blocks.map(filled);
  const pick = (list: number[]) => list.map((n) => blocks[n]);

  const title = liveTitle.textContent;
  const versions: Version[] = data.versions.map((version) => ({
    title: version.title ?? title,
    blocks: pick(version.blocks),
  }));
  const keys = (trees: Tree[]) => JSON.stringify(toBlocks(trees).map((block) => block.key));
  const newest = versions.at(-1)!;
  const total = versions.length;
  notes = data.before.length;
  names = [
    ...data.before.map((note) => `Before the first draft, ${note.date}`),
    ...data.versions.map(
      ({ date, label }, i) => `Version ${i + 1} of ${total}, ${date}${label ? `: ${label}` : ''}`,
    ),
  ];
  // The end is the post itself, so what changed after the newest draft is a last step.
  if (newest.title !== title || keys(newest.blocks) !== keys(live)) {
    versions.push({ title, blocks: live });
    names.push(`The published post, ${published}`);
  }
  return schedule([
    ...data.before.map((note) => ({ title: '', blocks: pick(note.blocks), note: true })),
    ...versions,
  ]);
}

// ---- Drawing

function moment(): Moment {
  const step = steps![at];
  if (ended) return { t: step.length, done: true };
  if (reduced.matches) return { t: step.length, done: at <= notes, marked: at > notes };
  const typed = step.plays.at(-1)?.end ?? 0;
  return { t: time, done: time >= typed, caret: caretAt(step, time) };
}

function show(step: number, atTime: number): void {
  at = step;
  time = atTime;
  stage!.load(steps![at], moment());
  controls();
}

function say(text: string): void {
  if (status.textContent !== text) status.textContent = text;
}

function controls(): void {
  const still = reduced.matches;
  say(ended ? `The end: the post as published, ${published}` : names[at]);
  slider.max = String(steps!.length - notes);
  slider.value = String(Math.max(1, at + 1 - notes));
  slider.setAttribute('aria-valuetext', status.textContent);
  playButton.textContent = ended ? 'Replay' : playing ? 'Pause' : 'Play';
  playButton.hidden = still && !ended;
  speedButton.hidden = still || ended;
  speedButton.textContent = `${speed}x`;
  speedButton.ariaLabel = `Speed: ${speed}x`;
  followButton.hidden = still || following || ended;
  closeButton.textContent = ended ? 'Back to the post' : 'Close';
  previous.ariaDisabled = String(at === 0 && !ended);
  next.ariaDisabled = String(ended);
  // A focused button that just left hands its focus on.
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && bar.contains(focused) && focused.hidden) {
    (playButton.hidden ? closeButton : playButton).focus({ preventScroll: true });
  }
}

// ---- Time

function run(on: boolean): void {
  playing = on;
  cancelAnimationFrame(frame);
  if (on) {
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  controls();
}

function tick(now: number): void {
  noticeScroll();
  const passed = Math.min(100, Math.max(0, now - last));
  last = now;
  time += passed * speed;
  const step = steps![at];
  if (time < step.length) stage!.draw(moment());
  else if (at < steps!.length - 1) show(at + 1, time - step.length);
  else return finish();
  follow(passed);
  frame = requestAnimationFrame(tick);
}

function finish(): void {
  ended = true;
  show(steps!.length - 1, steps!.at(-1)!.length);
  run(false);
}

// A version chosen by hand: while playing it types from its start; paused, it is there whole.
function go(step: number): void {
  if (step >= steps!.length) return finish();
  ended = false;
  const to = Math.max(0, step);
  show(to, playing ? 0 : steps![to].length);
  if (reduced.matches) reveal(document.querySelector('.playback-marked :is([data-change], ins, del)'));
  else if (following) reveal(document.querySelector('.playback-caret'));
}

// ---- Scrolling

function scrollTo(top: number): void {
  window.scrollTo({ top, behavior: 'instant' });
  scrolledTo = window.scrollY;
}

const room = () => window.innerHeight - bar.offsetHeight;

function reveal(target: Element | null): void {
  const box = target?.getBoundingClientRect();
  if (box && (box.top < 0 || box.top > room() * 0.8)) scrollTo(window.scrollY + box.top - room() * 0.4);
  else scrolledTo = window.scrollY;
}

// Keeps the caret in the middle of the window, moving only when it nears an edge.
function follow(passed: number): void {
  if (!following) return;
  const caret = document.querySelector('.playback-caret')?.getBoundingClientRect();
  if (!caret) return;
  const off = caret.top - room() * 0.42;
  if (Math.abs(off) > room() * 0.22) gliding = true;
  if (Math.abs(off) < 4) gliding = false;
  if (gliding) scrollTo(window.scrollY + off * (1 - Math.exp(-passed / 140)));
  // The text's height changes as it plays, which can move the page by itself.
  else scrolledTo = window.scrollY;
}

function setFollowing(on: boolean): void {
  following = on;
  scrolledTo = window.scrollY;
  gliding = on;
  // Following steers the page itself; without it, the browser holds the reader's place.
  document.documentElement.classList.toggle('playback-following', on);
  controls();
}

// The page is somewhere the player did not put it: the reader scrolled.
function noticeScroll(): void {
  if (!stage || !following || reduced.matches || ended) return;
  const bottom = document.documentElement.scrollHeight - window.innerHeight;
  const cut = scrolledTo > bottom - 2 && window.scrollY > bottom - 2;
  if (Math.abs(window.scrollY - scrolledTo) > 3 && !cut) setFollowing(false);
}

// ---- Opening and closing

function swap(on: boolean): void {
  if (on) {
    liveTitle.replaceWith(stage!.title);
    liveBody.replaceWith(stage!.body);
  } else {
    stage!.title.replaceWith(liveTitle);
    stage!.body.replaceWith(liveBody);
  }
}

async function open(): Promise<void> {
  if (stage || opener.ariaBusy === 'true') return;
  problem.textContent = '';
  opener.ariaBusy = 'true';
  try {
    steps ??= await load();
  } catch {
    problem.textContent = 'The history didn’t load. Please try again.';
    return;
  } finally {
    opener.ariaBusy = 'false';
  }
  origin = window.scrollY;
  stage = new Stage(liveTitle, liveBody);
  swap(true);
  opener.classList.add('playback-away');
  bar.hidden = false;
  document.documentElement.classList.add('playback-open');
  // The browser's back button closes the player, not the post.
  history.pushState({ ...history.state, playback: true }, '');
  start();
  (playButton.hidden ? next : playButton).focus({ preventScroll: true });
}

function start(): void {
  ended = false;
  show(0, 0);
  scrollTo(Math.min(window.scrollY, stage!.title.getBoundingClientRect().top + window.scrollY - 24));
  setFollowing(true);
  run(!reduced.matches);
}

function close(): void {
  if (!stage) return;
  run(false);
  swap(false);
  stage = undefined;
  bar.hidden = true;
  opener.classList.remove('playback-away');
  document.documentElement.classList.remove('playback-open', 'playback-following');
  if (history.state?.playback) history.back();
  window.scrollTo({ top: origin, behavior: 'instant' });
  opener.focus({ preventScroll: true });
}

opener.addEventListener('click', open);
closeButton.addEventListener('click', close);
window.addEventListener('popstate', () => {
  if (!history.state?.playback) close();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && stage) close();
});

playButton.addEventListener('click', () => {
  if (ended) start();
  else run(!playing);
});
previous.addEventListener('click', () => {
  if (previous.ariaDisabled !== 'true') go(ended ? steps!.length - 1 : at - 1);
});
next.addEventListener('click', () => {
  if (next.ariaDisabled !== 'true') go(at + 1);
});
slider.addEventListener('input', () => go(Number(slider.value) - 1 + notes));
speedButton.addEventListener('click', () => {
  speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
  controls();
});
followButton.addEventListener('click', () => {
  setFollowing(true);
  if (!playing) reveal(document.querySelector('.playback-caret'));
});

new ResizeObserver(() => {
  document.documentElement.style.setProperty('--playback-bar', `${bar.offsetHeight}px`);
}).observe(bar);
window.addEventListener('scroll', noticeScroll, { passive: true });
window.addEventListener('resize', () => {
  scrolledTo = window.scrollY;
});
reduced.addEventListener('change', () => {
  if (!stage) return;
  run(false);
  show(at, steps![at].length);
});

// Paper gets the post, not the player.
window.addEventListener('beforeprint', () => stage && swap(false));
window.addEventListener('afterprint', () => {
  if (stage) swap(true);
  scrolledTo = window.scrollY;
});
