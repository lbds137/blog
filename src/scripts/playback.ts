// Plays a post's edit history in the post's own place (Playback.astro has the button and the
// bar). The post's title and body are taken out of the page while it plays and the same nodes
// put back after.
import { type Moment, type Tree, toBlocks } from '../player/model.ts';
import type { Playback } from '../player/data.ts';
import {
  type Draft, type Length, type Play, type Step, type Version,
  PACE, WORTH, caretAt, compare, marks, playAt, sameMoment, timed, totalTime,
} from '../player/schedule.ts';
import {
  type Drift, type Gap, type Span,
  addGap, drift, glide, landing, pushes, turn,
} from '../player/scroll.ts';
import { Stage, ordered, toTree } from '../player/stage.ts';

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
const speedMenu = find<HTMLSelectElement>('.playback-speed', bar);
const speedLabel = speedMenu.parentElement!;
const followButton = find<HTMLButtonElement>('.playback-follow', bar);
const closeButton = find<HTMLButtonElement>('.playback-close', bar);
const lengths = find('.playback-lengths', bar);
const lengthButtons = [...lengths.querySelectorAll<HTMLButtonElement>('button')];
const liveBody = find('.post-body');
const liveTitle = find('article > h1');
const published = find('.post-meta time').textContent;
const edited = document.querySelector('.post-meta .updated')?.textContent;
// The post on the page is the edited one, where it was edited.
const finished = edited ? `updated, ${edited}` : `published, ${published}`;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
// The post as it was built (toTree undoes the lightbox script's changes to its links).
const trees = (nodes: Iterable<Node>) => [...nodes].map(toTree).filter((tree) => tree !== undefined);
const live = trees(liveBody.childNodes);
const images = trees(liveBody.querySelectorAll('img'));

let drafts: Draft[] = [];
let takes: Record<Length, number> = { quick: 0, full: 0 }; // the whole playback, at 1x
let length: Length = 'quick';
let steps: Step[] | undefined; // at the chosen length
let names: string[] = []; // what the status line says at each step
let notes = 0; // the steps before version 1

// Where a play happens on the page.
interface Place extends Span {
  typed?: number; // the end of its new words
}
// The play the page is scrolled for, and the page's way to it.
interface Plan {
  play: Play;
  typed?: number;
  from: number;
  to: number;
  leaves: number; // in the step's time
  lands: number;
  landed: boolean;
}
let plan: Plan | undefined;
let gaps: Gap<Play>[] = []; // the step's
let heights = new Map<Play, number>(); // the text's, once the play has its new words
let places = new Map<Play, Place | undefined>();
let page: Drift = { y: 0, speed: 0 };
let moved = { by: 0, at: 0 }; // the page's last movement
let grown = { by: 0, at: 0 }; // and the text's
let wait = 0; // before either turns round. In real time at every speed: at 4x a page that turned
// four times as fast would shake again, so a much reworded post plays at less than 4x.
let spare = 0; // what all the waits together may still take
let stage: Stage | undefined; // there while the player is open

let at = 0; // the step, and the time in it at 1x
let time = 0;
let playing = false;
let ended = false;
let speed = 1;
let frame = 0;
let last = 0;

let following = true;
let scrolledTo = 0; // where the player last left the page
let origin = 0; // where the reader was

// ---- The data

async function load(signal: AbortSignal): Promise<Step[]> {
  const response = await fetch(opener.dataset.src!, { signal });
  if (!response.ok) throw new Error(String(response.status));
  const data: Playback = await response.json();

  // Images in old versions are the published post's.
  const filled = (tree: Tree): Tree => {
    if (typeof tree === 'string') return tree;
    if (tree.t === 'img') return images[Number(tree.a!.n)] ?? '';
    return { ...tree, ...(tree.a && { a: ordered(tree.a) }), c: tree.c?.map(filled) };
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
  drafts = compare([
    ...data.before.map((note) => ({ title: '', blocks: pick(note.blocks), note: true })),
    ...versions,
  ]);
  const full = totalTime(timed(drafts, 'full'));
  const quick = timed(drafts, 'quick');
  takes = { quick: totalTime(quick), full };
  return quick;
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
  measureAgain();
  stage!.space();
  stage!.load(steps![at], moment());
  controls();
}

function measureAgain(): void {
  plan = undefined;
  gaps = [];
  heights = new Map();
  places = new Map();
  wait = 0;
  stage?.forgetGaps();
}

function say(text: string): void {
  if (status.textContent !== text) status.textContent = text;
}

function controls(): void {
  const still = reduced.matches;
  say(ended ? `The end: the post as ${finished}` : names[at]);
  slider.max = String(steps!.length);
  slider.value = String(at + 1);
  slider.setAttribute('aria-valuetext', status.textContent);
  playButton.textContent = ended ? 'Replay' : playing ? 'Pause' : 'Play';
  playButton.hidden = still && !ended;
  speedLabel.hidden = still || ended;
  followButton.hidden = still || following || ended;
  closeButton.textContent = ended ? 'Back to the post' : 'Close';
  previous.ariaDisabled = String(at === 0 && !ended);
  next.ariaDisabled = String(ended);
  lengths.hidden = still || takes.full < takes.quick * WORTH;
  for (const button of lengthButtons) {
    const one = button.dataset.length as Length;
    button.ariaPressed = String(one === length);
    find('span', button).textContent = `${Math.max(1, Math.round(takes[one] / speed / 60_000))} min`;
  }
  // A focused button that just left hands its focus on.
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && bar.contains(focused) && focused.closest('[hidden]')) {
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
  if (wait > 0) wait -= passed;
  else time += passed * speed;
  const step = steps![at];
  if (time >= step.length) {
    if (at === steps!.length - 1) return finish();
    show(at + 1, time - step.length);
  }
  const play = playAt(steps![at], time);
  // Measuring can leave the page too short for a moment, and the browser then scrolls it.
  const y = window.scrollY;
  if (play && play !== plan?.play) prepare(play, y);
  stage!.draw(moment());
  // The text below an edit moves once, and smoothly.
  stage!.space(pushes(gaps, time, ({ swap }) => time > swap));
  const moving = gaps.find(({ from, to }) => time > from && time < to);
  // The caret stands in the body, which an edit of the title has just moved.
  stage!.point(moment());
  if (moving) grown = { by: moving.opens ? 1 : -1, at: now };
  if (window.scrollY !== y) scrollTo(y);
  follow(passed);
  frame = requestAnimationFrame(tick);
}

// Looks ahead, between two paints: how the text will stand once the edit has its new words.
function prepare(play: Play, y: number): void {
  stage!.space();
  const step = steps![at];
  const later = step.plays.slice(step.plays.indexOf(play) + 1);
  const heightAt = (t: number) => {
    stage!.draw({ t, done: false });
    return stage!.height();
  };
  const after = (one: Play) => {
    if (!heights.has(one)) heights.set(one, heightAt(one.swap + 0.01));
    return heights.get(one)!;
  };
  // From where the caret first stands to where it ends up.
  const measure = ({ start, swap, words }: Play): Place | undefined => {
    const old = words.filter((u) => u.state === -1);
    const fresh = words.filter((u) => u.state === 1);
    const spots = [
      ...[old.at(-1), old[0]].map((caret) => caret && stage!.probe({ t: start, done: false, caret })),
      ...[fresh[0], fresh.at(-1)].map((caret) => caret && stage!.probe({ t: swap + 0.01, done: false, caret })),
    ].filter((spot) => spot !== undefined);
    if (!spots.length) return undefined;
    return {
      top: spots[0].top,
      bottom: Math.max(...spots.map((spot) => spot.bottom)),
      typed: fresh.length ? spots.at(-1)!.bottom : undefined,
    };
  };
  const place = (one: Play) => {
    if (!places.has(one)) places.set(one, measure(one));
    return places.get(one);
  };

  let grows = 0;
  plan = stage!.ahead(() => {
    grows = after(play) - heightAt(play.start);
    const soon = later.filter((one) => one.swap < play.swap + 3000);
    const next = soon.find((one, i) => Math.abs(after(one) - after(soon[i - 1] ?? play)) > 0.1);
    gaps = addGap(gaps, {
      under: play,
      grows,
      start: Math.max(play.start, time),
      swap: play.swap,
      space: PACE.space,
      next: next && { grows: after(next) - after(play), swap: next.swap },
      length: step.length,
    });
    const edit = place(play);
    const close = later.slice(0, 4);
    const others = close.map(place).filter((one) => one !== undefined);
    // The end of the page may be about to move up.
    const shorter = Math.min(0, ...close.map((one) => after(one) - after(play)));
    heightAt(play.swap + 0.01);
    const view = { ...room(), most: Math.max(0, room().most + shorter) };
    // Typing that goes on past the window is followed; only what is erased has to be in it.
    const old = play.words.some((u) => u.state === -1);
    const first = edit && !old ? { ...edit, bottom: edit.top } : edit;
    return {
      play,
      typed: edit?.typed,
      from: y,
      to: edit ? landing(first!, [edit, ...others], y, view) : y,
      leaves: Math.max(time, play.start),
      lands: Math.max(time + 1, play.arrive),
      landed: false,
    };
  });
  const now = performance.now();
  const gap = gaps.find(({ under }) => under === play);
  const until = gap ? (gap.from - time) / speed : 0;
  const longest = Math.max(
    following ? turn(plan.to - y, moved.by, now - moved.at) : 0,
    turn(grows, grown.by, now - grown.at + until),
  );
  wait = Math.min(longest, spare);
  spare -= wait / Math.max(1, speed);
}

function finish(): void {
  ended = true;
  show(steps!.length - 1, steps!.at(-1)!.length);
  run(false);
}

// Goes on from the same word at the other length.
function setLength(to: Length): void {
  if (to === length) return;
  const from = marks(steps![at]);
  length = to;
  steps = timed(drafts, to);
  spare = allowance();
  show(at, sameMoment(from, marks(steps[at]), time));
}

// What the waits may add up to. Full has no limit to keep to, and a long playback would use up
// Quick's part of the way through.
const allowance = () => (length === 'full' ? Infinity : PACE.waits);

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

const room = () => ({
  room: window.innerHeight - bar.offsetHeight,
  most: Math.floor(document.documentElement.scrollHeight - window.innerHeight),
});

// Moves the page while it plays.
function steer(top: number): void {
  const by = top - window.scrollY;
  if (!by) return;
  scrollTo(top);
  moved = { by, at: performance.now() };
}

function reveal(target: Element | null): void {
  const box = target?.getBoundingClientRect();
  const y = window.scrollY;
  if (box) scrollTo(landing({ top: box.top + y, bottom: box.bottom + y }, [], y, room()));
  else scrolledTo = y;
}

function follow(passed: number): void {
  if (!following || !plan) return;
  const { play, from, to, leaves, lands, typed } = plan;
  if (!plan.landed) {
    page = { y: Math.round(glide(from, to, (time - leaves) / (lands - leaves))), speed: 0 };
    steer(page.y);
    plan.landed = time >= lands;
    return;
  }
  const caret = document.querySelector('.playback-caret')?.getBoundingClientRect();
  if (!caret || !typed || time <= play.swap || time >= play.end) return;
  const moves = drift(page, passed, caret.bottom + window.scrollY, typed, (play.end - time) / speed, room());
  if (turn(moves.y - page.y, moved.by, performance.now() - moved.at)) return;
  if (Math.round(moves.y) !== Math.round(page.y)) steer(Math.round(moves.y));
  page = moves;
}

function setFollowing(on: boolean): void {
  following = on;
  scrolledTo = window.scrollY;
  // Following steers the page itself; without it, the browser holds the reader's place.
  document.documentElement.classList.toggle('playback-following', on);
  controls();
}

// Goes back to where the typing is.
function catchUp(): void {
  setFollowing(true);
  const caret = document.querySelector('.playback-caret');
  if (!playing || !plan || !caret) return reveal(caret);
  const { top, bottom } = caret.getBoundingClientRect();
  const y = window.scrollY;
  plan.from = y;
  plan.to = landing({ top: top + y, bottom: bottom + y }, [], y, room());
  plan.leaves = time;
  plan.lands = time + 400 * speed;
  plan.landed = false;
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

let loading: AbortController | undefined;
let leaving: Promise<void> | undefined; // the browser on its way back from the player's entry

async function open(): Promise<void> {
  if (stage || loading) return;
  problem.textContent = '';
  opener.ariaBusy = 'true';
  loading = new AbortController();
  const { signal } = loading;
  const pressedAt = window.scrollY;
  try {
    steps ??= await load(signal);
    await leaving;
  } catch {
    if (!signal.aborted) problem.textContent = 'The history didn’t load. Please try again.';
    return;
  } finally {
    loading = undefined;
    opener.ariaBusy = 'false';
  }
  if (signal.aborted) return;
  // The reader went on while it loaded: leave them where they are.
  if (Math.abs(window.scrollY - pressedAt) > 40 || document.querySelector('dialog[open]')) {
    problem.textContent = 'The history has loaded. Press the button again to watch.';
    return;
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
  spare = allowance();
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
  if (history.state?.playback) {
    leaving = new Promise((resolve) => {
      window.addEventListener('popstate', () => resolve(), { once: true });
      setTimeout(resolve, 1000);
    });
    history.back();
  }
  window.scrollTo({ top: origin, behavior: 'instant' });
  opener.focus({ preventScroll: true });
}

// A page reloaded, or come back to, with the player open: it is closed now.
if (history.state?.playback) history.replaceState({ ...history.state, playback: undefined }, '');
// Escape closes an open menu, not the player with it.
const OPEN = CSS.supports('selector(:open)') ? ':open' : ':not(*)';

opener.addEventListener('click', open);
closeButton.addEventListener('click', close);
window.addEventListener('popstate', () => {
  if (!history.state?.playback) close();
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || speedMenu.matches(OPEN)) return;
  loading?.abort();
  close();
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
slider.addEventListener('input', () => go(Number(slider.value) - 1));
speedMenu.addEventListener('change', () => {
  speed = Number(speedMenu.value);
  controls();
});
for (const button of lengthButtons) {
  button.addEventListener('click', () => setLength(button.dataset.length as Length));
}
followButton.addEventListener('click', catchUp);

new ResizeObserver(() => {
  document.documentElement.style.setProperty('--playback-bar', `${bar.offsetHeight}px`);
}).observe(bar);
window.addEventListener('scroll', noticeScroll, { passive: true });
window.addEventListener('resize', () => {
  measureAgain();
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
